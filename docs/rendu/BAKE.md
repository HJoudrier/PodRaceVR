# Lot BAKE : éclairage précalculé, piste, falaises et tunnels

## Vue d'ensemble

```
js/track.js + sections.js ──> géométrie + lmuv ──┬──> jeu (G.uLightMap, sondes)
        (gfx/bakeAtlas.js : même découpage)      │            ▲
                                                 └──> tools/bake ──> assets/bake/<id>.bin
```

- `node tools/bake/bake.mjs --tracks a,b` ou `--all` ; options `--spp 96` (rayons par texel), `--workers 3`, `--out DIR`, `--quiet`.
- `node tools/bake/test.mjs [circuit]` : BVH contre force brute, four fermé, ciel uniforme, absence de fuite, codec, atlas, absence de NaN.
- `?bakeview` dans l'URL : n'affiche que la lumière précalculée sur la couleur des matériaux ; `?bakeview=blanc` : sur du gris neutre.
- Lumière : `js/gfx/atmosphere/model.js` (lot SKY) s'il existe : `sunLight` pour le soleil, `skyRadiance` pour le ciel vu par les rayons
  (table 128 x 128), `skySH` pour les nappes. Sinon, lumière dérivée des champs du thème. Le journal dit laquelle a servi.
- Relief : `env.heightAt` ; ombres des décors : `env.props.sets` (lot GEO) s'il existe, plus tout maillage `userData.bakeStatic`.
- À relancer dès que changent : le tracé, un thème, `track.js`, `sections.js`, le relief (`heightAt`) ou un décor marqué `bakeStatic`.
  Le jeu compare une empreinte (tracé, thème, taille de carte) et l'écrit dans la console si elle diffère, sans s'arrêter.
  L'empreinte **ne voit pas** une retouche de forme dans `track.js` ni dans un décor : relancer à la main dans ce cas.

### Format (`js/gfx/bakeCodec.js`)
Un fichier gzip par circuit, sans image. Carte de 2048 x 816 à 2048 x 1440 texels :
indirect à demi-résolution (luminance) et quart de résolution (chrominance), soleil à pleine résolution (6 bits), sondes.
En mémoire graphique : une texture RVBA8 à trois niveaux de mipmap, soit 8,8 à 15,5 Mo.
Densité : piste 0,6 m par texel en long et 0,3 à 0,8 m en travers, bas-côtés 1,25 m, falaises 0,8 m, tunnels 0,9 m, terrain 3 à 7 m
(plus lâche encore sous les pistes suspendues). L'indirect a une densité deux fois moindre.

### Méthode
Pour chaque texel : position, normale et albédo rastérisés depuis la géométrie du jeu ; soleil par 4 à 16 rayons d'ombre sur un disque de
0,009 rad ; luminaires visés un par un ; 24 rayons en cosinus dont l'impact est mémorisé, puis 7 itérations de rebond dans l'espace de la
carte ; débruitage ; 72 rayons de collecte finale qui lisent la radiosité convergée ; second débruitage. C'est donc un lancer de chemins
dont les sommets, après le premier, sont lus dans un cache de radiance, et non un suivi de chemins complet et non biaisé.

### Mesures
Machine de développement, 4 cœurs partagés avec d'autres tâches, 3 fils, 96 rayons par texel, ciel et décors des lots SKY et GEO inclus :

| Circuit | Durée | Fichier | Texels enfouis remplacés |
|---|---|---|---|
| oumzara | 57 s | 292 Ko | 13,7 % |
| kaldrun | 60 s | 265 Ko | 8,2 % |
| ayurelle | 64 s | 212 Ko | 5,2 % |
| orokhal | 69 à 95 s | 383 Ko | 10,2 % |

Appels / triangles de la scène entière, même caméra, avant (03a7113) puis après, sans les autres lots :

| Vue | Avant | Après |
|---|---|---|
| oumzara, départ / canyon / 80 % | 26 / 26 / 51 appels, 292 / 290 / 301 k | 27 / 26 / 57 appels, 224 / 259 / 261 k |
| nexahl, départ / canyon / 80 % | 30 / 56 / 27 appels, 125 / 147 / 121 k | 31 / 55 / 27 appels, 75 / 75 / 67 k |
| orokhal, départ / canyon / 80 % | 41 / 46 / 58 appels, 222 / 211 / 200 k | 38 / 48 / 60 appels, 163 / 207 / 159 k |

