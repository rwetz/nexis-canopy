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
  image?: string | null;
  /** Their genres are still being looked up. */
  looking?: boolean;
};

export type Track = {
  id: string;
  name: string;
  /** ID and name, as credited. */
  artists: [id: string, name: string][];
  album: string;
  image: string | null;
  url: string;
};

/** What Spotify is doing right now. */
export type Playing = {
  /** False while paused. */
  on: boolean;
  kind: "track" | "episode" | "ad" | "local";
  track: Track | null;
  /** Name and artists of the listener's own file. */
  title: string | null;
  by: string | null;
  /** Milliseconds until the song ends. */
  left: number | null;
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

/** genre -> how many artists on Wikidata play it. */
export type Players = Record<string, number>;
/** artist ID -> the genre the listener put them on. */
export type Placings = Record<string, string>;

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
  /** A genre few artists anywhere play. */
  rare?: boolean;
  /** How many artists on Wikidata play this genre or a kind of it. */
  players?: number;
  /** A genre, big or small, with a single artist in this library. That artist circles it like a moon, and has it too. */
  solo?: boolean;
  /** An artist whose genres are still being looked up: it drifts on the belt outside the tree. */
  drifting?: boolean;
};

export type GenreTree = { root: string; nodes: Map<string, TreeNode> };
