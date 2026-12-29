// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** The flat shapes and solid colours of the galaxy. */

import type { Shape } from "./types";

type Rgb = [number, number, number];

/** Any CSS colour as numbers. Theme tokens come as oklch, so the browser does the reading. */
export function toRgb(css: string): Rgb {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as Rgb;
export const css = ([r, g, b]: Rgb) => `rgb(${r} ${g} ${b})`;
/** 0 dark to 1 light, as the eye sees it. */
export const light = ([r, g, b]: Rgb) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;

const TAU = Math.PI * 2;

/** A shape of radius 1 around 0,0, its first point up. */
export function outline(shape: Shape): Path2D {
  const path = new Path2D();
  const { points: n } = shape;
  const at = (i: number, turn: number, r: number) => {
    const a = turn * TAU - Math.PI / 2;
    path[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
  };
  if (shape.kind === "poly") for (let i = 0; i < n; i++) at(i, i / n, 1);
  else if (shape.kind === "star") for (let i = 0; i < n * 2; i++) at(i, i / (n * 2), i % 2 ? shape.cut : 1);
  else for (let i = 0; i < n * 16; i++) at(i, i / (n * 16), 1 - shape.cut + shape.cut * Math.cos((i / 16) * TAU));
  path.closePath();
  return path;
}

/** The Nexis heptagram, the same path as `NexisMark` in @nexis/design, scaled to radius 1. */
const MARK =
  "M324.54 100.98l187.45 90.3l187.38-90.27c7.11 29.43 13.57 58.99 20.3 88.5L741.9 287l-75.91-36.61c-4.02-1.94-4.08-6.89-5.02-11.08c-2.07-9.24-6.17-32-9.57-39.41L512 267.05L372.61 199.9c-5.19 11.35-7.76 35.71-12.3 49.39l-78.22 37.72Zm93.2 135.83l78.63 37.88L197.42 418.71L229 458.36l-19.44 85.05L90.71 394.35Zm188.48 .01L933.29 394.35L814.4 543.47l-19.37-85.13l31.55-39.64L527.63 274.71ZM332.84 368.27c-.08 5.31-.84 6.49-1.94 11.08c-5.59 23.3-10.57 46.82-15.91 70.17L259.67 691.77l50.68 .01l54.53 68.39l-190.63-.01l63.04-276.9c2.58-11.34 5.24-22.72 7.82-34.08c2.94-12.97 7.85-30.35 9.47-43.02c5.86-2.5 11.61-5.34 17.29-8.17c19.59-9.75 42.22-19.07 60.97-29.72Zm358.32 .34l78.22 37.7c1.99 13.53 6.73 30.98 9.89 44.72c22.06 95.8 42.9 191.96 65.69 287.61c.58 2.44 4.06 16.35 4.06 17.7c0 2.98 1.33 3.82-3.14 3.82l-186.76 .01l54.53-68.39h51.31c-2.71-6.83-3.84-14.24-5.54-21.36c-23.09-96.78-43.14-194.23-66.3-290.98c-1.07-4.46-1.82-5.7-1.96-10.83ZM305.56 554.38L511.99 813.32L718.38 554.46c3.56 8.31 8.23 33.2 10.55 43.46c2.29 10.15 6.11 32.06 9.72 40.58L512 922.8L285.28 638.42c3.39-7.59 8.4-33.47 10.59-43.13c2.47-10.93 5.88-31.38 9.69-40.91Zm127.02 137.4H591.44l-54.53 68.38H487.08Z";
export const heptagram = () => {
  const path = new Path2D();
  path.addPath(new Path2D(MARK), new DOMMatrix().scale(1 / 440).translate(-512, -512));
  return path;
};
/** Seven points joined every `skip` steps, as a band `w` wide. With `evenodd` the crossings stay open. */
function lines(skip: number, w: number, r = 1): Path2D {
  const path = new Path2D();
  const at = (i: number) => {
    const a = ((i * skip) / 7) * TAU - Math.PI / 2;
    return [Math.cos(a), Math.sin(a)];
  };
  // the outer and inner edge of the band: the same star at two sizes
  const depth = Math.cos((skip * Math.PI) / 7);
  for (const size of [r, r * (1 - w / depth)]) {
    for (let i = 0; i < 7; i++) {
      const [x, y] = at(i);
      path[i ? "lineTo" : "moveTo"](x * size, y * size);
    }
    path.closePath();
  }
  return path;
}
/** The versions a star can be: the woven mark, both seven-point stars drawn in line, a sharp and a soft solid one, and a star inside a star. */
export const heptagrams = (): Path2D[] => {
  const cut = outline({ kind: "star", points: 7, cut: 0.4 });
  const nested = outline({ kind: "star", points: 7, cut: 0.66 });
  nested.addPath(outline({ kind: "star", points: 7, cut: 0.66 }), new DOMMatrix().scale(0.72));
  nested.addPath(outline({ kind: "star", points: 7, cut: 0.4 }), new DOMMatrix().scale(0.46).rotate(180 / 7));
  return [heptagram(), lines(2, 0.09), lines(3, 0.05), cut, heptagram(), nested];
};
/** Its plain silhouette, for when the weave would be a blur. */
export const heptagramFar = () => outline({ kind: "star", points: 7, cut: 0.62 });
