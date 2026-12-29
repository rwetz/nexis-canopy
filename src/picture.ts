// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** A square picture of one branch, for a playlist's cover. Only shapes and names of ours: no album art goes in. */

import { Motion } from "./music/motion";
import { type Palette, paint } from "./music/paint";
import { lineage } from "./music/tree";
import type { Placed } from "./music/layout";
import type { GenreTree } from "./music/types";

const SIZE = 640;
/** Spotify takes 256 KB of base64. */
const MOST = 250_000;

export function branchPicture(tree: GenreTree, home: Map<string, Placed>, branch: string, box: { minX: number; minY: number; maxX: number; maxY: number }, palette: Palette): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const motion = new Motion();
  motion.setTarget(tree, home);
  motion.step(0, true);
  const camera = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, k: (SIZE * 0.86) / Math.max(box.maxX - box.minX, box.maxY - box.minY) };
  ctx.setTransform(camera.k, 0, 0, camera.k, SIZE / 2 - camera.x * camera.k, SIZE / 2 - camera.y * camera.k);
  const frame = { width: SIZE, height: SIZE, camera, time: 0, dt: 0, reducedMotion: true, fontFamily: getComputedStyle(document.body).fontFamily };
  paint(ctx, frame, { tree, motion, rings: [], focus: { id: "", lit: lineage(tree, branch), also: [] }, palette, live: { now: null, trail: [] }, leaving: null, beat: [] });
  for (const quality of [0.92, 0.8, 0.6, 0.4]) {
    const data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    if (data.length < MOST) return data;
  }
  return null;
}
