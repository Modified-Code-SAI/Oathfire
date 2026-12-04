# The abilities' clips

A few seconds of each hero's abilities being used in the practice yard, seen through the hero's own eyes, one
for every form of every button, 120 in all: `<form>.webm`, named as `src/sim/data.ts` names the form
(`cinderBolt`, `frostRing`, ...). The Heroes page plays the clip of the ability under the pointer
(`src/client/builds/preview.ts`). A form added later shows its painted picture until it is filmed: add it
to `FORMS` in `tools/clips/plan.mjs` and its name to `CLIPPED`.

They are VP9 at 640 x 360 and 20 pictures a second, without sound, about 160 KB each. To film them again:

    PAGES=4 node tools/clips/film.mjs clips-out  # every clip, as pictures (about 40 minutes)
    python3 tools/clips/encode.py clips-out      # cut and pack them here

`SET=standard` or `SET=forms` films only the standard forms or only the others; `ONLY=templar,shaman-q,noonstar`
films only some heroes, buttons or forms; `ONLY=sunhammer` packs only some forms.
