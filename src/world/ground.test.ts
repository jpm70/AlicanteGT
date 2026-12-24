import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { setDem } from './geo';
import { GROUND, GROUND_NORMAL, GROUND_PARS, groundColor, groundLevel, noiseTexture, SLOPE_N, slopeTexture } from './ground';

const N = 260, STEP = 10;
/** Relieve inventado de 2,6 km: una rampa (10 % hacia x, −5 % hacia z) con una loma en la unión de dos teselas. */
const dem = { x0: -200, z0: -200, step: STEP, nx: N, nz: N, h: Array.from({ length: N * N }, (_, k) => {
  const x = -200 + (k % N) * STEP, z = -200 + Math.floor(k / N) * STEP;
  return 0.1 * x - 0.05 * z + (z > 700 ? 30 * Math.exp(-((x - 1000) ** 2 + (z - 1000) ** 2) / 90 ** 2) : 0);
}) };
const slopeAt = (t: THREE.DataTexture, i: number, j: number, c: number) => THREE.DataUtils.fromHalfFloat((t.image.data as unknown as Uint16Array)[(j * SLOPE_N + i) * 2 + c]);

describe('suelo', () => {
  beforeAll(() => setDem(dem));
  afterAll(() => setDem(null));

  test('en una rampa, la pendiente es la misma en toda la tesela, también en el borde', () => {
    const t = slopeTexture(0, 0);
    for (const [i, j] of [[0, 0], [SLOPE_N - 1, 0], [50, 50], [0, 60]]) { expect(slopeAt(t, i, j, 0)).toBeCloseTo(0.1, 3); expect(slopeAt(t, i, j, 1)).toBeCloseTo(-0.05, 3); }
  });
  test('dos teselas vecinas tienen la misma pendiente en su unión: no se ve la costura', () => {
    const a = slopeTexture(0, 0), b = slopeTexture(1, 0), c = slopeTexture(0, 1);
    for (let k = 0; k < SLOPE_N; k++) for (const ch of [0, 1]) { expect(slopeAt(a, SLOPE_N - 1, k, ch)).toBe(slopeAt(b, 0, k, ch)); expect(slopeAt(a, k, SLOPE_N - 1, ch)).toBe(slopeAt(c, k, 0, ch)); }
    expect(Math.abs(slopeAt(a, SLOPE_N - 1, 93, 1) + 0.05)).toBeGreaterThan(0.1);                    // y la loma, de verdad, está ahí
  });
  test('el ruido da la vuelta sin saltos y no se inclina a claro ni a oscuro', () => {
    const t = noiseTexture(16, 4), S = 64, d = t.image.data as unknown as Uint8Array;
    let inner = 0, edge = 0, sum = 0;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const jump = Math.abs(d[(y * S + ((x + 1) % S)) * 4] - d[(y * S + x) * 4]); if (x === S - 1) edge = Math.max(edge, jump); else inner = Math.max(inner, jump); sum += d[(y * S + x) * 4]; }
    expect(edge).toBeLessThanOrEqual(inner);
    expect(sum / S / S).toBeGreaterThan(105); expect(sum / S / S).toBeLessThan(150);
  });
  test('sin las texturas cargadas no se usan, sea cual sea la calidad', () => {
    for (const q of [0, 4, 6]) { groundLevel(q); expect(GROUND.uGndOn.value).toBe(0); }
  });
  test('el sombreador está completo y no calcula gradientes dentro de sus ramas', () => {
    for (const s of [groundColor(false), groundColor(true), GROUND_NORMAL, GROUND_PARS]) {
      expect(s.split('{').length).toBe(s.split('}').length); expect(s.split('(').length).toBe(s.split(')').length);
      expect(s).not.toMatch(/undefined|NaN|\[object/);
    }
    for (const park of [false, true]) {
      const s = groundColor(park);
      expect(s.lastIndexOf('dFdx(')).toBeLessThan(s.indexOf('if ('));
      expect(s.split('texture2D(').length - 1).toBe(1);                                             // solo la foto; lo demás lleva su nitidez calculada
      expect(s.indexOf('texture2D(')).toBeLessThan(s.indexOf('if ('));
    }
  });
});
