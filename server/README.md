# The match server

This is the program that runs an online match of Oathfire. Every player's game
connects to it. It runs the same rules as the game itself (`src/sim/`), 60
times a second, and is the one place where what really happened is decided, so
nobody can cheat by changing their own copy of the game.

Empty seats are filled by bots, so a match is always five against five. A
person who joins takes over a bot's seat; when they leave, a bot takes it back.

## Running it on your own machine

You need Node 22 or newer. From the top folder of the project:

```
npm install
npm run server
```

That one command starts it. It prints the address the game connects to
(`ws://localhost:8787/play`) and a status page (`http://localhost:8787/`) that
shows which rooms are open and how many people are in them. Stop it with Ctrl+C. `npm run server:watch` restarts it
whenever the code changes.

A room is opened when someone joins without a room code, and they are told the
code. A friend who types that code is seated in the same room. A room closes
after it has been empty of people for half a minute.

### Settings

All optional, set as environment variables before the command:

| Setting | What it does | Default |
| --- | --- | --- |
| `PORT` | Port to listen on | 8787 |
| `ALLOWED_ORIGINS` | Web addresses allowed to connect, comma separated | this machine, and the game's public page |
| `MAX_ROOMS` | Most rooms open at once | 20 |
| `BOT_SKILL` | 0 (gentle) to 1 (sharp) | 0.5 |
| `SNAPSHOT_EVERY` | Send the state of the match every N ticks | 1, the smoothest |
| `PRACTICE` | Set to 1 for practice rules (ultimates fill faster) | off |

For example: `BOT_SKILL=0.2 npm run server`.

## What makes it feel good on a real connection

- **Your own hero answers at once.** A player's game runs the rules for their
  own hero the moment a key is pressed, without waiting for the server. The
  server's answer nearly always agrees exactly; when it does not (someone
  froze you, say), the game quietly goes back to the server's answer and
  replays the inputs since.
- **You hit what you see.** Everyone else is drawn a moment in the past. When
  the server judges your shot, it puts the other players back to where they
  were on your screen. This is capped at a fifth of a second.
- **Other players glide.** Their positions arrive 60 times a second, never
  perfectly evenly, and are drawn just far enough behind to always have a next
  position to glide towards.
- **Inputs arrive just in time.** A player's game runs a little ahead of the
  server and trims its own speed by a percent or two, so each input reaches
  the server just before the tick it is for.

## What is in here

| File | What it does |
| --- | --- |
| `main.ts` | Starts the server from the command line |
| `listen.ts` | The network side: WebSockets and the status page |
| `lobby.ts` | Rooms and room codes |
| `match.ts` | One match: seats, players' inputs, stepping the rules, sending state |
| `netsim.ts` | The rules world as the server runs it: fair hits, who caused what |
| `history.ts` | Where everyone was over the last fraction of a second |
| `loop.ts` | Keeps time at 60 steps a second |
| `bots/` | The bots: a route map (`nav.ts`), a brain (`brain.ts`) and a plan for each hero (`profiles.ts`) |
| `tests/` | Automatic tests, including whole matches over a pretend internet |

When a hero joins the roster or its kit changes, `bots/profiles.ts` is the only
bot file that needs touching.

The messages themselves are packed by code shared with the game, in
`src/sim/net/`. The player's side of the conversation is `src/client/net/`.

## Tests

`npm test` runs these along with the rules tests. `tests/online.test.ts` plays
real matches between a real server and real player games, joined by links with
a chosen delay, on a made-up clock so a minute of play takes under a second.
It checks, for every hero, that the player's game and the server stay in step,
that every cast is shown exactly once and at once, and that timing holds at
different screen refresh rates and connection speeds. `tests/socket.test.ts`
does a short run over real WebSockets.

## Not done yet

- **Hosting.** This runs on a developer's machine. Putting it on Google Cloud
  waits for the project to be set up there.
- **The match itself.** There is no objective, score or end of match yet, and
  the arena is the practice yard with a start for each team. Those arrive with
  the capture-and-escort mode.
