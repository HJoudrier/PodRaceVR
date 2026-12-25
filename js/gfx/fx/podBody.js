// Nacelle de pilotage (coque, habitacle, tableau de bord vu de près en VR), câbles d'attelage, pilote et écharpe.
// Repère : celui de la nacelle (origine à COCKPIT_Z), -Z vers l'avant.
import * as THREE from 'three';
import { BAND, curve, v3 } from './meshkit.js';
import { lerp, clamp } from '../../util.js';

const PI = Math.PI;
export const RIM = 0.42;                                  // hauteur des bords de l'habitacle
// Articulations de repos du pilote (repère nacelle)
export const RIG = {
  chest: v3(0, -0.06, 0.86), head: v3(0, 0.56, 0.75), shoulder: v3(0.215, 0.40, 0.76), lever: v3(0.5, 0.0, 0.30), grip: 0.30,
  upper: 0.30, fore: 0.29, scarf: v3(0.05, 0.585, 0.86), scarfStep: 0.15, scarfN: 7,
};

const BODY = {
  capsule: { w: 0.86, n: 2.4, bot: 0.56, nose: (s) => [lerp(0.13, 0.86, Math.pow(s, 0.62)), lerp(-0.12, 0.34, Math.pow(s, 0.8)), lerp(-0.3, -0.54, Math.pow(s, 0.7))], z0: -3.1 },
  tub: { w: 0.98, n: 3.6, bot: 0.62, nose: (s) => [lerp(0.5, 0.98, Math.pow(s, 0.45)), lerp(-0.06, 0.36, Math.pow(s, 0.6)), lerp(-0.42, -0.6, Math.pow(s, 0.6))], z0: -2.75 },
  wedge: { w: 0.84, n: 4.6, bot: 0.5, nose: (s) => [lerp(0.2, 0.84, s), lerp(-0.27, 0.34, s), lerp(-0.36, -0.5, s)], z0: -3.25 },
};
const sup = (a, n) => { const c = Math.cos(a), s = Math.sin(a), k = Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), -1 / n); return [c * k, s * k]; };
export const noseZ = (look) => BODY[look.cockpit].z0;

