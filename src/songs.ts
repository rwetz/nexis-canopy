// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** Which songs a branch stands for, and playing them. */

import { toast } from "@nexis/design";
import { isRange, loadShelf, loadTracks, playlistTracks, playTracks, queueTracks, type Source } from "./backend";
import { descendants } from "./music/tree";
import type { GenreTree, Track } from "./music/types";

/** With this many most played songs there is no need to look through the saved ones. */
const PLENTY = 25;
/** Spotify queues one song per request. */
const QUEUED = 20;

/**
 * The listener's songs by the artists on a branch, or by one artist: most
 * played first, then saved ones. Each song once: Spotify often lists one under
 * two IDs. In the tree of a playlist, the songs of that playlist.
 */
export async function songsOn(tree: GenreTree, node: string, source: Source, full: boolean): Promise<Track[]> {
  const here = new Set([node, ...descendants(tree, node)].filter((id) => id.startsWith("artist:")));
  const songs = new Map<string, Track>();
  const take = (some: Track[]) => {
    for (const t of some) {
      const key = `${t.name} ${t.artists[0]?.[1]}`.toLowerCase();
      if (!songs.has(key) && t.artists.some(([id]) => here.has(`artist:${id}`))) songs.set(key, t);
    }
  };
  if (!isRange(source)) take(await playlistTracks(source.slice("playlist:".length)));
  else {
    const ranges = await Promise.all((["short_term", "medium_term", "long_term"] as const).map(loadTracks));
    ranges.forEach(take);
    // an extra: without it there is still something to play
    if (full && songs.size < PLENTY) await loadShelf().then((s) => take(s.songs), () => {});
  }
  return [...songs.values()].slice(0, 100);
}

/** Start or queue a branch and say how it went. */
export async function playBranch(tree: GenreTree, node: string, source: Source, how: "now" | "later"): Promise<void> {
  const label = tree.nodes.get(node)?.label ?? "this branch";
  try {
    const songs = (await songsOn(tree, node, source, true)).map((s) => s.id);
    if (!songs.length) {
      toast(`No songs from ${label}`, { description: "None of the songs you play most or saved are by these artists." });
      return;
    }
    const count = how === "now" ? (await playTracks(songs), songs.length) : await queueTracks(songs.slice(0, QUEUED));
    toast.success(how === "now" ? `Playing ${label}` : `${label} is up next`, { description: `${count} ${count === 1 ? "song" : "songs"} of yours.` });
  } catch (e) {
    toast.error(how === "now" ? "Could not play this" : "Could not add to the queue", { description: e instanceof Error ? e.message : String(e) });
  }
}
