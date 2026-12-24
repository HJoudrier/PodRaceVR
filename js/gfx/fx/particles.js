// Particules entièrement évaluées par la carte graphique : l'état initial est écrit une seule fois (tampon circulaire d'instances),
// puis position, taille, couleur, image de planche, rebonds et éclairage sont des fonctions de l'âge dans le vertex shader. Le
// processeur ne parcourt jamais les particules. Tous les types partagent un appel : alpha prémultiplié, donc additif et opaque mêlés.
import * as THREE from 'three';
import { T } from '../tier.js';
import { G, MAX_DYN } from '../shared.js';
import { bake, makeSH4 } from '../bake.js';
import { loadFx } from './surface.js';
import { TYPES, TYPE_NAMES, SYSTEMS } from './emitters.js';

const ROWS = 7, NT = TYPE_NAMES.length, STRIDE = 16;

function packTypes() {
  const a = new Float32Array(NT * ROWS * 4);
  TYPE_NAMES.forEach((n, i) => {
    const t = TYPES[n], c0 = new THREE.Color(t.c0), c1 = new THREE.Color(t.c1);
    a.set([
      t.layer, t.flat, t.stretch, t.bounce, ...t.size, t.spin, ...t.alpha, t.swirl, ...t.frames, t.turn, ...t.phys,
      c0.r, c0.g, c0.b, t.emit, c1.r, c1.g, c1.b, t.lit,
    ], i * ROWS * 4);
  });
  return a;
}

const COMMON = `
  uniform vec4 uSkyA, uSkyB;       // éclairement du ciel : zénith, sol
  uniform vec3 uSunCol, uSunD;`;

