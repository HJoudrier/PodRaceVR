// Réacteurs des glisseurs : entrée d'air, soufflante, capots démontables, organes apparents, tuyère à volets, ailerons et gouvernes.
// Tout est écrit dans le repère d'un réacteur : -Z vers l'avant, +X vers l'EXTÉRIEUR du glisseur (le côté gauche est un miroir).
import { BAND, curve, v3 } from './meshkit.js';
import { lerp, clamp, mulberry32 } from '../../util.js';

const PI = Math.PI;
const key = (tab, t) => {
  for (let k = 1; k < tab.length; k++) if (t <= tab[k][0]) { const a = tab[k - 1], b = tab[k], f = clamp((t - a[0]) / (b[0] - a[0]), 0, 1); return a[1] + (b[1] - a[1]) * f * f * (3 - 2 * f); }
  return tab[tab.length - 1][1];
};
// rayon relatif le long de l'axe (t = z / L)
const PROF = {
  round: [[-0.46, 0.92], [-0.38, 0.99], [-0.2, 1.02], [0.05, 1.0], [0.2, 0.95], [0.34, 0.84]],
  tapered: [[-0.46, 0.62], [-0.32, 0.74], [-0.12, 0.88], [0.08, 1.0], [0.22, 1.05], [0.34, 0.93]],
  box: [[-0.46, 0.96], [-0.36, 1.0], [0.2, 1.0], [0.34, 0.86]],
  twin: [[-0.46, 0.93], [-0.36, 1.0], [0.05, 1.0], [0.2, 0.94], [0.34, 0.82]],
};

// Dessin propre à chaque glisseur. petals : secteurs de capot en degrés ; open : portion [t0, t1] où la mécanique est visible.
// fins : a = angle (90 = haut, 0 = extérieur), z = emplanture (fraction de L), le reste en mètres.
const FIN = (a, root, tip, span, sweep, z, o = {}) => ({ a, root, tip, span, sweep, z, thick: 0.09, ...o });
export const ENGINES = {
  comete: { petals: [[28, 152], [208, 332]], open: [-0.13, 0.13], nozzle: 0.64, spinner: 1.0, stripe: true, extras: ['stakes'],
    fins: [FIN(90, 1.35, 0.6, 0.95, 0.75, 0.08, { flap: 'V' }), FIN(270, 0.95, 0.5, 0.5, 0.5, 0.16), FIN(0, 0.8, 0.4, 0.55, 0.45, 0.2, { flap: 'H' })] },
  scarabee: { petals: [[20, 160], [200, 340]], open: [-0.16, 0.02], nozzle: 0.7, spinner: 0.5, extras: ['armor', 'bullbar', 'radiator'],
    fins: [45, 135, 225, 315].map((a) => FIN(a, 0.8, 0.55, 0.5, 0.15, 0.13, { thick: 0.14, flap: null })).concat([FIN(0, 0.7, 0.55, 0.62, 0.1, 0.18, { thick: 0.13, flap: 'H' })]) },
  renard: { petals: [[40, 140]], open: [-0.2, 0.16], nozzle: 0.78, spinner: 1.7, extras: ['longpipes', 'stakes'],
    fins: [FIN(62, 1.25, 0.25, 1.1, 1.0, 0.06, { thick: 0.07, flap: null }), FIN(0, 0.6, 0.3, 0.5, 0.35, 0.22, { flap: 'H' })] },
  lame: { petals: [[24, 156], [204, 336]], open: [-0.04, 0.12], nozzle: 0.6, spinner: 1.2, stripe: true, extras: ['lance', 'scoop'],
    fins: [FIN(90, 1.7, 0.5, 1.0, 1.5, 0.05, { thick: 0.06, flap: 'V' }), FIN(330, 1.4, 0.35, 0.85, 1.3, 0.08, { thick: 0.06, flap: null }), FIN(210, 1.2, 0.35, 0.6, 1.1, 0.1, { thick: 0.06, flap: null })] },
  leviathan: { petals: [[30, 150], [215, 325]], open: [-0.12, 0.12], nozzle: 0.68, spinner: 0.7, extras: ['cradle', 'baleen'],
    fins: [FIN(90, 1.5, 0.8, 0.75, 0.6, 0.06, { flap: 'V', thick: 0.12 }), FIN(0, 1.0, 0.5, 0.7, 0.5, 0.15, { flap: 'H', yo: 0, thick: 0.1, push: 0.2 })] },
  mirage: { petals: [[15, 165], [195, 345]], open: [-0.02, 0.14], nozzle: 0.74, spinner: 1.3, extras: ['rings', 'splitter'],
    fins: [FIN(38, 1.5, 0.2, 1.25, 1.3, -0.04, { thick: 0.07, curve: 0.45, flap: null }), FIN(322, 1.3, 0.2, 1.0, 1.1, 0.0, { thick: 0.07, curve: -0.4, flap: null }), FIN(90, 0.7, 0.35, 0.4, 0.5, 0.2, { flap: 'V' })] },
  mammouth: { petals: [[25, 155], [205, 335]], open: [-0.14, 0.1], nozzle: 0.74, spinner: 0.45, stripe: true, extras: ['tusks', 'stacks', 'radiator'],
    fins: [FIN(90, 1.3, 0.9, 0.62, 0.3, 0.08, { thick: 0.15, flap: 'V' }), FIN(0, 0.9, 0.7, 0.55, 0.15, 0.14, { thick: 0.14, flap: 'H' })] },
  sirocco: { petals: [[30, 150], [150, 270]], open: [-0.12, 0.08], nozzle: 0.66, spinner: 1.1, extras: ['ringwing', 'splitter'],
    fins: [FIN(90, 0.9, 0.7, 0.62, 0.35, 0.18, { thick: 0.07, flap: null }), FIN(210, 0.9, 0.7, 0.62, 0.35, 0.18, { thick: 0.07, flap: null }), FIN(330, 0.9, 0.7, 0.62, 0.35, 0.18, { thick: 0.07, flap: null }), FIN(0, 0.5, 0.3, 0.32, 0.25, -0.2, { flap: 'H', thick: 0.06, still: true })] },
};
export const HINGE = 0.66;                              // position de la charnière sur la corde

