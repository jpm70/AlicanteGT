import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { CLOCK_SPEED, clockText, DayClock, daylight, HOUR, keyOffset, nearestMode, type Daylight, type Look, type RGB } from './daytime';

const hex = (h: number): RGB => { const c = new THREE.Color().setHex(h); return [c.r, c.g, c.b]; };
const lum = (c: RGB) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
/** Claridad de una vista a grandes rasgos: la luz directa solo da en parte de la calle; el cielo, en todas partes. (Pesos comprobados con capturas de tres calles.) */
const power = (d: Daylight) => lum(d.key) * d.keyI * 0.35 + lum(d.hemiSky) * d.hemiI + lum(d.rim) * d.rimI * 0.25 + lum(d.horizon) * 0.5;
const angle = (a: RGB, b: RGB) => new THREE.Vector3(...a).angleTo(new THREE.Vector3(...b)) * (180 / Math.PI);
const hours = (from: number, to: number, step = 0.01) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

describe('la hora del día', () => {
  test('las tres horas fijas son los tres ambientes de siempre, sin cambiar ni un decimal', () => {
    const d = daylight(HOUR.day), s = daylight(HOUR.sunset), n = daylight(HOUR.night);
    const want: [Daylight, Partial<Daylight>][] = [
      [d, { key: hex(0xffefd6), keyI: 4.3, hemiSky: hex(0xe6e4de), hemiGround: hex(0x8a8070), hemiI: 1.08, rim: hex(0xdbeafe), rimI: 0.28, env: 0.35, envSun: 7, zenith: hex(0x3a7fd0), mid: hex(0x86bdea), horizon: hex(0xd2e8f6), sun: hex(0xfff1d0), cover: 0.56, discSize: 300, discA: 1, dens: 0.0016, glow: 0.45, pow: 5, fogFar: 700, bloom: 0.1, thr: 1.05, exp: 1, contrast: 1.1, sat: 1.06, vig: 0.14, lamp: 0, windows: 0, wet: 0, cars: 1, bikes: 1, walkers: 1, paintEnv: 1.35, shadow: 0.52, head: 0.08, under: 0, road: 0.45, tail: 1, dir: [16, 36, 12] }],
      [s, { key: hex(0xffb36b), keyI: 2.6, hemiSky: hex(0x6b7fd7), hemiGround: hex(0x3d2a24), hemiI: 1.05, rim: hex(0xff8a4c), rimI: 1.15, env: 0.55, envSun: 9, zenith: hex(0x34457f), mid: hex(0xd98d84), horizon: hex(0xf6b184), sun: hex(0xffa060), cover: 0.58, discSize: 640, discA: 1, dens: 0.0022, glow: 0.9, pow: 4, fogFar: 520, bloom: 0.26, thr: 0.9, exp: 1.04, contrast: 1.12, sat: 1.08, vig: 0.2, lamp: 0.35, windows: 0.3, wet: 0.45, cars: 1, bikes: 0.8, walkers: 0.8, paintEnv: 1.15, shadow: 0.56, head: 0.42, under: 0.12, road: 1, tail: 1, dir: [-18, 20, 14] }],
      [n, { key: hex(0x6e9eff), keyI: 1.8, hemiSky: hex(0x2c4a8c), hemiGround: hex(0x0b1020), hemiI: 1.3, rim: hex(0x38bdf8), rimI: 1.5, env: 0.4, envSun: 1.2, zenith: hex(0x04060f), mid: hex(0x0b1633), horizon: hex(0x16254f), sun: hex(0x8aa0ff), cover: 0.42, discSize: 150, discA: 0.55, dens: 0.003, glow: 0.05, pow: 6, fogFar: 380, bloom: 0.32, thr: 0.95, exp: 1.04, contrast: 1.08, sat: 1.06, vig: 0.26, lamp: 1, windows: 1, wet: 1, cars: 0.5, bikes: 0.3, walkers: 0.4, paintEnv: 0.72, shadow: 0.68, head: 1, under: 0.75, road: 1.35, tail: 1.35, dir: [12, 24, -12] }],
    ];
    for (const [got, w] of want) for (const [k, v] of Object.entries(w)) expect([k, got[k as keyof Look]] as unknown).toEqual([k, v]);
    expect(keyOffset(d)).toEqual([96, 208, 72]); expect(keyOffset(s)).toEqual([-108, 112, 84]); expect(keyOffset(n)).toEqual([72, 136, -72]);
  });

  test('lloviendo, a cualquier hora: cielo gris y cerrado, sin sol a la vista, más bruma y el suelo mojado', () => {
    const tint = (c: RGB) => (Math.max(...c) - Math.min(...c)) / (lum(c) || 1);
    for (const h of hours(0, 24, 0.1)) {
      const dry = daylight(h), wet = daylight(h, 1);
      expect(wet.wet).toBe(1); expect(wet.discA).toBe(0); expect(lum(wet.sun)).toBeLessThan(0.07); expect(wet.cover).toBeGreaterThan(0.75);
      expect(wet.keyI).toBeLessThanOrEqual(dry.keyI * 0.5); expect(wet.hemiI).toBeGreaterThanOrEqual(dry.hemiI); expect(wet.dens).toBeGreaterThan(dry.dens);
      for (const k of ['zenith', 'mid', 'horizon'] as const) { if (tint(dry[k]) > 0.3) expect(tint(wet[k])).toBeLessThan(tint(dry[k]) * 0.8); }
      expect(lum(wet.horizon)).toBeGreaterThan(lum(wet.zenith)); expect(wet.lamp).toBe(dry.lamp); expect(wet.windows).toBe(dry.windows);
      expect(power(wet)).toBeLessThan(power(dry) * 1.02); expect(power(wet)).toBeGreaterThan(power(dry) * 0.55);                                // más oscuro, pero se ve
    }
    for (const h of [HOUR.day, HOUR.sunset]) for (const k of ['zenith', 'mid'] as const) expect(tint(daylight(h, 1)[k])).toBeLessThan(tint(daylight(h)[k]) / 3);        // de azul o naranja a gris
  });

  test('la lluvia entra y se va poco a poco', () => {
    const a = daylight(HOUR.day), b = daylight(HOUR.day, 1), h = daylight(HOUR.day, 0.5);
    for (const k of ['keyI', 'hemiI', 'wet', 'cover', 'discA', 'dens'] as const) expect(h[k]).toBeCloseTo((a[k] + b[k]) / 2, 9);
    expect(daylight(HOUR.day, 0)).toEqual(a);
  });

  test('de una hora a la siguiente no hay saltos, tampoco a medianoche', () => {
    const top: Partial<Record<keyof Look, number>> = { discSize: 640, fogFar: 700, dens: 0.003, scale: 0.005, pow: 6, envSun: 9, keyI: 4.3, hemiI: 1.8 };
    for (const rain of [0, 1]) {
      let p = daylight(0, rain);
      for (const h of hours(0.01, 24)) {
        const d = daylight(h, rain);
        for (const k of Object.keys(d) as (keyof Daylight)[]) {
          if (k === 'dir') continue;
          const a = p[k], b = d[k], m = top[k] ?? 1;
          const jump = typeof a === 'number' ? Math.abs((b as number) - a) : Math.max(...a.map((v, i) => Math.abs((b as RGB)[i] - v)));
          if (jump / m > 0.05) throw new Error(`${k} salta ${jump} a las ${h.toFixed(2)}`);
        }
        p = d;
      }
    }
    expect(daylight(24)).toEqual(daylight(0));
    expect(daylight(-1)).toEqual(daylight(23));
  });

  test('el sol se cambia por la luna solo cuando no se ve ninguno de los dos', () => {
    let swaps = 0, p = daylight(0);
    for (const h of hours(0.01, 24)) {
      const d = daylight(h);
      if (angle(p.dir, d.dir) > 5) {
        swaps++;
        for (const x of [p, d]) { expect(x.keyI).toBeLessThan(0.05); expect(x.discA).toBeLessThan(0.05); expect(x.glow).toBeLessThan(0.05); expect(x.envSun).toBeLessThan(0.3); expect(lum(x.sun)).toBeLessThan(0.02); }
      }
      p = d;
    }
    expect(swaps).toBe(2);
  });

  test('la luz con sombras nunca viene del suelo, y con el sol bajo casi no queda', () => {
    for (const h of hours(0, 24)) {
      const d = daylight(h), k = keyOffset(d), el = Math.atan2(k[1], Math.hypot(k[0], k[2])) * (180 / Math.PI);
      expect(el).toBeGreaterThan(4);
      if (d.dir[1] < 0) expect(d.keyI).toBeLessThan(0.7);
    }
  });

  test('del mediodía a la noche cada vez hay menos luz, sin un bajón antes de que salga la luna; y al amanecer, al revés', () => {
    const fall = hours(HOUR.day, HOUR.night, 0.05).map((h) => power(daylight(h))), rise = hours(5, HOUR.day, 0.05).map((h) => power(daylight(h)));
    for (let i = 1; i < fall.length; i++) expect(fall[i]).toBeLessThan(fall[i - 1] * 1.03);
    for (let i = 1; i < rise.length; i++) expect(rise[i]).toBeGreaterThan(rise[i - 1] * 0.97);
  });

  test('las farolas y las ventanas se encienden al caer la tarde y se apagan por la mañana, sin parpadear', () => {
    for (const k of ['lamp', 'windows', 'dark'] as const) {
      const v = hours(12, 23, 0.05).map((h) => daylight(h)[k]), w = hours(5, 12, 0.05).map((h) => daylight(h)[k]);
      for (let i = 1; i < v.length; i++) expect(v[i]).toBeGreaterThanOrEqual(v[i - 1] - 1e-9);
      for (let i = 1; i < w.length; i++) expect(w[i]).toBeLessThanOrEqual(w[i - 1] + 1e-9);
    }
  });

  test('cada hora se parece al ambiente que le toca', () => {
    expect([HOUR.day, HOUR.sunset, HOUR.night, 3, 7, 10, 24].map(nearestMode)).toEqual(['day', 'sunset', 'night', 'night', 'sunset', 'day', 'night']);
    expect([clockText(19.5), clockText(23.999), clockText(0), clockText(7.76, 5), clockText(24)]).toEqual(['19:30', '23:59', '00:00', '07:45', '00:00']);
  });
});

