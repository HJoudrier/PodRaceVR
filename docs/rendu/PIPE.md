# PIPE : pipeline de rendu, ombres dynamiques, performances, interface

Paliers : B = basse, V = vr, M = moyenne, H = haute, U = ultra.

## Techniques

| Technique | Statut | Où | Paliers | Remarque |
|---|---|---|---|---|
| Éclairage différé | non applicable | - | - | Un G-buffer coûte trop de bande passante sur GPU à tuiles et interdit le MSAA bon marché. Rendu direct partout. |
| Éclairage direct par clusters | équivalent | `gfx/lights.js` | M V H U | Réserve triée : les 2 à 8 lumières les plus utiles sont évaluées par pixel. Suffit avec peu de lumières visibles à la fois. |
| Éclairage par tuiles | non applicable | - | - | Demande un compute shader, absent de WebGL2. Même réponse que ci-dessus. |
| Cartes d'ombres | runtime | `gfx/shadows.js` | M H U | Objets mobiles seulement ; les ombres du décor sont précalculées par BAKE. |
| CSM (cascades) | runtime | `gfx/shadows.js` | M 1, H 2, U 3 | Atlas unique, cascades calées sur le texel (pas de scintillement). |
| Fondu entre cascades | runtime | `gfx/shadows.js` | H U | Sur le bord de chaque cascade ; la dernière s'efface vers la distance maximale. |
| Cartes d'ombres virtuelles | non applicable | - | - | Pagination pilotée par le GPU impossible en WebGL2 ; inutile avec si peu de projeteurs. |
| PCF | runtime | `gfx/shadows.js` | M 4, H 9 | Comparaison matérielle bilinéaire à chaque lecture. |
| PCSS | runtime | `gfx/shadows.js` | U | 8 lectures de recherche + 16 de filtrage ; s'arrête après 8 hors de l'ombre. |
| Ombres de contact | runtime | `post/depthfx.js` | U | 10 pas vers le soleil, dans la même passe que GTAO. |
| Ombres en espace écran | runtime | `post/depthfx.js` | U | Ce sont les ombres de contact ; courte portée uniquement. |
| Ombres de capsule | runtime | `gfx/shadows.js` | tous | 3 capsules par glisseur. Ombre directe en B et V, occlusion douce partout. |
| Biais d'ombre / de pente | runtime | `gfx/shadows.js` | M H U | Biais proportionnel au texel, plus décalage selon la normale. |
| AO | runtime | `post/depthfx.js` | H U | S'ajoute à l'AO précalculée de BAKE. B, V et M n'ont que cette dernière et les capsules. |
| SSAO, HBAO+, occlusion par l'horizon | équivalent | `post/depthfx.js` | H U | Remplacées par GTAO, qui est une occlusion par l'horizon. |
| GTAO | runtime | `post/depthfx.js` | H 2, U 3 directions | Demi-résolution, 4 pas par côté, flou bilatéral en 2 passes de 5 lectures. |
| SSR | runtime | `post/depthfx.js` | U | Demi-résolution, eau et sol mouillé seulement (`uWet`, `uWaterLevel`). 28 pas + 4 dichotomies. |
| SSR Hi-Z | non applicable | - | - | La pyramide de profondeur coûterait plus que les 28 pas évités à cette résolution. |
| SSR stochastique | non applicable | - | - | Demande un débruiteur temporel dédié. |
| Reflets hybrides | équivalent | `post/depthfx.js` + SKY | U | SSR, et repli sur la réflexion d'environnement du matériau quand le rayon échoue. Pas de ray tracing. |
| Rendu HDR | runtime | `post/pipeline.js` | M H U | R11G11B10F en M, RGBA16F en H et U. En B et V, le HDR existe dans le shader jusqu'au tone mapping. Sortie SDR. |
| Mappage tonal, courbe cinématographique | runtime | `post/tonemap.js` | tous | Même équation dans les matériaux et la passe finale. |
| AgX | runtime | `post/tonemap.js` | tous | Par défaut. |
| ACES | runtime | `post/tonemap.js` | tous | `?tone=aces` (ajustement de Stephen Hill). |
| Étalonnage | runtime | `post/tonemap.js` | tous | `theme.grade`, dans un bloc d'uniforms partagé : aucun shader recompilé. |
| LUT | non applicable | - | - | Coûterait une unité de texture et une lecture par matériau ; l'étalonnage analytique tient dans deux matrices. |
| Exposition automatique | runtime | `post/temporal.js` | H U | Moyenne logarithmique, 25 lectures dans une cible 1x1, adaptation partielle. |
| EV100 | équivalent | `post/tonemap.js`, `?perf` | tous | Convention : EV100 15 = exposition 1. `grade.ev` corrige en diaphragmes ; pas de mesure en lux ici. |
| Exposition locale | runtime | `post/final.js` | H U | Un niveau très flou du bloom sert de base. |
| Bloom | runtime | `post/bloom.js` | M H U | 4 niveaux en M, jusqu'à 6 en H et U. |
| Reflets de lentille, anamorphiques | runtime | `post/final.js` | H U | 2 + 7 lectures d'un petit niveau de bloom. Option « Objectif ». |
| DoF, bokeh | runtime | `post/dof.js` | H U | Hangar et arrivée seulement. Demi-résolution, 36 lectures. |
| Flou de mouvement | runtime | `post/final.js` | M H U | Radial, masqué par la profondeur. 6 ou 10 lectures. |
| Flou par objet | non applicable | - | - | Demande un tampon de vitesse ; les objets proches vont à peu près à la vitesse du joueur, le gain est faible. |
| Aberration, vignettage, grain, distorsion | runtime | `post/final.js` | H U ; vignettage et grain aussi en M | Dosage discret, coupés par « Objectif : Neutre » (le vignettage reste). |
| Netteté | runtime | `post/final.js`, `post/upscale.js` | M H U | 4 lectures, adaptative au contraste ; RCAS quand l'image est agrandie. |
| Caméra physique, focale, capteur | runtime | `post/dof.js` | H U | Cercle de confusion calculé depuis focale, ouverture et capteur. N'agit pas sur l'exposition. |
| Caméra cinéma | équivalent | `js/camera.js` (FEEL) | tous | Mouvements dans le lot FEEL ; ici seulement l'optique. |
| Balance des blancs | runtime | `post/tonemap.js` | tous | Adaptation de Bradford. |
| TAA | runtime | `post/temporal.js` | U | Bornage par variance 3x3 en YCoCg. |
| Gigue | runtime | `post/temporal.js` | U | Suite de Halton, 8 positions. |
| Reprojection temporelle | runtime | `post/temporal.js` | U | Depuis la profondeur. |
| Vecteurs de mouvement | équivalent | `post/temporal.js` | U | Pas de tampon : caméra par la profondeur, plus le mouvement rigide de 4 glisseurs au maximum. |
| TSR | non applicable | - | - | Le TAA travaille à la résolution interne ; l'agrandissement est spatial. |
| FSR | runtime | `post/upscale.js` | H U | FSR 1 (EASU 12 lectures + RCAS 5), réécrit pour WebGL2, licence MIT AMD. FSR 2 et suivants : non. |
| DLSS, XeSS | non applicable | - | - | Bibliothèques natives fermées, inaccessibles au navigateur. |
| MSAA | runtime | `post/pipeline.js` | M 2x, H 4x, U 2x + TAA, V selon le casque | Aucun en B. |
| FXAA, SMAA | non applicable | - | - | Une passe de plus sans gain sur le MSAA et le TAA. |
| Résolution dynamique | runtime | `post/governor.js`, `post/vr.js` | tous | 100 à 55 %. En VR par `requestViewportScale` si le casque l'offre, sinon seule la fovéation varie. |
| Génération d'images | non applicable | - | - | Aucun contrôle de la présentation des images dans un navigateur. |
| Effets en espace écran | runtime | `post/depthfx.js` | H U | GTAO, contact, rayons, SSR. |
| Rayons de lumière | runtime | `post/depthfx.js` | H U | Quart de résolution, 20 lectures, soleil dans le champ ou proche. |
| Budget d'images | runtime | `post/governor.js` | tous | Résolution jusqu'à 77 %, puis effets, puis résolution. Jamais de recompilation. |
| Profilage GPU | runtime | `post/perf.js` | tous | `?perf` ; temps GPU si `EXT_disjoint_timer_query_webgl2` existe. |
| Regroupement des appels | équivalent | GEO | tous | Fait par l'instanciation et la fusion du décor ; PIPE n'ajoute que la mesure. |
| Calcul asynchrone | non applicable | - | - | Ni compute ni file de calcul en WebGL2. |
| Mise en cache des shaders | équivalent | navigateur | tous | Le navigateur garde les binaires ; three partage les programmes identiques. |
| Précompilation des PSO | équivalent | `js/main.js` `prepareGpu` | tous | Compilation parallèle si disponible, puis images de rodage derrière l'écran de chargement. |
| Ombrage à taux variable | équivalent | `post/vr.js` | V | Fovéation fixe du casque. Rien à l'écran : WebGL2 ne l'expose pas. |
| Réduction du surdessin | runtime | three, `js/main.js` | tous | Opaques triés d'avant en arrière, ciel dessiné après eux. Pas de prépasse de profondeur. |
| Streaming de mémoire | équivalent | `js/main.js` | tous | Un seul circuit en mémoire ; tout est libéré au changement. |
| Graphe de rendu | runtime | `post/graph.js` | M H U | Passes déclaratives, cibles réutilisées. |

