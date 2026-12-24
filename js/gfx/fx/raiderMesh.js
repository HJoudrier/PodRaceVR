// Nids de tireurs : poste fortifié, affût lourd et pillard animés dans le vertex shader (aucun squelette, aucun calcul par image côté
// processeur). Chaque sommet appartient à une pièce ; chaque instance ne reçoit que des DATES (visée, tir, abri) quand son état change.
import * as THREE from 'three';
import { Kit, BAND, curve } from './meshkit.js';
import { surfaceMaterial } from './surface.js';
import { G } from '../shared.js';
import { T } from '../tier.js';

// Pièces : 0 poste fixe, 1 affût (lacet, site, recul), 2 buste, 3 tête, 4 tunique (tissu), 5 fanion (tissu)
const FIX = 0, GUN = 1, TORSO = 2, HEAD = 3, ROBE = 4, FLAG = 5;
const DECK = 1.5;                              // hauteur du plancher
const H = 1.35;                                // stature : lisible depuis la piste
const PI = Math.PI, mix = THREE.MathUtils.lerp;

export function raiderGeometry(look) {
  const K = new Kit(), hi = T.lodBias >= 1, S = hi ? 14 : 8;
  const wood = [0x6a4c30, 0.8, 0], steel = [0x83858a, 0.45, 1], dark = [0x2e2c2a, 0.6, 0.7], rust = [0x7a4426, 0.75, 0.35], bag = [0xa58e68, 0.9, 0], robe = [look.robe, 0.85, 0], sash = [look.sash, 0.8, 0], hood = [look.head, 0.85, 0];
  // --- poste : pilotis, plancher, sacs, bidons
  K.on(FIX);
  for (const x of [-1, 1]) for (const z of [-1, 1]) K.mat(...wood).tube([[x * 1.75, -2.2, z * 1.55], [x * 1.45, DECK - 0.1, z * 1.35]], 0.13, 6, { band: 'cloth' });
  for (const s of [-1, 1]) K.mat(...rust).tube([[s * 1.6, -0.9, -1.45], [s * 1.5, DECK - 0.3, 1.4]], 0.05, 5).tube([[-1.6, -0.6, s * 1.45], [1.5, DECK - 0.35, s * 1.4]], 0.05, 5);
  const planks = hi ? 7 : 4, w = 3.3 / planks;
  for (let k = 0; k < planks; k++) K.mat(...wood).shade(0.8 + 0.3 * ((k * 0.37) % 1)).push().move(-1.65 + w * (k + 0.5), DECK - 0.05, 0).box(w - 0.03, 0.1, 3.1 + 0.25 * ((k * 0.61) % 1), 0.015, 'cloth').pop();
  for (let r = 0; r < 2; r++) for (let k = 0; k < 5 - r; k++) K.mat(...bag).shade(0.85 + 0.25 * ((k * 0.41 + r * 0.3) % 1)).push().move((k - 2 + r * 0.5) * 0.66, DECK + 0.14 + r * 0.24, -1.42).scale(0.37, 0.15, 0.22).ball(1, hi ? 10 : 7, hi ? 6 : 4, { band: 'cloth' }).pop();
  K.mat(...rust).push().move(-1.25, DECK, 0.95).rot(-PI / 2, 0, 0).lathe([[0.3, 0], [0.3, 0.3], [0.315, 0.32], [0.3, 0.34], [0.3, 0.75], [0, 0.76]], S, { band: 'hull' }).pop();
  K.mat(...dark).push().move(1.2, DECK + 0.2, 0.95).rot(0, 0.3, 0).box(0.8, 0.4, 0.5, 0.03, 'hull').pop();
  // mât et fanion aux couleurs de la bande
  K.mat(...steel).tube([[-1.45, DECK - 0.4, 1.3], [-1.45, DECK + 5.2, 1.3]], (t) => 0.055 - 0.025 * t, 6);
  K.on(FLAG).mat(...sash);
  const fn = hi ? 10 : 6;
  for (const f of [false, true]) K.grid(fn, 3, (i, j, o) => { const u = i / fn; return o.set(-1.45 + u * 2.3, DECK + 5.1 - (j / 3) * 1.05 * (1 - 0.35 * u) - 0.1 * u, 1.3 + (f ? 0.006 : -0.006)); }, { flip: f, uv: (u, v) => [u * 0.6, mix(...BAND.cloth, v)] });

  // --- affût : axe du canon à x = 0,85, y = 3,7, bouche à z = -4,4 (point de départ des tirs, fixé par le jeu)
  const gx = 0.85, gy = 3.7;
  K.on(FIX).mat(...dark).push().move(gx, DECK, -0.55).rot(-PI / 2, 0, 0).lathe([[0.42, 0], [0.4, 0.08], [0.16, 0.3], [0.13, gy - DECK - 0.35]], S, { band: 'metal' }).pop();
  K.on(GUN);
  K.mat(...steel).push().move(gx, gy - 0.3, -0.55).box(0.34, 0.3, 0.4, 0.04, 'metal').pop();
  K.mat(...dark).push().move(gx, gy, -0.35).box(0.28, 0.34, 1.5, 0.05, 'metal').pop();
  K.push().move(gx, gy, 0);
  K.mat(...steel).lathe([[0.02, -4.4], [0.115, -4.4], [0.125, -4.36], [0.125, -4.0], [0.07, -3.95], [0.07, -2.4]], S, { band: 'brushed', wear: [0, 1, 1, 1, 0, 0] });
  K.mat(...dark).lathe([[0.075, -2.45], [0.135, -2.4], [0.135, -1.15], [0.1, -1.05]], S, { band: 'vent', wear: [1, 1, 0, 0] });
  K.mat(0xff5a28, 0.4, 0, 0.16); for (let k = 0; k < 3; k++) K.push().move(0, 0, -1.0 + k * 0.09).lathe([[0.12, -0.03], [0.15, 0], [0.12, 0.03]], S, { band: 'plain' }).pop();
  K.mat(...steel).push().move(-0.02, 0.26, -0.45).rod(0.055, -0.28, 0.2, S).mat(0x301008, 0.05, 0.9).disc(0.05, 0.201, S, { band: 'plain' }).pop();   // lunette
  K.mat(...rust).push().move(0.27, -0.05, -0.35).rot(0, PI / 2, 0).rod(0.23, -0.1, 0.12, S, { band: 'metal' }).pop();                                  // tambour
  if (hi) K.mat(0x151515, 0.7).tube(curve([[0.36, -0.2, -0.3], [0.5, -0.8, 0.0], [0.42, -1.5, 0.3], [0.3, -2.0, 0.6]], 10), 0.045, 6, { band: 'ribs' });
  for (const s of [-1, 1]) K.mat(...dark).push().move(s * 0.13, -0.1, 0.5).rot(0.4, 0, 0).box(0.05, 0.24, 0.05, 0.01).pop();
  // bouclier : deux plaques inclinées, fente de visée
  for (const s of [-1, 1]) {
    K.mat(...rust).push().move(s * 0.62 + (s < 0 ? -0.1 : 0.05), -0.5, -0.95).rot(-0.12, s * -0.28, 0).box(0.9, 1.7, 0.06, 0.02, 'hull').pop();
    K.mat(...sash).push().move(s * 0.62 + (s < 0 ? -0.1 : 0.05), -0.32, -0.99).rot(-0.12, s * -0.28, 0).box(0.92, 0.14, 0.065, 0.01, 'hull').pop();
  }
  K.pop();

  // --- pillard, derrière la lunette (repère : pieds sur le plancher, échelle H)
  K.push().move(0.36, DECK, 0.72).scale(H, H, H);
  // fût de tissu : anneaux [y, rx, rz, plis]
  const loft = (rings, seg, folds, m, band) => {
    K.mat(...m).grid(seg, rings.length - 1, (i, j, o) => { const a = -(i / seg) * 2 * PI, [y, rx, rz, f] = rings[j], k = 1 + folds * f * Math.sin(a * 7 + j) + folds * 0.6 * f * Math.sin(a * 11 + 2); return o.set(Math.cos(a) * rx * k, y, Math.sin(a) * rz * k); },
      { closeU: true, uv: (u, v) => [u * 0.5, mix(...BAND[band], v)], shade: (i) => 0.82 + 0.18 * Math.sin((i / seg) * 2 * PI * 7) });
  };
  K.on(ROBE); loft([[0.04, 0.36, 0.33, 1], [0.35, 0.32, 0.29, 0.9], [0.7, 0.26, 0.22, 0.6], [1.0, 0.2, 0.16, 0.2]], hi ? 28 : 14, 0.11, robe, 'cloth');
  K.on(TORSO); loft([[0.96, 0.215, 0.17, 0.2], [1.08, 0.2, 0.155, 0.2], [1.32, 0.235, 0.16, 0.3], [1.46, 0.2, 0.14, 0.2], [1.54, 0.09, 0.09, 0]], hi ? 20 : 10, 0.05, robe, 'cloth');
  K.mat(...sash).push().move(0, 1.04, 0).rot(-PI / 2, 0, 0).lathe([[0.19, -0.07], [0.235, -0.05], [0.235, 0.05], [0.19, 0.07]], S, { band: 'cloth', shape: (a) => [Math.cos(a), Math.sin(a) * 0.8] }).pop();
  K.mat(...dark).push().move(0, 1.24, 0.21).box(0.3, 0.38, 0.16, 0.04, 'leather').pop();
  if (hi) { K.mat(...sash).push().move(0, 1.46, 0.2).rot(0, PI / 2, 0).rod(0.075, -0.21, 0.21, 10, { band: 'cloth' }).pop(); K.mat(...dark).tube(curve([[0.2, 1.44, 0.06], [0.08, 1.28, -0.17], [-0.17, 1.06, -0.1]], 8), 0.028, 6, { band: 'leather', width: 1.8 }); }
  // bras tendus vers les poignées
  for (const s of [-1, 1]) {
    const grip = [(gx - 0.36) / H + s * 0.10, (gy - 0.15 - DECK) / H, (0.52 - 0.72) / H];
    K.mat(...robe).tube(curve([[s * 0.21, 1.41, 0.0], [s * 0.3 + (s > 0 ? 0.08 : 0.02), 1.26, -0.02], grip], hi ? 8 : 4), (t) => 0.078 - 0.03 * t, hi ? 8 : 6, { band: 'cloth' });
    K.mat(...dark).push().move(...grip).ball(0.05, 7, 5, { band: 'leather' }).pop();
  }
  // tête : chèche enroulé, lunettes, respirateur
  K.on(HEAD);
  K.mat(...hood).push().move(0, 1.69, 0).scale(0.92, 1.1, 1.02).ball(0.145, S, 7, { band: 'cloth' }).pop();
  for (const [y, r, t] of [[1.60, 0.150, 0.12], [1.66, 0.156, -0.10], [1.76, 0.150, 0.16]]) K.push().move(0, y, 0.012).rot(-PI / 2 + t, 0, t).lathe([[r - 0.02, -0.035], [r, -0.012], [r, 0.014], [r - 0.02, 0.035]], S, { band: 'cloth' }).pop();
  loft([[1.44, 0.2, 0.19, 0.7], [1.53, 0.14, 0.14, 0.3], [1.6, 0.13, 0.13, 0.1]], S, 0.08, sash, 'cloth');
  const G2 = hi ? 12 : 7;
  for (const s of [-1, 1]) K.mat(...dark).push().move(s * 0.055, 1.71, -0.135).rot(0, PI, 0).lathe([[0.04, -0.03], [0.047, 0.01], [0.036, 0.022]], G2, { band: 'brushed' }).mat(0x401808, 0.08, 0.9).disc(0.036, 0.015, G2, { band: 'plain' }).pop();
  K.mat(...dark).push().move(0, 1.625, -0.135).rot(0, PI, 0).lathe([[0.055, -0.03], [0.05, 0.03], [0.03, 0.05], [0, 0.05]], G2, { band: 'ribs' }).pop();
  K.pop();
  const g = K.build();
  g.setAttribute('aPart', g.attributes.skinIndex);       // l'indice d'os sert de numéro de pièce
  g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight');
  return g;
}

