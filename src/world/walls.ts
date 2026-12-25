import * as THREE from 'three';
import { createFacadeAtlas, FACADE_STYLES } from './facades';
import { ADD } from './wet';
import { BAR_GLSL, DEPTHS, EDGE, HIGH, levelOf, SOLID, THICK } from './balconies';
import { BALCONY, BAND_H, COMMON, COMMON_SPAN, FLOOR, FRAME_COLORS, PLAIN, ROOMS, SHOP, SHUT, SINK, TEXELS, VACANT } from './fronts';

/** Hoja de los locales (tools/make_shop_textures.py): celdas de 512 × 464 px, 4 por fila (fondo de 224, muebles de 120 y género de 120), y debajo los nombres, de 256 × 40. */
export const SHEET = { w: 2048, h: 2680, cw: 512, ch: 464, names: 464 * 5 };
/** Suelos de cada interior (sRGB), en el orden de ROOMS. */
const FLOORS = [0x6a4a32, 0x8a5a3c, 0xb8a88c, 0xc8b89c, 0xc9ccca, 0xb4b0a4, 0xdfe3e2, 0xb08a62, 0xc8b8a0, 0x7a5638, 0xc4c0b8, 0x9aa0a4, 0xd4dcde, 0xb8b4aa, 0xd8dadb, 0x9a7450, 0x8a7a62, 0xc8d4da, 0x8a8c8a, 0xc9bda6, 0x8a6a4a];
export const f1 = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);

/** La pared que pierde ante otra que la pisa (aSink: hacia dónde mira, por los metros que se hunde) se pinta en su sitio, pero con la profundidad que tendría hundida:
 *  la tapa siempre la misma, no parpadea y no se abre ninguna rendija en las esquinas. Desde la cámara, hundir un plano es alejarlo todo él en la misma proporción. */
const SINK_GLSL = `#include <project_vertex>
  float sunk = length(aSink) * ${f1(SINK)};
  if (sunk > 0.0) {
    vec2 facing = normalize(aSink);
    float away = max(dot(facing, cameraPosition.xz - (modelMatrix * vec4(transformed, 1.0)).xz), 0.0);
    gl_Position.z -= projectionMatrix[3].z * sunk / (away + sunk);
  }`;
const vec = (hex: number) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };
export const list = (l: readonly number[]) => `vec3[${l.length}](${l.map(vec).join(', ')})`;

/**
 * La ventana de cada estilo, convertida en puerta donde hay balcón. En píxeles de la celda del atlas (256 = una planta, desde arriba): fila desde la que se estira la ventana, fila de la que sale,
 * última fila (ya en el suelo) y fila de pared lisa para lo que queda por debajo. Así desaparecen la barandilla y la losa pintadas.
 */
const DOORS: Record<number, [number, number, number, number]> = { 0: [100, 100, 170, 12], 1: [100, 100, 183, 32], 2: [44, 68, 148, 20], 3: [90, 90, 156, 12], 9: [100, 100, 183, 20] };
const doors = Array.from({ length: FACADE_STYLES }, (_, i) => DOORS[[0, 1, 2, 3, 0, 3, 1, 3, 0, 9, 9][i]]);
/** Sol que llega a la fachada: lo tapan los balcones (`sunB`). */
const SUN = 'getDirectionalLightInfo( directionalLight, directLight );';
const sunlit = (c: string) => (c.split(SUN).length === 2 ? c.replace(SUN, `${SUN}\n\t\t#if UNROLLED_LOOP_INDEX == 0\n\t\tdirectLight.color *= sunB;\n\t\t#endif`) : c);

