# MAT : matériaux et textures

Paliers : B = basse, V = vr, M = moyenne, H = haute, U = ultra.
Statuts : **runtime** (calculé par pixel ou par sommet), **précalculé** (dans les fichiers de textures), **équivalent** (même effet, autre méthode),
**non applicable** (avec la raison).

## Techniques

| Technique | Statut | Où | Paliers | Remarque |
|---|---|---|---|---|
| Rendu physique (PBR) | runtime | `gfx/materials/shader.js` | tous | BRDF de `MeshStandard/PhysicalMaterial` de three ; textures et lumières réécrites. |
| Workflow métal / rugosité | runtime | `materials/index.js` | tous | Métal par couche, mis à nu là où la hauteur dit que la peinture ou la rouille manque. |
| Albédo / couleur de base | précalculé | `tools/textures/couches.py` | tous | 26 couches. La couleur du thème multiplie la texture divisée par sa moyenne : la teinte reste reconnaissable. Borné à 0,02 - 0,82. |
| Cartes de normales | précalculé | `tools/textures/generer.py` | V M H U | Déduites de la hauteur, 512 pixels à tous les paliers. |
| Normales de détail | runtime | `shader.js` (`HR_DETAIL`) | H U | Même couche répétée 6,3 fois plus fin, effacée à 30 m. |
| Cartes de rugosité | précalculé | `*.n.512.ktx2` (B) | V M H U | En basse : rugosité moyenne de la couche. |
| Cartes de hauteur | précalculé | `*.a.*.ktx2` (A) | tous | Servent au POM, aux mélanges, aux flaques, à la neige et à l'usure. |
| POM | runtime | `hrPom` | U | 14 pas et une sécante, sur le plan dominant, effacé entre 14 et 45 m. Pas d'auto-ombrage. |
| Déplacement | équivalent | GEO | - | Le relief réel est dans la géométrie ; le POM couvre le détail proche. |
| Tesselation | non applicable | - | - | Aucun étage de tesselation dans WebGL2. |
| Micro-déplacement | équivalent | POM, normales | U | Même raison. |
| Mapping triplanaire | équivalent | `hrSurface` | V M H U | Biplanaire : les deux axes dominants, soit un tiers de lectures en moins. En basse : l'axe dominant seul, jointure visible. |
| Matériaux à couches | runtime | `layer`, `layer2` | tous | La couche du dessus prend le plan horizontal du biplanaire : aucune lecture de plus. |
| Mélange de matériaux | runtime | `blend: 'attribute'` | tous | Attribut `aBlend`, ou pente. En mapping `uv` ou `world` : une à deux lectures de plus. |
| Mélange des couleurs de sommets | runtime | `vertexColors` | tous | Multiplié à la texture normalisée. |
| Mélange basé sur la hauteur | runtime | `hrSurface` | V M H U | Entre plans et entre couches. |
| Vernis transparent | runtime | `clearcoat` | H U | Ailleurs, le matériau redevient un `MeshStandardMaterial`. |
| Anisotropie | runtime | `anisotropy` | H U | Brossage horizontal, sans tangentes en `triplanar`. |
| Sheen | runtime | `sheen` | H U | Modèle de three (Charlie). |
| Iridescence par couche mince | runtime | `iridescence` | H U | Modèle de three. |
| SSS | équivalent | `HR_SSS` | V M H U | Enveloppement par canal et lobe traversant. Neige, glace, cristal d'office ; peau par `sss`, `sssColor`. |
| SSS en espace écran | non applicable | - | - | Demande une passe et un masque ; interdit en VR, invisible à la taille des pilotes. |
| Translucidité | équivalent | `HR_FOLIAGE`, `HR_SSS` | V M H U (feuillage : tous) | Épaisseur supposée constante. |
| Feuillage double face | runtime | `foliage` | tous | Lumière traversante, normales non retournées au verso. |
| Transmission | non applicable | - | - | La transmission de three rend la scène une seconde fois. L'eau est traitée par SKY, le vitrage par la façade. |
| Compensation multi-diffusion | runtime | `FRAG_LIGHT` | tous (indirect : V M H U) | Fdez-Agüera de three pour l'indirect, facteur 1/E pour le lobe direct. |
| BRDF GGX / microfacettes | runtime | chunks de three | tous | |
| Textures de détail | runtime | `HR_DETAIL` | H U | Voir normales de détail. |
| Atlas de textures | précalculé | `assets/textures/decals.*` | V M H U | 4 x 2 décalcomanies. |
| Trim sheets | non applicable | - | - | Pas dans ce lot ; VFX en a une pour les glisseurs. |
| Textures répétables | précalculé | `tools/textures/champs.py` | tous | Champs calculés sur un tore : raccord exact. |
| Anti-répétition | runtime | `HR_ANTITILE`, `HR_MACRO` | H U ; macro : V M H U | Deux lectures décalées au hasard ; variation à 23 fois l'échelle ailleurs. |
| Texturation stochastique | équivalent | `HR_ANTITILE` | H U | Pas de pavage triangulaire (3 lectures) : deux suffisent. |
| Décalcomanies | runtime | `materials/decals.js` | V M H U | 96 (V, M) ou 256, un appel de rendu. |
| Décalcomanies différées | non applicable | - | - | Rendu direct : pas de G-buffer à modifier. |
| Décalcomanies sur maillage | runtime | `decals.js` | V M H U | Quads orientés posés sur la surface. Ils n'épousent pas une arête. |
| Usure, usure des arêtes | runtime | `wear` | tous | Attribut `aCurv` si fourni (`curvature: true`), sinon le relief de la texture. |
| Patine | précalculé et runtime | `metalRusty`, `dirt` | tous | |
| Crasse / saleté | runtime | `dirt` | tous | Creux, occlusion et variation à grande échelle. |
| Cartes de courbure | équivalent | `aCurv`, hauteur | tous | Par sommet ; la courbure sert aussi à générer les albédos. |
| Humidité, flaques | runtime | `HR_WEATHER` | tous ; flaques : V M H U | `G.uWet` et bord de `G.uWaterLevel`. |
| Accumulation de neige | runtime | `HR_WEATHER` | V M H U | `G.uSnow`, décor seulement. |
| Mousse, vieillissement | runtime | `moss`, `G.uDust` | tous ; poussière : V M H U | |
| Matériaux procéduraux | runtime | `js/materials.js` | tous | Strates de roche, façades. |
| Pièces en trompe-l'oeil | runtime | `facadeMaterial` | V M H U | Interior mapping, aucune lecture. |
| Fresnel, reflets spéculaires et brillants | runtime | `hrEnv` | V M H U | PMREM écrit par SKY dans `scene.environment` ; V et M : une lecture au mip arrondi. En basse : teinte du ciel (SH). |
| Anticrénelage spéculaire | précalculé et runtime | mips, `shader.js` | V M H U | Variance des normales mise dans la rugosité des mips, plus Kaplanyan-Tokuyoshi par pixel. |
| Occlusion spéculaire | runtime | `FRAG_LIGHT` | V M H U | AO, horizon, et rapport éclairement local / ciel (un tunnel ne reflète pas le ciel). |
| Micro-ombres | runtime | `FRAG_LIGHT` | tous | L'AO de texture masque le soleil rasant (en basse : AO moyenne constante). |
| Normales inclinées | non applicable | - | - | BAKE n'en produit pas. La carte est modulée par le ciel dans la direction de la normale. |
| Lumières ponctuelles | runtime | `FRAG_LIGHT` | V 2, M 2 à 4, H 4, U 8 (`T.dynLights`) | 1/d² avec fenêtre à la portée. |
| Spots, lumières rectangulaires | précalculé | BAKE | - | Pas de spot dynamique : `G.uDyn*` ne porte que des points. |
| Lumières surfaciques LTC | non applicable | - | - | Deux tables et 2 lectures de plus par pixel, sans source rectangulaire mobile dans le jeu. |
| Profils IES, gobos | non applicable | - | - | Aucun spot dynamique à moduler. L'ombre des nuages est le seul masque de lumière. |
| Ombre des nuages | runtime | `VERT_MAIN` | V M H U | Lue au sommet ; blanche tant que SKY n'a pas appelé `setCloudShadow`. |
| Éclairage par émission | runtime | couche `lava`, `glow`, façades | tous | Émission visible seulement ; la lumière projetée vient de BAKE. |
| Mipmapping | précalculé | `generer.py` | tous | Tous les niveaux sont dans les fichiers, filtrés en linéaire. |
| Streaming de textures | équivalent | `materials/textures.js` | tous | Une couche n'est téléchargée que si un matériau la demande. Pas de streaming par mip. |
| Texturation virtuelle, virtuelle temps réel | non applicable | - | - | Pas de textures creuses ni de retour GPU bon marché en WebGL2. |
| Rendu sans liaison | équivalent | `sampler2DArray` | tous | Deux tableaux de 26 tranches : toutes les couches sans changer de texture. |
| Mise en cache des shaders | équivalent | `customProgramCacheKey` | tous | Mêmes options = même programme ; couches et couleurs sont des uniforms. Le cache disque est celui du navigateur. |

