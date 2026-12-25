import * as THREE from 'three';
import { add, leafLevels, leafMaterial, lightAt, Mesher, mulberry, norm, RAW, soften, swapLeaves, tube, woodMaterial, woodTexture, type V } from './trees';

/**
 * Las tres palmeras de las calles de Alicante, hechas a partir de fotos: la datilera (la Explanada, el Mercado, los Luceros), la canaria (el Postiguet) y la washingtonia
 * (el puerto). Cada hoja es una tira doblada en V que sube, se arquea y cuelga por la punta, con sus foliolos pintados a su tamaño (tools/make_palm_textures.py), y cada
 * vértice sabe cuánta luz le llega entre las demás. Usan los mismos sombreadores que los árboles (trees.ts): no hay que compilar ninguno más.
 */
export type PalmKind = 'date' | 'canary' | 'fan';
export interface PalmGeo { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; trunkLo: THREE.BufferGeometry; crownLo: THREE.BufferGeometry }

const RAD = Math.PI / 180, GOLD = 2.399963, UP: V = [0, 1, 0];
/** Casillas de palms.webp (x, y, ancho y alto, en px de 1024): las mismas que en tools/make_palm_textures.py. */
const CELLS = {
  date: [0, 0, 1024, 256], canary: [0, 256, 1024, 256], fan: [0, 512, 256, 256], fanold: [256, 512, 256, 256], fandead: [512, 512, 256, 256], fruit: [768, 512, 256, 256],
  dead: [0, 768, 512, 128], spear: [0, 896, 512, 128], boots: [512, 768, 256, 256], thatch: [768, 768, 128, 256], stem: [896, 768, 128, 256],
} as const;
type Cell = keyof typeof CELLS;
export const inPalm = (c: Cell, u: number, v: number): [number, number] => { const [x, y, w, h] = CELLS[c]; return [(x + w * (0.01 + 0.98 * u)) / 1024, (y + h * (0.015 + 0.97 * v)) / 1024]; };

interface TrunkShape {
  /** Alto (m) con el que está hecha la malla: cada palmera la estira o la encoge un poco. */
  h: number;
  /** Radio a media altura, arriba, y lo que se ensancha el pie. */
  r: number; top: number; flare: number;
  /** Lo que se desplaza la punta: sale algo inclinada del suelo y acaba derecha. */
  lean: number;
  /** Columna de palmbark.webp (inicio y ancho, de 0 a 1), metros que abarca de alto y cuánto se aclara. */
  col: [number, number]; tile: number; tone: number;
  /** Tocones que sobresalen: cuántos, ancho, alto y vuelo (m). */
  stubs: [number, number, number, number];
}
export const TRUNKS: Record<PalmKind, TrunkShape> = {
  date: { h: 9, r: 0.195, top: 0.18, flare: 0.45, lean: 0.35, col: [0.5, 0.25], tile: 2.5, tone: 1.18, stubs: [112, 0.13, 0.12, 0.055] },
  canary: { h: 6.5, r: 0.36, top: 0.34, flare: 0.28, lean: 0.10, col: [0, 0.5], tile: 2.3, tone: 1.12, stubs: [0, 0, 0, 0] },
  fan: { h: 10, r: 0.20, top: 0.175, flare: 0.55, lean: 0.45, col: [0.75, 0.25], tile: 2.5, tone: 1.25, stubs: [120, 0.12, 0.19, 0.095] },
};

