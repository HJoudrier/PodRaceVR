// Synthèse hors ligne des moteurs et des flammes : boucles sans raccord, calculées une fois (voir bank.js) puis relues.
// Un réacteur de course n'est pas une note tenue : c'est une suite d'explosions, inégales d'une chambre à l'autre
// (d'où le grondement sous la note), qui font résonner la tuyère et saturent. Fonctions pures, testables dans Node.
import { mulberry32, clamp } from '../../util.js';
import { svf, loopable, normalize, pinkNoise } from './dsp.js';

const TAU = Math.PI * 2;

// Cadences d'allumage (Hz) des boucles, du ralenti à la surpuissance ; entre deux, on fond et on change la vitesse de lecture.
export const BANDS = [40, 58, 84, 120, 172];
// Six chambres, six forces différentes : le motif revient tous les six allumages (vrombissement).
const CHAMBERS = [1, 0.58, 0.86, 0.46, 0.95, 0.66];
// Résonances de la tuyère : fréquence, finesse, niveau
const PIPE = [[70, 1.2, 0.9], [145, 2, 1.3], [265, 2.6, 1.8], [480, 2.8, 2], [880, 2.6, 2], [1650, 2, 1.7], [3100, 1.4, 1.2]];

// Ramène une boucle à un niveau moyen donné, sommets arrondis (jamais au-delà de 0,95).
function level(d, rms) {
  let e = 0;
  for (let i = 0; i < d.length; i++) e += d[i] * d[i];
  const g = rms / Math.sqrt(e / d.length + 1e-12);
  for (let i = 0; i < d.length; i++) d[i] = 0.95 * Math.tanh((d[i] * g) / 0.95);
  return d;
}

export function engineLoop(sr, band, seed = 31) {
  const f = BANDS[band], rnd = mulberry32(seed + band * 101), up = f / 84;
  const pulses = Math.round((2.1 * f) / 6) * 6, n = Math.round((pulses * sr) / f), x = new Float32Array(n);
  // allumages : front raide, détente, un peu de turbulence ; la fin de la boucle déborde sur le début
  const tau = sr * 0.0007 * up ** -0.4, len = Math.floor(Math.min((sr / f) * 1.5, tau * 14));
  for (let k = 0; k < pulses; k++) {
    const at = Math.floor(((k + (rnd() - 0.5) * 0.05) * n) / pulses + n), amp = CHAMBERS[k % 6] * (0.9 + rnd() * 0.2);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp += 0.5 * (rnd() * 2 - 1 - lp);
      const e = Math.exp(-i / tau) * (1 - Math.exp(-i / 5));
      x[(at + i) % n] += amp * (e * (0.8 + 1.1 * lp) - 0.3 * Math.exp(-i / (tau * 4)) * (1 - Math.exp(-i / tau)));
    }
  }
  // souffle du jet, haché par les allumages
  const pipe = PIPE.map(([fc, q, g]) => ({ f: svf(sr).set(fc * up ** 0.35, q), g }));
  const hp = svf(sr).set(34, 0.7), air = svf(sr).set(1500 * up ** 0.4, 0.6), out = new Float32Array(n), noise = new Float32Array(n);
  for (let i = 0; i < n; i++) noise[i] = rnd() * 2 - 1;
  let env = 0;
  for (let pass = 0; pass < 2; pass++) { // deux passages : au second, les filtres sont déjà lancés, la boucle est exacte
    for (let i = 0; i < n; i++) {
      env += 0.012 * (Math.abs(x[i]) - env);
      const jet = air.run(noise[i]).b * (0.05 + 0.75 * env), s = x[i] + jet;
      let y = 0;
      for (const p of pipe) y += p.f.run(s).b * p.g;
      if (!pass) continue;
      const ph = (TAU * pulses * i) / n;
      y += 0.16 * Math.sin(ph) + (f > 70 ? 0.1 * Math.sin(ph / 2 + 0.6) : 0);
      const z = y * 2.6 + 0.25; // saturation dissymétrique : harmoniques paires, son plus gras
      out[i] = hp.run(Math.tanh(z) - 0.245 + 0.4 * jet).h;
    }
  }
  return level(out, 0.27);
}

