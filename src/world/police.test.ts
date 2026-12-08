import { describe, expect, test } from 'bun:test';
import { copRams } from './police';

describe('policía con alturas (embestida)', () => {
  test('a la misma cota y a 2 m, embiste', () => expect(copRams(2, 20, 12.3, 12.1)).toBe(true));
  test('sin dato de altura (carY por defecto) se comporta como antes', () => expect(copRams(2, 20, -1e9, 30)).toBe(true));
  test('jugador en un puente 5,4 m por encima de la patrulla: no la toca', () => expect(copRams(1, 20, 17.5, 12.1)).toBe(false));
  test('jugador en un túnel 6 m por debajo: tampoco', () => expect(copRams(1, 20, 6, 12)).toBe(false));
  test('al empezar la rampa (0,5 m de diferencia) sí hay contacto', () => expect(copRams(2, 20, 12.6, 12.1)).toBe(true));
  test('lejos o parada no embiste', () => { expect(copRams(4, 20, 0, 0)).toBe(false); expect(copRams(2, 2, 0, 0)).toBe(false); });
});
