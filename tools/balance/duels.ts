// One against one duels between bots, to see how evenly the heroes are matched (see README.md beside this).
//
// Every pair of heroes is played many times in the duel's own yard, at the duel's own count and clock, each side
// played by a bot of the same skill with the same builds, and the two sides swapped each seed so that neither end
// of the yard favours anyone. What comes out is one line of JSON per duel.
//
//   npx tsx tools/balance/duels.ts [--seeds 24] [--skill 0.5,1] [--heroes warrior,cleric] [--builds standard|rolled]
//                                  [--target 10] [--minutes 10] [--workers 4] [--out duels.jsonl] [--set KEY=VALUE ...]
//                                  [--scale KEY=FACTOR ...] [--with a,b] [--first 1] [--shares no]
//                                  [--levels superEasy,hard --player 0.5 [--stand-ins 1]] [--size 2]
//
// The duel is played as the game plays one, with DUEL_TUNING's shares. `--set` changes a number in the rules for this
// run only, by its path in data.ts, so a change can be measured before it is made: `--set ROGUE.throwingKnives.damage=170`
// or `--set DUEL_TUNING.health.warrior=0.6`. `--scale PATH=FACTOR` multiplies what is there instead (1 if nothing is),
// and `--with a,b` plays only the pairs those heroes are in. `--first 101` starts the seeds there, for fresh duels to
// check a change found on the first ones. `--shares no` leaves DUEL_TUNING out, to compare with the team numbers.
//
// `--levels` plays a stand-in for the player against the bots of those settings instead, as a duel against bots is
// played: side a is the stand-in, a bot of skill `--player` with the standard build and nothing held back, and side b
// the other team's bot at that setting (BOT_SKILLS' foes, holding back as they do) with the forms it rolls. Every
// ordered pair is played, so each foe meets every hero, to see how tough each hero's bot is at each setting. The foe
// plays as `duelFoeAt` has it, DUEL_TUNING.bots included: `--set DUEL_TUNING.bots.cleric.superEasy=0.8`.
// `--stand-ins 1` plays one stand-in hero a seed (each in turn) instead of every one: each seed rolls each foe's forms
// once, and a foe's forms move its toughness as much as its hero does, so many seeds tell more than many stand-ins.
//
// `--size 2` plays two against two instead, to the duel's count for it: each seed draws four heroes, two a side
// (never two Menders on one side), so `--seeds` is the number of duels at each skill. With `--levels` too, the
// stand-in and a team mate's bot at the setting play two of the setting's bots, one duel a seed at each setting.

import { spawn } from 'node:child_process';
import { createWriteStream, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Bot, type BotWorld } from '../../src/sim/bots/brain';
import { BOT_SKILLS, type BotLevel, duelFoeAt } from '../../src/sim/bots/levels';
import { navFor } from '../../src/sim/bots/nav';
import { botBuild } from '../../src/sim/bots/profiles';
import * as DATA from '../../src/sim/data';
import { type Build, HERO_DATA, HERO_IDS, type HeroId, STANDARD_BUILD, TICK_RATE } from '../../src/sim/data';
import { BOT_LEVELS, type BotLevelId, DUEL, MATCH_YARD } from '../../src/sim/net/arena';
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
  /** A stand-in against the bots of a setting: a is the stand-in, at `player`'s skill, b the bot at this setting. */
  level?: BotLevelId;
  player?: number;
  /** Two against two: a's team mate and b's. */
  a2?: HeroId;
  b2?: HeroId;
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
  /** The forms each side played, and in two against two each team mate's. */
  build: [Build, Build];
  build2?: [Build, Build];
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
      // DUEL_TUNING.bots names only the heroes it moves, so a new one may be given there.
      if (at[k] === undefined && keys[0] === 'DUEL_TUNING') at[k] = {};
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
  const sim = new Sim(collision, MATCH_YARD, { practice: false, duel: job.shares !== false, pairs: job.shares !== false && job.a2 !== undefined });
  const rng = seededRng(job.seed);
  const forms = seededRng(job.seed ^ 0x5f0f3a17);
  const world: BotWorld = { sim, nav, rng, skill: job.skill };
  // Against a setting's bots, the stand-in plays at its own skill and each foe as that setting's bot of its hero does;
  // two against two, the stand-in's team mate plays as a team mate's bot does at the setting.
  const level = job.level ? BOT_LEVELS.indexOf(job.level) : -1;
  const playing = (as: BotLevel): BotWorld => ({ ...world, skill: as.skill, ...(as.ease ? { ease: as.ease } : {}) });
  const foe = job.level ? duelFoeAt(job.b, level) : null;
  const worlds: [BotWorld, BotWorld] = foe ? [{ ...world, skill: job.player ?? job.skill }, playing(foe)] : [world, world];
  const mates: [BotWorld, BotWorld] = job.level && job.b2 ? [playing(BOT_SKILLS[job.level].friends), playing(duelFoeAt(job.b2, level))] : worlds;
  // Odd seeds put a at the far end of the yard, so each pair is played from both ends.
  const aTeam = job.seed & 1;
  const rolled = (hero: HeroId): Build => botBuild(hero, forms, job.shares !== false);
  const pick = (hero: HeroId): Build => (job.builds === 'rolled' ? rolled(hero) : { ...STANDARD_BUILD });
  const builds: [Build, Build] = foe ? [{ ...STANDARD_BUILD }, rolled(job.b)] : [pick(job.a), pick(job.b)];
  const ua = sim.addHero(job.a, aTeam, 0, { body: 'male', build: builds[0] });
  const ub = sim.addHero(job.b, 1 - aTeam, 0, { body: 'female', build: builds[1] });
  const bots = [new Bot(worlds[0], ua), new Bot(worlds[1], ub)];
  // Two against two: each side's team mate, played as its side is.
  const builds2: [Build, Build] | undefined = job.a2 && job.b2 ? (foe ? [rolled(job.a2), rolled(job.b2)] : [pick(job.a2), pick(job.b2)]) : undefined;
  if (job.a2 && job.b2 && builds2) {
    bots.push(new Bot(mates[0], sim.addHero(job.a2, aTeam, 1, { body: 'female', build: builds2[0] })));
    bots.push(new Bot(mates[1], sim.addHero(job.b2, 1 - aTeam, 1, { body: 'male', build: builds2[1] })));
  }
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
    ...(builds2 ? { build2: builds2 } : {}),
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

