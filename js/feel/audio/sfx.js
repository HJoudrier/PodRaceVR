// Bruitages et sons d'interface : synthétisés une seule fois en mémoire (24 kHz, mono), puis simplement relus.
// Chaque entrée : { dur, vol (crête), prio (0..3), takes (prises différentes), fn(t, u, S) } ; u = t / dur ; S = outils (bruit, filtres).
import { mulberry32 } from '../../util.js';
import { svf, normalize } from './dsp.js';

export const SFX_RATE = 24000;
const TAU = Math.PI * 2;
const att = (t, a) => Math.min(1, t / a);
const exp = Math.exp;

// oscillateur à fréquence variable : la phase est accumulée, donc pas de saut quand f change
const osc = (S, k, f) => { S.ph[k] = (S.ph[k] || 0) + (TAU * f) / SFX_RATE; return Math.sin(S.ph[k]); };
const bp = (S, k, f, q) => (S.f[k] || (S.f[k] = svf(SFX_RATE))).set(f, q).run(S.w);
// éclats : petits corps qui retombent, tirés au hasard (p : probabilité par échantillon)
const shards = (S, k, p, f0, f1, fall) => {
  const g = S.g[k] || (S.g[k] = { a: 0, f: 0, ph: 0 });
  if (S.r() < p) { g.a = 0.35 + 0.65 * S.r(); g.f = f0 + (f1 - f0) * S.r(); }
  g.ph += (TAU * g.f) / SFX_RATE; g.a *= fall;
  return g.a * (0.55 * Math.sin(g.ph) + 0.45 * S.w);
};
// coup au ventre : grave qui plonge ; ses harmoniques le rendent audible sur un petit haut-parleur
const thump = (S, k, f0, f1, dive, fall) => (t) => { const x = osc(S, k, f0 + (f1 - f0) * exp(-t * dive)); return Math.tanh(2.2 * x) * exp(-t * fall); };
const notes = (list, step, len, wave = 0.25) => (t, u, S) => {
  let y = 0;
  for (let k = 0; k < list.length; k++) {
    const x = t - k * step;
    if (x < 0 || x > len) continue;
    const e = att(x, 0.006) * exp((-5 * x) / len);
    y += e * (Math.sin(TAU * list[k] * x) + wave * Math.sin(TAU * list[k] * 2 * x) + wave * 0.5 * Math.sin(TAU * list[k] * 3 * x));
  }
  return y;
};

