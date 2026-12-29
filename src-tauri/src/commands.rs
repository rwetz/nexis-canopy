// The app's Rust commands. Each is `#[tauri::command]`, takes owned/serde
// arguments, and returns a serde type or `Result<T, String>` (the Err string
// becomes the Error that src/backend.ts throws). Register it in
// `generate_handler!` in lib.rs and call it with `call("name")` from the
// frontend. Long work belongs on a thread or an async fn, with progress as
// events (docs/BACKEND.md).
use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use tauri_plugin_opener::OpenerExt;

use crate::spotify::{About, Connection, GenreStep, Library, Spotify, Track};

#[derive(Serialize)]
pub struct AppInfo {
    name: String,
    version: String,
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        name: env!("CARGO_PKG_NAME").into(),
        version: env!("CARGO_PKG_VERSION").into(),
    }
}

type App<'a> = State<'a, Arc<Spotify>>;

/// All of these wait on the network, the keychain or the browser, so they run
/// off the main thread.
async fn work<T: Send + 'static>(spotify: App<'_>, job: impl FnOnce(&Spotify) -> Result<T, String> + Send + 'static) -> Result<T, String> {
    let spotify = Arc::clone(&spotify);
    tauri::async_runtime::spawn_blocking(move || job(&spotify)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn connection(spotify: App<'_>) -> Result<Connection, String> {
    work(spotify, |s| s.connection()).await
}

#[tauri::command]
pub async fn connect(app: tauri::AppHandle, spotify: App<'_>, client_id: String) -> Result<Connection, String> {
    work(spotify, move |s| {
        s.connect(&client_id, |url| app.opener().open_url(url, None::<&str>).map_err(|e| format!("Could not open your browser: {e}")))
    })
    .await
}

#[tauri::command]
pub fn cancel_connect(spotify: App<'_>) {
    spotify.cancel_connect();
}

#[tauri::command]
pub async fn disconnect(spotify: App<'_>) -> Result<(), String> {
    work(spotify, |s| s.disconnect()).await
}

#[tauri::command]
pub async fn load_library(spotify: App<'_>, range: String) -> Result<Library, String> {
    work(spotify, move |s| s.library(&range)).await
}

#[tauri::command]
pub async fn more_genres(spotify: App<'_>, range: String) -> Result<GenreStep, String> {
    work(spotify, move |s| s.more_genres(&range)).await
}

#[tauri::command]
pub async fn load_tracks(spotify: App<'_>, range: String) -> Result<Vec<Track>, String> {
    work(spotify, move |s| s.tracks(&range)).await
}

#[tauri::command]
pub async fn now_playing(spotify: App<'_>) -> Result<Option<Track>, String> {
    work(spotify, |s| s.now_playing()).await
}

#[tauri::command]
pub async fn last_played(spotify: App<'_>) -> Result<Vec<Track>, String> {
    work(spotify, |s| s.last_played()).await
}

#[tauri::command]
pub async fn about_genre(spotify: App<'_>, genre: String) -> Result<Option<About>, String> {
    work(spotify, move |s| s.about_genre(&genre)).await
}
