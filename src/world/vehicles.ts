import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { windowRiders } from './riders';

import { buildSignCells, CELL_AMB, CELL_BADGE, CELL_BOM, CELL_BOMC, CELL_GRUA, CELL_TAXI, CELL_TAXI2, CELL_CHECK, CELL_GOIR, CELL_LIFE, CELL_LOGO, CELL_POL, CELL_STAR, CELL_SVA, CELL_WHEEL, createSignAtlas, SIGN_COLS, type CellSpec } from './busSigns';
import { glossy } from './lamps';
export type VariantId = 'sedan' | 'hatch' | 'suv' | 'van' | 'taxi' | 'bus' | 'police' | 'ambulance' | 'fire' | 'minivan' | 'pickup' | 'box' | 'moto' | 'motoN' | 'motoC' | 'motoR' | 'tow';
export const VARIANT_IDS: VariantId[] = ['sedan', 'hatch', 'suv', 'van', 'taxi', 'bus', 'police', 'ambulance', 'fire', 'minivan', 'pickup', 'box', 'moto', 'motoN', 'motoC', 'motoR', 'tow'];
/** Variantes que circulan (las de emergencia solo se aparcan junto a sus edificios). */
export const MOVING_IDS: VariantId[] = ['sedan', 'hatch', 'suv', 'van', 'taxi', 'bus', 'minivan', 'pickup', 'box', 'moto', 'motoN', 'motoC', 'motoR'];
/** Largo aproximado (m) de cada variante: separaciones al seguir y colisiones. */
export const VARIANT_LEN: Record<VariantId, number> = { sedan: 4.3, hatch: 4.0, suv: 4.55, van: 5.1, taxi: 4.3, bus: 12.0, police: 4.3, ambulance: 5.1, fire: 9.2, minivan: 4.7, pickup: 5.3, box: 5.7, moto: 2.0, motoN: 2.1, motoC: 1.75, motoR: 2.0, tow: 5.3 };

/** Superelipse (esquinas redondeadas) de n puntos con semiejes a, b y exponente e. */
function squircle(n: number, a: number, b: number, e: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const t = (k / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    out.push([a * Math.sign(c) * Math.pow(Math.abs(c), 2 / e), b * Math.sign(s) * Math.pow(Math.abs(s), 2 / e)]);
  }
  return out;
}

/** Une anillos de N puntos en una malla cerrada con normales suaves y caras hacia fuera. */
/** Interpolación Catmull-Rom entre estaciones (cada tramo se divide en k): carrocería de curvas suaves en vez de facetas. */
function smoothPath(a: number[][], k: number): number[][] {
  if (k <= 1 || a.length < 3) return a;
  const out: number[][] = [];
  for (let i = 0; i < a.length - 1; i++) {
    const p0 = a[Math.max(i - 1, 0)], p1 = a[i], p2 = a[i + 1], p3 = a[Math.min(i + 2, a.length - 1)];
    for (let s = 0; s < k; s++) {
      const t = s / k;
      out.push(p1.map((_, c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t * t * t)));
    }
  }
  out.push(a[a.length - 1]);
  return out;
}

function loft(rings: number[][][], capStart: boolean, capEnd: boolean): THREE.BufferGeometry {
  const N = rings[0].length, pos: number[] = [], idx: number[] = [];
  for (const r of rings) for (const p of r) pos.push(p[0], p[1], p[2]);
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < N; j++) {
    const a = i * N + j, b = i * N + ((j + 1) % N), c = (i + 1) * N + ((j + 1) % N), d = (i + 1) * N + j;
    idx.push(a, b, c, a, c, d);
  }
  const cap = (ri: number, flip: boolean) => {
    const r = rings[ri];
    const cx = r.reduce((q, p) => q + p[0], 0) / N, cy = r.reduce((q, p) => q + p[1], 0) / N, cz = r.reduce((q, p) => q + p[2], 0) / N;
    const ci = pos.length / 3;
    pos.push(cx, cy, cz);
    for (let j = 0; j < N; j++) {
      const a = ri * N + j, b = ri * N + ((j + 1) % N);
      if (flip) idx.push(ci, b, a); else idx.push(ci, a, b);
    }
  };
  if (capStart) cap(0, false);
  if (capEnd) cap(rings.length - 1, true);
  const n = pos.length / 3;
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < pos.length; i += 3) { cx += pos[i]; cy += pos[i + 1]; cz += pos[i + 2]; }
  cx /= n; cy /= n; cz /= n;
  let score = 0;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), M = new THREE.Vector3(cx, cy, cz);
  for (let i = 0; i < idx.length; i += 3) {
    A.fromArray(pos, idx[i] * 3); B.fromArray(pos, idx[i + 1] * 3); C.fromArray(pos, idx[i + 2] * 3);
    const nrm = B.clone().sub(A).cross(C.clone().sub(A));
    score += nrm.dot(A.clone().add(B).add(C).multiplyScalar(1 / 3).sub(M));
  }
  if (score < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  // las tapas (frontal y trasera) se orientan una a una hacia fuera: con la orientación global una de las dos podía quedar del revés y, vista desde detrás o delante a poca distancia, la carrocería parecía transparente
  const firstCap = rings.length * N;
  for (let i = 0; i < idx.length; i += 3) {
    if (idx[i] < firstCap && idx[i + 1] < firstCap && idx[i + 2] < firstCap) continue;
    A.fromArray(pos, idx[i] * 3); B.fromArray(pos, idx[i + 1] * 3); C.fromArray(pos, idx[i + 2] * 3);
    const nrm = B.clone().sub(A).cross(C.clone().sub(A));
    if (nrm.dot(A.clone().add(B).add(C).multiplyScalar(1 / 3).sub(M)) < 0) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const ng = g.toNonIndexed();
  ng.deleteAttribute('uv');
  return ng;
}

function flatBox(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const ng = g.toNonIndexed();
  ng.deleteAttribute('uv');
  return ng;
}

/** Elipsoide (faros y pilotos con forma de gota): radios rx, ry, rz, girado ry alrededor de Y. */
function ellipsoid(rx: number, ry: number, rz: number, x: number, y: number, z: number, rotY = 0): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 14, 8).scale(rx, ry, rz).rotateY(rotY).translate(x, y, z).toNonIndexed();
  g.deleteAttribute('uv');
  return g;
}

function colorVerts(g: THREE.BufferGeometry, c: number[]): THREE.BufferGeometry {
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) { col[i] = c[0]; col[i + 1] = c[1]; col[i + 2] = c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function cyl(r: number, w: number, x: number, y: number, z: number, seg: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, w, seg).rotateZ(Math.PI / 2).translate(x, y, z);
  const ng = g.toNonIndexed();
  ng.deleteAttribute('uv');
  return ng;
}

/** Neumático con hombros redondeados (perfil de revolución de pocos puntos, para que cientos de coches no cuesten triángulos). */
function tire(R: number, W: number, x: number, y: number, z: number, seg: number): THREE.BufferGeometry {
  const h = W / 2, s = 0.045;
  const prof = [[R * 0.6, -h], [R * 0.9, -h], [R - 0.02, -h + 0.02], [R, -h + s], [R, h - s], [R - 0.02, h - 0.02], [R * 0.9, h], [R * 0.6, h]].map(([r, yy]) => new THREE.Vector2(r, yy));
  const g = new THREE.LatheGeometry(prof, seg).rotateZ(Math.PI / 2).translate(x, y, z).toNonIndexed();
  g.deleteAttribute('uv');
  return g;
}

interface Spec {
  /** estaciones de la carrocería: [z, semiancho, suelo, línea de cintura / capó] */
  st: [number, number, number, number][];
  /** cabina: [y, z trasero, z delantero, semiancho] */
  cab: [number, number, number, number][];
  wheelZ: number[]; wheelR: number; track: number;
  hwMid: number;                       // semiancho de la carrocería a media altura (para pegar detalles)
  doors: number[];                     // z de las juntas de las puertas
  front: number; rear: number;         // z de morro y cola
  headY: number; tailY: number; plateY: number;
  mirrorZ: number; mirrorY: number;
  roofSign?: boolean; bus?: boolean; van?: boolean;
  /** barra de luces en el techo, franja lateral de color y escalera (emergencias) */
  lightBar?: boolean; stripe?: number[]; ladder?: boolean;
  /** librea con rótulos y franjas de la Policía Local de Alicante o de ambulancia (SVA) */
  livery?: 'police' | 'ambulance' | 'fire' | 'taxi' | 'tow';
}

