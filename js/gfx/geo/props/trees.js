// Arbres : tronc et branches en tubes, houppier en cartes de feuillage à normales sphériques. Unité = hauteur de l'arbre.
// Chaque espèce est décrite une fois ; le LOD 1 réduit les tubes et ne garde qu'une carte sur trois, agrandie.
import { mulberry32 } from '../../../util.js';
import { Geo, xf, memo } from '../builder.js';
import { cell } from '../foliage.js';
import { bakeVertexAO } from '../process.js';
import { vnoise2 } from '../noise.js';
import { geoMat, foliageMaterial, foliageVertex, LOD_GROW } from '../mat.js';

const TAU = Math.PI * 2;
export const barkMat = (ctx, sway = 1) => ctx.mat('bark' + sway, () => foliageVertex(geoMat({ vertexColors: true, layer: 'bark', uvScale: 1, instanceGI: true, roughness: 0.95 }), { sway }));
export const leafMat = (ctx, lod, card, sway = 1, extra = {}) => foliageMaterial(ctx.atlas, { lod, card, sway, ...extra });

// Amas de cartes : list = [x, y, z, taille, case, phase, souplesse, ombre] ; no = centre du houppier.
function crown(g, list, no, lod, rnd, { n = 2, up = 0.55, aspect = 1, every = 3 } = {}) {
  list.forEach((c, i) => {
    const keep = i % every === 0;
    const a0 = rnd() * TAU, t1 = rnd(), t2 = rnd();
    if (lod && !keep) return;
    const s = c[3] * (lod ? 1 + LOD_GROW : 1);
    for (let q = 0; q < n; q++) {
      const a = a0 + (q / n) * Math.PI, tilt = (t1 - 0.5) * 0.9 + q * 0.35, rx = Math.cos(a), rz = Math.sin(a);
      // axe vertical de la carte incliné vers l'extérieur du houppier
      let ux = (c[0] - no[0]) * up * 2 + rz * tilt * 0.5, uy = 1, uz = (c[2] - no[2]) * up * 2 - rx * tilt * 0.5;
      const l = Math.hypot(ux, uy, uz); ux /= l; uy /= l; uz /= l;
      const d = rx * ux + rz * uz;
      const vx = rx - ux * d, vy = -uy * d, vz = rz - uz * d, vl = Math.hypot(vx, vy, vz) || 1;
      const h = s * aspect * (0.9 + t2 * 0.2);
      g.card([c[0], c[1], c[2]], [(vx / vl) * s, (vy / vl) * s, (vz / vl) * s], [ux * h, uy * h, uz * h], cell(c[4]), no, { keep: keep ? 1 : 0, phase: c[5], flex: c[6] ?? 1, shade: c[7] ?? 1 });
    }
  });
}
// Points répartis dans la coque d'un ellipsoïde ; assombris au cœur et en dessous (AO analytique du houppier).
function shell(list, n, c, r, size, cellName, rnd, { inner = 0.55, flex = 1, bottom = -0.55 } = {}) {
  for (let k = 0; k < n; k++) {
    const y = bottom + (1 - bottom) * ((k + 0.5) / n), a = k * 2.399963 + rnd() * 0.5, q = Math.sqrt(1 - y * y), d = inner + (1 - inner) * Math.sqrt(rnd());
    const X = Math.cos(a) * q * d, Y = y * d, Z = Math.sin(a) * q * d;
    const shade = (0.42 + 0.58 * d) * (0.72 + 0.28 * (Y * 0.5 + 0.5));
    list.push([c[0] + X * r[0], c[1] + Y * r[1], c[2] + Z * r[2], size * (0.8 + rnd() * 0.45), cellName, (a / TAU) % 1, flex, shade]);
  }
}
const limb = (g, a, b, r0, r1, segs, seed, { bow = 0.08, n = 4, phase = 0, windK = 0.6 } = {}) => {
  const p = [];
  for (let k = 0; k <= n; k++) {
    const u = k / n, w = Math.sin(u * Math.PI) * bow;
    p.push([a[0] + (b[0] - a[0]) * u + 0.03 * vnoise2(seed + u * 3, 1) * u, a[1] + (b[1] - a[1]) * u + w, a[2] + (b[2] - a[2]) * u + 0.03 * vnoise2(seed + u * 3, 9) * u, r0 + (r1 - r0) * u]);
  }
  g.tube(p, segs, { uRep: 2, vK: 7, phase, windK });
};
const bark = (g, hex) => g.color(hex);
const finish = (g, res = 24, strength = 0.7) => bakeVertexAO(g.build(), { strength, res });

