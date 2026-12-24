import * as THREE from 'three';

/** Acabados de pared: sillares, mampostería, ladrillo, revoco, hormigón, aplacado de placas, piedra labrada (sin despiece), losas del suelo y, en las caras de arriba, solo grano. */
export const ASHLAR = 1, RUBBLE = 2, BRICK = 3, RENDER = 4, CONCRETE = 5, PANEL = 6, CARVED = 7, PAVING = 8, GRAIN = 9, GLASS = 10;

/**
 * Acabado de cada color de los monumentos y los castillos. El generador (tools/build_tiles.py y tools/world_forts.py) los pinta con colores exactos, casi uno por edificio:
 * basta el color para saber de qué es una pared. Lo que no está aquí (cristal, puertas, rejas, tejas, azulejo, rótulos) se queda como estaba.
 */
const FINISHES: [number, number[]][] = [
  [ASHLAR, [0xe3cfa6 /* Ayuntamiento */, 0xe8dcc0 /* San Nicolás */, 0xe0cba0 /* Santa María */, 0xe6d8b6 /* Teatro Principal */, 0xe4c898 /* MARQ */, 0xdcc690 /* Santa Faz */, 0xf1e1bc, 0xc79d58 /* Diputación y su zócalo */,
    0xe6d9b8, 0xe9dcc0, 0xe6dcc3 /* iglesias y torres del Mercado */, 0xd9ccb4 /* zócalo de la Casa de las Brujas */, 0xd9c6a0 /* casas y garitas del castillo */]],
  [RUBBLE, [0xc9b089, 0xb39a74, 0x9c8664 /* murallas */, 0xb7a27c /* torre maciza de Santa María */]],
  [BRICK, [0xc49a72 /* Mercado Central */, 0xc58f7c /* tambor de la cúpula del Ayuntamiento */]],
  [RENDER, [0xe9e1cf, 0xf3eee2 /* Meliá */, 0xf3efe4 /* Casa Carbonell */, 0xecd9c9, 0xbcc99c /* Casa de las Brujas */, 0xe3c27a, 0x8b5a3c /* edificio amarillo del puerto */, 0xecddbe, 0xf0e2c4, 0xeed29e /* Plaza de Toros */,
    0xe8c48a, 0xf4efe4 /* Club de Regatas */, 0xdcc99b /* caja escénica del Teatro */, 0xfaf8f2 /* ermita de Santa Cruz */]],
  [CONCRETE, [0xbab8b2, 0xa8a6a0, 0xceccc6, 0xb8b6b0 /* estadios */, 0xb9bec3 /* Gran Sol */, 0xe8dfc8 /* Biblioteca */]],
  [PANEL, [0xb3b0aa, 0x8f8c87 /* granito de la estación */, 0xcfcdc8, 0xcdbf9f, 0xb5a688, 0x4b3c33 /* El Corte Inglés */, 0xd3c4a6 /* Gran Vía */]],
  [CARVED, [0xd2bb8e, 0xeadfc4, 0xc9c2b2, 0xf0e6c8, 0xd6c3a0, 0xf3e6c8, 0xcdb98f, 0xeadcb4, 0xb98a45, 0xd9ccaa, 0xf1e4c3, 0xe4ddca, 0xd9c9a4, 0xa9a59d /* cornisas, marcos, columnas y escalinatas */, 0xd2b78c, 0xb89a6c, 0xe3d2b0 /* Luceros */,
    0xe2d6bb /* albardilla de las murallas */]],
  [PAVING, [0xd6ccb6 /* adarves y terrazas de los castillos */]],
  [GLASS, [0x33383d /* Ayuntamiento, iglesias */, 0x3c4046 /* Teatro */, 0x29343a, 0x1b2430 /* El Corte Inglés */, 0x15181c, 0x2a3a44 /* estación */, 0x2b3a44, 0x1f262c /* autobuses */, 0x3b4a57 /* Gran Sol */, 0x252d26 /* Biblioteca */, 0x4a5560, 0x4a3a33 /* Casa Carbonell */, 0x3a3f46 /* Mercado Central */]],
];
const FINISH = new Map<number, number>(FINISHES.flatMap(([k, cs]) => cs.map((c): [number, number] => [c, k])));

/** Cuánta luz recibe de noche cada edificio emblemático: por acabado y, para los que son distintos, por su color. Los estadios, los centros comerciales y la estación no se iluminan así. */
const FLOOD = new Map([[ASHLAR, 1], [RUBBLE, 1], [BRICK, 1], [RENDER, 0.8], [CARVED, 1]]);
const FLOOD_OWN = new Map([[0xf3efe4 /* Casa Carbonell */, 1], [0xe9e1cf, 0.3], [0xf3eee2 /* Meliá */, 0.3], [0xdcc99b /* caja escénica del Teatro */, 0.45], [0xb9bec3 /* Gran Sol */, 0.2], [0xe8dfc8 /* Biblioteca */, 0.4]]);
/** Luz que recibe de noche una pared de ese color, de 0 a 1. */
export const floodOf = (color: number) => FLOOD_OWN.get(color) ?? FLOOD.get(FINISH.get(color) ?? 0) ?? 0;

