// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * The sky behind the tree. Far away it is dots; the stars that belong to this
 * galaxy sit in the tree's own space, so zooming in grows each one until it
 * shows what it is: one of six heptagrams, slowly turning. A few are real
 * stars: they glow, flare, pulse, or circle a twin. These are the only soft
 * edges in the app; everything on the tree itself stays flat.
 *
 * Calm on purpose: all stars turn the same way, brightness changes over
 * seconds, and a star fades in as you zoom instead of popping up.
 */

import type { StageFrame } from "@nexis/design";
import { heptagramFar, heptagrams } from "./shapes";

const CELL = 190;
const PER_CELL = 2;
/** Radius of the biggest star, in the tree's units. */
const BIGGEST = 9;
/** Pixels: a star is invisible at the first size and full at the second. */
const SMALLEST = 0.7;
const FULL = 2;
const TAU = Math.PI * 2;

const rand = (a: number, b: number, k: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7 + k * 74.7) * 43758.5453;
  return v - Math.floor(v);
};
const smooth = (t: number) => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

const FAR = Array.from({ length: 170 }, (_, i) => ({ x: rand(i, 0, 1), y: rand(i, 0, 2), z: 0.15 + rand(i, 0, 3) * 0.5 }));

let near: Path2D[] | null = null;
let plain: Path2D | null = null;
/** One soft round light per colour, drawn once and stamped: a new gradient per star per frame would be slow. */
const halos = new Map<string, HTMLCanvasElement>();
function halo(color: string): HTMLCanvasElement {
  const have = halos.get(color);
  if (have) return have;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const clear = color.replace(")", " / 0)");
  const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fill.addColorStop(0, color.replace(")", " / 0.55)"));
  fill.addColorStop(0.25, color.replace(")", " / 0.2)"));
  fill.addColorStop(0.6, color.replace(")", " / 0.05)"));
  fill.addColorStop(1, clear);
  g.fillStyle = fill;
  g.fillRect(0, 0, 128, 128);
  if (halos.size > 24) halos.clear(); // themes come and go
  halos.set(color, c);
  return c;
}

/** The long thin rays a bright star has in a photograph, around 0,0 in the current colour. */
function flare(ctx: CanvasRenderingContext2D, long: number, wide: number) {
  for (const [turn, part] of [[0, 1], [Math.PI / 2, 1], [Math.PI / 4, 0.4], [-Math.PI / 4, 0.4]]) {
    ctx.save();
    ctx.rotate(turn);
    ctx.beginPath();
    ctx.moveTo(-long * part, 0);
    ctx.quadraticCurveTo(0, -wide * part, long * part, 0);
    ctx.quadraticCurveTo(0, wide * part, -long * part, 0);
    ctx.fill();
    ctx.restore();
  }
}

const EVERY = 11;
const CROSSING = 1.5;
/** One crosses the sky every now and then, on a path picked from the time alone, its tail in a genre's colour. */
function shootingStar(ctx: CanvasRenderingContext2D, width: number, height: number, dpr: number, clock: number, colors: string[]) {
  const n = Math.floor(clock / EVERY);
  const t = (clock - n * EVERY - rand(n, 1, 8) * (EVERY - CROSSING)) / CROSSING;
  if (t < 0 || t > 1) return;
  const angle = 0.35 + rand(n, 2, 8) * 0.5;
  const way = rand(n, 3, 8) < 0.5 ? 1 : -1;
  const go = Math.hypot(width, height) * 0.55;
  const x = width * (0.2 + rand(n, 4, 8) * 0.6) + way * Math.cos(angle) * go * (t - 0.5);
  const y = height * (0.1 + rand(n, 5, 8) * 0.5) + Math.sin(angle) * go * (t - 0.5);
  const size = 7 * Math.sin(Math.PI * t) ** 0.5;
  const tail = go * 0.3 * Math.sin(Math.PI * t);
  const color = colors[1 + Math.floor(rand(n, 6, 8) * (colors.length - 1))];
  ctx.setTransform(dpr, 0, 0, dpr, x * dpr, y * dpr);
  ctx.drawImage(halo(color), -size * 6, -size * 6, size * 12, size * 12);
  ctx.rotate(way > 0 ? angle : Math.PI - angle);
  ctx.beginPath();
  ctx.moveTo(-tail, 0);
  ctx.lineTo(0, -size * 0.5);
  ctx.lineTo(0, size * 0.5);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.scale(size, size);
  ctx.rotate(t * 4);
  ctx.fillStyle = colors[0];
  ctx.fill(near![0], "evenodd");
}

