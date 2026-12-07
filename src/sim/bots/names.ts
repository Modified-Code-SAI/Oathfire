// Names for bots: short made-up call signs. The roster also marks each bot as
// a bot, so the game can label them however it likes.

const NAMES = [
  'Ash', 'Bram', 'Cinder', 'Dusk', 'Ember', 'Flint', 'Gale', 'Hollow', 'Iron', 'Juniper',
  'Kestrel', 'Lark', 'Moss', 'Nettle', 'Oakes', 'Pike', 'Quill', 'Rook', 'Sorrel', 'Thistle',
];

/** A bot name not already in `taken`. */
export const botName = (taken: ReadonlySet<string>, rng: () => number): string => {
  const start = Math.floor(rng() * NAMES.length);
  for (let i = 0; i < NAMES.length; i++) {
    const name = NAMES[(start + i) % NAMES.length]!;
    if (!taken.has(name)) return name;
  }
  return `Bot ${taken.size + 1}`;
};
