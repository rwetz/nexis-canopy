<p align="center">
  <img src="assets/banner.svg" alt="Canopy logo" width="500">
</p>

<h1 align="center">Canopy</h1>

<p align="center">Your most-played music as a tree of genres you can fly through. Part of the <a href="https://github.com/rwetz/nexis-design">Nexis</a> family.</p>

<p align="center">
  <img src="docs/main.png" alt="A tree of genres over a dark background: a heptagram in the middle, Rock, Electronic, Hip-hop and others branching out in bright shapes, rare genres as crystals, and genres with one artist circled by a moon">
</p>

**Status:** early. It opens on a sample library, and connecting Spotify is
built but new. See [the scope](docs/SCOPE.md).

## Features

- A radial genre tree: broad genres around you, smaller ones branching off, artists at the ends
- Rare genres are crystals, and a genre with only one artist has that artist as a moon; Finds lists them all
- Three worlds to grow in: deep space, growth rings and a spinning record
- A playing card with your picture, the song and a line that moves with your computer's sound (Windows); drag it to any corner
- Every genre moves the way it sounds: slow waves for jazz, a jagged line for hip-hop
- Seasons plays your year as a film: what grew, and what fell away
- Play, pause, skip and seek from the card, or play and queue a whole branch
- Turn any branch into a private playlist, with a picture of the branch as its cover
- See the path through your next songs, and fly along with the music
- Bring back forgotten artists: saved or followed, no longer played, as faded leaves
- Watch your library grow year by year, or colour the tree by decade
- Grow a tree from one of your playlists, and a small one from your podcasts
- Zoom in on an artist until their albums stand around them
- Drag an artist to another genre if it is in the wrong place
- Every genre explained by Wikipedia, with the genres next door you do not have yet
- Zoom in to reveal smaller genres, then artists; double-click to fly to a branch
- Drag any branch and it trails its artists, then springs home
- Every family has its own colour and shape, and the stars are small heptagrams when you zoom all the way in
- Compare the last 4 weeks, 6 months and year: the tree glides from one to the next
- Find any genre or artist from the command palette

## Install

### Download

Get the Windows installer from the [latest release](https://github.com/rwetz/nexis-canopy/releases/latest).
It is not code-signed yet, so Windows may warn before you open it. Nexis Hub can
install and update it for you.

### From source

You need Node 22+, pnpm and Rust.

```bash
pnpm install
pnpm tauri dev
```

## Connect Spotify

You need Spotify Premium, and one free app of your own in Spotify's dashboard.

1. In the [Spotify dashboard](https://developer.spotify.com/dashboard), create an app. Pick Web API if it asks.
2. Add `http://127.0.0.1:8000/callback` under Redirect URIs.
3. In Canopy, choose Connect Spotify and paste the app's client ID (not the secret).

To let a friend use your app entry (up to five people), add them under User
Management there. Your sign-in stays in your system's keychain. Genres come from
Wikidata, MusicBrainz and ListenBrainz, which see artist IDs, and for small artists
their name, but never your account. Disconnect deletes
everything but the client ID, so you never have to paste it again.

For small artists nobody has tagged, you can also add a free
[Genius](https://genius.com/api-clients) access token in Settings. It is optional
and for personal use only.

## Development

| Command | |
|---|---|
| `pnpm dev` | The UI in a browser at http://localhost:1732 (Tauri APIs off) |
| `pnpm tauri dev` | The desktop app |
| `pnpm test` | Tests for the tree and layout |
| `cargo test` in `src-tauri` | Sign-in and genre lookup against a fake Spotify |
| `pnpm taxonomy` | Rebuild the genre hierarchy from Wikidata |
| `pnpm build` | Typecheck and bundle |
| `pnpm icons` | Regenerate the app icons from `src-tauri/icons/icon.png` |

## Keys

| Keys | |
|---|---|
| <kbd>←</kbd> <kbd>↑</kbd> <kbd>→</kbd> <kbd>↓</kbd> | Move around the tree |
| <kbd>+</kbd> <kbd>-</kbd> | Zoom |
| <kbd>0</kbd> | Show the whole tree |
| <kbd>Esc</kbd> | Clear the selection |
| <kbd>Ctrl</kbd>+<kbd>,</kbd> | Settings |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> | Command palette |

## License

Not chosen yet. Genre data in `src/data/taxonomy.json` and `players.json` is from [Wikidata](https://www.wikidata.org) (CC0).

---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/heptagram-white.svg">
    <img src="docs/brand/heptagram-black.svg" alt="heptagram" width="48">
  </picture>
</p>