// B = os : { cab, rudder, leverL, leverR, needle0, needle1 }
export function buildNacelle(K, look, B, d, P, interior) {
  const mod = look.mods || {}, bare = mod.cockpit < 0, C = BODY[look.cockpit], W = C.w, S = [10, 12, 18, 40][d], zA = -0.62, zB = 1.32;
  K.on(B.cab);
  // --- nez : viroles à joints creux, nez rapporté d'une autre couleur
  const ring = (z0, z1, m, off = 0, band = 'hull') => {
    const J = d ? [[z0, -0.03], [z0 + 0.018, 0], [lerp(z0, z1, 0.35), 0], [lerp(z0, z1, 0.7), 0], [z1 - 0.018, 0], [z1, -0.03]] : [[z0, 0], [z1, 0]];
    const b = BAND[band];
    K.mat(...m).grid(S, J.length - 1, (i, j, out) => {
      const z = J[j][0], s = clamp((z - C.z0) / (zA - C.z0), 0, 1), [w, t, bt] = C.nose(s), q = sup(-(i / S) * 2 * PI, C.n), o = J[j][1] + off;
      return out.set(q[0] * (w + o), (t + bt) / 2 + q[1] * ((t - bt) / 2 + o), z);
    }, { closeU: true, flip: true, uv: (u, v) => { const q = J[Math.round(v * (J.length - 1))][0]; return [u + z0 * 0.37, lerp(...b, (q - z0) / (z1 - z0))]; }, wear: (i, j) => (d && (j < 2 || j > 3) ? 1 : 0), shade: (i, j) => (d && (j === 0 || j === 5) ? 0.4 : 1) });
  };
  const zs = d ? [C.z0, lerp(C.z0, zA, 0.2), lerp(C.z0, zA, 0.5), lerp(C.z0, zA, 0.76), zA] : [C.z0, lerp(C.z0, zA, 0.45), zA];
  for (let k = 1; k < zs.length; k++) ring(zs[k - 1] + (d ? 0.006 : 0), zs[k], k === 1 && look.cockpit !== 'tub' ? P.paint2 : P.paint1);
  { // pointe
    const [w, t, bt] = C.nose(0);
    K.mat(...(look.cockpit === 'tub' ? P.dark : P.steel)).push().move(0, (t + bt) / 2, C.z0 + 0.004);
    K.grid(S, d ? 3 : 1, (i, j, out) => { const m = d ? 3 : 1, a = ((j / m) * PI) / 2, q = sup(-(i / S) * 2 * PI, C.n); return out.set(q[0] * w * Math.sin(a) * 0.97, q[1] * ((t - bt) / 2) * Math.sin(a) * 0.97, -Math.cos(a) * Math.min(0.16, w * 0.7)); }, { closeU: true, flip: true, uv: (u, v) => [u, lerp(...BAND.brushed, v)] });
    K.pop();
  }
  // bande décorative, barre d'attelage, phares, trappes
  if (d) {
    const st = (z, off) => { const s = clamp((z - C.z0) / (zA - C.z0), 0, 1); return C.nose(s)[1] + off; };
    K.mat(...P.paint2).grid(2, 8, (i, j, out) => { const z = lerp(C.z0 + 0.62, zA - 0.02, j / 8), x = (i - 1) * lerp(0.05, 0.15, j / 8), s = (z - C.z0) / (zA - C.z0), w = C.nose(s)[0]; return out.set(x, st(z, 0.007) - (x * x) / w * 0.5, z); }, { flip: true, uv: (u, v) => [v * 0.6, lerp(...BAND.plain, u)] });
    const ty = C.nose(0.12);
    K.mat(...P.steel).tube([[-0.44, ty[2] + 0.12, C.z0 + 0.24], [0.44, ty[2] + 0.12, C.z0 + 0.24]], 0.045, 10);
    for (const s of [-1, 1]) {
      K.push().move(s * 0.36, ty[2] + 0.12, C.z0 + 0.1).mat(...P.brass).rod(0.07, -0.1, 0.12, 10).pop();
      if (d > 1) {
        const hw = C.nose(0.42)[0], hy = (C.nose(0.42)[1] + C.nose(0.42)[2]) / 2, z = lerp(C.z0, zA, 0.42);
        K.push().move(s * hw * 0.86, hy + 0.05, z - 0.02).mat(...P.dark).rod(0.085, -0.14, 0.1, 16).mat(0xfff2d8, 0.2, 0, 0.42).disc(0.066, -0.143, 14, { back: true, band: 'plain' }).mat(...P.steel).lathe([[0.066, -0.146], [0.09, -0.156], [0.094, -0.12]], 16, { band: 'brushed' }).pop();
      }
    }
  }
  if (look.cockpit === 'wedge') for (const s of [-1, 1]) K.push().move(s * 0.42, -0.34, -2.15).rot(0, 0, -s * PI / 2 * 0.94).mat(...P.paint2).fin({ root: 1.05, tip: 0.35, span: 0.62, sweep: 0.62, thick: 0.05, n: d > 1 ? 3 : 1 }).pop();
  if (look.cockpit === 'tub' && d) K.mat(...P.dark).push().move(0, -0.24, C.z0 - 0.1).box(1.02, 0.2, 0.16, 0.04, 'metal').pop();

  // --- coque ouverte : flancs, ventre
  const side = (u, w, o) => {                              // u 0..1 : bord droit -> ventre -> bord gauche
    if (u < 0.16) { const f = u / 0.16; return [w * lerp(0.95, 1, f) - o, lerp(RIM, 0.02, f)]; }
    if (u > 0.84) { const f = (1 - u) / 0.16; return [-(w * lerp(0.95, 1, f) - o), lerp(RIM, 0.02, f)]; }
    const q = sup(-((u - 0.16) / 0.68) * PI, C.n); return [q[0] * (w - o), 0.02 + q[1] * (C.bot - o)];
  };
  const wz = (z) => W * (z > 0.7 ? lerp(1, 0.93, (z - 0.7) / 0.65) : 1);
  const Zs = d ? [[zA, lerp(zA, zB, 0.5) - 0.004], [lerp(zA, zB, 0.5) + 0.004, zB]] : [[zA, zB]];
  const N = [12, 14, 22, 44][d];
  for (const [z0, z1] of Zs) {
    const J = d ? [[z0, 0.03], [z0 + 0.016, 0], [lerp(z0, z1, 0.5), 0], [z1 - 0.016, 0], [z1, 0.03]] : [[z0, 0], [z1, 0]];
    K.mat(...P.paint1).grid(N, J.length - 1, (i, j, out) => { const p = side(i / N, wz(J[j][0]), J[j][1]); return out.set(p[0], p[1], J[j][0]); },
      { flip: true, uv: (u, v) => [u * 0.86 + z0, lerp(...BAND.hull, v)], wear: (i, j) => (d && (j < 2 || j > 2) ? 0.9 : 0) });
  }
  // habitacle
  K.mat(...P.inner).grid(d > 1 ? 24 : 10, d > 1 ? 3 : 1, (i, j, out) => { const m = d > 1 ? 3 : 1, u = i / (d > 1 ? 24 : 10), z = lerp(zA + 0.02, zB - 0.01, j / m), p = side(u, wz(z), 0.085); return out.set(p[0], Math.max(p[1], -0.44), z); },
    { uv: (u, v) => [v * 0.5, lerp(...BAND.hull, u)], shade: (i) => { const u = i / (d > 1 ? 24 : 10); return 0.35 + 0.65 * Math.pow(Math.abs(u * 2 - 1), 2); } });
  K.mat(...P.inner).push().move(0, 0.08, zA + 0.01).grid(8, 2, (i, j, o) => o.set((i / 4 - 1) * W * 0.95, (j / 2) * 0.66 - 0.52, 0), { flip: false, uv: (u, v) => [u * 0.4, lerp(...BAND.hull, v)], shade: () => 0.4 }).pop();
  // bourrelet de cuir sur le pourtour
  const rw = (z) => wz(z) * 0.95 - 0.04, loop = [];
  for (const [x, z] of [[rw(zA), zA + 0.1], [rw(0), 0], [rw(0.7), 0.7], [rw(1.1), 1.12]]) loop.push([x, RIM + 0.012, z]);
  const LL = [...loop.map((p) => p), ...loop.map((p) => [-p[0], p[1], p[2]]).reverse()];
  K.mat(...P.leather);
  if (d) { for (const s of [-1, 1]) K.tube(curve(loop.map((p) => [s * p[0], p[1], p[2]]), [0, 5, 8, 16][d]), (t) => 0.052 * Math.min(1, Math.sqrt(Math.min(t, 1 - t) * 24 + 0.02)), [0, 5, 6, 12][d], { band: 'leather', width: 1.25 }); } else K.tube([LL[0], LL[3]], 0.05, 4).tube([LL[4], LL[7]], 0.05, 4);

  // --- arrière : carénage d'appuie-tête, dérive, feu, petits propulseurs
  const tail = [[zB, 1, 0.50], [1.5, 0.97, 0.62], [1.78, 0.84, 0.44], [1.98, 0.62, 0.2]];
  K.mat(...P.paint1).grid(S, tail.length - 1, (i, j, out) => {
    const [z, k, top] = tail[j], w = W * 0.93 * k, q = sup(-(i / S) * 2 * PI, C.n * 0.9), y0 = lerp(0.02, -0.08, j / 3);
    const x = q[0] * w, y = q[1] > 0 ? y0 + q[1] * (top - y0) * (1 - 0.35 * Math.pow(Math.abs(q[0]), 3)) : y0 + q[1] * (C.bot * k * 0.98);
    return out.set(x, y, z);
  }, { closeU: true, flip: true, uv: (u, v) => [u, lerp(...BAND.hull, v)] });
  K.mat(...P.dark).push().move(0, -0.02, 1.985).box(W * 1.08, 0.36, 0.05, 0.02, 'vent').pop();
  K.mat(...P.dark).push().move(0, 0.2, zB + 0.01).grid(8, 1, (i, j, o) => { const a = (i / 8) * PI; return o.set(Math.cos(a) * W * 0.9, Math.sin(a) * 0.36 - (j ? 0 : 0.6), 0); }, { flip: true, shade: () => 0.5 }).pop();
  // appuie-tête et dossier du carénage
  K.mat(...P.paint2).push().move(0, 0.56, 1.46); if (d) K.push().scale(0.8, 0.8, 1.35).ball(0.3, [0, 8, 12, 24][d], [0, 4, 6, 10][d]).pop(); else K.box(0.44, 0.4, 0.7, 0.0, 'hull'); K.pop();
  for (const s of [-1, 1]) {
    K.push().move(s * (W * 0.62), -0.16, 1.9).mat(...P.burnt);
    K.lathe([[0.15, -0.35], [0.17, -0.1], [0.135, 0.16]], [6, 8, 12, 20][d], { band: 'metal' });
    K.mat(...P.heat).disc(0.128, 0.13, [6, 8, 12, 20][d], { band: 'plain' }).pop();
  }
  if (d) {
    K.mat(0xff1408, 0.3, 0, 0.45).push().move(0, 0.245, 1.99).box(0.5, 0.035, 0.03, 0.008, 'plain').pop();
    K.mat(0xf4efe2, 0.5).push().move(0, -0.33, 1.94).rot(-0.35, 0, 0).box(0.32, 0.26, 0.02, 0.005, 'plain').move(0, 0, 0.0115).cell(0.24, 0.24, 'num', P.number).pop();
    // arceau de sécurité
    const hw = W * 0.6;
    K.mat(...P.steel).tube(curve([[-hw, 0.36, 1.3], [-hw * 0.96, 0.72, 1.28], [-hw * 0.55, 1.0, 1.26], [0, 1.07, 1.25], [hw * 0.55, 1.0, 1.26], [hw * 0.96, 0.72, 1.28], [hw, 0.36, 1.3]], [0, 8, 12, 28][d]), 0.038, [0, 5, 6, 12][d]);
    for (const s of [-1, 1]) K.tube([[s * hw * 0.62, 0.97, 1.26], [s * hw * 0.5, 0.5, 1.72]], 0.026, 6);
  }
  const cap = look.cockpit === 'capsule';
  if (!bare) {
  K.push().move(0, cap ? 0.42 : 0.5, 1.28).mat(...P.paint2);
  if (cap || look.cockpit === 'wedge') {
    const F = { root: 0.75, tip: 0.34, span: 0.72, sweep: 0.42, thick: 0.08, n: d > 1 ? 4 : 1 };
    for (const s of cap ? [0] : [-1, 1]) {
      K.push().move(s * 0.46, s ? -0.22 : 0.16, 0).rot(0, 0, -s * 0.3).on(B.cab).fin(F, 0, d ? 0.64 : 1);
      if (d) K.on(cap ? B.rudder : B.cab).mat(...P.paint1).fin(F, 0.67, 1).mat(...P.paint2);
      K.pop();
    }
  } else if (d) {
    // cuve : gros échappements latéraux et plaques de flanc
    for (const s of [-1, 1]) {
      K.mat(...P.burnt).tube(curve([[s * W * 0.7, -0.2, 0.0], [s * W * 0.93, 0.0, 0.25], [s * W * 0.95, 0.1, 0.62], [s * W * 0.72, 0.22, 0.9]], d > 1 ? 14 : 5), 0.085, d > 1 ? 12 : 6);
      K.mat(...P.paint2).push().move(s * W * 1.02, -0.32, -0.95).box(0.07, 0.42, 1.1, 0.025, 'hull').pop();
    }
  }
  K.on(B.cab).pop();
  }
  // nacelles latérales : filtres et prises d'air (déposées sur un cockpit allégé)
  if (d && !bare) for (const s of [-1, 1]) {
    K.push().move(s * (W + 0.1), -0.2, 0.42).mat(...P.dark);
    K.lathe([[0.16, -0.62], [0.2, -0.56], [0.205, 0.3], [0.15, 0.62]], [0, 8, 12, 24][d], { band: 'metal', wear: [1, 0.4, 0, 0] });
    K.mat(0x070708, 0.9).disc(0.16, -0.6, 12, { back: true, band: 'plain' });
    K.mat(...P.paint2).lathe([[0.21, -0.32], [0.222, -0.3], [0.222, 0.05], [0.21, 0.07]], [0, 8, 12, 24][d], { band: 'hull' });
    if (d > 1) { K.mat(...P.steel); for (const a of [-0.35, 0, 0.35]) K.push().rot(0, 0, a).move(0, 0, -0.6).box(0.3, 0.014, 0.02, 0).pop(); }
    K.mat(...P.dark).push().move(-s * 0.12, 0.05, 0).box(0.18, 0.1, 0.5, 0.02, 'metal').pop();
    K.pop();
  }
  // répulseurs sous la coque
  K.mat(0x9fd8ff, 0.4, 0, 0.12);
  for (const z of d ? [-1.9, 0.35] : [0.35]) K.push().move(0, z < -1 ? -0.47 : -C.bot + 0.02, z).rot(PI / 2, 0, 0).disc(z < -1 ? 0.2 : 0.42, 0.012, [6, 10, 16, 24][d], { band: 'plain' }).mat(...P.dark).lathe([[z < -1 ? 0.2 : 0.42, 0.012], [z < -1 ? 0.24 : 0.47, 0.03], [z < -1 ? 0.27 : 0.5, -0.03]], [6, 10, 16, 24][d], { band: 'brushed' }).mat(0x9fd8ff, 0.4, 0, 0.12).pop();

  if (mod.cockpit > 0) cage(K, d, P, W);
  if (mod.hull) hullKit(K, C, d, P, W, mod.hull);
  if (d) seat(K, d, P);
  if (interior) dash(K, look, B, d, P, W);
  else if (d) { K.mat(...P.dark).push().move(0, 0.36, -0.42).box(W * 1.3, 0.34, 0.3, 0.05, 'metal').pop(); }
}

