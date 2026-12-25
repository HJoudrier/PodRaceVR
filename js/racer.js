// Concurrents : le joueur (physique libre) et les pilotes IA (pilotage dans le repère de la piste).
import * as THREE from 'three';
import { physicsFromStats } from './config.js';
import { DamageSystem } from './damage.js';
import { buildPod, animatePod, ENGINE_Z, COCKPIT_Z } from './podModel.js';
import { clamp, lerp, damp, wrapAngle } from './util.js';
import { rivalLine } from './career/duel.js';
import { spring, springTo, springReset } from './feel/curves.js';
import { placeSpatial, spatialPlayer, spatialAI, spatialAutopilot } from './spatial/drive.js';

const HOVER = 1.7;
// Suspension antigravité : pulsation et amortissement du coussin (un seul rebond), garde au sol minimale.
const SUSP_W = 13, SUSP_Z = 0.72, MIN_CLEAR = 0.8;
const GRAVITY = 30;
// Part de la rotation du nez que la trajectoire ne suit pas tout de suite (glisse) ; plus forte au freinage.
const SLIP = 0.14, SLIP_BRAKE = 0.25;
// Aspiration : petit gain, identique pour le joueur et les IA.
const DRAFT_SPEED = 0.025, DRAFT_ACCEL = 0.08;
// Fenêtre (s) après la lèvre d'un tremplin pendant laquelle un saut un peu trop lent est encore rattrapé.
const COYOTE = 0.25, COYOTE_VY = 4;
const X_AXIS = new THREE.Vector3(1, 0, 0), _tilt = new THREE.Quaternion();
export const FRONT_R = 2.7;
export const REAR_R = 1.3;

export class Racer {
  // Carrière : id du pilote, rival = { grudges, ram, block } (IA), build = { phys, zones, cooling } (glisseur de l'atelier)
  constructor({ name, pod, stats, isPlayer, settings, aiSkill = 1, id = null, rival = null, build = null }) {
    this.name = name;
    this.id = id;
    this.rival = rival;
    this.podDef = pod;
    this.stats = stats;
    this.isPlayer = isPlayer;
    this.phys = build ? build.phys : physicsFromStats(stats);
    this.damage = new DamageSystem(this.phys.armor, settings.breakdownRate, build || {});
    this.model = buildPod(pod.look, { player: isPlayer });
    this.aiSkill = aiSkill;

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.speed = 0;            // vitesse vers l'avant (m/s)
    this.bank = 0;
    this.throttle = 0; this.brake = 0; this.steer = 0; this.boost = false;
    this.leverL = 0; this.leverR = 0;
    this.nose = 0;             // braquage réellement obtenu, en retard sur la commande quand le glisseur est lourd

    // repère piste
    this.hint = -1;
    this.trackS = 0;
    this.lateral = 0;
    this.distance = 0;         // distance totale parcourue le long de la piste (tours inclus)
    this.maxLapIndex = 0;
    this.lapStart = 0;
    this.lapTimes = [];
    this.bestLap = Infinity;
    this.finished = false;
    this.finishTime = Infinity;
    this.place = 0;

    this.offTrack = false;
    this.scraping = 0;
    this.wrongWayTime = 0;
    this.destroyed = false;
    this.respawnTimer = 0;
    this.hitCooldown = 0;
    this.groundY = 0;
    this.vy = 0;               // vitesse verticale (sauts)
    this.airborne = false;
    this.airTime = 0;
    this.slope = 0;            // pente du sol dans le sens de la marche
    this.spin = 0;             // rotation parasite après un choc (rad/s)
    this.draft = 0;            // aspiration derrière un adversaire (0..1), calculée par Race
    this.surface = 'sand';     // revêtement survolé, mis à jour par Race (joueur)

    // attitude visuelle : ressorts par image, sans effet sur la trajectoire
    this.bankS = spring();
    this.pitchS = spring();
    this.heaveS = spring();    // enfoncement à la réception (IA, dont l'altitude est imposée)
    this.lagYaw = spring();    // les réacteurs suivent la nacelle avec retard et dépassement
    this.lagPitch = spring();
    this._yaw0 = 0; this._speed0 = 0; this._acc = 0; this._air0 = false;
    this._circles = [{ x: 0, z: 0, r: FRONT_R }, { x: 0, z: 0, r: REAR_R }];
    this._obs = [];

    // IA
    this.ai = {
      lat: 0, latVel: 0, targetLat: 0, offset: (Math.random() - 0.5) * 8,
      repairTimer: 0, mistakeTimer: 3 + Math.random() * 5, mistake: 0,
    };
  }

