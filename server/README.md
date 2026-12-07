# The match server

This is the program that runs an online match of Oathfire. Every player's game
connects to it. It runs the same rules as the game itself (`src/sim/`), 60
times a second, and is the one place where what really happened is decided, so
nobody can cheat by changing their own copy of the game.

Empty seats are filled by bots, so a match is always five against five. A
person who joins takes over a bot's seat; when they leave, a bot takes it back.
Newcomers sit on the team that already has the most people and a bot's seat
left, so friends who join by code play side by side, unless they ask for a team.
In the room, a player can change hero, version, forms or team without leaving
(a `pick` message). The change is made at their own gate, or once they come back
from a defeat; out in the field it waits until then (`HERO_SWITCH` in
`match.ts`). Between matches it is made at once.

## Running it on your own machine

You need Node 22 or newer. From the top folder of the project:

```
npm install
npm run server
```

That one command starts it. It prints the address the game connects to
(`ws://localhost:8787/play`) and a status page (`http://localhost:8787/`) that
shows which rooms are open and how many people are in them. Anyone can read it,
so a private room is listed without its code, which is all that keeps strangers
out of it; only Quick play's rooms, open to anyone anyway, are named. A game
that has been given a code asks `/room/CODE` what that room is playing and how
many are in it, to tell the player before they join. The game's own pages may
read both from the browser, as they may connect. Stop it with Ctrl+C. `npm run server:watch` restarts it
whenever the code changes.

There are two ways in without a room code:

