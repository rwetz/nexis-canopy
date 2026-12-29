import { Channel, invoke } from "@tauri-apps/api/core";
import { IN_TAURI } from "@nexis/design";
import { DOCK, type Dock } from "./dock";
import { skipped, type Note } from "./music/notes";
import type { Album, Artist, Family, Genres, Library, Placings, Players, Playing, PlaylistInfo, Shelf, Show, Taxonomy, TimeRange, Track } from "./music/types";

/**
 * Call a Rust command. In a browser (no Tauri) it resolves `fallback` when one
 * is given, and rejects with a plain message when not, so a view can show
 * its error state instead of dying.
 */
export async function call<T>(command: string, args?: Record<string, unknown>, fallback?: T): Promise<T> {
  if (!IN_TAURI) {
    if (fallback !== undefined) return fallback;
    throw new Error(`"${command}" needs the desktop app`);
  }
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    throw e instanceof Error ? e : new Error(String(e));
  }
}

export type AppInfo = { name: string; version: string };
export const appInfo = () => call<AppInfo>("app_info", undefined, { name: "browser", version: "0.0.0" });

/** `live`: may read what is playing. `playlists`: may make private ones. `full`: also controls, the saved library and reading playlists. `clientId` is remembered even after a disconnect. Expired: Spotify ended the sign-in (it does after 180 days), and one click renews it. */
export type Connection = { kind: "none"; clientId: string | null } | { kind: "connected"; name: string | null; live: boolean; playlists: boolean; full: boolean; clientId: string } | { kind: "expired"; clientId: string };

export const connection = () => call<Connection>("connection", undefined, { kind: "none", clientId: null });
/** Opens the browser and resolves once Spotify has answered. */
export const connect = (clientId: string) => call<Connection>("connect", { clientId });
export const cancelConnect = () => call<void>("cancel_connect");
/** Forgets the account and everything loaded from it. */
export const disconnect = () => {
  albums.clear();
  pictures.clear();
  return call<void>("disconnect");
};

/** Where a tree grows from: a time range, or one of the listener's playlists. */
export type Source = TimeRange | `playlist:${string}`;
export const isRange = (s: Source): s is TimeRange => !s.startsWith("playlist:");

/** The listener's top artists, most played first: the sample until Spotify is connected. */
export async function loadLibrary(range: Source | "saved" | "forgotten"): Promise<Library> {
  if ((await connection()).kind !== "none") {
    const [library, notes] = await Promise.all([call<Library>("load_library", { range }), import("./data/notes.json")]);
    const skip = skipped(notes.default);
    return { ...library, artists: library.artists.filter((a) => !skip(a)) };
  }
  const { default: sample } = await import("./data/sample-library.json");
  const genres = sample.artists as Record<string, string[]>;
  const artists: Artist[] = sample.ranges[range as TimeRange].map((name) => ({ id: name, name, genres: genres[name] }));
  return { source: "sample", artists, waiting: 0 };
}

/** Look up a few more genres. Call again until `waiting` is 0. */
export const moreGenres = (range: string) => call<{ genres: Record<string, Genres>; waiting: number }>("more_genres", { range });

/** Whether there is a Genius token. The token itself never comes back to the window. */
export const hasGenius = () => call<boolean>("has_genius", undefined, false);
/** Tries the token before keeping it. `null` forgets it. */
export const setGenius = (token: string | null) => call<void>("set_genius", { token });

/** The songs played most in a time range. The sample has none. */
export const loadTracks = (range: TimeRange) => call<Track[]>("load_tracks", { range }, []);
export const nowPlaying = () => call<Playing | null>("now_playing", undefined, null);
export type Profile = { name: string | null; image: string | null };
export const profile = () => call<Profile>("profile");
/** Makes a private playlist in the listener's Spotify, with `cover` as a base64 JPEG. Only ever call this from a button that says so. */
export const createPlaylist = (name: string, tracks: string[], cover: string | null) => call<{ url: string; covered: boolean }>("create_playlist", { name, tracks, cover });

// The next four change what Spotify plays or keeps: only from a button that says so.
export type Action = "play" | "pause" | "next" | "previous" | "seek";
export const control = (action: Action, at?: number) => call<void>("control", { action, at: at === undefined ? null : Math.round(at) });
export const playTracks = (tracks: string[]) => call<void>("play_tracks", { tracks });
/** Returns how many were taken: it adds them one by one. */
export const queueTracks = (tracks: string[]) => call<number>("queue_tracks", { tracks });
/** Save a song or follow an artist, or undo it. */
export const keep = (uri: string, on: boolean) => call<void>("keep", { uri, on });

