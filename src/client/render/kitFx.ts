// Spell effects for every hero's kit, built on the toolkit in `fx.ts`.
//
// The rules say what happened; this draws it. One dominant colour per hero, so a glance tells
// whose work it is: steel and ember for the warrior, gold for the templar, fire and frost for the
// pyromancer, grave-green for the necromancer, violet and venom for the rogue, leaf for the druid,
// dawn-teal for the cleric, storm-blue for the shaman. Anything an enemy has laid on the ground or
// stood up in the air carries a red rim, whatever its own colour.
//
// This file is the switch: it hears each thing that happened and hands it to the part that draws it. Each
// hero's own effects are in a file of their own under `kit/`, beside the pieces they share: the marks they
// are all drawn with (brush.ts), shots, circles on the ground, shields and walls, totems, and lines held between
// two bodies.

import * as THREE from 'three';
import { CLERIC, DRUID, ROGUE, TEMPLAR } from '../../sim/data';
import type { WorldView } from '../world';
import type { SimEvent } from '../../sim/types';
import { type Effects, FIRE, type RGB, UP, holyFireMap, tv } from './fx';
import { keptJetMaterial } from './billow';
import { keptWallLight } from './lightwall';
import { beamMaterial, blastMaterial, boltMaterial, shaftMaterial, shellMaterial } from './lightShapes';
import { lightningMaterial } from './lightning';
import { ribbonMaterial } from './ribbon';
import { shardMaterial, streakMaterial } from './streaks';
import {
  ZONE_STYLE,
  energyBeamMaterial,
  keptAegisDomeMaterial,
  shieldPaneMaterial,
  shockRingMaterial,
  slashMaterial,
  zoneSurfaceMaterial,
} from './vfxShaders';
import { FOE_GLOW } from '../teamColors';
import { Barriers } from './kit/barriers';
import { Brush } from './kit/brush';
import { Channels } from './kit/channels';
import { ClericFx } from './kit/cleric';
import { DruidFx } from './kit/druid';
import { NecromancerFx } from './kit/necromancer';
import { BLOOD, BY_ABILITY, DAWN, DUSK, GRAVE, LEAF, RAMS, STEEL, STORM, SUN, WHITE } from './kit/palettes';
import { domeMat } from './kit/pictures';
import { PyromancerFx } from './kit/pyromancer';
import { RogueFx } from './kit/rogue';
import { ShamanFx } from './kit/shaman';
import { Shots } from './kit/shots';
import { Summons } from './kit/summons';
import { TemplarFx } from './kit/templar';
import { Trails } from './kit/trails';
import type { HeroFx, KitFxHost } from './kit/views';
import { WarriorFx } from './kit/warrior';
import { Zones } from './kit/zones';

/** Checks if a beam segment terminated on static map geometry; returns the wall/floor normal or null for mid-air/unit hits. */
const beamHitNormal = (
  sim: WorldView,
  start: { x: number; y: number; z: number },
  end: { x: number; y: number; z: number },
): THREE.Vector3 | null => {
  const dx = end.x - start.x, dy = end.y - start.y, dz = end.z - start.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.05) return null;
  const hit = sim.collision.raycast(start, { x: dx / len, y: dy / len, z: dz / len }, len + 0.35);
  if (!hit || Math.abs(hit.distance - len) > 0.38) return null;
  return new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
};

export class KitFx {
  private readonly b: Brush;
  private readonly shots: Shots;
  private readonly zones: Zones;
  private readonly barriers: Barriers;
  private readonly summons: Summons;
  private readonly channels: Channels;
  private readonly warrior: WarriorFx;
  private readonly templar: TemplarFx;
  private readonly pyromancer: PyromancerFx;
  private readonly necromancer: NecromancerFx;
  private readonly rogue: RogueFx;
  private readonly druid: DruidFx;
  private readonly cleric: ClericFx;
  private readonly shaman: ShamanFx;
  private readonly trails: Trails;
  /** The heroes' own effects, asked in turn for what is theirs to draw. */
  private readonly heroes: readonly HeroFx[];
  private drip = 0;