// Centre(s) des turbines d'un réacteur (jumelées : l'une au-dessus de l'autre).
export const turbineY = (look) => (look.engine === 'twin' ? [look.rad * 0.92, -look.rad * 0.92] : [0]);
export const nozzleRadius = (look, D) => look.rad * D.nozzle * 0.86;
// Emplanture commune des gouvernes : z de la charnière dans le repère du réacteur (une par axe).
export function hingeZ(look, D, axis) {
  const f = D.fins.find((x) => x.flap === axis);
  return f ? f.z * look.len + f.root * HINGE : 0.3 * look.len;
}

// B = { eng, fan: [..], flapH, flapV, panA, panB, finT } : os de ce côté. d = niveau de détail 0 (lointain) .. 3 (joueur, haute).
export function buildEngine(K, look, D, B, d, P) {
  const L = look.len, R = look.rad, type = look.engine, prof = PROF[type], rnd = mulberry32(Math.round(L * 1000 + R * 77));
  const boxy = type === 'box';
  const S = [10, 14, 20, 40][d];
  const shape = boxy ? (a, z) => {
    const t = z / L, k = clamp(Math.min((t + 0.44) / 0.1, (0.34 - t) / 0.12), 0, 1), n = lerp(2, 5.5, k);
    const c = Math.cos(a), s = Math.sin(a), q = Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), -1 / n);
    return [c * q * lerp(1, 0.93, k), s * q * lerp(1, 0.8, k)];
  } : null;
  const at = (a, t, off = 0) => {
    const r = R * key(prof, t) + off, s = shape ? shape(a, t * L) : [Math.cos(a), Math.sin(a)];
    return v3(s[0] * r, s[1] * r, t * L);
  };

  // Capot bombé à bords roulés : secteur a0..a1 (rad), t0..t1 ; découpé en viroles de moins d'un mètre.
  const cowl = (a0, a1, t0, t1, off = 0, o = {}) => {
    const full = a1 - a0 > 6.2, nV = Math.max(1, Math.round(((t1 - t0) * L) / (o.max || 0.95)));
    for (let k = 0; k < nV; k++) {
      const z0 = lerp(t0, t1, k / nV), z1 = lerp(t0, t1, (k + 1) / nV), eps = 0.022 / L, thick = o.thick ?? 0.05;
      const J = d >= 2 && a1 - a0 > 6.2 && d < 3 ? [[z0, -0.012], [z0 + eps, 0], [z1 - eps, 0], [z1, -0.012]] : d >= 2 ? [[z0, -thick], [z0, -0.006], [z0 + eps, 0], ...(d > 2 ? [[lerp(z0, z1, 0.33), 0], [lerp(z0, z1, 0.66), 0]] : [[lerp(z0, z1, 0.5), 0]]), [z1 - eps, 0], [z1, -0.006], [z1, -thick]]
        : [[z0, -thick], [z0, 0], [z1, 0], [z1, -thick]];
      const nA = Math.max(3, Math.round((S * (a1 - a0)) / (2 * PI))), I = [];
      const ea = 0.022 / R;
      if (full) for (let i = 0; i <= nA; i++) I.push([lerp(a0, a1, i / nA), 0]);
      else if (d >= 2) { I.push([a0, -thick], [a0, -0.006]); for (let i = 0; i <= nA; i++) I.push([lerp(a0 + ea, a1 - ea, i / nA), 0]); I.push([a1, -0.006], [a1, -thick]); } else { I.push([a0, -thick]); for (let i = 0; i <= nA; i++) I.push([lerp(a0, a1, i / nA), 0]); I.push([a1, -thick]); }
      const b = BAND[o.band || 'hull'], u0 = rnd(), uk = full ? Math.max(1, Math.round((R * 6.28) / 4)) / (2 * PI) : R / 4;
      const rib = o.ribbed ? 0.012 : 0;
      K.grid(I.length - 1, J.length - 1, (i, j, out) => {
        const p = at(I[i][0], J[j][0], off + Math.min(I[i][1], J[j][1]) + (rib && j > 1 && j < J.length - 2 ? (i % 2) * rib : 0));
        return out.copy(p);
      }, {
        closeU: full, uv: (u, v) => { const q = J[Math.round(v * (J.length - 1))]; return [u0 + (I[Math.round(u * (I.length - 1))][0] - a0) * uk, b[0] + ((b[1] - b[0]) * (q[0] - z0)) / (z1 - z0)]; },
        wear: (i, j) => (J[j][1] < 0 || I[i][1] < 0 ? 1 : 0), shade: (i, j) => (Math.min(J[j][1], I[i][1]) <= -thick ? 0.35 : 1),
      });
    }
  };

  const ys = turbineY(look), rf = R * key(prof, -0.46), duct = rf * 0.83, noz = R * D.nozzle, zN = 0.34 * L;
  ys.forEach((yo, ti) => {
    K.push().move(0, yo, 0).on(B.eng);
    // --- entrée d'air : lèvre polie, conduit sombre
    const lip = [[duct * 0.99, -0.34 * L], [duct, -0.44 * L], [lerp(duct, rf, 0.18), -0.483 * L], [lerp(duct, rf, 0.55), -0.496 * L], [rf * 0.99, -0.482 * L], [rf * 1.02, -0.455 * L]];
    K.mat(...P.lip);
    if (d) K.lathe(lip, S, { band: 'brushed', shade: [0.12, 0.4, 0.9, 1, 1, 1] });
    else K.lathe([lip[0], lip[2], lip[5]], S, { band: 'brushed', shade: [0.15, 1, 1] });
    // --- soufflante
    const zF = -0.40 * L;
    K.mat(0x0b0b0d, 0.8, 0).disc(duct, zF + 0.16, S, { back: true, band: 'plain' });
    K.on(B.fan[ti]).mat(...P.blade);
    const nb = [0, 10, 14, 24][d], hub = duct * 0.3, sp = D.spinner * duct * 0.6;
    if (d) for (let k = 0; k < nb; k++) {
      const a0 = (k / nb) * 2 * PI, w = ((2 * PI) / nb) * 0.62;
      K.grid(d > 2 ? 2 : 1, d > 2 ? 4 : 2, (i, j, out) => {
        const s = j / (d > 2 ? 4 : 2), r = lerp(hub * 0.9, duct * 0.97, s), tw = lerp(0.5, 1.12, s), u = i / (d > 2 ? 2 : 1) - 0.5;
        const c = lerp(0.8, 1.25, s) * w * 1.35, a = a0 + u * c * Math.sin(tw) / lerp(0.75, 1, s) + 0.12 * s * s;
        return out.set(Math.cos(a) * r, Math.sin(a) * r, zF + u * c * r * Math.cos(tw) * 1.25 + (0.25 - u * u) * 0.05);
      }, { uv: (u, v) => [u * 0.04 + k * 0.13, lerp(...BAND.brushed, v)], shade: (i, j) => 0.5 + 0.12 * j });
    }
    K.mat(...P.spinner).lathe([[0, zF - sp], [hub * 0.42, zF - sp * 0.8], [hub * 0.82, zF - sp * 0.36], [hub, zF + 0.02]], d > 1 ? 16 : 8, { band: 'brushed' });
    if (d > 1) K.mat(...P.paint2).tube(curve([0, 1, 2, 3, 4, 5].map((k) => { const s = k / 5; return [Math.cos(s * 5) * hub * (0.25 + 0.75 * s), Math.sin(s * 5) * hub * (0.25 + 0.75 * s), zF - sp * (0.86 - 0.86 * s * s)]; }), 12), 0.012, 4, { band: 'plain' });
    K.on(B.eng);

    // --- corps
    const [o0, o1] = D.open, cR = (t) => R * key(prof, t) * 0.74;
    if (!d) {
      K.mat(...P.paint1).lathe([-0.455, -0.3, o0].map((t) => [R * key(prof, t), t * L]), S, { band: 'hull', shape });
      K.mat(...P.core).lathe([[cR(o0) * 1.12, o0 * L], [cR(o1) * 1.12, o1 * L]], S, { band: 'metal', shape, shade: [0.7, 0.7] });
      K.mat(...P.paint2).lathe([o1, 0.24, 0.34].map((t) => [R * key(prof, t), t * L]), S, { band: 'hull', shape });
      if (o1 - o0 > 0.15) K.mat(...P.paint1).lathe([[R * 1.03, o0 * L], [R * 1.03, o1 * L]], 5, { a0: 0.5, a1: 2.64, band: 'hull', shape });
    } else {
      const f0 = -0.452, fm = D.stripe ? lerp(f0, o0, 0.62) : o0;
      K.mat(...P.paint1); cowl(0, 2 * PI, f0, fm - (D.stripe ? 0.004 : 0));
      if (D.stripe) { K.mat(...P.paint2); cowl(0, 2 * PI, fm, o0); }
      // joints de capot : anneaux métalliques
      K.mat(...P.steel);
      for (const t of [o0, o1]) K.lathe([[cR(t) * 1.02, t * L - 0.045], [R * key(prof, t) * 0.975, t * L - 0.03], [R * key(prof, t) * 0.975, t * L + 0.03], [cR(t) * 1.02, t * L + 0.045]], S, { band: 'brushed', shape, wear: [0, 1, 1, 0] });
      // cœur du réacteur : fût, frettes, conduites, boîtiers
      K.mat(...P.core).lathe([[cR(o0), o0 * L], [cR(lerp(o0, o1, 0.5)) * 0.97, lerp(o0, o1, 0.5) * L], [cR(o1), o1 * L]], S, { band: 'metal', shape, shade: [0.45, 0.7, 0.45] });
      const len = (o1 - o0) * L, nr = [0, 1, 2, 5][d];
      for (let k = 0; k < nr; k++) {
        const t = lerp(o0, o1, (k + 0.7) / (nr + 0.4)), r = cR(t);
        K.mat(...(k % 2 ? P.brass : P.steel)).lathe([[r * 0.98, t * L - 0.05], [r * 1.07, t * L - 0.032], [r * 1.07, t * L + 0.032], [r * 0.98, t * L + 0.05]], S, { band: 'brushed', shape, wear: [0, 1, 1, 0] });
      }
      const np = [0, 3, 7, 20][d], tint = [P.copper, P.hose, P.steel, P.brass, P.hose, P.dark];
      for (let k = 0; k < np; k++) {
        const a = (k / np) * 2 * PI + rnd() * 0.18, r = 0.018 + rnd() * 0.028, lift = 0.05 + rnd() * 0.05, bend = (rnd() - 0.5) * 0.5 * (rnd() < 0.6 ? 0 : 1.6);
        const q = (s, h) => { const t = lerp(o0, o1, s), p = at(a + bend * s, t, 0), f = (cR(t) + h) / (R * key(prof, t)); return v3(p.x * f, p.y * f, p.z); };
        const m = tint[k % tint.length];
        K.mat(...m).tube(curve([q(0.0, 0), q(0.1, lift), q(0.35, lift), q(0.65, lift), q(0.9, lift), q(1, 0)], [0, 4, 7, 16][d]), r, [0, 3, 5, 8][d], { band: m === P.hose ? 'ribs' : 'brushed' });
        if (d > 1 && k % 3 === 0) { const c = q(0.5, lift); K.mat(...P.steel).push().move(c.x, c.y, c.z).rod(r * 1.6, -0.03, 0.03, 8).pop(); }
      }
      // accessoires sous et sur le fût
      const acc = d > 1 ? [[70, 0.3, 0], [115, 0.62, 1], [250, 0.35, 2], [292, 0.66, 0], [180, 0.5, 1], [8, 0.45, 2]] : [[70, 0.4, 0], [250, 0.5, 2]];
      for (const [deg, s, kind] of acc) {
        const a = (deg * PI) / 180, t = lerp(o0, o1, s), p = at(a, t, 0), f = (cR(t) + 0.07) / (R * key(prof, t));
        K.push().move(p.x * f, p.y * f, p.z).rot(0, 0, a - PI / 2);
        const w = R * 0.26, l = Math.min(len * 0.34, 0.42);
        if (kind === 0) { K.mat(...P.dark).box(w, 0.13, l, 0.02, 'vent'); if (d > 1) K.mat(...P.steel).move(0, 0.075, 0).box(w * 0.7, 0.03, l * 0.7, 0.01); }
        if (kind === 1) { K.mat(...P.brass).rod(0.075, -l * 0.55, l * 0.55, d > 1 ? 14 : 8); if (d > 1) K.mat(...P.steel).rod(0.085, -0.03, 0.03, 14); }
        if (kind === 2) { K.mat(...P.steel).box(w * 0.8, 0.11, l * 0.7, 0.03); if (d > 1) for (const q of [-1, 1]) K.push().move(q * w * 0.25, 0.06, 0).rot(-PI / 2, 0, 0).mat(...P.brass).rod(0.026, 0, 0.05, 8).pop(); }
        K.pop();
      }
      // capots (détachables)
      const pet = D.petals;
      pet.forEach((p, k) => {
        K.on(ti === 0 ? (k ? B.panB : B.panA) : B.eng).mat(...(k ? P.paint2 : P.paint1));
        cowl((p[0] * PI) / 180, (p[1] * PI) / 180, o0 - 0.012, o1 + 0.012, 0.028, { thick: 0.045 });
        if (d > 1) for (const e of [0, 1]) for (const s of [0.2, 0.8]) {
          const a = (p[e] * PI) / 180 + (e ? -0.07 : 0.07), c = at(a, lerp(o0, o1, s), 0.04);
          K.push().move(c.x, c.y, c.z).rot(0, 0, a - PI / 2).mat(...P.steel).box(0.055, 0.03, 0.12, 0.008).pop();
        }
      });
      K.on(B.eng);
      // arrière : capot, ouïes, viroles brûlées
      K.mat(...P.paint2); cowl(0, 2 * PI, o1, lerp(o1, 0.34, 0.52));
      K.mat(...P.paint1); cowl(0, 2 * PI, lerp(o1, 0.34, 0.54), 0.325);
      if (d > 1) { K.mat(...P.dark); const tv = lerp(o1, 0.34, 0.53); K.lathe([[R * key(prof, tv) * 1.012, tv * L - 0.07], [R * key(prof, tv) * 1.012, tv * L + 0.07]], S, { band: 'vent', shape }); }
    }

    // --- tuyère à volets
    const nr0 = R * key(prof, 0.34) * 0.96;
    K.mat(...P.burnt);
    if (d) {
      K.lathe([[nr0, 0.322 * L], [nr0 * 0.99, zN], [lerp(nr0, noz, 0.25), zN + 0.05 * L]], S, { band: 'metal', wear: [0, 1, 0] });
      const nf = [0, 8, 12, 18][d], z0 = zN + 0.035 * L, z1 = 0.5 * L;
      for (let k = 0; k < nf; k++) {
        const a = (k / nf) * 2 * PI, w = (PI / nf) * 1.12, up = k % 2 ? 0.012 : 0;
        K.grid(d > 2 ? 3 : 1, d > 2 ? 3 : 1, (i, j, out) => {
          const u = i / (d > 2 ? 3 : 1), v = j / (d > 2 ? 3 : 1), r = lerp(lerp(nr0, noz, 0.18), noz, Math.pow(v, 1.25)) + up + (d > 2 ? 0.014 * Math.sin(u * PI) : 0), b = a + (u * 2 - 1) * w * (1 - 0.1 * v);
          return out.set(Math.cos(b) * r, Math.sin(b) * r, lerp(z0, z1, v));
        }, { uv: (u, v) => [k * 0.093 + u * 0.09, lerp(...BAND.metal, v)], wear: (i, j) => (j === 3 || i === 0 || i === 3 ? 0.8 : 0), shade: (i, j) => (d > 2 ? 1 - 0.13 * j : 1 - 0.35 * j) * (k % 2 ? 0.86 : 1) });
      }
      // intérieur : parois au rouge, accroche-flammes, cône
      K.mat(...P.heat).lathe([[noz * 0.985, 0.5 * L], [noz * 0.93, zN + 0.09 * L], [nr0 * 0.8, zN - 0.02 * L]], S, { band: 'metal', shade: [0.30, 0.62, 1] });
      K.mat(...P.burnt, 0.62).lathe([[noz * 1.0, 0.5 * L - 0.004], [noz * 0.955, 0.5 * L + 0.004]], S, { band: 'brushed' });
      K.mat(...P.heat).lathe([[nr0 * 0.82, zN + 0.02], [nr0 * 0.5, zN + 0.02], [0, zN + 0.02]], S, { band: 'metal', shade: [0.55, 1.05, 0.7] });
      if (d > 1) {
        K.mat(...P.burnt);
        for (const r of [0.38, 0.66]) K.lathe([[nr0 * r + 0.035, zN + 0.06], [nr0 * r, zN + 0.15], [nr0 * r - 0.035, zN + 0.06]], S, { band: 'brushed', shade: [1, 0.5, 1] });
        for (let k = 0; k < 6; k++) K.push().rot(0, 0, (k * PI) / 3).move(0, nr0 * 0.4, zN + 0.1).box(0.022, nr0 * 0.75, 0.05, 0.006).pop();
      }
      K.mat(...P.burnt).lathe([[nr0 * 0.26, zN + 0.02], [nr0 * 0.24, zN + 0.09 * L], [0.0, zN + 0.15 * L]], Math.max(8, S >> 1), { band: 'brushed' });
    } else {
      K.lathe([[nr0, zN - 0.02 * L], [noz, 0.5 * L]], S, { band: 'metal', shade: [1, 0.6] });
      K.mat(...P.heat).lathe([[noz * 0.97, 0.5 * L], [noz * 0.6, zN + 0.08 * L], [0, zN + 0.05 * L]], S, { band: 'plain', shade: [0.35, 0.75, 1] });
    }
    K.pop();
  });

  // --- pylône et électrode de l'arc d'énergie (côté intérieur)
  K.on(B.eng);
  const zb = -0.18 * L, xi = -R * 0.9;
  K.mat(...P.dark).push().move(xi * 0.98, 0, zb).box(0.16, 0.34, 0.62, 0.03, 'metal');
  if (d) {
    K.push().rot(0, -PI / 2, 0).mat(...P.ceramic);
    for (let k = 0; k < (d > 1 ? 3 : 2); k++) K.push().move(0, 0, 0.09 + k * 0.05).lathe([[0.05, -0.02], [0.095 - k * 0.012, 0], [0.05, 0.02]], d > 1 ? 14 : 8, { band: 'plain' }).pop();
    K.mat(...P.copper).rod(0.035, 0.05, 0.27, 8); K.push().move(0, 0, 0.27).ball(0.055, d > 1 ? 12 : 6, d > 1 ? 6 : 4).pop();
    K.pop();
  }
  K.pop();

  // --- ailerons et gouvernes
  const yTop = ys[0], yBot = ys[ys.length - 1];
  D.fins.forEach((f, fi) => {
    if (!d && f.span < 0.55) return;
    const a = (f.a * PI) / 180, sy = Math.sin(a), yo = f.yo ?? (sy > 0.2 ? yTop : sy < -0.2 ? yBot : yTop);
    const t = clamp(f.z + 0.1, -0.4, 0.33), sf = at(a, t, 0), base = Math.hypot(sf.x, sf.y) - 0.06 + (f.push || 0);
    const cs = f.flap ? HINGE : 1, F = { ...f, n: [1, 1, 2, 5][d] };
    K.push().move(0, yo, f.z * L).rot(0, 0, a - PI / 2).move(0, base, 0);
    K.on(fi === 0 && f.a > 20 && f.a < 160 ? B.finT : B.eng).mat(...P.paint2);
    if (!d) K.fin(F);
    else {
      K.fin(F, 0, f.flap ? cs - 0.015 : 1);
      if (d > 1) K.mat(...P.dark).push().move(0, 0.03, f.root * 0.42).box(f.thick * 1.7, 0.1, f.root * 0.75, 0.03, 'metal').pop();
      if (f.flap) K.on(fi === 0 && f.flap === 'V' ? B.flapV : f.flap === 'V' ? B.flapV : B.flapH).mat(...P.paint1).fin(F, cs + 0.015, 1);
    }
    K.pop();
  });
  K.on(B.eng);
  extras(K, look, D, B, d, P, { at, R, L, S, ys, shape, cowl, rf });
}

