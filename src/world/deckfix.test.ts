import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { drivable, endSkirts } from './deckcut';
import { deckKey, FIXED, fixDecks } from './deckfix';
import { levelDecks, shiftDecks } from './decklevel';
import type { DeckLine } from './decks';
import { heightAt, setDem } from './geo';

setDem(JSON.parse(readFileSync('public/world/dem.json', 'utf8')));
const raw = JSON.parse(readFileSync('public/world/decks.json', 'utf8')) as DeckLine[], decks = fixDecks(levelDecks(raw, heightAt), heightAt), cars = decks.filter(drivable);
const top = (d: DeckLine, k: number) => heightAt(d.p[k][0], d.p[k][1]) + d.p[k][2];
/** Los dos bordes en cada punto del eje: en su perpendicular, o donde diga `edges`. */
const border = (d: DeckLine, side: number) => d.p.map(([x, z], k) => {
  const a = d.p[Math.max(0, k - 1)], b = d.p[Math.min(d.p.length - 1, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, h = d.w / 2, c = d.edges?.find((e) => e.k === k && e.side === side);
  return c ? [c.x + c.mx * h, c.z + c.mz * h] : [x - ((b[1] - a[1]) / l) * side * h, z + ((b[0] - a[0]) / l) * side * h];
});

describe('puentes y túneles corregidos a mano', () => {
  test('siguen estando en los datos, una sola vez cada uno', () => {
    for (const k of FIXED) expect([k, raw.filter((d) => deckKey(d) === k).length]).toEqual([k, 1]);
  });
  test('en ninguno de la ciudad se dobla el borde de dentro de una curva', () => {
    const bad: string[] = [];
    for (const d of cars) for (const side of [-1, 1]) {
      const e = border(d, side);
      for (let k = 0; k < e.length - 1; k++) {
        const dx = d.p[k + 1][0] - d.p[k][0], dz = d.p[k + 1][1] - d.p[k][1], L = Math.hypot(dx, dz) || 1, f = ((e[k + 1][0] - e[k][0]) * dx + (e[k + 1][1] - e[k][1]) * dz) / L;
        if (f < -0.05) bad.push(`${deckKey(d)} lado ${side} tramo ${k}: ${f.toFixed(2)} m`);
      }
    }
    expect(bad).toEqual([]);
  });
  test('donde se cruzan dos, o se juntan a la misma altura o uno pasa por encima del otro con sitio para un coche', () => {
    const bad: string[] = [];
    cars.forEach((a, n) => cars.slice(n + 1).forEach((b) => {
      for (let i = 0; i < a.p.length - 1; i++) for (let j = 0; j < b.p.length - 1; j++) {
        const [p, q, r, s] = [a.p[i], a.p[i + 1], b.p[j], b.p[j + 1]], ux = q[0] - p[0], uz = q[1] - p[1], vx = s[0] - r[0], vz = s[1] - r[1], det = ux * vz - uz * vx;
        if (Math.abs(det) < 1e-6) continue;
        const u = ((r[0] - p[0]) * vz - (r[1] - p[1]) * vx) / det, v = ((r[0] - p[0]) * uz - (r[1] - p[1]) * ux) / det;
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const gap = Math.abs(top(a, i) + (top(a, i + 1) - top(a, i)) * u - top(b, j) - (top(b, j + 1) - top(b, j)) * v);
        if (gap > 0.1 && gap < 3.4) bad.push(`${deckKey(a)} y ${deckKey(b)}: ${gap.toFixed(2)} m`);
      }
    }));
    expect(bad).toEqual([]);
  });
  test('en lo corregido, las rampas no pasan del 12 %, y acaban a ras de calle', () => {
    for (const k of FIXED) {
      const d = decks.find((q) => deckKey(q) === k)!, same = (i: number) => Math.abs(d.p[i][2] - d.o0![i]) < 0.01;
      for (let i = 0; i < d.p.length - 1; i++) if (!same(i) || !same(i + 1)) expect(Math.abs(top(d, i + 1) - top(d, i)) / Math.hypot(d.p[i + 1][0] - d.p[i][0], d.p[i + 1][1] - d.p[i][1])).toBeLessThan(0.12);
    }
    const [under, exit, down] = FIXED.map((k) => decks.find((q) => deckKey(q) === k)!);
    for (const o of [under.p[0][2], under.p.at(-1)![2], down.p.at(-1)![2]]) expect(Math.abs(o)).toBeLessThan(0.01);
    expect(top(exit, exit.p.length - 1)).toBeCloseTo(top(down, 0), 2);                 // y la de salida enlaza con la que baja
  });
});

describe('la malla de la tesela se mueve con ellos', () => {
  const flat = () => 0, unit = { x: 1, y: 1, z: 1 }, zero = { x: 0, y: 0, z: 0 };
  const mesh = (P: number[], index?: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); if (index) g.setIndex(index); return g; };
  const at = (g: THREE.BufferGeometry, v: number) => [0, 1, 2].map((c) => +g.attributes.position.getComponent(v, c).toFixed(3));

  test('la cabeza de un pilar sube con el tablero y el pie se queda en el suelo', async () => {
    const d: DeckLine = { w: 8, p: [[0, 0, 4], [10, 0, 4], [20, 0, 4]], o0: [3, 3, 3] }, g = mesh([10.85, 2.1, 0.75, 10.85, -0.3, 0.75]);
    expect(await shiftDecks(g, unit, zero, [d], flat)).toBe(1);
    expect([at(g, 0), at(g, 1)]).toEqual([[10.85, 3.1, 0.75], [10.85, -0.3, 0.75]]);
  });
  test('un pilar que estorba cambia de sitio entero', async () => {
    const d: DeckLine = { w: 8, p: [[0, 0, 6], [10, 0, 6], [20, 0, 6]], o0: [3, 3, 3], pillar: { x: 10, z: 0, tx: 12, tz: 5, size: 0.5 } }, g = mesh([10.85, 2.1, 0.75, 10.85, -0.3, 0.75]);
    await shiftDecks(g, unit, zero, [d], flat);
    expect([at(g, 0), at(g, 1)]).toEqual([[12.425, 5.1, 5.375], [12.425, -0.3, 5.375]]);
  });
  test('el borde corregido va a su esquina en todas sus alturas y el asfalto no queda del revés', async () => {
    const d: DeckLine = { w: 6, p: [[0, 0, -2], [3, 0, -2], [6, 0, -2]], o0: [-3, -3, -3], edges: [{ k: 1, side: 1, x: 3, z: 0, mx: 1, mz: 1 }] };
    const g = mesh([3, -2.96, 3, 3, 0, 3, 3, -2.96, -3, 0, -2.96, 3], [0, 3, 2]);
    await shiftDecks(g, unit, zero, [d], flat);
    expect([at(g, 0), at(g, 1), at(g, 2)]).toEqual([[6, -1.96, 3], [6, 0, 3], [3, -1.96, -3]]);
    const [a, b, c] = [0, 1, 2].map((i) => at(g, g.index!.getX(i)));
    expect((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])).toBeGreaterThan(0);
  });
  test('la tapa de una trinchera va por detrás del muro también en las curvas', () => {
    const like = mesh([0, 0, 0]); like.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0]), 3));
    const d: DeckLine = { w: 6, p: [[0, 0, -3], [6, 0, -3], [10, 4, -3], [10, 10, -3]] }, g = endSkirts([d], like, flat, 0, 0)!, e = [border(d, -1), border(d, 1)];
    for (let v = 0; v < g.attributes.position.count; v++) {
      const [x, , z] = at(g, v), off = Math.min(...e.flatMap((b) => b.map((q) => Math.hypot(q[0] - x, q[1] - z)))), axis = Math.min(...d.p.map((q) => Math.hypot(q[0] - x, q[1] - z)));
      expect(off).toBeCloseTo(0.12, 2); expect(axis).toBeGreaterThan(3.05);
    }
  });
});
