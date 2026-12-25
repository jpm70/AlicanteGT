import { describe, expect, test } from 'bun:test';
import { CollisionWorld, hitsAtHeight, type BuildingCollider, type DriveMask } from './collision';
import { toLatLng, toLocal } from './geo';
import { createInitialCarState } from '../game/carPhysics';

/** Cuadrado de lado 2·r centrado en (x, z) como colisionador de altura h. */
const box = (x: number, z: number, r: number, h: number): BuildingCollider => ({ id: 0, h, p: [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r], [x - r, z - r]] });

/** Coche en (x, z) mirando al este (rumbo 90°) a 10 m/s. */
function car(x: number, z: number) {
  const ll = toLatLng(x, z);
  const s = createInitialCarState(ll.lat, ll.lng, 90);
  s.speedMps = 10;
  return s;
}

/** Tesela 0_0 con un edificio de 20 m en (100,100), un coche aparcado de 1,5 m en (200,100) y una jardinera de 1 m en (300,100). */
function world(drive: DriveMask | null = null) {
  const w = new CollisionWorld();
  w.addTile('0_0', [box(100, 100, 5, 20), box(200, 100, 1, 1.5), box(300, 100, 1, 1)], drive);
  return w;
}

describe('hitsAtHeight: obstáculos según la altura del coche', () => {
  test('a ras de suelo choca con todo', () => { expect(hitsAtHeight(1, 0)).toBe(true); expect(hitsAtHeight(20, 0)).toBe(true); });
  test('sobre un tablero a 6 m no le afecta lo bajo de debajo', () => { expect(hitsAtHeight(1.5, 6)).toBe(false); expect(hitsAtHeight(4, 6)).toBe(false); });
  test('sobre un tablero a 6 m un edificio de 20 m sí le afecta', () => expect(hitsAtHeight(20, 6)).toBe(true));
  test('al empezar la rampa (0,5 m) aún choca con una jardinera de 1 m', () => expect(hitsAtHeight(1, 0.5)).toBe(true));
  test('en un túnel (−6 m) nada de la calle de arriba', () => { expect(hitsAtHeight(1.5, -6)).toBe(false); expect(hitsAtHeight(40, -6)).toBe(false); });
  test('en una trinchera poco honda (−1 m) aún cuenta', () => expect(hitsAtHeight(1.5, -1)).toBe(true));
});

describe('resolve con altura', () => {
  test('a ras de suelo, el coche aparcado lo frena y lo saca', () => {
    const s = car(200, 100);
    expect(world().resolve(s, 0)).toBeGreaterThan(0);
    const p = toLocal(s.lat, s.lng);
    expect(Math.hypot(p.x - 200, p.z - 100)).toBeGreaterThan(1.5);
  });

  test('por un puente a 6 m pasa por encima del coche aparcado y de la jardinera sin tocarlos', () => {
    for (const x of [200, 300]) {
      const s = car(x, 100), before = toLocal(s.lat, s.lng);
      expect(world().resolve(s, 6)).toBe(0);
      const p = toLocal(s.lat, s.lng);
      expect(p.x).toBeCloseTo(before.x, 6);
      expect(s.speedMps).toBe(10);
    }
  });

  test('en un túnel pasa por debajo hasta de un edificio', () => {
    const s = car(100, 100);
    expect(world().resolve(s, -6)).toBe(0);
    expect(s.speedMps).toBe(10);
  });

  test('a 6 m de altura el edificio de 20 m sigue siendo una pared', () => {
    expect(world().resolve(car(100, 100), 6)).toBeGreaterThan(0);
  });

  test('sobre un tablero no se aplica la máscara de calzada del suelo (que bajo el puente puede ser un parque)', () => {
    // máscara de 0_0 en celdas de 5 m: conducible para x < 505 y no conducible a partir de ahí (bajo el puente)
    const nx = 200, nz = 200, by = new Uint8Array((nx * nz) / 8);
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix <= 100; ix++) { const k = iz * nx + ix; by[k >> 3] |= 1 << (7 - (k & 7)); }
    let bin = '';
    for (const v of by) bin += String.fromCharCode(v);
    const dm: DriveMask = { x0: 0, z0: 0, cell: 5, nx, nz, bits: btoa(bin) };
    const w = world(dm);
    const s = car(500, 500);
    w.resolve(s, 6);                                        // primer fotograma: fija la posición de referencia
    const ll = toLatLng(505, 500); s.lat = ll.lat; s.lng = ll.lng;
    expect(w.resolve(s, 6)).toBe(0);
    expect(toLocal(s.lat, s.lng).x).toBeCloseTo(505, 6);
    // a ras de suelo la misma máscara sí lo retiene
    const g = world(dm), t = car(500, 500);
    g.resolve(t, 0);
    const l2 = toLatLng(505, 500); t.lat = l2.lat; t.lng = l2.lng;
    expect(g.resolve(t, 0)).toBeGreaterThan(0);
  });
});

