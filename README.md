# Oathfire

An original fantasy hero shooter that runs in a web browser. First person,
mouse and keyboard, five against five, with a hand-painted storybook look.

**Play the current build:** https://modified-code-sai.github.io/Oathfire/

## Where it is now

Milestone 0, the feel-and-look test: one hero (a pyromancer with five spells),
one walled practice yard, and a dozen straw dummies to try everything on.
There is no online play yet. That is the next milestone.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Space | Jump |
| Left mouse | Cinder Bolt: a fire bolt that bursts |
| Right mouse (hold) | Kilnbreath: a jet of flame for as long as you hold it, until its fuel runs dry |
| Q | Frost Ring: freeze what is near you |
| F or Shift | Emberstep: blink a short way where you look |
| E | Cinderfall, once charged: aim the circle, left click to call a meteor |
| Tab (hold) | The scoreboard, in a match |
| C (hold) | The team call wheel: point at a call and let go |
| Middle mouse or G | Ping: mark the enemy or the spot under your crosshair for your team |
| Esc | Free the mouse and open the menu |

## Running it yourself

You need Node 22 or newer.

```
npm install
npm run dev      # play at http://127.0.0.1:5173
npm test         # the rules tests
npm run build    # type check, then build the site into dist/
```

Every push to `main` is checked, built and published to GitHub Pages by
`.github/workflows/deploy.yml`.

## How the code is laid out

- `src/sim/` is the rules of the game: movement, spells, damage. It steps at a
  fixed 60 times a second and knows nothing about graphics or the browser, so
  the same code can run in the browser, in tests and, later, on the match
  server. Every number and every display name lives in `src/sim/data.ts`.
- `src/client/` is everything you see and hear: the painted world
  (`render/`), the on-screen display (`hud/`, with subtitles for what heroes say), team calls and pings
  (`calls/`), daily and weekly challenges (`challenges/`), the
  Career page of totals, personal bests and recent matches (`career/`), the heroes' forms and the clip of
  each ability on the Heroes page (`builds/`, filmed by `tools/clips/`), sound made partly on the spot and partly from free recordings
  (`audio/`), and mouse and keyboard handling.
- `tests/` checks the rules.
- `firebase/` is signing in with Google and saved progress: the database's
  rules, and how it all fits together and was set up.

All art, sound and code here is original to this project. Third-party
libraries and fonts are listed in [CREDITS.md](CREDITS.md), and the free
recordings and materials it is built from in
[public/assets/ART-CREDITS.md](public/assets/ART-CREDITS.md).
