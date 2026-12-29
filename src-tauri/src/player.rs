// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! Playing, pausing, skipping, and what comes next. Every one of these is only
//! ever called because the listener pressed a button that says so.

use super::*;

/// As many songs as one press may start or queue.
const MOST_PLAYED: usize = 100;
const MOST_QUEUED: usize = 20;

impl Spotify {
    /// "play", "pause", "next", "previous" or "seek" (to `at` milliseconds).
    pub fn control(&self, action: &str, at: Option<u64>) -> Result<(), String> {
        let (path, body) = match action {
            "play" => ("play".to_string(), Body::Put(Value::Null)),
            "pause" => ("pause".into(), Body::Put(Value::Null)),
            "next" => ("next".into(), Body::Post(Value::Null)),
            "previous" => ("previous".into(), Body::Post(Value::Null)),
            "seek" => (format!("seek?position_ms={}", at.unwrap_or(0)), Body::Put(Value::Null)),
            _ => return Err(format!("Unknown control: {action}")),
        };
        self.press(&path, &body)
    }

    /// Play these songs now, in this order.
    pub fn play_tracks(&self, tracks: &[String]) -> Result<(), String> {
        self.press("play", &Body::Put(json!({ "uris": uris(tracks, MOST_PLAYED)? })))
    }

    /// Put these songs after the current one. Returns how many Spotify took.
    pub fn queue_tracks(&self, tracks: &[String]) -> Result<usize, String> {
        let uris = uris(tracks, MOST_QUEUED)?;
        for (done, uri) in uris.iter().enumerate() {
            match self.press(&format!("queue?uri={uri}"), &Body::Post(Value::Null)) {
                Err(e) if done == 0 => return Err(e),
                Err(_) => return Ok(done),
                Ok(()) => {}
            }
        }
        Ok(uris.len())
    }

    /// The songs that come after this one, soonest first.
    pub fn up_next(&self) -> Result<Vec<Track>, String> {
        self.allowed()?;
        let queue = self.get_signed_in(&format!("{}/me/player/queue", self.hosts.api))?;
        Ok(queue["queue"].as_array().into_iter().flatten().filter_map(track).collect())
    }

    /// Use the device that is playing. If there is none, one where Spotify is open.
    fn press(&self, path: &str, body: &Body) -> Result<(), String> {
        self.allowed()?;
        let url = format!("{}/me/player/{path}", self.hosts.api);
        let sent = match self.signed_in(|token| self.ask(&url, token, body)) {
            Err(Fail::NoDevice) => {
                let device = self.some_device()?.ok_or(Fail::NoDevice)?;
                let join = if path.contains('?') { '&' } else { '?' };
                self.signed_in(|token| self.ask(&format!("{url}{join}device_id={device}"), token, body))
            }
            sent => sent,
        };
        match sent {
            Ok(_) => Ok(()),
            // "Restriction violated": skipping back at the first song, an advert
            Err(Fail::Refused) => Err("Spotify does not allow that right now.".into()),
            Err(e) => Err(e.into()),
        }
    }

    /// The computer first: that is where the listener is looking.
    fn some_device(&self) -> Result<Option<String>, Fail> {
        let answer = self.get_signed_in(&format!("{}/me/player/devices", self.hosts.api))?;
        let open: Vec<&Value> = answer["devices"].as_array().into_iter().flatten().filter(|d| d["is_restricted"] != true).collect();
        let best = open.iter().find(|d| d["type"] == "Computer").or(open.first());
        Ok(best.and_then(|d| d["id"].as_str()).filter(|id| plain(id)).map(str::to_owned))
    }
}

fn uris(tracks: &[String], most: usize) -> Result<Vec<String>, String> {
    if tracks.is_empty() || !tracks.iter().all(|t| plain(t)) {
        return Err("There are no songs to play here.".into());
    }
    Ok(tracks.iter().take(most).map(|t| format!("spotify:track:{t}")).collect())
}
