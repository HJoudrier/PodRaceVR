// Table de mixage : bus moteurs / air / effets / ambiance / musique / interface, atténuation latérale (ducking),
// limiteur et écrêtage doux en sortie ; réserve de voix pour les bruitages avec priorités.
import { clamp, lerp } from '../../util.js';
import { Param, coarse } from './param.js';
import { SFX } from './sfx.js';
import { occlusion } from './acoustics.js';
import { falloff, locate } from './space.js';

const LEVELS = { engine: 0.6, air: 0.17, sfx: 0.9, ambience: 0.34, music: 0.4, ui: 0.8 };
// Part de l'atténuation que chaque bus accepte : les moteurs s'effacent à peine, jamais assez pour sembler coupés.
const YIELD = { engine: 0.4 };

export class Mixer {
  constructor(ctx) {
    this.ctx = ctx;
    const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    this.master = gain(0.8);
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -8; this.limiter.knee.value = 6; this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.002; this.limiter.release.value = 0.12;
    // écrêtage doux : la sortie ne dépasse jamais 0,97 même si le limiteur laisse passer une attaque
    const clip = ctx.createWaveShaper(), n = 2049, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x); c[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); }
    clip.curve = c;
    this.master.connect(this.limiter).connect(clip).connect(ctx.destination);
    // fondu général du monde (pause, menus), sans toucher à l'interface ni à la musique
    this.world = gain(0);
    this.world.connect(this.master);
    // chaque bus : niveau (réglage), puis atténuation dynamique
    this.bus = {}; this.duckP = {}; this.level = {};
    for (const k of Object.keys(LEVELS)) {
      const b = gain(LEVELS[k]), d = gain(1);
      b.connect(d).connect(k === 'music' || k === 'ui' ? this.master : this.world);
      this.bus[k] = b; this.level[k] = new Param(b.gain); this.duckP[k] = d.gain;
    }
    // les deux réacteurs et la postcombustion saturent ensemble : masse sonore dense, sans pointe à faire plier au limiteur
    const glue = ctx.createWaveShaper(), e = new Float32Array(1025);
    for (let i = 0; i < 1025; i++) e[i] = 0.8 * Math.tanh(((i / 1024) * 2 - 1) * 2.6);
    glue.curve = e;
    this.engineIn = gain(0.5); // la courbe couvre ±1 : on y entre à moitié pour garder de la marge
    this.engineIn.connect(glue).connect(this.bus.engine);
    this.worldP = new Param(this.world.gain, 0.005);
  }

  setLevel(bus, v, t) { this.level[bus].to(LEVELS[bus] * v, t, 0.08); }

  // Atténuation brève d'un groupe de bus pour laisser passer un son important.
  duck(t, depth, hold, buses) {
    if (depth < 0.03) return;
    for (const k of buses) {
      const g = this.duckP[k];
      g.cancelScheduledValues(t);
      g.setTargetAtTime(1 - depth * (YIELD[k] || 1), t, 0.018);
      g.setTargetAtTime(1, t + hold, 0.18);
    }
  }
}

// Voix de bruitage : filtre -> gain -> panoramique. Les noeuds sont créés une fois ; chaque lecture n'ajoute
// qu'une source, seul objet WebAudio non réutilisable.
class Voice {
  constructor(ctx, sfxBus, uiBus) {
    this.f = ctx.createBiquadFilter(); this.f.type = 'lowpass';
    this.g = ctx.createGain();
    this.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    coarse(this.f.frequency); if (this.pan.pan) coarse(this.pan.pan);
    this.f.connect(this.g).connect(this.pan); // branchée au mixage seulement pendant qu'elle joue
    this.outs = { sfx: sfxBus, ui: uiBus };
    this.route = null;
    this.src = null; this.end = 0; this.prio = 0; this.pos = null;
  }
}

const W = {}, A = {}, B = {}, Q = {};
export class SfxPool {
  constructor(ctx, mixer, bank, voices = 12) {
    this.ctx = ctx; this.bank = bank;
    this.last = {}; this.take = {};
    this.voices = Array.from({ length: voices }, () => new Voice(ctx, mixer.bus.sfx, mixer.bus.ui));
    this.track = null; this.listener = null; this.hint = -1;
  }