// iAim : lacet de départ, lacet visé (relatifs au poste), date, site | iAct : date du tir, abri de départ, abri visé (0 debout, 1 à couvert), date
const POSE = `
attribute vec4 aPart;
attribute vec4 iAim, iAct;
uniform float uT;
uniform vec4 uWindV;
vec2 rot2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
void raidPose(inout vec3 p, inout vec3 n) {
  int part = int(aPart.x + 0.5);
  float ph = fract(instanceMatrix[3].x * 0.071 + instanceMatrix[3].z * 0.113) * 6.28;
  if (part == ${FLAG}) {
    float u = (p.x + 1.45) / 2.3, a = uT * (3.0 + 4.0 * uWindV.z) + ph;
    p.z += u * 0.34 * sin(a - u * 6.0); p.y += u * 0.07 * sin(a * 0.7 - u * 4.0) - u * u * 0.25 * (1.0 - uWindV.z);
    n = normalize(n + vec3(-0.9 * cos(a - u * 6.0) * sign(n.z) * (0.3 + u), 0.0, 0.0));
    return;
  }
  if (part == ${FIX}) return;
  // l'arme pivote avec une accélération douce, comme sous l'effort du servant
  float yaw = mix(iAim.x, iAim.y, smoothstep(0.0, 0.30, uT - iAim.z)), duck = mix(iAct.y, iAct.z, smoothstep(0.0, iAct.z > iAct.y ? 0.38 : 0.55, uT - iAct.w));
  float shot = uT - iAct.x, kick = shot > 0.0 ? exp(-shot * 9.0) * min(1.0, shot * 60.0) : 0.0, idle = sin(uT * 0.8 + ph);
  if (part == ${GUN}) {
    float site = iAim.w * smoothstep(0.0, 0.30, uT - iAim.z) * (1.0 - duck * 0.6) + kick * 0.035;
    vec3 c = vec3(0.85, 3.7, -0.55);
    p -= c; p.z += kick * 0.30;
    p.yz = rot2(p.yz, site); n.yz = rot2(n.yz, site); p += c;
  } else {
    float y0 = p.y - ${DECK.toFixed(1)};
    if (part == ${ROBE}) {
      float low = 1.0 - clamp(y0 / 1.35, 0.0, 1.0), w = sin(uT * 2.6 + ph + p.x * 5.0 + p.z * 4.0);
      p.y = ${DECK.toFixed(1)} + y0 * (1.0 - 0.52 * duck);
      p.xz += (p.xz - vec2(0.36, 0.72)) * duck * 0.28 + uWindV.xy * low * (0.05 + 0.13 * uWindV.z) * (1.0 + w);
    } else {
      // buste plié sur les hanches quand il se met à couvert ; recul absorbé par l'épaule
      vec3 h = vec3(0.36, ${(DECK + 1.35).toFixed(2)}, 0.72);
      float a = duck * 0.62 - kick * 0.16 + idle * 0.012;
      if (part == ${HEAD}) {
        vec3 k = vec3(0.36, ${(DECK + 2.1).toFixed(2)}, 0.72);
        float look = sin(uT * 0.45 + ph) * 0.55 * smoothstep(1.5, 4.0, uT - iAim.z), nod = -0.42 * duck + 0.10 * kick;
        p -= k; p.xz = rot2(p.xz, look); n.xz = rot2(n.xz, look); p.yz = rot2(p.yz, -nod); n.yz = rot2(n.yz, -nod); p += k;
      }
      p -= h; p.yz = rot2(p.yz, -a); n.yz = rot2(n.yz, -a); p += h;
      p.y -= duck * 0.68; p.z += kick * 0.10 + duck * 0.12;
    }
  }
  p.xz = rot2(p.xz, -yaw); n.xz = rot2(n.xz, -yaw);
}`;