export function makeTrunk(kind: PalmKind, far = false): THREE.BufferGeometry {
  const T = TRUNKS[kind], m = new Mesher(), r = mulberry(17), H = T.h;
  const at = (t: number) => ({ p: [T.lean * (1 - (1 - t) ** 2), H * t, 0] as V, r: (T.r + (T.top - T.r) * Math.max(0, 2 * t - 1)) * (1 + T.flare * Math.exp(-t * H * 2.6)) });
  const shade = (_: number, t: number): V => { const v = T.tone * (1 - 0.42 * Math.max(0, (t * H - H + 1.6) / 1.6)) * (0.86 + 0.14 * Math.min(1, t * H / 0.7)); return [v, v, v]; };      // penumbra bajo la copa y pie algo más oscuro
  const uv = (turn: number, along: number): [number, number] => [T.col[0] + (0.006 + 0.988 * turn) * T.col[1], -along / T.tile];      // en la imagen, los tocones apuntan hacia arriba
  tube(m, at, far ? 5 : 11, far ? 1 : 9, uv, 1, shade, far ? undefined : (a, t) => 1 + 0.035 * (Math.sin(a * 2 + t * H * 1.9) + Math.sin(a * 3 - t * H * 3.1)));
  if (!far) {                                                                       // tocones de las hojas viejas: rompen el perfil del tronco
    const [n, w, h, out] = T.stubs;
    for (let i = 0; i < n; i++) {
      const t = 0.05 + 0.93 * ((i + 0.5 * r()) / n) ** 0.85, a = i * GOLD + 0.3 * r(), { p, r: rad } = at(t), d: V = [Math.sin(a), 0, Math.cos(a)], s: V = [d[2], 0, -d[0]], q = 0.65 + 0.7 * r(), g = 0.98 + 0.32 * r(), c = shade(a, t).map((v) => v * g) as V;
      const u = 0.15 + 0.7 * r(), v = r(), id: number[] = [];
      for (const [k, y, o, l] of [[-1, 0, -0.01, 0.72], [1, 0, -0.01, 0.72], [1, 1, 1, 1.1], [-1, 1, 1, 1.1]]) {
        const P = add(add([p[0], p[1] + y * h * q, 0], d, rad + (o > 0 ? out * q : o)), s, k * w * 0.5 * (y ? 0.62 : 1) * (0.8 + 0.4 * q));
        id.push(m.vert(P, norm(add(d, UP, 0.55)), T.col[0] + T.col[1] * (u + k * 0.045), v - y * 0.045, c.map((x) => x * l) as V));
      }
      m.idx.push(id[0], id[1], id[2], id[0], id[2], id[3]);
    }
  }
  return m.build(false);
}

/** Una hoja de pluma: dónde nace, hacia dónde sale y cómo se dobla (ángulos en radianes, medidas en metros). */
interface Frond { cell: Cell; at: V; az: number; pitch: number; bend: number; yaw: number; len: number; half: number; roll: number; twist: number; vee: [number, number]; tint: V }
/** Punto y dirección del nervio a lo largo de la hoja (0 a 1). El peso la dobla cada vez más hacia la punta. */
function spine(f: Frond, s: number): { p: V; t: V; az: number } {
  let p = f.at; const N = Math.max(1, Math.round(s * 12)), dir = (q: number): V => { const a = f.pitch - f.bend * q ** 1.45, z = f.az + f.yaw * q * q; return [Math.sin(z) * Math.cos(a), Math.sin(a), Math.cos(z) * Math.cos(a)]; };
  if (s > 0) for (let i = 0; i < N; i++) p = add(p, dir((s * (i + 0.5)) / N), (f.len * s) / N);
  return { p, t: dir(s), az: f.az + f.yaw * s * s };
}

/** Luz que llega entre las hojas: cada una son unas cuantas bolas de follaje ralo (lightAt, trees.ts). */
const shadeBalls = (fr: Frond[], r: number, dens: number, heart: number[]) => new Float32Array([...fr.flatMap((f) => [0.32, 0.55, 0.78].flatMap((s) => [...spine(f, s).p, r, dens])), ...heart]);
const HUB: V = [0, -0.5, 0];
class Crown extends Mesher {
  constructor(readonly balls: Float32Array) { super(); }
  put(p: V, n: V, uv: [number, number], c: V, o: readonly number[]): number { this.occ.push(...o); return this.vert(p, n, uv[0], uv[1], c); }
  light(p: V, n: V, k = 0.12) { return lightAt(p[0] + n[0] * k, p[1] + n[1] * k, p[2] + n[2] * k, this.balls); }
  /** Normal para la luz: la de la cara, algo abierta hacia fuera de la copa (así la palmera entera tiene un lado al sol y otro en sombra). */
  soft(n: V, p: V): V { return norm(add([n[0] * 0.85, n[1] * 0.85, n[2] * 0.85], norm(add(p, HUB, -1)), 0.50)); }

