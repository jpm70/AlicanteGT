import * as THREE from 'three';
import { ABOVE, balconyGroups, codes, DEPTHS, EDGE, HIGH, levelOf, lookOf, NEXT_L, NEXT_R, pack5, PLANTS, THICK, type Balconies, type Group, type Look } from './balconies';
import names from './shopnames.json';

/**
 * Plantas bajas. El generador repetía la misma tienda cada 3,2 m, empezaba a contar en una esquina cualquiera (las ventanas salían partidas al doblarla) y, en cuesta,
 * ponía todos los locales a la altura del punto más alto de la acera: escaparates a metro y medio del suelo, sin puerta posible.
 * Al cargar la tesela se juntan las caras seguidas de cada fachada, se reparten en tramos enteros y se escribe una ficha por tramo: qué hay (tienda, portal, garaje, ventana…),
 * a qué altura está su acera, dónde va la puerta, colores y rótulo. El sombreador (walls.ts) solo lee la ficha. Donde OSM tiene un comercio, el local es de ese tipo.
 */

/** Ancho nominal de un tramo y alto de una planta, en metros (los del generador). */
export const BAY = 3.2, FLOOR = 3.1;
/** Fichas por fila de la textura y texeles por ficha: cuatro para la planta baja y uno para los balcones de encima. */
export const PER_ROW = 256, TEXELS = 5;
/** Bytes de una fila de la tabla de tramos. Se reserva siempre por filas enteras: si a la última le falta un trozo, la gráfica rechaza la textura completa y la zona se queda sin comercios ni portales, y sus balcones sin sombra. */
export const ROW_BYTES = PER_ROW * TEXELS * 4;
/** Las primeras fichas son comunes: patios y fachadas que no dan a la calle. */
export const COMMON = 256;
/** Las fachadas que usan las comunes las repiten cada tantos tramos. */
export const COMMON_SPAN = 96;
/** Una fachada da a la calle si hay acera, calzada o plaza a alguna de estas distancias (m): las hay retranqueadas. */
const REACH = [1.5, 3, 5.5, 8];
/** Para los balcones basta con tener la calle más lejos y nada en medio: los bloques de playa y los que tienen jardín delante (m). */
const VISTA = [12, 17, 23, 30];
/** Un portal por escalera: como poco, a estos tramos del anterior. */
const STAIR = 7;
/** Fachadas de menos de esto: paño liso, sin ventanas. */
const MIN_RUN = 1.9;
/** Lo que levanta la acera sobre el terreno, y lo que baja la fachada por debajo del terreno. */
export const WALK = 0.12;
const SUNK = 0.4;
/** Paredes que se pisan: con menos de TIE metros entre ellas parpadean; la que pierde se da por hundida hasta quedar GAP metros detrás, y nunca más de SINK. */
const TIE = 0.02, GAP = 0.04;
export const SINK = 0.25;
/** Alto del rótulo de un local. (Los reales llevan además un marco de 11 cm.) */
export const BAND_H = 0.56;
/** Alto del cristal de un local cuya acera queda `drop` metros por debajo de la planta baja del edificio: en cuesta sobra pared y el escaparate crece algo. Lo mismo calcula walls.ts. */
export function glassTop(drop: number) {
  const zone = FLOOR * (1 - Math.floor(Math.max(drop, 0) / FLOOR + 0.02)) + drop;
  return 2.42 + Math.min(0.7, Math.max(0, (zone - FLOOR) * 0.4));
}

/** Qué hay en un tramo: 0-10 es la celda del atlas (facades.ts, fila de plantas bajas); de SHOP en adelante lo dibuja el sombreador. */
export const WOOD_DOOR = 0, GLASS_DOOR = 1, IRON_DOOR = 2, ARCH_DOOR = 3, GARAGE = 4, ROLLER = 5, GRILLE = 6, BLIND = 7, SERVICE = 8, METERS = 9, VENTS = 10, SHOP = 16, SHUT = 17, VACANT = 18, PLAIN = 19;

/** Interiores de local (columna del atlas de tiendas). La letra es la de shops.json, el tipo de cada rótulo real. */
export const ROOMS = ['bar', 'restaurante', 'cafeteria', 'panaderia', 'alimentacion', 'fruteria', 'farmacia', 'ropa', 'zapateria', 'libreria', 'peluqueria', 'oficina', 'clinica', 'bazar', 'moviles', 'muebles', 'flores', 'lavanderia', 'taller', 'portal', 'vivienda'] as const;
export type Room = (typeof ROOMS)[number];
const LETTERS = 'abcdefghijklmnopqrst';
/** Rótulo de un edificio público (colegio, hospital, iglesia, comisaría…), letra «z»: el edificio entero va sin tiendas. */
export const CIVIC = -2;
export const roomOf = (letter: string) => (letter === 'z' ? CIVIC : LETTERS.indexOf(letter));

/** Cuánto sale cada tipo entre los locales inventados (las farmacias, solo las reales) y qué hace de noche: probabilidad de seguir abierto y de bajar la persiana. El resto cierra y deja encendido el escaparate. */
const MIX: Record<Room, [number, number, number]> = {
  bar: [13, 0.95, 0], restaurante: [9, 0.95, 0], cafeteria: [8, 0.7, 0.2], panaderia: [6, 0.25, 0.45], alimentacion: [8, 0.75, 0.2], fruteria: [5, 0.4, 0.5], farmacia: [0, 0.8, 0], ropa: [9, 0.35, 0.2],
  zapateria: [4, 0.3, 0.25], libreria: [6, 0.25, 0.4], peluqueria: [9, 0.3, 0.35], oficina: [11, 0.15, 0.25], clinica: [6, 0.15, 0.3], bazar: [7, 0.6, 0.35], moviles: [4, 0.4, 0.35], muebles: [5, 0.3, 0.1],
  flores: [3, 0.25, 0.5], lavanderia: [3, 0.9, 0], taller: [2, 0.05, 0.9], portal: [0, 1, 0], vivienda: [0, 1, 0],
};
const MIX_SUM = ROOMS.reduce((s, r) => s + MIX[r][0], 0);
/** Locales de luz cálida; los demás, blanca. */
const WARM = new Set<Room>(['bar', 'restaurante', 'cafeteria', 'panaderia', 'ropa', 'zapateria', 'libreria', 'muebles', 'flores']);
/** Tipos que suelen sacar toldo. */
const AWNED = new Set<Room>(['bar', 'restaurante', 'cafeteria', 'panaderia', 'fruteria', 'ropa', 'flores', 'zapateria', 'farmacia', 'libreria']);

/** Fondos de rótulo por tipo (sRGB) y los comunes a todos. */
const BAND: Partial<Record<Room, number[]>> = {
  bar: [0x5a1f1a, 0x1c1d20, 0x23402f, 0x8a2a20, 0x3a2a1c], restaurante: [0x20262e, 0x6a2530, 0xe9e2d2, 0x2c4a3a, 0x9a3b22], cafeteria: [0x4a2f20, 0xe8dcc4, 0x7a4a2a, 0x2a3a3c], panaderia: [0x8a5a2a, 0xf0e3c6, 0x5a3418],
  alimentacion: [0x2f7a3a, 0xc23a26, 0xf2efe6, 0x1f5a8a, 0xe0a526], fruteria: [0x3b7d3a, 0xe0a526, 0xf2efe6], farmacia: [0x16734a, 0xf4f6f4], ropa: [0x1c1c1f, 0xf1ece2, 0x7a2c40, 0xb9a88c], zapateria: [0x3a2418, 0xefe7d8, 0x26384a],
  libreria: [0x24496a, 0xf0e8d4, 0x7a2c2a, 0x2a4a3a], peluqueria: [0x1d1d20, 0xf4f1ea, 0x8a3a5a, 0x2f6a6a], oficina: [0x1f4a7a, 0xf4f4f1, 0x2b2f36, 0xb5322c, 0x2f6a4a], clinica: [0x2a7f9a, 0xf4f7f8, 0x2f8a6a, 0xdfe6ea],
  bazar: [0xc23a26, 0xe0a526, 0x1f5a8a, 0xf2efe6], moviles: [0x23262b, 0xf2f3f4, 0x1f66a8, 0xd9772b], muebles: [0x3a3f45, 0xe9e2d6, 0x6a4a34], flores: [0x3b7d4f, 0xf4eef0, 0x8a3a6a], lavanderia: [0x2a7fb0, 0xf4f7f9, 0x1f4a7a], taller: [0x24496a, 0xc23a26, 0xe0a526],
};
/** Revestimientos del local: la mitad van con la pared del edificio (0). */
const CLAD = [0, 0, 0, 0, 0, 0, 0xcfc6b4, 0x4a4a4c, 0xe9e6df, 0xa9adb0, 0x6a4a34, 0x9a8f80, 0x2b2d31, 0xb8a78c];
/** Perfiles: negro, gris, aluminio, blanco, madera, rojo teja, verde. */
const FRAME = [0x1b1c1f, 0x1b1c1f, 0x3a3d42, 0x3a3d42, 0x9da2a6, 0x9da2a6, 0xe9e8e4, 0x6a4326, 0x7a2f22, 0x234a38];
/** Lonas de toldo: lisa o con la segunda franja. */
const CANVAS: [number, number][] = [[0xb8402f, 0xf0e8d8], [0x2f5a86, 0xeef0f2], [0x2f6a45, 0xf0ece0], [0xd8a23a, 0xf4eedd], [0x7a2f3c, 0x7a2f3c], [0xe9e0cc, 0xe9e0cc], [0x2b3036, 0x2b3036], [0xc7672c, 0xf3ead8], [0x9a8c74, 0x9a8c74]];

