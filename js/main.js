// Point d'entrée : rendu, boucle de jeu, caméras, menus, pause, résultats et session WebXR (Meta Quest).
import * as THREE from 'three';
import { TRACKS, getTrackDef, trackPreview } from './tracks/index.js';
import { createTrack } from './spatial/index.js';
import { Movers } from './spatial/movers.js';
import { buildPanorama } from './spatial/panorama.js';
import { Environment, disposeTree } from './environment.js';
import { Effects } from './effects.js';
import { AudioSys } from './audio.js';
import { Raiders } from './raiders.js';
import { Hazards } from './hazards.js';
import { Input } from './input.js';
import { TouchControls, isTouchDevice } from './touch.js';
import { Hud, CockpitHud } from './hud.js';
import { Race } from './race.js';
import { Menu } from './ui.js';
import { CareerUI } from './career/ui.js';
import { loadSettings, saveSettings, PODS } from './config.js';
import { buildPod, animatePod, EYE } from './podModel.js';
import { formatTime, clamp, damp } from './util.js';
import { updateRaceCamera } from './camera.js';
import { T, setTier } from './gfx/tier.js';
import { G } from './gfx/shared.js';
import { dynLights } from './gfx/lights.js';
import { bake } from './gfx/bake.js';
import { preloadTextures, texturesReady, setCloudShadow } from './gfx/materials/index.js';
import { decals } from './gfx/materials/decals.js';
import { cloudShadowTexture, forgetClouds } from './gfx/atmosphere/clouds.js';
import { forgetVolume } from './gfx/atmosphere/noise.js';
import { forgetCubes } from './gfx/atmosphere/ibl.js';
import { dynShadows, shadowReceiver } from './gfx/shadows.js';
import { toneMap } from './gfx/post/tonemap.js';
import { Pipeline } from './gfx/post/pipeline.js';
import { Governor } from './gfx/post/governor.js';
import { GpuTimer, PerfPanel } from './gfx/post/perf.js';
import { detectDevice, params } from './gfx/post/device.js';
import { prepareXR, tuneSession, applyXRScale, applyXRFoveation } from './gfx/post/vr.js';

const $ = (id) => document.getElementById(id);

function showError(e) {
  const el = $('error');
  el.textContent = 'Erreur : ' + ((e && (e.message || e.reason)) || e);
  el.classList.remove('hidden');
  console.error(e);
}
window.addEventListener('error', (e) => showError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => showError(e.reason));

const settings = loadSettings();

// Le palier dépend de l'appareil : on l'attend avant de créer quoi que ce soit (un seul chargement).
const device = await detectDevice();
chooseTier();

// ------------------------------------------------------------------ rendu
// Anticrénelage du canevas : utile quand la scène y est dessinée directement (VR, basse) ; sinon il est fait dans la
// cible HDR et le payer deux fois serait du gaspillage.
const renderer = new THREE.WebGLRenderer({ antialias: device.xr || !T.post, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local');
document.body.appendChild(renderer.domElement);
setCloudShadow(cloudShadowTexture);
preloadTextures(renderer); // transcodeur + couches demandées ; ne bloque jamais
toneMap.install(renderer, params.get('tone') || 'agx'); // ?tone=aces : autre opérateur, même étalonnage

const pipeline = new Pipeline(renderer);
// Contexte graphique perdu puis rendu (téléphone revenu d'arrière-plan) : three renvoie géométries et textures, mais ce qui
// a été calculé par la carte graphique est à refaire.
let gpuLost = false;
renderer.domElement.addEventListener('webglcontextrestored', () => {
  forgetClouds(); forgetVolume(); forgetCubes(); dynShadows.forget(); pipeline.dispose();
  if (!env) return;
  env.skyReady = false;
  if (mode === 'menu') selectTrack(track.def.id, true); else gpuLost = true; // les arbres lointains seront refaits au hangar
});
const governor = new Governor();
const gpuTimer = new GpuTimer(renderer);
const perf = params.has('perf') ? new PerfPanel(renderer, pipeline, gpuTimer, governor) : null;
// étalement maximal du flou de vitesse (fraction de la distance au point de fuite) et allongement des traînées
const BLUR = { off: [0, 1], leger: [0.06, 1.15], normal: [0.11, 1.3], fort: [0.17, 1.5] };

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.15, 7000);
scene.add(camera);

// Vignette : confort en VR (rétrécit le champ dans les virages), flash rouge sur les dégâts, effet de vitesse à l'écran.
const vignette = (() => {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uStrength: { value: 0 }, uColor: { value: new THREE.Color(0, 0, 0) }, uInner: { value: 1 }, uOuter: { value: 2 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uStrength; uniform vec3 uColor; uniform float uInner; uniform float uOuter; varying vec2 vP;\n' +
      'void main(){ float d = length(vP) / 0.3; float a = smoothstep(uInner, uOuter, d) * uStrength; gl_FragColor = vec4(uColor, a);\n#include <colorspace_fragment>\n}',
    transparent: true, depthTest: false, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), mat);
  m.position.z = -0.3;
  m.renderOrder = 1000;
  m.frustumCulled = false;
  return m;
})();
camera.add(vignette);

