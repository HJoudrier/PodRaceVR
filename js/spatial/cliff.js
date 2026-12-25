// Cascavel : cirque de falaises de 400 m. Fonction de hauteur pure (relue par le décor : arbres, rochers), son maillage
// (grille serrée près du cirque, de plus en plus lâche vers l'horizon) et les cascades qui tombent de la lèvre.
import * as THREE from 'three';
import { clamp, lerp, smoothstep, mulberry32 } from '../util.js';
import { vnoise2, vfbm2, ridged2 } from '../gfx/geo/noise.js';
import { geoMat } from '../gfx/geo/mat.js';
import { toon } from '../toon.js';
import { T } from '../gfx/tier.js';
import { fx } from './panorama.js';

const CX = 1640, CZ = 90, RX = 748, RZ = 800, TOP = 398;

// Coordonnée radiale du cirque : 1 sur la lèvre, < 1 dans le bassin.
const radial = (x, z) => (((x - CX) / RX) ** 4 + ((z - CZ) / RZ) ** 4) ** 0.25;

export function cliffGround(track) {
  // plafond imposé par la piste : elle ne doit jamais être enterrée
  const C = 48, cells = new Map(), key = (a, b) => a * 4096 + b;
  for (let i = 0; i < track.N; i += 3) { const a = Math.floor(track.px[i] / C), b = Math.floor(track.pz[i] / C); for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) { const k = key(a + p, b + q); let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(i); } }
  return (x, z) => {
    // contreforts et couloirs : la paroi n'est jamais lisse, le soleil y accroche des arêtes
    const u = radial(x, z), edge = 30 * vnoise2(x * 0.011, z * 0.011) + 34 * (ridged2(x * 0.0125 + 4, z * 0.0125, 3) - 0.5) + 6 * vnoise2(x * 0.06, z * 0.06), d = (u - 1) * RX + edge; // mètres au-delà de la lèvre
    const plateau = TOP + 9 * vfbm2(x * 0.004, z * 0.004, 3) + smoothstep(500, 1500, d) * 190 * Math.max(0, ridged2(x * 0.0009, z * 0.0009, 3) - 0.25);
    const basin = -14 + 26 * Math.max(0, vnoise2(x * 0.0065 + 9, z * 0.0065) - 0.12) + smoothstep(-150, -20, d) * 26 * (0.6 + vnoise2(x * 0.02, z * 0.02));
    // paroi en trois ressauts
    const f = clamp((d + 74) / 84, 0, 1), k = 0.42 * smoothstep(0, 0.32, f) + 0.34 * smoothstep(0.34, 0.66, f) + 0.24 * smoothstep(0.7, 1, f);
    let y = lerp(basin, plateau, k);
    const l = cells.get(key(Math.floor(x / C), Math.floor(z / C)));
    if (l) for (const i of l) { const h = Math.hypot(track.px[i] - x, track.pz[i] - z) - track.width[i] / 2 - 16; y = Math.min(y, track.py[i] - 11 + Math.max(0, h) * 1.7); }
    return y;
  };
}

// Axe de grille : pas constant dans [a, b], puis pas croissant jusqu'à l'horizon.
function axis(a, b, step, far) {
  const out = []; for (let v = a; v <= b + 1e-3; v += step) out.push(v);
  for (let s = step, v = out[out.length - 1]; v < b + far; ) { s *= 1.32; v += s; out.push(v); }
  for (let s = step, v = a; v > a - far; ) { s *= 1.32; v -= s; out.unshift(v); }
  return out;
}

