// Atelier de modélisation procédurale : assemble des pièces (tôles bombées, tubes, carters, ailerons...) dans UNE géométrie indexée.
// Chaque sommet porte sa couleur, son état de surface (aSurf : rugosité, métal, émission, usure d'arête), ses UV dans la planche de
// détails (assets/fx/pod_*.webp) et jusqu'à 3 os : tout un glisseur articulé tient donc dans un seul appel de rendu.
import * as THREE from 'three';

// Bandes de la planche de détails (v0, v1 en fraction de la hauteur ; 1 unité de u = 4 m). Voir tools/fx/trim.py.
const px = (a, b) => [(a + 3) / 1024, (b - 3) / 1024];
export const BAND = {
  hull: px(0, 400), metal: px(400, 592), brushed: px(442, 550), ribs: px(592, 656), vent: px(656, 720), leather: px(720, 784),
  cloth: px(784, 848), plain: px(806, 826),
};
const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _r = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Color();
const _t = new THREE.Vector3(), _b = new THREE.Vector3(), _m3 = new THREE.Matrix3(), _m = new THREE.Matrix4(), _e = new THREE.Euler();

export class Kit {
  // d : niveau de détail ; sous 3, la petite visserie perd ses chanfreins et une partie de ses côtés
  constructor(d = 3) {
    this.d = d;
    this.pos = []; this.nrm = []; this.uv = []; this.col = []; this.surf = []; this.bi = []; this.bw = []; this.idx = [];
    this.m = new THREE.Matrix4(); this.stack = [];
    this.c = new THREE.Color(1, 1, 1);
    this.rough = 0.5; this.metal = 0; this.glow = 0; this.wear = 0;
    this.bone = 0; this.weights = null; this.uOff = 0;
  }
  get tris() { return this.idx.length / 3; }

  // --- état courant
  mat(color, rough = 0.5, metal = 0, glow = 0) { this.c.set(color); this.rough = rough; this.metal = metal; this.glow = glow; return this; }
  shade(k) { this.c.multiplyScalar(k); return this; }
  on(bone, weights = null) { this.bone = bone; this.weights = weights; return this; }
  push() { this.stack.push(this.m.clone()); return this; }
  pop() { this.m = this.stack.pop(); return this; }
  move(x, y, z) { this.m.multiply(_m.makeTranslation(x, y, z)); return this; }
  rot(x, y, z) { this.m.multiply(_m.makeRotationFromEuler(_e.set(x, y, z))); return this; }
  scale(x, y, z) { this.m.multiply(_m.makeScale(x, y, z)); return this; }
  // repère dont +Z va de a vers b (origine en a)
  aim(a, b, up = null) {
    _t.subVectors(b, a).normalize();
    const u = up ? _r.copy(up) : (Math.abs(_t.y) > 0.95 ? _r.set(1, 0, 0) : _r.set(0, 1, 0));
    _b.crossVectors(u, _t).normalize(); _n.crossVectors(_t, _b);
    _m.makeBasis(_b, _n, _t).setPosition(a);
    this.m.multiply(_m);
    return this;
  }

