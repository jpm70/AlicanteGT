/**
 * Balcones y terrazas: qué lleva cada edificio y en qué tramos. El generador ponía dos cajas (losa y panel negro) en las plantas primera y tercera, sin mirar dónde caían las ventanas.
 * Ahora van en columna, planta a planta, delante de su ventana, que pasa a ser una puerta hasta el suelo, y todo el edificio comparte barandilla, vuelo y colores.
 * Aquí solo se decide; fronts.ts los coloca y escribe la ficha que lee la fachada (walls.ts), y balconymesh.ts los dibuja.
 */

/** Barandillas: barrotes, forja con anillas, vidrio, antepecho de obra, tubos horizontales y barrotes con nudos (la del Ayuntamiento). */
export const BARS = 0, FORGED = 1, GLAZED = 2, SOLID = 3, TUBES = 4, KNOTTED = 5;
/** Hierros (sRGB): negro, verde carruaje, blanco, gris, marrón, burdeos. */
export const IRONS = [0x1c1d20, 0x1f3a2c, 0xe6e4de, 0x6d7175, 0x4a3526, 0x4c1f22] as const;
/** Losas (sRGB): blanca, crema, piedra y gris de hormigón. */
export const SLABS = [0xeeece6, 0xe2d8c4, 0xcfc6b4, 0xb9b7b1] as const;
/** Lonas de terraza (sRGB): lisa o a franjas. La 0 es «sin toldo». */
export const CLOTHS: readonly (readonly [number, number])[] = [[0, 0], [0x2f6a45, 0x2f6a45], [0x2f6a45, 0xf0ece0], [0xc7672c, 0xf3ead8], [0x2f5a86, 0xeef0f2], [0xe4d8bc, 0xe4d8bc], [0x7a2f3c, 0xe9dcc0], [0xb9602f, 0xb9602f]];
/** Vuelos posibles, en metros. */
export const DEPTHS = [0.4, 0.5, 0.6, 0.8, 0.95, 1.1, 1.25, 1.4] as const;
/** Canto de la losa, alto de la barandilla y paso con que se guarda lo que se retira de los bordes del tramo. */
export const THICK = 0.14, HIGH = 1, EDGE = 0.05;
/** Cara de arriba de la losa sobre la línea de planta de la fachada: la misma a la que están dibujadas las ventanas de cada estilo (los bloques de playa, más baja). */
export const levelOf = (style: number) => (style >= 9 ? 0.36 : 0.5);

/** each: uno por ventana · alt: ventana sí, ventana no · main: corrido en la planta principal y sueltos encima · pairs: terrazas de dos tramos · all: terraza corrida, partida por viviendas. */
export type Plan = 'each' | 'alt' | 'main' | 'pairs' | 'all';
export interface Look { plan: Plan; rail: number; iron: number; slab: number; depth: number; /** Ancho de los balcones sueltos (m). */ wide: number; /** Parte de los balcones que lleva macetas. */ plants: number; /** Lona del edificio (la misma para todos los vecinos) y parte de las terrazas que la lleva. */ cloth: number; shaded: number }

const pick = <T>(r: number, ...o: [number, T][]): T => { for (const [p, v] of o) { if (r < p) return v; r -= p; } return o[o.length - 1][1]; };

