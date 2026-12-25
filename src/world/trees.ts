import * as THREE from 'three';
import type { TreeSpecies } from './foliage';
import { applyFoliageWind } from './wind';

/**
 * Árboles de hoja ancha y pinos: copas de ramilletes con hojas a su tamaño (textura de tools/make_leaf_textures.py), ramas que salen del tronco y corteza.
 * Cada vértice de la copa lleva calculado cuánta luz le llega desde cada lado (lo que tapan los demás ramilletes): el lado del sol queda claro y el interior y
 * los bajos en penumbra, a cualquier distancia y calidad, sin mapa de sombras. `?arboles=0` vuelve a los de antes (foliage.ts).
 */

/** Casillas del atlas de hojas (4 × 4, de izquierda a derecha y de arriba abajo). */
const GRID = 4, WOOD = 15;
/** La del follaje tupido, sin huecos: el interior de las copas y los setos recortados (topiary.ts). */
export const INSIDE = 14;
/** Metros que abarca una casilla del atlas a tamaño natural. */
const SPAN = 1.15;

type Mass = [x: number, y: number, z: number, rx: number, ry: number, rz: number];
export interface TreeKind {
  /** masas de la copa: elipsoides (centro respecto a la copa y semiejes, en metros) */
  masses: Mass[];
  cells: number[];
  /** ramilletes (de tres tarjetas) de cerca, y tamaño de la tarjeta (m) */
  clumps: number;
  size: number;
  /** radio del interior opaco, en fracción de cada masa; 0 = copa abierta, se ve a través */
  core: number;
  /** cuánto follaje hay por debajo: 0 ninguno, 1 como arriba */
  under: number;
  limbs: number;
  bark: 0 | 1 | 2 | 3;
  trunk: { h: number; r0: number; r1: number; bend: number; rough: number; color: number };
  crownY: number;
  tint: [number, number, number];
  seed: number;
}

