import * as THREE from 'three';
import { applyFoliageWind } from './wind';
import { organicTrunk } from './foliage';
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

function makeBladeCrown(n: number, len: number, width: number, riseBase: number, droopBase: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.Color(0x355a2a), tip = new THREE.Color(0x8a9c4c);
  for (let k = 0; k < n; k++) {
    const u = k / n;
    const f = makeBladeFrond(len * (0.85 + ((k * 37) % 10) / 40), droopBase + (1 - u) * 0.35, riseBase + u * 1.6, base, tip, width);
    f.rotateX(-(0.3 + (1 - u) * 0.55) + u * 0.5);
    f.rotateY(k * 2.399963);
    parts.push(f);
  }
  const g = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return g;
}

/** Hoja en abanico (costapalmada) de la Washingtonia: peciolo largo y lámina plisada de segmentos que salen del centro, soldados hasta ~3/4 del radio y con las puntas
 partidas que cuelgan. Eje +Z hacia fuera, +Y arriba; la lámina sigue al peciolo algo levantada y se abre a los lados. */
function makeFanLeaf(R: number, petiole: number, segs: number, base: THREE.Color, tip: THREE.Color, dead = 0, open = 1.45, tips = true): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  const P = (v: THREE.Vector3, c: THREE.Color) => { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); };
  const tri = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3, ca: THREE.Color, cb: THREE.Color, cd: THREE.Color) => { P(a, ca); P(b, cb); P(d, cd); };
  const stem = base.clone().lerp(new THREE.Color(0x6b6a3a), 0.5 + dead * 0.3);
  const C = new THREE.Vector3(0, petiole * 0.28, petiole);
  for (const [w, h] of [[0.035, 0], [0, 0.035]]) {                                                       // peciolo (dos tiras en cruz: se ve desde cualquier lado)
    const a = new THREE.Vector3(-w, -h, 0), b = new THREE.Vector3(w, h, 0), c2 = C.clone().add(new THREE.Vector3(-w * 0.6, -h * 0.6, 0)), d = C.clone().add(new THREE.Vector3(w * 0.6, h * 0.6, 0));
    tri(a, b, d, stem, stem, stem); tri(a, d, c2, stem, stem, stem);
  }
  const bA = 0.55 - dead * 1.2;                                                                          // la lámina se levanta respecto al peciolo (las secas se pliegan hacia abajo)
  const U = new THREE.Vector3(1, 0, 0), V = new THREE.Vector3(0, Math.sin(bA), Math.cos(bA)), N = new THREE.Vector3().crossVectors(U, V);
  const ph = open * (1 - dead * 0.45);
  const pt = (phi: number, r: number, lift: number) => {
    const d = U.clone().multiplyScalar(Math.sin(phi)).addScaledVector(V, Math.cos(phi));
    const v = C.clone().addScaledVector(d, r).addScaledVector(N, lift);
    v.y -= (0.18 + dead * 0.5) * R * (r / R) * (r / R);                                                  // la lámina cae hacia el borde
    return v;
  };
  const cC = base.clone().lerp(tip, 0.15), cM = base.clone().lerp(tip, 0.55), cT = tip.clone();
  const rf = tips ? 0.74 * R : R;
  for (let j = 0; j < segs; j++) {
    const p0 = -ph + (2 * ph * j) / segs, p1 = -ph + (2 * ph * (j + 1)) / segs, pm = (p0 + p1) / 2;
    const k = 0.9 + 0.2 * ((j * 7) % 5) / 4;
    const e0 = pt(p0, rf, 0), e1 = pt(p1, rf, 0), m = pt(pm, rf, (j % 2 ? 1 : -1) * 0.07 * R);            // pliegue alterno: la lámina en acordeón
    const c0 = cC.clone().multiplyScalar(k), c1 = cM.clone().multiplyScalar(k);
    tri(C, e0, m, c0, c1, c1.clone().multiplyScalar(1.05)); tri(C, m, e1, c0, c1.clone().multiplyScalar(1.05), c1);
    if (tips) {                                                                                         // puntas partidas que cuelgan
      const tp = pt(pm, R * (1.0 + 0.06 * ((j * 3) % 4)), 0); tp.y -= (0.22 + 0.12 * ((j * 5) % 3)) * R;
      const ct = cT.clone().multiplyScalar(k);
      tri(e0, m, tp, c1, c1, ct); tri(m, e1, tp, c1, c1, ct);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Copa de la Washingtonia: abanicos en espiral (los de arriba erguidos, los de abajo horizontales y caídos) y algunos secos colgando encima de la falda. */
function makeFanCrown(n: number, R: number, petiole: number, segs: number, dead: number, tips = true): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.Color(0x3e6a30), tip = new THREE.Color(0x86a858);
  for (let k = 0; k < n; k++) {
    const u = k / (n - 1);
    const s = 0.85 + ((k * 37) % 10) / 45;
    const f = makeFanLeaf(R * s, petiole * (0.75 + 0.5 * u) * s, segs, base, tip, 0, 1.45, tips);
    f.rotateX(-(-0.25 + u * 1.35));                                                                      // elevación del peciolo: de algo caído (abajo) a casi vertical (arriba)
    f.rotateY(k * 2.399963);
    f.translate(0, 0.25 * u, 0);
    parts.push(f);
  }
  const brown = new THREE.Color(0x7d6a3e), brownTip = new THREE.Color(0xa08c5a);
  for (let k = 0; k < dead; k++) {
    const f = makeFanLeaf(R * 0.8, petiole * 0.6, Math.max(5, segs - 4), brown, brownTip, 1, 1.45, tips);
    f.rotateX(1.2 + 0.12 * (k % 3));                                                                     // cuelgan hacia abajo, pegados a la falda
    f.rotateY(k * 2.399963 + 0.5);
    parts.push(f);
  }
  const g = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return g;
}

/** Corona: varias hojas repartidas en espiral; las bajas cuelgan y las altas se yerguen. */
function makeCrown(n: number, len: number, pairs: number, leafLen: number, riseBase: number, droopBase: number, dead = 0, fruit = false, seg = 3): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.Color(0x355a2a);
  const tip = new THREE.Color(0x8a9c4c);                                                                // verde apagado que amarillea hacia la punta (antes, verde chillón)
  for (let k = 0; k < n; k++) {
    const u = k / n;
    const f = makeFrond(len * (0.85 + ((k * 37) % 10) / 40), pairs, leafLen, droopBase + (1 - u) * 0.35, riseBase + u * 1.6, base, tip, Math.max(0, 0.5 - u) * 0.9, seg);
    f.rotateX(-(0.3 + (1 - u) * 0.55) + u * 0.5);            // inclinación: las primeras cuelgan, las últimas suben
    f.rotateY(k * 2.399963);                                 // ángulo áureo
    f.translate(0, 0.05 * u, 0);
    parts.push(f);
  }
  const brown = new THREE.Color(0x6a5530), brownTip = new THREE.Color(0x8a7242);
  for (let k = 0; k < dead; k++) {                                                      // hojas secas que cuelgan bajo la copa
    const f = makeFrond(len * 0.8, Math.max(4, pairs - 2), leafLen * 0.85, 0.5, 0.3, brown, brownTip, 1, 2);
    f.rotateX(-1.25 - 0.15 * (k % 3));
    f.rotateY(k * 2.399963 + 0.7);
    f.translate(0, -0.05, 0);
    parts.push(f);
  }
  if (fruit) {                                                                          // racimos de dátiles naranjas bajo la corona (Phoenix)
    const orange = new THREE.Color(0xd9822b), orangeD = new THREE.Color(0xb55f1c);
    for (let k = 0; k < 3; k++) {
      const ang = k * 2.1 + 0.4;
      for (let j = 0; j < 3; j++) {
        const ico = new THREE.OctahedronGeometry(0.085, 0).toNonIndexed();
        const n2 = ico.attributes.position.count, cols: number[] = [];
        for (let q = 0; q < n2; q++) { const cc = (j % 2 ? orange : orangeD); cols.push(cc.r, cc.g, cc.b); }
        ico.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
        ico.deleteAttribute('uv');
        ico.translate(Math.cos(ang) * (0.42 + (j % 3) * 0.06), -0.12 - j * 0.12, Math.sin(ang) * (0.42 + (j % 3) * 0.06));
        parts.push(ico);
      }
    }
  }
  const g = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return g;
}

