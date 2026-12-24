import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { BIG, outline, puffs, unitOf, wood, type BigTree, type Unit } from './bigtrees';
import { createCrown, KINDS, Mesher, mulberry } from './trees';

const DIR = `${import.meta.dir}/../../public/world/tiles/`;
/** Los monumentales que hay de verdad en el mapa: especie del catálogo y medidas. */
const real = readdirSync(DIR).filter((f) => /^-?\d+_-?\d+\.json$/.test(f)).flatMap((f) => ((JSON.parse(readFileSync(DIR + f, 'utf8')).trees ?? []) as number[][]).filter((t) => t.length === 7))
  .map(([x, z, , crown, h, trunk, code]) => ({ code, t: { x, y: 0, z, crown, h, trunk } as BigTree }));
const units = new Map<string, Unit>();
const unit = (code: number) => { const sp = BIG[code].sp; if (!units.has(sp)) units.set(sp, unitOf(createCrown(KINDS[sp]))); return units.get(sp)!; };
const seedOf = (t: BigTree) => Math.abs(Math.round(t.x * 31 + t.z * 17));
const flat = () => 0;
/** Diámetro del tronco (lo primero que se dibuja, en anillos de abajo arriba) a 1,3 m del suelo, que es donde lo mide el catálogo. */
function girth(m: Mesher): number {
  let S = 1; while (Math.abs(m.pos[S * 3 + 1] - m.pos[1]) < 1e-6) S++;
  const ring = (j: number) => { const v = new THREE.Vector3(), c = new THREE.Vector3(), at = (i: number) => v.fromArray(m.pos, (j * S + i) * 3); for (let i = 0; i < S; i++) c.addScaledVector(at(i), 1 / S); let r = 0; for (let i = 0; i < S; i++) r += at(i).distanceTo(c) / S; return [c.y, 2 * r]; };
  let lo = ring(0); for (let j = 1; j < 12; j++) { const hi = ring(j); if (hi[0] >= 1.3) return lo[1] + (hi[1] - lo[1]) * ((1.3 - lo[0]) / (hi[0] - lo[0])); lo = hi; }
  return lo[1];
}

describe('árboles monumentales', () => {
  test('están todos los del catálogo, y cada uno tiene su especie', () => {
    expect(real.length).toBe(54);
    for (const { code } of real) expect(BIG[code]).toBeDefined();
  });

  test('copa y altura son las del catálogo (con un 12 % de margen) y las hojas van a tamaño natural', () => {
    for (const { code, t } of real) {
      const u = unit(code), { list } = puffs(BIG[code], u, t, mulberry(seedOf(t)));
      const w = 2 * Math.max(...list.map((p) => Math.hypot(p.c[0], p.c[2]) + (u.w / 2) * p.s[0])), h = Math.max(...list.map((p) => p.c[1] + (u.mid + u.h / 2) * p.s[1]));
      expect(Math.abs(w / t.crown - 1)).toBeLessThan(0.12); expect(Math.abs(h / t.h - 1)).toBeLessThan(0.12);
      for (const p of list) expect(Math.max(...p.s)).toBeLessThan(3.2);                                              // el doble o el triple de una de calle, nunca diez veces
    }
  });

  test('madera: sin números rotos, tronco con el grosor del catálogo (un 20 % de margen, por los contrafuertes) y pocos triángulos de lejos', () => {
    for (const { code, t } of real) {
      const k = BIG[code], { list, ring } = puffs(k, unit(code), t, mulberry(seedOf(t))), o = { ...t, x: 0, z: 0 }, n = [false, true].map((far) => { const m = new Mesher(); wood(m, k, o, list, ring, seedOf(t), far, flat); return m; });
      for (const m of n) expect([...m.pos, ...m.nor, ...m.uv, ...m.col].every(Number.isFinite)).toBe(true);
      expect(n[0].idx.length / 3).toBeLessThan(5200); expect(n[1].idx.length).toBeLessThan(n[0].idx.length * 0.45);
      expect(Math.abs(girth(n[0]) / t.trunk - 1)).toBeLessThan(0.2);
    }
  });

  test('en cuesta, el pie del tronco no queda en el aire y las raíces siguen el terreno', () => {
    const slope = (x: number, z: number) => 0.22 * x - 0.1 * z, t: BigTree = { x: 0, y: 0, z: 0, crown: 35, h: 20, trunk: 3 }, { list, ring } = puffs(BIG[0], unit(0), t, mulberry(3)), m = new Mesher();
    wood(m, BIG[0], t, list, ring, 3, false, slope);
    let low = 0, tips = 0; const y0 = m.pos[1];
    for (let i = 0; i < m.pos.length; i += 3) {
      const [x, y, z] = m.pos.slice(i, i + 3), d = Math.hypot(x, z);
      if (Math.abs(y - y0) < 1e-6) { low++; expect(y).toBeLessThan(slope(x, z) + 0.1); }                            // anillo de abajo del tronco
      else if (d > 4.6 && d < 7 && y < 2.2) { tips++; expect(Math.abs(y - slope(x, z))).toBeLessThan(0.5); }         // puntas de las raíces
    }
    expect(low).toBeGreaterThan(20); expect(tips).toBeGreaterThan(20);
  });

  test('cada copa tiene su rama, y la silueta se cierra arriba', () => {
    for (const code of [0, 1, 2, 4]) {
      const t: BigTree = { x: 0, y: 0, z: 0, crown: 30, h: 19, trunk: 2 }, k = BIG[code], { list, ring } = puffs(k, unit(code), t, mulberry(8)), m = new Mesher(), p = new THREE.Vector3();
      wood(m, k, t, list, ring, 8, false, flat);
      for (const q of list) { let best = 99; for (let i = 0; i < m.pos.length; i += 3) best = Math.min(best, p.set(m.pos[i], m.pos[i + 1], m.pos[i + 2]).distanceTo(new THREE.Vector3(q.c[0], q.c[1] + (KINDS[k.sp].trunk.h - KINDS[k.sp].crownY - 0.2) * q.s[1], q.c[2]))); expect(best).toBeLessThan(0.6); }
      expect(outline(k, 1)).toBeCloseTo(0, 5); expect(outline(k, k.wide)).toBe(1); expect(outline(k, 0)).toBeGreaterThan(0.7);
    }
  });
});
