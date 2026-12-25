// Modèle physique du ciel, en JavaScript pur (ni DOM, ni three, ni GPU) : utilisable dans le jeu, dans node et dans
// l'outil de précalcul. Atmosphère sphérique à diffusion de Rayleigh + Mie + absorption, diffusion multiple
// approchée (série géométrique isotrope, d'après Hillaire 2020), nuages moyens, sol lambertien.
//
//   skyRadiance(theme, dir, out)  radiance linéaire RVB du ciel (sans le disque solaire) dans une direction unitaire
//   sunLight(theme)               { dir, color (éclairement perpendiculaire RVB), kelvin, lux }
//   skySH(theme)                  9 coefficients [r, g, b] de radiance (convention THREE.LightProbe)
//   skyTable(theme)               la table { w, h, data } dont se servent les fonctions précédentes
//   fogModel(theme)               coefficients de la perspective aérienne (voir fog.js)
//
// Unité interne (CONTRAT.md) : 1.0 = blanc diffus sous un éclairement PI. LUX_PER_UNIT la relie aux lux.

export const LUX_PER_UNIT = 25000;
const RG = 6360, RT = 6420;           // rayons de la planète et du sommet de l'atmosphère (km)
const EYE = 0.3;                      // altitude de l'observateur (km)
const W = 128, H = 128;               // table du ciel
const PI = Math.PI;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const toLin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export const hexToLinear = (h) => [toLin(((h >> 16) & 255) / 255), toLin(((h >> 8) & 255) / 255), toLin((h & 255) / 255)];
export function linearToHex(c) {
  const m = Math.max(1, c[0], c[1], c[2]);
  const q = (v) => Math.round(clamp(toSrgb(Math.max(0, v / m)), 0, 1) * 255);
  return (q(c[0]) << 16) | (q(c[1]) << 8) | q(c[2]);
}

// Couleur d'un corps noir (kelvins) en RVB linéaire de luminance 1 : lieu de Planck (approximation de Kim et al.).
export function kelvinToRGB(k) {
  const t = 1000 / clamp(k, 1700, 25000), t2 = t * t, t3 = t2 * t;
  const x = k < 4000 ? -0.2661239 * t3 - 0.234358 * t2 + 0.8776956 * t + 0.17991 : -3.0258469 * t3 + 2.1070379 * t2 + 0.2226347 * t + 0.24039;
  const x2 = x * x, x3 = x2 * x;
  const y = k < 2222 ? -1.1063814 * x3 - 1.3481102 * x2 + 2.18555832 * x - 0.20219683
    : k < 4000 ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867
      : 3.081758 * x3 - 5.8733867 * x2 + 3.75112997 * x - 0.37001483;
  const X = x / y, Z = (1 - x - y) / y;
  const c = [3.2406 * X - 1.5372 - 0.4986 * Z, -0.9689 * X + 1.8758 + 0.0415 * Z, 0.0557 * X - 0.204 + 1.057 * Z].map((v) => Math.max(0, v));
  const l = lum(c);
  return c.map((v) => v / l);
}

const WHITE = kelvinToRGB(5600);     // blanc de référence de l'appareil : la lumière du jour est neutre à l'image

const phaseR = (c) => (3 / (16 * PI)) * (1 + c * c);
// Cornette-Shanks : Henyey-Greenstein corrigé, énergie normalisée
function phaseM(c, g) {
  const g2 = g * g;
  return ((3 / (8 * PI)) * (1 - g2) * (1 + c * c)) / ((2 + g2) * Math.pow(Math.max(1e-4, 1 + g2 - 2 * g * c), 1.5));
}
const raySphereTop = (r, mu) => -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + RT * RT));
const hitsGround = (r, mu) => mu < 0 && r * r * (mu * mu - 1) + RG * RG > 0;

