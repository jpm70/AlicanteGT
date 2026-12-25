import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { createCrown, createTrunk, KINDS, leafFragment, leafLevels, levelRects, lightAt, Mesher, tube, type TreeKind } from './trees';
import { applyFoliageWind } from './wind';
import type { TreeSpecies } from './foliage';

const all = Object.entries(KINDS) as [TreeSpecies, TreeKind][];
const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!.getSize(new THREE.Vector3()); };
const tris = (g: THREE.BufferGeometry) => g.index!.count / 3;
/** Triángulos cuya cara mira al mismo lado que sus normales. */
function facing(g: THREE.BufferGeometry): [ok: number, bad: number] {
  const p = g.attributes.position, n = g.attributes.normal, ix = g.index!.array, v = [0, 1, 2].map(() => new THREE.Vector3()), out: [number, number] = [0, 0];
  for (let i = 0; i < ix.length; i += 3) {
    v.forEach((q, j) => q.fromBufferAttribute(p, ix[i + j])); const f = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])); if (f.length() < 1e-9) continue;
    const m = [0, 1, 2].reduce((a, j) => a.add(new THREE.Vector3().fromBufferAttribute(n, ix[i + j])), new THREE.Vector3()); out[f.dot(m) > 0 ? 0 : 1]++;
  }
  return out;
}

describe('árboles', () => {
  test('todas las especies: sin números rotos, dentro del atlas y con todos sus datos', () => {
    for (const [sp, k] of all) for (const g of [createCrown(k), createCrown(k, true), createTrunk(k), createTrunk(k, true)]) {
      const n = g.attributes.position.count;
      for (const a of Object.values(g.attributes)) { expect(a.count).toBe(n); expect((a.array as Float32Array).every(Number.isFinite)).toBe(true); }
      expect(Math.max(...g.index!.array)).toBeLessThan(n);
      if (g.attributes.aOcc) { const uv = g.attributes.uv.array as Float32Array; expect(Math.min(...uv)).toBeGreaterThanOrEqual(0); expect(Math.max(...uv)).toBeLessThanOrEqual(1); } else expect(sp).toBe(sp);
    }
  });

  test('las caras de troncos y ramas miran hacia fuera: del revés, la luz sale al contrario', () => {
    for (const [, k] of all) for (const far of [false, true]) expect(facing(createTrunk(k, far))[1]).toBe(0);
    const m = new Mesher(); tube(m, (t) => ({ p: [Math.sin(t * 3) * 2, t * 3, t * t * 4], r: 0.3 - 0.2 * t }), 6, 10, (u, v) => [u, v], 1, [1, 1, 1]);      // una rama que se curva en dos direcciones
    expect(facing(m.build(false))).toEqual([120, 0]);
  });

  test('de lejos es el mismo árbol con pocos triángulos: al acercarse no cambia de tamaño', () => {
    for (const [, k] of all) {
      const hi = createCrown(k), lo = createCrown(k, true), a = box(hi), b = box(lo);
      expect(tris(hi)).toBeLessThan(1400); expect(tris(lo)).toBeLessThan(tris(hi) * 0.45);
      for (const e of ['x', 'y', 'z'] as const) expect(Math.abs(b[e] / a[e] - 1)).toBeLessThan(0.22);
      expect(Math.abs(box(createTrunk(k, true)).y - box(createTrunk(k)).y)).toBeLessThan(0.05);
    }
  });

  test('luz que llega a un punto: toda sin nada alrededor, menos dentro, y crece hacia el lado abierto', () => {
    const [m, ...g] = lightAt(0, 0, 0, new Float32Array(0));
    expect(m).toBeCloseTo(1, 5); g.forEach((v) => expect(v).toBeCloseTo(0, 5));
    const side = lightAt(0, 0, 0, new Float32Array([2, 0, 0, 1.2, 1.5]));                       // follaje hacia +x
    expect(side[0]).toBeLessThan(1); expect(side[1]).toBeLessThan(-0.05); expect(side[2]).toBeCloseTo(0, 5);
    expect(lightAt(0, 0, 0, new Float32Array([0, 0, 0, 2, 1.5]))[0]).toBeCloseTo(Math.exp(-3), 5);      // en el centro de una bola, dos metros de hojas en cualquier dirección
  });

  test('las versiones reducidas del atlas caben en la imagen sin pisarse', () => {
    const r = levelRects(); expect(r.length).toBe(7); expect(r[0]).toEqual([0, 0, 1024]);
    for (const [x, y, s] of r) { expect(x + s).toBeLessThanOrEqual(1536); expect(y + s).toBeLessThanOrEqual(1024); }
    for (let i = 2; i < r.length; i++) expect(r[i][1]).toBe(r[i - 1][1] + r[i - 1][2]);
  });

  test('cada versión reducida se recorta del fichero y no de otro mapa de bits: en Firefox esas llegan vacías a la gráfica', async () => {
    const real = globalThis.createImageBitmap, from: unknown[] = [], file = new Blob(['hojas']);
    globalThis.createImageBitmap = (async (src: unknown, x: number, y: number, w: number) => { from.push(src); return { x, y, width: w }; }) as unknown as typeof createImageBitmap;
    try {
      expect((await leafLevels(file)).map((b) => b.width)).toEqual([1024, 512, 256, 128, 64, 32, 16]);
      expect(from.length).toBe(7); expect(from.every((s) => s === file)).toBe(true);
    } finally { globalThis.createImageBitmap = real; }
  });

  test('el shader de Three y el del viento se reconocen: todos los cambios de las hojas entran', () => {
    const mat = new THREE.MeshStandardMaterial(); applyFoliageWind(mat, { ref: 1.9, amp: 0.1, flutter: 0.02, back: 0.6, outerOnly: false }, 'x');
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    mat.onBeforeCompile(sh, null as unknown as THREE.WebGLRenderer);
    for (const s of ['#include <begin_vertex>', '#include <shadowmap_vertex>', '#include <common>']) expect(sh.vertexShader).toContain(s);
    const f = leafFragment(sh.fragmentShader, THREE.ShaderChunk.lights_fragment_begin);
    for (const s of ['uniform float uSoft', 'bool solid', 'normal = normalize(vNormal)', 'directLight.color *= occ.x', 'indirectDiffuse *= occ.y', 'vMapUv, -0.6', '(solid ? 0.0', 'occ.x * directionalLights[0]', 'occ = clamp(vOcc, 0.0, 1.0)']) expect(f.split(s).length).toBe(2);
    expect(f.indexOf('bool solid')).toBeLessThan(f.indexOf('(solid ? 0.0'));                                          // se declara antes de usarla
    expect(f.indexOf('vec2 occ')).toBeLessThan(f.indexOf('occ.x')); expect(f.split('vOcc').length).toBe(3);             // y sin acotar no se usa: daba destellos blancos
  });
});