const COMMON_GLSL = /* glsl */`
uniform sampler2D uMask;
uniform sampler2D uHeight;
uniform sampler2D uBays;
uniform sampler2D uShop;
uniform float uShopOn;
uniform float uRelief;
uniform float uLow;
uniform float uNight;
uniform float uTime;
uniform sampler2D uWallA;
uniform sampler2D uWallN;
uniform float uWallOn;
uniform vec4 uWallSize;
uniform vec4 uWallMean;
uniform vec2 uBal;           // metros a los que los balcones empiezan a encoger y desaparecen (0: no hay)
varying vec3 vBay;           // primera ficha de la fachada · estilo, paño liso y número de tramos · metros por tramo, y si lleva balcones. Iguales en los tres vértices de cada triángulo; sin «flat», que en Windows mete un paso de geometría (en la gráfica integrada, 2 ms)
varying float vWalk;         // metros sobre la acera
const vec3 FRAMES[${FRAME_COLORS.length}] = ${list(FRAME_COLORS)};
const vec3 FLOORS[${FLOORS.length}] = ${list(FLOORS)};
const vec2 SHEET = vec2(${f1(SHEET.w)}, ${f1(SHEET.h)});
const vec4 DOORS[${FACADE_STYLES}] = vec4[${FACADE_STYLES}](${doors.map((d) => `vec4(${d.map(f1).join(', ')})`).join(', ')});
const float DEPTHS[${DEPTHS.length}] = float[${DEPTHS.length}](${DEPTHS.map(f1).join(', ')});
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 slin(vec3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
// cuánto del píxel (w metros de ancho) cae entre a y b: bordes suaves de cerca y sin parpadeo de lejos
float cov(float v, float a, float b, float w) { return clamp((v - a) / w + 0.5, 0.0, 1.0) - clamp((v - b) / w + 0.5, 0.0, 1.0); }
${BAR_GLSL}
// balcones de un tramo (fronts.ts): bits, plantas, barandilla, y vuelo y borde
vec4 hung(float id) { int i = int(id); return floor(texelFetch(uBays, ivec2((i & 255) * ${TEXELS} + 4, i >> 8), 0) * 255.0 + 0.5); }
// en la planta k: 0 no hay; 1 hay, + 2 si sigue por la izquierda, + 4 si sigue por la derecha
float hangs(vec4 f, float k) { return k < 0.5 || k > f.y - 0.5 ? 0.0 : mod(floor(k < 1.5 ? f.x : f.x / 8.0), 8.0); }
// parte del píxel que cae dentro del balcón, a lo ancho
float span(float x, float c, float edge, float bw, float w) { return c < 0.5 ? 0.0 : cov(x, mod(c, 4.0) > 1.5 ? -9.0 : edge, c > 3.5 ? bw + 9.0 : bw - edge, w); }
// sombra de la barandilla: u a lo ancho, v en alto, y lo borrosa que llega a la pared
float veil(float rail, float u, float v, float w) {
  if (rail > ${f1(SOLID - 0.5)} && rail < ${f1(SOLID + 0.5)}) return 1.0;
  float top = strip(v - ${f1(HIGH - 0.02)}, 0.022, w);
  if (rail < 1.5) return max(top, max(comb(u, 0.125, 0.009, w), 0.3 * rail * (cov(v, 0.07, 0.21, w) + cov(v, 0.81, 0.98, w))));
  return max(top, rail < 2.5 ? 0.14 : max(comb(v - 0.04, 0.15, 0.013, w), comb(u, 1.35, 0.02, w)));
}
// montantes de carpintería cada ~1,35 m entre a y b (los de los extremos incluidos)
float posts(float x, float a, float b, float w) {
  float l = b - a; if (l < 0.25) return 0.0;
  float p = l / max(1.0, floor(l / 1.35 + 0.5)), d = abs(mod(x - a + p * 0.5, p) - p * 0.5);
  return clamp((0.027 - d) / w + 0.5, 0.0, 1.0) * cov(x, a - 0.03, b + 0.03, w);
}
// lámina de un local: x en metros (se repite cada 6,4), py = fila de la celda en píxeles
vec4 sheet(vec2 cell, float x, float py, vec2 gx, vec2 gy) {
  return textureGrad(uShop, vec2(cell.x * ${f1(SHEET.cw)} + clamp(mod(x, 6.4) * 80.0, 1.0, 511.0), cell.y * ${f1(SHEET.ch)} + py) / SHEET, gx, gy);
}
// capa de pared según el estilo del atlas y el edificio (su color de vértice da un azar estable por edificio)
float wallLayer(float st, vec3 bc) {
  float b = st < 3.5 ? st : (st == 4.0 || st == 8.0) ? 0.0 : st == 6.0 ? 1.0 : (st == 5.0 || st == 7.0) ? 3.0 : 9.0;
  float h = h21(floor(bc.rg * 251.0) + floor(bc.b * 251.0) * 0.37);
  if (b < 0.5) return h < 0.25 ? 1.0 : 0.0;          // ensanche: estuco pintado (y algo de enlucido)
  if (b < 1.5) return h < 0.5 ? 3.0 : 0.0;           // moderno: la mitad, hormigón
  if (b < 2.5) return 1.0;                           // casco antiguo: enlucido rugoso
  if (b < 3.5) return h < 0.45 ? 2.0 : 0.0;          // bloque residencial: caravista o estuco
  return 0.0;                                        // playa: estuco pintado
}
vec4 pick4(vec4 v, float l) { return l < 0.5 ? vec4(v.x) : l < 1.5 ? vec4(v.y) : l < 2.5 ? vec4(v.z) : vec4(v.w); }
// normal de la textura de pared con un marco tangente por derivadas (sin tangentes en la malla)
vec3 wallNormal(vec3 pos, vec3 n, vec2 uv, vec3 tn) {
  vec3 dp1 = dFdx(pos), dp2 = dFdy(pos); vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 dp2p = cross(dp2, n), dp1p = cross(n, dp1);
  vec3 T = dp2p * du1.x + dp1p * du2.x, B = dp2p * du1.y + dp1p * du2.y;
  float im = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  return normalize(mat3(T * im, B * im, n) * tn);
}
vec3 reliefNormal(vec3 pos, vec3 n, vec2 dH, float fd) {
  vec3 sx = normalize(dFdx(pos)), sy = normalize(dFdy(pos));
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * fd;
  vec3 grad = sign(det) * (dH.x * r1 + dH.y * r2);
  return normalize(abs(det) * n - grad);
}`;

