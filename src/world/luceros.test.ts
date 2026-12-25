import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { heightAt, setDem, setMound, terrainAt, TILE } from './geo';
import { BASIN, BENCHES, clearPlaza, contour, DATES, INNER, KERB, MAST, MAST_HEADS, OUTER, plazaFlowers, plazaLawn, plazaLevels, plazaMasts, plazaPlants, plazaProps, plazaRound, plazaSand, plazaStone, plazaWater, POOL, rim, toPlaza, toWorld, WALK, type PlazaTile } from './luceros';
import { MONUMENTS } from './monuments';
import { floodOf, stoneFaces } from './stone';

const ROOT = `${import.meta.dir}/../../public/world/`, M = MONUMENTS.find((m) => m.plaza)!, TAU = Math.PI * 2;
setDem(JSON.parse(readFileSync(`${ROOT}dem.json`, 'utf8')));
const L = plazaLevels(), G = 9.81;
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const finite = (g: THREE.BufferGeometry) => { for (const n of Object.keys(g.attributes)) for (const v of g.attributes[n].array) if (!Number.isFinite(v)) throw new Error(`${n} sin valor`); };
const corners = (g: THREE.BufferGeometry, t: number) => [0, 1, 2].map((e) => new THREE.Vector3().fromBufferAttribute(g.attributes.position as THREE.BufferAttribute, g.index ? g.index.getX(t * 3 + e) : t * 3 + e));
/** La zona tal como llega. */
const tile = () => JSON.parse(readFileSync(`${ROOT}tiles/${Math.floor(M.x / TILE)}_${Math.floor(M.z / TILE)}.json`, 'utf8')) as Required<PlazaTile> & { walk: string; drive: NonNullable<PlazaTile['drive']> & { bits: string } };

