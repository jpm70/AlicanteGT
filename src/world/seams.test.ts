import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { kerbSegments } from './pavement';
import { addSeams } from './seams';

const unit = { x: 1, y: 1, z: 1 }, zero = { x: 0, y: 0, z: 0 };
/** Suelo de 100×100 m con el borde a `short` metros de su sitio y a cota `y`. */
const tile = (y: number, short = 0) => {
  const g = new THREE.BufferGeometry(), a = short, b = 100 - short;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([a, y, a, a, y, b, b, y, b, b, y, a]), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 3, true));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};
const hits = (g: THREE.BufferGeometry, dx: number, o: THREE.Vector3, d: THREE.Vector3) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial()); m.position.x = dx; m.updateMatrixWorld(); return new THREE.Raycaster(o, d.clone().normalize()).intersectObject(m).length > 0; };

describe('uniones entre teselas', () => {
  test('por la rendija entre dos teselas a distinta altura y cortas no se ve nada, desde arriba ni a ras', async () => {
    const west = tile(0.1, 0.03), east = tile(0, 0.03);
    const seen = (o: THREE.Vector3, d: THREE.Vector3) => hits(west, 0, o, d) || hits(east, 100, o, d);
    const down = new THREE.Vector3(0, -1, 0), low = new THREE.Vector3(-1, -0.02, 0), from = new THREE.Vector3(103, 0.11, 50);
    expect(seen(new THREE.Vector3(100, 5, 50), down)).toBe(false); expect(seen(from, low)).toBe(false);      // así estaba
    expect(await addSeams(west, unit, zero, 0, 0, 100)).toBe(4); expect(await addSeams(east, unit, zero, 0, 0, 100)).toBe(4);
    expect(seen(new THREE.Vector3(100, 5, 50), down)).toBe(true); expect(seen(from, low)).toBe(true);
  });
  test('no toca lo que ya había, copia el color y solo cuelga del borde', async () => {
    const g = tile(2), P = [...g.attributes.position.array], C = [...g.attributes.color.array], I = [...g.index!.array];
    await addSeams(g, unit, zero, 0, 0, 100);
    expect([...g.attributes.position.array].slice(0, 12)).toEqual(P); expect([...g.attributes.color.array].slice(0, 12)).toEqual(C); expect([...g.index!.array].slice(0, 6)).toEqual(I);
    expect(g.attributes.color.normalized).toBe(true); expect(g.attributes.color.count).toBe(g.attributes.position.count);
    for (let v = 4; v < g.attributes.position.count; v++) expect(g.attributes.position.getY(v)).toBeCloseTo(1.7, 5);
    const inner = tile(0, 5); expect(await addSeams(inner, unit, zero, 0, 0, 100)).toBe(0); expect(inner.attributes.position.count).toBe(4);
  });
  test('el corte de la tesela no lleva bordillo', async () => {
    const quad = (x0: number, z0: number, x1: number, z1: number) => [x0, 0, z0, x1, 0, z1, x1, 0.15, z1, x0, 0.15, z0];
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...quad(10, 100, 14, 100), ...quad(20, 60, 20, 100)]), 3));
    const v = (x: number) => new THREE.Vector3(x, x, x);
    expect((await kerbSegments(g, v(1), v(0), 0, 0, undefined, 100))!.length).toBe(8); expect((await kerbSegments(g, v(1), v(0), 0, 0))!.length).toBe(16);
  });
});
