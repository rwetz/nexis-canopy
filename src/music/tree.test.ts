// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

import { describe, expect, it } from "vitest";
import { layout } from "./layout";
import { buildTree, lineage, nextDoor, ROOT } from "./tree";
import { decadeTint, withPodcasts, yearsFilm } from "./shelf";
import { growthFilm } from "./seasons";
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

  it("gives a genre nobody listed a branch of its own, by what its name says", () => {
    const t = build(artist("A", "Desert Rock"), artist("B", "Polka Rap"), artist("C", "gibberish"));
    expect(["A", "B", "C"].map((n) => parentLabel(t, `artist:${n}`))).toEqual(["Desert Rock", "Polka Rap", "Elsewhere"]);
    expect(t.nodes.get("genre:desert rock")!.family!.id).toBe("rock");
  });

  it("knows a rare genre, an only artist, and what is next door", () => {
    const players = { shoegaze: 5, "indie rock": 400, "jazz rap": 90 };
    const t = buildTree([artist("A", "shoegaze"), artist("B", "indie rock"), artist("C", "indie rock")], taxonomy, families, { players });
    expect(t.nodes.get("genre:shoegaze")).toMatchObject({ rare: true, solo: true, players: 5 });
    expect(t.nodes.get("artist:A")!.solo).toBe(true);
    expect(t.nodes.get("genre:indie rock")).toMatchObject({ rare: false, players: 400 });
    expect(t.nodes.get("genre:indie rock")!.solo).toBeUndefined();
    // a big genre with one artist counts too, but not Elsewhere
    const big = build(artist("A", "jazz"), artist("B", "gibberish"), artist("C", "indie rock"), artist("D", "indie rock"));
    expect([big.nodes.get("family:jazz")!.solo, big.nodes.get("family:other")!.solo, big.nodes.get("family:rock")!.solo]).toEqual([true, undefined, undefined]);
    // someone who plays it too, but hangs elsewhere, still means it is not a genre of one
    const two = buildTree([artist("A", "shoegaze"), artist("B", "indie rock", "shoegaze"), artist("C", "indie rock")], taxonomy, families, { players });
    expect(two.nodes.get("genre:shoegaze")!.solo).toBeUndefined();
    expect(nextDoor(build(artist("A", "shoegaze")), taxonomy, players, "shoegaze")).toEqual(["indie rock"]);
  });

  it("leaves everybody where they are when more genres arrive", () => {
    const x = artist("X", "shoegaze", "indie rock");
    const first = build(x, artist("A", "shoegaze"));
    const more = [x, artist("A", "shoegaze"), ...["B", "C", "D", "E"].map((n) => artist(n, "indie rock"))];
    expect(parentLabel(build(...more), "artist:X")).toBe("Indie Rock"); // from scratch it would sit here
    expect(parentLabel(buildTree(more, taxonomy, families, { before: first }), "artist:X")).toBe("Shoegaze");
  });

  it("lets the listener have the last word, and keeps artists still being looked up off the branches", () => {
    const a = artist("A", "shoegaze");
    const t = buildTree([a, { ...artist("B"), looking: true }, { ...artist("C"), looking: true }], taxonomy, families, { placings: { A: "jazz", C: "hip-hop" } });
    expect(parentLabel(t, "artist:A")).toBe("Jazz");
    expect(t.nodes.get("artist:B")).toMatchObject({ drifting: true, parent: ROOT });
    expect(parentLabel(t, "artist:C")).toBe("Hip-hop");
    expect(t.nodes.has("family:other")).toBe(false);
  });

  it("shares add up, and lineage goes both ways", () => {
    const t = build(artist("A", "shoegaze"), artist("B", "indie rock"), artist("C", "jazz"));
    const top = t.nodes.get(ROOT)!.children.reduce((s, id) => s + t.nodes.get(id)!.share, 0);
    expect(top).toBeCloseTo(1, 6);
    expect(lineage(t, "genre:shoegaze")).toEqual(new Set(["genre:shoegaze", "genre:alternative rock", "family:rock", ROOT, "artist:A"]));
  });
});

