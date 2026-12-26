import * as THREE from 'three';
import { fall, rnd, solid, WHITE, type Basin, type Jet, type P3 } from './fountain';
import { terrainAt, type Mound } from './geo';
import { headingOf, MONUMENTS } from './monuments';

/**
 * La plaza de los Luceros: todo lo que rodea a la Fuente de Levante (monuments.ts), medido sobre una foto aérea y varias del sitio.
 * Está en alto: se sube por dos escaleras, y el césped cae desde el paseo de albero hasta la calzada.
 * Medidas en metros y en los ejes de la plaza: +z, hacia la avenida de Federico Soto; +x, a la derecha de quien mira la fuente desde allí. Las alturas son absolutas.
 * No estrena ningún material: la piedra de stone.ts, lisos con textura o con color por vértice, y el agua de la fuente de la Aguadora.
 */
const M = MONUMENTS.find((m) => m.plaza)!, TURN = headingOf(M), CO = Math.cos(TURN), SI = Math.sin(TURN), TAU = Math.PI * 2, DEG = Math.PI / 180;
type P2 = [number, number];
type Height = (x: number, z: number) => number;
/** De los ejes de la plaza a los del mundo, y al revés. */
export const toWorld = (x: number, z: number): P2 => [M.x + CO * x + SI * z, M.z - SI * x + CO * z];
export const toPlaza = (x: number, z: number): P2 => [CO * (x - M.x) - SI * (z - M.z), SI * (x - M.x) + CO * (z - M.z)];
/** Un punto girado `k` cuartos de vuelta: de Federico Soto a Alfonso el Sabio, a Marvá y a la Estación. */
const quarter = (k: number, x: number, z: number): P2 => [[x, z], [z, -x], [-x, -z], [-z, x]][k & 3] as P2;
const { lerp: mix, clamp } = THREE.MathUtils, smooth = (t: number) => t * t * (3 - 2 * t);

/** Radios: el vaso por fuera, su lámina de agua, el paseo por dentro y por fuera, y la acera del borde, hasta el bordillo de la calzada. */
export const BASIN = 10.3, POOL = 9.56, INNER = 14.2, WALK = 18.4, OUTER = 29.45, KERB = 30.36;
/** En las diagonales el paseo se ensancha en cuatro lóbulos: a qué distancia tienen el centro y su radio. */
const LOBE = 15, LOBE_R = 8.9;
/** Las escaleras: medio ancho, grueso de la zanca, dónde acaba el rellano de arriba, huella, cuántas, y dónde acaban. */
const HALF = 3.25, STRING = 0.25, TOP = 19.55, TREAD = 0.9, TREADS = 9, FOOT = TOP + TREAD * TREADS;

/** Distancia al contorno del paseo, negativa dentro: el círculo y los lóbulos, con el encuentro redondeado. */
export function contour(x: number, z: number): number {
  const a = Math.hypot(x, z) - WALK, b = Math.hypot(Math.abs(x) - LOBE * Math.SQRT1_2, Math.abs(z) - LOBE * Math.SQRT1_2) - LOBE_R, k = 0.9, h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}
/** A qué distancia del centro pasa ese contorno en un rumbo (0: +z, creciendo hacia +x). */
export function rim(a: number): number {
  let lo = WALK - 0.3, hi = LOBE + LOBE_R + 0.3; const s = Math.sin(a), c = Math.cos(a);
  for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (contour(s * m, c * m) < 0) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

/** Alturas de la plaza: el agua, el paseo, el césped, las escaleras, el terreno de debajo y lo que se pisa en cada sitio. */
export interface Levels { water: number; walk: Height; lawn: Height; stair: Height; ground: Height; top: Height; mound: Mound }
export function plazaLevels(): Levels {
  let y0 = 0, gx = 0, gz = 0, q = 0, n = 0;                                                       // el plano que mejor sigue al terreno: el paseo va en cuesta, como la calle
  for (const r of [12, 20, 28]) for (let i = 0; i < 24; i++) { const x = Math.sin((i / 24) * TAU) * r, z = Math.cos((i / 24) * TAU) * r, y = terrainAt(...toWorld(x, z)); y0 += y; gx += y * x; gz += y * z; q += x * x; n++; }
  y0 /= n; gx /= q; gz /= q;
  const ground: Height = (x, z) => terrainAt(...toWorld(x, z)), walk: Height = (x, z) => y0 + 1.05 + gx * x + gz * z, water = y0 + 1.05 + 1.15;
  const lawn: Height = (x, z) => {
    const r = Math.hypot(x, z);
    if (r < INNER) { const t = clamp((r - BASIN) / (INNER - 0.25 - BASIN), 0, 1); return mix(water - 0.40 + 0.5 * (gx * x + gz * z), walk(x, z) + 0.27, 0.5 * t + 0.5 * smooth(t)); }
    const d = Math.max(0, contour(x, z)), s = d / (d + Math.max(0, OUTER - r) + 1e-6);
    return mix(walk(x, z) + 0.06, ground(x, z) + 0.17, 0.35 * s + 0.65 * smooth(s));
  };
  const stair: Height = (x, z) => {                                                              // rampa por el medio de los peldaños
    const s = z < 0 ? -1 : 1, t = clamp((Math.abs(z) - TOP) / TREAD + 0.5, 0, TREADS + 1) / (TREADS + 1);
    return t < 1 ? mix(walk(x, s * Math.min(TOP, Math.abs(z))), ground(x, s * FOOT) + 0.16, t) : ground(x, z) + 0.16;
  };
  const top: Height = (x, z) => {
    const r = Math.hypot(x, z);
    if (r < BASIN) return water + 0.12;
    if (r >= INNER) { if (Math.abs(x) < HALF + STRING && Math.abs(z) > WALK) return stair(x, z); if (contour(x, z) < 0) return walk(x, z); if (r > OUTER) return ground(x, z) + 0.15; }
    return lawn(x, z);
  };
  // en el borde baja al terreno, que es por donde van los coches: así no saltan al rozar el bordillo
  return { water, walk, lawn, stair, ground, top, mound: { x: M.x, z: M.z, r: KERB, at: (x, z) => { const [u, v] = toPlaza(x, z), k = clamp((KERB - Math.hypot(u, v)) / 1.05, 0, 1); return k < 1 ? mix(ground(u, v), top(u, v), k) : top(u, v); } } };
}

/** Colores exactos de la piedra: por ellos sabe stone.ts qué acabado lleva cada pieza. */
const PALE = [0xe9dcc1, 0xe7d9bd, 0xeee3cb], JOINT = 0xa89777, ROLL = 0xd8c6a1, BED = 0xc9b58e, TEAL = 0xa1b6b5, STEP = 0xe0d7c6, SLAB = 0xdbd2c0, GREY = 0xb2b3ae, PANE = 0x2a3a44;
/** Lo que baja una pieza respecto a la de al lado, de otro color: stone.ts junta los vértices que caen en el mismo punto y los colores se mezclarían. */
const SEAM = 0.004;

/** Caras de piedra, cada una de un color, vistas desde fuera en el sentido contrario al de las agujas del reloj. */
class Masonry {
  private pos: number[] = []; private col: number[] = [];
  face(c: number, ...p: P3[]) { for (let i = 1; i + 1 < p.length; i++) for (const q of [p[0], p[i], p[i + 1]]) { this.pos.push(...q); this.col.push(c >> 16, (c >> 8) & 255, c & 255, 255); } }
  /** Bordillo o murete a lo largo de una línea, que recorre la plaza en el sentido de `rim`: crece hacia fuera desde ella. Con `gap`, por piezas de tonos distintos y con su junta. */
  kerb(line: P2[], wide: number, lo: Height, hi: Height, tones: number[], gap = 0, closed = false) {
    const n = line.length, dir = (a: P2, b: P2): P2 => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
    const out = line.map((p, i): P2 => {                                                          // en las esquinas, a inglete
      const a = closed ? line[(i + n - 1) % n] : line[Math.max(0, i - 1)], c = closed ? line[(i + 1) % n] : line[Math.min(n - 1, i + 1)], u = dir(a === p ? p : a, a === p ? c : p), v = dir(c === p ? a : p, c === p ? p : c), k = Math.max(0.45, 1 + u[0] * v[0] + u[1] * v[1]);
      return [-(u[1] + v[1]) / k * wide, (u[0] + v[0]) / k * wide];
    });
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const j = (i + 1) % n, cut = gap ? 1 - gap / Math.hypot(line[j][0] - line[i][0], line[j][1] - line[i][1]) : 1, at = (t: number, o: number): P2 => [mix(line[i][0] + out[i][0] * o, line[j][0] + out[j][0] * o, t), mix(line[i][1] + out[i][1] * o, line[j][1] + out[j][1] * o, t)];
      for (const [t0, t1, c] of (gap ? [[0, cut, tones[i % tones.length]], [cut, 1, JOINT]] : [[0, 1, tones[i % tones.length]]])) {
        const a = at(t0, 0), b = at(t1, 0), A = at(t0, 1), B = at(t1, 1), V = (p: P2, h: Height): P3 => [p[0], h(...p) - (c === JOINT ? SEAM : 0), p[1]];
        this.face(c, V(b, lo), V(a, lo), V(a, hi), V(b, hi)); this.face(c, V(A, hi), V(B, hi), V(b, hi), V(a, hi)); this.face(c, V(A, lo), V(B, lo), V(B, hi), V(A, hi));
      }
    }
  }
  /** Bloque de base rectangular girado hacia el rumbo `a`; `hi`, la altura de sus cuatro esquinas: las dos de delante y las dos de detrás. */
  block(x: number, z: number, a: number, w: number, d: number, lo: number, hi: [number, number], c: number, cap = c) {
    const s = Math.sin(a), k = Math.cos(a), P = [[-w, d], [w, d], [w, -d], [-w, -d]].map(([u, v]): P2 => [x + (k * u + s * v) / 2, z + (-s * u + k * v) / 2]), H = [hi[0], hi[0], hi[1], hi[1]], up = P.map((p, i): P3 => [p[0], H[i], p[1]]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.face(c, [P[i][0], lo, P[i][1]], [P[j][0], lo, P[j][1]], up[j], up[i]); }
    this.face(cap, ...up);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = this.pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.col), 4, true)); g.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: n }, (_, i) => i), 1));
    return g;
  }
}

