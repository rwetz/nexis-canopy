// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! What the listener keeps in Spotify: saved songs, artists they follow, their
//! playlists and podcasts. In memory only, like everything else from there.

use super::*;

/// A tree of more artists than this has no room for their names.
const MOST_GROWN: usize = 150;
const MOST_FORGOTTEN: usize = 40;
const PLAYLIST_PAGES: usize = 10;

#[derive(Serialize, Clone, Debug)]
pub struct Saved {
    #[serde(flatten)]
    pub track: Track,
    /// The day it was saved, as in "2021-03-09".
    pub added: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct Shelf {
    /// Newest first.
    pub songs: Vec<Saved>,
    /// IDs of the artists they follow.
    pub followed: Vec<String>,
    /// Older songs that were not read.
    pub cut: usize,
    #[serde(skip)]
    pictured: Names,
}

#[derive(Serialize, Clone, Debug)]
pub struct Playlist {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    pub songs: Option<u64>,
}

#[derive(Serialize, Clone, Debug)]
pub struct Album {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    pub year: Option<u16>,
    pub url: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct Show {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    pub url: String,
}

impl Spotify {
    /// Whether the last sign-in covers everything this version can do.
    pub(super) fn allowed(&self) -> Result<(), String> {
        match self.account()? {
            Some(a) if a.full() => Ok(()),
            _ => Err("Sign in to Spotify once more to allow this.".into()),
        }
    }

    pub fn shelf(&self) -> Result<Shelf, String> {
        self.allowed()?;
        let account = {
            let session = lock(&self.session);
            if let Some((at, shelf)) = &session.shelf {
                if at.elapsed() < LIBRARY_LIFE {
                    return Ok(shelf.clone());
                }
            }
            session.account
        };
        let (mut songs, mut all) = (Vec::new(), 0);
        for page in 0..SHELF_PAGES {
            let got = self.get_signed_in(&format!("{}/me/tracks?limit={PAGE}&offset={}", self.hosts.api, page * PAGE))?;
            all = got["total"].as_u64().unwrap_or(0) as usize;
            let items = got["items"].as_array().cloned().unwrap_or_default();
            songs.extend(items.iter().filter_map(|i| Some(Saved { track: track(&i["track"])?, added: i["added_at"].as_str()?.get(..10)?.into() })));
            if items.len() < PAGE {
                break;
            }
        }
        let mut pictured = Names::new();
        let mut after = String::new();
        // 50 at a time, each page naming the last artist of the one before
        for _ in 0..20 {
            let got = self.get_signed_in(&format!("{}/me/following?type=artist&limit={PAGE}{after}", self.hosts.api))?;
            pictured.extend(got["artists"]["items"].as_array().into_iter().flatten().filter_map(found));
            match got["artists"]["cursors"]["after"].as_str().filter(|id| plain(id)) {
                Some(id) => after = format!("&after={id}"),
                None => break,
            }
        }
        let shelf = Shelf { songs, followed: pictured.iter().map(|a| a.id.clone()).collect(), cut: all.saturating_sub(SHELF_PAGES * PAGE), pictured };
        let mut session = lock(&self.session);
        if session.account != account {
            return Err("The Spotify connection changed. Try again.".into());
        }
        session.shelf = Some((Instant::now(), shelf.clone()));
        Ok(shelf)
    }

    /// Everybody kept: most saved songs first, then those only followed.
    fn kept_artists(&self) -> Result<Names, String> {
        let shelf = self.shelf()?;
        let mut all = credited(shelf.songs.iter().map(|s| &s.track));
        for a in shelf.pictured {
            match all.iter_mut().find(|have| have.id == a.id) {
                Some(have) => have.image = a.image,
                None => all.push(a),
            }
        }
        Ok(all)
    }

    pub(super) fn saved_artists(&self) -> Result<Names, String> {
        let mut all = self.kept_artists()?;
        all.truncate(MOST_GROWN);
        Ok(all)
    }

    /// Kept, but in none of the lists of most played artists.
    pub(super) fn forgotten_artists(&self) -> Result<Names, String> {
        let mut all = self.kept_artists()?;
        for range in ["short_term", "medium_term", "long_term"] {
            let (_, played) = self.artists_of(range)?;
            all.retain(|a| !played.iter().any(|p| p.id == a.id));
        }
        all.truncate(MOST_FORGOTTEN);
        Ok(all)
    }

    /// The listener's own playlists. Spotify does not let apps read other people's.
    pub fn playlists(&self) -> Result<Vec<Playlist>, String> {
        self.allowed()?;
        let me = self.get_signed_in(&format!("{}/me", self.hosts.api))?;
        let mut out = Vec::new();
        for page in 0..PLAYLIST_PAGES {
            let got = self.get_signed_in(&format!("{}/me/playlists?limit={PAGE}&offset={}", self.hosts.api, page * PAGE))?;
            let items = got["items"].as_array().cloned().unwrap_or_default();
            out.extend(items.iter().filter(|p| p["owner"]["id"] == me["id"] || p["collaborative"] == true).filter_map(|p| {
                Some(Playlist {
                    id: p["id"].as_str().filter(|id| plain(id))?.into(),
                    name: p["name"].as_str()?.into(),
                    image: picture(&p["images"]),
                    songs: p["items"]["total"].as_u64().or(p["tracks"]["total"].as_u64()),
                })
            }));
            if items.len() < PAGE {
                break;
            }
        }
        Ok(out)
    }

