// Bruitages et sons d'interface : synthétisés une seule fois en mémoire (24 kHz, mono), puis simplement relus.
// Chaque entrée : { dur, vol (crête), prio (0..3), fn(t, u, S) } ; u = t / dur ; S = outils (bruit, filtres).
import { mulberry32 } from '../../util.js';
import { svf, normalize } from './dsp.js';

export const SFX_RATE = 24000;
const TAU = Math.PI * 2;
const att = (t, a) => Math.min(1, t / a);
const exp = Math.exp;

// oscillateur à fréquence variable : la phase est accumulée, donc pas de saut quand f change
const osc = (S, k, f) => { S.ph[k] = (S.ph[k] || 0) + (TAU * f) / SFX_RATE; return Math.sin(S.ph[k]); };
const bp = (S, k, f, q) => (S.f[k] || (S.f[k] = svf(SFX_RATE))).set(f, q).run(S.w);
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
  hitRock: { dur: 0.55, vol: 0.85, prio: 3, fn: (t, u, S) => bp(S, 0, 700 * exp(-t * 7) + 90, 0.7).l * 2.6 * exp(-t * 9) + osc(S, 0, 38 + 85 * exp(-t * 16)) * exp(-t * 8) + (S.r() < 0.012 * (1 - u) ? S.w * 0.5 : 0) },
  hitMetal: { dur: 0.8, vol: 0.8, prio: 3, fn: (t, u, S) => (osc(S, 0, 317) * exp(-t * 7) + 0.7 * osc(S, 1, 743) * exp(-t * 9) + 0.55 * osc(S, 2, 1288) * exp(-t * 12) + 0.4 * osc(S, 3, 2091) * exp(-t * 16)) * 0.55 + bp(S, 0, 1500, 0.7).b * exp(-t * 22) * 2 + osc(S, 4, 45 + 70 * exp(-t * 20)) * exp(-t * 11) },
  hitIce: { dur: 0.7, vol: 0.75, prio: 3, fn: (t, u, S) => bp(S, 0, 3400 * exp(-t * 3) + 500, 1.4).b * exp(-t * 10) * 1.6 + osc(S, 0, 45 + 80 * exp(-t * 18)) * exp(-t * 10) + (S.r() < 0.02 * (1 - u) ** 2 ? S.w * 0.9 : 0) + 0.25 * osc(S, 1, 2637) * exp(-t * 14) },
  hitSand: { dur: 0.5, vol: 0.7, prio: 3, fn: (t, u, S) => bp(S, 0, 420, 0.6).l * 2.4 * att(t, 0.01) * exp(-t * 8) + osc(S, 0, 36 + 50 * exp(-t * 14)) * exp(-t * 9) },
  laserHit: { dur: 0.5, vol: 0.75, prio: 3, fn: (t, u, S) => bp(S, 0, 300 + 2400 * exp(-t * 9), 1.6).b * exp(-t * 7) * 2 + osc(S, 0, 42 + 90 * exp(-t * 15)) * exp(-t * 9) + 0.3 * osc(S, 1, 900 * exp(-t * 6) + 80) * exp(-t * 8) },
  landing: { dur: 0.7, vol: 0.85, prio: 2, fn: (t, u, S) => osc(S, 0, 32 + 60 * exp(-t * 9)) * att(t, 0.006) * exp(-t * 6) + bp(S, 0, 260 + 900 * exp(-t * 10), 0.7).l * exp(-t * 6) * 1.4 },
  splash: { dur: 1.1, vol: 0.75, prio: 2, fn: (t, u, S) => bp(S, 0, 1500 - 1100 * u, 0.6).b * att(t, 0.02) * exp(-t * 4) * 2 + osc(S, 0, 60) * exp(-t * 9) * 0.6 },
  explosion: { dur: 2.2, vol: 1, prio: 3, fn: (t, u, S) => { const m = bp(S, 0, 60 + 2400 * exp(-t * 3.4), 0.6).l * 2.2 * exp(-t * 2.4); return Math.tanh(m * 1.6 + osc(S, 0, 26 + 60 * exp(-t * 6)) * exp(-t * 3) * 1.2 + (S.r() < 0.006 * (1 - u) ? S.w * 0.6 : 0)); } },
  // --- souffles
  whoosh: { dur: 0.7, vol: 0.5, prio: 1, fn: (t, u, S) => bp(S, 0, 500 + 2100 * Math.sin(Math.PI * u), 1.1).b * Math.sin(Math.PI * u) ** 2 },
  graze: { dur: 0.42, vol: 0.55, prio: 2, fn: (t, u, S) => (bp(S, 0, 900 + 2600 * exp(-((u - 0.35) ** 2) * 30), 1.8).b + 0.12 * osc(S, 0, 1400 - 700 * u)) * Math.sin(Math.PI * Math.min(1, u * 1.02)) ** 2 },
  flame: { dur: 1.3, vol: 0.75, prio: 1, fn: (t, u, S) => bp(S, 0, 180 + 1200 * Math.sin(Math.PI * Math.min(1, u * 1.4)), 0.7).l * Math.sin(Math.PI * u) * (0.75 + 0.25 * Math.sin(TAU * 17 * t)) * 2 },
  boost: { dur: 0.9, vol: 0.6, prio: 2, fn: (t, u, S) => bp(S, 0, 300 + 2900 * u, 1.3).b * att(t, 0.03) * (1 - u) * 1.6 + osc(S, 0, 55 + 80 * u) * exp(-t * 4) * 0.7 },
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

export function renderSfx(name) {
  const def = SFX[name], n = Math.floor(def.dur * SFX_RATE), d = new Float32Array(n);
  let seed = 17;
  for (let i = 0; i < name.length; i++) seed = seed * 31 + name.charCodeAt(i);
  const r = mulberry32(seed), S = { ph: [], f: [], w: 0, r };
  for (let i = 0; i < n; i++) {
    const t = i / SFX_RATE;
    S.w = r() * 2 - 1;
    d[i] = def.fn(t, i / n, S) * Math.min(1, (n - i) / 120); // fin toujours à zéro : pas de clic
  }
  return normalize(d, def.vol);
}