- **Quick play** (the game's default) seats the player in an open room where
  other people are already playing, with bots in the empty seats. It looks
  first for a room playing the mode they picked, and if nobody is playing that,
  any open room with people in it, so that nobody plays alone with bots while
  someone else is online (`QUICK_PLAY` in `lobby.ts` can make it the mode picked
  only, or any room at all). Among those it takes the one with the most people.
  Strangers are spread over both teams, so people play against people. If no
  room will do, a new open room is opened with what the player picked, and the
  next player who presses Quick play joins them.
- **A private room**: a new room just for the player, filled with bots. Quick
  play never seats strangers in it. Whoever opens one can leave the bots out
  (`Hello.bots: false`): a seat nobody plays then stands empty, with no hero in
  the match, until a friend takes it, and friends who join without asking for
  a team are spread over both, so that there is someone to fight. A dropped
  player's hero stands still while their seat is kept, and a seat left for good
  empties again. Rooms opened by Quick play always have bots.

Either way the player is told the room's code. A friend who types that code is
seated in the same room, on the same team when there is room, and plays what it
plays. A room closes after it has been empty of people for half a minute.

### Coming back after a dropped link

A player's game says goodbye when it leaves on purpose, and their seat goes to a
bot at once. If the connection drops instead (the Wi-Fi went, the laptop slept,
the page was reloaded), the seat is kept for them for a minute and a half
(`REJOIN_SECONDS` in `src/sim/net/protocol.ts`), with a bot playing their hero
under their name meanwhile; other players see "(reconnecting)" beside the name.
Each player's welcome carries a key known only to them. Coming back with it
(`Hello.key`), they take back the same seat and the same hero, as it stands,
with what it has charged and their tally. Their game does this by itself for up
to a minute, and a page reloaded mid-match offers it from the menu. If their old
connection has not yet been seen to close, the new one takes over from it. A
room someone is coming back to stays open until their seat is let go.

Rooms live in memory, so an update or a restart takes them all with it. A
player coming back with their key to a room the server no longer has can ask
for it to be opened again (`Hello.reopen`): it is, under the same code, played
for what they say it was played for, and they are seated on the side they ask
for. Whoever comes back to it next joins it by its code. The match starts
afresh; nobody without a key to the room can open one under a chosen code.

### Away from the game

A game sends an input every frame it draws, even while its hero stands still
with the menu up. One that sends nothing at all for five seconds
(`AWAY_TICKS` in `match.ts`) belongs to someone who is not there: their tab is
put away (a hidden tab draws no frames), their machine has gone to sleep, or
their link has gone quiet. The seat's bot then plays their hero from where it
stands, so that their team is not a hero short, and other players see "(away)"
beside the name. The moment anything comes from them again, over the same
connection, the hero is theirs, and their game tells them a bot kept it in the
fight. A player not yet heard from at all, still raising the map, is left to it.
Away for three minutes (`AWAY_LET_GO_TICKS`), they are let go as after a
dropped link: the seat is kept for them for a minute and a half, and their game
takes it back by itself once they are there to play. In a room without bots the
hero stands where it is meanwhile, as before.

To play on it, open the game with `?server=local` on the end of its address
(for example `http://localhost:5173/?server=local` beside `npm run dev`). The
menu's Online match card is then open: type a name, pick what to play, leave
the room code empty for a new room, and press the big button. The published game is pointed at a
hosted server when it is built, by setting `VITE_MATCH_SERVER` to the server's
`wss://` address (see "Where it is hosted" below).

## The match

A room plays the same matches the game plays against bots in the browser, two
teams of five. Whoever opens it chooses which:

- **Ember Run** or **Stronghold**, on one of the maps built for them
  (Vowbridge, Bellgarth, Harrowmill). The server runs the mode's own rules
  (`src/sim/modes`), the same ones the browser runs against bots: the shrine,
  the fire cart and its road, the ring, the points, the rounds and the run out
  of the gate. Its bots play for the objective. Each player is sent the
  objective with every snapshot and told of each turn (the shrine lit, the cart
  home) as it happens (`src/sim/net/objective.ts`). The cart is solid: a
  player's game stands it where the server has it, so that walking into it and
  riding it feel as they do against bots (`src/client/net/cart.ts`).
- **Skirmish**: the Proving Yard as the game draws it (the screens before each
  end and the props are solid), the first team to defeat fifty wins, and if
  neither has by eight minutes the team ahead does.

A private room for friends can also be (`roomSetup` in `lobby.ts`):

- **A duel**: one against one in the same yard, two seats and no bots. The
  first to ten defeats wins, or whoever is ahead at ten minutes (`DUEL` in
  `src/sim/net/arena.ts`). A third person is told the room is full.
- **Free play**: the practice yard online (`FREEPLAY_YARD` in
  `src/sim/net/arena.ts`), with its dummies and props, and each team given
  an end to start from. Practice rules: no score and no clock, ultimates fill
  faster, and a hero, version, form or team is changed at once anywhere. Any
  form can be carried, earned or not, so a signed-in player's save is not
  checked. No bots unless the opener asks for them. Friends land on the same
  team, and move across to fight each other.

A game that asks for nothing, or for something the server does not know, gets
a skirmish. The server keeps the score, the clock and each seat's defeats and
falls, and tells every player whenever any of it changes.

Bots find their way by a route map of each map, which takes seconds to work
out, and nothing else moves on the server meanwhile: on the live server,
opening the first Bellgarth room froze it, and every other match, for 5.1
seconds. So the published server has them worked out while it is being built
(`server/bake.ts`, run by the `Dockerfile`), and reads them from
`ROUTES_FILE` when it starts, in about a twentieth of a second. A server run
without that file, `npm run server` say, works them out a little at a time
between ticks from when it starts, and a room opened on a map before its turn
comes waits a second or two for it as before. A map changed since its route map
was written gets it worked out the same way.

When a match is decided the room rests for fifteen seconds, in which nothing
counts. Then the next match starts in the same room: everyone keeps their seat,
their team, their hero and the form on each of its buttons, and is stood afresh
at their own end with the score and the clock set back. A practice room keeps
no score and never ends.

A room can move to another mode or map for its next match. In a room of
friends anyone in it can pick where (`NextAsk`; any mode but a duel), and
everyone is told who picked what (`Standing.next`); picking what the room
plays now calls it off. A Quick play room of an objective mode takes the maps
in turn (`nextInTurn` in `src/sim/net/arena.ts`), and nobody picks for the
strangers in it. When the rest ends, each player is sent `RoomMove` and the
room closes; the lobby remembers its code for two minutes, keeping its place
on a full server, and the first game back with `Hello.reopen` opens it there,
with the bots and kind of room it had, whatever the hello asks for. Everyone
keeps their side, and their key, so a game that tries twice takes one seat. Free play never ends, so a room of it moves ten seconds
after the pick. With nothing picked, the next match is played where the room
is.

How well a room's bots play is picked by whoever opens it (`Hello.level`), from
the same six settings as a match against bots in the browser (`BOT_LEVELS`,
skills in `src/sim/bots/levels.ts`). The bots on a side with nobody on it play at the
setting; on a side with people, someone kept away by a dropped link included,
they play as team mates do, so with people on both sides neither side has
sharper bots (`Match.fitBots`, every tick). In a room of friends anyone in it
can change the setting as they play (`LevelAsk`), and everyone is told who did
(`Standing.level`); a Quick play room keeps what it was opened with. The setting
goes with the room when it moves. A room opened by a game from before there
was a setting plays every bot at `BOT_SKILL` (0.5).

A player brings their hero's build with them when they join: which form sits
on each button. Every player's game is told every hero's build, so each sees
what the others carry. A player signed in with Google also sends their sign-in
token; the server checks Google's signature on it, reads their save with it, and
seats them with only the forms the save says they earned, putting the standard
form on any other button (`accounts.ts`; see `firebase/README.md`). A player who
has not signed in is seated with the forms they bring: those were earned in their
own browser, and every form is built to the same strength, so nothing is gained by
claiming one. If Google cannot be reached within four seconds, a signed-in player
is seated the same way.

A player also brings the title they wear as their hero (`src/sim/mastery.ts`),
and everyone in the room is told it with the seat, to show by the player's name
on the scoreboard and in the match summary. A signed-in player's title is checked
the same way: one their save's mastery of the hero has not earned is not worn.
Another title is put on at once with a pick, even out in the field, since it
changes nothing in the match. A bot wears none, except one covering for a player
whose link dropped, which keeps their name and title until the seat is given up.

A player's team calls (the call wheel and pings, `src/sim/calls.ts`) are passed on
to the rest of their own team only, never to the other team, and a ping at a foe
names them only if they are on the other team. Each player may make three calls
in a burst and one more every 1.6 seconds after, and the same call again only
after 1.5 seconds; anything more is dropped. A ping's spot must be within 400
metres of the middle of the map. The ultimate call carries the charge the server
has for the caller, so nobody can claim a ready ultimate they do not have.

In a room of friends, anyone can type a line of chat (`SayAsk`, `src/sim/chat.ts`)
to their own team, or to everyone in the room. The server takes out anything that
is not text, cuts the line at 120 characters, and passes it on as `Said` to whoever
it was for, the speaker too. Each player may say four lines in a burst and one more
every 2 seconds after; anything more is dropped. Quick play rooms, which strangers
share, have no chat, and their welcome leaves `chat` out.

### Settings

All optional, set as environment variables before the command:

| Setting | What it does | Default |
| --- | --- | --- |
| `PORT` | Port to listen on | 8787 |
| `HOST` | Address to listen on. `127.0.0.1` takes players from this computer only | every address the computer has |
| `ALLOWED_ORIGINS` | Web addresses allowed to connect, comma separated | this machine, and the game's public page |
| `MAX_ROOMS` | Most rooms open at once | 20 |
| `BOT_SKILL` | 0 (gentle) to 1 (sharp), for rooms opened without a bot setting | 0.5 |
| `SNAPSHOT_EVERY` | Send the state of the match every N ticks | 1, the smoothest |
| `PRACTICE` | Set to 1 for practice rules (ultimates fill faster, no score) | off |
| `MAP` | The id of the map a skirmish is played on | the match yard |
| `TARGET` | Defeats that win a match | 50 |
| `MINUTES` | Minutes on the match clock | 8 |
| `REST_SECONDS` | Seconds between one match ending and the next starting | 15 |
| `ACCOUNTS` | Set to `off` to seat everyone with the forms they bring, without checking signed-in players' saves | on |
| `FIREBASE_PROJECT` | The Firebase project whose sign-in and saves are used | `oathfire-a77d7` |
| `ROUTES_FILE` | The bots' route maps, worked out by `node --import tsx server/bake.ts FILE` | worked out while running |

For example: `BOT_SKILL=0.2 npm run server`.

## What makes it feel good on a real connection

- **Your own hero answers at once.** A player's game runs the rules for their
  own hero the moment a key is pressed, without waiting for the server. The
  server's answer nearly always agrees exactly; when it does not (someone
  froze you, say), the game quietly goes back to the server's answer and
  replays the inputs since.
