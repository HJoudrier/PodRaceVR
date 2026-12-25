// Boucle et écrans du mode photoréaliste : hangar, course, pause, résultats. Version courte de js/main.js, sans casque ni tactile.
import * as THREE from 'three';
import { TRACKS, trackPreview } from '../tracks/index.js';
import { Effects } from '../effects.js';
import { AudioSys } from '../audio.js';
import { Input } from '../input.js';
import { Hud, CockpitHud } from '../hud.js';
import { Race } from '../race.js';
import { Menu } from '../ui.js';
import { loadSettings, saveSettings, PODS } from '../config.js';
import { buildPod, animatePod, EYE } from '../podModel.js';
import { formatTime, clamp, damp } from '../util.js';
import { updateRaceCamera } from '../camera.js';
import { T, setTier } from '../gfx/tier.js';
import { G } from '../gfx/shared.js';
import { bake, makeSH4 } from '../gfx/bake.js';
import { loadSurfaces, assetsReady, failures } from './assets.js';
import { buildPost } from './post.js';
import { World } from './world.js';
import { finishSky } from './sky.js';
import { PhotoUI } from './photoui.js';
import { TIERS } from './tiers.js';
import { Governor } from '../gfx/post/governor.js';
import { loadLevel, adaptMenu, Meter } from './options.js';

const $ = (id) => document.getElementById(id), params = new URLSearchParams(location.search);
export const PHOTO_TRACKS = ['oumzara'];                  // circuits validés dans ce mode
const errors = [];
const showError = (e) => { errors.push(String((e && (e.stack || e.message || e.reason)) || e)); $('error').textContent = 'Erreur : ' + ((e && (e.message || e.reason)) || e); $('error').classList.remove('hidden'); console.error(e); };

