import * as THREE from 'three';
import type { TreeSpecies } from './foliage';
import { add, BARK_LIGHT, BARK_W, barkUv, KINDS, Mesher, mulberry, tube, type V } from './trees';

/**
 * Árboles monumentales del catálogo municipal: los ficus centenarios de Canalejas, Gabriel Miró y Benalúa, y los olmos, grevilleas, olivos y pinos protegidos.
 * Cada uno se hace a medida, con la copa, la altura y el grosor de tronco que dice el catálogo: raíces en contrafuerte, tronco acanalado, ramas maestras que se abren hasta cada
 * parte de la copa y una cúpula de copas de tamaño natural (ampliar una copa normal daría hojas de un metro).
 */
export interface BigKind {
  /** de qué especie son las hojas y la corteza */
  sp: TreeSpecies;
  /** alto de la copa, en fracción de la altura */
  depth: number;
  /** ancho de cada copa de la cúpula (m) y, como mucho, en fracción de toda la copa */
  unit: number;
  share?: number;
  /** a qué altura de la copa está lo más ancho (0 abajo, 1 arriba), y forma: 2 redonda, menos de 2 puntiaguda */
  wide: number;
  dome: number;
  /** dónde se abre el tronco, en fracción de la altura libre bajo la copa */
  fork: number;
  /** raíces en contrafuerte; cuánto se acanala y se retuerce el tronco; cuánto se inclina (fracción de la altura) */
  roots: number;
  flute: number;
  twist: number;
  lean: number;
  tint: V;
}
/** Mismo orden que MON_CODES en tools/build_tiles.py. */
export const BIG: BigKind[] = [
  { sp: 'ficus', depth: 0.68, unit: 12, wide: 0.28, dome: 2, fork: 0.55, roots: 8, flute: 0.07, twist: 0.2, lean: 0.01, tint: [1.10, 1.15, 1.10] },            // Ficus macrophylla: copa enorme, baja y achatada
  { sp: 'ficus', depth: 0.72, unit: 10, wide: 0.32, dome: 2, fork: 0.55, roots: 6, flute: 0.12, twist: 0.4, lean: 0.02, tint: [1.2, 1.28, 1.12] },             // Ficus microcarpa: densa y redondeada, verde más vivo
  { sp: 'comun', depth: 0.72, unit: 7, wide: 0.42, dome: 2, fork: 0.80, roots: 5, flute: 0.04, twist: 0.1, lean: 0.02, tint: [0.92, 1.0, 0.92] },              // olmo (Ulmus minor)
  { sp: 'comun', depth: 0.78, unit: 6, wide: 0.22, dome: 1.35, fork: 1.0, roots: 0, flute: 0.03, twist: 0, lean: 0.01, tint: [0.84, 0.90, 0.92] },             // grevillea: alta y en punta, verde grisáceo
  { sp: 'olivo', depth: 0.66, unit: 7, wide: 0.38, dome: 2, fork: 0.80, roots: 5, flute: 0.16, twist: 2.2, lean: 0.05, tint: [1, 1, 1] },                      // olivo: tronco grueso y retorcido
  { sp: 'pino', depth: 0.38, unit: 8, share: 0.8, wide: 0.45, dome: 2, fork: 0.94, roots: 0, flute: 0.03, twist: 0, lean: 0.05, tint: [1, 1, 1] },                         // pino carrasco
];

/** Árbol del catálogo: copa (m), altura (m) y diámetro del tronco (m), con el pie en (x, y, z). */
export interface BigTree { x: number; y: number; z: number; crown: number; h: number; trunk: number }
export interface Puff { c: V; s: V; turn: number; tone: number }
/** Medidas de la copa suelta de una especie. */
export interface Unit { w: number; h: number; mid: number }

/** Radio de la copa a la altura `t` (0 abajo, 1 arriba), de 0 a 1. */
export const outline = (k: BigKind, t: number) => (t < k.wide ? 1 - 0.22 * ((k.wide - t) / k.wide) ** 2 : Math.max(0, 1 - ((t - k.wide) / (1 - k.wide)) ** k.dome) ** (1 / k.dome));

