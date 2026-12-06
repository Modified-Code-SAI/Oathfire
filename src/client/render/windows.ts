import * as THREE from 'three';

// Windows you can see into. A pane was a flat sheet of orange light; now there is a room behind each one,
// drawn in the pane itself as the eye looks through it: a back wall with a cupboard against it, side walls,
// a plank floor and a beamed ceiling, lit warm by a lamp hung in it, some with curtains drawn back to either
// side. Nothing is built for the rooms: the pane works out where the eye's line would meet the room's walls,
// so a room moves as a room would as you walk past, at the cost of a few sums on a handful of small panes.
// The glass in front still mirrors the sky as it did.

/** Where the floor of a room is below the middle of its window, in metres. */
const SILL = 1.35;
/** Added to a pane's own coordinates so that they are never below nothing when kept as colours. */
const SHIFT = 2;

/**
 * A pane of glass `w` by `h` metres. Each corner carries where it is on the pane, and the room behind it,
 * in its colour, which the world's batching keeps when it joins every pane into one mesh.
 */
export const windowPane = (w: number, h: number, room: number): THREE.BufferGeometry => {
  const geo = new THREE.PlaneGeometry(w, h);
  const pos = geo.getAttribute('position');
  const colours = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    colours[i * 3] = pos.getX(i) + SHIFT;
    colours[i * 3 + 1] = pos.getY(i) + SHIFT;
    colours[i * 3 + 2] = room;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geo;
};

const VERTEX_HEAD = /* glsl */ `
varying vec3 vRoomWorld;
varying vec3 vRoomNormal;
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float roomGlow;
varying vec3 vRoomWorld;
varying vec3 vRoomNormal;
float roomHash( float n ) { return fract( sin( n * 91.345 ) * 47453.13 ); }
vec3 roomLook() {
	vec3 n = normalize( vRoomNormal );
	vec3 across = normalize( cross( vec3( 0.0, 1.0, 0.0 ), n ) );
	vec3 up = cross( n, across );
	vec3 look = normalize( vRoomWorld - cameraPosition );
	vec3 d = vec3( dot( look, across ), dot( look, up ), min( dot( look, n ), -0.02 ) );
	d.xy = sign( d.xy ) * max( abs( d.xy ), vec2( 1e-4 ) );
	// A whole number, so that the hair of difference the pane's corners pick up on their way here cannot
	// change which room is behind it from one dot to the next.
	float seed = floor( vColor.z * 64.0 + 0.5 );
	// Each room its own size, its window somewhere along its front wall.
	vec3 size = vec3( 2.6 + 1.6 * roomHash( seed + 1.0 ), 2.3 + 0.4 * roomHash( seed + 2.0 ), 2.4 + 1.8 * roomHash( seed + 3.0 ) );
	float off = ( roomHash( seed + 4.0 ) - 0.5 ) * ( size.x - 1.4 );
	vec2 onPane = vColor.xy - ${SHIFT.toFixed(1)};
	vec3 p = vec3( onPane.x + off, onPane.y + ${SILL.toFixed(2)}, 0.0 );
	vec3 lo = vec3( -0.5 * size.x, 0.0, -size.z );
	vec3 hi = vec3( 0.5 * size.x, size.y, 0.0 );
	vec3 far = max( ( lo - p ) / d, ( hi - p ) / d );
	// Which face the line meets first, told by comparing the three, never by testing for equal numbers,
	// which a graphics card may work out a hair apart.
	bool back = far.z <= far.x && far.z <= far.y;
	bool wall = !back && far.x <= far.y;
	float t = back ? far.z : wall ? far.x : far.y;
	vec3 hit = p + d * t;
	vec3 colour;
	float edge;
	if ( back ) {
		// The back wall, and a cupboard against it.
		colour = vec3( 0.58, 0.47, 0.36 );
		float at = ( roomHash( seed + 5.0 ) - 0.5 ) * ( size.x - 1.2 );
		if ( abs( hit.x - at ) < 0.45 && hit.y < 1.7 ) colour = vec3( 0.25, 0.15, 0.08 ) * ( 0.8 + 0.2 * step( 0.04, abs( hit.x - at ) ) );
		edge = min( min( hit.x - lo.x, hi.x - hit.x ), min( hit.y, hi.y - hit.y ) );
	} else if ( wall ) {
		colour = vec3( 0.55, 0.45, 0.34 );
		edge = min( min( hit.y, hi.y - hit.y ), hit.z - lo.z );
	} else if ( d.y < 0.0 ) {
		// Floor boards.
		colour = vec3( 0.3, 0.19, 0.1 ) * ( 0.82 + 0.18 * step( 0.06, fract( hit.x * 4.0 ) ) );
		edge = min( min( hit.x - lo.x, hi.x - hit.x ), hit.z - lo.z );
	} else {
		// A ceiling crossed by beams.
		colour = fract( hit.z * 1.4 ) < 0.25 ? vec3( 0.13, 0.08, 0.05 ) : vec3( 0.42, 0.33, 0.24 );
		edge = min( min( hit.x - lo.x, hi.x - hit.x ), hit.z - lo.z );
	}
	// Darker into the corners, as a room is.
	colour *= 0.55 + 0.45 * smoothstep( 0.0, 0.45, edge );
	// The lamp, hung from the ceiling toward the back.
	vec3 lamp = vec3( off * 0.3, size.y - 0.55, -0.6 * size.z );
	vec3 toLamp = lamp - hit;
	float near = 1.0 / ( 1.0 + 0.8 * dot( toLamp, toLamp ) );
	vec3 light = vec3( 1.0, 0.64, 0.34 ) * ( 0.16 + 2.4 * near );
	vec3 inside = colour * light;
	// Curtains drawn back to either side, a little behind the glass, in half the rooms.
	if ( roomHash( seed + 6.0 ) > 0.5 ) {
		vec3 c = p + d * ( -0.14 / d.z );
		float from = abs( c.x - off );
		if ( from > 0.27 && from < 0.75 && c.y > ${SILL.toFixed(2)} - 0.7 && c.y < ${SILL.toFixed(2)} + 0.75 ) {
			float pick = roomHash( seed + 7.0 );
			vec3 cloth = pick < 0.33 ? vec3( 0.5, 0.1, 0.07 ) : pick < 0.66 ? vec3( 0.2, 0.32, 0.15 ) : vec3( 0.55, 0.4, 0.14 );
			// Lit from the room behind, in a few soft folds.
			inside = cloth * ( 0.75 + 0.25 * sin( c.x * 18.0 + seed ) ) * vec3( 1.0, 0.7, 0.45 ) * 0.9;
		}
	}
	return inside;
}
`;

/** Glass with a lit room behind it. `glow` is how brightly the rooms are lit. */
export const windowMaterial = (glow: number): THREE.MeshStandardMaterial => {
  const mat = new THREE.MeshStandardMaterial({ color: 0x10151b, roughness: 0.12, metalness: 0, vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.roomGlow = { value: glow };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
	vRoomWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
	vRoomNormal = normalize( mat3( modelMatrix ) * objectNormal );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_pars_fragment>', `#include <color_pars_fragment>\n${FRAGMENT_HEAD}`)
      // The colour of a pane's corners is where they are, not a tint: the glass keeps its own colour.
      .replace('#include <color_fragment>', '')
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
	totalEmissiveRadiance += roomLook() * roomGlow * 0.5;`);
  };
  mat.customProgramCacheKey = () => 'window-room';
  mat.name = 'window';
  return mat;
};
