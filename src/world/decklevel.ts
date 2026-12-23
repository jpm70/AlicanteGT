import * as THREE from 'three';
import { drivable } from './deckcut';
import type { DeckLine } from './decks';

/**
 * Puentes de doble calzada: cada sentido es una vía aparte, con su propia rampa, y muchas veces se pisan. El pretil de uno quedaba en medio del carril del otro y
 * entre los dos había escalones de hasta 1,2 m. Aquí se igualan las alturas donde se pisan (la mayor de las dos, con una rampa común hasta la calle en los extremos)
 * y se mueve la malla de la tesela a juego. El pretil que sobra lo quita un DeckCutter con margen (WorldScene).
 */

type Hf = (x: number, z: number) => number;
type Pause = () => Promise<void>;
/** Al separarse del otro tablero, cuánto puede volver a su altura (m por m de separación). */
const PART = 1;
/** Rampa común desde un extremo: arranca suave y sigue al 36 %, como las de tools/world_decks.py. */
const ramp = (s: number) => (s < 3 ? 0.06 * s * s : 0.54 + 0.36 * (s - 3));

/** Punto más cercano del eje de `d` (con las cotas `Y` de sus vértices): distancia lateral, cota, dirección y cuánto queda más allá de un extremo. */
function near(d: DeckLine, Y: number[], x: number, z: number) {
  let best: { d: number; y: number; ux: number; uz: number; past: number } | null = null;
  const last = d.p.length - 2;
  for (let k = 0; k <= last; k++) {
    const [ax, az] = d.p[k], [bx, bz] = d.p[k + 1], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    if (L < 0.01) continue;
    const s = ((x - ax) * dx + (z - az) * dz) / L, t = Math.max(0, Math.min(1, s / L)), past = k === 0 && s < 0 ? -s : k === last && s > L ? s - L : 0;
    const lat = past ? Math.abs((x - ax) * dz - (z - az) * dx) / L : Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (!best || lat + past < best.d + best.past) best = { d: lat, y: Y[k] + (Y[k + 1] - Y[k]) * t, ux: dx / L, uz: dz / L, past };
  }
  return best;
}

/** Los tableros con las alturas igualadas; los de doble calzada llevan en `o0` las alturas con las que se dibujó la tesela. */
export function levelDecks(decks: DeckLine[], hf: Hf): DeckLine[] {
  const Y = decks.map((d) => d.p.map((q) => hf(q[0], q[1]) + q[2])), box = decks.map((d) => { const X = d.p.map((q) => q[0]), Z = d.p.map((q) => q[1]); return [Math.min(...X) - 15, Math.max(...X) + 15, Math.min(...Z) - 15, Math.max(...Z) + 15]; });
  const bridge = decks.map((d) => drivable(d) && d.p.some((q) => q[2] > 0.5) && d.p.every((q) => q[2] > -0.05));
  /** ¿Van juntos y a la misma altura, metro arriba o abajo, en todo lo que se pisan? (uno que cruza por encima de otro no) */
  const twin = (a: number, b: number) => {
    let n = 0;
    for (let k = 0; k < decks[a].p.length; k++) {
      const P = decks[a].p, [x, z] = P[k], q = near(decks[b], Y[b], x, z);
      if (!q || q.past || q.d > (decks[a].w + decks[b].w) / 2 - 0.2) continue;
      const u = P[Math.max(0, k - 1)], v = P[Math.min(P.length - 1, k + 1)], L = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1;
      if (Math.abs(((v[0] - u[0]) * q.ux + (v[1] - u[1]) * q.uz) / L) < 0.95 || Math.abs(Y[a][k] - q.y) > 1.6) return false;
      n++;
    }
    return n >= 3;                                                           // los que solo se tocan por la punta (uno sigue al otro) no
  };
  const pairs: [number, number][] = [];
  for (let a = 0; a < decks.length; a++) for (let b = a + 1; b < decks.length; b++) {
    if (!bridge[a] || !bridge[b] || box[a][0] > box[b][1] || box[b][0] > box[a][1] || box[a][2] > box[b][3] || box[b][2] > box[a][3]) continue;
    if (twin(a, b) && twin(b, a)) pairs.push([a, b], [b, a]);
  }
  // grupos de calzadas seguidas (puede haber tres)
  const group = decks.map((_, i) => i), find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  for (const [a, b] of pairs) group[find(a)] = find(b);
  const twins = new Set(pairs.flat()), start = Y.map((y) => y.slice());
  // 1) todos a la altura del más alto donde se pisan
  for (let pass = 0; pass < 4; pass++) for (const [a, b] of pairs) decks[a].p.forEach((p, k) => {
    const q = near(decks[b], Y[b], p[0], p[1]);
    if (q && !q.past) Y[a][k] = Math.max(Y[a][k], q.y - PART * Math.max(0, q.d - ((decks[a].w + decks[b].w) / 2 - 0.2)));
  });
  // 2) y desde cada extremo de cualquiera de ellos, una rampa común: ahí todos están a ras de calle
  for (const a of twins) decks[a].p.forEach((p, k) => {
    const P = decks[a].p, own = Math.min(Math.hypot(p[0] - P[0][0], p[1] - P[0][1]), Math.hypot(p[0] - P[P.length - 1][0], p[1] - P[P.length - 1][1])), g = hf(p[0], p[1]);
    for (const c of twins) if (find(c) === find(a)) for (const [e, f, y] of [[decks[c].p[0], decks[c].p[1], start[c][0]], [decks[c].p[decks[c].p.length - 1], decks[c].p[decks[c].p.length - 2], start[c][start[c].length - 1]]] as const) {
      if (Math.hypot(p[0] - e[0], p[1] - e[1]) > 25) continue;
      const u = P[Math.max(0, k - 1)], v = P[Math.min(P.length - 1, k + 1)], tx = v[0] - u[0], tz = v[1] - u[1], L = Math.hypot(tx, tz) || 1;        // a lo largo de su propia calzada
      const s = (((p[0] - e[0]) * tx + (p[1] - e[1]) * tz) / L) * Math.sign(tx * (f[0] - e[0]) + tz * (f[1] - e[1]));
      Y[a][k] = Math.min(Y[a][k], s < 0 && own < 12 ? g : y + ramp(Math.abs(s)));
    }
    Y[a][k] = Math.max(Y[a][k], g);
  });
  // 3) lo poco que quede entre dos vecinos (van girados unos grados y sus puntos no coinciden), a medias
  for (let pass = 0; pass < 6; pass++) for (const [a, b] of pairs) decks[a].p.forEach((p, k) => {
    const q = near(decks[b], Y[b], p[0], p[1]);
    if (q && !q.past && k > 0 && k < Y[a].length - 1 && q.d < (decks[a].w + decks[b].w) / 2 - 0.2) Y[a][k] = (Y[a][k] + q.y) / 2;
  });
  return decks.map((d, i) => (twins.has(i) ? { w: d.w, p: d.p.map((q, k) => [q[0], q[1], Y[i][k] - hf(q[0], q[1])] as [number, number, number]), o0: d.p.map((q) => q[2]) } : d));
}