/** Montantes de las grandes cristaleras, como los pone el generador: ancho mínimo de paño, alto de planta, a qué altura empieza la primera planta y si se cuenta desde el suelo o desde el pie del cristal. */
const PANES = new Map<number, [number, number, number, boolean]>([
  [0x1b2430, [3.4, 3.6, 4.8, true]], [0x15181c, [2.6, 3.1, 0, false]], [0x252d26, [1.6, 3.3, 0, false]], [0x3b4a57, [3, 2.9, 2, false]], [0x4a5560, [3, 2.85, 0.7, false]],
]);

const CORNER = 0.883;                       // coseno de 28°: por encima, dos paños seguidos son el mismo muro; por debajo, hay esquina
type Run = { u0: number; u1: number; y0: number; y1: number; x0: number; z0: number; x1: number; z1: number; tx0: number; tz0: number; tx1: number; tz1: number; shift: number; seen: boolean; wall: number };

/**
 * Saca de una malla de la tesela (`Landmark` o `Castle`) las caras de piedra, ladrillo, revoco u hormigón a una malla propia, con lo que necesita el sombreado para despiezarlas:
 *  aSt = (metros a lo largo del muro, altura, altura sobre el suelo, distancia hasta lo alto); en las caras de arriba, (x, z, 99, 99),
 *  aSk = (acabado, semilla, dónde empieza y dónde acaba ese muro).
 * Los metros a lo largo del muro siguen al doblar la esquina y de un tramo al siguiente: donde dos tramos se solapan, el despiece coincide y no parpadea.
 * Quita esas caras del índice de `geo` (los vértices no cambian). Devuelve null si no hay ninguna. Las posiciones están cuantizadas: mundo = valor × `scale` + `offset`.
 *
 * Con `groundAt` = null, obra civil (puentes, túneles y pretiles): todo es hormigón, y el suelo de cada muro es su propio pie, que no coincide con el terreno. En los muretes la altura
 * se cuenta desde lo alto, así que las juntas suben con la cuesta. Los vértices con alfa 0 son de una cara que cuelga (el muro sigue por debajo): sin suelo, y sin humedad al pie.
 */
