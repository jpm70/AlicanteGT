import * as THREE from 'three';
import { NOISE, ROAD_PARS, ROAD_PX } from './roads';

/** Ancho de la cara superior del bordillo (m), lo que asoma sobre la acera y lo que se hunde en la calzada. */
export const KERB_W = 0.15;
const KERB_UP = 0.012, KERB_DOWN = 0.25;                                                 // hundido de sobra: con 5 cm, en algunas cuestas se veía el cielo por debajo

/**
 * Bordillo con volumen a partir de la malla `Curb` de la tesela, que solo trae la cara vertical (4 vértices por tramo: dos abajo y dos arriba).
 * Añade la cara superior hacia la acera, a inglete en las esquinas. `aKerb` = (piezas a lo largo, metros de perfil desde el borde: < 0 cara vertical, > 0 cara superior).
 * Las posiciones salen en metros respecto a (x0, 0, z0). Devuelve null si la malla no tiene esa estructura.
 */
export async function kerbGeometry(geo: THREE.BufferGeometry, scale: THREE.Vector3, offset: THREE.Vector3, x0: number, z0: number, pause?: () => Promise<void>): Promise<THREE.BufferGeometry | null> {
  const src = geo.attributes.position, nQ = src.count >> 2;
  if (!nQ || src.count % 4) return null;
  // tramos: A→B con la calzada siempre al mismo lado; Y = arriba y abajo de cada extremo
  const T = new Float32Array(nQ * 8);
  const X = (i: number) => src.getX(i) * scale.x + offset.x - x0, Y = (i: number) => src.getY(i) * scale.y + offset.y, Z = (i: number) => src.getZ(i) * scale.z + offset.z - z0;
  for (let q = 0; q < nQ; q++) {
    if (pause && q % 1024 === 1023) await pause();
    const i = q * 4, o = q * 8;
    const flip = Math.hypot(X(i + 1) - X(i), Z(i + 1) - Z(i)) < Math.hypot(X(i + 3) - X(i), Z(i + 3) - Z(i));   // el generador da la vuelta al tramo cuando la calzada queda al otro lado
    const a = i, b = flip ? i + 3 : i + 1, ta = flip ? i + 1 : i + 3, tb = i + 2;
    const s = flip ? [b, a, tb, ta] : [a, b, ta, tb];
    T[o] = X(s[0]); T[o + 1] = Z(s[0]); T[o + 2] = X(s[1]); T[o + 3] = Z(s[1]);
    T[o + 4] = Y(s[0]); T[o + 5] = Y(s[1]); T[o + 6] = Y(s[2]); T[o + 7] = Y(s[3]);
  }
  // hacia dentro (la acera) en cada extremo; donde dos tramos se tocan, la bisectriz
  const N = new Float32Array(nQ * 4);
  for (let q = 0; q < nQ; q++) {
    const o = q * 8, dx = T[o + 2] - T[o], dz = T[o + 3] - T[o + 1], L = Math.hypot(dx, dz) || 1;
    N[q * 4] = N[q * 4 + 2] = dz / L; N[q * 4 + 1] = N[q * 4 + 3] = -dx / L;
  }
  const near = (a: number, b: number) => Math.abs(T[a] - T[b]) < 0.06 && Math.abs(T[a + 1] - T[b + 1]) < 0.06;
  const own = N.slice();
  const mitre = (p: number, q: number) => {                                                // une el final de p con el principio de q
    const ux = own[p * 4], uz = own[p * 4 + 1], vx = own[q * 4], vz = own[q * 4 + 1], k = 1 + ux * vx + uz * vz;
    if (k < 0.35) return;
    N[p * 4 + 2] = N[q * 4] = (ux + vx) / k; N[p * 4 + 3] = N[q * 4 + 1] = (uz + vz) / k;
  };
  const join = (p: number, q: number) => {
    if (near(p * 8 + 2, q * 8)) { mitre(p, q); return true; }
    if (near(q * 8 + 2, p * 8)) { mitre(q, p); return true; }
    return false;
  };
  for (let q = 1, start = 0; q <= nQ; q++) {
    if (q < nQ && join(q - 1, q)) continue;
    if (q - 1 > start + 1) join(q - 1, start);                                             // el contorno se cierra
    start = q;
  }
  if (pause) await pause();
  const pos = new Float32Array(nQ * 18), ak = new Float32Array(nQ * 12), idx = new Uint32Array(nQ * 12);
  for (let q = 0; q < nQ; q++) {
    if (pause && q % 1024 === 1023) await pause();
    const o = q * 8, p = q * 18, k = q * 12, v = q * 6, m = q * 4;
    const n = Math.max(1, Math.round(Math.hypot(T[o + 2] - T[o], T[o + 3] - T[o + 1])));   // piezas de alrededor de 1 m, siempre enteras
    const h = T[o + 6] - T[o + 4] + KERB_UP + KERB_DOWN;
    pos.set([
      T[o], T[o + 4] - KERB_DOWN, T[o + 1], T[o + 2], T[o + 5] - KERB_DOWN, T[o + 3],
      T[o], T[o + 6] + KERB_UP, T[o + 1], T[o + 2], T[o + 7] + KERB_UP, T[o + 3],
      T[o] + N[m] * KERB_W, T[o + 6] + KERB_UP, T[o + 1] + N[m + 1] * KERB_W, T[o + 2] + N[m + 2] * KERB_W, T[o + 7] + KERB_UP, T[o + 3] + N[m + 3] * KERB_W,
    ], p);
    ak.set([0, -h, n, -h, 0, 0, n, 0, 0, KERB_W, n, KERB_W], k);
    idx.set([v, v + 1, v + 3, v, v + 3, v + 2, v + 2, v + 3, v + 5, v + 2, v + 5, v + 4], k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aKerb', new THREE.BufferAttribute(ak, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Bordillo de granito: piezas de 1 m con su junta, canto redondeado y roces de rueda. */
export function makeKerbMaterial(low: { value: number }, wet: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xa9a59c, flatShading: true, roughness: 0.82, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  mat.customProgramCacheKey = () => 'bordillo';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLow = low;
    sh.uniforms.uWet = wet;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aKerb;\nvarying vec2 vKerb;\nvarying vec3 vKP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKerb = aKerb;\nvKP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vKerb;
        varying vec3 vKP;
        uniform float uLow;
        uniform float uWet;${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float kpx = max(length(dFdx(vKP)), length(dFdy(vKP)));
        {
          vec2 kp = vKP.xz + vec2(vKP.y * 3.1, -vKP.y * 2.3);
          float ds = max(abs(dFdx(vKerb.x)), abs(dFdy(vKerb.x))), js = abs(fract(vKerb.x + 0.5) - 0.5);
          float tone = nR(kp / 2.7) * 0.5 + nR(kp / 0.6) * 0.5;
          diffuseColor.rgb *= 0.80 + 0.36 * tone;
          diffuseColor.rgb *= 1.0 - 0.55 * (1.0 - smoothstep(0.005, 0.005 + ds, js)) * min(1.0, 0.012 / max(ds, 0.001));     // junta entre piezas
          if (uLow < 0.5) {
            diffuseColor.rgb *= 1.0 + 0.45 * (nR(kp * 95.0) - 0.5) * (1.0 - smoothstep(0.003, 0.014, kpx));                    // grano del granito
            float scuff = smoothstep(0.50, 0.78, nR(vec2(dot(kp, vec2(0.9, 0.7)), 3.0) * 0.9) * 0.6 + nR(kp * 2.6) * 0.4);
            diffuseColor.rgb *= 1.0 - 0.40 * scuff * smoothstep(0.05, -0.02, vKerb.y);                                          // roces negros de rueda en la cara y el canto
          }
          diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(-0.13, -0.05, vKerb.y));                                                // suciedad donde se junta con la calzada
          diffuseColor.rgb *= 1.0 - 0.30 * smoothstep(${(KERB_W - 0.02).toFixed(3)}, ${KERB_W.toFixed(3)}, vKerb.y) * (1.0 - smoothstep(0.01, 0.05, kpx));   // junta con la acera
          diffuseColor.rgb *= mix(1.0, 0.62, uWet);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.42, uWet);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {                                                                       // canto redondeado: cerca de la arista la normal gira a medio camino entre la cara y la tapa
          vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          vec3 gx = dFdx(vKP), gy = dFdy(vKP); float kx = dFdx(vKerb.y), ky = dFdy(vKerb.y);
          float round_ = (1.0 - smoothstep(0.0, 0.028, abs(vKerb.y))) * (1.0 - smoothstep(0.02, 0.08, kpx));
          vec3 outw = vKerb.y > 0.0 ? -normalize((viewMatrix * vec4(gx * kx + gy * ky + vec3(1e-6), 0.0)).xyz) : up;
          normal = normalize(normal + outw * 0.75 * round_);
        }`);
  };
  return mat;
}

/** Funciones del sombreador de la acera (usa el plano de calles `uRoadF`). */
export const WALK_PARS = /* glsl */`${ROAD_PARS}
  float wkB(ivec2 p){ return mod(floor((mod(floor(texelFetch(uRoadF, clamp(p, ivec2(0), ivec2(${ROAD_PX - 1})), 0).a * 255.0 + 0.5), 128.0) + 2.0) / 4.0), 32.0); }
  // dirección del solado: la de la calle, módulo 90° y a saltos de 2,8° (una calle recta partida en varios tramos conserva su cuadrícula). Entre cuatro píxeles gana la más votada: el corte sale limpio, sin escalones.
  float wkDir(vec2 w){ vec2 u = (w - uOB.xy) / uOB.zw * ${ROAD_PX}.0 - 0.5; ivec2 i = ivec2(floor(u)); vec2 f = fract(u);
    vec4 b = vec4(wkB(i), wkB(i + ivec2(1, 0)), wkB(i + ivec2(0, 1)), wkB(i + ivec2(1, 1)));
    if (b.x == b.y && b.x == b.z && b.x == b.w) return b.x * ${(Math.PI / 64).toFixed(7)};
    vec4 k = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
    vec4 s = vec4(dot(k, vec4(equal(b, b.xxxx))), dot(k, vec4(equal(b, b.yyyy))), dot(k, vec4(equal(b, b.zzzz))), dot(k, vec4(equal(b, b.wwww))));
    float m = max(max(s.x, s.y), max(s.z, s.w)), a = s.x == m ? b.x : s.y == m ? b.y : s.z == m ? b.z : b.w;
    return a * ${(Math.PI / 64).toFixed(7)}; }`;

/** Color de la acera; deja en `wkN` la inclinación del relieve (m/m, en el mundo) y en `wkR` lo que pule. */
export const WALK_COLOR = /* glsl */`
  vec2 wkN = vec2(0.0); float wkR = 0.0;
  {
    float px = max(length(dFdx(vOXZ)), length(dFdy(vOXZ)));                          // metros por píxel: lo más fino que eso se funde
    float dir = wkDir(vOXZ); vec2 e1 = vec2(cos(dir), sin(dir)), e2 = vec2(-e1.y, e1.x);
    vec2 r = vec2(dot(vOXZ, e1), dot(vOXZ, e2));
    // el solado cambia de un tramo a otro
    vec2 bl = (floor(r / 1.2) + 0.5) * 1.2;                                             // el cambio va por piezas enteras, sin cortar ninguna
    float vr = hR(floor((e1 * bl.x + e2 * bl.y) / 130.0) + 3.0);
    vec2 sz; float jw = 0.006, sub = 0.0, bond = 0.0; vec3 tint;
    if (vr < 0.36) { sz = vec2(0.40); sub = 0.10; tint = vec3(0.84, 0.82, 0.80); }                 // baldosa hidráulica de 40 con sus pastillas de 10
    else if (vr < 0.58) { sz = vec2(0.20); jw = 0.007; tint = vec3(0.76, 0.76, 0.78); }            // baldosín gris de 20
    else if (vr < 0.78) { sz = vec2(0.20, 0.10); jw = 0.006; bond = 0.5; tint = vec3(0.79, 0.68, 0.62); }   // adoquín a rompejuntas
    else { sz = vec2(0.60, 0.40); jw = 0.008; bond = 0.5; tint = vec3(0.80, 0.79, 0.77); }         // losa grande
    vec2 q = r / sz; q.x += bond * mod(floor(q.y), 2.0);
    vec2 id = floor(q), l = (q - id) * sz, ed = min(l, sz - l);
    float e = min(ed.x, ed.y), fine = 1.0 - smoothstep(0.12, 0.45, px / min(sz.x, sz.y));
    float joint = (1.0 - smoothstep(jw * 0.5, jw * 0.5 + px, e)) * min(1.0, 1.6 * jw / px) * fine;
    float big = nR(vOXZ / 11.0) * 0.55 + nR(vOXZ / 3.3) * 0.45, mid = nR(vOXZ / 0.9) * 0.6 + nR(vOXZ / 0.27) * 0.4;
    float one = hR(id + 7.0);
    vec3 c = diffuseColor.rgb * tint;
    c *= mix(1.0, 0.90 + 0.20 * one, fine);                                             // cada pieza con su tono
    if (bond > 0.0 && sz.y < 0.2) c *= mix(vec3(1.0), mix(vec3(1.06, 0.95, 0.90), vec3(0.93, 1.02, 1.06), hR(id + 31.0)), fine);
    c *= (0.84 + 0.26 * big) * (0.93 + 0.13 * mid);                                     // zonas más pisadas y manchas grandes
    // suciedad junto al bordillo
    vec3 rf = texture2D(uRoadF, (vOXZ - uOB.xy) / uOB.zw).rgb;
    float kd = (rf.r - rf.g) * ${(255 / 20).toFixed(3)};
    c *= 1.0 - 0.16 * step(0.02, rf.g) * (1.0 - smoothstep(0.15, 0.75, kd)) * smoothstep(0.25, 0.7, mid);
    float jd = 0.48;
    if (uLow < 0.5) {
      float nf = 1.0 - smoothstep(0.012, 0.05, px);
      // baldosas repuestas: grupos más claros, sin gastar
      c *= 1.0 + 0.13 * step(0.975, hR(floor(id / 3.0) + 53.0)) * fine;
      // manchas de líquido, con borde irregular
      vec2 sc = floor(vOXZ / 3.7), sp = (sc + 0.5) * 3.7 + (vec2(hR(sc + 61.0), hR(sc + 67.0)) - 0.5) * 2.4;
      float sr = 0.14 + 0.34 * hR(sc + 71.0), sd = length(vOXZ - sp) * (0.75 + 0.5 * nR(vOXZ * 5.0));
      c *= 1.0 - 0.20 * step(0.55, hR(sc + 73.0)) * (1.0 - smoothstep(sr * 0.75, sr, sd));
      if (nf > 0.0) {
        if (sub > 0.0) { vec2 g = abs(fract(l / sub + 0.5) - 0.5) * sub; float gd = min(g.x, g.y);         // ranuras de las pastillas
          c *= 1.0 - 0.24 * nf * (1.0 - smoothstep(0.002, 0.003 + px, gd)) * min(1.0, 0.007 / px); }
        // alguna pieza partida
        if (one > 0.985) { float t = hR(id + 17.0) * 3.14; float cd = abs(dot(l - sz * 0.5, vec2(cos(t), sin(t))) + 0.03 * (nR(l * 22.0 + id) - 0.5));
          c *= 1.0 - 0.55 * nf * (1.0 - smoothstep(0.0015, 0.0025 + px, cd)) * min(1.0, 0.006 / px); }
        // chicles pisados
        vec2 gc = floor(vOXZ / 0.55), gp = (gc + 0.5) * 0.55 + (vec2(hR(gc + 81.0), hR(gc + 83.0)) - 0.5) * 0.45;
        float gr = 0.009 + 0.012 * hR(gc + 87.0);
        c *= 1.0 - 0.50 * nf * step(0.72, hR(gc + 89.0)) * (1.0 - smoothstep(gr, gr + max(px, 0.003), length(vOXZ - gp)));
        c *= 1.0 + 0.22 * (nR(vOXZ * 110.0) - 0.5) * (1.0 - smoothstep(0.003, 0.012, px));                 // grano
        // relieve: cantos matados y piezas asentadas a distinta altura
        float rl = 1.0 - smoothstep(0.004, 0.022, px);
        vec2 sg = sign(l - sz * 0.5), bv = sg * (1.0 - smoothstep(0.0, 0.010 + px, ed)) * 0.38;
        vec2 tn = (bv + (vec2(hR(id + 91.0), hR(id + 97.0)) - 0.5) * 0.035) * rl;
        wkN = e1 * tn.x + e2 * tn.y;
      }
      // arquetas de luz y agua, a escuadra con el solado
      vec2 ac = floor(r / 13.0), ap = (ac + 0.5) * 13.0 + floor((vec2(hR(ac + 101.0), hR(ac + 103.0)) - 0.5) * 20.0) * 0.4 + 0.2 - mod((ac + 0.5) * 13.0, 0.4);
      vec2 ad = abs(r - ap); float am = max(ad.x, ad.y), ah = hR(ac + 107.0) < 0.6 ? 0.20 : 0.30;
      if (am < ah + 0.05 && hR(ac + 109.0) < 0.5) {
        vec4 ra = roadAt(e1 * ap.x + e2 * ap.y);
        if (ra.y < 0.1 || ra.x - ra.y > ah + 0.2) {
          float aa = max(px, 0.004), k = 1.0 - smoothstep(ah, ah + aa, am);
          vec2 t = (r - ap) / 0.05; float stud = step(0.5, fract((floor(t.x) + floor(t.y)) * 0.5)) * (1.0 - smoothstep(0.008, 0.03, px));
          vec3 iron = vec3(0.135, 0.130, 0.124) * (0.85 + 0.35 * stud) * (0.8 + 0.4 * mid);
          iron *= 1.0 - 0.6 * (1.0 - smoothstep(0.004, 0.004 + aa, abs(am - ah + 0.022)));
          c = mix(c, iron, k); joint *= 1.0 - k; wkN *= 1.0 - k; wkR = 0.35 * k;
        }
      }
    }
    c *= 1.0 - jd * joint * (0.7 + 0.5 * mid);
    diffuseColor.rgb = c * mix(1.0, 0.60 + 0.12 * one * fine, uWet);                     // mojada, se oscurece
  }`;