export function raiderMaterial() {
  const m = surfaceMaterial({ probe: false, instanceGI: true, clearcoat: 0 });
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
  m.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    sh.uniforms.uT = G.uTime; sh.uniforms.uWindV = G.uWind;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + POSE)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  vec3 raidP = position;\n  raidPose(raidP, objectNormal);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = raidP;');
  };
  m.customProgramCacheKey = () => 'raider|' + key;
  return m;
}

// Traits de tir : ruban face à la caméra, cœur blanc et gaine colorée (HDR), un appel.
export function makeBolts(max) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(max * 6), 6).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iP', new THREE.InterleavedBufferAttribute(buf, 3, 0)); g.setAttribute('iV', new THREE.InterleavedBufferAttribute(buf, 3, 3));
  g.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(0xff3a18) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `
      attribute vec3 iP, iV;
      varying vec2 vQ; varying float vA;
      void main() {
        vec3 a = (viewMatrix * vec4(iP - iV * 6.5, 1.0)).xyz, b = (viewMatrix * vec4(iP + iV * 1.2, 1.0)).xyz;
        vec3 c = mix(a, b, position.y), n = normalize(cross(b - a, c));
        float w = max(0.42, -c.z * 0.0035);
        vQ = vec2(position.x, position.y); vA = exp(c.z * 0.0016) * 0.42 / w;
        // vu dans l'axe, le ruban garde l'épaisseur d'une boule de plasma
        gl_Position = projectionMatrix * vec4(c + n * position.x * w + normalize(vec3(b.xy - a.xy, 0.0) + 1e-5) * (position.y - 0.5) * w, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uCol; varying vec2 vQ; varying float vA;
      void main() {
        float v = abs(vQ.x), head = smoothstep(0.0, 0.75, vQ.y) * smoothstep(1.0, 0.90, vQ.y);
        vec3 c = vec3(1.0, 0.86, 0.72) * exp(-v * v * 70.0) * 16.0 * head + uCol * (exp(-v * v * 9.0) * 2.6 * (1.0 - v)) * head;
        gl_FragColor = vec4(c * vA, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 6;
  return { mesh, buf };
}
