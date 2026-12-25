import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Bits de `flags` de cada peatón (se decodifican en el shader de vértices). */
export const F = {
  LONG_SLEEVE: 0, SHORTS: 1, SKIRT: 2, BACKPACK: 3, BAG: 4, CAP: 5, LONG_HAIR: 6, GLASSES: 7, CHILD: 8, PHONE: 9, JACKET: 10, BEARD: 11, SEATED: 12, SWIM: 13, LYING: 14, HAT: 15, TROLLEY: 16, BUN: 17, BALD: 18, SNEAKERS: 19, SCARF: 20, BEANIE: 21, STRIPES: 22, PLAID: 23,
} as const;

const SHIRTS = [0xd9d9d6, 0x2f4f8a, 0xb23a3a, 0x3f7a4f, 0xe0b23c, 0x1f1f24, 0x8a5a9c, 0xe8e2d0, 0x4aa0b8, 0xc96a2a, 0x6b6f75, 0xf1c8d0, 0x2a2f3a, 0x7a8a5a];
const PANTS = [0x23324a, 0x1c1c20, 0x4a5a78, 0x6d5a45, 0x8a8f96, 0x2a3b2f, 0x3a3a40, 0x9a8a6a, 0x30343c];
const SKIN = [0xf1c9a5, 0xe3b48c, 0xc99068, 0x8c5a3d, 0x5e3b27, 0xf5d7bd, 0xdcae88];
const HAIR = [0x2b2118, 0x4a3220, 0x1a1a1a, 0x8a6a3a, 0xb59a6a, 0x6a3a22, 0x2b2118, 0x1a1a1a, 0xc4c4c4];
const ACC = [0x2b2b30, 0x8a2b2b, 0x2d4f8c, 0x5b4a3a, 0x3b6b4a, 0xc8b79a, 0x1f1f24];

/** Paleta única que recibe el shader: camisetas, pantalones, piel, pelo y complementos, uno detrás de otro. */
export const PALETTE = [...SHIRTS, ...PANTS, ...SKIN, ...HAIR, ...ACC];
export const PAL_OFF = { shirt: 0, pants: SHIRTS.length, skin: SHIRTS.length + PANTS.length, hair: SHIRTS.length + PANTS.length + SKIN.length, acc: SHIRTS.length + PANTS.length + SKIN.length + HAIR.length };

/** Índices en PALETTE de cada color del peatón. */
export interface Look {
  shirt: number; pants: number; skin: number; hair: number; acc: number;
  flags: number;
  /** escala del cuerpo: ancho, alto, fondo */
  scale: [number, number, number];
  /** multiplicador de la velocidad de paseo */
  speed: number;
  child: boolean;
}

const pickI = (n: number): number => Math.floor(Math.random() * n);