export async function stoneFaces(
  geo: THREE.BufferGeometry, scale: THREE.Vector3, offset: THREE.Vector3, groundAt: ((x: number, z: number) => number) | null, pause: () => Promise<void> = async () => {},
): Promise<THREE.BufferGeometry | null> {
  const pos = geo.attributes.position, col = geo.attributes.color, idx = geo.index;
  if (!idx || !col) return null;
  const n = pos.count, ia = idx.array, nT = idx.count / 3, STEP = 20000;
  const fin = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    fin[i] = !groundAt ? CONCRETE : FINISH.get((Math.round(col.getX(i) * 255) << 16) | (Math.round(col.getY(i) * 255) << 8) | Math.round(col.getZ(i) * 255)) ?? 0;
    if (i % STEP === STEP - 1) await pause();
  }
  const tri: number[] = [];
  for (let t = 0; t < nT; t++) { const k = fin[ia[t * 3]]; if (k && fin[ia[t * 3 + 1]] === k && fin[ia[t * 3 + 2]] === k) tri.push(t); }
  const N = tri.length;
  if (!N) return null;
  const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
  for (let i = 0; i < n; i++) if (fin[i]) { X[i] = pos.getX(i) * scale.x + offset.x; Y[i] = pos.getY(i) * scale.y + offset.y; Z[i] = pos.getZ(i) * scale.z + offset.z; }
  await pause();

  // vértices que están en el mismo sitio, aunque el fichero los traiga repetidos (tabla de dispersión abierta)
  let size = 1024; while (size < N * 6) size *= 2;
  const slot = new Int32Array(size).fill(-1), weld = new Int32Array(n).fill(-1), V = new Int32Array(N * 3);
  for (let i = 0; i < N; i++) {
    for (let e = 0; e < 3; e++) {
      const v = ia[tri[i] * 3 + e];
      if (weld[v] < 0) {
        let h = (Math.imul(Math.round(X[v] * 200), 73856093) ^ Math.imul(Math.round(Y[v] * 200), 19349663) ^ Math.imul(Math.round(Z[v] * 200), 83492791)) & (size - 1);
        while (slot[h] >= 0 && (X[slot[h]] !== X[v] || Y[slot[h]] !== Y[v] || Z[slot[h]] !== Z[v] || fin[slot[h]] !== fin[v])) h = (h + 1) & (size - 1);
        if (slot[h] < 0) slot[h] = v;
        weld[v] = slot[h];
      }
      V[i * 3 + e] = weld[v];
    }
    if (i % STEP === STEP - 1) await pause();
  }

  // hacia dónde mira cada cara; `hx`,`hz`: su normal en planta (0,0 en las caras de arriba). A lo largo del muro se avanza hacia (hz, −hx)
  const hx = new Float32Array(N), hz = new Float32Array(N), area = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = V[i * 3], b = V[i * 3 + 1], c = V[i * 3 + 2];
    const ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a], wx = X[c] - X[a], wy = Y[c] - Y[a], wz = Z[c] - Z[a];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, L = Math.hypot(nx, ny, nz), H = Math.hypot(nx, nz);
    area[i] = L / 2;
    if (L > 1e-9 && H > 0.7 * L) { hx[i] = nx / H; hz[i] = nz / H; }
  }
  await pause();

  // vecinas por arista
  const near = new Int32Array(N * 3).fill(-1), edge = new Int32Array(size).fill(-1);
  for (let i = 0; i < N; i++) {
    if (hx[i] || hz[i]) for (let e = 0; e < 3; e++) {
      const a = V[i * 3 + e], b = V[i * 3 + (e + 1) % 3], p = Math.min(a, b), q = Math.max(a, b);
      let h = (Math.imul(p, 73856093) ^ Math.imul(q, 19349663)) & (size - 1);
      for (; edge[h] >= 0; h = (h + 1) & (size - 1)) {
        const o = edge[h], j = Math.floor(o / 3), f = o % 3, a2 = V[j * 3 + f], b2 = V[j * 3 + (f + 1) % 3];
        if (Math.min(a2, b2) === p && Math.max(a2, b2) === q) { if (near[o] < 0) { near[o] = i; near[i * 3 + e] = j; } break; }
      }
      if (edge[h] < 0) edge[h] = i * 3 + e;
    }
    if (i % STEP === STEP - 1) await pause();
  }

  // se desenrolla cada muro: metros a lo largo, seguidos de una cara a la siguiente. Un tramo (`run`) acaba donde hay esquina
  const at = (i: number, v: number) => X[v] * hz[i] - Z[v] * hx[i], c0 = new Float64Array(N), run = new Int32Array(N).fill(-1), piece = new Int32Array(N).fill(-1);
  const runs: Run[] = [], tall: number[] = [], big: number[] = [], stack: number[] = [], corner: number[] = [];
  for (let s = 0; s < N; s++) {
    if (run[s] >= 0 || !(hx[s] || hz[s])) continue;
    const pc = tall.length; let lo = Infinity, hi = -Infinity, sum = 0;
    corner.push(s);
    while (corner.length) {                                                                  // los tramos de una misma pieza (una caja, una torre, un lienzo de muralla)
      const first = corner.pop()!; if (run[first] >= 0) continue;
      const r = runs.length, R: Run = { u0: Infinity, u1: -Infinity, y0: Infinity, y1: -Infinity, x0: 0, z0: 0, x1: 0, z1: 0, tx0: 0, tz0: 0, tx1: 0, tz1: 0, shift: 0, seen: false, wall: r };
      runs.push(R); run[first] = r; stack.push(first);
      while (stack.length) {
        const i = stack.pop()!; piece[i] = pc; sum += area[i];
        for (let e = 0; e < 3; e++) {
          const v = V[i * 3 + e], u = at(i, v) + c0[i];
          if (u < R.u0) { R.u0 = u; R.x0 = X[v]; R.z0 = Z[v]; R.tx0 = hz[i]; R.tz0 = -hx[i]; }
          if (u > R.u1) { R.u1 = u; R.x1 = X[v]; R.z1 = Z[v]; R.tx1 = hz[i]; R.tz1 = -hx[i]; }
          if (Y[v] < R.y0) R.y0 = Y[v]; if (Y[v] > R.y1) R.y1 = Y[v];
          const j = near[i * 3 + e]; if (j < 0 || run[j] >= 0) continue;
          if (hx[i] * hx[j] + hz[i] * hz[j] < CORNER) { corner.push(j); continue; }
          const w = V[i * 3 + (e + 1) % 3];
          c0[j] = c0[i] + (at(i, v) + at(i, w) - at(j, v) - at(j, w)) / 2; run[j] = r; stack.push(j);
        }
      }
      lo = Math.min(lo, R.y0); hi = Math.max(hi, R.y1);
    }
    tall.push(hi - lo); big.push(sum);
    if (pc % 500 === 499) await pause();
  }

  // cada tramo largo enlaza con el que empieza donde él acaba: el siguiente trozo de la misma fachada o el que dobla la esquina
  const grid = new Map<number, number[]>(), cell = (x: number, z: number) => Math.floor(x) * 65536 + Math.floor(z), links: [number, number][][] = runs.map(() => []);
  const long = (r: Run) => r.u1 - r.u0 > 0.8 && r.y1 - r.y0 > 1.2;
  runs.forEach((r, i) => { if (long(r)) { const k = cell(r.x0, r.z0), l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); } });
  runs.forEach((A, i) => {
    if (!long(A)) return;
    let best = -1, bs = 1;
    for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) for (const j of grid.get(cell(A.x1 + gx, A.z1 + gz)) ?? []) {
      const B = runs[j]; if (j === i) continue;
      const d = Math.hypot(B.x0 - A.x1, B.z0 - A.z1), turn = A.tx1 * B.tx0 + A.tz1 * B.tz0;
      if (d > 0.7 || turn < -0.2 || Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0) < 0.5 * Math.min(A.y1 - A.y0, B.y1 - B.y0)) continue;
      const score = d + (1 - turn) * 0.3 - Math.min(B.u1 - B.u0, 3) * 0.15;                    // mejor el que sigue recto y el más largo que el canto de la propia losa
      if (score < bs) { bs = score; best = j; }
    }
    if (best < 0) return;
    const B = runs[best], w = A.u1 + (B.x0 - A.x1) * A.tx1 + (B.z0 - A.z1) * A.tz1 - B.u0;
    links[i].push([best, w]); links[best].push([i, -w]);
    if (A.tx1 * B.tx0 + A.tz1 * B.tz0 > CORNER) { let a = i, b = best; while (runs[a].wall !== a) a = runs[a].wall; while (runs[b].wall !== b) b = runs[b].wall; runs[b].wall = a; }
  });
  const seed = new Float32Array(runs.length), ends = new Map<number, [number, number]>();
  for (let s = 0; s < runs.length; s++) {
    if (runs[s].seen) continue;
    const h = Math.sin(runs[s].x0 * 12.9898 + runs[s].z0 * 78.233) * 43758.5453, sd = h - Math.floor(h);
    runs[s].seen = true; runs[s].shift = -runs[s].u0; stack.push(s);
    while (stack.length) { const i = stack.pop()!; seed[i] = sd; for (const [j, w] of links[i]) if (!runs[j].seen) { runs[j].seen = true; runs[j].shift = runs[i].shift + w; stack.push(j); } }
  }
  const root = (i: number) => { while (runs[i].wall !== i) i = runs[i].wall; return i; };
  runs.forEach((r, i) => { const k = root(i), e = ends.get(k); if (e) { e[0] = Math.min(e[0], r.u0 + r.shift); e[1] = Math.max(e[1], r.u1 + r.shift); } else ends.set(k, [r.u0 + r.shift, r.u1 + r.shift]); });
  await pause();

  // hasta dónde sube el muro encima de cada vértice
  const top = Y.slice();
  for (let i = 0; i < N; i++) if (hx[i] || hz[i]) { const a = V[i * 3], b = V[i * 3 + 1], c = V[i * 3 + 2], m = Math.max(Y[a], Y[b], Y[c]); if (m > top[a]) top[a] = m; if (m > top[b]) top[b] = m; if (m > top[c]) top[c] = m; }
  const foot = Y.slice(), low = new Uint8Array(runs.length);
  if (!groundAt) {                                                                           // el pie y lo alto, en vertical: de cada vértice al que tiene justo debajo o encima (los tramos van en cuesta)
    const under = new Int32Array(n).fill(-1), over = new Int32Array(n).fill(-1), end = (l: Int32Array, v: number) => { while (l[v] >= 0) v = l[v]; return Y[v]; };
    low.fill(1);
    for (let i = 0; i < N; i++) if (run[i] >= 0) for (let e = 0; e < 3; e++) {
      const a = V[i * 3 + e], b = V[i * 3 + (e + 1) % 3], c = V[i * 3 + (e + 2) % 3];
      foot[a] = Math.min(foot[a], Y[b], Y[c]);
      if (Math.abs(X[a] - X[b]) + Math.abs(Z[a] - Z[b]) > 0.02 || Y[a] === Y[b]) continue;
      const lo = Y[a] < Y[b] ? a : b, hi = lo === a ? b : a;
      if (under[hi] < 0 || Y[lo] < Y[under[hi]]) under[hi] = lo;
      if (over[lo] < 0 || Y[hi] > Y[over[lo]]) over[lo] = hi;
      if (Y[hi] - Y[lo] > 1.55) low[run[i]] = 0;
    }
    for (let v = 0; v < n; v++) if (under[v] >= 0 || over[v] >= 0) { foot[v] = end(under, v); top[v] = end(over, v); }
    await pause();
  }

  // salida: los vértices se comparten dentro de cada tramo (caras de arriba, en un tramo aparte)
  const order = new Int32Array(N), at0 = new Int32Array(runs.length + 2);
  for (let i = 0; i < N; i++) at0[(run[i] < 0 ? runs.length : run[i]) + 1]++;
  for (let r = 0; r <= runs.length; r++) at0[r + 1] += at0[r];
  for (let i = 0; i < N; i++) order[at0[run[i] < 0 ? runs.length : run[i]]++] = i;
  const int16 = pos.normalized && pos.array instanceof Int16Array, most = N * 3 * 4;
  const P = int16 ? new Int16Array(most) : new Float32Array(most), C = new Uint8Array(most), St = new Float32Array(most), Sk = new Float32Array(most);
  const out = new Uint32Array(N * 3), mark = new Int32Array(n).fill(-1), index = new Int32Array(n), q = int16 ? 32767 : 1;
  let nv = 0;
  for (let o = 0; o < N; o++) {
    const i = order[o], r = run[i], R = r < 0 ? null : runs[r], tag = r < 0 ? runs.length : r;
    const small = !!R && (tall[piece[i]] < 0.55 || big[piece[i]] < 1.2);                       // molduras, pináculos y figuras: sin despiece
    for (let e = 0; e < 3; e++) {
      const src = ia[tri[i] * 3 + e], v = V[i * 3 + e], u = R ? at(i, v) + c0[i] + R.shift : 0;
      if (mark[v] !== tag || (R && Math.abs(St[index[v] * 4] - u) > 0.6)) {                    // el segundo caso: una torre redonda que se cierra sobre sí misma
        const w = nv * 4, f = fin[v];
        mark[v] = tag; index[v] = nv++;
        P[w] = int16 ? Math.round(pos.getX(src) * q) : pos.getX(src); P[w + 1] = int16 ? Math.round(pos.getY(src) * q) : pos.getY(src); P[w + 2] = int16 ? Math.round(pos.getZ(src) * q) : pos.getZ(src);
        C[w] = Math.round(col.getX(src) * 255); C[w + 1] = Math.round(col.getY(src) * 255); C[w + 2] = Math.round(col.getZ(src) * 255); C[w + 3] = Math.round(floodOf((C[w] << 16) | (C[w + 1] << 8) | C[w + 2]) * 255);      // el material es opaco: el cuarto canal lleva la luz de noche
        if (R) {
          const [e0, e1] = ends.get(root(r))!;
          St[w] = u; St[w + 1] = low[r] ? 1.19 - top[v] + Y[v] : Y[v]; St[w + 2] = groundAt ? Y[v] - groundAt(X[v], Z[v]) : col.getW(src) < 0.5 ? 99 : Y[v] - foot[v]; St[w + 3] = top[v] - Y[v];   // 1,19: un encofrado mide 1,20 y el murete no lleva junta a lo largo
          const thin = f === GLASS && Math.min(R.u1 - R.u0, R.y1 - R.y0) < 0.35;                 // cantos de las ventanas y barras de esculturas: no son cristal
          Sk[w] = thin || (small && f !== BRICK && f !== RENDER && f !== GLASS) ? CARVED : f; Sk[w + 1] = seed[r]; Sk[w + 2] = e0; Sk[w + 3] = e1;
          if (f === GLASS && !thin) {                                                            // en el cristal, en vez de metros, paños y plantas
            const L = R.u1 - R.u0, g = PANES.get((C[w] << 16) | (C[w + 1] << 8) | C[w + 2]) ?? (L > 4.5 ? [1.6, 3.3, 0, false] as const : null);
            const base = !g ? R.y0 : g[2] + (g[3] && groundAt ? groundAt((R.x0 + R.x1) / 2, (R.z0 + R.z1) / 2) : R.y0);
            St[w] = (u - R.shift - R.u0) / L * (g ? Math.max(1, Math.floor(L / g[0])) : 1); St[w + 1] = (Y[v] - base) / (g ? g[1] : R.y1 - R.y0);
          }
        } else { St[w] = X[v] - offset.x; St[w + 1] = Z[v] - offset.z; St[w + 2] = St[w + 3] = 99; Sk[w] = f === PAVING ? PAVING : GRAIN; }
      }
      out[o * 3 + e] = index[v];
    }
    if (o % STEP === STEP - 1) await pause();
  }
  const g = new THREE.BufferGeometry(), cut = nv * 4;
  g.setAttribute('position', new THREE.BufferAttribute(P.slice(0, cut), 4, int16));
  g.setAttribute('color', new THREE.BufferAttribute(C.slice(0, cut), 4, true));
  g.setAttribute('aSt', new THREE.BufferAttribute(St.slice(0, cut), 4));
  g.setAttribute('aSk', new THREE.BufferAttribute(Sk.slice(0, cut), 4));
  g.setIndex(new THREE.BufferAttribute(out, 1));
  const rest = new (ia.constructor as Uint32ArrayConstructor)((nT - N) * 3);
  for (let t = 0, k = 0, o = 0; t < nT; t++) { if (k < N && tri[k] === t) { k++; continue; } rest[o++] = ia[t * 3]; rest[o++] = ia[t * 3 + 1]; rest[o++] = ia[t * 3 + 2]; }
  geo.setIndex(new THREE.BufferAttribute(rest, 1));
  return g;
}

