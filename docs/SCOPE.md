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
| Still there: top tracks, recently played (50), currently playing, pictures, playlists. Gone: popularity, followers, an artist's top tracks. Not listed any more: related artists, recommendations, audio features. Playlist songs can only be read for playlists you own or work on. | Now playing and last plays use two more scopes. "Next door" genres come from Wikidata, not from Spotify. |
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
- **Storage.** Artist lists, saved songs, playlists and podcasts live in memory only. On disk: genres by artist ID
  (from Wikidata and MusicBrainz) for 30 days. In the keychain: the sign-in,
  client ID and display name. Disconnect deletes all of it except the client ID,
  which is yours and saves you typing it again. So no long-term listening history.
- **Attribution.** The playing card names Spotify ("Data from Spotify" shows at the
  bottom when the card is hidden), album art is whole and links to Spotify, and "Open in Spotify" on each
  artist. The official Spotify mark is still to do (milestone 2).
- **Sound and pictures.** The policy says not to synchronise Spotify's sound with
  visuals. The moving line follows the loudness of the whole computer, from
  Windows, whatever is playing it; nothing is read from Spotify for it. Look at
  this again before sharing the app with others.
- **Writing.** Canopy changes something in Spotify only from a button that says so:
  play, pause, skip, seek, play or queue a branch, save a song, follow an artist, make
  a private playlist (with a cover drawn from the branch, never from album art).
- **Other services.** The policy forbids mixing in content from another streaming
  service. So no Deezer or iTunes, although Deezer's similar artists worked very well
  in tests: genres come from MetaBrainz, Wikidata and Spotify itself.
- **AI tools.** Do not paste real Spotify responses into an AI coding session.
  Agents work from the bundled sample only.

## Where genres come from

| Source | Used for | Notes |
|---|---|---|
| Wikidata, bundled | Which genre belongs to which (5,144 genres), and how many artists play each | CC0. Rebuilt by hand with `pnpm taxonomy`; never fetched at runtime. |
| Wikidata, live | An artist's genres, by Spotify artist ID (P1902), 50 at a time | Names shared by all languages sit under `mul`, not `en`: "punk rock" is one. |
| MusicBrainz, live | The same 50 artists again: ID to its own ID in one request, then listeners' tags in one more | Everybody is asked about, also those Wikidata answered: its answer may be useless ("popular music"). |
| MusicBrainz by name | An artist with no link from their Spotify page | Only when exactly one artist has that name. |
| MusicBrainz releases | An artist nobody tagged | One request each: the genres their releases have in common. |
| ListenBrainz, then Spotify | An artist with no genres anywhere | Who is played alongside them, then who they made records with. Those artists' genres become a **guess** (`guess.ts`): the narrowest genre about a third of them share, helped by where the artist is from. Details say "a guess". |
| The name itself | A genre on no list | `HEADS` in `spelling.ts`: "desert trap" is a trap. |
| You | Anything still wrong | Drag an artist to a genre, or pick one in the details card. |

Lookups send artist IDs, and the name of an artist only when MusicBrainz does not know the ID. Never your account. Opening a genre's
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
2. **Home:** first the family, from how well each genre fits that artist (votes on
   MusicBrainz, a flat 0.4 from Wikidata), not from what you play most. Then the
   genre in it that is specific and that others in your library share. Its other
   genres show as dashed arcs. Measured on 173 well-known artists: 98% on an
   acceptable family, 72 to 80% before.
3. **Parent:** a genre with several broader genres goes under the one you play
   more. Jazz rap sits under Jazz for a jazz listener and Hip-hop for a rap one.
4. **Stay put:** whoever has a place keeps it while more genres come in, as long as
   it still fits. Only a new time range or your own drag moves somebody.
5. **Distance:** depth sets the ring; within it a genre you play more sits closer,
   others farther, each with a small leaning of its own (`leanings` in `layout.ts`).
   Artists stand in three rows so names have room.
6. **Tidy:** a genre that only leads to one other genre is skipped.

| Genius | Still nothing more than "rapper" | Only with the listener's own token. The genre words in its description of them, else who they share songs with, or that they produce. |

**Genius** (docs and terms read 2026-12-29): personal, non-commercial use of the API
only; no scraping, no collecting, no use on AI platforms. So: official API, a few
requests for one artist at a time, only the genre words are kept, and its real answers
never go into an agent session. The API has no genre field. A commercial Canopy would
need Genius's written consent.

**Elsewhere** is only for artists nobody has written anything about, and whose
company is unknown too. Of 20 very small artists tried on 2026-12-28, 17 found a genre.

Before Elsewhere come two things no database knows. `src/data/notes.json` holds what
the listener said about an artist: a genre, or somebody who makes the same music, in
which case both always hang together. And an archive or vault account ("Veeze Archive")
goes wherever the artist it is named after goes. A drag still beats all of it.

## Layers and films

- **Up next**: a numbered path through the next songs in the queue. **Follow along**
  flies to each artist as they start.
- **Forgotten**: up to 40 artists you saved or follow who are in none of the three
  time ranges, as faded leaves you can play again.