- **You hit what you see.** Everyone else is drawn a moment in the past. When
  the server judges your shot, it puts the other players back to where they
  were on your screen. This is capped at three tenths of a second.
- **Other players glide.** Their positions arrive 60 times a second, never
  perfectly evenly, and are drawn just far enough behind to always have a next
  position to glide towards. When the word stops for a moment anyway (a message
  lost on the way holds up all behind it, or Wi-Fi pauses), they slow for that
  moment rather than stop dead and jump when it comes, and any guess about
  where they had got to is eased away rather than jumped across.
- **Inputs arrive just in time.** A player's game runs a little ahead of the
  server and trims its own speed by a percent or two, so each input reaches
  the server just before the tick it is for.
- **A hero is never left running by itself.** If an input is missing, the
  server carries on with the last one, which covers the internet's hiccups.
  After half a second of nothing (a hidden tab, a closed laptop lid) the hero
  lets go of its keys and stands still, and after five a bot plays it until its
  player is back (see "Away from the game").

## What is in here

| File | What it does |
| --- | --- |
| `main.ts` | Starts the server from the command line |
| `accounts.ts` | Signed-in players: checks their sign-in token and the forms and titles their save says they earned |
| `listen.ts` | The network side: WebSockets and the status page |
| `lobby.ts` | Rooms, room codes and Quick play |
| `match.ts` | One room, on the match core: people coming and going, their inputs, stepping the rules, sending state, the rest and the rematch |
| `netsim.ts` | The rules world as the server runs it: fair hits, who caused what |
| `history.ts` | Where everyone was over the last fraction of a second |
| `loop.ts` | Keeps time at 60 steps a second |
| `bake.ts` | Works the bots' route maps out ahead, while the server is being built |
| `tests/` | Automatic tests, including whole matches over a pretend internet |

