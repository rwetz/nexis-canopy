// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! Everything Spotify: sign-in (PKCE), tokens, top artists. No Tauri types, so
//! `cargo test` runs it all against a fake server.
//!
//! What is kept where: the refresh token, client ID and display name in the OS
//! keychain; the artist lists in memory only. Disconnect wipes both. The client
//! ID also has an entry of its own that stays, so nobody has to find it twice.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::thread::sleep;
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

#[path = "player.rs"]
mod player;
#[path = "shelf.rs"]
mod shelf;
pub use shelf::{Album, Playlist, Shelf, Show};

use crate::genius::Genius;
use crate::genres::{GenreBook, Genres, Who};

const SCOPE: &str = "user-top-read user-read-recently-played user-read-currently-playing playlist-modify-private \
    user-read-playback-state user-modify-playback-state user-library-read user-library-modify user-follow-read user-follow-modify playlist-read-private ugc-image-upload";
/// What "now playing" and "last played" need. Older sign-ins do not have it.
const LIVE: [&str; 2] = ["user-read-recently-played", "user-read-currently-playing"];
/// What making a playlist needs.
const PLAYLISTS: &str = "playlist-modify-private";
/// Pages of saved songs, 50 each. A bigger library is cut off at its oldest end.
const SHELF_PAGES: usize = 60;
const SIGN_IN_LIMIT: Duration = Duration::from_secs(5 * 60);
const LIBRARY_LIFE: Duration = Duration::from_secs(60 * 60);
const PAGE: usize = 50;
const MOST_ARTISTS: usize = 100;

/// Where the services live. Tests point these at a fake server.
pub struct Hosts {
    pub accounts: String,
    pub api: String,
    pub wikidata: String,
    pub musicbrainz: String,
    pub listenbrainz: String,
    pub wikipedia: String,
    pub genius: String,
    /// MusicBrainz allows one request a second.
    pub musicbrainz_pace: Duration,
}

impl Default for Hosts {
    fn default() -> Self {
        Self {
            accounts: "https://accounts.spotify.com".into(),
            api: "https://api.spotify.com/v1".into(),
            wikidata: "https://query.wikidata.org/sparql".into(),
            musicbrainz: "https://musicbrainz.org/ws/2".into(),
            listenbrainz: "https://labs.api.listenbrainz.org".into(),
            wikipedia: "https://en.wikipedia.org/api/rest_v1/page/summary".into(),
            genius: "https://api.genius.com".into(),
            musicbrainz_pace: Duration::from_millis(1100),
        }
    }
}

/// The one secret store. The app uses the OS keychain, tests use memory.
pub trait Vault: Send + Sync {
    fn load(&self) -> Result<Option<Vec<u8>>, String>;
    fn save(&self, secret: &[u8]) -> Result<(), String>;
    fn clear(&self) -> Result<(), String>;
    /// The client ID used last. It names the listener's own Spotify app and is
    /// not a secret, so it outlives a disconnect.
    fn client(&self) -> Option<String>;
    fn keep_client(&self, id: &str);
    /// The listener's own Genius token. It has nothing to do with Spotify, so it has its own Remove.
    fn genius(&self) -> Option<String>;
    fn keep_genius(&self, token: Option<&str>) -> Result<(), String>;
}

/// Named after the app's identifier, so a test build has a sign-in of its own.
pub struct Keychain(pub String);

impl Keychain {
    fn entry(&self) -> Result<keyring::Entry, String> {
        keyring::Entry::new(&self.0, "spotify").map_err(Self::explain)
    }
    /// The same for every build of Canopy.
    fn shared() -> Option<keyring::Entry> {
        keyring::Entry::new("nexis-canopy", "client-id").ok()
    }
    fn genius_entry() -> Result<keyring::Entry, String> {
        keyring::Entry::new("nexis-canopy", "genius").map_err(Self::explain)
    }
    fn explain(e: keyring::Error) -> String {
        format!("Your system's keychain did not answer: {e}")
    }
}

// Bytes, not text: Windows stores text as UTF-16, which halves its size limit.
impl Vault for Keychain {
    fn load(&self) -> Result<Option<Vec<u8>>, String> {
        match self.entry()?.get_secret() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(Self::explain(e)),
        }
    }
    fn save(&self, secret: &[u8]) -> Result<(), String> {
        self.entry()?.set_secret(secret).map_err(Self::explain)
    }
    fn clear(&self) -> Result<(), String> {
        match self.entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(Self::explain(e)),
        }
    }
    fn client(&self) -> Option<String> {
        String::from_utf8(Self::shared()?.get_secret().ok()?).ok()
    }
    fn keep_client(&self, id: &str) {
        // losing it only means typing it once more
        let _ = Self::shared().map(|e| e.set_secret(id.as_bytes()));
    }
    fn genius(&self) -> Option<String> {
        String::from_utf8(Self::genius_entry().ok()?.get_secret().ok()?).ok()
    }
    fn keep_genius(&self, token: Option<&str>) -> Result<(), String> {
        let entry = Self::genius_entry()?;
        match token.map_or_else(|| entry.delete_credential(), |t| entry.set_secret(t.as_bytes())) {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(Self::explain(e)),
        }
    }
}

