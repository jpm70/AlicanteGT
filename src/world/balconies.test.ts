import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { ALWAYS, AT, BARE, BARS, balconyGroups, CLOTHS, codes, DEPTHS, EDGE, FORGED, GLAZED, HIGH, IRONS, levelOf, LOOK, lookOf, NEXT_L, NEXT_R, pack5, SLABS, SOLID, TUBES, type Balconies, type Group, type Plan } from './balconies';
import { balconyChunks } from './balconymesh';
import { BALCONY, BAY, beyond, COMMON, FLOOR, layFronts, TEXELS, type StreetInfo } from './fronts';

const PLANS: Plan[] = ['each', 'alt', 'main', 'pairs', 'all'], yes = () => true;
const random = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const filled = (l: Group[]) => l.flatMap((g) => Array.from({ length: g.m }, (_, i) => g.b + i));

describe('reparto de balcones en la fachada', () => {
  test('dentro de la fachada, sin pisarse y simétricos', () => {
    for (const plan of PLANS) for (let n = 1; n <= 24; n++) for (const l of balconyGroups(plan, n, yes)) {
      const f = filled(l);
      expect(f.length).toBeGreaterThan(0); expect(new Set(f).size).toBe(f.length); expect(Math.min(...f)).toBeGreaterThanOrEqual(0); expect(Math.max(...f)).toBeLessThan(n);
      expect(f.map((b) => n - 1 - b).sort((a, b) => a - b)).toEqual([...f].sort((a, b) => a - b));
      if (plan === 'each' || plan === 'alt' || plan === 'pairs') expect(l.map((g) => `${n - g.b - g.m}:${g.m}:${g.jr}:${g.jl}`).sort()).toEqual(l.map((g) => `${g.b}:${g.m}:${g.jl}:${g.jr}`).sort());
    }
  });
  test('ninguno donde no se puede, ni doblando la esquina', () => {
    const rnd = random(11);
    for (let k = 0; k < 300; k++) {
      const n = 2 + Math.floor(rnd() * 16), free = Array.from({ length: n }, () => rnd() < 0.75), bend = Array.from({ length: n }, () => rnd() < 0.15);
      for (const plan of PLANS) for (const l of balconyGroups(plan, n, (b) => free[b], (b) => bend[b])) for (const g of l) for (let i = g.b; i < g.b + g.m; i++) { expect(free[i]).toBe(true); if (i > g.b) expect(bend[i]).toBe(false); }
    }
  });
  test('una terraza corrida se parte en viviendas que lindan por los dos lados', () => {
    const [l] = balconyGroups('all', 13, yes);
    expect(l.length).toBe(3); expect(l[0].jl).toBe(false); expect(l[2].jr).toBe(false);
    for (let i = 1; i < l.length; i++) { expect(l[i].b).toBe(l[i - 1].b + l[i - 1].m); expect(l[i].jl && l[i - 1].jr).toBe(true); }
  });
  test('la planta principal corrida lleva sueltos encima', () => {
    const [first, rest] = balconyGroups('main', 5, yes);
    expect(filled(first)).toEqual([0, 1, 2, 3, 4]); expect(rest.every((g) => g.m === 1)).toBe(true); expect(rest.length).toBe(5);
  });
});