The bots are not the server's alone: a match against bots in the browser plays
the same ones. So they live beside the rules, in `src/sim/bots/`: a route map
(`nav.ts`), a brain (`brain.ts`) and a plan for each hero (`profiles.ts`). When
a hero joins the roster or its kit changes, `profiles.ts` is the only bot file
that needs touching.

Running a match is not the server's alone either. What a room's match shares
with a match played against bots in the browser is the match core,
`src/sim/matchCore.ts`: the seats and who is credited for what, a hero changed
for another, the count that decides a plain fight, the objective's rules after
each tick, the heroes picked for a team, and what the bots are told. `match.ts`
here and `src/client/match/session.ts` in the game are both built on it, so a
change to how a match is run is made once.

The messages themselves are packed by code shared with the game, in
`src/sim/net/`. The player's side of the conversation is `src/client/net/`.

## Tests

`npm test` runs these along with the rules tests. `tests/online.test.ts` plays
real matches between a real server and real player games, joined by links with
a chosen delay, on a made-up clock so a minute of play takes under a second.
It checks, for every hero, that the player's game and the server stay in step,
that every cast is shown exactly once and at once, and that timing holds at
different screen refresh rates and connection speeds. `tests/socket.test.ts`
does a short run over real WebSockets. `tests/away.test.ts` puts a player's tab
away, and their machine to sleep. `tests/standing.test.ts` plays matches
to the end and into the next, and checks what a player's screen is told of who
sits where and how the match stands.

