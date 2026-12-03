import * as THREE from 'three';

const N = 3200;                       // gotas (cada una es un segmento de 2 vértices)
const BOX = new THREE.Vector3(36, 20, 36);

/** Lluvia: rayas que caen en una caja alrededor de la cámara; toda la animación va en el vertex shader (0 coste de CPU). */
export class Rain {
  readonly mesh: THREE.LineSegments;
  private u = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uSlant: { value: new THREE.Vector2() }, uAlpha: { value: 0.45 } };

  constructor() {
    const g = new THREE.BufferGeometry();
    const seed = new Float32Array(N * 6), end = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const a = Math.random(), b = Math.random(), c = Math.random();
      for (let k = 0; k < 2; k++) { seed.set([a, b, c], i * 6 + k * 3); end[i * 2 + k] = k; }
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, fog: false,
      vertexShader: `
        uniform float uTime; uniform vec3 uCam; uniform vec2 uSlant;
        attribute vec3 aSeed; attribute float aEnd; varying float vA;
        void main(){
          vec3 box = vec3(${BOX.x.toFixed(1)}, ${BOX.y.toFixed(1)}, ${BOX.z.toFixed(1)});
          float fall = 14.0 + aSeed.x * 6.0;
          vec3 p = aSeed * box; p.y -= uTime * fall;
          p.x += uTime * uSlant.x * 0.0; p.z += 0.0;
          vec3 w = uCam - box * 0.5 + mod(p - uCam + box * 0.5, box);      // coordenadas fijas en el mundo, envueltas alrededor de la cámara
          w.xz += uSlant * aEnd * 0.35; w.y -= aEnd * 0.9;                  // la cola de la raya sigue la dirección de caída
          vA = 1.0 - aEnd * 0.8;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: `uniform float uAlpha; varying float vA; void main(){ gl_FragColor = vec4(0.78, 0.84, 0.92, uAlpha * vA); }`,
    });
    this.mesh = new THREE.LineSegments(g, m);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 50; this.mesh.visible = false;
  }

  set visible(v: boolean) { this.mesh.visible = v; }
  get visible() { return this.mesh.visible; }

  update(dt: number, cam: THREE.Vector3, vx: number, vz: number, night: boolean) {
    if (!this.mesh.visible) return;
    this.u.uTime.value += dt;
    this.u.uCam.value.copy(cam);
    this.u.uSlant.value.set(-vx * 0.35, -vz * 0.35);                       // al ir deprisa la lluvia entra en diagonal contra el coche
    this.u.uAlpha.value = night ? 0.3 : 0.45;
  }
}
