// Caméra de course : bras à ressort (retard, anticipation du prochain virage), secousses par bruit cohérent,
// champ de vision, plans de départ et d'arrivée, collision avec le canyon, vignette de confort.
// En VR, la caméra appartient au joueur : rien n'est imposé, seule la vignette agit.
import * as THREE from 'three';
import { clamp, lerp, wrapAngle } from './util.js';
import { spring, springTo, easeInOut, shakeNoise } from './feel/curves.js';

const look = new THREE.Vector3();
const base = new THREE.Vector3();
const smp = {};
const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

// Force des secousses : réglage du joueur (0..1) s'il existe, sinon coupées quand le système demande moins de mouvement.
export function shakeScale(settings) {
  return typeof settings.shake === 'number' ? clamp(settings.shake, 0, 1) : reduced.matches ? 0 : 1;
}

function initState(cam, p) {
  cam.hint = p.hint; // sinon la projection sur la piste chercherait autour de l'ancienne position
  cam.s = {
    t: 0, yaw: spring(p.yaw), dist: spring(15.5), y: spring(p.pos.y + 4.4), roll: spring(), fov: spring(cam.fov),
    ahead: spring(), kick: spring(), headX: spring(), headZ: spring(), headY: spring(),
    speed: p.speed, vy: 0, py: p.pos.y, boost: false,
    x: p.pos.x, z: p.pos.z,
    intro: 0, idle: false, skip: false, skipT: 0, orbit: 0, orbitT: 0, orbitA: 0,
  };
}

// Angle entre le nez du pod et la direction de la piste plus loin : c'est là que le pilote regarde.
function lookAhead(track, p, spd) {
  if (p.destroyed || p.wrongWayTime > 0.5) return 0;
  track.sample(p.trackS + 30 + spd * 0.45, clamp(p.lateral * 0.4, -8, 8), smp);
  const a = wrapAngle(Math.atan2(-(smp.x - p.pos.x), -(smp.z - p.pos.z)) - p.yaw);
  return clamp(a, -0.6, 0.6);
}

// Garde la caméra dans le canyon, au-dessus du sol et sous la voûte des tunnels.
function collide(position, cam, track, p) {
  const q = track.query(position.x, position.z, cam.hint ?? p.hint, cam.q || (cam.q = {}));
  cam.hint = q.index;
  if (q.wallH > 5 || q.tunnel) {
    const over = Math.abs(q.lateral) - (q.width / 2 - 1.2);
    if (over > 0) {
      const k = over * Math.sign(q.lateral);
      position.x -= q.rx * k;
      position.z -= q.rz * k;
    }
  }
  if (position.y < q.y + 1.5 && !q.gap) position.y = q.y + 1.5;
  if (q.tunnel && position.y > q.y + 9) position.y = q.y + 9;
}