const W = 0xffffff;
export const KINDS: Record<TreeSpecies, TreeKind> = {
  comun: {                                                                          // olmo o aligustre de calle: copa redondeada e irregular
    masses: [[0, 0, 0, 1.65, 1.45, 1.65], [0.85, 0.55, 0.45, 1.05, 0.9, 1.0], [-0.8, 0.3, -0.65, 1.15, 0.95, 1.05], [0.15, -0.4, 1.0, 1.0, 0.8, 0.9], [-0.25, 1.1, 0.1, 0.95, 0.75, 0.95]],
    cells: [0, 1], clumps: 44, size: 1.35, core: 0.66, under: 0.55, limbs: 6, bark: 0, trunk: { h: 3.0, r0: 0.10, r1: 0.16, bend: 0.12, rough: 0.05, color: W }, crownY: 3.7, tint: [1, 1, 1], seed: 21,
  },
  pino: {                                                                           // pino carrasco: tronco alto y torcido, copa en parasol de masas aplanadas y abiertas
    masses: [[0, 0, 0, 2.5, 0.8, 2.3], [2.1, 0.25, 0.9, 1.6, 0.65, 1.5], [-1.9, 0.15, -1.1, 1.7, 0.65, 1.4], [0.3, 0.55, -2.0, 1.4, 0.6, 1.2], [-0.6, 0.8, 1.5, 1.4, 0.55, 1.2]],
    cells: [10, 11], clumps: 84, size: 1.22, core: 0, under: 0.35, limbs: 8, bark: 1, trunk: { h: 7.3, r0: 0.12, r1: 0.23, bend: 0.9, rough: 0.07, color: W }, crownY: 7.9, tint: [1, 1, 1], seed: 91,
  },
  ficus: {                                                                          // ficus: copa ancha, cerrada y muy oscura
    masses: [[0, 0, 0, 2.3, 1.45, 2.3], [1.6, -0.25, 0.9, 1.5, 1.15, 1.5], [-1.5, -0.2, -0.9, 1.6, 1.15, 1.45], [0.1, 0.45, -1.5, 1.4, 1.0, 1.3], [-0.6, 0.35, 1.5, 1.3, 0.95, 1.2]],
    cells: [2, 3], clumps: 62, size: 1.45, core: 0.72, under: 0.6, limbs: 7, bark: 2, trunk: { h: 3.3, r0: 0.20, r1: 0.34, bend: 0.15, rough: 0.10, color: W }, crownY: 4.6, tint: [1.2, 1.2, 1.15], seed: 33,
  },
  naranjo: {                                                                        // naranjo: bola baja y apretada
    masses: [[0, 0, 0, 1.2, 1.1, 1.2], [0.4, 0.25, -0.35, 0.85, 0.8, 0.85], [-0.4, -0.1, 0.35, 0.85, 0.8, 0.85]],
    cells: [6, 7, 6], clumps: 30, size: 1.05, core: 0.68, under: 0.75, limbs: 4, bark: 2, trunk: { h: 1.6, r0: 0.06, r1: 0.09, bend: 0.05, rough: 0.04, color: 0xd8c8b4 }, crownY: 2.4, tint: [1, 1, 1], seed: 57,
  },
  olivo: {                                                                          // olivo: tronco corto, grueso y retorcido; copa abierta, gris plateada
    masses: [[0.6, 0, 0.3, 1.4, 0.9, 1.3], [-0.8, 0.2, -0.4, 1.3, 0.9, 1.2], [0.1, 0.6, -0.9, 1.05, 0.75, 0.95], [-0.2, 0.45, 0.9, 0.95, 0.7, 0.85]],
    cells: [8, 9], clumps: 44, size: 1.2, core: 0, under: 0.5, limbs: 7, bark: 0, trunk: { h: 1.9, r0: 0.19, r1: 0.33, bend: 0.35, rough: 0.20, color: 0xf4ece0 }, crownY: 2.9, tint: [1, 1, 1], seed: 12,
  },
  jacaranda: {                                                                      // jacaranda: copa abierta y aparasolada, en flor
    masses: [[0, 0, 0, 1.9, 0.95, 1.8], [1.3, 0.4, -0.6, 1.2, 0.75, 1.2], [-1.2, 0.3, 0.7, 1.25, 0.75, 1.15], [0.2, 0.75, 0.5, 1.0, 0.6, 1.0]],
    cells: [13, 13, 12, 13], clumps: 54, size: 1.22, core: 0, under: 0.3, limbs: 7, bark: 0, trunk: { h: 3.7, r0: 0.10, r1: 0.17, bend: 0.3, rough: 0.06, color: 0xe0dcd6 }, crownY: 4.6, tint: [1, 1, 1], seed: 71,
  },
  platano: {                                                                        // plátano de sombra: tronco claro a manchas y copa alta
    masses: [[0, -0.2, 0, 1.95, 1.9, 1.95], [0.6, 1.3, 0.35, 1.35, 1.25, 1.35], [-0.75, 0.7, -0.6, 1.35, 1.2, 1.3], [0.5, -0.9, -0.95, 1.2, 1.0, 1.1], [-0.6, -0.8, 1.0, 1.2, 1.0, 1.1]],
    cells: [4, 5], clumps: 72, size: 1.45, core: 0.62, under: 0.5, limbs: 8, bark: 3, trunk: { h: 4.7, r0: 0.13, r1: 0.22, bend: 0.1, rough: 0.04, color: W }, crownY: 6.2, tint: [1, 1, 1], seed: 44,
  },
};

export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type V = [number, number, number];
export const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Vértices sueltos de una malla con triángulos indexados. `occ`: luz que llega (media y hacia qué lado aumenta). */
export class Mesher {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; occ: number[] = []; idx: number[] = [];
  vert(p: V, n: V, u: number, v: number, c: V): number { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(u, v); this.col.push(c[0], c[1], c[2]); return this.pos.length / 3 - 1; }
  build(leaves: boolean): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (leaves) g.setAttribute('aOcc', new THREE.Float32BufferAttribute(this.occ, 4));
    g.setIndex(this.idx);
    return g;
  }
}

/** Esquina (u, v) dentro de una casilla del atlas; un 2 % hacia dentro (ahí las hojas nunca llegan) para no leer la de al lado en las versiones reducidas. */
export const inCell = (cell: number, u: number, v: number): [number, number] => [((cell % GRID) + 0.02 + u * 0.96) / GRID, (Math.floor(cell / GRID) + 0.02 + v * 0.96) / GRID];