const SPECS: Record<VariantId, Spec> = {
  tow: null as unknown as Spec, police: null as unknown as Spec, ambulance: null as unknown as Spec, fire: null as unknown as Spec, moto: null as unknown as Spec, motoN: null as unknown as Spec, motoC: null as unknown as Spec, motoR: null as unknown as Spec,
  // monovolumen (tipo Renault Espace / Citroën Berlingo): techo alto y cabina larga
  minivan: {
    st: [[-2.35, 0.7, 0.46, 1.0], [-2.25, 0.86, 0.38, 1.18], [-1.9, 0.94, 0.34, 1.24], [-0.8, 0.96, 0.32, 1.2], [0.5, 0.96, 0.32, 1.12], [1.4, 0.93, 0.34, 1.0], [2.0, 0.86, 0.38, 0.88], [2.35, 0.74, 0.44, 0.78]],
    cab: [[1.16, -2.2, 1.0, 0.88], [1.4, -2.18, 0.9, 0.85], [1.66, -2.12, 0.62, 0.8], [1.82, -2.0, 0.3, 0.74], [1.85, -1.98, 0.22, 0.72]],
    wheelZ: [-1.5, 1.55], wheelR: 0.34, track: 0.9, hwMid: 0.96, doors: [0.7, -0.5], front: 2.35, rear: -2.35, headY: 0.9, tailY: 1.0, plateY: 0.72, mirrorZ: 1.0, mirrorY: 1.25,
  },
  // pick-up de doble cabina: cabina corta delante y caja baja detrás
  pickup: {
    st: [[-2.65, 0.82, 0.5, 1.0], [-2.55, 0.93, 0.42, 1.06], [-1.0, 0.95, 0.4, 1.06], [0.0, 0.96, 0.38, 1.06], [1.0, 0.95, 0.38, 1.0], [1.9, 0.9, 0.4, 0.92], [2.5, 0.8, 0.46, 0.84], [2.65, 0.7, 0.5, 0.76]],
    cab: [[1.0, -0.5, 1.0, 0.82], [1.2, -0.5, 0.8, 0.78], [1.42, -0.45, 0.55, 0.72], [1.6, -0.35, 0.3, 0.66], [1.64, -0.32, 0.22, 0.62]],
    wheelZ: [-1.6, 1.65], wheelR: 0.38, track: 0.95, hwMid: 0.96, doors: [0.55, -0.1], front: 2.65, rear: -2.65, headY: 0.95, tailY: 0.95, plateY: 0.7, mirrorZ: 0.9, mirrorY: 1.25,
  },
  // furgón de reparto con caja (tipo Renault Master)
  box: {
    st: [[-3.4, 0.9, 0.5, 2.3], [-3.3, 1.0, 0.45, 2.7], [-2.9, 1.0, 0.42, 2.8], [0.6, 1.0, 0.42, 2.75], [1.2, 0.98, 0.42, 1.7], [1.9, 0.9, 0.45, 1.2], [2.3, 0.8, 0.48, 0.95]],
    cab: [[1.2, 0.6, 1.9, 0.9], [1.6, 0.7, 1.7, 0.84], [1.95, 0.85, 1.4, 0.76]],
    wheelZ: [-2.2, 1.7], wheelR: 0.38, track: 0.95, hwMid: 1.0, doors: [0.7], front: 2.3, rear: -3.4, headY: 0.95, tailY: 1.1, plateY: 0.8, mirrorZ: 1.6, mirrorY: 1.45, van: true,
  },
  sedan: {
    st: [[-2.15, 0.76, 0.4, 0.86], [-2.06, 0.86, 0.33, 0.95], [-1.75, 0.9, 0.3, 0.99], [-1.0, 0.91, 0.27, 0.99], [0.0, 0.91, 0.27, 0.96], [0.9, 0.91, 0.27, 0.94], [1.5, 0.9, 0.28, 0.88], [1.95, 0.86, 0.31, 0.79], [2.15, 0.76, 0.38, 0.68]],
    cab: [[0.94, -1.5, 0.98, 0.79], [1.1, -1.34, 0.8, 0.76], [1.28, -1.12, 0.55, 0.71], [1.42, -0.92, 0.34, 0.65], [1.45, -0.86, 0.28, 0.62]],
    wheelZ: [-1.38, 1.36], wheelR: 0.33, track: 0.84, hwMid: 0.91, doors: [0.35, -0.55], front: 2.15, rear: -2.15, headY: 0.72, tailY: 0.84, plateY: 0.62, mirrorZ: 0.82, mirrorY: 1.0,
  },
  hatch: {
    st: [[-1.95, 0.76, 0.4, 0.88], [-1.88, 0.85, 0.33, 0.97], [-1.6, 0.9, 0.3, 1.0], [-0.8, 0.9, 0.27, 0.99], [0.1, 0.91, 0.27, 0.96], [0.9, 0.9, 0.27, 0.93], [1.45, 0.9, 0.28, 0.86], [1.85, 0.86, 0.31, 0.78], [2.05, 0.76, 0.38, 0.68]],
    cab: [[0.94, -1.78, 0.92, 0.79], [1.1, -1.74, 0.66, 0.76], [1.28, -1.68, 0.4, 0.71], [1.42, -1.52, 0.1, 0.64], [1.45, -1.45, 0.03, 0.6]],
    wheelZ: [-1.25, 1.28], wheelR: 0.31, track: 0.84, hwMid: 0.91, doors: [0.3, -0.6], front: 2.05, rear: -1.95, headY: 0.7, tailY: 0.86, plateY: 0.6, mirrorZ: 0.78, mirrorY: 1.0,
  },
  suv: {
    st: [[-2.3, 0.84, 0.48, 1.1], [-2.2, 0.92, 0.4, 1.22], [-1.8, 0.95, 0.36, 1.26], [-0.8, 0.97, 0.34, 1.24], [0.4, 0.97, 0.34, 1.2], [1.3, 0.95, 0.35, 1.14], [1.9, 0.94, 0.38, 1.04], [2.25, 0.86, 0.44, 0.92]],
    cab: [[1.2, -2.12, 0.95, 0.88], [1.38, -2.08, 0.78, 0.85], [1.56, -2.0, 0.55, 0.8], [1.7, -1.9, 0.25, 0.74], [1.73, -1.86, 0.15, 0.72]],
    wheelZ: [-1.45, 1.5], wheelR: 0.38, track: 0.92, hwMid: 0.97, doors: [0.55, -0.45], front: 2.25, rear: -2.3, headY: 0.92, tailY: 1.0, plateY: 0.7, mirrorZ: 0.9, mirrorY: 1.2,
  },
  van: {
    st: [[-2.65, 0.8, 0.5, 1.45], [-2.55, 0.93, 0.4, 1.75], [-2.0, 0.97, 0.36, 1.82], [0.5, 0.97, 0.36, 1.8], [0.7, 0.96, 0.37, 1.3], [0.95, 0.94, 0.38, 1.1], [1.85, 0.88, 0.42, 1.1], [2.2, 0.78, 0.46, 0.9]],
    cab: [[1.12, 0.5, 1.8, 0.88], [1.4, 0.5, 1.52, 0.87], [1.66, 0.5, 1.28, 0.85], [1.8, 0.5, 1.08, 0.83], [1.84, 0.5, 1.0, 0.82]],
    wheelZ: [-1.55, 1.6], wheelR: 0.35, track: 0.9, hwMid: 0.97, doors: [0.55], front: 2.2, rear: -2.65, headY: 0.95, tailY: 1.0, plateY: 0.75, mirrorZ: 1.2, mirrorY: 1.3, van: true,
  },
  taxi: {
    st: [[-2.15, 0.76, 0.4, 0.86], [-2.06, 0.86, 0.33, 0.95], [-1.75, 0.9, 0.3, 0.99], [-1.0, 0.91, 0.27, 0.99], [0.0, 0.91, 0.27, 0.96], [0.9, 0.91, 0.27, 0.94], [1.5, 0.9, 0.28, 0.88], [1.95, 0.86, 0.31, 0.79], [2.15, 0.76, 0.38, 0.68]],
    cab: [[0.94, -1.5, 0.98, 0.79], [1.1, -1.34, 0.8, 0.76], [1.28, -1.12, 0.55, 0.71], [1.42, -0.92, 0.34, 0.65], [1.45, -0.86, 0.28, 0.62]],
    wheelZ: [-1.38, 1.36], wheelR: 0.33, track: 0.84, hwMid: 0.91, doors: [0.35, -0.55], front: 2.15, rear: -2.15, headY: 0.72, tailY: 0.84, plateY: 0.62, mirrorZ: 0.82, mirrorY: 1.0, roofSign: true, livery: 'taxi',
  },
  // autobús urbano rígido de 12 m (Mercedes Citaro de Masatusa, fotos del usuario): dos ejes, tres puertas, frontal casi vertical
  bus: {
    st: [[-6.0, 1.22, 0.5, 2.75], [-5.85, 1.28, 0.38, 3.02], [5.8, 1.28, 0.36, 3.05], [6.0, 1.22, 0.42, 2.85]],
    cab: [[1.05, -5.7, 5.75, 1.3], [1.6, -5.7, 5.75, 1.3], [2.4, -5.65, 5.7, 1.3]],
    wheelZ: [-2.6, 3.3], wheelR: 0.5, track: 1.12, hwMid: 1.28, doors: [4.9, 0.4, -4.0], front: 6.0, rear: -6.0, headY: 0.85, tailY: 1.0, plateY: 0.7, mirrorZ: 5.6, mirrorY: 2.0, bus: true,
  },
};

SPECS.police = { ...SPECS.sedan, lightBar: true, livery: 'police' };
SPECS.tow = { ...SPECS.pickup, lightBar: true, livery: 'tow' };
SPECS.ambulance = { ...SPECS.van, lightBar: true, livery: 'ambulance' };
SPECS.fire = {
  st: [[-4.6, 1.2, 0.5, 2.9], [-4.4, 1.25, 0.4, 3.1], [-3.0, 1.25, 0.4, 3.15], [3.0, 1.25, 0.4, 3.15], [3.8, 1.2, 0.45, 2.9], [4.5, 1.0, 0.5, 2.3]],
  cab: [[1.6, 2.9, 4.3, 1.2], [2.2, 3.0, 4.2, 1.15], [2.75, 3.15, 4.0, 1.05]],
  wheelZ: [-2.8, 2.9], wheelR: 0.55, track: 1.1, hwMid: 1.25, doors: [2.6], front: 4.6, rear: -4.6, headY: 0.9, tailY: 1.2, plateY: 0.8, mirrorZ: 3.9, mirrorY: 2.0,
  van: true, lightBar: true, ladder: true, livery: 'fire',
};

interface VariantGeo {
  paint: THREE.BufferGeometry; trim: THREE.BufferGeometry; glass: THREE.BufferGeometry;
  /** faros (y rótulo del autobús) */ lights: THREE.BufferGeometry;
  /** pilotos traseros */ tail: THREE.BufferGeometry;
  /** intermitentes izquierdos / derechos (esquina delantera y trasera) */ sigL: THREE.BufferGeometry; sigR: THREE.BufferGeometry;
  /** faros + pilotos juntos (coches aparcados) */ lightsAll: THREE.BufferGeometry;
  /** rótulo LED de destino (autobús) o matrículas con texto (coches: plateOnly) */ sign: THREE.BufferGeometry | null;
  /** cromados reales (llantas, tapacubos, tiradores, tiras de parachoques y parrilla): material metálico aparte */ chrome: THREE.BufferGeometry | null;
  plateOnly?: boolean;
  /** motos: pierna izquierda del piloto sobre el apoyo (en marcha) o en el suelo (parado) */
  legUp?: THREE.BufferGeometry; legDown?: THREE.BufferGeometry;
}

/**
 * Vehículo modelado por secciones (eje largo +Z): carrocería redondeada, cabina inclinada con cristal reflectante, techo,
 * ruedas con llanta y pasos de rueda, juntas de puertas, pilar B, parachoques, faros, pilotos, retrovisores y matrículas.
 * Devuelve cuatro mallas: pintura (se tiñe), accesorios, cristal y luces.
 */
/** Plano con textura de una celda del atlas: `sel` = celda fija (>= 0) o -1 rótulo de línea, -2 número de línea, -3 matrícula; u0..u1 = franja de la celda. */
function atlasPlane(w: number, h: number, u0: number, u1: number, sel: number, place: (g: THREE.BufferGeometry) => void): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, u0 + uv.getX(i) * (u1 - u0));
  g.setAttribute('aSel', new THREE.BufferAttribute(new Float32Array(4).fill(sel), 1));
  place(g);
  return g;
}

/** Planos con texto del autobús: rótulo de destino y número (frontal, lateral y trasero), matrículas, logotipos SubÚs, accesibilidad y estrella. */
function buildBusPlanes(sp: Spec): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const hw = sp.hwMid + 0.034, F = sp.front, R = sp.rear;
  P.push(atlasPlane(1.52, 0.24, 0, 1, -1, (g) => g.translate(0, 2.62, F + 0.062)));                                   // rótulo de destino
  P.push(atlasPlane(0.46, 0.105, 0.25, 0.75, -3, (g) => g.translate(0, 0.62, F + 0.075)));                           // matrícula delantera
  P.push(atlasPlane(0.3, 0.3, 0.4375, 0.5625, CELL_STAR, (g) => g.translate(0, 1.22, F + 0.078)));                   // estrella
  P.push(atlasPlane(0.9, 0.2, 0.3, 0.7, -2, (g) => g.rotateY(Math.PI).translate(0, 2.52, R - 0.045)));                // número trasero
  P.push(atlasPlane(0.46, 0.105, 0.25, 0.75, -3, (g) => g.rotateY(Math.PI).translate(0, 0.72, R - 0.082)));           // matrícula trasera
  for (const sx of [1, -1]) {
    const ry = sx * Math.PI / 2;
    P.push(atlasPlane(0.95, 0.22, 0.3, 0.7, -2, (g) => g.rotateY(ry).translate(sx * hw, 2.28, F - 1.0)));             // número en el lateral (junto al parabrisas)
    P.push(atlasPlane(1.9, 0.38, 0.25, 0.75, CELL_LOGO, (g) => g.rotateY(ry).translate(sx * hw, 2.05, -1.6)));        // logotipo SubÚs en el cuerpo
  }
  P.push(atlasPlane(0.3, 0.3, 0.4375, 0.5625, CELL_WHEEL, (g) => g.rotateY(Math.PI / 2).translate(hw, 1.1, 3.9)));    // accesibilidad junto a la puerta delantera
  return mergeGeometries(P, false)!;
}

/** Barra redondeada (cápsula) de a a b con radio r: brazos, piernas, horquillas y tubos del chasis. */
function limb(a: number[], b: number[], r: number, rz = 1): THREE.BufferGeometry {
  const A = new THREE.Vector3(a[0], a[1], a[2]), B = new THREE.Vector3(b[0], b[1], b[2]);
  const d = B.clone().sub(A), L = d.length();
  const g = new THREE.CapsuleGeometry(r, Math.max(L, 1e-3), 3, 10).scale(1, 1, rz);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  const ng = g.toNonIndexed(); ng.deleteAttribute('uv');
  return ng;
}

type MotoKind = 'moto' | 'motoN' | 'motoC' | 'motoR';
/** Postura del piloto: asiento (cadera), manillar, apoyo de los pies y cuánto se echa hacia delante. */
interface Seat { hz: number; hy: number; bz: number; by: number; bw: number; fz: number; fy: number; fx: number; kz: number; ky: number; lean: number }