#[derive(Serialize, Deserialize, Clone)]
struct Account {
    client_id: String,
    name: Option<String>,
    /// Absent once Spotify has ended the sign-in (it does after 180 days).
    refresh_token: Option<String>,
    /// What Spotify let the app read, in its own words.
    #[serde(default)]
    scope: String,
}

impl Account {
    fn may(&self, scope: &str) -> bool {
        self.scope.split(' ').any(|have| have == scope)
    }
    /// Everything this version asks for: controls, the library, covers.
    fn full(&self) -> bool {
        SCOPE.split_whitespace().all(|s| self.may(s))
    }
    fn connection(self) -> Connection {
        let (live, playlists) = (LIVE.iter().all(|s| self.may(s)), self.may(PLAYLISTS));
        Connection::Connected { live, playlists, full: self.full(), name: self.name, client_id: self.client_id }
    }
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Connection {
    #[serde(rename_all = "camelCase")]
    None {
        /// From the last sign-in, if there was one.
        client_id: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    Connected {
        name: Option<String>,
        /// May read what is playing. If not, signing in again adds it.
        live: bool,
        /// May make private playlists.
        playlists: bool,
        /// May control playback, read and change the library, and read playlists.
        full: bool,
        client_id: String,
    },
    /// Signed out by Spotify. The client ID is kept so signing in again is one click.
    #[serde(rename_all = "camelCase")]
    Expired {
        client_id: String,
    },
}

#[derive(Serialize, Clone, Debug)]
pub struct Artist {
    pub id: String,
    pub name: String,
    #[serde(flatten)]
    pub known: Genres,
    pub url: String,
    pub image: Option<String>,
    /// Their genres have not been looked up everywhere yet.
    pub looking: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    pub name: String,
    /// ID and name, as credited.
    pub artists: Vec<(String, String)>,
    pub album: String,
    pub image: Option<String>,
    pub url: String,
    /// When it came out.
    pub year: Option<u16>,
}

/// What Spotify is doing right now.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Playing {
    /// False while paused.
    pub on: bool,
    /// "track", "episode", "ad", or "local" for a file of the listener's own.
    pub kind: String,
    pub track: Option<Track>,
    /// Name and artists of a local file.
    pub title: Option<String>,
    pub by: Option<String>,
    /// How far in it is and how long it is, in milliseconds.
    pub at: Option<u64>,
    pub length: Option<u64>,
}

#[derive(Serialize, Clone, Debug)]
pub struct Profile {
    pub name: Option<String>,
    pub image: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct Made {
    pub url: String,
    /// False when a cover was sent and Spotify did not take it.
    pub covered: bool,
}

/// What Wikipedia says about a genre.
#[derive(Serialize, Clone, Debug)]
pub struct About {
    pub text: String,
    pub url: String,
}

#[derive(Serialize, Debug)]
pub struct Library {
    pub source: &'static str,
    /// Most listened first.
    pub artists: Vec<Artist>,
    /// Artists whose genres have not been looked up everywhere yet.
    pub waiting: usize,
}

#[derive(Serialize, Debug)]
pub struct GenreStep {
    pub genres: HashMap<String, Genres>,
    pub waiting: usize,
}

#[derive(Debug)]
enum Fail {
    Expired,
    Refused,
    /// Nothing is open that could play.
    NoDevice,
    Say(String),
}

impl From<Fail> for String {
    fn from(f: Fail) -> String {
        match f {
            Fail::Expired => "Spotify has signed Canopy out. Connect again in Settings.".into(),
            Fail::Refused => "Spotify refused this account. The app's owner needs Premium, and your account must be listed under User Management in the Spotify dashboard.".into(),
            Fail::NoDevice => "Open Spotify on a device first, then try again.".into(),
            Fail::Say(s) => s,
        }
    }
}

impl From<String> for Fail {
    fn from(s: String) -> Fail {
        Fail::Say(s)
    }
}

#[derive(Clone, Debug)]
struct Found {
    id: String,
    name: String,
    image: Option<String>,
}
type Names = Vec<Found>;

fn found(a: &Value) -> Option<Found> {
    Some(Found { id: a["id"].as_str()?.into(), name: a["name"].as_str()?.into(), image: picture(&a["images"]) })
}

/// What a request carries.
enum Body<'a> {
    Get,
    Post(Value),
    Put(Value),
    /// A picture, as base64.
    Jpeg(&'a str),
    Delete,
}

#[derive(Default)]
struct Session {
    /// Goes up on connect and disconnect, so work begun under the old account
    /// cannot write its results back.
    account: u64,
    access: Option<(String, Instant)>,
    artists: HashMap<String, (Instant, Names)>,
    tracks: HashMap<String, (Instant, Vec<Track>)>,
    profile: Option<Profile>,
    shelf: Option<(Instant, Shelf)>,
    /// Out of quota: do not ask Spotify again before this.
    blocked_until: Option<Instant>,
}

pub struct Spotify {
    http: ureq::Agent,
    hosts: Hosts,
    vault: Box<dyn Vault>,
    session: Mutex<Session>,
    /// One refresh at a time: a refresh token works once.
    refreshing: Mutex<()>,
    /// The sign-in in progress. A newer one, or Cancel, replaces it.
    attempt: AtomicU64,
    genres: GenreBook,
}

/// A panic elsewhere must not turn every later call into a second panic.
pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Spotify {
    pub fn new(hosts: Hosts, vault: Box<dyn Vault>, genre_file: Option<PathBuf>) -> Self {
        let config = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(30)))
            .http_status_as_error(false)
            .user_agent(concat!("Canopy/", env!("CARGO_PKG_VERSION")))
            .build();
        Self {
            http: config.into(),
            hosts,
            vault,
            session: Mutex::default(),
            refreshing: Mutex::default(),
            attempt: AtomicU64::new(0),
            genres: GenreBook::open(genre_file),
        }
    }

