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

export function radiusOf(n: TreeNode): number {
  if (n.kind === "you") return 58;
  if (n.kind === "family") return 36 + 82 * Math.sqrt(n.share);
  if (n.kind === "genre") return 19 + 68 * Math.sqrt(n.share);
  return 13 + 44 * Math.sqrt(n.share);
}

export function layout(tree: GenreTree): Map<string, Placed> {
  const out = new Map<string, Placed>();
  const need = new Map<string, number>();
  // the slice each branch needs at a given ring size, from the outside in
  const measure = (id: string, ring: number): number => {
    const n = tree.nodes.get(id)!;
    const own = n.depth ? (2 * radiusOf(n) + GAP) / distance(n.depth, ring) : 0;
    const kids = n.children.reduce((sum, c) => sum + measure(c, ring), 0);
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
    const kids = n.children.reduce((sum, c) => sum + need.get(c)!, 0);
    // The first level fills the circle; below it, branches fan out but stay a bunch.
    const spread = n.depth === 0 ? slice / Math.max(kids, 1e-6) : Math.min(2.4, slice / Math.max(kids, 1e-6));
    let at = angle - (kids * spread) / 2;
    for (const c of n.children) {
      const w = need.get(c)! * spread;
      place(c, at, w);
      at += w;
    }
  };
  // turned a little past the top, so the first (often deepest) branch grows along the wide side of a window
  place(tree.root, -Math.PI / 2 + 0.7, Math.PI * 2);
  return out;
}