const VERT = `
  attribute vec4 iA, iB, iC, iD;   // position + naissance | vitesse + durée | type + graine, échelle, sol, soleil visible | teinte + opacité
  uniform float uNow, uMaxFrac;
  uniform vec4 uDef[${NT * ROWS}];
  uniform vec4 uWind;
  ${COMMON}
  #if FX_DYN > 0
  uniform vec4 uDynPos[${MAX_DYN}];
  uniform vec3 uDynCol[${MAX_DYN}];
  uniform int uDynCount;
  #endif
  varying vec4 vUv4;               // image courante et suivante
  varying vec2 vQ;
  varying vec4 vCol;               // teinte ou couleur émise, opacité
  varying vec3 vEdge, vL, vR, vU, vF;
  varying float vH;                // hauteur au-dessus du sol
  flat varying vec4 vK;            // genre, mélange des images, émission, additif
  flat varying float vSoft, vAtt;
  #include <fog_pars_vertex>
  vec3 path(float t, vec4 d0, vec4 ph, float swirl, float seed) {
    vec3 p = iA.xyz, v = iB.xyz;
    if (d0.w > 0.0) {
      // balistique avec rebonds sur le sol : au plus trois arcs résolus exactement
      for (int i = 0; i < 3; i++) {
        float h = max(0.0, p.y - iC.z), s = (v.y + sqrt(v.y * v.y + 2.0 * ph.y * h)) / ph.y;
        if (s >= t) { p += v * t; p.y -= 0.5 * ph.y * t * t; return p; }
        p += v * s; p.y = iC.z; v.y = (ph.y * s - v.y) * d0.w; v.xz *= 0.62; t -= s;
      }
      return p;
    }
    float k = max(ph.x, 0.02);
    vec3 vinf = vec3(uWind.x * uWind.z * 9.0 * ph.z, -ph.y / k, uWind.y * uWind.z * 9.0 * ph.z);
    p += vinf * t + (v - vinf) * (1.0 - exp(-k * t)) / k;
    p += ph.w * min(t, 1.5) * vec3(sin(seed * 71.0 + t * 1.9), 0.5 * sin(seed * 37.0 + t * 1.3), cos(seed * 53.0 + t * 1.6));
    if (swirl > 0.0) { float a = seed * 6.28 + (seed > 0.5 ? 1.0 : -1.0) * 5.5 * t / (0.4 + t); p.xz += swirl * (0.35 + t) * vec2(cos(a), sin(a)); }
    return p;
  }
  void main() {
    int ty = int(iC.x) * ${ROWS};
    float seed = fract(iC.x), age = uNow - iA.w, u = age / iB.w;
    if (u < 0.0 || u >= 1.0) { gl_Position = vec4(2.0); return; }
    vec4 d0 = uDef[ty], d1 = uDef[ty + 1], d2 = uDef[ty + 2], d3 = uDef[ty + 3], d4 = uDef[ty + 4], d5 = uDef[ty + 5], d6 = uDef[ty + 6];
    float lit = d6.w, layer = d0.x, size = mix(d1.x, d1.y, pow(u, d1.z)) * iC.y;
    vec3 p = path(age, d0, d4, d2.w, seed);
    if (d0.w <= 0.0 && layer >= 0.0) p.y = max(p.y, iC.z + size * 0.22);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    float dist = -mv.z, big = step(0.3, d1.y);
    float near = mix(smoothstep(0.3, 1.0, dist), smoothstep(1.4, 7.0, dist), big);          // confort VR et surdessin
    float cap = uMaxFrac * max(dist, 0.1) / projectionMatrix[1][1], over = size / max(size, 1e-3) * min(1.0, cap / max(size, 1e-3));
    float alpha = d2.x * iD.w * smoothstep(0.0, max(d2.y, 1e-3), u) * pow(1.0 - u, d2.z) * near * mix(0.7, 1.0, over);
    if (alpha < 0.004 || dist < 0.1) { gl_Position = vec4(2.0); return; }
    if (big > 0.5) size = min(size, cap);
    float seed2 = fract(seed * 17.31), a = (seed2 - 0.5) * 6.2832 * d3.w + d1.w * age * (seed > 0.5 ? 1.0 : -1.0), mir = seed2 > 0.5 && layer >= 0.0 && layer < 1.5 ? -1.0 : 1.0;
    float ca = cos(a), sa = sin(a);
    vec2 q = position.xy;
    vec3 right = vec3(ca, sa, 0.0), up = vec3(-sa, ca, 0.0);
    vQ = q; vH = 1e3; vSoft = 1.0;
    vec4 mvPosition, worldPosition;
    if (d0.y > 0.5) {
      // couché sur le sol
      vec3 w = vec3(p.x + (q.x * ca - q.y * sa) * size, iC.z + 0.06, p.z + (q.x * sa + q.y * ca) * size);
      worldPosition = vec4(w, 1.0); mvPosition = viewMatrix * worldPosition;
    } else if (layer == -2.0) {
      // trait étiré entre deux instants de la trajectoire
      vec3 b = (viewMatrix * vec4(path(max(0.0, age - d0.z), d0, d4, 0.0, seed), 1.0)).xyz, ax = mv.xyz - b;
      float px = dist * 0.0011;                                                              // jamais plus fin qu'un pixel environ
      vec3 dir = length(ax) > 1e-4 ? normalize(ax) : vec3(0.0, 1.0, 0.0), sd = normalize(cross(dir, normalize(mv.xyz)));
      alpha *= clamp(size / px, 0.25, 1.0); size = max(size, px);
      mvPosition = vec4(mix(b, mv.xyz, q.y * 0.5 + 0.5) + sd * q.x * size + dir * q.y * size, 1.0); worldPosition = vec4(p, 1.0);
    } else {
      mvPosition = vec4(mv.xyz + (right * q.x + up * q.y) * size, 1.0);
      worldPosition = inverse(viewMatrix) * mvPosition;
      vH = worldPosition.y - iC.z; vSoft = layer >= 0.0 ? 1.0 / (0.35 + 0.22 * size) : 1e3;
      mvPosition.z += size * 0.25;                                                           // devant ce qui l'a émise
    }
    // planche animée
    float fr = d3.z > 0.0 ? mod(seed * 64.0 + age * d3.z, 64.0) : mix(d3.x, d3.y, u), f0 = floor(fr), f1 = d3.z > 0.0 ? mod(f0 + 1.0, 64.0) : min(f0 + 1.0, 63.0);
    vec2 uv = vec2(q.x * mir * 0.5 + 0.5, 0.5 - q.y * 0.5) * 0.984 + 0.008;
    vUv4 = vec4(uv + vec2(mod(f0, 8.0), floor(f0 / 8.0)), uv + vec2(mod(f1, 8.0), floor(f1 / 8.0))) * 0.125;
    vK = vec4(layer, fract(fr), d5.w, 0.0);
    vAtt = exp(-dist * 0.0011);
    vec3 c0 = d5.xyz, c1 = d6.xyz;
    bool fire = layer >= 1.0;
    vEdge = c1 * iD.xyz;
    vCol = vec4(fire ? c0 * iD.xyz : mix(c0, c1, layer == -2.0 ? sqrt(u) : u) * iD.xyz, alpha);
    vK.w = lit > 0.5 ? 0.0 : 1.0;
    if (lit > 0.5) {
      // éclairage à six directions : le soleil est projeté sur les axes de la planche, le ciel par ses harmoniques
      vec3 s = (viewMatrix * vec4(uSunD, 0.0)).xyz, sun = uSunCol * iC.w * 0.3183, R = right * mir;
      float sr = dot(s, R), su = dot(s, up), upR = dot(viewMatrix[1].xyz, R), upU = dot(viewMatrix[1].xyz, up);
      vec3 zen = uSkyA.rgb, gnd = uSkyB.rgb, mean = (zen + gnd) * 0.5;
      vR = sun * max(0.0, sr) + zen * max(0.0, upR) * 0.5 + gnd * max(0.0, -upR) * 0.5;
      vL = sun * max(0.0, -sr) + zen * max(0.0, -upR) * 0.5 + gnd * max(0.0, upR) * 0.5;
      vU = sun * max(0.0, su) + zen * max(0.0, upU) * 0.6;
      // face éclairée, puis lumière traversant la fumée à contre-jour
      vF = mean * 0.55 + gnd * max(0.0, -su) * 0.15 + sun * (0.55 * max(0.0, s.z) + 0.55 * pow(max(0.0, -s.z), 4.0));
      #if FX_DYN > 0
      for (int i = 0; i < FX_DYN; i++) {
        if (i >= uDynCount) break;
        vec3 l = uDynPos[i].xyz - p; float r = length(l), at = max(0.0, 1.0 - r / uDynPos[i].w);
        vF += uDynCol[i] * at * at * 0.10 / (1.0 + r * r * 0.03);
      }
      #endif
    }
    gl_Position = projectionMatrix * mvPosition;
    vec3 transformed = p;
    #include <fog_vertex>
  }`;