function species(ctx, name, { seeds, radius, trunk, leaves, tint, bark: barkHex, sway = 1, leafExtra, impostor = true, every }) {
  const lod = { value: 1e9 };
  const m0 = leafMat(ctx, lod, true, sway, leafExtra), m1 = ctx.mat('leaf1:' + sway, () => leafMat(ctx, null, false, sway, leafExtra));
  const bm = barkMat(ctx, sway);
  return {
    radius, tint, impostor, lodUniform: lod,
    variants: seeds.map((seed) => ({
      lods: [0, 1].map((l) => {
        const [wood, foliage] = memo(`${name}${seed}:${l}`, () => {
          const t = new Geo(), f = new Geo();
          bark(t, barkHex); t.hasWind = true;
          trunk(t, l, mulberry32(seed));
          leaves(f, l, mulberry32(seed + 77), (list, no, o) => crown(f, list, no, l, mulberry32(seed + 5), { every, ...o }), seed);
          return [finish(t), f.build({ card: l === 0 })];
        });
        return [{ geo: wood, mat: bm }, { geo: foliage, mat: l ? m1 : m0, tint: true, leaf: true }];
      }),
    })),
  };
}
// Racines échasses, contreforts : arcs autour du pied.
function roots(g, n, segs, { r = 0.03, out = 0.16, h = 0.12, y0 = 0.2, rnd, wide = 1 }) {
  for (let k = 0; k < n; k++) {
    const a = (k / n) * TAU + rnd() * 0.5, o = out * (0.8 + rnd() * 0.5), c = Math.cos(a), s = Math.sin(a);
    g.tube([[c * 0.01, y0, s * 0.01, r * wide], [c * o * 0.45, h * 1.05, s * o * 0.45, r], [c * o * 0.85, h * 0.45, s * o * 0.85, r * 0.8], [c * o * 1.1, -0.05, s * o * 1.1, r * 0.7]], segs, { uRep: 1, vK: 6 });
  }
}

export const broadleaf = (ctx) => species(ctx, 'broadleaf', {
  seeds: [11, 37], radius: 0.16, tint: ctx.P.colors || ctx.biome.leaves, bark: 0x6a5440,
  trunk(g, l, rnd) {
    const s = l ? 5 : 8, lean = (rnd() - 0.5) * 0.08;
    g.tube([[0, -0.03, 0, 0.062], [0, 0.04, 0, 0.042], [lean * 0.3, 0.2, 0.01, 0.034], [lean, 0.42, 0.0, 0.027], [lean * 1.4, 0.7, 0.02, 0.012]], s, { uRep: 3, vK: 7, wob: l ? null : (a, v) => 1 + 0.16 * (1 - v) * Math.sin(a * 5 + 1) });
    for (let k = 0; k < 8; k++) {
      const a = k * 2.4 + rnd(), y = 0.28 + k * 0.045, r = 0.17 + rnd() * 0.13;
      if (l && k % 2) continue;
      limb(g, [lean * y * 2, y, 0], [Math.cos(a) * r + lean, y + 0.16 + rnd() * 0.14, Math.sin(a) * r], 0.016, 0.005, l ? 3 : 5, k * 3.1, { n: l ? 2 : 4, bow: 0.02, phase: k / 8 });
    }
  },
  leaves(g, l, rnd, put) {
    const list = [];
    shell(list, 34, [0, 0.68, 0], [0.31, 0.27, 0.3], 0.118, 'broad', rnd);
    for (let k = 0; k < 5; k++) { const a = k * 1.256 + rnd(); shell(list, 8, [Math.cos(a) * 0.2, 0.55 + rnd() * 0.16, Math.sin(a) * 0.2], [0.14, 0.11, 0.14], 0.1, k % 2 ? 'crown' : 'broad', rnd); }
    put(list, [0, 0.62, 0, 0.3]);
  },
});

