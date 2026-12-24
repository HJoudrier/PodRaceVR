// Brume et lumière en géométrie, sans passe plein écran ni lecture de profondeur (donc aussi en VR) :
//  - nappes de brume : grands voiles instanciés, posés bas le long de la piste, animés par un bruit ;
//  - rayons entre les arbres ou les parois : voiles additifs alignés sur le soleil, seulement si le palier n'a pas
//    la passe de rayons divins (T.godrays).
// Chaque famille = un appel de rendu. Les voiles s'effacent à l'approche de la caméra : pas de coupure visible, surdessin borné.
import * as THREE from 'three';
import { mulberry32 } from '../../util.js';
import { T } from '../tier.js';
import { G } from '../shared.js';
import { uAtm, fogGLSL } from './fog.js';
import { noiseTexture } from './noise.js';

function instanced(data, comps) {
  const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1);
  g.setIndex(q.index); g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(data), comps));
  g.instanceCount = data.length / comps;
  return g;
}

export function buildVeils(env) {
  const a = env.theme.atmosphere || {}, t = env.track, out = [], rnd = mulberry32(5);
  const base = { transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide };
  const uni = { tNoise: { value: noiseTexture() }, uTime: G.uTime, uAtm, uSunDir: G.uSunDir, uSunColor: G.uSunColor, uWind: G.uWind };
  if (a.mist > 0 && T.name !== 'basse') {
    const n = Math.round((T.post ? 90 : 54) * Math.min(1.4, a.mist)), d = [];
    for (let k = 0; k < n; k++) {
      const s = (k + rnd()) / n * t.length, i = Math.floor(s / t.step) % t.N;
      if (t.tunnel[i]) continue;
      const lat = (rnd() < 0.5 ? -1 : 1) * (t.width[i] / 2 + 14 + rnd() * 90), w = 90 + rnd() * 120;
      const x = t.px[i] + t.rx[i] * lat, z = t.pz[i] + t.rz[i] * lat, y = Math.max(env.heightAt(x, z), env.waterLevel);
      d.push(x, y, z, w);
    }
    const m = new THREE.Mesh(instanced(d, 4), new THREE.ShaderMaterial({
      ...base, uniforms: { ...uni, uK: { value: 0.34 * Math.min(1.3, a.mist) } },
      vertexShader: `
        attribute vec4 aA; varying vec2 vUv; varying float vK; varying vec3 vRel; varying float vS;
        void main() {
          vec3 c = aA.xyz; vec2 to = normalize(cameraPosition.xz - c.xz + 1e-3); vec3 r = vec3(to.y, 0.0, -to.x);
          vec3 p = c + r * position.x * aA.w + vec3(0.0, (position.y + 0.42) * aA.w * 0.2, 0.0);
          vRel = p - cameraPosition; float d = length(c - cameraPosition);
          vK = smoothstep(18.0, 80.0, d) * (1.0 - smoothstep(480.0, 760.0, d)); vUv = uv; vS = aA.x * 0.013 + aA.z * 0.007;
          gl_Position = vK <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        ${fogGLSL}
        uniform sampler2D tNoise; uniform float uTime; uniform float uK; uniform vec4 uWind; varying vec2 vUv; varying float vK; varying vec3 vRel; varying float vS;
        void main() {
          vec2 q = vUv * vec2(0.8, 0.22) + vec2(vS + uTime * 0.006 * (0.4 + uWind.z), vS * 1.7);
          float n = texture2D(tNoise, q).r * 0.65 + texture2D(tNoise, q * 2.7 + uTime * 0.004).r * 0.35;
          vec2 e = vUv * 2.0 - 1.0; float m = max(0.0, 1.0 - e.x * e.x) * smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.3, vUv.y);
          gl_FragColor = vec4(atmHorizon(normalize(vRel)) * 1.02, smoothstep(0.28, 0.75, n) * m * m * vK * uK);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    m.name = 'brume'; m.frustumCulled = false; m.renderOrder = 3; out.push(m);
  }
  if (a.shafts > 0 && !T.godrays && T.name !== 'basse' && G.uSunDir.value.y < 0.9) {
    const n = 46, d = [];
    for (let k = 0; k < n; k++) {
      const s = (k + rnd()) / n * t.length, i = Math.floor(s / t.step) % t.N;
      if (t.tunnel[i]) continue;
      const lat = (rnd() < 0.5 ? -1 : 1) * (t.width[i] / 2 + rnd() * 26);
      d.push(t.px[i] + t.rx[i] * lat, t.py[i] - 1, t.pz[i] + t.rz[i] * lat, 4 + rnd() * 9);
    }
    const m = new THREE.Mesh(instanced(d, 4), new THREE.ShaderMaterial({
      ...base, blending: THREE.AdditiveBlending, uniforms: { ...uni, uK: { value: 0.05 * a.shafts } },
      vertexShader: `
        attribute vec4 aA; uniform vec3 uSunDir; varying vec2 vUv; varying float vK; varying float vS;
        void main() {
          // quadrilatère étiré le long du rayon, tourné autour de lui vers la caméra
          vec3 ax = normalize(uSunDir + vec3(0.0, 0.25, 0.0)), c = aA.xyz + ax * 34.0, to = normalize(cameraPosition - c), r = normalize(cross(ax, to));
          vec3 p = c + ax * position.y * 74.0 + r * position.x * aA.w * (1.0 + uv.y * 0.6);
          float d = length(c - cameraPosition), fw = max(0.0, dot(-to, uSunDir));
          vK = smoothstep(16.0, 46.0, d) * (1.0 - smoothstep(170.0, 300.0, d)) * (0.35 + 0.9 * fw * fw); vUv = uv; vS = aA.x + aA.z;
          gl_Position = vK <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D tNoise; uniform vec3 uSunColor; uniform float uTime; uniform float uK; varying vec2 vUv; varying float vK; varying float vS;
        void main() {
          float x = vUv.x * 2.0 - 1.0, s = texture2D(tNoise, vec2(vUv.x * 0.35 + vS * 0.013, vUv.y * 0.04 + uTime * 0.008)).r;
          float m = max(0.0, 1.0 - x * x) * smoothstep(0.25, 0.7, s) * smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
          gl_FragColor = vec4(uSunColor * m * vK * uK, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    m.name = 'rayons'; m.frustumCulled = false; m.renderOrder = 4; out.push(m);
  }
  return out;
}
