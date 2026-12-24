import { afterEach, describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { loadPhoto, unpackPhoto } from './photo';

const real = { fetch: globalThis.fetch, bitmap: globalThis.createImageBitmap };
afterEach(() => { globalThis.fetch = real.fetch; globalThis.createImageBitmap = real.bitmap; });

/** Navegador de mentira: apunta de qué se descomprime y si cada copia se ha soltado. */
function browser(ok = true) {
  const made: { from: unknown; closed: boolean; close(): void }[] = [];
  globalThis.fetch = (async () => new Response('foto', { status: ok ? 200 : 404 })) as unknown as typeof fetch;
  globalThis.createImageBitmap = (async (from: unknown) => { const b = { from, closed: false, close() { this.closed = true; } }; made.push(b); return b; }) as unknown as typeof createImageBitmap;
  return made;
}

describe('fotos aéreas', () => {
  test('llega descomprimida, sin voltear y lista para subir; una vez en la gráfica se suelta la copia', async () => {
    const made = browser(), t = await loadPhoto('0_0.jpg');
    expect(t.image as unknown).toBe(made[0]); expect(made[0].from).toBeInstanceOf(Blob); expect(t.version).toBe(1);
    expect(t.flipY).toBe(false); expect(t.colorSpace).toBe(THREE.SRGBColorSpace);
    t.onUpdate!(t);                                                                   // Three avisa así de que ya la ha subido
    expect(made[0].closed).toBe(true); expect(t.image).toBeNull();
  });
  test('si la gráfica se reinicia se vuelve a descomprimir del mismo fichero, sin descargarla otra vez', async () => {
    const made = browser(), t = await loadPhoto('0_0.jpg'); t.onUpdate!(t);
    globalThis.fetch = (() => { throw new Error('no hace falta la red'); }) as unknown as typeof fetch;
    await unpackPhoto(t);
    expect(made.length).toBe(2); expect(made[1].from).toBe(made[0].from); expect(t.image as unknown).toBe(made[1]); expect(t.version).toBe(2);
    t.onUpdate!(t); expect(made[1].closed).toBe(true);
  });
  test('al quitar una zona que no llegó a dibujarse también se suelta', async () => {
    const made = browser(), t = await loadPhoto('0_0.jpg');
    t.dispose(); expect(made[0].closed).toBe(true); expect(t.image).toBeNull();
  });
  test('un fichero que falta se dice, y la zona sale sin foto', async () => {
    browser(false); expect(loadPhoto('0_0.jpg')).rejects.toThrow('404');
  });
});
