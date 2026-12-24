# GEO : géométrie, végétation, terrain, zone de départ

Fichiers : `js/props.js` (catalogue), `js/world/{terrain,scatter,startArea}.js`, `js/environment.js`, `js/gfx/geo/**`, `tools/geo/**`.

## Principes

- **Tout est procédural** : aucun modèle externe. Les rochers sont sculptés et simplifiés hors ligne (`tools/geo/rocks.mjs` -> `rockData.js`, 15 ko) ;
  le reste est modelé au chargement par un petit modeleur (`builder.js`), une seule fois par session (`memo`).
- **Une liste d'instances par maillage** : les instances visibles sont compactées à chaque déplacement de la caméra ; le nombre d'appels dépend
  du nombre de modèles différents à l'écran, pas du nombre d'objets.
- **Relief pur** : `env.heightAt(x, z)` ne dépend ni du palier, ni du DOM, ni de WebGL. `tools/bake` peut l'appeler dans Node.
- **Placement stable** : une graine par type et un tirage indépendant par candidat ; baisser la densité garde un préfixe des mêmes positions.

## Techniques

Statut : *runtime*, *précalculé*, *équivalent* (lequel) ou *non applicable* (pourquoi).

| Technique | Statut | Où | Paliers | Remarque |
|---|---|---|---|---|
| LOD | runtime | `lod.js` | tous | 2 ou 3 maillages, puis imposteur pour les arbres et champignons géants ; distances réglées par `T.impostorDist` et `T.lodBias` |
| HLOD | équivalent : imposteurs | `impostor.js` | tous | un groupe d'arbres lointains = un seul appel de dessin ; pas de maillage fusionné par zone |
| Géométrie virtuelle (type Nanite) | non applicable | | | exige compute shaders et tampons de stockage, absents de WebGL2 |
| Meshlets, élimination par clusters | non applicable | | | pas de mesh shaders ; l'élimination se fait par cellule de 160 m et par instance |
| Rendu piloté par le GPU | non applicable | | | pas de compute ; compactage fait par le processeur |
| Dessin indirect | non applicable | | | absent de WebGL2 |
| Instanciation | runtime | `lod.js`, `grass.js`, `startArea.js` | tous | décors, herbe, foule, feux |
| Maillages instanciés hiérarchiques | runtime | `lod.js` | tous | circuit -> cellule de 160 m -> instance ; test complet évité si la cellule est entièrement visible |
| Imposteurs | précalculé | `impostor.js` | tous | atlas albédo + normale capturé une fois au premier rendu, éclairé en direct |
| Imposteurs octaédriques | équivalent : 8 azimuts | `impostor.js` | tous | la caméra reste près du sol : des vues d'en haut ne serviraient jamais ; fondu entre azimuts en haute et ultra, tramé ailleurs |
| Panneaux (billboards) | runtime | `impostor.js`, `props/clouds.js` | tous | tournés vers la caméra autour de la verticale |
| Simplification des maillages | précalculé | `tools/geo/rocks.mjs` | tous | quadriques d'erreur (QEM) pour les rochers ; les autres modèles sont régénérés avec moins de segments |
| Biseautage | précalculé | `builder.js` (`box`) | tous | chanfreins sur les pièces construites |
| Normales pondérées | précalculé | `process.js`, `builder.js` | tous | pondérées par la surface |
| Groupes de lissage | précalculé | `process.js` (`shadeMesh`) | tous | arêtes vives au-delà d'un angle |
| Détails de silhouette | précalculé | `props/*.js` | tous | plans de clivage, corniches, racines, antennes, garde-corps |
| Kitbashing | équivalent : assemblage procédural | `props/built.js` | tous | épaves, ruines et tours composées des mêmes pièces |
| Ressources modulaires | précalculé | `props/built.js`, `startArea.js` | tous | poutre en treillis, toile, caisse, fût, citerne |
| Élimination par tronc de vue | runtime | `lod.js`, dalles de terrain | tous | cône élargi : une rotation de tête entre deux images ne découvre pas de trou |
| Élimination par occlusion | précalculé | `visibility.js` | tous | ensembles visibles par tronçon de piste (falaises, tunnels) ; calcul étalé, 1,5 ms par image au plus, après le départ |
| Occlusion Hi-Z | non applicable | | | relire la profondeur bloque le GPU mobile ; remplacée par la visibilité précalculée |
| Élimination selon la distance | runtime | `lod.js`, `grass.js`, `startArea.js` | tous | portée proportionnelle à la taille |
| Streaming | équivalent : recyclage | `grass.js` | sauf basse | seule la couverture au sol suit la caméra ; le reste d'un circuit tient en mémoire |
| Vent dans la végétation | runtime | `mat.js`, `grass.js` | tous | `G.uWind`, rafales qui traversent le décor |
| Vent sur les sommets | runtime | `mat.js` | tous | tronc, branche, feuille |
| Pivot Painter | équivalent : `aWind` | `builder.js`, `mat.js` | tous | phase, souplesse et bord peints au sommet ; pas de texture de pivots |
| Instanciation de l'herbe | runtime | `grass.js` | sauf basse | tronçons recyclés, densité `T.grass`, un appel pour l'herbe et un pour les cailloux |
| Interaction avec l'herbe | runtime | `grass.js` | sauf basse | pliage au passage des glisseurs (8 capsules `G.uCaps`), sans traînée persistante |
| Imposteurs d'arbres | précalculé | `impostor.js` | tous | voir plus haut |
| Translucidité du feuillage | runtime (lot MAT) | `mat.js` | selon MAT | champ `foliage` ; sans le lot MAT, simple éclairage diffus |
| Rétroéclairage des feuilles | runtime (lot MAT) | `mat.js` | selon MAT | le lustre rasant est coupé, sinon les houppiers blanchissent à contre-jour |
| Alpha-to-coverage | runtime | `mat.js`, `grass.js`, `impostor.js` | `T.msaa > 0` | mipmaps à couverture d'alpha conservée : le feuillage ne s'éclaircit pas au loin |
| Transition LOD tramée | runtime | `impostor.js` | tous | l'imposteur apparaît tramé par-dessus le maillage et s'efface tramé dans la brume ; entre deux maillages, les cartes de feuilles rétrécissent ou grandissent |
| Répartition procédurale | précalculé (au chargement) | `scatter.js` | tous | bosquets par bruit, espacement, pente, eau |
| Règles de biome | précalculé (au chargement) | `biomes.js` | tous | relief, couches, flore et débris par circuit |
| Couverture végétale au sol | runtime | `grass.js` | sauf basse | herbe, fougères, roseaux, fleurs, touffes sèches |
| Répartition des rochers et débris | précalculé (au chargement) | `scatter.js` | tous | champs de blocs, éboulis au pied des rochers |
| Mélange des terrains | runtime (lot MAT) | `terrain.js` | tous | `aBlend` : poids par sommet entre deux couches |
| Couches de paysage | équivalent : 2 couches + teinte | `terrain.js` | tous | base, puis pente, creux ou végétation selon le biome ; les autres variations passent par la couleur au sommet |
| Partitionnement du monde | runtime | `terrain.js`, `lod.js` | tous | dalles de terrain et cellules de décor |
| Streaming de monde ouvert | non applicable | | | un circuit de 6 à 8 km est chargé en entier derrière l'écran de chargement |
| PCG | précalculé (au chargement) | `scatter.js`, `props/*.js` | tous | formes et placement |
| Couches de données | non applicable | | | un seul état du monde par circuit |
| Instances de niveau | non applicable | | | pas de niveau imbriqué ; la répétition passe par l'instanciation |
| Sculpture du terrain | équivalent : fonctions de relief | `terrain.js` (`Relief`) | tous | dunes à crête vive, gradins, coulées, sastrugi, ravines, marais |
| Mise en scène de l'environnement | précalculé (au chargement) | `startArea.js`, `biomes.js` | tous | |
| Narration environnementale | précalculé (au chargement) | `startArea.js` | tous | ateliers, réacteur suspendu, carcasses de glisseurs, dômes habités |
| Composition | précalculé (au chargement) | `scatter.js` | tous | trois plans : sous-bois, décor proche, silhouettes lointaines |
| Lignes directrices | précalculé (au chargement) | `startArea.js` | tous | mâts, oriflammes, câbles et tribunes convergent vers le portique |
| Lisibilité des silhouettes | précalculé | `props/*.js` | tous | un volume dominant par espèce ; rien de haut à moins de quelques mètres de la piste |
| Repères d'échelle | précalculé (au chargement) | `startArea.js` | tous | spectateurs, échelles, garde-corps, portes, fûts |
| Encombrement, accessoires | précalculé (au chargement) | `startArea.js` | tous | caisses, fûts, établis, citernes |
| Regroupement des appels de dessin | runtime | `lod.js`, `startArea.js` | tous | listes partagées entre entrées de même modèle ; zone de départ fusionnée en 4 maillages |

