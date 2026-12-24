// Corps rigides simplifiés : fragments d'épave (un os par fragment, un appel par explosion), plaques de carrosserie et éclats de roche
// (instanciés). Rebonds sur le sol analytique de la piste, frottement, mise au repos ; rien n'est dessiné ni calculé au repos complet.
import * as THREE from 'three';
import { T } from '../tier.js';
import { bake } from '../bake.js';
import { surfaceMaterial, mobileMaterial, updateProbe } from './surface.js';
import { Kit } from './meshkit.js';
import { wreckGeometry, SHARDS } from './podGeometry.js';

const LIFE = 9, G0 = 26;                       // durée de vie (s) ; gravité renforcée, comme celle des sauts du jeu
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _c = new THREE.Color(), _q0 = {};
const rnd = (a) => (Math.random() - 0.5) * 2 * a;

class Body {
  constructor() { this.p = new THREE.Vector3(); this.v = new THREE.Vector3(); this.w = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.r = 0.2; this.age = 1e9; this.rest = false; this.hint = -1; this.scale = 1; this.floor = 0; this.fume = 0; }
  spawn(x, y, z, r, hint) { this.p.set(x, y, z); this.r = r; this.age = 0; this.rest = false; this.hint = hint; this.q.identity(); this.scale = 1; this.fume = 0; }
}

class Debris {
  constructor() { this.scene = null; this.track = null; this.fx = null; this.wrecks = []; this.pools = null; }

  attach(scene, fx) { this.scene = scene; this.fx = fx; }

  setTrack(track) {
    this.clear();
    this.track = track;
    if (this.pools) this.pools.rock.tint = track.theme.rockColors;
  }

  ground(b) {
    const t = this.track;
    if (!t) return -1e4;
    const q = t.query(b.p.x, b.p.z, b.hint, _q0);
    b.hint = q.index;
    if (q.gap) return t.underY(q.index);
    return q.y - Math.min(1.2, Math.max(0, Math.abs(q.lateral) - q.width / 2) * 0.11);
  }

  // Intégration d'un corps ; renvoie la vitesse d'impact au sol (0 si aucun contact)
  step(b, h) {
    b.age += h;
    if (b.rest) return 0;
    b.v.y -= G0 * h;
    b.v.multiplyScalar(Math.exp(-0.25 * h));
    b.p.addScaledVector(b.v, h);
    const w = b.w.length();
    if (w > 0.01) b.q.premultiply(_q.setFromAxisAngle(_v.copy(b.w).divideScalar(w), w * h));
    b.floor = this.ground(b);
    const pen = b.floor + b.r * 0.6 - b.p.y;
    if (pen <= 0) return 0;
    b.p.y += pen;
    const hit = -b.v.y;
    if (hit <= 0) return 0;
    b.v.y = hit > 2.2 ? hit * 0.38 : 0;
    const f = Math.exp(-(hit > 2.2 ? 0.16 : 4.2 * h));                    // choc, puis glissement
    b.v.x *= f; b.v.z *= f;
    // roulement : la rotation tend vers celle d'un corps qui roule, avec un peu de chaos à chaque choc
    b.w.lerp(_v.set(b.v.z / b.r, 0, -b.v.x / b.r).clampLength(0, 16), 0.45);
    if (hit > 2.2) b.w.x += rnd(3), b.w.y += rnd(3), b.w.z += rnd(3);
    if (b.v.lengthSq() < 0.5 && hit < 2.2) b.rest = true;
    return hit;
  }

