// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * Paints one frame of the tree. Reads the bodies, never moves them.
 *
 * Flat on purpose: every fill is one solid colour. A family is known by its
 * colour and its silhouette, a level by its tone, and what is out of focus
 * sinks toward the background instead of turning see-through.
 */

import type { StageFrame } from "@nexis/design";
import type { Body, Motion } from "./motion";
import { WAVE_LIFE } from "./motion";
import { css, heptagram, light, mix, outline, toRgb } from "./shapes";
import { paintSky } from "./sky";
import type { Family, GenreTree, TreeNode } from "./types";

export type Theme = { dark: boolean; background: string; text: string };
export type Focus = { id: string; lit: Set<string>; also: string[] } | null;

type Tone = "main" | "soft" | "branch" | "ink";
export type Palette = {
  background: string;
  text: string;
  far: string;
  orbit: string;
  stars: string[];
  tones: Map<string, Record<Tone, string> & { dim: string }>;
  shapes: Map<string, Path2D>;
  you: Path2D;
};

/** Everything that depends on the theme, worked out once per theme. */
export function makePalette(families: readonly Family[], theme: Theme): Palette {
  const back = toRgb(theme.background);
  const text = toRgb(theme.text);
  const black = toRgb("black");
  const white = toRgb("white");
  const tones: Palette["tones"] = new Map();
  for (const f of families) {
    // on a light ground the brightest colours need a little weight
    const raw = toRgb(f.color);
    const main = theme.dark ? raw : mix(raw, black, light(raw) > 0.6 ? 0.16 : 0.04);
    tones.set(f.id, {
      main: css(main),
      soft: css(mix(main, white, theme.dark ? 0.34 : 0.3)),
      branch: css(mix(main, back, 0.22)),
      dim: css(mix(main, back, 0.84)),
      ink: css(mix(main, black, 0.78)),
    });
  }
  const colour = (id: string) => css(mix(back, toRgb(families.find((f) => f.id === id)!.color), 0.75));
  return {
    background: css(back),
    text: css(text),
    far: css(mix(back, text, 0.28)),
    orbit: css(mix(back, text, 0.09)),
    stars: [css(mix(back, text, 0.62)), colour("jazz"), colour("electronic"), colour("metal"), colour("soul")],
    tones,
    shapes: new Map(families.map((f) => [f.id, outline(f.shape)])),
    you: heptagram(),
  };
}

/** Labels appear once their node is big enough on screen, so zooming in reveals the next level. */
const LABEL_FROM = { you: 0, family: 0, genre: 9, artist: 13 };
const LABEL_SIZE = { you: 14, family: 16, genre: 12.5, artist: 11.5 };
const TAU = Math.PI * 2;