// Cockpit renforcé : longerons de l'arceau au tableau de bord et plaques boulonnées sur les flancs.
function cage(K, d, P, W) {
  for (const s of [-1, 1]) {
    K.mat(...P.steel).tube(curve([[s * W * 0.5, 0.98, 1.26], [s * W * 0.92, 0.84, 0.9], [s * W * 1.02, 0.66, 0.2], [s * W * 0.95, RIM + 0.02, -0.55]], [2, 5, 8, 18][d]), 0.042, [4, 5, 6, 12][d]);
    for (const z of [-0.12, 0.62]) K.mat(...P.paint2).push().move(s * (W * 1.0 + 0.04), 0.2, z).box(0.09, 0.42, 0.66, d ? 0.03 : 0, 'hull').pop();
    if (d > 1) for (const z of [-0.4, 0.16, 0.36, 0.9]) for (const y of [0.05, 0.35]) K.push().move(s * (W + 0.085), y, z).rot(0, (s * PI) / 2, 0).mat(...P.steel).rod(0.024, 0, 0.018, 6).pop();
  }
}

// Coque renforcée : étrave blindée et patins. Coque allégée : flancs du nez percés de trous d'allègement.
function hullKit(K, C, d, P, W, k) {
  if (k > 0) {
    const [w, t, b] = C.nose(0.3), z = lerp(C.z0, -0.62, 0.3), h = t - b;
    for (const s of [-1, 1]) {
      K.mat(...P.paint2).push().move(s * (w + 0.03), (t + b) / 2, z + 0.35).rot(0, s * -0.2, 0).box(0.1, h * 0.8, 1.15, d ? 0.03 : 0, 'hull').pop();
      K.mat(...P.dark).push().move(s * 0.4, -C.bot - 0.07, 0.1).box(0.13, 0.13, 2.7, d ? 0.03 : 0, 'metal').pop();
      if (d > 1) for (const q of [-0.4, 0, 0.4]) K.push().move(s * (w + 0.09), (t + b) / 2 + h * 0.25, z + 0.35 + q).rot(0, (s * PI) / 2, 0).mat(...P.steel).rod(0.028, 0, 0.02, 6).pop();
    }
    const [w0, t0, b0] = C.nose(0.02);
    K.mat(...P.dark).push().move(0, (t0 + b0) / 2, C.z0 - 0.14).box(w0 * 2 + 0.34, t0 - b0 + 0.14, 0.2, d ? 0.05 : 0, 'metal').pop();
    K.mat(...P.steel).push().move(0, (t0 + b0) / 2, C.z0 - 0.25).box(w0 * 2 + 0.16, 0.07, 0.05, 0, 'brushed').pop();
  } else for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const u = 0.4 + i * 0.16, [w, t, b] = C.nose(u), r = 0.075 + i * 0.012;
    K.push().move(s * (w + 0.006), (t + b) / 2, lerp(C.z0, -0.62, u)).rot(0, (s * PI) / 2, 0);
    K.mat(0x08080a, 0.9).disc(r, 0, [6, 8, 12, 18][d], { band: 'plain' });
    if (d) K.mat(...P.steel).lathe([[r, -0.01], [r * 1.22, 0.012], [r * 1.3, -0.01]], [6, 8, 12, 18][d], { band: 'brushed' });
    K.pop();
  }
}

