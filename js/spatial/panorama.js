// Panoramas des circuits spatiaux : un grand décor par planète, choisi par theme.panorama. Chacun ajoute quelques maillages
// (peu d'appels de rendu) et une fonction d'animation. Aucune incidence sur la course.
import * as THREE from 'three';
import { toon, paint, mergeColored } from '../toon.js';
import { G } from '../gfx/shared.js';
import { T } from '../gfx/tier.js';
import { uAtm, fogGLSL } from '../gfx/atmosphere/fog.js';
import { noiseTexture } from '../gfx/atmosphere/noise.js';
import { clamp, lerp, mulberry32, noise1, smoothstep } from '../util.js';
import { buildFalls } from './cliff.js';

const PI2 = Math.PI * 2;
const lite = () => T.name === 'basse' || T.name === 'vr'; // paliers comptés en triangles
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const TONE = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

// Matériau maison, embrumé comme le reste du monde. vert : modifie `p` (position locale) ; frag : calcule `c` (rvb) et `a`.
export function fx({ vert = '', pars = '', frag, uniforms = {}, fog = true, ...opts }) {
  return new THREE.ShaderMaterial({
    fog: false, ...opts,
    uniforms: { uAtm, uTime: G.uTime, uSunDir: G.uSunDir, uSunColor: G.uSunColor, tNoise: { value: noiseTexture() }, ...uniforms },
    vertexShader: `uniform float uTime; varying vec2 vUv; varying vec3 vW, vN, vL; varying vec4 vI; ${pars}
      attribute vec4 aI;
      void main() { vec3 p = position, n = normal; vUv = uv; vL = position; vI = aI; ${vert}
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = m * instanceMatrix;
        #endif
        vec4 w = m * vec4(p, 1.0); vW = w.xyz; vN = normalize(mat3(m) * n); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uSunDir, uSunColor; uniform sampler2D tNoise; varying vec2 vUv; varying vec3 vW, vN, vL; varying vec4 vI; ${pars} ${fogGLSL}
      void main() { vec3 c = vec3(0.0); float a = 1.0; vec3 E = normalize(cameraPosition - vW); ${frag}
        ${fog ? `vec3 fT, fS; atmFog(vW - cameraPosition, cameraPosition.y, fT, fS); c = c * fT${opts.blending === THREE.AdditiveBlending ? '' : ' + fS'};` : ''}
        gl_FragColor = vec4(c, a); ${TONE} }`,
  });
}

class Panorama {
  constructor(scene, track) {
    this.scene = scene; this.track = track; this.group = new THREE.Group(); this.group.name = 'panorama'; this.ticks = [];
    scene.add(this.group);
  }
  add(geo, mat, o = {}) { const m = Object.assign(new THREE.Mesh(geo, mat), o); this.group.add(m); return m; }
  many(geo, mat, n, place, moving = false) {
    const m = new THREE.InstancedMesh(geo, mat, n), M = new THREE.Matrix4(); m.frustumCulled = false;
    for (let k = 0; k < n; k++) m.setMatrixAt(k, place(k, M));
    if (moving) m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(m); return m;
  }
  steel(c = 0xffffff, layer = 'metalPainted', extra = {}) { return toon({ color: c, vertexColors: true, layer, mapping: 'triplanar', roughness: 0.55, wear: 0.5, ...extra }); }
  glow(c, k = 2.2) { return new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) }); }
  // distance horizontale à la piste
  clear(x, z) { const t = this.track; let d = 1e9; for (let i = 0; i < t.N; i += 6) d = Math.min(d, (t.px[i] - x) ** 2 + (t.pz[i] - z) ** 2); return Math.sqrt(d); }
  // boîte englobante horizontale de la piste
  span() { const t = this.track, m = (a, f) => a.reduce((x, y) => f(x, y)); return { x0: m(t.px, Math.min), x1: m(t.px, Math.max), z0: m(t.pz, Math.min), z1: m(t.pz, Math.max) }; }
  update(dt, eye) { for (const f of this.ticks) f(G.uTime.value, dt, eye); }
  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); if (o.material && !o.material.userData.shared) o.material.dispose(); });
  }
}

const instanced = (geo, data) => { const g = geo; g.setAttribute('aI', new THREE.InstancedBufferAttribute(new Float32Array(data), 4)); return g; };
const place = (() => { const q = new THREE.Quaternion(), e = new THREE.Euler(), s = V(), p = V(); return (M, x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) => M.compose(p.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz, 'YXZ')), s.set(sx, sy, sz)); })();

// Bloc rocheux allongé vers le haut, de rayon et hauteur 1.
function spireGeometry(seed, detail = 14) {
  const g = new THREE.CylinderGeometry(0.16, 1, 1, 16, detail, false).translate(0, 0.5, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), k = 1 + 0.34 * noise1(Math.cos(a) * 2.1 + y * 3 + seed) + 0.3 * noise1(Math.sin(a) * 2.6 + y * 5.3 + seed * 2) + 0.14 * noise1(y * 17 + a);
    p.setXYZ(i, x * k + 0.12 * Math.sin(y * 4 + seed), y, z * k + 0.12 * Math.cos(y * 3.4 + seed));
  }
  g.computeVertexNormals(); return g;
}