## Lectures de texture par pixel

Hors ombres dynamiques (PIPE) et hors textures propres à l'appelant (`map`, `normalMap`...), comptées dans le code.

| Cas | B | V et M | H | U |
|---|---|---|---|---|
| Triplanaire, une ou deux couches | 1 | 4 + 1 macro | 8 + 1 macro + 1 détail | idem + 1 à 15 (POM proche) |
| `uv` ou `world`, une couche | 1 | 2 + 1 macro | 4 + 1 macro + 1 détail | idem + 1 à 15 |
| Seconde couche en `uv` ou `world` | +1 | +2 | +4 | +4 |
| Environnement | 0 | 1 | 2 (+2 vernis) | 2 (+2 vernis) |
| Carte d'éclairage | 1 | 1 | 1 | 1 |
| **Roche ou falaise avec carte d'éclairage** | **2** | **7** | **13** | **13 à 28** |
| Chaussée de BAKE (`map`, `normalMap`, `roughnessMap` + détail) | 4 au plus | 8 | 12 | 12 à 27 |

## Fichiers et mémoire

| Fichiers | Taille | Chargés par |
|---|---|---|
| `<couche>.a.1024.ktx2` (26), ETC1S, albédo + hauteur | 7,5 Mo | H, U |
| `<couche>.a.512.ktx2` (26), ETC1S | 2,3 Mo | B, V, M |
| `<couche>.n.512.ktx2` (26), UASTC, normale xy + rugosité + occlusion | 7,0 Mo | V, M, H, U |
| `decals.a.ktx2`, `decals.n.ktx2` | 0,4 Mo | V, M, H, U |
| Transcodeur Basis (`lib/libs/basis`, 0,6 Mo) et chargeur | 0,7 Mo | tous |

