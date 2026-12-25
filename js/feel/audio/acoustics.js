// Acoustique des lieux : zone de réverbération autour de l'auditeur, réponses impulsionnelles générées,
// fondu entre zones, et occlusion / obstruction des sources par les parois du circuit.
import { clamp, lerp } from '../../util.js';
import { impulse } from './dsp.js';
import { Param } from './param.js';

// dur, rt60 (s) ; pre : pré-délai ; gap : distance entre parois (m) ; echoes / echo / keep : échos francs ;
// tail / build : queue diffuse ; bright / damp : aigus et leur extinction ; comb : résonance (Hz) ; send : niveau
export const ZONES = {
  open: { dur: 0.5, rt60: 0.45, pre: 0.012, gap: 60, echoes: 1, echo: 0.3, keep: 0.4, tail: 0.25, build: 0.02, bright: 0.35, damp: 5, comb: 0, send: 0.05 },
  forest: { dur: 0.8, rt60: 0.8, pre: 0.02, gap: 22, echoes: 6, echo: 0.35, keep: 0.75, tail: 0.3, build: 0.06, bright: 0.3, damp: 4, comb: 0, send: 0.12 },
  canyon: { dur: 1.7, rt60: 1.7, pre: 0.03, gap: 26, echoes: 9, echo: 0.9, keep: 0.72, tail: 0.32, build: 0.05, bright: 0.45, damp: 1.8, comb: 0, send: 0.24 },
  city: { dur: 1.4, rt60: 1.3, pre: 0.02, gap: 34, echoes: 7, echo: 1, keep: 0.7, tail: 0.3, build: 0.03, bright: 0.75, damp: 1.6, comb: 0, send: 0.2 },
  tunnel: { dur: 2, rt60: 2.1, pre: 0.006, gap: 13, echoes: 10, echo: 0.6, keep: 0.8, tail: 0.6, build: 0.01, bright: 0.5, damp: 1.3, comb: 92, send: 0.42 },
  ice: { dur: 2.1, rt60: 2.3, pre: 0.008, gap: 15, echoes: 10, echo: 0.8, keep: 0.82, tail: 0.55, build: 0.01, bright: 0.95, damp: 0.7, comb: 131, send: 0.4 },
};

const FOREST = new Set(['tirnavel', 'moorvash', 'hukkaroth', 'ixmaru', 'hyphael']);

export function zoneAt(track, i) {
  const icy = track.def.id === 'kaldrun';
  if (track.tunnel[i]) return icy ? 'ice' : 'tunnel';
  if (track.wallH[i] > 9) return track.theme.wallStyle === 'city' ? 'city' : icy ? 'ice' : 'canyon';
  return FOREST.has(track.def.id) ? 'forest' : 'open';
}

export class Reverb {
  constructor(ctx, out, lite) {
    this.ctx = ctx;
    this.lite = lite;
    this.cache = new Map();
    this.input = ctx.createGain();
    // deux convolueurs : l'un joue la zone courante, l'autre prend la suivante, puis on échange
    this.slots = [0, 1].map(() => {
      const send = ctx.createGain(), conv = ctx.createConvolver();
      send.gain.value = 0;
      this.input.connect(send).connect(conv).connect(out);
      return { send: new Param(send.gain, 0.002), conv, zone: null };
    });
    this.cur = 0;
    this.zone = null;
    this.want = null;
    this.hold = 0;
    this.offT = 0;
  }

  buffer(zone) {
    let b = this.cache.get(zone);
    if (!b) {
      const sr = this.ctx.sampleRate, z = this.lite ? { ...ZONES[zone], dur: Math.min(0.9, ZONES[zone].dur) } : ZONES[zone];
      const d = impulse(sr, z, 5 + zone.length * 13);
      b = this.ctx.createBuffer(2, d[0].length, sr);
      d.forEach((c, k) => b.copyToChannel(c, k));
      this.cache.set(zone, b);
    }
    return b;
  }

  // Prépare d'avance les lieux du circuit : aucun calcul de réponse pendant la course.
  prepare(track) {
    const step = Math.max(1, Math.floor(track.N / 200));
    for (let i = 0; i < track.N; i += step) this.buffer(zoneAt(track, i));
  }

  update(dt, zone, t) {
    // l'ancien convolueur reçoit un vrai zéro une fois le fondu fini : le navigateur cesse alors de le calculer
    if (this.offT > 0 && (this.offT -= dt) <= 0) this.slots[1 - this.cur].send.p.setValueAtTime(0, t);
    if (zone !== this.want) { this.want = zone; this.hold = 0.12; }
    this.hold -= dt;
    if (this.want === this.zone || (this.hold > 0 && this.zone)) return;
    const next = this.slots[1 - this.cur], old = this.slots[this.cur];
    if (next.zone !== zone) { next.conv.buffer = this.buffer(zone); next.zone = zone; }
    next.send.to(ZONES[zone].send, t, 0.12);
    old.send.to(0, t, 0.18);
    this.cur = 1 - this.cur;
    this.zone = zone;
    this.offT = 1.2;
  }
}

const q = {};
// Part du trajet son -> oreille bouchée par le décor : 0 = libre, 1 = complètement masqué.
// a, b : { x, z, i (indice de piste) }. Trois points du segment sont projetés sur la piste : s'ils sortent
// du couloir là où il y a des parois, le son traverse la roche. Un tunnel isole de l'extérieur.
export function occlusion(track, a, b) {
  let o = 0;
  if (!track.tunnel[a.i] !== !track.tunnel[b.i]) o = 0.55;
  let di = b.i - a.i;
  if (di > track.N / 2) di -= track.N; else if (di < -track.N / 2) di += track.N;
  for (let k = 1; k <= 3; k++) {
    const u = k / 4;
    track.query(lerp(a.x, b.x, u), lerp(a.z, b.z, u), (Math.round(a.i + di * u) + track.N) % track.N, q);
    if (q.wallH < 6 && !q.tunnel) continue;
    const out = Math.abs(q.lateral) - q.width / 2;
    if (out > 1) o += 0.3 * clamp(out / 6, 0.4, 1);
  }
  return clamp(o, 0, 1);
}
