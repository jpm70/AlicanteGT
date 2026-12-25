import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { ASHLAR, BOOKS, CARVED, floodOf, GLASS as PANE, DOOR as GATE, GRAIN, HALL, HOME, MARKET, NAVE, RUBBLE, stoneFaces, STORE, WINDOW } from './stone';

const TOWN_HALL = 0xe3cfa6, RAMPART = 0xc9b089, GLASS = 0x33383d, DOOR = 0x1f4a35;
const one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3();

/** Cajas de ocho vértices compartidos, como las del generador: centro, medidas (largo, alto, fondo), giro y color. */
function boxes(...list: [x: number, y: number, z: number, l: number, h: number, d: number, ang: number, color: number][]) {
  const v: number[] = [], c: number[] = [], idx: number[] = [];
  for (const [x, y, z, l, h, d, ang, color] of list) {
    const b = v.length / 3, ca = Math.cos(ang), sa = Math.sin(ang);
    for (const [i, j, k] of [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]]) {
      const px = i * l / 2, pz = k * d / 2;
      v.push(x + ca * px + sa * pz, y + j * h / 2, z - sa * px + ca * pz); c.push((color >> 16) & 255, (color >> 8) & 255, color & 255, 255);
    }
    for (const q of [[0, 1, 2, 3], [1, 5, 6, 2], [5, 4, 7, 6], [4, 0, 3, 7], [3, 2, 6, 7], [4, 5, 1, 0]]) idx.push(b + q[0], b + q[1], b + q[2], b + q[0], b + q[2], b + q[3]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(c), 4, true)); g.setIndex(idx);
  return g;
}
type V = { x: number; y: number; z: number; u: number; v: number; ground: number; top: number; kind: number; seed: number; e0: number; e1: number };
/** Vértices de las caras que miran hacia `n` (en planta), con sus datos. */
function facing(g: THREE.BufferGeometry, nx: number, nz: number): V[][] {
  const p = g.attributes.position, a = g.attributes.aSt, k = g.attributes.aSk, ia = g.index!.array, out: V[][] = [];
  for (let t = 0; t < ia.length; t += 3) {
    const q = [0, 1, 2].map((e) => { const i = ia[t + e]; return { x: p.getX(i), y: p.getY(i), z: p.getZ(i), u: a.getX(i), v: a.getY(i), ground: a.getZ(i), top: a.getW(i), kind: k.getX(i), seed: k.getY(i), e0: k.getZ(i), e1: k.getW(i) }; });
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3(q[1].x - q[0].x, q[1].y - q[0].y, q[1].z - q[0].z), new THREE.Vector3(q[2].x - q[0].x, q[2].y - q[0].y, q[2].z - q[0].z)).normalize();
    if (n.x * nx + n.z * nz > 0.99) out.push(q);
  }
  return out;
}

