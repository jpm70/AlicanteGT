import * as THREE from 'three';
import { type DeckLine, OPEN_LIMIT, ROOF_DOWN } from './decks';

/**
 * Recorte de la calle bajo puentes y túneles. Las teselas traen la calle de abajo entera también donde un tablero arranca a ras de suelo (o una rampa de túnel
 * empieza a bajar): ahí acera, bordillo y asfalto atravesaban el tablero y tapaban la rampa. Al cargar la tesela se quita de cada malla de calle lo que cae
 * dentro de la huella del tablero y por encima de él, partiendo los triángulos justo por el borde.
 */

type Pause = () => Promise<void>;
/** Cuánto sube el asfalto del tablero sobre su cota (como en tools/world_decks.py). */
export const DECK_UP = 0.04;
/** Cuánto suben las líneas pintadas (road_marks en tools/build_tiles.py). */
const MARK_UP = 0.05;
/** Hasta esta altura (m) sobre el tablero se quita la calle; en las trincheras abiertas de los túneles, toda la que haya encima (como el hueco de tools/world_decks.py). */
export const CUT_TOP = 1.8;
/** ¿Va abierto, sin techo, este tramo de túnel? */
const open = (d: DeckLine, i: number) => { const h = (k: number) => d.o0?.[k] ?? d.p[k][2], o = Math.min(h(i), h(i + 1)); return o < -0.05 && o > -OPEN_LIMIT - 0.01; };      // con las alturas con las que se dibujó
/** ¿Va cubierto de punta a punta? */
const roofed = (d: DeckLine, i: number) => { const h = (k: number) => d.o0?.[k] ?? d.p[k][2]; return Math.max(h(i), h(i + 1)) <= 0.01 - OPEN_LIMIT; };
/** Metros de calzada antes de cada extremo del tablero en los que no puede haber acera, y margen a cada lado (el bordillo de verdad va por el borde del carril). */
const APRON = 2.5, APRON_IN = 0.5;
const CELL = 8;
/** Lo que va por detrás del muro de una trinchera la tapa que cierra sus rendijas (endSkirts). */
const BEHIND = 0.12;

/** ¿El coche circula por él? (ni pasarelas peatonales ni rampas de garaje: el mismo criterio que DeckIndex.register) */
export const drivable = (d: DeckLine) => d.w > 3.5 && !(d.w <= 5 && d.p.some((q) => q[2] < -0.5));