  // ---------------------------------------------------------------- épaves
  // Fait éclater un glisseur : vitesses radiales depuis le cœur de l'explosion + élan du glisseur.
  wreck(pod, vel) {
    if (!this.scene || !this.fx) return;
    let w = this.wrecks.find((x) => x.pod === pod);
    if (!w) {
      const { geo, shards, inv } = wreckGeometry(pod.look);
      const bones = shards.map(() => new THREE.Bone()), mat = surfaceMaterial({ side: THREE.DoubleSide });
      const mesh = new THREE.SkinnedMesh(geo, mat), group = new THREE.Group();
      for (const b of bones) group.add(b);
      mesh.bind(new THREE.Skeleton(bones, inv), new THREE.Matrix4());
      mesh.frustumCulled = false; mesh.castShadow = true;
      group.add(mesh);
      w = { pod, group, mesh, bones, shards, mat, bodies: shards.map(() => new Body()), age: 0, probed: false };
      this.wrecks.push(w);
    }
    this.scene.add(w.group);
    w.age = 0; w.probed = false; w.mat.userData.heat.value = 1;
    pod.root.updateMatrix();
    const M = pod.root.matrix, hint = -1;
    w.shards.forEach((s, i) => {
      const b = w.bodies[i];
      _v.copy(s.c).applyMatrix4(M);
      b.spawn(_v.x, _v.y, _v.z, s.r, i ? w.bodies[0].hint : hint);
      if (!i) this.ground(b);
      b.q.setFromRotationMatrix(M);
      // impulsion : deux foyers (réacteurs) et la nacelle, plus forte pour les petits morceaux
      const k = 9 + 11 / (0.5 + s.r);
      b.v.set(s.c.x + rnd(1.2), Math.abs(s.c.y) + 0.8 + Math.random() * 1.8, s.c.z < -2 ? s.c.z + 7.2 + rnd(1.5) : s.c.z - 3 + rnd(1.5)).normalize().multiplyScalar(k * (0.45 + Math.random() * 0.75)).applyQuaternion(b.q);
      b.v.addScaledVector(vel, 0.62 + Math.random() * 0.25);
      b.w.set(rnd(11), rnd(11), rnd(11));
      b.fume = i % 4 === 0 ? 1 : 0;           // un fragment sur quatre traîne du feu et de la fumée
    });
    this.pose(w);
  }

  pose(w) {
    const sink = Math.max(0, w.age - LIFE + 1.2) / 1.2;
    for (let i = 0; i < SHARDS; i++) {
      const b = w.bodies[i], o = w.bones[i];
      o.position.copy(b.p); o.position.y -= sink * b.r * 2.2; o.quaternion.copy(b.q);
    }
  }

  // Le glisseur est libéré (fin de course) : son épave aussi.
  forget(pod) {
    const i = this.wrecks.findIndex((w) => w.pod === pod);
    if (i < 0) return;
    const w = this.wrecks[i];
    w.group.removeFromParent(); w.mesh.skeleton.dispose(); w.mat.dispose();
    this.wrecks.splice(i, 1);
  }

