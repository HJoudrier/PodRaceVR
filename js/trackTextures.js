// Revêtement de la piste, calculé une fois au chargement : couleur, relief (normales) et rugosité / occlusion,
// dérivés d'un même champ de hauteur. Les couleurs viennent du thème (`theme.road`).
//  - pistes naturelles : sol tassé, rides de souffle, sillons de trajectoire, cailloux, matière qui déborde sur les vibreurs ;
//  - pistes construites : dalles, joints, fissures, traînées de gomme et de suie, ligne axiale usée.
import * as THREE from 'three';
import { mulberry32, clamp, smoothstep, lerp } from './util.js';
import { T } from './gfx/tier.js';

const W_M = 40, L_M = 30; // dimensions couvertes (mètres) : largeur moyenne de piste x longueur de répétition

// Bruit de valeur périodique (px x py cellules sur l'image), précalculé : quelques nanosecondes par lecture.
function tileNoise(px, py, seed) {
  const rnd = mulberry32(seed), t = new Float32Array(px * py);
  for (let i = 0; i < t.length; i++) t[i] = rnd() * 2 - 1;
  return (u, v) => {
    const x = u * px, y = v * py, i = Math.floor(x), j = Math.floor(y);
    let fx = x - i, fy = y - j;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const i0 = ((i % px) + px) % px, i1 = (i0 + 1) % px, j0 = (((j % py) + py) % py) * px, j1 = ((((j + 1) % py) + py) % py) * px;
    return (t[j0 + i0] * (1 - fx) + t[j0 + i1] * fx) * (1 - fy) + (t[j1 + i0] * (1 - fx) + t[j1 + i1] * fx) * fy;
  };
}

// '#rrggbb', nombre ou 'rgba(r,g,b,a)' -> [r, g, b, a] en 0..255 (sRGB) et alpha 0..1
export function parseColor(c, a = 1) {
  if (typeof c === 'number') return [(c >> 16) & 255, (c >> 8) & 255, c & 255, a];
  const m = /rgba?\(([^)]+)\)/.exec(c || '');
  if (m) { const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; }
  return parseColor(parseInt(String(c).slice(1), 16), a);
}

