// Pillards embusqués sur les crêtes des canyons, qui tirent des traits laser sur les glisseurs.
// Logique de jeu ici ; modèle, animation par shader et traits de tir dans js/gfx/fx/raiderMesh.js.
import * as THREE from 'three';
import { raiderGeometry, raiderMaterial, makeBolts } from './gfx/fx/raiderMesh.js';
import { dynLights } from './gfx/lights.js';
import { bake } from './gfx/bake.js';
import { G } from './gfx/shared.js';
import { T } from './gfx/tier.js';
import { clamp, mulberry32, wrapAngle } from './util.js';

const BOLT_SPEED = 290;
const MAX_BOLTS = 90;
const SHOWN = 14;            // postes dessinés à la fois (les plus proches)

export class Raiders {
  constructor(scene, track, effects, audio) {
    this.scene = scene;
    this.track = track;
    this.effects = effects;
    this.audio = audio;
    this.list = [];
    this.bolts = [];
    this.active = true;
    this.rate = 1;
    this.cooldownMul = 1;
    this.spread = 1;
    this.cands = [];
    this.sortT = 0;
    effects.setTrack(track);
  }

  build() {
    const t = this.track;
    const rnd = mulberry32(2024);
    let i = 0;
    while (i < t.N) {
      if (t.wallH[i] < 24) { i++; continue; }
      const side = rnd() < 0.5 ? -1 : 1;
      const prof = t.wallProfile(i, side);
      const rim = prof[6], pl = prof[7];
      const lo = rim[0] + 1.6;
      const f = clamp((lo - rim[0]) / (pl[0] - rim[0]), 0, 1);
      const h = rim[1] + (pl[1] - rim[1]) * f;
      const e = t.width[i] / 2;
      const lat = side * (e + lo);
      const pos = new THREE.Vector3(t.px[i] + t.rx[i] * lat, t.py[i] + h, t.pz[i] + t.rz[i] * lat);
      const yaw = Math.atan2(t.rx[i] * side, t.rz[i] * side); // regarde vers la piste par défaut
      const gi = bake.sample(pos.x, pos.y + 2, pos.z, {});
      this.list.push({
        pos, index: i, side, yaw, base: yaw,
        cd: 1 + rnd() * 3,
        muzzle: new THREE.Vector3(),
        gi: [gi.r, gi.g, gi.b, gi.sun], d: 0, slot: -1,
        aim: [0, 0, -10, -0.35], act: [-10, 1, 1, -10],     // voir raiderMesh.js
      });
      i += Math.round((95 + rnd() * 90) / t.step);
    }

    this.name = t.theme.raiders.name || 'PILLARD';
    const n = Math.min(SHOWN, Math.max(1, this.list.length)), geo = raiderGeometry(t.theme.raiders);
    const dyn = (k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(k, a); return a; };
    this.aAim = dyn('iAim'); this.aAct = dyn('iAct'); this.aGI = dyn('aGI');
    this.mesh = new THREE.InstancedMesh(geo, raiderMaterial(), n);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.scene.add(this.mesh);
    this.order = this.list.slice();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3(1, 1, 1);
    this._up = new THREE.Vector3(0, 1, 0);

    this.traces = makeBolts(MAX_BOLTS);
    this.scene.add(this.traces.mesh);
    for (let k = 0; k < MAX_BOLTS; k++) this.bolts.push({ alive: false, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, floor: 0, near: false });
    return this;
  }

