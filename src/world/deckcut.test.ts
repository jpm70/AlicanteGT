import { fixDecks } from './deckfix';
import { levelDecks } from './decklevel';
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { CUT_TOP, DeckCutter, drivable, endSkirts } from './deckcut';
import { DeckIndex, type DeckLine } from './decks';
import { heightAt, setDem } from './geo';

const ONE = { x: 1, y: 1, z: 1 }, O = { x: 0, y: 0, z: 0 };
/** Losa de calle a cota y, de (x0,z0) a (x1,z1), en celdas de `s` m, con una coordenada de textura entera como las de las teselas. */
function slab(x0: number, z0: number, x1: number, z1: number, y: number, s = 7): THREE.BufferGeometry {
  const P: number[] = [], U: number[] = [], I: number[] = [], nx = Math.round((x1 - x0) / s), nz = Math.round((z1 - z0) / s);
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { P.push(x0 + ((x1 - x0) * i) / nx, y, z0 + ((z1 - z0) * j) / nz); U.push(Math.round((i / nx) * 1000), 7); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; I.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(U), 2)); g.setIndex(I);
  return g;
}
function area(g: THREE.BufferGeometry, keep: (x: number, z: number) => boolean = () => true) {
  const p = g.attributes.position, ix = g.index!.array; let s = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const [a, b, c] = [ix[t], ix[t + 1], ix[t + 2]], x = (p.getX(a) + p.getX(b) + p.getX(c)) / 3, z = (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3;
    const n = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
    expect(n).toBeGreaterThanOrEqual(-1e-6);                                  // ningún triángulo queda del revés
    if (keep(x, z)) s += n / 2;
  }
  return s;
}
const flat = () => 0;
const cutter = (d: DeckLine[], hf: (x: number, z: number) => number = flat) => new DeckCutter(d, hf, -500, -500, 500, 500);