/** Piloto sentado con forma de persona: cadera, espalda, hombros, brazos doblados hasta los puños, piernas hasta las plataformas o las estriberas, casco con visera.
 La pierna izquierda (+x) va aparte (sobre el apoyo o en el suelo, según la moto esté en marcha o parada). */
function rider(s: Seat, o: { jacket: number[]; pants: number[]; helmet: number[] | null; open: boolean; shoes: number[] }) {
  const trim: THREE.BufferGeometry[] = [], paint: THREE.BufferGeometry[] = [];
  const skin = [0.6, 0.43, 0.33], glove = [0.05, 0.05, 0.055], visor = [0.04, 0.05, 0.07];
  const hip = [0, s.hy + 0.12, s.hz];
  const sh = [0, s.hy + 0.62, s.hz + s.lean];                                                          // hombros
  trim.push(colorVerts(ellipsoid(0.17, 0.11, 0.13, 0, s.hy + 0.1, s.hz - 0.02), o.pants));               // cadera y nalgas
  trim.push(colorVerts(limb([0, s.hy + 0.2, s.hz - 0.02 + s.lean * 0.15], [0, s.hy + 0.5, s.hz + s.lean * 0.8], 0.13, 0.75), o.jacket));   // espalda y vientre
  trim.push(colorVerts(ellipsoid(0.2, 0.13, 0.12, sh[0], sh[1] - 0.06, sh[2] - 0.01), o.jacket));      // pecho y hombros
  trim.push(colorVerts(limb([0, sh[1] + 0.02, sh[2] - 0.02], [0, sh[1] + 0.1, sh[2] + 0.01], 0.05), skin));                          // cuello
  const hy = sh[1] + 0.25, hz = sh[2] + 0.03;
  const hc = o.helmet ?? [0.82, 0.82, 0.8];
  const shell = ellipsoid(0.145, 0.15, 0.165, 0, hy, hz);
  if (o.helmet) trim.push(colorVerts(shell, hc)); else paint.push(shell);                              // sin color fijo: casco del color de la moto
  if (o.open) {                                                                                         // casco jet: cara al aire y visera corta
    trim.push(colorVerts(ellipsoid(0.1, 0.105, 0.07, 0, hy - 0.03, hz + 0.1), skin));
    trim.push(colorVerts(ellipsoid(0.12, 0.03, 0.06, 0, hy + 0.07, hz + 0.13), visor));
  } else {
    trim.push(colorVerts(ellipsoid(0.115, 0.06, 0.07, 0, hy + 0.0, hz + 0.115), visor));                  // pantalla del integral
    trim.push(colorVerts(ellipsoid(0.1, 0.045, 0.06, 0, hy - 0.09, hz + 0.1), o.helmet ? hc.map((c) => c * 0.8) : [0.08, 0.08, 0.09])); // mentonera
  }
  for (const sx of [-1, 1]) {
    const S = [sx * 0.19, sh[1] - 0.03, sh[2]], H = [sx * s.bw, s.by + 0.02, s.bz];
    const E = [sx * (0.25 + s.bw * 0.15), (S[1] + H[1]) / 2 - 0.08, (S[2] + H[2]) / 2 - 0.04];           // codo abierto y algo bajo
    trim.push(colorVerts(limb(S, E, 0.055), o.jacket), colorVerts(limb(E, H, 0.045), o.jacket));
    trim.push(colorVerts(ellipsoid(0.05, 0.045, 0.06, H[0], H[1], H[2]), glove));                       // guante sobre el puño
  }
  const leg = (sx: number, down: boolean) => {
    const out: THREE.BufferGeometry[] = [];
    const Hh = [sx * 0.1, hip[1] - 0.03, hip[2] + 0.04];
    const K = down ? [sx * 0.24, s.hy - 0.08, s.hz + 0.2] : [sx * s.fx * 1.12, s.ky, s.kz];
    const F = down ? [sx * 0.36, 0.06, s.hz + 0.18] : [sx * s.fx, s.fy, s.fz];
    out.push(colorVerts(limb(Hh, K, 0.075), o.pants), colorVerts(limb(K, F, 0.06), o.pants));
    out.push(colorVerts(flatBox(0.1, 0.08, 0.25, F[0], F[1] - 0.02, F[2] + 0.06), o.shoes));
    return out;
  };
  trim.push(...leg(-1, false));                                                                       // -x es la derecha del piloto (mira hacia +z)
  return { trim, paint, legUp: leg(1, false), legDown: leg(1, true) };
}

/** Motos del tráfico, cada una con su piloto: scooter con baúl (la típica de Alicante), naked, ciclomotor pequeño y scooter de reparto con caja.
 Eje largo +Z. «paint» se tiñe con el color de la instancia. */
function buildMoto(kind: MotoKind = 'moto'): VariantGeo {
  const dark = [0.03, 0.03, 0.035], metal = [0.5, 0.52, 0.55], grey = [0.2, 0.21, 0.23], seat = [0.06, 0.06, 0.065];
  const paint: THREE.BufferGeometry[] = [], trim: THREE.BufferGeometry[] = [];
  let glassG: THREE.BufferGeometry[] = [], seatP: Seat, look: Parameters<typeof rider>[1];
  let head = [0, 0.9, 0.6], rearZ = -0.93, rearY = 0.7, sigF = [0.2, 0.9, 0.56], sigB = [0.17, 0.66, -0.9];
  const wheel = (R: number, W: number, z: number, spokes = false) => {
    trim.push(colorVerts(tire(R, W, 0, R, z, 18), dark));
    trim.push(colorVerts(cyl(R * 0.62, W * 0.9, 0, R, z, 12), spokes ? dark : [0.16, 0.165, 0.18]));     // llanta oscura
    trim.push(colorVerts(cyl(R * 0.36, W * 1.12, 0, R, z, 10), metal));                                // disco de freno / buje
  };
  if (kind === 'motoN') {                                                                               // naked de media cilindrada: depósito, motor a la vista, chasis tubular
    wheel(0.31, 0.13, 0.72, true); wheel(0.31, 0.18, -0.7, true);
    paint.push(ellipsoid(0.18, 0.13, 0.3, 0, 0.98, 0.22), ellipsoid(0.1, 0.07, 0.3, 0, 0.92, -0.5, 0));   // depósito y colín
    paint.push(colorVerts(flatBox(0.14, 0.05, 0.26, 0, 0.64, 0.73), [1, 1, 1]));                          // guardabarros delantero
    trim.push(colorVerts(flatBox(0.3, 0.32, 0.4, 0, 0.55, 0.06), grey), colorVerts(flatBox(0.22, 0.2, 0.26, 0, 0.78, 0.1), grey));   // motor y culata
    for (let i = 0; i < 4; i++) trim.push(colorVerts(flatBox(0.32, 0.015, 0.36, 0, 0.66 + i * 0.05, 0.1), metal));                     // aletas
    for (const sx of [-1, 1]) {
      trim.push(colorVerts(limb([sx * 0.1, 1.0, 0.5], [sx * 0.1, 0.55, -0.15], 0.025), metal));          // chasis
      trim.push(colorVerts(limb([sx * 0.07, 1.06, 0.55], [sx * 0.06, 0.31, 0.72], 0.03), metal));        // horquilla invertida
      trim.push(colorVerts(limb([sx * 0.12, 0.5, -0.05], [sx * 0.1, 0.31, -0.7], 0.03), dark));          // basculante
    }
    trim.push(colorVerts(flatBox(0.26, 0.07, 0.5, 0, 0.93, -0.3), seat));                                // asiento
    trim.push(colorVerts(limb([0.1, 0.42, 0.25], [0.16, 0.42, -0.45], 0.05), metal), colorVerts(limb([0.16, 0.44, -0.45], [0.17, 0.52, -0.78], 0.07), metal));  // escape
    trim.push(colorVerts(flatBox(0.7, 0.035, 0.04, 0, 1.12, 0.5), dark));                                // manillar ancho
    trim.push(colorVerts(ellipsoid(0.1, 0.1, 0.06, 0, 1.03, 0.68), dark));                               // carcasa del faro redondo
    for (const sx of [-1, 1]) trim.push(colorVerts(flatBox(0.07, 0.05, 0.035, sx * 0.3, 1.25, 0.47), dark), colorVerts(limb([sx * 0.27, 1.13, 0.49], [sx * 0.3, 1.23, 0.47], 0.008), dark));
    for (const sx of [-1, 1]) trim.push(colorVerts(flatBox(0.04, 0.03, 0.2, sx * 0.17, 0.42, -0.1), metal));   // estriberas
    glassG = [flatBox(0.12, 0.08, 0.02, 0, 1.16, 0.55)];                                                 // cuadro digital
    head = [0, 1.03, 0.73]; rearZ = -0.82; rearY = 0.88; sigF = [0.14, 1.0, 0.7]; sigB = [0.12, 0.86, -0.8];
    seatP = { hz: -0.28, hy: 0.96, bz: 0.5, by: 1.12, bw: 0.32, fz: -0.12, fy: 0.45, fx: 0.18, kz: 0.12, ky: 0.92, lean: 0.24 };
    look = { jacket: [0.05, 0.05, 0.06], pants: [0.04, 0.06, 0.13], helmet: [0.04, 0.04, 0.045], open: false, shoes: [0.05, 0.04, 0.035] };
  } else {                                                                                              // scooters (baúl, ciclomotor y reparto)
    const small = kind === 'motoC';
    const R = small ? 0.21 : 0.26, L = small ? 0.6 : 0.7;
    wheel(R, small ? 0.08 : 0.11, L); wheel(R, small ? 0.09 : 0.13, -L + 0.02);
    const body = kind === 'motoR' ? (g: THREE.BufferGeometry) => trim.push(colorVerts(g, [0.16, 0.17, 0.19])) : (g: THREE.BufferGeometry) => paint.push(g);
    const k = small ? 0.86 : 1;
    body(ellipsoid(0.19 * k, 0.36 * k, 0.1, 0, 0.74 * k, 0.5 * k));                                   // escudo delantero
    body(ellipsoid(0.2 * k, 0.17, 0.42 * k, 0, 0.44 * k, 0.02));                                         // túnel y plataforma
    body(ellipsoid(0.19 * k, 0.2 * k, 0.42 * k, 0, 0.62 * k, -0.5 * k));                                 // carenado trasero
    body(flatBox(0.15, 0.035, 0.42 * k, 0, 0.55 * k, 0.72 * k));                                          // guardabarros
    trim.push(colorVerts(flatBox(0.34 * k, 0.04, 0.5 * k, 0, 0.3 * k, 0.05), dark));                     // suelo
    trim.push(colorVerts(flatBox(0.34 * k, 0.1, 0.62 * k, 0, 0.8 * k, -0.36 * k), seat));                // asiento
    for (const sx of [-1, 1]) trim.push(colorVerts(limb([sx * 0.07, 0.98 * k, 0.5 * k], [sx * 0.07, R, L], 0.03), dark));   // horquilla
    trim.push(colorVerts(flatBox(0.64 * k, 0.045, 0.05, 0, 1.06 * k, 0.44 * k), dark), colorVerts(flatBox(0.2, 0.15, 0.15, 0, 1.12 * k, 0.45 * k), dark));
    trim.push(colorVerts(limb([-0.2, 0.74 * k, -0.45 * k], [-0.17, R + 0.02, -L], 0.035), dark));        // amortiguador
    trim.push(colorVerts(limb([0.2, 0.34 * k, -0.4 * k], [0.2, 0.36 * k, -0.85 * k], 0.06), metal));      // escape
    for (const sx of [-1, 1]) trim.push(colorVerts(flatBox(0.08, 0.06, 0.04, sx * 0.31 * k, 1.13 * k, 0.48 * k), dark));      // retrovisores
    glassG = [flatBox(small ? 0.2 : 0.3, small ? 0.12 : 0.2, 0.03, 0, 1.2 * k, 0.43 * k)];                // parabrisas
    if (kind === 'moto') {                                                                              // baúl trasero
      paint.push(flatBox(0.38, 0.3, 0.4, 0, 1.0, -0.82), flatBox(0.34, 0.04, 0.38, 0, 1.17, -0.82));
      look = { jacket: [0.07, 0.075, 0.1], pants: [0.05, 0.08, 0.17], helmet: null, open: false, shoes: [0.85, 0.85, 0.85] };
    } else if (kind === 'motoR') {                                                                      // caja térmica de reparto sobre el portabultos (color de la instancia, sin marcas)
      paint.push(flatBox(0.46, 0.44, 0.46, 0, 1.12, -0.78), flatBox(0.42, 0.03, 0.42, 0, 1.355, -0.78));
      trim.push(colorVerts(flatBox(0.5, 0.03, 0.5, 0, 0.88, -0.78), dark), colorVerts(flatBox(0.47, 0.03, 0.03, 0, 1.25, -0.545), [0.85, 0.85, 0.82]));
      look = { jacket: [0.1, 0.1, 0.11], pants: [0.06, 0.06, 0.07], helmet: [0.05, 0.05, 0.055], open: false, shoes: [0.06, 0.06, 0.06] };
    } else {                                                                                            // ciclomotor: cestita delantera y casco jet
      trim.push(colorVerts(flatBox(0.3, 0.14, 0.22, 0, 0.92, 0.68), [0.15, 0.15, 0.16]));
      look = { jacket: [0.18, 0.3, 0.22], pants: [0.12, 0.13, 0.15], helmet: [0.9, 0.9, 0.88], open: true, shoes: [0.3, 0.2, 0.12] };
    }
    if (small) { head = [0, 0.8, 0.55]; rearZ = -0.78; rearY = 0.6; sigF = [0.17, 0.8, 0.5]; sigB = [0.15, 0.58, -0.76]; }
    seatP = { hz: -0.4 * k, hy: 0.84 * k, bz: 0.44 * k, by: 1.06 * k, bw: 0.29 * k, fz: 0.32 * k, fy: 0.37 * k, fx: 0.13, kz: 0.25 * k, ky: 0.98 * k, lean: 0.12 };
  }
  const rd = rider(seatP, look);
  trim.push(...rd.trim); paint.push(...rd.paint);
  const glass = glassG;
  const lights = [colorVerts(ellipsoid(0.07, 0.06, 0.04, head[0], head[1], head[2] + 0.01), [0.95, 0.95, 0.85])];
  const tail = [colorVerts(flatBox(0.18, 0.06, 0.05, 0, rearY, rearZ), [0.85, 0.06, 0.06])];
  if (kind === 'moto') tail.push(colorVerts(flatBox(0.2, 0.05, 0.05, 0, 1.0, -1.02), [0.85, 0.06, 0.06]));
  const sig = (sx: number) => [colorVerts(flatBox(0.07, 0.05, 0.05, sx * sigF[0], sigF[1], sigF[2]), [1, 0.62, 0.08]), colorVerts(flatBox(0.07, 0.05, 0.05, sx * sigB[0], sigB[1], sigB[2]), [1, 0.62, 0.08])];
  const sigL = sig(-1), sigR = sig(1);
  const m = (a: THREE.BufferGeometry[]) => mergeGeometries(a.map((g) => { if (!g.attributes.color) colorVerts(g, [1, 1, 1]); return g; }), false)!;
  return {
    paint: m(paint), trim: m(trim), glass: m(glass),
    lights: m(lights), tail: m(tail), sigL: m(sigL), sigR: m(sigR),
    lightsAll: m([...lights, ...tail]), sign: null, chrome: null, legUp: m(rd.legUp), legDown: m(rd.legDown),
  };
}

