// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** What a source of listening data hands the app. Spotify gives order, never play counts, so rank is all there is. */
export type TimeRange = "short_term" | "medium_term" | "long_term";

export type Artist = {
  id: string;
  name: string;
  /** Genre names in any spelling: `spelling.ts` matches them to the taxonomy. */
  genres: string[];
  /** The artist's page on Spotify. Absent in the sample. */
  url?: string;
};

export type Library = {
  source: "sample" | "spotify";
  /** Most listened first. */
  artists: Artist[];
  /** Artists whose genres are still being looked up. */
  waiting: number;
};

/** `points` around the edge. `cut` is how deep it goes in: an inner radius for a star, a wave height for petals. */
export type Shape = { kind: "poly"; points: number } | { kind: "star" | "petal"; points: number; cut: number };
export type Family = { id: string; label: string; color: string; shape: Shape; roots: string[] };
/** genre -> the broader genres it is a kind of. Has no loops. */
export type Taxonomy = Record<string, string[]>;

export type TreeNode = {
  /** Stable across time ranges, so a node keeps its identity and glides. */
  id: string;
  kind: "you" | "family" | "genre" | "artist";
  label: string;
  /** The node's share of the whole tree, 0 to 1. */
  share: number;
  family: Family | null;
  parent: string | null;
  children: string[];
  depth: number;
  artist?: Artist & { rank: number };
  /** An artist's other genres that are also in the tree. */
  also: string[];
};

export type GenreTree = { root: string; nodes: Map<string, TreeNode> };