/**
 * Tubo que se afina (tronco o rama): `at(t)` da el centro y el radio, y `bulge(a, t)` cuánto se aparta de él cada lado (raíces, acanaladuras). La corteza va a tamaño natural:
 * da `wraps` vueltas a la textura, que empieza de nuevo en cada una (es continua). `col`: color, o función del ángulo y de la altura.
 */
export function tube(m: Mesher, at: (t: number) => { p: V; r: number }, sides: number, rings: number, uvAt: (turn: number, along: number) => [number, number], wraps: number,
  col: V | ((a: number, t: number, p: V) => V), bulge?: (a: number, t: number) => number) {
  const per = Math.max(wraps > 1 ? 1 : 3, Math.round(sides / wraps)), S = per * wraps, P: V[][] = [], along = [0];
  let x: V | null = null, prev: V = [0, 0, 0];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings, { p, r } = at(t), d = norm(add(at(Math.min(1, t + 0.02)).p, at(Math.max(0, t - 0.02)).p, -1));
    x = norm(x ? add(x, d, -dot(x, d)) : cross(Math.abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], d));            // el giro se arrastra de un anillo a otro: una rama que se curva no se retuerce
    const y = cross(d, x), row: V[] = [];
    if (j) along.push(along[j - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2])); prev = p;
    for (let i = 0; i < S; i++) {
      const a = (i / S) * Math.PI * 2, k = r * (bulge ? bulge(a, t) : 1), c = Math.cos(a) * k, s = Math.sin(a) * k;
      row.push([p[0] + x[0] * c + y[0] * s, p[1] + x[1] * c + y[1] * s, p[2] + x[2] * c + y[2] * s]);
    }
    P.push(row);
  }
  const base = m.pos.length / 3, W = S + wraps;
  for (let j = 0; j <= rings; j++) for (let w = 0; w < wraps; w++) for (let e = 0; e <= per; e++) {
    const i = (w * per + e) % S, p = P[j][i];
    const n = norm(cross(add(P[j][(i + 1) % S], P[j][(i + S - 1) % S], -1), add(P[Math.min(rings, j + 1)][i], P[Math.max(0, j - 1)][i], -1)));
    const uv = uvAt(e / per, along[j]); m.vert(p, n, uv[0], uv[1], typeof col === 'function' ? col((i / S) * Math.PI * 2, j / rings, p) : col);
  }
  for (let j = 0; j < rings; j++) for (let w = 0; w < wraps; w++) for (let e = 0; e < per; e++) { const a = base + j * W + w * (per + 1) + e, d = a + W; m.idx.push(a, a + 1, d, a + 1, d + 1, d); }
}

interface Clump { p: V; o: V }
/** Reparte `n` ramilletes por la superficie de las masas, separados unos de otros. `o`: hacia fuera. */
function spread(k: TreeKind, n: number, r: () => number): Clump[] {
  const out: Clump[] = [], area = k.masses.map(([, , , a, b, c]) => a * b + b * c + a * c), sum = area.reduce((a, b) => a + b, 0);
  for (let guard = 0; out.length < n && guard < n * 40; guard++) {
    let best: Clump | null = null, far = -1;
    for (let t = 0; t < 14; t++) {
      let u = r() * sum, i = 0; while (i < area.length - 1 && u > area[i]) u -= area[i++];
      const [cx, cy, cz, rx, ry, rz] = k.masses[i], y = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - y * y), d: V = [s * Math.cos(a), y, s * Math.sin(a)];
      if (y < -0.15 && r() > k.under) continue;
      const f = 0.78 + 0.22 * r(), p: V = [cx + d[0] * rx * f, cy + d[1] * ry * f, cz + d[2] * rz * f];
      if (k.masses.some(([x, yy, z, a2, b2, c2], j) => j !== i && Math.hypot((p[0] - x) / a2, (p[1] - yy) / b2, (p[2] - z) / c2) < 0.72)) continue;      // quedaría dentro de otra masa
      const near = out.reduce((q, c) => Math.min(q, Math.hypot(c.p[0] - p[0], (c.p[1] - p[1]) * 1.2, c.p[2] - p[2])), 9);
      if (near > far) { far = near; best = { p, o: norm([d[0] / rx, d[1] / ry, d[2] / rz]) }; }
    }
    if (best) out.push(best);
  }
  return out;
}

