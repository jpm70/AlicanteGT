import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { CollisionWorld, type BuildingCollider } from './collision';
import { stepDodge } from './dodge';
import { Pedestrians } from './pedestrians';
import { frame, offset, Posts, postsOf, Sidewalks, strips } from './sidewalks';
import type { Traffic, Way } from './traffic';

/** Vía de 8 m de ancho por los puntos dados. */
const way = (id: number, pts: [number, number][], w = 8): Way => { const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return { id, cls: 'residential', ow: 0, w, pts, cum, len: cum[cum.length - 1], tiles: new Set<string>() } as Way; };
const box = (id: number, h: number, x0: number, z0: number, x1: number, z1: number): BuildingCollider => ({ id, h, p: [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]] });
const ring = (id: number, h: number, x: number, z: number, r: number): BuildingCollider => ({ id, h, p: Array.from({ length: 9 }, (_, i): [number, number] => [x + r * Math.cos((i * Math.PI) / 4), z + r * Math.sin((i * Math.PI) / 4)]) });

/**
 * Barrio: calles de 8 m cada 60 m, aceras de 3 m y una manzana de edificios en cada hueco, con un árbol cada 9 m junto al bordillo y una farola en medio de la acera cada 18. Las aceras van en celdas de 2 m que no
 * coinciden con las calles, como en la ciudad, y no saben nada de los edificios.
 */
const O = 500.7, N = 2;
function district() {
  const ways: Way[] = [], obstacles: BuildingCollider[] = [], lamps: number[][] = [], near = (v: number) => Math.abs(v - O - 60 * Math.round((v - O) / 60));
  for (let k = -N; k <= N; k++) for (const along of [true, false]) {
    const at = (s: number, e: number): [number, number] => (along ? [O + s, O + k * 60 + e] : [O + k * 60 + e, O + s]);
    ways.push(way(ways.length + 1, Array.from({ length: 6 * N + 1 }, (_, i) => at((i - 3 * N) * 20, 0))));
    for (const side of [1, -1]) for (let s = -60 * N + 11; s < 60 * N; s += 9) { if (near(O + s) < 8) continue; const [x, z] = at(s, side * 4.9); obstacles.push(ring(0, 4, x, z, 0.4)); if (Math.round(s / 9) % 2) lamps.push([...at(s + 4, side * 5.6), 0]); }
  }
  for (let i = -N; i < N; i++) for (let j = -N; j < N; j++) obstacles.push(box(9, 20, O + i * 60 + 7, O + j * 60 + 7, O + i * 60 + 53, O + j * 60 + 53));
  const world = new CollisionWorld(); world.addTile('0_0', obstacles, null);
  const road = (x: number, z: number) => near(x) < 4 || near(z) < 4, ok = (x: number, z: number) => !road(2 * Math.floor(x / 2) + 1, 2 * Math.floor(z / 2) + 1), walls = (a: number, b: number, c: number, d: number) => world.walls(a, b, c, d);
  return { ways, ok, walls, road, posts: postsOf(obstacles, lamps), inside: (x: number, z: number) => walls(x, z, x + 0.01, z).length > 0, traffic: { graph: () => ({ ways, ends: new Map() }), carWithin: () => false } as unknown as Traffic };
}
interface Walker { x: number; z: number; fx: number; fz: number; v: number; way: Way; lead?: Walker; cw?: object }
const people = (p: Pedestrians) => (p as unknown as { peds: Walker[] }).peds;

const random = Math.random;
beforeAll(() => { let s = 7; Math.random = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; });
afterAll(() => { Math.random = random; });