// Rugissement de postcombustion : jet sonique grave, déchiré de claquements.
export function burnerLoop(sr, dur, seed) {
  const fade = Math.floor(sr * 0.4), n = Math.floor(sr * dur) + fade, rnd = mulberry32(seed), pink = pinkNoise(sr, n / sr + 0.01, seed + 3), d = new Float32Array(n);
  const F = [[58, 1.2, 2.4], [115, 1.4, 1.8], [290, 1, 1.1], [780, 0.7, 0.7], [2300, 0.6, 0.4]].map(([f, q, g]) => ({ f: svf(sr).set(f, q), g }));
  let flutter = 1, aim = 1, snap = 0;
  for (let i = 0; i < n; i++) {
    if (i % Math.floor(sr / 38) === 0) aim = 0.6 + rnd() * 0.8;
    flutter += 0.0035 * (aim - flutter);
    if (rnd() < 55 / sr) snap = (0.5 + rnd()) * (rnd() < 0.5 ? -1 : 1);
    snap *= 0.985;
    const s = pink[i] * flutter + snap * 0.55;
    let y = 0;
    for (const p of F) y += p.f.run(s).b * p.g;
    d[i] = Math.tanh(y * 1.7);
  }
  return level(loopable(d, fade), 0.27);
}

// Retours de flamme au lâcher des gaz : pétarades irrégulières.
export function crackleLoop(sr, dur, seed) {
  const rnd = mulberry32(seed), n = Math.floor(sr * dur), d = new Float32Array(n);
  let t = 0;
  while (t < dur) {
    const at = Math.floor(t * sr), len = Math.floor(sr * (0.03 + rnd() * 0.05)), amp = 0.25 + rnd() ** 2 * 0.9, f = 70 + rnd() * 90, c = 0.15 + rnd() * 0.45;
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      lp += c * (rnd() * 2 - 1 - lp);
      d[(at + i) % n] += amp * Math.min(1, i / 6) * (lp * 1.8 * Math.exp(-9 * u) + 0.8 * Math.sin((TAU * f * i) / sr) * Math.exp(-6 * u) * (1 - u));
    }
    t += rnd() < 0.55 ? 0.022 + rnd() * 0.04 : 0.09 + rnd() * 0.2; // salves puis silences
  }
  for (let i = 0; i < n; i++) d[i] = Math.tanh(d[i] * 2.2);
  return normalize(d, 0.9);
}

// Moteur en feu : souffle qui bat et braises qui claquent.
export function fireLoop(sr, dur, seed) {
  const fade = Math.floor(sr * 0.5), n = Math.floor(sr * dur) + fade, rnd = mulberry32(seed), pink = pinkNoise(sr, n / sr + 0.01, seed + 5), d = new Float32Array(n);
  const low = svf(sr).set(240, 0.7), mid = svf(sr).set(1100, 0.6);
  let g = 0.6, aim = 0.6, snap = 0, sign = 1;
  for (let i = 0; i < n; i++) {
    if (i % Math.floor(sr / 13) === 0) aim = 0.25 + rnd() ** 1.5 * 1.1;
    g += (6 / sr) * 3 * (aim - g);
    if (rnd() < 26 / sr) { snap = 0.35 + rnd() * 0.9; sign = rnd() < 0.5 ? -1 : 1; }
    snap *= 0.992;
    d[i] = Math.tanh(low.run(pink[i]).l * 2.6 * g + mid.run(pink[i]).b * 1.1 * g + snap * sign * (0.5 + 0.5 * rnd()) * 0.8);
  }
  return level(loopable(d, fade), 0.2);
}

