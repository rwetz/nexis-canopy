// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! Which genres an artist plays. Spotify no longer says, so: Wikidata first (a
//! batch per request), then MusicBrainz for artists Wikidata has nothing on
//! (one request a second). Both are asked by Spotify artist ID and nothing else.
//!
//! Answers are kept in one file for 30 days, and deleted on Disconnect.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread::sleep;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::spotify::{lock, Hosts};

const KEEP: u64 = 30 * 24 * 3600;
const BATCH: usize = 50;
const MOST_GENRES: usize = 5;

#[derive(Serialize, Deserialize, Clone)]
struct Page {
    genres: Vec<String>,
    /// Nothing more to ask: there are genres, or MusicBrainz has been asked too.
    done: bool,
    at: u64,
}

pub struct GenreBook {
    file: Option<PathBuf>,
    pages: Mutex<HashMap<String, Page>>,
    last_call: Mutex<Option<Instant>>,
}

type Current<'a> = &'a dyn Fn() -> bool;

impl GenreBook {
    pub fn open(file: Option<PathBuf>) -> Self {
        let mut pages: HashMap<String, Page> = file
            .as_ref()
            .and_then(|f| std::fs::read(f).ok())
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        pages.retain(|_, p| now().saturating_sub(p.at) < KEEP);
        Self { file, pages: Mutex::new(pages), last_call: Mutex::default() }
    }

    pub fn of(&self, id: &str) -> Vec<String> {
        lock(&self.pages).get(id).map(|p| p.genres.clone()).unwrap_or_default()
    }

    pub fn waiting(&self, ids: &[String]) -> usize {
        let pages = lock(&self.pages);
        ids.iter().filter(|id| !pages.get(*id).is_some_and(|p| p.done)).count()
    }

    pub fn forget(&self) {
        let mut pages = lock(&self.pages);
        pages.clear();
        if let Some(f) = &self.file {
            let _ = std::fs::remove_file(f);
        }
    }

    /// Ask Wikidata about every artist it has not been asked about.
    pub fn ask_wikidata(&self, http: &ureq::Agent, hosts: &Hosts, ids: &[String], current: Current) -> Result<HashMap<String, Vec<String>>, String> {
        let new: Vec<&String> = {
            let pages = lock(&self.pages);
            // IDs go into a query as text, so only ones shaped like an ID do.
            ids.iter().filter(|id| !pages.contains_key(*id) && id.bytes().all(|b| b.is_ascii_alphanumeric())).collect()
        };
        let mut all = HashMap::new();
        for batch in new.chunks(BATCH) {
            let found = wikidata(http, &hosts.wikidata, batch)?;
            let pages = batch.iter().map(|id| {
                let genres = found.get(*id).cloned().unwrap_or_default();
                ((*id).clone(), Page { done: !genres.is_empty(), genres, at: now() })
            });
            self.write(pages.collect(), current);
            all.extend(found);
        }
        Ok(all)
    }

    /// One small piece of work: Wikidata if it still has to be asked, else
    /// MusicBrainz about the most played artist without genres.
    pub fn step(&self, http: &ureq::Agent, hosts: &Hosts, ids: &[String], current: Current) -> Result<HashMap<String, Vec<String>>, String> {
        if ids.iter().any(|id| !lock(&self.pages).contains_key(id)) {
            return self.ask_wikidata(http, hosts, ids, current);
        }
        let next = {
            let pages = lock(&self.pages);
            ids.iter().find(|id| !pages.get(*id).is_some_and(|p| p.done)).cloned()
        };
        let Some(id) = next else { return Ok(HashMap::new()) };
        let genres = self.musicbrainz(http, hosts, &id)?;
        self.write(vec![(id.clone(), Page { genres: genres.clone(), done: true, at: now() })], current);
        Ok(HashMap::from([(id, genres)]))
    }

