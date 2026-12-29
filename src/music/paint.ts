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
import { LEAF_LIFE, WAVE_LIFE } from "./motion";
import { css, heptagram, light, mix, outline, toRgb } from "./shapes";
import { CLEARING, type Covers } from "./covers";
import type { Pictures } from "./pictures";
import { orbitOf } from "./layout";
import { flow } from "./trunks";
import { type Ground, paintWorld, type WorldId } from "../worlds/worlds";
import type { Family, GenreTree, TreeNode } from "./types";

export type Theme = { dark: boolean; background: string; text: string; world: WorldId; inks: string[] };
/** What Spotify says is happening: who plays now, and the last plays as a path, oldest first. */
export type Live = {
  now: string | null;
  trail: string[];
  /** Who comes next, soonest first, starting from who plays now. */
  ahead?: string[];
  /** Colours by something other than the family: node to tone. */
  tint?: ReadonlyMap<string, string> | null;
  /** Artists new in this season: they wear a sprout. */
  fresh?: ReadonlySet<string>;
};
export type Focus = { id: string; lit: Set<string>; also: string[] } | null;

type Tone = "main" | "soft" | "branch" | "ink";
export type Palette = {
  background: string;
  text: string;
  /** Names of what is out of focus. */
  quiet: string;
  ground: Ground;
  orbit: string;
  tones: Map<string, Record<Tone, string> & { dim: string; glint: string; faded: string }>;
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
      faded: css(mix(main, back, 0.62)),
      ink: css(mix(main, black, 0.78)),
      glint: css(mix(main, white, 0.75)),
    });
  }
  const colour = (id: string) => css(mix(back, toRgb(families.find((f) => f.id === id)!.color), 0.75));
  return {
    background: css(back),
    text: css(text),
    quiet: css(mix(back, text, 0.62)),
    ground: {
      world: theme.world,
      ground: css(back),
      inks: theme.inks,
      far: css(mix(back, text, 0.28)),
      stars: [css(mix(back, text, 0.62)), colour("jazz"), colour("electronic"), colour("metal"), colour("soul")],
    },
    orbit: css(mix(back, text, 0.09)),
    tones,
    shapes: new Map(families.map((f) => [f.id, outline(f.shape)])),
    you: heptagram(),
  };
}

/** Labels appear once their node is big enough on screen, so zooming in reveals the next level. */
const LABEL_FROM = { you: 0, family: 0, genre: 9, artist: 13, show: 13 };
const LABEL_SIZE = { you: 14, family: 16, genre: 12.5, artist: 11.5, show: 11.5 };
/** An artist this big on screen, in pixels, shows their picture instead of initials. */
const PORTRAIT_FROM = 15;
const TAU = Math.PI * 2;

export type Scene = {
  tree: GenreTree;
  motion: Motion;
  rings: readonly number[];
  focus: Focus;
  palette: Palette;
  live: Live;
  /** The world being left, while the new one opens over it. `t` runs 0 to 1. */
  leaving: { ground: Ground; t: number } | null;
  /** How loud the computer is, in bands from low to high, 0 to 1. Empty when Canopy does not listen. */
  beat: readonly number[];
  covers?: Covers;
  pictures?: Pictures;
};

