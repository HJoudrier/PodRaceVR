// Paliers graphiques. Un seul palier actif, choisi AVANT la construction du monde (T est lu à la compilation
// des shaders). Règle : tout ce qui coûte par pixel est derrière un drapeau de ce fichier.
//  basse   : téléphone d'entrée de gamme
//  moyenne : téléphone récent
//  vr      : casque autonome (Quest 3) : aucune passe plein écran, tout l'étalonnage est fait dans le matériau
//  haute   : ordinateur
//  ultra   : ordinateur avec carte graphique dédiée
const BASE = {
  name: 'haute', xr: false, touch: false,
  density: 1,             // densité du décor
  // matériaux
  texSize: 1024,          // taille des couches de textures
  normalMaps: true, detailNormals: true, pom: false, triplanar: true, antiTile: true,
  clearcoat: true, sss: true, envSpecular: true, decals: true, aniso: 8,
  // lumière
  dynLights: 4,           // lumières ponctuelles évaluées par pixel (LightPool)
  shadowMap: 2048, cascades: 2, capsuleShadows: true, shadowDistance: 160,
  capsules: 12,           // capsules évaluées par pixel (3 par glisseur, les plus proches)
  // passes plein écran (toujours false en VR)
  post: true, bloom: true, ssao: true, ssr: false, contactShadows: false, godrays: true, dof: true, taa: false, motionBlur: true,
  // monde
  grass: 1, impostorDist: 260, lodBias: 1, volumetricClouds: true, waterQuality: 2, msaa: 4,
  particles: 1,
  // VR : résolution de rendu par rapport à celle conseillée par le casque, et fovéation fixe (0..1)
  xrScale: 1, foveation: 0.5,
  budget: { calls: 260, tris: 900000 },
};
export const TIERS = {
  ultra: { ...BASE, name: 'ultra', pom: true, dynLights: 8, cascades: 3, ssr: true, contactShadows: true, taa: true, msaa: 2, capsules: 15, grass: 1.6, budget: { calls: 400, tris: 1600000 } },
  haute: { ...BASE },
  moyenne: {
    ...BASE, name: 'moyenne', density: 0.75, texSize: 512, detailNormals: false, antiTile: false, clearcoat: false, dynLights: 2, aniso: 4,
    shadowMap: 1024, cascades: 1, shadowDistance: 70, ssao: false, godrays: false, dof: false, volumetricClouds: false, waterQuality: 1, grass: 0.4, msaa: 2, capsules: 6,
    impostorDist: 160, lodBias: 0.75, particles: 0.7, budget: { calls: 130, tris: 380000 },
  },
  vr: {
    ...BASE, name: 'vr', density: 0.75, texSize: 512, detailNormals: false, antiTile: false, clearcoat: false, dynLights: 2, aniso: 4,
    shadowMap: 0, cascades: 0, post: false, bloom: false, ssao: false, godrays: false, dof: false, motionBlur: false, volumetricClouds: false, waterQuality: 1,
    capsules: 6, xrScale: 0.9, foveation: 0.8, grass: 0.35, impostorDist: 170, lodBias: 0.75, particles: 0.7, budget: { calls: 110, tris: 350000 },
  },
  basse: {
    ...BASE, name: 'basse', density: 0.5, texSize: 512, normalMaps: false, detailNormals: false, triplanar: false, antiTile: false, clearcoat: false,
    sss: false, envSpecular: false, decals: false, dynLights: 0, aniso: 1, shadowMap: 0, cascades: 0, post: false, bloom: false, ssao: false,
    godrays: false, dof: false, motionBlur: false, capsules: 3, xrScale: 0.8, foveation: 1, volumetricClouds: false, waterQuality: 0, grass: 0, msaa: 0, impostorDist: 110, lodBias: 0.5, particles: 0.4,
    budget: { calls: 90, tris: 200000 },
  },
};

// Palier actif (objet muté sur place : importer T une fois suffit).
// xr = casque AUTONOME (voir js/gfx/post/device.js) : un ordinateur relié à un casque garde son palier, seul le
// post-traitement s'arrête pendant la session.
export const T = { ...TIERS.haute };
export function setTier(quality, { xr = false, touch = false } = {}) {
  const key = xr && quality !== 'basse' ? 'vr' : TIERS[quality] ? quality : 'haute';
  Object.assign(T, TIERS[key], { xr, touch });
  return T;
}
