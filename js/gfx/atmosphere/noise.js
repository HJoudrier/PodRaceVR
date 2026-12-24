// Bruits partagés par le ciel, l'eau, les montagnes, la lave et la brume, créés une seule fois.
//  noiseTexture() : tuile 2D 256 x 256 RVBA8 avec mips, périodique. R = fbm doux, G = cellules (Worley) inversées,
//                   B = fbm haute fréquence, A = crêtes. Calculée en JavaScript.
//  noiseVolume(renderer) : volume 64^3 périodique (Perlin-Worley en R, Worley fin en G) pour les nuages, calculé par le GPU.
import * as THREE from 'three';
import { mulberry32 } from '../../util.js';
import { FullPass } from './pass.js';

let tile = null;
export function noiseTexture() {
  if (tile) return tile;
  const S = 256, data = new Uint8Array(S * S * 4), rnd = mulberry32(77);
  const perm = new Uint8Array(512), gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; const a = rnd() * 6.2832; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  perm.copyWithin(256, 0, 256);
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  // bruit de gradient de période P
  const perlin = (x, y, P) => {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fade(fx), v = fade(fy);
    const g = (a, b, dx, dy) => { const h = perm[perm[a % P] + (b % P)]; return gx[h] * dx + gy[h] * dy; };
    const a = g(i, j, fx, fy), b = g(i + 1, j, fx - 1, fy), c = g(i, j + 1, fx, fy - 1), d = g(i + 1, j + 1, fx - 1, fy - 1);
    return (a + (b - a) * u + (c + (d - c) * u - a - (b - a) * u) * v) * 1.5;
  };
  const worley = (x, y, P) => {
    const i = Math.floor(x), j = Math.floor(y); let m = 9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const h = perm[perm[(i + a + P) % P] + ((j + b + P) % P)];
      const dx = i + a + perm[h] / 255 - x, dy = j + b + perm[h + 1] / 255 - y;
      m = Math.min(m, dx * dx + dy * dy);
    }
    return 1 - Math.min(1, Math.sqrt(m));
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    let f = 0, h = 0, r = 0, w = 0;
    for (let o = 0, a = 0.5, P = 4; o < 5; o++, a *= 0.5, P *= 2) {
      const n = perlin(u * P, v * P, P);
      f += a * n; r += a * (1 - Math.abs(n) * 1.8);
    }
    for (let o = 0, a = 0.5, P = 32; o < 3; o++, a *= 0.5, P *= 2) h += a * perlin(u * P, v * P, P);
    for (let o = 0, a = 0.55, P = 6; o < 3; o++, a *= 0.55, P *= 2) w += a * worley(u * P, v * P, P);
    const k = (y * S + x) * 4;
    data[k] = Math.max(0, Math.min(255, (f * 0.62 + 0.5) * 255));
    data[k + 1] = Math.max(0, Math.min(255, w * 0.95 * 255));
    data[k + 2] = Math.max(0, Math.min(255, (h * 0.75 + 0.5) * 255));
    data[k + 3] = Math.max(0, Math.min(255, r * 255));
  }
  tile = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.minFilter = THREE.LinearMipmapLinearFilter; tile.magFilter = THREE.LinearFilter;
  tile.generateMipmaps = true; tile.anisotropy = 4; tile.needsUpdate = true;
  return tile;
}

let volume = null;
export function forgetVolume() { volume = null; }
export function noiseVolume(renderer) {
  if (volume) return volume;
  const N = 64;
  const rt = new THREE.WebGL3DRenderTarget(N, N, N, { depthBuffer: false });
  rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = THREE.RepeatWrapping;
  rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
  const pass = new FullPass(`
    uniform float uZ; varying vec2 vUv;
    vec3 h33(vec3 p, float P) { p = mod(p, P); vec3 q = fract(p * vec3(0.1031, 0.1130, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yxx) * q.zyx); }
    float grad(vec3 p, float P) {
      vec3 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float r = 0.0;
      for (int a = 0; a < 8; a++) { vec3 o = vec3(float(a & 1), float((a >> 1) & 1), float((a >> 2) & 1)); vec3 w = mix(1.0 - u, u, o);
        r += w.x * w.y * w.z * dot(h33(i + o, P) * 2.0 - 1.0, f - o); }
      return r;
    }
    float cell(vec3 p, float P) {
      vec3 i = floor(p), f = fract(p); float m = 1.0;
      for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) { vec3 o = vec3(a, b, c); vec3 d = o + h33(i + o, P) - f; m = min(m, dot(d, d)); }
      return 1.0 - sqrt(m);
    }
    void main() {
      vec3 p = vec3(vUv, uZ);
      float g = 0.0, a = 0.55; float P = 4.0;
      for (int o = 0; o < 4; o++) { g += a * grad(p * P, P); P *= 2.0; a *= 0.5; }
      g = clamp(g * 0.9 + 0.5, 0.0, 1.0);
      float w = cell(p * 4.0, 4.0) * 0.6 + cell(p * 8.0, 8.0) * 0.28 + cell(p * 16.0, 16.0) * 0.12;
      float d = cell(p * 8.0, 8.0) * 0.6 + cell(p * 16.0, 16.0) * 0.4;
      float pw = clamp(w + (g - 0.5) * 0.9, 0.0, 1.0);
      gl_FragColor = vec4(pw, d, g, 1.0);
    }`, { uZ: { value: 0 } });
  for (let k = 0; k < N; k++) { pass.uniforms.uZ.value = (k + 0.5) / N; pass.render(renderer, rt, k); }
  pass.dispose();
  volume = rt.texture;
  return volume;
}
