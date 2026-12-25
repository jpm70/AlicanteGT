import type { BuildingCollider } from './collision';
import { isPost } from './collision';
import { TILE } from './geo';
import type { Way } from './traffic';

/**
 * Por dónde anda la gente. La máscara de aceras de la ciudad va en celdas de 2 m, a escalones, y sigue por debajo de los edificios; aquí se convierte en tramos seguidos a cada lado de la
 * calle, con su centro y su anchura cada metro, que acaban donde empieza la fachada. En cada cruce el tramo se acaba, y `next` dice con cuáles sigue la misma acera sin pisar la calzada: la que
 * dobla la esquina o la de la vía siguiente. Lo que hay plantado en medio (`Posts`) se rodea.
 */
export type Walkable = (x: number, z: number) => boolean;
/** Qué trozos de la línea que va de (ax, az) a (bx, bz) cortan el paso: a cuántos metros se entra y se sale, de dos en dos (CollisionWorld.walls). */
export type Walls = (ax: number, az: number, bx: number, bz: number) => number[];
/** Tramo de acera: a qué lado de la vía (en el sentido en que está dibujada), de qué metro a qué metro, y la separación del eje a la que queda su centro y cuánto hay a cada lado. */
export interface Strip { way: Way; side: 1 | -1; from: number; to: number; mid: Float32Array; half: Float32Array }
/** Por dónde se puede seguir: tramo, metro en el que se entra y sentido. */
export interface Turn { strip: Strip; s: number; dir: 1 | -1; x: number; z: number; weight: number }
export interface Frame { x: number; z: number; dx: number; dz: number }

/** A cuántos metros de cada vértice empieza a girar la dirección de la calle. */
const BEND = 3;
/** Punto del eje de la vía a `s` metros y dirección allí. Cerca de un vértice va girando poco a poco: si no, quien anda a un lado daría un salto en cada quiebro. */
export function frame(w: Way, s: number): Frame {
  const { pts, cum } = w, last = pts.length - 2; let i = 0; while (i < last && cum[i + 1] < s) i++;
  const dir = (k: number): [number, number] => { const l = cum[k + 1] - cum[k] || 1; return [(pts[k + 1][0] - pts[k][0]) / l, (pts[k + 1][1] - pts[k][1]) / l]; };
  const l = cum[i + 1] - cum[i] || 1, a = Math.max(0, Math.min(l, s - cum[i])), b = l - a, r = Math.min(BEND, l / 2), [ux, uz] = dir(i);
  const loop = Math.abs(pts[0][0] - pts[last + 1][0]) < 0.01 && Math.abs(pts[0][1] - pts[last + 1][1]) < 0.01, before = i > 0 ? i - 1 : loop ? last : -1, after = i < last ? i + 1 : loop ? 0 : -1;
  let dx = ux, dz = uz;
  if (a < r && before >= 0) { const [vx, vz] = dir(before), k = 0.5 - (0.5 * a) / r; dx += (vx - ux) * k; dz += (vz - uz) * k; }
  else if (b < r && after >= 0) { const [vx, vz] = dir(after), k = 0.5 - (0.5 * b) / r; dx += (vx - ux) * k; dz += (vz - uz) * k; }
  const n = Math.hypot(dx, dz); if (n < 0.05) { dx = ux; dz = uz; } else { dx /= n; dz /= n; }
  return { x: pts[i][0] + ux * a, z: pts[i][1] + uz * a, dx, dz };
}

/** Hasta dónde se busca acera desde el bordillo, hasta dónde se ensancha y a qué paso (m). */
const FIND = 6.5, WIDE = 9, STEP = 0.5;
/** Los huecos de hasta 3 m (escalones de la máscara, un vado) se pasan de largo; un tramo de menos de 5 m no sirve. Los bordes se suavizan con los 4 m de cada lado. */
const GAP = 3, SHORT = 5, BLUR = 4;
/** Los tramos de menos de 10 m no llevan a ninguna parte. */
const STUB = 10;
/** Lo que se deja libre hasta los bordes del tramo, y la anchura de la que no se baja: por menos no anda nadie. */
const EDGE = 0.3, NARROW = 0.55;
/** Medio cuerpo con algo de aire. */
const BODY = 0.34;
/** Cuántos metros antes y después de cada árbol o farola se deja libre su sitio (de uno a otro de la fila hay menos de 24), y la anchura que basta para andar entre dos filas. */
const ROW_GAP = 12, INSIDE = 1.2;