describe('aspecto de cada edificio', () => {
  test('el mismo azar da lo mismo, y todo lo que elige existe', () => {
    for (let style = 0; style < 11; style++) for (let s = 1; s < 60; s++) {
      const l = lookOf(style, 6, random(s * 7919));
      expect(lookOf(style, 6, random(s * 7919))).toEqual(l);
      if (!l) continue;
      expect(PLANS).toContain(l.plan); expect([BARS, FORGED, GLAZED, SOLID, TUBES]).toContain(l.rail);
      for (const [v, list] of [[l.iron, IRONS], [l.slab, SLABS], [l.depth, DEPTHS], [l.cloth, CLOTHS]] as [number, readonly unknown[]][]) { expect(Number.isInteger(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(list.length); }
    }
  });
  test('en una casa baja no hay', () => { for (let style = 0; style < 11; style++) for (let s = 1; s < 20; s++) expect(lookOf(style, 1, random(s * 101))).toBeNull(); });
  test('la ficha que lee la fachada cuadra con el reparto', () => {
    const [first, rest] = balconyGroups('main', 9, yes), c = codes(9, first, rest), bits = (b: number, k: number) => (k < 1.5 ? c[b] : c[b] >> 3) & 7;
    for (const [k, l] of [[1, first], [2, rest]] as [number, Group[]][]) for (let b = 0; b < 9; b++) {
      const g = l.find((q) => b >= q.b && b < q.b + q.m);
      expect(bits(b, k)).toBe(!g ? 0 : 1 | (b > g.b || g.jl ? 2 : 0) | (b < g.b + g.m - 1 || g.jr ? 4 : 0));
    }
    const look = lookOf(0, 5, random(5))!, t = pack5(c[0], 5, look, 0.8);
    expect(t.every((v) => v >= 0 && v < 256 && Number.isInteger(v))).toBe(true); expect(t[3] % 8).toBe(look.depth); expect(Math.floor(t[3] / 8) * EDGE).toBeCloseTo(0.8, 5);
  });
});

const unit = { x: 1, y: 1, z: 1 }, zero = { x: 0, y: 0, z: 0 };
/** Paredes sueltas (de a a b, mirando hacia el lado izquierdo del recorrido con z hacia abajo), como las del generador. */
function walls(list: [ax: number, az: number, bx: number, bz: number, floors: number, style: number][]) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const [ax, az, bx, bz, floors, style] of list) {
    const o = pos.length / 3, L = Math.hypot(bx - ax, bz - az), u0 = Math.fround(style * 1000), u1 = Math.fround(style * 1000 + L / BAY);
    pos.push(ax, -0.4, az, bx, -0.4, bz, bx, floors * FLOOR, bz, ax, floors * FLOOR, az); uv.push(u0, -0.4 / FLOOR, u1, -0.4 / FLOOR, u1, floors, u0, floors); idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx);
  return g;
}
const info = (o: Partial<StreetInfo> = {}): StreetInfo => ({ street: (_, z) => z > 0, ground: () => 0, portals: [], signs: [], ...o });
/** Un bloque de 24 × 12 m en x0 cuya cara sur (z = 0) da a la calle. */
const block = (x0: number, floors = 6, style = 0): Parameters<typeof walls>[0] => [[x0, 0, x0 + 24, 0, floors, style], [x0 + 24, 0, x0 + 24, -12, floors, style], [x0 + 24, -12, x0, -12, floors, style], [x0, -12, x0, 0, floors, style]];
const each = (b: Balconies) => Array.from({ length: b.at.length / AT }, (_, i) => { const [x, y, z, nx, nz, w, d, h] = b.at.slice(i * AT, i * AT + AT); return { x, y, z, nx, nz, w, d, h, look: b.look.slice(i * LOOK, i * LOOK + LOOK) }; });

describe('balcones colocados', () => {
  test('en la fachada de la calle, mirando hacia ella y a la altura de su planta; ninguno en los patios', async () => {
    for (let x0 = 0; x0 < 400; x0 += 40) {
      const l = each((await layFronts(walls(block(x0)), unit, zero, info())).balconies);
      expect(l.length).toBeGreaterThan(4);
      for (const b of l) {
        expect(b.z).toBeCloseTo(0, 4); expect(b.nx).toBeCloseTo(0, 5); expect(b.nz).toBeCloseTo(1, 5);                  // desde la calle, su izquierda es la x menor
        expect(b.x).toBeGreaterThanOrEqual(x0); expect(b.x + b.w).toBeLessThanOrEqual(x0 + 24.001); expect(b.h).toBe(HIGH); expect(DEPTHS).toContain(b.d as never);
        const k = (b.y - levelOf(0)) / FLOOR; expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-4); expect(k).toBeGreaterThan(0.9); expect(k).toBeLessThan(5.1);
      }
    }
  });
  test('la ficha de cada tramo dice en qué plantas hay, y la marca va en los vértices', async () => {
    const g = walls(block(0)), f = await layFronts(g, unit, zero, info()), a = g.attributes.aBay.array, s = 0, n = a[s * 4 + 1] >> 5, bw = (a[s * 4 + 2] & (BALCONY - 1)) / 1000;
    expect(a[s * 4 + 2]).toBeGreaterThanOrEqual(BALCONY); expect(n * bw).toBeCloseTo(24, 1); expect(a[4 * 4 + 2]).toBeLessThan(BALCONY);
    const l = each(f.balconies), row = (k: number) => new Set(l.filter((b) => Math.round((b.y - levelOf(0)) / FLOOR) === k).flatMap((b) => Array.from({ length: n }, (_, i) => i).filter((i) => (i + 0.5) * bw > b.x && (i + 0.5) * bw < b.x + b.w)));
    for (let i = 0; i < n; i++) { const t = f.bays[((a[s * 4] + i) * TEXELS + 4) * 4]; expect((t & 1) === 1).toBe(row(1).has(i)); expect(((t >> 3) & 1) === 1).toBe(row(2).has(i)); }
  });
  test('sin balcones, la ficha queda limpia', async () => {
    const g = walls(block(0)), f = await layFronts(g, unit, zero, info({ balconies: false })), a = g.attributes.aBay.array;
    expect(f.balconies.at.length).toBe(0); expect(a[2]).toBeLessThan(BALCONY);
    for (let i = COMMON; i < f.count; i++) expect(f.bays[(i * TEXELS + 4) * 4]).toBe(0);
  });
  test('no caben donde hay otra pared delante, aunque solo asome la esquina', async () => {
    const free = each((await layFronts(walls(block(0)), unit, zero, info())).balconies), near = each((await layFronts(walls([...block(0), [6, 0.4, 6, 9, 6, 0], [14, 9, 14, 0.4, 6, 0]]), unit, zero, info())).balconies).filter((b) => b.nz > 0.9 && b.z < 0.1);
    expect(near.length).toBeLessThan(free.length); expect(near.length).toBeGreaterThan(0);
    for (const b of near) for (const x of [6, 14]) expect(x > b.x && x < b.x + b.w).toBe(false);
  });
  test('un bloque retirado de la calle los lleva si no hay nada en medio', async () => {
    const far = info({ street: (_, z) => z > 20 });
    let open = 0, shut = 0;
    for (let x0 = 0; x0 < 400; x0 += 40) { open += (await layFronts(walls(block(x0)), unit, zero, far)).balconies.at.length; shut += (await layFronts(walls([...block(x0), [x0 + 30, 8, x0 - 6, 8, 6, 0]]), unit, zero, far)).balconies.at.length; }
    expect(open).toBeGreaterThan(0); expect(shut).toBe(0);
  });
  test('más allá del borde de la tesela mandan las calles, que siguen al otro lado', () => {
    const lane = beyond((x) => x > 50, [[5, [[-40, 30], [20, 30]]], [4, [[500, 500], [600, 600]]]], 0, 0, 100, 100);
    expect(lane(60, 10)).toBe(true); expect(lane(10, 30)).toBe(false);                                                    // dentro, lo que diga la rejilla
    expect(lane(-10, 33)).toBe(true); expect(lane(-10, 36)).toBe(false); expect(lane(-10, 80)).toBe(false); expect(lane(110, 50)).toBe(false);
  });
});

