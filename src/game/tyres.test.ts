import { describe, expect, test } from 'bun:test';
import type { ControlInput } from '../types/game';
import { createInitialCarState, stepCarPhysics } from './carPhysics';

const key = (o: Partial<ControlInput>): ControlInput => ({ throttle: false, brake: false, left: false, right: false, handbrake: false, ...o });
/** Conduce `secs` segundos desde `kmh` con esas teclas y devuelve lo máximo que ha patinado cada rueda. */
const drive = (kmh: number, input: Partial<ControlInput>, secs: number) => {
  const s = createInitialCarState(), top = [0, 0, 0, 0];
  s.speedMps = kmh / 3.6; s.throttleK = 1;
  for (let t = 0; t < secs; t += 1 / 120) { stepCarPhysics(s, key(input), 1 / 120); s.tyres!.forEach((v, i) => { top[i] = Math.max(top[i], v); }); }
  return top;
};

describe('cuándo patinan las ruedas', () => {
  test('conduciendo normal, ninguna: ni al arrancar, ni en las esquinas, ni al frenar en ciudad', () => {
    for (const [kmh, input, secs] of [[0, { throttle: true }, 3], [30, { throttle: true, right: true }, 1.2], [40, { left: true }, 1], [50, { brake: true }, 1.5], [90, { throttle: true }, 2]] as const) expect([kmh, Math.max(...drive(kmh, input, secs)) < 0.1]).toEqual([kmh, true]);
  });
  test('con el freno de mano, las de atrás; y del todo si además va cruzado', () => {
    const [fl, fr, rl, rr] = drive(60, { handbrake: true }, 0.5);
    expect(Math.max(fl, fr)).toBeLessThan(0.05); expect(Math.min(rl, rr)).toBeGreaterThan(0.9);
    expect(Math.min(...drive(60, { handbrake: true, throttle: true, left: true }, 1).slice(2))).toBe(1);
  });
  test('frenando a fondo a más de 100, las cuatro, y más las delanteras', () => {
    const [fl, fr, rl, rr] = drive(110, { brake: true }, 0.6);
    expect(fl).toBe(fr); expect(rl).toBe(rr); expect(rl).toBeGreaterThan(0.15); expect(fl).toBeGreaterThan(rl);
  });
  test('en una curva muy rápida, sobre todo las de fuera', () => {
    const r = drive(100, { throttle: true, right: true }, 1), l = drive(100, { throttle: true, left: true }, 1);
    expect(r[0]).toBeGreaterThan(r[1] * 2); expect(l[1]).toBeGreaterThan(l[0] * 2); expect(r[0]).toBeLessThan(0.55);
  });
  test('parado, con freno de mano y acelerador, quema las de atrás; con el freno de mano solo, no', () => {
    expect(Math.min(...drive(0, { handbrake: true, throttle: true }, 1).slice(2))).toBeGreaterThan(0.3);
    expect(Math.max(...drive(0, { handbrake: true }, 1))).toBeLessThan(0.05);
  });
});