/** Trozo pisable a la altura de un metro de la vía, en separación del eje; `in` y `out`, hasta dónde llega lo que corta el paso por dentro y por fuera. */
interface Run { lo: number; hi: number; in: number; out: number }
/** Los trozos pisables a un lado de la vía, del bordillo hacia fuera; null si una pared llega hasta él. */
function runs(f: Frame, side: number, hw: number, ok: Walkable, walls: Walls): Run[] | null {
  const px = -f.dz * side, pz = f.dx * side, cut = walls(f.x + px * hw, f.z + pz * hw, f.x + px * (hw + WIDE + 1), f.z + pz * (hw + WIDE + 1)), out: Run[] = []; let run: Run | null = null, last = -Infinity;
  for (let e = 0.25; e <= WIDE + STEP; e += STEP) {
    let k = 0; while (k < cut.length && !(e > cut[k] - 0.1 && e < cut[k + 1] + 0.1)) k += 2;
    if (k < cut.length) { last = hw + cut[k + 1]; if (run) { run.out = hw + cut[k]; run.hi = Math.min(run.out, run.hi + STEP); out.push(run); run = null; } }
    else if (e > WIDE || !ok(f.x + px * (hw + e), f.z + pz * (hw + e))) { if (run) out.push(run); run = null; last = -Infinity; }
    else if (run) run.hi = hw + e;
    else run = { lo: Math.max(hw + e - (last > 0 ? STEP : 0), last), hi: hw + e, in: last, out: Infinity };
  }
  for (let k = 0; k < cut.length; k += 2) if (cut[k] < NARROW && !out.some((r) => r.lo < hw + FIND)) return null;
  return out;
}
interface Band { lo: number; hi: number }
/** El trozo que sigue al de antes: el que más se le solapa. */
const same = <T extends Band>(l: T[], was: Band | undefined): T | undefined => { let best: T | undefined, most = 0.6; if (was) for (const r of l) { const over = Math.min(r.hi, was.hi) - Math.max(r.lo, was.lo); if (over > most) { most = over; best = r; } } return best; };
const widest = <T extends Band>(l: T[]): T | undefined => l.reduce<T | undefined>((a, b) => (a && a.hi - a.lo >= b.hi - b.lo ? a : b), undefined);

/**
 * Los tramos de acera de una vía, a los dos lados. Los bordes nunca se meten en una pared; donde hay filas de árboles o de farolas se anda entre ellas, sin ir haciendo eses; y un tramo se acaba
 * donde la acera se corta o sigue por otro sitio (una bocacalle, un jardín).
 */
export function strips(w: Way, ok: Walkable, walls: Walls = () => [], posts?: Posts): Strip[] {
  const out: Strip[] = [], n = Math.floor(w.len) + 1, hw = w.w / 2, F = Array.from({ length: n }, (_, i) => frame(w, i));
  for (const side of [1, -1] as const) {
    const R: (Run | undefined)[] = [], stop = new Uint8Array(n); let was: Run | undefined, miss = 0;
    F.forEach((f, i) => {
      const all = runs(f, side, hw, ok, walls)?.filter((r) => r.lo <= hw + FIND); let r = all && same(all, was);
      if (!all) { stop[i] = 1; was = undefined; } else if (!r && (!was || ++miss > GAP)) { r = widest(all); if (r && was) stop[i] = 1; }      // si falta un par de metros aún es la misma acera; si no, se busca otra
      if (r) { was = r; miss = 0; } R.push(r);
    });
    const rows = F.map((f, i): [number, number][] => (posts && R[i] ? posts.beside(f, side, R[i]!.lo - 0.5, R[i]!.hi + 0.5) : [])); let lane: Band | undefined;
    for (let i = 0; i < n; i++) {
      if (!R[i]) continue;
      let end = i; for (let j = i + 1; j < n && j - end <= GAP + 1 && !stop[j]; j++) if (R[j]) end = j;
      if (end - i >= SHORT) {
        const m = end - i + 1, mid = new Float32Array(m), half = new Float32Array(m), lo = new Float32Array(m), hi = new Float32Array(m); lane = undefined;
        for (let k = 0; k < m; k++) {
          const r = R[i + k]; if (!r) continue; let a = r.lo, b = r.hi;
          for (let j = Math.max(i, i + k - BLUR); j <= Math.min(end, i + k + BLUR); j++) { const q = R[j]; if (q) { if (q.in > a && q.in < r.hi) a = q.in; if (q.out < b && q.out > r.lo) b = q.out; } }
          const free = [{ lo: a, hi: b }]; for (let j = Math.max(i, i + k - ROW_GAP); j <= Math.min(end, i + k + ROW_GAP); j++) for (const [e, rad] of rows[j]) {
            const c = e - rad - BODY + EDGE, d = e + rad + BODY - EDGE; for (let q = free.length; q--;) { const g = free[q]; if (c < g.hi && d > g.lo) free.splice(q, 1, { lo: g.lo, hi: c }, { lo: d, hi: g.hi }); }
          }
          const wide = free.filter((q) => q.hi - q.lo >= INSIDE), g: Band | undefined = same(wide, lane) ?? widest(wide); lane = g; lo[k] = g ? g.lo : a; hi[k] = g ? g.hi : b;
        }
        let from = 0;
        for (let k = 0; k <= m; k++) {
          let a = 0, b = 0, c = 0; if (k < m) for (let j = Math.max(0, k - BLUR); j <= Math.min(m - 1, k + BLUR); j++) if (lo[j]) { a += lo[j]; b += hi[j]; c++; }
          if (k < m && b - a >= NARROW * c) { mid[k] = c ? (a + b) / c / 2 : mid[k - 1]; half[k] = c ? Math.max(0, (b - a) / c / 2 - EDGE) : half[k - 1]; continue; }
          if (k - 1 - from >= SHORT) out.push({ way: w, side, from: i + from, to: i + k - 1, mid: mid.subarray(from, k), half: half.subarray(from, k) });
          from = k + 1;
        }
      }
      i = end;
    }
  }
  return out;
}

