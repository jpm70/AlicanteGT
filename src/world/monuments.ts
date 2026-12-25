import * as THREE from 'three';
import { TILE } from './geo';

/** Monumento modelado uno a uno a partir de fotos (tools/monuments), con lo que tiene alrededor. */
export interface Monument {
  /** Fichero de public/world/monuments, sin la extensión. */
  file: string;
  x: number; z: number;
  /** Punto al que mira. */
  to: [number, number];
  /** Lado del zócalo y alto (m), para los choques. */
  size: number; height: number;
  /** Radio por fuera del vaso redondo que lo rodea, si es una fuente (fountain.ts pone el agua y el parterre). */
  bowl?: number;
  /** Un punto de cada pieza de la zona a la que sustituye: se quita, y su obstáculo también. */
  clear?: [number, number][];
  /** Cuánto se levanta sobre el suelo del centro (m), donde el terreno sube hacia delante. */
  lift?: number;
  /** Desde qué distancia se dibuja (m). */
  reach: number;
  /** Palmeras bajas de abanico a su alrededor: metros a la derecha de quien lo mira de frente, metros por detrás, alto del tronco y grosor (1: medio metro). */
  palms?: [number, number, number, number][];
  /** Matas de kentias: metros a la derecha, metros por detrás y tamaño. */
  kentias?: [number, number, number][];
  /** Un punto de cada retal de césped de la zona que en realidad es tierra. */
  soil?: [number, number][];
  /** Hojas caídas: cuántas y hasta qué distancia (m). */
  leaves?: [number, number];
}

export const MONUMENTS: Monument[] = [
  // Busto de Gabriel Miró, en su plaza (José Samper Ruiz, 1935): mira a la fuente de la Aguadora desde un parterre con palmeras. A la sombra de los ficus no hay césped en ninguno de los cuatro: es tierra
  { file: 'gabriel_miro', x: -253.8, z: -6.3, to: [-260.3, -21.3], size: 0.61, height: 2.2, lift: 0.12, reach: 400, soil: [[-253.8, -6.3], [-256, 2], [-275, -20], [-262, -40], [-245, -25]], leaves: [90, 4.5],
    palms: [[-1.3, 1.95, 2.1, 1.1], [-1.05, 3.95, 0.6, 0.6], [0.85, 4.35, 2.15, 0.65], [-2.45, 3.25, 0.5, 0.75], [2.7, 2.3, 2.3, 0.9], [2.6, 4.2, 0.05, 0.25]] },
  // Fuente de la Aguadora, en el centro de la plaza (Vicente Bañuls, 1918). La altura es la de la joven sobre el agua, y el agua queda justo por encima de la tierra que había dentro del vaso
  { file: 'aguadora', x: -260.35, z: -21.3, to: [-263.7, -30.7], size: 1.34, height: 4.9, lift: 0.03, reach: 400, bowl: 4.75, clear: [[-260, -21]], leaves: [420, 8.4],
    palms: [[13.6, -3.6, 0.7, 0.8], [12.9, -6.4, 0.3, 0.7], [11.4, -9.8, 0.9, 0.9], [15.4, -8.0, 0.4, 0.8], [16.2, -5.0, 1.2, 0.8]],
    kentias: [[14.4, 3.6, 1.05], [13.6, 6.2, 1.1], [12.3, 8.6, 1], [16.6, 4.9, 1.25], [15.6, 7.6, 1.2], [13.6, 10.6, 1.15], [17.9, 7.4, 1.25], [15.8, 10.4, 1.15], [14.6, -10.8, 1.05], [17.6, -7.6, 1.2],
      [10.2, 9.9, 0.95], [12.1, 13.1, 1.1], [15.0, 15.2, 1.15], [15.5, 13.5, 1.25], [17.0, 11.2, 1.2], [4.5, 13.7, 0.9], [4.9, 17.1, 1.1], [7.3, 18.5, 1.15], [13.6, -13.2, 0.95], [14.8, -15.2, 1.15], [17.8, -12.6, 1.2], [17.1, -17.0, 1.25], [17.9, -9.9, 1.15]] },
];

