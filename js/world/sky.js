// Ciel, lumière du ciel et lointains : assemble les modules de js/gfx/atmosphere et tient à jour les uniforms partagés.
import * as THREE from 'three';
import { G } from '../gfx/shared.js';
import { atmosphere, sunLight, skySH, hemisphere, skyRadiance } from '../gfx/atmosphere/model.js';
import { installFog, setFogTheme, setFogMedium } from '../gfx/atmosphere/fog.js';
import { Clouds } from '../gfx/atmosphere/clouds.js';
import { Dome } from '../gfx/atmosphere/dome.js';
import { buildHorizon } from '../gfx/atmosphere/horizon.js';
import { buildCloudSea } from '../gfx/atmosphere/cloudSea.js';
import { buildVeils } from '../gfx/atmosphere/veils.js';
import { Storm } from '../gfx/atmosphere/storm.js';
import { reflections } from '../gfx/atmosphere/ibl.js';

export function buildSky(env) {
  const th = env.theme, a = atmosphere(th), sun = sunLight(th), sh = skySH(th), hemi = hemisphere(th);
  installFog();
  // uniforms partagés : soleil, ciel, état des surfaces, vent
  G.uSunDir.value.set(...sun.dir);
  G.uSunColor.value.setRGB(...sun.color);
  sh.forEach((c, i) => G.uSkySH.value[i].set(c[0], c[1], c[2]));
  G.uWet.value = th.atmosphere.wet || 0; G.uSnow.value = th.atmosphere.snow || 0; G.uDust.value = th.atmosphere.dust || 0;
  G.uWaterLevel.value = th.water ? env.waterLevel : -1e4;
  const wa = 0.7 + env.center.x * 0.001;
  G.uWind.value.set(Math.cos(wa), Math.sin(wa), th.atmosphere.wind ?? 0.35, 0);

  // brume : dense au niveau du sol, de l'eau ou des nuages
  env.horizonBase = th.water ? env.waterLevel : env.baseline - 6;
  const fogY = th.clouds ? th.clouds.y : env.elevated ? (th.water ? env.waterLevel : env.elevated.floorY) : env.horizonBase;
  const t = env.track, low = Math.min(...t.tunnels.map((s) => t.py[(s.i0 + (((s.i1 - s.i0 + t.N) % t.N) >> 1)) % t.N]), Infinity);
  setFogTheme(th, fogY, th.water && !th.water.lava && low < env.waterLevel ? th.water.color : 0);   // tunnel noyé sous un lac
  env.medium = 0;
  const hz = skyRadiance(th, [a.dir[0], 0.02, a.dir[2]]).map((v) => Math.min(1, v));
  env.scene.fog = new THREE.Fog(new THREE.Color().setRGB(...hz), 1, 1e5);   // active le brouillard ; ses valeurs sont ignorées (fog.js)
  env.scene.background = null;

  // lumières three : seulement pour les matériaux qui ne lisent pas G
  env.sun = new THREE.DirectionalLight(new THREE.Color().setRGB(...sun.color), 1);
  env.sun.position.set(...sun.dir).multiplyScalar(1000);
  const hl = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  hl.color.setRGB(...hemi.up); hl.groundColor.setRGB(...hemi.down);
  env.group.add(env.sun, hl);

  // tout ce qui est « à l'infini », capturé ensemble pour l'éclairage par l'image
  env.farGroup = new THREE.Group(); env.farGroup.name = 'lointains';
  env.clouds = new Clouds(th);
  env.dome = new Dome(th);
  env.sky = env.dome.group;
  env.farGroup.add(env.sky);
  env.storm = th.atmosphere.storm > 0 ? new Storm(env.sky) : null;
  const hor = buildHorizon(env); if (hor) env.farGroup.add(hor);
  if (th.clouds) env.farGroup.add(buildCloudSea(env));
  env.group.add(env.farGroup);
  for (const v of buildVeils(env)) env.group.add(v);

  // les cartes GPU (nuages, cube du ciel, sondes) sont calculées juste avant le premier rendu de la scène
  env.skyReady = false; env.skyDt = 0;
  const ground = new THREE.Vector3(...skyRadiance(th, [0, -1, 0]));
  env.scene.onBeforeRender = (renderer) => prepareSky(env, renderer, ground);
}

let busy = false;
export function prepareSky(env, renderer, ground) {
  if (busy) return;
  busy = true;
  try {
    if (!env.skyReady) {
      env.skyReady = true;
      env.clouds.prepare(renderer);
      const eye = new THREE.Vector3(env.center.x, env.track.avgY + 25, env.center.z);
      reflections.captureSky(renderer, env.scene, env.dome, env.farGroup, eye, ground);
      env.group.add(env.farGroup);
      if (env.dome.uPx) env.dome.uPx.value = Math.max(1.4, renderer.domElement.height / 520);
      reflections.captureProbes(renderer, env.scene, probePoints(env), (o) => o === env.group || o === env.track.group);
    } else if (env.skyDt > 0) { env.clouds.update(renderer, env.skyDt); env.skyDt = 0; }
  } finally { busy = false; }
}

// Lieux où la réflexion diffère nettement du ciel : milieu de chaque tunnel, puis fond de canyon.
function probePoints(env) {
  const t = env.track, out = [];
  const add = (i, h, radius) => out.push({ pos: new THREE.Vector3(t.px[i], t.py[i] + h, t.pz[i]), radius });
  for (const s of t.tunnels) { const n = (s.i1 - s.i0 + t.N) % t.N; add((s.i0 + (n >> 1)) % t.N, 5, n * t.step * 0.42); }
  let best = -1; t.wallH.forEach((h, i) => { if (!t.tunnel[i] && h > 25 && (best < 0 || h > t.wallH[best])) best = i; });
  if (best >= 0) add(best, 6, 160);
  return out.slice(0, 4);
}

const _s = new THREE.Vector3();
// Position du soleil à l'écran (uv 0..1) et visibilité, pour la passe de rayons divins : out.x, out.y, out.z = force 0..1.
export function sunScreen(camera, out) {
  _s.copy(G.uSunDir.value).transformDirection(camera.matrixWorldInverse);
  if (_s.z > -0.02) return out.set(0.5, 0.5, 0);
  _s.applyMatrix4(camera.projectionMatrix);
  return out.set(_s.x * 0.5 + 0.5, _s.y * 0.5 + 0.5, Math.max(0, 1 - Math.max(Math.abs(_s.x), Math.abs(_s.y)) / 1.8));
}

// Appelé à chaque image (camPos : position monde de la caméra).
export function updateSky(env, camPos, dt) {
  env.sky.position.copy(camPos);
  env.skyDt += dt;
  if (env.storm) env.storm.update(dt);
  // rafales : somme de sinus incommensurables, 0..1
  const t = G.uTime.value, w = G.uWind.value;
  w.w = Math.max(0, 0.45 + 0.3 * Math.sin(t * 0.37) + 0.2 * Math.sin(t * 0.91 + 1.3) + 0.15 * Math.sin(t * 2.3 + 0.7)) * w.z;
  // milieu fermé (tunnel, tunnel noyé) : la brume et les reflets suivent la caméra
  const n = env.grid.nearest(camPos.x, camPos.z, 40), tr = env.track;
  const inside = n.i >= 0 && tr.tunnel[n.i] && camPos.y < tr.py[n.i] + 18 ? 1 : 0;
  env.medium += (inside - env.medium) * Math.min(1, dt * 3);
  setFogMedium(env.medium < 0.002 ? 0 : env.medium);
  reflections.update(env.scene, camPos, dt);
}