class Atmosphere {
  constructor(theme) {
    const a = theme.atmosphere || {}, tm = theme.time || {}, cl = a.clouds || {};
    this.bR = (a.rayleigh || [5.8, 13.5, 33.1]).map((v) => v * 1e-3);
    this.bMs = (a.mieColor || [1, 1, 1]).map((v) => v * 4e-3 * (a.mie ?? 1));   // diffusion par les aérosols
    this.bMe = 4.4e-3 * (a.mie ?? 1);                                         // extinction par les aérosols
    this.bA = (a.absorb || [0.65, 1.88, 0.085]).map((v) => v * 1e-3);         // absorption (ozone ou équivalent)
    this.HR = a.rayleighHeight || 8; this.HM = a.mieHeight || 1.2; this.g = a.mieG ?? 0.78;
    this.gain = a.skyGain ?? 1.4;                                             // ciel légèrement rehaussé par rapport au soleil
    this.dir = theme.sunDir ? norm(theme.sunDir) : [0, 1, 0];
    this.kelvin = tm.kelvin || 5800;
    this.top = kelvinToRGB(this.kelvin).map((v, q) => ((v / WHITE[q]) * (tm.lux || 130000)) / LUX_PER_UNIT);
    this.albedo = a.groundAlbedo || (theme.ground ? hexToLinear(theme.ground.base) : [0.3, 0.3, 0.3]).map((v) => clamp(v, 0.02, 0.85));
    this.cover = clamp(cl.cover ?? 0, 0, 1);
    this.deck = cl.tint || [1, 1, 1];
    this.buildTransmittance();
    this.buildMulti();
    // soleil au sol, atténué par la couverture nuageuse (percées : theme.atmosphere.clouds.sunThrough)
    const through = cl.sunThrough ?? 1 - 0.92 * this.cover ** 3;
    const T = this.trans(RG + EYE, this.dir[1], [0, 0, 0]);
    this.sun = T.map((v, i) => v * this.top[i] * through);
    this.buildTable();
    // exposition préalable : l'œil (et l'appareil) s'adapte en grande partie à l'éclairement global de la scène
    const key = lum(this.sun) * 0.65 + lum(this.skyDown);
    this.pre = Math.pow(3.2 / Math.max(1e-9, key), tm.adapt ?? 0.85) * 2 ** (tm.ev || 0);
    for (let i = 0; i < this.table.length; i++) this.table[i] *= this.pre;
    this.sun = this.sun.map((v) => v * this.pre);
    this.skyDown = this.skyDown.map((v) => v * this.pre);
    this.topE = this.top.map((v) => v * this.pre);
  }

  density(h, out) {
    out[0] = Math.exp(-h / this.HR); out[1] = Math.exp(-h / this.HM); out[2] = Math.max(0, 1 - Math.abs(h - 25) / 15);
    return out;
  }

  // Transmittance vers le sommet de l'atmosphère : table (altitude, cosinus)
  buildTransmittance() {
    const NR = this.NR = 32, NM = this.NM = 96;
    this.tT = new Float32Array(NR * NM * 3);
    const d = [0, 0, 0];
    for (let j = 0; j < NR; j++) for (let i = 0; i < NM; i++) {
      const r = RG + (RT - RG) * (j / (NR - 1)) ** 2 + 0.001, mu = this.muOf(i / (NM - 1));
      const L = raySphereTop(r, mu), n = 40;
      let a = 0, b = 0, c = 0;
      for (let k = 0; k < n; k++) {
        const t = ((k + 0.5) / n) ** 2 * L, dt = ((2 * k + 1) / (n * n)) * L;
        this.density(Math.max(0, Math.sqrt(r * r + t * t + 2 * r * mu * t) - RG), d);
        a += d[0] * dt; b += d[1] * dt; c += d[2] * dt;
      }
      const o = (j * NM + i) * 3;
      for (let q = 0; q < 3; q++) this.tT[o + q] = Math.exp(-(this.bR[q] * a + this.bMe * b + this.bA[q] * c));
    }
  }
  muOf(u) { const s = u * 2 - 1; return Math.sign(s) * s * s * (s < 0 ? 0.3 : 1); }   // plus fin près de l'horizon
  uOf(mu) { return 0.5 + 0.5 * Math.sign(mu) * Math.sqrt(Math.min(1, Math.abs(mu) / (mu < 0 ? 0.3 : 1))); }
  trans(r, mu, out) {
    const fj = Math.sqrt(clamp((r - RG) / (RT - RG), 0, 1)) * (this.NR - 1), fi = this.uOf(mu) * (this.NM - 1);
    // ombre de la planète, adoucie sur la largeur apparente du soleil
    const hz = -Math.sqrt(Math.max(0, 1 - (RG / r) ** 2)), sh = clamp((mu - hz) / 0.012 + 0.5, 0, 1);
    const j0 = Math.min(this.NR - 2, fj | 0), i0 = Math.min(this.NM - 2, fi | 0), a = fj - j0, b = fi - i0;
    const o = (j0 * this.NM + i0) * 3, p = o + this.NM * 3, t = this.tT;
    for (let q = 0; q < 3; q++) out[q] = sh * ((t[o + q] * (1 - b) + t[o + 3 + q] * b) * (1 - a) + (t[p + q] * (1 - b) + t[p + 3 + q] * b) * a);
    return out;
  }