  // --- sommets
  vert(p, n, u, v, wear = 0, shade = 1) {
    const i = this.pos.length / 3;
    if (this.weights) {
      const w = this.weights(p);          // [[os, poids], ...] dans le repère local de la pièce
      let s = 0; for (const x of w) s += x[1];
      for (let k = 0; k < 4; k++) { this.bi.push(w[k] ? w[k][0] : 0); this.bw.push(w[k] ? w[k][1] / s : 0); }
    } else { this.bi.push(this.bone, 0, 0, 0); this.bw.push(1, 0, 0, 0); }
    _q.copy(p).applyMatrix4(this.m);
    _n.copy(n).applyMatrix3(this._nm).normalize();
    this.pos.push(_q.x, _q.y, _q.z); this.nrm.push(_n.x, _n.y, _n.z); this.uv.push(u, v);
    this.col.push(this.c.r * shade, this.c.g * shade, this.c.b * shade);
    this.surf.push(this.rough, this.metal, this.glow, Math.max(wear, this.wear));
    return i;
  }
  begin() { this._nm = _m3.getNormalMatrix(this.m).clone(); this.flip = this.m.determinant() < 0; }
  tri(a, b, c) { if (this.same(a, b) || this.same(b, c) || this.same(a, c)) return; if (this.flip) this.idx.push(a, c, b); else this.idx.push(a, b, c); }
  // sommets confondus (pôle d'une sphère, centre d'un disque) : triangle sans surface
  same(a, b) { const p = this.pos; return Math.abs(p[a * 3] - p[b * 3]) + Math.abs(p[a * 3 + 1] - p[b * 3 + 1]) + Math.abs(p[a * 3 + 2] - p[b * 3 + 2]) < 1e-6; }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }

  // Surface paramétrée fn(i, j, out) -> position ; normales par différences finies (sens : dP/di x dP/dj).
  // o = { closeU, uv(i, j) -> [u, v], wear(i, j), shade(i, j), flip }
  grid(nu, nv, fn, o = {}) {
    this.begin();
    const P = [], cu = nu + 1, cv = nv + 1;
    for (let j = 0; j < cv; j++) for (let i = 0; i < cu; i++) P.push(fn(i, j, new THREE.Vector3()));
    const at = (i, j) => P[j * cu + i];
    const base = this.pos.length / 3, sg = o.flip ? -1 : 1;
    for (let j = 0; j < cv; j++) {
      for (let i = 0; i < cu; i++) {
        let i0 = i - 1, i1 = i + 1;
        if (o.closeU) { if (i0 < 0) i0 = nu - 1; if (i1 > nu) i1 = 1; } else { i0 = Math.max(0, i0); i1 = Math.min(nu, i1); }
        _t.subVectors(at(i1, j), at(i0, j));
        _b.subVectors(at(i, Math.min(nv, j + 1)), at(i, Math.max(0, j - 1)));
        if (_t.lengthSq() < 1e-12) _t.subVectors(at(i1, j ? j - 1 : 1), at(i0, j ? j - 1 : 1)); // pôle
        _r.crossVectors(_t, _b).multiplyScalar(sg);
        if (_r.lengthSq() < 1e-16) _r.set(0, 0, 1);
        const uv = o.uv ? o.uv(i / nu, j / nv, at(i, j)) : [i / nu, 0.8];
        this.vert(at(i, j), _r.normalize(), uv[0] + this.uOff, uv[1], o.wear ? o.wear(i, j) : 0, o.shade ? o.shade(i, j) : 1);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = base + j * cu + i, b = a + 1, c = b + cu, d = a + cu;
        if (o.flip) this.quad(a, d, c, b); else this.quad(a, b, c, d);
      }
    }
    return this;
  }

  // Révolution autour de Z d'un profil [[rayon, z], ...]. Le profil est parcouru vers +z pour une surface extérieure.
  // shape(angle, z) -> facteur [sx, sy] facultatif (carters rectangulaires).
  lathe(prof, seg, o = {}) {
    const band = BAND[o.band || 'metal'], a0 = o.a0 ?? 0, a1 = o.a1 ?? Math.PI * 2, full = a1 - a0 > 6.28;
    let len = 0; const L = [0];
    for (let k = 1; k < prof.length; k++) { len += Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]); L.push(len); }
    const rMax = Math.max(...prof.map((p) => p[0])), uL = full ? Math.max(1, Math.round((rMax * 6.28) / 4)) : ((a1 - a0) * rMax) / 4;
    return this.grid(seg, prof.length - 1, (i, j, out) => {
      const a = a0 + ((a1 - a0) * i) / seg, p = prof[j];
      const s = o.shape ? o.shape(a, p[1]) : null;
      return s ? out.set(s[0] * p[0], s[1] * p[0], p[1]) : out.set(Math.cos(a) * p[0], Math.sin(a) * p[0], p[1]);
    }, {
      closeU: full, uv: (u, v) => [u * uL, band[0] + (band[1] - band[0]) * (L[Math.round(v * (prof.length - 1))] / len)],
      wear: o.wear ? (i, j) => o.wear[j] || 0 : null, shade: o.shade ? (i, j) => o.shade[j] ?? 1 : null, flip: o.flip,
    });
  }
  // Suite de profils à arêtes vives : une révolution par segment.
  hard(prof, seg, o = {}) { for (let k = 1; k < prof.length; k++) this.lathe([prof[k - 1], prof[k]], seg, o); return this; }
  disc(r, z, seg, o = {}) { return this.lathe(o.back ? [[0, z], [r, z]] : [[r, z], [0, z]], seg, o); }

  // Cylindre chanfreiné le long de Z, de z0 à z1.
  rod(r, z0, z1, seg = 8, o = {}) {
    const b = Math.min(r * 0.25, Math.abs(z1 - z0) * 0.25);
    if (this.d < 3) {
      seg = Math.max(5, Math.min(seg, r < 0.05 ? 6 : 10));
      if (r < 0.09) { this.lathe([[r, z0], [r, z1]], seg, o); if (o.caps !== false && !o.simple) this.disc(r, z1, seg, o); return this; }
    }
    if (o.simple) return this.lathe([[r, z0], [r, z1]], seg, o);
    this.lathe([[r - b, z0], [r, z0 + b], [r, z1 - b], [r - b, z1]], seg, { ...o, wear: [1, 0.6, 0.6, 1] });
    if (o.caps !== false) { this.disc(r - b, z0, seg, { back: true, band: o.band }); this.disc(r - b, z1, seg, o); }
    return this;
  }

  // Tube le long d'une polyligne (repère à transport parallèle).
  tube(pts, r, seg = 6, o = {}) {
    const P = pts.map((p) => (p.isVector3 ? p : new THREE.Vector3(p[0], p[1], p[2]))), F = [];
    let len = 0; const L = [0];
    const T = P.map((p, i) => new THREE.Vector3().subVectors(P[Math.min(P.length - 1, i + 1)], P[Math.max(0, i - 1)]).normalize());
    let n = Math.abs(T[0].y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    n.addScaledVector(T[0], -n.dot(T[0])).normalize();
    P.forEach((p, i) => {
      if (i) { len += p.distanceTo(P[i - 1]); L.push(len); n = n.clone().addScaledVector(T[i], -n.dot(T[i])).normalize(); }
      F.push([n, new THREE.Vector3().crossVectors(T[i], n)]);
    });
    const band = BAND[o.band || 'brushed'], rad = typeof r === 'function' ? r : () => r, w = o.width || 1;
    return this.grid(seg, P.length - 1, (i, j, out) => {
      const a = (i / seg) * Math.PI * 2, R = rad(j / (P.length - 1));
      return out.copy(P[j]).addScaledVector(F[j][0], Math.sin(a) * R).addScaledVector(F[j][1], -Math.cos(a) * R * w);
    }, { closeU: true, flip: true, uv: (u, v) => [L[Math.round(v * (P.length - 1))] / 4, band[0] + (band[1] - band[0]) * (u < 0.5 ? u * 2 : 2 - u * 2)], shade: o.shade });
  }

  // Boîte chanfreinée centrée. bev = 0 : boîte simple.
  box(w, h, d, bev = 0.02, band = 'brushed', o = {}) {
    this.begin();
    if (this.d < 3 && Math.min(w, h, d) < 0.05) bev = 0;
    const soft = band === 'leather' || band === 'cloth' || band === 'plain', B = BAND[band], H = [w / 2, h / 2, d / 2], b = Math.min(bev, H[0] * 0.8, H[1] * 0.8, H[2] * 0.8);
    const taper = o.taper;                // (p) => déforme le coin
    const V = (x, y, z) => { _p.set(x, y, z); if (taper) taper(_p); return _p.clone(); };
    const face = (ax, s) => {
      const u = (ax + 1) % 3, v = (ax + 2) % 3, P = [];
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const q = [0, 0, 0]; q[ax] = s * H[ax]; q[u] = a * (H[u] - b); q[v] = c * (H[v] - b); P.push(V(...q)); }
      const n = new THREE.Vector3().crossVectors(_t.subVectors(P[1], P[0]), _r.subVectors(P[3], P[0])).normalize().multiplyScalar(s);
      const lu = (H[u] * 2) / 4, uv = [[0, B[0]], [lu, B[0]], [lu, B[1]], [0, B[1]]];
      const long = H[v] > H[u];            // la bande suit la plus grande dimension
      const lv = (H[v] * 2) / 4, uv2 = [[0, B[0]], [0, B[1]], [lv, B[1]], [lv, B[0]]];
      const I = P.map((p, k) => this.vert(p, n, (long ? uv2 : uv)[k][0] + this.uOff, (long ? uv2 : uv)[k][1]));
      if (s > 0) this.quad(...I); else this.quad(I[0], I[3], I[2], I[1]);
      return P;
    };
    const F = [];
    for (let ax = 0; ax < 3; ax++) F.push([face(ax, -1), face(ax, 1)]);
    if (b > 0) {
      // arêtes et coins : normale moyenne, usure maximale
      const pt = (ax, sg) => { const s = [sg[0] * (H[0] - b), sg[1] * (H[1] - b), sg[2] * (H[2] - b)]; s[ax] = sg[ax] * H[ax]; return V(...s); };
      const v0 = (B[0] + B[1]) / 2;
      const poly = (P, dir) => {
        const n = new THREE.Vector3().crossVectors(_t.subVectors(P[1], P[0]), _r.subVectors(P[2], P[0])).normalize();
        const rev = n.dot(dir) < 0; if (rev) n.negate();
        const I = P.map((p, k) => this.vert(p, n, k * 0.02 + this.uOff, v0, soft ? 0 : 0.78));
        for (let k = 2; k < I.length; k++) if (rev) this.tri(I[0], I[k], I[k - 1]); else this.tri(I[0], I[k - 1], I[k]);
      };
      for (let ax = 0; ax < 3; ax++) {
        const u = (ax + 1) % 3, v = (ax + 2) % 3;
        for (const su of [-1, 1]) for (const sv of [-1, 1]) {
          const a = [0, 0, 0], c = [0, 0, 0]; a[ax] = -1; c[ax] = 1; a[u] = c[u] = su; a[v] = c[v] = sv;
          const dir = new THREE.Vector3(); dir.setComponent(u, su); dir.setComponent(v, sv);
          poly([pt(u, a), pt(v, a), pt(v, c), pt(u, c)], dir);
        }
      }
      if (!o.noCorners && this.d > 1) for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) poly([pt(0, [x, y, z]), pt(1, [x, y, z]), pt(2, [x, y, z])], new THREE.Vector3(x, y, z));
    }
    return this;
  }

  // Sphère / ellipsoïde ; a0..a1 : portion en latitude (0 = pôle +z).
  ball(r, seg = 10, rings = 6, o = {}) {
    const prof = [], a0 = o.a0 ?? 0, a1 = o.a1 ?? Math.PI;
    for (let k = rings; k >= 0; k--) { const a = a0 + ((a1 - a0) * k) / rings; prof.push([Math.max(0, Math.sin(a) * r), Math.cos(a) * r]); }
    return this.lathe(prof, seg, { band: 'plain', ...o });
  }

  // Aileron profilé : emplanture sur l'axe X local, envergure vers +Y, corde vers +Z.
  // f = { root, tip, span, sweep, thick, n } ; c0..c1 : portion de corde (pour séparer la gouverne).
  fin(f, c0 = 0, c1 = 1, band = 'hull') {
    const nS = f.n || 3, pr = [];
    const half = (t) => Math.pow(Math.sin(Math.pow(t, 0.62) * Math.PI), 0.8); // profil : bord d'attaque rond, bord de fuite fin
    for (const t of [0, 0.06, 0.2, 0.5, 0.8, 1]) pr.push(c0 + (c1 - c0) * t);
    const ring = []; for (const t of pr) ring.push([t, 1]); for (let k = pr.length - 1; k >= 0; k--) ring.push([pr[k], -1]);
    ring.push(ring[0]);
    const B = BAND[band];
    const cut = c0 > 0 || c1 < 1;
    const at = (i, j, out) => {
      const s = j / nS, ch = f.root + (f.tip - f.root) * s, z = f.sweep * s + ring[i][0] * ch;
      const h = Math.max(half(Math.min(0.999, Math.max(0.001, ring[i][0]))), cut ? 0.12 : 0.03) * f.thick * 0.5 * (1 - 0.55 * s) * ring[i][1];
      const c = f.curve ? f.curve * s * s : 0;
      return out.set(h + c, f.span * s, z);
    };
    this.grid(ring.length - 1, nS, at, {
      uv: (u, v, p) => [p.z / 4, B[0] + (B[1] - B[0]) * v], flip: false, wear: (i, j) => (i === 0 || i === ring.length - 1 || i === 5 || i === 6 || j === nS ? 0.8 : 0),
    });
    // saumon
    this.begin();
    const up = new THREE.Vector3(0, 1, 0), I = [];
    for (let i = 0; i < ring.length - 1; i++) I.push(this.vert(at(i, nS, _p.clone()), up, ring[i][0] * 0.1, B[0], 1));
    const m = pr.length;
    for (let i = 0; i < m - 1; i++) this.quad(I[i], I[2 * m - 1 - i], I[2 * m - 2 - i], I[i + 1]);
    return this;
  }

  // Quadrilatère texturé par une case de la planche (cadran, numéro, étiquette), face +Z.
  cell(w, h, kind, i) {
    this.begin();
    const [x0, y0, cw, ch] = kind === 'tag' ? [i * 256, 976, 256, 48] : [i * 128 + (kind === 'num' ? 1024 : 0), 848, 128, 128];
    const n = new THREE.Vector3(0, 0, 1), e = 1.5, I = [], f = this.flip ? -1 : 1; // jamais de texte en miroir
    for (const [a, b] of [[-1, 1], [-1, -1], [1, -1], [1, 1]]) {
      I.push(this.vert(_p.set((a * w) / 2, (b * h) / 2, 0), n, (x0 + (a * f > 0 ? cw - e : e)) / 2048, (y0 + (b > 0 ? e : ch - e)) / 1024));
    }
    this.quad(...I);
    return this;
  }

  build(skin = true) {
    const g = new THREE.BufferGeometry(), n = this.pos.length / 3;
    const u16 = (a) => { const o = new Uint16Array(a.length); for (let i = 0; i < a.length; i++) o[i] = Math.min(65535, Math.max(0, a[i] * 65535)); return o; };
    const u8 = (a) => { const o = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) o[i] = Math.min(255, Math.max(0, Math.round(a[i] * 255))); return o; };
    const col = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { col[i * 4] = this.col[i * 3]; col[i * 4 + 1] = this.col[i * 3 + 1]; col[i * 4 + 2] = this.col[i * 3 + 2]; col[i * 4 + 3] = 1; }
    const nr = new Int16Array(n * 4);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) nr[i * 4 + k] = Math.round(this.nrm[i * 3 + k] * 32767);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nr, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('color', new THREE.BufferAttribute(u16(col), 4, true));
    g.setAttribute('aSurf', new THREE.BufferAttribute(u8(this.surf), 4, true));
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1));
    if (!skin) return g;
    // 4 influences par exigence du squelette three ; les poids sont quantifiés avec une somme exacte de 255
    const w8 = u8(this.bw);
    for (let i = 0; i < n; i++) w8[i * 4] += 255 - (w8[i * 4] + w8[i * 4 + 1] + w8[i * 4 + 2] + w8[i * 4 + 3]);
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(this.bi), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(w8, 4, true));
    return g;
  }
}
export const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
// Courbe de Catmull-Rom échantillonnée : raccourci pour les conduites et les câbles.
export function curve(pts, n) {
  return new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : v3(p[0], p[1], p[2])))).getPoints(n);
}
