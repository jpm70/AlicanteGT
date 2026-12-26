import * as THREE from 'three';
import type { P3 } from './fountain';
import { ASHLAR, CARVED, GLASS, GRAIN, PAVING } from './stone';

/**
 * Obra de piedra levantada pieza a pieza: muros con sus huecos, molduras, torneados y cristales, ya con los datos que pide el material de stone.ts (su cabecera explica `aSt` y `aSk`).
 * Es para los edificios que se rehacen midiendo fotos: ahí ya se sabe por dónde va cada muro, de dónde sale la luz de noche y hasta dónde sube, y no hay que adivinarlo de la malla.
 */
export type P2 = [number, number];
export type Height = (x: number, z: number) => number;

/** Cómo es una cara: color, acabado, semilla de su despiece, cuánta luz recibe de noche (0-1, o según la altura) y desde qué altura (si falta, desde la calle), y dónde acaba el muro, que es de donde bajan los chorretones. */
export interface Skin { c: number; k: number; s?: number; lit?: number | ((y: number) => number); from?: number; top?: number }
/** Hueco de un muro, en metros desde su extremo izquierdo: de `x0` a `x1` y de `y0` a `y1`. `arch`: lo que sube su medio punto (o su elipse), que va incluido en el alto. */
export interface Hole { x0: number; x1: number; y0: number; y1: number; arch?: number }
/** Hueco de `w` metros centrado en `x`. */
export const hole = (x: number, w: number, y0: number, y1: number, arch?: number): Hole => ({ x0: x - w / 2, x1: x + w / 2, y0, y1, arch });
/** Puntos de su arco, de izquierda a derecha. */
export const arc = (h: Hole, n = 16): P2[] => Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * Math.PI, r = (h.x1 - h.x0) / 2; return [h.x0 + r - r * Math.cos(t), h.y1 - h.arch! + h.arch! * Math.sin(t)]; });

const uniq = (v: number[]) => [...new Set(v.map((q) => Math.round(q * 1e4) / 1e4))].sort((a, b) => a - b);

export class Works {
  private pos: number[] = []; private col: number[] = []; private st: number[] = []; private sk: number[] = []; private idx: number[] = [];
  private tone = new Map<number, [number, number, number]>();
  /** Ejes en los que se dibuja: por defecto, los del edificio. */
  frame: (x: number, y: number, z: number) => P3 = (x, y, z) => [x, y, z];
  /** `ground`: altura del suelo en cada sitio, en los ejes del edificio. */
  constructor(private ground: Height) {}
  get tris() { return this.idx.length / 3; }

  private put(p: P3, s: Skin, k: number, st: [number, number, number, number], e0: number, e1: number): number {
    let t = this.tone.get(s.c); if (!t) { const c = new THREE.Color(s.c); this.tone.set(s.c, t = [c.r * 255, c.g * 255, c.b * 255].map(Math.round) as [number, number, number]); }
    this.pos.push(...p); this.col.push(...t, Math.round((typeof s.lit === 'function' ? s.lit(p[1]) : s.lit ?? 1) * 255)); this.st.push(...st); this.sk.push(k, s.s ?? 0.37, e0, e1);
    return this.pos.length / 3 - 1;
  }
  /**
   * Cara plana y convexa, vista desde fuera en sentido contrario al de las agujas del reloj, en los ejes de `frame`. `u`: metros a lo largo del muro de cada punto; si falta, salen de hacia dónde mira.
   * Las que miran arriba no llevan despiece (salvo las losas) ni manchas de humedad.
   */
  face(s: Skin, P: P3[], u?: number[]) {
    const Q = P.map((p) => this.frame(...p)); let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    const L = Math.hypot(nx, ny, nz) || 1, H = Math.hypot(nx, nz), up = ny / L, hx = H > 0.05 * L ? nx / H : 0, hz = H > 0.05 * L ? nz / H : 1;
    const v = Q.map((q, i) => {
      if (up > 0.7) return this.put(q, s, s.k === PAVING ? PAVING : GRAIN, [q[0], q[2], 99, 99], 0, 10);
      const h = s.from === undefined ? q[1] - this.ground(q[0], q[2]) : q[1] - s.from;
      return this.put(q, s, s.k, [u ? u[i] : q[0] * hz - q[2] * hx, up < -0.7 ? q[2] : q[1], h, s.top === undefined ? 99 : s.top - q[1]], 0, 10);
    });
    for (let i = 1; i + 1 < v.length; i++) this.idx.push(v[0], v[i], v[i + 1]);
  }
  /** Tejado o cúpula: hileras de tejas de `w` × `h` metros a lo largo de la cara. `P`, de izquierda a derecha por abajo y luego por arriba. */
  tiles(s: Skin, P: P3[], w: number, h: number) {
    const Q = P.map((p) => this.frame(...p)), a = Q[0], n = P.length, ux = Q[1][0] - a[0], uy = Q[1][1] - a[1], uz = Q[1][2] - a[2], L = Math.hypot(ux, uy, uz), t = [ux / L, uy / L, uz / L];
    const v = Q.map((q) => { const d = [q[0] - a[0], q[1] - a[1], q[2] - a[2]], x = d[0] * t[0] + d[1] * t[1] + d[2] * t[2], y = Math.sqrt(Math.max(0, d[0] ** 2 + d[1] ** 2 + d[2] ** 2 - x * x)); return this.put(q, s, ASHLAR, [(x / w) * 0.95, (y / h) * 0.42, 99, 99], 0, 10); });
    for (let i = 1; i + 1 < n; i++) this.idx.push(v[0], v[i], v[i + 1]);
  }