describe("placing", () => {
  it("goes by how well a genre fits the artist, not by what the listener plays most", () => {
    const rappers = ["B", "C", "D", "E"].map((n) => artist(n, "hip-hop"));
    const singer = { ...artist("A", "contemporary r&b", "hip-hop", "pop"), votes: [1, 0.3, 0.2] };
    expect(parentLabel(build(...rappers, singer), "artist:A")).toBe("Contemporary R&B");
  });

  it("keeps an archive and a soundalike with the artist they follow, wherever that one goes", () => {
    const notes = [{ name: "Alike", like: "Lead", genre: "jazz" }, { name: "Told", genre: "shoegaze" }];
    const all = [artist("Lead Archive"), artist("Alike"), artist("Lead", "jazz rap", "hip-hop"), artist("Told")];
    const t = buildTree(all, taxonomy, families, { notes });
    expect(["Lead", "Lead Archive", "Alike", "Told"].map((n) => parentLabel(t, `artist:${n}`))).toEqual(["Jazz Rap", "Jazz Rap", "Jazz Rap", "Shoegaze"]);
    const moved = buildTree(all, taxonomy, families, { notes, placings: { Lead: "shoegaze" }, before: t });
    expect(parentLabel(moved, "artist:Lead Archive")).toBe("Shoegaze");
    expect(parentLabel(buildTree([artist("Alike")], taxonomy, families, { notes }), "artist:Alike")).toBe("Jazz");
  });

  it("guesses an untagged artist from the company they keep, helped by where they are from", () => {
    const drill: Taxonomy = { ...taxonomy, "trap music": ["hip-hop"], drill: ["trap music"], "uk drill": ["drill"] };
    const near = [["trap"], ["trap"], ["trap", "jazz"], ["hip hop"], ["uk drill"]];
    const t = (area: string | null) => buildTree([{ ...artist("A"), near, area }], drill, families);
    expect(t(null).nodes.get("artist:A")).toMatchObject({ parent: "genre:trap music", guessed: true });
    expect(t("uk").nodes.get("artist:A")!.parent).toBe("genre:drill");
  });
});

describe("layout", () => {
  it("never overlaps nodes on the same ring, even in a big library", () => {
    const genres = [...Object.keys(taxonomy), "rock music", "jazz"];
    const many = Array.from({ length: 150 }, (_, i) => ({ ...artist(`A${i}`, ...(i % 6 === 5 ? [] : [i === 0 ? "surf rock" : genres[i % genres.length]])), looking: i % 6 === 5 }));
    const t = build(...many);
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

describe("the shelf", () => {
  const song = (id: string, by: string, added: string, year: number) => ({ id, name: id, artists: [[by, by]] as [string, string][], album: "", image: null, url: "", added, year });
  const shelf = { followed: [], cut: 0, songs: [song("1", "A", "2021-02-01", 1991), song("2", "B", "2019-05-01", 2004), song("3", "A", "2020-01-01", 1994), song("4", "A", "2020-01-01", 2015)] };
  const artists = [artist("A", "shoegaze"), artist("B", "shoegaze"), artist("C", "jazz")];

  it("grows year by year from when an artist was first saved", () => {
    const { frames, labels } = yearsFilm(artists, shelf);
    expect(labels).toEqual(["2019", "2020"]);
    expect(frames.map((f) => f.artists.map((a) => a.name).join(""))).toEqual(["B", "AB"]);
    expect(frames[1].fresh).toEqual(["A"]);
  });

  it("colours by decade, and fades a genre only forgotten artists hold up", () => {
    const t = build(...artists.slice(0, 2), { ...artists[2], faded: true });
    const tint = decadeTint(t, shelf.songs);
    expect([tint.get("artist:A"), tint.get("artist:B"), tint.get("artist:C")]).toEqual(["decade:1990", "decade:2000", "other"]);
    expect([t.nodes.get("family:jazz")!.faded, t.nodes.get("family:rock")!.faded]).toEqual([true, undefined]);
  });

  it("keeps the podcasts clear of the tree and of each other", () => {
    const t = withPodcasts(build(...artists), Array.from({ length: 30 }, (_, i) => ({ id: `${i}`, name: `Show ${i}`, image: null, url: "" })));
    const at = layout(t);
    const shows = [...t.nodes.values()].filter((n) => n.kind === "show");
    for (const s of shows) for (const n of t.nodes.values()) {
      if (n.id === s.id) continue;
      const [p, q] = [at.get(s.id)!, at.get(n.id)!];
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(p.r + q.r);
    }
  });
});

describe("growthFilm", () => {
  it("grows the first season, then drops who left before adding who is new", () => {
    const [a, b, c, d] = ["A", "B", "C", "D"].map((n) => artist(n, "shoegaze"));
    const film = growthFilm([[a, b, c], [], [d, a]]);
    const names = film.map((f) => f.artists.map((x) => x.name).join(""));
    expect(names).toEqual(["A", "AB", "ABC", "A", "DA"]);
    expect(film.at(-1)).toMatchObject({ season: 2, fresh: ["D"] });
    expect(film[2].fresh).toEqual([]);
  });
});