export interface ShopSign { x: number; z: number; y: number; w: number; room: number; verts: number[] }
/** Frente de un local: sus dos esquinas al pie de la fachada y hacia dónde mira. */
interface Front { ax: number; az: number; bx: number; bz: number; nx: number; nz: number }
/** `lit`: si de noche sigue abierto (la lona se ilumina por debajo). */
export interface Awning extends Front { y: number; colors: [number, number]; lit: boolean }
/** Luz que de noche sale del local a la acera. */
export interface Glow extends Front { power: number; warm: boolean }
/** Sitio nuevo de un rótulo real: su centro, hacia dónde miraba y mira (la fachada puede no ser recta) y cuánto se encoge para no salirse de su local. */
export interface SignMove { sign: number; x: number; y: number; z: number; from: [number, number]; to: [number, number]; size: number }
export interface Fronts { bays: Uint8Array; rows: number; count: number; awnings: Awning[]; glows: Glow[]; moves: SignMove[]; runs: number; /** Triángulos de paredes tapadas por otra, que ya no se dibujan. */ hidden: number; /** Caras hundidas para que no parpadeen con otra (atributo aSink). */ sunk: number; balconies: Balconies }
export interface StreetInfo {
  /** ¿Es calle, acera o plaza ese punto? */
  street(x: number, z: number): boolean;
  /** Lo mismo para los balcones, que sí necesitan saber qué hay más allá del borde de la tesela (`street` da por calle todo lo de fuera). */
  lane?: (x: number, z: number) => boolean;
  /** Altura del terreno. */
  ground(x: number, z: number): number;
  /** Portales con marco de piedra que ya trae la tesela (x, z seguidos). */
  portals: ArrayLike<number>;
  /** Rótulos de comercios reales. */
  signs: ShopSign[];
  /** ¿Tapa un edificio singular esta fachada (punto, hacia dónde mira y altura de la planta baja)? */
  covered?: (x: number, z: number, nx: number, nz: number, y: number) => boolean;
  /** false: sin balcones. */
  balconies?: boolean;
}