// ------------------------------------------------------------------- Nerevoss : l'abysse
function abyss(P) {
  const t = P.track, rnd = mulberry32(9), floor = t.elevated.floorY, lod = T.name === 'basse' ? 0.4 : lite() ? 0.65 : 1;
  // l'eau elle-même : remplace le ciel ; puits de lumière tombant de la surface, noir en dessous
  const water = P.add(new THREE.SphereGeometry(4000, 32, 20), fx({
    side: THREE.BackSide, depthWrite: false, fog: false,
    frag: `vec3 d = -E; vec3 h = atmHorizon(vec3(d.x, 0.0, d.z)); float up = max(0.0, d.y);
      vec2 q = d.xz / (d.y + 0.35); float r = texture2D(tNoise, q * 0.35 + vec2(uTime * 0.004, 0.0)).a * texture2D(tNoise, q * 0.21 - vec2(0.0, uTime * 0.005)).a;
      c = h * mix(1.0, 0.28, smoothstep(0.0, -0.5, d.y)) + vec3(0.03, 0.26, 0.33) * up * up * (0.25 + r * 2.4);`,
  }), { renderOrder: 905, frustumCulled: false });
  P.ticks.push((_, dt, eye) => water.position.copy(eye));
  // monts sous-marins et cheminées
  const rock = toon({ color: 0x3a5058, layer: 'rock', mapping: 'triplanar' }), sp = P.span();
  for (let v = 0; v < 2; v++) P.many(spireGeometry(v * 7 + 1, lite() ? 8 : 14), rock, 34, (k, M) => {
    let x, z, r, g = 0; do { x = lerp(sp.x0 - 420, sp.x1 + 420, rnd()); z = lerp(sp.z0 - 420, sp.z1 + 420, rnd()); r = 34 + rnd() * 70; } while (P.clear(x, z) < r * 1.3 + 46 && g++ < 40);
    return place(M, x, floor - 4, z, rnd() * 6, r, g > 39 ? 40 : 90 + rnd() * 330, r * (0.8 + rnd() * 0.4));
  });
  // forêt de tiges luminescentes sur les monts et le fond
  const n = Math.round(900 * lod), stalk = new THREE.CylinderGeometry(0.35, 0.8, 1, 4, 5, true).translate(0, 0.5, 0), I = [];
  for (let k = 0; k < n; k++) I.push(rnd(), 0.4 + rnd(), rnd() * 6, rnd());
  P.many(instanced(stalk, I), fx({
    vert: 'float s = p.y * p.y * 7.0; p.x += sin(uTime * 0.8 + aI.z + p.y * 2.0) * s; p.z += cos(uTime * 0.6 + aI.z) * s; ',
    frag: 'vec3 g = mix(vec3(0.05, 0.9, 0.75), mix(vec3(0.55, 0.25, 1.0), vec3(1.0, 0.35, 0.6), step(0.8, vI.x)), step(0.5, vI.x)); c = mix(vec3(0.01, 0.04, 0.05), g * 1.7, smoothstep(0.55, 1.0, vL.y) * (0.65 + 0.35 * sin(uTime * 1.3 + vI.z)));',
  }), n, (k, M) => { const i = Math.floor(rnd() * t.N), lat = (rnd() < 0.5 ? -1 : 1) * (8 + rnd() * 170), h = 20 + rnd() * 70; return place(M, t.px[i] + t.rx[i] * lat, floor, t.pz[i] + t.rz[i] * lat, rnd() * 6, 1 + rnd() * 1.6, h); });
  // méduses
  const jn = Math.round(120 * lod), prof = []; for (let a = 0; a <= 10; a++) { const u = (a / 10) * 1.9; prof.push(new THREE.Vector2(Math.sin(u) * (1 + 0.1 * u), Math.cos(u) * 0.85)); }
  const bell = new THREE.LatheGeometry(prof, lite() ? 10 : 18), legs = Array.from({ length: lite() ? 4 : 7 }, (_, k) => new THREE.PlaneGeometry(0.12, 4.4, 1, lite() ? 6 : 10).translate(0, -2.3, 0).rotateY(k).translate(Math.cos(k * 0.9) * 0.62, 0, Math.sin(k * 0.9) * 0.62));
  const jelly = mergeUV([bell, ...legs]), J = [], jp = [];
  for (let k = 0; k < jn; k++) { J.push(rnd(), 0.6 + rnd() * 0.8, rnd() * 6.28, 0); const i = Math.floor(rnd() * t.N), a = rnd() * PI2, d = 30 + rnd() * 90; jp.push([t.px[i] + t.rx[i] * Math.cos(a) * d, t.py[i] + Math.sin(a) * d + 20, t.pz[i] + t.rz[i] * Math.cos(a) * d, 3 + rnd() * rnd() * 11]); }
  const jm = P.many(instanced(jelly, J), fx({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vert: 'float b = sin(uTime * aI.y * 2.0 + aI.z), low = max(0.0, -p.y); p.xz *= 1.0 + 0.14 * b * (1.0 - smoothstep(0.0, 1.0, p.y)); p.x += sin(uTime * 1.4 + p.y * 1.7 + aI.z) * low * 0.13; p.y += b * 0.35;',
    frag: 'vec3 g = mix(vec3(0.2, 0.75, 1.0), mix(vec3(1.0, 0.35, 0.75), vec3(0.45, 1.0, 0.7), step(0.7, vI.x)), step(0.4, vI.x)); float f = pow(1.0 - abs(dot(normalize(vN), E)), 1.6); c = g * (0.1 + f * 0.9) * (vL.y < -0.9 ? 0.35 : 0.8);',
  }), jn, (k, M) => place(M, ...jp[k].slice(0, 3), 0, jp[k][3]), true);
  // léviathans lumineux qui longent le tube
  const body = whaleGeometry(), W = [], wn = 5; for (let k = 0; k < wn; k++) W.push(rnd(), 0.8 + rnd() * 0.4, rnd() * 6, 0);
  const wm = P.many(instanced(body, W), fx({
    vert: 'float zz = position.z; float amp = smoothstep(0.35, -1.0, zz); p.y += sin(uTime * 0.9 * aI.y + aI.z + zz * 2.6) * amp * 0.11; float fin = smoothstep(0.2, 0.6, abs(p.x)); p.y += sin(uTime * 0.8 + aI.z) * fin * 0.12;',
    frag: `float s = texture2D(tNoise, vL.xz * vec2(2.3, 1.7) + vI.x).g, dots = smoothstep(0.8, 0.9, s) + smoothstep(0.03, 0.0, abs(abs(vL.x) - 0.1 - 0.03 * sin(vL.z * 9.0))) * step(0.02, vL.y) * step(vL.z, 0.85);
      float rim = pow(1.0 - max(0.0, dot(normalize(vN), E)), 3.0); vec3 g = mix(vec3(0.15, 0.95, 0.85), vec3(0.5, 0.45, 1.0), vI.x);
      c = vec3(0.012, 0.045, 0.06) * (0.6 + 0.8 * max(0.0, vN.y)) + g * (dots * (0.7 + 0.5 * sin(uTime * 2.0 + vL.z * 8.0 + vI.z)) + rim * 0.16);`,
  }), wn, (k, M) => M.identity(), true);
  const M = new THREE.Matrix4(), S = V(), q = {};
  const ws = Array.from({ length: wn }, (_, k) => ({ s: (k + 0.35) / wn, v: 16 + rnd() * 10, a: lerp(-0.5, 0.9, rnd()), d: 72 + rnd() * 34, L: 44 + rnd() * 26 }));
  P.ticks.push((time) => {
    ws.forEach((w, k) => {
      t.pose(w.s * t.length + time * w.v, 0, 0, q); const sd = k % 2 ? 1 : -1;
      const x = q.p.x + t.rx[q.i] * Math.cos(w.a) * w.d * sd, z = q.p.z + t.rz[q.i] * Math.cos(w.a) * w.d * sd, y = Math.max(floor + 60, q.p.y + Math.sin(w.a) * w.d + 12 * Math.sin(time * 0.1 + k));
      M.makeRotationFromEuler(new THREE.Euler(0, Math.atan2(t.tx[q.i], t.tz[q.i]), 0.1 * Math.sin(time * 0.3 + k))).scale(S.setScalar(w.L)).setPosition(x, y, z); wm.setMatrixAt(k, M);
    });
    wm.instanceMatrix.needsUpdate = true;
    jp.forEach((j, k) => jm.setMatrixAt(k, place(M, j[0], j[1] + Math.sin(time * 0.2 + k) * 6, j[2], k, j[3]))); jm.instanceMatrix.needsUpdate = true;
  });
  // hangar de départ : voûte de verre nervurée, fermée par deux membranes d'énergie
  const RX = 92, RY = 58, L0 = -330, L1 = 175, arch = (rx, ry, z, r) => { const pts = Array.from({ length: 33 }, (_, a) => V(Math.cos((a / 32) * Math.PI) * rx, Math.sin((a / 32) * Math.PI) * ry - 6, z)); return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, r, 6); };
  const ribs = []; for (let z = L0; z <= L1 + 1; z += (L1 - L0) / 12) ribs.push(paint(arch(RX, RY, z, 1.3), 0x54707c));
  for (let a = 1; a < 8; a++) { const g = (a / 8) * Math.PI; ribs.push(paint(box(0.9, 0.9, L1 - L0, Math.cos(g) * RX, Math.sin(g) * RY - 6, (L0 + L1) / 2), 0x3a5058)); }
  for (const x of [-RX, RX]) ribs.push(paint(box(5, 4, L1 - L0, x, -6, (L0 + L1) / 2), 0x3a5058));
  P.add(mergeColored(ribs), P.steel());
  P.add(box(RX * 2 + 6, 1.4, L1 - L0, 0, -7.6, (L0 + L1) / 2), toon({ color: 0x34464e, layer: 'metal', mapping: 'triplanar' }));
  const shell = new THREE.CylinderGeometry(1, 1, L1 - L0, 48, 1, true, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).scale(1, 1, 1);
  const film = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending };
  { const p = shell.attributes.position; for (let i = 0; i < p.count; i++) { const g = Math.atan2(p.getY(i), p.getX(i)); p.setXYZ(i, Math.cos(g) * RX, Math.abs(Math.sin(g)) * RY - 6, p.getZ(i) + (L0 + L1) / 2); } shell.computeVertexNormals(); }
  P.add(shell, fx({ ...film, frag: 'float f = pow(1.0 - abs(dot(normalize(vN), E)), 3.0); c = vec3(0.1, 0.45, 0.5) * (0.05 + f * 0.6);' }));
  for (const z of [L0, L1]) {
    const s = new THREE.Shape(); s.absellipse(0, -6, RX, RY, 0, Math.PI, false);
    P.add(new THREE.ShapeGeometry(s, 40).translate(0, 0, z), fx({ ...film, frag: 'vec2 r = vec2(1.0, 1.732), h = vL.xy * 0.13, g1 = mod(h, r) - r * 0.5, g2 = mod(h - r * 0.5, r) - r * 0.5, g = abs(dot(g1, g1) < dot(g2, g2) ? g1 : g2); float e = smoothstep(0.43, 0.5, max(dot(g, vec2(0.5, 0.866)), g.x)), n = texture2D(tNoise, vL.xy * 0.006 + uTime * 0.02).r; c = vec3(0.12, 0.8, 0.75) * (0.03 + e * 0.12 + n * n * 0.22);' }));
  }
}