export const redwood = (ctx) => species(ctx, 'redwood', {
  seeds: [5, 23], radius: 0.075, tint: ctx.P.colors || ctx.biome.leaves, bark: 0x7a4a30, sway: 0.8, every: 2,
  trunk(g, l, rnd) {
    const s = l ? 6 : 11, w = rnd() * 6;
    // pied évasé et cannelé, fût interminable
    g.tube([[0, -0.02, 0, 0.066], [0, 0.015, 0, 0.05], [0, 0.05, 0, 0.038], [0.002, 0.16, 0, 0.031], [0.004, 0.4, 0.002, 0.025], [0.002, 0.7, 0.003, 0.015], [0, 0.99, 0, 0.002]], s, {
      uRep: 5, vK: 16, wob: l ? null : (a, v) => 1 + (0.05 + 0.2 * Math.exp(-v * 9)) * Math.sin(a * 6 + w) + 0.04 * Math.sin(a * 11 + v * 9),
    });
    if (!l) for (let k = 0; k < 9; k++) { // chicots de branches mortes
      const a = k * 2.4 + w, y = 0.2 + k * 0.028, r = 0.045 + rnd() * 0.045;
      g.tube([[Math.cos(a) * 0.022, y, Math.sin(a) * 0.022, 0.004], [Math.cos(a) * r, y - 0.012, Math.sin(a) * r, 0.0012]], 3, { vK: 8 });
    }
  },
  leaves(g, l, rnd, put) {
    const nb = 62;
    for (let k = 0; k < nb; k++) {
      const f = k / nb, y = 0.38 + 0.6 * f, a = k * 2.399963 + rnd() * 0.6;
      const R = (0.135 * Math.pow(1 - f, 0.62) + 0.018) * (0.72 + rnd() * 0.45) * (f < 0.12 ? 0.7 : 1);
      const keep = k % 2 === 0;
      const phase = rnd();
      if (l && !keep) continue;
      const w = R * 0.62 * (l ? 1 + LOD_GROW : 1), ca = Math.cos(a), sa = Math.sin(a), dr = -0.32 - rnd() * 0.25 + f * 0.5;
      // branche horizontale retombante vue du dessus + pan vertical : lisible de profil comme d'en bas
      const c = [ca * R * 0.62, y + dr * R * 0.55, sa * R * 0.62], u = [ca * R * 0.6 * (l ? 1.25 : 1), dr * R * 0.6, sa * R * 0.6 * (l ? 1.25 : 1)];
      const no = [0, y - 0.09, 0, 0.1], o = { keep: keep ? 1 : 0, phase, shade: 0.62 + 0.38 * f, tip: 1.25 };
      g.card(c, [-sa * w, 0.12 * w, ca * w], u, cell('spray'), no, o);
      g.card([c[0], c[1] - 0.012, c[2]], [0, w * 0.62, 0], [u[0], u[1], u[2]], cell('conifer'), no, o);
    }
    put([[0, 0.965, 0, 0.032, 'conifer', 0.5, 1, 1]], [0, 0.9, 0, 0.1], { aspect: 1.4 });
  },
});

