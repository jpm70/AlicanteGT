import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { windowRiders } from './riders';
import { heightAt, toLatLng, toLocal } from './geo';
import type { CarState } from '../types/game';

/** Datos del TRAM de Alicante (public/world/tram.json, tools/pbf_tram.py): cadenas de vía, con el tramo en túnel marcado, y paradas. */
export interface TramData { chains: { p: [number, number][]; t: number[] }[]; stops: [number, number, string][] }

interface Chain { p: [number, number][]; t: number[]; cum: number[]; len: number; stops: number[]; runs: [number, number][]; cross: [number, number][]; ped: [number, number][] }
const BR_H = 5.4, BR_RAMP = 42, PLAT = 0.5;      // PLAT: la plataforma del tranvía en superficie va ~0,5 m por encima de la calzada, con bordillo de hormigón (Av. de Oviedo)
const KERB_HW = 1.6;      // altura del viaducto (m) y longitud de las rampas de acceso
interface Tram { chain: Chain; s: number; dir: 1 | -1; v: number; hold: number; lastStop: number; /** pausa entre toques de campana (s) */ bellCd: number }

/** Sonido de los tranvías para el audio: distancia y velocidad del más cercano en superficie, y distancias de las campanas que han sonado desde la última consulta. */
export interface TramSound { d: number; v: number; bells: number[] }

const CAR_LEN = 12.4, GAP = 0.5, CARS = 3, MAX_TRAMS = 5;
const VMAX = 13;                                   // ~47 km/h en superficie
const SPAWN_MIN = 90, SPAWN_MAX = 300, DESPAWN = 480;

function colorize(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  const c = new THREE.Color(hex), n = ng.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return ng;
}

/** Rótulo del costado: el nombre «TRAM» en naranja y la línea de la red debajo (texto en los colores de la marca, sin copiar el logotipo). */
function createLogoTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 192;
  const c = cv.getContext('2d')!;
  c.clearRect(0, 0, 512, 192);
  c.fillStyle = '#f0721c'; c.font = 'italic 800 112px "Arial Black", Arial, sans-serif'; c.textBaseline = 'alphabetic';
  c.fillText('TRAM', 20, 110);
  c.fillStyle = '#6b6f75'; c.font = '600 32px Arial, sans-serif';
  c.fillText('Alicante · Alacant', 24, 168);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

const ORANGE = 0xf07a1a, WHITE = 0xf3f4f2, GLASS = 0x4a5763, GREY = 0x5a5e63;

/** Caja común de un coche del TRAM (mira a +Z), según la foto del usuario: caja blanca, grandes cristaleras oscuras con montantes blancos,
 *  puertas acristaladas, las «A» naranjas de la librea en los costados, techo gris claro con equipos y pantógrafo. */