  forward(out = new THREE.Vector3()) { return this.fwd ? out.copy(this.fwd) : out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  right(out = new THREE.Vector3()) { return this.rgt ? out.copy(this.rgt) : out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); }

  // centres des deux cercles de collision (avant : réacteurs, arrière : cockpit)
  collisionCircles() {
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const c = this._circles;
    c[0].x = this.pos.x - fx * ENGINE_Z; c[0].z = this.pos.z - fz * ENGINE_Z;
    c[1].x = this.pos.x - fx * COCKPIT_Z; c[1].z = this.pos.z - fz * COCKPIT_Z;
    return c;
  }

  // Choc : fait basculer la caisse et les réacteurs. side : côté touché (-1 / 1), k : force 0..1.
  jolt(side, k) {
    this.bankS.v += side * k * 3.2;
    this.lagYaw.v += side * k * 1.6;
    this.pitchS.v -= k * 0.7;
  }

  placeOnTrack(track, s, lat, speed = 0) {
    if (track.spatial) { placeSpatial(this, track, s, lat, speed); return; }
    const p = track.sample(s, lat);
    this.pos.set(p.x, p.y + HOVER, p.z);
    this.yaw = Math.atan2(-p.tx, -p.tz);
    this.vel.set(0, 0, 0);
    this.speed = 0;
    this.vy = 0;
    this.airborne = false;
    this.spin = 0;
    this.slope = 0;
    this.draft = 0;
    this.bank = 0;
    for (const k of [this.bankS, this.pitchS, this.heaveS, this.lagYaw, this.lagPitch]) springReset(k);
    this._yaw0 = this.yaw; this._speed0 = 0; this._acc = 0; this._air0 = false;
    this.hint = p.index;
    this.trackS = track.wrapS(s);
    this.lateral = lat;
    this.ai.lat = lat;
    this.ai.latVel = 0;
    this.groundY = p.y;
  }

  // ------------------------------------------------------------------ joueur : physique libre
  updatePlayerPhysics(dt, input, track, ctx) {
    if (track.spatial) { spatialPlayer(this, dt, input, track, ctx); return; }
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const d = this.drive(dt, input, this.vel.x * fx + this.vel.z * fz, this.vel.x * rx + this.vel.z * rz, track.curv[this.hint]);
    const vF = d.vF, vR = d.vR, yawRate = d.yawRate;
    this.yaw += d.turn;
    const nfx = -Math.sin(this.yaw), nfz = -Math.cos(this.yaw);
    const nrx = Math.cos(this.yaw), nrz = -Math.sin(this.yaw);
    this.vel.set(nfx * vF + nrx * vR, 0, nfz * vF + nrz * vR);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.speed = vF;

    this.resolveTrack(dt, track, ctx);

    // inclinaison dans les virages (ressort : léger dépassement en sortie de courbe)
    this.bank = clamp(springTo(this.bankS, clamp(-yawRate * 0.42 - vR * 0.004, -0.6, 0.6), 8.5, 0.72, dt), -0.75, 0.75);
  }

