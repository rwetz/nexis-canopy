// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

//! Sign-in to tree against a fake Spotify, Wikidata and MusicBrainz. Every
//! name and token here is made up.

use std::sync::Arc;

use super::*;

const CLIENT: &str = "0123456789abcdef0123456789abcdef";

#[derive(Clone, Default)]
struct Memory(Arc<Mutex<Option<Vec<u8>>>>, Arc<Mutex<Option<String>>>, Arc<Mutex<Option<String>>>);

impl Vault for Memory {
    fn load(&self) -> Result<Option<Vec<u8>>, String> {
        Ok(lock(&self.0).clone())
    }
    fn save(&self, secret: &[u8]) -> Result<(), String> {
        *lock(&self.0) = Some(secret.to_vec());
        Ok(())
    }
    fn clear(&self) -> Result<(), String> {
        *lock(&self.0) = None;
        Ok(())
    }
    fn client(&self) -> Option<String> {
        lock(&self.1).clone()
    }
    fn keep_client(&self, id: &str) {
        *lock(&self.1) = Some(id.into());
    }
    fn genius(&self) -> Option<String> {
        lock(&self.2).clone()
    }
    fn keep_genius(&self, token: Option<&str>) -> Result<(), String> {
        *lock(&self.2) = token.map(String::from);
        Ok(())
    }
}

type Reply = (u16, &'static str, String);
type Log = Arc<Mutex<Vec<String>>>;

/// Serves `reply(request line and body)` and logs each request.
fn serve(reply: impl Fn(&str) -> Reply + Send + 'static) -> (String, Log) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let log = Log::default();
    let seen = log.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut data = Vec::new();
            let mut chunk = [0u8; 4096];
            let request = loop {
                let n = stream.read(&mut chunk).unwrap_or(0);
                data.extend_from_slice(&chunk[..n]);
                let text = String::from_utf8_lossy(&data).into_owned();
                if let Some((head, body)) = text.split_once("\r\n\r\n") {
                    let length = head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length: ").map(|v| v.parse::<usize>().unwrap()));
                    if body.len() >= length.unwrap_or(0) {
                        let auth = head.lines().find(|l| l.to_ascii_lowercase().starts_with("authorization")).unwrap_or("");
                        break format!("{} {auth} {body}", head.lines().next().unwrap());
                    }
                }
                if n == 0 {
                    break String::new();
                }
            };
            lock(&seen).push(request.clone());
            let (status, headers, body) = reply(&request);
            let _ = write!(stream, "HTTP/1.1 {status} X\r\n{headers}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
        }
    });
    (base, log)
}

fn app(base: &str, vault: &Memory, file: Option<PathBuf>) -> Spotify {
    let hosts = Hosts {
        accounts: base.into(),
        api: base.into(),
        wikidata: format!("{base}/sparql"),
        musicbrainz: format!("{base}/mb"),
        listenbrainz: format!("{base}/lb"),
        wikipedia: format!("{base}/wiki"),
        genius: format!("{base}/genius"),
        musicbrainz_pace: Duration::ZERO,
    };
    Spotify::new(hosts, Box::new(vault.clone()), file)
}

/// What the browser does once the listener agrees: go back to the app.
fn agree(page: &str) -> Result<(), String> {
    let page = url::Url::parse(page).unwrap();
    let field = |n: &str| page.query_pairs().find(|(k, _)| k == n).unwrap().1.into_owned();
    let (back, state) = (field("redirect_uri"), field("state"));
    assert!(back.starts_with("http://127.0.0.1:") && back.ends_with("/callback"));
    std::thread::spawn(move || {
        // a forged answer first: it must not end the sign-in
        let _ = ureq::get(format!("{back}?code=forged&state=wrong")).call();
        let _ = ureq::get(format!("{back}?code=real&state={state}")).call();
    });
    Ok(())
}

fn ok(body: &str) -> Reply {
    (200, "", body.into())
}

