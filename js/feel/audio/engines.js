// Moteurs : réacteurs du joueur (gauche et droit distincts), adversaires spatialisés avec Doppler, vent et
// souffle du coussin selon le revêtement survolé.
import { clamp, damp, lerp } from '../../util.js';
import { Param, place, placeNow } from './param.js';
import { occlusion } from './acoustics.js';

const SOUND_SPEED = 650; // célérité volontairement élevée : à 800 km/h, la vraie valeur donnerait un Doppler absurde

// Un réacteur du joueur : corps harmonique (deux ondes légèrement désaccordées), grondement une octave dessous,
// sifflement de turbine, granulation de combustion, ratés quand il est abîmé.
export class EngineVoice {
  constructor(ctx, bank, out, side, lite) {
    this.side = side;
    this.rpm = 0.15;
    const osc = (wave) => { const o = ctx.createOscillator(); if (typeof wave === 'string') o.type = wave; else o.setPeriodicWave(wave); return o; };
    const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const mix = gain(1);
    this.body = osc(bank.turbine); this.sub = osc('triangle'); this.whine = osc(bank.whine);
    this.bodyG = gain(0.3); this.subG = gain(0.4); this.whineG = gain(0);
    this.body.connect(this.bodyG).connect(mix);
    this.sub.connect(this.subG).connect(mix);
    this.detune = lite ? null : osc(bank.turbine);
    if (this.detune) { this.detuneG = gain(0.22); this.detune.connect(this.detuneG).connect(mix); }
    const grain = (this.grain = ctx.createBufferSource());
    grain.buffer = bank.grain; grain.loop = true;
    this.grainG = gain(0.2);
    grain.connect(this.grainG).connect(mix);
    const shaper = ctx.createWaveShaper(); shaper.curve = bank.curve;
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = 1.1;
    // le sifflement évite la saturation et le filtre : il reste pur
    this.miss = gain(1);
    this.out = gain(0);
    mix.connect(shaper).connect(this.lp).connect(this.miss).connect(this.out);
    this.whine.connect(this.whineG).connect(this.miss);
    this.missSrc = ctx.createBufferSource(); this.missSrc.buffer = bank.misfire; this.missSrc.loop = true;
    this.missG = gain(0);
    this.missSrc.connect(this.missG).connect(this.miss.gain);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = side * 0.5; this.out.connect(p).connect(out); } else this.out.connect(out);
    this.body.start(); this.sub.start(); this.whine.start(); if (this.detune) this.detune.start();
    grain.start(0, side > 0 ? 0.7 : 0); this.missSrc.start(0, side > 0 ? 1.3 : 0);
    this.P = {
      body: new Param(this.body.frequency, 0.003), det: this.detune && new Param(this.detune.frequency, 0.003), sub: new Param(this.sub.frequency, 0.003),
      whine: new Param(this.whine.frequency, 0.003), whineG: new Param(this.whineG.gain, 0.03), grain: new Param(grain.playbackRate, 0.005),
      grainG: new Param(this.grainG.gain, 0.03), bodyG: new Param(this.bodyG.gain, 0.03), lp: new Param(this.lp.frequency, 0.02), miss: new Param(this.missG.gain, 0.05), out: new Param(this.out.gain, 0.02),
    };
  }

  update(dt, t, p, zoneGain) {
    const left = this.side < 0, d = p.damage;
    const h = (left ? d.health.engineL : d.health.engineR) / 100, fire = left ? d.fire.engineL : d.fire.engineR;
    const lever = p.destroyed ? 0 : left ? p.leverL : p.leverR;
    const sp = clamp(Math.abs(p.speed) / 230, 0, 1.25);
    // régime : monte vite, redescend plus lentement, plafonne quand le réacteur est abîmé
    let want = 0.14 + 0.5 * sp + 0.26 * lever + (p.boost ? 0.16 : 0);
    if (p.airborne) want += 0.08;       // sans charge sous le coussin, la turbine s'emballe
    want *= 0.55 + 0.45 * h;
    if (p.destroyed) want = 0;
    this.rpm = damp(this.rpm, want, want > this.rpm ? 5.5 : 2.6, dt);
    const r = this.rpm;
    const load = clamp(lever * 0.8 + (p.boost ? 0.5 : 0), 0, 1.3);
    const hot = clamp((d.heat - 60) / 40, 0, 1);
    // les deux réacteurs ne tournent jamais exactement au même régime : battement naturel
    const f = (32 + 112 * r) * (left ? 1 : 1.013) * (1 + hot * 0.012 * Math.sin(t * 31));
    const P = this.P;
    P.body.to(f, t, 0.04);
    if (P.det) P.det.to(f * 1.0065 + 0.35, t, 0.04);
    P.sub.to(f * 0.5, t, 0.04);
    P.whine.to(f * 10.6 + 500 * r, t, 0.05);
    P.whineG.to((0.012 + 0.05 * r * r) * h + hot * 0.03, t, 0.06);
    P.grain.to(0.45 + 1.35 * r, t, 0.05);
    P.grainG.to(0.12 + 0.34 * load + (1 - h) * 0.3 + (fire ? 0.25 : 0), t, 0.05);
    P.bodyG.to(0.2 + 0.16 * load, t, 0.05);
    P.lp.to(240 + 1500 * r + 1700 * load * r + 900 * hot, t, 0.05);
    P.miss.to(h <= 0.02 ? 0.95 : fire ? 0.85 : clamp((0.5 - h) * 1.7, 0, 0.8), t, 0.08);
    P.out.to(p.destroyed ? 0 : (0.2 + 0.16 * load + 0.1 * r) * (h <= 0.02 ? 0.4 : 1) * zoneGain, t, 0.05);
  }
}