/** Matrículas con texto de los coches (delantera y trasera): mismo atlas que el autobús, una celda distinta por vehículo. */
function buildCarPlates(sp: Spec): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  if (sp.livery === 'police') {                                                                      // Policía Local de Alicante: rótulo en la banda, escudo, GOIR y tira ajedrezada (cada lado se lee de izquierda a derecha)
    const hw = sp.hwMid + 0.026;
    for (const sx of [1, -1]) {
      const ry = sx * Math.PI / 2;
      P.push(atlasPlane(0.84, 0.21, 0.25, 0.75, CELL_POL, (g) => g.rotateY(ry).translate(sx * hw, 0.67, sx > 0 ? -0.55 : -0.55)));
      P.push(atlasPlane(0.27, 0.27, 0.4375, 0.5625, CELL_BADGE, (g) => g.rotateY(ry).translate(sx * hw, 0.68, 0.85)));
      P.push(atlasPlane(0.4, 0.1, 0.25, 0.75, CELL_GOIR, (g) => g.rotateY(ry).translate(sx * hw, 0.98, -1.25)));
      P.push(atlasPlane(1.9, 0.1, 0.25, 0.75, CELL_CHECK, (g) => g.rotateY(ry).translate(sx * hw, 0.5, 0.0)));
    }
  } else if (sp.livery === 'ambulance') {                                                            // ambulancia SVA: AMBULANCIA en la banda roja, S.V.A., estrellas de la vida
    const hw = sp.hwMid + 0.026;
    for (const sx of [1, -1]) {
      const ry = sx * Math.PI / 2;
      P.push(atlasPlane(0.92, 0.23, 0.25, 0.75, CELL_AMB, (g) => g.rotateY(ry).translate(sx * hw, 1.63, -1.15)));
      P.push(atlasPlane(0.62, 0.155, 0.25, 0.75, CELL_SVA, (g) => g.rotateY(ry).translate(sx * hw, 1.2, -0.25)));
      P.push(atlasPlane(0.6, 0.6, 0.4375, 0.5625, CELL_LIFE, (g) => g.rotateY(ry).translate(sx * hw, 1.2, -1.65)));
    }
    P.push(atlasPlane(0.92, 0.23, 0.25, 0.75, CELL_AMB, (g) => g.rotateY(Math.PI).translate(0, 1.7, sp.rear - 0.03)));                // rótulo en la puerta trasera
    for (const sx of [-1, 1]) P.push(atlasPlane(0.5, 0.5, 0.4375, 0.5625, CELL_LIFE, (g) => g.rotateY(Math.PI).translate(sx * 0.42, 1.3, sp.rear - 0.035)));
  }
  else if (sp.livery === 'taxi') {                                                                   // taxi de Alicante: franja diagonal azul (de arriba-proa a abajo-popa), escudo y ALICANTE en las puertas
    const hw = sp.hwMid + 0.026;
    for (const sx of [1, -1]) {
      const ry = sx * Math.PI / 2;
      P.push(atlasPlane(0.9, 0.5, sx > 0 ? 0.25 : 0.75, sx > 0 ? 0.75 : 0.25, CELL_TAXI, (g) => g.rotateY(ry).translate(sx * hw, 0.68, -0.1)));
      P.push(atlasPlane(0.62, 0.155, 0.25, 0.75, CELL_TAXI2, (g) => g.rotateY(ry).translate(sx * (hw + 0.003), 0.5, sx > 0 ? 0.3 : -0.3)));
    }
  } else if (sp.livery === 'tow') {                                                                  // grúa municipal: rótulo en la puerta de la cabina
    const hw = sp.hwMid + 0.026;
    for (const sx of [1, -1]) P.push(atlasPlane(0.95, 0.24, 0.25, 0.75, CELL_GRUA, (g) => g.rotateY(sx * Math.PI / 2).translate(sx * hw, 0.7, 0.45)));
  }
  else if (sp.livery === 'fire') {                                                                   // bomberos: BOMBEROS grande en el costado del cuerpo, consorcio en la cabina y rótulo trasero
    const hw = sp.hwMid + 0.026;
    for (const sx of [1, -1]) {
      const ry = sx * Math.PI / 2;
      P.push(atlasPlane(2.4, 0.6, 0.25, 0.75, CELL_BOM, (g) => g.rotateY(ry).translate(sx * hw, 1.95, -1.6)));
      P.push(atlasPlane(1.15, 0.29, 0.25, 0.75, CELL_BOMC, (g) => g.rotateY(ry).translate(sx * hw, 1.95, 3.0)));
    }
    P.push(atlasPlane(1.7, 0.42, 0.25, 0.75, CELL_BOM, (g) => g.rotateY(Math.PI).translate(0, 2.0, sp.rear - 0.03)));
  }
  P.push(atlasPlane(0.44, 0.1, 0.25, 0.75, -3, (g) => g.translate(0, 0.46, sp.front + 0.037)));
  P.push(atlasPlane(0.44, 0.1, 0.25, 0.75, -3, (g) => g.rotateY(Math.PI).translate(0, sp.plateY, sp.rear - 0.022)));
  return mergeGeometries(P, false)!;
}

/** Medidas de rueda de una variante (para montar ruedas que giran en el coche del jugador). */
export function wheelSpecOf(id: VariantId): { z: number[]; r: number; track: number } {
  const sp = SPECS[id];
  return { z: sp.wheelZ, r: sp.wheelR, track: sp.track };
}