const FRAG = `
  precision highp sampler2DArray;
  uniform sampler2DArray tFlip;
  varying vec4 vUv4;
  varying vec2 vQ;
  varying vec4 vCol;
  varying vec3 vEdge, vL, vR, vU, vF;
  varying float vH;
  flat varying vec4 vK;
  flat varying float vSoft, vAtt;
  #include <common>
  #include <fog_pars_fragment>
  void main() {
    float a, add = vK.w;
    vec3 c;
    if (vK.x >= 0.0) {
      vec4 t = mix(texture(tFlip, vec3(vUv4.xy, vK.x)), texture(tFlip, vec3(vUv4.zw, vK.x)), vK.y);
      vec2 e = smoothstep(1.0, 0.72, abs(vQ));                          // jamais de bord de vignette visible
      a = t.a * vCol.a * clamp(vH * vSoft, 0.0, 1.0) * e.x * e.y;
      if (a < 0.004) discard;
      if (vK.x < 0.5) c = vCol.rgb * (vL * t.r + vU * t.g + vR * t.b + vF);
      else {
        float h = clamp(t.r * (0.35 + 0.65 * vCol.a), 0.0, 1.0);
        c = vec3(0.030, 0.027, 0.025) * (vL * clamp(1.1 - t.b * 0.6, 0.0, 1.0) + vU * t.g + vR * t.b + vF) + mix(vEdge, vCol.rgb, smoothstep(0.15, 0.95, h)) * h * h * vK.z;
        // le gaz chaud peu dense rayonne sans masquer le fond
        add = h * (1.0 - t.a) * 0.6;
      }
    } else if (vK.x > -1.5) {
      float d = length(vQ); if (d >= 1.0) discard;
      float g = pow(1.0 - d, 2.4); a = (g + pow(g, 6.0) * 1.5) * vCol.a; c = vCol.rgb * vK.z;
    } else if (vK.x > -2.5) {
      float e = 1.0 - vQ.x * vQ.x; a = e * smoothstep(-1.0, 0.6, vQ.y) * smoothstep(1.0, 0.8, vQ.y) * vCol.a; c = vCol.rgb * (add > 0.5 ? vec3(vK.z) : (vU + vF));
    } else if (vK.x > -3.5) {
      float d = length(vQ); a = smoothstep(0.62, 0.93, d) * smoothstep(1.0, 0.95, d) * vCol.a; c = vCol.rgb * vK.z;
      if (a < 0.004) discard;
    } else {
      // tache irrégulière : la densité d'une image de fumée sert de masque
      float d = length(vQ), m = texture(tFlip, vec3((vQ * 0.42 + 0.5 + vec2(4.0, 3.0)) * 0.125, 0.0)).a;
      a = smoothstep(1.0, 0.2, d + 0.55 * (0.6 - m)) * vCol.a; if (a < 0.01) discard;
      c = vCol.rgb * (vU + vF);
    }
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    vec3 keep = gl_FragColor.rgb * vAtt;
    #include <fog_fragment>
    gl_FragColor = vec4(mix(gl_FragColor.rgb, keep, add) * a, a * max(1.0 - add, 0.8 * min(1.0, max(keep.r, max(keep.g, keep.b)))));
  }`;

