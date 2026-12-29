// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! What Genius says about an artist nobody else knows. Only with the
//! listener's own access token, only through the official API (its terms forbid
//! scraping and collecting), and only for artists every other source gave up on.
//!
//! Genius has no genres. But its page may say "drill rapper from Chicago", and
//! its songs say who they work with and whether they produce. Only the genre
//! words found that way are kept, never Genius's own text.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use serde_json::Value;

/// The start of a description is about the artist, the rest about their life.
const INTRO: usize = 400;
const MOST_PARTNERS: usize = 8;
/// After one of these, a single word is meant as a genre: "drill rapper", but not "a drill".
const ROLES: [&str; 14] = ["rapper", "rappers", "artist", "producer", "musician", "singer", "songwriter", "music", "band", "group", "duo", "scene", "beats", "collective"];

pub struct Genius<'a> {
    pub http: &'a ureq::Agent,
    pub host: &'a str,
    pub token: &'a str,
}

#[derive(Default, Debug, PartialEq)]
pub struct Said {
    pub genres: Vec<String>,
    pub producer: bool,
    /// Names of the artists they share songs with, most often first.
    pub partners: Vec<String>,
}

impl Genius<'_> {
    pub fn check(&self) -> Result<(), String> {
        match self.get("/search?q=music")? {
            Some(_) => Ok(()),
            None => Err("Genius does not accept this token. Copy the client access token, not the client ID or secret.".into()),
        }
    }

    pub fn about(&self, name: &str) -> Result<Said, String> {
        let query: String = url::form_urlencoded::byte_serialize(name.as_bytes()).collect();
        let found = self.get(&format!("/search?q={query}"))?.unwrap_or(Value::Null);
        // with two artists of that name there is no telling who is meant
        let same: HashSet<i64> = found["hits"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|h| &h["result"]["primary_artist"])
            .filter(|a| a["name"].as_str().is_some_and(|n| n.trim().to_lowercase() == name.trim().to_lowercase()))
            .filter_map(|a| a["id"].as_i64())
            .collect();
        let [id] = same.into_iter().collect::<Vec<_>>()[..] else {
            return Ok(Said::default());
        };
        let page = self.get(&format!("/artists/{id}?text_format=plain"))?.unwrap_or(Value::Null);
        let mut said = read(page["artist"]["description"]["plain"].as_str().unwrap_or_default());
        if said.genres.iter().all(|g| g == "hip-hop") {
            let songs = self.get(&format!("/artists/{id}/songs?per_page=20&sort=popularity"))?.unwrap_or(Value::Null);
            let (partners, produces) = credits(id, &songs);
            said.partners = partners;
            said.producer |= produces;
        }
        Ok(said)
    }

    /// `None` is any answer but a good one: this is only a help.
    fn get(&self, path: &str) -> Result<Option<Value>, String> {
        let mut res = self
            .http
            .get(format!("{}{path}", self.host))
            .header("Authorization", format!("Bearer {}", self.token))
            .call()
            .map_err(|_| "Can't reach Genius.".to_string())?;
        match res.status().as_u16() {
            200 => Ok(res.body_mut().read_json::<Value>().ok().map(|mut v| v["response"].take())),
            429 => Err("Genius is busy.".into()),
            _ => Ok(None),
        }
    }
}

/// Who shares songs with this artist, and whether most of their songs are other people's.
fn credits(id: i64, songs: &Value) -> (Vec<String>, bool) {
    let (mut count, mut all, mut behind) = (HashMap::<String, usize>::new(), 0, 0);
    for song in songs["songs"].as_array().into_iter().flatten() {
        let guests = song["featured_artists"].as_array().into_iter().flatten();
        let credited: Vec<&Value> = std::iter::once(&song["primary_artist"]).chain(guests).collect();
        all += 1;
        behind += usize::from(!credited.iter().any(|a| a["id"].as_i64() == Some(id)));
        for other in credited.iter().filter(|a| a["id"].as_i64() != Some(id)).filter_map(|a| a["name"].as_str()) {
            *count.entry(other.into()).or_default() += 1;
        }
    }
    let mut partners: Vec<_> = count.into_iter().collect();
    partners.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    (partners.into_iter().map(|p| p.0).take(MOST_PARTNERS).collect(), all >= 4 && behind * 10 >= all * 7)
}

fn tokens(text: &str) -> Vec<String> {
    text.to_lowercase().split(|c: char| !c.is_alphanumeric() && c != '&').filter(|w| !w.is_empty()).map(String::from).collect()
}

/// Every genre the tree knows, and its words without a last "music".
fn known() -> &'static [(String, Vec<String>)] {
    static KNOWN: OnceLock<Vec<(String, Vec<String>)>> = OnceLock::new();
    KNOWN.get_or_init(|| {
        let all: HashMap<String, Value> = serde_json::from_str(include_str!("../../src/data/taxonomy.json")).unwrap_or_default();
        let mut out: Vec<_> = all
            .into_keys()
            .map(|g| {
                let mut words = tokens(&g);
                if words.len() > 1 && words.last().is_some_and(|w| w == "music") {
                    words.pop();
                }
                (g, words)
            })
            .collect();
        out.sort();
        out
    })
}

/// The genres a description names.
fn read(description: &str) -> Said {
    let text = tokens(&description.chars().take(INTRO).collect::<String>());
    let is = |w: &str| text.iter().any(|t| t == w);
    let rapper = is("rapper");
    let named = |words: &[String]| {
        text.windows(words.len()).enumerate().any(|(i, w)| w == words && (words.len() > 1 || text.get(i + 1).is_some_and(|next| ROLES.contains(&next.as_str()))))
    };
    // "rapper from Flint" and "Flint rapper" are both flint rap
    let local = |words: &[String]| {
        let [place, kind] = words else { return false };
        rapper && kind == "rap" && text.windows(2).any(|w| (w[0] == "from" && w[1] == *place) || (w[0] == *place && w[1] == "rapper"))
    };
    let mut genres: Vec<String> = known().iter().filter(|(_, words)| !words.is_empty() && (named(words) || local(words))).map(|(g, _)| g.clone()).collect();
    if genres.is_empty() && rapper {
        genres.push("hip-hop".into());
    }
    Said { genres, producer: is("producer") && !rapper && !is("singer"), partners: Vec::new() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_genres_out_of_a_description() {
        for (text, genres, producer) in [
            ("X is a drill rapper from Chicago, Illinois.", vec!["drill"], false),
            ("X is a rapper from Flint, Michigan.", vec!["flint rap"], false),
            ("X is a rapper who learned to drill holes.", vec!["hip-hop"], false),
            ("X is an American record producer.", vec![], true),
            ("", vec![], false),
        ] {
            let said = read(text);
            assert_eq!((said.genres, said.producer), (genres.into_iter().map(String::from).collect(), producer), "{text}");
        }
    }
}