## Interfaces

- `buildTerrain`, `buildProps` : construction d'un bloc ; `terrainSteps`, `propsSteps` : les mêmes, étape par étape.
- `env.build()` : construction synchrone. `await env.buildAsync()` : la même, qui rend la main au navigateur entre les étapes.
- `env.heightAt(x, z)`, `env.baseline`, `env.terrainTiles`, `env.biome`.
- `placeProps(env)` (`js/world/scatter.js`) : placements purs, utilisables dans Node : `[{ type, P, def, n, x, y, z, yaw, sx, sy, sz, ... }]`.
- `showcase(env, type)` : vitrine d'un décor, utilisée par `tools/geo/view.mjs --prop type`.
- `geoMat`, `chain`, `leafSurface` (`js/gfx/geo/mat.js`) : passage vers `toon()`/`pbr()` et enchaînement de modifications de shader.
- Attributs : `aGI` (instances), `aWind`, `aCurv`, `aCard`, `aBlend` et `lmuv` (terrain, si `bake.terrainUV` existe au moment de la construction).

## Mesures

Jeu complet, 16 circuits, vue de course peu après le départ (`tools/shot.mjs`), aucune erreur de shader ni de console.
La part GEO est un maximum (dalles éliminées ensuite hors champ comprises) et ne compte que la passe principale.

