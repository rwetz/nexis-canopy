// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** What can be laid over the tree: the way ahead, what was forgotten, podcasts, decades. Each is off until asked for. */

import * as React from "react";
import { m } from "motion/react";
import { Button, cn, DataBoundary, Empty, EmptyDescription, EmptyHeader, EmptyTitle, GlassPanel, GlassPopover, GlassPopoverContent, GlassPopoverTrigger, GlassToolbarButton, Icon, type IconName, Spinner, Switch, toast, useLoad } from "@nexis/design";
import { loadLibrary, loadPlaylists, loadShelf, loadShows, type Source, upNext } from "./backend";
import { BOUNCE } from "./bounce";
import { DECADES } from "./music/shelf";
import type { Artist, GenreTree, PlaylistInfo, Track } from "./music/types";
import { type Live, useGenreFill } from "./Spotify";

export type Layer = "recent" | "next" | "follow" | "forgotten" | "podcasts" | "decades";
export const LAYERS: { id: Layer; label: string; text: string; icon: IconName }[] = [
  { id: "recent", label: "Last plays", text: "A path through what you just heard", icon: "history" },
  { id: "next", label: "Up next", text: "A path through what comes next", icon: "queue" },
  { id: "follow", label: "Follow along", text: "Fly to each artist as they start", icon: "navigate" },
  { id: "forgotten", label: "Forgotten", text: "Artists you keep but no longer play, as faded leaves", icon: "leaf" },
  { id: "decades", label: "Decades", text: "Colours by when your songs came out", icon: "calendar" },
  { id: "podcasts", label: "Podcasts", text: "A small tree of the shows you follow", icon: "mic" },
];
const NONE: never[] = [];

/** Loads something while `on`, and switches it off with a word if that fails. */
function useWhile<T>(on: boolean, load: () => Promise<T>, what: string, off: () => void): { data: T | null; loading: boolean } {
  const { state } = useLoad(() => (on ? load() : Promise.resolve(null)), [on]);
  const failed = React.useEffectEvent((e: Error) => {
    off();
    toast.error(`Could not load ${what}`, { description: e.message });
  });
  React.useEffect(() => {
    if (state.status === "error") failed(state.error);
  }, [state]);
  return { data: on && state.status === "ready" ? state.data : null, loading: on && state.status === "loading" };
}

/** `settled`: the tree itself has all its genres, so there is time to look up others. */
export function useLayers(live: Live, settled: boolean) {
  const [on, setOn] = React.useState<ReadonlySet<Layer>>(new Set());
  const set = (layer: Layer, value: boolean) => {
    if (layer === "recent") return !!live.recent !== value && live.toggleRecent();
    setOn((was) => {
      const next = new Set(was);
      if (value) next.add(layer);
      else next.delete(layer);
      return next;
    });
  };
  const has = (layer: Layer) => (layer === "recent" ? !!live.recent : on.has(layer));

  const kept = useWhile(on.has("forgotten"), () => loadLibrary("forgotten"), "what you saved", () => set("forgotten", false));
  const fill = useGenreFill(settled ? kept.data : null, "forgotten");
  const ghosts = React.useMemo<Artist[]>(() => (on.has("forgotten") ? (fill.library?.artists ?? NONE).filter((a) => !a.looking).map((a) => ({ ...a, faded: true })) : NONE), [fill.library, on]);
  const none = kept.data?.artists.length === 0;
  React.useEffect(() => {
    if (none) toast("Nobody is forgotten", { description: "Everybody you saved or follow is among your most played." });
  }, [none]);

  const shows = useWhile(on.has("podcasts"), loadShows, "your podcasts", () => set("podcasts", false));
  const noShows = shows.data?.length === 0;
  React.useEffect(() => {
    if (noShows) toast("You follow no podcasts on Spotify");
  }, [noShows]);

  const shelf = useWhile(on.has("decades"), loadShelf, "your saved songs", () => set("decades", false));

  // what comes next changes with the song, and whenever something is skipped or queued
  const song = live.playing?.track?.id;
  const [ahead, setAhead] = React.useState<Track[] | null>(null);
  const wantsNext = on.has("next");
  const [bump, again] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    if (!wantsNext) return;
    let mine = true;
    // Spotify needs a moment after a change
    const timer = setTimeout(() => {
      upNext().then(
        (t) => mine && setAhead(t),
        (e: Error) => {
          if (!mine) return;
          setAhead(null);
          setOn((was) => new Set([...was].filter((l) => l !== "next")));
          toast.error("Could not load what comes next", { description: e.message });
        },
      );
    }, 400);
    return () => {
      mine = false;
      clearTimeout(timer);
    };
  }, [wantsNext, song, bump]);

  return {
    has,
    set,
    ghosts,
    shows: shows.data ?? NONE,
    shelf: shelf.data,
    ahead: wantsNext ? ahead : null,
    /** The queue changed. */
    again,
    busy: { forgotten: kept.loading || (on.has("forgotten") && (!settled || fill.waiting > 0)), podcasts: shows.loading, decades: shelf.loading, next: wantsNext && !ahead } as Partial<Record<Layer, boolean>>,
    clear: () => setOn(new Set()),
  };
}
export type Layers = ReturnType<typeof useLayers>;

