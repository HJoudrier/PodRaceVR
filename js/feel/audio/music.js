// Musique adaptative procédurale. Au départ d'une course, chaque couche (nappe, basse, arpège, percussions,
// mélodie, tension) est composée d'après le circuit puis rendue une seule fois hors ligne, en boucles de même
// durée. Pendant la course il ne reste que des boucles synchrones dont on règle le volume : coût négligeable.
import { mulberry32, clamp, damp } from '../../util.js';
import { Param } from './param.js';

const MODES = {
  dorien: [0, 2, 3, 5, 7, 9, 10], mineur: [0, 2, 3, 5, 7, 8, 10], phrygien: [0, 1, 3, 5, 7, 8, 10], lydien: [0, 2, 4, 6, 7, 9, 11], mixo: [0, 2, 4, 5, 7, 9, 10],
};
// Couleur musicale par circuit : [mode, tonique (MIDI), tempo]
const STYLE = {
  oumzara: ['phrygien', 38, 112], kaldrun: ['mineur', 36, 104], tirnavel: ['dorien', 41, 108], orokhal: ['phrygien', 35, 116], ayurelle: ['lydien', 41, 106],
  nexahl: ['mineur', 40, 122], marlowai: ['mineur', 38, 110], moorvash: ['dorien', 37, 100], karrokhesh: ['phrygien', 40, 114], elorun: ['lydien', 43, 104],
  hukkaroth: ['dorien', 38, 106], ruxhal: ['mineur', 39, 112], halkarim: ['phrygien', 41, 116], tahuriki: ['mixo', 43, 108], ixmaru: ['dorien', 40, 112], hyphael: ['lydien', 38, 110],
  nerevoss: ['phrygien', 36, 118], orbea: ['lydien', 40, 124], cascavel: ['mixo', 41, 120], ossuaria: ['phrygien', 38, 110], chronaxis: ['mineur', 37, 126], tempestria: ['mineur', 39, 120],
};
// degrés de la gamme par mesure (8 mesures)
const PROGRESSIONS = [[0, 0, 5, 5, 3, 3, 6, 6], [0, 0, 2, 2, 5, 5, 6, 4], [0, 0, 6, 6, 5, 5, 4, 4], [0, 3, 0, 3, 5, 6, 0, 0]];
const hz = (m) => 440 * 2 ** ((m - 69) / 12);

// Partition : listes de notes { t (en doubles croches), len, midi, v } par couche. Fonction pure, testable.
export function compose(id) {
  const [mode, root, bpm] = STYLE[id] || STYLE.oumzara;
  let seed = 11;
  for (let i = 0; i < id.length; i++) seed = (seed * 33 + id.charCodeAt(i)) | 0;
  const rnd = mulberry32(seed), sc = MODES[mode];
  const deg = (d, oct = 0) => root + 12 * (oct + Math.floor(d / 7)) + sc[((d % 7) + 7) % 7];
  const prog = PROGRESSIONS[Math.floor(rnd() * PROGRESSIONS.length)];
  const out = { bpm, bars: 8, pad: [], bass: [], arp: [], lead: [], tension: [] };
  const arpShape = [0, 2, 4, 7, 4, 2, 9, 4], skip = Math.floor(rnd() * 8);
  const groove = [1, 0, 0, 0.7, 0, 0, 0.8, 0, 1, 0, 0, 0.6, 0, 0.5, 0.8, 0];
  let line = 7 + Math.floor(rnd() * 5);
  for (let b = 0; b < 8; b++) {
    const c = prog[b], t0 = b * 16;
    if (b === 0 || prog[b - 1] !== c) {
      let n = 1;
      while (b + n < 8 && prog[b + n] === c) n++;
      for (const k of [0, 2, 4, 8]) out.pad.push({ t: t0, len: n * 16, midi: deg(c + k, 1), v: k === 8 ? 0.5 : 0.8 });
    }
    for (let s = 0; s < 16; s++) {
      if (groove[s]) out.bass.push({ t: t0 + s, len: 1.7, midi: deg(c + (s === 14 ? 4 : 0), 0), v: groove[s] });
      if ((s + skip) % 8 !== 5) out.arp.push({ t: t0 + s, len: 1.4, midi: deg(c + arpShape[(s + b * 3) % 8], 2), v: s % 4 === 0 ? 1 : 0.55 + rnd() * 0.2 });
    }
    // mélodie : phrases de deux mesures, marche aléatoire ramenée vers les notes de l'accord
    if (b % 4 !== 3) {
      let s = rnd() < 0.4 ? 2 : 0;
      while (s < 14) {
        const len = [2, 3, 4, 6][Math.floor(rnd() * 4)];
        if (rnd() < 0.78) out.lead.push({ t: t0 + s, len, midi: deg(s === 0 ? c + 7 : line, 2), v: 0.7 + rnd() * 0.3 });
        line = clamp(line + Math.floor(rnd() * 5) - 2, 5, 14);
        s += len;
      }
    }
    for (const s of [0, 6, 12]) out.tension.push({ t: t0 + s, len: 5, midi: deg(b % 2 ? 1 : 0, 1) + (s === 12 ? 1 : 0), v: 0.8 });
  }
  return out;
}

