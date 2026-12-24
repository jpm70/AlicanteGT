import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { awningGeometry, bayTexture, BALCONY, BAND_H, BAY, CIVIC, COMMON, coverOf, FLOOR, GLASS_DOOR, glassTop, glowGeometry, layFronts, moveSigns, Near, PER_ROW, PLAIN, readSigns, roomOf, ROOMS, SHOP, SHUT, SINK, TEXELS, VACANT, WALK, type Fronts, type ShopSign, type StreetInfo } from './fronts';
import names from './shopnames.json';

describe('buscador de puntos', () => {
  test('encuentra lo mismo que mirando uno a uno, y nada si no hay puntos', () => {
    const rnd = (() => { let a = 7; return () => (a = (a * 16807) % 2147483647) / 2147483647; })(), pts = Array.from({ length: 800 }, () => rnd() * 90 - 45), near = new Near(pts);
    for (let k = 0; k < 40; k++) {
      const x = rnd() * 110 - 55, z = rnd() * 110 - 55, r = 0.5 + rnd() * 9, got: number[] = [], all: number[] = [];
      near.each(x, z, r, (i) => got.push(i)); for (let i = 0; i < 400; i++) if (Math.hypot(pts[i * 2] - x, pts[i * 2 + 1] - z) <= r) all.push(i);
      expect(got.sort((a, b) => a - b)).toEqual(all);
    }
    new Near([]).each(0, 0, 50, () => { throw new Error('no debería haber nada'); });
  });
});

const unit = { x: 1, y: 1, z: 1 }, zero = { x: 0, y: 0, z: 0 };
type P = [number, number];
/** Edificio como los del generador: cuatro esquinas propias por cara, la u seguida por todo el contorno (tramos de 3,2 m, estilo × 1000) y la v en plantas; la pared baja 0,4 m por debajo de la planta baja. Contorno en sentido horario visto desde arriba con z hacia abajo: las caras miran hacia fuera. */
function house(ring: P[], y0 = 0, floors = 5, style = 3) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let s = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), o = pos.length / 3, u0 = Math.fround(style * 1000 + s / BAY), u1 = Math.fround(style * 1000 + (s + L) / BAY);
    pos.push(a[0], y0 - 0.4, a[1], b[0], y0 - 0.4, b[1], b[0], y0 + floors * FLOOR, b[1], a[0], y0 + floors * FLOOR, a[1]);
    uv.push(u0, -0.4 / FLOOR, u1, -0.4 / FLOOR, u1, floors, u0, floors);
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3); s += L;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx);
  return g;
}
const box = (w: number, d: number): P[] => [[0, 0], [0, -d], [w, -d], [w, 0]].reverse() as P[];      // la cara sur (z = 0) mira hacia +z
const info = (o: Partial<StreetInfo> = {}): StreetInfo => ({ street: () => true, ground: () => 0, portals: [], signs: [], ...o });
const sign = (x: number, z: number, room: string, w = 3, y = 3.4): ShopSign => ({ x, y, z, w, room: ROOMS.indexOf(room as never), verts: [] });
interface Tramo { kind: number; pos: number; len: number; room: number; name: number; drop: number; night: number }
const bay = (f: Fronts, i: number): Tramo => { const o = i * TEXELS * 4, b = f.bays; return { kind: b[o], pos: b[o + 1] & 3, len: ((b[o + 1] >> 2) & 3) + 1, night: (b[o + 1] >> 4) & 3, name: b[o + 2], room: b[o + 3], drop: (b[o + 4] * 256 + b[o + 5]) / 200 - 1 }; };
/** Tramos de la fachada a la que pertenece el vértice v, de izquierda a derecha. */
const facade = (g: THREE.BufferGeometry, f: Fronts, v: number) => { const a = g.attributes.aBay.array, n = a[v * 4 + 1] >> 5, first = a[v * 4]; return Array.from({ length: n }, (_, i) => bay(f, first + i)); };
/** Primer vértice de la cara que mira hacia +z en z = 0. */
const south = (g: THREE.BufferGeometry) => { const p = g.attributes.position; for (let i = 0; i < p.count; i += 4) if (Math.abs(p.getZ(i)) < 1e-3 && Math.abs(p.getZ(i + 1)) < 1e-3) return i; return -1; };
const isShop = (b: Tramo) => b.kind >= SHOP && b.kind <= VACANT;