  /**
   * Paño recto de `a` a `b` (en planta, de izquierda a derecha según se mira), entre dos alturas y con sus huecos. `u0`: metros del muro en `a`, para que el despiece siga de un paño a otro.
   * Se parte en una cuadrícula que pasa por todos los bordes, así que no quedan rendijas. Un arco no puede tener encima ni debajo los bordes de otro hueco.
   */
  wall(s: Skin, a: P2, b: P2, y0: number, y1: number, holes: Hole[] = [], u0 = 0, cuts: number[] = []) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L, at = (x: number, y: number): P3 => [a[0] + tx * x, y, a[1] + tz * x], q: Skin = { top: y1, ...s };
    const xs = uniq([0, L, ...holes.flatMap((h) => [h.x0, h.x1])]).filter((x) => x >= 0 && x <= L + 1e-4), ys = uniq([y0, y1, ...cuts, ...holes.flatMap((h) => (h.arch ? [h.y0, h.y1 - h.arch, h.y1] : [h.y0, h.y1]))]).filter((y) => y >= y0 && y <= y1);
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
      const [l, r, lo, hi] = [xs[i], xs[i + 1], ys[j], ys[j + 1]], x = (l + r) / 2, y = (lo + hi) / 2, h = holes.find((o) => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1);
      if (!h) { this.face(q, [at(l, lo), at(r, lo), at(r, hi), at(l, hi)], [u0 + l, u0 + r, u0 + r, u0 + l]); continue; }
      const sp = h.arch ? h.y1 - h.arch : 0; if (!h.arch || y < sp) continue;
      const R = (h.x1 - h.x0) / 2, c = h.x0 + R, ang = (v: number) => Math.asin(Math.min(1, Math.max(0, (v - sp) / h.arch!))), ta = ang(lo), tb = ang(hi), n = Math.max(2, Math.ceil(((tb - ta) / Math.PI) * 16));
      const e = Array.from({ length: n + 1 }, (_, k): P2 => { const t = ta + ((tb - ta) * k) / n; return [R * Math.cos(t), sp + h.arch! * Math.sin(t)]; });
      if (R - e[0][0] > 1e-3) { this.face(q, [at(l, hi), at(l, lo), at(c - e[0][0], lo)], [u0 + l, u0 + l, u0 + c - e[0][0]]); this.face(q, [at(r, hi), at(c + e[0][0], lo), at(r, lo)], [u0 + r, u0 + c + e[0][0], u0 + r]); }
      for (let k = 0; k < n; k++) {
        const [d0, v0] = e[k], [d1, v1] = e[k + 1];
        this.face(q, [at(l, hi), at(c - d0, v0), at(c - d1, v1)], [u0 + l, u0 + c - d0, u0 + c - d1]); this.face(q, [at(r, hi), at(c + d1, v1), at(c + d0, v0)], [u0 + r, u0 + c + d1, u0 + c + d0]);
      }
    }
  }
  /** El grueso del muro en un hueco: jambas, dintel o arco y, si no llega al suelo, el alféizar. `a` y `b`, los del muro; `d`, cuánto entra. */
  reveal(s: Skin, a: P2, b: P2, h: Hole, d: number, u0 = 0, sill = true, n = 16) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L, at = (x: number, y: number, z: number): P3 => [a[0] + tx * x + tz * z, y, a[1] + tz * x - tx * z], sp = h.arch ? h.y1 - h.arch : h.y1;      // z: metros hacia dentro
    this.face(s, [at(h.x0, h.y0, 0), at(h.x0, h.y0, d), at(h.x0, sp, d), at(h.x0, sp, 0)], [u0 + h.x0, u0 + h.x0 + d, u0 + h.x0 + d, u0 + h.x0]);
    this.face(s, [at(h.x1, h.y0, d), at(h.x1, h.y0, 0), at(h.x1, sp, 0), at(h.x1, sp, d)], [u0 + h.x1 - d, u0 + h.x1, u0 + h.x1, u0 + h.x1 - d]);
    if (sill) this.face(s, [at(h.x0, h.y0, 0), at(h.x1, h.y0, 0), at(h.x1, h.y0, d), at(h.x0, h.y0, d)]);
    const p = h.arch ? arc(h, n) : [[h.x0, h.y1], [h.x1, h.y1]]; for (let i = 0; i + 1 < p.length; i++) this.face(s, [at(p[i][0], p[i][1], 0), at(p[i][0], p[i][1], d), at(p[i + 1][0], p[i + 1][1], d), at(p[i + 1][0], p[i + 1][1], 0)]);
  }
  /** Cristal de un hueco, metido `d` metros. `room`: qué hay detrás (stone.ts). `pane`: ancho y alto de los paños, si es una cristalera; si no, es una ventana de dos hojas. */
  glass(c: number, room: number, seed: number, a: P2, b: P2, h: Hole, d: number, pane?: P2) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L, at = (x: number, y: number): P3 => this.frame(a[0] + tx * x + tz * d, y, a[1] + tz * x - tx * d), W = h.x1 - h.x0, H = h.y1 - h.y0, n = pane ? Math.max(1, Math.round(W / pane[0])) : 1, tall = pane ? pane[1] : H;
    const s: Skin = { c, k: GLASS + room, s: seed, lit: 0 }, v = ([[0, 0], [1, 0], [1, 1], [0, 1]] as P2[]).map(([i, j]) => this.put(at(h.x0 + W * i, h.y0 + H * j), s, s.k, [i * n, (j * H) / tall, W / n, tall], 0, pane ? 10 : 2));
    this.idx.push(v[0], v[1], v[2], v[0], v[2], v[3]);
  }

  /** Moldura: el perfil `cut` (cuánto sale y a qué altura, de abajo arriba) corrido a lo largo de `path`, de izquierda a derecha según se mira y a inglete en las esquinas. */
  run(s: Skin, path: P2[], cut: P2[], closed = false, u0 = 0) {
    const n = path.length, dir = (i: number): P2 => { const p = path[(i + n) % n], q = path[(i + 1 + n) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / L, (q[1] - p[1]) / L]; }, out: P2[] = [], cum = [u0];
    for (let i = 0; i < n; i++) {
      const a = closed || i > 0 ? dir(i - 1) : dir(0), b = closed || i < n - 1 ? dir(i) : dir(n - 2), k = Math.max(0.3, 1 + a[0] * b[0] + a[1] * b[1]); out.push([-(a[1] + b[1]) / k, (a[0] + b[0]) / k]);
      cum.push(cum[i] + Math.hypot(path[(i + 1) % n][0] - path[i][0], path[(i + 1) % n][1] - path[i][1]));
    }
    for (let i = 0; i < (closed ? n : n - 1); i++) for (let j = 0; j + 1 < cut.length; j++) {
      const e = (i + 1) % n, P = (k: number, q: P2): P3 => [path[k][0] + out[k][0] * q[0], q[1], path[k][1] + out[k][1] * q[0]], [a, b] = [cut[j], cut[j + 1]];
      this.face(s, [P(i, a), P(e, a), P(e, b), P(i, b)], [cum[i], cum[i + 1], cum[i + 1], cum[i]]);
    }
  }
  /** Torneado de `n` lados: `cut`, radio y altura, de abajo arriba. `a0`: giro de la primera arista. `lid`: con tapa. */
  turn(s: Skin, x: number, z: number, cut: P2[], n: number, a0 = 0, lid = true) {
    const p = (i: number, [r, y]: P2): P3 => { const a = a0 + (i / n) * Math.PI * 2; return [x + Math.sin(a) * r, y, z + Math.cos(a) * r]; }, R = Math.max(...cut.map((q) => q[0])), e = (Math.PI * 2 * R) / n;
    for (let i = 0; i < n; i++) for (let j = 0; j + 1 < cut.length; j++) {
      const [a, b] = [cut[j], cut[j + 1]], P = a[0] < 1e-4 ? [p(i, a), p(i + 1, b), p(i, b)] : b[0] < 1e-4 ? [p(i, a), p(i + 1, a), p(i, b)] : [p(i, a), p(i + 1, a), p(i + 1, b), p(i, b)];
      this.face(s, P, P.length === 4 ? [e * i, e * (i + 1), e * (i + 1), e * i] : P.map(() => e * i));
    }
    const t = cut[cut.length - 1]; if (lid && t[0] > 1e-3) this.face(s, Array.from({ length: n }, (_, i) => p(i, t)));
  }
  /** Caballete de tejas entre dos puntos: medio tubo de radio `r`. */
  turnBar(s: Skin, a: P3, b: P3, r: number) {
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, nx = -(b[2] - a[2]) / L, nz = (b[0] - a[0]) / L, N = 4, p = (q: P3, i: number): P3 => { const t = (i / N) * Math.PI; return [q[0] + nx * r * Math.cos(t), q[1] + r * Math.sin(t) - 0.02, q[2] + nz * r * Math.cos(t)]; };
    for (let i = 0; i < N; i++) this.tiles(s, [p(a, i), p(b, i), p(b, i + 1), p(a, i + 1)], 0.35, 0.3);
  }
  /** Caja recta. `skip`: las caras que no se ven (F delante, B detrás, L y R a los lados, T arriba, D debajo). */
  box(s: Skin, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, skip = 'B') {
    const has = (k: string) => !skip.includes(k);
    if (has('F')) this.face(s, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
    if (has('B')) this.face(s, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
    if (has('L')) this.face(s, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
    if (has('R')) this.face(s, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
    if (has('T')) this.face(s, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]);
    if (has('D')) this.face(s, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
  }
  /** Moldura en redondo sobre un muro que mira a +z: `cut`, radio y cuánto sale, de fuera adentro. */
  ring(s: Skin, x: number, y: number, z: number, cut: P2[], n: number) {
    const p = (i: number, [r, o]: P2): P3 => { const a = (i / n) * Math.PI * 2; return [x + Math.cos(a) * r, y + Math.sin(a) * r, z + o]; };
    for (let i = 0; i < n; i++) for (let j = 0; j + 1 < cut.length; j++) this.face(s, [p(i, cut[j]), p(i + 1, cut[j]), p(i + 1, cut[j + 1]), p(i, cut[j + 1])]);
  }
  /** Pieza plana recortada: `line`, su contorno (a lo ancho y en alto) en sentido contrario al de las agujas del reloj, con sus agujeros, y de `z0` a `z1` de grueso. */
  plate(s: Skin, line: P2[], z0: number, z1: number, holes: P2[][] = [], back = true) {
    const V = (l: P2[]) => l.map((p) => new THREE.Vector2(...p)), all = [line, ...holes].flat(), T = THREE.ShapeUtils.triangulateShape(V(line), holes.map(V));
    for (const [a, b, c] of T) { this.face(s, [a, b, c].map((i): P3 => [...all[i], z1])); if (back) this.face(s, [c, b, a].map((i): P3 => [...all[i], z0])); }
    for (const l of [line, ...holes.map((h) => [...h].reverse())]) l.forEach((p, i) => { const q = l[(i + 1) % l.length]; this.face(s, [[...p, z1], [...p, z0], [...q, z0], [...q, z1]]); });
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), a = (n: string, v: ArrayLike<number> & ArrayBufferView, k: number, norm = false) => g.setAttribute(n, new THREE.BufferAttribute(v as unknown as THREE.TypedArray, k, norm));
    a('position', new Float32Array(this.pos), 3); a('color', new Uint8Array(this.col), 4, true); a('aSt', new Float32Array(this.st), 4); a('aSk', new Float32Array(this.sk), 4); g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.idx), 1));
    return g;
  }
}
/** Piedra lisa del color de otra: molduras, columnas y tallas. */
export const smooth = (s: Skin): Skin => ({ ...s, k: CARVED, top: undefined });
