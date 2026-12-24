import * as THREE from 'three';
import type { BusRoute } from './traffic';

const COLS = 3, CELL_W = 512, CELL_H = 64;
const DOT_W = 192, DOT_H = 16;                 // resolución de la matriz de puntos de cada rótulo

/** Celdas fijas del atlas (los planos del autobús las usan por índice): 0/1 fuera de servicio (rótulo y referencia vacía), 2/3 «ALICANTE», 4 logotipo, 5 accesibilidad, 6 estrella. */
export const CELL_OUT = 0, CELL_CITY = 2, CELL_LOGO = 4, CELL_WHEEL = 5, CELL_STAR = 6;
/** Decales de emergencias: 7 «POLICÍA LOCAL», 8 «GOIR», 9 escudo, 10 tira de ajedrezado, 11 «AMBULANCIA», 12 «S.V.A.», 13 estrella de la vida. */
export const CELL_POL = 7, CELL_GOIR = 8, CELL_BADGE = 9, CELL_CHECK = 10, CELL_AMB = 11, CELL_SVA = 12, CELL_LIFE = 13, CELL_BOM = 14, CELL_BOMC = 15, CELL_GRUA = 16, CELL_TAXI = 17, CELL_TAXI2 = 18;
/** 32 matrículas distintas a continuación; después, dos celdas por línea (rótulo completo + solo el número). */
export const PLATE0 = 19, PLATES = 32, ROUTES0 = PLATE0 + PLATES;
export const SIGN_COLS = COLS;

/** Destino a mostrar: el de OSM (`to`) o, si falta, el último tramo del nombre de la ruta («03: Ciudad de Asís ⇄ Colonia Requena»). */
export function destinationOf(r: BusRoute): string {
  if (r.to) return r.to;
  const body = r.name.replace(/^[^:]*:\s*/, '');
  const parts = body.split(/\s*(?:=>|<=>|[⇄⇆⇒⇐⇔↔→⟷–—]|\s-\s)\s*/).filter(Boolean);
  return (parts[parts.length - 1] ?? body).replace(/\([^)]*\)/g, '').trim();
}

export function refOf(r: BusRoute): string { return r.ref.replace(/^Línea\s*/i, '').trim(); }

/** Rótulo de la línea: «03 COLONIA REQUENA». */
export function signTextOf(r: BusRoute): string {
  return `${refOf(r)} ${destinationOf(r)}`.trim().toUpperCase();
}

export type CellSpec = { k: 'led'; t: string } | { k: 'plate'; t: string } | { k: 'logo' } | { k: 'wheel' } | { k: 'star' } | { k: 'decal'; id: 'pol' | 'goir' | 'badge' | 'check' | 'amb' | 'sva' | 'life' | 'bom' | 'bomc' | 'grua' | 'taxi' | 'taxi2' };

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Matrícula española aleatoria («1234 KBC»; sin vocales ni Ñ/Q, como las reales). */
function plateText(r: () => number): string {
  const L = 'BCDFGHJKLMNPRSTVWXYZ';
  return `${String(Math.floor(r() * 10000)).padStart(4, '0')} ${L[Math.floor(r() * L.length)]}${L[Math.floor(r() * L.length)]}${L[Math.floor(r() * L.length)]}`;
}

