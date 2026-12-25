import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { clippedCone, clippedHedge } from './topiary';
import { makeCycad, makeDateCrown } from './palms';

const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const finite = (g: THREE.BufferGeometry) => { for (const n of Object.keys(g.attributes)) for (const v of g.attributes[n].array) if (!Number.isFinite(v)) throw new Error(`${n} sin valor`); };

describe('arbustos recortados', () => {
  test('llevan los mismos datos que una copa de árbol: no hay nada nuevo que compilar', () => {
    for (const g of [clippedHedge(), clippedHedge(true), clippedCone(), clippedCone(true)]) {
      finite(g); expect(Object.keys(g.attributes).sort()).toEqual(['aOcc', 'color', 'normal', 'position', 'uv']); for (const v of g.attributes.color.array) if (v < 0) throw new Error('color negativo');
    }
  });
  test('la pieza de seto mide 1 × 1 × 1, apoya en el suelo y casa con la siguiente', () => {
    for (const far of [false, true]) {
      const g = clippedHedge(far), p = g.attributes.position; g.computeBoundingBox(); const { min, max } = g.boundingBox!;
      expect(min.y).toBeGreaterThanOrEqual(-0.02); expect(min.y).toBeLessThan(0.02); expect(max.y).toBeGreaterThan(0.97); expect(max.y).toBeLessThan(1.35); expect(Math.max(-min.z, max.z)).toBeLessThan(0.72); expect(Math.max(-min.x, max.x)).toBeLessThan(0.85);
      const face = (x: number) => { const s = new Set<string>(); for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - x) < 1e-6) s.add(`${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`); return [...s].sort(); };
      expect(face(-0.5)).toEqual(face(0.5)); expect(face(0.5).length).toBeGreaterThan(4);
    }
  });
  test('el cuerpo mira hacia fuera, sin huecos por los que se vea el interior', () => {
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), U = new THREE.Vector3();
    for (const [g, body, ends] of [[clippedHedge(), 2 * 8 * 2, 16], [clippedCone(), 11 * 7 * 2, 0]] as const) {
      const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute, I = g.index!;
      for (let t = 0; t < tris(g); t++) {
        if (t >= body && t < tris(g) - ends) continue;                                                                                      // las puntas de hoja van sueltas, en cualquier dirección
        const [i, j, k] = [0, 1, 2].map((e) => I.getX(t * 3 + e)); A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, j); C.fromBufferAttribute(p, k); U.copy(B).sub(A).cross(C.sub(A)); if (U.length() < 1e-6) continue;      // la punta del cono
        N.fromBufferAttribute(n, i); if (U.normalize().dot(N) < 0.2) throw new Error(`cara ${t} vuelta del revés`);
      }
    }
  });
  test('de lejos, muchas menos caras', () => { expect(tris(clippedHedge())).toBeLessThan(140); expect(tris(clippedHedge(true))).toBeLessThan(45); expect(tris(clippedCone())).toBeLessThan(450); expect(tris(clippedCone(true))).toBeLessThan(110); });
});

describe('datileras y cicas', () => {
  test('la copa de la datilera sale de la punta del tronco, cae por los lados y es más ancha que alta', () => {
    for (const far of [false, true]) {
      const g = makeDateCrown(far); finite(g); g.computeBoundingBox(); const { min, max } = g.boundingBox!, wide = Math.max(-min.x, max.x, -min.z, max.z);
      expect(wide).toBeGreaterThan(3); expect(wide).toBeLessThan(5); expect(max.y).toBeGreaterThan(2.2); expect(max.y).toBeLessThan(5); expect(min.y).toBeGreaterThan(-4.4); expect(min.y).toBeLessThan(-1.2);
      expect(Object.keys(g.attributes).sort()).toEqual(['color', 'normal', 'position']);                                                     // el material de las demás palmeras
    }
    expect(tris(makeDateCrown())).toBeLessThan(3700); expect(tris(makeDateCrown(true))).toBeLessThan(400);
  });
  test('la cica es baja y abierta, con el tronco corto enterrado en el suelo', () => {
    for (const far of [false, true]) { const g = makeCycad(far); finite(g); g.computeBoundingBox(); const { min, max } = g.boundingBox!; expect(max.y).toBeGreaterThan(1); expect(max.y).toBeLessThan(2); expect(Math.max(-min.x, max.x)).toBeGreaterThan(0.9); expect(Math.max(-min.x, max.x)).toBeLessThan(1.7); expect(Object.keys(g.attributes).sort()).toEqual(['color', 'normal', 'position']); }
    expect(tris(makeCycad(true))).toBeLessThan(tris(makeCycad()) / 4);
  });
});
