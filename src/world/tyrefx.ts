import * as THREE from 'three';

/** Marcas de goma y humo de las ruedas del jugador cuando patinan (src/game/tyres.ts dice cuánto). Una malla para cada cosa, con sitio fijo: nada se crea al conducir. */

/** Opacidad de una marca con la rueda bloqueada, y longitud (m) del trozo de rueda que toca el suelo. */
const DARK = 0.62, PATCH = 0.2;
/** Tramos: como mínimo STEP m (en curva) y como mucho LONG (en recta). Más de JUMP m de golpe es un salto (reinicio, lugares): no se unen. */
const STEP = 0.3, LONG = 1.2, JUMP = 4;
/** Lo que sube la marca sobre el suelo: a ras de donde apoya la rueda y por encima de las líneas pintadas. */
export const MARK_LIFT = 0.056;

interface Track { on: boolean; edge: boolean; q: number; last: number; x: number; y: number; z: number; px: number; pz: number; l: number[]; a: number; v: number }

export class SkidMarks {
  readonly mesh: THREE.Mesh;
  /** Tramos pintados en toda la partida; al llenarse el sitio, los nuevos ocupan el de los más viejos, que antes se han ido borrando. */
  count = 0;
  private readonly pos: THREE.BufferAttribute;
  private readonly dat: THREE.BufferAttribute;
  private readonly tracks: Track[] = [];
  private readonly head = { value: 0 };
  private readonly wet = { value: 0 };