/** Celdas del atlas y la celda de cada ruta (la del rótulo completo; el número solo está en la siguiente). */
export function buildSignCells(routes: BusRoute[]): { cells: CellSpec[]; cellOf: number[] } {
  const cells: CellSpec[] = [{ k: 'led', t: 'FUERA DE SERVICIO' }, { k: 'led', t: '' }, { k: 'led', t: 'ALICANTE' }, { k: 'led', t: '' }, { k: 'logo' }, { k: 'wheel' }, { k: 'star' },
    { k: 'decal', id: 'pol' }, { k: 'decal', id: 'goir' }, { k: 'decal', id: 'badge' }, { k: 'decal', id: 'check' }, { k: 'decal', id: 'amb' }, { k: 'decal', id: 'sva' }, { k: 'decal', id: 'life' }, { k: 'decal', id: 'bom' }, { k: 'decal', id: 'bomc' }, { k: 'decal', id: 'grua' }, { k: 'decal', id: 'taxi' }, { k: 'decal', id: 'taxi2' }];
  const r = rng(99);
  for (let i = 0; i < PLATES; i++) cells.push({ k: 'plate', t: plateText(r) });
  const idx = new Map<string, number>();
  const cellOf = routes.map((rt) => {
    const t = signTextOf(rt);
    let c = idx.get(t);
    if (c === undefined) { c = cells.length; cells.push({ k: 'led', t }, { k: 'led', t: refOf(rt).toUpperCase() }); idx.set(t, c); }
    return c;
  });
  return { cells, cellOf };
}

const BACK = '#0a0703';
let panels: Uint32Array[] | null = null;
/** Panel de puntos entero, apagado y encendido. Se dibujan una vez y cada rótulo copia de uno u otro: punto a punto eran más de 300.000 círculos y la carga se paraba un cuarto de segundo. */
function ledPanels(): Uint32Array[] {
  return panels ??= ['#2a1b05', '#ffb21a'].map((color) => {
    const cv = document.createElement('canvas'), c = cv.getContext('2d')!, px = CELL_W / DOT_W, py = CELL_H / DOT_H;
    cv.width = CELL_W; cv.height = CELL_H;
    c.fillStyle = BACK; c.fillRect(0, 0, CELL_W, CELL_H);
    c.fillStyle = color;
    for (let y = 0; y < DOT_H; y++) for (let x = 0; x < DOT_W; x++) { c.beginPath(); c.arc((x + 0.5) * px, (y + 0.5) * py, Math.min(px, py) * 0.38, 0, Math.PI * 2); c.fill(); }
    return new Uint32Array(c.getImageData(0, 0, CELL_W, CELL_H).data.buffer);
  });
}

/** Atlas: rótulos LED ámbar (matriz de puntos), matrículas, logotipo SubÚs, símbolo de accesibilidad y estrella; COLS columnas.
 *  Lo que no es LED se dibuja en la franja central de la celda (u de 0,25 a 0,75 o, los cuadrados, de 0,4375 a 0,5625). */
