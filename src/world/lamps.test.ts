import { afterAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { fixDecks } from './deckfix';
import { levelDecks } from './decklevel';
import type { DeckLine } from './decks';
import { patchSunChunk } from './farshadow';
import { heightAt, setDem } from './geo';
import { chordOf, glossy, Lamps, nearTubes, patchLampChunks, retro, tubesOf } from './lamps';

const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
const lib = THREE.ShaderLib.physical, S0 = chunk.shadowmap_pars_fragment;
const three = { begin: chunk.lights_fragment_begin, end: chunk.lights_fragment_end, pars: chunk.lights_physical_pars_fragment, vertex: lib.vertexShader };
setDem(JSON.parse(readFileSync('public/world/dem.json', 'utf8')));
const decks = fixDecks(levelDecks(JSON.parse(readFileSync('public/world/decks.json', 'utf8')) as DeckLine[], heightAt), heightAt);
const tubes = tubesOf(decks, heightAt);

/** Lo mismo que hace el shader con la tabla: metros por el eje, separación del eje y cota del techo de un punto (null si se sale de la tabla). */
function place(c: ReturnType<typeof chordOf>, x: number, z: number): { at: number; t: number; top: number } | null {
  const u = ((x - c.x) * c.dx + (z - c.z) * c.dz) / c.step, last = c.rows.length - 1; if (u < -0.5 || u > last + 0.5) return null;
  const k = Math.max(0, Math.min(last - 1, Math.floor(u))), [y0, h0, a0] = c.rows[k], [y1, h1, a1] = c.rows[k + 1], f = u - k, s = (y1 - y0) / c.step, w = 1 / Math.hypot(1, s);
  const l = (z - c.z) * c.dx - (x - c.x) * c.dz - (y0 + (y1 - y0) * f);
  return { at: a0 + (a1 - a0) * f + l * s * w, t: l * w, top: h0 + (h1 - h0) * f };
}

describe('faros y túneles: el término de luz', () => {
  test('los trozos de shader de Three se reconocen, y si cambiaran no se toca nada', () => {
    const p = patchLampChunks(three)!;
    expect(p).not.toBeNull();
    expect(p.begin.indexOf('lampD = reflectedLight')).toBeGreaterThan(p.begin.indexOf('NUM_POINT_LIGHTS'));     // las luces puntuales se quedan en los túneles…
    expect(p.begin.indexOf('lampD = reflectedLight')).toBeLessThan(p.begin.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'));   // …y el sol no
    expect(p.end.endsWith(three.end)).toBe(true);
    expect(p.pars.startsWith(three.pars)).toBe(true);
    expect(p.vertex.indexOf('vTube = ')).toBeGreaterThan(p.vertex.indexOf('#include <project_vertex>'));       // usa la posición ya calculada
    for (const k of ['begin', 'end', 'pars', 'vertex'] as const) expect(patchLampChunks({ ...three, [k]: '' })).toBeNull();
  });

  test('convive con las sombras lejanas, que cambian el mismo trozo', () => {
    const far = patchSunChunk(three.begin, S0)!, both = patchLampChunks({ ...three, begin: far.lights })!;
    expect(both.begin).toContain('sunShadow()');
    expect(both.begin).toContain('lampD = reflectedLight');
    expect(patchSunChunk(patchLampChunks(three)!.begin, S0)).not.toBeNull();
  });

  test('marcar un material conserva lo que ya llevaba', () => {
    const m = new THREE.MeshStandardMaterial(); m.defines = { STANDARD: '', OTRO: 1 };
    expect(glossy(retro(m, 0.5)).defines).toEqual({ STANDARD: '', OTRO: 1, RETRO: '0.50', GLINT: '' });
  });
});

describe('túneles con techo', () => {
  test('están los doce, cubiertos de boca a boca', () => {
    expect(tubes.length).toBe(12);
    for (const t of tubes) {
      expect(t.to - t.from).toBeGreaterThan(20);
      expect(t.axis[0].at).toBeLessThanOrEqual(t.from);
      expect(t.axis.at(-1)!.at).toBeGreaterThanOrEqual(t.to);
    }
  });

  test('la tabla sitúa cada punto del eje donde está: y con los paneles y el techo en su sitio', () => {
    const worst = { t: 0, at: 0, top: 0 };
    for (const tube of tubes) for (const cam of tube.axis.filter((_, i) => i % 10 === 0)) {
      const c = chordOf(tube, cam.x, cam.z);
      for (const p of tube.axis) {
        const d = Math.hypot(p.x - cam.x, p.z - cam.z), q = d < 110 ? place(c, p.x, p.z) : null; if (d < 110) expect(q).not.toBeNull(); if (!q) continue;
        worst.t = Math.max(worst.t, Math.abs(q.t)); worst.at = Math.max(worst.at, Math.abs(q.at - p.at)); if (p.at >= tube.from && p.at <= tube.to) worst.top = Math.max(worst.top, Math.abs(q.top - p.top));
      }
    }
    expect(worst.t).toBeLessThan(0.3); expect(worst.at).toBeLessThan(0.2); expect(worst.top).toBeLessThan(0.25);
  });

  test('a los lados del eje sale con su signo: la pared derecha y la izquierda no se confunden', () => {
    for (const tube of tubes) {
      const k = tube.axis.length >> 1, a = tube.axis[k], b = tube.axis[k + 1], l = Math.hypot(b.x - a.x, b.z - a.z), nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l, c = chordOf(tube, a.x, a.z);
      for (const s of [-3, 3]) expect(place(c, a.x + nx * s, a.z + nz * s)!.t).toBeCloseTo(s, 0);
    }
  });

  test('nunca hay más de dos cerca, y desde dentro de cualquiera el suyo va primero', () => {
    for (const t of tubes) for (const p of t.axis) {
      expect(tubes.filter((o) => o.axis.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 280)).length).toBeLessThanOrEqual(2);
      if (p.at >= t.from && p.at <= t.to) expect(nearTubes(tubes, p.x, p.z)[0]).toBe(t);
    }
    expect(nearTubes(tubes, 1e5, 1e5)).toEqual([]);
  });
});

describe('números que leen los materiales', () => {
  afterAll(() => { chunk.lights_fragment_begin = three.begin; chunk.lights_fragment_end = three.end; chunk.lights_physical_pars_fragment = three.pars; lib.vertexShader = three.vertex; delete lib.uniforms.uLamps; delete lib.uniforms.uTubes; });

  test('los faros salen de delante del coche y miran adonde mira', () => {
    const lamps = Lamps.create()!, U = lib.uniforms.uLamps.value as Float32Array, at = { y: 0.5, z: -2, half: 0.6, tint: [1, 0.9, 0.8] as const };
    expect(U[3]).toBe(0);
    const m = new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(100, 7, 50);                        // mira al este
    lamps.beam(66, m, at);
    [102, 7.5, 50, 66, 1, 0, 0, 0.6, 0, 0, 1].forEach((v, i) => expect(U[i]).toBeCloseTo(v, 4));
    lamps.beam(0, m, at); expect(U[3]).toBe(0);
    lamps.beam(66, m); expect(U[3]).toBe(0);                                                                     // el helicóptero no lleva
  });

  test('de noche la luna no brilla en la chapa como un flash; de día el sol no tiene tope, y entre medias no hay saltos', () => {
    const lamps = Lamps.create()!, U = lib.uniforms.uLamps.value as Float32Array, top = (dark: number) => { lamps.moon(dark); return U[23]; };
    expect(top(0)).toBeGreaterThan(1e5); expect(top(1)).toBeCloseTo(0.6, 4);
    for (let d = 0; d < 1; d += 0.05) expect(top(d)).toBeGreaterThanOrEqual(top(d + 0.05));
    lamps.beam(66, new THREE.Matrix4(), { y: 0.5, z: -2, half: 0.6, tint: [1, 1, 1] }); expect(U[23]).toBeLessThan(1);          // los faros no lo pisan
  });

  test('todos los materiales leen la misma lista', () => {
    const own = THREE.UniformsUtils.clone(lib.uniforms);
    for (const k of ['uLamps', 'uTubes']) expect(own[k].value).toBe(lib.uniforms[k].value);
  });

  test('junto a un túnel llegan sus puntos; lejos, se apagan', () => {
    const lamps = Lamps.create()!, U = lib.uniforms.uLamps.value as Float32Array, T = lib.uniforms.uTubes.value as Float32Array, p = tubes[0].axis[5];
    lamps.setTunnels(decks, heightAt);
    lamps.update(p.x, p.z, true); expect(U[15]).toBeGreaterThan(p.top); expect([U[34], U[35]]).toEqual([tubes[0].from, tubes[0].to]); expect(T.some((v) => v !== 0)).toBe(true);
    lamps.update(1e5, 1e5, false); expect(U[15]).toBeLessThan(-1e8); expect([U[11], U[33]]).toEqual([0, 0]);
  });
});
