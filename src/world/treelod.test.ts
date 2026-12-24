import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { TreeSplit } from './treelod';

const hi = [new THREE.BoxGeometry(1, 4, 1), new THREE.SphereGeometry(2, 12, 8)], lo = [new THREE.BoxGeometry(1, 4, 1), new THREE.IcosahedronGeometry(2)];
/** Cuatro árboles en fila (cada 100 m; el último, el doble de grande), con tronco y copa. */
function row() {
  const g = new THREE.Group(), ims = hi.map((h) => { const im = new THREE.InstancedMesh(h, new THREE.MeshBasicMaterial(), 4); im.castShadow = true; g.add(im); return im; }), m = new THREE.Matrix4(), c = new THREE.Color();
  for (const im of ims) for (let i = 0; i < 4; i++) { im.setMatrixAt(i, m.compose(new THREE.Vector3(i * 100, 1, 0), new THREE.Quaternion(), new THREE.Vector3().setScalar(i === 3 ? 2 : 1))); im.setColorAt(i, c.setRGB(i / 4, 0, 0)); }
  return { g, ims, split: new TreeSplit(g, ims, hi, lo) };
}
const xs = (im: THREE.InstancedMesh, n = im.count) => Array.from({ length: n }, (_, i) => im.instanceMatrix.array[i * 16 + 12]);

describe('detalle árbol por árbol', () => {
  test('todos empiezan con la versión ligera y la completa ni está en la escena', () => {
    const { g, ims, split } = row();
    expect(ims.map((im) => im.geometry)).toEqual(lo); expect(split.full.map((f) => f.geometry)).toEqual(hi);
    expect(split.update(40, 1000, 0)).toBe(false); expect(g.children.length).toBe(2); expect(split.count).toBe(0);
  });

  test('el cercano pasa a la completa con su sitio y su color, y vuelve intacto al alejarse', () => {
    const { g, ims, split } = row(), before = ims.map((im) => [...im.instanceMatrix.array]);
    expect(split.update(40, 110, 0)).toBe(true); expect(split.count).toBe(1); expect(g.children.length).toBe(4);
    for (const f of split.full) { expect(xs(f)).toEqual([100]); expect(f.instanceColor!.array[0]).toBeCloseTo(0.25, 5); expect(f.castShadow).toBe(true); }
    for (const im of ims) { expect(xs(im, 4)).toEqual([0, 0, 200, 300]); expect(im.instanceMatrix.array[16]).toBe(0); }      // en la ligera queda encogido a un punto: no se dibuja dos veces
    expect(split.update(40, 1000, 0)).toBe(true); expect(split.count).toBe(0); expect(g.children.length).toBe(2);
    ims.forEach((im, k) => expect([...im.instanceMatrix.array]).toEqual(before[k]));
  });

  test('cuenta la distancia al coche o a la cámara, y los grandes entran desde más lejos', () => {
    const { split } = row();
    split.update(40, 0, 0, 200, 0); expect(xs(split.full[0])).toEqual([0, 200]);
    split.update(40, 230, 0); expect(xs(split.full[0])).toEqual([200, 300]);                            // el de 300 m mide el doble: 70 m bastan
  });

  test('en el borde no va y viene: hay un 6 % de holgura', () => {
    const { split } = row();
    split.update(40, 41, 0); expect(split.count).toBe(0);
    split.update(40, 39, 0); expect(split.count).toBe(1);
    expect(split.update(40, 41, 0)).toBe(false); split.update(40, 43, 0); expect(split.count).toBe(0);
  });

  test('con las sombras apagadas, lo que se añade tampoco da sombra', () => {
    const { ims, split } = row(); ims.forEach((im) => { im.castShadow = false; });
    split.update(40, 0, 0); expect(split.full.some((f) => f.castShadow)).toBe(false);
  });

  test('lo que hay en la gráfica acaba siendo lo mismo, aunque lleguen muchos cambios seguidos sin dibujar entre medias', () => {
    const n = 300, g = new THREE.Group(), m = new THREE.Matrix4(), ims = hi.map((h) => { const im = new THREE.InstancedMesh(h, new THREE.MeshBasicMaterial(), n); for (let i = 0; i < n; i++) im.setMatrixAt(i, m.makeTranslation(i * 5, 0, 0)); return im; });
    const split = new TreeSplit(g, ims, hi, lo), all = [...ims, ...split.full], gpu = all.map((im) => Float32Array.from(im.instanceMatrix.array));
    const draw = () => all.forEach((im, k) => {                                           // lo que hace Three al dibujar: sube los trozos apuntados o, si no hay ninguno, todo
      const b = im.instanceMatrix, a = b.array as Float32Array; if (!b.updateRanges.length) gpu[k].set(a); else for (const r of b.updateRanges) gpu[k].set(a.subarray(r.start, r.start + r.count), r.start); b.clearUpdateRanges();
    });
    for (const xs of [[600, 620, 640], [900, 100, 905, 910], [400], [1400, 1395, 1390, 20]]) {
      for (const x of xs) split.update(200, x, 0);
      for (const im of all) expect(im.instanceMatrix.updateRanges.length).toBeLessThan(50);
      draw(); ims.forEach((im, k) => expect(gpu[k]).toEqual(im.instanceMatrix.array as Float32Array)); split.full.forEach((f, k) => expect(gpu[2 + k].subarray(0, f.count * 16)).toEqual((f.instanceMatrix.array as Float32Array).subarray(0, f.count * 16)));
    }
  });
});
