// Circuit « spatial » : la piste est une bande posée sur une courbe 3D munie d'un repère complet (tangente T, droite R,
// haut U) et d'une courbure en travers (`curl`) : 0 = plate, > 0 = elle se referme en tube (on roule à l'intérieur),
// < 0 = elle s'enroule sur un cylindre (on roule à l'extérieur). Tout ce qui roule vit dans les coordonnées de la surface
// (s, lat, h) : lat est la distance mesurée sur la bande déroulée, h la hauteur au-dessus d'elle ; map() et pose() donnent
// la position dans le monde. La physique est dans drive.js, les obstacles mobiles dans movers.js.
import * as THREE from 'three';
import { Track, sweepTube, TEX_LEN, lathe, addPair, tint } from '../track.js';
import { Part } from '../trackMesh.js';
import { fingerprint } from '../gfx/bakeAtlas.js';
import { clamp, lerp, noise1 } from '../util.js';

const PI2 = Math.PI * 2;
const smoother = (t) => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
const COLS = 33;               // colonnes de la bande de roulage
const SECTORS = 12;            // secteurs d'un tube vitré : une bande de roulage sur deux est en verre
const RAMP = 60, LAND = 150;   // longueur du tremplin et de la réception d'un vol (m)
export const FLIGHT_G = 12;    // pesanteur apparente pendant un vol : les répulseurs portent encore un peu

export class SpatialTrack extends Track {
  // ---------------------------------------------------------------- tracé
  layout(def) {
    this.spatial = true;
    const cps = def.points, secs = def.sections || [];
    this.nCP = cps.length;
    this.curve = new THREE.CatmullRomCurve3(cps.map((p) => new THREE.Vector3(p[0], p[1], p[2])), true, 'centripetal');
    this.curve.arcLengthDivisions = 6000;
    const pts = this.insertShapes(this.rawPoints(cps), secs);
    this.resample(pts);
    this.frames(secs);
    this.profile(secs);

    const N = this.N;
    this.wallH = new Float32Array(N); this.tunnel = new Uint8Array(N); this.deck = new Uint8Array(N); this.embank = new Uint8Array(N);
    this.tunnels = []; this.bridges = []; this.flameZones = [];
    this.gap = new Uint8Array(N); this.jumpOf = new Int16Array(N).fill(-1); this.jumps = [];
    for (const S of secs) {
      if (S.type === 'gap') {
        const lip = this.indexAt(S.at), gapN = Math.round(S.len / this.step), id = this.jumps.length;
        for (let k = 1; k < gapN; k++) { this.gap[(lip + k) % N] = 1; this.jumpOf[(lip + k) % N] = id; }
        this.jumps.push({ lip, land: (lip + gapN) % N, gapN, vref: S.vref, fly: !!S.fly });
      } else if (S.type === 'flames') {
        const i0 = this.indexAt(S.from), i1 = this.indexAt(S.to);
        this.flameZones.push({ i0, i1, count: S.count || 6, kind: S.kind || 'side', color: S.color || null, n: (i1 - i0 + N) % N });
      }
    }
    this.hard = new Uint8Array(N).fill(1);
    this.gusts = secs.filter((S) => S.type === 'gust').map((S, k) => ({ i0: this.indexAt(S.from), i1: this.indexAt(S.to), force: S.force, period: S.period || 3.2, phase: k * 1.7 }));
    this.pads = (def.pads || []).map((p) => {
      const i = this.indexAt(p.at);
      return { i, s: i * this.step, lat: p.lat * this.width[i] / 2, half: p.half || 5, len: p.len || 18 };
    });
  }

  // Courbe de base échantillonnée tous les ~2 m : { p, t (indice de point de contrôle), w }.
  rawPoints(cps) {
    const L = this.curve.getLength(), M = Math.round(L / 2), out = [], n = this.nCP;
    this.rawStep = L / M;
    for (let k = 0; k < M; k++) {
      const u = this.curve.getUtoTmapping(k / M), tt = u * n, i = Math.floor(tt) % n, f = tt - Math.floor(tt);
      out.push({ p: this.curve.getPoint(u), t: tt, w: lerp(cps[i][3], cps[(i + 1) % n][3], f * f * (3 - 2 * f)), free: 0 });
    }
    return out;
  }

