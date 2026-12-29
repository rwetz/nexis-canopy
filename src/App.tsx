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
  GlassBackdrop,
  GlassPanel,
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
  PropertyList,
  readAppTokens,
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
  TitleBar,
  useCommandPaletteShortcut,
  useLoad,
  useReducedMotion,
  useTheme,
  WindowResizeEdges,
} from "@nexis/design";
import { AppLogo } from "./AppLogo";
import { loadGenres, loadLibrary, markWelcomeSeen, openPage, readAmbient, saveAmbient, welcomeSeen } from "./backend";
import { ConnectDialog, type Spotify, SpotifySettings, useGenreFill, useSpotify } from "./Spotify";
import { layout, type Placed } from "./music/layout";
import { Motion } from "./music/motion";
import { type Focus, makePalette, paint } from "./music/paint";
import { buildTree, descendants, lineage } from "./music/tree";
import type { Family, GenreTree, Library, TimeRange, TreeNode } from "./music/types";

const RANGES: { id: TimeRange; label: string }[] = [
  { id: "short_term", label: "4 weeks" },
  { id: "medium_term", label: "6 months" },
  { id: "long_term", label: "1 year" },
];
const KIND_ICON = { you: "user", family: "layers", genre: "tag", artist: "users" } as const;
const percent = (share: number) => (share > 0 && share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`);

type View = { tree: GenreTree; home: Map<string, Placed>; library: Library; families: Family[] };

export default function App() {
  const theme = useTheme();
  const stage = React.useRef<StageHandle>(null);
  const [range, setRange] = React.useState<TimeRange>("medium_term");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [welcomeOpen, setWelcomeOpen] = React.useState(false);
  const [ambient, setAmbient] = useAmbient();
  useCommandPaletteShortcut(() => setPaletteOpen((o) => !o));

  const genres = useLoad(loadGenres, []);
  const library = useLoad(() => loadLibrary(range), [range]);
  const spotify = useSpotify(library.reload);
  const fill = useGenreFill(library.state.status === "ready" ? library.state.data : null, range);
  // A load that failed because Spotify ended the sign-in changes the connection too.
  const failed = library.state.status === "error";
  const recheck = React.useEffectEvent(spotify.reload);
  React.useEffect(() => {
    if (failed) recheck();
  }, [failed]);
  // Keep the last tree up while the next range loads, so nodes glide between them.
  const built = React.useMemo<View | null>(() => {
    if (genres.state.status !== "ready" || !fill.library) return null;
    const tree = buildTree(fill.library.artists, genres.state.data.taxonomy, genres.state.data.families);
    return { tree, home: layout(tree), library: fill.library, families: genres.state.data.families };
  }, [genres.state, fill.library]);
  const [shown, setShown] = React.useState<View | null>(null);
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

  const flyTo = (id: string) => {
    if (!shown?.home.has(id)) return;
    setSelectedId(id);
    moved.current = true;
    // after the render that opens the details card, so the flight clears it
    requestAnimationFrame(() => stage.current?.flyTo(branchBounds(shown, id)));
  };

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
      <main className="nexis-shell-body relative min-h-0 flex-1 overflow-hidden">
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
              <TreeView view={view} stage={stage} onMove={() => (moved.current = true)} ambient={ambient} selectedId={selectedId} onSelect={setSelectedId} onFly={flyTo} />
            )
          }
        </DataBoundary>
        )}
        <GlassScope glass>
          <div className="absolute top-4 left-4 flex items-center gap-row">
            <GlassSegmented label="Time range" size="sm" value={range} onChange={setRange} segments={RANGES} />
            {spotify.account?.kind !== "expired" && <SourceNote shown={shown?.library ?? null} loading={library.state.status === "loading"} fill={fill} spotify={spotify} />}
          </div>
          <GlassToolbar aria-label="View" className="absolute bottom-4 left-1/2 -translate-x-1/2">
            <GlassToolbarButton icon="zoom-out" aria-label="Zoom out" onClick={() => stage.current?.zoomBy(1 / 1.6)} />
            <GlassToolbarButton icon="zoom-in" aria-label="Zoom in" onClick={() => stage.current?.zoomBy(1.6)} />
            <GlassToolbarSeparator />
            <GlassToolbarButton onClick={fit}>Whole tree</GlassToolbarButton>
          </GlassToolbar>
          {shown && selectedId && <Details view={shown} id={selectedId} onFly={flyTo} onClose={() => setSelectedId(null)} />}
        </GlassScope>
      </main>

      <SettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen} spotify={spotify} ambient={ambient} onAmbient={setAmbient} />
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
              group: n.kind === "artist" ? "Artists" : "Genres",
              icon: KIND_ICON[n.kind],
              keywords: n.artist?.genres,
              run: () => flyTo(n.id),
            })),
          ...RANGES.map((r) => ({ id: `range-${r.id}`, label: `Show the last ${r.label}`, group: "View", icon: "clock" as const, run: () => setRange(r.id) })),
          { id: "fit", label: "Show the whole tree", group: "View", icon: "expand", shortcut: "0", run: fit },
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

function useAmbient() {
  const [on, setOn] = React.useState(true);
  React.useEffect(() => {
    readAmbient().then(setOn, () => {});
  }, []);
  const set = (next: boolean) => {
    setOn(next);
    // Losing this only means the switch is back on next time.
    saveAmbient(next).catch(() => {});
  };
  return [on, set] as const;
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
      <Badge variant="secondary">Data from Spotify</Badge>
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

/** The world box around a node and everything on it. */
function branchBounds({ tree, home }: View, id: string): Bounds {
  const n = tree.nodes.get(id);
  const ids = n?.kind === "artist" && n.parent ? [id, n.parent] : [id, ...descendants(tree, id)];
  const pad = n?.kind === "artist" ? 60 : 40;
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
  onMove,
  selectedId,
  onSelect,
  onFly,
}: {
  view: View;
  stage: React.RefObject<StageHandle | null>;
  /** Keep turning and twinkling while nobody touches it. */
  ambient: boolean;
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

  React.useLayoutEffect(() => {
    motion.setTarget(view.tree, view.home);
    stage.current?.redraw();
  }, [motion, view, stage]);

  // A canvas cannot read CSS variables: resolve them once per palette.
  const palette = React.useMemo(() => {
    const t = readAppTokens();
    return makePalette(view.families, { dark: theme.resolvedMode === "dark", background: t.background, text: t.foreground });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the epoch is what says the variables changed
  }, [view.families, theme.paletteEpoch, theme.resolvedMode]);
  const rings = React.useMemo(() => [...new Set([...view.home.values()].map((h) => Math.round(Math.hypot(h.x, h.y))))].filter((r) => r > 0), [view]);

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
        const moving = motion.step(frame.dt, reduced);
        if (motion.bodies.size === view.tree.nodes.size) paint(ctx, frame, view.tree, motion, rings, focus, palette);
        return moving || (ambient && front && !reduced);
      }}
      bounds={() => branchBounds(view, view.tree.root)}
      hitTest={(p, camera) => {
        let best: { id: string; d: number } | null = null;
        for (const [id, b] of motion.bodies) {
          // small nodes stay easy to hit when zoomed out
          const d = Math.hypot(p.x - b.x, p.y - b.y) - Math.max(b.r, 7 / camera.k);
          if (d <= 0 && (!best || d < best.d)) best = { id, d };
        }
        return best?.id ?? null;
      }}
      onHover={(id) => {
        motion.hover = id;
        setHoverId(id);
      }}
      onSelect={(id) => {
        if (id && !reduced) motion.ripple(id);
        onSelect(id === view.tree.root ? null : id);
      }}
      onOpen={onFly}
      onDragItem={(id, at, phase) => {
        if (phase === "start") motion.grab(id, at);
        else if (phase === "move") motion.drag(at);
        else motion.release();
      }}
      zoom={{ min: 0.12, max: 16 }}
      insets={{ top: 56, bottom: 72, left: 24, right: selectedId ? 320 : 24 }}
    />
    </div>
  );
}

function Details({ view, id, onFly, onClose }: { view: View; id: string; onFly: (id: string) => void; onClose: () => void }) {
  const { tree } = view;
  const n = tree.nodes.get(id);
  if (!n) return null; // selected in another time range, and not in this one
  const parent = n.parent ? tree.nodes.get(n.parent) : undefined;
  const artists = descendants(tree, id)
    .map((d) => tree.nodes.get(d)!)
    .filter((d) => d.kind === "artist")
    .sort((a, b) => a.artist!.rank - b.artist!.rank);
  const related = n.kind === "artist" ? n.also.map((a) => tree.nodes.get(a)!) : artists.slice(0, 6);
  return (
    <GlassPanel className="absolute top-4 right-4 flex max-h-[calc(100%-6rem)] w-72 max-w-[calc(100%-2rem)] flex-col gap-group overflow-y-auto rounded-3xl p-4">
      <div className="flex items-center justify-between gap-inline">
        <h2 className="min-w-0 truncate text-sm font-semibold">{n.label}</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={onClose}>
          <Icon name="close" />
        </Button>
      </div>
      <PropertyList
        items={
          n.kind === "artist"
            ? [
                { label: "Your rank", value: `${n.artist!.rank} of ${view.library.artists.length}` },
                { label: "Grows on", value: parent?.label ?? "–" },
              ]
            : [
                // Spotify's policy rules out metrics made from its data, so only the sample shows a share
                ...(view.library.source === "sample" ? [{ label: "Share of tree", value: percent(n.share) }] : []),
                { label: "Artists", value: String(artists.length) },
                ...(parent && parent.kind !== "you" ? [{ label: "Part of", value: parent.label }] : []),
              ]
        }
      />
      {related.length > 0 && (
        <div className="flex flex-col gap-inline">
          <h3 className="text-ui text-muted-foreground">{n.kind === "artist" ? "Also in" : "Top artists"}</h3>
          <div className="flex flex-wrap gap-inline">
            {related.map((r: TreeNode) => (
              <Button key={r.id} variant="secondary" size="xs" onClick={() => onFly(r.id)}>
                {r.label}
              </Button>
            ))}
          </div>
        </div>
      )}
      <Button variant="secondary" size="sm" onClick={() => onFly(id)}>
        Fly here
      </Button>
      {n.artist?.url && (
        <Button variant="secondary" size="sm" onClick={() => void openPage(n.artist!.url!)}>
          Open in Spotify
        </Button>
      )}
    </GlassPanel>
  );
}

function SettingsSheet({
  open,
  onOpenChange,
  spotify,
  ambient,
  onAmbient,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spotify: Spotify;
  ambient: boolean;
  onAmbient: (on: boolean) => void;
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
            <SettingRow label="Living galaxy" htmlFor="ambient" description="Shapes and stars keep turning. Off saves power." className="grid-cols-[1fr_auto]">
              <Switch id="ambient" checked={ambient} onCheckedChange={onAmbient} />
            </SettingRow>
          </SettingsGroup>
        </div>
      </SheetContent>
    </Sheet>
  );
}