  constructor(readonly capacity = 6000) {
    const geo = new THREE.BufferGeometry(), ix = new Uint32Array(capacity * 6);
    for (let q = 0; q < capacity; q++) ix.set([q * 4, q * 4 + 2, q * 4 + 1, q * 4 + 1, q * 4 + 2, q * 4 + 3], q * 6);
    this.pos = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3); this.pos.setUsage(THREE.DynamicDrawUsage);
    this.dat = new THREE.BufferAttribute(new Float32Array(capacity * 16), 4); this.dat.setUsage(THREE.DynamicDrawUsage);      // a lo ancho (0…1), a lo largo (m), opacidad y número de tramo
    geo.setAttribute('position', this.pos); geo.setAttribute('dat', this.dat); geo.setIndex(new THREE.BufferAttribute(ix, 1));
    geo.setDrawRange(0, 6);                                                                         // uno vacío desde el principio: la gráfica se prepara al cargar y no en el primer derrape
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide, fog: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uHead: this.head, uCap: { value: capacity }, uWet: this.wet },
      vertexShader: /* glsl */ `
        attribute vec4 dat; varying vec3 vD; uniform float uHead; uniform float uCap;
        #include <fog_pars_vertex>
        void main() {
          vD = vec3(dat.xy, dat.z * (1.0 - smoothstep(0.8, 0.97, (uHead - dat.w) / uCap)));
          vec4 mvPosition = viewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      // negro translúcido: oscurece lo que haya debajo (asfalto, líneas, sombra) sea cual sea la luz
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform float uWet;
        #include <fog_pars_fragment>
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
        void main() {
          float du = fwidth(vD.x), edge = smoothstep(0.0, 0.07 + du, vD.x) * smoothstep(0.0, 0.07 + du, 1.0 - vD.x);
          float rib = smoothstep(0.62, 0.98, 0.5 - 0.5 * cos(vD.x * 25.13));                        // los cuatro canales del dibujo, más claros
          float a = vD.z * edge * mix(1.0 - 0.45 * rib, 0.88, smoothstep(0.06, 0.16, du));
          a *= 0.66 + 0.5 * noise2(vec2(vD.x * 17.0, vD.y * 0.55));                                 // vetas a lo largo
          a *= 0.84 + 0.3 * noise2(vec2(vD.x * 7.0, vD.y * 11.0));
          gl_FragColor = vec4(vec3(0.0), a * (1.0 - 0.6 * uWet));
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'SkidMarks'; this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false;
  }

  /** La rueda `i` patina en (x, y, z) con fuerza `k` (0…1). `w`: ancho del neumático; (hx, hz): hacia donde mira la rueda. */
  roll(i: number, x: number, y: number, z: number, k: number, w: number, hx: number, hz: number): void {
    const t = this.tracks[i] ??= { on: false, edge: false, q: -1, last: -1, x, y, z, px: x, pz: z, l: [0, 0, 0, 0], a: 0, v: 0 };
    if (t.on && Math.hypot(x - t.x, z - t.z) > JUMP) this.lift(i);
    if (!t.on) { t.on = true; t.edge = false; t.q = t.last = -1; t.x = t.px = x; t.y = y; t.z = t.pz = z; t.a = 0; t.v = 0; return; }
    const dx = x - t.x, dz = z - t.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return;
    const ux = dx / d, uz = dz / d, cs = Math.min(1, Math.abs(ux * hx + uz * hz)), half = (w * cs + PATCH * Math.sqrt(1 - cs * cs)) / 2;      // de lado marca con el largo de la huella
    const nx = -uz * half, nz = ux * half, a = Math.min(1, k) * DARK;
    if (!t.edge) { t.l = [t.x - nx, t.z - nz, t.x + nx, t.z + nz]; t.edge = true; }
    if (t.q < 0) { t.q = t.last = this.count++ % this.capacity; this.head.value = this.count; this.mesh.geometry.setDrawRange(0, Math.min(this.count, this.capacity) * 6); }
    const P = this.pos.array, D = this.dat.array, p = t.q * 12, e = t.q * 16, l = t.l, v = t.v + d, seq = this.count;
    P[p] = l[0]; P[p + 1] = t.y; P[p + 2] = l[1]; P[p + 3] = l[2]; P[p + 4] = t.y; P[p + 5] = l[3];
    P[p + 6] = x - nx; P[p + 7] = y; P[p + 8] = z - nz; P[p + 9] = x + nx; P[p + 10] = y; P[p + 11] = z + nz;
    for (let c = 0; c < 4; c++) { D[e + c * 4] = c & 1; D[e + c * 4 + 1] = c < 2 ? t.v : v; D[e + c * 4 + 2] = c < 2 ? t.a : a; D[e + c * 4 + 3] = seq; }
    this.touch(t.q);
    const mx = x - t.px, mz = z - t.pz, m = Math.hypot(mx, mz), bend = m > 0.01 ? Math.abs(ux * mz - uz * mx) / m : 0;
    t.px = x; t.pz = z;
    if (d >= LONG || (d >= STEP && (bend > 0.03 || Math.abs(a - t.a) > 0.05))) { t.x = x; t.y = y; t.z = z; t.l = [x - nx, z - nz, x + nx, z + nz]; t.a = a; t.v = v; t.q = -1; }
  }

  /** La rueda `i` deja de patinar: su marca acaba difuminada. */
  lift(i: number): void {
    const t = this.tracks[i];
    if (!t?.on) return;
    t.on = false;
    if (t.last < 0) return;
    const D = this.dat.array; D[t.last * 16 + 10] = D[t.last * 16 + 14] = 0;
    this.touch(t.last);
  }

  setWet(on: boolean): void { this.wet.value = on ? 1 : 0; }

  /** Solo sube a la gráfica el tramo que ha cambiado. */
  private touch(q: number): void {
    this.pos.addUpdateRange(q * 12, 12); this.dat.addUpdateRange(q * 16, 16);
    this.pos.needsUpdate = this.dat.needsUpdate = true;
  }

  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

/** Dos bocanadas distintas, de manchas blandas superpuestas, en una textura de 256×128. */
function puffTexture(): THREE.CanvasTexture {
  const S = 128, cv = document.createElement('canvas'); cv.width = S * 2; cv.height = S;
  const c = cv.getContext('2d')!; let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let n = 0; n < 2; n++) for (let i = 0; i < 26; i++) {
    const ang = rnd() * Math.PI * 2, far = Math.sqrt(rnd()) * 30, r = 13 + rnd() * 17, x = S * (n + 0.5) + Math.cos(ang) * far, y = S / 2 + Math.sin(ang) * far, g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${0.16 + rnd() * 0.16})`); g.addColorStop(0.5, 'rgba(255,255,255,0.08)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 1;
  return tex;
}

interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; k: number; rot: number; spin: number; kind: number }

/** Humo de goma: bocanadas que se quedan donde patinó la rueda, crecen, suben y se deshacen. */
export class TyreSmoke {
  readonly mesh: THREE.Mesh;
  private readonly puffs: Puff[];
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly fx: THREE.InstancedBufferAttribute;
  private readonly tint = { value: new THREE.Color(0.8, 0.8, 0.82) };
  private readonly map: THREE.Texture;
  private next = 0;
  private live = 0;

  constructor(readonly max = 84) {
    this.puffs = Array.from({ length: max }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 0, k: 0, rot: 0, spin: 0, kind: 0 }));
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.fx = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.at.setUsage(THREE.DynamicDrawUsage); this.fx.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('at', this.at); geo.setAttribute('fx', this.fx); geo.instanceCount = 1;          // una vacía desde el principio, como las marcas
    this.map = puffTexture();
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), map: { value: this.map }, uTint: this.tint },
      vertexShader: /* glsl */ `
        attribute vec4 at; attribute vec3 fx; varying vec3 vP; varying float vTop;
        #include <fog_pars_vertex>
        void main() {
          vec4 mvPosition = viewMatrix * vec4(at.xyz, 1.0);
          float c = cos(fx.y), s = sin(fx.y); vec2 q = vec2(c * position.x - s * position.y, s * position.x + c * position.y);
          mvPosition.xy += q * at.w;
          vP = vec3((position.xy + 0.5) * vec2(0.5, 1.0) + vec2(fx.z * 0.5, 0.0), fx.x * smoothstep(1.2, 5.0, -mvPosition.z));      // junto a la cámara se desvanece: no tapa la calle
          vTop = 0.94 + 0.3 * q.y;                                                                  // más claro por arriba
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform vec3 uTint; varying vec3 vP; varying float vTop;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          gl_FragColor = vec4(uTint * vTop, texture2D(map, vP.xy).a * vP.z);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'TyreSmoke'; this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 6;
  }

  /** Bocanada en el suelo, en (x, y, z), con fuerza `k` (0…1); (vx, vz): lo que arrastra del coche, en m/s. */
  puff(x: number, y: number, z: number, vx: number, vz: number, k: number): void {
    const p = this.puffs[this.next]; this.next = (this.next + 1) % this.max;
    const r = () => Math.random() - 0.5;
    p.x = x + r() * 0.2; p.y = y + 0.12; p.z = z + r() * 0.2; p.vx = vx + r() * 0.9 + 0.3; p.vy = 0.45 + Math.random() * 0.4; p.vz = vz + r() * 0.9;
    p.age = 0; p.life = 0.75 + 0.75 * k + Math.random() * 0.3; p.k = k; p.rot = Math.random() * 6.283; p.spin = r() * 1.6; p.kind = Math.random() < 0.5 ? 0 : 1;
  }

  /** `light`: color y fuerza de la luz del momento (lineal). */
  update(dt: number, light: THREE.Color): void {
    this.tint.value.copy(light);
    const A = this.at.array, F = this.fx.array; let n = 0;
    for (const p of this.puffs) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) continue;
      const t = p.age / p.life, slow = Math.exp(-2.2 * dt);
      p.vx *= slow; p.vz *= slow; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      const size = 0.45 + (1.1 + 1.5 * p.k) * Math.sqrt(t);
      A[n * 4] = p.x; A[n * 4 + 1] = p.y + size * 0.22; A[n * 4 + 2] = p.z; A[n * 4 + 3] = size;
      F[n * 3] = (0.25 + 0.75 * p.k) * 0.95 * Math.min(1, p.age / 0.07) * (1 - t) * (1 - t * 0.5); F[n * 3 + 1] = p.rot; F[n * 3 + 2] = p.kind;
      n++;
    }
    if (n || this.live) { if (!n) A[3] = F[0] = 0; this.at.needsUpdate = this.fx.needsUpdate = true; (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.max(1, n); }
    this.live = n;
  }

  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.map.dispose(); }
}