  pick(prio, t) {
    let best = null, score = Infinity;
    for (const v of this.voices) {
      if (v.end <= t) return v;
      if (v.prio <= prio) { const s = v.prio * 10 + (v.end - t); if (s < score) { best = v; score = s; } }
    }
    return best; // null : toutes les voix jouent plus important, le son est abandonné
  }

  // Suit les sons placés dans le monde pendant que l'auditeur passe devant.
  update(t) {
    for (const v of this.voices) {
      if (v.route && v.end + 0.1 < t) { v.pan.disconnect(); v.route = null; }
      if (!v.pos || v.end <= t || t < v.t0 + 0.02) continue;
      locate(this.listener, v.pos, W);
      if (v.pan.pan) v.pan.pan.setTargetAtTime(W.pan, t, 0.03);
      v.g.gain.setTargetAtTime(v.gain * falloff(W.dist, v.ref), t, 0.03);
    }
  }

  // o : { pos (Vector3) | pan (-1..1), gain, rate, ref (m), delay (s), bus: 'ui' }
  play(name, o = {}) {
    const ctx = this.ctx, t = ctx.currentTime, def = SFX[name];
    const twin = o.pos ? name + '@' : name; // un choc lointain ne doit pas masquer celui du joueur
    if (t - (this.last[twin] ?? -1) < 0.035) return; // même son au même instant : une seule voix
    this.last[twin] = t;
    let gain = o.gain ?? 1, cut = 18000, pan = o.pan || 0;
    const ref = o.ref || 22, placed = o.pos && this.listener;
    if (placed) {
      const { dist } = locate(this.listener, o.pos, W);
      if (dist > 900) return;
      pan = W.pan;
      cut = clamp(20000 - dist * 42, 1500, 18000) * (1 - 0.35 * W.back); // l'air absorbe les aigus
      if (this.track && this.hint >= 0 && dist < 400) {
        A.x = o.pos.x; A.z = o.pos.z; A.i = this.track.query(o.pos.x, o.pos.z, this.hint, Q).index;
        B.x = this.listener.pos.x; B.z = this.listener.pos.z; B.i = this.hint;
        const c = occlusion(this.track, A, B);
        gain *= lerp(1, 0.5, c); cut *= lerp(1, 0.12, c);
      }
    }
    const v = this.pick(def.prio, t);
    if (!v) return;
    const rate = (o.rate || 1) * (o.bus === 'ui' ? 1 : 0.94 + Math.random() * 0.12);
    const busy = v.src && v.end > t, t0 = Math.max(t + (o.delay || 0), busy ? t + 0.012 : t);
    if (busy) { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.003); v.src.stop(t + 0.012); } // voix volée
    v.pos = placed ? { x: o.pos.x, y: o.pos.y, z: o.pos.z } : null;
    v.gain = gain; v.ref = ref; v.t0 = t0;
    if (v.pan.pan) { v.pan.pan.cancelScheduledValues(t0); v.pan.pan.setValueAtTime(clamp(pan, -1, 1), t0); }
    const route = o.bus === 'ui' ? 'ui' : 'sfx';
    if (route !== v.route) { if (v.route) v.pan.disconnect(); v.pan.connect(v.outs[route]); v.route = route; }
    v.f.frequency.cancelScheduledValues(t0); v.f.frequency.setValueAtTime(cut, t0);
    if (!busy) v.g.gain.cancelScheduledValues(t0);
    v.g.gain.setValueAtTime(placed ? gain * falloff(W.dist, ref) : gain, t0);
    // plusieurs prises d'un même bruit : deux chocs de suite ne sonnent jamais pareil
    const takes = def.takes || 1, k = (this.take[name] = takes > 1 ? ((this.take[name] ?? 0) + 1 + Math.floor(Math.random() * (takes - 1))) % takes : 0);
    const s = ctx.createBufferSource();
    s.buffer = this.bank.now(`sfx:${name}:${k}`);
    s.playbackRate.value = rate;
    s.connect(v.f);
    s.start(t0);
    v.src = s; v.prio = def.prio; v.end = t0 + def.dur / rate;
  }
}