fn token(n: u32) -> Reply {
    ok(&format!(r#"{{"access_token":"access{n}","refresh_token":"refresh{n}","expires_in":3600,"scope":"{SCOPE}"}}"#))
}

fn saved(refresh: &str) -> Memory {
    let m = Memory::default();
    m.save(format!(r#"{{"client_id":"{CLIENT}","name":"Test","refresh_token":"{refresh}"}}"#).as_bytes()).unwrap();
    m
}

/// Signed in with everything this version asks for.
fn allowed() -> Memory {
    let m = Memory::default();
    m.save(format!(r#"{{"client_id":"{CLIENT}","name":"Test","refresh_token":"refresh0","scope":"{SCOPE}"}}"#).as_bytes()).unwrap();
    m
}

fn connected() -> Connection {
    Connection::Connected { name: Some("Test".into()), live: true, playlists: true, full: true, client_id: CLIENT.into() }
}

#[test]
fn signs_in_fills_the_tree_and_forgets_it_all() {
    let busy = AtomicU64::new(0);
    let (base, log) = serve(move |r| match r {
        _ if r.contains("/api/token") && r.contains("code=real") && r.contains("code_verifier=") => token(1),
        _ if r.starts_with("GET /me ") => ok(r#"{"display_name":"Test"}"#),
        _ if r.contains("/me/top/artists") => {
            ok(r#"{"items":[{"id":"a1","name":"Known"},{"id":"a2","name":"Small"},{"id":"a3","name":"Untagged"},{"id":"a4","name":"Nobody"}]}"#)
        }
        _ if r.contains("/sparql") && r.contains("P434") => ok(r#"{"results":{"bindings":[]}}"#),
        _ if r.contains("/sparql") => ok(r#"{"results":{"bindings":[{"id":{"value":"a1"},"l":{"value":"popular music"}}]}}"#),
        // MusicBrainz is mostly busy
        _ if r.contains("/mb/") && busy.fetch_add(1, Ordering::SeqCst) % 5 != 4 => (503, "", "{}".into()),
        _ if r.contains("/mb/url") => {
            let link = |n: u8| format!(r#"{{"resource":"https://open.spotify.com/artist/a{n}","relations":[{{"artist":{{"id":"mb{n}"}}}}]}}"#);
            ok(&format!(r#"{{"urls":[{},{},{}]}}"#, link(1), link(2), link(3)))
        }
        _ if r.contains("/mb/artist?query=artist%3A%22Nobody%22") => {
            ok(r#"{"artists":[{"id":"mb4","name":"nobody","begin-area":{"name":"Chicago"}},{"id":"mb9","name":"Nobody Else"}]}"#)
        }
        _ if r.contains("/lb/similar-artists") && r.contains("mb4") => ok(r#"[{"artist_mbid":"mb4"},{"artist_mbid":"mb2"}]"#),
        _ if r.contains("/artists/a4/albums") => ok(r#"{"items":[{"artists":[{"id":"a4"},{"id":"a1"}]},{"artists":[{"id":"a1"}]}]}"#),
        _ if r.contains("/mb/artist?query=arid") && !r.contains("mb1") => ok(r#"{"artists":[{"id":"mb2","tags":[{"name":"drill","count":3}]}]}"#),
        _ if r.contains("/mb/artist?query=") => ok(
            r#"{"artists":[{"id":"mb1","tags":[{"name":"Britpop","count":2}]},{"id":"mb2","tags":[{"name":"stray","count":1},{"name":"hip hop","count":9},{"name":"no","count":0}]},{"id":"mb3"}]}"#,
        ),
        _ if r.contains("/mb/artist/mb3") => ok(r#"{"release-groups":[{"genres":[{"name":"dub"}]},{"genres":[{"name":"dub"},{"name":"ska"}]}]}"#),
        _ => (404, "", "{}".into()),
    });
    let file = std::env::temp_dir().join(format!("canopy-test-{}/genres.json", std::process::id()));
    let vault = Memory::default();
    let s = app(&base, &vault, Some(file.clone()));
    assert_eq!(s.connection().unwrap(), Connection::None { client_id: None });
    assert_eq!(s.connect(CLIENT, agree).unwrap(), connected());

    let library = s.library("short_term").unwrap();
    assert_eq!(library.waiting, 4);
    // one batch settles everybody but the two without tags
    let step = s.more_genres("short_term").unwrap();
    assert_eq!(step.genres["a1"].genres, ["popular music", "britpop"]);
    assert_eq!(step.genres["a2"].genres, ["hip hop", "stray"]);
    assert!(step.genres["a2"].votes[1] < 0.2);
    assert_eq!(step.waiting, 2);
    let step = s.more_genres("short_term").unwrap();
    assert_eq!((step.genres["a3"].genres.clone(), step.waiting), (vec!["dub".to_string(), "ska".into()], 1));
    // nobody tagged the last one: found by name, then judged by the company they keep
    let last = loop {
        let step = s.more_genres("short_term").unwrap();
        if step.waiting == 0 {
            break step.genres["a4"].clone();
        }
    };
    assert_eq!((last.genres.len(), last.area.as_deref()), (0, Some("chicago")));
    assert_eq!(last.near, [vec!["drill".to_string()], vec!["popular music".into(), "britpop".into()]]);

    // a restart: still signed in, and nothing is looked up twice
    let asked = || lock(&log).iter().filter(|r| r.contains("/sparql") || r.contains("/mb/")).count();
    let before = asked();
    let again = app(&base, &vault, Some(file.clone()));
    assert_eq!(again.connection().unwrap(), connected());
    let all: Vec<String> = ["a1", "a2", "a3", "a4"].map(String::from).into();
    let who: Vec<Who> = all.iter().map(|id| Who { id: id.clone(), name: "x".into() }).collect();
    again.genres.step(&again.http, &again.hosts, &who, &|_| vec![], None, &|| true).unwrap();
    assert_eq!((again.genres.waiting(&all), asked()), (0, before));

    s.disconnect().unwrap();
    // all gone but the client ID, so signing in again is one click
    assert_eq!(s.connection().unwrap(), Connection::None { client_id: Some(CLIENT.into()) });
    assert!(vault.load().unwrap().is_none() && !file.exists());
    let _ = std::fs::remove_dir(file.parent().unwrap());
}

#[test]
fn asks_genius_about_whoever_nobody_else_knows() {
    let (base, log) = serve(|r| match r {
        _ if r.contains("/genius/") && !r.contains("Bearer right") => (401, "", "{}".into()),
        _ if r.contains("/genius/search") => {
            let hit = |id: u8, name: &str| format!(r#"{{"result":{{"primary_artist":{{"id":{id},"name":"{name}"}}}}}}"#);
            ok(&format!(r#"{{"response":{{"hits":[{},{},{},{},{}]}}}}"#, hit(1, "Rapper"), hit(2, "Maker"), hit(3, "Twin"), hit(4, "Twin"), hit(1, "rapper")))
        }
        _ if r.contains("/genius/artists/1?") => ok(r#"{"response":{"artist":{"description":{"plain":"A plugg rapper from Atlanta."}}}}"#),
        _ if r.contains("/genius/artists/2/songs") => {
            let song = r#"{"primary_artist":{"id":9,"name":"Star"},"featured_artists":[]}"#;
            ok(&format!(r#"{{"response":{{"songs":[{song},{song},{song},{song}]}}}}"#))
        }
        _ if r.contains("/genius/artists/2?") => ok(r#"{"response":{"artist":{"description":{"plain":"?"}}}}"#),
        _ if r.contains("/mb/artist?query=artist%3A%22Star%22") => ok(r#"{"artists":[{"id":"mb9","name":"Star"}]}"#),
        _ if r.contains("/mb/artist?query=arid") => ok(r#"{"artists":[{"id":"mb9","tags":[{"name":"trap","count":3}]}]}"#),
        _ if r.contains("/sparql") => ok(r#"{"results":{"bindings":[]}}"#),
        _ => (404, "", "{}".into()),
    });
    let vault = saved("refresh0");
    let s = app(&base, &vault, None);
    let who: Vec<Who> = [("a1", "Rapper"), ("a2", "Maker"), ("a3", "Twin")].map(|(id, name)| Who { id: id.into(), name: name.into() }).into();
    let ids: Vec<String> = who.iter().map(|w| w.id.clone()).collect();
    let run = || {
        while s.genres.waiting(&ids) > 0 {
            s.genres.step(&s.http, &s.hosts, &who, &|_| vec![], vault.genius().as_deref(), &|| true).unwrap();
        }
    };
    run();
    assert!(!lock(&log).iter().any(|r| r.contains("/genius/")), "never without a token");
    assert!(s.set_genius(Some("wrong")).is_err() && !s.has_genius());
    s.set_genius(Some(" right ")).unwrap();
    run();
    assert_eq!(s.genres.of("a1").near, [vec!["plugg music".to_string()]]);
    assert_eq!(s.genres.of("a2").near, [vec!["hip-hop production".to_string()]]);
    assert!(s.genres.of("a3").near.is_empty(), "two artists of one name");
    s.set_genius(None).unwrap();
    assert!(!s.has_genius());
}

#[test]
fn keeps_the_new_refresh_token_and_notices_the_end_of_a_sign_in() {
    let (base, _) = serve(|r| match r {
        _ if r.contains("refresh_token=refresh0") => token(1),
        _ if r.contains("/api/token") => (400, "", r#"{"error":"invalid_grant"}"#.into()),
        _ if r.contains("/me/top/artists") => (401, "", "{}".into()),
        _ => (404, "", "{}".into()),
    });
    let vault = saved("refresh0");
    let s = app(&base, &vault, None);
    s.access_token(None).unwrap();
    assert!(String::from_utf8(vault.load().unwrap().unwrap()).unwrap().contains("refresh1"));
    // 401, then the refresh is turned down as well
    assert!(s.library("short_term").unwrap_err().contains("Connect again"));
    assert_eq!(s.connection().unwrap(), Connection::Expired { client_id: CLIENT.into() });
}

#[test]
fn reads_what_is_playing_and_explains_a_genre() {
    let song = r#"{"id":"t1","name":"Song","duration_ms":5000,"artists":[{"id":"a1","name":"Known"}],"album":{"name":"Album","images":[{"url":"big","width":640},{"url":"mid","width":300},{"url":"small","width":64}]}}"#;
    let asked = AtomicU64::new(0);
    let (base, _) = serve(move |r| match r {
        _ if r.contains("/api/token") => token(1),
        _ if r.contains("currently-playing") => match asked.fetch_add(1, Ordering::SeqCst) {
            0 => ok(&format!(r#"{{"is_playing":true,"progress_ms":1000,"currently_playing_type":"track","item":{song}}}"#)),
            1 => ok(r#"{"is_playing":false,"currently_playing_type":"track","item":{"id":null,"name":"Mine","artists":[{"id":null,"name":"Me"}]}}"#),
            2 => ok(r#"{"is_playing":true,"currently_playing_type":"ad","item":null}"#),
            _ => (204, "", String::new()),
        },
        // a file of the listener's own has no ID
        _ if r.contains("recently-played") => ok(&format!(r#"{{"items":[{{"track":{song}}},{{"track":{{"id":null,"name":"Mine","artists":[]}}}}]}}"#)),
        _ if r.contains("/wiki/rage_music") => {
            ok(r#"{"type":"standard","extract":"Rage is a microgenre of trap music.","content_urls":{"desktop":{"page":"https://en.wikipedia.org/wiki/Rage_music"}}}"#)
        }
        _ if r.contains("/wiki/rage") => ok(r#"{"type":"standard","extract":"Rage is intense anger."}"#),
        _ => (404, "", "{}".into()),
    });
    let s = app(&base, &saved("refresh0"), None);
    let first = s.now_playing().unwrap().unwrap();
    assert_eq!((first.on, first.kind.as_str(), first.at, first.length), (true, "track", Some(1000), Some(5000)));
    let now = first.track.unwrap();
    assert_eq!((now.name.as_str(), now.image.as_deref()), ("Song", Some("mid")));
    let own = s.now_playing().unwrap().unwrap();
    assert_eq!((own.on, own.kind.as_str(), own.title.as_deref(), own.by.as_deref()), (false, "local", Some("Mine"), Some("Me")));
    assert_eq!(s.now_playing().unwrap().unwrap().kind, "ad");
    assert_eq!(s.now_playing().unwrap(), None);
    assert_eq!(s.last_played().unwrap(), [now]);
    assert!(s.about_genre("rage").unwrap().unwrap().text.contains("trap"));
    // a sign-in from before "now playing" existed says so
    assert!(matches!(s.connection().unwrap(), Connection::Connected { live: false, .. }));
}

#[test]
fn stops_asking_when_out_of_quota_and_waits_out_a_rate_limit() {
    let (base, log) = serve(|r| match r {
        _ if r.contains("/api/token") => token(1),
        _ if r.contains("short_term") => (429, "Retry-After: 7200\r\n", r#"{"error":{"status":429,"reason":"QUOTA_EXCEEDED"}}"#.into()),
        _ => (429, "Retry-After: 600\r\n", r#"{"error":{"status":429}}"#.into()),
    });
    let s = app(&base, &saved("refresh0"), None);
    assert!(s.library("long_term").unwrap_err().contains("10 minutes"));
    assert!(s.library("short_term").unwrap_err().contains("2 hours"));
    let asked = lock(&log).len();
    assert!(s.library("short_term").is_err());
    assert_eq!(lock(&log).len(), asked);
}

#[test]
fn cancel_and_decline_leave_nothing_behind() {
    let (base, _) = serve(|_| (404, "", "{}".into()));
    let vault = Memory::default();
    let s = app(&base, &vault, None);
    let declined = s.connect(CLIENT, |page| {
        let page = url::Url::parse(page).unwrap();
        let field = |n: &str| page.query_pairs().find(|(k, _)| k == n).unwrap().1.into_owned();
        let back = format!("{}?error=access_denied&state={}", field("redirect_uri"), field("state"));
        std::thread::spawn(move || ureq::get(back).call().map(|_| ()));
        Ok(())
    });
    assert!(declined.unwrap_err().contains("declined"));
    let cancelled = s.connect(CLIENT, |_| {
        s.cancel_connect();
        Ok(())
    });
    assert_eq!(cancelled.unwrap_err(), CANCELLED);
    assert!(vault.load().unwrap().is_none());
}

#[test]
fn makes_a_private_playlist_only_when_allowed() {
    let (base, log) = serve(|r| match r {
        _ if r.contains("/api/token") => token(1),
        _ if r.starts_with("POST /me/playlists ") => (201, "", r#"{"id":"p1"}"#.into()),
        _ if r.starts_with("POST /playlists/p1/items ") => (201, "", r#"{"snapshot_id":"x"}"#.into()),
        _ => (404, "", "{}".into()),
    });
    let songs = ["t1".to_string(), "t2".into()];
    // a sign-in from before playlists existed: nothing is sent
    assert!(app(&base, &saved("refresh0"), None).create_playlist("Dub", &songs, None).unwrap_err().contains("once more"));
    assert!(lock(&log).is_empty());

    let vault = allowed();
    let s = app(&base, &vault, None);
    // the server does not take covers: the playlist is made all the same
    let made = s.create_playlist(" Dub ", &songs, Some("aGk=")).unwrap();
    assert_eq!((made.url.as_str(), made.covered), ("https://open.spotify.com/playlist/p1", false));
    let sent = lock(&log).clone();
    assert!(sent.iter().any(|r| r.contains(r#""name":"Dub""#) && r.contains(r#""public":false"#)));
    assert!(sent.iter().any(|r| r.contains(r#"["spotify:track:t1","spotify:track:t2"]"#)));
}

#[test]
fn controls_playback_on_whatever_device_is_open() {
    let (base, log) = serve(|r| match r {
        _ if r.contains("/api/token") => token(1),
        _ if r.contains("/me/player/devices") => ok(r#"{"devices":[{"id":"phone","type":"Smartphone"},{"id":"pc","type":"Computer"}]}"#),
        _ if r.contains("/me/player/previous") => (403, "", r#"{"error":{"status":403,"reason":"UNKNOWN"}}"#.into()),
        _ if r.contains("device_id=pc") || r.contains("/pause") || r.contains("/seek") => (204, "", String::new()),
        _ if r.contains("/me/player/") => (404, "", r#"{"error":{"status":404,"reason":"NO_ACTIVE_DEVICE"}}"#.into()),
        _ => (404, "", "{}".into()),
    });
    assert!(app(&base, &saved("refresh0"), None).control("pause", None).unwrap_err().contains("once more"));
    assert!(lock(&log).is_empty());

    let s = app(&base, &allowed(), None);
    s.control("pause", None).unwrap();
    s.control("seek", Some(9000)).unwrap();
    s.play_tracks(&["t1".into(), "t2".into()]).unwrap();
    assert_eq!(s.queue_tracks(&["t3".into()]).unwrap(), 1);
    assert!(s.control("previous", None).unwrap_err().contains("right now"));
    assert!(s.play_tracks(&["t1&x=".into()]).is_err());
    let sent = lock(&log).clone();
    for want in ["PUT /me/player/pause ", "PUT /me/player/seek?position_ms=9000 ", "PUT /me/player/play?device_id=pc ", "POST /me/player/queue?uri=spotify:track:t3&device_id=pc "] {
        assert!(sent.iter().any(|r| r.starts_with(want)), "{want}");
    }
}

#[test]
fn grows_trees_from_the_shelf_and_from_playlists() {
    let song = |id: &str, by: &str| format!(r#"{{"id":"{id}","name":"Song","artists":[{{"id":"{by}","name":"{by}"}}],"album":{{"name":"Album","release_date":"1997-05"}}}}"#);
    let (one, two, three) = (song("t1", "a1"), song("t2", "a2"), song("t3", "a2"));
    let (base, log) = serve(move |r| match r {
        _ if r.contains("/api/token") => token(1),
        _ if r.starts_with("GET /me ") => ok(r#"{"id":"me"}"#),
        _ if r.contains("/me/top/artists") => ok(r#"{"items":[{"id":"a1","name":"Played"}]}"#),
        _ if r.contains("/me/tracks") => ok(&format!(
            r#"{{"total":3,"items":[{{"added_at":"2021-03-09T00:00:00Z","track":{one}}},{{"added_at":"2020-01-01T00:00:00Z","track":{two}}},{{"added_at":"2019-01-01T00:00:00Z","track":{three}}}]}}"#
        )),
        _ if r.contains(" /artists/a2 ") => ok(r#"{"images":[{"url":"face","width":320}]}"#),
        _ if r.contains("/me/following") => ok(r#"{"artists":{"items":[{"id":"a3","name":"Followed"}],"cursors":{"after":null}}}"#),
        _ if r.contains("/me/playlists") => ok(r#"{"items":[{"id":"p1","name":"Mine","owner":{"id":"me"},"items":{"total":1}},{"id":"p2","name":"Theirs","owner":{"id":"you"}}]}"#),
        _ if r.contains("/playlists/p1/items") => ok(&format!(r#"{{"items":[{{"item":{two}}}]}}"#)),
        _ if r.contains("/me/library/contains") => ok("[true,false]"),
        _ if r.contains(" /me/library?") => (200, "", String::new()),
        _ => (404, "", "{}".into()),
    });
    let s = app(&base, &allowed(), None);
    let who = |source: &str| s.library(source).unwrap().artists.into_iter().map(|a| a.id).collect::<Vec<_>>();
    assert_eq!(who("saved"), ["a2", "a1", "a3"]);
    assert_eq!(who("forgotten"), ["a2", "a3"]);
    assert_eq!(who("playlist:p1"), ["a2"]);
    assert_eq!(s.playlists().unwrap().iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Mine"]);
    assert_eq!(s.picture("a2").unwrap().as_deref(), Some("face"));
    let shelf = s.shelf().unwrap();
    assert_eq!((shelf.songs[0].added.as_str(), shelf.songs[0].track.year, shelf.cut), ("2021-03-09", Some(1997), 0));

    assert_eq!(s.is_kept(&["spotify:artist:a1".into(), "spotify:track:t1".into()]).unwrap(), [true, false]);
    s.keep("spotify:artist:a1", true).unwrap();
    s.keep("spotify:track:t1", false).unwrap();
    assert!(s.keep("spotify:playlist:p1", true).is_err());
    let sent = lock(&log).clone();
    assert!(sent.iter().any(|r| r.starts_with("PUT /me/library?uris=spotify:artist:a1 ")));
    assert!(sent.iter().any(|r| r.starts_with("DELETE /me/library?uris=spotify:track:t1 ")));
}