describe('el reloj', () => {
  const trip = (from: Parameters<DayClock['go']>[0], to: Parameters<DayClock['go']>[0], dt = 1 / 60) => {
    const c = new DayClock(from), seen: number[] = [c.hour]; c.go(to); let t = 0;
    while (c.travelling && t < 20) { c.step(dt); seen.push(c.hour); t += dt; }
    return { c, seen, t };
  };

  test('al cambiar de ambiente acaba en la hora exacta, por el camino natural y en pocos segundos', () => {
    const via = (s: number[], h: number) => s.some((v) => Math.abs(v - h) < 0.2);
    const dn = trip('day', 'night'); expect(dn.c.hour).toBe(23); expect(via(dn.seen, 19.5)).toBe(true); expect(via(dn.seen, 7)).toBe(false);
    const nd = trip('night', 'day'); expect(nd.c.hour).toBe(12); expect(via(nd.seen, 7)).toBe(true); expect(via(nd.seen, 19.5)).toBe(false);
    const sd = trip('sunset', 'day'); expect(sd.c.hour).toBe(12); expect(via(sd.seen, 15)).toBe(true); expect(via(sd.seen, 23)).toBe(false);
    const ns = trip('night', 'sunset'); expect(ns.c.hour).toBe(19.5); expect(via(ns.seen, 21.3)).toBe(true); expect(via(ns.seen, 7)).toBe(false);
    for (const x of [dn, nd, sd, ns]) { expect(x.t).toBeGreaterThan(2.5); expect(x.t).toBeLessThan(9); }
  });

  test('a media transición se puede ir a otro sitio sin saltos, y volver al mismo no hace nada', () => {
    const c = new DayClock('day'); c.go('night'); for (let i = 0; i < 250; i++) c.step(1 / 60);
    const h = c.hour; c.go('day'); c.step(1 / 60); expect(Math.abs(c.hour - h)).toBeLessThan(0.1);
    while (c.travelling) c.step(1 / 60);
    expect(c.hour).toBe(12);
    c.go('day'); expect(c.travelling).toBe(false);
  });

  test('en marcha, un día dura 24 minutos; de noche cerrada la luz no cambia; parado, no avanza', () => {
    const c = new DayClock('day'); expect(c.step(1)).toBe(false); expect(c.hour).toBe(12);
    c.running = true; let t = 0, turned = 0, quiet = 0, p = c.hour;
    while (t < 24 * 60 - 0.5) { const ch = c.step(0.1); if (!ch) quiet += 0.1; if (c.hour < p) turned++; p = c.hour; t += 0.1; }
    expect(turned).toBe(1); expect(Math.abs(c.hour - 12)).toBeLessThan(0.03);
    expect(quiet).toBeGreaterThan(350); expect(quiet).toBeLessThan(365);
    expect(CLOCK_SPEED * 60).toBe(1);
  });

  test('un fotograma muy largo no se pasa de la hora', () => {
    const c = new DayClock('sunset'); c.go('night'); c.step(60); expect(c.hour).toBe(23); expect(c.travelling).toBe(false);
  });
});
