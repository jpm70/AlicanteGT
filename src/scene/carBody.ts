import * as THREE from 'three';
import { ADD } from '../world/wet';

/**
 * Geometría procedimental de un GT: carrocería moldeada por secciones transversales (loft),
 * con pasos de rueda reales, capó con "power dome", tumblehome y cola truncada.
 * Ejes: morro hacia -Z, cola +Z, derecha +X, arriba +Y, suelo en Y = 0. Unidades: metros (~4,54 m de largo).
 */

/** Curva Catmull-Rom 2D (centrípeta) muestreada: devuelve puntos [x, y]. */
function spline2D(pts: [number, number][], samplesPerSeg: number): [number, number][] {
  const out: [number, number][] = [];
  const P = [pts[0], ...pts, pts[pts.length - 1]];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg, t2 = t * t, t3 = t2 * t;
      const x = 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([x, y]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Interpolación de una tabla [z, valor] con cúbica de Hermite monótona (Fritsch-Carlson): pasa por los puntos, sin pendiente nula en cada nudo (antes el suavizado por tramo dejaba escalones en el capó) y sin pasarse de los valores vecinos. */
const tangentCache = new WeakMap<[number, number][], number[]>();
function lerpTable(tbl: [number, number][], z: number): number {
  if (z <= tbl[0][0]) return tbl[0][1];
  const n = tbl.length;
  if (z >= tbl[n - 1][0]) return tbl[n - 1][1];
  let m = tangentCache.get(tbl);
  if (!m) {
    const d: number[] = [];
    for (let i = 0; i < n - 1; i++) d.push((tbl[i + 1][1] - tbl[i][1]) / (tbl[i + 1][0] - tbl[i][0]));
    m = [d[0]];
    for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
    m.push(d[n - 2]);
    for (let i = 0; i < n - 1; i++) {                                                                       // limita las tangentes para que no haya rebasamiento
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], h = Math.hypot(a, b);
      if (h > 3) { m[i] = (3 * a / h) * d[i]; m[i + 1] = (3 * b / h) * d[i]; }
    }
    tangentCache.set(tbl, m);
  }
  let i = 0;
  while (z > tbl[i + 1][0]) i++;
  const [z0, v0] = tbl[i], [z1, v1] = tbl[i + 1], h = z1 - z0, t = (z - z0) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * v0 + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * v1 + (t3 - t2) * h * m[i + 1];
}

/** Construye una malla cerrada a partir de anillos (cada anillo = lista de puntos 3D con el mismo nº de puntos). */
function ringsToGeometry(rings: THREE.Vector3[][], capFirst: boolean, capLast: boolean): THREE.BufferGeometry {
  const n = rings[0].length;
  const pos: number[] = [];
  for (const r of rings) for (const p of r) pos.push(p.x, p.y, p.z);
  const idx: number[] = [];
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + ((j + 1) % n), c = (i + 1) * n + j, d = (i + 1) * n + ((j + 1) % n);
      idx.push(a, b, c, b, d, c);
    }
  }
  const cap = (ringIdx: number, flip: boolean) => {
    const cen = new THREE.Vector3();
    for (const p of rings[ringIdx]) cen.add(p);
    cen.multiplyScalar(1 / n);
    const ci = pos.length / 3;
    pos.push(cen.x, cen.y, cen.z);
    for (let j = 0; j < n; j++) {
      const a = ringIdx * n + j, b = ringIdx * n + ((j + 1) % n);
      if (flip) idx.push(ci, b, a); else idx.push(ci, a, b);
    }
  };
  if (capFirst) cap(0, true);
  if (capLast) cap(rings.length - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Posición de los ejes y radio de rueda (compartidos con createSportsCar). */
export const CAR = {
  wheelR: 0.36,
  wheelW: 0.28,
  frontZ: -1.36,
  rearZ: 1.3,
  frontX: 0.8,
  rearX: 0.82,
  archR: 0.47,
};

/** Estaciones: z → [altura de cubierta en el crestón del aleta, ancho medio máximo, caída del capó respecto al crestón]. */
const DECK: [number, number][] = [
  [-2.27, 0.42], [-2.12, 0.54], [-1.8, 0.70], [-1.5, 0.86], [-1.36, 0.93], [-1.15, 0.90], [-0.7, 0.82], [-0.2, 0.82],
  [0.5, 0.85], [1.0, 0.89], [1.3, 0.92], [1.55, 0.88], [2.0, 0.78], [2.27, 0.64],
];
const WIDTH: [number, number][] = [
  [-2.27, 0.50], [-2.12, 0.68], [-1.8, 0.82], [-1.4, 0.92], [-0.9, 0.90], [-0.2, 0.88],
  [0.6, 0.90], [1.1, 0.96], [1.5, 0.97], [2.0, 0.90], [2.27, 0.80],
];
const DIP: [number, number][] = [   // hundimiento del eje central respecto a las aletas (power dome)
  [-2.27, 0.02], [-1.8, 0.07], [-1.3, 0.09], [-0.7, 0.07], [-0.2, 0.02], [1.0, 0.04], [2.27, 0.02],
];

/** Altura inferior: faldón a 0,2 m con medio punto de arco circular sobre cada rueda. */
function underside(z: number): number {
  let yb = 0.2;
  for (const wz of [CAR.frontZ, CAR.rearZ]) {
    const dz = Math.abs(z - wz);
    if (dz < CAR.archR) yb = Math.max(yb, CAR.wheelR + Math.sqrt(CAR.archR * CAR.archR - dz * dz) * 0.86);
  }
  return yb;
}

function bodySection(z: number): THREE.Vector3[] {
  const yd = lerpTable(DECK, z), ws = lerpTable(WIDTH, z), dip = lerpTable(DIP, z);
  const yb = Math.min(underside(z), yd - 0.12);
  const wt = ws * 0.80;                         // ancho en la cubierta (tumblehome)
  // medio perfil de abajo-centro hacia arriba-centro
  const half: [number, number][] = [
    [0, yb], [ws * 0.78, yb], [ws * 0.97, yb + 0.05], [ws, yb + 0.16], [ws, yd - 0.24],
    [ws * 0.97, yd - 0.12], [(ws + wt) / 2, yd - 0.035], [wt, yd], [wt * 0.55, yd - dip * 0.55], [0, yd - dip],
  ];
  const sm = spline2D(half, 6);
  const full: THREE.Vector3[] = [];
  for (const [x, y] of sm) full.push(new THREE.Vector3(x, y, z));
  for (let i = sm.length - 2; i >= 1; i--) full.push(new THREE.Vector3(-sm[i][0], sm[i][1], z));
  return full;
}

export function createBodyGeometry(): THREE.BufferGeometry {
  const zs: number[] = [];
  for (let z = -2.27; z <= 2.27001; z += 0.05) zs.push(+z.toFixed(3));
  // más estaciones dentro de los arcos de rueda para que el contorno salga redondo
  for (const wz of [CAR.frontZ, CAR.rearZ]) for (let d = -CAR.archR; d <= CAR.archR + 1e-6; d += 0.045) zs.push(+(wz + d).toFixed(3));
  zs.sort((a, b) => a - b);
  const uniq = zs.filter((v, i) => i === 0 || v - zs[i - 1] > 0.012);
  return ringsToGeometry(uniq.map(bodySection), true, true);
}

/** Habitáculo: cristales (caras laterales/frontales) y techo pintado (caras superiores). Devuelve ambos grupos en una geometría con groups [cristal, techo]. */
export function createCabinGeometry(): THREE.BufferGeometry {
  const ROOF: [number, number][] = [[-0.92, 0.80], [-0.62, 0.99], [-0.2, 1.15], [0.35, 1.21], [0.85, 1.15], [1.2, 1.05], [1.42, 0.95], [1.55, 0.83], [1.6, 0.72]];
  const HW: [number, number][] = [[-0.92, 0.74], [-0.6, 0.66], [-0.1, 0.60], [0.5, 0.60], [1.0, 0.63], [1.4, 0.66], [1.6, 0.68]];
  const stations: number[] = [];
  for (let z = -0.92; z <= 1.60001; z += 0.04) stations.push(+z.toFixed(3));
  const base = 0.74;
  const rings = stations.map((z) => {
    const yr = lerpTable(ROOF, z), hw = lerpTable(HW, z);
    const half: [number, number][] = [[0, base], [hw, base], [hw * 0.96, base + (yr - base) * 0.45], [hw * 0.78, yr - 0.07], [hw * 0.4, yr - 0.012], [0, yr]];
    const sm = spline2D(half, 6);
    const full: THREE.Vector3[] = [];
    for (const [x, y] of sm) full.push(new THREE.Vector3(x, y, z));
    for (let i = sm.length - 2; i >= 1; i--) full.push(new THREE.Vector3(-sm[i][0], sm[i][1], z));
    return full;
  });
  const g = ringsToGeometry(rings, true, true);
  // reparte las caras: techo pintado (grupo 1) y cristal (grupo 0)
  const idx = g.getIndex()!;
  const pos = g.getAttribute('position');
  const glass: number[] = [], roof: number[] = [];
  const nQuadIdx = (rings.length - 1) * rings[0].length * 6;           // los primeros índices son cuadriláteros (2 triángulos); después vienen las tapas
  // El techo pintado es una banda a lo largo del coche: en cada estación, los cuadriláteros cuya altura queda a menos de 0,1 m de la cumbre, y solo entre z = -0,55 y 1,22.
  // Así el borde con el cristal va por líneas de anillo (recto en la luneta y el parabrisas) en vez de escalonado como cuando se decidía por la normal.
  const nR = rings[0].length;
  const topY = rings.map((r) => Math.max(...r.map((q) => q.y)));
  for (let i = 0; i < idx.count; ) {
    const step = i < nQuadIdx ? 6 : 3;
    const ids: number[] = []; for (let k = 0; k < step; k++) ids.push(idx.getX(i + k));
    let isRoof = false;
    if (step === 6) {
      const station = Math.floor(ids[0] / nR);
      let cy = 0; for (const id of ids) cy += pos.getY(id); cy /= step;
      const zs = pos.getZ(ids[0]);
      isRoof = zs > -0.55 && zs < 1.22 && cy > topY[station] - 0.1;
    }
    (isRoof ? roof : glass).push(...ids);
    i += step;
  }
  g.setIndex([...glass, ...roof]);
  g.clearGroups();
  g.addGroup(0, glass.length, 0);
  g.addGroup(glass.length, roof.length, 1);
  return g;
}

/** Neumático con flanco redondeado (revolución alrededor del eje X). */
export function createTireGeometry(): THREE.BufferGeometry {
  const R = CAR.wheelR, W = CAR.wheelW, rr = 0.245;      // rr = radio interior de la llanta
  const prof: THREE.Vector2[] = [];
  const bead = 0.04;
  prof.push(new THREE.Vector2(rr, -W / 2 + 0.01));
  prof.push(new THREE.Vector2(rr + bead, -W / 2));
  for (let i = 0; i <= 8; i++) {                      // hombro redondeado
    const t = (i / 8) * Math.PI / 2;
    prof.push(new THREE.Vector2(R - 0.07 + Math.sin(t) * 0.07, -W / 2 + 0.03 + (1 - Math.cos(t)) * 0.03 - 0.0 + 0.0));
  }
  prof.push(new THREE.Vector2(R, -W / 2 + 0.07));
  prof.push(new THREE.Vector2(R, W / 2 - 0.07));
  for (let i = 8; i >= 0; i--) {
    const t = (i / 8) * Math.PI / 2;
    prof.push(new THREE.Vector2(R - 0.07 + Math.sin(t) * 0.07, W / 2 - 0.03 - (1 - Math.cos(t)) * 0.03));
  }
  prof.push(new THREE.Vector2(rr + bead, W / 2));
  prof.push(new THREE.Vector2(rr, W / 2 - 0.01));
  const g = new THREE.LatheGeometry(prof, 32);
  g.rotateZ(Math.PI / 2);   // eje del lathe (Y) → X
  g.computeVertexNormals();
  return g;
}

/** Llanta de 10 radios en forma de Y: una geometría única, orientada con el eje en X. */
export function createRimGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const W = CAR.wheelW;
  const barrel = new THREE.CylinderGeometry(0.245, 0.245, W - 0.04, 28, 1, true); barrel.rotateZ(Math.PI / 2); parts.push(barrel);
  const lip = new THREE.TorusGeometry(0.245, 0.018, 8, 28); lip.rotateY(Math.PI / 2); lip.translate(W / 2 - 0.018, 0, 0); parts.push(lip);
  const lip2 = lip.clone(); lip2.translate(-(W - 0.036), 0, 0); parts.push(lip2);
  const hub = new THREE.CylinderGeometry(0.06, 0.06, W - 0.02, 14); hub.rotateZ(Math.PI / 2); parts.push(hub);
  for (let s = 0; s < 10; s++) {
    const spoke = new THREE.BoxGeometry(0.03, 0.2, 0.034);
    spoke.translate(W / 2 - 0.045, 0.145, 0);       // radio exterior, cerca de la cara
    spoke.rotateX((s / 10) * Math.PI * 2);
    parts.push(spoke);
  }
  const g = mergeAll(parts);
  parts.forEach((p) => p.dispose());
  return g;
}