/** Separación del eje a `s` metros de quien va a `u` del centro de la acera (−1, junto al bordillo; 1, junto a la pared). */
export function offset(st: Strip, s: number, u: number): number {
  const q = Math.max(0, Math.min(st.mid.length - 1, s - st.from)), i = Math.min(st.mid.length - 2, Math.floor(q)), k = q - i;
  return st.mid[i] + (st.mid[i + 1] - st.mid[i]) * k + u * (st.half[i] + (st.half[i + 1] - st.half[i]) * k);
}
export function spot(w: Way, side: number, s: number, off: number): [x: number, z: number] { const f = frame(w, s); return [f.x - f.dz * side * off, f.z + f.dx * side * off]; }

export class Sidewalks {
  private cache = new Map<Way, Strip[]>();
  constructor(private ok: Walkable, private walls: Walls, private posts: Posts, private ways: () => Way[]) {}
  /** Ha llegado o se ha ido una tesela: se olvidan los tramos de las vías que pasan por ella o a su lado. */
  clear(tile: string) {
    const [i, j] = tile.split('_').map(Number), x = (i + 0.5) * TILE, z = (j + 0.5) * TILE, r = TILE / 2 + WIDE + 3;
    for (const w of this.cache.keys()) if (w.pts.some(([a, b], k) => { const [c, d] = w.pts[k + 1] ?? [a, b]; return Math.min(a, c) < x + r && Math.max(a, c) > x - r && Math.min(b, d) < z + r && Math.max(b, d) > z - r; })) this.cache.delete(w);
    this.want = [];
  }
  has(w: Way): boolean { return this.cache.has(w); }
  of(w: Way): Strip[] { let l = this.cache.get(w); if (!l) this.cache.set(w, l = strips(w, this.ok, this.walls, this.posts)); return l; }

  private at = 0;
  /** Metros de calle que aún se pueden mirar en este fotograma, y las calles que alguien está esperando. */
  private left = 0; private want: Way[] = [];
  /** Los tramos de una vía si ya se han mirado o queda tiempo para hacerlo ahora; si no, `wait` la pone la primera para los fotogramas siguientes. */
  ready(w: Way, wait = false): Strip[] | undefined {
    const l = this.cache.get(w); if (l) return l;
    if (this.left <= 0) { if (wait && !this.want.includes(w)) this.want.push(w); return undefined; }
    this.left -= w.len; return this.of(w);
  }
  /** Va mirando las calles de alrededor, unos cuantos metros en cada fotograma, para no tener que hacerlo de golpe al llegar a una esquina. */
  ahead(px: number, pz: number, metres = 150) {
    const all = this.ways(); this.left = metres;
    while (this.left > 0 && this.want.length) this.ready(this.want.shift()!);
    for (let k = Math.min(60, all.length); k > 0 && this.left > 0; k--) {
      const w = all[this.at = (this.at + 1) % all.length], [ax, az] = w.pts[0], r = w.len + 130;
      if (w.len > 14 && Math.abs(ax - px) < r && Math.abs(az - pz) < r) this.ready(w);
    }
    this.left = Math.max(this.left, metres / 2);                                       // y lo que pida la gente que se mueve
  }