function carBody(P: THREE.BufferGeometry[], box: (w: number, h: number, l: number, x: number, y: number, z: number, hex: number) => void, z0: number, z1: number, panto: boolean, az?: number[]) {
  const L = z1 - z0, zc = (z0 + z1) / 2;
  box(2.65, 2.6, L, 0, 1.65, zc, WHITE);                              // caja blanca
  box(2.5, 0.3, L, 0, 0.42, zc, GREY);                                // faldón gris
  box(2.69, 1.45, L - 0.4, 0, 1.85, zc, GLASS);                       // cristaleras
  for (let z = z0 + 0.4; z <= z1 - 0.3; z += 1.9) box(2.7, 1.45, 0.16, 0, 1.85, z, WHITE);   // montantes
  for (const zd of [zc - L * 0.22, zc + L * 0.22]) {                  // puertas dobles acristaladas
    box(2.71, 2.25, 1.5, 0, 1.55, zd, WHITE);
    box(2.72, 2.05, 1.3, 0, 1.55, zd, GLASS);
    box(2.73, 2.05, 0.05, 0, 1.55, zd, 0xb9bcbf);
  }
  for (const za of az ?? [zc - L * 0.36, zc + L * 0.36]) {   // «A» naranjas de la librea
    const h = 1.0;
    P.push(colorize(new THREE.BoxGeometry(2.74, 2.2 * h, 0.3).rotateX(0.36).translate(0, 1.55, za - 0.38), ORANGE));
    P.push(colorize(new THREE.BoxGeometry(2.74, 2.2 * h, 0.3).rotateX(-0.36).translate(0, 1.55, za + 0.38), ORANGE));
    box(2.74, 0.22, 0.6, 0, 1.25, za, ORANGE);
  }
  // viajeros tras las cristaleras: tramos entre montantes, sin las puertas ni las «A» de la librea
  const cut: [number, number][] = [[zc - L * 0.22 - 0.8, zc - L * 0.22 + 0.8], [zc + L * 0.22 - 0.8, zc + L * 0.22 + 0.8], ...(az ?? [zc - L * 0.36, zc + L * 0.36]).map((za) => [za - 1.0, za + 1.0] as [number, number])];
  const spans: [number, number][] = [];
  for (let z = z0 + 0.4; z + 1.9 <= z1 - 0.3 + 1e-6; z += 1.9) {
    let pieces: [number, number][] = [[z + 0.08, z + 1.9 - 0.08]];
    for (const [c0, c1] of cut) pieces = pieces.flatMap(([a0, a1]) => (c1 <= a0 || c0 >= a1 ? [[a0, a1]] : [[a0, c0], [c1, a1]].filter(([u, v]) => v - u > 0.7)) as [number, number][]);
    spans.push(...pieces);
  }
  const gl = new THREE.Color(GLASS);
  const riders = windowRiders({ x: 1.345, y0: 1.125, y1: 2.575, floor: 0.35, spans: [spans, spans], glass: [gl.r, gl.g, gl.b], seated: 0.75, standing: 0.4, seed: 7 + Math.round(z0 * 10) });
  if (riders) P.push(riders);
  box(2.4, 0.22, L - 0.4, 0, 3.05, zc, 0xd6d8da);                     // techo
  box(1.6, 0.35, L * 0.4, 0, 3.3, zc - L * 0.15, 0xc4c7ca);           // equipos de techo
  if (panto) {
    box(1.7, 0.06, 0.25, 0, 4.0, zc + L * 0.2, 0x3c4045);               // pantógrafo: frotador y brazos
    P.push(colorize(new THREE.BoxGeometry(0.08, 1.0, 0.08).rotateX(0.6).translate(0.35, 3.65, zc + L * 0.2 - 0.25), 0x3c4045));
    P.push(colorize(new THREE.BoxGeometry(0.08, 1.0, 0.08).rotateX(0.6).translate(-0.35, 3.65, zc + L * 0.2 - 0.25), 0x3c4045));
  }
}

/** Coche de cabeza (cabina hacia +Z): morro naranja entero con parabrisas grande, letrero de destino, ventanilla lateral de la cabina,
 *  pilotos y parachoques; por detrás, fuelle gris hacia el coche siguiente. */
function buildCabGeometry(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, l: number, x: number, y: number, z: number, hex: number) => P.push(colorize(new THREE.BoxGeometry(w, h, l).translate(x, y, z), hex));
  const zf = CAR_LEN / 2, zcab = zf - 2.3;
  carBody(P, box, -zf, zcab, true, [-5.4, -1.0]);                    // «A» fuera del hueco del rótulo, entre la puerta delantera y la cabina
  box(2.65, 2.75, 2.3, 0, 1.72, zcab + 1.15, ORANGE);                 // módulo de cabina naranja
  box(2.45, 2.4, 0.5, 0, 1.62, zf + 0.2, ORANGE);                     // morro
  box(2.15, 0.35, 0.8, 0, 3.12, zf - 0.3, ORANGE);                    // remate redondeado del techo
  box(2.15, 1.35, 0.12, 0, 2.0, zf + 0.47, 0x7b909a);                 // parabrisas (claro, como en la foto)
  box(1.5, 0.22, 0.1, 0, 2.82, zf + 0.42, 0x111111);                  // letrero de destino
  box(1.2, 0.08, 0.1, 0, 2.82, zf + 0.48, 0xff9a2a);
  for (const x of [1, -1]) {
    box(0.05, 1.4, 1.0, x * 1.33, 1.95, zf - 0.6, GLASS);             // ventanilla lateral de la cabina
    box(0.22, 0.22, 0.05, x * 0.95, 0.95, zf + 0.46, 0xc42a20);       // pilotos
    box(0.16, 0.16, 0.05, x * 0.68, 0.95, zf + 0.46, 0xfff4d0);       // faros
  }
  box(2.35, 0.45, 0.25, 0, 0.6, zf + 0.42, ORANGE);                   // parachoques
  box(2.3, 2.3, 0.55, 0, 1.55, -zf - 0.25, 0x3a3d42);                 // fuelle hacia el coche siguiente
  return mergeGeometries(P, false)!;
}

/** Coche intermedio: solo caja, sin cabinas (antes cada coche llevaba testeros y el tren parecía tres tranvías en fila). */
function buildMidGeometry(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, l: number, x: number, y: number, z: number, hex: number) => P.push(colorize(new THREE.BoxGeometry(w, h, l).translate(x, y, z), hex));
  carBody(P, box, -CAR_LEN / 2, CAR_LEN / 2, false);
  return mergeGeometries(P, false)!;
}