const ring = (r: number, n: number): P2[] => Array.from({ length: n }, (_, i) => [Math.sin((i / n) * TAU) * r, Math.cos((i / n) * TAU) * r]);
/** El borde del paseo entre las dos escaleras, por el lado de Alfonso el Sabio, a trozos de `step` metros. */
function edge(step: number): P2[] {
  const a0 = Math.asin((HALF + STRING) / WALK), N = 720, all = Array.from({ length: N + 1 }, (_, i): P2 => { const a = a0 + ((Math.PI - 2 * a0) * i) / N, r = rim(a); return [Math.sin(a) * r, Math.cos(a) * r]; });
  const cum = [0]; for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + Math.hypot(all[i][0] - all[i - 1][0], all[i][1] - all[i - 1][1]));
  const n = Math.round(cum[N] / step), out: P2[] = [];
  for (let k = 0, i = 0; k <= n; k++) { const s = (k / n) * cum[N]; while (i < N - 1 && cum[i + 1] < s) i++; const t = (s - cum[i]) / (cum[i + 1] - cum[i]); out.push([mix(all[i][0], all[i + 1][0], t), mix(all[i][1], all[i + 1][1], t)]); }
  return out;
}

/** Los parterres de los lóbulos: media luna con dos puntas, de frente a la fuente. Contorno de cada uno, en el sentido de `rim`. */
const BEDS = [45, 135, 225, 315].map((g): P2[] => {
  const a = g * DEG, back = 18.6, R = 4.1, x = Math.sin(a) * back, z = Math.cos(a) * back, half = 12.75 * DEG;
  return [...Array.from({ length: 17 }, (_, i): P2 => { const b = a + (i / 16 - 0.5) * Math.PI; return [x + Math.sin(b) * R, z + Math.cos(b) * R]; }), ...Array.from({ length: 9 }, (_, i): P2 => { const b = a + half * (1 - i / 4); return [Math.sin(b) * (back - 0.05), Math.cos(b) * (back - 0.05)]; })];
});
/** Los ocho bancos de fundición, de espaldas a los parterres. */
export const BENCHES: P2[] = [[-14.21, -11.29], [-11.22, -14.23], [-15.10, 9.75], [-12.08, 13.43], [11.41, -14.04], [14.4, -11.06], [10.87, 14.16], [14.75, 10.55]];
/** La bajada al aparcamiento, junto al paseo: contorno del foso, y la caseta de cristal del ascensor (x y z, de un lado al otro). */
const PIT: P2[] = [[-26.4, -5.1], [-27.5, 0.1], [-18.0, 0.7], [-17.5, -4.5]], LIFT = [-21.0, -17.75, -3.6, -0.8] as const, LIFT_H = 2.7;