type Vec = { x: number; y: number; z: number };
const hash = (x: number, z: number) => { let h = Math.imul(Math.round(x * 8) | 0, 374761393) ^ Math.imul(Math.round(z * 8) | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; };
const mulberry = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const NAMES: number[][] = ROOMS.map((r) => (names as [string, string][]).flatMap(([k], i) => (k === r ? [i] : [])));

/** Una calle por su eje: hasta qué distancia de él cuenta (calzada y acera) y sus puntos. */
export type Lane = [reach: number, points: number[][]];
/** `street`, que solo conoce la tesela (esquina x0, z0; lados w, d), completada: lo de fuera es calle si lo dicen las calles de la propia tesela, que siguen más allá del borde. */
export function beyond(street: (x: number, z: number) => boolean, lanes: Lane[], x0: number, z0: number, w: number, d: number): (x: number, z: number) => boolean {
  const seg: number[] = [], M = 45, out = (x: number, z: number) => x < x0 || z < z0 || x >= x0 + w || z >= z0 + d;
  for (const [r, p] of lanes) for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i];
    if ((out(ax, az) || out(bx, bz) || out(ax - r, az - r) || out(ax + r, az + r) || out(bx - r, bz - r) || out(bx + r, bz + r)) && Math.max(ax, bx) > x0 - M && Math.min(ax, bx) < x0 + w + M && Math.max(az, bz) > z0 - M && Math.min(az, bz) < z0 + d + M) seg.push(ax, az, bx - ax, bz - az, r);
  }
  const S = 16, cells = new Map<number, number[]>(), cell = (a: number, b: number) => (a + 16384) * 32768 + b + 16384;      // por qué casillas de 16 m pasa cada calle: se pregunta miles de veces por zona
  for (let i = 0; i < seg.length; i += 5) {
    const [x, z, dx, dz, r] = seg.slice(i, i + 5), n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 32));
    for (let k = 0; k < n; k++) {
      const ax = x + (dx * k) / n, az = z + (dz * k) / n, bx = x + (dx * (k + 1)) / n, bz = z + (dz * (k + 1)) / n, b0 = Math.floor((Math.min(az, bz) - r) / S), b1 = Math.floor((Math.max(az, bz) + r) / S);
      for (let a = Math.floor((Math.min(ax, bx) - r) / S), a1 = Math.floor((Math.max(ax, bx) + r) / S); a <= a1; a++) for (let b = b0; b <= b1; b++) {
        const c = cell(a, b), l = cells.get(c);
        if (!l) cells.set(c, [i]); else if (l[l.length - 1] !== i) l.push(i);
      }
    }
  }
  return (x, z) => {
    if (!out(x, z)) return street(x, z);
    for (const i of cells.get(cell(Math.floor(x / S), Math.floor(z / S))) ?? []) {
      const px = x - seg[i], pz = z - seg[i + 1], dx = seg[i + 2], dz = seg[i + 3], t = Math.max(0, Math.min(1, (px * dx + pz * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(px - dx * t, pz - dz * t) < seg[i + 4]) return true;
    }
    return false;
  };
}

/** Puntos ordenados por casillas (de 4 m) para buscar los cercanos. */
export class Near {
  private readonly from: Uint32Array; private readonly order: Uint32Array;
  private readonly x0: number; private readonly z0: number; private readonly nx: number; private readonly nz: number; private readonly size: number;
  constructor(private readonly pts: ArrayLike<number>, private readonly stride = 2, size = 4) {
    const n = Math.floor(pts.length / stride);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) { const x = pts[i * stride], z = pts[i * stride + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    if (!n) x0 = z0 = x1 = z1 = 0;
    size = Math.max(size, (x1 - x0) / 1000, (z1 - z0) / 1000);
    this.x0 = x0; this.z0 = z0; this.size = size; this.nx = n ? Math.floor((x1 - x0) / size) + 1 : 0; this.nz = n ? Math.floor((z1 - z0) / size) + 1 : 0;
    const cell = new Uint32Array(n), from = this.from = new Uint32Array(this.nx * this.nz + 1), order = this.order = new Uint32Array(n);
    for (let i = 0; i < n; i++) { const c = cell[i] = Math.floor((pts[i * stride + 1] - z0) / size) * this.nx + Math.floor((pts[i * stride] - x0) / size); from[c]++; }
    for (let c = 0, s = 0; c < from.length; c++) from[c] = s += from[c];
    for (let i = n - 1; i >= 0; i--) order[--from[cell[i]]] = i;
  }
  /** Recorre los puntos a menos de r de (x, z); si `f` devuelve true, para. */
  each(x: number, z: number, r: number, f: (i: number, px: number, pz: number) => boolean | void) {
    const { x0, z0, nx, nz, size, from, order, pts, stride } = this, a0 = Math.max(0, Math.floor((x - r - x0) / size)), a1 = Math.min(nx - 1, Math.floor((x + r - x0) / size)), b1 = Math.min(nz - 1, Math.floor((z + r - z0) / size));
    for (let b = Math.max(0, Math.floor((z - r - z0) / size)); b <= b1; b++) for (let a = a0; a <= a1; a++) for (let k = from[b * nx + a], e = from[b * nx + a + 1]; k < e; k++) {
      const i = order[k], px = pts[i * stride], pz = pts[i * stride + 1]; if ((px - x) ** 2 + (pz - z) ** 2 <= r * r && f(i, px, pz) === true) return;
    }
  }
}

export interface Bay { kind: number; pos: number; len: number; name: number; room: number; drop: number; door: number; socle: number; band: number; night: number; awning: boolean; clad: number; frame: number; seed: number; /** Índice del comercio real, o -1. */ sign: number }

/** Escribe los 4 texeles RGBA de la planta baja de una ficha. Las alturas van con 1 m de margen por arriba y 5 mm de paso. */
export function writeBay(out: Uint8Array, i: number, b: Bay) {
  const o = i * TEXELS * 4, d = Math.max(0, Math.min(65535, Math.round((b.drop + 1) * 200)));
  out[o] = b.kind; out[o + 1] = b.pos | ((b.len - 1) << 2) | (b.night << 4) | (b.awning ? 64 : 0); out[o + 2] = b.name; out[o + 3] = b.room;
  out[o + 4] = d >> 8; out[o + 5] = d & 255; out[o + 6] = Math.round((b.door / (b.len * BAY)) * 255); out[o + 7] = Math.round(b.socle * 200);
  out[o + 8] = b.band >> 16; out[o + 9] = (b.band >> 8) & 255; out[o + 10] = b.band & 255; out[o + 11] = b.seed;
  out[o + 12] = b.clad >> 16; out[o + 13] = (b.clad >> 8) & 255; out[o + 14] = b.clad & 255; out[o + 15] = b.frame;
}
export const FRAME_COLORS = FRAME;

const plain = (seed: number): Bay => ({ kind: PLAIN, pos: 0, len: 1, name: 255, room: 20, drop: 0, door: 1.6, socle: 0.5, band: 0, night: 0, awning: false, clad: 0, frame: 0, seed, sign: -1 });

export interface RunInfo {
  rnd: () => number; style: number; floors: number;
  /** De 0 a 1, cuánto comercio hay alrededor. */
  busy: number;
  /** ¿Da a la calle el tramo i? ¿Tiene delante un portal de piedra? */
  street: (i: number) => boolean; portal: (i: number) => boolean;
  /** Comercios reales: a cuántos tramos del principio está el centro del rótulo y cuántos ocupa. */
  signs: { at: number; w: number; room: number }[];
  /** Altura de la acera respecto a la planta baja en cada uno de los n + 1 bordes de tramo (negativa: más abajo). */
  walk: ArrayLike<number>;
  /** Edificio público, y en qué tramos cuelga su rótulo (ahí va la entrada). */
  civic?: boolean; entries?: number[];
}
/** Reparto de una fachada de n tramos. */
export function planRun(n: number, o: RunInfo): Bay[] {
  const { rnd, style, floors, busy, walk } = o, out: (Bay | null)[] = new Array(n).fill(null), low = floors < 2.6, beach = style >= 9, shed = floors < 1.8 && n >= 7;
  const drop = (a: number, b: number) => { let g = -Infinity; for (let k = a; k <= b; k++) g = Math.max(g, walk[k]); return -g; };
  const pick = <T,>(l: readonly T[]) => l[Math.floor(rnd() * l.length)];
  const fill = (i: number, len: number, b: Partial<Bay> & { kind: number }) => {
    const base: Bay = { ...plain(Math.floor(rnd() * 256)), len, drop: drop(i, i + len), ...b };
    for (let k = 0; k < len; k++) out[i + k] = { ...base, pos: k };
  };
  const shop = (i: number, len: number, room: number, sign = -1) => {
    const r = ROOMS[room], [, open, shut] = MIX[r], W = len * BAY, q = rnd(), wide = len > 2 ? 0.85 : 0.5;
    const rise = walk[i + len] - walk[i], side = Math.abs(rise) > 0.12 ? (rise > 0 ? 0 : 1) : rnd() < 0.5 ? 1 : 0, edge = len === 1 ? 0.88 : 0.45 + wide;      // en cuesta, la puerta va en el lado alto, a ras de acera
    const door = r === 'taller' || (len > 1 && Math.abs(rise) <= 0.12 && rnd() < 0.4) ? W / 2 : side ? edge : W - edge;
    const list = NAMES[room], night = q < open ? 0 : q < open + shut ? 1 : 2, awning = AWNED.has(r) && rnd() < (r === 'bar' || r === 'restaurante' || r === 'cafeteria' || r === 'fruteria' ? 0.5 : 0.26);
    fill(i, len, { kind: SHOP, room, sign, name: sign >= 0 || !list.length ? 255 : pick(list), door, socle: r === 'bar' || r === 'restaurante' || r === 'oficina' ? pick([0.12, 0.3, 0.6]) : pick([0.12, 0.35, 0.5]), band: pick(BAND[r] ?? [0x2b2f36]), night, awning, clad: pick(CLAD), frame: Math.floor(rnd() * FRAME.length) });
  };
  for (let i = 0; i < n; i++) if (o.portal(i)) out[i] = plain(0);                  // detrás de un portal de piedra, pared lisa
  const kept = new Set(o.signs.map((s) => Math.floor(s.at)));
  o.signs.forEach((s, si) => {                                                                                    // comercios reales: el local, bajo su rótulo, sin quitarle el sitio al de al lado; si ahí hay un portal u otro comercio, en el hueco libre más cercano
    const own = Math.floor(s.at), free = (k: number) => k >= 0 && k < n && !out[k] && (k === own || !kept.has(k));
    const f = s.at - Math.floor(s.at), mid = f > 0.25 && f < 0.75, len = mid ? (s.w > 1.15 ? 3 : 1) : 2, i = mid ? Math.floor(s.at) - (len >> 1) : Math.round(s.at) - 1;
    const a = Math.max(0, i), b = Math.min(n, i + len);
    let lo = -1, hi = -1;
    for (let k = free(own) ? own : a; k < b && lo < 0; k++) if (free(k)) lo = hi = k;
    while (lo > a && free(lo - 1)) lo--;
    while (hi >= 0 && hi < b && free(hi)) hi++;
    for (let d = 1; lo < 0 && d <= 3; d++) for (const k of [own + d, own - d]) if (lo < 0 && free(k)) { lo = k; hi = k + 1; if (len > 1 && free(hi)) hi++; }
    if (lo >= 0) shop(lo, hi - lo, s.room, si);
  });
  if (o.civic) {                                                                                                    // colegio, hospital, iglesia, comisaría…: ventanas a compás y la puerta bajo su rótulo
    const w = pick([GRILLE, BLIND]);
    for (let i = 0; i < n; i++) if (!out[i]) { const d = drop(i, i + 1), entry = !!o.entries?.includes(i); fill(i, 1, { kind: entry ? GLASS_DOOR : i % 4 === 3 ? PLAIN : w, room: 19, drop: entry || d > 1.3 ? d : 0 }); }
    return out as Bay[];
  }
  let garage = false, meters = false, last = -1;
  const stair = (i: number) => { for (let k = Math.max(0, i - STAIR); k <= Math.min(n - 1, i + STAIR); k++) if (o.portal(k) || (out[k] && out[k]!.kind <= ARCH_DOOR)) return true; return false; };      // ¿hay ya un portal cerca?
  const pShop = shed ? 0.06 : beach ? 0.1 + 0.4 * busy : low ? 0.1 + 0.45 * busy : 0.3 + 0.45 * busy, pShut = low ? 0.05 : 0.09 + 0.04 * busy;
  const main = rnd() < 0.6 ? GRILLE : BLIND;
  const house = () => {                                                                                            // tramo sin local: vivienda, garaje o pared
    const q = rnd();
    if (shed) return q < 0.2 ? ROLLER : q < 0.32 ? GARAGE : q < 0.6 ? VENTS : q < 0.7 ? SERVICE : PLAIN;        // naves y talleres: portones, ventanucos y pared
    if (q > 0.9 && !meters) { meters = true; return METERS; }                                                       // en las casas, la misma ventana a compás, y de vez en cuando otra cosa
    return q < 0.62 ? main : q < 0.74 ? (main === GRILLE ? BLIND : GRILLE) : q < 0.8 ? SERVICE : q < 0.87 ? VENTS : PLAIN;
  };
  const doors = style === 2 ? [ARCH_DOOR, WOOD_DOOR, WOOD_DOOR] : style === 1 || style === 6 || beach ? [GLASS_DOOR, GLASS_DOOR, IRON_DOOR] : style === 0 || style === 4 || style === 8 ? [WOOD_DOOR, IRON_DOOR, ARCH_DOOR] : [GLASS_DOOR, IRON_DOOR, WOOD_DOOR];
  for (let i = 0; i < n; ) {
    if (out[i]) { i++; continue; }
    let free = 1;
    while (i + free < n && !out[i + free]) free++;
    if (!o.street(i)) { out[i] = { ...plain(Math.floor(rnd() * 256)), kind: house(), drop: 0 }; i++; continue; }
    let open = 1;
    while (open < free && o.street(i + open)) open++;
    const steep = Math.abs(walk[i + 1] - walk[i]), q = rnd(), len = Math.min(open, steep > 0.25 ? 1 : steep > 0.12 ? 2 : 3, q < 0.4 ? 1 : q < 0.82 ? 2 : 3), p = rnd();
    if (n > 1 && (i >= Math.floor(n * 0.3) || n < 3) && !stair(i)) { fill(i, 1, { kind: pick(doors), room: 19 }); i++; continue; }
    if (p < pShop) {
      let r = last;
      for (let t = 0; t < 4 && r === last; t++) { let w = rnd() * MIX_SUM; r = ROOMS.findIndex((k) => (w -= MIX[k][0]) < 0); if (r < 0) r = 0; }
      last = r; shop(i, r === ROOMS.indexOf('taller') ? Math.min(open, 2) : len, r); i += r === ROOMS.indexOf('taller') ? Math.min(open, 2) : len;
    } else if (p < pShop + pShut) { fill(i, Math.min(len, 2), { kind: SHUT, room: 11, band: pick([0xd8d3c8, 0x8a857c, 0x3a3f45, 0xb9b2a4, 0x6a2f2a]), name: rnd() < 0.3 ? pick(NAMES_SALE) : 255, socle: 0, clad: pick(CLAD) }); i += Math.min(len, 2); last = -1; }
    else if (p < pShop + pShut + 0.03) { fill(i, len, { kind: VACANT, room: 11, name: pick(NAMES_SALE), band: 0xd8d3c8, clad: pick(CLAD), frame: Math.floor(rnd() * FRAME.length), night: 1 }); i += len; last = -1; }
    else {
      let k = !garage && !shed && n > 2 && rnd() < 0.24 ? (rnd() < 0.6 ? GARAGE : ROLLER) : house();
      if (k === GARAGE || k === ROLLER) garage = true;
      if (k === last && (shed || k > BLIND)) k = shed ? PLAIN : main;                                                                         // ni dos paredes ni dos cuartos seguidos
      last = k;
      const d = drop(i, i + 1);
      fill(i, 1, { kind: k, drop: k === GARAGE || k === ROLLER || k === SERVICE || d > 1.3 ? d : 0 });              // las ventanas de vivienda siguen a su planta mientras no queden muy altas
      i++;
    }
  }
  return out as Bay[];
}
/** Carteles de «se alquila» y «se vende». */
const NAMES_SALE = (names as [string, string][]).flatMap(([k], i) => (k === 'cartel' ? [i] : []));

/** Fichas comunes de patios y traseras: ventanas y pared, sin portales ni tiendas. */
function commonBays(out: Uint8Array) {
  const rnd = mulberry(77);
  let main = GRILLE, left = 0;
  for (let i = 0; i < COMMON; i++) {                                                                                // series de la misma ventana, separadas por un tramo distinto
    const q = rnd(), gap = left-- <= 0;
    if (gap) { left = 2 + Math.floor(rnd() * 6); main = rnd() < 0.55 ? GRILLE : BLIND; }
    writeBay(out, i, { ...plain(Math.floor(rnd() * 256)), kind: !gap ? main : q < 0.25 ? VENTS : q < 0.4 ? METERS : PLAIN });
  }
}

/** Por vértice: primera ficha de su fachada · estilo + 16 si es paño liso + 32 × tramos · ancho del tramo (mm, + BALCONY si la fachada lleva balcones) · altura sobre la acera (cm, con 2 m de margen). */
export const BALCONY = 8192;
const pack = (style: number, blank: boolean, n: number) => style + (blank ? 16 : 0) + 32 * Math.min(2047, Math.max(1, n));

/** Para una malla que no viene en caras de cuatro esquinas (no debería pasar): se queda con sus coordenadas y con las fichas comunes. */
function asIs(geo: THREE.BufferGeometry): Fronts {
  const uv = geo.attributes.uv as THREE.BufferAttribute, a = new Uint16Array(uv.count * 4), bays = new Uint8Array(ROW_BYTES * Math.ceil(COMMON / PER_ROW));
  commonBays(bays);
  for (let i = 0; i < uv.count; i++) { const st = Math.floor(uv.getX(i) / 1000 + 1e-4); uv.setX(i, uv.getX(i) - st * 1000); a.set([0, pack(st, false, 2047), BAY * 1000, Math.max(0, Math.min(65535, (uv.getY(i) * FLOOR + 2) * 100))], i * 4); }
  uv.needsUpdate = true; geo.setAttribute('aBay', new THREE.BufferAttribute(a, 4));
  return { bays, rows: bays.length / ROW_BYTES, count: COMMON, awnings: [], glows: [], moves: [], runs: 0, hidden: 0, sunk: 0, balconies: { at: [], look: [] } };
}

/**
 * Rehace las coordenadas de fachada de la malla `Walls` y devuelve las fichas de sus tramos. Cada cara trae sus cuatro esquinas propias (dos triángulos).
 * Mundo = posición × scale + offset. En la u queda el tramo dentro de la fachada, de izquierda a derecha vista desde la calle (la v no cambia: plantas), y en `aBay` lo que dice `pack`.
 */
export async function layFronts(geo: THREE.BufferGeometry, scale: Vec, offset: Vec, info: StreetInfo, pause: () => Promise<void> = async () => {}): Promise<Fronts> {
  const pos = geo.attributes.position, uv = geo.attributes.uv as THREE.BufferAttribute, idx = geo.index;
  if (!idx || pos.count * 3 !== idx.count * 2) return asIs(geo);
  const ia = idx.array, nV = pos.count, nF = nV / 4, face = new Int32Array(nV).fill(-1);
  const C = new Int32Array(nF * 4).fill(-1), fill = new Uint8Array(nF);                                             // esquinas de cada cara: abajo y arriba en la u menor, abajo y arriba en la mayor
  let f = 0;
  for (let t = 0; t < ia.length; t += 3) {
    if (t % 36864 === 36861) await pause();
    const a = ia[t], b = ia[t + 1], c = ia[t + 2];
    let k = face[a] >= 0 ? face[a] : face[b] >= 0 ? face[b] : face[c];
    if (k < 0) { if (f >= nF) return asIs(geo); k = f++; }
    for (let j = 0; j < 3; j++) { const v = ia[t + j]; if (face[v] < 0) { if (fill[k] > 3) return asIs(geo); face[v] = k; C[k * 4 + fill[k]++] = v; } else if (face[v] !== k) return asIs(geo); }
  }
  const X = new Float32Array(nF * 2), Z = new Float32Array(nF * 2), L = new Float32Array(nF), Y0 = new Float32Array(nF), top = new Float32Array(nF), right = new Int8Array(nF), style = new Uint8Array(nF), N = new Float32Array(nF * 2);
  const start = new Map<number, number>(), same = new Int32Array(nF).fill(-1), key = (v: number) => Math.round(pos.getX(v) * 32767) * 0x8000000 + Math.round(pos.getZ(v) * 32767), wx = (v: number) => pos.getX(v) * scale.x + offset.x, wz = (v: number) => pos.getZ(v) * scale.z + offset.z;
  const q: number[] = [0, 0, 0, 0], byUv = (a: number, b: number) => uv.getX(a) - uv.getX(b) || uv.getY(a) - uv.getY(b);
  for (let i = 0; i < f; i++) {
    if (i % 2048 === 2047) await pause();
    const o = i * 4; for (let k = 0; k < 4; k++) q[k] = C[o + k];
    if (fill[i] < 4) return asIs(geo);
    q.sort(byUv);
    if (uv.getX(q[0]) !== uv.getX(q[1]) || uv.getX(q[2]) !== uv.getX(q[3])) return asIs(geo);
    C.set(q, o);
    X[i * 2] = wx(q[0]); Z[i * 2] = wz(q[0]); X[i * 2 + 1] = wx(q[2]); Z[i * 2 + 1] = wz(q[2]);
    L[i] = Math.hypot(X[i * 2 + 1] - X[i * 2], Z[i * 2 + 1] - Z[i * 2]);
    top[i] = uv.getY(q[1]); Y0[i] = pos.getY(q[1]) * scale.y + offset.y - top[i] * FLOOR; style[i] = Math.floor(uv.getX(q[0]) / 1000 + 1e-4);
    const k0 = key(q[0]); same[i] = start.get(k0) ?? -1; start.set(k0, i);                                            // caras que empiezan en cada esquina
  }
  for (let t = 0; t < ia.length; t += 3) {                                                                          // sentido de los triángulos: de ahí sale hacia dónde mira la cara (1: vista de frente, la u crece hacia la derecha)
    if (t % 36864 === 36861) await pause();
    const i = face[ia[t]]; if (right[i]) continue;
    const o = i * 4, a = ia[t], b = ia[t + 1], c = ia[t + 2], p = a === C[o] ? b : b === C[o] ? c : c === C[o] ? a : -1, s = a === C[o] ? c : b === C[o] ? a : b;
    if (p >= 0) right[i] = p === C[o + 2] || s === C[o + 1] ? 1 : -1;
  }
  for (let i = 0; i < f; i++) {
    right[i] ||= 1;
    const dx = (X[i * 2 + 1] - X[i * 2]) / (L[i] || 1), dz = (Z[i * 2 + 1] - Z[i * 2]) / (L[i] || 1);
    N[i * 2] = -dz * right[i]; N[i * 2 + 1] = dx * right[i];
  }
  const skins: number[] = [], own: number[] = [], dead = new Uint8Array(f), base0 = Float32Array.from({ length: f }, (_, i) => Y0[i] + uv.getY(C[i * 4]) * FLOOR), head0 = Float32Array.from({ length: f }, (_, i) => Y0[i] + top[i] * FLOOR);
  for (let i = 0; i < f; i++) {
    if (i % 4096 === 4095) await pause();
    for (let k = 0, n = Math.ceil(L[i] / 2); k < n; k++) { const t = (k + 0.5) / n; skins.push(X[i * 2] + (X[i * 2 + 1] - X[i * 2]) * t, Z[i * 2] + (Z[i * 2 + 1] - Z[i * 2]) * t); own.push(i); }
  }
  const skin = new Near(skins), sink = new Float32Array(f);                                                         // sink: metros que se da por hundida cada cara
  /** ¿Tiene la cara i, en ese punto, otra casi pegada delante que mira al mismo lado y la tapa hasta la altura `hi`? Hay edificios del catastro que se pisan. */
  const behind = (i: number, x: number, z: number, hi: number, same = 0.004) => {
    let hit = false;
    skin.each(x, z, 1.4, (a) => {
      const j = own[a];
      if (hit || j === i || dead[j] || N[i * 2] * N[j * 2] + N[i * 2 + 1] * N[j * 2 + 1] < 0.985 || head0[j] < hi) return;
      const ax = X[j * 2], az = Z[j * 2], out = (ax - x) * N[j * 2] + (az - z) * N[j * 2 + 1] + sink[i] - sink[j];
      if (out < -same || out > 0.3 || (out <= same && (L[j] < L[i] - 0.01 || (L[j] <= L[i] + 0.01 && j > i)))) return;      // en el mismo plano manda la más larga
      const t = ((x - ax) * (X[j * 2 + 1] - ax) + (z - az) * (Z[j * 2 + 1] - az)) / (L[j] * L[j]);
      hit = t >= 0 && t <= 1 && (base0[j] <= base0[i] + 0.05 || base0[j] <= info.ground(x, z) + 0.1);
    });
    return hit;
  };
  for (let i = 0; i < f; i++) {                                                                                     // la que queda tapada entera no se dibuja: solo gastaba y parpadeaba con la otra (algunas parejas se cruzan en aspa, por pocos centímetros)
    if (i % 2048 === 2047) await pause();
    if (L[i] < 0.4) continue;
    const n = Math.max(2, Math.ceil(L[i] / 1.5)), hi = head0[i] - 0.05;
    let k = 0; while (k < n && behind(i, X[i * 2] + ((X[i * 2 + 1] - X[i * 2]) * (k + 0.5)) / n, Z[i * 2] + ((Z[i * 2 + 1] - Z[i * 2]) * (k + 0.5)) / n, hi, 0.06)) k++;
    dead[i] = k === n ? 1 : 0;
  }
  let hidden = 0;
  for (let t = 0; t < ia.length; t += 3) if (dead[face[ia[t]]]) { ia[t + 1] = ia[t + 2] = ia[t]; hidden++; }
  if (hidden) idx.needsUpdate = true;
  const pairs: number[] = [], gaps: number[] = [], seen = new Int32Array(f).fill(-1);                               // parejas que se pisan sin taparse del todo (torre y zócalo, medianeras mal cortadas, dos en aspa): cuánto sobresale la primera de la segunda en cada extremo de lo que comparten
  for (let i = 0; i < f; i++) {
    if (i % 1024 === 1023) await pause();
    if (dead[i] || L[i] < 0.3) continue;
    const ax = X[i * 2], az = Z[i * 2], ux = (X[i * 2 + 1] - ax) / L[i], uz = (Z[i * 2 + 1] - az) / L[i];
    for (let k = 0, n = Math.ceil(L[i] / 2); k < n; k++) skin.each(ax + (ux * L[i] * (k + 0.5)) / n, az + (uz * L[i] * (k + 0.5)) / n, 2.1, (a) => {
      const j = own[a];
      if (j <= i || seen[j] === i) return;
      seen[j] = i;
      const nx = N[j * 2], nz = N[j * 2 + 1], bx = X[j * 2], bz = Z[j * 2];
      if (dead[j] || L[j] < 0.3 || N[i * 2] * nx + N[i * 2 + 1] * nz < 0.985 || Math.min(head0[i], head0[j]) - Math.max(base0[i], base0[j]) < 0.1) return;
      const s = (bx - ax) * ux + (bz - az) * uz, e = (X[j * 2 + 1] - ax) * ux + (Z[j * 2 + 1] - az) * uz, from = Math.max(0, Math.min(s, e)), to = Math.min(L[i], Math.max(s, e));
      const g = (ax + ux * from - bx) * nx + (az + uz * from - bz) * nz, h = (ax + ux * to - bx) * nx + (az + uz * to - bz) * nz;
      if (to - from > 0.1 && (g * h < 0 || Math.min(Math.abs(g), Math.abs(h)) < SINK)) { pairs.push(i, j); gaps.push(g, h); }
    });
  }
  for (let again = true, n = 0; again && n < 12; n++) {                                                             // gana la que ya estaba delante o, en el mismo plano, la más larga; hundir una puede hacerla chocar con la siguiente: se repasa hasta que todas quedan en su sitio
    again = false;
    for (let k = 0; k < pairs.length; k += 2) {
      const i = pairs[k], j = pairs[k + 1], mid = (gaps[k] + gaps[k + 1]) / 2, d = sink[j] - sink[i], g = gaps[k] + d, h = gaps[k + 1] + d;
      if ((g > TIE && h > TIE) || (g < -TIE && h < -TIE)) continue;
      const first = Math.abs(mid) > 0.004 ? mid > 0 : L[i] >= L[j], loser = first ? j : i, to = sink[loser] + GAP + (first ? -Math.min(g, h) : Math.max(g, h));
      if (to <= SINK) { sink[loser] = to; again = true; }                                                             // si haría falta más, son dos paredes que se cruzan de verdad
    }
  }
  const aSink = new Int16Array(nV * 2); let sunk = 0;
  for (let i = 0; i < f; i++) if (sink[i] > 0) { sunk++; for (let k = 0; k < 4; k++) { const v = C[i * 4 + k]; aSink[v * 2] = Math.round((N[i * 2] * sink[i] * 32767) / SINK); aSink[v * 2 + 1] = Math.round((N[i * 2 + 1] * sink[i] * 32767) / SINK); } }
  const block = Int32Array.from({ length: f }, (_, i) => i), root = (i: number) => { while (block[i] !== i) i = block[i] = block[block[i]]; return i; };      // edificios: caras unidas por las esquinas
  const next = new Int32Array(f).fill(-1), prev = new Int32Array(f).fill(-1);                                       // fachadas: caras seguidas que no llegan a doblar una esquina
  for (let i = 0; i < f; i++) {
    if (i % 2048 === 2047) await pause();
    const end = C[i * 4 + 2], u = uv.getX(end);
    let j = start.get(key(end)) ?? -1;
    while (j >= 0 && uv.getX(C[j * 4]) !== u) j = same[j];
    if (j >= 0) block[root(i)] = root(j);
    if (j < 0 || j === i || prev[j] >= 0 || right[j] !== right[i] || N[i * 2] * N[j * 2] + N[i * 2 + 1] * N[j * 2 + 1] < 0.88) continue;
    next[i] = j; prev[j] = i;
  }
  const near = new Near(info.portals), signs = new Near(info.signs.flatMap((s) => [s.x, s.z])), crowd = new Near(info.signs.flatMap((s) => [s.x, s.z]), 2, 40), hung = new Map<number, { i: number; s: number }[]>(), civic = new Set<number>();
  if (info.signs.length) {                                                                                          // de qué cara cuelga cada rótulo: la que lo tiene justo delante (a 14 cm; alguno quedó flotando a más de un metro de su pared)
    const best = new Float32Array(info.signs.length).fill(1.7), wall = new Int32Array(info.signs.length).fill(-1), where = new Float32Array(info.signs.length);
    for (let j = 0; j < f; j++) {
      if (j % 2048 === 2047) await pause();
      if (top[j] <= 0.7 || uv.getY(C[j * 4]) > 0.2 || L[j] < 0.3) continue;
      const ax = X[j * 2], az = Z[j * 2], dx = (X[j * 2 + 1] - ax) / L[j], dz = (Z[j * 2 + 1] - az) / L[j];
      for (let m = Math.min(1, L[j] / 2); m < L[j] + 1; m += 2) signs.each(ax + dx * m, az + dz * m, 2.1, (i, qx, qz) => {
        const s = (qx - ax) * dx + (qz - az) * dz, out = (qx - ax) * N[j * 2] + (qz - az) * N[j * 2 + 1], d = Math.abs(out - 0.14);
        if (s > -0.05 && s < L[j] + 0.05 && out > -0.2 && d < best[i] && !dead[j] && !behind(j, ax + dx * s, az + dz * s, Y0[j] + FLOOR)) { best[i] = d; wall[i] = j; where[i] = right[j] > 0 ? s : L[j] - s; }
      });
    }
    wall.forEach((j, i) => { const q = info.signs[i]; if (j >= 0 && q.y - info.ground(q.x, q.z) > 2.6 && !info.covered?.(q.x - N[j * 2] * 0.2, q.z - N[j * 2 + 1] * 0.2, N[j * 2], N[j * 2 + 1], Y0[j])) { if (q.room === CIVIC) civic.add(root(j)); const l = hung.get(j); if (l) l.push({ i, s: where[i] }); else hung.set(j, [{ i, s: where[i] }]); } });
  }
  const lane = info.lane ?? info.street, corners = new Near(info.balconies === false ? [] : Float32Array.from({ length: f * 4 }, (_, i) => (i & 1 ? Z : X)[i >> 1]));
  /** ¿Hay otra pared delante, a menos de `d` metros? Ahí no cabe un balcón: rincones y callejones. */
  const facing = (x: number, z: number, nx: number, nz: number, d: number, half: number, y: number) => {
    let hit = false;
    const test = (j: number, qx: number, qz: number) => { const out = (qx - x) * nx + (qz - z) * nz; return hit = out > 0.12 && out < d && Math.abs((qx - x) * nz - (qz - z) * nx) < half && !dead[j] && head0[j] > y; };
    skin.each(x + (nx * d) / 2, z + (nz * d) / 2, Math.hypot(d / 2, half), (a, qx, qz) => test(own[a], qx, qz));
    if (!hit && d < 5) corners.each(x + (nx * d) / 2, z + (nz * d) / 2, Math.hypot(d / 2, half), (a, qx, qz) => test(a >> 1, qx, qz));      // y de cerca las esquinas, por si solo asoma la punta
    return hit;
  };
  const looks = new Map<number, Look | null>(), balconies: Balconies = { at: [], look: [] }, tone = geo.getAttribute('color'), tk = tone && (tone.normalized || tone.array instanceof Float32Array) ? 255 : 1;
  /** Los balcones de un edificio: los mismos en todas sus fachadas. */
  const lookFor = (i: number) => { const b = root(i); let l = looks.get(b); if (l === undefined) looks.set(b, l = lookOf(style[i], Math.floor(top[i] + 0.02), mulberry(hash(X[b * 2], Z[b * 2]) ^ 0x5bd1e995))); return l; };
  const aBay = new Uint16Array(nV * 4), awnings: Awning[] = [], glows: Glow[] = [], moves: SignMove[] = [];
  let bays = new Uint8Array(ROW_BYTES * 64), count = COMMON, runs = 0, work = 0;
  commonBays(bays);
  for (let i = 0; i < f; i++) {
    if (prev[i] >= 0) continue;
    const chain: number[] = [];
    for (let j = i; j >= 0 && chain.length < 4096; j = next[j]) chain.push(j);
    if (right[i] < 0) chain.reverse();                                                                              // siempre de izquierda a derecha
    let len = 0;
    for (const j of chain) len += L[j];
    const n = len < MIN_RUN ? 0 : Math.max(1, Math.round(len / BAY)), bw = n ? len / n : BAY, head = chain[0], y0 = Y0[head];
    const at = (s: number, e = 0): [number, number, number, number, number] => {                                    // punto de la fachada a s metros del principio, separado e hacia la calle, hacia dónde mira y qué cara es
      let k = 0; while (k < chain.length - 1 && s > L[chain[k]]) s -= L[chain[k++]];
      const j = chain[k], t = L[j] ? Math.min(1, s / L[j]) : 0, a = right[j] > 0 ? 0 : 1, ax = X[j * 2 + a], az = Z[j * 2 + a], bx = X[j * 2 + 1 - a], bz = Z[j * 2 + 1 - a];
      return [ax + (bx - ax) * t + N[j * 2] * e, az + (bz - az) * t + N[j * 2 + 1] * e, N[j * 2], N[j * 2 + 1], j];
    };
    const seed = hash(X[head * 2], Z[head * 2]);
    let base = seed % (COMMON - COMMON_SPAN), hangs = 0;
    if (n && top[head] > 0.7) {
      const onStreet: boolean[] = [], shops: { at: number; w: number; room: number; i: number; n: [number, number] }[] = [], entries: number[] = [], hall = civic.has(root(head));
      let from = 0;
      for (const j of chain) { for (const h of hung.get(j) ?? []) if (info.signs[h.i].room < 0) entries.push(Math.min(n - 1, Math.max(0, Math.floor((from + h.s) / bw)))); else shops.push({ at: Math.min(n - 0.01, Math.max(0, (from + h.s) / bw)), w: info.signs[h.i].w / bw, room: info.signs[h.i].room, i: h.i, n: [N[j * 2], N[j * 2 + 1]] }); from += L[j]; }
      for (let b = 0; b < n; b++) { const [px, pz, nx, nz, j] = at((b + 0.5) * bw); onStreet[b] = !dead[j] && REACH.some((e) => info.street(px + nx * e, pz + nz * e)) && !info.covered?.(px, pz, nx, nz, y0) && !behind(j, px, pz, y0 + FLOOR); }
      for (const h of shops) onStreet[Math.floor(h.at)] = true;
      const look = info.balconies === false || hall ? null : lookFor(head);
      const airy = onStreet.map((s, b) => {                                                                          // tramos en los que cabe pensar en un balcón
        if (!look) return s;
        const [px, pz, nx, nz, j] = at((b + 0.5) * bw), free = () => s || (!dead[j] && !info.covered?.(px, pz, nx, nz, y0) && !behind(j, px, pz, y0 + FLOOR));
        if (REACH.some((e) => lane(px + nx * e, pz + nz * e))) return free();
        const e = VISTA.find((d) => lane(px + nx * d, pz + nz * d));
        return e !== undefined && free() && !facing(px, pz, nx, nz, e, 1.5, y0 + FLOOR);
      });
      if (onStreet.includes(true) || airy.includes(true)) {
        const walk = new Float32Array(n + 1), doors = new Set<number>();
        for (let b = 0; b <= n; b++) { const [px, pz] = at(b * bw, 0.5); walk[b] = info.ground(px, pz) + WALK - y0; }
        let busy = 0;
        for (let b = 0; b < n; b++) {
          const [px, pz, nx, nz] = at((b + 0.5) * bw);
          near.each(px, pz, bw / 2 + 0.4, (_, qx, qz) => { if (Math.abs((qx - px) * nx + (qz - pz) * nz) < 0.6) doors.add(b); });
        }
        { const [px, pz] = at(len / 2); crowd.each(px, pz, 70, () => { busy++; }); }
        const plan = planRun(n, { rnd: mulberry(seed), style: style[head], floors: top[head], busy: Math.min(1, busy / 9), street: (b) => onStreet[b], portal: (b) => doors.has(b), signs: shops, walk, civic: hall, entries });
        if ((count + n) * TEXELS * 4 > bays.length) { const big = new Uint8Array(bays.length * 2); big.set(bays); bays = big; }
        base = count; count += n;
        plan.forEach((b, k) => {
          writeBay(bays, base + k, b);
          if (b.sign >= 0 && b.pos === 0) { const [x, z, nx, nz] = at((k + b.len / 2) * bw, 0.14), s = shops[b.sign]; moves.push({ sign: s.i, x, y: y0 - b.drop + glassTop(b.drop) + BAND_H / 2 + 0.05, z, from: s.n, to: [nx, nz], size: Math.min(1, (b.len * bw - 0.04) / (info.signs[s.i].w + 0.22)) }); }
          if (b.kind !== SHOP || b.pos !== 0) return;
          const [ax, az, nx, nz] = at(k * bw + 0.25), [bx, bz] = at((k + b.len) * bw - 0.25), front = { ax, az, bx, bz, nx, nz };
          if (b.awning) awnings.push({ ...front, y: y0 - b.drop + glassTop(b.drop) + 0.02, colors: CANVAS[b.seed % CANVAS.length], lit: b.night === 0 });
          if (b.night !== 1) glows.push({ ...front, power: b.night ? 0.35 : 1, warm: WARM.has(ROOMS[b.room]) });
        });
        const storeys = Math.floor(top[head] + 0.02);
        if (look) {                                                                                                  // balcones: por columnas, delante de su ventana
          const out = DEPTHS[look.depth], lv = levelOf(style[head]), edge = Math.max(2, Math.round((bw - look.wide) / 2 / EDGE)) * EDGE, mid = airy.map((_, b) => at((b + 0.5) * bw));
          const ok = airy.map((s, b) => {
            const [px, pz, nx, nz, j] = mid[b];
            if (!s || dead[j]) return false;
            const p = at(b * bw + 0.05), e = at((b + 1) * bw - 0.05);
            return p[2] * e[2] + p[3] * e[3] > 0.99 && ![1, 2].some((k) => info.covered?.(px, pz, nx, nz, y0 + k * FLOOR)) && !facing(px, pz, nx, nz, out + 0.5, bw / 2 + 0.2, y0 + FLOOR);
          });
          let [first, rest] = balconyGroups(look.plan, n, (b) => ok[b], (b) => mid[b - 1][2] * mid[b][2] + mid[b - 1][3] * mid[b][3] < 0.9995);
          if (FLOOR + lv - THICK < uv.getY(C[head * 4]) * FLOOR + 0.1) first = [];                                    // los cuerpos volados empiezan más arriba
          const bits = codes(n, first, rest), [cr, cg, cb] = tone ? [tone.getX(C[head * 4]), tone.getY(C[head * 4]), tone.getZ(C[head * 4])].map((c) => Math.round(c * tk)) : [220, 214, 200], rnd = mulberry(seed ^ 0x9e3779b9);
          bits.forEach((c, b) => bays.set(pack5(c, storeys, look, edge), ((base + b) * TEXELS + 4) * 4));
          if (bits.some((c) => c > 0)) hangs = BALCONY;
          const column = (g: Group, from: number, to: number) => {                                                     // el mismo en todas esas plantas; cambian macetas y toldos
            const [ax, az] = at(g.b * bw + (g.jl ? 0 : edge)), [bx, bz] = at((g.b + g.m) * bw - (g.jr ? 0 : edge)), w = Math.hypot(bx - ax, bz - az), side = (g.jl ? NEXT_L : 0) | (g.jr ? NEXT_R : 0);
            for (let k = from; k < to; k++) {
              const above = k + 1 < storeys && (k > 1 || look.plan !== 'main'), marks = (above ? ABOVE : 0) | (rnd() < look.plants ? PLANTS : 0) | side, cloth = rnd() < look.shaded && above ? look.cloth : 0;
              balconies.at.push(ax, y0 + k * FLOOR + lv, az, -(bz - az) / w, (bx - ax) / w, w, out, HIGH); balconies.look.push(look.rail, look.iron + 8 * cloth, look.slab, marks, Math.floor(rnd() * 256), cr, cg, cb);
            }
          };
          for (const g of first) column(g, 1, Math.min(2, storeys));
          for (const g of rest) column(g, 2, storeys);
        }
      }
      work += n;
    }
    runs++;
    let s = 0;
    for (const j of chain) {                                                                                        // coordenadas nuevas: tramos enteros entre esquina y esquina
      const o = j * 4, l = right[j] > 0 ? 0 : 2, u0 = n ? (n * s) / len : s / BAY, u1 = n ? (n * (s + L[j])) / len : (s + L[j]) / BAY, p = pack(style[j], !n, n);
      uv.setX(C[o + l], u0); uv.setX(C[o + l + 1], u0); uv.setX(C[o + 2 - l], u1); uv.setX(C[o + 3 - l], u1);
      for (let k = 0; k < 4; k += 2) {
        const lo = C[o + k], hi = C[o + k + 1], v0 = uv.getY(lo), high = (uv.getY(hi) - v0) * FLOOR, foot = v0 > 0.2 ? v0 * FLOOR : -SUNK - WALK;   // los cuerpos volados no tocan la acera
        for (const v of [lo, hi]) { aBay[v * 4] = base; aBay[v * 4 + 1] = p; aBay[v * 4 + 2] = Math.min(BALCONY - 1, bw * 1000) + hangs; aBay[v * 4 + 3] = Math.max(0, Math.min(65535, (foot + (v === hi ? high : 0) + 2) * 100)); }
      }
      s += L[j];
    }
    if (work > 300) { work = 0; await pause(); }
  }
  uv.needsUpdate = true;
  geo.setAttribute('aBay', new THREE.BufferAttribute(aBay, 4));
  geo.setAttribute('aSink', new THREE.BufferAttribute(aSink, 2, true));                                             // siempre, aunque no haya ninguna: sin el atributo, la gráfica usaría el último valor suelto que le dieran
  const rows = Math.ceil(count / PER_ROW);
  return { bays: bays.slice(0, rows * ROW_BYTES), rows, count, awnings, glows, moves, runs, hidden, sunk, balconies };
}

/** Textura con las fichas de una tesela. */
export function bayTexture(f: Fronts): THREE.DataTexture {
  const t = new THREE.DataTexture(f.bays, PER_ROW * TEXELS, f.rows, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}

/** Rótulos de comercios de la malla `Signs`: cada uno, un marco (celda 0 del atlas) y un cuadro con su celda. `letters`: el tipo de cada celda (shops.json); los que no son un local no salen. */
export function readSigns(geo: THREE.BufferGeometry, scale: Vec, offset: Vec, letters: string): ShopSign[] {
  const pos = geo.attributes.position, uv = geo.attributes.uv, idx = geo.index, out: ShopSign[] = [], frames: { x: number; z: number; y: number; v: number[] }[] = [];
  if (!uv || !idx || !letters) return out;
  const COLS = 8, rows = Math.ceil((letters.length + 1) / COLS), own = new Int32Array(pos.count).fill(-1), quads: number[][] = [];
  for (let t = 0; t < idx.count; t += 3) {
    const v = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)], known = v.find((i) => own[i] >= 0);
    let k = known === undefined ? -1 : own[known];
    if (k < 0) { k = quads.length; quads.push([]); }
    for (const i of v) if (own[i] < 0) { own[i] = k; quads[k].push(i); }
  }
  for (const v of quads) {
    let u0 = 9, u1 = -9, v0 = 9, v1 = -9, x = 0, y = 0, z = 0, w = 0;
    for (const i of v) { u0 = Math.min(u0, uv.getX(i)); u1 = Math.max(u1, uv.getX(i)); v0 = Math.min(v0, uv.getY(i)); v1 = Math.max(v1, uv.getY(i)); x += pos.getX(i) / v.length; y += pos.getY(i) / v.length; z += pos.getZ(i) / v.length; }
    for (const i of v) w = Math.max(w, Math.hypot((pos.getX(i) - x) * scale.x, (pos.getZ(i) - z) * scale.z) * 2);
    x = x * scale.x + offset.x; y = y * scale.y + offset.y; z = z * scale.z + offset.z;
    if (u1 - u0 < 1e-3) { frames.push({ x, y, z, v }); continue; }
    const room = roomOf(letters[Math.floor((1 - (v0 + v1) / 2) * rows) * COLS + Math.floor(((u0 + u1) / 2) * COLS) - 1] ?? '-');
    if (room !== -1) out.push({ x, y, z, w, room, verts: v });
  }
  const near = new Near(out.flatMap((s) => [s.x, s.z]), 2, 2);
  for (const q of frames) near.each(q.x, q.z, 0.4, (i) => { if (Math.abs(out[i].y - q.y) < 0.6) out[i].verts = out[i].verts.concat(q.v); });
  return out;
}

/** Las mallas de la tesela guardan las coordenadas en 16 bits, de -1 a 1 y con la medida justa: lo que se saliera daría la vuelta y aparecería en la otra punta. */
export const fits = (pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, ...v: number[]) => !pos.normalized || v.every((a) => Math.abs(a) <= 1);

/** Lleva cada rótulo real al centro de la franja de su local (y lo gira si la fachada dobla un poco, o lo encoge si no cabe). */
export function moveSigns(geo: THREE.BufferGeometry, scale: Vec, offset: Vec, signs: ShopSign[], moves: SignMove[]): void {
  let pos = geo.attributes.position;
  const at: number[] = [], to: number[] = [], moved = new Set(moves.map((m) => m.sign));
  moves = moves.concat(signs.flatMap((s, i) => {                                                                    // el mismo nombre en vinilo sobre la cristalera va con su rótulo
    const m = moved.has(i) ? undefined : moves.find((q) => { const o = signs[q.sign]; return o.room === s.room && Math.hypot(o.x - s.x, o.z - s.z) < 0.6 && o.y > s.y; });
    return m ? [{ ...m, sign: i, y: s.y }] : [];
  }));
  for (const m of moves) {
    const s = signs[m.sign], [fx, fz] = m.from, [tx, tz] = m.to;
    for (const v of s.verts) {
      const dx = pos.getX(v) * scale.x + offset.x - s.x, dz = pos.getZ(v) * scale.z + offset.z - s.z, along = (dx * fz - dz * fx) * m.size, out = dx * fx + dz * fz;
      at.push(v); to.push((m.x + along * tz + out * tx - offset.x) / scale.x, (m.y + (pos.getY(v) * scale.y + offset.y - s.y) * m.size - offset.y) / scale.y, (m.z - along * tx + out * tz - offset.z) / scale.z);
    }
  }
  if (!at.length) return;
  if (!fits(pos, ...to)) {                                                                                          // alguno se sale por el borde de la tesela: la malla (pequeña) pasa a coma flotante
    const a = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) a.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3);
    geo.setAttribute('position', pos = new THREE.BufferAttribute(a, 3));
  }
  at.forEach((v, i) => pos.setXYZ(v, to[i * 3], to[i * 3 + 1], to[i * 3 + 2]));
  pos.needsUpdate = true;
}

