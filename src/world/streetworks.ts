import * as THREE from 'three';
import { TILE } from './geo';
import { ROAD_PX } from './roads';

/** Malla del suelo con sus posiciones cuantizadas: mundo = valor × escala + posición. */
export interface Sheet { geo: THREE.BufferGeometry; scale: THREE.Vector3; position: THREE.Vector3 }
/** Caras añadidas a la malla del bordillo (alcorques y rebajes). Segunda componente de `ak`: 10-12 baldosa de botones, 19-21 tierra, 29-31 grava. */
export interface Extra { pos: number[]; ak: number[]; idx: number[] }
/** Ancho de la cara superior del bordillo y lo que asoma sobre la acera (m). */
export const KERB_W = 0.15, KERB_UP = 0.012;
type Pause = (() => Promise<void>) | undefined;

/** Rebaje de un paso de cebra, en metros de la tesela: punto del bordillo, dirección a lo largo (t) y hacia la acera (n), medio ancho y fondo. */
export interface Ramp { x: number; z: number; tx: number; tz: number; nx: number; nz: number; half: number; depth: number; back: number[] }
/** Largo de cada costado inclinado del rebaje y lo que asoma el bordillo rebajado sobre la calzada (m). */
export const FLARE = 0.6, LOW = 0.02;

/** Altura del suelo pavimentado en cada punto (x, z de la tesela), o NaN si no cae sobre ninguna de las mallas. */
export async function heightsOn(sheets: Sheet[], pts: Float32Array, x0: number, z0: number, pause?: Pause): Promise<Float32Array> {
  const n = pts.length >> 1, out = new Float32Array(n).fill(NaN), C = 4, NC = Math.ceil(TILE / C);
  const head = new Int32Array(NC * NC).fill(-1), next = new Int32Array(n), cl = (v: number) => Math.max(0, Math.min(NC - 1, Math.floor(v / C)));
  for (let i = 0; i < n; i++) { const c = cl(pts[i * 2 + 1]) * NC + cl(pts[i * 2]); next[i] = head[c]; head[c] = i; }
  for (const { geo, scale, position } of sheets) {
    const p = geo.attributes.position, ix = geo.index;
    if (!ix) continue;
    const V = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { V[i * 3] = p.getX(i) * scale.x + position.x - x0; V[i * 3 + 1] = p.getY(i) * scale.y + position.y; V[i * 3 + 2] = p.getZ(i) * scale.z + position.z - z0; }
    if (pause) await pause();
    const ia = ix.array;
    for (let t = 0; t < ia.length; t += 3) {
      if (pause && t % 12288 === 0) await pause();
      const a = ia[t] * 3, b = ia[t + 1] * 3, c = ia[t + 2] * 3, ax = V[a], az = V[a + 2], bx = V[b] - ax, bz = V[b + 2] - az, cx = V[c] - ax, cz = V[c + 2] - az, det = bx * cz - bz * cx;
      if (Math.abs(det) < 1e-6) continue;
      const i0 = cl(ax + Math.min(0, bx, cx)), i1 = cl(ax + Math.max(0, bx, cx)), j0 = cl(az + Math.min(0, bz, cz)), j1 = cl(az + Math.max(0, bz, cz));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (let k = head[j * NC + i]; k >= 0; k = next[k]) {
        const px = pts[k * 2] - ax, pz = pts[k * 2 + 1] - az, u = (px * cz - pz * cx) / det, v = (bx * pz - bz * px) / det;
        if (u < -1e-3 || v < -1e-3 || u + v > 1.001) continue;
        const y = V[a + 1] + u * (V[b + 1] - V[a + 1]) + v * (V[c + 1] - V[a + 1]);
        if (!(out[k] >= y)) out[k] = y;
      }
    }
  }
  return out;
}

/**
 * Rebajes de los pasos de cebra (`cross`: centro, dirección de la calle y ancho): uno a cada lado, donde el paso toca un bordillo recto y hay acera detrás.
 * `T` son los tramos de `kerbSegments`.
 */
