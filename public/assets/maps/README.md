# Map pictures

- `<map>.webp` (288 by 162): the map's card on the Play page.
- `<map>-wide.webp` (2400 by 1080): the picture behind the loading screen while the map is raised. Drawn by the
  game itself at high quality, with the play-test handle: `?debug&manual&menu&quality=high`, then
  `__oathfire.begin({ mode: 'skirmish', game: 'emberRun', map })`, `__oathfire.menu.close()`, the `#ui` layer
  hidden, and `__oathfire.eye(at, look, 46)` to place the camera. The views used:
  - vowbridge: eye `[34, 5, 24]`, looking at `[4, 7, -4]` (the bridge from the river)
  - bellgarth: eye `[1, 1.7, 46.5]`, looking at `[0, 6, 16]` (the road up to the abbey gate)
  - harrowmill: eye `[6, 2.2, 16]`, looking at `[-13, 8, 0]` (the windmill)
  - fanewood: eye `[1, 1.7, 30]`, looking at `[0, 3, 0]` (the road through the precinct gate to the temple)
