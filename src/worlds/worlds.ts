// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * The worlds a tree can grow in. Flat like the tree: two to four tones close
 * to the ground, so the genres stay the brightest thing on screen. Everything
 * here belongs to the tree's own space, so it moves as you pan and zoom.
 */

import type { StageFrame } from "@nexis/design";
import list from "../data/worlds.json";
import { paintSky } from "../music/sky";

type Scheme = { ground: string; text: string; inks: string[] };
export type WorldId = "space" | "rings" | "vinyl" | "tide" | "contours" | "mosaic" | "rays";
/** `null` takes the app theme's own ground and text. */
export type World = { id: WorldId; label: string; dark: Scheme | null; light: Scheme | null };
export const WORLDS = list as World[];
export const worldById = (id: string) => WORLDS.find((w) => w.id === id) ?? WORLDS[0];

export type Ground = { world: WorldId; ground: string; inks: string[]; far: string; stars: string[] };
type Painter = (ctx: CanvasRenderingContext2D, frame: StageFrame, t: number, inks: string[]) => void;

const TAU = Math.PI * 2;
const rand = (a: number, b: number, k = 0) => {
  const v = Math.sin(a * 127.1 + b * 311.7 + k * 74.7) * 43758.5453;
  return v - Math.floor(v);
};
/** What part of the tree's space is on screen, and how far its corners are from the middle. */
function view({ camera: { x, y, k }, width, height }: StageFrame) {
  const w = width / 2 / k;
  const h = height / 2 / k;
  const nearest = Math.hypot(Math.max(0, Math.abs(x) - w), Math.max(0, Math.abs(y) - h));
  return { left: x - w, right: x + w, top: y - h, bottom: y + h, near: nearest, far: Math.hypot(Math.abs(x) + w, Math.abs(y) + h) };
}
/** A step that doubles as you zoom out, so there is never too much to draw. */
const coarse = (step: number, k: number, px: number) => step * 2 ** Math.max(0, Math.ceil(Math.log2(px / (step * k))));

/** A cut trunk with you at the heart. The rings breathe, each a little late. */
const rings: Painter = (ctx, frame, t, inks) => {
  const v = view(frame);
  const step = coarse(74, frame.camera.k, 26);
  const wobble = (a: number, i: number) => 0.055 * Math.sin(a * 3 + i * 0.35) + 0.035 * Math.sin(a * 5 - i * 0.6 + 1) + 0.02 * Math.sin(a * 11 + i * 1.7);
  for (let i = Math.ceil(v.far / step / 0.88); i > 0 && i * step * 1.12 > v.near; i--) {
    const width = (0.55 + 0.45 * rand(i, 3)) * step;
    const r = i * step - width / 2 + Math.sin(t * 0.5 - i * 0.55) * step * 0.09;
    ctx.beginPath();
    const n = Math.min(180, 48 + i * 6);
    for (let j = 0; j <= n; j++) {
      const a = (j / n) * TAU;
      const d = r * (1 + wobble(a, i));
      ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    ctx.strokeStyle = inks[Math.floor(rand(i, 9) * inks.length)];
    ctx.lineWidth = width * 0.5;
    ctx.stroke();
  }
};

/** A record with you at the spindle. Two beams of light stay still while it spins. */
const vinyl: Painter = (ctx, frame, t, inks) => {
  const v = view(frame);
  const { k } = frame.camera;
  const label = 190;
  const spin = t * 0.7;
  for (const side of [0, Math.PI]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, v.far, side - 0.95, side - 0.5);
    ctx.fillStyle = inks[0];
    ctx.fill();
  }
  const step = coarse(15, k, 9);
  for (let r = Math.max(label + step * 2, Math.floor(v.near / step) * step); r < v.far; r += step) {
    const i = Math.round(r / step);
    if (i % 17 === 0) continue; // the gap between two songs
    const from = spin + rand(i, 1) * TAU;
    ctx.beginPath();
    ctx.arc(0, 0, r, from, from + TAU * (0.55 + 0.4 * rand(i, 2)));
    ctx.strokeStyle = inks[rand(i, 4) < 0.75 ? 0 : 1];
    ctx.lineWidth = Math.max(step * 0.22, 1 / k);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, label, 0, TAU);
  ctx.fillStyle = inks[1];
  ctx.fill();
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(0, 0, label - 26 - i * 22, spin + i, spin + i + 1.4);
    ctx.strokeStyle = inks[2];
    ctx.lineWidth = 9;
    ctx.stroke();
  }
};

