import * as THREE from 'three';
import { applyFoliageWind } from './wind';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Hoja de palmera pinnada: raquis arqueado con foliolos en V que cuelgan hacia fuera. Eje +Z hacia delante, +Y arriba. */
function makeFrond(len: number, pairs: number, leafLen: number, droop: number, rise: number, base: THREE.Color, tip: THREE.Color, old = 0, seg = 3): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  const tri = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, ca: THREE.Color, cb: THREE.Color, cd: THREE.Color) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z);
    col.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cd.r, cd.g, cd.b);
  };
  const at = (t: number) => new THREE.Vector3(0, rise * t - droop * t * t * len, len * t);
  const tangent = (t: number) => at(Math.min(t + 0.01, 1)).sub(at(Math.max(t - 0.01, 0))).normalize();
  const dark = base.clone().multiplyScalar(0.8);
  // raquis
  for (let i = 0; i < seg; i++) {
    const t0 = i / seg, t1 = (i + 1) / seg;
    const w0 = 0.05 * (1 - t0 * 0.8), w1 = 0.05 * (1 - t1 * 0.8);
    const p0 = at(t0), p1 = at(t1);
    const a = new THREE.Vector3(p0.x - w0, p0.y, p0.z), b = new THREE.Vector3(p0.x + w0, p0.y, p0.z);
    const d = new THREE.Vector3(p1.x - w1, p1.y, p1.z), e = new THREE.Vector3(p1.x + w1, p1.y, p1.z);
    tri(a, b, d, dark, dark, dark);
    tri(b, e, d, dark, dark, dark);
  }
  // foliolos
  for (let k = 0; k < pairs; k++) {
    const t = 0.12 + (k / (pairs - 1)) * 0.86;
    const p = at(t);
    const tan = tangent(t);
    const L = leafLen * Math.pow(Math.sin(Math.PI * Math.min(t * 0.92 + 0.04, 1)), 0.55);
    const w = 0.09;                                                                                        // foliolos finos (como los de la datilera canaria)
    c.copy(base).lerp(tip, t); c.multiplyScalar(0.88 + 0.24 * ((k * 53) % 7) / 6);
    if (old > 0) c.lerp(new THREE.Color(0x8a7a3c), old * (0.55 + 0.4 * t));                               // hojas viejas: amarillo pajizo
    for (const side of [-1, 1]) {
      const v = 0.55 - 0.25 * t - 0.2 * old;                // apertura en V (más cerrada hacia la punta; las hojas viejas cuelgan casi rectas)
      const out = new THREE.Vector3(side * Math.cos(v) * L, Math.sin(v) * L * 0.55 - L * (0.5 + 0.35 * old), 0.35 * L);
      const tipP = p.clone().add(out);
      const a = p.clone().addScaledVector(tan, -w), b = p.clone().addScaledVector(tan, w);
      const mid = p.clone().addScaledVector(out, 0.5); mid.y += 0.07 * L - 0.05 * L * (k % 2);                                   // pliegue central del foliolo: da volumen y brillo
      const cm = c.clone().lerp(tip, 0.25), ct = c.clone().lerp(tip, 0.55);
      tri(a, mid, tipP, c, cm, ct);                                                                          // dos triángulos con pliegue central (volumen sin pasar de ~850 triángulos por copa)
      tri(mid, b, tipP, cm, c, ct);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Hoja barata para palmeras lejanas: raquis curvo con dos bandas anchas (una a cada lado), 12 triángulos; da una copa llena sin los foliolos sueltos. */
function makeBladeFrond(len: number, droop: number, rise: number, base: THREE.Color, tip: THREE.Color, width: number): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], seg = 3;
  const at = (t: number) => new THREE.Vector3(0, rise * t - droop * t * t * len, len * t);
  const c = new THREE.Color();
  const push = (v: THREE.Vector3, k: number) => { pos.push(v.x, v.y, v.z); c.copy(base).lerp(tip, k); col.push(c.r, c.g, c.b); };
  for (let i = 0; i < seg; i++) {
    const t0 = 0.08 + (i / seg) * 0.9, t1 = 0.08 + ((i + 1) / seg) * 0.9;
    const w0 = width * Math.pow(Math.sin(Math.PI * Math.min(t0 * 0.95 + 0.03, 1)), 0.6), w1 = width * Math.pow(Math.sin(Math.PI * Math.min(t1 * 0.95 + 0.03, 1)), 0.6);
    const p0 = at(t0), p1 = at(t1);
    for (const side of [-1, 1]) {
      const a = p0.clone(), b = p1.clone(), a2 = p0.clone().add(new THREE.Vector3(side * w0, -w0 * 0.55, w0 * 0.2)), b2 = p1.clone().add(new THREE.Vector3(side * w1, -w1 * 0.55, w1 * 0.2));
      push(a, t0); push(b, t1); push(a2, t0 + 0.1); push(b, t1); push(b2, t1 + 0.1); push(a2, t0 + 0.1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Hoja de las palmeras bajas de los parterres: pecíolo largo y arqueado y abanico casi redondo, abierto hasta la mitad en segmentos estrechos cuyas puntas cuelgan. Eje +Z hacia fuera, +Y arriba. */
function lowLeaf(lift: number, reach: number, R: number, segs: number, seed: number, far: boolean): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], rnd = (k: number) => { const v = Math.sin(k * 12.9898 + seed * 4.137) * 43758.5453; return v - Math.floor(v); };
  const tri = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, ca: THREE.Color, cb = ca, cd = cb) => { for (const [v, c] of [[a, ca], [b, cb], [d, cd]] as const) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); } };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), cs = Math.cos(lift), sn = Math.sin(lift), sag = 0.34 * reach * cs;
  const at = (t: number) => V(0, reach * sn * t - sag * t * t, reach * cs * t), stem = new THREE.Color(0x5f7440), foot = new THREE.Color(0x6e5c3c);
  const N = far ? 1 : 4;
  for (let i = 0; i < N; i++) {                                                                          // pecíolo: dos tiras en cruz que se afinan
    const t0 = i / N, t1 = (i + 1) / N, a = at(t0), b = at(t1), w0 = 0.03 - 0.016 * t0, w1 = 0.03 - 0.016 * t1, c0 = foot.clone().lerp(stem, Math.min(1, t0 * 3)), c1 = foot.clone().lerp(stem, Math.min(1, t1 * 3));
    for (const [ux, uy] of far ? [[1, 0]] : [[1, 0], [0, 1]]) {
      const p = a.clone().add(V(-ux * w0, -uy * w0, 0)), q = a.clone().add(V(ux * w0, uy * w0, 0)), u = b.clone().add(V(-ux * w1, -uy * w1, 0)), v = b.clone().add(V(ux * w1, uy * w1, 0));
      tri(p, q, v, c0, c0, c1); tri(p, v, u, c0, c1, c1);
    }
  }
  const C = at(1), T = at(1).sub(at(0.94)).normalize(), el = Math.asin(T.y) - 0.25, D = V(0, Math.sin(el), Math.cos(el)), up = V(0, Math.cos(el), -Math.sin(el)), open = 2.15;      // plano del abanico: sigue al pecíolo, algo más caído
  const pt = (phi: number, k: number, h: number) => {                                                    // punto a k radios del centro; cuanto más lejos, más cuelga
    const v = C.clone().addScaledVector(D, Math.cos(phi) * k * R).add(V(Math.sin(phi) * k * R, 0, 0)).addScaledVector(up, h * R);
    v.y -= R * (0.16 * k * k + 1.5 * Math.max(0, k - 0.62) ** 1.5); return v;
  };
  const inner = new THREE.Color(0x2b4427), outer = new THREE.Color(0x4c6a38), dry = new THREE.Color(0x94804f), c = new THREE.Color();
  for (let j = 0; j < segs; j++) {
    const p0 = -open + (2 * open * j) / segs, p1 = -open + (2 * open * (j + 1)) / segs, pm = (p0 + p1) / 2, hw = (p1 - p0) / 2, L = 0.88 + 0.24 * rnd(j) - 0.12 * Math.abs(pm) / open, k = 0.8 + 0.4 * rnd(j + 0.5);
    const ci = inner.clone().multiplyScalar(k), co = outer.clone().multiplyScalar(k), ct = (rnd(j + 0.3) < 0.35 ? c.copy(dry) : c.copy(outer).lerp(dry, 0.25)).clone().multiplyScalar(k);
    if (far) { const e0 = pt(p0, 0.62 * L, 0), e1 = pt(p1, 0.62 * L, 0); tri(C, e0, e1, ci, co, co); tri(e0, pt(pm, 1.08 * L, 0), e1, co, ct, co); continue; }
    const e0 = pt(p0, 0.5 * L, 0), e1 = pt(p1, 0.5 * L, 0), m = pt(pm, 0.5 * L, -0.05), a = pt(pm - hw * 0.42, 0.8 * L, 0), b = pt(pm + hw * 0.42, 0.8 * L, 0), t = pt(pm + (rnd(j + 0.7) - 0.5) * 0.1, 1.12 * L, 0);
    tri(C, e0, m, ci, co, ci); tri(C, m, e1, ci, ci, co);                                                // plegado en V hasta la mitad…
    tri(e0, a, m, co, co, ci); tri(m, a, b, ci, co, co); tri(m, b, e1, ci, co, co); tri(a, t, b, co, ct, co);      // …y suelto, cada vez más estrecho, hasta la punta
  }
  return solid(pos, col);
}

