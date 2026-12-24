import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { ALWAYS, AT, BARE, FORGED, GLAZED, LOOK } from './balconies';
import { cleanDetail, moveStands, takeRails } from './detail';
import { WALK, type ShopSign, type SignMove } from './fronts';

const unit = { x: 1, y: 1, z: 1 }, zero = { x: 0, y: 0, z: 0 };
type Part = { p: number[]; i: number[]; c: number[] };
const rgb = (h: number) => [h >> 16, (h >> 8) & 255, h & 255];
/** Cuadro suelto en el plano z = 0, de y0 a y1. */
const quad = (y0: number, y1: number, hex: number, x = 0): Part => ({ p: [x, y0, 0, x + 4, y0, 0, x + 4, y1, 0, x, y1, 0], i: [0, 1, 2, 0, 2, 3], c: rgb(hex) });
/** Caja cerrada de ocho esquinas. */
const box = (x: number, z: number, y0: number, y1: number, w: number, d: number, hex: number): Part => ({
  p: [-1, 1].flatMap((sy) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => [x + (a * w) / 2, sy < 0 ? y0 : y1, z + (b * d) / 2])),
  i: [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3, 7, 4, 3, 4, 0], c: rgb(hex),
});
function geo(parts: Part[]) {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  for (const q of parts) { const b = pos.length / 3; pos.push(...q.p); for (let k = 0; k < q.p.length / 3; k++) col.push(...q.c); idx.push(...q.i.map((v) => v + b)); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(col), 3, true)); g.setIndex(idx);
  return g;
}
const drawn = (g: THREE.BufferGeometry) => { const i = g.getIndex()!; let n = 0; for (let t = 0; t < i.count; t += 3) if (new Set([i.getX(t), i.getX(t + 1), i.getX(t + 2)]).size === 3) n++; return n; };

describe('limpieza de los bajos', () => {
  test('quita bandas y postes de marco, toldos corridos y el cristal opaco', async () => {
    const g = geo([quad(12.6, 12.95, 0x3a3a3e), quad(9.9, 12.95, 0x5b4a3a), quad(12.6, 12.9, 0xc0392b), quad(10.25, 12.7, 0x26343e)]);
    expect((await cleanDetail(g, unit, zero)).removed).toBe(8); expect(drawn(g)).toBe(0);
  });
  test('deja las cajas cerradas del mismo color y los cristales de otra medida', async () => {
    const g = geo([box(0, 2, 0, 0.35, 1, 1, 0x3a3a3e), box(3, 2, 0, 0.4, 1, 1, 0xc0392b), quad(10.4, 12.6, 0x26343e), quad(0, 1.4, 0xc0392b)]), n = drawn(g);
    expect((await cleanDetail(g, unit, zero)).removed).toBe(0); expect(drawn(g)).toBe(n);
  });
  test('quita los balcones del generador, losa y panel, salvo que se pida dejarlos', async () => {
    const parts = [box(5, 1, 3, 3.12, 2.4, 1, 0xc4beb2), box(5, 1.5, 3.1, 4.1, 2.4, 0.06, 0x3a3c40), box(5, 5, 0, 1, 1, 1, 0x808080)], g = geo(parts), h = geo(parts);
    await cleanDetail(g, unit, zero); expect(drawn(g)).toBe(12);
    await cleanDetail(h, unit, zero, undefined, false); expect(drawn(h)).toBe(36);
  });
  test('dice dónde hay portales de piedra, en metros de mundo', async () => {
    const r = await cleanDetail(geo([quad(0, 0.2, 0x28343e, 1)]), { x: 10, y: 10, z: 10 }, { x: 100, y: 0, z: -50 });
    expect(r.removed).toBe(0); expect(r.portals.slice(0, 4)).toEqual([110, -50, 150, -50]);
  });
});

