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
export type WorldId = "space" | "rings" | "vinyl";
/** `null` takes the app theme's own ground and text. */
export type World = { id: WorldId; label: string; dark: Scheme | null; light: Scheme | null };
export const WORLDS = list as World[];
export const worldById = (id: string) => WORLDS.find((w) => w.id === id) ?? WORLDS[0];

export type Ground = { world: WorldId; ground: string; inks: string[]; far: string; stars: string[] };
type Painter = (ctx: CanvasRenderingContext2D, frame: StageFrame, t: number, inks: string[], bass: number) => void;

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
const rings: Painter = (ctx, frame, t, inks, bass) => {
  const v = view(frame);
  const step = coarse(74, frame.camera.k, 26);
  const wobble = (a: number, i: number) => 0.055 * Math.sin(a * 3 + i * 0.35) + 0.035 * Math.sin(a * 5 - i * 0.6 + 1) + 0.02 * Math.sin(a * 11 + i * 1.7);
  for (let i = Math.ceil(v.far / step / 0.88); i > 0 && i * step * 1.12 > v.near; i--) {
    const width = (0.55 + 0.45 * rand(i, 3)) * step;
    const r = i * step - width / 2 + (Math.sin(t * 0.35 - i * 0.55) * 0.08 + bass * 0.12 * Math.exp(-i * 0.12)) * step;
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
const vinyl: Painter = (ctx, frame, t, inks, bass) => {
  const v = view(frame);
  const { k } = frame.camera;
  const label = 190;
  const spin = t * 0.4;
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
    ctx.lineWidth = 9 + bass * 11;
    ctx.stroke();
  }
};

const PAINT: Record<Exclude<WorldId, "space">, Painter> = { rings, vinyl };

/** Fill the view with a world. The context is in the tree's own space. `bass` is how hard the music hits, 0 to 1. */
export function paintWorld(ctx: CanvasRenderingContext2D, frame: StageFrame, t: number, g: Ground, bass = 0) {
  const v = view(frame);
  ctx.save();
  ctx.fillStyle = g.ground;
  ctx.fillRect(v.left - 2, v.top - 2, v.right - v.left + 4, v.bottom - v.top + 4);
  if (g.world === "space") paintSky(ctx, frame, t, g.far, g.stars);
  else PAINT[g.world](ctx, frame, t, g.inks, bass);
  ctx.restore();
}
