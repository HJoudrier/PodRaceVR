// Animation du pilote, entièrement procédurale : états (conduite, choc, réparation, victoire) fondus par poids, couches additives
// (regard dans le virage, inertie, chocs, respiration), cinématique inverse des bras jusqu'aux leviers, écharpe en tissu verlet.
import * as THREE from 'three';
import { RIG, POLE, solveElbow } from './podBody.js';
import { clamp, damp } from '../../util.js';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const _S = V(), _W = V(), _el = V(), _t = V(), _x = V(), _y = V(), _z = V(), _q = Q(), _e = new THREE.Euler(), _m = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0), POLES = [POLE(-1), POLE(1)], WRIST = 0.085;
const NECK = V().subVectors(RIG.head, RIG.chest), TIE = V().subVectors(RIG.scarf, RIG.chest);
const SH = [-1, 1].map((s) => new THREE.Vector3(s * RIG.shoulder.x, RIG.shoulder.y, RIG.shoulder.z).sub(RIG.chest));
// postures de la main droite hors des leviers : [position, orientation]
const REPAIR = [new THREE.Vector3(0.40, 0.30, 0.10), Q().setFromEuler(new THREE.Euler(-1.0, 0.3, 0.4))];
const FIST = [new THREE.Vector3(0.42, 1.12, 0.52), Q().setFromEuler(new THREE.Euler(1.5, 0, 0.25))];