describe('barandillas de los edificios singulares', () => {
  const read = (r: { at: number[]; look: number[] }) => Array.from({ length: r.at.length / AT }, (_, i) => ({ at: r.at.slice(i * AT, i * AT + AT), look: r.look.slice(i * LOOK, i * LOOK + LOOK) }));
  test('un panel de hierro sobre su losa pasa a ser forja, del lado de la calle', async () => {
    const g = geo([box(10, 0.4, 5.6, 6, 2.2, 0.8, 0xf0e6c8), box(10, 0.78, 6, 6.8, 2, 0.05, 0x2b2f33), box(20, -0.4, 5.6, 6, 2.2, 0.8, 0xf0e6c8), box(20, -0.78, 6, 6.8, 2, 0, 0x2b2f33)]), l = read(await takeRails(g, unit, zero));
    expect(l.length).toBe(2); expect(drawn(g)).toBe(24);                                                                    // quedan las losas
    const [a, b] = l; for (const q of l) { expect(q.look[0]).toBe(FORGED); expect(q.look[3]).toBe(BARE | ALWAYS); expect(q.at[1]).toBeCloseTo(6, 4); expect(q.at[5]).toBeCloseTo(2, 4); }
    expect(a.at[0]).toBeCloseTo(9, 4); expect(a.at[2]).toBeCloseTo(0, 1); expect(a.at[4]).toBeCloseTo(1, 4); expect(a.at[6]).toBeCloseTo(0.78, 2);
    expect(b.at[0]).toBeCloseTo(21, 4); expect(b.at[2]).toBeCloseTo(0, 1); expect(b.at[4]).toBeCloseTo(-1, 4);                 // mira hacia -z: su izquierda es la x mayor
  });
  test('terrazas de vidrio: se va el panel con su pasamanos, y la losa del vecino no cuenta', async () => {
    const g = geo([box(10, 0.75, 2.9, 3, 12, 1.5, 0xf2f1ec), box(10, 1.47, 3, 4.05, 12, 0.05, 0x9eb2b8), box(10, 1.47, 4.05, 4.12, 12, 0.08, 0xe2e2de), box(11, 6, 2.9, 3, 1.5, 1.5, 0xf2f1ec)]), l = read(await takeRails(g, unit, zero));
    expect(l.length).toBe(1); expect(drawn(g)).toBe(24); expect(l[0].look[0]).toBe(GLAZED); expect(l[0].at[6]).toBeCloseTo(1.47, 2); expect(l[0].at[4]).toBeCloseTo(1, 4);
  });
  test('Ayuntamiento: la losa de hierro pasa a piedra y la forja va en su borde', async () => {
    const g = geo([box(10, 0.85, 9, 9.3, 2.6, 0.9, 0x2b2f33), box(10, 0.85, 9.3, 10.3, 2.6, 0.1, 0x33383d), box(10, 0.38, 9.5, 13.7, 1.15, 0.22, 0x33383d)]), l = read(await takeRails(g, unit, zero));
    expect(l.length).toBe(1); expect(drawn(g)).toBe(24); expect(g.attributes.color.getX(0)).toBeCloseTo(0xd2 / 255, 4); expect(g.attributes.color.getX(16)).toBeCloseTo(0x33 / 255, 4);
    expect(l[0].at[2]).toBeCloseTo(0.4, 4); expect(l[0].at[4]).toBeCloseTo(1, 4); expect(l[0].at[6]).toBeCloseTo(0.9, 4); expect(l[0].at[1]).toBeCloseTo(9.3, 4);
  });
  test('un panel sin losa y otras piezas de hierro se quedan como están', async () => {
    const g = geo([box(10, 0.78, 6, 6.8, 2, 0.05, 0x2b2f33), box(30, 0, 0, 4, 0.2, 0.2, 0x1e1e20), box(40, 0, 3, 3.3, 2.6, 0.9, 0x2b2f33)]);
    expect((await takeRails(g, unit, zero)).at.length).toBe(0); expect(drawn(g)).toBe(36); expect(g.attributes.color.getX(16)).toBeCloseTo(0x2b / 255, 4);
  });
});

