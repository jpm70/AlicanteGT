import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { inPalm, makePalmCrown, makeTrunk, TRUNKS, type PalmKind } from './palmtrees';
import { leafLevels, leafMaterial } from './trees';

const KINDS: PalmKind[] = ['date', 'canary', 'fan'];
const tris = (g: THREE.BufferGeometry) => g.index!.count / 3;
const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const wide = ({ min, max }: THREE.Box3) => Math.max(-min.x, max.x, -min.z, max.z);

describe('palmeras de las calles', () => {
  test('sin números rotos y con los mismos datos que los árboles: no hay nada nuevo que compilar', () => {
    for (const k of KINDS) for (const far of [false, true]) for (const [g, names] of [[makeTrunk(k, far), ['color', 'normal', 'position', 'uv']], [makePalmCrown(k, far), ['aOcc', 'color', 'normal', 'position', 'uv']]] as const) {
      expect(Object.keys(g.attributes).sort()).toEqual([...names]); const n = g.attributes.position.count;
      for (const a of Object.values(g.attributes)) { expect(a.count).toBe(n); expect((a.array as Float32Array).every(Number.isFinite)).toBe(true); }
      expect(Math.max(...g.index!.array)).toBeLessThan(n);
    }
  });

  test('cada cara de la copa cae entera en una casilla de la imagen: no se cuela la hoja de al lado', () => {
    const cells = (['date', 'canary', 'fan', 'fanold', 'fandead', 'fruit', 'dead', 'spear', 'boots', 'thatch', 'stem'] as const).map((c) => [...inPalm(c, 0, 0), ...inPalm(c, 1, 1)]);
    for (const k of KINDS) for (const far of [false, true]) {
      const g = makePalmCrown(k, far), uv = g.attributes.uv, I = g.index!;
      for (let t = 0; t < I.count; t += 3) {
        const p = [0, 1, 2].map((e) => [uv.getX(I.getX(t + e)), uv.getY(I.getX(t + e))]), e = 1e-5;
        if (!cells.some(([a, b, c, d]) => p.every(([u, v]) => u > a - e && u < c + e && v > b - e && v < d + e))) throw new Error(`${k} ${far ? 'de lejos' : ''}: cara ${t / 3} fuera de su casilla ${JSON.stringify(p)}`);
      }
    }
  });

  test('el tronco mira hacia fuera, arranca en el suelo y acaba donde nace la copa', () => {
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3();
    for (const k of KINDS) for (const far of [false, true]) {
      const g = makeTrunk(k, far), T = TRUNKS[k], p = g.attributes.position, n = g.attributes.normal, I = g.index!, b = box(g); let bad = 0;
      for (let t = 0; t < I.count; t += 3) { A.fromBufferAttribute(p, I.getX(t)); B.fromBufferAttribute(p, I.getX(t + 1)); C.fromBufferAttribute(p, I.getX(t + 2)); N.fromBufferAttribute(n, I.getX(t)); if (B.sub(A).cross(C.sub(A)).dot(N) < 0) bad++; }
      expect(bad).toBe(0); expect(Math.abs(b.min.y)).toBeLessThan(0.04); expect(b.max.y).toBeGreaterThan(T.h - 0.01); expect(b.max.y).toBeLessThan(T.h + 0.3);
      const tip = new Map<string, number>(); for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - T.h) < 0.01) tip.set(`${p.getX(i).toFixed(3)},${p.getZ(i).toFixed(3)}`, p.getX(i)); expect(Math.abs([...tip.values()].reduce((s, x) => s + x, 0) / tip.size - T.lean)).toBeLessThan(0.03); expect(tip.size).toBeGreaterThan(4);      // la punta, donde WorldScene pone la copa
    }
  });

  test('cada copa con su porte: la datilera y la canaria anchas y en surtidor, la washingtonia pequeña y con barba', () => {
    const size: Record<PalmKind, [number, number, number, number, number, number]> = { date: [3, 4.4, 2.2, 4.6, -4.2, -1.8], canary: [3, 4.8, 2.4, 5, -4.4, -1.8], fan: [1.4, 2.7, 1.2, 2.6, -3.2, -1.3] };
    for (const k of KINDS) { const [w0, w1, t0, t1, b0, b1] = size[k]; for (const far of [false, true]) { const b = box(makePalmCrown(k, far)), w = wide(b); expect(w).toBeGreaterThan(w0); expect(w).toBeLessThan(w1); expect(b.max.y).toBeGreaterThan(t0); expect(b.max.y).toBeLessThan(t1); expect(b.min.y).toBeGreaterThan(b0); expect(b.min.y).toBeLessThan(b1); } }
  });

  test('de lejos, la misma silueta con muchas menos caras', () => {
    const most: Record<PalmKind, [number, number]> = { date: [1700, 360], canary: [2100, 480], fan: [1600, 240] };
    for (const k of KINDS) {
      const near = [makeTrunk(k), makePalmCrown(k)], far = [makeTrunk(k, true), makePalmCrown(k, true)], sum = (g: THREE.BufferGeometry[]) => tris(g[0]) + tris(g[1]);
      expect(sum(near)).toBeLessThan(most[k][0]); expect(sum(far)).toBeLessThan(most[k][1]);
      const a = box(near[1]), b = box(far[1]); expect(Math.abs(wide(a) / wide(b) - 1)).toBeLessThan(0.2); expect(Math.abs(a.max.y - b.max.y)).toBeLessThan(0.7); expect(Math.abs(a.min.y - b.min.y)).toBeLessThan(1);
    }
  });

  test('en el centro de la copa hay menos luz que en las puntas', () => {
    for (const k of KINDS) { const g = makePalmCrown(k), p = g.attributes.position, o = g.attributes.aOcc, mean = (f: (d: number) => boolean) => { let s = 0, n = 0; for (let i = 0; i < p.count; i++) if (f(Math.hypot(p.getX(i), p.getY(i), p.getZ(i)))) { s += o.getX(i); n++; } return s / n; }, R = wide(box(g)); expect(mean((d) => d < R * 0.3)).toBeLessThan(mean((d) => d > R * 0.75) * 0.75); }
  });

  test('árboles y palmeras comparten sombreador: lo que los distingue no está en el texto', () => {
    const text = (sway: [number, number, number], under: number) => {
      const m = leafMaterial(new THREE.Texture(), { value: 0 }, sway, under), sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
      m.onBeforeCompile(sh, null as unknown as THREE.WebGLRenderer); return [m.customProgramCacheKey(), sh.vertexShader, sh.fragmentShader, sh.uniforms] as const;
    }, a = text([1.9, 0.10, 0.02], 0), b = text([3.6, 0.30, 0], 0.7);
    expect(a.slice(0, 3)).toEqual(b.slice(0, 3)); expect((b[3].uSway.value as THREE.Vector3).toArray()).toEqual([3.6, 0.30, 0]); expect([a[3].uUnder.value, b[3].uUnder.value]).toEqual([0, 0.7]);
    for (const s of ['uSway.x', 'uSway.y * k * k', 'uSway.z']) expect(a[1]).toContain(s); expect(a[2]).toContain('directLight.color *= occ.x * (1.0 - away)');
  });

  test('las imágenes están y miden lo que se espera', async () => {
    const size = async (n: string) => { const b = new DataView(await Bun.file(`${import.meta.dir}/../../public/world/trees/${n}`).arrayBuffer()), tag = String.fromCharCode(...[12, 13, 14, 15].map((i) => b.getUint8(i))); return tag === 'VP8X' ? [1 + (b.getUint32(24, true) & 0xffffff), 1 + (b.getUint32(26, true) >> 8 & 0xffffff)] : tag === 'VP8L' ? [1 + (b.getUint32(21, true) & 0x3fff), 1 + (b.getUint32(21, true) >> 14 & 0x3fff)] : [b.getUint16(26, true) & 0x3fff, b.getUint16(28, true) & 0x3fff]; };
    expect(await size('palms.webp')).toEqual(await size('leaves.webp')); expect(await size('palmbark.webp')).toEqual([1024, 512]); expect(leafLevels).toBeFunction();                       // el atlas se parte en versiones reducidas igual que el de los árboles
  });
});
