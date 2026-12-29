// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * Springs between where nodes are and where the layout wants them. A branch
 * follows its parent a little late, so dragging a genre trails its artists;
 * let go and it all swings home. Mutable on purpose: it runs every frame.
 */

import type { Point } from "@nexis/design";
import { orbitOf, type Placed } from "./layout";
import type { GenreTree } from "./types";

/** `pop` is the extra size of a node that was just touched, as a part of `r`, with its own spring. */
export type Body = { x: number; y: number; vx: number; vy: number; r: number; vr: number; pop: number; vpop: number };
/** A node that left the tree: it falls like a leaf. */
export type Leaf = { x: number; y: number; vx: number; vy: number; r: number; family: string; angle: number; age: number };
/** A ring running outward from a click, `age` in seconds. */
export type Wave = { x: number; y: number; age: number; id: string };

const STIFFNESS = 95;
const DAMPING = 13; // under critical (about 19.5): one soft overshoot
const REST = 0.08;
const POP = 0.16;
export const WAVE_LIFE = 0.9;
export const LEAF_LIFE = 1.5;

export class Motion {
  readonly bodies = new Map<string, Body>();
  private order: string[] = [];
  private tree: GenreTree | null = null;
  private home = new Map<string, Placed>();
  readonly waves: Wave[] = [];
  readonly leaves: Leaf[] = [];
  /** Seconds of movement so far. Stops while the picture is still, so nothing jumps when it resumes. */
  clock = 0;
  /** Moons and the waiting belt only move while this is on. */
  turning = false;
  private turn = 0;
  /** The genre a dragged artist would land on. */
  drop: string | null = null;
  /** The node under the pointer: it swells. */
  hover: string | null = null;
  private held: { id: string; dx: number; dy: number; at: Point } | null = null;

  /** Take a new tree. Known nodes glide from where they are; new ones grow out of their parent. */
  setTarget(tree: GenreTree, home: Map<string, Placed>) {
    const old = this.tree;
    this.tree = tree;
    this.home = home;
    this.order = [];
    const walk = (id: string) => {
      this.order.push(id);
      const n = tree.nodes.get(id)!;
      if (!this.bodies.has(id)) {
        const from = n.parent ? this.bodies.get(n.parent) : undefined;
        this.bodies.set(id, { x: from?.x ?? 0, y: from?.y ?? 0, vx: 0, vy: 0, r: 0, vr: 0, pop: 0, vpop: 0 });
      }
      n.children.forEach(walk);
    };
    walk(tree.root);
    if (tree.side) walk(tree.side);
    for (const [id, b] of this.bodies) {
      if (tree.nodes.has(id)) continue;
      if (this.leaves.length < 120) this.leaves.push({ x: b.x, y: b.y, vx: b.vx * 0.3 + Math.sin(b.y) * 60, vy: b.vy * 0.3 - 90, r: b.r, family: old?.nodes.get(id)?.family?.id ?? "other", angle: b.x, age: 0 });
      this.bodies.delete(id);
    }
    if (this.held && !tree.nodes.has(this.held.id)) this.held = null;
  }

  grab(id: string, at: Point) {
    const b = this.bodies.get(id);
    if (b) this.held = { id, dx: b.x - at.x, dy: b.y - at.y, at };
  }
  drag(at: Point) {
    if (this.held) this.held.at = at;
  }
  release() {
    this.held = null;
    this.drop = null;
  }

  /** A click: a ring runs out from the node and knocks its neighbours outward. */
  ripple(id: string) {
    const from = this.bodies.get(id);
    if (!from) return;
    this.waves.push({ x: from.x, y: from.y, age: 0, id });
    from.vpop += 4;
    for (const [other, b] of this.bodies) {
      const dx = b.x - from.x;
      const dy = b.y - from.y;
      const d = Math.hypot(dx, dy);
      if (other === id || other === this.tree?.root || d > 700) continue;
      const push = 420 * (1 - d / 700) ** 2;
      b.vx += (dx / d) * push;
      b.vy += (dy / d) * push;
    }
  }

  /** Advance by `dt` seconds. True while anything still moves. */
  step(dt: number, instant: boolean): boolean {
    if (!this.tree) return false;
    this.clock += dt;
    if (this.turning && !instant) this.turn += dt;
    for (const w of this.waves) w.age += dt;
    while (this.waves.length && (instant || this.waves[0].age > WAVE_LIFE)) this.waves.shift();
    for (const l of this.leaves) {
      l.age += dt;
      l.vy += 520 * dt;
      l.x += (l.vx + Math.sin(l.age * 7 + l.angle) * 90) * dt; // side to side on the way down
      l.y += l.vy * dt;
    }
    while (this.leaves.length && (instant || this.leaves[0].age > LEAF_LIFE)) this.leaves.shift();
    let moving = this.waves.length + this.leaves.length > 0;
    // two half steps keep the springs stable at 30 fps
    for (let i = 0; i < 2; i++) moving = this.advance(dt / 2, instant) || moving;
    return moving;
  }

  private advance(dt: number, instant: boolean): boolean {
    let moving = false;
    for (const id of this.order) {
      const b = this.bodies.get(id)!;
      const h = this.home.get(id)!;
      const swell = id === this.drop ? POP * 2 : id === this.hover || id === this.held?.id ? POP : 0;
      if (instant) b.pop = swell;
      else if (Math.abs(swell - b.pop) > 0.002 || Math.abs(b.vpop) > 0.02) {
        b.vpop += ((swell - b.pop) * 320 - b.vpop * 16) * dt;
        b.pop += b.vpop * dt;
        moving = true;
      }
      if (this.held?.id === id) {
        b.x = this.held.at.x + this.held.dx;
        b.y = this.held.at.y + this.held.dy;
        b.vx = b.vy = 0;
        b.r = h.r;
        continue;
      }
      const parent = this.tree!.nodes.get(id)!.parent;
      const pb = parent ? this.bodies.get(parent)! : null;
      const ph = parent ? this.home.get(parent)! : null;
      const n = this.tree!.nodes.get(id)!;
      let tx = h.x + (pb && ph ? (pb.x - ph.x) * 0.9 : 0);
      let ty = h.y + (pb && ph ? (pb.y - ph.y) * 0.9 : 0);
      if (n.drifting) {
        const far = Math.hypot(h.x, h.y);
        const a = h.angle + this.turn * 0.025;
        tx = Math.cos(a) * far;
        ty = Math.sin(a) * far;
      } else if (n.solo && n.kind === "artist" && pb && ph) {
        const a = h.angle + this.turn * 0.55;
        const far = orbitOf(ph.r, h.r);
        tx = pb.x + Math.cos(a) * far;
        ty = pb.y + Math.sin(a) * far;
      }
      if (instant) {
        b.x = tx;
        b.y = ty;
        b.r = h.r;
        b.vx = b.vy = 0;
        continue;
      }
      b.vx += ((tx - b.x) * STIFFNESS - b.vx * DAMPING) * dt;
      b.vy += ((ty - b.y) * STIFFNESS - b.vy * DAMPING) * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vr += ((h.r - b.r) * 210 - b.vr * 15) * dt; // sizes spring too: a new node pops out past its size
      b.r = Math.max(0, b.r + b.vr * dt);
      if (Math.abs(tx - b.x) + Math.abs(ty - b.y) + Math.abs(h.r - b.r) < REST && Math.abs(b.vx) + Math.abs(b.vy) + Math.abs(b.vr) < REST * 10) {
        b.x = tx;
        b.y = ty;
        b.r = h.r;
        b.vx = b.vy = b.vr = 0;
      } else moving = true;
    }
    return moving;
  }
}