    fn account(&self) -> Result<Option<Account>, String> {
        // An entry this version cannot read counts as not connected.
        Ok(self.vault.load()?.and_then(|b| serde_json::from_slice(&b).ok()))
    }

    fn store(&self, account: &Account) -> Result<(), String> {
        self.vault.save(&serde_json::to_vec(account).map_err(|e| e.to_string())?)
    }

    pub fn connection(&self) -> Result<Connection, String> {
        Ok(match self.account()? {
            None => Connection::None { client_id: self.vault.client() },
            Some(a) => {
                // a sign-in from before the ID was kept
                if self.vault.client().is_none() {
                    self.vault.keep_client(&a.client_id);
                }
                match a.refresh_token {
                    None => Connection::Expired { client_id: a.client_id },
                    Some(_) => a.connection(),
                }
            }
        })
    }

    /// Open Spotify's sign-in page with `open` and wait for the answer.
    pub fn connect(&self, client_id: &str, open: impl FnOnce(&str) -> Result<(), String>) -> Result<Connection, String> {
        let client_id = client_id.trim();
        if client_id.len() != 32 || !client_id.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return Err("That does not look like a client ID. It is 32 letters and numbers, on your app's page in the Spotify dashboard.".into());
        }
        let attempt = self.attempt.fetch_add(1, Ordering::SeqCst) + 1;
        let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| format!("Could not wait for Spotify's answer: {e}"))?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let redirect = format!("http://127.0.0.1:{port}/callback");
        let (verifier, state) = (random_text()?, random_text()?);
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(&verifier));
        let page = url::Url::parse_with_params(
            &format!("{}/authorize", self.hosts.accounts),
            [
                ("client_id", client_id),
                ("response_type", "code"),
                ("redirect_uri", &redirect),
                ("state", &state),
                ("scope", SCOPE),
                ("code_challenge_method", "S256"),
                ("code_challenge", &challenge),
            ],
        )
        .map_err(|e| e.to_string())?;
        open(page.as_str())?;

        let code = self.wait_for_code(&listener, &state, attempt)?;
        drop(listener);
        let tokens = self.tokens(&[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("redirect_uri", &redirect),
            ("client_id", client_id),
            ("code_verifier", &verifier),
        ])?;
        let Some(refresh_token) = tokens.refresh_token else {
            return Err("Spotify's answer had no sign-in to keep. Try again.".into());
        };
        // Also the test that this account may use the app at all. The name is
        // only a nicety, so any other failure is ignored.
        let name = match self.get(&format!("{}/me", self.hosts.api), &tokens.access_token) {
            Ok(me) => me["display_name"].as_str().map(str::to_owned),
            Err(Fail::Refused) => return Err(Fail::Refused.into()),
            Err(_) => None,
        };

        let mut session = lock(&self.session);
        if self.attempt.load(Ordering::SeqCst) != attempt {
            return Err(CANCELLED.into());
        }
        let account = Account { client_id: client_id.into(), name, refresh_token: Some(refresh_token), scope: tokens.scope };
        self.store(&account)?;
        self.vault.keep_client(client_id);
        *session = Session { account: session.account + 1, access: Some((tokens.access_token, tokens.until)), ..Session::default() };
        Ok(account.connection())
    }

    pub fn cancel_connect(&self) {
        self.attempt.fetch_add(1, Ordering::SeqCst);
    }

    /// Forget the account and everything that came from it.
    pub fn disconnect(&self) -> Result<(), String> {
        self.cancel_connect();
        let mut session = lock(&self.session);
        *session = Session { account: session.account + 1, ..Session::default() };
        self.genres.forget();
        self.vault.clear()
    }

    /// The most played artists, with every genre Wikidata has for them.
    pub fn library(&self, range: &str) -> Result<Library, String> {
        let (account, names) = self.artists_of(range)?;
        // Without Wikidata the tree still shows; `more_genres` tries again.
        let _ = self.genres.ask_wikidata(&self.http, &self.hosts, &ids(&names), &|| self.still(account));
        let artists: Vec<Artist> = names
            .iter()
            .map(|a| Artist {
                known: self.genres.of(&a.id),
                looking: self.genres.looking(&a.id),
                url: format!("https://open.spotify.com/artist/{}", a.id),
                id: a.id.clone(),
                name: a.name.clone(),
                image: a.image.clone(),
            })
            .collect();
        Ok(Library { source: "spotify", artists, waiting: self.genres.waiting(&ids(&names)) })
    }

    /// Look up a little more. The window calls this until `waiting` is 0, so
    /// closing the tree or changing the range stops the work by itself.
    pub fn more_genres(&self, range: &str) -> Result<GenreStep, String> {
        let (account, names) = self.artists_of(range)?;
        let all = ids(&names);
        let who: Vec<Who> = names.iter().map(|a| Who { id: a.id.clone(), name: a.name.clone() }).collect();
        let found = self.genres.step(&self.http, &self.hosts, &who, &|id| self.partners(id), self.vault.genius().as_deref(), &|| self.still(account))?;
        Ok(GenreStep { genres: found, waiting: self.genres.waiting(&all) })
    }

    pub fn has_genius(&self) -> bool {
        self.vault.genius().is_some()
    }

    /// Try a Genius token and keep it, or forget the one there is.
    pub fn set_genius(&self, token: Option<&str>) -> Result<(), String> {
        let token = token.map(str::trim);
        if let Some(token) = token {
            if token.is_empty() || !token.bytes().all(|b| b.is_ascii_graphic()) {
                return Err("That is not a Genius token.".into());
            }
            Genius { http: &self.http, host: &self.hosts.genius, token }.check()?;
        }
        self.vault.keep_genius(token)?;
        if token.is_some() {
            self.genres.retry_with_genius();
        }
        Ok(())
    }

    /// Everybody credited on an artist's singles and on the releases they appear
    /// on. Only a help for finding a genre, so a failure is an empty answer.
    fn partners(&self, id: &str) -> Vec<String> {
        let url = format!("{}/artists/{id}/albums?include_groups=single,appears_on&limit=10", self.hosts.api);
        let page = self.get_signed_in(&url).unwrap_or(Value::Null);
        let mut out: Vec<String> = Vec::new();
        for a in page["items"].as_array().into_iter().flatten().flat_map(|r| r["artists"].as_array().into_iter().flatten()) {
            if let Some(other) = a["id"].as_str().filter(|o| *o != id && !out.iter().any(|have| have == o)) {
                out.push(other.into());
            }
        }
        out
    }

    /// The most played tracks, in memory only like the artists.
    pub fn tracks(&self, range: &str) -> Result<Vec<Track>, String> {
        check_range(range)?;
        let account = {
            let session = lock(&self.session);
            if let Some((at, tracks)) = session.tracks.get(range) {
                if at.elapsed() < LIBRARY_LIFE {
                    return Ok(tracks.clone());
                }
            }
            session.account
        };
        let page = self.get_signed_in(&format!("{}/me/top/tracks?time_range={range}&limit={PAGE}", self.hosts.api))?;
        let tracks: Vec<Track> = page["items"].as_array().into_iter().flatten().filter_map(track).collect();
        let mut session = lock(&self.session);
        if session.account != account {
            return Err("The Spotify connection changed. Try again.".into());
        }
        session.tracks.insert(range.into(), (Instant::now(), tracks.clone()));
        Ok(tracks)
    }

    /// What is on right now, playing or paused. `None` when Spotify is not open anywhere.
    pub fn now_playing(&self) -> Result<Option<Playing>, String> {
        let now = self.get_signed_in(&format!("{}/me/player/currently-playing", self.hosts.api))?;
        let item = &now["item"];
        let song = track(item);
        let kind = match now["currently_playing_type"].as_str() {
            Some(k @ ("ad" | "episode")) => k,
            _ if song.is_some() => "track",
            _ if item["name"].is_string() => "local",
            _ => return Ok(None),
        };
        let local = |v: Option<String>| v.filter(|v| kind == "local" && !v.is_empty());
        let by: Vec<&str> = item["artists"].as_array().into_iter().flatten().filter_map(|a| a["name"].as_str()).collect();
        Ok(Some(Playing {
            on: now["is_playing"] == true,
            kind: kind.into(),
            title: local(item["name"].as_str().map(str::to_owned)),
            by: local(Some(by.join(", "))),
            at: now["progress_ms"].as_u64(),
            length: item["duration_ms"].as_u64(),
            track: song,
        }))
    }

    /// The listener's name and picture.
    pub fn profile(&self) -> Result<Profile, String> {
        let account = {
            let session = lock(&self.session);
            if let Some(p) = &session.profile {
                return Ok(p.clone());
            }
            session.account
        };
        let me = self.get_signed_in(&format!("{}/me", self.hosts.api))?;
        let profile = Profile { name: me["display_name"].as_str().map(str::to_owned), image: picture(&me["images"]) };
        let mut session = lock(&self.session);
        if session.account == account {
            session.profile = Some(profile.clone());
        }
        Ok(profile)
    }

    /// Make a private playlist and put the tracks in it.
    pub fn create_playlist(&self, name: &str, tracks: &[String], cover: Option<&str>) -> Result<Made, String> {
        let name = name.trim();
        if name.is_empty() || tracks.is_empty() || !tracks.iter().all(|t| plain(t)) {
            return Err("A playlist needs a name and at least one song.".into());
        }
        if !self.account()?.is_some_and(|a| a.may(PLAYLISTS)) {
            return Err("Sign in to Spotify once more to let Canopy make playlists.".into());
        }
        let made = self.signed_in(|token| {
            self.ask(&format!("{}/me/playlists", self.hosts.api), token, &Body::Post(json!({ "name": name, "public": false, "description": "Made with Canopy" })))
        })?;
        let id = made["id"].as_str().filter(|id| plain(id)).ok_or("Spotify did not say which playlist it made.")?;
        for some in tracks.chunks(100) {
            let uris: Vec<String> = some.iter().map(|t| format!("spotify:track:{t}")).collect();
            self.signed_in(|token| self.ask(&format!("{}/playlists/{id}/items", self.hosts.api), token, &Body::Post(json!({ "uris": uris }))))
                .map_err(|e| format!("The playlist is in your Spotify, but not all songs were added. {}", String::from(e)))?;
        }
        // The songs are what matters: a cover that did not arrive is only said.
        let covered = cover.is_none_or(|c| self.signed_in(|token| self.ask(&format!("{}/playlists/{id}/images", self.hosts.api), token, &Body::Jpeg(c))).is_ok());
        Ok(Made { url: format!("https://open.spotify.com/playlist/{id}"), covered })
    }

    /// The last songs played, newest first. Not kept.
    pub fn last_played(&self) -> Result<Vec<Track>, String> {
        let page = self.get_signed_in(&format!("{}/me/player/recently-played?limit={PAGE}", self.hosts.api))?;
        Ok(page["items"].as_array().into_iter().flatten().filter_map(|p| track(&p["track"])).collect())
    }

    /// The first lines of Wikipedia's page on a genre. Only the genre is sent.
    pub fn about_genre(&self, genre: &str) -> Result<Option<About>, String> {
        let base = genre.trim_end_matches(" music");
        for title in [genre.to_string(), format!("{base} music"), format!("{base} (music)"), format!("{base} (music genre)")] {
            let mut url = url::Url::parse(&self.hosts.wikipedia).map_err(|e| e.to_string())?;
            url.path_segments_mut().map_err(|_| "Bad address")?.push(&title.replace(' ', "_"));
            let mut res = self.http.get(url.as_str()).call().map_err(|_| "Can't reach Wikipedia.".to_string())?;
            let body: Value = res.body_mut().read_json().unwrap_or(Value::Null);
            let text = body["extract"].as_str().unwrap_or_default();
            // "Rage" and "Drill" are also other things: only take a page about music
            let musical = ["music", "genre", "song", "rock", "hip-hop", "hip hop", "jazz"].iter().any(|w| text.to_lowercase().contains(w));
            if res.status().as_u16() == 200 && body["type"] == "standard" && musical {
                let page = body["content_urls"]["desktop"]["page"].as_str().unwrap_or_default();
                if page.starts_with("https://en.wikipedia.org/") {
                    return Ok(Some(About { text: text.into(), url: page.into() }));
                }
            }
        }
        Ok(None)
    }

    fn still(&self, account: u64) -> bool {
        lock(&self.session).account == account
    }

    /// The artists of a source, most important first: a time range, "saved",
    /// "forgotten" or "playlist:" and an ID. Kept in memory for a while.
    fn artists_of(&self, source: &str) -> Result<(u64, Names), String> {
        let account = {
            let session = lock(&self.session);
            if let Some((at, names)) = session.artists.get(source) {
                if at.elapsed() < LIBRARY_LIFE {
                    return Ok((session.account, names.clone()));
                }
            }
            session.account
        };
        let names = match source.strip_prefix("playlist:") {
            Some(id) => self.artists_in_playlist(id)?,
            None if source == "saved" => self.saved_artists()?,
            None if source == "forgotten" => self.forgotten_artists()?,
            None => self.top_artists(source)?,
        };
        let mut session = lock(&self.session);
        if session.account != account {
            return Err("The Spotify connection changed. Try again.".into());
        }
        session.artists.insert(source.into(), (Instant::now(), names.clone()));
        Ok((account, names))
    }

    fn top_artists(&self, range: &str) -> Result<Names, String> {
        check_range(range)?;
        let mut names = Names::new();
        while names.len() < MOST_ARTISTS {
            let url = format!("{}/me/top/artists?time_range={range}&limit={PAGE}&offset={}", self.hosts.api, names.len());
            let page = self.get_signed_in(&url)?;
            let items = page["items"].as_array().cloned().unwrap_or_default();
            for a in items.iter().filter_map(found) {
                if !names.iter().any(|have| have.id == a.id) {
                    names.push(a);
                }
            }
            if items.len() < PAGE || names.len() % PAGE != 0 {
                break;
            }
        }
        Ok(names)
    }

    fn get_signed_in(&self, url: &str) -> Result<Value, Fail> {
        self.signed_in(|token| self.get(url, token))
    }

    /// Ask with the current token; on a 401, refresh once and try once more.
    fn signed_in(&self, ask: impl Fn(&str) -> Result<Value, Fail>) -> Result<Value, Fail> {
        if let Some(until) = lock(&self.session).blocked_until {
            if let Some(left) = until.checked_duration_since(Instant::now()) {
                return Err(out_of_quota(left));
            }
        }
        let first = self.access_token(None)?;
        match ask(&first) {
            Err(Fail::Expired) => {}
            other => return other,
        }
        let second = self.access_token(Some(&first))?;
        let answer = ask(&second);
        if matches!(answer, Err(Fail::Expired)) {
            self.sign_out_by_spotify(&second)?;
        }
        answer
    }

    /// A token that works. `stale` is one that Spotify just turned down.
    fn access_token(&self, stale: Option<&str>) -> Result<String, Fail> {
        let _one = lock(&self.refreshing);
        let account = {
            let session = lock(&self.session);
            if let Some((token, until)) = &session.access {
                if stale != Some(token) && *until > Instant::now() {
                    return Ok(token.clone());
                }
            }
            session.account
        };
        let Some(mut saved) = self.account()? else {
            return Err(Fail::Say("Spotify is not connected.".into()));
        };
        let Some(refresh) = saved.refresh_token.clone() else {
            return Err(Fail::Expired);
        };
        let answer = self.tokens(&[("grant_type", "refresh_token"), ("refresh_token", &refresh), ("client_id", &saved.client_id)]);

        let mut session = lock(&self.session);
        if session.account != account {
            return Err(Fail::Say("The Spotify connection changed. Try again.".into()));
        }
        match answer {
            Ok(tokens) => {
                // The old refresh token stops working as soon as a new one arrives.
                if tokens.refresh_token.is_some() {
                    saved.refresh_token = tokens.refresh_token;
                    self.store(&saved)?;
                }
                session.access = Some((tokens.access_token.clone(), tokens.until));
                Ok(tokens.access_token)
            }
            Err(Fail::Expired) => {
                saved.refresh_token = None;
                self.store(&saved)?;
                session.access = None;
                Err(Fail::Expired)
            }
            Err(e) => Err(e),
        }
    }

    fn sign_out_by_spotify(&self, token: &str) -> Result<(), Fail> {
        let mut session = lock(&self.session);
        // Only if nobody has connected or refreshed in the meantime.
        if session.access.as_ref().is_some_and(|(t, _)| t == token) {
            session.access = None;
            if let Some(mut saved) = self.account()? {
                saved.refresh_token = None;
                self.store(&saved)?;
            }
        }
        Ok(())
    }

    fn tokens(&self, form: &[(&str, &str)]) -> Result<Tokens, Fail> {
        let asked = Instant::now();
        let mut res = self
            .http
            .post(format!("{}/api/token", self.hosts.accounts))
            .send_form(form.iter().copied())
            .map_err(|_| offline())?;
        let status = res.status().as_u16();
        let body: Value = res.body_mut().read_json().unwrap_or(Value::Null);
        if status == 200 {
            if let Some(access) = body["access_token"].as_str() {
                let life = body["expires_in"].as_u64().unwrap_or(3600).saturating_sub(60);
                return Ok(Tokens {
                    access_token: access.into(),
                    refresh_token: body["refresh_token"].as_str().map(str::to_owned),
                    scope: body["scope"].as_str().unwrap_or_default().into(),
                    until: asked + Duration::from_secs(life),
                });
            }
        }
        Err(match body["error"].as_str() {
            Some("invalid_grant") => Fail::Expired,
            Some("invalid_client") => Fail::Say("Spotify does not know this client ID. Check it in the Spotify dashboard.".into()),
            _ => Fail::Say(format!("Spotify's sign-in is not answering properly ({status}). Try again later.")),
        })
    }

    fn get(&self, url: &str, token: &str) -> Result<Value, Fail> {
        self.ask(url, token, &Body::Get)
    }

    fn ask(&self, url: &str, token: &str, body: &Body) -> Result<Value, Fail> {
        for tries_left in (0..3).rev() {
            let auth = format!("Bearer {token}");
            let json = |v: &Value| if v.is_null() { String::new() } else { v.to_string() };
            let sent = match body {
                Body::Get => self.http.get(url).header("Authorization", auth).call(),
                Body::Delete => self.http.delete(url).header("Authorization", auth).call(),
                Body::Post(v) => self.http.post(url).header("Authorization", auth).content_type("application/json").send(json(v)),
                Body::Put(v) => self.http.put(url).header("Authorization", auth).content_type("application/json").send(json(v)),
                Body::Jpeg(data) => self.http.put(url).header("Authorization", auth).content_type("image/jpeg").send(*data),
            };
            let mut res = sent.map_err(|_| offline())?;
            let wait = res.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u64>().ok());
            let status = res.status().as_u16();
            let reads = matches!(body, Body::Get);
            let body: Value = res.body_mut().read_json().unwrap_or(Value::Null);
            match status {
                // a change is answered with nothing much, or with nothing at all
                200..=202 if !reads || !body.is_null() => return Ok(body),
                204 => return Ok(Value::Null), // nothing is playing
                401 => return Err(Fail::Expired),
                403 if body["error"]["reason"] == "PREMIUM_REQUIRED" => return Err(Fail::Say("Spotify only lets apps control playback with Premium.".into())),
                403 => return Err(Fail::Refused),
                404 if body["error"]["reason"] == "NO_ACTIVE_DEVICE" => return Err(Fail::NoDevice),
                429 if body["error"]["reason"] == "QUOTA_EXCEEDED" => {
                    let left = Duration::from_secs(wait.unwrap_or(3600).min(7 * 24 * 3600));
                    lock(&self.session).blocked_until = Some(Instant::now() + left);
                    return Err(out_of_quota(left));
                }
                429 => {
                    let wait = Duration::from_secs(wait.unwrap_or(1).max(1));
                    if tries_left == 0 || wait > Duration::from_secs(10) {
                        return Err(Fail::Say(format!("Spotify asked Canopy to slow down. Try again in {}.", in_words(wait))));
                    }
                    sleep(wait);
                }
                _ => return Err(Fail::Say(format!("Spotify is not answering properly ({status}). Try again later."))),
            }
        }
        unreachable!("the last try always returns")
    }

    fn wait_for_code(&self, listener: &TcpListener, state: &str, attempt: u64) -> Result<String, String> {
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let end = Instant::now() + SIGN_IN_LIMIT;
        loop {
            if self.attempt.load(Ordering::SeqCst) != attempt {
                return Err(CANCELLED.into());
            }
            if Instant::now() > end {
                return Err("Spotify did not answer within five minutes. Try again.".into());
            }
            match listener.accept() {
                // Browsers also open spare connections and ask for icons: only
                // a callback carrying our own state counts.
                Ok((stream, _)) => {
                    if let Some(answer) = answer_browser(stream, state) {
                        return answer;
                    }
                }
                Err(_) => sleep(Duration::from_millis(50)),
            }
        }
    }
}

