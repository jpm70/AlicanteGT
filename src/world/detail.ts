import type * as THREE from 'three';
import { fits, Near, WALK, type ShopSign, type SignMove } from './fronts';

/** Colores (sRGB 0-255) que usaba el generador en las tiendas de planta baja: marcos, toldos y el cristal opaco que las tapaba. */
const FRAMES = [0x3a3a3e, 0x5b4a3a, 0x2a3b4a, 0x6b6b6f], CANVAS = [0xc0392b, 0x2e6f95, 0xe0a526, 0x3b7d4f, 0xefe9d8, 0x8e3b46, 0xd9772b], GLASS = 0x26343e;
/** Cristal de los portales de piedra: se queda, y dice dónde hay uno. */
const DOOR = 0x28343e;
/** Cruz de farmacia, y a qué distancia de la pared la puso el generador. */
const CROSS = 0x13a35c, CROSS_OUT = 0.65;
/** Papel del menú de las pizarras: el generador lo pegó por el lado de la pared (a menos de esto del rótulo) y desde la calle solo se veía una losa negra. */
const MENU = new Set([0xe9e4d2, 0xf2c14e]), MENU_OUT = 0.6, MENU_FLIP = 0.08;
type Vec = { x: number; y: number; z: number };

/**
 * Limpia la malla `Detail` de lo que el generador colgaba delante de los locales: la banda y los postes de carpintería (rectas de punta a punta de la fachada, cruzaban ventanas en cuanto había cuesta),
 * los toldos corridos y el cristal opaco. Ahora cada local lleva los suyos (fronts.ts). Solo cuadros sueltos de esos colores y medidas: las cajas cerradas del mismo color (contenedores, buzones…) no se tocan.
 * Se llama con los colores aún en sRGB. Devuelve dónde están los portales de piedra (x, z de los vértices de su cristal, en metros de mundo) y cuántos triángulos ha quitado.
 */
export async function cleanDetail(g: THREE.BufferGeometry, scale: Vec, offset: Vec, pause: () => Promise<void> = async () => {}): Promise<{ portals: number[]; removed: number }> {
  const pos = g.getAttribute('position'), col = g.getAttribute('color'), idx = g.getIndex(), portals: number[] = [];
  if (!pos || !col || !idx) return { portals, removed: 0 };
  const k = col.normalized || col.array instanceof Float32Array ? 255 : 1, ia = idx.array, uses = new Uint8Array(pos.count), kind = new Uint8Array(pos.count);
  const what = new Map<number, number>([...FRAMES.map((c) => [c, 1] as const), ...CANVAS.map((c) => [c, 2] as const), [GLASS, 3], [DOOR, 4]]);
  for (let i = 0; i < ia.length; i++) if (uses[ia[i]] < 255) uses[ia[i]]++;
  for (let v = 0; v < pos.count; v++) {
    if (v % 65536 === 65535) await pause();
    kind[v] = what.get((Math.round(col.getX(v) * k) << 16) | (Math.round(col.getY(v) * k) << 8) | Math.round(col.getZ(v) * k)) ?? 0;
    if (kind[v] === 4) portals.push(pos.getX(v) * scale.x + offset.x, pos.getZ(v) * scale.z + offset.z);
  }
  let removed = 0;
  for (let t = 0; t < ia.length; t += 3) {
    if (t % 98304 === 98301) await pause();
    const a = ia[t], b = ia[t + 1], c = ia[t + 2], q = kind[a];
    if (!q || q === 4 || kind[b] !== q || kind[c] !== q) continue;
    const y0 = pos.getY(a), y1 = pos.getY(b), y2 = pos.getY(c), h = (Math.max(y0, y1, y2) - Math.min(y0, y1, y2)) * scale.y;
    if (q === 3 ? Math.abs(h - 2.45) > 0.07 : uses[a] > 2 || uses[b] > 2 || uses[c] > 2 || !(q === 1 ? Math.abs(h - 0.35) < 0.08 || Math.abs(h - 3.05) < 0.08 : h > 0.15 && h < 0.5)) continue;
    ia[t + 1] = a; ia[t + 2] = a; removed++;                                                                        // triángulo degenerado: no se dibuja
  }
  if (removed) idx.needsUpdate = true;
  return { portals, removed };
}

