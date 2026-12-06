# The player's side of online play

This folder connects the game to a match server (`server/`). It does not draw
anything or read the keyboard. It gives the rest of the game a world to draw
that looks just like the offline one, and takes the player's input each frame.

## Connecting it to the screen

The game is connected this way already. `main.ts` joins with `NetClient.connect`
when Play is pressed on the Online match card, wraps the connection in an
`OnlineSession` (`../match/online.ts`), which keeps track of who is in which
seat and how the match stands, and runs it through `netFrame` each drawn frame.
Graphics, sound and the display read a `WorldView` (`../world.ts`), which both
the offline rules world and `net.world` are. What follows is how the pieces fit,
for anyone changing them.

The offline game loop steps a `Sim` and reads it. Online, a `NetClient` stands
in for both steps:

```ts
import { NetClient, localServerUrl } from './net/client';

const net = await NetClient.connect({
  url: localServerUrl(),      // ws://localhost:8787/play
  name: 'Austin',
  hero: 'pyromancer',         // any id from HERO_IDS
  body: 'female',             // optional; the hero's usual one if left out
  room: null,                 // or a friend's room code
  quick: true,                // with no code: a room with other people in it (Quick play)
  // Or a private room of one's own (quick left out): game 'duel' or 'freeplay' to host friends,
  // and bots: false for people only.
});

const world = net.world;      // draw this instead of the Sim
const hero = net.me;          // this player's own hero

function frame(dtSeconds: number) {
  // Call once per drawn frame. `sample` is asked for the input once per tick
  // that runs, exactly as the offline loop asks.
  const alpha = net.frame(dtSeconds, () => input.sample());

  for (const e of net.drainEvents()) play(e.ev);      // graphics and sound
  for (const ev of net.drainFeedback()) react(ev);    // hit markers, damage numbers

  draw(world, alpha);
}
```

`connect` rejects with a message fit to show the player if the server cannot
be reached, the room code is wrong or the room is full. `net.onClose` is called
with such a message if the connection is lost later. `net.leave()` leaves on
purpose, saying goodbye so the seat goes to a bot at once; `net.close()` just
hangs up, which the server takes for a dropped link.

### Coming back after a dropped link

The welcome carries a key, `net.key`, known only to this player. If the
connection drops (`net.dropped` is true once `onClose` has been called for
that reason, rather than for a refusal), the server keeps the seat for
`REJOIN_SECONDS`, with a bot covering. `connect({ room: net.room, key: net.key })`
takes it back: the same seat and the same hero, as it stands. The game does
this by itself (`comeBack` in `main.ts`), and keeps the key in the tab
(`rejoin.ts`) so that a reloaded page can offer it. A server that sends nothing
for six seconds while the game is drawn is taken to have dropped, so a link
that goes silent without closing (a change of network) is noticed too.

Rooms live in the server's memory, so an update or a restart takes them with
it. If the server says it has no such room, the game asks once more with
`reopenRoom: true` and what the room was played for (`game`, `map`, `bots`,
`quick`) and the side it was on (`team`): the server opens the room again under
the same code, and everyone else coming back to it joins it there. The match
starts afresh, among the same people, and the game says why.

A room that moves to another mode or map between matches sends `RoomMove`
and closes the connection: `net.moveTo` says where, and `net.dropped` stays
false. The game raises that map and comes straight back with `reopenRoom: true`
and the new place, on the same side, and is seated in the room's next match
there (`comeBack` in `main.ts`).

### Keeping the link

The host the server runs on ends every connection after an hour. Some time
before that (`RENEW_AFTER_MS`), the game opens a fresh connection to the same
seat with its key, and the server hands the seat over to it with the inputs
already sent, telling the old connection it was taken over from. Inputs go out
over the fresh connection from its welcome; what it sends is taken in once the
old one has said its last, so nothing arrives out of turn. The fresh connection
is sent the match afresh, and the snapshot reader starts again from it, keeping
the things it already knew as the same objects. If the server turns the fresh
connection away, the game stays on the old one, and tries again later unless the
room was unknown there (the server has been updated since). `net.stats.renewals`
counts the moves; `?debug&renew=20` in the address moves every 20 seconds.

### The world

`net.world` has the same lists the renderer already reads from the rules:
`units`, `projectiles`, `strikes`, `zones` and `barriers`. Each thing has `pos`,
and `prevPos` to glide from, so the usual
`prevPos + (pos - prevPos) * alpha` works for everything, the player's own hero
included. It also answers the same questions as the rules world: `unit(id)`,
`isFrozen(u)`, `isStunned(u)`, `hasEffect(u, kind)`, `isImmune(u)`,
`isPhased(u)`, `isStealthed(u)`, `isEnemy(a, b)`, `eye(u)`, `center(u)`, and it
has `map` and `collision` for line of sight checks.

Two things differ from the offline world:

- The objects in the lists are replaced as the match goes on. Look a thing up
  by its `id` each frame rather than holding on to the object.