/** Vaso, bordillos, escaleras, atriles, losas de los bancos y muretes: a la piedra. */
export function plazaStone(L: Levels): THREE.BufferGeometry {
  const s = new Masonry(), up = (h: Height, d: number): Height => (x, z) => h(x, z) + d;
  // el vaso: zócalo, garganta, bocel y el borde ancho, hasta dentro del agua
  const prof: [number, number, number][] = [[10.36, -0.75, BED], [10.36, -0.27, BED], [10.29, -0.23, BED], [10.20, -0.17, BED], [10.17, -0.09, ROLL], [10.21, -0.03, ROLL], [10.30, 0.0, ROLL], [10.335, 0.045, ROLL], [10.31, 0.09, ROLL], [10.24, 0.12, PALE[0]], [9.66, 0.12, PALE[0]], [9.58, 0.09, PALE[1]], [9.56, 0.02, PALE[1]], [9.56, -0.2, PALE[1]]], V = 120;
  for (let j = 0; j + 1 < prof.length; j++) for (let i = 0; i < V; i++) {
    const at = (k: number, q: number): P3 => { const a = ((i + k) / V) * TAU; return [Math.sin(a) * prof[q][0], L.water + prof[q][1], Math.cos(a) * prof[q][0]]; };
    s.face(prof[j][2], at(0, j), at(1, j), at(1, j + 1), at(0, j + 1));
  }
  s.kerb(ring(INNER - 0.25, 176), 0.25, up(L.walk, -0.06), up(L.walk, 0.30), PALE, 0.012, true);              // el del césped de la fuente, de piezas de medio metro
  const side = edge(0.62);
  for (const k of [0, 2]) s.kerb(side.map((p) => quarter(k, ...p)), 0.15, up(L.walk, -0.06), up(L.walk, 0.11), PALE, 0.012);
  for (const b of BEDS) s.kerb(b, 0.12, up(L.walk, -0.06), up(L.walk, 0.09), PALE, 0, true);
  s.kerb(ring(OUTER, 180), KERB - OUTER, up(L.ground, -0.05), up(L.ground, 0.15), [STEP, PALE[1], STEP, PALE[0]], 0.012, true);

  for (const k of [0, 2]) {
    const V3 = (x: number, z: number, y: number): P3 => { const [u, v] = quarter(k, x, z); return [u, y, v]; }, on = (h: Height, x: number, z: number) => h(...quarter(k, x, z));
    /** Altura tras bajar `i` peldaños. */
    const H = (x: number, i: number) => mix(on(L.walk, x, TOP), on(L.ground, x, FOOT) + 0.16, i / (TREADS + 1));
    for (let c = 0; c < 4; c++) {
      const a = -HALF + (c * HALF) / 2, b = a + HALF / 2, za = Math.sqrt((WALK - 0.04) ** 2 - a * a), zb = Math.sqrt((WALK - 0.04) ** 2 - b * b), oa = Math.sqrt((OUTER + 0.02) ** 2 - a * a), ob = Math.sqrt((OUTER + 0.02) ** 2 - b * b);
      s.face(SLAB, V3(a, TOP, H(a, 0) + 0.005), V3(b, TOP, H(b, 0) + 0.005), V3(b, zb, on(L.walk, b, zb) + 0.005), V3(a, za, on(L.walk, a, za) + 0.005));
      for (let i = 0; i <= TREADS; i++) {
        const z = TOP + TREAD * i, y0 = [H(a, i), H(b, i)], y1 = [H(a, i + 1), H(b, i + 1)];
        s.face(STEP, V3(a, z, y1[0]), V3(b, z, y1[1]), V3(b, z, y0[1]), V3(a, z, y0[0]));
        if (i < TREADS) for (const [z0, z1, tone] of [[z, z + 0.5, TEAL], [z + 0.5, z + TREAD, STEP]]) { const d = tone === TEAL ? SEAM : 0; s.face(tone, V3(a, z1, y1[0] - d), V3(b, z1, y1[1] - d), V3(b, z0, y1[1] - d), V3(a, z0, y1[0] - d)); }
      }
      const m = (FOOT + (oa + ob) / 2) / 2; for (const [z0, z1, z2, z3] of [[FOOT, FOOT, m, m], [m, m, oa, ob]]) s.face(SLAB, V3(a, z2, on(L.ground, a, z2) + 0.16), V3(b, z3, on(L.ground, b, z3) + 0.16), V3(b, z1, on(L.ground, b, z1) + 0.16), V3(a, z0, on(L.ground, a, z0) + 0.16));
    }
    // zancas: siguen a los peldaños o al césped, lo que quede más alto
    const line = [18.30, TOP, ...Array.from({ length: 5 }, (_, i) => TOP + 1.8 * (i + 1)), OUTER - 0.01], hi = (x: number, z: number) => Math.max(H(x, clamp((z - TOP) / TREAD, 0, TREADS + 1)), on(L.lawn, x + Math.sign(x) * (STRING + 0.05), z)) + 0.07, back = (h: (x: number, z: number) => number): Height => (x, z) => { const [u, v] = quarter(k, x, z); return h(u, v); };
    for (const x of [HALF, -HALF]) s.kerb((x > 0 ? [...line].reverse() : line).map((z) => quarter(k, x, z)), STRING, back((u, v) => on(L.ground, u, v) - 0.05), back((u, v) => hi(Math.sign(u) * HALF, v)), [PALE[0]]);
  }

  for (let k = 0; k < 4; k++) { const [x, z] = quarter(k, -0.46, 13.25), [fx, fz] = quarter(k, -0.46, 13.75), y = L.lawn(fx, fz); s.block(x, z, k * 90 * DEG, 1.5, 1.0, y - 0.2, [y + 0.52, y + 0.98], PALE[0], PALE[2]); }      // los atriles, con la tapa inclinada
  for (const [x, z] of BENCHES) { const a = Math.atan2(-x, -z), y = L.walk(x, z); s.block(x, z, a, 2.1, 1.0, y - 0.05, [y + 0.025, y + 0.025], PALE[1]); }
  s.kerb(PIT, 0.28, up(L.lawn, -0.4), up(L.lawn, 0.42), [GREY], 0, true);
  { const [x0, x1, z0, z1] = LIFT, y = L.walk(-17.5, -2) - 0.05, t = y + LIFT_H, c: P2[] = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]; c.forEach((p, i) => { const q = c[(i + 1) % 4]; s.face(PANE, [p[0], y, p[1]], [q[0], y, q[1]], [q[0], t, q[1]], [p[0], t, p[1]]); }); }
  { const x = 20.71, z = 0.95, y = [L.lawn(x - 1.3, z), L.lawn(x + 1.3, z)]; s.block(x, z, 90 * DEG, 2.8, 2.72, y[1] - 0.2, [y[1] + 0.07, y[0] + 0.07], PALE[1]); s.block(x, z, 90 * DEG, 2.4, 2.32, y[1] - 0.2, [y[1] + 0.085, y[0] + 0.085], GREY); }      // trampilla de las bombas
  return s.build();
}

/** Metros que ocupa el cuadrado de césped o de albero que se repite. */
export const TILED = 6;
/** Una lámina a partir de filas de puntos, con la textura tendida en horizontal. */
function sheet(rows: P2[][], h: Height, closed: boolean, pos: number[], uv: number[], idx: number[]) {
  const n = rows[0].length, base = pos.length / 3;
  for (const row of rows) for (const [x, z] of row) { pos.push(x, h(x, z), z); uv.push(x / TILED, z / TILED); }
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < (closed ? n : n - 1); i++) { const a = base + j * n + i, b = base + j * n + ((i + 1) % n); idx.push(a, a + n, b + n, a, b + n, b); }
}
function ground(build: (pos: number[], uv: number[], idx: number[]) => void): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = []; build(pos, uv, idx);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** El césped: el anillo de la fuente y las dos mitades de fuera, de escalera a escalera. */
export const plazaLawn = (L: Levels): THREE.BufferGeometry => ground((pos, uv, idx) => {
  sheet([BASIN - 0.05, 10.9, 11.7, 12.5, 13.3, INNER - 0.15].map((r) => ring(r, 96)), L.lawn, true, pos, uv, idx);
  const U = 84, T = [0, 0.06, 0.16, 0.30, 0.45, 0.60, 0.75, 0.89, 1], rows: P2[][] = T.map(() => []);
  for (let i = 0; i <= U; i++) {
    const at = (r: number) => { const a0 = Math.asin((HALF + STRING - 0.1) / r); return a0 + ((Math.PI - 2 * a0) * i) / U; };
    let r0 = WALK; for (let k = 0; k < 6; k++) r0 = rim(at(r0));                                    // el borde, en el rumbo que le toca a esta columna a esa distancia
    T.forEach((t, j) => { const r = mix(r0 + 0.08, OUTER + 0.05, t), a = at(r); rows[j].push([Math.sin(a) * r, Math.cos(a) * r]); });
  }
  for (const k of [0, 2]) sheet(rows.map((row) => row.map((p) => quarter(k, ...p))), L.lawn, false, pos, uv, idx);
});
/** El albero del paseo, hasta debajo de los bordillos. */
export const plazaSand = (L: Levels): THREE.BufferGeometry => ground((pos, uv, idx) => {
  const N = 216, R = Array.from({ length: N }, (_, i) => rim((i / N) * TAU) + 0.1);
  sheet([0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => R.map((r, i): P2 => { const q = mix(INNER - 0.1, r, t), a = (i / N) * TAU; return [Math.sin(a) * q, Math.cos(a) * q]; })), L.walk, true, pos, uv, idx);
});

