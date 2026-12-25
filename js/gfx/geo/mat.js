// Matériaux du décor : adaptateur vers toon()/pbr() et effets de shader propres à la géométrie (vent sur les
// sommets, continuité des niveaux de détail), enchaînés à un onBeforeCompile existant.
import * as THREE from 'three';
import { toon } from '../../toon.js';
import { G } from '../shared.js';
import { T } from '../tier.js';

// Champs du contrat que seul js/gfx/materials/index.js comprend : three avertit s'il les reçoit directement.
const CONTRACT = ['layer', 'layer2', 'blend', 'uvScale', 'mapping', 'lightmap', 'instanceGI', 'probe', 'foliage', 'translucency', 'wear', 'dirt', 'emissiveK', 'clearcoat', 'anisotropy', 'sheen', 'iridescence'];
let pbr = null;
// Vrai dès que toon() est devenu un raccourci vers pbr (lot MAT fusionné).
export function hasPBR() {
  if (pbr === null) { const m = toon(); pbr = !!m.isMeshStandardMaterial; m.dispose(); }
  return pbr;
}
// Champs supplémentaires pour rockMaterial / facadeMaterial : tels quels avec pbr, réduits aux champs three sinon.
export function contract(params) {
  if (hasPBR()) return params;
  const p = { ...params };
  for (const k of CONTRACT) delete p[k];
  return p;
}
export function geoMat(params) {
  return hasPBR() ? toon(params) : new THREE.MeshStandardMaterial(contract({ roughness: 0.92, ...params }));
}

// Enchaîne une modification de shader sans écraser celles déjà posées ; `key` identifie le programme GPU.
export function chain(mat, key, fn) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  const base = prevKey ? prevKey.call(mat) : '';
  mat.onBeforeCompile = function (shader, renderer) { if (prev) prev.call(this, shader, renderer); fn(shader); };
  mat.customProgramCacheKey = () => base + '|' + key;
  return mat;
}

// Origine monde et échelle verticale d'une instance (ou de l'objet), communes à tous les effets ci-dessous.
export const INSTANCE_GLSL = `
  #ifdef USE_INSTANCING
    vec3 geoO = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
    float geoS = length(instanceMatrix[1].xyz);
    mat3 geoR = mat3(instanceMatrix);
  #else
    vec3 geoO = modelMatrix[3].xyz; float geoS = 1.0; mat3 geoR = mat3(1.0);
  #endif
`;

// Vent dans la végétation (équivalent de Pivot Painter : la hiérarchie tronc / branche / feuille est peinte
// dans aWind = phase de la branche, souplesse, bord) + continuité LOD 0 -> LOD 1 des cartes de feuillage
// (aCard : les cartes supprimées rétrécissent, les autres grandissent ; à la bascule les deux maillages coïncident).
export function foliageVertex(mat, { lod = null, card = false, sway = 1 } = {}) {
  return chain(mat, 'geoFol' + (card ? 'C' : ''), (sh) => {
    sh.uniforms.uTime = G.uTime; sh.uniforms.uWind = G.uWind;
    sh.uniforms.uLodD = lod || { value: 1e9 }; sh.uniforms.uSway = { value: sway };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        ${card ? 'attribute vec4 aCard; uniform float uLodD;' : ''}
        attribute vec3 aWind; uniform float uSway;
        #ifndef GEO_WIND
        #define GEO_WIND
        uniform float uTime; uniform vec4 uWind;
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          ${INSTANCE_GLSL}
          ${card ? `float lt = smoothstep(uLodD * 0.6, uLodD, distance(cameraPosition, geoO) / geoS);
          transformed += aCard.xyz * (aCard.w > 0.5 ? ${LOD_GROW.toFixed(2)} * lt : -lt);` : ''}
          float ph = dot(geoO.xz, vec2(0.071, 0.053));
          float f = 1.0 / sqrt(max(geoS, 1.0) * 0.08 + 0.4);
          float gust = 0.55 + 0.45 * sin(uTime * 0.7 - dot(geoO.xz, uWind.xy) * 0.021) + uWind.w;
          float amp = uWind.z * gust * uSway / (1.0 + geoS * 0.045);
          float h = max(transformed.y, 0.0);
          float lean = amp * h * h * (0.035 + 0.02 * sin(uTime * f * 1.3 + ph));
          float br = aWind.y * amp * 0.02 * sin(uTime * f * 2.6 + ph + aWind.x * 6.283);
          float fl = aWind.z * aWind.y * uWind.z * 0.0035 * sin(uTime * 7.0 + aWind.x * 31.0 + ph * 3.0);
          vec3 wo = vec3(uWind.x, 0.0, uWind.y) * (lean + br) + vec3(-uWind.y, 0.6, uWind.x) * (br * 0.6 + fl);
          transformed += (wo * geoR) / max(geoS, 1e-3);
        }`);
  });
}
export const LOD_GROW = 0.62;

// Normales de feuillage : les cartes portent des normales « sphériques », il ne faut pas les retourner au verso.
export function foliageMaterial(tex, { lod = null, card = false, sway = 1, ...extra } = {}) {
  const m = geoMat({
    map: tex, alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true, foliage: true, instanceGI: true, roughness: 0.95, ...extra,
  });
  m.alphaToCoverage = T.msaa > 0;
  foliageVertex(m, { lod, card, sway });
  return leafSurface(m);
}
// Surface de feuillage : normales non retournées, et pas de lustre rasant (l'auto-ombrage des feuilles l'éteint : à contre-jour
// il blanchirait tout le houppier).
export function leafSurface(m) {
  return chain(m, 'geoLeaf', (sh) => {
    if (!hasPBR()) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = 0.1;');
  });
}

// Tissu tendu ou bannière : aWind = (phase, amplitude 0..1 croissant vers le bord libre, -).
export function clothMaterial(params) {
  return chain(geoMat({ side: THREE.DoubleSide, layer: 'fabric', ...params }), 'geoCloth', (sh) => {
    sh.uniforms.uTime = G.uTime; sh.uniforms.uWind = G.uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aWind; uniform float uTime; uniform vec4 uWind;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float cw = uTime * 5.5 - aWind.y * 7.0 + aWind.x * 6.283;
        float ca = aWind.y * (0.35 + uWind.z) ;
        objectNormal = normalize(objectNormal + vec3(0.0, 0.35, 0.0) * cos(cw) * ca + objectNormal.zyx * vec3(1.0, 0.0, -1.0) * cos(cw) * ca * 0.6);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed += objectNormal * sin(cw) * ca * 0.45 + vec3(0.0, sin(cw * 0.6) * ca * 0.12, 0.0);`);
  });
}