- The player's own hero runs a little ahead of everyone else. To compare one
  of a unit's timers with "now", use `world.tickOf(unit)` rather than a single
  tick for everybody.

### Events

`drainEvents()` hands over everything that happened since the last call, in
step with what is being drawn. Each has:

- `ev`: the same event the rules produce offline.
- `predicted`: true when it is this player's own action, shown the instant
  they pressed the key. Play it straight away; it will not come again.
- `cause`: the id of the unit whose action led to it.
- `early`: true when `drainFeedback()` has already handed it over.

`drainFeedback()` gives the server's verdict on things this player did or had
done to them (a hit landed, damage taken, a kill) the moment it arrives, a
little before it would be drawn. Use it for anything that should feel instant
without waiting for the picture: hit markers, damage numbers, a hurt flash.
Skip those again in `drainEvents()` where `early` is true. (The game shows the
whole of such an event at once, sound and all, and passes over the early ones
altogether: what happens to the player's own hero is already true of the hero
being drawn, so waiting for the picture would only show it late.)

### Other things on offer

- `net.room`: the code a friend types to join.
- `net.roster` and `net.onRoster`: who is in which seat, on which team, with
  which hero, whether they are a bot, and the title the person wears.
  `connect({ title })` and `net.pick({ title })` say which title to wear. A seat's unit changes when someone
  joins, and for every seat when a new match starts in the room.
- `net.standing` and `net.onStanding`: the score, the tick the clock runs out
  at, each seat's tally for the scoreboard (defeats, assists, falls, damage,
  healing and shielding, see `src/sim/tally.ts`), the winner once there is
  one, when the next match starts, and where (`next`) if the room moves for it.
- `net.picksNext` and `net.askNext(game, map)`: in a room of friends, picks
  the mode and map of the room's next match. Everyone in it is told.
- `connect({ level })`, `net.roomLevel`, `net.setsLevel` and `net.askLevel(level)`:
  how well the room's bots play, picked when opening a room (Quick play's
  too), and in a room of friends changed by anyone in it. Everyone is told
  who changed it.
- `net.chat`, `net.say(line, all)` and `net.onSaid`: in a room of friends,
  a line of chat to the player's team, or to everyone in the room with `all`.
  It shows only when the server passes it back, to the player as to the rest.
- `net.pick({ hero, body, build, team })`: plays another hero, version or set
  of forms, or on the other team, without leaving the room. The server makes
  the change at the player's gate and answers with a seat note
  (`net.onSeat`, `net.seat`, `net.waiting`): which seat is theirs now, and what
  still waits for the gate. A pick that matches what is played calls off a
  waiting one. `connect({ team })` asks for a team on joining.
- `net.stats`: ping (smoothed, and the lowest of the last few), how far in the
  past others are drawn, how long since the server last said anything, and
  more. With "Frame rate & ping" on in Settings, the ping goes beside the frame rate.
- `LinkWatch` (`linkWatch.ts`) reads `net.stats` each frame and says when the
  connection is the trouble, for the warning in the corner: "Connection
  stalled" once the server has been quiet 0.4 s, "Unsteady connection" when it
  keeps hiccuping (three gaps of 0.25 s, or six reports of late inputs, in ten
  seconds), "High ping" when even the quickest recent round trip is over
  150 ms. A warning stays 2.5 s after the trouble passes. Nothing shows on a
  sound link; `server/tests/linkWarnings.test.ts` checks it over real links.
- `Lookout` (`lookout.ts`) asks the server over plain web requests what the
  Online menu should say before Play: how many people are in Quick play, and
  what a friend's room code is playing and with how many, or that no room is
  open under it. The menu asks when it is shown and every few seconds while it
  is up. Asking also wakes a server nobody has used for a while (about two and
  a half seconds), so it is ready when Play is pressed. `inviteLink` makes the
  link the "Copy invite link" button puts on the clipboard: this page with the
  room's code, which opens the game ready to join it.
- `connect({ simulate: { latencyMs: 120, jitterMs: 20 } })` imitates a slow
  connection on a fast one, to feel what it is like (`?debug&lag=120` in the
  address). Messages keep their order however busy the page is.

## How it works

| File | What it does |
| --- | --- |
| `client.ts` | The connection and the frame loop: `NetClient` and `NetWorld` |
| `predict.ts` | Runs the rules for the player's own hero ahead of the server, and puts things right when the server disagrees |
| `remote.ts` | Everyone else: holds what the server sent and poses it for the moment being drawn |
| `clock.ts` | Decides which moment others are drawn at, and trims how fast this game runs so inputs arrive on time |
| `transport.ts` | The WebSocket, a pretend slow connection, and the shape tests plug into |

The player's own hero, and whatever it makes (bolts, shields, zones), come from
a private run of the real rules, so they appear the instant a key is pressed.
Each is matched to the server's copy by id. Units a hero summons are run by
the server; a stand-in is shown until the server's arrives. What happens to
anyone else (damage, healing, deaths, effects) is always the server's call and
is never shown early.