describe('la plaza de los Luceros', () => {
  test('sus ejes van y vuelven, y +z mira a Federico Soto', () => {
    for (const [x, z] of [[0, 0], [12.3, -4], [-30, 7]]) { const [u, v] = toPlaza(...toWorld(x, z)); expect(u).toBeCloseTo(x, 9); expect(v).toBeCloseTo(z, 9); }
    const [u, v] = toPlaza(...M.to); expect(u).toBeCloseTo(0, 6); expect(v).toBeGreaterThan(30);
  });
  test('el paseo es un anillo con cuatro lóbulos en las diagonales', () => {
    for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU, r = rim(a); expect(Math.abs(contour(Math.sin(a) * r, Math.cos(a) * r))).toBeLessThan(1e-3); expect(r).toBeGreaterThan(WALK - 0.31); expect(r).toBeLessThan(24.3); expect(rim(a + Math.PI / 2)).toBeCloseTo(r, 6); }
    expect(rim(0)).toBeCloseTo(WALK, 1); expect(rim(Math.PI / 4)).toBeGreaterThan(23.5);
  });
  test('la plaza está en alto y en su borde coincide con la calle: los coches no saltan', () => {
    setMound(L.mound); let top = 0;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * TAU, at = (r: number) => toWorld(Math.sin(a) * r, Math.cos(a) * r);
      expect(heightAt(...at(KERB - 1e-3))).toBeCloseTo(terrainAt(...at(KERB)), 2); expect(heightAt(...at(KERB + 0.5))).toBe(terrainAt(...at(KERB + 0.5)));
      top += (heightAt(...at(16)) - terrainAt(...at(16))) / 48;
      for (let r = INNER + 0.5; r < KERB; r += 0.25) expect(Math.abs(heightAt(...at(r)) - heightAt(...at(r - 0.25)))).toBeLessThan(0.3);      // sin escalones de golpe
    }
    expect(top).toBeGreaterThan(0.7); expect(top).toBeLessThan(1.5); expect(L.water).toBeGreaterThan(L.walk(0, 16) + 0.8);
    setMound({ ...L.mound, at: terrainAt });
  });
  test('piedra, césped, albero y piezas: enteras, dentro de la plaza y sin pasarse de caras', () => {
    for (const [g, most, reach] of [[plazaStone(L), 24000, KERB + 0.02], [plazaLawn(L), 4000, OUTER + 0.08], [plazaSand(L), 2600, 24.4], [plazaProps(L), 14000, OUTER + 0.5], [plazaMasts(L), 1400, 30], [plazaFlowers(L), 40000, OUTER]] as const) {
      finite(g); expect(tris(g)).toBeGreaterThan(300); expect(tris(g)).toBeLessThan(most);
      const p = g.attributes.position; let far = 0; for (let i = 0; i < p.count; i++) { far = Math.max(far, Math.hypot(p.getX(i), p.getZ(i))); const d = p.getY(i) - L.ground(p.getX(i), p.getZ(i)); if (d < -1.2 || d > MAST + 1.5) throw new Error(`algo a ${d.toFixed(2)} m del suelo`); }
      expect(far).toBeLessThanOrEqual(reach);
    }
  });
  test('césped y albero miran hacia arriba y no se pisan', () => {
    for (const g of [plazaLawn(L), plazaSand(L)]) for (let t = 0; t < tris(g); t++) { const [a, b, c] = corners(g, t); if (b.sub(a).cross(c.sub(a)).normalize().y < 0.55) throw new Error(`cara ${t} de lado o boca abajo`); }
    const s = plazaSand(L).attributes.position; for (let i = 0; i < s.count; i++) expect(contour(s.getX(i), s.getZ(i))).toBeLessThan(0.16);
    const l = plazaLawn(L).attributes.position; for (let i = 0; i < l.count; i++) { const x = l.getX(i), z = l.getZ(i), r = Math.hypot(x, z); if (r > INNER) expect(contour(x, z)).toBeGreaterThan(-0.02); }
  });
  test('toda la piedra lleva un color que stone.ts conoce: si no, saldrían huecos', async () => {
    const g = plazaStone(L), all = tris(g), s = (await stoneFaces(g, new THREE.Vector3(1, 1, 1), new THREE.Vector3(), L.ground))!;
    expect(s).not.toBeNull(); expect(tris(s) + tris(g)).toBe(all); expect(tris(g)).toBe(0);
    for (const c of [0xe9dcc1, 0xe7d9bd, 0xeee3cb, 0xa89777, 0xa1b6b5, 0xe0d7c6, 0xb2b3ae]) expect(floodOf(c)).toBe(0);                 // de noche se ilumina la fuente, no los bordillos
    for (const c of [0xd8c6a1, 0xc9b58e]) expect(floodOf(c)).toBeCloseTo(0.35, 6);
  });
  test('lo plantado cae en el césped o en su parterre, no en las escaleras, el paseo ni el agua', () => {
    const p = plazaPlants(L), inside = (list: number[][], ok: (x: number, z: number, r: number) => boolean, what: string) => { for (const q of list) { for (const v of q) if (!Number.isFinite(v)) throw new Error(`${what} sin valor`); const [x, z] = toPlaza(q[0], q[1]); if (!ok(x, z, Math.hypot(x, z))) throw new Error(`${what} fuera de su sitio: ${x.toFixed(1)}, ${z.toFixed(1)}`); } };
    const stairs = (x: number, z: number, m: number) => Math.abs(x) < 3.5 + m && Math.abs(z) > WALK;
    expect(p.dates.length).toBe(DATES.length); expect(p.dates.length).toBe(25); expect(p.cycads.length).toBe(8); expect(p.trees.length).toBeGreaterThan(25);
    inside(p.dates, (x, z, r) => contour(x, z) > 0.3 && r < OUTER - 0.4 && !stairs(x, z, 0.5), 'palmera'); inside(p.cycads, (_x, _z, r) => r > BASIN + 0.8 && r < INNER - 0.8, 'cica');
    inside(p.trees, (x, z, r) => r > WALK - 1 && r < OUTER - 2 && !stairs(x, z, 0.2), 'árbol'); inside(p.bushes, (x, z, r) => ((r > BASIN + 0.05 && r < INNER - 0.3) || (r > 18.7 && r < OUTER - 0.8)) && !stairs(x, z, 0.2), 'mata');
    for (const d of p.dates) { expect(d[3]).toBeGreaterThan(4.3); expect(d[3]).toBeLessThan(5.8); }
    const hedge = p.bushes.filter((b) => b[6] === 1); expect(hedge.length).toBeGreaterThan(150); for (const b of hedge) { expect(b[7]!).toBeGreaterThan(0.35); expect(b[7]!).toBeLessThan(1.25); }      // piezas enteras, estiradas en las curvas para que no queden huecos
    expect(plazaPlants(L)).toEqual(p);                                                                                                       // siempre igual
  });
  test('los chorros caen en el agua o en la pila de debajo, y ninguno sale del vaso', () => {
    const w = plazaWater(); expect(w.jets.length).toBeGreaterThan(300); expect(w.jets.length).toBeLessThan(450);
    for (const j of w.jets) {
      expect(j.time).toBeGreaterThan(0.1); expect(j.time).toBeLessThan(1.7); expect(j.strands).toBeLessThan(16); expect(j.whole).toBeLessThan(0.9);
      for (let k = 0; k <= 12; k++) { const t = (k / 12) * j.time, y = j.from[1] + j.vel[1] * t - (G / 2) * t * t; if (y < -1e-6 || Math.hypot(j.from[0] + j.vel[0] * t, j.from[2] + j.vel[2] * t) + j.w1 > POOL) throw new Error('agua fuera'); }
    }
    for (const j of w.jets.slice(0, 8 * 16)) { const up = j.vel[1]; expect((up * up) / (2 * G)).toBeLessThan(3.2); }                          // las columnas y los arcos no pasan de los caballos
    for (const m of w.mist) expect(Math.hypot(m[0], m[2]) + m[3]).toBeLessThan(POOL);
  });
  test('se dan vueltas por el centro del paseo, sin pisar el césped', () => {
    const { pts, half, n } = plazaRound(); expect(n).toBeGreaterThan(5); expect(pts[0][0]).toBeCloseTo(pts[pts.length - 1][0], 6); expect(pts[0][1]).toBeCloseTo(pts[pts.length - 1][1], 6);
    for (const [x, z] of pts) { const [u, v] = toPlaza(x, z), r = Math.hypot(u, v); expect(r - half).toBeGreaterThan(INNER + 0.4); expect(contour(u * (r + half) / r, v * (r + half) / r)).toBeLessThan(-0.4); }
  });
  test('quita lo que traía la zona y pone lo suyo, sin tocar nada de fuera', () => {
    const old = tile(), now = tile(); clearPlaza(now);
    const near = (x: number, z: number) => Math.hypot(x - M.x, z - M.z) <= M.plaza!;
    expect(old.trees.some((t) => near(t[0], t[1]))).toBe(true); expect(now.trees.some((t) => near(t[0], t[1]))).toBe(false); expect(now.trees).toEqual(old.trees.filter((t) => !near(t[0], t[1])));
    const lamps = now.lamps.filter((l) => near(l[0], l[1])); expect(lamps.filter((l) => l[2] === 2).length).toBe(7); expect(lamps.filter((l) => l[2] === 1).length).toBe(old.lamps.filter((l) => l[2] === 1 && near(l[0], l[1])).length); expect(lamps.filter((l) => l[2] === 0).length).toBe(0);
    for (const l of lamps) { const [x, z] = toPlaza(l[0], l[1]); expect(Math.abs(x) < 3.5 && Math.abs(z) > WALK).toBe(false); }                 // ni farolas ni semáforos en medio de una escalera
    expect(now.lamps.filter((l) => !near(l[0], l[1]))).toEqual(old.lamps.filter((l) => !near(l[0], l[1])));
    const sits = now.seats.slice(old.seats.length); expect(sits.length).toBeGreaterThan(5); for (const s of sits) expect(Math.min(...BENCHES.map((b) => { const [x, z] = toPlaza(s[0], s[1]); return Math.hypot(x - b[0], z - b[1]); }))).toBeLessThan(0.7);
    const at = (mask: string, x: number, z: number) => { const d = now.drive, b = atob(mask), k = Math.floor((z - d.z0) / d.cell) * d.nx + Math.floor((x - d.x0) / d.cell); return (b.charCodeAt(k >> 3) >> (7 - (k & 7))) & 1; };
    let walked = 0; const cell = now.drive.cell;
    for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU, P = (r: number) => toWorld(Math.sin(a) * r, Math.cos(a) * r); walked += at(now.walk, ...P(16.4)); for (const r of [5, 12, 25, 27.5]) { expect(at(now.walk, ...P(r))).toBe(0); expect(at(now.drive.bits, ...P(r))).toBe(0); } for (const r of [KERB + cell, 34, 40]) for (const k of ['walk', 'bits'] as const) expect(at(k === 'walk' ? now.walk : now.drive.bits, ...P(r))).toBe(at(k === 'walk' ? old.walk : old.drive.bits, ...P(r))); }
    expect(walked).toBeGreaterThan(30);                                                                                                         // el paseo, casi entero
    expect(now.obstacles.length).toBeGreaterThan(old.obstacles.filter((o) => { const x = o.p.reduce((s, q) => s + q[0], 0) / o.p.length, z = o.p.reduce((s, q) => s + q[1], 0) / o.p.length; return !near(x, z); }).length + DATES.length);
  });
  test('cada farola alta tiene sus tres focos en la cruceta', () => {
    expect(MAST_HEADS.length).toBe(3); const p = plazaMasts(L).attributes.position; let hi = -Infinity; for (let i = 0; i < p.count; i++) hi = Math.max(hi, p.getY(i) - L.ground(p.getX(i), p.getZ(i))); expect(hi).toBeGreaterThan(MAST); expect(hi).toBeLessThan(MAST + 1.2);
  });
});
