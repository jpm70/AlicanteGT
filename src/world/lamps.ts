import * as THREE from 'three';
import { OPEN_LIMIT, type DeckLine } from './decks';

/**
 * Los faros del coche y las lámparas de los túneles. No son luces de Three: añadir una obliga a recompilar todos los materiales (segundos de parón). Son un término más del
 * trozo de shader que comparten todos: se encienden, se mueven y se apagan cambiando unos números, y apagadas no cuestan nada.
 * 1) Faros: luz de cruce con su corte (plano a la izquierda, sube 11° a la derecha) sobre calzada, fachadas, coches y gente.
 * 2) Túneles: bajo techo no entran ni el sol ni el cielo, salvo cerca de las bocas; alumbran los paneles del techo, que también se reflejan en la chapa.
 * Lo compilan casi todos los materiales: cada línea de más en el shader de píxel se paga unas treinta veces al cargar. Por eso el sitio de cada punto dentro del túnel se busca
 * en los vértices, y viaja en un solo vector: cada uno que se añade cuesta en todos los triángulos, haya túnel o no.
 */
const ROWS = 48, HEAD = 10;
/** Los números que leen todos los materiales. Three copia las uniformes de cada material, pero un Float32Array lo comparten todos. */
const U = new Float32Array(HEAD * 4), T = new Float32Array(2 * ROWS * 4);
/** Separación (m) de los paneles del techo y centro del primero, como los dibuja tools/world_decks.py. */
const GAP = 12, FIRST = 0.525;
const CEIL = 0.45;                    // m del techo por debajo de la calle
const OUT = 15;                       // m de trinchera, fuera de la boca, hasta donde llega la luz de dentro
const SPAN = 270;                     // m de túnel que caben en la tabla: con las filas que hay, se aparta del eje menos de 30 cm
const EDGE = 0.5, LID = 0.3;          // márgenes (m) a los lados y por encima: el bordillo queda al pie del muro, y la tabla no es exacta

const VARY = /* glsl */`
#ifdef STANDARD
uniform vec4 uLamps[ ${HEAD} ];
varying vec4 vTube;                   // en un túnel: metros por el eje, separación del eje (con signo), metros hasta el techo (negativo: no está en ninguno) y cuál de los dos (0 o 1) más, de 0,1 a 0,9, cuánto se tuerce ahí el eje
#endif
`;

const VERT_PARS = VARY + /* glsl */`
#ifdef STANDARD
uniform vec4 uTubes[ ${2 * ROWS} ];
/** Dónde queda p en el túnel j: metros por el eje, separación del eje y metros hasta el techo. */
vec3 tubeAt( int j, vec3 p, out float t ) {
  vec4 o = uLamps[ 6 + j ];
  vec2 e = p.xz - o.xy;
  float n = uLamps[ 8 + j ].x, c = dot( e, o.zw ) * n, k = clamp( floor( c ), 0.0, ${ROWS - 2}.0 );
  int i = j * ${ROWS} + int( k );
  vec3 a = uTubes[ i ].xyz, d = uTubes[ i + 1 ].xyz - a, m = a + d * ( c - k );
  t = d.x * n;
  float w = inversesqrt( 1.0 + t * t ), l = e.y * o.z - e.x * o.w - m.x;
  if ( abs( c - ${((ROWS - 1) / 2).toFixed(1)} ) > ${(ROWS / 2).toFixed(1)} ) return vec3( m.z, 0.0, uLamps[ 2 ].w > 0.0 ? 3.0 : - 1e5 );      // más allá de la tabla: desde dentro, lo que se ve es el fondo del túnel
  return vec3( m.z + l * t * w, l * w, m.y - p.y );
}
#endif
`;

