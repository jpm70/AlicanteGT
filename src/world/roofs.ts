import * as THREE from 'three';
import { TILE } from './geo';

/** Desplazamiento de los tejados en la ortofoto, en metros por metro de altura, por celdas (tools/roof_lean.py). */
export interface RoofLean { cell: number; k: Record<string, [number, number]> }

/**
 * Atributo `aRoof` (vec4) de la malla de tejados, constante en cada tejado:
 *  xy = desplazamiento (m) con el que hay que leer la ortofoto (los edificios altos salen inclinados en ella),
 *  z = orientación (rad) de sus lados, para que las baldosas sigan al edificio y no al mapa,
 *  w = semilla [0..1).
 * Las posiciones están cuantizadas: mundo = valor × `scale` + `offset`.
 */
export function roofAttribute(
  geo: THREE.BufferGeometry, scale: THREE.Vector3, offset: THREE.Vector3, lean: RoofLean | null, groundAt: (x: number, z: number) => number,
): THREE.BufferAttribute {
  const pos = geo.attributes.position, n = pos.count, idx = geo.index!, nI = idx.count, ia = idx.array;
  const X = new Float32Array(n), Z = new Float32Array(n);
  for (let i = 0; i < n; i++) { X[i] = pos.getX(i) * scale.x + offset.x; Z[i] = pos.getZ(i) * scale.z + offset.z; }
  // cada tejado es un grupo de triángulos conectados
  const par = new Int32Array(n);
  for (let i = 0; i < n; i++) par[i] = i;
  const find = (a: number) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let t = 0; t < nI; t += 3) { const a = find(ia[t]); par[find(ia[t + 1])] = a; par[find(ia[t + 2])] = a; }
  // las aristas que solo tiene un triángulo son el contorno (tabla de dispersión abierta: 100 000 aristas en unos ms)
  let size = 1024; while (size < nI * 2) size *= 2;
  const lo = new Int32Array(size).fill(-1), hi = new Int32Array(size), cnt = new Uint8Array(size);
  for (let t = 0; t < nI; t += 3) for (let e = 0; e < 3; e++) {
    const a = ia[t + e], b = ia[t + (e + 1) % 3], p = Math.min(a, b), q = Math.max(a, b);
    let h = (Math.imul(p, 73856093) ^ Math.imul(q, 19349663)) & (size - 1);
    while (lo[h] !== -1 && (lo[h] !== p || hi[h] !== q)) h = (h + 1) & (size - 1);
    lo[h] = p; hi[h] = q; if (cnt[h] < 2) cnt[h]++;
  }
  // orientación dominante: media de los ángulos del contorno módulo 90°, ponderada por la longitud
  const c4 = new Float32Array(n), s4 = new Float32Array(n);
  for (let h = 0; h < size; h++) {
    if (cnt[h] !== 1) continue;
    const dx = X[hi[h]] - X[lo[h]], dz = Z[hi[h]] - Z[lo[h]], L = Math.hypot(dx, dz), a = 4 * Math.atan2(dz, dx), r = find(lo[h]);
    c4[r] += L * Math.cos(a); s4[r] += L * Math.sin(a);
  }
  const x0 = new Float32Array(n).fill(Infinity), x1 = new Float32Array(n).fill(-Infinity), z0 = x0.slice(), z1 = x1.slice();
  for (let i = 0; i < n; i++) { const r = find(i); x0[r] = Math.min(x0[r], X[i]); x1[r] = Math.max(x1[r], X[i]); z0[r] = Math.min(z0[r], Z[i]); z1[r] = Math.max(z1[r], Z[i]); }
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const r = find(i), cx = (x0[r] + x1[r]) / 2, cz = (z0[r] + z1[r]) / 2;
    const k = lean?.k[`${Math.floor(cx / lean.cell)}_${Math.floor(cz / lean.cell)}`];
    if (k) {
      const h = Math.max(0, Math.min(130, pos.getY(i) * scale.y + offset.y - groundAt(cx, cz)));
      out[i * 4] = k[0] * h; out[i * 4 + 1] = k[1] * h;
    }
    out[i * 4 + 2] = Math.atan2(s4[r], c4[r]) / 4;
    const s = Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453; out[i * 4 + 3] = s - Math.floor(s);
  }
  return new THREE.BufferAttribute(out, 4);
}

