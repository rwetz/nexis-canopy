// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! Which genres an artist plays. Spotify no longer says, so everybody is asked
//! about in batches: Wikidata, then MusicBrainz (its link to the Spotify page,
//! then its listeners' tags). That goes by Spotify artist ID; no names are sent.
//!
//! Whoever is left goes one by one: their name on MusicBrainz, the genres of
//! their own releases, and then the company they keep: who ListenBrainz says is
//! listened to alongside them, and who they made records with. The window turns
//! that company into a best guess (`guess.ts`). Last, with the listener's own
//! token, comes Genius (`genius.rs`).
//!
//! Answers are kept in one file for 30 days, and deleted on Disconnect.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread::sleep;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::genius::Genius;
use crate::spotify::{lock, Hosts};

const KEEP: u64 = 30 * 24 * 3600;
/// Goes up when there is a new way to look: whoever nothing was found for is asked about again.
const WAYS: u8 = 1;
const BATCH: usize = 50;
const MOST_GENRES: usize = 12;
/// How many others say something about an artist, and when that is enough.
const COMPANY: usize = 30;
const ENOUGH: usize = 3;
/// Wikidata lists genres without saying how well they fit.
const FROM_WIKIDATA: f64 = 0.4;
/// Wikidata's names for an artist's ID on Spotify and on MusicBrainz.
const SPOTIFY_ID: &str = "P1902";
const MUSICBRAINZ_ID: &str = "P434";
const RAPPER: &str = "rapper";
/// The tree's own name for what producers make.
const PRODUCERS: &str = "hip-hop production";
/// ListenBrainz's own setting: who is played in the same sitting.
const ALIKE: &str = "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30";
/// MusicBrainz turns down more than half of all requests when it is busy, so
/// giving up early would leave most artists without a genre.
const TRIES: u32 = 10;

#[derive(Serialize, Deserialize, Clone, PartialEq)]
enum Next {
    MusicBrainz,
    /// No link from their Spotify page: look for their name.
    Name,
    /// Known to MusicBrainz under this ID, but nobody tagged them.
    Releases(String),
    /// Nothing on themselves. The ID, if MusicBrainz knows them.
    Company(Option<String>),
    /// Still nothing that says more than "rapper".
    Genius,
    Nothing,
}