/** Un aspecto al azar: adulto, niño o mayor, con ropa, pelo y complementos distintos. */
export function randomLook(): Look {
  const r = Math.random();
  const child = r < 0.09, elder = !child && r < 0.22;
  let flags = 0;
  const set = (bit: number, p: number) => { if (Math.random() < p) flags |= 1 << bit; };
  set(F.LONG_SLEEVE, 0.45); set(F.SHORTS, child ? 0.5 : 0.22); set(F.LONG_HAIR, child ? 0.3 : 0.28); set(F.GLASSES, 0.12);
  set(F.CAP, child ? 0.25 : 0.1); set(F.JACKET, 0.25); set(F.BEARD, child ? 0 : 0.14);
  set(F.SNEAKERS, child ? 0.6 : 0.38); set(F.SCARF, child ? 0.1 : 0.07);
  if (flags & (1 << F.LONG_HAIR)) { /* melena suelta */ } else { set(F.BUN, child ? 0 : 0.14); if (!child) set(F.BALD, elder ? 0.22 : 0.05); }
  if (!(flags & (1 << F.CAP)) && !(flags & (1 << F.BALD))) set(F.BEANIE, child ? 0.1 : 0.06);
  if (!(flags & (1 << F.SHORTS))) set(F.SKIRT, child ? 0.1 : 0.09);
  if (flags & (1 << F.SKIRT)) flags &= ~(1 << F.BEARD);
  { const t = Math.random(); if (t < 0.13) flags |= 1 << F.STRIPES; else if (t < 0.22) flags |= 1 << F.PLAID; }   // camiseta de rayas o de cuadros
  const bag = Math.random();
  if (bag < (child ? 0.45 : 0.14)) flags |= 1 << F.BACKPACK; else if (bag < 0.28) flags |= 1 << F.BAG;
  if (!child && !elder && Math.random() < 0.14) flags |= 1 << F.PHONE;
  if (child) flags |= 1 << F.CHILD;
  const hair = PAL_OFF.hair + (elder && Math.random() < 0.8 ? HAIR.length - 1 : pickI(HAIR.length - 1));
  const h = child ? 0.62 + Math.random() * 0.16 : elder ? 0.93 + Math.random() * 0.07 : 0.94 + Math.random() * 0.14;
  const w = child ? 0.86 : 0.88 + Math.random() * 0.3;
  return {
    shirt: PAL_OFF.shirt + pickI(SHIRTS.length), pants: PAL_OFF.pants + pickI(PANTS.length), skin: PAL_OFF.skin + pickI(SKIN.length), hair, acc: PAL_OFF.acc + pickI(ACC.length), flags,
    scale: [w * (child ? h / 0.9 : 1), h, 0.94 + Math.random() * 0.18], speed: child ? 1.05 : elder ? 0.68 : 0.9 + Math.random() * 0.3, child,
  };
}

/** Bañista: torso y piernas al aire, bañador de color vivo (el color del complemento), sin chaqueta ni mochila. Si `lying`, tumbado boca arriba. */
export function beachLook(lying: boolean): Look {
  const l = randomLook();
  l.flags &= ~((1 << F.LONG_SLEEVE) | (1 << F.SHORTS) | (1 << F.SKIRT) | (1 << F.JACKET) | (1 << F.BACKPACK) | (1 << F.BAG) | (1 << F.PHONE) | (1 << F.CHILD) | (1 << F.BEARD));
  l.flags |= 1 << F.SWIM;
  if (lying) l.flags |= 1 << F.LYING;
  if (Math.random() < 0.25) l.flags |= 1 << F.HAT; else if (Math.random() < 0.3) l.flags |= 1 << F.CAP;
  if (Math.random() < 0.4) l.flags |= 1 << F.GLASSES;
  l.acc = PAL_OFF.acc + pickI(ACC.length);
  l.child = false; l.speed = 0; l.scale = [0.92 + Math.random() * 0.2, 0.95 + Math.random() * 0.12, 1];
  return l;
}

/** Turista: ropa clara y corta, gafas, gorra o sombrero de paja, mochila y a menudo maleta de ruedas. */
export function touristLook(): Look {
  const l = randomLook();
  l.flags &= ~((1 << F.JACKET) | (1 << F.LONG_SLEEVE) | (1 << F.BAG));
  l.flags |= 1 << F.GLASSES;
  if (Math.random() < 0.7) l.flags |= 1 << F.SHORTS;
  if (Math.random() < 0.4) l.flags |= 1 << F.HAT; else if (Math.random() < 0.5) l.flags |= 1 << F.CAP;
  if (Math.random() < 0.45) l.flags |= 1 << F.TROLLEY; else if (Math.random() < 0.6) l.flags |= 1 << F.BACKPACK;
  l.shirt = PAL_OFF.shirt + [0, 7, 8, 11, 3, 4, 9][pickI(7)];
  return l;
}

/** Atributos por vértice (empaquetados en dos vec3 para no pasar de los 16 que admite el hardware):
 *  aMeta = (parte de color, puerta del complemento, tipo de miembro) · aMeta2 = (lado del miembro, pivote, cabeza). */
