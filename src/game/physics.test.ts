import { describe, expect, test } from 'bun:test';
import { createInitialCarState, stepCarPhysics } from './carPhysics';
import { speedAfterImpact } from '../world/collision';
import type { ControlInput } from '../types/game';
import { addCrashDamage, startRepair, stepRepair } from './damage';
import { AutoQuality } from './autoQuality';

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

describe('daño y reparación', () => {
  test('un golpe de frente (el coche rebota hacia atrás) daña el morro', () => {
    const s = createInitialCarState(38.34, -0.48, 0);   // mirando al norte
    addCrashDamage(s, -0.5, 0, 1);                      // desplazado 0,5 m al sur
    expect(s.dmgZ[0]).toBeGreaterThan(0.2);
    expect(s.dmgZ[1]).toBe(0);
    expect(s.damage).toBeGreaterThan(0.2);
  });
  test('un golpe por detrás daña la trasera', () => {
    const s = createInitialCarState(38.34, -0.48, 0);
    addCrashDamage(s, 0.5, 0, 1);
    expect(s.dmgZ[1]).toBeGreaterThan(0.2);
    expect(s.dmgZ[0]).toBe(0);
  });
  test('la reparación baja el daño hasta 0 y se cancela si el coche arranca', () => {
    const s = createInitialCarState();
    s.damage = 0.8; s.dmgZ[0] = 0.6; s.dirt = 0.5;
    const rp = startRepair(s);
    expect(stepRepair(rp, s, 1.25)).toBe('running');
    expect(s.damage).toBeCloseTo(0.4, 1);
    expect(stepRepair(rp, s, 1.3)).toBe('done');
    expect(s.damage).toBe(0); expect(s.dirt).toBe(0);
    const s2 = createInitialCarState(); s2.speedKmh = 30;
    expect(stepRepair(startRepair(s2), s2, 0.1)).toBe('cancelled');
  });
});

describe('calidad adaptativa', () => {
  const feed = (aq: AutoQuality, ms: number, frames: number, q: number, t0 = 10000) => {
    let ch = null, t = t0;
    for (let i = 0; i < frames; i++) { t += ms; ch = aq.update(ms, t, q, false) ?? ch; }
    return ch;
  };
  test('con fotogramas lentos y sostenidos baja la calidad', () => {
    const ch = feed(new AutoQuality(true, 0), 45, 100, 2);
    expect(ch?.quality).toBe(3);
  });
  test('con un equipo muy justo baja de golpe dos niveles', () => {
    expect(feed(new AutoQuality(true, 0), 70, 40, 2)?.quality).toBe(4);
  });
  test('con fotogramas rápidos no toca nada hasta pasado el tiempo de espera', () => {
    expect(feed(new AutoQuality(true, 0), 8, 100, 3, 0)).toBeNull();
  });
  test('desactivada no cambia nada', () => {
    expect(feed(new AutoQuality(false, 0), 80, 200, 2)).toBeNull();
  });
  test('si hay teselas cargando no baja', () => {
    const aq = new AutoQuality(true, 0); let r = null;
    for (let i = 0; i < 120; i++) r = aq.update(60, 10000 + i * 60, 2, true) ?? r;
    expect(r).toBeNull();
  });
});
