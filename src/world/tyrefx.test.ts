import { describe, expect, test } from 'bun:test';
import { SkidMarks } from './tyrefx';

const quads = (m: SkidMarks) => { const P = m.mesh.geometry.attributes.position, D = m.mesh.geometry.attributes.dat, n = Math.min(m.count, m.capacity); return Array.from({ length: n }, (_, q) => [0, 1, 2, 3].map((c) => ({ x: P.getX(q * 4 + c), y: P.getY(q * 4 + c), z: P.getZ(q * 4 + c), a: D.getZ(q * 4 + c) }))); };
/** Rueda que avanza por x desde x0 hasta x1, a pasos de `step` m, mirando a +x. */
const slide = (m: SkidMarks, x0: number, x1: number, step = 0.1, z = 0, k = 1) => { for (let x = x0; x <= x1 + 1e-9; x += step) m.roll(0, x, 0, z, k, 0.28, 1, 0); };

describe('marcas de neumático', () => {
  test('una cinta seguida, del ancho de la rueda, que empieza y acaba difuminada', () => {
    const m = new SkidMarks(100); slide(m, 0, 6); m.lift(0);
    const q = quads(m);
    expect(q.length).toBeGreaterThan(3);
    q.forEach((c, i) => {
      expect(Math.abs(c[2].z - c[3].z)).toBeCloseTo(0.28, 3);
      if (i) for (const e of [0, 1]) expect([c[e].x, c[e].z, c[e].a]).toEqual([q[i - 1][e + 2].x, q[i - 1][e + 2].z, q[i - 1][e + 2].a]);      // cada tramo empieza donde acaba el anterior
    });
    expect(q[0][0].a).toBe(0); expect(q.at(-1)![3].a).toBe(0); expect(q[1][0].a).toBeGreaterThan(0.5);
    expect(q.at(-1)![2].x).toBeCloseTo(6, 3);
  });
  test('en recta gasta pocos tramos; en curva, los que hagan falta', () => {
    const a = new SkidMarks(400), b = new SkidMarks(400);
    slide(a, 0, 24);
    for (let t = 0; t <= Math.PI * 2; t += 0.02) b.roll(0, Math.cos(t) * 4, 0, Math.sin(t) * 4, 1, 0.28, -Math.sin(t), Math.cos(t));
    expect(a.count).toBeLessThan(26); expect(b.count).toBeGreaterThan(50);
    for (const c of quads(b)) for (const v of c) expect(Math.abs(Math.hypot(v.x, v.z) - 4)).toBeLessThan(0.17);
  });
  test('de lado deja una marca más ancha', () => {
    const m = new SkidMarks(50); for (let x = 0; x < 3; x += 0.1) m.roll(0, x, 0, 0, 1, 0.28, Math.SQRT1_2, Math.SQRT1_2);
    expect(Math.abs(quads(m)[1][2].z - quads(m)[1][3].z)).toBeGreaterThan(0.3);
  });
  test('un salto (reiniciar, ir a un lugar) no une las marcas', () => {
    const m = new SkidMarks(100); slide(m, 0, 3); slide(m, 500, 503);
    for (const c of quads(m)) expect(Math.abs(c[2].x - c[0].x)).toBeLessThan(1.5);
  });
  test('quieta no pinta nada, y soltarla dos veces no cambia nada', () => {
    const m = new SkidMarks(10); for (let i = 0; i < 50; i++) m.roll(0, 5, 0, 5, 1, 0.28, 1, 0);
    m.lift(0); m.lift(0); m.lift(3);
    expect(m.count).toBe(0);
  });
  test('al llenarse aprovecha el sitio de las más viejas sin crecer', () => {
    const m = new SkidMarks(20); slide(m, 0, 100);
    expect(m.count).toBeGreaterThan(20); expect(m.mesh.geometry.drawRange.count).toBe(20 * 6);
    const xs = quads(m).flat().map((v) => v.x); expect(Math.min(...xs)).toBeGreaterThan(100 - 21 * 1.3); expect(Math.max(...xs)).toBeCloseTo(100, 1);
  });
});