// Rendu d'une couche dans un OfflineAudioContext (exécuté par le navigateur hors du fil principal).
// rms : niveau moyen auquel la couche est ramenée (équilibre du mélange, indépendant du circuit).
const LAYERS = {
  pad: { sr: 22050, bars: 8, rms: 0.1 }, bass: { sr: 22050, bars: 8, rms: 0.11 }, arp: { sr: 22050, bars: 8, rms: 0.065 }, lead: { sr: 22050, bars: 8, rms: 0.085 },
  tension: { sr: 22050, bars: 8, rms: 0.09 }, drums: { sr: 44100, bars: 1, rms: 0.1 }, drive: { sr: 44100, bars: 2, rms: 0.075 },
};

async function renderLayer(name, song) {
  const OAC = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  const L = LAYERS[name], six = 15 / song.bpm;
  // durée d'une mesure entière en échantillons, identique (au facteur 2 près) pour toutes les couches
  const bar = Math.round(six * 16 * 22050) / 22050, step = bar / 16, tail = 1.2;
  let sr = L.sr, ctx;
  try { ctx = new OAC(1, Math.ceil((bar * L.bars + tail) * sr), sr); } catch (e) { sr = 44100; ctx = new OAC(1, Math.ceil((bar * L.bars + tail) * sr), sr); } // Safari ancien
  const master = ctx.createGain(); master.connect(ctx.destination);
  const env = (t, a, v, end, curve) => { const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.setTargetAtTime(0, t + Math.max(a, end - curve * 3), curve); return g; };
  const osc = (type, f, t, end, det = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.start(t); o.stop(end); return o; };
  const lowpass = (f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = f; b.Q.value = q; return b; };

  if (name === 'pad') {
    const lp = lowpass(620); lp.connect(master);
    for (const n of song.pad) {
      const t = n.t * step, end = t + n.len * step, g = env(t, 0.9, 0.09 * n.v, end + 0.3, 0.28); g.connect(lp);
      for (const d of [-7, 6]) osc('sawtooth', hz(n.midi), t, end + 1, d).connect(g);
    }
  } else if (name === 'bass') {
    const lp = lowpass(330, 2.5); lp.connect(master);
    for (const n of song.bass) {
      const t = n.t * step, end = t + n.len * step, g = env(t, 0.008, 0.4 * n.v, end, 0.06); g.connect(lp);
      osc('sawtooth', hz(n.midi), t, end + 0.3).connect(g); osc('sine', hz(n.midi), t, end + 0.3).connect(g);
    }
  } else if (name === 'arp') {
    const lp = lowpass(1900, 1.5), dl = ctx.createDelay(1), fb = ctx.createGain();
    dl.delayTime.value = step * 3; fb.gain.value = 0.3;
    lp.connect(master); lp.connect(dl); dl.connect(fb); fb.connect(master);
    for (const n of song.arp) { const t = n.t * step, end = t + n.len * step, g = env(t, 0.005, 0.2 * n.v, t + 0.1, 0.07); g.connect(lp); osc('triangle', hz(n.midi), t, end + 0.4).connect(g); osc('square', hz(n.midi), t, end + 0.4, 5).connect(g); }
  } else if (name === 'lead') {
    const lp = lowpass(2300), dl = ctx.createDelay(1), fb = ctx.createGain();
    dl.delayTime.value = step * 6; fb.gain.value = 0.32;
    lp.connect(master); lp.connect(dl); dl.connect(fb); fb.connect(master);
    for (const n of song.lead) { const t = n.t * step, end = t + n.len * step, g = env(t, 0.03, 0.2 * n.v, end, 0.12); g.connect(lp); osc('triangle', hz(n.midi), t, end + 0.6).connect(g); osc('sawtooth', hz(n.midi), t, end + 0.6, -8).connect(g); }
  } else if (name === 'tension') {
    const lp = lowpass(900, 3); lp.connect(master);
    for (const n of song.tension) { const t = n.t * step, end = t + n.len * step, g = env(t, 0.01, 0.3 * n.v, end, 0.14); g.connect(lp); osc('sawtooth', hz(n.midi), t, end + 0.6).connect(g); osc('square', hz(n.midi) * 1.004, t, end + 0.6).connect(g); }
  } else {
    // percussions : bruit et sinus glissants
    const nb = ctx.createBuffer(1, sr, sr), nd = nb.getChannelData(0), rnd = mulberry32(9);
    for (let i = 0; i < sr; i++) nd[i] = rnd() * 2 - 1;
    const hit = (t, type, f, q, v, dec) => { const s = ctx.createBufferSource(); s.buffer = nb; const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = env(t, 0.002, v, t, dec); s.connect(b).connect(g).connect(master); s.start(t, (t * 7) % 0.5); s.stop(t + dec * 6); };
    const kick = (t, v) => { const o = ctx.createOscillator(), g = env(t, 0.003, v, t, 0.09); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.11); o.connect(g).connect(master); o.start(t); o.stop(t + 0.6); };
    const tom = (t, f, v) => { const o = ctx.createOscillator(), g = env(t, 0.003, v, t, 0.1); o.frequency.setValueAtTime(f * 1.5, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.08); o.connect(g).connect(master); o.start(t); o.stop(t + 0.6); };
    if (name === 'drums') {
      for (const s of [0, 4, 8, 12]) kick(s * step, 0.75);
      for (let s = 0; s < 16; s += 2) hit(s * step, 'highpass', 7500, 0.7, s % 4 === 2 ? 0.26 : 0.12, 0.022);
    } else {
      for (let b = 0; b < 2; b++) {
        const t0 = b * 16;
        for (const s of [4, 12]) hit((t0 + s) * step, 'bandpass', 1700, 0.6, 0.65, 0.055);
        for (let s = 0; s < 16; s++) hit((t0 + s) * step, 'highpass', 9000, 0.7, s % 2 ? 0.1 : 0.05, 0.014);
        for (const [s, f] of b ? [[3, 150], [6, 120], [10, 150], [13, 120], [14, 100], [15, 85]] : [[3, 150], [6, 120], [11, 100], [14, 85]]) tom((t0 + s) * step, f, 0.4);
      }
    }
  }
  const r = await ctx.startRendering(), src = r.getChannelData(0), n = Math.round(bar * L.bars * sr);
  const loop = new Float32Array(n);
  loop.set(src.subarray(0, n));
  for (let i = n; i < src.length; i++) loop[i - n] += src[i]; // les notes qui débordent reviennent au début de la boucle
  let e = 0;
  for (let i = 0; i < n; i++) e += loop[i] * loop[i];
  const g = L.rms / Math.sqrt(e / n + 1e-9);
  for (let i = 0; i < n; i++) loop[i] *= g;
  return { sr, loop };
}