// Pièces de caractère : ce qui fait reconnaître chaque glisseur de loin.
function extras(K, look, D, B, d, P, { at, R, L, S, ys, cowl, rf }) {
  const has = (n) => D.extras.includes(n), seg = [4, 5, 6, 12][d], n = [4, 6, 8, 16][d];
  if (has('lance')) {
    K.mat(...P.steel).push().move(0, -R * 0.55, 0);
    K.lathe([[0.0, -0.5 * L - 1.75], [0.035, -0.5 * L - 1.5], [0.075, -0.5 * L - 0.3], [0.1, -0.42 * L]], seg, { band: 'brushed' });
    if (d) { K.mat(...P.paint2).rod(0.1, -0.5 * L - 0.55, -0.5 * L - 0.25, seg); K.mat(...P.dark).push().move(0, -0.05, -0.40 * L).box(0.26, 0.3, 0.9, 0.05, 'metal').pop(); }
    K.pop();
  }
  if (has('scoop')) {
    K.push().move(0, R * 1.02, -0.2 * L).mat(...P.paint2);
    const w = R * 0.42, h = R * 0.42, l = 0.36 * L;
    K.grid(d > 1 ? 10 : 5, d > 1 ? 5 : 2, (i, j, out) => {
      const a = (i / (d > 1 ? 10 : 5)) * PI, s = j / (d > 1 ? 5 : 2), k = Math.pow(1 - s, 0.7);
      return out.set(Math.cos(a) * w * (0.55 + 0.45 * k), Math.pow(Math.sin(a), 0.6) * h * k - 0.03, (s - 0.5) * l);
    }, { uv: (u, v) => [u * 0.3, lerp(...BAND.hull, v)], wear: (i, j) => (j ? 0 : 1) });
    K.mat(0x08080a, 0.9).push().move(0, 0, -l * 0.46).grid(8, 1, (i, j, o) => o.set(Math.cos((i / 8) * PI) * w * 0.96 * (1 - j), Math.pow(Math.sin((i / 8) * PI), 0.6) * h * 0.94 * (1 - j) - 0.03 * (1 - j), 0), { flip: true }).pop();
    K.pop();
  }
  if (has('stakes') && d) for (const s of [-1, 1]) K.push().move(R * 0.62, s * R * 0.8, -0.3 * L).rot(0, 0, s > 0 ? -0.62 : -2.5).mat(...P.paint2).fin({ root: 1.1, tip: 0.35, span: 0.2, sweep: 0.6, thick: 0.05, n: 1 }).pop();
  if (has('splitter')) for (const r of [0, PI / 2]) K.push().rot(0, 0, r).move(0, 0, -0.47 * L).mat(...P.steel).box(rf * 1.72, 0.035, 0.34, 0.012, 'brushed').pop();
  if (has('baleen') && d) ys.forEach((yo) => { for (let k = -3; k <= 3; k++) { const x = (k / 3.6) * rf * 0.82, h = Math.sqrt(1 - (k / 3.9) ** 2) * rf * 1.6; K.push().move(x, yo, -0.475 * L).mat(...P.brass).box(0.025, h, 0.2, 0.008, 'brushed').pop(); } });
  if (has('cradle')) {
    // berceau commun aux turbines jumelées : flancs ajourés et cerclages
    const xo = R * 0.98, yy = R * 0.92;
    for (const z of d ? [-0.3, -0.08, 0.16] : [-0.1]) {
      const pts = []; const m = d ? n : 6;
      for (let k = 0; k <= m; k++) { const a = (k / m) * 2 * PI, c = Math.cos(a), s = Math.sin(a); pts.push(v3(c * xo * 1.05, s * xo * 1.05 + Math.sign(s) * yy, z * L)); }
      pts[m].copy(pts[0]);
      K.mat(...P.dark).tube(pts, 0.06, d > 1 ? 8 : 4, { width: 1.9, band: 'brushed' });
    }
    for (const s of [-1, 1]) K.push().move(s * R * 1.0, 0, -0.06 * L).mat(...P.paint2).box(0.09, R * 0.95, 0.52 * L, 0.035, 'hull').pop();
    if (d > 1) for (const s of [-1, 1]) for (let k = 0; k < 4; k++) K.push().move(s * (R * 1.0 + 0.05), 0, (-0.25 + k * 0.125) * L).rot(0, (s * PI) / 2, 0).mat(...P.dark).disc(0.13, 0.0, 14, { band: 'plain' }).mat(...P.steel).lathe([[0.15, 0], [0.15, 0.02], [0.125, 0.02]], 14, { band: 'brushed' }).pop();
  }
  if (has('rings')) for (const t of [-0.33, 0.24]) {
    const r = R * (t < 0 ? 0.74 : 1.05);
    K.mat(...P.gold).lathe([[r, t * L - 0.075], [r + 0.05, t * L - 0.045], [r + 0.05, t * L + 0.045], [r + 0.01, t * L + 0.075]], S, { band: 'brushed', wear: [0, 1, 1, 0] });
  }
  if (has('ringwing')) {
    const r0 = R * 1.62, z0 = 0.2 * L, c = 0.62;
    const prof = d ? [[r0 - 0.01, z0 + c], [r0 - 0.035, z0 + c * 0.5], [r0 - 0.03, z0 + 0.05], [r0, z0], [r0 + 0.035, z0 + 0.05], [r0 + 0.03, z0 + c * 0.5], [r0 - 0.01, z0 + c]] : [[r0, z0], [r0, z0 + c]];
    K.mat(...P.paint1).lathe(prof, S + 6, { band: 'hull', wear: [0.8, 0, 0, 1, 0, 0, 0.8] });
    if (!d) K.lathe(prof, S + 6, { band: 'hull', flip: true, shade: [0.5, 0.5] });
  }
  if (has('bullbar') && d) {
    for (const s of [-1, 1]) K.mat(...P.steel).tube(curve([[s * R * 0.62, -R * 0.75, -0.4 * L], [s * R * 0.66, -R * 0.72, -0.54 * L], [s * R * 0.66, 0, -0.57 * L], [s * R * 0.66, R * 0.72, -0.54 * L], [s * R * 0.62, R * 0.75, -0.4 * L]], n), 0.045, seg);
    K.tube([[-R * 0.66, 0, -0.57 * L], [R * 0.66, 0, -0.57 * L]], 0.04, seg);
  }
  if (has('armor') && d) {
    // blindage rapporté : plaques épaisses boulonnées sur le flanc extérieur et le dessus
    for (const [x, y, rz, w, z, l] of [[R * 0.98, 0, 0, R * 0.95, -0.28, 0.24], [R * 0.98, 0, 0, R * 0.95, 0.12, 0.22], [0, R * 0.83, PI / 2, R * 1.1, -0.28, 0.2]]) {
      K.push().move(x, y, z * L).rot(0, 0, rz).mat(...P.paint2).box(0.1, w, l * L, 0.03, 'hull');
      if (d > 1) for (const sy of [-1, 1]) for (const sz of [-1, 0, 1]) K.push().move(0.05, sy * w * 0.4, sz * l * L * 0.42).rot(0, PI / 2, 0).mat(...P.steel).rod(0.032, 0, 0.022, 6).pop();
      K.pop();
    }
  }
  if (has('radiator') && d) K.push().move(R * 0.955, 0, 0.0).mat(...P.dark).box(0.09, R * 0.8, 0.13 * L, 0.02, 'vent').pop();
  if (has('tusks')) for (const s of [-1, 1]) {
    const pts = curve([[s * R * 0.5, -R * 0.55, -0.38 * L], [s * R * 0.75, -R * 0.95, -0.5 * L], [s * R * 0.85, -R * 0.9, -0.5 * L - 0.7], [s * R * 0.62, -R * 0.35, -0.5 * L - 1.25]], n);
    K.mat(...P.ceramic).tube(pts, (t) => 0.12 * Math.pow(1 - t, 0.55) + 0.012, seg + 2, { band: 'plain' });
    if (d) { const b = pts[Math.round(n * 0.38)]; K.mat(...P.brass).push().aim(b, pts[Math.round(n * 0.38) + 1]).rod(0.125, -0.07, 0.07, seg + 2, { caps: false }).pop(); }
  }
  if (has('stacks') && d) for (let k = 0; k < 5; k++) {
    const z = (-0.1 + k * 0.045) * L;
    K.mat(...P.burnt).tube(curve([[R * 0.7, R * 0.3, z], [R * 1.02, R * 0.36, z + 0.02], [R * 1.14, R * 0.5, z + 0.16], [R * 1.16, R * 0.56, z + 0.34]], d > 1 ? 7 : 3), 0.062, seg);
  }
  if (has('longpipes')) for (const [a, m, r] of [[200, P.copper, 0.05], [218, P.steel, 0.065], [320, P.copper, 0.05], [338, P.steel, 0.04], [262, P.burnt, 0.1]]) {
    if (!d && r < 0.06) continue;
    const b = (a * PI) / 180, q = (t, o) => at(b, t, o);
    K.mat(...m).tube(curve([q(-0.24, -0.05), q(-0.2, 0.07), q(0, 0.06), q(0.18, 0.07), q(0.27, 0.05), q(0.33, -0.03)], n), r, seg);
  }
  // numéro de course et étiquettes sur le flanc extérieur
  if (d) {
    const t = -0.3, p = at(look.engine === 'twin' ? 0.0 : 0.12, t, 0.03);
    K.push().move(p.x + (look.engine === 'twin' ? 0.14 : has('armor') ? 0.09 : 0.004), p.y, (look.engine === 'twin' ? -0.06 : t) * L).rot(0, PI / 2, 0).rot(-0.12, 0, 0);
    const w = Math.min(0.62, R * 0.72);
    K.mat(...P.paint2).lathe([[w * 0.66, -0.03], [w * 0.66, 0.0], [w * 0.62, 0.012]], d > 1 ? 24 : 12, { band: 'plain' });
    K.mat(0xf4efe2, 0.45).move(0, 0, 0.013).disc(w * 0.62, 0, d > 1 ? 24 : 12, { band: 'plain' }).move(0, 0, 0.004).cell(w * 0.82, w * 0.82, 'num', P.number);
    K.pop();
  }
}
