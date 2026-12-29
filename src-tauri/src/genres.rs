// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! Which genres an artist plays. Spotify no longer says, so everybody is asked
//! about in batches: Wikidata, then MusicBrainz (its link to the Spotify page,
//! then its listeners' tags). An artist nobody tagged gets the genres of their
//! own releases. All of it goes by Spotify artist ID; no names are sent.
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
const MOST_GENRES: usize = 8;
/// MusicBrainz turns down more than half of all requests when it is busy, so
/// giving up early would leave most artists without a genre.
const TRIES: u32 = 10;

#[derive(Serialize, Deserialize, Clone, PartialEq)]
enum Next {
    MusicBrainz,
    /// Known to MusicBrainz under this ID, but nobody tagged them.
    Releases(String),
    Nothing,
}

#[derive(Serialize, Deserialize, Clone)]
struct Page {
    genres: Vec<String>,
    next: Next,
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

    pub fn looking(&self, id: &str) -> bool {
        !lock(&self.pages).get(id).is_some_and(|p| p.next == Next::Nothing)
    }

    pub fn waiting(&self, ids: &[String]) -> usize {
        let pages = lock(&self.pages);
        ids.iter().filter(|id| !pages.get(*id).is_some_and(|p| p.next == Next::Nothing)).count()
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
                ((*id).clone(), Page { genres, next: Next::MusicBrainz, at: now() })
            });
            self.write(pages.collect(), current);
            all.extend(found);
        }
        Ok(all)
    }

    /// One small piece of work: a batch nobody has been asked about yet, else
    /// the releases of the most played artist without genres.
    pub fn step(&self, http: &ureq::Agent, hosts: &Hosts, ids: &[String], current: Current) -> Result<HashMap<String, Vec<String>>, String> {
        if ids.iter().any(|id| !lock(&self.pages).contains_key(id)) {
            return self.ask_wikidata(http, hosts, ids, current);
        }
        let pages = lock(&self.pages).clone();
        let batch: Vec<&String> = ids.iter().filter(|id| pages[*id].next == Next::MusicBrainz).take(BATCH).collect();
        if !batch.is_empty() {
            return self.ask_musicbrainz(http, hosts, &batch, &pages, current);
        }
        let Some((id, mbid)) = ids.iter().find_map(|id| match &pages[id].next {
            Next::Releases(mbid) => Some((id.clone(), mbid)),
            _ => None,
        }) else {
            return Ok(HashMap::new());
        };
        let artist = self.paced(http, hosts, &format!("{}/artist/{mbid}?inc=genres+release-groups&fmt=json", hosts.musicbrainz))?;
        let genres = artist.map(|a| of_releases(&a)).unwrap_or_default();
        self.write(vec![(id.clone(), Page { genres: genres.clone(), next: Next::Nothing, at: now() })], current);
        Ok(HashMap::from([(id, genres)]))
    }

    /// Two requests for up to 50 artists.
    fn ask_musicbrainz(&self, http: &ureq::Agent, hosts: &Hosts, ids: &[&String], pages: &HashMap<String, Page>, current: Current) -> Result<HashMap<String, Vec<String>>, String> {
        let links: String = ids.iter().map(|id| format!("resource=https://open.spotify.com/artist/{id}&")).collect();
        let answer = self.paced(http, hosts, &format!("{}/url?{links}inc=artist-rels&fmt=json", hosts.musicbrainz))?.unwrap_or(Value::Null);
        // several addresses come back as a list, a single one as itself
        let found = answer["urls"].as_array().cloned().unwrap_or_else(|| vec![answer]);
        let mut mbids: HashMap<&str, String> = HashMap::new();
        for link in &found {
            let id = link["resource"].as_str().and_then(|r| r.rsplit('/').next());
            let mbid = link["relations"].as_array().into_iter().flatten().find_map(|r| r["artist"]["id"].as_str());
            if let (Some(id), Some(mbid)) = (id, mbid) {
                mbids.insert(id, mbid.into());
            }
        }
        let mut tags: HashMap<String, Vec<String>> = HashMap::new();
        if !mbids.is_empty() {
            let query = mbids.values().map(|m| format!("arid:{m}")).collect::<Vec<_>>().join("%20OR%20");
            let answer = self.paced(http, hosts, &format!("{}/artist?query={query}&limit=100&fmt=json", hosts.musicbrainz))?.unwrap_or(Value::Null);
            for a in answer["artists"].as_array().into_iter().flatten() {
                tags.insert(a["id"].as_str().unwrap_or_default().into(), top_voted(&a["tags"]));
            }
        }
        let mut new = Vec::new();
        for id in ids {
            let mbid = mbids.get(id.as_str());
            let mut genres = pages[*id].genres.clone();
            for g in mbid.and_then(|m| tags.get(m)).into_iter().flatten() {
                if !genres.contains(g) {
                    genres.push(g.clone());
                }
            }
            let next = match mbid {
                Some(m) if genres.is_empty() => Next::Releases(m.clone()),
                _ => Next::Nothing,
            };
            new.push(((*id).clone(), Page { genres, next, at: now() }));
        }
        let out = new.iter().map(|(id, p)| (id.clone(), p.genres.clone())).collect();
        self.write(new, current);
        Ok(out)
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

    /// GET at the allowed pace. `None` is a 404.
    fn paced(&self, http: &ureq::Agent, hosts: &Hosts, url: &str) -> Result<Option<Value>, String> {
        let mut last = lock(&self.last_call);
        for _ in 0..TRIES {
            if let Some(at) = *last {
                sleep(hosts.musicbrainz_pace.saturating_sub(at.elapsed()));
            }
            let answer = http.get(url).call();
            *last = Some(Instant::now());
            let mut res = answer.map_err(|_| "Can't reach MusicBrainz.".to_string())?;
            match res.status().as_u16() {
                200 => return res.body_mut().read_json().map(Some).map_err(|_| "MusicBrainz sent something unreadable.".into()),
                404 => return Ok(None),
                429 | 503 => {}
                s => return Err(format!("MusicBrainz is not answering properly ({s}).")),
            }
        }
        Err("MusicBrainz is busy.".into())
    }
}