let track, env, effects, audio, raiders, hazards, panorama = null, input, hud, cockpitHud, menu, touch;
let touchSeen = false;
let builtTier = null;      // palier avec lequel le monde actuel a été construit
let debugCam = null;       // caméra libre des captures (tools/shot.mjs)
let receiver = null;       // ?debug=shadows
let adaptation = 1;        // adaptation de l'œil calculée ici quand aucune passe ne la mesure (VR, basse, moyenne)
const post = { dt: 0, blur: 0, mask: [30, 62], vignette: { strength: 0, color: null }, movers: [], focus: 0 };
const lastCam = new THREE.Vector3();
let race = null;
let careerUI = null, careerOn = false; // carrière : écran affiché au hangar, courses réglées à l'arrivée
let mode = 'loading', resultsAt = 0;
let camMode = settings.camera;
const dolly = new THREE.Group();
let showroom = null;
const cam = { yaw: 0, fov: 72, y: 0 };
const tmpV = new THREE.Vector3(), tmpV3 = new THREE.Vector3();
const listener = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), vel: new THREE.Vector3() };
const bufSize = new THREE.Vector2(), tmpSize = new THREE.Vector2();

const isXR = () => renderer.xr.isPresenting;

// ------------------------------------------------------------------ écran de chargement
// Progression réelle : chaque étape rend la main au navigateur pour que la barre se peigne.
async function progress(p, text) {
  $('loading-fill').style.transform = `scaleX(${clamp(p, 0, 1)})`;
  $('loading-bar').setAttribute('aria-valuenow', Math.round(p * 100));
  if (text) $('loading-step').textContent = text;
  await new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 100); });
}

async function init() {
  await progress(0.02, 'Initialisation');
  effects = new Effects(scene);
  audio = new AudioSys();
  audio.setVolume(settings.volume);
  audio.setMusicVolume(settings.musicVolume);
  if (!TRACKS.find((t) => t.id === settings.trackId)) settings.trackId = 'oumzara';
  await buildWorld(settings.trackId);
  input = new Input();
  input.vrControl = settings.vrControl;
  touch = new TouchControls($('touch'));
  touch.configure({ steerMode: settings.touchSteer, autoThrottle: settings.autoThrottle });
  input.touch = touch;
  window.addEventListener('touchstart', () => { touchSeen = true; }, { passive: true });
  $('rotate-ok').onclick = () => document.body.classList.add('portrait-ok');
  hud = new Hud(track);
  cockpitHud = new CockpitHud(hud);
  menu = new Menu(settings, {
    onChange: (s) => {
      saveSettings(s);
      if (!careerOn && (!showroom || showroom.id !== s.podId)) setShowroomPod(s.podId);
      audio.setVolume(s.volume);
      audio.setMusicVolume(s.musicVolume);
      input.vrControl = s.vrControl;
      touch.configure({ steerMode: s.touchSteer, autoThrottle: s.autoThrottle });
      // iOS : l'accès aux capteurs d'inclinaison se demande pendant un geste (ce clic)
      if (s.touchSteer === 'tilt' && touchEnabled()) touch.requestTiltPermission();
      // autre palier : les shaders et la densité du décor changent, on reconstruit le circuit (rare)
      if (tierName() !== builtTier && mode === 'menu') selectTrack(track.def.id, true);
      else applyQuality();
    },
    onStart: () => startRace(false),
    onStartVR: () => startRace(true),
    onTrack: (id) => selectTrack(id),
    tracks: TRACKS,
    preview: trackPreview,
  });
  setupXR(); offerPhotoMode();
  careerUI = new CareerUI({
    vr: !!(navigator.xr && device.xr), preview: trackPreview, track: getTrackDef, pod: (id) => PODS.find((p) => p.id === id).look,
    ready: (id) => track.def.id === id && tierName() === builtTier,
    showPod: () => { if (mode === 'menu') setShowroomPod(settings.podId); },
    prepare: (id) => selectTrack(id), race: startCareerRace, leave: () => goMenu(),
  });
  setupButtons();
  if (params.get('debug') === 'shadows') { receiver = shadowReceiver(); scene.add(receiver); }
  window.addEventListener('resize', onResize);
  setShowroomPod(settings.podId);
  updateMenu(0);
  await prepareGpu();
  goMenu();
  $('loading').classList.add('hidden');
  renderer.setAnimationLoop(loop);
}

