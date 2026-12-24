# Lot VFX : glisseurs, pilotes, pillards, effets visuels, destruction

Statuts : `runtime` (calculé pendant la course), `précalculé` (hors ligne ou au chargement), `équivalent` (même but par un autre moyen, ou version partielle), `non applicable`, `non fait`.
Paliers : voir `js/gfx/tier.js`. « tous » = basse, moyenne, vr, haute, ultra.

## Animation et personnages

| Technique | Statut | Où | Paliers | Remarque |
|---|---|---|---|---|
| Animation squelettique | runtime | `js/podModel.js`, `js/gfx/fx/podGeometry.js` | tous | Un seul maillage par glisseur, 39 os (réacteurs, soufflantes, gouvernes, panneaux, câbles, pilote, écharpe). Pièces rigides à une influence par sommet ; câbles, manches, buste et écharpe à plusieurs |
| Control Rig | équivalent | `js/gfx/fx/pilotRig.js` | tous | Contrôleurs en code (leviers, buste, regard) qui pilotent les os ; pas d'éditeur de rig |
| IK (cinématique inverse) | runtime | `pilotRig.js` `solveElbow` | tous | Bras à deux os, solution analytique : les mains restent sur les leviers quel que soit le mouvement du buste. Adversaires : seulement au niveau de détail proche |
| IK du corps entier | non applicable | | | Pilote assis et sanglé : seuls le buste, la tête et les bras bougent |
| IK des pieds / placement des pieds | non applicable | | | Pieds fixes sur le palonnier ; aucun personnage ne marche |
| Correspondance de mouvements | non applicable | | | Demande une base de captures de mouvement ; aucun déplacement à pied dans le jeu |
| Mélange d'animations | runtime | `pilotRig.js` `update` | tous | Conduite, choc, réparation, victoire : poids lissés, vitesses d'entrée et de sortie différentes |
| Espaces de mélange | équivalent | `pilotRig.js`, `podModel.js` | tous | Poses fonctions continues de l'accélération, du virage et de la vitesse, au lieu d'une grille de clips |
| Machines à états | runtime | `pilotRig.js` ; `js/raiders.js` | tous | Pilote : 4 états. Pillards : à couvert, visée, tir |
| Mouvement de racine | non applicable | | | C'est la physique du jeu qui déplace les glisseurs |
| Déformation du mouvement | équivalent | `raiders.js` `follow`, `pilotRig.js` | tous | Les cibles (arme vers le joueur, main vers le tableau) sont corrigées en continu ; aucun clip à déformer |
| Animation procédurale | runtime | `podModel.js` `animatePod`, `pilotRig.js`, `raiderMesh.js` | tous | Toute l'animation l'est. Pillards : dans le vertex shader, coût nul par image pour le processeur |
| Animation additive | runtime | `pilotRig.js`, `podModel.js` | tous | Respiration, vibrations, inertie et chocs ajoutés à la pose |
| Ragdoll | non fait | | | L'explosion remplace le glisseur et son pilote par des fragments ; pas de corps articulé |
| Animation physique | runtime | `podModel.js` | tous | Ressorts amortis : câbles, nacelle, buste, tirés par l'accélération réellement subie |
| Simulation de vêtements | runtime | `pilotRig.js` `scarf` | tous | Écharpe : chaîne de Verlet avec vent apparent et contact avec le carénage. Tunique et fanion des pillards : ondulation dans le vertex shader. Pas de nappe de tissu 2D |
| Cheveux / coiffure | non applicable | | | Pilotes casqués, pillards en chèche |
| Cheveux en mèches | non applicable | | | Idem |
| Animation faciale | non applicable | | | Visages couverts : lunettes et masque |
| Formes de fusion / cibles de morphing | non fait | | | Les pièces mobiles sont des os ; aucune forme n'en a besoin |
| Ombrage des yeux | non applicable | | | Lunettes opaques, avec reflet du ciel |
| Ombrage de la peau | non fait | | | Quelques centimètres carrés visibles, en PBR ordinaire, sans diffusion sous la surface |
| Mouvements secondaires | runtime | `podModel.js`, `pilotRig.js` | tous | Câbles, nacelle pendulaire, écharpe, aiguilles, volets, panneaux qui battent avant de s'arracher |
| Retargeting | équivalent | `podGeometry.js` `restPose` | tous | Même squelette et mêmes contrôleurs pour les 8 glisseurs ; la pose de repos s'adapte aux dimensions. Aucun clip à transférer |

## Effets visuels et physique

