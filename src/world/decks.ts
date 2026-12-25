/**
 * Puentes, rampas y túneles: tramos con su altura relativa al terreno (`o`, metros; >0 tablero, <0 solera de túnel),
 * indexados en celdas de 30 m. Lógica pura (la altura del terreno llega como dato) para poder probarla sin escena.
 */

/** `ay`, `by`: cota real del tablero en cada extremo (terreno bajo su EJE + altura). El tablero es plano a lo ancho: en una ladera, terreno bajo el coche + altura lo hundía por un lado y lo dejaba flotando por el otro. `ta`, `tb`: dirección del eje en cada extremo (ver along). `twin`: puente de doble calzada, sin pretil donde pisa al otro sentido (decklevel.ts). */
export interface DeckSeg { tile: string; ax: number; az: number; ao: number; bx: number; bz: number; bo: number; hw: number; ay: number; by: number; tax: number; taz: number; tbx: number; tbz: number; twin: DeckLine | null }
export interface DeckEdge { k: number; side: 1 | -1; x: number; z: number; mx: number; mz: number }
/** Tablero tal como viene en la tesela: ancho y polilínea [x, z, altura sobre el terreno]. */
export interface DeckLine {
  w: number; p: [number, number, number][];
  /** alturas con las que se dibujó la tesela, si decklevel.ts o deckfix.ts las han cambiado */
  o0?: number[];
  /** bordes que no van en la perpendicular al eje: en el punto `k`, el del lado `side` (sobre la normal (−tz, tx)) queda en (x + mx·h, z + mz·h) a h m del eje */
  edges?: DeckEdge[];
  /** pilar que hay que llevar de (x, z) a (tx, tz), con `size` veces su grosor */
  pillar?: { x: number; z: number; tx: number; tz: number; size: number };
}

export const DECK_CELL = 30;
/** Profundidad (m) a partir de la cual el túnel va cubierto (como `OPEN_LIMIT` de tools/world_decks.py). */
export const OPEN_LIMIT = 5.6;
/** Lo que queda el techo por debajo del terreno (m), también como allí. */
export const ROOF_DOWN = 0.45;
/** Boca de la rampa del túnel: hasta esta profundidad (m) el coche de la calle puede entrar en ella; más abajo la trinchera tiene pretil (`trenchPush`). */
export const MOUTH = 0.3;
/** Pretil de la trinchera: de la cara del muro (medio ancho de la calzada) a 0,5 m más allá; tapa también la franja de suelo recortada (hueco a medio ancho + 0,25). */
export const PARAPET_OUT = 0.5;
/** Medio ancho del coche para los pretiles (como en `clampPush`). */
const CAR_HALF = 1.05;

/** Cota del tablero en la fracción t del tramo; sin cotas propias (pruebas), terreno `base` + altura. */
const topY = (sg: DeckSeg, t: number, base: number) => (Number.isNaN(sg.ay) ? base + sg.ao + (sg.bo - sg.ao) * t : sg.ay + (sg.by - sg.ay) * t);

/**
 * Fracción del tramo en (x,z): <0 antes de su principio, >1 pasado su final. En las curvas el tablero está cortado en bisel, por la perpendicular a la dirección media
 * de los dos tramos; proyectando sobre cada tramo recto, por dentro de la curva se solapaban y por fuera quedaba un hueco, y el coche daba saltos de hasta 0,8 m.
 */
function along(sg: DeckSeg, x: number, z: number): number {
  const da = (x - sg.ax) * sg.tax + (z - sg.az) * sg.taz, db = (sg.bx - x) * sg.tbx + (sg.bz - z) * sg.tbz;
  if (da >= 0 && db >= 0 && da + db > 1e-6) return da / (da + db);
  const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, t = ((x - sg.ax) * dx + (z - sg.az) * dz) / (dx * dx + dz * dz);
  return da < 0 && (db >= 0 || t < 0.5) ? Math.min(t, -1e-6) : Math.max(t, 1 + 1e-6);
}