const inside = (x: number, z: number, tx: number, tz: number) => Math.floor(x / TILE) === tx && Math.floor(z / TILE) === tz;
/** Los que caen en una zona. */
export const monumentsIn = (tx: number, tz: number) => MONUMENTS.filter((m) => inside(m.x, m.z, tx, tz));
/** Los puntos de césped que hay que quitar en una zona (el parterre puede seguir en la de al lado). */
export const soilIn = (tx: number, tz: number) => MONUMENTS.flatMap((m) => m.soil ?? []).filter(([x, z]) => inside(x, z, tx, tz));
/** Los de las piezas a las que sustituyen los monumentos de una zona. `models`: lo que ha llegado, en el orden de `monumentsIn`; donde falta el modelo, lo que había se queda. */
export const clearIn = (tx: number, tz: number, models: readonly unknown[]) => monumentsIn(tx, tz).flatMap((m, i) => (models[i] ? m.clear ?? [] : []));

/** Giro alrededor de la vertical para que mire a su punto (el modelo mira a +z). */
export const headingOf = (m: Monument) => Math.atan2(m.to[0] - m.x, m.to[1] - m.z);
/** Punto a `right` metros a la derecha de quien lo mira de frente y `back` por detrás. */
export function around(m: Monument, right: number, back: number): [number, number] {
  const a = headingOf(m), fx = Math.sin(a), fz = Math.cos(a);
  return [m.x + right * fz - back * fx, m.z - right * fx - back * fz];
}

/** Contorno del zócalo o, con `bowl`, del vaso, para los choques. */
export function footprint(m: Monument, bowl = false): [number, number][] {
  if (bowl) return Array.from({ length: 25 }, (_, i) => [m.x + Math.sin((i / 24) * Math.PI * 2) * m.bowl!, m.z + Math.cos((i / 24) * Math.PI * 2) * m.bowl!]);
  const h = m.size / 2;
  return ([[-h, -h], [h, -h], [h, h], [-h, h], [-h, -h]] as const).map(([r, b]) => around(m, r, b));
}

/** Quita de una malla los trozos (triángulos unidos por sus vértices) que pasan por alguno de los puntos. Posiciones cuantizadas: mundo = valor × `scale` + `offset`. En una malla grande, `reach` ahorra mirar lo que queda a más de esos metros de los puntos. Devuelve cuántos triángulos quita. */
export function dropPieces(geo: THREE.BufferGeometry, scale: THREE.Vector3, offset: THREE.Vector3, points: [number, number][], reach = Infinity): number {
  const p = geo.attributes.position, idx = geo.index;
  if (!idx || !points.length) return 0;
  const ia = idx.array, nT = ia.length / 3, X = new Float32Array(p.count), Z = new Float32Array(p.count), near = new Uint8Array(p.count), list: number[] = [], at = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) { const x = X[i] = p.getX(i) * scale.x + offset.x, z = Z[i] = p.getZ(i) * scale.z + offset.z; for (const q of points) if (Math.abs(x - q[0]) < reach && Math.abs(z - q[1]) < reach) near[i] = 1; }
  const key = (v: number) => `${Math.round(X[v] * 20)},${Math.round(Z[v] * 20)}`;                                   // a 5 cm: los vértices repetidos de un mismo retal
  for (let t = 0; t < nT; t++) if (near[ia[t * 3]] | near[ia[t * 3 + 1]] | near[ia[t * 3 + 2]]) { list.push(t); for (let e = 0; e < 3; e++) { const k = key(ia[t * 3 + e]), l = at.get(k); if (l) l.push(t); else at.set(k, [t]); } }
  const gone = new Set<number>();
  for (const [x, z] of points) for (const t of list) {
    const a = ia[t * 3], b = ia[t * 3 + 1], c = ia[t * 3 + 2], bx = X[b] - X[a], bz = Z[b] - Z[a], cx = X[c] - X[a], cz = Z[c] - Z[a], det = bx * cz - bz * cx;
    if (Math.abs(det) < 1e-7 || gone.has(t)) continue;
    const u = ((x - X[a]) * cz - (z - Z[a]) * cx) / det, v = (bx * (z - Z[a]) - bz * (x - X[a])) / det;
    if (u < 0 || v < 0 || u + v > 1) continue;
    const todo = [t]; gone.add(t);
    while (todo.length) { const s = todo.pop()!; for (let e = 0; e < 3; e++) for (const o of at.get(key(ia[s * 3 + e]))!) if (!gone.has(o)) { gone.add(o); todo.push(o); } }
  }
  if (!gone.size) return 0;
  const rest = new (ia.constructor as Uint32ArrayConstructor)((nT - gone.size) * 3);
  for (let t = 0, o = 0; t < nT; t++) if (!gone.has(t)) { rest[o++] = ia[t * 3]; rest[o++] = ia[t * 3 + 1]; rest[o++] = ia[t * 3 + 2]; }
  geo.setIndex(new THREE.BufferAttribute(rest, 1));
  return gone.size;
}

