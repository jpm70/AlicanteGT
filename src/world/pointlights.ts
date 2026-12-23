import * as THREE from 'three';

/**
 * Las luces puntuales (seis farolas y las dos de la policía), de cuatro en cuatro.
 * Three escribe en cada material una copia entera del cálculo por cada luz: ocho copias en una treintena de materiales, casi el 40 % de lo que se tarda en compilarlos al cargar.
 * Esto es la misma cuenta, con las mismas fórmulas (getPointLightInfo y RE_Direct_Physical), hecha sobre vectores de cuatro: sale lo mismo y hay mucho menos que compilar.
 * Solo para los materiales que usa el juego; con sombras de luces puntuales, terciopelo, iridiscencia… o más de ocho luces sigue el código de Three.
 */
const MAX = 8;

const PARS = /* glsl */`
#if ( NUM_POINT_LIGHTS > 0 ) && ( NUM_POINT_LIGHTS <= ${MAX} ) && ( NUM_POINT_LIGHT_SHADOWS == 0 ) && ! ( defined( USE_SHEEN ) || defined( USE_IRIDESCENCE ) || defined( USE_ANISOTROPY ) || defined( USE_DIFFUSE_ROUGHNESS ) || defined( USE_RETROREFLECTION ) )
#define POINT_QUADS
/** Lóbulo GGX por el coseno de la luz, para cuatro luces. */
vec4 ggxQuad( vec4 nl, vec4 nh, float nv, float roughness ) {
	float a2 = pow4( max( roughness, 0.045 ) );
	vec4 d = nh * nh * ( a2 - 1.0 ) + 1.0;
	return nl * ( 0.5 * RECIPROCAL_PI * a2 ) / ( d * d * max( nl * sqrt( a2 + ( 1.0 - a2 ) * nv * nv ) + nv * sqrt( a2 + ( 1.0 - a2 ) * nl * nl ), vec4( EPSILON ) ) );
}
/** Cuatro luces: p, de cada una, hacia dónde queda y su alcance; c, su color y su caída. */
void pointQuad( mat4 p, mat4 c, const in vec3 normal, const in vec3 viewDir, const in vec3 coatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	mat4 l = transpose( p );
	vec4 d = sqrt( l[ 0 ] * l[ 0 ] + l[ 1 ] * l[ 1 ] + l[ 2 ] * l[ 2 ] ), q = d / l[ 3 ];
	vec4 x = l[ 0 ] / d, y = l[ 1 ] / d, z = l[ 2 ] / d, k = saturate( 1.0 - q * q * q * q );
	vec4 fall = mix( vec4( 1.0 ), k * k, greaterThan( l[ 3 ], vec4( 0.0 ) ) ) / max( pow( d, vec4( c[ 0 ].w, c[ 1 ].w, c[ 2 ].w, c[ 3 ].w ) ), vec4( 0.01 ) );
	vec4 vl = viewDir.x * x + viewDir.y * y + viewDir.z * z, h = inversesqrt( max( 2.0 + 2.0 * vl, vec4( 1e-6 ) ) ), vh = saturate( ( 1.0 + vl ) * h );      // h: uno partido por lo que mide la suma de los dos vectores
	vec4 fresnel = exp2( ( - 5.55473 * vh - 6.98316 ) * vh ), f1 = 1.0 - fresnel;
	vec4 nl = normal.x * x + normal.y * y + normal.z * z; float nv = dot( normal, viewDir );
	vec4 nh = saturate( ( nl + nv ) * h ), w = fall * saturate( nl ), s = fall * ggxQuad( saturate( nl ), nh, saturate( nv ), material.roughness );
	reflectedLight.directDiffuse += ( ( 1.0 - material.specularColor ) * ( c * ( w * f1 ) ).rgb + ( 1.0 - material.specularF90 ) * ( c * ( w * fresnel ) ).rgb ) * BRDF_Lambert( material.diffuseContribution );
	reflectedLight.directSpecular += ( material.specularColorBlended * ( c * ( s * f1 ) ).rgb + material.specularF90 * ( c * ( s * fresnel ) ).rgb ) * material.multiScatteringCompensation;
	#ifdef USE_CLEARCOAT
		nl = coatNormal.x * x + coatNormal.y * y + coatNormal.z * z; nv = dot( coatNormal, viewDir );
		s = fall * ggxQuad( saturate( nl ), saturate( ( nl + nv ) * h ), saturate( nv ), material.clearcoatRoughness );
		clearcoatSpecularDirect += material.clearcoatF0 * ( c * ( s * f1 ) ).rgb + material.clearcoatF90 * ( c * ( s * fresnel ) ).rgb;
	#endif
}
#endif
`;

const START = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )';
/** Las luces de `from` a `from + 3`; las que no hay van apagadas. */
const quad = (from: number): string => {
  const four = (lit: (i: number) => string, none: string) => [0, 1, 2, 3].map((k) => `\n#if NUM_POINT_LIGHTS > ${from + k}\n${lit(from + k)}\n#else\n${none}\n#endif\n`).join(',');
  return `pointQuad( mat4(${four((i) => `vec4( pointLights[ ${i} ].position - geometryPosition, pointLights[ ${i} ].distance )`, 'vec4( 1.0 )')}), mat4(${four((i) => `vec4( pointLights[ ${i} ].color, pointLights[ ${i} ].decay )`, 'vec4( 0.0 )')}), geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );`;
};
const QUADS = `#ifdef POINT_QUADS\n${quad(0)}\n#if NUM_POINT_LIGHTS > 4\n${quad(4)}\n#endif\n#elif ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )`;

export interface PointChunks { begin: string; pars: string }
/** Devuelve null si Three ha cambiado y no se reconocen los trozos: entonces se queda todo como estaba. */
export function patchPointChunks({ begin, pars }: PointChunks): PointChunks | null {
  const known = ['dotNL * directLight.color', 'BRDF_Lambert( material.diffuseContribution )', '* ( 1.0 - F )', 'specularColorBlended', 'multiScatteringCompensation', 'clearcoatF90'];
  if (begin.split(START).length !== 2 || !known.every((s) => pars.includes(s))) return null;
  return { begin: begin.replace(START, QUADS), pars: pars + PARS };
}

let done: boolean | null = null;
/** Hay que llamarlo antes de compilar el primer material. */
export function installPointQuads(): boolean {
  if (done !== null) return done;
  const c = THREE.ShaderChunk as unknown as Record<string, string>, p = patchPointChunks({ begin: c.lights_fragment_begin, pars: c.lights_physical_pars_fragment });
  if (p) { c.lights_fragment_begin = p.begin; c.lights_physical_pars_fragment = p.pars; }
  return done = !!p;
}