/** Direcciones repartidas por igual (caras y esquinas de un cubo) desde las que se mide la luz que llega. */
const RAYS: V[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], ...[1, -1].flatMap((x) => [1, -1].flatMap((y) => [1, -1].map((z) => norm([x, y, z]))))];
/** Follaje como bolas de cierta densidad (x, y, z, radio, densidad por metro; seguidas). Devuelve la luz media que llega a un punto y su pendiente: luz(dirección) ≈ media + pendiente · dirección. */
export function lightAt(x: number, y: number, z: number, balls: Float32Array): [number, number, number, number] {
  const dens = new Float32Array(RAYS.length), out: [number, number, number, number] = [0, 0, 0, 0];
  for (let i = 0; i < balls.length; i += 5) {
    const qx = x - balls[i], qy = y - balls[i + 1], qz = z - balls[i + 2], r = balls[i + 3], q = qx * qx + qy * qy + qz * qz - r * r;
    for (let j = 0; j < RAYS.length; j++) {
      const d = RAYS[j], b = qx * d[0] + qy * d[1] + qz * d[2], h = b * b - q;
      if (h > 0) { const s = Math.sqrt(h); if (s > b) dens[j] += balls[i + 4] * (s - b - Math.max(0, -b - s)); }
    }
  }
  for (let j = 0; j < RAYS.length; j++) { const d = RAYS[j], v = Math.exp(-dens[j]) / RAYS.length; out[0] += v; out[1] += 3 * v * d[0]; out[2] += 3 * v * d[1]; out[3] += 3 * v * d[2]; }
  return out;
}

