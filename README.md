# HoverRush VR

Course de glisseurs en 3D au rendu réaliste (PBR, éclairage précalculé), jouable dans le navigateur (ordinateur, **téléphone, tablette**)
**et en réalité virtuelle sur Meta Quest 3** (WebXR, directement dans le navigateur du casque).
HTML + CSS + JavaScript, sans étape de build.

> Jeu indépendant : les glisseurs, les pilotes, les planètes et les circuits sont des créations originales, sans lien avec une œuvre existante.

## Contenu

- **16 circuits sur 16 planètes**, à choisir dans le hangar (bouton **CHOISIR LE CIRCUIT**). Chaque circuit a son
  style de tracé (**rapide** : longues courbes et lignes droites ; **technique** : virages serrés enchaînés, piste
  étroite ; **mixte**), ses mécaniques et son ambiance :

| Planète | Circuit | Style | Mécaniques |
|---|---|---|---|
| Oumzara | Boucle des Dunes | mixte | le classique : canyons des pillards, arches de pierre et d'argile, rochers |
| Kaldrun | Échine de Glace | mixte | grotte de glace souterraine, 2 sauts au-dessus des crevasses, courte gorge gardée |
| Tirnavel | Sentiers des Séquoias | technique | piste étroite entre les séquoias, passerelle sur un ravin, tronc creux, 2 sauts |
| Orokhal | Rivières de Lave | mixte | 2 ponts sur la lave, saut au-dessus d'un fleuve de lave, tube de lave, jets de flammes et geysers |
| Ayurelle | Prairies des Lacs | rapide | 2 longs ponts sur les lacs, tunnel sous l'eau |
| Nexahl | Couloirs Aériens | technique | circuit urbain à angles droits, 3 tunnels à travers les tours, toits gardés, trafic |
| Marlowai | Océan des Tempêtes | rapide | lignes droites sur pilotis, 2 sauts entre plateformes au-dessus de l'océan, passage dans la cité |
| Moorvash | Marais Brumeux | technique | le plus sinueux : brume dense, 3 ponts bas sur le marais, racine-tremplin |
| Karrokhesh | Flèches Rouges | technique | 3 canyons infestés de pillards, 2 sauts au-dessus des gouffres, fonderie en feu |
| Elorun | Mer de Nuages | rapide | 3 sauts entre plateformes flottantes au-dessus des nuages, 2 traversées de la cité |
| Hukkaroth | Forêt des Géants | technique | passerelles de bois arquées au-dessus des lagons, tronc creux, saut |
| Ruxhal | Cimetière de Vaisseaux | rapide | 2 traversées de coques d'épaves, épaves en feu, saut |
| Halkarim | Plaine de Sel | rapide | le plus rapide : piste très large, 2 sauts au-dessus des crevasses, grotte de cristaux rouges |
| Tahuriki | Lagons Tropicaux | mixte | d'île en île : 3 ponts au-dessus des lagons, 2 sauts au-dessus de l'eau, falaise gardée |
| Ixmaru | Temples de la Jungle | technique | souterrain sous un temple éclairé aux torches, pont sur la rivière, 2 sauts, ruines gardées |
| Hyphael | Jardins Fongiques | technique | geysers et jets de spores toxiques, tunnel organique lumineux, 2 sauts |

- **Mécaniques de parcours** :
  - **Tunnels et souterrains** : grottes de glace, tubes de lave, tunnel sous un lac, coques d'épaves, troncs creux,
    passages à travers les immeubles. Rangées de lumières qui défilent, son des moteurs qui résonne, pas de météo dedans.
  - **Sauts** : tremplin puis trou au-dessus du vide, de l'eau ou de la lave. Il faut arriver assez vite (environ
    150 km/h minimum), sinon c'est la chute : le glisseur est repêché après le trou, avec le temps perdu.
  - **Ponts** au-dessus de l'eau, des marais, de la lave ou des ravins, avec barrières.
  - **Jets de flammes** (feu, spores toxiques) : latéraux ou en geysers, avec une alerte lumineuse avant chaque
    salve. Ils brûlent le glisseur et peuvent enflammer un moteur.
  - **Canyons avec tireurs embusqués** : seulement sur 7 circuits (Oumzara, Kaldrun, Orokhal, Nexahl, Karrokhesh,
    Tahuriki, Ixmaru).
- Les tracés générés sont validés automatiquement : pas de chevauchement, départ dégagé, virages praticables,
  sauts placés sur des portions assez droites.
