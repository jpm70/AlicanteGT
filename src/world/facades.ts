import * as THREE from 'three';

/**
 * Atlas procedimental de fachadas mediterráneas: una columna por estilo y dos filas, la planta tipo (abajo) y las plantas bajas sin tienda (arriba: portales, garajes, ventanas con reja…).
 * Cada celda = 1 tramo de 3,2 m x 1 planta de 3,1 m. Las tiendas las dibuja el sombreador (walls.ts) con las fichas de fronts.ts.
 *  - map : color casi blanco (se multiplica por el color del edificio).
 *  - mask: ventanas (blanco) para el brillo nocturno.
 */
export const FACADE_STYLES = 11;       // 0 ensanche clásico · 1 moderno · 2 casco antiguo · 3 bloque residencial · 4 y 8 como 0 · 5 y 7 como 3 · 6 como 1 · 9 = bloque de playa con terrazas acristaladas · 10 = torre de playa crema con paños azul marino
const CELL = 256;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

type Ctx = CanvasRenderingContext2D;

function plaster(c: Ctx, x: number, y: number, r: () => number) {
  c.fillStyle = '#f2efe9';
  c.fillRect(x, y, CELL, CELL);
  for (let i = 0; i < 700; i++) {
    const v = 222 + Math.floor(r() * 26);
    c.fillStyle = `rgba(${v},${v - 2},${v - 8},0.35)`;
    c.fillRect(x + r() * CELL, y + r() * CELL, 1 + r() * 2, 1 + r() * 2);
  }
}

/** Rectángulos de cristal en coordenadas del atlas: sirven para marcar el vidrio «limpio» (sin marcos ni persianas pintados encima) y su posición dentro del hueco. */
let GLASS_RECTS: [number, number, number, number][] = [];

function glass(c: Ctx, m: Ctx, x: number, y: number, w: number, h: number) {
  const tr = c.getTransform(); GLASS_RECTS.push([Math.round(tr.e + x), Math.round(tr.f + y), w, h]);
  const g = c.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#5a6b82');
  g.addColorStop(1, '#27313f');
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
  m.fillStyle = '#fff';
  m.fillRect(x, y, w, h);
}

function frame(c: Ctx, x: number, y: number, w: number, h: number, t: number, col: string) {
  c.strokeStyle = col;
  c.lineWidth = t;
  c.strokeRect(x, y, w, h);
}