/** Desvío por el costado de una rampa: metros que se aparta, `out` = 1 del todo fuera … 0 ya incorporado, y si va hacia el pie. */
export interface RampAside { dx: number; dz: number; out: number; down: boolean }

/** ¿Cede el paso el coche (en x,z) que va a incorporarse al pie de la rampa? Mientras el jugador se acerca por el puente, por el lado de dentro; si ya está entrando, sigue. */
export function rampYield(r: RampAside, x: number, z: number, px: number, pz: number, hx: number, hz: number, speed: number): boolean {
  if (!r.down || r.out < 0.6 || Math.abs(speed) < 3) return false;
  const sg = speed < 0 ? -1 : 1, rx = x - px, rz = z - pz, along = (rx * hx + rz * hz) * sg, m = Math.hypot(r.dx, r.dz);
  const inner = (rx * r.dx + rz * r.dz) / (m || 1);                              // cuánto queda el jugador hacia el lado del puente
  return along > -4 && along < 12 + Math.abs(speed) * 3 && inner > 2 && inner < 12;
}

export class DeckIndex {
  readonly cells = new Map<string, DeckSeg[]>();

  /** La última casilla consultada: casi siempre se pregunta varias veces seguidas por la misma. */
  private lastI = NaN; private lastJ = NaN; private last: DeckSeg[] | undefined;
  at(x: number, z: number): DeckSeg[] | undefined {
    const i = Math.floor(x / DECK_CELL), j = Math.floor(z / DECK_CELL); if (i !== this.lastI || j !== this.lastJ) { this.lastI = i; this.lastJ = j; this.last = this.cells.get(`${i},${j}`); }
    return this.last;
  }