// ctx = { camera, cam, race, track, settings, camMode, xr, vignette } ; cam = état persistant { yaw, fov, y, hint }
// (main.js remet cam.y à 0 pour demander un recadrage immédiat).
export function updateRaceCamera(ctx, dt) {
  const { camera, cam, race, track, settings, camMode } = ctx;
  if (!race) return;
  const p = race.player;
  const spd = Math.abs(p.speed);
  const sf = clamp(spd / 230, 0, 1.2);
  if (!ctx.xr) {
    // recadrage : nouvelle course, changement de vue, ou pod replacé loin de sa position précédente
    let s = cam.s;
    if (!s || !cam.y || cam.race !== race || Math.abs(p.pos.x - s.x) + Math.abs(p.pos.z - s.z) > 60) {
      initState(cam, p);
      s = cam.s;
      cam.race = race;
      cam.y = s.y.x || 1;
    }
    s.x = p.pos.x; s.z = p.pos.z;
    const k = shakeScale(settings);
    const calm = k === 0;
    s.t += dt;
    // coup reçu (choc latéral) : la caméra part de côté puis revient
    if (race.kick) { s.kick.v -= race.kick * 9 * k; race.kick = 0; }
    springTo(s.kick, 0, 11, 0.5, dt);
    // accélérations ressenties par le pilote
    const acc = dt > 0 ? clamp((p.speed - s.speed) / dt, -160, 90) : 0;
    const vy = dt > 0 ? clamp((p.pos.y - s.py) / dt, -30, 30) : 0;
    const ay = dt > 0 ? clamp((vy - s.vy) / dt, -60, 60) : 0;
    s.speed = p.speed; s.py = p.pos.y; s.vy = vy;
    springTo(s.ahead, race.state === 'countdown' ? 0 : lookAhead(track, p, spd), 3.2, 1, dt);

    if (camMode === 'cockpit') cockpitCamera(camera, s, p, race, sf, k, acc, ay, dt);
    else chaseCamera(camera, cam, s, p, race, track, sf, k, acc, calm, dt);

    // secousses : amplitude = trauma², bruit continu, rotation surtout (lisible, peu de nausée)
    const tr = race.shake * race.shake * k;
    const buzz = k * (sf * sf * 0.1 + (p.boost ? 0.12 : 0) + (p.scraping > 0.5 ? 0.25 : 0));
    if (tr + buzz > 0.001) {
      const n = s.t * 17, m = s.t * 34;
      const inside = camMode === 'cockpit' ? 0.12 : 1;
      camera.position.x += (shakeNoise(n, 1) * tr * 0.7 + shakeNoise(m, 5) * buzz * 0.05) * inside;
      camera.position.y += (shakeNoise(n, 2) * tr * 0.7 + shakeNoise(m, 6) * buzz * 0.07) * inside;
      camera.rotateX(shakeNoise(n, 3) * tr * 0.03);
      camera.rotateY(shakeNoise(n, 4) * tr * 0.025);
      camera.rotateZ(shakeNoise(n * 0.8, 7) * tr * 0.045);
    }

    // champ de vision : s'ouvre avec la vitesse, avec un petit coup d'élan au déclenchement du boost
    if (p.boost && !s.boost && !calm) s.fov.v += 28;
    s.boost = p.boost;
    const wide = camMode === 'cockpit' ? 80 + sf * 16 + (p.boost ? 8 : 0) : 70 + sf * 20 + (p.boost ? 9 : 0);
    const cine = Math.max(s.intro, s.orbit);
    cam.fov = clamp(springTo(s.fov, lerp(wide, 52, cine > 0 ? cine : 0), 4.5, 0.75, dt), 40, 112);
    camera.fov = cam.fov;
    camera.updateProjectionMatrix();
  } else race.kick = 0;
  updateVignette(ctx, p, race, spd, sf);
}

// Vue intérieure à l'écran : la tête subit les accélérations et tourne un peu vers la sortie du virage.
function cockpitCamera(camera, s, p, race, sf, k, acc, ay, dt) {
  springTo(s.headZ, clamp(acc * 0.0009, -0.09, 0.06) * k, 9, 0.8, dt);
  springTo(s.headX, clamp(p.bank * 0.09, -0.05, 0.05) * k, 7, 0.8, dt);
  springTo(s.headY, clamp(-ay * 0.0016, -0.06, 0.06) * k, 12, 0.7, dt);
  camera.position.set(s.headX.x + s.kick.x * 0.03, s.headY.x, s.headZ.x);
  camera.rotation.set(clamp(-acc * 0.00018, -0.015, 0.02) * k, s.ahead.x * 0.22, -p.bank * 0.08 + s.kick.x * 0.02);
  s.intro = 0; s.orbit = 0;
}