Les chemins sont relatifs à `js/` ou à `js/gfx/`.

## Passes et lectures

Passes plein écran relevées en course (`pipeline.graph.lastPasses`, 960x540), hors scène et hors ombres :

| Palier | Passes | Détail |
|---|---|---|
| basse, vr | 0 | Tone mapping dans les matériaux. |
| moyenne | 8 | Bloom 4 + 3, finale. |
| haute | 15 | Profondeur, GTAO, flou x2, bloom 5 + 4, adaptation, finale. +1 rayons, +1 DoF, +2 FSR. |
| ultra | 16 | Comme haute, plus TAA. +1 SSR, +1 rayons, +1 DoF, +2 FSR. |

Le bloom gagne un niveau (deux passes) quand l'image interne dépasse environ 576 lignes.

| Lectures par pixel | moyenne | haute | ultra |
|---|---|---|---|
| Finale, image nette | 7 | 21 | 22 |
| Finale, flou de vitesse | 15 | 37 | 38 |
| GTAO (demi-résolution) | - | 21 + 10 de flou | 29 + 10 de contact + 10 de flou |
| Bloom descente / remontée | 4 à 5 / 5 | 13 / 10 | 13 / 10 |
| TAA | - | - | 15 |
| Ombre dynamique, par pixel éclairé | 4 | 9 (18 dans un fondu) | 8 à 24 (x2 dans un fondu) |

