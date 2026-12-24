// Synthèse hors ligne en JavaScript : bruits, boucles d'ambiance, granulation, réponses impulsionnelles.
// Fonctions pures (aucune API du navigateur) : testables dans Node, déterministes grâce à la graine.
import { mulberry32, clamp } from '../../util.js';

const TAU = Math.PI * 2;

// Filtre à variables d'état, forme « trapézoïdale » (stable à toute fréquence) : passe-bas l, passe-bande b, passe-haut h.
export function svf(sr) {
  const f = { l: 0, b: 0, h: 0 };
  let s1 = 0, s2 = 0, g = 0.1, k = 1, a1 = 1;
  f.set = (fc, q = 0.7) => {
    g = Math.tan(Math.PI * Math.min(0.45, fc / sr));
    k = 1 / q;
    a1 = 1 / (1 + g * (g + k));
    return f;
  };
  f.run = (x) => {
    const v3 = x - s2, v1 = a1 * (s1 + g * v3), v2 = s2 + g * v1;
    s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    f.l = v2; f.b = v1 * k; f.h = x - k * v1 - v2;
    return f;
  };
  return f;
}

export function normalize(d, peak = 0.9) {
  let m = 1e-9;
  for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
  const g = peak / m;
  for (let i = 0; i < d.length; i++) d[i] *= g;
  return d;
}

// Rend une boucle sans raccord audible : la fin est fondue sur le début (puissance constante).
export function loopable(d, fade) {
  const n = d.length - fade, out = new Float32Array(n);
  out.set(d.subarray(0, n));
  for (let i = 0; i < fade; i++) {
    const a = (i / fade) * Math.PI * 0.5;
    out[i] = d[i] * Math.sin(a) + d[n + i] * Math.cos(a);
  }
  return out;
}

// Bruit rose (filtrage de Kellet simplifié) : plus doux que le bruit blanc, pour le vent et la pluie.
export function pinkNoise(sr, dur, seed) {
  const rnd = mulberry32(seed), n = Math.floor(sr * dur), d = new Float32Array(n);
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < n; i++) {
    const w = rnd() * 2 - 1;
    a = 0.99765 * a + w * 0.099; b = 0.963 * b + w * 0.2965; c = 0.57 * c + w * 1.0527;
    d[i] = (a + b + c + w * 0.1848) * 0.22;
  }
  return d;
}

// Granulation précalculée du réacteur : combustion = grains de bruit filtré et de résonance à cadence
// irrégulière. La boucle est ensuite relue plus ou moins vite selon le régime.
export function grainLoop(sr, dur, seed, { rate = 62, tone = 420, rough = 0.5 } = {}) {
  const rnd = mulberry32(seed), n = Math.floor(sr * dur), d = new Float32Array(n);
  let t = 0;
  while (t < dur) {
    const at = Math.floor(t * sr), len = Math.floor(sr * (0.012 + rnd() * 0.02));
    const f = (tone * (0.75 + rnd() * 0.6) * TAU) / sr, amp = 0.45 + rnd() * 0.55, nz = rough * (0.6 + rnd() * 0.6);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const e = Math.exp((-5 * i) / len) * Math.min(1, i / 12);
      lp += 0.35 * (rnd() * 2 - 1 - lp);
      d[(at + i) % n] += amp * e * (Math.sin(i * f) * (1 - nz) + lp * nz * 2.2); // boucle : la fin déborde sur le début
    }
    t += (1 / rate) * (0.7 + rnd() * 0.6);
  }
  return normalize(d, 0.9);
}

// Ratés d'un moteur endommagé : signal de commande lent (0 = normal, -1 = coupure), relu en boucle.
export function misfireLoop(sr, dur, seed) {
  const rnd = mulberry32(seed), n = Math.floor(sr * dur), d = new Float32Array(n);
  let t = 0.05;
  while (t < dur - 0.2) {
    const a = Math.floor(t * sr), len = Math.floor(sr * (0.03 + rnd() * 0.11)), depth = 0.5 + rnd() * 0.5;
    for (let i = 0; i < len && a + i < n; i++) d[a + i] = -depth * Math.min(1, i / (sr * 0.004), (len - i) / (sr * 0.01));
    t += 0.09 + rnd() * rnd() * 0.5;
  }
  return d;
}

// Forme d'onde riche d'une turbine : harmoniques décroissantes avec deux formants (tuyère, carter).
export function turbineHarmonics(n = 28, bright = 1) {
  const im = new Float32Array(n);
  for (let k = 1; k < n; k++) {
    const form = 1 + 1.6 * Math.exp(-((k - 5) ** 2) / 3) + 1.1 * bright * Math.exp(-((k - 13) ** 2) / 8);
    im[k] = (form / k ** 1.15) * (k % 3 === 0 ? 0.55 : 1);
  }
  return im;
}