const VERT = /* glsl */`
#ifdef STANDARD
{
	vec3 wP = cameraPosition + ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;
	vTube = vec4( 0.0, 0.0, - 1e5, 0.5 );
	if ( wP.y < uLamps[ 3 ].w ) {                                      // solo lo que no está más alto que los túneles cercanos (con 1 m de margen: el borde de la trinchera queda por encima del techo)
		float u, v; vec3 a = tubeAt( 0, wP, u ), b = tubeAt( 1, wP, v );
		float j = abs( b.y ) + 2.0 * uLamps[ 2 ].w < abs( a.y ) ? 1.0 : 0.0;      // donde dos van pegados, cada cosa es del que tiene el eje más cerca; y yendo por dentro de uno, suyo es todo lo que hay entre sus muros
		if ( j > 0.5 ) { a = b; u = v; }
		if ( abs( a.y ) < uLamps[ 8 + int( j ) ].y ) vTube = vec4( a, j + 0.5 + 0.4 * clamp( u, - 1.0, 1.0 ) );
	}
}
#endif
`;

const PARS = VARY + /* glsl */`
float lampDay = 1.0;                  // cuánta luz del día llega (0 en el fondo de un túnel)
/** Luz de cruce de los dos faros: x hacia la derecha, desde el más cercano, e y hacia arriba, por metro de distancia. */
float lowBeam( float x, float y ) {
  float v = y + 0.010 - clamp( x, 0.0, 0.25 ) * 0.2, x2 = x * x, a = v / 0.034, b = v / 0.15;
  return smoothstep( - 1.1, - 0.08, v ) * ( ( 1.0 - smoothstep( - 0.007, 0.016, v ) ) * ( 1.24 * exp( - x2 * 20.0 ) / ( 1.0 + a * a ) + exp( - x2 * 1.7 ) / ( 1.0 + b * b ) ) + 0.044 * exp( - x2 * 5.0 - max( v, 0.0 ) * 5.0 ) );
}
#if defined( USE_CLEARCOAT ) || defined( GLINT )
/** Lo que se refleja dentro de un túnel en la dirección r (a lo largo, arriba, a lo ancho) desde g, a h m del techo: los muros, con la luz a tramos, y los paneles, más borrosos cuanto más áspera es la superficie. */
float tunnelGlint( vec3 r, vec2 g, float h, vec4 tube, float rough ) {
  float k = h / max( r.y, 0.03 ), b = 0.04 + rough * rough * k, x = g.x + r.x * k, n = floor( ( x - ${FIRST} ) / ${GAP}.0 + 0.5 ) * ${GAP}.0 + ${FIRST};
  vec2 o = 1.0 - smoothstep( vec2( 0.52, 0.9 ) - b, vec2( 0.52, 0.9 ) + b, abs( vec2( x - n, g.y + r.z * k ) ) );
  float wall = ( tube.y - g.y * sign( r.z ) ) / max( abs( r.z ), 0.15 );
  return 0.03 + 0.14 * ( 1.0 - abs( r.y ) ) * ( 1.0 + 0.6 * ( 1.0 - rough ) * cos( ( g.x + r.x * wall - ${FIRST} ) * ${(2 * Math.PI / GAP).toFixed(5)} ) )
    + 6.0 * step( 0.03, r.y ) * step( tube.z, n ) * step( n, tube.w ) * o.x * o.y * min( 1.0, 0.6 / b );
}
#else
float tunnelGlint( vec3 r, vec2 g, float h, vec4 tube, float rough ) { return 0.03 + 0.14 * ( 1.0 - abs( r.y ) ); }
#endif
`;

const BEFORE_SUN = /* glsl */`
#ifdef STANDARD
	vec3 lampD = reflectedLight.directDiffuse, lampS = reflectedLight.directSpecular;      // hasta aquí, solo las luces puntuales (farolas y policía)
	#ifdef USE_CLEARCOAT
		vec3 lampC = clearcoatSpecularDirect;
	#endif
#endif
`;