  // Vols (tremplin, arc balistique, réception) et loopings insérés dans la courbe de base.
  insertShapes(raw, secs) {
    const M = raw.length, ds = this.rawStep;
    const find = (at) => { let b = 0; raw.forEach((q, k) => { if (Math.abs(q.t - at) < Math.abs(raw[b].t - at)) b = k; }); return b; };
    const flat = (k) => { const a = raw[(k - 1 + M) % M].p, b = raw[(k + 1) % M].p, l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / l, (b.z - a.z) / l]; };
    for (const S of secs) if (S.type === 'gap') {
      const j = find(S.at), rho = S.rise ?? 0.3, drop = (FLIGHT_G * S.len * S.len) / (2 * S.vref * S.vref);
      const m = drop / (S.len + ((1 - rho) * RAMP) / 2), H = (m * RAMP) / 2, yl = H + m * S.len - drop, ml = m - (FLIGHT_G * S.len) / (S.vref * S.vref);
      for (let k = -Math.floor(RAMP / ds); k * ds < S.len + LAND; k++) {
        const d = k * ds, q = raw[(j + k + M) % M];
        if (d <= 0) q.dy = H * (1 + d / RAMP) ** 2;
        else if (d <= S.len) q.dy = H + m * d - (FLIGHT_G * d * d) / (2 * S.vref * S.vref);
        else { const u = (d - S.len) / LAND, u2 = u * u, u3 = u2 * u; q.dy = yl * (2 * u3 - 3 * u2 + 1) + ml * LAND * (u3 - 2 * u2 + u); }
      }
    }
    for (const q of raw) if (q.dy) q.p.y += q.dy;
    // looping : la piste s'écarte de shift / 2 avant, revient après, et monte en tire-bouchon entre les deux
    const loops = secs.filter((S) => S.type === 'loop').map((S) => ({ ...S, k: find(S.at), D: S.blend || 190 }));
    const off = new Float32Array(M);
    for (const Lp of loops) for (let k = -Math.floor(Lp.D / ds); k <= Lp.D / ds; k++) {
      off[(Lp.k + k + M) % M] += (k <= 0 ? -0.5 : 0.5) * Lp.shift * smoother(1 - Math.abs(k * ds) / Lp.D);
    }
    const base = raw.map((q, k) => { const [tx, tz] = flat(k); return new THREE.Vector3(q.p.x - tz * off[k], q.p.y, q.p.z + tx * off[k]); });
    const out = [];
    for (let k = 0; k < M; k++) {
      const q = raw[k];
      out.push({ ...q, p: base[k] });
      for (const Lp of loops) if (Lp.k === k) {
        const [tx, tz] = flat(k), R = Lp.radius, n = Math.round((PI2 * R) / 2);
        for (let a = 1; a < n; a++) {
          const f = (a / n) * PI2, x = R * Math.sin(f), y = R * (1 - Math.cos(f)), l = Lp.shift * smoother(a / n);
          out.push({ ...q, p: new THREE.Vector3(base[k].x + tx * x - tz * l, base[k].y + y, base[k].z + tz * x + tx * l), free: 1 });
        }
      }
    }
    return out;
  }

  // Pas constant (~3 m) sur toute la courbe, boucles comprises.
  resample(pts) {
    const M = pts.length;
    for (let pass = 0; pass < 6; pass++) {
      const old = pts.map((q) => q.p.clone());
      for (let k = 0; k < M; k++) pts[k].p.copy(old[k]).multiplyScalar(2).add(old[(k + 1) % M]).add(old[(k - 1 + M) % M]).multiplyScalar(0.25);
    }
    const acc = new Float64Array(M + 1);
    for (let k = 0; k < M; k++) acc[k + 1] = acc[k] + pts[k].p.distanceTo(pts[(k + 1) % M].p);
    const L = this.length = acc[M], N = this.N = Math.round(L / 3);
    this.step = L / N;
    for (const k of ['px', 'py', 'pz', 'tx', 'tz', 'rx', 'rz', 'Tx', 'Ty', 'Tz', 'Rx', 'Ry', 'Rz', 'Ux', 'Uy', 'Uz', 'width', 'curv', 'kn', 'curl', 'tParam']) this[k] = new Float32Array(N);
    this.free = new Uint8Array(N); this.closed = new Int8Array(N); this.morph = new Uint8Array(N);
    for (let i = 0, k = 0; i < N; i++) {
      const s = i * this.step;
      while (acc[k + 1] < s) k++;
      const a = pts[k], b = pts[(k + 1) % M], f = (s - acc[k]) / (acc[k + 1] - acc[k] || 1);
      this.px[i] = lerp(a.p.x, b.p.x, f); this.py[i] = lerp(a.p.y, b.p.y, f); this.pz[i] = lerp(a.p.z, b.p.z, f);
      this.tParam[i] = lerp(a.t, b.t < a.t ? b.t + this.nCP : b.t, f) % this.nCP;
      this.width[i] = lerp(a.w, b.w, f);
      this.free[i] = a.free || b.free ? 1 : 0;
    }
  }

  vec(k, i, o) { return o.set(this[k + 'x'][i], this[k + 'y'][i], this[k + 'z'][i]); }
  put(k, i, v) { this[k + 'x'][i] = v.x; this[k + 'y'][i] = v.y; this[k + 'z'][i] = v.z; }

  tangents() {
    const N = this.N, v = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      this.put('T', i, v.set(this.px[b] - this.px[a], this.py[b] - this.py[a], this.pz[b] - this.pz[a]).normalize());
    }
  }

  // Repère : horizontal par défaut, transporté parallèlement dans les loopings et les plongées (où « le haut » n'a plus de
  // sens), puis dévers automatique des virages, vrilles et murs.
  frames(secs) {
    const N = this.N, T = new THREE.Vector3(), R = new THREE.Vector3(), U = new THREE.Vector3(), q = new THREE.Vector3();
    this.tangents();
    const at = (S) => { const i0 = this.indexAt(S.from), i1 = this.indexAt(S.to); return [i0, (i1 - i0 + N) % N]; };
    for (const S of secs) if (S.type === 'dive') { const [i0, n] = at(S); for (let k = 0; k <= n; k++) this.free[(i0 + k) % N] = 1; }
    const level = (i, o) => { this.vec('T', i, T); return o.set(-T.z, 0, T.x).normalize(); };
    for (let i = 0; i < N; i++) if (!this.free[i]) this.put('R', i, level(i, R));
    for (let i = 0; i < N; i++) {
      if (!this.free[i] || this.free[(i - 1 + N) % N]) continue;
      let n = 0; while (this.free[(i + n) % N]) n++;
      this.vec('R', (i - 1 + N) % N, R);
      for (let k = 0; k <= n; k++) { const j = (i + k) % N; this.vec('T', j, T); R.addScaledVector(T, -R.dot(T)).normalize(); if (k < n) this.put('R', j, R); }
      const end = (i + n) % N, want = this.vec('R', end, new THREE.Vector3());
      const d = Math.atan2(q.crossVectors(R, want).dot(this.vec('T', end, T)), R.dot(want));
      for (let k = 0; k < n; k++) { const j = (i + k) % N; this.vec('R', j, R).applyAxisAngle(this.vec('T', j, T), d * smoother(k / n)); this.put('R', j, R); }
    }
    // dévers : la piste s'incline dans les virages comme une piste de bobsleigh
    const roll = new Float32Array(N), raw = new Float32Array(N), max = this.def.bankMax ?? 0.8, gain = this.def.bank ?? 1;
    for (let i = 0; i < N; i++) {
      const a = (i - 3 + N) % N, b = (i + 3) % N;
      const k = -((this.Tx[b] - this.Tx[a]) * this.Rx[i] + (this.Ty[b] - this.Ty[a]) * this.Ry[i] + (this.Tz[b] - this.Tz[a]) * this.Rz[i]) / (6 * this.step);
      raw[i] = this.free[i] ? 0 : clamp(Math.atan(k * 330 * gain), -max, max);
    }
    const W = 22;
    for (let i = 0; i < N; i++) { let s = 0; for (let k = -W; k <= W; k++) s += raw[(i + k + N) % N] * (1 - Math.abs(k) / (W + 1)); roll[i] = s / (W + 1); }
    for (const S of secs) {
      if (S.type === 'twist') {
        const [i0, n] = at(S);
        // au-delà de la vrille, l'angle acquis demeure jusqu'à la fin du tour (seul un ruban de Möbius en a l'usage)
        for (let k = 0; i0 + k < N; k++) roll[i0 + k] += PI2 * S.turns * smoother(k / n);
      } else if (S.type === 'wall') {
        const [i0, n] = at(S), r = Math.min(n / 2, Math.round((S.ramp || 130) / this.step));
        for (let k = 0; k <= n; k++) roll[(i0 + k) % N] += (S.angle * Math.PI / 180) * smoother(k / r) * smoother((n - k) / r);
      }
    }
    for (let i = 0; i < N; i++) {
      this.vec('T', i, T); this.vec('R', i, R).applyAxisAngle(T, -roll[i]);
      R.addScaledVector(T, -R.dot(T)).normalize();
      this.put('R', i, R); this.put('U', i, U.crossVectors(R, T));
    }
    // ruban à deux faces : chaque passage roule sur la sienne
    if (this.def.ribbon) for (let i = 0; i < N; i++) { this.px[i] += this.Ux[i] * this.def.ribbon; this.py[i] += this.Uy[i] * this.def.ribbon; this.pz[i] += this.Uz[i] * this.def.ribbon; }

    // versions horizontales pour la mini-carte, la zone de départ et le décor
    let hx = 0, hz = 1;
    for (let i = 0; i < N; i++) {
      const l = Math.hypot(this.Tx[i], this.Tz[i]);
      if (l > 0.2) { hx = this.Tx[i] / l; hz = this.Tz[i] / l; }
      this.tx[i] = hx; this.tz[i] = hz; this.rx[i] = -hz; this.rz[i] = hx;
    }
    // courbures : dans le plan de la bande (curv, > 0 = virage à gauche) et hors du plan (kn, > 0 = creux qui plaque au sol)
    const g = new Float32Array(N), n = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i - 3 + N) % N, b = (i + 3) % N, h = 6 * this.step;
      const x = (this.Tx[b] - this.Tx[a]) / h, y = (this.Ty[b] - this.Ty[a]) / h, z = (this.Tz[b] - this.Tz[a]) / h;
      g[i] = -(x * this.Rx[i] + y * this.Ry[i] + z * this.Rz[i]); n[i] = x * this.Ux[i] + y * this.Uy[i] + z * this.Uz[i];
    }
    for (let i = 0; i < N; i++) { let a = 0, b = 0; for (let k = -6; k <= 6; k++) { a += g[(i + k + N) % N]; b += n[(i + k + N) % N]; } this.curv[i] = a / 13; this.kn[i] = b / 13; }
  }

  // Tubes et cylindres : la bande s'élargit et se courbe jusqu'à se refermer, et inversement.
  profile(secs) {
    const N = this.N;
    this.tubes = [];
    for (const S of secs) {
      if (S.type !== 'tube' && S.type !== 'spine') continue;
      const i0 = this.indexAt(S.from), n = (this.indexAt(S.to) - i0 + N) % N, r = Math.round((S.ramp || 170) / this.step), sg = S.type === 'tube' ? 1 : -1;
      for (let k = 0; k <= n; k++) {
        const i = (i0 + k) % N, f = Math.min(smoother(k / r), smoother((n - k) / r));
        this.width[i] = lerp(this.width[i], PI2 * S.radius, f);
        this.curl[i] = (sg * f) / S.radius;
        this.morph[i] = 1;
        if (k >= r && n - k >= r) { this.width[i] = PI2 * S.radius; this.curl[i] = sg / S.radius; this.closed[i] = sg; }
      }
      this.tubes.push({ i0: (i0 + r) % N, i1: (i0 + n - r) % N, n: n - 2 * r, R: S.radius, sg, glass: !!S.glass });
    }
    this.glass = new Uint8Array(N);
    for (const b of this.tubes) if (b.glass) for (let k = 0; k < b.n; k++) this.glass[(b.i0 + k) % N] = 1;
  }

  // ---------------------------------------------------------------- coordonnées de surface -> monde
  // Point (lat, h) de la section i, écrit dans a[o..o+2].
  at3(i, lat, h, a, o) {
    const c = this.curl[i];
    let X = lat, Y = h;
    if (Math.abs(c) > 1e-6) { const g = c * lat, r = 1 / c - h; X = r * Math.sin(g); Y = 1 / c - r * Math.cos(g); }
    a[o] = this.px[i] + this.Rx[i] * X + this.Ux[i] * Y;
    a[o + 1] = this.py[i] + this.Ry[i] * X + this.Uy[i] * Y;
    a[o + 2] = this.pz[i] + this.Rz[i] * X + this.Uz[i] * Y;
  }

  // Pose complète en (s, lat, h) : out = { p, T, R, U (Vector3, repère local de la surface), i, f }
  pose(s, lat, h, out) {
    if (!out.p) { out.p = new THREE.Vector3(); out.T = new THREE.Vector3(); out.R = new THREE.Vector3(); out.U = new THREE.Vector3(); }
    s = this.wrapS(s);
    const N = this.N, fi = s / this.step, i = Math.floor(fi) % N, j = (i + 1) % N, f = fi - Math.floor(fi);
    const { T, R, U } = out;
    T.set(lerp(this.Tx[i], this.Tx[j], f), lerp(this.Ty[i], this.Ty[j], f), lerp(this.Tz[i], this.Tz[j], f)).normalize();
    R.set(lerp(this.Rx[i], this.Rx[j], f), lerp(this.Ry[i], this.Ry[j], f), lerp(this.Rz[i], this.Rz[j], f));
    R.addScaledVector(T, -R.dot(T)).normalize();
    U.crossVectors(R, T);
    const c = lerp(this.curl[i], this.curl[j], f);
    let X = lat, Y = h, cg = 1, sg = 0;
    if (Math.abs(c) > 1e-6) { const g = c * lat, r = 1 / c - h; cg = Math.cos(g); sg = Math.sin(g); X = r * sg; Y = 1 / c - r * cg; }
    out.p.set(lerp(this.px[i], this.px[j], f) + R.x * X + U.x * Y, lerp(this.py[i], this.py[j], f) + R.y * X + U.y * Y, lerp(this.pz[i], this.pz[j], f) + R.z * X + U.z * Y);
    if (sg !== 0) {
      const rx = R.x, ry = R.y, rz = R.z;
      R.set(rx * cg + U.x * sg, ry * cg + U.y * sg, rz * cg + U.z * sg);
      U.set(U.x * cg - rx * sg, U.y * cg - ry * sg, U.z * cg - rz * sg);
    }
    out.i = i; out.j = j; out.f = f; out.c = c;
    out.width = lerp(this.width[i], this.width[j], f);
    return out;
  }

  // Même contrat que Track.sample : position sur la surface, direction horizontale, largeur, courbure.
  sample(s, lat = 0, out = {}) {
    const q = this.pose(s, lat, 0, this._sp || (this._sp = {}));
    out.x = q.p.x; out.y = q.p.y; out.z = q.p.z;
    const l = Math.hypot(q.T.x, q.T.z);
    if (l > 0.2) { out.tx = q.T.x / l; out.tz = q.T.z / l; } else { out.tx = this.tx[q.i]; out.tz = this.tz[q.i]; }
    out.rx = -out.tz; out.rz = out.tx;
    out.width = q.width; out.wallH = 0; out.curv = this.curv[q.i]; out.index = q.i;
    return out;
  }

  // Courbure ressentie par le pilotage : dans un tube, la paroi fait l'essentiel du virage.
  curvAt(s) {
    const i = Math.floor(this.wrapS(s) / this.step) % this.N;
    return this.closed[i] ? this.curv[i] * 0.3 : this.curv[i];
  }

  // Largeur sur laquelle lat se répète (tube ou cylindre refermé), 0 si la piste a des bords.
  wrapAt(i) { return this.closed[i] ? this.width[i] : 0; }
  wrapLat(lat, w) { return w ? lat - w * Math.round(lat / w) : lat; }

  // Première abscisse, à partir de s, où un glisseur à l'arrêt tient : piste à l'endroit, pas de trou.
  safeS(s) {
    const N = this.N;
    let i = Math.floor(this.wrapS(s) / this.step) % N;
    for (let k = 0; k < N; k++, i = (i + 1) % N) {
      let ok = true;
      for (let q = 0; q < 26 && ok; q++) { const j = (i + q) % N; ok = (this.def.magnet || (this.Uy[j] > 0.72 && Math.abs(this.Ty[j]) < 0.5)) && !this.gap[j] && this.closed[j] >= 0; }
      if (ok) return s + k * this.step;
    }
    return s;
  }

  // Échantillon le plus proche dans l'espace (éclairage des mobiles) : grille 3D construite au premier appel.
  locate(x, y, z, loc) {
    const C = 40, key = (a, b, c) => a * 73856093 ^ b * 19349663 ^ c * 83492791;
    if (!this._cells) {
      this._cells = new Map();
      for (let i = 0; i < this.N; i += 2) {
        const a = Math.floor(this.px[i] / C), b = Math.floor(this.py[i] / C), c = Math.floor(this.pz[i] / C);
        for (let d = 0; d < 27; d++) { const k = key(a + (d % 3) - 1, b + (Math.floor(d / 3) % 3) - 1, c + Math.floor(d / 9) - 1); let l = this._cells.get(k); if (!l) this._cells.set(k, l = []); l.push(i); }
      }
    }
    const l = this._cells.get(key(Math.floor(x / C), Math.floor(y / C), Math.floor(z / C)));
    if (!l) return false;
    let bi = -1, bd = Infinity;
    for (const i of l) {
      const dx = x - this.px[i], dy = y - this.py[i], dz = z - this.pz[i];
      // un ruban a deux faces au même endroit : on garde celle dont on est au-dessus
      const d = dx * dx + dy * dy + dz * dz + (!this.closed[i] && dx * this.Ux[i] + dy * this.Uy[i] + dz * this.Uz[i] < -0.5 ? 400 : 0);
      if (d < bd) { bd = d; bi = i; }
    }
    const i = bi, dx = x - this.px[i], dy = y - this.py[i], dz = z - this.pz[i], c = this.curl[i];
    let X = dx * this.Rx[i] + dy * this.Ry[i] + dz * this.Rz[i], Y = dx * this.Ux[i] + dy * this.Uy[i] + dz * this.Uz[i];
    if (Math.abs(c) > 1e-6) { const g = Math.atan2(X * Math.sign(c), (1 / c - Y) * Math.sign(c)), r = Math.hypot(X, 1 / c - Y); X = g / c; Y = c > 0 ? 1 / c - r : r + 1 / c; }
    const al = (dx * this.Tx[i] + dy * this.Ty[i] + dz * this.Tz[i]) / this.step;
    loc.q = (i + clamp(al, -1.5, 1.5) + this.N) % this.N; loc.lat = X; loc.e = this.width[i] / 2; loc.y = y - Y; loc.d = Math.max(0, Math.abs(X) - loc.e);
    return true;
  }

  // Sonde du précalcul : u = position latérale (-1..1), h = hauteur au-dessus de la surface.
  probePoint(q, u, h, out) {
    const p = this.pose(q * this.step, 0, 0, this._pp || (this._pp = {})), top = p.c > 1e-3 ? 0.9 / p.c : Infinity;
    this.pose(q * this.step, (u * p.width) / 2, Math.min(h, top), p);
    out[0] = p.p.x; out[1] = p.p.y; out[2] = p.p.z;
    return out;
  }

  frameMatrix(i, lat = 0, yOff = 0) {
    const q = this.pose(i * this.step, lat, yOff, this._fm || (this._fm = {}));
    return new THREE.Matrix4().makeBasis(q.R, q.U, q.T.clone().negate()).setPosition(q.p);
  }

  computeHash() { return fingerprint(super.computeHash(), this.Ux, this.Uy, this.Uz, this.curl.map((c) => c * 100)); }

  // ---------------------------------------------------------------- géométrie
  buildWalls() {}
  // Balises de rive : couchées dans le repère de la surface, absentes des tubes et des cylindres.
  buildMarkers() {
    const post = lathe([[0.5, -0.4], [0.46, 0.55], [0.46, 0.62], [0.42, 0.95], [0.3, 1.05], [0.001, 1.07]], 7), low = lathe([[0.5, -0.4], [0.42, 1.0], [0.001, 1.06]], 4), c = new THREE.Color(), every = Math.round(24 / this.step);
    for (let i = 0, k = 0; i < this.N - every / 2; i += every, k++) {
      if (this.gap[i] || Math.abs(this.curl[i]) > 1e-4) continue;
      for (const side of [-1, 1]) {
        const lat = side * (this.width[i] / 2 + 1.1), uv = this.roadTexel(i, lat);
        tint(post, c.set(this.theme.markerColors[k % 2])); tint(low, c);
        addPair(this.parts.struct, this.chunkAt(i), post, low, this.frameMatrix(i, lat, 0), () => uv);
      }
    }
  }
  buildArches() {}
  buildBoulders() {}
  buildPylons() {
    // piliers seulement où la piste est à plat et où rien ne passe dessous
    const N = this.N, el = this.elevated, sp = Math.round(66 / this.step), color = new THREE.Color(el.pylonColor || 0x888888);
    for (let i = 0; i < N; i += sp) {
      if (this.Uy[i] < 0.93 || this.gap[i] || this.closed[i]) continue;
      let ok = true;
      for (let j = 0; j < N && ok; j += 3) if (this.py[j] < this.py[i] - 8 && (this.px[j] - this.px[i]) ** 2 + (this.pz[j] - this.pz[i]) ** 2 < (this.width[j] / 2 + 26) ** 2) ok = false;
      if (!ok) continue;
      const top = this.py[i] - 1.6, len = top - el.floorY;
      if (len < 6) continue;
      const prof = [[7, 0], [6.4, 2], [3.4, 9], [2.9, Math.min(24, len * 0.4)], [3.3, len * 0.92], [5, len]], R = prof.length, C = 9, pos = new Float32Array(R * C * 3);
      for (let r = 0, o = 0; r < R; r++) for (let c = 0; c < C; c++) { const a = ((c % 8) / 8) * PI2; pos[o++] = this.px[i] + Math.cos(a) * prof[r][0]; pos[o++] = top - prof[r][1]; pos[o++] = this.pz[i] + Math.sin(a) * prof[r][0]; }
      this.parts.struct.grid({ R, C, pos, bounds: [0, R - 1], segs: [this.atlas.rect(16, 8, true)], lv: Array.from({ length: C }, (_, c) => c / 8), tube: true, color: (r, c, col) => col.copy(color), chunkOf: () => this.chunkAt(i) });
    }
  }

  // Bande de colonnes [latéral, hauteur] = cols(i) balayée sur une suite d'échantillons.
  sweep(part, run, cols, { ds = 1.2, across = 24, seg = null, ...opts }) {
    const S = this.splitRun(run), R = S.rows + 1, C = cols(run.start).length, pos = new Float32Array(R * C * 3), N = this.N;
    for (let r = 0; r < R; r++) { const i = (run.start + r) % N, prof = cols(i); for (let c = 0; c < C; c++) this.at3(i, prof[c][0], prof[c][1], pos, (r * C + c) * 3); }
    const segs = seg ? S.lens.map(() => seg) : this.atlas.strip(S.lens, ds, across, run.loop);
    const lv = Array.from({ length: C }, (_, c) => c / (C - 1));
    part.grid({ R, C, pos, bounds: S.bounds, segs, lv, loop: run.loop, chunkOf: S.key, ...opts });
  }

  buildRoad() {
    const N = this.N, lens = [];
    for (let c = 0; c < this.cuts.length - 1; c++) lens.push((this.cuts[c + 1] - this.cuts[c]) * this.step);
    const segs = this.roadSegs = this.atlas.strip(lens, 0.8, 72, true);
    const C = COLS, U = Array.from({ length: C }, (_, c) => (c / (C - 1)) * 2 - 1), pos = new Float32Array((N + 1) * C * 3);
    for (let k = 0, o = 0; k <= N; k++) { const i = k % N, e = this.width[i] / 2; for (let c = 0; c < C; c++, o += 3) this.at3(i, U[c] * e, 0, pos, o); }
    const tint = (i, u, col) => { const s = i * this.step; col.setScalar(clamp(0.93 + 0.055 * noise1(s / 47 + 3.1 + u * 0.7) + 0.055 * noise1(s / 13 + u * 2.3), 0, 1)); };
    for (const k of ['map', 'normalMap', 'roughnessMap']) if (this.roadTextures[k]) this.roadTextures[k].wrapS = THREE.RepeatWrapping;
    // la texture couvre ~38 m : elle se répète autour des tubes et des cylindres
    const lanes = (i) => { const w = this.width[i] * Math.abs(this.curl[i]) / PI2; return lerp(1, Math.max(1, Math.round(this.width[i] / 38 / Math.max(w, 0.35))), w * w); };
    const hole = (r) => this.gap[r % N] || this.gap[(r + 1) % N] || this.glass[r % N];
    const every = (m) => U.map((_, c) => c).filter((c) => c % m === 0);
    this.parts.road.grid({
      R: N + 1, C, pos, bounds: this.cuts, segs, lv: U.map((u) => (u + 1) / 2), flip: true, loop: true, hole,
      color: (r, c, col) => tint(r % N, U[c], col), uv: (r, c, o) => { o.x = 0.5 + (U[c] / 2) * lanes(r % N); o.y = (r * this.step) / TEX_LEN; },
      lods: [{ dr: 2, cols: every(2) }, { dr: 4, cols: every(4) }],
    });
    // tube vitré : une bande de roulage sur deux est transparente
    const zones = this.runs((i) => this.glass[i]);
    if (!zones.length) return;
    const th = this.theme, frame = new THREE.Color(th.hoops?.frame ?? 0x30363f), glassCol = th.tubeGlass ?? 0x9fdcff;
    const pane = this.parts.glass = new Part('glass', new THREE.MeshPhysicalMaterial({ color: glassCol, metalness: 0, roughness: 0.06, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false }), { bake: { kind: 'skip' } });
    for (const run of zones) for (let k = 0; k < SECTORS; k++) {
      const m = 5, a = (c) => ((k + c / (m - 1)) / SECTORS) * 2 - 1, glass = k % 2 === 1;
      const cols = (h) => (i) => Array.from({ length: m }, (_, c) => [(a(c) * this.width[i]) / 2, h]);
      if (glass) { this.sweep(pane, run, cols(0), { seg: { x: 0, y: 0, n: 0, across: 0 }, flip: true, lods: [{ dr: 3, cols: [0, 2, 4] }, { dr: 6, cols: [0, 2, 4] }] }); continue; }
      this.sweep(this.parts.road, run, cols(0), {
        ds: 1, across: 8, flip: true, color: (r, c, col) => tint((run.start + r) % N, a(c), col),
        uv: (r, c, o) => { o.x = 0.5 + (a(c) / 2) * lanes((run.start + r) % N); o.y = ((run.start + r) * this.step) / TEX_LEN; }, lods: [{ dr: 3, cols: [0, 2, 4] }, { dr: 6, cols: [0, 2, 4] }],
      });
      this.sweep(this.parts.struct, run, (i) => cols(-0.7)(i), { ds: 4, across: 4, color: (r, c, col) => col.copy(frame), lods: [{ dr: 3, cols: [0, 2, 4] }, { dr: 8, cols: [0, 4] }] });
      for (const [c, fl] of [[0, false], [m - 1, true]]) this.sweep(this.parts.struct, run, (i) => { const l = (a(c) * this.width[i]) / 2; return [[l, 0], [l, -0.7]]; }, { ds: 4, across: 4, flip: fl, color: (r, q, col) => col.copy(frame), lods: [{ dr: 3, cols: [0, 1] }, { dr: 8, cols: [0, 1] }] });
    }
  }

  roadUV(q, lat, out) {
    const N = this.N, i = Math.floor(q) % N, c = this.chunkAt(i), sg = this.roadSegs[c];
    out.x = sg.x + ((q % N - this.cuts[c]) / (this.cuts[c + 1] - this.cuts[c])) * sg.n;
    out.y = sg.y + (clamp(lat / this.width[i], -0.5, 0.5) + 0.5) * sg.across;
    return out;
  }

  // Dessous et chants du tablier.
  buildDecks() {
    const base = new THREE.Color(this.theme.elevated.deckColor || 0x555a66), rib = this.def.ribbon, N = this.N, M = 13;
    const gap = (i) => this.gap[i] || this.gap[(i + 1) % N];
    for (const run of this.runs((i) => !this.closed[i] || !this.closed[(i + 1) % N])) {
      const hole = (r) => gap((run.start + r) % N), color = (r, c, col) => col.copy(base);
      const lods = [{ dr: 2, cols: [0, 1] }, { dr: 4, cols: [0, 1] }], t = rib || 1.9;
      for (const sd of [-1, 1]) this.sweep(this.parts.struct, run, (i) => { const e = sd * (this.width[i] / 2 + 0.72); return [[e, 0], [e, -t]]; }, { ds: 3, across: 4, flip: sd > 0, hole, color, lods });
      for (const sd of [-1, 1]) this.sweep(this.parts.struct, run, (i) => { const e = sd * (this.width[i] / 2); return [[e, -0.02], [e + sd * 0.72, -0.02]]; }, { ds: 3, across: 4, flip: sd > 0, hole, color, lods });
      if (rib) continue;
      this.sweep(this.parts.struct, run, (i) => Array.from({ length: M }, (_, c) => { const u = (c / (M - 1)) * 2 - 1; return [u * (this.width[i] / 2 + 0.72), -t - (this.closed[i] ? 0 : 1.4 * (1 - u ** 4))]; }), {
        ds: 3, across: 20, hole, color: (r, c, col) => col.copy(base).multiplyScalar(0.8), lods: [{ dr: 2, cols: [0, 3, 6, 9, 12] }, { dr: 4, cols: [0, 3, 6, 9, 12] }],
      });
    }
    // coque extérieure des tubes opaques
    for (const run of this.runs((i) => this.closed[i] > 0 && !this.glass[i])) this.sweep(this.parts.struct, run, (i) => Array.from({ length: 25 }, (_, c) => [(c / 24 - 0.5) * this.width[i], -1.9]), {
      ds: 3, across: 40, color: (r, c, col) => col.copy(base), lods: [{ dr: 2, cols: [0, 4, 8, 12, 16, 20, 24] }, { dr: 6, cols: [0, 4, 8, 12, 16, 20, 24] }],
    });
    // chants au bord des vols : le tablier est fermé
    for (const J of this.jumps) for (const [i, dir] of [[J.lip, 1], [J.land, -1]]) {
      const pos = new Float32Array(2 * M * 3), e = this.width[i] / 2 + 0.72, rc = this.atlas.rect(16, 8);
      for (let c = 0; c < M; c++) { const u = (c / (M - 1)) * 2 - 1; this.at3(i, u * e, 0, pos, c * 3); this.at3(i, u * e, -1.9 - 1.4 * (1 - u ** 4), pos, (M + c) * 3); }
      this.parts.struct.grid({ R: 2, C: M, pos, bounds: [0, 1], segs: [rc], lv: Array.from({ length: M }, (_, c) => c / (M - 1)), flip: dir < 0, color: (r, c, col) => col.copy(base), chunkOf: () => this.chunkAt(i) });
    }
    this.buildHoops();
    this.buildPads();
  }

  buildRails() {
    const N = this.N, th = this.theme, dark = new THREE.Color(th.elevated.deckColor || 0x3a3e4a).multiplyScalar(0.8), glowCol = new THREE.Color(th.railColor);
    const glow = this.parts.railGlow = this.parts.railGlow || new Part('railGlow', new THREE.MeshBasicMaterial({ color: glowCol.clone().multiplyScalar(1.6) }), { bake: { kind: 'skip' } });
    const BASE = [[0.02, -0.1], [0.1, 0.42], [0.22, 0.86], [0.3, 0.98], [0.5, 0.98], [0.6, 0.86], [0.7, -0.1]], LINE = [[0.31, 0.98], [0.31, 1.14], [0.4, 1.22], [0.49, 1.14], [0.49, 0.98]];
    // une barrière s'efface juste avant que la bande se referme sur elle-même
    const open = (i) => !this.gap[i] && this.width[i] * Math.abs(this.curl[i]) < PI2 - 0.12;
    for (const run of this.runs(open)) for (const sd of [-1, 1]) {
      const prof = (P) => (i) => P.map(([l, h]) => [sd * (this.width[i] / 2 + l), h]);
      this.sweep(this.parts.struct, run, prof(BASE), { ds: 2, across: 4, flip: sd > 0, color: (r, c, col) => col.copy(dark).multiplyScalar(c === 3 || c === 4 ? 1.35 : 1), lods: [{ dr: 2, cols: [0, 3, 4, 6] }, { dr: 4, cols: [0, 3, 6] }] });
      this.sweep(glow, run, prof(LINE), { seg: { x: 0, y: 0, n: 0, across: 0 }, flip: sd > 0, lods: [{ dr: 2, cols: [0, 2, 4] }, { dr: 4, cols: [0, 2, 4] }] });
      for (let k = 1; k < run.n; k += 2) { const i = (run.start + k) % N; this.addLamp(i, sd * (this.width[i] / 2 + 0.3), 0.95, -sd, 0, this.step * 2, 0.22, glowCol, 3); }
    }
  }

  addLamp(i, lat, h, nr, nu, length, width, color, power, omni = false) {
    const q = this.pose(i * this.step, lat, h, this._lp || (this._lp = {})), n = q.R.clone().multiplyScalar(nr).addScaledVector(q.U, nu);
    this.lamps.push({ x: q.p.x, y: q.p.y, z: q.p.z, nx: n.x, ny: n.y, nz: n.z, tx: q.T.x, tz: q.T.z, length, area: length * width, omni, r: color.r * power, g: color.g * power, b: color.b * power });
  }

  // Anneaux et portiques : sans horizon, ce sont eux qui donnent la vitesse et le sens de la rotation.
  buildHoops() {
    const H = this.theme.hoops;
    if (!H) return;
    const N = this.N, st = this.parts.struct, frame = new THREE.Color(H.frame ?? 0x30363f), light = new THREE.Color(H.light ?? this.theme.railColor);
    const glow = this.parts.railGlow = this.parts.railGlow || new Part('railGlow', new THREE.MeshBasicMaterial({ color: new THREE.Color(this.theme.railColor).multiplyScalar(1.6) }), { bake: { kind: 'skip' } });
    const tinted = { grid: (o) => st.grid({ ...o, color: (r, c, col) => col.copy(frame) }) }, none = { x: 0, y: 0, n: 0, across: 0 };
    const V = (x, y) => new THREE.Vector3(x, y, 0);
    // cerclage posé sur la paroi, large de w, saillant de h
    const band = (i, w, h, part, across) => {
      const R = 41, prof = [[-w, -0.05], [-w * 0.8, h], [w * 0.8, h], [w, -0.05]], C = 4, pos = new Float32Array(R * C * 3), q = this._bd || (this._bd = {});
      for (let r = 0, o = 0; r < R; r++) for (const [z, y] of prof) { this.pose(i * this.step + z, (r / (R - 1) - 0.5) * this.width[i], y, q); pos[o++] = q.p.x; pos[o++] = q.p.y; pos[o++] = q.p.z; }
      part.grid({ R, C, pos, bounds: [0, R - 1], segs: [across ? this.atlas.rect(40, 4) : none], lv: [0, 0.33, 0.66, 1], chunkOf: () => this.chunkAt(i), lods: [{ dr: 2, cols: [0, 1, 2, 3] }, { dr: 4, cols: [0, 1, 2, 3] }] });
    };
    const every = Math.max(2, Math.round((H.every || 60) / this.step));
    for (let i = every, k = 0; i < N - every; i += every, k++) {
      if (this.gap[i] || (this.morph[i] && !this.closed[i])) continue;
      if (this.closed[i] > 0) {
        band(i, 0.9, 0.16, tinted, true);
        if (k % 2 === 0) { band((i + 2) % N, 0.22, 0.12, glow, false); for (let a = 0; a < 8; a++) this.addLamp((i + 2) % N, ((a + 0.5) / 8 - 0.5) * this.width[i], 0.4, 0, 1, 1.2, this.width[i] / 8, light, 7); }
      } else if (this.closed[i] < 0) {
        if (H.halo === false) continue;
        const r = -1 / this.curl[i], rad = r + 21, path = Array.from({ length: 49 }, (_, a) => V(Math.sin((a / 48) * PI2) * rad, -r + Math.cos((a / 48) * PI2) * rad));
        this.addTube(k % 2 ? tinted : glow, i, sweepTube(path, path.map(() => (k % 2 ? 0.9 : 0.35)), 6, 0, 1), { share: k % 2 ? null : none, lods: false });
      } else if (H.portal !== false && this.wrapS(i * this.step + 230) > 460) {
        const e = this.width[i] / 2 + 1.6, h = H.height || 17, path = [], n = 20;
        for (let a = 0; a <= n; a++) { const g = Math.PI * (1 - a / n); path.push(V(Math.sign(Math.cos(g)) * Math.abs(Math.cos(g)) ** 0.7 * e, -1.4 + Math.sin(g) ** 0.7 * h)); }
        this.addTube(tinted, i, sweepTube(path, path.map(() => 0.7), 6, 0, 1), { texel: 2, lods: false });
        const inner = path.slice(1, -1).map((p) => V(p.x * 0.965, p.y * 0.955));
        this.addTube(glow, i, sweepTube(inner, inner.map(() => 0.16), 5, 0, 1), { share: none, lods: false });
      }
    }
  }

  // Plaques d'accélération : chevrons lumineux peints sur la surface.
  buildPads() {
    if (!this.pads.length) return;
    const col = new THREE.Color(this.theme.padColor ?? 0xffc23a);
    const part = this.parts.pads = new Part('pads', new THREE.MeshBasicMaterial({ color: col.multiplyScalar(2.2), side: THREE.DoubleSide }), { bake: { kind: 'skip' } }), q = {};
    for (const P of this.pads) for (let k = 0; k < 4; k++) {
      const R = 2, C = 9, pos = new Float32Array(R * C * 3), z0 = -P.len / 2 + (k * P.len) / 4;
      for (let r = 0, o = 0; r < R; r++) for (let c = 0; c < C; c++) {
        const u = (c / (C - 1)) * 2 - 1;
        this.pose(P.s + z0 + r * 1.7 + (1 - Math.abs(u)) * 3.2, P.lat + u * P.half, 0.07, q);
        pos[o++] = q.p.x; pos[o++] = q.p.y; pos[o++] = q.p.z;
      }
      part.grid({ R, C, pos, bounds: [0, 1], segs: [{ x: 0, y: 0, n: 0, across: 0 }], lv: Array.from({ length: C }, (_, c) => c / (C - 1)), flip: true, chunkOf: () => this.chunkAt(P.i) });
    }
  }
}