describe('aceras', () => {
  const line = way(1, [[0, 0], [100, 0]]);
  test('por fuera de un quiebro nadie da un salto: el eje va girando', () => {
    const w = way(1, [[0, 0], [30, 0], [30, 30], [60, 40]]); let was = frame(w, 0);
    for (let s = 0.05; s < w.len; s += 0.05) { const f = frame(w, s); expect(Math.hypot(f.x - f.dz * 6 - was.x + was.dz * 6, f.z + f.dx * 6 - was.z - was.dx * 6)).toBeLessThan(0.25); expect(Math.hypot(f.dx, f.dz)).toBeCloseTo(1, 6); was = f; }
  });
  test('el tramo va del bordillo al final de la acera, o a la fachada si está antes', () => {
    const ok = (_: number, z: number) => Math.abs(z) > 4 && Math.abs(z) < 8, [right, left] = strips(line, ok); expect(right.to - right.from).toBeGreaterThan(95); expect(right.side).toBe(1); expect(left.side).toBe(-1);
    expect(offset(right, 50, -1)).toBeGreaterThan(4.3); expect(offset(right, 50, 1)).toBeLessThan(7.8); expect(offset(right, 50, 1)).toBeGreaterThan(7);
    const world = new CollisionWorld(); world.addTile('0_0', [box(5, 12, 40, 6, 70, 30)], null); const [wall] = strips(line, ok, (a, b, c, d) => world.walls(a, b, c, d));
    for (let s = 41; s < 69.5; s += 0.5) expect(offset(wall, s, 1)).toBeLessThan(5.75); expect(offset(wall, 38, 1)).toBeLessThan(6.2); expect(offset(wall, 20, 1)).toBeGreaterThan(7);
  });
  test('por menos de medio metro no anda nadie, y donde la acera sigue por otro sitio se acaba el tramo', () => {
    const world = new CollisionWorld(); world.addTile('0_0', [box(5, 12, 40, 4.4, 60, 30)], null); const all = strips(line, (_, z) => z > 4 && z < 8, (a, b, c, d) => world.walls(a, b, c, d));
    expect(all.length).toBe(2); expect(all[0].to).toBeLessThan(41); expect(all[1].from).toBeGreaterThan(59);
    const jump = strips(line, (x, z) => (x < 50 ? z > 4 && z < 6 : z > 9 && z < 11)); expect(jump.length).toBe(2); expect(jump[0].to).toBe(49); expect(jump[1].from).toBeLessThan(55); expect(offset(jump[1], jump[1].from, 0)).toBeGreaterThan(9);
    const gap = strips(line, (x, z) => (x < 50 || x > 52 ? z > 4 && z < 8 : z > 9 && z < 14)); expect(gap.map((t) => [t.from, t.to])).toEqual([[0, 100]]);   // si solo le faltan un par de metros, sigue por donde iba
  });
  test('con una fila de árboles junto al bordillo se anda por dentro, en línea recta', () => {
    const posts = new Posts(); posts.add('t', Array.from({ length: 12 }, (_, i) => [4 + i * 8.4, 5, 0.4])); const [st] = strips(line, (_, z) => z > 4 && z < 8, () => [], posts);
    for (let s = 5; s < 95; s++) { expect(offset(st, s, -1)).toBeGreaterThan(5.7); expect(Math.abs(offset(st, s + 1, 0) - offset(st, s, 0))).toBeLessThan(0.05); }
  });
  test('en la esquina se sigue por la otra calle, sin cruzar la calzada ni la manzana', () => {
    const { ways, ok, walls, road, inside } = district(), walks = new Sidewalks(ok, walls, new Posts(), () => ways); let corners = 0;
    walks.ahead(O, O, 1e6);
    for (const w of ways) for (const st of walks.of(w)) for (const dir of [1, -1] as const) {
      const s = dir > 0 ? st.to - 1 : st.from + 1, f = frame(w, s), e = offset(st, s, 0), x = f.x - f.dz * st.side * e, z = f.z + f.dx * st.side * e; if (Math.max(Math.abs(x - O), Math.abs(z - O)) > 60 * N - 20) continue;
      const all = walks.next(st, s, x, z, f.dx * dir, f.dz * dir, 0)!; expect(all.length).toBeGreaterThan(0); corners++;
      for (const t of all) for (let k = 0; k <= 20; k++) { const a = x + ((t.x - x) * k) / 20, b = z + ((t.z - z) * k) / 20; expect(road(a, b)).toBe(false); expect(inside(a, b)).toBe(false); }
    }
    expect(corners).toBeGreaterThan(40);
  });
});