Total : 17,3 Mo, au-dessus des 15 Mo visés. Une couche coûte environ 0,56 Mo en 1024 et 0,36 Mo en 512 ; un circuit en demande 6 à 11, soit
3,4 à 6,2 Mo en H et U, 2,2 à 4 Mo en V et M, 0,5 à 1 Mo en B. Les couches déjà chargées restent en mémoire d'un circuit à l'autre.

Mémoire vidéo mesurée (`textureStats()`, formats BC7 du rendu logiciel, 8 bits par texel ; ASTC 4x4 et ETC2 EAC ont le même poids) :
43,3 Mo en H et U, 17,3 Mo en V et M, 8,7 Mo en B. Les tableaux sont alloués en entier, quel que soit le nombre de couches chargées.
Sans compression, il faudrait quatre fois plus. Un appareil sans format compressé reçoit du RGBA8 : quatre fois plus de mémoire.

Tant qu'une tranche n'est pas arrivée, le shader lit la couleur, la rugosité et la hauteur moyennes de la couche (`layers.js`).
En cas d'échec (fichier absent, transcodeur bloqué), ces moyennes restent et un message est écrit dans la console : rien n'attend.

## Régénérer

```
npm i basisu@1.16.3        # dans un dossier à part ; numpy, scipy et Pillow pour Python
BASISU=<...>/basisu PYTHONDONTWRITEBYTECODE=1 python3 tools/textures/generer.py --procs 3 [couche ... | decals]
```
Tout est calculé, sans aucune image extérieure. `apercu.py` fait une planche éclairée des couches. `js/gfx/materials/layers.js` est généré : ne pas l'éditer.

## API

```js
import { pbr, setLayer, setCloudShadow, preloadTextures, texturesReady, textureStats, LAYERS } from './gfx/materials/index.js';
```
- `pbr(params)` : champs du contrat, plus `layer2`, `blend: 'attribute'` (`aBlend`), `normalK`, `tint` (0 : couleur propre de la texture), `topBias`,
  `translucency`, `sss`, `sssColor`, `moss`, `curvature: true` (déclare `aCurv`), `weather: false`, `hooks`.
- `hooks = { key, uniforms, vertPars, vert, fragPars, base, post, light }` : GLSL inséré avant la texture (`hrBase`), après (`hrNw`, `hrAO`,
  `roughnessFactor`...) ou après la lumière. `key` identifie le programme.