export const giantTree = (ctx) => species(ctx, 'giantTree', {
  seeds: [3], radius: 0.13, tint: ctx.P.colors || ctx.biome.leaves, bark: 0x67503a, sway: 0.6,
  trunk(g, l, rnd) {
    const s = l ? 8 : 16;
    // contreforts : sept lames qui se fondent dans le fût
    g.tube([[0, -0.03, 0, 0.115], [0, 0.03, 0, 0.082], [0.003, 0.09, 0, 0.06], [0.006, 0.2, 0.004, 0.047], [0, 0.4, 0.008, 0.04], [0.01, 0.58, 0, 0.032], [0.016, 0.8, 0.004, 0.014]], s, {
      uRep: 8, vK: 22, wob: (a, v) => 1 + 0.42 * Math.exp(-v * 7) * (Math.pow(0.5 + 0.5 * Math.cos(a * 7 + 0.6), 2) - 0.25) + 0.06 * vnoise2(a * 4, v * 9),
    });
    for (let k = 0; k < 11; k++) {
      const a = k * 2.4 + rnd() * 0.5, y = 0.4 + k * 0.037, r = 0.24 * (1 - k * 0.035) * (0.8 + rnd() * 0.35);
      if (l && k % 3 === 2) continue;
      const e = [Math.cos(a) * r, y + 0.07 + rnd() * 0.07, Math.sin(a) * r];
      limb(g, [0.005, y - 0.02, 0], e, 0.018, 0.005, l ? 4 : 6, k * 5.3, { n: l ? 3 : 5, bow: 0.025, phase: k / 11, windK: 0.25 });
      if (!l) for (const sd of [-0.5, 0.5]) limb(g, [e[0] * 0.55, y + 0.045, e[2] * 0.55], [Math.cos(a + sd) * r * 0.95, y + 0.1, Math.sin(a + sd) * r * 0.95], 0.008, 0.002, 4, k * 2.3 + sd, { n: 3, bow: 0.015, phase: k / 11, windK: 0.25 });
    }
    // lianes pendantes et racines rampantes
    if (!l) {
      for (let k = 0; k < 6; k++) { const a = k * 1.1 + 0.4, r = 0.1 + rnd() * 0.12, y = 0.5 + rnd() * 0.1; g.tube([[Math.cos(a) * r, y, Math.sin(a) * r, 0.0016], [Math.cos(a) * r * 0.9, y * 0.55, Math.sin(a) * r * 0.9, 0.0014], [Math.cos(a) * r * 0.8, 0.16, Math.sin(a) * r * 0.8, 0.0008]], 3, { vK: 10, windK: 1, phase: k / 6 }); }
      roots(g, 7, 5, { r: 0.012, out: 0.17, h: 0.018, y0: 0.05, rnd });
    }
  },
  leaves(g, l, rnd, put) {
    const list = [];
    // étages de feuillage aplatis au bout de chaque branche maîtresse
    for (let k = 0; k < 11; k++) {
      const a = k * 2.4 + rnd() * 0.4, y = 0.5 + k * 0.042, r = 0.21 * (1 - k * 0.035) * (0.85 + rnd() * 0.3);
      shell(list, 13, [Math.cos(a) * r, y + 0.03, Math.sin(a) * r], [0.105, 0.042, 0.105], 0.04, 'crown', rnd, { flex: 0.6, bottom: -0.35 });
    }
    shell(list, 34, [0.015, 0.93, 0], [0.17, 0.07, 0.17], 0.05, 'crown', rnd, { flex: 0.6, bottom: -0.3 });
    put(list, [0, 0.68, 0, 0.3], { up: 0.2 });
    for (let k = 0; k < 10; k++) { const a = k * 0.63 * 2, r = 0.12 + rnd() * 0.1; if (l && k % 2) continue; g.card([Math.cos(a) * r, 0.5 + rnd() * 0.12, Math.sin(a) * r], [-Math.sin(a) * 0.02, 0, Math.cos(a) * 0.02], [0, 0.045, 0], cell('moss'), null, { phase: rnd(), shade: 0.7, keep: k % 2 ? 0 : 1 }); }
  },
});