/** Reparte las copas de tamaño natural por la cúpula, en pisos: respetan el ancho y la altura del árbol. Coordenadas desde el pie. */
export function puffs(k: BigKind, u: Unit, t: BigTree, r: () => number): { list: Puff[]; ring: number } {
  const R = t.crown / 2, Hc = t.h * k.depth, yb = t.h - Hc, one = t.crown <= u.w * 1.5 && Hc <= u.h * (t.crown / u.w) * 1.4, w = one ? t.crown : Math.min(t.crown * (k.share ?? 0.62), Math.max(k.unit, t.crown * 0.36)), s = w / u.w;
  const natural = u.h * s, floors = one ? 1 : Math.max(1, Math.round((Hc - natural * 0.4) / (natural * 0.66)));
  const sy = Math.min(1.35, Math.max(0.7, floors > 1 ? 1 : Hc / natural)) * s, h = u.h * sy, list: Puff[] = [];
  const put = (rr: number, a: number, y: number, tone: number, fit = 1) => {
    const v = one ? 1 : 0.94 + 0.12 * r();
    list.push({ c: [Math.cos(a) * rr, y - u.mid * sy * v, Math.sin(a) * rr], s: [s * v * fit, sy * v, s * v * fit], turn: r() * Math.PI * 2, tone: tone * (0.93 + 0.14 * r()) });
  };
  let ring = 0;
  if (one) { put(0, 0, t.h - h / 2, 1); return { list, ring: 1 }; }
  for (let f = 0; f < floors; f++) {
    const y = yb + h / 2 + (floors > 1 ? (f / (floors - 1)) * (Hc - h) : 0), q = (y - yb) / Hc, rr = R * outline(k, q) - w * 0.47, a0 = r() * 6.28, tone = 0.88 + 0.14 * q;
    if (rr > w * 0.28) { const n = Math.max(3, Math.round((2 * Math.PI * rr) / (w * 0.76))); for (let i = 0; i < n; i++) put(rr * (0.95 + 0.08 * r()), a0 + ((i + 0.25 * (r() - 0.5)) / n) * Math.PI * 2, y + (r() - 0.5) * 0.12 * h, tone); }
    else put((r() - 0.5) * w * 0.12, 0, y, tone, Math.min(1.3, Math.max(0.6, (2 * R * outline(k, q)) / w)));      // no cabe un anillo: una sola copa, del ancho que toca
    if (!f) ring = list.length;
    if (f === floors - 1 && rr > w * 0.28) {                                       // tapa la cúpula por arriba
      if (rr > w * 1.15) { const n = Math.max(3, Math.round((Math.PI * rr) / (w * 0.8))); for (let i = 0; i < n; i++) put(rr * 0.5, a0 + ((i + 0.5) / n) * Math.PI * 2, t.h - h * 0.56, 1); }
      put(0, 0, t.h - h / 2, 1.02);
    }
  }
  return { list, ring };
}

const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const bezier = (a: V, c: V, b: V) => (t: number): V => mix(mix(a, c, t), mix(c, b, t), t);