// Voix d'adversaire : une réserve de quelques voix seulement, attribuées aux pods les plus proches.
export class RivalVoice {
  constructor(ctx, bank, out, k, hrtf) {
    this.ctx = ctx;
    this.o = ctx.createOscillator(); this.o.setPeriodicWave(bank.turbine);
    this.grain = ctx.createBufferSource(); this.grain.buffer = bank.grain; this.grain.loop = true;
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 900;
    this.g = ctx.createGain(); this.g.gain.value = 0;
    const gg = ctx.createGain(); gg.gain.value = 0.7;
    const og = ctx.createGain(); og.gain.value = 0.5;
    const pn = (this.pn = ctx.createPanner());
    pn.panningModel = hrtf ? 'HRTF' : 'equalpower';
    pn.distanceModel = 'inverse'; pn.refDistance = 11; pn.maxDistance = 1500; pn.rolloffFactor = 1.25;
    this.o.connect(og).connect(this.lp); this.grain.connect(gg).connect(this.lp);
    this.lp.connect(this.g).connect(pn).connect(out);
    this.o.start(); this.grain.start(0, k * 0.37);
    this.racer = null; this.next = null; this.fade = 0;
    this.occ = 0; this.occNow = 0;
    this.F = new Param(this.o.frequency, 0.003); this.R = new Param(this.grain.playbackRate, 0.005);
    this.L = new Param(this.lp.frequency, 0.03); this.G = new Param(this.g.gain, 0.02);
  }

  // Changement de pod suivi : la voix se tait, saute à la nouvelle position, puis revient.
  assign(r) {
    if (r === this.racer && !this.next) return;
    if (!this.racer) { this.racer = r; this.jump = true; return; }
    if (r !== this.next) { this.next = r; this.fade = 0.12; }
  }

  update(dt, t, listener) {
    if (this.next) {
      this.fade -= dt;
      this.G.to(0, t, 0.025);
      if (this.fade > 0) return;
      this.racer = this.next;
      this.next = null; this.jump = true;
    }
    const r = this.racer;
    if (!r) return;
    const dx = listener.pos.x - r.pos.x, dy = listener.pos.y - r.pos.y, dz = listener.pos.z - r.pos.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    if (this.jump) { placeNow(this.pn, r.pos.x, r.pos.y, r.pos.z, t); this.jump = false; this.occNow = this.occ; } else place(this.pn, r.pos.x, r.pos.y, r.pos.z, t);
    // effet Doppler : vitesses de la source et de l'auditeur projetées sur la ligne qui les joint
    const vs = (r.vel.x * dx + r.vel.z * dz) / dist, vl = (listener.vel.x * dx + listener.vel.z * dz) / dist;
    const dop = clamp((SOUND_SPEED - vl) / (SOUND_SPEED - vs), 0.55, 1.9);
    this.occNow = damp(this.occNow, this.occ, 7, dt);
    const k = clamp(r.speed / 230, 0, 1.2), clear = 1 - this.occNow;
    this.F.to((36 + 86 * k + 14 * r.throttle + (r.voicePitch || 0)) * dop, t, 0.04);
    this.R.to((0.5 + 1.05 * k) * dop, t, 0.04);
    this.L.to((420 + 1500 * k) * lerp(0.28, 1, clear) * clamp(1.15 - dist / 900, 0.3, 1), t, 0.06);
    this.G.to(r.destroyed || dist > 700 ? 0 : 0.8 * lerp(0.5, 1, clear), t, 0.05);
  }
}

