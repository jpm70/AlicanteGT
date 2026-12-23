import { describe, expect, test } from 'bun:test';
import { DeckIndex, type DeckLine, rampYield, wayOnDeck } from './decks';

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
  test('por la calle de al lado de la rampa (fuera del tablero, a ras de calle) no hay pretil', () => {
    expect(d.clampPush(6, 7.5, 0, 0)).toBeNull();                                  // rampa a +0,9 m, coche 2,2 m fuera de su huella
  });
  test('si se ha salido del tablero a su cota, el pretil lo devuelve dentro', () => {
    const r = d.clampPush(6, 7.5, 0, 0.9)!;
    expect(r.push).toBeCloseTo(7.5 - 3.95, 6);
    expect(r.nz).toBeCloseTo(1, 6);
  });
});

describe('openCut: hueco de las trincheras abiertas (peatones)', () => {
  const d = new DeckIndex();
  d.register('t', [{ w: 8, p: TUNNEL }, { w: 8, p: BRIDGE.map(([x, z, o]) => [x, z + 300, o] as [number, number, number]) }]);
  test('en la trinchera abierta (bajando, a −3 m) es hueco', () => expect(d.openCut(20, 0)).toBe(true));
  test('en el tramo cubierto (−6 m) el suelo sigue encima', () => expect(d.openCut(80, 0)).toBe(false));
  test('en la boca, a ras de suelo, no', () => expect(d.openCut(1, 0)).toBe(false));
  test('junto a la trinchera, en la acera, no', () => expect(d.openCut(20, 6)).toBe(false));
  test('por la parte baja de la rampa de un puente no se anda; por debajo del puente, sí', () => { expect(d.noWalk(8, 300)).toBe(true); expect(d.noWalk(80, 300)).toBe(false); expect(d.noWalk(8, 306)).toBe(false); expect(d.noWalk(20, 0)).toBe(true); });
  test('sobre un puente no es hueco', () => expect(d.openCut(80, 300)).toBe(false));
});

describe('betweenWalls: por dónde cabe la cámara del modo foto dentro de un túnel', () => {
  const d = new DeckIndex();
  d.register('t', [{ w: 8, p: TUNNEL }, { w: 8, p: TUNNEL.map(([x, z, o]) => [x, z + 8.4, o] as [number, number, number]) }, { w: 8, p: BRIDGE.map(([x, z, o]) => [x, z + 300, o] as [number, number, number]) }]);
  test('entre los muros sí, cubierto o en la rampa', () => { expect(d.betweenWalls(80, 0)).toBe(true); expect(d.betweenWalls(80, 3.5, 0.25)).toBe(true); expect(d.betweenWalls(20, -3)).toBe(true); });
  test('el muro empieza a medio ancho, y se le puede pedir holgura', () => { expect(d.betweenWalls(80, -4.1)).toBe(false); expect(d.betweenWalls(80, -3.9)).toBe(true); expect(d.betweenWalls(80, -3.9, 0.25)).toBe(false); });
  test('entre dos túneles gemelos hay pared aunque estén casi pegados', () => expect(d.betweenWalls(80, 4.2)).toBe(false));
  test('un puente no tiene muros', () => expect(d.betweenWalls(80, 300)).toBe(false));
});

describe('túneles: el coche de la calle no cae a la trinchera y el del túnel no salta a la calle', () => {
  const d = idx({ w: 10, p: TUNNEL });                        // baja al 15 %: −0,3 m a 2 m de la boca, −3 m a 20 m, cubierto (−5,6) a 37,3 m
  test('entrando de lado a la trinchera desde la calle, sigue a ras de suelo', () => {
    let y = 0;
    for (let z = 12; z >= 0; z -= 0.5) y = d.groundY(20, z, 0, y, false, 20, z + 0.5);
    expect(y).toBe(0);
  });
  test('rozando la boca desde un carril lateral (centro del coche a 5 m del eje, en el borde de la rampa), no baja', () => {
    let y = 0, min = 0;
    for (let x = -10; x <= 30; x += 0.5) { y = d.groundY(x, 5, 0, y, false, x - 0.5, 5); min = Math.min(min, y); }
    expect(min).toBe(0);
  });
  test('por el carril de la rampa (a 3 m del eje) sí baja', () => {
    let y = 0;
    for (let x = -10; x <= 20; x += 0.5) y = d.groundY(x, 3, 0, y, false, x - 0.5, 3);
    expect(y).toBeCloseTo(-3, 6);
  });
  test('un fotograma largo en la boca: si venía por la rampa desde la boca, entra igual; si llega de lado, no', () => {
    expect(d.groundY(4, 0, 0, 0, false, -2, 0)).toBeCloseTo(-0.6, 6);
    expect(d.groundY(4, 2, 0, 0, false, 4, 8)).toBe(0);
  });
  test('un fotograma largo dentro del túnel (pasos de 8 m por la rampa de salida): sigue en el túnel, no salta a la calle', () => {
    let y = -6;
    for (let x = 104; x <= 160; x += 8) { y = d.groundY(x, 0, 0, y, false, x - 8, 0); expect(y).toBeCloseTo(-Math.min(6, (160 - x) * 0.15), 6); }
  });
  test('pretil: el coche de la calle junto a la trinchera abierta es empujado hacia fuera', () => {
    const r = d.trenchPush(20, 5.5, 0, 0)!;                  // límite: medio ancho 5 + pretil 0,5 + medio coche 1,05 = 6,55 m del eje
    expect(r.dz).toBeCloseTo(1.05, 6);
    expect(r.nz).toBeCloseTo(1, 6);
  });
  test('pretil: no en la boca, ni para el coche que va por la rampa, ni en el tramo cubierto', () => {
    expect(d.trenchPush(1, 5.5, 0, 0)).toBeNull();
    expect(d.trenchPush(20, 3, 0, -3)).toBeNull();
    expect(d.trenchPush(80, 3, 0, 0)).toBeNull();
  });
  test('pretil en la boca del tramo cubierto: el que viene por encima del túnel vuelve hacia lo cubierto', () => {
    const r = d.trenchPush(37, 0, 0, 0)!;                     // a 0,3 m de donde se cubre (37,3)
    expect(r.nx).toBeCloseTo(1, 6);
    expect(r.dx).toBeCloseTo(0.3 + 1.05 + 0.5, 1);
  });
});

