import { invoke } from "@tauri-apps/api/core";
import { IN_TAURI } from "@nexis/design";
import type { Artist, Family, Library, Placings, Players, Taxonomy, TimeRange, Track } from "./music/types";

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

/** `live`: may read what is playing. Expired: Spotify ended the sign-in (it does after 180 days), and one click renews it. */
export type Connection = { kind: "none" } | { kind: "connected"; name: string | null; live: boolean; clientId: string } | { kind: "expired"; clientId: string };

export const connection = () => call<Connection>("connection", undefined, { kind: "none" });
/** Opens the browser and resolves once Spotify has answered. */
export const connect = (clientId: string) => call<Connection>("connect", { clientId });
export const cancelConnect = () => call<void>("cancel_connect");
/** Forgets the account and everything loaded from it. */
export const disconnect = () => call<void>("disconnect");

/** The listener's top artists, most played first: the sample until Spotify is connected. */
export async function loadLibrary(range: TimeRange): Promise<Library> {
  if ((await connection()).kind !== "none") return call<Library>("load_library", { range });
  const { default: sample } = await import("./data/sample-library.json");
  const genres = sample.artists as Record<string, string[]>;
  const artists: Artist[] = sample.ranges[range].map((name) => ({ id: name, name, genres: genres[name] }));
  return { source: "sample", artists, waiting: 0 };
}

/** Look up a few more genres. Call again until `waiting` is 0. */
export const moreGenres = (range: TimeRange) => call<{ genres: Record<string, string[]>; waiting: number }>("more_genres", { range });

/** The songs played most in a time range. The sample has none. */
export const loadTracks = (range: TimeRange) => call<Track[]>("load_tracks", { range }, []);
export const nowPlaying = () => call<Track | null>("now_playing", undefined, null);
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
export async function loadGenres(): Promise<{ taxonomy: Taxonomy; families: Family[]; players: Players }> {
  const [taxonomy, families, players] = await Promise.all([import("./data/taxonomy.json"), import("./data/families.json"), import("./data/players.json")]);
  return { players: players.default as Players, taxonomy: taxonomy.default as Taxonomy, families: families.default as Family[] };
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
