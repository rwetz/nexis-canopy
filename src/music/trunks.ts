// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * What runs through a branch: each genre moves the way it sounds. A flow
 * draws in branch space: `t` goes 0 to 1 from the parent outward, `o` is how
 * far to the side, 1 being the edge.
 */

import type { Pt } from "./paint";

const TAU = Math.PI * 2;
const rand = (n: number) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};

export type Pen = {
  /** The branch's length in the tree's units over its width: how many times a pattern fits. */
  fits: number;
  time: number;
  /** 0.4 in silence, up to 1 with the music. */
  loud: number;
  /** Join up `shape(t)` along the branch. `weight` is a part of its width. */
  line: (shape: (t: number) => number, weight: number, steps?: number) => void;
  /** One mark at `t`: a dot, or a turned square. */
  mark: (t: number, o: number, size: number, square?: boolean) => void;
};
type Flow = (pen: Pen) => void;

const saw = (x: number) => 2 * (x - Math.floor(x)) - 1;
const triangle = (x: number) => 2 * Math.abs(saw(x)) - 1;
/** 0 to 1, over and over. */
const loop = (x: number) => ((x % 1) + 1) % 1;

/** Marks set `gap` apart that travel outward. */
const march = (p: Pen, many: number, pace: number, put: (t: number, i: number) => void) => {
  const n = Math.max(2, Math.round(many));
  const run = p.time * pace;
  for (let i = 0; i < n; i++) put(loop((i + run) / n), i - Math.floor((i + run) / n) * n);
};

const FLOWS: Record<string, Flow> = {
  // three slow waves that never quite line up
  jazz: (p) => {
    p.line((t) => 0.75 * p.loud * Math.sin(t * p.fits * 0.55 - p.time * 0.9), 0.2);
    p.line((t) => 0.6 * p.loud * Math.sin(t * p.fits * 0.95 - p.time * 1.5 + 2), 0.13);
    p.line((t) => 0.45 * p.loud * Math.sin(t * p.fits * 1.6 + p.time * 0.7 + 4), 0.09);
  },
  // jagged, and it only moves on the beat
  "hip-hop": (p) => {
    const beat = p.time * 1.9;
    const step = Math.floor(beat) + Math.min(1, loop(beat) * 5);
    const teeth = Math.max(4, Math.round(p.fits * 0.5));
    p.line((t) => {
      const x = t * teeth - step;
      const tall = 0.35 + 0.65 * rand(Math.floor(x) + 400);
      return p.loud * tall * triangle(x);
    }, 0.22, teeth * 8);
  },
  // a driven guitar: a wave pushed until its top goes flat
  rock: (p) => p.line((t) => 0.7 * p.loud * Math.max(-1, Math.min(1, 2.4 * Math.sin(t * p.fits * 1.1 - p.time * 4.2) + 0.7 * Math.sin(t * p.fits * 3.1 - p.time * 7))), 0.2),
  // double kick: tight spikes, in bursts
  metal: (p) => {
    const teeth = Math.max(8, Math.round(p.fits * 1.3));
    p.line((t) => p.loud * saw(t * teeth - p.time * 7) * (Math.sin(t * p.fits * 0.35 - p.time * 3) > -0.2 ? 1 : 0.12), 0.13, teeth * 6);
  },
  // a note bent up, let go, and answered
  blues: (p) => {
    p.line((t) => {
      const x = loop(t * p.fits * 0.09 - p.time * 0.22);
      return p.loud * (x < 0.5 ? Math.sin(x * TAU) ** 3 : -0.6 * Math.sin((x - 0.5) * TAU) ** 2 * Math.cos(x * TAU * 5));
    }, 0.24);
  },
  // a heartbeat in a warm ribbon
  soul: (p) => {
    const beat = loop(p.time * 0.95);
    const thump = Math.exp(-beat * 9) + 0.6 * Math.exp(-Math.abs(beat - 0.28) * 12);
    for (const side of [-1, 1]) p.line((t) => side * (0.2 + 0.5 * p.loud * (0.5 + 0.5 * Math.sin(t * p.fits * 0.6 - p.time * 1.3)) + 0.2 * thump), 0.15);
  },
  // the off-beat: two chops, a rest
  reggae: (p) => march(p, p.fits * 0.42, 0.7, (t, i) => loop(i / 4) >= 0.5 && p.mark(t, 0.25 * (loop(i / 2) ? 1 : -1), 0.55 * p.loud + 0.1)),
  // the son clave, three and two
  latin: (p) => march(p, Math.round((p.fits * 0.9) / 16 + 1) * 16, 4, (t, i) => [0, 3, 6, 10, 12].includes(loop(i / 16) * 16) && p.mark(t, 0.4 * Math.sin(i), 0.45 * p.loud + 0.12, true)),
  // a square wave with a pulse running through it
  electronic: (p) => {
    const steps = Math.max(4, Math.round(p.fits * 0.45));
    p.line((t) => 0.7 * p.loud * (loop(t * steps - p.time * 1.4) < 0.5 ? 1 : -1), 0.16, steps * 24);
    p.mark(loop(p.time * 0.5), 0, 0.5, true);
  },
  // bubbles
  pop: (p) => march(p, p.fits * 0.35, 0.6, (t, i) => p.mark(t, 0.6 * Math.sin(p.time * 2 + i * 2.4), (0.25 + 0.3 * rand(i)) * (0.7 + 0.5 * p.loud))),
  // four strings, each at its own pitch
  classical: (p) => {
    for (let s = 0; s < 4; s++) p.line((t) => -0.66 + s * 0.44 + 0.2 * p.loud * Math.sin(t * Math.PI * (3 + s * 2)) * Math.sin(p.time * (2.2 + s * 0.9)), 0.07);
  },
  // one string, plucked, dying away, plucked again
  folk: (p) => {
    const since = loop(p.time * 0.4) / 0.4;
    p.line((t) => 1.1 * p.loud * Math.exp(-since * 1.3) * Math.sin(t * Math.PI * 4) * Math.cos(since * 16), 0.18);
    p.line((t) => 0.6 * p.loud * Math.exp(-since * 0.8) * Math.sin(t * Math.PI * 7) * Math.cos(since * 24 + 1), 0.09);
  },
  // a wheel turning: loops, like a lasso
  country: (p) => {
    p.line((t) => 0.65 * p.loud * Math.sin(t * p.fits * 0.7 - p.time * 2), 0.14);
    march(p, p.fits * 0.16, 0.45, (t) => p.mark(t, 0.65 * p.loud * Math.sin(t * p.fits * 0.7 - p.time * 2), 0.42));
  },
  // two strands braided
  world: (p) => {
    for (const side of [0, Math.PI]) p.line((t) => 0.65 * p.loud * Math.sin(t * p.fits * 0.5 - p.time * 1.1 + side), 0.15);
    march(p, p.fits * 0.2, 0.3, (t) => p.mark(t, 0, 0.2, true));
  },
  // nobody knows, a different nothing every moment
  experimental: (p) => {
    const now = Math.floor(p.time * 7);
    const parts = Math.max(8, Math.round(p.fits));
    p.line((t) => p.loud * (rand(Math.floor(t * parts) + now * 57) * 2 - 1) * (rand(now + Math.floor(t * 5)) > 0.45 ? 1 : 0.08), 0.12, parts * 3);
  },
  // the holes along a strip of film
  stage: (p) => march(p, p.fits * 0.5, 1.1, (t) => [-0.62, 0.62].forEach((o) => p.mark(t, o, 0.2, true))),
  // lost: a few dots wandering
  other: (p) => march(p, p.fits * 0.16, 0.25, (t, i) => p.mark(t, 0.5 * Math.sin(p.time + i * 1.7), 0.3)),
};

