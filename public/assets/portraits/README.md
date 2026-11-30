# The heroes' pictures

One tall picture and one face of each hero, male and female, for the menu:

- `<hero>_<male|female>.webp`: 384 x 576, the hero from the knees up, on a clear background that fades
  out at the bottom. Shown beside the hero's abilities.
- `<hero>_<male|female>_face.webp`: 192 x 192, cut from the same picture around the head. Shown on the
  hero's button.

They are photographs of the game's own models: the same body, weapon and standing pose a player sees in
a match, lit like the last hour of sun with a light of the hero's own colour on their edge. Nothing in
them is painted by hand, so when a hero's model or weapon changes, take them again:

```
npm run dev                         (in one terminal)
node tools/portraits/capture.cjs    (in another; needs Playwright with Chromium)
```

`tools/portraits/capture.cjs` holds how each hero is stood and framed. `--only=warrior,druid` takes just
those heroes. The studio itself is `src/client/dev/portrait.ts`, which is served only by the dev server and
is not part of the published game.
