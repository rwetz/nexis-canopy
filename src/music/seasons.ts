// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** The growth film: a year of listening as a list of trees to show one after another. Pure. */

import type { Artist } from "./types";

export type Frame = {
  /** Index into the seasons that were given. */
  season: number;
  /** Who is in the tree, most played first. */
  artists: Artist[];
  /** IDs that were not in the season before. Empty in the first. */
  fresh: string[];
  /** Milliseconds until the next frame. */
  hold: number;
};

const parts = (n: number, most: number) => Math.min(most, n);

/** `seasons` run from the longest time range to the latest. Empty ones are skipped. */
export function growthFilm(seasons: readonly (readonly Artist[])[]): Frame[] {
  const out: Frame[] = [];
  let before: readonly Artist[] | null = null;
  seasons.forEach((now, season) => {
    if (!now.length) return;
    const had = new Set(before?.map((a) => a.id));
    const added = now.filter((a) => !had.has(a.id));
    const fresh = before ? added.map((a) => a.id) : [];
    const show = (joined: number, hold: number) => {
      const here = new Set(added.slice(0, joined).map((a) => a.id));
      out.push({ season, artists: now.filter((a) => had.has(a.id) || here.has(a.id)), fresh: fresh.filter((id) => here.has(id)), hold });
    };
    // first whoever left falls, so the new ones have room
    if (before && before.some((a) => !now.includes(a) && !now.some((b) => b.id === a.id))) show(0, 1500);
    const steps = parts(added.length, before ? 4 : 12);
    for (let i = 1; i < steps; i++) show(Math.round((added.length * i) / steps), before ? 550 : 380);
    show(added.length, 3000);
    before = now;
  });
  return out;
}
