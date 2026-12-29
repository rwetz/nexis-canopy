// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * Where everything sits: you in the middle, a ring per level, each branch
 * given a slice of the circle as wide as what hangs on it. Pure.
 */

import type { GenreTree, TreeNode } from "./types";

export type Placed = { x: number; y: number; r: number; angle: number };

const RING = 236;
const GAP = 12;
/** The first ring sits further out, to leave room for the big family names. */
const distance = (depth: number, ring: number) => (depth ? ring * (depth + 0.4) : 0);

/** How far an only artist circles its genre. */
export const orbitOf = (genre: number, artist: number) => genre + artist + 20;

export function radiusOf(n: TreeNode): number {
  if (n.kind === "you") return 58;
  if (n.kind === "family") return 36 + 82 * Math.sqrt(n.share);
  if (n.kind === "genre") return 19 + 68 * Math.sqrt(n.share);
  if (n.drifting) return 21;
  return 13 + 44 * Math.sqrt(n.share);
}

export function layout(tree: GenreTree): Map<string, Placed> {
  const out = new Map<string, Placed>();
  const need = new Map<string, number>();
  // the slice each branch needs at a given ring size, from the outside in
  const measure = (id: string, ring: number): number => {
    const n = tree.nodes.get(id)!;
    if (n.drifting) return 0;
    let r = radiusOf(n);
    if (n.solo && n.kind === "genre") {
      const moon = radiusOf(tree.nodes.get(n.children[0])!);
      r = orbitOf(r, moon) + moon;
      need.set(n.children[0], 0);
    }
    const own = n.depth ? (2 * r + GAP) / distance(n.depth, ring) : 0;
    const kids = n.solo ? 0 : n.children.reduce((sum, c) => sum + measure(c, ring), 0);
    const slice = Math.max(own, kids);
    need.set(id, slice);
    return slice;
  };
  let ring = RING;
  for (let used = measure(tree.root, ring); used > Math.PI * 2; used = measure(tree.root, ring)) ring *= Math.max(1.02, used / (Math.PI * 2));

  const place = (id: string, from: number, slice: number) => {
    const n = tree.nodes.get(id)!;
    const angle = from + slice / 2;
    const d = distance(n.depth, ring);
    out.set(id, { x: Math.cos(angle) * d, y: Math.sin(angle) * d, r: radiusOf(n), angle });
    if (n.solo && n.kind === "genre") {
      const moon = n.children[0];
      const r = radiusOf(tree.nodes.get(moon)!);
      const far = d + orbitOf(radiusOf(n), r);
      out.set(moon, { x: Math.cos(angle) * far, y: Math.sin(angle) * far, r, angle });
      return;
    }
    const grown = n.children.filter((c) => !tree.nodes.get(c)!.drifting);
    const kids = grown.reduce((sum, c) => sum + need.get(c)!, 0);
    // The first level fills the circle; below it, branches fan out but stay a bunch.
    const spread = n.depth === 0 ? slice / Math.max(kids, 1e-6) : Math.min(2.4, slice / Math.max(kids, 1e-6));
    let at = angle - (kids * spread) / 2;
    for (const c of grown) {
      const w = need.get(c)! * spread;
      place(c, at, w);
      at += w;
    }
  };
  // turned a little past the top, so the first (often deepest) branch grows along the wide side of a window
  place(tree.root, -Math.PI / 2 + 0.7, Math.PI * 2);

  // Artists still being looked up wait on a belt outside everything else.
  const waiting = [...tree.nodes.values()].filter((n) => n.drifting);
  if (waiting.length) {
    const edge = Math.max(ring, ...[...out.values()].map((p) => Math.hypot(p.x, p.y) + p.r));
    const room = waiting.reduce((sum, n) => sum + 2 * radiusOf(n) + GAP, 0);
    const belt = Math.max(edge + 90, room / (Math.PI * 2));
    let at = 0;
    for (const n of waiting) {
      const r = radiusOf(n);
      const angle = at + ((r + GAP / 2) / room) * Math.PI * 2;
      out.set(n.id, { x: Math.cos(angle) * belt, y: Math.sin(angle) * belt, r, angle });
      at += ((2 * r + GAP) / room) * Math.PI * 2;
    }
  }
  return out;
}

/** The radius of each level's orbit, for drawing. */
export function ringsOf(tree: GenreTree, home: Map<string, Placed>): number[] {
  const out = new Set<number>();
  for (const n of tree.nodes.values()) {
    const p = home.get(n.id)!;
    if (n.depth && !n.drifting && !(n.solo && n.kind === "artist")) out.add(Math.round(Math.hypot(p.x, p.y)));
  }
  return [...out];
}
