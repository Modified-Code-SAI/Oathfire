import { describe, expect, it } from 'vitest';
import { HERO_DATA } from '../../sim/data';
import { ARMS, HEFT, Heft, armsOf, chase, heftOf } from './heft';

const FRAME = 1 / 120;

/** A quick flick of the view to the right for a tenth of a second, then held still: the arms' lag, frame by frame. */
const flick = (weight: number, seconds = 1.2): number[] => {
  const heft = new Heft();
  const out: number[] = [];
  for (let t = 0; t < seconds; t += FRAME) {
    heft.step(FRAME, weight, t < 0.1 ? 40 : 0, 0, 0);
    out.push(heft.swayX);
  }
  return out;
};
/** The furthest the arms lag, how far they swing past where they rest, and how long until they have settled. */
const measure = (sway: number[]) => {
  const deepest = Math.min(...sway);
  const past = Math.max(0, ...sway);
  let last = sway.length - 1;
  while (last >= 0 && Math.abs(sway[last]!) <= Math.abs(deepest) * 0.08) last--;
  return { lag: -deepest, past, settled: (last + 1) * FRAME };
};

describe("the player's own arms", () => {
  it('weigh what each hero holds: plate and a mace heavy, the knives light, the bear heaviest and the cat lightest', () => {
    expect(heftOf('warrior', '')).toBeGreaterThan(1.2);
    expect(heftOf('templar', '')).toBeGreaterThan(1.2);
    expect(heftOf('rogue', '')).toBeLessThan(0.8);
    expect(heftOf('druid', 'bear')).toBeGreaterThan(Math.max(...Object.values(HEFT)));
    expect(heftOf('druid', 'cat')).toBeLessThan(heftOf('rogue', '') + 0.01);
    for (const hero of Object.keys(HERO_DATA) as Array<keyof typeof HEFT>) expect(HEFT[hero]).toBeGreaterThan(0);
  });

  it('keep the feel they had for a staff', () => {
    const plain = armsOf(1);
    expect(plain.lag).toBe(ARMS.lag);
    expect(plain.stiffness).toBeCloseTo(ARMS.stiffness, 9);
    expect(plain.damping).toBeCloseTo(ARMS.damping, 9);
    expect(plain.land).toBe(1);
  });

  it('lag a quick turn further and settle more slowly the heavier they are, with a swing past for plate', () => {
    const warrior = measure(flick(HEFT.warrior));
    const staff = measure(flick(1));
    const rogue = measure(flick(HEFT.rogue));
    const bear = measure(flick(1.8));
    expect(warrior.lag).toBeGreaterThan(staff.lag * 1.15);
    expect(rogue.lag).toBeLessThan(staff.lag * 0.85);
    expect(bear.lag).toBeGreaterThan(warrior.lag);
    expect(warrior.settled).toBeGreaterThan(rogue.settled * 1.3);
    // Plate swings a little past where it rests on its way back; the knives hardly at all.
    expect(warrior.past).toBeGreaterThan(warrior.lag * 0.03);
    expect(rogue.past).toBeLessThan(warrior.past * 0.5);
    // Still only centimetres.
    expect(bear.lag).toBeLessThan(0.07);
  });

  it('trail a sideways run and lean into it, more for heavy arms, and come back at a standstill', () => {
    const run = (weight: number, strafe: number) => {
      const heft = new Heft();
      const slides: number[] = [];
      for (let t = 0; t < 1; t += FRAME) {
        heft.step(FRAME, weight, 0, 0, strafe);
        slides.push(heft.slide);
      }
      return { heft, slides };
    };
    const right = run(HEFT.warrior, ARMS.run).heft;
    // Running right, the arms fall behind to the left and lean over to the right (a turn the other way about the eye).
    expect(right.slide).toBeLessThan(0);
    expect(right.lean).toBeLessThan(0);
    const left = run(HEFT.warrior, -ARMS.run).heft;
    expect(left.slide).toBeCloseTo(-right.slide, 6);
    expect(Math.abs(run(HEFT.rogue, ARMS.run).heft.lean)).toBeLessThan(Math.abs(right.lean) * 0.6);
    // Under three degrees and two centimetres for arms in plate.
    expect(Math.abs(right.lean)).toBeLessThan((3.5 * Math.PI) / 180);
    expect(Math.abs(right.slide)).toBeLessThan(0.02);
    // Taken up over a few frames rather than at once.
    const { slides } = run(1, ARMS.run);
    expect(Math.abs(slides[0]!)).toBeLessThan(Math.abs(slides[slides.length - 1]!) * 0.15);
    // Stopping, they come back to rest.
    for (let i = 0; i < 240; i++) right.step(FRAME, HEFT.warrior, 0, 0, 0);
    expect(Math.abs(right.slide)).toBeLessThan(1e-4);
  });

  it('take a landing harder the heavier they are', () => {
    const push = (weight: number, speed: number): number => {
      const heft = new Heft();
      heft.step(FRAME, weight, 0, 0, 0);
      return heft.land(speed);
    };
    expect(push(1, 9)).toBeCloseTo(9 * ARMS.land, 6);
    expect(push(HEFT.warrior, 9)).toBeGreaterThan(push(1, 9) * 1.2);
    expect(push(HEFT.rogue, 9)).toBeLessThan(push(1, 9) * 0.8);
    expect(push(1, 40)).toBe(ARMS.landMost);
  });
});

describe('the spring that the arms and the held weapon both ride on', () => {
  it('takes each frame in two half steps, as each of them worked it out for itself before it was shared', () => {
    const cases: Array<[number, number, number]> = [[260, 18, 0], [230, 16, 0], [170, 13, 0], [90, 9.5, 0.4], [40, 30, -2]];
    for (const [stiffness, damping, target] of cases) {
      const s = { x: 0.3, v: -1.2 };
      let x = 0.3, v = -1.2;
      for (let i = 0; i < 600; i++) {
        const dt = i % 7 === 0 ? 1 / 20 : 1 / 144;
        const h = dt / 2;
        for (let k = 0; k < 2; k++) {
          v += ((target - x) * stiffness - v * damping) * h;
          x += v * h;
        }
        expect(chase(s, dt, target, stiffness, damping)).toBe(x);
        expect(s.v).toBe(v);
      }
      // And it comes to rest on what it chases.
      expect(s.x).toBeCloseTo(target, 3);
    }
  });
});
