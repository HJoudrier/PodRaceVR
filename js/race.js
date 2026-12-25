// Déroulement d'une course : grille, compte à rebours, tours, collisions, dégâts, classement.
import * as THREE from 'three';
import { PODS, AI_PILOTS, STAT_KEYS, finalStats, DIFFICULTY, BREAKDOWNS, RAIDERS } from './config.js';
import { Racer } from './racer.js';
import { engineRearWorld } from './podModel.js';
import { clamp, damp, shuffle, formatTime } from './util.js';
import { InputBuffer } from './feel/buffer.js';
import { haptics } from './feel/haptics.js';
import { shakeScale } from './camera.js';
import { surfaceAt, roadSurface } from './feel/surface.js';
import { waterRipple } from './world/water.js';
import { spatialCollisions } from './spatial/drive.js';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _r = new THREE.Vector3();

// Départ canon : le gaz doit être enfoncé dans cette fenêtre avant le feu vert (ou juste après).
const CANNON_EARLY = 0.55, CANNON_LATE = 0.22;
const V_CANNON = 21, V_START = 12;
// Arrêt sur impact : échelle de temps et durée maximale (s, temps réel).
const STOP_SCALE = 0.12, STOP_MAX = 0.11;

function byRank(a, b) {
  if (a.finished && b.finished) return a.finishTime - b.finishTime;
  if (a.finished) return -1;
  if (b.finished) return 1;
  return b.distance - a.distance;
}

export class Race {
  constructor({ scene, track, env, effects, audio, raiders, hazards, settings, hud, cockpitHud, career = null }) {
    this.scene = scene;
    this.track = track;
    this.env = env;
    this.effects = effects;
    this.audio = audio;
    this.raiders = raiders;
    this.hazards = hazards || null;
    this.settings = settings;
    // carrière : { rules: { laps, difficulty }, field: [engagés], player: { name, stats, build } } ; null en course libre
    this.career = career;
    this.contacts = new Map(); // 'qui>sur qui' -> nombre d'accrochages
    this.wrecks = {};
    this.wreckedBy = [];
    this.radioAt = -99;
    this.hud = hud;
    this.cockpitHud = cockpitHud;
    this.laps = settings.laps;
    this.difficulty = DIFFICULTY[settings.difficulty] || DIFFICULTY.normal;
    this.breakdown = BREAKDOWNS[settings.breakdowns] || BREAKDOWNS.normale;
    this.raiderCfg = RAIDERS[settings.raiders] || RAIDERS.normaux;
    if (career) {
      this.laps = career.rules.laps;
      this.difficulty = career.rules.difficulty;
      this.breakdown = BREAKDOWNS.normale;
      this.raiderCfg = RAIDERS.normaux;
    }
    this.racers = [];
    this.time = 0;
    this.state = 'countdown';
    this.countdown = 4.2;
    this.lastBeep = 99;
    this.finishOrder = [];
    this.archIndex = 0;
    this.endTimer = 0;
    this.shake = 0;       // « trauma » de la caméra (0..1), lu par camera.js
    this.kick = 0;        // coup latéral à transmettre à la caméra (signé), consommé par camera.js
    this.stopT = 0;       // arrêt sur impact restant (s, temps réel)
    this.stopCd = 0;
    this.timeScale = 1;   // échelle de temps courante de la course
    this.buffer = new InputBuffer();
    this.launched = false;
    this.lastContact = -9;
    this.grazes = 0;      // frôlements réussis
    haptics.enabled = settings.haptics !== false;
    this.audio.setWorld(this.track, this);
    this.fxScale = 1;     // densité des particules selon la qualité graphique
    this.build();
  }

  build() {
    if (this.career) { this.line(this.careerGrid()); return; }
    const s = this.settings;
    const playerPod = PODS.find((p) => p.id === s.podId) || PODS[0];
    const player = new Racer({
      name: 'Vous', pod: playerPod, stats: finalStats(playerPod.base, s.tuning), isPlayer: true,
      settings: { breakdownRate: this.breakdown.rate },
    });
    this.player = player;
    const others = shuffle(PODS.filter((p) => p.id !== playerPod.id));
    const names = shuffle(AI_PILOTS);
    const n = clamp(s.opponents, 1, 7);
    const ais = [];
    for (let i = 0; i < n; i++) {
      const pod = others[i % others.length];
      // l'IA répartit aussi ses points de réglage
      const tuning = {};
      let pts = 3;
      for (const k of STAT_KEYS) tuning[k] = 0;
      while (pts > 0) { const k = STAT_KEYS[Math.floor(Math.random() * 5)]; if (tuning[k] < 2) { tuning[k]++; pts--; } }
      ais.push(new Racer({
        name: names[i], pod, stats: finalStats(pod.base, tuning), isPlayer: false,
        settings: { breakdownRate: this.breakdown.rate * 0.7 },
        aiSkill: 0.95 + Math.random() * 0.08,
      }));
    }
    // grille : le joueur part au milieu du peloton
    const grid = ais.slice();
    grid.splice(Math.floor(grid.length / 2) + (grid.length % 2), 0, player);
    this.line(grid);
  }