// Fusion avec uv (les géométries doivent toutes être indexées).
function mergeUV(list) {
  const P = [], N = [], U = [], I = []; let o = 0;
  for (const g of list) { P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); U.push(...g.attributes.uv.array); for (const i of g.index.array) I.push(i + o); o += g.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); return g;
}

// Cétacé géant : longueur 2 (tête en +Z), nageoires et queue horizontale.
function whaleGeometry() {
  const pts = []; for (let k = 0; k <= 34; k++) { const u = k / 34, r = 0.235 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + u * 0.98)), 0.62) * (1 - 0.74 * smoothstep(0.42, 1, u)); pts.push(new THREE.Vector2(Math.max(0.002, r), 1 - 2 * u)); }
  const body = new THREE.LatheGeometry(pts, 22).rotateX(Math.PI / 2).scale(1, 0.86, 1), p = body.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, p.getY(i) * (1 + 0.25 * smoothstep(0, 0.6, p.getZ(i))));
  body.computeVertexNormals();
  const fin = (sx, sz, x, y, z, ry, rz) => new THREE.SphereGeometry(1, 14, 8).scale(sx, 0.022, sz).translate(sx * 0.85, 0, 0).rotateY(ry).rotateZ(rz).translate(x, y, z), out = [body];
  for (const s of [0, 1]) { const f = [fin(0.34, 0.1, 0.14, -0.1, 0.36, 0.5, -0.25), fin(0.26, 0.12, 0, 0.0, -0.94, 0.55, 0.05)]; for (const g of f) { if (s) { g.scale(-1, 1, 1); const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; } out.push(g); } }
  return mergeUV(out);
}