export function buildCliffTerrain(env) {
  const step = { basse: 24, vr: 18, moyenne: 16 }[T.name] || 11, X = axis(740, 2560, step, 5200), Z = axis(-860, 1040, step, 5200), W = X.length, H = Z.length;
  const y = new Float32Array(W * H), g = env.theme.ground, A = new THREE.Color(g.base), B = new THREE.Color(g.light), R = new THREE.Color(0xb0a284), D = new THREE.Color(0x5e5444), c = new THREE.Color();
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) y[j * W + i] = env.ground(X[i], Z[j]);
  const mat = geoMat({ vertexColors: true, layer: 'grass', layer2: 'cliff', blend: 'attribute', mapping: 'triplanar', roughness: 0.95 });
  const tiles = 6;
  for (let tj = 0; tj < tiles; tj++) for (let ti = 0; ti < tiles; ti++) {
    const i0 = Math.round((ti * (W - 1)) / tiles), i1 = Math.round(((ti + 1) * (W - 1)) / tiles), j0 = Math.round((tj * (H - 1)) / tiles), j1 = Math.round(((tj + 1) * (H - 1)) / tiles), w = i1 - i0 + 1, h = j1 - j0 + 1;
    const P = new Float32Array(w * h * 3), N = new Float32Array(w * h * 3), C = new Float32Array(w * h * 3), Bl = new Float32Array(w * h), I = [];
    for (let j = 0, o = 0; j < h; j++) for (let i = 0; i < w; i++, o++) {
      const a = i0 + i, b = j0 + j, q = b * W + a, l = Math.max(0, a - 1), r = Math.min(W - 1, a + 1), u = Math.max(0, b - 1), d = Math.min(H - 1, b + 1);
      const nx = -(y[b * W + r] - y[b * W + l]) / (X[r] - X[l]), nz = -(y[d * W + a] - y[u * W + a]) / (Z[d] - Z[u]), len = Math.hypot(nx, 1, nz);
      P.set([X[a], y[q], Z[b]], o * 3); N.set([nx / len, 1 / len, nz / len], o * 3);
      const band = 0.5 + 0.5 * vnoise2(y[q] * 0.045 + 3 * vnoise2(X[a] * 0.006, Z[b] * 0.006), 7.3), moss = smoothstep(0.45, 0.75, 1 / len);
      const rock = smoothstep(0.86, 0.62, 1 / len + 0.12 * vnoise2(X[a] * 0.03, Z[b] * 0.03)), wet = smoothstep(9, 1, y[q]);
      c.copy(A).lerp(B, 0.5 + 0.5 * vnoise2(X[a] * 0.008, Z[b] * 0.008)).lerp(R, rock).lerp(D, Math.max(rock * 0.75 * band, wet * 0.7)).lerp(A, rock * moss * 0.5); C.set([c.r, c.g, c.b], o * 3); Bl[o] = Math.max(rock, wet);
      if (i < w - 1 && j < h - 1) I.push(o, o + w, o + 1, o + 1, o + w, o + w + 1);
    }
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.BufferAttribute(N, 3)); G.setAttribute('color', new THREE.BufferAttribute(C, 3)); G.setAttribute('aBlend', new THREE.BufferAttribute(Bl, 1)); G.setIndex(I);
    const m = new THREE.Mesh(G, mat); m.name = 'terrain'; env.group.add(m);
  }
}

