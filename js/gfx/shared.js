// Uniforms partagés par tous les matériaux du jeu (mêmes objets { value } branchés dans chaque shader :
// une seule écriture par image, aucun coût par matériau). Voir docs/rendu/CONTRAT.md pour qui écrit quoi.
import * as THREE from 'three';

export const MAX_DYN = 8;      // lumières dynamiques (seules les T.dynLights premières sont évaluées)
export const MAX_CAPS = 16;    // capsules d'ombre (2 vec4 par capsule)
const v4s = (n) => Array.from({ length: n }, () => new THREE.Vector4());
const v3s = (n) => Array.from({ length: n }, () => new THREE.Vector3());

export const G = {
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector4(1, 0, 0.4, 0) },          // direction x, z, force 0..1, rafale 0..1
  // soleil principal : direction VERS le soleil, éclairement linéaire (couleur x intensité)
  uSunDir: { value: new THREE.Vector3(0.45, 0.62, -0.42).normalize() },
  uSunColor: { value: new THREE.Color(2.3, 2.2, 2.0) },
  // ciel en harmoniques sphériques d'ordre 2 (9 coefficients, convention THREE.LightProbe / shGetIrradianceAt)
  uSkySH: { value: v3s(9) },
  uEnvIntensity: { value: 1 },
  // état des surfaces (0..1), piloté par la météo
  uWet: { value: 0 }, uSnow: { value: 0 }, uDust: { value: 0 },
  uWaterLevel: { value: -1e4 },
  // éclairage précalculé : RVB = éclairement indirect encodé, A = visibilité du soleil (voir gfx/bake.js)
  uLightMap: { value: null }, uLightMapScale: { value: 1 },
  // lumières dynamiques : xyz + portée, rvb linéaire (candela relatives)
  uDynPos: { value: v4s(MAX_DYN) }, uDynCol: { value: v3s(MAX_DYN) }, uDynCount: { value: 0 },
  // capsules d'ombre analytiques : A.xyz + rayon, B.xyz + force
  uCaps: { value: v4s(MAX_CAPS * 2) }, uCapCount: { value: 0 },
  // ombre des nuages : décalage uv, échelle, force
  uCloudShadow: { value: new THREE.Vector4(0, 0, 1 / 900, 0) },
};