/** Tronco, raíces y ramas de un árbol, con el pie en `t`. `ground(x, z)`: altura del terreno. */
export function wood(m: Mesher, k: BigKind, t: BigTree, list: Puff[], ring: number, seed: number, far: boolean, ground: (x: number, z: number) => number) {
  const kind = KINDS[k.sp], r = mulberry(seed), o: V = [t.x, t.y, t.z], R0 = t.trunk / 2, uv = barkUv(kind.bark), one = list.length === 1, TAU = Math.PI * 2;
  const tip = (p: Puff): V => [p.c[0], p.c[1] + (kind.trunk.h - kind.crownY - 0.2) * p.s[1], p.c[2]];                                  // de ahí salen las ramas de cada copa
  const low = Math.min(...list.map((p) => tip(p)[1])), H = one ? Math.max(0.6, low + 0.3) : Math.max(1.3, Math.min(low - 0.4, t.h * (1 - k.depth) * k.fork));
  const la = r() * TAU, lean: V = one ? [list[0].c[0], 0, list[0].c[2]] : [Math.cos(la) * k.lean * t.h, 0, Math.sin(la) * k.lean * t.h];
  const top = R0 * (one ? 0.78 : 0.84), wraps = (rr: number) => (far ? 1 : Math.max(1, Math.round((TAU * rr) / BARK_W)));
  const grey = (v: number): V => { const w = v * BARK_LIGHT[kind.bark]; return [w, w, w]; }, dim = (y: number) => Math.max(0.5, 1 - 0.5 * Math.max(0, (y - H * 0.35) / (H * 0.9)));     // penumbra bajo la copa

  // tronco: se ensancha en el arranque, con contrafuertes, y acaba en un muñón redondeado del que salen las ramas
  const roots = Array.from({ length: far ? 0 : k.roots }, (_, i) => ({ a: ((i + 0.5 * (r() - 0.5)) / k.roots) * TAU, big: 0.55 + 0.75 * r(), wide: 0.17 + 0.09 * r(), tall: (0.5 + 0.6 * r()) * Math.max(0.5, R0) }));
  const over = top * 0.55, full = H + over, warp = (q: number) => (q < 0.5 ? 1.2 * q * q + 0.1 * q : 0.35 + (q - 0.5) * 1.3);                 // más anillos donde más cambia
  const foot0 = Array.from({ length: 8 }, (_, i) => ground(o[0] + Math.cos((i / 8) * TAU) * R0 * 2.2, o[2] + Math.sin((i / 8) * TAU) * R0 * 2.2) - o[1]), sink = Math.max(-1.5, Math.min(0, ...foot0)) - 0.15;      // en cuesta, el pie baja hasta el lado más hondo
  const at = (q: number) => {
    const y = sink + (full - sink) * warp(q), f = Math.max(0, y) / H, cap = Math.sqrt(Math.max(0.0004, 1 - Math.max(0, (y - H * 0.98) / (full - H * 0.98)) ** 2));
    return { p: [o[0] + lean[0] * f * f, o[1] + y, o[2] + lean[2] * f * f] as V, r: (R0 + (top - R0) * Math.min(1, f)) * (1 + 0.22 * Math.exp(-Math.max(0, y) / 0.35)) * cap };
  };
  const bulge = (a: number, q: number) => {
    const y = Math.max(0, sink + (full - sink) * warp(q)); let v = 1 + k.flute * (Math.sin(a * 5 + y * k.twist + seed) * 0.6 + Math.sin(a * 9 - y * k.twist * 1.4) * 0.4);
    for (const b of roots) { const d = Math.atan2(Math.sin(a - b.a), Math.cos(a - b.a)) / b.wide; v += b.big * Math.exp(-d * d - (y / b.tall) ** 1.3); }
    return v;
  };
  const foot = (a: number, y: number) => { let v = 0; for (const b of roots) { const d = Math.atan2(Math.sin(a - b.a), Math.cos(a - b.a)) / b.wide; v = Math.max(v, Math.exp(-d * d)); } return 1 - (roots.length ? 0.45 * (1 - v) : 0.2) * Math.exp(-Math.max(0, y) / 0.7); };
  tube(m, at, far ? 6 : Math.max(10, k.roots * 4), far ? 3 : 11, uv, wraps(R0), (a, _, p) => grey(dim(p[1] - o[1]) * foot(a, p[1] - o[1])), far ? undefined : bulge);

  for (const b of roots) {                                                          // raíces que se hunden en la tierra siguiendo el terreno
    const L = R0 * (1.4 + 1.6 * b.big * r()) + 0.3, bend = (r() - 0.5) * 0.7, r1 = R0 * 0.20 * b.big + 0.03;
    const path = (q: number) => { const d = R0 * 0.9 + L * q, a = b.a + bend * q * q, x = Math.cos(a) * d, z = Math.sin(a) * d; return { p: [o[0] + x, ground(o[0] + x, o[2] + z) + b.tall * 0.42 * (1 - q) ** 2 - r1 * (0.15 + 0.8 * q), o[2] + z] as V, r: r1 * (1 - 0.72 * q) }; };
    tube(m, path, 5, 4, uv, 1, (_, q) => grey(0.72 + 0.2 * q));
  }
  if (one) return;

  // ramas maestras: una por cada copa del piso de abajo; las de arriba salen de la maestra más cercana
  const T: V = [lean[0], H - top * 0.25, lean[2]], main: { a: number; at: (q: number) => V; r: number }[] = [], r0 = top * (ring > 1 ? Math.sqrt(1.15 / Math.max(3, ring)) : 1), rEnd = (p: Puff) => kind.trunk.r0 * 0.5 * p.s[0];
  const branch = (from: V, to: V, ctrl: V, ra: number, rb: number, sides: number, rings: number) => {
    const c = bezier(from, ctrl, to), size = Math.max(ra, rb); if (far && size < 0.09) return c;
    tube(m, (q) => ({ p: add(o, c(q)), r: ra + (Math.min(ra, rb) - ra) * q }), far ? 3 : sides, far ? 2 : rings, uv, wraps(size * 0.8), (_, q) => grey(0.85 - 0.25 * q)); return c;
  };
  list.forEach((p, i) => {
    const e = tip(p), d = Math.hypot(e[0], e[2]), a = Math.atan2(e[2], e[0]);
    if (i < ring && d > 0.5) {
      const s: V = [T[0] + Math.cos(a) * top * 0.35, T[1] + (r() - 0.5) * top * 0.8, T[2] + Math.sin(a) * top * 0.35], up = e[1] - s[1];
      const c: V = [s[0] + (e[0] - s[0]) * 0.45 + (r() - 0.5) * d * 0.16, s[1] + up * (0.55 + 0.4 * r()), s[2] + (e[2] - s[2]) * 0.45 + (r() - 0.5) * d * 0.16];
      main.push({ a, at: branch(s, e, c, r0 * (0.85 + 0.3 * r()), Math.max(rEnd(p), r0 * 0.4), 8, 6), r: r0 });
    } else {
      let from: V = [T[0], T[1] + top * 0.2, T[2]], ra = r0 * 0.9;
      if (main.length && d > 1) {
        const b = main.reduce((q, w) => (Math.cos(w.a - a) > Math.cos(q.a - a) ? w : q)), q = 0.22 + 0.3 * r(); from = b.at(q); ra = b.r * (1 - 0.6 * q) * 0.72;
      }
      const c: V = [from[0] + (e[0] - from[0]) * 0.55, from[1] + (e[1] - from[1]) * 0.35, from[2] + (e[2] - from[2]) * 0.55]; branch(from, e, c, ra, Math.max(rEnd(p), ra * 0.4), 6, 5);
    }
  });
}

/** Medidas de una copa suelta, para repartirlas. */
export function unitOf(crown: THREE.BufferGeometry): Unit {
  crown.computeBoundingBox(); const b = crown.boundingBox!;
  return { w: Math.max(b.max.x - b.min.x, b.max.z - b.min.z) * 0.94, h: (b.max.y - b.min.y) * 0.94, mid: (b.max.y + b.min.y) / 2 };
}
