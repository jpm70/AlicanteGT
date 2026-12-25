import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { explanadaRows, onExplanada, palmKinds, plantExplanada } from './palmkinds';

const DIR = `${import.meta.dir}/../../public/world/tiles/`, TILE = 1000;
type Tile = { tile: [number, number]; trees: number[][]; streets: [string, number[][]][]; obstacles: { id: number; h: number; p: [number, number][] }[] };
const load = (f: string) => JSON.parse(readFileSync(DIR + f, 'utf8')) as Tile;
const wild = (t: Tile) => t.trees.filter((q) => q[2] === 1) as [number, number, number, number?][];

describe('qué palmera hay en cada sitio', () => {
  test('cada calle lleva una sola especie en toda la ciudad, y las de las fotos, la suya', () => {
    const seen = new Map<string, Set<string>>(), n = { date: 0, canary: 0, fan: 0 }; let low = 99, high = 0;
    for (const f of readdirSync(DIR).filter((q) => q.endsWith('.json'))) {
      const t = load(f), palms = wild(t), kinds = palmKinds(palms, t.streets); expect(kinds.length).toBe(palms.length);
      const near = palms.map(() => new Set<string>());                                                                                         // calles con nombre a menos de 22 m de cada una
      for (const [name, line] of t.streets) {
        const xs = line.map((q) => q[0]), zs = line.map((q) => q[1]), x0 = Math.min(...xs) - 22, x1 = Math.max(...xs) + 22, z0 = Math.min(...zs) - 22, z1 = Math.max(...zs) + 22;
        palms.forEach(([x, z], k) => { if (x < x0 || x > x1 || z < z0 || z > z1) return; for (let i = 0; i + 1 < line.length; i++) { const [a, b] = line[i], u = line[i + 1][0] - a, v = line[i + 1][1] - b, q = Math.max(0, Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v || 1))); if (Math.hypot(a + u * q - x, b + v * q - z) < 22) { near[k].add(name); break; } } });
      }
      palms.forEach(([x, z, , date], k) => { if (date || near[k].size !== 1 || (x > -360 && x < 140 && z > -145 && z < 150)) return; const [name] = near[k]; if (!seen.has(name)) seen.set(name, new Set()); seen.get(name)!.add(kinds[k].kind); });      // las que solo tienen una calle al lado; la Explanada y el puerto, aparte
      for (const { kind, h } of kinds) { n[kind]++; low = Math.min(low, h); high = Math.max(high, h); }
    }
    for (const [name, kinds] of seen) if (kinds.size > 1) throw new Error(`${name}: ${[...kinds]}`);
    const all = n.date + n.canary + n.fan; expect(all).toBeGreaterThan(30000); expect(n.date / all).toBeGreaterThan(0.35); expect(n.fan / all).toBeGreaterThan(0.2); expect(n.canary / all).toBeGreaterThan(0.08); expect(low).toBeGreaterThan(3.8); expect(high).toBeLessThan(15.6);
    const one = (street: string) => palmKinds([[0, 3, 1]], [[street, [[-50, 0], [50, 0]]]])[0].kind;
    for (const s of ['Avenida Alfonso El Sabio', 'Avenida de la Estación', 'Plaza Puerta del Mar']) expect(one(s)).toBe('date');
    for (const s of ['Paseo de los Mártires de la Libertad', 'Avenida de Loring', 'Avenida de Elche']) expect(one(s)).toBe('fan');
    expect(one('Paseo de Gómiz')).toBe('canary');
  });
  test('las datileras altas de la calle San Vicente lo siguen siendo aunque tengan otra calle más cerca', () => {
    const [p] = palmKinds([[0, 3, 1, 1]], [['Paseo de Gómiz', [[-50, 0], [50, 0]]]]); expect(p.kind).toBe('date'); expect(p.h).toBeGreaterThan(11);
  });
});

describe('la Explanada', () => {
  const rows = explanadaRows();
  test('cuatro filas, con el pasillo central libre y sin tocar los quioscos ni la Concha', () => {
    expect(rows.length).toBeGreaterThan(310); expect(rows.length).toBeLessThan(366);
    const mid = rows.filter(([x, z]) => { const [a, b] = onExplanada(0, 0), s = (x - a) * 0.88794 - (z - b) * 0.45979; return s > 60 && s < 140; }).map(([x, z]) => { const [a, b] = onExplanada(0, 0); return (x - a) * 0.45979 + (z - b) * 0.88794; }).sort((p, q) => p - q);
    const lanes = mid.filter((o, i) => !i || o - mid[i - 1] > 2); expect(lanes.length).toBe(4); expect(lanes[2] - lanes[1]).toBeGreaterThan(5.5);
    for (let i = 0; i < rows.length; i++) for (let j = 0; j < i; j++) if (Math.hypot(rows[i][0] - rows[j][0], rows[i][1] - rows[j][1]) < 3.4) throw new Error(`dos palmeras juntas: ${rows[i]} y ${rows[j]}`);
    for (const [s, o, r] of [[160, 3.8, 3.7], [380.3, 4.1, 3.7]]) { const [x, z] = onExplanada(s, o); for (const p of rows) expect(Math.hypot(p[0] - x, p[1] - z)).toBeGreaterThan(r); }
  });
  test('cada palmera sale una sola vez, con su choque; lo demás de la zona no se toca', () => {
    let planted = 0;
    for (const f of ['-1_0.json', '-1_-1.json', '0_-1.json']) {
      const old = load(f), now = load(f), [tx, tz] = f.replace('.json', '').split('_').map(Number); plantExplanada(now, tx * TILE, tz * TILE, TILE);
      const before = new Set(old.trees.map((t) => t.join())), fresh = now.trees.filter((t) => !before.has(t.join())), gone = old.trees.length - (now.trees.length - fresh.length); planted += fresh.length;
      expect(fresh.length).toBeGreaterThan(40); expect(gone).toBeGreaterThan(40); expect(now.trees.filter((t) => t[2] !== 1).length).toBe(old.trees.filter((t) => t[2] !== 1).length);
      expect(now.obstacles.length - fresh.length).toBe(old.obstacles.length - gone);                                                         // un choque menos por cada una que se quita y uno más por cada una que se pone
      for (const [x, z] of fresh) { expect(x >= tx * TILE && x < (tx + 1) * TILE && z >= tz * TILE && z < (tz + 1) * TILE).toBe(true); expect(now.obstacles.some((o) => o.p.length === 9 && Math.abs(o.p[0][0] - x) < 0.41 && Math.abs(o.p[0][1] - z) < 0.41)).toBe(true); }
      const lamps = (old as unknown as { lamps: number[][] }).lamps; for (const [x, z] of fresh) for (const l of lamps) if (Math.hypot(l[0] - x, l[1] - z) < 0.8) throw new Error(`palmera sobre una farola en ${x}, ${z}`);
    }
    expect(planted).toBe(rows.length);
    const far = load('4_-3.json'), same = JSON.stringify(far); plantExplanada(far, 4000, -3000, TILE); expect(JSON.stringify(far)).toBe(same);
  });
});