// ------------------------------------------------------------------- Orbéa : l'orbite
function orbit(P) {
  const t = P.track, rnd = mulberry32(21), A = 0xc4ccd6, B = 0x7a8494, C = 0xd08a3a;
  // station : grande roue habitée qui tourne au centre du ruban, moyeu, panneaux solaires
  const wheel = new THREE.Group(), R = 205, S = [], L = [];
  S.push(paint(new THREE.TorusGeometry(R, 15, 12, lite() ? 60 : 96), A), paint(new THREE.TorusGeometry(R + 13, 4, 8, 96), B), paint(new THREE.TorusGeometry(R * 0.55, 6, 10, 72), B));
  for (let k = 0; k < 6; k++) { const g = (k / 6) * PI2, put = (q) => q.rotateZ(g); S.push(put(paint(new THREE.CylinderGeometry(5, 7, R, 10).translate(0, R / 2, 0), k % 2 ? A : B)), put(paint(box(30, 26, 40, 0, R, 0), k % 2 ? C : B)), put(paint(box(13, 40, 18, 0, R * 0.55, 0), A))); }
  for (let k = 0; k < 220; k++) { const g = rnd() * PI2, z = rnd() < 0.5 ? 15.1 : -15.1, a = (rnd() - 0.5) * 12; L.push(box(3 + rnd() * 6, 1.2, 0.5, 0, 0, 0).translate(0, R + a, z * Math.sqrt(Math.max(0.05, 1 - (a / 15) ** 2))).rotateZ(g)); }
  wheel.add(new THREE.Mesh(mergeColored(S), P.steel()), new THREE.Mesh(mergeColored(L), P.glow(0xffd9a0, 2.6)));
  const tilt = new THREE.Group(); tilt.add(wheel); tilt.position.set(20, 150, 0); tilt.rotation.set(-1.15, 0.5, 0); P.group.add(tilt);
  const H = [paint(new THREE.CylinderGeometry(26, 26, 170, 20).rotateX(Math.PI / 2), A), paint(new THREE.CylinderGeometry(17, 34, 60, 20).rotateX(Math.PI / 2).translate(0, 0, 112), B), paint(new THREE.SphereGeometry(34, 24, 16).translate(0, 0, -100), A), paint(new THREE.CylinderGeometry(4, 4, 260, 8).rotateX(Math.PI / 2).translate(0, 0, 230), B)];
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { H.push(paint(box(150, 1.6, 46, s * 104, 0, 190 + k * 56), 0x22386a), paint(box(156, 2.4, 2, s * 104, 0, 190 + k * 56), A)); }
  const HL = []; for (let k = 0; k < 90; k++) { const g = rnd() * PI2; HL.push(box(1.4, 0.6, 3 + rnd() * 5, 0, 26.1, (rnd() - 0.5) * 150).rotateZ(g)); } HL.push(new THREE.SphereGeometry(5, 12, 8).translate(0, 0, 362));
  tilt.add(new THREE.Mesh(mergeColored(H), P.steel()), new THREE.Mesh(mergeColored(HL), P.glow(0x9fd8ff, 2.6)));
  P.ticks.push((time) => { wheel.rotation.z = time * 0.05; });
  // ceinture d'astéroïdes
  const rock = toon({ color: 0x8a8078, layer: 'rock', mapping: 'triplanar' });
  const boulder = (detail) => {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.85 + 0.3 * noise1(x * 1.9 + z + 3) + 0.22 * noise1(y * 2.7 + x) + 0.1 * noise1(z * 7 + y * 5); p.setXYZ(i, x * k * 1.25, y * k * 0.85, z * k); }
  g.computeVertexNormals(); return g;
  };
  const n = T.name === 'basse' ? 110 : lite() ? 170 : 240, big = 40, list = [];
  for (let k = 0; k < n; k++) {
    const a = rnd() * PI2; let r, y, s, x, z, e = 0;
    do { r = 260 + rnd() * rnd() * 1900; y = 90 + (rnd() - 0.5) * 620; s = 5 + rnd() ** 3 * 62; x = Math.cos(a) * r; z = Math.sin(a) * r; } while (P.clear(x, z) < s * 1.4 + 60 && Math.abs(y - 90) < 200 + s && e++ < 30);
    list.push({ x, y: e > 29 ? y + 400 : y, z, s, a: rnd() * 6, w: (rnd() - 0.5) * 0.12 });
  }
  list.sort((a, b) => b.s - a.s); // les plus gros en maillage fin
  const M = new THREE.Matrix4(), at = (o, m, w = 0) => place(m, o.x, o.y, o.z, o.a + w, o.s, o.s, o.s, w * 0.7);
  const am = [[0, big, lite() ? 2 : 3], [big, n, lite() ? 1 : 2]].map(([a, b, d]) => ({ a, b, m: P.many(boulder(d), rock, b - a, (k, m) => at(list[a + k], m), true) }));
  let turn = 0;
  P.ticks.push((time) => { for (let j = 0; j < 24; j++) { const k = turn++ % n, h = am[k < big ? 0 : 1]; h.m.setMatrixAt(k - h.a, at(list[k], M, time * list[k].w)); } for (const h of am) h.m.instanceMatrix.needsUpdate = true; });
  // balises de navigation clignotantes le long du ruban
  const lamps = [], bi = Math.round(110 / t.step); for (let i = 0; i < t.N / 2; i += bi) lamps.push(i);
  const I = []; lamps.forEach((_, k) => I.push(k, k % 3 === 0 ? 1 : 0, 0, 0));
  P.many(instanced(new THREE.SphereGeometry(1.5, 10, 8), I), fx({ fog: false, frag: 'float b = pow(max(0.0, sin(uTime * 3.0 - vI.x * 0.55)), 12.0); c = mix(vec3(0.3, 0.7, 1.0), vec3(1.0, 0.35, 0.12), vI.y) * (0.5 + b * 9.0);' }), lamps.length * 1, (k, m) => { const q = t.pose(lamps[k] * t.step, (k % 2 ? 1 : -1) * (t.width[lamps[k]] / 2 + 26), 0, {}); return place(m, q.p.x, q.p.y, q.p.z); });
}

