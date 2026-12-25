// Géométrie des tunnels et souterrains : paroi intérieure (roche, glace, lave, cristal, bois, métal...),
// luminaires qui éclairent réellement la paroi et la chaussée dans l'éclairage précalculé, nervures pour les
// tunnels artificiels, colline ou bâtiment qui recouvre le tunnel, portails aux deux entrées.
import * as THREE from 'three';
import { facadeMaterial } from './materials.js';
import { sweepTube, matParams, lift } from './track.js';
import { Part } from './trackMesh.js';
import { clamp, noise1, noise2 } from './util.js';

const darken = (c, f) => new THREE.Color(c).multiplyScalar(f).getHex();

export function tunnelStyle(theme) {
  const t = theme.tunnel || {};
  const city = !!theme.elevated || theme.wallStyle === 'city';
  const min = t.smooth ?? city ? 0.1 : 0.05;
  return {
    strata: (t.strata || theme.strata.map((c) => darken(c, 0.55))).map((c) => lift(c, min)),
    top: t.top ?? darken(theme.plateau, 0.5),
    bandH: t.bandH ?? 3,
    glow: t.glow || null,
    emissive: t.emissive ?? 0x000000,
    light: t.light ?? 0xffe2a8,
    smooth: t.smooth ?? city,
    ribs: t.ribs ?? (t.smooth || city ? 0x9aa0aa : null),
    shell: t.shell || (city ? 'city' : 'rock'),
    shellStrata: t.shellStrata || null,
    shellTop: t.shellTop ?? theme.plateau,
    spacing: t.spacing ?? 9,
  };
}

// Profil intérieur (de gauche à droite en passant par la voûte), en coordonnées locales [latéral, hauteur].
const SIDE = 4, VAULT = 17;                 // points par piédroit et sur la voûte
const INNER = SIDE * 2 + VAULT - 1;         // nombre de points du profil
export function innerProfile(e, h, smooth, s, seed = 0) {
  const Hw = Math.min(7, h * 0.5);
  const pts = [];
  for (let k = 0; k < SIDE; k++) pts.push([-e, -0.5 + (Hw + 0.5) * (k / SIDE)]);
  for (let a = 0; a < VAULT; a++) {
    const ang = Math.PI - (a / (VAULT - 1)) * Math.PI;
    pts.push([Math.cos(ang) * e, Hw + Math.sin(ang) * (h - Hw)]);
  }
  for (let k = SIDE - 1; k > 0; k--) pts.push([e, -0.5 + (Hw + 0.5) * (k / SIDE)]);
  pts[pts.length - 1][1] = -0.5;
  if (!smooth) {
    // paroi rocheuse : bosses vers l'extérieur uniquement (la zone de pilotage reste dégagée)
    const cy = Hw * 0.5, rib = Math.max(0, 1 - Math.abs(noise1(s / 14 + seed)) * 3);
    for (let j = 1; j < pts.length - 1; j++) {
      const [x, y] = pts[j], dx = x, dy = y - cy, l = Math.hypot(dx, dy) || 1, a = j * 0.42;
      const amt = 0.85 * (1 + noise2(s / 7 + seed, a)) + 0.4 * (1 + noise2(s / 2.6 + seed, a * 2.7)) + 1.1 * rib;
      pts[j] = [x + (dx / l) * amt, y + (dy / l) * amt];
    }
  }
  return pts;
}

