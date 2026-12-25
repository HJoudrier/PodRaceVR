# Mode photoréaliste (`photo.html`)

Version à part pour ordinateur avec carte graphique, dans un navigateur qui propose WebGPU (Chrome ou Edge à jour). Elle ne
s'appuie sur aucun compromis du téléphone ou du casque, et le jeu normal ne charge aucun de ses fichiers. Circuit disponible : **Oumzara**.

## Ce qui est partagé, ce qui change

Course, physique, IA, tracés, commandes, son et interface sont ceux du jeu. Dans `photo.html`, la carte d'import remplace les seuls
modules graphiques par ceux de `js/photo/` ; un remplaçant peut importer l'original en ajoutant `?orig` à l'adresse.
three.js 0.188 (WebGPU, shaders TSL) est dans `lib/photo/`, à côté de la version r170 du jeu.

## L'image

| Élément | Technique | Fichier |
|---|---|---|
| Surfaces | scans CC0 projetés sans couture, relief en parallaxe de près, variantes de tuile | `scan.js`, `material.js` |
| Décor | falaises, rochers, arbres et buissons scannés, trois niveaux de détail | `scatter.js` |
| Lumière indirecte | base précalculée du jeu, plus rebonds et occlusion en espace écran (SSGI) | `light.js`, `post.js` |
| Soleil | ombres en cascade jusqu'à 320 m, puis ombres précalculées | `world.js` |
| Reflets | ciel filtré et occulté, plus reflets en espace écran (SSR) | `light.js`, `post.js` |
| Ciel | modèle physique du jeu, nuages volumiques calculés une fois dans un panorama | `sky.js`, `clouds.js` |
| Objectif | exposition adaptative, profondeur de champ, flou de vitesse, halo, courbe AgX, grain | `post.js`, `game.js` |
| Mode photo | en pause : moyenne de 512 échantillons (sous-pixel, objectif, disque solaire, rebonds) | `photomode.js`, `photoui.js` |

## Options d'adresse

`?niveau=moyenne|haute|extreme`, `?perf` (cadence, taille d'image, appels, triangles), `?ev=1.2` (exposition).
La résolution baisse seule jusqu'à 55 % pendant la course si la cadence passe sous 60 images par seconde (menu : Résolution).

## Limites connues

- **Cadence jamais mesurée sur une vraie carte graphique** : les essais tournent sur un moteur logiciel.
- Pas d'eau, donc pas encore les circuits qui en ont ; les 15 autres circuits attendent la validation d'Oumzara.
- Les rebonds et reflets en direct ne voient que ce qui est à l'écran. Le mode photo n'est pas un tracé de chemins.
- Textures en WebP : environ quatre fois plus de mémoire vidéo que des textures compressées.
- Ni casque ni commandes tactiles dans ce mode.

## Outils

Une capture, à une distance donnée sur le circuit (mètres, hauteur) ou en course :

```bash
node tools/photo/shot.mjs --out shots --at "430,4" --w 960 --h 544 --frames 12
```

Les essais (un nom ou plusieurs pour n'en lancer qu'une partie) :

```bash
node tools/photo/test.mjs
```

Les scans se retéléchargent avec `tools/photo/assets.mjs` ; sources et licences dans `assets/photo/`.
