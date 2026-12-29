// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * One spelling per genre. Wikidata says "hip-hop", MusicBrainz "hip hop",
 * Wikidata again "soul" where others write "soul music". Everything is
 * compared without case, punctuation or a last "music", and the taxonomy's own
 * spelling wins.
 */

import type { Family, Taxonomy } from "./types";

/** Names that no amount of tidying brings together. */
const SAME: Record<string, string> = {
  "r&b": "rhythm and blues",
  rap: "hip-hop",
  idm: "intelligent dance music",
  edm: "electronic dance music",
  dnb: "drum and bass",
  "punk rock": "punk music",
  "new age": "new-age music",
  indie: "indie rock",
  soundtrack: "film score",
  electropop: "electronic pop",
};

const bare = (g: string) =>
  g
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/(.)music$/, "$1");

export function speller(taxonomy: Taxonomy, families: readonly Family[]): (genre: string) => string | null {
  const roots = families.flatMap((f) => f.roots);
  const known = new Set([...roots, ...Object.keys(taxonomy)]);
  const byBare = new Map<string, string>();
  // roots last, so they win a tie
  for (const g of [...Object.keys(taxonomy), ...roots]) byBare.set(bare(g), g);
  for (const [other, g] of Object.entries(SAME)) if (known.has(g) && !byBare.has(bare(other))) byBare.set(bare(other), g);
  return (genre) => {
    const g = genre.toLowerCase();
    return known.has(g) ? g : (byBare.get(bare(g)) ?? null);
  };
}
