import * as THREE from 'three';

/**
 * Sombras lejanas: un segundo mapa de sombras del mismo sol, mucho más ancho y más tosco que el de cerca, solo con lo que no se mueve
 * (edificios, estructuras y árboles). No se dibuja en cada fotograma, sino cuando el coche se ha alejado o ha aparecido algo nuevo.
 * Es una segunda luz direccional que no ilumina: así Three reparte su mapa, su matriz y sus uniformes a todos los materiales, y basta con
 * cambiar el trozo de shader común que aplica la sombra del sol.
 * Solo se usa volando o con la cámara aérea: a pie de calle los edificios tapan lo que queda más allá del mapa de cerca (medido: cambia menos
 * del 1 % de la imagen) y así conducir no gasta ni memoria ni tiempo en ella.
 */
export const FAR_LAYER = 5;          // capa de los objetos que proyectan sombra lejana
export const FAR_TREES = 150;        // m al borde de cada grupo de árboles: más lejos no la proyectan (eran tres cuartas partes del trabajo y con la bruma no se distinguía)
const DIST = 900;                    // m de la luz al centro del cuadro: caben la ciudad y el Benacantil
const DEPTH = 1900;
const MOVE = 100;                    // m que se aleja el coche antes de redibujar
const WAIT = 0.4;                    // s entre dos redibujados mientras van apareciendo edificios
const TURN = 1 - Math.cos(0.4 * Math.PI / 180), SWEEP = 1 - Math.cos(1.5 * Math.PI / 180);   // el sol se mueve: con 0,4° se redibuja cuando toque; con 1,5° (al cambiar de ambiente), ya

/** Esquina de la rejilla de texels de la luz a la que se ajusta el centro del cuadro, para que las sombras no tiemblen al redibujar. (dx,dy,dz) es la dirección unitaria hacia el sol. */
export function snapToTexel(x: number, z: number, dx: number, dy: number, dz: number, texel: number): [number, number] {
  const rl = Math.hypot(dx, dz) || 1, hx = dx / rl, hz = dz / rl, rx = hz, rz = -hx;   // dirección horizontal de la luz y su perpendicular en el suelo
  const tc = texel / Math.max(dy, 0.2);                                                // hacia el sol, un texel abarca más suelo cuanto más baja está la luz
  const a = x * rx + z * rz, c = x * hx + z * hz;
  const ea = a - Math.floor(a / texel) * texel, ec = c - Math.floor(c / tc) * tc;
  return [x - ea * rx - ec * hx, z - ea * rz - ec * hz];
}

const PARS = /* glsl */`
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF ) && NUM_DIR_LIGHT_SHADOWS > 1
  float sunShadow() {
    DirectionalLightShadow a = directionalLightShadows[ 0 ], b = directionalLightShadows[ 1 ];
    vec4 pa = vDirectionalShadowCoord[ 0 ], pb = vDirectionalShadowCoord[ 1 ];
    vec2 ea = abs( pa.xy - 0.5 ) * 2.0;
    float k = b.shadowIntensity > 0.0 ? ( pa.z > 1.0 ? 1.0 : smoothstep( 0.84, 0.98, max( ea.x, ea.y ) ) ) : 0.0;   // 0 cerca, 1 fuera del mapa de cerca
    float s = 1.0;
    if ( k < 1.0 ) s = getShadow( directionalShadowMap[ 0 ], a.shadowMapSize, a.shadowIntensity, a.shadowBias, a.shadowRadius, pa );
    if ( k > 0.0 ) {
      vec2 eb = abs( pb.xy - 0.5 ) * 2.0;
      float f = getShadow( directionalShadowMap[ 1 ], b.shadowMapSize, b.shadowIntensity, b.shadowBias, b.shadowRadius, pb );
      s = mix( s, mix( f, 1.0, smoothstep( 0.8, 0.99, max( eb.x, eb.y ) ) ), k );                                     // se desvanece antes de llegar al borde
    }
    return s;
  }
#endif
`;
const APPLY = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
const CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

