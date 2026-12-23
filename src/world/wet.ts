import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { dayGlsl } from './lamps';

/**
 * Suelo mojado que refleja de verdad, con lluvia y en calidad máxima: coches, farolas, fachadas y cielo.
 * 1) Cada suelo escribe en el alfa de la imagen cuánto refleja: 1 = nada (lo normal) … 0 = charco. Con `uMirror` a 0 el alfa se queda en 1 y todo sigue como siempre.
 * 2) ReflectPass sigue el rayo reflejado por la profundidad de lo que ya se ha dibujado y lo funde encima, más nítido en los charcos y estirado en el asfalto húmedo.
 * `uMirror`: cuánto está lloviendo (0–1) si hay reflejos; si no, 0. `uWet`: humedad del asfalto (véase daytime.ts).
 */
export const WET = { uMirror: { value: 0 }, uWet: { value: 0 } };

type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };

/** Charcos: manchas de unos metros que no cambian de sitio; al llover crecen. `vn` es el ruido de la calzada. */
export const PUDDLE = /* glsl */`
  float puddleAt(vec2 p, float rain){ float n = vn(p / 9.0) * 0.65 + vn(p / 3.1) * 0.35; return smoothstep(0.50 - 0.07 * rain, 0.60 - 0.05 * rain, n); }`;
export const PUDDLE_NOISE = /* glsl */`
  float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hs(i), hs(i + vec2(1.0, 0.0)), f.x), mix(hs(i + vec2(0.0, 1.0)), hs(i + vec2(1.0, 1.0)), f.x), f.y); }`;

/** Hace que un material de suelo escriba cuánto refleja al llover (`expr`, de 0 a 1: hasta 0,45 asfalto o piedra húmedos; más, charco). Las caras verticales, nada. */
export function mirrorAlpha(sh: Shader, expr: string): void {
  sh.uniforms.uMirror = WET.uMirror;
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uMirror;')
    .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n  gl_FragColor.a = 1.0 - uMirror * ${dayGlsl()} * clamp(${expr}, 0.0, 1.0) * smoothstep(0.6, 0.9, (vec4(normal, 0.0) * viewMatrix).y);`);
}

/** Lo mismo para los suelos que no tienen sombreador propio (líneas pintadas, mosaico de la Explanada). `film`: cuánto reflejan fuera de los charcos; `pools`: si los charcos de la calzada los cubren. */
export function mirrorMaterial(mat: THREE.MeshStandardMaterial, film: number, pools: number): THREE.MeshStandardMaterial {
  mat.customProgramCacheKey = () => 'mojado';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFilm = { value: new THREE.Vector2(film, pools) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    mirrorAlpha(sh, 'max(mPud, uFilm.x)');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vMXZ; uniform vec2 uFilm;${PUDDLE_NOISE}${PUDDLE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float mPud = uFilm.y > 0.0 && uMirror > 0.0 ? uFilm.y * puddleAt(vMXZ, uMirror) : 0.0;
        diffuseColor.rgb *= mix(1.0, 0.70, uMirror);`);
  };
  return mat;
}

/** Suma luz sin tocar el alfa (que lleva los reflejos): se ve igual que AdditiveBlending. */
export const ADD = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
/** Cuánto se estira el reflejo en el asfalto húmedo, en alturas de imagen: así la foto en grande sale igual que en pantalla. */
const STRETCH = 0.075, SPREAD = 0.012;

