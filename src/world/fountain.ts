import * as THREE from 'three';
import { createCrown, KEY, type TreeKind } from './trees';
import { WIND } from './wind';

/**
 * La fuente de la Aguadora (monuments.ts): su agua en movimiento y el parterre redondo que la rodea, según una foto del sitio.
 * Medidas en metros desde el centro del vaso: y = altura sobre el agua; +z, hacia donde vierte el cántaro.
 * El agua es una sola malla con un sombreador pequeño y sin luces de Three: chorros (cintas de cara a la cámara por las que corren las gotas), bruma y lo que se mueve en la superficie.
 * El fondo verde del vaso, la tierra, el seto, los postes y las mangueras usan materiales que el juego ya tiene: no alargan la carga.
 */

/** Radio por fuera del vaso, radio de la lámina de agua, altura de la tierra contra el vaso y radio al que se mete bajo el sendero. */
export const RIM = 4.75, POOL = 4.385, SOIL = 0.055, PATH = 10.4;
/** Alto del murete del vaso para los choques: el coche topa, el helicóptero pasa por encima. */
export const BOWL_WALL = 0.9;
/** Los arcos de agua: cuántos, a qué distancia del centro salen (junto al borde) y a cuál caen, que es donde está el corro de boquillas que echa la bruma. */
export const ARCS = 60, EDGE = 4.30, RING = 1.54;
const G = 9.81, TAU = Math.PI * 2;
export const rnd = (k: number) => { const v = Math.sin(k * 12.9898 + 4.1) * 43758.5453; return v - Math.floor(v); };

export type P3 = [number, number, number];
/** Un chorro: de dónde sale, a qué velocidad, cuántos segundos vuela, grosor al salir y al caer (radio, m), cuánto se ve, segundos que va entero antes de romperse en gotas, cuántas hebras de gotas lleva y si son menudas. */
export interface Jet { from: P3; vel: P3; time: number; w0: number; w1: number; seen: number; whole: number; strands: number; fine: boolean }
/** Segundos que tarda en caer hasta la altura `y1` lo que sale de `y` hacia arriba a `vy` m/s. */
export const fall = (y: number, vy: number, y1 = 0) => (vy + Math.sqrt(vy * vy + 2 * G * (y - y1))) / G;

/** Todos los chorros: los arcos que van del borde hacia el centro, el del cántaro, los hilos de las dos conchas, la boca del pez, el caño que moja al fauno, el corro de boquillas y donde cae el cántaro. */
export function jets(): Jet[] {
  const out: Jet[] = [], jet = (from: P3, vel: P3, y1: number, w0: number, w1: number, seen: number, whole: number, strands: number, fine = false) => out.push({ from, vel, time: fall(from[1], vel[1], y1), w0, w1, seen, whole, strands, fine });
  for (let i = 0; i < ARCS; i++) {
    const a = ((i + 0.2) / ARCS) * TAU, s = Math.sin(a), c = Math.cos(a), v = 2.32 * (0.975 + 0.05 * rnd(i));
    jet([s * EDGE, 0.02, c * EDGE], [-s * v, 5.84 * (0.985 + 0.03 * rnd(i + 0.5)), -c * v], 0, 0.0085, 0.13, 1, 0.50, 3);
  }
  jet([-0.085, 3.95, 0.40], [0, -6.3, 3.3], 0, 0.020, 0.16, 1, 0, 14);
  for (const side of [-1, 1]) for (const [u, to] of [[0.03, 0.03], [0.21, 0.15], [0.30, 0.26]]) jet([side * 0.76, 2.29, -side * u], [side * 0.06, 0, -side * (to - u) * 2], 0.96, 0.007, 0.020, 0.85, 0.16, 1);
  jet([0, 1.42, 0.70], [0, 0.5, 1.5], 0, 0.014, 0.045, 0.95, 0.12, 3); jet([0, 2.86, 0.41], [0, -3.6, 1.75], 2.2, 0.008, 0.012, 0.9, 0.105, 1);
  for (let i = 0; i < 44; i++) {
    const a = (i + 0.5 * rnd(i + 0.1)) / 44 * TAU, v = 0.9 * (rnd(i + 0.3) - 0.55), s = Math.sin(a), c = Math.cos(a);
    jet([s * RING, 0.09, c * RING], [s * v, 3.0 + 1.5 * rnd(i + 0.6), c * v], 0, 0.02, 0.36, 0.6, 0, 6, true);
  }
  for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; jet([-0.085, 0.02, 1.95], [Math.sin(a) * 0.5, 1.4 + 0.7 * rnd(i), Math.cos(a) * 0.5 + 0.2], 0, 0.04, 0.16, 0.7, 0, 6, true); }
  return out;
}