function mergeAll(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  const prepared = geos.map((g) => {
    const gg = g.index ? g : (() => { const c = g.clone(); const n = c.getAttribute('position').count; c.setIndex(Array.from({ length: n }, (_, i) => i)); return c; })();
    nv += gg.getAttribute('position').count; ni += gg.index!.count;
    return gg;
  });
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const g of prepared) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    pos.set(p.array as ArrayLike<number>, ov * 3);
    if (n) nor.set(n.array as ArrayLike<number>, ov * 3);
    for (let i = 0; i < g.index!.count; i++) idx[oi + i] = g.index!.getX(i) + ov;
    ov += p.count; oi += g.index!.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/** Sombra difusa de debajo del coche. */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 512);
  // Soft outer ambient shadow
  const gradOuter = ctx.createRadialGradient(128, 256, 20, 128, 256, 122);
  gradOuter.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
  gradOuter.addColorStop(0.55, 'rgba(0, 0, 0, 0.45)');
  gradOuter.addColorStop(0.82, 'rgba(0, 0, 0, 0.14)');
  gradOuter.addColorStop(1, 'rgba(0, 0, 0, 0)');

  ctx.save();
  ctx.translate(128, 256);
  ctx.scale(0.92, 1.88);
  ctx.translate(-128, -256);
  ctx.fillStyle = gradOuter;
  ctx.fillRect(0, 0, 256, 512);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Los haces de los dos faros en el aire, desde (±half, y, z) hacia delante. */
