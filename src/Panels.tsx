// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** What floats over the tree: the details card, the finds, the world picker and what is playing. */

import * as React from "react";
import {
  Badge,
  Button,
  Combobox,
  GlassPanel,
  Icon,
  PropertyList,
  readAppTokens,
  Skeleton,
  type StageFrame,
  useLoad,
  useTheme,
} from "@nexis/design";
import { aboutGenre, openPage, searchPage } from "./backend";
import { makePalette } from "./music/paint";
import { descendants, genreOf, nextDoor, titleCase } from "./music/tree";
import type { Family, GenreTree, Library, Players, Taxonomy, Track, TreeNode } from "./music/types";
import { paintWorld, type World, WORLDS } from "./worlds/worlds";

export type Knowledge = { taxonomy: Taxonomy; families: Family[]; players: Players };
type Viewed = { tree: GenreTree; library: Library };

const percent = (share: number) => (share > 0 && share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`);
const artistsOn = (tree: GenreTree, id: string) =>
  descendants(tree, id)
    .map((d) => tree.nodes.get(d)!)
    .filter((d) => d.kind === "artist")
    .sort((a, b) => a.artist!.rank - b.artist!.rank);

/** A node's own shape and colour, small, so the words match the picture. */
export function Glyph({ node, className = "size-5" }: { node: TreeNode; className?: string }) {
  const f = node.family;
  const color = f?.color ?? "var(--muted-foreground)";
  const points = React.useMemo(() => {
    const at = (turn: number, r: number) => `${(12 + Math.sin(turn * Math.PI * 2) * r * 10).toFixed(2)},${(12 - Math.cos(turn * Math.PI * 2) * r * 10).toFixed(2)}`;
    const s = node.rare ? ({ kind: "poly", points: 6 } as const) : (f?.shape ?? ({ kind: "poly", points: 8 } as const));
    const n = s.points;
    if (s.kind === "poly") return Array.from({ length: n }, (_, i) => at(i / n, 1)).join(" ");
    if (s.kind === "star") return Array.from({ length: n * 2 }, (_, i) => at(i / (n * 2), i % 2 ? s.cut : 1)).join(" ");
    return Array.from({ length: n * 10 }, (_, i) => at(i / (n * 10), 1 - s.cut + s.cut * Math.cos((i / 10) * Math.PI * 2))).join(" ");
  }, [f, node.rare]);
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={`shrink-0 ${className}`}>
      <polygon points={points} fill={color} />
      {node.rare && <path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17" stroke="var(--background)" strokeWidth="1.4" fill="none" />}
      {node.kind === "genre" && !node.rare && <circle cx="12" cy="12" r="3.6" fill="var(--background)" />}
    </svg>
  );
}

function why(n: TreeNode, tree: GenreTree): string | null {
  if (n.drifting) return "Still finding out where they belong. They join the tree as soon as a genre turns up.";
  const parts: string[] = [];
  if (n.rare) parts.push(n.players ? `Rare: Wikidata lists only ${n.players} ${n.players === 1 ? "artist" : "artists"} who play this.` : "Rare: Wikidata lists nobody who plays this.");
  if (n.solo && n.kind === "genre") parts.push(`${tree.nodes.get(n.children[0])!.label} is your only artist here.`);
  if (n.solo && n.kind === "artist") parts.push(`Your only ${tree.nodes.get(n.parent!)!.label} artist.`);
  return parts.length ? parts.join(" ") : null;
}

export function Details({
  view,
  id,
  know,
  tracks,
  placed,
  onPlace,
  onFly,
  onClose,
}: {
  view: Viewed;
  id: string;
  know: Knowledge;
  tracks: Track[];
  /** The listener put this artist here by hand. */
  placed: boolean;
  onPlace: (artistNode: string, genre: string | null) => void;
  onFly: (id: string) => void;
  onClose: () => void;
}) {
  const { tree, library } = view;
  const n = tree.nodes.get(id);
  if (!n) return null; // selected in another time range, and not in this one
  const parent = n.parent ? tree.nodes.get(n.parent) : undefined;
  const artists = artistsOn(tree, id);
  const related = n.kind === "artist" ? n.also.map((a) => tree.nodes.get(a)!) : artists.slice(0, 6);
  const songs = n.kind === "artist" ? tracks.filter((t) => t.artists.some(([a]) => a === n.artist!.id)).slice(0, 4) : [];
  const genre = n.kind === "genre" ? genreOf(n) : null;
  const note = why(n, tree);
  return (
    <GlassPanel className="absolute top-4 right-4 flex max-h-[calc(100%-6rem)] w-76 max-w-[calc(100%-2rem)] flex-col gap-group overflow-y-auto rounded-3xl p-4">
      <div className="flex items-center gap-row">
        <Glyph node={n} />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{n.label}</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={onClose}>
          <Icon name="close" />
        </Button>
      </div>
      {n.artist?.image && <img src={n.artist.image} alt="" className="max-h-56 w-full rounded-lg object-contain" />}
      {(n.rare || n.solo) && (
        <div className="flex flex-wrap gap-inline">
          {n.rare && <Badge variant="secondary">Rare find</Badge>}
          {n.solo && <Badge variant="secondary">One of a kind</Badge>}
        </div>
      )}
      {note && <p className="text-ui">{note}</p>}
      {genre && <About genre={genre} />}
      {n.kind === "artist" ? (
        !n.drifting && (
          <PropertyList
            items={[
              { label: "Your rank", value: `${n.artist!.rank} of ${library.artists.length}` },
              { label: "Grows on", value: `${parent?.label ?? "–"}${placed ? " (your pick)" : ""}` },
            ]}
          />
        )
      ) : (
        <PropertyList
          items={[
            // Spotify's policy rules out metrics made from its data, so only the sample shows a share
            ...(library.source === "sample" ? [{ label: "Share of tree", value: percent(n.share) }] : []),
            { label: "Artists", value: String(artists.length) },
            ...(parent && parent.kind !== "you" ? [{ label: "Part of", value: parent.label }] : []),
          ]}
        />
      )}
      {songs.length > 0 && (
        <Group title="Your top songs of theirs">
          <div className="flex flex-col">
            {songs.map((t) => (
              <Button key={t.id} variant="ghost" size="sm" className="justify-start" onClick={() => void openPage(t.url)}>
                <Icon name="music" size="sm" />
                <span className="truncate">{t.name}</span>
              </Button>
            ))}
          </div>
        </Group>
      )}
      {related.length > 0 && !n.solo && (
        <Group title={n.kind === "artist" ? "Also in" : "Top artists"}>
          <Chips>
            {related.map((r) => (
              <Button key={r.id} variant="secondary" size="xs" onClick={() => onFly(r.id)}>
                {r.label}
              </Button>
            ))}
          </Chips>
        </Group>
      )}
      {genre && <NextDoor tree={tree} know={know} genre={genre} />}
      {n.kind === "artist" && <Place node={n} tree={tree} know={know} placed={placed} onPlace={onPlace} />}
      <Chips>
        <Button variant="secondary" size="sm" onClick={() => onFly(id)}>
          Fly here
        </Button>
        {n.artist?.url && (
          <Button variant="secondary" size="sm" onClick={() => void openPage(n.artist!.url!)}>
            Open in Spotify
          </Button>
        )}
      </Chips>
    </GlassPanel>
  );
}

const Chips = ({ children }: { children: React.ReactNode }) => <div className="flex flex-wrap gap-inline">{children}</div>;
const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-inline">
    <h3 className="text-ui text-muted-foreground">{title}</h3>
    {children}
  </div>
);

/** Wikipedia's first lines on a genre. Nothing shows if it has no page or cannot be reached: it is an extra. */
function About({ genre }: { genre: string }) {
  const { state } = useLoad(() => aboutGenre(genre), [genre]);
  const [more, setMore] = React.useState(false);
  if (state.status === "loading") return <Skeleton className="h-16 w-full" />;
  if (state.status !== "ready" || !state.data) return null;
  const { text, url } = state.data;
  return (
    <div className="flex flex-col items-start gap-inline">
      <p className={`text-ui ${more ? "" : "line-clamp-4"}`}>{text}</p>
      <Chips>
        {text.length > 190 && (
          <Button variant="ghost" size="xs" onClick={() => setMore(!more)}>
            {more ? "Show less" : "Show more"}
          </Button>
        )}
        <Button variant="ghost" size="xs" onClick={() => void openPage(url)}>
          From Wikipedia
          <Icon name="external" size="sm" />
        </Button>
      </Chips>
    </div>
  );
}

function NextDoor({ tree, know, genre }: { tree: GenreTree; know: Knowledge; genre: string }) {
  const near = React.useMemo(() => nextDoor(tree, know.taxonomy, know.players, genre), [tree, know, genre]);
  if (!near.length) return null;
  return (
    <Group title="Next door, not in your tree yet">
      <Chips>
        {near.map((g) => (
          <Button key={g} variant="secondary" size="xs" aria-label={`Search Spotify for ${titleCase(g)}`} onClick={() => void openPage(searchPage(g))}>
            {titleCase(g)}
            <Icon name="external" size="sm" />
          </Button>
        ))}
      </Chips>
    </Group>
  );
}

/** Put an artist on another genre. The same thing as dragging it there. */
function Place({ node, tree, know, placed, onPlace }: { node: TreeNode; tree: GenreTree; know: Knowledge; placed: boolean; onPlace: (id: string, genre: string | null) => void }) {
  const options = React.useMemo(() => {
    const names = new Map<string, string>();
    for (const f of know.families) if (f.roots[0]) names.set(f.roots[0], f.label);
    for (const n of tree.nodes.values()) if (n.kind === "genre") names.set(genreOf(n)!, n.label);
    // the best known few hundred: every genre there is would be thousands of rows
    for (const g of Object.keys(know.players)) {
      if (names.size > 400) break;
      if (!names.has(g)) names.set(g, titleCase(g));
    }
    return [...names].map(([value, label]) => ({ value, label })).sort((a, b) => (a.label < b.label ? -1 : 1));
  }, [tree, know]);
  return (
    <Group title="Wrong place? Drag them to a genre, or pick one">
      <Combobox label="Move to genre" placeholder="Move to" searchPlaceholder="Search genres" size="sm" className="w-full" options={options} value={null} onValueChange={(g) => g && onPlace(node.id, g)} />
      {placed && (
        <Button variant="ghost" size="xs" className="self-start" onClick={() => onPlace(node.id, null)}>
          Undo my pick
        </Button>
      )}
    </Group>
  );
}

/** Everything unusual in the tree: genres hardly anybody plays, and genres with one artist. */
export function finds(tree: GenreTree): { rare: TreeNode[]; solo: TreeNode[] } {
  const genres = [...tree.nodes.values()].filter((n) => n.kind === "genre");
  return {
    rare: genres.filter((n) => n.rare).sort((a, b) => a.players! - b.players!),
    solo: genres.filter((n) => n.solo && !n.rare).sort((a, b) => a.players! - b.players!),
  };
}

export function Finds({ tree, onFly, onClose }: { tree: GenreTree; onFly: (id: string) => void; onClose: () => void }) {
  const { rare, solo } = React.useMemo(() => finds(tree), [tree]);
  const row = (n: TreeNode) => (
    <Button key={n.id} variant="ghost" size="sm" className="h-auto justify-start py-1.5" onClick={() => onFly(n.id)}>
      <Glyph node={n} />
      <span className="flex min-w-0 flex-1 flex-col items-start">
        <span className="max-w-full truncate">{n.label}</span>
        <span className="max-w-full truncate text-caption text-muted-foreground">
          {artistsOn(tree, n.id)
            .slice(0, 3)
            .map((a) => a.label)
            .join(", ")}
        </span>
      </span>
    </Button>
  );
  return (
    <GlassPanel className="absolute top-18 left-4 flex max-h-[calc(100%-13.5rem)] w-68 max-w-[calc(100%-2rem)] flex-col gap-group overflow-y-auto rounded-3xl p-4">
      <div className="flex items-center justify-between gap-inline">
        <h2 className="text-sm font-semibold">Your finds</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Close finds" onClick={onClose}>
          <Icon name="close" />
        </Button>
      </div>
      {rare.length + solo.length === 0 && <p className="text-ui text-muted-foreground">Nothing unusual in this time range. Try another one.</p>}
      {rare.length > 0 && (
        <Group title="Rare genres, cut like crystals">
          <div className="flex flex-col">{rare.map(row)}</div>
        </Group>
      )}
      {solo.length > 0 && (
        <Group title="Genres with one artist, circled by a moon">
          <div className="flex flex-col">{solo.map(row)}</div>
        </Group>
      )}
    </GlassPanel>
  );
}

/** Which ground, text and tones a world gives the tree in the app's current mode. */
export function schemeOf(world: World, dark: boolean) {
  const own = dark ? world.dark : world.light;
  const t = readAppTokens();
  return { dark, world: world.id, background: own?.ground ?? t.background, text: own?.text ?? t.foreground, inks: own?.inks ?? [] };
}

const THUMB = { width: 112, height: 70 };
function Thumb({ world, families, dark }: { world: World; families: Family[]; dark: boolean }) {
  const { paletteEpoch } = useTheme();
  const canvas = React.useRef<HTMLCanvasElement>(null);
  React.useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = THUMB.width * dpr;
    el.height = THUMB.height * dpr;
    const k = 0.17;
    const frame: StageFrame = { ...THUMB, camera: { x: 0, y: 0, k }, time: 0, dt: 0, reducedMotion: true, fontFamily: "" };
    ctx.setTransform(dpr * k, 0, 0, dpr * k, (THUMB.width / 2) * dpr, (THUMB.height / 2) * dpr);
    const palette = makePalette(families, schemeOf(world, dark));
    paintWorld(ctx, frame, 0, palette.ground);
    ctx.fillStyle = palette.text;
    ctx.scale(110, 110);
    ctx.fill(palette.you, "evenodd");
  }, [world, families, dark, paletteEpoch]);
  return <canvas ref={canvas} aria-hidden className="h-auto w-full rounded-lg" style={{ aspectRatio: `${THUMB.width} / ${THUMB.height}` }} />;
}

export function WorldPicker({ value, onChange, families }: { value: string; onChange: (id: string) => void; families: Family[] }) {
  const dark = useTheme().resolvedMode === "dark";
  const name = React.useId(); // the popover and Settings can both be open
  return (
    <div role="radiogroup" aria-label="Background" className="grid grid-cols-2 gap-row">
      {WORLDS.map((w) => (
        <label
          key={w.id}
          className="flex cursor-pointer flex-col gap-1 rounded-xl p-1 text-ui ring-1 ring-transparent has-checked:bg-foreground/10 has-checked:ring-foreground/40 has-focus-visible:ring-2 has-focus-visible:ring-ring"
        >
          <input type="radio" name={name} className="sr-only" checked={value === w.id} onChange={() => onChange(w.id)} />
          <Thumb world={w} families={families} dark={dark} />
          <span className="px-1">{w.label}</span>
        </label>
      ))}
    </div>
  );
}

/** The song playing in Spotify, and a way to where its artist grows. */
export function NowPlaying({ track, tree, onFly }: { track: Track; tree: GenreTree | null; onFly: (id: string) => void }) {
  const at = track.artists.map(([id]) => `artist:${id}`).find((id) => tree?.nodes.has(id));
  return (
    <GlassPanel role="status" className="absolute bottom-4 left-4 flex w-64 items-center gap-row rounded-3xl p-2.5 max-lg:bottom-18">
      {track.image && <img src={track.image} alt="" className="size-11 shrink-0 rounded-sm" />}
      <button type="button" className="flex min-w-0 flex-1 flex-col items-start rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Open ${track.name} in Spotify`} onClick={() => void openPage(track.url)}>
        <span className="max-w-full truncate text-ui font-semibold">{track.name}</span>
        <span className="max-w-full truncate text-caption text-muted-foreground">{track.artists.map(([, name]) => name).join(", ")}</span>
      </button>
      {at && (
        <Button variant="ghost" size="icon-sm" aria-label="Fly to who is playing" onClick={() => onFly(at)}>
          <Icon name="location" />
        </Button>
      )}
    </GlassPanel>
  );
}