// ------------------------------------------------------------------ circuits
// Construit (ou reconstruit) le circuit, son décor et ses pillards.
async function buildWorld(id) {
  const def = getTrackDef(id);
  await progress(0.05, 'Éclairage précalculé');
  if (!(await bake.load(id))) bake.dispose(); // absent : éclairage neutre
  await progress(0.12, 'Tracé de la piste');
  if (track) { scene.remove(track.group); disposeTree(track.group); }
  if (env) env.dispose();
  if (raiders) raiders.dispose();
  if (hazards) hazards.dispose();
  if (panorama) { panorama.dispose(); panorama = null; }
  if (track && track.movers) track.movers.dispose();
  dynLights.clear();
  dynShadows.clear();
  chooseTier();
  builtTier = T.name;
  if (!pipeline.active) pipeline.dispose(); // palier sans post-traitement : les cibles HDR du palier précédent sont rendues
  toneMap.setGrade(def.theme.grade);
  track = createTrack(def);
  scene.add(track.build());
  scene.add(decals.build());
  effects.decals = decals;
  await progress(0.4, 'Relief et décor');
  env = await new Environment(scene, track, { density: T.density }).buildAsync();
  bake.checkTerrain(env); // prévient en console si le précalcul date d'un autre relief
  await progress(0.65, 'Pièges et pillards');
  raiders = new Raiders(scene, track, effects, audio).build();
  hazards = new Hazards(scene, track, effects, audio).build();
  if (track.spatial) track.movers = new Movers(scene, track);
  panorama = buildPanorama(scene, track);
  if (hud) hud.setTrack(track);
  applyQuality();
  await progress(0.7, 'Textures');
  await texturesReady(); // rend la main après 6 s au plus
}

// Compile tous les shaders et envoie géométries et textures à la carte graphique derrière l'écran de chargement :
// aucune saccade de première apparition en course.
async function prepareGpu() {
  await progress(0.72, 'Compilation des shaders');
  pipeline.scale = 0.12; // image de rodage minuscule : seul le travail de préparation compte
  if (pipeline.active) { pipeline.ensure(); renderer.setRenderTarget(pipeline.rt); }
  // la carte d'ombre doit exister avant la capture des sondes de réflexion, qui dessine déjà la scène
  registerCasters();
  dynShadows.update(renderer, camera, []);
  if (pipeline.active) renderer.setRenderTarget(pipeline.rt);
  scene.onBeforeRender(renderer); // ciel, nuages et environnement capturés : les matériaux compilent avec leurs éclairages définitifs
  const mats = [...renderer.compile(scene, camera)];
  renderer.setRenderTarget(null);
  const total = mats.length || 1;
  for (let wait = mats; wait.length;) {
    // KHR_parallel_shader_compile : la compilation avance en tâche de fond, la barre suit
    wait = wait.filter((m) => { const p = renderer.properties.get(m).currentProgram; return p && !p.isReady(); });
    await progress(0.72 + 0.18 * (1 - wait.length / total));
  }
  await progress(0.92, 'Rodage');
  const culled = [];
  scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
  if (pipeline.active) pipeline.warm(scene, camera);
  else {
    renderer.getSize(tmpSize);
    renderer.setViewport(0, 0, 64, 36);
    renderer.render(scene, camera);
    renderer.setViewport(0, 0, tmpSize.x, tmpSize.y);
  }
  for (const o of culled) o.frustumCulled = true;
  governor.reset();
  applyQuality();
  await progress(1, 'Prêt');
}

// Objets mobiles qui projettent une ombre dynamique
function registerCasters() {
  dynShadows.clear();
  if (race) for (const r of race.racers) dynShadows.addCaster(r.model.root);
  else if (showroom) dynShadows.addCaster(showroom.pod.root);
  if (raiders.mesh) dynShadows.addCaster(raiders.mesh);
  if (track.movers) for (const o of track.movers.meshes) if (o.castShadow) dynShadows.addCaster(o);
  if (env.traffic && env.traffic.mesh) dynShadows.addCaster(env.traffic.mesh);
}

// Un seul chargement à la fois : les demandes suivantes attendent, et seule la dernière est honorée.
let loading = Promise.resolve(), wanted = 0, resDirty = false;
function selectTrack(id, force = false) {
  const n = ++wanted;
  return (loading = loading.then(() => (n === wanted ? loadTrack(id, force) : undefined)));
}

async function loadTrack(id, force) {
  if (!force && track && track.def.id === id && tierName() === builtTier) return;
  const def = getTrackDef(id);
  $('loading-text').textContent = `${def.planet} — ${def.name}`;
  $('loading').classList.remove('hidden');
  renderer.setAnimationLoop(null); // rien à dessiner derrière l'écran de chargement
  try {
    await buildWorld(id);
    if (!careerOn) { settings.trackId = id; saveSettings(settings); } // la carrière ne touche pas au circuit de la course libre
    setShowroomPod(settings.podId);
    updateMenu(0);
    menu.refreshTrack();
    await prepareGpu();
  } catch (e) {
    showError(e);
  }
  $('loading').classList.add('hidden');
  renderer.setAnimationLoop(loop);
}