// Cascades : nappes d'eau posées sur la paroi, embruns à leur pied, arc-en-ciel dans la brume.
export function buildFalls(P) {
  const t = P.track, ground = cliffGround(t), rnd = mulberry32(17), pos = [], uv = [], idx = [], foot = [], ai = [];
  const spots = [[2.72, 62], [2.42, 120], [2.05, 74], [1.62, 150], [1.2, 60], [0.72, 110], [0.28, 80], [-0.12, 170], [-0.55, 90], [-0.95, 130], [-1.38, 66], [-1.85, 58]];
  for (const [a, width] of spots) {
    const n = Math.max(6, Math.round(width / 9)), dx = Math.cos(a), dz = Math.sin(a), rows = 26, base = pos.length / 3, sx = -dz, sz = dx;
    // lèvre de chaque filet : on remonte du bassin vers l'extérieur jusqu'au plateau
    const lip = Array.from({ length: n + 1 }, (_, k) => {
      const off = (k / n - 0.5) * width; let r = 420; const at = (q) => [CX + dx * q + sx * off, CZ + dz * q + sz * off];
      while (r < 1300 && ground(...at(r)) < TOP * 0.93) r += 4; const [x, z] = at(r); return { x, z, y: ground(x, z), r };
    });
    const mid = lip[n >> 1]; if (mid.r > 1290 || lip.some((q) => P.clear(q.x, q.z) < 48)) continue;
    for (let j = 0; j <= rows; j++) for (let k = 0; k <= n; k++) {
      const q = lip[k], back = 2 - j, v = Math.max(0, (j - 2) / (rows - 2)), y = lerp(q.y + 1.5, -1, v ** 1.15);
      // la nappe épouse la paroi : on recule vers le bassin tant que la roche dépasse
      if (j === 0) q.out = 0; else if (j >= 2) { const free = 10 + 14 * Math.sqrt(v) + 2.5 * Math.sin(k * 1.9); q.out = Math.max(q.out, free); while (q.out < 190 && ground(q.x - dx * (q.out - 5), q.z - dz * (q.out - 5)) > y - 1) q.out += 4; }
      const out = j < 2 ? -back * 26 : q.out, x = q.x - dx * out, z = q.z - dz * out; pos.push(x, j < 2 ? ground(x, z) + 2.2 : y, z); uv.push((k / n) * (width / 60), v * 3.2 + a); ai.push(k / n, width, a, 0);
      if (j < rows && k < n) { const i = base + j * (n + 1) + k; idx.push(i, i + 1, i + n + 1, i + 1, i + n + 2, i + n + 1); }
    }
    foot.push([mid.x - dx * (mid.out + 8), mid.z - dz * (mid.out + 8), width]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aI', new THREE.Float32BufferAttribute(ai, 4)); g.setIndex(idx); g.computeVertexNormals();
  P.add(g, fx({
    transparent: true, side: THREE.DoubleSide, depthWrite: false,
    frag: `float n = texture2D(tNoise, vec2(vUv.x * 2.1 + vI.z, vUv.y * 0.16 - uTime * 0.075)).b * 0.6 + texture2D(tNoise, vec2(vUv.x * 5.3 + vI.z * 2.0, vUv.y * 0.31 - uTime * 0.13)).a * 0.55;
      float sun = 0.55 + 0.45 * max(0.0, uSunDir.y); c = mix(vec3(0.36, 0.52, 0.55), vec3(0.95, 0.98, 1.0), smoothstep(0.25, 0.8, n)) * uSunColor * 0.3 * sun; float ed = min(vI.x, 1.0 - vI.x) * vI.y, fr = texture2D(tNoise, vec2(vUv.x * 2.3 + vI.y, vUv.y * 0.35)).r; a = clamp(0.3 + n * 0.95, 0.0, 0.97) * smoothstep(0.0, 9.0 + 16.0 * fr, ed - 14.0 * fr * fr) * smoothstep(0.0, 0.25, vUv.y - vI.z + 0.2);`,
  }), { renderOrder: 5 });
  // embruns
  const puffs = []; for (const [x, z, w] of foot) for (let k = 0; k < Math.round(w / 9); k++) puffs.push([x + (rnd() - 0.5) * w * 1.3, 8 + rnd() * 48, z + (rnd() - 0.5) * w * 1.1, 46 + rnd() * 60, rnd() * 6]);
  const quad = new THREE.PlaneGeometry(1, 1), I = new Float32Array(puffs.length * 4); puffs.forEach((q, k) => { I[k * 4] = q[4]; I[k * 4 + 1] = q[3]; }); quad.setAttribute('aI', new THREE.InstancedBufferAttribute(I, 4));
  P.many(quad, fx({
    transparent: true, depthWrite: false,
    vert: 'vec3 ce = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, rt = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); float g = 1.0 + 0.12 * sin(uTime * 0.7 + aI.x); p = (rt * position.x + up * position.y) * aI.y * g + vec3(0.0, 5.0 * sin(uTime * 0.4 + aI.x), 0.0);',
    frag: 'float r = length(vUv - 0.5) * 2.0, n = texture2D(tNoise, vUv * 0.5 + vI.x + vec2(0.0, -uTime * 0.03)).r; c = vec3(0.92, 0.96, 1.0) * uSunColor * 0.24; a = smoothstep(1.0, 0.1, r) * n * 0.5;',
  }), puffs.length, (k, M) => M.makeTranslation(puffs[k][0], puffs[k][1], puffs[k][2])).renderOrder = 6;
  // arc-en-ciel : anneau face à la chute principale, visible à contre-soleil
  const bow = new THREE.RingGeometry(232, 268, 80, 1, 0, Math.PI); bow.translate(0, -30, 0);
  const m = P.add(bow, fx({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, frag: 'float h = (length(vL.xy + vec2(0.0, 30.0)) - 232.0) / 36.0; vec3 k = clamp(vec3(1.5 - abs(h - 0.85) * 4.2, 1.5 - abs(h - 0.55) * 5.0, 1.5 - abs(h - 0.2) * 5.0), 0.0, 1.0); c = k * 0.13 * smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.88, h);' }), { renderOrder: 7 });
  m.position.set(2160, 0, 90); m.rotation.y = -Math.PI / 2;
}
