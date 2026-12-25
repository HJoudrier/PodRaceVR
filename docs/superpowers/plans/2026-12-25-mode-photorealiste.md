# Mode photoréaliste : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** une course complète sur Oumzara dans `photo.html`, en WebGPU, avec surfaces scannées, lumière indirecte en direct et mode photo.

**Architecture:** page séparée dont la carte d'import remplace seulement les modules graphiques GLSL par des versions TSL de `js/photo/` ; course, physique, tracés, son et HUD sont les modules actuels, inchangés. Image : passe de scène à sorties multiples, puis lumière indirecte, reflets, lissage temporel et finition.

**Tech Stack:** three.js 0.188 (WebGPU, TSL), KTX2/Basis, modèles et surfaces CC0 de Poly Haven, Playwright avec le pilote Vulkan `lavapipe`.

**Spec:** `docs/superpowers/specs/2026-12-25-mode-photorealiste-design.md`

## Global Constraints

- Aucune ressource du mode n'est chargée par `index.html` ; le jeu existant passe toujours ses tests.
- Code dans `js/photo/`, bibliothèque dans `lib/photo/`, ressources dans `assets/photo/`.
- Chaque ressource scannée : licence CC0, source et auteur notés dans `assets/photo/SOURCES.md`.
- Oumzara seulement. Ni DLSS ni ray tracing matériel. Aucune fluidité annoncée sans mesure sur une vraie carte.
- Essais avec `VK_DRIVER_FILES=/opt/lavapipe/lvp_icd.json` et `--use-angle=vulkan` (SwiftShader fait planter WebGPU).

## Review Focus

- Navigateur sans WebGPU, ou carte refusée : message clair et lien vers le jeu normal (tâche 2).
- Carte graphique perdue en course : message et rechargement proposé, pas d'écran figé (tâche 2).
- Téléchargement d'un scan interrompu : la surface garde une couleur neutre, la course reste jouable (tâche 1).
- Fenêtre redimensionnée ou écran 4K : cibles recréées sans erreur, résolution dynamique active (tâche 8).
- Mode photo quitté en plein calcul : la course reprend exactement où elle était (tâche 7).

## Tasks

### Task 1 : ressources scannées
**Files:** Create `tools/photo/assets.py`, `tools/photo/manifest.json`, `js/photo/assets.js`, `assets/photo/SOURCES.md`
**Produces:** `surfaces.get(nom) -> { map, normal, arm, height }` (textures, neutres tant que non chargées) ; `models.load(nom) -> Promise<{ lods: BufferGeometry[], material }>` ; `assetsReady() -> Promise`.
- [ ] Essai `tools/photo/test.mjs assets` : chaque entrée du manifeste a ses fichiers, une source CC0, et le total tient sous 150 Mo.
- [ ] Essai : un fichier en erreur 404 laisse la texture neutre, `assetsReady()` se résout.
- [ ] Télécharger, réduire, compresser ; commit.

### Task 2 : page et moteur WebGPU
**Files:** Create `photo.html`, `js/photo/main.js`, `js/photo/renderer.js`, `tools/photo/shot.mjs`
**Produces:** `createRenderer() -> Promise<WebGPURenderer | null>` ; `window.__photo = { ready, errors, camera, setCamera, step }`.
- [ ] Essai : sans `navigator.gpu`, `#photo-unsupported` est visible et contient un lien vers `index.html`.
- [ ] Essai : après `device.destroy()`, `#photo-lost` est visible.
- [ ] `shot.mjs --at s,h` relit les pixels d'une cible de rendu et échoue sur toute erreur de console ou de GPU ; commit.

### Task 3 : piste, falaises et terrain
**Files:** Create `js/photo/compat/{surface,materials,toon,pbr,bake,plume,raiderMesh,particles,decals}.js`, `js/photo/ground.js`, `js/photo/track.js`
**Consumes:** `surfaces.get`. **Produces:** `scanMaterial({ layers, mapping, scale, relief }) -> MeshPhysicalNodeMaterial`.
- [ ] Essai : piste, parois, arches et terrain visibles depuis quatre caméras fixes, zéro erreur, aucun pixel noir isolé ou non fini.
- [ ] Mélange de deux échelles, projection triplanaire, occlusion par parallaxe, variation à grande échelle ; commit.

### Task 4 : lumière et image
**Files:** Create `js/photo/sky.js`, `js/photo/light.js`, `js/photo/post.js`
**Produces:** `buildPost(renderer, scene, camera, tier) -> { render(dt), resize(), dispose() }`.
- [ ] Essai : une paroi rouge à l'ombre teinte le sol voisin (écart mesuré avec et sans lumière indirecte).
- [ ] Ciel et soleil de `js/gfx/atmosphere/model.js`, ombres en cascade, carte précalculée en base, SSGI, SSR, TRAA, exposition, finition ; commit.

### Task 5 : décor dense
**Files:** Create `js/photo/scatter.js`
**Consumes:** `models.load`, `placeProps(env)`. **Produces:** `buildScatter(env) -> { update(camera), dispose() }`.
- [ ] Essai : placement identique à graine égale, aucun objet sur la piste (`grid.nearest` > demi-largeur + 1 m).
- [ ] Falaises, rochers, cailloux et plantes scannés, niveaux de détail, élimination par cellule ; commit.

### Task 6 : course complète, glisseurs et effets
**Files:** Modify `js/photo/main.js` ; Create `js/photo/{pods,fx}.js`
- [ ] Essai : `Race` du jeu simulée 180 s en pilote automatique dans la page, arrivée atteinte, zéro erreur.
- [ ] Matériaux de carrosserie (vernis, rayures, poussière), flammes, poussière, étincelles, pillards, pièges, HUD, menu, son ; commit.

### Task 7 : mode photo
**Files:** Create `js/photo/pathtracer.js`
**Produces:** `new PathTracer(renderer, scene).start(camera)`, `.sample()`, `.stop()`.
- [ ] Essai : la variance d'une zone fixe baisse entre 4 et 64 échantillons ; après `.stop()`, position et temps de course inchangés.
- [ ] Touche P et bouton de pause, caméra libre, export PNG ; commit.

### Task 8 : réglages, menu et documentation
**Files:** Modify `index.html`, `js/ui.js`, `README.md` ; Create `js/photo/tier.js`, `docs/rendu/PHOTO.md`
- [ ] Essai : `index.html` ne demande aucun fichier de `photo/` ; le bouton n'apparaît qu'avec WebGPU ; redimensionnement 640x360 puis 3840x2160 sans erreur.
- [ ] Trois niveaux, résolution dynamique, panneau `?perf` ; tests existants relancés ; commit.