/** Paredes sueltas que miran hacia +z: de x0 a x1, a la altura y1, con su estilo y su primer vértice. */
const wall = (x0: number, x1: number, z: number, y1: number, u: number, o: number) => ({ p: [x0, -0.4, z, x1, -0.4, z, x1, y1, z, x0, y1, z], t: [u, -0.4 / FLOOR, u + (x1 - x0) / BAY, -0.4 / FLOOR, u + (x1 - x0) / BAY, y1 / FLOOR, u, y1 / FLOOR], i: [o, o + 1, o + 2, o, o + 2, o + 3] });
const build = (l: ReturnType<typeof wall>[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(l.flatMap((w) => w.p)), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(l.flatMap((w) => w.t)), 2)); g.setIndex(l.flatMap((w) => w.i)); return g; };

describe('plantas bajas', () => {
  test('cada fachada queda en tramos enteros de esquina a esquina, y la altura de las plantas no cambia', async () => {
    const g = house(box(17, 10.3)), v0 = [...g.attributes.uv.array].filter((_, i) => i % 2);
    const f = await layFronts(g, unit, zero, info());
    const uv = g.attributes.uv, a = g.attributes.aBay.array;
    expect(f.runs).toBe(4); expect([...uv.array].filter((_, i) => i % 2)).toEqual(v0);
    for (let i = 0; i < uv.count; i++) { const n = a[i * 4 + 1] >> 5; expect([0, n]).toContain(uv.getX(i)); expect(a[i * 4 + 1] & 15).toBe(3); }
    const s = south(g); expect(a[s * 4 + 1] >> 5).toBe(5); expect(a[s * 4 + 2] & (BALCONY - 1)).toBe(3400);                     // 17 m: cinco tramos de 3,4
    expect(a[s * 4 + 3]).toBe(Math.floor((2 - 0.4 - WALK) * 100));                                               // el pie, 52 cm por debajo de la acera
  });
  test('la tabla llega a la gráfica con todas sus filas enteras, tenga la zona los tramos que tenga', async () => {
    // 534 casas de 24 tramos: 13.072, lo justo para que antes a la última fila le faltara un trozo (en el juego, la zona de la estación, con 13.090)
    const town = mergeGeometries(Array.from({ length: 534 }, (_, i) => house(box(20, 20)).translate((i % 24) * 60, 0, Math.floor(i / 24) * 60)))!, f = await layFronts(town, unit, zero, info());
    expect(f.count).toBe(COMMON + 534 * 24); expect(f.count).toBeGreaterThan(51 * PER_ROW); expect(f.count * TEXELS * 4).toBeLessThan(1 << 18);
    const { width, height, data } = bayTexture(f).image as { width: number; height: number; data: Uint8Array };
    expect(data.length).toBe(width * height * 4); expect(width * height).toBeGreaterThanOrEqual(f.count * TEXELS);
  });
  test('una fachada partida en dos caras que casi no doblan se reparte como una sola; en una esquina se empieza otra', async () => {
    const g = house([[20, 0], [10, 0.6], [0, 0], [0, -9], [20, -9]]), f = await layFronts(g, unit, zero, info());
    expect(f.runs).toBe(4);
    const a = g.attributes.aBay.array; expect(a[0]).toBe(a[4 * 4]); expect(a[1]).toBe(a[4 * 4 + 1]); expect(a[1] >> 5).toBe(6);
  });
  test('en cuesta, cada local baja hasta su acera y ninguna puerta queda en el aire', async () => {
    const slope = (x: number) => -x * 0.09, g = house(box(48, 12), 0, 6, 1), f = await layFronts(g, unit, zero, info({ ground: slope })), l = facade(g, f, south(g)), bw = 48 / l.length;
    let shops = 0;
    l.forEach((b, i) => { if (!isShop(b) || b.pos) return; shops++; const high = -(slope(i * bw) + WALK); expect(b.drop).toBeCloseTo(high, 1); expect(b.len).toBeLessThanOrEqual(2); });
    expect(shops).toBeGreaterThan(3);
  });
  test('sin calle delante no hay tiendas ni portales', async () => {
    const g = house(box(30, 10)), f = await layFronts(g, unit, zero, info({ street: (_, z) => z > 0 })), a = g.attributes.aBay.array;
    expect(facade(g, f, south(g)).some(isShop)).toBe(true);
    for (let i = 0; i < a.length; i += 4) if (a[i] < COMMON) expect(facade(g, f, i / 4).some((b) => isShop(b) || b.kind < 4)).toBe(false);
    expect(new Set([...a].filter((_, i) => i % 4 === 0 && a[i] < COMMON)).size).toBeGreaterThan(0);
  });
  test('sale siempre lo mismo', async () => {
    const run = async () => { const g = house(box(30, 10)), f = await layFronts(g, unit, zero, info({ signs: [sign(8, 0.14, 'bar')] })); return [...f.bays.slice(COMMON * TEXELS * 4), ...g.attributes.uv.array]; };
    expect(await run()).toEqual(await run());
  });
  test('en un bloque largo hay un portal por escalera, y las viviendas llevan ventanas y no pared ciega', async () => {
    const g = house(box(96, 12), 0, 7, 9), f = await layFronts(g, unit, zero, info()), l = facade(g, f, south(g)), at = l.flatMap((b, i) => (b.kind < 4 ? [i] : []));
    expect(at.length).toBeGreaterThan(1); expect(at.slice(1).every((v, i) => v - at[i] > 7)).toBe(true);
    const homes = l.filter((b) => !isShop(b) && b.kind > 3), blind = homes.filter((b) => b.kind === PLAIN).length;
    expect(blind / homes.length).toBeLessThan(0.3); expect(l.some((b, i) => i > 0 && b.kind === PLAIN && l[i - 1].kind === PLAIN)).toBe(false);
  });
  test('hay variedad: ni un local repetido al lado, ni más de tres tramos seguidos iguales', async () => {
    const seen = new Set<number>();
    for (let k = 0; k < 12; k++) {
      const g = house(box(64, 10).map(([x, z]) => [x + k * 90, z] as P), 0, 6, k % 11), f = await layFronts(g, unit, zero, info({ signs: Array.from({ length: 6 }, (_, i) => sign(k * 90 + i * 2, 12, 'bar')) })), l = facade(g, f, south(g));
      l.forEach((b, i) => { if (b.kind === SHOP) seen.add(b.room); if (i && b.pos === 0 && b.kind === SHOP && l[i - 1].kind === SHOP) expect(b.room).not.toBe(l[i - 1].room); });
    }
    expect(seen.size).toBeGreaterThan(12);
  });
});