/** Waves in layers, the near ones faster, with bubbles rising through them. */
const tide: Painter = (ctx, frame, t, inks) => {
  const v = view(frame);
  const { k } = frame.camera;
  const gap = coarse(210, k, 70);
  const long = gap * 2.6;
  const first = Math.floor(v.top / gap) - 1;
  const last = Math.ceil(v.bottom / gap) + 1;
  const dx = Math.max(gap / 9, 6 / k);
  for (let i = first; i <= last; i++) {
    const speed = (i % 2 ? 1 : -1) * (14 + 10 * rand(i, 1));
    const tall = gap * (0.13 + 0.09 * rand(i, 2));
    ctx.beginPath();
    ctx.moveTo(v.left - dx, (i + 2) * gap);
    for (let x = v.left - dx; x <= v.right + dx; x += dx) {
      const a = ((x + t * speed) / long) * TAU + i * 1.9;
      ctx.lineTo(x, i * gap + Math.sin(a) * tall + Math.sin(a * 0.43 + t * 0.35) * tall * 0.8);
    }
    ctx.lineTo(v.right + dx, (i + 2) * gap);
    ctx.closePath();
    ctx.fillStyle = inks[((i * 3) % inks.length + inks.length) % inks.length];
    ctx.fill();
  }
  const cell = coarse(260, k, 90);
  ctx.strokeStyle = inks[inks.length - 1];
  for (let cx = Math.floor(v.left / cell); cx <= v.right / cell; cx++) {
    for (let cy = Math.floor(v.top / cell) - 1; cy <= v.bottom / cell + 1; cy++) {
      const r = cell * (0.02 + 0.05 * rand(cx, cy, 1) ** 2);
      const up = (rand(cx, cy, 2) + t * 0.05 * (0.6 + rand(cx, cy, 3))) % 1;
      ctx.beginPath();
      ctx.arc((cx + 0.2 + 0.6 * rand(cx, cy, 4)) * cell + Math.sin(t + cx) * 6, (cy + 1 - up) * cell, r * Math.sin(Math.PI * up), 0, TAU);
      ctx.lineWidth = Math.max(r * 0.35, 1 / k);
      ctx.stroke();
    }
  }
};

/** The height lines of one tile of made-up land. It repeats without a seam. */
const TILE = 1500;
let land: Path2D[] | null = null;
function survey(): Path2D[] {
  const n = 60;
  const wave = (a: number, b: number, p: number) => (x: number, y: number) => Math.sin((a * x + b * y) * TAU + p);
  const waves = [wave(1, 0, 0.3), wave(0, 1, 1.9), wave(1, 1, 4), wave(2, -1, 2.2), wave(-1, 2, 5.1), wave(3, 1, 0.9), wave(1, -3, 3.3)];
  const size = [1, 1, 0.8, 0.55, 0.55, 0.3, 0.3];
  const height = (i: number, j: number) => waves.reduce((s, w, q) => s + w(i / n, j / n) * size[q], 0);
  const h = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => height(i % n, j % n)));
  const levels = Array.from({ length: 13 }, (_, i) => -2.6 + i * 0.43);
  const out = [new Path2D(), new Path2D()];
  const s = TILE / n;
  levels.forEach((level, li) => {
    const path = out[li % 4 === 0 ? 1 : 0]; // every fourth line is a strong one
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const c = [h[i][j], h[i + 1][j], h[i + 1][j + 1], h[i][j + 1]];
        const at = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
        const cuts: number[][] = [];
        for (let e = 0; e < 4; e++) {
          const f = (e + 1) % 4;
          if (c[e] > level === c[f] > level) continue;
          const u = (level - c[e]) / (c[f] - c[e]);
          cuts.push([(at[e][0] + (at[f][0] - at[e][0]) * u) * s, (at[e][1] + (at[f][1] - at[e][1]) * u) * s]);
        }
        for (let q = 0; q + 1 < cuts.length; q += 2) {
          path.moveTo(cuts[q][0], cuts[q][1]);
          path.lineTo(cuts[q + 1][0], cuts[q + 1][1]);
        }
      }
  });
  return out;
}
const contours: Painter = (ctx, frame, t, inks) => {
  land ??= survey();
  const { k } = frame.camera;
  const size = k < 0.2 ? 2 : 1; // from far away the land is drawn at twice the size
  const v = view(frame);
  const tile = TILE * size;
  const dx = Math.sin(t * 0.05) * 60;
  const dy = Math.cos(t * 0.04) * 60;
  ctx.lineCap = "round";
  for (let x = Math.floor((v.left - dx) / tile); x * tile + dx < v.right; x++)
    for (let y = Math.floor((v.top - dy) / tile); y * tile + dy < v.bottom; y++) {
      ctx.save();
      ctx.translate(x * tile + dx, y * tile + dy);
      ctx.scale(size, size);
      land.forEach((path, i) => {
        ctx.strokeStyle = inks[i];
        ctx.lineWidth = Math.max(i ? 5 : 3, 1.2 / k) / size;
        ctx.stroke(path);
      });
      ctx.restore();
    }
};

