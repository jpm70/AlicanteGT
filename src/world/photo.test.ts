import { afterEach, describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { loadPhoto, unpackPhoto } from './photo';

const G = globalThis as unknown as { ImageDecoder?: unknown }, FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0', CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36';
const real = { fetch: globalThis.fetch, bitmap: globalThis.createImageBitmap, ua: navigator.userAgent, decoder: G.ImageDecoder };
const agent = (ua: string) => Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
afterEach(() => { globalThis.fetch = real.fetch; globalThis.createImageBitmap = real.bitmap; agent(real.ua); if (real.decoder) G.ImageDecoder = real.decoder; else delete G.ImageDecoder; });

/** Navegador de mentira: apunta de qué se descomprime y si cada copia se ha soltado. */
function browser(ok = true) {
  const made: { from: unknown; closed: boolean; close(): void }[] = [];
  globalThis.fetch = (async () => new Response('foto', { status: ok ? 200 : 404, headers: { 'Content-Type': 'image/jpeg' } })) as unknown as typeof fetch;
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
  test('Firefox usa ImageDecoder, que no para el juego; Chrome sigue con createImageBitmap, que allí es más rápido', async () => {
    const used: string[] = []; let closed = 0, fail = false;
    G.ImageDecoder = class { constructor(o: { type: string }) { used.push(o.type); } async decode() { if (fail) throw new Error('estropeada'); return { image: { displayWidth: 2048, displayHeight: 1024, close: () => { closed++; } } }; } close() { closed++; } };
    const made = browser(); agent(CHROME); await loadPhoto('0_0.jpg');
    expect(used).toEqual([]); expect(made.length).toBe(1);
    agent(FIREFOX); const t = await loadPhoto('0_0.jpg');
    expect(used).toEqual(['image/jpeg']); expect(made.length).toBe(1); expect(closed).toBe(1);            // el descompresor se suelta enseguida…
    expect([(t.image as ImageBitmap).width, (t.image as ImageBitmap).height]).toEqual([2048, 1024]);              // sin esto Three reservaba una textura sin niveles y la foto no salía
    t.onUpdate!(t); expect(closed).toBe(2); expect(t.image).toBeNull();                                   // …y la foto, cuando ya está en la gráfica
    fail = true; const u = await loadPhoto('0_0.jpg'); expect(u.image as unknown).toBe(made[1]); expect(closed).toBe(3);      // si no puede con ella, como los demás
  });
  test('un fichero que falta se dice, y la zona sale sin foto', async () => {
    browser(false); expect(loadPhoto('0_0.jpg')).rejects.toThrow('404');
  });
});