// Enveloppe extérieure. Bâtiment : arêtes franches (colonnes doublées) ; colline : relief de roche érodée.
function outerProfile(e, h, kind, s, floorRel) {
  if (kind === 'city' || kind === 'box') {
    const W = e + 22, top = h + 26;
    return [[-W, floorRel], [-W, top * 0.5], [-W, top - 0.6], [-W + 0.6, top], [-W + 0.6, top], [0, top], [W - 0.6, top], [W - 0.6, top], [W, top - 0.6], [W, top * 0.5], [W, floorRel]];
  }
  const X = [1, 0.86, 0.72, 0.58, 0.44, 0.3, 0.16, 0], out = [];
  for (let j = 0; j < 15; j++) {
    const k = j < 8 ? j : 14 - j, sd = j < 7 ? -1 : 1, u = X[k];
    const x = sd * u * (e + 70);
    const dome = Math.pow(1 - u * u, 0.75) * (h + 15) - 7;
    const ter = 2.6 * noise1(dome * 0.22 + noise1(s / 60 + j) * 1.5);
    const y = k === 0 ? -7 : Math.max(dome + 3.4 * noise2(s / 33 + j * 0.8, j * 0.7) + 1.4 * noise2(s / 9, j * 1.9) + ter, Math.abs(x) < e + 6 ? h + 3.6 : -7);
    out.push([x, y]);
  }
  return out;
}

const CREASE_BOX = new Set([3, 6]);