export const isKept = (uris: string[]) => call<boolean[]>("is_kept", { uris });
/** The songs after this one, soonest first. */
export const upNext = () => call<Track[]>("up_next");
export const loadShelf = () => call<Shelf>("load_shelf");
export const loadPlaylists = () => call<PlaylistInfo[]>("load_playlists");
export const playlistTracks = (id: string) => call<Track[]>("playlist_tracks", { id });
export const loadShows = () => call<Show[]>("load_shows");
const pictures = new Map<string, Promise<string | null>>();
/** For artists that came without one, as in playlists. Asked once per artist. */
export function loadPicture(artist: string): Promise<string | null> {
  const have = pictures.get(artist);
  if (have) return have;
  const asked = call<string | null>("load_picture", { artist });
  pictures.set(artist, asked);
  asked.catch(() => pictures.delete(artist));
  return asked;
}
const albums = new Map<string, Promise<Album[]>>();
/** Asked once per artist: the canvas and the details card both show them. */
export function loadAlbums(artist: string): Promise<Album[]> {
  const have = albums.get(artist);
  if (have) return have;
  const asked = call<Album[]>("load_albums", { artist });
  albums.set(artist, asked);
  asked.catch(() => albums.delete(artist));
  return asked;
}

/** How loud the computer is, about 45 times a second, until the returned function is called. Without the desktop app, or off Windows, nothing arrives. */
export function hear(onLevels: (levels: number[]) => void): () => void {
  if (!IN_TAURI) return () => {};
  const levels = new Channel<number[]>();
  levels.onmessage = onLevels;
  call<void>("listen", { levels }).catch(() => {});
  return () => {
    levels.onmessage = () => {};
    call<void>("stop_listening").catch(() => {});
  };
}
/** Newest first. */
export const lastPlayed = () => call<Track[]>("last_played", undefined, []);
/** Wikipedia's first lines on a genre. */
export const aboutGenre = (genre: string) => call<{ text: string; url: string } | null>("about_genre", { genre }, null);
export const searchPage = (genre: string) => `https://open.spotify.com/search/${encodeURIComponent(genre)}`;

/** Open a web page in the user's browser. */
export async function openPage(url: string): Promise<void> {
  if (!IN_TAURI) {
    window.open(url, "_blank", "noopener");
    return;
  }
  const { openUrl } = await import("@tauri-apps/plugin-opener");
  await openUrl(url);
}

/** Genre knowledge that ships with the app (Wikidata, CC0). */
export async function loadGenres(): Promise<{ taxonomy: Taxonomy; families: Family[]; players: Players; notes: Note[] }> {
  const [taxonomy, families, players, notes] = await Promise.all([import("./data/taxonomy.json"), import("./data/families.json"), import("./data/players.json"), import("./data/notes.json")]);
  return { notes: notes.default, players: players.default as Players, taxonomy: taxonomy.default as Taxonomy, families: families.default as Family[] };
}

const SETTINGS_FILE = "settings.json";

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  if (!IN_TAURI) return fallback;
  const { load } = await import("@tauri-apps/plugin-store");
  return (await (await load(SETTINGS_FILE)).get<T>(key)) ?? fallback;
}

async function saveSetting(key: string, value: unknown): Promise<void> {
  if (!IN_TAURI) return;
  const { load } = await import("@tauri-apps/plugin-store");
  const store = await load(SETTINGS_FILE);
  await store.set(key, value);
  await store.save();
}

/** Has the welcome been seen? In a browser it always counts as a first run. */
export const welcomeSeen = () => readSetting("welcomeSeen", false);
export const markWelcomeSeen = () => saveSetting("welcomeSeen", true);

/** Whether the galaxy keeps moving by itself. */
export const readAmbient = () => readSetting("ambient", true);
export const saveAmbient = (on: boolean) => saveSetting("ambient", on);

/** The background the tree grows in. */
export const readWorld = () => readSetting("world", "space");
export const saveWorld = (id: string) => saveSetting("world", id);

/** Artists the listener put on a genre by hand. Cleared on Disconnect. */
export const readPlacings = () => readSetting<Placings>("placings", {});
export const savePlacings = (p: Placings) => saveSetting("placings", p);

/** The playing card: its corner, size and whether it is there at all. */
export const readDock = () => readSetting<Partial<Dock>>("card", {}).then((d) => ({ ...DOCK, ...d }));
export const saveDock = (d: Dock) => saveSetting("card", d);