/** Un triángulo con los mismos datos que una malla de piedra: sirve para compilar su material antes de que haga falta. */
export function stoneStub(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Int16Array(12), 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(12), 4, true));
  g.setAttribute('aSt', new THREE.BufferAttribute(new Float32Array(12), 4));
  g.setAttribute('aSk', new THREE.BufferAttribute(new Float32Array(12), 4));
  g.setIndex([0, 1, 2]);
  return g;
}

/** Texturas de pared de las fachadas (WorldScene): estuco, enlucido, ladrillo y hormigón, una encima de otra. Aquí ponen el grano. */
export interface WallTextures { uWallA: { value: THREE.Texture | null }; uWallN: { value: THREE.Texture | null }; uWallOn: { value: number }; uWallSize: { value: THREE.Vector4 }; uWallMean: { value: THREE.Vector4 }; /** 0 de día, 1 de noche. */ uNight: { value: number } }

/** Piedra, ladrillo, revoco y hormigón de los monumentos: despiece con juntas, tono distinto en cada pieza, grano, y el paso del tiempo (humedad al pie, chorretones bajo la cornisa). El color medio es el del edificio.
 * `level`: 2 = todo; 1 = piezas y juntas, sin grano ni relieve (gráficas modestas); 0 = solo manchas. */