  // Engagés de la carrière : le joueur part vers le fond, à l'intérieur du peloton.
  careerGrid() {
    const c = this.career, b = c.player.build;
    this.player = new Racer({
      name: c.player.name, id: 'player', pod: { name: 'Sur mesure', look: b.look }, stats: b.stats, build: b, isPlayer: true,
      settings: { breakdownRate: this.breakdown.rate * (1.1 - 0.12 * (b.cooling - 1) / 0.16) },
    });
    const grid = shuffle(c.field).map((e) => new Racer({
      name: e.name, id: e.id, pod: e.pod, stats: e.stats, isPlayer: false, rival: e, aiSkill: e.skill * (0.985 + Math.random() * 0.03),
      settings: { breakdownRate: this.breakdown.rate * 0.7 },
    }));
    grid.splice(Math.min(4, grid.length), 0, this.player);
    return grid;
  }

  line(grid) {
    this.racers = grid;
    const L = this.track.length;
    // grille en quinconce sur 3 colonnes : chaque pod a la voie libre devant lui
    grid.forEach((r, i) => {
      const row = Math.floor(i / 3);
      const col = i % 3;
      const lat = [-13, 0, 13][(col + row) % 3];
      const s0 = L - 20 - row * 30 - col * 7;
      r.placeOnTrack(this.track, s0, lat);
      r.distance = s0 - L; // négatif : la ligne n'est pas encore franchie
      r.trackS = this.track.wrapS(s0);
      r.lapStart = 0;
      this.scene.add(r.model.root);
    });
    this.sorted = this.racers.slice();
    this.raiders.configure(this.raiderCfg, this.difficulty);
    this.raiders.reset();
    this.updatePlaces();
  }

