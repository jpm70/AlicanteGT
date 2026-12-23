import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { FarShadow, patchSunChunk, snapToTexel } from './farshadow';

const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
const L0 = chunk.lights_fragment_begin, P0 = chunk.shadowmap_pars_fragment;

describe('sombras lejanas', () => {
  test('el shader de Three se reconoce, y si cambiara no se toca nada', () => {
    const p = patchSunChunk(L0, P0)!;
    expect(p).not.toBeNull();
    expect(p.lights.split('sunShadow()').length).toBe(2);
    expect(p.lights.split('getShadow(').length).toBe(L0.split('getShadow(').length);   // la llamada original sigue, para cuando no hay segundo mapa
    expect(p.pars.startsWith(P0)).toBe(true);
    expect(patchSunChunk(L0.replace('vDirectionalShadowCoord[ i ]', 'otraCosa[ i ]'), P0)).toBeNull();
    expect(patchSunChunk('', P0)).toBeNull();
  });

  test('el centro se ajusta a la rejilla: mover el coche menos de un texel no lo cambia, y nunca se aleja más de un texel', () => {
    const d = new THREE.Vector3(96, 208, 72).normalize(), t = 0.4, [ax, az] = snapToTexel(123.4, -567.8, d.x, d.y, d.z, t);
    expect(Math.hypot(ax - 123.4, az + 567.8)).toBeLessThan(t * 1.6);
    const [bx, bz] = snapToTexel(ax + 0.02 * (d.x + d.z), az + 0.02 * (d.z - d.x) + 0.001, d.x, d.y, d.z, t);
    expect(Math.hypot(bx - ax, bz - az)).toBeLessThan(t * 1.6);
  });

  test('solo se redibuja al volar: al empezar, al alejarse 100 m o si aparece algo; conduciendo queda apagada', () => {
    const s = new THREE.Scene(), f = FarShadow.create(s)!; f.configure(true, 2048, 560);
    const sh = f.light.shadow, at = (x: number, use = true, free = true, dt = 0.016) => { const r = f.update(x, 0, 0, 96, 208, 72, dt, free, use); sh.needsUpdate = false; return r; };
    expect(at(0, false)).toBe(false); expect(sh.intensity).toBe(0);
    expect(at(0)).toBe(true); expect(sh.intensity).toBe(1);
    expect(at(90)).toBe(false);
    expect(at(110)).toBe(false);                                     // aún no ha pasado el tiempo mínimo
    expect(at(110, true, true, 0.5)).toBe(true);
    f.touch(); expect(at(110, true, false, 0.41)).toBe(false);         // espera a un fotograma libre…
    expect(at(110, true, false, 0.2)).toBe(true);                    // …pero no para siempre
    expect(at(110, false)).toBe(false); expect(sh.intensity).toBe(0);
    expect(at(110)).toBe(true);                                      // al volver a volar, se redibuja en el acto
    f.configure(false, 2048, 560); expect(at(500, true, true, 1)).toBe(false); expect(sh.intensity).toBe(0);
    expect(f.light.castShadow).toBe(true);                          // no se apaga nunca: recompilaría todos los shaders
  });
});