export async function planRamps(cross: number[][], T: Float32Array, sheets: Sheet[], x0: number, z0: number, pause?: Pause): Promise<Ramp[]> {
  const cand: Ramp[] = [], nQ = T.length >> 3, DEPTHS = [1.3, 1, 0.7];
  for (const [wx, wz, fx, fz, w] of cross) {
    if (pause) await pause();
    const cx = wx - x0, cz = wz - z0, near: number[] = [], R = w / 2 + 8;
    for (let q = 0; q < nQ; q++) { const o = q * 8; if (Math.abs(T[o] - cx) < R && Math.abs(T[o + 1] - cz) < R) near.push(o); }
    for (const s of [1, -1]) {
      const dx = -fz * s, dz = fx * s;
      let best = Infinity, bo = -1;
      for (const o of near) {                                                             // primer bordillo que encuentra quien cruza hacia ese lado
        const ex = T[o + 2] - T[o], ez = T[o + 3] - T[o + 1], det = dx * ez - dz * ex, L = Math.hypot(ex, ez);
        if (Math.abs(det) < 0.7 * L || L < 0.01) continue;
        const ax = T[o] - cx, az = T[o + 1] - cz, d = (ax * ez - az * ex) / det, u = (ax * dz - az * dx) / det;
        if (u < -0.001 || u > 1.001 || d < w / 2 - 1.2 || d > w / 2 + 3 || (dx * ez - dz * ex) < 0) continue;
        if (d < best) { best = d; bo = o; }
      }
      if (bo < 0) continue;
      const ex = T[bo + 2] - T[bo], ez = T[bo + 3] - T[bo + 1], L = Math.hypot(ex, ez), tx = ex / L, tz = ez / L, nx = tz, nz = -tx;
      search: for (const flat of [1.5, 1.1, 0.75]) for (const slide of [0, 0.5, -0.5, 1, -1]) {   // junto a una esquina el bordillo curva: se busca el tramo recto a menos de 1 m
        const half = flat + FLARE, x = cx + dx * best + tx * slide, z = cz + dz * best + tz * slide;
        let cover = 0, ok = true;
        for (const o of near) {                                                           // el bordillo tiene que seguir recto en todo el ancho
          const a = (T[o] - x) * tx + (T[o + 1] - z) * tz, b = (T[o + 2] - x) * tx + (T[o + 3] - z) * tz, la = (T[o] - x) * nx + (T[o + 1] - z) * nz, lb = (T[o + 2] - x) * nx + (T[o + 3] - z) * nz;
          if (b <= a) continue;
          const c0 = Math.max(a, -half), c1 = Math.min(b, half);
          if (c1 - c0 < 1e-3) continue;
          const l0 = la + ((lb - la) * (c0 - a)) / (b - a), l1 = la + ((lb - la) * (c1 - a)) / (b - a);
          if (Math.max(Math.abs(l0), Math.abs(l1)) < 0.1) cover += c1 - c0; else if (Math.min(Math.abs(l0), Math.abs(l1)) < 1.6) ok = false;
        }
        if (!ok || Math.abs(cover - 2 * half) > 0.1) continue;
        if (cand.some((r) => Math.hypot(r.x - x, r.z - z) < r.half + half + 0.3)) break search;
        cand.push({ x, z, tx, tz, nx, nz, half, depth: 0, back: [] });
        break search;
      }
    }
  }
  // fondo: el mayor que quepa en la acera
  const S = (r: Ramp) => [-r.half, FLARE - r.half, r.half - FLARE, r.half], pts = new Float32Array(cand.length * DEPTHS.length * 8);
  cand.forEach((r, i) => DEPTHS.forEach((D, j) => S(r).forEach((s, k) => {
    const o = ((i * DEPTHS.length + j) * 4 + k) * 2, e = KERB_W + D;
    pts[o] = r.x + r.tx * s + r.nx * e; pts[o + 1] = r.z + r.tz * s + r.nz * e;
  })));
  const h = await heightsOn(sheets, pts, x0, z0, pause);
  return cand.filter((r, i) => DEPTHS.some((D, j) => {
    const back = Array.from(h.subarray((i * DEPTHS.length + j) * 4, (i * DEPTHS.length + j) * 4 + 4));
    if (back.some(Number.isNaN)) return false;
    r.depth = D; r.back = back;
    return true;
  }));
}