/** Balcones de un edificio según su estilo de fachada (facades.ts), sus plantas y su azar; null si no lleva. */
export function lookOf(style: number, floors: number, rnd: () => number): Look | null {
  const [a, b, c, d, e, f, g, h] = [rnd(), rnd(), rnd(), rnd(), rnd(), rnd(), rnd(), rnd()], base = [0, 1, 2, 3, 0, 3, 1, 3, 0, 9, 9][style] ?? 0, none = { cloth: 0, shaded: 0 };
  if (base === 0) return floors < 2 ? null : { ...none,                                                             // ensanche: balcón de hierro en cada balconera
    plan: pick<Plan>(a, [0.55, 'each'], [0.2, 'alt'], [0.25, floors > 2 ? 'main' : 'each']), rail: b < 0.7 ? FORGED : BARS, iron: pick(c, [0.74, 0], [0.12, 1], [0.08, 2], [0.06, 4]), slab: pick(d, [0.25, 0], [0.35, 1], [0.4, 2]),
    depth: pick(e, [0.35, 1], [0.45, 2], [0.2, 3]), wide: 1.8, plants: f < 0.5 ? 0.12 : 0 };
  if (base === 2) return floors < 2 || a > 0.75 ? null : { ...none,                                                 // casco antiguo: balcones pequeños de forja, con macetas
    plan: a < 0.35 ? 'each' : 'alt', rail: b < 0.6 ? FORGED : BARS, iron: pick(c, [0.7, 0], [0.12, 1], [0.1, 2], [0.08, 4]), slab: d < 0.6 ? 2 : 1, depth: e < 0.6 ? 0 : 1, wide: 1.5, plants: f < 0.7 ? 0.35 : 0 };
  const shade = g < 0.6 ? { cloth: 1 + Math.floor(h * (CLOTHS.length - 1)), shaded: 0.15 + 0.4 * f } : none;
  if (base === 3) return floors < 3 || a > 0.84 ? null : { ...shade,                                                // bloque de los 60 y 70: terrazas
    plan: pick<Plan>(a / 0.84, [0.3, 'all'], [0.45, 'pairs'], [0.25, 'each']), rail: pick(b, [0.46, BARS], [0.26, SOLID], [0.16, TUBES], [0.12, GLAZED]), iron: pick(c, [0.34, 0], [0.18, 1], [0.18, 2], [0.18, 3], [0.09, 4], [0.03, 5]), slab: pick(d, [0.45, 0], [0.3, 1], [0.25, 3]),
    depth: pick(e, [0.2, 3], [0.35, 4], [0.3, 5], [0.15, 6]), wide: 2.6, plants: f < 0.4 ? 0.12 : 0 };
  if (base === 1) return floors < 3 || a > 0.45 ? null : { ...none,                                                 // moderno: la mitad son oficinas, sin nada; el resto, vidrio
    plan: a < 0.2 ? 'all' : 'pairs', rail: b < 0.78 ? GLAZED : TUBES, iron: c < 0.7 ? 3 : 0, slab: d < 0.75 ? 0 : 3, depth: pick(e, [0.4, 5], [0.4, 6], [0.2, 7]), wide: 2.8, plants: 0 };
  return floors < 3 || a > 0.85 ? null : { ...shade, plan: a < 0.6 ? 'all' : 'pairs', rail: b < 0.8 ? GLAZED : SOLID, iron: 3, slab: 0, depth: d < 0.5 ? 6 : 7, wide: 2.8, plants: 0 };      // playa
}

/** Un balcón: del tramo `b`, `m` tramos; `jl` y `jr`: si por ese lado sigue la terraza de al lado. */
export interface Group { b: number; m: number; jl: boolean; jr: boolean }
const solo = (b: number): Group => ({ b, m: 1, jl: false, jr: false });

/** Terraza corrida de `b` a `e` (sin incluirlo), partida en viviendas de unos cuatro tramos. */
function corrido(b: number, e: number): Group[] {
  const n = e - b, k = Math.max(1, Math.round(n / 4)), out: Group[] = [], at = (i: number) => b + (i * 2 <= k ? Math.round((n * i) / k) : n - Math.round((n * (k - i)) / k));      // los cortes, simétricos
  for (let i = 0; i < k; i++) out.push({ b: at(i), m: at(i + 1) - at(i), jl: i > 0, jr: i < k - 1 });
  return out;
}

/**
 * Balcones de una fachada de n tramos, en la planta primera y en las demás. Simétricos si toda la fachada está libre.
 * `free(b)`: si en ese tramo se puede (da a la calle y no hay nada delante). `bend(b)`: si la fachada dobla justo antes del tramo b; ningún balcón pasa por ahí.
 */