  dispose() {
    for (const r of this.racers) {
      this.scene.remove(r.model.root);
      r.model.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    this.racers = [];
    this.audio.setWorld(null, null);
  }

  displayLap(r) {
    return clamp(Math.floor(r.distance / this.track.length) + 1, 1, this.laps);
  }

  // ------------------------------------------------------------------ sensations
  get inVR() { return !!this.cockpitHud.vr; }

  trauma(x) { this.shake = Math.min(1, Math.max(this.shake, x) + x * 0.15); }

  // Bref ralenti sur les gros chocs : jamais en casque, jamais deux fois de suite, jamais si les secousses
  // sont coupées dans les réglages.
  hitStop(force) {
    if (this.inVR || this.stopCd > 0 || force < 0.45 || shakeScale(this.settings) === 0) return;
    this.stopT = STOP_MAX * clamp(force, 0, 1);
    this.stopCd = 1.4;
  }

  // Avance l'arrêt sur impact et renvoie le pas de temps de la course.
  scaleTime(dt) {
    this.stopCd -= dt;
    let target = 1;
    if (this.stopT > 0) { this.stopT -= dt; target = STOP_SCALE; }
    this.timeScale = target < 1 ? target : Math.min(1, this.timeScale + dt * 9);
    return dt * this.timeScale;
  }

  // ------------------------------------------------------------------ rivalités (carrière)
  // a et b se touchent. pushA, pushB : vitesse de chacun vers l'autre ; le fautif est celui qui visait, sinon celui qui pousse.
  onContact(a, b, pushA, pushB) {
    if (!this.career) return;
    const aim = (r, o) => r.duel && r.duel.mode === 'ram' && r.duel.foe === o;
    const by = aim(a, b) ? a : aim(b, a) ? b : pushA >= pushB ? a : b, on = by === a ? b : a;
    const k = by.id + '>' + on.id;
    this.contacts.set(k, (this.contacts.get(k) || 0) + 1);
    a.touched = { by: b, t: this.time }; b.touched = { by: a, t: this.time };
    if (by.isPlayer) this.radio(on, 'hit'); else if (on.isPlayer && aim(by, on)) this.radio(by, 'ram');
  }

  onRivalry(racer, mode) { if (mode === 'block' && Math.random() < 0.6) this.radio(racer, 'block'); }

  radio(racer, kind) {
    if (this.time - this.radioAt < 7 || this.player.finished || !this.career.say) return;
    this.radioAt = this.time;
    const text = this.career.say(racer.id, kind, Math.floor(this.time));
    this.hud.radio(racer.name, text, racer.podDef.look.c1);
    if (!(this.cockpitHud.alertTimer > 0)) this.cockpitHud.alert(`${racer.name} : ${text}`);
  }

  // Bilan remis à la carrière (voir settleRace)
  report() {
    const places = this.results().map((r) => r.id);
    let best = null;
    for (const r of this.racers) if (isFinite(r.bestLap) && (!best || r.bestLap < best.bestLap)) best = r;
    return {
      places, bestLap: best && best.id, wrecks: { ...this.wrecks }, wreckedBy: this.wreckedBy.slice(),
      health: this.finishHealth || { ...this.player.damage.health },
      contacts: [...this.contacts].map(([k, n]) => { const [by, on] = k.split('>'); return { by, on, n }; }),
    };
  }

  // ------------------------------------------------------------------ événements de dégâts
  onImpact(racer, amount, side, kind, lat, obstacle) {
    const sys = racer.damage.applyHit(amount, side, kind, this.time);
    const fwd = racer.forward(_v);
    _v2.copy(racer.pos);
    if (obstacle) _v2.set(obstacle.x, racer.pos.y, obstacle.z).lerp(racer.pos, 0.5);
    else _v2.addScaledVector(racer.right(_r), side * 2.5).addScaledVector(fwd, -4);
    this.effects.sparks(_v2, null, Math.min(40, 8 + amount), 25);
    if (obstacle) this.effects.rockHit(_v2, racer.vel, Math.min(16, 4 + amount * 0.4)); // lot VFX : éclats de roche
    const force = clamp(amount / 35, 0.1, 1);
    racer.jolt(side || 1, force);
    if (racer.isPlayer) {
      this.lastContact = this.time;
      haptics.play(force > 0.6 ? 'heavy' : 'hit', force, side);
      this.audio.hit(force, kind === 'racer' ? 'metal' : this.wallSurface(), side);
      this.trauma(clamp(amount / 30, 0.2, 1));
      this.kick += side * force;
      this.hitStop(force);
      if (amount > 12) this.flashDamage = 0.5;
    } else if (amount > 6 && racer.pos.distanceToSquared(this.player.pos) < 120 * 120) this.audio.crash(racer.pos, force, kind === 'racer' ? 'metal' : 'rock');
    this.checkDestroyed(racer);
  }

  onScrape(racer, side) {
    if (Math.random() < 0.5) {
      const r = racer.right(_v);
      _v2.copy(racer.pos).addScaledVector(r, side * 2.6);
      _v2.y -= 0.5;
      this.effects.sparks(_v2, racer.vel.clone().multiplyScalar(-0.02), 2, 15);
    }
    if (racer.isPlayer) { this.lastContact = this.time; this.shake = Math.max(this.shake, 0.22); }
  }

  // Matière des parois autour du joueur (son des chocs)
  wallSurface() {
    const t = this.track, i = this.player.hint;
    return t.railed || t.deck[i] || t.theme.wallStyle === 'city' ? 'metal' : roadSurface(t) === 'ice' ? 'ice' : 'rock';
  }

  onLaserHit(racer, point, boltVel) {
    const r = racer.right(_v);
    const side = Math.sign((point.x - racer.pos.x) * r.x + (point.z - racer.pos.z) * r.z) || 1;
    racer.damage.applyHit(11 + Math.random() * 7, side, 'laser', this.time);
    racer.jolt(side, 0.4);
    this.effects.sparks(point, null, 25, 30);
    this.effects.flash(point, 0xff6a30, 7);
    if (racer.isPlayer) {
      haptics.play('laser', 0.8, side);
      this.audio.laserHit();
      this.trauma(0.55);
      this.kick += side * 0.4;
      this.flashDamage = 0.6;
      const msg = `TOUCHÉ PAR UN ${this.raiders.name || 'PILLARD'} !`;
      this.hud.alert(msg);
      this.cockpitHud.alert(msg);
    }
    this.checkDestroyed(racer);
  }

  checkDestroyed(racer) {
    if (racer.destroyed) return;
    if (racer.damage.health.hull <= 0) {
      racer.destroyed = true;
      racer.respawnTimer = 3;
      if (this.career && !this.player.finished) {
        this.wrecks[racer.id] = (this.wrecks[racer.id] || 0) + 1;
        if (racer.touched && this.time - racer.touched.t < 4) this.wreckedBy.push({ by: racer.touched.by.id, on: racer.id });
      }
      this.effects.explosion(racer.pos.clone().addScaledVector(racer.forward(_v), 4));
      this.audio.explosion(racer.pos);
      if (racer.isPlayer) {
        haptics.play('destroyed');
        this.trauma(1);
        this.hud.message('GLISSEUR DÉTRUIT', "L'équipe de dépannage répare… retour en piste", 2.8, 'danger');
        this.cockpitHud.message('GLISSEUR DÉTRUIT', 'Retour en piste…', 2.8, '#ff6644');
      }
    }
  }

  respawn(racer) {
    const t = this.track;
    // après une chute : on repart après le trou, sans réparation gratuite ; après une explosion : un peu en arrière
    const fell = racer.respawnAt !== undefined;
    let back = fell ? racer.respawnAt : racer.distance - 20;
    if (t.spatial) back = t.safeS(back); // jamais la tête en bas ni au bord d'un vol
    const s = t.wrapS(back);
    racer.placeOnTrack(t, s, 0, t.spatial ? 55 : 0);
    racer.distance = back;
    racer.trackS = s;
    racer.destroyed = false;
    racer.respawnAt = undefined;
    if (!fell) {
      racer.damage.reset(65);
      racer.damage.health.hull = 55;
    } else if (racer.damage.health.hull < 25) {
      racer.damage.health.hull = 25;
    }
    racer.hitCooldown = 1.5;
  }

  // Chute dans le trou d'un saut (vide, eau ou lave) : le pod réapparaît après la réception.
  onFall(racer, J) {
    if (racer.destroyed) return;
    const t = this.track;
    racer.destroyed = true;
    racer.respawnTimer = 2.2;
    let dsLand = J ? J.land * t.step - t.wrapS(racer.distance) : 40;
    if (dsLand < 0) dsLand += t.length;
    racer.respawnAt = racer.distance + dsLand + 30;
    const w = t.theme.water;
    const p = racer.pos.clone();
    if (w && w.lava) {
      p.y = t.waterLevel + 1;
      this.effects.explosion(p);
      this.audio.explosion(p);
    } else if (w) {
      p.y = t.waterLevel + 0.5;
      for (let k = 0; k < 3; k++) this.effects.impactDust(p);
      this.effects.sparks(p, null, 10, 12);
      this.audio.splash(p);
      waterRipple(p.x, p.z, 1);
    }
    if (racer.isPlayer) {
      haptics.play('fall');
      this.trauma(0.7);
      const sub = t.spatial && !J ? "Plus assez d'adhérence : gardez de la vitesse" : w ? (w.lava ? 'Englouti par la lave…' : "Plouf ! L'équipe de secours vous repêche…") : 'Trop lent pour franchir le saut…';
      this.hud.message('CHUTE !', sub, 2.2, 'danger');
      this.cockpitHud.message('CHUTE !', sub, 2.2, '#ff6644');
    }
  }

  // Réception brutale après un saut
  onLand(racer, vImpact) {
    const dmg = (vImpact - 15) * 0.6;
    if (dmg > 0.5) racer.damage.applyHit(dmg, 0, 'landing', this.time);
    if (racer.isPlayer) {
      const k = clamp(vImpact / 32, 0, 1);
      this.trauma(k);
      this.audio.land(k, racer.surface);
      haptics.play('land', k);
    }
    if (!this.track.spatial) this.effects.landing(_v2.set(racer.pos.x, racer.groundY + 0.3, racer.pos.z), racer.vel, clamp(vImpact / 32, 0, 1)); // lot VFX : couronne de poussière
    this.checkDestroyed(racer);
  }

  // Traversée d'un jet de flammes
  onFlame(racer, jet) {
    racer.damage.applyHit(7 + Math.random() * 6, jet.side ? -jet.side : 0, 'flame', this.time);
    if (Math.random() < 0.35) racer.damage.triggerBreakdown(Math.random() < 0.5 ? 'engineL' : 'engineR');
    this.effects.flash(racer.pos, jet.style.glow, 8);
    if (racer.isPlayer) {
      const msg = jet.style.label === 'FLAMMES' ? 'BRÛLÉ PAR LES FLAMMES !' : `TOUCHÉ : ${jet.style.label} !`;
      this.hud.alert(msg);
      this.cockpitHud.alert(msg);
      this.trauma(0.45);
      this.flashDamage = 0.5;
      this.audio.burn();
      haptics.play('flame');
    }
    this.checkDestroyed(racer);
  }

  // Circuits spatiaux : rideau d'arc électrique, plaque d'accélération, long vol, décrochage au plafond.
  onArc(racer, side) {
    racer.damage.applyHit(6 + Math.random() * 4, -side, 'laser', this.time);
    this.effects.flash(racer.pos, this.track.theme.movers?.glow ?? 0x8ab8ff, 9);
    this.effects.sparks(racer.pos, null, 26, 30);
    racer.jolt(side, 0.4);
    if (racer.isPlayer) { this.notice('ARC ÉLECTRIQUE !'); this.trauma(0.5); this.flashDamage = 0.5; this.lastContact = this.time; this.audio.laserHit(); haptics.play('laser', 0.8, side); }
    this.checkDestroyed(racer);
  }

  onPad(racer) {
    if (!racer.isPlayer) return;
    this.audio.boostOn(); haptics.play('boost', 1); this.trauma(0.18);
  }

  onTakeoff(racer) { if (racer.isPlayer) this.notice('VOL PLANÉ : DIRIGEZ-VOUS !'); }

  onUnstick(racer) {
    if (!racer.isPlayer) return;
    this.notice('DÉCROCHAGE !'); this.trauma(0.4); haptics.play('fall');
  }

  notice(msg) { this.hud.alert(msg); this.cockpitHud.alert(msg); }

  // Prévient quand la vitesse ne suffit plus à tenir au plafond.
  watchStick() {
    const p = this.player;
    if (p.stick > 0.4 || p.airborne || p.destroyed || this.time < (this._stickT || 0)) return;
    this._stickT = this.time + 2.2;
    this.notice('ADHÉRENCE FAIBLE : ACCÉLÉREZ !');
    this.audio.alarm();
  }

  // Remet le joueur au centre de la piste (bouton "replacer").
  resetPlayer() {
    const p = this.player;
    if (p.destroyed || this.state !== 'race') return;
    const keepDist = this.track.spatial ? this.track.safeS(p.distance) : p.distance;
    const s = this.track.wrapS(keepDist);
    p.placeOnTrack(this.track, s, 0, this.track.spatial ? 40 : 0);
    p.distance = keepDist;
    p.trackS = s;
    p.hitCooldown = 1;
  }

  // ------------------------------------------------------------------ collisions entre pods
  racerCollisions() {
    if (this.track.spatial) { spatialCollisions(this); return; }
    const rs = this.racers;
    for (let i = 0; i < rs.length; i++) {
      const a = rs[i];
      if (a.destroyed) continue;
      for (let j = i + 1; j < rs.length; j++) {
        const b = rs[j];
        if (b.destroyed) continue;
        const dx0 = a.pos.x - b.pos.x, dz0 = a.pos.z - b.pos.z;
        if (dx0 * dx0 + dz0 * dz0 > 625) continue;
        const ca = a.collisionCircles(), cb = b.collisionCircles();
        for (const p of ca) for (const q of cb) {
          const dx = p.x - q.x, dz = p.z - q.z;
          const d = Math.hypot(dx, dz);
          const minD = p.r + q.r;
          if (d >= minD || d < 1e-4) continue;
          const nx = dx / d, nz = dz / d;
          const ma = a.phys.mass, mb = b.phys.mass;
          const over = minD - d;
          this.pushRacer(a, nx * over * mb / (ma + mb), nz * over * mb / (ma + mb));
          this.pushRacer(b, -nx * over * ma / (ma + mb), -nz * over * ma / (ma + mb));
          const vrx = a.vel.x - b.vel.x, vrz = a.vel.z - b.vel.z;
          const vn = vrx * nx + vrz * nz;
          if (vn < 0) {
            const jImp = (-(1 + 0.35) * vn) / (1 / ma + 1 / mb);
            this.impulseRacer(a, (jImp / ma) * nx, (jImp / ma) * nz);
            this.impulseRacer(b, (-jImp / mb) * nx, (-jImp / mb) * nz);
            // le choc ne passe pas par le centre : chaque corps pivote (moment = bras de levier x impulsion)
            a.spin = clamp(a.spin + ((p.z - a.pos.z) * nx - (p.x - a.pos.x) * nz) * (jImp / ma) * 0.006, -0.7, 0.7);
            b.spin = clamp(b.spin - ((q.z - b.pos.z) * nx - (q.x - b.pos.x) * nz) * (jImp / mb) * 0.006, -0.7, 0.7);
            const sev = -vn;
            if (sev > 4 && (a.hitCooldown <= 0 || b.hitCooldown <= 0)) {
              const sideA = Math.sign(-nx * a.right(_v).x - nz * a.right(_v).z) || 1;
              const sideB = Math.sign(nx * b.right(_v).x + nz * b.right(_v).z) || 1;
              this.onContact(a, b, -(a.vel.x * nx + a.vel.z * nz) + (jImp / ma), b.vel.x * nx + b.vel.z * nz + (jImp / mb));
              this.onImpact(a, (sev - 2) * 0.45 * (mb / ma), sideA, 'racer');
              this.onImpact(b, (sev - 2) * 0.45 * (ma / mb), sideB, 'racer');
              a.hitCooldown = b.hitCooldown = 0.35;
            }
          }
        }
      }
    }
  }

  pushRacer(r, dx, dz) {
    if (r.isPlayer) { r.pos.x += dx; r.pos.z += dz; return; }
    const smp = this.track.sample(r.distance, 0, r._push || (r._push = {}));
    r.ai.lat += dx * smp.rx + dz * smp.rz;
    r.distance += (dx * smp.tx + dz * smp.tz) * 0.5;
    r.pos.x += dx; r.pos.z += dz;
  }

  impulseRacer(r, dvx, dvz) {
    if (r.isPlayer) { r.vel.x += dvx; r.vel.z += dvz; return; }
    const smp = this.track.sample(r.distance, 0, r._push || (r._push = {}));
    r.speed = Math.max(0, r.speed + dvx * smp.tx + dvz * smp.tz);
    r.ai.latVel += (dvx * smp.rx + dvz * smp.rz) * 0.8;
    r.vel.x += dvx; r.vel.z += dvz;
  }

  // ------------------------------------------------------------------ boucle
  update(dt, input) {
    const p = this.player;
    dt = this.scaleTime(dt);
    this.shake = Math.max(0, this.shake - dt * (this.shake > 0.5 ? 2.2 : 1.4));
    this.flashDamage = Math.max(0, (this.flashDamage || 0) - dt);
    const inp = this.buffer.apply(input, dt, p.damage.factors().canBoost);

    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown - 0.2);
      if (n !== this.lastBeep && n <= 3 && n >= 1) {
        this.lastBeep = n;
        this.audio.beep(false);
        haptics.play('tick', 0.5);
        this.hud.message(String(n), '', 0.9, 'count');
        this.cockpitHud.message(String(n), '', 0.9);
      }
      const lit = clamp(Math.floor((4.2 - this.countdown) / 0.8), 0, 5);
      this.env.setStartLights(lit, false);
      // les moteurs grondent sur la grille
      for (const r of this.racers) {
        r.throttle = r.isPlayer ? input.throttle * 0.6 : 0.3 + Math.random() * 0.2;
        r.leverL = r.leverR = r.throttle;
      }
      if (this.countdown <= 0.2) {
        this.state = 'race';
        this.time = 0;
        this.env.setStartLights(5, true);
        this.audio.beep(true);
        const b = this.buffer;
        const cannon = b.sawIdle && b.throttleAge >= 0 && b.throttleAge <= CANNON_EARLY;
        this.launched = input.throttle > 0.5;
        this.launch(this.launched ? (cannon ? V_CANNON : V_START) : 0, cannon);
      }
      this.syncAll(dt);
      return;
    }

