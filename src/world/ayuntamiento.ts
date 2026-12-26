import * as THREE from 'three';
import { ALWAYS, BARE, KNOTTED, NEXT_L, NEXT_R, type Balconies } from './balconies';
import { both, type Put } from './carved';
import { rnd, solid, type P3 } from './fountain';
import { terrainAt } from './geo';
import { Kit, type PlazaTile } from './luceros';
import { ASHLAR, BRICK, CARVED, CONCRETE, HOME, OFFICE, PAVING } from './stone';
import { arc, hole, smooth, Works, type Height, type Hole, type P2, type Skin } from './works';

/**
 * El Ayuntamiento, palacio barroco de 1701-1780, y el edificio municipal de los años sesenta que lo continúa, medidos sobre tres fotos de frente y una desde un tejado de la plaza.
 * Ejes: x a la derecha de quien mira la fachada desde la plaza, z hacia él, y el origen en el centro de la fachada, a ras de la plaza. En metros.
 * Aquí está la obra; lo tallado (portadas, marcos, escudo, capiteles), en tools/monuments/ayuntamiento.py.
 */
export const HALL = { x: 66.555, z: -216.95, y: 4.8, turn: Math.atan2(0.52999, 0.84802) };
const CO = Math.cos(HALL.turn), SI = Math.sin(HALL.turn), TAU = Math.PI * 2, DEG = Math.PI / 180;
export const toWorld = (x: number, z: number): P2 => [HALL.x + CO * x + SI * z, HALL.z - SI * x + CO * z];
export const toHall = (x: number, z: number): P2 => [CO * (x - HALL.x) - SI * (z - HALL.z), SI * (x - HALL.x) + CO * (z - HALL.z)];
/** Altura de la calle en cada sitio, sobre la de la plaza. */
export const street: Height = (x, z) => terrainAt(...toWorld(x, z)) - HALL.y;

/** Medio ancho de la fachada, por dónde pasa la pared interior de cada torre, su fondo y los ejes de sus huecos. */
const WIDE = 24, SHAFT = 17.1, DEEP = 7.1, TOWERS = [-20.2, 20.37];
/** Los callejones que salen por detrás de los arcos: de muro a muro, y hasta dónde llegan (ahí empieza la plaza de atrás). */
const LANES: P3[] = [[-23.05, -18.15, -26.7], [17.95, 23.22, -26.3]];
/** Ejes de los balcones del cuerpo central. */
export const BAYS = [-15.69, -12.37, -9.01, -5.58, -1.97, 1.97, 5.58, 9.01, 12.37, 15.69];
/** Alturas: suelo del piso noble, del piso alto, cornisa, donde acaba la torre cuadrada, suelo del campanario y su cornisa. */
export const NOBLE = 6.08, HIGH = 14.37, EAVES = 17.97, TOP = 23.8, BELFRY = 25.15, CROWN = 31.45;
/** Portadas: la grande y las dos pequeñas, con el ancho de su puerta. */
export const PORTALS: Hole[] = [hole(0.15, 2.88, -1, 4.42), hole(-7.54, 2.42, -1, 4.11, 1.26), hole(7.76, 2.42, -1, 4.11, 1.26)];
/** Los arcos por los que se pasa bajo las torres, la ventana con reja y la puerta pequeña, con su ventanita encima. */
export const ARCHES = TOWERS.map((x) => hole(x, 4.6, -1, 5.35, 2.3)), GRATED = hole(-13.95, 1.95, 0.9, 2.85), SIDE_DOOR = hole(14.05, 1.9, -1, 2.85), MEZZ = [hole(-13.95, 1.05, 4.0, 5.55), hole(14.1, 1.15, 4.0, 5.55)];
/** Los tramos del balcón corrido, y su vuelo. */
const RUNS: P2[] = [[-21.93, -17.66], [-17.08, -10.48], [-10.23, -3.92], [-3.74, 3.89], [4.09, 10.4], [10.64, 17.1], [17.88, 22.15]], OUT = 1;

const STONE = 0xe8d8b8, TRIM = 0xe2d0aa, GLASS_IN = 0x2b3436, ROOF = 0xa8553a, IRON = new THREE.Color(0x22292b), STEEL = new THREE.Color(0x3c4144);
/** Luz de noche del muro por encima del balcón: fuerte entre las ventanas nobles, se apaga antes del piso alto y el fuste de las torres queda a oscuras. */
const GLOW: P2[] = [[6, 1], [8.2, 0.9], [9.7, 0.55], [11.6, 0.24], [14, 0.13], [24, 0.1]], GLOWS = GLOW.map(([y]) => y);
const glow = (y: number) => { const i = Math.max(1, Math.min(GLOW.length - 1, GLOW.findIndex(([q]) => q >= y))), [a, p] = GLOW[i - 1], [b, q] = GLOW[i]; return y >= 24 ? 0.1 : p + (q - p) * Math.min(1, Math.max(0, (y - a) / (b - a))); };
/** Piedra: a la altura de la calle; por encima del balcón, que es donde están los focos; y en los campanarios, que tienen los suyos. */
const LOW: Skin = { c: STONE, k: ASHLAR, s: 0.37, lit: 0.42 }, WALL: Skin = { c: STONE, k: ASHLAR, s: 0.37, from: 4.2, lit: glow }, BELL: Skin = { c: STONE, k: ASHLAR, s: 0.61, from: 23.7 };
const trim = (s: Skin, lit = 1): Skin => ({ ...smooth(s), c: TRIM, lit }), F0: P2 = [-WIDE, 0], F1: P2 = [WIDE, 0];
/** Los campanarios, cuadrados y con las esquinas cortadas, no son iguales: eje, medio ancho, media cara y lo que se apartan los huecos del eje. La cara de delante queda a `SET` metros de la fachada. */
interface Belfry { x: number; half: number; face: number; bay: number }
export const BELFRIES: Belfry[] = [{ x: -20.77, half: 3.2, face: 2.09, bay: 0.925 }, { x: 20.6, half: 2.96, face: 1.93, bay: 0.86 }];
const SET = 0.55;
/** Un cuarto de vuelta tras otro alrededor de un campanario, con el origen en su eje. */
const around = (b: Belfry, a: number) => { const s = Math.sin(a), c = Math.cos(a), z0 = -SET - b.half; return (x: number, y: number, z: number): P3 => [b.x + c * x + s * z, y, z0 - s * x + c * z]; };
const plain = (x: number, y: number, z: number): P3 => [x, y, z];

/** Balaustre, como un jarrón de panza ancha, y pináculo de los pilares. */
const BALUSTER: P2[] = [[0.15, 0], [0.15, 0.05], [0.1, 0.09], [0.19, 0.24], [0.19, 0.33], [0.085, 0.52], [0.15, 0.62], [0.15, 0.71]];
const PINNACLE: P2[] = [[0.27, 0], [0.27, 0.34], [0.31, 0.38], [0.31, 0.43], [0.22, 0.47], [0.13, 0.66], [0.06, 0.92], [0.001, 1.0]];

/** La fachada, sus molduras y la balaustrada. */
function front(w: Works) {
  const low = [...ARCHES, ...PORTALS, GRATED, SIDE_DOOR, ...MEZZ], shift = (h: Hole): Hole => ({ ...h, x0: h.x0 + WIDE, x1: h.x1 + WIDE }), line = 6.0;
  w.wall({ ...LOW, top: EAVES }, F0, F1, -1, line, low.map(shift), 0, [-0.2]);
  for (const h of PORTALS) w.reveal(LOW, F0, F1, shift(h), 0.42, 0, false);
  for (const h of [GRATED, ...MEZZ]) w.reveal(LOW, F0, F1, shift(h), 0.32);
  w.reveal(LOW, F0, F1, shift(SIDE_DOOR), 0.32, 0, false);
  w.glass(GLASS_IN, HOME, 0.2, F0, F1, shift(GRATED), 0.3); MEZZ.forEach((h, i) => w.glass(GLASS_IN, HOME, 0.45 + i * 0.2, F0, F1, shift(h), 0.3));
  // piso noble y piso alto: el centro, y las torres hasta arriba
  const rows = (x: number): Hole[] => [hole(x, 1.55, NOBLE, 9.1), hole(x, 1.36, HIGH, 16.85)], mid = BAYS.flatMap(rows), up = TOWERS.map((x) => [...rows(x), hole(x, 1.1, 11.17, 13.3)]);
  const part = (a: number, b: number, y: number, hs: Hole[]) => {
    const A: P2 = [a, 0], B: P2 = [b, 0], in_ = hs.map((h) => ({ ...h, x0: h.x0 - a, x1: h.x1 - a })); w.wall({ ...WALL, top: y }, A, B, line, y, in_, a + WIDE, GLOWS);
    in_.forEach((h, i) => {
      w.reveal({ ...WALL, lit: h.y0 === NOBLE ? 0.7 : 1, from: h.y0 - 1.9 }, A, B, h, 0.34, a + WIDE); w.glass(GLASS_IN, HOME, rnd(i + a), A, B, h, 0.32);
      const c = (h.x0 + h.x1) / 2 + a, half = (h.x1 - h.x0) / 2, k = c * 7.3 + h.y0;
      if (h.y0 === NOBLE) balconyDoors(w, c, half - 0.02, [NOBLE, 6.92, 8.82, 9.1], 0x2c3a40, 0.75, 4.2, k); else if (h.y0 === HIGH) balconyDoors(w, c, half - 0.02, [HIGH, 15.03, 16.14, 16.85], [0x73817a, 0x5d6964, 0x7d8a80][Math.floor(rnd(k) * 3)], 1, 12.4, k); else balconyDoors(w, c, half - 0.02, [h.y0, 11.75, 12.95, h.y1], 0x39474a, 1, 9.4, k);
    });
  };
  part(-SHAFT, SHAFT, EAVES, mid); part(-WIDE, -SHAFT, TOP, up[0]); part(SHAFT, WIDE, TOP, up[1]);

  // los arcos: pilastras con zócalo, impostas que doblan hacia dentro y la ménsula de la clave
  ARCHES.forEach((h, i) => {
    const L = i ? [17.05, h.x0] : [-23.5, h.x0], R = i ? [h.x1, 23.75] : [h.x1, -17.0];
    for (const [a, b] of [L, R]) { w.box(LOW, a, b, -1, 2.85, 0, 0.1, 'BT'); w.box(LOW, a === h.x1 ? a : a - 0.05, b === h.x0 ? b : b + 0.05, -1, 0.7, 0, 0.16); }
    const cut: P2[] = [[0, 2.8], [0.04, 2.84], [0.05, 2.94], [0.12, 3.0], [0.15, 3.06], [0.15, 3.15], [0, 3.2]];
    w.run(trim(LOW, 0.75), [[L[0], 0], [L[0], 0.1], [h.x0, 0.1], [h.x0, -0.9]], cut); w.run(trim(LOW, 0.75), [[h.x1, -0.9], [h.x1, 0.1], [R[1], 0.1], [R[1], 0]], cut);
    const c = (h.x0 + h.x1) / 2; w.box(trim(LOW, 0.75), c - 0.17, c + 0.17, 5.45, 5.72, 0, 0.12); w.box(trim(LOW, 0.75), c - 0.22, c + 0.22, 5.72, 6.1, 0, 0.26);
  });
  // cornisa, balaustrada con sus pilares, pináculos y gárgolas en forma de cañón
  const T = trim({ ...WALL, from: 15.5 }); w.run(T, [[-SHAFT, 0], [SHAFT, 0]], [[0, EAVES - 0.02], [0.05, EAVES + 0.01], [0.06, EAVES + 0.09], [0.13, EAVES + 0.13], [0.2, EAVES + 0.19], [0.21, EAVES + 0.27], [-0.35, EAVES + 0.28]]);
  const base = EAVES + 0.27, rail = base + 0.71, z = 0.0, posts = [-14.05, -10.65, -7.25, -3.75, 0.05, 3.85, 7.35, 10.75, 14.1], ends = [-SHAFT, ...posts, SHAFT];
  w.run(T, [[-SHAFT, z], [SHAFT, z]], [[-0.14, rail], [0.14, rail], [0.18, rail + 0.1], [0.18, rail + 0.2], [0.25, rail + 0.3], [0.25, rail + 0.45], [-0.25, rail + 0.45], [-0.25, rail + 0.3], [-0.18, rail + 0.2], [-0.14, rail]]);
  for (const x of posts) {
    w.box(T, x - 0.2, x + 0.2, base, rail + 0.02, z - 0.19, z + 0.19, 'TD'); w.turn(T, x, z, PINNACLE.map(([r, y]): P2 => [r, y + rail + 0.45]), 4, 45 * DEG);
    w.frame = (a, b, c) => [x - a, EAVES + 0.12 - 0.12 * b + c, 0.02 + b]; w.turn({ ...T, c: 0xb9a988 }, 0, 0, [[0.15, 0], [0.15, 0.14], [0.10, 0.2], [0.095, 0.66], [0.13, 0.7], [0.13, 0.78], [0.07, 0.78], [0.06, 0.7]], 8); w.frame = plain;
  }
  for (let i = 0; i + 1 < ends.length; i++) { const a = ends[i] + (i ? 0.2 : 0), b = ends[i + 1] - (i + 2 < ends.length ? 0.2 : 0), n = Math.round((b - a) / 0.56); for (let k = 0; k < n; k++) w.turn(T, a + ((k + 0.5) / n) * (b - a), z, BALUSTER.map(([r, y]): P2 => [r, y + base]), 8, 22.5 * DEG, false); }
}