function seat(K, d, P) {
  const w = 0.27;
  K.mat(...P.leather);
  K.push().move(0, -0.24, 0.78).rot(-0.12, 0, 0).box(w * 2, 0.15, 0.56, 0.05, 'leather').pop();
  K.push().move(0, 0.2, 1.1).rot(-0.16, 0, 0);
  for (let k = 0; k < (d > 1 ? 4 : 1); k++) { const h = d > 1 ? 0.2 : 0.8; K.push().move(0, d > 1 ? -0.3 + k * 0.205 : 0, 0).box(w * 1.7, h - 0.012, 0.13, d > 1 ? 0.045 : 0.03, 'leather').pop(); }
  for (const s of [-1, 1]) K.push().move(s * w * 1.0, 0, -0.045).rot(0, s * 0.35, 0).box(0.09, 0.82, 0.17, 0.035, 'leather').pop();
  K.push().move(0, 0.5, -0.01).box(0.26, 0.16, 0.12, 0.045, 'leather').pop();
  K.pop();
  if (d > 1) for (const s of [-1, 1]) K.mat(...P.webbing).push().move(s * 0.13, 0.63, 1.12).box(0.05, 0.02, 0.22, 0.004, 'cloth').pop();
}

// Tableau de bord : l'écran (dessiné par le jeu) est au centre, à l'emplacement de dashAnchor.
export const DASH = { y: 0.47, z: -0.22, tilt: -0.45 };
function dash(K, look, B, d, P, W) {
  const hq = d > 2, S = hq ? 28 : 16;
  K.on(B.cab).push().move(0, DASH.y, DASH.z).rot(DASH.tilt, 0, 0);
  // caisson, cadre d'écran, casquette de cuir
  K.mat(...P.panel).push().move(0, -0.02, -0.075).box(1.42, 0.47, 0.13, 0.02, 'brushed').pop();
  K.mat(0x050506, 0.35).push().move(0, 0, -0.005).box(0.84, 0.372, 0.012, 0.0, 'plain').pop();
  K.mat(...P.dark);
  for (const s of [-1, 1]) { K.push().move(0, s * 0.193, 0.006).box(0.90, 0.026, 0.034, 0.008).pop(); K.push().move(s * 0.437, 0, 0.006).box(0.026, 0.40, 0.034, 0.008).pop(); }
  if (d > 1) for (const x of [-1, 1]) for (const y of [-1, 1]) K.push().move(x * 0.437, y * 0.193, 0.022).mat(...P.brass).rod(0.009, 0, 0.007, 8).pop();
  K.mat(...P.leather).push().move(0, 0.232, 0.03);
  K.grid(hq ? 28 : 14, 9, (i, j, o) => { const u = (i / (hq ? 28 : 14)) * 2 - 1, a = (j / 9) * 2 * PI - 0.5, r = 0.034 * Math.sqrt(1.0001 - Math.pow(Math.abs(u), 24)); return o.set(u * 0.70, Math.sin(a) * r - 0.05 * u * u + 0.018, -Math.cos(a) * r * 2.6 - 0.03 + 0.03 * u * u); }, { flip: true, uv: (u, v) => [u * 0.7, lerp(...BAND.leather, v)] });
  K.pop();
  // instruments ronds : lunettes en laiton, aiguilles (deux sont animées)
  const dial = (x, y, r, i, needle, ang) => {
    K.push().move(x, y, -0.004);
    K.mat(0xffffff, 0.35, 0, 0.018).cell(r * 1.92, r * 1.92, 'dial', i);
    K.mat(...P.brass).lathe([[r * 1.16, -0.008], [r * 1.12, 0.014], [r * 1.0, 0.018], [r * 0.94, 0.002]], S, { band: 'brushed', wear: [0, 0.4, 0.6, 0] });
    K.mat(0xff5a1c, 0.4, 0, 0.10);
    const bone = needle ?? B.cab;
    K.on(bone).push().rot(0, 0, ang).move(0, 0, 0.006).box(0.006, r * 0.98, 0.003, 0, 'plain', { taper: (p) => { p.y += r * 0.36; if (p.y > r * 0.5) p.x *= 0.35; } }).pop().on(B.cab);
    K.mat(...P.dark).rod(0.010, 0, 0.012, 10);
    K.pop();
  };
  dial(-0.565, 0.10, 0.088, 0, B.needle0, 0); dial(0.565, 0.10, 0.088, 1, B.needle1, 0);
  dial(-0.645, -0.075, 0.052, 2, null, 0.6); dial(-0.52, -0.075, 0.052, 3, null, -0.7);
  dial(0.52, -0.075, 0.052, 5, null, 0.2); dial(0.645, -0.075, 0.052, 7, null, -0.3);
  // interrupteurs à bascule, voyants, étiquettes
  for (let k = 0; k < 9; k++) {
    const x = (k - 4) * 0.082;
    K.push().move(x, -0.222, 0).mat(...P.steel).rod(0.013, -0.01, 0.006, 8).rot(k % 3 === 1 ? 0.55 : -0.55, 0, 0).rod(0.0052, 0, 0.034, 6).pop();
  }
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    K.push().move(s * (0.49 + k * 0.075), -0.165, 0).mat(...P.dark).lathe([[0.020, -0.008], [0.019, 0.007], [0.013, 0.007]], 12, { band: 'brushed' });
    K.mat([0x38ff6a, 0xffb020, 0xff3018][k], 0.25, 0, s < 0 && k === 0 ? 0.3 : 0.05).push().move(0, 0, 0.002).ball(0.0135, 10, 4, { a0: 0, a1: PI / 2 }).pop().pop();
  }
  K.mat(0xffffff, 0.5); K.push().move(-0.56, -0.205, 0.0).cell(0.17, 0.032, 'tag', 4).pop().push().move(0.56, -0.205, 0.0).cell(0.17, 0.032, 'tag', 6).pop();
  K.pop();
  // jambes du tableau, faisceaux de câbles, plancher, pédales
  for (const s of [-1, 1]) {
    K.mat(...P.dark).push().move(s * 0.55, 0.05, -0.38).rot(-0.2, 0, 0).box(0.07, 0.7, 0.09, 0.015, 'metal').pop();
    if (d > 1) for (let k = 0; k < (hq ? 4 : 2); k++) K.mat(...(k % 2 ? P.hose : P.copper)).tube(curve([[s * (0.5 - k * 0.09), 0.28, -0.36], [s * (0.46 - k * 0.09), 0.02, -0.28 + k * 0.03], [s * (0.6 - k * 0.05), -0.22, -0.3], [s * 0.62, -0.38, -0.1 + k * 0.05]], hq ? 14 : 7), 0.011 + 0.004 * (k % 2), hq ? 8 : 5, { band: k % 2 ? 'ribs' : 'plain' });
    K.mat(...P.steel).push().move(s * 0.2, -0.3, -0.42).rot(-0.75, 0, 0).box(0.17, 0.02, 0.22, 0.006, 'vent').pop();
    K.push().move(s * 0.2, -0.38, -0.36).rot(0.4, 0, 0).box(0.03, 0.2, 0.03, 0.005).pop();
  }
  K.mat(...P.steel).push().move(0, -0.425, 0.1).box(0.9, 0.02, 1.3, 0.005, 'metal').pop();
  // consoles latérales et leviers de poussée
  for (const s of [-1, 1]) {
    const x = s * RIG.lever.x;
    K.on(B.cab).mat(...P.panel).push().move(s * 0.6, -0.13, 0.42).box(0.32, 0.26, 1.0, 0.03, 'brushed').pop();
    K.mat(...P.dark).push().move(x, 0.004, 0.27).box(0.10, 0.016, 0.34, 0.006, 'brushed').pop();
    K.mat(0x030303, 0.9).push().move(x, 0.0135, 0.27).box(0.022, 0.002, 0.3, 0, 'plain').pop();
    K.mat(0xffffff, 0.5).push().move(x, 0.0035, 0.485).rot(-PI / 2, 0, 0).cell(0.15, 0.028, 'tag', s < 0 ? 0 : 0).pop();
    for (let k = 0; k < 4; k++) { K.push().move(s * 0.655, 0.0, 0.12 + k * 0.11).rot(-PI / 2, 0, 0).mat(...P.dark).rod(0.021, 0, 0.022, hq ? 14 : 8).mat(...(k === 0 ? P.red : P.steel)).rod(0.015, 0.02, 0.034, hq ? 14 : 8).pop(); }
    K.on(s < 0 ? B.leverL : B.leverR).push().move(x, 0, RIG.lever.z);
    K.push().rot(-PI / 2, 0, 0).mat(...P.steel).rod(0.013, -0.04, 0.2, hq ? 12 : 8).mat(...P.grip).lathe([[0.017, 0.2], [0.026, 0.215], [0.024, 0.25], [0.028, 0.29], [0.024, 0.33], [0.029, 0.375], [0.02, 0.395], [0, 0.4]], hq ? 16 : 10, { band: 'leather' }).mat(...P.red).rod(0.010, 0.395, 0.408, 10).pop();
    K.pop();
  }
  // extincteur, étiquettes de danger
  K.on(B.cab);
  if (d > 1) {
    K.push().move(0.7, -0.05, 0.98).rot(-PI / 2, 0, 0).mat(...P.red).lathe([[0.055, -0.2], [0.06, -0.19], [0.06, 0.1], [0.025, 0.15]], 16, { band: 'plain' }).mat(...P.steel).rod(0.022, 0.15, 0.2, 10).pop();
    K.mat(0xffffff, 0.55).push().move(-0.755, 0.22, 0.32).rot(0, PI / 2, 0).cell(0.26, 0.049, 'tag', 5).pop();
    K.push().move(0.755, 0.22, 0.32).rot(0, -PI / 2, 0).cell(0.26, 0.049, 'tag', 3).pop();
  }
}