/** TRAM de Alicante: vías (balasto y raíles), andenes en las paradas y tranvías de tres coches que circulan, paran y entran en los túneles. */
export class Trams {
  private chains: Chain[] = [];
  private stops: [number, number, string][] = [];
  private trams: Tram[] = [];
  private mesh: THREE.InstancedMesh;          // coches de cabeza (dos por tranvía; el de cola, girado)
  private mid: THREE.InstancedMesh;           // coches intermedios
  private decal: THREE.InstancedMesh;
  private track: THREE.Mesh | null = null;
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();
  private tmpE = new THREE.Euler(0, 0, 0, 'YXZ');
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private timer = 0;
  private bells: number[] = [];
  private snd: TramSound = { d: Infinity, v: 0, bells: [] };
  /** Avisa cuando un tranvía se detiene en una parada (x, z): sube la gente del andén. */
  onStop: ((x: number, z: number) => void) | null = null;
  enabled = true;

  constructor(private scene: THREE.Scene) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25 });
    this.mesh = new THREE.InstancedMesh(buildCabGeometry(), mat, MAX_TRAMS * 2);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    scene.add(this.mesh);
    this.mid = new THREE.InstancedMesh(buildMidGeometry(), mat, MAX_TRAMS * Math.max(1, CARS - 2));
    this.mid.frustumCulled = false;
    this.mid.count = 0;
    this.mid.castShadow = true;
    scene.add(this.mid);
    // rótulo «TRAM» en los dos costados de cada coche (dos planos fusionados que comparten la matriz del coche)
    const side = (sx: number) => new THREE.PlaneGeometry(1.4, 0.52).rotateY(sx * Math.PI / 2).translate(sx * 1.38, 0.86, 2.85);   // franja blanca baja, junto a la cabina
    this.decal = new THREE.InstancedMesh(mergeGeometries([side(1), side(-1)], false)!, new THREE.MeshBasicMaterial({ map: createLogoTexture(), transparent: true, alphaTest: 0.4, toneMapped: false }), MAX_TRAMS * 2);   // solo en los coches de cabeza
    this.decal.frustumCulled = false;
    this.decal.count = 0;
    scene.add(this.decal);
  }

  setData(d: TramData) {
    this.chains = d.chains.map((c) => {
      const cum = [0];
      for (let i = 1; i < c.p.length; i++) cum.push(cum[i - 1] + Math.hypot(c.p[i][0] - c.p[i - 1][0], c.p[i][1] - c.p[i - 1][1]));
      const runs: [number, number][] = [];                                       // tramos en puente (flag 2) como [s0, s1]
      for (let i = 0; i < c.t.length; i++) {
        if (c.t[i] !== 2) continue;
        const last = runs[runs.length - 1];
        if (last && Math.abs(last[1] - cum[i]) < 0.5) last[1] = cum[i + 1]; else runs.push([cum[i], cum[i + 1]]);
      }
      const cross: [number, number][] = [], ped: [number, number][] = [];       // cruces a nivel con calzada (flag 3) y pasos de peatones (flag 4): vía a ras de suelo, sin bordillo ni valla
      for (let i = 0; i < c.t.length; i++) {
        if (c.t[i] !== 3 && c.t[i] !== 4) continue;
        const last = cross[cross.length - 1];
        if (last && Math.abs(last[1] - cum[i]) < 0.5) last[1] = cum[i + 1]; else cross.push([cum[i], cum[i + 1]]);
        if (c.t[i] === 4) ped.push([cum[i], cum[i + 1]]);
      }
      return { p: c.p, t: c.t, cum, len: cum[cum.length - 1], stops: [], runs, cross, ped };
    });
    this.stops = d.stops;
    for (const [sx, sz] of d.stops) {                                     // cada parada, en la cadena que pasa a menos de 12 m
      let best: { c: Chain; s: number; d: number } | null = null;
      for (const c of this.chains) {
        for (let i = 0; i < c.p.length - 1; i++) {
          const [ax, az] = c.p[i], [bx, bz] = c.p[i + 1];
          const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
          const t = l2 > 0 ? Math.max(0, Math.min(1, ((sx - ax) * ex + (sz - az) * ez) / l2)) : 0;
          const dd = Math.hypot(sx - (ax + ex * t), sz - (az + ez * t));
          if (dd < 12 && (!best || dd < best.d) && !c.t[i] && this.elev(c, c.cum[i]) < 0.3) best = { c, s: c.cum[i] + t * Math.sqrt(l2), d: dd };
        }
      }
      if (best) best.c.stops.push(best.s);
    }
    this.buildTrack();
  }

  /** Raíles y balasto de toda la red en superficie, y andenes (con marquesina) en las paradas, como una sola malla. */
  private buildTrack() {
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const strip = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number, w: number, y0: number, y1: number, hex: number, off = 0) => {
      const c = new THREE.Color(hex), base = pos.length / 3;
      for (const [x, z, y] of [[ax, az, y0], [bx, bz, y1]] as [number, number, number][]) {
        pos.push(x + nx * (off - w / 2), y, z + nz * (off - w / 2), x + nx * (off + w / 2), y, z + nz * (off + w / 2));
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    };
    const STEP = 3;
    for (const c of this.chains) {
      let prev: { x: number; z: number; nx: number; nz: number; y: number } | null = null, prevTun = true, nextPier = 0;
      for (let s = 0; s <= c.len + 1e-6; s += STEP) {
        const { x, z, tx, tz, tun } = this.sample(c, Math.min(s, c.len));
        const ev = this.elev(c, Math.min(s, c.len));
        const nx = -tz, nz = tx, y = heightAt(x, z) + 0.09 + ev;
        if (prev && !tun && !prevTun && ev > PLAT + 0.3) {                                                      // losa del viaducto: calzada, laterales, subtablero y pretiles
          const hw = 2.5, CONC = 0xa8a59d, CONC_D = 0x7f7c75;
          const q = (a: number[], b: number[], c2: number[], d2: number[], hex: number) => {
            const cc = new THREE.Color(hex), base = pos.length / 3;
            for (const v of [a, b, c2, d2]) { pos.push(v[0], v[1], v[2]); col.push(cc.r, cc.g, cc.b); }
            idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
          };
          strip(prev.x, prev.z, x, z, nx, nz, hw * 2, prev.y - 0.04, y - 0.04, CONC);
          for (const sd of [-1, 1]) {
            const ax = prev.x + prev.nx * hw * sd, az = prev.z + prev.nz * hw * sd, bx = x + nx * hw * sd, bz = z + nz * hw * sd;
            q([ax, prev.y - 1.0, az], [bx, y - 1.0, bz], [bx, y - 0.04, bz], [ax, prev.y - 0.04, az], CONC_D);                    // costado
            q([ax, prev.y - 0.04, az], [bx, y - 0.04, bz], [bx, y + 0.8, bz], [ax, prev.y + 0.8, az], CONC);                      // pretil exterior
          }
          q([prev.x - prev.nx * hw, prev.y - 1.0, prev.z - prev.nz * hw], [prev.x + prev.nx * hw, prev.y - 1.0, prev.z + prev.nz * hw], [x + nx * hw, y - 1.0, z + nz * hw], [x - nx * hw, y - 1.0, z - nz * hw], CONC_D);   // subtablero
          if (s >= nextPier && ev > 1.8) {                                                                // pilares cada ~15 m
            nextPier = s + 15;
            const g = heightAt(x, z), w = 0.55;
            for (const [ox, oz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
              const x0 = x + nx * w * ox + tx * w * oz, z0 = z + nz * w * ox + tz * w * oz, x1 = x + nx * w * -oz + tx * w * ox, z1 = z + nz * w * -oz + tz * w * ox;
              q([x0, g - 0.3, z0], [x1, g - 0.3, z1], [x1, y - 1.0, z1], [x0, y - 1.0, z0], CONC_D);
            }
          }
        }
        if (prev && !tun && !prevTun) {
          if (ev <= PLAT + 0.3 && ev >= PLAT - 0.01) {                                                     // plataforma en superficie: bordillo de hormigón a cada lado y banda superior
            for (const sd of [-1, 1]) {
              const ax = prev.x + prev.nx * KERB_HW * sd, az = prev.z + prev.nz * KERB_HW * sd, bx = x + nx * KERB_HW * sd, bz = z + nz * KERB_HW * sd;
              const ga = heightAt(ax, az) - 0.05, gb = heightAt(bx, bz) - 0.05, base = pos.length / 3, cc = new THREE.Color(0xa7a49c);
              for (const v of [[ax, ga, az], [bx, gb, bz], [bx, y, bz], [ax, prev.y, az]]) { pos.push(v[0], v[1], v[2]); col.push(cc.r, cc.g, cc.b); }
              idx.push(base, base + 1, base + 2, base, base + 2, base + 3);                                  // una sola cara: el material ya es de doble cara (con las dos caras en los mismos vértices las normales se anulaban → NaN → pantalla de cielo)
              strip(prev.x, prev.z, x, z, nx, nz, 0.3, prev.y + 0.015, y + 0.015, 0xb9b6ad, KERB_HW * sd);
              if (!this.stops.some(([sx2, sz2]) => Math.hypot(sx2 - x, sz2 - z) < 24)) {                  // valla metálica: dos barandas y un montante cada ~3 m (menos junto a las paradas)
                const gc = new THREE.Color(0x9aa0a6);
                const vq = (h0: number, h1: number, ax2: number, az2: number, bx2: number, bz2: number, ya: number, yb: number) => {
                  const b0 = pos.length / 3;
                  for (const v of [[ax2, ya + h0, az2], [bx2, yb + h0, bz2], [bx2, yb + h1, bz2], [ax2, ya + h1, az2]]) { pos.push(v[0], v[1], v[2]); col.push(gc.r, gc.g, gc.b); }
                  idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
                };
                vq(0.95, 1.01, ax, az, bx, bz, prev.y, y); vq(0.5, 0.55, ax, az, bx, bz, prev.y, y);
                if (Math.floor(s / STEP) % 1 === 0) vq(0.0, 1.0, bx - tx * 0.04, bz - tz * 0.04, bx + tx * 0.04, bz + tz * 0.04, y, y);
              }
            }
          }
          strip(prev.x, prev.z, x, z, nx, nz, 2.9, prev.y, y, 0x58544f);
          for (const k of [0.3, 1.0, 1.7, 2.4]) {                                                          // traviesas de hormigón
            const ux = prev.x + (x - prev.x) * (k / 3), uz = prev.z + (z - prev.z) * (k / 3), uy = prev.y + (y - prev.y) * (k / 3);
            strip(ux, uz, ux + (x - prev.x) * 0.1, uz + (z - prev.z) * 0.1, nx, nz, 2.6, uy + 0.012, uy + 0.012, 0x8f8c86);
          }
          strip(prev.x, prev.z, x, z, nx, nz, 0.13, prev.y + 0.02, y + 0.02, 0xb4b8bd, -0.72);
          strip(prev.x, prev.z, x, z, nx, nz, 0.13, prev.y + 0.02, y + 0.02, 0xb4b8bd, 0.72);
        }
        prev = { x, z, nx, nz, y }; prevTun = tun;
      }
    }
    for (const c of this.chains) for (const [a, b] of c.ped) {             // paso de peatones sobre la vía: losa de hormigón a ras con los raíles y franjas de cebra (paralelas a la vía, como en la calzada)
      const m = this.sample(c, (a + b) / 2);
      if (m.tun) continue;
      const nx = -m.tz, nz = m.tx, half = Math.max(1.6, (b - a) / 2 - 0.2);
      const ax = m.x - m.tx * half, az = m.z - m.tz * half, bx = m.x + m.tx * half, bz = m.z + m.tz * half;
      const ya = heightAt(ax, az) + 0.09, yb = heightAt(bx, bz) + 0.09;
      strip(ax, az, bx, bz, nx, nz, 5.0, ya + 0.03, yb + 0.03, 0x8e8b84);                               // losa
      for (let j = -2; j <= 2; j++) strip(m.x - m.tx * 1.6, m.z - m.tz * 1.6, m.x + m.tx * 1.6, m.z + m.tz * 1.6, nx, nz, 0.5, ya + 0.045, yb + 0.045, 0xeeeee6, j * 0.95);
      for (const o of [-0.72, 0.72]) strip(ax, az, bx, bz, nx, nz, 0.13, ya + 0.06, yb + 0.06, 0xb4b8bd, o);   // los raíles quedan a la vista sobre la losa
    }
    for (const [sx, sz] of this.stops) {                                    // andén: losa con borde amarillo y una marquesina
      const c0 = this.nearestChain(sx, sz);
      if (!c0) continue;
      const { x, z, tx, tz, tun } = this.sample(c0.c, c0.s);
      if (tun) continue;
      const nx = -tz, nz = tx, y = heightAt(x, z) + PLAT + 0.15;
      for (const side of [-1, 1]) {
        const cx = x + nx * side * 3.1, cz = z + nz * side * 3.1;
        strip(cx - tx * 14, cz - tz * 14, cx + tx * 14, cz + tz * 14, nx, nz, 2.4, y, y, 0xa9a69d);
        strip(cx - tx * 14 - nx * side * 1.15, cz - tz * 14 - nz * side * 1.15, cx + tx * 14 - nx * side * 1.15, cz + tz * 14 - nz * side * 1.15, nx, nz, 0.25, y + 0.01, y + 0.01, 0xe0b72a);
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    { const n = g.attributes.normal.array as Float32Array; for (let i = 0; i < n.length; i += 3) if (n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2] < 1e-8) { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0; } }   // triángulo degenerado (tramo de longitud 0): sin normal daría NaN al iluminar
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.track = new THREE.Mesh(g, m);
    this.track.frustumCulled = false;
    this.track.receiveShadow = true;
    this.scene.add(this.track);
  }

  private nearestChain(x: number, z: number): { c: Chain; s: number } | null {
    let best: { c: Chain; s: number; d: number } | null = null;
    for (const c of this.chains) {
      for (let i = 0; i < c.p.length - 1; i++) {
        const [ax, az] = c.p[i], [bx, bz] = c.p[i + 1];
        const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)) : 0;
        const d = Math.hypot(x - (ax + ex * t), z - (az + ez * t));
        if (d < 14 && (!best || d < best.d)) best = { c, s: c.cum[i] + t * Math.sqrt(l2), d };
      }
    }
    return best;
  }

  /** Elevación del carril sobre el terreno (m): 0 en superficie; en un viaducto sube con rampas suaves a ambos lados. */
  private elev(c: Chain, s: number): number {
    let h = PLAT;
    for (const [a, b] of c.cross) {                                              // en un cruce la plataforma baja a 0 con una rampa de 4 m a cada lado
      const d = s < a ? a - s : s > b ? s - b : 0;
      h = Math.min(h, PLAT * Math.min(1, d / 4));
    }
    for (const [a, b] of c.runs) {
      const d = s < a ? a - s : s > b ? s - b : 0;
      if (d < BR_RAMP) { const t = 1 - d / BR_RAMP; h = Math.max(h, BR_H * t * t * (3 - 2 * t)); }
    }
    return h;
  }

  /** Posición, rumbo y bandera de túnel de la cadena a distancia s. */
  private sample(c: Chain, s: number): { x: number; z: number; tx: number; tz: number; tun: boolean } {
    let i = 0;
    while (i < c.cum.length - 2 && c.cum[i + 1] < s) i++;
    const [ax, az] = c.p[i], [bx, bz] = c.p[i + 1];
    const sl = c.cum[i + 1] - c.cum[i] || 1, t = Math.max(0, Math.min(1, (s - c.cum[i]) / sl));
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, tx: (bx - ax) / sl, tz: (bz - az) / sl, tun: c.t[i] === 1 };
  }

  private spawn(px: number, pz: number) {
    for (let tries = 0; tries < 40; tries++) {
      const c = this.chains[Math.floor(Math.random() * this.chains.length)];
      if (!c || c.len < 120) continue;
      const s = 30 + Math.random() * (c.len - 60);
      const q = this.sample(c, s);
      if (q.tun) continue;
      const d = Math.hypot(q.x - px, q.z - pz);
      if (d < SPAWN_MIN || d > SPAWN_MAX) continue;
      if (this.trams.some((o) => Math.hypot(this.sample(o.chain, o.s).x - q.x, this.sample(o.chain, o.s).z - q.z) < 80)) continue;
      this.trams.push({ chain: c, s, dir: Math.random() < 0.5 ? 1 : -1, v: VMAX * 0.7, hold: 0, lastStop: -1, bellCd: 0 });
      return;
    }
  }

  update(dt: number, px: number, pz: number) {
    if (!this.enabled || !this.chains.length) { this.mesh.count = 0; this.mid.count = 0; this.decal.count = 0; if (this.track) this.track.visible = !!this.chains.length; return; }
    if (this.track) this.track.visible = true;
    this.timer += dt;
    if (this.timer > 3 && this.trams.length < MAX_TRAMS) { this.timer = 0; this.spawn(px, pz); }
    const keep: Tram[] = [];
    for (const t of this.trams) {
      const head = this.sample(t.chain, t.s);
      if (Math.hypot(head.x - px, head.z - pz) > DESPAWN) continue;
      // frena y para en la próxima parada de su sentido; en los extremos de la cadena da la vuelta tras una espera
      let target = VMAX;
      let nextStop = -1, dStop = 1e9;
      for (let k = 0; k < t.chain.stops.length; k++) {
        const ds = (t.chain.stops[k] - t.s) * t.dir;
        if (ds > 1 && ds < dStop && k !== t.lastStop) { dStop = ds; nextStop = k; }
      }
      if (nextStop >= 0 && dStop < 60) target = Math.max(0, Math.min(VMAX, (dStop - 3) * 0.55));
      if (nextStop >= 0 && dStop < 4 && t.v < 0.8) { t.hold = 12; t.lastStop = nextStop; const q = this.sample(t.chain, t.chain.stops[nextStop]); this.onStop?.(q.x, q.z); }
      const toEnd = t.dir > 0 ? t.chain.len - t.s : t.s;
      if (toEnd < 40) target = Math.min(target, Math.max(0, toEnd - 4) * 0.5);
      // el coche del jugador sobre la vía, por delante: frena para no arrollarlo (y se queda parado mientras siga ahí) y toca la campana
      const dHead = Math.hypot(head.x - px, head.z - pz);
      t.bellCd -= dt;
      {
        const fx = head.tx * t.dir, fz = head.tz * t.dir;
        const rx = px - head.x, rz = pz - head.z, ahead = rx * fx + rz * fz, side = Math.abs(rx * -fz + rz * fx);
        if (ahead > 0 && ahead < 100 && side < 2.9 && this.elev(t.chain, t.s) < 1.5) {
          target = Math.min(target, Math.sqrt(2 * 1.1 * Math.max(0, ahead - 10)));   // frenada cómoda (1,1 m/s²) hasta quedar a 10 m
          if (ahead < 70 && t.bellCd <= 0) { this.bells.push(dHead); t.bellCd = 3.5; }   // aviso: coche en la vía
        }
      }
      if (t.hold > 0) {
        t.hold -= dt; target = 0;
        if (t.hold <= 0 && t.bellCd <= 0 && !head.tun) { this.bells.push(dHead); t.bellCd = 6; }   // sale de la parada: «tin-tin»
      }
      if (toEnd < 4.5 && t.v < 0.8) { t.dir = (t.dir * -1) as 1 | -1; t.hold = 10; t.lastStop = -1; }
      t.v += Math.max(-1.3 * dt, Math.min(0.9 * dt, target - t.v));
      t.s = Math.max(0, Math.min(t.chain.len, t.s + t.dir * t.v * dt));
      keep.push(t);
    }
    this.trams = keep;
    {
      let d = Infinity, v = 0;
      for (const t of this.trams) {
        const q = this.sample(t.chain, t.s);
        if (q.tun) continue;
        const dd = Math.hypot(q.x - px, q.z - pz);
        if (dd < d) { d = dd; v = t.v; }
      }
      this.snd.d = d; this.snd.v = v;
    }
    let n = 0, nc = 0, nm = 0;
    for (const t of this.trams) {
      for (let k = 0; k < CARS; k++) {
        const cab = k === 0 || k === CARS - 1, back = k === CARS - 1 && CARS > 1;
        const s = t.s - t.dir * (k * (CAR_LEN + GAP) + CAR_LEN / 2);
        const out = s < 0 || s > t.chain.len;
        const q = this.sample(t.chain, Math.max(0, Math.min(t.chain.len, s)));
        if (out || q.tun) {                                                                                 // bajo tierra: no se ve
          if (cab) { this.mesh.setMatrixAt(nc++, this.zero); this.decal.setMatrixAt(n++, this.zero); } else this.mid.setMatrixAt(nm++, this.zero);
          continue;
        }
        const fx = q.tx * t.dir, fz = q.tz * t.dir;
        const sc_ = Math.max(0, Math.min(t.chain.len, s));
        const yf = heightAt(q.x + fx * 4, q.z + fz * 4) + this.elev(t.chain, Math.max(0, Math.min(t.chain.len, sc_ + t.dir * 4))), yb = heightAt(q.x - fx * 4, q.z - fz * 4) + this.elev(t.chain, Math.max(0, Math.min(t.chain.len, sc_ - t.dir * 4)));
        const pos = this.tmpV.set(q.x, heightAt(q.x, q.z) + this.elev(t.chain, sc_) + 0.12, q.z);
        this.tmpE.set(-Math.atan2(yf - yb, 8), Math.atan2(fx, fz), 0);
        this.tmpQ.setFromEuler(this.tmpE);
        this.tmpM.compose(pos, this.tmpQ, new THREE.Vector3(1, 1, 1));
        if (back) {                                                                                         // coche de cola: la cabina mira hacia atrás
          this.tmpE.set(Math.atan2(yf - yb, 8), Math.atan2(fx, fz) + Math.PI, 0);
          this.tmpQ.setFromEuler(this.tmpE);
          this.tmpM.compose(pos, this.tmpQ, new THREE.Vector3(1, 1, 1));
        }
        if (cab) { this.mesh.setMatrixAt(nc++, this.tmpM); this.decal.setMatrixAt(n++, this.tmpM); } else this.mid.setMatrixAt(nm++, this.tmpM);
      }
    }
    this.mesh.count = nc; this.mid.count = nm; this.decal.count = n;
    this.mesh.instanceMatrix.needsUpdate = true; this.mid.instanceMatrix.needsUpdate = true; this.decal.instanceMatrix.needsUpdate = true;
  }

  /** Huecos para la gente que espera en cada andén (los mismos andenes que dibuja buildTrack): [x, z, rumbo, altura sobre el terreno], repartidos por los dos andenes y mirando a la vía. */
  waitSpots(): { x: number; z: number; spots: number[][] }[] {
    const out: { x: number; z: number; spots: number[][] }[] = [];
    for (const [sx, sz] of this.stops) {
      const c0 = this.nearestChain(sx, sz);
      if (!c0) continue;
      const { x, z, tx, tz, tun } = this.sample(c0.c, c0.s);
      if (tun) continue;
      const nx = -tz, nz = tx, y = heightAt(x, z) + PLAT + 0.15;
      const spots: number[][] = [];
      let h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453);
      const rnd = () => { h = (h * 9301 + 49297) % 233280; return h / 233280; };
      for (let k = 0; k < 6; k++) {
        const side = k % 2 ? 1 : -1, along = (rnd() - 0.5) * 22, off = 3.1 + 0.2 + rnd() * 0.8;   // lejos del borde amarillo
        const px = x + tx * along + nx * side * off, pz = z + tz * along + nz * side * off;
        spots.push([px, pz, Math.atan2(-nx * side, -nz * side) + (rnd() - 0.5) * 0.8, y - heightAt(px, pz) - 0.02]);
      }
      out.push({ x, z, spots });
    }
    return out;
  }

  /** Sonido para el audio: tranvía más cercano y campanas pendientes (se vacían al consultarlas). */
  sound(): TramSound {
    this.snd.bells = this.bells; this.bells = [];
    if (!this.enabled) { this.snd.d = Infinity; this.snd.bells = []; }
    return this.snd;
  }

  /** Choque del coche del jugador con los coches del tranvía: lo empuja fuera y le quita velocidad si va contra él. Devuelve el impacto [0..1]. */
  collide(state: CarState, carY = -1e9): number {
    if (!this.enabled || !this.trams.length) return 0;
    const l = toLocal(state.lat, state.lng);
    const h = (state.headingDeg * Math.PI) / 180;
    const pfx = Math.sin(h), pfz = -Math.cos(h);
    let cx = l.x, cz = l.z, impact = 0;
    for (const t of this.trams) {
      for (let k = 0; k < CARS; k++) {
        const s = t.s - t.dir * (k * (CAR_LEN + GAP) + CAR_LEN / 2);
        if (s < 0 || s > t.chain.len) continue;
        const q = this.sample(t.chain, s);
        if (q.tun || Math.abs(q.x - cx) > CAR_LEN || Math.abs(q.z - cz) > CAR_LEN || this.elev(t.chain, s) > 1.5 || Math.abs(carY - (heightAt(q.x, q.z) + this.elev(t.chain, s))) > 2.5) continue;   // en el viaducto va por encima del coche
        const fx = q.tx * t.dir, fz = q.tz * t.dir;
        for (const po of [-1.7, 0, 1.7]) for (const to of [-4.6, -1.5, 1.5, 4.6]) {
          const ax = cx + pfx * po, az = cz + pfz * po, bx = q.x + fx * to, bz = q.z + fz * to;
          const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz), min = 1.4 + 1.05;
          if (d < min && d > 1e-4) {
            cx += (dx / d) * (min - d) * 0.7; cz += (dz / d) * (min - d) * 0.7;
            const toward = state.speedMps * (pfx * (-dx / d) + pfz * (-dz / d));            // solo es golpe si el coche va contra el tranvía
            if (toward > 0.3) impact = Math.max(impact, Math.min(1, (Math.abs(state.speedMps) + t.v) / 14));
          }
        }
      }
    }
    if (cx !== l.x || cz !== l.z) {
      const ll = toLatLng(cx, cz);
      state.lat = ll.lat; state.lng = ll.lng;
      if (impact > 0.05) state.speedMps *= 1 - Math.min(0.8, impact * 0.9);
    }
    return impact;
  }

  dispose() {
    this.scene.remove(this.mesh, this.mid, this.decal);
    this.mesh.geometry.dispose(); this.mid.geometry.dispose(); (this.mesh.material as THREE.Material).dispose();
    this.decal.geometry.dispose(); (this.decal.material as THREE.Material).dispose();
    if (this.track) { this.scene.remove(this.track); this.track.geometry.dispose(); (this.track.material as THREE.Material).dispose(); }
  }
}