/** A stand-in against each setting's bots: every ordered pair (the stand-in's hero, the foe's), each setting, each seed. */
export const levelJobsFor = (heroes: readonly HeroId[], seeds: number, levels: readonly BotLevelId[], player: number, target: number, minutes: number, first = 1, standIns = heroes.length): DuelJob[] => {
  const jobs: DuelJob[] = [];
  for (const level of levels)
    for (let seed = first; seed < first + seeds; seed++)
      // Fewer stand-in heroes a seed, taken in turn, play more seeds for as many duels: each seed rolls each foe's forms
      // once, and how strong a foe is hangs on its forms as much as on its hero.
      for (let i = 0; i < Math.min(standIns, heroes.length); i++) {
        const a = heroes[(seed * standIns + i) % heroes.length]!;
        for (const b of heroes) jobs.push({ a, b, seed, skill: player, builds: 'rolled', target, minutes, level, player });
      }
  return jobs;
};

/**
 * Two against two: each seed draws four heroes, two a side, never two Menders together (as a duel against bots picks
 * them), each skill, so every hero is played about as often with and against every other.
 */
export const pairJobsFor = (heroes: readonly HeroId[], seeds: number, skills: readonly number[], builds: DuelJob['builds'], target: number, minutes: number, first = 1): DuelJob[] => {
  const jobs: DuelJob[] = [];
  for (const skill of skills)
    for (let seed = first; seed < first + seeds; seed++) jobs.push({ ...pairDraw(heroes, seed), seed, skill, builds, target, minutes });
  return jobs;
};

/** A stand-in and a team mate's bot against two of a setting's bots: four heroes drawn for each seed, each setting. */
export const pairLevelJobsFor = (heroes: readonly HeroId[], seeds: number, levels: readonly BotLevelId[], player: number, target: number, minutes: number, first = 1): DuelJob[] => {
  const jobs: DuelJob[] = [];
  for (const level of levels)
    for (let seed = first; seed < first + seeds; seed++) jobs.push({ ...pairDraw(heroes, seed), seed, skill: player, builds: 'rolled', target, minutes, level, player });
  return jobs;
};

/** Four heroes for a seed, two a side: a Mender drawn beside another swaps with a hero of the other side who is not one. */
const pairDraw = (heroes: readonly HeroId[], seed: number): { a: HeroId; a2: HeroId; b: HeroId; b2: HeroId } => {
  const mends = (h: HeroId): boolean => HERO_DATA[h].role === 'mender';
  const draw = seededRng(seed ^ 0x2b7e1516);
  const left = [...heroes];
  for (let i = left.length - 1; i > 0; i--) {
    const j = Math.floor(draw() * (i + 1));
    [left[i], left[j]] = [left[j]!, left[i]!];
  }
  const [a, a2, b, b2] = left as [HeroId, HeroId, HeroId, HeroId];
  if (mends(a) && mends(a2)) return { a, a2: mends(b) ? b2 : b, b: mends(b) ? b : b2, b2: a2 };
  if (mends(b) && mends(b2)) return { a, a2: b2, b, b2: a2 };
  return { a, a2, b, b2 };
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
  const size = opt('size', '1') === '2' ? 2 : 1;
  const target = Number(opt('target', String(DUEL.target[size])));
  const minutes = Number(opt('minutes', String(DUEL.minutes)));
  const levels = opt('levels', '').split(',').filter(Boolean) as BotLevelId[];
  for (const l of levels) if (!BOT_LEVELS.includes(l)) throw new Error(`no bot setting ${l}`);
  const all = size === 2 && levels.length > 0
    ? pairLevelJobsFor(heroes, Number(opt('seeds', '24')), levels, Number(opt('player', '0.5')), target, minutes, Number(opt('first', '1')))
    : size === 2
    ? pairJobsFor(heroes, Number(opt('seeds', '24')), skills, builds, target, minutes, Number(opt('first', '1')))
    : levels.length > 0
    ? levelJobsFor(heroes, Number(opt('seeds', '24')), levels, Number(opt('player', '0.5')), target, minutes, Number(opt('first', '1')), Number(opt('stand-ins', String(heroes.length))))
    : jobsFor(heroes, Number(opt('seeds', '24')), skills, builds, target, minutes, opt('mirrors', 'yes') === 'yes', Number(opt('first', '1')));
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