const VERT = /* glsl */ `
  attribute vec4 aFrom, aVel, aLook;                     // de dónde sale y qué es (0 a 0,45: chorro que va entero el doble de esos segundos; 1, bruma; 2, superficie) · velocidad y segundos · grosor al salir y al caer, sorteo (negativo: gota menuda; la parte decimal, cuántas hebras entre 16) y cuánto se ve
  uniform vec3 uKeyW;
  varying vec4 vA, vB; varying vec3 vSun, vEye;          // a lo ancho, segundos de vuelo (o a lo alto), sorteo y qué es · sitio y cuánto se ve · hacia el sol · la cámara
  varying vec4 vWide;                                    // radio de la cinta (m), cuántas hebras de gotas lleva, velocidad (m/s) y radio del chorro
  #include <fog_pars_vertex>
  void main() {
    float s = position.x, t = position.y, q = t, seen = aLook.w; vec3 p = aFrom.xyz; vec4 mvPosition; mat3 turn = mat3(modelViewMatrix);
    if (aFrom.w < 0.5) {                                 // chorro: la cinta sigue el vuelo del agua y se pone de cara a la cámara
      q = t * aVel.w; p += aVel.xyz * q; p.y -= 4.905 * q * q;
      mvPosition = modelViewMatrix * vec4(p, 1.0);
      vec3 u = aVel.xyz - vec3(0.0, 9.81 * q, 0.0); float w = aFrom.w * 1.4, r = mix(aLook.x, aLook.y, clamp((q - w) / (aVel.w - w), 0.0, 1.0)), pixel = -mvPosition.z / (projectionMatrix[1][1] * 540.0);
      vWide = vec4(r + 0.010 + pixel, fract(abs(aLook.z)) * 16.0, length(u), r);      // con sitio para que la última gota no salga cortada
      mvPosition.xyz += normalize(cross(turn * u, mvPosition.xyz)) * s * vWide.x;
    } else if (aFrom.w < 1.5) {                          // bruma: un velo de cara a la cámara
      vec3 o = vec3(s * aLook.x, (t * 2.0 - 1.0) * aLook.y, 0.0);
      mvPosition = modelViewMatrix * vec4(p, 1.0); mvPosition.xyz += o; p += o * turn;
    } else {                                             // superficie: un gajo de la corona, entre dos ángulos y dos radios
      float a = mix(aVel.x, aVel.y, t), r = s < 0.0 ? aVel.z : aVel.w;
      p = vec3(sin(a) * r, p.y, cos(a) * r); mvPosition = modelViewMatrix * vec4(p, 1.0);
    }
    vA = vec4(s, q, aLook.z, aFrom.w); vB = vec4(p, seen);
    vSun = uKeyW * mat3(modelMatrix); vEye = (cameraPosition - modelMatrix[3].xyz) * mat3(modelMatrix);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const FRAG = /* glsl */ `
  uniform float uWTime; uniform vec3 uLight, uSunCol;
  uniform vec4 uPool, uHit;                              // espuma: del radio en que es entera a aquel en que acaba; sitios donde cae el agua: cuántos (por radián) y a qué radio · cuánto están girados, lo juntas que son sus manchas (1/m) y entre qué radios se esconde la bruma tras la piedra
  varying vec4 vA, vB, vWide; varying vec3 vSun, vEye;
  #include <common>
  #include <fog_pars_fragment>
  float hs(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(hs(i), hs(i + vec2(1.0, 0.0)), f.x), mix(hs(i + vec2(0.0, 1.0)), hs(i + vec2(1.0, 1.0)), f.x), f.y); }
  /** Altura del agua del vaso: círculos que salen de donde caen las gotas, cada vez más flojos, y rizos. */
  float wave(vec2 p) {
    float r = length(p), t = uWTime;
    return 0.8 * sin(r * 13.0 - t * 7.0 + 4.0 * vn(p * 1.1 + 5.0)) * (1.0 - 0.7 * smoothstep(uPool.x + 0.15, uPool.y + 1.25, r))
      + 1.5 * vn(p * 4.0 + vec2(t * 0.9, -t * 0.6)) + 0.9 * vn(p * 9.0 - vec2(t * 1.1, t * 1.4));
  }
  void main() {
    vec3 c = uLight; float a;
    if (vA.w < 0.5) {
      float x = vA.x * vWide.x, pixel = fwidth(x), flow = vA.y - uWTime, step1 = vWide.z / 21.0, size = vA.z < 0.0 ? 0.33 : 1.0, whole = vA.w * 2.0, shade = 1.0; a = 0.0;
      for (int j = 0; j < 15; j++) {                                                               // varias hebras de gotas, 21 por segundo cada una: más deprisa parecerían ir hacia atrás a 60 imágenes por segundo
        if (float(j) + 0.5 > vWide.y) break;
        float w = flow * 21.0 + float(j) * 0.37, i = floor(w), h = hs(vec2(i, vA.z + float(j))), g = hs(vec2(vA.z + float(j), i + 0.5));      // cada gota conserva su sorteo mientras vuela
        float r = (0.0115 + 0.0110 * h * h) * size, wide = max(r, 0.75 * pixel);                      // de lejos, la gota no baja de un píxel: se transparenta
        vec2 d = vec2(x - (g - 0.5) * 2.0 * vWide.w, (w - i - 0.3 - 0.4 * fract(g * 7.3)) * step1 / 1.5) / wide; float e = dot(d, d);
        float k = (1.0 - smoothstep(0.35, 1.0, e)) * r * r / (wide * wide) * step(0.12, h);
        if (k > a) { a = k; shade = 0.72 + 0.75 * h * h + 0.35 * smoothstep(0.1, 0.6, e); }          // el canto brilla más que el centro
      }
      a = mix(a, min(0.6, 0.036 * vWide.y * size * size / (vWide.z * vWide.x)) * (1.0 - vA.x * vA.x), smoothstep(0.022, 0.06, pixel));      // más lejos aún no se distinguen: su media
      if (whole > 0.0 && vA.y < whole) {                                                            // al salir va entero, como un cordón que se retuerce; luego se rompe en gotas
        float n = vn(vec2(flow * 85.0, vA.z)), wide = max(vWide.w, 0.75 * pixel), k = (1.0 - smoothstep(0.35, 1.0, abs(x) / wide)) * vWide.w / wide, w = smoothstep(0.55, 1.0, vA.y / whole);
        a = mix(k * (0.40 + 0.55 * n), a, w); shade = mix(0.4 + 1.1 * n, shade, w);
      }
      c *= shade; a *= vB.w;
    } else if (vA.w < 1.5) {
      vec2 q = vec2(vA.x, vA.y * 2.0 - 1.0); float d = max(0.0, 1.0 - dot(q, q)), t = uWTime;
      a = d * sqrt(d) * (0.25 + 0.75 * vn(q * 1.7 + vec2(vA.z * 9.0 + t * 0.2, -t * 0.7)) * (0.6 + 0.8 * vn(q * 4.0 + vec2(vA.z * 5.0, -t * 1.3)))) * vB.w;
      a *= smoothstep(0.0, 0.24, vB.y) * smoothstep(uHit.z, uHit.w, length(vB.xz));                  // se funde con el agua y con la piedra en vez de cortarse
    } else {
      vec2 p = vB.xz; float r = length(p), e = 0.03, h = wave(p), t = uWTime, k = 0.026 / e;
      vec3 n = normalize(vec3((h - wave(p + vec2(e, 0.0))) * k, 1.0, (h - wave(p + vec2(0.0, e))) * k)), V = normalize(vEye - vB.xyz);
      float near = 1.0 - smoothstep(18.0, 60.0, length(vEye));
      float m = atan(p.x, p.y) * uPool.z - uHit.x, hit = length(vec2((m - floor(m + 0.5)) * r / uPool.z, r - uPool.w)) * uHit.y;
      float foam = (1.0 - smoothstep(uPool.x, uPool.y, r + 0.7 * vn(p * 2.3 + vec2(t * 0.3, -t * 0.4)))) * (0.35 + 0.65 * vn(p * 8.0 + vec2(-t * 0.9, t * 1.2)));
      foam = max(foam, exp(-hit * hit) * (0.45 + 0.55 * vn(p * 14.0 + t * 3.0)));
      float spec = pow(max(dot(n, normalize(vSun + V)), 0.0), 420.0) * 1.6 * near, tilt = dot(n.xz, normalize(V.xz + 1e-4));
      float sky = pow(1.0 - max(dot(n, V), 0.0), 4.0) * 0.75 * near * (1.0 - smoothstep(-0.16, 0.02, tilt));      // solo reflejan el cielo las caras de las ondas que miran al otro lado: salen las rayas claras de la foto
      a = clamp(foam * 0.85 + spec + sky, 0.0, 1.0) * vB.w;
      c = (uLight * (foam + sky) + uSunCol * spec) / max(foam + sky + spec, 1e-3);
    }
    if (a < 0.004) discard;
    gl_FragColor = vec4(c, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

/** Luz del momento sobre el agua blanca, y la del sol en los destellos (lineales): las pone WorldScene al cambiar la hora. */
export const SPRAY = { uLight: { value: new THREE.Color(1, 1, 1) }, uSunCol: { value: new THREE.Color(1, 1, 1) } };
/** De noche, los focos: cuánto más (y más cálida) devuelven la luz la piedra y el agua quieta. Es el color de sus materiales, compartido, así que encenderlos no cuesta nada. */
export const FLOOD = { stone: new THREE.Color(1, 1, 1), pool: new THREE.Color(1, 1, 1) };
/** Lo mismo en la plaza de los Luceros (luceros.ts), que se alumbra de blanco. */
export const WHITE = { uLight: { value: new THREE.Color(1, 1, 1) }, stone: new THREE.Color(1, 1, 1), pool: new THREE.Color(1, 1, 1) };
/** Enciende los focos: `k`, de 0 (de día) a 1. */
export function floodlight(k: number) {
  const s = SPRAY.uLight.value; WHITE.uLight.value.setRGB(s.r + 0.62 * k, s.g + 0.66 * k, s.b + 0.70 * k); WHITE.stone.setRGB(1 + 3.1 * k, 1 + 3.2 * k, 1 + 3.3 * k); WHITE.pool.setRGB(1 + 2.6 * k, 1 + 2.9 * k, 1 + 3.1 * k);
  FLOOD.stone.setRGB(1 + 2.6 * k, 1 + 1.9 * k, 1 + 1.0 * k); FLOOD.pool.setRGB(1 + 1.8 * k, 1 + 1.6 * k, 1 + 1.1 * k);
  const c = SPRAY.uLight.value; c.setRGB(c.r + 0.46 * k, c.g + 0.39 * k, c.b + 0.29 * k);
}
/** El poste con los dos focos que la alumbran, al otro lado del sendero (x, z respecto al centro, en ejes del mundo). */
export const POST: [number, number] = [-13.25, -2.0];

/** Lo que cambia de una fuente a otra. El sombreador es el mismo: la segunda no alarga la carga. */
export interface Basin {
  jets: Jet[];
  /** Bruma: sitio, medio ancho, medio alto y cuánto se ve. */
  mist: [number, number, number, number, number, number][];
  /** Entre qué radios se mueve la superficie, y entre cuáles se acaba la espuma. */
  pool: [number, number]; foam: [number, number];
  /** Las manchas de espuma donde cae el agua: cuántas, a qué radio, giradas cuánto (en manchas) y lo juntas que son (1/m). */
  hits: [number, number, number, number];
  /** Entre qué radios se esconde la bruma, para que no se vea cortada por la piedra. */
  stone: [number, number];
  /** Altura del centro y radio de la esfera que lo envuelve todo. */
  ball: [number, number];
  light: { value: THREE.Color };
}
/** La de la Aguadora. */
const aguadora = (): Basin => ({
  jets: jets(), pool: [0.75, POOL], foam: [1.45, 2.75], hits: [ARCS, EDGE, 0.2, 13], stone: [0.62, 1.05], ball: [1.8, 5.2], light: SPRAY.uLight,
  mist: [...Array.from({ length: 20 }, (_, i): Basin['mist'][number] => { const a = (i / 20) * TAU, r = i % 2 ? 1.85 : 1.35; return [Math.sin(a) * r, i % 2 ? 0.40 : 0.62, Math.cos(a) * r, 0.95, i % 2 ? 0.52 : 0.75, 0.46]; }),
    [-0.085, 0.3, 1.95, 0.6, 0.5, 0.55], [0, 2.3, 0.8, 0.2, 0.16, 0.3]],
});

/** El agua que se mueve: superficie, bruma y chorros, en ese orden, en una sola malla. */
export function createWater(b: Basin = aguadora()): THREE.Mesh {
  const from: number[] = [], vel: number[] = [], look: number[] = [], one = (f: number[], v: number[], l: number[]) => { from.push(...f); vel.push(...v); look.push(...l); };
  for (let i = 0; i < 10; i++) one([0, 0.006, 0, 2], [(i / 10) * TAU, ((i + 1) / 10) * TAU, ...b.pool], [0, 0, 0, 1]);
  for (const [x, y, z, w, h, seen] of b.mist) one([x, y, z, 1], [0, 0, 0, 0], [w, h, rnd(from.length), seen]);
  b.jets.forEach((j, i) => one([...j.from, j.whole / 2], [...j.vel, j.time], [j.w0, j.w1, (1 + Math.floor(rnd(i + 0.7) * 900) + j.strands / 16) * (j.fine ? -1 : 1), j.seen]));
  const geo = new THREE.InstancedBufferGeometry(), N = 24, pos: number[] = [], idx: number[] = [];
  for (let k = 0; k <= N; k++) pos.push(-1, k / N, 0, 1, k / N, 0);
  for (let k = 0; k < N; k++) idx.push(k * 2, k * 2 + 1, k * 2 + 3, k * 2, k * 2 + 3, k * 2 + 2);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
  for (const [n, a] of [['aFrom', from], ['aVel', vel], ['aLook', look]] as const) geo.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(a), 4));
  geo.instanceCount = from.length / 4; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, b.ball[0], 0), b.ball[1]);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true, vertexShader: VERT, fragmentShader: FRAG,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uWTime: WIND.uTime, uKeyW: KEY.uKeyW, uSunCol: SPRAY.uSunCol, uLight: b.light, uPool: { value: new THREE.Vector4(...b.foam, b.hits[0] / TAU, b.hits[1]) }, uHit: { value: new THREE.Vector4(b.hits[2], b.hits[3], ...b.stone) } },
  }));
  mesh.name = 'Fountain'; mesh.renderOrder = 5;
  return mesh;
}