export function paint(ctx: CanvasRenderingContext2D, frame: StageFrame, tree: GenreTree, motion: Motion, rings: readonly number[], focus: Focus, p: Palette) {
  const { camera, width, height, fontFamily } = frame;
  const { bodies, clock } = motion;
  const k = camera.k;
  const margin = 80 / k;
  const left = camera.x - width / 2 / k - margin;
  const right = camera.x + width / 2 / k + margin;
  const top = camera.y - height / 2 / k - margin;
  const bottom = camera.y + height / 2 / k + margin;
  const lit = (id: string) => !focus || focus.lit.has(id) || focus.also.includes(id);
  const tone = (n: TreeNode) => p.tones.get(n.family?.id ?? "other")!;

  paintSky(ctx, frame, clock, p.far, p.stars);

  // orbits: one per level, dashes creeping round, alternate ways
  ctx.strokeStyle = p.orbit;
  ctx.lineWidth = 1.5 / k;
  ctx.setLineDash([2 / k, 10 / k]);
  rings.forEach((r, i) => {
    ctx.lineDashOffset = ((i % 2 ? 1 : -1) * clock * 6) / k;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.stroke();
  });
  ctx.setLineDash([]);

  const crossed: Pt[] = []; // points on the branches and artists, for the labels to steer round
  // branches: solid ribbons, wide where they leave the parent
  for (const pass of [false, true]) {
    for (const n of tree.nodes.values()) {
      if (!n.parent || lit(n.id) !== pass) continue;
      const a = bodies.get(n.parent)!;
      const b = bodies.get(n.id)!;
      if (Math.max(a.x, b.x) < left || Math.min(a.x, b.x) > right || Math.max(a.y, b.y) < top || Math.min(a.y, b.y) > bottom) continue;
      const c = bend(a, b, n.parent === tree.root);
      const wide = n.kind === "artist" ? 3.4 : 5 + 34 * n.share;
      ribbon(ctx, a, c, b, Math.max(wide, 1.6 / k), Math.max(wide * 0.42, 1 / k));
      for (let i = 1; i < 12; i++) crossed.push(along(a, c, b, i / 12));
      ctx.fillStyle = pass ? (focus ? tone(n).main : tone(n).branch) : tone(n).dim;
      ctx.fill();
      // beats travelling outward: always on the trunks, everywhere on a lit branch
      if (pass && !frame.reducedMotion && n.kind !== "artist" && (n.kind === "family" || focus)) {
        const size = Math.max(wide * 0.34, 2 / k);
        const seed = n.share * 97;
        for (let i = 0; i < 2; i++) {
          const t = (clock * 0.32 + seed + i / 2) % 1;
          const at = along(a, c, b, t);
          ctx.beginPath();
          ctx.arc(at.x, at.y, size * Math.sin(Math.PI * t), 0, TAU);
          ctx.fillStyle = tone(n).soft;
          ctx.fill();
        }
      }
    }
  }

  // an artist's other genres, as dashed arcs
  if (focus) {
    const b = bodies.get(focus.id);
    if (b) {
      ctx.setLineDash([7 / k, 6 / k]);
      ctx.lineDashOffset = (-clock * 14) / k;
      ctx.lineWidth = 2 / k;
      for (const id of focus.also) {
        const to = bodies.get(id);
        const other = tree.nodes.get(id);
        if (!to || !other) continue;
        ctx.strokeStyle = tone(other).main;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.quadraticCurveTo((b.x + to.x) * 0.36, (b.y + to.y) * 0.36, to.x, to.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
  }

  for (const w of motion.waves) {
    const n = tree.nodes.get(w.id);
    if (!n) continue;
    const t = w.age / WAVE_LIFE;
    const out = 1 - (1 - t) ** 3;
    ctx.beginPath();
    ctx.arc(w.x, w.y, (bodies.get(w.id)?.r ?? 0) + out * 260, 0, TAU);
    ctx.lineWidth = 14 * (1 - t) ** 1.5;
    ctx.strokeStyle = n.family ? tone(n).main : p.text;
    ctx.stroke();
  }

  const visible: { n: TreeNode; b: Body; r: number }[] = [];
  const stamp = (path: Path2D, b: Body, r: number, angle: number, fill: string, rule: CanvasFillRule = "nonzero") => {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(angle);
    ctx.scale(r, r);
    ctx.fillStyle = fill;
    ctx.fill(path, rule);
    ctx.restore();
  };
  // back to front: small things under big ones
  for (const kind of ["artist", "genre", "family", "you"] as const) {
    for (const n of tree.nodes.values()) {
      if (n.kind !== kind) continue;
      const b = bodies.get(n.id)!;
      const r = Math.max(0.01, b.r * (1 + b.pop));
      if (b.x + r < left || b.x - r > right || b.y + r < top || b.y - r > bottom) continue;
      visible.push({ n, b, r });
      const on = lit(n.id);
      const c = tone(n);
      if (kind === "you") {
        ctx.beginPath(); // clears the branch ends out of the middle
        ctx.arc(b.x, b.y, r * 1.12, 0, TAU);
        ctx.fillStyle = p.background;
        ctx.fill();
        stamp(p.you, b, r, clock * 0.1, p.text, "evenodd");
        continue;
      }
      const shape = p.shapes.get(n.family?.id ?? "other")!;
      // each turns at its own pace, so the galaxy never looks like one machine
      const angle = clock * (kind === "family" ? 0.1 : 0.16) * (n.depth % 2 ? 1 : -1) + n.share * 40;
      const chosen = n.id === focus?.id;
      if (chosen) stamp(shape, b, r + 5 / k, angle, p.text);
      stamp(shape, b, r + (chosen ? 2.5 : 3) / k, angle, p.background); // a gap, so shapes read against branches
      stamp(shape, b, r, angle, !on ? c.dim : kind === "artist" ? c.soft : c.main);
      if (kind === "family") {
        stamp(shape, b, r * 0.62, -angle * 1.6, on ? c.ink : p.background);
        stamp(shape, b, r * 0.36, angle * 2.4, on ? c.soft : c.dim);
      } else if (kind === "genre") stamp(shape, b, r * 0.46, -angle * 1.5, on ? c.ink : p.background);
      if (kind === "artist" && on && r * k > 13) {
        ctx.fillStyle = c.ink;
        ctx.font = `700 ${r * 0.62}px ${fontFamily}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(initials(n.label), b.x, b.y);
      }
    }
  }

  // labels last, most important first; one that would land on another waits for more zoom
  const rank = { you: 0, family: 1, genre: 2, artist: 3 };
  visible.sort((a, b) => Number(b.n.id === focus?.id) - Number(a.n.id === focus?.id) || rank[a.n.kind] - rank[b.n.kind] || b.n.share - a.n.share);
  // big nodes are obstacles too: a label never covers another genre
  const solid = visible.filter((v) => v.n.kind !== "artist").map(({ n, b, r }) => ({ id: n.id, box: [b.x - r * 0.75, b.y - r * 0.75, b.x + r * 0.75, b.y + r * 0.75] as Box }));
  for (const v of visible) if (v.n.kind === "artist") for (let i = 0; i < 4; i++) crossed.push(v.b); // an artist counts for four
  const clutter = (box: Box) => crossed.reduce((sum, q) => sum + Number(q.x > box[0] && q.x < box[2] && q.y > box[1] && q.y < box[3]), 0);
  const taken: Box[] = [];
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.lineJoin = "round";
  for (const { n, b, r } of visible) {
    const chosen = n.id === focus?.id;
    if (!chosen && (b.r * k < LABEL_FROM[n.kind] || !lit(n.id))) continue;
    const size = LABEL_SIZE[n.kind] / k;
    ctx.font = `${n.kind === "artist" ? 500 : n.kind === "family" ? 700 : 600} ${size}px ${fontFamily}`;
    const w = ctx.measureText(n.label).width / 2 + 4 / k;
    const h = size * 1.25;
    const gap = 5 / k;
    // The least crowded that is free; the first wins a tie. Beside a node reads as the neighbour's name, so only families go there.
    const spots: [number, number][] = [
      [b.x, b.y + r + gap],
      [b.x, b.y - r - gap - h],
    ];
    if (n.kind === "family") spots.push([b.x + r + gap + w, b.y - h / 2], [b.x - r - gap - w, b.y - h / 2]);
    const boxAt = ([x, y]: [number, number]): Box => [x - w, y, x + w, y + h];
    const open = spots.filter((s) => {
      const box = boxAt(s);
      return !taken.some((t) => overlaps(box, t)) && !solid.some((o) => o.id !== n.id && overlaps(box, o.box));
    });
    let free: [number, number] | undefined;
    let least = Infinity;
    for (const s of open) {
      const crowd = open.length > 1 ? clutter(boxAt(s)) : 0;
      if (crowd < least) [free, least] = [s, crowd];
    }
    const spot = free ?? (chosen || n.kind === "family" ? spots[0] : null);
    if (!spot) continue;
    taken.push(boxAt(spot));
    ctx.strokeStyle = p.background;
    ctx.lineWidth = 4 / k;
    ctx.strokeText(n.label, spot[0], spot[1]);
    ctx.fillStyle = p.text;
    ctx.fillText(n.label, spot[0], spot[1]);
  }
}

type Pt = { x: number; y: number };

/** The control point of a branch: it leaves the parent heading outward. */
function bend(a: Pt, b: Pt, trunk: boolean): Pt {
  if (trunk) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const from = Math.hypot(a.x, a.y) || 1;
  const pull = Math.hypot(b.x - a.x, b.y - a.y) * 0.5;
  return { x: a.x + (a.x / from) * pull, y: a.y + (a.y / from) * pull };
}

const along = (a: Pt, c: Pt, b: Pt, t: number): Pt => {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
};

/** A curve with a width, from `w0` at the parent to `w1` at the child. */
function ribbon(ctx: CanvasRenderingContext2D, a: Pt, c: Pt, b: Pt, w0: number, w1: number) {
  const side = (p: Pt, q: Pt, w: number): Pt => {
    const d = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return { x: (-(q.y - p.y) / d) * (w / 2), y: ((q.x - p.x) / d) * (w / 2) };
  };
  const s = side(a, c, w0);
  const m = side(a, b, (w0 + w1) / 2);
  const e = side(c, b, w1);
  ctx.beginPath();
  ctx.moveTo(a.x + s.x, a.y + s.y);
  ctx.quadraticCurveTo(c.x + m.x, c.y + m.y, b.x + e.x, b.y + e.y);
  ctx.lineTo(b.x - e.x, b.y - e.y);
  ctx.quadraticCurveTo(c.x - m.x, c.y - m.y, a.x - s.x, a.y - s.y);
  ctx.closePath();
}

type Box = [left: number, top: number, right: number, bottom: number];
const overlaps = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

const initials = (name: string) =>
  name
    .replace(/^(the|a) /i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
