// Obstacles des circuits spatiaux, fixes ou mobiles. Chacun occupe des intervalles [centre, demi-largeur] de la bande de
// roulage à une abscisse donnée ; la même fonction du temps sert à l'image, aux chocs et à l'anticipation de l'IA.
//   { type, at, ... } dans def.movers :
//   fan       hélice d'un tube : arms bras, w = vitesse de rotation (rad/s)
//   pendulum  balancier : amp (fraction de la demi-piste), period
//   press     deux presses qui frappent en alternance la gauche et la droite : period
//   door      porte coulissante : gap (demi-ouverture, m), amp, period
//   arc       rideau d'arc électrique sur une moitié de la piste, qui change de côté : period
//   rock      bloc qui dérive : lat, amp (fractions), r, period
//   rib       côte du squelette (Ossuaria) : lat ; le maillage vient de panorama.js
//   spike     épine fixe plantée dans la surface : lat (fraction), r, h
import * as THREE from 'three';
import { toon, paint, mergeColored } from '../toon.js';
import { clamp, smoothstep, noise1, mulberry32 } from '../util.js';

const PI2 = Math.PI * 2, FAR = 900; // au-delà (m), un obstacle n'est plus dessiné
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

export class Movers {
  constructor(scene, track) {
    this.scene = scene; this.track = track; this.time = 0;
    this.items = []; this.meshes = []; this.b = []; this.pools = { rock: [], spike: [] };
    const col = this.col = { body: 0x4a4e58, warn: 0xc8862a, glow: 0xff5a2a, stone: 0x8a8078, stoneLayer: 'rock', ...track.theme.movers };
    this.steel = toon({ color: 0xffffff, vertexColors: true, layer: 'metalPainted', mapping: 'triplanar', roughness: 0.5, wear: 0.6 });
    this.glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(col.glow).multiplyScalar(2.4) });
    this.stone = toon({ color: col.stone, layer: col.stoneLayer, mapping: 'triplanar' });
    let k = 0;
    for (const d of track.def.movers || []) {
      const n = d.count || 1;
      for (let c = 0; c < n; c++, k++) this.add({ ...d, lat: Array.isArray(d.lat) ? d.lat[c % d.lat.length] : d.lat, i: (track.indexAt(d.at) + Math.round((c * (d.spacing || 90)) / track.step)) % track.N, k, c });
    }
    this.instances();
    this.sync();
  }

  mesh(geo, mat, cast = true) {
    const o = new THREE.Mesh(geo, mat); o.matrixAutoUpdate = false; o.castShadow = o.receiveShadow = cast; o.name = 'mover';
    this.scene.add(o); this.meshes.push(o);
    return o;
  }

  // nodes[] : pièces mobiles, still[] : pièces fixes (posées une fois pour toutes).
  add(m) {
    const t = this.track, rnd = mulberry32(m.k * 91 + 5), { body, warn } = this.col;
    m.s = m.i * t.step; m.e = t.width[m.i] / 2; m.wrap = t.wrapAt(m.i);
    m.period = m.period || 4; m.ph = m.phase ?? m.c * 0.37; m.nodes = []; m.still = [];
    const steel = (list) => m.nodes.push(this.mesh(mergeColored(list), this.steel)), glow = (list) => m.nodes.push(this.mesh(mergeColored(list), this.glow, false));
    if (m.type === 'fan') {
      const R = m.R = m.e / Math.PI, S = [], L = [];
      m.arms = m.arms || 3; m.w = m.w ?? 0.7; m.half = 2.3; m.dep = 2;
      // repère : centre du tube, +X vers la paroi où lat = 0, tournée de lat / R
      for (let a = 0; a < m.arms; a++) {
        const g = (a / m.arms) * PI2, put = (geo) => geo.translate(0, -R, 0).rotateZ(g);
        S.push(put(paint(new THREE.CylinderGeometry(1.1, 2.3, R - 1.2, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.55).translate(0, (R - 1.2) / 2, 0), body)), put(paint(box(4.3, 0.8, 2.7, 0, 0.6), warn)));
        for (const z of [-1.05, 1.05]) L.push(put(box(0.35, R - 5, 0.25, 0, R / 2, z)));
      }
      S.push(paint(new THREE.SphereGeometry(2.6, 16, 12).scale(1, 1, 1.5), body)); L.push(new THREE.TorusGeometry(2.75, 0.2, 6, 24));
      steel(S); glow(L);
    } else if (m.type === 'pendulum') {
      m.H = m.H || 46; m.amp = (m.amp ?? 0.62) * m.e; m.r = m.r || 5; m.half = m.r; m.dep = 1.6;
      const y = m.r + 0.5, blade = paint(new THREE.CylinderGeometry(m.r + 0.6, m.r + 0.6, 2.2, 28).rotateX(Math.PI / 2).translate(0, y, 0), warn);
      steel([paint(new THREE.CylinderGeometry(0.55, 0.8, m.H - y, 8).translate(0, (m.H + y) / 2, 0), body), blade, paint(new THREE.TorusGeometry(m.r + 0.7, 0.45, 6, 32).translate(0, y, 0), body), paint(new THREE.CylinderGeometry(1.7, 1.7, 2.9, 14).rotateX(Math.PI / 2).translate(0, y, 0), body)]);
      glow([-1.2, 1.2].map((z) => new THREE.TorusGeometry(m.r - 1.4, 0.26, 6, 28).translate(0, y, z)));
      this.gantry(m, m.H + 3);
    } else if (m.type === 'press') {
      m.half = m.e / 2 - 0.6; m.dep = 7; m.top = 15;
      const w = m.half * 2;
      for (const sd of [-1, 1]) steel([paint(box(w, 5, 13, 0, 2.9), body), paint(box(w + 0.3, 1.1, 13.3, 0, 0.75), warn), paint(new THREE.CylinderGeometry(1.5, 1.5, 22, 12).translate(-w * 0.28, 16, 0), body), paint(new THREE.CylinderGeometry(1.5, 1.5, 22, 12).translate(w * 0.28, 16, 0), body)]);
      for (const sd of [-1, 1]) glow([-6.75, 6.75].map((z) => box(w - 1.5, 0.45, 0.2, 0, 2.1, z)));
      this.gantry(m, 27);
    } else if (m.type === 'door') {
      m.gap = m.gap || 8; m.amp = (m.amp ?? 0.5) * m.e; m.dep = 1.4;
      const S = [], L = [];
      for (const sd of [-1, 1]) {
        const x = sd * (m.gap + m.e), edge = sd * m.gap;
        S.push(paint(box(m.e * 2, 15, 1.8, x, 7.5), body), paint(box(2.4, 15.05, 2.1, edge + sd * 1.9, 7.5), warn));
        for (let k = 0; k < 4; k++) S.push(paint(box(m.e * 2 - 6, 0.7, 2.5, x + sd * 2, 2 + k * 3.7), body));
        L.push(box(0.6, 15.1, 2.2, edge + sd * 0.3, 7.5));
      }
      steel(S); glow(L);
    } else if (m.type === 'arc') {
      m.soft = true; m.half = m.e / 2; m.dep = 1.2;
      m.mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { uT: { value: 0 }, uOn: { value: 0 }, uC: { value: new THREE.Color(this.col.glow) } },
        vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform float uT, uOn; uniform vec3 uC; varying vec2 v;
          float h(float x){ return fract(sin(x * 127.1) * 43758.5); } float n(float x){ float i = floor(x), f = fract(x); return mix(h(i), h(i + 1.0), f * f * (3.0 - 2.0 * f)); }
          void main(){ float a = 0.0; for (int k = 0; k < 5; k++) { float q = float(k), y = (q + 0.5) / 5.0 + (n(v.x * 9.0 + q * 17.0 + uT * 11.0) - 0.5) * 0.24 + (n(v.x * 31.0 - uT * 19.0 + q * 5.0) - 0.5) * 0.07; a += 0.006 / (abs(v.y - y) + 0.003); }
            float w = uOn < 0.99 ? 0.12 + 0.1 * sin(uT * 40.0) : 1.0; vec3 c = uC * (a * 1.2 + 0.18) * w * step(0.01, uOn); gl_FragColor = vec4(c, 1.0); }`,
      });
      m.nodes.push(this.mesh(new THREE.PlaneGeometry(m.half * 2, 8).translate(0, 4.2, 0), m.mat, false));
      const S = [], L = [];
      for (const x of [-m.e - 0.9, m.e + 0.9]) { S.push(paint(new THREE.CylinderGeometry(0.5, 0.9, 9.4, 8).translate(x, 4.7, 0), body)); for (let k = 0; k < 5; k++) S.push(paint(new THREE.CylinderGeometry(1.1, 1.1, 0.4, 10).translate(x, 1 + k * 1.7, 0), warn)); L.push(new THREE.SphereGeometry(0.9, 10, 8).translate(x, 9.8, 0)); }
      m.still.push(this.mesh(mergeColored(S), this.steel), this.mesh(mergeColored(L), this.glow, false));
    } else if (m.type === 'rock') {
      m.r = m.r || 5; m.half = m.dep = m.r * 0.9; m.lat0 = (m.lat || 0) * m.e; m.amp = (m.amp ?? 0) * m.e;
      m.axis = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(); m.a0 = rnd() * 6; m.spin = m.amp ? 0.5 + rnd() * 0.7 : 0;
      m.slot = this.pools.rock.push(m) - 1;
    } else if (m.type === 'rib') { // côte géante, dessinée par le panorama
      m.half = m.dep = 4.2; m.lat0 = (m.lat || 0) * m.e;
    } else if (m.type === 'spike') {
      m.r = m.r || 3; m.h = m.h || 16; m.half = m.dep = m.r; m.lat0 = (m.lat || 0) * m.e;
      m.slot = this.pools.spike.push(m) - 1;
    }
    this.items.push(m);
  }

  // Rochers et épines : une seule géométrie de rayon 1 par famille, dessinée en un appel.
  instances() {
    const make = (list, geo) => {
      if (!list.length) return null;
      const o = new THREE.InstancedMesh(geo, this.stone, list.length); o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.name = 'mover-rocks';
      this.scene.add(o); this.meshes.push(o); return o;
    };
    const rock = new THREE.IcosahedronGeometry(1, 4), p = rock.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), q = 0.9 + 0.24 * noise1(x * 2.6 + z * 1.2 + 4) + 0.1 * noise1(y * 5 + z * 3.4); p.setXYZ(i, x * q, y * q, z * q); }
    rock.computeVertexNormals();
    const spike = new THREE.ConeGeometry(1.15, 1, 10, 10).translate(0, 0.44, 0), q = spike.attributes.position;
    for (let i = 0; i < q.count; i++) { const y = Math.max(0, q.getY(i)); q.setXYZ(i, q.getX(i) * (1 + 0.12 * noise1(y * 12)), q.getY(i), q.getZ(i) + y * y * 1.9); } // courbée vers l'arrière
    spike.computeVertexNormals();
    this.rocks = make(this.pools.rock, rock); this.spikes = make(this.pools.spike, spike);
  }

  gantry(m, h) {
    const e = m.e + 3.4, { body, warn } = this.col, S = [paint(box(e * 2 + 4, 3, 4, 0, h), body), paint(box(e * 2 + 2, 0.8, 4.4, 0, h - 1.2), warn)];
    for (const x of [-e, e]) S.push(paint(box(2.4, h + 5, 3, x, h / 2 - 2.5), body), paint(box(3, 1.2, 3.6, x, h * 0.45), warn));
    m.still.push(this.mesh(mergeColored(S), this.steel));
  }

  // Intervalles occupés à l'instant t : out = [{ lat, half }], vide si le passage est libre.
  blocks(m, t, out) {
    out.length = 0;
    const u = t / m.period + m.ph, w = Math.sin(u * PI2);
    if (m.type === 'fan') for (let a = 0; a < m.arms; a++) out.push({ lat: this.track.wrapLat((m.w * t + m.ph * PI2 + (a / m.arms) * PI2) * m.R, m.wrap), half: m.half });
    else if (m.type === 'pendulum') out.push({ lat: m.amp * w, half: m.half });
    else if (m.type === 'press') { for (const sd of [-1, 1]) if (this.pressY(m, u, sd) < 0.42) out.push({ lat: (sd * m.e) / 2, half: m.half }); }
    else if (m.type === 'door') { const c = m.amp * w, l = m.e + 1; out.push({ lat: (c - m.gap - l) / 2, half: (c - m.gap + l) / 2 }, { lat: (c + m.gap + l) / 2, half: (l - c - m.gap) / 2 }); }
    else if (m.type === 'arc') { if (this.arcOn(u) === 1) out.push({ lat: (this.arcSide(u) * m.e) / 2, half: m.half }); }
    else out.push({ lat: m.lat0 + (m.amp || 0) * w, half: m.half });
    return out;
  }

  // Hauteur d'une presse (0 = posée, 1 = levée) : descente brutale, remontée lente, les deux côtés en alternance.
  pressY(m, u, sd) {
    const f = (((u + (sd > 0 ? 0.5 : 0)) % 1) + 1) % 1;
    return f < 0.52 ? 1 : f < 0.58 ? 1 - smoothstep(0.52, 0.58, f) : f < 0.76 ? 0 : smoothstep(0.76, 1, f);
  }
  arcSide(u) { return Math.floor(u) % 2 ? 1 : -1; }
  arcOn(u) { const f = u - Math.floor(u); return f < 0.18 ? 0 : f < 0.36 ? 0.5 : 1; }

  // Zones à éviter au moment où un pilote y arrivera (même format que Hazards.dangerAhead).
  dangerAhead(s, speed, out) {
    const L = this.track.length;
    for (const m of this.items) {
      let ds = m.s - s;
      if (ds < -L / 2) ds += L; else if (ds > L / 2) ds -= L;
      if (ds < -4 || ds > 210) continue;
      for (const b of this.blocks(m, this.time + Math.max(0, ds) / Math.max(25, speed), this.b)) out.push({ lat: b.lat, clear: b.half + 4.6, ds });
    }
    return out;
  }

  update(dt, eye) { this.time += dt; this.sync(eye); }

  // Place les pièces ; eye (facultatif) : ce qui est trop loin du regard n'est pas dessiné.
  sync(eye = null) {
    const t = this.track, q = this._q || (this._q = {}), L = this._l || (this._l = new THREE.Matrix4()), M = this._mm || (this._mm = new THREE.Matrix4()), B = this._b2 || (this._b2 = []), S = this._s || (this._s = new THREE.Vector3());
    const at = (s, lat, h, roll) => { t.pose(s, lat, h, q); M.makeBasis(q.R, q.U, q.T.negate()).setPosition(q.p); if (roll) M.multiply(L.makeRotationZ(roll)); return M; };
    const set = (o, s, lat, h, roll = 0) => { o.matrix.copy(at(s, lat, h, roll)); o.position.copy(q.p); o.matrixWorldNeedsUpdate = true; };
    for (const m of this.items) {
      if (!m.placed) { m.placed = true; for (const o of m.still) set(o, m.s, 0, 0); t.pose(m.s, 0, 0, q); m.pos = q.p.clone(); }
      if (m.nodes.length && eye) { const v = m.pos.distanceToSquared(eye) < FAR * FAR; for (const o of m.nodes) o.visible = v; for (const o of m.still) o.visible = v; if (!v) continue; }
      const u = this.time / m.period + m.ph;
      if (m.type === 'fan') { const a = m.w * this.time + m.ph * PI2; for (const o of m.nodes) set(o, m.s, 0, m.R - 0.01, a); }
      else if (m.type === 'pendulum') { const lat = m.amp * Math.sin(u * PI2), a = Math.asin(clamp(lat / m.H, -0.9, 0.9)), h = m.H * (1 - Math.cos(a)) + 0.4; for (const o of m.nodes) set(o, m.s, lat, h, a); }
      else if (m.type === 'press') [-1, 1].forEach((sd, j) => { const h = 0.2 + this.pressY(m, u, sd) * m.top; set(m.nodes[j], m.s, (sd * m.e) / 2, h); set(m.nodes[j + 2], m.s, (sd * m.e) / 2, h); });
      else if (m.type === 'door') { const c = m.amp * Math.sin(u * PI2); for (const o of m.nodes) set(o, m.s, c, 0); }
      else if (m.type === 'arc') { m.mat.uniforms.uT.value = this.time % 100; m.mat.uniforms.uOn.value = this.arcOn(u); set(m.nodes[0], m.s, (this.arcSide(u) * m.e) / 2, 0); }
      else if (m.type === 'rock') { at(m.s, m.lat0 + m.amp * Math.sin(u * PI2), m.fly ? 3 : m.r * 0.5); M.multiply(L.makeRotationAxis(m.axis, m.a0 + this.time * m.spin)); this.rocks.setMatrixAt(m.slot, M.scale(S.setScalar(m.r))); }
      else if (!m.done && m.type === 'spike') { m.done = true; at(m.s, m.lat0, 0); this.spikes.setMatrixAt(m.slot, M.scale(S.set(m.r, m.h, m.r))); this.spikes.instanceMatrix.needsUpdate = true; }
    }
    if (this.rocks) this.rocks.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const o of this.meshes) { this.scene.remove(o); o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); }
    for (const m of this.items) if (m.mat) m.mat.dispose();
    for (const k of ['steel', 'glow', 'stone']) this[k].dispose();
    this.meshes = []; this.items = [];
  }
}