    fn write(&self, new: Vec<(String, Page)>, current: Current) {
        let mut pages = lock(&self.pages);
        // Disconnected while the answer was on its way: keep nothing.
        if !current() {
            return;
        }
        pages.extend(new);
        // Losing this file only means asking again.
        if let (Some(f), Ok(json)) = (&self.file, serde_json::to_vec(&*pages)) {
            let half = f.with_extension("part");
            let _ = f.parent().map(std::fs::create_dir_all);
            if std::fs::write(&half, json).is_ok() {
                let _ = std::fs::rename(&half, f);
            }
        }
    }

    fn musicbrainz(&self, http: &ureq::Agent, hosts: &Hosts, id: &str) -> Result<Vec<String>, String> {
        let link = format!("{}/url?resource=https://open.spotify.com/artist/{id}&inc=artist-rels&fmt=json", hosts.musicbrainz);
        let Some(link) = self.paced(http, hosts, &link)? else { return Ok(vec![]) };
        let Some(mbid) = link["relations"].as_array().into_iter().flatten().find_map(|r| r["artist"]["id"].as_str()) else {
            return Ok(vec![]);
        };
        let artist = self.paced(http, hosts, &format!("{}/artist/{mbid}?inc=genres&fmt=json", hosts.musicbrainz))?;
        Ok(artist.map(|a| top_voted(&a)).unwrap_or_default())
    }

    /// GET at the allowed pace. `None` is a 404. It is often briefly busy, so
    /// that gets two more tries.
    fn paced(&self, http: &ureq::Agent, hosts: &Hosts, url: &str) -> Result<Option<Value>, String> {
        let mut last = lock(&self.last_call);
        for pause in [1, 3, 0] {
            if let Some(at) = *last {
                sleep(hosts.musicbrainz_pace.saturating_sub(at.elapsed()));
            }
            let answer = http.get(url).call();
            *last = Some(Instant::now());
            let mut res = answer.map_err(|_| "Can't reach MusicBrainz.".to_string())?;
            match res.status().as_u16() {
                200 => return res.body_mut().read_json().map(Some).map_err(|_| "MusicBrainz sent something unreadable.".into()),
                404 => return Ok(None),
                429 | 503 => sleep(hosts.musicbrainz_pace * pause),
                s => return Err(format!("MusicBrainz is not answering properly ({s}).")),
            }
        }
        Err("MusicBrainz is busy.".into())
    }
}

/// Listeners vote on genres there. One stray vote should not place an artist.
fn top_voted(artist: &Value) -> Vec<String> {
    let mut votes: Vec<(i64, &str)> = artist["genres"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|g| Some((g["count"].as_i64()?, g["name"].as_str()?)))
        .collect();
    votes.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(b.1)));
    let top = votes.first().map_or(0, |v| v.0);
    votes.into_iter().filter(|v| v.0 * 5 >= top).take(MOST_GENRES).map(|v| v.1.to_lowercase()).collect()
}

fn wikidata(http: &ureq::Agent, url: &str, ids: &[&String]) -> Result<HashMap<String, Vec<String>>, String> {
    let list: String = ids.iter().map(|id| format!("\"{id}\" ")).collect();
    let query = format!(
        "SELECT DISTINCT ?id ?l WHERE {{ VALUES ?id {{ {list}}} ?a wdt:P1902 ?id; wdt:P136 ?g. ?g rdfs:label ?l. FILTER(lang(?l)=\"en\") }} ORDER BY ?id ?l"
    );
    let mut res = http
        .post(url)
        .header("Accept", "application/sparql-results+json")
        .send_form([("query", query.as_str())])
        .map_err(|_| "Can't reach Wikidata.".to_string())?;
    if res.status().as_u16() != 200 {
        return Err(format!("Wikidata is not answering properly ({}).", res.status().as_u16()));
    }
    let body: Value = res.body_mut().read_json().map_err(|_| "Wikidata sent something unreadable.".to_string())?;
    let mut out: HashMap<String, Vec<String>> = HashMap::new();
    for row in body["results"]["bindings"].as_array().into_iter().flatten() {
        if let (Some(id), Some(genre)) = (row["id"]["value"].as_str(), row["l"]["value"].as_str()) {
            out.entry(id.into()).or_default().push(genre.to_lowercase());
        }
    }
    Ok(out)
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}
