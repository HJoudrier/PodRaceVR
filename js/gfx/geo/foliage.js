// Atlas de feuillage procédural (dessiné une fois par session) : 16 cases, teintes neutres (la couleur vient de
// l'instance), débord de couleur sous les pixels transparents et mipmaps préservant la couverture alpha.
import * as THREE from 'three';
import { mulberry32 } from '../../util.js';
import { T } from '../tier.js';

export const CELLS = { broad: 0, crown: 1, conifer: 2, spray: 3, palm: 4, fern: 5, jungle: 6, moss: 7, grass: 8, reed: 9, flower: 10, dry: 11, tendril: 12, bush: 13, banana: 14, needle: 15 };
// [u0, v0, u1, v1] d'une case, avec une petite marge contre le débordement des mipmaps.
export function cell(name) {
  const k = CELLS[name], x = k % 4, y = k >> 2, e = 0.004;
  return [x / 4 + e, 1 - (y + 1) / 4 + e, (x + 1) / 4 - e, 1 - y / 4 - e];
}

function draw(S) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const C = S / 4, rnd = mulberry32(4242);
  const tone = (l, hue = 0) => { // luminance 0..1, dérive jaune (+) ou bleue (-)
    const v = 255 * l;
    return `rgb(${Math.min(255, v * (1 + hue * 0.35)) | 0},${Math.min(255, v) | 0},${Math.max(0, v * (0.82 - hue * 0.4)) | 0})`;
  };
  const leaf = (x, y, len, wid, a, col, rib = true) => {
    g.save(); g.translate(x, y); g.rotate(a);
    g.fillStyle = col;
    g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(wid, -len * 0.25, wid * 0.8, -len * 0.75, 0, -len);
    g.bezierCurveTo(-wid * 0.8, -len * 0.75, -wid, -len * 0.25, 0, 0);
    g.fill();
    if (rib) {
      g.fillStyle = 'rgba(0,0,0,0.13)'; // demi-limbe dans l'ombre : donne du relief à chaque feuille
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(wid, -len * 0.25, wid * 0.8, -len * 0.75, 0, -len); g.fill();
      g.strokeStyle = 'rgba(255,255,220,0.28)'; g.lineWidth = Math.max(0.6, wid * 0.1);
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -len * 0.92); g.stroke();
    }
    g.restore();
  };
  const twig = (x0, y0, x1, y1, w, l = 0.32) => {
    g.strokeStyle = tone(l, 0.8); g.lineWidth = w; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + (y1 - y0) * 0.08, (y0 + y1) / 2, x1, y1); g.stroke();
  };
  const inCell = (name, fn) => {
    const k = CELLS[name];
    g.save(); g.beginPath(); g.rect((k % 4) * C, (k >> 2) * C, C, C); g.clip();
    g.translate((k % 4) * C, (k >> 2) * C); fn(); g.restore();
  };
  // amas de feuilles : du fond (sombre) vers l'avant (clair)
  const cluster = (n, R, len, wid, twigs) => () => {
    const cx = C / 2, cy = C / 2;
    for (let k = 0; k < twigs; k++) { const a = rnd() * 6.283, r = R * C * (0.5 + rnd() * 0.4); twig(cx, C * 0.98, cx + Math.cos(a) * r, cy + Math.sin(a) * r, C * 0.012); }
    for (let k = 0; k < n; k++) {
      const f = k / n, a = rnd() * 6.283, r = Math.sqrt(rnd()) * R * C * (1 - f * 0.18);
      const lump = 0.82 + 0.18 * Math.sin(a * 5 + 1.3);
      const x = cx + Math.cos(a) * r * lump, y = cy + Math.sin(a) * r * lump * 0.95;
      const l = len * C * (0.7 + rnd() * 0.6);
      leaf(x, y + l * 0.4, l, wid * C * (0.7 + rnd() * 0.5), Math.atan2(x - cx, cy - y) * 0.75 + (rnd() - 0.5) * 1.5, tone(0.42 + 0.5 * f + rnd() * 0.12, rnd() * 0.5 - 0.1));
    }
  };
  inCell('broad', cluster(105, 0.4, 0.15, 0.045, 7));
  inCell('crown', cluster(420, 0.42, 0.062, 0.021, 9));
  inCell('bush', cluster(190, 0.41, 0.1, 0.028, 9));
  const spray = (droop, dens) => () => {
    twig(C / 2, C * 0.98, C / 2, C * 0.05, C * 0.016, 0.3);
    for (let k = 0; k < 17; k++) {
      const f = k / 17, y = C * (0.94 - f * 0.86), w = C * 0.46 * Math.pow(1 - f, 0.62) + C * 0.03;
      for (const s of [-1, 1]) {
        const x1 = C / 2 + s * w * (0.85 + rnd() * 0.2), y1 = y - w * 0.42 + droop * w * 0.9;
        twig(C / 2, y, x1, y1, C * 0.007, 0.34);
        const n = Math.ceil(w / (C * dens));
        for (let q = 1; q <= n; q++) {
          const u = q / n, px = C / 2 + (x1 - C / 2) * u, py = y + (y1 - y) * u;
          for (const t of [-1, 1]) {
            const a = Math.atan2(x1 - C / 2, y - y1) + t * (0.75 + rnd() * 0.35);
            g.strokeStyle = tone(0.45 + 0.45 * f + rnd() * 0.18, rnd() * 0.3 - 0.2); g.lineWidth = C * 0.0095;
            const L = C * (0.036 + rnd() * 0.02);
            g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.sin(a) * L, py - Math.cos(a) * L); g.stroke();
          }
        }
      }
    }
  };
  inCell('conifer', spray(0.1, 0.017));
  inCell('spray', spray(0.75, 0.017));
  inCell('palm', () => {
    twig(C / 2, C, C / 2, C * 0.03, C * 0.018, 0.75);
    for (let k = 0; k < 40; k++) {
      const f = k / 40, y = C * (0.97 - f * 0.93), L = C * 0.47 * Math.sin(Math.PI * Math.min(1, 0.18 + f * 0.86)) + C * 0.04;
      for (const s of [-1, 1]) leaf(C / 2, y, L * (0.9 + rnd() * 0.15), C * 0.013, s * (1.15 - f * 0.65 + rnd() * 0.12), tone(0.6 + rnd() * 0.35, rnd() * 0.4), true);
    }
  });
  inCell('fern', () => {
    twig(C / 2, C, C / 2, C * 0.03, C * 0.014, 0.55);
    for (let k = 0; k < 30; k++) {
      const f = k / 30, y = C * (0.93 - f * 0.9), L = C * 0.44 * Math.pow(1 - f, 0.8) * Math.min(1, 0.45 + f * 4) + C * 0.015;
      for (const s of [-1, 1]) {
        const a = s * (1.32 - f * 0.45), n = Math.max(3, Math.round(L / (C * 0.026)));
        for (let q = 0; q < n; q++) {
          const u = q / n, px = C / 2 + Math.sin(a) * L * u, py = y - Math.cos(a) * L * u;
          for (const t of [-1, 1]) leaf(px, py, C * 0.045 * (1 - u * 0.75), C * 0.012, a + t * 1.05, tone(0.55 + 0.35 * f + rnd() * 0.12, 0.15), false);
        }
      }
    }
  });
  inCell('jungle', () => {
    for (let k = 0; k < 22; k++) {
      const f = k / 22, a = (k * 2.4) % 6.283, r = C * 0.16 * (1 - f * 0.6);
      leaf(C / 2 + Math.sin(a) * r, C * 0.54 - Math.cos(a) * r, C * (0.27 + rnd() * 0.07), C * 0.085, a + (rnd() - 0.5) * 0.4, tone(0.45 + 0.45 * f + rnd() * 0.08, rnd() * 0.3));
    }
  });
  inCell('moss', () => {
    for (let k = 0; k < 46; k++) {
      const x = C * (0.08 + rnd() * 0.84), L = C * (0.35 + rnd() * 0.6) * (1 - Math.abs(x / C - 0.5) * 0.7);
      g.strokeStyle = tone(0.5 + rnd() * 0.4, 0.1); g.lineWidth = C * (0.006 + rnd() * 0.008);
      g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + (rnd() - 0.5) * C * 0.06, L * 0.4, x + (rnd() - 0.5) * C * 0.08, L * 0.7, x + (rnd() - 0.5) * C * 0.05, L); g.stroke();
      for (let q = 0; q < 9; q++) leaf(x + (rnd() - 0.5) * C * 0.02, L * (q / 9), C * 0.045, C * 0.01, Math.PI + (rnd() - 0.5) * 1.8, tone(0.5 + rnd() * 0.4, 0.1), false);
    }
  });
  const blades = (n, wid, h0, h1, spread, hue, base = 0.45) => {
    for (let k = 0; k < n; k++) {
      const f = k / n, x = C * (0.5 + (rnd() - 0.5) * spread * 0.62), H = C * (h0 + rnd() * (h1 - h0)), b = (x / C - 0.5) * C * 0.75 + (rnd() - 0.5) * C * 0.2;
      const grd = g.createLinearGradient(0, C, 0, C - H);
      grd.addColorStop(0, tone(base * 0.8, hue)); grd.addColorStop(1, tone(base + 0.4 + 0.12 * f, hue + rnd() * 0.3));
      g.fillStyle = grd;
      const w = C * wid * (0.7 + rnd() * 0.6);
      g.beginPath(); g.moveTo(x - w, C); g.quadraticCurveTo(x - w + b * 0.25, C - H * 0.6, x + b, C - H); g.quadraticCurveTo(x + w + b * 0.25, C - H * 0.55, x + w, C); g.fill();
    }
  };
  inCell('grass', () => blades(64, 0.013, 0.45, 0.95, 1.25, 0.1));
  inCell('dry', () => blades(38, 0.0085, 0.35, 0.92, 1.1, 0.35, 0.5));
  inCell('reed', () => {
    blades(30, 0.011, 0.55, 0.97, 1.0, 0.15);
    for (let k = 0; k < 6; k++) { const x = C * (0.16 + k * 0.135), h = C * (0.8 + rnd() * 0.14); twig(x, C, x, C - h, C * 0.008, 0.6); g.fillStyle = tone(0.34, 0.9); g.beginPath(); g.ellipse(x, C - h + C * 0.03, C * 0.017, C * 0.07, 0, 0, 6.3); g.fill(); }
  });
  inCell('flower', () => {
    blades(40, 0.011, 0.35, 0.7, 1.2, 0.1);
    for (let k = 0; k < 15; k++) {
      const x = C * (0.1 + rnd() * 0.8), y = C * (0.1 + rnd() * 0.42);
      twig(C * 0.5 + (x - C * 0.5) * 0.7, C, x, y, C * 0.006, 0.5);
      for (let q = 0; q < 6; q++) leaf(x, y, C * 0.042, C * 0.018, q * 1.047, 'rgb(255,250,240)', false);
      g.fillStyle = 'rgb(255,205,70)'; g.beginPath(); g.arc(x, y, C * 0.012, 0, 6.3); g.fill();
    }
  });
  inCell('tendril', () => {
    for (let k = 0; k < 15; k++) {
      const x = C * (0.12 + (k / 15) * 0.78), H = C * (0.4 + rnd() * 0.5), s = rnd() < 0.5 ? -1 : 1, r = C * (0.03 + rnd() * 0.035);
      g.strokeStyle = tone(0.55 + rnd() * 0.35, rnd() * 0.3); g.lineWidth = C * 0.014; g.lineCap = 'round';
      g.beginPath(); g.moveTo(C * 0.5 + (x - C * 0.5) * 0.7, C); g.quadraticCurveTo(x, C - H * 0.5, x, C - H);
      for (let q = 0; q < 14; q++) { const a = q * 0.42, rr = r * (1 - q / 16); g.lineTo(x + s * (r - Math.cos(a) * rr), C - H - Math.sin(a) * rr); }
      g.stroke();
    }
  });
  inCell('banana', () => {
    leaf(C / 2, C, C * 0.97, C * 0.27, 0, tone(0.78, 0.3));
    g.strokeStyle = 'rgba(20,30,10,0.22)'; g.lineWidth = C * 0.005;
    for (let k = 0; k < 34; k++) for (const s of [-1, 1]) { const y = C * (0.96 - k * 0.027); g.beginPath(); g.moveTo(C / 2, y); g.quadraticCurveTo(C / 2 + s * C * 0.14, y - C * 0.03, C / 2 + s * C * 0.24, y - C * 0.1); g.stroke(); }
    g.globalCompositeOperation = 'destination-out'; // déchirures du limbe
    for (const [y, s] of [[0.7, 1], [0.52, -1], [0.38, 1], [0.6, -1], [0.28, -1]]) { g.beginPath(); g.moveTo(C * (0.5 + s * 0.05), C * y); g.lineTo(C * (0.5 + s * 0.3), C * (y - 0.14)); g.lineTo(C * (0.5 + s * 0.3), C * (y - 0.11)); g.fill(); }
    g.globalCompositeOperation = 'source-over';
  });
  inCell('needle', cluster(300, 0.41, 0.12, 0.0085, 10));
  return g.getImageData(0, 0, S, S).data;
}