    // réaction juste après le feu : elle compte aussi comme un départ canon
    if (!this.launched && this.time < CANNON_LATE && input.throttle > 0.5) {
      this.launched = true;
      this.launch(V_CANNON, true);
    }
    this.time += dt;
    // physique en sous-pas pour la stabilité à haute vitesse
    const steps = Math.ceil(dt / (1 / 120));
    const h = dt / steps;
    let pin = inp;
    if (p.finished) pin = p.autopilotInput(this.track, 60, this);
    for (let k = 0; k < steps; k++) {
      if (!p.destroyed) p.updatePlayerPhysics(h, pin, this.track, this);
      for (const r of this.racers) if (!r.isPlayer && !r.destroyed) r.updateAI(h, this.track, this);
      this.racerCollisions();
    }
    // avaries du joueur
    if (!p.destroyed) {
      const wasBoost = this._wasBoost;
      p.damage.update(dt, pin.repair, true, p.boost);
      if (p.boost && !wasBoost) { this.audio.boostOn(); haptics.play('boost', 0.8); }
      this._wasBoost = p.boost;
      if (input.cycle) p.damage.cycleTarget();
      if (input.reset) this.resetPlayer();
    }
    // événements d'avaries -> interface
    for (const r of this.racers) {
      const ev = r.damage.events;
      if (!ev.length) continue;
      if (r.isPlayer) {
        for (const e of ev) {
          if (e.type === 'fire' || e.type === 'jam' || e.type === 'fault' || e.type === 'heat' || e.type === 'dead') {
            this.hud.alert(e.text);
            this.cockpitHud.alert(e.text);
            this.audio.alarm();
          } else if (e.type === 'done' || e.type === 'fixed') {
            this.audio.done();
          }
        }
      }
      ev.length = 0;
    }
    // destructions / réapparitions
    for (const r of this.racers) {
      if (!r.destroyed && r.damage.health.hull <= 0) this.checkDestroyed(r);
      if (r.destroyed) {
        r.respawnTimer -= dt;
        if (r.respawnTimer <= 0) this.respawn(r);
      }
    }
    this.raiders.update(dt, this);
    if (this.hazards) this.hazards.update(dt, this, this.camPos || this.player.pos);
    if (this.track.movers) this.track.movers.update(dt, this.camPos || this.player.pos);
    if (this.track.spatial) this.watchStick();
    this.playerCovered = !!this.track.tunnel[p.hint];
    p.surface = surfaceAt(this.track, p);
    this.updateDraft(dt);
    if (!p.finished) this.checkGrazes();
    haptics.update(dt, p);
    this.updateLaps();
    this.updatePlaces();
    this.passArches();
    this.emitEffects(dt);
    this.syncAll(dt);