export const swampTree = (ctx) => species(ctx, 'swampTree', {
  seeds: [7, 31], radius: 0.17, tint: ctx.P.colors || ctx.biome.leaves, bark: 0x55483a,
  trunk(g, l, rnd) {
    roots(g, l ? 5 : 9, l ? 3 : 5, { r: 0.017, out: 0.19, h: 0.16, y0: 0.25, rnd, wide: 1.2 });
    const s = l ? 5 : 8, b = (rnd() - 0.5) * 0.2;
    const mid = [b, 0.5, 0.05];
    g.tube([[0, 0.12, 0, 0.044], [b * 0.4, 0.28, 0.02, 0.036], [mid[0], mid[1], mid[2], 0.026], [b * 0.4, 0.72, -0.02, 0.012]], s, { uRep: 3, vK: 7, wob: l ? null : (a, v) => 1 + 0.18 * Math.sin(a * 3 + v * 7) });
    for (let k = 0; k < 7; k++) { const a = k * 2.4 + rnd(), r = 0.2 + rnd() * 0.14; if (l && k % 2) continue; limb(g, [b * 0.8, 0.4 + k * 0.035, 0.03], [Math.cos(a) * r, 0.66 + rnd() * 0.14, Math.sin(a) * r], 0.015, 0.004, l ? 3 : 5, k * 7.7, { bow: -0.03, phase: k / 7 }); }
  },
  leaves(g, l, rnd, put) {
    const list = [];
    for (let k = 0; k < 6; k++) { const a = k * 1.05 + rnd(), r = k ? 0.2 : 0; shell(list, 9, [Math.cos(a) * r, 0.76 + rnd() * 0.12, Math.sin(a) * r], [0.17, 0.065, 0.17], 0.098, k % 2 ? 'broad' : 'crown', rnd, { bottom: -0.3 }); }
    put(list, [0, 0.62, 0, 0.3], { up: 0.25 });
    for (let k = 0; k < 12; k++) { // mousses pendantes
      const a = rnd() * TAU, r = 0.1 + rnd() * 0.22, h = 0.08 + rnd() * 0.07, y = 0.72 - h, ph = rnd(); if (l && k % 2) continue;
      g.color(0xc8d0b0).card([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(a * 3) * 0.045, 0, Math.sin(a * 3) * 0.045], [0, h, 0], cell('moss'), null, { phase: ph, shade: 0.85, flex: 1.6, keep: k % 2 ? 0 : 1 });
    }
  },
});

export const jungleTree = (ctx) => species(ctx, 'jungleTree', {
  seeds: [9, 41], radius: 0.085, tint: ctx.P.colors || ctx.biome.leaves, bark: 0x857560,
  trunk(g, l, rnd) {
    const s = l ? 6 : 10, b = (rnd() - 0.5) * 0.06;
    g.tube([[0, -0.03, 0, 0.075], [0, 0.03, 0, 0.05], [0, 0.1, 0, 0.032], [b * 0.5, 0.35, 0.01, 0.025], [b, 0.62, 0, 0.02], [b * 1.3, 0.88, 0.01, 0.009]], s, { uRep: 3, vK: 10, wob: (a, v) => 1 + 0.5 * Math.exp(-v * 8) * (Math.pow(0.5 + 0.5 * Math.cos(a * 5), 2) - 0.3) });
    for (let k = 0; k < 9; k++) { const a = k * 2.4 + rnd(), r = 0.13 + rnd() * 0.09, y = 0.55 + k * 0.034; if (l && k % 2) continue; limb(g, [b, y, 0], [Math.cos(a) * r + b, y + 0.08 + rnd() * 0.05, Math.sin(a) * r], 0.011, 0.003, l ? 3 : 5, k * 3.3, { n: l ? 2 : 4, bow: 0.02, phase: k / 9 }); }
    if (!l) for (let k = 0; k < 5; k++) { const a = k * 1.3, r = 0.07 + rnd() * 0.09; g.tube([[Math.cos(a) * r, 0.7, Math.sin(a) * r, 0.0025], [Math.cos(a) * r * 1.1, 0.38, Math.sin(a) * r * 1.1, 0.002], [Math.cos(a) * r * 0.9, 0.05, Math.sin(a) * r * 0.9, 0.0015]], 3, { vK: 8, phase: k / 5, windK: 1.5 }); }
  },
  leaves(g, l, rnd, put) {
    const list = [];
    shell(list, 26, [0, 0.9, 0], [0.225, 0.075, 0.225], 0.077, 'crown', rnd, { bottom: -0.35 });
    for (let k = 0; k < 4; k++) { const a = k * 1.7 + rnd(), r = 0.13; shell(list, 8, [Math.cos(a) * r, 0.68 + k * 0.035, Math.sin(a) * r], [0.095, 0.045, 0.095], 0.062, k % 2 ? 'broad' : 'jungle', rnd, { bottom: -0.3 }); }
    put(list, [0, 0.76, 0, 0.3], { up: 0.3 });
    for (let k = 0; k < 6; k++) { const a = rnd() * TAU, y = 0.2 + rnd() * 0.35, ph = rnd(); if (l && k % 3) continue; const s = 0.05 * (l ? 1.62 : 1); g.card([Math.cos(a) * 0.045, y, Math.sin(a) * 0.045], [-Math.sin(a) * s, 0, Math.cos(a) * s], [Math.cos(a) * 0.02, s, Math.sin(a) * 0.02], cell('jungle'), [0, y - 0.03, 0, 0.1], { phase: ph, shade: 0.8, keep: k % 3 ? 0 : 1 }); }
  },
});