// ------------------------------------------------------------------- Ossuaria : le léviathan
function bones(P) {
  const t = P.track, rnd = mulberry32(31), bone = toon({ color: 0xe6d9bc, layer: 'salt', mapping: 'triplanar', side: THREE.DoubleSide });
  // côte : arc effilé dans le plan (droite, haut) de la colonne ; +X vers l'extérieur
  const rib = (L, seg = 34, sides = 8) => {
    const pts = []; for (let k = 0; k <= 26; k++) { const u = k / 26, a = -0.35 - u * 2.15; pts.push(V(6 + Math.sin(u * Math.PI * 0.86) * L * 0.62, 4 - (1 - Math.cos(u * 2.2)) * L * 0.62 - u * 8, Math.sin(u * 2.6) * L * 0.1)); }
    const c = new THREE.CatmullRomCurve3(pts), g = new THREE.TubeGeometry(c, seg, 1, sides), p = g.attributes.position, o = V();
    for (let i = 0; i < p.count; i++) { const u = Math.floor(i / (sides + 1)) / seg; c.getPointAt(u, o); const r = lerp(4.6, 1.1, u ** 1.4) * (1 + 0.16 * noise1(u * 11) + (u < 0.07 ? 0.5 : 0)); p.setXYZ(i, o.x + (p.getX(i) - o.x) * r, o.y + (p.getY(i) - o.y) * r, o.z + (p.getZ(i) - o.z) * r * 1.35); }
    g.computeVertexNormals(); return g;
  };
  const list = (t.movers ? t.movers.items : []).filter((m) => m.type === 'rib'), q = {}, X = V();
  // les côtes partent des flancs du dessous : là où roulent les audacieux, elles font un slalom
  if (list.length) P.many(lite() ? rib(120, 20, 6) : rib(120), bone, list.length, (k, M) => {
    const m = list[k], sd = Math.sign(m.lat0), i = m.i, r = -1 / t.curl[i], g = Math.abs(m.lat0) / r;
    t.pose(m.s, 0, 0, q); const c = q.p.clone().addScaledVector(q.U, -r); X.copy(q.R).multiplyScalar(sd);
    c.addScaledVector(X, Math.sin(g) * (r - 3) - 6).addScaledVector(q.U, Math.cos(g) * (r - 3));
    const Z = V().crossVectors(X, q.U), S = 0.72 + 0.4 * Math.sin((k / list.length) * Math.PI * 2 - 0.6) ** 2;
    return M.makeBasis(X.multiplyScalar(S), q.U.clone().multiplyScalar(S), Z.multiplyScalar(S)).setPosition(c);
  });
  skull(P, bone);
  // autres squelettes, au loin, à demi noyés dans les nuages
  const far = rib(300, 14, lite() ? 4 : 5), sets = [];
  for (let s = 0; s < 6; s++) { const a = (s / 6) * PI2 + 0.5, d = 1500 + rnd() * 1300, h = rnd() * PI2, sc = 1 + rnd() * 1.2; for (let k = 0; k < 11; k++) for (const sd of [-1, 1]) sets.push([Math.cos(a) * d + Math.cos(h) * (k - 5) * 74 * sc, Math.sin(a) * d + Math.sin(h) * (k - 5) * 74 * sc, h, sd, sc * (1 - 0.055 * Math.abs(k - 4))]); }
  P.many(far, bone, sets.length, (k, M) => { const [x, z, h, sd, s] = sets[k]; return place(M, x, 60, z, -h + (sd > 0 ? Math.PI / 2 : -Math.PI / 2), s, s * 1.15, s, Math.PI, 0); });
  // raies des nuées : un vol qui tourne autour du squelette
  const wing = new THREE.PlaneGeometry(2, 1.1, 12, 3).rotateX(-Math.PI / 2), wp = wing.attributes.position;
  for (let i = 0; i < wp.count; i++) { const x = wp.getX(i); wp.setZ(i, wp.getZ(i) * (1 - Math.abs(x) * 0.8) - Math.abs(x) * 0.35); }
  const n = T.name === 'basse' ? 40 : 90, I = []; for (let k = 0; k < n; k++) I.push(rnd() * 6.28, 0.8 + rnd() * 0.5, rnd(), 0);
  const M = new THREE.Matrix4(), rays = P.many(instanced(wing, I), fx({
    side: THREE.DoubleSide, vert: 'p.y += sin(uTime * 2.4 * aI.y + aI.x) * abs(p.x) * 0.42; p.y -= p.x * p.x * 0.1;',
    frag: 'float l = 0.35 + 0.65 * abs(dot(normalize(vN), uSunDir)); c = mix(vec3(0.16, 0.08, 0.14), vec3(0.4, 0.2, 0.22), abs(vL.x)) * l * uSunColor * 0.35;',
  }), n, (k, m) => m.identity(), true), fl = Array.from({ length: n }, (_, k) => [k % 3, rnd() * 0.5, (rnd() - 0.5) * 130, (rnd() - 0.5) * 80, 9 + rnd() * 9]);
  P.ticks.push((time) => { fl.forEach(([f, a, r, y, s], k) => { const g = -time * 0.06 + f * 2.1 + a, R = 620 + f * 210 + r; place(M, Math.cos(g) * R, 300 + f * 40 + y + 14 * Math.sin(time * 0.3 + k), Math.sin(g) * R * 1.1, -g + Math.PI, s, s, s, 0, 0.3); rays.setMatrixAt(k, M); }); rays.instanceMatrix.needsUpdate = true; });
}

