// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** What floats over the tree: the details card, the finds and the world picker. */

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
  toast,
  type StageFrame,
  useLoad,
  useTheme,
} from "@nexis/design";
import { aboutGenre, isRange, loadAlbums, loadPicture, openPage, playTracks, searchPage, type Source } from "./backend";
import { useKept } from "./keep";
import { makePalette } from "./music/paint";
import { descendants, genreOf, nextDoor, titleCase } from "./music/tree";
import { playBranch } from "./songs";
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
  if (n.id === tree.side) return "The shows you follow on Spotify. They have no genres, so they grow on a tree of their own.";
  if (n.artist?.faded) return "Forgotten: you saved their songs or follow them, but they are not among your most played any more.";
  if (n.family?.roots.length === 0 && n.kind === "family") return "Artists land here when nobody has written down a genre for them, or only one Canopy cannot place. Drag them where they belong and Canopy remembers.";
  if (n.drifting) return "Still finding out where they belong. They join the tree as soon as a genre turns up.";
  const parts: string[] = [];
  if (n.rare) parts.push(n.players ? `Rare: Wikidata lists only ${n.players} ${n.players === 1 ? "artist" : "artists"} who play this.` : "Rare: Wikidata lists nobody who plays this.");
  if (n.solo && n.kind !== "artist") parts.push(`${tree.nodes.get(n.children[0])!.label} is your only artist here.`);
  if (n.solo && n.kind === "artist") parts.push(`Your only ${tree.nodes.get(n.parent!)!.label} artist.`);
  return parts.length ? parts.join(" ") : null;
}