// Tôle contre paroi : modes métalliques excités par à-coups, plus la roche broyée dans les graves.
export function scrapeLoop(sr, dur, seed) {
  const fade = Math.floor(sr * 0.3), n = Math.floor(sr * dur) + fade, rnd = mulberry32(seed), d = new Float32Array(n);
  const modes = [[210, 5, 1.2], [540, 14, 1], [1130, 22, 1], [1870, 26, 0.9], [2950, 24, 0.7], [4300, 14, 0.45]].map(([f, q, g]) => ({ f: svf(sr).set(f, q), g }));
  let grip = 0.5, aim = 0.5;
  for (let i = 0; i < n; i++) {
    if (i % Math.floor(sr / 55) === 0) aim = rnd() < 0.3 ? 0.15 : 0.5 + rnd() * 0.9;
    grip += 0.012 * (aim - grip);
    const s = (rnd() * 2 - 1) * grip;
    let y = 0;
    for (const m of modes) y += m.f.run(s).b * m.g;
    d[i] = Math.tanh(y * 1.5);
  }
  return level(loopable(d, fade), 0.22);
}

// Poids des bandes pour une cadence donnée : deux bandes voisines au plus, à puissance constante.
export function bandMix(f, out) {
  const top = BANDS.length - 1;
  let k = 0;
  while (k < top - 1 && f > BANDS[k + 1]) k++;
  const u = clamp(Math.log(f / BANDS[k]) / Math.log(BANDS[k + 1] / BANDS[k]), 0, 1);
  for (let i = 0; i <= top; i++) out[i] = i === k ? Math.cos(u * Math.PI * 0.5) : i === k + 1 ? Math.sin(u * Math.PI * 0.5) : 0;
  return out;
}

// --- régime
const STAGES = [0, 0.2, 0.42, 0.64, 0.84, 1.12]; // vitesses (part de 230 m/s) où la poussée change d'étage
export const firing = (rpm) => 34 * 2 ** (clamp(rpm, 0, 1.3) * 2.1); // cadence d'allumage (Hz) : 34 à l'arrêt, 150 à plein régime

// Régime d'un réacteur. À chaque étage il grimpe, retombe au passage au suivant et repart : on entend l'accélération
// au lieu d'une note qui monte une fois puis ne bouge plus. Gaz coupés, il chute ; à l'arrêt, il suit la manette.
export class Regime {
  constructor() { this.rpm = 0; this.stage = 0; this.shift = 0; this.lift = 0; this.lever = 0; }

  update(dt, { speed, lever, boost, airborne, health, dead, brake = 0 }) {
    const k = clamp(Math.abs(speed) / 230, 0, 1.25);
    this.shift = Math.max(0, this.shift - dt);
    if (this.stage < STAGES.length - 2 && k > STAGES[this.stage + 1]) { this.stage++; if (lever > 0.3) this.shift = 0.16; }
    else if (this.stage > 0 && k < STAGES[this.stage] - 0.045) this.stage--;
    const s = this.stage, u = clamp((k - STAGES[s]) / (STAGES[s + 1] - STAGES[s]), 0, 1);
    let want = s ? 0.5 + 0.075 * s + (0.27 - 0.02 * s) * u : 0.16 + 0.62 * u;
    want *= 0.6 + 0.4 * Math.max(lever, boost ? 1 : 0);
    if (brake > 0.2) want *= 0.88;
    want = Math.max(want, 0.13 + 0.95 * lever * (1 - clamp(k / 0.2, 0, 1))); // à l'arrêt : coups de gaz à vide
    if (boost) want += 0.2;
    if (airborne) want += 0.09; // sans charge sous le coussin, la turbine s'emballe
    want *= 0.7 + 0.3 * health;
    if (dead) want = 0;
    // pétarades : armées par un lâcher de gaz à haut régime, elles s'éteignent en une seconde
    if (this.lever - lever > 0.25 && this.rpm > 0.4) this.lift = 1;
    this.lever += (lever - this.lever) * Math.min(1, dt * 9);
    this.lift = lever > 0.4 || dead ? 0 : this.lift * Math.exp(-dt * 1.5);
    const rate = dead ? 1.3 : want > this.rpm ? 5 : this.shift > 0 ? 14 : 3;
    this.rpm += (want - this.rpm) * (1 - Math.exp(-rate * dt));
    return this.rpm;
  }
}