  // Forces du glisseur dans son propre repère, pendant dt : poussée, frein, direction, glisse et adhérence latérale.
  // vF, vR : vitesses vers l'avant et vers la droite ; curv : courbure de la piste (suivie en vol) ; push : gain de vitesse de pointe.
  // Renvoie { vF, vR, turn (rotation du nez), yawRate }.
  drive(dt, input, vF, vR, curv, push = 1) {
    const f = this.damage.factors();
    const ph = this.phys;
    const repairing = input.repair;
    this.boost = !!input.boost && !repairing && f.canBoost && input.throttle > 0.2;
    const throttle = input.throttle * (repairing ? 0.7 : 1);
    this.throttle = throttle;
    this.brake = input.brake;
    this.leverL = input.leverL ?? throttle;
    this.leverR = input.leverR ?? throttle;

    const offF = this.offTrack ? 0.72 : 1;
    const vmax = ph.maxSpeed * f.topSpeed * (this.boost ? 1.13 : 1) * offF * (1 + DRAFT_SPEED * this.draft) * push;
    const acc = ph.accel * f.thrust * (this.boost ? 1.3 : 1) * (1 + DRAFT_ACCEL * this.draft);

    let a = 0;
    if (throttle > 0 && vF >= -1) a += acc * throttle * Math.max(0, 1 - (vF / vmax) * (vF / vmax));
    if (vF > vmax) a -= (vF - vmax) * 1.2;
    a -= 0.06 * vF * (1 - throttle) * (ph.coast ?? 1); // traînée
    if (this.offTrack) a -= 0.25 * vF;            // sable
    if (input.brake > 0) {
      if (vF > 1) a -= ph.brake * input.brake;
      else if (vF > -18) a -= 14 * input.brake;   // petite marche arrière
    }
    if (vF < 0 && input.brake <= 0) a += Math.min(-vF * 2, 10) * 1;
    vF += a * dt;

    // direction
    const sp = Math.abs(vF);
    this.nose = ph.steerLag > 0 ? damp(this.nose, input.steer, 1 / ph.steerLag, dt) : input.steer;
    const steerIn = clamp(this.nose * f.steer + f.steerBias + f.imbalance * 0.3, -1.4, 1.4);
    let yawRate = ph.turnRate * steerIn * clamp(sp / 25, 0, 1) * (1 - 0.32 * clamp(sp / 230, 0, 1));
    if (this.airborne) {
      yawRate *= 0.35; // peu de contrôle en l'air...
      // ...mais les répulseurs « accrochent » la piste : le pod suit sa courbure pendant le vol
      yawRate -= curv * vF;
    }
    if (input.brake > 0.1 && sp > 30) yawRate *= 1 + 0.35 * input.brake; // freinage aérodynamique
    if (vF < 0) yawRate = -yawRate;
    this.spin *= Math.exp(-5 * dt);
    const turn = (this.spin - yawRate) * dt;
    this.steer = damp(this.steer, input.steer, 14, dt);

    // glisse : le nez tourne tout de suite, la trajectoire le rejoint avec l'adhérence
    if (!this.airborne) {
      const th = yawRate * dt * (SLIP + SLIP_BRAKE * input.brake);
      const c = Math.cos(th), sn = Math.sin(th);
      const nF = vF * c + vR * sn;
      vR = vR * c - vF * sn;
      vF = nF;
    }

    // adhérence latérale (dérapage contrôlé)
    const grip = ph.grip * (this.offTrack ? 0.6 : 1) * (0.6 + 0.4 * f.steer);
    vR *= Math.exp(-grip * dt);
    const o = this._drive || (this._drive = {});
    o.vF = vF; o.vR = vR; o.turn = turn; o.yawRate = yawRate;
    return o;
  }

