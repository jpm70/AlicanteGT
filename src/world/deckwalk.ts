import * as THREE from 'three';
import type { DeckLine } from './decks';

/**
 * Pasarelas peatonales pegadas a un puente (la acera del puente, que en los datos es una vía aparte): al darles su ancho se montaban hasta 3,3 m sobre el
 * carril, con sus barandillas, y el coche las atravesaba. Aquí se apartan hacia fuera lo justo para quedar al lado, y se mueve la malla de la tesela a juego.
 */

type Hf = (x: number, z: number) => number;
type Pause = () => Promise<void>;
/** Hueco entre los dos bordes (cada pretil sobresale 5 cm) y cuánto puede cambiar el desplazamiento por metro de paseo. */
const GAP = 0.15, SLOPE = 0.3;
/** Por debajo de esto cabe entera bajo el tablero: el arranque de la rampa se queda en su sitio y no invade la calle de al lado (Av. de la Caja de Ahorros). */
const UNDER = 2.1;

/** Una pasarela que se mueve: `p` como en la tesela y `s`, los metros que se aparta cada punto a lo largo de su normal (−tz, tx). */
export interface WalkShift { w: number; p: [number, number, number][]; n: [number, number][]; s: number[] }

const normals = (p: [number, number, number][]) => p.map((_, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l] as [number, number]; });

/** Las pasarelas de `walks` que invaden a su altura el carril de alguno de los puentes `roads`, con lo que hay que apartarlas. */
export function walkShifts(walks: DeckLine[], roads: DeckLine[], hf: Hf): WalkShift[] {
  const out: WalkShift[] = [];
  const box = (p: [number, number, number][]) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } return [x0, x1, z0, z1]; };
  for (const wk of walks) {
    if (wk.w > 3.5 || !wk.p.some((q) => q[2] > 0.5)) continue;
    const n = normals(wk.p), s = wk.p.map(() => 0), B = box(wk.p);
    for (const rd of roads) {
      if (rd.w <= 3.5 || !rd.p.some((q) => q[2] > 0.5)) continue;
      const D = box(rd.p);
      if (D[0] > B[1] + 12 || D[1] < B[0] - 12 || D[2] > B[3] + 12 || D[3] < B[2] - 12) continue;
      const own = wk.p.map(() => 0), low = wk.p.map(() => 0);
      let hit = false;
      wk.p.forEach((q, i) => {
        let best = Infinity, side = 0, y = 0;
        for (let k = 0; k < rd.p.length - 1; k++) {
          const [ax, az, ao] = rd.p[k], [bx, bz, bo] = rd.p[k + 1], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
          if (L < 0.01 || Math.min(ax, bx) - 12 > q[0] || Math.max(ax, bx) + 12 < q[0] || Math.min(az, bz) - 12 > q[1] || Math.max(az, bz) + 12 < q[1]) continue;
          const t = ((q[0] - ax) * dx + (q[1] - az) * dz) / (L * L);
          if (t < -0.05 || t > 1.05) continue;
          const lat = ((q[0] - ax) * -dz + (q[1] - az) * dx) / L, par = (n[i][0] * -dz + n[i][1] * dx) / L;      // lado del puente en el que está, y si van paralelos
          if (Math.abs(par) < 0.8 || Math.abs(lat) >= best) continue;
          best = Math.abs(lat); side = Math.sign(lat || 1) * Math.sign(par); y = (hf(ax, az) + ao) * (1 - t) + (hf(bx, bz) + bo) * t;
        }
        const over = (rd.w + wk.w) / 2 - best;
        const dy = hf(q[0], q[1]) + q[2] - y;
        if (over <= -GAP) return;
        if (dy < -UNDER) { low[i] = side * (over + GAP); return; }
        own[i] = side * (over + GAP);
        if (over > 0.1 && Math.abs(dy) < 1.6) hit = true;
      });
      const a = own.findIndex((v) => v), b = own.reduce((m, v, i) => (v ? i : m), -1);
      low.forEach((v, i) => { if (v && i > a && i < b) own[i] = v; });                     // baja un momento entre dos sitios apartados: sigue recta
      if (hit) own.forEach((v, i) => { if (Math.abs(v) > Math.abs(s[i])) s[i] = v; });
    }
    if (!s.some((v) => v)) continue;
    // sin quiebros: el desplazamiento se desvanece poco a poco donde el puente ya ha acabado o la rampa va por debajo
    const ease = (i: number, j: number) => { const v = Math.abs(s[j]) - SLOPE * Math.hypot(wk.p[i][0] - wk.p[j][0], wk.p[i][1] - wk.p[j][1]); if (v > Math.abs(s[i])) s[i] = v * Math.sign(s[j]); };
    for (let i = 1; i < s.length; i++) ease(i, i - 1);
    for (let i = s.length - 2; i >= 0; i--) ease(i, i + 1);
    out.push({ w: wk.w, p: wk.p, n, s });
  }
  return out;
}