// Base orthonormée dont Z va de a vers b (même convention que Kit.aim : la pose de repos coïncide).
function aim(a, b, up, out) {
  _z.subVectors(b, a).normalize(); _x.crossVectors(up, _z).normalize(); _y.crossVectors(_z, _x);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

export class PilotRig {
  constructor(bone) {
    this.chest = bone('chest'); this.head = bone('head');
    this.arm = ['L', 'R'].map((n, k) => ({ s: k ? 1 : -1, up: bone('upper' + n), fore: bone('fore' + n), hand: bone('hand' + n), lever: bone('lever' + n), a: 0 }));
    this.w = { hit: 0, repair: 0, win: 0 };        // poids des états (le reste : conduite)
    this.look = 0; this.lean = V(); this.jolt = V();
    this.n = RIG.scarfN;
    this.bones = Array.from({ length: this.n }, (_, i) => bone('scarf' + i));
    this.p = this.bones.map((b) => b.position.clone()); this.o = this.p.map((p) => p.clone());
  }

  levers(l, r, dt) {
    for (let k = 0; k < 2; k++) {
      const A = this.arm[k];
      A.a = damp(A.a, 0.30 - 0.68 * clamp(k ? r : l, 0, 1), 14, dt);
      A.lever.rotation.x = A.a;
    }
  }

  // st : état du glisseur ; s : cinématique (accélérations, chocs) ; body : le corps est affiché
  update(st, s, time, dt, body) {
    const w = this.w, shock = s.jolt.length();
    const state = st.finished ? 'win' : shock > 0.25 ? 'hit' : st.repairing ? 'repair' : 'drive';
    w.hit = damp(w.hit, state === 'hit' ? 1 : 0, state === 'hit' ? 22 : 4, dt);
    w.repair = damp(w.repair, state === 'repair' ? 1 : 0, 6, dt);
    w.win = damp(w.win, state === 'win' ? 1 : 0, 3.5, dt);

    // buste : inertie (ressort), anticipation du virage, recul du choc, respiration
    this.look = damp(this.look, st.steer, 7, dt);                // le regard précède l'inclinaison du glisseur
    this.lean.lerp(_t.set(s.acc.z * 0.0016, 0, s.acc.x * 0.0030 - st.bank * 0.35), 1 - Math.exp(-5 * dt));
    this.jolt.lerp(s.jolt, 1 - Math.exp(-18 * dt));
    const breath = Math.sin(time * 1.7) * 0.012;
    const px = clamp(this.lean.x, -0.22, 0.2) + breath - 0.05 * (st.speedFactor || 0) + clamp(this.jolt.z * 0.35, -0.35, 0.35) * w.hit - 0.13 * w.repair + 0.10 * w.win;
    const pz = clamp(this.lean.z, -0.3, 0.3) + clamp(this.jolt.x * 0.35, -0.3, 0.3) * w.hit - 0.10 * w.repair;
    const py = -this.look * 0.14 - 0.12 * w.repair;
    this.chest.rotation.set(px, py, pz);
    this.chest.position.copy(RIG.chest);
    const cq = this.chest.quaternion;
    // tête : suit la sortie du virage, compense le roulis, plonge vers le tableau pendant une réparation
    _t.copy(NECK).applyQuaternion(cq).add(RIG.chest);
    this.head.position.copy(_t);
    _e.set(-px * 0.7 + w.repair * -0.42 + w.win * 0.12 - clamp(this.jolt.z * 0.5, -0.4, 0.4) * w.hit + Math.sin(time * 0.9) * 0.02, -this.look * 0.50 - 0.35 * w.repair + Math.sin(time * 0.53) * 0.05 * (1 - Math.min(1, Math.abs(this.look) * 3)), -pz * 0.75 - this.look * 0.06 + clamp(this.jolt.x * 0.5, -0.4, 0.4) * w.hit);
    this.head.quaternion.setFromEuler(_e);

    // bras : la main épouse la poignée du levier ; la droite la quitte pour réparer ou saluer
    for (let k = 0; k < 2; k++) {
      const A = this.arm[k];
      _t.set(A.s * RIG.lever.x, RIG.lever.y + Math.cos(A.a) * RIG.grip, RIG.lever.z + Math.sin(A.a) * RIG.grip);
      _q.setFromAxisAngle(X, A.a);
      if (k === 1 && w.repair > 0.002) {
        _W.copy(REPAIR[0]); _W.x += Math.sin(time * 7.3) * 0.03; _W.y += Math.sin(time * 11.1) * 0.018; _W.z += Math.cos(time * 5.7) * 0.02;
        _t.lerp(_W, w.repair); _q.slerp(REPAIR[1], w.repair);
      }
      if (k === 1 && w.win > 0.002) {
        _W.copy(FIST[0]); _W.y += Math.abs(Math.sin(time * 5)) * 0.09;
        _t.lerp(_W, w.win); _q.slerp(FIST[1], w.win);
      }
      A.hand.position.copy(_t); A.hand.quaternion.copy(_q);
      _W.set(0, 0, WRIST).applyQuaternion(_q).add(_t);
      _S.copy(SH[k]).applyQuaternion(cq).add(RIG.chest);
      solveElbow(_S, _W, POLES[k], RIG.upper, RIG.fore, _el);
      A.up.position.copy(_S); aim(_S, _el, POLES[k], A.up.quaternion);
      A.fore.position.copy(_el); aim(_el, _W, POLES[k], A.fore.quaternion);
    }
    if (body) this.scarf(s, time, dt);
  }

  // Écharpe : chaîne de Verlet (vent relatif, gravité, longueur constante, carénage), reportée sur ses os.
  scarf(s, time, dt) {
    const { p, o, n } = this, h = Math.min(dt, 1 / 40), st = RIG.scarfStep;
    p[0].copy(TIE).applyQuaternion(this.chest.quaternion).add(RIG.chest);
    // vent apparent dans le repère de la nacelle : l'air défile vers +z
    const wx = clamp(-s.local.x * 0.25, -12, 12), wz = 5 + Math.min(42, Math.abs(s.local.z) * 0.32), wy = 1.5 - clamp(s.local.y * 0.2, -5, 5);
    for (let i = 1; i < n; i++) {
      const P = p[i], O = o[i], f = i / n;
      const gx = Math.sin(time * (9 + wz * 0.35) - i * 1.25) * (2 + wz * 0.55) * f, gy = Math.sin(time * (7 + wz * 0.3) - i * 1.05 + 1.3) * (1.5 + wz * 0.4) * f;
      const vx = (P.x - O.x) / h, vy = (P.y - O.y) / h, vz = (P.z - O.z) / h, c = 3.2;
      O.copy(P);
      P.x += clamp(vx, -20, 20) * h * 0.985 + ((wx - vx) * c + gx * c) * h * h;
      P.y += clamp(vy, -20, 20) * h * 0.985 + ((wy - vy) * c + gy * c - 9.8) * h * h;
      P.z += clamp(vz, -20, 20) * h * 0.985 + (wz - vz) * c * h * h;
    }
    for (let it = 0; it < 4; it++) {
      for (let i = 1; i < n; i++) {
        _t.subVectors(p[i], p[i - 1]);
        const L = _t.length() || 1e-4, k = (L - st) / L;
        if (i === 1) p[i].addScaledVector(_t, -k); else { p[i].addScaledVector(_t, -k * 0.5); p[i - 1].addScaledVector(_t, k * 0.5); }
      }
      for (let i = 1; i < n; i++) if (p[i].z < 1.95 && Math.abs(p[i].x) < 0.6) p[i].y = Math.max(p[i].y, 0.62 + 0.24 * clamp((0.36 - Math.abs(p[i].x)) * 5, 0, 1) * clamp((p[i].z - 0.9) * 6, 0, 1));
    }
    for (let i = 0; i < n; i++) {
      const b = this.bones[i];
      b.position.copy(p[i]);
      if (i < n - 1) aim(p[i], p[i + 1], UP, b.quaternion); else b.quaternion.copy(this.bones[i - 1].quaternion);
    }
  }
}
