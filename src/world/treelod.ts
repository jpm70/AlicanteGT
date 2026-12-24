import * as THREE from 'three';

/**
 * Apunta que ese trozo ha cambiado y hay que subirlo a la gráfica. Si se acumulan muchos sin dibujarse se juntan en uno que los abarca a todos: vaciar la lista (que para Three
 * es «súbelo entero») no vale, porque el siguiente cambio que llegara antes de dibujar sería el único que se subiría.
 */
function mark(b: THREE.InstancedBufferAttribute, start: number, count: number) {
  b.addUpdateRange(start, count); b.needsUpdate = true;
  if (b.updateRanges.length > 48) { let s = Infinity, e = 0; for (const r of b.updateRanges) { s = Math.min(s, r.start); e = Math.max(e, r.start + r.count); } b.clearUpdateRanges(); b.addUpdateRange(s, e - s); }
}

/**
 * Detalle árbol por árbol. Los de una especie y trozo de tesela van en mallas instanciadas con la versión ligera, y los que están cerca del coche o de la cámara pasan a otras
 * con la completa. Antes se decidía por trozos de 333 m: con el coche dentro de uno se dibujaban con todo su detalle más de mil árboles que no se distinguían, y en gráficas
 * modestas eso era la cuarta parte del fotograma.
 */
export class TreeSplit {
  /** Mallas de detalle completo (una por pieza: tronco, copa…); dibujan solo los `count` cercanos. */
  readonly full: THREE.InstancedMesh[] = [];
  /** Cuántos hay ahora con detalle completo. */
  count = 0;
  private readonly mats: Float32Array[] = [];
  private readonly near: Uint8Array;
  private readonly at: Float32Array;                                                // x, z y tamaño de cada árbol

  /** `light`: mallas ya rellenas con todos los árboles; se quedan con la versión ligera `lo`. `hi`: geometría completa de cada pieza. Las completas solo están en `group` cuando dibujan algo. */
  constructor(private readonly group: THREE.Object3D, private readonly light: THREE.InstancedMesh[], hi: THREE.BufferGeometry[], lo: THREE.BufferGeometry[]) {
    const n = light[0].count; this.near = new Uint8Array(n); this.at = new Float32Array(n * 3);
    light.forEach((im, k) => {
      const all = (im.instanceMatrix.array as Float32Array).slice(0, n * 16); this.mats.push(all);
      if (!k) for (let i = 0; i < n; i++) this.at.set([all[i * 16 + 12], all[i * 16 + 14], Math.min(2.2, Math.max(1, Math.hypot(all[i * 16], all[i * 16 + 1], all[i * 16 + 2])))], i * 3);
      im.geometry = hi[k]; im.computeBoundingSphere(); im.boundingSphere!.radius += 3; im.geometry = lo[k];                                  // esfera de todos, con margen para el viento
      const f = new THREE.InstancedMesh(hi[k], im.material, n); f.count = 0; f.name = im.name; f.castShadow = im.castShadow; f.receiveShadow = im.receiveShadow; f.boundingSphere = im.boundingSphere;
      if (im.instanceColor) f.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      for (const m of [im, f]) { m.frustumCulled = true; m.matrixAutoUpdate = false; m.userData.bs = true; m.userData.cs = im.castShadow; }
      this.full.push(f);
    });
  }

  /** Pasa a detalle completo los que estén a menos de `R` metros (más si son grandes) de alguno de los dos puntos. Devuelve si ha cambiado algo. */
  update(R: number, x0: number, z0: number, x1 = x0, z1 = z0): boolean {
    const { near, at, light, full, mats } = this, moved: number[] = [];
    for (let i = 0; i < near.length; i++) {
      const x = at[i * 3], z = at[i * 3 + 1], r = R * at[i * 3 + 2] * (near[i] ? 1.06 : 1), d = Math.min((x - x0) ** 2 + (z - z0) ** 2, (x - x1) ** 2 + (z - z1) ** 2);      // 6 % de holgura: no va y viene en el borde
      if ((d < r * r) !== !!near[i]) { near[i] ^= 1; moved.push(i); }
    }
    if (!moved.length) return false;
    light.forEach((im, k) => {
      const m = im.instanceMatrix, a = m.array as Float32Array, f = full[k], fm = f.instanceMatrix.array as Float32Array, c = im.instanceColor?.array, fc = f.instanceColor?.array as Float32Array | undefined;
      for (const i of moved) { if (near[i]) a.fill(0, i * 16, i * 16 + 16); else a.set(mats[k].subarray(i * 16, i * 16 + 16), i * 16); mark(m, i * 16, 16); }      // el que pasa a la otra malla se encoge aquí a un punto
      let j = 0; for (let i = 0; i < near.length; i++) if (near[i]) { fm.set(mats[k].subarray(i * 16, i * 16 + 16), j * 16); if (c && fc) for (let q = 0; q < 3; q++) fc[j * 3 + q] = c[i * 3 + q]; j++; }
      f.count = this.count = j; if (j) { mark(f.instanceMatrix, 0, j * 16); if (f.instanceColor) mark(f.instanceColor, 0, j * 3); }
      if (j && !f.parent) { f.castShadow = light[0].castShadow && f.userData.cs; this.group.add(f); } else if (!j && f.parent) this.group.remove(f);      // el tronco siempre da sombra: si no la da, están apagadas
    });
    return true;
  }

  dispose() { for (const f of this.full) f.dispose(); }
}
