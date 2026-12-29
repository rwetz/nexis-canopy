// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * One more level: close to an artist, their albums stand around them as small
 * covers. Whole, unmarked and leading back to Spotify, as its rules ask.
 */

import type { StageFrame } from "@nexis/design";
import type { Motion } from "./motion";
import type { Album, GenreTree } from "./types";

/** How big an artist is on screen, in pixels, when its albums show: the one you picked, and any other. */
const NEAR = 30;
const NEAR_OTHER = 58;
const PATIENCE = 0.35;
/** In artist radii: how far out the covers stand, how big they are, and the clearing around it all. */
const RING = 3.4;
const SIDE = 1.3;
export const CLEARING = 4.6;

type Cover = Album & { picture: HTMLImageElement | null };
export type Spot = { id: string; cover: Cover; x: number; y: number; side: number };

export class Covers {
  private at: string | null = null;
  private waited = 0;
  private known = new Map<string, Cover[] | "asked">();
  private grown = 0;
  /** The cover under the pointer. */
  hover: string | null = null;

  constructor(
    private load: (artist: string) => Promise<Album[]>,
    private redraw: () => void,
  ) {}

  /** Decide whose albums to show. True while something is still growing. */
  step(tree: GenreTree, motion: Motion, { camera, width, height, dt, reducedMotion }: StageFrame, chosen: string | null): boolean {
    let best: string | null = null;
    let least = Infinity;
    for (const n of tree.nodes.values()) {
      if (n.kind !== "artist" || n.drifting) continue;
      const b = motion.bodies.get(n.id);
      if (!b || b.r * camera.k < (n.id === chosen ? NEAR : NEAR_OTHER)) continue;
      const x = Math.abs(b.x - camera.x) * camera.k;
      const y = Math.abs(b.y - camera.y) * camera.k;
      if (x > width * 0.42 || y > height * 0.42) continue;
      const d = n.id === chosen ? 0 : Math.hypot(x, y);
      if (d < least) [best, least] = [n.id, d];
    }
    if (best !== this.at) {
      this.at = best;
      this.waited = this.grown = 0;
      this.hover = null;
    }
    if (!best) return false;
    const artist = best.slice("artist:".length);
    const have = this.known.get(artist);
    if (!have) {
      // not for everybody the view only passes on its way
      this.waited += dt;
      if (this.waited > PATIENCE) this.ask(artist);
      return true;
    }
    if (have === "asked" || this.grown >= 1) return false;
    this.grown = reducedMotion ? 1 : Math.min(1, this.grown + dt / 0.7);
    return true;
  }

  private ask(artist: string) {
    this.known.set(artist, "asked");
    this.load(artist).then(
      (albums) => {
        this.known.set(
          artist,
          albums.map((a) => {
            if (!a.image) return { ...a, picture: null };
            const picture = new Image();
            picture.onload = this.redraw;
            picture.src = a.image;
            return { ...a, picture };
          }),
        );
        this.redraw();
      },
      () => this.known.set(artist, []), // the details card says what went wrong
    );
  }

  /** The covers now on screen. */
  spots(motion: Motion): Spot[] {
    const all = this.at && this.known.get(this.at.slice("artist:".length));
    const b = this.at ? motion.bodies.get(this.at) : undefined;
    if (!all || all === "asked" || !b) return [];
    const each = Math.PI * 2 * (1 / Math.max(6, all.length));
    return all.map((cover, i) => {
      // one after another, a little past their size and back
      const t = Math.min(1, Math.max(0, this.grown * 1.9 - i * 0.09));
      const size = t === 1 ? 1 : 1 - (1 - t) ** 3 + 0.22 * Math.sin(t * Math.PI) * t;
      const angle = -Math.PI / 2 + i * each;
      const far = b.r * RING * (0.6 + 0.4 * Math.min(1, size));
      const side = b.r * SIDE * size * (this.hover === `album:${cover.id}` ? 1.14 : 1);
      return { id: `album:${cover.id}`, cover, x: b.x + Math.cos(angle) * far, y: b.y + Math.sin(angle) * far, side };
    });
  }

  get artist() {
    return this.at;
  }

  hit(motion: Motion, p: { x: number; y: number }): Spot | null {
    return this.spots(motion).find((s) => Math.abs(p.x - s.x) < s.side / 2 && Math.abs(p.y - s.y) < s.side / 2) ?? null;
  }
}