/**
 * Lo que cada comercio saca a la acera (pizarra, cajas de fruta, perchero, poste de barbero) se puso respecto a su rótulo: se va con él a su sitio nuevo, y a la altura de la acera de allí.
 * La cruz de farmacia tapaba el rótulo: pasa a colgar en bandera a su lado, de cara a quien viene por la calle. Solo piezas enteras. Devuelve cuántos vértices ha movido.
 */
export async function moveStands(g: THREE.BufferGeometry, scale: Vec, offset: Vec, signs: ShopSign[], moves: SignMove[], ground: (x: number, z: number) => number, pause: () => Promise<void> = async () => {}): Promise<number> {
  const pos = g.getAttribute('position'), col = g.getAttribute('color'), idx = g.getIndex();
  if (!pos || !col || !idx || !moves.length) return 0;
  const near = new Near(moves.flatMap((m) => [signs[m.sign].x, signs[m.sign].z])), own = new Int16Array(pos.count).fill(-1), ia = idx.array, k = col.normalized || col.array instanceof Float32Array ? 255 : 1;
  const base = moves.map((m) => ground(signs[m.sign].x, signs[m.sign].z));
  for (let v = 0; v < pos.count; v++) {
    if (v % 32768 === 32767) await pause();
    const x = pos.getX(v) * scale.x + offset.x, y = pos.getY(v) * scale.y + offset.y, z = pos.getZ(v) * scale.z + offset.z;
    let best = 1e9;
    near.each(x, z, 4.4, (i) => {
      const m = moves[i], s = signs[m.sign], dx = x - s.x, dz = z - s.z, out = dx * m.from[0] + dz * m.from[1], along = Math.abs(dx * m.from[1] - dz * m.from[0]);
      if (out > 0.3 - 0.14 && out < 1.2 && along < s.w / 2 + 1.7 && along < best && y > base[i] - 0.3 && y < base[i] + 3.7) { best = along; own[v] = i; }
    });
  }
  for (let again = true; again; ) {                                                                                 // una pieza que no cabe entera en la zona de un rótulo no es de su tienda
    again = false;
    for (let t = 0; t < ia.length; t += 3) { const a = ia[t], b = ia[t + 1], c = ia[t + 2]; if (own[a] !== own[b] || own[b] !== own[c]) { own[a] = own[b] = own[c] = -1; again = true; } }
    await pause();
  }
  const who: number[] = [], to: number[] = [], stay = new Set<number>();
  for (let v = 0; v < pos.count; v++) {
    const i = own[v]; if (i < 0) continue;
    const m = moves[i], s = signs[m.sign], [fx, fz] = m.from, [tx, tz] = m.to, dx = pos.getX(v) * scale.x + offset.x - s.x, dz = pos.getZ(v) * scale.z + offset.z - s.z;
    let along = dx * fz - dz * fx, out = dx * fx + dz * fz;
    const c = (Math.round(col.getX(v) * k) << 16) | (Math.round(col.getY(v) * k) << 8) | Math.round(col.getZ(v) * k);
    if (MENU.has(c) && out < MENU_OUT) out += MENU_FLIP;
    if (c === CROSS) { const edge = (s.w * m.size) / 2 + 0.2, a = along; along = (m.sign & 1 ? edge : -edge) - (out - CROSS_OUT + 0.14); out = CROSS_OUT + a; }
    const x = m.x + along * tz + out * tx, z = m.z - along * tx + out * tz, p = [(x - offset.x) / scale.x, pos.getY(v) + (ground(x, z) + WALK - base[i]) / scale.y, (z - offset.z) / scale.z];
    if (!fits(pos, ...p)) stay.add(i);
    who.push(v); to.push(...p);
  }
  let moved = 0;
  who.forEach((v, j) => { if (!stay.has(own[v])) { pos.setXYZ(v, to[j * 3], to[j * 3 + 1], to[j * 3 + 2]); moved++; } });
  if (moved) pos.needsUpdate = true;
  return moved;
}
