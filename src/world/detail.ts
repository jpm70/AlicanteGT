import type * as THREE from 'three';
import { ALWAYS, BARE, FORGED, GLAZED, type Balconies } from './balconies';
import { fits, Near, WALK, type ShopSign, type SignMove } from './fronts';

/** Colores (sRGB 0-255) que usaba el generador en las tiendas de planta baja: marcos, toldos y el cristal opaco que las tapaba. */
const FRAMES = [0x3a3a3e, 0x5b4a3a, 0x2a3b4a, 0x6b6b6f], CANVAS = [0xc0392b, 0x2e6f95, 0xe0a526, 0x3b7d4f, 0xefe9d8, 0x8e3b46, 0xd9772b], GLASS = 0x26343e;
/** Cristal de los portales de piedra: se queda, y dice dónde hay uno. */
const DOOR = 0x28343e;
/** Cruz de farmacia, y a qué distancia de la pared la puso el generador. */
const CROSS = 0x13a35c, CROSS_OUT = 0.65;
/** Papel del menú de las pizarras: el generador lo pegó por el lado de la pared (a menos de esto del rótulo) y desde la calle solo se veía una losa negra. */
const MENU = new Set([0xe9e4d2, 0xf2c14e]), MENU_OUT = 0.6, MENU_FLIP = 0.08;
/** Losa y panel negro de los balcones del generador: cajas de dos colores que no usa nada más. */
const OLD_BALCONY = [0xc4beb2, 0x3a3c40];
/** Paneles opacos que los edificios singulares llevaban por barandilla (hierro de los balcones, vidrio de las terrazas del PAU 5 y su pasamanos, que se quita sin más) y los colores de las losas en que se apoyan. */
const IRON = [0x2b2f33, 0x1e1e20], PANE = 0x9eb2b8, RIM = 0xe2e2de, LEDGES = [0xf0e6c8, 0xf3e7d8, 0xe4ddca, 0xf2f1ec];
/** Ayuntamiento: el color de sus huecos y paneles, y la piedra que pasan a tener las losas. */
const SHADE = 0x33383d, STONE = 0xd2bb8e;
/** Una caja suelta de la malla: su primer vértice, los demás, color, centro, base, alto, ancho, grosor y dirección del ancho. */
interface Crate { b: number; vs: number[]; q: number; x: number; z: number; y: number; h: number; w: number; d: number; tx: number; tz: number }
type Vec = { x: number; y: number; z: number };
/** Color de cada vértice (0xRRGGBB, sRGB); si son bytes, que es como vienen en las teselas, directo de la memoria. */
const hexes = (col: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): ((v: number) => number) => {
  const a = col.array, i = 'data' in col ? { step: col.data.stride, from: col.offset } : { step: col.itemSize, from: 0 }, k = col.normalized || a instanceof Float32Array ? 255 : 1;
  if (a instanceof Uint8Array) return (v) => { const o = v * i.step + i.from; return (a[o] << 16) | (a[o + 1] << 8) | a[o + 2]; };
  return (v) => (Math.round(col.getX(v) * k) << 16) | (Math.round(col.getY(v) * k) << 8) | Math.round(col.getZ(v) * k);
};

/**
 * Limpia la malla `Detail` de lo que el generador colgaba delante de los locales: la banda y los postes de carpintería (rectas de punta a punta de la fachada, cruzaban ventanas en cuanto había cuesta),
 * los toldos corridos y el cristal opaco. Ahora cada local lleva los suyos (fronts.ts). También los balcones, que ahora son otros (balconies.ts), salvo que se pida dejarlos. Solo cuadros sueltos de esos colores y medidas: las cajas cerradas del mismo color (contenedores, buzones…) no se tocan.
 * Se llama con los colores aún en sRGB. Devuelve dónde están los portales de piedra (x, z de los vértices de su cristal, en metros de mundo) y cuántos triángulos ha quitado.
 */
