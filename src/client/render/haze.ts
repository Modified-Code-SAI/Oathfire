// The haze of distance, lit by a low sun. Real air glows where it lies toward the sun and keeps its
// own colour away from it, and at golden hour that glow is what makes far walls, roofs and trees look
// warm and deep. Every lit material mixes the scene's haze in through the same few lines of shader,
// so those lines are changed once here: the haze is its own colour away from the sun and warms and
// brightens toward it. It costs a few sums for each dot drawn.

import * as THREE from 'three';

/**
 * The way to the sun; and the colour the haze gains toward it, with (fourth) one over the distance in
 * metres over which sunlit air builds up. Every material reads these same arrays.
 */
const sunWay = new Float32Array([0, 1, 0]);
const sunGlow = new Float32Array([0, 0, 0, 1 / 110]);

// Each material copies its uniforms from these when it is first drawn. Plain arrays are copied by
// reference, so changing them in place reaches every material at once.
for (const lib of Object.values(THREE.ShaderLib)) {
  if (!lib.uniforms.fogColor) continue;
  lib.uniforms.hazeSun = { value: sunWay };
  lib.uniforms.hazeGlow = { value: sunGlow };
}

const chunks = THREE.ShaderChunk as Record<string, string>;
chunks.fog_pars_vertex += /* glsl */ `
#ifdef USE_FOG
  varying vec3 vHazeRay;
  varying float vHazeWorldY;
#endif`;
// From the eye to this point, turned from the eye's frame into the world's.
// Using cameraPosition.y + vHazeRay.y works identically across PBR, Sprite, Instanced, and custom ShaderMaterials
// without depending on `transformed` or `modelMatrix`.
chunks.fog_vertex += /* glsl */ `
#ifdef USE_FOG
  vHazeRay = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;
  vHazeWorldY = cameraPosition.y + vHazeRay.y;
#endif`;
chunks.fog_pars_fragment += /* glsl */ `
#ifdef USE_FOG
  varying vec3 vHazeRay;
  varying float vHazeWorldY;
  uniform vec3 hazeSun;
  uniform vec4 hazeGlow;
#endif`;
chunks.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  // Subtle height-based atmospheric pooling: mist rests gently in low riverbeds, brooks, and volcanic moats
  // while towers, battlements, and mountain ridges stand crisp against the sky.
  float heightPool = 1.0 + 0.34 * exp( -max( 0.0, vHazeWorldY + 1.5 ) * 0.14 );
  #ifdef FOG_EXP2
    float effDensity = fogDensity * heightPool;
    float fogFactor = 1.0 - exp( - effDensity * effDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  float hazeLit = hazeShine( max( dot( normalize( vHazeRay ), hazeSun ), 0.0 ) );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor + hazeGlow.rgb * hazeLit, fogFactor );
  // Sunlight caught by the air between the eye and the point: it builds up over the first hundred metres
  // or so, much sooner than the haze hides things, and only shows where the air lies toward the sun.
  gl_FragColor.rgb += hazeGlow.rgb * hazeLit * ( 1.0 - exp( - vFogDepth * hazeGlow.a ) );
#endif`;
chunks.fog_pars_fragment += /* glsl */ `
#ifdef USE_FOG
  // How much of the glow the haze has, from 0 looking square away from the sun to 1 looking straight at it:
  // a broad warmth over half the sky and a brighter halo round the sun itself.
  float hazeShine( float toSun ) {
    float t2 = toSun * toSun;
    float t4 = t2 * t2;
    float t16 = t4 * t4 * t4 * t4;
    return 0.5 * t2 * toSun + 0.5 * t16;
  }
#endif`;

/** The same as the shader's `hazeShine`, for colours worked out ahead of time (the far land). */
export const hazeShine = (toSun: number): number => {
  const t = Math.max(0, toSun);
  return 0.5 * t * t * t + 0.5 * t ** 16;
};

/** How much sunlit air lies between the eye and a point this far away, as the shader has it. */
export const hazeAir = (depth: number): number => 1 - Math.exp(-depth * sunGlow[3]!);

/** Sets the way to the sun (need not be of unit length) and the colour, in linear light, that the haze gains toward it. */
export const setHaze = (toSun: THREE.Vector3, glow: THREE.Color, reach = 110): void => {
  const way = toSun.clone().normalize();
  sunWay.set([way.x, way.y, way.z]);
  sunGlow.set([glow.r, glow.g, glow.b, 1 / reach]);
};

/** The haze's uniforms, for a material of our own that wears the haze through three's fog lines. */
export const hazeUniforms = (): { hazeSun: { value: Float32Array }; hazeGlow: { value: Float32Array } } => ({
  hazeSun: { value: sunWay },
  hazeGlow: { value: sunGlow },
});