function solid(pos: number[], col: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Largo del tronco de la palmera baja (m): lo que no asoma queda enterrado, así los restos de hojas no se estiran al cambiar de altura. */
export const LOW_TRUNK = 2.6;
/** Palmera baja de abanico de los parterres de la plaza de Gabriel Miró (de una foto del sitio): tronco grueso forrado por los restos de las hojas viejas, en espiral, y copa ancha a la altura de la vista. El origen es la punta del tronco. */
export function makeLowPalm(far = false): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  const pos: number[] = [], col: number[] = [], rnd = (k: number) => { const v = Math.sin(k * 78.233) * 43758.5453; return v - Math.floor(v); }, A = 2.399963;
  const dark = new THREE.Color(0x33241a), bark = new THREE.Color(0x7a5236), pale = new THREE.Color(0xa58f74);
  const put = (r: number, a: number, y: number, c: THREE.Color, k = 1) => { pos.push(Math.sin(a) * r, y, Math.cos(a) * r); col.push(c.r * k, c.g * k, c.b * k); };
  const S = far ? 6 : 10, rad = (y: number) => 0.19 + 0.05 * Math.max(0, -y / LOW_TRUNK) - 0.07 * Math.max(0, 1 + y / 0.3);
  for (let i = 0; i < S; i++) for (const [y0, y1] of far ? [[-LOW_TRUNK, 0]] : [[-LOW_TRUNK, -1.2], [-1.2, -0.3], [-0.3, 0.06]]) {      // el tronco, oscuro, detrás de los restos
    const a0 = (i / S) * Math.PI * 2, a1 = ((i + 1) / S) * Math.PI * 2, c = far ? bark : dark, f = far ? 1.25 : 1;
    put(rad(y0) * f, a0, y0, c); put(rad(y0) * f, a1, y0, c); put(rad(y1) * f, a1, y1, c); put(rad(y0) * f, a0, y0, c); put(rad(y1) * f, a1, y1, c); put(rad(y1) * f, a0, y1, c);
  }
  if (!far) for (let k = 0; k < 110; k++) {                                                              // base de cada hoja vieja: sube pegada, se abre hacia fuera y acaba deshilachada
    const y = -(k + 0.5) / 110 * (LOW_TRUNK - 0.1), a = k * A, r0 = rad(y) - 0.01, q = rnd(k), H = 0.17 + 0.10 * rnd(k + 0.3), out = 0.06 + 0.07 * rnd(k + 0.6), w = 0.42 + 0.12 * q, c = bark.clone().lerp(dark, 0.55 * rnd(k + 0.9)), t = pale.clone().lerp(bark, 0.5 * q);
    const lo = (s: number) => put(r0, a + s * w, y - 0.05, c, 0.55), mi = (s: number) => put(r0 + out * 0.45, a + s * w * 0.8, y + H * 0.55, c), hi = (s: number, d: number) => put(r0 + out * (1 + 0.5 * d), a + s * w * 0.55, y + H * (1 - 0.3 * d), t);
    lo(-1); lo(1); mi(1); lo(-1); mi(1); mi(-1); mi(-1); mi(0.1); hi(-0.9, q); mi(-0.1); mi(1); hi(0.7, 1 - q);
  }
  const n = far ? 13 : 24, leaves: THREE.BufferGeometry[] = [];
  for (let k = 0; k < n; k++) {
    const u = k / (n - 1), g = lowLeaf(0.42 + 0.95 * u ** 1.3 + 0.12 * (rnd(k) - 0.5), (1.35 - 0.35 * u) * (0.88 + 0.24 * rnd(k + 0.4)), 0.8 - 0.12 * u, far ? 7 : 18, k, far);
    g.translate(0, -0.55 * (1 - u), 0.17 - 0.1 * u); g.rotateY(k * A);                                   // las de abajo, más viejas, salen del costado del tronco
    leaves.push(g);
  }
  const crown = mergeGeometries(leaves)!; leaves.forEach((g) => g.dispose());
  return { trunk: solid(pos, col), crown };
}