const APPLY = /* glsl */`
#ifdef STANDARD
{
	#ifdef USE_CLEARCOAT
		clearcoatSpecularDirect = min( clearcoatSpecularDirect, lampC + uLamps[ 5 ].w );      // la luna no brilla en la chapa como un flash
	#endif
	if ( vTube.z > 1.5 * max( dot( geometryNormal, viewMatrix[ 1 ].xyz ), 0.0 ) ) {      // bajo techo (lo que mira hacia arriba, bastante por debajo: si no, es la calle que pasa por encima)
		int j = int( vTube.w );
		vec4 tube = uLamps[ 8 + j ], o = uLamps[ 6 + j ];
		float t = ( vTube.w - float( j ) - 0.5 ) * 2.5;
		vec2 u = ( o.zw + vec2( - o.w, o.z ) * t ) * inversesqrt( 1.0 + t * t );
		mat3 ax = mat3( viewMatrix ) * mat3( u.x, 0.0, u.y, 0.0, 1.0, 0.0, - u.y, 0.0, u.x );      // ejes del túnel: a lo largo, arriba, a lo ancho
		float m = min( vTube.x - tube.z, tube.w - vTube.x ), h = max( vTube.z - ${(LID + 0.03).toFixed(2)}, 0.0 ), in01 = smoothstep( - 7.0, 6.0, m );
		vec3 n = geometryNormal * ax, p = ( floor( ( vTube.x - ${FIRST} ) / ${GAP}.0 + 0.5 ) + vec3( - 1.0, 0.0, 1.0 ) ) * ${GAP}.0 + ${FIRST};      // los tres paneles más cercanos
		vec3 x = p - vTube.x, w = max( 1.0 - x * x / 324.0, 0.0 ), d2 = x * x + vTube.y * vTube.y + h * h + 0.3;
		w *= w * step( vec3( tube.z ), p ) * step( p, vec3( tube.w ) );
		lampDay = m > 0.0 ? 1.0 / ( 1.0 + m * m * 0.04 ) : 1.0;
		reflectedLight.directDiffuse = mix( lampD, reflectedLight.directDiffuse, lampDay );
		reflectedLight.directSpecular = mix( lampS, reflectedLight.directSpecular, lampDay );
		irradiance = irradiance * lampDay + uLamps[ 4 ].rgb * ( 80.0 * h * dot( w / ( d2 * d2 ), max( x * n.x + h * n.y - vTube.y * n.z, 0.0 ) ) + in01 * uLamps[ 4 ].w * ( 1.0 - 0.45 * n.y ) );
		iblIrradiance *= lampDay;
		radiance = radiance * lampDay + uLamps[ 4 ].rgb * in01 * tunnelGlint( reflect( - geometryViewDir, geometryNormal ) * ax, vTube.xy, h, tube, material.roughness );
		#ifdef USE_CLEARCOAT
			clearcoatSpecularDirect = mix( lampC, clearcoatSpecularDirect, lampDay );
			clearcoatRadiance = clearcoatRadiance * lampDay + uLamps[ 4 ].rgb * in01 * tunnelGlint( reflect( - geometryViewDir, geometryClearcoatNormal ) * ax, vTube.xy, h, tube, material.clearcoatRoughness );
		#endif
	}
	if ( uLamps[ 0 ].w > 0.0 ) {                                       // faros
		vec3 q = cameraPosition - uLamps[ 0 ].xyz - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xyz;
		float f = dot( q, uLamps[ 1 ].xyz ), y = dot( q, uLamps[ 3 ].xyz ) / f, x = dot( q, uLamps[ 2 ].xyz ), side = uLamps[ 1 ].w;      // desde los faros: metros hacia delante y a la derecha, y altura por metro
		if ( f > 0.3 && f < 120.0 ) {
			float e = lowBeam( ( x - clamp( x, - side, side ) ) / f, y ) * uLamps[ 0 ].w / ( 1.0 + dot( q, q ) / 90.0 ) * ( 1.0 - smoothstep( 70.0, 120.0, f ) );
			vec3 L = normalize( ( viewMatrix * vec4( uLamps[ 0 ].xyz, 1.0 ) ).xyz + vViewPosition );
			float nl = saturate( dot( geometryNormal, L ) ), lit = nl * 1.12 / ( nl + 0.12 );      // el asfalto devuelve hacia el coche más luz que una superficie mate ideal
			vec3 beam = uLamps[ 5 ].rgb * e / ( 1.0 + e * lit * ( 0.1 + 0.45 * nl ) );               // y el ojo se acomoda: lo que da de lleno (un coche delante, una pared) no quema
			float back = 0.0;
			#ifdef RETRO                                                       // señales y pintura: devuelven la luz hacia el coche, y también la poca que va por encima del corte
				back = float( RETRO ) * uLamps[ 0 ].w * 0.12 * exp( - 6.0 * x * x / ( f * f ) - max( y, 0.0 ) * 4.0 ) * ( 1.0 - smoothstep( 20.0, 110.0, f ) );
			#endif
			reflectedLight.directDiffuse += ( lit * beam + back * uLamps[ 5 ].rgb ) * BRDF_Lambert( material.diffuseContribution );
			#ifdef USE_CLEARCOAT                                               // en la chapa, además, su brillo: un lóbulo sencillo que no pasa de 0,4, porque un faro no es un punto y no llega a cegar
				float nh = max( dot( geometryClearcoatNormal, normalize( L + geometryViewDir ) ), 0.1 ), a2 = max( pow2( pow2( material.clearcoatRoughness ) ), 0.0006 );
				vec3 s = beam * nl * 0.0032 * exp( ( 1.0 - 1.0 / ( nh * nh ) ) / a2 ) / a2;
				clearcoatSpecularDirect += s * 0.4 / ( s + 0.4 );
			#endif
		}
	}
}
#endif
`;