  // Diffusion multiple : luminance isotrope d'ordre 2 divisée par (1 - part re-diffusée)
  buildMulti() {
    const NH = this.mH = 10, NS = this.mS = 24;
    this.tM = new Float32Array(NH * NS * 3);
    const D = 24, d = [0, 0, 0], Ts = [0, 0, 0];
    for (let j = 0; j < NH; j++) for (let i = 0; i < NS; i++) {
      const r = RG + 0.01 + (RT - RG) * (j / NH) ** 1.5, mus = this.muOf(i / (NS - 1));
      const L2 = [0, 0, 0], F = [0, 0, 0];
      for (let k = 0; k < D; k++) {
        const y = 1 - (2 * k + 1) / D, s = Math.sqrt(1 - y * y), ph = k * 2.399963, cx = Math.cos(ph) * s;
        const c = y * mus + cx * Math.sqrt(1 - mus * mus);
        const gnd = hitsGround(r, y);
        const L = gnd ? -r * y - Math.sqrt(r * r * (y * y - 1) + RG * RG) : raySphereTop(r, y);
        const n = 12, T = [1, 1, 1];
        for (let m = 0; m < n; m++) {
          const t = ((m + 0.5) / n) ** 2 * L, dt = ((2 * m + 1) / (n * n)) * L;
          const rr = Math.sqrt(r * r + t * t + 2 * r * y * t);
          this.density(rr - RG, d);
          this.trans(rr, clamp((r * mus + t * c) / rr, -1, 1), Ts);
          for (let q = 0; q < 3; q++) {
            const sc = this.bR[q] * d[0] + this.bMs[q] * d[1], ex = this.bR[q] * d[0] + this.bMe * d[1] + this.bA[q] * d[2] + 1e-7;
            const st = Math.exp(-ex * dt), w = (T[q] * (1 - st)) / ex;
            L2[q] += (w * sc * Ts[q]) / (4 * PI) / D; F[q] += (w * sc) / D; T[q] *= st;
          }
        }
        if (gnd) { this.trans(RG + 0.01, mus, Ts); for (let q = 0; q < 3; q++) L2[q] += (T[q] * Ts[q] * Math.max(0, mus) * this.albedo[q]) / PI / D; }
      }
      for (let q = 0; q < 3; q++) this.tM[(j * NS + i) * 3 + q] = L2[q] / (1 - Math.min(0.97, F[q]));
    }
  }
  multi(r, mu, out) {
    const fj = clamp(((r - RG) / (RT - RG)) ** (1 / 1.5), 0, 1) * this.mH, fi = this.uOf(mu) * (this.mS - 1);
    const j0 = clamp(fj | 0, 0, this.mH - 2), i0 = Math.min(this.mS - 2, fi | 0), a = clamp(fj - j0, 0, 1), b = fi - i0;
    const o = (j0 * this.mS + i0) * 3, p = o + this.mS * 3, t = this.tM;
    for (let q = 0; q < 3; q++) out[q] = (t[o + q] * (1 - b) + t[o + 3 + q] * b) * (1 - a) + (t[p + q] * (1 - b) + t[p + 3 + q] * b) * a;
    return out;
  }

