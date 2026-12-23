import { describe, expect, test } from 'bun:test';
import { CAR_PAINT_PRESETS } from './constants';
import { isUnlocked } from './missions';
import { canReset, travelBlocked } from './race';

describe('viajar desde el mapa', () => {
  test('paseando o con la carrera terminada se puede', () => { expect(travelBlocked('free', false)).toBeNull(); expect(travelBlocked('finished', false)).toBeNull(); });
  test('en cuenta atrás y en carrera no (se ganaba sin conducir)', () => { expect(travelBlocked('countdown', false)).not.toBeNull(); expect(travelBlocked('racing', false)).not.toBeNull(); });
  test('con una misión en marcha tampoco (se cobraba sin conducir)', () => expect(travelBlocked('free', true)).not.toBeNull());
});

describe('reiniciar (R)', () => {
  test('no actúa en la cuenta atrás ni en el menú', () => { expect(canReset('countdown')).toBe(false); expect(canReset('menu')).toBe(false); });
  test('sí paseando, en carrera y al terminar', () => { for (const p of ['free', 'racing', 'finished'] as const) expect(canReset(p)).toBe(true); });
});

describe('pinturas de pago', () => {
  const paid = CAR_PAINT_PRESETS.find((p) => p.price)!, free = CAR_PAINT_PRESETS.find((p) => !p.price)!;
  test('gratis siempre; de pago, solo compradas', () => {
    expect(isUnlocked(free, [])).toBe(true);
    expect(isUnlocked(paid, [])).toBe(false);
    expect(isUnlocked(paid, [paid.id])).toBe(true);
  });
});
