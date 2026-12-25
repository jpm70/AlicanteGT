import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { ARCS, bedGeometry, bedHeight, bedProps, bedSpots, createWater, EDGE, FLOOD, floodlight, HEDGE, hedgeGeometry, hedgeSpots, jets, PATH, POOL, poolGeometry, POST, RIM, RING, SOIL, SPRAY, type Jet } from './fountain';

const G = 9.81, at = (j: Jet, t: number) => [j.from[0] + j.vel[0] * t, j.from[1] + j.vel[1] * t - (G / 2) * t * t, j.from[2] + j.vel[2] * t];
const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const finite = (g: THREE.BufferGeometry) => { for (const n of Object.keys(g.attributes)) for (const v of g.attributes[n].array) if (!Number.isFinite(v)) throw new Error(`${n} sin valor`); };
/** Un suelo en cuesta con baches: lo que hay de verdad debajo del parterre no es llano. */
const slope = (x: number, z: number) => 6.7 + 0.03 * x - 0.02 * z + 0.05 * Math.sin(x * 1.7) * Math.cos(z * 1.3), WATER = 6.84, floor = bedSpots().map(([x, z]) => slope(x, z)), h = bedHeight(floor, WATER);

describe('chorros de la fuente', () => {
  const all = jets(), arcs = all.slice(0, ARCS);
  test('ninguno se sale del vaso ni se hunde antes de caer', () => {
    for (const j of all) {
      expect(j.time).toBeGreaterThan(0.1); expect(j.time).toBeLessThan(1.6); expect(j.w0).toBeGreaterThan(0); expect(j.w1).toBeGreaterThanOrEqual(j.w0); expect(j.whole).toBeLessThan(0.9); expect(j.whole * 0.7 * 2).toBeLessThan(j.time); expect(j.strands).toBeLessThan(16);      // el sombreador reparte así sus datos
      for (let k = 0; k <= 20; k++) { const [x, y, z] = at(j, (k / 20) * j.time); expect(y).toBeGreaterThan(-1e-6); expect(Math.hypot(x, z) + j.w1).toBeLessThan(POOL + 0.15); }
    }
  });
  test('los arcos salen repartidos junto al borde, suben por encima del murete y caen en el corro de boquillas', () => {
    expect(arcs.length).toBe(60);
    for (const [i, j] of arcs.entries()) {
      expect(Math.hypot(j.from[0], j.from[2])).toBeCloseTo(EDGE, 6); const [x, y, z] = at(j, j.time); expect(y).toBeCloseTo(0, 6); expect(Math.abs(Math.hypot(x, z) - RING)).toBeLessThan(0.25);
      const top = at(j, j.vel[1] / G)[1]; expect(top).toBeGreaterThan(1.5); expect(top).toBeLessThan(2);
      const n = arcs[(i + 1) % ARCS], a = Math.atan2(j.from[0], j.from[2]), b = Math.atan2(n.from[0], n.from[2]); expect(((b - a + Math.PI * 4) % (Math.PI * 2))).toBeCloseTo((Math.PI * 2) / ARCS, 6);
    }
  });
  test('una sola malla, con lo que se mueve en su sitio: superficie, bruma y chorros', () => {
    const m = createWater(), g = m.geometry as THREE.InstancedBufferGeometry, kind = Array.from({ length: g.instanceCount }, (_, i) => g.attributes.aFrom.getW(i)), mat = m.material as THREE.ShaderMaterial;
    finite(g); expect(kind.filter((k) => k < 0.5).length).toBe(all.length); expect(kind.filter((k) => k === 1).length).toBe(22); expect(kind.filter((k) => k === 2).length).toBe(10); expect(kind).toEqual([...kind].sort((a, b) => (b >= 0.5 ? b : 0) - (a >= 0.5 ? a : 0)));
    for (let i = 0; i < all.length; i++) { const v = g.attributes.aLook.getZ(kind.length - all.length + i); expect(v < 0).toBe(all[i].fine); expect((Math.abs(v) % 1) * 16).toBeCloseTo(all[i].strands, 2); }
    expect(mat.uniforms.uLight).toBe(SPRAY.uLight); expect(mat.transparent).toBe(true); expect(mat.depthWrite).toBe(false); expect(/`/.test(mat.vertexShader + mat.fragmentShader)).toBe(false);
  });
  test('la lámina de agua llega al vaso y mira hacia arriba', () => {
    const g = poolGeometry(), p = g.attributes.position, A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(); let far = 0;
    for (let i = 0; i < p.count; i += 3) { A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); C.fromBufferAttribute(p, i + 2); far = Math.max(far, A.length(), B.length(), C.length()); expect(B.sub(A).cross(C.sub(A)).y).toBeGreaterThan(0); }
    expect(far).toBeCloseTo(POOL, 5); expect(POOL).toBeLessThan(RIM); expect(g.attributes.color.itemSize).toBe(4); expect(g.attributes.normal).toBeUndefined();
  });
});

describe('parterre de la fuente', () => {
  test('la tierra tapa el terreno en todas partes, toca el vaso y se mete bajo el sendero', () => {
    for (let r = RIM + 0.5; r < 9.6; r += 0.23) for (let a = -4; a < 9; a += 0.17) expect(h(r, a)).toBeGreaterThan(slope(Math.sin(a) * r, Math.cos(a) * r));
    for (let a = 0; a < 6.3; a += 0.3) {
      expect(h(RIM, a)).toBeCloseTo(WATER + SOIL, 1); const y = slope(Math.sin(a) * PATH, Math.cos(a) * PATH); expect(h(PATH, a)).toBeLessThan(y); expect(h(PATH, a)).toBeGreaterThan(y - 0.1);
      expect(h(7, a)).toBeCloseTo(h(7, a + Math.PI * 2), 5); expect(h(7, a)).toBeCloseTo(h(7, a - Math.PI * 2), 5);
    }
    const g = bedGeometry(h), n = g.attributes.normal; finite(g); for (let i = 0; i < n.count; i++) expect(n.getY(i)).toBeGreaterThan(0.6);
  });
  test('postes, cuerda, mangueras y focos quedan entre el vaso y el sendero, o al otro lado de él', () => {
    const g = bedProps(h, 6.5), p = g.attributes.position; finite(g); expect(tris(g)).toBeLessThan(3600);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
      if (Math.hypot(x - POST[0], z - POST[1]) < 1) { expect(y).toBeLessThan(6.5 + 3.2); continue; }
      expect(r).toBeGreaterThan(RIM + 0.1); expect(r).toBeLessThan(10.1); expect(y).toBeLessThan(h(r, Math.atan2(x, z)) + 0.65);
    }
    expect(Math.hypot(...POST)).toBeGreaterThan(PATH + 2);
  });
  test('el seto rodea el parterre sin llegar al vaso ni pisar el sendero', () => {
    const q = hedgeSpots(), turns = new Set<number>(); expect(q.length / 4).toBeGreaterThan(110); expect(q.length / 4).toBeLessThan(150);
    for (let i = 0; i < q.length; i += 4) { expect(q[i]).toBeGreaterThan(RIM + 2.5); expect(q[i] + q[i + 3] * 0.6).toBeLessThan(9.93); expect(q[i + 3]).toBeGreaterThan(0.3); expect(q[i + 3]).toBeLessThan(0.5); turns.add(Math.floor(((q[i + 1] / (Math.PI * 2)) * 12 + 12) % 12)); }
    expect(turns.size).toBe(12);
    const { near, far } = hedgeGeometry(); for (const g of [near, far]) { finite(g); for (const v of g.attributes.color.array) if (v < 0) throw new Error('color negativo'); }
    for (const g of [near, far]) { const c = g.attributes.color, v = Array.from({ length: c.count }, (_, i) => c.getY(i)).sort((a, b) => a - b); expect(v[Math.floor(v.length * 0.9)]).toBeGreaterThan(6 * v[Math.floor(v.length * 0.1)]); }      // brotes claros y huecos oscuros
    expect(tris(far)).toBeLessThan(tris(near)); expect(tris(near)).toBeLessThan(HEDGE.clumps * 14); expect(hedgeGeometry().near).toBe(near);
  });
  test('los focos calientan la piedra y el agua de noche y de día no cambian nada', () => {
    const u = SPRAY.uLight.value, keep = u.clone();
    u.setRGB(0.2, 0.2, 0.3); floodlight(0); expect(FLOOD.stone.getHex(THREE.LinearSRGBColorSpace)).toBe(0xffffff); expect(FLOOD.pool.r).toBe(1); expect(u.r).toBeCloseTo(0.2, 6); expect(u.b).toBeCloseTo(0.3, 6);
    floodlight(1); expect(FLOOD.stone.r).toBeGreaterThan(FLOOD.stone.b); expect(FLOOD.stone.b).toBeGreaterThan(1.5); expect(u.r).toBeGreaterThan(0.5);
    floodlight(0); expect(FLOOD.stone.r).toBe(1); u.copy(keep);
  });
});
