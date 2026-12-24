// Glisseurs : assemblage (coque articulée, pilote, gaz lumineux, ombre) et animation procédurale par os.
// La modélisation est dans js/gfx/fx/podEngine.js et podBody.js, les niveaux de détail et le cache dans podGeometry.js.
import * as THREE from 'three';
import { T } from './gfx/tier.js';
import { bake } from './gfx/bake.js';
import { dynLights } from './gfx/lights.js';
import { surfaceMaterial, updateProbe } from './gfx/fx/surface.js';
import { podGeometry, pilotGeometry, restPose, designOf, BONE, E } from './gfx/fx/podGeometry.js';
import { turbineY, nozzleRadius } from './gfx/fx/podEngine.js';
import { makePlume } from './gfx/fx/plume.js';
import { PilotRig } from './gfx/fx/pilotRig.js';
import { debris } from './gfx/fx/debris.js';
import { clamp, damp } from './util.js';

export const ENGINE_Z = E.engineZ;
export const COCKPIT_Z = E.cockpitZ;
// position de l'œil du pilote (repère du pod)
export const EYE = new THREE.Vector3(0, 0.82, COCKPIT_Z + 0.55);

const shadowTex = new Map();
// Ombre de contact : silhouette floue du glisseur (réacteurs, nacelle, câbles), vue de dessus.
function shadowTexture(look) {
  if (shadowTex.has(look)) return shadowTex.get(look);
  const W = 128, H = 256, k = H / 17, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d'), y = (z) => (z + 11) * k;     // le plan couvre z = -11 .. 6
  g.shadowColor = '#000'; g.shadowOffsetX = W * 4;         // seule l'ombre floue tombe dans l'image
  g.translate(-W * 4, 0);
  for (const [blur, a] of [[34, 0.45], [14, 0.40]]) {
    g.globalAlpha = a; g.shadowBlur = blur;
    for (const s of [-1, 1]) {
      const x = W / 2 + (s * look.spacing * W) / 13, r = (look.rad * W) / 6.5;
      g.fillRect(x - r * 0.9, y(ENGINE_Z - look.len / 2), r * 1.8, look.len * k);
    }
    g.beginPath(); g.moveTo(W / 2 - 6, y(0.6)); g.lineTo(W / 2 + 6, y(0.6)); g.lineTo(W / 2 + 18, y(3)); g.lineTo(W / 2 + 16, y(5.4)); g.lineTo(W / 2 - 16, y(5.4)); g.lineTo(W / 2 - 18, y(3)); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  shadowTex.set(look, t);
  return t;
}

const SPHERE = new THREE.Sphere(new THREE.Vector3(0, 0, -1.8), 9.6);
function skinned(geo, mat, skeleton) {
  const m = new THREE.SkinnedMesh(geo, mat);
  m.bind(skeleton, IDENTITY);
  m.boundingSphere = SPHERE;                // volume fixe : pas de parcours des sommets par three
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
const IDENTITY = new THREE.Matrix4();

// player : true = joueur, false = adversaire, absent = hangar (modèle complet, pilote toujours visible)
export function buildPod(look, { player } = {}) {
  const hero = player !== false;
  const root = new THREE.Group();
  root.name = 'pod';
  const mat = surfaceMaterial();
  const rest = restPose(look);

  // --- squelette : réacteurs sous enginePair (roulis commun), pilote et commandes sous la nacelle
  const enginePair = new THREE.Group();
  enginePair.position.set(0, E.engineY, ENGINE_Z);
  root.add(enginePair);
  const bones = rest.names.map((n) => { const b = new THREE.Bone(); b.name = n; b.quaternion.copy(rest.bones[n].q); return b; });
  const bone = (n) => bones[BONE[n]];
  const cockpit = bone('cab');
  for (const n of rest.names) {
    const b = bone(n), p = rest.bones[n].p, side = n.includes('L') ? 'L' : 'R';
    if (n === 'cab' || n.startsWith('cable')) { root.add(b); b.position.copy(p); } else if (n.startsWith('eng')) { enginePair.add(b); b.position.copy(p).sub(enginePair.position); } else if (/^(fan|flap|pan|fin)/.test(n)) { bone('eng' + side).add(b); b.position.copy(p).sub(rest.bones['eng' + side].p); } else { cockpit.add(b); b.position.copy(p).sub(cockpit.position); }
  }
  const skeleton = new THREE.Skeleton(bones, rest.inv);

  // --- niveaux de détail : joueur 3 (ordinateur) / 2 (VR, mobile) ; adversaires 1 puis 0 au loin
  const near = T.lodBias >= 1 ? 3 : 2;
  let lod = null, pilot, hands = null;
  if (hero) {
    root.add(skinned(podGeometry(look, near, true), mat, skeleton));
    pilot = skinned(pilotGeometry(look, near, 'body'), mat, skeleton);
    root.add(pilot);
    if (player) {                            // vue intérieure : avant-bras, gants et jambes
      hands = skinned(pilotGeometry(look, near, 'hands'), mat, skeleton);
      hands.visible = false;
      root.add(hands);
    }
  } else {
    lod = new THREE.LOD();
    lod.addLevel(skinned(podGeometry(look, 1, false), mat, skeleton), 0);
    lod.addLevel(skinned(podGeometry(look, 0, false), mat, skeleton), 95 * T.lodBias, 0.08);
    root.add(lod);
    pilot = new THREE.Group();               // inclus dans la coque ; conservé pour l'interface
    root.add(pilot);
  }

  // --- flammes, arc d'énergie, halos
  const D = designOf(look), rears = turbineY(look).map((y) => new THREE.Vector3(0, y, 0.5 * look.len + 0.02));
  const nr = nozzleRadius(look, D);
  const plume = makePlume(look, rears.map((r) => [r.y, 0.47 * look.len, nr, look.engine === 'twin' ? 0.85 : 1]), [-look.rad * 0.9 - 0.27, 0, -0.18 * look.len]);
  root.add(plume);
  const engines = [-1, 1].map((side) => ({ group: bone(side < 0 ? 'engL' : 'engR'), rears, side }));

  const dashAnchor = new THREE.Object3D();
  dashAnchor.position.set(0, 0.47, -0.22);
  dashAnchor.rotation.x = -0.45;
  cockpit.add(dashAnchor);

  // --- ombre de contact
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(6.5, 17).rotateX(-Math.PI / 2).translate(0, 0, -2.5),
    new THREE.MeshBasicMaterial({ map: shadowTexture(look), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
  );
  shadow.renderOrder = 1;

  const light = hero && T.dynLights ? dynLights.add(look.flame, 0, 16) : null;
  const pod = { root, enginePair, engines, cockpit, pilot, hands, dashAnchor, shadow, plume, lod, bone, mat, look, player: !!player, light, state: newState(), rig: new PilotRig(bone) };
  // le jeu libère les géométries du glisseur : celle des flammes est propre à chaque exemplaire et sert de signal
  plume.geometry.addEventListener('dispose', () => { skeleton.dispose(); if (light) dynLights.remove(light); debris.forget(pod); });
  return pod;
}

function newState() {
  const v = () => new THREE.Vector3();
  return {
    pos: v(), vel: v(), local: v(), acc: v(), jolt: v(), fresh: true, fan: [0, 0], rpm: [0, 0], flapH: 0, flapV: 0, boost: 0, thr: 0,
    cable: [{ p: v(), v: v() }, { p: v(), v: v() }], lost: [0, 0], destroyed: false, probed: false, health: [1, 1],
  };
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const PARTS = [['panAL', 'panBL', 'finL'], ['panAR', 'panBR', 'finR']];
const LOSS = [0.55, 0.38, 0.2];                // santé du réacteur sous laquelle chaque pièce s'arrache
// Bruit doux et déterministe pour les vibrations (somme de sinus incommensurables), -1..1
const wob = (t, s) => 0.5 * Math.sin(t * 31.7 + s * 5.1) + 0.3 * Math.sin(t * 53.3 + s * 9.7) + 0.2 * Math.sin(t * 97.1 + s * 3.3);

// Animation complète d'un glisseur. st : voir Racer.syncModel. Aucune allocation.
export function animatePod(pod, st, time, dt) {
  const s = pod.state, look = pod.look, root = pod.root, near = !pod.lod || pod.lod.getCurrentLevel() === 0;
  const h = Math.min(0.05, Math.max(dt, 1e-4)), sf = st.speedFactor || 0;
  const thr = st.destroyed ? 0 : st.throttle;

  // --- mouvement réel du glisseur -> accélération ressentie, dans son repère (tout le mouvement secondaire en découle)
  _v.subVectors(root.position, s.pos);
  if (s.fresh || _v.lengthSq() > 900) { _v.set(0, 0, 0); s.vel.set(0, 0, 0); s.local.set(0, 0, 0); s.acc.set(0, 0, 0); s.probed = false; }
  s.fresh = false; s.pos.copy(root.position);
  s.vel.copy(_v).divideScalar(h);
  _w.copy(s.vel).applyAxisAngle(_up, -root.rotation.y);
  _v.subVectors(_w, s.local).divideScalar(h).clampLength(0, 260);
  s.local.copy(_w);
  if (_v.length() > 120) s.jolt.addScaledVector(_v, 0.004);       // choc
  s.jolt.multiplyScalar(Math.exp(-7 * h));
  const k6 = 1 - Math.exp(-6 * h);
  s.acc.lerp(_v, k6);
  s.boost = damp(s.boost, st.boost && !st.destroyed ? 1 : 0, st.boost ? 9 : 4, h);
  s.thr = damp(s.thr, thr, 10, h);

  // --- réacteurs : roulis, flottement, vibrations, soufflantes, gouvernes
  // (rotation.x, rotation.y et position.x d'enginePair appartiennent à Racer.syncModel : retard des réacteurs)
  pod.enginePair.rotation.z = st.bank;
  pod.enginePair.position.y = E.engineY + Math.sin(time * 2.3 + look.len) * 0.07;
  s.flapH = damp(s.flapH, clamp(-s.acc.y * 0.01 + (thr < 0.05 && sf > 0.2 ? 0.5 : 0), -0.4, 0.55), 9, h);
  s.flapV = damp(s.flapV, -st.steer * 0.5, 11, h);
  for (let k = 0; k < 2; k++) {
    const e = pod.engines[k], hp = st.engineHealth ? st.engineHealth[k] : 1;
    const shake = (1 - hp) * 0.045 + (st.fire && st.fire[k] ? 0.03 : 0) + sf * 0.010;
    const g = e.group;
    g.position.y = Math.sin(time * 3.1 + k * 2.4 + look.len) * 0.055 + wob(time, k) * shake - (1 - hp) * 0.12;
    g.position.z = wob(time * 0.9, k + 4) * shake * 0.6 - clamp(s.acc.z * 0.0009, -0.06, 0.06);
    g.rotation.x = Math.sin(time * 2.2 + k * 2.4) * 0.012 + (1 - hp) * 0.05;
    g.rotation.y = -st.steer * 0.05 + wob(time * 0.4, k + 7) * shake * 0.1;
    s.rpm[k] = damp(s.rpm[k], st.destroyed ? 0 : (6 + 26 * thr + 8 * s.boost) * (0.25 + 0.75 * hp), 1.8, h);
    s.fan[k] = (s.fan[k] + s.rpm[k] * h) % (Math.PI * 2);
    const n = k ? 'R' : 'L';
    pod.bone('fan' + n + '0').rotation.z = s.fan[k] * e.side;
    pod.bone('fan' + n + '1').rotation.z = -s.fan[k] * e.side;
    pod.bone('flapH' + n).rotation.x = s.flapH + st.bank * 0.5 * e.side;
    pod.bone('flapV' + n).rotation.y = s.flapV;
    damageParts(pod, k, hp, time, st);
    // câble : ressort amorti tiré par les accélérations, plus la vibration de l'air
    const c = s.cable[k], w = 0.012 + sf * 0.05;
    _w.set(-s.acc.x * 0.006, -s.acc.y * 0.004, -s.acc.z * 0.004).clampLength(0, 0.45).sub(c.p).multiplyScalar(140);
    c.v.addScaledVector(_w, h).multiplyScalar(Math.exp(-5 * h));
    c.p.addScaledVector(c.v, h);
    const mid = pod.bone('cable' + n);
    // l'os du milieu suit la moyenne des deux extrémités
    mid.position.set(e.side * look.spacing * 0.3 + g.position.x * 0.5 - e.side * look.spacing * 0.25 + c.p.x, (g.position.y + pod.cockpit.position.y) * 0.5 + c.p.y + Math.sin(time * 71 + k) * w * 0.35, -1.9 + c.p.z);
    mid.position.x += Math.sin(time * 63 + k * 2) * w * 0.3;
    mid.position.y += Math.sin(st.bank) * e.side * look.spacing * 0.25;
  }

  // --- nacelle : pendule retenu par les câbles ; en vue intérieure elle reste presque immobile (confort)
  const calm = st.levelCockpit ? 0.12 : 1;
  pod.cockpit.rotation.z = st.bank * (st.levelCockpit ? 0 : 0.35);
  pod.cockpit.rotation.x = clamp(s.acc.z * 0.0011, -0.05, 0.06) * calm;
  pod.cockpit.position.y = (Math.sin(time * 1.9 + 1.3) * 0.05 + wob(time, 11) * (sf * 0.005 + s.boost * 0.004)) * (st.levelCockpit ? 0.35 : 1);
  pod.cockpit.position.x = clamp(-s.acc.x * 0.0016, -0.12, 0.12) * calm;
  pod.bone('rudder').rotation.y = s.flapV * 0.8;
  const lL = st.leverL ?? thr, lR = st.leverR ?? thr;
  pod.rig.levers(lL, lR, h);
  if (!pod.lod) {
    pod.bone('needle0').rotation.set(-0.45, 0, 2.2 - clamp(s.rpm[0] / 40, 0, 1.02) * 4.4 + wob(time, 3) * 0.02);
    pod.bone('needle1').rotation.set(-0.45, 0, 2.2 - clamp(0.2 + s.thr * 0.35 + s.boost * 0.35, 0, 1) * 4.4);
  }
  if (pod.hands) pod.hands.visible = !pod.pilot.visible && !st.destroyed;
  if (near) pod.rig.update(st, s, time, h, pod.pilot.visible);

  // --- gaz lumineux
  const u = pod.plume.material.uniforms, hl = st.engineHealth;
  pod.enginePair.updateMatrix();
  for (let k = 0; k < 2; k++) { const g = pod.engines[k].group; g.updateMatrix(); u.uEng.value[k].multiplyMatrices(pod.enginePair.matrix, g.matrix); }
  const lit = !st.destroyed && (!hl || Math.min(hl[0], hl[1]) > 0.02), stutter = st.binderFlicker && wob(time * 1.7, 2) > 0.1;
  u.uState.value.set(time % 997, s.thr, s.boost, lit && !stutter ? 1 : 0);
  u.uHealth.value.set(hl ? hl[0] : 1, hl ? hl[1] : 1);
  u.uArc.value.w = 0.12 + 0.10 * s.boost + (st.binderFlicker ? 0.1 : 0);
  pod.mat.userData.heat.value = clamp(0.35 + 0.5 * s.thr + 0.45 * s.boost, 0, 1.25);

  // --- lumière reçue et lumière émise
  updateProbe(pod.mat, bake, s.pos.x, s.pos.y + 0.6, s.pos.z, s.probed ? 1 - Math.exp(-7 * h) : 1);
  s.probed = true;
  if (pod.light) {
    pod.light.pos.set(0, 0.5, ENGINE_Z + look.len * 0.5 + 1.2).applyAxisAngle(_up, root.rotation.y).add(s.pos);
    pod.light.intensity = st.destroyed ? 0 : (2 + 9 * s.thr + 14 * s.boost) * (0.93 + 0.07 * wob(time, 5));
  }

  // --- explosion : les fragments remplacent le modèle (pas lors d'une chute, où la coque est intacte)
  if (st.destroyed && !s.destroyed && (st.hull ?? 0) <= 0) debris.wreck(pod, s.vel);
  s.destroyed = !!st.destroyed;
}

// Pièces mal fixées qui battent, puis s'arrachent selon les dégâts du réacteur ; la réparation les remet en place.
function damageParts(pod, k, hp, time, st) {
  const s = pod.state;
  for (let i = 0; i < 3; i++) {
    const b = pod.bone(PARTS[k][i]), gone = s.lost[k] & (1 << i);
    if (gone) {
      if (hp > LOSS[i] + 0.25) { s.lost[k] &= ~(1 << i); b.scale.setScalar(1); }
      continue;
    }
    const loose = clamp((LOSS[i] + 0.22 - hp) / 0.22, 0, 1) * (st.speedFactor || 0);
    b.rotation.set(wob(time * 1.3, i + k * 3) * 0.05 * loose, 0, wob(time, i + 8) * 0.10 * loose);
    b.position.x = 0.05 * loose * (k ? 1 : -1);
    if (hp < LOSS[i] && !st.destroyed) {
      s.lost[k] |= 1 << i;
      b.scale.setScalar(1e-4);
      _v.set(0, (i === 1 ? -1 : 1) * pod.look.rad, 0);
      pod.engines[k].group.localToWorld(_v);
      if (s.vel.lengthSq() > 1) debris.plate(_v, s.vel, i === 0 ? pod.look.c1 : pod.look.c2, pod.look.rad);
    }
  }
}

// Position monde de l'arrière d'un réacteur (pour fumée / feu).
export function engineRearWorld(pod, k, out) {
  const e = pod.engines[k];
  out.copy(e.rears[0]);
  return e.group.localToWorld(out);
}
