import type { PalmKind } from './palmtrees';

/**
 * Qué palmera hay en cada sitio y cuánto mide. Los datos de la ciudad dicen dónde hay una palmera, pero no de cuál, y en Alicante cada calle suele llevar una sola especie
 * plantada a la vez. Las que no están en la tabla KNOWN llevan la que les toque a suertes, siempre la misma para toda la calle.
 */
type Street = [name: string, line: number[][]];
type Entry = [kind: PalmKind, low: number, high: number];

const KNOWN: Record<string, Entry> = {
  // vistas en fotos
  'Paseo de la Explanada de España': ['date', 8, 12], 'Avenida Alfonso El Sabio': ['date', 8, 12], 'Avenida de la Estación': ['date', 5, 7.5], 'Plaza Puerta del Mar': ['date', 8, 12],
  'Plaza de España': ['date', 11.5, 14.5], 'Calle San Vicente': ['date', 11.5, 15.5], 'Plaza de los Luceros': ['date', 8, 11], 'Calle Canalejas': ['date', 8, 12],
  'Paseo de los Mártires de la Libertad': ['fan', 7, 10], 'Paseo del Puerto': ['fan', 7, 10], 'Paseo del Almirante Julio Guillén Tato': ['fan', 7.5, 11], 'Avenida de Loring': ['fan', 11, 15],
  // con la especie puesta en OpenStreetMap: el Postiguet, el Garbinet y San Gabriel
  'Paseo de Gómiz': ['canary', 5.4, 8], 'Calle Jovellanos': ['canary', 5.4, 8], 'Avenida Juan Bautista Lafora': ['canary', 5.6, 8.5], 'Calle Virgen del Socorro': ['canary', 5.4, 8],
  'Calle Maestro Alonso': ['canary', 5.2, 7.5], 'Calle Doctor Buades': ['canary', 5.2, 7.5],
  // sin comprobar: como la avenida con la que se juntan y, en la playa de San Juan, washingtonias
  'Avenida de Federico Soto': ['date', 8, 11.5], 'Avenida Doctor Gadea': ['date', 8.5, 12], 'Plaza de Gabriel Miró': ['date', 9, 12],
  'Avenida de Elche': ['fan', 11, 15], 'Avenida Perfecto Palacio de la Fuente': ['fan', 10, 14],
  'Avenida de Niza': ['fan', 7.5, 11.5], 'Avenida Costa Blanca': ['fan', 8, 12.5], 'Avenida de las Naciones': ['fan', 8, 12.5],
};
/** Sitios sin calle con nombre: centro (x, z), radio y qué hay. */
const PLACES: [x: number, z: number, r: number, what: Entry][] = [[190, 90, 200, ['fan', 7, 10]], [-200, -2330, 130, ['canary', 5.2, 7.5]]];
/** Alto (m) de cada especie donde no se sabe. */
const RANGE: Record<PalmKind, [number, number]> = { date: [5.5, 12.5], canary: [5, 8.5], fan: [8, 14] };

const text = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const spot = (x: number, z: number) => { const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return v - Math.floor(v); };
/** Media ciudad de datileras, un tercio de washingtonias y el resto canarias. */
function guess(key: string): Entry { const u = text(key), kind: PalmKind = u < 0.50 ? 'date' : u < 0.82 ? 'fan' : 'canary', [a, b] = RANGE[kind], mid = a + (b - a) * (0.14 + 0.72 * text(`${key}·`)); return [kind, mid * 0.88, mid * 1.12]; }

const REACH = 22;
/** Una palmera de los datos: x, z, 1 y, si ya se sabe que es una datilera alta de alineación (la calle San Vicente), otro 1. */
type Palm = readonly [x: number, z: number, one: number, date?: number, ...rest: unknown[]];
/** Especie y alto de cada palmera: los de la calle con nombre más cercana. */
export function palmKinds(palms: readonly Palm[], streets: readonly Street[]): { kind: PalmKind; h: number }[] {
  const best = palms.map(() => REACH * REACH), name = palms.map(() => '');
  for (const [n, line] of streets) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    palms.forEach(([x, z], k) => {
      if (x < x0 - REACH || x > x1 + REACH || z < z0 - REACH || z > z1 + REACH) return;
      for (let i = 0; i + 1 < line.length; i++) {
        const [ax, az] = line[i], dx = line[i + 1][0] - ax, dz = line[i + 1][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), d = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
        if (d < best[k]) { best[k] = d; name[k] = n; }
      }
    });
  }
  const known = new Map<string, Entry>();
  return palms.map(([x, z, , date], k) => {
    const key = date ? 'Calle San Vicente' : inExplanada(x, z) ? 'Paseo de la Explanada de España' : name[k] || `${Math.floor(x / 60)},${Math.floor(z / 60)}`;
    let e = known.get(key) ?? KNOWN[key] ?? (name[k] ? undefined : PLACES.find(([a, b, r]) => Math.hypot(x - a, z - b) < r)?.[3]);
    if (!e) known.set(key, e = guess(key));
    return { kind: e[0], h: e[1] + (e[2] - e[1]) * spot(x * 1.7, z * 2.3) };
  });
}