  // Attribue les instances aux postes les plus proches (quelques fois par seconde).
  arrange(p) {
    const R = 620 * Math.max(0.6, T.lodBias);
    for (const r of this.list) { r.d = r.pos.distanceToSquared(p); r.slot = -1; }
    this.order.sort(BY_DISTANCE);
    let n = 0;
    for (const r of this.order) {
      if (n >= this.mesh.instanceMatrix.count || r.d > R * R) break;
      r.slot = n;
      this._q.setFromAxisAngle(this._up, r.base);
      this.mesh.setMatrixAt(n, this._m.compose(r.pos, this._q, this._s));
      this.aAim.array.set(r.aim, n * 4); this.aAct.array.set(r.act, n * 4); this.aGI.array.set(r.gi, n * 4);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = this.aAim.needsUpdate = this.aAct.needsUpdate = this.aGI.needsUpdate = true;
  }

  write(r) {
    if (r.slot < 0) return;
    this.aAim.array.set(r.aim, r.slot * 4); this.aAct.array.set(r.act, r.slot * 4);
    this.aAim.needsUpdate = this.aAct.needsUpdate = true;
  }

  // Machine à états : à couvert (1) <-> debout en visée (0). Le fondu est fait par le shader à partir de la date.
  cover(r, v) {
    if (r.act[2] === v) return;
    r.act[1] = r.act[2]; r.act[2] = v; r.act[3] = G.uTime.value;
    this.write(r);
  }

  // Pointe l'arme vers une cible en mouvement (suivi avant le tir)
  follow(r, o) {
    const dx = o.pos.x + o.vel.x * 0.4 - r.pos.x, dy = o.pos.y - r.pos.y - 3.7, dz = o.pos.z + o.vel.z * 0.4 - r.pos.z;
    this.aimAt(r, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
    this.write(r);
  }

  // Oriente l'arme : lacet relatif au poste, site
  aimAt(r, yaw, site) {
    const a = r.aim, t = G.uTime.value, k = clamp((t - a[2]) / 0.30, 0, 1), now = a[0] + (a[1] - a[0]) * k * k * (3 - 2 * k);
    a[0] = now; a[1] = now + wrapAngle(yaw - r.base - now); a[2] = t; a[3] = site;
  }

  dispose() {
    for (const m of [this.mesh, this.traces && this.traces.mesh]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
    if (this.mesh) this.mesh.dispose();
    this.list = [];
    this.bolts = [];
  }

  configure(raiderCfg, diff) {
    this.active = raiderCfg.active;
    this.rate = raiderCfg.rate;
    this.cooldownMul = diff.raiderCooldown;
    this.spread = diff.raiderSpread;
    this.mesh.visible = this.active;
  }

  reset() {
    for (const b of this.bolts) b.alive = false;
    this.traces.mesh.geometry.instanceCount = 0;
    for (const r of this.list) { r.cd = 1 + Math.random() * 3; r.act[1] = r.act[2] = 1; r.act[0] = r.act[3] = -10; }
    this.sortT = 0;
  }

  fire(r, target) {
    const b = this.bolts.find(FREE);
    if (!b) return;
    // le pillard se tourne vers sa cible
    const dx = target.pos.x - r.pos.x, dz = target.pos.z - r.pos.z;
    r.yaw = Math.atan2(-dx, -dz);
    const fx = -Math.sin(r.yaw), fz = -Math.cos(r.yaw);
    r.muzzle.set(r.pos.x + fx * 4.4 + Math.cos(r.yaw) * 0.85, r.pos.y + 3.7, r.pos.z + fz * 4.4 - Math.sin(r.yaw) * 0.85);
    // visée avec anticipation + imprécision
    const dist = r.muzzle.distanceTo(target.pos);
    const tFlight = dist / BOLT_SPEED;
    const err = (2.5 + dist * 0.03) * this.spread * (target.isPlayer ? 1 : 1.4);
    AIM.set(
      target.pos.x + target.vel.x * tFlight + (Math.random() - 0.5) * 2 * err,
      target.pos.y + (Math.random() - 0.5) * err * 0.6,
      target.pos.z + target.vel.z * tFlight + (Math.random() - 0.5) * 2 * err
    );
    b.alive = true;
    b.pos.copy(r.muzzle);
    b.prev.copy(r.muzzle);
    b.vel.subVectors(AIM, r.muzzle).normalize();
    this.aimAt(r, r.yaw, Math.asin(b.vel.y));
    r.aim[0] = r.aim[1]; r.aim[2] -= 1;                   // déjà en joue : le canon est dans l'axe au départ du trait
    r.act[0] = G.uTime.value;
    this.cover(r, 0);
    this.write(r);
    this.effects.muzzle(r.muzzle, b.vel, 0xff5a30);
    b.vel.multiplyScalar(BOLT_SPEED);
    b.life = 2.2;
    b.floor = target.groundY - 0.2;
    b.near = false;
    this.audio.laser(r.muzzle);
  }

  update(dt, race) {
    const racers = race.racers;
    this.sortT -= dt;
    if (this.active && this.sortT <= 0) { this.sortT = 0.3; this.arrange(race.player.pos); }
    if (this.active && race.state === 'race') {
      for (const r of this.list) {
        r.cd -= dt;
        // il se lève et suit la course avant de tirer, puis replonge derrière son bouclier
        if (r.slot >= 0) this.cover(r, r.cd < 1.0 && r.d < 360 * 360 ? 0 : G.uTime.value - r.act[0] < 0.55 ? 0 : 1);
        if (r.act[2] === 0 && r.cd > 0.12 && r.cd < 1.0 && G.uTime.value - r.aim[2] > 0.26) this.follow(r, race.player);
        if (r.cd > 0) continue;
        const cands = this.cands;
        cands.length = 0;
        let playerCand = null;
        for (const o of racers) {
          if (o.destroyed || o.finished) continue;
          const dx = o.pos.x - r.pos.x, dy = o.pos.y - r.pos.y, dz = o.pos.z - r.pos.z;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < 45 || d > 320) continue;
          const approaching = -(dx * o.vel.x + dz * o.vel.z) > 0;
          if (!approaching && d > 110) continue;
          cands.push(o);
          if (o.isPlayer) playerCand = o;
        }
        if (!cands.length) { r.cd = 0.4; continue; }
        const target = playerCand && Math.random() < 0.72 ? playerCand : cands[Math.floor(Math.random() * cands.length)];
        this.fire(r, target);
        r.cd = (1.5 + Math.random() * 1.9) * this.cooldownMul / Math.max(0.1, this.rate);
      }
    }

    // déplacement et collisions des traits
    const player = race.player, buf = this.traces.buf, A = buf.array;
    let n = 0;
    for (const b of this.bolts) {
      if (!b.alive) continue;
      b.prev.copy(b.pos);
      b.pos.addScaledVector(b.vel, dt);
      b.life -= dt;
      let dead = b.life <= 0;
      if (!dead) {
        for (const o of racers) {
          if (o.destroyed) continue;
          const dx0 = o.pos.x - b.pos.x, dz0 = o.pos.z - b.pos.z;
          if (dx0 * dx0 + dz0 * dz0 > 400) continue;
          for (const c of o.collisionCircles()) {
            if (segSphere(b.prev, b.pos, c.x, o.pos.y, c.z, c.r + 0.35)) {
              race.onLaserHit(o, b.pos.clone(), b.vel);
              dead = true;
              break;
            }
          }
          if (dead) break;
        }
      }
      if (!dead && b.pos.y < b.floor) {
        b.pos.y = b.floor + 0.2;
        this.effects.impactDust(b.pos);
        this.effects.sparks(b.pos, null, 8, 18);
        if (T.dynLights) dynLights.flash(b.pos, 0xff5a30, 14, 14, 0.12);
        if (player && b.pos.distanceTo(player.pos) < 60) this.audio.boltImpact(b.pos);
        dead = true;
      }
      // frôlement : sifflement près du joueur
      if (!dead && !b.near && player && b.pos.distanceToSquared(player.pos) < 100) {
        b.near = true;
        this.audio.nearMiss(b.pos);
      }
      if (dead) { b.alive = false; continue; }
      const o = n * 6, k = 1 / BOLT_SPEED;
      A[o] = b.pos.x; A[o + 1] = b.pos.y; A[o + 2] = b.pos.z;
      A[o + 3] = b.vel.x * k; A[o + 4] = b.vel.y * k; A[o + 5] = b.vel.z * k;
      n++;
    }
    this.traces.mesh.geometry.instanceCount = n;
    this.traces.mesh.visible = n > 0;
    if (n) buf.needsUpdate = true;
  }
}

const AIM = new THREE.Vector3();
const FREE = (b) => !b.alive;
const BY_DISTANCE = (a, b) => a.d - b.d;

function segSphere(a, b, cx, cy, cz, r) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const acx = cx - a.x, acy = cy - a.y, acz = cz - a.z;
  const ab2 = abx * abx + aby * aby + abz * abz || 1e-6;
  const t = clamp((acx * abx + acy * aby + acz * abz) / ab2, 0, 1);
  const px = a.x + abx * t - cx, py = a.y + aby * t - cy, pz = a.z + abz * t - cz;
  return px * px + py * py + pz * pz < r * r;
}
