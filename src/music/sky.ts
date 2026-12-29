// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * The sky behind the tree. Far away it is dots; the stars that belong to this
 * galaxy sit in the tree's own space, so zooming in grows each one until it
 * shows what it is: a small heptagram, slowly turning.
 */

import type { StageFrame } from "@nexis/design";
import { heptagram, heptagramFar } from "./shapes";

const CELL = 150;
const PER_CELL = 2;
/** Radius of the biggest star, in the tree's units. */
const BIGGEST = 9;
/** Pixels. Below this a star is not drawn, so each one arrives on its own as you zoom. */
const SMALLEST = 1.1;

const rand = (a: number, b: number, k: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7 + k * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

const FAR = Array.from({ length: 200 }, (_, i) => ({ x: rand(i, 0, 1), y: rand(i, 0, 2), z: 0.15 + rand(i, 0, 3) * 0.5 }));

let near: Path2D | null = null;
let plain: Path2D | null = null;

const EVERY = 7;
const CROSSING = 1.1;
/** One crosses the sky every few seconds, on a path picked from the time alone, its tail in a genre's colour. */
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
  ctx.setTransform(dpr, 0, 0, dpr, x * dpr, y * dpr);
  ctx.rotate(way > 0 ? angle : Math.PI - angle);
  ctx.beginPath();
  ctx.moveTo(-tail, 0);
  ctx.lineTo(0, -size * 0.5);
  ctx.lineTo(0, size * 0.5);
  ctx.closePath();
  ctx.fillStyle = colors[1 + Math.floor(rand(n, 6, 8) * (colors.length - 1))];
  ctx.fill();
  ctx.scale(size, size);
  ctx.rotate(t * 5);
  ctx.fillStyle = colors[0];
  ctx.fill(near!, "evenodd");
}

/** `colors[0]` is the common star, the rest are rare. `far` paints the dots. */
export function paintSky(ctx: CanvasRenderingContext2D, { camera, width, height }: StageFrame, clock: number, far: string, colors: string[]) {
  near ??= heptagram();
  plain ??= heptagramFar();
  const { k } = camera;
  const dpr = window.devicePixelRatio || 1;
  ctx.save();

  // far dots drift less than the tree as you pan: the depth cue
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = far;
  const wrap = (v: number, size: number) => ((v % size) + size) % size;
  for (const d of FAR) ctx.fillRect(wrap(d.x * width - camera.x * k * d.z * 0.25, width), wrap(d.y * height - camera.y * k * d.z * 0.25, height), d.z * 2.4, d.z * 2.4);

  if (clock > 0) shootingStar(ctx, width, height, dpr, clock, colors);

  // The same sky again at half the size, three times over: zooming in keeps finding new stars, and at the end they are big.
  for (let layer = 0; layer < 4; layer++) {
    const scale = 2 ** -layer;
    if (BIGGEST * scale * k < SMALLEST) break;
    const cell = CELL * scale;
    const w = width / 2 / k + BIGGEST * scale;
    const h = height / 2 / k + BIGGEST * scale;
    for (let cx = Math.floor((camera.x - w) / cell); cx <= Math.floor((camera.x + w) / cell); cx++) {
      for (let cy = Math.floor((camera.y - h) / cell); cy <= Math.floor((camera.y + h) / cell); cy++) {
        for (let i = 0; i < PER_CELL; i++) {
          const seed = layer * 40 + i * 5;
          const roll = rand(cx, cy, seed + 1);
          const size = (0.7 + (BIGGEST - 0.7) * roll ** 3) * scale * k; // mostly small, now and then a big one
          if (size < SMALLEST) continue;
          const sx = ((cx + rand(cx, cy, seed + 2)) * cell - camera.x) * k + width / 2;
          const sy = ((cy + rand(cx, cy, seed + 3)) * cell - camera.y) * k + height / 2;
          const pick = rand(cx, cy, seed + 4);
          ctx.fillStyle = pick < 0.8 ? colors[0] : colors[1 + Math.floor(((pick - 0.8) / 0.2) * (colors.length - 1))];
          if (size < 1.6) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.fillRect(sx - size, sy - size, size * 2, size * 2);
            continue;
          }
          const angle = roll * 6 + clock * (pick > 0.4 ? 0.14 : -0.14);
          const s = size * dpr;
          ctx.setTransform(Math.cos(angle) * s, Math.sin(angle) * s, -Math.sin(angle) * s, Math.cos(angle) * s, sx * dpr, sy * dpr);
          ctx.fill(size < 7 ? plain : near, "evenodd");
        }
      }
    }
  }
  ctx.restore();
}