/** Planta tipo de cada estilo. */
function drawCell(style0: number, c: Ctx, m: Ctx, ox: number, oy: number, r: () => number) {
  const style = style0 === 4 || style0 === 8 ? 0 : style0 === 5 || style0 === 7 ? 3 : style0 === 6 ? 1 : style0;
  c.save();
  m.save();
  c.translate(ox, oy);
  m.translate(ox, oy);
  plaster(c, 0, 0, r);
  m.fillStyle = '#000';
  m.fillRect(0, 0, CELL, CELL);

  if (style === 0) {
    // ensanche clásico: ventana alta con persiana y balcón de hierro
    const wx = 82, wy = 36, ww = 92, wh = 170;
    c.fillStyle = '#d8d2c6';
    c.fillRect(wx - 10, wy - 12, ww + 20, wh + 24); // moldura
    glass(c, m, wx, wy, ww, wh);
    c.fillStyle = '#4f7a52'; // persiana verde recogida
    c.fillRect(wx, wy, ww, 26);
    for (let i = 0; i < 5; i++) c.fillRect(wx, wy + 30 + i * 5, ww, 1);
    frame(c, wx, wy, ww, wh, 5, '#f3f1ea');
    c.fillStyle = '#f3f1ea';
    c.fillRect(wx + ww / 2 - 2, wy, 4, wh);
    // balcón
    c.fillStyle = '#c9c3b6';
    c.fillRect(wx - 26, 212, ww + 52, 12);
    c.fillStyle = '#2b2b30';
    for (let i = 0; i <= 12; i++) c.fillRect(wx - 24 + i * ((ww + 48) / 12), 178, 3, 34);
    c.fillRect(wx - 26, 176, ww + 52, 4);
    // cornisa
    c.fillStyle = '#ddd7ca';
    c.fillRect(0, 244, CELL, 12);
  } else if (style === 1) {
    // moderno: ventanal corrido de aluminio y antepecho
    c.fillStyle = '#dedcd6';
    c.fillRect(0, 214, CELL, 42);
    c.fillRect(0, 0, CELL, 22);
    glass(c, m, 14, 44, 228, 140);
    c.fillStyle = '#b9bcc0';
    c.fillRect(14, 44, 228, 5);
    for (let i = 0; i < 3; i++) c.fillRect(14 + i * 76 + 74, 44, 4, 140);
    c.fillRect(14, 180, 228, 4);
    c.fillStyle = 'rgba(190,225,235,0.35)'; // barandilla de cristal
    c.fillRect(8, 186, 240, 34);
  } else if (style === 2) {
    // casco antiguo: ventana pequeña con contraventanas de madera
    const wx = 100, wy = 70, ww = 56, wh = 100;
    c.fillStyle = '#e9e3d3';
    c.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
    glass(c, m, wx, wy, ww, wh);
    c.fillStyle = '#6a4a2e';
    c.fillRect(wx - 28, wy - 4, 26, wh + 8);
    c.fillRect(wx + ww + 2, wy - 4, 26, wh + 8);
    for (let i = 0; i < 9; i++) {
      c.fillStyle = 'rgba(0,0,0,0.25)';
      c.fillRect(wx - 28, wy + i * 11, 26, 1);
      c.fillRect(wx + ww + 2, wy + i * 11, 26, 1);
    }
    c.fillStyle = '#9a9488';
    c.fillRect(wx - 12, wy + wh + 8, ww + 24, 6);
    c.fillStyle = '#5b4a3a'; // maceta
    c.fillRect(wx + 8, wy + wh - 10, ww - 16, 8);
    c.fillStyle = '#4f8a3f';
    for (let i = 0; i < 7; i++) c.fillRect(wx + 8 + i * 7, wy + wh - 18, 5, 9);
  } else if (style === 9 || style === 10) {
    // bloque de playa (San Juan): forjados corridos, ventanal de aluminio y terraza con barandilla de cristal
    c.fillStyle = style === 9 ? '#f2eee6' : '#f6f2e8';
    c.fillRect(0, 0, CELL, CELL);
    if (style === 10) { c.fillStyle = '#243a6a'; c.fillRect(0, 0, 30, CELL); c.fillRect(CELL - 30, 0, 30, CELL); }
    c.fillStyle = '#ddd7cb';                                                // canto del forjado
    c.fillRect(0, 226, CELL, 30);
    c.fillStyle = '#c9c2b3'; c.fillRect(0, 226, CELL, 4);
    glass(c, m, style === 10 ? 46 : 24, 44, style === 10 ? 164 : 208, 140);
    c.fillStyle = '#b8bcc0';                                                // carpintería de aluminio
    const gx = style === 10 ? 46 : 24, gw = style === 10 ? 164 : 208;
    c.fillRect(gx, 44, gw, 5); c.fillRect(gx, 180, gw, 4); c.fillRect(gx + gw / 2 - 2, 44, 4, 140);
    c.fillStyle = 'rgba(190,225,235,0.42)'; c.fillRect(0, 188, CELL, 38);    // barandilla de cristal
    c.fillStyle = '#6d7378'; c.fillRect(0, 186, CELL, 3);
  } else {
    // bloque residencial: balcón corrido y ventana
    c.fillStyle = '#e5e2da';
    c.fillRect(0, 204, CELL, 24);
    c.fillStyle = '#cfcbc0';
    c.fillRect(0, 160, CELL, 44);
    for (let i = 0; i < 16; i++) {
      c.fillStyle = '#9d9a90';
      c.fillRect(i * 16 + 6, 160, 3, 44);
    }
    glass(c, m, 52, 40, 152, 114);
    frame(c, 52, 40, 152, 114, 5, '#ecebe6');
    c.fillStyle = '#ecebe6';
    c.fillRect(126, 40, 4, 114);
  }
  // sombra suave inferior para dar relieve entre plantas
  const sh = c.createLinearGradient(0, CELL - 18, 0, CELL);
  sh.addColorStop(0, 'rgba(0,0,0,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0.12)');
  c.fillStyle = sh;
  c.fillRect(0, CELL - 18, CELL, 18);
  c.restore();
  m.restore();
}