// Réponse impulsionnelle stéréo d'un lieu : premières réflexions (échos des parois) puis queue diffuse dont
// les aigus s'éteignent avant les graves. z : voir ZONES dans acoustics.js.
export function impulse(sr, z, seed) {
  const rnd = mulberry32(seed), n = Math.floor(sr * z.dur), out = [new Float32Array(n), new Float32Array(n)];
  for (let ch = 0; ch < 2; ch++) {
    const d = out[ch];
    let lp = 0;
    const pre = Math.floor(sr * z.pre);
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr;
      const damp = clamp(z.bright * Math.exp(-t * z.damp), 0.02, 1);
      lp += damp * (rnd() * 2 - 1 - lp);
      d[i] = lp * Math.exp((-6.9 * t) / z.rt60) * z.tail * Math.min(1, t / z.build);
    }
    // échos francs : aller-retour entre deux parois distantes de z.gap mètres
    for (let k = 1; k <= z.echoes; k++) {
      const at = Math.floor(sr * (z.pre + (z.gap / 340) * k * (1 + (ch ? 0.07 : 0) + rnd() * 0.05)));
      const w = Math.floor(sr * 0.0008 * (1 + k)); // chaque rebond s'étale un peu plus
      for (let i = 0; i < w && at + i < n; i++) d[at + i] += (rnd() * 2 - 1) * z.echo * z.keep ** (k - 1) * (1 - i / w);
    }
    // résonance du tube (tunnels) : peigne court
    if (z.comb) for (let i = Math.floor(sr / z.comb); i < n; i++) d[i] += d[i - Math.floor(sr / z.comb)] * 0.55;
    // fondu final pour une fin nette
    const f = Math.floor(n * 0.1);
    for (let i = 0; i < f; i++) d[n - 1 - i] *= i / f;
  }
  return out;
}

// Boucles d'ambiance. Chaque type : lit de bruit coloré modulé + petits événements semés au hasard.
export const AMBIENCES = {
  wind: { base: 320, q: 0.8, mod: 0.6, low: 0.5, air: 0.05 },
  cold: { base: 620, q: 2.2, mod: 0.75, low: 0.25, air: 0.12 },
  rain: { base: 1500, q: 0.5, mod: 0.15, low: 0.25, air: 0.8, drops: 190 },
  lava: { base: 140, q: 0.7, mod: 0.4, low: 1.2, air: 0.02, bubbles: 7 },
  forest: { base: 900, q: 0.5, mod: 0.5, low: 0.15, air: 0.12, birds: 5 },
  jungle: { base: 1100, q: 0.5, mod: 0.35, low: 0.15, air: 0.1, birds: 6, insects: 0.16 },
  swamp: { base: 420, q: 0.6, mod: 0.4, low: 0.25, air: 0.04, insects: 0.22, frogs: 6 },
  ocean: { base: 520, q: 0.4, mod: 0.9, low: 0.5, air: 0.35, swell: true },
  city: { base: 210, q: 0.6, mod: 0.25, low: 0.8, air: 0.03, hum: 0.14 },
  spores: { base: 380, q: 1.6, mod: 0.6, low: 0.2, air: 0.04, chimes: 5 },
};

export function ambienceLoop(sr, dur, name, seed) {
  const a = AMBIENCES[name] || AMBIENCES.wind;
  const fade = Math.floor(sr * 1.2), n = Math.floor(sr * dur) + fade;
  const rnd = mulberry32(seed), pink = pinkNoise(sr, n / sr + 0.01, seed + 1), d = new Float32Array(n);
  const f = svf(sr), lf = svf(sr).set(110, 0.7), hf = svf(sr).set(Math.min(5200, sr * 0.2), 0.7);
  const p1 = rnd() * 6, p2 = rnd() * 6;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    // rafales : deux oscillations lentes incommensurables
    let m = 0.5 + 0.3 * Math.sin(t * 0.83 + p1) + 0.2 * Math.sin(t * 2.17 + p2);
    if (a.swell) m = 0.15 + 0.85 * Math.max(0, Math.sin((t / dur) * TAU * 2 + p1)) ** 1.6;
    const g = 1 - a.mod + a.mod * m;
    if (i % 32 === 0) f.set(a.base * (0.6 + 0.9 * g), a.q);
    const x = pink[i];
    d[i] = f.run(x).b * g * 1.4 + lf.run(x).l * a.low * (0.7 + 0.3 * m) + hf.run(x).h * a.air * g;
    if (a.hum) d[i] += a.hum * (Math.sin(t * TAU * 98) + 0.5 * Math.sin(t * TAU * 147.3) + 0.3 * Math.sin(t * TAU * 196.4)) * (0.8 + 0.2 * m);
    if (a.insects) d[i] += a.insects * Math.sin(t * TAU * 4150) * Math.max(0, Math.sin(t * TAU * 23)) ** 3 * Math.max(0, Math.sin(t * 1.7 + p2)) * 0.5;
  }
  const event = (count, len, fn) => {
    for (let k = 0; k < count; k++) {
      const at = Math.floor(rnd() * (n - fade - len * sr - 1)), L = Math.floor(len * sr), seedv = rnd();
      for (let i = 0; i < L; i++) d[at + i] += fn(i / sr, i / L, seedv);
    }
  };
  if (a.drops) event(Math.round(a.drops * dur / 6), 0.012, (t, u, r) => Math.sin(TAU * (1800 + r * 3200) * t) * (1 - u) ** 2 * (0.05 + r * 0.16));
  if (a.bubbles) event(a.bubbles, 0.22, (t, u, r) => Math.sin(TAU * (55 + r * 60 + u * 90) * t) * Math.sin(Math.PI * u) * (0.35 + r * 0.3));
  if (a.birds) event(a.birds, 0.34, (t, u, r) => Math.sin(TAU * (2100 + r * 1500) * t + 5 * Math.sin(TAU * (9 + r * 14) * t)) * Math.sin(Math.PI * u) ** 2 * 0.05 * (0.4 + r));
  if (a.frogs) event(a.frogs, 0.3, (t, u, r) => Math.sin(TAU * (190 + r * 120) * t) * Math.max(0, Math.sin(TAU * 26 * t)) * Math.sin(Math.PI * u) * 0.16);
  if (a.chimes) event(a.chimes, 1.1, (t, u, r) => Math.sin(TAU * [523, 659, 784, 988, 1175][Math.floor(r * 5)] * t) * Math.exp(-5 * u) * Math.min(1, t * 60) * 0.07);
  return normalize(loopable(d, fade), 0.7);
}