/** Lo liso de las portadas: pedestales, arquitrabes, dados y cornisas con sus resaltes. Las columnas, los frisos y el follaje vienen tallados. */
function portals(w: Works) {
  const T = trim(LOW, 0.85), G: Skin = { ...LOW, lit: 0.95 };
  /** Lo mismo a los dos lados del eje `c`, y una moldura simétrica: `half`, la mitad derecha de su camino, de dentro afuera. */
  const both = (c: number, x0: number, x1: number, f: (a: number, b: number) => void) => { f(c + x0, c + x1); f(c - x1, c - x0); };
  const sides = (s: Skin, c: number, half: P2[], cut: P2[]) => { w.run(s, half.map(([x, z]): P2 => [c + x, z]), cut); w.run(s, [...half].reverse().map(([x, z]): P2 => [c - x, z]), cut); };
  const across = (s: Skin, c: number, half: P2[], cut: P2[]) => w.run(s, [...[...half].reverse().map(([x, z]): P2 => [c - x, z]), ...half.map(([x, z]): P2 => [c + x, z])], cut);
  const lid = (x0: number, x1: number, y: number, z: number) => w.face(T, [[x0, y, z], [x1, y, z], [x1, y, 0], [x0, y, 0]]);
  { // la grande
    const c = 0.15, foot: P2[] = [[1.59, 0], [1.59, 0.72], [2.76, 0.72], [2.76, 0.36], [3.05, 0.36], [3.05, 0]];
    sides({ ...G, top: 0.86 }, c, foot, [[0, -1], [0, 0.86]]); sides(T, c, foot, [[0, 0.86], [0.03, 0.88], [0.04, 0.92], [0.09, 0.96], [0.1, 0.99], [0.1, 1.035], [0, 1.045]]);
    both(c, 1.5, 2.86, (a, b) => lid(a, b, 1.04, 0.8)); both(c, 2.76, 3.13, (a, b) => lid(a, b, 1.04, 0.42));
    both(c, 1.44, 1.63, (a, b) => w.box(T, a, b, -1, 4.45, 0, 0.05, 'BTD')); both(c, 1.6, 2.64, (a, b) => w.box(T, a, b, 1.0, 5.36, 0, 0.12, 'BTD'));
    w.box(T, c - 1.62, c + 1.62, 4.42, 5.36, 0, 0.14, 'BT'); both(c, 2.62, 3.02, (a, b) => { w.box(T, a, b, 1.04, 1.13, 0, 0.26, 'BD'); w.box(T, a, b, 1.13, 1.2, 0, 0.22, 'BD'); });
    for (const x of [1.83, 2.38]) both(c, x - 0.2, x + 0.2, (a, b) => w.box(T, a, b, 4.93, 5.38, 0, 0.625, 'BT')); both(c, 1.58, 2.7, (a, b) => w.box(T, a, b, 5.36, 5.5, 0, 0.64, 'BT'));
    across(T, c, [[1.56, 0.16], [1.56, 0.64], [2.72, 0.64], [2.72, 0]], [[0, 5.36], [0, 5.44], [0.05, 5.46], [0.06, 5.5], [0.14, 5.55], [0.22, 5.585], [0.23, 5.64], [0.3, 5.7], [0.32, 5.76], [0.32, 5.85], [-0.3, 5.87]]);
  }
  for (const c of [-7.54, 7.76]) {
    const foot: P2[] = [[1.36, 0], [1.36, 0.54], [1.9, 0.54], [1.9, 0.22], [2.32, 0.22], [2.32, 0]], r = 1.21, n = 18, p = (q: number, i: number, z: number): P3 => { const a = (i / n - 0.5) * Math.PI; return [c + q * Math.sin(a), 2.85 + q * Math.cos(a), z]; };
    sides({ ...G, top: 0.84 }, c, foot, [[0, -1], [0, 0.84]]); sides(T, c, foot, [[0, 0.84], [0.03, 0.86], [0.04, 0.9], [0.09, 0.93], [0.1, 0.95], [0.1, 0.99], [0, 1.0]]);
    both(c, 1.27, 2.0, (a, b) => lid(a, b, 0.995, 0.62)); both(c, 1.9, 2.4, (a, b) => { lid(a, b, 0.995, 0.3); }); both(c, 1.88, 2.3, (a, b) => { w.box(T, a, b, 0.99, 1.08, 0, 0.23, 'BD'); w.box(T, a, b, 1.08, 1.15, 0, 0.19, 'BD'); });
    both(c, r, 1.42, (a, b) => w.box(T, a, b, -1, 2.72, 0, 0.09, 'BTD')); sides(T, c, [[r, -0.4], [r, 0.09], [1.43, 0.09], [1.43, 0]], [[0, 2.7], [0.03, 2.73], [0.035, 2.77], [0.07, 2.81], [0.07, 2.85], [0, 2.87]]);
    for (let i = 0; i < n; i++) { w.face(T, [p(r, i, 0), p(r, i + 1, 0), p(r, i + 1, 0.09), p(r, i, 0.09)]); w.face(T, [p(r, i, 0.09), p(r, i + 1, 0.09), p(1.27, i + 1, 0.09), p(1.27, i, 0.09)]); }
    both(c, 1.4, 1.86, (a, b) => w.box(T, a, b, 0.9, 4.44, 0, 0.1, 'BTD')); w.box(T, c - 2.12, c + 2.12, 4.42, 4.5, 0, 0.12, 'BFT');
    across(T, c, [[1.36, 0.14], [1.36, 0.47], [1.9, 0.47], [1.9, 0.12], [2.12, 0.12], [2.12, 0]], [[-0.3, 4.42], [0, 4.42], [0, 4.53], [0.03, 4.55], [0.04, 4.6], [-0.15, 4.61]]);
    both(c, 1.43, 1.83, (a, b) => w.box(T, a, b, 4.6, 5.02, 0, 0.485, 'BTD')); both(c, 1.8, 2.1, (a, b) => w.box(T, a, b, 4.6, 5.02, 0, 0.14, 'BTD'));
    across(T, c, [[1.39, 0.2], [1.39, 0.49], [1.87, 0.49], [1.87, 0.2], [2.1, 0.2], [2.1, 0]], [[-0.3, 4.98], [0, 4.98], [0, 5.02], [0.03, 5.04], [0.05, 5.08], [0.11, 5.14], [0.12, 5.18], [0.2, 5.24], [0.22, 5.29], [0.22, 5.38], [-0.3, 5.4]]);
  }
  // la ventana con reja y la puerta pequeña: pilastras, entablamento y dos ménsulas que flanquean la ventanita de arriba
  for (const h of [GRATED, SIDE_DOOR]) {
    const c = (h.x0 + h.x1) / 2; trimOf(w, T, h, 0.17, 0.04);
    both(c, 1.23, 1.69, (a, b) => { w.box(T, a, b, -1, 2.92, 0, 0.05, 'BTD'); w.box(T, a - 0.04, b + 0.04, -1, 0.34, 0, 0.11, 'BD'); w.box(T, a - 0.02, b + 0.02, 2.88, 2.95, 0, 0.12); w.box(T, a - 0.05, b + 0.05, 2.95, 3.02, 0, 0.16); w.box(T, a - 0.09, b + 0.09, 3.02, 3.1, 0, 0.2); });
    w.box(T, c - 1.72, c + 1.72, 3.1, 3.3, 0, 0.1); across(T, c, [[1.72, 0.1], [1.72, 0]], [[-0.1, 3.28], [0, 3.28], [0, 3.4], [0.04, 3.43], [0.06, 3.5], [0.16, 3.58], [0.3, 3.66], [0.32, 3.72], [0.36, 3.76], [0.36, 3.88], [0.38, 3.95], [-0.3, 3.96]]);
    both(c, 1.18, 1.58, (a, b) => w.box(T, a, b, 4.42, 4.5, 0, 0.2));
  }
  // umbrales y, detrás de las hojas, lo oscuro de dentro
  for (const h of [...PORTALS, SIDE_DOOR]) { const c = (h.x0 + h.x1) / 2, y = street(c, 0) + 0.02; w.box(LOW, h.x0, h.x1, -1, y, -0.5, 0.02, 'BLRD'); w.face(DARK, [[h.x0, y, -0.44], [h.x1, y, -0.44], [h.x1, h.y1, -0.44], [h.x0, h.y1, -0.44]]); }
  // la placa con el nombre de la plaza
  w.box({ ...T, c: 0x5a4a44 }, 16.18, 17.22, 3.70, 4.18, 0, 0.02); w.box({ ...T, c: 0xf3f1ea }, 16.22, 17.18, 3.74, 4.14, 0, 0.03); for (const [y, l] of [[4.0, 0.36], [3.86, 0.4]]) w.box({ ...T, c: 0x9c4a3c }, 16.7 - l, 16.7 + l, y - 0.025, y + 0.025, 0, 0.034, 'BLRTD');
}