// Répartit les voix entre les adversaires : les plus proches d'abord, avec une marge pour éviter les allers-retours.
export function shareVoices(voices, racers, listener, order) {
  order.length = 0;
  for (const r of racers) {
    if (r.isPlayer) continue;
    r._hear = (r.pos.x - listener.pos.x) ** 2 + (r.pos.z - listener.pos.z) ** 2;
    if (r.destroyed) r._hear += 1e6;
    if (voices.some((v) => (v.next || v.racer) === r)) r._hear *= 0.75;
    order.push(r);
  }
  order.sort((a, b) => a._hear - b._hear);
  const n = Math.min(voices.length, order.length);
  for (let k = 0; k < n; k++) {
    const r = order[k];
    if (voices.some((v) => (v.next || v.racer) === r)) continue;
    const free = voices.find((v) => { const c = v.next || v.racer; return !c || order.indexOf(c) >= n; });
    if (free) free.assign(r);
  }
}

const A = {}, B = {};
export function updateOcclusion(voice, track, listener, hint) {
  const r = voice.racer;
  if (!r || hint < 0) return;
  A.x = r.pos.x; A.z = r.pos.z; A.i = Math.max(0, r.hint);
  B.x = listener.pos.x; B.z = listener.pos.z; B.i = hint;
  voice.occ = r._hear > 400 * 400 ? 0.5 : occlusion(track, A, B);
}

// Souffle du coussin d'air selon la matière : [fréquence, résonance, niveau]
const HOVER = {
  sand: [1900, 0.5, 0.2], dirt: [900, 0.6, 0.17], rock: [1250, 0.9, 0.14], grass: [2600, 0.5, 0.15], snow: [3300, 0.4, 0.17],
  ice: [4200, 2.4, 0.15], salt: [2900, 0.8, 0.17], metal: [620, 3.5, 0.2], water: [760, 0.5, 0.3], lava: [260, 0.7, 0.3], void: [300, 0.6, 0.02],
};

// Vent relatif, chuintement des filets d'air, coussin et raclage : un seul bruit rose, quatre filtres.
export class AirVoice {
  constructor(ctx, bank, out) {
    const src = ctx.createBufferSource();
    src.buffer = bank.pink; src.loop = true;
    const branch = (type, f, q) => {
      const b = ctx.createBiquadFilter(), g = ctx.createGain();
      b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0;
      src.connect(b).connect(g).connect(out);
      return { f: new Param(b.frequency, 0.02), q: new Param(b.Q, 0.05), g: new Param(g.gain, 0.02) };
    };
    this.wind = branch('bandpass', 300, 0.6);
    this.hiss = branch('highpass', 3200, 0.7);
    this.hover = branch('bandpass', 1500, 0.6);
    this.scrape = branch('bandpass', 2300, 2.2);
    src.start();
  }

  update(t, p, tunnel, scrapeMetal) {
    const sp = Math.abs(p.speed), k = clamp(sp / 230, 0, 1.3), d = 1 - 0.35 * p.draft; // sillage : moins de vent
    this.wind.g.to(0.85 * k * k * (tunnel ? 1.25 : 1) * d, t, 0.1);
    this.wind.f.to((240 + sp * 6.5) * (tunnel ? 1.4 : 1) * (0.8 + 0.2 * d), t, 0.1);
    this.hiss.g.to(0.4 * Math.max(0, k - 0.45) * (p.boost ? 1.7 : 1) * d, t, 0.1);
    const s = HOVER[p.surface] || HOVER.sand, high = clamp(1 - (p.pos.y - p.groundY - 1.7) / 6, 0, 1);
    this.hover.f.to(s[0] * (0.75 + 0.5 * k), t, 0.12);
    this.hover.q.to(s[1], t, 0.12);
    this.hover.g.to(s[2] * 2 * clamp(k * 1.6, 0.12, 1) * high * (p.destroyed ? 0 : 1), t, 0.08);
    this.scrape.f.to(scrapeMetal ? 3100 : 1500, t, 0.1);
    this.scrape.g.to(p.scraping > 0.5 && sp > 20 ? 0.9 : 0, t, 0.03);
  }
}