  /** Hoja de pluma: dos mitades en V a lo largo del nervio, que se tuercen y se arquean con él. */
  frond(f: Frond, segs: number, wide = 1) {
    let prev: number[] | null = null;
    for (let i = 0; i <= segs; i++) {
      const s = i / segs, { p, t, az } = spine(f, s), S0: V = [Math.cos(az), 0, -Math.sin(az)], U0: V = [t[1] * S0[2] - t[2] * S0[1], t[2] * S0[0] - t[0] * S0[2], t[0] * S0[1] - t[1] * S0[0]];
      const ro = f.roll + f.twist * s, c = Math.cos(ro), q = Math.sin(ro), S = add([S0[0] * c, S0[1] * c, S0[2] * c], U0, q), U = add([U0[0] * c, U0[1] * c, U0[2] * c], S0, -q);
      const eta = f.vee[0] + (f.vee[1] - f.vee[0]) * s, k = Math.min(1, 0.16 + 3.0 * s, 0.40 + 2.2 * (1 - s)), w = f.half * wide * k, ce = Math.cos(eta), se = Math.sin(eta), o = this.light(p, U), row: number[] = [];
      const lum = 0.80 + 0.20 * Math.min(1, s * 2.4), col = f.tint.map((x) => x * lum) as V;
      for (const g of [1, -1]) {
        const n: V = add([U[0] * ce, U[1] * ce, U[2] * ce], S, -g * se), e = add(add(p, S, g * w * ce), U, w * se);
        row.push(this.put(p, this.soft(n, p), inPalm(f.cell, s, 0.5), col, o), this.put(e, this.soft(n, e), inPalm(f.cell, s, 0.5 + g * 0.5 * k), col, o));
      }
      if (prev) for (const g of [0, 2]) this.idx.push(prev[g], prev[g + 1], row[g + 1], prev[g], row[g + 1], row[g]);
      prev = row;
    }
  }

  /** Cuerpo opaco en el centro: el cogollo con sus tocones o la barba. `rings`: radio y altura de cada anillo, de arriba abajo. */
  core(cell: Cell, rings: [r: number, y: number][], sides: number, tint: V, wraps = 1) {
    const base = this.pos.length / 3, L = [0]; for (let j = 1; j < rings.length; j++) L.push(L[j - 1] + Math.hypot(rings[j][0] - rings[j - 1][0], rings[j][1] - rings[j - 1][1]));
    rings.forEach(([r, y], j) => {
      const a = rings[Math.max(0, j - 1)], b = rings[Math.min(rings.length - 1, j + 1)], slope = (a[0] - b[0]) / Math.max(0.05, a[1] - b[1]);
      for (let i = 0; i <= sides; i++) { const h = (i / sides) * Math.PI * 2, n = norm([Math.sin(h), -slope, Math.cos(h)]), p: V = [Math.sin(h) * r, y, Math.cos(h) * r], u = ((i / sides) * wraps) % 1.0001; this.put(p, n, inPalm(cell, u, L[j] / L[rings.length - 1]), tint, this.light(p, n, 0.18)); }
    });
    for (let j = 0; j + 1 < rings.length; j++) for (let i = 0; i < sides; i++) { const a = base + j * (sides + 1) + i, d = a + sides + 1; this.idx.push(a, d, a + 1, a + 1, d, d + 1); }
  }

