import * as THREE from 'three';
import { TILE } from './geo';
import type { RoadRec } from './traffic';

/** Píxeles por lado del plano de calles de una tesela (casi 1 m por píxel: la distancia al eje se interpola, así que basta). */
export const ROAD_PX = 1024;
/** Metros por unidad en los canales de distancia (0..12,75 m). */
const DIST = 20;
/** Metros que se dibujan más allá del borde: evita que la interpolación mezcle calle con «nada» y permite apagar las rodadas al llegar a un cruce. */
const MARGIN = 4;

/**
 * Plano de calles de una tesela, RGBA de 8 bits por píxel:
 *  R = distancia al eje de la calle más cercana, G = medio ancho (ambos × 20), 0 = sin calle,
 *  B = fuerza de las rodadas (baja a 0 en los cruces), A = dirección de la calle [0, π).
 * Tarda unos 30 ms en el centro: `pause` se llama cada pocas calles para que la carga no dé tirones.
 */
export async function roadField(roads: RoadRec[], tx: number, tz: number, pause?: () => Promise<void>, px = ROAD_PX): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(new ArrayBuffer(px * px * 4)), S = px / TILE, x0 = tx * TILE, z0 = tz * TILE;
  const best = new Float32Array(px * px).fill(Infinity), owner = new Int32Array(px * px).fill(-1), clear = new Float32Array(px * px).fill(1);
  const q = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  /** 0 dentro de la otra calle, 1 a MARGIN metros de su borde */
  const free = (off: number, half: number) => Math.max(0, Math.min(1, (off - half) / MARGIN));
  for (let id = 0; id < roads.length; id++) {
    if (pause && id % 12 === 11) await pause();
    const [, , , w, pts] = roads[id];
    const half = w / 2, R = half + MARGIN;
    for (let i = 0; i + 1 < pts.length; i++) {
      const ax = pts[i][0] - x0, az = pts[i][1] - z0, dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], L2 = dx * dx + dz * dz;
      if (L2 < 0.01) continue;
      const ang = ((Math.atan2(dz, dx) % Math.PI) + Math.PI) % Math.PI, a = q((ang / Math.PI) * 256) & 255;
      const j0 = Math.max(0, Math.floor((Math.min(az, az + dz) - R) * S)), j1 = Math.min(px - 1, Math.ceil((Math.max(az, az + dz) + R) * S));
      for (let j = j0; j <= j1; j++) {
        const z = (j + 0.5) / S - az;
        // tramo de la fila que puede quedar a menos de R del segmento
        let lo = Math.min(0, dx) - R, hi = Math.max(0, dx) + R;
        if (Math.abs(dz) > 0.01) { const c = (z * dx) / dz, e = (R * Math.sqrt(L2)) / Math.abs(dz); lo = Math.max(lo, c - e); hi = Math.min(hi, c + e); }
        const i0 = Math.max(0, Math.floor((ax + lo) * S)), i1 = Math.min(px - 1, Math.ceil((ax + hi) * S));
        for (let k = i0; k <= i1; k++) {
          const x = (k + 0.5) / S - ax, t = Math.max(0, Math.min(1, (x * dx + z * dz) / L2)), off = Math.hypot(x - t * dx, z - t * dz);
          if (off > R) continue;
          const p = j * px + k, o = p * 4, prev = owner[p];
          if (prev >= 0 && prev !== id) {
            const d = Math.abs(Math.sin(((a - out[o + 3]) / 256) * Math.PI));
            if (d > 0.4) clear[p] = Math.min(clear[p], off < best[p] ? free(best[p], out[o + 1] / DIST) : free(off, half));     // calles que se cruzan: sin rodadas marcadas
          }
          if (off < best[p]) { best[p] = off; owner[p] = id; out[o] = q(off * DIST); out[o + 1] = q(half * DIST); out[o + 3] = a; }
        }
      }
    }
  }
  if (pause) await pause();
  for (let p = 0; p < clear.length; p++) if (owner[p] >= 0) out[p * 4 + 2] = q(clear[p] * 255);
  return out;
}

/**
 * Extiende la dirección de las calles (canal A del plano) a todo lo que no es calle, tomando la de la calle más cercana:
 * así las baldosas de aceras y plazas siguen a su calle. Los otros canales no cambian (R = G = 0 sigue siendo «sin calle»).
 */
export async function spreadAngles(f: Uint8Array, px: number, pause?: () => Promise<void>): Promise<void> {
  const D = new Uint16Array(px * px).fill(60000);
  for (let p = 0; p < D.length; p++) if (f[p * 4 + 1]) D[p] = 0;
  // transformada de distancia en dos pasadas (recto = 5, diagonal = 7)
  for (const s of [1, -1]) {
    for (let r = 0; r < px; r++) {
      if (pause && r % 64 === 63) await pause();
      const j = s > 0 ? r : px - 1 - r;
      for (let c = 0; c < px; c++) {
        const i = s > 0 ? c : px - 1 - c, p = j * px + i;
        let d = D[p], from = -1;
        if (d === 0) continue;
        const bx = s > 0 ? i > 0 : i < px - 1, fx = s > 0 ? i < px - 1 : i > 0, up = p - s * px;
        if (bx && D[p - s] + 5 < d) { d = D[p - s] + 5; from = p - s; }
        if (r > 0) {
          if (D[up] + 5 < d) { d = D[up] + 5; from = up; }
          if (bx && D[up - s] + 7 < d) { d = D[up - s] + 7; from = up - s; }
          if (fx && D[up + s] + 7 < d) { d = D[up + s] + 7; from = up + s; }
        }
        if (from >= 0) { D[p] = d; f[p * 4 + 3] = f[from * 4 + 3]; }
      }
    }
  }
}

