import { describe, expect, test } from 'bun:test';
import { DeckIndex, type DeckLine, wayOnDeck } from './decks';

/** Índice con unos tableros de prueba (todos en la tesela «t»). */
function idx(...decks: DeckLine[]): DeckIndex {
  const d = new DeckIndex();
  d.register('t', decks);
  return d;
}

/** Altura sobre el terreno de una polilínea [x, z=0, o] en la x dada (interpolación lineal). */
function oAt(p: [number, number, number][], x: number): number {
  for (let i = 0; i < p.length - 1; i++) if (x >= p[i][0] && x <= p[i + 1][0]) return p[i][2] + ((p[i + 1][2] - p[i][2]) * (x - p[i][0])) / (p[i + 1][0] - p[i][0]);
  return 0;
}

/** Recorre el eje x de 0 a xMax a pasos de `step` m (como el coche fotograma a fotograma) y devuelve la mayor diferencia con el tablero y el mayor salto entre pasos. */
function drive(d: DeckIndex, p: [number, number, number][], xMax: number, base = 0, step = 0.5) {
  let y = base, maxErr = 0, maxJump = 0;
  for (let x = 0; x <= xMax + 1e-9; x += step) {
    const ny = d.groundY(x, 0, base, y);
    maxErr = Math.max(maxErr, Math.abs(ny - (base + oAt(p, x))));
    maxJump = Math.max(maxJump, Math.abs(ny - y));
    y = ny;
  }
  return { maxErr, maxJump };
}

// puente: rampa de subida (15 %), tablero a 6 m y rampa de bajada; 10 m de ancho
const BRIDGE: [number, number, number][] = [[0, 0, 0], [40, 0, 6], [120, 0, 6], [160, 0, 0]];
// túnel: bajada a 6 m bajo la calle, tramo cubierto y subida
const TUNNEL: [number, number, number][] = [[0, 0, 0], [40, 0, -6], [120, 0, -6], [160, 0, 0]];
// rampa empinada (30 %) en tramos cortos: el caso del pretil de la segunda rampa de Jovellanos (#195)
const STEEP: [number, number, number][] = [[0, 0, 0], [10, 0, 3], [20, 0, 6], [30, 0, 9], [40, 0, 9]];

describe('groundY: el coche sigue rampas y tableros', () => {
  test('sin tableros, la altura es la del terreno', () => {
    expect(new DeckIndex().groundY(10, 10, 12.5, 12.5)).toBe(12.5);
  });

  test('sube la rampa, cruza el puente y baja sin escalones', () => {
    const { maxErr, maxJump } = drive(idx({ w: 10, p: BRIDGE }), BRIDGE, 160);
    expect(maxErr).toBeLessThan(1e-6);
    expect(maxJump).toBeLessThan(0.08);                       // 15 % de pendiente × 0,5 m = 0,075 m por paso
  });

  test('baja al túnel y vuelve a subir (con el terreno a 12 m de cota)', () => {
    const { maxErr } = drive(idx({ w: 10, p: TUNNEL }), TUNNEL, 160, 12);
    expect(maxErr).toBeLessThan(1e-6);
  });

  test('rampa empinada en tramos cortos: tras cada vértice sigue el tramo nuevo, no se queda en la cota del vértice (#195)', () => {
    const d = idx({ w: 8, p: STEEP });
    const { maxErr } = drive(d, STEEP, 40);
    expect(maxErr).toBeLessThan(1e-6);
    // justo pasado el vértice (10, 3): el remate del tramo anterior (3,0) está más cerca de la altura previa que el tramo bueno (3,12)
    expect(d.groundY(10.4, 0, 0, 3.0)).toBeCloseTo(3.12, 6);
  });

  test('por la calle de debajo del puente sigue a ras de suelo', () => {
    expect(idx({ w: 10, p: BRIDGE }).groundY(80, 0, 0, 0)).toBe(0);
  });

  test('por la calle de encima del túnel sigue a ras de suelo', () => {
    expect(idx({ w: 10, p: TUNNEL }).groundY(80, 0, 0, 0)).toBe(0);
  });

  test('fuera del ancho del tablero no hay tablero', () => {
    const d = idx({ w: 10, p: BRIDGE });
    expect(d.groundY(80, 5.2, 0, 6)).toBe(6);                 // medio ancho 5 m + 0,3 de margen
    expect(d.groundY(80, 5.5, 0, 6)).toBe(0);
  });

  test('dos tableros a distinta altura en el mismo sitio: elige el que está a la altura del coche', () => {
    const d = idx({ w: 10, p: [[0, 0, 6], [60, 0, 6]] }, { w: 10, p: [[0, 0, 1], [60, 0, 1]] });
    expect(d.groundY(30, 0, 0, 5.8)).toBe(6);
    expect(d.groundY(30, 0, 0, 1.2)).toBe(1);
  });

  test('más allá del final de un tablero elevado (estribo) usa el remate si no hay otro tramo', () => {
    expect(idx({ w: 10, p: [[0, 0, 6], [50, 0, 6]] }).groundY(51, 0, 0, 6)).toBe(6);
  });

  test('al aparecer (snap) se sube al puente, pero nunca aparece dentro de un túnel', () => {
    expect(idx({ w: 10, p: BRIDGE }).groundY(80, 0, 0, -100, true)).toBe(6);
    expect(idx({ w: 10, p: TUNNEL }).groundY(80, 0, 0, -100, true)).toBe(0);
  });

  test('se ignoran las rampas de garaje y las pasarelas peatonales', () => {
    expect(idx({ w: 4, p: [[0, 0, 0], [20, 0, -2]] }).groundY(18, 0, 0, -1.6)).toBe(0);
    expect(idx({ w: 3, p: [[0, 0, 0], [20, 0, 5]] }).groundY(18, 0, 0, 4.4)).toBe(0);
  });

  test('al descargar la tesela desaparecen sus tableros', () => {
    const d = idx({ w: 10, p: BRIDGE });
    d.unregister('t');
    expect(d.cells.size).toBe(0);
    expect(d.groundY(80, 0, 0, 6)).toBe(0);
  });
});

