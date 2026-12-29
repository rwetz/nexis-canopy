# Canopy

A Nexis-family desktop app: Tauri v2 + React 19 + Tailwind v4 on
[@nexis/design](https://github.com/rwetz/nexis-design), started from the
`canvas` template. Plugins wired: store,opener.

**Read [docs/SCOPE.md](docs/SCOPE.md) first**: what is in, what is out, and the
Spotify limits that shaped it. Never ask for, paste or log real Spotify
responses in an agent session (Spotify's terms forbid it): work from
`src/data/sample-library.json`.

Read these before changing UI, in this order. They are in the installed package:

1. `node_modules/@nexis/design/AGENTS.md`: the rules (§2) and the API cheat
   sheet (§3, compile-checked: copy prop names from it).
2. `node_modules/@nexis/design/docs/RULES.md`: numbered rules, layout
   patterns, which overlay to use, the control for each idea, sizes to check.
3. `node_modules/@nexis/design/docs/BACKEND.md`: Rust commands, plugins,
   capabilities, persistence, long jobs.
4. `node_modules/@nexis/design/docs/BRANDING.md`: confirm the icon background
   and heptagram color with the user. Keep `AppLogo` as the shared mark
   and reuse the background and color in `assets/banner.svg`.

In short: colours only from tokens, one accent (`brand`), icons only via
`<Icon name>`, Inter only, sizes from the type list, selection is neutral,
every action in the `CommandPalette`, no emoji, no em dashes in text, window
and backend APIs only behind `IN_TAURI` (use `src/backend.ts`).

## Layout of this app

- `src/App.tsx`: the shell, the stage, the details card, settings, welcome.
- `src/music/`: `tree.ts` (artists to tree), `layout.ts` (tree to positions),
  `motion.ts` (springs), `paint.ts` (one frame). The first two are pure and
  tested; put logic there, not in the component. `spelling.ts` matches genre
  names between sources; `shapes.ts` and `sky.ts` draw the silhouettes and stars.
  Fills are flat solid colours: no gradients, no glows, except on stars (`sky.ts`).
  `trunks.ts` is how each family moves; `seasons.ts` the film (pure, tested);
  `sound.ts` the computer's loudness on springs.
- `src/Card.tsx`: the playing card, its states (`faceOf`), dragging and the wave.
  `src/dock.ts` holds its corners and sizes; `App.tsx` moves the rest around it.
- `src/Seasons.tsx`, `src/Playlist.tsx`: the growth films; a playlist from a branch.
- `src/Layers.tsx`: what can be laid over the tree, the strip above the toolbar, the
  playlist picker. `src/music/shelf.ts` (pure, tested) has the logic: years, decades, podcasts.
- `src/songs.ts`, `src/keep.ts`, `src/picture.ts`: play a branch; save and follow; a cover.
  Anything that changes Spotify runs only from a button that says so.
- `src/music/covers.ts`: albums around an artist. Never crop or draw on a cover.
- `src/music/pictures.ts`: artist photos up close, whole like the covers.
- `src/music/guess.ts`: a genre for artists nobody tagged, from the company they keep.
- `src/music/notes.ts`, `src/data/notes.json`: what the listener said about artists nobody tagged.
- `src/bounce.tsx` and the end of `src/styles.css`: the one springy feel. Use `Pop`
  for anything that opens over the canvas.
- `src/Panels.tsx`: details card, finds, world picker.
- `src/worlds/worlds.ts`: the backgrounds. A new one is a painter there and a row in
  `src/data/worlds.json`; keep it flat and quieter than the genres.
- `src/Spotify.tsx`: the connect dialog, settings rows, and the genre fill loop.
- `src/data/`: `taxonomy.json` is generated (`pnpm taxonomy`, do not edit);
  `families.json` holds the top-level genres with their colours and shapes, which are
  content colours, not theme tokens.
- `src/backend.ts`: the one door to Rust. `call("command", args, fallback)`.
  Works in a browser (returns the fallback) so headless checks still run.
- `src/AppLogo.tsx`: the shared Nexis heptagram in chrome.
- `src-tauri/src/spotify.rs`, `genres.rs`: sign-in, tokens, top artists, genre
  lookup; `player.rs`, `shelf.rs`: playback, and what the listener keeps. No Tauri types; `spotify_test.rs` runs them against a fake server.
- `src-tauri/src/genius.rs`: the last source, with the listener's own token. Never scrape it
  and never bring its real answers into an agent session (its terms).
- `src-tauri/src/sound.rs`: loudness of the default speakers in eight bands (Windows).
- `src-tauri/src/commands.rs`: Rust commands. A new one is three edits: the
  fn with `#[tauri::command]`, its name in `generate_handler![…]` in
  `lib.rs`, and a `call("name")` in the frontend.
- `src-tauri/capabilities/default.json`: what the window may do. A new
  plugin is four edits (npm dep, Cargo dep, `.plugin(…)` in lib.rs, a
  permission here). `pnpm check` fails if one is missing.

## Definition of done

```bash
pnpm verify      # nexis-design-check (rules + Tauri wiring), tests, tsc, vite build
```

Then run it and look: `pnpm dev` in a browser (headless screenshots work, the
backend returns its fallbacks) or `pnpm tauri dev`. With `pnpm dev` running,
`pnpm look` opens it at 1024x768 up to 3840x2160, dark and light, and reports
console errors, sideways scroll, clipped text, small targets and unnamed
controls; open its screenshots too. Then every screen on one other theme and
high contrast.
Every list has a loading, an empty and an error state. Report what you
verified by looking and what you could not (native chrome per OS, the Rust
build without WebKitGTK).

First run: `pnpm install && pnpm tauri icon src-tauri/icons/icon.png && pnpm tauri dev`.

`@nexis/design` is a `file:` copy of the sibling checkout until the release
with `CanvasStage` is out: run `pnpm install --force` after changing it, then
move to the release range.