/// Listeners vote on tags there. One stray vote should not place an artist.
fn top_voted(tags: &Value) -> Vec<String> {
    let votes = tags.as_array().into_iter().flatten();
    ranked(votes.filter_map(|g| Some((g["count"].as_i64()?, g["name"].as_str()?.to_lowercase()))).collect())
}

/// The genres an artist's releases have most in common.
fn of_releases(artist: &Value) -> Vec<String> {
    let mut count: HashMap<String, i64> = HashMap::new();
    for release in artist["release-groups"].as_array().into_iter().flatten() {
        for g in release["genres"].as_array().into_iter().flatten().filter_map(|g| g["name"].as_str()) {
            *count.entry(g.to_lowercase()).or_default() += 1;
        }
    }
    ranked(count.into_iter().map(|(g, n)| (n, g)).collect())
}

fn ranked(mut votes: Vec<(i64, String)>) -> Vec<String> {
    votes.retain(|v| v.0 > 0);
    votes.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    let top = votes.first().map_or(0, |v| v.0);
    votes.into_iter().filter(|v| v.0 * 5 >= top).take(MOST_GENRES).map(|v| v.1).collect()
}

fn wikidata(http: &ureq::Agent, url: &str, ids: &[&String]) -> Result<HashMap<String, Vec<String>>, String> {
    let list: String = ids.iter().map(|id| format!("\"{id}\" ")).collect();
    let query = format!(
        "SELECT DISTINCT ?id ?l WHERE {{ VALUES ?id {{ {list}}} ?a wdt:P1902 ?id; wdt:P136 ?g. ?g rdfs:label ?l. FILTER(lang(?l) IN (\"en\", \"mul\")) }} ORDER BY ?id ?l"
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
    // "mul" holds names that are the same in every language, like "punk rock"
    let mut out: HashMap<String, Vec<String>> = HashMap::new();
    for row in body["results"]["bindings"].as_array().into_iter().flatten() {
        if let (Some(id), Some(genre)) = (row["id"]["value"].as_str(), row["l"]["value"].as_str()) {
            let (genres, genre) = (out.entry(id.into()).or_default(), genre.to_lowercase());
            if !genres.contains(&genre) {
                genres.push(genre);
            }
        }
    }
    Ok(out)
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}
