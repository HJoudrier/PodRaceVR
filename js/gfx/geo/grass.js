// Couverture végétale au sol : touffes et cailloux instanciés dans des tronçons de piste recyclés devant la caméra.
// Un tronçon entrant est resemé (hauteur du terrain, teinte, éclairage précalculé) dans la plage du tronçon sortant :
// densité constante, un seul appel de dessin par espèce, aucune allocation par image.
import * as THREE from 'three';
import { G } from '../shared.js';
import { T } from '../tier.js';
import { bake } from '../bake.js';
import { geoMat, chain, hasPBR, INSTANCE_GLSL } from './mat.js';
import { cell } from './foliage.js';
import { Geo } from './builder.js';
import { vnoise2 } from './noise.js';
import { rockMat } from './props/rocks.js';
import { icoSphere, shadeMesh, bakeVertexAO } from './process.js';

const STEP = 12, BACK = 2, AHEAD = 13; // longueur d'un tronçon (m), tronçons derrière et devant la caméra
const SLOTS = BACK + AHEAD + 1;

// Vent, pliage au passage des glisseurs (capsules G.uCaps) et effacement progressif au loin (par la taille).
function grassMaterial(tex) {
  const m = geoMat({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true, foliage: true, instanceGI: true, roughness: 0.8 });
  m.alphaToCoverage = T.msaa > 0;
  return chain(m, 'geoGrass', (sh) => {
    sh.uniforms.uTime = G.uTime; sh.uniforms.uWind = G.uWind; sh.uniforms.uCaps = G.uCaps; sh.uniforms.uCapCount = G.uCapCount;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aCell; uniform float uTime; uniform vec4 uWind; uniform vec4 uCaps[32]; uniform int uCapCount;`)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = mix(aCell.xy, aCell.zw, uv);')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(normal.x * 0.35, 1.0, normal.z * 0.35);')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { ${INSTANCE_GLSL}
          float d = distance(cameraPosition, geoO);
          transformed *= 1.0 - smoothstep(${(STEP * AHEAD * 0.6).toFixed(1)}, ${(STEP * AHEAD * 0.96).toFixed(1)}, d);
          float ph = dot(geoO.xz, vec2(0.31, 0.27)), h = uv.y;
          float gust = 0.5 + 0.5 * sin(uTime * 1.1 - dot(geoO.xz, uWind.xy) * 0.09) + uWind.w;
          vec2 b = uWind.xy * uWind.z * (0.12 + 0.34 * gust) + vec2(-uWind.y, uWind.x) * 0.06 * sin(uTime * 5.0 + ph * 5.0) * (0.3 + uWind.z);
          for (int i = 0; i < 8; i++) {
            if (i >= uCapCount) break;
            vec3 c = 0.5 * (uCaps[2 * i].xyz + uCaps[2 * i + 1].xyz); vec2 q = geoO.xz - c.xz;
            float r = length(q), k = 1.0 - smoothstep(2.0, 11.0, r);
            b += q / max(r, 0.2) * k * 0.9;
          }
          vec3 o = vec3(b.x, -0.35 * dot(b, b), b.y) * h * h * geoS;
          transformed += (o * geoR) / (geoS * geoS);
        }`);
    if (!hasPBR()) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;');
  });
}
function fadeMaterial(base) { // cailloux : même effacement par la taille
  return chain(base, 'geoPebble', (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      { ${INSTANCE_GLSL} transformed *= 1.0 - smoothstep(60.0, 95.0, distance(cameraPosition, geoO)); }`);
  });
}

class Layer {
  constructor(geo, mat, per, colors, cells) {
    this.per = per; this.n = per * SLOTS;
    const dyn = (k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(this.n * k), k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.mesh = new THREE.InstancedMesh(geo, mat, this.n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = dyn(3); this.gi = dyn(4);
    geo.setAttribute('aGI', this.gi);
    this.attrs = [[this.mesh.instanceMatrix, 16], [this.mesh.instanceColor, 3], [this.gi, 4]];
    if (cells) { this.cell = dyn(4); geo.setAttribute('aCell', this.cell); this.attrs.push([this.cell, 4]); this.cells = cells.map(cell); }
    this.colors = colors.map((c) => new THREE.Color(c));
    // plages d'envoi préallouées : une par tronçon et par attribut
    this.ranges = this.attrs.map(([, k]) => Array.from({ length: SLOTS }, (_, s) => ({ start: s * per * k, count: per * k })));
    this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.name = 'groundCover'; this.mesh.renderOrder = 1;
  }
  touch(slot) { for (let a = 0; a < this.attrs.length; a++) { const t = this.attrs[a][0]; t.updateRanges.push(this.ranges[a][slot]); t.needsUpdate = true; } }
}

const _gi = { r: 0, g: 0, b: 0, sun: 1 };

export class GroundCover {
  constructor(env, ctx) {
    this.env = env; this.t = env.track;
    this.segs = Math.floor(this.t.length / STEP);
    this.slot = new Int32Array(SLOTS).fill(-1);
    this.nn = { d: 0, i: -1 }; this.dir = 1; this.center = -1;
    const b = env.biome, k = Math.min(1.6, T.grass);
    this.layers = [];
    if (b.ground) {
      const g = new Geo();
      for (let q = 0; q < 3; q++) { // trois plans croisés, base assombrie
        const a = (q * Math.PI) / 3 + 0.2, c = Math.cos(a), s = Math.sin(a), i = g.count;
        for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) g.v(c * x + s * 0.12 * y, y * 1.05 - 0.05, s * x - c * 0.12 * y, s, 0.4, -c, (x + 1) / 2, y, y ? 1.1 : 0.5);
        g.quad(i, i + 1, i + 2, i + 3);
      }
      const l = new Layer(g.build(), ctx.mat('grass', () => grassMaterial(ctx.atlas)), Math.round(200 * k * b.ground.density), b.ground.tint, b.ground.cells);
      l.spec = b.ground; this.layers.push(l);
    }
    if (b.pebbles) {
      const base = icoSphere(0); // galet anguleux de 20 triangles
      for (let i = 0; i < base.P.length; i++) base.P[i] *= 0.8 + 0.35 * Math.abs(vnoise2(i * 3.7, 2));
      const l = new Layer(bakeVertexAO(shadeMesh(base, 20), { strength: 0.5, res: 8, curv: true }), fadeMaterial(rockMat({ ...ctx, mat: (key, make) => make() }, b.rockLayer)), Math.round(46 * k * b.pebbles), env.theme.rockColors);
      l.pebble = true; this.layers.push(l);
    }
    for (const l of this.layers) env.group.add(l.mesh);
  }

  // Sème un tronçon : positions fonctions du seul numéro de tronçon (identiques à chaque passage).
  seed(slot, seg) {
    const { t, env } = this;
    for (const l of this.layers) {
      const M = l.mesh.instanceMatrix.array, C = l.mesh.instanceColor.array, Q = l.gi.array, sp = l.spec;
      let h = Math.imul(seg + 1, 0x9e3779b1) ^ (l.pebble ? 0x5bd1e995 : 0);
      const rnd = () => { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
      for (let k = 0; k < l.per; k++) {
        const o = slot * l.per + k, B = 16 * o;
        const fs = (seg + rnd()) * STEP, side = rnd() < 0.5 ? -1 : 1, r = rnd(), a = rnd() * 6.283, sr = rnd(), cr = rnd(), kr = rnd();
        const i = Math.min(t.N - 1, Math.floor(fs / t.step)), f = fs / t.step - i, e = t.width[i] / 2;
        const lat = side * (e + 1.6 + (l.pebble ? 34 : 62) * r * Math.sqrt(r) + (l.pebble ? 0 : 0.8));
        const x = t.px[i] + t.tx[i] * f * t.step + t.rx[i] * lat, z = t.pz[i] + t.tz[i] * f * t.step + t.rz[i] * lat;
        let s = 0, y = 0;
        if (!(t.deck[i] || t.gap[i] || t.tunnel[i] || t.wallH[i] > 2 || t.embank[i])) {
          env.grid.nearest(x, z, 120, this.nn);
          const edge = this.nn.i >= 0 ? this.nn.d - t.width[this.nn.i] / 2 : 99, L = Math.abs(lat) - e;
          if (edge > 1.2 && !(this.nn.i >= 0 && (t.tunnel[this.nn.i] || t.deck[this.nn.i]))) {
            // bas-côté : talus de 1,1 m sur 10 m ; au-delà, le terrain
            y = L < 10 ? t.py[i] - 0.02 - 0.108 * L : env.heightAt(x, z);
            const clump = vnoise2(x * 0.05, z * 0.05) + 0.6 * vnoise2(x * 0.17, z * 0.17);
            if (l.pebble) s = 0.1 + 0.42 * sr * sr * sr;
            else if (clump > -0.45 - 0.35 * sp.density) s = (sp.size[0] + (sp.size[1] - sp.size[0]) * sr) * (0.75 + 0.35 * clump) * (L < 6 ? 0.45 + 0.09 * L : 1);
            if (env.waterLevel > -1e8 && y < env.waterLevel + (sp && sp.water ? -0.7 : 0.25)) s = 0;
          }
        }
        const c = Math.cos(a) * s, d = Math.sin(a) * s;
        M[B] = c * 1.25; M[B + 1] = 0; M[B + 2] = -d * 1.25; M[B + 3] = 0; M[B + 4] = 0; M[B + 5] = s * (l.pebble ? 0.7 : 1); M[B + 6] = 0; M[B + 7] = 0;
        M[B + 8] = d * 1.25; M[B + 9] = 0; M[B + 10] = c * 1.25; M[B + 11] = 0; M[B + 12] = x; M[B + 13] = y; M[B + 14] = z; M[B + 15] = 1;
        const col = l.colors[Math.floor(cr * l.colors.length)], v = 0.78 + 0.4 * kr;
        C[3 * o] = col.r * v; C[3 * o + 1] = col.g * v; C[3 * o + 2] = col.b * v;
        if (l.cell) { const u = l.cells[Math.floor(kr * 0.999 * l.cells.length)]; for (let j = 0; j < 4; j++) l.cell.array[4 * o + j] = u[j]; }
        if (s > 0) bake.sample(x, y + 0.3, z, _gi);
        Q[4 * o] = _gi.r; Q[4 * o + 1] = _gi.g; Q[4 * o + 2] = _gi.b; Q[4 * o + 3] = _gi.sun;
      }
      l.touch(slot);
    }
  }

  update(camera, camPos) {
    const t = this.t, n = this.env.grid.nearest(camPos.x, camPos.z, 180, this.nn);
    const on = n.i >= 0;
    for (const l of this.layers) l.mesh.visible = on;
    if (!on) return;
    const m = camera.matrixWorld.elements, look = -(m[8] * t.tx[n.i] + m[10] * t.tz[n.i]);
    if (look > 0.25) this.dir = 1; else if (look < -0.25) this.dir = -1; // marche arrière, vue du menu
    const c = Math.floor((n.i * t.step) / STEP) % this.segs, S = this.segs;
    if (c === this.center && this.dir === this.lastDir) return;
    this.center = c; this.lastDir = this.dir;
    for (let k = -BACK; k <= AHEAD; k++) {
      const seg = (((c + k * this.dir) % S) + S) % S;
      let have = false;
      for (let q = 0; q < SLOTS; q++) if (this.slot[q] === seg) { have = true; break; }
      if (have) continue;
      for (let q = 0; q < SLOTS; q++) { // premier emplacement hors de la fenêtre
        const o = this.slot[q]; let d = o < 0 ? 1e9 : ((o - c) * this.dir) % S;
        if (o >= 0) { if (d < -S / 2) d += S; if (d > S / 2) d -= S; }
        if (d < -BACK || d > AHEAD) { this.slot[q] = seg; this.seed(q, seg); break; }
      }
    }
  }
}
