// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

mod commands;
mod genius;
mod genres;
mod sound;
mod spotify;

use std::sync::Arc;

use tauri::Manager;

#[cfg(target_os = "linux")]
fn is_nvidia() -> bool {
    std::path::Path::new("/proc/driver/nvidia/version").exists()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    {
        // NVIDIA + Wayland: WebKitGTK's DMA-BUF renderer crashes at first
        // paint. Forcing Mesa's EGL keeps it alive *and* keeps window alpha
        // (the 12px transparent corners); disabling DMA-BUF is the fallback
        // that keeps it alive but paints the corners black.
        // @nexis/design docs/PITFALLS.md §2: do not re-litigate.
        if is_nvidia() && std::env::var_os("APP_KEEP_HW_ACCEL").is_none()
            && std::env::var_os("__EGL_VENDOR_LIBRARY_FILENAMES").is_none()
        {
            const MESA: &str = "/usr/share/glvnd/egl_vendor.d/50_mesa.json";
            if std::path::Path::new(MESA).exists() {
                std::env::set_var("__EGL_VENDOR_LIBRARY_FILENAMES", MESA);
            } else {
                std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1"); // alive > pretty
            }
        }
        // KWin otherwise draws a server-side title bar over our own.
        if std::env::var_os("GTK_CSD").is_none() {
            std::env::set_var("GTK_CSD", "1");
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_os::init())
        // Start in the look Nexis Hub shares, if it shares one.
        .plugin(nexis_family::shared_look("nexis-canopy"))
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        // Every #[tauri::command] must be listed here, or invoke() fails at
        // runtime. `nexis-design-check` compares this list with the frontend.
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::connection,
            commands::connect,
            commands::cancel_connect,
            commands::disconnect,
            commands::load_library,
            commands::more_genres,
            commands::has_genius,
            commands::set_genius,
            commands::load_tracks,
            commands::now_playing,
            commands::last_played,
            commands::about_genre,
            commands::profile,
            commands::create_playlist,
            commands::control,
            commands::play_tracks,
            commands::queue_tracks,
            commands::up_next,
            commands::load_shelf,
            commands::load_playlists,
            commands::playlist_tracks,
            commands::load_picture,
            commands::load_albums,
            commands::load_shows,
            commands::is_kept,
            commands::keep,
            commands::listen,
            commands::stop_listening
        ])
        .setup(|app| {
            let genre_file = app.path().app_cache_dir().ok().map(|d| d.join("artist-genres.json"));
            app.manage(sound::Listener::default());
            app.manage(Arc::new(spotify::Spotify::new(spotify::Hosts::default(), Box::new(spotify::Keychain(app.config().identifier.clone())), genre_file)));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