/** Vértices sueltos con color (sin compartir: caras planas), como las hojas secas. */
export function solid(pos: number[], col: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Lámina de agua del vaso, de un radio al siguiente con el color de cada uno: la de la Aguadora, verde clara, más blanca junto a la rocalla y más oscura contra el borde. */
export function poolGeometry(R = [0.7, 1.6, 2.6, 3.8, POOL], tones = [0xe0e3ce, 0xd3d9bc, 0xc9d0ae, 0xc6cba6, 0xb8b78f], S = 48): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], C = tones.map((c) => new THREE.Color(c));
  for (let k = 0; k + 1 < R.length; k++) for (let i = 0; i < S; i++) for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
    const a = ((i + v) / S) * TAU, c = C[k + u]; pos.push(Math.sin(a) * R[k + u], 0, Math.cos(a) * R[k + u]); col.push(c.r, c.g, c.b, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));      // con alfa y sin normales, como las mallas de la ciudad: el mismo sombreador
  return g;
}

/** Anillos (radio) y rumbos en que se reparte la tierra del parterre. */
const RINGS = [RIM - 0.05, 5.2, 5.9, 6.7, 7.6, 8.6, 9.6, PATH], SPOKES = 96;
/** Sitios de la tierra (x, z respecto al centro, en ejes del mundo) donde hay que saber qué suelo hay debajo: anillo a anillo, de dentro afuera. */
export const bedSpots = (): [number, number][] => RINGS.flatMap((r) => Array.from({ length: SPOKES }, (_, i): [number, number] => [Math.sin((i / SPOKES) * TAU) * r, Math.cos((i / SPOKES) * TAU) * r]));