La finale compte en plus une lecture par effet facultatif actif (DoF).

## Interfaces

- `toneMap.setGrade(theme.grade)`, champs tous facultatifs : `exposure`, `ev` (diaphragmes), `temp` (-1 froid..1 chaud, ou kelvins si > 100), `tint`,
  `contrast`, `saturation`, `lift` et `gain` (RVB), ou `shadows` et `highlights` (couleurs sRVB, gris = neutre).
- `shadowChunk`, `shadowUniforms`, `shadowDefines()` ; GLSL `dynShadow(P, N)` et `dynOcclusion(P, N)` en repère monde.
- `dynShadows.addCaster(objet)` / `removeCaster`. `userData.noShadow = true` exclut un maillage.
- Matériaux partagés entre glisseurs : `material.userData.shared = true`, sinon `freePod` les libère.
- URL : `?tier= ?tone=aces ?perf ?fixe ?debug=shadows`.
- `tools/shot.mjs` : `--tier vr`, `--at s[,h[,lat[,pitch]]]`, `--free x,y,z,yaw,pitch[,fov]`, `--nohud`, `--frames n`.

## Demandes d'intégration

**MAT.** Garder `js/gfx/shadows.js` de PIPE (celui de MAT est un bouchon). `shader.js` appelle déjà `dynShadow` et `dynOcclusion` : ne pas évaluer `uCaps` ailleurs.

**VFX.** Retirer le disque `model.shadow` : l'ombre dynamique et les capsules le remplacent. `freePod` (main.js) accepte son absence. Garder `engines[].group`,
`cockpit` et `dashAnchor`. Marquer flammes, arcs et halos `userData.noShadow = true`.

**SKY.** `env.sky` devient un groupe et le dôme règle son `renderOrder` (900). Dans `buildWorld` (main.js), retirer donc :
```js
  if (env.sky && env.sky.isMesh) env.sky.renderOrder = 1;
```
et dans `prepareGpu`, avant `renderer.compile`, préparer le ciel pour que les matériaux soient compilés avec leur environnement :
```js
  scene.onBeforeRender(renderer);
```
`sunScreen` (sky.js) fait double emploi avec `Pipeline.updateFrame` : à retirer si rien d'autre ne l'utilise.

**README.md, ligne 151.** `js/postfx.js` n'existe plus :
```
js/gfx/post/          pipeline HDR, tone mapping, résolution dynamique
js/gfx/shadows.js     ombres dynamiques (cascades, capsules)
```

## Limites connues

- Rien n'a tourné sur un vrai casque, un vrai téléphone ou une vraie carte graphique : rendu logiciel, et session WebXR émulée (iwer). Fovéation,
  fréquence, `requestViewportScale` et temps GPU restent à valider sur matériel. Le régulateur n'a été essayé que sur des temps d'image simulés.
- Sans mesure du temps GPU, le régulateur tente parfois de remonter la résolution, puis redescend (essais de plus en plus espacés).
- Dans la scène actuelle, avant fusion de GEO, les budgets d'appels ou de triangles sont dépassés en basse (jusqu'à 129 appels, 247 000 triangles)
  et, sur Nexahl, en moyenne (144 appels).
- En VR, three dessine la scène une fois par oeil : pas de multiview.
- Le SSR est ajouté après le TAA, sans filtrage temporel : léger bruit possible au loin. Il ne réfléchit que ce qui est à l'écran.
- L'AO en espace écran s'applique à l'image finie, donc un peu aussi à la lumière directe ; elle s'efface sur les pixels clairs.
- Changer de palier en course ne prend effet qu'au retour au hangar : le circuit est reconstruit.
