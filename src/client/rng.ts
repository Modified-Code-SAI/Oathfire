// A small repeatable source of random numbers (Mulberry32). The same seed gives the same numbers on every
// computer, so scenery is the same on every load, the day's challenges are the same for everyone, and a match
// against bots can be played again exactly when testing.

/** A maker of numbers from 0 up to, but not reaching, 1. */
export const rng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/**
 * An older and plainer maker of numbers from 0 up to, but not reaching, 1. The drifting scenery (leaves, dust
 * motes, chimney smoke, birds, flames, billows) was laid out with it, each writing it out again. It is kept beside
 * `rng`, giving the numbers it always gave, so that all of that stays exactly where it is.
 */
export const plainRng = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};
