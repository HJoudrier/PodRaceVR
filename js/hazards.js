// Jets de flammes : latéraux (balaient la moitié de la piste) ou geysers verticaux, en cycle
// repos -> alerte (lueur, veilleuse) -> flammes. Ils brûlent les glisseurs qui passent dedans.
// Le corps du jet est un volume au lancer de rayon (js/gfx/fx/plume.js), un seul appel pour tout le circuit.
import * as THREE from 'three';
import { Kit, curve } from './gfx/fx/meshkit.js';
import { surfaceMaterial } from './gfx/fx/surface.js';
import { makeJets } from './gfx/fx/plume.js';
import { dynLights } from './gfx/lights.js';
import { bake } from './gfx/bake.js';
import { G } from './gfx/shared.js';
import { T } from './gfx/tier.js';
import { mulberry32 } from './util.js';

export const FLAME_STYLES = {
  fire: { core: 0xffe08a, edge: 0xc8300a, glow: 0xff7a2a, idle: 0x3a1408, label: 'FLAMMES' },
  toxic: { core: 0xeaff9a, edge: 0x2f8a1a, glow: 0x9aff4a, idle: 0x10300a, label: 'SPORES TOXIQUES' },
  plasma: { core: 0xe0f4ff, edge: 0x2a5ad8, glow: 0x6ab0ff, idle: 0x0a1838, label: 'PLASMA' },
};

const FIRE = 1.3;   // durée des flammes (s)
const WARN = 0.75;  // durée de l'alerte (s)
const TIP = 1.75;   // avancée de la bouche d'une buse latérale
const _col = new THREE.Color(), _pos = new THREE.Vector3(), _dir = new THREE.Vector3();

const STEEL = [0x8a8c90, 0.42, 1], DARK = [0x35332f, 0.55, 0.8], BURNT = [0x4a3e38, 0.55, 0.9], PAINT = [0xb87a1c, 0.5, 0], RUBBER = [0x141414, 0.75, 0], RED = [0x9c1d12, 0.42, 0];

// Buse latérale : bouche vers -X, axe à 1,6 m du sol (repère de l'instance).
function sideGeometry() {
  const K = new Kit(), S = 20;
  K.mat(...DARK).push().move(0.25, 0.1, 0).box(2.6, 0.45, 2.7, 0.08, 'metal').pop();
  for (const z of [-0.85, 0.85]) {                       // berceau
    K.mat(...PAINT).push().move(0.1, 0.85, z).box(1.5, 1.35, 0.14, 0.03, 'hull').pop();
    for (const x of [-0.45, 0.6]) K.push().move(x, 0.42, z * 1.12).rot(-Math.PI / 2, 0, 0).mat(...STEEL).rod(0.07, 0, 0.07, 6).pop();
  }
  K.push().move(0, 1.6, 0).rot(0, -Math.PI / 2, 0);      // +Z local -> bouche (-X)
  K.mat(...PAINT).lathe([[0.55, -1.25], [0.72, -1.05], [0.74, -0.2], [0.62, 0.05]], S, { band: 'hull' }).disc(0.55, -1.25, S, { back: true });
  K.mat(...STEEL);
  for (const z of [-0.98, -0.3]) K.lathe([[0.73, z - 0.05], [0.83, z - 0.04], [0.83, z + 0.04], [0.73, z + 0.05]], S, { band: 'brushed', wear: [0, 1, 1, 0] });
  for (let k = 0; k < 10; k++) K.push().rot(0, 0, (k / 10) * 6.283).move(0.79, 0, -0.26).rod(0.035, 0, 0.05, 6).pop();
  // tube, cône brûlé, manchon perforé
  K.mat(...BURNT).lathe([[0.5, 0.0], [0.46, 0.6], [0.44, 1.1], [0.62, TIP]], S, { band: 'metal', shade: [1, 0.9, 0.6, 0.35] });
  K.lathe([[0.60, TIP], [0.42, 1.12], [0.3, 0.7]], S, { band: 'metal', shade: [0.3, 0.12, 0.05] }).disc(0.32, 0.72, S, { band: 'plain' });
  K.mat(...BURNT).lathe([[0.62, TIP], [0.67, TIP - 0.01], [0.67, TIP - 0.12], [0.58, TIP - 0.16]].reverse(), S, { band: 'brushed', wear: [0, 1, 1, 1] });
  for (let k = 0; k < 8; k++) K.push().rot(0, 0, (k / 8) * 6.283).move(0.6, 0, 0.82).mat(...DARK).box(0.05, 0.16, 0.95, 0.015, 'vent').pop();
  // veilleuse
  K.mat(...STEEL).tube([[0.0, 0.62, 0.2], [0.0, 0.74, 0.9], [0, 0.7, TIP - 0.05]], 0.035, 8);
  K.pop();
  // alimentation : bouteilles, vanne à volant, flexibles, faisceau
  for (const z of [-0.5, 0.5]) {
    K.mat(...RED).push().move(1.15, 0.35, z).rot(-Math.PI / 2, 0, 0).lathe([[0.27, 0], [0.3, 0.06], [0.3, 1.45], [0.22, 1.66], [0.08, 1.74]], 16, { band: 'hull' }).mat(...STEEL).rod(0.06, 1.72, 1.9, 10).pop();
    K.mat(...RUBBER).tube(curve([[1.15, 2.22, z], [0.95, 2.5, z * 0.8], [0.6, 2.45, z * 0.4], [0.45, 2.2, z * 0.25]], 12), 0.05, 8, { band: 'ribs' });
  }
  K.mat(...RED).push().move(0.45, 2.55, 0).rot(Math.PI / 2, 0, 0).lathe([[0.2, -0.03], [0.245, 0], [0.2, 0.03], [0.17, 0]], 18, { band: 'brushed' });
  for (let k = 0; k < 3; k++) K.push().rot(0, 0, k * 1.047).box(0.4, 0.03, 0.025, 0).pop();
  K.pop(); K.mat(...STEEL).push().move(0.45, 2.2, 0).rot(-Math.PI / 2, 0, 0).rod(0.045, 0, 0.36, 8).pop();
  for (const s of [-1, 1]) K.mat(0xffffff, 0.6).push().move(-0.1, 1.05, s * 0.925).rot(0, s > 0 ? 0 : Math.PI, 0).cell(0.95, 0.18, 'tag', 7).pop();
  return K.build(false);
}