export function createBeamCones(half: number, y: number, z: number) {
  const L = 11.5, geo = new THREE.ConeGeometry(1.3, L, 28, 6, true).translate(0, -L / 2, 0).rotateX(Math.PI / 2 - 0.045);      // punta en el origen, abre hacia −Z
  const color = new THREE.Color(), uColor = { value: new THREE.Color() };
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor }, transparent: true, ...ADD, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying float vT; varying float vH; varying vec3 vN; varying vec3 vV;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vT = clamp(-position.z / ${L}, 0.0, 1.0); vH = position.y + ${y.toFixed(3)}; vN = normalMatrix * normal; vV = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    // más tenue cuanto menos aire iluminado se atraviesa (hacia el borde), con la distancia y al llegar al suelo: sin aristas
    // `t` se vuelve a recortar aquí: en los píxeles del borde sale algo mayor que 1, y elevar un negativo no da nada válido (se veían puntos negros sobre la calzada)
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; varying float vT; varying float vH; varying vec3 vN; varying vec3 vV;
      void main() {
        float thick = abs(dot(normalize(vN), normalize(vV))), t = clamp(vT, 0.0, 1.0);
        gl_FragColor = vec4(uColor * thick * thick * pow(1.0 - t, 2.2) * min(1.0, t * 6.0) * smoothstep(0.0, 0.55, vH), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const cones = [-half, half].map((x) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; });
  let level = 0;
  const p = new THREE.Vector3();
  cones[0].onBeforeRender = (_r, _s, camera) => {                                                              // solo se ven desde delante o de lado: desde atrás se superponían sobre el coche como dos discos grises
    cones[0].worldToLocal(p.copy(camera.position));
    uColor.value.copy(color).multiplyScalar(level * Math.min(1, Math.max(0, (-p.z - 1) / 6)));
  };
  return { cones, set: (v: number, tint: readonly [number, number, number]) => { level = v * 0.16; color.setRGB(...tint); for (const c of cones) c.visible = v > 0.05; }, dispose: () => { geo.dispose(); mat.dispose(); } };
}
