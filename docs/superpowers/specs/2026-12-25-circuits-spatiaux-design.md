# Circuits « spatiaux » : conception

**But.** Ajouter des circuits dont chacun a une idée de pilotage, un obstacle et un panorama que les autres n'ont pas.
L'exemple demandé : un tube où la vitesse colle le glisseur à la paroi et où l'on ne sait plus où est le haut.

## Approches

1. *Tubes décoratifs sur le moteur actuel* (piste plate, projection en x/z). Peu de travail, mais on ne monte pas aux parois.
2. *Moteur physique 3D général* (contacts sur maillage). Tout devient possible, mais l'équilibre des 16 circuits est à refaire.
3. **Retenue** : *physique dans le repère de la surface*. La piste est une bande (abscisse s, latéral, hauteur) posée sur une
   courbe 3D munie d'un repère complet et d'une courbure en travers. Mêmes forces, mêmes réglages ; seule la conversion vers
   le monde change. Les 16 circuits existants n'y passent pas : tracés, temps au tour et éclairage précalculé inchangés.

## Les six circuits

| Circuit | Idée de pilotage | Obstacle propre | Panorama |
|---|---|---|---|
| Artère Abyssale (Nerevoss) | tube fermé, 360° | hélices tournantes | verrières sur les abysses, géants lumineux |
| Ruban de Möbius (Orbéa) | un tour = les deux faces du même ruban | rideaux d'arc électrique | géante à anneaux, station en orbite |
| Chute Libre (Cascavel) | falaise descendue à la verticale, looping, mur | rochers | cataractes de plusieurs centaines de mètres |
| Dos du Léviathan (Ossuaria) | on roule sur l'extérieur d'une colonne vertébrale | épines osseuses | squelette géant au-dessus des nuages |
| Horlogerie Titanesque (Chronaxis) | tracé en huit, qui passe sous lui-même | balanciers, presses, portes | engrenages géants, métal en fusion |
| Œil du Cyclone (Tempestria) | montée en hélice puis long vol plané dans l'œil | rafales, débris en vol | mur du cyclone, éclairs |

## Règles

- **Adhérence** : elle croît avec la vitesse. Trop lent la tête en bas, on décroche : dans un tube on retombe au fond (choc),
  ailleurs c'est la chute et le repêchage. Une alerte prévient avant.
- La pesanteur tire vers le bas du tube à basse vitesse et devient presque imperceptible à pleine vitesse.
- **Caméra** : elle suit la surface. En casque, le cockpit suit aussi la piste : ces circuits sont annoncés « sensations fortes »
  et la vignette de confort se resserre pendant les rotations.
- Les plaques d'accélération sont placées là où il faut oser aller : plafond du tube, dessous de la colonne, bord du mur.
- L'IA lit les mêmes obstacles à l'avance que le joueur.
- Hors périmètre : mode photoréaliste (un seul circuit, Oumzara) et rétroportage des nouveautés sur les anciens circuits.
