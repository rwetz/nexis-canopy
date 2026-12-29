// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Canopy                              ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** What a source of listening data hands the app. Spotify gives order, never play counts, so rank is all there is. */
export type TimeRange = "short_term" | "medium_term" | "long_term";

/** What is known about an artist's genres. */
export type Genres = {
  /** Genre names in any spelling: `spelling.ts` matches them to the taxonomy. */
  genres: string[];
  /** How well each of `genres` fits, 1 for the best. Absent: all the same. */
  votes?: number[];
  /** With no genres of their own: those of each artist they keep company with, for a guess. */
  near?: string[][];
  /** Where they are from, in lower case. */
  area?: string | null;
};

export type Artist = Genres & {
  id: string;
  name: string;
  /** The artist's page on Spotify. Absent in the sample. */
  url?: string;
  image?: string | null;
  /** Their genres are still being looked up. */
  looking?: boolean;
  /** Kept in Spotify, but no longer among the most played. */
  faded?: true;
};

export type Track = {
  id: string;
  name: string;
  /** ID and name, as credited. */
  artists: [id: string, name: string][];
  album: string;
  image: string | null;
  url: string;
  /** When it came out. */
  year?: number | null;
};

/** What the listener keeps in Spotify. */
export type Shelf = {
  /** Newest first. `added` is a day, as in "2021-03-09". */
  songs: (Track & { added: string })[];
  /** IDs of the artists they follow. */
  followed: string[];
  /** Older songs that were not read. */
  cut: number;
};
export type Album = { id: string; name: string; image: string | null; year: number | null; url: string };
export type Show = { id: string; name: string; image: string | null; url: string };
export type PlaylistInfo = { id: string; name: string; image: string | null; songs: number | null };

/** What Spotify is doing right now. */
export type Playing = {
  /** False while paused. */
  on: boolean;
  kind: "track" | "episode" | "ad" | "local";
  track: Track | null;
  /** Name and artists of the listener's own file. */
  title: string | null;
  by: string | null;
  /** How far in it is and how long it is, in milliseconds. */
  at: number | null;
  length: number | null;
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
  kind: "you" | "family" | "genre" | "artist" | "show";
  label: string;
  /** The node's share of the whole tree, 0 to 1. */
  share: number;
  family: Family | null;
  parent: string | null;
  children: string[];
  depth: number;
  artist?: Artist & { rank: number };
  /** A podcast on the side tree. */
  show?: Show;
  /** Kept but no longer played, or a genre with nobody else on it. */
  faded?: true;
  /** An artist's other genres that are also in the tree. */
  also: string[];
  /** A genre few artists anywhere play. */
  rare?: boolean;
  /** How many artists on Wikidata play this genre or a kind of it. */
  players?: number;
  /** A genre, big or small, with a single artist in this library. That artist circles it like a moon, and has it too. */
  solo?: boolean;
  /** Nobody wrote down a genre for this artist: placed by the company they keep. */
  guessed?: true;
  /** An artist whose genres are still being looked up: it drifts on the belt outside the tree. */
  drifting?: boolean;
};

/** `side` is the middle of a small tree of its own, next to the big one. */
export type GenreTree = { root: string; side?: string; nodes: Map<string, TreeNode> };
