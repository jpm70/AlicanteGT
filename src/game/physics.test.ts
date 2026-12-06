import { describe, expect, test } from 'bun:test';
import { createInitialCarState, stepCarPhysics } from './carPhysics';
import { speedAfterImpact } from '../world/collision';
import type { ControlInput } from '../types/game';

const NONE: ControlInput = { throttle: false, brake: false, left: false, right: false, handbrake: false };
const run = (input: ControlInput, seconds: number, s = createInitialCarState()) => {
  for (let i = 0; i < seconds * 120; i++) stepCarPhysics(s, input, 1 / 120);
  return s;
};

describe('marcha atrás', () => {
  test('«Atrás» desde parado retrocede y pone la marcha R', () => {
    const s = run({ ...NONE, reverse: true }, 1);
    expect(s.speedMps).toBeLessThan(-1);
    expect(s.gear).toBe('R');
  });
  test('«Freno» desde parado también retrocede', () => {
    expect(run({ ...NONE, brake: true }, 1.5).speedMps).toBeLessThan(-0.5);
  });
  test('sin pulsar nada el coche parado sigue parado', () => {
    expect(run(NONE, 1).speedMps).toBe(0);
  });
  test('«Atrás» yendo hacia delante frena primero', () => {
    const s = run({ ...NONE, throttle: true }, 2);
    const before = s.speedMps;
    expect(before).toBeGreaterThan(5);
    run({ ...NONE, reverse: true }, 0.3, s);
    expect(s.speedMps).toBeLessThan(before);
  });
});

describe('choques', () => {
  test('empujar contra una pared (choque cada fotograma) deja el coche parado, sin velocidad fantasma', () => {
    let v = 5;
    for (let i = 0; i < 10; i++) v = speedAfterImpact(v + 0.1, 0.5);
    expect(v).toBe(0);
  });
  test('un choque fuerte a alta velocidad solo la reduce', () => {
    const v = speedAfterImpact(25, 0.5);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(25);
  });
  test('sin impacto (el coche se aleja de la pared) no cambia la velocidad', () => {
    expect(speedAfterImpact(-3, 0)).toBe(-3);
  });
});
