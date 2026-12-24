# SKY : ciel, atmosphère, eau, météo, direction artistique lumineuse

Principe : une seule description physique par planète (`theme.time`, `theme.atmosphere`) dont tout découle : soleil, ciel, nuages, brume,
harmoniques sphériques, image d'environnement, couleur de l'eau. `js/gfx/atmosphere/model.js` est en JavaScript pur (utilisable par `tools/bake`).

## Techniques

« Tous » = basse, moyenne, vr, haute, ultra. « Chargement » = une fois, juste avant le premier rendu du circuit.

| Technique | Statut | Où | Paliers | Remarque |
|---|---|---|---|---|
| Éclairage du ciel | précalculé | `model.js` | tous | table 128 x 128 calculée au chargement (environ 0,1 s de JavaScript sur ordinateur) |
| Harmoniques sphériques (projection) | précalculé | `model.js` `skySH` | tous | ordre 2, 9 coefficients, convention `THREE.LightProbe`, écrits dans `G.uSkySH` |
| Éclairage basé sur l'image (IBL) | précalculé | `ibl.js` | tous sauf basse | cube 256 du ciel complet (nuages, astres, relief, sol moyen), PMREM de three, `scene.environment` |
| Éclairage HDRI | équivalent | `ibl.js` | tous sauf basse | l'image HDR est générée, pas photographiée : aucun fichier à charger |
| Soleil et ciel physiques | précalculé | `model.js`, `dome.js` | tous | diffusion simple intégrée + diffusion multiple isotrope (d'après Hillaire) ; ciel rehaussé de 1,4 (`skyGain`), choix artistique |
| Lumière directionnelle | runtime | `sky.js`, `G.uSunDir/uSunColor` | tous | un seul soleil par planète ; lumières three conservées pour les matériaux qui ne lisent pas `G` |
| Unités physiques (lux, lumens, candela) | runtime (lux seulement) | `model.js` | tous | soleil en lux, 1 unité = 25 000 lux, exposition préalable automatique ; les lumières dynamiques ne sont pas en lumens (lot PIPE) |
| Température en kelvins | runtime | `kelvinToRGB` | tous | lieu de Planck, relatif à un blanc de 5600 K |
| Heure de la journée | runtime au chargement | `common.js` | tous | heure fixe par planète ; variantes `?heure=aube|jour|soir|nuit`. Pas de cycle animé : la GI précalculée ne vaut que pour l'heure propre |
| Contre-jour | runtime | `time.az` | tous | azimut défini par rapport au cap du départ : 18 à 44 degrés sur 10 planètes, latéral ailleurs |
| Réflecteur, lumière d'appoint | équivalent | `model.js` | tous | le sol éclairé entre dans la moitié basse du ciel (SH et IBL) : il débouche les ombres |
| Éclairage à trois points | équivalent | thèmes | tous | principale = soleil, appoint = ciel et sol, contre = soleil bas ou aréole de diffusion ; pas de lumières ajoutées |
| Sondes de réflexion | précalculé | `ibl.js` `reflections` | moyenne, haute, ultra | 1 par tunnel + 1 fond de canyon, 4 au plus, 64 px par face. Absentes en vr et basse (doublerait la compilation des shaders) |
| Captures de réflexion | précalculé | `ibl.js` | idem | la scène réelle est rendue une fois ; `scene.environment` suit la caméra avec un fondu de 0,3 s |
| Cubemaps projetées sur boîte / parallaxe | non applicable | | | les objets brillants sont petits et mobiles, les tunnels ne sont pas des boîtes : la correction n'apporterait rien de visible |
| Reflets planaires | non applicable | | | ils redessineraient toute la scène ; l'eau est agitée ou vue de loin, le cube du ciel suffit |
| Ombres des nuages | runtime | `clouds.js` | tous | tuile 128, dérive avec le vent, `G.uCloudShadow` ; déjà lue par l'eau et la lave, MAT doit la lire pour le reste |
| Atmosphère physique, Rayleigh, Mie | précalculé | `model.js` | tous | coefficients par planète, absorption de type ozone, phase de Cornette-Shanks |
| Perspective aérienne | runtime | `fog.js` | tous | extinction par canal ; couleur = ciel à l'horizon dans l'azimut du regard, sans texture |
| Brouillard en hauteur, exponentiel en hauteur | runtime | `fog.js` | tous | intégrale analytique ; par sommet en basse, par pixel ailleurs |
| Brouillard volumétrique | équivalent | `fog.js`, `veils.js` | tous | brume analytique + nappes instanciées ; pas de volume ombré |
| Brouillard par froxels | non applicable | | | demande des compute shaders ou une cible 3D par image, hors budget mobile et VR |
| Rayons divins | runtime (PIPE) | `post/depthfx.js` | haute, ultra | la passe appartient à PIPE et lit `G.uSunDir` ; le disque solaire HDR du dôme l'alimente |
| Rayons crépusculaires | runtime | `veils.js` | moyenne, vr | voiles additifs alignés sur le soleil (1 appel), planètes avec `shafts` ; ils ne sont pas masqués par la géométrie |
| Nuages volumétriques | runtime amorti / précalculé | `clouds.js` | haute, ultra / autres | lancer de rayons dans un bruit 3D vers un panorama : recalculé par 48 bandes puis fondu (haute, ultra), une seule fois (autres) |
| Dôme céleste | runtime | `dome.js` | tous | 1 appel, dessiné après les opaques ; disque solaire HDR avec assombrissement centre-bord |
| Champ d'étoiles, voie lactée | runtime | `dome.js` | tous | jusqu'à 2600 points scintillants, masqués par les nuages |
| Clair de lune | runtime | `?heure=nuit` | tous | même modèle avec 0,3 lux ; aucune planète n'est nocturne par défaut |
| Système météorologique | runtime | `weather.js`, thèmes | tous | état fixe par planète (pas de transition pendant la course) |
| Particules de pluie / neige | runtime | `weather.js` | tous | 9 types, vertex shader seul, étirées par la vitesse, sans collision avec le décor |
| Éclairs | runtime | `storm.js` | tous | Marlowai seulement ; deux impulsions au plus ; pas de hausse de lumière globale en VR |
| Système de vent | runtime | `G.uWind` | tous | direction et force par planète, rafales |
| Poussière, brume | runtime | `weather.js`, `veils.js` | tous (nappes : sauf basse) | |
| Ondulation thermique | non fait ici | `atmosphere.heat` | | distorsion plein écran : demandée à PIPE, pas encore faite ; inconfortable en VR |
| Océan FFT | précalculé | `ocean.js` | tous | spectre de Phillips, FFT inverse au premier usage, 32 images en boucle de 9 s ; animé en haute et ultra, deux couches défilantes ailleurs |
| Vagues de Gerstner | runtime | `water.js` | moyenne et vr (2), haute et ultra (4) | Marlowai seulement ; ailleurs la surface est plane avec des normales |
| Caustiques | équivalent | `water.js` | tous sauf basse | motif animé ajouté depuis la surface, pas de projection réelle sur le fond |
| Brouillard sous-marin | runtime | `fog.js` | tous | tunnel noyé d'Ayurelle : absorption par canal, fondu à l'entrée |
| Réfraction | équivalent | `water.js` | tous | trajet optique selon Snell et transparence réelle ; l'image du fond n'est pas déformée |
| Écume, vagues de rivage | runtime | `water.js` | tous | fronts selon la profondeur ; crêtes selon la compression de la houle |
| Cartes de flux | runtime | `water.js` (lave) | tous | champ de vitesse analytique, deux phases fondues |
| Couleur selon la profondeur | runtime | `water.js` | tous | fond cuit depuis `env.heightAt` (224 x 224 ou 144 x 144), Beer-Lambert par canal |
| Reflets de l'eau | runtime | `water.js` | tous | cube du ciel, Fresnel, GGX du soleil ; le décor proche ne se reflète pas (SSR de PIPE en ultra) |
| Surfaces mouillées | runtime | `G.uWet/uSnow/uDust` | tous | valeurs écrites par SKY, aspect rendu par MAT |
| Ondulations | runtime | `water.js` | haute, ultra | `waterRipple(x, z, force)`, sillage automatique depuis `G.uCaps` ; impacts de pluie à partir de moyenne |
| Scénarisation des couleurs, hiérarchie des valeurs, composition | runtime | `js/tracks/*` | tous | intention écrite en tête de chaque thème ; `grade` lu par PIPE |

## Script lumineux des planètes

| Planète | Heure | Idée |
|---|---|---|
| Oumzara | matin | sable doré, ciel profond, lumière rasante de côté |
| Kaldrun | matin polaire | soleil pâle de face, ombres bleues |
| Tirnavel | sous-bois | verts sourds, brume basse, percées |
| Orokhal | crépuscule de cendres | ciel de braise, la lave éclaire |
| Ayurelle | après-midi | grands cumulus, lacs bleus |
| Nexahl | dernière lueur | indigo et orange, fenêtres |
| Marlowai | tempête | gris argent, éclairs |
| Moorvash | aube brumeuse | plans de silhouettes, vert gris |
| Karrokhesh | fin d'après-midi | ciel rose, falaises en feu, planète annelée |
| Elorun | coucher de soleil | violet et pêche au-dessus des nuages |
| Hukkaroth | fin de matinée | canopée, lagons turquoise |
| Ruxhal | midi | blanc écrasant, poussière |
| Halkarim | matin blanc | mauve et sel, accents rouges |
| Tahuriki | midi tropical | cyan saturé |
| Ixmaru | heure dorée | géante gazeuse, humidité |
| Hyphael | crépuscule | horizon jaune, zénith bleu canard |

## API

- `model.js` : `skyRadiance(theme, dir, out)`, `skyTable(theme)`, `skySH(theme)`, `sunLight(theme)` -> `{ dir, color, kelvin, lux }`, `hemisphere(theme)`,
  `kelvinToRGB(k)`, `LUX_PER_UNIT`. Aucune dépendance. `dir` : tableau ou `{ x, y, z }` unitaire. Le disque solaire n'est pas inclus.
- `fog.js` : `uAtm`, `fogGLSL` (`atmHorizon(dir)`, `atmFog(rel, camY, trans, scat)`). Un `ShaderMaterial` avec `fog: true` ajoute `uAtm` à ses uniforms, inclut les chunks
  habituels, écrit `vec4 mvPosition` dans le vertex shader et place `fog_fragment` avant `tonemapping_fragment`.
- `clouds.js` : `cloudShadowTexture` (R = transmission). `mix(1.0, texture2D(t, pos.xz * G.uCloudShadow.z + G.uCloudShadow.xy).r, G.uCloudShadow.w)`.
- `ibl.js` : `reflections.at(pos)` (texture PMREM pour `material.envMap`), `uSkyCube` (cube HDR avec mips).
- `noise.js` : `noiseTexture()` (tuile 256, R fbm, G cellules, B haute fréquence, A crêtes).
- `water.js` : `waterRipple(x, z, force)`. `sky.js` : `prepareSky`, déclenché par `scene.onBeforeRender(renderer)` (appelé par `prepareGpu` avant la compilation).

## Demandes d'intégration

- **PIPE**, ondulation thermique hors VR : force `track.theme.atmosphere.heat` (0..1), à limiter à la zone de l'horizon.
- **PIPE** : `scene.onBeforeRender` est réservé à SKY (cartes du ciel) ; ne pas l'écraser. Les mesures de `renderer.info` incluent une bande de nuages par image en haute et ultra.
- **MAT** : lire `cloudShadowTexture` comme ci-dessus ; ne pas remplacer `#include <opaque_fragment>` sans le garder (le brouillard y est greffé).
- **BAKE** : `import { skyRadiance, sunLight } from '../../js/gfx/atmosphere/model.js'` ; soleil = `sunLight(theme).color` (éclairement perpendiculaire).
  Dans `bake.load`, ignorer les données si l'heure est une variante : `if (getTrackDef(id).theme.time.variant) return false;`
- **VFX** : reflets des glisseurs en tunnel : `mat.envMap = reflections.at(pos)` (facultatif, `scene.environment` suit déjà la caméra).
- **FEEL**, chute dans l'eau, dans `Race.onFall` : `import { waterRipple } from './world/water.js'; waterRipple(p.x, p.z, 1);`
- **GEO** : `cloudPuff` (Elorun) peut être retiré : la mer de nuages et les nuages volumétriques le remplacent.

## Limites connues

- Les nuages sont à l'infini : pas de parallaxe quand on se déplace, on ne les traverse pas.
- Près du zénith, le panorama manque de résolution (étirement léger), visible seulement en regardant droit vers le haut.
- Dans un tunnel, l'extérieur lointain garde sa brume mais perd celle des 260 premiers mètres.
- Les changements d'heure par l'adresse modifient la direction du soleil : l'éclairage précalculé doit alors être ignoré.
- Vérifié en rendu logiciel uniquement : aucune mesure de fréquence d'images, aucun essai sur casque ou téléphone.

## Vérifications

Captures `tools/shot.mjs` en course, tone mapping AgX et `theme.grade` actifs, avant fusion de MAT, GEO, VFX et BAKE : les 16 circuits en haute, puis
Oumzara, Marlowai, Orokhal et Elorun en basse, moyenne, vr (`--tier vr`, à l'écran, sans session WebXR) et ultra. Aucune erreur de shader ni de console.

Déjà fait dans `js/main.js` : appel de `scene.onBeforeRender(renderer)` avant `renderer.compile` ; `renderOrder` du ciel laissé au dôme.

Coût propre au ciel, à l'eau et à la météo : 8 appels environ au plus ; triangles au plus : relief 12 000, océan 22 000 (haute), mer de nuages 18 000.