describe('balcones dibujados', () => {
  const rnd = random(77), N = 400, b: Balconies = { at: [], look: [] };
  for (let i = 0; i < N; i++) {
    const a = rnd() * 6.283, always = i % 40 === 0;
    b.at.push(1000 + rnd() * 1000, 3 + rnd() * 20, -2000 + rnd() * 1000, Math.sin(a), Math.cos(a), 1.5 + rnd() * 8, 0.4 + rnd(), 1); b.look.push(always ? FORGED : i % 5, 0, i % 4, (always ? BARE | ALWAYS : 0) | (i % 7 ? 0 : NEXT_L) | (i % 11 ? 0 : NEXT_R), i & 255, 200, 190, 180);
  }
  const chunks = balconyChunks(b, 1000, -2000, 1000), count = (g: THREE.BufferGeometry | null) => (g ? (g as THREE.InstancedBufferGeometry).instanceCount : 0);
  test('cada balcón sale una vez, con losa si no la trae el edificio y con barandilla si no es de obra', () => {
    const solid = Array.from({ length: N }, (_, i) => b.look[i * LOOK]).filter((v) => v === SOLID).length, bare = N / 40;
    expect(chunks.reduce((s, c) => s + count(c.work), 0)).toBe(N - bare); expect(chunks.reduce((s, c) => s + count(c.rail), 0)).toBe(N - solid);
    expect(chunks.filter((c) => c.always).length).toBe(1); expect(count(chunks.find((c) => c.always)!.rail)).toBe(bare); expect(chunks.find((c) => c.always)!.work).toBeNull();
  });
  test('los datos de cada trozo empiezan en su sitio, y su esfera los abarca', () => {
    const seen = new Set<string>();
    for (const c of chunks) for (const g of [c.work, c.rail]) {
      if (!g) continue;
      const p = g.attributes.iPos as THREE.InterleavedBufferAttribute, s = g.attributes.iSize as THREE.InterleavedBufferAttribute, l = g.attributes.iLook as THREE.InterleavedBufferAttribute, start = p.offset / p.data.stride;
      expect(l.offset / l.data.stride).toBe(start); expect(s.offset - p.offset).toBe(4); expect(start + count(g)).toBeLessThanOrEqual(N); expect(p.data.array.length).toBe(N * 8);
      for (let i = 0; i < count(g); i++) {
        const o = p.offset + i * 8, at = p.data.array, look = l.data.array[l.offset + i * LOOK], marks = l.data.array[l.offset + i * LOOK + 3];
        expect(g === c.rail ? look !== SOLID : !(marks & BARE)).toBe(true); expect(((marks & ALWAYS) !== 0) === c.always).toBe(true);
        for (const w of [0, at[o + 4]]) expect(c.sphere.containsPoint(new THREE.Vector3(at[o] + Math.cos(at[o + 3]) * w, at[o + 1], at[o + 2] - Math.sin(at[o + 3]) * w))).toBe(true);
        seen.add(`${at[o].toFixed(2)},${at[o + 1].toFixed(2)},${at[o + 2].toFixed(2)}`);
      }
    }
    expect(seen.size).toBe(N);
  });
  test('sin balcones no hay nada que dibujar', () => expect(balconyChunks({ at: [], look: [] }, 0, 0, 1000)).toEqual([]));
});