// Grains portés par l'air près de la caméra, étirés par la vitesse : boîte périodique liée au monde, rien à calculer côté processeur.
const LINE_VERT = `
  attribute vec3 iSeed;
  uniform vec3 uCam, uVel;
  uniform vec4 uLine;            // demi-largeur de la boîte, sol, obturateur (s), opacité
  uniform vec3 uTint;
  ${COMMON}
  varying vec3 vC;
  varying vec2 vQ;
  void main() {
    vec3 B = vec3(uLine.x * 2.0, 13.0, uLine.x * 2.0), c = vec3(uCam.x, 0.0, uCam.z);
    vec3 p = (fract(iSeed - c / B) - 0.5) * B + c;
    p.y = uLine.y + 0.25 + iSeed.y * iSeed.y * 12.5;
    vec3 tail = -uVel * uLine.z * (0.6 + 0.8 * iSeed.z);
    vec4 a = viewMatrix * vec4(p, 1.0), b = viewMatrix * vec4(p + tail, 1.0);
    float d = -a.z, edge = 1.0 - smoothstep(0.55, 0.98, length(p.xz - uCam.xz) / uLine.x);
    float side = smoothstep(1.6, 4.5, length(p.xz + uVel.xz * dot(uCam.xz - p.xz, uVel.xz) / max(1.0, dot(uVel.xz, uVel.xz)) - uCam.xz));
    vec3 ax = a.xyz - b.xyz, n = normalize(cross(length(ax) > 1e-3 ? normalize(ax) : vec3(1.0, 0.0, 0.0), normalize(a.xyz)));
    float w = max(0.012, d * 0.0009);
    vec3 v = mix(b.xyz, a.xyz, position.y * 0.5 + 0.5) + n * position.x * w;
    vQ = position.xy;
    vC = uTint * (uSkyA.rgb + uSunCol * 0.3183 * 0.8) * edge * side * smoothstep(1.5, 5.0, d) * uLine.w * clamp(0.012 / w, 0.25, 1.0);
    gl_Position = d < 0.3 || -b.z < 0.3 || uLine.w < 0.01 ? vec4(2.0) : projectionMatrix * vec4(v, 1.0);
  }`;