describe('lo que las tiendas sacan a la acera', () => {
  const signs: ShopSign[] = [{ x: 10, y: 3.4, z: 0.14, w: 3, room: 0, verts: [] }], moves: SignMove[] = [{ sign: 0, x: 13, y: 2.8, z: 0.14, from: [0, 1], to: [0, 1], size: 1 }];
  const mid = (g: THREE.BufferGeometry, from: number, k: 'getX' | 'getY' | 'getZ') => { const v = Array.from({ length: 8 }, (_, i) => g.attributes.position[k](from + i)); return { lo: Math.min(...v), hi: Math.max(...v), c: (Math.min(...v) + Math.max(...v)) / 2 }; };
  test('la pizarra se va con su rótulo, a la altura de la acera de allí; lo demás de la calle no se mueve', async () => {
    const ground = (x: number) => 0.1 * (x - 10), g = geo([box(12.2, 0.75, 0, 0.95, 0.58, 0.07, 0x23262b), box(10, 2.6, 0, 1, 0.5, 0.5, 0x23262b), box(10, 1.1, 0, 1, 0.5, 0.9, 0x23262b), box(18, 0.75, 0, 0.95, 0.5, 0.1, 0x23262b)]);
    expect(await moveStands(g, unit, zero, signs, moves, ground)).toBe(8);
    expect(mid(g, 0, 'getX').c).toBeCloseTo(15.2, 4); expect(mid(g, 0, 'getZ').c).toBeCloseTo(0.75, 4); expect(mid(g, 0, 'getY').lo).toBeGreaterThan(0.45 + WALK); expect(mid(g, 0, 'getY').lo).toBeLessThan(0.55 + WALK);
    expect(mid(g, 8, 'getX').c).toBeCloseTo(10, 5); expect(mid(g, 16, 'getX').c).toBeCloseTo(10, 5); expect(mid(g, 24, 'getX').c).toBeCloseTo(18, 5);      // un banco más afuera, un cajón que asoma de la zona y otra tienda
  });
  test('el menú de la pizarra mira a la calle y no a la pared; una prenda del mismo color no se mueve de su perchero', async () => {
    const g = geo([box(12.2, 0.75, 0, 0.95, 0.58, 0.07, 0x23262b), box(12.2, 0.71, 0.2, 0.86, 0.46, 0.02, 0xe9e4d2), box(8, 0.8, 0.75, 1.48, 0.2, 0.07, 0xe9e4d2)]);
    expect(await moveStands(g, unit, zero, signs, moves, () => 0)).toBe(24);
    expect(mid(g, 8, 'getZ').lo).toBeGreaterThan(mid(g, 0, 'getZ').c); expect(mid(g, 8, 'getZ').hi).toBeGreaterThan(mid(g, 0, 'getZ').hi); expect(mid(g, 16, 'getZ').c).toBeCloseTo(0.8, 4);
  });
  test('la cruz de farmacia deja de tapar el rótulo: cuelga en bandera a su lado', async () => {
    const g = geo([box(10, 0.65, 2.5, 3.5, 0.2, 0.2, 0x13a35c), box(10, 0.65, 2.85, 3.15, 1, 0.2, 0x13a35c)]);
    expect(await moveStands(g, unit, zero, signs, moves, () => 0)).toBe(16);
    const x = mid(g, 8, 'getX'), z = mid(g, 8, 'getZ');
    expect(z.hi - z.lo).toBeCloseTo(1, 4); expect(x.hi - x.lo).toBeCloseTo(0.2, 4); expect(z.lo).toBeGreaterThan(0.1);
    expect(Math.abs(x.c - 13)).toBeGreaterThan(1.5 + 0.05); expect(Math.abs(x.c - 13)).toBeLessThan(2);
  });
  test('en una malla de 16 bits, lo que se saldría de la tesela se queda donde estaba', async () => {
    const g = geo([box(12.2, 0.75, 0, 0.95, 0.58, 0.07, 0x23262b)]), S = 13, P = g.attributes.position.array, q = new Int16Array(P.length);
    for (let i = 0; i < q.length; i++) q[i] = Math.round((P[i] / S) * 32767);
    g.setAttribute('position', new THREE.BufferAttribute(q, 3, true)); const before = [...q];
    expect(await moveStands(g, { x: S, y: S, z: S }, zero, signs, moves, () => 0)).toBe(0); expect([...q]).toEqual(before);
  });
});
