// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * Ranked artists in, a genre tree out. Pure, so it is tested without a
 * window. Three decisions make the tree:
 *
 * 1. Weight. Rank n counts 1/sqrt(n), split evenly over the artist's genres.
 * 2. Home. An artist hangs once, on the genre that is both well supported by
 *    the rest of the library and specific ("shoegaze" beats "rock").
 * 3. Parent. Genres have several broader genres; the one with the most
 *    support in this library wins, so the shape follows the listener.
 */

import { grow, speller } from "./spelling";
import type { Artist, Family, GenreTree, Placings, Players, Taxonomy, TreeNode } from "./types";

export const ROOT = "you";
const familyId = (f: Family) => `family:${f.id}`;
const genreId = (g: string) => `genre:${g}`;
/** Fewer artists than this on all of Wikidata, and a genre is a rare find. */
const RARE = 30;
const artistId = (a: Artist) => `artist:${a.id}`;
export const titleCase = (s: string) =>
  s
    .replace(/(?<!dance) music$/, "")
    .replace(/(^|[\s/(&])([a-z])/g, (_, before: string, c: string) => before + c.toUpperCase())
    .replace(/\b(Uk|Us|Edm|Idm|Dj)\b/g, (w) => w.toUpperCase());

/** The genre a node stands for, as the taxonomy spells it. */
export const genreOf = (n: TreeNode): string | null => (n.kind === "genre" ? n.id.slice("genre:".length) : n.kind === "family" ? (n.family?.roots[0] ?? null) : null);

/**
 * `before` is the tree on screen: whoever already has a place in it that still
 * fits keeps it. Without that, each batch of genres that arrives could tip the
 * balance and send artists hopping between branches.
 */
export function buildTree(
  artists: readonly Artist[],
  known: Taxonomy,
  families: readonly Family[],
  { players = {}, placings = {}, before }: { players?: Players; placings?: Placings; before?: GenreTree } = {},
): GenreTree {
  const taxonomy = grow(known, families, artists.flatMap((a) => a.genres));
  const rootOf = new Map(families.flatMap((f) => f.roots.map((r) => [r, f] as const)));
  const other = families.find((f) => f.roots.length === 0) ?? families[families.length - 1];
  const spell = speller(taxonomy, families);

  const above = memo((g: string): string[] => {
    if (rootOf.has(g)) return [];
    const out = new Set<string>();
    for (const p of taxonomy[g] ?? []) {
      out.add(p);
      for (const a of above(p)) out.add(a);
    }
    return [...out];
  });
  const depthOf = memo((g: string): number => (rootOf.has(g) ? 0 : 1 + Math.max(0, ...(taxonomy[g] ?? []).map(depthOf))));

  const weight = artists.map((_, i) => 1 / Math.sqrt(i + 1));
  const total = weight.reduce((a, b) => a + b, 0) || 1;
  const direct = new Map<string, number>();
  const support = new Map<string, number>();
  const genresOf = artists.map((a) => [...new Set([placings[a.id] ?? null, ...a.genres.map(spell)].filter((g) => g !== null))]);
  genresOf.forEach((genres, i) => {
    const each = weight[i] / genres.length;
    for (const g of genres) {
      add(direct, g, each);
      for (const x of [g, ...above(g)]) add(support, x, each);
    }
  });

  // the best-supported broader genre; ties go to the more specific, then A to Z
  const parentOf = memo((g: string): string | null => {
    if (rootOf.has(g)) return null;
    const was = before?.nodes.get(genreId(g))?.parent;
    const kept = was && genreOf(before!.nodes.get(was)!);
    if (kept && taxonomy[g]?.includes(kept)) return kept;
    return [...(taxonomy[g] ?? [])].sort((a, b) => (support.get(b) ?? 0) - (support.get(a) ?? 0) || depthOf(b) - depthOf(a) || (a < b ? -1 : 1))[0] ?? null;
  });

  const nodes = new Map<string, TreeNode>();
  nodes.set(ROOT, { id: ROOT, kind: "you", label: "You", share: 1, family: null, parent: null, children: [], depth: 0, also: [] });
  const attach = (n: Omit<TreeNode, "children" | "depth" | "also" | "share">): TreeNode => {
    const made: TreeNode = { ...n, share: 0, children: [], depth: 0, also: [] };
    nodes.set(made.id, made);
    nodes.get(made.parent!)!.children.push(made.id);
    return made;
  };
  const familyNode = (f: Family) => nodes.get(familyId(f)) ?? attach({ id: familyId(f), kind: "family", label: f.label, family: f, parent: ROOT });
  const genreNode = (g: string): TreeNode => {
    const root = rootOf.get(g);
    if (root) return familyNode(root);
    const have = nodes.get(genreId(g));
    if (have) return have;
    const up = parentOf(g);
    const parent = up ? genreNode(up) : familyNode(other);
    return attach({ id: genreId(g), kind: "genre", label: titleCase(g), family: parent.family, parent: parent.id });
  };

  artists.forEach((artist, i) => {
    const score = (g: string) => (direct.get(g) ?? 0) * (1 + 0.4 * depthOf(g));
    if (artist.looking && !genresOf[i].length) {
      attach({ id: artistId(artist), kind: "artist", label: artist.name, family: null, parent: ROOT, artist: { ...artist, rank: i + 1 } }).drifting = true;
      return;
    }
    const was = before?.nodes.get(artistId(artist))?.parent;
    const kept = was ? genreOf(before!.nodes.get(was)!) : null;
    const home = placings[artist.id] ?? (kept && genresOf[i].includes(kept) ? kept : null) ?? [...genresOf[i]].sort((a, b) => score(b) - score(a) || (a < b ? -1 : 1))[0];
    const parent = home ? genreNode(home) : familyNode(other);
    const node = attach({ id: artistId(artist), kind: "artist", label: artist.name, family: parent.family, parent: parent.id, artist: { ...artist, rank: i + 1 } });
    for (let up: TreeNode | undefined = node; up; up = up.parent ? nodes.get(up.parent) : undefined) {
      if (up.kind !== "you") up.share += weight[i] / total;
    }
  });

  // A genre that only passes through to one other genre says nothing: skip it.
  for (const n of [...nodes.values()]) {
    if (n.kind !== "genre" || n.children.length !== 1) continue;
    const child = nodes.get(n.children[0])!;
    if (child.kind !== "genre") continue;
    const parent = nodes.get(n.parent!)!;
    parent.children[parent.children.indexOf(n.id)] = child.id;
    child.parent = parent.id;
    nodes.delete(n.id);
  }

  const order = new Map(families.map((f, i) => [familyId(f), i]));
  const settle = (id: string, depth: number) => {
    const n = nodes.get(id)!;
    n.depth = depth;
    // families and genres keep a fixed order, so the tree holds its shape between ranges
    n.children.sort((a, b) => {
      const x = nodes.get(a)!;
      const y = nodes.get(b)!;
      return (order.get(a) ?? 0) - (order.get(b) ?? 0) || Number(x.kind === "artist") - Number(y.kind === "artist") || (x.label < y.label ? -1 : 1);
    });
    for (const c of n.children) settle(c, depth + 1);
  };
  settle(ROOT, 0);
  artists.forEach((artist, i) => {
    const n = nodes.get(artistId(artist))!;
    n.also = genresOf[i].map((g) => (rootOf.has(g) ? familyId(rootOf.get(g)!) : genreId(g))).filter((id) => nodes.has(id) && id !== n.parent);
  });

  // how many play a genre counts everybody who plays a kind of it
  const crowd = new Map<string, number>();
  for (const [g, n] of Object.entries(players)) for (const x of [g, ...above(g)]) add(crowd, x, n);
  for (const n of nodes.values()) {
    if (n.kind === "genre") {
      n.players = crowd.get(genreOf(n)!) ?? 0;
      n.rare = Object.keys(players).length > 0 && n.players < RARE;
    } else if (n.kind !== "family" || n.family === other) continue;
    const only = n.children.length === 1 ? nodes.get(n.children[0])! : null;
    if (only?.kind === "artist" && !artists.some((a) => artistId(a) !== only.id && nodes.get(artistId(a))!.also.includes(n.id))) n.solo = only.solo = true;
  }
  return { root: ROOT, nodes };
}

/** Genres next to this one that are not in the tree yet, best known first. */
export function nextDoor(tree: GenreTree, taxonomy: Taxonomy, players: Players, genre: string, most = 4): string[] {
  const parents = new Set(taxonomy[genre] ?? []);
  const near = Object.keys(taxonomy).filter((g) => g !== genre && !tree.nodes.has(genreId(g)) && (players[g] ?? 0) >= 8 && taxonomy[g].some((p) => p === genre || parents.has(p)));
  // a kind of this genre is nearer than a sibling
  const score = (g: string) => (players[g] ?? 0) * (taxonomy[g].includes(genre) ? 3 : 1);
  return near.sort((a, b) => score(b) - score(a) || (a < b ? -1 : 1)).slice(0, most);
}

/** The node, everything above it and everything below it. */
export function lineage(tree: GenreTree, id: string): Set<string> {
  const out = new Set<string>();
  for (let n = tree.nodes.get(id); n; n = n.parent ? tree.nodes.get(n.parent) : undefined) out.add(n.id);
  for (const d of descendants(tree, id)) out.add(d);
  return out;
}

export function descendants(tree: GenreTree, id: string): string[] {
  const out: string[] = [];
  const queue = [...(tree.nodes.get(id)?.children ?? [])];
  for (let c = queue.pop(); c; c = queue.pop()) {
    out.push(c);
    queue.push(...(tree.nodes.get(c)?.children ?? []));
  }
  return out;
}

function add(m: Map<string, number>, k: string, v: number) {
  m.set(k, (m.get(k) ?? 0) + v);
}

function memo<T>(fn: (k: string) => T): (k: string) => T {
  const seen = new Map<string, T>();
  return (k) => {
    if (!seen.has(k)) seen.set(k, fn(k));
    return seen.get(k)!;
  };
}
