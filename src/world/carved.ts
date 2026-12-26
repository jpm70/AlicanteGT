import * as THREE from 'three';
import { raw } from './monuments';

/**
 * Las tallas de un edificio. El fichero trae cada pieza una sola vez (o su mitad derecha, si es simétrica) con su número en la cuarta componente de la posición (tools/monuments/bake.py, `piece`).
 * Aquí se copian donde tocan, del derecho o en espejo, y se juntan en una sola malla: un fichero pequeño llena una fachada, y todo con un material que el juego ya usa.
 */
export interface Put {
  piece: number;
  /** Dónde queda el origen de la pieza, en los ejes del edificio. */
  x: number; y: number; z: number;
  /** En espejo: la mitad izquierda. */
  flip?: boolean;
  /** Giro alrededor de la vertical, y tamaño a lo ancho y en alto. */
  turn?: number; wide?: number; tall?: number;
}
/** Una pieza y su reflejo, a los dos lados de un eje. */
export const both = (p: Put): Put[] => [p, { ...p, flip: true }];

interface Piece { verts: number[]; tris: number[] }

export class Carvings {
  private pieces: Piece[] = []; private p: Float32Array; private n: Int8Array; private uv: Uint16Array;
  /** `mesh`: la del fichero, con la escala y el sitio que deshacen el redondeo de sus posiciones. */
  constructor(mesh: THREE.Mesh) {
    const g = mesh.geometry, at = g.attributes as Record<string, THREE.BufferAttribute>, N = at.position.count, P = raw(at.position), Q = raw(at.normal), T = raw(at.uv), I = g.index!.array, own = new Int32Array(N), s = mesh.scale, o = mesh.position;
    this.p = new Float32Array(N * 3); this.n = new Int8Array(N * 3); this.uv = new Uint16Array(N * 2);
    const one = (k: number) => (this.pieces[k] ??= { verts: [], tris: [] });
    for (let i = 0; i < N; i++) {
      this.p[i * 3] = P(i, 0) * s.x + o.x; this.p[i * 3 + 1] = P(i, 1) * s.y + o.y; this.p[i * 3 + 2] = P(i, 2) * s.z + o.z;
      for (let k = 0; k < 3; k++) this.n[i * 3 + k] = Q(i, k); this.uv[i * 2] = T(i, 0); this.uv[i * 2 + 1] = T(i, 1);
      const q = one(P(i, 3)); own[i] = q.verts.length; q.verts.push(i);
    }
    for (let t = 0; t < I.length; t += 3) one(P(I[t], 3)).tris.push(own[I[t]], own[I[t + 1]], own[I[t + 2]]);
  }
  get count() { return this.pieces.length; }
  /** Triángulos de una pieza. */
  size(k: number) { return (this.pieces[k]?.tris.length ?? 0) / 3; }

  place(puts: Put[]): THREE.BufferGeometry {
    let N = 0, M = 0; for (const u of puts) { const q = this.pieces[u.piece]; N += q.verts.length; M += q.tris.length; }
    const pos = new Float32Array(N * 3), nor = new Int8Array(N * 4), uv = new Uint16Array(N * 2), idx = N > 65535 ? new Uint32Array(M) : new Uint16Array(M); let v = 0, t = 0;
    for (const { piece, x, y, z, flip, turn = 0, wide = 1, tall = 1 } of puts) {
      const { verts, tris } = this.pieces[piece], c = Math.cos(turn), s = Math.sin(turn), e = flip ? -1 : 1, same = wide === 1 && tall === 1, base = v;
      for (const i of verts) {
        const a = this.p[i * 3] * e * wide, d = this.p[i * 3 + 2]; let nx = this.n[i * 3] * e, ny = this.n[i * 3 + 1], nz = this.n[i * 3 + 2];
        if (!same) { nx /= wide; ny /= tall; const L = 127 / Math.hypot(nx, ny, nz); nx *= L; ny *= L; nz *= L; }
        pos[v * 3] = x + c * a + s * d; pos[v * 3 + 1] = y + this.p[i * 3 + 1] * tall; pos[v * 3 + 2] = z - s * a + c * d;
        nor[v * 4] = Math.round(c * nx + s * nz); nor[v * 4 + 1] = Math.round(ny); nor[v * 4 + 2] = Math.round(c * nz - s * nx); uv[v * 2] = this.uv[i * 2]; uv[v * 2 + 1] = this.uv[i * 2 + 1]; v++;
      }
      for (let k = 0; k < tris.length; k += 3) { idx[t++] = base + tris[k]; idx[t++] = base + tris[k + (flip ? 2 : 1)]; idx[t++] = base + tris[k + (flip ? 1 : 2)]; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }
}