const DARK: Skin = { c: 0x0c0f10, k: CARVED, lit: 0 };
/** Las puertas de un balcón, en el fondo de su hueco: el cuarterón de abajo, los largueros, el travesaño y, detrás de los cristales, unos visillos que cada cual corre a su manera. De noche se ven encendidos. */
function balconyDoors(w: Works, c: number, half: number, [y0, sill, top, y1]: [number, number, number, number], tone: number, lit: number, from: number, seed: number) {
  const wood: Skin = { c: tone, k: CARVED, lit: 0.4, from }, cloth: Skin = { c: 0xe4e6ea, k: CARVED, lit, from }, z = -0.25, back = -0.3, st = half * 0.15, a = c - half, b = c + half;
  w.box(wood, a, b, y0, sill, back, z, 'BLRD'); w.box(wood, a, b, top, top + 0.09, back, z, 'BLR'); for (const [l, r] of [[a, a + st], [c - st * 0.6, c + st * 0.6], [b - st, b]]) w.box(wood, l, r, sill, top, back, z, 'BTD');
  if (y1 > top + 0.1) w.face(DARK, [[a, top + 0.09, back], [b, top + 0.09, back], [b, y1, back], [a, y1, back]]);
  [[a + st, c - st * 0.6, 1], [b - st, c + st * 0.6, -1]].forEach(([l, r, e], i) => {
    const q = rnd(seed + i * 3.7), cover = q < 0.62 ? 1 : q < 0.85 ? 0.62 : 0.34, L = Math.abs(r - l) * cover, n = Math.max(3, Math.round(L / 0.075)), x = (j: number) => l + (e * L * j) / n, d = (j: number) => back - 0.004 + (j % 2 ? 0.014 : -0.012);
    for (let j = 0; j < n; j++) { const [p, o] = e > 0 ? [j, j + 1] : [j + 1, j]; w.face(cloth, [[x(p), sill, d(p)], [x(o), sill, d(o)], [x(o), top, d(o)], [x(p), top, d(p)]], [2.1, 2.1, 2.1, 2.1]); }
  });
}

/** La bóveda de arista bajo cada torre, con el arco de atrás, el suelo y los costados. */
/** El suelo de losas del callejón de detrás de un arco, de muro a muro y siguiendo la cuesta. */
function alley(w: Works, side: number) {
  const [l, r, end] = LANES[side < 0 ? 0 : 1], top = -DEEP - 0.2, N = Math.round((top - end) / 1.5), m = (l + r) / 2, y = (x: number, z: number) => street(x, z) + 0.17, s: Skin = { c: 0xaea48f, k: PAVING, s: 0.3, lit: 0.25 };
  for (let j = 0; j < N; j++) { const a = top + ((end - top) * j) / N, b = top + ((end - top) * (j + 1)) / N; for (const [p, q] of [[l, m], [m, r]]) w.face(s, [[p, y(p, a), a], [q, y(q, a), a], [q, y(q, b), b], [p, y(p, b), b]]); }
  for (const [p, q] of [[l, m], [m, r]]) w.face(s, [[q, y(q, end) - 0.3, end], [p, y(p, end) - 0.3, end], [p, y(p, end), end], [q, y(q, end), end]]);
}
function passage(w: Works, side: number) {
  const h = ARCHES[side < 0 ? 0 : 1], s: Skin = { ...LOW, c: 0x8f8068, s: 0.52 + side * 0.1, lit: 1 }, c = (h.x0 + h.x1) / 2, r = 2.55, sp = h.y1 - h.arch!, up = 2.45, z0 = -0.9, z1 = -6.2, half = (z0 - z1) / 2, zc = (z0 + z1) / 2, x0 = c - r, x1 = c + r, N = 12;
  const A: P2 = [h.x0, 0], B: P2 = [h.x1, 0], whole: Hole = { ...h, x0: 0, x1: 4.6 };
  w.reveal({ ...s, c: 0xc2b396 }, A, B, whole, 0.9, h.x0 + WIDE, false); w.reveal(s, [h.x0, z1], [h.x1, z1], whole, 0.9, h.x0 + WIDE, false);
  const t = Array.from({ length: N + 1 }, (_, i) => (i / N) * Math.PI), X = t.map((a) => c - r * Math.cos(a)), Z = t.map((a) => zc - half * Math.cos(a)), y = (i: number, j: number) => sp + up * Math.max(Math.sin(t[i]), Math.sin(t[j]));
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {                                          // las aristas van por las diagonales: cada cuadro se parte por la suya
    const p = (a: number, b: number): P3 => [X[a], y(a, b), Z[b]], q = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)], flip = (i < N / 2) === (j < N / 2);
    for (const k of flip ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]]) w.face(smooth(s), k.map((e) => q[e]));
  }
  for (let j = 0; j < N; j++) { const a = Z[j], b = Z[j + 1]; w.face(s, [[x0, -1, b], [x0, -1, a], [x0, y(0, j), a], [x0, y(0, j + 1), b]]); w.face(s, [[x1, -1, a], [x1, -1, b], [x1, y(0, j + 1), b], [x1, y(0, j), a]]); }
  const [j0, j1] = side < 0 ? [-18.5, h.x1] : [h.x0, 18.1]; w.face(s, [[j0, -1, -DEEP], [j1, -1, -DEEP], [j1, h.y1, -DEEP], [j0, h.y1, -DEEP]]);      // el muro del cuerpo entra en el hueco de los arcos (60 cm en el de la izquierda): el canto que los une
  const inner = arc(h, 16), outer = arc({ x0, x1, y0: 0, y1: sp + up, arch: up }, 16);                // y las caras de dentro de los dos arcos
  for (const [z, e] of [[z0, 1], [z1, -1]]) {
    const f = (P: P2[]) => w.face(s, (e > 0 ? [...P].reverse() : P).map(([a, b]): P3 => [a, b, z]));
    f([[x0, -1], [h.x0, -1], [h.x0, sp], [x0, sp]]); f([[h.x1, -1], [x1, -1], [x1, sp], [h.x1, sp]]); for (let i = 0; i < 16; i++) f([outer[i], inner[i], inner[i + 1], outer[i + 1]]);
  }
  const y0 = (x: number, z: number) => street(x, z) + 0.15, S = 6; for (let j = 0; j < S; j++) { const a = 0.15 - (j * 7.5) / S, b = 0.15 - ((j + 1) * 7.5) / S; for (const [l, m] of [[x0, c], [c, x1]]) w.face({ c: j ? 0x9a907d : 0xb8ad97, k: PAVING, s: 0.3, lit: 0.4 }, [[l, y0(l, a), a], [m, y0(m, a), a], [m, y0(m, b), b], [l, y0(l, b), b]]); }
}