  // Projection sur la piste, hauteur, murs du canyon, limites du désert.
  resolveTrack(dt, track, ctx) {
    const q = track.query(this.pos.x, this.pos.z, this.hint, this._q || (this._q = {}));
    this.hint = q.index;
    const e = q.width / 2;
    this.scraping = Math.max(0, this.scraping - dt * 4);

    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    // décalage latéral des points avant (réacteurs) et arrière (cockpit)
    const dF = -ENGINE_Z, dR = -COCKPIT_Z;
    const latF = q.lateral + (fx * q.rx + fz * q.rz) * dF;
    const latR = q.lateral + (fx * q.rx + fz * q.rz) * dR;
    let hardLimit, wall;
    if (q.hard) { hardLimit = e + 0.4; wall = true; }
    else { hardLimit = e + 72; wall = false; }

    let moved = 0;
    for (let k = 0; k < 3; k++) {
      const lat = k === 0 ? latF : k === 1 ? latR : q.lateral;
      const r = k === 0 ? FRONT_R : k === 1 ? REAR_R : 2.2;
      let over = Math.abs(lat) + r - hardLimit;
      if (over > 0) {
        const sgn = Math.sign(lat);
        // très loin dehors (entrée d'un canyon en venant du désert) : ne pas ramener trois fois, sinon il repart de l'autre côté à l'infini
        if (over > 8) { over = Math.max(0, over - moved); moved += over; }
        this.pos.x -= q.rx * sgn * over;
        this.pos.z -= q.rz * sgn * over;
        const vn = (this.vel.x * q.rx + this.vel.z * q.rz) * sgn;
        if (vn > 0) {
          this.vel.x -= q.rx * sgn * vn * 1.35;
          this.vel.z -= q.rz * sgn * vn * 1.35;
          const loss = clamp(vn / 120, 0.02, 0.45);
          this.vel.multiplyScalar(1 - loss);
          // rotation vers la direction de la piste
          const trackYaw = Math.atan2(-q.tx, -q.tz);
          const dy = wrapAngle(trackYaw - this.yaw);
          const travelling = Math.abs(dy) < Math.PI / 2 ? trackYaw : trackYaw + Math.PI;
          this.yaw += wrapAngle(travelling - this.yaw) * clamp(vn / 80, 0.05, 0.4);
          if (this.hitCooldown <= 0 && vn > 6) {
            const dmg = vn * (wall ? 0.55 : 0.35);
            ctx.onImpact(this, dmg, sgn, wall ? 'wall' : 'rocks', lat);
            this.hitCooldown = 0.25;
          }
        }
        // frottement continu contre la paroi
        this.scraping = 1;
        const spd = Math.abs(this.speed);
        if (spd > 20) {
          this.damage.applyHit(spd * 0.012 * dt, sgn, 'wall', ctx.time);
          ctx.onScrape(this, sgn, lat);
        }
      }
    }

    // sortie de piste (sable)
    this.offTrack = !wall && Math.abs(q.lateral) > e + 3;

    // obstacles (piliers d'arches, rochers)
    for (const ob of track.obstacles) {
      let ds = Math.abs(ob.s - q.s);
      ds = Math.min(ds, track.length - ds);
      if (ds > 30) continue;
      for (const c of this.collisionCircles()) {
        const dx = c.x - ob.x, dz = c.z - ob.z;
        const d = Math.hypot(dx, dz);
        const minD = c.r + ob.r;
        if (d < minD && d > 1e-3) {
          const nx = dx / d, nz = dz / d;
          this.pos.x += nx * (minD - d);
          this.pos.z += nz * (minD - d);
          const vn = -(this.vel.x * nx + this.vel.z * nz);
          if (vn > 0) {
            this.vel.x += nx * vn * 1.4;
            this.vel.z += nz * vn * 1.4;
            this.vel.multiplyScalar(0.55);
            if (this.hitCooldown <= 0) {
              const side = Math.sign((ob.x - this.pos.x) * Math.cos(this.yaw) + (ob.z - this.pos.z) * -Math.sin(this.yaw)) || 1;
              ctx.onImpact(this, vn * 0.42 + 5, side, 'obstacle', null, ob);
              this.hitCooldown = 0.4;
            }
          }
        }
      }
    }

    // hauteur : piste, bas-côtés, sable — ou le vide au-dessus du trou d'un saut
    let gy;
    if (q.gap) gy = track.underY(q.index);
    else {
      gy = q.y;
      const al = Math.abs(q.lateral);
      if (al > e) gy -= Math.min(1.2, (al - e) * 0.11);
    }
    this.groundY = gy;
    const target = gy + HOVER + Math.sin(ctx.time * 2.1 + this.name.length) * 0.08;
    // vitesse verticale du sol sous le pod : la suspension suit une rampe sans traîner derrière
    const i1 = (q.index + 1) % track.N;
    const along = this.vel.x * q.tx + this.vel.z * q.tz;
    const grade = q.gap ? 0 : (track.py[i1] - track.py[q.index]) / track.step;
    this.slope = grade * (fx * q.tx + fz * q.tz);
    if (this.airborne) {
      // vol balistique (gravité renforcée : les pods « plaquent » vite au sol)
      this.airTime += dt;
      const J = track.jumps[track.jumpOf[q.index]];
      if (J && q.gap && this.airTime < COYOTE) this.saveJump(track, J, q.s, along);
      this.vy -= GRAVITY * dt;
      this.pos.y += this.vy * dt;
      if (q.gap) {
        const landY = J ? track.py[J.land] + HOVER : gy + HOVER;
        if (this.pos.y < landY - 5) { ctx.onFall(this, J); return; }
      } else if (this.pos.y <= target) {
        if (target - this.pos.y > 3.5 && J) { ctx.onFall(this, J); return; } // percute le bord de la réception
        if (this.vy < -15) ctx.onLand(this, -this.vy);
        // le coussin encaisse la chute : la caisse s'enfonce puis remonte
        this.pos.y = Math.max(this.pos.y, gy + MIN_CLEAR);
        this.vy = Math.max(this.vy, -12);
        this.airborne = false;
      }
    } else if (target < this.pos.y - 2.2) {
      // le sol se dérobe (bout du tremplin) : envol avec la vitesse verticale acquise sur la rampe
      this.airborne = true;
      this.airTime = 0;
      this.vy = clamp(this.vy, -4, 12);
    } else {
      const w2 = SUSP_W * SUSP_W, c = 2 * SUSP_Z * SUSP_W;
      this.vy = (this.vy + dt * (w2 * (target - this.pos.y) + c * grade * along)) / (1 + c * dt + w2 * dt * dt);
      this.pos.y += this.vy * dt;
      if (this.pos.y < gy + MIN_CLEAR) { this.pos.y = gy + MIN_CLEAR; this.vy = Math.max(this.vy, 0); }
    }

    // progression le long de la piste
    this.advanceDistance(q.s, track);
    this.lateral = q.lateral;
    // sens interdit
    const dot = fx * q.tx + fz * q.tz;
    if (dot < -0.35 && this.speed > 8) this.wrongWayTime += dt; else this.wrongWayTime = Math.max(0, this.wrongWayTime - dt * 2);
    this.hitCooldown -= dt;
  }

