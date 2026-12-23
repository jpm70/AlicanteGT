import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { kerbGeometry, kerbSegments } from './pavement';
import { roadField, spreadAngles } from './roads';
import { KERB_W } from './streetworks';

const PX = 200;
const ang = (f: Uint8Array, x: number, z: number) => f[(z * PX + x) * 4 + 3];

describe('dirección del solado', () => {
  test('cada acera toma la dirección de su calle y el resto del plano no cambia', async () => {
    const m = 1000 / PX;      // 1 píxel = 5 m
    const f = await roadField([[1, 'primary', 1, 10, [[0, 20.5 * m], [1000, 20.5 * m]]], [2, 'primary', 1, 10, [[0, 120 * m], [400, 200 * m]]]], 0, 0, undefined, PX);
    const before = f.slice();
    await spreadAngles(f, PX);
    expect(ang(f, 100, 20)).toBe(ang(before, 100, 20));
    expect(ang(f, 100, 40)).toBe(ang(f, 100, 20));
    expect(ang(f, 20, 199)).not.toBe(ang(f, 100, 20));
    for (let p = 0; p < PX * PX; p++) for (const c of [0, 1, 2]) if (f[p * 4 + c] !== before[p * 4 + c]) throw new Error(`canal ${c} cambiado en ${p}`);
  });
  test('sin calles no hace nada', async () => {
    const f = new Uint8Array(PX * PX * 4);
    await spreadAngles(f, PX);
    expect(f.every((v) => v === 0)).toBe(true);
  });
});

/** Malla `Curb` como la del generador: abajo a 0,03 y arriba a 0,12; con `flip`, el tramo dado la vuelta. */
function curb(segs: [number, number, number, number][], flip = false) {
  const v: number[] = [], ix: number[] = [];
  segs.forEach(([ax, az, bx, bz], i) => {
    const q = [[ax, 0.03, az], [bx, 0.03, bz], [bx, 0.12, bz], [ax, 0.12, az]];
    for (const p of flip ? [q[0], q[3], q[2], q[1]] : q) v.push(...p);
    ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix);
  return g;
}
const segs = (g: THREE.BufferGeometry) => kerbSegments(g, new THREE.Vector3(1, 1, 1), new THREE.Vector3(), 0, 0);
const build = async (g: THREE.BufferGeometry) => { const T = await segs(g); return T && kerbGeometry(T); };
const vtx = (g: THREE.BufferGeometry, i: number) => new THREE.Vector3().fromBufferAttribute(g.attributes.position as THREE.BufferAttribute, i);
const normal = (g: THREE.BufferGeometry, t: number) => { const [a, b, c] = [0, 1, 2].map((k) => vtx(g, g.index!.getX(t * 3 + k))); return b.sub(a).cross(c.sub(a)).normalize(); };

describe('bordillo', () => {
  test('la cara mira a la calzada como la original y la tapa mira arriba, del lado de la acera', async () => {
    for (const flip of [false, true]) {
      const src = curb([[0, 0, 4, 0]], flip), g = (await build(src))!, want = normal(src, 0);
      expect(normal(g, 0).dot(want)).toBeCloseTo(1, 4);
      expect(normal(g, 1).dot(want)).toBeCloseTo(1, 4);
      expect(normal(g, 2).y).toBeCloseTo(1, 4);
      expect(normal(g, 3).y).toBeCloseTo(1, 4);
      expect(vtx(g, 4).sub(vtx(g, 2)).dot(want)).toBeCloseTo(-KERB_W, 4);
      expect((g.attributes.aKerb as THREE.BufferAttribute).getX(1)).toBe(4);         // 4 m = 4 piezas
    }
  });
  test('en una esquina las tapas se unen a inglete, sin hueco ni solape', async () => {
    for (const s of [1, -1]) {
      const g = (await build(curb([[0, 0, 4, 0], [4, 0, 4, 4 * s]])))!;
      expect(vtx(g, 5).distanceTo(vtx(g, 10))).toBeLessThan(1e-5);
      expect(vtx(g, 5).setY(0).distanceTo(new THREE.Vector3(4, 0, 0))).toBeCloseTo(KERB_W * Math.SQRT2, 4);
    }
  });
  test('un contorno cerrado se une también por donde empieza', async () => {
    const g = (await build(curb([[0, 0, 4, 0], [4, 0, 4, 4], [4, 4, 0, 4], [0, 4, 0, 0]])))!;
    expect(vtx(g, 4).distanceTo(vtx(g, 18 + 5))).toBeLessThan(1e-5);
  });
  test('una malla con otra estructura se deja como está', async () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0], 3));
    expect(await build(g)).toBeNull();
  });
});