/** Quarter circles on tiles. Now and then one turns, and the paths join up differently. */
const mosaic: Painter = (ctx, frame, t, inks) => {
  const v = view(frame);
  const s = coarse(120, frame.camera.k, 44);
  const w = s * 0.3;
  for (let x = Math.floor(v.left / s); x <= v.right / s; x++)
    for (let y = Math.floor(v.top / s); y <= v.bottom / s; y++) {
      const beat = t * 0.16 + rand(x, y, 5) * 40;
      const turn = Math.floor(beat);
      const u = Math.min(1, (beat - turn) * 7);
      const eased = u < 0.5 ? 2 * u * u : 1 - (2 - 2 * u) ** 2 / 2;
      ctx.save();
      ctx.translate((x + 0.5) * s, (y + 0.5) * s);
      ctx.rotate((Math.round(rand(x, y, 6)) + turn - 1 + eased) * (Math.PI / 2));
      ctx.lineWidth = w;
      ctx.strokeStyle = inks[rand(x, y, 7) < 0.8 ? 0 : 1];
      ctx.beginPath();
      ctx.arc(-s / 2, -s / 2, s / 2, 0, Math.PI / 2);
      ctx.moveTo(0, s / 2);
      ctx.arc(s / 2, s / 2, s / 2, Math.PI, Math.PI * 1.5);
      ctx.stroke();
      if (rand(x, y, 8) < 0.12) {
        ctx.beginPath();
        ctx.arc(s / 2, s / 2, s * 0.2, Math.PI, Math.PI * 1.5);
        ctx.lineTo(s / 2, s / 2);
        ctx.fillStyle = inks[2];
        ctx.fill();
      }
      ctx.restore();
    }
};

/** Stage lights from behind you, sweeping both ways. */
const rays: Painter = (ctx, frame, t, inks) => {
  const { far } = view(frame);
  const fan = (n: number, turn: number, wide: number, ink: string) => {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + turn;
      const half = (Math.PI / n) * wide * (0.75 + 0.25 * Math.sin(t * 0.7 + i * 2.1));
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a - half) * far * 1.1, Math.sin(a - half) * far * 1.1);
      ctx.lineTo(Math.cos(a + half) * far * 1.1, Math.sin(a + half) * far * 1.1);
      ctx.closePath();
    }
    ctx.fillStyle = ink;
    ctx.fill();
  };
  fan(14, t * 0.035, 1, inks[0]);
  fan(9, -t * 0.05, 0.55, inks[1]);
};

const PAINT: Record<Exclude<WorldId, "space">, Painter> = { rings, vinyl, tide, contours, mosaic, rays };

/** Fill the view with a world. The context is in the tree's own space. */
export function paintWorld(ctx: CanvasRenderingContext2D, frame: StageFrame, t: number, g: Ground) {
  const v = view(frame);
  ctx.save();
  ctx.fillStyle = g.ground;
  ctx.fillRect(v.left - 2, v.top - 2, v.right - v.left + 4, v.bottom - v.top + 4);
  if (g.world === "space") paintSky(ctx, frame, t, g.far, g.stars);
  else PAINT[g.world](ctx, frame, t, g.inks);
  ctx.restore();
}