const SUN = '#if ( NUM_DIR_LIGHTS > 0 )', COMMON = '#include <common>', LAST = '#include <fog_vertex>';
export interface LampChunks { begin: string; end: string; pars: string; vertex: string }

/** Añade el término a los trozos de shader. Devuelve null si Three ha cambiado y no se reconocen: entonces se queda todo como estaba. */
export function patchLampChunks({ begin, end, pars, vertex }: LampChunks): LampChunks | null {
  const once = (s: string, part: string) => s.split(part).length === 2;
  if (!once(begin, SUN) || !end.includes('RE_IndirectSpecular') || !pars.includes('diffuseContribution') || !once(vertex, COMMON) || !once(vertex, LAST)) return null;
  return { begin: begin.replace(SUN, BEFORE_SUN + SUN), end: APPLY + end, pars: pars + PARS, vertex: vertex.replace(COMMON, COMMON + VERT_PARS).replace(LAST, LAST + VERT) };
}

let patched: boolean | null = null;
function install(): boolean {
  if (patched !== null) return patched;
  const c = THREE.ShaderChunk as unknown as Record<string, string>, lib = THREE.ShaderLib.physical;
  const p = patchLampChunks({ begin: c.lights_fragment_begin, end: c.lights_fragment_end, pars: c.lights_physical_pars_fragment, vertex: lib.vertexShader });
  if (p) {
    c.lights_fragment_begin = p.begin; c.lights_fragment_end = p.end; c.lights_physical_pars_fragment = p.pars; lib.vertexShader = p.vertex;
    lib.uniforms.uLamps = { value: U }; lib.uniforms.uTubes = { value: T };
  }
  else c.lights_physical_pars_fragment += '\nfloat lampDay = 1.0;\n';                     // la usan la calzada y los suelos mojados
  return (patched = p !== null);
}

type Hf = (x: number, z: number) => number;
/** Un punto del eje: posición, cota del techo y distancia (m) desde el principio del túnel. */
export interface TubePoint { x: number; z: number; top: number; at: number }
/** Un túnel con techo: va cubierto de `from` a `to` metros. El eje sigue un poco más allá de las bocas, mientras no tuerza de golpe. */
export interface Tube { from: number; to: number; hw: number; axis: TubePoint[] }