describe('trenchPush: el coche que cruza por un puente sobre una trinchera', () => {
  // Av. Pintor Pérez Gil (5247,−3852): el puente pasa a ~3-5 m por encima del paso inferior abierto de la calle Fotógrafo Francisco Cano.
  // El pretil de la trinchera empujaba también al coche del puente y lo dejaba clavado.
  const d = idx({ w: 8.5, p: [[-40, 0, 0], [-20, 0, 4], [20, 0, 4], [40, 0, 0]] }, { w: 6.2, p: [[0, -30, 0], [0, -10, -1.5], [0, 10, -1.5], [0, 30, 0]] });
  test('sobre el tablero del puente no hay pretil de la trinchera de abajo', () => {
    for (let x = -12; x <= 12; x += 1) expect(d.trenchPush(x, 0.5, 0, 4)).toBeNull();
  });
  test('a ras de calle, junto a la trinchera, el pretil sigue', () => {
    expect(d.trenchPush(3, -8, 0, 0)).not.toBeNull();
  });
});

describe('rampAside: la calle de servicio que se incorpora al pie de la rampa', () => {
  const d = idx({ w: 8, p: [[0, 0, 0], [40, 0, 4], [80, 0, 6], [120, 0, 6]] });                      // medio ancho 4,3
  const at = (x: number, z: number, fx = 1, fz = 0) => d.rampAside(x, z, fx, fz);
  test('el coche que iría por dentro de la rampa pasa por su costado, por el lado del que venía', () => {
    expect(2 + at(20, 2)!.dz).toBeCloseTo(5.35, 5); expect(-2 + at(20, -2, -1, 0)!.dz).toBeCloseTo(-5.35, 5); expect(at(20, 2)!.dx).toBeCloseTo(0, 6);
  });
  test('al pie no se mueve, y entre medias no da saltos', () => {
    expect(at(0.5, 2)).toBeNull();
    let prev = 2;
    for (let x = 0.25; x <= 30; x += 0.25) { const z = 2 + (at(x, 2)?.dz ?? 0); expect(Math.abs(z - prev)).toBeLessThan(0.3); prev = z; }
  });
  test('no toca a quien ya va por fuera, cruza por debajo o pasa bajo la parte alta', () => {
    expect(at(20, 6)).toBeNull(); expect(at(20, 2, 0, 1)).toBeNull(); expect(at(100, 2)).toBeNull();
  });
  test('al incorporarse cede el paso a quien baja por el puente, y solo a él', () => {
    const r = at(20, 2, -1, 0)!, y = (px: number, pz: number, v = 20, hx = -1) => rampYield(r, 20, 5.35, px, pz, hx, 0, v);
    expect(r.down).toBe(true); expect(y(50, 0)).toBe(true);
    expect(y(50, 5.35)).toBe(false);                                              // viene detrás por la misma calle
    expect(y(10, 0)).toBe(false); expect(y(50, 0, 1)).toBe(false); expect(y(150, 0)).toBe(false);      // ya pasó, está parado, está lejos
    const up = at(20, 2)!; expect(up.down).toBe(false); expect(rampYield(up, 20, 5.35, 50, 0, -1, 0, 20)).toBe(false);
    const foot = at(3, 2, -1, 0)!; expect(rampYield(foot, 3, 3, 30, 0, -1, 0, 20)).toBe(false);          // ya está entrando: no se queda en medio
  });
});