// Crâne du léviathan : une galerie d'os posée sur la réception du vol, orbites et narines ouvertes ; on entre par la gueule.
function skull(P, bone) {
  const t = P.track, J = t.jumps[0]; if (!J) return;
  const s0 = J.land * t.step - 26, LEN = 215, R = lite() ? 60 : 84, C = lite() ? 52 : 72, q = {}, pos = [], idx = [], o = V();
  const key = (z, pts) => { let k = 0; while (k < pts.length - 2 && z > pts[k + 1][0]) k++; const f = smoothstep(0, 1, clamp((z - pts[k][0]) / (pts[k + 1][0] - pts[k][0]), 0, 1)); return lerp(pts[k][1], pts[k + 1][1], f); };
  const wide = [[0, 27], [0.12, 31], [0.4, 40], [0.56, 60], [0.72, 62], [0.88, 50], [1, 33]], high = [[0, 25], [0.1, 30], [0.36, 36], [0.52, 58], [0.72, 70], [0.88, 56], [1, 32]];
  const eyes = [[0.5, 0.78, 0.085, 0.3], [0.5, Math.PI - 0.78, 0.085, 0.3], [0.09, 1.28, 0.05, 0.13], [0.09, Math.PI - 1.28, 0.05, 0.13], [0.76, 0.3, 0.07, 0.22], [0.76, Math.PI - 0.3, 0.07, 0.22]];
  const hole = (z, a) => { let m = 9; for (const [hz, ha, rz, ra] of eyes) m = Math.min(m, Math.hypot((z - hz) / rz, (a - ha) / ra)); return m; };
  for (let r = 0; r <= R; r++) {
    const z = r / R; t.pose(s0 + z * LEN, 0, 0, q);
    for (let c = 0; c <= C; c++) {
      const a = -0.42 + (c / C) * (Math.PI + 0.84), h = hole(z, a), W = key(z, wide), H = key(z, high), n = noise1(z * 19 + a * 1.7) * 1.8 + noise1(a * 6 + z * 7) * 1.5;
      const ridge = 9 * Math.exp(-((h - 1.18) ** 2) * 9) + 5 * Math.exp(-(((a - Math.PI / 2) / 0.12) ** 2)) * smoothstep(0.4, 0.7, z), k = 1 + (n + ridge) / W;
      o.copy(q.p).addScaledVector(q.R, Math.cos(a) * W * k).addScaledVector(q.U, Math.sin(a) * H * k - 3); pos.push(o.x, o.y, o.z);
      if (r < R && c < C && hole(z + 0.5 / R, a + 0.02) > 1) { const i = r * (C + 1) + c; idx.push(i, i + C + 1, i + 1, i + 1, i + C + 1, i + C + 2); }
    }
  }
  // mâchoire inférieure : deux branches en U sous la piste
  const B = pos.length / 3, JR = 40, JC = 16;
  for (let r = 0; r <= JR; r++) { const z = (r / JR) * 0.62 - 0.05; t.pose(s0 + z * LEN, 0, 0, q); for (let c = 0; c <= JC; c++) { const a = Math.PI + (c / JC) * Math.PI, W = key(Math.max(0, z), wide) * 0.98, k = 1 + 0.05 * noise1(z * 23 + c); o.copy(q.p).addScaledVector(q.R, Math.cos(a) * W * k).addScaledVector(q.U, Math.sin(a) * 19 * k - 7 - z * 12); pos.push(o.x, o.y, o.z); if (r < JR && c < JC) { const i = B + r * (JC + 1) + c; idx.push(i, i + JC + 1, i + 1, i + 1, i + JC + 1, i + JC + 2); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); P.add(g, bone);
  // crocs, en haut et en bas
  const tooth = new THREE.ConeGeometry(1, 1, 9, 6).translate(0, 0.5, 0), tp = tooth.attributes.position; for (let i = 0; i < tp.count; i++) tp.setZ(i, tp.getZ(i) + tp.getY(i) ** 2 * 0.5); tooth.computeVertexNormals();
  const T2 = []; for (let k = 0; k < 15; k++) { const f = k / 14, a = lerp(0.08, Math.PI - 0.08, f); T2.push([0.012, a, -1, k % 2 ? 7 : 11]); } for (let k = 0; k < 11; k++) for (const sd of [0, 1]) { T2.push([0.05 + k * 0.032, sd ? Math.PI + 0.1 : -0.1, -1, 8 + (k % 3) * 2.5], [0.03 + k * 0.032, sd ? Math.PI + 0.16 : -0.16, 1, 7 + ((k + 1) % 3) * 2]); }
  P.many(tooth, toon({ color: 0xf4ead0, layer: 'salt', mapping: 'triplanar' }), T2.length, (k, M) => {
    const [z, a, dir, h] = T2[k]; t.pose(s0 + z * LEN, 0, 0, q); const W = key(z, wide) * 0.96, H = key(z, high) * 0.96, c = q.p.clone().addScaledVector(q.R, Math.cos(a) * W).addScaledVector(q.U, dir > 0 ? -11 : Math.max(-3, Math.sin(a) * H - 2));
    const up = q.U.clone().multiplyScalar(dir), rt = q.R.clone().multiplyScalar(h * 0.24), fw = V().crossVectors(q.R, up);
    return M.makeBasis(rt, up.multiplyScalar(h), fw.multiplyScalar(h * 0.24)).setPosition(c);
  });
  // braises au fond des orbites
  const em = new THREE.InstancedMesh(new THREE.SphereGeometry(9, 16, 12), fx({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, frag: 'float f = pow(max(0.0, dot(normalize(vN), E)), 2.2); c = vec3(3.2, 0.6, 0.25) * f * (0.75 + 0.25 * sin(uTime * 1.7));' }), 2);
  t.pose(s0 + 0.52 * LEN, 0, 0, q); [-1, 1].forEach((sd, k) => em.setMatrixAt(k, new THREE.Matrix4().makeTranslation(...q.p.clone().addScaledVector(q.R, sd * 36).addScaledVector(q.U, 36).toArray()))); em.frustumCulled = false; P.group.add(em);
}

// ------------------------------------------------------------------- Chronaxis : l'horloge
function gearGeometry(teeth, spokes, depth) {
  const s = new THREE.Shape(), ro = 1, ri = 0.9; for (let k = 0; k < teeth; k++) { const a = (k / teeth) * PI2, w = PI2 / teeth; for (const [f, r] of [[0, ri], [0.22, ri], [0.32, ro], [0.62, ro], [0.72, ri]]) { const x = Math.cos(a + f * w) * r, y = Math.sin(a + f * w) * r; if (k === 0 && f === 0) s.moveTo(x, y); else s.lineTo(x, y); } }
  for (let k = 0; k < spokes; k++) { const h = new THREE.Path(), a0 = (k / spokes) * PI2 + 0.09, a1 = ((k + 1) / spokes) * PI2 - 0.09; h.absarc(0, 0, 0.77, a0, a1, false); h.absarc(0, 0, 0.3, a1 - 0.08, a0 + 0.08, true); s.holes.push(h); }
  const c = new THREE.Path(); c.absarc(0, 0, 0.1, 0, PI2, true); s.holes.push(c);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: lite() ? 4 : 10 }).translate(0, 0, -depth / 2);
  const hub = new THREE.CylinderGeometry(0.2, 0.2, depth * 1.9, lite() ? 10 : 20).rotateX(Math.PI / 2), rim = new THREE.TorusGeometry(0.835, 0.028, lite() ? 4 : 6, lite() ? 24 : 60).scale(1, 1, depth * 22);
  return mergeColored([paint(g, 0xffffff), paint(hub, 0x9a8a70), paint(rim, 0xc8b088)]);
}