/** Césped y albero, hechos con la hoja de detalle del suelo del juego (ground.ts) teñida y con manchas grandes. Sin ella, solo las manchas. */
export async function plazaTextures(img: CanvasImageSource | null, pause: () => Promise<void> = async () => {}): Promise<[THREE.CanvasTexture, THREE.CanvasTexture]> {
  const S = 1024, make = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; }, src = make(), sc = src.getContext('2d', { willReadFrequently: true })!;
  sc.fillStyle = '#808080'; sc.fillRect(0, 0, S, S);
  if (img) for (const x of [0, S / 2]) for (const y of [0, S / 2]) sc.drawImage(img, x, y, S / 2, S / 2);
  const d = sc.getImageData(0, 0, S, S).data; await pause();
  /** Ruido suave de `n` celdas de lado, que se repite sin costura. */
  const noise = (n: number, seed: number) => { const v = Float32Array.from({ length: n * n }, (_, i) => rnd(i + seed)), k = n / S; return (x: number, y: number) => { const a = x * k, b = y * k, i = Math.floor(a), j = Math.floor(b), f = smooth(a - i), g = smooth(b - j), i1 = (i + 1) % n, j1 = (j + 1) % n; return mix(mix(v[j * n + i], v[j * n + i1], f), mix(v[j1 * n + i], v[j1 * n + i1], f), g); }; };
  const gamma = Float32Array.from({ length: 256 }, (_, i) => Math.pow(i / 127.5, 0.4545)), out: THREE.CanvasTexture[] = [];
  for (const [ch, tones, seed] of [[0, [[104, 134, 48], [126, 152, 60], [146, 150, 78]], 11], [1, [[222, 187, 138], [234, 206, 164], [205, 167, 120]], 57]] as const) {
    const cv = make(), c = cv.getContext('2d')!, px = c.createImageData(S, S), o = px.data, big = noise(5, seed), mid = noise(13, seed + 200), fine = noise(41, seed + 700), soft = ch ? 0.55 : 0.9;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4, k = smooth(clamp((0.55 * big(x, y) + 0.45 * mid(x, y) - 0.25) * 2, 0, 1)), w = smooth(clamp((mid(x, y) * 0.5 + fine(x, y) * 0.5 - 0.58) * 4, 0, 1)) * 0.6, g = 1 + (gamma[d[i + ch]] - 1) * soft;
        for (let e = 0; e < 3; e++) o[i + e] = clamp(mix(mix(tones[0][e], tones[1][e], k), tones[2][e], w) * g, 0, 255);
        o[i + 3] = 255;
      }
      if (y % 96 === 95) await pause();
    }
    c.putImageData(px, 0, 0);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; out.push(t); await pause();
  }
  return out as [THREE.CanvasTexture, THREE.CanvasTexture];
}

/** Piezas menudas con color por vértice. */
export class Kit {
  pos: number[] = []; col: number[] = [];
  tri(c: THREE.Color, k: number, ...p: P3[]) { for (const q of p) { this.pos.push(...q); this.col.push(c.r * k, c.g * k, c.b * k); } }
  quad(c: THREE.Color, k: number, a: P3, b: P3, d: P3, e: P3) { this.tri(c, k, a, b, d, a, d, e); }
  /** Perfil recto entre `x0` y `x1`: `cut`, su sección (adelante, arriba) en sentido contrario al de las agujas del reloj visto desde +x. */
  bar(at: (x: number, y: number, z: number) => P3, x0: number, x1: number, cut: P2[], c: THREE.Color) {
    const n = cut.length;
    for (let i = 0; i < n; i++) { const [z, y] = cut[i], [w, v] = cut[(i + 1) % n], lit = 0.8 + 0.25 * Math.max(0, (z - w) / (Math.hypot(z - w, v - y) || 1)); this.quad(c, lit, at(x0, y, z), at(x1, y, z), at(x1, v, w), at(x0, v, w)); }
    for (let i = 1; i + 1 < n; i++) { this.tri(c, 0.85, at(x1, cut[0][1], cut[0][0]), at(x1, cut[i + 1][1], cut[i + 1][0]), at(x1, cut[i][1], cut[i][0])); this.tri(c, 0.85, at(x0, cut[0][1], cut[0][0]), at(x0, cut[i][1], cut[i][0]), at(x0, cut[i + 1][1], cut[i + 1][0])); }
  }
  /** Torneado de `n` lados alrededor del eje: `cut`, radio y altura, de abajo arriba. */
  prism(at: (x: number, y: number, z: number) => P3, cut: P2[], n: number, c: THREE.Color) {
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU, b = ((i + 1) / n) * TAU, p = (t: number, [r, y]: P2) => at(Math.sin(t) * r, y, Math.cos(t) * r); for (let j = 0; j + 1 < cut.length; j++) this.quad(c, 0.94, p(a, cut[j]), p(b, cut[j]), p(b, cut[j + 1]), p(a, cut[j + 1])); const top = cut[cut.length - 1]; this.tri(c, 1, p(a, top), p(b, top), at(0, top[1], 0)); }
  }
  /** Caja derecha entre dos esquinas. */
  box(at: (x: number, y: number, z: number) => P3, a: P3, b: P3, c: THREE.Color) { this.bar(at, a[0], b[0], [[a[2], a[1]], [b[2], a[1]], [b[2], b[1]], [a[2], b[1]]], c); }
}
/** Bolardos al pie de cada escalera. */
const BOLLARDS = [-2.2, 0, 2.2], BOLLARD_Z = 29.75;
const frame = (x: number, y: number, z: number, a: number) => { const s = Math.sin(a), c = Math.cos(a); return (u: number, v: number, w: number): P3 => [x + c * u + s * w, y + v, z - s * u + c * w]; };

