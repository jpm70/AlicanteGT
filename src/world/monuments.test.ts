import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TILE } from './geo';
import { BOWL_WALL, RIM } from './fountain';
import { POOL } from './luceros';
import { around, clearIn, dropInside, dropPieces, fallenLeaves, footprint, headingOf, leafSpots, MONUMENTS, monumentsIn, soilIn, spread } from './monuments';
import { LOW_TRUNK, makeKentia, makeLowPalm } from './palms';

const WORLD = `${import.meta.dir}/../../public/world/`, tileOf = (x: number, z: number) => [Math.floor(x / TILE), Math.floor(z / TILE)] as const;
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
/** Una malla de una zona, como la recibe el juego. */
const piece = async (key: string, name: string) => { const b = readFileSync(`${WORLD}tiles/${key}.glb`); return (await loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, '')).scene.getObjectByName(name) as THREE.Mesh; };

describe('monumentos', () => {
  test('cada modelo está en su sitio, cabe en su zócalo o en su vaso y se dibuja con un material que el juego ya usa', () => {
    for (const m of MONUMENTS) {
      const b = readFileSync(`${WORLD}monuments/${m.file}.glb`), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
      expect(b.toString('latin1', 0, 4)).toBe('glTF'); expect(b.length).toBeLessThan(m.plaza ? 600_000 : m.bowl || m.hall ? 400_000 : 300_000);
      expect(existsSync(`${WORLD}tiles/${tileOf(m.x, m.z).join('_')}.glb`)).toBe(true); expect(monumentsIn(...tileOf(m.x, m.z))).toContain(m);
      expect(j.meshes.length).toBe(1); expect(j.meshes[0].primitives.length).toBe(1);
      const p = j.meshes[0].primitives[0], mat = j.materials[p.material], a = j.accessors[p.attributes.POSITION], n = j.nodes.find((q: { mesh?: number }) => q.mesh === 0), s = n.scale ?? [1, 1, 1], t = n.translation ?? [0, 0, 0];
      expect(Object.keys(p.attributes).sort()).toEqual(['NORMAL', 'POSITION', 'TEXCOORD_0']);                 // sin color por vértice, ni transparencia, ni relieve: nada nuevo que compilar
      expect(mat.normalTexture ?? mat.alphaMode ?? mat.doubleSided).toBeUndefined(); expect(mat.pbrMetallicRoughness.baseColorTexture).toBeDefined();
      if (m.hall) continue;                                                                                                                 // son piezas sueltas: ayuntamiento.test.ts mira dónde se ponen
      const lo = a.min.map((v: number, i: number) => v * s[i] + t[i]), hi = a.max.map((v: number, i: number) => v * s[i] + t[i]);
      const wide = m.plaza ? POOL / 2 : m.bowl ? m.bowl + 0.17 : m.size / 2;                                                             // el vaso lleva pegada por fuera la arqueta de la bomba
      for (const i of [0, 2]) expect(Math.max(-lo[i], hi[i])).toBeLessThanOrEqual(wide + 0.005);
      expect(lo[1] + (m.lift ?? 0)).toBeLessThan(-0.04); expect(hi[1] + (m.lift ?? 0)).toBeCloseTo(m.height, 0);  // el pie, bajo el suelo
    }
  });
  test('miran a donde deben y las cosas de alrededor caen a su lado', () => {
    const m = MONUMENTS.find((q) => q.file === 'gabriel_miro')!, a = headingOf(m), f = [Math.sin(a), Math.cos(a)], d = Math.hypot(m.to[0] - m.x, m.to[1] - m.z);
    expect(m.x + f[0] * d).toBeCloseTo(m.to[0], 6); expect(m.z + f[1] * d).toBeCloseTo(m.to[1], 6);
    const [bx, bz] = around(m, 0, 2); expect((bx - m.x) * f[0] + (bz - m.z) * f[1]).toBeCloseTo(-2, 6);           // detrás
    const [rx, rz] = around(m, 1, 0); expect(Math.sign((rx - m.x) * f[1] - (rz - m.z) * f[0])).toBe(1);               // a la derecha de quien lo mira de frente
    const P = footprint(m); expect(P.length).toBe(5); expect(P[4]).toEqual(P[0]);
    for (let i = 0; i < 4; i++) expect(Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1])).toBeCloseTo(m.size, 6);
    const w = MONUMENTS.find((q) => q.bowl)!, B = footprint(w, true); expect(w.bowl).toBe(RIM); expect(BOWL_WALL).toBeLessThan(w.height);      // el vaso, redondo y cerrado, con el pedestal dentro
    expect(B[0][0]).toBeCloseTo(B[B.length - 1][0], 6); for (const [x, z] of B) expect(Math.hypot(x - w.x, z - w.z)).toBeCloseTo(w.bowl!, 6);
    for (const [x, z] of footprint(w)) expect(Math.hypot(x - w.x, z - w.z)).toBeLessThan(w.bowl!);
  });
  test('las palmeras y las kentias quedan aparte, sin tocar el monumento, y las hojas no se le meten dentro', () => {
    for (const m of MONUMENTS) {
      for (const [r, b, h, s] of m.palms ?? []) { if (!m.bowl) expect(b).toBeGreaterThan(0.5); expect(Math.hypot(r, b)).toBeGreaterThan(m.bowl ? 12 : 1.2); expect(h).toBeLessThan(LOW_TRUNK - 0.2); expect(s).toBeGreaterThan(0); }
      for (const [r, b, s] of m.kentias ?? []) { expect(Math.hypot(r, b)).toBeGreaterThan(12); expect(s).toBeGreaterThan(0.8); expect(s).toBeLessThan(1.4); }      // más allá del sendero que rodea la fuente
      if (!m.leaves) continue;
      const L = leafSpots(m), n = L.length / 2;
      for (let i = 0; i < n; i++) { const d = Math.hypot(L[i * 2] - m.x, L[i * 2 + 1] - m.z); expect(d).toBeGreaterThan(m.size * 0.6); expect(d).toBeLessThanOrEqual(m.leaves![1] + 1e-3); }
      const y = new Float32Array(n).fill(3); y[0] = NaN;                                                               // la que no cae sobre el suelo no se pone
      const g = fallenLeaves(m, L, y); expect(tris(g)).toBe((n - 1) * 6);
      g.computeBoundingBox(); expect(g.boundingBox!.min.y).toBeGreaterThan(2.97); expect(g.boundingBox!.max.y).toBeLessThan(3.08);
    }
  });
  test('la fuente de Luceros trae una cara y se repite girada en las otras tres; las cuatro mujeres, no', async () => {
    const m = MONUMENTS.find((q) => q.plaza)!, b = readFileSync(`${WORLD}monuments/${m.file}.glb`), log = console.error; console.error = () => {};      // aquí no hay con qué abrir la imagen, y el cargador se queja
    const scene = (await loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, '')).scene; console.error = log;
    let mesh: THREE.Mesh | null = null; scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
    const one = mesh!, span = one.userData.span as number, g = one.geometry, all = spread(g, span), P = all.attributes.position, n = g.attributes.position.count, c = span / 2;
    expect(span).toBeGreaterThan(1000); expect(tris(all)).toBeGreaterThan(tris(g) * 2); expect(tris(all)).toBeLessThan(tris(g) * 4); expect(tris(all)).toBeLessThan(70_000); expect(P.array).toBeInstanceOf(Uint16Array); expect(Object.keys(all.attributes).sort()).toEqual(['normal', 'position', 'uv']);
    const extra = (P.count - n) / 3; expect(Number.isInteger(extra)).toBe(true);
    for (let i = 0; i < extra; i += 37) for (const k of [0, 1]) {                                                          // cada copia es la anterior girada un cuarto de vuelta
      const a = n + k * extra + i, d = a + extra; expect(P.getX(d) - c).toBe(P.getZ(a) - c); expect(P.getZ(d) + P.getX(a)).toBe(span); expect(P.getY(d)).toBe(P.getY(a));
    }
    all.computeBoundingBox(); const { min, max } = all.boundingBox!; expect(Math.abs(max.x - c + (min.x - c))).toBeLessThan(span * 0.01); expect(Math.abs(max.z - c - (max.x - c))).toBeLessThan(span * 0.01);
    for (const i of all.index!.array) if (i >= P.count) throw new Error('índice fuera');
  });
  test('en la plaza solo se quita lo que cae entero dentro', async () => {
    const m = MONUMENTS.find((q) => q.plaza)!, key = tileOf(m.x, m.z).join('_');
    for (const [name, r] of [['Landmark', 30], ['Park', 29.4], ['Sidewalk', 30.55]] as const) {
      const mesh = await piece(key, name), g = mesh.geometry, old = Array.from(g.index!.array), P = g.attributes.position, before = tris(g), gone = dropInside(g, mesh.scale, mesh.position, m.x, m.z, r), rest = g.index!.array;
      const d = (i: number) => Math.hypot(P.getX(i) * mesh.scale.x + mesh.position.x - m.x, P.getZ(i) * mesh.scale.z + mesh.position.z - m.z);
      expect(gone).toBeGreaterThan(20); expect(tris(g)).toBe(before - gone); expect(dropInside(g, mesh.scale, mesh.position, m.x, m.z, r)).toBe(0);
      for (let i = 0, k = 0; i < old.length; i += 3) { if (old[i] === rest[k] && old[i + 1] === rest[k + 1] && old[i + 2] === rest[k + 2]) { k += 3; continue; } if (Math.max(d(old[i]), d(old[i + 1]), d(old[i + 2])) > r + 1e-3) throw new Error('quita algo de fuera'); }
    }
  });
  test('en el parterre se quita justo su césped, y ninguno más', async () => {
    let points = 0;
    for (const key of new Set(MONUMENTS.flatMap((m) => m.soil ?? []).map(([x, z]) => tileOf(x, z).join('_')))) {
      const park = await piece(key, 'Park'), soil = soilIn(...(key.split('_').map(Number) as [number, number])), before = tris(park.geometry); points += soil.length;
      const gone = dropPieces(park.geometry, park.scale, park.position, soil);
      expect(gone).toBeGreaterThan(0); expect(gone).toBeLessThan(40 * soil.length); expect(tris(park.geometry)).toBe(before - gone);
      expect(dropPieces(park.geometry, park.scale, park.position, soil)).toBe(0);                                       // ya no queda nada en esos puntos
    }
    expect(points).toBe(MONUMENTS.flatMap((m) => m.soil ?? []).length);
  });
  test('la pieza a la que sustituye se quita entera, solo ella y solo si ha llegado el modelo', async () => {
    for (const m of MONUMENTS.filter((q) => q.clear)) {
      const [tx, tz] = tileOf(m.x, m.z), here = monumentsIn(tx, tz), mesh = await piece(`${tx}_${tz}`, 'Landmark'), g = mesh.geometry, before = tris(g), old = Array.from(g.index!.array), P = g.attributes.position;
      expect(clearIn(tx, tz, here.map((q) => q === m))).toEqual(m.clear!); expect(clearIn(tx, tz, here.map(() => null))).toEqual([]); expect(clearIn(tx + 7, tz, [])).toEqual([]);
      const gone = dropPieces(g, mesh.scale, mesh.position, m.clear!, 12), rest = g.index!.array;
      expect(gone).toBeGreaterThan(100); expect(tris(g)).toBe(before - gone); expect(dropPieces(g, mesh.scale, mesh.position, m.clear!, 12)).toBe(0);
      for (let i = 0, k = 0; i < old.length; i += 3) {                                                                  // lo que falta estaba todo dentro del vaso nuevo; lo demás, igual y en el mismo orden
        if (old[i] === rest[k] && old[i + 1] === rest[k + 1] && old[i + 2] === rest[k + 2]) { k += 3; continue; }
        const d = Math.hypot(P.getX(old[i]) * mesh.scale.x + mesh.position.x - m.x, P.getZ(old[i]) * mesh.scale.z + mesh.position.z - m.z); if (d > m.bowl! + 0.1) throw new Error(`quita algo a ${d.toFixed(2)} m del centro`);
      }
    }
  });
});