export function buildSections(track) {
  if (!track.tunnels.length) return;
  const th = track.theme, st = tunnelStyle(th), N = track.N, el = th.elevated;
  const lm = { lightmap: true }, layers = track.layers;
  const inner = track.parts.tunnels = track.makePart('tunnels', st.strata, st.top, st.bandH, st.glow, layers.tunnel || (st.smooth ? 'metalPainted' : layers.cliff));
  if (st.emissive) { // lueur propre de la paroi (glace, lagon)
    const own = new THREE.Color(st.emissive).multiplyScalar(0.4); // discrète : l'essentiel vient des luminaires
    inner.material.emissive.copy(own);
    inner.bake.emissive = own.getHex();
  }
  // l'enveloppe se voit aussi de l'intérieur de ses bords (dos des portails) : double face
  const ds = { side: THREE.DoubleSide, ...lm };
  let shell;
  if (st.shell === 'city' && th.facade) shell = new Part('shells', facadeMaterial(th.facade, matParams(ds)), { bake: { kind: 'facade', facade: th.facade, double: true } });
  else {
    const strata = st.shell === 'box' && st.shellStrata ? st.shellStrata : th.strata, box = st.shell === 'box' && st.shellStrata;
    shell = track.makePart('shells', strata, box ? st.shellTop : th.plateau, box ? 3 : th.bandH || 7.5, box ? null : th.glow, box ? 'metalRusty' : layers.cliff);
    shell.material.side = THREE.DoubleSide;
    shell.bake.double = true;
  }
  track.parts.shells = shell;
  const struct = track.parts.struct;
  const lightCol = new THREE.Color(st.light), ribCol = new THREE.Color(st.ribs || 0x2a2a2e), frameCol = ribCol.clone().multiplyScalar(0.8);
  const lens = track.parts.lamps = new Part('lamps', new THREE.MeshBasicMaterial({ color: lightCol.clone().multiplyScalar(2.4) }), { bake: { kind: 'skip' } });

  track.tunnels.forEach((Tn, ti) => {
    const seed = ti * 17.3, h = Tn.h, n = (Tn.i1 - Tn.i0 + N) % N;
    const run = { start: Tn.i0, n, loop: false };
    const box = st.shell === 'city' || st.shell === 'box';
    const floorRel = (i) => (el && st.shell === 'city' ? (el.blockBottom ?? el.floorY - track.py[i]) : -7);
    const sweep = (part, PER, C, profile, ds, across, opts) => {
      const S = track.splitRun(run, PER), R = S.rows + 1, pos = new Float32Array(R * C * 3), f = {};
      const acc = new Float64Array(C);
      for (let r = 0, o = 0; r < R; r++) {
        track.frameAt(Tn.i0 + r / PER, f);
        const prof = profile(f, ((Tn.i0 + r / PER) * track.step), r);
        for (let c = 0; c < C; c++) {
          const [l, y] = prof[c];
          pos[o++] = f.x + f.rx * l; pos[o++] = f.y + y; pos[o++] = f.z + f.rz * l;
          if (c) acc[c] += Math.hypot(l - prof[c - 1][0], y - prof[c - 1][1]);
        }
      }
      for (let c = 1; c < C; c++) acc[c] += acc[c - 1];
      part.grid({ R, C, pos, bounds: S.bounds, segs: track.atlas.strip(S.lens, ds, across), lv: Array.from(acc, (v) => v / acc[C - 1]), chunkOf: S.key, ...opts });
    };
    const evens = (m, C) => Array.from({ length: C }, (_, c) => c).filter((c) => c % m === 0 || c === C - 1);
    // aux deux bouts, la paroi rejoint le cadre lisse du portail
    const PER = st.smooth ? 1 : 2, rows = n * PER;
    sweep(inner, PER, INNER, (f, s, r) => {
      const k = Math.min(1, Math.min(r, rows - r) / (3 * PER)), a = innerProfile(f.e + 0.6, h, true, 0);
      if (st.smooth || k === 0) return a;
      const b = innerProfile(f.e + 0.6, h, false, s, seed);
      return k === 1 ? b : a.map(([x, y], j) => [x + (b[j][0] - x) * k, y + (b[j][1] - y) * k]);
    }, 0.9, 64, { lods: [{ dr: 2, cols: evens(2, INNER) }, { dr: 6, cols: evens(4, INNER) }] });
    const C = box ? 11 : 15;
    sweep(shell, 1, C, (f, s) => outerProfile(f.e + 0.6, h, st.shell, s, floorRel(f.i)), 3, 40,
      { flip: true, crease: box ? CREASE_BOX : null, lods: [{ dr: 2, cols: evens(1, C) }, { dr: 8, cols: box ? evens(1, C) : evens(2, C) }] });

    // portails : façade percée + cadre en saillie autour de l'ouverture
    for (const [i, dir] of [[Tn.i0, 1], [Tn.i1, -1]]) {
      const e = track.width[i] / 2 + 0.6, out = outerProfile(e, h, st.shell, i * track.step, floorRel(i)), inn = innerProfile(e, h, true, 0);
      const shape = new THREE.Shape(out.map(([x, y]) => new THREE.Vector2(x, y)));
      shape.holes.push(new THREE.Path(inn.map(([x, y]) => new THREE.Vector2(x, y))));
      const g = new THREE.ShapeGeometry(shape);
      g.deleteAttribute('uv');
      const minX = out[0][0], maxX = out[out.length - 1][0], minY = -8, maxY = h + 27, p = g.attributes.position;
      const uv = Array.from({ length: p.count }, (_, k) => [(p.getX(k) - minX) / (maxX - minX), clamp((p.getY(k) - minY) / (maxY - minY), 0, 1)]);
      if (dir < 0) { for (let k = 0; k < g.index.count; k += 3) { const a = g.index.getX(k); g.index.setX(k, g.index.getX(k + 1)); g.index.setX(k + 1, a); } g.computeVertexNormals(); }
      const rc = track.atlas.rect(80, 32);
      shell.add(track.chunkAt(i), g.applyMatrix4(track.frameMatrix(i)), (k) => [rc.x + uv[k][0] * rc.n, rc.y + uv[k][1] * rc.across]);
      const path = innerProfile(e + 0.7, h + 0.7, true, 0).map(([x, y]) => new THREE.Vector3(x, y, dir * 0.4));
      path[0].y = path[path.length - 1].y = -1.5;
      if (st.smooth) track.addTube(tinted(struct, frameCol), i, sweepTube(path, path.map(() => 0.95), 8, 0, 1), { texel: 1, lods: false });
      else track.addTube(shell, i, sweepTube(path, path.map((q, k) => 1.5 + 0.5 * noise1(k * 0.9 + seed + i)), 12, 0.3, seed + i, { flat: 1.4, ledge: 0.3 }), { texel: 1 });
    }

    // luminaires (boîtier biseauté + verre) et nervures
    const lstep = Math.max(1, Math.round(st.spacing / track.step));
    const Hw = Math.min(7, h * 0.5), y0 = Hw * 0.8, pw = st.smooth ? 1.5 : 1;
    for (let k = 1; k < n; k += lstep) {
      const i = (Tn.i0 + k) % N, e = track.width[i] / 2 + 0.6, key = track.chunkAt(i), uv = track.roadTexel(i, 0);
      const fix = (lat, y, nr, nu, w, len, power) => {
        // repère : axe long = piste, normale (nr, nu) ; le boîtier est un tronc de pyramide
        const m = track.frameMatrix(i, lat, y);
        if (!nu) m.multiply(new THREE.Matrix4().makeRotationZ((nr * Math.PI) / 2)); // fond vers la paroi
        const body = frustum(w + 0.3, len + 0.4, w + 0.12, len + 0.2, 0.22);
        paintGeo(body, frameCol);
        struct.add(key, body.applyMatrix4(m), () => uv, [null, null]);
        if (!st.smooth) { // la roche est en retrait : le luminaire tient au bout d'une potence
          const arm = new THREE.BoxGeometry(0.14, 3, 0.14).translate(0, 1.5, 0);
          paintGeo(arm, frameCol);
          struct.add(key, arm.applyMatrix4(m), () => uv, [null, null]);
        }
        const glass = frustum(w, len, w * 0.8, len * 0.96, 0.1);
        glass.translate(0, -0.22, 0);
        const cnt = Array.from(glass.index.array);
        lens.add(key, glass.applyMatrix4(m), () => [0, 0], [cnt, cnt]);
        // applique : verre bombé qui rayonne dans toutes les directions (halo sur la paroi) ; plafonnier : vers le bas
        track.addLamp(i, lat + nr * 0.9, y + (nu ? -0.45 : 0), nr, nu, len, w, lightCol, power, !nu);
      };
      fix(-(e - 0.02), y0, 1, 0, 0.36, 3.2, 17 * pw);
      fix(e - 0.02, y0, -1, 0, 0.36, 3.2, 17 * pw);
      if (((k - 1) / lstep) % 2 === 0) fix(0, h - 0.12, 0, -1, 1.3, 2.4, 22 * pw);
      if (st.ribs) {
        const path = innerProfile(e - 0.2, h - 0.2, true, 0).map(([x, y]) => new THREE.Vector3(x, y, 0));
        track.addTube(tinted(struct, ribCol), i, sweepTube(path, path.map(() => 0.34), 6, 0, 1), { share: { x: uv[0], y: uv[1], n: 0, across: 0 }, lods: false });
      }
    }
  });
}

// Tronc de pyramide ouvert en haut : base large en y = 0, face étroite en y = -d.
function frustum(w0, l0, w1, l1, d) {
  const p = [], id = [], q = (a, b, c, e) => { const n = p.length / 3; p.push(...a, ...b, ...c, ...e); id.push(n, n + 1, n + 2, n, n + 2, n + 3); };
  const A = [[-w0 / 2, 0, -l0 / 2], [w0 / 2, 0, -l0 / 2], [w0 / 2, 0, l0 / 2], [-w0 / 2, 0, l0 / 2]];
  const B = [[-w1 / 2, -d, -l1 / 2], [w1 / 2, -d, -l1 / 2], [w1 / 2, -d, l1 / 2], [-w1 / 2, -d, l1 / 2]];
  q(B[0], B[1], B[2], B[3]);
  for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; q(A[k], A[j], B[j], B[k]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(id);
  g.computeVertexNormals();
  return g;
}

function paintGeo(g, c) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
}

// Vue d'une Part qui peint tout ce qu'on y ajoute d'une couleur unie.
const tinted = (part, color) => ({ grid: (o) => part.grid({ ...o, color: (r, c, col) => col.copy(color) }) });