/** Los bancos, el armazón de la caseta del ascensor, la tierra de los parterres y del foso, y los proyectores. */
export function plazaProps(L: Levels): THREE.BufferGeometry {
  const k = new Kit(), iron = new THREE.Color(0x23262a), steel = new THREE.Color(0xc9cdca), roof = new THREE.Color(0xe2e2dc), earth = new THREE.Color(0xa08a70), dark = new THREE.Color(0x3b3a2c), stone = new THREE.Color(0x9a9b98);
  for (const [x, z] of BENCHES) {
    const at = frame(x, L.walk(x, z) + 0.025, z, Math.atan2(-x, -z));
    for (let i = 0; i < 6; i++) { const f = 0.23 - i * 0.075, y = 0.445 - 0.018 * Math.sin((i / 5) * Math.PI) - 0.004 * i; k.bar(at, -0.9, 0.9, [[f - 0.029, y - 0.018], [f + 0.029, y - 0.018], [f + 0.029, y], [f - 0.029, y]], iron); }      // asiento
    for (let i = 0; i < 6; i++) { const y = 0.505 + i * 0.066, f = -0.205 - i * 0.024; k.bar(at, -0.9, 0.9, [[f - 0.018, y], [f, y - 0.004], [f - 0.020, y + 0.052], [f - 0.038, y + 0.050]], iron); }      // respaldo
    for (const e of [-0.86, 0.86]) for (const line of [[[0.27, 0], [0.20, 0.10], [0.17, 0.24], [0.24, 0.36], [0.25, 0.44]], [[-0.29, 0], [-0.20, 0.10], [-0.13, 0.24], [-0.18, 0.36], [-0.20, 0.45], [-0.26, 0.66], [-0.345, 0.90]], [[0.17, 0.24], [0.02, 0.31], [-0.13, 0.24]], [[0.25, 0.43], [0.20, 0.43], [-0.20, 0.42]],
      [[0.25, 0.44], [0.31, 0.52], [0.29, 0.61], [0.20, 0.655], [0.02, 0.645], [-0.25, 0.64]], [[0.20, 0.655], [0.13, 0.60], [0.17, 0.54], [0.23, 0.56]]] as P2[][]) for (let i = 0; i + 1 < line.length; i++) {      // pies y brazos de fundición, con sus curvas
      const [p, q] = [line[i], line[i + 1]], l = Math.hypot(q[0] - p[0], q[1] - p[1]), nx = -(q[1] - p[1]) / l * 0.017, ny = (q[0] - p[0]) / l * 0.017;
      k.bar(at, e - 0.018, e + 0.018, [[p[0] - nx, p[1] - ny], [q[0] - nx, q[1] - ny], [q[0] + nx, q[1] + ny], [p[0] + nx, p[1] + ny]], iron);
    }
  }
  { // caseta del ascensor: montantes, travesaños y la cubierta que vuela
    const [x0, x1, z0, z1] = LIFT, y = L.walk(-17.5, -2) - 0.05, at = frame(0, y, 0, 0), post = (x: number, z: number, w: number) => k.box(at, [x - w, 0, z - w], [x + w, LIFT_H + 0.02, z + w], steel);
    for (const x of [x0, x1]) for (const z of [z0, z1]) post(x, z, 0.05);
    for (const t of [1 / 3, 2 / 3]) { for (const z of [z0, z1]) post(mix(x0, x1, t), z, 0.022); for (const x of [x0, x1]) post(x, mix(z0, z1, t), 0.022); }
    for (const h of [0.06, 2.12, LIFT_H]) { for (const z of [z0, z1]) k.box(at, [x0, h - 0.04, z - 0.035], [x1, h + 0.04, z + 0.035], steel); for (const x of [x0, x1]) k.box(at, [x - 0.035, h - 0.04, z0], [x + 0.035, h + 0.04, z1], steel); }
    k.box(at, [x0 - 0.25, LIFT_H + 0.02, z0 - 0.25], [x1 + 0.35, LIFT_H + 0.16, z1 + 0.25], roof);
    const c = PIT.reduce((o, p) => [o[0] + p[0] / 4, o[1] + p[1] / 4], [0, 0]); PIT.forEach((p, i) => { const q = PIT[(i + 1) % 4], P = (o: number[]): P3 => [o[0], L.lawn(o[0], o[1]) + 0.05, o[1]]; k.tri(dark, 1, P(c), P(p), P(q)); });
  }
  for (const [n, b] of BEDS.entries()) { const a = (45 + 90 * n) * DEG, c: P2 = [Math.sin(a) * 20.2, Math.cos(a) * 20.2], P = (o: P2, u: number): P3 => [o[0], L.walk(...o) + u, o[1]]; b.forEach((p, i) => k.tri(earth, 0.95 + 0.1 * rnd(i + n), P(c, 0.16), P(p, 0.05), P(b[(i + 1) % b.length], 0.05))); }
  for (let i = 0; i < 8; i++) { const a = (17 + 90 * (i >> 1) + (i % 2 ? 56 : 0)) * DEG, x = Math.sin(a) * 13.45, z = Math.cos(a) * 13.45, at = frame(x, L.lawn(x, z), z, a); for (let j = 0; j < 5; j++) k.box(at, [-0.085, j * 0.062, -0.085], [0.085, j * 0.062 + 0.042, 0.085], j === 4 ? iron : stone); }      // balizas de lamas del césped
  for (const s of [-1, 1]) for (const x of BOLLARDS) { const z = s * BOLLARD_Z, at = frame(x, L.ground(x, z) + 0.14, z, 0); k.prism(at, [[0.055, 0], [0.055, 0.72], [0.075, 0.74], [0.075, 0.80], [0.04, 0.85]], 6, iron); }      // bolardos al pie de las escaleras
  for (const [x, z] of [[-3.95, 27.2], [3.95, -27.2]]) k.prism(frame(x, L.lawn(x, z), z, 0), [[0.03, 0], [0.03, 0.22], [0.19, 0.24], [0.22, 0.86], [0.19, 0.90], [0.16, 0.86]], 8, iron);      // papeleras
  return solid(k.pos, k.col);
}

/** Rumbos de las siete farolas altas, y dónde van los dos semáforos: al lado de las escaleras, no en medio. */
const LAMPS = [227, 193.3, 142.3, 92.7, 45.2, 344.6, 255.8], LAMP_R = 28.9, SIGNAL: P2 = [-4.35, 28.95];
/** Las siete farolas altas: el mástil, la cruceta y tres proyectores inclinados. La luz la pone WorldScene en `MAST_HEADS`. */
export const MAST = 10.2, MAST_HEADS = [-0.78, 0, 0.78];
export function plazaMasts(L: Levels): THREE.BufferGeometry {
  const k = new Kit(), steel = new THREE.Color(0xa3a8aa), box = new THREE.Color(0x4a4e52);
  for (const a of LAMPS) {
    const x = Math.sin(a * DEG) * LAMP_R, z = Math.cos(a * DEG) * LAMP_R, at = frame(x, L.lawn(x, z), z, a * DEG);
    k.prism(at, [[0.17, 0], [0.17, 0.05], [0.115, 0.07], [0.105, 1.1], [0.06, MAST - 0.12], [0.06, MAST]], 8, steel);
    k.box(at, [-0.95, MAST - 0.14, -0.035], [0.95, MAST - 0.07, 0.035], steel);
    for (const u of MAST_HEADS) { const s = u ? 1 : -1; k.bar(at, u - 0.21, u + 0.21, s > 0 ? [[0.27, MAST - 0.06], [0.25, MAST + 0.05], [-0.20, MAST + 0.14], [-0.18, MAST + 0.01]] : [[0.18, MAST + 0.01], [0.20, MAST + 0.14], [-0.25, MAST + 0.05], [-0.27, MAST - 0.06]], box); }
  }
  return solid(k.pos, k.col);
}

/** Las palmeras datileras. */
export const DATES: P2[] = [[-24.99, -8.26], [-23.94, -13.46], [-20.82, -16.62], [-17.1, -20.58], [-12.76, -23.46], [-7.88, -25.78], [6.78, -26.38], [11.47, -25.26], [15.7, -22.25], [19.15, -19.07], [22.84, -15.31], [24.93, -10.88], [26.52, -5.52], [24.32, 12.64], [21.52, 17.53], [17.29, 21.88], [12.64, 24.35], [8.22, 26.09],
  [-7.82, 25.56], [-12.72, 23.5], [-16.98, 20.18], [-20.88, 17.46], [-23.32, 12.97], [-25.61, 8.68], [-26.04, 3.52]];
/** Los árboles del amor de los lóbulos, y su tamaño. */
const REDBUDS: [number, number, number][] = [[-14.74, 12.98, 0.92], [14.43, -13.79, 0.92], [-13.67, -15.84, 1.32], [13.95, 12.93, 1.0]];
/** Otros más pequeños en el césped de fuera, a los lados de las escaleras y de los lóbulos. */
const SHRUBS: P2[] = [[-20.32, -8.35], [-20.28, 3.14], [-5.89, 19.6], [5.23, 19.63], [19.8, 4.13], [20.23, -4.12], [8.12, -21.61], [4.6, -22.39], [-5.52, -21.91]];
/** El seto en S que abraza las dos cicas de cada cuarto del anillo. */
const SNAKE: P2[] = [[-3.17, 10.13], [-4.28, 10.80], [-4.62, 11.80], [-4.17, 12.57], [-3.17, 12.79], [-2.06, 12.57], [-0.95, 12.02], [0.16, 11.35], [1.38, 10.57], [2.39, 10.35], [3.50, 10.69], [3.98, 11.58], [3.6, 12.35], [2.72, 12.57]];
/** Macizos de flor: centro, medio largo (a lo ancho de quien los mira desde la fuente), medio fondo y si son ovalados. */
const PLOTS: [number, number, number, number, boolean][] = [[-9.03, -9.23, 1.2, 0.55, true], [8.65, -9.15, 1.2, 0.55, true], [-9.33, 8.15, 1.2, 0.55, true], [8.42, 8.22, 1.2, 0.55, true], [26.95, 0.75, 3.3, 1.0, false]];

