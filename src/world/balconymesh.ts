import * as THREE from 'three';
import { ALWAYS, AT, BAR_GLSL, BARE, CLOTHS, FORGED, GLAZED, IRONS, LOOK, NEXT_L, NEXT_R, PLANTS, SLABS, SOLID, THICK, type Balconies } from './balconies';
import { FLOOR } from './fronts';
import { f1, list } from './walls';

/**
 * Dibujo de los balcones (balconies.ts). Todos son copias de dos piezas: la obra (losa, antepecho, separador entre vecinos y lona), opaca, y la barandilla, tres cuadros transparentes
 * cuyos barrotes calcula el sombreador: gruesos y nítidos de cerca, un velo cada vez más tupido al mirar la calle a lo largo, y sin parpadeo de lejos.
 * A partir de cierta distancia encogen contra la pared hasta desaparecer (`uBal`) y queda la barandilla pintada de la fachada, que a la vez deja de dibujar la puerta (walls.ts).
 */

/** Trozos por lado de la tesela: cada uno se descarta por la cámara y por la distancia. */
const CELLS = 8;
/** Pieza de cada cuadro de la obra: 0 frente, 1 y 2 costados, 3 por debajo, 4 suelo, 5 a 7 albardilla del antepecho, 8 lona y 9 su faldón. x a lo ancho, y 0 bajo la losa, 1 suelo, 2 alto del antepecho, z hacia la calle. */
const WORK: [part: number, ...corners: [number, number, number][]][] = [
  [0, [0, 0, 1], [1, 0, 1], [1, 2, 1], [0, 2, 1]], [1, [0, 0, 0], [0, 0, 1], [0, 2, 1], [0, 2, 0]], [2, [1, 0, 1], [1, 0, 0], [1, 2, 0], [1, 2, 1]], [3, [0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [4, [0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
  [5, [0, 2, 1], [1, 2, 1], [1, 2, 0], [0, 2, 0]], [6, [0, 2, 1], [1, 2, 1], [1, 2, 0], [0, 2, 0]], [7, [0, 2, 1], [1, 2, 1], [1, 2, 0], [0, 2, 0]], [8, [0, 0, 1], [1, 0, 1], [1, 1, 0], [0, 1, 0]], [9, [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]];
const RAIL: typeof WORK = [[0, [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [1, [0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [2, [1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]];

const VERTEX = /* glsl */`
attribute vec4 iPos;         // esquina izquierda en la pared, a la altura del suelo, y rumbo
attribute vec4 iSize;        // ancho, vuelo y alto de la barandilla
attribute vec4 iLook;        // barandilla, hierro + 8 × lona, losa y señales
attribute vec4 iTint;        // azar y color de la pared
attribute float aPart;
uniform vec2 uBal;
varying vec3 vP;             // metros: a lo ancho, altura sobre el suelo del balcón y hacia la calle
varying vec4 vS;             // ancho, vuelo, alto y azar
varying vec4 vK;             // pieza, barandilla, losa (o hierro) y señales
varying vec3 vC;`;
const PLACE = /* glsl */`
  vec3 nO = vec3(sin(iPos.w), 0.0, cos(iPos.w)), tO = vec3(nO.z, 0.0, -nO.x), q = vec3(position.x * iSize.x, 0.0, position.z * iSize.y);
  int part = int(aPart + 0.5), fl = int(iLook.w + 0.5), cloth = int(iLook.y + 0.5) >> 3;
  bool solid = abs(iLook.x - ${f1(SOLID)}) < 0.5, gone = false;
  float W = iSize.x, D = iSize.y, H = iSize.z, near = (fl & ${ALWAYS}) != 0 ? 1.0 : 1.0 - smoothstep(uBal.x, uBal.y, distance((modelMatrix * vec4(iPos.xyz, 1.0)).xyz, cameraPosition));`;
const PLACED = /* glsl */`
  vec3 transformed = iPos.xyz + (gone || near <= 0.0 ? vec3(0.0) : tO * q.x + vec3(0.0, q.y, 0.0) + nO * q.z * near);
  vP = q; vS = vec4(W, D, H, iTint.x); vC = iTint.yzw / 255.0;`;
const FRAGMENT = /* glsl */`
varying vec3 vP;
varying vec4 vS;
varying vec4 vK;
varying vec3 vC;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 slin(vec3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
float band(float v, float a, float b, float w) { return clamp((v - a) / w + 0.5, 0.0, 1.0) - clamp((v - b) / w + 0.5, 0.0, 1.0); }${BAR_GLSL}`;

const patch = (mat: THREE.MeshStandardMaterial, key: string, uBal: { value: THREE.Vector2 }, place: string, head: string, color: string, rough: string, glow = '') => {
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBal = uBal;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>${VERTEX}`)
      .replace('#include <begin_vertex>', `${PLACE}${place}${PLACED}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>${FRAGMENT}${head}`)
      .replace('#include <color_fragment>', color)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${glow}`);
  };
  return mat;
};

/** Los dos materiales, comunes a todas las teselas. `uBal`: metros a los que empiezan a encoger y desaparecen. */
export function balconyMaterials(uBal: { value: THREE.Vector2 }): { work: THREE.MeshStandardMaterial; rail: THREE.MeshStandardMaterial } {
  const work = patch(new THREE.MeshStandardMaterial({ flatShading: true, side: THREE.DoubleSide, roughness: 0.86, metalness: 0 }), 'balcones', uBal, /* glsl */`
  float top = ${f1(FLOOR - THICK - 0.03)}, low = mix(1.3, 2.15, fract(iTint.x * 0.618)), reach = D - 0.08 + (top - low) * 0.5;      // la lona baja del techo hacia fuera, más o menos recogida según el vecino
  if (part < 5) {
    q.y = position.y < 0.5 ? ${f1(-THICK)} : position.y > 1.5 && solid ? H : 0.0;
    if (part == 1) gone = (fl & ${NEXT_L}) != 0;
    if (part == 2 && (fl & ${NEXT_R}) != 0 && position.y > 1.5) q.y = 1.9;                       // separador entre dos vecinos
  } else if (part < 8) {
    gone = !solid || (part == 6 && (fl & ${NEXT_L}) != 0) || (part == 7 && (fl & ${NEXT_R}) != 0);
    q = part == 5 ? vec3(q.x, H, D + mix(-0.12, 0.015, position.z)) : vec3(part == 6 ? position.x * 0.12 : W - (1.0 - position.x) * 0.12, H, q.z);
  } else {
    gone = cloth == 0;
    q = part == 8 ? vec3(mix(0.04, W - 0.04, position.x), mix(top, low, position.z), mix(D - 0.08, reach, position.z)) : vec3(mix(0.04, W - 0.04, position.x), low - (1.0 - position.y) * 0.2, reach + 0.01 * (1.0 - position.y));
  }
  vK = vec4(aPart, part < 8 ? iLook.x : float(cloth), iLook.z, iLook.w);`,
  /* glsl */`
const vec3 SLABS[${SLABS.length}] = ${list(SLABS)};
const vec3 CLOTH_A[${CLOTHS.length}] = ${list(CLOTHS.map((c) => c[0]))};
const vec3 CLOTH_B[${CLOTHS.length}] = ${list(CLOTHS.map((c) => c[1]))};
const vec3 TILES[4] = ${list([0x9a5f47, 0xa8977f, 0x8f8d88, 0xb7a78f])};`,
  /* glsl */`
  int part = int(vK.x + 0.5), fl = int(vK.w + 0.5);
  float W = vS.x, D = vS.y, seed = vS.w, H = part == 2 && (fl & ${NEXT_R}) != 0 ? 1.9 : vS.z, along = part == 0 ? vP.x : vP.z, wy = max(fwidth(vP.y), 0.001), wz = max(fwidth(vP.z), 0.001);
  vec3 c = SLABS[int(vK.z + 0.5)];
  if (part < 3) {                                                                               // canto de la losa, con su filete y el goterón, y encima el antepecho o el separador
    float h = vP.y, near = clamp(0.03 / max(fwidth(along), 0.001), 0.0, 1.0), stain = h21(vec2(floor(along * 7.0), seed));
    vec3 wall = slin(vC) * (1.0 - 0.2 * exp(-max(h, 0.0) / 0.1)) * (1.0 - 0.10 * near * stain * smoothstep(0.75, 0.0, abs(h - 0.6)));
    if (!gl_FrontFacing) wall *= 0.72;                                                           // por dentro, más en sombra
    c *= 1.0 - 0.3 * strip(h + 0.045, 0.006, wy) - (0.10 + 0.08 * near * stain) * band(h, -1.0, -0.1, wy);
    c = mix(c, wall, band(h, 0.0, H - 0.05, wy));
  } else if (part == 3) c *= mix(0.5, 0.9, smoothstep(0.0, 0.9 * D, vP.z)) * (1.0 - 0.3 * strip(D - vP.z - 0.05, 0.006, wz));      // por debajo: oscuro junto a la pared, y la ranura del goterón
  else if (part == 4) {                                                                         // suelo de baldosa
    vec2 g = vP.xz / 0.3, j = abs(fract(g) - 0.5); float jt = clamp(0.012 / wz, 0.0, 1.0);
    c = TILES[int(mod(floor(vC.r * 251.0), 4.0))] * (1.0 - 0.25 * jt * step(0.47, max(j.x, j.y))) * mix(0.55, 1.0, smoothstep(0.0, 0.7, vP.z)) * (vS.z > 0.0 && abs(vK.y - ${f1(SOLID)}) < 0.5 ? 0.8 : 1.0);
  } else if (part > 7) {                                                                        // lona: lisa o a franjas
    int k = int(vK.y + 0.5); float s = vP.x / 0.32, w = max(fwidth(s), 0.001);
    c = mix(CLOTH_A[k], CLOTH_B[k], mix(clamp((abs(fract(s) - 0.5) - 0.25) / w + 0.5, 0.0, 1.0), 0.5, smoothstep(0.4, 1.2, w)));
  }
  diffuseColor.rgb = c;`, '', /* glsl */`
  #if NUM_DIR_LIGHTS > 0
  if (part > 7) totalEmissiveRadiance += diffuseColor.rgb * directionalLights[0].color * max(dot(directionalLights[0].direction, -normal), 0.0) * 0.07;      // la lona deja pasar algo de sol
  #endif`);

  const rail = patch(new THREE.MeshStandardMaterial({ flatShading: true, side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, roughness: 0.5, metalness: 0,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }), 'barandillas', uBal, /* glsl */`
  float inset = (fl & ${BARE}) != 0 ? 0.0 : 0.035, a = (fl & ${NEXT_L}) != 0 ? 0.0 : inset, b = W - ((fl & ${NEXT_R}) != 0 ? 0.0 : inset);      // tres lados, algo metidos respecto al canto
  gone = solid || (part == 1 && (fl & ${NEXT_L}) != 0) || (part == 2 && (fl & ${NEXT_R}) != 0);
  q = vec3(part == 0 ? mix(a, b, position.x) : part == 1 ? a : b, position.y * (H + (part == 0 && (fl & ${PLANTS}) != 0 ? 0.34 : 0.02)), position.z * (D - inset));
  vK = vec4(aPart, iLook.x, mod(iLook.y, 8.0), iLook.w);`,
  /* glsl */`
const vec3 IRONS[${IRONS.length}] = ${list(IRONS)};
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
// fila de anillas de radio 5 cm entre barra y barra, centrada a la altura v = 0
float rings(vec2 p, float w) { return abs(p.y) > 0.07 ? 0.0 : mix(strip(length(vec2(mod(p.x, 0.125) - 0.0625, p.y)) - 0.05, 0.007, w), 0.28, smoothstep(0.03, 0.08, w)); }`,
  /* glsl */`
  int fl = int(vK.w + 0.5);
  float D = vS.y, H = vS.z, seed = vS.w, kind = vK.y, u = vK.x < 0.5 ? vP.x : vP.z, L = vK.x < 0.5 ? vS.x : D, v = vP.y, wu = max(fwidth(u), 0.001), wv = max(fwidth(v), 0.001);
  // las barras son redondas: de lado se juntan unas con otras y tapan más
  vec3 vd = normalize(vViewPosition), pn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  float vn0 = max(abs(dot(vd, pn)), 0.03), vu = dot(vd, viewMatrix[1].xyz), kx = min(sqrt(max(1.0 - vu * vu, 0.0)) / vn0, 9.0), ky = min(sqrt(vn0 * vn0 + vu * vu) / vn0, 4.0);
  float grip = strip(v - H + 0.02, 0.02 * ky, wv), bars = grip, glass = 0.0, veg = 0.0;
  bars = max(bars, max(strip(u - 0.02, 0.016 * kx, wu), strip(L - 0.02 - u, 0.016 * kx, wu)) * step(v, H));                       // pies de las esquinas
  if (kind < 1.5 || kind > 4.5) {                                                                       // barrotes, y en la forja dos filas de anillas y una macolla a media altura
    float in1 = band(v, 0.06, H, wv);
    bars = max(bars, max(comb(u, 0.125, 0.008 * kx, wu) * in1, strip(v - 0.07, 0.01 * ky, wv)));
    if (kind > 4.5) bars = max(bars, comb(u, 0.125, 0.021 * kx, wu) * (strip(v - 0.46, 0.022, wv) + strip(v - 0.74, 0.016, wv)));      // y los del Ayuntamiento, con dos nudos cada uno
    else if (kind > 0.5) {
      bars = max(bars, max(max(rings(vec2(u, v - H + 0.115), max(wu, wv)), rings(vec2(u, v - 0.14), max(wu, wv))), max(strip(v - H + 0.185, 0.007 * ky, wv), strip(v - 0.21, 0.007 * ky, wv))));
      float knot = abs(mod(u + 0.125, 0.25) - 0.125) + abs(v - 0.5 * H) * 0.6;
      bars = max(bars, clamp((0.03 - knot) / max(wu, wv) + 0.5, 0.0, 1.0) * clamp(0.05 / wu, 0.0, 1.0));
    }
  } else {
    float n = max(1.0, floor(L / 1.35 + 0.5)), post = comb(u - 0.02, max((L - 0.04) / n, 0.2), 0.018 * kx, wu) * step(v, H);
    bars = max(bars, post);
    if (kind < 2.5) glass = band(v, 0.05, H - 0.03, wv) * mix(0.2, 0.85, pow(1.0 - vn0, 4.0));              // vidrio: casi transparente de frente y espejo de lado
    else bars = max(bars, comb(v - 0.04, 0.15, 0.012 * ky, wv) * band(v, 0.1, H, wv));                    // tubos
  }
  vec3 leaf = vec3(0.0);
  if ((fl & ${PLANTS}) != 0 && vK.x < 0.5) {                                                            // macetas: matas que asoman por encima del pasamanos y cuelgan por fuera
    float i = floor(u / 0.46), r = h21(vec2(i, seed)), s = h21(vec2(i + 31.0, seed)), n = vn(vec2(u, v) * 24.0 + seed), w = max(wu, wv);
    vec2 d = vec2(u - (i + 0.5) * 0.46 - (r - 0.35) * 0.1, v - H - 0.04 - 0.05 * s); d.y *= d.y < 0.0 ? 0.55 : 1.25;
    veg = r < 0.7 ? clamp((0.13 + 0.07 * s + (n - 0.5) * 0.13 - length(d)) / max(w, 0.012) + 0.5, 0.0, 1.0) : 0.0;
    float bloom = step(0.66, vn(vec2(u, v) * 41.0 + seed * 3.0)) * step(s, 0.65) * clamp(0.02 / w, 0.0, 1.0);
    leaf = mix(mix(vec3(0.025, 0.07, 0.015), vec3(0.13, 0.24, 0.05), n), r < 0.3 ? vec3(0.62, 0.03, 0.05) : r < 0.5 ? vec3(0.70, 0.16, 0.30) : vec3(0.75, 0.30, 0.05), bloom);
  }
  float a = 1.0 - (1.0 - glass) * (1.0 - bars) * (1.0 - veg);
  if (a < 0.004) discard;
  diffuseColor = vec4((leaf * veg + (IRONS[int(vK.z + 0.5)] * bars + vec3(0.05, 0.075, 0.072) * glass * (1.0 - bars)) * (1.0 - veg)) / a, a);`,
  /* glsl */`
  roughnessFactor = mix(0.55, 0.05, glass * (1.0 - bars) * (1.0 - veg) / a);`);
  return { work, rail };
}

export interface BalconyChunk { work: THREE.BufferGeometry | null; rail: THREE.BufferGeometry | null; sphere: THREE.Sphere; /** Se ve también de lejos. */ always: boolean }

/** Reparte los balcones de una tesela (esquina x0, z0; lado `size`) en trozos. Todos leen los mismos datos: cada uno, su parte. Coordenadas relativas a (x0, z0). */
export function balconyChunks(b: Balconies, x0: number, z0: number, size: number): BalconyChunk[] {
  const n = b.at.length / AT, out: BalconyChunk[] = [];
  if (!n) return out;
  const cell = (v: number) => Math.max(0, Math.min(CELLS - 1, Math.floor((v / size) * CELLS)));
  const key = Uint32Array.from({ length: n }, (_, i) => {                                                           // por trozos, y dentro de cada uno: solo barandilla, losa y barandilla, y losa con antepecho
    const o = i * LOOK, f = b.look[o + 3];
    return (f & ALWAYS ? CELLS * CELLS : cell(b.at[i * AT + 2] - z0) * CELLS + cell(b.at[i * AT] - x0)) * 3 + (f & BARE ? 0 : b.look[o] === SOLID ? 2 : 1);
  });
  const from = new Uint32Array((CELLS * CELLS + 1) * 3 + 1);
  for (const k of key) from[k + 1]++;
  for (let k = 1; k < from.length; k++) from[k] += from[k - 1];
  const next = from.slice(), F = new Float32Array(n * 8), B = new Uint8Array(n * LOOK), box = Array.from({ length: CELLS * CELLS + 1 }, () => new THREE.Box3()), p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const o = i * AT, j = next[key[i]]++ * 8, bb = box[Math.floor(key[i] / 3)], x = b.at[o] - x0, y = b.at[o + 1], z = b.at[o + 2] - z0, nx = b.at[o + 3], nz = b.at[o + 4], w = b.at[o + 5], d = b.at[o + 6];
    F[j] = x; F[j + 1] = y; F[j + 2] = z; F[j + 3] = Math.atan2(nx, nz); F[j + 4] = w; F[j + 5] = d; F[j + 6] = b.at[o + 7];
    for (let k = 0; k < LOOK; k++) B[j + k] = b.look[i * LOOK + k];
    for (let k = 0; k < 4; k++) { const s = k & 1 ? w : 0, e = k & 2 ? d + 0.9 : 0; bb.expandByPoint(p.set(x + nz * s + nx * e, k & 1 ? y + FLOOR : y - THICK, z - nx * s + nz * e)); }
  }
  const fb = new THREE.InstancedInterleavedBuffer(F, 8), ub = new THREE.InstancedInterleavedBuffer(B, LOOK);
  const base = (quads: typeof WORK) => {
    const P = new Float32Array(quads.length * 12), K = new Float32Array(quads.length * 4), I = new Uint16Array(quads.length * 6);
    quads.forEach(([part, ...c], k) => { c.forEach((v, j) => { P.set(v, (k * 4 + j) * 3); K[k * 4 + j] = part; }); I.set([0, 1, 2, 0, 2, 3].map((v) => k * 4 + v), k * 6); });
    return { position: new THREE.BufferAttribute(P, 3), part: new THREE.BufferAttribute(K, 1), index: new THREE.BufferAttribute(I, 1) };
  };
  const work = base(WORK), rail = base(RAIL);
  const piece = (m: ReturnType<typeof base>, a: number, count: number, sphere: THREE.Sphere) => {
    if (!count) return null;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', m.position); g.setAttribute('aPart', m.part); g.setIndex(m.index);
    g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(fb, 4, a * 8)); g.setAttribute('iSize', new THREE.InterleavedBufferAttribute(fb, 4, a * 8 + 4));      // WebGL no sabe empezar por la copia n: se le dice dónde empiezan los datos
    g.setAttribute('iLook', new THREE.InterleavedBufferAttribute(ub, 4, a * LOOK)); g.setAttribute('iTint', new THREE.InterleavedBufferAttribute(ub, 4, a * LOOK + 4));
    g.instanceCount = count; g.boundingSphere = sphere;
    return g;
  };
  for (let c = 0; c <= CELLS * CELLS; c++) {
    const a = from[c * 3], w = from[c * 3 + 1], s = from[c * 3 + 2], e = from[c * 3 + 3];
    if (e === a) continue;
    const sphere = box[c].getBoundingSphere(new THREE.Sphere());
    out.push({ work: piece(work, w, e - w, sphere), rail: piece(rail, a, s - a, sphere), sphere, always: c === CELLS * CELLS });
  }
  return out;
}