describe('trafficOff: los coches del tráfico sobre los tableros', () => {
  const d = idx({ w: 10, p: BRIDGE });
  test('circulando a lo largo del puente, van sobre el tablero', () => expect(d.trafficOff(80, 0, 1, 0)).toBeCloseTo(6.04, 6));
  test('cruzando por debajo (perpendicular), van por la calle', () => expect(d.trafficOff(80, 0, 0, 1)).toBe(0));
  test('cerca del borde (fuera del ancho útil) no cuentan', () => expect(d.trafficOff(80, 4.5, 1, 0)).toBe(0));
  test('en el arranque de la rampa (a menos de 15 cm) no cuentan', () => expect(d.trafficOff(0.5, 0, 1, 0)).toBe(0));
  test('nunca dentro de un túnel', () => expect(idx({ w: 10, p: TUNNEL }).trafficOff(80, 0, 1, 0)).toBe(0));
  test('más allá del final de un tablero elevado, el remate', () => expect(idx({ w: 10, p: [[0, 0, 6], [50, 0, 6]] }).trafficOff(51, 0, 1, 0)).toBeCloseTo(6.04, 6));
});

describe('wayOnDeck: qué vías del tráfico van sobre el tablero', () => {
  const d = idx({ w: 10, p: BRIDGE });
  const off = d.trafficOff.bind(d);
  test('la vía del propio puente, sí', () => expect(wayOnDeck([[0, 0], [160, 0]], off)).toBe(true));
  test('una calle paralela a 3 m del eje que solo coincide con el puente en un tramo, no (el autobús de Jovellanos)', () =>
    expect(wayOnDeck([[-60, 3], [70, 3], [90, 30]], off)).toBe(false));
  test('una calle que cruza por debajo, no', () => expect(wayOnDeck([[80, -60], [80, 60]], off)).toBe(false));
});

describe('clampPush: pretiles del puente', () => {
  const d = idx({ w: 10, p: BRIDGE });                        // medio ancho 5,3 → ancho útil hasta 5,3 − 0,3 − 1,05 = 3,95 m del eje
  test('en el centro del tablero no empuja', () => expect(d.clampPush(80, 0, 0, 6)).toBeNull());
  test('pasado el ancho útil lo devuelve hacia dentro, con la normal hacia fuera', () => {
    const r = d.clampPush(80, 4.5, 0, 6)!;
    expect(r.push).toBeCloseTo(0.55, 6);
    expect(r.nx).toBeCloseTo(0, 6);
    expect(r.nz).toBeCloseTo(1, 6);
  });
  test('por la calle de debajo no hay pretil', () => expect(d.clampPush(80, 4.5, 0, 0)).toBeNull());
  test('al pie de la rampa (menos de 0,6 m de altura) no hay pretil', () => expect(d.clampPush(3, 4.5, 0, 0.45)).toBeNull());
});

describe('openCut: hueco de las trincheras abiertas (peatones)', () => {
  const d = new DeckIndex();
  d.register('t', [{ w: 8, p: TUNNEL }, { w: 8, p: BRIDGE.map(([x, z, o]) => [x, z + 300, o] as [number, number, number]) }]);
  test('en la trinchera abierta (bajando, a −3 m) es hueco', () => expect(d.openCut(20, 0)).toBe(true));
  test('en el tramo cubierto (−6 m) el suelo sigue encima', () => expect(d.openCut(80, 0)).toBe(false));
  test('en la boca, a ras de suelo, no', () => expect(d.openCut(1, 0)).toBe(false));
  test('junto a la trinchera, en la acera, no', () => expect(d.openCut(20, 6)).toBe(false));
  test('sobre un puente no es hueco', () => expect(d.openCut(80, 300)).toBe(false));
});