/**
 * Run a genre's pattern through a branch, in the current fill and stroke
 * colour. `at(t)` is the middle of the branch and the way to its side, already
 * as long as half its width. `thin` is the least that still shows.
 */
export function flow(ctx: CanvasRenderingContext2D, family: string, length: number, width: number, thin: number, time: number, loud: number, at: (t: number) => { p: Pt; side: Pt }) {
  const play = FLOWS[family] ?? FLOWS.other;
  const half = Math.max(width / 2, thin * 2.2); // a thin branch hums like a string, wider than itself
  // both ends are held still
  const held = (t: number) => Math.min(1, Math.sin(Math.PI * t) * 3);
  const fits = Math.min(90, Math.max(8, length / Math.max(9, half * 0.9)));
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const place = (t: number, o: number) => {
    const { p, side } = at(t);
    const s = (o * half * 0.86) / (Math.hypot(side.x, side.y) || 1);
    return { x: p.x + side.x * s, y: p.y + side.y * s };
  };
  play({
    fits,
    time,
    loud,
    line: (shape, weight, steps = Math.round(fits * 4)) => {
      ctx.beginPath();
      const n = Math.min(320, Math.max(24, steps));
      for (let i = 0; i <= n; i++) {
        const q = place(i / n, shape(i / n) * held(i / n));
        ctx.lineTo(q.x, q.y);
      }
      ctx.lineWidth = Math.max(weight * half * 1.6, thin);
      ctx.stroke();
    },
    mark: (t, o, size, square) => {
      const q = place(t, o);
      const r = Math.max(size * half, thin) * Math.sin(Math.PI * t) ** 0.4;
      ctx.beginPath();
      if (square) {
        const { side } = at(t);
        const a = Math.atan2(side.y, side.x);
        for (let i = 0; i < 4; i++) ctx.lineTo(q.x + Math.cos(a + (i * TAU) / 4) * r * 1.2, q.y + Math.sin(a + (i * TAU) / 4) * r * 1.2);
        ctx.closePath();
      } else ctx.arc(q.x, q.y, r, 0, TAU);
      ctx.fill();
    },
  });
}
