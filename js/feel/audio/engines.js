// Moteurs : réacteurs du joueur (gauche et droit distincts), postcombustion et feu, adversaires avec Doppler, vent et
// souffle du coussin selon le revêtement survolé. Les boucles viennent de enginesynth.js : ici, on ne fait que doser.
import { clamp, damp, lerp } from '../../util.js';
import { Param, coarse } from './param.js';
import { occlusion } from './acoustics.js';
import { BANDS, Regime, bandMix, firing } from './enginesynth.js';
import { falloff, locate } from './space.js';

const SOUND_SPEED = 650; // célérité volontairement élevée : à 800 km/h, la vraie valeur donnerait un Doppler absurde
const mk = (ctx) => ({
  gain: (v) => { const g = ctx.createGain(); g.gain.value = v; return g; },
  pan: (v) => { if (!ctx.createStereoPanner) return ctx.createGain(); const p = ctx.createStereoPanner(); p.pan.value = v; coarse(p.pan); return p; },
  filter: (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; for (const x of [b.frequency, b.Q, b.gain, b.detune]) coarse(x); return b; },
});

// Boucle et son volume. Muette, elle est débranchée : une boucle à volume nul coûte autant qu'une boucle audible.
class Layer {
  constructor(ctx, bank, name, dest, frac = 0) {
    this.g = ctx.createGain(); this.g.gain.value = 0;
    this.g.connect(dest);
    this.src = bank.loop(name, frac);
    this.gain = new Param(this.g.gain, 0.01); this.rate = new Param(this.src.playbackRate, 0.002);
    this.wired = false; this.quiet = 0;
  }

  to(v, t, tau) {
    if (v < 0.004) {
      v = 0;
      if (this.wired && this.gain.v === 0 && t > this.quiet) { this.src.disconnect(); this.wired = false; }
    } else if (!this.wired) { this.src.connect(this.g); this.wired = true; }
    if (v > 0) this.quiet = t + 0.3 + tau * 8; // le temps que le fondu soit vraiment fini
    this.gain.to(v, t, tau);
  }
}

// Un réacteur du joueur : cinq boucles d'allumage (une par bande de régime) fondues entre elles, pétarades au lâcher
// des gaz, sifflement de turbine, ratés quand il est abîmé.
export class EngineVoice {
  constructor(ctx, bank, out, side) {
    this.side = side;
    this.regime = new Regime();
    this.rpm = 0;
    this.mix = [];
    const { gain, pan, filter } = mk(ctx), sum = gain(1), start = side > 0 ? 0.37 : 0;
    this.bands = BANDS.map((f, k) => new Layer(ctx, bank, 'eng' + k, sum, start));
    this.crackle = new Layer(ctx, bank, 'crackle', sum, start);
    const lp = filter('lowpass', 800, 0.8), miss = gain(1), end = gain(0), p = pan(side * 0.42);
    sum.connect(lp).connect(miss).connect(end).connect(p).connect(out);
    // la turbine évite le filtre : elle reste pure, et trahit le régime même sur un petit haut-parleur
    const w = (this.whine = ctx.createOscillator()), wg = gain(0);
    w.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(5), new Float32Array([0, 1, 0.3, 0.1, 0.16])));
    w.connect(wg).connect(miss); w.start();
    this.miss = new Layer(ctx, bank, 'misfire', miss.gain, start);
    this.P = {
      lp: new Param(lp.frequency, 0.02), out: new Param(end.gain, 0.015),
      whine: new Param(w.frequency, 0.003), whineG: new Param(wg.gain, 0.03),
    };
  }

  update(dt, t, p, zoneGain) {
    const left = this.side < 0, d = p.damage, P = this.P;
    const h = (left ? d.health.engineL : d.health.engineR) / 100, fire = left ? d.fire.engineL : d.fire.engineR;
    const lever = p.destroyed ? 0 : clamp(left ? p.leverL : p.leverR, 0, 1), boost = p.boost && !p.destroyed;
    const r = (this.rpm = this.regime.update(dt, { speed: p.speed, lever, boost, airborne: p.airborne, health: h, dead: p.destroyed, brake: p.brake }));
    const load = clamp(lever + (boost ? 0.35 : 0), 0, 1.35), hot = clamp((d.heat - 60) / 40, 0, 1), sick = clamp((0.6 - h) * 1.6, 0, 1);
    // les deux réacteurs ne tournent jamais au même régime : l'écart fait battre les graves 2 à 6 fois par seconde
    // (vrombissement ; plus serré, le battement lent passerait pour des coupures) ; abîmé, le régime tremble
    const f = firing(r) * (left ? 1 : 1.035) * (1 + hot * 0.012 * Math.sin(t * 31) + (sick + (fire ? 0.5 : 0)) * 0.035 * Math.sin(t * 23 + this.side) * Math.sin(t * 7.3));
    bandMix(f, this.mix);
    for (let k = 0; k < BANDS.length; k++) {
      this.bands[k].to(this.mix[k], t, 0.03);
      if (this.mix[k] > 0) this.bands[k].rate.to(f / BANDS[k], t, 0.03);
    }
    this.crackle.to(1.5 * this.regime.lift * clamp(r * 1.6, 0, 1) + 0.5 * sick + (fire ? 0.35 : 0), t, 0.03);
    P.lp.to(420 + 1500 * r + (900 + 6200 * r) * load * load + 2500 * this.regime.lift + 900 * hot, t, 0.04);
    P.whine.to(520 + 3300 * r, t, 0.05);
    P.whineG.to((0.012 + 0.04 * r * r * (0.5 + 0.5 * load)) * (0.3 + 0.7 * h) + hot * 0.03, t, 0.06);
    // un moteur malade tousse, il ne coupe pas : la profondeur des ratés reste bornée
    this.miss.to(h <= 0.02 ? 0.5 : fire ? 0.4 : 0.4 * sick, t, 0.08);
    P.out.to(p.destroyed ? 0.16 * clamp(r * 4, 0.12, 1) : (0.42 + 0.34 * load + 0.24 * r) * (h <= 0.02 ? 0.45 : 1) * zoneGain, t, 0.05);
  }
}