| Palier | Appels GEO | Triangles GEO | Appels, image entière | Triangles max, image entière | Circuits au-dessus du budget d'appels |
|---|---|---|---|---|---|
| basse | 11 à 28 | 19 577 à 76 954 | 77 à 151 (budget 90) | 197 763 (budget 200 000) | 14 sur 16 |
| vr | 11 à 37 | 28 815 à 104 729 | 78 à 154 (budget 110) | 189 151 (budget 350 000) | 7 sur 16 |
| moyenne | 11 à 36 | 28 815 à 103 625 | 71 à 183 (budget 130) | 244 387 (budget 380 000) | 11 sur 16 |
| haute | 13 à 50 | 38 949 à 155 808 | 149 à 243 (budget 260) | 251 390 (budget 900 000) | 0 sur 16 |

- **Triangles** : budget tenu sur les 16 vues de chaque palier. Le plus serré est karrokhesh en basse.
- **Appels** : la part GEO reste sous la moitié du budget, mais l'image entière le dépasse souvent. Les glisseurs en sont la cause principale :
  environ 110 objets visibles avant élimination hors champ, pour six glisseurs.
- **`Environment.build()`** (palier moyenne, trois circuits, processeur de bureau partagé avec d'autres tâches) : 350 à 590 ms au premier
  circuit d'une session, puis 130 à 380 ms ; avant ce lot, 110 à 170 ms puis 75 à 125 ms. `buildAsync()` découpe ce travail :
  l'étape la plus longue dure 70 à 160 ms au premier circuit. Non mesuré sur téléphone.

## Demandes d'intégration

1. **Écran de chargement fluide** (`js/main.js`, `buildWorld`) :
   `env = await new Environment(scene, track, { density: T.density }).buildAsync();` au lieu de `.build()`.
2. **PIPE** (`js/gfx/shadows.js`, `update`) : juste après `this.ensure();`, ajouter
   `if (this.rt && this.inited !== this.rt) { renderer.initRenderTarget(this.rt); this.inited = this.rt; }`.
   Tant qu'aucun projeteur n'est proche, l'atlas n'est pas créé sur le GPU : avec les matériaux de MAT, toute la scène disparaît
   (« Mismatch between texture format and sampler type »). Reproduit, puis corrigé de cette façon, dans le banc `tools/geo/view.mjs`.
3. **BAKE** : relancer `tools/bake/bake.mjs --all` après la fusion. Avec les fichiers du commit 2c25fc7, `bake.checkTerrain` signale un relief
   périmé sur 12 circuits sur 16. `buildTerrain(env)`, `buildProps(env)` et `buildStartArea(env)` restent synchrones ; `env.props.sets[k]`
   garde `n`, `m`, `r` et `lists[].meshes` (lecture vérifiée avec `tools/bake/scene.mjs`).
4. **MAT** : garder les ancrages `<common>`, `<begin_vertex>`, `<beginnormal_vertex>`, `<uv_vertex>`, `<map_fragment>`, `<normal_fragment_begin>`,
   `<normal_fragment_maps>` et `<lights_physical_fragment>` dans le shader de `pbr`. GEO n'envoie jamais le champ `wind` : son vent est dans `mat.js`.
   Champs utilisés en plus du contrat : `layer2`, `blend: 'attribute'` et `translucency`.
5. **MAT** : quand `toon()` est devenu `pbr`, `contract()` et les replis de `geoMat()` (`js/gfx/geo/mat.js`) deviennent inutiles et peuvent être retirés.

## Limites connues

- Sans le lot MAT, les matériaux sont des `MeshStandardMaterial` sans textures : les surfaces proches paraissent lisses.
- Les imposteurs n'ont pas de parallaxe : vus de très près, ils seraient plats. La distance de bascule l'évite sur la piste, pas en caméra libre.
- Les touffes d'herbe sont trois plans croisés : la répétition se voit à l'arrêt, au ras du sol.
- L'herbe se relève dès que le glisseur est passé : aucune trace persistante.
- Pendant les premières secondes d'un circuit à falaises ou tunnels, la visibilité précalculée n'est pas prête partout : plus d'appels, jamais de trou.
- Les spectateurs sont des silhouettes d'une quarantaine de triangles, faites pour être vues à plus de 15 m.
- Budget d'appels de l'image entière dépassé sur une partie des circuits : voir les mesures ci-dessus.
- Au palier basse, chaque décor n'a qu'une variante : son ombre précalculée peut venir de l'autre variante, à la même place.
