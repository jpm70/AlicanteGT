import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TILE } from './geo';
import { around, dropPieces, fallenLeaves, footprint, headingOf, leafSpots, MONUMENTS, monumentsIn, soilIn } from './monuments';
import { LOW_TRUNK, makeLowPalm } from './palms';

const WORLD = `${import.meta.dir}/../../public/world/`, tileOf = (x: number, z: number) => [Math.floor(x / TILE), Math.floor(z / TILE)] as const;
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;

describe('monumentos', () => {
  test('cada modelo está en su sitio, cabe en su zócalo y se dibuja con un material que el juego ya usa', () => {
    for (const m of MONUMENTS) {
      const b = readFileSync(`${WORLD}monuments/${m.file}.glb`), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
      expect(b.toString('latin1', 0, 4)).toBe('glTF'); expect(b.length).toBeLessThan(300_000);
      expect(existsSync(`${WORLD}tiles/${tileOf(m.x, m.z).join('_')}.glb`)).toBe(true); expect(monumentsIn(...tileOf(m.x, m.z))).toContain(m);
      expect(j.meshes.length).toBe(1); expect(j.meshes[0].primitives.length).toBe(1);
      const p = j.meshes[0].primitives[0], mat = j.materials[p.material], a = j.accessors[p.attributes.POSITION], n = j.nodes.find((q: { mesh?: number }) => q.mesh === 0), s = n.scale ?? [1, 1, 1], t = n.translation ?? [0, 0, 0];
      expect(Object.keys(p.attributes).sort()).toEqual(['NORMAL', 'POSITION', 'TEXCOORD_0']);                 // sin color por vértice, ni transparencia, ni relieve: nada nuevo que compilar
      expect(mat.normalTexture ?? mat.alphaMode ?? mat.doubleSided).toBeUndefined(); expect(mat.pbrMetallicRoughness.baseColorTexture).toBeDefined();
      const lo = a.min.map((v: number, i: number) => v * s[i] + t[i]), hi = a.max.map((v: number, i: number) => v * s[i] + t[i]);
      for (const i of [0, 2]) expect(Math.max(-lo[i], hi[i])).toBeLessThanOrEqual(m.size / 2 + 0.005);
      expect(lo[1] + (m.lift ?? 0)).toBeLessThan(-0.04); expect(hi[1] + (m.lift ?? 0)).toBeCloseTo(m.height, 0);  // el pie, bajo el suelo
    }
  });
  test('miran a donde deben y las cosas de alrededor caen a su lado', () => {
    const [m] = MONUMENTS, a = headingOf(m), f = [Math.sin(a), Math.cos(a)], d = Math.hypot(m.to[0] - m.x, m.to[1] - m.z);
    expect(m.x + f[0] * d).toBeCloseTo(m.to[0], 6); expect(m.z + f[1] * d).toBeCloseTo(m.to[1], 6);
    const [bx, bz] = around(m, 0, 2); expect((bx - m.x) * f[0] + (bz - m.z) * f[1]).toBeCloseTo(-2, 6);           // detrás
    const [rx, rz] = around(m, 1, 0); expect(Math.sign((rx - m.x) * f[1] - (rz - m.z) * f[0])).toBe(1);               // a la derecha de quien lo mira de frente
    const P = footprint(m); expect(P.length).toBe(5); expect(P[4]).toEqual(P[0]);
    for (let i = 0; i < 4; i++) expect(Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1])).toBeCloseTo(m.size, 6);
  });
  test('las palmeras quedan detrás, sin tocar el monumento, y las hojas no se le meten dentro', () => {
    for (const m of MONUMENTS) {
      for (const [r, b, h, s] of m.palms ?? []) { expect(b).toBeGreaterThan(0.5); expect(Math.hypot(r, b)).toBeGreaterThan(1.2); expect(h).toBeLessThan(LOW_TRUNK - 0.2); expect(s).toBeGreaterThan(0); }
      const L = leafSpots(m), n = L.length / 2;
      for (let i = 0; i < n; i++) { const d = Math.hypot(L[i * 2] - m.x, L[i * 2 + 1] - m.z); expect(d).toBeGreaterThan(m.size * 0.6); expect(d).toBeLessThanOrEqual(m.leaves![1] + 1e-3); }
      const y = new Float32Array(n).fill(3); y[0] = NaN;                                                               // la que no cae sobre el suelo no se pone
      const g = fallenLeaves(m, L, y); expect(tris(g)).toBe((n - 1) * 6);
      g.computeBoundingBox(); expect(g.boundingBox!.min.y).toBeGreaterThan(2.97); expect(g.boundingBox!.max.y).toBeLessThan(3.08);
    }
  });
  test('en el parterre se quita justo su césped, y ninguno más', async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); let points = 0;
    for (const key of new Set(MONUMENTS.flatMap((m) => m.soil ?? []).map(([x, z]) => tileOf(x, z).join('_')))) {
      const b = readFileSync(`${WORLD}tiles/${key}.glb`), gltf = await loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, '');
      const park = gltf.scene.getObjectByName('Park') as THREE.Mesh, soil = soilIn(...(key.split('_').map(Number) as [number, number])), before = tris(park.geometry); points += soil.length;
      const gone = dropPieces(park.geometry, park.scale, park.position, soil);
      expect(gone).toBeGreaterThan(0); expect(gone).toBeLessThan(40 * soil.length); expect(tris(park.geometry)).toBe(before - gone);
      expect(dropPieces(park.geometry, park.scale, park.position, soil)).toBe(0);                                       // ya no queda nada en esos puntos
    }
    expect(points).toBe(MONUMENTS.flatMap((m) => m.soil ?? []).length);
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