/** Pasa a las alturas nuevas los vértices de la malla `Deck` o `Struct` de la tesela (tools/world_decks.py los pone en el corte de cada punto del eje). Devuelve cuántos mueve. */
export async function shiftDecks(geo: THREE.BufferGeometry, scale: { x: number; y: number; z: number }, offset: { x: number; y: number; z: number }, decks: DeckLine[], hf: Hf, pause?: Pause): Promise<number> {
  const C = 8, cells = new Map<number, { x: number; z: number; tx: number; tz: number; h: number; y: number; dy: number }[]>();
  for (const d of decks) if (d.o0) d.p.forEach((q, k) => {
    const dy = q[2] - d.o0![k];
    const a = d.p[Math.max(0, k - 1)], b = d.p[Math.min(d.p.length - 1, k + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const e = { x: q[0], z: q[1], tx: (b[0] - a[0]) / L, tz: (b[1] - a[1]) / L, h: d.w / 2, y: hf(q[0], q[1]) + d.o0![k], dy }, r = e.h + 0.3;
    for (let i = Math.floor((e.x - r) / C); i <= Math.floor((e.x + r) / C); i++) for (let j = Math.floor((e.z - r) / C); j <= Math.floor((e.z + r) / C); j++) { const key = i * 100003 + j, arr = cells.get(key); if (arr) arr.push(e); else cells.set(key, [e]); }
  });
  if (!cells.size) return 0;
  const pos = geo.attributes.position, P = new Float32Array(pos.count * 3);
  let n = 0;
  for (let v = 0; v < pos.count; v++) {
    if (pause && v % 1024 === 1023) await pause();
    P[v * 3] = pos.getX(v); P[v * 3 + 1] = pos.getY(v); P[v * 3 + 2] = pos.getZ(v);
    const x = P[v * 3] * scale.x + offset.x, y = P[v * 3 + 1] * scale.y + offset.y, z = P[v * 3 + 2] * scale.z + offset.z;
    let best = 0.3, dy = 0;
    for (const e of cells.get(Math.floor(x / C) * 100003 + Math.floor(z / C)) ?? []) {
      const along = Math.abs((x - e.x) * e.tx + (z - e.z) * e.tz), lat = Math.abs(Math.abs((x - e.x) * e.tz - (z - e.z) * e.tx) - e.h), up = y - e.y;
      const err = along + Math.max(0, lat - 0.16) + Math.min(Math.abs(up - 0.04), Math.abs(up - 0.95), Math.abs(up + 0.9));      // asfalto, remate del pretil y cara de abajo
      if (err < best) { best = err; dy = e.dy; }
    }
    if (dy) { P[v * 3 + 1] += dy / scale.y; n++; }
  }
  if (n) geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  return n;
}