/** Qué se planta y dónde (en coordenadas del mundo, con la altura del suelo). */
export interface Planting {
  /** Datileras: x, z, suelo y alto del tronco. */
  dates: [number, number, number, number][];
  /** Los árboles del amor: x, z, suelo y tamaño. */
  trees: [number, number, number, number][];
  /** Matas: x, z, suelo, giro, ancho, alto y si es suelta (0; ancho y alto son entonces su escala), una pieza de seto recortado (1; el último dato es su largo) o un cono recortado (2). */
  bushes: [number, number, number, number, number, number, 0 | 1 | 2, number?][];
  cycads: [number, number, number, number, number][];
}
export function plazaPlants(L: Levels): Planting {
  const p: Planting = { dates: [], trees: [], bushes: [], cycads: [] }; let n = 0;
  const bush = (x: number, z: number, size: number, tall: number, h = L.lawn) => p.bushes.push([...toWorld(x, z), h(x, z) - 0.02, rnd(++n) * TAU, size * (0.92 + 0.16 * rnd(n + 0.5)), tall * (0.94 + 0.12 * rnd(n + 0.3)), 0]);
  const cone = (x: number, z: number, wide: number, tall: number) => p.bushes.push([...toWorld(x, z), L.lawn(x, z) - 0.05, rnd(++n) * TAU, wide, tall, 2]);
  /** Seto recortado a lo largo de una línea, de `wide` metros de ancho y `tall` de alto. */
  const hedge = (line: P2[], wide: number, tall: number) => {
    const all = line.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0), steps = Math.max(1, Math.round(all / 0.48)), curve = new THREE.CatmullRomCurve3(line.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal'), at = curve.getSpacedPoints(steps);
    const dir = (s: number) => Math.atan2(at[s + 1].x - at[s].x, at[s + 1].z - at[s].z), turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    for (let s = 0; s < steps; s++) {
      const a = at[s], b = at[s + 1], x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, bend = Math.max(s ? turn(dir(s), dir(s - 1)) : 0, s < steps - 1 ? turn(dir(s + 1), dir(s)) : 0);
      p.bushes.push([...toWorld(x, z), L.lawn(x, z) - 0.04, dir(s) + TURN - Math.PI / 2 + (rnd(++n) < 0.5 ? Math.PI : 0), wide, tall, 1, Math.hypot(b.x - a.x, b.z - a.z) + 0.02 + wide * 0.98 * Math.tan(bend / 2)]);
    }
  };
  DATES.forEach(([x, z], i) => p.dates.push([...toWorld(x, z), L.lawn(x, z), 4.4 + 1.3 * rnd(i + 7)]));
  /** El árbol del amor echa varios pies desde abajo, cada uno con su copa algo hacia fuera. */
  const redbud = (x: number, z: number, y: number, s: number, feet: number) => { const a = rnd(++n) * TAU; for (let i = 0; i < feet; i++) { const b = a + (i / feet) * TAU + 0.7 * rnd(n + i * 0.31), d = s * (feet > 2 ? 0.78 : 0.6), k = s * (0.62 + 0.26 * rnd(n + i * 0.17)); p.trees.push([...toWorld(x + Math.sin(b) * d, z + Math.cos(b) * d), y - 0.75 * k, k]); } };
  for (const [x, z, s] of REDBUDS) redbud(x, z, L.walk(x, z) + 0.1, s, 3);
  SHRUBS.forEach(([x, z], i) => redbud(x, z, L.lawn(x, z), 0.78 + 0.14 * rnd(i + 3), i % 3 ? 2 : 3));
  for (let q = 0; q < 4; q++) {
    hedge(SNAKE.map((a) => quarter(q, ...a)), 0.92, 0.66);
    for (const [x, z] of [[-3.06, 11.6], [2.91, 11.75]]) { const [u, v] = quarter(q, x, z); p.cycads.push([...toWorld(u, v), L.lawn(u, v), rnd(++n) * TAU, 0.92 + 0.2 * rnd(n + 0.4)]); }
  }
  BEDS.forEach((_, i) => {                                                                         // en cada parterre, una bola recortada en cada punta y matas bajas entre medias
    const a = (45 + 90 * i) * DEG, at = (r: number, side: number): P2 => [Math.sin(a) * r + Math.cos(a) * side, Math.cos(a) * r - Math.sin(a) * side];
    for (const s of [-3.0, 3.0]) bush(...at(19.35, s), 0.62, 0.95, L.walk);
    for (const [r, s, z] of [[19.6, -1.9, 0.42], [20.4, -2.5, 0.45], [21.3, -1.6, 0.48], [21.9, -0.4, 0.45], [21.7, 0.9, 0.5], [21.0, 2.0, 0.46], [20.1, 2.3, 0.42], [19.5, 1.5, 0.40], [20.6, 0.9, 0.44], [20.4, -0.9, 0.42]]) bush(...at(r, s), z, z * 1.25, L.walk);
  });
  // al pie de las escaleras, seto bajo junto al bordillo y conos detrás
  const low = (a0: number, a1: number) => hedge(Array.from({ length: 7 }, (_, i): P2 => { const a = mix(a0, a1, i / 6) * DEG; return [Math.sin(a) * 27.9, Math.cos(a) * 27.9]; }), 0.85, 0.62);
  low(9, 27.5); low(351, 342); low(171, 158); low(189, 199);
  for (const [x, z] of [[6.9, 24.0], [5.0, 25.6], [10.6, 22.6], [14.4, 19.6], [-6.6, 24.1], [-5.0, 25.8], [-10.4, 22.4], [6.6, -23.6], [-6.4, -24.0], [-10.6, -21.6]]) cone(x, z, 1.25 + 0.35 * rnd(x), 1.45 + 0.35 * rnd(z));
  for (const [x, z] of [[-25.2, -3.6], [-25.6, -1.4], [-24.0, -2.6], [-23.6, -0.9], [-23.3, -4.0], [-22.2, -0.5], [-22.3, -3.2]]) bush(x, z, 0.85, 1.15);      // lo que asoma del foso
  return p;
}