describe('lo que hay plantado en las aceras', () => {
  test('troncos y mobiliario se rodean; lo alargado, en varios círculos; edificios, coches y mar no', () => {
    const list = postsOf([ring(0, 4, 10, 10, 0.4), box(-7, 1.5, 20, 20, 23.2, 21.5), box(7, 12, 0, 0, 9, 9), box(0, 1.5, 30, 30, 34, 32), box(-1, 0, 0, 0, 150, 150)], [[1, 2, 0]]);
    expect(list.length).toBe(4); expect(list[0]).toEqual([1, 2, 0.12]); expect(list[1][0]).toBeCloseTo(10, 6); expect(list[1][2]).toBeCloseTo(0.4, 6);
    expect(list.slice(2).map(([x, z, r]) => [+x.toFixed(2), z, r])).toEqual([[20.75, 20.75, 0.75], [22.45, 20.75, 0.75]]);
  });
  test('se aparta lo justo, por el lado más corto, y vuelve a su línea', () => {
    const posts = new Posts(), who = { round: 0, rx: 0, rz: 0, kx: 0, kz: 0 }; posts.add('t', [[0, 0.2, 0.4]]); const at = (x: number) => posts.aside(x, 0, 1, 0, () => true, who);
    expect(at(-6)).toBe(0); expect(at(0)).toBeCloseTo(-0.54, 2); expect(at(-1.4)).toBeGreaterThan(-0.4); expect(at(6)).toBe(0);
    expect(posts.aside(0, 0, 1, 0, (_, z) => z > -0.1, { ...who, round: 0 })).toBeCloseTo(0.94, 2);                         // por ese lado no se puede: por el otro
    posts.remove('t'); expect(at(0)).toBe(0);
  });
  test('dos que vienen de frente se reparten el hueco', () => {
    const posts = new Posts(), one = { round: 0, rx: 0, rz: 0, kx: 0, kz: 0 }, two = { ...one }; let a = 0, b = 0;
    for (let d = 5; d > 0; d -= 0.1) { a = posts.aside(0, 0, 1, 0, () => true, one, [{ a: d, l: 0.05 - b, c: 0.74 }]); one.kz = a; b = posts.aside(d, 0.05, -1, 0, () => true, two, [{ a: d, l: 0.05 - a, c: 0.74 }]); two.kz = -b; }
    expect(Math.abs(a + b - 0.05)).toBeGreaterThan(0.6); expect(Math.sign(a)).toBe(Math.sign(b)); expect(Math.max(Math.abs(a), Math.abs(b))).toBeLessThan(0.65);
  });
  test('por no rozarse con alguien nadie baja de la acera ni da la vuelta a un árbol', () => {
    const posts = new Posts(); posts.add('t', [[0, 0.9, 0.4]]);
    for (const l of [-0.3, 0, 0.3]) { const at = posts.aside(0, 0, 1, 0, (_, z) => z > -0.3, { round: 0, rx: 0, rz: 0, kx: 0, kz: 0 }, [{ a: 0.3, l, c: 0.74 }]); expect(at).toBeGreaterThan(-0.31); expect(at).toBeLessThan(0.2); }
  });
});

describe('la gente por la acera', () => {
  test('nadie salta, ni gira de golpe, ni atraviesa árboles, farolas o fachadas, ni pisa la calzada; y doblan las esquinas', () => {
    const c = district(), p = new Pedestrians(new THREE.Scene(), c.traffic, c.ok, null, c.walls); p.addPosts('0_0', c.posts);
    const last = new Map<Walker, Walker & { t: number }>(), corners = new Set<Walker>(), hits = new Set<string>(); let steps = 0, off = 0, apart = 0;
    for (let t = 0; t < 30 * 60; t++) {
      p.update(1 / 30, O + 90, O + 30, 0, 0, 1);                                                      // el coche, dentro de una manzana
      for (const q of people(p)) {
        const was = last.get(q); steps++;
        if (was && was.t === t - 1) { expect(Math.hypot(q.x - was.x, q.z - was.z)).toBeLessThan(0.16); expect(Math.abs(Math.atan2(was.fx * q.fz - was.fz * q.fx, was.fx * q.fx + was.fz * q.fz))).toBeLessThan(0.24); if (was.way !== q.way) corners.add(q); }
        last.set(q, { ...q, t }); if (c.road(q.x, q.z) || c.inside(q.x, q.z)) off++; if (q.lead) apart = Math.max(apart, Math.hypot(q.x - q.lead.x, q.z - q.lead.z));
        for (const [x, z, r] of c.posts) if (Math.abs(x - q.x) < 1 && Math.hypot(x - q.x, z - q.z) < r + 0.1) hits.add(`${x} ${z} ${people(p).indexOf(q)}`);
      }
    }
    expect(people(p).length).toBeGreaterThan(50); expect(corners.size).toBeGreaterThan(15); expect(hits.size).toBeLessThan(3); expect(off / steps).toBeLessThan(0.002); expect(apart).toBeLessThan(3);
  });
  test('en una acera estrecha hay menos gente que en una ancha', () => {
    const count = (wide: number) => { const w = way(1, [[0, 0], [200, 0]]), p = new Pedestrians(new THREE.Scene(), { graph: () => ({ ways: [w], ends: new Map() }), carWithin: () => false } as unknown as Traffic, (_, z) => Math.abs(z) > 4 && Math.abs(z) < 4 + wide); for (let t = 0; t < 90; t++) p.update(1 / 30, 100, 60, 0, 0, 1); return people(p).length; };
    expect(count(1.6)).toBeGreaterThan(8); expect(count(1.6)).toBeLessThan(count(4) * 0.7);
  });
  test('se aparta del coche a tiempo y sin saltos', () => {
    for (const v of [5, 12, 20]) for (const side of [0.1, 0.6]) {
      const d = { ox: 0, oz: 0 }; let was = 0, near = 9;
      for (let z = 30; z > -4; z -= v / 60) { stepDodge(d, side, 0, 0, z, 0, -1, v, 1 / 60); expect(Math.hypot(d.ox, d.oz) - was).toBeLessThan(0.101); was = Math.hypot(d.ox, d.oz); if (Math.abs(z) < 2.2) near = Math.min(near, side + d.ox); }
      expect(near).toBeGreaterThan(1.05);
    }
  });
});
