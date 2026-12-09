import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { hideShopGlass } from './shopGlass';

/** Rectángulo vertical (dos triángulos) en el plano z = 0, de y0 a y1, con un color sRGB 0-255. */
function quad(y0: number, y1: number, rgb: number[]) {
  const p = [0, y0, 0, 4, y0, 0, 4, y1, 0, 0, y1, 0];
  return { p, c: [...rgb, ...rgb, ...rgb, ...rgb] };
}
function geo(parts: { p: number[]; c: number[] }[]) {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  for (const q of parts) { const b = pos.length / 3; pos.push(...q.p); col.push(...q.c); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(col), 3, true));
  g.setIndex(idx);
  return g;
}
const drawn = (g: THREE.BufferGeometry) => { const i = g.getIndex()!; let n = 0; for (let t = 0; t < i.count / 3; t++) if (new Set([i.getX(t * 3), i.getX(t * 3 + 1), i.getX(t * 3 + 2)]).size === 3) n++; return n; };

describe('hideShopGlass', () => {
  test('quita el cristal oscuro del escaparate (2,45 m de alto)', () => {
    const g = geo([quad(10.25, 12.7, [38, 52, 62])]);
    expect(hideShopGlass(g)).toBe(2);
    expect(drawn(g)).toBe(0);
  });
  test('deja el marco, el toldo y el cristal de la tienda de la gasolinera (2,2 m)', () => {
    const g = geo([quad(10.7, 11.05, [58, 58, 62]), quad(10.4, 12.6, [38, 52, 62]), quad(10.25, 12.7, [192, 57, 43])]);
    expect(hideShopGlass(g)).toBe(0);
    expect(drawn(g)).toBe(6);
  });
  test('tiene en cuenta la escala de la malla (posiciones cuantizadas)', () => {
    const g = geo([quad(1.025, 1.27, [38, 52, 62])]);
    expect(hideShopGlass(g, 10)).toBe(2);
  });
});