/** Toldos: paño inclinado y faldón. En la uv, las franjas (metros a lo ancho; el color de la segunda va en `aTint`) y si de noche tiene luz debajo. Coordenadas relativas a (x0, z0). */
export function awningGeometry(list: Awning[], x0: number, z0: number): THREE.BufferGeometry {
  const OUT = 1.15, FALL = 0.34, SKIRT = 0.2, P = new Float32Array(list.length * 24), A = new Float32Array(list.length * 24), B = new Float32Array(list.length * 24), U = new Float32Array(list.length * 16), I = new Uint32Array(list.length * 12), c = new THREE.Color();
  list.forEach((a, k) => {
    const w = Math.hypot(a.bx - a.ax, a.bz - a.az), rows: [number, number][] = [[0.03, a.y], [OUT, a.y - FALL], [OUT, a.y - FALL], [OUT + 0.02, a.y - FALL - SKIRT]];
    rows.forEach(([d, y], j) => { for (let e = 0; e < 2; e++) { const i = k * 8 + j * 2 + e; P.set([(e ? a.bx : a.ax) + a.nx * d - x0, y, (e ? a.bz : a.az) + a.nz * d - z0], i * 3); U.set([e * w, a.lit ? 1 : 0], i * 2); c.setHex(a.colors[0]).toArray(A, i * 3); c.setHex(a.colors[1]).toArray(B, i * 3); } });
    for (let j = 0; j < 2; j++) { const o = k * 8 + j * 4; I.set([o, o + 2, o + 1, o + 1, o + 2, o + 3], k * 12 + j * 6); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(A, 3)); g.setAttribute('aTint', new THREE.BufferAttribute(B, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setIndex(new THREE.BufferAttribute(I, 1));
  return g;
}

/** Luz de los escaparates en la acera: por local, tres filas de dos puntos que siguen el terreno y se abren hacia la calle. En la uv, a lo ancho y hacia fuera (0 en la fachada); en el alfa del color, la fuerza. */
export function glowGeometry(list: Glow[], ground: (x: number, z: number) => number, x0: number, z0: number): THREE.BufferGeometry {
  const ROWS = [0.02, 1.3, 3.2], P = new Float32Array(list.length * 18), C = new Float32Array(list.length * 24), U = new Float32Array(list.length * 12), I = new Uint32Array(list.length * 12);
  list.forEach((g, k) => {
    const w = Math.hypot(g.bx - g.ax, g.bz - g.az) || 1, tx = (g.bx - g.ax) / w, tz = (g.bz - g.az) / w;
    ROWS.forEach((d, j) => { for (let e = 0; e < 2; e++) {
      const i = k * 6 + j * 2 + e, s = (e ? 1 : -1) * d * 0.3, x = (e ? g.bx : g.ax) + tx * s + g.nx * d, z = (e ? g.bz : g.az) + tz * s + g.nz * d;
      P.set([x - x0, ground(x, z) + WALK + 0.03, z - z0], i * 3); U.set([e, d / ROWS[2]], i * 2); C.set(g.warm ? [1, 0.68, 0.36, g.power] : [0.95, 0.93, 0.82, g.power], i * 4);
    } });
    for (let j = 0; j < 2; j++) { const o = k * 6 + j * 2; I.set([o, o + 2, o + 1, o + 1, o + 2, o + 3], k * 12 + j * 6); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 4)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setIndex(new THREE.BufferAttribute(I, 1));
  return g;
}

/** Los edificios singulares llevan su propio modelo por delante de la fachada corriente. Devuelve si un punto de fachada queda detrás: hay pared de ese modelo a menos de 1,6 m por delante, a la altura de la calle. */
export async function coverOf(geo: THREE.BufferGeometry, scale: Vec, offset: Vec, pause: () => Promise<void> = async () => {}): Promise<(x: number, z: number, nx: number, nz: number, y: number) => boolean> {
  const pos = geo.attributes.position, idx = geo.index, n = idx ? idx.count : pos.count, pts: number[] = [], span: number[] = [], p = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let t = 0; t + 2 < n; t += 3) {
    if (t % 18432 === 18429) await pause();
    for (let k = 0; k < 3; k++) { const v = idx ? idx.getX(t + k) : t + k; p[k * 3] = pos.getX(v) * scale.x + offset.x; p[k * 3 + 1] = pos.getY(v) * scale.y + offset.y; p[k * 3 + 2] = pos.getZ(v) * scale.z + offset.z; }
    const lo = Math.min(p[1], p[4], p[7]), hi = Math.max(p[1], p[4], p[7]);
    if (hi - lo < 1) continue;
    let a = 0, b = 3, l = 0;
    for (const [i, j] of [[0, 3], [3, 6], [0, 6]]) { const d = Math.hypot(p[i] - p[j], p[i + 2] - p[j + 2]); if (d > l) { l = d; a = i; b = j; } }
    if (l < 0.3 || Math.abs((p[3] - p[0]) * (p[8] - p[2]) - (p[6] - p[0]) * (p[5] - p[2])) > l * 0.1) continue;      // solo paredes: vistas desde arriba, una raya
    for (let s = Math.min(0.5, l / 2); s < l; s++) { pts.push(p[a] + ((p[b] - p[a]) * s) / l, p[a + 2] + ((p[b + 2] - p[a + 2]) * s) / l); span.push(lo, hi); }
  }
  const near = new Near(pts);
  return (x, z, nx, nz, y) => {
    let hit = false;
    near.each(x, z, 1.9, (i, px, pz) => { const out = (px - x) * nx + (pz - z) * nz; hit ||= out > -0.05 && out < 1.6 && Math.abs((px - x) * nz - (pz - z) * nx) < 1 && span[i * 2] < y + 2 && span[i * 2 + 1] > y + 1; });
    return hit;
  };
}
