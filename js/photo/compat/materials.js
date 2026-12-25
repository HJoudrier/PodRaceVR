// Remplace js/gfx/materials/index.js, js/materials.js et js/gfx/geo/mat.js (voir la carte d'import de photo.html).
import { G } from '../../gfx/shared.js';
import { make, cloth, windSway } from '../material.js';
import { crowd } from '../crowd.js';
import { decal } from '../decal.js';

// Les décalcomanies passent par pbr() avec un crochet GLSL : reconnues ici, dessinées par decal.js.
export const pbr = (p = {}) => (p.hooks && /^decal/.test(p.hooks.key) ? decal(p) : make(p));
export const LAYER = {};
export const preloadTextures = () => {}, texturesReady = async () => {}, setCloudShadow = () => {}, setLayer = () => {};
export function ensureSky() { const sh = G.uSkySH.value; if (!sh.some((v) => v.lengthSq() > 0)) { sh[0].set(0.86, 1, 1.22); sh[1].set(0.12, 0.2, 0.36); } }

export const rockMaterial = (strata, top, bandH, extra = {}) => make({ layer: 'rockStrata', ...extra, vertexColors: false }, { strata });
export const facadeMaterial = (f, extra = {}) => make({ color: f.wall, layer: 'concrete', ...extra });

export const hasPBR = () => true, contract = (p) => p;
export const geoMat = (p) => make(p);
export const chain = (m, key) => (key === 'geoCrowd' ? crowd(m) : m);   // les autres effets GLSL n'existent pas dans ce mode
export const INSTANCE_GLSL = '', LOD_GROW = 0.62;
export const foliageVertex = (m, { sway = 1 } = {}) => windSway(m, sway), leafSurface = (m) => m;
export const foliageMaterial = (tex, { sway = 1, lod, card, ...extra } = {}) => windSway(make({ map: tex, alphaTest: 0.42, vertexColors: true, instanceGI: true, ...extra }), sway);
export const clothMaterial = (p) => cloth(make(p));