// ------------------------------------------------------------------ téléphone / qualité
function touchEnabled() {
  if (settings.touch === 'on') return true;
  if (settings.touch === 'off') return false;
  return isTouchDevice() || touchSeen;
}

// Palier : ?tier= (essais) > casque autonome > réglage du menu > appareil.
function chooseTier() {
  if (device.tier && device.tier !== 'vr') return setTier(device.tier, { touch: isTouchDevice() });
  const q = settings.quality !== 'auto' ? settings.quality : isTouchDevice() || device.headset ? 'moyenne' : 'haute';
  return setTier(q, { xr: device.headset, touch: isTouchDevice() });
}
// Nom du palier que donneraient les réglages actuels, sans l'activer
function tierName() {
  const saved = { ...T }, name = chooseTier().name;
  Object.assign(T, saved);
  return name;
}

// Densité de pixels maximale du canevas par palier ; le régulateur réduit ensuite la résolution interne.
const PIXEL_RATIO = { basse: 0.75, moyenne: 1.25, vr: 1, haute: 1.6, ultra: 2 };
function applyResolution() {
  if (isXR()) return;
  const max = Math.min(window.devicePixelRatio || 1, PIXEL_RATIO[T.name]);
  pipeline.scale = governor.scale;
  pipeline.level = governor.level;
  renderer.setPixelRatio(pipeline.active ? max : max * governor.scale);
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function applyQuality() {
  governor.enabled = settings.dynRes && !params.has('fixe');
  if (!governor.enabled) governor.reset();
  pipeline.lensFx = settings.lensFx;
  applyResolution();
  effects.setQuality(T.particles);
  effects.lineStretch = (BLUR[settings.motionBlur] || BLUR.normal)[1];
  if (hazards) hazards.fxScale = T.particles;
  if (race) race.fxScale = T.particles;
}

// Plein écran + verrouillage en paysage (Android ; ignoré sans erreur ailleurs). Doit suivre un geste.
function goFullscreenLandscape() {
  const el = document.documentElement;
  const lock = () => {
    try {
      if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
    } catch (e) { /* non pris en charge */ }
  };
  if (document.fullscreenElement) { lock(); return; }
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req) return;
  try {
    const p = req.call(el, { navigationUI: 'hide' });
    if (p && p.then) p.then(lock).catch(() => {});
  } catch (e) { /* refusé */ }
}

function onResize() {
  if (isXR()) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  applyResolution();
}

// ------------------------------------------------------------------ WebXR
function setupXR() {
  // événement de three, émis une fois son propre état remis à zéro (celui de la session arriverait trop tôt)
  renderer.xr.addEventListener('sessionend', onXREnd);
  if (!navigator.xr) menu.setVR(false, 'WebXR indisponible ici. Sur Meta Quest 3, ouvrez cette page (en HTTPS) dans le navigateur du casque.');
  else menu.setVR(device.xr, device.xr ? 'Casque détecté : la course démarre directement dans le cockpit. Asseyez-vous confortablement !' : 'Mode VR immersif non disponible sur cet appareil.');
}

// Lien vers photo.html : seulement sur un ordinateur dont le navigateur propose WebGPU sur une vraie carte graphique.
async function offerPhotoMode() {
  if (!navigator.gpu || device.headset || isTouchDevice()) return;
  const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  if (a && !(a.info && a.info.isFallbackAdapter)) document.getElementById('btn-photo-mode').classList.remove('hidden');
}

function enterVR() {
  prepareXR(renderer);
  // requestSession doit être appelé directement dans le geste utilisateur (clic)
  return navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] }).then(async (session) => {
    await renderer.xr.setSession(session);
    pipeline.dispose(); // aucune passe plein écran en VR : la mémoire des cibles va au casque
    governor.reset(await tuneSession(renderer, session, settings.vrRate));
    // sans passe finale, le tone mapping passe dans les matériaux : variantes compilées avant la course
    if (T.post) await renderer.compileAsync(scene, camera).catch(() => {});
  });
}

function onXREnd() {
  // casque retiré après l'arrivée : la course de carrière est quand même réglée
  if (race && race.career && race.player.finished && mode !== 'results' && mode !== 'menu') careerUI.finish(race.career.race, race.report());
  if (mode !== 'menu') goMenu();
  governor.reset();
  onResize();
}

// ------------------------------------------------------------------ hangar
function disposeShowroom() {
  if (!showroom) return;
  freePod(showroom.pod);
}

// Retire un glisseur de la scène et libère sa mémoire graphique (les textures et matériaux partagés restent).
function freePod(pod) {
  const free = (o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material && !Array.isArray(o.material) && !o.material.userData.shared) o.material.dispose();
  };
  scene.remove(pod.root);
  pod.root.traverse(free);
}