/** Los túneles con techo de la ciudad. */
export function tubesOf(decks: DeckLine[], hf: Hf): Tube[] {
  const out: Tube[] = [];
  for (const d of decks) {
    if (d.w <= 5) continue;                                                      // rampas de garaje
    const n = d.p.length - 1, depth = d.p.map((q, i) => -(d.o0?.[i] ?? q[2])), roof = (i: number) => i < n && Math.min(depth[i], depth[i + 1]) >= OPEN_LIMIT;
    const straight = (i: number, j: number) => {                                    // los tramos i y j siguen más o menos el mismo rumbo
      const ax = d.p[i + 1][0] - d.p[i][0], az = d.p[i + 1][1] - d.p[i][1], bx = d.p[j + 1][0] - d.p[j][0], bz = d.p[j + 1][1] - d.p[j][1];
      return ax * bx + az * bz > 0.8 * Math.hypot(ax, az) * Math.hypot(bx, bz);
    };
    for (let i = 0; i < n; i++) {
      if (!roof(i)) continue;
      const from = i; while (roof(i)) i++;
      let a = from, b = i;
      while (a > 0 && from - a < OUT / 3 && straight(a - 1, from)) a--;
      while (b < n && b - i < OUT / 3 && straight(b, i - 1)) b++;
      out.push({ from: from * 3, to: i * 3, hw: d.w / 2, axis: d.p.slice(a, b + 1).map(([x, z], k) => ({ x, z, top: hf(x, z) - CEIL, at: (a + k) * 3 })) });      // en las teselas van cada 3 m
    }
  }
  return out;
}

const away = (t: Tube, x: number, z: number) => t.axis.reduce((m, p) => Math.min(m, Math.hypot(p.x - x, p.z - z)), Infinity);
/** Los túneles (dos como mucho: los dos sentidos de una avenida) que tienen algo a menos de `reach` m, empezando por el más cercano. */
export const nearTubes = (tubes: Tube[], x: number, z: number, reach = 280): Tube[] =>
  tubes.map((t) => ({ t, d: away(t, x, z) })).filter((e) => e.d < reach).sort((p, q) => p.d - q.d).slice(0, 2).map((e) => e.t);

/** Un trozo de túnel en forma de tabla: sobre la recta que une sus extremos, cada `step` m, cuánto se separa de ella el eje, la cota del techo y los metros recorridos por el eje. */
export interface Chord { x: number; z: number; dx: number; dz: number; step: number; rows: [number, number, number][] }
/** La tabla del trozo de túnel más cercano a (x, z). Avanza de 30 en 30 m, para que la luz no tiemble al circular. */
export function chordOf(tube: Tube, x: number, z: number): Chord {
  const p = tube.axis, last = p.length - 1, n = Math.min(last, SPAN / 3); let k = 0;
  p.forEach((q, i) => { if (Math.hypot(q.x - x, q.z - z) < Math.hypot(p[k].x - x, p[k].z - z)) k = i; });
  const a = Math.max(0, Math.min(last - n, Math.round((k - n / 2) / 10) * 10)), A = p[a], B = p[a + n], l = Math.hypot(B.x - A.x, B.z - A.z), dx = (B.x - A.x) / l, dz = (B.z - A.z) / l;
  const step = l / (ROWS - 1), rows: Chord['rows'] = [], c = (q: TubePoint) => (q.x - A.x) * dx + (q.z - A.z) * dz, off = (q: TubePoint) => (q.z - A.z) * dx - (q.x - A.x) * dz;
  for (let r = 0, i = a; r < ROWS; r++) {
    while (i < a + n - 1 && c(p[i + 1]) < r * step) i++;
    const s = p[i], e = p[i + 1], f = (r * step - c(s)) / (c(e) - c(s) || 1), mix = (u: number, v: number) => u + (v - u) * f;
    rows.push([mix(off(s), off(e)), mix(s.top, e.top), mix(s.at, e.at)]);
  }
  return { x: A.x, z: A.z, dx, dz, step, rows };
}

