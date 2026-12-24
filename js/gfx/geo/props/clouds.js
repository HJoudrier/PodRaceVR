// Nuages proches : grappes de panneaux face caméra à texture de bruit, ombrées selon le soleil, bords doux.
import * as THREE from 'three';
import { G } from '../../shared.js';
import { T } from '../../tier.js';
import { vfbm2 } from '../noise.js';

let tex = null;
function puffTexture() {
  if (tex) return tex;
  const S = 128, d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x / S) * 2 - 1, v = (y / S) * 2 - 1, r = Math.hypot(u, v);
    const n = vfbm2(u * 2.6 + 9, v * 2.6 + 4, 5), k = Math.max(0, 1 - r * (1 + 0.15 * n) - 0.02);
    const a = Math.max(0, Math.min(1, k * 2.4 + n * 1.15 * Math.min(1, k * 4) - 0.12));
    const i = 4 * (y * S + x);
    d[i] = 128 + 127 * Math.max(-1, Math.min(1, n * 1.9)); d[i + 1] = d[i + 2] = 255; d[i + 3] = 255 * a * a * (3 - 2 * a);
  }
  tex = new THREE.DataTexture(d, S, S); tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return tex;
}

export function cloudPuff(ctx) {
  const n = T.particles > 0.8 ? 7 : 4;
  const g = new THREE.BufferGeometry(), off = [], uv = [], idx = [];
  for (let k = 0; k < n; k++) {
    const a = k * 2.4, r = k ? 0.55 : 0, s = k ? 0.42 + 0.12 * (k % 3) : 0.68, b = k * 4;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { off.push(Math.cos(a) * r, (k % 2 ? 0.02 : 0.16) * (k ? 1 : 0.4), Math.sin(a) * r, s); uv.push(x, y); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(off.filter((_, i) => i % 4 < 3), 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(off.filter((_, i) => i % 4 === 3), 1));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const shade = new THREE.Color(ctx.theme.clouds ? ctx.theme.clouds.color2 || ctx.theme.clouds.color : 0xb8c0d0).multiplyScalar(0.8);
  const mat = ctx.mat('puff', () => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uShade: { value: shade } }]),
    vertexShader: `attribute float aSize; varying vec2 vQ; varying vec3 vN; varying vec3 vTint;
      #include <fog_pars_vertex>
      void main() {
        vec4 wc = modelMatrix * instanceMatrix * vec4(position, 1.0);
        float s = length(instanceMatrix[1].xyz) * aSize;
        vec4 mvPosition = viewMatrix * wc;
        mvPosition.xy += uv * s * vec2(1.0, 0.72);
        vQ = uv; vN = normalize(vec3(uv, 0.75)); vTint = instanceColor;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D tPuff; uniform vec3 uShade; uniform vec3 uSunDir; varying vec2 vQ; varying vec3 vN; varying vec3 vTint;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        vec4 t = texture2D(tPuff, vQ * 0.5 + 0.5);
        if (t.a < 0.004) discard;
        vec3 l = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
        float k = smoothstep(-0.7, 1.0, dot(normalize(vN + vec3(0.0, 0.0, (t.r - 0.5) * 1.6)), l) + (t.r - 0.5) * 0.9);
        vec4 diffuseColor = vec4(mix(uShade, vTint * 1.25, k), t.a * 0.9);
        gl_FragColor = diffuseColor;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
  mat.uniforms.tPuff = { value: puffTexture() }; mat.uniforms.uSunDir = G.uSunDir;
  return { radius: 1.1, tint: ctx.P.colors || [0xffffff, 0xffeae2, 0xffdcd6], alwaysFar: true, order: 2, variants: [{ lods: [[{ geo: g, mat, tint: true }]] }] };
}