export function makeStoneMaterial(level: { value: number }, tex: WallTextures): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 });
  mat.customProgramCacheKey = () => 'piedra';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uStone = level; sh.uniforms.uNight = tex.uNight;
    sh.uniforms.uWallA = tex.uWallA; sh.uniforms.uWallN = tex.uWallN; sh.uniforms.uWallOn = tex.uWallOn; sh.uniforms.uWallSize = tex.uWallSize; sh.uniforms.uWallMean = tex.uWallMean;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSt;\nattribute vec4 aSk;\nvarying vec4 vSt;\nvarying vec4 vSk;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSt = aSt;\nvSk = aSk;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        // dos muros en el mismo plano (el canto de uno y la cara del siguiente): cada uno se aleja unos milímetros distintos por la línea de visión, y no parpadean
        gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 + (aSk.y * 0.012 + (aSk.w - aSk.z < 0.5 ? 0.012 : 0.0)) / max(length(mvPosition.xyz), 1.0)), 1.0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vSt;
        varying vec4 vSk;
        uniform float uStone;
        uniform float uNight;
        uniform sampler2D uWallA;
        uniform sampler2D uWallN;
        uniform float uWallOn;
        uniform vec4 uWallSize;
        uniform vec4 uWallMean;
        float hsS(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnS(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hsS(i), hsS(i + vec2(1.0, 0.0)), f.x), mix(hsS(i + vec2(0.0, 1.0)), hsS(i + vec2(1.0, 1.0)), f.x), f.y); }
        // en qué pieza de la fila k cae f, y a qué distancia le quedan las juntas de antes y de después (en piezas); jit: cuánto varía el tamaño
        vec3 cellS(float f, float k, float jit){
          float i = floor(f);
          if (f < i + (hsS(vec2(i, k)) - 0.5) * jit) i -= 1.0; else if (f >= i + 1.0 + (hsS(vec2(i + 1.0, k)) - 0.5) * jit) i += 1.0;
          return vec3(i, f - i - (hsS(vec2(i, k)) - 0.5) * jit, i + 1.0 + (hsS(vec2(i + 1.0, k)) - 0.5) * jit - f);
        }
        // junta de medio ancho w a distancia d, con a metros por píxel: a lo lejos se difumina, no parpadea
        float lineS(float d, float w, float a){ return (1.0 - smoothstep(w, w + a, d)) * min(1.0, 2.0 * w / a); }
        vec4 pickS(vec4 v, float l){ return vec4(l < 0.5 ? v.x : l < 1.5 ? v.y : l < 2.5 ? v.z : v.w); }
        float glassS = 0.0, litS = 0.0, hueS = 0.0, upS = 0.0;
        vec2 slopeS = vec2(0.0);                                                                   // inclinación de la superficie: a lo largo del muro y hacia arriba`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float kind = floor(vSk.x + 0.5), seed = vSk.y, wall = floor(seed * 97.0 + 0.5);                  // wall, entero: al interpolar, seed baila en el último decimal y el sorteo de una piedra cambiaría en cada píxel
          vec2 p = vSt.xy, dpx = dFdx(p), dpy = dFdy(p), a = max(abs(dpx) + abs(dpy), vec2(1e-4)) * 0.75;   // a: metros por píxel a lo largo y en alto
          float am = max(a.x, a.y), vert = step(kind, 7.5), tone = 1.0, lay = 1.0, gk = 0.55;
          vec3 tint = vec3(1.0);
          vec2 gp = p;                                                                             // de dónde se lee el grano: en cada pieza, de un sitio
          if (uStone > 0.5 && kind < 9.5) {
            // pieza: largo, alto y cuánto varían; junta: medio ancho, tono, variación de tono entre piezas y de color; relieve: ancho del canto, cuánto, y cuánto se tuerce cada pieza
            vec4 g = vec4(0.95, 0.42, 0.55, 0.10), q = vec4(0.005, 0.60, 0.11, 0.6); vec3 b = vec3(0.022, 0.42, 0.055); float odd = 0.5;
            if (kind == 2.0) { g = vec4(0.62, 0.36, 0.80, 0.55); q = vec4(0.012, 0.66, 0.34, 1.0); b = vec3(0.060, 0.60, 0.20); gk = 1.0; }
            else if (kind == 3.0) { g = vec4(0.25, 0.065, 0.05, 0.0); q = vec4(0.0050, 1.22, 0.30, 0.5); b = vec3(0.004, 0.35, 0.05); gk = 0.9; }
            else if (kind == 5.0) { g = vec4(2.40, 1.20, 0.0, 0.0); q = vec4(0.006, 0.66, 0.08, 0.2); b = vec3(0.012, 0.30, 0.012); odd = 0.0; lay = 3.0; gk = 1.0; }
            else if (kind == 6.0) { g = vec4(1.20, 0.60, 0.0, 0.0); q = vec4(0.003, 0.50, 0.09, 0.3); b = vec3(0.006, 0.30, 0.012); odd = 0.0; gk = 0.45; }
            else if (kind == 8.0) { g = vec4(0.80, 0.55, 0.60, 0.20); q = vec4(0.008, 0.68, 0.22, 0.7); }
            bool cut = kind != 4.0 && kind != 7.0 && kind != 9.0;
            if (kind == 4.0) { lay = 0.0; gk = 1.0; }
            if (kind == 2.0) {                                                                      // esquinas de la muralla: sillares, uno largo y uno corto
              float e = min(p.x - vSk.z, vSk.w - p.x), len = mod(floor(p.y / 0.42), 2.0) < 1.0 ? 0.80 : 0.45;
              if (vSk.w - vSk.z > 3.0 && e < len) { g = vec4(40.0, 0.42, 0.0, 0.0); q = vec4(0.006, 0.60, 0.17, 0.7); b = vec3(0.022, 0.45, 0.07); tint *= 1.05; tone *= 1.0 - (1.0 - q.y) * lineS(len - e, 0.008, a.x); }
              else if (uStone > 1.5) p += (vec2(vnS(p * 2.7), vnS(p * 2.7 + 31.0)) - 0.5) * 0.11;                     // y el resto, piedras irregulares
            }
            if (cut && a.y < g.y) {
              vec3 cy = cellS(p.y / g.y, 7.0, g.w);
              float sh = cy.x * odd + (hsS(vec2(cy.x, 3.0)) - 0.5) * 0.36 * step(0.01, g.z);
              vec3 cx = cellS(p.x / g.x + sh, cy.x, g.z);
              vec2 id = vec2(cx.x, cy.x) + wall, dx = cx.yz * g.x, dy = cy.yz * g.y, d = vec2(min(dx.x, dx.y), min(dy.x, dy.y));
              vec2 far = 1.0 - smoothstep(vec2(0.22), vec2(0.75), a / g.xy); float f = far.x * far.y;   // cuando la pieza ocupa pocos píxeles, su tono medio
              float t1 = hsS(id), t2 = hsS(id + 41.3);
              tone *= 1.0 + q.z * (t1 - 0.5) * 2.0 * f;
              tint *= mix(vec3(1.0), mix(vec3(1.06, 1.0, 0.89), vec3(0.955, 0.985, 1.07), t2), q.w * f);
              float jv = lineS(d.x, q.x, a.x) * far.x, jh = lineS(d.y, q.x, a.y) * far.y;
              tone *= mix(1.0, q.y, max(jv, jh));
              if (uStone > 1.5) {
                slopeS += vec2(dx.x < dx.y ? -1.0 : 1.0, dy.x < dy.y ? -1.0 : 1.0) * (1.0 - smoothstep(vec2(q.x), vec2(q.x + b.x), d)) * b.y * (1.0 - smoothstep(vec2(b.x * 0.4), vec2(b.x * 1.6), a));
                slopeS += (vec2(hsS(id + 7.7), hsS(id + 13.1)) - 0.5) * b.z * f;
              }
              gp += vec2(t1, t2) * 7.0 * step(kind, 3.5);
            }
            // grano: la textura de las fachadas (enlucido para la piedra), con su relieve
            if (uWallOn > 0.5 && uStone > 1.5) {
              float sz = pickS(uWallSize, lay).x * (kind == 2.0 ? 1.3 : 1.0);
              vec2 w = gp / sz, tuv = vec2(fract(w.x), (lay + 0.004 + fract(w.y) * 0.992) * 0.25), tx = dpx / sz * vec2(1.0, 0.248), ty = dpy / sz * vec2(1.0, 0.248);
              float lum = dot(textureGrad(uWallA, tuv, tx, ty).rgb, vec3(0.2126, 0.7152, 0.0722)) / pickS(uWallMean, lay).x;
              tone *= clamp(1.0 + (lum - 1.0) * 1.9 * gk, 0.5, 1.45);
              slopeS += (textureGrad(uWallN, tuv, tx, ty).xy * 2.0 - 1.0) * vec2(0.7, -0.7) * gk;
            }
            if (am < 0.009 && uStone > 1.5 && (kind < 2.5 || kind == 7.0)) tone *= 1.0 - 0.32 * smoothstep(0.72, 0.86, vnS(mat2(0.80, 0.60, -0.60, 0.80) * gp * 45.0 + vnS(gp * 17.0) * 2.5)) * smoothstep(0.40, 0.75, vnS(gp * 1.9 + 5.0)) * (1.0 - smoothstep(0.003, 0.009, am));   // coqueras de la caliza: poros de 1 o 2 cm, solo de cerca
          }
          // el paso del tiempo
          float n1 = vnS(p / 1.1 + seed * 53.0), n2 = vnS(p / 4.3 + seed * 19.0), smooth4 = kind == 6.0 ? 0.35 : 1.0;
          tone *= 1.0 + ((n1 - 0.5) * 0.14 + (n2 - 0.5) * 0.20) * smooth4;
          float damp = (1.0 - smoothstep(0.1, 0.9 + 1.5 * n1, vSt.z)) * vert;                          // humedad que sube del suelo
          tint *= mix(vec3(1.0), vec3(0.70, 0.67, 0.62), damp * 0.75 * smooth4);
          tone *= mix(1.0, 0.66, (1.0 - smoothstep(0.0, 0.30, vSt.z)) * vert);                          // y el rincón con la acera, en sombra
          float run = vnS(vec2(p.x * 1.9 + seed * 37.0, p.y * 0.10)) * 0.65 + vnS(vec2(p.x * 6.3, p.y * 0.22 + seed * 11.0)) * 0.35;
          tint *= mix(vec3(1.0), vec3(0.64, 0.62, 0.60), smoothstep(0.50, 0.82, run) * exp(-vSt.w * 0.26) * 0.8 * vert * smooth4 * (1.0 - smoothstep(0.12, 0.5, a.x)));   // chorretones desde la cornisa
          tone *= 1.0 - 0.22 * exp(-vSt.w * 3.2) * vert;
          if (kind < 2.5 || kind == 7.0) tint *= vec3(1.02, 0.985, 0.98);                              // la caliza, a la sombra, tira a gris cálido y no a verde
          if (kind > 9.5) {                                                                          // cristal: cada paño con su tono y un poco torcido (los reflejos se parten de uno a otro)
            float wide = step(4.5, vSk.w - vSk.z);                                                  // una cristalera se enciende por salas de tres paños; una ventana, entera
            vec2 pane = floor(p * 0.9999), room = vec2(floor(pane.x / mix(1.0, 3.0, wide)), pane.y);
            glassS = 1.0; litS = pane.y < -1.5 ? 0.0 : hsS(room + wall + 3.1); hueS = hsS(room + wall + 9.7); upS = fract(p.y * 0.9999);
            slopeS = (vec2(hsS(pane + wall + 5.3), hsS(pane + wall + 21.0)) - 0.5) * 0.035;
            tone = 0.9 + 0.2 * hueS; tint = vec3(1.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.16, 0.19, 0.21), vec3(0.34, 0.39, 0.42), wide), 0.7);
          }
          diffuseColor.rgb *= tone * tint * 1.055;                                                      // lo que quitan juntas y manchas: el muro conserva su luz media
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.06, glassS);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.85, glassS);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (glassS > 0.5 && uNight > 0.001) totalEmissiveRadiance += mix(vec3(1.0, 0.72, 0.42), vec3(0.92, 0.95, 1.0), step(0.72, hueS)) * step(0.52, litS) * (0.35 + 0.65 * upS) * (0.45 + 0.55 * fract(litS * 7.0)) * uNight * 0.75;      // dentro hay luz en unas sí y en otras no
        // de noche: focos en el suelo que lavan la pared hacia arriba (en las murallas, proyectores más separados y abiertos) y un fondo parejo de los proyectores lejanos
        float alongL = fwidth(vSt.x);
        if (uNight > 0.001 && vColor.a > 0.001) {
          float fort = floor(vSk.x + 0.5) == 2.0 ? 1.0 : 0.0, hL = max(vSt.z, 0.0), gapL = mix(4.2, 9.0, fort);
          float wL = mix(1.1, 2.6, fort) + hL * mix(0.24, 0.40, fort), dL = abs(fract(vSt.x / gapL) - 0.5) * gapL;      // ancho del haz a esa altura y distancia a su eje
          float evenL = max(smoothstep(0.30, 0.75, wL / gapL), smoothstep(0.8, 2.5, alongL));                          // arriba se juntan, y de lejos no se distinguen
          float beam = mix(exp(-dL * dL / (wL * wL)) * gapL / (wL * 1.772), 1.0, evenL) * pow(1.0 + hL * hL / mix(36.0, 120.0, fort), -0.75) * (0.35 + 0.65 * smoothstep(0.0, 1.8, hL)) * step(vSt.z, 90.0);
          float upL = dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), faceL = upL > 0.7 ? 0.12 : clamp(1.0 - 0.9 * upL, 0.25, 1.9);      // viene de abajo: resalta cornisas y juntas
          totalEmissiveRadiance += diffuseColor.rgb * mix(vec3(1.0, 0.76, 0.50), vec3(1.0, 0.66, 0.36), fort) * (beam + mix(0.20, 0.30, fort)) * faceL * vColor.a * uNight * mix(0.5, 0.75, fort);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uStone > 1.5) {
          vec3 sR = cross((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, normal);
          float sL = length(sR);
          if (sL > 0.5) { sR /= sL; normal = normalize(normal + sR * slopeS.x + cross(normal, sR) * slopeS.y); }
        }`);
  };
  return mat;
}