/** Copa (origen en su centro): interior opaco en penumbra, ramilletes y ramas. `far`: versión de pocos triángulos para lejos, con parte de los mismos ramilletes, más grandes: al acercarse no cambia de forma. */
export function createCrown(k: TreeKind, far = false): THREE.BufferGeometry {
  const r = mulberry(k.seed), m = new Mesher(), all = spread(k, k.clumps, r), clumps = far ? all.slice(0, Math.round(k.clumps * 0.42)) : all, rand = (): V => [r() - 0.5, r() - 0.5, r() - 0.5];

  if (k.core) for (const [cx, cy, cz, rx, ry, rz] of k.masses) {
    const g = (far ? new THREE.IcosahedronGeometry(1) : new THREE.OctahedronGeometry(1, 1)), p = g.attributes.position, off = r() * 9;
    for (let i = 0; i < p.count; i += 3) {
      const q = [0, 1, 2].map((j): V => { const x = p.getX(i + j), y = p.getY(i + j), z = p.getZ(i + j), w = k.core * (1 + 0.10 * Math.sin(x * 5 + off) * Math.sin(y * 6 + z * 4 + off)); return [cx + x * rx * w, cy + y * ry * w, cz + z * rz * w]; });
      const e = norm(add(q[1], q[0], -1)), f0 = add(q[2], q[0], -1), n = norm(cross(e, f0)), f = cross(n, e), u0 = 0.12 + r() * 0.2, v0 = 0.12 + r() * 0.2;       // cada cara, un trozo de la casilla a tamaño natural
      q.forEach((v) => {
        const d = add(v, q[0], -1), [u, w] = inCell(INSIDE, Math.min(0.92, u0 + dot(d, e) / SPAN * 0.62), Math.min(0.92, Math.max(0.05, v0 + dot(d, f) / SPAN * 0.62)));
        m.idx.push(m.vert(v, norm([(v[0] - cx) / rx, (v[1] - cy) / ry, (v[2] - cz) / rz]), u, w, [2.7, 2.7, 2.5]));
      });
    }
  }

  const coreEnd = m.pos.length, balls = new Float32Array([...all.flatMap(({ p }) => [...p, k.size * 0.42, 1.5]), ...(k.core ? k.masses.flatMap(([cx, cy, cz, rx, ry, rz]) => [cx, cy, cz, Math.cbrt(rx * ry * rz) * k.core, 1.6]) : [])]);

  clumps.forEach(({ p: p0, o }, ci) => {
    const p = far ? add(p0, o, -0.24 * k.size) : p0;                                // las tarjetas grandes, más adentro: la silueta queda donde la de cerca
    const lum = 0.94 + 0.12 * r(), warm = (r() - 0.5) * 0.10;
    for (let j = 0; j < (far ? 2 : 3); j++) {
      const face = j === 0, n = face ? norm(add(o, rand(), 0.8)) : norm(add(cross(o, norm(rand())), o, (r() - 0.5) * 0.5));                                      // una de frente y dos de canto, que dan el perfil
      const s = k.size * (far ? 1.75 : 1) * (0.86 + 0.28 * r()), c = add(add(p, o, face ? 0.10 * s : 0), rand(), face ? 0.1 : 0.25);
      const t = norm(cross(Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], n)), b = cross(n, t), a = r() * Math.PI * 2, x = norm(add([t[0] * Math.cos(a), t[1] * Math.cos(a), t[2] * Math.cos(a)], b, Math.sin(a))), y = cross(n, x);
      const cell = k.cells[(ci + j) % k.cells.length], l = lum * (0.95 + 0.1 * r()), col: V = [l * (1 + warm), l, l * (1 - warm)];
      const id = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sy]) => {
        const v = add(add(c, x, sx * s * 0.5), y, sy * s * 0.5);
        return m.vert(v, norm(add(add([o[0] * 0.8, o[1] * 0.8, o[2] * 0.8], add(v, p, -1), 0.75 / s), [0, 0.12, 0])), ...inCell(cell, (sx + 1) / 2, (sy + 1) / 2), col);
      });
      m.idx.push(id[0], id[1], id[2], id[0], id[2], id[3]);
    }
  });

  if (!far) {                                                                       // ramas: del tronco a dentro de cada masa y, de ellas, a los ramilletes cercanos
    const base: V = [0, k.trunk.h - k.crownY - 0.25, 0], wood: V = [[1, 1, 1], [1.35, 1.05, 0.85], [1.45, 1.5, 1.55], [2.2, 2.4, 2.4]][k.bark] as V, left = [...clumps];
    const bough = (a: V, b: V, r0: number, r1: number, sides: number, rings: number, up: number) => {
      const mid = add(add([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rand(), 0.25), [0, -up, 0]);
      const at = (t: number) => ({ p: [0, 1, 2].map((i) => (1 - t) ** 2 * a[i] + 2 * t * (1 - t) * mid[i] + t * t * b[i]) as V, r: r0 + (r1 - r0) * t });
      tube(m, at, sides, rings, (turn, along) => inCell(WOOD, turn * 0.98, Math.min(0.98, (along / 2.6) % 1)), 1, wood); return at;
    };
    for (let i = 0; i < k.limbs; i++) {
      const [cx, cy, cz, rx, ry, rz] = k.masses[i % k.masses.length], a = r() * Math.PI * 2, g = i < k.masses.length ? 0.25 : 0.6;
      const end: V = [cx + Math.cos(a) * rx * g, cy + ry * 0.15, cz + Math.sin(a) * rz * g], at = bough(base, end, k.trunk.r0 * 0.62, k.trunk.r0 * 0.24, 5, 2, 0.18);
      for (let j = 0; j < 3 && left.length; j++) {
        const from = at(0.5 + 0.22 * j).p; let q = 0; left.forEach((c, h) => { if (Math.hypot(...add(c.p, from, -1)) < Math.hypot(...add(left[q].p, from, -1))) q = h; });
        const [c] = left.splice(q, 1); if (Math.hypot(...add(c.p, from, -1)) < 2.2) bough(from, add(c.p, c.o, -0.1), k.trunk.r0 * 0.22, 0.012, 3, 1, 0.05);
      }
    }
  }
  for (let i = 0; i < m.pos.length; i += 3) {
    const o = i < coreEnd ? (far ? 0.75 : 0.5) : 0;                                    // el interior, con la luz de medio metro más afuera: donde asoma parece hoja en sombra, no un agujero
    m.occ.push(...lightAt(m.pos[i] + m.nor[i] * o, m.pos[i + 1] + m.nor[i + 1] * o, m.pos[i + 2] + m.nor[i + 2] * o, balls));
  }
  return m.build(true);
}

