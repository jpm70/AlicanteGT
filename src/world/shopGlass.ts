import type * as THREE from 'three';

/** Color (sRGB 0-255) del cristal opaco que el generador ponía delante de cada escaparate de planta baja. */
const GLASS = [38, 52, 62];
/** Alto de ese cristal (de 0,25 a 2,7 m sobre la acera): el de la tienda de las gasolineras mide 2,2 m y se conserva. */
const GLASS_H = 2.45;

/**
 * Quita de la capa `Detail` el cristal oscuro y opaco que el generador ponía 7 cm por delante de los escaparates
 * (de antes de que la fachada dibujara la mercancía): tapaba los escaparates y se veía como una capa negra.
 * Deja el marco y el toldo. Se llama con los colores aún en sRGB. Devuelve cuántos triángulos ha quitado.
 */
export function hideShopGlass(g: THREE.BufferGeometry, scaleY = 1): number {
  const pos = g.getAttribute('position'), col = g.getAttribute('color');
  if (!pos || !col) return 0;
  const k = col.normalized || col.array instanceof Float32Array ? 255 : 1;
  const isGlass = (v: number) => Math.abs(col.getX(v) * k - GLASS[0]) < 1.5 && Math.abs(col.getY(v) * k - GLASS[1]) < 1.5 && Math.abs(col.getZ(v) * k - GLASS[2]) < 1.5;
  const idx = g.getIndex();
  const tris = idx ? idx.count / 3 : pos.count / 3;
  const vert = (t: number, j: number) => (idx ? idx.getX(t * 3 + j) : t * 3 + j);
  let removed = 0;
  for (let t = 0; t < tris; t++) {
    const a = vert(t, 0), b = vert(t, 1), c = vert(t, 2);
    if (!isGlass(a) || !isGlass(b) || !isGlass(c)) continue;
    const ys = [pos.getY(a), pos.getY(b), pos.getY(c)];
    const dy = (Math.max(...ys) - Math.min(...ys)) * scaleY;
    if (Math.abs(dy - GLASS_H) > 0.03) continue;
    if (idx) { idx.setX(t * 3 + 1, a); idx.setX(t * 3 + 2, a); }      // triángulo degenerado: no se dibuja
    else { for (const v of [b, c]) pos.setXYZ(v, pos.getX(a), pos.getY(a), pos.getZ(a)); }
    removed++;
  }
  if (removed) { if (idx) idx.needsUpdate = true; else pos.needsUpdate = true; }
  return removed;
}