/** `colors[0]` is the common star, the rest are rare. `far` paints the dots. */
export function paintSky(ctx: CanvasRenderingContext2D, { camera, width, height }: StageFrame, clock: number, far: string, colors: string[]) {
  near ??= heptagrams();
  plain ??= heptagramFar();
  const { k } = camera;
  const dpr = window.devicePixelRatio || 1;
  ctx.save();

  // Far dots drift less than the tree as you pan: the depth cue. They ignore the zoom, or they would race past during one.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = far;
  const wrap = (v: number, size: number) => ((v % size) + size) % size;
  for (const d of FAR) {
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(clock * (0.3 + d.z) + d.x * 40);
    ctx.fillRect(wrap(d.x * width - (camera.x * 0.12 + clock * 0.8) * d.z, width), wrap(d.y * height - camera.y * 0.12 * d.z, height), d.z * 2.4, d.z * 2.4);
  }
  ctx.globalAlpha = 1;

  if (clock > 0) shootingStar(ctx, width, height, dpr, clock, colors);

  // The same sky again at half the size, three times over: zooming in keeps finding new stars, and at the end they are big.
  for (let layer = 0; layer < 4; layer++) {
    const scale = 2 ** -layer;
    if (BIGGEST * scale * k < SMALLEST) break;
    const cell = CELL * scale;
    const w = width / 2 / k + BIGGEST * 5 * scale;
    const h = height / 2 / k + BIGGEST * 5 * scale;
    for (let cx = Math.floor((camera.x - w) / cell); cx <= Math.floor((camera.x + w) / cell); cx++) {
      for (let cy = Math.floor((camera.y - h) / cell); cy <= Math.floor((camera.y + h) / cell); cy++) {
        for (let i = 0; i < PER_CELL; i++) {
          const seed = layer * 40 + i * 5;
          const roll = rand(cx, cy, seed + 1);
          const size = (0.7 + (BIGGEST - 0.7) * roll ** 3) * scale * k; // mostly small, now and then a big one
          if (size < SMALLEST) continue;
          // each keeps to its own half of the cell, so two never overlap
          const sx = ((cx + (i + 0.12 + 0.76 * rand(cx, cy, seed + 2)) / PER_CELL) * cell - camera.x) * k + width / 2;
          const sy = ((cy + 0.08 + 0.84 * rand(cx, cy, seed + 3)) * cell - camera.y) * k + height / 2;
          const pick = rand(cx, cy, seed + 4);
          const color = pick < 0.78 ? colors[0] : colors[1 + Math.floor(((pick - 0.78) / 0.22) * (colors.length - 1))];
          const slow = clock * 0.5 + pick * 60; // everybody's own moment
          const shine = smooth((size - SMALLEST) / (FULL - SMALLEST)) * (0.82 + 0.18 * Math.sin(slow * 1.4));
          // the bigger a star, the likelier it is a real one
          const kind = roll > 0.62 ? Math.floor(rand(cx, cy, seed + 6) * 9) : 9;
          ctx.setTransform(dpr, 0, 0, dpr, sx * dpr, sy * dpr);
          ctx.fillStyle = color;
          ctx.globalAlpha = shine;
          if (size < 1.6) {
            ctx.fillRect(-size, -size, size * 2, size * 2);
            continue;
          }
          const angle = roll * TAU + clock * 0.05;
          const star = (x: number, y: number, r: number, turn: number, path = near![Math.floor(rand(cx, cy, seed + 7) * near!.length)]) => {
            const s = r * dpr;
            ctx.setTransform(Math.cos(turn) * s, Math.sin(turn) * s, -Math.sin(turn) * s, Math.cos(turn) * s, (sx + x) * dpr, (sy + y) * dpr);
            ctx.fill(r < 7 ? plain! : path, "evenodd");
          };
          if (kind <= 2) {
            // a glow that swells and sinks
            const far = size * (3.6 + 0.5 * Math.sin(slow));
            ctx.drawImage(halo(color), -far, -far, far * 2, far * 2);
          }
          if (kind === 0 || kind === 3) {
            // a flare that comes, holds and goes
            const up = smooth(0.5 + 0.9 * Math.sin(slow * 0.9));
            ctx.globalAlpha = shine * (0.25 + 0.75 * up);
            flare(ctx, size * (2.2 + 1.9 * up), size * 0.17);
            ctx.globalAlpha = shine;
          }
          if (kind === 4) {
            // a pulsar: a thin ring leaves it now and then
            const t = (slow * 0.35) % 1;
            ctx.beginPath();
            ctx.arc(0, 0, size * (1 + t * 3), 0, TAU);
            ctx.strokeStyle = color;
            ctx.globalAlpha = shine * (1 - t) ** 2 * 0.8;
            ctx.lineWidth = Math.max(0.6, size * 0.1 * (1 - t));
            ctx.stroke();
            ctx.globalAlpha = shine;
          }
          if (kind === 5) {
            // two stars falling round each other
            const a = slow * 0.6;
            star(Math.cos(a) * size * 0.8, Math.sin(a) * size * 0.5, size * 0.7, angle);
            star(-Math.cos(a) * size * 1.3, -Math.sin(a) * size * 0.8, size * 0.38, -angle);
          } else star(0, 0, size, angle);
        }
      }
    }
  }
  ctx.restore();
}