  // Tolérance au bord des sauts : s'il ne manque qu'un peu d'élan pour atteindre la réception, on le donne.
  saveJump(track, J, s, along) {
    let d = J.land * track.step - s;
    if (d < 0) d += track.length;
    const T = d / Math.max(12, along);
    const need = (track.py[J.land] + HOVER - 2.5 - this.pos.y) / T + 0.5 * GRAVITY * T;
    if (need > this.vy && need - this.vy < COYOTE_VY) this.vy = need;
  }

  advanceDistance(s, track) {
    let ds = s - this.trackS;
    const L = track.length;
    if (ds < -L / 2) ds += L;
    if (ds > L / 2) ds -= L;
    this.distance += ds;
    this.trackS = s;
  }

  // Planification commune (IA et pilote automatique) : vitesse cible selon les virages à venir,
  // trajectoire latérale (corde des virages, évitement des obstacles et des autres pods).
  planLine(track, race, s, lat, skill, repairing) {
    const ai = this.ai;
    const ph = this.phys;
    const f = this.damage.factors();
    const L = track.length;
    let vmax = ph.maxSpeed * f.topSpeed * skill * (1 + DRAFT_SPEED * this.draft);
    if (repairing) vmax *= 0.72;
    const aLat = ph.latAccel * skill * (0.6 + 0.4 * f.steer);
    const brake = ph.brake * 0.85;
    let vt = vmax;
    for (const d of [8, 20, 35, 55, 80, 110, 145, 190, 240, 300, 370]) {
      const k = Math.abs(track.curvAt(s + d)) + 1e-5;
      const vc = Math.sqrt(aLat / k);
      const allowed = Math.sqrt(vc * vc + 2 * brake * d);
      if (allowed < vt) vt = allowed;
    }
    const here = track.sample(s, 0, this._plan || (this._plan = {}));
    const e = here.width / 2;
    const wrap = track.spatial ? track.wrapAt(here.index) : 0; // tube : lat se répète, il n'y a pas de bord
    const lim = wrap ? 1e4 : e - FRONT_R - 0.8;
    const near = (l) => (wrap ? lat + track.wrapLat(l - lat, wrap) : l);
    const kAhead = track.curvAt(s + 60);
    let target = -Math.sign(kAhead) * clamp(Math.abs(kAhead) * 260, 0, 1) * (e - 6) + ai.offset + (ai.mistake || 0);
    // dans un tube, chacun sa paroi : la trajectoire serpente lentement autour de l'axe
    if (wrap) target = near((ai.offset * 0.11 + 0.16 * Math.sin(s / 330 + ai.offset)) * wrap);

    // autres concurrents : dépasser par le côté le plus libre, sinon ne pas leur rentrer dedans
    if (race) {
      for (const o of race.racers) {
        if (o === this || o.destroyed) continue;
        let ds = (o.distance - this.distance) % L;
        if (ds > L / 2) ds -= L;
        if (ds < -L / 2) ds += L;
        if (ds <= 0 || ds > 130) continue;
        const olat = near(o.lateral);
        if (ds < 50 && Math.abs(olat - target) < 6.5) {
          const pl = olat - 7.5, pr = olat + 7.5;
          const okL = pl > -lim, okR = pr < lim;
          if (okL && (!okR || Math.abs(lat - pl) < Math.abs(lat - pr))) target = pl;
          else if (okR) target = pr;
        }
        // freinage anticipé derrière un pod plus lent (on garde ~17 m entre les centres)
        if (Math.abs(olat - lat) < 6.5) {
          const os = Math.max(0, o.speed);
          vt = Math.min(vt, Math.sqrt(os * os + 2 * brake * Math.max(0, ds - 17)));
        }
      }
    }
    if (this.rival && race && race.career) target = rivalLine(this, race, target, lim);
    // piliers d'arches et rochers (prioritaires sur tout le reste) : on choisit la trajectoire libre
    // la plus proche de la trajectoire souhaitée, en tenant compte de tous les obstacles à venir
    const obsIn = this._obsIn || (this._obsIn = []);
    obsIn.length = 0;
    for (const ob of track.obstacles) {
      let ds = ob.s - s;
      if (ds < -L / 2) ds += L;
      if (ds > L / 2) ds -= L;
      if (ds < -4 || ds > 230) continue;
      if (Math.abs(ob.lat) > e + ob.r) continue;
      this.addObs(ob.lat, ds, ob.r + FRONT_R + 2.5);
    }
    if (race && race.hazards) {
      const dz = race.hazards.dangerAhead(s, Math.max(30, this.speed), this._dz || (this._dz = []));
      for (const d of dz) this.addObs(d.lat, d.ds, d.clear);
      dz.length = 0;
    }
    if (track.movers) {
      const dz = track.movers.dangerAhead(s, Math.max(30, this.speed), this._dz || (this._dz = []));
      for (const d of dz) this.addObs(near(d.lat), d.ds, d.clear);
      dz.length = 0;
    }
    if (obsIn.length) {
      // on ne combine que les obstacles proches les uns des autres (les suivants seront traités ensuite)
      obsIn.sort((a, b) => a.ds - b.ds);
      const horizon = obsIn[0].ds + 90;
      while (obsIn.length && obsIn[obsIn.length - 1].ds > horizon) obsIn.pop();
      const ok = (c) => c >= -lim && c <= lim && obsIn.every((o) => Math.abs(c - o.lat) >= o.clear);
      if (!ok(target)) {
        let best = null, bc = Infinity;
        const tryC = (c) => {
          if (!ok(c)) return;
          const cost = Math.abs(c - target) + 0.6 * Math.abs(c - lat);
          if (cost < bc) { bc = cost; best = c; }
        };
        for (const o of obsIn) { tryC(o.lat - o.clear); tryC(o.lat + o.clear); }
        if (wrap) tryC(lat); else { tryC(-lim); tryC(lim); tryC(0); }
        if (best === null) {
          // aucune ligne totalement libre : on évite au moins l'obstacle le plus proche
          const o = obsIn[0];
          const left = o.lat - o.clear, right = o.lat + o.clear;
          best = left > -lim && (right > lim || Math.abs(lat - left) < Math.abs(lat - right)) ? left : right;
        }
        target = best;
      }
    }
    const out = this._planOut || (this._planOut = {});
    out.vt = vt; out.vmax = vmax; out.targetLat = clamp(target, -lim, lim);
    out.lim = lim; out.here = here; out.brake = brake;
    return out;
  }