function buildVariant(id: VariantId, noWheels = false): VariantGeo {
  if (id === 'moto' || id === 'motoN' || id === 'motoC' || id === 'motoR') return buildMoto(id);
  const sp = SPECS[id];
  const paint: THREE.BufferGeometry[] = [], trim: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], lights: THREE.BufferGeometry[] = [], tail: THREE.BufferGeometry[] = [], sigL: THREE.BufferGeometry[] = [], sigR: THREE.BufferGeometry[] = [];
  const NB = sp.bus ? 44 : 22;                                                                                          // más puntos por anillo: contorno más redondo
  const chrome: THREE.BufferGeometry[] = [];
  const K = sp.bus ? 1 : 2;                                                                                           // subdivisión de las estaciones (la carrocería sale más redondeada)
  const rings = smoothPath(sp.st, K).map(([z, hw, yb, yt]) => squircle(NB, hw, (yt - yb) / 2, sp.bus || sp.van ? 4.2 : 3.6).map(([x, y]) => [x, (yt + yb) / 2 + y, z]));
  paint.push(loft(rings, true, true));
  const cabW = sp.bus || sp.van ? 1 : 0.9;                                                                           // el habitáculo de los turismos es más estrecho que la carrocería a la altura de la cintura
  const cr = smoothPath(sp.cab.map(([y, zr, zf, hw]) => [y, zr, zf, hw * cabW] as [number, number, number, number]), K).map(([y, zr, zf, hw]) => squircle(NB, (zf - zr) / 2, hw, sp.bus ? 14 : sp.van ? 3 : 3.4).map(([a, b]) => [b, y, (zf + zr) / 2 + a]));
  glass.push(loft(cr, false, false));
  const roofR = cr[cr.length - 1];
  const cabL = sp.cab[sp.cab.length - 1];
  if (!sp.bus && !sp.ladder) {                                                              // montantes A, B y C: tubos del color de la carrocería que parten el cristal en parabrisas, ventanillas y luneta
    const T = 0.055, up = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion();
    const pillar = (k: number, th: number) => {
      const pts = cr.map((ring) => {
        const cx = ring.reduce((m, v) => m + v[0], 0) / ring.length, cz = ring.reduce((m, v) => m + v[2], 0) / ring.length, v = ring[k];
        const dx = v[0] - cx, dz = v[2] - cz, l = Math.hypot(dx, dz) || 1;
        return new THREE.Vector3(v[0] + (dx / l) * 0.014, v[1], v[2] + (dz / l) * 0.014);
      });
      for (let i = 0; i < pts.length - 1; i++) {
        const d = pts[i + 1].clone().sub(pts[i]), L = d.length();
        if (L < 1e-4) continue;
        q.setFromUnitVectors(up, d.clone().normalize());
        const g = new THREE.BoxGeometry(th, th, L + 0.02).applyQuaternion(q).translate((pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2, (pts[i].z + pts[i + 1].z) / 2).toNonIndexed();
        g.deleteAttribute('uv'); paint.push(g);
      }
    };
    const h = NB / 2, aK = Math.round(NB * 42 / 360), bK = Math.round(NB * 88 / 360), cK = Math.round(h - NB * 40 / 360);
    for (const k of [aK, NB - aK]) pillar(k, T);                    // A: arranca en la base del parabrisas
    for (const k of [cK, NB - cK]) pillar(k, T * 1.25);             // C: tras la ventanilla trasera
    for (const k of [bK, NB - bK]) pillar(k, T * 0.9);              // B: entre puertas
  }
  paint.push(loft(sp.bus || sp.van ? [roofR, roofR.map(([x, y, z]) => [x * (sp.bus ? 0.98 : 0.96), y + 0.045, z])] : [roofR, roofR.map(([x, y, z]) => [x * 0.97, y + 0.018, z]), roofR.map(([x, y, z]) => [x * 0.88, y + 0.034, z]), roofR.map(([x, y, z]) => [x * 0.66, y + 0.044, z]), roofR.map(([x, y, z]) => [x * 0.3, y + 0.048, z])], false, true));   // techo ligeramente abombado en los turismos
  const dark = [0.045, 0.045, 0.05];
  const x0 = sp.hwMid + 0.004;
  const bodyTop = (z: number) => { let ring = rings[0], bd = Infinity; for (const rg of rings) { const d = Math.abs(rg[0][2] - z); if (d < bd) { bd = d; ring = rg; } } return Math.max(...ring.map((q) => q[1])); };
  /** semianchura real de la carrocería a la altura y en la posición z (anillo más cercano): los accesorios se pegan a la chapa en vez de flotar */
  const bodyX = (z: number, y: number) => {
    let ring = rings[0], bd = Infinity;
    for (const rg of rings) { const d = Math.abs(rg[0][2] - z); if (d < bd) { bd = d; ring = rg; } }
    let best = ring[0], by = Infinity;
    for (const q of ring) if (q[0] > 0 && Math.abs(q[1] - y) < by) { by = Math.abs(q[1] - y); best = q; }
    return Math.abs(best[0]);
  };
  // parachoques y parrilla
  if (sp.bus) {
    trim.push(colorVerts(flatBox(sp.hwMid * 1.5, 0.16, 0.12, 0, 0.42, sp.front - 0.04), dark));
    trim.push(colorVerts(flatBox(sp.hwMid * 1.5, 0.14, 0.12, 0, 0.42, sp.rear + 0.04), dark));
  } else {
    // parachoques que siguen el contorno real de la carrocería (antes una losa recta que sobresalía de las esquinas): tramos cortos rotados
    const BY = 0.4, mid = (id: number) => { const rg = rings[id]; let b = rg[0]; for (const q of rg) if (q[0] > 0 && Math.abs(q[1] - BY) < Math.abs(b[1] - BY)) b = q; return [Math.abs(b[0]), b[2]]; };
    for (const end of [1, -1]) {
      const zE = end > 0 ? sp.front : sp.rear, pts: number[][] = [];
      const ids = rings.map((_, i) => i).filter((i) => end * (rings[i][0][2] - zE) > -1.0 && end * (rings[i][0][2] - zE) <= 0.001);
      ids.sort((a, b) => end * (rings[a][0][2] - rings[b][0][2]));
      for (const i of ids) pts.push(mid(i));
      const half = [...pts];
      const path = [...half.slice().reverse().map(([x, z]) => [-x, z]), ...half.map(([x, z]) => [x, z])];                                   // de izquierda a derecha por el frente
      for (let k = 0; k < path.length - 1; k++) {
        const [ax, az] = path[k], [bx, bz] = path[k + 1], L = Math.hypot(bx - ax, bz - az);
        if (L < 0.01) continue;
        const nx = end * (bz - az) / L, nz = -end * (bx - ax) / L;                                                                          // normal hacia fuera
        const g = new THREE.BoxGeometry(0.07, 0.17, L + 0.03).rotateY(Math.atan2(bx - ax, bz - az)).translate((ax + bx) / 2 + nx * 0.025, BY, (az + bz) / 2 + nz * 0.025).toNonIndexed();
        g.deleteAttribute('uv'); trim.push(colorVerts(g, dark));
      }
      // faldón inferior / difusor y toma de aire central
      trim.push(colorVerts(flatBox(sp.hwMid * 1.0, 0.05, 0.1, 0, 0.3, zE - end * 0.02), [0.02, 0.02, 0.025]));
      if (end > 0) trim.push(colorVerts(flatBox(sp.hwMid * 0.9, 0.08, 0.04, 0, 0.4, zE + 0.045), [0.01, 0.01, 0.012]));
    }
  }
  trim.push(colorVerts(flatBox(sp.hwMid * 1.0, sp.bus ? 0.3 : 0.1, 0.05, 0, sp.bus ? 1.0 : sp.headY - 0.2, sp.front + 0.015), [0.03, 0.03, 0.03]));
  for (const sx of [-1, 1]) {
    // faros y pilotos dentro del contorno de la carrocería en esa altura (antes sobresalían de las esquinas)
    const hY = sp.bus ? sp.headY : Math.min(sp.headY, bodyTop(sp.front - 0.1) - 0.05), tY = sp.bus ? sp.tailY : Math.min(sp.tailY, bodyTop(sp.rear + 0.1) - 0.05);   // sobre la chapa real del morro/zaga
    const hX = sp.bus ? sp.hwMid * 0.68 : bodyX(sp.front - 0.12, hY) * 0.62, tX = sp.bus ? sp.hwMid * 0.7 : bodyX(sp.rear + 0.12, tY) * 0.66;
    const iX = sp.bus ? sp.hwMid * 0.9 : bodyX(sp.front - 0.12, hY - 0.08) * 0.88, jX = sp.bus ? sp.hwMid * 0.9 : bodyX(sp.rear + 0.12, tY) * 0.88;
    const lw = sp.bus ? 0.5 : Math.min(0.38, hX * 0.9), tw = sp.bus ? 0.4 : Math.min(0.38, tX * 0.9);
    if (sp.bus || sp.van) {
      lights.push(colorVerts(flatBox(lw, 0.13, 0.09, sx * hX, hY, sp.front - 0.08), [0.95, 0.95, 0.85]));
      tail.push(colorVerts(flatBox(tw, 0.12, 0.09, sx * tX, tY, sp.rear + 0.08), [0.85, 0.06, 0.06]));
    } else {                                                                                                 // faros y pilotos en forma de gota, barridos hacia atrás siguiendo la curva del morro y la zaga
      trim.push(colorVerts(ellipsoid(lw * 0.58, 0.085, 0.06, sx * hX, hY, sp.front - 0.1, sx * 0.5), [0.02, 0.02, 0.025]));          // marco oscuro
      lights.push(colorVerts(ellipsoid(lw * 0.5, 0.058, 0.07, sx * hX, hY + 0.004, sp.front - 0.085, sx * 0.5), [0.95, 0.95, 0.85]));
      tail.push(colorVerts(ellipsoid(tw * 0.52, 0.05, 0.065, sx * tX, tY, sp.rear + 0.085, -sx * 0.45), [0.85, 0.06, 0.06]));
      trim.push(colorVerts(ellipsoid(tw * 0.6, 0.07, 0.05, sx * tX, tY, sp.rear + 0.1, -sx * 0.45), [0.02, 0.02, 0.025]));
    }
    const sg = sx < 0 ? sigL : sigR;                                                                               // intermitentes ámbar en las cuatro esquinas
    sg.push(colorVerts(flatBox(0.14, 0.07, 0.07, sx * iX, hY - 0.09, sp.front - 0.05), [1, 0.62, 0.08]));
    sg.push(colorVerts(flatBox(0.14, 0.07, 0.07, sx * jX, tY + 0.0, sp.rear + 0.05), [1, 0.62, 0.08]));
    {
      const my = sp.bus || sp.van ? sp.mirrorY : Math.min(sp.cab[0][0] + 0.04, bodyTop(sp.mirrorZ) + 0.12), mx = sp.bus || sp.van ? sp.hwMid + 0.07 : bodyX(sp.mirrorZ, my - 0.08) + 0.05;
      paint.push(flatBox(0.1, 0.085, 0.17, sx * mx, my, sp.mirrorZ));
      if (!sp.bus && !sp.van) trim.push(colorVerts(flatBox(0.06, 0.03, 0.04, sx * (mx - 0.07), my - 0.04, sp.mirrorZ), dark));              // pie del retrovisor
    }
    for (const sz of sp.wheelZ) {
      if (!noWheels) trim.push(colorVerts(sp.bus || sp.ladder ? cyl(sp.wheelR, 0.24, sx * sp.track, sp.wheelR, sz, 20) : tire(sp.wheelR, 0.27, sx * sp.track, sp.wheelR, sz, 22), [0.03, 0.03, 0.035]));   // neumático con hombros redondeados
      if (noWheels) { /* las ruedas del jugador son piezas aparte */ }
      else if (sp.bus) trim.push(colorVerts(cyl(sp.wheelR * 0.62, 0.26, sx * (sp.track + 0.005), sp.wheelR, sz, 16), [0.66, 0.68, 0.7]));
      else chrome.push(cyl(sp.wheelR * 0.62, 0.26, sx * (sp.track + 0.005), sp.wheelR, sz, 16));                  // llanta de aleación: metal pulido
      {                                                                                                                                          // paso de rueda: hueco oscuro redondo y labio de plástico por arriba (antes un octógono macizo que sobresalía)
        const wx = sx * (x0 + 0.004), R0 = sp.wheelR;
        const disc = new THREE.CircleGeometry(R0 * 1.1, 28).rotateY(sx * Math.PI / 2).translate(wx, R0, sz).toNonIndexed(); disc.deleteAttribute('uv');
        const lip = new THREE.RingGeometry(R0 * 1.1, R0 * 1.3, 28, 1, 0, Math.PI).rotateY(sx * Math.PI / 2).translate(wx + sx * 0.004, R0, sz).toNonIndexed(); lip.deleteAttribute('uv');
        trim.push(colorVerts(disc, [0.012, 0.012, 0.016]), colorVerts(lip, [0.04, 0.04, 0.045]));
      }
      if (!sp.bus && !noWheels) {                                                                                                                              // llanta: cinco radios oscuros y tapacubos central
        const xs = sx * (sp.track + 0.135), sl = sp.wheelR * 1.0;
        for (let q = 0; q < 5; q++) {
          const sp_ = new THREE.BoxGeometry(0.012, 0.045, sl).rotateX((q * 2 * Math.PI) / 5).translate(xs, sp.wheelR, sz).toNonIndexed();
          sp_.deleteAttribute('uv');
          trim.push(colorVerts(sp_, [0.1, 0.1, 0.12]));
        }
        chrome.push(cyl(sp.wheelR * 0.14, 0.02, xs + sx * 0.002, sp.wheelR, sz, 8));
      }
    }
    if (sp.bus) for (const dz of sp.doors) trim.push(colorVerts(flatBox(0.02, 1.6, 0.025, sx * x0, 1.3, dz), [0.07, 0.07, 0.08]));   // junta de puerta del autobús
    else {
      const zMid = sp.doors.reduce((a, b) => a + b, 0) / sp.doors.length, yb = 0.38, yt = Math.min(sp.cab[0][0] - 0.03, bodyTop(zMid) - 0.09), ym = (yb + yt) / 2;
      for (const dz of sp.doors) trim.push(colorVerts(flatBox(0.012, yt - yb, 0.022, sx * (bodyX(dz, ym) + 0.003), ym, dz), [0.05, 0.05, 0.06]));        // juntas de puerta pegadas a la chapa
      const zs = [...sp.doors].sort((a, b) => a - b), zA = zs[0] - 0.55, zB = zs[zs.length - 1] + 0.45;
      trim.push(colorVerts(flatBox(0.02, 0.07, zB - zA, sx * (bodyX((zA + zB) / 2, 0.34) + 0.004), 0.34, (zA + zB) / 2), [0.04, 0.04, 0.045]));          // faldón lateral
      trim.push(colorVerts(flatBox(0.012, 0.012, zB - zA, sx * (bodyX((zA + zB) / 2, yt) + 0.003), yt, (zA + zB) / 2), [0.05, 0.05, 0.06]));              // línea de cintura
      for (const dz of sp.doors) chrome.push(flatBox(0.03, 0.028, 0.15, sx * (bodyX(dz + 0.3, yt - 0.1) + 0.008), yt - 0.1, dz + 0.3));                   // tirador cromado
      const bz = (sp.cab[1][1] + sp.cab[1][2]) / 2 - 0.1, bh = sp.cab[1][3] * cabW;
      void bz; void bh;
    }
  }
  if (!sp.bus) {
    trim.push(colorVerts(flatBox(0.46, 0.11, 0.03, 0, sp.plateY, sp.rear - 0.005), [0.93, 0.93, 0.9]));         // matrícula trasera
    trim.push(colorVerts(flatBox(0.46, 0.11, 0.03, 0, 0.46, sp.front + 0.02), [0.93, 0.93, 0.9])); // matrícula delantera
    chrome.push(flatBox(sp.hwMid * 0.9, 0.03, 0.03, 0, sp.headY - 0.14, sp.front + 0.03));
    for (const dy of [-0.07, -0.21]) chrome.push(flatBox(sp.hwMid * 0.8, 0.014, 0.02, 0, sp.headY + dy, sp.front + 0.045));          // lamas de la parrilla                       // barra cromada de la parrilla
    chrome.push(flatBox(sp.hwMid * 1.3, 0.025, 0.02, 0, 0.5, sp.front + 0.026));                                // tira cromada del parachoques delantero
    chrome.push(flatBox(sp.hwMid * 1.3, 0.025, 0.02, 0, 0.5, sp.rear - 0.026));                                 // y del trasero
    chrome.push(flatBox(0.5, 0.025, 0.02, 0, sp.plateY + 0.1, sp.rear - 0.012));                                 // moldura sobre la matrícula trasera
  }
  if (id === 'van') {                                                                                    // furgón: puerta lateral corredera y portones traseros
    for (const sx of [-1, 1]) {
      for (const z of [-1.55, -0.05]) trim.push(colorVerts(flatBox(0.012, 1.1, 0.022, sx * (bodyX(z, 1.1) + 0.004), 1.05, z), [0.05, 0.05, 0.06]));
      trim.push(colorVerts(flatBox(0.012, 0.022, 1.5, sx * (bodyX(-0.8, 1.6) + 0.004), 1.6, -0.8), [0.05, 0.05, 0.06]));
      trim.push(colorVerts(flatBox(0.014, 0.05, 0.3, sx * (bodyX(-0.2, 1.1) + 0.006), 1.15, -0.2), [0.08, 0.08, 0.09]));   // tirador de la corredera
    }
    trim.push(colorVerts(flatBox(0.022, 1.3, 0.02, 0, 1.15, sp.rear - 0.008), [0.05, 0.05, 0.06]));       // junta entre portones
    trim.push(colorVerts(flatBox(1.5, 0.02, 0.02, 0, 1.78, sp.rear - 0.008), [0.05, 0.05, 0.06]));
  }
  if (id === 'pickup') {                                                                                // caja de carga abierta: bordas, portón trasero, cabecero y suelo con estriado oscuro
    const zA = sp.rear + 0.06, zB = sp.cab[0][1] - 0.12, zc = (zA + zB) / 2, top = bodyTop(zc), hwB = bodyX(zc, top - 0.12);
    for (const sx of [-1, 1]) paint.push(flatBox(0.08, 0.3, zB - zA, sx * (hwB - 0.05), top + 0.12, zc));
    paint.push(flatBox(hwB * 2 - 0.1, 0.3, 0.08, 0, top + 0.12, zA));
    paint.push(flatBox(hwB * 2 - 0.1, 0.34, 0.08, 0, top + 0.14, zB));
    trim.push(colorVerts(flatBox(hwB * 2 - 0.2, 0.03, zB - zA - 0.1, 0, top + 0.02, zc), [0.03, 0.03, 0.035]));
    trim.push(colorVerts(flatBox(0.9, 0.05, 0.03, 0, top + 0.18, zA - 0.045), [0.03, 0.03, 0.035]));         // manilla del portón
  }
  if (id === 'tow') {                                                                                   // grúa: plataforma plana con barandilla, cabrestante y franjas negras y amarillas en la trasera
    const zA = sp.rear + 0.05, zB = sp.cab[0][1] - 0.1, zc = (zA + zB) / 2, top = bodyTop(zc), hwB = bodyX(zc, top - 0.1);
    trim.push(colorVerts(flatBox(hwB * 2 - 0.06, 0.1, zB - zA, 0, top + 0.1, zc), [0.2, 0.2, 0.22]));       // plataforma
    for (const sx of [-1, 1]) trim.push(colorVerts(flatBox(0.06, 0.12, zB - zA, sx * (hwB - 0.05), top + 0.2, zc), [0.9, 0.62, 0.05]));   // largueros
    trim.push(colorVerts(flatBox(hwB * 2 - 0.2, 0.5, 0.08, 0, top + 0.4, zB - 0.05), [0.14, 0.14, 0.16]));   // cabecero
    trim.push(colorVerts(flatBox(0.34, 0.2, 0.24, 0, top + 0.25, zB - 0.3), [0.5, 0.5, 0.52]));             // cabrestante
    for (let k = 0; k < 6; k++) trim.push(colorVerts(flatBox(0.22, 0.14, 0.02, -0.6 + k * 0.24, top + 0.1, zA - 0.012), k % 2 ? [0.9, 0.62, 0.05] : [0.04, 0.04, 0.05]));
  }
  if (sp.livery === 'taxi') {                                                                           // taxi: banda verde baja en los costados
    for (const sx of [-1, 1]) trim.push(colorVerts(flatBox(0.02, 0.07, 3.6, sx * (sp.hwMid + 0.01), 0.47, 0), [0.12, 0.54, 0.23]));
  }
  if (sp.roofSign) {                                                                                   // luz de techo del taxi: caja luminosa con «TAXI» y el número de tarifa (letras de trazos en las caras delantera y trasera)
    const sz = (cabL[1] + cabL[2]) / 2, sy = roofR[0][1] + 0.12, W = 0.72, H = 0.15, D = 0.24;
    for (const sx of [-1, 1]) trim.push(colorVerts(flatBox(0.04, 0.05, 0.12, sx * 0.24, roofR[0][1] + 0.035, sz), [0.05, 0.05, 0.06]));   // patas
    lights.push(colorVerts(flatBox(W, H, D, 0, sy, sz), [0.98, 0.93, 0.6]));
    trim.push(colorVerts(flatBox(W + 0.02, 0.018, D + 0.02, 0, sy + H / 2, sz), [0.08, 0.08, 0.09]));   // tapa
    trim.push(colorVerts(flatBox(W + 0.02, 0.018, D + 0.02, 0, sy - H / 2, sz), [0.08, 0.08, 0.09]));   // base
    const st = 0.017, ch = 0.08, cw = 0.075, ink = [0.04, 0.04, 0.05];
    const bar = (cx: number, cy: number, w: number, h: number, rot: number, zf: number, m: number, col: number[]) => {
      const g = new THREE.BoxGeometry(w, h, 0.008).rotateZ(rot * m).translate(m * cx, cy, 0).translate(0, 0, zf).toNonIndexed(); g.deleteAttribute('uv');
      (col === ink ? trim : lights).push(colorVerts(g, col));
    };
    const glyph = (c: string, ox: number, zf: number, m: number, col: number[]) => {                    // ox: centro del carácter (x del lado de lectura)
      const y0 = sy, hh = ch / 2, ww = cw / 2 - st / 2;
      const V = (x: number, y: number, h: number) => bar(ox + x, y0 + y, st, h, 0, zf, m, col);
      const Hh = (y: number, w = cw) => bar(ox, y0 + y, w, st, 0, zf, m, col);
      if (c === 'T') { Hh(hh - st / 2); V(0, 0, ch); }
      else if (c === 'A') { V(-ww, 0, ch); V(ww, 0, ch); Hh(hh - st / 2); Hh(0); }
      else if (c === 'I') V(0, 0, ch);
      else if (c === 'X') { const a = Math.atan2(cw, ch); bar(ox, y0, st, Math.hypot(cw, ch), a, zf, m, col); bar(ox, y0, st, Math.hypot(cw, ch), -a, zf, m, col); }
      else if (c === '1') { V(ww, 0, ch); bar(ox - ww * 0.4, y0 + hh * 0.7, cw * 0.55, st, 0.6, zf, m, col); }
    };
    for (const m of [1, -1]) {                                                                          // m = 1 cara delantera (+z), −1 trasera
      const zf = sz + m * (D / 2 + 0.005);
      'TAXI'.split('').forEach((c, i) => glyph(c, (-0.255 + i * 0.1) * 1, zf, m, ink));                  // texto negro sobre fondo luminoso
      lights.push(colorVerts((() => { const g = new THREE.BoxGeometry(0.085, 0.1, 0.008).translate(m * 0.29, sy, zf).toNonIndexed(); g.deleteAttribute('uv'); return g; })(), [0.1, 0.9, 0.2]));   // casilla verde de tarifa
      glyph('1', 0.29, zf + m * 0.006, m, ink);                                                           // tarifa 1
    }
  }
  if (sp.bus) {
    // librea de Alicante (fotos del usuario; rojo intenso: los colores de vértice son lineales, por eso el valor es tan bajo): cuerpo blanco (la «pintura» se tiñe de blanco),
    // frontal y zaga enteros en rojo, zócalo rojo corrido bajo las ventanillas, marcos rojos en las puertas y la flecha roja y naranja junto a la zaga
    const RED = [0.72, 0.005, 0.012], ORANGE = [0.95, 0.32, 0.02];
    const hw = sp.hwMid + 0.012, F = sp.front, Rr = sp.rear;
    for (const sx of [-1, 1]) {
      trim.push(colorVerts(flatBox(0.03, 0.42, F - Rr - 0.2, sx * hw, 0.66, (F + Rr) / 2), RED));                                                 // zócalo rojo corrido (encima, chapa blanca hasta las ventanillas)
      trim.push(colorVerts(flatBox(0.03, 0.16, F - Rr - 0.3, sx * hw, 0.47, (F + Rr) / 2), [0.62, 0.62, 0.64]));                                  // faldón gris
      trim.push(colorVerts(flatBox(0.03, 2.05, 0.9, sx * hw, 1.55, F - 0.45), RED));                                                              // el rojo del frontal envuelve la esquina
      trim.push(colorVerts(flatBox(0.03, 2.2, 0.75, sx * hw, 1.6, Rr + 0.37), RED));                                                              // y el de la zaga
      for (const [dy, dz, ln, col] of [[0, 0, 0.95, RED], [0.17, 0.1, 0.75, ORANGE]] as [number, number, number, number[]][]) {                   // flecha roja y naranja junto a la zaga, por encima del zócalo
        const g = new THREE.BoxGeometry(0.02, 0.09, ln).rotateX(-0.42).translate(sx * (hw + 0.004), 1.18 + dy, Rr + 1.35 + dz).toNonIndexed(); g.deleteAttribute('uv'); trim.push(colorVerts(g, col));
      }
    }
    // ventanillas: antes la franja de cristal era una sola banda oscura y metalizada (se veía como un panel negro). Ahora, paños de cristal tintado
    // (gris azulado, más claro que el negro) separados por montantes negros, con un marco fino claro arriba y abajo; el logotipo y el número quedan por fuera
    const PANE = [0.15, 0.2, 0.25], GLINT = [0.34, 0.4, 0.46], PILLAR = [0.012, 0.012, 0.014], FRAME = [0.8, 0.8, 0.82];
    const wx = 1.306, wy0 = 1.13, wy1 = 2.3, z0 = Rr + 0.85, z1 = F - 1.0, n = Math.round((z1 - z0) / 1.45), pitch = (z1 - z0) / n;
    const spans: [number, number][][] = [[], []];
    for (const sx of [-1, 1]) {
      trim.push(colorVerts(flatBox(0.012, 0.05, z1 - z0, sx * wx, wy0 - 0.03, (z0 + z1) / 2), FRAME));                                         // marco inferior
      trim.push(colorVerts(flatBox(0.012, 0.05, z1 - z0, sx * wx, wy1 + 0.03, (z0 + z1) / 2), FRAME));                                         // marco superior
      for (let k = 0; k < n; k++) {
        const zc = z0 + pitch * (k + 0.5);
        if (sx > 0 && sp.doors.some((dz) => Math.abs(dz - zc) < 0.62 + pitch / 2 - 0.1)) continue;                                              // el lado derecho tiene las puertas
        trim.push(colorVerts(flatBox(0.01, wy1 - wy0, pitch - 0.14, sx * wx, (wy0 + wy1) / 2, zc), PANE));
        spans[sx > 0 ? 1 : 0].push([zc - (pitch - 0.14) / 2, zc + (pitch - 0.14) / 2]);
        trim.push(colorVerts(flatBox(0.01, 0.22, pitch - 0.14, sx * (wx + 0.0005), wy1 - 0.2, zc), GLINT));                                     // reflejo del cielo en lo alto del cristal
      }
      for (let k = 0; k <= n; k++) trim.push(colorVerts(flatBox(0.014, wy1 - wy0 + 0.04, 0.12, sx * (wx + 0.001), (wy0 + wy1) / 2, z0 + pitch * k), PILLAR));   // montantes
    }
    const riders = windowRiders({ x: wx + 0.005, y0: wy0, y1: wy1, floor: 0.4, spans, glass: PANE, seated: 0.72, standing: 0.28, seed: 215 });   // viajeros tras el cristal
    if (riders) trim.push(riders);
    for (const dz of sp.doors) {                                                                                                                  // puertas de viajeros (lado derecho) con marcos rojos
      trim.push(colorVerts(flatBox(0.03, 2.0, 1.15, 1.295, 1.5, dz), [0.03, 0.04, 0.05]));
      for (const e of [-0.29, 0.29]) trim.push(colorVerts(flatBox(0.01, 1.5, 0.5, 1.312, 1.62, dz + e), PANE));                                // cristales de las dos hojas
      for (const e of [-0.62, 0.62]) trim.push(colorVerts(flatBox(0.03, 2.05, 0.08, 1.3, 1.5, dz + e), RED));
    }
    trim.push(colorVerts(flatBox(sp.hwMid * 2.0, 1.15, 0.07, 0, 0.9, F + 0.012), RED));                                                           // frontal rojo bajo el parabrisas
    trim.push(colorVerts(flatBox(sp.hwMid * 2.0, 0.55, 0.07, 0, 2.66, F + 0.008), RED));                                                          // cenefa roja con el rótulo
    for (const sx of [-1, 1]) trim.push(colorVerts(flatBox(0.16, 1.3, 0.07, sx * (sp.hwMid - 0.08), 1.85, F + 0.01), RED));                      // montantes rojos del parabrisas
    trim.push(colorVerts(flatBox(sp.hwMid * 2.0, 1.25, 0.07, 0, 1.1, Rr - 0.012), RED));                                                          // zaga roja
    trim.push(colorVerts(flatBox(sp.hwMid * 1.7, 1.05, 0.05, 0, 2.2, Rr - 0.03), [0.04, 0.05, 0.06]));                                            // luneta trasera
    trim.push(colorVerts(flatBox(sp.hwMid * 2.0, 0.25, 0.07, 0, 2.86, Rr - 0.012), RED));
    trim.push(colorVerts(flatBox(1.6, 0.3, 0.05, 0, 2.62, F + 0.03), [0.02, 0.02, 0.02]));                                                       // marco del rótulo de destino (el texto LED es una malla aparte)
    trim.push(colorVerts(flatBox(1.0, 0.3, 2.2, 0, roofR[0][1] + 0.2, -0.8), [0.88, 0.88, 0.9]));                                                 // equipo de aire acondicionado en el techo
    trim.push(colorVerts(flatBox(1.2, 0.35, 1.4, 0, roofR[0][1] + 0.22, -4.6), [0.86, 0.86, 0.88]));                                              // carenado del motor trasero
  } else if (!sp.van) {
    trim.push(colorVerts(flatBox(0.05, 0.05, 0.2, 0, roofR[0][1] + 0.02, cabL[1] + 0.35), dark));   // antena aleta de tiburón
  }
  if (sp.livery === 'police') {                                                                         // librea de la Policía Local de Alicante: banda azul marino, capó azul con uve amarilla y trazo amarillo en la aleta trasera
    const NAVY = [0.006, 0.02, 0.16], YEL = [0.96, 0.58, 0.0];
    const sl = (w: number, h: number, d: number, cx: number, cy: number, cz: number, rx: number, ry2: number, col: number[]) => {
      const g = new THREE.BoxGeometry(w, h, d).rotateY(ry2).rotateX(rx).translate(cx, cy, cz).toNonIndexed(); g.deleteAttribute('uv'); trim.push(colorVerts(g, col));
    };
    for (const sx of [-1, 1]) {
      sl(0.02, 0.22, 3.1, sx * (sp.hwMid + 0.012), 0.67, -0.05, 0, 0, NAVY);                            // banda lateral
      sl(0.016, 0.075, 0.62, sx * (sp.hwMid - 0.005), 0.79, -1.3, 0.55, 0, YEL);                         // trazo amarillo oblicuo
    }
    const topY = (z: number) => { const s = sp.st; if (z <= s[0][0]) return s[0][3]; for (let i = 0; i < s.length - 1; i++) if (z <= s[i + 1][0]) { const t = (z - s[i][0]) / (s[i + 1][0] - s[i][0]); return s[i][3] + (s[i + 1][3] - s[i][3]) * t; } return s[s.length - 1][3]; };
    const zs = [0.95, 1.5, 1.95];
    for (let i = 0; i < zs.length - 1; i++) {                                                          // capó azul, siguiendo la pendiente
      const y0 = topY(zs[i]), y1 = topY(zs[i + 1]), dz = zs[i + 1] - zs[i], L = Math.hypot(dz, y1 - y0), ang = Math.atan2(y0 - y1, dz);
      sl(1.12, 0.012, L, 0, (y0 + y1) / 2 + 0.008, (zs[i] + zs[i + 1]) / 2, ang, 0, NAVY);
    }
    const yc = topY(1.45), sA = Math.atan2(topY(1.2) - topY(1.7), 0.5);
    for (const sx of [-1, 1]) sl(0.1, 0.01, 0.62, sx * 0.24, yc + 0.014, 1.5, sA, sx * 0.72, YEL);       // uve amarilla del capó
  } else if (sp.livery === 'ambulance') {                                                               // ambulancia: bandas rojas, franja trasera roja, laterales blancos
    const RED = [0.55, 0.012, 0.016];
    const hwA = sp.hwMid + 0.012;
    for (const sx of [-1, 1]) {
      trim.push(colorVerts(flatBox(0.02, 0.24, 3.05, sx * hwA, 1.63, -1.1), RED));                      // banda roja superior del cajón
      trim.push(colorVerts(flatBox(0.02, 0.2, 3.9, sx * hwA, 0.98, -0.65), RED));                        // banda roja inferior
      trim.push(colorVerts(flatBox(0.02, 0.2, 1.1, sx * hwA, 1.05, 1.15), RED));                         // continúa por la puerta de la cabina
    }
    trim.push(colorVerts(flatBox(1.7, 0.24, 0.02, 0, 1.7, sp.rear - 0.012), RED));                       // banda trasera
    trim.push(colorVerts(flatBox(1.8, 0.22, 0.02, 0, 0.55, sp.rear - 0.012), [0.04, 0.04, 0.045]));      // parachoques trasero negro
    trim.push(colorVerts(flatBox(1.8, 0.22, 0.02, 0, 0.5, sp.front + 0.012), [0.04, 0.04, 0.045]));
  }
  if (sp.livery === 'fire') {                                                                           // bomberos: banda blanca reflectante con ajedrezado rojo/amarillo, faldón gris, chasis negro
    const hwF = sp.hwMid + 0.012;
    for (const sx of [-1, 1]) {
      trim.push(colorVerts(flatBox(0.02, 0.2, 8.6, sx * hwF, 1.25, 0.0), [0.92, 0.92, 0.88]));          // banda blanca
      trim.push(colorVerts(flatBox(0.02, 0.07, 8.6, sx * hwF, 1.08, 0.0), [0.95, 0.75, 0.02]));         // filete amarillo reflectante
      trim.push(colorVerts(flatBox(0.02, 0.35, 8.9, sx * hwF, 0.62, 0.0), [0.12, 0.12, 0.13]));          // faldón oscuro
      for (let k = 0; k < 8; k++) trim.push(colorVerts(flatBox(0.022, 0.2, 0.34, sx * hwF, 1.25, -4.0 + k * 1.1 + 0.3), [0.72, 0.05, 0.05]));   // marcas rojas de la banda
    }
    for (let k = 0; k < 6; k++) {                                                                       // rótulo trasero: chevrones rojos y blancos
      trim.push(colorVerts(flatBox(1.6, 0.18, 0.02, 0, 0.9 + k * 0.0, sp.rear - 0.012), k % 2 ? [0.92, 0.92, 0.88] : [0.72, 0.05, 0.05]));
      break;
    }
    trim.push(colorVerts(flatBox(1.5, 0.2, 0.02, 0, 0.7, sp.front + 0.012), [0.1, 0.1, 0.11]));
  }
  if (sp.stripe) {                                                                                      // franja lateral
    const zc = sp.van ? 0.4 : -0.1, ln = id === 'fire' ? 6.4 : sp.van ? 3.8 : 2.4;
    for (const sx of [-1, 1]) trim.push(colorVerts(flatBox(0.02, 0.2, ln, sx * (sp.hwMid + 0.01), id === 'fire' ? 1.3 : 0.7, id === 'fire' ? 0 : zc), sp.stripe));
  }
  if (sp.lightBar && sp.livery === 'police') {                                                           // barra de luces de la Policía Local: dos módulos azules con base negra
    const ry = roofR[0][1] + 0.1, rz = (cabL[1] + cabL[2]) / 2;
    trim.push(colorVerts(flatBox(1.0, 0.06, 0.34, 0, ry, rz), [0.04, 0.04, 0.05]));
    for (const sx of [-1, 1]) lights.push(colorVerts(flatBox(0.46, 0.1, 0.3, sx * 0.25, ry + 0.07, rz), [0.1, 0.25, 1.0]));
  } else if (sp.lightBar && sp.livery === 'ambulance') {                                                 // ambulancia: barra azul ancha delante del cajón y destellos azul/ámbar detrás
    const ry = 1.84 + 0.05;
    trim.push(colorVerts(flatBox(1.6, 0.06, 0.32, 0, ry, 0.5), [0.04, 0.04, 0.05]));
    for (const sx of [-1, 1]) lights.push(colorVerts(flatBox(0.74, 0.1, 0.28, sx * 0.4, ry + 0.07, 0.5), [0.1, 0.25, 1.0]));
    for (const sx of [-1, 1]) lights.push(colorVerts(flatBox(0.3, 0.1, 0.2, sx * 0.55, 1.86, sp.rear + 0.2), sx > 0 ? [1.0, 0.55, 0.05] : [0.1, 0.25, 1.0]));
    for (const sx of [-1, 1]) lights.push(colorVerts(flatBox(0.2, 0.08, 0.06, sx * 0.5, 0.62, sp.front + 0.02), [0.1, 0.25, 1.0]));          // destellos del frontal
  } else if (sp.lightBar && sp.livery === 'tow') {                                                       // grúa: barra ámbar sobre la cabina
    const ry = roofR[0][1] + 0.1, rz = (cabL[1] + cabL[2]) / 2;
    trim.push(colorVerts(flatBox(0.9, 0.06, 0.3, 0, ry, rz), [0.05, 0.05, 0.06]));
    for (const sx of [-1, 1]) lights.push(colorVerts(flatBox(0.4, 0.1, 0.26, sx * 0.24, ry + 0.07, rz), [1.0, 0.6, 0.05]));
  } else if (sp.lightBar) {                                                                              // barra de luces: azul y rojo
    const ry = roofR[0][1] + 0.12, rz = id === 'fire' ? 3.5 : sp.van ? 1.5 : (cabL[1] + cabL[2]) / 2;
    trim.push(colorVerts(flatBox(0.9, 0.07, 0.3, 0, ry, rz), [0.12, 0.12, 0.14]));
    lights.push(colorVerts(flatBox(0.42, 0.11, 0.26, -0.22, ry + 0.08, rz), [0.1, 0.25, 1.0]));
    lights.push(colorVerts(flatBox(0.42, 0.11, 0.26, 0.22, ry + 0.08, rz), [1.0, 0.1, 0.1]));
  }
  if (sp.ladder) {                                                                                       // escalera y cuerpo de bomba
    trim.push(colorVerts(flatBox(0.5, 0.18, 6.4, 0, 3.3, -0.9), [0.72, 0.72, 0.75]));
    trim.push(colorVerts(flatBox(1.6, 0.9, 5.0, 0, 3.35, -1.5), [0.8, 0.12, 0.1]));
  }
  return {
    paint: mergeGeometries(paint, false)!, trim: mergeGeometries(trim, false)!,
    glass: mergeGeometries(glass, false)!, lights: mergeGeometries(lights, false)!, tail: mergeGeometries(tail, false)!,
    sigL: mergeGeometries(sigL, false)!, sigR: mergeGeometries(sigR, false)!, lightsAll: mergeGeometries([...lights, ...tail], false)!,
    sign: sp.bus ? buildBusPlanes(sp) : buildCarPlates(sp), plateOnly: !sp.bus,
    chrome: chrome.length ? mergeGeometries(chrome, false)! : null,
  };
}

