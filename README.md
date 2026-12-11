# Oathfire

An original fantasy hero shooter that runs in a web browser. First person,
or from over your hero's shoulder at a turn of the mouse wheel; five against
five, eight heroes, with a painted golden-hour look. It is played
with a keyboard and mouse or a game controller, against bots or online with
friends and strangers. Nothing to install.

**Play it:** https://modified-code-sai.github.io/Oathfire/

It needs a computer with an up-to-date browser that can draw 3D graphics
(WebGL 2); it is built and tested in Chrome. There are no touch controls yet,
so a phone or tablet needs a keyboard and mouse or a controller attached.

## What is in the game

**Eight heroes**, each in a male and a female version that play exactly alike.
Every hero has a weapon, a second attack, two abilities and an ultimate, and
each of those five buttons has three forms of equal strength to choose from,
earned by playing the hero.

| Hero | Role | In a line |
| --- | --- | --- |
| Warrior | Bulwark | A wall with an axe. |
| Templar | Bulwark | Holds ground with light. |
| Pyromancer | Striker | Area damage and a quick escape. |
| Necromancer | Striker | Fights with borrowed bones. |
| Rogue | Prowler | In, strike, out. |
| Druid | Prowler | Two bodies, one hunter. |
| Cleric | Mender | The reason your team is still standing. |
| Shaman | Mender | Totems and thunder. |

**Ways to play**

- **Ember Run**: light the shrine, then push its fire to the other team's gate.
- **Stronghold**: hold the lit ring, which moves so nobody can dig in.
- **Signal Fires**: light and hold three fires at once.
- **Skirmish**: no objective, first team to fifty defeats.
- **Duel**: one against one or two against two.
- **Ranked ladder** against bots, Bronze to Champion, and the **Gauntlet**, one
  bot after another until one beats you.
- **Practice yard**: dummies, hero trials with medals, a sparring partner, and
  free play with friends.

The objective modes are played on five maps: Vowbridge, Bellgarth, Harrowmill,
Fanewood and Hewnhollow.

**Bots** fill every empty seat, so a match is always full. They come in six
settings from Super easy to Extreme, or set to match how you are playing.

**Online**, Quick play seats you with other people in an open room. A room of
your own has a code and an invite link for friends, who can type to each other
there. The match server decides what really happened, so nobody gains by
changing their own copy of the game.

**Progress** is kept in the browser, or in an account if you sign in with
Google, which carries it between computers: mastery levels and titles for each
hero, daily and weekly challenges, a season track, a career page of totals and
personal bests, and a player card.

Also in a match: defeat replays, top plays at the end, an announcer, subtitles,
team calls and pings, emotes, and watching a team mate while you are down.

## Controls

These are the keys the game comes with. Every one can be changed in Settings,
and a game controller works as soon as a button on it is pressed.

| Key | Action |
| --- | --- |
| W A S D | Move |
| Space | Jump, and pull up onto a ledge |
| Left mouse | Weapon |
| Right mouse | Second attack |
| Q | First ability |
| F or Shift | Movement ability |
| E | Ultimate, once charged |
| Tab (hold) | The scoreboard |
| C (hold) | The team call wheel: point at a call and let go |
| Middle mouse or G | Ping: mark the enemy or the spot under your crosshair for your team |
| B (hold) | The emote wheel |
| Enter | Type to the room, in a room of friends |
| Mouse wheel | Move the view out from your hero's own eyes to over their shoulder (three distances), and back in |
| V | Switch straight between your hero's own eyes and over their shoulder |
| Esc | Free the mouse and open the menu |

## Running it yourself

You need Node 22 or newer.

```
npm install
npm run dev         # play at http://127.0.0.1:5173
npm test            # every test
npm run typecheck   # the game's code and the match server's
npm run build       # type check, then build the site into dist/
npm run server      # the match server, at ws://localhost:8787/play
```