  // Ciel clair au-dessus de l'horizon (intégration le long du rayon)
  clear(dir, out) {
    const r = RG + EYE, mu = Math.max(0.0015, dir[1]), s = this.dir;
    const c = clamp(dir[0] * s[0] + dir[1] * s[1] + dir[2] * s[2], -1, 1);
    const L = raySphereTop(r, mu), n = 32, T = [1, 1, 1], d = [0, 0, 0], Ts = [0, 0, 0], Ms = [0, 0, 0];
    const pr = phaseR(c), pm = phaseM(c, this.g);
    out[0] = out[1] = out[2] = 0;
    for (let m = 0; m < n; m++) {
      const t = ((m + 0.5) / n) ** 2 * L, dt = ((2 * m + 1) / (n * n)) * L;
      const rr = Math.sqrt(r * r + t * t + 2 * r * mu * t), ms = clamp((r * s[1] + t * c) / rr, -1, 1);
      this.density(rr - RG, d); this.trans(rr, ms, Ts); this.multi(rr, ms, Ms);
      for (let q = 0; q < 3; q++) {
        const sr = this.bR[q] * d[0], sm = this.bMs[q] * d[1], ex = sr + this.bMe * d[1] + this.bA[q] * d[2] + 1e-7;
        const st = Math.exp(-ex * dt);
        out[q] += (T[q] * (1 - st) / ex) * ((sr * pr + sm * pm) * Ts[q] + (sr + sm) * Ms[q]) * this.top[q] * this.gain;
        T[q] *= st;
      }
    }
    return out;
  }

  // Table du ciel moyen : ciel clair mélangé à la couche nuageuse, sol éclairé sous l'horizon.
  // u = azimut atan2(x, z) / 2PI, v = 0,5 + 0,5 signe(e) racine(|e| / (PI/2)) : plus fin près de l'horizon.
  buildTable() {
    const T = this.table = new Float32Array(W * H * 3), C = this.clearTable = new Float32Array(W * H * 3), L = [0, 0, 0], dir = [0, 0, 0];
    const E = [0, 0, 0], half = H / 2;
    for (let j = half; j < H; j++) {
      const e = elevOf((j + 0.5) / H), dE = elevOf((j + 1) / H) - elevOf(j / H), ce = Math.cos(e), se = Math.sin(e);
      for (let i = 0; i < W; i++) {
        const az = ((i + 0.5) / W) * 2 * PI;
        dir[0] = Math.sin(az) * ce; dir[1] = se; dir[2] = Math.cos(az) * ce;
        this.clear(dir, L);
        for (let q = 0; q < 3; q++) { C[(j * W + i) * 3 + q] = L[q]; E[q] += (L[q] * ce * se * dE * 2 * PI) / W; }
      }
    }
    // couche nuageuse moyenne (loi du ciel couvert de la CIE), nourrie par le soleil et le ciel au-dessus d'elle
    const Tz = this.trans(RG + 2, this.dir[1], [0, 0, 0]);
    const above = E.map((v, q) => v + this.top[q] * Tz[q] * Math.max(0.04, this.dir[1]));
    this.deckL = above.map((v, q) => (v * 0.42 * this.deck[q]) / PI);
    const c = this.cover ** 1.4;
    this.skyDown = [0, 0, 0];
    for (let j = half; j < H; j++) {
      const e = elevOf((j + 0.5) / H), dE = elevOf((j + 1) / H) - elevOf(j / H), ce = Math.cos(e), se = Math.sin(e);
      const cie = ((1 + 2 * se) / 3) * (9 / 7), k = c * (1 - 0.25 * Math.exp(-se * 14));
      for (let i = 0; i < W; i++) for (let q = 0; q < 3; q++) {
        const o = (j * W + i) * 3 + q, v = C[o] * (1 - k) + this.deckL[q] * cie * k;
        T[o] = v; this.skyDown[q] += (v * ce * se * dE * 2 * PI) / W;
      }
    }
    // sol : éclairement x albédo / PI, noyé dans la brume près de l'horizon
    for (let q = 0; q < 3; q++) {
      const g = ((this.skyDown[q] + this.sun[q] * Math.max(0, this.dir[1])) * this.albedo[q]) / PI;
      for (let j = 0; j < half; j++) {
        const f = Math.exp(elevOf((j + 0.5) / H) * 9);
        for (let i = 0; i < W; i++) T[(j * W + i) * 3 + q] = g * (1 - f) + T[(half * W + i) * 3 + q] * f;
      }
    }
  }
}
function elevOf(v) { const s = v * 2 - 1; return Math.sign(s) * s * s * (PI / 2); }
function norm(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }

const cache = new WeakMap();
export function atmosphere(theme) {
  let a = cache.get(theme);
  if (!a) cache.set(theme, (a = new Atmosphere(theme)));
  return a;
}

function lookup(data, x, y, z, out) {
  let fu = (Math.atan2(x, z) / (2 * PI)) * W - 0.5;
  if (fu < 0) fu += W;
  const e = Math.asin(clamp(y, -1, 1)) / (PI / 2);
  let fv = (0.5 + 0.5 * Math.sign(e) * Math.sqrt(Math.abs(e))) * H - 0.5;
  fv = e >= 0 ? Math.max(fv, H / 2) : Math.min(fv, H / 2 - 1);      // pas d'interpolation à travers l'horizon
  fv = clamp(fv, 0, H - 1);
  const i0 = Math.floor(fu) % W, i1 = (i0 + 1) % W, j0 = Math.min(H - 2, Math.floor(fv)), a = fu - Math.floor(fu), b = fv - j0;
  for (let q = 0; q < 3; q++) {
    out[q] = (data[(j0 * W + i0) * 3 + q] * (1 - a) + data[(j0 * W + i1) * 3 + q] * a) * (1 - b)
      + (data[((j0 + 1) * W + i0) * 3 + q] * (1 - a) + data[((j0 + 1) * W + i1) * 3 + q] * a) * b;
  }
  return out;
}

export function skyRadiance(theme, dir, out = [0, 0, 0]) {
  return Array.isArray(dir) || ArrayBuffer.isView(dir) ? lookup(atmosphere(theme).table, dir[0], dir[1], dir[2], out) : lookup(atmosphere(theme).table, dir.x, dir.y, dir.z, out);
}

export const skyTable = (theme) => ({ w: W, h: H, data: atmosphere(theme).table });

// Ciel sans nuages (les nuages sont dessinés par-dessus par clouds.js), même disposition que skyTable.
export function clearTable(theme) {
  const a = atmosphere(theme), d = a.clearTable, out = new Float32Array(d.length);
  for (let j = 0; j < H; j++) {
    const s = Math.max(j, H / 2) * W * 3;                            // sous l'horizon : prolongement de l'horizon
    for (let k = 0; k < W * 3; k++) out[j * W * 3 + k] = d[s + k] * a.pre;
  }
  return { w: W, h: H, data: out };
}

export function sunLight(theme) {
  const a = atmosphere(theme);
  return { dir: a.dir, color: a.sun.slice(), kelvin: a.kelvin, lux: (lum(a.sun) / a.pre) * LUX_PER_UNIT };
}

