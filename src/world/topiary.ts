import * as THREE from 'three';
import { add, cross, inCell, INSIDE, Mesher, mulberry, norm, type V } from './trees';

/**
 * Arbustos recortados: un cuerpo macizo forrado de follaje tupido y, por fuera, puntas de hoja menuda que rompen el canto. Se dibujan con el material de las copas (trees.ts).
 * `clippedHedge`: una pieza de seto de 1 m de largo (eje x), 1 de ancho y 1 de alto, que casa consigo misma por los extremos: cada sitio la estira a su medida. `clippedCone`: un cono romo de 1 m por 1 m.
 */
type Skin = (u: number, v: number) => { p: V; n: V };

/** `skin`: el punto y la normal de la superficie en (u, v), de 0 a 1; `real`: lo que mide en metros a tamaño natural, para que la hoja salga de su medida. */
function clipped(skin: Skin, nu: number, nv: number, real: [number, number, number], span: [number, number], cards: number, seed: number, ends = false): THREE.BufferGeometry {
  const m = new Mesher(), r = mulberry(seed);
  /** Color de la hoja: arriba, amarillea al sol; abajo, verde oscuro y en sombra. `y`, de 0 a 1. */
  const paint = (y: number, k: number, inside: boolean): V => { const t = Math.min(1, Math.max(0, y)), s = k * (0.42 + 0.58 * Math.min(1, t * 1.6)), g = inside ? 3.1 : 1.75; return [s * g * (0.86 + 0.42 * t), s * g * (0.98 + 0.16 * t), s * g * (0.74 - 0.12 * t)]; };
  const light = (n: V, y: number, out: number) => { const q = (0.52 + 0.48 * Math.min(1, y * 2.2)) * (0.86 + 0.4 * out); m.occ.push(0.52 * q, 0.62 * n[0] * q, (0.62 * n[1] + 0.08) * q, 0.62 * n[2] * q); };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {                                          // cada paño lleva un trozo distinto de la casilla del follaje tupido
    const w = Math.min(0.98, (span[0] / nu) / 0.46), h = Math.min(0.98, (span[1] / nv) / 0.46), u0 = r() * (1 - w), v0 = r() * (1 - h), k = 0.94 + 0.12 * r();
    const id = ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([a, b]) => { const { p, n } = skin((i + a) / nu, (j + b) / nv); light(n, p[1], 0); return m.vert(p, n, ...inCell(INSIDE, u0 + a * w, v0 + b * h), paint(p[1], k, true)); });
    m.idx.push(id[0], id[1], id[2], id[0], id[2], id[3]);
  }
  for (let c = 0; c < cards; c++) {
    const { p, n } = skin((c + r()) / cards, (c * 0.618034 + 0.13 * r()) % 1), size = 0.21 * (0.8 + 0.45 * r()), tilt: V = [r() - 0.5, r() - 0.5, r() - 0.5], f = norm(add(n, tilt, 1.35)), k = (0.72 + 0.56 * r()) * 1.05;
    const t = norm(cross(Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], f)), b = cross(f, t), a = r() * Math.PI * 2, x = norm(add([t[0] * Math.cos(a), t[1] * Math.cos(a), t[2] * Math.cos(a)], b, Math.sin(a))), y = cross(f, x), cell = c % 3 ? 2 + (c % 2) : 6;
    const id = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sy]) => {
      const o = add(add([n[0] * 0.022, n[1] * 0.022, n[2] * 0.022], x, sx * size * 0.5), y, sy * size * 0.5), q: V = [p[0] + o[0] / real[0], Math.max(0.01, p[1] + o[1] / real[1]), p[2] + o[2] / real[2]], out = Math.max(-0.5, Math.min(1, (o[0] * n[0] + o[1] * n[1] + o[2] * n[2]) / 0.06));
      light(n, q[1], out); return m.vert(q, norm(add(n, f, 0.35)), ...inCell(cell, (sx + 1) / 2, (sy + 1) / 2), paint(q[1], k * (0.85 + 0.25 * out), false));
    });
    m.idx.push(id[0], id[1], id[2], id[0], id[2], id[3]);
  }
  if (ends) for (const s of [0, 1]) {                                                                  // las dos caras de los extremos
    const n: V = [s ? -1 : 1, 0, 0], mid: V = [0.5 - s, 0.5, 0], c = (p: V) => { light(n, p[1], 0); return m.vert(p, n, ...inCell(INSIDE, 0.5 + 0.9 * p[2], Math.min(0.98, 0.02 + 0.96 * p[1])), paint(p[1], 1, true)); };
    const o = c(mid), ring = Array.from({ length: nv + 1 }, (_, j) => c(skin(s, j / nv).p)); for (let j = 0; j < nv; j++) m.idx.push(...(s ? [o, ring[j + 1], ring[j]] : [o, ring[j], ring[j + 1]]));
  }
  return m.build(true);
}

/** Bultos suaves que se repiten de una pieza a la siguiente. */
const lump = (x: number, a: number) => Math.sin(x * Math.PI * 2 + a * 5) * Math.sin(a * 7.3 + 1) * 0.5 + Math.sin(x * Math.PI * 4 + a * 11) * 0.3;
const PROFILE: [number, number][] = [[-0.47, 0], [-0.5, 0.45], [-0.48, 0.86], [-0.36, 0.985], [0, 1], [0.36, 0.985], [0.48, 0.86], [0.5, 0.45], [0.47, 0]];
export const clippedHedge = (far = false): THREE.BufferGeometry => {
  const pts = far ? PROFILE.filter((_, i) => i % 2 === 0) : PROFILE, n = pts.length - 1;
  return clipped((u, v) => {
    const f = Math.min(n - 1e-6, v * n), i = Math.floor(f), t = f - i, a = pts[i], b = pts[i + 1], z = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, e = far ? 0 : 0.035 * lump(u, v * 3) * Math.min(1, y * 3), o = norm([0, (y - 0.42) * (y > 0.8 ? 2.2 : 0.35) + 0.05, z * 1.7]);
    return { p: [0.5 - u, y + o[1] * e, z + o[2] * e], n: o };
  }, far ? 1 : 2, n, [0.55, 0.68, 0.92], [0.55, 2.2], far ? 8 : 34, 91, true);
};
export const clippedCone = (far = false): THREE.BufferGeometry => clipped((u, v) => {
  const a = -u * Math.PI * 2, h = Math.sin(Math.min(1, v * 1.02) * Math.PI / 2), w = 0.5 * Math.pow(Math.max(0, 1 - Math.pow(h, 1.7)), 0.62) * (0.94 + 0.06 * Math.min(1, h * 5)) + 0.004, e = 1 + (far ? 0 : 0.05 * lump(u, h * 2)), n = norm([Math.cos(a), 0.30 + 1.5 * Math.pow(h, 5), Math.sin(a)]);
  return { p: [Math.cos(a) * w * e, h, Math.sin(a) * w * e], n };
}, far ? 6 : 11, far ? 3 : 7, [1.4, 1.6, 1.4], [4.2, 1.9], far ? 30 : 130, 27);