/** Parte los tramos del bordillo en los rebajes y baja la parte alta hasta casi la calzada, con un costado inclinado a cada lado. */
export function lowerKerb(T: Float32Array, ramps: Ramp[]): Float32Array {
  if (!ramps.length) return T;
  const out: number[] = [], C = 8, cells = new Map<string, Ramp[]>();
  for (const r of ramps) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const k = `${Math.floor(r.x / C) + i}_${Math.floor(r.z / C) + j}`; if (!cells.has(k)) cells.set(k, []); cells.get(k)!.push(r); }
  for (let o = 0; o < T.length; o += 8) {
    const ax = T[o], az = T[o + 1], bx = T[o + 2], bz = T[o + 3];
    const rs = (cells.get(`${Math.floor((ax + bx) / 2 / C)}_${Math.floor((az + bz) / 2 / C)}`) ?? []).filter((r) => {
      const a = (ax - r.x) * r.tx + (az - r.z) * r.tz, b = (bx - r.x) * r.tx + (bz - r.z) * r.tz;
      const mid = Math.max(-r.half, Math.min(r.half, (a + b) / 2)), u = b - a > 1e-6 ? (mid - a) / (b - a) : -1;
      return u >= -0.5 && u <= 1.5 && b > -r.half && a < r.half && Math.abs((ax + (bx - ax) * u - r.x) * r.nx + (az + (bz - az) * u - r.z) * r.nz) < 0.12;
    });
    if (!rs.length) { for (let k = 0; k < 8; k++) out.push(T[o + k]); continue; }
    const cuts = [0, 1];
    for (const r of rs) {
      const a = (ax - r.x) * r.tx + (az - r.z) * r.tz, b = (bx - r.x) * r.tx + (bz - r.z) * r.tz;
      for (const s of [-r.half, FLARE - r.half, r.half - FLARE, r.half]) { const u = (s - a) / (b - a); if (u > 0.002 && u < 0.998) cuts.push(u); }
    }
    cuts.sort((p, q) => p - q);
    const at = (u: number) => {
      const x = ax + (bx - ax) * u, z = az + (bz - az) * u, lo = T[o + 4] + (T[o + 5] - T[o + 4]) * u, hi = T[o + 6] + (T[o + 7] - T[o + 6]) * u;
      let k = 0;
      for (const r of rs) k = Math.max(k, Math.min(1, (r.half - Math.abs((x - r.x) * r.tx + (z - r.z) * r.tz)) / FLARE));
      return [x, z, lo, hi + (Math.min(hi, lo + LOW) - hi) * k];
    };
    for (let i = 0; i + 1 < cuts.length; i++) { const p = at(cuts[i]), q = at(cuts[i + 1]); out.push(p[0], p[1], q[0], q[1], p[2], q[2], p[3], q[3]); }
  }
  return new Float32Array(out);
}

/** Plano inclinado de cada rebaje, con baldosas de botones. `T` = tramos ya rebajados. */
export function rampFaces(ramps: Ramp[], T: Float32Array): Extra {
  const pos: number[] = [], ak: number[] = [], idx: number[] = [];
  for (const r of ramps) {
    const S = [-r.half, FLARE - r.half, r.half - FLARE, r.half], front = S.map(() => NaN);
    for (let o = 0; o < T.length; o += 8) {
      if (Math.abs(T[o] - r.x) > 7 || Math.abs(T[o + 1] - r.z) > 7) continue;
      const a = (T[o] - r.x) * r.tx + (T[o + 1] - r.z) * r.tz, b = (T[o + 2] - r.x) * r.tx + (T[o + 3] - r.z) * r.tz;
      if (b - a < 1e-3 || Math.abs((T[o] - r.x) * r.nx + (T[o + 1] - r.z) * r.nz) > 0.2) continue;
      S.forEach((s, k) => { const u = (s - a) / (b - a); if (u > -0.01 && u < 1.01) front[k] = T[o + 6] + (T[o + 7] - T[o + 6]) * u; });
    }
    if (front.some(Number.isNaN)) continue;
    const v = pos.length / 3;
    S.forEach((s, k) => {
      const e = KERB_W + r.depth + 0.03;                                                   // pasa un poco bajo la acera: sin rendija
      pos.push(r.x + r.tx * s + r.nx * KERB_W, front[k] + KERB_UP, r.z + r.tz * s + r.nz * KERB_W, r.x + r.tx * s + r.nx * e, r.back[k], r.z + r.tz * s + r.nz * e);
      ak.push(s, 10, s, 10 + r.depth);
    });
    for (let k = 0; k < 3; k++) { const a = v + k * 2; idx.push(a, a + 2, a + 3, a, a + 3, a + 1); }
  }
  return { pos, ak, idx };
}