export async function roadTexture(roads: RoadRec[], tx: number, tz: number, pause: () => Promise<void>): Promise<THREE.DataTexture> {
  const f = await roadField(roads, tx, tz, pause);
  await spreadAngles(f, ROAD_PX, pause);
  const t = new THREE.DataTexture(f, ROAD_PX, ROAD_PX);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

export const NOISE = /* glsl */`
  // azar sin senos: con coordenadas de kilómetros, el de senos pierde precisión y dibuja una trama
  float hR(vec2 p){ vec3 q = fract(vec3(mod(p, 1021.0).xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float nR(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hR(i), hR(i + vec2(1.0, 0.0)), f.x), mix(hR(i + vec2(0.0, 1.0)), hR(i + vec2(1.0, 1.0)), f.x), f.y); }
  // asfalto gris algo cálido, más claro o más oscuro según el tramo
  vec3 asphalt(vec2 p, float mid){ return vec3(0.166, 0.153, 0.134) * (0.80 + 0.40 * (nR(p / 41.0) * 0.6 + nR(p / 13.0) * 0.4)) * (0.93 + 0.14 * mid); }
  float asMid(vec2 p){ return nR(p / 2.3) * 0.6 + nR(p / 0.7) * 0.4; }
  float asGrain(vec2 p, float px){ return 1.0 + 0.34 * (nR(p * 38.0) - 0.5) * (1.0 - smoothstep(0.008, 0.03, px)) + 0.40 * (nR(p * 95.0) - 0.5) * (1.0 - smoothstep(0.003, 0.012, px)); }`;

/** Funciones del sombreador de la calzada (usa `uRoadF` y `uOB`). */
export const ROAD_PARS = /* glsl */`${NOISE}
  uniform sampler2D uRoadF;
  // calle en un punto fijo (sin interpolar): distancia al eje, medio ancho, fuerza y dirección
  vec4 roadAt(vec2 w){ vec2 u = (w - uOB.xy) / uOB.zw; if (u.x < 0.0 || u.y < 0.0 || u.x >= 1.0 || u.y >= 1.0) return vec4(0.0);
    return texelFetch(uRoadF, ivec2(u * float(${ROAD_PX})), 0) * vec4(${255 / DIST}, ${255 / DIST}, 1.0, ${(Math.PI * 255) / 256}); }`;

/** Color de la calzada; deja en `rdGloss` cuánto pule (rodadas, betún, tapas) y en `pud` los charcos. */
export const ROAD_COLOR = /* glsl */`
  float rdGloss = 0.0;
  float pn = vn(vOXZ / 9.0) * 0.65 + vn(vOXZ / 3.1) * 0.35;                         // con el ruido de siempre: los charcos no cambian de sitio
  float pud = smoothstep(0.50 - 0.07 * uMirror, 0.60 - 0.05 * uMirror, pn);          // charcos: manchas de unos metros repartidas por la calzada; lloviendo con reflejos, algo mayores (igual que puddleAt en wet.ts)
  {
    float px = max(length(dFdx(vOXZ)), length(dFdy(vOXZ)));                          // metros que ocupa un píxel: el detalle más fino que eso se funde (no parpadea)
    vec3 rf = texture2D(uRoadF, (vOXZ - uOB.xy) / uOB.zw).rgb;
    float off = rf.r * ${(255 / DIST).toFixed(3)}, halfW = rf.g * ${(255 / DIST).toFixed(3)}, str = rf.b * step(0.5, halfW);
    float mid = asMid(vOXZ);
    vec3 c = asphalt(vOXZ, mid);
    // rodadas donde circula el tráfico (mismo reparto que Traffic.laneFor) y goteo de aceite entre ellas
    float lane = halfW >= 4.0 ? halfW * 0.5 : 0.0, du = abs(off - lane);
    float dr = (du - 0.76) / 0.27, dl = du / 0.34, rut = exp(-dr * dr) * str, oil = exp(-dl * dl) * str * smoothstep(0.35, 0.75, nR(vOXZ / 5.0));
    c *= 1.0 - (0.24 + 0.10 * mid) * rut - 0.22 * oil;
    rdGloss = 0.45 * rut + 0.3 * oil;
    // polvo y tierra junto al bordillo
    float gut = (1.0 - smoothstep(0.05, 1.1, halfW - off)) * step(0.5, halfW) * smoothstep(0.12, 0.57, mid);
    c = mix(c, vec3(0.205, 0.180, 0.145), 0.35 * gut);
    if (uLow < 0.5) {
      // parches de reparación: rectángulos girados con la calle, más oscuros (nuevos) o más claros, con su cordón de betún
      vec2 pc = floor(vOXZ / 9.0), pp = (pc + 0.5) * 9.0 + (vec2(hR(pc + 5.0), hR(pc + 11.0)) - 0.5) * 3.0;
      float ph = hR(pc + 2.0);
      if (ph < 0.2) {
        vec4 ra = roadAt(pp);
        if (ra.z > 0.6 && ra.x < ra.y - 0.5) {
          vec2 e = vec2(cos(ra.w), sin(ra.w)), d = vOXZ - pp; vec2 l = abs(vec2(dot(d, e), dot(d, vec2(-e.y, e.x))));
          vec2 hs2 = vec2(0.6 + 2.0 * hR(pc + 3.0), 0.35 + 0.65 * hR(pc + 4.0));
          float sd = max(l.x - hs2.x, l.y - hs2.y), aa = max(px, 0.012);
          float inside = 1.0 - smoothstep(-aa, aa, sd), tar = 1.0 - smoothstep(0.022, 0.022 + aa, abs(sd));
          c *= mix(1.0, ph < 0.13 ? 0.70 : 1.16, inside * (0.85 + 0.15 * mid));
          c = mix(c, vec3(0.030, 0.030, 0.031), 0.75 * tar * min(1.0, 0.05 / px));
          rdGloss = max(rdGloss, 0.5 * tar);
        }
      }
      float nf = 1.0 - smoothstep(0.02, 0.10, px);
      if (nf > 0.0) {
        // grietas finas y sueltas, solo en las zonas gastadas: curvas de nivel de un ruido, con el grosor en metros
        float worn = smoothstep(0.60, 0.74, nR(vOXZ / 17.0 + 40.0));
        if (worn > 0.0) {
          float n = nR(vOXZ * 0.42) + 0.30 * nR(vOXZ * 1.9 + 13.0) + 0.09 * nR(vOXZ * 9.0);
          float cd = abs(n - 0.68) * px / max(max(abs(dFdx(n)), abs(dFdy(n))), px * 0.12);
          c *= 1.0 - 0.55 * worn * nf * (1.0 - smoothstep(0.004, 0.006 + px, cd)) * min(1.0, 0.016 / px) * smoothstep(0.40, 0.55, nR(vOXZ * 0.8 + 7.0));
        }
        // junta longitudinal del extendido, a trozos
        c *= 1.0 - 0.45 * nf * str * (1.0 - smoothstep(0.008, 0.016 + px, off)) * smoothstep(0.45, 0.6, nR(vOXZ / 6.0 + 90.0));
        // árido: piedrecitas claras y oscuras
        c *= asGrain(vOXZ, px);
      }
      // tapas de registro de fundición
      vec2 mc = floor(vOXZ / 19.0), mp = (mc + 0.5) * 19.0 + (vec2(hR(mc + 21.0), hR(mc + 27.0)) - 0.5) * 14.0;
      vec2 md = vOXZ - mp; float mr = length(md);
      if (mr < 0.6 && hR(mc + 23.0) < 0.6) {
        vec4 ra = roadAt(mp);
        if (ra.y > 0.5 && ra.x < ra.y - 0.7) {
          float aa = max(px, 0.006), k = 1.0 - smoothstep(0.33, 0.33 + aa, mr);
          vec2 t = vec2(cos(ra.w) * md.x + sin(ra.w) * md.y, -sin(ra.w) * md.x + cos(ra.w) * md.y) / 0.075;
          float stud = smoothstep(0.18, 0.30, abs(fract(t.x) - 0.5)) * smoothstep(0.18, 0.30, abs(fract(t.y) - 0.5)) * (1.0 - smoothstep(0.01, 0.04, px));
          vec3 iron = vec3(0.085, 0.080, 0.076) * (0.8 + 0.7 * stud) * (0.85 + 0.3 * mid);
          iron *= 1.0 - 0.7 * (1.0 - smoothstep(0.006, 0.006 + aa, abs(mr - 0.29)));
          c = mix(c * (1.0 - 0.3 * (1.0 - smoothstep(0.33, 0.50, mr))), iron, k);
          rdGloss = max(rdGloss, 0.9 * k);
        }
      }
    }
    if (max(vColor.r, max(vColor.g, vColor.b)) > 0.09) c = vColor.rgb;                 // hormigón claro de las pasarelas: conserva su color
    diffuseColor.rgb = c * mix(1.0, 0.5, uWet * mix(0.3 + 0.7 * pud, 0.8 + 0.2 * pud, uMirror));   // el asfalto mojado se oscurece
  }`;

/** Plano vacío para los tableros de puentes y rampas: usan el sombreador de la calzada (así no hay otro programa que compilar en marcha), sin rodadas ni parches. */
export function emptyRoadTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  t.needsUpdate = true;
  return t;
}