/** Altura de la tierra a `r` metros del centro y rumbo `a` (0: +z, creciendo hacia +x): baja o sube suave del borde del vaso al del sendero, siempre por encima del terreno. `floor`: altura del suelo en `bedSpots()` (en el último anillo, el sendero); `water`: la del agua. */
export function bedHeight(floor: ArrayLike<number>, water: number): (r: number, a: number) => number {
  const L = RINGS.length - 1, H = new Float32Array(RINGS.length * SPOKES);
  RINGS.forEach((r, j) => { for (let i = 0; i < SPOKES; i++) {
    const a = (i / SPOKES) * TAU, k = Math.max(0, (r - RIM) / (PATH - RIM)), y = water + SOIL + (floor[L * SPOKES + i] - 0.06 - water - SOIL) * k * k * (3 - 2 * k) + 0.018 * Math.sin(r * 5.1 + a * 9) * Math.sin(a * 23 - r * 2.3) * Math.sin(k * Math.PI);
    H[j * SPOKES + i] = j && j < L ? Math.max(y, floor[j * SPOKES + i] + 0.04) : y;
  } });
  return (r, a) => {
    let j = 0; while (j < L - 1 && r > RINGS[j + 1]) j++;
    const u = (((a / TAU) % 1 + 1) % 1) * SPOKES, i = Math.floor(u) % SPOKES, n = (i + 1) % SPOKES, f = u - Math.floor(u), k = Math.max(0, Math.min(1, (r - RINGS[j]) / (RINGS[j + 1] - RINGS[j]))), q = j * SPOKES;
    return (H[q + i] * (1 - f) + H[q + n] * f) * (1 - k) + (H[q + SPOKES + i] * (1 - f) + H[q + SPOKES + n] * f) * k;
  };
}

