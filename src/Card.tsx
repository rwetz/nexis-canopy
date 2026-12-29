// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * The playing card: you, the song, and a line that moves with the sound of
 * the computer. It lives in one of the four corners; drag or throw it to
 * another and the rest of the window makes room.
 */

import * as React from "react";
import { animate, AnimatePresence, m, useDragControls, useMotionValue, useSpring, useTransform, useVelocity } from "motion/react";
import { Button, cn, GlassPanel, Icon, type IconName, Skeleton, Slider, useReducedMotion } from "@nexis/design";
import { openPage, type Profile } from "./backend";
import { BOUNCE, SOFT } from "./bounce";
import { CARD, type Corner, CORNERS, type Dock } from "./dock";
import type { Sound } from "./music/sound";
import type { GenreTree } from "./music/types";
import { useKept } from "./keep";
import { type Clock, heardTo, type Live } from "./Spotify";

const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

type Face = { title: string; by?: string; album?: string; state: string; action?: { label: string; run: () => void }; url?: string; image?: string | null; key: string; tone: "live" | "still" };

/** Every state of the card, as what it says. `null` while the first answer is on its way. */
function faceOf(live: Live, sign: () => void): Face | null {
  const still = { tone: "still" as const };
  switch (live.status) {
    case "off":
      return { ...still, key: "off", state: "Not connected", title: "Your music, live", by: "Connect Spotify to see what is playing.", action: { label: "Connect", run: sign } };
    case "expired":
      return { ...still, key: "expired", state: "Signed out", title: "Spotify ended the sign-in", by: "It does this every six months.", action: { label: "Sign in", run: sign } };
    case "ask":
      return { ...still, key: "ask", state: "Needs your OK", title: "See the song here", by: "Sign in once more to let Canopy read what is playing.", action: { label: "Allow", run: sign } };
    case "loading":
      return null;
    case "error":
      return { ...still, key: "error", state: "No answer", title: "Can't see your music", by: live.error ?? undefined, action: { label: "Try again", run: live.retry } };
    case "idle":
      return { ...still, key: "idle", state: "Spotify is quiet", title: "Nothing playing", by: "Press play in Spotify, on any device." };
    case "playing": {
      const p = live.playing!;
      const state = p.on ? "Playing on Spotify" : "Paused on Spotify";
      const tone = p.on ? ("live" as const) : ("still" as const);
      if (p.track) return { tone, state, key: p.track.id, title: p.track.name, by: p.track.artists.map(([, n]) => n).join(", "), album: p.track.album, url: p.track.url, image: p.track.image };
      if (p.kind === "local") return { tone, state, key: `local ${p.title}`, title: p.title ?? "A file of your own", by: p.by ?? undefined, album: "From your own files" };
      if (p.kind === "ad") return { tone, state, key: "ad", title: "An advert", by: "Your music is next." };
      return { tone, state, key: "episode", title: "A podcast", by: "Episodes have no genre to grow on." };
    }
  }
}