  /** ¿Es acera, contando con los escalones de la máscara? */
  private soft(x: number, z: number) { const { ok } = this; return ok(x, z) || ok(x + 1, z) || ok(x - 1, z) || ok(x, z + 1) || ok(x, z - 1); }
  /** ¿Se va andando en línea recta de un punto a otro sin salir de la acera, dar con una pared ni cruzar ninguna calle? */
  private clearWalk(ax: number, az: number, bx: number, bz: number, near: Way[]): boolean {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.7); for (let i = 1; i < n; i++) if (!this.soft(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return false;
    const over = (px: number, pz: number) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);
    for (const { pts } of near) for (let i = 0; i + 1 < pts.length; i++) {
      const [cx, cz] = pts[i], [dx, dz] = pts[i + 1], t = (ex: number, ez: number) => (dx - cx) * (ez - cz) - (dz - cz) * (ex - cx);
      if (over(cx, cz) * over(dx, dz) < 0 && t(ax, az) * t(bx, bz) < 0) return false;
    }
    return this.walls(ax, az, bx, bz).length === 0;
  }

  /** Con qué tramos sigue la acera desde (x, z), a `s` metros de `st`, ya en su final, para quien iba hacia (fx, fz) por `lane` (1, lo más a su derecha; −1, a su izquierda); null si aún hay que mirar alguna calle. */
  next(st: Strip, s: number, x: number, z: number, fx: number, fz: number, lane: number): Turn[] | null {
    const near = this.ways().filter((w) => { const [ax, az] = w.pts[0]; return Math.abs(ax - x) < w.len + 20 && Math.abs(az - z) < w.len + 20; }), out: Turn[] = []; let wait = false;
    for (const w of near) {
      let d2 = 20 * 20, at = 0;                                                     // el punto de la vía más cercano
      for (let i = 0; i + 1 < w.pts.length; i++) {
        const [ax, az] = w.pts[i], dx = w.pts[i + 1][0] - ax, dz = w.pts[i + 1][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), d = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
        if (d < d2) { d2 = d; at = w.cum[i] + (w.cum[i + 1] - w.cum[i]) * t; }
      }
      if (d2 >= 400 || w.len <= 14) continue;
      const l = this.ready(w, true); if (!l) wait = true;
      for (const t of wait ? [] : l!) for (const dir of [1, -1] as const) {
        if (t.to - t.from < STUB) continue;
        const u = lane * t.side * dir; let best = 7, q = -1;                          // y del tramo de acera, por donde iría
        for (let k = Math.max(t.from, Math.floor(at) - 12); k <= Math.min(t.to, at + 12); k++) { const [a, b] = spot(w, t.side, k, offset(t, k, u)), d = Math.hypot(a - x, b - z); if (d < best) { best = d; q = k; } }
        const left = dir > 0 ? t.to - q : q - t.from; if (q < 0 || left < SHORT || (t === st && Math.abs(q - s) < 10)) continue;
        let e = q, a = 0, b = 0; for (let k = 1.5; k <= Math.max(1.5, Math.min(4.5, left - 3)); k++) { e = q + dir * Math.min(k, left - 3); [a, b] = spot(w, t.side, e, offset(t, e, u)); if (!this.posts.between(x, z, a, b)) break; }      // un poco más allá si así no hay nada plantado en medio
        if (!this.clearWalk(x, z, a, b, near)) continue;
        const f = frame(w, e); out.push({ strip: t, s: e, dir, x: a, z: b, weight: Math.exp(1.4 * dir * (f.dx * fx + f.dz * fz)) });
      }
    }
    return wait ? null : out;
  }
}