const FACE_GLSL = /* glsl */`
  // --- en qué tramo y planta cae el píxel
  float b0id = floor(vBay.x + 0.5), bq = floor(vBay.y + 0.5), nB = floor(bq / 32.0); bq -= nB * 32.0;
  float blank = step(15.5, bq), stl = bq - 16.0 * blank, balc = step(${f1(BALCONY / 1000 - 0.0005)}, vBay.z), bw = vBay.z - ${f1(BALCONY / 1000)} * balc;
  vec2 cuv = vMapUv, dux = dFdx(cuv), duy = dFdy(cuv);
  float bk = clamp(floor(cuv.x), 0.0, max(nB - 1.0, 0.0));
  vec2 fc = vec2(clamp(cuv.x - bk, 0.0, 1.0), fract(cuv.y));
  vec2 foot = max((abs(dux) + abs(duy)) * vec2(bw, ${f1(FLOOR)}), vec2(0.0015));                 // metros que abarca el píxel
  float y = cuv.y * ${f1(FLOOR)}, h = y, kind = 99.0, zone = ${f1(FLOOR)};                          // h: metros sobre el suelo del local; zone: alto de la planta baja (en cuesta, más)
  vec4 b0 = vec4(0.0), b1 = vec4(0.0); ivec2 tc = ivec2(0);
  if (blank > 0.5) kind = ${f1(PLAIN)};
  else if (cuv.y < 1.0) {                                                                        // planta baja: lo que diga la ficha del tramo (fronts.ts)
    int id = int(b0id) + int(b0id < ${f1(COMMON)} - 0.5 ? mod(bk, ${f1(COMMON_SPAN)}) : bk);
    tc = ivec2((id & 255) * ${TEXELS}, id >> 8);
    b0 = floor(texelFetch(uBays, tc, 0) * 255.0 + 0.5); b1 = floor(texelFetch(uBays, tc + ivec2(1, 0), 0) * 255.0 + 0.5);
    float drop = (b1.x * 256.0 + b1.y) / 200.0 - 1.0, roof = ${f1(FLOOR)} * (1.0 - floor(max(drop, 0.0) / ${f1(FLOOR)} + 0.02));   // en mucha cuesta caben plantas enteras entre el local y la planta baja del edificio
    if (y < roof) { kind = b0.x; h = y + drop; zone = roof + drop; }
  }
  bool up = kind > 90.0, cell = kind < 10.5 && h >= 0.0 && h < ${f1(FLOOR)}, shopz = kind > 15.5 && kind < 18.5 && h >= 0.0;
  float plinth = !up && h < 0.0 ? 1.0 : 0.0;
  // --- la vista respecto a la fachada, que es vertical: bastan su normal y la vertical
  vec3 ip = -vViewPosition, iN = normalize(cross(dFdx(ip), dFdy(ip)));
  if (dot(iN, ip) > 0.0) iN = -iN;                                                                      // hacia la cámara
  vec3 iB = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), iT = cross(iB, iN);
  // --- balcones: la ventana llega hasta el suelo, y la losa de arriba y la barandilla dan sombra. La del sol sale de su ángulo, así que se ve en todas las calidades y a cualquier distancia
  float sunB = 1.0, aoB = 1.0, cy = fc.y, py = fc.y, md = length(ip);                                    // cy: fila de la celda; py: altura dentro de la habitación
  if (balc > 0.5 && md < uBal.y) {
    float lv = stl > 8.5 ? ${f1(levelOf(9))} : ${f1(levelOf(0))}, near = 1.0 - smoothstep(uBal.x, uBal.y, md), X = fc.x * bw;
    vec4 bf = hung(b0id + bk);
    if (up && near > 0.5 && hangs(bf, floor(cuv.y)) > 0.5) {
      vec4 d = DOORS[int(stl + 0.5)]; float r = (1.0 - fc.y) * 256.0, fr = 256.0 * (1.0 - lv / ${f1(FLOOR)});
      cy = 1.0 - (r < d.x ? r * d.y / d.x : r < fr ? mix(d.y, d.z, (r - d.x) / (fr - d.x)) : d.w) / 256.0;
      py = max(fc.y - lv / ${f1(FLOOR)}, 0.0) / (1.0 - lv / ${f1(FLOOR)});
    }
    float k0 = max(floor((y - lv) / ${f1(FLOOR)}), 0.0), hs = y - lv - k0 * ${f1(FLOOR)}, D = DEPTHS[int(mod(bf.w, 8.0))] * near, edge = floor(bf.w / 8.0) * ${EDGE}, rail = bf.z;      // planta en la que se está, y altura sobre su suelo
    float own = hangs(bf, k0), over = hangs(bf, k0 + 1.0), gap = ${f1(FLOOR - THICK)} - hs;                       // gap: metros hasta la losa de arriba
    aoB = (1.0 - 0.5 * span(X, over, edge, bw, 0.3) * exp(-max(gap, 0.0) / 0.45) * near) * (1.0 - span(X, own, edge, bw, 0.2) * near * (0.3 * exp(-max(hs, 0.0) / 0.12) + (rail > ${f1(SOLID - 0.5)} && rail < ${f1(SOLID + 0.5)} ? 0.3 * smoothstep(1.2, 0.2, hs) : 0.0)));
    #if NUM_DIR_LIGHTS > 0
    vec3 sun = directionalLights[0].direction; sun = vec3(dot(sun, iT), dot(sun, iB), dot(sun, iN));                   // a lo ancho, arriba y hacia fuera
    if (sun.z > 0.01 && sun.y > 0.01) {
      float t = gap / sun.y, s = X + sun.x * t, w = max(foot.x, foot.y) + 0.009 * max(t, 0.0), sh = t > 0.0 ? clamp((D - sun.z * t) / w + 0.5, 0.0, 1.0) : 1.0;      // hasta la losa de arriba; w: penumbra
      if (sh > 0.0) { float b = bk + floor(s / bw); sh *= b < -0.5 || b > nB - 0.5 ? 0.0 : span(s - (b - bk) * bw, hangs(b == bk ? bf : hung(b0id + b), k0 + 1.0), edge, bw, w); }
      sunB = 1.0 - sh;
      if (uLow < 0.5 && own > 0.5 && hs > 0.0) {                                                                   // la barandilla de este piso: el rayo sale por el frente o por un costado
        float a = mod(own, 4.0) > 1.5 ? -9.0 : edge, b = own > 3.5 ? bw + 9.0 : bw - edge, tf = D / sun.z, ts = X > a && X < b ? (sun.x > 0.0 ? b - X : a - X) / (abs(sun.x) < 1e-3 ? 1e-3 : sun.x) : 0.0;
        t = min(tf, ts); float hr = hs + sun.y * t; w = max(foot.x, foot.y) + 0.009 * t;
        if (t > 0.0) sunB *= 1.0 - near * veil(rail, tf < ts ? X + sun.x * t : sun.z * t, hr, w) * clamp((${f1(HIGH)} - hr) / w + 0.5, 0.0, 1.0);
      }
    }
    #endif
  }
  // --- pared lisa, o celda del atlas (planta tipo, portales, garajes, ventanas…)
  const vec2 NC = vec2(${FACADE_STYLES}.0, 2.0);
  vec2 gx = dux * 0.96 / NC, gy = duy * 0.96 / NC, auv = vec2(0.0);
  vec3 fac = vec3(0.886, 0.861, 0.812);
  vec4 mk = vec4(0.0);
  float hC = 0.5, hX = 0.5, hY = 0.5;
  if (up || cell) {
    auv = ((up ? vec2(stl, 0.0) + vec2(fc.x, cy) * 0.96 : vec2(kind, 1.0) + vec2(fc.x, h / ${f1(FLOOR)}) * 0.96) + 0.02) / NC;
    fac = textureGrad(map, auv, gx, gy).rgb; mk = textureGrad(uMask, auv, gx, gy);
    hC = textureGrad(uHeight, auv, gx, gy).r; hX = hC; hY = hC;
    if (uLow < 0.5) { hX = textureGrad(uHeight, auv + gx, gx, gy).r; hY = textureGrad(uHeight, auv + gy, gx, gy).r; }
  }
  float win = mk.r;
  float recess = 1.0 - smoothstep(0.05, 0.35, hC);                              // dentro del hueco de la ventana: más oscuro
  float ledge = smoothstep(0.62, 0.9, hC);                                      // molduras y balcones: algo más claros
  float bare = plinth > 0.5 ? 0.0 : up || cell ? (1.0 - clamp(mk.g, 0.0, 1.0)) * smoothstep(0.70, 0.86, dot(fac, vec3(0.2126, 0.7152, 0.0722))) : 1.0;   // paño liso: ahí va la pared fotográfica (el verde de la máscara cubre cristal y faroles)
  vec3 face = vec3(0.0); float faceA = 0.0, rS = 0.88, mS = 0.0, hS = 0.5, gp = 0.0, gs = 0.0, open = 0.0, bandA = 0.0, bandT = 0.0, sheen = 0.0;   // lo que tapa la pared del edificio (color propio), y cristal de vivienda (gp) y de local (gs)
  vec3 bandC = vec3(0.0); float glow = 0.0;                                                      // rótulo encendido
  float WW = bw, x = fc.x * bw, room = 19.0, off = 0.0, ceilH = 2.75, lights = 1.0;                 // hueco del interior: ancho, posición, tipo, parte de la lámina y altura del techo
  if (plinth > 0.5) {                                                            // en cuesta, por debajo del suelo del tramo: sillares de ~0,9 × 0,45 m a matajuntas
    fac = vec3(0.624, 0.578, 0.479);
    float yy = -y, cr = floor(yy / 0.45), jw = clamp(0.05 / max(foot.x, foot.y), 0.0, 1.0);
    float jn = max(step(fract(yy / 0.45), 0.06), step(fract((cuv.x * bw + cr * 0.45) / 0.9), 0.03));
    fac *= mix(0.98, (1.0 - 0.22 * jn) * (0.96 + 0.08 * h21(vec2(floor((cuv.x * bw + cr * 0.45) / 0.9), cr))), jw);
  }
  // --- local: revestimiento, zócalo, carpintería, puerta, rótulo y persiana
  if (shopz) {
    vec4 b2 = texelFetch(uBays, tc + ivec2(2, 0), 0), b3 = texelFetch(uBays, tc + ivec2(3, 0), 0);
    float len = mod(floor(b0.y / 4.0), 4.0) + 1.0, night = mod(floor(b0.y / 16.0), 4.0), seed = b2.w * 255.0, sd = fract(seed * 0.381);
    WW = len * bw; x += mod(b0.y, 4.0) * bw; room = b0.w; off = len < 1.5 ? (sd < 0.5 ? 0.0 : 3.2) : sd * 6.4 * step(2.5, len);
    float G = 2.42 + clamp((zone - ${f1(FLOOR)}) * 0.4, 0.0, 0.7), P = 0.17, wx = foot.x, wy = foot.y, shed = step(17.5, room) * step(room, 18.5);
    ceilH = G + 0.3;
    vec3 clad = slin(b3.rgb), frameC = FRAMES[int(b3.w * 255.0 + 0.5)];
    float hasC = step(0.004, clad.r + clad.g + clad.b);
    face = clad; faceA = hasC * cov(h, -1.0, G + ${f1(BAND_H + 0.09)}, wy); rS = 0.55;
    hS = 0.5 + 0.05 * faceA;
    float hole = cov(x, P, WW - P, wx) * cov(h, 0.0, G, wy), dc = b1.z / 255.0 * WW, dw = shed > 0.5 ? WW : len > 2.5 ? 0.85 : 0.45, door = cov(x, dc - dw, dc + dw, wx);
    float base = hole * (1.0 - door) * cov(h, -1.0, b1.w / 200.0, wy);
    // cristal y carpintería
    float edge = 1.0 - cov(x, P + 0.055, WW - P - 0.055, wx) * cov(h, -1.0, G - 0.055, wy);
    float wood = max(edge, max(posts(x, P, dc - dw, wx), posts(x, dc + dw, WW - P, wx)) * step(shed, 0.5));
    wood = max(wood, (1.0 - door) * cov(h, b1.w / 200.0 - 0.01, b1.w / 200.0 + 0.055, wy));
    wood = max(wood, max(door, step(0.55, sd)) * cov(h, 2.09, 2.15, wy) * (1.0 - shed));
    float leaf = door * cov(h, -1.0, 2.1, wy) * (1.0 - shed), side = abs(x - dc);
    wood = max(wood, leaf * max(cov(side, dw - 0.075, dw + 0.03, wx), max(cov(h, -1.0, 0.15, wy), step(0.7, dw) * cov(side, -0.04, 0.04, wx))));
    float bar = leaf * cov(abs(side - (dw > 0.7 ? 0.11 : dw - 0.14)), -0.02, 0.02, wx) * cov(h, 0.85, 1.4, wy) * (dw > 0.7 ? 1.0 : step(0.0, (x - dc) * (sd - 0.5)));
    wood *= hole * (1.0 - base); bar *= hole;
    face = mix(face, hasC > 0.5 ? clad * 0.55 : vec3(0.085, 0.08, 0.075), base); face = mix(face, frameC, wood); face = mix(face, vec3(0.55, 0.56, 0.57), bar);
    faceA = max(faceA, hole); gs = hole * (1.0 - base) * (1.0 - wood) * (1.0 - bar);
    hS = mix(hS, 0.3, hole); hS = mix(hS, 0.44, base); hS = mix(hS, 0.37, wood); hS = mix(hS, 0.46, bar);
    rS = mix(rS, 0.42, max(wood, bar)); mS = 0.35 * wood + 0.75 * bar;
    // rótulo: banda con el nombre (los comercios reales llevan el suyo encima)
    float bd = cov(x, 0.04, WW - 0.04, wx) * cov(h, G, G + ${f1(BAND_H)}, wy);
    bandC = slin(b2.rgb);
    float bl = dot(bandC, vec3(0.2126, 0.7152, 0.0722)), dayS = 1.0 - 0.22 * cov(h, G, G + 0.05, wy) + 0.12 * cov(h, G + ${f1(BAND_H - 0.04)}, G + 1.0, wy);
    // el nombre, al ancho del local
    float tw = min(WW - 0.45, 3.3), tx = (x - WW * 0.5) / tw + 0.5, ty = 0.5 - (h - G - ${f1(BAND_H / 2)}) / (tw / 6.4);
    bool sale = kind > ${f1(VACANT)} - 0.5 || kind > ${f1(SHUT)} - 0.5;
    if (b0.z < 254.5 && uShopOn > 0.5 && !sale && tx > 0.0 && tx < 1.0 && ty > 0.0 && ty < 1.0) {
      vec2 cn = vec2(mod(b0.z, 8.0), floor(b0.z / 8.0)), tg = vec2(256.0, 40.0) / SHEET / vec2(tw, tw / 6.4);
      bandT = textureGrad(uShop, vec2(cn.x * 256.0 + 1.0 + tx * 254.0, ${f1(SHEET.names)} + (cn.y + 0.02 + ty * 0.96) * 40.0) / SHEET, vec2(dux.x * bw, -dux.y * ${f1(FLOOR)}) * tg, vec2(duy.x * bw, -duy.y * ${f1(FLOOR)}) * tg).a * bd;
    }
    vec3 ink = bl > 0.3 ? (sd < 0.35 ? vec3(0.02) : sd < 0.7 ? vec3(0.30, 0.03, 0.03) : vec3(0.02, 0.07, 0.17)) : sd < 0.55 ? vec3(0.93, 0.92, 0.88) : sd < 0.8 ? vec3(0.86, 0.62, 0.22) : vec3(0.95, 0.85, 0.62);
    face = mix(face, mix(bandC * dayS, ink, bandT), bd); faceA = max(faceA, bd); bandA = bd; rS = mix(rS, 0.42, bd); hS = mix(hS, 0.62 + 0.05 * bandT, bd); bandC = mix(bandC, ink, bandT);
    // persiana metálica: bajada en los locales cerrados y, de noche, en los que cierran
    float late = 0.18 + 0.4 * sd, shut = kind > ${f1(SHUT)} - 0.5 && kind < ${f1(SHUT)} + 0.5 ? 1.0 : night > 0.5 && night < 1.5 && kind < ${f1(SHOP)} + 0.5 ? smoothstep(late, late + 0.12, uNight) : 0.0;
    float slat = hole * cov(h, mix(G - 0.28 * shed, 0.04, shut), G + 0.1, wy) * step(0.001, shut + shed), mesh = kind < ${f1(SHOP)} + 0.5 && shed < 0.5 && fract(seed * 0.553) < 0.5 ? 1.0 : 0.0;   // la mitad, de malla: se ve el escaparate encendido
    glow = night < 0.5 ? 1.0 : night < 1.5 ? mix(1.0, fract(seed * 0.271) < 0.6 ? 0.5 : 0.0, shut) : 0.75;
    if (slat > 0.0) {
      float lp = clamp(0.03 / wy, 0.0, 1.0), sw = 0.5 + 0.5 * cos(h * 78.5), mt = fract(seed * 0.717);
      vec3 sc = kind > ${f1(SHUT)} - 0.5 ? slin(b2.rgb) : mt < 0.55 ? vec3(0.42, 0.43, 0.43) : mt < 0.8 ? vec3(0.30, 0.29, 0.27) : slin(b2.rgb) * 0.8 + 0.03;
      face = mix(face, sc * mix(0.86, 0.66 + 0.34 * sw, lp) * (0.92 + 0.08 * h21(vec2(floor(h * 12.5), seed))) * (1.0 - 0.22 * smoothstep(0.7, 0.0, h)), slat);
      rS = mix(rS, 0.5, slat); mS = mix(mS, 0.25, slat); hS = mix(hS, 0.34 + 0.05 * sw * lp, slat); gs *= 1.0 - slat * mix(1.0, mix(0.55, smoothstep(0.35, 0.75, sw), lp), mesh);
    }
    if (sale && b0.z < 254.5 && uShopOn > 0.5) {                                                  // cartel de «se alquila», «se vende» o «se traspasa»
      float px = (x - WW * 0.5) / 1.15 + 0.5, py = 0.5 - (h - 1.62) / 0.42, ps = cov(x, WW * 0.5 - 0.6, WW * 0.5 + 0.6, wx) * cov(h, 1.36, 1.88, wy);
      vec2 cn = vec2(mod(b0.z, 8.0), floor(b0.z / 8.0)), tg = vec2(256.0, 40.0) / SHEET / vec2(1.15, 0.18);
      float a = px > 0.0 && px < 1.0 && abs(py - 0.5) < 0.215 ? textureGrad(uShop, vec2(cn.x * 256.0 + 1.0 + px * 254.0, ${f1(SHEET.names)} + (cn.y + 0.5 + (py - 0.5) / 0.44) * 40.0) / SHEET, vec2(dux.x * bw, -dux.y * ${f1(FLOOR)}) * tg, vec2(duy.x * bw, -duy.y * ${f1(FLOOR)}) * tg).a : 0.0;
      face = mix(face, mix(sd < 0.6 ? vec3(0.80, 0.24, 0.03) : vec3(0.86, 0.85, 0.80), sd < 0.6 ? vec3(0.95) : vec3(0.62, 0.05, 0.04), a), ps); gs *= 1.0 - ps; rS = mix(rS, 0.7, ps);
    }
    if (kind > ${f1(VACANT)} - 0.5) {                                                             // local vacío: papel pegado por dentro del cristal
      float pa = gs * cov(h, -1.0, 1.95 + 0.12 * sin(x * 2.1 + seed), wy) * (1.0 - 0.75 * leaf);
      face = mix(face, vec3(0.50, 0.40, 0.27) * (0.9 + 0.1 * sin(x * 7.0 + sin(h * 3.0))) * (1.0 - 0.2 * cov(fract(x / 1.05), 0.0, 0.02, wx)), pa * 0.93); gs *= 1.0 - pa * 0.93; rS = mix(rS, 0.8, pa); lights = 0.0;
    }
    lights *= night < 0.5 ? 1.0 : night < 1.5 ? 1.0 - shut * (1.0 - 0.45 * mesh) : mix(1.0, 0.36, smoothstep(late, late + 0.2, uNight));
    open = shed; sheen = gs * (1.0 - shed);
    float aw = step(63.5, b0.y) * cov(h, 0.7, G + 0.12, 0.9);                                      // sombra del toldo
    face *= 1.0 - 0.38 * aw;
    bare *= 1.0 - faceA;
  } else if (cell && kind < 3.5) { gs = mk.b; sheen = gs; lights = 0.75; off = h21(vec2(b0id, bk)) < 0.5 ? 0.0 : 3.2; }   // vestíbulo tras el cristal del portal
  else gp = mk.b * (1.0 - uLow);
  vec3 wall = fac * vColor.rgb;
  vec2 dRelief = vec2(hX - hC, hY - hC) * uRelief + vec2(dFdx(hS), dFdy(hS)) * uRelief * 0.8;
  // --- pared fotográfica (?walls=0 la quita): solo en el paño liso
  float wW = 0.0; vec2 wuv = vec2(0.0); vec4 wa = vec4(1.0); vec3 wtn = vec3(0.0, 0.0, 1.0);
  if (uWallOn > 0.5 && uLow < 0.5) {
    float lay = wallLayer(stl, vColor.rgb); vec2 wm = vec2(cuv.x * bw, y);
    wuv = wm / pick4(uWallSize, lay).x;
    vec2 wgx = dFdx(wuv), wgy = dFdy(wuv);
    vec2 tuv = vec2(fract(wuv.x), (lay + 0.004 + fract(wuv.y) * 0.992) * 0.25);
    vec2 tgx = vec2(wgx.x, wgx.y * 0.248), tgy = vec2(wgy.x, wgy.y * 0.248);
    wa = textureGrad(uWallA, tuv, tgx, tgy);
    wW = bare;
    if (lay > 1.5 && lay < 2.5) wall = mix(wall, wa.rgb * 0.92 * vColor.rgb, wW);                       // caravista: el ladrillo manda sobre el color del edificio
    else wall *= mix(1.0, clamp(1.0 + (dot(wa.rgb, vec3(0.2126, 0.7152, 0.0722)) / pick4(uWallMean, lay).x - 1.0) * 1.8, 0.55, 1.4), wW);   // grano del estuco, algo exagerado para que se lea a distancia
    // envejecimiento: manchas grandes (~9 m) sacadas del enlucido rugoso, distintas en cada edificio
    vec2 muv = wm / 9.0 + h21(floor(vColor.rg * 97.0)) * 7.0;
    vec2 mgx = dFdx(muv), mgy = dFdy(muv);
    float st = dot(textureGrad(uWallA, vec2(fract(muv.x), (1.004 + fract(muv.y) * 0.992) * 0.25), vec2(mgx.x, mgx.y * 0.248), vec2(mgy.x, mgy.y * 0.248)).rgb, vec3(0.2126, 0.7152, 0.0722)) / uWallMean.y;
    wall *= mix(1.0, clamp(1.0 + (st - 1.0) * 2.2, 0.7, 1.15), wW);
    wtn = mix(vec3(0.0, 0.0, 1.0), (textureGrad(uWallN, tuv, tgx, tgy).xyz * 2.0 - 1.0) * vec3(1.0, -1.0, 1.0), wW);   // la imagen va sin voltear (v hacia abajo): se invierte el verde de la normal OpenGL
  }
  wall *= (1.0 - 0.18 * recess) * (1.0 + 0.07 * ledge);
  diffuseColor.rgb = mix(wall, face, faceA) * mix(0.58, 1.0, smoothstep(0.0, 1.5, vWalk)) * aoB;               // oclusión ambiental: la base de la fachada, donde se junta con la acera, más oscura
  // --- ventanas encendidas de noche: temperatura de color y brillo distintos por ventana y algún televisor parpadeando
  vec2 wc = vec2(bk + mod(b0id, 211.0) * 1.3, floor(cuv.y) + 3.0 + stl * 7.0);
  float hA = h21(wc), hB = h21(wc + 17.3), hK = h21(wc + 41.7);
  float lit = step(0.55, hA);
  vec3 wcol = hK < 0.62 ? vec3(1.0, 0.72, 0.38) : hK < 0.84 ? vec3(1.0, 0.88, 0.66) : hK < 0.94 ? vec3(0.62, 0.78, 1.0) : vec3(0.75, 1.0, 0.85);
  float tv = (hK >= 0.84 && hK < 0.94) ? 0.78 + 0.22 * sin(uTime * 8.0 + hB * 60.0) : 1.0;
  float bright = (0.32 + 0.62 * hB) * tv * 0.85;
  // --- interior en perspectiva (mapeo interior)
  vec3 id3 = ip / md, roomC = vec3(0.0);
  vec3 ray = vec3(dot(id3, iT), dot(id3, iB), max(dot(id3, -iN), 0.04));                                  // metros: a lo ancho, a lo alto y hacia dentro
  if (abs(ray.x) < 1e-4) ray.x = 1e-4; if (abs(ray.y) < 1e-4) ray.y = 1e-4;
  if (gp > 0.003) {                                                                                      // vivienda: fondo, paredes, suelo y techo, con muebles, persianas y cortinas distintas en cada ventana
    vec3 rd = ray / vec3(3.2, 3.1, 4.5), p0 = vec3(fc.x, cell ? h / ${f1(FLOOR)} : py, 0.0);                // celda de 3,2 × 3,1 m y 4,5 m de fondo
    float tx = ((rd.x > 0.0 ? 1.0 : 0.0) - p0.x) / rd.x, ty = ((rd.y > 0.0 ? 1.0 : 0.0) - p0.y) / rd.y, tz = 1.0 / rd.z;
    float t = min(tz, min(tx, ty));
    vec3 hp = p0 + rd * t;
    float hW = h21(wc + 3.3), hF = h21(wc + 8.7), hU = h21(wc + 12.9), hP = h21(wc + 27.1);
    vec3 wallC = hW < 0.3 ? vec3(0.93, 0.91, 0.86) : hW < 0.5 ? vec3(0.84, 0.83, 0.80) : hW < 0.64 ? vec3(0.78, 0.85, 0.88) : hW < 0.8 ? vec3(0.92, 0.84, 0.70) : hW < 0.9 ? vec3(0.80, 0.87, 0.76) : vec3(0.95, 0.78, 0.70);
    vec3 floorC = hF < 0.5 ? vec3(0.46, 0.30, 0.18) : hF < 0.8 ? vec3(0.76, 0.72, 0.64) : vec3(0.56, 0.54, 0.52);
    if (t == tz) {                                                                               // pared del fondo: mueble bajo, cuadro y puerta
      roomC = wallC * 0.8;
      if (hU < 0.55 && hp.y < 0.3 && abs(hp.x - (0.3 + 0.4 * hP)) < 0.22 + 0.12 * hU) roomC = hU < 0.25 ? vec3(0.32, 0.22, 0.15) : hU < 0.4 ? vec3(0.55, 0.57, 0.6) : vec3(0.25, 0.3, 0.42);
      else if (hP < 0.6 && abs(hp.y - 0.58) < 0.1 && abs(hp.x - (0.25 + 0.5 * hU)) < 0.12) roomC = hP < 0.2 ? vec3(0.75, 0.35, 0.2) : hP < 0.4 ? vec3(0.25, 0.45, 0.6) : vec3(0.85, 0.8, 0.55);
      else if (hP > 0.75 && hp.y < 0.68 && abs(hp.x - (hU < 0.5 ? 0.12 : 0.88)) < 0.1) roomC = vec3(0.42, 0.3, 0.2);
    } else if (t == tx) {                                                                        // paredes laterales, una más en sombra que la otra
      roomC = wallC * (rd.x > 0.0 ? 0.62 : 0.72);
      if (hU > 0.6 && hp.y < 0.36 && hp.z > 0.25 && hp.z < 0.7) roomC = vec3(0.3, 0.26, 0.24);   // sofá o cama contra la pared
    } else if (rd.y < 0.0) {                                                                     // suelo con algo de veta
      roomC = floorC * (0.55 + 0.08 * sin(hp.x * 40.0 + hF * 9.0));
    } else {                                                                                     // techo, con la lámpara en el centro
      roomC = vec3(0.92, 0.91, 0.88) * 0.78;
      if (length(vec2(hp.x - 0.5, hp.z - 0.5)) < 0.06) roomC = vec3(1.0, 0.96, 0.86);
    }
    roomC *= mix(1.0, 0.3, clamp(hp.z, 0.0, 1.0));                                              // la luz del día entra por la ventana y se pierde hacia el fondo
    vec2 gq = textureGrad(uHeight, auv, gx, gy).gb;                                              // posición dentro del hueco: v hacia arriba, u a lo ancho
    float hBl = h21(wc + 31.7);
    if (hBl < 0.32) {                                                                            // persiana veneciana bajada a medias
      float cv = 0.15 + 0.7 * h21(wc + 33.3);
      if (gq.x > 1.0 - cv) roomC = vec3(0.86, 0.83, 0.76) * (0.82 + 0.18 * step(0.3, fract(gq.x * 38.0)));
    } else if (hBl < 0.58) {                                                                     // cortinas recogidas a los lados, algo translúcidas
      float cw = 0.14 + 0.2 * h21(wc + 35.1);
      vec3 cc = h21(wc + 36.6) < 0.6 ? vec3(0.94, 0.92, 0.86) : h21(wc + 36.6) < 0.8 ? vec3(0.78, 0.66, 0.5) : vec3(0.55, 0.62, 0.7);
      float side = min(gq.y, 1.0 - gq.y);
      if (side < cw) roomC = mix(roomC, cc * (0.8 + 0.2 * sin(gq.y * 90.0)), 0.85);
      else if (h21(wc + 38.2) < 0.5) roomC = mix(roomC, vec3(0.95, 0.94, 0.9), 0.45);             // visillo
    }
  }
  vec3 shopC = vec3(0.0);
  if (gs > 0.003 && uShopOn > 0.5) {                                                                     // local (o vestíbulo): paredes, suelo y techo, muebles a 2,3 m y género a medio metro del cristal
    vec2 rc = vec2(mod(room, 4.0), floor(room / 4.0)), g1 = vec2(dux.x * bw, -dux.y * ${f1(FLOOR)}) * 80.0, g2 = vec2(duy.x * bw, -duy.y * ${f1(FLOOR)}) * 80.0;
    float dist = length(ip), wide = max(length(g1), length(g2)), lim = min(1.0, 12.0 / max(wide, 0.001)), py0 = (2.8 - clamp(h / ceilH, 0.0, 1.0) * 2.76) * 80.0;
    if (uLow > 0.5 || wide > 9.0) shopC = sheet(rc, x + off, clamp(py0, 2.0, 222.0), g1 * lim / SHEET, g2 * lim / SHEET).rgb * 0.7;      // de lejos o en calidad baja, plano
    else {
      const float D = 5.0;
      float tx = ((ray.x > 0.0 ? WW - 0.06 : 0.06) - x) / ray.x, ty = ((ray.y > 0.0 ? ceilH : 0.0) - h) / ray.y, tz = D / ray.z, t = max(min(tz, min(tx, ty)), 0.0);
      vec3 hp = vec3(x, h, 0.0) + ray * t;
      float k = lim * (1.0 + t / dist);
      if (t == ty) {
        if (ray.y < 0.0) {                                                                                 // suelo de baldosas
          vec2 q = abs(fract(hp.xz / 0.6) - 0.5); float jt = clamp(0.012 / (foot.x * 2.0 + 0.004), 0.0, 1.0);
          shopC = FLOORS[int(room + 0.5)] * (0.62 - 0.16 * step(0.485, max(q.x, q.y)) * jt) * (0.94 + 0.06 * h21(floor(hp.xz / 0.6)));
        } else { vec2 q = abs(fract(vec2(hp.x / 1.6, hp.z / 1.7)) - 0.5); shopC = q.x < 0.36 && q.y < 0.06 ? vec3(1.9, 1.85, 1.7) : vec3(0.62, 0.61, 0.58); }   // techo con luminarias
      } else {
        bool back = t == tz;
        float u = back ? hp.x + off : ray.x > 0.0 ? 6.2 - hp.z : hp.z + 0.2;
        shopC = sheet(rc, u, clamp((2.8 - clamp(hp.y / ceilH, 0.0, 1.0) * 2.76) * 80.0, 2.0, 222.0), (back ? g1 : g1 * vec2(1.6, 1.0)) * k / SHEET, (back ? g2 : g2 * vec2(1.6, 1.0)) * k / SHEET).rgb * (back ? 0.92 : ray.x > 0.0 ? 0.55 : 0.66);
      }
      shopC *= mix(1.0, 0.72, hp.z / D);
      float tm = 2.3 / ray.z, tf = 0.5 / ray.z;
      if (tm < t) { vec2 p = vec2(x, h) + ray.xy * tm; if (p.y < 1.48) { vec4 m = sheet(rc, p.x + off, 225.0 + clamp(1.49 - p.y, 0.0, 1.475) * 80.0, g1 * lim * (1.0 + tm / dist) / SHEET, g2 * lim * (1.0 + tm / dist) / SHEET); shopC = mix(shopC, m.rgb * 0.92, m.a); } }
      if (tf < t && room < 17.5) { vec2 p = vec2(x, h) + ray.xy * tf; if (p.y < 1.48) { vec4 m = sheet(rc, p.x + off, 345.0 + clamp(1.49 - p.y, 0.0, 1.475) * 80.0, g1 * lim * (1.0 + tf / dist) / SHEET, g2 * lim * (1.0 + tf / dist) / SHEET); shopC = mix(shopC, m.rgb, m.a); } }
    }
  }
  vec3 nightW = win * lit * uNight * wcol * bright;
  totalEmissiveRadiance += mix(nightW, lit * uNight * wcol * bright * roomC * 2.4, gp) * (1.0 - step(0.003, gs));             // de noche solo se ve por dentro lo que tiene la luz encendida
  totalEmissiveRadiance += gp * roomC * vec3(0.92, 0.97, 0.98) * (1.0 - uNight) * 0.12;                                      // de día, la habitación iluminada por la luz que entra
  totalEmissiveRadiance += gs * shopC * mix(vec3(0.36 - 0.12 * open), vec3(1.3, 1.19, 1.0) * lights / (1.0 + 0.6 * max(shopC.r, max(shopC.g, shopC.b))), uNight);               // los locales tienen la luz encendida también de día
  totalEmissiveRadiance += bandA * bandC * uNight * (0.3 + 1.1 * bandT) * glow * (1.0 - step(${f1(SHUT)} - 0.5, kind));           // rótulos: encendidos también en muchos de los que han cerrado
  float lamp = clamp(mk.g - win, 0.0, 1.0) * step(9.5, kind + 0.6) * step(kind, 10.5);                                       // farol de pared
  totalEmissiveRadiance += lamp * uNight * vec3(1.0, 0.72, 0.38) * 2.0;
  gp = max(gp, gs);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.014, 0.016), gp);                                                  // el vidrio no tiene color propio: solo deja ver y refleja
`;