/** Flores: los macizos del césped, las matas rosas al pie de las palmeras y las claras de los parterres. */
export function plazaFlowers(L: Levels): THREE.BufferGeometry {
  const k = new Kit(), leaf = [0x4d6b2a, 0x5f7f33, 0x3f5a24].map((c) => new THREE.Color(c)); let n = 900;
  /** Una mata baja: un cojín de hojas y, repartidas por encima, flores de cinco centímetros que miran hacia fuera. `s`: su tamaño (con 1, 30 cm). */
  const tuft = (x: number, y: number, z: number, s: number, tones: number[], blooms: number) => {
    const spin = rnd(++n) * TAU;
    for (let i = 0; i < 9; i++) { const a = spin + i * 2.4, e = 0.25 + 0.95 * (i / 9), w = 0.04 * s, r = 0.17 * s * Math.cos(e) * (0.8 + 0.4 * rnd(n + i * 0.13)), h = 0.17 * s * Math.sin(e), c = Math.cos(a), q = Math.sin(a), o = 0.25; k.tri(leaf[i % 3], 0.62 + 0.55 * (i / 9) + 0.15 * rnd(n + i * 0.37), [x + c * r * o - q * w, y + h * o, z + q * r * o + c * w], [x + c * r * o + q * w, y + h * o, z + q * r * o - c * w], [x + c * r, y + h, z + q * r]); }
    for (let i = 0; i < blooms; i++) {
      const a = spin + 1 + i * 2.4 + 0.5 * rnd(n + i * 0.7), e = 0.45 + 1.1 * ((i + 0.5) / blooms), cr = Math.cos(e), sr = Math.sin(e), R = 0.17 * s, px = x + Math.cos(a) * cr * R, py = y + sr * R * 1.06, pz = z + Math.sin(a) * cr * R, r = 0.028 * (0.8 + 0.5 * rnd(n + i * 0.91)) * Math.sqrt(s);
      const ux = -Math.sin(a), uz = Math.cos(a), vx = -Math.cos(a) * sr, vy = cr, vz = -Math.sin(a) * sr, c = new THREE.Color(tones[Math.floor(rnd(n + i * 0.53) * tones.length)]), P = (u: number, v: number): P3 => [px + (ux * u + vx * v) * r, py + vy * v * r, pz + (uz * u + vz * v) * r];
      k.quad(c, 0.9 + 0.15 * rnd(n + i * 0.29), P(-1, -0.25), P(0.2, -1), P(1, 0.3), P(-0.25, 1));
    }
  };
  const TONES = [[0xe58aa8, 0xf2b6c8, 0xf7e9ee], [0xf6c22e, 0xf0a81e, 0xf9d95a], [0xf3eee4, 0xf7d5de, 0xe9a0b6], [0xe06a92, 0xef9ab6, 0xf6dbe3], [0xe9829f, 0xf6f1ee, 0xf2b3c4]];
  PLOTS.forEach(([x, z, w, d, oval], j) => {
    const a = Math.atan2(x, z), count = Math.round((oval ? Math.PI : 4) * w * d * 34);
    for (let i = 0; i < count; i++) {
      const u = 2 * rnd(++n) - 1, v = 2 * rnd(n + 0.33) - 1; if (oval && u * u + v * v > 1) continue;
      const px = x + Math.cos(a) * u * w + Math.sin(a) * v * d, pz = z - Math.sin(a) * u * w + Math.cos(a) * v * d, band = oval ? TONES[j] : TONES[Math.floor((u + 1) * 3.5) % 2 ? 2 : 3];
      tuft(px, L.lawn(px, pz) - 0.01, pz, 0.95 + 0.4 * rnd(n + 0.66), band, 7);
    }
  });
  DATES.forEach(([x, z], j) => { for (let i = 0; i < 15; i++) { const a = rnd(++n) * TAU, r = 0.36 + 0.62 * rnd(n + 0.2), px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; if (contour(px, pz) > 0.4 && Math.hypot(px, pz) < OUTER - 0.3) tuft(px, L.lawn(px, pz) - 0.01, pz, 1.1 + 0.5 * rnd(n + 0.4), TONES[j % 2 ? 0 : 4], 7); } });
  BEDS.forEach((_, i) => { const a = (45 + 90 * i) * DEG; for (let j = 0; j < 46; j++) { const b = (rnd(++n) - 0.5) * Math.PI * 0.94, r = 3.75 * Math.sqrt(rnd(n + 0.2)), px = Math.sin(a) * 18.9 + Math.sin(a + b) * r, pz = Math.cos(a) * 18.9 + Math.cos(a + b) * r; tuft(px, L.walk(px, pz) + 0.08, pz, 1.2 + 0.6 * rnd(n + 0.5), TONES[2], 7); } });
  return solid(k.pos, k.col);
}

/** El borde de la taza en un rumbo: un círculo con un saliente bajo cada caballo. */
const bowl = (a: number) => { const e = (((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2)) - Math.PI / 4, k = 0.57 ** 2 - (4.18 * Math.sin(e)) ** 2; return Math.max(4.17, k > 0 ? 4.18 * Math.cos(e) + Math.sqrt(k) : 0); };
/** Lo que se levanta el monumento sobre el agua (LIFT en tools/monuments/luceros.py): las alturas de sus pilas se dan respecto a las losas de los caballos. */
const BASE = 1.36;
/** El agua: ocho columnas de espuma, ocho surtidores que tiran tres arcos hacia la taza, los hilos que rebosan de ella y, en cada cara, el que baja del mascarón a la copa y de pila en pila. */
export function plazaWater(): Basin {
  const jets: Jet[] = [], mist: Basin['mist'] = [], jet = (from: P3, vel: P3, y1: number, w0: number, w1: number, seen: number, whole: number, strands: number, fine = false) => { jets.push({ from, vel, time: fall(from[1], vel[1], y1), w0, w1, seen, whole, strands, fine }); };
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU, x = Math.sin(a) * 7.4, z = Math.cos(a) * 7.4;
    for (let j = 0; j < 13; j++) { const b = rnd(i * 31 + j) * TAU, v = 0.05 + 0.33 * rnd(i * 17 + j + 0.3), up = 7.3 * (0.72 + 0.28 * Math.sqrt(rnd(i * 13 + j + 0.7))); jet([x, 0.02, z], [Math.sin(b) * v, up, Math.cos(b) * v], 0, 0.035, 0.24, 0.95, 0, 15, j % 4 === 3); }
    mist.push([x, 0.32, z, 0.75, 0.46, 0.55], [x, 1.15, z, 0.42, 1.05, 0.30]);
    const e = a + Math.PI / 8, sx = Math.sin(e) * 8.9, sz = Math.cos(e) * 8.9;
    for (const s of [-1, 0, 1]) { const d = e + Math.PI + s * 0.74, v = (s ? 3.05 : 2.55) * (0.97 + 0.06 * rnd(i + s + 0.4)); jet([sx, 0.03, sz], [Math.sin(d) * v, 7.2 * (0.97 + 0.05 * rnd(i * 3 + s)), Math.cos(d) * v], 0, 0.011, 0.07, 1, 0.5, 4); }
  }
  for (let i = 0; i < 92; i++) { const a = ((i + 0.7 * rnd(i + 0.2)) / 92) * TAU, r = bowl(a) + 0.02, v = 0.12 + 0.25 * rnd(i + 0.6); jet([Math.sin(a) * r, 1.13 + 0.05 * rnd(i), Math.cos(a) * r], [Math.sin(a) * v, 0, Math.cos(a) * v], 0, 0.006 + 0.006 * rnd(i + 0.8), 0.022, 0.55 + 0.4 * rnd(i + 0.9), 0.36, 1); }
  for (let i = 0; i < 8; i++) { const a = (45 + 90 * (i >> 1) + (i % 2 ? 9.5 : -9.5)) * DEG, r = bowl(a) + 0.03, o = a + (i % 2 ? 0.35 : -0.35); jet([Math.sin(a) * r, 1.2, Math.cos(a) * r], [Math.sin(o) * 1.35, 0.35, Math.cos(o) * 1.35], 0, 0.013, 0.055, 1, 0.16, 6); }      // los ocho caños gruesos, a los lados de cada caballo
  for (let q = 0; q < 4; q++) {
    const put = (x: number, y: number, z: number, vx: number, vy: number, vz: number, y1: number, w0: number, w1: number, seen: number, whole: number, strands: number) => { const [u, w] = quarter(q, x, z), [m, n] = quarter(q, vx, vz); jet([u, y + BASE, w], [m, vy, n], y1 + BASE, w0, w1, seen, whole, strands); };
    put(0, 4.80, 0.94, 0, 0, 0.60, 3.70, 0.012, 0.022, 0.95, 0.5, 1);
    for (const b of [-0.6, -0.2, 0.25, 0.65]) put(0.285 * Math.sin(b), 3.65, 1.212 + 0.285 * Math.cos(b), 0.10 * Math.sin(b), 0, 0.10 * Math.cos(b), 1.93, 0.007, 0.016, 0.8, 0.5, 1);
    for (let i = 0; i < 9; i++) { const b = (i - 4) * 0.34 + 0.12 * (rnd(i + q * 9) - 0.5); put(0.592 * Math.sin(b), 1.90, 1.45 + 0.325 * Math.cos(b), 0.12 * Math.sin(b), 0, 0.14 * Math.cos(b), 0.74, 0.006, 0.014, 0.8, 0.5, 1); }
    for (let i = 0; i < 12; i++) { const b = (i - 5.5) * 0.26 + 0.10 * (rnd(i + q * 12 + 0.5) - 0.5); put(0.762 * Math.sin(b), 0.74, 1.47 + 0.64 * Math.cos(b), 0.14 * Math.sin(b), 0, 0.16 * Math.cos(b), -0.14, 0.007, 0.016, 0.85, 0.5, 1); }
    const [tx, tz] = [(-0.06 + 2.60) * Math.SQRT1_2, (0.06 + 2.60) * Math.SQRT1_2];
    for (let i = 0; i < 7; i++) { const b = ((i + rnd(i + q)) / 7) * TAU; put(tx, 4.02, tz, Math.sin(b) * 0.55, 1.7, Math.cos(b) * 0.55, 2.4, 0.005, 0.03, 0.7, 0.22, 1); }      // la piña de la vara de cada niño
  }
  for (let i = 0; i < 16; i++) { const a = ((i + 0.5) / 16) * TAU, r = bowl(a) + 0.65; mist.push([Math.sin(a) * r, 0.22, Math.cos(a) * r, 0.8, 0.30, 0.34]); }
  return { jets, mist, pool: [3.9, POOL + 0.02], foam: [4.7, 5.7], hits: [8, 7.4, 0, 1.45], stone: [4.15, 4.8], ball: [3, 11], light: WHITE.uLight };
}