// Câbles d'attelage : une extrémité suit le réacteur, l'autre la nacelle ; le milieu suit un os à ressort (flèche, vibration).
export function buildCables(K, look, B, d, P, E) {
  const zN = E.cockpitZ + noseZ(look) + 0.22, zE = E.engineZ + look.len * 0.40, yN = -0.2;
  const m = [4, 7, 10, 22][d];
  for (const s of [-1, 1]) {
    const k = s < 0 ? 0 : 1, x0 = (s * look.spacing) / 2, w = (p) => {
      const u = clamp((p.z - zE) / (zN - zE), 0, 1), mid = 4 * u * (1 - u) * 0.75;
      return [[B.eng[k], (1 - u) * (1 - mid)], [B.cab, u * (1 - mid)], [B.cable[k], mid]];
    };
    for (const [dy, r, mt, sag, xo] of [[0.32, 0.034, P.hose, 0.2, -0.32], [-0.3, 0.034, P.hose, 0.32, -0.32], [0.02, 0.018, P.copper, 0.1, -0.42]]) {
      if (!d && r < 0.02) continue;
      const a = v3(x0 - s * -xo * look.rad, E.engineY + dy * look.rad, zE), b = v3(s * (0.36 + dy * 0.1), yN + dy * 0.06, zN), pts = [];
      for (let i = 0; i <= m; i++) { const u = i / m, p = a.clone().lerp(b, u); p.y -= sag * 4 * u * (1 - u); pts.push(p); }
      K.on(0, w).mat(...mt).tube(pts, d ? r : r * 1.5, [3, 3, 5, 8][d], { band: mt === P.hose ? 'ribs' : 'brushed' });
      if (d > 1) for (const [p, q, bone] of [[pts[0], pts[1], B.eng[k]], [pts[m], pts[m - 1], B.cab]]) K.on(bone).mat(...P.steel).push().aim(p, q).rod(r * 1.7, -0.06, 0.16, 10).pop();
    }
  }
}