/** Centro de la esfera del reloj. Las agujas van aparte, para que marquen la hora del juego. */
export const CLOCK: P3 = [TOWERS[1] + 0.05, 21.42, 0.05];
const ROMAN = ['I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
/** La esfera: blanca, con los números romanos mirando al centro. */
function clock(w: Works) {
  const [cx, cy] = CLOCK, white: Skin = { c: 0xf1f4f8, k: CARVED, lit: 1, from: 19 }, ink: Skin = { c: 0x15171a, k: CARVED, lit: 0.1 }, n = 36;
  w.face(white, Array.from({ length: n }, (_, i): P3 => { const a = (i / n) * TAU; return [cx + Math.cos(a) * 1.4, cy + Math.sin(a) * 1.4, 0.02]; }));
  ROMAN.forEach((t, i) => {
    const a = (i + 1) * 30 * DEG, S = Math.sin(a), C = Math.cos(a), H = 0.36, R = 0.88, wide = { I: 0.085, V: 0.19, X: 0.2 } as Record<string, number>, full = [...t].reduce((q, l) => q + wide[l], 0); let x = -full / 2;
    /** Un trazo de (x0, abajo) a (x1, arriba). */
    const line = (x0: number, x1: number, e: number) => { const p = (u: number, v: number): P3 => [cx + S * (R + v) + C * u, cy + C * (R + v) - S * u, 0.03]; w.face(ink, [p(x0 - e, 0), p(x0 + e, 0), p(x1 + e, H), p(x1 - e, H)]); };
    for (const l of t) { const m = x + wide[l] / 2, d = wide[l] / 2 - 0.02; if (l === 'I') line(m, m, 0.022); else if (l === 'V') { line(m, m - d, 0.026); line(m, m + d, 0.015); } else { line(m + d, m - d, 0.026); line(m - d, m + d, 0.015); } x += wide[l]; }
  });
}

/** Un óculo del campanario: dos huecos redondeados juntos, que hacen pico arriba y abajo. `r`: radio de cada uno, desde ejes a `d` metros del centro. */
function lobes(x: number, y0: number, y1: number, r: number, d: number): P2[] {
  const a = Math.PI - Math.acos(d / r), n = 7, A = y0 + 0.27, B = y1 - 0.27, one = (cx: number, cy: number, a0: number, a1: number): P2[] => Array.from({ length: n + 1 }, (_, i) => { const t = a0 + ((a1 - a0) * i) / n; return [x + cx + Math.cos(t) * r, cy + Math.sin(t) * r]; });
  return [...one(d, A, -a, 0), ...one(d, B, 0, a), ...one(-d, B, Math.PI - a, Math.PI).slice(1), ...one(-d, A, Math.PI, Math.PI + a).slice(0, -1)];
}
/** Los huecos de una cara del campanario: dos arcos hasta el suelo y dos óculos encima. */
export const SPLIT = 28.36, EYE: P2 = [29.05, 30.4];
function tower(w: Works, side: number) {
  const b = BELFRIES[side < 0 ? 0 : 1], s: Skin = { ...WALL, s: side < 0 ? 0.42 : 0.57 }, X0 = side < 0 ? -WIDE : SHAFT, X1 = X0 + WIDE - SHAFT, back: Hole = { ...ARCHES[side < 0 ? 0 : 1] }, T = trim(WALL, 0.8), Z = -DEEP, inn: Hole = hole(4.6, 0.85, 20.55, 21.65);
  // el costado de fuera, el de atrás, con su arco, y el que asoma sobre el tejado, con una ventanita
  w.wall({ ...LOW, lit: 0.25, top: TOP }, side < 0 ? [X0, Z] : [X1, 0], side < 0 ? [X0, 0] : [X1, Z], -1, TOP, [], side < 0 ? -DEEP : 2 * WIDE);
  w.wall({ ...LOW, top: TOP }, [X1, Z], [X0, Z], -1, TOP, [{ ...back, x0: X1 - back.x1, x1: X1 - back.x0 }], 60);
  const p: P2 = side < 0 ? [X1, 0] : [X0, Z], q: P2 = side < 0 ? [X1, Z] : [X0, 0]; w.wall({ ...s, top: TOP }, p, q, EAVES, TOP, [inn], side < 0 ? X1 + WIDE : X0 + WIDE - DEEP, GLOWS); w.reveal(s, p, q, inn, 0.3); w.glass(GLASS_IN, HOME, 0.3, p, q, inn, 0.28);
  // molduras y balcón corrido, sobre una media caña
  const ring: P2[] = [[X0, 0], [X1, 0], [X1, Z], [X0, Z]];
  w.run(T, ring, [[0, 23.78], [0.05, 23.84], [0.05, 23.98], [0.11, 24.03], [0.12, 24.2], [0.2, 24.27], [0.22, 24.4], [0.14, 24.42]], true);
  w.run({ ...T, lit: 0.45 }, ring, [[0.14, 24.42], [0.17, 24.55], [0.28, 24.72], [0.46, 24.86], [0.58, 24.92], [0.6, 24.98]], true); w.run(trim(BELL), ring, [[0.6, 24.98], [0.66, 25.0], [0.66, BELFRY - 0.03], [0.62, BELFRY], [-1.4, BELFRY]], true);
  // el medallón: en la torre de la derecha, el reloj
  w.ring(T, TOWERS[side < 0 ? 0 : 1] + (side < 0 ? -0.25 : 0.05), 21.42, 0, [[1.78, 0], [1.76, 0.07], [1.68, 0.12], [1.6, 0.12], [1.56, 0.07], [1.52, 0.07], [1.49, 0.11], [1.43, 0.11], [1.38, 0.0]], 40);

  if (side > 0) clock(w);

  const B = trim(BELL), IN: Skin = { ...BELL, c: 0x6d604e, lit: 0.6, s: 0.8 }, { half, face, bay } = b, thick = 0.5, diag = (half + face) * Math.SQRT1_2, dw = (half - face) * Math.SQRT1_2, ceil = 31.3, eyes = [-bay, bay].map((x) => lobes(x, ...EYE, 0.27, 0.255));
  const pier = (x0: number, x1: number, z: number) => { w.box(B, x0, x1, BELFRY, CROWN, z, z + 0.09, 'BT'); w.box(B, x0 - 0.04, x1 + 0.04, BELFRY, BELFRY + 0.4, z, z + 0.14); w.run(B, [[x0, z], [x0, z + 0.09], [x1, z + 0.09], [x1, z]], [[0, 30.58], [0.05, 30.62], [0.05, 30.68], [0, 30.71]]); };
  for (let k = 0; k < 4; k++) {
    w.frame = around(b, k * 90 * DEG);
    const a: P2 = [-face, half], e: P2 = [face, half], arches = [-bay, bay].map((x) => hole(x + face, 1.05, BELFRY, 27.87, 0.525)), top: P2[] = [[-face, SPLIT], [face, SPLIT], [face, CROWN], [-face, CROWN]];
    w.wall({ ...BELL, top: CROWN }, a, e, BELFRY, SPLIT, arches, k * 6 + 1); for (const h of arches) w.reveal({ ...BELL, lit: 0.7 }, a, e, h, thick, k * 6 + 1, false, 10);
    w.plate({ ...BELL, top: CROWN }, top, half - thick, half, eyes);
    const i = face - 0.21; w.wall(IN, [i, half - thick], [-i, half - thick], BELFRY, SPLIT, arches.map((h) => ({ ...h, x0: i + face - h.x1, x1: i + face - h.x0 })), 3);
    [-bay, bay].forEach((x, n) => { w.plate(B, lobes(x, ...EYE, 0.37, 0.255), half, half + 0.06, [eyes[n]], false); for (const o of [-1, 1]) w.box(B, x + o * 0.6 - 0.09, x + o * 0.6 + 0.09, 27.17, 27.3, half - 0.2, half + 0.07); w.box(B, x - 0.62, x + 0.62, 28.3, 28.42, half, half + 0.05); });
    pier(-face, -face + 0.53, half); pier(-0.225, 0.225, half); pier(face - 0.53, face, half);
    // la esquina cortada: las pilastras doblan por los dos lados y en medio, el botarel en voluta que baja hasta la esquina de la torre
    w.frame = around(b, (k * 90 + 45) * DEG); w.wall({ ...BELL, top: CROWN }, [-dw, diag], [dw, diag], BELFRY, CROWN, [], k * 6 + 5.3); w.wall(IN, [dw * 0.8, diag - thick], [-dw * 0.8, diag - thick], BELFRY, ceil);
    pier(-dw, -dw + 0.46, diag); pier(dw - 0.46, dw, diag);
    const f = w.frame, out: P2[] = [[0, 0], [1.14, 0], [1.14, 0.95], [1.24, 1.12], [1.27, 1.4], [1.2, 1.66], [1.04, 1.84], [0.84, 1.9], [0.66, 1.86], [0.58, 1.94], [0.56, 2.08], [0.4, 2.13], [0.24, 2.3], [0.12, 2.56], [0.05, 2.84], [0, 2.86]], niche: P2[] = [[0.12, 0.02], [0.5, 0.02], [0.5, 1.44], [0.45, 1.56], [0.31, 1.62], [0.17, 1.56], [0.12, 1.44]];
    w.frame = (x, y, z) => f(-z, y + BELFRY, x + diag); w.plate(B, out, -0.27, 0.27, [niche]);
    for (const o of [1, -1]) { w.frame = (x, y, z) => f(-o * z, y + BELFRY, o * x + diag); w.ring(B, o * 0.85, 1.46, 0.27, [[0.40, 0], [0.38, 0.05], [0.28, 0.05], [0.26, 0.02], [0.19, 0.02], [0.17, 0.07], [0.001, 0.09]], 14); }
    w.frame = plain;
  }
  const oct: P2[] = [[-face, half], [face, half], [half, face], [half, -face], [face, -half], [-face, -half], [-half, -face], [-half, face]]; w.frame = around(b, 0);
  w.face({ ...IN, c: 0x51453a }, [...oct].reverse().map(([x, z]): P3 => [x * 0.92, ceil, z * 0.92])); w.face({ c: 0x8d7f68, k: ASHLAR, lit: 0.5 }, oct.map(([x, z]): P3 => [x * 0.92, BELFRY + 0.02, z * 0.92]));
  w.run(B, oct, [[0.09, 31.28], [0.14, 31.32], [0.15, 31.44], [0.2, 31.48], [0.22, 31.62], [0.28, 31.7], [0.36, 31.9], [0.5, 32.1], [0.55, 32.24], [0.57, 32.42], [-0.4, 32.46]], true);
  // antepecho de piedra calada, con un pináculo en cada esquina
  const P = oct.map(([x, z]): P2 => [x * (1 + 0.1 / half), z * (1 + 0.1 / half)]);
  w.run(B, P, [[0.05, 32.42], [0.05, 32.58], [0, 32.62], [-0.2, 32.62]], true); w.run(B, P, [[-0.18, 33.1], [0, 33.1], [0.06, 33.16], [0.06, 33.3], [-0.24, 33.3], [-0.24, 33.16], [-0.18, 33.1]], true);
  P.forEach(([x, z], i) => {
    const q = P[(i + 1) % 8], L = Math.hypot(q[0] - x, q[1] - z), tx = (q[0] - x) / L, tz = (q[1] - z) / L, g = w.frame, sets = L > 2.5 ? 2 : 1, wide = L > 2.5 ? 1.0 : 0.72, slots = L > 2.5 ? 4 : 3, bar = wide / (slots * 2 + 1), gap = (L - sets * wide) / (sets + 1);
    w.turn(B, x * 0.985, z * 0.985, [[0.28, 32.6], [0.28, 33.28], [0.33, 33.32], [0.2, 33.44], [0.1, 33.62], [0.04, 33.88], [0.001, 33.95]], 4, Math.atan2(x, z) + 45 * DEG, false);
    w.frame = (a, y, c) => g(x + tx * a + tz * c, y, z + tz * a - tx * c);
    for (let j = 0; j <= sets; j++) { const a = j * (gap + wide); w.box(B, a, a + gap, 32.6, 33.12, -0.17, -0.03, 'TD'); if (j < sets) for (let k = 0; k < slots; k++) w.box(B, a + gap + bar * (2 * k + 1), a + gap + bar * (2 * k + 2), 32.6, 33.12, -0.17, -0.03, 'TD'); }
    w.frame = g;
  });
  w.frame = plain;
}

const DOME: P2 = [-0.9, -13.7], DRUM = 4.4, RIDGE = 21.3, RZ = -8.6, BACK = -25.9;
/** Los costados y la trasera del cuerpo central, el tejado y el tambor de la cúpula. */
function body(w: Works) {
  const bl: P2 = [-18.22, -26.9], br: P2 = [18.0, -24.85], fl: P2 = [-18.5, -DEEP], fr: P2 = [18.1, -DEEP], s: Skin = { ...LOW, s: 0.71, top: EAVES }, T = trim(LOW, 0.7);
  const side = (a: P2, b: P2, xs: number[], u: number, doors: number[] = []) => {
    const hs = [...xs.flatMap((x) => [...(doors.includes(x) ? [hole(x, 1.6, -1, 3.0)] : [hole(x, 1.1, 1.3, 2.9)]), hole(x, 1.3, NOBLE, 9.0), hole(x, 1.1, 11.6, 13.0), hole(x, 1.2, HIGH, 16.6)])]; w.wall(s, a, b, -1, EAVES, hs, u);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), t: P2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; w.frame = (x, y, z) => [a[0] + t[0] * x - t[1] * z, y, a[1] + t[1] * x + t[0] * z];
    hs.forEach((h, i) => { w.reveal(s, [0, 0], [L, 0], h, 0.3, u, h.y0 > 0); w.glass(GLASS_IN, HOME, rnd(i + u), [0, 0], [L, 0], h, 0.28); trimOf(w, T, h, 0.16, 0.05); });
    w.run(T, [[0, 0], [L, 0]], [[0, EAVES - 0.35], [0.06, EAVES - 0.3], [0.08, EAVES - 0.12], [0.3, EAVES + 0.05], [0.36, EAVES + 0.12], [0.36, EAVES + 0.24], [-0.3, EAVES + 0.3]]); w.frame = plain;
  };
  side(bl, fl, [4.2, 9.6, 15.2], 5); side(fr, br, [3.4, 8.6, 13.9], 40); side(br, bl, [2.2, 6.2, 10.2, 14.2, 18.15, 22.1, 26.1, 30.1, 34.1], 60, [18.15, 6.2, 30.1]);
  // el tejado: el faldón que se ve sobre la balaustrada, los dos de los lados y el de atrás
  const tile: Skin = { c: ROOF, k: ASHLAR, s: 0.23, lit: 0 }, dark: Skin = { ...tile, c: 0x7d4434 }, y0 = EAVES + 0.38, y1 = EAVES + 0.3, l = -15.2, r = 15.0;
  w.tiles(tile, [[-SHAFT, y0, -0.3], [SHAFT, y0, -0.3], [r, RIDGE, RZ], [l, RIDGE, RZ]], 0.24, 0.34);
  w.tiles(dark, [[SHAFT, y0, -0.3], [18.35, y1, -DEEP], [18.3, y1, BACK + 1], [r, RIDGE, RZ]], 0.24, 0.34); w.tiles(dark, [[-18.5, y1, BACK - 0.9], [-18.8, y1, -DEEP], [-SHAFT, y0, -0.3], [l, RIDGE, RZ]], 0.24, 0.34);
  w.tiles(tile, [[18.3, y1, BACK + 0.8], [-18.5, y1, BACK - 1.2], [l, RIDGE, RZ], [r, RIDGE, RZ]], 0.24, 0.34);
  w.turnBar({ ...tile, c: 0x9c5a40 }, [l, RIDGE, RZ], [r, RIDGE, RZ], 0.12);
  // el tambor de ladrillo, con una ventana en cada cara
  const B: Skin = { c: 0xc58f7c, k: BRICK, s: 0.31, lit: 0.5, from: 12, top: 24 }, side8 = 2 * DRUM * Math.tan(22.5 * DEG), q: Hole = hole(side8 / 2, 1.1, 21.3, 23.3);
  for (let k = 0; k < 8; k++) {
    const a = k * 45 * DEG, S = Math.sin(a), Q = Math.cos(a); w.frame = (x, y, z) => [DOME[0] + Q * x + S * z, y, DOME[1] - S * x + Q * z];
    const A: P2 = [-side8 / 2, DRUM], E: P2 = [side8 / 2, DRUM]; w.wall(B, A, E, 18.4, 24, [q], k * 4); w.reveal(B, A, E, q, 0.3); w.glass(GLASS_IN, HOME, 0.4 + k * 0.1, A, E, q, 0.26, [0.22, 0.25]);
    for (const e of [-1, 1]) w.box({ ...B, c: 0xcf9f8c }, e * (side8 / 2 - 0.25) - 0.25, e * (side8 / 2 - 0.25) + 0.25, 18.4, 24, DRUM, DRUM + 0.06, 'BTD');
    w.run({ ...B, lit: 0.3 }, [[-side8 / 2, DRUM], [side8 / 2, DRUM]], [[0, 23.6], [0.08, 23.62], [0.08, 23.74], [0.16, 23.76], [0.16, 23.88], [0.3, 23.9], [0.42, 23.98]]);
  }
  w.frame = plain;
}
/** Cerco liso alrededor de un hueco, en un muro que está en z = 0. */
function trimOf(w: Works, s: Skin, h: Hole, wide: number, out: number) {
  const { x0, x1, y0, y1 } = h, foot = y0 < 0 ? y0 : y0 - wide; w.plate(s, [[x0 - wide, foot], [x1 + wide, foot], [x1 + wide, y1 + wide], [x0 - wide, y1 + wide]], 0, out, [[[x0, y0 < 0 ? y0 + 0.01 : y0], [x1, y0 < 0 ? y0 + 0.01 : y0], [x1, y1], [x0, y1]]], false);
}