  // Ajoute un obstacle à la liste de planLine (objets réutilisés d'un appel à l'autre).
  addObs(lat, ds, clear) {
    const n = this._obsIn.length;
    const o = this._obs[n] || (this._obs[n] = {});
    o.lat = lat; o.ds = ds; o.clear = clear;
    this._obsIn.push(o);
  }

  // Pilote automatique (après l'arrivée, et pour les tests) : vise un point de la trajectoire planifiée.
  autopilotInput(track, cruise = 70, race = null) {
    if (track.spatial) return spatialAutopilot(this, track, cruise, race);
    const q = this._q || track.query(this.pos.x, this.pos.z, this.hint);
    const sp = Math.abs(this.speed);
    const plan = this.planLine(track, race, q.s, q.lateral, 1, false);
    const vt = Math.min(plan.vt, cruise);
    const look = 22 + sp * 0.3;
    const tgt = track.sample(q.s + look, plan.targetLat);
    const dx = tgt.x - this.pos.x, dz = tgt.z - this.pos.z;
    const wantYaw = Math.atan2(-dx, -dz);
    // on vise avec la direction réelle du mouvement (glisse comprise), comme le ferait un pilote
    const slip = sp > 25 ? wrapAngle(Math.atan2(-this.vel.x, -this.vel.z) - this.yaw) : 0;
    const dy = wrapAngle(wantYaw - this.yaw - clamp(slip, -0.4, 0.4));
    return {
      throttle: sp < vt ? 1 : 0,
      brake: sp > vt + 6 ? clamp((sp - vt) / 25, 0.2, 1) : 0,
      steer: clamp(-dy * 3.2, -1, 1),
      boost: false, repair: this.damage.anyProblem(),
    };
  }