export function paint(ctx: CanvasRenderingContext2D, frame: StageFrame, { tree, motion, rings, focus, palette: p, live, leaving, beat, covers, pictures }: Scene) {
  const { camera, width, height, fontFamily } = frame;
  const { bodies, clock } = motion;
  const k = camera.k;
  const margin = 80 / k;
  const left = camera.x - width / 2 / k - margin;
  const right = camera.x + width / 2 / k + margin;
  const top = camera.y - height / 2 / k - margin;
  const bottom = camera.y + height / 2 / k + margin;
  const lit = (id: string) => !focus || focus.lit.has(id) || focus.also.includes(id) || id === motion.drop;
  const bass = ((beat[0] ?? 0) + (beat[1] ?? 0)) / 2;
  const tone = (n: TreeNode) => {
    const own = p.tones.get(live.tint?.get(n.id) ?? n.family?.id ?? "other")!;
    return n.faded ? { ...own, main: own.faded, soft: own.faded, branch: own.faded } : own;
  };

  if (leaving) {
    paintWorld(ctx, frame, clock, leaving.ground, bass);
    ctx.save();
    ctx.beginPath();
    const reach = Math.hypot(Math.abs(camera.x) + width / k, Math.abs(camera.y) + height / k);
    ctx.arc(0, 0, reach * leaving.t ** 2, 0, TAU);
    ctx.clip();
    paintWorld(ctx, frame, clock, p.ground, bass);
    ctx.restore();
  } else paintWorld(ctx, frame, clock, p.ground, bass);

  // the way from you to whoever is playing now
  const playing = new Set<string>();
  for (let n = live.now ? tree.nodes.get(live.now) : undefined; n?.parent; n = tree.nodes.get(n.parent)) playing.add(n.id);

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
      if (!n.parent || n.drifting || (n.solo && n.kind === "artist") || lit(n.id) !== pass) continue;
      const a = bodies.get(n.parent)!;
      const b = bodies.get(n.id)!;
      if (Math.max(a.x, b.x) < left || Math.min(a.x, b.x) > right || Math.max(a.y, b.y) < top || Math.min(a.y, b.y) > bottom) continue;
      const c = bend(a, b, n.parent === tree.root || n.kind === "show");
      const wide = n.kind === "artist" ? 3.4 : 5 + 34 * n.share;
      ribbon(ctx, a, c, b, Math.max(wide, 1.6 / k), Math.max(wide * 0.42, 1 / k));
      for (let i = 1; i < 12; i++) crossed.push(along(a, c, b, i / 12));
      ctx.fillStyle = pass ? (focus ? tone(n).main : tone(n).branch) : tone(n).dim;
      ctx.fill();
      // the genre's own movement: always on the trunks, everywhere on a lit branch
      if (pass && !frame.reducedMotion && (playing.has(n.id) || (n.kind !== "artist" && (n.kind === "family" || focus)))) {
        ctx.fillStyle = ctx.strokeStyle = tone(n).soft;
        const loud = playing.has(n.id) ? 0.7 + 0.5 * bass : 0.62;
        const time = clock * (playing.has(n.id) ? 1.5 : 1) + n.share * 97;
        flow(ctx, n.family?.id ?? "other", Math.hypot(b.x - a.x, b.y - a.y), wide * 0.8, 1.3 / k, time, loud, (t) => {
          const u = 1 - t;
          const [dx, dy] = [u * (c.x - a.x) + t * (b.x - c.x), u * (c.y - a.y) + t * (b.y - c.y)];
          return { p: along(a, c, b, t), side: { x: -dy, y: dx } };
        });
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

  const ahead = (live.ahead ?? []).map((id) => bodies.get(id)).filter((b) => !!b);
  if (ahead.length > 1) route(ctx, k, clock, ahead, p, frame.reducedMotion);
  if (live.trail.length > 1) trail(ctx, k, clock, live.trail.map((id) => bodies.get(id)).filter((b) => !!b), p, frame.reducedMotion);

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

  for (const l of motion.leaves) {
    const t = l.age / LEAF_LIFE;
    const r = l.r * (1 - t) ** 0.6;
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate(l.angle + l.age * 2.4);
    ctx.scale(r, r * Math.abs(Math.cos(l.age * 5))); // turning over as it falls
    ctx.fillStyle = p.tones.get(l.family)!.branch;
    ctx.fill(p.shapes.get(l.family)!);
    ctx.restore();
  }

  const visible: { n: TreeNode; b: Body; r: number }[] = [];
  const stamp = (path: Path2D, b: Body, r: number, angle: number, fill: string, rule: CanvasFillRule = "nonzero") => {
    ctx.save();
    ctx.translate(b.x, b.y);
    // speed pulls a shape long, like something soft
    const pull = Math.min(0.3, Math.hypot(b.vx, b.vy) / 3200);
    if (pull > 0.01) {
      const way = Math.atan2(b.vy, b.vx);
      ctx.rotate(way);
      ctx.scale(1 + pull, 1 - pull * 0.6);
      ctx.rotate(-way);
    }
    ctx.rotate(angle);
    ctx.scale(r, r);
    ctx.fillStyle = fill;
    ctx.fill(path, rule);
    ctx.restore();
  };
  if (motion.drop) {
    const b = bodies.get(motion.drop);
    if (b) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 1.35 + 12 / k, 0, TAU);
      ctx.setLineDash([10 / k, 7 / k]);
      ctx.lineDashOffset = (-clock * 40) / k;
      ctx.lineWidth = 3 / k;
      ctx.strokeStyle = p.text;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  // back to front: small things under big ones
  for (const kind of ["show", "artist", "genre", "family", "you"] as const) {
    for (const n of tree.nodes.values()) {
      if (n.kind !== kind) continue;
      const b = bodies.get(n.id)!;
      // whoever plays now, and the way there, moves with the bass
      const r = Math.max(0.01, b.r * (1 + b.pop + (playing.has(n.id) || kind === "you" ? bass * 0.16 : 0)));
      if (b.x + r < left || b.x - r > right || b.y + r < top || b.y - r > bottom) continue;
      visible.push({ n, b, r });
      const on = lit(n.id);
      const c = tone(n);
      if (n.solo && kind === "artist") {
        const mid = bodies.get(n.parent!)!;
        const far = orbitOf(mid.r, b.r);
        ctx.beginPath();
        ctx.arc(mid.x, mid.y, far, 0, TAU);
        ctx.strokeStyle = on ? c.branch : c.dim;
        ctx.lineWidth = Math.max(2, 1.2 / k);
        ctx.stroke();
        // the moon's tail
        const a = Math.atan2(b.y - mid.y, b.x - mid.x);
        for (let i = 0; i < 6; i++) {
          ctx.beginPath();
          ctx.arc(mid.x, mid.y, far, a - (i + 1) * 0.17, a - i * 0.17 + 0.01);
          ctx.strokeStyle = on ? c.soft : c.dim;
          ctx.lineWidth = Math.max(9 - i * 1.5, 1.2 / k);
          ctx.stroke();
        }
      }
      if (n.rare && n.solo && on && !frame.reducedMotion) {
        // nobody else here, and hardly anybody anywhere: it calls out
        const t = ((clock + n.share * 50) % 3.6) / 1.6;
        if (t < 1) {
          const out = r + (1 - (1 - t) ** 3) * 130;
          ctx.beginPath();
          for (let i = 0; i < 6; i++) ctx.lineTo(b.x + Math.cos((i / 6) * TAU + t) * out, b.y + Math.sin((i / 6) * TAU + t) * out);
          ctx.closePath();
          ctx.strokeStyle = c.main;
          ctx.lineWidth = 8 * (1 - t) ** 1.4;
          ctx.stroke();
        }
      }
      if (n.id === live.now) equalizer(ctx, b, b.r, clock, c.main, p.background, frame.reducedMotion, beat);
      if (n.rare) {
        if (n.id === focus?.id) stamp(GEM, b, r * 1.12 + 6 / k, clock * 0.12 + n.share * 40 + TAU / 4, p.text);
        gem(ctx, b, r * 1.12, clock * 0.12 + n.share * 40, on ? [c.main, c.soft, c.branch, c.soft, c.main, c.branch] : Array(6).fill(c.dim), on ? c.glint : c.dim, on ? c.main : c.dim, p.background, clock + n.share * 90);
        continue;
      }
      if (n.drifting) {
        // an unopened seed: only its outline, until its genre is known
        const turn = clock * 0.4 + n.artist!.rank;
        stamp(p.shapes.get("other")!, b, Math.max(r, 5 / k), turn, c.soft);
        stamp(p.shapes.get("other")!, b, Math.max(r, 5 / k) * 0.66, turn, p.background);
        stamp(p.shapes.get("other")!, b, Math.max(r, 5 / k) * 0.3 * (1 + 0.5 * Math.sin(clock * 3 + n.artist!.rank)), turn, c.soft);
        continue;
      }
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
      stamp(shape, b, r, angle, !on ? c.dim : kind === "artist" || kind === "show" ? c.soft : c.main);
      if (kind === "family") {
        stamp(shape, b, r * 0.62, -angle * 1.6, on ? c.ink : p.background);
        stamp(shape, b, r * 0.36, angle * 2.4, on ? c.soft : c.dim);
      } else if (kind === "genre") stamp(shape, b, r * 0.46, -angle * 1.5, on ? c.ink : p.background);
      if (kind === "artist" && live.fresh?.has(n.artist!.id)) sprout(ctx, b, r, clock + n.share * 300, c.soft, p.background);
      const portrait = n.artist && on && r * k > PORTRAIT_FROM ? pictures?.of(n.artist, r * 1.4 * k * devicePixelRatio, frame.reducedMotion) : null;
      if (portrait) {
        // whole and upright with nothing on it; the genre's shape turns behind it as a frame
        const { image, ratio, size } = portrait;
        const side = r * 1.4 * size;
        const [w, h] = [side * Math.min(1, ratio), side / Math.max(1, ratio)];
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(b.x - w / 2, b.y - h / 2, w, h, 4 / k);
        ctx.clip();
        ctx.drawImage(image, b.x - w / 2, b.y - h / 2, w, h);
        ctx.restore();
      } else if ((kind === "artist" || kind === "show") && on && r * k > 13) {
        ctx.fillStyle = c.ink;
        ctx.font = `700 ${r * 0.62}px ${fontFamily}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(initials(n.label), b.x, b.y);
      }
    }
  }

  // each stop on the way ahead says when it comes
  const said = new Set<Body>();
  ahead.forEach((b, i) => {
    if (!i || said.has(b)) return;
    said.add(b);
    const [x, y] = [b.x + b.r * 0.8 + 6 / k, b.y - b.r * 0.8 - 6 / k];
    ctx.beginPath();
    ctx.arc(x, y, 9 / k, 0, TAU);
    ctx.fillStyle = p.text;
    ctx.fill();
    ctx.fillStyle = p.background;
    ctx.font = `700 ${11 / k}px ${fontFamily}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(i), x, y + 0.5 / k);
  });

  // the albums of the artist you are close to, in a clearing of their own
  const spots = covers?.spots(motion) ?? [];
  const host = spots.length ? visible.find((v) => v.n.id === covers!.artist) : undefined;
  const clearing = host ? host.b.r * CLEARING : 0;
  if (host) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(host.b.x, host.b.y, clearing, 0, TAU);
    ctx.arc(host.b.x, host.b.y, host.b.r * (host.n.id === live.now ? 2.75 : 1.02), 0, TAU, true);
    ctx.fillStyle = p.background;
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(host.b.x, host.b.y, clearing, 0, TAU);
    ctx.strokeStyle = tone(host.n).branch;
    ctx.lineWidth = 2 / k;
    ctx.stroke();
    for (const { cover, x, y, side } of spots) {
      const pic = cover.picture;
      if (pic?.complete && pic.naturalWidth) {
        const fit = side / Math.max(pic.naturalWidth, pic.naturalHeight);
        ctx.drawImage(pic, x - (pic.naturalWidth * fit) / 2, y - (pic.naturalHeight * fit) / 2, pic.naturalWidth * fit, pic.naturalHeight * fit);
      } else {
        ctx.fillStyle = tone(host.n).dim;
        ctx.fillRect(x - side / 2, y - side / 2, side, side);
      }
    }
    // the name goes under the cover, never on it
    const pointed = spots.find((s) => s.id === covers!.hover);
    if (pointed) {
      const { cover, x, y, side } = pointed;
      const name = cover.year ? `${cover.name}, ${cover.year}` : cover.name;
      ctx.font = `600 ${12.5 / k}px ${fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.lineJoin = "round";
      ctx.strokeStyle = p.background;
      ctx.lineWidth = 5 / k;
      ctx.strokeText(name, x, y + side / 2 + 6 / k);
      ctx.fillStyle = p.text;
      ctx.fillText(name, x, y + side / 2 + 6 / k);
    }
  }

  // labels last, most important first; one that would land on another waits for more zoom
  const rank = { you: 0, family: 1, genre: 2, artist: 3, show: 3 };
  // With an artist picked, every genre says its name: it could move to any of them. The one under it and its own always do.
  const naming = focus ? tree.nodes.get(focus.id)?.kind === "artist" : false;
  const owner = naming ? tree.nodes.get(focus!.id)!.parent : null;
  const first = (id: string) => (id === motion.drop ? 3 : id === focus?.id ? 2 : id === owner ? 1 : 0);
  visible.sort((a, b) => first(b.n.id) - first(a.n.id) || rank[a.n.kind] - rank[b.n.kind] || b.n.share - a.n.share);
  // big nodes are obstacles too: a label never covers another genre
  const solid = visible.filter((v) => v.n.kind !== "artist" && v.n.kind !== "show").map(({ n, b, r }) => ({ id: n.id, box: [b.x - r * 0.75, b.y - r * 0.75, b.x + r * 0.75, b.y + r * 0.75] as Box }));
  for (const v of visible) if (v.n.kind === "artist") for (let i = 0; i < 4; i++) crossed.push(v.b); // an artist counts for four
  const clutter = (box: Box) => crossed.reduce((sum, q) => sum + Number(q.x > box[0] && q.x < box[2] && q.y > box[1] && q.y < box[3]), 0);
  const taken: Box[] = [];
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.lineJoin = "round";
  for (const { n, b, r } of visible) {
    if (host && n !== host.n && Math.hypot(b.x - host.b.x, b.y - host.b.y) < clearing + b.r) continue; // under the albums
    const chosen = first(n.id) > 0;
    const named = naming && (n.kind === "genre" || n.kind === "family");
    if (!chosen && !named && (b.r * k < (n.solo && n.kind !== "artist" ? 5 : LABEL_FROM[n.kind]) || !lit(n.id))) continue;
    const size = LABEL_SIZE[n.kind] / k;
    ctx.font = `${n.kind === "artist" ? 500 : n.kind === "family" ? 700 : 600} ${size}px ${fontFamily}`;
    const w = ctx.measureText(n.label).width / 2 + 4 / k;
    const h = size * 1.25;
    const gap = 5 / k;
    // a name stays clear of what circles its node
    const moon = n.solo && n.kind !== "artist" ? bodies.get(n.children[0]) : undefined;
    const edge = moon ? orbitOf(b.r, moon.r) + moon.r * 0.6 : n.id === motion.drop ? b.r * 1.35 + 14 / k : n.id === live.now ? r * 2.8 : n.rare ? r * 1.5 : r;
    // The least crowded that is free; the first wins a tie. Beside a node reads as the neighbour's name, so only families go there.
    const spots: [number, number][] = [
      [b.x, b.y + edge + gap],
      [b.x, b.y - edge - gap - h],
    ];
    if (n.kind === "family" || named) spots.push([b.x + r + gap + w, b.y - h / 2], [b.x - r - gap - w, b.y - h / 2]);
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
    // the big names always show: with no free place, on the one that covers other names least
    const covered = (s: [number, number]) => taken.reduce((sum, t) => sum + shared(boxAt(s), t), 0);
    const spot = free ?? (chosen || n.kind === "family" ? spots.reduce((a, s) => (covered(s) < covered(a) ? s : a)) : null);
    if (!spot) continue;
    taken.push(boxAt(spot));
    ctx.strokeStyle = p.background;
    ctx.lineWidth = 4 / k;
    ctx.strokeText(n.label, spot[0], spot[1]);
    ctx.fillStyle = chosen || lit(n.id) ? p.text : p.quiet;
    ctx.fillText(n.label, spot[0], spot[1]);
  }
}

/** The way through the next songs, soonest first: a solid line with a light running ahead. */
function route(ctx: CanvasRenderingContext2D, k: number, clock: number, at: Pt[], p: Palette, still: boolean) {
  const ctrl = (a: Pt, b: Pt): Pt => ({ x: ((a.x + b.x) / 2) * 0.45, y: ((a.y + b.y) / 2) * 0.45 });
  for (const [color, wide] of [[p.background, 5], [p.text, 1.6]] as const) {
    ctx.beginPath();
    ctx.moveTo(at[0].x, at[0].y);
    for (let i = 1; i < at.length; i++) {
      const c = ctrl(at[i - 1], at[i]);
      ctx.quadraticCurveTo(c.x, c.y, at[i].x, at[i].y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = wide / k;
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.stroke();
  }
  if (still) return;
  const legs = at.length - 1;
  const run = Math.min(legs - 1e-6, (clock * 1.1) % (legs + 1));
  const leg = Math.floor(run);
  const q = along(at[leg], ctrl(at[leg], at[leg + 1]), at[leg + 1], run - leg);
  ctx.save();
  ctx.translate(q.x, q.y);
  ctx.rotate(clock * 3);
  ctx.scale(13 / k, 13 / k);
  ctx.fillStyle = p.text;
  ctx.fill(p.you, "evenodd");
  ctx.restore();
}

export type Pt = { x: number; y: number };

const GEM = outline({ kind: "poly", points: 6 });
/** A cut stone in flat facets. One after another catches the light. */
function gem(ctx: CanvasRenderingContext2D, b: Body, r: number, angle: number, faces: string[], glint: string, shard: string, gap: string, clock: number) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(angle);
  const at = (i: number, d: number): [number, number] => [Math.cos((i / 6) * TAU) * d, Math.sin((i / 6) * TAU) * d];
  const lit = Math.floor(clock * 2.2) % 13;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(...at(i, r));
    ctx.lineTo(...at(i + 1, r));
    ctx.lineTo(...at(i + 1.5, r * 0.5));
    ctx.lineTo(...at(i + 0.5, r * 0.5));
    ctx.closePath();
    ctx.fillStyle = i === lit ? glint : faces[i];
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(...at(i + 1, r));
    ctx.lineTo(...at(i + 1.5, r * 0.5));
    ctx.lineTo(...at(i + 0.5, r * 0.5));
    ctx.closePath();
    ctx.fillStyle = i === (lit + 3) % 13 ? glint : faces[(i + 1) % 6];
    ctx.fill();
  }
  ctx.beginPath();
  for (let i = 0; i < 6; i++) ctx.lineTo(...at(i + 0.5, r * 0.5));
  ctx.closePath();
  ctx.fillStyle = lit === 7 ? glint : faces[1];
  ctx.fill();
  // three shards keep it company, on the far side of a clear gap
  ctx.rotate(clock * 0.5 - angle);
  for (let i = 0; i < 3; i++) {
    ctx.rotate(TAU / 3);
    const s = r * (0.13 + 0.05 * Math.sin(clock * 2 + i * 2));
    const d = r * 1.38;
    ctx.beginPath();
    ctx.moveTo(d - s * 1.7, 0);
    ctx.lineTo(d, -s);
    ctx.lineTo(d + s * 1.7, 0);
    ctx.lineTo(d, s);
    ctx.closePath();
    ctx.strokeStyle = gap;
    ctx.lineWidth = r * 0.1;
    ctx.stroke();
    ctx.fillStyle = shard;
    ctx.fill();
  }
  ctx.restore();
}

/** Two leaves on an artist who is new this season. */
function sprout(ctx: CanvasRenderingContext2D, b: Body, r: number, clock: number, color: string, gap: string) {
  ctx.save();
  ctx.translate(b.x, b.y - r * 0.9);
  ctx.rotate(Math.sin(clock * 2.2) * 0.12);
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(side * r * 0.1, -r * 1.1, side * r * 1.1, -r * 1.15);
    ctx.quadraticCurveTo(side * r * 1.05, -r * 0.2, 0, 0);
    ctx.closePath();
    ctx.strokeStyle = gap;
    ctx.lineWidth = r * 0.22;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
}

/** Bars around whoever is playing: the sound of the computer, or a made-up beat when Canopy does not listen. */
function equalizer(ctx: CanvasRenderingContext2D, b: Body, r: number, clock: number, color: string, gap: string, still: boolean, beat: readonly number[]) {
  const n = 20;
  const heard = beat.some((v) => v > 0.01);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.beginPath();
  ctx.arc(0, 0, r * 2.9, 0, TAU);
  ctx.fillStyle = gap;
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineWidth = r * 0.2;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    // low notes at the top, high ones at the bottom, the same on both sides
    const loud = still ? 0.5 : heard ? 0.1 + 1.1 * (beat[Math.min(beat.length - 1, Math.floor((Math.min(i, n - i) / (n / 2)) * beat.length))] ?? 0) : 0.5 + 0.3 * Math.sin(clock * 7 + i * 1.9) + 0.2 * Math.sin(clock * 11.3 + i * 4.1);
    ctx.moveTo(Math.cos(a) * r * 1.45, Math.sin(a) * r * 1.45);
    ctx.lineTo(Math.cos(a) * r * (1.5 + loud * 1.1), Math.sin(a) * r * (1.5 + loud * 1.1));
  }
  ctx.stroke();
  ctx.restore();
}

/** The last plays joined up, with a star running along them from the oldest to the newest. */
function trail(ctx: CanvasRenderingContext2D, k: number, clock: number, at: Pt[], p: Palette, still: boolean) {
  if (at.length < 2) return;
  const ctrl = (a: Pt, b: Pt): Pt => ({ x: ((a.x + b.x) / 2) * 0.6, y: ((a.y + b.y) / 2) * 0.6 });
  ctx.beginPath();
  ctx.moveTo(at[0].x, at[0].y);
  for (let i = 1; i < at.length; i++) {
    const c = ctrl(at[i - 1], at[i]);
    ctx.quadraticCurveTo(c.x, c.y, at[i].x, at[i].y);
  }
  ctx.strokeStyle = p.text;
  ctx.lineWidth = Math.max(2.5, 1.5 / k);
  ctx.setLineDash([2 / k, 7 / k]);
  ctx.lineCap = "round";
  ctx.lineDashOffset = (-clock * 10) / k;
  ctx.stroke();
  ctx.setLineDash([]);
  if (still) return;
  const legs = at.length - 1;
  const run = (clock * 0.9) % (legs + 1.5); // rests at the newest before starting again
  for (let i = 0; i < 9; i++) {
    const u = Math.min(legs, Math.max(0, run - i * 0.035));
    const leg = Math.min(legs - 1, Math.floor(u));
    const q = along(at[leg], ctrl(at[leg], at[leg + 1]), at[leg + 1], u - leg);
    const size = Math.max(11, 7 / k) * (1 - i / 9);
    ctx.save();
    ctx.translate(q.x, q.y);
    ctx.scale(size, size);
    ctx.fillStyle = p.text;
    if (i) {
      ctx.beginPath();
      ctx.arc(0, 0, 0.7, 0, TAU);
      ctx.fill();
    } else {
      ctx.rotate(clock * 3);
      ctx.fill(p.you, "evenodd");
    }
    ctx.restore();
  }
}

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

const shared = (a: Box, b: Box) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

const initials = (name: string) =>
  name
    .replace(/^(the|a) /i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