/** Celdas de la fila de plantas bajas sin tienda (los números son los de fronts.ts): 0-3 portales, 4 y 5 garajes, 6 y 7 ventanas, 8 puerta de servicio, 9 contadores, 10 ventanucos. */
export const ALT_CELLS = 11;
const FRAME_COLS = [[0x1f, 0x21, 0x25], [0x55, 0x58, 0x5e], [0x2a, 0x2c, 0x30], [0x1d, 0x1d, 0x20], [0x2f, 0x2f, 0x33]];

function stoneSurround(c: Ctx, x: number, y: number, w: number, h: number, col = '#cbc3b0') {
  c.fillStyle = col; c.fillRect(x - 12, y - 12, w + 24, h + 12);
  c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(x - 12, y - 12, w + 24, 3);
}
function plate(c: Ctx, x: number, y: number, txt: string, bg = '#1f4f9a', fg = '#ffffff') {
  c.fillStyle = bg; c.fillRect(x, y, 22, 16); c.fillStyle = fg; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, x + 11, y + 8.5); c.textAlign = 'start'; c.textBaseline = 'alphabetic';
}
function intercom(c: Ctx, x: number, y: number) {
  c.fillStyle = '#9ea3a8'; c.fillRect(x, y, 16, 34); c.fillStyle = '#4a4e52';
  for (let i = 0; i < 5; i++) c.fillRect(x + 4, y + 4 + i * 5, 8, 3);
  c.fillStyle = '#2a2c2e'; c.fillRect(x + 3, y + 28, 10, 4);
}
/** Placa de vado: blanca, con la señal de prohibido estacionar. */
function noParking(c: Ctx, x: number, y: number) {
  c.fillStyle = '#ffffff'; c.fillRect(x, y, 30, 26);
  c.fillStyle = '#1f4f9a'; c.beginPath(); c.arc(x + 15, y + 12, 9, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#d4232b'; c.lineWidth = 3; c.beginPath(); c.arc(x + 15, y + 12, 9, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.moveTo(x + 9, y + 6); c.lineTo(x + 21, y + 18); c.stroke();
  c.fillStyle = '#26272b'; c.font = 'bold 6px sans-serif'; c.textAlign = 'center'; c.fillText('VADO', x + 15, y + 25); c.textAlign = 'start';
}

function drawAltCell(k: number, c: Ctx, m: Ctx, ox: number, oy: number, r: () => number) {
  c.save(); m.save(); c.translate(ox, oy); m.translate(ox, oy);
  plaster(c, 0, 0, r);
  m.fillStyle = '#000'; m.fillRect(0, 0, CELL, CELL);
  c.fillStyle = '#cfc8b8'; c.fillRect(0, 230, CELL, 26);                                                 // zócalo de piedra
  const num = String(2 + Math.floor(r() * 40));
  if (k === 0) {                                                                                           // portal de madera con cuarterones, montante de cristal, número y telefonillo
    stoneSurround(c, 74, 46, 108, 210);
    glass(c, m, 80, 52, 96, 34);
    c.fillStyle = '#2f2f33'; for (let i = 1; i < 4; i++) c.fillRect(80 + i * 24 - 1, 52, 2, 34);
    c.fillStyle = '#6b4428'; c.fillRect(80, 90, 96, 166);
    c.fillStyle = '#58381f'; for (const dx of [86, 130]) for (const dy of [98, 168]) c.fillRect(dx, dy, 40, 62);
    c.fillStyle = '#3c2614'; c.fillRect(127, 90, 2, 166);
    c.fillStyle = '#d4b04a'; c.fillRect(120, 170, 4, 10); c.fillRect(132, 170, 4, 10);
    plate(c, 117, 20, num); intercom(c, 196, 132);
  } else if (k === 1) {                                                                                    // portal moderno: chapa gris oscura y puerta de vidrio con vestíbulo
    c.fillStyle = '#5d6166'; c.fillRect(56, 30, 144, 226);
    glass(c, m, 76, 58, 104, 198);
    frame(c, 76, 58, 104, 198, 7, '#2a2c30');
    c.fillStyle = '#c8ccd0'; c.fillRect(160, 120, 5, 70);
    c.fillStyle = '#d8dcdf'; c.font = 'bold 18px sans-serif'; c.textAlign = 'center'; c.fillText(num, 128, 48); c.textAlign = 'start';
    intercom(c, 206, 128);
  } else if (k === 2) {                                                                                    // portal de hierro forjado sobre cristal, con arco de piedra
    c.fillStyle = '#d6cfbd'; c.beginPath(); c.moveTo(68, 256); c.lineTo(68, 96); c.arc(128, 96, 60, Math.PI, 0); c.lineTo(188, 256); c.closePath(); c.fill();
    glass(c, m, 82, 84, 92, 172);
    c.fillStyle = '#1d1d20';
    for (let i = 0; i <= 8; i++) c.fillRect(82 + i * 11.4, 84, 3, 172);
    c.fillRect(82, 84, 92, 4); c.fillRect(82, 160, 92, 4); c.fillRect(82, 252, 92, 4); c.fillRect(126, 84, 4, 172);
    c.strokeStyle = '#1d1d20'; c.lineWidth = 3;
    for (const cx of [104, 150]) { c.beginPath(); c.arc(cx, 122, 14, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.arc(cx, 206, 14, 0, Math.PI * 2); c.stroke(); }
    plate(c, 117, 14, num, '#f1ece0', '#26396a'); intercom(c, 200, 140);
  } else if (k === 3) {                                                                                    // portal con arco y puerta verde
    c.fillStyle = '#bfb6a1'; c.beginPath(); c.moveTo(70, 256); c.lineTo(70, 116); c.arc(128, 116, 58, Math.PI, 0); c.lineTo(186, 256); c.closePath(); c.fill();
    c.fillStyle = '#2f5a3c'; c.beginPath(); c.moveTo(82, 256); c.lineTo(82, 116); c.arc(128, 116, 46, Math.PI, 0); c.lineTo(174, 256); c.closePath(); c.fill();
    c.fillStyle = '#244a30'; c.fillRect(90, 130, 34, 50); c.fillRect(132, 130, 34, 50); c.fillRect(90, 192, 34, 54); c.fillRect(132, 192, 34, 54);
    c.fillStyle = '#a89c80'; c.fillRect(120, 54, 16, 14);                                                // clave del arco
    c.fillStyle = '#d4b04a'; c.beginPath(); c.arc(140, 188, 4, 0, Math.PI * 2); c.fill();
    plate(c, 196, 90, num);
  } else if (k === 4) {                                                                                    // puerta de garaje seccional con placa de vado
    c.fillStyle = '#bdb8ad'; c.fillRect(22, 56, 212, 200);
    c.fillStyle = '#a7a296'; for (let y = 56; y < 256; y += 29) c.fillRect(22, y, 212, 3);
    c.fillStyle = '#8f8a7f'; c.fillRect(16, 50, 224, 6); c.fillRect(16, 50, 6, 206); c.fillRect(234, 50, 6, 206);
    noParking(c, 196, 18);
  } else if (k === 5) {                                                                                    // garaje de lamas pintadas, con rejilla arriba y puerta de peatón
    c.fillStyle = '#6d5a48'; c.fillRect(22, 48, 212, 208);
    for (let x = 22; x < 234; x += 9) { c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(x, 48, 2, 208); c.fillStyle = 'rgba(255,255,255,0.10)'; c.fillRect(x + 3, 48, 2, 208); }
    c.fillStyle = '#4b3d30'; c.fillRect(22, 48, 212, 5); c.fillRect(22, 92, 212, 4);
    c.fillStyle = '#231d18'; for (let y = 58; y < 90; y += 7) c.fillRect(30, y, 196, 3);
    c.fillStyle = '#3c3027'; c.fillRect(170, 112, 3, 144); c.fillRect(222, 112, 3, 144); c.fillRect(170, 112, 55, 3); c.fillStyle = '#c9ccce'; c.fillRect(177, 184, 7, 4);
    noParking(c, 30, 14);
  } else if (k === 6) {                                                                                    // ventana de vivienda con reja y alféizar
    stoneSurround(c, 86, 72, 84, 112, '#ddd5c4');
    glass(c, m, 86, 72, 84, 112);
    c.fillStyle = '#1d1d20';
    for (let i = 0; i <= 6; i++) c.fillRect(86 + i * 13.5, 66, 3, 124);
    c.fillRect(82, 66, 92, 4); c.fillRect(82, 128, 92, 3); c.fillRect(82, 188, 92, 4);
    c.fillStyle = '#bdb4a2'; c.fillRect(78, 186, 100, 8);
  } else if (k === 7) {                                                                                    // ventana ancha con la persiana a medio bajar y reja sencilla
    c.fillStyle = '#e4dfd3'; c.fillRect(56, 66, 144, 128);
    glass(c, m, 64, 74, 128, 112);
    c.fillStyle = '#d9d5ca'; c.fillRect(64, 74, 128, 62); m.fillStyle = '#000'; m.fillRect(64, 74, 128, 62);
    c.fillStyle = '#bdb8ac'; for (let y = 78; y < 136; y += 5) c.fillRect(64, y, 128, 1.5);
    c.fillStyle = '#55585e'; for (let i = 0; i <= 9; i++) c.fillRect(64 + i * 14, 68, 2.5, 124); c.fillRect(60, 96, 136, 3); c.fillRect(60, 164, 136, 3);
    c.fillStyle = '#bdb4a2'; c.fillRect(50, 192, 156, 8);
  } else if (k === 8) {                                                                                    // puerta metálica de servicio y rejillas de ventilación
    c.fillStyle = '#8b9094'; c.fillRect(38, 78, 68, 178); c.fillStyle = '#73787c'; c.fillRect(38, 78, 68, 4); c.fillRect(38, 78, 4, 178); c.fillRect(102, 78, 4, 178);
    c.fillStyle = '#5e6367'; for (let y = 96; y < 130; y += 6) c.fillRect(50, y, 44, 3); c.fillStyle = '#d7dadc'; c.fillRect(94, 172, 5, 12);
    c.fillStyle = '#f0c419'; c.beginPath(); c.moveTo(72, 142); c.lineTo(83, 161); c.lineTo(61, 161); c.closePath(); c.fill(); c.fillStyle = '#1d1d20'; c.fillRect(71, 148, 2, 8);
    c.fillStyle = '#9ca1a5'; c.fillRect(146, 92, 74, 46); c.fillStyle = '#5a5f63'; for (let y = 97; y < 136; y += 6) c.fillRect(150, y, 66, 3);
  } else if (k === 9) {                                                                                    // armarios de contadores, bajante y farol
    c.fillStyle = '#b9bcbd'; c.fillRect(52, 146, 42, 56); c.fillRect(100, 146, 42, 56); c.fillStyle = '#9a9d9f'; for (const x of [52, 100]) { c.fillRect(x, 146, 42, 2); c.fillRect(x + 40, 146, 2, 56); c.fillRect(x + 6, 154, 14, 10); }
    c.fillStyle = '#a9a399'; c.fillRect(212, 0, 9, 256); c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(219, 0, 3, 256); c.fillStyle = '#8f897e'; for (const y of [40, 128, 214]) c.fillRect(209, y, 15, 5);
    c.fillStyle = '#2b2d30'; c.fillRect(150, 62, 3, 16); c.fillRect(142, 76, 19, 4); c.fillStyle = '#f1e3b4'; c.fillRect(144, 80, 15, 18);
    m.fillStyle = '#0f0'; m.fillRect(144, 80, 15, 18);
  } else {                                                                                                 // ventanucos altos de sótano y almacén
    for (const x of [30, 144]) { c.fillStyle = '#ddd5c4'; c.fillRect(x - 6, 74, 94, 46); glass(c, m, x, 80, 82, 34); c.fillStyle = '#2a2c30'; for (let i = 0; i <= 7; i++) c.fillRect(x + i * 11.4, 80, 2.5, 34); }
  }
  const sh = c.createLinearGradient(0, CELL - 18, 0, CELL); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.12)');
  c.fillStyle = sh; c.fillRect(0, CELL - 18, CELL, 18);
  c.restore(); m.restore();
}

/** Elementos en relieve de cada celda (x, y, ancho, alto, altura 0..255; 128 = plano): balcones, cornisas, antepechos, zócalos, contraventanas. */
const RAISED: Record<string, [number, number, number, number, number][]> = {
  '0u': [[62, 20, 132, 12, 190], [56, 208, 144, 18, 235], [0, 244, 256, 12, 215], [66, 206, 124, 4, 160]],
  '1u': [[0, 214, 256, 42, 200], [0, 0, 256, 22, 190], [8, 186, 240, 34, 175]],
  '2u': [[72, 62, 24, 116, 190], [160, 62, 24, 116, 190], [88, 170, 80, 8, 230], [88, 58, 80, 6, 200]],
  '3u': [[0, 160, 256, 68, 215], [40, 30, 176, 10, 190], [40, 154, 176, 6, 195]],
  '0a': [[62, 34, 132, 222, 200], [80, 90, 96, 166, 92]],                                             // portal de madera: marco de piedra y puerta rehundida
  '1a': [[56, 30, 144, 226, 175]],
  '2a': [[0, 230, 256, 26, 195]],
  '3a': [[62, 58, 132, 198, 196], [82, 116, 92, 140, 90]],
  '4a': [[22, 56, 212, 200, 96], [16, 50, 224, 6, 185]],
  '5a': [[22, 48, 212, 208, 98]],
  '6a': [[74, 60, 108, 136, 190], [78, 186, 100, 8, 225]],
  '7a': [[56, 66, 144, 128, 182], [64, 74, 128, 62, 110], [50, 192, 156, 8, 225]],
  '8a': [[38, 78, 68, 178, 100], [146, 92, 74, 46, 165]],
  '9a': [[52, 146, 42, 56, 175], [100, 146, 42, 56, 175], [212, 0, 9, 256, 205]],
};
for (const [k, o] of [[4, 0], [5, 3], [6, 1], [7, 3], [8, 0], [9, 1], [10, 1]]) RAISED[`${k}u`] = RAISED[`${o}u`];

/** Mapa de alturas (blanco = sobresale, negro = hundido): ventanas rehundidas, marcos y molduras en relieve. Se usa para inclinar la normal en el shader. */
function buildHeightMap(mc: HTMLCanvasElement): THREE.CanvasTexture {
  const W = mc.width, H = mc.height;
  const src = mc.getContext('2d')!.getImageData(0, 0, W, H).data;
  const glassMask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) glassMask[i] = src[i * 4] > 128 ? 1 : 0;
  const dil = (inp: Uint8Array, r: number) => {                       // dilatación separable (máximo en ventana)
    const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 0; for (let k = -r; k <= r && !v; k++) { const xx = x + k; if (xx >= 0 && xx < W && inp[y * W + xx]) v = 1; }
      tmp[y * W + x] = v;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 0; for (let k = -r; k <= r && !v; k++) { const yy = y + k; if (yy >= 0 && yy < H && tmp[yy * W + x]) v = 1; }
      out[y * W + x] = v;
    }
    return out;
  };
  const frame = dil(glassMask, 7);
  const hc = document.createElement('canvas');
  hc.width = W; hc.height = H;
  const c = hc.getContext('2d')!;
  const img = c.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const v = glassMask[i] ? 18 : frame[i] ? 196 : 128;                // ventana hundida · marco que sobresale · muro
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  for (let s = 0; s < FACADE_STYLES; s++) {
    for (const [row, tag] of [[1, 'u'], [0, 'a']] as [number, string][]) {
      for (const [x, y, w, h, v] of RAISED[`${s}${tag}`] ?? []) { c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(s * CELL + x, row * CELL + y, w, h); }
    }
  }
  const soft = document.createElement('canvas');                       // suavizado: bordes con pendiente, no escalones
  soft.width = W; soft.height = H;
  const sc = soft.getContext('2d')!;
  sc.filter = 'blur(1.4px)';
  sc.drawImage(hc, 0, 0);
  const t = new THREE.CanvasTexture(soft);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