// Ce qui brûle et ce qui frotte : postcombustion du boost (au centre), incendie de chaque réacteur, tôle contre paroi.
export class FlameVoice {
  constructor(ctx, bank, engineBus, sfxBus) {
    const { pan, filter } = mk(ctx);
    const lp = filter('lowpass', 3000);
    lp.connect(engineBus);
    this.burn = new Layer(ctx, bank, 'burner', lp); this.burnLp = new Param(lp.frequency, 0.02);
    this.fires = [-1, 1].map((s) => { const p = pan(s * 0.6); p.connect(sfxBus); return new Layer(ctx, bank, 'fire', p, s > 0 ? 0.5 : 0); });
    this.scrape = new Layer(ctx, bank, 'scrape', sfxBus);
    this.on = 0;
  }

  update(dt, t, p, metal) {
    const alive = !p.destroyed, k = clamp(Math.abs(p.speed) / 230, 0, 1.3), boost = alive && p.boost;
    this.on = damp(this.on, boost ? 1 : 0, boost ? 14 : 5, dt);
    this.burn.to(this.on < 0.01 ? 0 : 1.15 * this.on, t, 0.03);
    this.burn.rate.to(0.8 + 0.3 * k + 0.12 * this.on, t, 0.08);
    this.burnLp.to(500 + 6500 * this.on, t, 0.04);
    this.fires[0].to(p.damage.fire.engineL && alive ? 0.75 : 0, t, 0.12);
    this.fires[1].to(p.damage.fire.engineR && alive ? 0.75 : 0, t, 0.12);
    const rub = alive && p.scraping > 0.5 && Math.abs(p.speed) > 12;
    this.scrape.to(rub ? 0.55 + 0.55 * clamp(k, 0, 1) : 0, t, rub ? 0.02 : 0.06);
    this.scrape.rate.to((metal ? 1.05 : 0.72) + 0.4 * k, t, 0.06);
  }
}

const W = {};
// Voix d'adversaire : une réserve de quelques voix seulement, attribuées aux pods les plus proches.
export class RivalVoice {
  constructor(ctx, bank, out, k) {
    const { gain, pan, filter } = mk(ctx), g = gain(0), lp = filter('lowpass', 900), p = pan(0);
    this.low = new Layer(ctx, bank, 'eng1', lp, k * 0.17); this.high = new Layer(ctx, bank, 'eng3', lp, k * 0.23);
    lp.connect(g).connect(p).connect(out);
    this.racer = null; this.next = null; this.fade = 0;
    this.occ = 0; this.occNow = 0; this.rpm = 0.3;
    this.L = new Param(lp.frequency, 0.03); this.G = new Param(g.gain, 0.01); this.pan = p.pan ? new Param(p.pan, 0.01) : { to() {} };
  }