/** Para otros trozos de shader: cuánta luz del día llega a ese punto (1 al aire libre, 0 en el fondo de un túnel). */
export const dayGlsl = (): string => (install() ? 'lampDay' : '1.0');

/** Los faros de un coche: altura y avance (m) del punto medio entre los dos, lo que se separa cada uno de él y su color. */
export interface Headlamps { y: number; z: number; half: number; tint: readonly [number, number, number] }

/** Material que devuelve la luz de los faros hacia el coche, como las señales y la pintura de la calzada (`k`: cuánto). */
export function retro<T extends THREE.MeshStandardMaterial>(mat: T, k: number): T { mat.defines = { ...mat.defines, RETRO: k.toFixed(2) }; return mat; }
/** Material que refleja con detalle los paneles de los túneles: el asfalto y los cristales (la chapa ya lo hace). */
export function glossy<T extends THREE.MeshStandardMaterial>(mat: T): T { mat.defines = { ...mat.defines, GLINT: '' }; return mat; }

export class Lamps {
  private tubes: Tube[] = [];
  private x = Infinity;
  private z = Infinity;
  private readonly v = new THREE.Vector3();

  /** Hay que crearlo antes de compilar el primer material. */
  static create(): Lamps | null { return install() ? new Lamps() : null; }

  private constructor() {
    U.fill(0); U[15] = -1e9;
    U.set([1, 0.94, 0.82, 0.55], 16);
    this.moon(0);
  }

  /** Tope del brillo del sol o de la luna en la chapa: de día (`dark` a 0), ninguno. */
  moon(dark: number) { U[23] = Math.min(1e6, 0.6 / dark ** 8); }

  setTunnels(decks: DeckLine[], hf: Hf) { this.tubes = tubesOf(decks, hf); this.x = Infinity; }

  /** Faros: `m` es la matriz del coche, que mira a −Z. Con `power` a 0, o sin faros, no alumbra. */
  beam(power: number, m: THREE.Matrix4, at?: Headlamps) {
    U[3] = at ? power : 0;
    if (!at || power <= 0) return;
    const e = m.elements, v = this.v.set(0, at.y, at.z).applyMatrix4(m);
    U[0] = v.x; U[1] = v.y; U[2] = v.z;
    U[4] = -e[8]; U[5] = -e[9]; U[6] = -e[10]; U[7] = at.half;
    U[8] = e[0]; U[9] = e[1]; U[10] = e[2];
    U[12] = e[4]; U[13] = e[5]; U[14] = e[6];
    U.set(at.tint, 20);
  }

  /** Túneles que se ven desde la cámara. `inside`: va por dentro de uno. */
  update(x: number, z: number, inside: boolean) {
    U[11] = inside ? 1 : 0;
    if (Math.hypot(x - this.x, z - this.z) < 6) return;
    this.x = x; this.z = z;
    const near = nearTubes(this.tubes, x, z); U[15] = -1e9;
    for (let j = 0; j < 2; j++) {
      const t = near[j];
      if (!t) { for (const k of [6, 8]) U.fill(0, (k + j) * 4, (k + j + 1) * 4); T.fill(1e6, j * ROWS * 4, (j * ROWS + 2) * 4); continue; }      // a un millón de metros: nada cae dentro
      const c = chordOf(t, x, z);
      U.set([c.x, c.z, c.dx, c.dz], (6 + j) * 4);
      U.set([1 / c.step, t.hw + EDGE, t.from, t.to], (8 + j) * 4);
      c.rows.forEach(([off, top, at], r) => { T.set([off, top + LID, at], (j * ROWS + r) * 4); U[15] = Math.max(U[15], top + 1); });
    }
  }
}