describe('comercios reales', () => {
  /** Malla de rótulos: marco (celda 0) y cuadro con su celda, como los del generador. */
  const signs = (l: { x: number; z: number; cell: number; w: number; y?: number }[], cells: number) => {
    const rows = Math.ceil((cells + 1) / 8), pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const s of l) for (const [grow, cell] of [[0.12, 0], [0, s.cell]]) {
      const o = pos.length / 3, w = s.w / 2 + grow, h = (s.w * 60) / 640 + grow, y = s.y ?? 3.4, u = (cell % 8) / 8, v = 1 - Math.floor(cell / 8) / rows, z = s.z - (cell ? 0 : 0.02);
      pos.push(s.x - w, y - h, z, s.x + w, y - h, z, s.x + w, y + h, z, s.x - w, y + h, z); idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      if (cell) uv.push(u, v - 1 / rows, u + 1 / 8, v - 1 / rows, u + 1 / 8, v, u, v); else uv.push(...Array(4).fill([u + 0.0625, v - 0.5 / rows]).flat());
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx);
    return g;
  };
  const span = (g: THREE.BufferGeometry, from: number, n: number, k: 'getX' | 'getY' | 'getZ') => { const v = Array.from({ length: n }, (_, i) => g.attributes.position[k](from + i)); return [Math.min(...v), Math.max(...v)]; };

  test('debajo de cada rótulo está su local, del tipo que es, y el rótulo queda centrado en su franja', async () => {
    const sg = signs([{ x: 9.1, z: 0.14, cell: 1, w: 3 }, { x: 22, z: 0.14, cell: 2, w: 3 }], 3), list = readSigns(sg, unit, zero, 'gb-');
    expect(list.map((s) => ROOMS[s.room])).toEqual(['farmacia', 'restaurante']); expect(list[0].verts.length).toBe(8);
    const g = house(box(32, 10)), f = await layFronts(g, unit, zero, info({ signs: list, ground: () => -0.3 })), l = facade(g, f, south(g)), bw = 32 / l.length;
    moveSigns(sg, unit, zero, list, f.moves);
    expect(f.moves.length).toBe(2);
    list.forEach((s, i) => {
      const [x0, x1] = span(sg, i * 8, 8, 'getX'), [y0, y1] = span(sg, i * 8 + 4, 4, 'getY'), mid = (x0 + x1) / 2, b = l[Math.floor(mid / bw + 0.01)], from = Math.floor(mid / bw + 0.01) - b.pos;
      expect(b.kind).toBe(SHOP); expect(b.room).toBe(s.room); expect(b.name).toBe(255);
      expect(mid).toBeCloseTo((from + b.len / 2) * bw, 3); expect(x0).toBeGreaterThan(from * bw - 0.2); expect(x1).toBeLessThan((from + b.len) * bw + 0.2);
      const drop = 0.3 - WALK, band = -drop + glassTop(drop) + BAND_H / 2; expect(Math.abs((y0 + y1) / 2 - band)).toBeLessThan(0.1);
      expect(Math.abs(mid - s.x)).toBeLessThan(2 * bw);
    });
  });
  test('un rótulo que flotaba a más de un metro de la pared vuelve a ella; el que no tiene pared delante no se toca', async () => {
    const sg = signs([{ x: 9, z: 1.45, cell: 1, w: 3 }, { x: 24, z: 7, cell: 2, w: 3 }], 2), list = readSigns(sg, unit, zero, 'bb'), f = await layFronts(house(box(32, 10)), unit, zero, info({ signs: list }));
    moveSigns(sg, unit, zero, list, f.moves);
    expect(f.moves.map((m) => m.sign)).toEqual([0]); expect(span(sg, 4, 4, 'getZ')[0]).toBeCloseTo(0.14, 2); expect(span(sg, 12, 4, 'getZ')[0]).toBeCloseTo(7, 5);
  });
  test('dos rótulos anchos en locales vecinos de un tramo se encogen y no se pisan', async () => {
    const sg = signs([{ x: 1.6, z: 0.14, cell: 1, w: 3.9 }, { x: 4.8, z: 0.14, cell: 2, w: 3.9 }], 2), list = readSigns(sg, unit, zero, 'ak'), f = await layFronts(house(box(6.4, 10)), unit, zero, info({ signs: list }));
    moveSigns(sg, unit, zero, list, f.moves);
    expect(f.moves.length).toBe(2); expect(span(sg, 0, 8, 'getX')[1]).toBeLessThanOrEqual(span(sg, 8, 8, 'getX')[0] + 0.01);
  });
  test('un edificio público va entero sin tiendas, con la entrada bajo su rótulo', async () => {
    const list = readSigns(signs([{ x: 16, z: 0.14, cell: 1, w: 4 }], 1), unit, zero, 'z'), g = house(box(32, 20)), f = await layFronts(g, unit, zero, info({ signs: list }));
    expect(list[0].room).toBe(CIVIC); expect(f.moves.length + f.awnings.length + f.glows.length).toBe(0);
    for (let v = 0; v < g.attributes.position.count; v += 4) expect(facade(g, f, v).some(isShop)).toBe(false);
    const l = facade(g, f, south(g)); expect(l[Math.floor(16 / (32 / l.length))].kind).toBe(GLASS_DOOR);
  });
  test('detrás de un edificio singular no se ponen tiendas, toldos ni luces', async () => {
    const skin = new THREE.BufferGeometry(); skin.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0.5, 31, -1, 0.5, 31, 20, 0.5, -1, -1, 0.5, 31, 20, 0.5, -1, 20, 0.5]), 3));
    const covered = await coverOf(skin, unit, zero), street = (_: number, z: number) => z > 0;
    expect(covered(10, 0, 0, 1, 0)).toBe(true); expect(covered(10, -10, 0, -1, 0)).toBe(false); expect(covered(10, 0, 0, 1, 30)).toBe(false);
    const f = await layFronts(house(box(30, 10)), unit, zero, info({ street, covered, signs: [sign(10, 0.14, 'bar')] }));
    expect(f.count).toBe(COMMON); expect(f.moves.length + f.awnings.length + f.glows.length).toBe(0);
  });
  test('una pared casi pegada detrás de otra no se dibuja, y el local y el rótulo van en la que se ve', async () => {
    const list = [sign(10, 0.14, 'oficina')], g = build([wall(6, 22, -0.08, 15.5, 1000, 0), wall(0, 48, 0, 15.5, 3000, 4), wall(30, 40, -0.1, 18.6, 5000, 8), wall(0, 30, -3, 15.5, 7000, 12)]);
    const f = await layFronts(g, unit, zero, info({ signs: list })), i = [...g.index!.array];
    expect(f.hidden).toBe(2); expect(new Set(i.slice(0, 6)).size).toBe(1); expect(i.slice(6)).toEqual([4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11, 12, 13, 14, 12, 14, 15]);      // la más alta asoma por arriba y la que está a 3 m se ve: se quedan
    expect(facade(g, f, 4)[Math.floor(f.moves[0].x / 3.2)].room).toBe(ROOMS.indexOf('oficina')); expect(f.moves[0].z).toBeCloseTo(0.14, 4);
    expect(facade(g, f, 8).some(isShop)).toBe(false); expect(facade(g, f, 12).some(isShop)).toBe(true);
    const cross = build([wall(4, 26, 0, 12, 1000, 0), wall(0, 40, 0, 12, 2000, 4)]), P = cross.attributes.position; for (const v of [0, 3]) P.setZ(v, -0.04); for (const v of [1, 2]) P.setZ(v, 0.03);
    expect((await layFronts(cross, unit, zero, info())).hidden).toBe(2); expect(new Set([...cross.index!.array].slice(0, 6)).size).toBe(1);      // en aspa: se queda la larga
    const twin = await layFronts(build([wall(0, 20, 0, 12, 1000, 0), wall(0, 20, 0, 12, 2000, 4)]), unit, zero, info()); expect(twin.hidden).toBe(2);      // dos iguales: queda una
  });
  test('dos paredes que se pisan no compiten: una se da por hundida, siempre la misma, y ninguna se mueve de su sitio', async () => {
    const sink = (g: THREE.BufferGeometry, face: number) => Math.hypot(g.attributes.aSink.getX(face * 4), g.attributes.aSink.getY(face * 4)) * SINK;
    const lay = async (l: ReturnType<typeof wall>[], bend: [number, number][] = []) => { const g = build(l), p = g.attributes.position; for (const [v, z] of bend) p.setZ(v, z); const at = [...p.array], f = await layFronts(g, unit, zero, info()); expect([...p.array]).toEqual(at); expect(f.hidden).toBe(0); return { g, f }; };
    const tower = await lay([wall(0, 30, 0, 3.1, 1000, 0), wall(5, 20, 0, 24.8, 2000, 4)]);                          // torre y zócalo en el mismo plano: manda el largo, que es el que tiene los locales
    expect(tower.f.sunk).toBe(1); expect(sink(tower.g, 0)).toBe(0); expect(sink(tower.g, 1)).toBeCloseTo(0.04, 3); expect(tower.g.attributes.aSink.getY(4)).toBeGreaterThan(0);
    const cross = await lay([wall(0, 20, 0, 12, 1000, 0), wall(5, 40, 0, 9, 2000, 4)], [[0, -0.05], [3, -0.05], [1, 0.02], [2, 0.02]]);      // en aspa: se hunde la que iba detrás en casi todo, hasta quedar 4 cm por detrás también donde asomaba
    expect(cross.f.sunk).toBe(1); expect(sink(cross.g, 0)).toBeCloseTo(0.06, 3);
    const pile = await lay([wall(0, 30, 0, 3.1, 1000, 0), wall(4, 24, 0.005, 6.2, 2000, 4), wall(6, 18, 0, 24.8, 3000, 8)]);      // tres capas: cada una detrás de la que ya tenía delante
    expect(sink(pile.g, 1)).toBe(0); expect(sink(pile.g, 0)).toBeCloseTo(0.035, 3); expect(sink(pile.g, 2)).toBeCloseTo(sink(pile.g, 0) + 0.04, 3);
    const far = await lay([wall(0, 30, 0, 3.1, 1000, 0), wall(5, 20, -0.03, 24.8, 2000, 4)]); expect(far.f.sunk).toBe(0);      // a tres centímetros ya no parpadean
    const wide = await lay([wall(0, 20, 0, 12, 1000, 0), wall(5, 40, 0, 9, 2000, 4)], [[0, -1], [3, -1], [1, 0.6], [2, 0.6]]); expect(wide.f.sunk).toBe(0);      // dos que se cruzan de verdad se quedan como están
  });
  test('el vinilo de la cristalera sigue a su rótulo', () => {
    const g = signs([{ x: 10, z: 0.14, cell: 1, w: 4, y: 4 }, { x: 10, z: 0.05, cell: 2, w: 3, y: 1.6 }], 2), list = readSigns(g, unit, zero, 'll');
    moveSigns(g, unit, zero, list, [{ sign: 0, x: 11.5, y: 2.8, z: 0.14, from: [0, 1], to: [0, 1], size: 1 }]);
    expect((span(g, 12, 4, 'getX')[0] + span(g, 12, 4, 'getX')[1]) / 2).toBeCloseTo(11.5, 4); expect((span(g, 12, 4, 'getY')[0] + span(g, 12, 4, 'getY')[1]) / 2).toBeCloseTo(1.6, 4);
  });
  test('en una malla de 16 bits, un rótulo que se sale por el borde no aparece en la otra punta de la tesela', () => {
    const g = signs([{ x: 0, z: 0, cell: 1, w: 3 }], 1), P = g.attributes.position, S = 20, q = new Int16Array(P.count * 3);
    for (let i = 0; i < q.length; i++) q[i] = Math.round((P.array[i] / S) * 32767);
    g.setAttribute('position', new THREE.BufferAttribute(q, 3, true));
    const scale = { x: S, y: S, z: S }, list = readSigns(g, scale, zero, 'b');
    moveSigns(g, scale, zero, list, [{ sign: 0, x: 19.5, y: 3, z: 0, from: [0, 1], to: [0, 1], size: 1 }]);
    for (let i = 0; i < 8; i++) { expect(g.attributes.position.getX(i) * S).toBeGreaterThan(17); expect(g.attributes.position.getX(i) * S).toBeLessThan(21.3); }
  });
  test('los datos cuadran: una letra por rótulo de cada tesela, y un nombre por hueco de la textura', () => {
    const kinds = JSON.parse(readFileSync('public/world/shops.json', 'utf8')) as Record<string, string>, tiles = (JSON.parse(readFileSync('public/world/manifest.json', 'utf8')) as { tiles: { tx: number; tz: number; signs?: number }[] }).tiles;
    for (const t of tiles) if (t.signs) expect(kinds[`${t.tx}_${t.tz}`]?.length).toBe(t.signs);
    expect([...Object.values(kinds).join('')].every((c) => c === '-' || roomOf(c) !== -1)).toBe(true);
    expect(names.length).toBeLessThanOrEqual(72); expect(names.every(([k]) => k === 'cartel' || (ROOMS as readonly string[]).includes(k))).toBe(true);
  });
});