    if (p.finished) {
      this.endTimer += dt;
      if (this.endTimer > 4 && this.state !== 'finished') this.state = 'finished';
    }
  }

  // Lancement au feu vert : v = élan donné au joueur (m/s).
  launch(v, cannon) {
    const p = this.player;
    if (v) { p.vel.copy(p.forward(_v)).multiplyScalar(v); p.vF = v; }
    if (cannon) { this.audio.boostOn(); haptics.play('go'); this.trauma(0.25); }
    this.hud.message('PARTEZ !', cannon ? 'Départ canon !' : '', 1.2, 'go');
    this.cockpitHud.message('PARTEZ !', cannon ? 'Départ canon !' : '', 1.2, '#7dff8a');
  }

  // Aspiration : un pod calé 8 à 48 m derrière un autre, dans le même couloir, gagne un peu de vitesse.
  updateDraft(dt) {
    const L = this.track.length;
    for (const r of this.racers) {
      let best = 0;
      if (!r.destroyed && !r.airborne && r.speed > 60) {
        for (const o of this.racers) {
          if (o === r || o.destroyed || o.speed < 60) continue;
          let ds = (o.distance - r.distance) % L;
          if (ds > L / 2) ds -= L; else if (ds < -L / 2) ds += L;
          if (ds < 8 || ds > 48) continue;
          const side = Math.abs(this.track.spatial ? this.track.wrapLat(o.lateral - r.lateral, this.track.wrapAt(r.hint)) : o.lateral - r.lateral);
          if (side < 5) best = Math.max(best, (1 - ds / 60) * (1 - side / 7));
        }
      }
      r.draft = damp(r.draft, best, best > r.draft ? 2 : 4, dt);
    }
  }

  // Frôlement : passer à moins de 2 m d'un pilier ou d'un adversaire sans le toucher refroidit les réacteurs.
  checkGrazes() {
    const p = this.player, t = this.track, L = t.length;
    const s = p.trackS, s0 = this._grazeS ?? s;
    this._grazeS = s;
    let ds = s - s0;
    if (ds < -L / 2) ds += L;
    if (p.destroyed || p.speed < 90 || ds <= 0 || ds > 60) return;
    let side = 0;
    for (const o of t.obstacles) {
      let d = o.s - s0;
      if (d < 0) d += L;
      if (d >= ds) continue;
      const gap = Math.abs(o.lat - p.lateral) - o.r - 2.7;
      if (gap > 0 && gap < 2) side = Math.sign(o.lat - p.lateral) || 1;
    }
    if (t.movers) for (const m of t.movers.items) {
      let d = m.s - s0;
      if (d < 0) d += L;
      if (d >= ds) continue;
      for (const b of t.movers.blocks(m, t.movers.time, this._gz || (this._gz = []))) {
        const dl = t.wrapLat(b.lat - p.lateral, m.wrap), gap = Math.abs(dl) - b.half - 2.7;
        if (gap > 0 && gap < 2) side = Math.sign(dl) || 1;
      }
    }
    for (const o of this.racers) {
      if (o === p || o.destroyed) continue;
      // un dépassement (dans un sens ou dans l'autre) au ras de l'adversaire
      const was = o._ahead, now = o.distance > p.distance;
      o._ahead = now;
      if (was === undefined || was === now || Math.abs(o.distance - p.distance) > 12) continue;
      const gap = Math.abs(t.spatial ? t.wrapLat(o.lateral - p.lateral, t.wrapAt(p.hint)) : o.lateral - p.lateral) - 5.4;
      if (gap > 0 && gap < 2) side = Math.sign(o.lateral - p.lateral) || 1;
    }
    if (!side || this.time - this.lastContact < 0.4) return;
    this.grazes++;
    p.damage.heat = Math.max(0, p.damage.heat - 12);
    this.audio.graze(side, p.speed);
    haptics.play('graze', 0.7, side);
    this.kick -= side * 0.12;
  }

  passArches() {
    const p = this.player;
    const spans = this.track.archSpans;
    if (!spans.length) return;
    const idx = Math.floor(p.trackS / this.track.step);
    for (const a of spans) {
      let d = a - idx;
      if (d < -this.track.N / 2) d += this.track.N;
      if (d > 0 && d < 3 && this._lastArch !== a && Math.abs(p.speed) > 60) {
        this._lastArch = a;
        this.audio.whoosh();
      }
    }
  }

  updateLaps() {
    const L = this.track.length;
    for (const r of this.racers) {
      if (r.finished) continue;
      const lapIdx = Math.floor(r.distance / L); // 0 pendant le 1er tour
      if (lapIdx > r.maxLapIndex) {
        r.maxLapIndex = lapIdx;
        if (lapIdx >= 1) {
          const lt = this.time - r.lapStart;
          r.lapTimes.push(lt);
          r.bestLap = Math.min(r.bestLap, lt);
          r.lapStart = this.time;
          if (lapIdx >= this.laps) {
            r.finished = true;
            r.finishTime = this.time;
            this.finishOrder.push(r);
            if (r.isPlayer) {
              const place = this.finishOrder.length;
              this.finishHealth = { ...r.damage.health };
              this.audio.finish();
              this.hud.message(place === 1 ? 'VICTOIRE !' : `ARRIVÉE : ${place}e`, formatTime(r.finishTime), 4, place === 1 ? 'go' : '');
              this.cockpitHud.message(place === 1 ? 'VICTOIRE !' : `ARRIVÉE : ${place}e`, formatTime(r.finishTime), 4);
            }
          } else if (r.isPlayer) {
            this.audio.lap();
            haptics.play('lap', 0.6);
            const last = lapIdx === this.laps - 1;
            this.hud.message(last ? 'DERNIER TOUR' : `TOUR ${lapIdx + 1}`, 'Tour : ' + formatTime(lt), 2, last ? 'danger' : '');
            this.cockpitHud.message(last ? 'DERNIER TOUR' : `TOUR ${lapIdx + 1}`, formatTime(lt), 2);
          }
        }
      }
    }
  }

  updatePlaces() {
    this.sorted.sort(byRank);
    for (let i = 0; i < this.sorted.length; i++) this.sorted[i].place = i + 1;
  }

  emitEffects(dt) {
    const fx = this.effects;
    for (const r of this.racers) {
      if (r.destroyed) continue;
      const spd = Math.abs(r.speed);
      // panache de poussière soulevé par les réacteurs
      const near = r.isPlayer || r.pos.distanceToSquared(this.player.pos) < 400 * 400;
      if (near && spd > 20 && !this.track.spatial) {
        const rate = spd * (r.offTrack ? 0.6 : 0.22) * (r.isPlayer ? 0.6 : 1) * this.fxScale;
        r._dustAcc = (r._dustAcc || 0) + rate * dt;
        while (r._dustAcc > 1) {
          r._dustAcc -= 1;
          const f = r.forward(_v);
          // joueur : derrière le cockpit pour ne pas traverser sa propre caméra
          const off = r.isPlayer ? -7 : 5;
          _v2.set(r.pos.x + f.x * off, r.groundY + 0.3, r.pos.z + f.z * off);
          fx.dust(_v2, r.vel, r.offTrack ? 1.4 : 0.8);
        }
      }
      // fumée / feu des moteurs endommagés
      const d = r.damage;
      for (let k = 0; k < 2; k++) {
        const key = k === 0 ? 'engineL' : 'engineR';
        const h = d.health[key];
        const burning = d.fire[key];
        if (h > 65 && !burning) continue;
        if (!near) continue;
        engineRearWorld(r.model, k, _v);
        const intensity = burning ? 1 : (65 - h) / 65;
        r['_sm' + k] = (r['_sm' + k] || 0) + dt * (6 + intensity * 30);
        while (r['_sm' + k] > 1) {
          r['_sm' + k] -= 1;
          fx.smoke(_v, r.vel, intensity);
        }
        if (burning) fx.fire(_v, r.vel);
      }
    }
  }

  syncAll(dt) {
    const o = this._sync || (this._sync = {});
    for (const r of this.racers) {
      o.levelCockpit = r.isPlayer && this.levelPlayerCockpit;
      o.vr = r.isPlayer && this.inVR;
      r.syncModel(this.time, dt, o);
    }
  }

  results() {
    const L = this.track.length;
    const list = this.racers.map((r) => {
      let t = r.finishTime;
      let est = false;
      if (!r.finished) {
        const remain = this.laps * L - r.distance;
        const avg = Math.max(60, r.distance / Math.max(1, this.time));
        t = this.time + remain / avg;
        est = true;
      }
      return { r, t, est };
    });
    list.sort((a, b) => a.t - b.t);
    return list.map((x, i) => ({
      place: i + 1, id: x.r.id, name: x.r.name, pod: x.r.podDef.name, time: x.t, estimated: x.est,
      best: x.r.bestLap, isPlayer: x.r.isPlayer,
    }));
  }
}