  constructor(fx: Effects, host: KitFxHost) {
    this.b = new Brush(fx, host);
    this.channels = new Channels(this.b);
    this.warrior = new WarriorFx(this.b);
    this.templar = new TemplarFx(this.b);
    this.rogue = new RogueFx(this.b);
    this.druid = new DruidFx(this.b);
    this.zones = new Zones(this.b);
    this.barriers = new Barriers(this.b, this.warrior);
    this.summons = new Summons(this.b);
    this.pyromancer = new PyromancerFx(this.b, this.zones);
    this.necromancer = new NecromancerFx(this.b, this.channels);
    this.cleric = new ClericFx(this.b, this.zones);
    this.shaman = new ShamanFx(this.b, this.zones);
    this.shots = new Shots(this.b, this.warrior, this.necromancer, this.shaman);
    this.trails = new Trails(this.b);
    this.heroes = [this.warrior, this.templar, this.pyromancer, this.necromancer, this.rogue, this.druid, this.cleric, this.shaman];
  }

  /** Draws one thing that happened in the rules. */
  handle(ev: SimEvent, sim: WorldView): void {
    const { fx } = this.b;
    switch (ev.type) {
      case 'fire':
        this.shots.shotFired(ev, sim);
        break;
      case 'impact':
        this.shots.shotHit(ev, sim);
        break;
      case 'damage': {
        const palette = BY_ABILITY[ev.ability] ?? FIRE;
        const p = tv(ev.pos);
        this.b.sparks(p, null, palette, ev.amount >= 400 ? 9 : 5, 5, 0.15, 4);
        if (ev.ability === 'kilnbreath') this.pyromancer.burned(ev, sim);
        if (ev.ability === 'witheringGrasp') this.necromancer.gulp(sim, ev.source, ev.target, ev.killed);
        if (RAMS.has(ev.ability)) this.warrior.rammed(sim, ev);
        if (ev.ability === 'killingMark') {
          this.b.flash(p, DUSK.hot, 1.6, 0.25);
          this.b.sparks(p, null, DUSK, 16, 10, 0.18, 2);
          this.b.shock(0.35, p);
        }
        if (ev.ability === 'dirgeOfDusk') this.cleric.duskFalls(sim, ev.target);
        else if (ev.ability === 'hundredKnives') this.rogue.knivesStrike(sim, ev);
        else if (ev.ability === 'riftcleave') this.warrior.riftCaught(sim, ev.target);
        else if (ev.ability === 'paleAcre') this.necromancer.draught(sim, ev.source, ev.target);
        break;
      }
      case 'heal': {
        const unit = sim.unit(ev.target);
        const palette = BY_ABILITY[ev.ability] ?? DAWN;
        if (unit && this.b.seen(sim, unit)) this.b.motes(unit, palette.hot, palette.mid, ev.amount >= 300 ? 6 : 3);
        break;
      }
      case 'shield': {
        const unit = sim.unit(ev.target);
        if (!unit || !this.b.seen(sim, unit)) break;
        // The cleric's shield of holy light is worn for as long as it lasts. Every other shield is a shell that flares and is gone.
        if (ev.ability === 'shieldingVow') this.cleric.holyShield(unit, ev.duration);
        else this.b.shell(unit, (BY_ABILITY[ev.ability] ?? SUN).paintMid, 0.7);
        break;
      }
      case 'immune': {
        const p = tv(ev.pos);
        this.b.flash(p, WHITE, 0.5, 0.14);
        this.b.sparks(p, null, SUN, 4, 4, 0.1, 2);
        this.zones.domeRipple(sim, ev);
        break;
      }
      case 'death': {
        const unit = sim.unit(ev.unit);
        this.rogue.fell(ev);
        this.channels.endChannel(ev.unit);
        this.cleric.endSweep(ev.unit);
        this.pyromancer.fell(ev);
        this.druid.anchored.delete(ev.unit);
        if (unit?.hero) {
          const tint: RGB = this.b.friendly(unit.team) ? [0.5, 1.0, 1.6] : [FOE_GLOW[0], FOE_GLOW[1], FOE_GLOW[2]];
          this.b.motes(unit, tint, [1.2, 1.2, 1.2], 16, 0.18);
          this.b.flash(this.b.v3.set(ev.pos.x, ev.pos.y + 1, ev.pos.z), tint, 1.8, 0.3);
        }
        break;
      }
      case 'respawn': {
        const unit = sim.unit(ev.unit);
        if (!unit?.hero) break;
        const at = tv(unit.pos);
        this.b.pillar(at, 0.7, 4.5, [1.0, 0.92, 0.7], 0.7);
        this.b.wave(at, 2, [1.0, 0.92, 0.7], 0.5, 0.8, true);
        this.b.motes(unit, [1.5, 1.3, 0.8], [1.0, 0.7, 0.3], 10);
        break;
      }
      case 'frozen': {
        const unit = sim.unit(ev.unit);
        // A frozen dummy grows its own ice. Anything else that holds one is drawn here, as on a hero.
        if (unit && (!unit.dummy || ev.ability !== 'frostRing')) this.b.hold(unit, ev.duration, ev.ability);
        break;
      }
      case 'stun': {
        const unit = sim.unit(ev.unit);
        if (unit) this.b.stars(unit, ev.duration);
        break;
      }
      case 'cleanse':
        this.cleric.cleansedNow(ev, sim);
        break;
      case 'cast':
        this.cast(ev, sim);
        break;
      case 'jump': {
        // A second jump is kicked off the air itself: a puff where the feet were.
        const unit = ev.air ? sim.unit(ev.unit) : undefined;
        if (unit && this.b.seen(sim, unit)) this.b.puff(tv(unit.pos), [0.86, 0.9, 0.78], [0.96, 0.97, 0.92], 5, [0.35, 1.0], 0.4, 1.2);
        break;
      }
      case 'burst':
        this.burst(ev, sim);
        break;
      case 'melee': {
        const unit = sim.unit(ev.unit);
        if (!unit || !this.b.seen(sim, unit)) break;
        // Their own beast's blows the player sees from behind its head: claw marks torn across what they struck at.
        const mine = unit === this.b.host.me();
        switch (ev.ability) {
          case 'elderbear':
          case 'denkeeper':
            if (mine) this.druid.rake(sim, unit, LEAF, 4, 1.5, 2.1);
            else this.b.slash(unit, 3.2, LEAF, 1, 1.5);
            break;
          case 'redmaw':
            if (mine) this.druid.rake(sim, unit, BLOOD, 4, 1.5, 2.1);
            else this.b.slash(unit, 3.2, BLOOD, 1, 1.5);
            break;
          case 'direCat':
          case 'stalkingCat':
          case 'boundingCat':
            if (mine) this.druid.rake(sim, unit, LEAF, 3, 1, 1.6);
            else this.b.slash(unit, 2.2, LEAF, 3, 1);
            break;
          case 'tollingMace':
            // The whole arc of the mace, in gold.
            this.b.slash(unit, TEMPLAR.tollingMace.reach, { ...SUN, paintHot: SUN.paintMid }, 1, 1.25, true);
            break;
          case 'knifework':
            // Short and quick: two thin cuts.
            this.b.slash(unit, ROGUE.knifework.reach, DUSK, 2, 0.75, true);
            break;
          case 'whipvine':
            this.druid.lash(sim, unit, DRUID.whipvine.reach, DRUID.whipvine.arcDegrees);
            break;
          default:
            this.b.slash(unit, 1.6, GRAVE, 1, 0.8);
            break;
        }
        break;
      }
      case 'arc':
        if (ev.ability === 'passingGrace') {
          // Light handed on from one friend to the next. There is nothing of the storm in it.
          const to = tv(ev.to);
          this.b.link(tv(ev.from), to.clone(), DAWN, 0.06, 0.4);
          this.b.flash(to, DAWN.hot, 0.9, 0.3);
        } else if (ev.ability === 'stormleash') {
          // Each bite of the leash, from the fork that holds it.
          this.b.lightning(this.b.muzzle(sim, ev.unit, new THREE.Vector3()), this.b.lowered(tv(ev.to)), STORM, 0.03, 0.14);
        } else if (ev.ability === 'thunderhead') {
          this.b.lightning(this.b.crown(sim, ev.unit, ev.from), tv(ev.to), STORM, 0.07);
        } else if (ev.ability === 'walkingStorm') {
          // From under his own storm, a bolt that starts a hand's width over the eye is a white wall. It starts higher, and thinner.
          const mine = ev.unit === this.b.host.me().id;
          const from = tv(ev.from);
          if (mine) from.y += 2.4;
          this.b.lightning(from, tv(ev.to), STORM, mine ? 0.03 : 0.06);
          // And it crawls over whoever it strikes, so that a strike reads on the foe and not only in the sky. Without the
          // glow round them: it strikes so often that they would stand wrapped in it the whole time.
          this.shaman.shocked(sim, ev.to, false);
        } else if (ev.ability === 'skyfork') {
          // The chain: the arc leaps on from whoever it struck to the next, thick and bright, and earths there too.
          const from = tv(ev.from), to = tv(ev.to);
          // Thin and crooked, so that it reads as lightning and not as a beam, and it stays a moment after the flash.
          this.b.lightning(from, to, STORM, 0.036, 0.38, false, 2);
          this.b.lightning(from.clone(), to.clone(), STORM, 0.016, 0.28, false, 2.4);
          this.b.ring(to, UP, 0.45, STORM.paintMid, 0.22);
          this.shaman.shocked(sim, ev.to);
        } else {
          this.b.lightning(tv(ev.from), tv(ev.to), STORM, 0.045);
        }
        break;
      case 'channelStart':
        if (ev.ability === 'kilnbreath') this.pyromancer.startFlame(ev.unit);
        else if (ev.ability === 'reproach') this.cleric.startSweep(ev.unit, DAWN, CLERIC.reproach.range, CLERIC.reproach.beamRadius * 0.6, true);
        else if (ev.ability === 'rootfast') this.druid.anchor(sim, ev.unit);
        else {
          this.channels.startChannel(ev.unit, ev.target, ev.ability === 'stormleash' ? STORM : GRAVE, ev.ability === 'stormleash');
          if (ev.ability === 'witheringGrasp') this.necromancer.graspTaken(sim, ev.target);
        }
        break;
      case 'channelEnd':
        this.channels.endChannel(ev.unit);
        this.cleric.endSweep(ev.unit);
        if (ev.ability === 'kilnbreath' && this.pyromancer.flames.has(ev.unit) && (sim.unit(ev.unit)?.hero?.cooldown?.alt ?? 0) > 0) this.pyromancer.sputter(sim, ev.unit);
        this.pyromancer.endFlame(ev.unit);
        if (this.druid.anchored.delete(ev.unit)) {
          // The roots let go.
          const unit = sim.unit(ev.unit);
          if (unit) this.b.scraps(this.b.v3.set(unit.pos.x, unit.pos.y + 0.3, unit.pos.z), UP, [0.36, 0.27, 0.17], 8, 4, 0.12);
        }
        break;
      case 'ray':
        if (ev.ability === 'kilnbreath') {
          this.pyromancer.lit(ev);
          break;
        }
        // Where the held beam ends, it spits.
        this.b.sparks(tv(ev.to), null, BY_ABILITY[ev.ability] ?? FIRE, ev.hits > 0 ? 6 : 3, 5, 0.13, 5);
        break;
      case 'catch': {
        const hand = this.b.muzzle(sim, ev.unit, new THREE.Vector3());
        this.b.flash(hand, STEEL.hot, 0.6, 0.12);
        this.b.sparks(hand, null, STEEL, 4, 3, 0.1, 4);
        break;
      }
      case 'stance': {
        const unit = sim.unit(ev.unit);
        if (unit?.hero?.heroId === 'rogue') this.rogue.stance(ev, unit);
        if (unit?.hero?.heroId === 'druid') this.druid.stance(ev, unit);
        break;
      }
      case 'teleport': {
        const unit = sim.unit(ev.unit);
        // A pyromancer coming down on a Starfall Ride arrives with her meteor, which is show enough.
        if (this.pyromancer.riders.delete(ev.unit)) break;
        const back = this.rogue.ways.step(ev.unit, ev.from, ev.to);
        if (unit?.hero?.heroId === 'pyromancer') fx.blink(ev.from, ev.to);
        else if (unit?.hero?.heroId === 'rogue') this.rogue.duskstep(unit, ev.from, ev.to, back);
        else this.b.step(ev.from, ev.to, DUSK);
        break;
      }
      case 'beam':
        {
          const from = this.b.muzzle(sim, ev.unit, new THREE.Vector3());
          const endPos = tv(ev.to);
          if (ev.bounce) {
            // Two legs, with a splash of fire on the wall where it turned; only scorch endpoints backed by static map walls.
            const turn = tv(ev.bounce);
            const bounceNormal = beamHitNormal(sim, ev.from, ev.bounce);
            const endNormal = beamHitNormal(sim, ev.bounce, ev.to);
            fx.beam(from, this.b.cut(from, turn.clone()), ev.charge, bounceNormal);
            fx.beam(turn.clone(), this.b.cut(turn, endPos.clone()), ev.charge, endNormal);
            this.b.flash(turn, FIRE.hot, 1.4 + ev.charge, 0.22);
            this.b.sparks(turn, bounceNormal, FIRE, 16, 9, 0.15, 6);
          } else {
            const endNormal = beamHitNormal(sim, ev.from, ev.to);
            fx.beam(from, this.b.cut(from, endPos.clone()), ev.charge, endNormal);
          }
          this.b.shock(0.22 + ev.charge * 0.32, endPos);
        }
        break;
      case 'frostRing':
        fx.frostRing(ev.pos, ev.radius);
        this.b.shock(0.26, tv(ev.pos));
        break;
      case 'meteorCall': {
        const caster = sim.unit(ev.unit);
        fx.meteorCalled(ev.strike, ev.pos, ev.radius, ev.delay, undefined, caster ? !this.b.friendly(caster.team) : false);
        break;
      }
      case 'meteorImpact':
        fx.meteorLanded(ev.strike, ev.pos, ev.radius);
        this.b.shock(0.65, tv(ev.pos));
        break;
      case 'strikeCall': {
        const team = sim.unit(ev.unit)?.team ?? -1;
        if (ev.kind === 'snaringRoots') this.druid.rootsComing(tv(ev.pos), ev.yaw, ev.length, ev.radius, ev.delay);
        else if (ev.kind === 'riftcleave') this.warrior.riftComing(tv(ev.pos), ev.yaw, ev.length, ev.radius, ev.delay, team);
        else if (ev.kind === 'scorchedExit') this.zones.warn(ev.strike, tv(ev.pos), ev.radius, ev.delay, team, null);
        else if (ev.kind === 'ember') this.zones.warn(ev.strike, tv(ev.pos), ev.radius, ev.delay, team, this.pyromancer.ember());
        else if (ev.kind === 'arrestingLight') this.zones.warn(ev.strike, tv(ev.pos), ev.radius, ev.delay, team, null, DAWN);
        else if (ev.kind === 'boltFromTheBlue') this.zones.warn(ev.strike, tv(ev.pos), ev.radius, ev.delay, team, null, STORM);
        else if (ev.kind === 'sunhammer') this.templar.hammerCalled(ev, sim);
        else if (ev.kind === 'starfallRide') this.pyromancer.rides(ev, sim);
        break;
      }
      case 'strikeLand':
        if (ev.kind === 'snaringRoots') this.druid.roots(tv(ev.pos), ev.yaw, ev.length, ev.radius);
        else if (ev.kind === 'riftcleave') this.warrior.rift(tv(ev.pos), ev.yaw, ev.length, ev.radius);
        else if (ev.kind === 'scorchedExit' || ev.kind === 'ember') this.pyromancer.fireLanded(ev.strike, tv(ev.pos), ev.radius, ev.kind === 'ember');
        else if (ev.kind === 'starfallRide') {
          fx.meteorLanded(ev.strike, ev.pos, ev.radius);
          this.b.shock(0.65, tv(ev.pos));
        } else if (ev.kind === 'arrestingLight') this.cleric.lightLanded(ev.strike, tv(ev.pos), ev.radius);
        else if (ev.kind === 'boltFromTheBlue') this.shaman.boltLanded(ev.strike, tv(ev.pos), ev.radius);
        else if (ev.kind === 'sunhammer') this.templar.hammerLanded(ev, sim);
        break;
      case 'zone':
        this.zones.zoneBegan(ev);
        if (ev.kind === 'aegis') this.templar.domeCameDown(ev, sim);
        break;
      case 'zoneEnd':
        this.zones.ended(ev);
        break;
      case 'barrier':
        this.barriers.barrierBegan(ev);
        break;
      case 'barrierHit':
        this.barriers.struck(ev, sim);
        break;
      case 'barrierEnd':
        this.barriers.ended(ev);
        break;
      case 'summon':
        this.summons.summoned(ev);
        if (ev.kind === 'thunderheadTotem') this.shaman.stormCalled(tv(ev.pos), ev.team);
        break;
      case 'land':
        this.shaman.landed(ev, sim);
        break;
      case 'summonEnd':
        this.summons.ended(ev);
        break;
      case 'effect': {
        if (ev.kind === 'guard' && ev.ability === 'rallyingRoar') {
          // Steeled by a roar: iron light closes over each friend it reached for a moment.
          const unit = sim.unit(ev.unit);
          if (unit && unit.hero && this.b.seen(sim, unit)) this.b.shell(unit, STEEL.paintMid, 0.5, 0.26);
          break;
        }
        if (ev.kind !== 'mark') break;
        this.rogue.marked(ev, sim);
        break;
      }
      case 'effectEnd': {
        if (ev.kind !== 'mark') break;
        this.rogue.unmarked(ev);
        break;
      }
      default:
        break;
    }
  }