/**
 * Aparta en la malla `Deck` o `Struct` de la tesela los vértices de esas pasarelas (tools/world_decks.py los pone en el corte de cada punto del eje: suelo, pretiles, cara
 * de abajo y pilares). `roads`: los puentes, para no llevarse un vértice suyo que caiga al lado. Devuelve cuántos mueve.
 */
export async function moveWalks(geo: THREE.BufferGeometry, scale: { x: number; y: number; z: number }, offset: { x: number; y: number; z: number }, walks: WalkShift[], roads: DeckLine[], hf: Hf, pause?: Pause): Promise<number> {
  if (!walks.length) return 0;
  const C = 8, cells = new Map<number, { x: number; z: number; nx: number; nz: number; h: number; y: number; s: number; foot: boolean }[]>();
  const x0 = Math.min(...walks.flatMap((w) => w.p.map((q) => q[0]))) - 12, x1 = Math.max(...walks.flatMap((w) => w.p.map((q) => q[0]))) + 12;
  const z0 = Math.min(...walks.flatMap((w) => w.p.map((q) => q[1]))) - 12, z1 = Math.max(...walks.flatMap((w) => w.p.map((q) => q[1]))) + 12;
  const add = (p: [number, number, number][], n: [number, number][], w: number, o: (k: number) => number, s: (k: number) => number, foot: boolean) => p.forEach((q, k) => {
    if (q[0] < x0 || q[0] > x1 || q[1] < z0 || q[1] > z1) return;
    const e = { x: q[0], z: q[1], nx: n[k][0], nz: n[k][1], h: w / 2, y: hf(q[0], q[1]) + o(k), s: s(k), foot }, r = e.h + 0.4;
    for (let i = Math.floor((e.x - r) / C); i <= Math.floor((e.x + r) / C); i++) for (let j = Math.floor((e.z - r) / C); j <= Math.floor((e.z + r) / C); j++) { const key = i * 100003 + j, arr = cells.get(key); if (arr) arr.push(e); else cells.set(key, [e]); }
  });
  for (const w of walks) add(w.p, w.n, w.w, (k) => w.p[k][2], (k) => w.s[k], true);
  for (const d of roads) add(d.p, normals(d.p), d.w, (k) => (d.o0 ? d.o0[k] : d.p[k][2]), () => 0, false);
  const pos = geo.attributes.position, P = new Float32Array(pos.count * 3);
  let n = 0;
  for (let v = 0; v < pos.count; v++) {
    if (pause && v % 1024 === 1023) await pause();
    P[v * 3] = pos.getX(v); P[v * 3 + 1] = pos.getY(v); P[v * 3 + 2] = pos.getZ(v);
    const x = P[v * 3] * scale.x + offset.x, y = P[v * 3 + 1] * scale.y + offset.y, z = P[v * 3 + 2] * scale.z + offset.z;
    let best = 0.3, hit: { nx: number; nz: number; s: number } | null = null;
    for (const e of cells.get(Math.floor(x / C) * 100003 + Math.floor(z / C)) ?? []) {
      const along = Math.abs((x - e.x) * e.nz - (z - e.z) * e.nx), across = Math.abs((x - e.x) * e.nx + (z - e.z) * e.nz), up = y - e.y;
      const err = along + Math.max(0, Math.abs(across - e.h) - 0.16) + Math.min(Math.abs(up - 0.04), Math.abs(up - 0.95), Math.abs(up + 0.9));
      if (err < best) { best = err; hit = e; }
      else if (e.foot && !hit && along < 0.55 && across < 0.55 && up < -0.8) hit = e;                      // un pilar (caja de 0,7 m bajo el eje)
    }
    if (hit?.s) { P[v * 3] += (hit.nx * hit.s) / scale.x; P[v * 3 + 2] += (hit.nz * hit.s) / scale.z; n++; }
  }
  if (n) { geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.computeBoundingBox(); geo.computeBoundingSphere(); }
  return n;
}