function chaseCamera(camera, cam, s, p, race, track, sf, k, acc, calm, dt) {
  const target = s.yaw.x + wrapAngle(p.yaw + s.ahead.x * 0.3 - s.yaw.x);
  springTo(s.yaw, target, 9.5, 1, dt);
  cam.yaw = s.yaw.x;
  // le bras s'étire à l'accélération et se comprime au freinage
  springTo(s.dist, 15.5 + sf * 3 + clamp(acc * 0.028, -2.2, 1.6), 5, 0.9, dt);
  cam.y = springTo(s.y, p.pos.y + 4.4 - sf * 0.6, 10, 0.95, dt);
  // une chute ou un saut ne doit pas sortir le pod du cadre
  s.y.x = cam.y = clamp(cam.y, p.pos.y + 1.6, p.pos.y + 8);
  springTo(s.roll, -p.bank * 0.15, 7, 0.9, dt);

  const bx = Math.sin(s.yaw.x), bz = Math.cos(s.yaw.x);
  base.set(p.pos.x + bx * s.dist.x + bz * s.kick.x * 0.5, cam.y, p.pos.z + bz * s.dist.x - bx * s.kick.x * 0.5);
  // point visé : devant le pod, décalé vers l'intérieur du virage
  const la = s.yaw.x + s.ahead.x * 0.25;
  look.set(p.pos.x - Math.sin(la) * 12, p.pos.y + 1.2, p.pos.z - Math.cos(la) * 12);

  const c = cinematic(s, p, race, calm, dt);
  if (c > 0) {
    // plan large : orbite autour du pod, fondue avec la caméra de poursuite
    const intro = race.state === 'countdown';
    const a = intro ? p.yaw + 2.5 * c + 0.1 : p.yaw + s.orbitA;
    const r = intro ? 14 + 13 * c : 21;
    const h = intro ? 4 + 5.5 * c : 5.2;
    look.lerp(p.pos, c);
    base.x = lerp(base.x, p.pos.x + Math.sin(a) * r, c);
    base.y = lerp(base.y, p.pos.y + h, c);
    base.z = lerp(base.z, p.pos.z + Math.cos(a) * r, c);
  }
  camera.position.copy(base);
  collide(camera.position, cam, track, p);
  camera.lookAt(look);
  camera.rotateZ(s.roll.x * (1 - c));
}

// Poids (0..1) du plan cinématique. Départ : plan large pendant la première moitié du compte à rebours,
// écourté dès que le joueur touche aux gaz (après les avoir relâchés). Arrivée : la caméra tourne autour du pod.
function cinematic(s, p, race, calm, dt) {
  s.intro = 0; s.orbit = 0;
  if (calm) return 0;
  if (race.state === 'countdown') {
    if (p.throttle < 0.05) s.idle = true;
    else if (s.idle && !s.skip) { s.skip = true; s.skipT = 0; }
    let c = easeInOut((race.countdown - 1.3) / 2.6);
    if (s.skip) { s.skipT += dt; c *= 1 - easeInOut(s.skipT / 0.6); }
    return (s.intro = c);
  }
  if (p.finished) {
    s.orbitT += dt;
    s.orbitA = 0.35 + s.orbitT * 0.33;
    return (s.orbit = easeInOut((s.orbitT - 0.5) / 1.8));
  }
  return 0;
}

function updateVignette(ctx, p, race, spd, sf) {
  const u = ctx.vignette.material.uniforms;
  const dmg = race.flashDamage || 0;
  if (ctx.xr) {
    const turn = ctx.settings.vignette ? clamp(Math.abs(p.bank) * 1.4 + (p.scraping > 0.5 ? 0.3 : 0), 0, 1) * clamp(spd / 80, 0, 1) : 0;
    const s = Math.max(turn * 0.95, dmg * 0.8);
    const inner = Math.tan(THREE.MathUtils.degToRad(58 - 28 * turn));
    u.uInner.value = inner;
    u.uOuter.value = inner + 0.55;
    u.uStrength.value = s;
    u.uColor.value.setRGB(dmg > turn ? 0.6 : 0, 0, 0);
  } else {
    const { camera } = ctx;
    const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const corner = Math.hypot(tv * camera.aspect, tv);
    u.uInner.value = corner * 0.55;
    u.uOuter.value = corner * 1.02;
    u.uStrength.value = clamp(sf * 0.35 + (p.boost ? 0.15 : 0) + dmg * 0.9, 0, 1);
    u.uColor.value.setRGB(dmg > 0.05 ? 0.55 : 0.12, dmg > 0.05 ? 0.02 : 0.06, 0.02);
  }
}
