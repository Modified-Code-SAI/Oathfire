// One against one duels between bots, to see how evenly the heroes are matched (see README.md beside this).
//
// Every pair of heroes is played many times in the duel's own yard, at the duel's own count and clock, each side
// played by a bot of the same skill with the same builds, and the two sides swapped each seed so that neither end
// of the yard favours anyone. What comes out is one line of JSON per duel.
//
//   npx tsx tools/balance/duels.ts [--seeds 24] [--skill 0.5,1] [--heroes warrior,cleric] [--builds standard|rolled]
//                                  [--target 10] [--minutes 10] [--workers 4] [--out duels.jsonl] [--set KEY=VALUE ...]
//                                  [--scale KEY=FACTOR ...] [--with a,b] [--first 1] [--shares no]
//
// The duel is played as the game plays one, with DUEL_TUNING's shares. `--set` changes a number in the rules for this
// run only, by its path in data.ts, so a change can be measured before it is made: `--set ROGUE.throwingKnives.damage=170`
// or `--set DUEL_TUNING.health.warrior=0.6`. `--scale PATH=FACTOR` multiplies what is there instead (1 if nothing is),
// and `--with a,b` plays only the pairs those heroes are in. `--first 101` starts the seeds there, for fresh duels to
// check a change found on the first ones. `--shares no` leaves DUEL_TUNING out, to compare with the team numbers.

import { spawn } from 'node:child_process';
import { createWriteStream, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Bot, type BotWorld } from '../../src/sim/bots/brain';
import { navFor } from '../../src/sim/bots/nav';
import { botBuild } from '../../src/sim/bots/profiles';
import * as DATA from '../../src/sim/data';
import { type Build, HERO_IDS, type HeroId, STANDARD_BUILD, TICK_RATE } from '../../src/sim/data';
import { DUEL, MATCH_YARD } from '../../src/sim/net/arena';
import { MapCollision, initPhysics } from '../../src/sim/physics';
import { rng as seededRng } from '../../src/client/rng';
import { Sim } from '../../src/sim/sim';
import type { InputCmd } from '../../src/sim/types';

export interface DuelJob {
  a: HeroId;
  b: HeroId;
  seed: number;
  skill: number;
  builds: 'standard' | 'rolled';
  target: number;
  minutes: number;
  /** False to play the heroes' team numbers, without DUEL_TUNING's shares (to see what the shares do). */
  shares?: boolean;
}

export interface DuelResult extends DuelJob {
  /** Defeats each side scored: [a's, b's]. */
  score: [number, number];
  /** 0 if a won, 1 if b, -1 for a draw. */
  winner: number;
  seconds: number;
  /** Damage each side dealt to the other's hero, and healing and shielding each gave itself. */
  dealt: [number, number];
  mended: [number, number];
  /** Damage by ability, each side. */
  by: [Record<string, number>, Record<string, number>];
  /** The forms each side played. */
  build: [Build, Build];
}

const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1]! : fallback;
};
/** Every `--set PATH=VALUE`, and every `--scale PATH=FACTOR` (the number as it stands, or 1 if unnamed, times FACTOR). */
const sets = (): string[] => args.flatMap((a, i) => ((a === '--set' || a === '--scale') && args[i + 1] ? [`${a === '--scale' ? '*' : ''}${args[i + 1]!}`] : []));

/** Changes numbers in the rules' tables for this process, by path: `ROGUE.abilities.throwingKnives.damage=95`. */
export const applySets = (list: readonly string[]): void => {
  for (const s of list) {
    const scale = s.startsWith('*');
    const [path, value] = (scale ? s.slice(1) : s).split('=') as [string, string];
    const keys = path.split('.');
    let at: Record<string, unknown> = DATA as unknown as Record<string, unknown>;
    for (const k of keys.slice(0, -1)) {
      const next = at[k];
      if (next === undefined || next === null || typeof next !== 'object') throw new Error(`no ${k} in ${path}`);
      at = next as Record<string, unknown>;
    }
    const last = keys[keys.length - 1]!;
    // DUEL_TUNING's tables name only what they change, so a new name may be given there.
    if (!(last in at) && keys[0] !== 'DUEL_TUNING') throw new Error(`no ${last} in ${path}`);
    const was = at[last];
    const now = scale ? (typeof was === 'number' ? was : 1) * Number(value) : typeof was === 'number' || was === undefined ? Number(value) : typeof was === 'boolean' ? value === 'true' : value;
    try {
      at[last] = now;
    } catch {
      throw new Error(`${path} cannot be changed: its table is frozen`);
    }
    if (at[last] !== now) throw new Error(`${path} cannot be changed: its table is frozen`);
  }
};

let ready: Promise<void> | null = null;
let collision: MapCollision | null = null;
let nav: ReturnType<typeof navFor> | null = null;