Every push to `main` is type checked, tested, built and published to GitHub
Pages by `.github/workflows/deploy.yml`. Before it is published, and on every
pull request, a robot opens the built game and plays a little of every kind of
match against bots, as every hero and on every map: an error on the page
fails the check. A second robot visits the built game twice, with a publish in
between, and checks the files the browser keeps between visits (below). The
tests, in three parts, and the robots run side by side, each in a job of its
own (the first robot's sittings are shared between two), so the check takes as
long as the slowest of them. The same workflow puts the match server up again
on Google Cloud Run when the rules it runs have changed.

To run the robot yourself (it needs Playwright, which is not among the game's
own packages):

```
npm install --no-save playwright && npx playwright install chromium
npx vite build && node tools/robots/smoke.cjs dist
node tools/robots/kept.cjs dist
```

## The files a browser keeps

GitHub Pages stamps every file with the time of the publish, so after any
update a browser believes the whole game changed and downloads all of it
again. To spare a returning player that, the build writes `files.json`, a list
of every file with a mark made from its contents, and `sw.js`, a small worker
the browser runs beside the game. The worker keeps each file under its mark
and hands it to the game from the browser's own store for as long as the
newest list still names that mark; everything else is fetched from the site as
before. A file is kept only if its contents make the mark the list gives it,
and whenever anything is in doubt the request goes to the site untouched. The
worker is started only once the game is ready behind its title, so a first
visit loads exactly as it did before, and what that visit fetched is kept
afterwards from the browser's own cache. The code and its reasoning are in
`src/client/cache/`. Opening the page with
`?nokeep` sends the worker away and empties its store, should the kept files
ever be in doubt, and a game being developed (`npm run dev`) never starts it.

## How the code is laid out

- `src/sim/` is the rules of the game: movement, abilities, damage, the modes
  (`modes/`), the maps (`maps/`), the bots (`bots/`), what running a match
  comes to wherever it is run (`matchCore.ts`) and what the game and the
  match server say to each other (`net/`). It steps at a fixed 60 times a second and knows nothing
  about graphics or the browser, so the same code runs in the browser, in the
  tests and on the match server. Every number and every display name of a hero
  lives in `src/sim/data.ts`.
- `src/client/` is everything you see and hear. The page's first script
  (`boot/`) checks that the game can be played where it was opened, then
  `main.ts` starts it, and `cache/` keeps the game's files in the browser
  between visits. The painted world is in `render/` (the heroes' ability
  effects in `render/kit/`, a file for each hero beside the pieces they
  share), the display in play in `hud/`, the menus in `menu/`, sound in
  `audio/`, and each feature has a folder of its own (`calls/`,
  `challenges/`, `career/`, `replay/`, `trials/` and so on). A feature that
  takes part in a match keeps that part in its folder's `play.ts`, with tests
  beside it, and `main.ts` only hands it the game as it stands
  (`match/now.ts`) and tells it what happened.
- `server/` is the match server. Its own
  [README](server/README.md) says how it runs, how it is hosted and what it
  costs.
- `tests/` checks the rules, `server/tests/` the server and the bots, and the
  tests of everything else sit beside the code they check (`*.test.ts`).
- `firebase/` is signing in with Google and saved progress: the database's
  rules, and how it all fits together and was set up.
- `tools/` is what the game is made with and not shipped: checks that walk the
  maps (`maps/`), the robots that try the built game (`robots/`), the robots
  that show whether a change altered what the game does (`proofs/`, run every
  night and on changes to the rules and the server), the filming
  of the ability clips (`clips/`), and the making of the ability pictures and
  hero portraits (`icons/`, `portraits/`).

All art, sound and code here is original to this project. Third-party
libraries and fonts are listed in [CREDITS.md](CREDITS.md), and the free
recordings and materials it is built from in
[public/assets/ART-CREDITS.md](public/assets/ART-CREDITS.md).