  /** Tarjeta de cuatro esquinas (en el orden de la imagen: arriba izquierda, arriba derecha, abajo derecha, abajo izquierda). */
  card(q: [V, V, V, V], n: V, uv: [number, number][], cell: Cell, tint: V) {
    const id = q.map((p, i) => this.put(p, n, inPalm(cell, uv[i][0], uv[i][1]), tint, this.light(p, n))); this.idx.push(id[0], id[3], id[2], id[0], id[2], id[1]);
  }
}
const ALL: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** Las hojas de una palmera de pluma, de las más viejas, que cuelgan, a las jóvenes del centro, casi derechas. */
function fronds(kind: 'date' | 'canary'): Frond[] {
  const D = kind === 'date', n = D ? 46 : 70, r = mulberry(D ? 5 : 8), out: Frond[] = [];
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n, az = i * GOLD + 0.5 * (r() - 0.5), rad = D ? 0.17 - 0.09 * u : 0.36 - 0.26 * u, pitch = ((D ? -40 + 124 * u ** 0.85 : -50 + 132 * u ** 0.78) + 16 * (r() - 0.5)) * RAD, l = 0.90 + 0.22 * r(), old = Math.max(0, 1 - u / 0.22);
    const young = u > (D ? 0.94 : 0.96), dead = i < (D ? 2 : 4);
    out.push({
      cell: young ? 'spear' : dead ? 'dead' : kind, at: [Math.sin(az) * rad, D ? -0.52 * (1 - u) + 0.14 * u : -0.38 * (1 - u) + 0.22 * u, Math.cos(az) * rad], az, pitch,
      bend: Math.min(((D ? 100 - 54 * u * u : 104 - 52 * u * u) * (0.78 + 0.42 * r())) * RAD, pitch + 86 * RAD), yaw: 0.6 * (r() - 0.5), len: (D ? 3.9 : 4.1) * (0.85 + 0.22 * r()) * (young ? 0.62 : dead ? 0.8 : 1), half: D ? 0.43 : 0.47,
      roll: 0.5 * (r() - 0.5), twist: (D ? 1.8 : 1.2) * (r() - 0.5), vee: D ? [0.30 + 0.35 * u, 0.05 + 0.30 * u] : [0.05 + 0.50 * u, -0.20 + 0.45 * u], tint: D ? [l * (0.84 + 0.12 * old), l * 0.74, l * (0.86 - 0.14 * old)] : [l * (0.82 + 0.14 * old), l * 0.77, l * (0.78 - 0.14 * old)],
    });
  }
  return out;
}

/** Hoja de abanico: el pecíolo y, en su punta, la lámina. */
interface Fan { at: V; az: number; pitch: number; stalk: number; sag: number; R: number; tip: number; droop: number; fold: number; cell: Cell; tint: V; roll: number }
const FAN_SPAN = 1.56, FAN_HUB = 0.20, FAN_R = 0.76, FAN_OPEN = 2.45;                // los de tools/make_palm_textures.py
function fans(): Fan[] {
  const n = 32, r = mulberry(11), out: Fan[] = [];
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n, az = i * GOLD + 0.45 * (r() - 0.5), l = 0.92 + 0.20 * r(), old = Math.max(0, 1 - u / 0.4), pitch = (-52 + 136 * u ** 0.80 + 22 * (r() - 0.5)) * RAD;
    out.push({
      at: [Math.sin(az) * (0.16 - 0.10 * u), -0.40 * (1 - u) + 0.10 * u, Math.cos(az) * (0.16 - 0.10 * u)], az, pitch, stalk: (1.42 - 0.30 * u) * (0.74 + 0.46 * r()), sag: (12 + 16 * (1 - u)) * RAD, R: 0.74 * (0.84 + 0.28 * r()) * (u > 0.93 ? 0.7 : 1),
      tip: pitch - (24 + 34 * (1 - u) + 26 * (r() - 0.5)) * RAD, droop: 0.26 + 0.56 * (1 - u) * (0.6 + 0.8 * r()), fold: (4 + 44 * u * u + 14 * (r() - 0.5)) * RAD, cell: u < 0.34 && r() < 0.75 ? 'fanold' : 'fan', tint: [l * (0.72 + 0.16 * old), l * 0.64, l * (0.68 - 0.10 * old)], roll: 1.1 * (r() - 0.5),
    });
  }
  return out;
}
const dirOf = (az: number, a: number): V => [Math.sin(az) * Math.cos(a), Math.sin(a), Math.cos(az) * Math.cos(a)];
const hubOf = (f: Fan): V => add(add(f.at, dirOf(f.az, f.pitch), f.stalk * 0.5), dirOf(f.az, f.pitch - f.sag), f.stalk * 0.5);