export function Details({
  view,
  id,
  know,
  tracks,
  placed,
  source,
  full,
  onAllow,
  onPlayed,
  onPlace,
  onFly,
  onPlaylist,
  onClose,
}: {
  view: Viewed;
  id: string;
  know: Knowledge;
  tracks: Track[];
  /** The listener put this artist here by hand. */
  placed: boolean;
  source: Source;
  /** May play, save and follow. Without it, `onAllow` asks for a sign-in. */
  full: boolean;
  onAllow: () => void;
  /** What plays or comes next was changed. */
  onPlayed: () => void;
  onPlace: (artistNode: string, genre: string | null) => void;
  onFly: (id: string) => void;
  onPlaylist: (id: string) => void;
  onClose: () => void;
}) {
  const { tree, library } = view;
  const n = tree.nodes.get(id);
  const songs = n?.kind === "artist" ? tracks.filter((t) => t.artists.some(([a]) => a === n.artist!.id)).slice(0, 4) : [];
  const own = n?.artist && library.source === "spotify" ? `spotify:artist:${n.artist.id}` : null;
  const { kept, toggle } = useKept(own ? [own, ...songs.map((s) => `spotify:track:${s.id}`)] : [], full);
  const bare = own && !n!.artist!.image ? n!.artist!.id : null;
  const late = useLoad(() => (bare ? loadPicture(bare) : Promise.resolve(null)), [bare]);
  const [starting, setStarting] = React.useState(false);
  if (!n) return null; // selected in another time range, and not in this one
  const play = async (how: "now" | "later") => {
    if (!full) return onAllow();
    setStarting(true);
    await playBranch(tree, id, source, how);
    setStarting(false);
    onPlayed();
  };
  const playSong = (song: Track) => {
    if (!full) return onAllow();
    playTracks([song.id]).then(onPlayed, (e: Error) => toast.error("Could not play this", { description: e.message }));
  };
  const picture = n.artist?.image ?? n.show?.image ?? (late.state.status === "ready" ? late.state.data : null);
  const web = n.artist?.url ?? n.show?.url;
  const parent = n.parent ? tree.nodes.get(n.parent) : undefined;
  const artists = artistsOn(tree, id);
  const related = n.kind === "artist" ? n.also.map((a) => tree.nodes.get(a)!) : artists.slice(0, 6);
  const genre = n.kind === "genre" ? genreOf(n) : null;
  const note = why(n, tree);
  return (
    <GlassPanel className="flex min-h-0 w-76 max-w-full flex-col gap-group overflow-y-auto rounded-3xl p-4">
      <div className="flex items-center gap-row">
        <Glyph node={n} />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{n.label}</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={onClose}>
          <Icon name="close" />
        </Button>
      </div>
      {picture && <img src={picture} alt="" className="max-h-56 w-full rounded-lg object-contain" />}
      {(n.rare || n.solo) && (
        <div className="flex flex-wrap gap-inline">
          {n.rare && <Badge variant="secondary">Rare find</Badge>}
          {n.solo && <Badge variant="secondary">One of a kind</Badge>}
        </div>
      )}
      {note && <p className="text-ui">{note}</p>}
      {genre && <About genre={genre} />}
      {n.kind === "show" ? null : n.id === tree.side ? (
        <PropertyList items={[{ label: "Shows", value: String(n.children.length) }]} />
      ) : n.kind === "artist" ? (
        !n.drifting && (
          <PropertyList
            items={[
              ...(n.artist!.faded ? [] : [{ label: isRange(source) ? "Your rank" : "Place in the playlist", value: `${n.artist!.rank} of ${library.artists.filter((a) => !a.faded).length}` }]),
              { label: "Grows on", value: `${parent?.label ?? "–"}${placed ? " (your pick)" : n.guessed ? " (a guess)" : ""}` },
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
              <div key={t.id} className="flex items-center">
                <Button variant="ghost" size="icon-sm" aria-label={`Play ${t.name}`} onClick={() => playSong(t)}>
                  <Icon name="play" />
                </Button>
                <Button variant="ghost" size="sm" className="min-w-0 flex-1 justify-start px-1.5" aria-label={`Open ${t.name} in Spotify`} onClick={() => void openPage(t.url)}>
                  <span className="truncate">{t.name}</span>
                </Button>
                {full && (
                  <Button variant="ghost" size="icon-sm" aria-pressed={!!kept[`spotify:track:${t.id}`]} aria-label={`Save ${t.name}`} onClick={() => toggle(`spotify:track:${t.id}`, t.name)}>
                    <Icon name="heart" active={!!kept[`spotify:track:${t.id}`]} />
                  </Button>
                )}
              </div>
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
      {own && <Albums artist={n.artist!.id} />}
      {genre && <NextDoor tree={tree} know={know} genre={genre} />}
      {n.kind === "artist" && <Place node={n} tree={tree} know={know} placed={placed} onPlace={onPlace} />}
      <Chips>
        {library.source === "spotify" && n.kind !== "show" && n.id !== tree.side && !n.drifting && (
          <>
            <Button variant="secondary" size="sm" disabled={starting} onClick={() => void play("now")}>
              <Icon name="play" size="sm" active />
              {n.kind === "artist" ? "Play" : "Play this branch"}
            </Button>
            <Button variant="secondary" size="sm" disabled={starting} onClick={() => void play("later")}>
              <Icon name="queue" size="sm" />
              Queue
            </Button>
          </>
        )}
        {own && (
          <Button variant="secondary" size="sm" aria-pressed={!!kept[own]} onClick={() => (full ? toggle(own, n.label) : onAllow())}>
            <Icon name={kept[own] ? "check" : "user-add"} size="sm" />
            {kept[own] ? "Following" : "Follow"}
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={() => onFly(id)}>
          Fly here
        </Button>
        {(n.kind === "genre" || n.kind === "family") && n.id !== tree.side && library.source === "spotify" && (
          <Button variant="secondary" size="sm" onClick={() => onPlaylist(id)}>
            <Icon name="music" size="sm" />
            Make a playlist
          </Button>
        )}
        {web && (
          <Button variant="secondary" size="sm" onClick={() => void openPage(web)}>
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

/** Their albums as small whole covers, each a way back to Spotify. The canvas shows the same ones up close. */
function Albums({ artist }: { artist: string }) {
  const { state, reload } = useLoad(() => loadAlbums(artist), [artist]);
  if (state.status === "ready" && !state.data.length) return null;
  return (
    <Group title="Albums">
      {state.status === "loading" && <Skeleton className="h-14 w-full" />}
      {state.status === "error" && (
        <div className="flex items-center justify-between gap-row text-ui">
          <span>{state.error.message}</span>
          <Button variant="secondary" size="xs" onClick={reload}>
            Retry
          </Button>
        </div>
      )}
      {state.status === "ready" && (
        <div className="grid grid-cols-5 gap-1.5">
          {state.data.map((a) => (
            <button
              key={a.id}
              type="button"
              title={a.year ? `${a.name}, ${a.year}` : a.name}
              aria-label={`Open ${a.name} in Spotify`}
              className="aspect-square rounded-sm bg-foreground/10 outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
              onClick={() => void openPage(a.url)}
            >
              {a.image && <img src={a.image} alt="" loading="lazy" className="size-full rounded-sm object-contain" />}
            </button>
          ))}
        </div>
      )}
    </Group>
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
  const genres = [...tree.nodes.values()].filter((n) => n.kind === "genre" || n.kind === "family");
  return {
    rare: genres.filter((n) => n.rare).sort((a, b) => a.players! - b.players!),
    solo: genres.filter((n) => n.solo && !n.rare).sort((a, b) => (a.players ?? Infinity) - (b.players ?? Infinity) || (a.label < b.label ? -1 : 1)),
  };
}

export function Finds({ tree, onFly, onClose }: { tree: GenreTree; onFly: (id: string) => void; onClose: () => void }) {
  const { rare, solo } = React.useMemo(() => finds(tree), [tree]);
  const row = (n: TreeNode, i: number) => (
    <Button key={n.id} variant="ghost" size="sm" className="canopy-rise h-auto shrink-0 justify-start py-1.5" style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }} onClick={() => onFly(n.id)}>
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
    <GlassPanel className="flex min-h-0 w-68 max-w-full flex-col gap-group overflow-y-auto rounded-3xl p-4">
      <div className="flex items-center justify-between gap-inline">
        <h2 className="text-sm font-semibold">Your finds</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Close finds" onClick={onClose}>
          <Icon name="close" />
        </Button>
      </div>
      {rare.length + solo.length === 0 && <p className="text-ui text-muted-foreground">Nothing unusual in this time range. Try another one.</p>}
      {rare.length > 0 && (
        <Group title="Rare genres, cut like crystals">
          <div className="flex flex-col">{rare.map((n, i) => row(n, i))}</div>
        </Group>
      )}
      {solo.length > 0 && (
        <Group title="Genres with one artist, circled by a moon">
          <div className="flex flex-col">{solo.map((n, i) => row(n, rare.length + i))}</div>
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
