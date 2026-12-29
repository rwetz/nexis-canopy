// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** Artists' own pictures, fetched once somebody is close enough to see them. */

import type { Artist } from "./types";

/** Looked up at the same time: a glance across a big genre should not flood Spotify. */
const AT_ONCE = 3;
const RETRY = 30_000;
const GROW = 260;

/** Longest side of the copy that is drawn while an artist is small. */
const SMALL = 128;

type Picture = { image: HTMLImageElement | null; small?: HTMLCanvasElement; since: number };

/** Shrinking a whole photo for every artist in every frame is slow, so it happens once. */
function shrink(image: HTMLImageElement) {
  const by = Math.min(1, SMALL / Math.max(image.naturalWidth, image.naturalHeight));
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.round(image.naturalWidth * by));
  small.height = Math.max(1, Math.round(image.naturalHeight * by));
  const ctx = small.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, small.width, small.height);
  return small;
}

export class Pictures {
  private known = new Map<string, Picture | "asked">();
  private asking = 0;
  private until = 0;

  constructor(
    /** For artists that came without a picture. */
    private find: (artist: string) => Promise<string | null>,
    private redraw: () => void,
  ) {}

  /** `side` is its longest side in screen pixels. The picture and how far it has popped in, or nothing while there is none. Calling this is what asks for it. */
  of(artist: Artist, side: number, still: boolean): { image: CanvasImageSource; ratio: number; size: number } | null {
    const have = this.known.get(artist.id);
    if (!have) this.ask(artist);
    if (!have || have === "asked" || !have.image) return null;
    const now = performance.now();
    have.since ||= now;
    const t = still ? 1 : Math.min(1, (now - have.since) / GROW);
    if (t < 1) this.until = have.since + GROW;
    const { naturalWidth: w, naturalHeight: h } = have.image;
    return { image: side <= SMALL ? (have.small ??= shrink(have.image)) : have.image, ratio: w / h, size: t === 1 ? 1 : 1 - (1 - t) ** 3 + 0.2 * Math.sin(t * Math.PI) * t };
  }

  /** True while one is still popping in. */
  get growing() {
    return performance.now() < this.until;
  }

  private ask({ id, image }: Artist) {
    if (image) return this.show(id, image);
    if (this.asking >= AT_ONCE) return; // the next frame asks again
    this.asking++;
    this.known.set(id, "asked");
    this.find(id)
      .then(
        (url) => (url ? this.show(id, url) : void this.known.set(id, { image: null, since: 0 })),
        () => void setTimeout(() => this.known.delete(id), RETRY),
      )
      .finally(() => {
        this.asking--;
        this.redraw();
      });
  }

  private show(id: string, url: string) {
    this.known.set(id, "asked");
    const image = new Image();
    image.onload = () => {
      this.known.set(id, { image, since: 0 });
      this.redraw();
    };
    image.onerror = () => this.known.set(id, { image: null, since: 0 });
    image.src = url;
  }
}