  /** `hf`: cota del terreno. */
  register(key: string, decks: DeckLine[], hf?: (x: number, z: number) => number) {
    const C = DECK_CELL; this.lastI = NaN;
    for (const d of decks) {
      if (d.w <= 5 && d.p.some((q) => q[2] < -0.5)) continue;   // rampas de garaje/parking: el coche no baja por ellas
      if (d.w <= 3.5) continue;                                 // pasarelas y pasos peatonales: el coche no sube por sus rampas (chocaba con sus pilares)
      const T = d.p.map((_, i) => { const a = d.p[Math.max(0, i - 1)], b = d.p[Math.min(d.p.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
      for (let i = 0; i < d.p.length - 1; i++) {
        const [ax, az, ao] = d.p[i], [bx, bz, bo] = d.p[i + 1];
        const seg: DeckSeg = { tile: key, ax, az, ao, bx, bz, bo, hw: d.w / 2 + 0.3, ay: hf ? hf(ax, az) + ao : NaN, by: hf ? hf(bx, bz) + bo : NaN, tax: T[i][0], taz: T[i][1], tbx: T[i + 1][0], tbz: T[i + 1][1], twin: d.o0 ? d : null };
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
      const t = along(sg, x, z);
      if (t < 0 || t > 1) continue;
      if (Math.hypot(x - (sg.ax + dx * t), z - (sg.az + dz * t)) > sg.hw) continue;
      const o = sg.ao + (sg.bo - sg.ao) * t;
      if (o < -0.4 && o > -OPEN_LIMIT) return true;
    }
    return false;
  }

  /** ¿Cae (x,z) entre los muros de un túnel o de su trinchera, a más de `gap` m de ellos? Para la cámara del modo foto: con el coche ahí abajo, no puede salirse por la pared. */
  betweenWalls(x: number, z: number, gap = 0): boolean {
    for (const sg of this.at(x, z) ?? []) {
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz, t = along(sg, x, z);
      if (l2 < 1e-6 || !(t >= 0 && t <= 1) || sg.ao + (sg.bo - sg.ao) * t > -0.4) continue;
      if (Math.abs((x - sg.ax) * dz - (z - sg.az) * dx) / Math.sqrt(l2) <= sg.hw - 0.3 - gap) return true;            // hw = medio ancho + 0,3
    }
    return false;
  }

  /** ¿Es un sitio por el que no se puede andar? El hueco de una trinchera o la parte baja de una rampa de puente (la gente va a ras de calle: salía hundida en ella). */
  noWalk(x: number, z: number): boolean {
    if (this.openCut(x, z)) return true;
    for (const sg of this.at(x, z) ?? []) {
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz, t = along(sg, x, z);
      if (!(t >= 0 && t <= 1) || Math.abs((x - sg.ax) * dz - (z - sg.az) * dx) / Math.sqrt(l2) > sg.hw) continue;
      const o = sg.ao + (sg.bo - sg.ao) * t;
      if (o > 0.1 && o < 2.6) return true;
    }
    return false;
  }

  unregister(key: string) {
    this.lastI = NaN;
    for (const [k, arr] of this.cells) {
      const rest = arr.filter((sg) => sg.tile !== key);
      if (rest.length) this.cells.set(k, rest); else this.cells.delete(k);
    }
  }

  /**
   * Altura de la superficie transitable en (x,z) sobre un terreno a cota `base`: el terreno, o el tablero de un puente / la solera de un túnel
   * si el coche va sobre él (continuidad con `ref`, la altura del fotograma anterior). `snap` = al aparecer/teletransportar. (px, pz) = dónde estaba
   * el coche en el fotograma anterior (NaN si no se sabe); `rel` = su altura sobre el terreno entonces (por defecto ref − base, que vale si el terreno es llano).
   */
  groundY(x: number, z: number, base: number, ref: number, snap = false, px = NaN, pz = NaN, rel = ref - base): number {
    const arr = this.at(x, z);
    if (!arr) return base;
    // Dos clases de candidatos: tramos cuya proyección cae DENTRO del tramo (el coche va sobre él) y «remates» (el punto queda más allá de un extremo, a menos de medio ancho).
    // Los remates solo cuentan si no hay ningún tramo interior alcanzable: antes el extremo del tramo anterior (o del tablero contiguo) quedaba siempre más cerca de la altura
    // del fotograma anterior que el tramo de verdad, así que ganaba y el coche se quedaba enganchado a la cota del vértice hasta alejarse medio ancho: en las rampas empinadas
    // iba ~2 m por debajo del tablero, subía a escalones y el pretil lo frenaba en seco (segunda rampa de Jovellanos, 787,−713).
    let bestI = base, bdI = Infinity, bestC = base, bdC = Infinity, anyI = base, adI = Infinity;
    // el coche que va por la calle (a ras de suelo o por encima) no se cuela de lado en la rampa de un túnel: solo entra por la boca (a menos de MOUTH m
    // de profundidad) o, si un fotograma largo se la salta, viniendo por la propia rampa desde la boca. Antes bastaba con que la rampa estuviera a
    // menos de 1 m: el coche de un carril lateral que rozaba la boca caía al túnel y, al apartarse, volvía a saltar a la calle.
    const fromAbove = rel > -0.05;                                                // iba a ras de suelo (o por encima), no bajando ya por una rampa
    for (const sg of arr) {
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const tr = along(sg, x, z);
      const t = Math.max(0, Math.min(1, tr));
      const dist = Math.hypot(x - (sg.ax + dx * t), z - (sg.az + dz * t));
      if (dist > sg.hw) continue;
      const o = sg.ao + (sg.bo - sg.ao) * t;
      if (snap && o < -1.0) continue;        // al aparecer/reiniciar nunca dentro de un túnel: se queda en la calle de arriba
      const cand = topY(sg, t, base);
      if (!snap && fromAbove && o < 0 && !riding(sg, px, pz, ref)) {
        if (dist > sg.hw - 0.7) continue;                                           // con medio coche fuera de la calzada de la rampa, sigue por la calle
        if (o < -MOUTH) {
          if (!(o > -1.5) || tr < 0 || tr > 1 || Number.isNaN(px)) continue;          // (los remates de un tramo no valen: su cota es la del vértice)
          const L = Math.sqrt(l2), qt = ((px - sg.ax) * dx + (pz - sg.az) * dz) / l2;          // el punto anterior, sobre la recta de este tramo
          const qd = Math.abs((px - sg.ax) * dz - (pz - sg.az) * dx) / L, qo = sg.ao + (sg.bo - sg.ao) * qt;
          if (!(qd <= sg.hw - 0.7 && qo > o + 0.05)) continue;                         // venía por los carriles de la rampa y desde más arriba (la boca)
        }
      }
      // al teletransportar se prefiere la vía del corredor (túnel o puente); conduciendo, solo la que está a una altura alcanzable
      const dd = snap ? Math.abs(o) : Math.abs(cand - ref);
      const inside = tr >= 0 && tr <= 1;
      if (inside && dd < adI && o * rel > 0) { anyI = cand; adI = dd; }            // respaldo: del túnel solo a otro tramo de túnel, del puente solo a otro de puente
      if (!snap && dd >= 1.0) continue;
      if (inside) { if (dd < bdI) { bestI = cand; bdI = dd; } }
      else if (dd < bdC) { bestC = cand; bdC = dd; }
    }
    if (bdI < Infinity) return bestI;
    if (bdC < Infinity) return bestC;
    // ningún tramo a menos de 1 m (un fotograma largo —tirón al cargar teselas— o mucha velocidad en una rampa): si el coche iba por un tablero o un túnel
    // sigue por el más cercano en vez de saltar a la calle de arriba (o caer a la de abajo)
    if (!snap && adI < Infinity && Math.abs(ref - base) > 1.0 && adI < Math.abs(ref - base)) return anyI;
    return base;
  }

  /**
   * Pretil de las trincheras abiertas para el coche que va POR LA CALLE de arriba (no por la rampa): de la boca (MOUTH m de profundidad) hasta donde el túnel
   * se cubre no se puede entrar de lado, y en el extremo cubierto hay un murete. Devuelve el desplazamiento que lo saca (dx, dz) y la normal del pretil
   * hacia el coche (nx, nz), o `null`. Sin esto el coche de un carril lateral caía a la trinchera o pasaba por encima del hueco.
   */
  trenchPush(x: number, z: number, base: number, carY: number): { dx: number; dz: number; nx: number; nz: number } | null {
    const arr = this.at(x, z);
    if (!arr) return null;
    let best: { dx: number; dz: number; nx: number; nz: number; m: number } | null = null;
    for (const sg of arr) {
      if (sg.ao >= -MOUTH && sg.bo >= -MOUTH) continue;
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const tr = along(sg, x, z);
      if (tr < 0 || tr > 1) continue;
      const o = sg.ao + (sg.bo - sg.ao) * tr, depth = -o;
      if (depth < MOUTH || depth >= OPEN_LIMIT) continue;
      if (carY < topY(sg, tr, base) + 0.6) continue;                                          // va dentro de la trinchera, por la rampa: ahí retienen sus muros (clampPush)
      if (carY > base + 1.0) continue;                                              // va por un puente que pasa por encima (Av. Pintor Pérez Gil sobre el paso inferior de Fotógrafo Francisco Cano): el pretil es de la calle, no del tablero
      const px = sg.ax + dx * tr, pz = sg.az + dz * tr, L = Math.sqrt(l2);
      let vx = x - px, vz = z - pz, d = Math.hypot(vx, vz);
      if (d < 1e-3) { vx = -dz / L; vz = dx / L; d = 1; } else { vx /= d; vz /= d; }
      const lim = sg.hw - 0.3 + PARAPET_OUT + CAR_HALF;                              // sg.hw = medio ancho + 0,3
      if (d >= lim) continue;
      let m = lim - d, ox = vx, oz = vz;
      // junto al tramo cubierto (murete de la boca): si queda más cerca, se le devuelve hacia ahí
      const g = (sg.bo - sg.ao) / L;                                                // m de altura por m hacia b (negativo: más hondo hacia b)
      if (Math.abs(g) > 0.02) {
        const back = (OPEN_LIMIT - depth) / Math.abs(g) + CAR_HALF + PARAPET_OUT;
        if (back < m) { m = back; const sgn = g < 0 ? 1 : -1; ox = (sgn * dx) / L; oz = (sgn * dz) / L; }
      }
      if (!best || m > best.m) best = { dx: ox * m, dz: oz * m, nx: ox, nz: oz, m };
    }
    return best && { dx: best.dx, dz: best.dz, nx: best.nx, nz: best.nz };
  }

  /** Altura del tablero (m sobre el terreno) para un vehículo de tráfico que va por (x,z) en la dirección (fx,fz): solo si circula POR el tablero (paralelo y dentro de su ancho), no por la calle que pasa por debajo. */
  trafficOff(x: number, z: number, fx: number, fz: number, base = 0): number {
    const arr = this.at(x, z);
    if (!arr) return 0;
    let cap = 0;                                                  // remate (más allá del extremo de un tramo): solo si ningún tramo lo cubre por dentro (ver groundY)
    for (const sg of arr) {
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const tr = along(sg, x, z);
      const t = Math.max(0, Math.min(1, tr));
      const o = sg.ao + (sg.bo - sg.ao) * t;
      if (o < 0.15) continue;
      if (Math.hypot(x - (sg.ax + dx * t), z - (sg.az + dz * t)) > sg.hw - 1.0) continue;
      if (Math.abs((dx * fx + dz * fz) / Math.sqrt(l2)) < 0.8) continue;
      const off = topY(sg, t, base) - base + 0.04;
      if (tr >= 0 && tr <= 1) return off;
      if (!cap) cap = off;
    }
    return cap;
  }

  /**
   * Cuánto hay que apartar [x, z] a un vehículo que va a ras de suelo en la dirección (fx,fz) para que no se meta dentro de la rampa de un puente: las calles de servicio
   * que se incorporan a su pie la pisan en el mapa, y quien subía o bajaba chocaba con un coche metido en la rampa. Se aparta hasta el costado y vuelve a su sitio donde la rampa llega al suelo.
   */
  rampAside(x: number, z: number, fx: number, fz: number): RampAside | null {
    const arr = this.at(x, z);
    if (!arr) return null;
    let best = 0, r: RampAside | null = null;
    for (const sg of arr) {
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l = Math.hypot(dx, dz);
      if (l < 1e-3 || Math.abs(dx * fx + dz * fz) / l < 0.8) continue;          // la que cruza por debajo sigue su camino
      const t = along(sg, x, z);
      if (t < 0 || t > 1) continue;
      const o = sg.ao + (sg.bo - sg.ao) * t, lat = ((x - sg.ax) * dz - (z - sg.az) * dx) / l;      // lat > 0 hacia (dz, -dx)
      const need = sg.hw + CAR_HALF - Math.abs(lat), ease = (v: number) => { const k = Math.max(0, Math.min(1, v)); return k * k * (3 - 2 * k); };
      const out = ease((o - 0.1) / 0.6), push = need * out * (1 - ease(o - 3.2));                              // con más de 4 m de altura se pasa por debajo
      if (push <= best) continue;
      best = push;
      const s = lat < 0 ? -push : push;
      r = { dx: (dz / l) * s, dz: (-dx / l) * s, out, down: (sg.bo - sg.ao) * (dx * fx + dz * fz) < 0 };
    }
    return r;
  }

  /**
   * Pretiles y muros de puentes y trincheras: si el coche (a cota `carY`, terreno a `base`) va sobre un tablero elevado y se sale de su ancho útil,
   * devuelve cuánto hay que empujarlo hacia dentro (`push`, m) y la normal hacia fuera del tablero (nx, nz). `null` si no hay que retenerlo.
   */
  clampPush(x: number, z: number, base: number, carY: number): { push: number; nx: number; nz: number } | null {
    const arr = this.at(x, z);
    if (!arr) return null;
    let best: { d: number; vx: number; vz: number; hw: number; o: number; sg: DeckSeg } | null = null;
    // dos tubos de un túnel pegados (las dos calzadas de la Av. de Dénia) se solapan y en las rampas van a distinta cota: solo cuenta el tablero por el
    // que va el coche (el de cota más cercana a la suya, ±0,3 m); antes, al rozar la huella del otro tubo dejaba de haber muro y se pasaba a él con un escalón
    let h0 = Infinity;
    for (const sg of arr) {
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, along(sg, x, z)));
      if (Math.hypot(x - (sg.ax + dx * t), z - (sg.az + dz * t)) > sg.hw) continue;
      h0 = Math.min(h0, Math.abs(topY(sg, t, base) - carY));
    }
    // fuera de la huella de todos los tableros y a ras de calle: va por la calle de al lado, no por el tablero (junto a la boca norte de la Av. de Dénia la rampa
    // del otro sentido, a 5 m y a −0,9 m, lo «atrapaba» y lo devolvía 2,6 m hacia ella en cada fotograma: el coche se quedaba clavado). Si va a la cota
    // del tablero (se ha salido de un puente o una rampa en un fotograma lento), el pretil sí lo devuelve dentro.
    if (h0 === Infinity && Math.abs(carY - base) < 0.45) return null;
    for (const sg of arr) {
      const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, along(sg, x, z)));
      const o = sg.ao + (sg.bo - sg.ao) * t;
      const dh = Math.abs(topY(sg, t, base) - carY);
      if (dh > 1.2) continue;                                                        // no va sobre este tablero
      const vx = x - (sg.ax + dx * t), vz = z - (sg.az + dz * t), d = Math.hypot(vx, vz);
      if (d <= sg.hw - 0.3 - 1.05 && dh <= h0 + 0.3) return null;                    // dentro del ancho útil de su tablero (en las curvas cuenta el más cercano, no el primero)
      if (dh > h0 + 0.3) continue;
      if (!best || d < best.d) best = { d, vx, vz, hw: sg.hw, o, sg };
    }
    if (!best || Math.abs(best.o) < 0.6) return null;                                // el tramo más cercano está a ras de suelo (inicio/fin de rampa): sin pretil
    const maxL = best.hw - 0.3 - 1.05;
    if (best.sg.twin) {                                                              // el costado del coche ya pisa la otra calzada: ahí no hay pretil
      const sx = x + (best.vx / best.d) * 1.05, sz = z + (best.vz / best.d) * 1.05;
      for (const sg of arr) {
        if (!sg.twin || sg.twin === best.sg.twin) continue;
        const t = along(sg, sx, sz);
        if (t < 0 || t > 1 || Math.abs(topY(sg, t, base) - carY) > 0.45) continue;
        if (Math.hypot(sx - (sg.ax + (sg.bx - sg.ax) * t), sz - (sg.az + (sg.bz - sg.az) * t)) < sg.hw - 0.3) return null;
      }
    }
    return { push: best.d - maxL, nx: best.vx / best.d, nz: best.vz / best.d };
  }
}

/** ¿Iba ya el coche por este tramo de rampa? (dentro de sus carriles y a su cota): entonces sigue por él aunque el terreno de al lado quede más bajo que la rampa. */
function riding(sg: DeckSeg, px: number, pz: number, ref: number): boolean {
  if (Number.isNaN(sg.ay) || Number.isNaN(px)) return false;
  const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, l2 = dx * dx + dz * dz, t = along(sg, px, pz);
  return Math.abs((px - sg.ax) * dz - (pz - sg.az) * dx) / Math.sqrt(l2) <= sg.hw - 0.7 && Math.abs(sg.ay + (sg.by - sg.ay) * t - ref) < 0.08;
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