/** El edificio de al lado: once metros de piedra con tres filas de ventanas a cada altura, y luego uno de acero y vidrio. */
const ANNEX: [P2, P2, P2, P2] = [[24.13, 0], [57.46, -0.35], [57.18, -25.4], [23.09, -24.55]], NEW = 11, LID = 19.85;
export const STEEL_AT = Array.from({ length: 11 }, (_, i) => NEW + 0.12 + (i * (33.33 - NEW - 0.24)) / 10);
const annexFrame = (x: number, y: number, z: number): P3 => { const L = Math.hypot(33.33, 0.35), c = 33.33 / L, s = 0.35 / L; return [ANNEX[0][0] + c * x + s * z, y, -s * x + c * z]; };
function annex(w: Works) {
  const s: Skin = { ...LOW, c: 0xe2d3b0, s: 0.83, lit: 0.35, top: 18.4 }, T: Skin = { ...smooth(s), c: 0xe4d8bb }, SLAB: Skin = { ...smooth(s), c: 0xe6e2d8, lit: 0 }, white: Skin = { ...SLAB, c: 0xf0efea }, O: P2 = [0, 0], E: P2 = [NEW, 0], END = 33.33; w.frame = annexFrame;
  w.box({ ...white, c: 0x1c5fa6 }, 0.42, 1.12, 2.42, 2.88, 0, 0.09); w.box(white, 0.42, 1.12, 2.88, 3.02, 0, 0.09); for (let i = 0; i < 4; i++) w.box(white, 0.5, 0.98 - (i % 2) * 0.12, 2.48 + i * 0.1, 2.505 + i * 0.1, 0.06, 0.095, 'BLRTD');      // el letrero azul de las plazas y museos
  const cols = [2.25, 5.5, 8.75], hs = cols.flatMap((x) => [hole(x, 1.45, -1, 3.25), hole(x, 1.1, 4.8, 6.0), hole(x, 1.2, 7.1, 9.15), hole(x, 1.2, 10.7, 11.9), hole(x, 1.2, 12.9, 14.85), hole(x, 1.2, 15.95, 17.75)]);
  w.box(s, -0.16, 0.05, -1, 18.4, -0.5, 0, 'BLRTD'); w.wall(s, O, E, -1, 18.4, hs, 4); hs.forEach((h, i) => { const door = h.y0 < 0; w.reveal(T, O, E, h, door ? 0.35 : 0.28, 4, !door); w.glass(door ? 0x252b30 : 0x3c4046, HOME, rnd(i + 31), O, E, h, door ? 0.33 : 0.26); if (!door && h.y0 > 6.5) trimOf(w, T, h, 0.2, 0.06); });
  for (let i = 0; i < 34; i++) { const y = -0.2 + i * 0.54; if (y > 17.9) break; for (const x of [0.1, NEW - 0.95]) w.box(T, x, x + 0.85, y, y + 0.51, 0, 0.06); if (y < 5.8) for (const x of [3.35, 6.6]) w.box(T, x, x + 1.05, y, y + 0.51, 0, 0.06); }
  w.run(T, [O, E], [[0, 6.35], [0.10, 6.40], [0.12, 6.55], [0.18, 6.60], [0.18, 6.72], [0, 6.76]]); w.run(T, [O, E], [[0, 15.42], [0.06, 15.45], [0.10, 15.55], [0.10, 15.63], [0, 15.66]]); w.run(T, [[0, -0.02], O, E], [[0, 18.05], [0.06, 18.1], [0.10, 18.25], [0.30, 18.42], [0.42, 18.5], [0.42, 18.6]]);
  w.tiles({ c: 0xb79a7c, k: ASHLAR, lit: 0 }, [[-0.1, 18.6, 0.46], [NEW, 18.6, 0.46], [NEW, 19.0, -0.5], [-0.1, 19.0, -0.5]], 0.24, 0.3); w.wall({ ...T, lit: 0 }, [0, -0.45], [NEW, -0.45], 18.9, LID);
  // el de acero y vidrio: por bandas, de arriba abajo
  const A: P2 = [NEW, 0], B: P2 = [END, 0], W = END - NEW, pane = W / 10, band = (y0: number, y1: number, c: number, d: number, room = OFFICE, k = 1) => w.glass(c, room, 0.13 + y0 * 0.01, A, B, { x0: 0, x1: W, y0, y1 }, d, [pane / k, y1 - y0]);
  band(18.65, 19.45, 0x5d8296, 0.12, OFFICE, 3); band(13.4, 15.85, 0x20262a, 0.6); band(7.6, 10.1, 0x20262a, 0.6); band(5.35, 7.25, 0x6f8288, 0.12, OFFICE, 3);
  for (let i = 0; i < 10; i++) for (let k = 0; k < 4; k++) { const x = NEW + (i + k / 4) * pane; w.box({ ...SLAB, c: k % 2 ? 0xb7a06a : 0xc2ab74 }, x + 0.012, x + pane / 4 - 0.012, 16.3, 18.65, -0.14, -0.1, 'BLRTD'); }      // lamas doradas
  w.face({ ...SLAB, c: 0xc3d6cb }, [[NEW, 10.5, -0.1], [END, 10.5, -0.1], [END, 13.35, -0.1], [NEW, 13.35, -0.1]]);
  for (const [a, b] of [[15.85, 16.28], [10.1, 10.5], [7.25, 7.6], [19.45, LID - 0.12]]) w.box(white, NEW, END, a, b, -0.75, -0.02, 'BLR'); w.box({ ...SLAB, c: 0xb9b6ae }, NEW, END, 13.35, 13.42, -0.75, -0.04, 'BLR');
  const gate: Hole = { x0: 2.4, x1: 14.2, y0: -1, y1: 3.9 }; w.wall({ ...s, top: 5.35 }, A, B, -1, 5.35, [gate], 20); w.reveal(T, A, B, gate, 2.6, 20, false); w.glass(0x15181c, OFFICE, 0.7, A, B, { ...gate, y0: -0.4 }, 2.5, [1.45, 4.3]);
  // costados, trasera y azotea, con la caja de madera
  w.frame = plain; const [, p1, p2, p3] = ANNEX, back: Skin = { ...s, s: 0.9, lit: 0.2, top: LID }, wall = (a: P2, b: P2, xs: number[], y1: number) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), hs = xs.flatMap((x) => [4.8, 7.6, 10.9, 14.0].map((y) => hole(x, 1.4, y, y + 1.7))); w.wall(back, a, b, -1, y1, hs, 9); for (const h of hs) { w.reveal(back, a, b, h, 0.25); w.glass(0x3c4046, HOME, rnd(h.x0 + h.y0), a, b, h, 0.24); } return L; };
  wall(p1, p2, [3, 7.5, 12, 16.5, 21], LID); wall(p2, p3, [3, 7, 11, 15, 19, 23, 27, 31], LID); wall(p3, [23.18, -DEEP], [3.5, 8, 12.5], LID); w.wall(back, [23.18, -DEEP], [24.05, -DEEP], -1, LID); w.wall(back, [24.05, -DEEP], [24.13, 0], 17.5, LID);
  const lid = LID - 0.12; w.face({ c: 0xb4aea0, k: CONCRETE, lit: 0 }, [[24.13, lid, -0.4], [57.46, lid, -0.6], [57.18, lid, -25.4], [23.1, lid, -24.55]]); w.run({ ...T, lit: 0 }, [[24.13, -0.45], [NEW + 24.13, -0.45], [NEW + 24.13, -0.12], p1, p2, p3, [23.18, -DEEP]], [[0, LID - 0.12], [0.05, LID - 0.1], [0.05, LID + 0.08], [-0.25, LID + 0.08], [-0.25, lid]]);
  const wood = (a: P2, b: P2) => { const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.4); for (let i = 0; i < n; i++) { const at = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], p = at(i / n), q = at((i + 1) / n); w.face({ c: [0x7a5638, 0x6b4a30, 0x86613f, 0x5f4129][Math.floor(rnd(i * 3 + n) * 4)], k: CARVED, lit: 0 }, [[p[0], LID - 0.1, p[1]], [q[0], LID - 0.1, q[1]], [q[0], 22.6, q[1]], [p[0], 22.6, p[1]]]); } };
  const box: P2[] = [[25.6, -9.5], [31.4, -9.5], [31.4, -21.5], [25.6, -21.5]]; box.forEach((p, i) => wood(p, box[(i + 1) % 4])); w.face({ c: 0x9c968a, k: CONCRETE, lit: 0 }, box.map(([x, z]): P3 => [x, 22.55, z]));
}

/** Toda la piedra, por partes para no bloquear el juego. */
export async function hallWorks(rest: () => Promise<void> = async () => {}): Promise<THREE.BufferGeometry> {
  const w = new Works(street); front(w); await rest(); portals(w); await rest(); for (const s of [-1, 1]) { passage(w, s); alley(w, s); tower(w, s); await rest(); } body(w); await rest(); annex(w); await rest();
  return w.build();
}