// Bouche de geyser affleurante : couronne boulonnée, grille, brûleur central.
function ventGeometry() {
  const K = new Kit(), S = 28;
  K.push().rot(-Math.PI / 2, 0, 0);
  K.mat(...DARK).lathe([[3.55, 0.0], [3.35, 0.24], [2.75, 0.30], [2.62, 0.14], [2.5, -0.05]], S, { band: 'metal', wear: [0, 1, 1, 0, 0], shade: [0.7, 1, 1, 0.6, 0.3] });
  K.mat(...BURNT).disc(2.55, 0.02, S, { band: 'metal' });
  for (let k = 0; k < 16; k++) K.push().rot(0, 0, (k / 16) * 6.283).move(3.05, 0, 0.27).mat(...STEEL).rod(0.085, 0, 0.08, 6).pop();
  for (let k = -4; k <= 4; k++) K.push().move(k * 0.52, 0, 0.14).mat(...BURNT).box(0.09, 2 * Math.sqrt(2.55 ** 2 - (k * 0.52) ** 2), 0.12, 0.02, 'brushed').pop();
  K.mat(...BURNT).lathe([[0.95, 0.02], [0.9, 0.34], [0.62, 0.40], [0.5, 0.1]], S, { band: 'metal', wear: [0, 1, 1, 0], shade: [0.8, 1, 0.6, 0.15] });
  for (let k = 0; k < 4; k++) K.push().rot(0, 0, k * 1.5708 + 0.78).mat(...STEEL).tube([[0.8, 0, 0.2], [2.7, 0, 0.2]], 0.07, 8).pop();
  return K.build(false);
}

export class Hazards {
  constructor(scene, track, effects, audio) {
    this.scene = scene;
    this.track = track;
    this.effects = effects;
    this.audio = audio;
    this.jets = [];
    this.time = 0;
    this.meshes = [];
    this.fxScale = 1;
    effects.setTrack(track);
  }