const DRY = [0x8a6646, 0xa8835a, 0x74543a, 0xb39466, 0x9c9440, 0x6d7a38].map((c) => new THREE.Color(c));
/** Dónde caen las hojas secas: (x, z) seguidos, más juntas cerca del pie. */
export function leafSpots(m: Monument): Float32Array {
  const [n, r] = m.leaves ?? [0, 0], out = new Float32Array(n * 2), rnd = (k: number) => { const v = Math.sin(k * 12.9898 + m.x) * 43758.5453; return v - Math.floor(v); };
  const r0 = m.bowl ? m.bowl + 0.1 : m.size * 0.62;
  for (let i = 0; i < n; i++) { const a = rnd(i) * Math.PI * 2, d = r0 + (r - r0) * rnd(i + 0.37) ** 0.8; out[i * 2] = m.x + Math.sin(a) * d; out[i * 2 + 1] = m.z + Math.cos(a) * d; }
  return out;
}
/** Hojas secas en el suelo, cada una con su nervio doblado: coordenadas respecto a (m.x, 0, m.z). `ground`, la altura del suelo en cada sitio de `leafSpots`. */
export function fallenLeaves(m: Monument, spots: Float32Array, ground: ArrayLike<number>): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], q = new THREE.Vector3(), rnd = (k: number) => { const v = Math.sin(k * 78.233 + m.z) * 43758.5453; return v - Math.floor(v); };
  const OUT = [[0, 0, 0], [0.34, 0.24, 0.10], [0.72, 0.17, 0.07], [1, 0, 0.05], [0.72, -0.17, 0.07], [0.34, -0.24, 0.10]], MID = [0.5, 0, 0];      // contorno (a lo largo, a lo ancho, cuánto se levanta) y centro del nervio
  for (let i = 0; i < spots.length / 2; i++) {
    const y = ground[i];
    if (!Number.isFinite(y)) continue;
    const L = 0.07 + 0.07 * rnd(i), turn = new THREE.Euler((rnd(i + 0.2) - 0.5) * 0.5, rnd(i + 0.4) * 6.28, (rnd(i + 0.6) - 0.5) * 0.4), c = DRY[Math.floor(rnd(i + 0.8) * DRY.length)], k = 0.75 + 0.45 * rnd(i + 0.9);
    const put = (v: number[], s: number) => { q.set((v[0] - 0.5) * L, v[2] * L, v[1] * L * 1.5).applyEuler(turn); pos.push(spots[i * 2] - m.x + q.x, y + 0.016 + q.y, spots[i * 2 + 1] - m.z + q.z); col.push(c.r * s, c.g * s, c.b * s); };
    for (let e = 0; e < 6; e++) { put(MID, k * 0.8); put(OUT[(e + 1) % 6], k); put(OUT[e], k); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
