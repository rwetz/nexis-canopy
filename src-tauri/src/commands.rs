// The app's Rust commands. Each is `#[tauri::command]`, takes owned/serde
// arguments, and returns a serde type or `Result<T, String>` (the Err string
// becomes the Error that src/backend.ts throws). Register it in
// `generate_handler!` in lib.rs and call it with `call("name")` from the
// frontend. Long work belongs on a thread or an async fn, with progress as
// events (docs/BACKEND.md).
use std::sync::Arc;

use serde::Serialize;
use tauri::{ipc::Channel, State};
use tauri_plugin_opener::OpenerExt;

use crate::sound::{Levels, Listener};
use crate::spotify::{About, Album, Connection, GenreStep, Library, Made, Playing, Playlist, Profile, Shelf, Show, Spotify, Track};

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
pub async fn has_genius(spotify: App<'_>) -> Result<bool, String> {
    work(spotify, |s| Ok(s.has_genius())).await
}

#[tauri::command]
pub async fn set_genius(spotify: App<'_>, token: Option<String>) -> Result<(), String> {
    work(spotify, move |s| s.set_genius(token.as_deref())).await
}

#[tauri::command]
pub async fn load_tracks(spotify: App<'_>, range: String) -> Result<Vec<Track>, String> {
    work(spotify, move |s| s.tracks(&range)).await
}

#[tauri::command]
pub async fn now_playing(spotify: App<'_>) -> Result<Option<Playing>, String> {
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

#[tauri::command]
pub async fn profile(spotify: App<'_>) -> Result<Profile, String> {
    work(spotify, |s| s.profile()).await
}

#[tauri::command]
pub async fn create_playlist(spotify: App<'_>, name: String, tracks: Vec<String>, cover: Option<String>) -> Result<Made, String> {
    work(spotify, move |s| s.create_playlist(&name, &tracks, cover.as_deref())).await
}

#[tauri::command]
pub async fn control(spotify: App<'_>, action: String, at: Option<u64>) -> Result<(), String> {
    work(spotify, move |s| s.control(&action, at)).await
}

#[tauri::command]
pub async fn play_tracks(spotify: App<'_>, tracks: Vec<String>) -> Result<(), String> {
    work(spotify, move |s| s.play_tracks(&tracks)).await
}

#[tauri::command]
pub async fn queue_tracks(spotify: App<'_>, tracks: Vec<String>) -> Result<usize, String> {
    work(spotify, move |s| s.queue_tracks(&tracks)).await
}

#[tauri::command]
pub async fn up_next(spotify: App<'_>) -> Result<Vec<Track>, String> {
    work(spotify, |s| s.up_next()).await
}

#[tauri::command]
pub async fn load_shelf(spotify: App<'_>) -> Result<Shelf, String> {
    work(spotify, |s| s.shelf()).await
}

#[tauri::command]
pub async fn load_playlists(spotify: App<'_>) -> Result<Vec<Playlist>, String> {
    work(spotify, |s| s.playlists()).await
}

#[tauri::command]
pub async fn playlist_tracks(spotify: App<'_>, id: String) -> Result<Vec<Track>, String> {
    work(spotify, move |s| s.playlist_tracks(&id)).await
}

#[tauri::command]
pub async fn load_picture(spotify: App<'_>, artist: String) -> Result<Option<String>, String> {
    work(spotify, move |s| s.picture(&artist)).await
}

#[tauri::command]
pub async fn load_albums(spotify: App<'_>, artist: String) -> Result<Vec<Album>, String> {
    work(spotify, move |s| s.albums(&artist)).await
}

#[tauri::command]
pub async fn load_shows(spotify: App<'_>) -> Result<Vec<Show>, String> {
    work(spotify, |s| s.shows()).await
}

#[tauri::command]
pub async fn is_kept(spotify: App<'_>, uris: Vec<String>) -> Result<Vec<bool>, String> {
    work(spotify, move |s| s.is_kept(&uris)).await
}

#[tauri::command]
pub async fn keep(spotify: App<'_>, uri: String, on: bool) -> Result<(), String> {
    work(spotify, move |s| s.keep(&uri, on)).await
}

/// Stream how loud the computer is, in bands from low to high.
#[tauri::command]
pub fn listen(listener: State<'_, Listener>, levels: Channel<Levels>) -> Result<(), String> {
    listener.start(move |l| levels.send(l).is_ok())
}

#[tauri::command]
pub fn stop_listening(listener: State<'_, Listener>) {
    listener.stop();
}