/** Rebajes para el sombreador de la acera, que no dibuja lo que ocupan: índice por celdas de 4 m (hasta dos por celda) y datos de cada uno. */
export function rampTextures(ramps: Ramp[]): { idx: THREE.DataTexture; data: THREE.DataTexture } {
  const N = RAMP_CELLS, I = new Uint8Array(N * N * 4), D = new Float32Array(Math.max(1, ramps.length) * 8);
  ramps.forEach((r, i) => {
    D.set([r.x, r.z, r.tx, r.tz, r.nx, r.nz, r.half, KERB_W + r.depth], i * 8);
    const c = [-r.half, r.half].flatMap((s) => [0, KERB_W + r.depth].map((e) => [r.x + r.tx * s + r.nx * e, r.z + r.tz * s + r.nz * e])), id = i + 1;
    const lo = (k: number) => Math.max(0, Math.floor((Math.min(...c.map((p) => p[k])) * N) / TILE)), hi = (k: number) => Math.min(N - 1, Math.floor((Math.max(...c.map((p) => p[k])) * N) / TILE));
    for (let j = lo(1); j <= hi(1); j++) for (let k = lo(0); k <= hi(0); k++) {
      const o = (j * N + k) * 4, f = I[o] || I[o + 1] ? 2 : 0;
      I[o + f] = id & 255; I[o + f + 1] = id >> 8;
    }
  });
  const idx = new THREE.DataTexture(I, N, N), data = new THREE.DataTexture(D, 2, Math.max(1, ramps.length), THREE.RGBAFormat, THREE.FloatType);
  idx.needsUpdate = data.needsUpdate = true;
  return { idx, data };
}
export const RAMP_CELLS = 250;

/** Funciones del sombreador de la acera: ¿cae el punto en un rebaje? */
export const RAMP_PARS = /* glsl */`
  uniform sampler2D uRampI; uniform sampler2D uRampD;
  bool inRamp(vec2 l, float id){ if (id < 0.5) return false; int i = int(id + 0.5) - 1; vec4 a = texelFetch(uRampD, ivec2(0, i), 0), b = texelFetch(uRampD, ivec2(1, i), 0);
    vec2 d = l - a.xy; float e = dot(d, b.xy); return abs(dot(d, a.zw)) < b.z && e > -0.05 && e < b.w; }
  bool atRamp(vec2 l){ vec2 u = l / ${TILE.toFixed(1)}; if (u.x < 0.0 || u.y < 0.0 || u.x >= 1.0 || u.y >= 1.0) return false;
    vec4 c = floor(texelFetch(uRampI, ivec2(u * ${RAMP_CELLS}.0), 0) * 255.0 + 0.5); return inRamp(l, c.x + c.y * 256.0) || inRamp(l, c.z + c.w * 256.0); }`;

