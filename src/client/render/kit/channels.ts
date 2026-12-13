// A line held between two bodies for as long as a button is: the necromancer's drain and the shaman's leash.

import * as THREE from 'three';
import type { WorldView } from '../../world';
import { type Palette, tv } from '../fx';
import { beamMaterial, tickLight } from '../lightShapes';
import { energyBeamMaterial } from '../vfxShaders';
import type { Brush } from './brush';

interface Channel {
  target: number;
  beam: THREE.Mesh;
  /** How long the beam is drawn now, in metres, so the pulses along it keep their size. */
  length: { value: number };
  /** Outer twisting helical energy filament around the core channel beam. */
  helix: THREE.Mesh;
  helixLength: { value: number };
  knot: THREE.Sprite;
  palette: Palette;
  /** True when it runs out from the caster into its victim, as a leash of lightning does. A drain runs the other way. */
  outward: boolean;
  /** Where it was last drawn from, at its victim, and to, at the caster's hand. */
  a: THREE.Vector3;
  b: THREE.Vector3;
  age: number;
  /** How swollen it is with a draught just drawn along it, 1 falling to 0. */
  swell: number;
}

export class Channels {
  readonly channels = new Map<number, Channel>();

  constructor(private readonly b: Brush) {}

  startChannel(unitId: number, target: number, palette: Palette, outward: boolean): void {
    this.endChannel(unitId);
    const { fx } = this.b;
    const geo = outward ? fx.beamGeo : fx.drainGeo;
    const { material, length } = beamMaterial(palette.paintMid, palette.paintHot, outward ? 0.65 : 0.6);
    const beam = new THREE.Mesh(geo, material);
    beam.onBeforeRender = tickLight;
    const helixFx = energyBeamMaterial(palette.paintMid, palette.paintHot, outward ? 0.58 : 0.64, outward ? 3.4 : -4.4);
    const helix = new THREE.Mesh(geo, helixFx.material);
    const knot = fx.sprite(palette.hot, outward ? 0.9 : 0.42);
    fx.scene.add(beam, helix, knot);
    this.channels.set(unitId, {
      target,
      beam,
      length,
      helix,
      helixLength: helixFx.length,
      knot,
      palette,
      outward,
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      age: 0,
      swell: 0,
    });
  }

  endChannel(unitId: number): void {
    const channel = this.channels.get(unitId);
    if (!channel) return;
    this.b.fx.scene.remove(channel.beam, channel.helix, channel.knot);
    (channel.beam.material as THREE.Material).dispose();
    (channel.helix.material as THREE.Material).dispose();
    channel.knot.material.dispose();
    this.channels.delete(unitId);
  }

  /** Takes everything of this out of the world, for a new sitting of play. */
  reset(): void {
    for (const id of [...this.channels.keys()]) this.endChannel(id);
  }

  /** A drain runs from its victim back to the necromancer's hand. */
  update(sim: WorldView, dt: number, time: number): void {
    const { fx } = this.b;
    const me = this.b.host.me();
    for (const [caster, channel] of this.channels) {
      const from = sim.unit(channel.target), to = sim.unit(caster);
      if (!from || !to || !from.alive || !to.alive) {
        this.endChannel(caster);
        continue;
      }
      const own = to === me;
      const b = this.b.muzzle(sim, caster, channel.b);
      const a = this.b.cut(b, this.b.lowered(channel.a.copy(tv(sim.center(from)))));
      channel.age += dt;
      channel.swell = Math.max(0, channel.swell - dt * 6);
      // A drain lunges out of the hand to take hold, in less than a tenth of a second.
      const reach = channel.outward ? 1 : Math.min(1, channel.age / 0.09);
      const near = channel.outward ? a : this.b.v2.lerpVectors(b, a, reach);
      const length = near.distanceTo(b);
      // A drain anchors at its victim and siphons into the hand; a leash pours outward from the hand.
      const origin = channel.outward ? b : near;
      const targetPos = channel.outward ? a : b;
      channel.beam.position.copy(origin);
      channel.beam.lookAt(targetPos);
      // A drain stays slender so the enemy in front remains clearly visible, with a living siphon pulse.
      const baseRadius = channel.outward ? 0.05 : own ? 0.032 : 0.048;
      const throb = baseRadius * (1 + Math.sin(time * 26) * 0.2) * (1 + channel.swell * (own ? 0.25 : 0.85));
      const safeLen = Math.max(0.01, length);
      channel.beam.scale.set(throb, throb, safeLen);
      channel.length.value = length;
      channel.helix.position.copy(origin);
      channel.helix.lookAt(targetPos);
      const helixMult = channel.outward ? 1.75 : 1.45;
      channel.helix.scale.set(throb * helixMult, throb * helixMult, safeLen);
      channel.helixLength.value = length;
      channel.knot.position.copy(near);
      const knotSize = channel.outward ? 0.85 + Math.sin(time * 19) * 0.16 : (own ? 0.28 : 0.4) + Math.sin(time * 19) * 0.06;
      channel.knot.scale.setScalar(knotSize);
      channel.knot.material.opacity = this.b.clear(a);
      fx.ambientLight(30000 + caster, near, channel.palette.light, 12, 0.08);
      const dir = this.b.v1.copy(b).sub(a).normalize();
      if (channel.outward) dir.negate();
      for (let i = 0; i < 2; i++) {
        fx.streaks.spawn({
          pos: this.b.v2
            .lerpVectors(a, b, channel.outward ? fx.rand(0.25, 0.98) : fx.rand(0.04, 0.78))
            .add(fx.randomDir(this.b.v3).multiplyScalar(channel.outward ? 0.14 : 0.075)),
          vel: this.b.v3.copy(dir).multiplyScalar(fx.rand(8, 15)),
          life: fx.rand(0.14, 0.26),
          width: channel.outward ? 0.045 : own ? 0.028 : 0.044,
          stretch: channel.outward ? 0.065 : 0.08,
          color: channel.palette.hot,
          colorEnd: channel.palette.cool,
        });
      }
    }
  }
}