/** Metros de corteza que abarca la textura: alrededor y a lo alto. */
export const BARK_W = 1.0, BARK_H = 2.0;
/** Claridad de cada corteza (agrietada, pino, lisa, plátano) sobre su textura. */
export const BARK_LIGHT = [1.45, 1.5, 1.15, 1.05];
export const barkUv = (bark: number) => (turn: number, along: number): [number, number] => [(bark + 0.01 + 0.98 * turn) / 4, along / BARK_H];
/** Tronco con la base en el origen: se ensancha en el arranque, se curva y lleva su corteza (columna `bark` de bark.webp). */
export function createTrunk(k: TreeKind, far = false): THREE.BufferGeometry {
  const { h, r0, r1, bend, rough } = k.trunk, m = new Mesher();
  const at = (t: number) => ({ p: [bend * t * t * h * 0.25, h * t, bend * Math.sin(t * 2.4) * h * 0.06 * (1 - t)] as V, r: (r1 + (r0 - r1) * t) * (1 + (far ? 0 : 0.55 * Math.exp(-t * 11))) });
  const wraps = Math.max(1, Math.round((2 * Math.PI * r1) / BARK_W)), sides = far ? 5 : 10;
  const shade = (_: number, t: number): V => { const v = Math.max(0.6, 1 - 0.5 * Math.max(0, t - 0.25)) * BARK_LIGHT[k.bark]; return [v, v, v]; };      // hacia arriba, penumbra de la copa
  tube(m, at, wraps > 1 && !far ? 12 : sides, far ? 1 : 8, barkUv(k.bark), far ? 1 : wraps, shade, far ? undefined : (a, t) => 1 + rough * (Math.sin(a * 3 + t * 7) * 0.6 + Math.sin(a * 5 - t * 13) * 0.4));
  return m.build(false);
}

/** Dirección del sol o de la luna en el mundo; la pone WorldScene en cada fotograma. */
export const KEY = { uKeyW: { value: new THREE.Vector3(0, 1, 0) } };

/** Atlas de emergencia mientras llega el bueno (o si no llega): manchas del color de cada especie en las mismas casillas. */
function sketch(): HTMLCanvasElement {
  const S = 32, cv = document.createElement('canvas'); cv.width = cv.height = S * GRID;
  const c = cv.getContext('2d')!, r = mulberry(7), cols = ['#4f5e2d', '#526130', '#3d5023', '#3d5124', '#576730', '#586930', '#384d1f', '#4e501e', '#5a6149', '#5a6149', '#4f5e31', '#4f5c30', '#55682e', '#6b6781', '#303b1e', '#615444'];
  cols.forEach((col, i) => {
    const x = (i % GRID) * S, y = Math.floor(i / GRID) * S; c.fillStyle = col;
    if (i >= INSIDE) { c.fillRect(x, y, S, S); return; }
    for (let j = 0; j < 40; j++) { const a = r() * 6.283, d = Math.sqrt(r()) * S * 0.38; c.beginPath(); c.ellipse(x + S / 2 + Math.cos(a) * d, y + S / 2 + Math.sin(a) * d, 2.6, 1.3, r() * 3.14, 0, 6.283); c.fill(); }
  });
  return cv;
}

const LEVELS = 7;
/** Dónde está cada versión reducida dentro de leaves.webp: la grande a la izquierda y las demás apiladas a su derecha. */
export function levelRects(n = LEVELS, side = 1024): [x: number, y: number, size: number][] {
  const out: [number, number, number][] = [[0, 0, side]];
  for (let i = 1, y = 0; i < n; i++) { const s = side >> i; out.push([side, y, s]); y += s; }
  return out;
}
/**
 * Las versiones reducidas, cada una recortada del propio fichero. Firefox no sube bien a la gráfica el recorte de otro mapa de bits: cuenta las medidas del original, no caben,
 * y la textura se queda vacía (árboles sin hojas de cerca y negros de lejos).
 */
export const leafLevels = (file: Blob): Promise<ImageBitmap[]> => Promise.all(levelRects().map(([x, y, s]) => createImageBitmap(file, x, y, s, s, RAW)));

/** Materiales, texturas y mallas de los árboles de una escena. */
export class Trees {
  readonly leafMat: THREE.MeshStandardMaterial;
  readonly barkMat: THREE.MeshStandardMaterial;
  private readonly geos = new Map<TreeSpecies, { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; trunkLo: THREE.BufferGeometry; crownLo: THREE.BufferGeometry }>();