/** Mallas instanciadas de un vehículo (pintura teñida, accesorios, cristal y luces) que comparten matrices.
 *  Los coches en marcha llevan además pilotos (más brillo al frenar) e intermitentes que parpadean; los aparcados, las luces fijas. */
const HIDE_M = new THREE.Matrix4().makeTranslation(0, -1e4, 0);

export class CarSet {
  readonly paint: THREE.InstancedMesh;
  readonly trim: THREE.InstancedMesh;
  readonly glass: THREE.InstancedMesh;
  readonly lights: THREE.InstancedMesh;
  readonly tail: THREE.InstancedMesh | null;
  readonly sigL: THREE.InstancedMesh | null;
  readonly sigR: THREE.InstancedMesh | null;
  /** rótulo LED de destino del autobús (celda del atlas por instancia) */
  readonly sign: THREE.InstancedMesh | null;
  readonly chrome: THREE.InstancedMesh | null;
  /** motos: pierna izquierda del piloto, apoyada en la moto o en el suelo (se muestra una u otra por instancia) */
  readonly legUp: THREE.InstancedMesh | null;
  readonly legDown: THREE.InstancedMesh | null;
  private signCells: THREE.InstancedBufferAttribute | null = null;
  private plateCells: THREE.InstancedBufferAttribute | null = null;
  private tmpC = new THREE.Color();
  constructor(g: VariantGeo, mats: { paint: THREE.Material; trim: THREE.Material; glass: THREE.Material; lights: THREE.Material; sign?: THREE.Material; plate?: THREE.Material; chrome?: THREE.Material }, count: number, moving: boolean, shadow = true) {
    this.paint = new THREE.InstancedMesh(g.paint, mats.paint, count);
    this.trim = new THREE.InstancedMesh(g.trim, mats.trim, count);
    this.glass = new THREE.InstancedMesh(g.glass, mats.glass, count);
    this.lights = new THREE.InstancedMesh(moving ? g.lights : g.lightsAll, mats.lights, count);
    this.tail = moving ? new THREE.InstancedMesh(g.tail, mats.lights, count) : null;
    this.sigL = moving ? new THREE.InstancedMesh(g.sigL, mats.lights, count) : null;
    this.sigR = moving ? new THREE.InstancedMesh(g.sigR, mats.lights, count) : null;
    this.chrome = g.chrome && mats.chrome ? new THREE.InstancedMesh(g.chrome, mats.chrome, count) : null;
    this.legUp = g.legUp ? new THREE.InstancedMesh(g.legUp, mats.trim, count) : null;
    this.legDown = g.legDown ? new THREE.InstancedMesh(g.legDown, mats.trim, count) : null;
    const signMat = g.plateOnly ? mats.plate : mats.sign;
    if (g.sign && signMat) {
      const geo = g.sign.clone();
      this.signCells = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
      this.plateCells = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
      geo.setAttribute('aCell', this.signCells);
      geo.setAttribute('aPlate', this.plateCells);
      this.sign = new THREE.InstancedMesh(geo, signMat, count);
    } else this.sign = null;
    for (const m of this.all()) { m.frustumCulled = false; m.castShadow = shadow && !(m === this.lights || m === this.tail || m === this.sigL || m === this.sigR || m === this.sign || m === this.chrome); }
  }
  private all(): THREE.InstancedMesh[] { return [this.paint, this.trim, this.glass, this.lights, ...(this.tail ? [this.tail, this.sigL!, this.sigR!] : []), ...(this.sign ? [this.sign] : []), ...(this.chrome ? [this.chrome] : []), ...(this.legUp ? [this.legUp, this.legDown!] : [])]; }
  /** Celda del atlas de rótulos que muestra la instancia i (0 = fuera de servicio, 1 = ALICANTE, …). */
  setSign(i: number, cell: number) { if (this.signCells) this.signCells.setX(i, cell); }
  /** Celda del atlas con la matrícula de la instancia i. */
  setPlate(i: number, cell: number) { if (this.plateCells) this.plateCells.setX(i, cell); }
  /** tailK: brillo de los pilotos (1 normal, más al frenar); sigL/sigR: 1 = intermitente encendido. */
  set(i: number, m: THREE.Matrix4, color: THREE.Color, tailK = 1, sigL = 0, sigR = 0) {
    for (const x of this.all()) x.setMatrixAt(i, m);
    this.paint.setColorAt(i, color);
    if (this.tail) {
      this.tail.setColorAt(i, this.tmpC.setScalar(tailK));
      this.sigL!.setColorAt(i, this.tmpC.setScalar(sigL * 2.4));
      this.sigR!.setColorAt(i, this.tmpC.setScalar(sigR * 2.4));
    }
  }
  /** Moto parada: el piloto apoya el pie izquierdo en el suelo; en marcha, lo lleva en la moto. La pierna que no toca se aparta bajo tierra (con escala 1: sin normales nulas). */
  setStance(i: number, down: boolean) {
    if (!this.legUp) return;
    (down ? this.legUp : this.legDown!).setMatrixAt(i, HIDE_M);
  }
  get count() { return this.paint.count; }
  set count(n: number) { for (const x of this.all()) x.count = n; }
  flush() {
    for (const m of this.all()) m.instanceMatrix.needsUpdate = true;
    for (const m of [this.paint, this.tail, this.sigL, this.sigR]) if (m?.instanceColor) m.instanceColor.needsUpdate = true;
    if (this.signCells) this.signCells.needsUpdate = true;
    if (this.plateCells) this.plateCells.needsUpdate = true;
  }
  addTo(scene: THREE.Scene) { scene.add(...this.all()); }
  removeFrom(scene: THREE.Scene) { scene.remove(...this.all()); }
  dispose() { for (const m of this.all()) m.dispose(); }
}