/// What is known about an artist's genres.
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct Genres {
    pub genres: Vec<String>,
    /// How well each of them fits, 1 for the best.
    pub votes: Vec<f64>,
    /// Without genres of their own: those of each artist they keep company with.
    pub near: Vec<Vec<String>>,
    /// Where they are from, as in "chicago".
    pub area: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
struct Page {
    found: Genres,
    next: Next,
    at: u64,
    #[serde(default)]
    ways: u8,
}

impl Genres {
    /// Nothing here says more than "rapper".
    fn vague(&self) -> bool {
        self.genres.is_empty() && self.near.iter().all(|g| g.iter().all(|g| g == "hip-hop"))
    }
}

/// One artist to look up. Their name is only used if their ID leads nowhere.
pub struct Who {
    pub id: String,
    pub name: String,
}

pub struct GenreBook {
    file: Option<PathBuf>,
    pages: Mutex<HashMap<String, Page>>,
    last_call: Mutex<Option<Instant>>,
}

type Current<'a> = &'a dyn Fn() -> bool;
/// The Spotify IDs of artists somebody shares releases with.
type Partners<'a> = &'a dyn Fn(&str) -> Vec<String>;
type Step = Result<HashMap<String, Genres>, String>;

impl GenreBook {
    pub fn open(file: Option<PathBuf>) -> Self {
        let mut pages: HashMap<String, Page> = file
            .as_ref()
            .and_then(|f| std::fs::read(f).ok())
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        pages.retain(|_, p| now().saturating_sub(p.at) < KEEP && (p.ways == WAYS || !p.found.genres.is_empty() || !p.found.near.is_empty()));
        Self { file, pages: Mutex::new(pages), last_call: Mutex::default() }
    }

    pub fn of(&self, id: &str) -> Genres {
        lock(&self.pages).get(id).map(|p| p.found.clone()).unwrap_or_default()
    }

    pub fn looking(&self, id: &str) -> bool {
        !lock(&self.pages).get(id).is_some_and(|p| p.next == Next::Nothing)
    }

    pub fn waiting(&self, ids: &[String]) -> usize {
        let pages = lock(&self.pages);
        ids.iter().filter(|id| !pages.get(*id).is_some_and(|p| p.next == Next::Nothing)).count()
    }

    /// There is a Genius token now: ask it about everybody the others could not place.
    pub fn retry_with_genius(&self) {
        let pages = lock(&self.pages).clone();
        let again = pages.into_iter().filter(|(_, p)| p.next == Next::Nothing && p.found.vague());
        self.write(again.map(|(id, p)| (id, Page { next: Next::Genius, ..p })).collect(), &|| true);
    }

    pub fn forget(&self) {
        let mut pages = lock(&self.pages);
        pages.clear();
        if let Some(f) = &self.file {
            let _ = std::fs::remove_file(f);
        }
    }

    /// Ask Wikidata about every artist it has not been asked about.
    pub fn ask_wikidata(&self, http: &ureq::Agent, hosts: &Hosts, ids: &[String], current: Current) -> Step {
        let new: Vec<&String> = {
            let pages = lock(&self.pages);
            // IDs go into a query as text, so only ones shaped like an ID do.
            ids.iter().filter(|id| !pages.contains_key(*id) && id.bytes().all(|b| b.is_ascii_alphanumeric())).collect()
        };
        let mut all = HashMap::new();
        for batch in new.chunks(BATCH) {
            let found = wikidata(http, &hosts.wikidata, SPOTIFY_ID, batch)?;
            let new: Vec<_> = batch.iter().map(|id| ((*id).clone(), known_from_wikidata(found.get(*id)))).collect();
            all.extend(new.iter().map(|(id, f)| (id.clone(), f.clone())));
            self.write(new.into_iter().map(|(id, found)| (id, Page { found, next: Next::MusicBrainz, at: now(), ways: WAYS })).collect(), current);
        }
        Ok(all)
    }

    /// One small piece of work: a batch nobody has been asked about yet, else
    /// the next question about the most played artist without genres.
    pub fn step(&self, http: &ureq::Agent, hosts: &Hosts, all: &[Who], partners: Partners, genius: Option<&str>, current: Current) -> Step {
        let ids: Vec<String> = all.iter().map(|w| w.id.clone()).collect();
        if ids.iter().any(|id| !lock(&self.pages).contains_key(id)) {
            return self.ask_wikidata(http, hosts, &ids, current);
        }
        let pages = lock(&self.pages).clone();
        let batch: Vec<&String> = ids.iter().filter(|id| pages[*id].next == Next::MusicBrainz).take(BATCH).collect();
        if !batch.is_empty() {
            return self.ask_musicbrainz(http, hosts, &batch, &pages, current);
        }
        let Some(who) = all.iter().find(|w| pages[&w.id].next != Next::Nothing) else {
            return Ok(HashMap::new());
        };
        let Page { mut found, next, .. } = pages[&who.id].clone();
        let next = match next {
            Next::Name => match self.by_name(http, hosts, owner(&who.name))? {
                Some(a) => {
                    learn(&mut found, &a);
                    let mbid = a["id"].as_str().unwrap_or_default().to_string();
                    if found.genres.is_empty() { Next::Releases(mbid) } else { Next::Nothing }
                }
                None => Next::Company(None),
            },
            Next::Releases(mbid) => {
                let artist = self.paced(http, hosts, &format!("{}/artist/{mbid}?inc=genres+release-groups&fmt=json", hosts.musicbrainz))?;
                add_votes(&mut found, &artist.map(|a| of_releases(&a)).unwrap_or_default());
                if found.genres.is_empty() { Next::Company(Some(mbid)) } else { Next::Nothing }
            }
            Next::Company(mbid) => {
                if let Some(mbid) = mbid {
                    found.near.extend(self.played_with(http, hosts, &mbid)?);
                }
                if found.near.len() < ENOUGH {
                    found.near.extend(self.recorded_with(http, hosts, &partners(&who.id))?);
                }
                if genius.is_some() && found.vague() { Next::Genius } else { Next::Nothing }
            }
            Next::Genius => {
                if let Some(token) = genius {
                    let near = self.by_genius(http, hosts, token, owner(&who.name))?;
                    if !near.is_empty() {
                        found.near = near;
                    }
                }
                Next::Nothing
            }
            Next::MusicBrainz | Next::Nothing => Next::Nothing,
        };
        self.write(vec![(who.id.clone(), Page { found: found.clone(), next, at: now(), ways: WAYS })], current);
        Ok(HashMap::from([(who.id.clone(), found)]))
    }

    /// Two requests for up to 50 artists.
    fn ask_musicbrainz(&self, http: &ureq::Agent, hosts: &Hosts, ids: &[&String], pages: &HashMap<String, Page>, current: Current) -> Step {
        let artists = self.linked(http, hosts, ids)?;
        let new: Vec<_> = ids
            .iter()
            .map(|id| {
                let mut found = pages[*id].found.clone();
                let artist = artists.get(id.as_str());
                if let Some(a) = artist {
                    learn(&mut found, a);
                }
                let next = match artist.and_then(|a| a["id"].as_str()) {
                    _ if !found.genres.is_empty() => Next::Nothing,
                    Some(mbid) => Next::Releases(mbid.into()),
                    None => Next::Name,
                };
                ((*id).clone(), Page { found, next, at: now(), ways: WAYS })
            })
            .collect();
        let out = new.iter().map(|(id, p)| (id.clone(), p.found.clone())).collect();
        self.write(new, current);
        Ok(out)
    }

    /// MusicBrainz's artists by Spotify ID.
    fn linked(&self, http: &ureq::Agent, hosts: &Hosts, ids: &[&String]) -> Result<HashMap<String, Value>, String> {
        let links: String = ids.iter().map(|id| format!("resource=https://open.spotify.com/artist/{id}&")).collect();
        let answer = self.paced(http, hosts, &format!("{}/url?{links}inc=artist-rels&fmt=json", hosts.musicbrainz))?.unwrap_or(Value::Null);
        // several addresses come back as a list, a single one as itself
        let pages = answer["urls"].as_array().cloned().unwrap_or_else(|| vec![answer]);
        let mut mbids: HashMap<String, String> = HashMap::new();
        for link in &pages {
            let id = link["resource"].as_str().and_then(|r| r.rsplit('/').next());
            let mbid = link["relations"].as_array().into_iter().flatten().find_map(|r| r["artist"]["id"].as_str());
            if let (Some(id), Some(mbid)) = (id, mbid) {
                if ids.iter().any(|asked| *asked == id) {
                    mbids.insert(mbid.into(), id.into());
                }
            }
        }
        let artists = self.artists(http, hosts, &mbids.keys().map(String::as_str).collect::<Vec<_>>())?;
        Ok(artists.into_iter().filter_map(|a| Some((mbids.get(a["id"].as_str()?)?.clone(), a))).collect())
    }

    /// Up to 100 artists with their tags, in one request.
    fn artists(&self, http: &ureq::Agent, hosts: &Hosts, mbids: &[&str]) -> Result<Vec<Value>, String> {
        if mbids.is_empty() {
            return Ok(Vec::new());
        }
        let query = mbids.iter().map(|m| format!("arid:{m}")).collect::<Vec<_>>().join("%20OR%20");
        let answer = self.paced(http, hosts, &format!("{}/artist?query={query}&limit=100&fmt=json", hosts.musicbrainz))?.unwrap_or(Value::Null);
        Ok(answer["artists"].as_array().cloned().unwrap_or_default())
    }

    /// The one artist of that name. With two of them there is no telling who is meant.
    fn by_name(&self, http: &ureq::Agent, hosts: &Hosts, name: &str) -> Result<Option<Value>, String> {
        let plain: String = name.chars().map(|c| if c == '"' || c == '\\' { ' ' } else { c }).collect();
        let query: String = url::form_urlencoded::byte_serialize(format!("artist:\"{plain}\"").as_bytes()).collect();
        let answer = self.paced(http, hosts, &format!("{}/artist?query={query}&limit=25&fmt=json", hosts.musicbrainz))?.unwrap_or(Value::Null);
        let mut same = answer["artists"].as_array().into_iter().flatten().filter(|a| a["name"].as_str().is_some_and(|n| n.to_lowercase() == name.to_lowercase()));
        Ok(same.next().filter(|_| same.next().is_none()).cloned())
    }

    fn by_genius(&self, http: &ureq::Agent, hosts: &Hosts, token: &str, name: &str) -> Result<Vec<Vec<String>>, String> {
        let said = Genius { http, host: &hosts.genius, token }.about(name)?;
        let mut near = self.styles(http, hosts, &self.named(http, hosts, &said.partners)?)?;
        if said.producer {
            // the people they produce for say what they produce
            let raps = |g: &String| ["hip hop", "hip-hop", "rap", "trap", "drill", "plugg"].iter().any(|w| g.contains(w));
            near.iter_mut().filter(|list| list.iter().any(raps)).for_each(|list| *list = vec![PRODUCERS.into()]);
            if near.is_empty() {
                near.push(vec![PRODUCERS.into()]);
            }
        } else if !said.genres.is_empty() {
            near.push(said.genres);
        }
        Ok(near)
    }

    /// The MusicBrainz IDs of those names that belong to one artist only.
    fn named(&self, http: &ureq::Agent, hosts: &Hosts, names: &[String]) -> Result<Vec<String>, String> {
        if names.is_empty() {
            return Ok(Vec::new());
        }
        let plain = |n: &String| format!("artist:\"{}\"", n.replace(['"', '\\'], " "));
        let query: String = url::form_urlencoded::byte_serialize(names.iter().map(plain).collect::<Vec<_>>().join(" OR ").as_bytes()).collect();
        let answer = self.paced(http, hosts, &format!("{}/artist?query={query}&limit=100&fmt=json", hosts.musicbrainz))?.unwrap_or(Value::Null);
        let only = |name: &String| {
            let mut same = answer["artists"].as_array().into_iter().flatten().filter(|a| a["name"].as_str().is_some_and(|n| n.to_lowercase() == name.to_lowercase()));
            same.next().filter(|_| same.next().is_none()).and_then(|a| a["id"].as_str()).map(String::from)
        };
        Ok(names.iter().filter_map(only).collect())
    }

    /// The genres of whoever is listened to alongside them.
    fn played_with(&self, http: &ureq::Agent, hosts: &Hosts, mbid: &str) -> Result<Vec<Vec<String>>, String> {
        // Only a help: without an answer the next source is asked.
        let Ok(mut res) = http.get(format!("{}/similar-artists/json?artist_mbids={mbid}&algorithm={ALIKE}", hosts.listenbrainz)).call() else {
            return Ok(Vec::new());
        };
        let answer: Value = res.body_mut().read_json().unwrap_or(Value::Null);
        let alike: Vec<String> = answer.as_array().into_iter().flatten().filter_map(|a| a["artist_mbid"].as_str()).filter(|m| *m != mbid).take(COMPANY).map(String::from).collect();
        self.styles(http, hosts, &alike)
    }

    /// The genres of each of these artists that has any.
    fn styles(&self, http: &ureq::Agent, hosts: &Hosts, mbids: &[String]) -> Result<Vec<Vec<String>>, String> {
        if mbids.is_empty() {
            return Ok(Vec::new());
        }
        // both know something the other does not
        let mut known = wikidata(http, &hosts.wikidata, MUSICBRAINZ_ID, mbids)?;
        for a in self.artists(http, hosts, &mbids.iter().map(String::as_str).collect::<Vec<_>>())? {
            known.entry(a["id"].as_str().unwrap_or_default().into()).or_default().extend(names(top_voted(&a["tags"])));
        }
        Ok(known.into_values().filter(|g| !g.is_empty()).collect())
    }

    /// The genres of whoever they made records with.
    fn recorded_with(&self, http: &ureq::Agent, hosts: &Hosts, ids: &[String]) -> Result<Vec<Vec<String>>, String> {
        let ids: Vec<&String> = ids.iter().filter(|id| id.bytes().all(|b| b.is_ascii_alphanumeric())).take(COMPANY).collect();
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let mut known = wikidata(http, &hosts.wikidata, SPOTIFY_ID, &ids)?;
        for (id, a) in self.linked(http, hosts, &ids)? {
            known.entry(id).or_default().extend(names(top_voted(&a["tags"])));
        }
        Ok(known.into_values().filter(|g| !g.is_empty()).collect())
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

/// "Veeze Archive" is about Veeze. `notes.ts` has the same rule.
fn owner(name: &str) -> &str {
    match name.trim().rsplit_once(char::is_whitespace) {
        Some((who, last)) if matches!(last.to_lowercase().as_str(), "archive" | "archives" | "archived" | "vault" | "vaults") => who.trim_end(),
        _ => name,
    }
}

fn known_from_wikidata(genres: Option<&Vec<String>>) -> Genres {
    let mut found = Genres::default();
    for g in genres.into_iter().flatten() {
        if g == RAPPER {
            continue;
        }
        found.genres.push(g.clone());
        found.votes.push(FROM_WIKIDATA);
    }
    // a profession is no genre, but better than nothing
    if found.genres.is_empty() && genres.is_some_and(|g| g.iter().any(|g| g == RAPPER)) {
        found.near.push(vec!["hip-hop".into()]);
    }
    found
}

/// Take over what MusicBrainz says about an artist.
fn learn(found: &mut Genres, artist: &Value) {
    add_votes(found, &top_voted(&artist["tags"]));
    found.area = ["begin-area", "area"].iter().find_map(|k| artist[*k]["name"].as_str()).map(str::to_lowercase);
    if !found.genres.is_empty() {
        found.near.clear();
    } else if let Some(note) = artist["disambiguation"].as_str().map(str::to_lowercase) {
        // "slowcore/noise rock group", "US rapper"
        if note.contains("rapper") {
            found.near.push(vec!["hip-hop".into()]);
        } else {
            let words = note.split(['/', ',']).map(|w| w.trim().trim_end_matches(" group").trim_end_matches(" band").trim_end_matches(" artist").to_string());
            found.near.push(words.collect());
        }
    }
}

/// Votes count in relation to the most voted one. When only a few people
/// voted, all of them count less.
fn add_votes(found: &mut Genres, votes: &[(i64, String)]) {
    let top = votes.first().map_or(1, |v| v.0) as f64;
    let trust = (0.5 + top / 10.0).min(1.0);
    for (n, genre) in votes {
        let vote = *n as f64 / top * trust;
        match found.genres.iter().position(|g| g == genre) {
            Some(i) => found.votes[i] += vote,
            None => {
                found.genres.push(genre.clone());
                found.votes.push(vote);
            }
        }
    }
    let best = found.votes.iter().copied().fold(1.0, f64::max);
    found.votes.iter_mut().for_each(|v| *v = (*v / best * 100.0).round() / 100.0);
}

fn names(votes: Vec<(i64, String)>) -> Vec<String> {
    votes.into_iter().map(|v| v.1).collect()
}

/// Listeners vote on tags there. One stray vote should not place an artist.
fn top_voted(tags: &Value) -> Vec<(i64, String)> {
    let votes = tags.as_array().into_iter().flatten();
    ranked(votes.filter_map(|g| Some((g["count"].as_i64()?, g["name"].as_str()?.to_lowercase()))).collect())
}

/// The genres an artist's releases have most in common.
fn of_releases(artist: &Value) -> Vec<(i64, String)> {
    let mut count: HashMap<String, i64> = HashMap::new();
    for release in artist["release-groups"].as_array().into_iter().flatten() {
        for g in release["genres"].as_array().into_iter().flatten().filter_map(|g| g["name"].as_str()) {
            *count.entry(g.to_lowercase()).or_default() += 1;
        }
    }
    ranked(count.into_iter().map(|(g, n)| (n, g)).collect())
}

fn ranked(mut votes: Vec<(i64, String)>) -> Vec<(i64, String)> {
    votes.retain(|v| v.0 > 0);
    votes.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    let top = votes.first().map_or(0, |v| v.0);
    votes.retain(|v| v.0 * 10 >= top);
    votes.truncate(MOST_GENRES);
    votes
}

fn wikidata(http: &ureq::Agent, url: &str, kind: &str, ids: &[impl AsRef<str>]) -> Result<HashMap<String, Vec<String>>, String> {
    let list: String = ids.iter().map(|id| format!("\"{}\" ", id.as_ref())).collect();
    let query = format!(
        "SELECT DISTINCT ?id ?l WHERE {{ VALUES ?id {{ {list}}} ?a wdt:{kind} ?id. {{ ?a wdt:P136 ?g }} UNION {{ VALUES ?g {{ wd:Q2252262 }} ?a wdt:P106 ?g }} ?g rdfs:label ?l. FILTER(lang(?l) IN (\"en\", \"mul\")) }} ORDER BY ?id ?l"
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