// ---------------------------------------------------------------- La Explanada

/** Eje de la Explanada: esquina de la que sale (la de la avenida de Canalejas, lado de los edificios), dirección y largo. `s` va a lo largo y `o` hacia el mar. */
const E = { x: -352, z: 120, ux: 0.88794, uz: -0.45979, len: 537 };
const along = (x: number, z: number): [s: number, o: number] => [(x - E.x) * E.ux + (z - E.z) * E.uz, (x - E.x) * -E.uz + (z - E.z) * E.ux];
export const onExplanada = (s: number, o: number): [x: number, z: number] => [E.x + s * E.ux - o * E.uz, E.z + s * E.uz + o * E.ux];
const inExplanada = (x: number, z: number) => { const [s, o] = along(x, z); return s > -4 && s < E.len + 6 && o > -1.6 && o < 21.6; };
/** Fila de fuera del lado del mar: el mosaico se ensancha hacia la Puerta del Mar. */
const SEA = [[4, 15.2], [16, 15.0], [28, 16.4], [150, 16.8], [300, 17.3], [360, 17.8], [400, 18.4], [470, 19.3], [E.len, 20.4]];
const seaRow = (s: number) => { for (let i = 1; i < SEA.length; i++) if (s <= SEA[i][0]) { const [a, b] = SEA[i - 1], [c, d] = SEA[i]; return b + ((d - b) * (s - a)) / (c - a); } return 20.4; };
/** Entrantes del mosaico por el lado del mar (de s a s, hasta dónde llega) y lo que hay plantado dentro (los dos quioscos y la Concha: s, o, radio libre). */
const BITES = [[154.5, 183, 12.1], [474.5, 524, 12.1]], ROUND = [[160, 3.8, 4.8], [380.3, 4.1, 4.8], [212.4, 17, 8.6]];
const STEP = 5.9, GAP = 4.9;

/** Las cuatro filas de la Explanada: dos a cada lado del pasillo central. */
export function explanadaRows(): [x: number, z: number][] {
  const out: [number, number][] = [];
  for (let s = 5; s < E.len; s += STEP) for (const row of [0, 1, 2, 3]) {
    const bite = BITES.find(([a, b]) => s > a && s < b); if (row === 3 && bite) continue;
    const o = row < 2 ? 0.7 + GAP * row : row === 2 ? Math.min(seaRow(s) - GAP, bite?.[2] ?? 99) : seaRow(s), q = s + 0.3 * (spot(s, row) - 0.5);
    if (ROUND.every(([a, b, r]) => Math.hypot(q - a, o - b) > r)) out.push(onExplanada(q, o));
  }
  return out;
}

/** Los datos traen las palmeras de la Explanada pegadas al borde del mosaico, una cada 3 m; aquí se cambian por sus cuatro filas, con sus choques. `x0`, `z0` y `size`: la tesela. */
export function plantExplanada(col: { trees?: number[][]; lamps?: number[][]; obstacles?: { id: number; h: number; p: [number, number][] }[] }, x0: number, z0: number, size: number): void {
  const old = (col.trees ?? []).filter((t) => t[2] === 1 && !t[3] && inExplanada(t[0], t[1])); if (!old.length) return;
  const gone = new Set(old), mean = (p: [number, number][], k: 0 | 1) => p.reduce((s, q) => s + q[k], 0) / p.length, free = (x: number, z: number) => (col.lamps ?? []).every((l) => Math.hypot(l[0] - x, l[1] - z) > 1.1);
  const rows = explanadaRows().filter(([x, z]) => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size).map(([x, z]) => { const d = [0, 1.3, -1.3].find((k) => free(x + k * E.ux, z + k * E.uz)) ?? 0; return [x + d * E.ux, z + d * E.uz]; });      // la que cae sobre una farola se corre un poco
  col.trees = [...col.trees!.filter((t) => !gone.has(t)), ...rows.map(([x, z]) => [x, z, 1])];
  col.obstacles = [...(col.obstacles ?? []).filter((o) => {
    if (o.id !== 0 || o.h !== 4) return true;
    const x = mean(o.p, 0), z = mean(o.p, 1); return !inExplanada(x, z) || !old.some((t) => Math.hypot(t[0] - x, t[1] - z) < 0.3);
  }), ...rows.map(([x, z]) => ({ id: 0, h: 4, p: Array.from({ length: 9 }, (_, i) => [x + Math.sin((i * Math.PI) / 4) * 0.4, z + Math.cos((i * Math.PI) / 4) * 0.4] as [number, number]) }))];
}