  // Changement de pod suivi : la voix se tait, saute à la nouvelle position, puis revient.
  assign(r) {
    if (r === this.racer && !this.next) return;
    if (!this.racer) { this.racer = r; return; }
    if (r !== this.next) { this.next = r; this.fade = 0.12; }
  }

  update(dt, t, listener) {
    if (this.next) {
      this.fade -= dt;
      this.G.to(0, t, 0.025);
      if (this.fade > 0) return;
      this.racer = this.next;
      this.next = null; this.occNow = this.occ;
    }
    const r = this.racer;
    if (!r) return;
    const { dist, pan, back } = locate(listener, r.pos, W), dx = listener.pos.x - r.pos.x, dz = listener.pos.z - r.pos.z;
    // effet Doppler : vitesses de la source et de l'auditeur projetées sur la ligne qui les joint
    const vs = (r.vel.x * dx + r.vel.z * dz) / dist, vl = (listener.vel.x * dx + listener.vel.z * dz) / dist;
    const dop = clamp((SOUND_SPEED - vl) / (SOUND_SPEED - vs), 0.55, 1.9);
    this.occNow = damp(this.occNow, this.occ, 7, dt);
    const k = clamp(r.speed / 230, 0, 1.2), clear = 1 - this.occNow;
    this.rpm = damp(this.rpm, 0.16 + 0.55 * k + 0.22 * r.throttle, 4, dt);
    const f = firing(this.rpm) * dop * 2 ** ((r.voicePitch || 0) / 12), u = clamp(Math.log(f / BANDS[1]) / Math.log(BANDS[3] / BANDS[1]), 0, 1);
    this.low.rate.to(f / BANDS[1], t, 0.04); this.high.rate.to(f / BANDS[3], t, 0.04);
    const on = r.destroyed || dist > 700 ? 0 : 1;
    this.low.to(on * Math.cos(u * Math.PI / 2), t, 0.05); this.high.to(on * Math.sin(u * Math.PI / 2), t, 0.05);
    this.pan.to(pan, t, 0.03);
    this.L.to((700 + 4200 * k) * lerp(0.2, 1, clear) * (1 - 0.35 * back) * clamp(1.1 - dist / 420, 0.16, 1), t, 0.06);
    this.G.to(on * 1.05 * falloff(dist, 10, 1.15) * lerp(0.5, 1, clear), t, 0.04);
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

// Vent relatif, chuintement des filets d'air, coussin : un seul bruit rose, trois filtres. Il habille le moteur, sans le couvrir.
export class AirVoice {
  constructor(ctx, bank, out) {
    const { gain, filter } = mk(ctx), split = gain(1.5);
    bank.loop('pink').connect(split);
    const branch = (type, f, q) => {
      const b = filter(type, f, q), g = gain(0);
      split.connect(b).connect(g).connect(out);
      return { f: new Param(b.frequency, 0.02), q: new Param(b.Q, 0.05), g: new Param(g.gain, 0.02) };
    };
    this.wind = branch('bandpass', 300, 0.6);
    this.hiss = branch('highpass', 3200, 0.7);
    this.hover = branch('bandpass', 1500, 0.6);
  }

  update(t, p, tunnel) {
    const sp = Math.abs(p.speed), k = clamp(sp / 230, 0, 1.3), d = 1 - 0.35 * p.draft; // sillage : moins de vent
    this.wind.g.to(0.85 * k * k * (tunnel ? 1.25 : 1) * d, t, 0.1);
    this.wind.f.to((240 + sp * 6.5) * (tunnel ? 1.4 : 1) * (0.8 + 0.2 * d), t, 0.1);
    this.hiss.g.to(0.4 * Math.max(0, k - 0.45) * (p.boost ? 1.7 : 1) * d, t, 0.1);
    const s = HOVER[p.surface] || HOVER.sand, high = clamp(1 - (p.pos.y - p.groundY - 1.7) / 6, 0, 1);
    this.hover.f.to(s[0] * (0.75 + 0.5 * k), t, 0.12);
    this.hover.q.to(s[1], t, 0.12);
    this.hover.g.to(s[2] * 2 * clamp(k * 1.6, 0.12, 1) * high * (p.destroyed ? 0 : 1), t, 0.08);
  }
}