/** Material de las fachadas y todo lo que comparte entre teselas: atlas, fotos de pared, hoja de locales y hora. */
export class WallKit {
  readonly u = {
    uMask: { value: null as THREE.Texture | null }, uHeight: { value: null as THREE.Texture | null }, uNight: { value: 0 }, uTime: { value: 0 }, uRelief: { value: 2.2 },
    // pared con textura fotográfica (ambientCG, CC0): 4 capas apiladas en vertical en public/world/wall/ — 0 estuco pintado · 1 enlucido rugoso · 2 ladrillo caravista · 3 hormigón
    uWallA: { value: null as THREE.Texture | null }, uWallN: { value: null as THREE.Texture | null }, uWallOn: { value: 0 },
    uWallSize: { value: new THREE.Vector4(2.4, 2.0, 2.24, 2.4) },                // metros que abarca cada capa (el ladrillo, por sus hiladas de ~7 cm)
    uWallMean: { value: new THREE.Vector4(0.5249, 0.6647, 0.3343, 0.4901) },     // luminancia lineal media de cada capa: el estuco y el hormigón modulan el color del edificio alrededor de 1
    uShop: { value: null as THREE.Texture | null }, uShopOn: { value: 0 },
    uBal: { value: new THREE.Vector2() },                                       // hasta dónde hay balcones (WorldScene: según la calidad)
  };
  private map: THREE.Texture | null = null;
  constructor(private lowU: { value: number }) {}

