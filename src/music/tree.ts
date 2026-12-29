// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * Ranked artists in, a genre tree out. Pure, so it is tested without a
 * window. Three decisions make the tree:
 *
 * 1. Family. Each artist's own genres vote, each as strongly as people said it
 *    fits, and the family with the most wins. The rest of the library has no say:
 *    playing a lot of rap must not turn a singer into a rapper.
 * 2. Home. Within that family, the genre that fits best, leaning to specific
 *    ones ("shoegaze" beats "rock") and to ones other artists here share.
 * 3. Parent. Genres have several broader genres; the one in the family most of
 *    its artists belong to wins, so latin trap can hang on Latin or Hip-hop.
 */

import { guessGenre } from "./guess";
import { readNotes, type Note } from "./notes";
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
    .replace(/\b(Uk|Us|Edm|Idm|Dj|Dmv)\b/g, (w) => w.toUpperCase());

/** Genres better known here by another name than the one Wikipedia uses. */
const LABELS: Record<string, string> = { "hip-hop production": "Producers" };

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
  { players = {}, placings = {}, notes = [], before }: { players?: Players; placings?: Placings; notes?: readonly Note[]; before?: GenreTree } = {},
): GenreTree {
  const taxonomy = grow(known, families, artists.flatMap((a) => [...a.genres, ...(a.near ?? []).flat()]));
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

  const guessed = new Set<Artist>();
  const weight = artists.map((_, i) => 1 / Math.sqrt(i + 1));
  const total = weight.reduce((a, b) => a + b, 0) || 1;
  const noted = readNotes(artists, notes);
  const sure = artists.map((a, i) => {
    const own = evidence(a, spell);
    const said = noted[i].note?.genre && spell(noted[i].note!.genre!);
    if (said) {
      if (noted[i].note!.guess || noted[i].note!.like) guessed.add(a);
      return new Map([[said, 1]]);
    }
    const guess = own.size ? null : guessGenre(a, taxonomy, new Set(rootOf.keys()), spell);
    if (!guess) return own;
    guessed.add(a);
    return new Map([[guess, 1]]);
  });
  // whoever makes the same music as somebody here goes wherever they go
  const leads = noted.map(({ lead }, i) => (lead !== null && !placings[artists[i].id] && (sure[lead].size || placings[artists[lead].id]) ? lead : null));
  const listed = sure.map((own, i) => (leads[i] === null ? own : sure[leads[i]!]));
  const genresOf = artists.map((a, i) => (placings[a.id] ? [placings[a.id], ...[...listed[i].keys()].filter((g) => g !== placings[a.id])] : [...listed[i].keys()]));

  /** The families a genre could belong to, each with its part of 1. */
  const spread = memo((g: string): Map<Family, number> => {
    const root = rootOf.get(g);
    if (root) return new Map([[root, 1]]);
    const up = taxonomy[g] ?? [];
    const out = new Map<Family, number>();
    for (const p of up) for (const [f, part] of spread(p)) out.set(f, (out.get(f) ?? 0) + part / up.length);
    return out;
  });
  const familyScores = listed.map((genres) => {
    const out = new Map<Family, number>();
    for (const [g, strength] of genres) for (const [f, part] of spread(g)) out.set(f, (out.get(f) ?? 0) + strength * part * (VAGUE[g] ?? 1));
    return out;
  });
  // jazz rap is as much jazz as rap: only a near tie like that is settled by the rest of the library
  const played = new Map<Family, number>();
  familyScores.forEach((scores, i) => {
    const all = [...scores.values()].reduce((a, b) => a + b, 0);
    for (const [f, s] of scores) played.set(f, (played.get(f) ?? 0) + (s / all) * weight[i] / total);
  });
  const ownFamily = artists.map((a, i): Family | null => {
    const placed = placings[a.id];
    const scores = placed ? spread(placed) : familyScores[i];
    const lean = ([f, s]: [Family, number]) => s * (1 + 0.2 * (played.get(f) ?? 0));
    const was = before?.nodes.get(artistId(a))?.family;
    const best = [...scores].sort((x, y) => lean(y) - lean(x) || families.indexOf(x[0]) - families.indexOf(y[0]))[0];
    // a close second is no reason to move across the tree
    if (!placed && was && best && (scores.get(was) ?? 0) > best[1] * 0.7) return was;
    return best?.[0] ?? null;
  });
  const familyOf = ownFamily.map((f, i) => (leads[i] === null ? f : ownFamily[leads[i]!]));

  const shared = new Map<string, number>(); // how many artists of the library a genre would hold
  const pull = new Map<string, Map<Family, number>>(); // and where they would take it
  artists.forEach((_, i) => {
    const mine = familyOf[i];
    if (!mine) return;
    for (const g of genresOf[i]) {
      const strength = listed[i].get(g) ?? 1;
      for (const x of [g, ...above(g)]) {
        const to = pull.get(x) ?? new Map<Family, number>();
        to.set(mine, (to.get(mine) ?? 0) + strength);
        pull.set(x, to);
      }
      if (spread(g).has(mine)) add(shared, g, strength);
    }
  });

  const reach = memo((g: string): Set<Family> => new Set(spread(g).keys()));
  /** The family a genre is drawn in: where most of its artists are, among those it is a kind of. */
  const drawnIn = memo((g: string): Family | null => {
    const to = pull.get(g);
    return [...spread(g)].sort((a, b) => (to?.get(b[0]) ?? 0) - (to?.get(a[0]) ?? 0) || b[1] - a[1] || families.indexOf(a[0]) - families.indexOf(b[0]))[0]?.[0] ?? null;
  });
  // the broader genre on the way to that family; ties go to the more specific, then A to Z
  const parentOf = memo((g: string): string | null => {
    if (rootOf.has(g)) return null;
    const was = before?.nodes.get(genreId(g))?.parent;
    const kept = was && genreOf(before!.nodes.get(was)!);
    if (kept && taxonomy[g]?.includes(kept) && drawnIn(kept) === drawnIn(g)) return kept;
    const mine = drawnIn(g);
    const there = (p: string) => Number(drawnIn(p) === mine) * 2 + Number(!!mine && reach(p).has(mine));
    return [...(taxonomy[g] ?? [])].sort((a, b) => there(b) - there(a) || (shared.get(b) ?? 0) - (shared.get(a) ?? 0) || depthOf(b) - depthOf(a) || (a < b ? -1 : 1))[0] ?? null;
  });
  const endsIn = memo((g: string): Family | null => rootOf.get(g) ?? (parentOf(g) ? endsIn(parentOf(g)!) : null));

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
    return attach({ id: genreId(g), kind: "genre", label: LABELS[g] ?? titleCase(g), family: parent.family, parent: parent.id });
  };

  const homes: (string | null | undefined)[] = [];
  const place = (artist: Artist, i: number) => {
    const mine = familyOf[i];
    const company = (g: string) => Math.max(0, (shared.get(g) ?? 0) - (listed[i].get(g) ?? 0));
    const score = (g: string) => (listed[i].get(g) ?? 0) ** 0.8 * (rootOf.has(g) ? 0.3 : 1 + 0.12 * Math.min(3, depthOf(g))) * (1 + 0.5 * Math.log2(1 + company(g)));
    if (artist.looking && !genresOf[i].length) {
      attach({ id: artistId(artist), kind: "artist", label: artist.name, family: null, parent: ROOT, artist: { ...artist, rank: i + 1 } }).drifting = true;
      return;
    }
    const was = before?.nodes.get(artistId(artist))?.parent;
    const kept = was ? genreOf(before!.nodes.get(was)!) : null;
    const fits = genresOf[i].filter((g) => endsIn(g) === mine);
    const best = [...fits].sort((a, b) => score(b) - score(a) || (a < b ? -1 : 1))[0] ?? mine?.roots[0];
    const lead = leads[i];
    const home = placings[artist.id] ?? (lead !== null ? homes[lead] : null) ?? (kept && fits.includes(kept) && score(kept) * 2 > score(best) ? kept : best);
    homes[i] = home;
    const parent = home ? genreNode(home) : familyNode(other);
    const node = attach({ id: artistId(artist), kind: "artist", label: artist.name, family: parent.family, parent: parent.id, artist: { ...artist, rank: i + 1 } });
    if (!placings[artist.id] && (lead === null ? guessed.has(artist) : guessed.has(artists[lead]) && !placings[artists[lead].id])) node.guessed = true;
    for (let up: TreeNode | undefined = node; up; up = up.parent ? nodes.get(up.parent) : undefined) {
      if (up.kind !== "you") up.share += weight[i] / total;
    }
  };
  artists.forEach((a, i) => leads[i] === null && place(a, i));
  artists.forEach((a, i) => leads[i] !== null && place(a, i));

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

  // that Wikidata never heard of a genre the listener named does not make it rare
  const named = new Set(notes.map((n) => n.genre && spell(n.genre)));
  // how many play a genre counts everybody who plays a kind of it
  const crowd = new Map<string, number>();
  for (const [g, n] of Object.entries(players)) for (const x of [g, ...above(g)]) add(crowd, x, n);
  for (const n of nodes.values()) {
    if (n.kind === "genre") {
      n.players = crowd.get(genreOf(n)!) ?? 0;
      n.rare = Object.keys(players).length > 0 && n.players < RARE && !named.has(genreOf(n)!);
    } else if (n.kind !== "family" || n.family === other) continue;
    const only = n.children.length === 1 ? nodes.get(n.children[0])! : null;
    if (only?.kind === "artist" && !artists.some((a) => artistId(a) !== only.id && nodes.get(artistId(a))!.also.includes(n.id))) n.solo = only.solo = true;
  }
  // a genre that only forgotten artists hold up fades with them
  const fade = (id: string): boolean => {
    const n = nodes.get(id)!;
    const all = n.kind === "artist" ? !!n.artist!.faded : n.children.map(fade).every(Boolean);
    if (all) n.faded = true;
    return all;
  };
  nodes.get(ROOT)!.children.forEach(fade);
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

/** Words so broad that they say little: half the charts are tagged "pop". */
const VAGUE: Record<string, number> = { "pop music": 0.6, "rock music": 0.8, "electronic music": 0.8 };

/** An artist's genres in the taxonomy's spelling, each with how well it fits. */
function evidence(artist: Artist, spell: (g: string) => string | null): Map<string, number> {
  const out = new Map<string, number>();
  artist.genres.forEach((raw, i) => {
    const g = spell(raw);
    if (g) out.set(g, Math.max(out.get(g) ?? 0, artist.votes?.[i] ?? 1));
  });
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
