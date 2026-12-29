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
  alternative: "alternative rock",
  rock: "rock music",
  "singer/songwriter": "singer-songwriter",
  neoclassical: "classical music",
  "detroit hip hop": "detroit rap",
  "flint hip hop": "flint rap",
};

/**
 * The word that says what a genre is, for names nobody listed: "desert trap"
 * is a trap. The first match wins, so the narrow ones come first.
 */
const HEADS: [RegExp, string][] = [
  [/(trap|drill|plugg|phonk)$/, "trap music"],
  [/(hip[- ]?hop|rap|crunk|boom bap)$|^(hip[- ]?hop|rap)\b/, "hip-hop"],
  [/r&b$|^r&b\b/, "contemporary r&b"],
  [/(soul|funk|gospel|disco|boogie)$/, "rhythm and blues"],
  [/(metal|metalcore|deathcore|djent|grindcore|doom|sludge)$/, "metal music"],
  [/(punk|hardcore|emo|screamo)$/, "punk rock"],
  [/(rock|grunge|shoegaze|indie)$/, "rock music"],
  [/(techno|house|trance|dubstep|step|edm|electro|electronica|electronic|breaks|breakbeat|wave|synth|garage|rave|bass|hardstyle|gabber|jungle|downtempo|chillout|club)$/, "electronic music"],
  [/ambient$/, "ambient music"],
  [/(jazz|swing|bop|big band)$/, "jazz"],
  [/blues$/, "blues"],
  [/\b(reggae|ska|dancehall|riddim|soca|dub)$/, "reggae"],
  [/^(cumbia|salsa|bachata|merengue|bolero|samba|tango|corrido|rumba|bossa|mariachi|banda|norte|latin)|(latino|latina|mexicano|cumbia|salsa|samba|tango|corridos?|flamenco)$/, "latin music"],
  [/(country|bluegrass|honky[- ]tonk|americana)$/, "country music"],
  [/(folk|ballads?|shanty|traditional)$/, "folk music"],
  [/(classical|opera|baroque|chant|orchestral|symphony|concerto|choral)$/, "classical music"],
  [/(soundtrack|score|musical|theatre|comedy|game music)$/, "film score"],
  [/(noise|experimental|avant-garde|musique concrète)$/, "experimental music"],
  [/pop$|^pop\b/, "pop music"],
];

/** Where an unlisted genre belongs, or null if its name does not say. */
export const guessParent = (genre: string) => HEADS.find(([re]) => re.test(genre.toLowerCase()))?.[1] ?? null;

const bare = (g: string) =>
  g
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/(.)music$/, "$1");

/**
 * The taxonomy with this library's unlisted genres added where their names say
 * they go, so "Desert Trap" gets a branch of its own instead of being lost.
 */
export function grow(taxonomy: Taxonomy, families: readonly Family[], genres: Iterable<string>): Taxonomy {
  const spell = speller(taxonomy, families);
  const extra: Taxonomy = {};
  for (const raw of genres) {
    const g = raw.toLowerCase();
    if (extra[g] || spell(g)) continue;
    const parent = guessParent(g);
    const known = parent && spell(parent);
    if (known) extra[g] = [known];
  }
  return Object.keys(extra).length ? { ...taxonomy, ...extra } : taxonomy;
}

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