  /** Carga las fotos de pared (?walls=0 las quita) y los interiores de los locales. Cada una se estrena al llegar. */
  load(base: string) {
    const tl = new THREE.TextureLoader(), v = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev', u = this.u;
    const prep = (t: THREE.Texture, srgb: boolean, wrap = true) => {
      t.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4; t.flipY = false;   // sin voltear: la primera fila de la imagen es v = 0
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t;
    };
    if (new URLSearchParams(window.location.search).get('walls') !== '0') Promise.all([tl.loadAsync(`${base}world/wall/albedo.webp?v=${v}`), tl.loadAsync(`${base}world/wall/normal.webp?v=${v}`)]).then(([a, n]) => {
      u.uWallA.value = prep(a, true); u.uWallN.value = prep(n, false); u.uWallOn.value = 1;
    }).catch((err) => console.warn('[Alicante GT] texturas de pared', err));
    tl.loadAsync(`${base}world/shops.webp?v=${v}`).then((t) => { u.uShop.value = prep(t, true, false); u.uShopOn.value = 1; }).catch((err) => console.warn('[Alicante GT] interiores de los locales', err));
  }

  /** Material de las paredes de una tesela, con sus fichas de planta baja (fronts.ts). Todas comparten programa. */
  material(bays: THREE.Texture): THREE.MeshStandardMaterial {
    const u = this.u;
    if (!this.map) { const a = createFacadeAtlas(); this.map = a.map; u.uMask.value = a.mask; u.uHeight.value = a.height; }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, map: this.map, roughness: 0.88, metalness: 0 });
    mat.customProgramCacheKey = () => 'paredes';
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u, { uBays: { value: bays }, uLow: this.lowU });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aBay;\nattribute vec2 aSink;\nvarying vec3 vBay;\nvarying float vWalk;')
        .replace('#include <project_vertex>', SINK_GLSL)
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvBay = vec3(aBay.xy, aBay.z * 0.001); vWalk = aBay.w * 0.01 - 2.0;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>${COMMON_GLSL}`)
        .replace('#include <map_fragment>', FACE_GLSL)
        .replace('#include <color_fragment>', '')                                                                      // el color del edificio ya va puesto, solo en lo que es pared
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, rS, faceA);
          roughnessFactor = mix(roughnessFactor, mix(0.55, 0.98, wa.a), wW);
          roughnessFactor = mix(roughnessFactor, 0.07 + 0.06 * hB, win * 0.92);
          roughnessFactor = mix(roughnessFactor, mix(0.035, 1.0, open), gp);                                    // cristal: pulido, refleja el cielo (entorno) y el brillo del sol`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = mix(mS * faceA, 0.62, win * 0.64);
          metalnessFactor = mix(metalnessFactor, 0.0, gp);                                                       // vidrio dieléctrico: casi transparente de frente, espejo de lado (Fresnel)`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          normal = reliefNormal(-vViewPosition, normal, dRelief, faceDirection);
          if (wW > 0.001) normal = wallNormal(-vViewPosition, normal, wuv, wtn);`)
        .replace('#include <lights_fragment_begin>', sunlit(THREE.ShaderChunk.lights_fragment_begin))
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          radiance *= (1.0 + gp * (up && (stl == 1.0 || stl == 6.0) ? 4.5 : 2.2)) * (1.0 - open * gp);            // doble acristalamiento y vidrio con capa: refleja más que un vidrio simple (más aún en los edificios modernos)`);
    };
    return mat;
  }
}