describe('toldos y luz', () => {
  const front = { ax: 0, az: 0, bx: 6, bz: 0, nx: 0, nz: 1 };
  test('el toldo sale de la pared hacia la calle, bajando', () => {
    const p = awningGeometry([{ ...front, y: 2.5, colors: [0xff0000, 0xffffff], lit: true }], 100, 50).attributes.position;
    expect(p.getX(0)).toBeCloseTo(-100, 4); expect(p.getY(0)).toBeCloseTo(2.5, 4); expect(p.getZ(0) + 50).toBeLessThan(0.05);
    expect(p.getZ(2) + 50).toBeGreaterThan(1); expect(p.getY(2)).toBeLessThan(2.3); expect(p.getY(6)).toBeGreaterThan(1.9);      // por debajo cabe una persona
  });
  test('la luz del escaparate va pegada al suelo aunque haya cuesta', () => {
    const slope = (x: number, z: number) => 0.1 * x - 0.05 * z, g = glowGeometry([{ ...front, power: 0.5, warm: true }], slope, 0, 0), p = g.attributes.position;
    expect(p.count).toBe(6); expect(g.index!.count).toBe(12);
    for (let i = 0; i < 6; i++) expect(p.getY(i) - slope(p.getX(i), p.getZ(i))).toBeCloseTo(WALK + 0.03, 4);
    expect(g.attributes.color.getW(0)).toBeCloseTo(0.5, 5);
  });
  test('solo dan luz los locales que de noche no bajan la persiana', async () => {
    const g = house(box(64, 10), 0, 6, 1), f = await layFronts(g, unit, zero, info({ street: (_, z) => z > 0 })), l = facade(g, f, south(g));
    expect(f.glows.length).toBe(l.filter((b) => b.kind === SHOP && b.pos === 0 && b.night !== 1).length); expect(l.some((b) => b.kind === SHUT || b.kind === SHOP)).toBe(true);
  });
});