// ------------------------------------------------------------------ pilote
// Coude d'un bras à deux os (cinématique inverse analytique) : S épaule, W poignet, pole = côté du coude.
const _d = v3(), _pl = v3();
export function solveElbow(S, W, pole, la, lb, out) {
  _d.subVectors(W, S);
  const len = clamp(_d.length(), 0.05, (la + lb) * 0.999);
  _d.normalize();
  const a = clamp((la * la - lb * lb + len * len) / (2 * len), -la, la), h = Math.sqrt(Math.max(0, la * la - a * a));
  _pl.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  return out.copy(S).addScaledVector(_d, a).addScaledVector(_pl, h);
}
export const POLE = (s) => v3(s * 0.75, -0.8, 0.35);
export const wristRest = (s) => v3(s * RIG.lever.x, RIG.grip + 0.0, RIG.lever.z + 0.085);

// what : 'body' (tout), 'hands' (avant-bras, gants et jambes : corps vu de l'intérieur)
export function buildPilot(K, look, B, d, P, what) {
  const hq = d > 2, S = [6, 6, 10, 18][d], body = what === 'body', hands = what === 'hands';
  for (const s of [-1, 1]) {
    const k = s < 0 ? 0 : 1, sh = v3(s * RIG.shoulder.x, RIG.shoulder.y, RIG.shoulder.z), wr = wristRest(s);
    const el = solveElbow(sh, wr, POLE(s), RIG.upper, RIG.fore, v3());
    const dir = wr.clone().sub(sh).normalize();
    const w = (p) => {
      const q = clamp(dir.dot(v3().subVectors(p, el)) / 0.12 + 0.5, 0, 1), c = clamp(1 - p.distanceTo(sh) / 0.1, 0, 1) * 0.6;
      return [[B.upper[k], (1 - q) * (1 - c)], [B.fore[k], q], [B.chest, (1 - q) * c]];
    };
    K.on(0, w).mat(...P.suit);
    // manche plissée
    const m = [2, 4, 7, 14][d], pts = [];
    if (!hands) for (let i = 0; i <= m; i++) pts.push(sh.clone().lerp(el, i / m));
    for (let i = hands ? 0 : 1; i <= m; i++) pts.push(el.clone().lerp(wr, (i / m) * 0.93));
    K.tube(pts, (t) => (hands ? lerp(0.058, 0.043, t) : lerp(0.078, 0.043, Math.pow(t, 0.8))) + (d > 1 ? 0.0035 * Math.sin(t * 60) : 0), S, { band: 'cloth' });
    if (d) {
      K.on(B.fore[k]).push().aim(el, wr); // poignet de gant, bande, brassard
      K.mat(...P.glove).lathe([[0.045, 0.2], [0.056, 0.205], [0.052, 0.26], [0.04, 0.30]], S, { band: 'leather' });
      if (d > 1) K.mat(...P.steel).push().move(0, 0.052, 0.235).box(0.03, 0.012, 0.022, 0.003).pop();
      K.pop();
      hand(K, B.hand[k], s, d, P);
    } else K.on(B.hand[k]).mat(...P.glove).push().move(wr.x, wr.y, wr.z - 0.06).box(0.09, 0.1, 0.1, 0.0, 'leather').pop();
    // jambe : cuisse, genou, tibia, botte (statiques, sur les pédales)
    if (d) {
      K.on(B.cab).mat(...P.suit).tube(curve([[s * 0.11, -0.1, 0.84], [s * 0.17, -0.02, 0.55], [s * 0.2, 0.06, 0.24], [s * 0.2, 0.02, 0.12], [s * 0.2, -0.16, -0.04], [s * 0.2, -0.27, -0.16]], hq ? 20 : 10), (t) => lerp(0.095, 0.055, t) + (d > 1 ? 0.004 * Math.sin(t * 50) : 0), S, { band: 'cloth' });
      K.mat(...P.dark).push().move(s * 0.2, 0.085, 0.17).rot(-0.75, 0, 0).scale(1, 0.55, 1.2).ball(0.082, S, 6).pop();
      K.mat(...P.glove).push().move(s * 0.2, -0.3, -0.24).rot(0.7, 0, 0).box(0.105, 0.1, 0.27, 0.035, 'leather').pop();
    }
  }
  if (!body) return;
  // torse : sections elliptiques, blouson, harnais
  const secs = [[-0.2, 0.155, 0.125, 0.86], [-0.06, 0.165, 0.13, 0.85], [0.1, 0.17, 0.125, 0.83], [0.26, 0.195, 0.135, 0.8], [0.38, 0.205, 0.125, 0.78], [0.45, 0.17, 0.105, 0.775], [0.5, 0.095, 0.085, 0.77], [0.55, 0.075, 0.075, 0.765]];
  K.on(0, (p) => { const c = clamp((p.y + 0.12) / 0.2, 0, 1); return [[B.cab, 1 - c], [B.chest, c]]; }).mat(...P.suit);
  K.grid(S + 4, secs.length - 1, (i, j, o) => { const a = -(i / (S + 4)) * 2 * PI, [y, rx, rz, z] = secs[j], q = sup(a, 2.5), f = d > 1 ? 0.004 * Math.sin(i * 2.6 + j * 2) : 0; return o.set(q[0] * (rx + f), y, z + q[1] * (rz + f)); }, { closeU: true, uv: (u, v) => [u * 0.4, lerp(...BAND.cloth, v)] });
  K.on(B.chest);
  if (d) {
    for (const s of [-1, 1]) {
      K.mat(...P.webbing).tube(curve([[s * 0.09, 0.47, 0.90], [s * 0.115, 0.515, 0.76], [s * 0.115, 0.36, 0.638], [s * 0.05, 0.16, 0.682]], hq ? 14 : 7), 0.009, hq ? 8 : 6, { band: 'cloth', width: 2.8 });
      K.mat(...P.suit2).push().move(s * 0.2, 0.425, 0.775).scale(1, 0.6, 1).ball(0.092, S, 6).pop();
    }
    K.mat(...P.steel).push().move(0, 0.14, 0.695).box(0.075, 0.075, 0.02, 0.008).pop();
    K.mat(...P.suit2).push().move(0, 0.515, 0.765).rot(-PI / 2, 0, 0).lathe([[0.1, -0.03], [0.118, 0.0], [0.105, 0.04], [0.085, 0.03]], S, { band: 'cloth' }).pop();
  }
  head(K, B, d, P, S);
  if (!d) return;
  // écharpe : ruban double face porté par la chaîne d'os (tissu verlet)
  const n = RIG.scarfN, nv = hq ? n * 3 : n * 2, st = RIG.scarfStep, o = RIG.scarf;
  const w = (p) => { const t = clamp((p.z - o.z) / st, 0, n - 1), i = Math.min(n - 2, Math.floor(t)), f = t - i; return [[B.scarf[i], 1 - f], [B.scarf[i + 1], f]]; };
  K.on(0, w).mat(...P.scarf);
  for (const f of [false, true]) K.grid(4, nv, (i, j, q) => { const u = i / 4 - 0.5, v = j / nv; return q.set(o.x + u * lerp(0.09, 0.2, Math.min(1, v * 3)), o.y + 0.016 * Math.sin(u * 9 + v * 6) + (f ? -0.002 : 0.002), o.z + v * (n - 1) * st); }, { flip: !f, uv: (a, b) => [b * 0.3, lerp(...BAND.cloth, a)] });
  K.on(B.head).push().move(0, 0.585, 0.765).rot(-PI / 2, 0, 0).lathe([[0.085, -0.05], [0.115, -0.02], [0.112, 0.02], [0.08, 0.045]], S, { band: 'cloth' }).pop();
}