function fanLeaf(m: Crown, f: Fan, far: boolean, wide = 1) {
  const hub = hubOf(f), mid = add(f.at, dirOf(f.az, f.pitch), f.stalk * 0.5), T = dirOf(f.az, f.tip), S0: V = [Math.cos(f.az), 0, -Math.sin(f.az)], U0: V = [T[1] * S0[2] - T[2] * S0[1], T[2] * S0[0] - T[0] * S0[2], T[0] * S0[1] - T[1] * S0[0]];
  const c = Math.cos(f.roll), q = Math.sin(f.roll), S = add([S0[0] * c, S0[1] * c, S0[2] * c], U0, q), U = add([U0[0] * c, U0[1] * c, U0[2] * c], S0, -q), pts = far ? [f.at, hub] : [f.at, mid, hub];
  for (const [a, b] of far ? [[S, U]] : [[S, U], [U, S]]) for (let i = 0; i + 1 < pts.length; i++) {                       // pecíolo: dos tiras en cruz
    const w0 = 0.022 - 0.008 * (i / (pts.length - 1)), w1 = 0.022 - 0.008 * ((i + 1) / (pts.length - 1)), v0 = i / (pts.length - 1), v1 = (i + 1) / (pts.length - 1);
    m.card([add(pts[i], a, -w0), add(pts[i], a, w0), add(pts[i + 1], a, w1), add(pts[i + 1], a, -w1)], m.soft(b, pts[i]), [[0.2, v0], [0.8, v0], [0.8, v1], [0.2, v1]], 'stem', [0.85, 0.85, 0.85]);
  }
  const N = far ? 4 : 6, rings = far ? [1] : [0.55, 1], over = 1 / Math.cos(FAN_OPEN / N) * (far ? 0.94 : 1), cf = Math.cos(f.fold), sf = Math.sin(f.fold), o = m.light(add(hub, T, 0.35 * f.R), U), ids: number[][] = [];
  const at = (a: number, k: number): [V, V, [number, number]] => {                     // punto de la lámina: ángulo desde el eje y fracción del radio
    const rr = k * FAN_R * over * (1 - 0.30 * (Math.abs(a) / FAN_OPEN) ** 2.2), x = Math.max(-0.77, Math.min(0.77, Math.sin(a) * rr)), y = Math.max(-0.97, Math.min(0.57, -Math.cos(a) * rr)), sc = (f.R * wide) / FAN_R, g = Math.sign(a);
    const p = add(add(add(hub, S, x * sc * cf), U, Math.abs(x) * sc * sf), T, -y * sc); p[1] -= f.droop * f.R * k ** 2.6;
    return [p, m.soft(norm(add([U[0] * cf, U[1] * cf, U[2] * cf], S, -g * sf)), p), [(FAN_SPAN / 2 + x) / FAN_SPAN, (FAN_SPAN / 2 + FAN_HUB + y) / FAN_SPAN]];
  };
  for (let j = 0; j <= N; j++) { const a = -FAN_OPEN + (2 * FAN_OPEN * j) / N; ids.push([0, ...rings].map((k) => { const [p, n, uv] = at(a, k); return m.put(p, n, inPalm(f.cell, uv[0], uv[1]), f.tint, o); })); }
  for (let j = 0; j < N; j++) for (let k = 0; k < rings.length; k++) { if (k) m.idx.push(ids[j][k], ids[j][k + 1], ids[j + 1][k + 1], ids[j][k], ids[j + 1][k + 1], ids[j + 1][k]); else m.idx.push(ids[j][0], ids[j][1], ids[j + 1][1]); }
}

