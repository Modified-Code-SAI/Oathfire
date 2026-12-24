# Map pictures

- `<map>.webp` (288 by 162): the map's card on the Play page.
- `<map>-wide.webp` (2400 by 1080): the picture behind the loading screen while the map is raised. Drawn by the
  game itself at high quality, with the play-test handle: `?debug&manual&menu&quality=high`, then
  `__oathfire.begin({ mode: 'skirmish', game: 'emberRun', map })`, `__oathfire.menu.close()`, the `#ui` layer
  hidden, and `__oathfire.eye(at, look, 46)` to place the camera. The views used:
  - vowbridge: eye `[34, 5, 24]`, looking at `[4, 7, -4]` (the bridge from the river)
  - bellgarth: eye `[-1.5, 1.7, 47.5]`, looking at `[-3, 5.5, 22]` (the road up the hill to the arch, the press house and the bell tower)
  - harrowmill: eye `[6, 2.2, 16]`, looking at `[-13, 8, 0]` (the windmill)
  - fanewood: eye `[-4.5, 1.7, 34]`, looking at `[0, 4, 2]` (the old way through the precinct gate, up to the temple)
  - hewnhollow: eye `[13, 2.2, 34]`, looking at `[3, -1.5, 4]` (across the east pit from the haul road's head: the crane, the timber stair and the court)
  - crucible: eye `[0, 6.2, 29]`, looking at `[0, 5.2, -22]` (the obsidian monolith hall, glowing volcanic fissure sanctum, twin braziers and caldera peaks)