function dataTexture(data, W, H, srgb) {
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = Math.max(2, T.aniso);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export function makeRoadTextures(th, hard) {
  const r = th.road, S = T.texSize >= 1024 ? 1024 : 512, H = 512; // 4 ou 8 cm par texel en travers, 6 cm en long
  const base = parseColor(r.base), dark = parseColor(r.speckDark), light = parseColor(r.speckLight);
  const rd = parseColor(r.rippleDark), rl = parseColor(r.rippleLight), gv = parseColor(r.groove);
  const kA = parseColor(r.kerbA), kB = parseColor(r.kerbB), line = r.line ? parseColor(r.line) : null, sand = parseColor(th.shoulder);
  const n1 = tileNoise(8, 6, 11), n2 = tileNoise(37, 29, 12), n3 = tileNoise(150, 113, 13), n4 = tileNoise(9, 7, 14);
  const streak = tileNoise(210, 3, 15), streak2 = tileNoise(70, 2, 16), warp = tileNoise(1, 5, 17), edge = tileNoise(2, 13, 18), edge2 = tileNoise(6, 53, 19);
  const crack = tileNoise(11, 9, 20), crack2 = tileNoise(31, 25, 21);
  const rnd = mulberry32(42), grain = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) grain[i] = rnd() * 2 - 1;
  const marks = Array.from({ length: 7 }, () => ({ u: 0.15 + 0.7 * rnd(), v: rnd(), a: 0.012 + 0.02 * rnd(), b: 0.06 + 0.12 * rnd(), k: 0.18 + 0.3 * rnd() }));

  const rgb = new Uint8Array(S * H * 4), hgt = new Float32Array(S * H), rough = new Float32Array(S * H);
  const KW = 0.042;
  for (let y = 0; y < H; y++) {
    const v = y / H, wob = 0.012 * warp(0, v);
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S, o = y * S + x;
      const a = n1(u, v), b = n2(u, v), c = n3(u, v), g0 = grain[(x * 131 + y * 757 + ((x * y) >> 3)) & 4095];
      const uw = u + wob;
      const groove = clamp(Math.exp(-(((uw - 0.32) / 0.075) ** 2)) + Math.exp(-(((uw - 0.68) / 0.075) ** 2)), 0, 1);
      const st = streak(uw, v), st2 = streak2(uw, v);
      let R = base[0], G = base[1], B = base[2], h = 0, ro;
      const mix = (k, t) => { R += (k[0] - R) * t; G += (k[1] - G) * t; B += (k[2] - B) * t; };
      const scale = (f) => { R *= f; G *= f; B *= f; };
      scale(1 + 0.07 * a + 0.05 * b + (hard ? 0.035 : 0.05) * c + 0.05 * g0);
      if (hard) {
        // dalles : joints transversaux et axial, teinte propre à chaque dalle
        const pv = v * 4, fv = pv - Math.floor(pv), jv = Math.min(fv, 1 - fv) * (L_M / 4), ju = Math.min(Math.abs(u - 0.25), Math.abs(u - 0.5), Math.abs(u - 0.75)) * W_M;
        const cell = grain[(Math.floor(pv) * 17 + Math.floor(u * 4) * 5) & 4095];
        scale(1 + 0.045 * cell);
        const joint = 1 - smoothstep(0.03, 0.085, Math.min(jv, ju));
        const ck = (1 - smoothstep(0.008, 0.03, Math.abs(crack(u, v) + 0.35 * crack2(u, v)))) * smoothstep(0.05, 0.4, n4(u, v));
        scale(1 - 0.5 * joint - 0.4 * ck);
        h += -0.02 * joint - 0.014 * ck + 0.0025 * g0 + 0.003 * c;
        const rubber = groove * (0.55 + 0.45 * st) + 0.35 * Math.max(0, st2) * (1 - groove);
        mix(gv, clamp(rubber * (0.25 + gv[3]), 0, 0.42));
        mix(rl, 0.4 * rl[3] * Math.max(0, b)); mix(dark, dark[3] * Math.max(0, c));
        ro = 0.68 - 0.16 * rubber + 0.1 * b + 0.12 * ck;
      } else {
        // rides de souffle transversales, effacées dans les sillons de trajectoire
        const ph = v * 26 + 1.1 * a + 0.5 * n4(u, v), w = Math.sin(ph * Math.PI * 2) * 0.6 + 0.4 * Math.sin(ph * Math.PI * 4 + 1);
        const amp = (1 - 0.8 * groove) * (0.45 + 0.55 * smoothstep(-0.5, 0.6, b + a));
        mix(w > 0 ? rl : rd, (w > 0 ? rl[3] : rd[3]) * Math.abs(w) * amp * 0.85);
        // cailloux : un par maille au plus, position et taille tirées au sort
        const gx = u * 190, gy = v * 142, ci = Math.floor(gx), cj = Math.floor(gy), id = (ci * 73 + cj * 179) & 4095;
        const pr = 0.16 + 0.2 * Math.abs(grain[(id + 7) & 4095]), pd = Math.hypot(gx - ci - 0.5 - 0.22 * grain[id], gy - cj - 0.5 - 0.22 * grain[(id + 3) & 4095]) / pr;
        const peb = grain[(id + 11) & 4095] > 0.62 + 0.3 * groove - 0.35 * b ? Math.sqrt(Math.max(0, 1 - pd * pd)) : 0;
        if (peb > 0) scale(1 + 0.3 * grain[(id + 5) & 4095] * Math.min(1, peb * 2)); else if (g0 < -0.6) mix(dark, dark[3]);
        if (light[3] && c > 0.2) mix(light, light[3] * (c - 0.2));
        mix(gv, groove * gv[3] * (0.75 + 0.45 * st + 0.2 * st2));
        scale(1 - 0.07 * Math.max(0, st) * (0.4 + 0.6 * groove));
        h += 0.028 * w * amp + 0.02 * peb + 0.004 * g0 + 0.012 * b - 0.03 * groove + 0.006 * st * groove;
        ro = 0.95 - 0.14 * groove - 0.12 * peb;
      }
      // brûlures et traces de freinage
      for (const m of marks) {
        let dv = v - m.v; dv -= Math.round(dv);
        const q = ((uw - m.u) / m.a) ** 2 + (dv / m.b) ** 2;
        if (q < 6) { const k = m.k * (hard ? 1 : 0.6) * Math.exp(-q) * (0.7 + 0.5 * st); scale(1 - k); ro += 0.1 * k; }
      }
      // ligne axiale pointillée
      if (line) {
        const du = Math.abs(u - 0.5) * W_M, fv = (v * 4) % 1;
        if (du < 0.42 && fv < 0.52) {
          const k = (1 - smoothstep(0.34, 0.4, du)) * (1 - smoothstep(0.49, 0.51, fv)) * (1 - 0.75 * smoothstep(0.1, 0.7, 0.5 * b + 0.5 * c + 0.4 * st));
          mix(line, k * 0.9); ro = lerp(ro, 0.5, k); h += 0.003 * k;
        }
      }
      // vibreurs : blocs chanfreinés, peinture écaillée
      const eu = Math.min(u, 1 - u);
      if (eu < KW + 0.006) {
        const kv = v * 8, kf = kv - Math.floor(kv), col = Math.floor(kv) % 2 ? kB : kA;
        const inK = 1 - smoothstep(KW - 0.002, KW, eu);
        const wear = smoothstep(0.12, 0.62, 0.45 * b + 0.45 * c + 0.35 * st + 0.18);
        const bev = Math.min(1, Math.min(kf, 1 - kf) * (L_M / 8) / 0.12, Math.max(0, KW - eu) * W_M / 0.14);
        mix(col, inK * (1 - 0.72 * wear)); scale(1 - 0.38 * inK * wear * 0.5 - 0.3 * inK * (1 - bev) - 0.35 * (1 - inK));
        h = lerp(h, 0.055 * bev + 0.002 * g0 - 0.004 * wear, inK);
        ro = lerp(ro, 0.55 + 0.3 * wear, inK);
      }
      // la matière du bas-côté déborde en langues irrégulières
      if (!hard) {
        const w = 0.02 + 0.03 * edge(u < 0.5 ? 0.1 : 0.6, v) + 0.016 * edge2(u < 0.5 ? 0.1 : 0.6, v) + 0.006 * b;
        const k = 1 - smoothstep(w * 0.55, Math.max(w, 0.004) + 0.006, eu);
        if (k > 0) {
          mix([sand[0] * (1 + 0.07 * b + 0.05 * g0), sand[1] * (1 + 0.07 * b + 0.05 * g0), sand[2] * (1 + 0.07 * b + 0.05 * g0)], k * 0.94);
          h = lerp(h, 0.07 + 0.012 * b + 0.003 * g0, k); ro = lerp(ro, 0.95, k);
        }
      }
      rgb[o * 4] = clamp(R, 0, 255); rgb[o * 4 + 1] = clamp(G, 0, 255); rgb[o * 4 + 2] = clamp(B, 0, 255); rgb[o * 4 + 3] = 255;
      hgt[o] = h; rough[o] = clamp(ro, 0.2, 1);
    }
  }
  const map = dataTexture(rgb, S, H, true);
  if (!T.normalMaps) return { map };
  const nrm = new Uint8Array(S * H * 4), orm = new Uint8Array(S * H * 4);
  const kx = S / W_M / 2, ky = H / L_M / 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < S; x++) {
    const o = y * S + x, yl = ((y + H - 1) % H) * S, yh = ((y + 1) % H) * S, xl = Math.max(0, x - 1), xh = Math.min(S - 1, x + 1);
    const dx = (hgt[y * S + xh] - hgt[y * S + xl]) * kx, dy = (hgt[yh + x] - hgt[yl + x]) * ky, l = Math.hypot(dx, dy, 1);
    nrm[o * 4] = 127.5 - (dx / l) * 127.5; nrm[o * 4 + 1] = 127.5 - (dy / l) * 127.5; nrm[o * 4 + 2] = 127.5 + 127.5 / l; nrm[o * 4 + 3] = 255;
    const cav = hgt[y * S + xl] + hgt[y * S + xh] + hgt[yl + x] + hgt[yh + x] - 4 * hgt[o];
    orm[o * 4] = clamp(255 - Math.max(0, cav) * 2600, 90, 255); orm[o * 4 + 1] = rough[o] * 255; orm[o * 4 + 2] = 0; orm[o * 4 + 3] = 255;
  }
  const normalMap = dataTexture(nrm, S, H, false), roughnessMap = dataTexture(orm, S, H, false);
  return { map, normalMap, roughnessMap, roughness: 1 };
}

export function makeCheckerTexture() {
  const W = 256, H = 32, d = new Uint8Array(W * H * 4), n = tileNoise(24, 5, 5), m = tileNoise(90, 14, 6);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const wear = smoothstep(0.2, 0.8, 0.5 * n(x / W, y / H) + 0.5 * m(x / W, y / H) + 0.2);
    const k = ((x >> 4) + (y >> 4)) % 2 ? 22 + 40 * wear : 232 - 90 * wear, o = (y * W + x) * 4;
    d[o] = k; d[o + 1] = k * 0.98; d[o + 2] = k * 0.94; d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