function hand(K, bone, s, d, P) {
  const hq = d > 2, gx = s * RIG.lever.x, gy = RIG.grip, gz = RIG.lever.z;
  K.on(bone).push().move(gx, gy, gz).scale(s, 1, 1); // +x : extérieur
  K.mat(...P.glove);
  // dos de la main et paume, à l'extérieur et en arrière de la poignée
  K.push().move(0.03, 0.005, 0.05).rot(0, 0.5, 0).scale(0.5, 1.02, 1).ball(0.056, hq ? 14 : 8, hq ? 8 : 5, { band: 'leather' }).pop();
  if (d < 2) { K.push().move(0.012, 0, -0.01).box(0.075, 0.085, 0.075, 0.02, 'leather').pop().pop(); return; }
  for (let f = 0; f < 4; f++) {                           // doigts enroulés autour de la poignée
    const y = 0.036 - f * 0.024, R = 0.040 - (f === 3 ? 0.004 : 0), pts = [];
    for (let k = 0; k <= (hq ? 9 : 5); k++) { const a = lerp(0.9, -2.9, k / (hq ? 9 : 5)); pts.push([Math.cos(a) * R + 0.002, y - 0.004 * k / 9, Math.sin(a) * R]); }
    K.mat(...P.glove).tube(pts, (t) => 0.0125 - 0.003 * t + (hq ? 0.0009 * Math.sin(t * 40) : 0), hq ? 8 : 5, { band: 'leather' });
    const e = pts[pts.length - 1]; K.push().move(...e).ball(0.0098, 6, 4, { band: 'leather' }).pop();
    if (hq) { const c = pts[2]; K.mat(...P.suit2).push().move(c[0] * 1.22, c[1], c[2] * 1.22).ball(0.0085, 8, 4, { band: 'leather' }).pop(); }
  }
  K.mat(...P.glove).tube([[0.0, 0.03, 0.058], [-0.028, 0.055, 0.038], [-0.037, 0.072, 0.008], [-0.028, 0.078, -0.018]], (t) => 0.0155 - 0.004 * t, hq ? 8 : 5, { band: 'leather' });
  K.push().move(-0.028, 0.078, -0.018).ball(0.0112, 6, 4, { band: 'leather' }).pop();
  K.pop();
}