export function LayersButton({ layers, onSet }: { layers: Layers; onSet: (layer: Layer, on: boolean) => void }) {
  const id = React.useId();
  const some = LAYERS.some((l) => layers.has(l.id));
  return (
    <GlassPopover>
      <GlassPopoverTrigger asChild>
        <GlassToolbarButton icon="layers" active={some}>
          Layers
        </GlassToolbarButton>
      </GlassPopoverTrigger>
      <GlassPopoverContent side="top" className="flex max-h-[70vh] w-80 flex-col gap-group overflow-y-auto">
        {LAYERS.map((l) => (
          <label key={l.id} htmlFor={`${id}-${l.id}`} className="flex cursor-pointer items-center gap-row">
            <Icon name={l.icon} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-ui">{l.label}</span>
              <span className="text-caption text-muted-foreground">{l.text}</span>
            </span>
            {layers.busy[l.id] && <Spinner />}
            <Switch id={`${id}-${l.id}`} checked={layers.has(l.id)} onCheckedChange={(v) => onSet(l.id, v)} />
          </label>
        ))}
      </GlassPopoverContent>
    </GlassPopover>
  );
}

/** The key to the decades, and the next few songs by name. Above the toolbar. */
export function Strip({ layers, tree, onFly }: { layers: Layers; tree: GenreTree | null; onFly: (id: string) => void }) {
  const at = (t: Track) => t.artists.map(([id]) => `artist:${id}`).find((id) => tree?.nodes.has(id));
  const next = layers.ahead?.slice(0, 4) ?? [];
  return (
    <>
      {layers.shelf && (
        <GlassPanel className="flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-2xl px-3 py-2">
          {DECADES.map((d) => (
            <span key={d.id} className="flex items-center gap-1.5 text-caption">
              <span aria-hidden className="size-2.5 rounded-full" style={{ background: d.color }} />
              {d.label}
            </span>
          ))}
        </GlassPanel>
      )}
      {layers.ahead && (
        <GlassPanel className="flex max-w-full items-center gap-inline rounded-2xl px-3 py-1.5">
          <span className="shrink-0 text-caption text-muted-foreground">{next.length ? "Up next" : "Nothing is up next in Spotify"}</span>
          {next.map((t, i) => (
            <m.span key={`${t.id} ${i}`} className={cn("min-w-0", i > 1 && "max-lg:hidden")} initial={{ scale: 0.7, x: 16 }} animate={{ scale: 1, x: 0 }} transition={{ ...BOUNCE, delay: i * 0.05 }}>
              <Button variant="ghost" size="xs" className="max-w-44" disabled={!at(t)} onClick={() => onFly(at(t)!)}>
                <span className="truncate">{t.name}</span>
              </Button>
            </m.span>
          ))}
        </GlassPanel>
      )}
    </>
  );
}

/** Grow the tree from one of the listener's playlists instead of from their listening. */
export function PlaylistPicker({ full, onAllow, onPick }: { full: boolean; onAllow: () => void; onPick: (p: PlaylistInfo) => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <GlassPopover open={open} onOpenChange={(o) => (o && !full ? onAllow() : setOpen(o))}>
      <GlassPopoverTrigger asChild>
        <Button variant="secondary" size="sm">
          <Icon name="list-bullet" size="sm" />
          Playlists
        </Button>
      </GlassPopoverTrigger>
      <GlassPopoverContent side="bottom" className="flex max-h-[60vh] w-72 flex-col overflow-y-auto">
        <Playlists
          onPick={(p) => {
            setOpen(false);
            onPick(p);
          }}
        />
      </GlassPopoverContent>
    </GlassPopover>
  );
}

function Playlists({ onPick }: { onPick: (p: PlaylistInfo) => void }) {
  const { state, reload } = useLoad(loadPlaylists, []);
  return (
    <DataBoundary
      state={state}
      onRetry={reload}
      noun="your playlists"
      empty={
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No playlists of your own</EmptyTitle>
            <EmptyDescription>Spotify only lets apps read playlists you made or work on with others.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      }
    >
      {(all) => (
        <>
          {all.map((p) => (
            <Button key={p.id} variant="ghost" className="h-auto shrink-0 justify-start py-1.5" onClick={() => onPick(p)}>
              {p.image ? <img src={p.image} alt="" loading="lazy" className="size-9 rounded-sm object-contain" /> : <span className="grid size-9 place-items-center"><Icon name="music" /></span>}
              <span className="flex min-w-0 flex-col items-start">
                <span className="max-w-full truncate text-ui">{p.name}</span>
                {p.songs !== null && <span className="text-caption text-muted-foreground">{p.songs} {p.songs === 1 ? "song" : "songs"}</span>}
              </span>
            </Button>
          ))}
        </>
      )}
    </DataBoundary>
  );
}

export const playlistSource = (p: PlaylistInfo): Source => `playlist:${p.id}`;
