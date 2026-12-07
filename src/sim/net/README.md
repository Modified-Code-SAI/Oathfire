# Sending the rules over a network

The code here is shared by the match server (`server/`) and a player's game
(`src/client/net/`). It packs the state of a match into messages and unpacks
it again. It reads the rules but does not change them.

This note is mostly for whoever works on the rules (`src/sim/`): what online
play relies on, so that a change to the rules carries over by itself.

## What carries over with no work

- **New state.** Snapshots walk the world's lists (`units`, `projectiles`,
  `strikes`, `zones`, `barriers`, and any list added later) and send every
  field they find. A new field or a new list arrives without being listed
  anywhere.
- **New events.** Every event is sent as it is. A hero's own events are shown
  at once on that player's screen.
- **New heroes and abilities.** A player's game runs the real rules for its
  own hero, so a new kit works online as soon as it works offline.
- **Balance changes.** Nothing here copies a number from `data.ts`.

## What the rules need to keep true

1. **State is plain data.** Numbers, strings, booleans, arrays, Sets, Maps and
   plain objects. Refer to another unit by its `id`, never by holding the
   object. (A physics handle such as `mover` is fine: it is recognised and
   left alone.)
2. **Everything in a list has a numeric `id`,** and things a hero makes carry
   the hero's unit id in `owner`.
3. **Everything that changes is in the state.** A value kept in a closure or a
   module variable cannot be sent or rewound.
4. **The same input gives the same result.** No `Math.random` and no clock in
   the rules. A player's game replays ticks, and both ends must agree.
5. **Outcomes are reported as events.** If a new kind of event reports what
   happened to someone (harm, healing, a death, a status), add its name to
   `SERVER_DECIDES` in `events.ts`, so a player's game waits for the server
   rather than announcing its own guess.

## Small things to tune, if wanted

- `policy.ts` lists which fields are rounded or kept private when sent to
  other players. Anything not listed is sent exactly to everyone, which always
  works; listing a field only makes it cheaper.
- `SOLID_STAND_INS` in `src/client/net/predict.ts` says how another player's
  shield or wall is made solid in a player's own run of the rules.
- `src/sim/bots/profiles.ts` tells the bots how to play each hero.

## Private parts of the rules this leans on

`internals.ts` reaches into a few things the rules keep private. Each is
checked when a match starts, with a message pointing at that file, so a rename
cannot go unnoticed:

- the id counter `nextId`, so each hero's creations are numbered from that
  hero's own range and a player's game arrives at the same ids as the server;
- the per-unit steps `stepEffects`, `stepHero`, `stepFallen`, `stepDummy`, `stepSummon`,
  `respawn` and `tickHeroTimers`, so a player's game can step its own hero
  and hold everyone else still.

Official hooks for these two things in `Sim` would let `internals.ts` go away.

## What is in here

| File | What it does |
| --- | --- |
| `wire.ts` | Bytes: compact whole numbers, floats, strings |
| `value.ts` | Any plain value, with repeated strings and shapes sent once |
| `state.ts` | Copying, comparing and restoring plain state |
| `snapshot.ts` | What changed since the last message, for each player |
| `policy.ts` | Which fields are rounded or private |
| `protocol.ts` | The messages themselves: hello, inputs, snapshot header |
| `events.ts` | Which events only the server may announce |
| `interp.ts` | Where something is between two ticks |
| `internals.ts` | The few private parts of the rules this needs |
| `arena.ts` | The maps online matches are played on, and what a room is played for |
| `objective.ts` | The objective of an online match: the view and the cart as list entries, its news as events |