  build() {
    const t = this.track;
    const rnd = mulberry32(77);
    for (const Z of t.flameZones) {
      const style = FLAME_STYLES[Z.color || t.theme.flames || 'fire'] || FLAME_STYLES.fire;
      for (let c = 0; c < Z.count; c++) {
        const i = (Z.i0 + Math.round(((c + 0.5) / Z.count) * Z.n)) % t.N;
        const e = t.width[i] / 2;
        const period = 3.4 + rnd() * 0.9;
        const offset = c * 1.05 + rnd() * 0.4; // décalage : vague de jets à traverser
        if (Z.kind === 'geyser') {
          // alternance gauche / droite : il reste toujours un couloir libre
          const lat = (c % 2 ? 1 : -1) * e * 0.45 + (rnd() - 0.5) * 2;
          this.jets.push({
            kind: 'geyser', i, lat, style, period, offset,
            x: t.px[i] + t.rx[i] * lat, y: t.py[i], z: t.pz[i] + t.rz[i] * lat,
            dx: 0, dy: 1, dz: 0, len: 18, radius: 3.2, state: 0,
          });
        } else {
          const side = c % 2 ? 1 : -1;
          const bl = side * (e + 0.7);
          this.jets.push({
            kind: 'side', i, side, style, period, offset,
            x: t.px[i] + t.rx[i] * bl, y: t.py[i] + 1.6, z: t.pz[i] + t.rz[i] * bl,
            dx: -side * t.rx[i], dy: 0, dz: -side * t.rz[i], len: e * 1.15, radius: 2.6, state: 0,
            // zone brûlée, en coordonnées latérales de la piste
            latMin: side > 0 ? e - e * 1.15 : -e, latMax: side > 0 ? e : -e + e * 1.15,
          });
        }
      }
    }
    if (!this.jets.length) return this;
    const sides = this.jets.filter((j) => j.kind === 'side');
    const vents = this.jets.filter((j) => j.kind === 'geyser');
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0), fwd = new THREE.Vector3(0, 0, 1), gi = {};
    const mk = (geo, list, glowGeo) => {
      if (!list.length) return;
      const a = new Float32Array(list.length * 4);
      const body = new THREE.InstancedMesh(geo, surfaceMaterial({ probe: false, instanceGI: true, clearcoat: 0 }), list.length);
      // couleurs au-delà de 1 : la bouche rayonne (halo du post-traitement)
      const glow = new THREE.InstancedMesh(glowGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), list.length);
      glow.instanceMatrix = body.instanceMatrix;
      list.forEach((j, k) => {
        // la buse latérale s'ouvre vers -X local : on fait tourner -X sur la direction du jet
        q.setFromAxisAngle(up, j.kind === 'side' ? Math.atan2(j.dz, -j.dx) : 0);
        p.set(j.x, j.kind === 'side' ? j.y - 1.6 : j.y, j.z);
        m.compose(p, q, s);
        body.setMatrixAt(k, m);
        glow.setColorAt(k, _col.set(j.style.idle));
        j.glowMesh = glow; j.glowIndex = k;
        bake.sample(j.x, j.y + 1, j.z, gi); a.set([gi.r, gi.g, gi.b, gi.sun], k * 4);
      });
      geo.setAttribute('aGI', new THREE.InstancedBufferAttribute(a, 4));
      body.castShadow = body.receiveShadow = true;
      this.scene.add(body, glow);
      this.meshes.push(body, glow);
    };
    mk(sideGeometry(), sides, new THREE.CylinderGeometry(0.40, 0.31, 0.02, 20).rotateZ(Math.PI / 2).translate(-0.80, 1.6, 0));
    mk(ventGeometry(), vents, new THREE.TorusGeometry(0.72, 0.09, 8, 28).rotateX(Math.PI / 2).translate(0, 0.40, 0));

    // volumes de flammes
    const J = this.flames = makeJets(this.jets.length);
    this.jets.forEach((j, k) => {
      const side = j.kind === 'side', o = side ? TIP - 0.15 : 0.3;
      _dir.set(j.dx, j.dy, j.dz);
      p.set(j.x, j.y, j.z).addScaledVector(_dir, o);
      J.mesh.setMatrixAt(k, m.compose(p, q.setFromUnitVectors(fwd, _dir), s));
      J.jet.setXYZW(k, -1e3, -1e3, j.len + 2.5 - o, j.radius * 1.2);
      _col.set(j.style.core); J.core.setXYZW(k, _col.r, _col.g, _col.b, side ? 1.6 : 0.3);
      _col.set(j.style.edge); J.edge.setXYZ(k, _col.r, _col.g, _col.b);
      j.k = k; j.acc = 0; j.light = null;
    });
    J.jet.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(J.mesh);
    this.meshes.push(J.mesh);
    return this;
  }

  stateAt(j, time) {
    const ph = (time + j.offset) % j.period;
    const fireStart = j.period - FIRE;
    if (ph >= fireStart) return 2;
    if (ph >= fireStart - WARN) return 1;
    return 0;
  }

  // Zones à éviter pour l'IA : jets qui seront actifs au moment où elle passera.
  dangerAhead(s, speed, out) {
    const t = this.track, L = t.length;
    for (const j of this.jets) {
      let ds = j.i * t.step - s;
      if (ds < -L / 2) ds += L;
      if (ds < -6 || ds > 170) continue;
      const tArrive = this.time + Math.max(0, ds) / Math.max(20, speed);
      const st = this.stateAt(j, tArrive);
      if (st === 0 && this.stateAt(j, tArrive + 0.4) === 0) continue;
      if (j.kind === 'geyser') out.push({ lat: j.lat, clear: j.radius + 4.5, ds });
      else out.push({ lat: (j.latMin + j.latMax) / 2, clear: (j.latMax - j.latMin) / 2 + 4, ds });
    }
    return out;
  }

  // Changement d'état d'un jet : dates lues par le shader, lumière dynamique
  ignite(j, on) {
    const A = this.flames.jet;
    if (on) A.setX(j.k, G.uTime.value), A.setY(j.k, 1e6); else A.setY(j.k, G.uTime.value);
    A.needsUpdate = true;
    if (on && !j.light && T.dynLights) {
      j.light = dynLights.add(j.style.glow, 0, 34);
      j.light.pos.set(j.x + j.dx * j.len * 0.45, j.y + (j.dy ? 6 : 0.6), j.z + j.dz * j.len * 0.45);
    } else if (!on && j.light) { dynLights.remove(j.light); j.light = null; }
  }

  update(dt, race, camPos) {
    if (!this.jets.length) return;
    this.time += dt;
    const fx = this.effects;
    for (const r of race.racers) r.flameCd = Math.max(0, (r.flameCd || 0) - dt);
    for (const j of this.jets) {
      const st = this.stateAt(j, this.time);
      const near = (j.x - camPos.x) ** 2 + (j.z - camPos.z) ** 2 < 450 * 450;
      if (st !== j.state) {
        if (st === 2 && near && race.player.pos.distanceTo(_pos.set(j.x, j.y, j.z)) < 300) this.audio.flameBurst(_pos);
        if (st === 2 || j.state === 2) this.ignite(j, st === 2);
        j.state = st;
        j.acc = 0;
      }
      if (!near) continue;
      // lueur de la bouche
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 31 + j.offset);
      if (st === 2) _col.set(j.style.core).multiplyScalar(5);
      else if (st === 1) _col.set(j.style.glow).multiplyScalar(0.6 + 3 * pulse);
      else _col.set(j.style.idle).multiplyScalar(0.8);
      j.glowMesh.setColorAt(j.glowIndex, _col);
      j.glowMesh.instanceColor.needsUpdate = true;
      const o = j.kind === 'geyser' ? 0.5 : TIP;
      _dir.set(j.dx, j.dy, j.dz);
      _pos.set(j.x, j.y, j.z).addScaledVector(_dir, o);
      if (st) j.acc += dt * this.fxScale * (st === 2 ? 26 : 14);
      while (j.acc >= 1) {
        j.acc--;
        if (st === 2) fx.flameJet(_pos, _dir, j.len, j.style, 3, 1); else fx.pilot(_pos, _dir, j.style);
      }
      if (st === 2) {
        if (j.light) j.light.intensity = 34 * (0.8 + 0.3 * pulse);
        // glisseurs touchés
        for (const r of race.racers) {
          if (r.destroyed || r.flameCd > 0) continue;
          for (const c of r.collisionCircles()) {
            let hit = false;
            if (j.kind === 'geyser') {
              hit = (c.x - j.x) ** 2 + (c.z - j.z) ** 2 < (j.radius + c.r) ** 2;
            } else {
              const ax = c.x - j.x, az = c.z - j.z;
              const along = ax * j.dx + az * j.dz;
              if (along > -1 && along < j.len) {
                const px = ax - j.dx * along, pz = az - j.dz * along;
                hit = px * px + pz * pz < (j.radius + c.r) ** 2;
              }
            }
            if (hit) { race.onFlame(r, j); r.flameCd = 0.55; break; }
          }
        }
      }
    }
  }

  dispose() {
    for (const j of this.jets) if (j.light) dynLights.remove(j.light);
    for (const m of this.meshes) {
      this.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
      m.dispose();
    }
    this.meshes = [];
    this.jets = [];
  }
}
