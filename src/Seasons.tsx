// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** The growth film: the tree of a year, then of six months, then of now. */

import * as React from "react";
import { AnimatePresence, m } from "motion/react";
import { Button, cn, GlassPanel, Spinner, toast, useReducedMotion } from "@nexis/design";
import { loadLibrary, moreGenres } from "./backend";
import { BOUNCE } from "./bounce";
import { type Frame, growthFilm } from "./music/seasons";
import type { Artist, TimeRange } from "./music/types";

const SEASONS: { range: TimeRange; label: string }[] = [
  { range: "long_term", label: "The past year" },
  { range: "medium_term", label: "6 months" },
  { range: "short_term", label: "4 weeks" },
];
/** The film starts after this many milliseconds, whatever genres are still missing by then. */
const PATIENCE = 20_000;

async function gather(wanted: () => boolean): Promise<Artist[][]> {
  const end = Date.now() + PATIENCE;
  const out: Artist[][] = [];
  for (const { range } of SEASONS) {
    const library = await loadLibrary(range);
    const found: Record<string, string[]> = {};
    let waiting = library.waiting;
    while (waiting > 0 && Date.now() < end && wanted()) {
      try {
        const step = await moreGenres(range);
        Object.assign(found, step.genres);
        waiting = step.waiting;
      } catch {
        await new Promise((r) => setTimeout(r, 2000)); // busy: ask again while there is time
      }
    }
    out.push(library.artists.map((a) => ({ ...a, genres: found[a.id]?.length ? found[a.id] : a.genres, looking: !!a.looking && waiting > 0 })));
  }
  return out;
}

export type Film = { loading: boolean; frame: Frame | null; ended: boolean; start: () => void; stop: () => void };

export function useFilm(): Film {
  const reduced = useReducedMotion() ?? false;
  const [film, setFilm] = React.useState<{ frames: Frame[]; at: number } | "loading" | null>(null);
  const take = React.useRef(0);
  const start = () => {
    const mine = ++take.current;
    setFilm("loading");
    gather(() => take.current === mine).then(
      (seasons) => {
        if (take.current !== mine) return;
        let frames = growthFilm(seasons);
        // without motion: one still picture per season
        if (reduced) frames = frames.filter((f, i) => frames[i + 1]?.season !== f.season).map((f) => ({ ...f, hold: 4500 }));
        if (!frames.length) toast("There is no listening to show yet");
        setFilm(frames.length ? { frames, at: 0 } : null);
      },
      (e: Error) => {
        if (take.current !== mine) return;
        setFilm(null);
        toast.error("Could not load your seasons", { description: e.message });
      },
    );
  };
  const stop = () => {
    take.current++;
    setFilm(null);
  };
  const playing = film && film !== "loading" ? film : null;
  const ended = !!playing && playing.at === playing.frames.length - 1;
  React.useEffect(() => {
    if (!playing || ended) return;
    const timer = setTimeout(() => setFilm({ ...playing, at: playing.at + 1 }), playing.frames[playing.at].hold);
    return () => clearTimeout(timer);
  }, [playing, ended]);
  const on = film !== null;
  React.useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      take.current++;
      setFilm(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);
  return { loading: film === "loading", frame: playing ? playing.frames[playing.at] : null, ended, start, stop };
}

/** Takes the toolbar's place while the film runs. */
export function FilmBar({ film }: { film: Film }) {
  const { frame } = film;
  const names = frame ? frame.artists.filter((a) => frame.fresh.includes(a.id)).map((a) => a.name) : [];
  const more = names.length > 3 ? ` and ${names.length - 3} more` : "";
  const text = film.loading ? "Gathering your seasons" : names.length ? `New: ${names.slice(0, 3).join(", ")}${more}` : frame?.season === 0 ? "Where the year began" : film.ended ? "And this is you now" : "Letting go of what you left behind";
  return (
    <GlassPanel className="flex w-96 max-w-full flex-col gap-row rounded-3xl p-3.5">
      <ol aria-label="Seasons" className="flex gap-inline">
        {SEASONS.map((s, i) => {
          const now = frame?.season === i;
          return (
            <li key={s.range} aria-current={now || undefined} className="flex flex-1 flex-col gap-1.5">
              <span className="h-1.5 overflow-hidden rounded-full bg-foreground/12">
                <m.span className="block h-full origin-left rounded-full bg-foreground" initial={false} animate={{ scaleX: frame && frame.season >= i ? 1 : 0 }} transition={BOUNCE} />
              </span>
              <span className={cn("text-caption", now ? "font-semibold" : "text-muted-foreground")}>{s.label}</span>
            </li>
          );
        })}
      </ol>
      <div className="flex items-center gap-row">
        {film.loading && <Spinner />}
        <div role="status" className="relative min-w-0 flex-1 text-ui">
          <AnimatePresence mode="popLayout" initial={false}>
            <m.p key={text} className="truncate" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0, transition: { duration: 0.1 } }} transition={BOUNCE}>
              {text}
            </m.p>
          </AnimatePresence>
        </div>
        {film.ended && (
          <Button size="sm" variant="secondary" onClick={film.start}>
            Play again
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={film.stop}>
          {film.ended ? "Done" : "Stop"}
        </Button>
      </div>
    </GlassPanel>
  );
}
