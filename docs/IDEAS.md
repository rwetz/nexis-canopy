# Ideas

Brainstormed 2026-12-28. **Built** means on this branch. The rest is a menu, best
first in each group. Spotify facts are in [SCOPE.md](SCOPE.md).

## Looks and feel

| | Idea | Why |
|---|---|---|
| Built | Three worlds: space, growth rings, record. Tide, contours, mosaic and stage lights were tried and dropped | A background is a mood, and space is only one |
| Built | Rare genres as crystals, one-artist genres with a moon, a pulse when both | The unusual parts of a taste are the interesting ones |
| Built | Artists still being looked up drift outside, then fly to their branch | Shows the search instead of a wrong answer |
| Built | Drag an artist to a genre to move them, with Undo | Fixes a mistake with the thing you are already doing |
| Built | A tour past every big genre and every find | Something to put on a second screen |
| Built | Shooting stars | Asked for |
| Built | Each genre's trunk moves the way it sounds | Asked for |
| Built | A playing card in any corner, with a line that follows the computer's sound | Asked for |
| Built | **Seasons**: play 1 year, 6 months, 4 weeks as one growth film | Answers "how is my taste changing" best |
| Next | **New growth**: buds on artists that are in 4 weeks but not in 1 year | Same question, at a glance |
| Next | **Auto world**: the background follows the genre playing now | Joins the two new parts together |
| Later | Genius: who produced a song, and what it says about small artists | The listener's own Genius access token. No genre field that we could confirm; read its docs and terms first |
| Built | Artist pictures on their shapes when zoomed in | Shown whole: Spotify forbids cropping |
| Later | Poster export | Needs the Spotify mark and a link on it |
| Later | Your own world: pick a pattern and a colour | After the three have settled |
| Later | Constellations: hover a star and its neighbours join up | Space only |

## New things to do with Spotify

| | Idea | Needs |
|---|---|---|
| Built | Now playing: bars around the artist, beats run out to them | `user-read-currently-playing` |
| Built | Last plays: a star runs through your last 16 stops | `user-read-recently-played` |
| Built | Your top songs by an artist | Nothing new |
| Built | What is this genre? (Wikipedia) and genres next door you do not have | Nothing new |
| Built | **Playlist from a branch**: your top songs under a genre, as a private playlist | `playlist-modify-private`; it writes, so it asks first |
| Built | Play, pause, skip, seek from the card; play or queue a branch | `user-modify-playback-state`, `user-read-playback-state` |
| Built | **Up next** and **Follow along** | The same |
| Built | An artist's albums around them, save and follow, playlist covers, podcasts | `user-library-modify`, `user-follow-modify`, `ugc-image-upload` |
| Built | **Years**: your library growing year by year | `user-library-read` |
| Built | **Forgotten**: artists you follow or saved but no longer play, as faded leaves | `user-follow-read`, `user-library-read` |
| Built | Decades: colour the tree by when your songs came out | `user-library-read` |
| Built | Grow the tree from one playlist | `playlist-read-private` |
| Later | Compare with a friend: two trees, shared branches lit | They need to be one of your five allowed users |

## Left out

Mood, tempo and "how underground are you" scores: Spotify no longer lists audio
features, has removed popularity, and its policy rules out metrics made from
listening. Rarity here counts artists on Wikidata, not your plays.
