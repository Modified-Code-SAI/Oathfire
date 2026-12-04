# The abilities' clips

A few seconds of each hero's abilities being used in the practice yard, seen through the hero's own eyes, one
for the standard form of every button: `<form>.webm`, named as `src/sim/data.ts` names the form
(`cinderBolt`, `frostRing`, ...). The Heroes page plays the clip of the ability under the pointer
(`src/client/builds/preview.ts`). Other forms show their painted picture until they are filmed: add the
form to `tools/clips/plan.mjs` and its name to `CLIPPED`.

They are VP9 at 640 x 360 and 20 pictures a second, without sound, about 150 KB each. To film them again:

    node tools/clips/film.mjs clips-out          # every clip, as pictures (about 15 minutes over PAGES=4)
    python3 tools/clips/encode.py clips-out      # cut and pack them here

`ONLY=templar,shaman-q` films only some heroes or buttons; `ONLY=sunhammer` packs only some forms.
