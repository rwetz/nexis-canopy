// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

// Rebuilds src/data/taxonomy.json (which genre is a kind of which) and
// src/data/players.json (how many artists on Wikidata play each genre, which is
// how Canopy knows a rare one), from Wikidata (CC0). Run `pnpm taxonomy`, read
// the diff, commit the result. The app never queries this at runtime.

import { readFileSync, writeFileSync } from "node:fs";

// Names that are the same in every language are stored once, under "mul".
const label = (v) => `OPTIONAL { ?${v} rdfs:label ?${v}en. FILTER(lang(?${v}en)="en") } OPTIONAL { ?${v} rdfs:label ?${v}mul. FILTER(lang(?${v}mul)="mul") } BIND(LCASE(STR(COALESCE(?${v}en, ?${v}mul))) AS ?${v}l)`;
const GENRES = `SELECT DISTINCT ?gl ?pl WHERE { ?g wdt:P31/wdt:P279? wd:Q188451. ${label("g")} OPTIONAL { ?g wdt:P279 ?p. ${label("p")} } }`;
const PLAYERS = `SELECT ?gl (SUM(?c) AS ?n) WHERE { { SELECT ?g (COUNT(DISTINCT ?a) AS ?c) WHERE { ?a wdt:P1902 ?s; wdt:P136 ?g } GROUP BY ?g } ${label("g")} } GROUP BY ?gl`;

async function ask(query) {
  const res = await fetch("https://query.wikidata.org/sparql", {
    method: "POST",
    headers: { Accept: "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "genre-taxonomy-builder/0.2" },
    body: new URLSearchParams({ query }),
  });
  if (!res.ok) throw new Error(`Wikidata answered ${res.status}`);
  return (await res.json()).results.bindings;
}
const [genreRows, playerRows] = await Promise.all([ask(GENRES), ask(PLAYERS)]);

const families = JSON.parse(readFileSync(new URL("../src/data/families.json", import.meta.url), "utf8"));
const roots = new Set(families.flatMap((f) => f.roots));
const parents = new Map();
for (const r of genreRows) {
  if (!r.gl) continue;
  if (!parents.has(r.gl.value)) parents.set(r.gl.value, new Set());
  if (r.pl) parents.get(r.gl.value).add(r.pl.value);
}

// Genres Wikidata files under nothing we show ("popular music", a country), or
// does not have. Added by hand as parent: children; Wikidata's own links stay.
const EXTRA = {
  "pop music": "k-pop, j-pop, c-pop, t-pop, thai pop, schlager, contemporary christian music, chanson, chanson française, russian chanson, ballad, sentimental ballad, easy listening, lounge music, lounge, operatic pop, classical crossover, original pilipino music, opm, estrada, enka, kayōkyoku, bubblegum pop, toypop, anime song, denpa, city pop, trot, party music, crossover, europop",
  "rock music": "americana, alternative music, visual kei, j-rock, aor, madchester, glam, neo-progressive rock, progressive, psychedelic music, psychedelic, worldbeat, viking rock",
  "punk rock": "oi!, oi, horror punk, skate punk, anarcho-punk, riot grrrl, queercore, german punk, pop punk, hardcore punk, gypsy punk, emocore, sasscore",
  "pop rock": "pop punk",
  "metal music": "post-metal, nwobhm, doomgaze",
  "blues": "ragtime, classic blues",
  "jazz": "afrobeat, neo-bop, dixieland, stride, fusion music genre",
  "rhythm and blues": "urban contemporary, new orleans r&b, philly soul, christian music, praise & worship, contemporary worship music, contemporary gospel",
  "funk": "afrobeat",
  "hip-hop": "reggaeton, hip hop culture, hip-hop production, detroit rap, flint rap, atlanta hip-hop, trap latino, trap edm, tread, jersey sound, vaportrap",
  "trap music": "detroit trap, dmv trap",
  "reggae": "dub music, dub, soca music, soca, zouk, calypso, mento, skinhead reggae, dancehall, ragga",
  "latin music": "reggaeton, regional mexican, regional mexicano, corrido tumbado, sierreño, dembow, cumbia, cumbiatón, mpb, funk brasileiro, sertanejo raiz, nueva canción, forró eletrônico",
  "electronic music": "vaporwave, industrial music, psytrance, ebm, electropunk, minimalism, leftfield, liquid funk, berlin school, dreampunk, future bass, instrumental, instrumental music, lo-fi music, lo-fi",
  "ambient music": "drone music, new-age music, field recording",
  "folk music": "klezmer, bhangra, acoustic music, celtic music, celtic, cajun, zydeco, protest song, sea shanty, bard song, sung poetry, singer-songwriter, chanson à texte, liedermacher, joik, traditional folk song, polka, music of brittany, music of ireland, neo-medieval folk, a cappella",
  "classical music": "symphony, concerto, choral music, vocal music, liturgical music, church music, byzantine music, contemporary music, incidental music, orchestral, romantic classical, western classical, sacred music, religious music, chamber music, plainchant, neoclassicism, impressionism",
  "world music": "arabic music, african popular music, african popular, music of africa, afrobeats, afro fusion, amapiano, highlife, soukous, raï, dangdut, khaliji, mizrahi music, romani music, hasidic music, contemporary jewish religious music, éntekhno, laiko, arabesk, ghazal, bhajan, filmi, nasheed, islamic music, malay music, music of egypt, music of israel, gnawa music, desert blues, desert rock, kizomba, taarab, mbalax, persian pop, luk thung, qawwali",
  "experimental music": "noise music, noise, harsh noise, free improvisation, sound collage, plunderphonics, outsider music, sound art, musique concrète, dark cabaret, tape music, avant-garde music",
  "film score": "video game music, musical play, musical, musical theatre, show tune, cabaret, spoken word, comedy music, comedy, novelty music, novelty song, poetry, children's music, children's song, soundtrack, production music, standup comedy, observational comedy, christmas music",
};
// Genres with a parent that puts them on the wrong branch: only this one stays.
const ONLY = { "drill": "trap music", "afrobeats": "world music", "alternative hip-hop": "hip-hop", "contemporary r&b": "rhythm and blues", "christian music": "rhythm and blues", "hip-hop production": "hip-hop", "experimental music": null, "world music": null };
for (const [up, list] of Object.entries(EXTRA)) for (const g of list.split(", ")) parents.set(g, new Set([...(parents.get(g) ?? []), up]));
// "American hip-hop" says where nearly all of it is from, not what it sounds like: its kinds are kinds of hip-hop.
for (const ups of parents.values()) if (ups.delete("american hip-hop")) ups.add("hip-hop");
for (const [g, up] of Object.entries(ONLY)) parents.set(g, new Set(up ? [up] : []));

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

// Only genres the tree can show, most played first, so the diff stays readable.
const players = playerRows.filter((r) => r.gl && (kept[r.gl.value] || roots.has(r.gl.value))).map((r) => [r.gl.value, Number(r.n.value)]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
writeFileSync(new URL("../src/data/players.json", import.meta.url), `{\n${players.map(([g, n]) => `  ${JSON.stringify(g)}: ${n}`).join(",\n")}\n}\n`);
console.log(`${lines.length} genres under ${families.length - 1} families (of ${all.length} on Wikidata)`);