/** Lo que trae la zona y afecta a la plaza (WorldScene, `ensureTile`). */
export interface PlazaTile { trees?: number[][]; lamps?: number[][]; seats?: number[][]; obstacles?: { id: number; h: number; p: [number, number][] }[]; walk?: string | null; drive?: { x0: number; z0: number; cell: number; nx: number; nz: number; bits?: string } | null }
/** Por dónde da vueltas la gente: el centro del paseo, en coordenadas del mundo. */
export const plazaRound = () => ({ pts: Array.from({ length: 97 }, (_, i) => toWorld(Math.sin((i / 96) * TAU) * 16.3, Math.cos((i / 96) * TAU) * 16.3)), half: 1.25, n: 14 });
/** Vacía la plaza de lo que traía la zona (árboles, bancos, farolas y sus obstáculos) y pone lo suyo: farolas, asientos, choques y por dónde se puede andar y circular. */
export function clearPlaza(col: PlazaTile): void {
  const R = M.plaza!, far = (x: number, z: number) => Math.hypot(x - M.x, z - M.z) > R, round = (r: number, h: number) => ({ id: 0, h, p: Array.from({ length: 25 }, (_, i) => toWorld(Math.sin((i / 24) * TAU) * r, Math.cos((i / 24) * TAU) * r)) });
  col.trees = (col.trees ?? []).filter((t) => far(t[0], t[1]));
  const mean = (p: [number, number][], k: 0 | 1) => p.reduce((s, q) => s + q[k], 0) / p.length;
  col.obstacles = (col.obstacles ?? []).filter((o) => far(mean(o.p, 0), mean(o.p, 1)));
  const lamps: number[][] = [];
  for (const l of col.lamps ?? []) if (far(l[0], l[1])) lamps.push(l); else if (l[2] === 1) lamps.push([...toWorld(...(toPlaza(l[0], l[1])[1] > 0 ? SIGNAL : quarter(2, ...SIGNAL))), 1, l[3] ?? 0]);
  for (const a of LAMPS) lamps.push([...toWorld(Math.sin(a * DEG) * LAMP_R, Math.cos(a * DEG) * LAMP_R), 2, a * DEG + TURN]);
  col.lamps = lamps;
  // gente en los bancos: unos solos y otros de dos en dos
  col.seats = [...(col.seats ?? []), ...BENCHES.flatMap(([x, z], i) => { const r = Math.hypot(x, z); return ([[0.42], [-0.45, 0.3], [], [0.1], [-0.4, 0.42], [], [0.45], [-0.35]] as number[][])[i].map((s) => [...toWorld(x + (z / r) * s, z - (x / r) * s), Math.atan2(-x, -z) + TURN, 0]); })];
  const pillar = (x: number, z: number, r: number, h: number) => ({ id: 0, h, p: [0, 1, 2, 3, 4, 5, 6].map((i) => toWorld(x + Math.sin((i / 6) * TAU) * r, z + Math.cos((i / 6) * TAU) * r)) });
  col.obstacles.push(round(BASIN, 0.35), round(4.7, 1.15), round(3.6, 5.4), round(1.3, 16.6), ...DATES.map(([x, z]) => pillar(x, z, 0.4, 5)), ...REDBUDS.map(([x, z, s]) => pillar(x, z, 0.85 * s, 4)), ...[-1, 1].flatMap((s) => BOLLARDS.map((x) => pillar(x, s * BOLLARD_Z, 0.1, 0.85))), ...BENCHES.map(([x, z]) => pillar(x, z, 0.9, 0.9)), ...LAMPS.map((a) => pillar(Math.sin(a * DEG) * LAMP_R, Math.cos(a * DEG) * LAMP_R, 0.2, 10)),
    { id: 0, h: 1.4, p: [...PIT, PIT[0]].map((p) => toWorld(...p)) });
  // se anda por el paseo; los coches no pasan del bordillo de fuera
  const d = col.drive; if (!d) return;
  const redo = (mask: string, ok: (r: number, u: number, v: number) => boolean): string => {
    const bits = Uint8Array.from(atob(mask), (c) => c.charCodeAt(0));
    for (let j = 0; j < d.nz; j++) for (let i = 0; i < d.nx; i++) {
      const x = d.x0 + (i + 0.5) * d.cell, z = d.z0 + (j + 0.5) * d.cell; if (far(x, z)) continue;
      const [u, v] = toPlaza(x, z), k = j * d.nx + i, bit = 1 << (7 - (k & 7));
      if (ok(Math.hypot(u, v), u, v)) bits[k >> 3] |= bit; else bits[k >> 3] &= ~bit;
    }
    let s = ''; for (let i = 0; i < bits.length; i += 4096) s += String.fromCharCode(...bits.subarray(i, i + 4096));
    return btoa(s);
  };
  if (col.walk) col.walk = redo(col.walk, (r, u, v) => r > INNER + 0.6 && r < 18.3 && contour(u, v) < -0.4);
  if (d.bits) d.bits = redo(d.bits, (r) => r > OUTER - 0.3);
}