    pub fn playlist_tracks(&self, id: &str) -> Result<Vec<Track>, String> {
        self.allowed()?;
        if !plain(id) {
            return Err("That is not a playlist.".into());
        }
        let mut songs = Vec::new();
        for page in 0..PLAYLIST_PAGES * 2 {
            let got = self.get_signed_in(&format!("{}/playlists/{id}/items?limit={PAGE}&offset={}", self.hosts.api, page * PAGE))?;
            let items = got["items"].as_array().cloned().unwrap_or_default();
            songs.extend(items.iter().filter_map(|i| track(&i["item"]).or_else(|| track(&i["track"]))));
            if items.len() < PAGE {
                break;
            }
        }
        Ok(songs)
    }

    pub(super) fn artists_in_playlist(&self, id: &str) -> Result<Names, String> {
        let mut all = credited(self.playlist_tracks(id)?.iter());
        all.truncate(MOST_GROWN);
        Ok(all)
    }

    /// For artists that came without one: songs only name who made them.
    pub fn picture(&self, artist: &str) -> Result<Option<String>, String> {
        if !plain(artist) {
            return Err("That is not an artist.".into());
        }
        let got = self.get_signed_in(&format!("{}/artists/{artist}", self.hosts.api))?;
        Ok(picture(&got["images"]))
    }

    /// An artist's albums, newest first. Whoever has none shows their singles.
    pub fn albums(&self, artist: &str) -> Result<Vec<Album>, String> {
        if !plain(artist) {
            return Err("That is not an artist.".into());
        }
        for group in ["album", "single"] {
            let got = self.get_signed_in(&format!("{}/artists/{artist}/albums?include_groups={group}&limit=10", self.hosts.api))?;
            let mut out: Vec<Album> = Vec::new();
            for a in got["items"].as_array().into_iter().flatten() {
                let (Some(id), Some(name)) = (a["id"].as_str(), a["name"].as_str()) else { continue };
                // the same record often comes twice, clean and explicit
                if out.iter().any(|have| have.name == name) {
                    continue;
                }
                out.push(Album { id: id.into(), name: name.into(), image: picture(&a["images"]), year: year(&a["release_date"]), url: format!("https://open.spotify.com/album/{id}") });
            }
            if !out.is_empty() {
                return Ok(out);
            }
        }
        Ok(Vec::new())
    }

    pub fn shows(&self) -> Result<Vec<Show>, String> {
        self.allowed()?;
        let got = self.get_signed_in(&format!("{}/me/shows?limit={PAGE}", self.hosts.api))?;
        let shows = got["items"].as_array().into_iter().flatten().map(|i| &i["show"]);
        Ok(shows.filter_map(|s| {
            let id = s["id"].as_str()?;
            Some(Show { id: id.into(), name: s["name"].as_str()?.into(), image: picture(&s["images"]), url: format!("https://open.spotify.com/show/{id}") })
        }).collect())
    }

    /// Which of these the listener saved or follows.
    pub fn is_kept(&self, uris: &[String]) -> Result<Vec<bool>, String> {
        self.allowed()?;
        let got = self.get_signed_in(&format!("{}/me/library/contains?uris={}", self.hosts.api, checked(uris)?))?;
        Ok(got.as_array().into_iter().flatten().map(|b| b == true).collect())
    }

    /// Save a song or follow an artist, or undo it. Only from a button that says so.
    pub fn keep(&self, uri: &str, on: bool) -> Result<(), String> {
        self.allowed()?;
        let url = format!("{}/me/library?uris={}", self.hosts.api, checked(&[uri.to_owned()])?);
        let body = if on { Body::Put(Value::Null) } else { Body::Delete };
        self.signed_in(|token| self.ask(&url, token, &body))?;
        Ok(())
    }
}

/// Everybody credited, by how many of the songs are theirs. A guest counts for a third.
fn credited<'a>(songs: impl Iterator<Item = &'a Track>) -> Names {
    let mut count: HashMap<&str, (usize, usize, &str)> = HashMap::new();
    for (at, song) in songs.enumerate() {
        for (i, (id, name)) in song.artists.iter().enumerate() {
            count.entry(id).or_insert((0, at, name)).0 += if i == 0 { 3 } else { 1 };
        }
    }
    let mut all: Vec<_> = count.into_iter().collect();
    all.sort_by_key(|(_, (n, at, _))| (std::cmp::Reverse(*n), *at));
    all.into_iter().map(|(id, (_, _, name))| Found { id: id.into(), name: name.into(), image: None }).collect()
}

fn checked(uris: &[String]) -> Result<String, String> {
    let fine = |u: &String| u.strip_prefix("spotify:").and_then(|u| u.split_once(':')).is_some_and(|(kind, id)| ["track", "artist"].contains(&kind) && plain(id));
    if uris.is_empty() || uris.len() > 40 || !uris.iter().all(fine) {
        return Err("Canopy can only save songs and follow artists.".into());
    }
    Ok(uris.join(","))
}