function setShowroomPod(id) {
  disposeShowroom();
  const def = PODS.find((p) => p.id === id) || PODS[0], custom = careerOn && careerUI.look();
  const pod = buildPod(custom || def.look, {});
  const smp = track.sample(75, 0);
  const yaw = Math.atan2(-smp.tx, -smp.tz);
  pod.root.position.set(smp.x, smp.y + 1.8, smp.z);
  pod.root.rotation.y = yaw;
  scene.add(pod.root);
  showroom = { id: custom ? 'carriere' : id, pod, angle: showroom ? showroom.angle : 2.4, t: 0 };
  registerCasters();
}

function updateMenu(dt) {
  if (!showroom) return;
  showroom.angle += dt * 0.22;
  showroom.t += dt;
  const p = showroom.pod;
  animatePod(p, { throttle: 0.25 + 0.15 * Math.sin(showroom.t * 1.3), steer: 0, boost: false, bank: Math.sin(showroom.t * 0.7) * 0.08, engineHealth: [1, 1], fire: [false, false] }, showroom.t, dt);
  const c = p.root.localToWorld(tmpV.set(0, 0.4, -2.5));
  const a = showroom.angle;
  const narrow = window.innerWidth < 1000;
  const R = narrow ? 26 : 22;
  camera.position.set(c.x + Math.sin(a) * R, c.y + 6, c.z + Math.cos(a) * R);
  camera.lookAt(c.x, c.y - (narrow ? 6 : 0.8), c.z);
  if (careerOn) frameShowroom(c, a);
  camera.fov = 50;
  camera.updateProjectionMatrix();
}

// Carrière : le glisseur est cadré dans la partie de l'écran que les panneaux laissent libre.
function frameShowroom(c, a) {
  const r = document.querySelector('.career-view').getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
  if (r.width < 60 || r.height < 60) return;
  const tv = Math.tan((50 * Math.PI) / 360), th = tv * (W / H);
  const R = clamp(Math.max(7.5 / (th * (r.width / W)), 4.6 / (tv * (r.height / H))), 15, 46);
  camera.position.set(c.x + Math.sin(a) * R, c.y + R * 0.28, c.z + Math.cos(a) * R);
  camera.lookAt(c.x, c.y - 0.6, c.z);
  camera.rotateY(Math.atan((((r.left + r.right) / W) - 1) * th));
  camera.rotateX(Math.atan((((r.top + r.bottom) / H) - 1) * tv));
}

// Passe de la course libre à la carrière et retour ; le circuit choisi en course libre est rétabli.
function setCareer(on) {
  if (careerOn === on || mode !== 'menu') return;
  careerOn = on;
  if (on && !careerUI.state) careerUI.tab = 'courses';
  menu.show(!on);
  careerUI.show(on);
  if (!on && track.def.id !== settings.trackId) selectTrack(settings.trackId);
  else setShowroomPod(settings.podId);
}

// Charge le circuit puis lance la course. En VR, la session s'ouvre dans le geste : le circuit est déjà prêt.
async function startCareerRace(opts, vr) {
  audio.init();
  if (vr) return enterVR().then(() => beginRace(opts)).catch((e) => showError(e));
  if (touchEnabled()) {
    goFullscreenLandscape();
    if (settings.touchSteer === 'tilt') touch.requestTiltPermission();
  }
  await selectTrack(opts.race.track);
  if (track.def.id === opts.race.track && mode === 'menu') beginRace(opts);
}

function goMenu() {
  if (isXR()) { renderer.xr.getSession().end(); }
  endRace();
  mode = 'menu';
  input.gameActive = false;
  menu.show(!careerOn);
  careerUI.show(careerOn);
  hud.show(false);
  for (const id of ['pause', 'results', 'career-results']) $(id).classList.add('hidden');
  scene.add(camera);
  camera.position.set(0, 0, 0);
  camera.rotation.set(0, 0, 0);
  setShowroomPod(settings.podId);
  env.setStartLights(0);
  effects.clear();
  vignette.material.uniforms.uStrength.value = 0;
  pipeline.cut();
  if (gpuLost) { gpuLost = false; selectTrack(track.def.id, true); }
}

function endRace() {
  if (!race) return;
  cockpitHud.detach();
  if (dolly.parent) dolly.parent.remove(dolly);
  const pods = race.racers.map((r) => r.model);
  race.dispose();
  pods.forEach(freePod);
  race = null;
  audio.stopRace();
  raiders.reset();
}

// ------------------------------------------------------------------ course
function startRace(vr) {
  audio.init();
  saveSettings(settings);
  if (!vr && touchEnabled()) {
    goFullscreenLandscape();
    if (settings.touchSteer === 'tilt') touch.requestTiltPermission();
  }
  if (vr) {
    enterVR().then(() => beginRace()).catch((e) => showError(e));
  } else {
    beginRace();
  }
}

