import { beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ARCHES, BAYS, clearHall, clockHands, CROWN, dropHall, HALL, hallCarvings, hallDome, hallIron, hallRails, hallWorks, onSite, PIECES, street, toHall, toWorld } from './ayuntamiento';
import { both, Carvings } from './carved';
import { CollisionWorld, type BuildingCollider } from './collision';
import { setDem, terrainAt, TILE } from './geo';
import { ASHLAR } from './stone';
import { hole, Works } from './works';

const WORLD = `${import.meta.dir}/../../public/world/`, tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const load = async (file: string) => { const b = readFileSync(WORLD + file), log = console.error; console.error = () => {}; try { return (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, '')).scene; } finally { console.error = log; } };
const carvings = async () => { let mesh: THREE.Mesh | null = null; (await load('monuments/ayuntamiento.glb')).traverse((o) => { if ((o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; }); return new Carvings(mesh!); };
const sound = (g: THREE.BufferGeometry) => { for (const k of Object.keys(g.attributes)) for (const v of g.attributes[k].array as Float32Array) if (!Number.isFinite(v)) throw new Error(`${k} sin valor`); if (g.index) for (const i of g.index.array) if (i >= g.attributes.position.count) throw new Error('índice fuera'); };
beforeAll(() => setDem(JSON.parse(readFileSync(`${WORLD}dem.json`, 'utf8'))));

describe('obra de piedra', () => {
  /** Superficie que mira hacia delante. */
  const area = (g: THREE.BufferGeometry) => { const P = g.attributes.position, I = g.index!.array; let s = 0; for (let i = 0; i < I.length; i += 3) { const [a, b, c] = [I[i], I[i + 1], I[i + 2]]; s += ((P.getX(b) - P.getX(a)) * (P.getY(c) - P.getY(a)) - (P.getX(c) - P.getX(a)) * (P.getY(b) - P.getY(a))) / 2; } return s; };
  test('un muro mide lo que mide menos sus huecos, también con arcos y cortes', () => {
    const w = new Works(() => 0); w.wall({ c: 0xffffff, k: ASHLAR }, [0, 0], [10, 0], 0, 5, [hole(2, 1, 1, 3), hole(7, 2, 0, 3, 1)], 0, [2.2, 4]); const g = w.build(); sound(g);
    expect(area(g)).toBeCloseTo(50 - 2 - (4 + Math.PI / 2), 1);
  });
  test('la luz de noche puede cambiar con la altura', () => {
    const w = new Works(() => 0); w.wall({ c: 0xffffff, k: ASHLAR, lit: (y) => 1 - y / 10 }, [0, 0], [4, 0], 0, 10, [], 0, [5]); const g = w.build(), P = g.attributes.position, C = g.attributes.color;
    for (let i = 0; i < P.count; i++) expect(C.getW(i)).toBeCloseTo(1 - P.getY(i) / 10, 1);
  });
});

describe('Ayuntamiento', () => {
  test('sus ejes van y vuelven, y la fachada mira a la plaza', () => {
    for (const [x, z] of [[0, 0], [-24, 3], [40, -20]]) { const [a, b] = toHall(...toWorld(x, z)); expect(a).toBeCloseTo(x, 6); expect(b).toBeCloseTo(z, 6); }
    expect(onSite(...toWorld(0, -10))).toBe(true); expect(onSite(...toWorld(0, 12))).toBe(false); expect(BAYS.map((x) => -x).reverse()).toEqual(BAYS);
  });
  test('la obra sale entera, dentro de su solar y sin pasarse de caras', async () => {
    const g = await hallWorks(), d = hallDome(), i = hallIron(); for (const q of [g, d, i, ...clockHands()]) { sound(q); expect(tris(q)).toBeGreaterThan(0); }
    g.computeBoundingBox(); const { min, max } = g.boundingBox!; expect(min.x).toBeGreaterThan(-26); expect(max.x).toBeLessThan(58); expect(max.z).toBeLessThan(2.6); expect(max.y).toBeGreaterThan(CROWN); expect(max.y).toBeLessThan(34.5);
    expect(tris(g) + tris(d) + tris(i)).toBeLessThan(62_000); expect(hallRails().at.length / 8).toBe(31);
  });
  test('desde dentro de los pasos no se ve la calle a través de los muros', async () => {
    const mesh = new THREE.Mesh(await hallWorks(), new THREE.MeshBasicMaterial()), ray = new THREE.Raycaster(); mesh.updateMatrixWorld(true);        // solo cuentan las caras de delante, como en pantalla
    const sees = (from: [number, number, number], to: [number, number, number]) => { const a = new THREE.Vector3(...from), d = new THREE.Vector3(...to).sub(a); ray.set(a, d.clone().normalize()); ray.far = d.length(); return ray.intersectObject(mesh).length === 0; };
    for (const [x, sides] of [[-20.2, [-17]], [20.37, [16.9, 24.3]]] as const) for (const to of sides) for (const z0 of [-1.5, -5.5, -12]) for (let z = -24; z < -1; z += 0.35) if (sees([x, 2.2, z0], [to, 2.2, z])) throw new Error(`hueco desde ${x}, ${z0} hacia ${to}, ${z.toFixed(1)}`);
    for (const x of [-22, -20.4, -19, 18.6, 20.6, 22.6]) for (let z = -1; z > -26; z -= 1.1) if (sees([x, 2.4, z], [x, -1, z])) throw new Error(`sin suelo en ${x}, ${z.toFixed(1)}`);
  });
  test('cada talla existe, se pone pegada a la fachada y el espejo es exacto', async () => {
    const kit = await carvings(), sets = hallCarvings(); let sum = 0; expect(kit.count).toBe(Object.keys(PIECES).length);
    for (const puts of Object.values(sets)) { const g = kit.place(puts); sound(g); sum += tris(g); expect(tris(g)).toBe(puts.reduce((n, p) => n + kit.size(p.piece), 0)); g.computeBoundingBox(); const b = g.boundingBox!; expect(b.max.z).toBeLessThan(1.6); expect(b.min.x).toBeGreaterThan(-25); expect(b.max.x).toBeLessThan(25); }
    expect(sum).toBeLessThan(130_000);
    const g = kit.place(both({ piece: PIECES.escudo, x: 0, y: 0, z: 0 })), P = g.attributes.position, half = P.count / 2;
    for (let i = 0; i < half; i += 53) { expect(P.getX(i + half)).toBeCloseTo(-P.getX(i), 5); expect(P.getY(i + half)).toBe(P.getY(i)); }
  });
  test('quita el edificio de antes y deja libres los dos pasos bajo las torres', async () => {
    const key = `${Math.floor(HALL.x / TILE)}_${Math.floor(HALL.z / TILE)}`, scene = await load(`tiles/${key}.glb`), col = JSON.parse(readFileSync(`${WORLD}tiles/${key}.json`, 'utf8')); let gone = 0;
    scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const before = tris(m.geometry), n = dropHall(m.name, m.geometry, m.scale, m.position); expect(tris(m.geometry)).toBe(before - n); expect(dropHall(m.name, m.geometry, m.scale, m.position)).toBe(0); gone += n; });
    expect(gone).toBeGreaterThan(200); clearHall(col);
    const inside = (p: [number, number][], x: number, z: number) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
    const hit = (x: number, z: number) => col.buildings.some((b: { p: [number, number][] }) => inside(b.p, ...toWorld(x, z)));
    for (const a of ARCHES) for (let z = 2; z > -8; z -= 0.5) for (const e of [-1, 0, 1]) if (hit((a.x0 + a.x1) / 2 + e, z)) throw new Error(`paso tapado en ${a.x0}, ${z}`);
    for (const x of [-15, 0, 15, 40]) expect(hit(x, -5)).toBe(true);
    const v = new THREE.Vector3(); let juts = 0;                                                                                             // y lo que sobresale a la altura de un coche, las columnas de las portadas, también choca
    for (const g of [await hallWorks(), (await carvings()).place(hallCarvings().low)]) for (let P = g.attributes.position, i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i); const up = v.y - street(v.x, 1); if (up < 0.15 || up > 1.5 || v.z < 0.2 || v.z > 3) continue;
      juts++; if (!hit(v.x, v.z - 0.15)) throw new Error(`se puede entrar en lo que sobresale en ${v.x.toFixed(2)}, ${v.z.toFixed(2)}`);
    }
    expect(juts).toBeGreaterThan(200);
    expect(Number.isFinite(terrainAt(HALL.x, HALL.z))).toBe(true);
    const world = new CollisionWorld(); world.addTile(key, [...col.buildings, ...col.obstacles] as BuildingCollider[], col.drive, col.walk);      // y se llega en coche y a pie hasta la plaza de atrás, sin engancharse en los callejones
    for (const [x0, x1] of [[-20.2, -20.4], [20.4, 20.6]]) for (const e of [-1.05, 0, 1.05]) {
      for (let z = 3; z > -30; z -= 0.2) { const [x, y] = toWorld((z > -8 ? x0 : x1) + e, z); if (!world.walkable(x, y) || (z < 0 && !world.sidewalk(x, y))) throw new Error(`no se pasa en ${((z > -8 ? x0 : x1) + e).toFixed(2)}, ${z.toFixed(1)}`); }
      expect(world.walls(...toWorld(x0 + e, 3), ...toWorld(x0 + e, -8))).toEqual([]); expect(world.walls(...toWorld(x1 + e, -8), ...toWorld(x1 + e, -30))).toEqual([]);
    }
  });
});
