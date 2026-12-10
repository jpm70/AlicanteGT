import * as THREE from 'three';
import { applyFoliageWind } from './wind';

/** Pequeño generador pseudoaleatorio determinista (la copa es igual en todos los árboles; la variedad la da la escala, el giro y el tinte de cada uno). */
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CELL = 128;
const COLS = 4, ROWS = 2;

/** Atlas de follaje (4 × 2 celdas, fondo transparente): 0-3 ramitas de hoja ancha de formas y verdes distintos; 4 agujas de pino; 5 hojas estrechas y plateadas de olivo;
 6 racimos de flor lila de jacaranda; 7 hojas brillantes de naranjo con naranjas. Y dos texeles sólidos: verde oscuro (interior de la copa) y marrón (ramas). */
export function createFoliageTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = CELL * COLS; cv.height = CELL * ROWS;
  const c = cv.getContext('2d')!;
  const r = mulberry(7);
  const leaf = (x: number, y: number, ang: number, len: number, wid: number, rgb: [number, number, number], vein = true) => {
    const [a, b, d] = rgb;
    c.save();
    c.translate(x, y); c.rotate(ang);
    const g = c.createLinearGradient(0, -wid, 0, wid);
    g.addColorStop(0, `rgb(${a + 28},${b + 36},${d + 12})`);
    g.addColorStop(0.55, `rgb(${a},${b},${d})`);
    g.addColorStop(1, `rgb(${a - 18},${b - 30},${d - 8})`);
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(len * 0.25, -wid * 1.1, len * 0.75, -wid * 0.9, len, 0);        // hoja lanceolada con punta
    c.bezierCurveTo(len * 0.75, wid * 0.9, len * 0.25, wid * 1.1, 0, 0);
    c.fill();
    if (vein) {
      c.strokeStyle = `rgba(${a + 50},${b + 62},${d + 30},0.7)`;                        // nervio central
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(len * 0.92, 0); c.stroke();
    }
    c.restore();
  };
  const twig = (cx: number, cy: number, ang: number, L: number, w = 2) => {
    c.strokeStyle = 'rgba(92,70,44,0.9)'; c.lineWidth = w;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(ang) * L, cy + Math.sin(ang) * L); c.stroke();
  };
  const H = CELL / 2;
  for (let k = 0; k < COLS * ROWS; k++) {
    const ox = (k % COLS) * CELL, oy = Math.floor(k / COLS) * CELL;
    c.save();
    c.beginPath(); c.rect(ox, oy, CELL, CELL); c.clip();
    c.translate(ox, oy);
    if (k < 4) {                                                                    // hoja ancha: cuatro ramitas desde el centro con 9 pares de hojas
      for (let t = 0; t < 4; t++) {
        const base = (t / 4) * Math.PI * 2 + r() * 0.8;
        twig(H, H, base, 46);
        for (let i = 0; i < 9; i++) {
          const s = 0.14 + i * 0.1;
          const px = H + Math.cos(base) * 46 * s, py = H + Math.sin(base) * 46 * s;
          for (const side of [-1, 1]) { const q = r() * r(); leaf(px, py, base + side * (0.6 + r() * 0.6), 20 + r() * 13, 6 + r() * 3, [62 + q * 40, 120 + q * 50, 36 + q * 22]); }
        }
        const q = r(); leaf(H + Math.cos(base) * 46, H + Math.sin(base) * 46, base, 28, 8, [62 + q * 40, 120 + q * 50, 36 + q * 22]);
      }
    } else if (k === 4) {                                                           // pino carrasco: penachos de agujas finas al final de ramillas
      for (let t = 0; t < 7; t++) {
        const base = (t / 7) * Math.PI * 2 + r() * 0.5, L = 26 + r() * 20;
        twig(H, H, base, L, 2.2);
        const tx = H + Math.cos(base) * L, ty = H + Math.sin(base) * L;
        for (let i = 0; i < 46; i++) {
          const a = base + (r() - 0.5) * 2.6, l = 10 + r() * 14, q = r();
          c.strokeStyle = `rgba(${40 + q * 30},${70 + q * 40},${42 + q * 22},0.95)`; c.lineWidth = 1.1;
          c.beginPath(); c.moveTo(tx - Math.cos(base) * 6 * r(), ty - Math.sin(base) * 6 * r()); c.lineTo(tx + Math.cos(a) * l, ty + Math.sin(a) * l); c.stroke();
        }
      }
    } else if (k === 5) {                                                           // olivo: ramillas con muchas hojas estrechas, verde grisáceo por el haz y plateadas por el envés
      for (let t = 0; t < 6; t++) {
        const base = (t / 6) * Math.PI * 2 + r() * 0.6;
        twig(H, H, base, 52, 1.5);
        for (let i = 0; i < 12; i++) {
          const s = 0.1 + i * 0.075, px = H + Math.cos(base) * 52 * s, py = H + Math.sin(base) * 52 * s;
          for (const side of [-1, 1]) leaf(px, py, base + side * (0.5 + r() * 0.4), 13 + r() * 6, 2.4, r() < 0.45 ? [150, 160, 128] : [92, 108, 74], false);
        }
      }
    } else if (k === 6) {                                                           // jacaranda: racimos de flores lilas entre hojitas muy finas
      for (let t = 0; t < 5; t++) {
        const base = (t / 5) * Math.PI * 2 + r() * 0.6;
        twig(H, H, base, 48, 1.6);
        for (let i = 0; i < 14; i++) { const s = 0.2 + i * 0.055; leaf(H + Math.cos(base) * 48 * s, H + Math.sin(base) * 48 * s, base + (i % 2 ? 1 : -1) * 1.1, 9, 2, [70, 120, 50], false); }
      }
      for (let j = 0; j < 14; j++) {
        const a = r() * Math.PI * 2, d = 12 + r() * 40, cx = H + Math.cos(a) * d, cy = H + Math.sin(a) * d;
        for (let i = 0; i < 16; i++) {
          const q = r();
          c.fillStyle = `rgb(${135 + q * 45},${105 + q * 40},${200 + q * 40})`;
          c.beginPath(); c.arc(cx + (r() - 0.5) * 16, cy + (r() - 0.5) * 16, 2.6 + r() * 2, 0, Math.PI * 2); c.fill();
        }
      }
    } else {                                                                        // naranjo: hojas oscuras y brillantes y algunas naranjas
      for (let t = 0; t < 5; t++) {
        const base = (t / 5) * Math.PI * 2 + r() * 0.6;
        twig(H, H, base, 46);
        for (let i = 0; i < 8; i++) {
          const s = 0.15 + i * 0.11, px = H + Math.cos(base) * 46 * s, py = H + Math.sin(base) * 46 * s;
          for (const side of [-1, 1]) leaf(px, py, base + side * (0.5 + r() * 0.5), 17 + r() * 8, 6, [34 + r() * 16, 82 + r() * 20, 26]);
        }
      }
      for (let j = 0; j < 5; j++) {
        const a = r() * Math.PI * 2, d = 14 + r() * 32, x = H + Math.cos(a) * d, y = H + Math.sin(a) * d;
        const g = c.createRadialGradient(x - 2, y - 2, 1, x, y, 7);
        g.addColorStop(0, '#ffc060'); g.addColorStop(0.6, '#f08a1c'); g.addColorStop(1, '#c4620e');
        c.fillStyle = g; c.beginPath(); c.arc(x, y, 7, 0, Math.PI * 2); c.fill();
      }
    }
    c.restore();
  }
  c.fillStyle = '#2c5426'; c.fillRect(CELL * COLS - 14, CELL * ROWS - 14, 14, 14);   // verde oscuro sólido (interior de la copa)
  c.fillStyle = '#5a4430'; c.fillRect(0, CELL * ROWS - 14, 14, 14);                  // marrón sólido (ramas)
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Forma de una copa: masas elipsoidales (centro y semiejes), celdas del atlas que usan sus hojas, número y tamaño de tarjetas, color del núcleo y ramas. */
export interface CrownShape {
  blobs: [number, number, number, number, number, number][];
  cells: number[];
  cards: number;
  size?: number;
  core?: [number, number, number];
  /** altura (relativa al centro de la copa) de la que salen las ramas */
  branchY?: number;
  branches?: number;
  seed?: number;
}
const ROUND: CrownShape = { blobs: [[0, 0, 0, 1.9, 1.9 * 0.88, 1.9]], cells: [0, 1, 2, 3], cards: 90, branchY: -1.5, branches: 5 };