const CUT = 0.42 * 255;
let cached = null, cachedSize = 0;
export function foliageAtlas() {
  const S = Math.min(1024, Math.max(512, T.texSize));
  if (cached && cachedSize === S) return cached;
  const src = draw(S);
  const L0 = new Uint8Array(S * S * 4);
  // couleur moyenne par case sous les pixels transparents (pas de liseré sombre) + image retournée (v vers le haut)
  const C = S / 4;
  for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 4; cx++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = cy * C; y < (cy + 1) * C; y += 3) for (let x = cx * C; x < (cx + 1) * C; x += 3) { const i = 4 * (y * S + x); if (src[i + 3] > 200) { r += src[i]; g += src[i + 1]; b += src[i + 2]; n++; } }
    n = n || 1; r /= n; g /= n; b /= n;
    for (let y = cy * C; y < (cy + 1) * C; y++) for (let x = cx * C; x < (cx + 1) * C; x++) {
      const i = 4 * (y * S + x), o = 4 * ((S - 1 - y) * S + x), a = src[i + 3];
      if (a > 40) { L0[o] = src[i]; L0[o + 1] = src[i + 1]; L0[o + 2] = src[i + 2]; } else { L0[o] = r; L0[o + 1] = g; L0[o + 2] = b; }
      L0[o + 3] = a;
    }
  }
  // part de pixels opaques de chaque case au niveau 0 : chaque mipmap est rééchelonnée pour la conserver
  const hist = new Uint32Array(256);
  const histogram = (d, s, cx, cy) => {
    const c = s / 4; hist.fill(0);
    for (let y = cy * c; y < (cy + 1) * c; y++) for (let o = 4 * (y * s + cx * c) + 3, e = o + 4 * c; o < e; o += 4) hist[d[o]]++;
    return c * c;
  };
  const want = [];
  for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 4; cx++) {
    const n = histogram(L0, S, cx, cy); let k = 0;
    for (let a = Math.ceil(CUT); a < 256; a++) k += hist[a];
    want.push(k / n);
  }
  const mips = [{ data: L0, width: S, height: S }];
  let prev = L0;
  for (let s = S >> 1; s >= 1; s >>= 1) {
    const d = new Uint8Array(s * s * 4), q = s * 2;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const a = 4 * (2 * y * q + 2 * x), b = a + 4, c = a + 4 * q, e = c + 4, o = 4 * (y * s + x);
      for (let k = 0; k < 4; k++) d[o + k] = (prev[a + k] + prev[b + k] + prev[c + k] + prev[e + k] + 2) >> 2;
    }
    prev = d;
    let out = d;
    if (s >= 16) {
      out = new Uint8Array(d);
      for (let cy = 0; cy < 4; cy++) for (let cx = 0; cx < 4; cx++) {
        // seuil d'alpha qui laisse passer la même proportion de pixels
        const n = histogram(d, s, cx, cy), c = s / 4; let q = 0, a = 255;
        while (a > 21 && q + hist[a] <= want[cy * 4 + cx] * n) q += hist[a--];
        const k = Math.min(5, CUT / a);
        for (let y = cy * c; y < (cy + 1) * c; y++) for (let x = cx * c; x < (cx + 1) * c; x++) { const o = 4 * (y * s + x) + 3; out[o] = Math.min(255, d[o] * k); }
      }
    }
    mips.push({ data: out, width: s, height: s });
  }
  const t = new THREE.DataTexture(L0, S, S, THREE.RGBAFormat);
  t.mipmaps = mips; t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = Math.min(4, T.aniso);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  if (cached) cached.dispose();
  cached = t; cachedSize = S;
  return t;
}