// Fronde retombante : ruban de cartes le long d'un arc (palmier, fougère, bananier).
export function frond(g, x, y, z, a, len, wid, rise, droop, name, segs, { phase = 0, shade = 1, no = null, fold = 0.35, flex = 1.6 } = {}) {
  const c = cell(name), ca = Math.cos(a), sa = Math.sin(a);
  const b = g.count;
  for (let k = 0; k <= segs; k++) {
    const u = k / segs, px = len * u * (1 - 0.18 * droop * u), py = rise * len * u - droop * len * u * u;
    const v = c[1] + (c[3] - c[1]) * u;
    // section en V : deux demi-limbes de part et d'autre de la nervure
    for (const s of [-1, 0, 1]) {
      const X = x + ca * px - sa * s * wid, Z = z + sa * px + ca * s * wid, Y = y + py - Math.abs(s) * wid * fold;
      let nx = -ca * (rise - 2 * droop * u) * 0.6 - sa * s * 0.45, ny = 1, nz = -sa * (rise - 2 * droop * u) * 0.6 + ca * s * 0.45;
      if (no) { nx += (X - no[0]) * 1.2; nz += (Z - no[2]) * 1.2; }
      const l = Math.hypot(nx, ny, nz);
      g.wind = [phase, flex * u, u];
      g.v(X, Y, Z, nx / l, ny / l, nz / l, c[0] + (c[2] - c[0]) * (0.5 + s * 0.5), v, shade * (0.6 + 0.4 * u) * (s ? 1 : 0.85));
    }
  }
  for (let k = 0; k < segs; k++) for (const s of [0, 1]) { const i = b + k * 3 + s; g.tri(i, i + 1, i + 3).tri(i + 1, i + 4, i + 3); }
  g.wind = [0, 0, 0]; g.hasWind = true;
}

const palmLean = (rnd) => 0.1 + rnd() * 0.14;
export const palm = (ctx) => species(ctx, 'palm', {
  seeds: [13, 29], radius: 0.12, tint: ctx.P.colors || ctx.biome.leaves, bark: 0xa08a68,
  trunk(g, l, rnd) {
    const b = palmLean(rnd), p = [], n = l ? 5 : 9;
    for (let k = 0; k <= n; k++) { const u = k / n; p.push([b * u * u, u * 0.93 - 0.02, 0, (0.03 - 0.013 * u + (u < 0.05 ? 0.012 : 0)) * (l ? 1 : 1 + 0.1 * (k % 2))]); }
    g.tube(p, l ? 5 : 8, { uRep: 2, vK: 9 });
    if (!l) { const h = [b, 0.905, 0]; g.color(0x6a5030); for (let k = 0; k < 6; k++) { const a = k * 1.047; g.at(xf(h[0] + Math.cos(a) * 0.026, h[1] - 0.012, h[2] + Math.sin(a) * 0.026), (q) => q.lathe([[0, -0.017], [0.012, -0.009], [0.014, 0.003], [0, 0.016]], 5)); } }
  },
  leaves(g, l, rnd, put, seed) {
    const bx = palmLean(mulberry32(seed)), n = l ? 9 : 15; // même inclinaison que le stipe
    for (let k = 0; k < n; k++) {
      const a = k * 2.399963, f = k / n, L = 0.4 * (0.85 + rnd() * 0.25);
      frond(g, bx, 0.915, 0, a, L, L * 0.2 * (l ? 1.35 : 1), 0.95 - f * 1.15, 0.55 + f * 0.35 + rnd() * 0.1, 'palm', l ? 3 : 5, { phase: rnd(), shade: 0.7 + 0.35 * (1 - f), fold: 0.45 });
    }
  },
});
