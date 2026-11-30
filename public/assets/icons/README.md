# The abilities' pictures

One painted picture of each of the forty abilities, and of each other form a button can take,
`<ability>.webp`, 160 x 160. The name is the ability's or the form's own name in `src/sim/data.ts`
(`hurledAxe`, `frostRing`, `rimewall`, ...). The menu shows them beside each
ability's description, and the display shows them on the ability bar and in the ult dial, where the
smallest is about 50 pixels across, so each one is a single bold subject on a dark ground.

They were painted by Stable Diffusion XL from a written description of what the ability does. Everything
needed to paint one again is in `tools/icons/`:

- `icons.json`: for each ability, its colours and the description it was painted from.
- `gen_icons.ps1`: paints every ability at a few seeds (it runs on the art machine, through its
  `gen-image.ps1`; the paths at the top are that machine's).
- `chosen.json`: which try was kept for each ability, and how it was cut. One marked "made" was put
  together from several paintings, for a subject that needs two or three of a thing.
- `pack.py`: cuts the chosen pictures square, reduces them and writes the files here.
- `sheet.py` lays several tries side by side to choose from, and `apply.py` records a changed description
  and sets aside the pictures painted from the old one.

To change one: edit its description in `icons.json`, paint it again with
`gen_icons.ps1 -Only <ability>`, name the try you like in `chosen.json` and run `pack.py chosen.json`.
No prompt names a game, a studio or an artist; keep it that way.

`src/client/hud/art.test.ts` fails if an ability has no picture here.

## Stand-ins waiting for their paintings

The sixty other forms of the templar, necromancer, rogue, druid, cleric and shaman carry stand-in pictures
for now: the standard picture of the same button, a little greyed, with a II or III mark in the corner.
They are not in `icons.json` or `chosen.json`. To replace one, add it to `icons.json`, paint it as above and
let `pack.py` overwrite the file; nothing else refers to them. When the last one is painted, delete this note.

Two standard forms are also waiting, because the art machine could not be reached when they were added:
Radiant Rebuff (`radiantRebuff.webp`, drawn by hand) and Shielding Vow (`shieldingVow.webp`, the shield of
light cut from the Winged Vow painting). `tools/icons/standins.py` made both. Their descriptions are already
in `icons.json`; paint them as above, add the chosen try to `chosen.json` and let `pack.py` overwrite the files.