fn check_range(range: &str) -> Result<(), String> {
    if ["short_term", "medium_term", "long_term"].contains(&range) {
        return Ok(());
    }
    Err(format!("Unknown time range: {range}"))
}

/// The smallest picture that is still sharp in the details card.
fn picture(images: &Value) -> Option<String> {
    let images = images.as_array()?;
    let wide = |i: &&Value| i["width"].as_u64().unwrap_or(0);
    let best = images.iter().filter(|i| wide(i) >= 300).min_by_key(wide).or(images.first())?;
    best["url"].as_str().map(str::to_owned)
}

/// "1997-05-21", "1997-05" and "1997" are all 1997.
fn year(date: &Value) -> Option<u16> {
    date.as_str()?.get(..4)?.parse().ok()
}

/// An ID that is safe to put in an address.
fn plain(id: &str) -> bool {
    !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// `None` for podcasts, adverts and files of the listener's own.
fn track(t: &Value) -> Option<Track> {
    let id = t["id"].as_str()?;
    let artists: Vec<_> =
        t["artists"].as_array()?.iter().filter_map(|a| Some((a["id"].as_str()?.to_owned(), a["name"].as_str()?.to_owned()))).collect();
    Some(Track {
        id: id.into(),
        name: t["name"].as_str()?.into(),
        artists,
        album: t["album"]["name"].as_str().unwrap_or_default().into(),
        image: picture(&t["album"]["images"]),
        url: format!("https://open.spotify.com/track/{id}"),
        year: year(&t["album"]["release_date"]),
    })
}

const CANCELLED: &str = "Sign-in cancelled.";

struct Tokens {
    access_token: String,
    refresh_token: Option<String>,
    scope: String,
    until: Instant,
}

fn ids(names: &Names) -> Vec<String> {
    names.iter().map(|a| a.id.clone()).collect()
}

fn offline() -> Fail {
    Fail::Say("Can't reach Spotify. Check your connection and try again.".into())
}

fn out_of_quota(left: Duration) -> Fail {
    Fail::Say(format!("Your Spotify app has used up its requests for now. Try again in {}.", in_words(left)))
}

fn in_words(d: Duration) -> String {
    let plural = |n: u64, unit: &str| format!("{n} {unit}{}", if n == 1 { "" } else { "s" });
    match d.as_secs() {
        s if s <= 90 => plural(s.max(1), "second"),
        s if s <= 90 * 60 => plural(s.div_ceil(60), "minute"),
        s if s <= 48 * 3600 => plural(s.div_ceil(3600), "hour"),
        s => plural(s.div_ceil(24 * 3600), "day"),
    }
}

/// 43 characters of base64url: 256 random bits, and a valid PKCE verifier.
fn random_text() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| format!("No random numbers from the system: {e}"))?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