export class ReflectPass extends Pass {
  private readonly u = {
    tDiffuse: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null }, uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() }, uNear: { value: 0.3 }, uFar: { value: 4000 }, uTime: { value: 0 }, uRain: WET.uMirror, uPix: { value: new THREE.Vector2(1, 1) }, uSky: { value: new THREE.Color(0.5, 0.5, 0.5) },
  };
  private readonly uB = { tIn: { value: null as THREE.Texture | null }, tMask: { value: null as THREE.Texture | null }, uStep: { value: new THREE.Vector2() }, uR: { value: 1 }, uZig: { value: new THREE.Vector2() } };
  private readonly uC = { tRefl: { value: null as THREE.Texture | null }, tMask: { value: null as THREE.Texture | null }, uProjInv: this.u.uProjInv, uCamWorld: this.u.uCamWorld };
  private readonly trace: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;
  private readonly blend: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private a: THREE.WebGLRenderTarget | null = null;
  private b: THREE.WebGLRenderTarget | null = null;
  private w = 2;
  private h = 2;

  /** Va justo detrás de la bruma: así lo reflejado lleva la bruma de todo su recorrido. */
  constructor(private readonly cam: THREE.PerspectiveCamera) {
    super();
    this.enabled = false;
    this.needsSwap = false;                                                                          // se funde sobre la imagen: la profundidad queda intacta para el modo foto
    this.trace = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform mat4 uProj; uniform mat4 uProjInv; uniform mat4 uCamWorld; uniform float uNear; uniform float uFar; uniform float uTime; uniform float uRain; uniform vec2 uPix; varying vec2 vUv;
        uniform vec3 uSky;
        #define STEPS 36
        vec2 uv0;
        float viewZ(float d) { float n = d * 2.0 - 1.0; return -2.0 * uNear * uFar / (uFar + uNear - n * (uFar - uNear)); }
        vec3 viewAt(vec2 uv) { uv = (floor(uv / uPix) + 0.5) * uPix; float d = textureLod(tDepth, uv, 0.0).x; vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
        float hR(vec2 p) { vec3 q = fract(vec3(mod(p, 1021.0).xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float nR(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hR(i), hR(i + vec2(1.0, 0.0)), f.x), mix(hR(i + vec2(0.0, 1.0)), hR(i + vec2(1.0, 1.0)), f.x), f.y); }
        // ondas de las gotas: un anillo que crece y se apaga en cada celda, y vuelve a caer en otro punto
        vec2 rings(vec2 p, float t) {
          vec2 s = vec2(0.0);
          for (int l = 0; l < 3; l++) {
            float fl = float(l); vec2 q = p * (1.2 + 0.6 * fl) + fl * 17.3, c = floor(q); float h = hR(c + fl * 31.0), ph = t * (1.2 + 0.7 * h) + h * 7.0, n = floor(ph), k = ph - n;
            vec2 d = fract(q) - 0.5 - (vec2(hR(c + n * 3.0 + 5.0), hR(c + n * 5.0 + 9.0)) - 0.5) * 0.4; float r = length(d), w = r - k * 0.30;
            s += d / max(r, 0.02) * sin(w * 44.0) * exp(-w * w * 260.0) * (1.0 - k) * smoothstep(0.30, 0.24, r);
          }
          return s;
        }
        float wetAt(vec2 uv) { return 1.0 - textureLod(tDiffuse, uv, 0.0).a; }
        // hacia dónde sigue el suelo (en el mundo) en esa dirección de la pantalla. De cuatro puntos, los dos que más se parecen: así no cuentan los que caen en un coche, al otro lado de un bordillo o en una línea pintada
        vec3 along(vec3 P, vec2 d) {
          vec4 k = vec4(10.0, 20.0, 30.0, 40.0); vec2 h = vec2(0.0);
          for (int i = 0; i < 4; i++) {
            float s = i == 0 ? 1.0 : i == 1 ? -1.0 : i == 2 ? 2.0 : -2.0; vec2 q = uv0 + d * s;
            if (q != clamp(q, 0.0, 1.0) || wetAt(q) < 0.01) continue;
            vec3 v = mat3(uCamWorld) * (viewAt(q) - P) * s; float l = max(length(v.xz), 1e-4); k[i] = v.y / l; h += v.xz / l;
          }
          float best = 0.035, y = 0.0;
          for (int i = 0; i < 3; i++) for (int j = i + 1; j < 4; j++) { float e = abs(k[i] - k[j]); if (e < best) { best = e; y = 0.5 * (k[i] + k[j]); } }
          return vec3(h.x, y * length(h), h.y);
        }
        void main() {
          uv0 = vUv + uPix * 0.25; float m = wetAt(uv0);
          if (m < 0.01) { gl_FragColor = vec4(0.0); return; }                                         // no es suelo mojado
          vec3 P = viewAt(uv0); float dist = length(P);
          // pendiente del suelo: del relieve cercano (medio metro a cada lado), para que las facetas no partan el reflejo
          vec2 o = clamp(vec2(0.5, 0.25) * uProj[1][1] * 0.5 / dist * vec2(uPix.x / uPix.y, 1.0), uPix * 2.0, uPix * 60.0);
          vec3 N = cross(along(P, vec2(o.x, 0.0)), along(P, vec2(0.0, o.y))), W = dot(N, N) > 0.0 ? normalize(N) : vec3(0.0, 1.0, 0.0);
          W = normalize(mix(W.y < 0.0 ? -W : W, vec3(0.0, 1.0, 0.0), smoothstep(40.0, 110.0, dist)));                       // de lejos, llano
          vec3 G = (uCamWorld * vec4(P, 1.0)).xyz; float pool = smoothstep(0.45, 0.9, m), up = abs(dot(P / dist, W * mat3(uCamWorld))), foot = 2.0 * dist * uPix.y / max(up, 0.02);        // foot: metros de suelo que ocupa un píxel; lo más fino que eso se funde
          W.xz += (vec2(nR(G.xz * 7.0), nR(G.xz * 7.0 + 40.0)) - 0.5) * 0.035 * (1.0 - 0.85 * pool) * (1.0 - smoothstep(0.03, 0.09, foot));      // árido
          W.xz += (vec2(nR(G.xz * 0.9 + uTime * 0.3), nR(G.xz * 0.9 + 60.0 - uTime * 0.3)) - 0.5) * 0.010 * pool * (1.0 - smoothstep(0.3, 0.8, foot));      // el agua se mece
          float ring = uRain * (1.0 - smoothstep(0.03, 0.10, foot)); if (ring > 0.0) W.xz += rings(G.xz, uTime) * 0.06 * ring * pool;
          vec3 R = reflect(P / dist, normalize(W * mat3(uCamWorld)));                                 // (vector · matriz = traspuesta: de mundo a cámara)
          float len = R.z > 0.0 ? min(220.0, (-uNear * 2.0 - P.z) / R.z) : 220.0;
          vec3 Q = P + R * max(len, 0.01);
          vec4 h0 = uProj * vec4(P, 1.0), h1 = uProj * vec4(Q, 1.0); float k0 = 1.0 / h0.w, k1 = 1.0 / h1.w, z0 = P.z * k0, z1 = Q.z * k1;
          vec2 s0 = h0.xy * k0 * 0.5 + 0.5, ds = h1.xy * k1 * 0.5 + 0.5 - s0;
          vec2 lim = (mix(vec2(0.004), vec2(0.996), step(0.0, ds)) - s0) / (sign(ds) * max(abs(ds), vec2(1e-5)) + vec2(1e-9));                // dónde sale de la pantalla
          float tm = clamp(min(lim.x, lim.y), 0.0, 1.0), jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), t = 0.0, tp = 0.0, zp = P.z, sp = P.z; bool hit = false, hid = false;
          for (int i = 0; i < STEPS; i++) {
            float s = (float(i) + 0.25 + 0.75 * jit) / float(STEPS); t = tm * s * (0.35 + 0.65 * s);                                         // más pasos cerca del suelo
            float k = mix(k0, k1, t), rz = mix(z0, z1, t) / k, sz = viewZ(textureLod(tDepth, s0 + ds * t, 0.0).x), d = sz - rz;               // d > 0: el rayo pasa por detrás de lo que se ve
            bool in_ = d > 0.02 + 0.0015 * dist && wetAt(s0 + ds * t) < 0.01;                                                                 // el suelo no se refleja en el suelo
            if (in_ && d < 0.9 + 1.4 * abs(rz - zp)) { hit = true; break; }
            if (in_ && hid && sz < sp - 3.0) { hit = true; tp = t; break; }                                                                   // sale de detrás de un coche y ya está dentro de la fachada de más allá: chocó donde no se ve
            hid = in_; sp = sz; tp = t; zp = rz;
          }
          float len1 = 220.0;
          if (hit) {
            for (int i = 0; i < 5 && tp < t; i++) { float c = (tp + t) * 0.5, k = mix(k0, k1, c), rz = mix(z0, z1, c) / k; if (viewZ(textureLod(tDepth, s0 + ds * c, 0.0).x) - rz > 0.0) t = c; else tp = c; }
            float k = mix(k0, k1, t); len1 = abs(mix(z0, z1, t) / k - P.z) / max(abs(R.z), 0.05);
          } else t = tm;                                                                              // sin choque: lo que hay donde acaba el rayo (cielo, o el edificio que sigue por encima del borde)
          vec4 c = textureLod(tDiffuse, s0 + ds * t, 0.0);
          gl_FragColor = vec4(!hit && c.a < 0.99 ? uSky : min(c.rgb, vec3(12.0)), 0.02 + 0.98 * len1 / (len1 + dist));
        }`,
    });
    this.blur = new THREE.ShaderMaterial({
      uniforms: this.uB, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */ `
        uniform sampler2D tIn; uniform sampler2D tMask; uniform vec2 uStep; uniform vec2 uZig; uniform float uR; varying vec2 vUv;
        void main() {
          vec4 c = texture2D(tIn, vUv); float m = 1.0 - texture2D(tMask, vUv).a, k = c.a * (1.0 - 0.94 * smoothstep(0.45, 0.9, m)), r = c.a > 0.0 ? max(2.0, uR * k) : 2.0;       // fuera del suelo solo rellena el borde
          vec4 sum = vec4(0.0); float n = 0.0;
          for (int i = -8; i <= 8; i++) {
            float f = float(i) / 8.0; vec4 s = texture2D(tIn, vUv + uStep * floor(f * r + 0.5) + uZig * (i % 2 == 0 ? k : -k)); float w = exp(-2.2 * f * f) * step(0.001, s.a);
            sum += s * w; n += w;
          }
          gl_FragColor = n > 0.0 ? sum / n : vec4(0.0);
        }`,
    });
    this.blend = new THREE.ShaderMaterial({
      uniforms: this.uC, vertexShader: VERT, depthTest: false, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      fragmentShader: /* glsl */ `
        uniform sampler2D tRefl; uniform sampler2D tMask; uniform mat4 uProjInv; uniform mat4 uCamWorld; varying vec2 vUv;
        void main() {
          float m = clamp(1.0 - texture2D(tMask, vUv).a, 0.0, 1.0); vec4 r = texture2D(tRefl, vUv);
          if (m < 0.01 || r.a <= 0.0) discard;
          vec4 v = uProjInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); float up = clamp(-normalize(mat3(uCamWorld) * v.xyz).y, 0.0, 1.0);
          float F = 0.03 + 0.97 * pow(1.0 - up, 5.0), pool = smoothstep(0.45, 0.9, m), w = min(F * m * mix(0.75, 1.0, pool), 0.88);                 // como el agua: a ras de suelo, casi espejo; mirando hacia abajo, casi nada
          gl_FragColor = vec4(r.rgb * w, w);
        }`,
    });
  }

  /** Color del cielo junto al horizonte, para los rayos que no encuentran nada. */
  get sky(): THREE.Color { return this.u.uSky.value; }

  setSize(w: number, h: number): void {
    this.w = Math.max(2, Math.ceil(w / 2)); this.h = Math.max(2, Math.ceil(h / 2));
    this.a?.setSize(this.w, this.h); this.b?.setSize(this.w, this.h); this.u.uPix.value.set(1 / w, 1 / h);
  }

  /** Sus sombreadores ya están compilados: hasta entonces no hay que encenderlo, que pararía el juego. */
  ready = false;
  /** El agua se queda quieta (modo foto: las gotas también están paradas en el aire). */
  still = false;
  private busy = false;
  /** Los compila en segundo plano (la primera vez que llueve). Con `now`, en el acto: para los navegadores que se paran al compilar, mientras la pantalla de carga lo tapa. */
  prepare(renderer: THREE.WebGLRenderer, now = false): void {
    if (this.ready || this.busy) return;
    const target = renderer.getRenderTarget(), mats = [this.trace, this.blur, this.blend];
    this.targets(); renderer.setRenderTarget(this.a);                                                 // el destino cuenta: a la pantalla se dibuja con otro programa
    if (now) {
      for (const m of mats) { this.quad.material = m; this.quad.render(renderer); }
      renderer.setRenderTarget(target); this.release(); this.ready = true;
      return;
    }
    this.busy = true;
    const g = new THREE.Group(), geo = new THREE.PlaneGeometry(2, 2).deleteAttribute('normal');       // sin normales, como FullScreenQuad: con ellas serían otros programas y se compilarían dos veces
    for (const m of mats) g.add(new THREE.Mesh(geo, m));
    const job = renderer.compileAsync(g, this.cam); renderer.setRenderTarget(target);
    void job.catch(() => undefined).then(() => { geo.dispose(); this.ready = true; });
  }

  private targets(): void {
    const o = { type: THREE.HalfFloatType, depthBuffer: false } as const;
    this.a ??= new THREE.WebGLRenderTarget(this.w, this.h, o); this.b ??= new THREE.WebGLRenderTarget(this.w, this.h, o);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, dt: number): void {
    const { u, uB, uC, cam } = this;
    this.targets();
    u.tDiffuse.value = readBuffer.texture; u.tDepth.value = writeBuffer.depthTexture;                // la bruma acaba de cambiar de búfer: la escena original, con su profundidad y su alfa, está en el otro
    u.uProj.value.copy(cam.projectionMatrix); u.uProjInv.value.copy(cam.projectionMatrixInverse); u.uCamWorld.value.copy(cam.matrixWorld); u.uNear.value = cam.near; u.uFar.value = cam.far;
    if (!this.still) u.uTime.value = (u.uTime.value + Math.min(dt, 0.1)) % 3600;
    this.quad.material = this.trace; renderer.setRenderTarget(this.a); this.quad.render(renderer);
    this.quad.material = this.blur; uB.tMask.value = uC.tMask.value = writeBuffer.texture;
    uB.tIn.value = this.a!.texture; uB.uStep.value.set(0, 1 / this.h); uB.uR.value = STRETCH * this.h; uB.uZig.value.set(0, 0); renderer.setRenderTarget(this.b); this.quad.render(renderer);
    uB.tIn.value = this.b!.texture; uB.uStep.value.set(1 / this.w, 0); uB.uR.value = SPREAD * this.h; uB.uZig.value.set(0, STRETCH / 32); renderer.setRenderTarget(this.a); this.quad.render(renderer);      // en zigzag: tapa los huecos entre las muestras de la primera
    const clear = renderer.autoClear; renderer.autoClear = false;
    uC.tRefl.value = this.a!.texture; this.quad.material = this.blend; renderer.setRenderTarget(readBuffer); this.quad.render(renderer);
    renderer.autoClear = clear;
  }

  /** Suelta la memoria de vídeo cuando deja de llover. */
  release(): void { this.a?.dispose(); this.b?.dispose(); this.a = this.b = null; }

  dispose(): void { WET.uMirror.value = 0; this.release(); this.trace.dispose(); this.blur.dispose(); this.blend.dispose(); this.quad.dispose(); }
}
