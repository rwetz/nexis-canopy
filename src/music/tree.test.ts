// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

import { describe, expect, it } from "vitest";
import { layout } from "./layout";
import { buildTree, lineage, ROOT } from "./tree";
import type { Artist, Family, Taxonomy } from "./types";

const look = { color: "", shape: { kind: "poly", points: 4 } } as const;
const families: Family[] = [
  { id: "rock", label: "Rock", ...look, roots: ["rock music"] },
  { id: "jazz", label: "Jazz", ...look, roots: ["jazz"] },
  { id: "hip-hop", label: "Hip-hop", ...look, roots: ["hip-hop"] },
  { id: "other", label: "Elsewhere", ...look, roots: [] },
];
const taxonomy: Taxonomy = {
  "alternative rock": ["rock music"],
  shoegaze: ["alternative rock"],
  "indie rock": ["alternative rock"],
  "jazz rap": ["hip-hop", "jazz"],
  "contemporary r&b": ["jazz"],
};
const artist = (name: string, ...genres: string[]): Artist => ({ id: name, name, genres });
const build = (...artists: Artist[]) => buildTree(artists, taxonomy, families);
const parentLabel = (t: ReturnType<typeof build>, id: string) => t.nodes.get(t.nodes.get(id)!.parent!)!.label;

describe("buildTree", () => {
  it("hangs an artist on its most specific shared genre", () => {
    const t = build(artist("A", "rock music", "shoegaze"), artist("B", "shoegaze"));
    expect(parentLabel(t, "artist:A")).toBe("Shoegaze");
    expect(t.nodes.get("artist:A")!.also).toEqual(["family:rock"]);
  });

  it("skips a genre that only passes through, and keeps one that forks", () => {
    expect(build(artist("A", "shoegaze")).nodes.has("genre:alternative rock")).toBe(false);
    expect(build(artist("A", "shoegaze"), artist("B", "indie rock")).nodes.has("genre:alternative rock")).toBe(true);
  });

  it("puts a genre with two parents under the one this listener plays more", () => {
    expect(parentLabel(build(artist("A", "jazz"), artist("B", "jazz rap")), "genre:jazz rap")).toBe("Jazz");
    expect(parentLabel(build(artist("A", "hip-hop"), artist("B", "jazz rap")), "genre:jazz rap")).toBe("Hip-hop");
  });

  it("keeps artists with no known genre, and handles an empty library", () => {
    const t = build(artist("A"), artist("B", "not a genre"));
    expect(parentLabel(t, "artist:A")).toBe("Elsewhere");
    expect(parentLabel(t, "artist:B")).toBe("Elsewhere");
    expect(build().nodes.size).toBe(1);
  });

  it("matches the ways different sources spell a genre", () => {
    const t = build(artist("A", "Hip Hop"), artist("B", "rap"), artist("C", "Indie-Rock"), artist("D", "rock"), artist("E", "Contemporary R&B"));
    expect(["A", "B", "C", "D", "E"].map((n) => parentLabel(t, `artist:${n}`))).toEqual(["Hip-hop", "Hip-hop", "Indie Rock", "Rock", "Contemporary R&B"]);
  });

  it("shares add up, and lineage goes both ways", () => {
    const t = build(artist("A", "shoegaze"), artist("B", "indie rock"), artist("C", "jazz"));
    const top = t.nodes.get(ROOT)!.children.reduce((s, id) => s + t.nodes.get(id)!.share, 0);
    expect(top).toBeCloseTo(1, 6);
    expect(lineage(t, "genre:shoegaze")).toEqual(new Set(["genre:shoegaze", "genre:alternative rock", "family:rock", ROOT, "artist:A"]));
  });
});

describe("layout", () => {
  it("never overlaps nodes on the same ring, even in a big library", () => {
    const genres = [...Object.keys(taxonomy), "rock music", "jazz"];
    const t = build(...Array.from({ length: 150 }, (_, i) => artist(`A${i}`, genres[i % genres.length])));
    const placed = layout(t);
    const all = [...t.nodes.values()];
    for (const a of all)
      for (const b of all) {
        if (a.id >= b.id || a.depth !== b.depth) continue;
        const p = placed.get(a.id)!;
        const q = placed.get(b.id)!;
        expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual((p.r + q.r) * 0.98);
      }
  });
});