- **Sensation de vitesse** : glisseurs à 550–850 km/h au ras du sol, lignes de vitesse, poussière, balises et mâts qui défilent,
  parois de canyon toutes proches, vent et moteurs synthétisés (effet Doppler sur les concurrents), « whoosh » sous les arches,
  champ de vision qui s'élargit et vibrations à l'écran, vibrations du cockpit en VR.
- **Flou de mouvement** (option *Flou de vitesse* : Aucun / Léger / Normal / Fort) : flou radial centré sur le point vers
  lequel on fonce, nul au centre et de plus en plus fort vers les bords et avec la vitesse (encore plus en boost).
  Votre glisseur et le cockpit restent nets : seul le décor qui défile est flouté. Il est désactivé en VR, où un flou plein
  écran provoque de l'inconfort et coûte cher.
- **8 glisseurs** aux formes et caractéristiques différentes ; jusqu'à 7 adversaires pilotés par l'IA.
- **Atelier de réglage** : accélération, vitesse max, maniabilité, freinage, robustesse (armure).
  3 points libres, et on peut baisser une caractéristique pour en renforcer une autre.
- **Dégâts** : chocs contre les parois, les piliers, les rochers et les autres glisseurs, tirs des **pillards**
  postés sur les crêtes. Les dégâts touchent le moteur gauche, le moteur droit, la direction et la coque.
  Un glisseur abîmé **accélère moins, tourne moins bien et plafonne en vitesse**. Un moteur plus faible que l'autre fait dériver le glisseur.
