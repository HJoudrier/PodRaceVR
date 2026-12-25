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
| Audio spatial | runtime | `js/feel/audio/space.js`, `engines.js`, `mixer.js` | tous | Adversaires et effets positionnés : panoramique, distance, derrière plus sourd. Réserve de 5, 3 (tactile) ou 2 voix (lite) |
| HRTF | non applicable | | | Retiré : chaque source mobile coûtait 1 à 2 % d'un cœur de serveur, de quoi affamer le fil audio d'un téléphone ou d'un casque (son qui se coupe) |
| Occlusion / obstruction | runtime | `acoustics.js` `occlusion` | tous | Trois points du trajet projetés sur la piste : passe-bas et gain. Ne connaît que parois et tunnels, pas les rochers ni le décor |
| Zones de réverbération | runtime | `acoustics.js` `Reverb` | tous | Plein air, forêt, canyon, ville, tunnel, glace ; un convolueur par lieu, préparé au départ et débranché quand il ne sert pas |
| Réverbération par convolution | précalculé + runtime | `dsp.js` `impulse` | tous (0,9 s en lite) | Réponses générées au départ, pas des mesures de lieux réels |
| Ambisonie | équivalent | `audio.js` `buildAmbience` | tous | Deux haut-parleurs virtuels à direction fixe dans le monde. Pas de vrai champ B : WebAudio n'a pas de décodeur et le gain serait inaudible ici |
| Audio procédural | précalculé | `enginesynth.js`, `sfx.js`, `bank.js`, `worker.js` | tous | Aucun fichier son. Tout est rendu une fois, dans un worker : moteurs en cinq boucles par bande de régime, postcombustion, incendie, raclage, bruitages en plusieurs prises. En course, on ne fait que relire et doser |
| Musique adaptative | précalculé + runtime | `music.js` | tous | 7 couches composées par circuit, rendues hors ligne, dosées selon vitesse, place, dernier tour, danger |
| Mixage dynamique | runtime | `mixer.js` | tous | 6 bus, atténuation lors des gros sons (moteurs : presque pas, et selon la distance), limiteur, écrêtage doux, voix à priorité |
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

Audio hors ligne (`tools/feel/audio.mjs`, vraie course sur oumzara, 48 kHz) : aucune valeur invalide, aucun échantillon écrêté.
Mixage : crête de -0,8 dBFS, RMS moyen de -13 dBFS. Seuls : moteurs -15 dB, effets -18 dB (-12 pendant un choc), musique -26 dB,
ambiance -29 dB, air -35 dB. Ces mesures ne disent rien du timbre : il a été réglé au spectre, pas à l'oreille.

## Le son qui se coupait

Causes trouvées et corrigées (`tools/feel/cuts.mjs` échoue sur l'ancienne version, passe sur la nouvelle) :

| Cause | Avant | Après |
|---|---|---|
| Fil audio surchargé (`PannerNode` mobiles, boucles muettes toujours lues) | 11,2 % d'un cœur de serveur | 3,4 % |
| Réserve de la carte son au minimum | 10 ms | 40 ms |
| Moteurs écrasés par toute explosion, même à l'autre bout du circuit | -9 dB | rien au loin, -2,4 dB de près |
| Moteurs muets pendant une chute ou une destruction | 2 à 3 s | ils s'éteignent en râlant, puis redémarrent |
| Contexte suspendu par le système (notification, sortie audio) | jamais relancé | relancé seul, ou au premier geste |
| Réverbération calculée au changement de lieu | 15 à 27 ms de blocage | moins de 1 ms |

Les sous-alimentations de la carte son n'ont pas pu être reproduites dans le conteneur de développement : le gain de marge est
mesuré, son effet sur un téléphone ou un casque reste à confirmer.

## Régime moteur

`Regime` (`enginesynth.js`) : ralenti, coups de gaz à vide sur la grille, quatre étages de poussée (le régime grimpe, retombe,
repart ; seuils dans `STAGES`), chute et pétarades quand on lâche les gaz, surrégime en boost et en l'air. Il pilote la cadence
d'allumage (`firing`, 34 à 230 Hz), le fondu entre les boucles, le filtre et le sifflement de turbine.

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
- Sans worker (vieux navigateur), les sons sont calculés sur le fil principal, un à la fois.

## Outils

`node tools/feel/test.mjs` (23 vérifications), `cuts.mjs` (coupures, régimes, présence des sons ; quelques secondes), `sounds.mjs` (chaque son isolé), `audio.mjs` (mixage), `laps.mjs` (temps au tour).