/** Geometrías y materiales compartidos de todos los vehículos. */
export class VehicleLib {
  private geos = new Map<VariantId, VariantGeo>();
  readonly mats = {
    paint: new THREE.MeshPhysicalMaterial({ roughness: 0.32, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.08 }),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }),
    glass: glossy(new THREE.MeshStandardMaterial({ color: 0x1a2733, roughness: 0.06, metalness: 0.78, envMapIntensity: 1.9 })),
    lights: new THREE.MeshBasicMaterial({ vertexColors: true }),
    /** rótulo LED: sin iluminación, con la celda del atlas elegida por instancia (atributo aCell) */
    sign: new THREE.MeshBasicMaterial({ toneMapped: false }),
    /** matrículas de los coches: mismo atlas, pero con tonemapping y sin el brillo del rótulo LED */
    plate: new THREE.MeshBasicMaterial(),
    /** cromados y llantas de aleación */
    chrome: glossy(new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.2, metalness: 1, envMapIntensity: 1.3 })),
  };
  private signUniforms = { uRows: { value: 1 }, uCols: { value: SIGN_COLS } };

  constructor() {
    const hook = (sh: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }) => {
      sh.uniforms.uRows = this.signUniforms.uRows;
      sh.uniforms.uCols = this.signUniforms.uCols;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aCell; attribute float aPlate; attribute float aSel; varying float vCell;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = aSel >= -0.5 ? aSel : (aSel > -1.5 ? aCell : (aSel > -2.5 ? aCell + 1.0 : aPlate));');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vCell; uniform float uRows; uniform float uCols;')
        .replace('#include <map_fragment>', `
          float sRow = floor((vCell + 0.5) / uCols);
          float sCol = vCell - sRow * uCols;
          vec2 suv = vec2((sCol + vMapUv.x) / uCols, 1.0 - (sRow + (1.0 - vMapUv.y)) / uRows);
          diffuseColor *= texture2D(map, suv);`);
    };
    for (const mat of [this.mats.sign, this.mats.plate]) { mat.customProgramCacheKey = () => 'bus-sign'; mat.onBeforeCompile = hook as unknown as THREE.Material['onBeforeCompile']; }
    this.setBusSigns(buildSignCells([]).cells);                              // atlas por defecto: decales de emergencias y matrículas (los autobuses lo regeneran con sus rótulos)
  }

  /** (Re)genera el atlas de rótulos con los textos dados (celda 0 = fuera de servicio, 1 = sin línea). */
  setBusSigns(cells: CellSpec[]) {
    const { texture, rows } = createSignAtlas(cells);
    this.mats.sign.map?.dispose();
    this.mats.sign.map = texture;
    this.mats.sign.needsUpdate = true;
    this.mats.plate.map = texture;
    this.mats.plate.needsUpdate = true;
    this.signUniforms.uRows.value = rows;
  }
  /** Luces de los coches aparcados (se apagan de noche). */
  readonly parkedLights = new THREE.MeshBasicMaterial({ vertexColors: true });

  private geos2 = new Map<VariantId, VariantGeo>();
  geo(v: VariantId, noWheels = false): VariantGeo {
    const m = noWheels ? this.geos2 : this.geos;
    let g = m.get(v);
    if (!g) { g = buildVariant(v, noWheels); m.set(v, g); }
    return g;
  }

  makeSet(v: VariantId, count: number, parked: boolean, shadow = true, noWheels = false): CarSet {
    return new CarSet(this.geo(v, noWheels), parked ? { ...this.mats, lights: this.parkedLights } : this.mats, count, !parked, shadow);
  }

  setLightLevel(lv: number) {
    this.mats.lights.color.setScalar(1 + 1.8 * lv);
    this.mats.sign.color.setScalar(1 + 1.2 * lv);
    this.parkedLights.color.setScalar(1 - 0.85 * lv);
    this.mats.plate.color.setScalar(1 - 0.55 * lv);                                 // las matrículas de noche se ven más oscuras (sin brillo propio)
  }

  dispose() {
    for (const g of [...this.geos.values(), ...this.geos2.values()]) { g.paint.dispose(); g.trim.dispose(); g.glass.dispose(); g.lights.dispose(); g.tail.dispose(); g.sigL.dispose(); g.sigR.dispose(); g.lightsAll.dispose(); g.sign?.dispose(); }
    for (const m of Object.values(this.mats)) m.dispose();
    this.parkedLights.dispose();
  }
}
