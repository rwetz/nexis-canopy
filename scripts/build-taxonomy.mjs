// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

// Rebuilds src/data/taxonomy.json: which genre is a kind of which, from
// Wikidata (CC0). Run `pnpm taxonomy`, read the diff, commit the result. The
// app never queries this at runtime.
//
// Pass a saved SPARQL result to skip the network: pnpm taxonomy result.json

import { readFileSync, writeFileSync } from "node:fs";

const QUERY = `SELECT DISTINCT ?g ?gl ?p ?pl WHERE {
  ?g wdt:P31/wdt:P279? wd:Q188451; rdfs:label ?gl. FILTER(lang(?gl)="en")
  OPTIONAL { ?g wdt:P279 ?p. ?p rdfs:label ?pl. FILTER(lang(?pl)="en") }
}`;

async function rows() {
  if (process.argv[2]) return JSON.parse(readFileSync(process.argv[2], "utf8")).results.bindings;
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(QUERY)}`;
  const res = await fetch(url, { headers: { "User-Agent": "nexis-canopy-taxonomy/0.1" } });
  if (!res.ok) throw new Error(`Wikidata answered ${res.status}`);
  return (await res.json()).results.bindings;
}

const families = JSON.parse(readFileSync(new URL("../src/data/families.json", import.meta.url), "utf8"));
const roots = new Set(families.flatMap((f) => f.roots));
const parents = new Map();
for (const r of await rows()) {
  const g = r.gl.value.toLowerCase();
  if (!parents.has(g)) parents.set(g, new Set());
  if (r.pl) parents.get(g).add(r.pl.value.toLowerCase());
}

// Common genres Wikidata files under nothing we show ("popular music", a
// country). Added by hand; Wikidata's own links stay.
const EXTRA = {
  "k-pop": ["pop music"],
  "j-pop": ["pop music"],
  "c-pop": ["pop music"],
  schlager: ["pop music"],
  reggaeton: ["latin music", "hip-hop"],
  "regional mexican": ["latin music"],
  "pop punk": ["punk music", "pop rock"],
  "hardcore punk": ["punk music"],
  "singer-songwriter": ["contemporary folk music"],
  klezmer: ["folk music"],
  bhangra: ["folk music"],
  afrobeat: ["funk", "jazz"],
  "industrial music": ["electronic music"],
  "drone music": ["ambient music"],
  "new-age music": ["ambient music"],
  "contemporary christian music": ["pop music"],
};
// Genres with a parent that puts them on the wrong branch: only these links stay.
const ONLY = { "contemporary r&b": ["rhythm and blues"] };
for (const [g, up] of Object.entries(EXTRA)) parents.set(g, new Set([...(parents.get(g) ?? []), ...up]));
for (const [g, up] of Object.entries(ONLY)) parents.set(g, new Set(up));

// Keep only links that lead to one of our families, cutting loops: "popular
// music" and "music of X" would otherwise become the biggest branches.
const state = new Map(); // genre -> "open" | true (reaches a family) | false
const kept = {};
function reaches(g) {
  if (roots.has(g)) return true;
  if (state.has(g)) return state.get(g) === true;
  state.set(g, "open");
  const good = [...(parents.get(g) ?? [])].sort().filter((p) => p !== g && state.get(p) !== "open" && reaches(p));
  state.set(g, good.length > 0);
  if (good.length) kept[g] = good;
  return good.length > 0;
}
const all = [...parents.keys()].sort();
all.forEach(reaches);

const missing = [...roots].filter((r) => !parents.has(r));
if (missing.length) console.warn(`roots Wikidata does not list as genres: ${missing.join(", ")}`);
const lines = Object.keys(kept).sort().map((g) => `  ${JSON.stringify(g)}: ${JSON.stringify(kept[g])}`);
writeFileSync(new URL("../src/data/taxonomy.json", import.meta.url), `{\n${lines.join(",\n")}\n}\n`);
console.log(`${lines.length} genres under ${families.length - 1} families (of ${all.length} on Wikidata)`);