/** Mata de kentias de los parterres de la misma plaza: tres pies finos de distinta altura, con hojas de pluma largas y arqueadas, verde oscuro. El origen, en el suelo. */
export function makeKentia(far = false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], base = new THREE.Color(0x1f3d1c), tip = new THREE.Color(0x4c7434), stem = new THREE.Color(0x5c6b48), rnd = (k: number) => { const v = Math.sin(k * 45.164) * 43758.5453; return v - Math.floor(v); };
  for (const [x, z, H, n, s] of [[0, 0, 2.0, 10, 0], [0.42, 0.28, 1.25, 8, 20], [-0.36, 0.34, 0.55, 8, 40]]) {
    const t = new THREE.CylinderGeometry(0.045, 0.075, H + 0.3, far ? 3 : 5, 1, true).toNonIndexed(), c = new Float32Array(t.attributes.position.count * 3); t.deleteAttribute('uv');
    for (let i = 0; i < c.length; i += 3) c.set([stem.r, stem.g, stem.b], i);
    t.setAttribute('color', new THREE.BufferAttribute(c, 3)); t.translate(x, (H - 0.3) / 2, z); parts.push(t);
    for (let k = 0; k < n; k += far ? 2 : 1) {
      const u = k / (n - 1), q = k + s, len = (2.0 - 0.3 * u) * (0.85 + 0.3 * rnd(q)), rise = 0.7 + 1.0 * u, droop = 0.34 - 0.12 * u;
      const f = far ? makeBladeFrond(len, droop, rise, base, tip, 0.62) : makeFrond(len, 13, 0.62, droop, rise, base, tip, q === 41 ? 0.9 : 0, 3);
      f.rotateX(-(0.10 + 0.60 * u)); f.rotateY(q * 2.399963 + 0.5 * rnd(q + 0.5)); f.translate(x, H - 0.12 * (1 - u), z);
      parts.push(f);
    }
  }
  const g = mergeGeometries(parts)!; parts.forEach((p) => p.dispose());
  return g;
}

