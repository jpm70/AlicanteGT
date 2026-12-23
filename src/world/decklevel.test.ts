import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { DeckCutter } from './deckcut';
import { levelDecks, shiftDecks } from './decklevel';
import { DeckIndex, type DeckLine } from './decks';

const flat = () => 0;
/** Puente de 100 m a lo largo de x, con rampas de 20 m hasta `top`. */
const bridge = (z: number, top: number, w = 10, x0 = 0): DeckLine => ({ w, p: Array.from({ length: 21 }, (_, i) => [x0 + i * 5, z, Math.min(1, i / 4, (20 - i) / 4) * top] as [number, number, number]) });
const unit = { x: 1, y: 1, z: 1 }, zero = { x: 0, y: 0, z: 0 };

describe('puentes de doble calzada', () => {
  test('los dos sentidos que se pisan quedan a la misma altura, y a ras de calle en los extremos', () => {
    const [a, b] = levelDecks([bridge(0, 3), bridge(8, 3.8)], flat);
    a.p.forEach((q, i) => expect(Math.abs(q[2] - b.p[i][2])).toBeLessThan(0.05));
    expect(a.p[10][2]).toBeCloseTo(3.8, 1);
    for (const d of [a, b]) { expect(Math.abs(d.p[0][2])).toBeLessThan(0.05); expect(Math.abs(d.p[20][2])).toBeLessThan(0.05); }
    expect(a.o0).toEqual(bridge(0, 3).p.map((q) => q[2]));
  });
  test('no toca los que van separados, los que se cruzan, los que van a otra altura ni los túneles', () => {
    const cross: DeckLine = { w: 10, p: bridge(0, 3).p.map(([x, , o]) => [50, x - 50, o]) };
    for (const other of [bridge(14, 3.8), cross, bridge(8, 6), bridge(8, -3)]) {
      const src = [bridge(0, 3), other], out = levelDecks(src, flat);
      expect(out[0]).toBe(src[0]); expect(out[1]).toBe(src[1]);
    }
  });
  test('la malla de la tesela sube con el tablero: asfalto, pretil y cara de abajo', async () => {
    const src = [bridge(0, 3), bridge(8, 3.8)], out = levelDecks(src, flat), dy = out[0].p[10][2] - 3;
    const P = [50, 3.04, -5, 50, 3.95, -5, 50, 2.1, -5, 50, 3.04, 30];              // tres del borde del tablero y uno de otra cosa
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    expect(await shiftDecks(geo, unit, zero, out, flat)).toBe(3);
    const y = [0, 1, 2, 3].map((i) => geo.attributes.position.getY(i));
    expect(y[0]).toBeCloseTo(3.04 + dy, 4); expect(y[1]).toBeCloseTo(3.95 + dy, 4); expect(y[2]).toBeCloseTo(2.1 + dy, 4); expect(y[3]).toBeCloseTo(3.04, 4);
  });
  test('quita el pretil que queda en el carril del otro sentido y deja el de fuera', async () => {
    const out = levelDecks([bridge(0, 3), bridge(8, 3)], flat), y = out[0].p[10][2];
    const wall = (z: number) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([40, y + 0.04, z, 60, y + 0.04, z, 50, y + 0.95, z + 0.01]), 3)); g.setIndex([0, 1, 2]); return g; };
    const cutter = new DeckCutter(out, flat, -50, -50, 150, 50, 0.3), inner = wall(5), outer = wall(-5);
    await cutter.cut(inner, unit, zero, -0.2, undefined, 1.2); await cutter.cut(outer, unit, zero, -0.2, undefined, 1.2);
    const area = (g: THREE.BufferGeometry) => { let s = 0; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = g.attributes.position, ix = g.index!; for (let i = 0; i < ix.count; i += 3) { a.fromBufferAttribute(p, ix.getX(i)); b.fromBufferAttribute(p, ix.getX(i + 1)).sub(a); c.fromBufferAttribute(p, ix.getX(i + 2)).sub(a); s += b.cross(c).length() / 2; } return s; };
    expect(area(inner)).toBeLessThan(0.01); expect(area(outer)).toBeGreaterThan(9);
  });
  test('sin pretil no hay pared invisible: se cambia de calzada, pero no se cae por fuera', () => {
    const out = levelDecks([bridge(0, 3), bridge(9, 3)], flat), d = new DeckIndex(); d.register('t', out, flat);
    const y = out[0].p[10][2];
    for (let z = -3; z <= 12; z += 0.25) expect([z, d.clampPush(52, z, 0, y)]).toEqual([z, null]);
    expect(d.clampPush(52, -4.8, 0, y)!.push).toBeGreaterThan(0.5); expect(d.clampPush(52, 13.8, 0, y)!.push).toBeGreaterThan(0.5);
  });
});

test('en una curva cerrada no hay solapes ni huecos entre tramos', () => {
  const p = Array.from({ length: 13 }, (_, i) => { const a = (i * Math.PI) / 12; return [10 * Math.cos(a), 10 * Math.sin(a), i * 0.7] as [number, number, number]; });
  const d = new DeckIndex(); d.register('t', [{ w: 7, p }], flat);
  for (const r of [7.2, 10, 12.8]) {
    let y = 0.35, px = NaN, pz = NaN, jump = 0;
    for (let a = Math.PI / 24; a < Math.PI * 0.95; a += 0.3 / r) { const x = r * Math.cos(a), z = r * Math.sin(a), n = d.groundY(x, z, 0, y, false, px, pz); jump = Math.max(jump, Math.abs(n - y)); y = n; px = x; pz = z; }
    expect([r, jump < 0.15, y > 7.8]).toEqual([r, true, true]);
  }
});
