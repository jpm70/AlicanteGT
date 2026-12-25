import * as THREE from 'three';

/** Tiempo y dirección del viento compartidos por todo el follaje (se avanza una vez por fotograma desde WorldScene). */
export const WIND = {
  uTime: { value: 0 },
  uDir: { value: new THREE.Vector2(0.82, 0.57) },      // sopla del oeste-suroeste hacia el este-noreste (xz)
};

interface WindOpts {
  /** Distancia horizontal (m, en coordenadas de la malla) a partir de la cual el balanceo es completo: la punta de las frondas o el borde de la copa. */
  ref: number;
  /** Desplazamiento máximo de las puntas (m). */
  amp: number;
  /** Vibración rápida de cada hoja (m, a lo largo de la normal). */
  flutter: number;
  /** Fuerza de la luz que atraviesa las hojas al mirar hacia el sol (0 = sin translucidez). */
  back: number;
  /** Si la translucidez solo debe afectar a las hojas exteriores (color de vértice claro), como en las copas de hoja ancha. */
  outerOnly: boolean;
}

/**
 * Da a un material de follaje instanciado balanceo con viento y luz que atraviesa las hojas a contraluz.
 *  - Viento: desplaza los vértices en el espacio del mundo, más cuanto más lejos del centro de la copa (las puntas), con ráfagas desfasadas según la posición de cada árbol.
 *  - Translucidez (aproximación rápida de Barré-Brisebois y Bouchard, usada también en slop-newyork de mrdoob, MIT): las hojas se iluminan cuando el sol queda detrás.
 */
export function applyFoliageWind(mat: THREE.MeshStandardMaterial, o: WindOpts, key: string) {
  mat.customProgramCacheKey = () => `wind-${key}`;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWTime = WIND.uTime;
    sh.uniforms.uWDir = WIND.uDir;
    sh.uniforms.uSway = { value: new THREE.Vector3(o.ref, o.amp, o.flutter) };               // fuera del texto: dos follajes que se mecen distinto comparten sombreador
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uWTime;
        uniform vec2 uWDir;
        uniform vec3 uSway;`)
      .replace('#include <project_vertex>', `
        vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        vec4 wPos = modelMatrix * mvPosition;
        {
          vec3 origin = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
          float ph = dot(origin.xz, vec2(0.173, 0.119));
          float gust = 0.6 * sin(uWTime * 1.1 + ph) + 0.4 * sin(uWTime * 2.3 + ph * 1.7);
          float k = clamp(length(position.xz) / uSway.x, 0.0, 1.0);
          float sw = gust * uSway.y * k * k;
          wPos.xz += uWDir * sw;
          wPos.y -= abs(gust) * uSway.y * 0.3 * k;
          float fl = sin(uWTime * 6.0 + dot(position, vec3(5.1, 7.3, 3.9)) + ph);
          wPos.xyz += normalize(mat3(modelMatrix) * (mat3(instanceMatrix) * objectNormal)) * fl * uSway.z * (0.4 + 0.6 * k);
        }
        mvPosition = viewMatrix * wPos;
        gl_Position = projectionMatrix * mvPosition;
      `);
    if (o.back > 0) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        #if NUM_DIR_LIGHTS > 0
        {
          vec3 Lv = normalize(directionalLights[0].direction);
          vec3 Vv = normalize(vViewPosition);
          float back = pow(clamp(dot(Vv, -normalize(Lv + normal * 0.35)), 0.0, 1.0), 3.0);
          ${o.outerOnly ? 'float outer = smoothstep(0.55, 1.05, vColor.g);' : 'float outer = 1.0;'}
          totalEmissiveRadiance += directionalLights[0].color * diffuseColor.rgb * back * outer * ${o.back.toFixed(2)};
        }
        #endif
      `);
    }
  };
}