  // ------------------------------------------------------------------ IA : pilotage dans le repère piste
  updateAI(dt, track, race) {
    if (track.spatial) { spatialAI(this, dt, track, race); return; }
    const ai = this.ai, ph = this.phys, dmg = this.damage, L = track.length;
    const { plan, acc } = this.aiCommon(dt, track, race);
    const vt = plan.vt, vmax = plan.vmax, brake = plan.brake, here = plan.here, lim = plan.lim;
    if (this.speed < vt) this.speed += acc * Math.max(0.15, 1 - (this.speed / vmax) ** 2) * dt;
    else this.speed = Math.max(vt, this.speed - brake * dt);
    if (this.speed > vmax) this.speed = damp(this.speed, vmax, 1.5, dt);
    this.throttle = this.speed < vt ? 1 : 0.2;
    this.leverL = this.leverR = this.throttle;
    this.boost = false;
    ai.targetLat = plan.targetLat;

    const latAccMax = 48 + 30 * (ph.turnRate - 0.9);
    let la = (ai.targetLat - ai.lat) * 6 - ai.latVel * 3.9;
    la = clamp(la, -latAccMax, latAccMax);
    // direction bloquée : dérive
    la += dmg.jam * 10;
    ai.latVel += la * dt;
    ai.lat += ai.latVel * dt;
    if (Math.abs(ai.lat) > lim + 0.6) {
      const sgn = Math.sign(ai.lat);
      const vn = Math.abs(ai.latVel);
      ai.lat = sgn * (lim + 0.6);
      if (ai.latVel * sgn > 0) ai.latVel = -ai.latVel * 0.3;
      if (vn > 4 && this.hitCooldown <= 0 && track.hard[here.index]) {
        race.onImpact(this, vn * 0.6, sgn, 'wall', ai.lat);
        this.speed *= 0.92;
        this.hitCooldown = 0.4;
      }
    }

    this.distance += this.speed * dt;
    // l'IA aussi peut percuter un pilier ou un rocher si elle est déportée
    for (const ob of track.obstacles) {
      let ds = ob.s - track.wrapS(this.distance - ENGINE_Z);
      if (ds < -L / 2) ds += L;
      if (ds > L / 2) ds -= L;
      if (Math.abs(ds) > ob.r + 1) continue;
      const dl = ai.lat - ob.lat;
      const minD = ob.r + FRONT_R * 0.9;
      if (Math.abs(dl) < minD) {
        const sgn = Math.sign(dl) || 1;
        ai.lat = ob.lat + sgn * minD;
        ai.latVel = sgn * 6;
        if (this.hitCooldown <= 0) {
          race.onImpact(this, this.speed * 0.3 + 5, -sgn, 'obstacle', null, ob);
          this.speed *= 0.45;
          this.hitCooldown = 0.6;
        }
      }
    }
    const p = track.sample(this.distance, ai.lat, here);
    let yRoad = p.y;
    this.groundY = p.y;
    this.airborne = !!track.gap[p.index];
    this.slope = this.airborne ? 0 : (track.py[(p.index + 1) % track.N] - track.py[p.index]) / track.step;
    if (this.airborne) {
      // au-dessus du trou d'un saut : trajectoire parabolique de la lèvre à la réception
      const J = track.jumps[track.jumpOf[p.index]];
      if (J) {
        let u = (track.wrapS(this.distance) - J.lip * track.step) / (J.gapN * track.step);
        if (u < 0) u += track.length / (J.gapN * track.step);
        u = clamp(u, 0, 1);
        yRoad = lerp(track.py[J.lip], track.py[J.land], u) + 18 * u * (1 - u);
      }
      this.groundY = track.underY(p.index);
    }
    this.pos.set(p.x, yRoad + HOVER + Math.sin(race.time * 2.3 + this.name.length) * 0.08, p.z);
    const heading = Math.atan2(-p.tx, -p.tz);
    const slip = Math.atan2(ai.latVel, Math.max(10, this.speed));
    this.yaw = heading - slip;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    this.vel.set(fx * this.speed, 0, fz * this.speed);
    this.trackS = track.wrapS(this.distance);
    this.lateral = ai.lat;
    this.hint = p.index;
    const curv = track.curvAt(this.distance);
    this.steer = clamp(-curv * 150 - ai.latVel * 0.05, -1, 1);
    this.bank = clamp(springTo(this.bankS, clamp(curv * this.speed * 0.9 - ai.latVel * 0.02, -0.6, 0.6), 7.5, 0.72, dt), -0.75, 0.75);
    this.hitCooldown -= dt;
  }

  // Décisions communes : réparations, erreurs de pilotage, trajectoire et vitesse visées.
  aiCommon(dt, track, race) {
    const ai = this.ai;
    const ph = this.phys;
    const f = this.damage.factors();
    const diff = race.difficulty;
    const s = track.wrapS(this.distance);

    // réparation : l'IA répare quand un système est mal en point
    const dmg = this.damage;
    if (ai.repairTimer <= 0 && (dmg.fire.engineL || dmg.fire.engineR || dmg.jam !== 0 || dmg.health.engineL < 50 || dmg.health.engineR < 50 || dmg.health.steering < 45)) {
      ai.repairTimer = 1.5 + Math.random() * 3;
    }
    const repairing = ai.repairTimer > 0;
    if (repairing) ai.repairTimer -= dt;
    dmg.update(dt, repairing, true, false);

    // erreurs de pilotage occasionnelles
    ai.mistakeTimer -= dt;
    const skill = this.aiSkill * diff.ai;
    if (ai.mistakeTimer <= 0) {
      ai.mistake = (Math.random() - 0.5) * 12 * (1.15 - skill * 0.6);
      ai.mistakeTimer = 4 + Math.random() * 8;
      ai.mistakeEnd = race.time + 0.9;
    }
    if (race.time > (ai.mistakeEnd || 0)) ai.mistake = 0;

    // élastique léger pour garder la course serrée
    const gap = this.distance - race.player.distance;
    const rubber = 1 - clamp(gap / 1500, -1, 1) * 0.06 * diff.rubber / 0.35;
    const plan = this.planLine(track, race, s, ai.lat, skill * rubber, repairing);
    const o = this._ai || (this._ai = {});
    o.plan = plan; o.acc = ph.accel * f.thrust * skill * (1 + DRAFT_ACCEL * this.draft);
    return o;
  }