export async function start(renderer, gpuErrors) {
  window.addEventListener('error', (e) => showError(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => showError(e.reason));
  const settings = loadSettings(), level = loadLevel(params.get('niveau')), tier = { ...TIERS[level] }, governor = new Governor();
  for (const k of ['surf', 'modelTex', 'shadow', 'density', 'range', 'slices', 'steps', 'cascades', 'pixels', 'clouds', 'shadowFar']) if (params.has(k)) tier[k] = +params.get(k);
  for (const k of ['gi', 'ssr', 'dof']) if (params.has(k)) tier[k] = params.get(k) !== '0';
  setTier('ultra'); Object.assign(T, { dynLights: tier.lights, particles: 1, lodBias: 1.6, texSize: 2048, aniso: 16 });

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.15, 7000);
  scene.add(camera);
  const vignette = { visible: false, material: { uniforms: { uStrength: { value: 0 }, uColor: { value: new THREE.Color() }, uInner: { value: 1 }, uOuter: { value: 2 } } } };
  const effects = new Effects(scene), audio = new AudioSys(), input = new Input(), world = new World(scene, camera, tier), dolly = new THREE.Group();
  audio.setVolume(settings.volume); audio.setMusicVolume(settings.musicVolume);
  let mode = 'loading', race = null, showroom = null, post = null, camMode = settings.camera, debugCam = null, adapt = 1;
  const cam = { yaw: 0, fov: 72, y: 0 }, v = new THREE.Vector3(), zero = new THREE.Vector3(), ear = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), vel: new THREE.Vector3() };

  async function progress(p, text) {
    $('loading-fill').style.transform = `scaleX(${clamp(p, 0, 1)})`; $('loading-bar').setAttribute('aria-valuenow', Math.round(p * 100)); if (text) $('loading-step').textContent = text;
    await new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 100); });
  }
  function resize() {
    // jamais plus de tier.mp millions de pixels, quel que soit l'écran ; puis l'échelle du régulateur de cadence
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight), full = Math.min(devicePixelRatio || 1, 2) * tier.pixels;
    renderer.setPixelRatio(Math.min(full, Math.sqrt((tier.mp * 1e6) / (w * h))) * governor.scale); renderer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- hangar
  const freePod = (pod) => { scene.remove(pod.root); pod.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && !o.material.userData.shared) o.material.dispose(); }); };
  function setShowroomPod(id) {
    if (showroom) freePod(showroom.pod);
    const pod = buildPod((PODS.find((p) => p.id === id) || PODS[0]).look, {}), s = world.track.sample(75, 0);
    pod.root.position.set(s.x, s.y + 1.8, s.z); pod.root.rotation.y = Math.atan2(-s.tx, -s.tz); scene.add(pod.root);
    showroom = { id, pod, angle: showroom ? showroom.angle : 2.4, t: 0 };
  }
  function updateMenu(dt) {
    if (!showroom) return;
    showroom.angle += dt * 0.12; showroom.t += dt;
    const p = showroom.pod, a = showroom.angle;
    animatePod(p, { throttle: 0.25 + 0.15 * Math.sin(showroom.t * 1.3), steer: 0, boost: false, bank: Math.sin(showroom.t * 0.7) * 0.08, engineHealth: [1, 1], fire: [false, false] }, showroom.t, dt);
    const c = p.root.localToWorld(v.set(0, 0.4, -2.5));
    camera.position.set(c.x + Math.sin(a) * 17, c.y + 2.6, c.z + Math.cos(a) * 17); camera.lookAt(c.x, c.y - 0.4, c.z); camera.fov = 42; camera.updateProjectionMatrix();
  }
  function endRace() {
    if (!race) return;
    cockpitHud.detach(); dolly.removeFromParent();
    const pods = race.racers.map((r) => r.model); race.dispose(); pods.forEach(freePod); race = null; audio.stopRace(); world.raiders.reset();
  }
  function goMenu() {
    endRace(); mode = 'menu'; input.gameActive = false; menu.show(true); hud.show(false);
    for (const id of ['pause', 'results']) $(id).classList.add('hidden');
    scene.add(camera); setShowroomPod(settings.podId); world.env.setStartLights(0); effects.clear(); vignette.material.uniforms.uStrength.value = 0;
  }

  // ---------------------------------------------------------------- course
  function beginRace() {
    endRace(); if (showroom) { freePod(showroom.pod); showroom = null; }
    effects.clear(); world.hazards.time = 0;
    race = new Race({ scene, track: world.track, env: world.env, effects, audio, raiders: world.raiders, hazards: world.hazards, settings, hud, cockpitHud }); race.fxScale = 1;
    const pm = race.player.model; pm.root.add(dolly); dolly.position.copy(EYE); cockpitHud.attach(pm.dashAnchor, dolly, true); cockpitHud.hidePanel();
    audio.startRace(race.racers.length - 1); mode = 'race'; input.gameActive = true; menu.show(false);
    for (const id of ['pause', 'results', 'help']) $(id).classList.add('hidden');
    hud.show(true); camMode = settings.camera; applyCamera(true);
    const text = `${race.laps} tour${race.laps > 1 ? 's' : ''} · ${race.racers.length} pilotes`; hud.message('PRÊTS ?', text, 1.6); cockpitHud.message('PRÊTS ?', text, 1.6);
  }
  function applyCamera(snap) {
    if (!race) return;
    const cockpit = camMode === 'cockpit';
    $('hud').classList.toggle('cockpit', cockpit); race.levelPlayerCockpit = cockpit; race.player.model.pilot.visible = !cockpit;
    if (cockpit) { dolly.add(camera); camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0); } else { scene.add(camera); if (snap) { cam.yaw = race.player.yaw; cam.y = 0; cam.hint = race.player.hint; } }
    cam.fov = cockpit ? 82 : 72;
  }
  const pause = () => { mode = 'paused'; $('pause').classList.remove('hidden'); }, resume = () => { mode = 'race'; $('pause').classList.add('hidden'); };
  function showResults() {
    mode = 'results';
    const res = race.results(), me = res.find((r) => r.isPlayer), body = $('results-body');
    $('results-title').textContent = me.place === 1 ? 'Victoire !' : `Arrivée : ${me.place}e place`; body.innerHTML = '';
    for (const r of res) { const tr = document.createElement('tr'); if (r.isPlayer) tr.className = 'me'; tr.innerHTML = `<td>${r.place}</td><td>${r.name}</td><td>${r.pod}</td><td class="${r.estimated ? 'est' : ''}">${r.estimated ? '≈ ' : ''}${formatTime(r.time)}</td><td>${isFinite(r.best) ? formatTime(r.best) : '--'}</td>`; body.appendChild(tr); }
    $('results').classList.remove('hidden');
  }

  // ---------------------------------------------------------------- image
  function step(dt) {
    const inp = input.poll(dt, null);
    if (mode === 'menu') updateMenu(dt);
    else if (mode === 'race') {
      if (inp.pause) pause();
      else {
        if (inp.camera) { camMode = camMode === 'chase' ? 'cockpit' : 'chase'; settings.camera = camMode; saveSettings(settings); applyCamera(true); }
        race.update(dt, inp); if (race.state === 'finished') showResults();
      }
    } else if (mode === 'paused') { if (inp.pause) resume(); } else if (mode === 'results') { if (race) race.update(dt, inp); if (inp.confirm) beginRace(); else if (inp.back) goMenu(); }
    const live = mode === 'paused' ? 0 : dt;
    if (race) {
      updateRaceCamera({ camera, cam, race, track: world.track, settings, camMode, vignette, xr: false }, live);
      const p = race.player; camera.getWorldPosition(ear.pos); camera.getWorldDirection(ear.fwd); ear.vel.copy(p.vel);
      effects.setPixelScale(innerHeight / 2); effects.update(live * race.timeScale, ear.pos, p.vel, Math.abs(p.speed), p.boost, p.groundY); race.camPos = ear.pos;
      audio.covered = !!race.playerCovered; audio.update(dt, ear, p, race.racers.filter((r) => !r.isPlayer), mode === 'paused');
      hud.update(dt, race, input.source); $('hud-flash').style.opacity = clamp((race.flashDamage || 0) * 1.4, 0, 1); cockpitHud.update(dt, race, input.source);
    } else effects.update(dt, camera.position, zero, 0, false, 0);
    if (debugCam) { const c = debugCam; if (camera.parent !== scene) scene.add(camera); camera.position.set(c.x, c.y, c.z); camera.rotation.set(c.pitch, c.yaw, 0, 'YXZ'); camera.fov = c.fov || 60; camera.updateProjectionMatrix(); }
    camera.updateWorldMatrix(true, false); camera.getWorldPosition(v);
    world.update(v, live, !!(race && race.playerCovered));
    lens(dt);
  }
  // Objectif : ouverture de l'œil, flou de vitesse, mise au point
  const vp = new THREE.Vector3(), probe = makeSH4(), lumSun = () => (G.uSunColor.value.r + G.uSunColor.value.g + G.uSunColor.value.b) / 3 * Math.max(0.1, G.uSunDir.value.y), eRef = () => { const s = G.uSkySH.value[0]; return (s.x + s.y + s.z) * 0.295 + lumSun(); };
  function lens(dt) {
    const U = post.u;
    // l'œil s'ouvre d'après la lumière reçue au point de vue (sondes précalculées) : fond de canyon, tunnel, plein soleil
    const sun = bake.probe(v.x, v.y, v.z, probe), E = (probe[0].x + probe[0].y + probe[0].z) * 0.295 + lumSun() * (0.25 + 0.75 * sun), open = clamp((eRef() / Math.max(E, 1e-3)) ** 0.62, 0.8, 3.4);
    adapt = dt ? damp(adapt, open, 1.4, dt) : open; U.exposure.value = adapt * (+params.get('ev') || 1.05);
    const s = vignette.material.uniforms; U.flash.value.set(s.uColor.value.r, s.uColor.value.g, s.uColor.value.b, s.uColor.value.r > 0.3 ? s.uStrength.value : 0);
    U.blur.value = 0; U.aperture.value = 1e6;
    if (race && mode !== 'results' && !debugCam) {
      const p = race.player, k = { off: 0, leger: 0.05, normal: 0.1, fort: 0.16 }[settings.motionBlur] ?? 0.1;
      U.blur.value = k * (clamp((Math.abs(p.speed) - 60) / 180, 0, 1) ** 1.4 + (p.boost ? 0.3 : 0));
      if (p.vel.lengthSq() > 1) { vp.copy(v).addScaledVector(p.vel, 4).project(camera); if (vp.z < 1) U.center.value.set(clamp(vp.x * 0.5 + 0.5, 0.2, 0.8), clamp(0.5 - vp.y * 0.5, 0.2, 0.8)); }
      U.mask.value.set(camMode === 'cockpit' ? 0.16 : 0.24, camMode === 'cockpit' ? 0.6 : 0.75);
    } else if (!debugCam && (showroom || race)) { const o = showroom ? showroom.pod.root : race.player.model.root; U.focus.value = v.distanceTo(o.position); U.aperture.value = settings.lensFx ? 60 : 1e6; }
  }
  const meter = params.has('perf') ? new Meter(renderer) : null;
  renderer.info.autoReset = false; let last = 0;
  function loop(now) { try {
    const real = last ? now - last : 16; last = now; const dt = Math.min(real / 1000, 0.05); renderer.info.reset();
    if (mode === 'photo') photo.update(dt); else { step(dt); post.render(); governor.enabled = settings.dynRes && mode === 'race'; if (governor.update(real / 1000, 0, 0)) resize(); }
    if (meter) meter.update(real, governor, level);
  } catch (e) { showError(e); renderer.setAnimationLoop(null); } }

  // ---------------------------------------------------------------- démarrage
  $('loading-text').textContent = 'Mode photoréaliste'; resize();
  const surf = loadSurfaces(tier.surf);
  await world.build('oumzara', effects, audio, progress);
  await progress(0.75, 'Surfaces scannées'); await surf; await assetsReady(); await finishSky(world.env, renderer, tier.clouds); effects.setQuality(1); effects.lineStretch = 1.3;
  const hud = new Hud(world.track), cockpitHud = new CockpitHud(hud);
  const menu = new Menu(settings, {
    onChange: (s) => { saveSettings(s); if (!s.dynRes && governor.scale < 1) { governor.reset(); resize(); } if (!showroom || showroom.id !== s.podId) setShowroomPod(s.podId); audio.setVolume(s.volume); audio.setMusicVolume(s.musicVolume); },
    onStart: () => { audio.init(); saveSettings(settings); beginRace(); }, onStartVR() {}, onTrack() {}, tracks: TRACKS.filter((t) => PHOTO_TRACKS.includes(t.id)), preview: trackPreview,
  });
  adaptMenu(level);
  $('btn-resume').onclick = resume; $('btn-restart').onclick = $('btn-again').onclick = () => { audio.init(); beginRace(); }; $('btn-quit').onclick = $('btn-menu').onclick = goMenu;
  window.addEventListener('resize', resize);
  post = buildPost(renderer, scene, camera, tier);
  const photo = new PhotoUI(renderer, post, camera, world, () => { mode = 'paused'; hud.show(true); $('pause').classList.remove('hidden'); });
  const openPhoto = () => { if (mode !== 'paused') return; $('pause').classList.add('hidden'); hud.show(false); post.u.blur.value = post.u.flash.value.w = 0; photo.subjects = race.racers.map((r) => r.model.root); mode = 'photo'; governor.reset(); resize(); photo.open(scene); };
  const btn = document.createElement('button'); btn.id = 'btn-photo'; btn.className = 'big alt'; btn.textContent = 'Mode photo'; btn.onclick = openPhoto; $('btn-restart').after(btn);
  goMenu(); step(0);
  await progress(0.85, 'Compilation des shaders'); post.render();
  await progress(1, 'Prêt'); $('loading').classList.add('hidden');
  if (!params.has('manuel')) renderer.setAnimationLoop(loop);

  window.__photo = {
    ready: true, errors, gpuErrors, failures, renderer, scene, camera, world, post, settings, tier, step, beginRace, goMenu, pause, resume, photo, openPhoto, get race() { return race; }, get mode() { return mode; },
    setCamera(c) { if (c && c.s !== undefined) { const p = world.track.sample(c.s, c.lat || 0); c = { x: p.x, y: p.y + (c.h ?? 5), z: p.z, yaw: Math.atan2(-p.tx, -p.tz) + (c.turn || 0), pitch: c.pitch ?? -0.05, fov: c.fov }; } debugCam = c; if (!c && race) applyCamera(true); },
    // course simulée sans image (essais)
    sim(sec, cruise = 400) { const base = { throttle: 1, brake: 0, steer: 0, boost: false, repair: false, cycle: false, camera: false, pause: false, reset: false }; for (let t = 0; t < sec; t += 1 / 60) { race.update(1 / 60, { ...base, ...race.player.autopilotInput(world.track, cruise, race) }); if (race.state === 'finished') break; } },
    async shot(frames = 24, show = null) {
      const { width: w, height: h } = renderer.domElement, rt = new THREE.RenderTarget(w, h, { type: THREE.UnsignedByteType });
      if (show) post.show(show);
      const ms = [];
      for (let i = 0; i < frames; i++) { const t0 = performance.now(); renderer.info.reset(); step(i && !debugCam ? 1 / 60 : 0); if (i === frames - 1) renderer.setRenderTarget(rt); post.render(); await renderer.backend.device.queue.onSubmittedWorkDone(); ms.push(Math.round(performance.now() - t0)); }
      renderer.setRenderTarget(null); const px = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, w, h); rt.dispose(); if (show) post.show(null);
      return { w, h, px, ms };
    },
  };
}
