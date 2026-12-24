// Volumes de gaz lumineux : flammes de réacteur, arc d'énergie et halos d'un glisseur (un seul appel de rendu), et jets de
// flammes du circuit. Le cône est parcouru au lancer de rayon dans un cylindre englobant : la forme reste juste sous tous les angles,
// même vue dans l'axe. Nombre de pas selon le palier ; aucun calcul côté processeur hormis quelques uniforms.
import * as THREE from 'three';
import { T } from '../tier.js';
import { G } from '../shared.js';
import { loadFx } from './surface.js';

const neutral = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); neutral.needsUpdate = true;
export const NOISE = { value: neutral };
let asked = false;
export function loadNoise() {
  if (asked) return; asked = true;
  loadFx('noise', 256, (im) => { const t = new THREE.Texture(im); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 1; t.needsUpdate = true; NOISE.value = t; });
}
export const steps = () => ({ basse: 5, vr: 7, moyenne: 7, haute: 12, ultra: 16 }[T.name] || 8);

// Portion [t0, t1] d'un rayon dans le cylindre |xy| < R, 0 < z < L ; bruit entrelacé pour cacher les tranches.
export const RAY = `
  vec2 rayTube(vec3 o, vec3 d, float R, float L) {
    float a = max(dot(d.xy, d.xy), 1e-6), b = dot(o.xy, d.xy), c = dot(o.xy, o.xy) - R * R, q = b * b - a * c;
    if (q <= 0.0) return vec2(0.0);
    q = sqrt(q);
    float iz = abs(d.z) < 1e-5 ? 1e5 : 1.0 / d.z, z0 = -o.z * iz, z1 = (L - o.z) * iz;
    return vec2(max(max((-b - q) / a, min(z0, z1)), 0.0), min((-b + q) / a, max(z0, z1)));
  }
  float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

const VERT = `
  attribute vec4 aFx;     // genre (0 flamme, 1 arc, 2 halo), côté 0/1, graine, u le long de l'arc
  attribute vec4 aNoz;    // y, z, rayon de la tuyère, longueur relative
  uniform mat4 uEng[2];
  uniform vec4 uState;    // temps, poussée, turbo, arc allumé
  uniform vec2 uHealth;
  uniform vec4 uArc;      // x, y, z de l'électrode dans le repère du réacteur, agitation
  varying vec3 vP;
  varying vec4 vK;        // genre, intensité, longueur, rayon
  varying vec2 vUv2;
  flat varying vec3 vCam;
  float h1(float n) { return fract(sin(n * 127.1) * 43758.5453) * 2.0 - 1.0; }
  float jag(float x, float s) { float i = floor(x); return mix(h1(i + s), h1(i + 1.0 + s), fract(x)); }
  vec3 strand(vec3 A, vec3 B, float u, float seed) {
    float env = pow(sin(3.14159 * clamp(u, 0.0, 1.0)), 0.7), f = uState.x * 17.0 + seed * 3.1, k = floor(f), m = smoothstep(0.55, 1.0, fract(f));
    vec3 o = vec3(0.0);
    for (int i = 0; i < 2; i++) {
      float s = seed * 91.0 + (k + float(i)) * 13.7, w = i == 0 ? 1.0 - m : m;
      o.yz += w * vec2(jag(u * 5.0, s) + 0.5 * jag(u * 13.0, s + 5.0) + 0.22 * jag(u * 31.0, s + 9.0), jag(u * 5.0, s + 40.0) + 0.5 * jag(u * 13.0, s + 45.0) + 0.22 * jag(u * 31.0, s + 49.0));
    }
    return mix(A, B, u) + o * env * uArc.w * (seed < 0.5 ? 0.75 : 1.5) + vec3(0.0, 0.10 * env * sin(uState.x * 2.3 + seed * 4.0), 0.0);
  }
  void main() {
    int side = int(aFx.y + 0.5);
    mat4 M = modelViewMatrix * uEng[side];
    float thr = uState.y, boost = uState.z, hp = side == 0 ? uHealth.x : uHealth.y;
    vK = vec4(aFx.x, 0.0, 1.0, 1.0); vUv2 = position.xy; vP = vec3(0.0); vCam = vec3(0.0);
    if (aFx.x < 0.5) {
      // flamme : cylindre englobant, repère de la tuyère
      float flick = 0.94 + 0.06 * sin(uState.x * 61.0 + aFx.z * 40.0) + (1.0 - hp) * 0.45 * h1(floor(uState.x * 14.0) + aFx.z * 7.0);
      float len = (0.7 + 3.5 * thr + 2.9 * boost) * aNoz.w * flick * (0.3 + 0.7 * hp), R = aNoz.z * 1.28;
      vP = vec3(position.xy * R, position.z * len);
      vK.yzw = vec3((0.25 + 0.75 * thr + 0.35 * boost) * (0.35 + 0.65 * hp), len, aNoz.z);
      vec3 off = vec3(0.0, aNoz.x, aNoz.y);
      vCam = -(transpose(mat3(M)) * (M * vec4(off, 1.0)).xyz);
      vec4 mv = M * vec4(vP + off, 1.0);
      vK.y *= exp(mv.z * 0.0011);
      gl_Position = thr + boost < 0.02 ? vec4(2.0) : projectionMatrix * mv;
    } else if (aFx.x < 1.5) {
      vec3 A = (uEng[0] * vec4(-uArc.x, uArc.yz, 1.0)).xyz, B = (uEng[1] * vec4(uArc.xyz, 1.0)).xyz;
      vec3 a = (modelViewMatrix * vec4(strand(A, B, aFx.w - 0.012, aFx.z), 1.0)).xyz, b = (modelViewMatrix * vec4(strand(A, B, aFx.w + 0.012, aFx.z), 1.0)).xyz;
      vec3 c = (a + b) * 0.5, n = normalize(cross(normalize(b - a), normalize(c)));
      float w = (aFx.z < 0.5 ? 0.30 : 0.13) * (1.0 + 0.5 * boost);
      vK.y = uState.w * exp(c.z * 0.0011) * (aFx.z < 0.5 ? 1.0 : 0.35 + 0.65 * step(0.0, h1(floor(uState.x * 11.0) + aFx.z * 3.0)));
      gl_Position = uState.w < 0.01 ? vec4(2.0) : projectionMatrix * vec4(c + n * position.y * w, 1.0);
    } else {
      // halo : à la sortie de la tuyère ou sur l'électrode
      bool arc = aFx.z > 0.5;
      vec3 p = arc ? vec3(side == 0 ? -uArc.x : uArc.x, uArc.yz) : vec3(0.0, aNoz.x, aNoz.y + aNoz.z * 0.3);
      vec4 mv = M * vec4(p, 1.0);
      float face = 0.25 + 0.75 * max(0.0, dot(normalize(-mv.xyz), normalize(M[2].xyz)));
      vK.y = (arc ? uState.w * 0.55 : (0.10 + 0.5 * thr + 0.7 * boost) * face * (0.35 + 0.65 * hp)) * exp(mv.z * 0.0011);
      vK.z = arc ? 1.0 : 0.0;
      mv.xy += position.xy * (arc ? 0.42 : aNoz.z * (2.7 + 0.8 * boost));
      mv.z += arc ? 0.05 : aNoz.z * 0.4;
      gl_Position = vK.y < 0.01 ? vec4(2.0) : projectionMatrix * mv;
    }
  }`;

const FRAG = `
  uniform vec4 uState;
  uniform vec3 uFlame, uArcCol;
  uniform sampler2D tNoise;
  varying vec3 vP;
  varying vec4 vK;
  varying vec2 vUv2;
  flat varying vec3 vCam;
  ${RAY}
  void main() {
    vec3 col = vec3(0.0);
    if (vK.x < 0.5) {
      vec3 d = normalize(vP - vCam);
      float R = vK.w, L = vK.z;
      vec2 t = rayTube(vCam, d, R * 1.26, L);
      float ds = (t.y - t.x) / float(PLUME_STEPS);
      if (ds <= 0.0) discard;
      vec3 hot = mix(vec3(1.0, 0.70, 0.36), vec3(0.42, 0.68, 1.0), uState.z), body = mix(uFlame, vec3(0.12, 0.34, 1.0), uState.z * 0.85);
      float s = t.x + ds * dither(gl_FragCoord.xy), cell = R * mix(1.55, 1.9, uState.z);
      for (int i = 0; i < PLUME_STEPS; i++) {
        vec3 p = vCam + d * s; s += ds;
        float z = p.z / L, n = texture2D(tNoise, vec2(p.x * 0.9 + p.y * 0.55, p.z * 0.24 - uState.x * 2.6)).g - 0.5;
        float r = length(p.xy) / (R * (1.05 - 0.75 * pow(z, 1.35)) * (1.0 + n * (0.25 + 1.5 * z)));
        float k = p.z / cell, fall = 1.0 - z;
        // diamants de Mach : cellules de choc régulières, plus nettes près de la tuyère
        float dia = exp(-pow((fract(k + 0.35) - 0.5) * 4.6, 2.0)) * exp(-pow(r * 2.7, 2.0)) * exp(-k * 0.32);
        float core = exp(-r * r * 7.0) * fall * fall, sheath = exp(-r * r * 2.2) * fall * (0.55 + 0.9 * n);
        col += (hot * (core * 1.5 + dia * (3.0 + 3.0 * uState.z)) + body * max(0.0, sheath) * 1.7) * smoothstep(1.25, 0.85, r);
      }
      col *= ds / R * vK.y * 2.6;
      col /= 1.0 + 0.24 * max(col.r, max(col.g, col.b));   // vue dans l'axe : le gaz sature sans tout blanchir
    } else if (vK.x < 1.5) {
      float v = abs(vUv2.y);
      col = (vec3(0.8, 0.92, 1.0) * exp(-v * v * 420.0) * 22.0 + uArcCol * (exp(-v * v * 40.0) * 3.2 + pow(max(0.0, 1.0 - v), 3.0) * 0.55)) * vK.y;
    } else {
      float v = length(vUv2), g = pow(max(0.0, 1.0 - v), 2.6);
      if (v > 1.0) discard;
      col = mix(mix(uFlame, vec3(0.5, 0.75, 1.0), uState.z * 0.7), uArcCol, vK.z) * (g * 0.62 + pow(g, 5.0) * 3.0) * vK.y;
    }
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    // un gaz très lumineux efface ce qui est derrière lui : la teinte survit devant un sol clair, avec ou sans post-traitement HDR
    gl_FragColor.a = min(1.0, max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b))) * 0.92;
    #include <colorspace_fragment>
  }`;

// Géométrie commune : cylindres des flammes, rubans de l'arc, halos. noz = [[y, z, rayon, longueur], ...] par réacteur.
function fxGeometry(noz) {
  const pos = [], fx = [], nz = [], idx = [];
  const add = (p, f, n) => { pos.push(...p); fx.push(...f); nz.push(...n); return pos.length / 3 - 1; };
  for (const side of [0, 1]) noz.forEach((n, k) => {
    const S = 10, a = [], b = [], seed = (side * 2 + k) * 0.23;
    for (let i = 0; i < S; i++) { const t = (i / S) * Math.PI * 2, c = Math.cos(t) * 1.06, s = Math.sin(t) * 1.06; a.push(add([c, s, 0], [0, side, seed, 0], n)); b.push(add([c, s, 1], [0, side, seed, 0], n)); }
    for (let i = 0; i < S; i++) { const j = (i + 1) % S; idx.push(a[i], a[j], b[j], a[i], b[j], b[i]); if (i > 1) idx.push(a[0], a[i], a[i - 1], b[0], b[i - 1], b[i]); }
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map((p) => add([p[0], p[1], 0], [2, side, 0, 0], n));
    idx.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    if (!k) { const e = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map((p) => add([p[0], p[1], 0], [2, side, 1, 0], n)); idx.push(e[0], e[2], e[1], e[0], e[3], e[2]); }
  });
  for (let s = 0; s < 3; s++) {
    const N = s ? 20 : 36; let prev = null;
    for (let i = 0; i <= N; i++) {
      const u = i / N, a = add([0, -1, 0], [1, 0, s, u], [0, 0, 1, 1]), b = add([0, 1, 0], [1, 0, s, u], [0, 0, 1, 1]);
      if (prev) idx.push(prev[0], a, b, prev[0], b, prev[1], prev[0], b, a, prev[0], prev[1], b); // deux faces
      prev = [a, b];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aFx', new THREE.Float32BufferAttribute(fx, 4));
  g.setAttribute('aNoz', new THREE.Float32BufferAttribute(nz, 4));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -5), 11);
  return g;
}

// noz : tuyères dans le repère d'un réacteur ; electrode : [x (côté droit), y, z]
export function makePlume(look, noz, electrode) {
  loadNoise();
  const mat = new THREE.ShaderMaterial({
    defines: { PLUME_STEPS: steps() },
    uniforms: {
      uEng: { value: [new THREE.Matrix4(), new THREE.Matrix4()] }, uState: { value: new THREE.Vector4() }, uHealth: { value: new THREE.Vector2(1, 1) },
      uArc: { value: new THREE.Vector4(electrode[0], electrode[1], electrode[2], 0.13) }, uFlame: { value: new THREE.Color(look.flame) }, uArcCol: { value: new THREE.Color(look.binder) }, tNoise: NOISE,
    },
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(fxGeometry(noz), mat);
  mesh.renderOrder = 6;
  return mesh;
}

// ------------------------------------------------------------------ jets de flammes du circuit
// Un appel pour tous les jets : cylindre englobant instancié ; iJet = date du dernier allumage, date d'extinction, longueur, rayon.
const JET_VERT = `
  attribute vec4 iJet;
  attribute vec4 iCore;     // couleur, hauteur de la bouche au-dessus du sol
  attribute vec3 iEdge;
  uniform float uT;
  varying vec3 vP;
  flat varying vec3 vCam, vCore, vEdge;
  flat varying vec4 vUp;
  flat varying vec4 vJ;     // longueur, rayon, intensité, graine
  void main() {
    float on = uT - iJet.x, off = uT - iJet.y;
    float grow = smoothstep(0.0, 0.16, on) * (1.0 - smoothstep(0.0, 0.32, off)), pilot = 0.0;
    float L = iJet.z * (0.15 + 0.85 * grow), R = iJet.w;
    vP = vec3(position.xy * R, position.z * L);
    vec3 U = transpose(mat3(instanceMatrix)) * vec3(0.0, 1.0, 0.0);
    vP += U * max(0.0, 0.08 - (iCore.w + dot(vP, U)));       // volume rogné au ras du sol (sinon ses faces arrière y disparaissent)
    mat4 M = modelViewMatrix * instanceMatrix;
    vCam = -(transpose(mat3(M)) * M[3].xyz);
    vJ = vec4(L, R, grow, fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071) * 9.0);
    vCore = iCore.rgb; vEdge = iEdge; vUp = vec4(U, iCore.w);
    gl_Position = grow <= 0.001 ? vec4(2.0) : projectionMatrix * (M * vec4(vP, 1.0));
  }`;
const JET_FRAG = `
  uniform float uT;
  uniform sampler2D tNoise;
  varying vec3 vP;
  flat varying vec3 vCam, vCore, vEdge;
  flat varying vec4 vJ, vUp;
  ${RAY}
  void main() {
    vec3 d = normalize(vP - vCam);
    float L = vJ.x, R = vJ.y;
    vec2 t = rayTube(vCam, d, R, L);
    float ds = (t.y - t.x) / float(PLUME_STEPS);
    if (ds <= 0.0) discard;
    float s = t.x + ds * dither(gl_FragCoord.xy + fract(uT) * 61.0), tr = 1.0;
    vec3 col = vec3(0.0);
    for (int i = 0; i < PLUME_STEPS; i++) {
      vec3 p = vCam + d * s; s += ds;
      float h = vUp.w + dot(p, vUp.xyz), z = p.z / L, sp = uT * 1.55 + vJ.w;
      // deux nappes de bruit croisées, qui défilent plus lentement en s'éloignant de la buse
      float n = texture2D(tNoise, vec2(p.x * 0.11 + p.y * 0.05, p.z * 0.062 - sp)).r * 0.62 + texture2D(tNoise, vec2(p.y * 0.17 - p.x * 0.07, p.z * 0.12 - sp * 1.7)).b * 0.55;
      p -= vUp.xyz * (0.9 * z * z);                    // les gaz chauds montent
      float w = R * (0.10 + 0.68 * pow(z, 0.62)) * (1.0 - 0.5 * smoothstep(0.7, 1.0, z));
      float r = length(p.xy) / w;
      float den = clamp((1.12 - r) * 1.5 + (n - 0.62) * (1.3 + 3.2 * z), 0.0, 1.0) * smoothstep(1.0, 0.6, z + (0.5 - n) * 0.5) * smoothstep(-0.05, 0.9, h);
      float a = 1.0 - exp(-den * ds * 0.6), heat = clamp(den * 0.5 + (n - 0.6) * 2.4 - z * 0.6 - r * 0.3 + 0.5, 0.0, 1.0);
      // du bord vers le cœur : suie rougeoyante, couleur du gaz, teinte intermédiaire, incandescence
      vec3 e = mix(mix(vEdge * vEdge * 0.5, vEdge * 0.9 + vCore * 0.05, smoothstep(0.0, 0.35, heat)), mix(vEdge * 1.1 + vCore * 0.24, vCore, smoothstep(0.6, 1.0, heat)), smoothstep(0.2, 0.7, heat)) * (0.3 + 0.5 * heat + 1.5 * heat * heat * heat);
      col += e * a * tr; tr *= 1.0 - a * 0.85;
    }
    col /= 1.0 + 0.3 * max(col.r, max(col.g, col.b));
    gl_FragColor = vec4(col * vJ.z, 1.0);
    #include <tonemapping_fragment>
    gl_FragColor.a = (1.0 - tr) * vJ.z;
    #include <colorspace_fragment>
  }`;

export function makeJets(n) {
  loadNoise();
  const base = new THREE.CylinderGeometry(1.08, 1.08, 1, 10, 1).rotateX(Math.PI / 2).translate(0, 0, 0.5), g = new THREE.InstancedBufferGeometry();
  g.index = base.index; g.setAttribute('position', base.attributes.position);
  const jet = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), core = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), edge = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
  g.setAttribute('iJet', jet); g.setAttribute('iCore', core); g.setAttribute('iEdge', edge);
  const mat = new THREE.ShaderMaterial({
    defines: { PLUME_STEPS: steps() }, uniforms: { uT: G.uTime, tNoise: NOISE }, vertexShader: JET_VERT, fragmentShader: JET_FRAG, side: THREE.BackSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.InstancedMesh(g, mat, n);
  mesh.frustumCulled = false; mesh.renderOrder = 6;
  return { mesh, jet, core, edge };
}