  private cast(ev: Extract<SimEvent, { type: 'cast' }>, sim: WorldView): void {
    const unit = sim.unit(ev.unit);
    if (!unit) return;
    const feet = tv(unit.pos);
    const chest = new THREE.Vector3(unit.pos.x, unit.pos.y + unit.height * 0.55, unit.pos.z);
    // Crisp elemental cast-release flare at weapon/hand muzzle for OTS & spectator readability.
    const palette = BY_ABILITY[ev.ability];
    if (palette && unit !== this.b.host.me() && this.b.seen(sim, unit)) {
      const hand = this.b.muzzle(sim, ev.unit, this.b.v3);
      this.b.sparks(hand, null, palette, 5, 4.2, 0.1, 1);
    }
    for (const hero of this.heroes) if (hero.cast(ev, sim, unit, feet, chest)) return;
  }

  private burst(ev: Extract<SimEvent, { type: 'burst' }>, sim: WorldView): void {
    const p = tv(ev.pos);
    const unit = sim.unit(ev.unit);
    for (const hero of this.heroes) if (hero.burst?.(ev, sim, p, unit)) return;
    // An ability with nothing of its own to show: a ring in its hero's colour.
    this.b.wave(p, ev.radius, (BY_ABILITY[ev.ability] ?? FIRE).paintHot, 0.4, 0.8);
  }

