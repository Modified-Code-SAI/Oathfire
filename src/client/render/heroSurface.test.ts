import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { heroDarks, heroRelief, heroSurface, ownSurface, raisedDark, setHeroDarks, setHeroRelief } from './heroSurface';
import { DEFAULT_MOOD } from './mood';
import { Biped, Skin, setHeroRimScale, setSkinTime } from './rig';

const standard = THREE.ShaderLib.standard;

const compile = (mat: THREE.Material, fragmentShader = standard.fragmentShader): THREE.WebGLProgramParametersWithUniforms => {
  const shader = { vertexShader: standard.vertexShader, fragmentShader, uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  return shader;
};

const painted = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ map: new THREE.Texture() });

describe('the painted relief on the heroes', () => {
  it('tips the surface after three has worked out its facing, before the light is worked out', () => {
    const fragment = compile(heroSurface(painted())).fragmentShader;
    const maps = fragment.indexOf('#include <normal_fragment_maps>');
    const tip = fragment.indexOf('normal = normalize( abs( det ) * normal');
    expect(maps).toBeGreaterThan(0);
    expect(tip).toBeGreaterThan(maps);
    expect(fragment.indexOf('#include <lights_fragment_begin>')).toBeGreaterThan(tip);
    // Measured on the body, from the dot's true size there, not per dot on screen.
    expect(fragment).toContain('vec3 px = dFdx( - vViewPosition ), py = dFdy( - vViewPosition );');
    expect(fragment).not.toContain('normalize( dFdx(');
  });

  it('keeps what the skin already does: the team rim and the hit flash', () => {
    const skin = new Skin();
    const mat = skin.wear(painted());
    const shader = compile(mat);
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += rimColor * rimStrength * rimShare * rimEdge');
    expect(shader.fragmentShader).toContain('normal = normalize( abs( det ) * normal');
    expect(Object.keys(shader.uniforms)).toEqual(expect.arrayContaining(['rimColor', 'rimStrength', 'rimNear', 'rimPower', 'hitFlash', 'heroRelief']));
    expect(mat.map!.anisotropy).toBe(16);
  });

  it("lights the outline from the body's own shape, before the relief tips it, so engraved lines stay unlit", () => {
    const fragment = compile(new Skin().wear(painted())).fragmentShader;
    const shape = fragment.indexOf('vec3 rimNormal = normal;');
    expect(shape).toBeGreaterThan(fragment.indexOf('#include <normal_fragment_begin>'));
    expect(shape).toBeLessThan(fragment.indexOf('#include <normal_fragment_maps>'));
    expect(shape).toBeLessThan(fragment.indexOf('normal = normalize( abs( det ) * normal'));
    expect(fragment).toContain('dot(normalize(rimNormal), normalize(vViewPosition))');
  });

  it('keeps a share of the edge light near the eye, as asked, and all of it far off', () => {
    const skin = new Skin();
    const shader = compile(skin.wear(painted()));
    const near = shader.uniforms.rimNear!.value as THREE.Vector3;
    // A body on the menu's stage keeps it all; a match body keeps the share it is given.
    skin.setRim(0xff0000, 1.1);
    expect(near.x).toBe(1);
    skin.setRim(0xff0000, 1.1, 0.35);
    expect(near.x).toBe(0.35);
    expect(near.y).toBeLessThan(near.z);
    expect(shader.uniforms.rimStrength!.value).toBe(1.1);
  });

  it('dresses a shared material once, however many copies of a hero are stood up', () => {
    const mat = painted();
    heroSurface(mat);
    heroSurface(mat);
    const fragment = compile(mat).fragmentShader;
    expect(fragment.split('uniform float heroRelief;').length).toBe(2);
  });

  it('gives one hero a copy of their own that is dressed the same and kept under the same name', () => {
    const shared = heroSurface(painted());
    const own = ownSurface(shared);
    expect(own).not.toBe(shared);
    expect(compile(own).fragmentShader).toBe(compile(shared).fragmentShader);
    expect(own.customProgramCacheKey()).toBe(shared.customProgramCacheKey());
    expect(own.userData.heroRelief).toBe(shared.userData.heroRelief);
    // Fading the copy leaves the one every other hero carries as it was, and dressing it again does nothing.
    own.opacity = 0.3;
    expect(shared.opacity).toBe(1);
    expect(compile(heroSurface(own)).fragmentShader.split('uniform float heroRelief;').length).toBe(2);
  });

  it('copies a plain material as three does', () => {
    const plain = new THREE.MeshBasicMaterial({ color: 0x336699 });
    const own = ownSurface(plain);
    expect(own).not.toBe(plain);
    expect(own.color.getHex()).toBe(0x336699);
    expect(own.userData.heroRelief).toBeUndefined();
  });

  it('has one depth for every hero, set by the look, and Golden Hour gives a few millimetres', () => {
    const one = heroSurface(painted()), two = new Skin().wear(painted());
    setHeroRelief(0.003);
    expect((compile(one).uniforms as Record<string, { value: number }>).heroRelief!.value).toBe(0.003);
    expect(two.userData.heroRelief).toBe(one.userData.heroRelief);
    expect(heroRelief()).toBe(0.003);
    const golden = DEFAULT_MOOD.realm.heroRelief ?? 0;
    expect(golden).toBeGreaterThan(0.001);
    expect(golden).toBeLessThan(0.01);
    setHeroRelief(0);
  });

  it("raises the darkest paint as the picture's colour is read, before any light falls on it", () => {
    const fragment = compile(heroSurface(painted())).fragmentShader;
    const read = fragment.indexOf('#include <map_fragment>');
    const raise = fragment.indexOf('float heroUp = heroL + heroDarks.x * heroT * heroT * ( heroL / ( heroL + heroDarks.z ) );');
    expect(read).toBeGreaterThan(0);
    expect(raise).toBeGreaterThan(read);
    expect(fragment.indexOf('#include <lights_fragment_begin>')).toBeGreaterThan(raise);
    // The paint keeps its hue as far as six times its own brightness; the rest comes up as grey.
    expect(fragment).toContain('float heroK = min( heroUp / max( heroL, 1e-5 ), 6.0 );');
    expect(fragment.split('uniform vec3 heroDarks;').length).toBe(2);
  });

  it('has one lift for every hero, set by the look, and the skin carries it too', () => {
    const one = compile(heroSurface(painted())), two = compile(new Skin().wear(painted()));
    setHeroDarks(0.1, 0.3, 0.003);
    for (const shader of [one, two]) expect((shader.uniforms as Record<string, { value: THREE.Vector3 }>).heroDarks!.value.toArray()).toEqual([0.1, 0.3, 0.003]);
    expect(heroDarks()).toEqual([0.1, 0.3, 0.003]);
    setHeroDarks(0);
    expect(heroDarks()[0]).toBe(0);
  });

  it('in Golden Hour brings black plate up to dark steel, leaves the gaps between plates dark and mid tones alone', () => {
    const [most, knee, toe] = DEFAULT_MOOD.realm.heroDarks!;
    const up = (light: number): number => raisedDark(light, most, knee, toe);
    // Light given back, linear: the warrior's plate is painted at about 0.01, the gaps between plates under 0.001.
    expect(up(0)).toBe(0);
    expect(up(0.01)).toBeGreaterThan(0.06);
    expect(up(0.01)).toBeLessThan(0.11);
    expect(up(0.0005)).toBeLessThan(up(0.01) / 4);
    // From the knee up nothing is touched, and just under it next to nothing.
    for (const light of [knee, 0.5, 1]) expect(up(light)).toBe(light);
    expect(up(knee * 0.9) - knee * 0.9).toBeLessThan(0.002);
    // Skin in shade, around 0.15, is raised by less than a tenth of itself.
    expect(up(0.15) / 0.15).toBeLessThan(1.2);
  });

  it('never brings darker paint out the lighter, whatever is asked for', () => {
    for (const [most, knee, toe] of [DEFAULT_MOOD.realm.heroDarks!, [5, 0.3, 0.003], [0.2, 0.25, 0.0001], [1, 0.1, 0.05]] as const) {
      setHeroDarks(most, knee, toe);
      const [m, k, t] = heroDarks();
      let last = -1;
      for (let light = 0; light <= 1.0001; light += 0.0005) {
        const up = raisedDark(light, m, k, t);
        expect(up, `${most} ${knee} ${toe} at ${light}`).toBeGreaterThanOrEqual(last);
        expect(up).toBeGreaterThanOrEqual(light);
        last = up;
      }
    }
    setHeroDarks(0);
  });

  it('says so if three changes the shader it is built on', () => {
    const mat = heroSurface(painted());
    expect(() => compile(mat, standard.fragmentShader.replace('#include <normal_fragment_maps>', ''))).toThrow(/heroSurface\.ts/);
  });

  it('exposes impact rim-flash tint, animated shield Fresnel shimmer, and global rimScale on Skin materials', () => {
    const skin = new Skin();
    const shader = compile(skin.wear(painted()));
    expect(Object.keys(shader.uniforms)).toEqual(expect.arrayContaining(['hitTint', 'shieldGlow', 'rimScale', 'skinTime']));
    expect(shader.fragmentShader).toContain('shieldGlow');
    expect(shader.fragmentShader).toContain('hitTint * hitFlash');

    skin.setShield(0.8);
    expect(shader.uniforms.shieldGlow!.value).toBeCloseTo(0.8, 5);
    skin.setShield(2.5);
    expect(shader.uniforms.shieldGlow!.value).toBe(1);
    skin.setShield(-1);
    expect(shader.uniforms.shieldGlow!.value).toBe(0);

    skin.setFlash(1.25, 0xfff7dc);
    expect(shader.uniforms.hitFlash!.value).toBe(1.25);
    expect((shader.uniforms.hitTint!.value as THREE.Color).getHex()).toBe(0xfff7dc);

    setHeroRimScale(1.15);
    setSkinTime(3.5);
    expect(shader.uniforms.rimScale!.value).toBe(1.15);
    expect(shader.uniforms.skinTime!.value).toBe(3.5);
    setHeroRimScale(1);
    setSkinTime(0);
  });

  it('crossfades re-triggered Biped upper-body shots and held-arm transitions smoothly without dropping weight to 0', () => {
    const root = new THREE.Group();
    const chest = new THREE.Bone();
    chest.name = 'spine_02';
    const armR = new THREE.Bone();
    armR.name = 'upperarm_r';
    chest.add(armR);
    root.add(chest);

    const track = (name: string) => new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, [0, 0.4], [0, 0, 0, 1, 0, 0.3, 0, 0.95]);
    const clips = [
      new THREE.AnimationClip('idle', 0.4, [track('spine_02')]),
      new THREE.AnimationClip('run_fwd', 0.4, [track('spine_02')]),
      new THREE.AnimationClip('throw_over', 0.4, [track('spine_02'), track('upperarm_r')]),
      new THREE.AnimationClip('hold_staff', 0.4, [track('upperarm_r')]),
      new THREE.AnimationClip('staff_fire', 0.25, [track('upperarm_r')]),
    ];

    const biped = new Biped({ scene: root, animations: [] } as never, { scene: new THREE.Group(), animations: clips } as never, { light: false, holdRight: true, holdLeft: false });
    biped.run(5, 0, 0);
    biped.update(0.05);

    // Trigger upper-body shot and let it reach full weight.
    biped.shot('throw_over', true, 1, 0.08);
    for (let i = 0; i < 6; i++) biped.update(0.02);

    // Re-trigger the exact same clip while it is active: ping-pong twin keeps combined chest shot weight near 1!
    biped.shot('throw_over', true, 1, 0.08);
    const chestShots = (biped as unknown as { chestShots: Set<THREE.AnimationAction> }).chestShots;
    for (let i = 0; i < 4; i++) {
      biped.update(0.02);
      let sum = 0;
      for (const a of chestShots) if (a.enabled) sum += a.getEffectiveWeight();
      expect(sum).toBeGreaterThan(0.95);
    }

    // Releasing arms mid-transition does not snap held-arm weight back to 0.
    biped.shot('throw_over', false, 1, 0.08);
    biped.update(0.04); // hold_staff is halfway faded in (~0.5)
    const rightNow = (biped as unknown as { rightNow: THREE.AnimationAction }).rightNow;
    const midWeight = rightNow.getEffectiveWeight();
    expect(midWeight).toBeGreaterThan(0.2);
    expect(midWeight).toBeLessThan(0.9);
    // Calling holds(true, 0.08) again via a fresh non-arm shot must continue upward from midWeight, never snapping to 0.
    biped.shot('throw_over', false, 1, 0.08);
    biped.update(0.02);
    expect(rightNow.getEffectiveWeight()).toBeGreaterThanOrEqual(midWeight);

    biped.dispose();
  });

  it('preserves embedded PBR maps in Skin.wear while keeping team rim, flash, shield glow, and skipping legacy HSV metal / fake relief', () => {
    const pbrSource = new THREE.MeshStandardMaterial({
      map: new THREE.Texture(),
      normalMap: new THREE.Texture(),
      roughnessMap: new THREE.Texture(),
      metalnessMap: new THREE.Texture(),
      aoMap: new THREE.Texture(),
      emissiveMap: new THREE.Texture(),
      metalness: 1,
      roughness: 1,
    });
    const skin = new Skin();
    const worn = skin.wear(pbrSource, { grey: [0.2, 0.16, 0.92], rough: 0.36, lift: 1.7 });
    expect(worn.metalness).toBe(1);
    expect(worn.roughness).toBe(1);
    expect(worn.normalMap).toBe(pbrSource.normalMap);
    expect(worn.metalnessMap).toBe(pbrSource.metalnessMap);
    expect(worn.roughnessMap).toBe(pbrSource.roughnessMap);
    expect(worn.aoMap).toBe(pbrSource.aoMap);
    expect(worn.emissiveMap).toBe(pbrSource.emissiveMap);
    expect(worn.map!.anisotropy).toBe(16);
    expect(worn.normalMap!.anisotropy).toBe(16);
    expect(worn.customProgramCacheKey()).toBe('oathfire-skin-pbr');
    const shader = compile(worn);
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += rimColor * rimStrength * rimShare * rimEdge');
    expect(shader.fragmentShader).toContain('hitTint * hitFlash');
    expect(shader.fragmentShader).not.toContain('uniform float heroRelief;');
    expect(shader.fragmentShader).not.toContain('metalShare');
    skin.dispose();
  });

  it('skips legacy hand grafting and wearHollows vertex AO on PBR bodies with embedded aoMap', async () => {
    const { wearHollows } = await import('./hollows');
    const geo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
    const count = geo.attributes.position!.count;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
    const weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) weights[i * 4] = 1;
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    const bone = new THREE.Bone();
    bone.name = 'pelvis';
    const mat = new THREE.MeshStandardMaterial({
      map: new THREE.Texture(),
      normalMap: new THREE.Texture(),
      aoMap: new THREE.Texture(),
      metalnessMap: new THREE.Texture(),
      roughnessMap: new THREE.Texture(),
    });
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.bind(new THREE.Skeleton([bone]));
    const root = new THREE.Group();
    root.add(bone);
    root.add(mesh);

    wearHollows(root);
    expect(mesh.geometry.attributes.hollow).toBeUndefined();
    expect(mat.userData.hollows).toBeUndefined();

    // Biped must skip legacy hand grafting when body carries embedded PBR maps (even if options.hands is supplied).
    const idleClip = new THREE.AnimationClip('idle', 0.5, [new THREE.QuaternionKeyframeTrack('pelvis.quaternion', [0, 0.5], [0, 0, 0, 1, 0, 0, 0, 1])]);
    const biped = new Biped(
      { scene: root, animations: [] } as never,
      { scene: new THREE.Group(), animations: [idleClip] } as never,
      { light: false, holdRight: false, holdLeft: false, hero: 'warrior', hands: { file: { scene: new THREE.Group() } as never, holds: { r: true, l: true } } },
    );
    expect(biped.hands).toBeNull();
    biped.dispose();
  });
});
