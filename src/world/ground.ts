import * as THREE from 'three';
import { terrainAt, TILE } from './geo';

/**
 * Suelo fuera de la calzada (solares, parques, laderas) visto de cerca. La ortofoto solo tiene un punto cada medio metro y lleva pegados los coches
 * aparcados, las copas de los árboles y las sombras del día en que se hizo. Aquí se limpia al dibujar: el color de cada sitio es la mediana de lo que lo
 * rodea, lo que está en sombra se aclara, y según ese color se elige el material (césped, tierra, pavimento, grava, pinocha, roca) que pone el detalle.
 * A lo lejos vuelve la foto tal cual. Las texturas de detalle las hace tools/make_ground_textures.py.
 */

/** Ruido suave que se repite cada 64 celdas, con cuatro sorteos distintos (RGBA): leerlo cuesta mucho menos que calcularlo en cada punto, y a lo lejos se promedia solo. */
export function noiseTexture(cells = 64, per = 4): THREE.DataTexture {
  const S = cells * per, out = new Uint8Array(S * S * 4), v = new Float32Array(cells * cells * 4);
  let seed = 20261224;
  for (let i = 0; i < v.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; v[i] = seed / 4294967296; }
  const at = (i: number, j: number, c: number) => v[((j % cells) * cells + (i % cells)) * 4 + c], ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = Math.floor(x / per), j = Math.floor(y / per), fx = ease((x % per) / per), fy = ease((y % per) / per);
    for (let c = 0; c < 4; c++) out[(y * S + x) * 4 + c] = Math.round(255 * ((at(i, j, c) * (1 - fx) + at(i + 1, j, c) * fx) * (1 - fy) + (at(i, j + 1, c) * (1 - fx) + at(i + 1, j + 1, c) * fx) * fy));
  }
  const t = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

/** Texturas de detalle; `uGndOn` pasa a 1 cuando han llegado (en la calidad más baja se queda en 0: véase groundLevel). */
export const GROUND = { uGndA: { value: null as THREE.Texture | null }, uGndB: { value: null as THREE.Texture | null }, uGndN: { value: null as THREE.Texture | null }, uGndOn: { value: 0 } };

let loaded = false, level = 0, got: (img: CanvasImageSource | null) => void;
/** La hoja del césped, la tierra y el pavimento (R, G y B; 3 m por lado) cuando llega; null si no llega. Con ella se hacen las texturas de la plaza de los Luceros. */
export const groundSheet = new Promise<CanvasImageSource | null>((r) => { got = r; });
/** Calidad gráfica (0 máxima … 6): la última se queda sin texturas de detalle. */
export function groundLevel(q: number): void { level = q; GROUND.uGndOn.value = loaded && level < 6 ? 1 : 0; }

export function loadGroundTextures(base: string, version: string): void {
  GROUND.uGndN.value ??= noiseTexture();
  const tl = new THREE.TextureLoader();
  const prep = (t: THREE.Texture) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t; };
  Promise.all(['a', 'b'].map((k) => tl.loadAsync(`${base}world/ground/ground_${k}.jpg?v=${version}`))).then(([a, b]) => {
    GROUND.uGndA.value = prep(a); GROUND.uGndB.value = prep(b); loaded = true; groundLevel(level); got(a.image as CanvasImageSource);
  }).catch((err) => { console.warn('[Alicante GT] texturas de suelo', err); got(null); });
}