function clock(P) {
  const t = P.track, rnd = mulberry32(47), brass = P.steel(0xb0803c, 'metalPainted', { metalness: 0.7, roughness: 0.42 }), iron = P.steel(0x6a6258, 'metalRusty');
  // engrenages : [x, y, z, rayon, inclinaison de l'axe, azimut de l'axe, vitesse]
  const A = [], B = [];
  for (const sx of [-1, 1]) {
    A.push([sx * 560, 34, 0, 215, Math.PI / 2, 0, 0.05 * sx]); B.push([sx * 560, 62, 0, 118, Math.PI / 2, 0, -0.12 * sx]); A.push([sx * 560, 88, 0, 62, Math.PI / 2, 0, 0.3 * sx]);
    B.push([sx * 262, 30, sx * 40, 78, Math.PI / 2, 0, -0.14 * sx]);
  }
  for (let k = 0; k < 18; k++) { const a = (k / 18) * PI2 + 0.1; if (Math.cos(a - Math.atan2(t.tz[0], t.tx[0])) > 0.93) continue; const d = 1330 + (k % 3) * 160, r = 170 + rnd() * 190; (k % 2 ? A : B).push([Math.cos(a) * d * 1.12, r * (0.25 + rnd() * 0.75), Math.sin(a) * d * 0.92, r, 0, -a + Math.PI / 2, (k % 2 ? 1 : -1) * 14 / r]); }
  for (let k = 0; k < 10; k++) { const a = (k / 10) * PI2 + 0.4; if (Math.cos(a - Math.atan2(t.tz[0], t.tx[0])) > 0.9) continue; const r = 60 + rnd() * 60; (k % 2 ? A : B).push([Math.cos(a) * 1120, 430 + rnd() * 160, Math.sin(a) * 900, r, 0, -a + Math.PI / 2, (k % 2 ? 1 : -1) * 16 / r]); }
  const Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E = new THREE.Euler(), Z = V(0, 0, 1), M = new THREE.Matrix4(), S = V(), X = V();
  const put = (m, g, time) => { E.set(g[4], g[5], 0, 'YXZ'); Q.setFromEuler(E).multiply(Q2.setFromAxisAngle(Z, time * g[6])); return m.compose(X.set(g[0], g[1], g[2]), Q, S.setScalar(g[3])); };
  const ga = P.many(gearGeometry(lite() ? 30 : 40, 6, 0.11), brass, A.length, (k, m) => put(m, A[k], 0), true), gb = P.many(gearGeometry(lite() ? 22 : 28, 5, 0.15), iron, B.length, (k, m) => put(m, B[k], 0), true);
  P.ticks.push((time) => { A.forEach((g, k) => ga.setMatrixAt(k, put(M, g, time))); B.forEach((g, k) => gb.setMatrixAt(k, put(M, g, time))); ga.instanceMatrix.needsUpdate = gb.instanceMatrix.needsUpdate = true; });
  // cadran géant dans l'axe du départ
  const face = new THREE.Group(), dx = t.tx[0], dz = t.tz[0]; face.position.set(t.px[0] + dx * 1500, 395, t.pz[0] + dz * 1500); face.lookAt(t.px[0], 330, t.pz[0]); P.group.add(face);
  const F = [paint(new THREE.TorusGeometry(330, 20, 10, 90), 0xc0924a), paint(new THREE.TorusGeometry(245, 7, 8, 80), 0x8a6a3a), paint(new THREE.CylinderGeometry(26, 26, 40, 24).rotateX(Math.PI / 2), 0xc0924a)], FL = [];
  for (let k = 0; k < 60; k++) { const g = (k / 60) * PI2, big = k % 5 === 0; (big ? FL : F).push((big ? box(11, 54, 5, 0, 286, 6) : paint(box(4, 22, 5, 0, 300, 4), 0x8a6a3a)).rotateZ(g)); }
  for (let k = 0; k < 8; k++) F.push(paint(box(9, 330, 9, 0, 165, -12), 0x5a4a34).rotateZ((k / 8) * PI2)); F.push(paint(box(40, 420, 40, -190, -420, -20), 0x5a4a34), paint(box(40, 420, 40, 190, -420, -20), 0x5a4a34));
  face.add(new THREE.Mesh(mergeColored(F), P.steel()), new THREE.Mesh(mergeColored(FL), P.glow(0xffb84a, 2.4)));
  face.add(new THREE.Mesh(new THREE.CircleGeometry(325, 60).translate(0, 0, -16), fx({ transparent: true, depthWrite: false, side: THREE.DoubleSide, frag: 'float r = length(vL.xy) / 325.0; c = vec3(1.0, 0.55, 0.2) * (0.1 + 0.28 * (1.0 - r)); a = 0.62;' })));
  const hands = [[17, 190, 0.02], [11, 270, 0.24]].map(([w, l, v]) => { const m = new THREE.Mesh(mergeColored([box(w, l, 6, 0, l / 2 - 30, 18), new THREE.ConeGeometry(w * 1.5, 46, 4).translate(0, l - 8, 18)]), P.glow(0xffe2b0, 1.6)); m.userData.v = v; face.add(m); return m; });
  P.ticks.push((time) => { for (const h of hands) h.rotation.z = -Math.floor(time * 2) / 2 * h.userData.v; }); // le tic-tac : l'aiguille avance par à-coups
  // coulées de métal en fusion depuis des creusets suspendus
  const pour = [], cru = [];
  for (let k = 0; k < 9; k++) { const a = (k / 9) * PI2 + 0.25; let d = 820; while (P.clear(Math.cos(a) * d * 1.3, Math.sin(a) * d * 0.8) < 95 && d < 1400) d += 40; const x = Math.cos(a) * d * 1.3, z = Math.sin(a) * d * 0.8, y = 300 + rnd() * 120; pour.push([x, y, z]); cru.push(paint(new THREE.CylinderGeometry(34, 24, 46, 18).translate(x, y + 20, z), 0x4a4038), paint(new THREE.TorusGeometry(35, 4, 8, 24).rotateX(Math.PI / 2).translate(x, y + 42, z), 0xa8803c)); for (const s of [-1, 1]) cru.push(paint(box(3, 700, 3, x + s * 36, y + 390, z), 0x3a342c)); }
  P.add(mergeColored(cru), iron);
  P.many(new THREE.CylinderGeometry(1, 1.5, 1, 14, 1, true).translate(0, -0.5, 0), fx({ frag: 'float n = texture2D(tNoise, vec2(vUv.x * 1.0, vUv.y * 2.2 + uTime * 0.55)).r + texture2D(tNoise, vec2(vUv.x * 2.0, vUv.y * 5.0 + uTime * 1.1)).b * 0.5; c = mix(vec3(1.3, 0.16, 0.02), vec3(5.5, 2.3, 0.6), smoothstep(0.45, 0.95, n));' }), pour.length, (k, m) => place(m, pour[k][0], pour[k][1], pour[k][2], 0, 9 + (k % 3) * 4, pour[k][1], 9 + (k % 3) * 4));
  // piliers et poutres de la cathédrale mécanique
  const col = []; for (let k = 0; k < 14; k++) { const a = (k / 14) * PI2, x = Math.cos(a) * 1230, z = Math.sin(a) * 1010; if (P.clear(x, z) < 90) continue; col.push(paint(new THREE.CylinderGeometry(20, 30, 900, 10).translate(x, 430, z), 0x4a4036)); for (let j = 1; j < 6; j++) col.push(paint(new THREE.CylinderGeometry(33, 33, 14, 10).translate(x, j * 150, z), 0x8a6a3a)); }
  P.add(mergeColored(col), iron);
}

// Éclat de roche anguleux.
function shard() { const g = new THREE.IcosahedronGeometry(0.5, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.7 * noise1(x * 5 + y * 3.1 + 1) + 0.5 * noise1(z * 6.3 + y * 4); p.setXYZ(i, x * k * 1.3, y * k * 0.7, z * k); } g.computeVertexNormals(); return g; }