function part(g: THREE.BufferGeometry, c: number, o: { part?: number; gate?: number; kind?: number; limb?: number; pivot?: number; head?: number }): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  ng.deleteAttribute('uv');
  const n = ng.attributes.position.count;
  const col = new Float32Array(n * 3), m1 = new Float32Array(n * 3), m2 = new Float32Array(n * 3);
  const k = new THREE.Color(c);
  for (let i = 0; i < n; i++) {
    col[i * 3] = k.r; col[i * 3 + 1] = k.g; col[i * 3 + 2] = k.b;
    m1[i * 3] = o.part ?? 0; m1[i * 3 + 1] = o.gate ?? 0; m1[i * 3 + 2] = o.kind ?? 0;
    m2[i * 3] = o.limb ?? 0; m2[i * 3 + 1] = o.pivot ?? 0; m2[i * 3 + 2] = o.head ?? 0;
  }
  ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ng.setAttribute('aMeta', new THREE.BufferAttribute(m1, 3));
  ng.setAttribute('aMeta2', new THREE.BufferAttribute(m2, 3));
  return ng;
}

// aPart: 0 color fijo · 1 camiseta · 2 pantalón · 3 pierna baja (pantalón o piel si lleva shorts) · 4 pelo · 5 piel · 6 complemento · 7 antebrazo (manga o piel)
// aKind: 0 cuerpo · 1 brazo · 2 pierna · 3 pierna baja · 4 antebrazo        aGate: 0 siempre, n = solo si el bit (n-1) del peatón está activo
export function buildPedGeometry(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const HIP = 0.9, KNEE = 0.5, SHOULDER = 1.46, ELBOW = 1.2;
  for (const [x, limb] of [[-0.1, 1], [0.1, -1]] as [number, number][]) {
    P.push(part(new THREE.CylinderGeometry(0.095, 0.075, 0.42, 14).translate(x, 0.71, 0), 0, { part: 2, kind: 2, limb, pivot: HIP }));                    // muslo
    P.push(part(new THREE.CylinderGeometry(0.07, 0.055, 0.42, 14).translate(x, 0.29, 0), 0, { part: 3, kind: 3, limb, pivot: HIP }));                    // pantorrilla
    P.push(part(new THREE.SphereGeometry(0.06, 12, 9).scale(0.95, 0.68, 2.15).translate(x, 0.04, 0.05), 0x1b1b1d, { part: 8, kind: 3, limb, pivot: HIP }));                      // zapato (zapatilla blanca u oscuro según el peatón)
  }
  const torsoProf = [[0.15, 0.92], [0.148, 1.0], [0.142, 1.07], [0.148, 1.15], [0.162, 1.26], [0.168, 1.35], [0.162, 1.43], [0.135, 1.49], [0.07, 1.53], [0.001, 1.54]].map(([r, y]) => new THREE.Vector2(r, y));
  P.push(part(new THREE.LatheGeometry(torsoProf, 22).scale(1, 1, 0.64), 0, { part: 1 }));                                                                      // torso torneado: pecho, cintura y caída de hombros
  P.push(part(new THREE.CylinderGeometry(0.162, 0.175, 0.22, 18).scale(1, 1, 0.66).translate(0, 0.96, 0), 0, { part: 2 }));                                // cadera
  P.push(part(new THREE.CylinderGeometry(0.172, 0.19, 0.24, 18).scale(1, 1, 0.68).translate(0, 1.0, 0), 0x2a2a30, { part: 1, gate: F.JACKET + 1 }));   // bajo de la chaqueta
  for (const [x, limb] of [[-0.225, -1], [0.225, 1]] as [number, number][]) {
    P.push(part(new THREE.CylinderGeometry(0.052, 0.045, 0.3, 12).translate(x, 1.31, 0), 0, { part: 1, kind: 1, limb, pivot: SHOULDER }));                 // brazo
    P.push(part(new THREE.CylinderGeometry(0.046, 0.04, 0.27, 12).translate(x, 1.06, 0), 0, { part: 7, kind: 4, limb, pivot: SHOULDER }));               // antebrazo
    const H = { part: 5, kind: 4, limb, pivot: SHOULDER };
    P.push(part(new THREE.CylinderGeometry(0.04, 0.036, 0.05, 10).translate(x, 0.93, 0), 0, H));                                                                              // muñeca
    P.push(part(new THREE.SphereGeometry(0.05, 12, 9).scale(0.5, 1.0, 0.95).translate(x, 0.885, 0), 0, H));                                                                   // palma (plana, con la cara hacia el muslo)
    for (let f = 0; f < 4; f++) P.push(part(new THREE.CapsuleGeometry(0.0125, 0.045 - (f === 3 ? 0.01 : 0) + (f === 1 || f === 2 ? 0.006 : 0), 3, 6).rotateX(-0.12).translate(x, 0.825, -0.033 + f * 0.022), 0, H));   // cuatro dedos ligeramente curvados
    P.push(part(new THREE.CapsuleGeometry(0.0135, 0.035, 3, 6).rotateX(0.7).translate(x - limb * 0.018, 0.865, 0.05), 0, H));                                                 // pulgar
  }
  for (const [x, limb] of [[-0.21, -1], [0.21, 1]] as [number, number][])
    P.push(part(new THREE.SphereGeometry(0.06, 12, 9).scale(1, 0.9, 0.95).translate(x, 1.45, 0), 0, { part: 1, kind: 1, limb, pivot: SHOULDER }));                              // hombro: tapa la junta entre torso y brazo
  P.push(part(new THREE.BoxGeometry(0.06, 0.12, 0.02).translate(0.225, 0.95, 0.07), 0x15171b, { kind: 4, limb: 1, pivot: SHOULDER, gate: F.PHONE + 1 }));  // móvil
  // faldas
  P.push(part(new THREE.CylinderGeometry(0.19, 0.27, 0.36, 12).translate(0, 0.72, 0), 0, { part: 2, gate: F.SKIRT + 1 }));
  // cabeza y cuello
  P.push(part(new THREE.CylinderGeometry(0.052, 0.062, 0.14, 14).scale(1, 1, 0.95).translate(0, 1.555, 0), 0, { part: 5, head: 1 }));                    // cuello más ancho y largo
  P.push(part(new THREE.CylinderGeometry(0.075, 0.165, 0.08, 16).scale(1, 1, 0.62).translate(0, 1.5, 0), 0, { part: 1 }));                                       // trapecios: la línea del cuello baja hacia los hombros
  P.push(part(new THREE.SphereGeometry(0.014, 8, 6).translate(0, 1.55, 0.05), 0, { part: 5, head: 1 }));                                                    // nuez / bulto del cuello
  P.push(part(new THREE.SphereGeometry(0.112, 24, 16).scale(0.95, 1.18, 1.05).translate(0, 1.67, 0), 0, { part: 5, head: 1 }));
  P.push(part(new THREE.SphereGeometry(0.02, 8, 6).translate(0, 1.66, 0.12), 0, { part: 5, head: 1 }));                                                   // nariz
  for (const sx of [-1, 1]) {
    P.push(part(new THREE.SphereGeometry(0.016, 8, 6).scale(1, 1.15, 0.6).translate(sx * 0.042, 1.688, 0.104), 0x14100d, { head: 1 }));                       // ojo
    P.push(part(new THREE.BoxGeometry(0.044, 0.008, 0.012).translate(sx * 0.044, 1.715, 0.1), 0x2b2118, { head: 1 }));                                       // ceja
    P.push(part(new THREE.SphereGeometry(0.026, 8, 6).scale(0.5, 1, 0.8).translate(sx * 0.108, 1.665, 0), 0, { part: 5, head: 1 }));                           // oreja
  }
  P.push(part(new THREE.BoxGeometry(0.04, 0.007, 0.01).translate(0, 1.627, 0.111), 0x7a3b3b, { head: 1 }));                                                     // boca
  P.push(part(new THREE.SphereGeometry(0.119, 24, 11, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(1, 1.14, 1.075).translate(0, 1.69, -0.02), 0, { part: 4, head: 1 })); // pelo corto: línea del pelo alta, la cara queda a la vista
  P.push(part(new THREE.BoxGeometry(0.2, 0.26, 0.09).translate(0, 1.6, -0.1), 0, { part: 4, head: 1, gate: F.LONG_HAIR + 1 }));                          // pelo largo
  P.push(part(new THREE.SphereGeometry(0.068, 8, 6).translate(0, 1.745, -0.125), 0, { part: 4, head: 1, gate: F.BUN + 1 }));                              // moño
  P.push(part(new THREE.SphereGeometry(0.122, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.95, 1.08).translate(0, 1.69, -0.008), 0, { part: 6, head: 1, gate: F.BEANIE + 1 }));   // gorro de lana
  P.push(part(new THREE.CylinderGeometry(0.075, 0.082, 0.075, 8).translate(0, 1.5, 0), 0, { part: 6, head: 1, gate: F.SCARF + 1 }));                       // bufanda
  P.push(part(new THREE.BoxGeometry(0.2, 0.05, 0.03).translate(0, 1.685, 0.1), 0x0d0d10, { head: 1, gate: F.GLASSES + 1 }));                            // gafas de sol
  P.push(part(new THREE.SphereGeometry(0.09, 8, 6, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.45).scale(1.2, 1, 1).translate(0, 1.6, 0.06), 0, { part: 4, head: 1, gate: F.BEARD + 1 }));   // barba
  P.push(part(new THREE.SphereGeometry(0.125, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.9, 1.1).translate(0, 1.71, -0.005), 0, { part: 6, head: 1, gate: F.CAP + 1 }));   // gorra
  P.push(part(new THREE.BoxGeometry(0.17, 0.014, 0.1).translate(0, 1.72, 0.13), 0, { part: 6, head: 1, gate: F.CAP + 1 }));
  // sombrero de paja y maleta de ruedas
  P.push(part(new THREE.CylinderGeometry(0.235, 0.235, 0.012, 14).translate(0, 1.745, 0), 0xd9bf7a, { head: 1, gate: F.HAT + 1 }));
  P.push(part(new THREE.CylinderGeometry(0.118, 0.125, 0.085, 12).translate(0, 1.79, 0), 0xc9ad62, { head: 1, gate: F.HAT + 1 }));
  P.push(part(new THREE.BoxGeometry(0.24, 0.42, 0.16).translate(0.37, 0.27, 0.1), 0, { part: 6, gate: F.TROLLEY + 1 }));
  P.push(part(new THREE.BoxGeometry(0.02, 0.42, 0.02).translate(0.37, 0.66, 0.1), 0x1b1b1d, { gate: F.TROLLEY + 1 }));
  P.push(part(new THREE.BoxGeometry(0.12, 0.02, 0.02).translate(0.37, 0.88, 0.05), 0x1b1b1d, { gate: F.TROLLEY + 1 }));
  // complementos
  P.push(part(new THREE.BoxGeometry(0.26, 0.36, 0.13).translate(0, 1.22, -0.15), 0, { part: 6, gate: F.BACKPACK + 1 }));
  P.push(part(new THREE.BoxGeometry(0.22, 0.17, 0.08).translate(0.27, 0.98, 0.0), 0, { part: 6, gate: F.BAG + 1 }));
  P.push(part(new THREE.BoxGeometry(0.02, 0.5, 0.02).translate(0.2, 1.22, 0.0).rotateZ(-0.35), 0x1b1b1d, { gate: F.BAG + 1 }));
  const g = mergeGeometries(P, false)!;
  // cabeza algo más pequeña (≈1/7,5 de la altura, antes ≈1/6,9): se escala todo lo marcado como cabeza desde la base del cuello
  const pos = g.attributes.position as THREE.BufferAttribute, hd = g.attributes.aMeta2 as THREE.BufferAttribute, HS = 0.92, NY = 1.5;
  for (let i = 0; i < pos.count; i++) if (hd.getZ(i) > 0.5) pos.setXYZ(i, pos.getX(i) * HS, NY + (pos.getY(i) - NY) * HS, pos.getZ(i) * HS);
  return g;
}

/** Shader de vértices: colores por paleta, complementos con puerta, animación de paso (brazos, rodillas, cadera, cabeza) y escala de la cabeza en niños. */
export function patchPedMaterial(mat: THREE.MeshStandardMaterial, timeU: { value: number }) {
  const pal = PALETTE.map((h) => new THREE.Color(h));
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeU;
    sh.uniforms.uPal = { value: pal };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vLoc; flat varying vec3 vInfo;
        float fbt(float f, float b) { return mod(floor(f / exp2(b) + 0.5), 2.0); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float pt = vInfo.x, fl = vInfo.y;
          bool shirt = (pt > 0.5 && pt < 1.5) || (pt > 6.5 && pt < 7.5 && fbt(fl, 0.0) > 0.5);
          bool pants = pt > 1.5 && pt < 3.5;
          if (shirt || pants) {
            float wv = fract(sin(dot(floor(vLoc * 64.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            diffuseColor.rgb *= 0.95 + 0.09 * wv;                                                          // trama de la tela: la ropa deja de verse de plástico liso
          }
          if (shirt) {
            if (fbt(fl, 22.0) > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92), 0.7 * step(0.5, fract(vLoc.y * 13.0)));   // rayas horizontales
            if (fbt(fl, 23.0) > 0.5) {                                                                      // cuadros
              float sv = step(0.5, fract(atan(vLoc.x, vLoc.z) * 3.4)), sh2 = step(0.5, fract(vLoc.y * 9.0));
              diffuseColor.rgb *= 1.0 - 0.3 * sv - 0.3 * sh2 + 0.12 * sv * sh2;
            }
            if (pt < 1.5 && vLoc.y > 1.452 && abs(vLoc.x) < 0.2) diffuseColor.rgb *= 0.78;                  // cuello de la camiseta
            if (pt < 1.5 && vLoc.z > 0.0 && vLoc.y > 0.9 && vLoc.y < 1.5 && abs(vLoc.x) < 0.011) diffuseColor.rgb *= fbt(fl, 10.0) > 0.5 ? 0.35 : 0.72;   // cremallera (chaqueta) o tapeta (camisa)
          }
          if (pt > 1.5 && pt < 2.5 && vLoc.y > 0.972 && vLoc.y < 1.018) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.07, 0.05), 0.85);   // cinturón
          if (pt > 1.5 && pt < 3.5 && vLoc.y < 0.1) diffuseColor.rgb *= 1.12;                                                              // bajo del pantalón
        }`);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aMeta; attribute vec3 aMeta2; attribute vec4 aLook; attribute vec4 aMisc;
        varying vec3 vLoc; flat varying vec3 vInfo;
        uniform float uTime; uniform vec3 uPal[${PALETTE.length}];
        float fbit(float f, float b) { return mod(floor(f / exp2(b)), 2.0); }
        void rotX(inout vec3 p, float piv, float a) { float c = cos(a), s = sin(a); float yy = p.y - piv; float nz = p.z * c + yy * s; p.y = piv + yy * c - p.z * s; p.z = nz; }`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        float aPart = aMeta.x, aGate = aMeta.y, aKind = aMeta.z, aLimb = aMeta2.x, aPivot = aMeta2.y, aHead = aMeta2.z;
        float aFlags = aMisc.y, aPhase = aMisc.z, aSpd = aMisc.w;
        vLoc = position; vInfo = vec3(aPart, aMisc.y, aKind);
        vec3 cShirt = uPal[int(aLook.x)], cPants = uPal[int(aLook.y)], cSkin = uPal[int(aLook.z)], cHair = uPal[int(aLook.w)], cAcc = uPal[int(aMisc.x)];
        bool swim = fbit(aFlags, 13.0) > 0.5;
        if (aPart > 7.5) vColor.xyz = swim ? cSkin : fbit(aFlags, 19.0) > 0.5 ? vec3(0.78, 0.78, 0.8) : vec3(0.03, 0.03, 0.035);
        else if (aPart > 6.5) vColor.xyz = fbit(aFlags, 0.0) > 0.5 && !swim ? cShirt : cSkin;
        else if (aPart > 5.5) vColor.xyz = cAcc;
        else if (aPart > 4.5) vColor.xyz = cSkin;
        else if (aPart > 3.5) vColor.xyz = cHair;
        else if (aPart > 2.5) vColor.xyz = fbit(aFlags, 1.0) > 0.5 || swim ? cSkin : cPants;
        else if (aPart > 1.5) vColor.xyz = swim ? cAcc * 1.5 : cPants;
        else if (aPart > 0.5) vColor.xyz = swim ? cSkin : cShirt;
        if (swim && aKind > 2.5 && aKind < 3.5) vColor.xyz = cSkin;                                  // descalzos en la playa`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (aGate > 0.5 && fbit(aFlags, aGate - 1.0) < 0.5) transformed = vec3(0.0);
        if (aGate < 0.5 && aPart > 3.5 && aPart < 4.5 && aHead > 0.5 && fbit(aFlags, 18.0) > 0.5) transformed = vec3(0.0);               // calvo: sin pelo corto
        float ph = uTime * 7.0 * aSpd + aPhase;
        float amp = min(aSpd, 1.0);
        float sw = sin(ph) * 0.62 * aLimb * amp;
        float stride = abs(sin(ph)) * 0.62 * amp, bob = 0.01 * stride - 0.4 * (1.0 - cos(stride));      // con las piernas abiertas la cadera baja: siempre hay un pie en el suelo
        bool phone = fbit(aFlags, 9.0) > 0.5 && aLimb > 0.5;
        bool seated = fbit(aFlags, 12.0) > 0.5;                       // sentado en una terraza: piernas dobladas, brazos adelante, sin andar
        if (seated) { sw = 0.0; bob = 0.0; phone = true; }
        if (aHead > 0.5 && fbit(aFlags, 8.0) > 0.5) transformed = vec3(0.0, 1.55, 0.0) + (transformed - vec3(0.0, 1.55, 0.0)) * 1.28;
        if (aKind > 2.5 && aKind < 3.5) rotX(transformed, 0.5, seated ? 1.45 : max(0.0, -sw) * 1.25);               // rodilla: se dobla al adelantar la pierna
        if (aKind > 3.5) rotX(transformed, 1.18, phone ? -1.25 : -max(0.0, -sw) * 0.8 - 0.12 * amp - 0.2);   // codo
        if (aKind > 0.5 && aKind < 1.5 || aKind > 3.5) rotX(transformed, aPivot, phone ? -0.5 : sw * 0.6);  // hombro: los brazos se balancean menos que las piernas
        else if (aKind > 1.5) rotX(transformed, aPivot, seated ? -1.45 : sw);                            // cadera
        transformed.y += bob - (seated ? 0.46 : 0.0);
        if (fbit(aFlags, 14.0) > 0.5) { rotX(transformed, 0.0, -1.5708); transformed.y += 0.17; }   // tumbado boca arriba (cabeza hacia -z)`);
  };
}
