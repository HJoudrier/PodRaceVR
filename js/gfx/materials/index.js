// pbr(params) : LE matériau du jeu (docs/rendu/CONTRAT.md). MeshStandardMaterial, ou MeshPhysicalMaterial si vernis, sheen,
// iridescence ou anisotropie (paliers haute et ultra), avec textures en couches, éclairage précalculé et lumières de G.
// Le coût par pixel est fixé à la création par des #define déduits de T ; tous les matériaux de mêmes options partagent un programme.
import * as THREE from 'three';
import { G } from '../shared.js';
import { T } from '../tier.js';
import { shadowUniforms, shadowDefines } from '../shadows.js';
import { LAYER, requestLayer, texUniforms } from './textures.js';
import { assemble } from './shader.js';
import { classify } from './classify.js';

export { preloadTextures, texturesReady, textureStats, LAYER } from './textures.js';
export { LAYERS } from './layers.js';

const OWN = ['layer', 'layer2', 'blend', 'uvScale', 'mapping', 'normalK', 'tint', 'topBias', 'lightmap', 'instanceGI', 'probe', 'wind', 'foliage', 'translucency',
  'sss', 'sssColor', 'wear', 'dirt', 'moss', 'curvature', 'emissiveK', 'weather', 'hooks', 'auto'];
const PHYS = ['clearcoat', 'clearcoatRoughness', 'anisotropy', 'anisotropyRotation', 'sheen', 'sheenColor', 'sheenRoughness', 'iridescence', 'iridescenceIOR', 'iridescenceThicknessRange'];
const MAPPING = { uv: 1, world: 2, triplanar: 3 };
const WIND = { grass: 1, leaf: 2, tree: 3, cloth: 4 };
const METALLIC = new Set(['metal', 'metalPainted', 'metalRusty']);
const DEFAULT_LAYER2 = LAYER.sand;

// Tuile périodique (R = soleil transmis) lue avec G.uCloudShadow.
export function setCloudShadow(texture) { texUniforms.tCloudShadow.value = texture; }

// Ciel et soleil par défaut tant que SKY n'a rien écrit : ciel bleu pâle, sol clair (éclairement moyen ~1).
export function ensureSky() {
  const sh = G.uSkySH.value;
  for (const v of sh) if (v.lengthSq() > 0) return;
  sh[0].set(0.86, 1.0, 1.22); sh[1].set(0.12, 0.20, 0.36);
}