/** A qué distancia se empieza a rodear lo que hay delante (más, si hay que apartarse mucho), hasta dónde se mira, y a los lados (m). */
const AHEAD = 2.4, SEE = 3.8, ASIDE = 3;
/** Qué parte de lo que hay que apartarse toca ya, a `d` metros de lo que se rodea: empieza a `reach` y está del todo al llegar. */
const ease = (d: number, reach: number) => 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, (Math.abs(d) - 0.35) / (reach - 0.35))));
const CELL = 4, cell = (x: number, z: number) => (Math.floor(x / CELL) + 32768) * 65536 + Math.floor(z / CELL) + 32768;
interface Post { x: number; z: number; r: number; tile: string }
/** Quien rodea algo: por qué lado (1, por su derecha; se mantiene hasta que lo pasa), hacia dónde iba al elegirlo y cuánto se ha apartado ya de su línea. */
export interface Skirting { round: number; rx: number; rz: number; kx: number; kz: number }
/** Alguien que está cerca: cuánto queda por delante y a la derecha de quien mira, y a qué distancia hay que pasar de él. */
export interface Near { a: number; l: number; c: number }

/** Lo que se rodea de una tesela, en círculos [x, z, radio]: troncos, farolas y semáforos, y el mobiliario (lo alargado, en varios). */
export function postsOf(obstacles: BuildingCollider[], lamps: readonly (readonly (number | undefined)[])[]): number[][] {
  const out = lamps.map(([x = 0, z = 0]) => [x, z, 0.12]);
  for (const o of obstacles) {
    if (!isPost(o)) continue;
    const [[ax, az], [bx, bz], [cx, cz]] = o.p, x = (ax + cx) / 2, z = (az + cz) / 2;
    if (o.p.length > 6) { const h = o.p.length >> 1, [dx, dz] = o.p[h]; out.push([(ax + dx) / 2, (az + dz) / 2, Math.hypot(dx - ax, dz - az) / 2]); continue; }
    let long = Math.hypot(bx - ax, bz - az), wide = Math.hypot(cx - bx, cz - bz), ux = (bx - ax) / long, uz = (bz - az) / long; if (wide > long) { ux = (cx - bx) / wide; uz = (cz - bz) / wide; [long, wide] = [wide, long]; }
    const n = Math.max(1, Math.round(long / wide)), gap = n > 1 ? (long - wide) / (n - 1) : 0; for (let i = 0; i < n; i++) out.push([x + ux * gap * (i - (n - 1) / 2), z + uz * gap * (i - (n - 1) / 2), wide / 2]);
  }
  return out;
}

/** Troncos, farolas y demás cosas finas plantadas en la acera: se rodean al andar. */
export class Posts {
  private cells = new Map<number, Post[]>();
  /** En qué casillas hay algo de cada tesela. */
  private used = new Map<string, Set<number>>();
  private gaps: number[][] = [];
  add(tile: string, list: readonly (readonly number[])[]) {
    this.remove(tile); const used = new Set<number>(); this.used.set(tile, used);
    for (const [x, z, r] of list) { const k = cell(x, z), l = this.cells.get(k), p = { x, z, r, tile }; used.add(k); if (l) l.push(p); else this.cells.set(k, [p]); }
  }
  remove(tile: string) {
    for (const k of this.used.get(tile) ?? []) { const rest = this.cells.get(k)!.filter((p) => p.tile !== tile); if (rest.length) this.cells.set(k, rest); else this.cells.delete(k); }
    this.used.delete(tile);
  }

  /** ¿Hay algo plantado en la línea de (ax, az) a (bx, bz), o justo en su final? */
  between(ax: number, az: number, bx: number, bz: number): boolean {
    const len = Math.hypot(bx - ax, bz - az), n = Math.ceil(len / 0.5);
    for (let k = 1; k <= n; k++) { const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n; for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (const p of this.cells.get(cell(x + i, z + j)) ?? []) if ((p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + (k === n ? 2 : 1) * BODY) ** 2) return true; }
    return false;
  }

  /** Los que hay a la altura de un punto de la vía, a un lado y entre dos separaciones de su eje: [separación, radio]. */
  beside(f: Frame, side: number, from: number, to: number): [number, number][] {
    const out: [number, number][] = [], px = -f.dz * side, pz = f.dx * side; let was = -1;
    for (let e = from; e <= to; e += 2) {
      const k = cell(f.x + px * e, f.z + pz * e); if (k === was) continue; was = k;
      for (const p of this.cells.get(k) ?? []) { const x = p.x - f.x, z = p.z - f.z, d = x * px + z * pz; if (Math.abs(x * f.dx + z * f.dz) < 1 && d >= from && d <= to) out.push([d, p.r]); }
    }
    return out;
  }

