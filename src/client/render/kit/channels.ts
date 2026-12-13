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
    const { material, length } = beamMaterial(palette.paintMid, palette.paintHot, 0.65);
    const beam = new THREE.Mesh(fx.beamGeo, material);
    beam.onBeforeRender = tickLight;
    const helixFx = energyBeamMaterial(palette.paintMid, palette.paintHot, 0.58, outward ? 3.4 : -2.6);
    const helix = new THREE.Mesh(fx.beamGeo, helixFx.material);
    const knot = fx.sprite(palette.hot, 0.9);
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
      const b = this.b.muzzle(sim, caster, channel.b);
      const a = this.b.cut(b, this.b.lowered(channel.a.copy(tv(sim.center(from)))));
      channel.age += dt;
      channel.swell = Math.max(0, channel.swell - dt * 6);
      // A drain lunges out of the hand to take hold, in less than a tenth of a second.
      const reach = channel.outward ? 1 : Math.min(1, channel.age / 0.09);
      const near = channel.outward ? a : this.b.v2.lerpVectors(b, a, reach);
      const length = near.distanceTo(b);
      // A drain is drawn thin at its victim and thick at the hand it feeds. A leash is the other way about.
      const origin = channel.outward ? b : near;
      const targetPos = channel.outward ? a : b;
      channel.beam.position.copy(origin);
      channel.beam.lookAt(targetPos);
      // A leash of lightning is a thin steady line: its bites are drawn as they land. A drain swells with each draught,
      // a little at the caster's own hand, where it is near the eye.
      const throb = (channel.outward ? 0.05 : 0.09) * (1 + Math.sin(time * 26) * 0.25) * (1 + channel.swell * (to === me ? 0.35 : 1.3));
      const safeLen = Math.max(0.01, length);
      channel.beam.scale.set(throb, throb, safeLen);
      channel.length.value = length;
      channel.helix.position.copy(origin);
      channel.helix.lookAt(targetPos);
      channel.helix.scale.set(throb * 1.75, throb * 1.75, safeLen);
      channel.helixLength.value = length;
      channel.knot.position.copy(near);
      channel.knot.scale.setScalar(0.85 + Math.sin(time * 19) * 0.16);
      channel.knot.material.opacity = this.b.clear(a);
      fx.ambientLight(30000 + caster, near, channel.palette.light, 12, 0.08);
      const dir = this.b.v1.copy(b).sub(a).normalize();
      if (channel.outward) dir.negate();
      for (let i = 0; i < 2; i++) {
        fx.streaks.spawn({
          pos: this.b.v2.lerpVectors(a, b, channel.outward ? fx.rand(0.25, 0.98) : fx.rand(0.02, 0.75)).add(fx.randomDir(this.b.v3).multiplyScalar(0.14)),
          vel: this.b.v3.copy(dir).multiplyScalar(fx.rand(8, 15)),
          life: fx.rand(0.14, 0.28),
          width: channel.outward ? 0.045 : 0.06,
          stretch: 0.065,
          color: channel.palette.hot,
          colorEnd: channel.palette.cool,
        });
      }
    }
  }
}
