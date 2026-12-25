// Perspective aérienne de tous les matériaux : remplace les chunks de brouillard de three.
//  - extinction par canal de l'air pur (Rayleigh, uniforme) + brume (Mie) exponentielle en hauteur, intégrée analytiquement ;
//  - lumière diffusée = couleur du ciel à l'horizon dans l'azimut du regard (coefficients de fogModel), donc le relief
//    se fond exactement dans le ciel et le brouillard s'éclaire vers le soleil ;
//  - calcul par sommet au palier « basse », par pixel ailleurs. Aucune texture.
//
// Tout tient dans un tableau de vec4 dont les éléments sont partagés par référence : three copie les uniforms de
// ses matériaux avec slice(), qui garde les mêmes Vector4. Une écriture ici atteint donc tous les matériaux.
//   [0] extinction Rayleigh / m (rvb), distance sans brouillard      [1] extinction Mie / m, 1 / hauteur, altitude de base, -
//   [2..5] coefficients de l'horizon (rvb) ; [2].w, [3].w = direction horizontale du soleil (x, z) ; [4].w = luminance du ciel à 20 degrés / horizon
import * as THREE from 'three';
import { T } from '../tier.js';
import { fogModel, FOG_G } from './model.js';

export const uAtm = { value: Array.from({ length: 6 }, () => new THREE.Vector4()) };

// Fonctions GLSL seules, pour les shaders maison qui veulent la couleur du ciel à l'horizon ou l'atténuation.
export const fogGLSL = `
  uniform vec4 uAtm[6];
  vec3 atmHorizon(vec3 v) {
    float c = dot(v.xz, vec2(uAtm[2].w, uAtm[3].w)) / max(1e-3, length(v.xz));
    float g = 0.12 / pow(${(1 + FOG_G * FOG_G).toFixed(4)} - ${(2 * FOG_G).toFixed(4)} * c, 1.5);
    // au-dessus de l'horizon (tours, sommets) la couche traversée s'assombrit comme le ciel
    return mix(1.0, uAtm[4].w, smoothstep(0.02, 0.4, v.y)) * max(vec3(0.0), uAtm[2].rgb + c * (uAtm[3].rgb + c * uAtm[4].rgb) + g * uAtm[5].rgb);
  }
  // rel = position monde relative à la caméra ; renvoie la transmittance et la lumière diffusée.
  void atmFog(vec3 rel, float camY, out vec3 trans, out vec3 scat) {
    float L = length(rel), t = max(0.0, L - uAtm[0].w);
    float k = clamp(rel.y * uAtm[1].y, -40.0, 40.0);
    float hf = exp(clamp((uAtm[1].z - camY) * uAtm[1].y, -20.0, 1.5)) * (abs(k) > 0.001 ? (1.0 - exp(-k)) / k : 1.0);
    trans = exp(-t * (uAtm[0].rgb + uAtm[1].x * min(hf, 12.0)));
    scat = atmHorizon(rel / max(L, 1e-3)) * (1.0 - trans);
  }`;

const REL = '( vFogRel )';
const CHUNKS = {
  pixel: {
    pv: '#ifdef USE_FOG\n varying vec3 vFogRel;\n#endif',
    v: '#ifdef USE_FOG\n vFogRel = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;\n#endif',
    pf: '#ifdef USE_FOG\n varying vec3 vFogRel;\n' + fogGLSL + '\n#endif',
    f: `vec3 atmT, atmS; atmFog( ${REL}, cameraPosition.y, atmT, atmS ); gl_FragColor.rgb = gl_FragColor.rgb * atmT + atmS;`,
  },
  vertex: {
    pv: '#ifdef USE_FOG\n varying mediump vec3 vAtmT; varying mediump vec3 vAtmS;\n' + fogGLSL + '\n#endif',
    v: '#ifdef USE_FOG\n atmFog( transpose( mat3( viewMatrix ) ) * mvPosition.xyz, cameraPosition.y, vAtmT, vAtmS );\n#endif',
    pf: '#ifdef USE_FOG\n varying mediump vec3 vAtmT; varying mediump vec3 vAtmS;\n#endif',
    f: 'gl_FragColor.rgb = gl_FragColor.rgb * vAtmT + vAtmS;',
  },
};

const OPAQUE = THREE.ShaderChunk.opaque_fragment;

// À appeler avant de compiler les matériaux d'un circuit (le palier peut avoir changé).
// Le mélange se fait en linéaire, avant le tone mapping : il est donc greffé sur opaque_fragment. fog_fragment
// (placé par three après la conversion de couleur) ne sert plus qu'aux shaders qui n'incluent pas opaque_fragment :
// ils doivent l'inclure AVANT tonemapping_fragment.
export function installFog() {
  const c = CHUNKS[T.name === 'basse' ? 'vertex' : 'pixel'], S = THREE.ShaderChunk;
  S.fog_pars_vertex = c.pv; S.fog_vertex = c.v; S.fog_pars_fragment = c.pf;
  S.opaque_fragment = `${OPAQUE}\n#ifdef USE_FOG\n #define ATM_DONE\n { ${c.f} }\n#endif`;
  S.fog_fragment = `#if defined( USE_FOG ) && !defined( ATM_DONE )\n { ${c.f} }\n#endif`;
}
for (const lib of [...Object.values(THREE.ShaderLib), { uniforms: THREE.UniformsLib.fog }]) if (lib.uniforms.fogColor) lib.uniforms.uAtm = uAtm;
installFog();

// Deux milieux : l'air libre, et le milieu fermé où se trouve la caméra (tunnel, tunnel noyé). setFogMedium(k) passe de l'un à l'autre.
const open = uAtm.value.map((v) => v.clone()), closed = uAtm.value.map((v) => v.clone());

export function setFogTheme(theme, baseY, underwater, murk = null) {
  const m = fogModel(theme);
  open[0].set(m.betaR[0], m.betaR[1], m.betaR[2], m.near);
  open[1].set(m.betaM, 1 / m.height, baseY, 0);
  m.coef.forEach((c, i) => open[2 + i].set(c[0], c[1], c[2], 0));
  open[2].w = m.sunH[0]; open[3].w = m.sunH[1]; open[4].w = m.fall;
  closed.forEach((v, i) => v.copy(open[i]));
  if (underwater) {
    // eau : absorption forte du rouge, diffusion bleu-vert homogène
    const c = new THREE.Color(underwater), k = Math.max(c.r, c.g, c.b);
    closed[0].set(0.011, 0.0042, 0.0034, 6); closed[1].set(0.0016, 1e-5, 0, 0);
    closed[2].set(c.r / k * 0.1, c.g / k * 0.3, c.b / k * 0.34, open[2].w);
    if (murk) { closed[0].multiplyScalar(murk.dense).w = murk.near; closed[1].x *= murk.dense; for (const k of ['x', 'y', 'z']) closed[2][k] *= murk.light; } // grands fonds
    for (const i of [3, 4, 5]) closed[i].set(0, 0, 0, i === 4 ? 1 : closed[i].w);
  } else closed[0].w = 260;  // dans un tunnel, l'air proche est limpide : seul l'extérieur vu par la sortie garde sa brume
  setFogMedium(0);
}

export function setFogMedium(k) {
  for (let i = 0; i < 6; i++) uAtm.value[i].lerpVectors(open[i], closed[i], k);
}
