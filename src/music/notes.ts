// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * What a listener knows and no database does. `data/notes.json` names a genre
 * for an artist, or somebody who makes the same music; then the two always hang
 * together, and `genre` is only for when that somebody is not in the library.
 * An archive or vault account belongs with the artist it is named after. Pure.
 */

import type { Artist } from "./types";

export type Note = {
  name: string;
  genre?: string;
  like?: string;
  /** The genre is not certain: details say so. */
  guess?: boolean;
  /** Not music somebody listens to, like a sleep sound: stays out of the tree. */
  skip?: boolean;
};

/** Names as people type them: no case, no spaces, and I and l look the same. */
const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/i/g, "l");

/** "Veeze Archive" is about Veeze. The Rust side has the same rule. */
export const ownerOf = (name: string) => /^(.*\S)\s+(?:archives?|archived|vaults?)$/i.exec(name.trim())?.[1] ?? null;

export function skipped(notes: readonly Note[]) {
  const names = new Set(notes.filter((n) => n.skip).map((n) => plain(n.name)));
  return (artist: Artist) => names.has(plain(artist.name));
}

/** For each artist: their note, and the place in the list of whoever they follow. */
export function readNotes(artists: readonly Artist[], notes: readonly Note[]): { note: Note | null; lead: number | null }[] {
  const noteOf = new Map(notes.map((n) => [plain(n.name), n]));
  const at = new Map<string, number>();
  artists.forEach((a, i) => at.has(plain(a.name)) || at.set(plain(a.name), i));
  const found = artists.map((a, i) => {
    const note = noteOf.get(plain(a.name)) ?? null;
    const who = note ? note.like : ownerOf(a.name);
    const lead = who ? (at.get(plain(who)) ?? null) : null;
    return { note, lead: lead === i ? null : lead };
  });
  // to the end of the chain; a circle leads nowhere
  return found.map(({ note, lead }, i) => {
    let end = lead;
    for (let steps = 0; end !== null && found[end].lead !== null; steps++) {
      if (steps > found.length || end === i) return { note, lead: null };
      end = found[end].lead;
    }
    return { note, lead: end };
  });
}