| Technique | Statut | Où | Paliers | Remarque |
|---|---|---|---|---|
| Systèmes de particules | runtime | `js/effects.js`, `js/gfx/fx/particles.js` | tous | Un seul appel de rendu pour tous les types ; capacité et densité selon `T.particles` |
| Particules GPU | runtime | `particles.js` | tous | L'état initial est écrit une fois ; trajectoire, vent, rebond, taille et éclairage sont des fonctions de l'âge dans le vertex shader. Pas de compute shader en WebGL2 |
| Effets visuels de type Niagara | équivalent | `js/gfx/fx/emitters.js` | tous | Types et systèmes décrits par des données (salves, débits, cônes, héritage de vitesse) ; pas d'éditeur ni de graphe |
| Textures flipbook | précalculé | `assets/fx/*.webp`, `tools/fx/fluid.py` | tous | 3 planches de 64 images (fumée, explosion, feu), interpolées ; 1024 px, 512 px en basse |
| Particules douces | équivalent | `particles.js` (`vSoft`) | tous | Fondu selon la hauteur au-dessus du sol connu et fondu près de l'œil. Pas de lecture de profondeur (coûteuse en MSAA et en VR) : une coupe reste visible contre un rocher |
| Simulation de fluides | précalculé | `tools/fx/fluid.py` | tous | Fluide 2D incompressible hors ligne, éclairage pré-intégré dans trois directions. Rien de simulé pendant la course |
| Simulation de fumée / feu | précalculé + runtime | planches ; `js/gfx/fx/plume.js` | tous | Fumées et incendies : planches éclairées par le soleil, le ciel et au plus 2 lumières dynamiques. Flammes de réacteur et jets : volumes parcourus par rayons dans un bruit animé (5 pas en basse, 7 en moyenne et VR, 12 en haute, 16 en ultra) |
| Destruction | runtime | `js/gfx/fx/debris.js`, `podModel.js` `damageParts` | tous | Panneaux et dérives s'arrachent selon la santé du réacteur, et reviennent à la réparation. À l'explosion : fragments, incendie, brûlure. Les décors ne sont pas destructibles |
| Fracturation | précalculé | `podGeometry.js` `wreckGeometry` | tous | Cellules de Voronoï (30 germes) sur la coque réelle, calculées une fois par modèle. Coques fendues, sans matière intérieure |
| Physique des corps rigides | équivalent | `debris.js` | tous | Rebond, frottement, rotation, repos sur le sol analytique. Fragments assimilés à des sphères, sans collision entre eux ni avec les glisseurs |
| Physique des véhicules | runtime | lot FEEL | | Voir `FEEL.md` |
| Corps souples | non fait | | | Seuls les câbles et l'écharpe sont déformables ; les coques cassent, elles ne plient pas |
| Débris | runtime | `debris.js` | tous | Plaques (14) et éclats de roche (40 à 64), instanciés ; plus rien n'est calculé une fois au repos |
| Effets d'impact | runtime | `effects.js` `rockHit`, `impactDust`, `landing`, `splash`, `sparks`, `muzzle` | tous | Roche, sol, eau, métal, réception de saut |
| Ondulation thermique (réacteurs) | non fait | | | Il faudrait relire l'image de la scène : interdit en VR et cher sur mobile. À faire dans la passe finale de PIPE, voir plus bas |
| Écrasement et étirement | équivalent | `particles.js` (traits), `plume.js` | tous | Étincelles étirées par la vitesse, flamme allongée par les gaz et le boost. Les coques restent rigides, choix réaliste |
| Anticipation | runtime | `pilotRig.js`, `js/hazards.js`, `raiders.js` | tous | Le regard précède le virage ; veilleuse avant un jet ; le pillard vise avant de tirer |
| Prolongement du mouvement | runtime | `podModel.js`, `pilotRig.js` | tous | Soufflantes qui ralentissent, câbles et écharpe qui dépassent puis reviennent, main qui revient au levier |

## Coût mesuré

Triangles de la coque / du pilote ; s'y ajoutent les flammes (384, ou 460 pour Léviathan). Le joueur coûte 3 appels, un adversaire 2 (hors passes d'ombre).

