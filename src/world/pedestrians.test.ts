import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { heightAt } from './geo';
import { buildPedGeometry, patchPedMaterial } from './pedlook';
import { Pedestrians } from './pedestrians';
import type { Traffic, Way } from './traffic';

interface Walker { x: number; z: number; way: Way; cw?: { a: number; w: number; trips: number } }
/** Una cuadrícula de calles de 8 m de ancho cada 60 m, sin coches. */
function city() {
  const ways: Way[] = [];
  for (let k = -3; k <= 3; k++) for (const along of [true, false]) {
    const pts = Array.from({ length: 41 }, (_, i): [number, number] => (along ? [(i - 20) * 10, k * 60] : [k * 60, (i - 20) * 10])), cum = pts.map((_, i) => i * 10);
    ways.push({ id: ways.length + 1, cls: 'residential', ow: 0, w: 8, pts, cum, len: 400, tiles: new Set<string>() } as Way);
  }
  return { graph: () => ({ ways, ends: new Map() }), carWithin: () => false } as unknown as Traffic;
}
const people = (p: Pedestrians) => (p as unknown as { peds: Walker[] }).peds;
const round = (r: number, x = 0, z = 0): [number, number][] => Array.from({ length: 49 }, (_, i) => [x + Math.sin((i / 48) * Math.PI * 2) * r, z + Math.cos((i / 48) * Math.PI * 2) * r]);
function make() {
  const p = new Pedestrians(new THREE.Scene(), city(), () => true);
  p.addCrosswalks('t', Array.from({ length: 12 }, (_, i) => [(i % 4) * 60 - 90, Math.floor(i / 4) * 60 - 60, 1, 0, 8])); p.addRounds('t', [{ pts: round(16, 20, -30), half: 1.2, n: 14 }]);
  return p;
}
/** Avanza `s` segundos a 30 por segundo con el coche en `at` (rumbo 0: hacia −z) y cuenta quién aparece o se va delante de él y a menos de 55 m. */
function run(p: Pedestrians, s: number, at: (t: number) => [number, number], density = 1): number {
  let seen = 0;
  for (let i = 0; i < s * 30; i++) {
    const [x, z] = at(i / 30), [x1, z1] = at((i + 1) / 30), was = new Map(people(p).map((q) => [q, [q.x, q.z]])); p.update(1 / 30, x, z, 0, Math.hypot(x1 - x, z1 - z) * 30, density);
    const now = new Set(people(p)), front = (a: number, b: number) => Math.hypot(a - x, b - z) < 55 && b < z;
    for (const [q, [a, b]] of was) if (!now.has(q) && front(a, b)) seen++;
    for (const q of now) if (!was.has(q) && front(q.x, q.z)) seen++;
  }
  return seen;
}

describe('peatones', () => {
  test('la calle se llena al llegar y después nadie aparece ni desaparece a la vista', () => {
    const p = make(); run(p, 4, () => [0, 0]); const n = people(p).length; expect(n).toBeGreaterThan(70); expect(people(p).some((q) => q.way.cls === 'paseo')).toBe(true); expect(people(p).some((q) => q.cw)).toBe(true);
    expect(run(p, 40, () => [0, 0])).toBe(0); expect(people(p).length).toBeGreaterThan(n * 0.7);
  });
  test('conduciendo tampoco, y siempre queda gente por delante', () => {
    const p = make(); run(p, 4, () => [0, 150]); expect(run(p, 20, (t) => [0, 150 - 14 * t])).toBe(0); expect(people(p).filter((q) => q.z < -130 && q.z > -260).length).toBeGreaterThan(8);
  });
  test('al anochecer sobra gente, y se marcha donde no se ve', () => {
    const p = make(); run(p, 4, () => [0, 0]); const n = people(p).length; expect(run(p, 25, () => [0, 0], 0.4)).toBe(0); expect(people(p).length).toBeLessThan(n - 10);
  });
  test('pisan la acera, no se hunden en ella, y al cruzar bajan a la calzada', () => {
    const p = make(), m = new THREE.Matrix4(), mesh = (p as unknown as { mesh: THREE.InstancedMesh }).mesh; let low = 1, high = 0;
    for (let s = 0; s < 25; s++) {
      run(p, 1, () => [0, 0]);
      people(p).slice(0, mesh.count).forEach((q, i) => {
        mesh.getMatrixAt(i, m); const y = m.elements[13] - heightAt(m.elements[12], m.elements[14]);
        if (q.way.cls === 'paseo') expect(y).toBeLessThan(0.05); else if (!q.cw) expect(y).toBeCloseTo(0.12, 5); else { low = Math.min(low, y); high = Math.max(high, y); if (q.cw.a > 0.3 && q.cw.a < 0.7) expect(y).toBeCloseTo(0.03, 5); }
      });
    }
    expect(low).toBeCloseTo(0.03, 5); expect(high).toBeCloseTo(0.12, 5);
  });
  test('al andar siempre hay un pie en el suelo: ni flotan ni se clavan', () => {
    const mat = new THREE.MeshStandardMaterial(), sh = { uniforms: {}, fragmentShader: '', vertexShader: '#include <begin_vertex>' }; patchPedMaterial(mat, { value: 0 }); mat.onBeforeCompile(sh as never, null as never);
    const [, stride, bob] = /float stride = (.*?), bob = (.*?);/.exec(sh.vertexShader)!, drop = new Function('ph', 'amp', `const { sin, cos, abs } = Math, stride = ${stride}; return ${bob};`) as (ph: number, amp: number) => number;      // la cuenta de verdad, sacada del sombreador
    const g = buildPedGeometry(), P = g.attributes.position, A = g.attributes.aMeta, B = g.attributes.aMeta2, rot = (p: number[], piv: number, a: number) => { const c = Math.cos(a), s = Math.sin(a), y = p[1] - piv, z = p[2] * c + y * s; p[1] = piv + y * c - p[2] * s; p[2] = z; };
    for (const amp of [1, 0.75, 0.5, 0.2]) for (let k = 0; k <= 12; k++) {
      const ph = (k / 12) * Math.PI; let low = 9;
      for (let i = 0; i < P.count; i++) { const kind = A.getZ(i); if (kind < 1.5 || kind > 3.5 || A.getY(i) > 0.5) continue; const p = [P.getX(i), P.getY(i), P.getZ(i)], sw = Math.sin(ph) * 0.62 * B.getX(i) * amp; if (kind > 2.5) rot(p, 0.5, Math.max(0, -sw) * 1.25); rot(p, B.getY(i), sw); low = Math.min(low, p[1]); }
      expect(Math.abs(low + drop(ph, amp))).toBeLessThan(0.012);
    }
  });
  test('en un paseo se dan vueltas: nadie se sale de él', () => {
    const p = make(); run(p, 30, () => [0, 0]); const all = people(p).filter((q) => q.way.cls === 'paseo'); expect(all.length).toBeGreaterThan(9);
    for (const q of all) expect(Math.abs(Math.hypot(q.x - 20, q.z + 30) - 16)).toBeLessThan(2.1);
    p.removeRounds('t'); run(p, 6, () => [400, 400]); expect(people(p).some((q) => q.way.cls === 'paseo')).toBe(false);
  });
});
