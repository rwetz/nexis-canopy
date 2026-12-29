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
struct Memory(Arc<Mutex<Option<Vec<u8>>>>);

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
    ok(&format!(r#"{{"access_token":"access{n}","refresh_token":"refresh{n}","expires_in":3600}}"#))
}

fn saved(refresh: &str) -> Memory {
    let m = Memory::default();
    m.save(format!(r#"{{"client_id":"{CLIENT}","name":"Test","refresh_token":"{refresh}"}}"#).as_bytes()).unwrap();
    m
}

#[test]
fn signs_in_fills_the_tree_and_forgets_it_all() {
    let (base, log) = serve(|r| match r {
        _ if r.contains("/api/token") && r.contains("code=real") && r.contains("code_verifier=") => token(1),
        _ if r.starts_with("GET /me ") => ok(r#"{"display_name":"Test"}"#),
        _ if r.contains("/me/top/artists") => ok(r#"{"items":[{"id":"a1","name":"Known"},{"id":"a2","name":"Small"},{"id":"a3","name":"Nobody"}]}"#),
        _ if r.contains("/sparql") => ok(r#"{"results":{"bindings":[{"id":{"value":"a1"},"l":{"value":"Britpop"}}]}}"#),
        _ if r.contains("/mb/url") && r.contains("artist/a2") => ok(r#"{"relations":[{"artist":{"id":"mb2"}}]}"#),
        _ if r.contains("/mb/artist/mb2") => ok(r#"{"genres":[{"name":"stray","count":1},{"name":"hip hop","count":9}]}"#),
        _ => (404, "", "{}".into()),
    });
    let file = std::env::temp_dir().join(format!("canopy-test-{}/genres.json", std::process::id()));
    let vault = Memory::default();
    let s = app(&base, &vault, Some(file.clone()));
    assert_eq!(s.connection().unwrap(), Connection::None);
    assert_eq!(s.connect(CLIENT, agree).unwrap(), Connection::Connected { name: Some("Test".into()) });

    let library = s.library("short_term").unwrap();
    assert_eq!(library.artists[0].genres, ["britpop"]);
    assert_eq!(library.waiting, 2);
    assert_eq!(s.more_genres("short_term").unwrap().genres["a2"], ["hip hop"]);
    assert_eq!(s.more_genres("short_term").unwrap().waiting, 0);

    // a restart: still signed in, and nothing is looked up twice
    let asked = lock(&log).iter().filter(|r| r.contains("/sparql") || r.contains("/mb/")).count();
    let again = app(&base, &vault, Some(file.clone()));
    assert_eq!(again.connection().unwrap(), Connection::Connected { name: Some("Test".into()) });
    again.genres.ask_wikidata(&again.http, &again.hosts, &["a1".into(), "a2".into()], &|| true).unwrap();
    assert_eq!(again.genres.waiting(&["a1".into(), "a2".into(), "a3".into()]), 0);
    assert_eq!(lock(&log).iter().filter(|r| r.contains("/sparql") || r.contains("/mb/")).count(), asked);

    s.disconnect().unwrap();
    assert_eq!(s.connection().unwrap(), Connection::None);
    assert!(vault.load().unwrap().is_none() && !file.exists());
    let _ = std::fs::remove_dir(file.parent().unwrap());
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