/** Pendiente del terreno (dy/dx, dy/dz) cada 10 m, para que la luz no dibuje los triángulos de la malla. Los nudos del borde caen justo en la unión con la tesela vecina. */
export const SLOPE_N = 101;
export function slopeTexture(tx: number, tz: number): THREE.DataTexture {
  const N = SLOPE_N, S = TILE / (N - 1), h = new Float32Array((N + 2) * (N + 2)), out = new Uint16Array(N * N * 2);
  for (let j = 0; j < N + 2; j++) for (let i = 0; i < N + 2; i++) h[j * (N + 2) + i] = terrainAt(tx * TILE + (i - 1) * S, tz * TILE + (j - 1) * S);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const c = (j + 1) * (N + 2) + i + 1, o = (j * N + i) * 2;
    out[o] = THREE.DataUtils.toHalfFloat((h[c + 1] - h[c - 1]) / (2 * S)); out[o + 1] = THREE.DataUtils.toHalfFloat((h[c + N + 2] - h[c - N - 2]) / (2 * S));
  }
  const t = new THREE.DataTexture(out, N, N, THREE.RGFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/** Declaraciones. Usa `vn` (ruido suave), `uOrtho`, `uOB`, `uLow`, `vOXZ` y `vWP` de makeOrthoMaterial. */
export const GROUND_PARS = /* glsl */`
  uniform sampler2D uGndA;                                                                      // R césped · G tierra · B pavimento
  uniform sampler2D uGndB;                                                                      // R roca · G grava · B pinocha
  uniform sampler2D uGndN;                                                                      // ruido suave: cuatro sorteos
  uniform sampler2D uSlope;
  uniform float uGndOn;
  uniform float uPark;                                                                          // 1 en las zonas verdes del plano, más propensas al césped
  vec2 gdN = vec2(0.0);                                                                         // relieve del detalle: inclinación hacia x y hacia z
  vec2 gdSlope(vec2 uv){ return texture2D(uSlope, (clamp(uv, 0.0, 1.0) * ${(SLOPE_N - 1).toFixed(1)} + 0.5) / ${SLOPE_N.toFixed(1)}).rg; }   // pendiente suave del terreno
  float gdL(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  // azul de pista deportiva o de piscina. Las sombras de la foto también tiran a azul: cuanto más oscuro es el punto, más azul tiene que ser (hasta 1.2, sombra; desde 1.4, una piscina a la sombra)
  float gdBlue(vec3 c){ float l = max(gdL(c), 0.004), k = 1.0 - smoothstep(0.05, 0.11, l); return smoothstep(0.30 + 0.80 * k, 0.65 + 1.05 * k, (c.b - c.r) / l); }
  // color medio de la foto en un cuadro de m metros
  vec3 gdPhoto(vec2 p, float m){ vec2 q = (p - uOB.xy) / uOB.zw; return textureLod(uOrtho, q, log2(m * float(textureSize(uOrtho, 0).x) / uOB.z)).rgb; }
  #define GD_NOISE(cell) textureLod(uGndN, P / ((cell) * 64.0), gl + log2(4.0 / (cell)))
  #define GD_SORT(a, b) if (a.w > b.w) { vec4 t = a; a = b; b = t; }
  // de cinco sitios, los tres del medio por luminosidad: quita lo que ocupa menos de la mitad (coches, farolas, una copa suelta) sin emborronar los bordes
  vec3 gdMedian(vec2 p){
    vec4 a = vec4(gdPhoto(p, 4.0), 0.0), b = vec4(gdPhoto(p + vec2(5.5, 1.6), 4.0), 0.0), c = vec4(gdPhoto(p - vec2(5.5, 1.6), 4.0), 0.0), d = vec4(gdPhoto(p + vec2(1.6, -5.5), 4.0), 0.0), e = vec4(gdPhoto(p - vec2(1.6, -5.5), 4.0), 0.0);
    a.w = gdL(a.rgb); b.w = gdL(b.rgb); c.w = gdL(c.rgb); d.w = gdL(d.rgb); e.w = gdL(e.rgb);
    GD_SORT(a, b) GD_SORT(d, e) GD_SORT(c, e) GD_SORT(c, d) GD_SORT(b, e) GD_SORT(a, d) GD_SORT(a, c) GD_SORT(b, d) GD_SORT(b, c)
    return (b.rgb + c.rgb * 2.0 + d.rgb) * 0.25;
  }`;

/** Color del suelo: sustituye a la mezcla de ortofoto y ruido. */
export const GROUND_COLOR = /* glsl */`{
    vec3 wp = vWP, wx = dFdx(wp), wy = dFdy(wp);
    vec2 P = vOXZ, gx = wx.xz, gy = wy.xz;
    float gl = 0.5 * log2(max(max(dot(gx, gx), dot(gy, gy)), 1e-9));                             // lo que ocupa en el suelo un punto de la pantalla (log2 de metros)
    float dd = length(vViewPosition), nearK = 1.0 - smoothstep(70.0, 260.0, dd);
    vec3 photo = texture2D(uOrtho, ouv).rgb;
    vec3 col = photo;
    vec3 gn = seam ? vec3(0.0, 1.0, 0.0) : normalize(cross(wx, wy));
    vec2 sl = gdSlope(ouv);
    bool low = uLow > 0.5;                                                                       // calidad baja: la misma idea con la mitad de lecturas
    vec4 n2m = GD_NOISE(2.1), n1m = n2m.gbar;                                                    // manchas de unos 2 m y de menos de 1 m
    if (!low) n1m = GD_NOISE(0.75);
    float ny = 1.0 / sqrt(1.0 + dot(sl, sl)) + (n2m.b * 0.7 + n1m.b * 0.3 - 0.5) * 0.16;
    float steep = max(smoothstep(0.91 - 0.05 * uPark, 0.79 - 0.05 * uPark, ny), smoothstep(0.78, 0.62, abs(gn.y)));   // la ladera, a corros; los taludes y muros, enteros
    vec3 A = vec3(0.5), B = vec3(0.5);
    vec4 w = vec4(0.0);                                                                          // césped, tierra, pavimento, grava
    float needles = 0.0, tone = 1.0;
    if (nearK > 0.0) {
      vec2 wob = (n2m.rg - 0.5) * mix(1.5, 0.3, smoothstep(25.0, 90.0, dd));                   // los bordes de la foto, irregulares y no en dientes de sierra
      vec3 around = gdPhoto(P, 45.0), base, clear = photo;
      float R = max(gdL(around), 0.02), L, vivid, wide;                                            // wide: luz media de unos 9 m
      if (low) { base = gdPhoto(P + wob, 5.0); L = wide = max(gdL(base), 0.004); vivid = gdBlue(base); }
      else {
        base = gdMedian(P + wob); L = max(gdL(base), 0.004); wide = gdL(gdPhoto(P, 9.0));
        vivid = gdBlue(gdPhoto(P, 1.5));                                                            // pistas azules: aquí (vivid) y en lo que las rodea (dye)
        float dye = gdBlue(base);
        clear *= clamp(0.62 * L / max(gdL(photo), 0.004), 1.0, 4.0);                                // la foto sin sus sombras
        base = mix(base, clear, max(dye - vivid, 0.0));
      }
      vec3 hue = base / max(gdL(base), 0.004); hue.b = mix(min(hue.b, hue.r * 1.03), hue.b, vivid);   // sin el azul del cielo en las sombras ni el que dejan las pistas alrededor
      hue /= max(gdL(hue), 0.004);
      // el césped regado es muy verde; la copa de un pino, casi gris y muy oscura
      float g = smoothstep(0.06, 0.26, hue.g - hue.r + clamp((L - 0.045) * 3.0, -0.08, 0.10) + 0.10 * uPark) * (1.0 - vivid);
      float shade = smoothstep(0.10, 0.04, L) * (1.0 - g) * (1.0 - vivid), dark = clamp((0.75 - L / R) / 0.5, 0.0, 1.0);
      const vec3 SOIL = vec3(1.140, 0.982, 0.764);                                                 // tono de la tierra de aquí
      needles = (1.0 - g) * smoothstep(0.075, 0.03, wide) * (1.0 - 0.5 * uPark);              // pinar: bajo las copas, pinocha
      hue = mix(hue, mix(around / R, SOIL, 0.5), dark * (0.85 - 0.45 * g));                         // sombra de un edificio o copa de un árbol: lo que habrá debajo, con la luz de alrededor
      hue = mix(hue, SOIL, shade * 0.7);
      hue = mix(hue, SOIL, smoothstep(0.55, 1.10, hue.r - hue.b) * 0.8);                       // tejado que la foto, inclinada, echa sobre el suelo: tierra
      L = mix(L, R * 0.85, dark); L = sqrt(L * L + 0.0121);                                        // ningún suelo es tan negro como en la foto…
      float seen = L;
      hue = mix(hue, vec3(1.085, 0.990, 0.830), smoothstep(0.28, 0.60, L) * 0.6); L -= max(L - 0.30, 0.0) * 0.5;      // …ni tan blanco: hormigón y caliza al sol son claros y cálidos, no nieve
      base = hue / max(gdL(hue), 0.004) * L;
      base = mix(base, vec3(0.200, 0.137, 0.082) * (0.8 + 2.0 * L), needles * 0.75);
      hue = base / max(gdL(base), 0.004);
      // qué material es, por su color
      float e = smoothstep(0.10, 0.42, hue.r - hue.b) * (1.0 - g) * (1.0 - vivid);
      float pale = smoothstep(0.26, 0.42, seen) * (1.0 - vivid);
      float patchy = n2m.a * 0.65 + n1m.r * 0.35;
      float weeds = smoothstep(0.60, 0.76, patchy) * (e + 0.35 * (1.0 - g - e) * (1.0 - vivid)) * 0.75 * (1.0 - needles);       // malas hierbas secas a corros
      w = vec4(g + weeds, e * (1.0 - weeds), (1.0 - g - e) * (1.0 - weeds), 0.0);
      w.w = w.z * pale * 0.8; w.z -= w.w;
      base = mix(base, base * vec3(0.95, 0.98, 0.70), weeds);
      // la foto, encima: rayas, roderas y manchas, pero no los coches ni las sombras
      float ratio = gdL(photo) / seen, open = smoothstep(25.0, 200.0, dd);
      float det = clamp(ratio, mix(0.82, 0.45, open), mix(1.22, 2.2, open));
      col = mix(mix(base * mix(1.0, det, 0.75), clear, vivid), photo, 1.0 - nearK);
      if (uGndOn > 0.5) {                                                                         // detalle de cerca: dos escalas, para que no se vea que se repite
        const mat2 T2 = mat2(0.77, 0.64, -0.64, 0.77);
        vec2 q = P / 3.0, qx = gx / 3.0, qy = gy / 3.0;
        if (low) { A = textureLod(uGndA, q, gl + 7.4).rgb; if (w.w + needles > 0.03) B = textureLod(uGndB, q, gl + 7.4).rgb; }   // log2(1024 / 3), un punto más nítido
        else { A = textureGrad(uGndA, q, qx, qy).rgb; B = textureGrad(uGndB, q, qx, qy).rgb; }
        vec3 A2 = low ? A : textureGrad(uGndA, T2 * P / 7.7, T2 * gx / 7.7, T2 * gy / 7.7).rgb;
        float kn = needles * (1.0 - w.x);
        vec4 wd = w * (1.0 - kn);
        #define GD_TONE(ta, tb) (dot(wd, vec4(ta, tb.g)) + kn * tb.b)
        float t0 = GD_TONE(A, B), t2 = dot(w.xyz + vec3(0.0, w.w, 0.0), A2);
        tone = 2.0 * mix(t0, t2, 0.30);
        if (!low && dd < 45.0) {
          const float E = 0.0022;
          float tx = GD_TONE(textureGrad(uGndA, q + vec2(E, 0.0), qx, qy).rgb, textureGrad(uGndB, q + vec2(E, 0.0), qx, qy).rgb), ty = GD_TONE(textureGrad(uGndA, q + vec2(0.0, E), qx, qy).rgb, textureGrad(uGndB, q + vec2(0.0, E), qx, qy).rgb);
          gdN = (t0 - vec2(tx, ty)) * (dot(wd, vec4(2.2, 2.0, 0.7, 2.4)) + kn * 1.8);
        }
        vec3 tint = mix(vec3(1.0), tone < 1.0 ? mix(vec3(0.80, 0.98, 0.86), vec3(1.0), tone) : mix(vec3(1.0), vec3(1.16, 1.04, 0.78), min(tone - 1.0, 1.0)), wd.x);   // briznas: la punta amarillea
        tint *= mix(vec3(1.0), vec3(0.90, 0.99, 1.14), wd.y * smoothstep(1.25, 1.6, tone));          // las piedras, más grises que la tierra
        float s = mix(1.0, tone, clamp(1.0 - vivid * 0.75, 0.0, 1.0));
        col *= mix(vec3(1.0), s * s * 0.96 * tint, nearK);
      }
      col *= 1.0 + ((n2m.a - 0.5) * 0.10 + (low ? 0.0 : (GD_NOISE(6.0).r - 0.5) * 0.16)) * nearK;
    }
    if (steep > 0.0) {                                                                           // laderas y acantilados: caliza ocre agrietada, con las matas y las sendas de la foto
      float n2 = vn(P * 0.23 + wp.y * 0.12), strat = vn(vec2(wp.y * 1.3 + vn(P * 0.2) * 1.5, 7.0)), wall = smoothstep(0.72, 0.52, abs(gn.y));
      vec3 rock = mix(vec3(0.74, 0.54, 0.35), vec3(0.55, 0.39, 0.26), n2 * mix(1.0, 0.6, wall) + strat * 0.4 * wall);
      if (uGndOn > 0.5) {
        float r = 2.0 * mix(A.g, B.g, 0.45);                                                       // en la ladera, tierra pedregosa; en las paredes, las vetas de la roca
        if (wall > 0.0) {
          vec2 a = vec2(wp.z, wp.y) / 3.6, b = vec2(wp.x, wp.y) / 3.6; float k = smoothstep(0.35, 0.65, abs(gn.z) / max(abs(gn.x) + abs(gn.z), 1e-3));
          r = mix(r, 2.0 * mix(textureGrad(uGndB, a, wx.zy / 3.6, wy.zy / 3.6).r, textureGrad(uGndB, b, wx.xy / 3.6, wy.xy / 3.6).r, k), wall);
        }
        rock *= mix(1.0, r * r, 0.85) * 0.98;
      }
      float lum = gdL(photo) / max(gdL(gdPhoto(P, 30.0)), 0.02);
      rock *= mix(clamp(0.35 + 0.65 * lum, 0.62, 1.35), 1.0, wall);
      rock = mix(rock, vec3(0.150, 0.142, 0.070) * (0.6 + 0.8 * vn(P * 2.3)), smoothstep(0.75, 0.35, lum + (vn(P * 1.6) - 0.5) * 0.5) * 0.65 * (1.0 - wall));
      rock *= 0.92 + 0.16 * vn(P * 0.9 + wp.y * 0.8);
      col = mix(col, rock, steep * 0.92);
      gdN *= 1.0 - steep * wall;
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, col, max(uOMix, steep * 0.92));
  }`;

/** Luz sin facetas: la pendiente suave del terreno en lugar de la de cada triángulo (menos en muros y cortados), y el relieve del detalle. */
export const GROUND_NORMAL = /* glsl */`
  {
    vec2 sl = gdSlope(ouv);
    vec3 fw = normalize(cross(dFdx(vWP), dFdy(vWP)));
    float flatK = seam ? 1.0 : smoothstep(0.50, 0.66, abs(fw.y)) * (1.0 - smoothstep(0.25, 0.45, abs(fw.x + sl.x * fw.y) + abs(fw.z + sl.y * fw.y)));   // solo donde la malla sigue al terreno
    vec3 smoothN = normalize((viewMatrix * vec4(-sl.x, 1.0, -sl.y, 0.0)).xyz);
    normal = normalize(mix(normal, smoothN, flatK) + (viewMatrix * vec4(gdN.x, 0.0, gdN.y, 0.0)).xyz);
  }`;
