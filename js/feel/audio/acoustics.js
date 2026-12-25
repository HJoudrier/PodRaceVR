// Acoustique des lieux : zone de réverbération autour de l'auditeur, réponses impulsionnelles générées,
// fondu entre zones, et occlusion / obstruction des sources par les parois du circuit.
import { clamp, lerp } from '../../util.js';
import { Param } from './param.js';
import { ZONES } from './zones.js';

const FOREST = new Set(['tirnavel', 'moorvash', 'hukkaroth', 'ixmaru', 'hyphael']);

export function zoneAt(track, i) {
  const icy = track.def.id === 'kaldrun';
  if (track.tunnel[i]) return icy ? 'ice' : 'tunnel';
  if (track.wallH[i] > 9) return track.theme.wallStyle === 'city' ? 'city' : icy ? 'ice' : 'canyon';
  return FOREST.has(track.def.id) ? 'forest' : 'open';
}

export class Reverb {
  constructor(ctx, bank, out, lite) {
    this.ctx = ctx; this.bank = bank; this.out = out; this.lite = lite;
    this.input = ctx.createGain();
    this.slots = new Map();   // un convolueur par lieu, préparé au départ : changer de lieu n'est plus qu'un fondu
    this.zone = null; this.want = null; this.hold = 0;
  }

  request(zone) {
    if (this.slots.has(zone)) return;
    const slot = { conv: null, send: null, off: 0, wired: false };
    this.slots.set(zone, slot);
    this.bank.when(`ir:${zone}:${this.ctx.sampleRate}:${this.lite ? 1 : 0}`, (b) => {
      const g = this.ctx.createGain(), conv = this.ctx.createConvolver();
      g.gain.value = 0;
      conv.buffer = b;
      g.connect(conv);
      slot.send = new Param(g.gain, 0.002); slot.g = g; slot.conv = conv;
    });
  }

  // Prépare d'avance les lieux du circuit : aucun calcul de réponse pendant la course.
  prepare(track) {
    const step = Math.max(1, Math.floor(track.N / 200));
    for (let i = 0; i < track.N; i += step) this.request(zoneAt(track, i));
  }

  update(dt, zone, t) {
    // un lieu quitté est débranché une fois le fondu fini : son convolueur ne coûte plus rien
    for (const s of this.slots.values()) if (s.off > 0 && (s.off -= dt) <= 0 && s.wired) { this.input.disconnect(s.g); s.conv.disconnect(); s.wired = false; }
    if (zone !== this.want) { this.want = zone; this.hold = 0.12; }
    this.hold -= dt;
    if (this.want === this.zone || (this.hold > 0 && this.zone)) return;
    this.request(zone);
    const next = this.slots.get(zone), old = this.slots.get(this.zone);
    if (!next.conv) return; // réponse encore en calcul : le lieu précédent continue
    if (!next.wired) { this.input.connect(next.g); next.conv.connect(this.out); next.wired = true; }
    next.off = 0;
    next.send.to(ZONES[zone].send, t, 0.12);
    if (old) { old.send.to(0, t, 0.18); old.off = 3; } // la réverbération la plus longue a le temps de s'éteindre
    this.zone = zone;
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