/** Tierra seca, pisada y con restos de hojas: un cuadrado de `SPREAD` metros que se repite sin costuras. */
export const SPREAD = 3.1;
export function soilTexture(): THREE.CanvasTexture {
  const S = 512, cv = document.createElement('canvas'), c = cv.getContext('2d')!; cv.width = cv.height = S;
  let n = 0; const r = () => rnd(++n), pick = (l: string[]) => l[Math.floor(r() * l.length)];
  /** Dibuja algo de radio `q` en un sitio al azar y, si se sale por un borde, también por el otro. */
  const put = (q: number, draw: (x: number, y: number) => void) => { const x = r() * S, y = r() * S; for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) if (x + dx > -q && x + dx < S + q && y + dy > -q && y + dy < S + q) draw(x + dx, y + dy); };
  const oval = (x: number, y: number, a: number, b: number, t: number) => { c.beginPath(); c.ellipse(x, y, a, b, t, 0, TAU); c.fill(); };
  c.fillStyle = '#ab9a83'; c.fillRect(0, 0, S, S);
  for (let i = 0; i < 90; i++) { const q = 18 + 50 * r(), k = pick(['104,92,76', '204,190,166', '148,130,108', '124,110,92']); put(q, (x, y) => { const g = c.createRadialGradient(x, y, 0, x, y, q); g.addColorStop(0, `rgba(${k},0.17)`); g.addColorStop(1, `rgba(${k},0)`); c.fillStyle = g; c.fillRect(x - q, y - q, q * 2, q * 2); }); }
  for (let i = 0; i < 5200; i++) { const q = 0.7 + 1.5 * r(), k = pick(['rgba(84,68,52,0.45)', 'rgba(222,206,180,0.5)', 'rgba(140,118,92,0.5)', 'rgba(60,50,40,0.35)']); put(q, (x, y) => { c.fillStyle = k; c.fillRect(x - q / 2, y - q / 2, q, q); }); }
  for (let i = 0; i < 34; i++) { const a = 1.4 + 2.4 * r() * r(), b = a * (0.6 + 0.3 * r()), t = r() * 3.2, k = pick(['#b9ab92', '#97886f', '#c8bca4']); put(8, (x, y) => { c.fillStyle = 'rgba(52,42,32,0.4)'; oval(x + 0.8, y + 1, a, b, t); c.fillStyle = k; oval(x, y, a, b, t); }); }      // alguna piedrecilla con su sombra
  for (let i = 0; i < 420; i++) { const a = 1.5 + 7 * r() * r(), t = r() * 6.3, k = pick(['rgba(88,68,48,0.6)', 'rgba(124,98,68,0.55)', 'rgba(66,52,38,0.55)', 'rgba(206,192,164,0.6)', 'rgba(186,166,132,0.6)']); put(10, (x, y) => { c.fillStyle = k; oval(x, y, a, 0.6 + a * 0.12, t); }); }      // briznas, ramitas y trozos de hoja seca
  for (let i = 0; i < 24; i++) {                                                                          // corros de hojarasca desmenuzada
    const x0 = r() * S, y0 = r() * S, k = pick(['92,72,52', '120,94,64', '74,60,44']);
    for (let j = 0; j < 16; j++) { const d = 34 * r(), t = r() * TAU, x = (x0 + Math.cos(t) * d + S) % S, y = (y0 + Math.sin(t) * d + S) % S; c.fillStyle = `rgba(${k},${(0.35 + 0.4 * r()).toFixed(2)})`; oval(x, y, 1.5 + 3 * r(), 0.8 + 1.4 * r(), r() * 6.3); }
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 8;
  return tex;
}