/** Normal (−tz, tx) del eje en cada punto, la que usa la malla para los dos bordes (tools/world_decks.py): entre el punto de antes y el de después. */
const normals = (P: DeckLine['p']) => P.map((_, i) => { const a = P[Math.max(i - 1, 0)], b = P[Math.min(i + 1, P.length - 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });

/** Tramo de tablero: cuatro lados (nx·x + nz·z + c ≥ 0 dentro) y la cota de su superficie, y = gx·x + gz·z + g0. `ox`, `oz`, `o0`: lo mismo con su altura sobre el terreno. `roof`: ídem con el techo, en los tramos de túnel cubiertos. */
interface Prism { n: Float64Array; gx: number; gz: number; g0: number; ox: number; oz: number; o0: number; x0: number; x1: number; z0: number; z1: number; apron: boolean; open: boolean; roof: [number, number, number] | null }

export class DeckCutter {
  private cells = new Map<number, Prism[]>();
  count = 0;
  private bx0 = Infinity; private bx1 = -Infinity; private bz0 = Infinity; private bz1 = -Infinity;      // lo que ocupan todos los tramos
  /** Acera quitada delante de los tableros: triángulos [x, z] del mundo que hay que asfaltar (endSkirts). */
  readonly paved: number[] = [];

  /** Coordenadas del mundo. Solo se guardan los tramos que pisan [x0,x1]×[z0,z1]. `inset` > 0: solo el carril de los puentes, sin esa franja de cada borde (donde va su propio pretil), y 6 m más allá de cada extremo. */
  constructor(decks: DeckLine[], hf: (x: number, z: number) => number, x0: number, z0: number, x1: number, z1: number, inset = 0) {
    for (const d of decks) {
      if (!drivable(d) || (inset && !d.p.some((q) => q[2] > 0.5))) continue;
      const P = d.p, n = P.length, nor = normals(P);
      // tramos del tablero y, delante de cada extremo a ras de calle, uno más sobre la calzada (i = −1 y n − 1)
      const ext = (e: number[], f: number[]) => { const l = Math.hypot(e[0] - f[0], e[1] - f[1]) || 1, A = inset ? 6 : APRON; return [e[0] + ((e[0] - f[0]) / l) * A, e[1] + ((e[1] - f[1]) / l) * A, e[2]]; };
      for (let i = -1; i < n; i++) {
        const apron = i < 0 || i === n - 1;
        if (apron && Math.abs(P[i < 0 ? 0 : n - 1][2]) > 0.3) continue;
        const [ax, az, ao] = i < 0 ? ext(P[0], P[1]) : P[i], [bx, bz, bo] = i === n - 1 ? ext(P[n - 1], P[n - 2]) : P[i + 1], l2 = (bx - ax) ** 2 + (bz - az) ** 2;
        if (l2 < 1e-4) continue;
        const na = nor[Math.max(i, 0)], nb = nor[Math.min(i + 1, n - 1)], h = d.w / 2 - (inset || (apron ? APRON_IN : 0));
        const q = [[ax - na[0] * h, az - na[1] * h], [bx - nb[0] * h, bz - nb[1] * h], [bx + nb[0] * h, bz + nb[1] * h], [ax + na[0] * h, az + na[1] * h]];
        const X = q.map((v) => v[0]), Z = q.map((v) => v[1]);
        const p: Prism = { n: new Float64Array(12), gx: 0, gz: 0, g0: 0, ox: 0, oz: 0, o0: 0, x0: Math.min(...X), x1: Math.max(...X), z0: Math.min(...Z), z1: Math.max(...Z), apron: apron && !inset, open: !apron && open(d, i), roof: null };
        if (p.x1 < x0 || p.x0 > x1 || p.z1 < z0 || p.z0 > z1) continue;
        const cx = (X[0] + X[1] + X[2] + X[3]) / 4, cz = (Z[0] + Z[1] + Z[2] + Z[3]) / 4;
        for (let k = 0; k < 4; k++) {
          const a = q[k], b = q[(k + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          let nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, c = -(nx * a[0] + nz * a[1]);
          if (nx * cx + nz * cz + c < 0) { nx = -nx; nz = -nz; c = -c; }
          p.n[k * 3] = nx; p.n[k * 3 + 1] = nz; p.n[k * 3 + 2] = c;
        }
        const ya = hf(ax, az) + ao + DECK_UP, yb = hf(bx, bz) + bo + DECK_UP, g = (yb - ya) / l2;
        p.gx = g * (bx - ax); p.gz = g * (bz - az); p.g0 = ya - p.gx * ax - p.gz * az;
        const a0 = d.o0 && !apron ? d.o0[i] : ao, go = ((d.o0 && !apron ? d.o0[i + 1] : bo) - a0) / l2; p.ox = go * (bx - ax); p.oz = go * (bz - az); p.o0 = a0 - p.ox * ax - p.oz * az;
        if (!apron && !inset && roofed(d, i)) { const ra = hf(ax, az), r = (hf(bx, bz) - ra) / l2; p.roof = [r * (bx - ax), r * (bz - az), ra - r * ((bx - ax) * ax + (bz - az) * az) - ROOF_DOWN + 0.1]; }      // algo por encima: con el redondeo de las teselas quedaba un hilo a la vista
        this.count++;
        this.bx0 = Math.min(this.bx0, p.x0); this.bx1 = Math.max(this.bx1, p.x1); this.bz0 = Math.min(this.bz0, p.z0); this.bz1 = Math.max(this.bz1, p.z1);
        for (let i2 = Math.floor(p.x0 / CELL); i2 <= Math.floor(p.x1 / CELL); i2++) for (let j = Math.floor(p.z0 / CELL); j <= Math.floor(p.z1 / CELL); j++) {
          const key = i2 * 100003 + j, arr = this.cells.get(key);
          if (arr) arr.push(p); else this.cells.set(key, [p]);
        }
      }
    }
  }

  /**
   * Las líneas pintadas de un tablero vienen a la cota del terreno bajo cada punto + la altura del tablero, y el asfalto es plano a lo ancho: en ladera quedaban
   * enterradas por un lado y en el aire por el otro. Las baja o sube al asfalto. Devuelve cuántos vértices mueve.
   */
  async settle(geo: THREE.BufferGeometry, scale: { x: number; y: number; z: number }, offset: { x: number; y: number; z: number }, hf: (x: number, z: number) => number, pause?: Pause): Promise<number> {
    const pos = geo.attributes.position;
    let n = 0;
    for (let v = 0; this.count && v < pos.count; v++) {
      if (pause && v % 1024 === 1023) await pause();
      const x = pos.getX(v) * scale.x + offset.x, z = pos.getZ(v) * scale.z + offset.z, arr = this.cells.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
      if (!arr) continue;
      const y = pos.getY(v) * scale.y + offset.y;
      let best = 0.06, to = NaN;                                            // tolerancia: posiciones del GLB cuantizadas y polilínea redondeada
      for (const p of arr) {
        if (p.apron) continue;
        let k = 0; while (k < 4 && p.n[k * 3] * x + p.n[k * 3 + 1] * z + p.n[k * 3 + 2] > -0.05) k++;
        if (k < 4) continue;
        const e = Math.abs(y - (hf(x, z) + MARK_UP + p.ox * x + p.oz * z + p.o0));
        if (e < best) { best = e; to = p.gx * x + p.gz * z + p.g0 + MARK_UP - DECK_UP; }
      }
      if (!Number.isNaN(to)) { pos.setY(v, (to - offset.y) / scale.y); n++; }
    }
    if (n) pos.needsUpdate = true;
    return n;
  }

  /**
   * Quita de la malla (en su sitio) lo que queda dentro de la huella de un tablero, entre `lo` y `hi` metros sobre su superficie. Mundo = posición × scale + offset.
   * `front`: qué hacer delante de los extremos del tablero: nada (calzada, suelo), quitar (bordillo) o quitar y asfaltar (aceras). Con 'roof' es otra cosa: solo los túneles
   * cubiertos, y hasta su techo (lo que se hunde en el suelo y asomaba dentro). Devuelve cuántos triángulos ha tocado.
   */
  async cut(geo: THREE.BufferGeometry, scale: { x: number; y: number; z: number }, offset: { x: number; y: number; z: number }, lo: number, pause?: Pause, hi = CUT_TOP, front: 'keep' | 'drop' | 'pave' | 'roof' = 'keep'): Promise<number> {
    if (!this.count) return 0;
    const pos = geo.attributes.position, idx = geo.index;
    if (!idx) return 0;
    const ia = idx.array, nT = ia.length / 3, keep: number[] = [];
    let dirty: number[] | null = null;                                       // triángulos tocados
    const fresh: { t: number; w: Float64Array }[] = [];                      // vértices nuevos: triángulo de origen y pesos (3 por vértice)
    const V = new Float64Array(9), seen = new Set<Prism>();
    const n0 = pos.count, P = new Float32Array(n0 * 3);                      // posiciones sin la cuantización del GLB
    for (let v = 0; v < n0; v++) { if (pause && v % 8192 === 8191) await pause(); P[v * 3] = pos.getX(v); P[v * 3 + 1] = pos.getY(v); P[v * 3 + 2] = pos.getZ(v); }
    for (let t = 0; t < nT; t++) {
      if (pause && t % 1024 === 1023) await pause();
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let k = 0; k < 3; k++) {
        const v = ia[t * 3 + k] * 3, x = P[v] * scale.x + offset.x, z = P[v + 2] * scale.z + offset.z;
        V[k * 3] = x; V[k * 3 + 2] = z; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      if (x1 < this.bx0 || x0 > this.bx1 || z1 < this.bz0 || z0 > this.bz1) continue;
      seen.clear();
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const arr = this.cells.get(i * 100003 + j);
        if (arr) for (const p of arr) if ((front === 'roof' ? p.roof : front !== 'keep' || !p.apron) && p.x1 > x0 && p.x0 < x1 && p.z1 > z0 && p.z0 < z1) seen.add(p);
      }
      if (!seen.size) continue;
      for (let k = 0; k < 3; k++) V[k * 3 + 1] = P[ia[t * 3 + k] * 3 + 1] * scale.y + offset.y;
      let parts: number[][] = [[1, 0, 0, 0, 1, 0, 0, 0, 1]], touched = false;     // polígonos convexos en pesos del triángulo
      for (const p of seen) {
        const out: number[][] = [];
        for (const poly of parts) { const r = subtract(poly, V, p, p.apron ? -0.4 : lo, p.apron ? 0.6 : p.open && hi === CUT_TOP ? OPEN_LIMIT + 3 : hi, front === 'roof' ? p.roof : null);
          if (r) {
            touched = true; out.push(...r.out);
            if (p.apron && front === 'pave') for (let k = 2; k < r.cut.length / 3; k++) for (const v of [0, k - 1, k]) {
              const [a, b, c] = r.cut.slice(v * 3, v * 3 + 3); this.paved.push(a * V[0] + b * V[3] + c * V[6], a * V[2] + b * V[5] + c * V[8]);
            }
          } else out.push(poly); }
        parts = out;
        if (!parts.length) break;
      }
      if (!touched) continue;
      (dirty ??= []).push(t);
      for (const poly of parts) for (let k = 2; k < poly.length / 3; k++) fresh.push({ t, w: Float64Array.from([...poly.slice(0, 3), ...poly.slice((k - 1) * 3, k * 3 + 3)]) });
    }
    if (!dirty) return 0;
    let d = 0;
    for (let t = 0; t < nT; t++) { if (dirty[d] === t) { d++; continue; } keep.push(ia[t * 3], ia[t * 3 + 1], ia[t * 3 + 2]); }
    if (pause) await pause();
    const total = n0 + fresh.length * 3;
    // la posición pasa a coma flotante: redondeada a la rejilla de la tesela (~1,5 cm), entre los trozos y sus vecinos quedaban rendijas por las que se veía el cielo
    const Q = new Float32Array(total * 3); Q.set(P);
    let w = n0 * 3;
    for (const f of fresh) for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) Q[w++] = f.w[k * 3] * P[ia[f.t * 3] * 3 + c] + f.w[k * 3 + 1] * P[ia[f.t * 3 + 1] * 3 + c] + f.w[k * 3 + 2] * P[ia[f.t * 3 + 2] * 3 + c];
    for (const name of Object.keys(geo.attributes)) {
      if (name === 'position') continue;
      if (pause) await pause();
      const a = geo.attributes[name] as THREE.BufferAttribute, s = a.itemSize, src = (a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? null : a.array;
      const Ctor = (src ?? (a as unknown as THREE.InterleavedBufferAttribute).data.array).constructor as new (n: number) => Float32Array;
      const arr = new Ctor(total * s), whole = !(arr instanceof Float32Array);
      const raw = src ? (v: number, c: number) => src[v * s + c] : (() => { const ib = a as unknown as THREE.InterleavedBufferAttribute, da = ib.data.array, st = ib.data.stride, of = ib.offset; return (v: number, c: number) => da[v * st + of + c]; })();
      if (src) arr.set(src.subarray(0, n0 * s) as Float32Array); else for (let v = 0; v < n0; v++) for (let c = 0; c < s; c++) arr[v * s + c] = raw(v, c);
      let o = n0 * s;
      for (const f of fresh) for (let k = 0; k < 3; k++) for (let c = 0; c < s; c++) {
        const v = f.w[k * 3] * raw(ia[f.t * 3], c) + f.w[k * 3 + 1] * raw(ia[f.t * 3 + 1], c) + f.w[k * 3 + 2] * raw(ia[f.t * 3 + 2], c);
        arr[o++] = whole ? Math.round(v) : v;
      }
      geo.setAttribute(name, new THREE.BufferAttribute(arr, s, a.normalized));
    }
    if (pause) await pause();
    geo.setAttribute('position', new THREE.BufferAttribute(Q, 3));
    for (let i = n0; i < total; i++) keep.push(i);
    geo.setIndex(new THREE.BufferAttribute(total > 65535 ? new Uint32Array(keep) : new Uint16Array(keep), 1));
    return dirty.length;
  }
}

/**
 * Junta en los extremos de cada tablero que arranca a ras de calle: el asfalto del tablero va 4 cm más alto que la calle, es plano a lo ancho y su polilínea viene
 * redondeada a 10 cm, y por esa rendija se veía el cielo. Es una tira de 40 cm que pasa por debajo de los dos. Y el asfalto que sustituye a la acera quitada delante (`paved`). Dos caras (una por lado), con los mismos atributos que la malla `Deck` para usar su material tal cual. Coordenadas del mundo, relativas a (x0,z0).
 */
export function endSkirts(decks: DeckLine[], like: THREE.BufferGeometry, hf: (x: number, z: number) => number, x0: number, z0: number, paved: number[] = []): THREE.BufferGeometry | null {
  const P: number[] = [], N = 6;
  for (const d of decks) {
    if (!drivable(d)) continue;
    for (const [a, b] of [[d.p[0], d.p[1]], [d.p[d.p.length - 1], d.p[d.p.length - 2]]]) {
      if (Math.abs(a[2]) > 0.3) continue;                                    // sigue en otro tablero
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, top = hf(a[0], a[1]) + a[2] + DECK_UP;
      const ux = ((b[0] - a[0]) / L) * 0.2, uz = ((b[1] - a[1]) / L) * 0.2;      // hacia dentro del tablero
      const row = Array.from({ length: N + 1 }, (_, i) => { const s = (i / N - 0.5) * d.w, x = a[0] + nx * s, z = a[1] + nz * s; return [[x + ux - x0, top - 0.015, z + uz - z0], [x - ux - x0, hf(x - ux, z - uz) + 0.005, z - uz - z0]]; });
      for (let i = 0; i < N; i++) {
        const [A, D] = row[i], [B, C] = row[i + 1];
        P.push(...A, ...B, ...C, ...A, ...C, ...D, ...A, ...C, ...B, ...A, ...D, ...C);
      }
    }
  }
  // laterales de las trincheras: el muro llega a la cota de la calle en el eje, y en una cuesta de lado la calle del borde queda más alta: por ahí se veía el cielo. En el tramo cubierto
  // basta con tapar la rendija entre el asfalto y el muro, que van en mallas distintas y no casan al centímetro. Van paralelos al muro y por detrás: `p` está redondeado a 10 cm
  for (const d of decks) if (drivable(d) && d.p.some((q) => q[2] < -0.05)) {
    const nor = normals(d.p);
    for (const side of [1, -1]) {
      const e = d.p.map(([x, z, o], k) => {
        const h = d.w / 2 + BEHIND, c = d.edges?.find((q) => q.k === k && q.side === side), X = c ? c.x + c.mx * h : x + nor[k][0] * side * h, Z = c ? c.z + c.mz * h : z + nor[k][1] * side * h;
        return { X: X - x0, Z: Z - z0, y: hf(x, z) + o, g: hf(X, Z) };
      });
      for (let i = 0; i < e.length - 1; i++) {
        if (Math.min(d.p[i][2], d.p[i + 1][2]) > -0.05) continue;
        const roof = !open(d, i), [[A, D], [B, C]] = [e[i], e[i + 1]].map(({ X, Z, y, g }) => [[X, Math.min(y, g) - 0.3, Z], [X, roof ? y + 0.25 : Math.max(y + 0.02, g + 0.005), Z]]);
        P.push(...A, ...B, ...C, ...A, ...C, ...D, ...A, ...C, ...B, ...A, ...D, ...C);
      }
    }
  }
  for (let i = 0; i < paved.length; i += 6) {
    const [a, b, c] = [0, 2, 4].map((k) => [paved[i + k] - x0, hf(paved[i + k], paved[i + k + 1]) + 0.03, paved[i + k + 1] - z0]);
    P.push(...a, ...b, ...c, ...a, ...c, ...b);
  }
  if (!P.length) return null;
  const n = P.length / 3, geo = new THREE.BufferGeometry();
  for (const name of Object.keys(like.attributes)) {
    const s = like.attributes[name].itemSize, arr = new Float32Array(n * s);
    if (name === 'position') arr.set(P);
    else for (let v = 0; v < n; v++) for (let c = 0; c < s; c++) arr[v * s + c] = name === 'normal' ? (c === 1 ? 1 : 0) : like.attributes[name].getComponent(0, c);
    geo.setAttribute(name, new THREE.BufferAttribute(arr, s));
  }
  geo.setIndex(Array.from({ length: n }, (_, i) => i));
  return geo;
}

/** Polígono (pesos) menos el prisma: los trozos de fuera (`out`) y el de dentro (`cut`), o null si no se tocan. */
function subtract(poly: number[], V: Float64Array, p: Prism, lo: number, hi: number, roof: Prism['roof'] = null): { out: number[][]; cut: number[] } | null {
  const out: number[][] = [];
  let inside = poly;
  for (let k = 0; k < 6 && inside.length; k++) {
    // distancia con signo de cada vértice al plano k (dentro ≥ 0): cuatro lados, por encima de `lo` y por debajo de `hi` o del techo
    const n = inside.length / 3, D = new Array<number>(n);
    let pos = 0, neg = 0;
    for (let i = 0; i < n; i++) {
      const a = inside[i * 3], b = inside[i * 3 + 1], c = inside[i * 3 + 2], x = a * V[0] + b * V[3] + c * V[6], z = a * V[2] + b * V[5] + c * V[8];
      let d: number;
      if (k < 4) d = p.n[k * 3] * x + p.n[k * 3 + 1] * z + p.n[k * 3 + 2];
      else { const y = a * V[1] + b * V[4] + c * V[7], h = y - (p.gx * x + p.gz * z + p.g0); d = k === 4 ? h - lo : roof ? roof[0] * x + roof[1] * z + roof[2] - y : hi - h; }
      D[i] = d; if (d > 1e-4) pos++; else if (d < -1e-4) neg++;
    }
    if (!pos) return null;                                                   // queda todo fuera: no se toca
    if (!neg) continue;
    const A: number[] = [], B: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, di = D[i], dj = D[j], u = inside.slice(i * 3, i * 3 + 3);
      if (di >= 0) A.push(...u);
      if (di <= 0) B.push(...u);
      if ((di > 0 && dj < 0) || (di < 0 && dj > 0)) { const s = di / (di - dj), w = [0, 1, 2].map((c) => u[c] + (inside[j * 3 + c] - u[c]) * s); A.push(...w); B.push(...w); }
    }
    if (B.length >= 9) out.push(B);
    inside = A;
  }
  return inside.length >= 9 ? { out, cut: inside } : null;
}