const LINE_FRAG = `
  varying vec3 vC;
  varying vec2 vQ;
  void main() {
    float a = (1.0 - vQ.x * vQ.x) * (0.22 + 0.22 * vQ.y);
    gl_FragColor = vec4(vC * a, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const quad = () => new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3);

export class Particles {
  constructor(scene, max = 3072) {
    this.max = max; this.cap = max; this.head = 0; this.time = 1; this.dirty0 = max; this.dirty1 = -1; this.wrapped = false;
    this.range = { start: 0, count: 0 };
    this.data = new Float32Array(max * STRIDE);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE).setUsage(THREE.DynamicDrawUsage);
    this.buf.onUpload(() => { this.dirty0 = this.max; this.dirty1 = -1; });
    const g = this.geo = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', quad()); g.setIndex([0, 1, 2, 0, 2, 3]);
    ['iA', 'iB', 'iC', 'iD'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = 0;
    const white = new THREE.DataArrayTexture(new Uint8Array(12).fill(0), 1, 1, 3); white.needsUpdate = true;
    this.light = { uSkyA: { value: new THREE.Vector4() }, uSkyB: { value: new THREE.Vector4() }, uSunCol: G.uSunColor, uSunD: G.uSunDir };
    this.uniforms = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.light, uNow: { value: 1 }, uMaxFrac: { value: 0.5 }, uDef: { value: packTypes() }, uWind: G.uWind,
      tFlip: { value: white }, uDynPos: G.uDynPos, uDynCol: G.uDynCol, uDynCount: G.uDynCount,
    };
    this.mat = new THREE.ShaderMaterial({
      defines: { FX_DYN: 0 }, uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7;
    scene.add(this.mesh);

    // traînées de poussière dans l'air
    const n = 150, lg = this.lineGeo = new THREE.InstancedBufferGeometry(), sd = new Float32Array(n * 3);
    for (let i = 0; i < sd.length; i++) sd[i] = Math.random();
    lg.setAttribute('position', quad()); lg.setIndex([0, 1, 2, 0, 2, 3]); lg.setAttribute('iSeed', new THREE.InstancedBufferAttribute(sd, 3));
    this.lineMax = n;
    this.lineU = { ...this.light, uCam: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() }, uLine: { value: new THREE.Vector4(46, 0, 0.02, 0) }, uTint: { value: new THREE.Color(0xd8c0a0) } };
    this.lines = new THREE.Mesh(lg, new THREE.ShaderMaterial({ uniforms: this.lineU, vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.lines.frustumCulled = false; this.lines.renderOrder = 8;
    scene.add(this.lines);

    this.live = Array.from({ length: 12 }, () => ({ sys: null, t: 0, pos: new THREE.Vector3(), floor: 0, acc: new Float32Array(4) }));
    this._sh = makeSH4(); this.q = 1; this.sunVis = 1; this.dust = new THREE.Color(0xc9a878); this.asked = false;
  }

  // Palier : capacité, taille à l'écran, lumières dynamiques. Appelé après setTier().
  configure(q) {
    this.q = q;
    this.cap = Math.round(this.max * Math.max(0.35, q));
    this.lineGeo.instanceCount = Math.round(this.lineMax * (0.4 + 0.6 * q));
    this.uniforms.uMaxFrac.value = T.xr || T.name === 'basse' ? 0.32 : T.name === 'moyenne' ? 0.42 : 0.6;
    const dyn = Math.min(2, T.dynLights);
    if (this.mat.defines.FX_DYN !== dyn) { this.mat.defines.FX_DYN = dyn; this.mat.needsUpdate = true; }
    this.loadSheets(T.texSize >= 512 && T.name !== 'basse' ? 1024 : 512);
    this.clear();
  }

  loadSheets(size) {
    if (this.asked) return;
    this.asked = true;
    const data = new Uint8Array(size * size * 4 * 3); let left = 3;
    ['smoke', 'blast', 'fire'].forEach((n, i) => loadFx(n, size, (src) => {
      const c = document.createElement('canvas'); c.width = c.height = size;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, size, size);
      data.set(x.getImageData(0, 0, size, size).data, i * size * size * 4);
      if (--left) return;
      const t = new THREE.DataArrayTexture(data, size, size, 3);
      t.format = THREE.RGBAFormat; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
      this.uniforms.tFlip.value.dispose(); this.uniforms.tFlip.value = t;
    }));
  }

  // Écrit une particule. type : indice dans TYPE_NAMES.
  spawn(type, x, y, z, vx, vy, vz, life, scale, floor, r, g, b, a) {
    const i = this.head, d = this.data; let o = i * STRIDE;
    this.head = i + 1;
    if (this.head >= this.cap) { this.head = 0; this.wrapped = true; }
    d[o++] = x; d[o++] = y; d[o++] = z; d[o++] = this.time;
    d[o++] = vx; d[o++] = vy; d[o++] = vz; d[o++] = life;
    d[o++] = type + Math.random() * 0.998; d[o++] = scale; d[o++] = floor; d[o++] = this.sunVis;
    d[o++] = r; d[o++] = g; d[o++] = b; d[o] = a;
    if (i < this.dirty0) this.dirty0 = i;
    if (i > this.dirty1) this.dirty1 = i;
  }

  // Joue un système. vel : vitesse héritée ; dir : direction (dir x reach = vitesse moyenne) ; tint : couleur ; floor : hauteur du sol.
  play(name, pos, { vel = null, dir = null, k = 1, reach = 1, size = 1, floor = pos.y - 1.6, tint = null, alpha = 1, only = null } = NONE) {
    const sys = SYSTEMS[name];
    let cont = false;
    for (const e of sys) {
      if (e.rate) { cont = true; continue; }
      if (only && e.type !== only) continue;
      const want = e.n * k * (e.n > 2 ? 0.35 + 0.65 * this.q : 1), n = Math.floor(want) + (Math.random() < want % 1 ? 1 : 0);
      for (let i = 0; i < n; i++) this.emit(e, pos.x, pos.y, pos.z, vel, dir, reach, size, floor, tint, alpha);
    }
    if (!cont) return;
    let slot = this.live[0];
    for (const l of this.live) if (!l.sys) { slot = l; break; }
    slot.sys = sys; slot.t = 0; slot.pos.copy(pos); slot.floor = floor; slot.acc.fill(0);
  }

  emit(e, x, y, z, vel, dir, reach, size, floor, tint, alpha) {
    const R = Math.random, ty = e._ty ?? (e._ty = TYPE_NAMES.indexOf(e.type)), t = TYPES[e.type];
    const at = (e.at || 0) * Math.min(1.5, size), sp = e.speed ? (e.speed[0] + (e.speed[1] - e.speed[0]) * R()) * reach : 0;
    const a = R() * 6.2832, cy = e.ring ? 0 : R() * 2 - 1, cr = Math.sqrt(1 - cy * cy);
    let vx = Math.cos(a) * cr * sp, vy = cy * sp * 0.6 + (e.up || 0) * sp, vz = Math.sin(a) * cr * sp;
    if (dir && e.dir) { const j = sp * e.dir * 1.6; vx = vx * 0.35 + dir.x * j; vy = vy * 0.35 + dir.y * j; vz = vz * 0.35 + dir.z * j; }
    if (vel && e.inherit) { const h = e.inherit * (0.9 + 0.2 * R()); vx += vel.x * h; vy += vel.y * h; vz += vel.z * h; }
    const sc = (e.scale ? e.scale[0] + (e.scale[1] - e.scale[0]) * R() : 1) * size, life = e.life[0] + (e.life[1] - e.life[0]) * R();
    // la poussière et les gravillons prennent la couleur du sol du circuit
    const c = (tint && !t.lit) ? tint : (t.lit && !t.emit && t.c0 === 0xffffff && t.c1 === 0xffffff && e.type !== 'drop' ? this.dust : WHITE);
    this.spawn(ty, x + (R() - 0.5) * 2 * at, y + (R() - 0.5) * 2 * at * (e.ring ? 0.2 : 0.7), z + (R() - 0.5) * 2 * at, vx, vy, vz, life, sc, floor, c.r, c.g, c.b, alpha);
  }

  update(dt, cam, vel, speed, boost, groundY, stretch) {
    this.time += dt;
    this.uniforms.uNow.value = this.time;
    for (const l of this.live) {
      if (!l.sys) continue;
      l.t += dt; let alive = false;
      l.sys.forEach((e, i) => {
        if (!e.rate || l.t > e.dur) return;
        alive = true;
        l.acc[i] += e.rate * dt * (0.4 + 0.6 * this.q) * Math.min(1, (e.dur - l.t) * 1.2);
        while (l.acc[i] >= 1) { l.acc[i]--; this.emit(e, l.pos.x, l.pos.y, l.pos.z, null, null, 1, 1, l.floor, null, 1); }
      });
      if (!alive) l.sys = null;
    }
    // lumière ambiante au point de vue : sonde précalculée (tunnels, canyons), sinon ciel
    this.sunVis = bake.probe(cam.x, cam.y, cam.z, this._sh);
    const s = this._sh, A = this.light.uSkyA.value, B = this.light.uSkyB.value;
    A.set(s[0].x * 0.282 + s[1].x * 0.325, s[0].y * 0.282 + s[1].y * 0.325, s[0].z * 0.282 + s[1].z * 0.325, 0);
    B.set(s[0].x * 0.282 - s[1].x * 0.325, s[0].y * 0.282 - s[1].y * 0.325, s[0].z * 0.282 - s[1].z * 0.325, 0);
    for (const k of ['x', 'y', 'z']) { if (A[k] < 0) A[k] = 0; if (B[k] < 0) B[k] = 0; }

    const L = this.lineU.uLine.value;
    L.y = groundY; L.z = 0.012 * stretch * (boost ? 1.6 : 1);
    L.w = Math.min(1, Math.max(0, (speed - 45) / 150)) * 0.30 + (boost ? 0.10 : 0);
    this.lineU.uCam.value.copy(cam); this.lineU.uVel.value.copy(vel);
    this.lines.visible = L.w > 0.01;

    // seule la plage écrite pendant l'image est envoyée à la carte graphique
    if (this.dirty1 >= 0) {
      this.geo.instanceCount = this.wrapped ? this.cap : Math.max(this.geo.instanceCount, this.dirty1 + 1);
      this.range.start = this.dirty0 * STRIDE; this.range.count = (this.dirty1 - this.dirty0 + 1) * STRIDE;
      this.buf.updateRanges.length = 0; this.buf.updateRanges.push(this.range);
      this.buf.needsUpdate = true;
    }
  }

  clear() {
    for (let i = 0; i < this.max; i++) this.data[i * STRIDE + 3] = -1e6;
    this.head = 0; this.wrapped = false; this.geo.instanceCount = 0; this.dirty0 = this.max; this.dirty1 = -1;
    this.buf.clearUpdateRanges(); this.buf.needsUpdate = true;
    for (const l of this.live) l.sys = null;
  }
}
const WHITE = new THREE.Color(1, 1, 1), NONE = {};