/** La tierra, en anillos, en coordenadas del mundo respecto al centro (x, z). */
export function bedGeometry(h: (r: number, a: number) => number): THREE.BufferGeometry {
  const S = SPOKES, R = RINGS, pos = new Float32Array(S * R.length * 3), uv = new Float32Array(S * R.length * 2), idx: number[] = [];
  R.forEach((r, k) => { for (let i = 0; i < S; i++) {
    const a = (i / S) * TAU, v = k * S + i, j = k * S + ((i + 1) % S); pos.set([Math.sin(a) * r, h(r, a), Math.cos(a) * r], v * 3); uv.set([(Math.sin(a) * r) / SPREAD, (Math.cos(a) * r) / SPREAD], v * 2);
    if (k + 1 < R.length) idx.push(v, v + S, j + S, v, j + S, j);
  } });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Postes de madera con su cuerda en el borde del sendero, las tres mangueras moradas del riego, los brotes secos y el poste de los focos, con el pie a la altura `foot`. Coordenadas del mundo respecto al centro (x, z). */
export function bedProps(h: (r: number, a: number) => number, foot: number): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], A = new THREE.Vector3(), B = new THREE.Vector3(), U = new THREE.Vector3(), V = new THREE.Vector3(), D = new THREE.Vector3();
  const tri = (c: THREE.Color, k: number, ...p: THREE.Vector3[]) => { for (const q of p) { pos.push(q.x, q.y, q.z); col.push(c.r * k, c.g * k, c.b * k); } };
  /** Tramo de tubo de `n` caras entre dos puntos, con los cantos casi verticales a la misma altura en los dos extremos para que empalme con el siguiente. */
  const tube = (a: THREE.Vector3, b: THREE.Vector3, r: number, n: number, c: THREE.Color) => {
    D.subVectors(b, a).normalize(); V.set(0, 1, 0); U.crossVectors(V, D).normalize(); V.crossVectors(D, U);
    const at = (o: THREE.Vector3, i: number) => { const t = ((i + 0.25) / n) * TAU; return o.clone().addScaledVector(U, Math.cos(t) * r).addScaledVector(V, Math.sin(t) * r); };
    for (let i = 0; i < n; i++) tri(c, 0.8 + 0.2 * Math.sin(((i + 0.75) / n) * TAU), at(a, i), at(b, i + 1), at(b, i), at(a, i), at(a, i + 1), at(b, i + 1));
  };
  const on = (o: THREE.Vector3, r: number, a: number, up: number) => o.set(Math.sin(a) * r, h(r, a) + up, Math.cos(a) * r);

  const N = 37, R = 9.93, wood = new THREE.Color(0xb39468), rope = new THREE.Color(0xd2cdbd), tops: THREE.Vector3[] = [];
  for (let i = 0; i < N; i++) {
    const a = ((i + 0.52 + 0.1 * (rnd(i) - 0.5)) / N) * TAU, w = 0.034, tall = 0.50 + 0.05 * rnd(i + 0.3), yaw = a + (rnd(i + 0.6) - 0.5) * 0.5, lx = (rnd(i + 0.1) - 0.5) * 0.10, lz = (rnd(i + 0.2) - 0.5) * 0.10, k = 0.75 + 0.4 * rnd(i + 0.4);
    const foot = on(new THREE.Vector3(), R, a, -0.12), corner = (j: number, y: number) => new THREE.Vector3(foot.x + Math.cos(yaw + j * Math.PI / 2) * w * 1.414 + lx * y, foot.y + y, foot.z + Math.sin(yaw + j * Math.PI / 2) * w * 1.414 + lz * y), H = tall + 0.12;
    for (let j = 0; j < 4; j++) tri(wood, k * (0.85 + 0.15 * (j % 2)), corner(j, 0), corner(j, H), corner(j + 1, H), corner(j, 0), corner(j + 1, H), corner(j + 1, 0));
    tri(wood, k * 1.2, corner(0, H), corner(3, H), corner(2, H), corner(0, H), corner(2, H), corner(1, H));
    tops.push(new THREE.Vector3(foot.x + lx * (H - 0.11), foot.y + H - 0.11, foot.z + lz * (H - 0.11)));
  }
  for (let i = 0; i < N; i++) for (let s = 0; s < 5; s++) {                                              // la cuerda cuelga un poco entre poste y poste
    const p = tops[i], q = tops[(i + 1) % N], sag = 0.03 + 0.05 * rnd(i + 0.9), at = (o: THREE.Vector3, t: number) => { o.lerpVectors(p, q, t); o.y -= sag * 4 * t * (1 - t); return o; };
    tube(at(A, s / 5), at(B, (s + 1) / 5), 0.0065, 3, rope);
  }
  const hose = new THREE.Color(0xc6bade);
  for (const [r0, f] of [[5.40, 1], [6.10, 2], [6.75, 3]]) for (let i = 0; i < 80; i++) {
    const put = (o: THREE.Vector3, k: number) => { const a = (k / 80) * TAU; return on(o, r0 + 0.14 * Math.sin(a * 3 + f * 2) + 0.07 * Math.sin(a * 8 + f), a, 0.011 + 0.008 * Math.sin(a * 13 + f)); };
    tube(put(A, i), put(B, i + 1), 0.0095, 3, hose);
  }
  const dry = [0x6b4a30, 0x8a6646, 0x54402e].map((c) => new THREE.Color(c));
  for (let i = 0; i < 70; i++) {                                                                         // brotes secos: un tallo y una o dos hojas de pie
    const a = rnd(i + 31) * TAU, r = 5.0 + 3.4 * rnd(i + 32), H = 0.07 + 0.11 * rnd(i + 33), c = dry[i % 3], y = rnd(i + 34) * TAU, base = on(new THREE.Vector3(), r, a, -0.01), side = new THREE.Vector3(Math.cos(y), 0, Math.sin(y)), lean = new THREE.Vector3((rnd(i + 35) - 0.5) * 0.7, 1, (rnd(i + 36) - 0.5) * 0.7);
    const tip = base.clone().addScaledVector(lean, H), w = side.clone().multiplyScalar(0.004); tri(c, 0.7, base.clone().sub(w), base.clone().add(w), tip);
    for (let j = 0; j < 1 + (i % 2); j++) { const o = base.clone().addScaledVector(lean, H * (0.5 + 0.35 * j)), e = side.clone().multiplyScalar(j ? -0.05 : 0.05).setY(0.045), m = o.clone().addScaledVector(e, 0.5), n = new THREE.Vector3(-side.z, 0.3, side.x).multiplyScalar(0.016); tri(c, 1, o, m.clone().sub(n), o.clone().add(e)); tri(c, 0.85, o, o.clone().add(e), m.clone().add(n)); }
  }
  const steel = new THREE.Color(0x8d9298), dark = new THREE.Color(0x3a3d42), glass = new THREE.Color(0xd9dcd8), aim = Math.atan2(-POST[0], -POST[1]), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
  /** Caja girada hacia la fuente: centro (a la derecha, arriba, adelante del pie), medios lados, inclinación hacia abajo y color de la cara de delante. */
  const box = (cx: number, cy: number, cz: number, w: number, t: number, d: number, tip: number, c: THREE.Color, face = c) => {
    const s = Math.sin(aim), k = Math.cos(aim); X.set(k, 0, -s); Y.set(s * Math.sin(tip), Math.cos(tip), k * Math.sin(tip)); Z.set(s * Math.cos(tip), -Math.sin(tip), k * Math.cos(tip));
    const at = (i: number, j: number, l: number) => new THREE.Vector3(POST[0] + k * cx + s * cz, foot + cy, POST[1] - s * cx + k * cz).addScaledVector(X, i * w).addScaledVector(Y, j * t).addScaledVector(Z, l * d);
    for (const [q, tone, e] of [[[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], face, 1], [[[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], c, 0.8], [[[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], c, 0.9], [[[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], c, 0.9], [[[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], c, 1.1], [[[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], c, 0.7]] as [number[][], THREE.Color, number][]) {
      const [a, b, m, n] = q.map(([i, j, l]) => at(i, j, l)); tri(tone, e, a, b, m, a, m, n);
    }
  };
  box(0, 1.10, 0, 0.055, 1.50, 0.055, 0, steel); box(0, 2.62, 0, 0.64, 0.030, 0.030, 0, dark);
  for (const s of [-1, 1]) box(s * 0.52, 2.82, 0.08, 0.24, 0.16, 0.07, 0.10, dark, glass);
  return solid(pos, col);
}

/** Mata del seto (pitósporo enano), al doble de su tamaño: así lleva la hoja menuda y la penumbra de una copa. */
export const HEDGE: TreeKind = {
  masses: [[0, 0.25, 0, 1.0, 0.62, 0.95], [0.75, 0.1, 0.35, 0.72, 0.52, 0.7], [-0.7, 0.15, -0.4, 0.75, 0.56, 0.7], [-0.15, 0.2, 0.75, 0.62, 0.5, 0.55]],
  cells: [8, 9, 3, 9], clumps: 38, size: 1.5, core: 0.66, under: 0.25, limbs: 0, bark: 0, trunk: { h: 0, r0: 0, r1: 0, bend: 0, rough: 0, color: 0xffffff }, crownY: 0, tint: [1, 1, 1], seed: 64,
};
/** Las hojas estrechas del olivo hacen de pitósporo con otro verde. Cada ramillete lleva el suyo, del pie en sombra a la punta clara (algo más si asoma), y lo hondo de la mata queda casi negro, como en la foto: sin esos huecos era una masa lisa. */
function dress(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const uv = g.attributes.uv, pos = g.attributes.position, occ = g.attributes.aOcc, col = g.attributes.color as THREE.BufferAttribute, step = THREE.MathUtils.smoothstep;
  for (let i = 0, card = 0, lo = 0, hi = 1; i < col.count; i++) {
    const cell = Math.floor(uv.getX(i) * 4) + 4 * Math.floor(uv.getY(i) * 4), up = step(pos.getY(i), 0, 0.8), leaf = cell <= 9;
    if (leaf && card % 4 === 0) { const o = [0, 1, 2, 3].map((j) => occ.getX(i + j)); lo = Math.min(...o); hi = Math.max(...o); }       // las cuatro esquinas de un ramillete: la que más luz recibe es la que asoma
    const tip = leaf ? 0.75 * Math.round(uv.getY(i) * 4 % 1) + 0.25 * (occ.getX(i) - lo) / Math.max(hi - lo, 1e-3) : 0, k = leaf ? (0.62 + 0.75 * rnd(Math.floor(card++ / 4) + 0.37)) * (0.16 + 1.5 * step(occ.getX(i), 0.25, 0.8) ** 1.3) * (0.12 + 1.68 * tip ** 1.3) : 0.15;
    const [r, v, b] = !leaf ? [1, 1, 1] : cell > 7 ? [1.62, 1.98, 0.85] : [1.6, 1.4, 1.1];
    col.setXYZ(i, col.getX(i) * r * k * (0.60 + 0.44 * up + 0.10 * tip), col.getY(i) * v * k * (0.86 + 0.24 * up), col.getZ(i) * b * k * (1.45 - 0.35 * up));      // abajo tira a azulado; arriba, a amarillo
  }
  return g;
}
let hedge: { near: THREE.BufferGeometry; far: THREE.BufferGeometry } | null = null;
export const hedgeGeometry = () => (hedge ??= { near: dress(createCrown(HEDGE)), far: dress(createCrown(HEDGE, true)) });

/** Dónde va cada mata, en tres filas junto al sendero: distancia al centro, rumbo, giro y tamaño (seguidos). Alguna falta, como en la foto. */
export function hedgeSpots(): number[] {
  const out: number[] = [];
  for (const [r, n, o] of [[7.95, 48, 0.25], [8.65, 53, 0], [9.32, 57, 0.5]]) for (let i = 0; i < n; i++) {
    const k = i + n * 7;
    if (rnd(k + 0.11) < (r < 8 ? 0.26 : 0.12)) continue;
    out.push(r + 0.30 * (rnd(k + 0.21) - 0.5), ((i + o + 0.4 * (rnd(k + 0.31) - 0.5)) / n) * TAU, rnd(k + 0.41) * TAU, 0.33 + 0.13 * rnd(k + 0.51));
  }
  return out;
}
