import { describe, expect, test } from 'bun:test';
import { roadField } from './roads';
import type { RoadRec } from './traffic';

const PX = 1000;      // 1 px = 1 m: el píxel (x, z) tiene su centro en x + 0,5
const at = (f: Uint8Array, x: number, z: number) => { const o = (z * PX + x) * 4; return { off: f[o] / 20, half: f[o + 1] / 20, str: f[o + 2] / 255, ang: (f[o + 3] / 256) * Math.PI }; };
const field = (roads: RoadRec[], tx = 0, tz = 0) => roadField(roads, tx, tz, undefined, PX);
const ew: RoadRec = [1, 'primary', 1, 10, [[100, 500.5], [900, 500.5]]], ns: RoadRec = [2, 'residential', 1, 6, [[500.5, 100], [500.5, 900]]];

describe('plano de calles', () => {
  test('guarda distancia al eje, medio ancho y dirección', async () => {
    const f = await field([ew]);
    expect(at(f, 300, 500)).toEqual({ off: 0, half: 5, str: 1, ang: 0 });
    expect(at(f, 300, 503).off).toBeCloseTo(3, 1);
    expect(at(await field([ns]), 500, 300).ang).toBeCloseTo(Math.PI / 2, 1);
  });
  test('lejos de cualquier calle queda vacío', async () => {
    expect(at(await field([ew]), 300, 700)).toEqual({ off: 0, half: 0, str: 0, ang: 0 });
  });
  test('la dirección es la misma se dibuje la calle en un sentido o en el otro', async () => {
    const back: RoadRec = [1, 'primary', 1, 10, [[900, 700], [100, 300]]], fwd: RoadRec = [1, 'primary', 1, 10, [[100, 300], [900, 700]]];
    expect(at(await field([back]), 500, 500)).toEqual(at(await field([fwd]), 500, 500));
  });
  test('en un cruce no hay rodadas, y vuelven al alejarse', async () => {
    for (const roads of [[ew, ns], [ns, ew]]) {
      const f = await field(roads);
      expect(at(f, 500, 500).str).toBe(0);
      expect(at(f, 502, 502).str).toBe(0);
      expect(at(f, 520, 500).str).toBe(1);
      expect(at(f, 500, 520).str).toBe(1);
    }
  });
  test('dos calzadas paralelas pegadas conservan las rodadas y cada punto toma la suya', async () => {
    const f = await field([ew, [3, 'primary', 1, 8, [[100, 509.5], [900, 509.5]]]]);
    expect(at(f, 300, 502)).toMatchObject({ half: 5, str: 1 });
    expect(at(f, 300, 508)).toMatchObject({ half: 4, str: 1 });
  });
  test('una calle que cruza de tesela se dibuja en las dos', async () => {
    const r: RoadRec = [1, 'primary', 1, 10, [[-50, 20.5], [50, 20.5]]];
    expect(at(await field([r]), 0, 20).half).toBe(5);
    expect(at(await field([r], -1, 0), 999, 20).half).toBe(5);
  });
});