## Where it is hosted

The published game plays on Google Cloud Run: the service `oathfire-match` in
the project `oathfire-516402`, region `us-east1`. The game connects to
`wss://oathfire-match-550907447942.us-east1.run.app/play`, and its status page
is the same address with `https://` and no `/play`. `.github/workflows/deploy.yml`
gives the published game that address when it builds.

It is built from the `Dockerfile` at the top of the project; `.gcloudignore`
sends Google only what that copies. What runs there is Node and the server
packed into one file of JavaScript (`server/pack.mjs`), with the bots' route
maps beside it: none of the packages the project is developed with, and no
TypeScript to turn into JavaScript each time it wakes. `tests/packed.test.ts`
packs the server and starts it. It runs one copy at most, so that every
room is in the same place, and sleeps when nobody is playing (the first player
in a while waits a few seconds for it to wake). It holds up to six rooms
(`MAX_ROOMS=6`); a room costs about 1.5 ms of each 16.7 ms tick. A Google
budget on the project emails the owner at $2.50, $4.50 and $5 a month.

The server runs the rules in `src/sim/`, so **it must be put up again whenever
those rules change**, or online players see their game and the server disagree.
GitHub does this by itself: the `server` job in `.github/workflows/deploy.yml`
runs after each push to `main`, once the tests have passed. The service carries
a `commit` label naming the commit it was built from, and the job puts it up
again only if what the server is built from (`server/`, `src/sim/`, the package
files, `tsconfig.json`, `Dockerfile`, `.gcloudignore`) has changed since that
commit. Nothing of the player's game (`src/client/`) is among them, and a test
(`server/tests/roots.test.ts`) keeps it so: a change to the game alone leaves
the server, and the matches on it, as they are. So does a change to the tests
beside that code or to the notes (`server/tests/`, `*.test.ts`, `*.md`), which
are not what runs. Putting it up again ends the
matches being played on it within minutes, and meanwhile nobody can join them
or get back in after a dropped link: a new connection reaches the new copy,
which does not know the room. So the job first waits until nobody is playing
online (`.github/scripts/wait-for-quiet.sh` reads `people` on the status page),
for at most 90 minutes from when the server first fell behind, and the site is
published only once the server is up, so that a newly loaded game never plays
its new rules against an older server.
GitHub signs in to Google through workload identity federation as the service
account `github-deploy`, which may only build and deploy Cloud Run services,
and only for builds of `main` in this repository. No key is stored anywhere.
Running the workflow by hand ("Run workflow" on GitHub) always deploys, at once.

To do it by hand instead, from the top folder of the project, signed in to
`gcloud` as the project's owner:

```
gcloud run deploy oathfire-match --source . --region us-east1 --project oathfire-516402 --allow-unauthenticated --max-instances=1 --min-instances=0 --timeout=3600 --concurrency=100 --cpu=1 --memory=1Gi --set-env-vars=MAX_ROOMS=6
```

Cloud Run ends every connection after an hour. Ten minutes before that the
game opens a fresh one to its seat and moves over to it: the server hands the
seat over with the inputs already sent, and nobody sees a thing. An update to
the server leaves the matches on it playing on the old copy, but a fresh
connection reaches the new copy, which does not know the room: the game then
stays on the old connection for as long as it lasts.

## Not done yet

- **Choosing again in a room.** A room plays one mode on one map for as long as
  it is open. To play something else, open a new room.