export function skySH(theme) {
  const sh = Array.from({ length: 9 }, () => [0, 0, 0]), T = atmosphere(theme).table;
  for (let j = 0; j < H; j++) {
    const e = elevOf((j + 0.5) / H), dw = (Math.sin(elevOf((j + 1) / H)) - Math.sin(elevOf(j / H))) * ((2 * PI) / W), ce = Math.cos(e), y = Math.sin(e);
    for (let i = 0; i < W; i++) {
      const az = ((i + 0.5) / W) * 2 * PI, x = Math.sin(az) * ce, z = Math.cos(az) * ce, o = (j * W + i) * 3;
      const b = [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
      for (let k = 0; k < 9; k++) for (let q = 0; q < 3; q++) sh[k][q] += T[o + q] * b[k] * dw;
    }
  }
  const f = fillLight(theme);
  for (let q = 0; q < 3; q++) sh[0][q] += (f[q] / PI) * 4 * PI * 0.282095;
  return sh;
}

// Lumière d'appoint (theme.fill : lueur d'une géante gazeuse, d'un abysse) : éclairement reçu de toutes parts, en part de celui
// du soleil. N'éclaire que les surfaces ; le ciel affiché n'en tient pas compte.
export function fillLight(theme) {
  if (!theme.fill) return [0, 0, 0];
  const k = theme.fill.k * Math.max(...sunLight(theme).color);
  return hexToLinear(theme.fill.color).map((v) => v * k);
}

// Éclairement reçu par une surface horizontale tournée vers le haut / le bas (lumière hémisphérique de repli).
export function hemisphere(theme) {
  const a = atmosphere(theme), f = fillLight(theme);
  return { up: a.skyDown.map((v, q) => v + f[q]), down: a.albedo.map((v, q) => v * (a.skyDown[q] + a.sun[q] * Math.max(0, a.dir[1])) + f[q]) };
}

// Couleur du ciel à l'horizon en fonction de l'azimut, ajustée par moindres carrés sur la base
// { 1, c, c², HG(c) } avec c = cosinus de l'écart d'azimut avec le soleil : les matériaux retrouvent la teinte
// exacte du ciel derrière eux sans lire de texture. Extinctions par mètre pour la perspective aérienne.
export const FOG_G = 0.72;
export const fogHG = (c) => 0.12 / Math.pow(1 + FOG_G * FOG_G - 2 * FOG_G * c, 1.5);
export function fogModel(theme) {
  const f = (theme.atmosphere && theme.atmosphere.fog) || {}, a = atmosphere(theme);
  const sl = Math.hypot(a.dir[0], a.dir[2]) || 1, sx = a.dir[0] / sl, sz = a.dir[2] / sl;
  const M = Array.from({ length: 4 }, () => new Float64Array(7)), L = [0, 0, 0];
  let hi = 0, lo = 0;
  for (let i = 0; i < 96; i++) {
    const az = (i / 96) * 2 * PI, x = Math.sin(az), z = Math.cos(az), c = x * sx + z * sz;
    skyRadiance(theme, [x * 0.94, 0.34, z * 0.94], L); hi += lum(L);
    skyRadiance(theme, [x * 0.9998, 0.02, z * 0.9998], L); lo += lum(L);
    const b = [1, c, c * c, fogHG(c)];
    for (let r = 0; r < 4; r++) { for (let k = 0; k < 4; k++) M[r][k] += b[r] * b[k]; for (let q = 0; q < 3; q++) M[r][4 + q] += b[r] * L[q]; }
  }
  for (let r = 0; r < 4; r++) M[r][r] += 1e-3;
  for (let p = 0; p < 4; p++) for (let r = 0; r < 4; r++) {
    if (r === p) continue;
    const k = M[r][p] / M[p][p];
    for (let q = p; q < 7; q++) M[r][q] -= k * M[p][q];
  }
  const coef = [0, 1, 2, 3].map((r) => [0, 1, 2].map((q) => M[r][4 + q] / M[r][r]));
  const vis = f.visibility || 9000, tint = f.tint || [1, 1, 1];
  const air = (f.air ?? 5) * 1e-3;                                 // monde réduit : l'air pur compte « air » fois plus
  return {
    coef: coef.map((c) => c.map((v, q) => v * tint[q])), sunH: [sx, sz],
    betaR: a.bR.map((v) => v * air), betaM: 3.9 / vis, height: f.height || 220, near: f.near || 0, fall: Math.min(1.1, hi / lo),
  };
}
