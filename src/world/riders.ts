import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Viajeros vistos desde fuera a través de un cristal tintado (autobús y TRAM).
 *  Los cristales son cajas opacas, así que cada viajero es una silueta plana pegada a la cara exterior del cristal:
 *  torso y cabeza con el color de la ropa y de la piel mezclados con el del cristal (lo que deja ver un tintado oscuro).
 *  Los colores son lineales, como los de vértice del resto de la carrocería. */

export interface RiderOpts {
  /** Cara exterior del cristal en x (se usa ±x según el lado). */
  x: number;
  /** Altura del borde inferior y superior del cristal. */
  y0: number; y1: number;
  /** Altura del suelo del vehículo (los de pie apoyan ahí; los sentados, en un asiento 0,45 m más arriba). */
  floor: number;
  /** Tramos de cristal [z0, z1] por lado: [izquierdo (−x), derecho (+x)]. */
  spans: [number, number][][];
  /** Color del cristal (lineal). */
  glass: number[];
  /** Fracción de asientos ocupados y de viajeros de pie. */
  seated: number; standing: number;
  seed: number;
}

const CLOTH = [[0.02, 0.03, 0.08], [0.25, 0.02, 0.02], [0.6, 0.6, 0.58], [0.05, 0.12, 0.04], [0.55, 0.32, 0.05], [0.03, 0.03, 0.03], [0.12, 0.2, 0.45], [0.4, 0.12, 0.25], [0.35, 0.3, 0.22]];
const SKIN = [[0.6, 0.42, 0.32], [0.42, 0.27, 0.18], [0.7, 0.52, 0.42], [0.22, 0.13, 0.08]];
const HAIR = [[0.02, 0.015, 0.01], [0.12, 0.07, 0.03], [0.35, 0.3, 0.25], [0.5, 0.33, 0.12]];

function colored(g: THREE.BufferGeometry, c: number[]): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  const col = new Float32Array(ng.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) { col[i] = c[0]; col[i + 1] = c[1]; col[i + 2] = c[2]; }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return ng;
}

/** Generador determinista (mulberry32): el mismo vehículo sale siempre con la misma gente. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function windowRiders(o: RiderOpts): THREE.BufferGeometry | null {
  const R = rng(o.seed), P: THREE.BufferGeometry[] = [];
  const pick = <T,>(a: T[]) => a[Math.floor(R() * a.length)];
  const k = 0.42;                                                                    // cuánto deja ver el tintado
  const tint = (c: number[]) => [0, 1, 2].map((i) => o.glass[i] * (1 - k) + c[i] * k);
  const T = 0.002;                                                                   // grosor de la silueta
  for (const [side, sx] of [[0, -1], [1, 1]] as [number, number][]) {
    const xs = sx * (o.x + T / 2 + 0.0002);
    for (const [z0, z1] of o.spans[side]) {
      for (let z = z0 + 0.32; z <= z1 - 0.3; z += 0.72) {                              // una plaza cada 0,72 m de ventanilla
        const stand = R() < o.standing, sit = !stand && R() < o.seated;
        if (!stand && !sit) continue;
        const zc = z + (R() - 0.5) * 0.12;
        const base = stand ? o.floor : o.floor + 0.45;
        const tall = stand ? 1.62 + R() * 0.22 : 0.82 + R() * 0.12;                      // de la planta (o del asiento) a lo alto de la cabeza
        const top = base + tall, headR = 0.105, neck = top - headR * 2 - 0.03;
        const by0 = Math.max(o.y0, base), by1 = Math.min(o.y1, neck);
        const cloth = tint(pick(CLOTH)), skin = tint(pick(SKIN)), hair = tint(pick(HAIR));
        if (by1 > by0 + 0.05) {
          P.push(colored(new THREE.BoxGeometry(T, by1 - by0, 0.4).translate(xs, (by0 + by1) / 2, zc), cloth));                          // torso
          if (by1 > o.y0 + 0.12) P.push(colored(new THREE.SphereGeometry(1, 10, 6).scale(T / 2, 0.07, 0.22).translate(xs, by1, zc), cloth));   // hombros redondeados
        }
        const hy = top - headR;
        if (hy - headR > o.y0 && hy + headR < o.y1) {
          P.push(colored(new THREE.SphereGeometry(1, 12, 8).scale(T / 2, headR * 1.12, headR).translate(xs, hy, zc), skin));           // cabeza
          P.push(colored(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.45).scale(T / 2 + 0.0004, headR * 1.15, headR * 1.04).translate(xs, hy + 0.005, zc), hair));   // pelo
        }
        if (stand && R() < 0.5 && top + 0.1 < o.y1) P.push(colored(new THREE.BoxGeometry(T, 0.4, 0.06).translate(xs, top - 0.05, zc + 0.2 * (R() < 0.5 ? -1 : 1)), cloth));   // brazo a la barra
      }
    }
  }
  return P.length ? mergeGeometries(P, false) : null;
}
