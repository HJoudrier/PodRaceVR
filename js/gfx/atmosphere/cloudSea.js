// Mer de nuages vue de dessus (planètes suspendues) : relief déplacé dans le vertex shader par des bruits d'échelles
// incommensurables (aucune répétition visible), ombrage par décalage vers le soleil, lumière qui traverse les crêtes.
import * as THREE from 'three';
import { T } from '../tier.js';
import { G } from '../shared.js';
import { uAtm } from './fog.js';
import { noiseTexture } from './noise.js';
import { radialGrid } from './ocean.js';

const HEIGHT = `
  uniform sampler2D tNoise; uniform float uTime; uniform vec4 uWind;
  // relief normalisé 0..1 : grandes houles, bourgeonnements, festons
  float swell(vec2 p, float lod) {
    vec2 q = p + uWind.xy * uTime * 6.0, r = mat2(0.79, 0.61, -0.61, 0.79) * p + uWind.xy * uTime * 9.0;
    vec2 wp = (textureLod(tNoise, q * 0.00021, 0.0).rg - 0.5) * 260.0;
    float a = textureLod(tNoise, (q + wp) * 0.00037, max(0.0, lod - 1.0)).r, b = textureLod(tNoise, (r + wp) * 0.00083, lod).g, c = textureLod(tNoise, (q + wp * 0.5) * 0.0029, lod + 1.0).g;
    return clamp((a - 0.5) * 1.5 + 0.12 + b * 0.62 + (c - 0.4) * 0.2, 0.0, 1.2);
  }`;

export function buildCloudSea(env) {
  const c = env.theme.clouds, q = T.waterQuality;
  const mat = new THREE.ShaderMaterial({
    fog: true, defines: { TAPS: q > 1 ? 4 : 2, ...(q > 0 && { FINE: 1 }) },
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uAtm, tNoise: { value: noiseTexture() }, uTime: G.uTime, uWind: G.uWind, uSunDir: G.uSunDir, uSunColor: G.uSunColor, uSkySH: G.uSkySH,
      uC1: { value: new THREE.Color(c.color) }, uC2: { value: new THREE.Color(c.color2 || c.color) }, uH: { value: c.height || 95 } },
    vertexShader: `
      ${HEIGHT}
      uniform float uH; varying vec3 vP; varying float vH;
      #include <fog_pars_vertex>
      void main() {
        vec3 p = position + vec3(cameraPosition.x, 0.0, cameraPosition.z); float r = length(position.xz);
        vH = swell(p.xz, clamp(log2(r / 260.0), 0.0, 5.0));
        p.y = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).y + (vH - 0.55) * uH * 1.6;
        vP = p; vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition; gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999);
        #include <fog_vertex>
      }`,
    fragmentShader: `
      ${HEIGHT}
      uniform float uH; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkySH[9]; uniform vec3 uC1; uniform vec3 uC2; varying vec3 vP; varying float vH;
      #include <fog_pars_fragment>
      vec3 skyE(vec3 n) { return max(vec3(0.0), uSkySH[0] * 0.886227 + 1.023328 * (uSkySH[1] * n.y + uSkySH[2] * n.z + uSkySH[3] * n.x)); }
      void main() {
        float dist = length(vP - cameraPosition), lod = clamp(log2(dist / 420.0), 0.0, 6.0), e = 7.0 + dist * 0.012;
        float h = swell(vP.xz, lod), hx = swell(vP.xz + vec2(e, 0.0), lod), hz = swell(vP.xz + vec2(0.0, e), lod);
        vec3 n = normalize(vec3((h - hx) * uH * 1.6 / e, 0.75, (h - hz) * uH * 1.6 / e));
        #ifdef FINE
          vec2 fp = vP.xz + uWind.xy * uTime * 8.0; float f = texture2D(tNoise, fp * 0.0071).g * 0.6 + texture2D(tNoise, fp * 0.019).b * 0.4;
          n = normalize(n + vec3(f - texture2D(tNoise, fp * 0.0071 + vec2(0.012, 0.0)).g * 0.6 - 0.2, 0.0, f - texture2D(tNoise, fp * 0.0071 + vec2(0.0, 0.012)).g * 0.6 - 0.2) * 0.8);
        #else
          float f = 0.45;
        #endif
        // auto-ombrage : le relief est relu en avançant vers le soleil
        vec2 sd = normalize(uSunDir.xz + 1e-4); float slope = max(0.14, uSunDir.y / max(0.05, length(uSunDir.xz))), occ = 0.0, st = 45.0;
        for (int i = 0; i < TAPS; i++) { occ += max(0.0, (swell(vP.xz + sd * st, lod + 1.0) - h) * uH * 1.6 - st * slope) / 38.0; st *= 1.9; }
        float sh = exp(-occ * 1.3);
        vec3 v = normalize(cameraPosition - vP); float back = pow(max(0.0, dot(-v, uSunDir)), 4.0), nl = dot(n, uSunDir);
        float lit = clamp(nl * 0.62 + 0.38, 0.0, 1.0) * sh + back * (0.25 + h) * 0.9 * sh;
        float cav = smoothstep(0.05, 0.75, h) * (0.75 + 0.5 * f);
        vec3 alb = mix(uC2, uC1, cav);
        vec3 col = alb * (uSunColor * lit * 0.42 + skyE(vec3(n.x * 0.5, 1.0, n.z * 0.5)) * (0.2 + 0.3 * cav) * 1.5);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(q > 1 ? radialGrid(72, 128, 9500, 2.6) : radialGrid(40, 80, 9500, 2.5), mat);
  m.position.y = c.y; m.name = 'clouds'; m.frustumCulled = false; m.renderOrder = 880;
  return m;
}