  // ------------------------------------------------------------------ visuel
  // Attitude de la caisse : elle épouse la pente, se cabre à l'accélération, plonge au freinage, et les
  // réacteurs, tirés par des câbles, suivent la nacelle avec un temps de retard puis dépassent.
  updateAttitude(dt) {
    if (dt <= 0) return;
    const dYaw = wrapAngle(this.yaw - this._yaw0);
    this._yaw0 = this.yaw;
    this._acc = damp(this._acc, clamp((this.speed - this._speed0) / dt, -140, 80), 8, dt);
    this._speed0 = this.speed;
    if (this._air0 && !this.airborne) {           // réception
      this.pitchS.v -= 1.1;
      if (!this.isPlayer) this.heaveS.v -= 5;
    }
    this._air0 = this.airborne;
    const lift = this.airborne ? clamp((this.isPlayer ? this.vy : 0) * 0.012, -0.16, 0.14) : Math.atan(this.slope);
    const p0 = this.pitchS.x;
    springTo(this.pitchS, clamp(lift + this._acc * 0.0009, -0.35, 0.35), 9, 0.7, dt);
    if (!this.isPlayer) springTo(this.heaveS, 0, SUSP_W, SUSP_Z * 0.8, dt);
    this.lagYaw.x = clamp(this.lagYaw.x - dYaw * 0.55, -0.13, 0.13);
    springTo(this.lagYaw, 0, 8, 0.32, dt);
    this.lagPitch.x = clamp(this.lagPitch.x - (this.pitchS.x - p0) * 0.5, -0.1, 0.1);
    springTo(this.lagPitch, 0, 9, 0.35, dt);
  }

  // opts.levelCockpit : vue intérieure (la nacelle ne roule pas) ; opts.vr : casque, l'horizon ne bouge jamais.
  syncModel(time, dt, opts = {}) {
    const m = this.model;
    this.updateAttitude(dt);
    m.root.visible = !this.destroyed;
    m.root.position.copy(this.pos);
    if (this.up) m.root.position.addScaledVector(this.up, this.heaveS.x); else m.root.position.y += this.heaveS.x;
    const pitch = this.pitchS.x;
    const kp = opts.vr ? 0 : opts.levelCockpit ? 0.6 : 1;
    if (this.quat) m.root.quaternion.copy(this.quat).multiply(_tilt.setFromAxisAngle(X_AXIS, pitch * kp));
    else m.root.rotation.set(pitch * kp, this.yaw, 0, 'YXZ');
    // la part de tangage que la nacelle ne prend pas revient aux réacteurs
    m.enginePair.rotation.x = this.lagPitch.x + pitch * (1 - kp);
    m.enginePair.rotation.y = this.lagYaw.x;
    m.enginePair.position.x = -this.lagYaw.x * 2.4;
    const d = this.damage;
    const st = this._st || (this._st = { engineHealth: [1, 1], fire: [false, false] });
    st.throttle = this.throttle; st.steer = this.steer; st.boost = this.boost; st.bank = this.bank;
    st.engineHealth[0] = d.health.engineL / 100; st.engineHealth[1] = d.health.engineR / 100;
    st.fire[0] = d.fire.engineL; st.fire[1] = d.fire.engineR;
    st.destroyed = this.destroyed;
    st.levelCockpit = opts.levelCockpit;
    st.leverL = this.leverL; st.leverR = this.leverR;
    st.binderFlicker = d.health.engineL < 30 || d.health.engineR < 30;
    st.speedFactor = Math.min(1.2, Math.abs(this.speed) / 220);
    st.hull = d.health.hull / 100; st.repairing = d.repairing; st.finished = this.finished; // lot VFX : épave, états du pilote
    animatePod(m, st, time, dt);
  }
}