/** Copa con el origen en la punta del tronco. `far`: la misma, con la mitad de hojas, algo más anchas. */
export function makePalmCrown(kind: PalmKind, far = false): THREE.BufferGeometry {
  const r = mulberry(23), W: V = [1, 1, 1];
  if (kind === 'fan') {
    const all = fans(), m = new Crown(new Float32Array([...all.flatMap((f) => [...add(hubOf(f), dirOf(f.az, f.tip), 0.3 * f.R), 0.55, 1.10]), 0, -0.15, 0, 0.30, 3, 0, -0.8, 0, 0.36, 3])), n = far ? 16 : all.length;
    for (let i = 0; i < n; i++) fanLeaf(m, all[far ? Math.floor(((i + 0.5) / n) * all.length) : i], far, far ? 1.28 : 1);
    m.core('thatch', far ? [[0.10, 0.08], [0.34, -0.45], [0.20, -1.45]] : [[0.06, 0.12], [0.24, -0.12], [0.33, -0.50], [0.30, -1.00], [0.19, -1.55]], far ? 5 : 9, [0.92, 0.88, 0.82], 2);
    const D = far ? 7 : 22;                                                          // barba: abanicos secos que cuelgan pegados al tronco, revueltos
    for (let i = 0; i < D; i++) {
      const a = i * GOLD + 0.5 * r(), tier = i % 3, y0 = 0.02 - 0.26 * tier - 0.10 * r(), L = (1.30 + 0.30 * r()) * (far ? 1.1 : 1), w = (far ? 0.62 : 0.44) * (0.85 + 0.3 * r()), out = 0.16 + 0.34 * r() - 0.05 * tier, tw = a + 1.3 * (r() - 0.5), d: V = [Math.sin(a), 0, Math.cos(a)], s: V = [Math.cos(tw), 0, -Math.sin(tw)], l = 0.86 + 0.32 * r();
      const P = [add([d[0] * 0.13, y0, d[2] * 0.13], UP, 0), add([d[0] * (0.24 + 0.55 * out), y0 - 0.48 * L, d[2] * (0.24 + 0.55 * out)], UP, 0), [d[0] * (0.22 + out), y0 - L, d[2] * (0.22 + out)] as V], n2 = norm(add(d, UP, 0.25));
      const cards = far ? [[0, 2]] : [[0, 1], [1, 2]]; for (const [i0, i1] of cards) m.card([add(P[i0], s, -w * (i0 ? 1 : 0.7)), add(P[i0], s, w * (i0 ? 1 : 0.7)), add(P[i1], s, w), add(P[i1], s, -w)], n2, [[i0 ? 0 : 0.15, i0 * 0.48], [i0 ? 1 : 0.85, i0 * 0.48], [1, i1 === 2 ? 1 : 0.48], [0, i1 === 2 ? 1 : 0.48]], 'fandead', [l * 1.05, l, l * 0.92]);
    }
    return m.build(true);
  }
  const all = fronds(kind), D = kind === 'date', m = new Crown(shadeBalls(all, D ? 0.42 : 0.46, D ? 1.15 : 0.80, D ? [0, -0.3, 0, 0.26, 4] : [0, -0.2, 0, 0.48, 4])), n = far ? (D ? 25 : 35) : all.length;
  for (let i = 0; i < n; i++) { const f = all[far ? Math.floor(((i + 0.5) / n) * all.length) : i]; m.frond(far && f.cell === 'dead' ? { ...f, cell: kind } : f, far ? 3 : 6, far ? 1.5 : 1); }
  if (D) m.core('boots', far ? [[0.06, 0.26], [0.25, -0.30], [0.18, -1.10]] : [[0.05, 0.30], [0.17, 0.04], [0.25, -0.28], [0.235, -0.62], [0.185, -1.15]], far ? 5 : 9, W);
  else m.core('boots', far ? [[0.10, 0.30], [0.50, -0.22], [0.34, -1.05]] : [[0.08, 0.34], [0.32, 0.12], [0.49, -0.16], [0.50, -0.48], [0.42, -0.82], [0.34, -1.10]], far ? 6 : 11, W, 2);
  if (D && !far) for (let i = 0; i < 3; i++) {                                       // racimos de dátiles, colgando del cogollo
    const a = 0.7 + i * 2.094 + 0.8 * r(), s = 0.60 + 0.20 * r(), y = 0.02 - 0.16 * r(), d: V = [Math.sin(a), 0, Math.cos(a)], p0: V = [d[0] * 0.10, y, d[2] * 0.10], e = add(p0, d, 1.05 * s), q: V = [d[2], 0, -d[0]], l = 0.72 + 0.2 * r(), t: V = [l * 0.80, l * 0.92, l * 1.05];
    const dn = (p: V): V => [p[0], p[1] - 1.05 * s, p[2]]; m.card([p0, e, dn(e), dn(p0)], norm(add(q, d, 0.8)), ALL, 'fruit', t);
    const c0 = add(p0, d, 0.62 * s), L = add(c0, q, -0.42 * s), R = add(c0, q, 0.42 * s); m.card([[L[0], y - 0.30 * s, L[2]], [R[0], y - 0.30 * s, R[2]], dn(R), dn(L)], norm(add(d, UP, 0.2)), [[0.2, 0.28], [1, 0.28], [1, 1], [0.2, 1]], 'fruit', t);
  }
  return m.build(true);
}

