import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { roofAttribute, type RoofLean } from './roofs';

/** Dos tejados rectangulares sueltos: uno girado 30° a 40 m de altura y otro recto a 10 m, en otra celda. */
function twoRoofs() {
  const v: number[] = [], idx: number[] = [];
  const add = (cx: number, cz: number, y: number, ang: number) => {
    const b = v.length / 3, c = Math.cos(ang), s = Math.sin(ang);
    for (const [x, z] of [[-10, -4], [10, -4], [10, 4], [-10, 4]]) v.push(cx + c * x - s * z, y, cz + s * x + c * z);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  add(100, 100, 40, Math.PI / 6); add(400, 100, 10, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(idx);
  return g;
}
const one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3();
const lean: RoofLean = { cell: 250, k: { '0_0': [0.1, 0.3] } };

describe('tejados', () => {
  test('la foto se lee desplazada según la altura sobre el suelo, y solo donde hay corrección', () => {
    const a = roofAttribute(twoRoofs(), one, zero, lean, () => 5);
    for (let i = 0; i < 4; i++) { expect(a.getX(i)).toBeCloseTo(3.5, 4); expect(a.getY(i)).toBeCloseTo(10.5, 4); }
    for (let i = 4; i < 8; i++) { expect(a.getX(i)).toBe(0); expect(a.getY(i)).toBe(0); }
  });
  test('las baldosas siguen la orientación de cada edificio', () => {
    const a = roofAttribute(twoRoofs(), one, zero, lean, () => 0);
    expect(a.getZ(0)).toBeCloseTo(Math.PI / 6, 4);
    expect(a.getZ(4)).toBeCloseTo(0, 4);
  });
  test('orientación, desplazamiento y semilla son iguales en todo el tejado', () => {
    const a = roofAttribute(twoRoofs(), one, zero, lean, (x) => x * 0.1);
    for (const r of [0, 4]) for (let i = 1; i < 4; i++) for (const c of [0, 1, 2, 3]) expect(a.getComponent(r + i, c)).toBe(a.getComponent(r, c));
  });
  test('sin tabla de desplazamientos no falla ni desplaza', () => {
    const a = roofAttribute(twoRoofs(), one, zero, null, () => 0);
    for (let i = 0; i < 8; i++) { expect(a.getX(i)).toBe(0); expect(Number.isFinite(a.getZ(i))).toBe(true); }
  });
  test('tiene en cuenta la escala y la posición de la malla cuantizada', () => {
    const g = twoRoofs(), s = new THREE.Vector3(0.5, 2, 0.5), o = new THREE.Vector3(10, 1, 20);
    const a = roofAttribute(g, s, o, lean, () => 1);
    expect(a.getY(0)).toBeCloseTo(0.3 * 80, 4);
  });
});