export function PlayingCard({
  live,
  profile,
  sound,
  tree,
  dock,
  small,
  lifted,
  full,
  onDock,
  onFly,
  onSignIn,
}: {
  live: Live;
  profile: Profile | null;
  sound: Sound;
  tree: GenreTree | null;
  dock: Dock;
  /** Shown small: chosen, or because the window has no room. */
  small: boolean;
  /** Above the toolbar, when a bottom corner has no room beside it. */
  lifted: boolean;
  /** May control what plays and save songs. */
  full: boolean;
  onDock: (d: Partial<Dock>) => void;
  onFly: (id: string) => void;
  onSignIn: () => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const grip = useDragControls();
  const box = React.useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const tilt = useSpring(useTransform(useVelocity(x), [-1800, 0, 1800], [-7, 0, 7]), { stiffness: 320, damping: 14 });
  const [near, setNear] = React.useState<Corner | null>(null);
  const thrown = React.useRef({ x: 0, y: 0 });
  const dragged = React.useRef(false);
  const corner = dock.corner;
  const [vertical, side] = corner.split("-") as ["top" | "bottom", "left" | "right"];
  const size = small ? CARD.small : CARD;
  const below = lifted && vertical === "bottom" ? 4.75 : 1;

  // The card hangs on its corner and x, y are how far it is from there. A new corner keeps it where it is on screen and lets the spring bring it home.
  const base = React.useCallback((c: Corner, up: number) => {
    const el = box.current!;
    const room = el.offsetParent as HTMLElement;
    const unit = rem();
    return {
      x: c.endsWith("left") ? unit : room.clientWidth - el.offsetWidth - unit,
      y: c.startsWith("top") ? unit : room.clientHeight - el.offsetHeight - up * unit,
    };
  }, []);
  const was = React.useRef({ corner, below });
  React.useLayoutEffect(() => {
    const before = was.current;
    was.current = { corner, below };
    if (before.corner === corner && before.below === below) return;
    const from = base(before.corner, before.below);
    const to = base(corner, below);
    x.jump(from.x + x.get() - to.x);
    y.jump(from.y + y.get() - to.y);
    const go = (v: typeof x, velocity: number) => (reduced ? v.jump(0) : animate(v, 0, { ...SOFT, velocity }));
    go(x, thrown.current.x);
    go(y, thrown.current.y);
    thrown.current = { x: 0, y: 0 };
  }, [corner, below, base, x, y, reduced]);

  /** The corner nearest to the middle of the card, `ahead` pixels further on. */
  const nearest = (ahead = { x: 0, y: 0 }): Corner => {
    const el = box.current!;
    const r = el.getBoundingClientRect();
    const room = el.offsetParent!.getBoundingClientRect();
    const down = r.top + r.height / 2 + ahead.y > room.top + room.height / 2;
    const right = r.left + r.width / 2 + ahead.x > room.left + room.width / 2;
    return `${down ? "bottom" : "top"}-${right ? "right" : "left"}`;
  };

  const face = faceOf(live, onSignIn);
  const lit = face?.tone === "live";
  const track = live.playing?.track;
  const song = track ? `spotify:track:${track.id}` : "";
  const { kept, toggle } = useKept(song ? [song] : [], full);
  const on = !!live.playing?.on;
  const controls = full && (live.status === "playing" || live.status === "idle");
  const at = track?.artists.map(([id]) => `artist:${id}`).find((id) => tree?.nodes.has(id));
  const color = (lit && at && tree!.nodes.get(at)!.family?.color) || (lit ? "var(--foreground)" : "color-mix(in oklab, var(--muted-foreground) 55%, transparent)");

  return (
    <>
      <AnimatePresence>
        {near &&
          CORNERS.map(({ id }) => (
            <m.div
              key={id}
              aria-hidden
              className={cn("pointer-events-none absolute rounded-3xl border-2 border-dashed", id === near ? "border-foreground/70 bg-foreground/8" : "border-foreground/20")}
              style={{ [id.endsWith("left") ? "left" : "right"]: "1rem", [id.startsWith("top") ? "top" : "bottom"]: id.startsWith("top") ? "1rem" : `${lifted ? 4.75 : 1}rem`, width: `${size.width}rem`, height: `${size.height}rem` }}
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: id === near ? 1 : 0.9, opacity: 1 }}
              exit={{ scale: 0.8, opacity: 0 }}
              transition={BOUNCE}
            />
          ))}
      </AnimatePresence>
      <m.div
        ref={box}
        role="group"
        aria-label="What is playing"
        className="absolute z-10 cursor-grab touch-none active:cursor-grabbing"
        style={{ x, y, rotate: tilt, [side]: "1rem", [vertical]: `${vertical === "top" ? 1 : below}rem` }}
        initial={{ scale: 0.6, width: `${size.width}rem`, height: `${size.height}rem` }}
        animate={{ scale: 1, width: `${size.width}rem`, height: `${size.height}rem` }}
        exit={{ scale: 0.6, opacity: 0, transition: { duration: 0.15 } }}
        transition={SOFT}
        whileDrag={{ scale: 1.05 }}
        drag
        dragListener={false}
        dragControls={grip}
        // the song's own slider must not take the card along
        onPointerDown={(e: React.PointerEvent) => !(e.target as Element).closest("[data-still]") && grip.start(e)}
        dragMomentum={false}
        onDragStart={() => {
          dragged.current = true;
          setNear(corner);
        }}
        onDrag={() => setNear(nearest())}
        onDragEnd={(_, info) => {
          const to = nearest({ x: info.velocity.x * 0.18, y: info.velocity.y * 0.18 });
          setNear(null);
          setTimeout(() => (dragged.current = false));
          if (to !== corner) {
            thrown.current = info.velocity;
            onDock({ corner: to });
          } else if (reduced) {
            x.jump(0);
            y.jump(0);
          } else {
            animate(x, 0, { ...SOFT, velocity: info.velocity.x });
            animate(y, 0, { ...SOFT, velocity: info.velocity.y });
          }
        }}
        // the end of a drag is not a click on whatever is under it
        onClickCapture={(e: React.MouseEvent) => {
          if (!dragged.current) return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <GlassPanel bend={false} className={cn("flex size-full overflow-hidden rounded-3xl select-none", small ? "items-center gap-row p-2" : "flex-col gap-2 p-4")}>
          <div className={cn("flex items-center gap-row", small && "shrink-0")}>
            <Face profile={profile} sound={sound} moving={lit && !reduced} className={small ? "size-12" : "size-14"} />
            {!small && (
              <>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-semibold">{profile?.name ?? "You"}</span>
                  <span role="status" className="truncate text-caption text-muted-foreground">
                    {face?.state ?? "Asking Spotify"}
                  </span>
                </div>
                <AnimatePresence mode="popLayout" initial={false}>
                  {face?.image && (
                    // whole and unmarked, and a click leads back to Spotify: its rules for album art
                    <m.button
                      key={face.image}
                      type="button"
                      aria-label={`Open ${face.title} in Spotify`}
                      className="shrink-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      initial={{ scale: 0.4, rotate: -14 }}
                      animate={{ scale: 1, rotate: 0 }}
                      exit={{ scale: 0.4, opacity: 0, transition: { duration: 0.12 } }}
                      transition={BOUNCE}
                      onClick={() => face.url && void openPage(face.url)}
                    >
                      <img src={face.image} alt="" draggable={false} className="size-14 rounded-sm object-contain" />
                    </m.button>
                  )}
                </AnimatePresence>
              </>
            )}
          </div>
          <div className={cn("relative min-w-0", small ? "flex flex-1 flex-col" : "min-h-20")}>
            <AnimatePresence mode="popLayout" initial={false}>
              <m.div
                key={face?.key ?? "loading"}
                className="flex w-full flex-col items-start"
                initial={{ y: 22, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -14, opacity: 0, transition: { duration: 0.12 } }}
                transition={BOUNCE}
              >
                {!face ? (
                  <div className="flex w-full flex-col gap-2 py-1">
                    <Skeleton className="h-5 w-4/5" />
                    {!small && <Skeleton className="h-3.5 w-1/2" />}
                    {!small && <Skeleton className="h-3.5 w-2/3" />}
                  </div>
                ) : small ? (
                  <span className="max-w-full truncate text-ui font-semibold">{face.title}</span>
                ) : (
                  <>
                    <span className="line-clamp-2 text-body leading-tight font-semibold">{face.title}</span>
                    {at ? (
                      <button type="button" className="max-w-full truncate rounded-sm text-ui outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Fly to ${face.by}`} onClick={() => onFly(at)}>
                        {face.by}
                      </button>
                    ) : (
                      face.by && <span className={cn("text-ui", !track && face.key !== `local ${live.playing?.title}` ? "line-clamp-2 text-muted-foreground" : "max-w-full truncate")}>{face.by}</span>
                    )}
                    {face.album && <span className="max-w-full truncate text-ui text-muted-foreground">{face.album}</span>}
                  </>
                )}
              </m.div>
            </AnimatePresence>
            {small && <Wave sound={sound} color={color} mode={lit ? "live" : "still"} className="h-6 w-full" />}
          </div>
          {!small && (
            <>
              <Wave sound={sound} color={color} mode={lit ? "live" : "still"} className="min-h-0 w-full flex-1" />
              {live.status === "playing" && live.playing!.length !== null && <Seek key={face!.key} clock={live.clock} onSeek={full ? (at) => void live.act("seek", at) : undefined} />}
              <div className="flex items-center justify-between">
                {controls ? (
                  <div role="group" aria-label="Player" className="flex items-center gap-0.5">
                    <Tiny icon="skip-back" label="Previous song" onClick={() => void live.act("previous")} />
                    <Play on={on} onClick={() => void live.act(on ? "pause" : "play")} />
                    <Tiny icon="skip-forward" label="Next song" onClick={() => void live.act("next")} />
                    {track && <Tiny icon="heart" active={!!kept[song]} label={kept[song] ? "Remove from your songs" : "Save to your songs"} onClick={() => toggle(song, track.name)} />}
                  </div>
                ) : live.status === "playing" ? (
                  <Button size="xs" variant="ghost" onClick={onSignIn}>
                    Allow controls
                  </Button>
                ) : face?.action ? (
                  <Button size="sm" variant={live.status === "off" ? "brand" : "secondary"} onClick={face.action.run}>
                    {face.action.label}
                  </Button>
                ) : (
                  <span />
                )}
                <Tiny icon="collapse" label="Make the card small" onClick={() => onDock({ compact: true })} />
              </div>
            </>
          )}
          {small && controls && <Play on={on} onClick={() => void live.act(on ? "pause" : "play")} />}
          {small && <Tiny icon="expand" label="Make the card big" onClick={() => onDock({ compact: false })} />}
        </GlassPanel>
      </m.div>
    </>
  );
}

const Tiny = ({ icon, label, active, onClick }: { icon: IconName; label: string; active?: boolean; onClick: () => void }) => (
  <Button variant="ghost" size="icon-sm" aria-label={label} aria-pressed={active} onClick={onClick}>
    <Icon name={icon} active={active} />
  </Button>
);

/** The one button of the player that swaps its picture, with a pop. */
const Play = ({ on, onClick }: { on: boolean; onClick: () => void }) => (
  <Button variant="secondary" size="icon-sm" className="rounded-full" aria-label={on ? "Pause" : "Play"} onClick={onClick}>
    <m.span key={String(on)} className="grid place-items-center" initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={BOUNCE}>
      <Icon name={on ? "pause" : "play"} active />
    </m.span>
  </Button>
);

const minutes = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** How far the song is, and a slider to go elsewhere in it. */
function Seek({ clock, onSeek }: { clock: React.RefObject<Clock | null>; onSeek?: (at: number) => void }) {
  const [now, setNow] = React.useState(() => ({ at: clock.current ? heardTo(clock.current) : 0, length: clock.current?.length ?? 1 }));
  const [held, setHeld] = React.useState<number | null>(null);
  React.useEffect(() => {
    const timer = setInterval(() => clock.current && setNow({ at: heardTo(clock.current), length: clock.current.length }), 500);
    return () => clearInterval(timer);
  }, [clock]);
  const at = held ?? now.at;
  return (
    <div data-still className="flex cursor-default items-center gap-2 text-caption tabular-nums text-muted-foreground">
      <span className="w-8">{minutes(at)}</span>
      <Slider
        thumbLabel="Position in the song"
        valueText={minutes}
        value={[at]}
        max={now.length}
        step={1000}
        disabled={!onSeek}
        onValueChange={([v]) => setHeld(v)}
        onValueCommit={([v]) => {
          onSeek?.(v);
          setNow({ ...now, at: v });
          setHeld(null);
        }}
      />
      <span className="w-8 text-right">{minutes(now.length)}</span>
    </div>
  );
}

/** The listener's own picture. It nods with the bass. */
function Face({ profile, sound, moving, className }: { profile: Profile | null; sound: Sound; moving: boolean; className: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [broken, setBroken] = React.useState<string | null>(null);
  const image = profile?.image && profile.image !== broken ? profile.image : null;
  React.useEffect(() => {
    const el = ref.current!;
    if (!moving) return;
    let raf = requestAnimationFrame(function nod(time) {
      el.style.scale = String(1 + (sound.at(time)[0] + sound.at(time)[1]) * 0.05);
      raf = requestAnimationFrame(nod);
    });
    return () => {
      cancelAnimationFrame(raf);
      el.style.scale = "";
    };
  }, [sound, moving]);
  return (
    <div ref={ref} className={cn("grid shrink-0 place-items-center overflow-hidden rounded-full bg-foreground/10", className)}>
      {image ? (
        <img src={image} alt="" draggable={false} className="size-full object-cover" onError={() => setBroken(image)} />
      ) : profile?.name ? (
        <span className="text-lg font-semibold">{profile.name.trim()[0]?.toUpperCase()}</span>
      ) : (
        <Icon name="user" />
      )}
    </div>
  );
}

const HEIGHT = [0.52, 0.44, 0.36, 0.28, 0.22, 0.17, 0.13, 0.1];
const CURL = [4, 7, 10.5, 15, 21, 28, 36, 46];
const PACE = [2.1, -2.7, 3.3, -4.1, 5, -6, 7.5, -9];

/**
 * A line held at both ends. Each band of the sound bends it at its own pitch,
 * so bass rolls through it and cymbals ripple on top. With nothing to hear it
 * is all but straight, breathing.
 */
function Wave({ sound, color, mode, className }: { sound: Sound; color: string; mode: "live" | "still"; className?: string }) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion() ?? false;
  const idle = React.useRef(0.04);
  React.useEffect(() => {
    const el = ref.current!;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    let size = { w: 0, h: 0 };
    let raf = 0;
    const draw = (time: number) => {
      const { w, h } = size;
      const dpr = window.devicePixelRatio || 1;
      const bands = reduced ? [] : sound.at(time);
      const heard = bands.some((b) => b > 0.02);
      const gain = mode === "live" ? 3 : 0.18; // whatever else the computer plays barely stirs a resting line
      // playing without a sound to follow (another device, or not listening): a calm swell
      idle.current += ((mode === "live" && !heard ? 0.2 : 0.05) - idle.current) * 0.04;
      const t = reduced ? 0 : time / 1000;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = getComputedStyle(el).color; // read every frame: it eases from one genre's colour to the next
      ctx.lineCap = ctx.lineJoin = "round";
      for (let s = 2; s >= 0; s--) {
        ctx.beginPath();
        for (let px = 2; px <= w - 2; px += 3) {
          const u = px / w;
          let v = idle.current * Math.sin(u * 7 + t * 1.1 + s * 0.8);
          for (let i = 0; i < bands.length; i++) v += gain * bands[i] * HEIGHT[i] * Math.sin(u * CURL[i] + t * PACE[i] + s * 0.55 + i);
          const held = Math.sin(Math.PI * u) ** 0.7;
          ctx.lineTo(px, h / 2 + Math.tanh(v * [1, 0.72, 0.45][s] * 1.25) * held * (h / 2 - 3));
        }
        ctx.globalAlpha = [1, 0.45, 0.22][s];
        ctx.lineWidth = s ? 1.75 : 3;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };
    const loop = (time: number) => {
      draw(time);
      raf = requestAnimationFrame(loop);
    };
    const fit = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      size = { w: el.clientWidth, h: el.clientHeight };
      el.width = Math.round(size.w * dpr);
      el.height = Math.round(size.h * dpr);
      draw(performance.now());
    });
    fit.observe(el);
    if (!reduced) raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      fit.disconnect();
    };
  }, [sound, mode, reduced, color]);
  // the box is sized by its parent: a canvas's own size must not push it
  return (
    <div className={cn("relative", className)}>
      <canvas ref={ref} aria-hidden className="absolute inset-0 size-full transition-colors duration-700" style={{ color }} />
    </div>
  );
}