/// Reply to one browser request. `Some` when it settles the sign-in.
fn answer_browser(mut stream: TcpStream, state: &str) -> Option<Result<String, String>> {
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
    stream.set_write_timeout(Some(Duration::from_secs(2))).ok()?;
    let mut head = Vec::new();
    let mut chunk = [0u8; 2048];
    while !head.windows(4).any(|w| w == b"\r\n\r\n") && head.len() < 16 * 1024 {
        match stream.read(&mut chunk) {
            Ok(n) if n > 0 => head.extend_from_slice(&chunk[..n]),
            _ => break,
        }
    }
    let head = String::from_utf8_lossy(&head);
    let path = head.strip_prefix("GET ")?.split(' ').next()?;
    let outcome = read_callback(path, state);
    let (status, title, text) = match &outcome {
        None => ("404 Not Found", "Nothing here", "This page is only for signing in to Canopy."),
        Some(Ok(_)) => ("200 OK", "You can go back to Canopy", "Spotify has answered. You can close this tab."),
        Some(Err(_)) => ("200 OK", "Canopy is not connected", "Go back to Canopy to try again. You can close this tab."),
    };
    let page = format!(
        "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>{title}</title><style>:root{{color-scheme:light dark}}body{{font:16px/1.5 system-ui,sans-serif;display:grid;place-content:center;min-height:90vh;text-align:center}}h1{{font-size:20px}}</style><h1>{title}</h1><p>{text}</p></html>"
    );
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{page}",
        page.len()
    );
    outcome
}

fn read_callback(path: &str, state: &str) -> Option<Result<String, String>> {
    let url = url::Url::parse(&format!("http://127.0.0.1{path}")).ok()?;
    let field = |name: &str| url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned());
    if url.path() != "/callback" || field("state").as_deref() != Some(state) {
        return None;
    }
    if let Some(code) = field("code") {
        return Some(Ok(code));
    }
    Some(Err(match field("error").as_deref() {
        Some("access_denied") => "Sign-in was declined on Spotify's page.".into(),
        other => format!("Spotify could not sign you in ({}).", other.unwrap_or("no reason given")),
    }))
}

#[cfg(test)]
#[path = "spotify_test.rs"]
mod tests;