export function createFacadeAtlas(): { map: THREE.CanvasTexture; mask: THREE.CanvasTexture; height: THREE.CanvasTexture } {
  // filas del lienzo (de arriba abajo): 0 plantas bajas sin tienda · 1 planta tipo. En el sombreador, con la v hacia arriba, 0 es la planta tipo
  const W = CELL * FACADE_STYLES, H = CELL * 2;
  const cc = document.createElement('canvas');
  cc.width = W; cc.height = H;
  const mc = document.createElement('canvas');
  mc.width = W; mc.height = H;
  const c = cc.getContext('2d')!, m = mc.getContext('2d')!;
  const r = rng(20251125);
  GLASS_RECTS = [];
  for (let s = 0; s < FACADE_STYLES; s++) drawCell(s, c, m, s * CELL, CELL, r);
  for (let k = 0; k < ALT_CELLS; k++) drawAltCell(k, c, m, k * CELL, 0, r);
  const mk = (cv: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  };
  // canal azul de la máscara = vidrio limpio (el color pintado coincide con el degradado del cristal): ahí el shader dibuja la habitación de detrás
  const cd = c.getImageData(0, 0, W, H).data, md = m.getImageData(0, 0, W, H);
  const top = [0x5a, 0x6b, 0x82], bot = [0x27, 0x31, 0x3f];
  for (const [x, y, w, h] of GLASS_RECTS) {
    const groundRow = y < CELL;                                                                          // plantas bajas: vale todo el cristal salvo carpinterías y rejas
    for (let py = y; py < y + h; py++) {
      const k = (py + 0.5 - y) / h, ex = top.map((v, i) => v + (bot[i] - v) * k);
      for (let px = x; px < x + w; px++) {
        const i = (py * W + px) * 4;
        if (groundRow) { md.data[i + 2] = md.data[i] > 128 && Math.abs(cd[i] - ex[0]) < 12 && !FRAME_COLS.some((f) => Math.abs(cd[i] - f[0]) < 10 && Math.abs(cd[i + 1] - f[1]) < 10 && Math.abs(cd[i + 2] - f[2]) < 10) ? 255 : 0; continue; }
        const pure = Math.abs(cd[i] - ex[0]) < 12 && Math.abs(cd[i + 1] - ex[1]) < 12 && Math.abs(cd[i + 2] - ex[2]) < 12;
        md.data[i + 2] = pure ? 255 : 0;
      }
    }
  }
  m.putImageData(md, 0, 0);
  const height = buildHeightMap(mc);
  // canales verde y azul del relieve = posición dentro del hueco de cristal (v hacia arriba, u hacia la derecha), para persianas y cortinas
  const hcv = height.image as HTMLCanvasElement, hctx = hcv.getContext('2d')!, hd = hctx.getImageData(0, 0, W, H);
  for (const [x, y, w, h] of GLASS_RECTS) {
    for (let py = y; py < y + h; py++) for (let px = x; px < x + w; px++) {
      const i = (py * W + px) * 4;
      hd.data[i + 1] = Math.round(255 * (1 - (py + 0.5 - y) / h)); hd.data[i + 2] = Math.round(255 * ((px + 0.5 - x) / w));
    }
  }
  hctx.putImageData(hd, 0, 0);
  return { map: mk(cc, true), mask: mk(mc, false), height };
}