| Glisseur | Joueur haute | Joueur basse, moyenne, vr | Adversaire proche | Adversaire lointain |
|---|---|---|---|---|
| Comète | 51 602 / 10 002 | 17 278 / 4 582 | 8 288 | 1 496 |
| Scarabée | 55 294 / 10 002 | 18 998 / 4 582 | 8 792 | 1 394 |
| Renard | 52 594 / 10 002 | 17 426 / 4 582 | 8 560 | 1 658 |
| Lame | 52 398 / 10 002 | 17 606 / 4 582 | 8 510 | 1 762 |
| Léviathan (4 turbines) | 84 462 / 10 002 | 27 070 / 4 582 | 11 724 | 2 202 |
| Mirage | 51 534 / 10 002 | 17 130 / 4 582 | 8 356 | 1 784 |
| Mammouth | 55 606 / 10 002 | 19 150 / 4 582 | 9 120 | 1 654 |
| Sirocco | 51 802 / 10 002 | 17 418 / 4 582 | 8 544 | 1 740 |

Passage au niveau lointain : 95 m x `T.lodBias`. Vue intérieure : avant-bras et jambes (5 584 ou 2 060) à la place du pilote.
Ressources : 1,76 Mo dans `assets/fx`. Six courses de suite (Oumzara et Orokhal en alternance, palier moyenne ; quatre en haute) : géométries, textures et objets de scène reviennent au même compte.

## API

- `new Effects(scene)` : `setTrack, setQuality, clear, update, sparks, flash, flameJet, pilot, fire, smoke, dust, impactDust, landing(pos, vel, k), splash, rockHit(pos, vel, n), muzzle(pos, dir, couleur), skid, trail, explosion, scorch` ; propriétés `lineStretch`, `decals`.
- `buildPod(look, { player })`, `animatePod(pod, état, temps, dt)`, `engineRearWorld`. État facultatif : `hull` (0..1), `repairing`, `finished`.
- `surfaceMaterial(params)`, `mobileMaterial(params)`, `updateProbe(mat, bake, x, y, z, k)` (`js/gfx/fx/surface.js`) pour tout objet mobile.
- Outils : `node tools/fx/gallery.mjs --out DIR --what pods,rear,lods,side,engine,nozzle,pilot,dash,boom1,boom2,boom3,jets,geysers,raider,dust --quality haute`, `tools/fx/fluid.py`, `tools/fx/trim.py`.

## Demandes d'intégration

1. Lignes ajoutées hors du lot, à conserver : `js/racer.js` avant `animatePod` (`st.hull`, `st.repairing`, `st.finished`) ; `js/race.js` `onImpact` (`effects.rockHit`) et `onLand` (`effects.landing`). Elles portent le commentaire « lot VFX ».
2. Décalcomanies du lot MAT, une fois par circuit, après la construction du monde. Sans cela, les brûlures sont des particules couchées, qui durent 24 s :
   ```js
   import { decals } from './gfx/materials/decals.js';
   scene.add(decals.build()); effects.decals = decals;
   ```
3. Ancien disque d'ombre : `pod.shadow` n'est plus qu'un objet vide. Supprimer `js/main.js` `pod.shadow.position.set(...)`, `pod.shadow.rotation.y = yaw`, et écrire `scene.add(pod.root)` ; dans `js/race.js`, `scene.add(r.model.shadow)` et `scene.remove(r.model.shadow)` ; dans `js/racer.js` `syncModel`, les lignes `m.shadow.*`. Ensuite, retirer `shadow` de `js/podModel.js`.
4. Entre SKY et PIPE : `js/gfx/atmosphere/ibl.js` rend la scène pendant le chargement, avant que la carte d'ombre `hrShadowMap` existe. WebGL signale alors « Mismatch between texture format and sampler type ». Préparer les ombres avant la capture, ou donner à `hrShadowMap` une texture de profondeur 1 x 1 avec `compareFunction`.
5. Facultatif, PIPE : ondulation thermique en haute et ultra, dans la passe finale, à partir de la position écran des tuyères (`engineRearWorld`).

## Limites connues

- Une bouffée qui traverse une paroi y laisse un bord net : l'adoucir demanderait de relire la profondeur de la scène en cours de rendu.
- Tous les contrôles ont été faits en rendu logiciel : aucune mesure de fréquence d'images, rien n'a été essayé sur un téléphone ni sur un casque.
- Léviathan dépasse la cible de triangles du joueur (84 000 en haute, 27 000 ailleurs) à cause de ses quatre turbines.
- Les particules ne sont pas triées par distance : leur ordre d'émission sert d'ordre de rendu.
- Les fragments d'épave peuvent traverser les rochers et les bâtiments.
- Les volumes de flammes remplissent beaucoup d'écran quand la caméra les traverse ; c'est le poste à surveiller en VR.
