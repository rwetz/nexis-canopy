# Canopy: scope

Your most-played music as a tree of genres you can fly through. You sit in the
middle, broad genres branch around you, smaller genres branch off those, and
the artists you play hang at the ends.

It answers one question: **what does my taste look like, and how is it
changing?** Anything that does not help answer that is out.

## What Spotify gives us (checked 2026-12-28)

These facts shaped the design.

| Fact | What it means here |
|---|---|
| The free "Personal" tier no longer has `genres` on artists. The [OpenAPI schema](https://developer.spotify.com/reference/web-api/open-api-schema-personal.yaml) lists only links, id, images, name, type and uri. | Genres must come from somewhere else (below). This is the biggest change to the original idea. |
| `GET /me/top/artists` gives an order, not play counts, for about 4 weeks, 6 months or 1 year, 50 at a time. Scope: `user-top-read`. | Size comes from rank. The app never claims minutes or plays. |
| Still there: top tracks, recently played (50), currently playing, pictures, playlists. Gone: popularity, followers, an artist's top tracks. Not listed any more: related artists, recommendations, audio features. | Now playing and last plays use two more scopes. "Next door" genres come from Wikidata, not from Spotify. |
| The app's owner needs Spotify Premium, and a Personal app allows the owner plus five people. | A personal tool. Anyone else brings their own client ID. |
| Sign-in for desktop is PKCE with a loopback address: `http://127.0.0.1:<port>/callback`, never `localhost`. The dashboard wants a port; sign-in may then use any port with the same path. | Register `http://127.0.0.1:8000/callback`. The app picks a free port each time. No client secret. |
| A sign-in lasts 180 days, and each refresh token works once. | The newest token is always saved, and an ended sign-in shows one "Sign in again" button. |
| `429` with `"reason": "QUOTA_EXCEEDED"` is a quota, without it a rate limit. Both send `Retry-After`. | Two different messages to the user, and no retry loop on a quota. |

### Policy points, and what the app does about them

From the [Developer Policy](https://developer.spotify.com/policy) and
[Terms](https://developer.spotify.com/terms). This is a plain reading, not
legal advice.

- **Analysis.** The policy says not to analyze Spotify content to create "new
  or derived listenership metrics". So the "Share of tree" percentage shows
  for the sample only; Spotify data shows rank and size.
- **Storage.** Artist lists live in memory only. On disk: genres by artist ID
  (from Wikidata and MusicBrainz) for 30 days. In the keychain: the sign-in,
  client ID and display name. Disconnect deletes all of it. So no long-term
  listening history.
- **Attribution.** "Data from Spotify" on screen, and "Open in Spotify" on each
  artist. The official Spotify mark is still to do (milestone 2).
- **AI tools.** Do not paste real Spotify responses into an AI coding session.
  Agents work from the bundled sample only.

## Where genres come from

| Source | Used for | Notes |
|---|---|---|
| Wikidata, bundled | Which genre belongs to which (5,144 genres), and how many artists play each | CC0. Rebuilt by hand with `pnpm taxonomy`; never fetched at runtime. |
| Wikidata, live | An artist's genres, by Spotify artist ID (P1902), 50 at a time | Names shared by all languages sit under `mul`, not `en`: "punk rock" is one. |
| MusicBrainz, live | The same 50 artists again: ID to its own ID in one request, then listeners' tags in one more | Everybody is asked about, also those Wikidata answered: its answer may be useless ("popular music"). |
| MusicBrainz releases | An artist nobody tagged | One request each: the genres their releases have in common. |
| The name itself | A genre on no list | `HEADS` in `spelling.ts`: "desert trap" is a trap. |
| You | Anything still wrong | Drag an artist to a genre, or pick one in the details card. |

Lookups send artist IDs, never names and never your account. Opening a genre's
details sends the genre's name to Wikipedia.

**Why so many landed on Elsewhere** (measured 2026-12-28 on public data):
MusicBrainz turned down 17 of 29 requests and the app gave up after 3 tries;
10% of genre uses on Wikidata had a name the app could not place (now 2%, much
of it not music); an unusable Wikidata answer stopped the search. Of 50 mixed
artists, MusicBrainz linked 39 and had tags for 35 of those.

Until an artist's lookup is finished it drifts on a belt outside the tree
instead of hanging on Elsewhere.

## How the tree is built

`src/music/` is pure TypeScript, tested without a window.

1. **Weight:** rank n counts 1/√n, split over the artist's genres.
2. **Home:** each artist hangs once, on the genre that is both common in your
   library and specific. Its other genres show as dashed arcs.
3. **Parent:** a genre with several broader genres goes under the one you play
   more. Jazz rap sits under Jazz for a jazz listener and Hip-hop for a rap one.
4. **Tidy:** a genre that only leads to one other genre is skipped.

## How it looks

Flat and bright: every fill is one solid colour, no gradients or glows.

- **Family:** its own colour and its own silhouette (`src/data/families.json`):
  spiky for rock, a square for electronic, petals for jazz.
- **Level:** families have three nested shapes, genres two, artists one light one.
- **Rare genres** (fewer than 30 artists on Wikidata) are cut crystals with three
  shards. **A genre with one artist** has that artist as a moon. Both at once
  also sends out a pulse.
- **Worlds:** seven backgrounds (`src/worlds/`, colours in `src/data/worlds.json`),
  each for light and dark, two to four flat tones close to the ground. A new one
  opens out from the middle.
- **Movement:** shapes turn, beats run out along the trunks, a click sends out a
  ring that knocks the neighbours. "Keep moving" in Settings turns the idle
  movement off; it also stops with reduced motion and when the window is not in use.
- **Stars:** dots from far away, small Nexis heptagrams when you zoom in.

## Milestones

### 0. The tree (done, on sample data)

- [x] Radial tree with zoom, pan with glide, drag with spring back, fly to a branch
- [x] Zooming in reveals smaller genres, then artists
- [x] Hover or select lights a branch; details card; search from the palette
- [x] Switching time range glides nodes to their new places
- [x] Welcome, settings, all themes, reduced motion

### 1. Your music (done; now playing and last plays not yet tried with a real account)

- [x] Guided Connect dialog, Disconnect (which deletes everything)
- [x] PKCE sign-in in Rust; refresh token in the OS keychain
- [x] Up to 100 top artists for each range; quota, rate limit, offline and ended sign-in each say what happened
- [x] Artist genres from Wikidata, then MusicBrainz, filling in while you look
- [ ] Try it with a real account, and count how many artists land on "Elsewhere"

**Done when** a new user goes from a client ID to their own tree in under two
minutes, and restarting the app does not ask them to sign in again.

### 2. Trust the tree

- [x] Genre aliases ("hip hop" and "hip-hop", "r&b" and "rhythm and blues")
- [x] Fix an artist's genre by hand: drag it, or pick from a list
- [x] Artist pictures
- [ ] The official Spotify mark

**Done when** fewer than 1 in 20 of your artists hang on "Elsewhere".

### 3. Worth showing off

- [ ] Growth: play the three ranges as one animation, 1 year to 4 weeks
- [ ] Highlight what is new and what is fading between ranges
- [ ] Export the tree as a poster (PNG)
- [ ] Final app icon (background and mark colour are still to be chosen)

### 4. A living sky

- [x] Shooting stars, now and then, leaving a trail in a family's colour
- [ ] Constellations: hover a star and its neighbours join up
- [ ] A comet from the old place to the new one when an artist changes genre between ranges
- [ ] Meteor shower when a range has many new artists
- [ ] Stars that shy away from the pointer

All of it obeys "Keep moving" and reduced motion.

## Not in scope

Playback control, recommendations, audio features, social sharing, mobile,
play counts, and any AI model reading Spotify data (the policy forbids it).

## Commands

| Command | Arguments | Result |
|---|---|---|
| `connection` | | `{ kind: "none" }`, `{ kind: "connected", name }` or `{ kind: "expired", clientId }` |
| `connect` | `clientId` | the new connection; opens the browser and waits up to five minutes |
| `cancel_connect` | | nothing; ends the wait |
| `disconnect` | | nothing; clears the keychain entry, memory and the genre file |
| `load_library` | `range` | artists in order, with the genres known so far, and how many are `waiting` |
| `load_tracks` | `range` | up to 50 top tracks, in memory only |
| `now_playing` | | the current track, or nothing |
| `last_played` | | the last 50 tracks, newest first, not kept |
| `about_genre` | `genre` | Wikipedia's first lines and the page address, or nothing |
| `more_genres` | `range` | a few more genres, and how many are still `waiting`; the window calls it until 0 |

## Risks

| Risk | Plan |
|---|---|
| Genre coverage is poor for small artists | Measure on the first real library. If over a fifth are missing, move manual fixes forward. |
| Spotify changes the tier again (it changed in February and December 2026) | Everything Spotify sits behind one command. The sample always works. |
| Very large libraries crowd the rings | The rings grow with the library (tested to 150 artists). Past that, cap artists per genre. |