describe('recorte de la calle bajo puentes y túneles', () => {
  test('puente: donde arranca a ras de suelo se quita la calle; donde ya va alto, la de debajo se queda', async () => {
    const g = slab(-20, -20, 80, 20, 0.12), c = cutter([{ w: 10, p: [[0, 0, 0], [10, 0, 1], [20, 0, 4], [60, 0, 5]] }]);
    expect(await c.cut(g, ONE, O, -0.06)).toBeGreaterThan(0);
    expect(area(g, (x, z) => x > 0 && x < 1.3 && Math.abs(z) < 5)).toBeCloseTo(0, 3);                 // sobre el arranque no queda nada
    expect(area(g)).toBeCloseTo(100 * 40 - 10 * (0.12 - 0.04 + 0.06) * 10, 1);                       // y solo falta eso (1 m de subida cada 10)
    const u = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < p.count; i++) expect(Math.abs(u.getX(i) - (p.getX(i) + 20) * 10)).toBeLessThan(1.01);   // los vértices nuevos llevan bien la textura
  });

  test('túnel: la trinchera queda destapada desde la boca hasta donde va cubierta, y la calle de encima del tramo cubierto no se toca', async () => {
    const g = slab(-20, -20, 80, 20, 0), c = cutter([{ w: 8, p: [[0, 0, 0], [50, 0, -5], [60, 0, -6], [90, 0, -6]] }]);
    await c.cut(g, ONE, O, -0.06);
    expect(area(g, (x, z) => x > 0.3 && x < 49.7 && Math.abs(z) < 4)).toBeCloseTo(0, 2);
    expect(area(g)).toBeCloseTo(4000 - 8 * 50, 0);
  });

  test('túnel: lo que se hunde en el suelo no asoma por el techo del tramo cubierto, y lo demás no se toca', async () => {
    const hill = (x: number) => x * 0.05, d: DeckLine[] = [{ w: 8, p: [[0, 0, 0], [56, 0, -5.6], [66, 0, -6.6], [96, 0, -6.6]] }], c = cutter(d, hill);
    const at = (dy: number) => { const g = slab(-20, -20, 96, 20, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, hill(p.getX(i)) + dy); return g; };
    const low = at(-0.8), high = at(-0.3), all = 116 * 40;
    expect(await c.cut(low, ONE, O, -0.35, undefined, undefined, 'roof')).toBeGreaterThan(0);
    expect(area(low, (x, z) => x > 56 && Math.abs(z) < 4)).toBeCloseTo(0, 2);
    expect(area(low)).toBeCloseTo(all - 40 * 8, 0);
    expect(await c.cut(high, ONE, O, -0.35, undefined, undefined, 'roof')).toBe(0);
    const bridge = cutter([{ w: 10, p: [[0, 0, 0], [10, 0, 1], [20, 0, 4], [60, 0, 5]] }]), g = slab(-20, -20, 80, 20, 0.12);
    expect(await bridge.cut(g, ONE, O, -0.35, undefined, undefined, 'roof')).toBe(0);                 // en los puentes, nada
  });

  test('las líneas pintadas del tablero bajan al asfalto en ladera, y las de la calle de abajo no', async () => {
    const hill = (_x: number, z: number) => z * 0.06, c = cutter([{ w: 10, p: [[0, 0, 5], [40, 0, 5]] }], hill), g = slab(5, 3, 35, 4, 0, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, hill(0, p.getZ(i)) + 0.05 + 5);
    expect(await c.settle(g, ONE, O, hill)).toBe(p.count);
    for (let i = 0; i < p.count; i++) expect(p.getY(i)).toBeCloseTo(5.05, 4);
    for (let i = 0; i < p.count; i++) p.setY(i, hill(0, p.getZ(i)) + 0.05);
    expect(await c.settle(g, ONE, O, hill)).toBe(0);
  });

  test('la junta de los extremos pasa por debajo del tablero y de la calle en todo el ancho, y no se pone donde sigue otro tablero', () => {
    const hill = (_x: number, z: number) => z * 0.06, like = slab(0, 0, 7, 7, 0), g = endSkirts([{ w: 10, p: [[0, 0, 0], [10, 0, 1], [20, 0, 4]] }], like, hill, -100, -100)!;
    expect(Object.keys(g.attributes)).toEqual(Object.keys(like.attributes));
    const p = g.attributes.position; let z0 = 9, z1 = -9;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) - 100, z = p.getZ(i) - 100; z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      expect(Math.abs(x)).toBeCloseTo(0.2, 4);
      expect(p.getY(i)).toBeCloseTo(x > 0 ? 0.025 : z * 0.06 + 0.005, 4);         // dentro, bajo el asfalto del tablero (4 cm); fuera, a ras de la calle
    }
    expect([z0, z1].map((v) => Math.round(v * 100) / 100)).toEqual([-5, 5]);
    expect(endSkirts([{ w: 10, p: [[0, 0, 5], [10, 0, 5]] }], like, hill, 0, 0)).toBeNull();
  });

  test('la acera cruzada en el carril delante del tablero se vuelve asfalto; la calzada y los bordillos de los lados no se tocan', async () => {
    const D: DeckLine[] = [{ w: 10, p: [[0, 0, 0], [10, 0, 1], [20, 0, 4]] }], walk = slab(-1, -10, 0, 10, 0.12, 1), road = slab(-10, -10, 0, 10, 0, 1), c = cutter(D);
    expect(await c.cut(road, ONE, O, -0.35)).toBe(0);
    await c.cut(walk, ONE, O, -0.35, undefined, CUT_TOP, 'pave');
    expect(area(walk)).toBeCloseTo(20 - 9, 3);
    let s = 0; const q = c.paved;
    for (let i = 0; i < q.length; i += 6) s += Math.abs((q[i + 2] - q[i]) * (q[i + 5] - q[i + 1]) - (q[i + 3] - q[i + 1]) * (q[i + 4] - q[i])) / 2;
    expect(s).toBeCloseTo(9, 3);
  });

  test('lejos de los tableros la malla no cambia, y pasarelas y garajes no cuentan', async () => {
    const g = slab(100, 100, 140, 140, 0), pos = g.attributes.position, c = cutter([{ w: 10, p: [[0, 0, 0], [40, 0, 4]] }]);
    expect(await c.cut(g, ONE, O, -0.06)).toBe(0); expect(g.attributes.position).toBe(pos);
    expect(cutter([{ w: 3, p: [[0, 0, 0], [40, 0, 4]] }, { w: 4, p: [[0, 0, 0], [40, 0, -4]] }]).count).toBe(0);
  });

  test('decks.json está al día con las teselas (si falla: python tools/decks_index.py)', () => {
    const dir = 'public/world/tiles', all: DeckLine[] = [];
    for (const f of readdirSync(dir)) if (/^-?\d+_-?\d+\.json$/.test(f)) for (const d of (JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')).decks ?? []) as DeckLine[]) if (drivable(d)) all.push(d);
    const key = (d: DeckLine) => JSON.stringify([d.w, d.p]);
    expect((JSON.parse(readFileSync('public/world/decks.json', 'utf8')) as DeckLine[]).map(key).sort()).toEqual(all.map(key).sort());
  });
});

