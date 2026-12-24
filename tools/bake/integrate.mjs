// Noyaux de calcul exécutés par blocs dans les fils : visibilité du soleil, luminaires, lancer de chemins, sondes.
// `S` regroupe les tableaux partagés (voir bake.mjs) ; chaque noyau traite les éléments [i0, i1[.
import { Tracer } from './bvh.mjs';
import { A1, A2, offset1, offset2, basis, cosineDir, sphereDir } from './sampling.mjs';

const FAR = 1e5, EPS = 0.06;
export const NONE = 0xffffffff, BACK = 0xfffffffe; // ciel ou nappe ; dos d'une surface (échantillon rejeté)
const PER_STEP = 14; // valeurs par luminaire
const SKY_W = 128, SKY_H = 128; // table du ciel : azimut x hauteur (cases d'angle solide égal)

// Table de radiance du ciel, moyenne de quatre directions par case.
export function skyTable({ radiance, sh }) {
  const T = new Float32Array(new SharedArrayBuffer(SKY_W * SKY_H * 12)), Y = new Float64Array(9), o = [0, 0, 0];
  const L = radiance || ((d, out) => {
    shBasis(d[0], d[1], d[2], Y);
    for (let q = 0; q < 3; q++) { out[q] = 0; for (let j = 0; j < 9; j++) out[q] += sh[j * 3 + q] * Y[j]; }
  });
  for (let j = 0; j < SKY_H; j++) for (let i = 0; i < SKY_W; i++) for (let s = 0; s < 4; s++) {
    const y = ((j + 0.25 + 0.5 * (s >> 1)) / SKY_H) * 2 - 1, a = ((i + 0.25 + 0.5 * (s & 1)) / SKY_W - 0.5) * 2 * Math.PI, r = Math.sqrt(1 - y * y);
    L([r * Math.cos(a), y, r * Math.sin(a)], o);
    for (let q = 0; q < 3; q++) T[(j * SKY_W + i) * 3 + q] += Math.max(0, o[q]) / 4;
  }
  return T;
}

export function shBasis(x, y, z, o) {
  o[0] = 0.282095; o[1] = 0.488603 * y; o[2] = 0.488603 * z; o[3] = 0.488603 * x;
  o[4] = 1.092548 * x * y; o[5] = 1.092548 * y * z; o[6] = 0.315392 * (3 * z * z - 1); o[7] = 1.092548 * x * z; o[8] = 0.546274 * (x * x - y * y);
}