/** Plays one duel to its end and says how it went. */
export const playDuel = async (job: DuelJob): Promise<DuelResult> => {
  await (ready ??= initPhysics());
  collision ??= new MapCollision(MATCH_YARD);
  nav ??= navFor(MATCH_YARD, collision);
  const sim = new Sim(collision, MATCH_YARD, { practice: false, duel: job.shares !== false });
  const rng = seededRng(job.seed);
  const forms = seededRng(job.seed ^ 0x5f0f3a17);
  const world: BotWorld = { sim, nav, rng, skill: job.skill };
  // Odd seeds put a at the far end of the yard, so each pair is played from both ends.
  const aTeam = job.seed & 1;
  const pick = (hero: HeroId): Build => (job.builds === 'rolled' ? botBuild(hero, forms, job.shares !== false) : { ...STANDARD_BUILD });
  const builds: [Build, Build] = [pick(job.a), pick(job.b)];
  const ua = sim.addHero(job.a, aTeam, 0, { body: 'male', build: builds[0] });
  const ub = sim.addHero(job.b, 1 - aTeam, 0, { body: 'female', build: builds[1] });
  const bots = [new Bot(world, ua), new Bot(world, ub)];
  const side = (team: number): 0 | 1 => (team === aTeam ? 0 : 1);
  const score: [number, number] = [0, 0];
  const dealt: [number, number] = [0, 0];
  const mended: [number, number] = [0, 0];
  const by: [Record<string, number>, Record<string, number>] = [{}, {}];
  const inputs = new Map<number, InputCmd>();
  const limit = job.minutes * 60 * TICK_RATE;
  let t = 0;
  for (; t < limit; t++) {
    for (const bot of bots) inputs.set(bot.unit.id, bot.think());
    sim.step(inputs);
    for (const ev of sim.events) {
      if (ev.type === 'damage') {
        const target = sim.unit(ev.target);
        if (!target?.hero) continue;
        const s = side(target.team) === 0 ? 1 : 0;
        dealt[s] += ev.amount;
        by[s][ev.ability] = (by[s][ev.ability] ?? 0) + ev.amount;
      } else if (ev.type === 'heal' || ev.type === 'shield') {
        const target = sim.unit(ev.target);
        if (!target?.hero) continue;
        mended[side(target.team)] += ev.amount;
      } else if (ev.type === 'death') {
        const u = sim.unit(ev.unit);
        if (!u?.hero) continue;
        score[side(u.team) === 0 ? 1 : 0]++;
      }
    }
    sim.events = [];
    if (score[0] >= job.target || score[1] >= job.target) break;
  }
  const winner = score[0] === score[1] ? -1 : score[0] > score[1] ? 0 : 1;
  const round = (r: Record<string, number>): Record<string, number> =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v)]));
  return {
    ...job,
    score,
    winner,
    seconds: Math.round(t / TICK_RATE),
    dealt: [Math.round(dealt[0]), Math.round(dealt[1])],
    mended: [Math.round(mended[0]), Math.round(mended[1])],
    by: [round(by[0]), round(by[1])],
    build: builds,
  };
};

/** Every duel asked for: each unordered pair of the heroes (mirrors too, as a check on noise), each skill, each seed. */
export const jobsFor = (heroes: readonly HeroId[], seeds: number, skills: readonly number[], builds: DuelJob['builds'], target: number, minutes: number, mirrors = true, first = 1): DuelJob[] => {
  const jobs: DuelJob[] = [];
  for (const skill of skills)
    for (let i = 0; i < heroes.length; i++)
      for (let j = mirrors ? i : i + 1; j < heroes.length; j++)
        for (let seed = first; seed < first + seeds; seed++) jobs.push({ a: heroes[i]!, b: heroes[j]!, seed, skill, builds, target, minutes });
  return jobs;
};

const worker = async (file: string, part: number, parts: number): Promise<void> => {
  applySets(sets());
  const jobs = (JSON.parse(readFileSync(file, 'utf8')) as DuelJob[]).filter((_, i) => i % parts === part);
  for (const job of jobs) process.stdout.write(JSON.stringify(await playDuel(job)) + '\n');
};

const main = async (): Promise<void> => {
  const heroes = (opt('heroes', HERO_IDS.join(',')).split(',') as HeroId[]).filter((h) => HERO_IDS.includes(h));
  const skills = opt('skill', '0.5').split(',').map(Number);
  const builds = opt('builds', 'standard') as DuelJob['builds'];
  const all = jobsFor(heroes, Number(opt('seeds', '24')), skills, builds, Number(opt('target', String(DUEL.target[1]))), Number(opt('minutes', String(DUEL.minutes))), opt('mirrors', 'yes') === 'yes', Number(opt('first', '1')));
  // `--with a,b` keeps only the pairs that have one of those heroes in them.
  const withs = opt('with', '').split(',').filter(Boolean);
  const picked = withs.length > 0 ? all.filter((j) => withs.includes(j.a) || withs.includes(j.b)) : all;
  // `--shares no` plays the team numbers, as duels were before DUEL_TUNING.
  const jobs = opt('shares', 'yes') === 'no' ? picked.map((j) => ({ ...j, shares: false })) : picked;
  const out = opt('out', 'duels.jsonl');
  const file = `${out}.jobs.json`;
  writeFileSync(file, JSON.stringify(jobs));
  const parts = Number(opt('workers', '4'));
  const sink = createWriteStream(out);
  const self = fileURLToPath(import.meta.url);
  const started = Date.now();
  let done = 0;
  await Promise.all(
    Array.from({ length: parts }, (_, part) => new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, ['--import', 'tsx', self, '--worker', file, '--part', String(part), '--parts', String(parts), ...args.flatMap((a, i) => ((a === '--set' || a === '--scale') && args[i + 1] ? [a, args[i + 1]!] : []))], { stdio: ['ignore', 'pipe', 'inherit'] });
      let rest = '';
      child.stdout.on('data', (chunk: Buffer) => {
        const lines = (rest + chunk.toString()).split('\n');
        rest = lines.pop()!;
        for (const line of lines) {
          sink.write(line + '\n');
          done++;
          if (done % 50 === 0) process.stderr.write(`${done}/${jobs.length} duels, ${Math.round((Date.now() - started) / 1000)} s\n`);
        }
      });
      child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`worker ${part} stopped with ${code}`))));
    })),
  );
  sink.end();
  process.stderr.write(`${done} duels in ${Math.round((Date.now() - started) / 1000)} s -> ${out}\n`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const w = args.indexOf('--worker');
  if (w >= 0) await worker(args[w + 1]!, Number(opt('part', '0')), Number(opt('parts', '1')));
  else await main();
}