// career : engagés et règles d'une course de carrière (voir js/career/ui.js), null en course libre
function beginRace(career = null) {
  endRace();
  disposeShowroom();
  showroom = null;
  pipeline.cut();
  effects.clear();
  hazards.time = 0;
  if (track.movers) track.movers.time = 0;
  race = new Race({ scene, track, env, effects, audio, raiders, hazards, settings, hud, cockpitHud, career });
  race.fxScale = T.particles;
  registerCasters();
  const pm = race.player.model;
  pm.root.add(dolly);
  dolly.position.copy(EYE);
  cockpitHud.attach(pm.dashAnchor, dolly, pipeline.active);
  cockpitHud.hidePanel();
  audio.startRace(race.racers.length - 1);
  mode = 'race';
  input.gameActive = true;
  menu.show(false);
  careerUI.show(false);
  $('btn-restart').classList.toggle('hidden', !!career);
  $('btn-quit').textContent = career ? 'Abandonner la course' : 'Retour au hangar';
  for (const id of ['pause', 'results', 'help', 'career-results']) $(id).classList.add('hidden');
  hud.show(!isXR());
  camMode = settings.camera;
  applyCameraMode(true);
  hud.message('PRÊTS ?', `${race.laps} tour${race.laps > 1 ? 's' : ''} · ${race.racers.length} pilotes`, 1.6);
  cockpitHud.message('PRÊTS ?', `${race.laps} tour${race.laps > 1 ? 's' : ''} · ${race.racers.length} pilotes`, 1.6);
}

function applyCameraMode(snap = false) {
  if (!race) return;
  const cockpit = isXR() || camMode === 'cockpit';
  cockpitHud.vr = isXR();
  $('hud').classList.toggle('cockpit', cockpit);
  race.levelPlayerCockpit = cockpit;
  race.player.model.pilot.visible = !cockpit;
  if (cockpit) {
    dolly.add(camera);
    camera.position.set(0, 0, 0);
    camera.rotation.set(0, 0, 0);
  } else {
    scene.add(camera);
    if (snap) { cam.yaw = race.player.yaw; cam.y = 0; cam.hint = race.player.hint; }
  }
  cam.fov = cockpit ? 82 : 72;
}

function pauseGame() {
  mode = 'paused';
  if (isXR()) {
    cockpitHud.showPanel('PAUSE', [
      { left: 'A', right: 'Reprendre la course' },
      !race.career && { left: 'Y', right: 'Recommencer' },
      { left: 'B', right: race.career ? 'Abandonner la course' : 'Quitter (retour au hangar)' },
    ].filter(Boolean), 'Maintenez le bouton Meta pour recentrer la vue');
  } else {
    $('pause').classList.remove('hidden');
  }
}

function resumeGame() {
  mode = 'race';
  $('pause').classList.add('hidden');
  cockpitHud.hidePanel();
}

// Quitter depuis la pause. Ligne déjà franchie en carrière : la course est réglée au lieu d'être perdue.
function quitRace() {
  if (race && race.career && race.player.finished) { $('pause').classList.add('hidden'); cockpitHud.hidePanel(); showResults(); } else goMenu();
}

function showResults() {
  mode = 'results';
  resultsAt = performance.now();
  if (race.career) {
    const sum = careerUI.finish(race.career.race, race.report());
    if (!sum) return;
    if (isXR()) cockpitHud.showPanel(sum.title.toUpperCase(), sum.lines, 'A : retour au garage');
    else $('career-results').classList.remove('hidden');
    return;
  }
  const res = race.results();
  const me = res.find((r) => r.isPlayer);
  const title = me.place === 1 ? 'Victoire !' : `Arrivée : ${me.place}e place`;
  $('results-title').textContent = title;
  const body = $('results-body');
  body.innerHTML = '';
  for (const r of res) {
    const tr = document.createElement('tr');
    if (r.isPlayer) tr.className = 'me';
    tr.innerHTML = `<td>${r.place}</td><td>${r.name}</td><td>${r.pod}</td><td class="${r.estimated ? 'est' : ''}">${r.estimated ? '≈ ' : ''}${formatTime(r.time)}</td><td>${isFinite(r.best) ? formatTime(r.best) : '--'}</td>`;
    body.appendChild(tr);
  }
  if (isXR()) {
    cockpitHud.showPanel(title.toUpperCase(), res.slice(0, 8).map((r) => ({
      left: `${r.place}. ${r.name}`, right: (r.estimated ? '≈ ' : '') + formatTime(r.time), highlight: r.isPlayer,
    })), 'A : rejouer      B : quitter');
  } else {
    $('results').classList.remove('hidden');
  }
}

function setupButtons() {
  $('btn-resume').onclick = () => resumeGame();
  $('btn-restart').onclick = () => { audio.init(); beginRace(); };
  $('btn-quit').onclick = () => quitRace();
  document.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => setCareer(b.dataset.mode === 'carriere'); });
  $('btn-again').onclick = () => { audio.init(); beginRace(); };
  $('btn-menu').onclick = () => goMenu();
}