/** Cica de los Luceros: un tronco corto y una corona de hojas rígidas, como un plumero abierto. El origen, en el suelo. */
export function makeCycad(far = false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], base = new THREE.Color(0x3a6a30), tip = new THREE.Color(0x7aa858), bark = new THREE.Color(0x5a4a36), rnd = (k: number) => { const v = Math.sin(k * 45.164) * 43758.5453; return v - Math.floor(v); };
  const t = new THREE.CylinderGeometry(0.15, 0.19, 0.62, far ? 5 : 8, 1, true).toNonIndexed(), c = new Float32Array(t.attributes.position.count * 3); t.deleteAttribute('uv');
  for (let i = 0; i < c.length; i += 3) c.set([bark.r, bark.g, bark.b], i);
  t.setAttribute('color', new THREE.BufferAttribute(c, 3)); t.translate(0, 0.11, 0); parts.push(t);
  for (let k = 0; k < 34; k += far ? 3 : 1) {
    const u = k / 33, len = (1.28 - 0.35 * u) * (0.9 + 0.2 * rnd(k)), rise = 0.35 + 0.9 * u, droop = 0.55 - 0.2 * u;
    const f = far ? makeBladeFrond(len, droop, rise, base, tip, 0.24) : makeFrond(len, 13, 0.20, droop, rise, base, tip, k < 3 ? 0.5 : 0, 2);
    f.rotateX(0.18 - 0.45 * u); f.rotateY(k * 2.399963 + 0.4 * rnd(k + 0.5)); f.translate(0, 0.40, 0);
    parts.push(f);
  }
  const g = mergeGeometries(parts)!; parts.forEach((p) => p.dispose());
  return g;
}

/** Materiales de las palmeras bajas, las kentias y las cicas: color por vértice. Las de las calles, en palmtrees.ts. */
export interface PalmMaterials { leaf: THREE.Material; skirt: THREE.Material }
export function createPalmMaterials(): PalmMaterials {
  const leaf = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.62, metalness: 0.02 });
  applyFoliageWind(leaf, { ref: 3.6, amp: 0.32, flutter: 0.0, back: 0.35, outerOnly: false }, 'palm');   // las frondas se balancean y dejan pasar el sol a contraluz
  return { leaf, skirt: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }) };
}