export function createSignAtlas(cells: CellSpec[]): { texture: THREE.CanvasTexture; rows: number } {
  const rows = Math.ceil(cells.length / COLS);
  const cv = document.createElement('canvas');
  cv.width = CELL_W * COLS; cv.height = CELL_H * rows;
  const c = cv.getContext('2d')!;
  c.fillStyle = BACK; c.fillRect(0, 0, cv.width, cv.height);
  const mini = document.createElement('canvas');
  mini.width = DOT_W; mini.height = DOT_H;
  const m = mini.getContext('2d', { willReadFrequently: true })!;
  const img = c.createImageData(CELL_W, CELL_H), out = new Uint32Array(img.data.buffer);

  const led = (txt: string, ox: number, oy: number) => {
    m.clearRect(0, 0, DOT_W, DOT_H);
    m.fillStyle = '#fff'; m.textBaseline = 'middle';
    m.font = 'bold 13px "Arial Narrow", Arial, sans-serif';
    const w = m.measureText(txt).width;
    m.save();
    const sx = Math.min(1, (DOT_W - 6) / Math.max(w, 1));            // se comprime en horizontal si no cabe
    m.translate((DOT_W - w * sx) / 2, DOT_H / 2 + 0.5); m.scale(sx, 1);
    m.fillText(txt, 0, 0);
    m.restore();
    const data = m.getImageData(0, 0, DOT_W, DOT_H).data;
    const [off, on] = ledPanels();
    for (let y = 0, k = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++, k++) {
      const dot = Math.floor(((y + 0.5) * DOT_H) / CELL_H) * DOT_W + Math.floor(((x + 0.5) * DOT_W) / CELL_W);
      out[k] = (data[dot * 4 + 3] > 0.45 * 255 ? on : off)[k];           // punto encendido / apagado
    }
    c.putImageData(img, ox, oy);
  };
  const roundRect = (x: number, y: number, w: number, h: number, r: number) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };

  cells.forEach((cell, i) => {
    const ox = (i % COLS) * CELL_W, oy = Math.floor(i / COLS) * CELL_H;
    const cx = ox + CELL_W / 2;
    if (cell.k === 'led') { led(cell.t, ox, oy); return; }
    c.fillStyle = '#ffffff'; c.fillRect(ox, oy, CELL_W, CELL_H);
    if (cell.k === 'decal') {                                           // decales de coches de emergencia (franja central de la celda, o cuadrado de 64 px)
      const NAVY = '#142a6e', sx0 = cx - 128;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      if (cell.id === 'pol') {
        c.fillStyle = NAVY; c.fillRect(sx0, oy, 256, CELL_H);
        c.fillStyle = '#ffffff'; c.font = 'bold 30px "Arial Narrow", Arial, sans-serif'; c.fillText('POLICÍA LOCAL', cx, oy + 23);
        c.fillStyle = '#ffd21a'; c.font = 'bold 22px "Arial Narrow", Arial, sans-serif'; c.fillText('ALICANTE', cx, oy + 49);
      } else if (cell.id === 'goir') {
        c.fillStyle = '#ffffff'; c.fillRect(sx0, oy, 256, CELL_H);
        c.fillStyle = NAVY; c.font = 'bold 48px "Arial Narrow", Arial, sans-serif'; c.fillText('GOIR', cx, oy + 34);
      } else if (cell.id === 'badge') {                                 // escudo: anillo dorado, centro azul y blasón claro
        const x = cx, y = oy + 32;
        c.fillStyle = '#ffffff'; c.fillRect(cx - 32, oy, 64, CELL_H);
        c.fillStyle = '#d4a21a'; c.beginPath(); c.arc(x, y, 30, 0, Math.PI * 2); c.fill();
        c.fillStyle = NAVY; c.beginPath(); c.arc(x, y, 23, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#ece4cc'; c.beginPath(); c.moveTo(x - 11, y - 11); c.lineTo(x + 11, y - 11); c.lineTo(x + 11, y + 2); c.quadraticCurveTo(x, y + 18, x - 11, y + 2); c.closePath(); c.fill();
        c.fillStyle = '#b8201c'; c.fillRect(x - 3, y - 8, 6, 14); c.fillRect(x - 8, y - 3, 16, 5);
      } else if (cell.id === 'check') {                                 // ajedrezado azul y blanco: 38 columnas x 2 filas
        const cols = 38, cw = 256 / cols;
        for (let q = 0; q < cols; q++) for (let w = 0; w < 2; w++) { c.fillStyle = (q + w) % 2 ? '#ffffff' : NAVY; c.fillRect(sx0 + q * cw, oy + w * 32, cw + 0.6, 32); }
      } else if (cell.id === 'amb') {
        c.fillStyle = '#c4161c'; c.fillRect(sx0, oy, 256, CELL_H);
        c.fillStyle = '#ffffff'; c.font = 'bold 40px "Arial Narrow", Arial, sans-serif'; c.fillText('AMBULANCIA', cx, oy + 34);
      } else if (cell.id === 'bom') {
        c.fillStyle = '#b01a1a'; c.fillRect(sx0, oy, 256, CELL_H);
        c.fillStyle = '#ffffff'; c.font = 'bold 46px "Arial Narrow", Arial, sans-serif'; c.fillText('BOMBEROS', cx, oy + 35);
      } else if (cell.id === 'grua') {
        c.fillStyle = '#17306b'; c.fillRect(sx0, oy, 256, CELL_H);
        c.fillStyle = '#ffffff'; c.font = 'bold 32px "Arial Narrow", Arial, sans-serif'; c.fillText('GRÚA MUNICIPAL', cx, oy + 22);
        c.fillStyle = '#ffd21a'; c.font = 'bold 22px "Arial Narrow", Arial, sans-serif'; c.fillText('ALICANTE', cx, oy + 48);
      } else if (cell.id === 'taxi') {                                  // taxi de Alicante: blanco con una franja diagonal azul en las puertas (se dibuja en un lienzo virtual de 256×142 y se estira a la celda)
        c.save(); c.beginPath(); c.rect(sx0, oy, 256, CELL_H); c.clip();
        c.translate(sx0, oy); c.scale(1, CELL_H / 142);
        c.fillStyle = '#1a55c8'; c.beginPath(); c.moveTo(14, 0); c.lineTo(92, 0); c.lineTo(242, 142); c.lineTo(164, 142); c.closePath(); c.fill();
        c.restore();
      } else if (cell.id === 'taxi2') {                                 // escudo de Alicante y rótulo ALICANTE
        const x = sx0 + 34, y = oy + 32;
        c.fillStyle = '#d4a21a'; c.beginPath(); c.moveTo(x - 20, y - 24); c.lineTo(x + 20, y - 24); c.lineTo(x + 20, y + 6); c.quadraticCurveTo(x + 20, y + 26, x, y + 30); c.quadraticCurveTo(x - 20, y + 26, x - 20, y + 6); c.closePath(); c.fill();
        c.fillStyle = '#b8201c'; c.fillRect(x - 15, y - 19, 30, 17);
        c.fillStyle = '#1f7a3a'; c.beginPath(); c.moveTo(x - 15, y); c.lineTo(x + 15, y); c.lineTo(x + 15, y + 6); c.quadraticCurveTo(x + 15, y + 21, x, y + 24); c.quadraticCurveTo(x - 15, y + 21, x - 15, y + 6); c.closePath(); c.fill();
        c.fillStyle = '#d4a21a'; c.fillRect(x - 4, y - 14, 8, 9);
        c.fillStyle = '#111111'; c.font = 'bold 40px "Arial Narrow", Arial, sans-serif'; c.textAlign = 'left'; c.fillText('ALICANTE', sx0 + 68, oy + 36); c.textAlign = 'center';
      } else if (cell.id === 'bomc') {
        c.fillStyle = '#b01a1a'; c.fillRect(sx0, oy, 256, CELL_H);
        c.fillStyle = '#ffd21a'; c.font = 'bold 24px "Arial Narrow", Arial, sans-serif'; c.fillText('CONSORCIO PROVINCIAL', cx, oy + 20);
        c.fillStyle = '#ffffff'; c.font = 'bold 28px "Arial Narrow", Arial, sans-serif'; c.fillText('ALICANTE', cx, oy + 47);
      } else if (cell.id === 'sva') {
        c.fillStyle = '#ffffff'; c.fillRect(sx0, oy, 256, CELL_H);
        c.fillStyle = '#1b4fa0'; c.font = 'italic bold 52px Arial, sans-serif'; c.fillText('S.V.A.', cx, oy + 34);
      } else {                                                          // estrella de la vida: seis brazos azules y vara blanca
        const x = cx, y = oy + 32;
        c.fillStyle = '#ffffff'; c.fillRect(cx - 32, oy, 64, CELL_H);
        c.save(); c.translate(x, y); c.fillStyle = '#1b4fa0';
        for (let k = 0; k < 3; k++) { c.save(); c.rotate((k * Math.PI) / 3); c.fillRect(-4.6, -29, 9.2, 58); c.restore(); }
        c.strokeStyle = '#ffffff'; c.lineWidth = 3.2; c.lineCap = 'round';
        c.beginPath(); c.moveTo(0, -23); c.lineTo(0, 23); c.stroke();
        c.lineWidth = 2.4; c.beginPath(); c.moveTo(-7, -10); c.quadraticCurveTo(7, -6, -7, 0); c.quadraticCurveTo(7, 5, -7, 11); c.stroke();
        c.restore();
      }
      c.textAlign = 'start'; c.textBaseline = 'alphabetic';
      return;
    }
    if (cell.k === 'plate') {                                           // matrícula blanca con banda azul europea
      const x = cx - 128, w = 256;
      c.fillStyle = '#1a1a1a'; roundRect(x, oy + 2, w, CELL_H - 4, 7); c.fill();
      c.fillStyle = '#f4f4f0'; roundRect(x + 3, oy + 5, w - 6, CELL_H - 10, 5); c.fill();
      c.fillStyle = '#1b4aa8'; roundRect(x + 3, oy + 5, 34, CELL_H - 10, 5); c.fill();
      c.fillStyle = '#ffd400';
      for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; c.beginPath(); c.arc(x + 20 + Math.cos(a) * 11, oy + 22 + Math.sin(a) * 11, 1.8, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = '#fff'; c.font = 'bold 15px Arial, sans-serif'; c.textAlign = 'center'; c.fillText('E', x + 20, oy + 52);
      c.fillStyle = '#111'; c.font = 'bold 40px "Arial Narrow", Arial, sans-serif'; c.textBaseline = 'middle';
      c.fillText(cell.t, x + 37 + (w - 43) / 2, oy + CELL_H / 2 + 2);
      c.textAlign = 'start';
    } else if (cell.k === 'logo') {                                     // SubÚs: nombre en blanco sobre las ventanillas oscuras (como en los autobuses reales), sin logotipo copiado
      c.fillStyle = '#05080c'; c.fillRect(cx - 128, oy, 256, CELL_H);   // fondo del color del cristal
      c.fillStyle = '#f4f5f6'; c.font = 'italic bold 40px "Arial Narrow", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('SubÚs', cx, oy + 24);
      c.fillStyle = '#d9dde2'; c.font = 'bold 15px Arial, sans-serif';
      c.fillText('ALICANTE · TRANSPORTE URBANO', cx, oy + 52);
      c.textAlign = 'start';
    } else if (cell.k === 'wheel') {                                    // símbolo de accesibilidad: cuadrado azul con silla de ruedas
      const s = 56, x = cx - s / 2, y = oy + 4;
      c.fillStyle = '#1a56a8'; roundRect(x, y, s, s, 6); c.fill();
      c.strokeStyle = '#fff'; c.fillStyle = '#fff'; c.lineWidth = 3.4; c.lineCap = 'round';
      c.beginPath(); c.arc(x + 24, y + 12, 4, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.moveTo(x + 24, y + 19); c.lineTo(x + 24, y + 33); c.lineTo(x + 36, y + 33); c.lineTo(x + 40, y + 45); c.stroke();
      c.beginPath(); c.moveTo(x + 24, y + 25); c.lineTo(x + 35, y + 25); c.stroke();
      c.beginPath(); c.arc(x + 25, y + 38, 11, Math.PI * 0.75, Math.PI * 2.1); c.stroke();
    } else {                                                            // estrella de tres puntas dentro de un círculo plateado (marca del vehículo)
      const x = cx, y = oy + 32, R = 27;
      c.fillStyle = '#b9bdc2'; c.beginPath(); c.arc(x, y, R, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#2a2d31'; c.lineWidth = 3;
      c.beginPath(); c.arc(x, y, R - 3, 0, Math.PI * 2); c.stroke();
      c.lineWidth = 4.2; c.lineCap = 'round';
      for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + (k * 2 * Math.PI) / 3; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * (R - 5), y + Math.sin(a) * (R - 5)); c.stroke(); }
    }
  });
  const texture = new THREE.CanvasTexture(cv);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return { texture, rows };
}
