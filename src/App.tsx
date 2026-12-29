// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝
//
// Started from the @nexis/design `canvas` template: one zoomable canvas that
// owns the window, glass tools over it, everything reachable from the palette.

import * as React from "react";
import {
  type Bounds,
  Badge,
  Button,
  CanvasStage,
  CommandPalette,
  DataBoundary,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  fmtShortcut,
  cn,
  GlassBackdrop,
  GlassScope,
  GlassSegmented,
  GlassTintControl,
  GlassToolbar,
  GlassToolbarButton,
  GlassToolbarSeparator,
  Icon,
  InterfaceSizeControl,
  KbdHint,
  listNexisThemes,
  type Load,
  MOD_KEY,
  GlassPopover,
  GlassPopoverContent,
  GlassPopoverTrigger,
  Segmented,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingRow,
  SettingsGroup,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SHIFT_KEY,
  type StageHandle,
  Switch,
  toast,
  Toaster,
  TitleBar,
  useCommandPaletteShortcut,
  useLoad,
  useReducedMotion,
  useTheme,
  WindowResizeEdges,
} from "@nexis/design";
import { AnimatePresence, m } from "motion/react";
import { AppLogo } from "./AppLogo";
import { BOUNCE, Pop } from "./bounce";
import { PlayingCard } from "./Card";
import { CARD, type Corner, CORNERS, DOCK, type Dock } from "./dock";
import { PlaylistDialog } from "./Playlist";
import { FilmBar, useFilm } from "./Seasons";
import { isRange, loadAlbums, loadGenres, loadLibrary, loadPicture, loadTracks, markWelcomeSeen, openPage, readAmbient, readDock, readPlacings, readWorld, saveAmbient, saveDock, savePlacings, saveWorld, type Source, welcomeSeen } from "./backend";
import { ConnectDialog, GeniusSettings, type Spotify, SpotifySettings, useGenreFill, useLive, useProfile, useSpotify } from "./Spotify";
import { Details, Finds, finds, type Knowledge, schemeOf, WorldPicker } from "./Panels";
import { type Layer, LAYERS, LayersButton, PlaylistPicker, playlistSource, Strip, useLayers } from "./Layers";
import { Covers } from "./music/covers";
import { Pictures } from "./music/pictures";
import { layout, type Placed, ringsOf } from "./music/layout";
import { Motion } from "./music/motion";
import { type Sound, useSound } from "./music/sound";
import { type Focus, type Live, makePalette, type Palette, paint } from "./music/paint";
import { DECADES, decadeTint, PODCASTS, withPodcasts } from "./music/shelf";
import { buildTree, descendants, genreOf, lineage } from "./music/tree";
import { branchPicture } from "./picture";
import { playBranch } from "./songs";
import type { Family, GenreTree, Library, Placings, PlaylistInfo, TimeRange } from "./music/types";
import { worldById, WORLDS } from "./worlds/worlds";

const RANGES: { id: TimeRange; label: string }[] = [
  { id: "short_term", label: "4 weeks" },
  { id: "medium_term", label: "6 months" },
  { id: "long_term", label: "1 year" },
];
const KIND_ICON = { you: "user", family: "layers", genre: "tag", artist: "users", show: "mic" } as const;
const KIND_GROUP = { you: "Genres", family: "Genres", genre: "Genres", artist: "Artists", show: "Podcasts" } as const;
/** Everything that has a colour of its own besides the genres. */
const COLOURS: Family[] = [PODCASTS, ...DECADES.map((d) => ({ id: d.id, label: d.label, color: d.color, shape: PODCASTS.shape, roots: [] }))];
const paletteOf = (know: Knowledge, world: string, dark: boolean) => makePalette([...know.families, ...COLOURS], schemeOf(worldById(world), dark));
const artistOf = (node: string) => node.slice("artist:".length);
/** The last plays shown as a path: more would be a tangle. */
const HOPS = 16;
/** The next songs shown as a path, the current one included. */
const AHEAD = 6;
const NO_TRACKS: never[] = [];

type View = { tree: GenreTree; home: Map<string, Placed>; library: Library; know: Knowledge; placings: Placings };

