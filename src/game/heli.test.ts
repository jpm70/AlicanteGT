import { describe, expect, test } from 'bun:test';
import { createInitialCarState } from './carPhysics';
import { CEILING, createHeli, stepHeli, type HeliInput } from './heliPhysics';
import { toLocal } from '../world/geo';

const DT = 1 / 120;
const flat = () => 10;
const idle: HeliInput = { throttle: false, brake: false, left: false, right: false, handbrake: false };

function heli() {
  const s = createInitialCarState(38.3452, -0.4815, 0);
  s.heli = createHeli(10);
  return s;
}
function run(s: ReturnType<typeof heli>, input: HeliInput, secs: number, floor = flat) {
  let touch = 0;
  for (let i = 0; i < secs * 120; i++) touch = Math.max(touch, stepHeli(s, input, DT, floor, flat));
  return touch;
}

describe('helicóptero', () => {
  test('no despega hasta que el rotor coge vueltas', () => {
    const s = heli();
    run(s, { ...idle, up: true }, 2);
    expect(s.heli!.landed).toBe(true);
    expect(s.heli!.y).toBe(10);
    run(s, { ...idle, up: true }, 4);
    expect(s.heli!.landed).toBe(false);
    expect(s.heli!.y).toBeGreaterThan(20);
  });

  test('sin tocar nada mantiene la altura', () => {
    const s = heli();
    run(s, { ...idle, up: true }, 8);
    run(s, idle, 1);
    const y = s.heli!.y;
    run(s, idle, 5);
    expect(Math.abs(s.heli!.y - y)).toBeLessThan(0.5);
  });

  test('avanza hacia donde mira y frena solo al soltar', () => {
    const s = heli();
    run(s, { ...idle, up: true }, 7);
    const p0 = toLocal(s.lat, s.lng);
    run(s, { ...idle, throttle: true }, 8);
    const p1 = toLocal(s.lat, s.lng);
    expect(p0.z - p1.z).toBeGreaterThan(150);                 // rumbo 0 = norte = −z
    expect(Math.abs(p1.x - p0.x)).toBeLessThan(5);
    expect(s.speedKmh).toBeGreaterThan(100);
    expect(s.speedKmh).toBeLessThan(260);
    run(s, idle, 20);
    expect(s.speedKmh).toBeLessThan(30);
  });

  test('bajar con Mayús posa el helicóptero suave (sin golpe) y no pasa del techo de vuelo', () => {
    const s = heli();
    run(s, { ...idle, up: true }, 3.6 + 80);
    expect(s.heli!.y - 10).toBeLessThanOrEqual(CEILING + 10);
    const touch = run(s, { ...idle, down: true }, 120);
    expect(s.heli!.landed).toBe(true);
    expect(s.heli!.y).toBe(10);
    expect(touch).toBeLessThan(2);
  });

  test('se posa en una azotea', () => {
    const s = heli();
    const roof = () => 10 + 24;
    run(s, { ...idle, up: true }, 10, roof);
    const touch = run(s, { ...idle, down: true }, 30, roof);
    expect(s.heli!.landed).toBe(true);
    expect(s.heli!.y).toBe(34);
    expect(touch).toBeLessThan(2);
  });
});
