# Mode carrière : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** une carrière jouable de la première course au titre galactique, avec atelier, poids, apparence et rivalités.

**Architecture:** règles pures dans `js/career/` (aucun DOM, aucun three), interface dans `js/career/ui.js`, comportement en piste dans
`js/career/duel.js`. `Race` accepte un `career` facultatif ; absent, elle se comporte exactement comme avant.

**Tech Stack:** JavaScript sans étape de build, three.js embarqué, essais Node et Playwright.

**Spec:** `docs/superpowers/specs/2026-12-25-mode-carriere-design.md`

## Global Constraints
- Course libre inchangée : mêmes temps au tour qu'avant à graine égale (`tools/feel/laps.mjs`).
- Aucune dépendance. Interface en français, contrastes et cibles tactiles de `css/style.css`.
- Réparations prélevées sur la prime seulement, 80 % au plus : l'argent ne baisse jamais après une course.
- Tout texte saisi par le joueur est échappé avant affichage.

## Review Focus
- Sauvegarde abîmée ou d'une autre version : la carrière s'ouvre avec des valeurs saines (tâche 1).
- Stockage du navigateur indisponible : la carrière se joue quand même, avec un avertissement (tâche 1).
- Double clic sur « Continuer » ou deux affichages des résultats : prime versée une seule fois (tâche 4).
- Course quittée en route : ni prime ni perte, retour à la carrière (tâche 4).
- Couleurs changées cent fois : la mémoire ne grossit pas (tâche 2).

## Tasks

### Task 1 : règles de la carrière
**Files:** Create `js/career/data.js`, `js/career/garage.js`, `js/career/state.js`, `js/career/story.js`, `tools/career/test.mjs`
**Produces:**
- `LEAGUES[i] { id, name, tracks[4], laps, prize, need, offset, ai, pack, champion }`, `RIVALS[] { id, name, pod, look, league, trait, aggro, skill, enemies, allies, lines }`
- `computeBuild(car) -> { stats, phys, zones, cooling, mass, look, figures }` ; `buyUpgrade / buyKit / buyShape / setPaint(state, …) -> boolean`
- `newCareer(name, difficulty)`, `loadCareer(storage)`, `saveCareer(state, storage) -> boolean`, `entrants(state, race)`, `settleRace(state, race, report) -> summary`, `ranking(state)`
- [ ] Essais : prix, points, montée de ligue, duel, titre ; réparations plafonnées ; relecture d'une sauvegarde abîmée ; stockage qui lève une erreur ; monotonie du poids (plus lourd = accélère, freine et tourne moins, encaisse plus).
- [ ] Essais : une carrière simulée toujours dernière garde un solde qui ne baisse jamais ; toujours première, elle va au titre.
- [ ] Réaliser, `node tools/career/test.mjs` au vert, commit.

### Task 2 : glisseur personnalisé
**Files:** Modify `js/gfx/fx/podGeometry.js`, `podEngine.js`, `podBody.js`, `js/podModel.js`, `js/gfx/fx/debris.js`
**Produces:** `look` accepte `engineId`, `finId`, `mods { engine, cockpit, hull }` (-1, 0, 1) et des couleurs libres ; les huit d'origine sont inchangés.
- [ ] Essai : géométrie des huit glisseurs identique (empreinte avant / après) ; 100 couleurs de suite gardent un cache borné.
- [ ] Essai : chaque combinaison moteur × ailerons × cockpit × poids se construit sans valeur non finie.
- [ ] Réaliser, vérifier en image, commit.

### Task 3 : course, poids et rivalités en piste
**Files:** Modify `js/racer.js`, `js/race.js`, `js/damage.js`, `js/hud.js` ; Create `js/career/duel.js`, `tools/career/race.mjs`
**Consumes:** `entrants`, `computeBuild`. **Produces:** `new Race({ …, career })`, `race.report() -> { places, contacts, wrecks, health, bestLap }`, `hud.radio(name, text)`.
- [ ] Essai : `laps.mjs` donne les mêmes temps qu'avant en course libre.
- [ ] Essai : un pilote rancunier provoque plus de contacts avec le joueur qu'un pilote indifférent, sans finir dans les obstacles.
- [ ] Réaliser, régler chaque ligue par simulation, commit.

### Task 4 : interface et enchaînement
**Files:** Create `js/career/ui.js`, `css/career.css`, `tools/career/browser.mjs` ; Modify `index.html`, `js/main.js`, `js/ui.js`
- [ ] Essai navigateur : créer un pilote, acheter, changer une couleur, courir, toucher la prime une seule fois, recharger la page et retrouver la carrière ; abandon ; nom `<img onerror>` affiché tel quel ; retour en course libre avec son circuit d'origine.
- [ ] Captures ordinateur et téléphone regardées ; README ; commit et envoi.
