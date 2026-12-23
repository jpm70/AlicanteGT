import * as THREE from 'three';
import { drivable } from './deckcut';
import type { DeckEdge, DeckLine } from './decks';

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

/** Medias medidas del pilar de un puente (caja de 1,7 × 1,5 m de tools/world_decks.py). */
const PILLAR = [0.85, 0.75];

/**
 * Pasa a las alturas nuevas los vértices de la malla `Deck` o `Struct` de la tesela (tools/world_decks.py los pone en el corte de cada punto del eje), con los pilares, y
 * lleva a su sitio los bordes corregidos (`edges`). Devuelve cuántos mueve.
 */
export async function shiftDecks(geo: THREE.BufferGeometry, scale: { x: number; y: number; z: number }, offset: { x: number; y: number; z: number }, decks: DeckLine[], hf: Hf, pause?: Pause): Promise<number> {
  const C = 8, cells = new Map<number, { x: number; z: number; tx: number; tz: number; h: number; y: number; dy: number; o: number; edges: DeckEdge[]; pillar: DeckLine['pillar'] }[]>();
  for (const d of decks) if (d.o0) d.p.forEach((q, k) => {
    const dy = q[2] - d.o0![k];
    const a = d.p[Math.max(0, k - 1)], b = d.p[Math.min(d.p.length - 1, k + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const e = { x: q[0], z: q[1], tx: (b[0] - a[0]) / L, tz: (b[1] - a[1]) / L, h: d.w / 2, y: hf(q[0], q[1]) + d.o0![k], dy, o: d.o0![k], edges: d.edges?.filter((c) => c.k === k) ?? [],
      pillar: d.pillar && Math.hypot(d.pillar.x - q[0], d.pillar.z - q[1]) < 0.1 ? d.pillar : undefined }, r = Math.max(e.h, 1.2) + 0.3;
    for (let i = Math.floor((e.x - r) / C); i <= Math.floor((e.x + r) / C); i++) for (let j = Math.floor((e.z - r) / C); j <= Math.floor((e.z + r) / C); j++) { const key = i * 100003 + j, arr = cells.get(key); if (arr) arr.push(e); else cells.set(key, [e]); }
  });
  if (!cells.size) return 0;
  const pos = geo.attributes.position, P = new Float32Array(pos.count * 3), floor = new Set<number>();
  let n = 0;
  for (let v = 0; v < pos.count; v++) {
    if (pause && v % 1024 === 1023) await pause();
    P[v * 3] = pos.getX(v); P[v * 3 + 1] = pos.getY(v); P[v * 3 + 2] = pos.getZ(v);
    const x = P[v * 3] * scale.x + offset.x, y = P[v * 3 + 1] * scale.y + offset.y, z = P[v * 3 + 2] * scale.z + offset.z;
    let best = 0.3, dx = 0, dy = 0, dz = 0, asphalt = false;
    for (const e of cells.get(Math.floor(x / C) * 100003 + Math.floor(z / C)) ?? []) {
      const along = (x - e.x) * e.tx + (z - e.z) * e.tz, across = (z - e.z) * e.tx - (x - e.x) * e.tz, up = y - e.y;
      if (Math.abs(Math.abs(along) - PILLAR[0]) + Math.abs(Math.abs(across) - PILLAR[1]) < 0.25 && up < -0.8 && up > -e.o - 0.4) {      // pilar: la cabeza sigue al tablero
        const p = e.pillar, top = up > -1;
        best = 0; dx = p ? p.tx - x + (x - e.x) * p.size : 0; dz = p ? p.tz - z + (z - e.z) * p.size : 0; dy = top ? e.dy : p ? hf(p.tx, p.tz) - 0.3 - y : 0;
        break;
      }
      const c = e.edges.find((q) => q.side * across > 0), deck = Math.min(Math.abs(up - 0.04), Math.abs(up - 0.95), Math.abs(up + 0.9)), wall = c && e.o < 0 ? Math.min(Math.abs(up + e.o), Math.abs(up + e.o + 0.45)) : 9;      // asfalto, remate del pretil y cara de abajo; o lo alto del muro
      const err = Math.abs(along) + Math.max(0, Math.abs(Math.abs(across) - e.h) - 0.16) + Math.min(deck, wall);
      if (err < best) { best = err; asphalt = !!c && Math.abs(up - 0.04) < 0.2; dx = c ? c.x + c.mx * Math.abs(across) - x : 0; dz = c ? c.z + c.mz * Math.abs(across) - z : 0; dy = deck <= wall ? e.dy : 0; }
    }
    if (asphalt) floor.add(v);
    if (dx || dy || dz) { P[v * 3] += dx / scale.x; P[v * 3 + 1] += dy / scale.y; P[v * 3 + 2] += dz / scale.z; n++; }
  }
  if (floor.size && geo.index) {                                             // el asfalto que quedaba del revés en el pliegue de la curva no se dibujaba
    const ix = geo.index.array, nor = geo.attributes.normal;
    for (let t = 0; t < ix.length; t += 3) {
      const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3], up = (P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2]), flat = Math.max(P[a + 1], P[b + 1], P[c + 1]) - Math.min(P[a + 1], P[b + 1], P[c + 1]);
      if (up < 0 && flat * scale.y < 0.5 && [0, 1, 2].some((i) => floor.has(ix[t + i]))) { [ix[t + 1], ix[t + 2]] = [ix[t + 2], ix[t + 1]]; if (nor) for (let i = 0; i < 3; i++) nor.setXYZ(ix[t + i], 0, 1, 0); }
    }
  }
  if (n) { geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.computeBoundingBox(); geo.computeBoundingSphere(); }
  return n;
}
