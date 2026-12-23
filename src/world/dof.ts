import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

/**
 * Desenfoque de lo que no está a la distancia de enfoque, solo para el modo foto (apagado, no cuesta nada: ni se compila).
 * Primera pasada: recoge muestras en espiral de ángulo áureo y cada una solo cuenta si su propio desenfoque llega hasta el píxel, así el coche enfocado no
 * deja halo sobre el fondo (idea de «Bokeh depth of field in a single pass», de Dennis Gustafsson). Segunda pasada: alisa el grano y copia el resultado.
 */
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
/** Radio máximo del desenfoque, en alturas de imagen: así la foto en grande sale igual que en pantalla. */
const MAX_R = 0.022;

export class DofPass extends Pass {
  /** 0 = nada … 1 = objetivo muy abierto. */
  amount = 0;
  /** Distancia enfocada (m, en la dirección de la cámara) y metros que quedan nítidos por delante y por detrás. */
  focus = 8;
  sharp = 1;
  private readonly u = {
    tDiffuse: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null }, uNear: { value: 0.3 }, uFar: { value: 4000 },
    uFrom: { value: 7 }, uTo: { value: 9 }, uK: { value: 1 }, uAspect: { value: 1.6 }, uR: { value: MAX_R }, uPix: { value: new THREE.Vector2(1, 1) },
  };
  private readonly u2 = { tBlur: { value: null as THREE.Texture | null }, uPix: { value: new THREE.Vector2(1, 1) } };
  private readonly gather: THREE.ShaderMaterial;
  private readonly smooth: THREE.ShaderMaterial;
  private readonly probe: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private rt: THREE.WebGLRenderTarget | null = null;
  private one: THREE.WebGLRenderTarget | null = null;
  /** Punto (de 0 a 1, desde abajo a la izquierda) cuya distancia hay que medir en el próximo fotograma, y el resultado en metros. */
  pick: { u: number; v: number } | null = null;
  picked = 0;

  /** `swapped`: si entre el dibujo de la escena y este pase hay otro que ha cambiado de búfer (la bruma). */
  constructor(private readonly cam: THREE.PerspectiveCamera, private readonly swapped: () => boolean, samples = 96) {
    super();
    this.enabled = false;
    const Z = 'float viewZ(float d) { float n = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - n * (uFar - uNear)); }';
    this.gather = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: VERT, depthTest: false, depthWrite: false, defines: { N: samples },
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform float uNear; uniform float uFar; uniform float uFrom; uniform float uTo; uniform float uK; uniform float uAspect; uniform float uR; uniform vec2 uPix; varying vec2 vUv;
        ${Z}
        float coc(float z) { return clamp((z < uFrom ? uFrom / z - 1.0 : 1.0 - uTo / max(z, uTo)) * uK, 0.0, 1.0); }      // círculo de confusión, de 0 a 1 (= uR)
        void main() {
          float z0 = viewZ(texture2D(tDepth, vUv).x), c0 = coc(z0), n = 1.0;
          vec3 sum = min(texture2D(tDiffuse, vUv).rgb, vec3(24.0));
          float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), px = uPix.y / uR;
          for (int i = 0; i < N; i++) {
            float r = sqrt((float(i) + 0.5) / float(N)), a = turn + float(i) * 2.39996323;
            vec2 q = vUv + vec2(cos(a) / uAspect, sin(a)) * r * uR;
            float z = viewZ(texture2D(tDepth, q).x), c = coc(z);
            if (z > z0) c = min(c, c0 * 2.0);                                                          // lo de detrás no se derrama sobre lo enfocado
            float m = smoothstep(r - px, r + px, c);
            sum += mix(sum / n, min(texture2D(tDiffuse, q).rgb, vec3(24.0)), m); n += 1.0;
          }
          gl_FragColor = vec4(sum / n, c0);
        }`,
    });
    this.smooth = new THREE.ShaderMaterial({
      uniforms: this.u2, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: /* glsl */ `
        uniform sampler2D tBlur; uniform vec2 uPix; varying vec2 vUv;
        void main() {
          vec4 c = texture2D(tBlur, vUv); vec3 sum = c.rgb; float n = 1.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            if (x == 0 && y == 0) continue;
            vec4 s = texture2D(tBlur, vUv + vec2(float(x), float(y)) * uPix * 1.5);
            float w = smoothstep(0.03, 0.2, min(s.a, c.a)); sum += s.rgb * w; n += w;                  // solo entre píxeles ya desenfocados
          }
          gl_FragColor = vec4(sum / n, 1.0);
        }`,
    });
    this.probe = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: null }, uAt: { value: new THREE.Vector2() } }, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D tDepth; uniform vec2 uAt; varying vec2 vUv; void main(){ float d = texture2D(tDepth, uAt).x; vec4 p = fract(d * vec4(1.0, 255.0, 65025.0, 16581375.0)); p -= p.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0); gl_FragColor = p; }',
    });
  }

  setSize(w: number, h: number): void { this.rt?.setSize(w, h); this.u.uPix.value.set(1 / w, 1 / h); this.u2.uPix.value.set(1 / w, 1 / h); }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const depth = this.swapped() ? writeBuffer.depthTexture : readBuffer.depthTexture;
    if (this.pick && depth) { this.picked = this.distanceAt(renderer, depth, this.pick.u, this.pick.v); this.pick = null; }      // ahora o nunca: los pases siguientes borran la profundidad
    this.needsSwap = this.amount > 0.001;
    if (!this.needsSwap) return;                                                                      // sin desenfoque la imagen pasa tal cual
    const w = readBuffer.width, h = readBuffer.height, u = this.u, cam = this.cam;
    if (!this.rt) { this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }); this.setSize(w, h); }
    u.tDiffuse.value = readBuffer.texture; u.tDepth.value = depth;
    const f = Math.max(0.5, this.focus), s = Math.min(this.sharp, f * 0.4);
    u.uNear.value = cam.near; u.uFar.value = cam.far; u.uFrom.value = f - s; u.uTo.value = f + s; u.uAspect.value = cam.aspect;
    u.uK.value = this.amount * 3.4 * Math.sqrt(cam.projectionMatrix.elements[5] / 1.664 / f);          // cuanto más tele y más cerca, más se desenfoca el fondo (1,664 = 62°)
    this.quad.material = this.gather; renderer.setRenderTarget(this.rt); this.quad.render(renderer);
    this.u2.tBlur.value = this.rt.texture;
    this.quad.material = this.smooth; renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
  }

  /** Distancia (m, en la dirección de la cámara) de lo que se ve en (u, v). */
  private distanceAt(renderer: THREE.WebGLRenderer, depth: THREE.Texture, u: number, v: number): number {
    this.one ??= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.probe.uniforms.tDepth.value = depth; this.probe.uniforms.uAt.value.set(u, v);
    const old = renderer.getRenderTarget(), px = new Uint8Array(4);
    this.quad.material = this.probe; renderer.setRenderTarget(this.one); this.quad.render(renderer);
    renderer.readRenderTargetPixels(this.one, 0, 0, 1, 1, px); renderer.setRenderTarget(old);
    const d = px[0] / 255 + px[1] / 65025 + px[2] / 16581375, n = d * 2 - 1, { near, far } = this.cam;
    return d <= 0 ? far : (2 * near * far) / (far + near - n * (far - near));
  }

  /** Suelta la memoria de vídeo al salir del modo foto. */
  release(): void { this.rt?.dispose(); this.rt = null; this.one?.dispose(); this.one = null; this.pick = null; }

  dispose(): void { this.release(); this.gather.dispose(); this.smooth.dispose(); this.probe.dispose(); this.quad.dispose(); }
}
