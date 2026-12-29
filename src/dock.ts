// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** Where the playing card can be, and how big it is. */

export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
export const CORNERS: { id: Corner; label: string }[] = [
  { id: "top-left", label: "Top left" },
  { id: "top-right", label: "Top right" },
  { id: "bottom-left", label: "Bottom left" },
  { id: "bottom-right", label: "Bottom right" },
];
export type Dock = { corner: Corner; compact: boolean; shown: boolean; listen: boolean };
export const DOCK: Dock = { corner: "top-right", compact: false, shown: true, listen: true };
/** In rem, so the card follows the interface size. */
export const CARD = { width: 17, height: 17.5, small: { width: 15, height: 4 } };
