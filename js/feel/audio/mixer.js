// Table de mixage : bus moteurs / effets / ambiance / musique / interface, atténuation latérale (ducking),
// limiteur et écrêtage doux en sortie ; réserve de voix pour les bruitages avec priorités.
import { clamp, lerp } from '../../util.js';
import { Param, placeNow } from './param.js';
import { SFX, SFX_RATE, renderSfx } from './sfx.js';
import { occlusion } from './acoustics.js';

const LEVELS = { engine: 0.34, sfx: 0.75, ambience: 0.42, music: 0.4, ui: 0.8 };

export class Mixer {
  constructor(ctx) {
    this.ctx = ctx;
    const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    this.master = gain(0.8);
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -9; this.limiter.knee.value = 6; this.limiter.ratio.value = 14;
    this.limiter.attack.value = 0.002; this.limiter.release.value = 0.16;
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
    this.worldP = new Param(this.world.gain, 0.005);
  }

  setLevel(bus, v, t) { this.level[bus].to(LEVELS[bus] * v, t, 0.08); }

  // Atténuation brève d'un groupe de bus pour laisser passer un son important.
  duck(t, depth, hold, buses) {
    for (const k of buses) {
      const g = this.duckP[k];
      g.cancelScheduledValues(t);
      g.setTargetAtTime(1 - depth, t, 0.018);
      g.setTargetAtTime(1, t + hold, 0.22);
    }
  }
}

// Voix de bruitage : filtre -> gain -> (panoramique | spatialisation). Les noeuds sont créés une fois ;
// chaque lecture n'ajoute qu'une source, seul objet WebAudio non réutilisable.
class Voice {
  constructor(ctx, mode, sfxBus, uiBus) {
    this.mode = mode;                 // 'hrtf' | '3d' | '2d'
    this.f = ctx.createBiquadFilter(); this.f.type = 'lowpass';
    this.g = ctx.createGain();
    this.f.connect(this.g);
    if (mode === '2d') {
      this.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      this.g.connect(this.pan || sfxBus);
      if (this.pan) this.pan.connect(sfxBus);
      this.tail = this.pan || this.g;
      this.outs = { sfx: sfxBus, ui: uiBus };
      this.route = 'sfx';
    } else {
      const pn = (this.pn = ctx.createPanner());
      pn.panningModel = mode === 'hrtf' ? 'HRTF' : 'equalpower';
      pn.distanceModel = 'inverse'; pn.refDistance = 20; pn.maxDistance = 1500; pn.rolloffFactor = 1;
      this.g.connect(pn).connect(sfxBus);
    }
    this.src = null; this.end = 0; this.prio = 0;
  }
}

export class SfxPool {
  constructor(ctx, mixer, { hrtf = 3, voices3d = 4, voices2d = 5 }) {
    this.ctx = ctx;
    this.buffers = {};
    this.last = {};
    this.queue = Object.keys(SFX);
    const mk = (n, m) => Array.from({ length: n }, () => new Voice(ctx, m, mixer.bus.sfx, mixer.bus.ui));
    this.v3 = mk(hrtf, 'hrtf').concat(mk(voices3d, '3d'));
    this.v2 = mk(voices2d, '2d');
    this.track = null; this.listener = null; this.hint = -1;
  }

  buffer(name) {
    let b = this.buffers[name];
    if (!b) {
      const d = renderSfx(name);
      b = this.buffers[name] = this.ctx.createBuffer(1, d.length, SFX_RATE);
      b.copyToChannel(d, 0);
    }
    return b;
  }

  // Synthétise les sons restants un par un (appelé une fois par image) : pas de gros à-coup au démarrage.
  warm() { if (this.queue.length) this.buffer(this.queue.pop()); }

  pick(list, prio, t, important) {
    let best = null, score = Infinity;
    for (const v of list) {
      if (v.end <= t) { if (v.mode === 'hrtf' && !important) { if (score > 0.5) { best = v; score = 0.5; } } else return v; }
      else if (v.prio <= prio) { const s = 1 + v.prio * 10 + (v.end - t); if (s < score) { best = v; score = s; } }
    }
    return best; // null : toutes les voix jouent plus important, le son est abandonné
  }

  // o : { pos (Vector3) | pan (-1..1), gain, rate, bus: 'ui' }
  play(name, o = {}) {
    const ctx = this.ctx, t = ctx.currentTime, def = SFX[name];
    if (t - (this.last[name] ?? -1) < 0.035) return; // même son au même instant : une seule voix
    this.last[name] = t;
    let far = 0;
    if (o.pos && this.listener) {
      far = Math.hypot(o.pos.x - this.listener.pos.x, o.pos.z - this.listener.pos.z);
      if (far > 900) return;
    }
    const v = this.pick(o.pos ? this.v3 : this.v2, def.prio, t, def.prio >= 2 || far < 60);
    if (!v) return;
    const rate = (o.rate || 1) * (o.bus === 'ui' ? 1 : 0.94 + Math.random() * 0.12);
    const t0 = v.end > t ? t + 0.012 : t;
    if (v.src && v.end > t) { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.003); v.src.stop(t0); } // voix volée
    let gain = o.gain ?? 1, cut = 18000;
    if (o.pos) {
      placeNow(v.pn, o.pos.x, o.pos.y, o.pos.z, t0);
      cut = clamp(20000 - far * 42, 1500, 18000); // l'air absorbe les aigus
      if (this.track && this.hint >= 0 && far < 400) {
        A.x = o.pos.x; A.z = o.pos.z; A.i = this.track.query(o.pos.x, o.pos.z, this.hint, Q).index;
        B.x = this.listener.pos.x; B.z = this.listener.pos.z; B.i = this.hint;
        const c = occlusion(this.track, A, B);
        gain *= lerp(1, 0.5, c); cut *= lerp(1, 0.12, c);
      }
    } else {
      if (v.pan) v.pan.pan.setValueAtTime(clamp(o.pan || 0, -1, 1), t0);
      const route = o.bus === 'ui' ? 'ui' : 'sfx';
      if (route !== v.route) { v.tail.disconnect(); v.tail.connect(v.outs[route]); v.route = route; }
    }
    v.f.frequency.cancelScheduledValues(t0); v.f.frequency.setValueAtTime(cut, t0);
    v.g.gain.setValueAtTime(gain, t0);
    const s = ctx.createBufferSource();
    s.buffer = this.buffer(name);
    s.playbackRate.value = rate;
    s.connect(v.f);
    s.start(t0);
    v.src = s; v.prio = def.prio; v.end = t0 + def.dur / rate;
  }
}
const A = {}, B = {}, Q = {};