describe('kentia', () => {
  test('tres pies que salen del suelo con sus hojas arqueadas; de lejos, muchas menos caras', () => {
    const near = makeKentia(), far = makeKentia(true);
    for (const g of [near, far]) {
      for (const v of [...(g.attributes.position.array as Float32Array), ...(g.attributes.normal.array as Float32Array)]) if (!Number.isFinite(v)) throw new Error('punto sin valor');
      g.computeBoundingBox(); const { min, max } = g.boundingBox!; expect(min.y).toBeLessThan(0.02); expect(max.y).toBeGreaterThan(2); expect(max.y).toBeLessThan(4.2); expect(Math.max(-min.x, max.x, -min.z, max.z)).toBeLessThan(2.6);
    }
    expect(tris(near)).toBeLessThan(2000); expect(tris(far)).toBeLessThan(tris(near) / 6);
  });
});

describe('palmera baja', () => {
  test('la copa sale de la punta del tronco y el tronco baja lo bastante para enterrarse', () => {
    for (const far of [false, true]) {
      const { trunk, crown } = makeLowPalm(far);
      for (const g of [trunk, crown]) { g.computeBoundingBox(); for (const v of [...(g.attributes.position.array as Float32Array), ...(g.attributes.normal.array as Float32Array)]) if (!Number.isFinite(v)) throw new Error('punto sin valor'); }
      expect(trunk.boundingBox!.min.y).toBeLessThanOrEqual(-LOW_TRUNK + 0.2); expect(trunk.boundingBox!.max.x).toBeLessThan(0.45);
      expect(crown.boundingBox!.max.x).toBeGreaterThan(1.4); expect(crown.boundingBox!.max.x).toBeLessThan(2.4); expect(crown.boundingBox!.min.y).toBeGreaterThan(-2.2);
    }
    expect(tris(makeLowPalm(true).crown)).toBeLessThan(tris(makeLowPalm().crown) / 6); expect(tris(makeLowPalm().crown)).toBeLessThan(3500);
  });
});