describe('piedra de los monumentos', () => {
  test('se lleva las paredes de piedra y deja las puertas donde estaban', async () => {
    const g = boxes([0, 5, 0, 20, 10, 0.4, 0, TOWN_HALL], [0, 4, 0.3, 1, 2, 0.2, 0, DOOR]);
    const s = (await stoneFaces(g, one, zero, () => 0))!;
    expect(s.index!.count / 3).toBe(12);
    expect(g.index!.count / 3).toBe(12);
    const c = g.attributes.color;
    for (const i of g.index!.array) expect(Math.round(c.getX(i) * 255)).toBe(0x1f);
  });
  test('sin piedra no hay malla, y el índice no cambia', async () => {
    const g = boxes([0, 4, 0, 1, 2, 0.2, 0, DOOR]), n = g.index!.count;
    expect(await stoneFaces(g, one, zero, () => 0)).toBeNull();
    expect(g.index!.count).toBe(n);
  });
  test('los metros a lo largo del muro van de esquina a esquina, de izquierda a derecha según se mira', async () => {
    const s = (await stoneFaces(boxes([100, 5, 50, 20, 10, 0.4, 0, TOWN_HALL]), one, zero, () => 0))!, f = facing(s, 0, 1).flat();
    expect(f.length).toBe(6);
    for (const q of f) { expect(q.u).toBeCloseTo(q.x - 90 + f[0].e0, 3); expect(q.e1 - q.e0).toBeCloseTo(20, 3); expect(q.kind).toBe(ASHLAR); }
  });
  test('altura sobre el suelo y distancia hasta lo alto', async () => {
    const s = (await stoneFaces(boxes([0, 5, 0, 20, 10, 0.4, 0, TOWN_HALL]), one, zero, (x) => x * 0.1))!;
    for (const q of facing(s, 0, 1).flat()) { expect(q.v).toBeCloseTo(q.y, 4); expect(q.ground).toBeCloseTo(q.y - q.x * 0.1, 3); expect(q.top).toBeCloseTo(10 - q.y, 4); }
  });
  test('dos tramos de la misma fachada que se solapan llevan el mismo despiece', async () => {
    const s = (await stoneFaces(boxes([0, 5, 0, 20.25, 10, 0.34, 0, TOWN_HALL], [17, 5, 0, 14.25, 10, 0.34, 0, TOWN_HALL]), one, zero, () => 0))!, f = facing(s, 0, 1);
    expect(f.length).toBe(4);
    const off = f.flat().map((q) => q.u - q.x);
    for (const o of off) expect(o).toBeCloseTo(off[0], 3);
    for (const q of f.flat()) { expect(q.seed).toBe(f[0][0].seed); expect(q.e1 - q.e0).toBeCloseTo(34.25, 2); }
  });
  test('en una esquina el despiece sigue, pero cada cara sabe dónde acaba', async () => {
    const s = (await stoneFaces(boxes([0, 5, 0, 12, 10, 8, 0, RAMPART]), one, zero, () => 0))!, a = facing(s, 0, 1).flat(), b = facing(s, 1, 0).flat();
    const right = Math.max(...a.map((q) => q.u)), left = Math.min(...b.map((q) => q.u));
    expect(left).toBeCloseTo(right, 3);
    expect(a[0].e1 - a[0].e0).toBeCloseTo(12, 3); expect(b[0].e1 - b[0].e0).toBeCloseTo(8, 3); expect(a[0].kind).toBe(RUBBLE);
  });
  test('lo pequeño no se despieza y las caras de arriba solo llevan grano', async () => {
    const s = (await stoneFaces(boxes([0, 8, 0, 2, 0.3, 0.4, 0, TOWN_HALL]), one, zero, () => 0))!, k = s.attributes.aSk, kinds = new Set<number>();
    for (let i = 0; i < k.count; i++) kinds.add(k.getX(i));
    expect([...kinds].sort()).toEqual([CARVED, GRAIN].sort());
    expect(facing(s, 0, 1).flat().every((q) => q.kind === CARVED)).toBe(true);
  });
  test('de noche se iluminan los edificios emblemáticos, no los estadios ni la estación', async () => {
    const STADIUM = 0xbab8b2;
    expect([TOWN_HALL, RAMPART, 0xf3efe4 /* Casa Carbonell */, 0xc49a72 /* Mercado Central */].map(floodOf)).toEqual([1, 1, 1, 1]);
    expect([STADIUM, 0xb3b0aa /* estación */, 0x4b3c33 /* El Corte Inglés */, GLASS].map(floodOf)).toEqual([0, 0, 0, 0]);
    const s = (await stoneFaces(boxes([0, 5, 0, 20, 10, 8, 0, TOWN_HALL], [40, 5, 0, 20, 10, 8, 0, STADIUM]), one, zero, () => 0))!, c = s.attributes.color, p = s.attributes.position;
    for (let i = 0; i < c.count; i++) expect(c.getW(i)).toBe(p.getX(i) < 20 ? 1 : 0);
  });
  const pane = async (l: number, h: number, color: number, x = 80, z = -228) => (await stoneFaces(boxes([x, h / 2 + 3, z, l, h, 0.4, 0, color]), one, zero, () => 0))!;
  test('el cristal se mide en paños: una ventana es uno solo, y una cristalera, los de sus montantes', async () => {
    const range = (f: V[]) => [Math.min(...f.map((q) => q.u)), Math.max(...f.map((q) => q.u)), Math.min(...f.map((q) => q.v)), Math.max(...f.map((q) => q.v))];
    const win = facing(await pane(1.4, 3, GLASS), 0, 1).flat();
    for (const q of win) { expect(q.kind).toBe(PANE + HOME); expect(q.ground).toBeCloseTo(1.4, 4); expect(q.top).toBeCloseTo(3, 4); }                 // ancho y alto del paño, en metros
    range(win).forEach((v, i) => expect(v).toBeCloseTo([0, 1, 0, 1][i], 4));
    const big = facing(await pane(17.7, 12.4, 0x15181c /* estación: 2,60 × 3,10 m */), 0, 1).flat();
    range(big).forEach((v, i) => expect(v).toBeCloseTo([0, 6, 0, 4][i], 4));
    for (const q of big) { expect(q.ground).toBeCloseTo(17.7 / 6, 4); expect(q.top).toBeCloseTo(3.1, 4); }
    for (const q of facing(await pane(7.2, 0.16, 0x4a3a33 /* barra de una escultura */), 0, 1).flat()) expect(q.kind).toBe(CARVED);
  });
  test('detrás de cada cristal hay lo que toca, y en las iglesias se enciende la nave entera', async () => {
    const kind = async (color: number, x?: number, z?: number) => facing(await pane(12, 6, color, x, z), 0, 1)[0][0].kind - PANE;
    expect(await Promise.all([0x1b2430 /* El Corte Inglés */, 0x3a3f44 /* sus escaparates */, 0x252d26 /* Biblioteca */, 0x2b3a44 /* autobuses */, 0x3a3f46 /* Mercado */].map((c) => kind(c)))).toEqual([STORE, WINDOW, BOOKS, HALL, MARKET]);
    expect([await kind(GLASS), await kind(GLASS, -43, -265)]).toEqual([HOME, NAVE]);                                                               // el mismo color en el Ayuntamiento y en San Nicolás
  });
  test('las puertas grandes: de madera en las iglesias, un vestíbulo en los edificios y, bajo las torres del Ayuntamiento, un arco abierto', async () => {
    const gate = async (color: number, x: number, z: number) => facing((await stoneFaces(boxes([x, 2.5, z, 3.6, 5, 0.2, 0, color]), one, zero, () => 0))!, 0, 1).flat();
    const church = await gate(GLASS, -24, -289);
    for (const q of church) { expect(q.kind).toBe(GATE); expect(q.ground).toBeCloseTo(3.6, 4); expect(q.top).toBeCloseTo(5, 4); }
    expect(new Set((await gate(GLASS, 48.7, -205)).map((q) => q.kind))).toEqual(new Set([CARVED]));
    expect(new Set(facing((await stoneFaces(boxes([-24, 9, -289, 1.5, 2.4, 0.3, 0, GLASS]), one, zero, () => 0))!, 0, 1).flat().map((q) => q.kind))).toEqual(new Set([CARVED]));                // la hornacina de encima no es una ventana
    expect(new Set((await gate(0x3a2f2a /* Diputación */, -890, -300)).map((q) => q.kind))).toEqual(new Set([PANE + HALL]));
  });
  test('dos ventanas de la misma columna se encienden cada una por su cuenta', async () => {
    const s = (await stoneFaces(boxes([80, 5, -228, 1.4, 2, 0.4, 0, GLASS], [80, 9, -228, 1.4, 2, 0.4, 0, GLASS]), one, zero, () => 0))!, f = facing(s, 0, 1).flat();
    const seeds = [f.filter((q) => q.y < 7), f.filter((q) => q.y > 7)].map((l) => new Set(l.map((q) => q.seed)));
    expect(seeds.map((x) => x.size)).toEqual([1, 1]); expect([...seeds[0]][0]).not.toBeCloseTo([...seeds[1]][0], 2);
  });
  test('los escaparates alumbran la acera, y las demás cristaleras no', async () => {
    const lit = (await pane(22, 3.9, 0x3a3f44)).userData.glows as { ax: number; bx: number; nx: number; nz: number }[], front = lit.filter((g) => g.nz > 0.99);
    expect(front.length).toBe(5); for (const g of front) expect(Math.abs(g.bx - g.ax)).toBeCloseTo(4.4 * 0.9, 2);
    expect((await pane(22, 3.9, 0x1b2430)).userData.glows).toEqual([]);
  });
  test('la cristalera de la Biblioteca, que el generador dejó dentro del muro, sale a la fachada', async () => {
    const out = async (color: number) => facing(await pane(20, 20, color), 0, 1).flat().map((q) => q.z + 228);
    for (const z of await out(0x1b2430)) expect(z).toBeCloseTo(0.2, 4);
    for (const z of await out(0x252d26)) expect(z).toBeCloseTo(0.46, 4);
  });
  test('las posiciones cuantizadas del fichero no se mueven ni un paso', async () => {
    const f = boxes([3, 5, 2, 20, 10, 0.4, 0.3, RAMPART]), P = f.attributes.position, raw = new Int16Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { raw[i * 3] = Math.round(P.getX(i) / 40 * 32767); raw[i * 3 + 1] = Math.round(P.getY(i) / 40 * 32767); raw[i * 3 + 2] = Math.round(P.getZ(i) / 40 * 32767); }
    f.setAttribute('position', new THREE.BufferAttribute(raw, 3, true));
    const s = (await stoneFaces(f, new THREE.Vector3(40, 40, 40), new THREE.Vector3(500, 20, -300), () => 0))!, out = s.attributes.position.array as Int16Array, was = new Set<string>();
    expect(out).toBeInstanceOf(Int16Array);
    for (let i = 0; i < P.count; i++) was.add(raw.slice(i * 3, i * 3 + 3).join());
    for (let i = 0; i < out.length; i += 4) expect(was.has(out.slice(i, i + 3).join())).toBe(true);
    for (let i = 0; i < s.attributes.aSt.count; i++) for (let c = 0; c < 4; c++) expect(Number.isFinite(s.attributes.aSt.getComponent(i, c))).toBe(true);
  });
});
