import { TILE, toLatLng, toLocal } from './geo';
import type { CarState } from '../types/game';

export interface BuildingCollider {
  id: number;
  h: number;
  p: [number, number][];
}
interface Prepared {
  pts: [number, number][];
  h: number;
  /** Corta el paso a quien va andando (`blocksWalk`). */
  wall: boolean;
  minX: number; maxX: number; minZ: number; maxZ: number;
}

/** Lo pequeño que hay plantado en las aceras y se rodea al andar: troncos (id 0, 4 m de alto; no los de los ficus grandes) y mobiliario (id −7: bancos, papeleras, marquesinas…). */
export function isPost({ id, h, p }: BuildingCollider): boolean { return id === -7 || (id === 0 && h === 4 && Math.abs(p[0][0] - p[p.length >> 1][0]) + Math.abs(p[0][1] - p[p.length >> 1][1]) < 1.6); }
/** ¿Corta el paso a quien va andando? Edificios, muros, pretiles, monumentos… No, lo que se rodea (isPost), los coches aparcados (id 0, 1,5 m) ni el mar (id −1). */
const blocksWalk = (b: BuildingCollider) => (b.h ?? 30) > 0.4 && b.id !== -1 && !(b.id === 0 && b.h === 1.5) && !isPost(b);

/** Frena la velocidad según la fuerza del choque. Sin esto, empujar contra una pared dejaba una velocidad «fantasma» (~5 m/s) con el coche parado: cuentakilómetros y motor falsos y la marcha atrás tenía que frenarla primero. */
export function speedAfterImpact(v: number, impact: number): number {
  if (impact <= 0) return v;
  const out = v * (1 - Math.min(0.9, impact * 0.9));
  return impact >= 0.3 && Math.abs(out) < 1.5 ? 0 : out;
}

const CELL = 40;
const CAR_R = 1.0;
const CIRCLE_OFFSETS = [-1.7, 0, 1.7]; // metros a lo largo del coche (trasero, centro, morro)
/** Holgura bajo los bajos del coche: un obstáculo cuya cima queda por debajo de (altura del coche − OVER) no lo toca (va por un tablero por encima). */
const OVER = 0.25;
/** Por debajo de esta altura relativa al terreno el coche va por un túnel o una trinchera: lo de la calle de arriba no le afecta. */
const UNDER = -1.6;
/** Con más desnivel que esto (en |altura relativa|) el coche va por un tablero o un túnel: no se aplica la máscara de calzada del suelo (ahí retienen los pretiles, `deckClamp`). */
const OFF_GROUND = 1.2;

/** ¿Choca con un obstáculo de altura `h` un coche que va `rel` metros por encima (o por debajo, si es negativo) del terreno? */
export function hitsAtHeight(h: number, rel: number): boolean {
  if (rel < UNDER) return false;
  return rel <= h - OVER;
}

export interface DriveMask { x0: number; z0: number; cell: number; nx: number; nz: number; bits: string }

/** Esquinas del coche (m): delante/detrás x izquierda/derecha. */
const CORNERS: [number, number][] = [[1.0, 2.3], [-1.0, 2.3], [1.0, -2.3], [-1.0, -2.3]];

interface TileData {
  grid: Map<string, Prepared[]>;
  walk: Uint8Array | null;
  drive: Uint8Array | null;
  dm: DriveMask | null;
  count: number;
}

export class CollisionWorld {
  private tiles = new Map<string, TileData>();
  /** La última tesela por la que ha preguntado `sidewalk`: casi siempre es la misma. */
  private atI = NaN; private atJ = NaN; private at: TileData | undefined;
  /** Lo que corta el paso a pie en cada casilla, de todas las teselas: se junta la primera vez que se pregunta. */
  private solid = new Map<number, Prepared[]>();
  private bounds: [number, number, number, number] | null = null;
  private lastX = 0;
  private lastZ = 0;
  private hasLast = false;
  public count = 0;

  /** Región total del mundo (m): fuera de ella no se puede conducir. */
  setBounds(x0: number, z0: number, x1: number, z1: number) { this.bounds = [x0, z0, x1, z1]; }