export function pbr(params = {}) {
  ensureSky();
  const std = {}, o = {};
  for (const k of Object.keys(params)) if (params[k] !== undefined) (OWN.includes(k) ? o : std)[k] = params[k];
  const physical = T.clearcoat && (std.clearcoat > 0 || std.sheen > 0 || std.iridescence > 0 || std.anisotropy > 0);
  if (!physical) for (const k of PHYS) delete std[k];

  const cheap = T.name === 'basse';
  const has = !!(o.layer || o.auto);
  if (has && o.layer && !LAYER[o.layer]) { console.warn('Couche inconnue : ' + o.layer); o.layer = 'rock'; }
  const L0 = o.layer ? requestLayer(o.layer) : LAYER.concrete, L1 = o.layer2 ? requestLayer(o.layer2) : null;
  if (std.roughness === undefined) std.roughness = has ? L0.moy.w : 0.8;
  const mat = physical ? new THREE.MeshPhysicalMaterial(std) : new THREE.MeshStandardMaterial({ metalness: 0, ...std });
  if (o.emissiveK !== undefined && o.layer !== 'lava') mat.emissiveIntensity *= o.emissiveK;

  // --- options -> #define
  const d = mat.defines;
  // sol déjà peint (map + carte d'éclairage) : une seule projection horizontale suffit au détail
  let map = has ? MAPPING[o.mapping] || (std.map && o.lightmap ? 2 : 3) : 0;
  if (map === 3 && !T.triplanar) map = 4; // plan dominant seulement : une lecture
  d.HR_MAP = map;
  d.HR_DYN = T.dynLights;
  d.HR_ENV = !T.envSpecular ? 0 : T.clearcoat ? 2 : 1;
  if (cheap) d.HR_CHEAP = '';
  if (has) {
    if (T.normalMaps) d.HR_NORMAL = '';
    if (T.normalMaps && T.detailNormals) d.HR_DETAIL = '';
    if (T.antiTile && !METALLIC.has(o.layer)) d.HR_ANTITILE = '';
    if (T.pom && !std.transparent) d.HR_POM = '';
    if (!cheap) d.HR_MACRO = '';
    if (L1) d.HR_LAYER2 = '';
    if (o.blend === 'attribute') d.HR_BLEND = '';
    if (o.layer === 'lava' && o.emissiveK !== 0) d.HR_HOTCRACK = '';
  }
  if (o.auto) d.HR_THEME = '';
  if (o.lightmap) d.HR_LM = '';
  if (o.instanceGI) d.HR_AGI = '';
  if (o.probe) d.HR_PROBE = '';
  if (WIND[o.wind]) d.HR_WIND = WIND[o.wind];
  if (o.foliage) d.HR_FOLIAGE = '';
  const sss = T.sss ? o.sss ?? (['snow', 'ice', 'crystal'].includes(o.layer) ? 0.6 : 0) : 0;
  if (sss > 0) d.HR_SSS = '';
  if (o.curvature) d.HR_CURV = '';
  if (o.wear > 0) { d.HR_WEAR = ''; d.HR_WEAR_METAL = METALLIC.has(o.layer) ? '1.0' : '0.0'; }
  if (o.dirt > 0) d.HR_DIRT = '';
  if (o.moss > 0) d.HR_MOSS = '';
  // météo : complète sur le décor, limitée au mouillage sur les objets mobiles et le feuillage
  if (o.weather !== false && !std.transparent) d.HR_WEATHER = o.probe || o.foliage || cheap ? 1 : 2;
  if (!cheap && !o.probe) d.HR_CLOUD = '';
  Object.assign(d, shadowDefines());

  // --- uniforms propres au matériau (les couches sont des vecteurs partagés : voir textures.js)
  const col = (c, def) => new THREE.Color(c ?? def);
  const sc = col(o.sssColor, o.layer === 'ice' || o.layer === 'crystal' ? 0x9fd8ff : o.layer === 'snow' ? 0xbfdcff : 0xff8a60), fc = col(o.foliage && o.foliage !== true ? o.foliage : undefined, 0xe8ff70);
  const tint = o.tint ?? (std.color !== undefined || std.vertexColors || std.map || o.auto ? 1 : 0);
  const u = {
    uId0: { value: L0.id }, uMoy0: { value: L0.moy }, uPhys0: { value: L0.phys },
    uId1: { value: (L1 || DEFAULT_LAYER2).id }, uMoy1: { value: (L1 || DEFAULT_LAYER2).moy }, uPhys1: { value: (L1 || DEFAULT_LAYER2).phys },
    uMap: { value: new THREE.Vector4(o.uvScale ? 1 / o.uvScale : 0, o.normalK ?? 1, tint, o.topBias ?? 0.85) },
    uAge: { value: new THREE.Vector4(o.wear || 0, o.dirt || 0, o.moss || 0, o.emissiveK ?? 1) },
    uFol: { value: new THREE.Vector4(fc.r, fc.g, fc.b, o.translucency ?? 0.8) },
    uSss: { value: new THREE.Vector4(sc.r, sc.g, sc.b, sss) },
  };
  if (o.probe) {
    const sh = G.uSkySH.value.slice(0, 4).map((v) => v.clone());
    mat.userData.probe = { sh, sun: { value: 1 } };
    u.uProbeSH = { value: sh }; u.uProbeSun = mat.userData.probe.sun;
  }
  mat.userData.pbr = u;
  const hooks = o.hooks;
  if (hooks && hooks.uniforms) Object.assign(u, hooks.uniforms);
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, G, texUniforms, shadowUniforms, u);
    assemble(shader, hooks);
  };
  const key = 'hr:' + ((hooks && hooks.key) || '');
  mat.customProgramCacheKey = () => key;
  if (o.auto) mat.onBeforeRender = autoLayer;
  return mat;
}

// Matériau créé sans couche (toon) : au premier rendu, on regarde ce qu'il habille et on choisit la couche et la rugosité.
// Seuls des uniforms changent : ni nouveau programme, ni recompilation.
function autoLayer(renderer, scene, camera, geometry, object) {
  this.onBeforeRender = THREE.Material.prototype.onBeforeRender;
  setLayer(this, classify(this, geometry, object));
}

// Change la couche d'un matériau existant. spec = { layer, uvScale, normalK, roughness }
export function setLayer(mat, spec) {
  const L = requestLayer(spec.layer), u = mat.userData.pbr;
  if (!L || !u) return;
  u.uId0.value = L.id; u.uMoy0.value = L.moy; u.uPhys0.value = L.phys;
  if (spec.uvScale) u.uMap.value.x = 1 / spec.uvScale;
  if (spec.normalK !== undefined) u.uMap.value.y = spec.normalK;
  mat.roughness = spec.roughness ?? L.moy.w;
}