/** Atlas de emergencia mientras llega el bueno: cada casilla, una mancha de su color. */
function sketch(): HTMLCanvasElement {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c = cv.getContext('2d')!, col: Record<Cell, string> = { date: '#6f7d54', canary: '#58702f', fan: '#6a8238', fanold: '#87844a', fandead: '#8a6f50', fruit: '#b0702a', dead: '#8a7050', spear: '#8f9a58', boots: '#7a6248', thatch: '#80633f', stem: '#828040' };
  for (const [k, [x, y, w, h]] of Object.entries(CELLS)) { const solid = x >= 512 && y >= 768, a = solid ? 0 : w > h ? 0.28 : 0.2; c.fillStyle = col[k as Cell]; c.fillRect(x / 8, (y + h * a) / 8, w / 8, (h * (1 - 2 * a)) / 8); }
  return cv;
}

/** Materiales, texturas y mallas de las palmeras de una escena. */
export class PalmTrees {
  readonly leafMat: THREE.MeshStandardMaterial;
  readonly barkMat: THREE.MeshStandardMaterial;
  private readonly soft = { value: 0 };
  private readonly geos = new Map<PalmKind, PalmGeo>();

  constructor() {
    const leaves = new THREE.CanvasTexture(sketch()); leaves.colorSpace = THREE.SRGBColorSpace; leaves.flipY = false; leaves.anisotropy = 2;
    this.leafMat = leafMaterial(leaves, this.soft, [3.6, 0.30, 0], 0.7, [0, 0.07]); this.barkMat = woodMaterial([118, 102, 84]);
  }

  async load(base: string, version: string): Promise<void> {
    const get = async (name: string) => (await fetch(`${base}world/trees/${name}?v=${version}`)).blob();
    const [lv, wood] = await Promise.all([get('palms.webp').then(leafLevels), get('palmbark.webp').then((f) => createImageBitmap(f, RAW))]);
    swapLeaves(this.leafMat.map!, lv); this.barkMat.map!.dispose(); this.barkMat.map = woodTexture(wood);
  }

  setSoft(on: boolean) { this.soft.value = on ? 1 : 0; soften(this.leafMat, on); }

  geo(kind: PalmKind): PalmGeo {
    let g = this.geos.get(kind);
    if (!g) this.geos.set(kind, g = { trunk: makeTrunk(kind), crown: makePalmCrown(kind), trunkLo: makeTrunk(kind, true), crownLo: makePalmCrown(kind, true) });
    return g;
  }

  dispose() {
    this.geos.forEach((g) => Object.values(g).forEach((x) => x.dispose())); this.geos.clear();
    for (const m of [this.leafMat, this.barkMat]) { m.map?.dispose(); m.dispose(); }
  }
}
