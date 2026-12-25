// Échantillonnage des surfaces scannées (TSL). Chaque mélange (plan de projection, variante de tuile, matière) est un tirage par
// pixel et par image, moyenné par le lissage temporel : le coût reste de trois lectures, quel que soit le nombre de matières.
import * as THREE from 'three';
import { Fn, If, Loop, Break, texture, float, int, vec2, vec3, vec4, uniform, positionWorld, normalWorldGeometry, cameraPosition, cameraViewMatrix, screenCoordinate, interleavedGradientNoise, smoothstep, mix, select, dFdx, dFdy, fract, floor, sin, dot, abs, max, step, normalize, clamp, pow } from 'three/tsl';
import { maps, params, LAYER } from './assets.js';
export { LAYER };

// tirage renouvelé à chaque image (0 : figé, pour les captures sans accumulation)
export const uFrame = uniform(0);
// suite du nombre d'or dans le temps : quelques images suffisent à couvrir tout l'intervalle
export const noiseAt = (k) => fract(interleavedGradientNoise(screenCoordinate.xy.add(k * 37.7)).add(uFrame.mul(0.61803399)));

// Bruit de valeur périodique, quatre octaves différentes dans les quatre canaux.
export const noiseTex = (() => {
  const S = 256, d = new Uint8Array(S * S * 4);
  let s = 12345; const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
  for (let c = 0; c < 4; c++) {
    const f = new Float32Array(S * S);
    for (let o = 0, n = 8 << (c >> 1), a = 1; o < 5; o++, n *= 2, a *= 0.5) {
      const g = Float32Array.from({ length: n * n }, rnd);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const u = (x / S) * n, v = (y / S) * n, i = u | 0, j = v | 0; let p = u - i, q = v - j; p = p * p * (3 - 2 * p); q = q * q * (3 - 2 * q);
        const G = (e, h) => g[((j + h) % n) * n + ((i + e) % n)];
        f[y * S + x] += a * ((G(0, 0) * (1 - p) + G(1, 0) * p) * (1 - q) + (G(0, 1) * (1 - p) + G(1, 1) * p) * q);
      }
    }
    let lo = 1e9, hi = -1e9; for (const v of f) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let i = 0; i < S * S; i++) d[i * 4 + c] = (255 * (f[i] - lo)) / (hi - lo);
  }
  const t = new THREE.DataTexture(d, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
})();
export const noise = (uv) => texture(noiseTex, uv);

// pick : [[nom de matière, poids], ...] ; la dernière sert de fond. Renvoie l'indice de couche tiré pour ce pixel.
export function pickLayer(pick, k = 3) {
  // frontières en taches naturelles (bruit fixé au sol), à peine tramées : beaucoup moins de grain qu'un tirage pur
  const P = positionWorld, n = noise(P.xz.add(P.y.mul(0.7)).mul(0.041).add(k * 0.17)), r = clamp(smoothstep(0.22, 0.78, n.b.mul(0.6).add(n.r.mul(0.4))).mul(0.88).add(noiseAt(k).mul(0.12)), 0.001, 0.999);
  let id = float(LAYER[pick[pick.length - 1][0]]);
  for (let i = pick.length - 2; i >= 0; i--) id = select(r.lessThan(pick[i][1]), float(LAYER[pick[i][0]]), id);
  return id.toVar();
}

const UP = vec3(0, 1, 0);
// Point de surface : { color, normal (monde), ao, rough, height }. id : couche (flottant) ; zoom : agrandit la tuile.
export function scan({ id, P = positionWorld, N = normalWorldGeometry, zoom = 1, relief = true, bump = 1, flat = false }) {
  const S = params.scale.element(int(id)).mul(zoom).toVar(), D = params.depth.element(int(id)).mul(zoom);
  const w = pow(abs(N), vec3(10)).toVar(), sum = w.x.add(w.y).add(w.z), 
    // le plan est choisi par un bruit fixé à la roche, à peine tramé : la jonction suit des taches naturelles, sans trame de points
    r = clamp(smoothstep(0.25, 0.75, noise(P.xz.add(P.y.mul(vec2(0.61, 0.83))).mul(0.11)).r).mul(0.84).add(noiseAt(1).mul(0.16)), 0.001, 0.999).mul(sum);
  const pl = (flat ? float(1) : select(r.lessThan(w.x), float(0), select(r.lessThan(w.x.add(w.y)), float(1), float(2)))).toVar();
  const isX = pl.lessThan(0.5), isY = pl.lessThan(1.5);
  const proj = (v) => select(isX, vec2(v.z, v.y), select(isY, vec2(v.x, v.z.negate()), vec2(v.x, v.y))).div(S);
  const T = select(isX, vec3(0, 0, 1), vec3(1, 0, 0)), B = select(isX, UP, select(isY, vec3(0, 0, -1), UP)), A = select(isX, vec3(1, 0, 0), select(isY, UP, vec3(0, 0, 1)));
  const gx = proj(dFdx(P)).mul(vec2(1, -1)).toVar(), gy = proj(dFdy(P)).mul(vec2(1, -1)).toVar();
  const uv0 = proj(P).mul(vec2(1, -1)).toVar();
  // variante : la tuile est décalée par zones irrégulières, ce qui efface la répétition
  const k = noise(uv0.mul(0.037)).r.mul(9).add(noiseAt(2).sub(0.5).mul(0.12)), kf = floor(k);
  const uv = uv0.add(fract(sin(vec2(kf.mul(127.1), kf.mul(311.7))).mul(437.5453))).toVar();
  const get = (map, q) => texture(map, q).depth(int(id)).grad(gx, gy);
  const V = cameraPosition.sub(P), dist = V.length();
  const q = relief ? Fn(() => {
    const u = uv.toVar();
    const near = smoothstep(46, 16, dist);
    If(near.greaterThan(0.01), () => {
      const v = normalize(V), n = max(abs(dot(v, A)), 0.22);
      const n0 = 14, st = vec2(dot(v, T), dot(v, B).negate()).div(n).mul(D.div(S)).mul(near).div(n0).negate().toVar();
      const h = float(1).toVar(), ph = float(0).toVar(), hit = float(0).toVar();
      Loop(n0, () => {
        const s = get(maps.s, u).b;
        If(s.greaterThanEqual(h), () => {
          // recoupement linéaire entre les deux derniers pas
          const a = s.sub(h), b = h.add(1 / n0).sub(ph);
          u.subAssign(st.mul(a.div(max(a.add(b), 1e-4)))); hit.assign(1); Break();
        });
        ph.assign(s); h.subAssign(1 / n0); u.addAssign(st);
      });
    });
    return u;
  })().toVar() : uv;
  const ok = params.ready.element(int(id)), c = get(maps.c, q), n = get(maps.n, q), s = get(maps.s, q).toVar();
  const nt = n.xy.mul(2).sub(1).mul(bump).mul(ok);
  const normal = normalize(N.add(T.mul(nt.x)).add(B.mul(nt.y))).toVar();
  return { color: mix(params.mean.element(int(id)), c.rgb, ok).toVar(), normal, ao: mix(float(1), s.r, ok), rough: mix(float(0.85), s.g, ok), height: mix(float(0.5), s.b, ok), dist };
}

export const toView = (n) => normalize(cameraViewMatrix.transformDirection(n));
export const lum = (c) => dot(c, vec3(0.2126, 0.7152, 0.0722));
export { mix, clamp, smoothstep, step, vec4 };
