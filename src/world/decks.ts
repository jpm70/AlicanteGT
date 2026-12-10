/**
 * Puentes, rampas y túneles: tramos con su altura relativa al terreno (`o`, metros; >0 tablero, <0 solera de túnel),
 * indexados en celdas de 30 m. Lógica pura (la altura del terreno llega como dato) para poder probarla sin escena.
 */

export interface DeckSeg { tile: string; ax: number; az: number; ao: number; bx: number; bz: number; bo: number; hw: number }
/** Tablero tal como viene en la tesela: ancho y polilínea [x, z, altura sobre el terreno]. */
export interface DeckLine { w: number; p: [number, number, number][] }

export const DECK_CELL = 30;
/** Profundidad (m) a partir de la cual el túnel va cubierto (como `OPEN_LIMIT` de tools/world_decks.py). */
export const OPEN_LIMIT = 5.6;

export class DeckIndex {
  readonly cells = new Map<string, DeckSeg[]>();

  at(x: number, z: number): DeckSeg[] | undefined {
    return this.cells.get(`${Math.floor(x / DECK_CELL)},${Math.floor(z / DECK_CELL)}`);
  }

  register(key: string, decks: DeckLine[]) {
    const C = DECK_CELL;
    for (const d of decks) {
      if (d.w <= 5 && d.p.some((q) => q[2] < -0.5)) continue;   // rampas de garaje/parking: el coche no baja por ellas
      if (d.w <= 3.5) continue;                                 // pasarelas y pasos peatonales: el coche no sube por sus rampas (chocaba con sus pilares)
      for (let i = 0; i < d.p.length - 1; i++) {
        const [ax, az, ao] = d.p[i], [bx, bz, bo] = d.p[i + 1];
        const seg: DeckSeg = { tile: key, ax, az, ao, bx, bz, bo, hw: d.w / 2 + 0.3 };
        const x0 = Math.floor((Math.min(ax, bx) - seg.hw) / C), x1 = Math.floor((Math.max(ax, bx) + seg.hw) / C);
        const z0 = Math.floor((Math.min(az, bz) - seg.hw) / C), z1 = Math.floor((Math.max(az, bz) + seg.hw) / C);
        for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
          const k = `${cx},${cz}`;
          const arr = this.cells.get(k);
          if (arr) arr.push(seg); else this.cells.set(k, [seg]);
        }
      }
    }
  }

  /**
   * ¿Cae (x,z) sobre el hueco de una trinchera abierta? Los túneles van abiertos (sin techo, con el suelo recortado) mientras la solera está a menos
   * de `OPEN_LIMIT` bajo el terreno; más hondo van cubiertos y el suelo sigue encima. Para los peatones: por ahí no se puede andar (se les veía flotando sobre el hueco).
   */
  openCut(x: number, z: number): boolean {
    const arr = this.at(x, z);
    if (!arr) return false;
    for (const sg of arr) {
      if (sg.ao >= 0 && sg.bo >= 0) continue;
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const t = ((x - sg.ax) * dx + (z - sg.az) * dz) / l2;
      if (t < 0 || t > 1) continue;
      if (Math.hypot(x - (sg.ax + dx * t), z - (sg.az + dz * t)) > sg.hw) continue;
      const o = sg.ao + (sg.bo - sg.ao) * t;
      if (o < -0.4 && o > -OPEN_LIMIT) return true;
    }
    return false;
  }

  unregister(key: string) {
    for (const [k, arr] of this.cells) {
      const rest = arr.filter((sg) => sg.tile !== key);
      if (rest.length) this.cells.set(k, rest); else this.cells.delete(k);
    }
  }

  /**
   * Altura de la superficie transitable en (x,z) sobre un terreno a cota `base`: el terreno, o el tablero de un puente / la solera de un túnel
   * si el coche va sobre él (continuidad con `ref`, la altura del fotograma anterior). `snap` = al aparecer/teletransportar.
   */
  groundY(x: number, z: number, base: number, ref: number, snap = false): number {
    const arr = this.at(x, z);
    if (!arr) return base;
    // Dos clases de candidatos: tramos cuya proyección cae DENTRO del tramo (el coche va sobre él) y «remates» (el punto queda más allá de un extremo, a menos de medio ancho).
    // Los remates solo cuentan si no hay ningún tramo interior alcanzable: antes el extremo del tramo anterior (o del tablero contiguo) quedaba siempre más cerca de la altura
    // del fotograma anterior que el tramo de verdad, así que ganaba y el coche se quedaba enganchado a la cota del vértice hasta alejarse medio ancho: en las rampas empinadas
    // iba ~2 m por debajo del tablero, subía a escalones y el pretil lo frenaba en seco (segunda rampa de Jovellanos, 787,−713).
    let bestI = base, bdI = Infinity, bestC = base, bdC = Infinity;
    for (const sg of arr) {
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const tr = ((x - sg.ax) * dx + (z - sg.az) * dz) / l2;
      const t = Math.max(0, Math.min(1, tr));
      if (Math.hypot(x - (sg.ax + dx * t), z - (sg.az + dz * t)) > sg.hw) continue;
      const o = sg.ao + (sg.bo - sg.ao) * t;
      if (snap && o < -1.0) continue;        // al aparecer/reiniciar nunca dentro de un túnel: se queda en la calle de arriba
      const cand = base + o;
      // al teletransportar se prefiere la vía del corredor (túnel o puente); conduciendo, solo la que está a una altura alcanzable
      const dd = snap ? Math.abs(o) : Math.abs(cand - ref);
      if (!snap && dd >= 1.0) continue;
      if (tr >= 0 && tr <= 1) { if (dd < bdI) { bestI = cand; bdI = dd; } }
      else if (dd < bdC) { bestC = cand; bdC = dd; }
    }
    return bdI < Infinity ? bestI : bdC < Infinity ? bestC : base;
  }

  /** Altura del tablero (m sobre el terreno) para un vehículo de tráfico que va por (x,z) en la dirección (fx,fz): solo si circula POR el tablero (paralelo y dentro de su ancho), no por la calle que pasa por debajo. */
  trafficOff(x: number, z: number, fx: number, fz: number): number {
    const arr = this.at(x, z);
    if (!arr) return 0;
    let cap = 0;                                                  // remate (más allá del extremo de un tramo): solo si ningún tramo lo cubre por dentro (ver groundY)
    for (const sg of arr) {
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const tr = ((x - sg.ax) * dx + (z - sg.az) * dz) / l2;
      const t = Math.max(0, Math.min(1, tr));
      const o = sg.ao + (sg.bo - sg.ao) * t;
      if (o < 0.15) continue;
      if (Math.hypot(x - (sg.ax + dx * t), z - (sg.az + dz * t)) > sg.hw - 1.0) continue;
      if (Math.abs((dx * fx + dz * fz) / Math.sqrt(l2)) < 0.8) continue;
      if (tr >= 0 && tr <= 1) return o + 0.04;
      if (!cap) cap = o + 0.04;
    }
    return cap;
  }

  /**
   * Pretiles y muros de puentes y trincheras: si el coche (a cota `carY`, terreno a `base`) va sobre un tablero elevado y se sale de su ancho útil,
   * devuelve cuánto hay que empujarlo hacia dentro (`push`, m) y la normal hacia fuera del tablero (nx, nz). `null` si no hay que retenerlo.
   */
  clampPush(x: number, z: number, base: number, carY: number): { push: number; nx: number; nz: number } | null {
    const arr = this.at(x, z);
    if (!arr) return null;
    let best: { d: number; vx: number; vz: number; hw: number; o: number } | null = null;
    for (const sg of arr) {
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((x - sg.ax) * dx + (z - sg.az) * dz) / l2));
      const o = sg.ao + (sg.bo - sg.ao) * t;
      if (Math.abs(base + o - carY) > 1.2) continue;                                 // no va sobre este tablero
      const vx = x - (sg.ax + dx * t), vz = z - (sg.az + dz * t), d = Math.hypot(vx, vz);
      if (d <= sg.hw - 0.3 - 1.05) return null;                                      // dentro del ancho útil de algún tramo (en las curvas cuenta el más cercano, no el primero)
      if (!best || d < best.d) best = { d, vx, vz, hw: sg.hw, o };
    }
    if (!best || Math.abs(best.o) < 0.6) return null;                                // el tramo más cercano está a ras de suelo (inicio/fin de rampa): sin pretil
    const maxL = best.hw - 0.3 - 1.05;
    return { push: best.d - maxL, nx: best.vx / best.d, nz: best.vz / best.d };
  }
}

/** Fracción del eje de una vía (muestreado cada metro) que va sobre un tablero, alineada con él: ≥ 60 % → la vía es el propio puente o rampa. */
export function wayOnDeck(pts: number[][], off: (x: number, z: number, fx: number, fz: number) => number): boolean {
  let tot = 0, cov = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.1) continue;
    const fx = (bx - ax) / L, fz = (bz - az) / L;
    for (let s = 0.5; s < L; s += 1) { tot++; if (off(ax + fx * s, az + fz * s, fx, fz) > 0) cov++; }
  }
  return tot > 0 && cov / tot >= 0.6;
}
