// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** What can be read from the songs and podcasts a listener keeps. Pure. */

import colors from "../data/shelf-colors.json";
import type { Frame } from "./seasons";
import { descendants } from "./tree";
import type { Artist, Family, GenreTree, Shelf, Show, Track, TreeNode } from "./types";

/** Oldest first. Everything before 1970 counts as the first one. The colours run round the wheel, so neighbours in time look related. */
export const DECADES = colors.decades.map((d) => ({ ...d, id: `decade:${d.from}` }));
const NO_DECADE = "other";
const decadeId = (year: number) => DECADES.filter((d) => year >= d.from).at(-1)?.id ?? DECADES[0].id;

const most = (counts: Map<string, number>) => [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
const count = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

/** Which decade's colour each node wears: when the listener's songs by an artist came out, and for a genre what most of its artists wear. */
export function decadeTint(tree: GenreTree, songs: readonly Track[]): Map<string, string> {
  const years = new Map<string, Map<string, number>>();
  const seen = new Set<string>();
  for (const s of songs) {
    if (!s.year || seen.has(s.id)) continue;
    seen.add(s.id);
    for (const [id] of s.artists) count(years.get(id) ?? years.set(id, new Map()).get(id)!, decadeId(s.year));
  }
  const out = new Map<string, string>();
  for (const n of tree.nodes.values()) if (n.artist) out.set(n.id, most(years.get(n.artist.id) ?? new Map()) ?? NO_DECADE);
  for (const n of tree.nodes.values()) {
    if (n.kind !== "genre" && n.kind !== "family") continue;
    const worn = new Map<string, number>();
    for (const d of descendants(tree, n.id)) {
      const tint = out.get(d);
      if (tree.nodes.get(d)!.kind === "artist" && tint && tint !== NO_DECADE) count(worn, tint);
    }
    out.set(n.id, most(worn) ?? NO_DECADE);
  }
  return out;
}

/** The library growing year by year, by when the first song of each artist was saved. */
export function yearsFilm(artists: readonly Artist[], shelf: Shelf): { frames: Frame[]; labels: string[] } {
  const first = new Map<string, number>();
  for (const s of shelf.songs) {
    const year = Number(s.added.slice(0, 4));
    for (const [id] of s.artists) first.set(id, Math.min(first.get(id) ?? Infinity, year));
  }
  const dated = artists.filter((a) => first.has(a.id));
  const years = [...new Set(dated.map((a) => first.get(a.id)!))].sort((a, b) => a - b);
  const frames: Frame[] = [];
  years.forEach((year, season) => {
    const joining = dated.filter((a) => first.get(a.id) === year);
    const steps = Math.min(4, joining.length);
    for (let i = 1; i <= steps; i++) {
      const here = new Set(joining.slice(0, Math.round((joining.length * i) / steps)).map((a) => a.id));
      frames.push({
        season,
        artists: dated.filter((a) => first.get(a.id)! < year || here.has(a.id)),
        fresh: season ? [...here] : [],
        hold: i < steps ? 480 : 2200,
      });
    }
  });
  return { frames, labels: years.map(String) };
}

export const PODCASTS: Family = { id: "podcasts", label: "Podcasts", color: colors.podcasts, shape: { kind: "poly", points: 8 }, roots: [] };
const SIDE = "family:podcasts";

/** The same tree with a small one next to it: a middle, and a leaf for each show. */
export function withPodcasts(tree: GenreTree, shows: readonly Show[]): GenreTree {
  if (!shows.length) return tree;
  const nodes = new Map(tree.nodes);
  const base = { family: PODCASTS, children: [], also: [], share: 0.02 };
  const leaves = shows.map((show): TreeNode => ({ ...base, id: `show:${show.id}`, kind: "show", label: show.name, parent: SIDE, depth: 1, show }));
  nodes.set(SIDE, { ...base, id: SIDE, kind: "family", label: PODCASTS.label, parent: null, depth: 0, share: 0.12, children: leaves.map((l) => l.id) });
  for (const l of leaves) nodes.set(l.id, l);
  return { ...tree, side: SIDE, nodes };
}