/** Tejados: color real de la ortofoto del PNOA (corregido de la inclinación) y, de cerca, el detalle que la foto no tiene: baldosín rojo, grava, tela asfáltica y juntas. */
export function makeRoofMaterial(ortho: THREE.Texture | null, dummy: THREE.Texture, tx: number, tz: number, low: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 });
  mat.customProgramCacheKey = () => 'roofs';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uOrtho = { value: ortho ?? dummy };
    sh.uniforms.uHasO = { value: ortho ? 1 : 0 };
    sh.uniforms.uOB = { value: new THREE.Vector4(tx * TILE, tz * TILE, TILE, TILE) };
    sh.uniforms.uLow = low;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRoof;\nvarying vec4 vRoof;\nvarying vec2 vRXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoof = aRoof;\nvRXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vRoof;
        varying vec2 vRXZ;
        uniform sampler2D uOrtho;
        uniform float uHasO;
        uniform vec4 uOB;
        uniform float uLow;
        float hsR(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnR(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hsR(i), hsR(i + vec2(1.0, 0.0)), f.x), mix(hsR(i + vec2(0.0, 1.0)), hsR(i + vec2(1.0, 1.0)), f.x), f.y); }
        // junta de ancho w cada unidad de x, suavizada según el tamaño del píxel (sin parpadeo a lo lejos)
        float jointR(float x, float w){ float a = fwidth(x) + 1e-4, d = abs(fract(x - 0.5) - 0.5); return (1.0 - smoothstep(w, w + a, d)) * min(1.0, w * 3.0 / a); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 ouv = (vRXZ + vRoof.xy - uOB.xy) / uOB.zw;
          vec2 e2 = smoothstep(vec2(0.0), vec2(0.004), ouv) * smoothstep(vec2(0.0), vec2(0.004), 1.0 - ouv);
          float dd = length(vViewPosition), close = (1.0 - smoothstep(18.0, 75.0, dd)) * (1.0 - uLow);
          vec3 oc = texture2D(uOrtho, vec2(ouv.x, 1.0 - ouv.y)).rgb;
          if (close > 0.0) oc = mix(oc, textureLod(uOrtho, vec2(ouv.x, 1.0 - ouv.y), 3.2).rgb, 0.72 * close);   // de cerca la foto (0,5 m por píxel) es un borrón: queda su color medio y manda el detalle
          float ol = dot(oc, vec3(0.299, 0.587, 0.114));
          oc *= mix(2.2, 1.0, smoothstep(0.01, 0.12, ol));                                   // las sombras de la foto son de otra hora: se aclaran para que no manden sobre las del juego
          vec3 base = mix(diffuseColor.rgb * (0.88 + 0.24 * vnR(vRXZ / 5.0)), oc, 0.92 * uHasO * e2.x * e2.y);
          float nf = (1.0 - smoothstep(45.0, 160.0, dd)) * (1.0 - uLow);
          if (nf > 0.0) {
            float ca = cos(vRoof.z), sa = sin(vRoof.z);
            vec2 p = vec2(ca * vRXZ.x + sa * vRXZ.y, -sa * vRXZ.x + ca * vRXZ.y);              // ejes del edificio
            float red = smoothstep(0.35, 0.6, (base.r - base.b) / max(base.r, 0.01));
            vec2 q = p / vec2(0.28, 0.14); q.x += floor(q.y) * 0.5;                          // baldosín catalán a rompejuntas
            float tone = mix(1.0, 0.78 + 0.44 * hsR(floor(q)), 1.0 - smoothstep(0.25, 0.9, fwidth(q.y)));
            float brick = tone * (1.0 - 0.42 * max(jointR(q.x, 0.03), jointR(q.y, 0.06)));
            float gravel = 1.0 + (hsR(floor(p * 22.0)) - 0.5) * 0.6 * (1.0 - smoothstep(0.3, 1.0, fwidth(p.x) * 22.0));
            float felt = (1.0 - 0.18 * jointR(p.y, 0.025)) * (0.96 + 0.08 * hsR(vec2(floor(p.y), 3.0)));   // tela asfáltica en rollos de 1 m
            float fine = mix(vRoof.w < 0.5 ? gravel : felt, brick, red);
            fine *= 1.0 - 0.3 * max(jointR(p.x / 4.5, 0.006), jointR(p.y / 4.5, 0.006));     // juntas de dilatación
            fine *= 0.84 + 0.32 * (vnR(p * 0.8) * 0.6 + vnR(p * 2.7) * 0.4);                     // manchas de agua y polvo
            base *= mix(1.0, fine, nf);
          }
          diffuseColor.rgb = base;
        }`);
  };
  return mat;
}