  /** Takes everything out of the world, for a new sitting of play. */
  reset(): void {
    this.shots.reset();
    this.pyromancer.reset();
    this.necromancer.reset();
    this.cleric.reset();
    this.zones.reset();
    this.barriers.reset();
    this.summons.reset();
    this.channels.reset();
    this.warrior.reset();
    this.templar.reset();
    this.shaman.reset();
    this.rogue.reset();
    this.druid.reset();
  }

  /** Builds the shaders of the solid things made here ahead of their first use. */
  prewarm(): void {
    this.b.fx.warm(() => {
      this.druid.roots(new THREE.Vector3(0, -200, 0), 0, 2, 0.5);
      this.b.lightning(new THREE.Vector3(0, -200, 0), new THREE.Vector3(0, -200, 2), STORM);
      // The bone of a Ribcage, the stems of a Briar Patch, and forged Caltrops.
      const samples: THREE.Mesh[] = [
        new THREE.Mesh(this.b.boneRibGeo, this.b.boneMat),
        new THREE.Mesh(this.b.rootGeo, this.zones.briarMat),
        new THREE.Mesh(this.zones.caltropGeo, this.zones.caltropMat),
      ];
      // The wall of light of a Radiant Rebuff, whose brightness is written into its own corners.
      const lit = new THREE.PlaneGeometry(1, 1);
      lit.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(1), 3));
      lit.userData.own = true;
      const light = this.b.fx.flatMat(SUN.paintMid, 0, true);
      light.vertexColors = true;
      samples.push(new THREE.Mesh(lit, light));
      // Holy fire, body and heart: a picture, with its strength written into its own corners.
      const burning = new THREE.PlaneGeometry(1, 1);
      burning.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16).fill(1), 4));
      burning.userData.own = true;
      for (const heart of [false, true]) {
        const flame = this.templar.holyMat(heart, 0);
        flame.side = THREE.DoubleSide;
        samples.push(new THREE.Mesh(burning, flame));
      }
      // The Aegis domes (legacy kept + upgraded 3D impact-ripple dome).
      samples.push(new THREE.Mesh(this.zones.domeGeo, domeMat(this.b.fx, SUN.paintMid)));
      samples.push(new THREE.Mesh(this.zones.domeGeo, keptAegisDomeMaterial()));
      // The glow inside a Kilnbreath.
      // Both are kept for good once drawn, so their code is never let go between one cast and the next.
      samples.push(new THREE.Mesh(this.b.fx.beamGeo, keptJetMaterial()));
      // A wall of light.
      samples.push(new THREE.Mesh(this.b.fx.planeGeo, keptWallLight()));
      // A shaft, a shell and a beam of light: three's own material with lines added, so built once for every cast after.
      samples.push(new THREE.Mesh(this.b.pillarGeo, shaftMaterial(SUN.paintMid, 0).material), new THREE.Mesh(this.b.fx.ballGeo, shellMaterial(SUN.paintMid, 0)));
      samples.push(new THREE.Mesh(this.b.fx.beamGeo, beamMaterial(SUN.paintMid, SUN.paintHot, 0).material));
      // A shot in flight, and the blast where it strikes.
      samples.push(new THREE.Mesh(this.b.fx.glowBoltGeo, boltMaterial(SUN.paintMid, SUN.paintHot, 0)));
      samples.push(new THREE.Mesh(this.b.fx.glowBallGeo, blastMaterial(SUN.paintMid, SUN.paintHot, 0).material));
      // AAA volumetric spell shaders (slash, helical energy beam, 3D shock ring, elemental ground zones, shield force-pane).
      samples.push(new THREE.Mesh(this.b.slashGeo, slashMaterial(SUN.paintMid, SUN.paintHot, 0).material));
      samples.push(new THREE.Mesh(this.b.fx.beamGeo, energyBeamMaterial(SUN.paintMid, SUN.paintHot, 0).material));
      samples.push(new THREE.Mesh(this.b.fx.shockTorusGeo, shockRingMaterial(SUN.paintMid, SUN.paintHot, 0).material));
      samples.push(new THREE.Mesh(this.b.fx.planeGeo, zoneSurfaceMaterial(SUN.paintMid, SUN.paintHot, SUN.paintHot, ZONE_STYLE.sacred, false, 0).material));
      samples.push(new THREE.Mesh(this.b.fx.planeGeo, shieldPaneMaterial(SUN.paintMid, 0).material));
      // Singleton ribbon, lightning, streak, and shard shaders compiled up-front with matching vertex attributes.
      const ribGeo = new THREE.PlaneGeometry(1, 1);
      ribGeo.setAttribute('prevPos', new THREE.BufferAttribute(new Float32Array(12).fill(0), 3));
      ribGeo.setAttribute('nextPos', new THREE.BufferAttribute(new Float32Array(12).fill(0), 3));
      ribGeo.setAttribute('side', new THREE.BufferAttribute(new Float32Array(4).fill(0), 1));
      ribGeo.setAttribute('col', new THREE.BufferAttribute(new Float32Array(16).fill(1), 4));
      ribGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(16).fill(1), 4));
      ribGeo.setAttribute('aPos', new THREE.BufferAttribute(new Float32Array(12).fill(0), 3));
      ribGeo.setAttribute('aVel', new THREE.BufferAttribute(new Float32Array(12).fill(0), 3));
      ribGeo.setAttribute('aParams', new THREE.BufferAttribute(new Float32Array(12).fill(0), 3));
      ribGeo.userData.own = true;
      samples.push(new THREE.Mesh(ribGeo, ribbonMaterial()));
      samples.push(new THREE.Mesh(ribGeo, lightningMaterial()));
      samples.push(new THREE.Mesh(ribGeo, streakMaterial()));
      samples.push(new THREE.Mesh(ribGeo, shardMaterial()));
      for (const sample of samples) sample.position.set(0, -200, 0);
      this.b.fx.addTransient(samples, 0.1, () => undefined);
    });
  }

  update(sim: WorldView, alpha: number, dt: number, time: number): void {
    const { fx } = this.b;
    const me = this.b.host.me();
    fx.eye.set(me.pos.x, me.alive ? me.pos.y + me.height * 0.9 : -999, me.pos.z);
    // Holy fire climbs: its picture slides up whatever carries it, the pale heart of it faster than the body.
    holyFireMap().offset.y = -((time * 1.5) % 1);
    holyFireMap(true).offset.y = -((time * 2.3) % 1);

    if (this.shots.lodged.length > 0) this.shots.updateLodged(sim, alpha, dt);
    if (this.pyromancer.smoulders.size > 0) this.pyromancer.updateSmoulders(sim, dt);
    this.shots.updateShots(sim, alpha, dt);
    this.shaman.updateGales(sim, dt);
    this.warrior.updateFlung(sim, dt);
    this.zones.update(sim, dt, time);
    this.barriers.update(sim, dt, time);
    this.summons.update(sim, dt, time);
    this.channels.update(sim, dt, time);
    this.pyromancer.updateFlames(sim, dt, time);
    this.templar.updateHammers(sim, dt);
    this.cleric.updateSweeps(sim, dt, time);
    this.zones.updateWarnings(dt, time);
    this.rogue.updateMarks(sim, time);
    this.warrior.updateLandings(sim, dt, time);
    this.pyromancer.updateLances(sim, dt);

    // What trails from bodies in motion and from lingering spells, a few times a second.
    this.drip += dt;
    if (this.drip < 0.045) return;
    this.drip = 0;
    this.trails.drip(sim);
    this.zones.rise();
  }
}
