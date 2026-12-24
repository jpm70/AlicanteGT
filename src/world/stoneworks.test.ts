import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { CONCRETE, stoneFaces } from './stone';

/** Muro que mira a +z, de x = 0 a 30 en tres tramos: en cada punto, su pie y su alto. */
function ramp(foot: (x: number) => number, high: (x: number) => number, alpha = 255) {
  const v: number[] = [], idx: number[] = [];
  for (let k = 0; k < 4; k++) v.push(k * 10, foot(k * 10), 0, k * 10, foot(k * 10) + high(k * 10), 0);
  for (let k = 0; k < 3; k++) idx.push(k * 2, k * 2 + 2, k * 2 + 3, k * 2, k * 2 + 3, k * 2 + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(32).map((_, i) => (i % 4 < 3 ? 180 : alpha)), 4, true)); g.setIndex(idx);
  return g;
}
async function works(g: THREE.BufferGeometry) {
  const s = (await stoneFaces(g, new THREE.Vector3(1, 1, 1), new THREE.Vector3(), null))!, p = s.attributes.position, a = s.attributes.aSt, k = s.attributes.aSk;
  expect(s.index!.count).toBe(18); expect(g.index!.count).toBe(0);
  return Array.from({ length: p.count }, (_, i) => ({ x: p.getX(i), y: p.getY(i), v: a.getY(i), ground: a.getZ(i), top: a.getW(i), kind: k.getX(i) }));
}

describe('hormigón de puentes y túneles', () => {
  test('en un pretil, el suelo es su pie y las juntas suben con la cuesta', async () => {
    for (const q of await works(ramp((x) => x * 0.1, () => 0.9))) {
      const up = q.y - q.x * 0.1;
      expect(q.kind).toBe(CONCRETE); expect(q.ground).toBeCloseTo(up, 4); expect(q.top).toBeCloseTo(0.9 - up, 4);
      expect(q.v).toBeGreaterThan(0); expect(q.v).toBeLessThan(1.2);                 // cabe en un encofrado: sin junta a lo largo
      expect(q.v - up).toBeCloseTo(0.29, 4);
    }
  });
  test('en el muro de una trinchera, las juntas van a nivel y el suelo es la calzada', async () => {
    for (const q of await works(ramp((x) => -1 - x * 0.1, (x) => 1 + x * 0.1))) { expect(q.v).toBeCloseTo(q.y, 4); expect(q.ground).toBeCloseTo(q.y + 1 + q.x * 0.1, 4); expect(q.top).toBeCloseTo(-q.y, 4); }
  });
  test('la cara que cuelga sobre otro muro no tiene suelo', async () => {
    for (const q of await works(ramp(() => 0, () => 1.5, 0))) expect(q.ground).toBe(99);
  });
});
