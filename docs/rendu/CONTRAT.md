# Contrat technique du rendu « AAA mobile »

Objectif : le meilleur rendu réaliste possible (PBR, éclairage précalculé, atmosphère, post-traitement) dans **WebGL2 + three.js r170,
sans étape de build côté joueur**, qui reste jouable sur téléphone et sur casque autonome (Quest 3, navigateur). Le style cartoon
(`MeshToonMaterial`, contours par coque inversée) est abandonné au profit du PBR.

## Règles

1. **Précalculer d'abord.** Tout ce qui est statique (GI, ombres du soleil, AO, réflexions, textures, imposteurs) est calculé hors ligne
   ou une seule fois au chargement. Par image on ne calcule que ce qui bouge.
2. **Paliers** (`js/gfx/tier.js`, objet `T`) : tout coût par pixel est derrière un drapeau de `T`, traduit en `#define` (pas de branche
   dynamique). `basse` et `vr` : **aucune passe plein écran**. Budgets : `T.budget` (appels, triangles).
3. **VR** : pas de post-traitement, pas de lecture de profondeur, MSAA, tone mapping et étalonnage *dans le matériau*. Les effets
   inconfortables (flou, secousses, DoF, aberration, distorsion) sont interdits en VR.
4. **WebGL2 seulement** : pas de compute, pas de mesh shaders, pas de ray tracing matériel, pas de DLSS/FSR3/XeSS. Pour ces techniques :
   un équivalent réel s'il apporte quelque chose au jeu, sinon « non applicable » avec la raison. **Ne jamais prétendre qu'une technique
   est faite si elle ne l'est pas.** Pas de code mort écrit pour cocher une case.
5. Précision : `mediump` là où c'est possible sur mobile ; au plus 12 samplers par matériau (16 est la limite garantie) ; pas de `discard`
   sur les grandes surfaces (GPU à tuiles) ; pas d'allocation dans les fonctions par image.
6. Peu de programmes GPU : partager les matériaux, `customProgramCacheKey`, attributs d'instance plutôt que matériaux multiples.
7. Aucun réseau à l'exécution : tout est dans le dépôt. Total visé `assets/` < 40 Mo, et < 8 Mo chargés pour un circuit.
8. Licences : seulement des ressources générées par nos outils, ou MIT/CC0 avec la licence jointe.
9. Commentaires et textes en français, même style que le code existant. Aucune référence à une œuvre existante.
10. Le jeu doit rester jouable après chaque commit.

## Propriété des fichiers (on ne modifie que les siens)

| Lot | Fichiers |
|---|---|
| MAT | `js/toon.js`, `js/materials.js`, `js/gfx/materials/**`, `tools/textures/**`, `assets/textures/**`, `lib/**` (ajout de modules three r170) |
| BAKE | `js/track.js`, `js/sections.js`, `js/gfx/bake.js`, `tools/bake/**`, `assets/bake/**` |
| SKY | `js/world/sky.js`, `js/world/water.js`, `js/weather.js`, `js/gfx/atmosphere/**`, `js/tracks/**` (champs de thème) |
| PIPE | `js/main.js`, `js/postfx.js`, `js/gfx/{tier,shared,lights}.js`, `js/gfx/post/**`, `js/gfx/shadows.js`, `js/ui.js`, `js/config.js`, `js/hud.js`, `index.html`, `css/**`, `tools/shot.mjs` |
| GEO | `js/props.js`, `js/environment.js`, `js/world/{terrain,scatter,startArea}.js`, `js/gfx/geo/**` |
| VFX | `js/effects.js`, `js/hazards.js`, `js/raiders.js`, `js/podModel.js`, `js/gfx/fx/**` |
| FEEL | `js/audio.js`, `js/racer.js`, `js/race.js`, `js/damage.js`, `js/input.js`, `js/touch.js`, `js/camera.js`, `js/feel/**` |

Besoin d'un changement ailleurs : ne pas le faire, l'écrire dans la section « Demandes d'intégration » de sa documentation, avec le code exact.
Exception : on peut ajouter dans un fichier d'un autre lot un appel d'une ligne si le lot n'a aucun moyen d'être visible sans ça ; le signaler.

## Interfaces

### Uniforms partagés : `G` (`js/gfx/shared.js`)
Écrivains : PIPE `uTime` (déjà fait), `uDyn*` (LightPool), `uCaps*` ; SKY `uSunDir`, `uSunColor`, `uSkySH`, `uEnvIntensity`, `uWind`, `uWet`, `uSnow`,
`uDust`, `uWaterLevel`, `uCloudShadow` ; BAKE `uLightMap*`. Lecteurs : tous. `scene.environment` (PMREM ou cube préfiltré) : écrit par SKY.