export function kernels(S) {
  const T = new Tracer(S.bvh), b = new Float64Array(6), d = new Float64Array(3), L = new Float64Array(3);

  // Radiance vue le long d'un rayon qui ne touche pas de géométrie : ciel (table), sol lointain, ou nappe (eau, lave, nuages).
  // tHit : distance du premier impact géométrique (FAR si aucun). Renvoie faux si la géométrie est devant.
  function background(oy, dx, dy, dz, tHit) {
    const P = S.planes;
    let best = tHit, k = -1;
    for (let i = 0; i < P.length; i += 5) {
      if (P[i + 1] && tHit < FAR) continue;
      const t = (P[i] - oy) / (dy || 1e-12);
      if (t > 0 && t < best && dy < 0) { best = t; k = i; }
    }
    if (k >= 0) { L[0] = P[k + 2]; L[1] = P[k + 3]; L[2] = P[k + 4]; return true; }
    if (tHit < FAR) return false;
    const c = S.skyT, o = (Math.min(SKY_H - 1, ((dy * 0.5 + 0.5) * SKY_H) | 0) * SKY_W + (((Math.atan2(dz, dx) / 6.2831853 + 0.5) * SKY_W) | 0) % SKY_W) * 3;
    L[0] = c[o]; L[1] = c[o + 1]; L[2] = c[o + 2];
    return true;
  }

  // Texel indirect touché par le dernier rayon, ou BACK si c'est le dos d'une surface fermée.
  function hitTexel(dx, dy, dz) {
    const t = T.id, n = S.triN, k = t * 3;
    if (!S.triFlag[t] && n[k] * dx + n[k + 1] * dy + n[k + 2] * dz > 0) return BACK;
    const q = t * 6, u = T.u, v = T.v, w = 1 - u - v, lm = S.triLm;
    const x = ((w * lm[q] + u * lm[q + 2] + v * lm[q + 4]) / 2) | 0, y = ((w * lm[q + 1] + u * lm[q + 3] + v * lm[q + 5]) / 2) | 0;
    return Math.min(S.h2 - 1, y) * S.w2 + Math.min(S.w2 - 1, x);
  }

  const visible = (x, y, z, dx, dy, dz, t) => !T.any(x, y, z, dx, dy, dz, t);

  // --- visibilité du soleil, pleine résolution : 4 rayons répartis sur le texel et le disque solaire, puis 12 de plus
  // si les premiers ne sont pas d'accord (bord d'ombre, pénombre).
  function sun(i0, i1) {
    const { sunList, posF, faceF, nrmF, duF, dvF, vis, sunDir, sunRadius, wF } = S;
    basis(sunDir[0], sunDir[1], sunDir[2], b);
    const bs = b.slice();
    for (let n = i0; n < i1; n++) {
      const o = sunList[n], k = o * 3, px = o % wF, py = (o / wF) | 0;
      const f = faceF[k] * sunDir[0] + faceF[k + 1] * sunDir[1] + faceF[k + 2] * sunDir[2];
      const g = nrmF[k] * sunDir[0] + nrmF[k + 1] * sunDir[1] + nrmF[k + 2] * sunDir[2];
      if (f < -0.1 && g < -0.1) { vis[o] = 0; continue; } // face opposée au soleil
      const u0 = offset1(px, py), v0 = offset2(px, py), e = EPS + 0.02;
      let hit = 0, m = 0;
      for (let s = 0; s < 16; s++) {
        if (s === 4 && (hit === 0 || hit === 4)) break;
        const u = (u0 + s * A1) % 1, v = (v0 + s * A2) % 1, r = sunRadius * Math.sqrt(u), a = v * 6.2831853;
        const j = ((s * 5 + 1) % 16) / 16 - 0.47, l = ((s * 7 + 3) % 16) / 16 - 0.47, X = r * Math.cos(a), Z = r * Math.sin(a);
        const x = posF[k] + duF[k] * j + dvF[k] * l + faceF[k] * e, y = posF[k + 1] + duF[k + 1] * j + dvF[k + 1] * l + faceF[k + 1] * e, z = posF[k + 2] + duF[k + 2] * j + dvF[k + 2] * l + faceF[k + 2] * e;
        if (visible(x, y, z, sunDir[0] + bs[0] * X + bs[3] * Z, sunDir[1] + bs[1] * X + bs[4] * Z, sunDir[2] + bs[2] * X + bs[5] * Z, FAR)) hit++;
        m++;
      }
      vis[o] = Math.round((255 * hit) / m);
    }
  }

  // --- éclairement direct des luminaires en un point (estimation de l'événement suivant) : chaque source proche est
  // visée explicitement avec un rayon d'ombre, au lieu d'attendre qu'un rayon la rencontre par hasard.
  const R = 42;
  function lampsAt(x, y, z, nx, ny, nz, seed, out, sh) {
    const { lamps, lampCell, lampStart, lampItems } = S;
    out[0] = out[1] = out[2] = 0;
    if (!lamps.length) return;
    const cx = Math.floor((x - lampCell[0]) / lampCell[2]), cz = Math.floor((z - lampCell[1]) / lampCell[2]);
    if (cx < 0 || cz < 0 || cx >= lampCell[3] || cz >= lampCell[4]) return;
    const c = cz * lampCell[3] + cx;
    for (let j = lampStart[c]; j < lampStart[c + 1]; j++) {
      const q = lampItems[j] * PER_STEP, s = ((seed + j * A1) % 1) - 0.5;
      const lx = lamps[q] + lamps[q + 6] * lamps[q + 8] * s - x, ly = lamps[q + 1] - y, lz = lamps[q + 2] + lamps[q + 7] * lamps[q + 8] * s - z;
      const d2 = lx * lx + ly * ly + lz * lz;
      if (d2 > R * R || d2 < 1e-4) continue;
      const dist = Math.sqrt(d2), dx = lx / dist, dy = ly / dist, dz = lz / dist;
      const cl = lamps[q + 13] ? 0.6 : -(dx * lamps[q + 3] + dy * lamps[q + 4] + dz * lamps[q + 5]), cs = sh ? 1 : dx * nx + dy * ny + dz * nz;
      if (cl <= 0 || cs <= 0) continue;
      const wnd = 1 - (d2 / (R * R)) ** 2, g = ((cl * lamps[q + 9]) / (d2 + lamps[q + 9] + 1)) * wnd * wnd; // borné : la source est étendue
      const e = g * cs;
      if (e * Math.max(lamps[q + 10], lamps[q + 11], lamps[q + 12]) < 0.0015) continue;
      if (!visible(x, y, z, dx, dy, dz, dist - 0.05)) continue;
      if (sh) { const w = [0.282095, 0.488603 * dy, 0.488603 * dz, 0.488603 * dx]; for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) sh[i * 3 + k] += lamps[q + 10 + k] * g * w[i]; }
      out[0] += lamps[q + 10] * e; out[1] += lamps[q + 11] * e; out[2] += lamps[q + 12] * e;
    }
  }
  function lamps(i0, i1) {
    const { list, pos, face, nrm, lampE, w2 } = S, o3 = [0, 0, 0];
    for (let n = i0; n < i1; n++) {
      const o = list[n], k = o * 3;
      lampsAt(pos[k] + face[k] * EPS, pos[k + 1] + face[k + 1] * EPS, pos[k + 2] + face[k + 2] * EPS, nrm[k], nrm[k + 1], nrm[k + 2], offset1(o % w2, (o / w2) | 0), o3);
      lampE[k] = o3[0]; lampE[k + 1] = o3[1]; lampE[k + 2] = o3[2];
    }
  }

  // --- rayons de l'hémisphère (densité en cosinus). phase 0 : les impacts sont mémorisés (S.hits) pour itérer les
  // rebonds sans relancer de rayons ; phase 1 : la radiosité convergée des texels touchés est accumulée directement.
  function gather(i0, i1, phase) {
    const { list, pos, face, nrm, du, dv, sky, cnt, back, hits, rad, acc, remap, spp0, spp1, w2 } = S;
    const s0 = phase ? spp0 : 0, s1 = phase ? spp0 + spp1 : spp0;
    for (let n = i0; n < i1; n++) {
      const o = list[n], k = o * 3, tx = o % w2, ty = (o / w2) | 0;
      if (phase && remap[o] !== o) continue; // texel enfoui : recopié d'un voisin
      const nx = nrm[k], ny = nrm[k + 1], nz = nrm[k + 2], fx = face[k], fy = face[k + 1], fz = face[k + 2];
      basis(nx, ny, nz, b);
      const u0 = offset1(tx, ty), v0 = offset2(tx, ty);
      let c = 0, bk = 0, r = 0, g = 0, bl = 0;
      for (let s = s0; s < s1; s++) {
        const u = (u0 + s * A1) % 1, v = (v0 + s * A2) % 1;
        cosineDir(u, v, nx, ny, nz, b, d);
        if (phase === 0) hits[n * spp0 + s] = NONE;
        if (d[0] * fx + d[1] * fy + d[2] * fz <= 0.002) { if (phase === 0) hits[n * spp0 + s] = BACK; continue; } // sous la facette
        // origine répartie sur l'étendue du texel (occlusion moyenne et non ponctuelle)
        const j = ((s * 0.618034 + v0) % 1) * 0.8 - 0.4, l = ((s * 0.4142136 + u0) % 1) * 0.8 - 0.4;
        const ox = pos[k] + du[k] * j + dv[k] * l + fx * EPS, oy = pos[k + 1] + du[k + 1] * j + dv[k + 1] * l + fy * EPS, oz = pos[k + 2] + du[k + 2] * j + dv[k + 2] * l + fz * EPS;
        T.closest(ox, oy, oz, d[0], d[1], d[2], FAR);
        if (background(oy, d[0], d[1], d[2], T.t)) { r += L[0]; g += L[1]; bl += L[2]; c++; continue; }
        const h = hitTexel(d[0], d[1], d[2]);
        if (h === BACK) { bk++; if (phase === 0) hits[n * spp0 + s] = BACK; continue; }
        c++;
        if (phase === 0) hits[n * spp0 + s] = h;
        else { const m = remap[h] * 3; r += rad[m]; g += rad[m + 1]; bl += rad[m + 2]; }
      }
      if (phase === 0) { sky[k] = r; sky[k + 1] = g; sky[k + 2] = bl; cnt[o] = c; back[o] = (255 * bk) / (bk + c || 1); }
      else { acc[k] = r; acc[k + 1] = g; acc[k + 2] = bl; cnt[o] = c; }
    }
  }

  // --- une itération de rebond : éclairement indirect de chaque texel à partir de la radiosité courante des impacts.
  function bounce(i0, i1) {
    const { list, sky, cnt, hits, rad, ind, remap, spp0 } = S;
    for (let n = i0; n < i1; n++) {
      const o = list[n], k = o * 3;
      if (remap[o] !== o) continue;
      let r = sky[k], g = sky[k + 1], bl = sky[k + 2];
      for (let q = n * spp0, e = q + spp0; q < e; q++) {
        const h = hits[q];
        if (h >= BACK) continue;
        const m = remap[h] * 3;
        r += rad[m]; g += rad[m + 1]; bl += rad[m + 2];
      }
      const w = Math.PI / Math.max(1, cnt[o]);
      ind[k] = r * w; ind[k + 1] = g * w; ind[k + 2] = bl * w;
    }
  }

  // --- débruitage à trous (5 x 5, pas 1, 2, 4), guidé par la distance au plan tangent, la normale et la luminance.
  function denoise(i0, i1, step) {
    const src = step & 1 ? S.ind : S.tmp, dst = step & 1 ? S.tmp : S.ind; // pas 1, 2, 4 -> étapes 1, 2, 3
    const { list, remap, pos, nrm, w2, h2 } = S, st = 1 << (step - 1), K = [0.375, 0.25, 0.0625], sl = 0.55 / step;
    for (let n = i0; n < i1; n++) {
      const o = list[n], k = o * 3;
      if (remap[o] !== o) { dst[k] = src[k]; dst[k + 1] = src[k + 1]; dst[k + 2] = src[k + 2]; continue; }
      const x = o % w2, y = (o / w2) | 0, px = pos[k], py = pos[k + 1], pz = pos[k + 2], nx = nrm[k], ny = nrm[k + 1], nz = nrm[k + 2];
      const l0 = src[k] + src[k + 1] + src[k + 2], reach = S.texel[o] * st * 3.2, r2 = 1 / (reach * reach);
      let r = 0, g = 0, b0 = 0, w = 0;
      for (let j = -2; j <= 2; j++) {
        const yy = y + j * st;
        if (yy < 0 || yy >= h2) continue;
        for (let i = -2; i <= 2; i++) {
          const xx = x + i * st, q = yy * w2 + xx, m = q * 3;
          if (xx < 0 || xx >= w2 || remap[q] !== q) continue;
          const ax = pos[m] - px, ay = pos[m + 1] - py, az = pos[m + 2] - pz, D = (ax * ax + ay * ay + az * az) * r2;
          if (D > 1) continue;
          const dn = nx * nrm[m] + ny * nrm[m + 1] + nz * nrm[m + 2];
          if (dn < 0.6) continue;
          const pl = Math.abs(ax * nx + ay * ny + az * nz) / (0.35 * reach), dl = Math.abs(src[m] + src[m + 1] + src[m + 2] - l0) / (sl * (l0 + 0.05));
          const f = K[Math.abs(i)] * K[Math.abs(j)] * dn * dn * Math.exp(-pl - dl * dl);
          r += src[m] * f; g += src[m + 1] * f; b0 += src[m + 2] * f; w += f;
        }
      }
      dst[k] = r / w; dst[k + 1] = g / w; dst[k + 2] = b0 / w;
    }
  }

  // --- sondes : radiance incidente projetée en SH d'ordre 1 (rayons uniformes sur la sphère), luminaires ajoutés
  // explicitement, visibilité du soleil sur 8 rayons.
  function probes(i0, i1) {
    const { probeP, probeOut, probeBack, sunDir, sunRadius, rad, remap, sppP } = S, o3 = [0, 0, 0], sh = new Float64Array(12);
    basis(sunDir[0], sunDir[1], sunDir[2], b);
    const bs = b.slice();
    for (let n = i0; n < i1; n++) {
      const x = probeP[n * 3], y = probeP[n * 3 + 1], z = probeP[n * 3 + 2], u0 = offset1(n, 0), v0 = offset2(n, 7);
      sh.fill(0);
      let c = 0, bk = 0;
      for (let s = 0; s < sppP; s++) {
        sphereDir((u0 + s * A1) % 1, (v0 + s * A2) % 1, d);
        T.closest(x, y, z, d[0], d[1], d[2], FAR);
        if (!background(y, d[0], d[1], d[2], T.t)) {
          const h = hitTexel(d[0], d[1], d[2]);
          if (h === BACK) { bk++; continue; }
          const m = remap[h] * 3;
          L[0] = rad[m]; L[1] = rad[m + 1]; L[2] = rad[m + 2];
        }
        c++;
        for (let q = 0; q < 3; q++) { sh[q] += L[q] * 0.282095; sh[3 + q] += L[q] * 0.488603 * d[1]; sh[6 + q] += L[q] * 0.488603 * d[2]; sh[9 + q] += L[q] * 0.488603 * d[0]; }
      }
      const w = (4 * Math.PI) / Math.max(1, c);
      for (let q = 0; q < 12; q++) sh[q] *= w;
      lampsAt(x, y, z, 0, 0, 0, u0, o3, sh);
      let v = 0;
      for (let s = 0; s < 8; s++) {
        const r = sunRadius * Math.sqrt((s + 0.5) / 8), a = s * 2.399963, X = r * Math.cos(a), Z = r * Math.sin(a);
        if (visible(x, y, z, sunDir[0] + bs[0] * X + bs[3] * Z, sunDir[1] + bs[1] * X + bs[4] * Z, sunDir[2] + bs[2] * X + bs[5] * Z, FAR)) v++;
      }
      for (let q = 0; q < 12; q++) probeOut[n * 13 + q] = sh[q];
      probeOut[n * 13 + 12] = v / 8;
      probeBack[n] = (255 * bk) / sppP;
    }
  }

  return { sun, lamps, gather, bounce, denoise, probes };
}