- **Decades**: colours by when your songs by an artist came out.
- **Podcasts**: a small tree of its own next to the big one. Shows have no genres.
- **Years**: your saved songs, year by year (the latest 3,000).
- **From a playlist**: one of your own playlists as the tree.
- **Pictures**: an artist about 15 pixels in radius shows their Spotify picture, whole,
  with the genre's shape as its frame. Playlist and saved artists are looked up one by one.
- **Albums**: close to an artist, up to ten covers stand around them, whole, each a
  way back to Spotify.

## How it looks

Flat and bright: every fill is one solid colour, no gradients or glows. The stars are the
one exception: some glow, flare or pulse.

- **Family:** its own colour and its own silhouette (`src/data/families.json`):
  spiky for rock, a square for electronic, petals for jazz.
- **Level:** families have three nested shapes, genres two, artists one light one.
- **Rare genres** (fewer than 30 artists on Wikidata) are cut crystals with three
  shards. **A genre with one artist**, big or small, has that artist as a moon. Both at once
  also sends out a pulse.
- **Worlds:** three backgrounds: deep space, growth rings and a record (`src/worlds/`, colours in `src/data/worlds.json`),
  each for light and dark, two to four flat tones close to the ground. A new one
  opens out from the middle.
- **Trunks:** each family moves the way it sounds (`src/music/trunks.ts`): slow waves
  for jazz, a jagged line on the beat for hip-hop, strings for classical.
- **Movement:** everything lands with a small bounce, controls too. Shapes turn, a click sends out a
  ring that knocks the neighbours. "Keep moving" in Settings turns the idle
  movement off; it also stops with reduced motion and when the window is not in use.
- **Stars:** dots from far away, six kinds of Nexis heptagram when you zoom in.
- **Playing card:** you, the song and a line that moves with the computer's sound.
  It docks in any corner; Finds share its side, the time range and details take the
  other, the toolbar makes room. It turns small when the window is.

## Sound

`sound.rs` listens to the default speakers (WASAPI loopback, Windows only) and
sends eight loudness numbers, low to high, about 45 times a second. The sound
itself never leaves that function: not kept, not sent, and the microphone is not
used. It stops when the window is hidden, after three minutes of silence, and
with "Move with the sound" off. On macOS and Linux the line just sways.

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

- [x] Seasons: the three ranges as one film, 1 year to 4 weeks
- [x] In the film, new artists sprout and are named, the ones who left fall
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

Playing sound itself (Spotify plays it), recommendations, audio features, social sharing, mobile,
play counts, and any AI model reading Spotify data (the policy forbids it).

## Commands

| Command | Arguments | Result |
|---|---|---|
| `connection` | | `{ kind: "none", clientId }`, `{ kind: "connected", name, live, playlists, full, clientId }` or `{ kind: "expired", clientId }` |
| `connect` | `clientId` | the new connection; opens the browser and waits up to five minutes |
| `cancel_connect` | | nothing; ends the wait |
| `disconnect` | | nothing; clears the keychain entry, memory and the genre file |
| `load_library` | `range`: a time range, `saved`, `forgotten` or `playlist:<id>` | artists in order, with the genres known so far, and how many are `waiting` |
| `load_tracks` | `range` | up to 50 top tracks, in memory only |
| `now_playing` | | what is playing (track, episode, advert or own file), if it is on, and how long is left; or nothing |
| `profile` | | display name and picture |
| `has_genius`, `set_genius` | ; `token` or nothing | whether there is a token; try and keep one in the keychain, or forget it |
| `create_playlist` | `name`, `tracks`, `cover` (base64 JPEG or nothing) | makes a private playlist, returns its address and whether the cover was taken |
| `control` | `action`, `at` | play, pause, next, previous or seek |
| `play_tracks`, `queue_tracks` | `tracks` | plays up to 100 songs now, or queues up to 20; falls back to a device where Spotify is open |
| `up_next` | | the queue, soonest first |
| `load_shelf` | | saved songs with their dates, and followed artists |
| `load_playlists`, `playlist_tracks` | , `id` | your own playlists; the songs of one |
| `load_picture` | `artist` | the picture of an artist that came without one, or nothing |
| `load_albums` | `artist` | up to ten albums, or singles if there are none |
| `load_shows` | | podcasts you follow |
| `is_kept`, `keep` | `uris`; `uri`, `on` | whether songs are saved and artists followed; change one |
| `listen` | `levels` (a channel) | loudness in eight bands until `stop_listening` |
| `stop_listening` | | nothing |
| `last_played` | | the last 50 tracks, newest first, not kept |
| `about_genre` | `genre` | Wikipedia's first lines and the page address, or nothing |
| `more_genres` | `range` | a few more genres, and how many are still `waiting`; the window calls it until 0 |

## Risks

| Risk | Plan |
|---|---|
| Genre coverage is poor for small artists | Measure on the first real library. If over a fifth are missing, move manual fixes forward. |
| Spotify changes the tier again (it changed in February and December 2026) | Everything Spotify sits behind one command. The sample always works. |
| Very large libraries crowd the rings | The rings grow with the library (tested to 150 artists). Past that, cap artists per genre. |
