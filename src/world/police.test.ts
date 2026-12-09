import { describe, expect, test } from 'bun:test';
import { copRams, ramStep, RAM_COOLDOWN } from './police';

describe('policía con alturas (embestida)', () => {
  test('a la misma cota y a 2 m, embiste', () => expect(copRams(2, 20, 12.3, 12.1)).toBe(true));
  test('sin dato de altura (carY por defecto) se comporta como antes', () => expect(copRams(2, 20, -1e9, 30)).toBe(true));
  test('jugador en un puente 5,4 m por encima de la patrulla: no la toca', () => expect(copRams(1, 20, 17.5, 12.1)).toBe(false));
  test('jugador en un túnel 6 m por debajo: tampoco', () => expect(copRams(1, 20, 6, 12)).toBe(false));
  test('al empezar la rampa (0,5 m de diferencia) sí hay contacto', () => expect(copRams(2, 20, 12.6, 12.1)).toBe(true));
  test('lejos o parada no embiste', () => { expect(copRams(4, 20, 0, 0)).toBe(false); expect(copRams(2, 2, 0, 0)).toBe(false); });
});

describe('pausa entre embestidas', () => {
  test('una patrulla pegada al coche 1 s a 60 fps cuenta un solo golpe (antes, 12)', () => {
    let cd = 0, hits = 0;
    for (let f = 0; f < 60; f++) { const [h, c] = ramStep(cd, true, 1 / 60); cd = c; if (h) hits++; }
    expect(hits).toBe(1);
  });
  test('en 5 s de contacto continuo, cinco golpes', () => {
    let cd = 0, hits = 0;
    for (let f = 0; f < 300; f++) { const [h, c] = ramStep(cd, true, 1 / 60); cd = c; if (h) hits++; }
    expect(hits).toBe(5);
  });
  test('el primer contacto siempre cuenta y deja la pausa armada', () => expect(ramStep(0, true, 1 / 60)).toEqual([true, RAM_COOLDOWN]));
  test('sin contacto no hay golpe y la pausa se va gastando', () => { const [h, c] = ramStep(0.5, false, 0.2); expect(h).toBe(false); expect(c).toBeCloseTo(0.3); });
});