export function balconyGroups(plan: Plan, n: number, free: (b: number) => boolean, bend: (b: number) => boolean = () => false): [first: Group[], rest: Group[]] {
  const each = () => Array.from({ length: n }, (_, b) => b).filter(free).map(solo);
  const whole = (b: number, m: number) => { for (let i = b; i < b + m; i++) if (!free(i) || (i > b && bend(i))) return false; return true; };
  if (plan === 'all' || (plan === 'main' && n > 1)) {
    const run: Group[] = [];
    for (let b = 0; b < n; ) { if (!free(b)) { b++; continue; } let e = b + 1; while (e < n && free(e) && !bend(e)) e++; run.push(...corrido(b, e)); b = e; }
    return [run, plan === 'all' ? run : each()];
  }
  if (plan === 'pairs' && n > 1) {                                                                                  // de dos en dos, con un tramo entre medias; si sobra uno, al hueco del centro o al balcón del centro
    const k = Math.floor((n + 1) / 3), left = n - (3 * k - 1), odd = left % 2, out: Group[] = [];
    for (let i = 0, b = left >> 1; i < k; i++) {
      if (odd && k % 2 === 0 && i === k / 2) b++;
      const m = odd && k % 2 && i === k >> 1 ? 3 : 2;
      if (whole(b, m)) out.push({ b, m, jl: false, jr: false }); else for (let j = b; j < b + m; j++) if (free(j)) out.push(solo(j));
      b += m + 1;
    }
    return [out, out];
  }
  const r = plan === 'alt' ? each().filter((g) => Math.min(g.b, n - 1 - g.b) % 2 === ((n - 1) >> 1) % 2) : each();
  return [r, r];
}

/** Bits de cada tramo: hay balcón, sigue por la izquierda y sigue por la derecha; los tres primeros, para la planta primera; los otros tres, para las demás. */
export function codes(n: number, first: Group[], rest: Group[]): Uint8Array {
  const out = new Uint8Array(n);
  [first, rest].forEach((l, k) => { for (const g of l) for (let i = 0; i < g.m; i++) out[g.b + i] |= (1 | (i > 0 || g.jl ? 2 : 0) | (i < g.m - 1 || g.jr ? 4 : 0)) << (3 * k); });
  return out;
}

/** Quinto texel de la ficha de un tramo: bits, plantas enteras de la fachada, barandilla, y vuelo + 8 × lo que se retira de los bordes (en pasos de EDGE). */
export const pack5 = (code: number, floors: number, l: Look, edge: number): [number, number, number, number] => [code, Math.min(255, floors), l.rail, l.depth + 8 * Math.min(31, Math.max(0, Math.round(edge / EDGE)))];

/**
 * Balcones uno detrás de otro. `at`: esquina izquierda (vista desde la calle) en la pared, a la altura del suelo (x, y, z), hacia dónde mira (x, z), ancho, vuelo y alto de la barandilla.
 * `look`: barandilla, hierro + 8 × lona, losa, señales, azar y color de la pared (sRGB).
 */
export interface Balconies { at: number[]; look: number[] }
export const AT = 8, LOOK = 8;
/** Señales: tiene otro encima · con macetas · linda con otra terraza a izquierda o a derecha · solo barandilla (la losa ya la trae el edificio) · se ve también de lejos. */
export const ABOVE = 1, PLANTS = 2, NEXT_L = 4, NEXT_R = 8, BARE = 16, ALWAYS = 32;

/** Cuánto tapan las barras, con bordes suaves de cerca y sin parpadeo de lejos (GLSL, para la fachada y para las barandillas). */
export const BAR_GLSL = /* glsl */`
// parte de un píxel de w metros que tapa una barra de medio ancho r cuyo eje está a d metros
float strip(float d, float r, float w) { return clamp(min(d + 0.5 * w, r) - max(d - 0.5 * w, -r), 0.0, w) / w; }
// lo mismo con una barra cada p metros
float comb(float x, float p, float r, float w) { return mix(strip(mod(x + 0.5 * p, p) - 0.5 * p, r, w), min(1.0, 2.0 * r / p), smoothstep(0.5, 1.0, w / p)); }
`;
