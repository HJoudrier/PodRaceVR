# Lot FEEL : audio, caméra, commandes, physique, sensations

Statuts : `runtime` (calculé pendant la course), `précalculé` (une fois, au chargement ou au départ), `équivalent`, `non applicable`.
Paliers : « lite » = palier `basse` ; les autres dépendent de `T.touch`.

## Techniques

| Technique | Statut | Où | Paliers | Remarque |
|---|---|---|---|---|
| Physique des véhicules | runtime | `js/racer.js` | tous | Suspension à ressort (13 rad/s, amortissement 0,72) qui suit la pente ; glisse latérale : 14 % de la rotation du nez, plus 25 % au freinage. Joueur seulement : les IA suivent la piste, seule leur attitude est animée |
| Corps rigides (collisions entre glisseurs) | runtime | `race.js` `racerCollisions` | tous | Impulsion à deux corps avec masses, restitution 0,35, et rotation par bras de levier (joueur). Mouvement plan : pas de moteur physique 3D |
| Secousses de caméra / de l'écran | runtime | `js/camera.js` | hors VR | « Trauma » au carré x bruit cohérent, translation et rotation, coup latéral du côté du choc. La caméra bouge, pas l'image du HUD |
| Arrêt sur impact | runtime | `race.js` `hitStop` | hors VR | Temps x 0,12 pendant 0,11 s au plus, gros chocs seulement, 1,4 s de repos entre deux |
| Retard / lissage de la caméra | runtime | `js/camera.js` | hors VR | Ressorts indépendants pour angle, distance, hauteur, roulis, champ de vision |
| Anticipation de la caméra | runtime | `js/camera.js` `lookAhead` | hors VR | Regarde vers la piste 30 à 130 m plus loin |
| Plans cinématiques départ / arrivée | runtime | `js/camera.js` `cinematic` | hors VR, vue poursuite | Départ écourté dès qu'on touche aux gaz ; rien si les secousses sont coupées |
| Fenêtre de tolérance après une chute | équivalent | `racer.js` `saveJump` | tous | Bord de tremplin : 0,25 s pendant lesquelles un élan presque suffisant est complété. Vitesse minimale mesurée sur Kaldrun : 31 m/s au lieu de 35. Sortir du tremplin sur le côté n'a jamais été pénalisé par le jeu |
| Mise en mémoire tampon des entrées | runtime | `js/feel/buffer.js` | tous | Boost 0,28 s, réparation 0,3 s |
| Annulation d'animation | équivalent | `js/feel/buffer.js` | tous | Boost ou frein interrompt la réparation à la même image ; l'avancement (extinction, déblocage) s'efface en douceur |
| « Juice » | runtime | ensemble | tous | Départ canon, frôlements récompensés (surchauffe -12), aspiration (+2,5 % de vitesse, joueur et IA), sons, vibrations |
| Retour haptique / vibrations | runtime | `js/feel/haptics.js` | tous | Un même motif pour téléphone, manette, manettes Quest (côté du choc). Safari iOS n'offre pas de vibreur aux pages web. Non essayé sur du matériel réel |
| Commandes réactives | runtime | `js/input.js`, `js/touch.js` | tous | Clavier : 60 % de braquage en 0,083 s ; zones mortes et courbes progressives ; inclinaison lissée |
| Courbes d'interpolation | runtime | `js/feel/curves.js` | tous | Accélération douce, ressort implicite stable à tout pas de temps |
| Écrasement et étirement | équivalent | `racer.js`, `camera.js` | tous | Une carrosserie métallique ne se déforme pas : c'est la suspension qui s'enfonce et le bras de caméra qui s'étire |
| Anticipation | équivalent | `racer.js` | tous | Le pod se cabre à l'accélération et plonge au freinage ; le régime moteur monte avant la vitesse |
| Prolongement du mouvement | runtime | `racer.js` `updateAttitude` | tous | Les réacteurs suivent la nacelle avec retard et dépassement (ressorts sous-amortis) |
| Audio spatial | runtime | `js/feel/audio/engines.js`, `mixer.js` | tous | Adversaires et effets positionnés ; réserve de 5, 3 (tactile) ou 2 voix (lite) |
| HRTF | runtime | idem | 3 voix ; 1 en tactile ; 0 en lite | Une voix HRTF le reste ; les adversaires proches sont répartis sur les voix disponibles, sans garantie d'obtenir une voix HRTF |
| Occlusion / obstruction | runtime | `acoustics.js` `occlusion` | tous | Trois points du trajet projetés sur la piste : passe-bas et gain. Ne connaît que parois et tunnels, pas les rochers ni le décor |
| Zones de réverbération | runtime | `acoustics.js` `Reverb` | tous | Plein air, forêt, canyon, ville, tunnel, glace ; fondu entre deux convolueurs |
| Réverbération par convolution | précalculé + runtime | `dsp.js` `impulse` | tous (0,9 s en lite) | Réponses générées au départ, pas des mesures de lieux réels |
| Ambisonie | équivalent | `audio.js` `buildAmbience` | tous | Deux haut-parleurs virtuels à direction fixe dans le monde. Pas de vrai champ B : WebAudio n'a pas de décodeur et le gain serait inaudible ici |
| Audio procédural | précalculé + runtime | `js/feel/audio/*` | tous | Aucun fichier son. Bruitages et granulation rendus une fois, moteurs synthétisés en direct. Pas d'AudioWorklet : les noeuds natifs suffisent et coûtent moins sur mobile |
| Musique adaptative | précalculé + runtime | `music.js` | tous | 7 couches composées par circuit, rendues hors ligne, dosées selon vitesse, place, dernier tour, danger |
| Mixage dynamique | runtime | `mixer.js` | tous | 5 bus, atténuation lors des gros sons, limiteur, écrêtage doux, voix à priorité |
| Détection de la surface des pas | équivalent | `js/feel/surface.js` | tous | Surface survolée : souffle du coussin, réceptions et chocs. Table par circuit, joueur seulement |
| Effet Doppler | runtime | `engines.js` `RivalVoice` | tous | Calculé (l'API native a été retirée) ; célérité 650 m/s, volontairement irréaliste |
| Paysages sonores d'ambiance | précalculé | `dsp.js` `ambienceLoop` | tous | 10 boucles : vent, froid, pluie (avec tonnerre), lave, forêt, jungle, marais, océan, ville, spores |

## Mesures

Temps au tour moyen, glisseur Comète, pilote automatique, hasard déterministe (`tools/feel/laps.mjs`).
Seul en piste, sans dégâts, 8 tirages de 2 tours :

| Circuit | Avant (s) | Après (s) | Écart |
|---|---|---|---|
| oumzara | 38,46 | 38,68 | +0,6 % |
| kaldrun | 47,00 | 47,06 | +0,1 % |
| nexahl | 43,97 | 44,10 | +0,3 % |
| marlowai | 44,54 | 44,57 | +0,1 % |
| elorun | 44,46 | 44,60 | +0,3 % |
| orokhal | 46,48 | 46,52 | +0,1 % |

Sur les 16 circuits : de -2,5 % (ixmaru) à +0,7 % (moorvash), moyenne +0,1 %. En peloton (16 courses par circuit, 6 circuits) : joueur
de -1,9 à +1,1 %, IA de -0,9 à +0,6 %, toutes les IA terminent.

Attention : le pilote automatique a lui aussi été adapté (il vise avec la direction du mouvement, glisse comprise). Avec l'ancien
pilotage, la même physique donnait de -3,3 % à +3,1 % (moorvash hors tolérance de peu), un seul tirage par circuit.

Audio hors ligne (`tools/feel/audio.mjs`, vraie course, 48 kHz) : aucune valeur invalide, aucun échantillon écrêté.
Mixage complet sur oumzara, kaldrun et marlowai : crête maximale de -1,9 à -1,5 dBFS, RMS moyen de -16 dBFS (palier lite : crête -2,2 à -1,4, RMS de -17,6 à -17,9). Seuls, en course,
sur oumzara : moteurs -17 dB, musique -23 dB, ambiance -29 dB. Ces mesures ne disent rien du timbre : personne n'a encore écouté le résultat.

## Demandes d'intégration (PIPE)

`js/config.js`, dans `DEFAULT_SETTINGS` (sans quoi `loadSettings` ignore ces clés) :
```js
  musicVolume: 0.5,       // 0 = pas de musique
  shake: null,            // secousses 0..1 ; null = selon le réglage « réduire les animations » du système
  haptics: true,          // vibrations (téléphone, manette, manettes du casque)
```
`js/main.js`, après chaque `audio.setVolume(...)` (dans `init` et dans `onChange`) :
```js
audio.setMusicVolume(settings.musicVolume);
```
`js/main.js`, dans `beginRace` : supprimer le bloc `race.haptic = (pattern) => { ... };`, remplacé par `js/feel/haptics.js`.
`js/main.js`, dans `loop`, pour que les particules ralentissent avec l'arrêt sur impact :
```js
effects.update(dt * race.timeScale, listener.pos, p.vel, Math.abs(p.speed), p.boost, p.groundY);
```
`js/ui.js`, après le curseur « Volume » :
```js
seg('Musique', 'musicVolume', [[0, 'Aucune'], [0.25, 'Discrète'], [0.5, 'Normale'], [1, 'Forte']]);
seg('Secousses', 'shake', [[null, 'Auto'], [0, 'Aucune'], [0.5, 'Légères'], [1, 'Normales']]);
seg('Vibrations', 'haptics', [[true, 'Oui'], [false, 'Non']]);
```

## Pour VFX

- `racer.syncModel` écrit `enginePair.rotation.x`, `enginePair.rotation.y` et `enginePair.position.x` avant `animatePod`, qui ne doit pas les
  écraser (câbles et arc d'énergie les suivent déjà par la matrice).
- `racer.surface` (joueur) : `sand rock dirt grass snow ice salt metal water lava void`. `racer.slope`, `racer.airborne`, `racer.draft` pour tous.

## Limites connues

- Rien n'a été essayé sur téléphone, manette ou casque réels, ni écouté.
- La grille de départ et les tests utilisent le pilote automatique, pas un joueur humain : l'agrément des commandes reste à juger.
- Au départ d'une course, la musique arrive quelques instants après le reste (rendu asynchrone).
- Bruitages, ambiance et réponses impulsionnelles sont calculés sur le fil principal : léger travail au départ, étalé pour les bruitages.

## Outils

`node tools/feel/test.mjs` (23 vérifications), `sounds.mjs` (chaque son isolé), `audio.mjs` (mixage), `laps.mjs` (temps au tour).