// ------------------------------------------------------------------- Tempestria : le cyclone
function cyclone(P) {
  const rnd = mulberry32(63), flash = { value: new THREE.Vector4(0, 0, 0, 0) };
  // mur de l'œil : deux nappes de nuages qui tournent à des vitesses différentes, évasées vers le haut
  const wall = (R0, R1, H, seg, k, op, spin) => {
    const g = new THREE.CylinderGeometry(1, 1, 1, seg, 14, true), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = p.getY(i) + 0.5, r = lerp(R0, R1, v ** 1.8) * (1 + 0.03 * Math.sin(v * 9 + k)); p.setXYZ(i, p.getX(i) * r, v * H - 40, p.getZ(i) * r); }
    return P.add(g, fx({
      side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, uniforms: { uFlash: flash }, pars: 'uniform vec4 uFlash;',
      frag: `float sw = uTime * ${spin.toFixed(4)}; vec2 q = vec2(vUv.x * ${(6 + k * 2).toFixed(1)} + vUv.y * 1.6 + sw, vUv.y * ${(2.2 + k).toFixed(1)} - uTime * 0.006);
        float n = texture2D(tNoise, q * vec2(0.5, 1.0)).r * 0.6 + texture2D(tNoise, q * vec2(1.0, 2.3) + 0.3).a * 0.3 + texture2D(tNoise, q * vec2(3.0, 6.0)).b * 0.2;
        float lit = pow(max(0.0, dot(normalize(vec3(-vN.x, 0.0, -vN.z)), normalize(vec3(-uSunDir.x, 0.0, -uSunDir.z))) * 0.5 + 0.5), 1.5);
        float bnd = texture2D(tNoise, vec2(vUv.x * 3.0 + vUv.y * 0.9 + sw * 0.6, vUv.y * 7.0)).r; c = mix(vec3(0.025, 0.035, 0.055), vec3(0.5, 0.6, 0.7) * uSunColor * 0.3, smoothstep(0.42, 0.95, n * 0.75 + bnd * 0.4) * (0.12 + 0.88 * lit) * (0.12 + 0.88 * vUv.y * vUv.y + 0.1));
        c = mix(atmHorizon(-E) * 0.5, c, smoothstep(0.0, 0.16, vUv.y));
        float d = distance(vW, uFlash.xyz); c += vec3(0.7, 0.82, 1.0) * uFlash.w * exp(-d / 260.0) * (0.4 + n) * 2.2;
        a = ${op.toFixed(2)} * smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.72, vUv.y + (n - 0.5) * 0.35) * smoothstep(0.12, 0.42, n + ${k === 0 ? '0.0' : '0.3'});`,
    }), { renderOrder: 910 + (1 - k), frustumCulled: false });
  };
  wall(1500, 2300, 1500, 96, 1, 1, 0.016); wall(1050, 1750, 1250, 80, 0, 0.72, 0.034);
  // colonne de lumière au centre de l'œil
  P.add(new THREE.CylinderGeometry(150, 330, 1300, 40, 1, true).translate(0, 610, 0), fx({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, frag: 'float f = pow(abs(dot(normalize(vN), E)), 2.0), n = texture2D(tNoise, vec2(vUv.x * 3.0 + uTime * 0.01, vUv.y * 0.4)).r; c = vec3(0.75, 0.88, 1.0) * f * (0.4 + n) * 0.085 * smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.5, vUv.y);' }), { renderOrder: 912 });
  // débris arrachés : poutres, tôles, rochers, coques
  const G1 = mergeColored([paint(box(1, 0.12, 0.14), 0x8a949e), paint(box(0.12, 0.6, 0.12, 0.3, 0.2), 0x6a747e), paint(box(0.5, 0.05, 0.6, -0.2, 0.1), 0xb87a3a)]), G2 = shard(), n = T.name === 'basse' ? 60 : 130, M = new THREE.Matrix4();
  const kinds = [[G1, P.steel()], [paint(G2, 0x5a5650), toon({ vertexColors: true, layer: 'rock', mapping: 'triplanar' })]].map(([g, m], j) => {
    const L = Array.from({ length: n }, () => ({ a: rnd() * PI2, r: 640 + rnd() * 330, y: rnd() * 640, s: (j ? 6 : 14) + rnd() ** 2 * 26, v: 0.1 + rnd() * 0.09, w: 0.4 + rnd() * 1.6, p: rnd() * 6 })), I = P.many(g, m, n, (k, q) => place(q, 0, -999, 0), true); return { L, I };
  });
  P.ticks.push((time) => { for (const { L, I } of kinds) { L.forEach((o, k) => { const a = o.a + time * o.v; I.setMatrixAt(k, place(M, Math.cos(a) * o.r, o.y + 30 * Math.sin(time * 0.4 + o.p), Math.sin(a) * o.r, time * o.w + o.p, o.s, o.s, o.s, time * o.w * 0.7, o.p)); }); I.instanceMatrix.needsUpdate = true; } });
  // éclairs ramifiés dans le mur
  const bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 6.4, 9), transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); bolt.frustumCulled = false; bolt.renderOrder = 913; P.group.add(bolt);
  let next = 1, age = 9; const r2 = mulberry32(99);
  const strike = () => {
    const a = r2() * PI2, pos = [], c = V(Math.cos(a) * 1080, 0, Math.sin(a) * 1080), side = V(-Math.sin(a), 0, Math.cos(a)), seg = (x, y, w, n, dir) => { for (let k = 0; k < n; k++) { const x1 = x + (r2() - 0.5) * 64 + dir * 22, y1 = y - 24 - r2() * 32, w1 = w * 0.93; const A = [x - w, y, x + w, y, x1 + w1, y1, x1 - w1, y1]; for (const q of [0, 1, 2, 0, 2, 3]) pos.push(c.x + side.x * A[q * 2], A[q * 2 + 1], c.z + side.z * A[q * 2]); if (r2() < 0.2 && w > 1.4) seg(x1, y1, w * 0.45, 6, r2() < 0.5 ? -1 : 1); x = x1; y = y1; w = w1; if (y < 0) break; } };
    seg(0, 760 + r2() * 250, 4.6, 40, 0); bolt.geometry.dispose(); bolt.geometry = new THREE.BufferGeometry(); bolt.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); flash.value.set(c.x, 420, c.z, 0); age = 0;
  };
  P.ticks.push((time, dt) => { next -= dt; age += dt; if (next < 0) { strike(); next = 1.6 + r2() * 4.2; } const k = Math.max(0, 1 - age / 0.5) * (age < 0.07 || age > 0.13 ? 1 : 0.25); bolt.visible = k > 0.02; bolt.material.opacity = k; flash.value.w = k * 1.6; });
}

const KINDS = { abyss, orbit, bones, clock, cyclone, falls: buildFalls };

export function buildPanorama(scene, track) {
  const make = KINDS[track.theme.panorama];
  if (!make) return null;
  const P = new Panorama(scene, track);
  make(P);
  return P;
}