  // ---------------------------------------------------------------- éclats instanciés
  build() {
    const K = new Kit();
    K.mat(0xffffff, 0.42, 0);
    // plaque de capot : tôle courbe à bords roulés, vue des deux côtés
    K.grid(6, 5, (i, j, o) => { const a = (i / 6 - 0.5) * 1.5, e = i === 0 || i === 6 || j === 0 || j === 5 ? 0.05 : 0; return o.set(Math.sin(a) * (0.62 - e), Math.cos(a) * (0.62 - e) - 0.5, (j / 5 - 0.5) * 0.85); }, { uv: (u, v) => [u * 0.22, 0.01 + v * 0.37], wear: (i, j) => (i === 0 || i === 6 || j === 0 || j === 5 ? 1 : 0), flip: true });
    const plate = K.build(false);
    // éclat de roche : icosaèdre facetté, déformé
    const rock = new THREE.IcosahedronGeometry(0.5, 1), P = rock.attributes.position;
    for (let i = 0; i < P.count; i++) { _v.fromBufferAttribute(P, i); const n = 0.72 + 0.4 * Math.abs(Math.sin(_v.x * 9.1 + 1) * Math.cos(_v.y * 7.7) + Math.sin(_v.z * 8.3)) * 0.6; P.setXYZ(i, _v.x * n, _v.y * n * 0.72, _v.z * n); }
    rock.computeVertexNormals();
    const mk = (geo, mat, n) => {
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.setColorAt(0, _c.set(0xffffff));
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
      mesh.frustumCulled = false; mesh.visible = false; mesh.castShadow = true;
      this.scene.add(mesh);
      return { mesh, bodies: Array.from({ length: n }, () => new Body()), next: 0, tint: null, probed: false };
    };
    const n = T.particles;
    this.pools = {
      plate: mk(plate, surfaceMaterial({ side: THREE.DoubleSide }), 14),
      rock: mk(rock, mobileMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, layer: 'rock', mapping: 'triplanar', probe: true }), Math.round(24 + 40 * n)),
    };
    if (this.track) this.pools.rock.tint = this.track.theme.rockColors;
  }

  spawn(kind, x, y, z, r, hint, color) {
    if (!this.pools) this.build();
    const pool = this.pools[kind], i = pool.next;
    pool.next = (i + 1) % pool.bodies.length;
    const b = pool.bodies[i];
    b.spawn(x, y, z, r, hint);
    b.q.set(Math.random(), Math.random(), Math.random(), Math.random()).normalize();
    pool.mesh.setColorAt(i, _c.set(color)); pool.mesh.instanceColor.needsUpdate = true;
    pool.mesh.visible = true;
    return b;
  }

  // Pièce de carrosserie arrachée à pleine vitesse
  plate(pos, vel, color, size) {
    if (!this.scene) return;
    const b = this.spawn('plate', pos.x, pos.y, pos.z, 0.3 * size, -1, color);
    b.scale = 0.75 + size * 0.5;
    b.v.copy(vel).multiplyScalar(0.8); b.v.x += rnd(6); b.v.y += 5 + Math.random() * 6; b.v.z += rnd(6);
    b.w.set(rnd(14), rnd(10), rnd(14));
    if (this.fx) this.fx.sparks(pos, null, 10, 16);
  }

  // Gerbe d'éclats de roche autour d'un point d'impact ; vel : vitesse du glisseur, transmise en partie
  rocks(pos, vel, n, size = 0.35, speed = 12) {
    if (!this.scene) return;
    const cols = (this.pools && this.pools.rock.tint) || (this.track && this.track.theme.rockColors) || [0x8a7a68];
    const k = Math.max(2, Math.round(n * (0.4 + 0.6 * T.particles)));
    for (let i = 0; i < k; i++) {
      const r = size * (0.25 + Math.random() * Math.random() * 1.1), b = this.spawn('rock', pos.x + rnd(0.5), pos.y + rnd(0.5), pos.z + rnd(0.5), r * 0.5, -1, cols[i % cols.length]);
      b.scale = r;
      b.v.set(rnd(speed), speed * (0.25 + Math.random() * 0.7), rnd(speed));
      if (vel) b.v.addScaledVector(vel, 0.25 + Math.random() * 0.3);
      b.w.set(rnd(12), rnd(12), rnd(12));
    }
  }

  update(dt) {
    if (!dt) return;
    const h = Math.min(dt, 0.04), fx = this.fx;
    for (const w of this.wrecks) {
      if (!w.group.parent) continue;
      w.age += h;
      if (w.age > LIFE) { w.group.removeFromParent(); continue; }
      w.mat.userData.heat.value = Math.max(0, 1.1 - w.age * 0.5);
      for (const b of w.bodies) {
        const hit = this.step(b, h);
        if (hit > 7 && b.r > 0.35) { _v.copy(b.p); _v.y = b.floor + 0.1; fx.skid(_v, b.v); }
        if (b.fume && w.age < 6.5) {
          b.fume += h * (b.rest ? 7 : 16) * T.particles;
          while (b.fume > 2) { b.fume -= 1; fx.trail(b.p, b.v, w.age < 2.2, b.floor); }
        }
      }
      const c = w.bodies[0].p;
      updateProbe(w.mat, bake, c.x, c.y, c.z, w.probed ? 0.1 : 1); w.probed = true;
      this.pose(w);
    }
    if (!this.pools) return;
    for (const k in this.pools) {
      const pool = this.pools[k];
      if (!pool.mesh.visible) continue;
      let alive = null;
      for (let i = 0; i < pool.bodies.length; i++) {
        const b = pool.bodies[i];
        if (b.age > LIFE + 0.5) continue;
        this.step(b, h);
        const f = b.age > LIFE - 1 ? Math.max(0, LIFE - b.age) : 1;
        if (b.age < LIFE) alive = b;
        pool.mesh.setMatrixAt(i, _m.compose(b.p, b.q, _s.setScalar(Math.max(1e-4, b.scale * f))));
      }
      pool.mesh.instanceMatrix.needsUpdate = true;
      if (!alive) { pool.mesh.visible = false; pool.probed = false; continue; }
      updateProbe(pool.mesh.material, bake, alive.p.x, alive.p.y + 0.5, alive.p.z, pool.probed ? 0.15 : 1); pool.probed = true;
    }
  }

  clear() {
    for (const w of this.wrecks) w.group.removeFromParent();
    if (this.pools) for (const k in this.pools) {
      const pool = this.pools[k];
      pool.mesh.visible = false;
      pool.bodies.forEach((b, i) => { b.age = 1e9; pool.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0)); });
    }
  }
}
export const debris = new Debris();
