import * as THREE from 'three';

/**
 * Atlas procedimental de fachadas mediterráneas.
 * 4 estilos (columnas) x 2 filas: planta baja (abajo) y planta tipo (arriba).
 * Cada celda = 1 tramo de 3,2 m x 1 planta de 3,1 m.
 *  - map : color casi blanco (se multiplica por el color del edificio).
 *  - mask: ventanas (blanco) para el brillo nocturno.
 * Estilos: 0 ensanche clásico · 1 moderno · 2 casco antiguo · 3 bloque residencial.
 */
export const FACADE_STYLES = 11;       // 0-3 base · 4 = ensanche con panadería · 5 = bloque con librería · 6 = moderno con farmacia · 7 = bloque con zapatería · 8 = ensanche con cafetería · 9 = bloque de playa con terrazas acristaladas · 10 = torre de playa crema con paños azul marino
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

/** Mercancía dentro de un escaparate (se dibuja tras el cristal y se recorta a su rectángulo): 'ropa' con maniquíes, 'tech' con pantallas y móviles, 'super' con estanterías y cajas de fruta. */
function goods(c: Ctx, x: number, y: number, w: number, h: number, kind: 'ropa' | 'tech' | 'super' | 'pan' | 'libros' | 'farmacia' | 'zapateria' | 'cafeteria', r: () => number) {
  c.save();
  c.beginPath(); c.rect(x, y, w, h); c.clip();
  const pal = ['#b84a3a', '#2d4f8c', '#e4c04a', '#3a7d5a', '#d9d4c8', '#8a3a6a', '#e08a2b', '#2b2b30'];
  const pick = () => pal[Math.floor(r() * pal.length)];
  if (kind === 'ropa') {
    // boutique: pared clara con friso, suelo de madera con perspectiva, focos, perchero con abrigos y tres maniquíes vestidos distinto
    const wall = c.createLinearGradient(x, y, x, y + h * 0.84); wall.addColorStop(0, '#f1e7d2'); wall.addColorStop(1, '#d8c7a4');
    c.fillStyle = wall; c.fillRect(x, y, w, h * 0.84);
    c.fillStyle = '#a07a52'; c.fillRect(x, y + h * 0.84, w, h * 0.16);                           // suelo de madera
    c.fillStyle = 'rgba(70,40,15,0.35)'; for (let i = 1; i < 7; i++) c.fillRect(x + i * (w / 7), y + h * 0.84, 1.4, h * 0.16);
    c.fillStyle = '#c9b48d'; c.fillRect(x, y + h * 0.82, w, 4);                                  // rodapié
    const spot = c.createRadialGradient(x + w * 0.5, y, 4, x + w * 0.5, y + h * 0.45, w * 0.7); spot.addColorStop(0, 'rgba(255,244,210,0.55)'); spot.addColorStop(1, 'rgba(255,244,210,0)');
    c.fillStyle = spot; c.fillRect(x, y, w, h * 0.84);                                           // foco de techo
    c.fillStyle = '#5a4a38'; c.fillRect(x + 6, y + h * 0.2, w * 0.26, 3);                        // perchero de pared con abrigos
    const coat = ['#6b2f2f', '#2f3f5c', '#4a4a3a', '#8a6a3a'];
    for (let i = 0; i < 4; i++) { c.fillStyle = coat[i]; c.beginPath(); c.moveTo(x + 9 + i * 12, y + h * 0.2 + 3); c.lineTo(x + 19 + i * 12, y + h * 0.2 + 3); c.lineTo(x + 20 + i * 12, y + h * 0.5); c.lineTo(x + 8 + i * 12, y + h * 0.5); c.closePath(); c.fill(); }
    const fig = (cx: number, top: number, kind2: 'vestido' | 'chaqueta' | 'camisa', c1: string, c2: string) => {
      const base = y + h * 0.84, nh = 8;
      c.fillStyle = '#3a3a40'; c.fillRect(cx - 1.4, top + 52, 2.8, base - (top + 52) - 2);        // pie de exposición
      c.fillStyle = '#2e2e33'; c.beginPath(); c.ellipse(cx, base - 1, 13, 3.2, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ece3d2'; c.beginPath(); c.ellipse(cx, top, 6, 7.5, 0, 0, Math.PI * 2); c.fill();   // cabeza
      c.fillRect(cx - 2.2, top + 6, 4.4, nh);                                                       // cuello
      c.fillStyle = c1;
      if (kind2 === 'vestido') {
        c.beginPath(); c.moveTo(cx - 10, top + nh + 4); c.lineTo(cx + 10, top + nh + 4); c.lineTo(cx + 7, top + 30); c.lineTo(cx + 17, top + 66); c.lineTo(cx - 17, top + 66); c.lineTo(cx - 7, top + 30); c.closePath(); c.fill();
        c.fillStyle = c2; c.fillRect(cx - 8, top + 30, 16, 3);                                      // cinturón
      } else {
        c.beginPath(); c.moveTo(cx - 12, top + nh + 3); c.lineTo(cx + 12, top + nh + 3); c.lineTo(cx + 11, top + 36); c.lineTo(cx - 11, top + 36); c.closePath(); c.fill();   // torso
        c.fillRect(cx - 18, top + nh + 5, 7, 26); c.fillRect(cx + 11, top + nh + 5, 7, 26);       // mangas
        if (kind2 === 'chaqueta') { c.fillStyle = '#f4efe4'; c.fillRect(cx - 3, top + nh + 3, 6, 28); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(cx - 0.5, top + nh + 3, 1, 33); }
        c.fillStyle = c2; c.fillRect(cx - 10, top + 36, 9.5, base - (top + 36) - 6); c.fillRect(cx + 0.5, top + 36, 9.5, base - (top + 36) - 6);   // pantalón: dos piernas
      }
    };
    fig(x + w * 0.27, y + h * 0.22, 'vestido', ['#c0392b', '#2d4f8c', '#e4c04a'][Math.floor(r() * 3)], '#2b2b30');
    fig(x + w * 0.52, y + h * 0.2, 'chaqueta', '#2f3f5c', '#d9d4c8');
    fig(x + w * 0.77, y + h * 0.22, 'camisa', '#e8e2d4', '#3a4a6a');
    c.fillStyle = '#c0261c'; c.fillRect(x + w - 40, y + 6, 34, 14); c.fillStyle = '#fff'; c.fillRect(x + w - 36, y + 9, 26, 3); c.fillRect(x + w - 36, y + 14, 14, 3);   // cartel de rebajas
    for (let i = 0; i < 5; i++) { c.fillStyle = ['#b84a3a', '#2d4f8c', '#e4c04a', '#3a7d5a', '#d9d4c8'][i]; c.fillRect(x + 8 + i * 9, y + h * 0.84 - 10 - (i % 2) * 3, 8, 10 + (i % 2) * 3); }   // montón de jerséis doblados
  } else if (kind === 'tech') {
    c.fillStyle = '#12161d'; c.fillRect(x, y, w, h);
    c.fillStyle = '#2a2f3a'; c.fillRect(x, y + h * 0.82, w, h * 0.18);                         // mostrador
    for (let i = 0; i < 3; i++) {                                                              // pantallas
      const sx = x + 10 + i * (w / 3.1), sw = w / 3.1 - 16, sy = y + 16, sh = h * 0.42;
      const g = c.createLinearGradient(sx, sy, sx + sw, sy + sh); g.addColorStop(0, '#3fa7ff'); g.addColorStop(1, '#a14dff');
      c.fillStyle = '#05070a'; c.fillRect(sx - 3, sy - 3, sw + 6, sh + 6); c.fillStyle = g; c.fillRect(sx, sy, sw, sh);
      c.fillStyle = '#9aa0ab'; c.fillRect(sx + sw / 2 - 2, sy + sh + 3, 4, 8); c.fillRect(sx + sw / 2 - 10, sy + sh + 11, 20, 3);
    }
    for (let i = 0; i < 9; i++) { c.fillStyle = i % 3 ? '#cfd3da' : '#222730'; c.fillRect(x + 8 + i * ((w - 16) / 9), y + h * 0.66, (w - 16) / 9 - 4, h * 0.14); }   // móviles y cajas
    c.fillStyle = '#ffd34d'; c.fillRect(x + 6, y + 4, w - 12, 3);                              // tira de luz
  } else if (kind === 'pan') {
    // panadería: fondo cálido, estantes con hogazas y baguettes en cestas, vitrina de pasteles y bollería
    const bg = c.createLinearGradient(x, y, x, y + h); bg.addColorStop(0, '#f7ead0'); bg.addColorStop(1, '#e2c98f');
    c.fillStyle = bg; c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(120,70,30,0.12)'; for (let i = 0; i < 14; i++) c.fillRect(x + i * (w / 13), y, 1.2, h * 0.6);         // azulejo de pared
    c.fillStyle = '#7a5530'; c.fillRect(x, y + h * 0.36, w, 4); c.fillRect(x, y + h * 0.58, w, 4);                            // baldas de madera
    const loaf = (cx: number, cy: number, rx: number, ry: number) => {
      const g = c.createLinearGradient(cx, cy - ry, cx, cy + ry); g.addColorStop(0, '#e6b25a'); g.addColorStop(1, '#a8651f');
      c.fillStyle = g; c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#f3d79a'; c.lineWidth = 1.6; for (let k = -1; k <= 1; k++) { c.beginPath(); c.moveTo(cx + k * rx * 0.5 - 2, cy - ry * 0.6); c.lineTo(cx + k * rx * 0.5 + 2, cy + ry * 0.5); c.stroke(); }
    };
    const baguette = (cx: number, cy: number, len: number, ang: number) => {
      c.save(); c.translate(cx, cy); c.rotate(ang);
      const g = c.createLinearGradient(0, -4, 0, 4); g.addColorStop(0, '#edc06a'); g.addColorStop(1, '#a8651f');
      c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, len / 2, 4.2, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#f6dca0'; c.lineWidth = 1.4; for (let k = -2; k <= 2; k++) { c.beginPath(); c.moveTo(k * len / 6 - 2, -2.6); c.lineTo(k * len / 6 + 2, 2.6); c.stroke(); }
      c.restore();
    };
    const basket = (bx: number, by: number, bw: number) => { c.fillStyle = '#9a6a35'; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + bw, by); c.lineTo(bx + bw - 5, by + 15); c.lineTo(bx + 5, by + 15); c.closePath(); c.fill(); c.strokeStyle = 'rgba(60,30,10,0.45)'; c.lineWidth = 1; for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(bx + i * bw / 4, by); c.lineTo(bx + i * bw / 4 - 2, by + 15); c.stroke(); } };
    basket(x + 8, y + h * 0.36 - 15, 58); for (let i = 0; i < 5; i++) baguette(x + 18 + i * 9, y + h * 0.36 - 22, 34, -1.15 + i * 0.1);     // cesta de baguettes
    for (let i = 0; i < 4; i++) loaf(x + 84 + i * 26, y + h * 0.36 - 9, 12, 8.5);                                                  // hogazas redondas
    basket(x + w - 62, y + h * 0.36 - 15, 54); for (let i = 0; i < 3; i++) loaf(x + w - 52 + i * 17, y + h * 0.36 - 20, 8, 6);
    for (let i = 0; i < 6; i++) {                                                                                                  // croissants
      const cx = x + 14 + i * 24, cy = y + h * 0.58 - 8;
      c.fillStyle = '#d99a3e'; c.beginPath(); c.arc(cx, cy, 9, Math.PI * 1.05, Math.PI * 1.95); c.lineTo(cx + 9, cy); c.lineTo(cx - 9, cy); c.fill();
      c.strokeStyle = '#8f5a1a'; c.lineWidth = 1; for (let k = -1; k <= 1; k++) { c.beginPath(); c.moveTo(cx + k * 4, cy - 8); c.lineTo(cx + k * 4, cy); c.stroke(); }
    }
    for (let i = 0; i < 3; i++) {                                                                                                  // tartas sobre peana
      const cx = x + 30 + i * (w / 3.1), cy = y + h * 0.82;
      c.fillStyle = '#e8e2d4'; c.fillRect(cx - 14, cy + 4, 28, 3); c.fillRect(cx - 2, cy, 4, 6);
      c.fillStyle = ['#7a3a22', '#e9b6c4', '#f3e6b0'][i]; c.fillRect(cx - 14, cy - 12, 28, 12);
      c.fillStyle = '#fff6df'; c.fillRect(cx - 14, cy - 6, 28, 2.5);
      c.fillStyle = '#c0261c'; c.beginPath(); c.arc(cx, cy - 15, 3, 0, Math.PI * 2); c.fill();                                       // guinda
    }
    c.fillStyle = '#6b4a28'; c.fillRect(x, y + h * 0.9, w, h * 0.1);                                                              // mostrador
    for (let i = 0; i < 4; i++) { c.fillStyle = '#fff'; c.fillRect(x + 10 + i * (w / 4.1), y + h * 0.52, 14, 7); c.fillStyle = '#b84a3a'; c.fillRect(x + 13 + i * (w / 4.1), y + h * 0.52 + 2, 7, 3); }   // etiquetas
  } else if (kind === 'farmacia') {
    // farmacia: fondo claro verdoso, baldas blancas con cajas de medicamentos, cruz verde luminosa y mostrador
    const bg = c.createLinearGradient(x, y, x, y + h); bg.addColorStop(0, '#f3faf6'); bg.addColorStop(1, '#d4e8df');
    c.fillStyle = bg; c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillRect(x, y, w, 6);
    const rowsY = [y + h * 0.3, y + h * 0.52, y + h * 0.72];
    const boxCols = ['#ffffff', '#2f7fd0', '#2fa36b', '#e98fb0', '#f2c230', '#8a6cc7'];
    rowsY.forEach((by, row) => {
      c.fillStyle = '#bfd0c8'; c.fillRect(x, by, w, 4); c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(x, by + 4, w, 3);
      let px = x + 5;
      while (px < x + w - 20) {
        const col = boxCols[Math.floor(r() * boxCols.length)], bw = 11 + Math.floor(r() * 7), bh = 18 + Math.floor(r() * 9);
        if (row === 1 && r() < 0.4) {                                                              // frascos con dosificador
          c.fillStyle = col; c.fillRect(px, by - 20, 9, 20); c.fillStyle = '#e9eef0'; c.fillRect(px + 2, by - 27, 5, 7); c.fillRect(px + 2, by - 29, 9, 3); px += 12; continue;
        }
        c.fillStyle = col; c.fillRect(px, by - bh, bw, bh);
        c.fillStyle = col === '#ffffff' ? '#2fa36b' : '#ffffff'; c.fillRect(px, by - bh * 0.62, bw, 5);             // banda de color
        c.fillStyle = 'rgba(0,0,0,0.15)'; c.fillRect(px + bw - 2, by - bh, 2, bh);
        px += bw + 1.5;
      }
    });
    c.fillStyle = '#e6eeea'; c.fillRect(x, y + h * 0.82, w, h * 0.18);                             // mostrador
    c.fillStyle = '#9db6aa'; c.fillRect(x, y + h * 0.82, w, 3);
    c.fillStyle = '#1fa65a'; const cx0 = x + w / 2, cy0 = y + h * 0.9;                             // cruz verde del mostrador
    c.fillRect(cx0 - 14, cy0 - 4, 28, 8); c.fillRect(cx0 - 4, cy0 - 14, 8, 28);
  } else if (kind === 'zapateria') {
    // zapatería: pared de madera clara con zapatos en baldas flotantes (deportivas, botas, tacones) y banco con cajas
    const bg = c.createLinearGradient(x, y, x, y + h); bg.addColorStop(0, '#e9d4b0'); bg.addColorStop(1, '#c9a874');
    c.fillStyle = bg; c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(100,60,20,0.13)'; for (let i = 0; i < 12; i++) c.fillRect(x + i * (w / 12), y, 1.5, h);          // vetas verticales
    const shelf = (by: number) => { c.fillStyle = '#6b4a2a'; c.fillRect(x + 4, by, w - 8, 4); c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(x + 4, by + 4, w - 8, 3); };
    const sneaker = (sx: number, by: number, col: string) => {
      c.fillStyle = '#f4f1ea'; c.beginPath(); c.roundRect(sx, by - 6, 30, 6, 3); c.fill();                                 // suela
      c.fillStyle = col; c.beginPath(); c.moveTo(sx + 1, by - 6); c.lineTo(sx + 2, by - 17); c.quadraticCurveTo(sx + 12, by - 20, sx + 17, by - 13); c.quadraticCurveTo(sx + 27, by - 12, sx + 30, by - 6); c.closePath(); c.fill();
      c.fillStyle = '#fff'; for (let k = 0; k < 3; k++) c.fillRect(sx + 13 + k * 3.6, by - 15 + k * 1, 2.2, 2.2);             // cordones
    };
    const boot = (sx: number, by: number, col: string) => {
      c.fillStyle = col; c.beginPath(); c.moveTo(sx, by); c.lineTo(sx, by - 26); c.lineTo(sx + 13, by - 26); c.lineTo(sx + 14, by - 10); c.lineTo(sx + 28, by - 8); c.lineTo(sx + 28, by); c.closePath(); c.fill();
      c.fillStyle = '#2a1a10'; c.fillRect(sx, by - 3, 28, 3);
    };
    const heel = (sx: number, by: number, col: string) => {
      c.fillStyle = col; c.beginPath(); c.moveTo(sx, by - 14); c.lineTo(sx + 8, by - 18); c.lineTo(sx + 28, by - 4); c.lineTo(sx + 20, by - 2); c.lineTo(sx + 6, by - 8); c.closePath(); c.fill();
      c.fillStyle = '#222'; c.fillRect(sx + 1, by - 14, 2.4, 14);                                                              // tacón
    };
    const ys = [y + h * 0.3, y + h * 0.55, y + h * 0.78];
    ys.forEach((by, row) => {
      shelf(by); const cols = ['#d33a2c', '#2d5fa8', '#222', '#e4c04a', '#3a7d5a', '#f2f2f2'];
      for (let i = 0; i < 4; i++) {
        const sx = x + 10 + i * ((w - 24) / 4), col = cols[Math.floor(r() * cols.length)];
        if (row === 0) sneaker(sx, by, col); else if (row === 1) (i % 2 ? heel : boot)(sx, by, i % 2 ? '#a3213c' : '#5a3a22'); else sneaker(sx, by, col);
      }
    });
    c.fillStyle = '#7a5a36'; c.fillRect(x, y + h * 0.86, w, h * 0.14);                                                      // banco
    for (let i = 0; i < 5; i++) { c.fillStyle = ['#e8e0d0', '#d33a2c', '#2d5fa8', '#e8e0d0', '#222'][i]; c.fillRect(x + 8 + i * (w / 5.2), y + h * 0.9 - 8, 24, 10); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x + 8 + i * (w / 5.2), y + h * 0.9 - 8, 24, 2); }
    c.fillStyle = '#fff'; c.fillRect(x + w - 34, y + 6, 28, 12); c.fillStyle = '#c0261c'; c.fillRect(x + w - 31, y + 9, 12, 6);   // etiqueta de oferta
  } else if (kind === 'cafeteria') {
    // cafetería: interior cálido con lámparas colgantes, barra con máquina de café, tazas, vitrina de pasteles y pizarra de menú
    const bg = c.createLinearGradient(x, y, x, y + h); bg.addColorStop(0, '#6b4528'); bg.addColorStop(1, '#3d2616');
    c.fillStyle = bg; c.fillRect(x, y, w, h);
    c.fillStyle = '#1f2d26'; c.fillRect(x + 8, y + 14, 52, 40); c.strokeStyle = '#8a6a3a'; c.lineWidth = 2; c.strokeRect(x + 8, y + 14, 52, 40);     // pizarra de menú
    c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 1.4; for (let i = 0; i < 5; i++) { c.beginPath(); c.moveTo(x + 14, y + 22 + i * 7); c.lineTo(x + 36 + (i % 3) * 5, y + 22 + i * 7); c.moveTo(x + 46, y + 22 + i * 7); c.lineTo(x + 54, y + 22 + i * 7); c.stroke(); }
    for (let i = 0; i < 3; i++) {                                                                                           // lámparas colgantes con luz cálida
      const lx = x + w * (0.3 + 0.3 * i); c.strokeStyle = '#222'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(lx, y); c.lineTo(lx, y + 22); c.stroke();
      const gl = c.createRadialGradient(lx, y + 28, 2, lx, y + 28, 38); gl.addColorStop(0, 'rgba(255,214,120,0.8)'); gl.addColorStop(1, 'rgba(255,214,120,0)'); c.fillStyle = gl; c.fillRect(lx - 40, y + 4, 80, 70);
      c.fillStyle = '#e0b04a'; c.beginPath(); c.moveTo(lx - 10, y + 28); c.lineTo(lx + 10, y + 28); c.lineTo(lx + 5, y + 20); c.lineTo(lx - 5, y + 20); c.closePath(); c.fill();
    }
    c.fillStyle = '#2a1a0f'; c.fillRect(x, y + h * 0.58, w, h * 0.42);                                                      // barra
    c.fillStyle = '#8a5a2e'; c.fillRect(x, y + h * 0.58, w, 5);
    c.fillStyle = '#b9bcc0'; c.fillRect(x + w * 0.58, y + h * 0.58 - 28, 46, 28); c.fillStyle = '#3a3d42'; c.fillRect(x + w * 0.58 + 4, y + h * 0.58 - 24, 38, 6);   // máquina de café
    c.fillStyle = '#d33a2c'; c.beginPath(); c.arc(x + w * 0.58 + 10, y + h * 0.58 - 10, 3, 0, Math.PI * 2); c.fill();
    for (let i = 0; i < 4; i++) { const tx = x + 10 + i * 22; c.fillStyle = '#f4f1ea'; c.fillRect(tx, y + h * 0.58 - 9, 11, 9); c.fillRect(tx - 2, y + h * 0.58 - 1, 15, 2); c.fillStyle = '#6a3a18'; c.fillRect(tx + 1, y + h * 0.58 - 8, 9, 2); }  // tazas
    c.fillStyle = 'rgba(190,225,235,0.35)'; c.fillRect(x + 8, y + h * 0.66, w * 0.5, h * 0.2); c.strokeStyle = '#9db6b8'; c.lineWidth = 1.5; c.strokeRect(x + 8, y + h * 0.66, w * 0.5, h * 0.2);   // vitrina
    const cake = ['#f3e0b0', '#7a3a22', '#e9b6c4', '#c98a3e'];
    for (let i = 0; i < 4; i++) { c.fillStyle = cake[i]; c.beginPath(); c.moveTo(x + 14 + i * 20, y + h * 0.84); c.lineTo(x + 28 + i * 20, y + h * 0.84); c.lineTo(x + 26 + i * 20, y + h * 0.72); c.lineTo(x + 14 + i * 20, y + h * 0.76); c.closePath(); c.fill(); }
    for (let i = 0; i < 2; i++) {                                                                                           // taburetes de barra
      const sx = x + w * (0.3 + 0.4 * i); c.fillStyle = '#c0261c'; c.beginPath(); c.ellipse(sx, y + h * 0.9, 12, 4, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = '#222'; c.fillRect(sx - 1.4, y + h * 0.9, 2.8, h * 0.1);
    }
  } else if (kind === 'libros') {
    // librería: estanterías de lomos de colores, pila de libros con portadas y atril con libro abierto
    const bg = c.createLinearGradient(x, y, x, y + h); bg.addColorStop(0, '#5a3d28'); bg.addColorStop(1, '#3b2718');
    c.fillStyle = bg; c.fillRect(x, y, w, h);
    const spineCols = ['#b84a3a', '#2d4f8c', '#e4c04a', '#3a7d5a', '#8a3a6a', '#e08a2b', '#d9d4c8', '#2b2b30', '#6a8aa0'];
    const rows = [y + h * 0.28, y + h * 0.52, y + h * 0.76];
    rows.forEach((by, row) => {
      let px = x + 4;
      while (px < x + w - 40 + (row === 2 ? 0 : 34)) {
        const sw = 4 + Math.floor(r() * 4), sh2 = 16 + Math.floor(r() * 10), col = spineCols[Math.floor(r() * spineCols.length)], lean = r() < 0.07;
        c.save(); if (lean) { c.translate(px + sw, by); c.rotate(-0.25); c.translate(-(px + sw), -by); }
        c.fillStyle = col; c.fillRect(px, by - sh2, sw, sh2);
        c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillRect(px, by - sh2 * 0.78, sw, 2); c.fillRect(px, by - sh2 * 0.3, sw, 1.6);   // franjas del lomo
        c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(px + sw - 1, by - sh2, 1, sh2);
        c.restore(); px += sw + 0.6;
      }
      c.fillStyle = '#2a190d'; c.fillRect(x, by, w, 4);                                               // balda
    });
    c.fillStyle = '#3a2616'; c.fillRect(x + w - 40, y + 8, 34, h * 0.68);                             // hueco para el atril
    c.fillStyle = '#7a5a3a'; c.fillRect(x + w - 33, y + h * 0.5, 20, 3); c.fillRect(x + w - 25, y + h * 0.5, 4, h * 0.2);   // atril
    c.fillStyle = '#f4efe2'; c.beginPath(); c.moveTo(x + w - 35, y + h * 0.5); c.lineTo(x + w - 23, y + h * 0.45); c.lineTo(x + w - 11, y + h * 0.5); c.lineTo(x + w - 11, y + h * 0.5 - 22); c.lineTo(x + w - 23, y + h * 0.45 - 24); c.lineTo(x + w - 35, y + h * 0.5 - 22); c.closePath(); c.fill();   // libro abierto
    c.strokeStyle = '#a9a08a'; c.lineWidth = 1; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(x + w - 32, y + h * 0.5 - 17 + i * 4); c.lineTo(x + w - 25, y + h * 0.5 - 19 + i * 4); c.moveTo(x + w - 21, y + h * 0.5 - 19 + i * 4); c.lineTo(x + w - 14, y + h * 0.5 - 17 + i * 4); c.stroke(); }
    c.fillStyle = '#7a5a36'; c.fillRect(x, y + h * 0.82, w, h * 0.18);                                // mesa de novedades
    for (let i = 0; i < 6; i++) {                                                                      // libros apilados con portada
      const bx = x + 10 + i * (w / 6.3), by = y + h * 0.82;
      for (let q = 0; q < 3; q++) { c.fillStyle = spineCols[(i * 2 + q) % spineCols.length]; c.fillRect(bx, by - 5 - q * 6, 24 - q * 2, 6); c.fillStyle = '#f4efe2'; c.fillRect(bx + 1, by - 3.5 - q * 6, 22 - q * 2, 1.6); }
    }
    c.fillStyle = 'rgba(255,214,120,0.18)'; c.beginPath(); c.moveTo(x + w * 0.25, y); c.lineTo(x + w * 0.45, y); c.lineTo(x + w * 0.62, y + h * 0.8); c.lineTo(x + w * 0.1, y + h * 0.8); c.closePath(); c.fill();   // luz de lámpara
  } else {
    // tienda de alimentación: trastienda cálida, tres baldas con productos de silueta reconocible y fruta en cajas abajo
    const bg = c.createLinearGradient(x, y, x, y + h); bg.addColorStop(0, '#f4ecd6'); bg.addColorStop(1, '#d9ccab');
    c.fillStyle = bg; c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.55)'; c.fillRect(x, y, w, 5);                            // luz de techo
    const ink = (col: string, a: number) => { c.fillStyle = col; c.globalAlpha = a; };
    const rr = (px: number, py: number, pw: number, ph: number, rad: number) => { c.beginPath(); c.moveTo(px + rad, py); c.arcTo(px + pw, py, px + pw, py + ph, rad); c.arcTo(px + pw, py + ph, px, py + ph, rad); c.arcTo(px, py + ph, px, py, rad); c.arcTo(px, py, px + pw, py, rad); c.closePath(); c.fill(); };
    const bottle = (px: number, by: number, bh: number, col: string, lab: string) => {          // botella: cuerpo, hombros, cuello, tapón y etiqueta
      c.fillStyle = col; rr(px, by - bh, 11, bh * 0.66, 3); c.fillRect(px + 3.5, by - bh - 9, 4, 11);
      c.fillStyle = '#2b2b30'; c.fillRect(px + 3, by - bh - 11, 5, 3);
      c.fillStyle = lab; c.fillRect(px + 1, by - bh * 0.46, 9, bh * 0.22);
      c.fillStyle = 'rgba(255,255,255,0.45)'; c.fillRect(px + 2, by - bh * 0.62, 2, bh * 0.4);
    };
    const can = (px: number, by: number, col: string) => {                                       // lata: cilindro con banda blanca y tapa metálica
      c.fillStyle = col; c.fillRect(px, by - 17, 12, 17);
      c.fillStyle = '#e9eaec'; c.fillRect(px, by - 11, 12, 5);
      c.fillStyle = '#b9bcc2'; c.fillRect(px, by - 18, 12, 2); c.fillRect(px, by - 2, 12, 2);
      c.fillStyle = 'rgba(255,255,255,0.4)'; c.fillRect(px + 2, by - 16, 2, 14);
    };
    const box = (px: number, by: number, bw: number, bh: number, col: string) => {                // caja (cereales, galletas): lateral oscuro, ventana y logo
      c.fillStyle = col; c.fillRect(px, by - bh, bw, bh);
      c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(px + bw - 4, by - bh, 4, bh);
      c.fillStyle = '#fff6df'; c.fillRect(px + 3, by - bh * 0.72, bw - 10, bh * 0.34);
      c.fillStyle = col; c.beginPath(); c.arc(px + bw * 0.42, by - bh * 0.55, Math.min(bw, bh) * 0.11, 0, Math.PI * 2); c.fill();
    };
    const jar = (px: number, by: number, col: string) => {                                       // tarro con tapa y etiqueta
      c.fillStyle = col; rr(px, by - 15, 12, 15, 3);
      c.fillStyle = '#c9a14a'; c.fillRect(px - 0.5, by - 19, 13, 5);
      c.fillStyle = '#fff6df'; c.fillRect(px + 1.5, by - 11, 9, 6);
    };
    const bag = (px: number, by: number, col: string) => {                                       // bolsa (harina, arroz, pasta)
      c.fillStyle = col; c.beginPath(); c.moveTo(px, by); c.lineTo(px + 1, by - 22); c.lineTo(px + 7, by - 24); c.lineTo(px + 13, by - 22); c.lineTo(px + 14, by); c.closePath(); c.fill();
      c.fillStyle = '#fff6df'; c.fillRect(px + 3, by - 15, 8, 8);
    };
    const shelves = [y + h * 0.27, y + h * 0.5, y + h * 0.72];
    const cols = ['#b84a3a', '#2d4f8c', '#e4c04a', '#3a7d5a', '#8a3a6a', '#e08a2b'];
    shelves.forEach((by, row) => {
      c.fillStyle = '#8e7a58'; c.fillRect(x, by, w, 4);                                            // balda
      c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(x, by + 4, w, 3);                               // sombra bajo la balda
      let px = x + 5;
      while (px < x + w - 22) {
        const k = Math.floor(r() * 4), n = 2 + Math.floor(r() * 3), col = cols[Math.floor(r() * cols.length)];
        for (let q = 0; q < n && px < x + w - 18; q++) {
          if (row === 0) { bottle(px, by, 24 + Math.floor(r() * 5), k % 2 ? '#5b7a2e' : '#7a1f2b', '#f1e6c8'); px += 14; }
          else if (row === 1) { if (k < 2) { can(px, by, col); px += 14; } else { jar(px, by, col); px += 15; } }
          else { if (k < 2) { box(px, by, 17, 26, col); px += 19; } else { bag(px, by, col); px += 17; } }
        }
        px += 5;
      }
    });
    c.fillStyle = '#7a5a36'; c.fillRect(x, y + h * 0.78, w, h * 0.22);                         // cajas de fruta
    c.fillStyle = '#5e4326'; for (let i = 0; i < 4; i++) c.fillRect(x + i * (w / 3.2) + 2, y + h * 0.78, 3, h * 0.22);
    const fruit = ['#cf3a2e', '#ee8a1e', '#d6c63a', '#6aa84f', '#cf3a2e'];
    for (let i = 0; i < Math.floor(w / 15); i++) {
      const fx = x + 8 + i * 15, fy = y + h * 0.83, fc = fruit[(i * 3 + Math.floor(r() * 2)) % fruit.length];
      c.fillStyle = fc; c.beginPath(); c.arc(fx, fy, 6.2, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.55)'; c.beginPath(); c.arc(fx - 2, fy - 2, 1.8, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#3d6b2a'; c.fillRect(fx - 0.5, fy - 8, 1.5, 3);
    }
    c.fillStyle = '#e8c840'; for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(x + w * (0.2 + 0.3 * i), y + h * 0.93, 9, Math.PI * 1.1, Math.PI * 1.9); c.lineTo(x + w * (0.2 + 0.3 * i), y + h * 0.93); c.fill(); }   // plátanos
    for (let i = 0; i < 5; i++) {                                                                  // carteles de precio: etiqueta amarilla con cifra roja
      const tx = x + 10 + i * (w / 5.1), ty = y + h * 0.7 + (i % 2) * 3;
      c.fillStyle = '#ffd84a'; c.fillRect(tx, ty, 15, 9); c.fillStyle = '#c0261c'; c.fillRect(tx + 2, ty + 2, 5, 5); c.fillRect(tx + 9, ty + 3, 4, 3);
    }
    c.globalAlpha = 1; ink('#000', 1);
  }
  // reflejo de cristal sobre cualquier mercancía: haz diagonal claro y velo superior
  const gl = c.createLinearGradient(x, y, x, y + h * 0.5); gl.addColorStop(0, 'rgba(255,255,255,0.18)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gl; c.fillRect(x, y, w, h * 0.5);
  c.fillStyle = 'rgba(255,255,255,0.10)';
  c.beginPath(); c.moveTo(x + w * 0.12, y); c.lineTo(x + w * 0.3, y); c.lineTo(x + w * 0.1, y + h); c.lineTo(x - w * 0.08, y + h); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(x + w * 0.42, y); c.lineTo(x + w * 0.5, y); c.lineTo(x + w * 0.3, y + h); c.lineTo(x + w * 0.22, y + h); c.closePath(); c.fill();
  c.restore();
}