### Matériaux (MAT)
- `pbr(params)` exporté par `js/gfx/materials/index.js`, basé sur `MeshStandardMaterial` (ou `MeshPhysicalMaterial` si vernis) + `onBeforeCompile`.
  `params` : paramètres three habituels, plus :
  - `layer` : nom d'une couche de textures (`sand, sandRipple, rock, rockStrata, cliff, gravel, snow, ice, lava, grass, moss, mud, bark, wood, leaf,
    concrete, asphalt, metal, metalPainted, metalRusty, rubber, leather, fabric, crystal, salt, clay`), `uvScale` (mètres par répétition),
    `mapping` : `'uv' | 'triplanar' | 'world'` (xz) ;
  - `lightmap: true` : la géométrie a l'attribut `lmuv` (vec2) ;
  - `instanceGI: true` : attribut d'instance `aGI` (vec4 : RVB éclairement indirect linéaire, A soleil) ;
  - `probe: true` : objet mobile, le matériau expose `mat.userData.probe = { sh: Vector3[4], sun: { value } }`, à remplir avec `bake.probe` ;
  - `wind: 'none'|'grass'|'leaf'|'tree'|'cloth'` (attribut `aWind` vec3 facultatif : phase, souplesse, bord), `foliage: true` (double face, translucidité) ;
  - `clearcoat`, `anisotropy`, `sheen`, `iridescence`, `wear` (0..1 usure des arêtes, attribut `aCurv` facultatif), `dirt`, `emissiveK`.
- `toon(params)` reste exporté par `js/toon.js` et devient un raccourci vers `pbr` : tout le code existant passe en PBR sans être réécrit.
  `outlineMaterial` reste exporté tant qu'il a des appelants ; **chaque lot retire ses propres contours**.
- `rockMaterial(strata, top, bandH, extra, glow)` et `facadeMaterial(f, extra)` : mêmes signatures ; `extra` accepte les champs de `pbr`.
- Équation : `soleil x visibilité précalculée x ombres dynamiques x capsules x ombre des nuages + indirect (lightmap | aGI | sonde SH | ciel SH) x AO
  + spéculaire d'environnement x occlusion spéculaire + lumières dynamiques + émission`. Les lumières three de la scène ne sont **pas** utilisées
  par `pbr` (tout vient de `G`), sauf les ombres dynamiques fournies par PIPE.
- Ombres dynamiques : PIPE fournit `js/gfx/shadows.js` exportant `shadowChunk` (GLSL : `float dynShadow(vec3 worldPos, vec3 worldNormal)`),
  `shadowUniforms`, `shadowDefines()`. MAT les inclut (stub renvoyant 1.0 en attendant ; PIPE peut créer le fichier, MAT ne crée que le stub s'il manque).

### Brouillard et tonemapping
- SKY remplace `THREE.ShaderChunk.fog_pars_fragment / fog_fragment / fog_pars_vertex / fog_vertex` (perspective aérienne, brouillard en hauteur,
  diffusion vers le soleil) dans `js/gfx/atmosphere/fog.js` : tous les matériaux en héritent. `scene.fog` reste un `THREE.Fog`.
- PIPE remplace le chunk `tonemapping_pars_fragment` (`CustomToneMapping`) : AgX/ACES + étalonnage + exposition. three applique le tone mapping
  dans le matériau quand on rend à l'écran ou en VR, et pas dans une cible HDR : le même matériau sert aux deux chemins. Toute couleur
  écrite par un shader maison est donc **linéaire, HDR**, suivie de `#include <tonemapping_fragment>` et `#include <colorspace_fragment>`.

### Échelle de lumière
Unité interne : 1.0 = blanc diffus sous un éclairement `PI`. Soleil de plein jour : `uSunColor` d'environ 3 à 5 ; ciel : 0,3 à 1 ; émission visible : 2 à 20.
Les fiches peuvent parler en lux/EV100/kelvins, la conversion est faite à l'écriture.

### Éclairage précalculé (BAKE)
`bake.load(id)`, `bake.sample(x,y,z,out)` (instances), `bake.probe(x,y,z,sh4)` (mobiles). Neutre si le fichier manque. `js/gfx/bake.js` ne
dépend pas de la qualité : la géométrie statique (piste, falaises, tunnels, terrain) doit être identique à tous les paliers.
Le terrain appartient à GEO : BAKE lit `env.heightAt(x, z)` et précalcule une carte séparée ou une zone de l'atlas ; pour l'afficher,
`bake.terrainUV(x, z, out)` donne `lmuv` à GEO.

### Lumières dynamiques
`dynLights.add/flash/remove` (`js/gfx/lights.js`). Demander librement : la réserve choisit les plus utiles.

## Vérification
`node tools/shot.mjs --out DIR --tracks a,b --quality basse|moyenne|haute|ultra --view race|cockpit|menu` : capture, appels, triangles, erreurs de
shader. Rendu logiciel : **les images par seconde n'y ont aucun sens**, ne jamais en citer. Regarder les images produites.

## Documentation par lot
`docs/rendu/<lot>.md` : une ligne par technique demandée, `| Technique | Statut | Où | Paliers | Remarque |`, statut parmi `runtime`, `précalculé`,
`équivalent` (dire lequel), `non applicable` (dire pourquoi), puis « Demandes d'intégration » et « Limites connues ».
