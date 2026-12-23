import type { DeckEdge, DeckLine } from './decks';

/**
 * Los dos únicos sitios de la ciudad donde los datos de puentes y túneles no valen tal cual (una prueba recorre todos los demás). Se corrigen a mano y la malla de la
 * tesela se mueve a juego (`shiftDecks` y `endSkirts`), como con los puentes de doble calzada.
 */

type Hf = (x: number, z: number) => number;
type Point = [number, number, number];

/** Identifica un tablero entre los de la tesela y los de decks.json. */
export const deckKey = (d: DeckLine) => `${d.w},${d.p.length},${d.p[0][0]},${d.p[0][1]}`;

/** Aparcamiento de Plaza Mar 2: cota (m) del nivel 2, y las direcciones con que llega y sale la rampa de salida en la esquina del edificio (1044.1, −1287.2). */
const LEVEL_2 = 41.9, CORNER = joint([1045.5, -1284.5], [1044.1, -1287.2], [1042, -1289.4]);

const FIXES: Record<string, (d: DeckLine, hf: Hf) => Pick<DeckLine, 'p' | 'edges' | 'pillar'>> = {
  // Paso inferior del Camí de Sant Vicent al Palamó: al salir de debajo de la autovía gira 112° en 3 m. El muro de dentro se doblaba y tapaba medio carril, y en ese punto
  // se juntaban tramos a distinta cota. Los dos muros acaban ahora en su esquina, la curva es casi llana y la rampa sube después, al 11 %.
  '6.2,47,-1569.3,-4152.2': (d) => ({
    p: d.p.map(([x, z, o], k): Point => [x, z, k < 18 ? o : k < 27 ? -6.6 + (0.95 * (k - 17)) / 9 : [-5.64, -5.61, -5.55, -5.3][k - 27] ?? (-5.3 * (46 - k)) / 16]),
    edges: [26, 27, 28, 29].map((k) => ({ k, side: -1, ...cross(d.p[24], d.p[26], d.p[30], d.p[32], -1) })),
  }),
  // Salida del aparcamiento de Plaza Mar 2: del nivel 2, en la fachada, pasa por encima de la rampa de entrada. Estaba a ras de calle y las dos se atravesaban.
  '4.2,11,1025.1,-1269.3': (d, hf) => ({
    p: d.p.map(([x, z]): Point => [x, z, LEVEL_2 - hf(x, z)]),
    edges: CORNER.map((e) => ({ k: 10, ...e })),
    pillar: { x: 1038.4, z: -1274.9, tx: 1044.05, tz: -1278.1, size: 0.5 },                      // el suyo caía en mitad de la rampa de entrada
  }),
  // y por aquí baja hasta la calle, sin volver a subir
  '4.2,22,1044.1,-1287.2': (d, hf) => {
    const n = d.p.length - 1, [ex, ez, eo] = d.p[n], end = hf(ex, ez) + eo;
    return { p: d.p.map(([x, z], k): Point => [x, z, LEVEL_2 + ((end - LEVEL_2) * k) / n - hf(x, z)]), edges: CORNER.map((e) => ({ k: 0, ...e })) };
  },
};

/** Donde se cortan los bordes de un lado de dos tramos rectos (a→b y c→d): a h m del eje, (x + mx·h, z + mz·h). */
function cross(a: number[], b: number[], c: number[], d: number[], side: 1 | -1): Omit<DeckEdge, 'k' | 'side'> {
  const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(d[0] - c[0], d[1] - c[1]), ux = (b[0] - a[0]) / l1, uz = (b[1] - a[1]) / l1, vx = (d[0] - c[0]) / l2, vz = (d[1] - c[1]) / l2, det = ux * vz - uz * vx;
  const at = (h: number) => {
    const ax = a[0] - uz * side * h, az = a[1] + ux * side * h, t = ((c[0] - vz * side * h - ax) * vz - (c[1] + vx * side * h - az) * vx) / det;
    return [ax + ux * t, az + uz * t];
  };
  const [x, z] = at(0), [x1, z1] = at(1);
  return { x, z, mx: x1 - x, mz: z1 - z };
}

/** Los dos bordes del corte común entre un tramo que llega a `b` desde `a` y otro que sigue hasta `c`. */
function joint(a: number[], b: number[], c: number[]): Omit<DeckEdge, 'k'>[] {
  return ([-1, 1] as const).map((side) => ({ side, ...cross(a, b, b, c, side) }));
}

/** Los tableros, con esos sitios corregidos; en `o0`, las alturas con las que se dibujó la tesela. */
export const fixDecks = (decks: DeckLine[], hf: Hf): DeckLine[] => decks.map((d) => { const f = FIXES[deckKey(d)]; return f ? { ...d, ...f(d, hf), o0: d.o0 ?? d.p.map((q) => q[2]) } : d; });

/** Para la prueba: los tableros que se corrigen. */
export const FIXED = Object.keys(FIXES);