/** La cúpula: ocho gajos de teja vidriada azul, con las limas y alguna teja suelta de color miel, y el remate blanco. */
export function hallDome(): THREE.BufferGeometry {
  const k = new Kit(), ROWS = 11, blue = [0x25324f, 0x2c3b5c, 0x1e2a44, 0x33466b].map((c) => new THREE.Color(c)), honey = [0xb98a55, 0xa9764a, 0xc79a63].map((c) => new THREE.Color(c)), white = new THREE.Color(0xe9e3d3);
  const R = (t: number) => (t < 0 ? 3.66 - t * 13 : 3.66 * Math.cos(t * 86 * DEG)), Y = (t: number) => (t < 0 ? 24.3 + t * 3.8 : 24.3 + 3.85 * Math.sin(t * 86 * DEG));      // por debajo de 0, el faldón que vuela sobre el tambor
  for (let f = 0; f < 8; f++) for (let j = -1; j < ROWS; j++) {
    const a0 = (f - 0.5) * 45 * DEG, a1 = a0 + 45 * DEG, n = Math.max(3, Math.round((R(Math.max(0, j / ROWS)) * 0.83) / 0.36)), at = (u: number, t: number): P3 => { const r = R(t) / Math.cos(22.5 * DEG) , x = (Math.sin(a0) * (1 - u) + Math.sin(a1) * u) * r, z = (Math.cos(a0) * (1 - u) + Math.cos(a1) * u) * r; return [DOME[0] + x, Y(t), DOME[1] + z]; };
    for (let i = 0; i < n; i++) {
      const edge = i === 0 || i === n - 1, q = rnd(f * 97 + j * 13 + i * 7.3), c = edge ? (j + f) % 2 ? honey[Math.floor(q * 3)] : blue[1] : q > 0.94 ? honey[0] : blue[Math.floor(q * 4) & 3], u0 = i / n, u1 = (i + 1) / n, um = (u0 + u1) / 2, t0 = j / ROWS, t1 = (j + 1) / ROWS, lift = (p: P3): P3 => { const d = Math.hypot(p[0] - DOME[0], p[2] - DOME[1]) || 1; return [p[0] + ((p[0] - DOME[0]) / d) * 0.06, p[1] + 0.05, p[2] + ((p[2] - DOME[1]) / d) * 0.06]; };
      k.quad(c, 0.72, at(u0, t0), lift(at(um, t0)), lift(at(um, t1)), at(u0, t1)); k.quad(c, 1.05, lift(at(um, t0)), at(u1, t0), at(u1, t1), lift(at(um, t1)));
    }
  }
  k.prism((x, y, z) => [DOME[0] + x, y, DOME[1] + z], [[0.36, 28.1], [0.34, 28.44], [0.24, 28.62], [0.13, 28.84], [0.14, 28.94], [0.27, 29.0], [0.27, 29.06], [0.15, 29.12], [0.19, 29.24], [0.16, 29.36], [0.04, 29.48], [0.01, 29.6]], 10, white);
  return solid(k.pos, k.col);
}

/** Pletina de hierro que sigue una línea en el plano (hacia fuera, arriba), de `w` de ancho y `t` de canto. */
function ribbon(k: Kit, at: (x: number, y: number, z: number) => P3, line: P2[], w: number, t: number, c: THREE.Color) {
  const n = line.length, nor = line.map((_, i): P2 => { const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(-(b[1] - a[1]) / L) * t / 2, ((b[0] - a[0]) / L) * t / 2]; });
  for (let i = 0; i + 1 < n; i++) {
    const [p, q, u, v] = [line[i], line[i + 1], nor[i], nor[i + 1]], P = (x: number, o: P2, d: P2, e: number): P3 => at(x, o[1] + d[1] * e, o[0] + d[0] * e);
    k.quad(c, 1.0, P(-w / 2, p, u, 1), P(w / 2, p, u, 1), P(w / 2, q, v, 1), P(-w / 2, q, v, 1)); k.quad(c, 0.7, P(w / 2, p, u, -1), P(-w / 2, p, u, -1), P(-w / 2, q, v, -1), P(w / 2, q, v, -1));
    k.quad(c, 0.85, P(w / 2, p, u, 1), P(w / 2, p, u, -1), P(w / 2, q, v, -1), P(w / 2, q, v, 1)); k.quad(c, 0.85, P(-w / 2, p, u, -1), P(-w / 2, p, u, 1), P(-w / 2, q, v, 1), P(-w / 2, q, v, -1));
  }
}
const curl = (x: number, y: number, r0: number, r1: number, a0: number, a1: number, n: number): P2[] => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, a = (a0 + (a1 - a0) * t) * DEG, r = r0 + (r1 - r0) * t; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; });
/** Varilla redonda de un punto a otro. */
function rod(k: Kit, a: P3, b: P3, r: number, c: THREE.Color, n = 6) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(L)), v = new THREE.Vector3();
  k.prism((x, y, z) => { v.set(x, y, z).applyQuaternion(q); return [a[0] + v.x, a[1] + v.y, a[2] + v.z]; }, [[r, 0], [r, L]], n, c);
}
/** Astas de las cuatro banderas: dónde nacen, en el borde del balcón, y hacia dónde se inclinan. */
export const FLAGS: { x: number; tip: P3 }[] = [{ x: -5.15, tip: [-5.35, 11.75, 2.15] }, { x: 0.02, tip: [-0.05, 11.8, 2.2] }, { x: 4.95, tip: [5.05, 11.75, 2.15] }, { x: 14.75, tip: [15.15, 11.75, 2.1] }];
/** Una bandera: su color a `u` de su largo desde el asta y `v` de su alto (0-1), en `cols` × `rows` cuadros, y las figuras que lleva encima. `fall`: con cuánta pendiente cae, en grados. */
interface Flag { fall: number; cols: number; rows: number; color: (u: number, v: number) => number; marks: { c: number; p: P2[] }[] }
const star = (x: number, y: number, r: number): P2[] => Array.from({ length: 10 }, (_, i) => { const a = i * 36 * DEG, q = i % 2 ? r * 0.382 : r; return [x + (Math.sin(a) * q) / 1.5, y - Math.cos(a) * q]; });
const block = (c: number, x0: number, x1: number, y0: number, y1: number) => ({ c, p: [[x0, y1], [x1, y1], [x1, y0], [x0, y0]] as P2[] });
const oval = (c: number, x: number, y: number, rx: number, ry: number, n = 14, wave = 0) => ({ c, p: Array.from({ length: n }, (_, i): P2 => { const a = (i / n) * TAU, k = 1 + wave * (i % 2 ? -1 : 1); return [x + Math.sin(a) * rx * k, y + Math.cos(a) * ry * k]; }) });
const GOLD = 0xf0bf2c, RED = 0xc4161f;
/** La Comunidad Valenciana, España, Alicante y Europa, en el orden de `FLAGS`. */
const CLOTHS: Flag[] = [
  { fall: 68, cols: 24, rows: 9, color: (u, v) => (u < 0.25 ? 0x1f4fa0 : u < 0.292 ? RED : Math.floor(v * 9) % 2 ? RED : GOLD), marks: [...[0.14, 0.38, 0.62, 0.86].map((y) => ({ c: GOLD, p: [[0.05, y - 0.07], [0.20, y - 0.05], [0.14, y], [0.20, y + 0.05], [0.05, y + 0.07], [0.08, y]] as P2[] }))] },
  { fall: 44, cols: 20, rows: 8, color: (_, v) => (v < 0.25 || v > 0.75 ? RED : GOLD), marks: [block(0xa91d22, 0.285, 0.335, 0.42, 0.52), block(0xece4d2, 0.335, 0.385, 0.42, 0.52), block(0xd9a441, 0.285, 0.335, 0.52, 0.62), block(0xa91d22, 0.335, 0.385, 0.52, 0.62), block(0xd8d2c4, 0.245, 0.262, 0.42, 0.66), block(0xd8d2c4, 0.408, 0.425, 0.42, 0.66), block(0xa91d22, 0.236, 0.271, 0.50, 0.535), block(0xa91d22, 0.399, 0.434, 0.50, 0.535),
    { c: 0xb8862c, p: [[0.292, 0.415], [0.378, 0.415], [0.392, 0.35], [0.335, 0.31], [0.278, 0.35]] }, oval(0x3b5fa8, 0.335, 0.52, 0.016, 0.026, 8)] },
  { fall: 52, cols: 20, rows: 8, color: (_, v) => (v < 0.5 ? 0xf3f3f1 : 0x24349a), marks: [oval(GOLD, 0.5, 0.5, 0.135, 0.235, 24, 0.09), oval(0xa82a24, 0.5, 0.5, 0.1, 0.175, 16), oval(0xbfdcec, 0.5, 0.49, 0.078, 0.135, 14), { c: 0x9a7a4c, p: [[0.432, 0.56], [0.568, 0.56], [0.545, 0.49], [0.505, 0.455], [0.46, 0.49]] }, block(0xe9dcae, 0.478, 0.522, 0.4, 0.475), block(0xe9dcae, 0.488, 0.512, 0.375, 0.41), block(0x2d5fa8, 0.44, 0.56, 0.56, 0.6), { c: GOLD, p: [[0.45, 0.27], [0.55, 0.27], [0.57, 0.2], [0.53, 0.225], [0.5, 0.185], [0.47, 0.225], [0.43, 0.2]] }] },
  { fall: 49, cols: 20, rows: 6, color: () => 0x27318f, marks: Array.from({ length: 12 }, (_, i) => ({ c: 0xf6cf1e, p: star(0.5 + (Math.sin(i * 30 * DEG) / 3) / 1.5, 0.5 - Math.cos(i * 30 * DEG) / 3, 0.062) })) },
];
/** El paño: cuelga de lo alto del asta, sale con algo de brisa y, cuanto más cae, más se recoge en pliegues. Devuelve puntos, colores y hacia dónde mira cada uno. */
function cloth(f: Flag, foot: P3, tip: P3, seed: number): { pos: number[]; col: number[]; nor: number[] } {
  const L = 3, H = 2, V = (a: P3) => new THREE.Vector3(...a), down = V(foot).sub(V(tip)).normalize(), out = 0.3, h = new THREE.Vector3(-Math.cos(out), 0, Math.sin(out)), side = new THREE.Vector3(h.z, 0, -h.x), N = 40, top = [V(tip).addScaledVector(down, 0.12)], sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const slope = (u: number) => f.fall * DEG * (0.62 + 0.38 * sm(0, 0.55, u) - 0.16 * sm(0.6, 1, u)), squeeze = Math.min(0.62, Math.max(0, (f.fall - 46) / 36));
  for (let i = 0; i < N; i++) { const a = slope((i + 0.5) / N); top.push(top[i].clone().addScaledVector(h, (Math.cos(a) * L) / N).add(new THREE.Vector3(0, (-Math.sin(a) * L) / N, 0))); }
  const at = (u: number, v: number) => {
    const q = u * N, i = Math.min(N - 1, Math.max(0, Math.floor(q))), a = slope(u), s = sm(0, 0.75, u), across = h.clone().multiplyScalar(-Math.sin(a)).add(new THREE.Vector3(0, -Math.cos(a), 0)), e = down.clone().multiplyScalar(1 - s).add(across.multiplyScalar(s)).normalize().multiplyScalar(1 - squeeze * s);
    const wave = (0.015 + 0.11 * s + 0.10 * squeeze * s) * Math.sin(TAU * (v * (1.1 + 1.5 * squeeze) + u * 1.25) + seed) + 0.07 * s * Math.sin(TAU * (u * 2.1 - v * 0.5) + seed * 1.7);
    return top[i].clone().lerp(top[i + 1], q - i).addScaledVector(e, v * H).addScaledVector(side, wave);
  };
  const normal = (u: number, v: number) => at(u + 0.01, v).sub(at(u - 0.01, v)).cross(at(u, v + 0.01).sub(at(u, v - 0.01))).normalize(), r = { pos: [] as number[], col: [] as number[], nor: [] as number[] }, C = new THREE.Color();
  const put = (c: number, u: number, v: number, lift: number) => { const n = normal(u, v), p = at(u, v).addScaledVector(n, lift); C.set(c); r.pos.push(p.x, p.y, p.z); r.col.push(C.r, C.g, C.b); r.nor.push(n.x, n.y, n.z); };
  const { cols, rows } = f; for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const c = f.color((i + 0.5) / cols, (j + 0.5) / rows); for (const [a, b] of [[0, 0], [1, 1], [0, 1], [0, 0], [1, 0], [1, 1]]) put(c, (i + a) / cols, (j + b) / rows, 0); }
  f.marks.forEach(({ c, p: line }, k) => { const p = line.reduce((a, q, i) => { const o = line[(i + 1) % line.length]; return a + q[0] * o[1] - o[0] * q[1]; }, 0) > 0 ? line : [...line].reverse(), m: P2 = [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length], l = 0.006 + 0.0025 * k * (f.marks.length > 11 ? 0 : 1); p.forEach((q, i) => { const o = p[(i + 1) % p.length]; for (const e of [l, -l]) for (const w of [m, q, o]) put(c, w[0], w[1], e); }); });
  return r;
}
/** Dónde cuelgan los faroles de los arcos. */
export const LANTERNS: P3[] = TOWERS.map((x) => [x, 4.55, -0.75]);

