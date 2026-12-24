// Houle précalculée : spectre de Phillips transformé par FFT inverse au premier usage, en une boucle temporelle parfaite
// (chaque fréquence est arrondie à un multiple de 2 PI / période). Résultat : tableau de 32 textures 128 x 128 avec mips.
// RG = pentes x et z, B = hauteur, A = compression horizontale (là où naît l'écume). Aucune FFT pendant la course.
import * as THREE from 'three';
import { mulberry32 } from '../../util.js';

export const OCEAN_FRAMES = 32, OCEAN_PERIOD = 9, OCEAN_SIZE = 64;   // images, secondes, mètres
export const OCEAN_SLOPE = 0.62;                                       // pente représentée par la valeur 1

function fft1(re, im, o, stride, N, cos, sin) {
  for (let i = 1, j = 0; i < N; i++) {
    let b = N >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) { const a = o + i * stride, c = o + j * stride; let t = re[a]; re[a] = re[c]; re[c] = t; t = im[a]; im[a] = im[c]; im[c] = t; }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const h = len >> 1, st = N / len;
    for (let i = 0; i < N; i += len) for (let k = 0; k < h; k++) {
      const a = o + (i + k) * stride, b = a + h * stride, wr = cos[k * st], wi = sin[k * st];
      const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}

let tex = null;
export function oceanTexture() {
  if (tex) return tex;
  const N = 128, F = OCEAN_FRAMES, L = OCEAN_SIZE, rnd = mulberry32(2024), n2 = N * N;
  const cos = new Float32Array(N / 2), sin = new Float32Array(N / 2);
  for (let k = 0; k < N / 2; k++) { cos[k] = Math.cos((2 * Math.PI * k) / N); sin[k] = Math.sin((2 * Math.PI * k) / N); }
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.2832 * rnd());
  const kx = new Float32Array(n2), kz = new Float32Array(n2), kl = new Float32Array(n2), w = new Float32Array(n2), h0r = new Float32Array(n2), h0i = new Float32Array(n2);
  const w0 = (2 * Math.PI) / OCEAN_PERIOD, V = 9, Lw = (V * V) / 9.81;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = j * N + i, x = ((i < N / 2 ? i : i - N) * 2 * Math.PI) / L, z = ((j < N / 2 ? j : j - N) * 2 * Math.PI) / L, k = Math.hypot(x, z);
    kx[o] = x; kz[o] = z; kl[o] = k;
    if (k < 1e-6) continue;
    w[o] = Math.max(1, Math.round(Math.sqrt(9.81 * k) / w0)) * w0;
    const c = x / k, p = (Math.exp(-1 / (k * Lw) ** 2) / k ** 4) * (0.12 + c * c) * (c < 0 ? 0.35 : 1) * Math.exp(-k * k * 0.0025);
    const a = Math.sqrt(p / 2); h0r[o] = gauss() * a; h0i[o] = gauss() * a;
  }
  const A = [new Float32Array(n2), new Float32Array(n2)], B = [new Float32Array(n2), new Float32Array(n2)];
  const raw = new Float32Array(n2 * F * 4); let s2 = 0, hh = 0, jj = 0;
  for (let f = 0; f < F; f++) {
    const t = (f / F) * OCEAN_PERIOD;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const o = j * N + i, m = ((N - j) % N) * N + ((N - i) % N), c = Math.cos(w[o] * t), s = Math.sin(w[o] * t);
      // H = h0(k) e^{iwt} + conj(h0(-k)) e^{-iwt} : champ réel
      const hr = h0r[o] * c - h0i[o] * s + h0r[m] * c - h0i[m] * s, hi = h0r[o] * s + h0i[o] * c - h0r[m] * s - h0i[m] * c;
      // deux champs réels par FFT : pente x + i pente z, hauteur + i compression
      A[0][o] = -kx[o] * hi - kz[o] * hr; A[1][o] = kx[o] * hr - kz[o] * hi;
      B[0][o] = hr - kl[o] * hi; B[1][o] = hi + kl[o] * hr;
    }
    for (const [re, im] of [A, B]) {
      for (let j = 0; j < N; j++) fft1(re, im, j * N, 1, N, cos, sin);
      for (let i = 0; i < N; i++) fft1(re, im, i, N, N, cos, sin);
    }
    for (let o = 0; o < n2; o++) {
      const q = (f * n2 + o) * 4;
      raw[q] = A[0][o]; raw[q + 1] = A[1][o]; raw[q + 2] = B[0][o]; raw[q + 3] = B[1][o];
      s2 += A[0][o] ** 2 + A[1][o] ** 2; hh += B[0][o] ** 2; jj += B[1][o] ** 2;
    }
  }
  // pente quadratique moyenne ramenée à 0,17 : une mer formée ; l'amplitude réelle est réglée par planète
  const c = n2 * F, ks = (0.17 / Math.sqrt(s2 / c)) / OCEAN_SLOPE, kh = 1 / (3 * Math.sqrt(hh / c)), kj = 1 / (3 * Math.sqrt(jj / c));
  const d = new Uint8Array(raw.length), q8 = (v) => Math.max(0, Math.min(255, (v * 0.5 + 0.5) * 255));
  for (let i = 0; i < raw.length; i += 4) { d[i] = q8(raw[i] * ks); d[i + 1] = q8(raw[i + 1] * ks); d[i + 2] = q8(raw[i + 2] * kh); d[i + 3] = q8(raw[i + 3] * kj); }
  tex = new THREE.DataArrayTexture(d, N, N, F);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;
  return tex;
}

// Disque à densité radiale, centré sur la caméra dans le vertex shader (rayon final en mètres).
export function radialGrid(rings, segs, radius, power = 3) {
  const p = [0, 0, 0], idx = [];
  for (let r = 1; r <= rings; r++) for (let s = 0; s < segs; s++) {
    const R = radius * (r / rings) ** power, a = ((s + (r & 1) * 0.5) / segs) * Math.PI * 2;
    p.push(Math.cos(a) * R, 0, Math.sin(a) * R);
  }
  for (let s = 0; s < segs; s++) idx.push(0, 1 + ((s + 1) % segs), 1 + s);
  for (let r = 0; r < rings - 1; r++) for (let s = 0; s < segs; s++) {
    const a = 1 + r * segs + s, b = 1 + r * segs + ((s + 1) % segs), c = a + segs, d = b + segs;
    if (r & 1) idx.push(a, b, c, b, d, c); else idx.push(a, d, c, a, b, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx);
  return g;
}