export const SFX = {
  // --- armes, projectiles
  laser: { dur: 0.3, vol: 0.42, prio: 1, fn: (t, u, S) => (osc(S, 0, 160 + 1540 * exp(-t * 11)) + 0.4 * osc(S, 1, 330 + 3100 * exp(-t * 11)) + S.w * 0.3 * exp(-t * 60)) * att(t, 0.003) * exp(-t * 9) },
  boltImpact: { dur: 0.35, vol: 0.4, prio: 1, fn: (t, u, S) => bp(S, 0, 1800 - 1100 * u, 1.2).b * exp(-t * 14) * 2 + osc(S, 0, 90) * exp(-t * 20) },
  nearMiss: { dur: 0.4, vol: 0.32, prio: 1, fn: (t, u, S) => (osc(S, 0, 2600 * exp(-t * 5) + 200) * 0.6 + bp(S, 0, 3000 * exp(-t * 5) + 300, 3).b) * Math.sin(Math.PI * Math.min(1, u * 1.1)) },
  // --- chocs selon la matière
  hitRock: { dur: 0.95, vol: 1, prio: 3, takes: 3, fn: (t, u, S) => Math.tanh(1.5 * (S.w * 1.3 * exp(-t * 260) + bp(S, 0, 160 + 2600 * exp(-t * 13), 0.7).l * 2.9 * exp(-t * 10) + thump(S, 0, 40, 150, 22, 7)(t) * 1.1 + shards(S, 0, 0.004 * (1 - u) ** 2, 300, 1700, 0.9965) * 0.75)) },
  hitMetal: { dur: 1.3, vol: 1, prio: 3, takes: 3, fn: (t, u, S) => {
    const d = S.det, ring = osc(S, 0, 187 * d) * exp(-t * 5) + 0.9 * osc(S, 1, 431 * d) * exp(-t * 6) + 0.75 * osc(S, 2, 743 * d) * exp(-t * 7.5) + 0.6 * osc(S, 3, 1288 * d) * exp(-t * 9) + 0.42 * osc(S, 4, 2091 * d) * exp(-t * 12) + 0.25 * osc(S, 5, 3370 * d) * exp(-t * 17);
    return Math.tanh(1.5 * (S.w * 1.4 * exp(-t * 240) + ring * 0.62 + bp(S, 0, 1500, 0.7).b * exp(-t * 18) * 2.2 + thump(S, 6, 42, 140, 24, 8)(t) + shards(S, 0, 0.002 * (1 - u) ** 2, 1400, 4200, 0.997) * 0.35));
  } },
  hitIce: { dur: 0.95, vol: 0.95, prio: 3, takes: 3, fn: (t, u, S) => Math.tanh(1.3 * (S.w * exp(-t * 280) + bp(S, 0, 3400 * exp(-t * 3) + 500, 1.4).b * exp(-t * 9) * 1.7 + thump(S, 0, 44, 130, 20, 8)(t) * 0.9 + shards(S, 0, 0.006 * (1 - u) ** 2, 2200, 6800, 0.996) * 0.8 + 0.25 * osc(S, 1, 2637 * S.det) * exp(-t * 14))) },
  hitSand: { dur: 0.75, vol: 0.9, prio: 3, takes: 2, fn: (t, u, S) => Math.tanh(1.3 * (bp(S, 0, 260 + 700 * exp(-t * 9), 0.6).l * 2.6 * att(t, 0.006) * exp(-t * 7) + thump(S, 0, 36, 95, 16, 7)(t) + bp(S, 1, 2600, 0.6).b * 0.3 * exp(-t * 5) * att(t, 0.03))) },
  crumple: { dur: 1.5, vol: 0.9, prio: 2, takes: 2, fn: (t, u, S) => { // tôle qui se froisse et débris qui retombent : derrière les gros chocs
    const tear = bp(S, 0, 700 + 900 * Math.sin(t * 21 + 4 * Math.sin(t * 13)), 4).b * exp(-t * 4) * 1.6 * (0.4 + 0.6 * Math.max(0, Math.sin(t * 47 * S.det)));
    return Math.tanh(1.4 * (tear + shards(S, 0, 0.0016 * (1 - u), 500, 2600, 0.9975) * 0.8 + shards(S, 1, 0.0009 * (1 - u), 140, 420, 0.998) * 0.8));
  } },
  burn: { dur: 0.9, vol: 0.95, prio: 3, takes: 2, fn: (t, u, S) => Math.tanh(1.6 * (bp(S, 0, 220 + 1500 * exp(-t * 5), 0.6).l * 2.2 * att(t, 0.02) * exp(-t * 3.4) * (0.7 + 0.3 * Math.sin(TAU * (19 + 6 * u) * t)) + shards(S, 0, 0.002 * (1 - u), 400, 2400, 0.985) * 0.7 + thump(S, 0, 44, 90, 10, 6)(t) * 0.5)) },
  laserHit: { dur: 0.5, vol: 0.75, prio: 3, fn: (t, u, S) => bp(S, 0, 300 + 2400 * exp(-t * 9), 1.6).b * exp(-t * 7) * 2 + osc(S, 0, 42 + 90 * exp(-t * 15)) * exp(-t * 9) + 0.3 * osc(S, 1, 900 * exp(-t * 6) + 80) * exp(-t * 8) },
  landing: { dur: 1, vol: 1, prio: 2, takes: 2, fn: (t, u, S) => Math.tanh(1.5 * (thump(S, 0, 34, 110, 12, 5)(t) * att(t, 0.004) * 1.1 + bp(S, 0, 260 + 1300 * exp(-t * 10), 0.7).l * exp(-t * 5.5) * 1.6 + shards(S, 0, 0.002 * (1 - u) ** 2, 200, 900, 0.997) * 0.5)) },
  splash: { dur: 1.5, vol: 0.95, prio: 2, fn: (t, u, S) => Math.tanh(1.4 * (bp(S, 0, 2200 * exp(-t * 2) + 350, 0.6).b * att(t, 0.015) * exp(-t * 3) * 2.3 + thump(S, 0, 40, 110, 12, 6)(t) + shards(S, 0, 0.003 * (1 - u), 500, 1600, 0.99) * 0.4)) },
  explosion: { dur: 3, vol: 1, prio: 3, takes: 2, fn: (t, u, S) => {
    const blast = bp(S, 0, 70 + 3800 * exp(-t * 4.5), 0.6).l * 2.6 * exp(-t * 2), late = bp(S, 1, 180 + 90 * Math.sin(t * 5), 0.6).l * 2.2 * att(t, 0.25) * exp(-t * 1.5) * (0.6 + 0.4 * Math.sin(t * 17) * Math.sin(t * 6.1));
    return Math.tanh(1.8 * (S.w * 1.6 * exp(-t * 190) + blast + late + thump(S, 0, 27, 120, 9, 2.4)(t) * 1.1 + shards(S, 0, 0.0016 * (1 - u), 250, 1900, 0.997) * 0.6));
  } },
  // --- souffles
  whoosh: { dur: 0.7, vol: 0.5, prio: 1, fn: (t, u, S) => bp(S, 0, 500 + 2100 * Math.sin(Math.PI * u), 1.1).b * Math.sin(Math.PI * u) ** 2 },
  graze: { dur: 0.42, vol: 0.55, prio: 2, fn: (t, u, S) => (bp(S, 0, 900 + 2600 * exp(-((u - 0.35) ** 2) * 30), 1.8).b + 0.12 * osc(S, 0, 1400 - 700 * u)) * Math.sin(Math.PI * Math.min(1, u * 1.02)) ** 2 },
  flame: { dur: 1.5, vol: 1, prio: 2, takes: 2, fn: (t, u, S) => { // jet de flammes : aspiration, coup de gaz, rugissement qui bat
    const env = Math.min(1, t / 0.07) * Math.min(1, (1 - u) * 3.2), beat = 0.72 + 0.28 * Math.sin(TAU * 17 * t + 2 * Math.sin(TAU * 5.3 * t));
    return Math.tanh(1.9 * (bp(S, 0, 150 + 900 * env, 0.7).l * 2.3 * env * beat + bp(S, 1, 1700, 0.6).b * 0.55 * env * beat + thump(S, 0, 46, 120, 13, 5)(t) + shards(S, 0, 0.0025 * env, 500, 2600, 0.985) * 0.5));
  } },
  boost: { dur: 1.7, vol: 1, prio: 3, takes: 2, fn: (t, u, S) => { // allumage : détonation, puis jet qui monte et s'étire
    const jet = bp(S, 0, 240 + 3600 * Math.min(1, t * 1.7), 0.9).b * att(t, 0.03) * (1 - u) ** 1.4 * 2, body = bp(S, 1, 120 + 300 * exp(-t * 3), 0.7).l * exp(-t * 2.2) * 2.4;
    return Math.tanh(1.8 * (S.w * exp(-t * 170) + jet + body + thump(S, 0, 36, 130, 10, 3)(t) * 1.2 + 0.28 * osc(S, 1, 180 + 900 * Math.min(1, t * 1.3)) * (1 - u) ** 2));
  } },
  boostOff: { dur: 0.8, vol: 0.8, prio: 1, takes: 2, fn: (t, u, S) => Math.tanh(1.6 * (bp(S, 0, 180 + 2400 * exp(-t * 6), 0.8).l * 2.2 * exp(-t * 5) * (0.6 + 0.4 * Math.sin(TAU * 27 * t)) + shards(S, 0, 0.0012 * (1 - u), 60, 160, 0.996) * 1.6)) },
  // --- mécanique et interface
  ratchet: { dur: 0.05, vol: 0.16, prio: 0, fn: (t, u, S) => bp(S, 0, 3600, 2).b * exp(-t * 90) + 0.4 * osc(S, 0, 1900) * exp(-t * 130) },
  beep: { dur: 0.24, vol: 0.26, prio: 3, fn: notes([590], 1, 0.24, 0.3) },
  go: { dur: 0.65, vol: 0.32, prio: 3, fn: notes([1180, 1180], 0.001, 0.65, 0.35) },
  alarm: { dur: 0.72, vol: 0.2, prio: 3, fn: notes([880, 660, 880, 660, 880, 660], 0.12, 0.11, 0.5) },
  done: { dur: 0.32, vol: 0.24, prio: 2, fn: notes([990, 1320], 0.1, 0.2) },
  lap: { dur: 0.42, vol: 0.3, prio: 3, fn: notes([784, 1046], 0.14, 0.27) },
  finish: { dur: 0.95, vol: 0.34, prio: 3, fn: notes([523, 659, 784, 1046], 0.15, 0.5) },
  uiHover: { dur: 0.05, vol: 0.06, prio: 0, fn: notes([1500], 1, 0.05, 0) },
  uiClick: { dur: 0.09, vol: 0.14, prio: 1, fn: notes([880, 1320], 0.025, 0.06) },
  uiConfirm: { dur: 0.3, vol: 0.2, prio: 2, fn: notes([587, 880], 0.07, 0.22) },
  uiBack: { dur: 0.2, vol: 0.16, prio: 1, fn: notes([660, 440], 0.06, 0.14) },
  thunder: { dur: 3, vol: 0.55, prio: 0, fn: (t, u, S) => bp(S, 0, 60 + 420 * exp(-t * 1.6), 0.6).l * att(t, 0.12) * exp(-t * 1.3) * (0.7 + 0.3 * Math.sin(t * 9) * Math.sin(t * 3.7)) * 2 },
};

export function renderSfx(name, take = 0) {
  const def = SFX[name], n = Math.floor(def.dur * SFX_RATE), d = new Float32Array(n);
  let seed = 17 + take * 7919;
  for (let i = 0; i < name.length; i++) seed = seed * 31 + name.charCodeAt(i);
  const r = mulberry32(seed), S = { ph: [], f: [], g: [], w: 0, r, det: 1 + (r() - 0.5) * 0.12 }; // det : accord propre à la prise
  for (let i = 0; i < n; i++) {
    const t = i / SFX_RATE;
    S.w = r() * 2 - 1;
    d[i] = def.fn(t, i / n, S) * Math.min(1, i / 8, (n - i) / 400); // début et fin à zéro : pas de clic
  }
  return normalize(d, def.vol);
}