/** Hierro y acero: losas y ménsulas de los balcones, astas, faroles, la campana y los montantes del edificio de al lado. */
export function hallIron(): THREE.BufferGeometry {
  const k = new Kit(), at = (x: number, y: number, z: number): P3 => [x, y, z], brass = new THREE.Color(0xb08d3f), white = new THREE.Color(0xe8e8e4), bronze = new THREE.Color(0x4d5a45), glow = new THREE.Color(0xf6e2b0);
  const S: P2[] = [[0.94, -0.03], [0.80, -0.07], [0.62, -0.17], [0.47, -0.33], [0.36, -0.52], [0.22, -0.70], [0.09, -0.84], [0.045, -1.0]], lip = curl(0.83, -0.17, 0.15, 0.035, 75, -330, 7), foot = curl(0.15, -0.99, 0.10, 0.03, 175, 520, 5), eye = curl(0.22, -0.23, 0.17, 0.05, 80, -280, 7);
  for (const [a, b] of RUNS) {
    const n = Math.max(3, Math.round((b - a) / 1.0));
    k.box(at, [a - 0.04, NOBLE - 0.06, 0], [b + 0.04, NOBLE, OUT + 0.05], IRON); k.box(at, [a, NOBLE - 0.17, OUT - 0.03], [b, NOBLE - 0.06, OUT + 0.02], IRON); k.box(at, [a, NOBLE - 0.16, 0], [b, NOBLE - 0.06, 0.05], IRON);
    for (let i = 0; i <= n; i++) {
      const x = a + 0.05 + ((b - a - 0.1) * i) / n, f = (u: number, y: number, z: number): P3 => [x + u, NOBLE - 0.1 + y, z];
      k.box(f, [-0.025, -0.03, 0], [0.025, 0.03, OUT], IRON); for (const l of [S, lip, foot, eye]) ribbon(k, f, l, 0.05, 0.035, IRON);
      k.box(f, [-0.03, -1.08, 0], [0.03, 0, 0.03], IRON); for (const [u, v] of [[0.56, -0.23], [0.30, -0.62]]) { k.tri(IRON, 1.15, f(-0.07, v + 0.05, u), f(0.07, v + 0.05, u), f(0, v - 0.13, u + 0.12)); k.tri(IRON, 1.05, f(-0.08, v, u - 0.02), f(0.08, v, u - 0.02), f(0, v + 0.14, u + 0.12)); }      // hojas de acanto
    }
    for (const x of [a, b]) k.prism((u, y, z) => [x + u, NOBLE + 0.97 + y, OUT + z], [[0.02, 0], [0.02, 0.04], [0.045, 0.06], [0.055, 0.095], [0.045, 0.13], [0.012, 0.15], [0.004, 0.19]], 7, brass);
  }
  const ledge = (x: number, w: number, y: number, d: number) => { k.box(at, [x - w / 2 - 0.03, y - 0.09, 0], [x + w / 2 + 0.03, y, d + 0.03], IRON); for (const u of [-0.36, 0, 0.36]) k.box(at, [x + u * w - 0.03, y - 0.15, 0], [x + u * w + 0.03, y - 0.09, d], IRON); };
  for (const x of [...BAYS, ...TOWERS]) ledge(x, 2.1, HIGH, 0.36); for (const x of TOWERS) ledge(x, 1.8, 11.17, 0.36); for (const h of MEZZ) ledge((h.x0 + h.x1) / 2, 1.8, 3.98, 0.28);
  // la reja
  { const { x0, x1, y0, y1 } = GRATED, n = 17; for (let i = 0; i <= n; i++) rod(k, [x0 + ((x1 - x0) * i) / n, y0, -0.06], [x0 + ((x1 - x0) * i) / n, y1, -0.06], 0.011, IRON, 4); for (const y of [y0 + 0.08, 1.42, 1.95, 2.45, y1 - 0.05]) k.box(at, [x0, y - 0.014, -0.075], [x1, y + 0.014, -0.045], IRON); }
  for (const f of FLAGS) { const a: P3 = [f.x, NOBLE + 0.1, OUT + 0.06], b = f.tip; rod(k, a, b, 0.038, white, 8); k.prism((x, y, z) => [b[0] + x, b[1] + y, b[2] + z], [[0.05, 0], [0.06, 0.04], [0.04, 0.09], [0.001, 0.11]], 6, white); k.box(at, [f.x - 0.05, NOBLE - 0.15, OUT - 0.02], [f.x + 0.05, NOBLE + 0.35, OUT + 0.11], IRON); }
  for (const [x, y, z] of LANTERNS) {
    const f = (a: number, b: number, c: number): P3 => [x + a, y + b, z + c]; k.prism(f, [[0.02, 0.52], [0.02, 0.9]], 5, IRON); k.prism(f, [[0.04, -0.3], [0.13, -0.24], [0.13, -0.2]], 6, IRON); k.prism(f, [[0.12, -0.2], [0.19, 0.22]], 6, glow); k.prism(f, [[0.24, 0.22], [0.22, 0.27], [0.13, 0.40], [0.10, 0.42], [0.11, 0.48], [0.03, 0.56]], 6, IRON);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; rod(k, f(Math.sin(a) * 0.125, -0.2, Math.cos(a) * 0.125), f(Math.sin(a) * 0.195, 0.22, Math.cos(a) * 0.195), 0.011, IRON, 3); }
  }
  const { x: bx, half: bh } = BELFRIES[1], bz = -SET - bh; k.prism((x, y, z) => [bx + x, y, bz + z], [[0.55, 28.75], [0.52, 28.82], [0.43, 29.0], [0.37, 29.35], [0.33, 29.62], [0.22, 29.78], [0.08, 29.84], [0.08, 30.1]], 12, bronze); k.box(at, [bx - bh + 0.2, 30.05, bz - 0.09], [bx + bh - 0.2, 30.25, bz + 0.09], new THREE.Color(0x5b4632));
  const flags = FLAGS.map((f, i) => cloth(CLOTHS[i], [f.x, NOBLE + 0.1, OUT + 0.06], f.tip, i * 2.3 + 0.7));
  for (const u of STEEL_AT) { k.box(annexFrame, [u - 0.045, 5.3, -0.75], [u + 0.045, LID - 0.1, 0.16], STEEL); }
  for (const y of [5.32, 7.24, 18.64]) k.box(annexFrame, [NEW, y - 0.04, -0.15], [33.33, y + 0.04, 0.0], STEEL); for (const y of [8.35, 14.35]) k.box(annexFrame, [NEW, y - 0.02, -0.5], [33.33, y + 0.02, -0.46], STEEL);
  const n = k.pos.length; for (const f of flags) { for (const v of f.pos) k.pos.push(v); for (const v of f.col) k.col.push(v); }      // el paño lleva sus propias normales: así se ve liso y no a cuadros
  const g = solid(k.pos, k.col), N = g.attributes.normal.array as Float32Array; let o = n; for (const f of flags) { N.set(f.nor, o); o += f.nor.length; }
  return g;
}
/** Las agujas del reloj, a las doce: la de las horas y la de los minutos, cada una con sus dos varillas y su contrapeso. */
export function clockHands(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const c = new THREE.Color(0x101214), one = (long: number, wide: number, z: number) => {
    const k = new Kit(), at = (x: number, y: number, q: number): P3 => [x, y, z + q]; for (const e of [-1, 1]) k.box(at, [e * wide - 0.014, -0.26, 0], [e * wide + 0.014, long - 0.1, 0.015], c); k.box(at, [-wide - 0.014, -0.28, 0], [wide + 0.014, -0.2, 0.015], c);
    k.tri(c, 1, at(-wide - 0.014, long - 0.1, 0.015), at(wide + 0.014, long - 0.1, 0.015), at(0, long, 0.015)); k.prism((x, y, q) => [x, q, z + y], [[0.075, 0], [0.075, 0.025]], 12, c); return solid(k.pos, k.col);
  };
  return [one(0.84, 0.045, 0), one(1.24, 0.034, 0.03)];
}

/** Barandillas (balconies.ts): el balcón corrido, las de los pisos altos y las cuatro caras de cada campanario. */
export function hallRails(): Balconies {
  const out: Balconies = { at: [], look: [] }, put = (x: number, z: number, y: number, a: number, w: number, d: number, h: number, kind: number, flags = 0) => {
    const [X, Z] = toWorld(x, z), nx = Math.sin(a), nz = Math.cos(a); out.at.push(X, HALL.y + y, Z, CO * nx + SI * nz, CO * nz - SI * nx, w, d, h); out.look.push(kind, 0, 0, BARE | ALWAYS | flags, Math.floor(rnd(x + y) * 255), 0, 0, 0);
  };
  for (const [a, b] of RUNS) put(a, 0, NOBLE, 0, b - a, OUT, 0.95, KNOTTED);
  for (const x of [...BAYS, ...TOWERS]) put(x - 1.05, 0, HIGH, 0, 2.1, 0.36, 0.94, KNOTTED); for (const x of TOWERS) put(x - 0.9, 0, 11.17, 0, 1.8, 0.36, 0.74, KNOTTED); for (const h of MEZZ) put((h.x0 + h.x1) / 2 - 0.9, 0, 3.98, 0, 1.8, 0.28, 0.76, KNOTTED);
  for (const x0 of [-WIDE, SHAFT]) { const l = x0 - 0.58, r = x0 + WIDE - SHAFT + 0.58, f = 0.58, b = -DEEP - 0.58; for (const [x, z, a, w] of [[l, f, 0, r - l], [r, f, 90, f - b], [r, b, 180, r - l], [l, b, 270, f - b]]) put(x, z, BELFRY, a * DEG, w, 0.02, 1.05, KNOTTED, NEXT_L | NEXT_R); }
  return out;
}