  /**
   * Cuánto se aparta a su derecha (m; negativo, a su izquierda) quien pasa por (x, z) hacia (fx, fz): lo justo para el hueco libre más cercano entre lo que hay plantado delante y, dentro de ese
   * hueco, lo que haga falta para no tropezar con la gente (`crowd`). Se separa y vuelve a su línea poco a poco.
   */
  aside(x: number, z: number, fx: number, fz: number, ok: Walkable, who: Skirting, crowd: readonly Near[] = []): number {
    const near = this.gaps, same = who.rx * fx + who.rz * fz, now = who.kz * fx - who.kx * fz; let hit = false, e = 0, w = 0; near.length = 0;
    if (same < 0.5) who.round = same < -0.5 ? -who.round : 0; who.rx = fx; who.rz = fz;                  // si se da la vuelta, su derecha es la que era su izquierda
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of this.cells.get(cell(x + i * CELL, z + j * CELL)) ?? []) {
      const rx = p.x - x, rz = p.z - z, a = rx * fx + rz * fz, l = rz * fx - rx * fz, c = p.r + BODY; if (Math.abs(a) > SEE || Math.abs(l) > ASIDE) continue;
      near.push([l - c, l + c, a]); if ((Math.abs(l) < c || (a > -0.7 && a < 1.2 && now * l > 0 && Math.abs(now) > Math.abs(l)))) hit = true;      // le corta el paso, o la vuelta a su línea
    }
    if (hit) {
      /** Hasta dónde hay que irse por un lado (1, la derecha) para pasar de todo lo que se junta ahí. */
      const edge = (sg: number) => {
        let e = 0; if (now * sg > 0) for (const [a, b, d] of near) if (d > -0.7 && d < 1.2 && (sg > 0 ? a > 0 && a < now && b > e : b < 0 && b > now && a < e)) e = sg > 0 ? b : a;
        for (let again = true; again;) { again = false; for (const [a, b] of near) if (a < e + 0.02 && b > e - 0.02 && (sg > 0 ? b > e + 0.02 : a < e - 0.02)) { e = sg > 0 ? b : a; again = true; } }
        return e;
      };
      const right = edge(1), left = edge(-1), room = (e: number) => near.every(([a, b, d]) => (e > 0 ? b < 0 || a > e : a > 0 || b < e) || ok(x + fx * d - fz * e, z + fz * d + fx * e));
      if (!who.round) { const one = right < -left ? right : left, two = one === right ? left : right, here = now > 0 ? right : left; who.round = Math.sign(Math.abs(now) > 0.3 && room(here) ? here : !room(one) && room(two) ? two : one); }      // por donde ya iba, por el lado más corto o por el que quepa
      e = who.round > 0 ? right : who.round < 0 ? left : 0; const reach = Math.min(SEE, Math.max(AHEAD, 1.2 + 1.25 * Math.abs(e)));
      for (const [a, b, d] of near) if (e > 0 ? b > 0 && a < e : a < 0 && b > e) w = Math.max(w, ease(d, reach));
    } else who.round = 0;

    /** Cuánto se tropieza con la gente pasando a `at` metros de su línea. */
    const clash = (at: number) => { let t = 0; for (const { a, l, c } of crowd) t += Math.max(0, c - Math.abs(at - l)) * (1 - 0.25 * Math.min(3, Math.abs(a))); return t; };
    let best = e, least = clash(e); if (!least) return e * w;
    /** ¿Se puede ir a esa separación, dentro del mismo hueco y sin salirse de la acera? */
    const fits = (at: number) => near.every(([a, b, d]) => d < -0.7 || d > 1.5 || Math.max(at, e) < a + 0.03 || Math.min(at, e) > b - 0.03) && ok(x - fz * at, z + fx * at) && ok(x + fx - fz * at, z + fz + fx * at);
    least += 0.1 * Math.abs(e - now); let s = 0;
    for (const { a, l, c } of crowd) {
      if (Math.abs(e - l) < c) s = Math.max(s, ease(a, AHEAD));
      for (const side of [c, -c]) {
        let at = l + side; for (const back = 0.1 * Math.sign(e - at); Math.abs(at - e) > 0.1 && !fits(at);) at += back;      // hasta donde quepa; si no, se rozan
        const cost = clash(at) + 0.3 * Math.abs(at - e) + 0.1 * Math.abs(at - now); if (Math.abs(at - e) > 0.1 && cost < least) { least = cost; best = at; }
      }
    }
    return e * w + (best - e) * s;
  }
}