/** Falda de hojas secas de la Washingtonia: tiras pajizas y pardas que cuelgan pegadas al tronco, en dos capas, con largos y colores irregulares. */
/** `far`: menos hojas y más anchas, de un solo triángulo. */
function makeSkirt(far = false): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  const c1 = new THREE.Color(0x9a8450), c2 = new THREE.Color(0x6e5a34), c = new THREE.Color();
  const N = far ? 8 : 22;
  for (let layer = 0; layer < 2; layer++) {
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2 + layer * 0.14 + ((k * 37) % 7) * 0.012;
      const r0 = 0.4 + layer * 0.06, r1 = 0.62 + layer * 0.2 + ((k * 13) % 5) * 0.03;
      const top = 0.78, bot = -0.75 + (((k * 29) % 9) / 9) * 0.45 - layer * 0.12;
      const w = (far ? 0.32 : 0.2) + 0.05 * ((k * 17) % 3);
      const ux = -Math.sin(a), uz = Math.cos(a);
      const P = (r: number, y: number, side: number) => [Math.cos(a) * r + ux * side, y, Math.sin(a) * r + uz * side];
      const mid = P((r0 + r1) / 2, (top + bot) / 2, 0);
      const A = P(r0, top, -w), B = P(r0, top, w), T = P(r1, bot, 0);
      c.copy(c1).lerp(c2, ((k * 11 + layer * 5) % 10) / 10);
      if (far) { pos.push(...A, ...B, ...T); col.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r * 0.7, c.g * 0.7, c.b * 0.7); continue; }
      pos.push(...A, ...B, ...mid, ...A, ...mid, ...T, ...mid, ...B, ...T);
      const dark = c.clone().multiplyScalar(0.7);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r * 0.9, c.g * 0.9, c.b * 0.9, c.r, c.g, c.b, c.r * 0.9, c.g * 0.9, c.b * 0.9, dark.r, dark.g, dark.b, c.r * 0.9, c.g * 0.9, c.b * 0.9, c.r, c.g, c.b, dark.r, dark.g, dark.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function trunkTexture(kind: 'phoenix' | 'wash'): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 256;
  const c = cv.getContext('2d')!;
  c.fillStyle = kind === 'phoenix' ? '#7c6044' : '#8a735a';
  c.fillRect(0, 0, 128, 256);
  if (kind === 'phoenix') {
    // cicatrices romboidales de las hojas caídas
    for (let y = -10; y < 270; y += 22) {
      for (let x = (Math.floor(y / 22) % 2) * 16; x < 140; x += 32) {
        c.fillStyle = 'rgba(40,28,18,0.55)';
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + 14, y + 11); c.lineTo(x, y + 22); c.lineTo(x - 14, y + 11); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(210,180,140,0.28)'; c.lineWidth = 1.5; c.stroke();
      }
    }
  } else {
    // anillos horizontales y fibras
    for (let y = 0; y < 256; y += 9) {
      c.fillStyle = `rgba(50,38,28,${0.18 + ((y * 7) % 10) / 60})`;
      c.fillRect(0, y, 128, 2.2);
    }
    for (let i = 0; i < 160; i++) {
      c.fillStyle = 'rgba(30,22,16,0.14)';
      c.fillRect(Math.random() * 128, Math.random() * 256, 1.2, 10 + Math.random() * 18);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export interface PalmAssets {
  phoenix: { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; trunkMat: THREE.Material; crownMat: THREE.Material; trunkLo: THREE.BufferGeometry; crownLo: THREE.BufferGeometry };
  wash: { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; skirt: THREE.BufferGeometry; trunkMat: THREE.Material; crownMat: THREE.Material; skirtMat: THREE.Material; trunkLo: THREE.BufferGeometry; crownLo: THREE.BufferGeometry; skirtLo: THREE.BufferGeometry };
  bulbGeo: THREE.BufferGeometry;
  bulbLo: THREE.BufferGeometry;
}

/** Geometrías y materiales de las dos palmeras típicas de Alicante: Phoenix canariensis (gruesa, copa densa) y Washingtonia (esbelta, con falda). */
export function createPalmAssets(): PalmAssets {
  const trunkP = organicTrunk(new THREE.CylinderGeometry(0.3, 0.4, 1, 12, 8), 1, 0.45, 9, 0.025);
  const trunkW = organicTrunk(new THREE.CylinderGeometry(0.14, 0.21, 1, 10, 8), 1, 0.35, 14, 0.02);
  const mapP = trunkTexture('phoenix'); mapP.repeat.set(2, 5);
  const mapW = trunkTexture('wash'); mapW.repeat.set(2, 9);
  const leafMat = () => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.62, metalness: 0.02 });
    applyFoliageWind(m, { ref: 3.6, amp: 0.32, flutter: 0.0, back: 0.35, outerOnly: false }, 'palm');   // las frondas se balancean y dejan pasar el sol a contraluz
    return m;
  };
  const skirt = makeSkirt();
  return {
    phoenix: {
      trunk: trunkP, crown: makeCrown(22, 3.8, 12, 1.45, 1.0, 0.12, 4, true), trunkLo: new THREE.CylinderGeometry(0.3, 0.4, 1, 5, 1), crownLo: makeBladeCrown(20, 3.8, 1.05, 1.0, 0.12),   // copa llena y en arco
      trunkMat: new THREE.MeshStandardMaterial({ map: mapP, roughness: 0.95 }), crownMat: leafMat(),
    },
    wash: {
      trunk: trunkW, crown: makeFanCrown(24, 1.05, 1.15, 11, 6), skirt, trunkLo: new THREE.CylinderGeometry(0.14, 0.21, 1, 4, 1), crownLo: makeFanCrown(14, 1.05, 1.15, 6, 2, false), skirtLo: makeSkirt(true),
      trunkMat: new THREE.MeshStandardMaterial({ map: mapW, roughness: 0.95 }), crownMat: leafMat(),
      skirtMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }),
    },
    bulbGeo: new THREE.SphereGeometry(0.5, 8, 5),
    bulbLo: new THREE.SphereGeometry(0.5, 5, 3),
  };
}