// ------------------------------------------------------------------ boucle principale
const clock = new THREE.Clock();
function loop(time, frame) {
  const realDt = clock.getDelta(), dt = Math.min(realDt, 0.05);
  if (perf) perf.begin();
  const session = renderer.xr.getSession();
  // commandes tactiles visibles uniquement pendant la course (hors VR)
  const touchOn = touchEnabled() && !isXR();
  touch.setVisible(mode === 'race' && touchOn);
  hud.root.classList.toggle('touch', touchOn);
  const inp = input.poll(dt, session);
  try {
    if (mode === 'menu') {
      updateMenu(dt);
    } else if (mode === 'race') {
      if (inp.pause) pauseGame();
      else {
        if (inp.camera && !isXR()) {
          camMode = camMode === 'chase' ? 'cockpit' : 'chase';
          settings.camera = camMode;
          saveSettings(settings);
          applyCameraMode(true);
        }
        race.update(dt, inp);
        if (race.state === 'finished') showResults();
      }
    } else if (mode === 'paused') {
      if (isXR()) {
        if (inp.confirm) resumeGame();
        else if (inp.cycle && !race.career) beginRace();
        else if (inp.back) quitRace();
      } else if (inp.pause) resumeGame();
    } else if (mode === 'results') {
      if (race) race.update(dt, inp);
      if (race && race.career) {
        // un bouton encore enfoncé à l'arrivée ne doit pas faire sauter le bilan
        if ((inp.confirm || inp.back) && performance.now() - resultsAt > 1200) goMenu();
      } else if (inp.confirm) beginRace();
      else if (inp.back) goMenu();
    }

    if (race) {
      updateRaceCamera({ camera, cam, race, track, settings, camMode, vignette, xr: isXR() }, dt);
      const p = race.player;
      camera.getWorldPosition(listener.pos);
      camera.getWorldDirection(listener.fwd);
      listener.vel.copy(p.vel);
      renderer.getDrawingBufferSize(bufSize);
      effects.setPixelScale(bufSize.y / 2);
      effects.update(dt * race.timeScale, listener.pos, p.vel, Math.abs(p.speed), p.boost, p.groundY);
      race.camPos = listener.pos;
      audio.covered = !!race.playerCovered;
      audio.update(dt, listener, p, race.racers.filter((r) => !r.isPlayer), mode === 'paused');
      const src = touch.visible && input.source === 'keyboard' ? 'touch' : input.source;
      if (!isXR()) {
        hud.update(dt, race, src);
        $('hud-flash').style.opacity = clamp((race.flashDamage || 0) * 1.4, 0, 1);
      }
      cockpitHud.update(dt, race, src);
    } else {
      renderer.getDrawingBufferSize(bufSize);
      effects.setPixelScale(bufSize.y / 2);
      effects.update(dt, camera.position, tmpV3.set(0, 0, 0), 0, false, 0);
    }
    if (debugCam) placeDebugCam();
    G.uTime.value += dt;
    dynLights.update(race ? listener.pos : camera.position, dt);
    if (panorama) panorama.update(dt, race ? listener.pos : camera.position);
    env.update(camera, dt, bufSize.y / 2, !!(race && race.playerCovered));
  } catch (e) {
    showError(e);
    if (isXR()) renderer.xr.getSession().end().catch(() => {}); // le message s'affiche dans la page, invisible depuis le casque
    renderer.setAnimationLoop(null);
    return;
  }
  // redimensionner vide le canevas : à faire avant de dessiner, jamais après
  if (resDirty) { resDirty = false; if (isXR()) applyXRFoveation(renderer, governor); else applyResolution(); }
  draw(dt);
  // budget d'image : la résolution, puis les effets, s'ajustent au temps réellement mesuré
  const gpu = gpuTimer.poll();
  if (governor.update(realDt, gpu, pipeline.active ? 3 : isXR() ? 2 : 0)) resDirty = true;
  if (isXR()) applyXRScale(renderer, frame, governor);
  if (perf) perf.end(realDt);
}

function placeDebugCam() {
  const c = debugCam;
  if (camera.parent !== scene) scene.add(camera);
  camera.position.set(c.x, c.y, c.z);
  camera.rotation.set(c.pitch, c.yaw, c.roll || 0, 'YXZ');
  camera.fov = c.fov || 70;
  camera.updateProjectionMatrix();
}