  constructor() {
    const leaves = new THREE.CanvasTexture(sketch()); leaves.colorSpace = THREE.SRGBColorSpace; leaves.flipY = false; leaves.anisotropy = 2;
    this.leafMat = leafMaterial(leaves, this.soft, [1.9, 0.10, 0.02]);
    this.barkMat = woodMaterial([112, 98, 80]);
  }

  /** Cambia las texturas provisionales por las buenas en cuanto llegan. */
  async load(base: string, version: string): Promise<void> {
    const get = async (name: string) => (await fetch(`${base}world/trees/${name}?v=${version}`)).blob();
    const [lv, wood] = await Promise.all([get('leaves.webp').then(leafLevels), get('bark.webp').then((f) => createImageBitmap(f, RAW))]);
    swapLeaves(this.leafMat.map!, lv); this.barkMat.map!.dispose(); this.barkMat.map = woodTexture(wood);
  }

  private readonly soft = { value: 0 };
  /** Bordes de hoja suaves: solo con suavizado ×4. No recompila nada. */
  setSoft(on: boolean) { this.soft.value = on ? 1 : 0; soften(this.leafMat, on); }

  geo(sp: TreeSpecies) {
    let g = this.geos.get(sp);
    if (!g) { const k = KINDS[sp]; this.geos.set(sp, g = { trunk: createTrunk(k), crown: createCrown(k), trunkLo: createTrunk(k, true), crownLo: createCrown(k, true) }); }
    return g;
  }

  dispose() {
    this.geos.forEach((g) => Object.values(g).forEach((x) => x.dispose())); this.geos.clear();
    for (const m of [this.leafMat, this.barkMat]) { m.map?.dispose(); m.dispose(); }
  }
}
export const RAW: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };       // el color de los huecos también cuenta: evita bordes negros

/** Pone en la textura `t` las versiones reducidas del atlas bueno. */
export function swapLeaves(t: THREE.Texture, levels: ImageBitmap[]) { t.dispose(); t.generateMipmaps = false; t.image = levels[0] as unknown as HTMLCanvasElement; t.mipmaps = levels as unknown as THREE.Texture['mipmaps']; t.needsUpdate = true; }
export function woodTexture(image: ImageBitmap): THREE.Texture { const b = new THREE.Texture(image); b.colorSpace = THREE.SRGBColorSpace; b.flipY = false; b.wrapT = THREE.RepeatWrapping; b.anisotropy = 4; b.needsUpdate = true; return b; }
/** Corteza: textura y color por vértice. Hasta que llega la suya, de un solo color. */
export function woodMaterial(rgb: [number, number, number]): THREE.MeshStandardMaterial {
  const t = new THREE.DataTexture(new Uint8Array([...rgb, 255]), 1, 1); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: t, vertexColors: true, roughness: 0.95 });
}
/** Con bordes suaves, el alfa de la imagen (que lleva los reflejos del suelo mojado) se queda a 1 detrás de las hojas. */
export function soften(m: THREE.Material, on: boolean) {
  Object.assign(m, on ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.OneMinusDstAlphaFactor, blendDstAlpha: THREE.OneFactor } : { blending: THREE.NormalBlending });
}

/**
 * Material de las hojas: viento y contraluz de siempre (wind.ts), más la luz que de verdad llega a cada parte de la copa. Árboles y palmeras comparten sombreador: lo que los
 * distingue va en uniformes. `sway`: radio de la copa, vaivén y temblor (m). `under`: sol que pierde una hoja vista por el lado al que no le da. `edge`: cuánto se borra lo que
 * se ve casi de perfil (el seno del ángulo con el que desaparece y con el que está entero): los ramilletes de un árbol son tarjetas sueltas y, de canto, se notan; una hoja de palmera no.
 */