/** Las piezas del fichero, en su orden (tools/monuments/ayuntamiento.py). */
export const PIECES = { noble: 0, alto: 1, lateral: 2, central: 3, salomonica: 4, estriada: 5, porton: 6, portoncillo: 7, puerta: 8, contraventana: 9, escudo: 10, cervantes: 11, lapida: 12, pilastra: 13, corbel: 14, capitel: 15, colgante: 16 };
/** Dónde va cada talla: los portones y las contraventanas; las portadas; los marcos del piso noble y el escudo; los del piso alto; y los campanarios. */
export function hallCarvings(): Record<'wood' | 'low' | 'noble' | 'high' | 'bell', Put[]> {
  const P = PIECES, wood: Put[] = [], low: Put[] = [], bell: Put[] = [], at = (piece: number, x: number, y = 0, z = 0, o: Partial<Put> = {}): Put => ({ piece, x, y, z, ...o }), mid = (h: Hole) => (h.x0 + h.x1) / 2;
  for (const [h, piece, z] of [[PORTALS[0], P.porton, -0.41], [PORTALS[1], P.portoncillo, -0.41], [PORTALS[2], P.portoncillo, -0.41], [SIDE_DOOR, P.puerta, -0.3]] as const) { const y = street(mid(h), 0); wood.push(...both(at(piece, mid(h), y, z, { tall: (h.y1 - y) / h.y1 }))); }      // hasta el suelo, que baja hacia la derecha
  /** Una hoja de `a` a `b` (en planta), con sus dos caras. */
  const leaf = (a: P2, b: P2, y: number, tall: number) => { const t = Math.atan2(a[1] - b[1], b[0] - a[0]), o = { wide: Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.43, tall: tall / 2.82 }; wood.push(at(P.contraventana, a[0], y, a[1], { ...o, turn: t }), at(P.contraventana, b[0], y, b[1], { ...o, turn: t + Math.PI })); };
  /** Una contraventana de dos hojas plegadas al lado `e` de un hueco: la de delante, de `i` a `o` metros del eje, y la que entra hacia la puerta. */
  const pair = (c: number, e: number, i: number, o: number, z: number, skew: number, y: number, tall: number, deep: number) => { const a: P2 = [c + e * i, z], b: P2 = [c + e * o, z + skew]; if (e > 0) leaf(a, b, y, tall); else leaf(b, a, y, tall); leaf([a[0] + e * 0.03, z - 0.01], [a[0] + e * 0.09, z - deep], y, tall); };
  for (const c of [...BAYS, ...TOWERS]) for (const e of [-1, 1]) {
    const r = rnd(c * 3.1 + e), q = rnd(c * 5.7 + e * 2.3);
    if (r < 0.62) pair(c, e, 0.58 + 0.06 * q, 0.99 + 0.06 * q, 0.15, 0.10 * (q - 0.4), NOBLE + 0.02, 2.84, 0.4); else pair(c, e, 0.38 + 0.08 * q, 0.77, 0.045, 0.02, NOBLE + 0.02, 2.84, 0.3);
    if (r < 0.2) pair(c, e, 0.62, 0.92, 0.07, 0.03 * q, HIGH + 0.02, 2.3, 0.3); else if (r > 0.93) { const m = c + e * 0.36; leaf([m - 0.29, -0.05 - 0.06 * q], [m, 0.02], HIGH + 0.02, 2.3); leaf([m, 0.02], [m + 0.29, -0.05 - 0.06 * q], HIGH + 0.02, 2.3); } else pair(c, e, 0.35 + 0.05 * q, 0.655, 0.015, 0.02 * q, HIGH + 0.02, 2.3, 0.24);
  }
  for (const c of TOWERS) for (const e of [-1, 1]) pair(c, e, 0.27, 0.53, 0.015, 0.02, 11.19, 2.05, 0.24);
  for (const [i, h] of MEZZ.entries()) { const c = mid(h), w = (h.x1 - h.x0) / 2 - 0.01; leaf([c + 0.004, -0.1], [c + w, -0.1], 4.0, 1.53); if (i) leaf([c - w + 0.03, -0.02], [c - w + 0.09, -0.28], 4.0, 1.53); else leaf([c - w, -0.1], [c - 0.004, -0.1], 4.0, 1.53); }
  for (const h of PORTALS.slice(1)) { const c = mid(h); low.push(...both(at(P.lateral, c)), at(P.estriada, c - 1.63, 0, 0.27), at(P.estriada, c + 1.63, 0, 0.27)); }
  const m = mid(PORTALS[0]); low.push(...both(at(P.central, m))); [-2.38, -1.83, 1.83, 2.38].forEach((x, i) => low.push(at(P.salomonica, m + x, 0, 0.42, { flip: i % 2 === 1 })));
  low.push(at(P.cervantes, 4.35), at(P.lapida, -4.07, 3.17));
  for (const h of [GRATED, SIDE_DOOR]) { const c = mid(h); for (const e of [-1, 1]) low.push(at(P.pilastra, c + e * 1.46, -0.05, 0.005), at(P.corbel, c + e * 1.38, 4.52, 0, { wide: 1.35, tall: 1.05 })); low.push(at(P.colgante, c, 3.47, 0.44, { wide: 1.6, tall: 0.95 })); }
  BELFRIES.forEach((b) => {
    const dw = (b.half - b.face) * Math.SQRT1_2, diag = (b.half + b.face) * Math.SQRT1_2;
    for (let k = 0; k < 4; k++) for (const [corner, z, xs] of [[0, b.half, [0.265 - b.face, 0, b.face - 0.265]], [45, diag, [0.23 - dw, dw - 0.23]]] as [number, number, number[]][]) {
      const a = (k * 90 + corner) * DEG, f = around(b, a), put = (piece: number, x: number, y: number, dz: number, o: Partial<Put> = {}) => bell.push(at(piece, ...f(x, y, z + dz), { turn: a, ...o }));
      for (const x of xs) put(P.capitel, x, 30.64, 0); if (corner) { put(P.colgante, 0, 29.5, 0, { wide: 1.2, tall: 2.1 }); continue; }
      for (const x of [-b.bay, b.bay]) { put(P.colgante, x, 28.40, 0, { wide: 0.62 }); put(P.colgante, x, 30.44, 0, { wide: 1.7, tall: 0.9 }); }
    }
  });
  return { wood, low, noble: [...[...BAYS, ...TOWERS].flatMap((c) => both(at(P.noble, c))), ...both(at(P.escudo, 0.08))], high: [...BAYS, ...TOWERS].flatMap((c) => both(at(P.alto, c))), bell };
}
/** Cuánto más devuelven la luz las tallas de cada grupo cuando se encienden los focos del balcón y los de los campanarios. */
export const HALL_LIGHT = { wood: new THREE.Color(1, 1, 1), low: new THREE.Color(1, 1, 1), noble: new THREE.Color(1, 1, 1), high: new THREE.Color(1, 1, 1), bell: new THREE.Color(1, 1, 1) };
/** `k`, de 0 (de día) a 1. */
export function hallLight(k: number) {
  const l = HALL_LIGHT, set = (c: THREE.Color, r: number, g: number, b: number) => c.setRGB(1 + r * k, 1 + g * k, 1 + b * k);
  set(l.wood, 0.15, 0.1, 0.05); set(l.low, 1.5, 1.02, 0.5); set(l.noble, 4.2, 3.2, 2.0); set(l.high, 3.6, 2.8, 1.8); set(l.bell, 5, 3.7, 2.2);
}

/** El edificio que traía la zona. */
const OLD = 265207919;
/** Qué se quita de cada malla de la zona: los triángulos que quedan enteros a estos metros del edificio viejo. Los muros van justos, que el vecino está pared con pared; la sombra y el camino del suelo (0), solo los de detrás de los arcos. */
export const DROP: Record<string, number> = { Landmark: 6, Walls: 0.06, Roofs: 0.06, Signs: 0.4, AO: 0, Sidewalk: 0 };
/** ¿Está ese punto en el solar del edificio, o a menos de `m` metros? */
export const onSite = (x: number, z: number, m = 0) => { const [u, v] = toHall(x, z), box = (a: number, b: number, c: number, d: number) => u > a - m && u < b + m && v > c - m && v < d + m; return box(-24.13, 24.13, -7.25, 0) || box(-18.65, 18.13, -26.93, 0) || box(23.08, 57.47, -25.42, 0); };
/** El camino que había en los callejones y su sombra de contacto, que se quedaban flotando sobre las losas. */
const inLane = (x: number, z: number) => { const [u, v] = toHall(x, z); return LANES.some(([a, b, end]) => u > a - 1.2 && u < b + 1.2 && v < -6.9 && v > end - 1); };
/** Lo que sobresale cada portada a la altura de un coche: eje, media anchura y fondo. */
const JUTS: P3[] = [[-7.54, 2.1, 0.64], [0.15, 2.86, 0.82], [7.76, 2.1, 0.64]];
/** Quita del suelo lo que estorba (las farolas que había pegadas a la fachada) y cambia el choque del edificio entero por el de sus muros: así se puede pasar por debajo de las torres. */
export function clearHall(col: PlazaTile & { buildings?: { id: number; h: number; p: P2[] }[] }): void {
  const [L, R] = ARCHES, block = (h: number, ...p: P2[]) => ({ id: OLD, h, p: [...p, p[0]].map((q) => toWorld(...q)) });
  col.buildings = [...(col.buildings ?? []).filter((b) => b.id !== OLD), block(20, [L.x1, 0], ...JUTS.flatMap(([c, w, z]): P2[] => [[c - w - z, 0], [c - w, z], [c + w, z], [c + w + z, 0]]), [R.x0, 0], [R.x0, -DEEP], [18.1, -DEEP], [18.0, -24.85], [-18.22, -26.9], [-18.5, -DEEP], [L.x1, -DEEP]), block(33, [-WIDE - 0.1, 0], [L.x0, 0], [L.x0, -DEEP], [-WIDE - 0.1, -DEEP]), block(20, [R.x1, 0], ANNEX[1], ANNEX[2], ANNEX[3], [23.18, -DEEP], [R.x1, -DEEP])];
  col.lamps = (col.lamps ?? []).filter((l) => !onSite(l[0], l[1], 2.5));
  const d = col.drive; if (!d) return;
  // Las casillas del mapa de paso son de 2 m y en los callejones quedaban agujeros: se abren todas las que los tocan (media diagonal, 1,42 m), y de los muros ya se encarga el choque
  const open = (text: string) => {
    const bits = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    for (let j = 0; j < d.nz; j++) for (let i = 0; i < d.nx; i++) { const [u, v] = toHall(d.x0 + (i + 0.5) * d.cell, d.z0 + (j + 0.5) * d.cell); if (LANES.some(([a, b, end]) => u > a - 1.42 && u < b + 1.42 && v > end - 1.42 && v < 2)) { const k = j * d.nx + i; bits[k >> 3] |= 1 << (7 - (k & 7)); } }
    let s = ''; for (let i = 0; i < bits.length; i += 4096) s += String.fromCharCode(...bits.subarray(i, i + 4096)); return btoa(s);
  };
  if (col.walk) col.walk = open(col.walk); if (d.bits) d.bits = open(d.bits);
}
/** Quita de una malla de la zona lo que era del edificio viejo (`DROP`). Devuelve cuántos triángulos. */
export function dropHall(name: string, geo: THREE.BufferGeometry, scale: THREE.Vector3, offset: THREE.Vector3): number {
  const p = geo.attributes.position, idx = geo.index, m = DROP[name]; if (!idx || m === undefined) return 0;
  const ia = idx.array, on = new Uint8Array(p.count), rest: number[] = [], test = m === 0 ? inLane : (x: number, z: number) => onSite(x, z, m);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) * scale.x + offset.x, z = p.getZ(i) * scale.z + offset.z; on[i] = Math.abs(x - HALL.x) < 80 && Math.abs(z - HALL.z) < 80 && test(x, z) ? 1 : 0; }
  for (let i = 0; i < ia.length; i += 3) if (!(on[ia[i]] & on[ia[i + 1]] & on[ia[i + 2]])) rest.push(ia[i], ia[i + 1], ia[i + 2]);
  if (rest.length === ia.length) return 0;
  geo.setIndex(new THREE.BufferAttribute(new (ia.constructor as Uint32ArrayConstructor)(rest), 1));
  return (ia.length - rest.length) / 3;
}