const FRAME = 0.08, KEEP = 0.17, LIFT = 0.012;
/** Alcorques: hueco de tierra con marco de piedra al pie de cada árbol de acera, a escuadra con el solado. Se encoge si el bordillo o una pared quedan cerca, y no se pone si no cabe. */
export async function pitFaces(trees: (number | undefined)[][], roadF: Uint8Array, ramps: Ramp[], sheets: Sheet[], x0: number, z0: number, pause?: Pause): Promise<Extra & { count: number }> {
  const G = 5, L = trees.filter((t) => t[2] !== 2 && t[0]! >= x0 && t[0]! < x0 + TILE && t[1]! >= z0 && t[1]! < z0 + TILE), pts = new Float32Array(L.length * G * G * 2);
  const info = L.map((t) => {
    const x = t[0]! - x0, z = t[1]! - z0, o = (Math.min(ROAD_PX - 1, Math.floor((z / TILE) * ROAD_PX)) * ROAD_PX + Math.min(ROAD_PX - 1, Math.floor((x / TILE) * ROAD_PX))) * 4;
    const a = (Math.floor(((roadF[o + 3] % 128) + 2) / 4) % 32) * (Math.PI / 64);        // la misma dirección que usa el solado
    const half = t[2] === 1 ? 0.65 : t[3] ? Math.min(1.6, (t[5] ?? t[3] * 0.06) / 2 + 0.5) : 0.5;
    return { x, z, c: Math.cos(a), s: Math.sin(a), h: half + KEEP };
  });
  info.forEach((p, i) => { for (let j = 0; j < G; j++) for (let k = 0; k < G; k++) { const u = (k / 2 - 1) * p.h, v = (j / 2 - 1) * p.h, o = (i * G * G + j * G + k) * 2; pts[o] = p.x + p.c * u - p.s * v; pts[o + 1] = p.z + p.s * u + p.c * v; } });
  const H = await heightsOn(sheets, pts, x0, z0, pause);
  const pos: number[] = [], ak: number[] = [], idx: number[] = [], taken = new Map<string, [number, number, number][]>();
  let count = 0;
  const RECTS = [[0, 4, 0, 4], [0, 4, 0, 3], [0, 4, 1, 4], [0, 3, 0, 4], [1, 4, 0, 4], [0, 3, 0, 3], [1, 4, 0, 3], [0, 3, 1, 4], [1, 4, 1, 4]];   // columnas y filas de la rejilla, de mayor a menor
  for (let i = 0; i < info.length; i++) {
    if (pause && i % 128 === 127) await pause();
    const p = info[i], y = (k: number, j: number) => H[i * G * G + j * G + k];
    const rc = RECTS.find(([a, b, c, d]) => { for (let j = c; j <= d; j++) for (let k = a; k <= b; k++) if (Number.isNaN(y(k, j))) return false; return true; });
    if (!rc || ramps.some((r) => Math.hypot(r.x - p.x, r.z - p.z) < r.half + 0.5)) continue;
    const gx = Math.floor(p.x / 4), gz = Math.floor(p.z / 4);
    let clash = false;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const q of taken.get(`${gx + k}_${gz + j}`) ?? []) if (Math.hypot(q[0] - p.x, q[1] - p.z) < (q[2] + p.h) * 1.1) clash = true;
    if (clash) continue;
    const key = `${gx}_${gz}`; if (!taken.has(key)) taken.set(key, []); taken.get(key)!.push([p.x, p.z, p.h]);
    count++;
    const [k0, k1, j0, j1] = rc, U0 = (k0 / 2 - 1) * p.h, U1 = (k1 / 2 - 1) * p.h, V0 = (j0 / 2 - 1) * p.h, V1 = (j1 / 2 - 1) * p.h;
    const put = (u: number, v: number, a: number, b: number, lift: number) => {
      const fu = (u - U0) / (U1 - U0), fv = (v - V0) / (V1 - V0);
      const yy = (y(k0, j0) * (1 - fu) + y(k1, j0) * fu) * (1 - fv) + (y(k0, j1) * (1 - fu) + y(k1, j1) * fu) * fv;
      pos.push(p.x + p.c * u - p.s * v, yy + lift, p.z + p.s * u + p.c * v); ak.push(a, b);
    };
    const u0 = U0 + KEEP, u1 = U1 - KEEP, v0 = V0 + KEEP, v1 = V1 - KEEP, F = FRAME;
    const out = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], inn = [[u0 + F, v0 + F], [u1 - F, v0 + F], [u1 - F, v1 - F], [u0 + F, v1 - F]];
    for (let e = 0; e < 4; e++) {                                                         // marco: cuatro piezas a inglete
      const f = (e + 1) % 4, v = pos.length / 3;
      put(out[e][0], out[e][1], 0, 0.04, LIFT); put(out[f][0], out[f][1], 1, 0.04, LIFT); put(inn[f][0], inn[f][1], 1, 0.12, LIFT); put(inn[e][0], inn[e][1], 0, 0.12, LIFT);
      idx.push(v, v + 2, v + 1, v, v + 3, v + 2);
    }
    const kind = (Math.sin(p.x * 12.9898 + p.z * 78.233) * 43758.5453) % 1, base = Math.abs(kind) < 0.25 ? 30 : 20, v = pos.length / 3;   // uno de cada cuatro, con grava
    inn.forEach(([a, b], e) => put(a, b, e === 1 || e === 2 ? 1 : -1, base + (e > 1 ? 1 : -1), LIFT - 0.006));
    idx.push(v, v + 2, v + 1, v, v + 3, v + 2);
  }
  return { pos, ak, idx, count };
}
