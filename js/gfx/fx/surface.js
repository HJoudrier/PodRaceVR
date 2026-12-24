// État de surface des glisseurs, des pilotes et des machines : un matériau PBR (toon() -> pbr() du lot MAT) complété, juste avant le
// calcul de la lumière, par la planche de détails partagée et par l'attribut aSurf (rugosité, métal, émission, usure d'arête).
import * as THREE from 'three';
import { toon } from '../../toon.js';
import { T } from '../tier.js';

const flat = (r, g, b) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.needsUpdate = true; return t; };
// Valeurs neutres jusqu'à la fin du chargement ; les objets { value } sont partagés par tous les matériaux.
const SHEET = { tPodAlb: { value: flat(128, 128, 128) }, tPodNrm: { value: flat(128, 128, 128) }, tPodOrm: { value: flat(255, 128, 0) } };
let asked = 0;

// Charge une image de assets/fx, réduite selon le palier (T.texSize), sans correction de couleur.
export function loadFx(name, maxW, done) {
  const im = new Image();
  im.onload = () => {
    let src = im;
    if (im.width > maxW) {
      src = document.createElement('canvas');
      src.width = maxW; src.height = Math.round((im.height * maxW) / im.width);
      const c = src.getContext('2d', { willReadFrequently: true });
      c.imageSmoothingQuality = 'high'; c.drawImage(im, 0, 0, src.width, src.height);
    }
    done(src);
  };
  im.onerror = () => console.warn('Ressource absente : ' + name); // le rendu reste correct avec les valeurs neutres
  im.src = new URL('../../../assets/fx/' + name + '.webp', import.meta.url).href;
}

function loadSheet() {
  const size = T.texSize >= 1024 ? 2048 : 1024;
  if (asked >= size) return;
  asked = size;
  for (const [k, f] of [['tPodAlb', 'pod_albedo'], ['tPodNrm', 'pod_normal'], ['tPodOrm', 'pod_orm']]) {
    if (k === 'tPodNrm' && !T.normalMaps) continue;
    loadFx(f, size, (src) => {
      const t = new THREE.Texture(src);
      t.wrapS = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = T.aniso; t.needsUpdate = true;
      SHEET[k].value.dispose(); SHEET[k].value = t;
    });
  }
}

const VERT = `
attribute vec4 aSurf;
varying vec4 vSurf;
varying vec2 vTrim;`;
const FRAG = `
varying vec4 vSurf;
varying vec2 vTrim;
uniform sampler2D tPodAlb;
uniform sampler2D tPodOrm;
uniform float uHeat;
#ifdef POD_NORMAL
uniform sampler2D tPodNrm;
#endif`;
// aSurf.z < 0,5 : émission de la couleur du sommet ; > 0,5 : métal porté au rouge, piloté par uHeat (régime du réacteur).
const APPLY = `
  vec3 podAlb = texture2D(tPodAlb, vTrim).rgb * 2.0;
  vec3 podOrm = texture2D(tPodOrm, vTrim).rgb;
  float podChip = podOrm.b;
  #ifdef POD_NORMAL
    vec3 podN = texture2D(tPodNrm, vTrim).rgb;
    podChip = max(podChip, smoothstep(0.62, 0.72, vSurf.w * (0.30 + 0.75 * podN.b)));
    podN.xy = (podN.xy * 2.0 - 1.0) * 1.15;
    vec3 podQ0 = dFdx(-vViewPosition), podQ1 = dFdy(-vViewPosition);
    vec2 podS0 = dFdx(vTrim), podS1 = dFdy(vTrim);
    vec3 podA = cross(podQ1, normal), podB = cross(normal, podQ0);
    vec3 podT = podA * podS0.x + podB * podS1.x, podU = podA * podS0.y + podB * podS1.y;
    float podD = max(dot(podT, podT), dot(podU, podU));
    if (podD > 0.0) normal = normalize((podT * podN.x + podU * podN.y) * inversesqrt(podD) + normal * sqrt(max(0.0, 1.0 - dot(podN.xy, podN.xy))));
  #endif
  podChip *= 1.0 - vSurf.y;
  diffuseColor.rgb = mix(diffuseColor.rgb * podAlb, vec3(0.36, 0.34, 0.32), podChip) * mix(1.0, podOrm.r, 0.85);
  roughnessFactor = mix(clamp(vSurf.x * podOrm.g * 2.0, 0.07, 1.0), 0.42, podChip);
  metalnessFactor = max(vSurf.y, podChip * 0.9);
  float podHeat = max(0.0, vSurf.z * 2.0 - 1.0) * uHeat * vColor.r * (0.6 + 0.4 * podOrm.r);     // plus froid vers les lèvres (couleur du sommet)
  totalEmissiveRadiance += vSurf.z < 0.5 ? diffuseColor.rgb * vSurf.z * 24.0 : vec3(2.6, 0.85 * podHeat, 0.22 * podHeat * podHeat) * podHeat * podHeat;
  #include <lights_physical_fragment>
  #ifdef USE_CLEARCOAT
    material.clearcoat *= (1.0 - metalnessFactor) * smoothstep(0.62, 0.5, vSurf.x) * podOrm.r;
  #endif`;

// Champs du contrat que three ne connaît pas : retirés tant que toon() n'est pas le raccourci vers pbr().
const PBR_ONLY = ['layer', 'uvScale', 'mapping', 'lightmap', 'instanceGI', 'probe', 'wind', 'foliage', 'wear', 'dirt', 'emissiveK', 'sheen'];
let isPbr = null;
export function mobileMaterial(params) {
  if (isPbr === null) { const t = toon({}); isPbr = !!t.isMeshStandardMaterial; if (!t.userData.shared) t.dispose(); }
  if (isPbr) return toon(params);
  const p = { ...params };
  for (const k of PBR_ONLY) delete p[k];
  if (!p.clearcoat) { delete p.clearcoat; delete p.clearcoatRoughness; }
  return p.clearcoat ? new THREE.MeshPhysicalMaterial(p) : new THREE.MeshStandardMaterial(p);
}

// Matériau de machine : un par objet mobile (sa sonde de lumière lui est propre), mais un seul programme GPU.
export function surfaceMaterial(params = {}) {
  loadSheet();
  const m = mobileMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, probe: true, ...(T.clearcoat ? { clearcoat: 0.7, clearcoatRoughness: 0.12 } : {}), ...params });
  const heat = { value: 0 }, prev = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
  m.userData.heat = heat;
  if (T.normalMaps) m.defines = { ...m.defines, POD_NORMAL: '' };
  m.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    Object.assign(sh.uniforms, SHEET, { uHeat: heat });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + VERT).replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSurf = aSurf; vTrim = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + FRAG).replace('#include <lights_physical_fragment>', APPLY);
  };
  m.customProgramCacheKey = () => 'podsurf|' + key;
  return m;
}

// Lumière précalculée d'un objet mobile : sonde SH et visibilité du soleil, lissées dans le temps (pas de saut à l'entrée d'un tunnel).
const sh = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
export function updateProbe(mat, bake, x, y, z, k) {
  const p = mat.userData.probe;
  if (!p) return;
  const sun = bake.probe(x, y, z, sh);
  for (let i = 0; i < 4; i++) p.sh[i].lerp(sh[i], k);
  p.sun.value += (sun - p.sun.value) * k;
}