/**
 * Copa de árbol (origen en el centro de la copa): tarjetas de follaje con textura de hojas repartidas en capas sobre una o varias masas
 * (más densas y oscuras hacia dentro), un núcleo verde oscuro por masa para que no se vea a través, y ramas desde el tronco.
 * Las normales se suavizan hacia fuera de cada masa: la copa se ilumina como un volumen de hojas y no como láminas planas.
 */
export function createFoliageGeometry(low = false, shape: CrownShape = ROUND): THREE.BufferGeometry {
  const r = mulberry(shape.seed ?? 1234);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const W = CELL * COLS, HH = CELL * ROWS;
  const DARK_UV: [number, number] = [1 - 6 / W, 6 / HH], BROWN_UV: [number, number] = [6 / W, 6 / HH];
  const push = (p: [number, number, number], n: [number, number, number], u: number, v: number, c: [number, number, number]) => {
    pos.push(...p); nor.push(...n); uv.push(u, v); col.push(...c);
  };
  const v3 = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), nn = new THREE.Vector3(), out = new THREE.Vector3();
  const vol = shape.blobs.map((b) => b[3] * b[4] * b[5]), volT = vol.reduce((a, b) => a + b, 0);
  const core = shape.core ?? [0.55, 0.6, 0.5];

  for (const [bx, by, bz, rx, ry, rz] of shape.blobs) {                             // núcleo oscuro de cada masa
    const g = new THREE.IcosahedronGeometry(0.66, low ? 0 : 1);
    const cp = g.attributes.position, cn = g.attributes.normal;
    const base0 = pos.length / 3;
    for (let i = 0; i < cp.count; i++) push([bx + cp.getX(i) * rx, by + cp.getY(i) * ry, bz + cp.getZ(i) * rz], [cn.getX(i), cn.getY(i), cn.getZ(i)], DARK_UV[0], DARK_UV[1], core);
    for (let i = 0; i < cp.count; i += 3) idx.push(base0 + i, base0 + i + 1, base0 + i + 2);
  }

  // tarjetas de hojas
  const N = low ? Math.max(14, Math.round(shape.cards / 5)) : shape.cards;
  for (let i = 0; i < N; i++) {
    let pick = r() * volT, bi = 0;
    while (bi < vol.length - 1 && pick > vol[bi]) { pick -= vol[bi]; bi++; }
    const [bx, by, bz, rx, ry, rz] = shape.blobs[bi];
    const Rm = Math.max(rx, ry, rz);
    const z = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - z * z);
    out.set(s * Math.cos(a), z, s * Math.sin(a)).normalize();
    const f = 0.42 + 0.58 * Math.pow(r(), 0.55);
    v3.set(bx + out.x * rx * f, by + out.y * ry * f, bz + out.z * rz * f);
    nn.copy(out).multiplyScalar(0.75).add(t1.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.7)).normalize();
    t1.set(r() - 0.5, r() - 0.5, r() - 0.5).cross(nn).normalize();
    t2.copy(nn).cross(t1).normalize();
    const size = (shape.size ?? 1) * (1.05 + r() * 0.7) * (0.8 + 0.4 * f) * Math.min(1.25, Rm / 1.9 + 0.25) * (low ? 1.9 : 1);
    const cell = shape.cells[Math.floor(r() * shape.cells.length)];
    const u0 = (cell % COLS) / COLS, vv0 = 1 - (Math.floor(cell / COLS) + 1) / ROWS;
    const shade = 0.62 + 0.5 * f * (0.85 + r() * 0.3);
    const c: [number, number, number] = [shade * (0.92 + r() * 0.16), shade * (0.95 + r() * 0.1), shade * (0.85 + r() * 0.15)];
    const sn: [number, number, number] = [(nn.x * 0.35 + out.x * 0.65), (nn.y * 0.35 + out.y * 0.65), (nn.z * 0.35 + out.z * 0.65)];
    const base = pos.length / 3;
    for (const [sx, sy, uu, vv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]] as [number, number, number, number][]) {
      push([v3.x + (t1.x * sx + t2.x * sy) * size * 0.5, v3.y + (t1.y * sx + t2.y * sy) * size * 0.5, v3.z + (t1.z * sx + t2.z * sy) * size * 0.5], sn,
        u0 + (uu * 0.98 + 0.01) / COLS, vv0 + (vv * 0.98 + 0.01) / ROWS, c);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // ramas desde lo alto del tronco hacia cada masa
  const nb = low ? 0 : (shape.branches ?? 5);
  for (let b = 0; b < nb; b++) {
    const bl = shape.blobs[b % shape.blobs.length];
    const ang = (b / nb) * Math.PI * 2 + 0.4, len = 0.6 + r() * 0.5;
    const top = new THREE.Vector3(bl[0] + Math.cos(ang) * bl[3] * len * 0.6, bl[1] - 0.2 + r() * 0.6, bl[2] + Math.sin(ang) * bl[5] * len * 0.6);
    const bot = new THREE.Vector3(0, shape.branchY ?? -1.5, 0);
    const dir = top.clone().sub(bot), length = dir.length();
    const cyl = new THREE.CylinderGeometry(0.045, 0.085, length, 5, 1, true);
    cyl.translate(0, length / 2, 0);
    cyl.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    cyl.translate(bot.x, bot.y, bot.z);
    const p = cyl.attributes.position, n = cyl.attributes.normal, ix = cyl.index!;
    const base = pos.length / 3;
    for (let i = 0; i < p.count; i++) push([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], BROWN_UV[0], BROWN_UV[1], [1, 1, 1]);
    for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** Especies de árbol de calle y parque de Alicante: forma de la copa, tronco (alto, radios, curvatura, rugosidad, color) y altura del centro de la copa. */
export type TreeSpecies = 'comun' | 'pino' | 'ficus' | 'naranjo' | 'olivo' | 'jacaranda' | 'platano';
export const TREE_SPECIES: TreeSpecies[] = ['comun', 'pino', 'ficus', 'naranjo', 'olivo', 'jacaranda', 'platano'];
export interface SpeciesDef { crown: CrownShape; trunk: { h: number; r0: number; r1: number; bend: number; rough: number; color: number }; crownY: number; tint: [number, number, number] }
export const SPECIES: Record<TreeSpecies, SpeciesDef> = {
  comun: { crown: ROUND, trunk: { h: 3.2, r0: 0.12, r1: 0.2, bend: 0.1, rough: 0.06, color: 0x6b4f35 }, crownY: 3.6, tint: [0.97, 1, 0.9] },
  pino: {                                                                         // pino carrasco: tronco alto, torcido y rojizo; copa en parasol de masas aplanadas
    crown: { blobs: [[0, 0, 0, 3.0, 0.85, 2.8], [2.1, 0.3, 0.9, 1.8, 0.65, 1.6], [-1.9, 0.2, -1.1, 1.8, 0.65, 1.5], [0.3, 0.55, -2.1, 1.4, 0.55, 1.3], [-0.6, 0.75, 1.5, 1.3, 0.5, 1.2]], cells: [4], cards: 160, size: 1.05, core: [0.4, 0.48, 0.4], branchY: -1.3, branches: 6, seed: 91 },
    trunk: { h: 7.4, r0: 0.13, r1: 0.24, bend: 0.9, rough: 0.1, color: 0x7a5038 }, crownY: 7.9, tint: [0.95, 1.05, 0.95],
  },
  ficus: {                                                                        // ficus: copa ancha, densa y muy oscura
    crown: { blobs: [[0, 0, 0, 2.6, 1.5, 2.6], [1.7, -0.3, 0.9, 1.7, 1.2, 1.6], [-1.6, -0.2, -0.9, 1.7, 1.2, 1.5], [0.1, 0.5, -1.6, 1.4, 1.0, 1.3]], cells: [0, 1, 2, 3], cards: 150, core: [0.4, 0.46, 0.38], branchY: -1.6, branches: 6, seed: 33 },
    trunk: { h: 3.4, r0: 0.22, r1: 0.38, bend: 0.15, rough: 0.12, color: 0x8a8274 }, crownY: 4.6, tint: [0.66, 0.8, 0.6],
  },
  naranjo: {                                                                      // naranjo: bola baja y apretada con naranjas
    crown: { blobs: [[0, 0, 0, 1.35, 1.25, 1.35]], cells: [7, 7, 3], cards: 70, size: 0.8, core: [0.38, 0.48, 0.34], branchY: -1.1, branches: 4, seed: 57 },
    trunk: { h: 1.6, r0: 0.08, r1: 0.12, bend: 0.05, rough: 0.05, color: 0x6a5a48 }, crownY: 2.4, tint: [0.95, 1, 0.92],
  },
  olivo: {                                                                        // olivo: tronco corto, grueso y retorcido; copa irregular gris plateada
    crown: { blobs: [[0.6, 0, 0.3, 1.5, 0.95, 1.4], [-0.8, 0.2, -0.4, 1.3, 0.9, 1.2], [0.1, 0.6, -0.9, 1.1, 0.75, 1.0]], cells: [5], cards: 100, size: 0.85, core: [0.5, 0.55, 0.48], branchY: -1.0, branches: 5, seed: 12 },
    trunk: { h: 1.9, r0: 0.2, r1: 0.34, bend: 0.35, rough: 0.22, color: 0x7d7568 }, crownY: 2.9, tint: [1, 1, 1],
  },
  jacaranda: {                                                                    // jacaranda: copa abierta y aparasolada, en flor lila
    crown: { blobs: [[0, 0, 0, 2.2, 1.0, 2.1], [1.3, 0.4, -0.6, 1.2, 0.7, 1.2], [-1.2, 0.3, 0.7, 1.2, 0.7, 1.1]], cells: [6, 6, 0], cards: 85, core: [0.45, 0.42, 0.55], branchY: -1.3, branches: 6, seed: 71 },
    trunk: { h: 3.8, r0: 0.11, r1: 0.19, bend: 0.3, rough: 0.07, color: 0x5e5048 }, crownY: 4.6, tint: [1, 1, 1],
  },
  platano: {                                                                      // plátano de sombra: tronco claro y alto, copa oval y verde claro
    crown: { blobs: [[0, 0, 0, 2.3, 2.6, 2.3], [0.5, 1.4, 0.3, 1.5, 1.4, 1.5]], cells: [0, 1, 2, 3], cards: 130, core: [0.58, 0.64, 0.5], branchY: -2.3, branches: 6, seed: 44 },
    trunk: { h: 4.8, r0: 0.15, r1: 0.25, bend: 0.1, rough: 0.05, color: 0xa79d84 }, crownY: 6.2, tint: [1.08, 1.08, 0.86],
  },
};

/** Tronco de una especie con la base en el origen: cono con ensanche, cicatrices, rugosidad y una curva suave (pinos y olivos más torcidos). */
export function createTrunkGeometry(sp: SpeciesDef, low = false): THREE.BufferGeometry {
  const { h, r0, r1, bend, rough } = sp.trunk;
  const g = low ? new THREE.CylinderGeometry(r0, r1, h, 4, 1) : organicTrunk(new THREE.CylinderGeometry(r0, r1, h, 10, 7), h, 0.5, 2, rough);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const t = p.getY(i) / h + 0.5; p.setX(i, p.getX(i) + bend * t * t * h * 0.25); p.setZ(i, p.getZ(i) + bend * Math.sin(t * 2.4) * h * 0.06); }
  p.needsUpdate = true;
  g.translate(0, h / 2, 0);
  g.computeVertexNormals();
  return g;
}

export function createFoliageMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: createFoliageTexture(), vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 });
  applyFoliageWind(m, { ref: 1.9, amp: 0.10, flutter: 0.03, back: 0.5, outerOnly: true }, 'foliage');   // balanceo con viento y luz que atraviesa las hojas
  return m;
}

/**
 * Da forma orgánica a un tronco cilíndrico (altura `h`, centrado en el origen): ensanche en la base, anillos de cicatrices suaves y rugosidad irregular por ángulo y altura.
 * Solo mueve vértices en radial (las normales radiales originales siguen valiendo y la costura de la textura no se rompe).
 */
export function organicTrunk(g: THREE.BufferGeometry, h: number, flare: number, rings: number, rough: number): THREE.BufferGeometry {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const t = y / h + 0.5, a = Math.atan2(z, x);
    const k = 1 + flare * Math.exp(-t * 9) + 0.045 * Math.sin(t * rings * Math.PI * 2) + rough * (Math.sin(a * 3 + t * 7) * 0.6 + Math.sin(a * 5 - t * 13) * 0.4);
    p.setXYZ(i, x * k, y, z * k);
  }
  p.needsUpdate = true;
  return g;
}