/** Mosaico ondulado de la Explanada (rojo, negro y crema). UV: u = a lo largo del paseo, v = a lo ancho (9 m por tile). */
export function createMosaicTexture(): THREE.CanvasTexture {
  const W = 512, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  const cols = ['#efe7d3', '#26396a', '#b0604a', '#efe7d3', '#26396a', '#b0604a'];   // crema, azul marino y terracota, como la Explanada real (fotos de referencia)
  const bands = cols.length, bh = H / bands;
  c.fillStyle = cols[0];
  c.fillRect(0, 0, W, H);
  for (let b = 0; b < bands; b++) {
    c.fillStyle = cols[b];
    c.beginPath();
    c.moveTo(0, H);
    for (let x = 0; x <= W; x += 8) {
      const y = b * bh + Math.sin((x / W) * Math.PI * 2) * bh * 0.55;
      c.lineTo(x, y);
    }
    c.lineTo(W, H);
    c.closePath();
    c.fill();
  }
  c.strokeStyle = 'rgba(0,0,0,0.10)';
  c.lineWidth = 1;
  for (let i = 0; i <= W; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, H); c.stroke(); }
  for (let j = 0; j <= H; j += 16) { c.beginPath(); c.moveTo(0, j); c.lineTo(W, j); c.stroke(); }
  const t = new THREE.CanvasTexture(c.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Paseo azul del Postiguet: baldosa de cubos en relieve (cada hexágono son tres rombos: tapa blanca, cara azul claro y cara gris azulada). La textura abarca 4 cubos a lo ancho y se repite sin costuras. */
export function createPaseoTexture(): THREE.CanvasTexture {
  const W = 512, H = 444, s = W / (4 * Math.sqrt(3)), hw = (s * Math.sqrt(3)) / 2;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  const poly = (pts: [number, number][], col: string) => { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) c.lineTo(p[0], p[1]); c.closePath(); c.fillStyle = col; c.fill(); c.strokeStyle = 'rgba(40,55,75,0.35)'; c.lineWidth = 1.5; c.stroke(); };
  for (let j = -1; j <= 4; j++) {
    for (let i = -1; i <= 4; i++) {
      const cx = i * 2 * hw + (j & 1 ? hw : 0), cy = j * 1.5 * s;
      const top: [number, number] = [cx, cy - s], ur: [number, number] = [cx + hw, cy - s / 2], lr: [number, number] = [cx + hw, cy + s / 2];
      const bot: [number, number] = [cx, cy + s], ll: [number, number] = [cx - hw, cy + s / 2], ul: [number, number] = [cx - hw, cy - s / 2], ce: [number, number] = [cx, cy];
      poly([ce, ul, top, ur], '#dde4e8');                                       // tapa
      poly([ce, ul, ll, bot], '#a2bedb');                                       // cara clara
      poly([ce, ur, lr, bot], '#6e8bae');                                       // cara en sombra
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