## Techniques

Paliers : « tous » = basse, moyenne, vr, haute, ultra (la carte ne coûte qu'une lecture de texture).

| Technique | Statut | Où | Paliers | Remarque |
|---|---|---|---|---|
| Illumination globale (GI) | précalculé | `tools/bake`, `gfx/bake.js` | tous | diffuse, géométrie statique du circuit |
| GI en temps réel | équivalent | `bake.probe` (`_bounce`) | tous | un seul rebond analytique au sol des lumières dynamiques, et seulement sur les objets mobiles ; le décor n'en reçoit pas |
| GI précalculée | précalculé | `tools/bake/bake.mjs` | tous | 16 circuits |
| Cartes d'éclairage | précalculé | `gfx/bakeAtlas.js`, attribut `lmuv` | tous | RVB indirect, A soleil |
| Sondes lumineuses | précalculé | `bake.probe`, `bake.sample` | tous | 4 positions latérales x 3 hauteurs tous les ~12 m ; interpolation trilinéaire |
| Volumes d'irradiance | précalculé | idem | tous | volume courbe qui suit la piste ; hors de la piste, la carte du terrain prend le relais |
| DDGI | non applicable | | | exige des rayons à chaque image ; remplacé par les sondes précalculées |
| Cache de radiance | précalculé | `integrate.mjs` (`bounce`) | hors ligne | radiosité stockée par texel ; rien à l'exécution |
| GI par surfels | non applicable | | | les texels de la carte jouent ce rôle hors ligne |
| VXGI | non applicable | | | ni voxelisation ni écriture arbitraire en WebGL2, coût hors de portée du mobile |
| SSGI | non applicable | | | passe plein écran, interdite en VR et sur mobile ; ferait double emploi avec la carte |
| GI hybride de type Lumen | non applicable | | | rien d'équivalent en WebGL2 |
| Éclairage indirect à rebonds multiples | précalculé | `solve` | tous | 7 itérations puis collecte finale |
| Transfert de couleur | précalculé | `surface` | tous | albédo par strate ; saturation réduite de 32 % pour les rebonds (les couleurs des thèmes sont trop pures) |
| Occlusion de l'éclairage du ciel | précalculé | `gather` | tous | incluse dans RVB, non séparée du rebond |
| Normales inclinées | non applicable | | | non stockées ; L1 des sondes pour les mobiles ; correction conseillée à MAT ci-dessous pour le décor |
| Harmoniques sphériques | précalculé | sondes ordre 1, ciel ordre 2 | tous | convention de `THREE.LightProbe` |
| Portails lumineux | non applicable | | | les entrées de tunnel sont échantillonnées par les rayons ordinaires, bruit suffisamment faible après débruitage |
| Échantillonnage de nombreuses lumières | précalculé | `lampsAt`, `lampGrid` | tous | jusqu'à ~3 000 sources par circuit, grille spatiale, toutes les sources utiles testées |
| ReSTIR | non applicable | | | utile avec un rayon par pixel et par image ; ici toutes les sources sont visées |
| Éclairage stochastique de type MegaLights | non applicable | | | même raison |
| Prévention des fuites de lumière | précalculé | `gather`, `nearestValid` | tous | rayons vers un dos de face rejetés, texels et sondes enfouis remplacés par leur voisin, marges de 4 texels, mipmaps limitées à 3 |
| AO précalculée | précalculé | `gather` | tous | conséquence des rayons du ciel, pas de carte séparée |
| AO tracée par rayons | précalculé | idem | hors ligne | |
| AO par champs de distance | non applicable | | | pas de champ de distance ; l'AO est déjà tracée |
| Ombres par champs de distance | non applicable | | | idem |
| Ombres tracées par rayons | précalculé | `sun` | tous | soleil sur décor statique, pénombre réelle |
| Ray tracing matériel | non applicable | | | absent de WebGL2 |
| Requêtes de rayons | non applicable | | | idem ; `Tracer.closest` et `any` tournent sur processeur, hors ligne |
| BVH | précalculé | `bvh.mjs` | hors ligne | SAH par paquets, 16 classes |
| TLAS / BLAS | non applicable | | | un seul niveau : la scène statique tient dans 0,2 à 0,8 M triangles |
| RTGI | équivalent | précalculé | tous | GI tracée hors ligne, statique |
| Reflets RT | non applicable | | | la carte est purement diffuse |
| Ombres RT | équivalent | canal A | tous | statiques ; les ombres des mobiles relèvent de PIPE |
| Translucidité RT | non applicable | | | toutes les surfaces du précalcul sont opaques |
| Caustiques RT | non applicable | | | transport diffus seulement |
| Path tracing | précalculé | `integrate.mjs` | hors ligne | avec cache de radiance (voir Méthode) |
| Débruitage | précalculé | `denoise` | hors ligne | filtre à trous en 3 passes, guidé par plan tangent, normale et luminance |
| SVGF / débruiteur temporel | non applicable | | | pas d'image animée ; seule la partie spatiale est reprise, sans estimation de variance |
| Débruitage de type NRD | non applicable | | | bibliothèque pour ray tracing temps réel |
| Échantillonnage par importance | précalculé | `cosineDir`, `lampsAt` | hors ligne | cosinus + sources explicites |
| Échantillonnage à bruit bleu | équivalent | `sampling.mjs` | hors ligne | suite R2 décalée par un motif R2 : spectre proche, pas un vrai masque de bruit bleu |
| Biseautage / chanfrein | runtime | `buildDecks`, `buildRails`, `frustum`, `lathe` | tous | dans les profils |
| Normales pondérées | runtime | `gridNormals` | tous | différences centrées, donc pondérées par l'étendue des faces |
| Groupes de lissage | runtime | `crease` | tous | colonnes doublées sur les arêtes franches |
| Détails de silhouette | runtime | `rockProfile`, `sweepTube` | tous | bancs durs en surplomb, fissures, éboulis |
| Génération de routes | runtime | `buildRoad` | tous | bombé et dévers visuels jamais au-dessus du plan de roulage physique |
| Outils de spline | runtime | `Track` | tous | Catmull-Rom centripète, repères interpolés (`frameAt`) ; pas d'éditeur |
| Génération procédurale (piste) | runtime | `track.js`, `trackTextures.js` | tous | déterministe |
| Éclairages pratiques / motivés des tunnels | précalculé | `sections.js` (`addLamp`) | tous | appliques, plafonniers et liserés de barrière éclairent vraiment le décor |

Élimination et niveaux de détail : `js/trackMesh.js` (`RangeLOD`). Trois niveaux raccordés sans fissure, tronçons de ~120 m, tronçons
consécutifs fusionnés en une plage : 10 à 21 appels pour tout le circuit dans les vues contrôlées.

## Demandes d'intégration

**MAT** : lecture de la carte (`lightmap: true`). `lmuv` est un `vec2` normalisé (16 bits), à passer en `highp`.
```glsl
// sommet
attribute vec2 lmuv; varying highp vec2 vLmUv;            // vLmUv = lmuv;
// fragment
uniform sampler2D uLightMap; uniform float uLightMapScale; // G.uLightMap, G.uLightMapScale (mêmes objets)
vec4 lm = texture2D(uLightMap, vLmUv);
vec3 Eind = lm.rgb * lm.rgb * uLightMapScale;              // éclairement, même unité que `irradiance` de three
float sunVis = lm.a;                                       // multiplie uSunColor * max(dot(N, uSunDir), 0.0)
// diffus = albedo * RECIPROCAL_PI * (Eind * ao + uSunColor * NdotL * sunVis * ...)
```
La carte n'est pas directionnelle : sans correction, le relief des normal maps disparaît à l'ombre. Correction conseillée, avec
`skyE(n)` = éclairement du ciel `uSkySH`, `Ng` = normale lissée, `N` = normale de la normal map :
```glsl
float l1 = dot(skyE(N), vec3(0.33)), l0 = dot(skyE(Ng), vec3(0.33));
Eind *= clamp(l1 / max(l0, 1e-3), 0.5, 1.6);
float specOcc = clamp(dot(Eind, vec3(0.33)) / max(l1, 1e-3), 0.0, 1.0); // occlusion du spéculaire d'environnement
```
- `glow` de `rockMaterial` : émettre `couleur de strate x glow x 6`, et `lit x glow x 6` pour les fenêtres de `facadeMaterial` : c'est ce que suppose
  le précalcul (`EMISSION` dans `tools/bake/scene.mjs`).
- Mes matériaux de piste passent `map`, `normalMap`, `roughnessMap` (G = rugosité, R = occlusion) **et** `layer` : `map` doit rester la couleur,
  `layer` n'apporte que le détail.
- `track.js` transmet les champs du contrat dès que `toon({})` renvoie un `MeshStandardMaterial`.

**GEO** : terrain. `Track.build()` est appelé avant `buildTerrain`, `bake.terrainUV` est donc prêt.
```js
import { bake } from '../gfx/bake.js';
const uv = { x: 0, y: 0 }, lm = new Float32Array(p.count * 2);
for (let i = 0; i < p.count; i++) { bake.terrainUV(p.getX(i), p.getZ(i), uv); lm[i * 2] = uv.x; lm[i * 2 + 1] = uv.y; }
g.setAttribute('lmuv', new THREE.BufferAttribute(lm, 2)); // + lightmap: true dans le matériau
```
- Décors fixes qui doivent projeter une ombre précalculée : `mesh.userData.bakeStatic = true` (et `mesh.userData.bakeCount = n` pour ne compter
  que les n premières instances, celles présentes à tous les paliers). La zone de départ est prise par défaut (`bakeStatic = false` pour exclure).
- `buildStartArea`, `buildTerrain` et `buildProps` doivent s'exécuter dans Node (sans WebGL) ; sinon ils sont ignorés avec un message.
- `env.props.sets[k]` : le précalcul lit `n`, `m` (matrices), `r` (rayon) et `lists[dernier].meshes`. Garder ces champs.

**SKY** : rien à faire. `bake.load` rend un éclairage neutre si `theme.time.variant` est défini (`?heure=...`). L'empreinte contient
`theme.time` et `theme.atmosphere` : changer l'un d'eux demande un nouveau précalcul.

**PIPE** : dans `buildWorld`, après la construction de `env` : `bake.checkTerrain(env);` (avertit si le relief a changé depuis le
précalcul ; sans précalcul, recolore la carte neutre avec le ciel, inconnu au moment du chargement).

## Limites connues
- orokhal est sombre et très rouge dans `?bakeview` : la roche y est presque noire et la lave est la source principale. À doser par
  l'exposition du circuit, pas par le précalcul.
- Les fichiers `assets/bake` livrés avec ce lot datent d'avant la fusion (lumière du thème, sans décors) : ils sont signalés périmés et
  doivent être recalculés une fois tous les lots réunis.
- Le soleil et le ciel sont figés dans la carte : l'heure de la journée ne peut pas changer sans relancer le précalcul. Le soleil direct
  (canal A) se recolore, mais ni sa direction ni le rebond ne suivent.
- Lumière purement diffuse et non directionnelle.
- Barrières, balises, nervures, luminaires et éboulis n'ont pas de texel propre : ils lisent celui de la piste ou de la falaise voisine.
- Terrain : 3 à 7 m par texel, les ombres y sont floues au-delà des bas-côtés.
- Ombres des décors : calculées à la densité 0,75. En haute et ultra, le quart restant n'a pas d'ombre précalculée ; en basse
  (densité 0,5), quelques ombres n'ont plus d'objet. Les cailloux de moins de 1,2 m de rayon n'en ont pas. Le feuillage est approché
  par des cartes opaques réduites de moitié, pas par sa vraie transparence.
- Les objets touchés par un rayon renvoient la lumière du sol à leur pied, pas la leur : le rebond d'un grand rocher est approximatif.
- Sur karrokhesh, un poste de pillard (échantillon 1963) se trouve 2,6 m sous la roche visible.
- Les bannières sont immobiles.
