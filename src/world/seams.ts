import * as THREE from 'three';

/**
 * Faldón de las uniones entre teselas. Cada malla viene redondeada a su propia rejilla (~6 cm), así que en el borde el suelo de una tesela se quedaba hasta 3 cm corto
 * o a otra altura que el de la vecina, y por la rendija se veía el cielo: una línea blanca que cruzaba la calle. Del borde de cada malla cuelga una tira que pasa por
 * debajo de la vecina. Su sombreado (normal y ortofoto de fuera de la tesela) lo iguala makeOrthoMaterial.
 */

/** Hasta dónde baja y cuánto sale de la tesela (m), y qué se considera «en el borde». */
const DROP = 0.3, OUT = 0.06, NEAR = 0.05;
export const SEAM_MESHES = new Set(['Ground', 'Road', 'Sidewalk', 'Park', 'Sand', 'Water']);

/** Añade el faldón a `geo` (malla de la tesela que ocupa [x0, x0+size]×[z0, z0+size]). Mundo = posición × scale + offset. Devuelve cuántas aristas lo llevan. */
export async function addSeams(geo: THREE.BufferGeometry, scale: { x: number; y: number; z: number }, offset: { x: number; y: number; z: number }, x0: number, z0: number, size: number, pause?: () => Promise<void>): Promise<number> {
  const pos = geo.attributes.position, idx = geo.index;
  if (!idx) return 0;
  const n0 = pos.count, side = new Uint8Array(n0);                            // 1 oeste, 2 este, 4 norte, 8 sur
  let any = 0;
  for (let v = 0; v < n0; v++) {
    if (pause && v % 8192 === 8191) await pause();
    const x = pos.getX(v) * scale.x + offset.x - x0, z = pos.getZ(v) * scale.z + offset.z - z0;
    any |= side[v] = (Math.abs(x) < NEAR ? 1 : 0) | (Math.abs(x - size) < NEAR ? 2 : 0) | (Math.abs(z) < NEAR ? 4 : 0) | (Math.abs(z - size) < NEAR ? 8 : 0);
  }
  if (!any) return 0;
  const ia = idx.array, from: number[] = [], out: number[] = [], tris: number[] = [];      // vértice de origen y lado de cada vértice nuevo
  for (let t = 0; t < ia.length; t += 3) {
    if (pause && t % 24576 === 24573) await pause();
    for (let e = 0; e < 3; e++) {
      const a = ia[t + e], b = ia[t + ((e + 1) % 3)], s = side[a] & side[b];
      if (!s || a === b) continue;
      const k = n0 + from.length;
      from.push(a, b); out.push(s, s);
      tris.push(b, a, k, b, k, k + 1);                                        // mira hacia fuera, como la cara de la que cuelga
    }
  }
  if (!from.length) return 0;
  const total = n0 + from.length, Q = new Float32Array(total * 3);
  for (let v = 0; v < n0; v++) { if (pause && v % 8192 === 8191) await pause(); Q[v * 3] = pos.getX(v); Q[v * 3 + 1] = pos.getY(v); Q[v * 3 + 2] = pos.getZ(v); }
  for (let i = 0; i < from.length; i++) {
    const v = from[i], o = (n0 + i) * 3, s = out[i];
    Q[o] = Q[v * 3] + (((s & 2 ? OUT : 0) - (s & 1 ? OUT : 0)) / scale.x);
    Q[o + 1] = Q[v * 3 + 1] - DROP / scale.y;
    Q[o + 2] = Q[v * 3 + 2] + (((s & 8 ? OUT : 0) - (s & 4 ? OUT : 0)) / scale.z);
  }
  for (const name of Object.keys(geo.attributes)) {
    if (name === 'position') continue;
    if (pause) await pause();
    const a = geo.attributes[name] as THREE.BufferAttribute | THREE.InterleavedBufferAttribute, s = a.itemSize, il = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute;
    const src = il ? (a as THREE.InterleavedBufferAttribute).data.array : (a as THREE.BufferAttribute).array, st = il ? (a as THREE.InterleavedBufferAttribute).data.stride : s, of = il ? (a as THREE.InterleavedBufferAttribute).offset : 0;
    const arr = new (src.constructor as new (n: number) => Float32Array)(total * s);
    if (il) for (let v = 0; v < n0; v++) for (let c = 0; c < s; c++) arr[v * s + c] = src[v * st + of + c]; else arr.set(src.subarray(0, n0 * s) as Float32Array);
    for (let i = 0; i < from.length; i++) for (let c = 0; c < s; c++) arr[(n0 + i) * s + c] = src[from[i] * st + of + c];
    geo.setAttribute(name, new THREE.BufferAttribute(arr, s, a.normalized));
  }
  geo.setAttribute('position', new THREE.BufferAttribute(Q, 3));
  const I = total > 65535 ? new Uint32Array(ia.length + tris.length) : new Uint16Array(ia.length + tris.length);
  I.set(ia); I.set(tris, ia.length);
  geo.setIndex(new THREE.BufferAttribute(I, 1));
  return from.length / 2;
}
