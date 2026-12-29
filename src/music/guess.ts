// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * The best guess for an artist nobody wrote a genre down for, from the artists
 * they are played with or made records with. Starting from the family most of
 * them share, it goes on to a narrower genre for as long as enough of them
 * agree. Chicago drill in the company of somebody from Chicago speaks for drill. Pure.
 */

import type { Artist, Taxonomy } from "./types";

/** The part of the company that has to share a genre before it is the guess. */
const AGREE = 0.34;
/** What a local kind of a genre is worth to somebody from there. */
const LOCAL = 0.2;

export function guessGenre({ near, area }: Artist, taxonomy: Taxonomy, roots: ReadonlySet<string>, spell: (g: string) => string | null): string | null {
  // each artist speaks once for a genre and everything above it
  const count = new Map<string, number>();
  let speakers = 0;
  for (const list of near ?? []) {
    const said = new Set<string>();
    const say = (g: string) => {
      if (said.has(g)) return;
      said.add(g);
      if (!roots.has(g)) (taxonomy[g] ?? []).forEach(say);
    };
    for (const raw of list) {
      const g = spell(raw);
      if (g) say(g);
    }
    if (said.size) speakers++;
    for (const g of said) count.set(g, (count.get(g) ?? 0) + 1);
  }
  const local = [...count.keys()].filter((g) => area && g.includes(area));
  const share = (g: string) => count.get(g)! / speakers + (local.some((l) => taxonomy[l]?.includes(g)) ? LOCAL : 0);
  const best = (from: string[]) => from.sort((a, b) => share(b) - share(a) || (a < b ? -1 : 1))[0] ?? null;
  let at = best([...count.keys()].filter((g) => roots.has(g)));
  while (at) {
    const here = at;
    const next = best([...count.keys()].filter((g) => !roots.has(g) && !local.includes(g) && taxonomy[g]?.includes(here) && share(g) >= AGREE));
    if (!next) break;
    at = next;
  }
  return at;
}
