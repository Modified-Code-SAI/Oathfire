// Weather on stone walls. Rain splashes up off the ground and the wet climbs a wall a little way, so the
// bottom of an old wall is darker than the rest, up to a ragged line where it dries out, and moss takes hold
// in the joints low down. Rain off the top runs down the face and leaves streaks below it. Without these a
// wall looks as if it had been set down that morning.
//
// How high a dot stands above the ground in front of it comes from the map's baked heights (worldShade.ts):
// the shade already reads them three quarters of a metre out from each surface, which on a wall's side is
// the ground or floor in front of it. So a wall on a raised floor is damp from that floor up, and the side of
// a wall walk is not damp at all where it stands above the street. On a high wall walk, where little
// splashes, the damp is fainter. The top of the wall is read from the same heights, just inside its face.

import * as THREE from 'three';

/** How strong the weather is on each kind of wall, and the noise it is made ragged with. */
export interface WeatherUniforms {
  weatherStrength: THREE.IUniform<number>;
  weatherNoise: THREE.IUniform<THREE.Texture | null>;
}

/** Lowest and highest the damp climbs, in metres above the ground in front. */
export const TIDE_LOW = 0.45;
export const TIDE_HIGH = 1.3;
/** Farthest streaks run down from a wall's top, in metres. */
export const STREAK_REACH = 3.2;