export class Music {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = ctx.createGain(); this.bus.gain.value = 0;
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 14000;
    this.bus.connect(this.lp).connect(out);
    this.gain = new Param(this.bus.gain, 0.01); this.cut = new Param(this.lp.frequency, 0.02);
    this.layers = null;
    this.id = null;
    this.on = false;
    this.energy = 0; this.danger = 0;
  }

  // Compose et rend la musique du circuit (asynchrone, garde la dernière en mémoire).
  async load(id) {
    if (this.id === id) return;
    this.id = id;
    this.unload();
    const song = compose(id), made = {};
    try {
      for (const name of Object.keys(LAYERS)) {
        made[name] = await renderLayer(name, song);
        if (this.id !== id) return; // un autre circuit a été demandé entre-temps
      }
    } catch (e) { this.id = null; return; } // pas d'OfflineAudioContext : course sans musique
    const ctx = this.ctx, t0 = ctx.currentTime + 0.08;
    this.layers = {};
    for (const name in made) {
      const b = ctx.createBuffer(1, made[name].loop.length, made[name].sr);
      b.copyToChannel(made[name].loop, 0);
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = b; src.loop = true; g.gain.value = 0;
      src.connect(g).connect(this.bus);
      src.start(t0);
      this.layers[name] = { src, g, p: new Param(g.gain, 0.02) };
    }
  }

  unload() {
    if (!this.layers) return;
    for (const l of Object.values(this.layers)) { l.src.stop(); l.src.disconnect(); l.g.disconnect(); }
    this.layers = null;
  }

  stop(t) { this.on = false; this.gain.to(0, t, 0.35); }

  // race : état de la course ; paused : musique étouffée, pas coupée
  update(dt, t, race, paused) {
    this.on = true;
    this.gain.to(paused ? 0.45 : 1, t, 0.25);
    if (!this.layers || !race) return;
    const p = race.player, d = p.damage, sp = clamp(Math.abs(p.speed) / 220, 0, 1.1);
    const go = race.state !== 'countdown', last = go && !p.finished && race.displayLap(p) === race.laps && race.laps > 1;
    const trouble = p.destroyed || d.fire.engineL || d.fire.engineR || d.health.hull < 30 ? 1 : d.heat > 80 || d.health.hull < 50 ? 0.5 : 0;
    this.energy = damp(this.energy, go ? sp : 0, 0.8, dt);
    this.danger = damp(this.danger, trouble, 1.2, dt);
    const E = this.energy, D = this.danger, front = p.place <= 2 ? 1 : 0, L = this.layers;
    const end = p.finished ? 1 : 0;
    this.cut.to(paused ? 700 : 2600 + 11000 * clamp(E * 1.2, 0, 1), t, 0.3);
    L.pad.p.to(0.8 - 0.25 * E, t, 0.6);
    L.bass.p.to(go ? 0.75 * clamp(E * 2.2, 0, 1) * (1 - end * 0.5) : 0.18, t, 0.5);
    L.arp.p.to(0.6 * clamp((E - 0.3) * 2.4, 0, 1) * (1 - 0.5 * D), t, 0.6);
    L.drums.p.to(go ? 0.7 * clamp((E - 0.12) * 3, 0, 1) * (1 - end) : 0, t, 0.4);
    L.drive.p.to(0.65 * clamp((E - 0.55) * 3 + (last ? 0.7 : 0), 0, 1) * (1 - end), t, 0.5);
    L.lead.p.to(clamp(0.5 * (front || last ? 1 : 0) * clamp((E - 0.35) * 3, 0, 1) + end * 0.55, 0, 0.6) * (1 - D), t, 0.8);
    L.tension.p.to(0.55 * D * (1 - end), t, 0.4);
  }
}