  addTile(key: string, buildings: BuildingCollider[], drive: DriveMask | null, walk: string | null = null) {
    this.removeTile(key); this.at = undefined; this.solid.clear();
    const td: TileData = { grid: new Map(), walk: null, drive: null, dm: drive, count: 0 };
    if (walk) {
      const bw = atob(walk);
      td.walk = new Uint8Array(bw.length);
      for (let i = 0; i < bw.length; i++) td.walk[i] = bw.charCodeAt(i);
    }
    if (drive) {
      const bin = atob(drive.bits);
      td.drive = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) td.drive[i] = bin.charCodeAt(i);
    }
    for (const b of buildings) {
      const pts = b.p;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [x, z] of pts) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      const prep: Prepared = { pts, h: b.h ?? 30, wall: blocksWalk(b), minX, maxX, minZ, maxZ };
      for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
        for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
          const k = cx + ',' + cz;
          const arr = td.grid.get(k);
          if (arr) arr.push(prep); else td.grid.set(k, [prep]);
        }
      td.count++;
    }
    this.tiles.set(key, td);
    this.count += td.count;
  }

  removeTile(key: string) {
    const t = this.tiles.get(key);
    if (!t) return;
    this.count -= t.count; this.at = undefined; this.solid.clear();
    this.tiles.delete(key);
  }

  /** ¿Se puede conducir en (x, z)? Fuera del mundo = no; teselas aún sin cargar = sí (hueco breve). */
  private canDrive(x: number, z: number): boolean {
    const bd = this.bounds;
    if (bd && (x < bd[0] || z < bd[1] || x >= bd[2] || z >= bd[3])) return false;
    const t = this.tiles.get(Math.floor(x / TILE) + '_' + Math.floor(z / TILE));
    if (!t || !t.dm || !t.drive) return true;
    const d = t.dm;
    const ix = Math.floor((x - d.x0) / d.cell), iz = Math.floor((z - d.z0) / d.cell);
    if (ix < 0 || iz < 0 || ix >= d.nx || iz >= d.nz) return true;
    const k = iz * d.nx + ix;
    return ((t.drive[k >> 3] >> (7 - (k & 7))) & 1) === 1;
  }

  /** ¿Es calzada o acera (transitable a pie) en (x, z)? */
  walkable(x: number, z: number): boolean { return this.canDrive(x, z); }

  /** ¿Es acera, plaza o paseo (no calzada)? Sin máscara de aceras en la tesela, cae en `walkable`. */
  sidewalk(x: number, z: number): boolean {
    const i = Math.floor(x / TILE), j = Math.floor(z / TILE); if (i !== this.atI || j !== this.atJ || !this.at) { this.atI = i; this.atJ = j; this.at = this.tiles.get(i + '_' + j); }
    const t = this.at;
    if (!t || !t.dm || !t.walk) return this.canDrive(x, z);
    const d = t.dm;
    const ix = Math.floor((x - d.x0) / d.cell), iz = Math.floor((z - d.z0) / d.cell);
    if (ix < 0 || iz < 0 || ix >= d.nx || iz >= d.nz) return false;
    const k = iz * d.nx + ix;
    return ((t.walk[k >> 3] >> (7 - (k & 7))) & 1) === 1;
  }

  /** Qué trozos de la línea que va de (ax, az) a (bx, bz) caen dentro de un edificio o de otra cosa que corta el paso a pie: a cuántos metros se entra y se sale, de dos en dos. */
  walls(ax: number, az: number, bx: number, bz: number): number[] {
    const out: number[] = [], len = Math.hypot(bx - ax, bz - az) || 1e-6, ux = (bx - ax) / len, uz = (bz - az) / len, x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), z0 = Math.min(az, bz), z1 = Math.max(az, bz);
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = (i + 32768) * 65536 + j + 32768; let here = this.solid.get(k);
      if (!here) { here = []; for (const t of this.tiles.values()) for (const b of t.grid.get(i + ',' + j) ?? []) if (b.wall) here.push(b); this.solid.set(k, here); }
      for (const { pts, minX, maxX, minZ, maxZ } of here) {
        if (maxX < x0 || minX > x1 || maxZ < z0 || minZ > z1) continue;
        const at: number[] = [];
        for (let a = 0, c = pts.length - 1; a < pts.length; c = a++) {
          const [px, pz] = pts[c], [qx, qz] = pts[a], p = (px - ax) * uz - (pz - az) * ux, q = (qx - ax) * uz - (qz - az) * ux; if (p > 0 === q > 0) continue;
          const t = p / (p - q); at.push((px + (qx - px) * t - ax) * ux + (pz + (qz - pz) * t - az) * uz);
        }
        at.sort((a, b) => a - b);
        for (let a = 0; a + 1 < at.length; a += 2) if (at[a + 1] > 0 && at[a] < len) out.push(at[a], at[a + 1]);
      }
    }
    return out;
  }

  private carFits(x: number, z: number, hd: number): boolean {
    const sn = Math.sin(hd), cs = Math.cos(hd);
    const fx = sn, fz = -cs;        // adelante
    const rx = cs, rz = sn;         // derecha
    for (const [side, along] of CORNERS) {
      if (!this.canDrive(x + fx * along + rx * side, z + fz * along + rz * side)) return false;
    }
    return true;
  }

  /** Mantiene el coche sobre calzada/acera: si la nueva posición sale, desliza por un eje o vuelve atrás. */
  private keepOnRoad(state: CarState, x: number, z: number): { x: number; z: number; blocked: boolean; slid?: boolean } {
    const hd = (state.headingDeg * Math.PI) / 180;
    if (!this.hasLast || Math.hypot(x - this.lastX, z - this.lastZ) > 15) {
      this.hasLast = true; this.lastX = x; this.lastZ = z;   // teletransporte / primer frame
      return { x, z, blocked: false };
    }
    if (this.carFits(x, z, hd)) { this.lastX = x; this.lastZ = z; return { x, z, blocked: false }; }
    if (!this.carFits(this.lastX, this.lastZ, hd)) { this.lastX = x; this.lastZ = z; return { x, z, blocked: false }; }  // ya estaba fuera: no atrapar
    if (this.carFits(x, this.lastZ, hd)) { this.lastX = x; return { x, z: this.lastZ, blocked: true, slid: true }; }
    if (this.carFits(this.lastX, z, hd)) { this.lastZ = z; return { x: this.lastX, z, blocked: true, slid: true }; }
    return { x: this.lastX, z: this.lastZ, blocked: true, slid: false };
  }

  reset() { this.hasLast = false; }

  /** Empuja un círculo fuera de los edificios a la altura del coche (`rel`, m sobre el terreno). Devuelve la normal del mayor impacto (o null). */
  private pushOut(pos: { x: number; z: number }, r: number, rel = 0): { nx: number; nz: number; depth: number } | null {
    let best: { nx: number; nz: number; depth: number } | null = null;
    const cx = Math.floor(pos.x / CELL), cz = Math.floor(pos.z / CELL);
    const seen = new Set<Prepared>();
    const tx = Math.floor(pos.x / TILE), tz = Math.floor(pos.z / TILE);
    for (let ti = -1; ti <= 1; ti++) for (let tj = -1; tj <= 1; tj++) {
    const td = this.tiles.get(tx + ti + '_' + (tz + tj));
    if (!td) continue;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const arr = td.grid.get(cx + i + ',' + (cz + j));
      if (!arr) continue;
      for (const b of arr) {
        if (seen.has(b)) continue; seen.add(b);
        if (!hitsAtHeight(b.h, rel)) continue;
        if (pos.x < b.minX - r || pos.x > b.maxX + r || pos.z < b.minZ - r || pos.z > b.maxZ + r) continue;
        const pts = b.pts;
        let inside = false;
        let bd = Infinity, bx = 0, bz = 0;
        for (let a = 0, c = pts.length - 1; a < pts.length; c = a++) {
          const [x1, z1] = pts[c], [x2, z2] = pts[a];
          if ((z1 > pos.z) !== (z2 > pos.z) && pos.x < ((x2 - x1) * (pos.z - z1)) / (z2 - z1) + x1) inside = !inside;
          const dx = x2 - x1, dz = z2 - z1, l2 = dx * dx + dz * dz;
          const t = l2 > 0 ? Math.max(0, Math.min(1, ((pos.x - x1) * dx + (pos.z - z1) * dz) / l2)) : 0;
          const px = x1 + t * dx, pz = z1 + t * dz;
          const d = Math.hypot(pos.x - px, pos.z - pz);
          if (d < bd) { bd = d; bx = px; bz = pz; }
        }
        if (!inside && bd >= r) continue;
        let nx: number, nz: number, depth: number;
        if (inside) { nx = bx - pos.x; nz = bz - pos.z; depth = bd + r; }
        else { nx = pos.x - bx; nz = pos.z - bz; depth = r - bd; }
        const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
        if (inside) { /* la normal apunta hacia fuera: del interior al punto más cercano del borde */ }
        if (!best || depth > best.depth) best = { nx, nz, depth };
        pos.x += nx * depth; pos.z += nz * depth;
      }
    }
    }
    return best;
  }

  /** Altura (m sobre el terreno) de la azotea más alta que hay justo en (x, z), o 0: ahí se posa el helicóptero. Los obstáculos pequeños (farolas, jardineras) no cuentan. */
  roofAt(x: number, z: number): number {
    const td = this.tiles.get(Math.floor(x / TILE) + '_' + Math.floor(z / TILE));
    const arr = td?.grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL));
    let top = 0;
    if (!arr) return 0;
    for (const b of arr) {
      if (b.h <= top || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      if (b.maxX - b.minX < 4 && b.maxZ - b.minZ < 4) continue;
      const pts = b.pts;
      let inside = false;
      for (let a = 0, c = pts.length - 1; a < pts.length; c = a++) {
        const [x1, z1] = pts[c], [x2, z2] = pts[a];
        if ((z1 > z) !== (z2 > z) && x < ((x2 - x1) * (z - z1)) / (z2 - z1) + x1) inside = !inside;
      }
      if (inside) top = b.h;
    }
    return top;
  }

  /**
   * Helicóptero: saca el fuselaje (círculo de `r` m) de los edificios más altos que su altura `rel` sobre el terreno y anula la velocidad contra la fachada.
   * Devuelve la fuerza del golpe [0..1] según la velocidad con la que ha chocado.
   */
  resolveHeli(state: CarState, rel: number, r = 2.4): number {
    const H = state.heli;
    if (!H) return 0;
    const l = toLocal(state.lat, state.lng);
    const p = { x: l.x, z: l.z };
    const hit = this.pushOut(p, r, rel);
    if (!hit) return 0;
    const into = Math.max(0, -(H.vx * hit.nx + H.vz * hit.nz));                        // m/s contra la fachada
    H.vx += hit.nx * into; H.vz += hit.nz * into;
    const ll = toLatLng(p.x, p.z);
    state.lat = ll.lat; state.lng = ll.lng;
    return Math.min(1, into / 15);
  }

  /**
   * Resuelve colisiones del coche con edificios y obstáculos; modifica lat/lng y speedMps. Devuelve fuerza del impacto [0..1].
   * `keepRoad` = false para vehículos que no son el del jugador (patrullas): no se les aplica la máscara de calzada ni tocan `lastX`/`lastZ`, que recuerdan el último punto válido del jugador;
   * si lo hicieran, con una patrulla activa el coche atravesaba el borde de la calzada (o saltaba hasta la patrulla).
   * `rel` = altura del coche sobre el terreno (m): sobre un puente no le frenan los coches aparcados, jardineras ni farolas de debajo; en un túnel, nada de la calle de arriba.
   */
  resolve(state: CarState, rel = 0, keepRoad = true): number {
    const l = toLocal(state.lat, state.lng);
    const h = (state.headingDeg * Math.PI) / 180;
    const fx = Math.sin(h), fz = -Math.cos(h); // adelante (x este, z sur)
    let impact = 0;
    let cx = l.x, cz = l.z;
    const vs = state.speedMps >= 0 ? 1 : -1;                  // sentido de la marcha
    for (let it = 0; it < 2; it++) {
      for (const off of CIRCLE_OFFSETS) {
        const p = { x: cx + fx * off, z: cz + fz * off };
        const hit = this.pushOut(p, CAR_R, rel);
        if (hit) {
          cx = p.x - fx * off; cz = p.z - fz * off;
          // solo cuenta como choque (y frena) si el coche va CONTRA el obstáculo; si se aleja, solo se le saca de dentro:
          // así se puede salir marcha atrás (o hacia delante) de un árbol o una pared sin quedarse clavado
          const into = -(hit.nx * fx + hit.nz * fz) * vs;
          impact = Math.max(impact, Math.max(0, Math.min(1, into)));
        }
      }
    }
    const road = !keepRoad || Math.abs(rel) > OFF_GROUND ? { x: cx, z: cz, blocked: false, slid: false } : this.keepOnRoad(state, cx, cz);
    if (keepRoad && Math.abs(rel) > OFF_GROUND) { this.lastX = cx; this.lastZ = cz; this.hasLast = true; }
    if (road.blocked) {
      impact = Math.max(impact, road.slid ? 0.03 : 0.5);   // rozar el bordillo apenas frena; chocar de frente sí
      cx = road.x; cz = road.z;
    }
    if (cx !== l.x || cz !== l.z) {
      const ll = toLatLng(cx, cz);
      state.lat = ll.lat; state.lng = ll.lng;
      state.speedMps = speedAfterImpact(state.speedMps, impact);
    }
    return impact;
  }
}