function draw(dt) {
  const full = pipeline.active, inRace = race && mode !== 'menu';
  camera.updateWorldMatrix(true, false);
  // flou de vitesse à l'écran, de plus en plus fort avec la vitesse (jamais en VR)
  post.blur = 0;
  if (inRace && full && T.motionBlur && !debugCam) {
    const p = race.player, bset = BLUR[settings.motionBlur] || BLUR.normal;
    post.blur = bset[0] * (Math.pow(clamp((Math.abs(p.speed) - 60) / 180, 0, 1), 1.4) + (p.boost ? 0.35 : 0));
    if (mode !== 'paused') pipeline.updateCenter(camera, p.vel, dt);
    // zone nette autour de la caméra : le cockpit en vue intérieure, tout le glisseur en vue poursuite
    const cockpit = camMode === 'cockpit';
    post.mask[0] = cockpit ? 14 : 30; post.mask[1] = cockpit ? 38 : 62;
  }
  dynShadows.update(renderer, camera, race ? race.racers : showroom ? [{ model: showroom.pod }] : []);
  if (receiver) moveReceiver();

  // sortie de tunnel : sans passe de mesure, l'œil s'adapte d'après la position sur la piste
  const measured = full && T.name !== 'moyenne';
  let open = 1;
  if (!measured) {
    open = track.def.theme.grade?.fixed ?? 1; // planètes sombres : ouverture de base, que la mesure trouve seule ailleurs
    if (race && race.playerCovered) open *= 1.5;
    else if (race) open *= 1 + 0.4 * clamp(((track.wallH[race.player.hint] || 0) - 12) / 25, 0, 1); // fond de canyon
  }
  adaptation = damp(adaptation, open, 1.6, dt);
  renderer.toneMappingExposure = adaptation;

  const vu = vignette.material.uniforms;
  vignette.visible = !full && vu.uStrength.value > 0.004;
  // en VR, three a déjà lié la cible du casque : y toucher enverrait l'image dans la page
  if (!full) { if (!isXR()) renderer.setRenderTarget(null); gpuTimer.begin('scène'); renderer.render(scene, camera); gpuTimer.end(); return; }
  camera.getWorldPosition(tmpV);
  if (tmpV.distanceToSquared(lastCam) > 1600) pipeline.cut(); // réapparition, changement de plan
  lastCam.copy(tmpV);
  post.dt = dt;
  post.vignette.strength = Math.max(0.22, vu.uStrength.value);
  post.vignette.color = vu.uColor.value;
  post.movers.length = 0;
  if (race) for (const r of dynShadows.near) post.movers.push(r.model.root); else if (showroom) post.movers.push(showroom.pod.root);
  // profondeur de champ : hangar et arrivée seulement
  const subject = mode === 'menu' && showroom ? showroom.pod.root : mode === 'results' && race ? race.player.model.root : null;
  post.focus = subject && !debugCam ? subject.position.distanceTo(tmpV) : 0;
  pipeline.render(scene, camera, post, gpuTimer);
}

// ?debug=shadows : plan receveur sous le joueur
function moveReceiver() {
  const o = race ? race.player.model.root : showroom && showroom.pod.root;
  if (!o) return;
  receiver.position.set(o.position.x, (race ? race.player.groundY : o.position.y - 1.8) + 0.25, o.position.z);
  receiver.rotation.y = o.rotation.y;
}

// petit accès de débogage
window.__pod = {
  get race() { return race; }, get track() { return track; }, get touch() { return touch; }, get mode() { return mode; }, scene, camera, renderer, settings,
  pipeline, governor, T, G, dynShadows, toneMap, get env() { return env; }, get career() { return careerUI; },
  // caméra fixe : { x, y, z, yaw, pitch, fov } ou { s, h, back } le long de la piste ; null pour revenir au jeu
  setCamera(c) {
    if (c && c.s !== undefined && track.spatial) { const q = track.pose(c.s, c.lat || 0, c.h ?? 5, {}), e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(q.R, q.U, q.T.negate()), 'YXZ'); c = { x: q.p.x, y: q.p.y, z: q.p.z, yaw: e.y, pitch: e.x + (c.pitch ?? -0.05), roll: e.z, fov: c.fov }; }
    else if (c && c.s !== undefined) { const p = track.sample(c.s, c.lat || 0); c = { x: p.x, y: p.y + (c.h ?? 5), z: p.z, yaw: Math.atan2(-p.tx, -p.tz), pitch: c.pitch ?? -0.05, fov: c.fov }; }
    debugCam = c;
    if (!c && race) applyCameraMode(true);
  },
  beginRace: (career) => { audio.init(); beginRace(career); }, pause: () => pauseGame(), showResults: () => showResults(), resume: () => renderer.setAnimationLoop(loop), goMenu: () => goMenu(), selectTrack: (id) => selectTrack(id),
  // simulation accélérée sans rendu (tests) : inp = 'auto' -> pilote automatique
  sim(sec, inp = 'auto', cruise = 400) {
    const base = { throttle: 1, brake: 0, steer: 0, boost: false, repair: false, cycle: false, camera: false, pause: false, reset: false };
    for (let t = 0; t < sec; t += 1 / 60) {
      let i = inp;
      if (inp === 'auto') { i = race.player.autopilotInput(track, cruise, race); i.repair = race.player.damage.anyProblem() && race.player.damage.health.hull < 60; }
      race.update(1 / 60, { ...base, ...i });
      if (race.state === 'finished') break;
    }
  },
};

init().catch(showError);
