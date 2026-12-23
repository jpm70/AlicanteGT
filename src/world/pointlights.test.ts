import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { patchLampChunks } from './lamps';
import { patchPointChunks } from './pointlights';

const chunk = THREE.ShaderChunk as unknown as Record<string, string>, lib = THREE.ShaderLib.physical;
const three = { begin: chunk.lights_fragment_begin, pars: chunk.lights_physical_pars_fragment };

/** Lo que queda del texto con `n` luces puntuales, resolviendo solo las condiciones que las cuentan (y si el material usa el cálculo de cuatro en cuatro). */
function active(text: string, n: number, quads: boolean): string {
  const out: string[] = [], on: boolean[] = [], seen: boolean[] = [];
  for (const l of text.replace(/NUM_POINT_LIGHTS/g, String(n)).split('\n')) {
    const s = l.trim(), all = () => on.every(Boolean), more = /^#if (\d+) > (\d+)$/.exec(s);
    if (/^#if/.test(s)) { const v = more ? Number(more[1]) > Number(more[2]) : s === '#ifdef POINT_QUADS' ? quads : true; on.push(v); seen.push(v); }
    else if (/^#elif/.test(s)) { on[on.length - 1] = !seen[seen.length - 1]; seen[seen.length - 1] = true; }
    else if (s === '#else') on[on.length - 1] = !seen[seen.length - 1];
    else if (s === '#endif') { on.pop(); seen.pop(); }
    else if (all()) out.push(l);
  }
  expect(on.length).toBe(0);                                                                      // todas las condiciones se cierran
  return out.join('\n');
}

describe('luces puntuales de cuatro en cuatro', () => {
  const p = patchPointChunks(three)!;

  test('reconoce los trozos de Three, y si cambian los deja como estaban', () => {
    expect(p).not.toBeNull();
    expect(p.pars.startsWith(three.pars)).toBe(true);
    expect(patchPointChunks({ ...three, begin: '' })).toBeNull();
    expect(patchPointChunks({ ...three, pars: '' })).toBeNull();
    expect(patchPointChunks({ ...three, pars: three.pars.replaceAll('multiScatteringCompensation', 'otraCosa') })).toBeNull();
    expect(patchPointChunks({ begin: p.begin.replace('#elif ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', ''), pars: p.pars })).toBeNull();
  });

  test('con cualquier número de luces entran todas, cada una una vez, y ninguna que no exista', () => {
    const quads = p.begin.slice(p.begin.indexOf('#ifdef POINT_QUADS'), p.begin.indexOf('#elif') + 5) + '\n#endif';
    for (let n = 1; n <= 8; n++) {
      const t = active(quads.replace('#elif', ''), n, true), used = (what: string) => [...t.matchAll(new RegExp(`pointLights\\[ (\\d+) \\]\\.${what}`, 'g'))].map((m) => Number(m[1]));
      for (const what of ['position', 'distance', 'color', 'decay']) expect(used(what)).toEqual(Array.from({ length: n }, (_, i) => i));
      expect(t.split('pointQuad(').length - 1).toBe(Math.ceil(n / 4));
      expect(t.split('vec4( 0.0 )').length - 1).toBe(Math.ceil(n / 4) * 4 - n);                     // las que faltan, apagadas
    }
  });

  test('los materiales que no lo usan siguen con el cálculo de Three', () => {
    expect(active(p.begin, 8, false)).toContain('getPointLightInfo( pointLight, geometryPosition, directLight );');
    expect(active(p.begin, 8, false)).not.toContain('pointQuad(');
    expect(active(p.begin, 8, true)).not.toContain('getPointLightInfo( pointLight');
  });

  test('convive con los faros y los túneles, en cualquier orden', () => {
    const rest = { end: chunk.lights_fragment_end, vertex: lib.vertexShader };
    expect(patchLampChunks({ ...p, ...rest })).not.toBeNull();
    expect(patchPointChunks(patchLampChunks({ ...three, ...rest })!)).not.toBeNull();
  });
});
