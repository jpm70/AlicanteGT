import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { FLARE, heightsOn, KERB_W, lowerKerb, LOW, pitFaces, planRamps, rampFaces, rampTextures, RAMP_CELLS } from './streetworks';

const one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3();
/** Acera rectangular llana a 0,12 */
function slab(x0: number, z0: number, x1: number, z1: number, y = 0.12) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1], 3)); geo.setIndex([0, 2, 1, 0, 3, 2]);
  return { geo, scale: one, position: zero };
}
/** Calle de este a oeste entre z = 50 y z = 60, con acera de `w` m a cada lado; bordillos en tramos de 4 m con la acera hacia dentro */
function street(w = 3) {
  const T: number[] = [], seg = (ax: number, az: number, bx: number, bz: number) => T.push(ax, az, bx, bz, 0.03, 0.03, 0.12, 0.12);
  for (let x = 20; x < 80; x += 4) { seg(x, 50, x + 4, 50); seg(x + 4, 60, x, 60); }
  return { T: new Float32Array(T), sheets: [slab(20, 50 - w, 80, 50), slab(20, 60, 80, 60 + w)] };
}
const cross = [[50, 55, 1, 0, 10]];

describe('rebajes', () => {
  test('un paso de cebra tiene un rebaje a cada lado, hacia la acera', async () => {
    const { T, sheets } = street(), R = await planRamps(cross, T, sheets, 0, 0);
    expect(R.length).toBe(2);
    for (const r of R) { expect(r.x).toBeCloseTo(50, 3); expect(Math.sign(r.nz)).toBe(r.z < 55 ? -1 : 1); expect(r.depth).toBe(1.3); expect(r.half).toBeCloseTo(1.5 + FLARE, 5); }
  });
  test('en una acera estrecha el rebaje es menos hondo, y si no cabe no se hace', async () => {
    const a = street(1.2), b = street(0.5);
    expect((await planRamps(cross, a.T, a.sheets, 0, 0)).map((r) => r.depth)).toEqual([1, 1]);
    expect(await planRamps(cross, b.T, b.sheets, 0, 0)).toEqual([]);
  });
  test('sin bordillo recto en todo el ancho no hay rebaje', async () => {
    const { T, sheets } = street();
    expect(await planRamps([[20.2, 55, 1, 0, 10]], T, sheets, 0, 0)).toEqual([]);
    const near = await planRamps([[21, 55, 1, 0, 10]], T, sheets, 0, 0);              // a 1 m del final, se corre hasta donde cabe
    expect(near.length).toBe(2);
    for (const r of near) { expect(r.x - r.half).toBeGreaterThan(19.95); expect(Math.abs(r.x - 21)).toBeLessThanOrEqual(1.001); }
  });
  test('el bordillo baja en el centro, sube en los costados y no cambia fuera', async () => {
    const { T, sheets } = street(), R = await planRamps(cross, T, sheets, 0, 0), L = lowerKerb(T, R);
    let len0 = 0, len1 = 0;
    for (let o = 0; o < T.length; o += 8) len0 += Math.hypot(T[o + 2] - T[o], T[o + 3] - T[o + 1]);
    for (let o = 0; o < L.length; o += 8) {
      len1 += Math.hypot(L[o + 2] - L[o], L[o + 3] - L[o + 1]);
      for (const e of [0, 1]) {
        const d = Math.abs(L[o + e * 2] - 50), h = L[o + 6 + e];
        if (d <= 1.501) expect(h).toBeCloseTo(0.03 + LOW, 4); else if (d >= 2.099) expect(h).toBeCloseTo(0.12, 4);
      }
    }
    expect(len1).toBeCloseTo(len0, 2);
  });
  test('el plano inclinado va del bordillo rebajado a la acera y mira hacia arriba', async () => {
    const { T, sheets } = street(), R = await planRamps(cross, T, sheets, 0, 0), f = rampFaces(R, lowerKerb(T, R)), P = (i: number) => new THREE.Vector3(...f.pos.slice(i * 3, i * 3 + 3) as [number, number, number]);
    expect(f.idx.length).toBe(2 * 18);
    for (let t = 0; t < f.idx.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => P(f.idx[t + k])); expect(b.sub(a).cross(c.sub(a)).normalize().y).toBeGreaterThan(0.9); }
    expect(P(2).y).toBeLessThan(0.07);
    expect(P(3).y).toBeCloseTo(0.12, 4);
  });
  test('el índice por celdas apunta al rebaje', async () => {
    const { T, sheets } = street(), R = await planRamps(cross, T, sheets, 0, 0), { idx, data } = rampTextures(R), I = idx.image.data as Uint8Array;
    const r = R[0], c = (Math.floor((r.z + r.nz * 0.5) / 4) * RAMP_CELLS + Math.floor(r.x / 4)) * 4;
    expect([I[c], I[c + 2]]).toContain(1);
    expect((data.image.data as Float32Array)[7]).toBeCloseTo(KERB_W + r.depth, 5);
    expect(I[0]).toBe(0);
  });
});

describe('alcorques', () => {
  const F = new Uint8Array(1024 * 1024 * 4), count = async (trees: number[][], w = 3) => { const { T, sheets } = street(w), R = await planRamps(cross, T, sheets, 0, 0); return (await pitFaces(trees, F, R, sheets, 0, 0)); };
  test('uno por árbol de acera; ninguno en la calzada, en el monte ni en un rebaje', async () => {
    expect((await count([[30, 48.5, 0], [36, 48.5, 1]])).count).toBe(2);
    expect((await count([[30, 55, 0], [30, 48.5, 2], [50, 49, 0]])).count).toBe(0);
  });
  test('junto al bordillo se encoge sin pisarlo, y no se pone si no cabe', async () => {
    const f = await count([[30, 49.5, 0]]);
    expect(f.count).toBe(1);
    for (let i = 2; i < f.pos.length; i += 3) expect(f.pos[i]).toBeLessThan(50 - KERB_W);
    expect((await count([[30, 49.9, 0]])).count).toBe(0);
  });
  test('dos árboles pegados no solapan sus alcorques', async () => { expect((await count([[30, 48.5, 0], [30.6, 48.5, 0]])).count).toBe(1); });
  test('las caras miran hacia arriba y quedan a ras de la acera', async () => {
    const f = await count([[30, 48.5, 0]]), P = (i: number) => new THREE.Vector3(...f.pos.slice(i * 3, i * 3 + 3) as [number, number, number]);
    for (let t = 0; t < f.idx.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => P(f.idx[t + k])); expect(b.sub(a).cross(c.sub(a)).normalize().y).toBeCloseTo(1, 4); }
    for (let i = 1; i < f.pos.length; i += 3) expect(Math.abs(f.pos[i] - 0.12)).toBeLessThan(0.02);
  });
});

test('altura del suelo: la de la malla donde la hay y NaN fuera', async () => {
  const h = await heightsOn([slab(10, 10, 20, 20, 5)], new Float32Array([15, 15, 10.1, 19.9, 25, 15]), 0, 0);
  expect(h[0]).toBeCloseTo(5, 5); expect(h[1]).toBeCloseTo(5, 5); expect(h[2]).toBeNaN();
});