- **Avaries en course** : incendie moteur, direction bloquée (le glisseur tire d'un côté), injecteur encrassé, surchauffe due au boost.
- **Réparation pendant la course** : maintenir la touche de réparation ; le système le plus urgent est choisi
  automatiquement (on peut en changer). Pendant la réparation la poussée est limitée à 70 % et le boost est coupé.
  Coque à zéro : le glisseur explose et repart quelques secondes plus tard.
- **Nombre de tours réglable** (1 à 10), difficulté, fréquence des avaries, agressivité des pillards.

### Mode carrière

Le bouton « Carrière », en haut du hangar, ouvre un second mode ; la course libre ne change pas.

- **Quatre ligues, seize planètes** : Bordure, Confédération, Élite, Couronne galactique. Chaque course rapporte une prime et des points ;
  avec assez de points, on défie le champion de la ligue en duel. Le dernier duel donne le titre de meilleur pilote de la galaxie.
- **Atelier** : moteurs, turbines, direction, freins et refroidissement en cinq niveaux. Moteurs, cockpit et coque existent en version allégée
  (plus vive, plus fragile) ou renforcée (encaisse et bouscule, mais accélère, freine et tourne moins bien). Les effets sont chiffrés avant l'achat.
  Formes des moteurs, du cockpit et des ailerons ; cinq couleurs, gratuites.
- **Rivaux** : seize pilotes ont un caractère, des ennemis et des alliés. Ils retiennent les défaites et les accrochages, ferment la porte ou
  percutent ceux à qui ils en veulent, et se liguent contre le joueur à mesure qu'il monte.
- **Réparations** : prélevées sur la prime, 80 % au plus. On ne peut pas se retrouver bloqué sans argent.

La sauvegarde reste sur l'appareil (stockage du navigateur). En VR, l'atelier se fait dans la page, avant de mettre le casque.
Règles et textes : `js/career/` ; essais : `tools/career/`.

## Lancer le jeu

Les modules ES nécessitent un serveur HTTP (ouvrir `index.html` directement ne fonctionne pas) :

```bash
python3 -m http.server 8000
```

puis ouvrir <http://localhost:8000>.

### Sur téléphone ou tablette

Ouvrez l'adresse du jeu (par exemple celle de GitHub Pages, voir ci-dessous) dans Chrome ou Safari.
Les commandes tactiles apparaissent automatiquement sur les écrans tactiles (option **Tactile** : Auto / Activé / Désactivé).
Au lancement de la course, le jeu passe en plein écran et en paysage quand le navigateur le permet (Android ;
sur iPhone, tournez simplement le téléphone).

- **Direction** : *Joystick* (glisser le pouce gauche à gauche / à droite, le joystick apparaît sous le pouce)
  ou *Inclinaison* (tourner le téléphone comme un volant ; sur iPhone, autoriser l'accès aux capteurs de mouvement).
- **GAZ**, **FREIN**, **BOOST**, **🔧 RÉPARER** : boutons à maintenir. On peut glisser le pouce d'un bouton à l'autre
  (de GAZ vers FREIN) sans le lever.
- Boutons rapides en haut : **⟳🔧** système à réparer, **↺** se replacer sur la piste, **🎥** caméra, **⏸** pause.
- Option **Accélérateur automatique** : le glisseur accélère tout seul (freiner coupe les gaz), pratique en mode inclinaison
  ou pour jouer d'une main.
- Le téléphone vibre lors des chocs et des tirs (Android).
- Option **Qualité** (Auto / Basse / Moyenne / Haute / Ultra) : textures, ombres, effets et densité du décor.
  *Auto* choisit *Moyenne* sur téléphone ; passez en *Basse* si le jeu saccade.

### Sur Meta Quest 3

WebXR exige une page en **HTTPS** (ou `localhost`). Deux possibilités :

1. **GitHub Pages** : *Settings → Pages → Deploy from a branch*, choisir la branche et le dossier racine `/`.
   Ouvrir l'URL obtenue dans le navigateur du Quest, régler son glisseur puis appuyer sur **COURIR EN VR**.
2. **En local, casque branché en USB** (mode développeur activé) :

```bash
adb reverse tcp:8000 tcp:8000
```

puis ouvrir `http://localhost:8000` dans le navigateur du casque.

La course se joue **assis**, dans le cockpit : les réacteurs sont devant vous, le tableau de bord affiche vitesse,
position, carte et état des systèmes. Maintenir le bouton Meta recentre la vue.

## Commandes

| Action | Clavier | Manette | Quest 3 (standard) | Quest 3 (leviers) |
|---|---|---|---|---|
| Accélérer | ↑ / W / Z | Gâchette droite | Gâchette droite | Les deux gâchettes |
| Freiner / reculer | ↓ / S | Gâchette gauche | Gâchette gauche | Poignées |
| Diriger | ← → / A D / Q | Stick gauche | Stick | Différence entre les gâchettes (+ stick) |
| Boost | Espace / Maj | A / RB | A | A |
| Réparer (maintenir) | R | X | X ou poignées | X |
| Système à réparer | Tab / E | Y / LB | Y | Y |
| Caméra poursuite / cockpit | C | B | — | — |
| Se replacer sur la piste | T / Retour arrière | Select / clic stick | Clic d'un stick | Clic d'un stick |
| Pause | Échap / P | Start | B | B |

Sur écran tactile, voir la section *Sur téléphone ou tablette* ci-dessus.

Le mode **leviers** reproduit le pilotage d'un glisseur : chaque gâchette commande un réacteur, pousser davantage
le réacteur gauche fait tourner à droite et inversement.

## Confort en VR

- Caméra toujours à l'horizontale (aucun roulis ni tangage imposé), seul le décor défile.
- Vignette de confort optionnelle qui resserre le champ de vision dans les virages serrés et les frottements.
- Fréquence d'affichage réglable (72 / 90 / 120 Hz), rendu fovéal fixe activé.

## Rendu

Tout ce qui ne bouge pas est calculé à l'avance ; en course, l'appareil ne calcule que ce qui bouge.

- **Précalculé** : rebonds de lumière, ombres du soleil et occlusion du décor (`assets/bake/`), textures compressées pour la carte
  graphique (`assets/textures/`), planches de fumée et de feu (`assets/fx/`), ciel, reflets et arbres lointains (au chargement).
- **En course** : ombres des glisseurs, lumières brèves, particules, eau, vent, post-traitement.

| Palier | Pour | Particularités | Budget (appels / triangles) |
|---|---|---|---|
| basse | téléphone d'entrée de gamme | aucune passe plein écran, matériaux simplifiés | 90 / 200 000 |
| moyenne | téléphone récent | halo lumineux et une passe finale | 130 / 380 000 |
| vr | casque autonome (choisi automatiquement) | aucune passe plein écran, étalonnage dans les matériaux | 110 / 350 000 |
| haute | ordinateur | ombres en cascade, occlusion ambiante, rayons de lumière | 260 / 900 000 |
| ultra | carte graphique dédiée | relief en parallaxe, reflets en espace écran, TAA | 400 / 1 600 000 |

La résolution s'ajuste seule pour tenir la cadence. Options d'adresse : `?perf` (mesures à l'écran), `?tier=vr` (palier imposé),
`?tone=aces`, `?heure=aube|jour|soir|nuit` (sans l'éclairage précalculé), `?bakeview` (éclairage seul).

Le statut de chaque technique est dans [docs/rendu/LISTE.md](docs/rendu/LISTE.md), les règles communes dans
[docs/rendu/CONTRAT.md](docs/rendu/CONTRAT.md).

### Mode photoréaliste (ordinateur avec carte graphique)

`photo.html` est une version à part, en WebGPU : surfaces et rochers scannés, rebonds et reflets en direct, mode photo en pause.
Le lien apparaît dans le hangar quand le navigateur en est capable. Un seul circuit pour l'instant, Oumzara. Détails et limites :
[docs/rendu/PHOTO.md](docs/rendu/PHOTO.md).

### Outils (Node 22 ; Python 3 et numpy pour les textures)

Après toute modification d'un tracé, d'un thème, du relief ou d'un décor, recalculer l'éclairage (environ 30 s par circuit sur 4 cœurs) :

```bash
node tools/bake/bake.mjs --tracks oumzara
```

```bash
node tools/bake/bake.mjs --all
```

Captures et mesures (nécessite Playwright) :

```bash
node tools/shot.mjs --out shots --tracks oumzara --quality haute
```

Essai de la VR sans casque (les deux yeux reçoivent-ils l'image ?) :

```bash
node tools/vr-test.mjs

# Carrière : règles, glisseurs composés, parcours complet dans le navigateur, équilibre d'une ligue, VR
node tools/career/test.mjs
node tools/career/pods.mjs
node tools/career/browser.mjs
node tools/career/race.mjs --league 0
node tools/vr-test.mjs vr carriere
```

## Architecture

```
index.html            interface (hangar, HUD, pause, résultats)
css/style.css         style de l'interface
lib/                  three.js r170 (MIT) et transcodeur Basis (Apache 2.0) embarqués, fonctionne hors ligne
js/main.js            boucle de jeu, chargement, menus, session WebXR
js/gfx/tier.js        paliers graphiques et budgets
js/gfx/shared.js      uniforms partagés (soleil, ciel, vent, humidité...)
js/gfx/materials/     matériau PBR, couches de textures, décalcomanies
js/gfx/bake.js        lecture de l'éclairage précalculé (carte et sondes)
js/gfx/atmosphere/    ciel physique, brume, nuages, reflets d'environnement, océan
js/gfx/geo/           modèles de décor, niveaux de détail, imposteurs, herbe, visibilité
js/gfx/fx/            glisseurs, pilotes, flammes, particules, débris
js/gfx/post/          pipeline HDR, tone mapping, résolution dynamique, panneau ?perf
js/gfx/shadows.js     ombres dynamiques (cascades, capsules)
js/gfx/lights.js      réserve de lumières dynamiques
js/photo/             mode photoréaliste (photo.html), moteur WebGPU dans lib/photo/
js/world/             ciel, eau, terrain, répartition des décors, zone de départ
js/track.js           spline, géométrie de la piste et des falaises, requêtes de position
js/sections.js        tunnels et souterrains
js/tracks/            circuits, thèmes des 16 planètes, générateur de tracés
js/podModel.js        glisseurs ; js/raiders.js : pillards ; js/hazards.js : jets de flammes
js/racer.js           physique du joueur, pilotage de l'IA ; js/race.js : déroulement de la course
js/damage.js          systèmes, avaries, incendies, réparation
js/camera.js          caméra ; js/feel/ : haptique, tampon d'entrées, courbes, audio synthétisé
js/audio.js           mixage et scène sonore
js/input.js, touch.js commandes ; js/hud.js, ui.js : affichage et menus ; js/config.js : équilibrage et réglages
tools/                précalcul (bake), textures, effets, tests et captures
```

Pour ajouter un circuit, ajoutez une entrée dans `js/tracks/planets.js` : un `layout` (graine, rayon, harmoniques
de forme, relief, indices des canyons, largeurs — ou des `corners` pour un tracé urbain à angles droits), des
`sections` (`tunnel`, `bridge`, `jump`, `flames`, positionnées par indice de point de contrôle ou par coordonnées)
et un `theme` qui ne redéfinit que ce qui change par rapport au
thème par défaut (`js/tracks/common.js`) : ciel, soleils, planète dans le ciel, sol, eau ou lave, piste suspendue,
barrières, strates des falaises, façades, décors, météo, trafic, couleurs des tireurs. On peut aussi donner
directement des `points` dessinés à la main, comme pour Oumzara.

Précalculer ensuite l'éclairage du nouveau circuit (voir *Outils*) ; sans fichier, le jeu utilise un éclairage neutre.