export async function cleanDetail(g: THREE.BufferGeometry, scale: Vec, offset: Vec, pause: () => Promise<void> = async () => {}, balconies = true): Promise<{ portals: number[]; removed: number }> {
  const pos = g.getAttribute('position'), col = g.getAttribute('color'), idx = g.getIndex(), portals: number[] = [];
  if (!pos || !col || !idx) return { portals, removed: 0 };
  const hex = hexes(col), ia = idx.array, uses = new Uint8Array(pos.count), kind = new Uint8Array(pos.count);
  const what = new Map<number, number>([...FRAMES.map((c) => [c, 1] as const), ...CANVAS.map((c) => [c, 2] as const), [GLASS, 3], [DOOR, 4], ...(balconies ? OLD_BALCONY : []).map((c) => [c, 5] as const)]);
  for (let i = 0; i < ia.length; i++) if (uses[ia[i]] < 255) uses[ia[i]]++;
  for (let v = 0; v < pos.count; v++) {
    if (v % 65536 === 65535) await pause();
    kind[v] = what.get(hex(v)) ?? 0;
    if (kind[v] === 4) portals.push(pos.getX(v) * scale.x + offset.x, pos.getZ(v) * scale.z + offset.z);
  }
  let removed = 0;
  for (let t = 0; t < ia.length; t += 3) {
    if (t % 98304 === 98301) await pause();
    const a = ia[t], b = ia[t + 1], c = ia[t + 2], q = kind[a];
    if (!q || q === 4 || kind[b] !== q || kind[c] !== q) continue;
    const y0 = pos.getY(a), y1 = pos.getY(b), y2 = pos.getY(c), h = (Math.max(y0, y1, y2) - Math.min(y0, y1, y2)) * scale.y;
    if (q === 5 ? false : q === 3 ? Math.abs(h - 2.45) > 0.07 : uses[a] > 2 || uses[b] > 2 || uses[c] > 2 || !(q === 1 ? Math.abs(h - 0.35) < 0.08 || Math.abs(h - 3.05) < 0.08 : h > 0.15 && h < 0.5)) continue;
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
  const near = new Near(moves.flatMap((m) => [signs[m.sign].x, signs[m.sign].z])), own = new Int16Array(pos.count).fill(-1), ia = idx.array, hex = hexes(col);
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
    const c = hex(v);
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

/**
 * Quita de la malla de edificios singulares los paneles que hacían de barandilla y devuelve en su sitio una de verdad. Cada panel es una caja suelta muy delgada; hacia dónde mira y cuánto vuela
 * se sabe por las esquinas de la losa en la que se apoya. En el Ayuntamiento la losa era un bloque de hierro con el panel en medio: pasa a ser de piedra y la barandilla, a su borde. Con los colores aún en sRGB.
 */
export async function takeRails(g: THREE.BufferGeometry, scale: Vec, offset: Vec, pause: () => Promise<void> = async () => {}): Promise<Balconies> {
  const pos = g.getAttribute('position'), col = g.getAttribute('color'), idx = g.getIndex(), out: Balconies = { at: [], look: [] };
  if (!pos || !col || !idx) return out;
  const k = col.normalized || col.array instanceof Float32Array ? 255 : 1, hex = hexes(col), ia = idx.array, up = new Map<number, number>(), kind = new Uint8Array(pos.count), ledge: number[] = [], high: number[] = [];
  const what = new Map<number, number>([...IRON.map((c) => [c, 1] as const), [PANE, 2], [RIM, 3], ...LEDGES.map((c) => [c, 4] as const), [SHADE, 5]]), root = (v: number) => { while (up.get(v) !== v) v = up.get(v)!; return v; };
  for (let v = 0; v < pos.count; v++) {
    if (v % 65536 === 65535) await pause();
    const q = kind[v] = what.get(hex(v)) ?? 0;
    if (q === 4) { ledge.push(pos.getX(v) * scale.x + offset.x, pos.getZ(v) * scale.z + offset.z); high.push(pos.getY(v) * scale.y + offset.y); } else if (q) up.set(v, v);
  }
  if (!up.size) return out;
  for (let t = 0; t < ia.length; t += 3) {                                                                          // cajas sueltas: triángulos unidos por sus vértices
    if (t % 98304 === 98301) await pause();
    if (!up.has(ia[t])) continue;
    const a = root(ia[t]); for (const v of [ia[t + 1], ia[t + 2]]) if (up.has(v)) up.set(root(v), a);
  }
  const groups = new Map<number, number[]>(), boxes: Crate[] = [], gone = new Set<number>(), near = new Near(ledge);
  for (const v of up.keys()) { const b = root(v), l = groups.get(b); if (l) l.push(v); else groups.set(b, [v]); }
  for (const [b, vs] of groups) {
    if (vs.length < 8) continue;
    const P = vs.map((v) => [pos.getX(v) * scale.x + offset.x, pos.getY(v) * scale.y + offset.y, pos.getZ(v) * scale.z + offset.z]), y0 = Math.min(...P.map((p) => p[1])), h = Math.max(...P.map((p) => p[1])) - y0;
    const foot = P.filter((p) => p[1] < y0 + h / 2), [ax, , az] = foot[0], far = foot.slice(1).map((p) => ({ p, d: Math.hypot(p[0] - ax, p[2] - az) })).sort((a, c) => a.d - c.d);
    if (foot.length !== 4 || far[1].d < 0.8) continue;
    const w = far[1].d; boxes.push({ b, vs, q: kind[b], x: P.reduce((s, p) => s + p[0], 0) / P.length, z: P.reduce((s, p) => s + p[2], 0) / P.length, y: y0, h, w, d: far[0].d, tx: (far[1].p[0] - ax) / w, tz: (far[1].p[2] - az) / w });
  }
  const put = (c: Crate, e: number, back: number, depth: number, y: number, high: number, rail: number, iron: number) => {      // e: de qué lado queda la calle; back: del centro de la caja a la pared
    const tx = c.tx * e, tz = c.tz * e, nx = -tz, nz = tx;
    out.at.push(c.x - nx * back - (tx * c.w) / 2, y, c.z - nz * back - (tz * c.w) / 2, nx, nz, c.w, depth, high); out.look.push(rail, iron, 0, BARE | ALWAYS, Math.round(Math.abs(c.x * 7 + c.z * 13)) & 255, 0, 0, 0);
  };
  for (const c of boxes) {
    if (c.q === 1 && c.h < 0.4 && c.d > 0.6) {                                                                       // Ayuntamiento
      const by = boxes.filter((o) => o.q === 5 && Math.abs(o.y - c.y - c.h) < 0.5 && Math.hypot(o.x - c.x, o.z - c.z) < 0.8), panel = by.find((o) => o.h < 1.2), door = by.find((o) => o.h > 2);
      if (!panel || !door) continue;
      gone.add(panel.b); for (const v of c.vs) col.setXYZ(v, (STONE >> 16) / k, ((STONE >> 8) & 255) / k, (STONE & 255) / k);
      put(c, (c.x - door.x) * -c.tz + (c.z - door.z) * c.tx > 0 ? 1 : -1, c.d / 2, c.d, c.y + c.h, 1, FORGED, 0);
      continue;
    }
    if (c.q === 5 || c.d > 0.15) continue;                                                                           // las teselas redondean a unos 5 cm: un panel puede tener grosor cero
    if (c.q === 3) { if (c.h < 0.15) gone.add(c.b); continue; }
    if (c.q === 1 ? c.h < 0.7 || c.h > 0.9 : c.h < 0.95 || c.h > 1.15) continue;
    let lo = 0, hi = 0;
    near.each(c.x, c.z, c.w / 2 + 1.8, (i, px, pz) => {
      if (high[i] > c.y + 0.06 || high[i] < c.y - 0.4 || Math.abs(Math.abs((px - c.x) * c.tx + (pz - c.z) * c.tz) - c.w / 2) > 0.2) return;
      const e = (px - c.x) * -c.tz + (pz - c.z) * c.tx; if (Math.abs(e) > 1.7) return;
      lo = Math.min(lo, e); hi = Math.max(hi, e);
    });
    const depth = Math.max(-lo, hi);
    if (depth < 0.3) continue;
    gone.add(c.b); put(c, hi > -lo ? -1 : 1, depth, depth, c.y, c.q === 1 ? 0.95 : 1.12, c.q === 1 ? FORGED : GLAZED, c.q === 1 ? 0 : 2);      // la pared queda del lado en que más se extiende la losa
  }
  if (!out.at.length) return out;
  for (let t = 0; t < ia.length; t += 3) if (up.has(ia[t]) && gone.has(root(ia[t]))) { ia[t + 1] = ia[t]; ia[t + 2] = ia[t]; }
  idx.needsUpdate = true; col.needsUpdate = true;
  return out;
}