export function leafMaterial(map: THREE.Texture, soft: { value: number }, sway: [number, number, number], under = 0, edge: [number, number] = [0.08, 0.40]): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.88, metalness: 0 });
  applyFoliageWind(m, { ref: sway[0], amp: sway[1], flutter: sway[2], back: 0.6, outerOnly: false }, 'copas');
  const wind = m.onBeforeCompile;
  m.onBeforeCompile = (sh, rd) => {
    wind.call(m, sh, rd);
    sh.uniforms.uKeyW = KEY.uKeyW; sh.uniforms.uSoft = soft; sh.uniforms.uUnder = { value: under }; sh.uniforms.uEdge = { value: new THREE.Vector2(...edge) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aOcc; uniform vec3 uKeyW; varying vec2 vOcc;\n#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF ) && NUM_DIR_LIGHT_SHADOWS > 0\nuniform highp sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];\n#endif')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vOcc = vec2(clamp(aOcc.x + dot(aOcc.yzw, normalize(uKeyW * mat3(instanceMatrix))), 0.04, 1.0), clamp(aOcc.x * 1.6 + 0.4 * aOcc.z + 0.14, 0.44, 1.0));`)
      .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>${SHADE}`);
    sh.fragmentShader = leafFragment(sh.fragmentShader, THREE.ShaderChunk.lights_fragment_begin);
  };
  return m;
}

/** Sombra de los edificios sobre la copa, medida en cada vértice. Se mira 6 m hacia el sol (0,015 del fondo del mapa): así no cuentan sus propias hojas, que ya van en `aOcc`. Con `texture` y no `textureLod`: en un vértice, DirectX solo compila la primera. */
const SHADE = /* glsl */`
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF ) && NUM_DIR_LIGHT_SHADOWS > 0
  { vec3 c = vDirectionalShadowCoord[ 0 ].xyz; vec2 e = abs(c.xy - 0.5) * 2.0; float k = smoothstep(0.80, 0.98, max(e.x, e.y));
    if (k < 1.0 && c.z < 1.0) vOcc.x *= mix(texture(directionalShadowMap[ 0 ], vec3(c.xy, c.z - 0.015)), 1.0, k); }
#endif`;
const SUN_CALL = 'getDirectionalLightInfo( directionalLight, directLight );';
/** Recorte de las hojas: las tarjetas casi de canto se borran (dejaban rayas) y, con suavizado ×4, el borde reparte su cobertura entre las muestras.
 *  `occ`: con ese suavizado, lo que se interpola en una tarjeta de canto se mide a veces fuera de ella y sale disparatado; sin acotarlo, el brillo del sol daba de vez en cuando un destello blanco. */
const EDGE = /* glsl */`
  vec2 occ = clamp(vOcc, 0.0, 1.0); vec3 gFace = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  bool solid = vMapUv.x > 0.5 && vMapUv.y > 0.75;                                   // ramas e interior de la copa (casillas 14 y 15): no se recortan
  { float cut = diffuseColor.a * smoothstep(uEdge.x, uEdge.y, abs(dot(gFace, normalize(vViewPosition)))), w = max(fwidth(cut), 1e-4);
    diffuseColor.a = solid ? 1.0 : uSoft > 0.5 ? clamp((cut - alphaTest) / w + 0.5, 0.0, 1.0) : step(alphaTest, cut); if (diffuseColor.a <= 0.0) discard; }`;
/** Cambios del fragmento: normal de volumen (no se invierte al ver la hoja por detrás), sol atenuado dentro de la copa y luz del cielo según lo tapado que esté. */
export function leafFragment(src: string, lights: string): string {
  return src
    .replace('#include <common>', '#include <common>\nvarying vec2 vOcc; uniform float uSoft; uniform float uUnder; uniform vec2 uEdge;')
    .replace('#include <alphatest_fragment>', EDGE)
    .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal); nonPerturbedNormal = normal;\nfloat away = solid ? 0.0 : uUnder * smoothstep(-0.25, 0.25, 0.0 - dot(gFace, normal));      // se ve el envés: el sol le da por el otro lado')
    .replace('#include <lights_fragment_begin>', lights.replace(SUN_CALL, `${SUN_CALL}\n#if UNROLLED_LOOP_INDEX == 0\ndirectLight.color *= occ.x * (1.0 - away);\n#endif`))
    .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= occ.y; reflectedLight.indirectSpecular *= occ.y * occ.y;')
    .replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, -0.6 )'))
    .replace('totalEmissiveRadiance += directionalLights[0].color *', 'totalEmissiveRadiance += directionalLights[0].color * diffuseColor.rgb * vec3(1.15, 1.25, 0.60) * (solid ? 0.0 : 0.07 + (0.16 + 0.18 * away) * occ.x);      // luz que se cuela entre las hojas\n          totalEmissiveRadiance += occ.x * directionalLights[0].color *');
}