- `toon()` avec les seuls champs d'origine choisit sa couche au premier rendu (`classify.js`) ; dès qu'un champ de `pbr` est donné, rien n'est ajouté.
- `texturesReady(ms = 6000)` : promesse toujours tenue, au plus tard après `ms`.
- `decals.build()`, `decals.add(genre, pos, normale, taille, rotation, durée, opacité)`, `decals.clear()`, `decals.dispose()`. Genres : `brulure`,
  `impact`, `fissure`, `huile`, `eraflure`, `fleche`, `bande`, `poussiere`.

## Demandes d'intégration

**PIPE**, `js/main.js`, fin de `buildWorld` (les vraies textures sont là avant la compilation et le rodage) :
```js
import { preloadTextures, texturesReady } from './gfx/materials/index.js';
await texturesReady();
```
et, pour les décalcomanies, après `scene.add(track.build())` :
```js
import { decals } from './gfx/materials/decals.js';
scene.add(decals.build());
```
`js/gfx/shadows.js` : une texture de profondeur jamais rendue fait échouer tous les dessins (« Mismatch between texture format and sampler type »). `update()`
sort avant tout rendu si aucun objet mobile n'est proche ou si le soleil est sous l'horizon. À la fin de `ensure`, avec `renderer` en argument :
```js
renderer.initRenderTarget(this.rt);
```

**VFX** : `decals.add('brulure', point, normale, 5, angle, 30)` aux impacts et explosions.

**SKY** : `setCloudShadow(cloudShadowTexture)` une fois, après la création de la texture. Écrire `G.uSkySH` avant la création des matériaux.

**GEO, VFX** : un matériau partagé entre plusieurs objets ou conservé entre deux circuits doit porter `userData.shared = true`.

**BAKE** : la carte est lue comme demandé (`v * v * uLightMapScale`, soleil en alpha, relief modulé de 0,5 à 1,6). Les veines (6 x `glow`) et les fenêtres
proches (6 x `glow`) suivent `EMISSION`. À cette intensité, les pièces en trompe-l'oeil sont presque blanches après tone mapping : diviser par deux des
deux côtés (`scene.mjs`, ligne `lit`, et `FACADE_BASE`) les rendrait lisibles. Les façades lointaines sont volontairement moins lumineuses que le précalcul.

## Mesures (`tools/shot.mjs`, avec PIPE, FEEL et BAKE fusionnés, sans GEO, VFX ni SKY)

| Circuit, palier | Appels | Triangles | Programmes | Erreurs |
|---|---|---|---|---|
| Oumzara, ultra, canyon | 66 | 299 726 | 44 | 0 |
| Orokhal, haute | 107 | 181 617 | 41 | 0 |
| Ixmaru, haute | 195 | 282 469 | 43 | 0 |
| Nexahl, hangar, haute | 70 | 99 808 | 40 | 0 |
| Kaldrun, moyenne, cockpit | 157 | 167 362 | 42 | 0 |
| Nexahl, vr | 145 | 92 997 | 25 | 0 |
| Ixmaru, basse | 144 | 184 458 | 27 | 0 |

Les matériaux n'ajoutent aucun appel ni triangle, sauf un appel pour les décalcomanies. Les programmes comptent tout le jeu.
Textures absentes ou transcodeur introuvable : testés, la partie se charge et s'affiche avec les couleurs moyennes.

## Limites connues

- Rendu logiciel uniquement : ni temps GPU, ni essai sur téléphone ou casque. Les formats ASTC et ETC2 n'ont pas pu être essayés (BC7 seulement).
- Normales en 512 à tous les paliers : en 1024, elles pesaient à elles seules 34 Mo.
- En moyenne et en vr, pas d'anti-répétition : le motif des couches très régulières se devine au loin sur de grandes surfaces planes.
- En basse, un seul plan de projection : étirements sur les pentes et jointure nette entre plans. L'occlusion est une constante.
- Le choix automatique d'une couche est une estimation d'après la couleur : tout objet important doit donner `layer`.
- Tant que PIPE n'attend pas `texturesReady()`, les textures peuvent apparaître quelques instants après le début.
- Changer de palier recharge les couches ; les matériaux existants gardent leurs `#define` jusqu'à la reconstruction du circuit.
- La compensation multi-diffusion du lobe direct est approchée (facteur d'énergie calculé avec l'angle de vue seulement).
- Sheen, vernis, iridescence et anisotropie n'existent qu'en haute et ultra.