function frame(c: Ctx, x: number, y: number, w: number, h: number, t: number, col: string) {
  c.strokeStyle = col;
  c.lineWidth = t;
  c.strokeRect(x, y, w, h);
}

function drawCell(style0: number, ground: boolean, c: Ctx, m: Ctx, ox: number, oy: number, r: () => number) {
  const SHOPS: Record<number, ['pan' | 'libros' | 'farmacia' | 'zapateria' | 'cafeteria', number]> = { 4: ['pan', 0], 5: ['libros', 3], 6: ['farmacia', 1], 7: ['zapateria', 3], 8: ['cafeteria', 0] };
  const shop = SHOPS[style0]?.[0] ?? null;
  const style = SHOPS[style0]?.[1] ?? (style0 >= 9 && ground ? 1 : style0);                              // los estilos 4-8 reutilizan la planta tipo de 0, 1 o 3; solo cambia el local de la planta baja
  c.save();
  m.save();
  c.translate(ox, oy);
  m.translate(ox, oy);
  plaster(c, 0, 0, r);
  m.fillStyle = '#000';
  m.fillRect(0, 0, CELL, CELL);

  if (style === 0) {
    // ensanche clásico: ventana alta con persiana y balcón de hierro
    if (!ground) {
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
    } else {
      // planta baja: portal / escaparate
      c.fillStyle = '#cfc8b8';
      c.fillRect(0, 226, CELL, 30); // zócalo
      glass(c, m, 40, 60, 176, 160);
      goods(c, 40, 60, 176, 160, shop ?? 'ropa', r);
      frame(c, 40, 60, 176, 160, 7, '#3a3a40');
      const awnA = shop === 'pan' ? '#c8782a' : shop === 'cafeteria' ? '#5a3a22' : '#b84a3a';
      c.fillStyle = awnA;
      c.fillRect(24, 28, 208, 30); // toldo
      for (let i = 0; i < 9; i++) {
        c.fillStyle = i % 2 ? '#f1e7d4' : awnA;
        c.fillRect(24 + i * 23, 28, 23, 30);
      }
      if (shop === 'cafeteria') { c.fillStyle = '#2a1a0f'; c.fillRect(70, 34, 116, 18); c.fillStyle = '#f2dcae'; c.font = 'bold 14px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('CAFETERÍA', 128, 43.5); c.textAlign = 'start'; c.textBaseline = 'alphabetic'; }
      if (shop === 'pan') { c.fillStyle = '#4a2a10'; c.fillRect(70, 34, 116, 18); c.fillStyle = '#f6e3b4'; c.font = 'bold 14px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('PANADERÍA', 128, 43.5); c.textAlign = 'start'; c.textBaseline = 'alphabetic'; }
      m.fillStyle = '#0f0';                                      // rótulo/toldo: se enciende de noche (verde de la máscara; las ventanas son blancas)
      m.fillRect(24, 28, 208, 30);
    }
  } else if (style === 1) {
    // moderno: ventanal corrido de aluminio y antepecho
    if (!ground) {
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
    } else {
      glass(c, m, 10, 40, 236, 176);
      goods(c, 10, 40, 236, 176, shop ?? 'tech', r);
      for (let i = 0; i < 4; i++) {
        c.fillStyle = '#1f2125';
        c.fillRect(10 + i * 59, 40, 5, 176);
      }
      c.fillStyle = '#26272b';
      c.fillRect(0, 12, CELL, 26);
      if (shop === 'farmacia') {
        c.fillStyle = '#0e3d24'; c.fillRect(0, 12, CELL, 26); c.fillStyle = '#2bd873';
        c.fillRect(70, 18, 20, 14); c.fillRect(77, 15, 6, 20);
        c.font = 'bold 17px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('FARMACIA', 156, 26); c.textAlign = 'start'; c.textBaseline = 'alphabetic';
      }
      m.fillStyle = '#0f0';
      m.fillRect(8, 16, CELL - 16, 18);
    }
  } else if (style === 2) {
    // casco antiguo: ventana pequeña con contraventanas de madera
    if (!ground) {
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
    } else {
      // portal con arco
      c.fillStyle = '#6a4a2e';
      c.beginPath();
      c.moveTo(84, 256);
      c.lineTo(84, 110);
      c.arc(128, 110, 44, Math.PI, 0);
      c.lineTo(172, 256);
      c.closePath();
      c.fill();
      c.fillStyle = '#e0d9c5';
      c.fillRect(0, 232, CELL, 24);
      glass(c, m, 196, 90, 40, 70);
    }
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
    if (!ground) {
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
    } else {
      glass(c, m, 30, 70, 196, 150);
      goods(c, 30, 70, 196, 150, shop ?? 'super', r);
      frame(c, 30, 70, 196, 150, 6, '#55585e');
      c.fillStyle = '#d6d3cb';
      c.fillRect(0, 232, CELL, 24);
      c.fillStyle = shop === 'libros' ? '#244a36' : shop === 'zapateria' ? '#5a2a18' : '#e8e4da';    // panel del rótulo
      c.fillRect(40, 26, 176, 32);
      if (shop === 'zapateria') { c.fillStyle = '#f2d6a0'; c.font = 'bold 18px serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ZAPATERÍA', 128, 43); c.textAlign = 'start'; c.textBaseline = 'alphabetic'; }
      if (shop === 'libros') { c.fillStyle = '#f2e6bd'; c.font = 'bold 18px serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('LIBRERÍA', 128, 43); c.textAlign = 'start'; c.textBaseline = 'alphabetic'; }
      c.fillStyle = '#9d9a90';
      c.fillRect(40, 26, 176, 3); c.fillRect(40, 55, 176, 3);
      m.fillStyle = '#0f0';
      m.fillRect(46, 32, 164, 20);
    }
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

/** Elementos en relieve de cada celda (x, y, ancho, alto, altura 0..255; 128 = plano): balcones, cornisas, antepechos, zócalos, contraventanas. */
const RAISED: Record<string, [number, number, number, number, number][]> = {
  '0u': [[62, 20, 132, 12, 190], [56, 208, 144, 18, 235], [0, 244, 256, 12, 215], [66, 206, 124, 4, 160]],
  '0g': [[0, 226, 256, 30, 195], [24, 26, 208, 34, 205], [34, 54, 188, 10, 180]],
  '1u': [[0, 214, 256, 42, 200], [0, 0, 256, 22, 190], [8, 186, 240, 34, 175]],
  '1g': [[0, 12, 256, 26, 205], [8, 38, 240, 6, 185]],
  '2u': [[72, 62, 24, 116, 190], [160, 62, 24, 116, 190], [88, 170, 80, 8, 230], [88, 58, 80, 6, 200]],
  '2g': [[0, 232, 256, 24, 195], [78, 100, 100, 10, 200]],
  '3u': [[0, 160, 256, 68, 215], [40, 30, 176, 10, 190], [40, 154, 176, 6, 195]],
  '3g': [[0, 232, 256, 24, 195], [22, 62, 212, 10, 195]],
};
RAISED['4u'] = RAISED['0u']; RAISED['4g'] = RAISED['0g']; RAISED['5u'] = RAISED['3u']; RAISED['5g'] = RAISED['3g'];
RAISED['6u'] = RAISED['1u']; RAISED['6g'] = RAISED['1g']; RAISED['7u'] = RAISED['3u']; RAISED['7g'] = RAISED['3g']; RAISED['8u'] = RAISED['0u']; RAISED['8g'] = RAISED['0g'];
RAISED['9u'] = RAISED['1u']; RAISED['9g'] = RAISED['1g']; RAISED['10u'] = RAISED['1u']; RAISED['10g'] = RAISED['1g'];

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
    for (const [row, tag] of [[0, 'u'], [1, 'g']] as [number, string][]) {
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
  const W = CELL * FACADE_STYLES, H = CELL * 2;
  const cc = document.createElement('canvas');
  cc.width = W; cc.height = H;
  const mc = document.createElement('canvas');
  mc.width = W; mc.height = H;
  const c = cc.getContext('2d')!, m = mc.getContext('2d')!;
  const r = rng(20251125);
  GLASS_RECTS = [];
  for (let s = 0; s < FACADE_STYLES; s++) {
    drawCell(s, false, c, m, s * CELL, 0, r); // fila superior del canvas = planta tipo
    drawCell(s, true, c, m, s * CELL, CELL, r); // fila inferior = planta baja
  }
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
    for (let py = y; py < y + h; py++) {
      const k = (py + 0.5 - y) / h, ex = top.map((v, i) => v + (bot[i] - v) * k);
      for (let px = x; px < x + w; px++) {
        const i = (py * W + px) * 4;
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