export default function App() {
  const theme = useTheme();
  const stage = React.useRef<StageHandle>(null);
  const [range, setRange] = React.useState<TimeRange>("medium_term");
  const [playlist, setPlaylist] = React.useState<PlaylistInfo | null>(null);
  const source: Source = playlist ? playlistSource(playlist) : range;
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [welcomeOpen, setWelcomeOpen] = React.useState(false);
  const [findsOpen, setFindsOpen] = React.useState(false);
  const [ambient, setAmbient] = useSaved(true, readAmbient, saveAmbient);
  const [world, setWorld] = useSaved("space", readWorld, saveWorld);
  const [placings, setPlacings] = useSaved<Placings>({}, readPlacings, savePlacings);
  const [dock, setDock] = useSaved<Dock>(DOCK, readDock, saveDock);
  const [branch, setBranch] = React.useState<string | null>(null);
  const film = useFilm();
  useCommandPaletteShortcut(() => setPaletteOpen((o) => !o));

  const genres = useLoad(loadGenres, []);
  const library = useLoad(() => loadLibrary(source), [source]);
  const tracks = useLoad(() => loadTracks(range), [range]);
  const spotify = useSpotify(
    () => {
      library.reload();
      tracks.reload();
    },
    () => {
      setPlacings({});
      setPlaylist(null);
      layers.clear();
    },
  );
  const allow = () => spotify.setDialogOpen(true);
  const live = useLive(spotify);
  const me = useProfile(spotify);
  // whatever Spotify says, the line follows the computer: a new song or a click on the window wakes it after a long silence
  const sound = useSound(dock.listen && dock.shown, live.playing?.on ? live.playing.track?.id : live.status);
  const fill = useGenreFill(library.state.status === "ready" ? library.state.data : null, source);
  const layers = useLayers(live, library.state.status === "ready" && (library.state.data.waiting === 0 || (fill.waiting === 0 && !!fill.library && fill.library.artists.every((a) => !a.looking)) || !!fill.stuck));
  const setLayer = (layer: Layer, on: boolean) => {
    if (on && layer !== "follow" && !(layer === "recent" ? live.may : spotify.full)) return allow();
    layers.set(layer, on);
  };
  // A load that failed because Spotify ended the sign-in changes the connection too.
  const failed = library.state.status === "error";
  const recheck = React.useEffectEvent(spotify.reload);
  React.useEffect(() => {
    if (failed) recheck();
  }, [failed]);
  // Keep the last tree up while the next range loads, so nodes glide between them.
  const [shown, setShown] = React.useState<View | null>(null);
  const frame = film.frame;
  const built = React.useMemo<View | null>(() => {
    if (genres.state.status !== "ready" || !fill.library) return null;
    const know = genres.state.data;
    const mine = new Set(fill.library.artists.map((a) => a.id));
    // forgotten artists belong to what you listen to, not to one playlist
    const ghosts = isRange(source) ? layers.ghosts.filter((a) => !mine.has(a.id)) : [];
    const library = { ...fill.library, artists: frame ? frame.artists : ghosts.length ? [...fill.library.artists, ...ghosts] : fill.library.artists };
    // whoever has a place keeps it, unless the listener just moved somebody or it is another library
    const before = shown && shown.placings === placings && shown.library.source === library.source ? shown.tree : undefined;
    const tree = withPodcasts(buildTree(library.artists, know.taxonomy, know.families, { players: know.players, placings, notes: know.notes, before }), frame ? [] : layers.shows);
    return { tree, home: layout(tree), library, know, placings };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `shown` is only the starting point, not a reason to build again
  }, [genres.state, fill.library, placings, frame, layers.ghosts, layers.shows]);
  if (built && built !== shown) setShown(built);
  const state = ((): Load<View> => {
    if (genres.state.status === "error") return genres.state;
    if (library.state.status === "error") return library.state;
    return shown ? { status: "ready", data: shown } : { status: "loading" };
  })();

  React.useEffect(() => {
    welcomeSeen().then((seen) => setWelcomeOpen(!seen), () => setWelcomeOpen(true));
  }, []);
  const closeWelcome = () => {
    setWelcomeOpen(false);
    // Losing this only means the welcome shows once more.
    markWelcomeSeen().catch(() => {});
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "," || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setSettingsOpen((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Until you move the view yourself, it stays fitted while the tree changes.
  const moved = React.useRef(false);
  const fit = () => {
    moved.current = false;
    stage.current?.fit();
  };
  React.useEffect(() => {
    if (shown && !moved.current) stage.current?.fit();
  }, [shown]);

  const [flight, setFlight] = React.useState<{ id: string; close?: number } | null>(null);
  const flyTo = (id: string) => {
    if (!shown?.home.has(id)) return;
    moved.current = true;
    // already there: go one level closer, to the albums
    setFlight({ id, close: id === selectedId && id.startsWith("artist:") && flight?.id === id && flight.close !== 5 ? 5 : undefined });
    setSelectedId(id);
  };
  const fly = React.useEffectEvent((id: string, close?: number) => shown && stage.current?.flyTo(branchBounds(shown, id, close)));
  // after the render that opens the details card, so the flight clears it
  React.useEffect(() => {
    if (flight) fly(flight.id, flight.close);
  }, [flight]);

  const place = (node: string, genre: string | null) => {
    const id = artistOf(node);
    const before = placings;
    const { [id]: _, ...rest } = placings;
    setPlacings(genre ? { ...rest, [id]: genre } : rest);
    const name = shown?.tree.nodes.get(node)?.label ?? "Artist";
    if (genre) toast.success(`${name} moved`, { description: "Canopy will remember it.", action: { label: "Undo", onClick: () => setPlacings(before) } });
  };

  // A flight past every big genre and then the unusual ones. Any touch of the tree ends it.
  const [touring, setTouring] = React.useState(false);
  const visit = React.useEffectEvent((i: number) => {
    if (!shown) return false;
    const { tree } = shown;
    const { rare, solo } = finds(tree);
    const stops = [...tree.nodes.get(tree.root)!.children.filter((c) => tree.nodes.get(c)!.kind === "family"), ...[...rare, ...solo].slice(0, 8).map((n) => n.id)];
    if (i >= stops.length) return false;
    flyTo(stops[i]);
    return true;
  });
  const home = React.useEffectEvent(() => {
    setSelectedId(null);
    fit();
  });
  React.useEffect(() => {
    if (!touring) return;
    let i = 0;
    visit(i);
    const timer = setInterval(() => {
      if (visit(++i)) return;
      setTouring(false);
      home();
    }, 4200);
    const stop = (e: KeyboardEvent) => e.key === "Escape" && setTouring(false);
    window.addEventListener("keydown", stop);
    return () => {
      clearInterval(timer);
      window.removeEventListener("keydown", stop);
    };
  }, [touring]);

  const scene = React.useMemo<Live>(() => {
    const here = (id: string) => (shown?.tree.nodes.has(`artist:${id}`) ? `artist:${id}` : null);
    const now = (live.playing?.on ? live.playing.track : null)?.artists.map(([id]) => here(id)).find((id) => id) ?? null;
    const trail = (live.recent ?? []).map((t) => t.artists.map(([id]) => here(id)).find((id) => id)).filter((id): id is string => !!id);
    const next = (layers.ahead ?? []).slice(0, AHEAD - 1).map((t) => t.artists.map(([id]) => here(id)).find((id) => id)).filter((id): id is string => !!id);
    const ahead = layers.ahead ? [...(now ? [now] : []), ...next].filter((id, i, all) => id !== all[i - 1]) : [];
    const tint = layers.shelf && shown ? decadeTint(shown.tree, [...layers.shelf.songs, ...(tracks.state.status === "ready" ? tracks.state.data : NO_TRACKS)]) : null;
    return { now, trail: trail.filter((id, i) => id !== trail[i - 1]).slice(0, HOPS).reverse(), ahead, tint, fresh: new Set(frame?.fresh) };
  }, [live.playing, live.recent, shown, frame, layers.ahead, layers.shelf, tracks.state]);

  // Follow along: the view goes where the music goes. An older selection would dim it.
  const follow = layers.has("follow");
  const watch = React.useEffectEvent((id: string) => {
    if (film.loading || film.frame || !shown?.home.has(id)) return;
    moved.current = true;
    setTouring(false);
    setSelectedId(null);
    setFlight({ id, close: 12 });
  });
  React.useEffect(() => {
    if (follow && scene.now) watch(scene.now);
  }, [follow, scene.now]);

  const startFilm = (kind: "seasons" | "years") => {
    if (kind === "years" && !spotify.full) return allow();
    setTouring(false);
    setSelectedId(null);
    setFindsOpen(false);
    moved.current = false;
    film.start(kind);
  };

  // The card's corner decides where everything else goes: the finds share its side, the time range and the details take the other.
  const filming = film.loading || !!frame;
  const main = React.useRef<HTMLElement>(null);
  const room = useRoom(main);
  const [vertical, side] = dock.corner.split("-") as ["top" | "bottom", "left" | "right"];
  const small = dock.compact || room.width < 54 || room.height < 40 || (findsOpen && room.height < 46);
  const card = dock.shown ? (small ? CARD.small : CARD) : null;
  const other = side === "left" ? "right" : "left";
  const low = !!card && vertical === "bottom";
  const lifted = low && room.width < 64; // no room beside the toolbar
  const slide = low && !lifted ? (side === "right" ? -1 : 1) * (card.width / 2) : 0;
  const inset = { [side]: room.unit * (findsOpen ? 19 : card && !small ? (selectedId ? 18.5 : 8) : 1.5), [other]: room.unit * (selectedId ? 21.5 : 1.5), bottom: room.unit * ((filming ? (film.kind === "years" ? 9 : 7.75) : 4.5) + (filming ? 0 : (layers.shelf ? 3 : 0) + (layers.ahead ? 3 : 0))) } as { left: number; right: number; bottom: number };
  const refit = React.useEffectEvent(() => {
    if (!moved.current) stage.current?.fit();
  });
  React.useEffect(() => refit(), [dock.corner, small, dock.shown, filming, findsOpen, !!layers.shelf, !!layers.ahead]);

  return (
    <div data-app-shell className="flex h-full flex-col bg-background text-foreground">
      <GlassBackdrop />
      <WindowResizeEdges />
      <TitleBar
        className="nexis-shell-header"
        brand={<AppLogo className="size-[18px]" />}
        title="Canopy"
        actions={
          <>
            <Button variant="ghost" size="icon-sm" aria-label="Find a genre or artist" onClick={() => setPaletteOpen(true)}>
              <Icon name="search" />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Settings" onClick={() => setSettingsOpen(true)}>
              <Icon name="settings" />
            </Button>
          </>
        }
      />
      <main ref={main} className="nexis-shell-body relative min-h-0 flex-1 overflow-hidden">
        {spotify.account?.kind === "expired" ? (
          <Empty className="absolute inset-0">
            <EmptyHeader>
              <EmptyTitle>Spotify has signed Canopy out</EmptyTitle>
              <EmptyDescription>It does this every six months, or when you remove the app from your account.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="brand" onClick={() => spotify.setDialogOpen(true)}>
                Sign in again
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
        <DataBoundary
          state={state}
          onRetry={() => {
            genres.reload();
            library.reload();
          }}
          noun="your genre tree"
          className="pt-20"
        >
          {(view) =>
            view.library.artists.length === 0 ? (
              <Empty className="absolute inset-0">
                <EmptyHeader>
                  <EmptyTitle>Nothing has grown here yet</EmptyTitle>
                  <EmptyDescription>There is no listening for this time range. Try a longer one.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <TreeView view={view} stage={stage}
                covers={spotify.account?.kind === "connected"}
                onMove={() => {
                  moved.current = true;
                  setTouring(false);
                }}
                world={world}
                live={scene}
                sound={sound}
                insets={inset}
                onPlace={place}
                ambient={ambient} selectedId={selectedId} onSelect={setSelectedId} onFly={flyTo} />
            )
          }
        </DataBoundary>
        )}
        <GlassScope glass>
          <Pop at={other} className={cn("absolute top-4 flex max-w-[calc(100%-2rem)] items-center gap-row", other === "left" ? "left-4" : "right-4 flex-row-reverse")}>
            {!filming &&
              (playlist ? (
                <GlassToolbar aria-label="Where the tree grows from" className="max-w-72">
                  <span className="min-w-0 truncate px-2 text-ui">From {playlist.name}</span>
                  <GlassToolbarButton icon="close" aria-label="Back to your listening" onClick={() => setPlaylist(null)} />
                </GlassToolbar>
              ) : (
                <>
                  <GlassSegmented label="Time range" size="sm" value={range} onChange={setRange} segments={RANGES} />
                  {spotify.account?.kind === "connected" && <PlaylistPicker full={spotify.full} onAllow={allow} onPick={setPlaylist} />}
                </>
              ))}
            {spotify.account?.kind !== "expired" && <SourceNote shown={shown?.library ?? null} loading={library.state.status === "loading"} fill={fill} spotify={spotify} />}
          </Pop>

          <div className="pointer-events-none absolute inset-x-4 bottom-4 z-20 flex justify-center">
            <m.div className="pointer-events-auto flex max-w-full flex-col items-center gap-2" initial={{ y: 60, x: `${slide}rem` }} animate={{ y: 0, x: `${slide}rem` }} transition={BOUNCE}>
              {!filming && <Strip layers={layers} tree={shown?.tree ?? null} onFly={flyTo} />}
              <AnimatePresence mode="popLayout" initial={false}>
                {filming ? (
                  <Pop key="film">
                    <FilmBar film={film} />
                  </Pop>
                ) : (
                  <Pop key="tools">
                    <GlassToolbar aria-label="View">
                      <GlassToolbarButton icon="zoom-out" aria-label="Zoom out" onClick={() => stage.current?.zoomBy(1 / 1.6)} />
                      <GlassToolbarButton icon="zoom-in" aria-label="Zoom in" onClick={() => stage.current?.zoomBy(1.6)} />
                      <GlassToolbarSeparator />
                      <GlassToolbarButton onClick={fit}>Whole tree</GlassToolbarButton>
                      <GlassToolbarSeparator />
                      <GlassToolbarButton icon={touring ? "stop" : "navigate"} active={touring} onClick={() => setTouring(!touring)}>
                        Tour
                      </GlassToolbarButton>
                      <GlassToolbarButton icon="leaf" onClick={() => startFilm("seasons")}>
                        Seasons
                      </GlassToolbarButton>
                      {spotify.account?.kind === "connected" && (
                        <GlassToolbarButton icon="hourglass" onClick={() => startFilm("years")}>
                          Years
                        </GlassToolbarButton>
                      )}
                      <GlassToolbarButton icon="star" active={findsOpen} onClick={() => setFindsOpen(!findsOpen)}>
                        Finds
                      </GlassToolbarButton>
                      {spotify.account?.kind === "connected" && <LayersButton layers={layers} onSet={setLayer} />}
                      <GlassPopover>
                        <GlassPopoverTrigger asChild>
                          <GlassToolbarButton icon="shapes">World</GlassToolbarButton>
                        </GlassPopoverTrigger>
                        <GlassPopoverContent side="top" className="max-h-[70vh] w-64 overflow-y-auto">
                          {shown && <WorldPicker value={world} onChange={setWorld} families={shown.know.families} />}
                        </GlassPopoverContent>
                      </GlassPopover>
                    </GlassToolbar>
                  </Pop>
                )}
              </AnimatePresence>
            </m.div>
          </div>

          <AnimatePresence>
            {shown && findsOpen && (
              <Pop
                key="finds"
                at={`${side} ${vertical} ${small}`}
                className={cn("absolute flex max-w-[calc(100%-2rem)] flex-col", side === "left" ? "left-4" : "right-4")}
                style={{
                  top: card && !low ? `${card.height + 2}rem` : "1rem",
                  maxHeight: `calc(100% - ${(card ? card.height + 2 : 1) + (low ? (lifted ? 4.75 : 1) : 4.75)}rem)`,
                }}
              >
                <Finds tree={shown.tree} onFly={flyTo} onClose={() => setFindsOpen(false)} />
              </Pop>
            )}
            {shown && selectedId && shown.tree.nodes.has(selectedId) && (
              <Pop key="details" at={other} className={cn("absolute top-17 flex max-h-[calc(100%-9rem)] max-w-[calc(100%-2rem)] flex-col", other === "left" ? "left-4" : "right-4")}>
                <Details
                  key={selectedId}
                  view={shown}
                  id={selectedId}
                  know={shown.know}
                  tracks={tracks.state.status === "ready" ? tracks.state.data : NO_TRACKS}
                  placed={artistOf(selectedId) in placings}
                  source={source}
                  full={spotify.full}
                  onAllow={allow}
                  onPlayed={() => {
                    live.refresh();
                    setTimeout(layers.again, 700);
                  }}
                  onPlace={place}
                  onFly={flyTo}
                  onPlaylist={setBranch}
                  onClose={() => setSelectedId(null)}
                />
              </Pop>
            )}
          </AnimatePresence>
          <AnimatePresence>
            {dock.shown && (
              <PlayingCard
                key="card"
                live={live}
                profile={me}
                sound={sound}
                tree={shown?.tree ?? null}
                dock={dock}
                small={small}
                full={spotify.full}
                lifted={lifted}
                onDock={(d) => setDock({ ...dock, ...d })}
                onFly={flyTo}
                onSignIn={() => spotify.setDialogOpen(true)}
              />
            )}
          </AnimatePresence>
          {/* Spotify asks to be named wherever its data shows. The card does it; without the card, this. */}
          {!dock.shown && shown?.library.source === "spotify" && <p className="pointer-events-none absolute bottom-4 left-4 text-caption text-muted-foreground max-lg:bottom-18">Data from Spotify</p>}
        </GlassScope>
      </main>

      {branch && shown?.tree.nodes.has(branch) && <PlaylistDialog tree={shown.tree} branch={branch} label={shown.tree.nodes.get(branch)!.label} source={source} draw={() => branchPicture(shown.tree, shown.home, branch, branchBounds(shown, branch), paletteOf(shown.know, world, theme.resolvedMode === "dark"))} spotify={spotify} onClose={() => setBranch(null)} />}
      {/* opposite the card, so a message never lands on it */}
      <Toaster position={dock.corner === "bottom-right" ? "bottom-left" : "bottom-right"} offset={{ bottom: "4.75rem", left: "1rem", right: "1rem" }} />
      <SettingsSheet dock={dock} onDock={(d) => setDock({ ...dock, ...d })} open={settingsOpen} onOpenChange={setSettingsOpen} spotify={spotify} ambient={ambient} onAmbient={setAmbient} world={shown && <WorldPicker value={world} onChange={setWorld} families={shown.know.families} />} />
      <ConnectDialog spotify={spotify} />

      <Dialog open={welcomeOpen} onOpenChange={(open) => !open && closeWelcome()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Welcome to Canopy</DialogTitle>
            <DialogDescription>
              Your music as a tree of genres, with you in the middle. Scroll to zoom in and see smaller genres and artists. Drag any branch, or double-click it to fly
              there. Connect Spotify to grow your own, or look around with a sample first.
            </DialogDescription>
          </DialogHeader>
          <KbdHint label="Find anything" keys={[MOD_KEY, SHIFT_KEY, "P"]} />
          <DialogFooter>
            <Button variant="secondary" onClick={closeWelcome}>
              Explore the sample
            </Button>
            <Button
              variant="brand"
              onClick={() => {
                closeWelcome();
                spotify.setDialogOpen(true);
              }}
            >
              Connect Spotify
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        commands={[
          ...[...(shown?.tree.nodes.values() ?? [])]
            .filter((n) => n.kind !== "you")
            .map((n) => ({
              id: n.id,
              label: n.label,
              group: KIND_GROUP[n.kind],
              icon: KIND_ICON[n.kind],
              keywords: n.artist?.genres,
              run: () => flyTo(n.id),
            })),
          ...RANGES.map((r) => ({ id: `range-${r.id}`, label: `Show the last ${r.label}`, group: "View", icon: "clock" as const, run: () => { setPlaylist(null); setRange(r.id); } })),
          ...(live.status === "playing" && spotify.full
            ? [
                { id: "play", label: live.playing!.on ? "Pause" : "Play", group: "Spotify", icon: live.playing!.on ? ("pause" as const) : ("play" as const), run: () => void live.act(live.playing!.on ? "pause" : "play") },
                { id: "next", label: "Next song", group: "Spotify", icon: "skip-forward" as const, run: () => void live.act("next") },
                { id: "previous", label: "Previous song", group: "Spotify", icon: "skip-back" as const, run: () => void live.act("previous") },
              ]
            : []),
          ...(shown && selectedId && spotify.full && shown.tree.nodes.has(selectedId) && !selectedId.startsWith("show:") && selectedId !== shown.tree.side
            ? [{ id: "play-branch", label: `Play ${shown.tree.nodes.get(selectedId)!.label}`, group: "Spotify", icon: "play" as const, run: () => void playBranch(shown.tree, selectedId, source, "now").then(live.refresh) }]
            : []),
          ...(spotify.account?.kind === "connected"
            ? [
                ...LAYERS.map((l) => ({ id: `layer-${l.id}`, label: `${layers.has(l.id) ? "Hide" : "Show"}: ${l.label}`, group: "Layers", icon: l.icon, run: () => setLayer(l.id, !layers.has(l.id)) })),
                { id: "years", label: "Watch your library grow year by year", group: "View", icon: "hourglass" as const, run: () => startFilm("years") },
              ]
            : []),
          { id: "fit", label: "Show the whole tree", group: "View", icon: "expand", shortcut: "0", run: fit },
          { id: "tour", label: "Take the tour", group: "View", icon: "navigate", run: () => setTouring(true) },
          { id: "seasons", label: "Watch your seasons grow", group: "View", icon: "leaf", run: () => startFilm("seasons") },
          { id: "card", label: dock.shown ? "Hide the playing card" : "Show the playing card", group: "Playing card", icon: "music", run: () => setDock({ ...dock, shown: !dock.shown }) },
          { id: "card-size", label: dock.compact ? "Make the playing card big" : "Make the playing card small", group: "Playing card", icon: "collapse", run: () => setDock({ ...dock, shown: true, compact: !dock.compact }) },
          ...CORNERS.map((c) => ({ id: `card-${c.id}`, label: `Playing card: ${c.label.toLowerCase()}`, group: "Playing card", icon: "music" as const, run: () => setDock({ ...dock, shown: true, corner: c.id }) })),
          { id: "finds", label: "Show your finds", group: "View", icon: "star", run: () => setFindsOpen(true) },
          ...WORLDS.map((w) => ({ id: `world-${w.id}`, label: `World: ${w.label}`, group: "View", icon: "shapes" as const, run: () => setWorld(w.id) })),
          { id: "mode", label: "Toggle light / dark", group: "View", icon: "contrast", run: () => theme.setMode(theme.resolvedMode === "dark" ? "light" : "dark") },
          spotify.account?.kind === "connected"
            ? { id: "disconnect", label: "Disconnect Spotify", group: "App", icon: "close", run: () => void spotify.leave() }
            : { id: "connect", label: "Connect Spotify", group: "App", icon: "user", run: () => spotify.setDialogOpen(true) },
          { id: "settings", label: "Open settings", group: "App", icon: "settings", shortcut: fmtShortcut(MOD_KEY, ","), run: () => setSettingsOpen(true) },
          { id: "welcome", label: "Show the welcome", group: "App", icon: "info", run: () => setWelcomeOpen(true) },
        ]}
      />
    </div>
  );
}

/** A setting kept on disk. Losing it only means the default comes back next time. */
function useSaved<T>(initial: T, read: () => Promise<T>, save: (value: T) => Promise<void>) {
  const [value, setValue] = React.useState(initial);
  const load = React.useEffectEvent(() => void read().then(setValue, () => {}));
  React.useEffect(() => load(), []);
  const set = (next: T) => {
    setValue(next);
    save(next).catch(() => {});
  };
  return [value, set] as const;
}

/** How big the shell is, in rem, so the numbers mean the same at every interface size. */
function useRoom(ref: React.RefObject<HTMLElement | null>) {
  const [room, setRoom] = React.useState({ width: 80, height: 48, unit: 16 });
  React.useLayoutEffect(() => {
    const el = ref.current!;
    const watch = new ResizeObserver(() => {
      const unit = parseFloat(getComputedStyle(document.documentElement).fontSize);
      setRoom({ width: el.clientWidth / unit, height: el.clientHeight / unit, unit });
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return room;
}

/** Where the picture comes from, and what is still on its way. */
function SourceNote({ shown, loading, fill, spotify }: { shown: Library | null; loading: boolean; fill: ReturnType<typeof useGenreFill>; spotify: Spotify }) {
  if (!shown) return null;
  if (loading && spotify.account?.kind === "connected") return <Badge variant="secondary">Loading from Spotify</Badge>;
  if (shown.source === "sample")
    return (
      <>
        <Badge variant="secondary">Sample data</Badge>
        {spotify.account?.kind === "none" && (
          <Button variant="secondary" size="xs" onClick={() => spotify.setDialogOpen(true)}>
            Connect Spotify
          </Button>
        )}
      </>
    );
  return (
    <>
      {fill.waiting > 0 && !fill.stuck && (
        <Badge variant="secondary" role="status">
          Finding genres for {fill.waiting} {fill.waiting === 1 ? "artist" : "artists"}
        </Badge>
      )}
      {fill.stuck && (
        <>
          <Badge variant="warning" role="status">
            {fill.stuck} {fill.waiting} left
          </Badge>
          <Button variant="secondary" size="xs" onClick={fill.resume}>
            Resume
          </Button>
        </>
      )}
    </>
  );
}

/** The world box around a node and everything on it, or only `close` times its own size. */
function branchBounds({ tree, home }: Pick<View, "tree" | "home">, id: string, close?: number): Bounds {
  const n = tree.nodes.get(id);
  const at = home.get(id);
  if (close && at) return { minX: at.x - at.r * close, minY: at.y - at.r * close, maxX: at.x + at.r * close, maxY: at.y + at.r * close };
  const ids = id === tree.root && tree.side ? [...tree.nodes.keys()] : n?.kind === "artist" && n.parent ? [id, n.parent] : [id, ...descendants(tree, id)];
  const pad = n?.solo ? 170 : n?.kind === "artist" ? 60 : 40;
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const i of ids) {
    const p = home.get(i);
    if (!p) continue;
    b.minX = Math.min(b.minX, p.x - p.r - pad);
    b.minY = Math.min(b.minY, p.y - p.r - pad);
    b.maxX = Math.max(b.maxX, p.x + p.r + pad);
    b.maxY = Math.max(b.maxY, p.y + p.r + pad);
  }
  return b;
}

function TreeView({
  view,
  stage,
  ambient,
  world,
  live,
  sound,
  insets,
  onPlace,
  onMove,
  selectedId,
  onSelect,
  onFly,
  covers: withCovers,
}: {
  view: View;
  /** Show an artist's picture and albums up close. */
  covers: boolean;
  stage: React.RefObject<StageHandle | null>;
  /** Keep turning and twinkling while nobody touches it. */
  ambient: boolean;
  world: string;
  live: Live;
  sound: Sound;
  /** What floating things cover on each side. */
  insets: { left: number; right: number; bottom: number };
  /** An artist was dropped on a genre. */
  onPlace: (artistNode: string, genre: string) => void;
  /** The view was dragged, zoomed or steered by hand. */
  onMove: () => void;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onFly: (id: string) => void;
}) {
  const theme = useTheme();
  const reduced = useReducedMotion() ?? false;
  const [motion] = React.useState(() => new Motion());
  const [hoverId, setHoverId] = React.useState<string | null>(null);
  const [pictures] = React.useState(() => new Pictures(loadPicture, () => stage.current?.redraw()));
  const [covers] = React.useState(() => new Covers(loadAlbums, () => stage.current?.redraw()));

  React.useLayoutEffect(() => {
    motion.setTarget(view.tree, view.home);
    stage.current?.redraw();
  }, [motion, view, stage]);

  // A canvas cannot read CSS variables: resolve them once per palette.
  const palette = React.useMemo(
    () => paletteOf(view.know, world, theme.resolvedMode === "dark"),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the epoch is what says the variables changed
    [view.know, world, theme.paletteEpoch, theme.resolvedMode],
  );
  const rings = React.useMemo(() => ringsOf(view.tree, view.home), [view]);
  // A new world opens out from you, over the one before it.
  const opening = React.useRef<{ from: Palette | null; to: Palette; t: number }>({ from: null, to: palette, t: 1 });
  React.useLayoutEffect(() => {
    const now = opening.current;
    if (now.to !== palette) opening.current = { from: now.to, to: palette, t: 0 };
    stage.current?.redraw();
  }, [palette, stage]);

  // The idle movement costs a frame every tick, so it stops when the window is not the one in use.
  const [front, setFront] = React.useState(() => document.hasFocus());
  React.useEffect(() => {
    const update = () => setFront(document.hasFocus());
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);

  const focus = React.useMemo<Focus>(() => {
    const id = hoverId ?? selectedId;
    const n = id ? view.tree.nodes.get(id) : undefined;
    return n && n.kind !== "you" ? { id: n.id, lit: lineage(view.tree, n.id), also: n.also } : null;
  }, [view, hoverId, selectedId]);

  return (
    <div className="contents" onPointerDownCapture={onMove} onWheelCapture={onMove} onKeyDownCapture={(e) => e.key !== "0" && onMove()}>
    <CanvasStage
      ref={stage}
      label={`Genre tree with ${view.library.artists.length} artists. Use the command palette to go to a genre or artist.`}
      draw={(ctx, frame) => {
        // behind another window it rests, unless there is music to move to
        const alive = ambient && !reduced && (front || !!live.now);
        motion.turning = alive;
        const moving = motion.step(frame.dt, reduced);
        const showing = withCovers && covers.step(view.tree, motion, frame, selectedId);
        const world = opening.current;
        world.t = reduced ? 1 : Math.min(1, world.t + frame.dt / 0.9);
        const leaving = world.from && world.t < 1 ? { ground: world.from.ground, t: world.t } : null;
        if (motion.bodies.size === view.tree.nodes.size) paint(ctx, frame, { tree: view.tree, motion, rings, focus, palette, live, leaving, beat: reduced ? [] : sound.at(frame.time), covers: withCovers ? covers : undefined, pictures: withCovers ? pictures : undefined });
        return moving || pictures.growing || showing || !!leaving || alive;
      }}
      bounds={() => branchBounds(view, view.tree.root)}
      hitTest={(p, camera) => {
        const cover = withCovers ? covers.hit(motion, p) : null;
        if (cover) return cover.id;
        let best: { id: string; d: number } | null = null;
        for (const [id, b] of motion.bodies) {
          // small nodes stay easy to hit when zoomed out
          const d = Math.hypot(p.x - b.x, p.y - b.y) - Math.max(b.r, 7 / camera.k);
          if (d <= 0 && (!best || d < best.d)) best = { id, d };
        }
        return best?.id ?? null;
      }}
      onHover={(id) => {
        covers.hover = id?.startsWith("album:") ? id : null;
        motion.hover = covers.hover ? null : id;
        setHoverId(motion.hover);
        stage.current?.redraw();
      }}
      onSelect={(id) => {
        const cover = id?.startsWith("album:") && covers.spots(motion).find((s) => s.id === id);
        if (cover) return void openPage(cover.cover.url);
        if (id && !reduced) motion.ripple(id);
        onSelect(id === view.tree.root ? null : id);
      }}
      onOpen={(id) => !id.startsWith("album:") && onFly(id)}
      onDragItem={(id, at, phase) => {
        if (id.startsWith("album:")) return;
        if (phase === "start") return motion.grab(id, at);
        const n = view.tree.nodes.get(id);
        if (phase === "move") {
          motion.drag(at);
          if (n?.kind === "artist") motion.drop = landing(view.tree, motion, n.id, at, stage.current?.camera().k ?? 1);
          return;
        }
        const on = motion.drop && view.tree.nodes.get(motion.drop);
        motion.release();
        const genre = on ? genreOf(on) : null;
        if (genre) onPlace(id, genre);
      }}
      zoom={{ min: 0.12, max: 16 }}
      insets={{ top: 56, ...insets }}
    />
    </div>
  );
}

/** The genre under a dragged artist, if it is not the one it already hangs on. */
function landing(tree: GenreTree, motion: Motion, artist: string, at: { x: number; y: number }, k: number): string | null {
  let best: { id: string; d: number } | null = null;
  for (const n of tree.nodes.values()) {
    if (!genreOf(n) || n.id === tree.nodes.get(artist)!.parent) continue;
    const b = motion.bodies.get(n.id)!;
    const d = Math.hypot(at.x - b.x, at.y - b.y) - b.r * 1.3 - 14 / k;
    if (d <= 0 && (!best || d < best.d)) best = { id: n.id, d };
  }
  return best?.id ?? null;
}

function SettingsSheet({
  open,
  onOpenChange,
  spotify,
  ambient,
  onAmbient,
  world,
  dock,
  onDock,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spotify: Spotify;
  ambient: boolean;
  onAmbient: (on: boolean) => void;
  dock: Dock;
  onDock: (d: Partial<Dock>) => void;
  /** The world picker, once the genres are loaded. */
  world: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Settings</SheetTitle>
          <SheetDescription>Your account and how Canopy looks.</SheetDescription>
        </SheetHeader>
        <div className="px-gutter pb-section">
          <SpotifySettings spotify={spotify} />
          <GeniusSettings spotify={spotify} />
          <SettingsGroup title="Appearance">
            <SettingRow label="Mode" align="stretch" className="grid-cols-1">
              <Segmented
                label="Mode"
                value={theme.mode}
                onChange={(m) => theme.setMode(m)}
                segments={[
                  { id: "light", label: "Light" },
                  { id: "dark", label: "Dark" },
                  { id: "system", label: "System" },
                ]}
              />
            </SettingRow>
            <SettingRow label="Theme" htmlFor="theme" align="stretch" className="grid-cols-1">
              <Select value={theme.themeId} onValueChange={theme.setThemeId}>
                <SelectTrigger id="theme" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {listNexisThemes().map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>
            <SettingRow label="Interface size" align="stretch" className="grid-cols-1">
              <InterfaceSizeControl />
            </SettingRow>
            <SettingRow label="Glass" align="stretch" className="grid-cols-1">
              <GlassTintControl />
            </SettingRow>
            <SettingRow label="World" description="The background your tree grows in." align="stretch" className="grid-cols-1">
              {world}
            </SettingRow>
            <SettingRow label="Keep moving" htmlFor="ambient" description="Shapes and backgrounds stay alive while you look. Off saves power." className="grid-cols-[1fr_auto]">
              <Switch id="ambient" checked={ambient} onCheckedChange={onAmbient} />
            </SettingRow>
          </SettingsGroup>
          <SettingsGroup title="Playing card">
            <SettingRow label="Show the card" htmlFor="card-shown" description="You, the song and a line that moves with it. Drag it to any corner." className="grid-cols-[1fr_auto]">
              <Switch id="card-shown" checked={dock.shown} onCheckedChange={(shown) => onDock({ shown })} />
            </SettingRow>
            <SettingRow label="Corner" htmlFor="card-corner" align="stretch" className="grid-cols-1">
              <Select value={dock.corner} onValueChange={(c) => onDock({ corner: c as Corner })}>
                <SelectTrigger id="card-corner" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CORNERS.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>
            <SettingRow
              label="Move with the sound"
              htmlFor="card-listen"
              description="Follows what your computer plays, on Windows. Only how loud it is, low to high, is measured: nothing is recorded or sent, and the microphone is not used."
              className="grid-cols-[1fr_auto]"
            >
              <Switch id="card-listen" checked={dock.listen} onCheckedChange={(listen) => onDock({ listen })} />
            </SettingRow>
          </SettingsGroup>
        </div>
      </SheetContent>
    </Sheet>
  );
}