export const WEATHER_PARS = /* glsl */ `
uniform float weatherStrength;
uniform sampler2D weatherNoise;
// Where a dot is on a wall's face: how far along it, and how high.
vec2 weatherFace( vec3 at, vec3 normal ) {
  vec2 n = normalize( normal.xz + vec2( 1e-5, 0.0 ) );
  return vec2( dot( at.xz, vec2( - n.y, n.x ) ), at.y );
}
// How damp a dot is at its foot (x) and how streaked it is from its top (y), 0 to 1 each. \`ahead\` is the
// point three quarters of a metre out from it, where the shade reads.
vec2 weatherMarks( vec3 ahead, vec3 normal ) {
  float upright = 1.0 - smoothstep( 0.35, 0.75, abs( normal.y ) );
  if ( upright <= 0.0 || weatherStrength <= 0.0 ) return vec2( 0.0 );
  vec2 uv = ( ahead.xz - worldShadeBox.xy ) * worldShadeBox.zw;
  vec2 high = texture2D( worldShadeHigh, uv ).xy;
  // The floor in front: the top of what stands there, or, below that top, the ground beside it.
  float onTop = smoothstep( high.x - 0.45, high.x - 0.1, ahead.y );
  float foot = mix( high.y, high.x, onTop );
  float above = ahead.y - foot;
  // Rain off the top runs down the face in streaks, a metre or three. The top is read from the cell a third
  // of a metre inside the face, as it is (the picture's cells are half a metre, so a wall thinner than about
  // two thirds of a metre may read the ground beyond it, and is left without).
  vec2 n = normalize( normal.xz + vec2( 1e-5, 0.0 ) );
  ivec2 cells = textureSize( worldShadeHigh, 0 );
  vec2 inside = ( ahead.xz - n * 1.08 - worldShadeBox.xy ) * worldShadeBox.zw;
  float top = texelFetch( worldShadeHigh, clamp( ivec2( floor( inside * vec2( cells ) ) ), ivec2( 0 ), cells - 1 ), 0 ).x;
  float below = top - ahead.y;
  // Most of a wall is neither near its foot nor near its top: it is left as it is, with no more reading.
  bool nearFoot = above < ${(TIDE_HIGH + 0.3).toFixed(2)};
  bool nearTop = below > - 0.05 && below < ${(STREAK_REACH + 0.05).toFixed(2)};
  if ( ! nearFoot && ! nearTop ) return vec2( 0.0 );
  vec2 face = weatherFace( ahead, normal );
  // Runs down the face where more water came down it.
  float runs = texture2D( weatherNoise, face * vec2( 0.45, 0.02 ) + 0.71 ).g;
  float damp = 0.0, streak = 0.0;
  if ( nearFoot ) {
    // The line it dries out at wanders up and down along the wall, and is ragged close to.
    float wander = texture2D( weatherNoise, vec2( face.x * 0.012, 0.17 ) ).r * 0.7 + texture2D( weatherNoise, vec2( face.x * 0.05, 0.61 ) ).g * 0.3;
    float ragged = texture2D( weatherNoise, face * vec2( 0.37, 0.6 ) ).b - 0.5;
    float tide = ${TIDE_LOW.toFixed(2)} + smoothstep( 0.15, 0.85, wander ) * ${(TIDE_HIGH - TIDE_LOW).toFixed(2)};
    damp = ( 1.0 - smoothstep( tide - 0.22, tide + 0.06, above + ragged * 0.3 ) ) * ( 0.75 + 0.25 * runs );
    // Little splashes up onto a floor well above the ground.
    damp *= 1.0 - 0.65 * smoothstep( 1.0, 3.0, ( foot - high.y ) * onTop );
  }
  if ( nearTop ) {
    float reach = 0.8 + ${(STREAK_REACH - 0.8).toFixed(2)} * texture2D( weatherNoise, vec2( face.x * 0.09, 0.33 ) ).r;
    streak = smoothstep( 0.5, 0.85, runs ) * ( 1.0 - smoothstep( 0.0, reach, below ) ) * smoothstep( - 0.05, 0.05, below );
  }
  return vec2( damp, streak ) * upright * weatherStrength;
}
// A surface's colour with the weather on it. \`open\` is how open the picture is at the dot (its crevice shadow,
// 1 where nothing hides it): moss grows in the joints.
vec3 weatherColour( vec3 colour, vec2 marks, float open, vec2 face ) {
  float damp = marks.x;
  if ( damp + marks.y <= 0.0 ) return colour;
  float luma = dot( colour, vec3( 0.3, 0.59, 0.11 ) );
  // Streaks are a little darker and greyer.
  colour = mix( colour, vec3( luma ) * vec3( 0.74, 0.74, 0.72 ), marks.y * 0.55 );
  // Damp stone is darker, and a little greyer and greener.
  vec3 wet = mix( colour, vec3( luma ) * vec3( 0.94, 1.0, 0.88 ), 0.2 ) * 0.6;
  float patches = texture2D( weatherNoise, face * vec2( 0.07, 0.11 ) + 0.43 ).g;
  float moss = smoothstep( 0.3, 0.8, damp ) * smoothstep( 0.04, 0.2, 1.0 - open ) * smoothstep( 0.3, 0.7, patches );
  wet = mix( wet, luma * vec3( 0.66, 0.8, 0.36 ), moss * 0.85 );
  return mix( colour, wet, damp );
}
`;

/**
 * Adds the weather's functions to a shader that already takes the shade (see `takeShade`), which they read
 * the map's heights from.
 */
export const weatherPars = (shader: THREE.WebGLProgramParametersWithUniforms, uniforms: WeatherUniforms): void => {
  if (!shader.fragmentShader.includes('uniform sampler2D worldShadeHigh;')) throw new Error('weather needs the shade: call takeShade first');
  if (!shader.fragmentShader.includes('#include <aomap_pars_fragment>')) throw new Error('three has changed its standard shader; see weather.ts');
  Object.assign(shader.uniforms, uniforms);
  shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_pars_fragment>', () => '#include <aomap_pars_fragment>\n' + WEATHER_PARS);
};

/** Colours a dot for the weather, given an expression for how open its picture is. Runs where the colour is worked out. */
export const weatherFragment = (open: string): string => /* glsl */ `
{
  vec3 weatherNormal = normalize( vShadeNormal );
  diffuseColor.rgb = weatherColour( diffuseColor.rgb, weatherMarks( vShadeAt, weatherNormal ), ${open}, weatherFace( vShadeAt, weatherNormal ) );
}
`;