/** Cambia los trozos de shader del sol. Devuelve null si Three ha cambiado y no se reconocen: entonces se queda todo como estaba. */
export function patchSunChunk(lights: string, pars: string): { lights: string; pars: string } | null {
  const at = lights.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'), end = lights.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  if (at < 0 || end < at) return null;
  const dir = lights.slice(at, end);
  if (dir.split(APPLY).length !== 2 || dir.split(CALL).length !== 2) return null;
  const out = dir
    .replace(APPLY, `#if NUM_DIR_LIGHT_SHADOWS > 1 && defined( SHADOWMAP_TYPE_PCF )
		directLight.color *= ( directLight.visible && receiveShadow ) ? sunShadow() : 1.0;
		#else
		${APPLY}
		#endif`)
    .replace(CALL, `#if ! ( defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1 && defined( SHADOWMAP_TYPE_PCF ) && UNROLLED_LOOP_INDEX == 1 )
		${CALL}
		#endif`);
  return { lights: lights.slice(0, at) + out + lights.slice(end), pars: pars + PARS };
}

let patched: boolean | null = null;
function install(): boolean {
  if (patched !== null) return patched;
  const c = THREE.ShaderChunk as unknown as Record<string, string>, p = patchSunChunk(c.lights_fragment_begin, c.shadowmap_pars_fragment);
  if (p) { c.lights_fragment_begin = p.lights; c.shadowmap_pars_fragment = p.pars; }
  return (patched = p !== null);
}

export class FarShadow {
  readonly light = new THREE.DirectionalLight(0x000000, 0);
  private on = false;
  private dirty = true;
  private wait = 0;
  private x = Infinity;
  private z = Infinity;
  private half = 0;
  private readonly dir = new THREE.Vector3(0, 1, 0);

  /** Hay que crearla justo después de la luz del sol, y añadirla a la escena detrás de ella: el shader cuenta con ese orden. */
  static create(scene: THREE.Scene): FarShadow | null {
    if (!install()) return null;
    const f = new FarShadow();
    scene.add(f.light, f.light.target);
    return f;
  }

  private constructor() {
    const s = this.light.shadow;
    this.light.castShadow = true;                       // nunca se apaga (cambiarlo recompilaría todos los shaders): se anula con la intensidad
    s.autoUpdate = false; s.needsUpdate = false;
    s.camera.near = 1; s.camera.far = DEPTH; s.camera.layers.set(FAR_LAYER);
    s.bias = -0.9 / DEPTH;                              // 0,9 m: a esta distancia no se nota y evita manchas en suelo y fachadas
    s.intensity = 0;
  }

  /** size = píxeles del mapa, half = semilado en metros; on = false deja solo las sombras de cerca. */
  configure(on: boolean, size: number, half: number) {
    const s = this.light.shadow;
    s.mapSize.set(size, size);
    if (half !== this.half) { this.half = half; const c = s.camera; c.left = c.bottom = -half; c.right = c.top = half; c.updateProjectionMatrix(); }
    this.on = on; this.dirty = true; this.wait = 0;
    if (!on) s.intensity = 0;
  }

  /** Ha aparecido o cambiado algo que da sombra. */
  touch() { this.dirty = true; }

  /** (kx,ky,kz): dirección hacia el sol, sin normalizar. free: este fotograma no se redibuja el mapa de cerca. use: se está viendo la ciudad desde arriba. Devuelve si hay que redibujar ahora el lejano. */
  update(x: number, y: number, z: number, kx: number, ky: number, kz: number, dt: number, free: boolean, use: boolean): boolean {
    if (!this.on || !use) { if (this.light.shadow.intensity) { this.light.shadow.intensity = 0; this.dirty = true; this.wait = 0; } return false; }
    this.wait -= dt;
    const l = Math.hypot(kx, ky, kz) || 1, dx = kx / l, dy = ky / l, dz = kz / l, d = this.dir;
    const off = 1 - (d.x * dx + d.y * dy + d.z * dz), turned = off > SWEEP;
    const moved = Math.hypot(x - this.x, z - this.z) > MOVE;
    if (off < TURN && !moved && !this.dirty) return false;
    if (!turned && (this.wait > 0 || (!free && this.wait > -0.1))) return false;       // mejor en un fotograma sin el otro mapa; si no llega ninguno, se hace igual
    const s = this.light.shadow, [sx, sz] = snapToTexel(x, z, dx, dy, dz, (2 * this.half) / s.mapSize.x);
    this.light.position.set(sx + dx * DIST, y + dy * DIST, sz + dz * DIST);
    this.light.target.position.set(sx, y, sz);
    d.set(dx, dy, dz); this.x = x; this.z = z; this.dirty = false; this.wait = WAIT;
    s.needsUpdate = true; s.intensity = 1;
    return true;
  }
}