describe('patrullas y borde de la calzada', () => {
  /** Calzada solo en x < 505 (celdas de 5 m), sin edificios. */
  function road() {
    const nx = 200, nz = 200, by = new Uint8Array((nx * nz) / 8);
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix <= 100; ix++) { const k = iz * nx + ix; by[k >> 3] |= 1 << (7 - (k & 7)); }
    const w = new CollisionWorld();
    w.addTile('0_0', [], { x0: 0, z0: 0, cell: 5, nx, nz, bits: btoa(String.fromCharCode(...by)) });
    return w;
  }
  /** 4 s empujando al jugador hacia el este contra el borde, con (o sin) una patrulla quieta en (copX, copZ). Devuelve la x final. */
  function push(cop: [number, number] | null) {
    const w = road(), s = car(495, 500), c = cop && car(cop[0], cop[1]);
    for (let i = 0; i < 240; i++) {
      const l = toLocal(s.lat, s.lng), ll = toLatLng(l.x + 0.25, l.z);
      s.lat = ll.lat; s.lng = ll.lng; s.speedMps = 15;
      w.resolve(s, 0);
      if (c) w.resolve(c, 0, false);
    }
    return toLocal(s.lat, s.lng);
  }
  test('sin patrulla, el borde retiene al jugador', () => expect(push(null).x).toBeLessThan(505));
  test('con una patrulla a 60 m, también (antes lo atravesaba)', () => expect(push([495, 440]).x).toBeCloseTo(push(null).x, 6));
  test('con una patrulla a 8 m no salta hasta ella', () => expect(push([495, 492]).z).toBeCloseTo(500, 6));
});

describe('walls: lo que corta el paso a quien va andando', () => {
  const at = (id: number, h: number, x: number): BuildingCollider => ({ ...box(x, 50, 2, h), id });
  test('dice a cuántos metros se entra y se sale de edificios y muros, y si ya se está dentro', () => {
    const w = new CollisionWorld(); w.addTile('0_0', [at(7, 20, 20), at(0, 1, 60)], null);
    expect(w.walls(10, 50, 80, 50).map((v) => +v.toFixed(6))).toEqual([8, 12, 48, 52]); expect(w.walls(10, 40, 80, 40)).toEqual([]); expect(w.walls(20, 50, 20.01, 50).length).toBe(2); expect(w.walls(30, 50, 40, 50)).toEqual([]);
    w.removeTile('0_0'); expect(w.walls(10, 50, 80, 50)).toEqual([]);
  });
  test('no cuentan los coches aparcados, el mar ni lo que se rodea: troncos y mobiliario', () => {
    const w = new CollisionWorld(), trunk = { ...box(50, 50, 0.4, 4), id: 0 }; w.addTile('0_0', [at(0, 1.5, 20), at(-1, 0, 30), at(-7, 1.5, 40), trunk], null);
    expect(w.walls(10, 50, 80, 50)).toEqual([]);
  });
});