/** Lona de los toldos de los locales: lisa o a franjas, con algo de luz a través; de noche, la del local por debajo. */
export function makeAwningMaterial(uNight: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 });
  mat.customProgramCacheKey = () => 'toldos';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = uNight;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aTint;\nvarying vec3 vTint;\nvarying vec2 vCloth;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvTint = aTint; vCloth = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying vec3 vTint;\nvarying vec2 vCloth;')
      .replace('#include <color_fragment>', `float cs = vCloth.x / 0.36, cw = max(fwidth(cs), 0.001), ct = abs(fract(cs) - 0.5) - 0.25;
        diffuseColor.rgb *= mix(vColor.rgb, vTint, mix(clamp(ct / cw + 0.5, 0.0, 1.0), 0.5, smoothstep(0.4, 1.2, cw)));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * (gl_FrontFacing ? vec3(1.0, 0.8, 0.55) * 0.10 * vCloth.y * uNight : vec3(0.05) + vec3(1.0, 0.8, 0.55) * 0.55 * vCloth.y * uNight);`);
  };
  return mat;
}

/** Luz de los escaparates en la acera (glowGeometry): fuerte junto al cristal, se apaga hacia la calle y a los lados. Suma luz: de día no se dibuja. */
export function makeShopGlowMaterial(): THREE.MeshBasicMaterial {
  const N = 32, px = new Uint8Array(N * N * 4), soft = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const u = (i + 0.5) / N, v = (j + 0.5) / N; px.set([255, 255, 255, Math.round(255 * (1 - v) ** 1.7 * soft(u / 0.22) * soft((1 - u) / 0.22))], (j * N + i) * 4); }
  const map = new THREE.DataTexture(px, N, N);
  map.minFilter = map.magFilter = THREE.LinearFilter; map.needsUpdate = true;
  return new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, ...ADD, opacity: 0, visible: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
}
