# Bilan de la liste demandée

345 techniques. Les détails (fichiers, paliers, limites) sont dans la fiche de chaque lot.

| Statut | Nombre | Sens |
|---|---|---|
| temps réel | 162 | calculé pendant la course |
| précalculé | 66 | calculé hors ligne ou une fois au chargement |
| équivalent | 51 | autre méthode, effet comparable, dite dans la remarque |
| non applicable | 61 | impossible en WebGL2, ou inutile à ce jeu ; raison dans la remarque |
| non fait | 5 | possible, mais pas réalisé |

## Éclairage

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Illumination globale (GI) | précalculé | [BAKE](BAKE.md) | diffuse, géométrie statique du circuit |
| GI en temps réel | équivalent | [BAKE](BAKE.md) | un seul rebond analytique au sol des lumières dynamiques, et seulement sur les objets mobiles ; le décor n'en reçoit pas |
| GI précalculée | précalculé | [BAKE](BAKE.md) | 16 circuits |
| Cartes d'éclairage | précalculé | [BAKE](BAKE.md) | RVB indirect, A soleil |
| Sondes lumineuses | précalculé | [BAKE](BAKE.md) | 4 positions latérales x 3 hauteurs tous les ~12 m ; interpolation trilinéaire |
| Volumes d'irradiance | précalculé | [BAKE](BAKE.md) | volume courbe qui suit la piste ; hors de la piste, la carte du terrain prend le relais |
| DDGI | non applicable | [BAKE](BAKE.md) | exige des rayons à chaque image ; remplacé par les sondes précalculées |
| Cache de radiance | précalculé | [BAKE](BAKE.md) | radiosité stockée par texel ; rien à l'exécution |
| GI par surfels | non applicable | [BAKE](BAKE.md) | les texels de la carte jouent ce rôle hors ligne |
| GI par voxels (VXGI) | non applicable | [BAKE](BAKE.md) | ni voxelisation ni écriture arbitraire en WebGL2, coût hors de portée du mobile |
| GI en espace écran (SSGI) | non applicable | [BAKE](BAKE.md) | passe plein écran, interdite en VR et sur mobile ; ferait double emploi avec la carte |
| GI hybride de type Lumen | non applicable | [BAKE](BAKE.md) | rien d'équivalent en WebGL2 |
| Éclairage indirect à rebonds multiples | précalculé | [BAKE](BAKE.md) | 7 itérations puis collecte finale |
| Transfert de couleur | précalculé | [BAKE](BAKE.md) | albédo par strate ; saturation réduite de 32 % pour les rebonds (les couleurs des thèmes sont trop pures) |
| Éclairage du ciel | précalculé | [SKY](SKY.md) | table 128 x 128 calculée au chargement (environ 0,1 s de JavaScript sur ordinateur) |
| Occlusion de l'éclairage du ciel | précalculé | [BAKE](BAKE.md) | incluse dans RVB, non séparée du rebond |
| Normales inclinées | non applicable | [BAKE](BAKE.md) | non stockées ; L1 des sondes pour les mobiles ; correction conseillée à MAT ci-dessous pour le décor |
| Harmoniques sphériques (SH) | précalculé | [BAKE](BAKE.md) | convention de `THREE.LightProbe` |
| Éclairage basé sur une image (IBL) | précalculé | [SKY](SKY.md) | cube 256 du ciel complet (nuages, astres, relief, sol moyen), PMREM de three, `scene.environment` |
| Éclairage d'environnement HDRI | équivalent | [SKY](SKY.md) | l'image HDR est générée, pas photographiée : aucun fichier à charger |
| Soleil et ciel physiques | précalculé | [SKY](SKY.md) | diffusion simple intégrée + diffusion multiple isotrope (d'après Hillaire) ; ciel rehaussé de 1,4 (`skyGain`), choix artistique |
| Lumière directionnelle | temps réel | [SKY](SKY.md) | un seul soleil par planète ; lumières three conservées pour les matériaux qui ne lisent pas `G` |
| Lumières ponctuelles / spots / rectangulaires / surfaciques | précalculé | [MAT](MAT.md) | Pas de spot dynamique : `G.uDyn*` ne porte que des points. |
| Lumières surfaciques LTC | non applicable | [MAT](MAT.md) | Deux tables et 2 lectures de plus par pixel, sans source rectangulaire mobile dans le jeu. |
| Profils lumineux IES | non applicable | [MAT](MAT.md) | Aucun spot dynamique à moduler. L'ombre des nuages est le seul masque de lumière. |
| Fonctions de lumière / gobos / masques | non applicable | [MAT](MAT.md) | Aucun spot dynamique à moduler. L'ombre des nuages est le seul masque de lumière. |
| Éclairage par émission | temps réel | [MAT](MAT.md) | Émission visible seulement ; la lumière projetée vient de BAKE. |
| Éclairages pratiques | précalculé | [BAKE](BAKE.md) | appliques, plafonniers et liserés de barrière éclairent vraiment le décor |
| Éclairage motivé | précalculé | [BAKE](BAKE.md) | appliques, plafonniers et liserés de barrière éclairent vraiment le décor |
| Éclairage à trois points | équivalent | [SKY](SKY.md) | principale = soleil, appoint = ciel et sol, contre = soleil bas ou aréole de diffusion ; pas de lumières ajoutées |
| Contre-jour | temps réel | [SKY](SKY.md) | azimut défini par rapport au cap du départ : 18 à 44 degrés sur 10 planètes, latéral ailleurs |
| Réflecteur / lumière d'appoint | équivalent | [SKY](SKY.md) | le sol éclairé entre dans la moitié basse du ciel (SH et IBL) : il débouche les ombres |
| Portails lumineux | non applicable | [BAKE](BAKE.md) | les entrées de tunnel sont échantillonnées par les rayons ordinaires, bruit suffisamment faible après débruitage |
| Éclairage différé / direct par clusters | équivalent | [PIPE](PIPE.md) | Réserve triée : les 2 à 8 lumières les plus utiles sont évaluées par pixel. Suffit avec peu de lumières visibles à la fois. |
| Éclairage par tuiles | non applicable | [PIPE](PIPE.md) | Demande un compute shader, absent de WebGL2. Même réponse que ci-dessus. |
| Échantillonnage de nombreuses lumières | précalculé | [BAKE](BAKE.md) | jusqu'à ~3 000 sources par circuit, grille spatiale, toutes les sources utiles testées |
| ReSTIR | non applicable | [BAKE](BAKE.md) | utile avec un rayon par pixel et par image ; ici toutes les sources sont visées |
| Éclairage stochastique de type MegaLights | non applicable | [BAKE](BAKE.md) | même raison |
| Prévention des fuites de lumière | précalculé | [BAKE](BAKE.md) | rayons vers un dos de face rejetés, texels et sondes enfouis remplacés par leur voisin, marges de 4 texels, mipmaps limitées à 3 |
| Unités d'éclairage physiques | temps réel | [SKY](SKY.md) | soleil en lux, 1 unité = 25 000 lux, exposition préalable automatique ; les lumières dynamiques ne sont pas en lumens (lot PIPE) |
| Température de couleur en kelvins | temps réel | [SKY](SKY.md) | lieu de Planck, relatif à un blanc de 5600 K |
| Heure de la journée | temps réel | [SKY](SKY.md) | nuit`. Pas de cycle animé : la GI précalculée ne vaut que pour l'heure propre |

## Ombres et occlusion

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Cartes d'ombres | temps réel | [PIPE](PIPE.md) | Objets mobiles seulement ; les ombres du décor sont précalculées par BAKE. |
| Cartes d'ombres en cascade (CSM) | temps réel | [PIPE](PIPE.md) | Atlas unique, cascades calées sur le texel (pas de scintillement). |
| Fondu entre les cascades | temps réel | [PIPE](PIPE.md) | Sur le bord de chaque cascade ; la dernière s'efface vers la distance maximale. |
| Cartes d'ombres virtuelles | non applicable | [PIPE](PIPE.md) | Pagination pilotée par le GPU impossible en WebGL2 ; inutile avec si peu de projeteurs. |
| Ombres douces PCF | temps réel | [PIPE](PIPE.md) | Comparaison matérielle bilinéaire à chaque lecture. |
| PCSS | temps réel | [PIPE](PIPE.md) | 8 lectures de recherche + 16 de filtrage ; s'arrête après 8 hors de l'ombre. |
| Ombres de contact | temps réel | [PIPE](PIPE.md) | 10 pas vers le soleil, dans la même passe que GTAO. |
| Ombres en espace écran | temps réel | [PIPE](PIPE.md) | Ce sont les ombres de contact ; courte portée uniquement. |
| Ombres par champs de distance | non applicable | [BAKE](BAKE.md) | idem |
| Ombres de capsule | temps réel | [PIPE](PIPE.md) | 3 capsules par glisseur. Ombre directe en B et V, occlusion douce partout. |
| Ombres tracées par rayons | précalculé | [BAKE](BAKE.md) | soleil sur décor statique, pénombre réelle |
| Ombres des nuages | temps réel | [MAT](MAT.md) | Lue au sommet ; blanche tant que SKY n'a pas appelé `setCloudShadow`. |
| Biais d'ombre / biais de pente | temps réel | [PIPE](PIPE.md) | Biais proportionnel au texel, plus décalage selon la normale. |
| Occlusion ambiante (AO) | temps réel | [PIPE](PIPE.md) | S'ajoute à l'AO précalculée de BAKE. B, V et M n'ont que cette dernière et les capsules. |
| SSAO | équivalent | [PIPE](PIPE.md) | Remplacées par GTAO, qui est une occlusion par l'horizon. |
| HBAO+ | équivalent | [PIPE](PIPE.md) | Remplacées par GTAO, qui est une occlusion par l'horizon. |
| GTAO | temps réel | [PIPE](PIPE.md) | Demi-résolution, 4 pas par côté, flou bilatéral en 2 passes de 5 lectures. |
| AO tracée par rayons (RTAO) | précalculé | [BAKE](BAKE.md) |  |
| AO par champs de distance | non applicable | [BAKE](BAKE.md) | pas de champ de distance ; l'AO est déjà tracée |
| AO précalculée | précalculé | [BAKE](BAKE.md) | conséquence des rayons du ciel, pas de carte séparée |
| Occlusion spéculaire | temps réel | [MAT](MAT.md) | AO, horizon, et rapport éclairement local / ciel (un tunnel ne reflète pas le ciel). |
| Micro-ombres | temps réel | [MAT](MAT.md) | L'AO de texture masque le soleil rasant (en basse : AO moyenne constante). |
| Occlusion basée sur l'horizon | équivalent | [PIPE](PIPE.md) | Remplacées par GTAO, qui est une occlusion par l'horizon. |

## Reflets

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Reflets en espace écran (SSR) | temps réel | [PIPE](PIPE.md) | Demi-résolution, eau et sol mouillé seulement (`uWet`, `uWaterLevel`). 28 pas + 4 dichotomies. |
| SSR Hi-Z | non applicable | [PIPE](PIPE.md) | La pyramide de profondeur coûterait plus que les 28 pas évités à cette résolution. |
| Sondes de réflexion | précalculé | [SKY](SKY.md) | 1 par tunnel + 1 fond de canyon, 4 au plus, 64 px par face. Absentes en vr et basse (doublerait la compilation des shaders) |
| Captures de réflexion | précalculé | [SKY](SKY.md) | la scène réelle est rendue une fois ; `scene.environment` suit la caméra avec un fondu de 0,3 s |
| Cartes cubiques projetées sur une boîte / parallaxe | non applicable | [SKY](SKY.md) | les objets brillants sont petits et mobiles, les tunnels ne sont pas des boîtes : la correction n'apporterait rien de visible |
| Reflets planaires | non applicable | [SKY](SKY.md) | ils redessineraient toute la scène ; l'eau est agitée ou vue de loin, le cube du ciel suffit |
| Reflets tracés par rayons | non applicable | [BAKE](BAKE.md) | la carte est purement diffuse |
| Reflets hybrides | équivalent | [PIPE](PIPE.md) | SSR, et repli sur la réflexion d'environnement du matériau quand le rayon échoue. Pas de ray tracing. |
| SSR stochastique | non applicable | [PIPE](PIPE.md) | Demande un débruiteur temporel dédié. |
| Reflets brillants | temps réel | [MAT](MAT.md) | PMREM écrit par SKY dans `scene.environment` ; V et M : une lecture au mip arrondi. En basse : teinte du ciel (SH). |
| Fresnel | temps réel | [MAT](MAT.md) | PMREM écrit par SKY dans `scene.environment` ; V et M : une lecture au mip arrondi. En basse : teinte du ciel (SH). |
| Reflets spéculaires | temps réel | [MAT](MAT.md) | PMREM écrit par SKY dans `scene.environment` ; V et M : une lecture au mip arrondi. En basse : teinte du ciel (SH). |
| Anticrénelage spéculaire | précalculé | [MAT](MAT.md) | Variance des normales mise dans la rugosité des mips, plus Kaplanyan-Tokuyoshi par pixel. |

## Ray tracing et path tracing

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Ray tracing matériel | non applicable | [BAKE](BAKE.md) | absent de WebGL2 |
| Requêtes de rayons | non applicable | [BAKE](BAKE.md) | idem ; `Tracer.closest` et `any` tournent sur processeur, hors ligne |
| BVH | précalculé | [BAKE](BAKE.md) | SAH par paquets, 16 classes |
| TLAS / BLAS | non applicable | [BAKE](BAKE.md) | un seul niveau : la scène statique tient dans 0,2 à 0,8 M triangles |
| RTGI | équivalent | [BAKE](BAKE.md) | GI tracée hors ligne, statique |
| Reflets RT | non applicable | [BAKE](BAKE.md) | la carte est purement diffuse |
| Ombres RT | équivalent | [BAKE](BAKE.md) | statiques ; les ombres des mobiles relèvent de PIPE |
| Translucidité RT | non applicable | [BAKE](BAKE.md) | toutes les surfaces du précalcul sont opaques |
| Caustiques RT | non applicable | [BAKE](BAKE.md) | transport diffus seulement |
| Path tracing | précalculé | [BAKE](BAKE.md) | avec cache de radiance (voir Méthode) |
| Débruitage | précalculé | [BAKE](BAKE.md) | filtre à trous en 3 passes, guidé par plan tangent, normale et luminance |
| SVGF / débruiteur temporel | non applicable | [BAKE](BAKE.md) | pas d'image animée ; seule la partie spatiale est reprise, sans estimation de variance |
| Débruitage de type NRD | non applicable | [BAKE](BAKE.md) | bibliothèque pour ray tracing temps réel |
| Échantillonnage par importance | précalculé | [BAKE](BAKE.md) | cosinus + sources explicites |
| Échantillonnage à bruit bleu | équivalent | [BAKE](BAKE.md) | suite R2 décalée par un motif R2 : spectre proche, pas un vrai masque de bruit bleu |

## Matériaux et surfaces

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| PBR | temps réel | [MAT](MAT.md) | BRDF de `MeshStandard/PhysicalMaterial` de three ; textures et lumières réécrites. |
| Workflow métal / rugosité | temps réel | [MAT](MAT.md) | Métal par couche, mis à nu là où la hauteur dit que la peinture ou la rouille manque. |
| Albédo / couleur de base | précalculé | [MAT](MAT.md) | 26 couches. La couleur du thème multiplie la texture divisée par sa moyenne : la teinte reste reconnaissable. Borné à 0,02 - 0,82. |
| Cartes de normales | précalculé | [MAT](MAT.md) | Déduites de la hauteur, 512 pixels à tous les paliers. |
| Cartes de normales de détail | temps réel | [MAT](MAT.md) | Même couche répétée 6,3 fois plus fin, effacée à 30 m. |
| Cartes de rugosité | précalculé | [MAT](MAT.md) | En basse : rugosité moyenne de la couche. |
| Cartes de hauteur | précalculé | [MAT](MAT.md) | Servent au POM, aux mélanges, aux flaques, à la neige et à l'usure. |
| Parallax occlusion mapping (POM) | temps réel | [MAT](MAT.md) | 14 pas et une sécante, sur le plan dominant, effacé entre 14 et 45 m. Pas d'auto-ombrage. |
| Déplacement | équivalent | [MAT](MAT.md) | Le relief réel est dans la géométrie ; le POM couvre le détail proche. |
| Tesselation | non applicable | [MAT](MAT.md) | Aucun étage de tesselation dans WebGL2. |
| Micro-déplacement | équivalent | [MAT](MAT.md) | Même raison. |
| Mapping triplanaire | équivalent | [MAT](MAT.md) | Biplanaire : les deux axes dominants, soit un tiers de lectures en moins. En basse : l'axe dominant seul, jointure visible. |
| Matériaux à couches | temps réel | [MAT](MAT.md) | La couche du dessus prend le plan horizontal du biplanaire : aucune lecture de plus. |
| Mélange de matériaux | temps réel | [MAT](MAT.md) | Attribut `aBlend`, ou pente. En mapping `uv` ou `world` : une à deux lectures de plus. |
| Mélange des couleurs de sommets | temps réel | [MAT](MAT.md) | Multiplié à la texture normalisée. |
| Mélange basé sur la hauteur | temps réel | [MAT](MAT.md) | Entre plans et entre couches. |
| Vernis transparent | temps réel | [MAT](MAT.md) | Ailleurs, le matériau redevient un `MeshStandardMaterial`. |
| Anisotropie | temps réel | [MAT](MAT.md) | Brossage horizontal, sans tangentes en `triplanar`. |
| Sheen | temps réel | [MAT](MAT.md) | Modèle de three (Charlie). |
| Iridescence par couche mince | temps réel | [MAT](MAT.md) | Modèle de three. |
| Diffusion sous-surfacique (SSS) | équivalent | [MAT](MAT.md) | Enveloppement par canal et lobe traversant. Neige, glace, cristal d'office ; peau par `sss`, `sssColor`. |
| SSS en espace écran | non applicable | [MAT](MAT.md) | Demande une passe et un masque ; interdit en VR, invisible à la taille des pilotes. |
| Translucidité | équivalent | [MAT](MAT.md) | Épaisseur supposée constante. |
| Ombrage du feuillage double face | temps réel | [MAT](MAT.md) | Lumière traversante, normales non retournées au verso. |
| Transmission | non applicable | [MAT](MAT.md) | La transmission de three rend la scène une seconde fois. L'eau est traitée par SKY, le vitrage par la façade. |
| Compensation énergétique de la diffusion multiple | temps réel | [MAT](MAT.md) | Fdez-Agüera de three pour l'indirect, facteur 1/E pour le lobe direct. |
| BRDF GGX / microfacettes | temps réel | [MAT](MAT.md) |  |
| Textures de détail | temps réel | [MAT](MAT.md) | Voir normales de détail. |
| Atlases de textures | précalculé | [MAT](MAT.md) | 4 x 2 décalcomanies. |
| Feuilles de textures de bordure | précalculé | [VFX](VFX.md) | bande de détails partagée par les 8 glisseurs (`tools/fx/trim.py`) |
| Textures répétables | précalculé | [MAT](MAT.md) | Champs calculés sur un tore : raccord exact. |
| Projection aléatoire de textures / anti-répétition | temps réel | [MAT](MAT.md) | Deux lectures décalées au hasard ; variation à 23 fois l'échelle ailleurs. |
| Texturation stochastique | équivalent | [MAT](MAT.md) | Pas de pavage triangulaire (3 lectures) : deux suffisent. |
| Décalcomanies | temps réel | [MAT](MAT.md) | 96 (V, M) ou 256, un appel de rendu. |
| Décalcomanies différées | non applicable | [MAT](MAT.md) | Rendu direct : pas de G-buffer à modifier. |
| Décalcomanies sur maillage | temps réel | [MAT](MAT.md) | Quads orientés posés sur la surface. Ils n'épousent pas une arête. |
| Usure et dégradation / usure des arêtes | temps réel | [MAT](MAT.md) | Attribut `aCurv` si fourni (`curvature: true`), sinon le relief de la texture. |
| Patine | précalculé | [MAT](MAT.md) |  |
| Masques de crasse / saleté | temps réel | [MAT](MAT.md) | Creux, occlusion et variation à grande échelle. |
| Cartes de courbure | équivalent | [MAT](MAT.md) | Par sommet ; la courbure sert aussi à générer les albédos. |
| Humidité / flaques de pluie | temps réel | [MAT](MAT.md) | `G.uWet` et bord de `G.uWaterLevel`. |
| Accumulation de neige | temps réel | [MAT](MAT.md) | `G.uSnow`, décor seulement. |
| Couches de mousse / vieillissement | temps réel | [MAT](MAT.md) |  |
| Matériaux procéduraux | temps réel | [MAT](MAT.md) | Strates de roche, façades. |

## Géométrie et détails

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Niveau de détail (LOD) | temps réel | [GEO](GEO.md) | 2 ou 3 maillages, puis imposteur pour les arbres et champignons géants ; distances réglées par `T.impostorDist` et `T.lodBias` |
| HLOD | équivalent | [GEO](GEO.md) | un groupe d'arbres lointains = un seul appel de dessin ; pas de maillage fusionné par zone |
| Géométrie virtuelle (de type Nanite) | non applicable | [GEO](GEO.md) | exige compute shaders et tampons de stockage, absents de WebGL2 |
| Meshlets / élimination par clusters | non applicable | [GEO](GEO.md) | pas de mesh shaders ; l'élimination se fait par cellule de 160 m et par instance |
| Rendu piloté par le GPU | non applicable | [GEO](GEO.md) | pas de compute ; compactage fait par le processeur |
| Dessin indirect | non applicable | [GEO](GEO.md) | absent de WebGL2 |
| Instanciation | temps réel | [GEO](GEO.md) | décors, herbe, foule, feux |
| Maillages instanciés hiérarchiques | temps réel | [GEO](GEO.md) | circuit -> cellule de 160 m -> instance ; test complet évité si la cellule est entièrement visible |
| Imposteurs | précalculé | [GEO](GEO.md) | atlas albédo + normale capturé une fois au premier rendu, éclairé en direct |
| Imposteurs octaédriques | équivalent | [GEO](GEO.md) | la caméra reste près du sol : des vues d'en haut ne serviraient jamais ; fondu entre azimuts en haute et ultra, tramé ailleurs |
| Panneaux | temps réel | [GEO](GEO.md) | tournés vers la caméra autour de la verticale |
| Simplification des maillages | précalculé | [GEO](GEO.md) | quadriques d'erreur (QEM) pour les rochers ; les autres modèles sont régénérés avec moins de segments |
| Biseautage / chanfrein des arêtes | temps réel | [BAKE](BAKE.md) | dans les profils |
| Normales pondérées | temps réel | [BAKE](BAKE.md) | différences centrées, donc pondérées par l'étendue des faces |
| Groupes de lissage | temps réel | [BAKE](BAKE.md) | colonnes doublées sur les arêtes franches |
| Détails de silhouette | temps réel | [BAKE](BAKE.md) | bancs durs en surplomb, fissures, éboulis |
| Kitbashing | équivalent | [GEO](GEO.md) | épaves, ruines et tours composées des mêmes pièces |
| Ressources modulaires | précalculé | [GEO](GEO.md) | poutre en treillis, toile, caisse, fût, citerne |
| Élimination par tronc de vue | temps réel | [GEO](GEO.md) | cône élargi : une rotation de tête entre deux images ne découvre pas de trou |
| Élimination par occlusion | précalculé | [GEO](GEO.md) | ensembles visibles par tronçon de piste (falaises, tunnels) ; calcul étalé, 1,5 ms par image au plus, après le départ |
| Occlusion Hi-Z | non applicable | [GEO](GEO.md) | relire la profondeur bloque le GPU mobile ; remplacée par la visibilité précalculée |
| Élimination selon la distance | temps réel | [GEO](GEO.md) | portée proportionnelle à la taille |
| Streaming | équivalent | [GEO](GEO.md) | seule la couverture au sol suit la caméra ; le reste d'un circuit tient en mémoire |
| Texturation virtuelle | non applicable | [MAT](MAT.md) | Pas de textures creuses ni de retour GPU bon marché en WebGL2. |
| Texturation virtuelle en temps réel | non applicable | [MAT](MAT.md) | Pas de textures creuses ni de retour GPU bon marché en WebGL2. |
| Mipmapping | précalculé | [MAT](MAT.md) | Tous les niveaux sont dans les fichiers, filtrés en linéaire. |
| Streaming de textures | équivalent | [MAT](MAT.md) | Une couche n'est téléchargée que si un matériau la demande. Pas de streaming par mip. |

## Atmosphère et ciel

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Atmosphère physique du ciel | précalculé | [SKY](SKY.md) | coefficients par planète, absorption de type ozone, phase de Cornette-Shanks |
| Diffusion de Rayleigh | précalculé | [SKY](SKY.md) | coefficients par planète, absorption de type ozone, phase de Cornette-Shanks |
| Diffusion de Mie | précalculé | [SKY](SKY.md) | coefficients par planète, absorption de type ozone, phase de Cornette-Shanks |
| Perspective aérienne | temps réel | [SKY](SKY.md) | extinction par canal ; couleur = ciel à l'horizon dans l'azimut du regard, sans texture |
| Brouillard en hauteur | temps réel | [SKY](SKY.md) | intégrale analytique ; par sommet en basse, par pixel ailleurs |
| Brouillard exponentiel en hauteur | temps réel | [SKY](SKY.md) | intégrale analytique ; par sommet en basse, par pixel ailleurs |
| Brouillard volumétrique | équivalent | [SKY](SKY.md) | brume analytique + nappes instanciées ; pas de volume ombré |
| Brouillard par froxels | non applicable | [SKY](SKY.md) | demande des compute shaders ou une cible 3D par image, hors budget mobile et VR |
| Rayons divins / faisceaux lumineux | temps réel | [SKY](SKY.md) | la passe appartient à PIPE et lit `G.uSunDir` ; le disque solaire HDR du dôme l'alimente |
| Rayons crépusculaires | temps réel | [SKY](SKY.md) | voiles additifs alignés sur le soleil (1 appel), planètes avec `shafts` ; ils ne sont pas masqués par la géométrie |
| Nuages volumétriques | précalculé | [SKY](SKY.md) | lancer de rayons dans un bruit 3D vers un panorama : recalculé par 48 bandes puis fondu (haute, ultra), une seule fois (autres) |
| Ombres des nuages | temps réel | [MAT](MAT.md) | Lue au sommet ; blanche tant que SKY n'a pas appelé `setCloudShadow`. |
| Dôme céleste | temps réel | [SKY](SKY.md) | 1 appel, dessiné après les opaques ; disque solaire HDR avec assombrissement centre-bord |
| Champ d'étoiles / ciel nocturne | temps réel | [SKY](SKY.md) | jusqu'à 2600 points scintillants, masqués par les nuages |
| Clair de lune | temps réel | [SKY](SKY.md) | même modèle avec 0,3 lux ; aucune planète n'est nocturne par défaut |
| Système météorologique | temps réel | [SKY](SKY.md) | état fixe par planète (pas de transition pendant la course) |
| Particules de pluie / neige | temps réel | [SKY](SKY.md) | 9 types, vertex shader seul, étirées par la vitesse, sans collision avec le décor |
| Système de vent | temps réel | [SKY](SKY.md) | direction et force par planète, rafales |
| Poussière / brume | temps réel | [SKY](SKY.md) |  |
| Ondulation thermique | non fait | [SKY](SKY.md) | distorsion plein écran : demandée à PIPE, pas encore faite ; inconfortable en VR |

## Eau

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Océan FFT | précalculé | [SKY](SKY.md) | spectre de Phillips, FFT inverse au premier usage, 32 images en boucle de 9 s ; animé en haute et ultra, deux couches défilantes ailleurs |
| Vagues de Gerstner | temps réel | [SKY](SKY.md) | Marlowai seulement ; ailleurs la surface est plane avec des normales |
| Caustiques de l'eau | équivalent | [SKY](SKY.md) | motif animé ajouté depuis la surface, pas de projection réelle sur le fond |
| Brouillard sous-marin | temps réel | [SKY](SKY.md) | tunnel noyé d'Ayurelle : absorption par canal, fondu à l'entrée |
| Réfraction | équivalent | [SKY](SKY.md) | trajet optique selon Snell et transparence réelle ; l'image du fond n'est pas déformée |
| Écume | temps réel | [SKY](SKY.md) | fronts selon la profondeur ; crêtes selon la compression de la houle |
| Vagues de rivage | temps réel | [SKY](SKY.md) | fronts selon la profondeur ; crêtes selon la compression de la houle |
| Cartes de flux | temps réel | [SKY](SKY.md) | champ de vitesse analytique, deux phases fondues |
| Couleur de l'eau basée sur la profondeur | temps réel | [SKY](SKY.md) | fond cuit depuis `env.heightAt` (224 x 224 ou 144 x 144), Beer-Lambert par canal |
| Reflets de l'eau | temps réel | [SKY](SKY.md) | cube du ciel, Fresnel, GGX du soleil ; le décor proche ne se reflète pas (SSR de PIPE en ultra) |
| Surfaces mouillées | temps réel | [SKY](SKY.md) | valeurs écrites par SKY, aspect rendu par MAT |
| Ondulations | temps réel | [SKY](SKY.md) | `waterRipple(x, z, force)`, sillage automatique depuis `G.uCaps` ; impacts de pluie à partir de moyenne |

## Végétation et nature

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Animation du vent dans la végétation | temps réel | [GEO](GEO.md) | `G.uWind`, rafales qui traversent le décor |
| Vent sur les sommets | temps réel | [GEO](GEO.md) | tronc, branche, feuille |
| Pivot Painter | équivalent | [GEO](GEO.md) | phase, souplesse et bord peints au sommet ; pas de texture de pivots |
| Instanciation de l'herbe | temps réel | [GEO](GEO.md) | tronçons recyclés, densité `T.grass`, un appel pour l'herbe et un pour les cailloux |
| Interaction avec l'herbe | temps réel | [GEO](GEO.md) | pliage au passage des glisseurs (8 capsules `G.uCaps`), sans traînée persistante |
| Imposteurs d'arbres | précalculé | [GEO](GEO.md) | voir plus haut |
| Translucidité du feuillage | temps réel | [GEO](GEO.md) | champ `foliage` ; sans le lot MAT, simple éclairage diffus |
| Rétroéclairage des feuilles | temps réel | [GEO](GEO.md) | le lustre rasant est coupé, sinon les houppiers blanchissent à contre-jour |
| Alpha-to-coverage | temps réel | [GEO](GEO.md) | mipmaps à couverture d'alpha conservée : le feuillage ne s'éclaircit pas au loin |
| Transition LOD tramée | temps réel | [GEO](GEO.md) | l'imposteur apparaît tramé par-dessus le maillage et s'efface tramé dans la brume ; entre deux maillages, les cartes de feuilles rétrécissent ou grandissent |
| Répartition procédurale | précalculé | [GEO](GEO.md) | bosquets par bruit, espacement, pente, eau |
| Règles de biome | précalculé | [GEO](GEO.md) | relief, couches, flore et débris par circuit |
| Couverture végétale au sol | temps réel | [GEO](GEO.md) | herbe, fougères, roseaux, fleurs, touffes sèches |
| Répartition des rochers et débris | précalculé | [GEO](GEO.md) | champs de blocs, éboulis au pied des rochers |
| Mélange des terrains | temps réel | [GEO](GEO.md) | `aBlend` : poids par sommet entre deux couches |
| Couches de paysage | équivalent | [GEO](GEO.md) | base, puis pente, creux ou végétation selon le biome ; les autres variations passent par la couleur au sommet |

## Post-traitement et caméra

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Rendu HDR | temps réel | [PIPE](PIPE.md) | R11G11B10F en M, RGBA16F en H et U. En B et V, le HDR existe dans le shader jusqu'au tone mapping. Sortie SDR. |
| Mappage tonal | temps réel | [PIPE](PIPE.md) | Même équation dans les matériaux et la passe finale. |
| ACES | temps réel | [PIPE](PIPE.md) | `?tone=aces` (ajustement de Stephen Hill). |
| Courbe tonale cinématographique | temps réel | [PIPE](PIPE.md) | Même équation dans les matériaux et la passe finale. |
| AgX | temps réel | [PIPE](PIPE.md) | Par défaut. |
| Étalonnage des couleurs | temps réel | [PIPE](PIPE.md) | `theme.grade`, dans un bloc d'uniforms partagé : aucun shader recompilé. |
| LUT | non applicable | [PIPE](PIPE.md) | Coûterait une unité de texture et une lecture par matériau ; l'étalonnage analytique tient dans deux matrices. |
| Exposition automatique / adaptation de l'œil | temps réel | [PIPE](PIPE.md) | Moyenne logarithmique, 25 lectures dans une cible 1x1, adaptation partielle. |
| Exposition EV100 | équivalent | [PIPE](PIPE.md) | Convention : EV100 15 = exposition 1. `grade.ev` corrige en diaphragmes ; pas de mesure en lux ici. |
| Exposition locale | temps réel | [PIPE](PIPE.md) | Un niveau très flou du bloom sert de base. |
| Bloom | temps réel | [PIPE](PIPE.md) | 4 niveaux en M, jusqu'à 6 en H et U. |
| Reflets de lentille | temps réel | [PIPE](PIPE.md) | 2 + 7 lectures d'un petit niveau de bloom. Option « Objectif ». |
| Reflets anamorphiques | temps réel | [PIPE](PIPE.md) | 2 + 7 lectures d'un petit niveau de bloom. Option « Objectif ». |
| Profondeur de champ (DoF) | temps réel | [PIPE](PIPE.md) | Hangar et arrivée seulement. Demi-résolution, 36 lectures. |
| Bokeh | temps réel | [PIPE](PIPE.md) | Hangar et arrivée seulement. Demi-résolution, 36 lectures. |
| Flou de mouvement | temps réel | [PIPE](PIPE.md) | Radial, masqué par la profondeur. 6 ou 10 lectures. |
| Flou de mouvement par objet | non applicable | [PIPE](PIPE.md) | Demande un tampon de vitesse ; les objets proches vont à peu près à la vitesse du joueur, le gain est faible. |
| Aberration chromatique | temps réel | [PIPE](PIPE.md) | Dosage discret, coupés par « Objectif : Neutre » (le vignettage reste). |
| Vignettage | temps réel | [PIPE](PIPE.md) | Dosage discret, coupés par « Objectif : Neutre » (le vignettage reste). |
| Grain de pellicule | temps réel | [PIPE](PIPE.md) | Dosage discret, coupés par « Objectif : Neutre » (le vignettage reste). |
| Distorsion de l'objectif | temps réel | [PIPE](PIPE.md) | Dosage discret, coupés par « Objectif : Neutre » (le vignettage reste). |
| Netteté | temps réel | [PIPE](PIPE.md) | 4 lectures, adaptative au contraste ; RCAS quand l'image est agrandie. |
| Caméra physique | temps réel | [PIPE](PIPE.md) | Cercle de confusion calculé depuis focale, ouverture et capteur. N'agit pas sur l'exposition. |
| Caméra cinéma | équivalent | [PIPE](PIPE.md) | Mouvements dans le lot FEEL ; ici seulement l'optique. |
| Distance focale / taille du capteur | temps réel | [PIPE](PIPE.md) | Cercle de confusion calculé depuis focale, ouverture et capteur. N'agit pas sur l'exposition. |
| Secousses de caméra | temps réel | [FEEL](FEEL.md) | « Trauma » au carré x bruit cohérent, translation et rotation, coup latéral du côté du choc. La caméra bouge, pas l'image du HUD |
| Balance des blancs | temps réel | [PIPE](PIPE.md) | Adaptation de Bradford. |

## Anticrénelage et mise à l'échelle

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| TAA | temps réel | [PIPE](PIPE.md) | Bornage par variance 3x3 en YCoCg. |
| TSR | non applicable | [PIPE](PIPE.md) | Le TAA travaille à la résolution interne ; l'agrandissement est spatial. |
| DLSS | non applicable | [PIPE](PIPE.md) | Bibliothèques natives fermées, inaccessibles au navigateur. |
| FSR | temps réel | [PIPE](PIPE.md) | FSR 1 (EASU 12 lectures + RCAS 5), réécrit pour WebGL2, licence MIT AMD. FSR 2 et suivants : non. |
| XeSS | non applicable | [PIPE](PIPE.md) | Bibliothèques natives fermées, inaccessibles au navigateur. |
| MSAA | temps réel | [PIPE](PIPE.md) | Aucun en B. |
| FXAA | non applicable | [PIPE](PIPE.md) | Une passe de plus sans gain sur le MSAA et le TAA. |
| SMAA | non applicable | [PIPE](PIPE.md) | Une passe de plus sans gain sur le MSAA et le TAA. |
| Reprojection temporelle | temps réel | [PIPE](PIPE.md) | Depuis la profondeur. |
| Gigue | temps réel | [PIPE](PIPE.md) | Suite de Halton, 8 positions. |
| Vecteurs de mouvement | équivalent | [PIPE](PIPE.md) | Pas de tampon : caméra par la profondeur, plus le mouvement rigide de 4 glisseurs au maximum. |
| Résolution dynamique | temps réel | [PIPE](PIPE.md) | 100 à 55 %. En VR par `requestViewportScale` si le casque l'offre, sinon seule la fovéation varie. |
| Génération d'images | non applicable | [PIPE](PIPE.md) | Aucun contrôle de la présentation des images dans un navigateur. |

## Animation et personnages

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Animation squelettique | temps réel | [VFX](VFX.md) | Un seul maillage par glisseur, 39 os (réacteurs, soufflantes, gouvernes, panneaux, câbles, pilote, écharpe). Pièces rigides à une influence par sommet ; câbles, manches, buste et écharpe à plusieurs |
| Control Rig | équivalent | [VFX](VFX.md) | Contrôleurs en code (leviers, buste, regard) qui pilotent les os ; pas d'éditeur de rig |
| IK (cinématique inverse) | temps réel | [VFX](VFX.md) | Bras à deux os, solution analytique : les mains restent sur les leviers quel que soit le mouvement du buste. Adversaires : seulement au niveau de détail proche |
| IK du corps entier | non applicable | [VFX](VFX.md) | Pilote assis et sanglé : seuls le buste, la tête et les bras bougent |
| IK des pieds | non applicable | [VFX](VFX.md) | Pieds fixes sur le palonnier ; aucun personnage ne marche |
| Correspondance de mouvements | non applicable | [VFX](VFX.md) | Demande une base de captures de mouvement ; aucun déplacement à pied dans le jeu |
| Mélange d'animations | temps réel | [VFX](VFX.md) | Conduite, choc, réparation, victoire : poids lissés, vitesses d'entrée et de sortie différentes |
| Espaces de mélange | équivalent | [VFX](VFX.md) | Poses fonctions continues de l'accélération, du virage et de la vitesse, au lieu d'une grille de clips |
| Machines à états | temps réel | [VFX](VFX.md) | Pilote : 4 états. Pillards : à couvert, visée, tir |
| Mouvement de racine | non applicable | [VFX](VFX.md) | C'est la physique du jeu qui déplace les glisseurs |
| Déformation du mouvement | équivalent | [VFX](VFX.md) | Les cibles (arme vers le joueur, main vers le tableau) sont corrigées en continu ; aucun clip à déformer |
| Animation procédurale | temps réel | [VFX](VFX.md) | Toute l'animation l'est. Pillards : dans le vertex shader, coût nul par image pour le processeur |
| Animation additive | temps réel | [VFX](VFX.md) | Respiration, vibrations, inertie et chocs ajoutés à la pose |
| Ragdoll | non fait | [VFX](VFX.md) | L'explosion remplace le glisseur et son pilote par des fragments ; pas de corps articulé |
| Animation physique | temps réel | [VFX](VFX.md) | Ressorts amortis : câbles, nacelle, buste, tirés par l'accélération réellement subie |
| Simulation de vêtements | temps réel | [VFX](VFX.md) | Écharpe : chaîne de Verlet avec vent apparent et contact avec le carénage. Tunique et fanion des pillards : ondulation dans le vertex shader. Pas de nappe de tissu 2D |
| Cheveux / coiffure | non applicable | [VFX](VFX.md) | Pilotes casqués, pillards en chèche |
| Cheveux en mèches | non applicable | [VFX](VFX.md) | Idem |
| Animation faciale | non applicable | [VFX](VFX.md) | Visages couverts : lunettes et masque |
| Formes de fusion / cibles de morphing | non fait | [VFX](VFX.md) | Les pièces mobiles sont des os ; aucune forme n'en a besoin |
| Ombrage des yeux | non applicable | [VFX](VFX.md) | Lunettes opaques, avec reflet du ciel |
| Ombrage de la peau | non fait | [VFX](VFX.md) | Quelques centimètres carrés visibles, en PBR ordinaire, sans diffusion sous la surface |
| Mouvements secondaires | temps réel | [VFX](VFX.md) | Câbles, nacelle pendulaire, écharpe, aiguilles, volets, panneaux qui battent avant de s'arracher |
| Retargeting | équivalent | [VFX](VFX.md) | Même squelette et mêmes contrôleurs pour les 8 glisseurs ; la pose de repos s'adapte aux dimensions. Aucun clip à transférer |

## Effets visuels et physique

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Systèmes de particules | temps réel | [VFX](VFX.md) | Un seul appel de rendu pour tous les types ; capacité et densité selon `T.particles` |
| Particules GPU | temps réel | [VFX](VFX.md) | L'état initial est écrit une fois ; trajectoire, vent, rebond, taille et éclairage sont des fonctions de l'âge dans le vertex shader. Pas de compute shader en WebGL2 |
| Effets visuels de type Niagara | équivalent | [VFX](VFX.md) | Types et systèmes décrits par des données (salves, débits, cônes, héritage de vitesse) ; pas d'éditeur ni de graphe |
| Textures flipbook | précalculé | [VFX](VFX.md) | 3 planches de 64 images (fumée, explosion, feu), interpolées ; 1024 px, 512 px en basse |
| Particules douces | équivalent | [VFX](VFX.md) | Fondu selon la hauteur au-dessus du sol connu et fondu près de l'œil. Pas de lecture de profondeur (coûteuse en MSAA et en VR) : une coupe reste visible contre un rocher |
| Simulation de fluides | précalculé | [VFX](VFX.md) | Fluide 2D incompressible hors ligne, éclairage pré-intégré dans trois directions. Rien de simulé pendant la course |
| Simulation de fumée / feu | précalculé | [VFX](VFX.md) | Fumées et incendies : planches éclairées par le soleil, le ciel et au plus 2 lumières dynamiques. Flammes de réacteur et jets : volumes parcourus par rayons dans un bruit animé (5 pas en basse, 7 en moyenne et VR, 12 en haute, 16 en ultra) |
| Destruction | temps réel | [VFX](VFX.md) | Panneaux et dérives s'arrachent selon la santé du réacteur, et reviennent à la réparation. À l'explosion : fragments, incendie, brûlure. Les décors ne sont pas destructibles |
| Fracturation | précalculé | [VFX](VFX.md) | Cellules de Voronoï (30 germes) sur la coque réelle, calculées une fois par modèle. Coques fendues, sans matière intérieure |
| Physique des corps rigides | équivalent | [VFX](VFX.md) | Rebond, frottement, rotation, repos sur le sol analytique. Fragments assimilés à des sphères, sans collision entre eux ni avec les glisseurs |
| Physique des véhicules | temps réel | [FEEL](FEEL.md) | Suspension à ressort (13 rad/s, amortissement 0,72) qui suit la pente ; glisse latérale : 14 % de la rotation du nez, plus 25 % au freinage. Joueur seulement : les IA suivent la piste, seule leur attitude est animée |
| Corps souples | non fait | [VFX](VFX.md) | Seuls les câbles et l'écharpe sont déformables ; les coques cassent, elles ne plient pas |
| Débris | temps réel | [VFX](VFX.md) | Plaques (14) et éclats de roche (40 à 64), instanciés ; plus rien n'est calculé une fois au repos |
| Effets d'impact | temps réel | [VFX](VFX.md) | Roche, sol, eau, métal, réception de saut |
| Effets en espace écran | temps réel | [PIPE](PIPE.md) | GTAO, contact, rayons, SSR. |

## Sensations de jeu

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Arrêt sur impact | temps réel | [FEEL](FEEL.md) | Temps x 0,12 pendant 0,11 s au plus, gros chocs seulement, 1,4 s de repos entre deux |
| Secousses de l'écran | temps réel | [FEEL](FEEL.md) | « Trauma » au carré x bruit cohérent, translation et rotation, coup latéral du côté du choc. La caméra bouge, pas l'image du HUD |
| Retard / lissage de la caméra | temps réel | [FEEL](FEEL.md) | Ressorts indépendants pour angle, distance, hauteur, roulis, champ de vision |
| Anticipation de la caméra | temps réel | [FEEL](FEEL.md) | Regarde vers la piste 30 à 130 m plus loin |
| Fenêtre de tolérance après une chute | équivalent | [FEEL](FEEL.md) | Bord de tremplin : 0,25 s pendant lesquelles un élan presque suffisant est complété. Vitesse minimale mesurée sur Kaldrun : 31 m/s au lieu de 35. Sortir du tremplin sur le côté n'a jamais été pénalisé par le jeu |
| Mise en mémoire tampon des entrées | temps réel | [FEEL](FEEL.md) | Boost 0,28 s, réparation 0,3 s |
| Annulation d'animation | équivalent | [FEEL](FEEL.md) | Boost ou frein interrompt la réparation à la même image ; l'avancement (extinction, déblocage) s'efface en douceur |
| Juice | temps réel | [FEEL](FEEL.md) | Départ canon, frôlements récompensés (surchauffe -12), aspiration (+2,5 % de vitesse, joueur et IA), sons, vibrations |
| Retour haptique / vibrations | temps réel | [FEEL](FEEL.md) | Un même motif pour téléphone, manette, manettes Quest (côté du choc). Safari iOS n'offre pas de vibreur aux pages web. Non essayé sur du matériel réel |
| Commandes réactives | temps réel | [FEEL](FEEL.md) | Clavier : 60 % de braquage en 0,083 s ; zones mortes et courbes progressives ; inclinaison lissée |
| Courbes d'interpolation | temps réel | [FEEL](FEEL.md) | Accélération douce, ressort implicite stable à tout pas de temps |
| Écrasement et étirement | équivalent | [FEEL](FEEL.md) | Une carrosserie métallique ne se déforme pas : c'est la suspension qui s'enfonce et le bras de caméra qui s'étire |
| Anticipation | équivalent | [FEEL](FEEL.md) | Le pod se cabre à l'accélération et plonge au freinage ; le régime moteur monte avant la vitesse |
| Prolongement du mouvement | temps réel | [FEEL](FEEL.md) | Les réacteurs suivent la nacelle avec retard et dépassement (ressorts sous-amortis) |

## Audio

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Audio spatial | temps réel | [FEEL](FEEL.md) | Adversaires et effets positionnés : panoramique, distance, derrière plus sourd. Réserve de 5, 3 (tactile) ou 2 voix (lite) |
| HRTF | non applicable | [FEEL](FEEL.md) | Retiré : chaque source mobile coûtait 1 à 2 % d'un cœur de serveur, de quoi affamer le fil audio d'un téléphone ou d'un casque (son qui se coupe) |
| Occlusion / obstruction | temps réel | [FEEL](FEEL.md) | Trois points du trajet projetés sur la piste : passe-bas et gain. Ne connaît que parois et tunnels, pas les rochers ni le décor |
| Zones de réverbération | temps réel | [FEEL](FEEL.md) | Plein air, forêt, canyon, ville, tunnel, glace ; fondu entre deux convolueurs |
| Réverbération par convolution | précalculé | [FEEL](FEEL.md) | Réponses générées au départ, pas des mesures de lieux réels |
| Ambisonie | équivalent | [FEEL](FEEL.md) | Deux haut-parleurs virtuels à direction fixe dans le monde. Pas de vrai champ B : WebAudio n'a pas de décodeur et le gain serait inaudible ici |
| Audio procédural | précalculé | [FEEL](FEEL.md) | Aucun fichier son. Tout est rendu une fois, dans un worker : moteurs en cinq boucles par bande de régime, postcombustion, incendie, raclage, bruitages en plusieurs prises. En course, on ne fait que relire et doser |
| Musique adaptative | précalculé | [FEEL](FEEL.md) | 7 couches composées par circuit, rendues hors ligne, dosées selon vitesse, place, dernier tour, danger |
| Mixage dynamique | temps réel | [FEEL](FEEL.md) | 5 bus, atténuation lors des gros sons, limiteur, écrêtage doux, voix à priorité |
| Détection de la surface des pas | équivalent | [FEEL](FEEL.md) | Surface survolée : souffle du coussin, réceptions et chocs. Table par circuit, joueur seulement |
| Effet Doppler | temps réel | [FEEL](FEEL.md) | Calculé (l'API native a été retirée) ; célérité 650 m/s, volontairement irréaliste |
| Paysages sonores d'ambiance | précalculé | [FEEL](FEEL.md) | 10 boucles : vent, froid, pluie (avec tonnerre), lave, forêt, jungle, marais, océan, ville, spores |

## Création du monde

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Partitionnement du monde / streaming | temps réel | [GEO](GEO.md) | dalles de terrain et cellules de décor |
| Streaming de monde ouvert | non applicable | [GEO](GEO.md) | un circuit de 6 à 8 km est chargé en entier derrière l'écran de chargement |
| Génération procédurale de contenu (PCG) | précalculé | [GEO](GEO.md) | formes et placement |
| Couches de données | non applicable | [GEO](GEO.md) | un seul état du monde par circuit |
| Instances de niveau | non applicable | [GEO](GEO.md) | pas de niveau imbriqué ; la répétition passe par l'instanciation |
| Sculpture du terrain | équivalent | [GEO](GEO.md) | dunes à crête vive, gradins, coulées, sastrugi, ravines, marais |
| Outils de spline | temps réel | [BAKE](BAKE.md) | Catmull-Rom centripète, repères interpolés (`frameAt`) ; pas d'éditeur |
| Génération de routes | temps réel | [BAKE](BAKE.md) | bombé et dévers visuels jamais au-dessus du plan de roulage physique |
| Mise en scène de l'environnement | précalculé | [GEO](GEO.md) |  |
| Narration environnementale | précalculé | [GEO](GEO.md) | ateliers, réacteur suspendu, carcasses de glisseurs, dômes habités |
| Composition | précalculé | [GEO](GEO.md) | trois plans : sous-bois, décor proche, silhouettes lointaines |
| Lignes directrices | précalculé | [GEO](GEO.md) | mâts, oriflammes, câbles et tribunes convergent vers le portique |
| Hiérarchie des valeurs | temps réel | [SKY](SKY.md) | intention écrite en tête de chaque thème ; `grade` lu par PIPE |
| Scénarisation des couleurs | temps réel | [SKY](SKY.md) | intention écrite en tête de chaque thème ; `grade` lu par PIPE |
| Lisibilité des silhouettes | précalculé | [GEO](GEO.md) | un volume dominant par espèce ; rien de haut à moins de quelques mètres de la piste |
| Repères d'échelle | précalculé | [GEO](GEO.md) | spectateurs, échelles, garde-corps, portes, fûts |
| Encombrement / accessoires | précalculé | [GEO](GEO.md) | caisses, fûts, établis, citernes |

## Performances

| Technique | Statut | Lot | Remarque |
|---|---|---|---|
| Budget d'images | temps réel | [PIPE](PIPE.md) | Résolution jusqu'à 77 %, puis effets, puis résolution. Jamais de recompilation. |
| Profilage du GPU | temps réel | [PIPE](PIPE.md) | `?perf` ; temps GPU si `EXT_disjoint_timer_query_webgl2` existe. |
| Regroupement des appels de dessin | temps réel | [GEO](GEO.md) | listes partagées entre entrées de même modèle ; zone de départ fusionnée en 4 maillages |
| Calcul asynchrone | non applicable | [PIPE](PIPE.md) | Ni compute ni file de calcul en WebGL2. |
| Mise en cache des shaders | équivalent | [MAT](MAT.md) | Mêmes options = même programme ; couches et couleurs sont des uniforms. Le cache disque est celui du navigateur. |
| Précompilation des PSO | équivalent | [PIPE](PIPE.md) | Compilation parallèle si disponible, puis images de rodage derrière l'écran de chargement. |
| Ombrage à taux variable | équivalent | [PIPE](PIPE.md) | Fovéation fixe du casque. Rien à l'écran : WebGL2 ne l'expose pas. |
| Réduction du surdessin | temps réel | [PIPE](PIPE.md) | Opaques triés d'avant en arrière, ciel dessiné après eux. Pas de prépasse de profondeur. |
| Streaming de mémoire | équivalent | [PIPE](PIPE.md) | Un seul circuit en mémoire ; tout est libéré au changement. |
| Rendu sans liaison | équivalent | [MAT](MAT.md) | Deux tableaux de 26 tranches : toutes les couches sans changer de texture. |
| Graphe de rendu | temps réel | [PIPE](PIPE.md) | Passes déclaratives, cibles réutilisées. |