describe('cota real del tablero en una ladera', () => {
  const hill = (_x: number, z: number) => z * 0.06;                            // 6 % de lado, como junto al castillo
  const run = (o: number, side: number, back = false) => {
    const d = new DeckIndex(); d.register('t', [{ w: 10, p: [[0, 0, 0], [60, 0, o], [120, 0, o]] }], hill);
    let y = back ? o : hill(0, side), worst = 0;
    const xs = Array.from({ length: 221 }, (_, i) => (back ? 100 - i * 0.5 : -10 + i * 0.5));
    let px = NaN;
    for (const x of xs) {
      const b = hill(x, side), rel = Number.isNaN(px) ? (back ? o : 0) : y - hill(px, side);
      y = d.groundY(x, side, b, y, false, px, side, rel); px = x;
      if (x > 0.5) worst = Math.max(worst, Math.abs(y - o * Math.min(1, x / 60)));
    }
    return worst;
  };
  test('el coche va a la altura del asfalto dibujado por los dos carriles, al subir y al bajar', () => {
    for (const side of [-3, 0, 3]) for (const o of [6, -6]) for (const back of [false, true]) expect([side, o, back, run(o, side, back) < 0.03]).toEqual([side, o, back, true]);
  });
  test('el tráfico, igual', () => {
    const d = new DeckIndex(); d.register('t', [{ w: 10, p: [[0, 0, 6], [60, 0, 6]] }], hill);
    expect(hill(30, 3) + d.trafficOff(30, 3, 1, 0, hill(30, 3))).toBeCloseTo(6.04, 6);
  });
});

describe('todos los puentes y túneles de la ciudad, con el relieve de verdad', () => {
  setDem(JSON.parse(readFileSync('public/world/dem.json', 'utf8')));
  const decks = fixDecks(levelDecks(JSON.parse(readFileSync('public/world/decks.json', 'utf8')) as DeckLine[], heightAt), heightAt);
  const d = new DeckIndex(); d.register('t', decks, heightAt);

  test('el coche los recorre enteros, en los dos sentidos y por tres carriles, a la altura del asfalto y sin saltos', () => {
    const bad: string[] = [];
    decks.forEach((dk, n) => {
      for (const dir of [1, -1]) for (const lane of [-0.25, 0, 0.25]) {
        const P = dir > 0 ? dk.p : [...dk.p].reverse();
        const N = P.map((_, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });   // cortes en bisel, como la malla
        let y = NaN, px = NaN, pz = NaN, worst = 0, jump = 0, at = 0;
        for (let i = 0; i < P.length - 1; i++) {
          const [ax, az, ao] = P[i], [bx, bz, bo] = P[i + 1], L = Math.hypot(bx - ax, bz - az), ya = heightAt(ax, az) + ao, yb = heightAt(bx, bz) + bo;
          if (L < 0.05) continue;
          for (let s = 0; s < L; s += 0.4) {                                 // 24 m/s a 60 imágenes por segundo
            const t = s / L, x = ax + (bx - ax) * t + (N[i][0] * (1 - t) + N[i + 1][0] * t) * lane * dk.w, z = az + (bz - az) * t + (N[i][1] * (1 - t) + N[i + 1][1] * t) * lane * dk.w, b = heightAt(x, z), want = ya + (yb - ya) * t;
            if (Number.isNaN(y)) { y = want; px = x; pz = z; continue; }     // entra a la cota del tablero
            const ny = d.groundY(x, z, b, y, false, px, pz, y - heightAt(px, pz));
            jump = Math.max(jump, Math.abs(ny - y)); y = ny; px = x; pz = z;
            if (Math.abs(ny - want) > worst) { worst = Math.abs(ny - want); at = i; }
          }
        }
        if (worst > 0.15 || jump > 0.3) bad.push(`#${n} (${dk.p[0].slice(0, 2)}) sentido ${dir} carril ${lane}: ${worst.toFixed(2)} m en el tramo ${at}/${P.length} o=${P[at][2]}, salto ${jump.toFixed(2)}`);
      }
    });
    expect(bad).toEqual([]);
  });
});