function head(K, B, d, P, S) {
  const c = v3(0, 0.76, 0.715);
  K.on(B.head);
  if (!d) { K.mat(...P.helmet).push().move(c.x, c.y, c.z).ball(0.15, 7, 4).pop(); return; }
  // visage : seul le bas dépasse du casque, des lunettes et du foulard
  K.mat(...P.skin).push().move(0, c.y - 0.035, c.z - 0.02).scale(0.86, 1.12, 1).ball(0.108, S, 8, { band: 'plain' }).pop();
  if (d > 1) { K.push().move(0, c.y - 0.055, c.z - 0.132).scale(0.8, 1, 1).ball(0.02, 8, 5).pop(); K.mat(...P.scarf).push().move(0, c.y - 0.088, c.z - 0.045).scale(0.97, 0.84, 1.1).ball(0.1, S, 7, { band: 'leather' }).pop(); }
  // casque : calotte, bourrelet, couvre-oreilles, écouteurs
  K.mat(...P.helmet).push().move(c.x, c.y + 0.012, c.z + 0.012).grid(S + 4, 8, (i, j, o) => {
    const a = -(i / (S + 4)) * 2 * PI, f = -Math.sin(a), v = j / 8, low = lerp(1.95, 1.42, clamp(f * 1.4 + 0.1, 0, 1)), t = v * low;   // découpe du visage (f = 1 vers l'avant)
    const r = 0.142; return o.set(Math.cos(a) * Math.sin(t) * r * 0.94, Math.cos(t) * r, Math.sin(a) * Math.sin(t) * r * 1.08);
  }, { closeU: true, flip: true, uv: (u, v) => [u * 0.3, lerp(...BAND.hull, v * 0.4 + 0.2)] }).pop();
  K.mat(...P.paint2).push().move(0, c.y + 0.012, c.z + 0.012).grid(2, 10, (i, j, o) => { const t = lerp(-1.25, 1.7, j / 10), x = (i - 1) * 0.026; return o.set(x, Math.cos(t) * 0.1455, Math.sin(t) * 0.1455 * 1.08); }, { flip: true, uv: (u, v) => [v * 0.1, lerp(...BAND.plain, u)] }).pop();
  for (const s of [-1, 1]) K.mat(...P.dark).push().move(s * 0.125, c.y - 0.02, c.z + 0.012).rot(0, (s * PI) / 2, 0).lathe([[0.052, -0.015], [0.05, 0.022], [0.03, 0.028], [0, 0.028]], d > 1 ? 16 : 8, { band: 'leather' }).pop();
  // lunettes : sangle, monture, deux verres réfléchissants
  K.mat(...P.dark).push().move(0, c.y + 0.012, c.z + 0.012).rot(-PI / 2, 0, 0).lathe([[0.146, -0.016], [0.1505, -0.012], [0.1505, 0.012], [0.146, 0.016]], S + 4, { band: 'cloth', shape: (a) => [Math.cos(a) * 0.95, Math.sin(a) * 1.08] }).pop();
  for (const s of [-1, 1]) {
    K.push().move(s * 0.047, c.y + 0.004, c.z - 0.135).rot(0, PI - s * 0.32, 0);
    K.mat(...P.brass).lathe([[0.046, -0.03], [0.05, 0.006], [0.044, 0.016], [0.037, 0.010]], d > 1 ? 18 : 8, { band: 'brushed' });
    K.mat(...P.lens).push().scale(1, 1, 0.35).ball(0.039, d > 1 ? 16 : 8, 5, { a0: 0, a1: PI / 2 }).pop();
    K.pop();
  }
}
