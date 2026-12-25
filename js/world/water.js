// Eau, marais et lave. Une seule surface par circuit : disque à densité radiale autour de la caméra, une couche transparente
// en alpha prémultiplié (le fond réel se voit à travers), aucun rendu supplémentaire.
import * as THREE from 'three';
import { T } from '../gfx/tier.js';
import { G } from '../gfx/shared.js';
import { uAtm } from '../gfx/atmosphere/fog.js';
import { uSkyCube } from '../gfx/atmosphere/ibl.js';
import { noiseTexture } from '../gfx/atmosphere/noise.js';
import { cloudShadowTexture } from '../gfx/atmosphere/clouds.js';
import { oceanTexture, radialGrid, OCEAN_FRAMES, OCEAN_PERIOD, OCEAN_SIZE, OCEAN_SLOPE } from '../gfx/atmosphere/ocean.js';

const SIZE = 9200, RIPPLES = 8;
const ripples = { value: Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, -100, 0)) };
let next = 0;
// Onde circulaire à la surface (passage d'un glisseur, chute, projectile) : position, force 0..1.
export function waterRipple(x, z, strength = 1) { ripples.value[next].set(x, z, G.uTime.value, strength); next = (next + 1) % RIPPLES; }

// Hauteur du fond autour du circuit, cuite une fois : profondeur, rivages et écume en découlent.
function bedTexture(env) {
  const N = T.waterQuality > 1 ? 224 : 144, d = new Uint16Array(N * N), h = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = env.center.x + ((i + 0.5) / N - 0.5) * SIZE, z = env.center.z + ((j + 0.5) / N - 0.5) * SIZE;
    d[j * N + i] = h(Math.max(-60, Math.min(60, env.heightAt(x, z) - env.waterLevel)));
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

const VERT = `
  uniform float uTime; uniform vec4 uWaves; uniform vec4 uWind;
  varying vec3 vP; varying vec4 vSlope; varying vec3 vRel;
  #include <fog_pars_vertex>
  #ifdef WAVES
    // vagues de Gerstner : direction, longueur d'onde, part d'amplitude
    void wave(vec2 dir, float len, float amp, float ph, inout vec3 p, inout vec4 s, vec2 xz) {
      float k = 6.2831853 / len, w = sqrt(9.81 * k), a = k * dot(dir, xz) - w * uTime + ph, S = sin(a), C = cos(a), q = 0.72;
      p += vec3(dir.x * amp * q * C, amp * S, dir.y * amp * q * C);
      s.xy += dir * k * amp * C; s.z += k * amp * q * S; s.w += amp * S;
    }
  #endif
  void main() {
    vec3 p = position + vec3(cameraPosition.x, 0.0, cameraPosition.z);
    p.y = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).y;
    vSlope = vec4(0.0);
    #ifdef WAVES
      float r = length(position.xz), A = uWaves.x * (1.0 - smoothstep(500.0, 2200.0, r)); vec2 xz = p.xz, d = normalize(uWind.xy + 1e-4);
      wave(d, 118.0, A * 0.46, 0.0, p, vSlope, xz);
      wave(mat2(0.86, 0.51, -0.51, 0.86) * d, 71.0, A * 0.29, 1.7, p, vSlope, xz);
      #if WAVES > 2
        wave(mat2(0.79, -0.61, 0.61, 0.79) * d, 43.0, A * 0.17, 3.1, p, vSlope, xz);
        wave(mat2(0.95, 0.31, -0.31, 0.95) * d, 26.0, A * 0.1 * (1.0 - smoothstep(120.0, 420.0, r)), 5.3, p, vSlope, xz);
      #endif
    #endif
    vP = p; vRel = p - cameraPosition;
    vec4 mvPosition = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition; gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999);
    #include <fog_vertex>
  }`;

const COMMON = `
  uniform sampler2D tNoise; uniform sampler2D tBed; uniform float uTime; uniform vec2 uCenter; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkySH[9];
  uniform sampler2D tCloudShadow; uniform vec4 uCloudShadow;
  varying vec3 vP; varying vec4 vSlope; varying vec3 vRel;
  #include <fog_pars_fragment>
  uniform vec4 uWaves;
  // profondeur sous la surface (m), d'après la hauteur du fond relative au niveau de l'eau
  float depthAt() { return max(0.0, vP.y - uWaves.w - texture2D(tBed, (vP.xz - uCenter) / ${SIZE.toFixed(1)} + 0.5).r); }
  vec3 skyE(vec3 n) { return max(vec3(0.0), uSkySH[0] * 0.886227 + 1.023328 * (uSkySH[1] * n.y + uSkySH[2] * n.z + uSkySH[3] * n.x)); }
  float cloudSun() { return mix(1.0, texture2D(tCloudShadow, vP.xz * uCloudShadow.z + uCloudShadow.xy).r, uCloudShadow.w); }`;

const WATER_FRAG = `
  precision highp sampler2DArray;
  uniform sampler2DArray tOcean; uniform samplerCube uSkyCube; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uAbsorb; uniform float uAlgae; uniform float uRain;
  uniform vec4 uRipples[${RIPPLES}];
  ${COMMON}
  vec4 ocean(vec2 uv, float t) {
    float f = fract(t) * ${OCEAN_FRAMES.toFixed(1)}, a = floor(f);
    #if QUALITY > 1
      return mix(texture(tOcean, vec3(uv, a)), texture(tOcean, vec3(uv, mod(a + 1.0, ${OCEAN_FRAMES.toFixed(1)}))), f - a) * 2.0 - 1.0;
    #else
      return texture(tOcean, vec3(uv, 3.0)) * 2.0 - 1.0;
    #endif
  }
  void main() {
    vec2 xz = vP.xz; float dist = length(vRel); vec3 v = -vRel / dist;
    float t = uTime / ${OCEAN_PERIOD.toFixed(1)};
    // deux échelles de houle, tournées l'une par rapport à l'autre : aucune répétition visible
    vec2 q1 = xz / ${OCEAN_SIZE.toFixed(1)}, q2 = mat2(0.8, -0.6, 0.6, 0.8) * xz / ${(OCEAN_SIZE * 0.31).toFixed(2)};
    #if QUALITY < 2
      q1 += uTime * 0.012; q2 -= uTime * vec2(0.021, 0.034);
    #endif
    vec4 a = ocean(q1, t), b = ocean(q2, t * 1.7 + 0.37);
    #if QUALITY > 0
      vec4 c = ocean(mat2(0.6, 0.8, -0.8, 0.6) * xz / 410.0, t * 0.4);
    #else
      vec4 c = vec4(0.0);
    #endif
    float far = smoothstep(60.0, 1600.0, dist);
    vec2 sl = (a.xy * mix(1.0, 0.55, far) + b.xy * 0.75 * (1.0 - 0.8 * far) + c.xy * 0.5) * ${OCEAN_SLOPE.toFixed(2)} * uWaves.y;
    #if QUALITY > 1
      for (int i = 0; i < ${RIPPLES}; i++) {
        vec4 r = uRipples[i]; float age = uTime - r.z;
        if (age < 5.0) { vec2 o = xz - r.xy; float d = length(o) + 0.01, k = d - age * 7.0; sl += o / d * sin(k * 1.6) * exp(-k * k * 0.05 - age * 0.9) * r.w * 0.5; }
      }
    #endif
    #ifdef RAIN
      // impacts de pluie : anneaux par cellule, seulement de près
      if (dist < 90.0) {
        for (int i = 0; i < 2; i++) {
          vec2 g = xz * (0.9 + float(i) * 0.5) + float(i) * 7.3, id = floor(g), f = fract(g) - 0.5; vec3 h = fract(sin(vec3(dot(id, vec2(127.1, 311.7)), dot(id, vec2(269.5, 183.3)), dot(id, vec2(419.2, 371.9)))) * 43758.5453);
          float age = fract(uTime * 1.4 + h.z); vec2 o = f - (h.xy - 0.5) * 0.5; float d = length(o) + 1e-3, k = d - age * 0.42;
          sl += o / d * sin(k * 42.0) * exp(-k * k * 260.0) * (1.0 - age) * 0.8 * uRain * (1.0 - dist / 90.0);
        }
      }
    #endif
    sl += vSlope.xy;
    vec3 n = normalize(vec3(-sl.x, 1.0, -sl.y));
    float nv = max(dot(n, v), 0.02), depth = depthAt();
    // Fresnel de Schlick, amorti au loin où la rugosité des vagues moyenne les angles rasants
    float rough = 0.05 + 0.26 * far * min(1.0, uWaves.y), F = 0.02 + 0.98 * pow(1.0 - nv, 5.0) / (1.0 + 5.0 * rough);
    vec3 R = reflect(-v, n); R.y = abs(R.y) + 0.015;
    vec3 refl = textureLod(uSkyCube, R, rough * 9.0).rgb;
    float sunV = cloudSun();
    // reflet du soleil (GGX) : traînée scintillante
    vec3 hv = normalize(v + uSunDir); float nh = max(dot(n, hv), 0.0), al = rough * rough + 0.0016 + 0.012 * far, dn = nh * nh * (al * al - 1.0) + 1.0;
    vec3 glint = uSunColor * min(60.0, al * al / (3.1416 * dn * dn) * 0.25) * (0.02 + 0.98 * pow(1.0 - max(dot(v, hv), 0.0), 5.0)) * 4.0 * sunV * max(0.0, uSunDir.y * 4.0 < 1.0 ? uSunDir.y * 4.0 : 1.0);
    // corps de l'eau : trajet apparent du regard réfracté (loi de Snell), absorption par canal, diffusion
    float cr = sqrt(1.0 - (1.0 - nv * nv) * 0.5625), path = depth / cr * 1.9;
    vec3 tr = exp(-uAbsorb * path), E = uSunColor * max(uSunDir.y, 0.0) * sunV * 0.9 + skyE(n);
    vec3 scat = mix(uShallow, uDeep, smoothstep(0.0, 1.0, 1.0 - tr.g)) * E * 0.3183 * (1.0 - tr);
    #ifdef WAVES
      // lumière du soleil à travers la crête des vagues
      scat += uShallow * uSunColor * sunV * pow(max(0.0, dot(-v, uSunDir)), 3.0) * max(0.0, vSlope.w / max(uWaves.x, 0.1) + 0.25) * 0.16;
    #endif
    // caustiques : intersection de deux réseaux de cellules, sur les hauts-fonds éclairés
    vec3 caus = vec3(0.0);
    #if QUALITY > 0
      if (depth < 5.0 && dist < 260.0) {
        vec2 cq = xz * 0.075 - n.xz * depth * 0.02;
        float k = min(texture2D(tNoise, cq + uTime * 0.013).g, texture2D(tNoise, cq * 1.13 - uTime * vec2(0.011, 0.016)).g);
        caus = uShallow * uSunColor * sunV * pow(smoothstep(0.32, 0.62, k), 3.0) * tr * smoothstep(0.0, 0.6, depth) * (1.0 - dist / 260.0) * 0.5;
      }
    #endif
    // écume : rivage (fronts qui avancent) et crêtes comprimées
    float fn = texture2D(tNoise, xz * 0.045 + uTime * 0.01).g * 0.6 + texture2D(tNoise, xz * 0.16 - uTime * 0.013).b * 0.55;
    float front = 0.5 + 0.5 * sin(depth * 3.4 + uTime * 0.9 + texture2D(tNoise, xz * 0.012).r * 9.0);
    float shore = smoothstep(2.4, 0.0, depth) * (0.35 + 0.65 * front) + smoothstep(0.45, 0.0, depth);
    float crest = smoothstep(0.32, 0.95, a.w + b.w * 0.4 + vSlope.z * 3.2) * uWaves.z * (1.0 - 0.5 * far);
    float foam = clamp(smoothstep(0.62, 0.95, fn + (shore * (0.35 + 0.65 * min(1.0, uWaves.y))) * 0.62) * step(0.001, shore) * 0.85 + smoothstep(0.5, 1.0, fn * 0.6 + crest * 0.75) * crest, 0.0, 1.0);
    vec3 fcol = vec3(0.86, 0.9, 0.92) * E * 0.3183;
    #ifdef ALGAE
      // lentilles d'eau et matière flottante du marais : plaques mates
      float al1 = texture2D(tNoise, xz * 0.0065).r + texture2D(tNoise, xz * 0.031 + 0.4).r * 0.5 + texture2D(tNoise, xz * 0.21).b * 0.22;
      float al2 = smoothstep(1.02 - uAlgae * 0.3, 1.1 - uAlgae * 0.3, al1);
      foam = mix(foam * 0.35, 0.93, al2); fcol = mix(fcol * vec3(0.6, 0.6, 0.45), mix(vec3(0.05, 0.085, 0.02), vec3(0.13, 0.17, 0.05), texture2D(tNoise, xz * 0.37).g) * E * 0.3183, al2);
    #endif
    vec3 col = (scat + caus) * (1.0 - F) + refl * F + glint;
    col = mix(col, fcol, foam);
    float alpha = 1.0 - (1.0 - F) * dot(tr, vec3(0.3333)) * (1.0 - foam);
    #ifdef OPAQUE_WATER
      alpha = 1.0;
    #endif
    alpha *= smoothstep(0.0, 0.12, depth); col *= smoothstep(0.0, 0.12, depth);
    gl_FragColor = vec4(col / max(alpha, 1e-3), 1.0);
    #include <fog_fragment>
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha);
  }`;

const LAVA_FRAG = `
  uniform vec3 uHot; uniform float uGlow;
  ${COMMON}
  // carte de flux analytique : champ de vitesse sans divergence (rotationnel d'un bruit), deux phases fondues
  vec2 flow(vec2 p) { vec2 e = vec2(0.004, 0.0), q = p * 0.0011;
    float a = texture2D(tNoise, q + e.yx).r - texture2D(tNoise, q - e.yx).r, b = texture2D(tNoise, q + e.xy).r - texture2D(tNoise, q - e.xy).r; return vec2(a, -b) * 14.0 + vec2(0.35, 0.18); }
  vec3 crust(vec2 q) { vec4 a = texture2D(tNoise, q * 0.021), b = texture2D(tNoise, q * 0.083 + 0.31); return vec3(a.g * 0.68 + b.g * 0.32, b.r, a.a * 0.6 + b.a * 0.4); }
  void main() {
    vec2 xz = vP.xz, f = flow(xz); float ph = uTime * 0.045, p0 = fract(ph), p1 = fract(ph + 0.5), w = abs(p0 * 2.0 - 1.0), dist = length(vRel);
    vec3 c = mix(crust(xz - f * p0 * 26.0), crust(xz - f * p1 * 26.0 + 41.0), w);
    vec2 e = vec2(0.9, 0.0);
    #if QUALITY > 0
      vec3 cx = mix(crust(xz + e.xy - f * p0 * 26.0), crust(xz + e.xy - f * p1 * 26.0 + 41.0), w), cz = mix(crust(xz + e.yx - f * p0 * 26.0), crust(xz + e.yx - f * p1 * 26.0 + 41.0), w);
      vec3 n = normalize(vec3((c.x - cx.x) * 5.0, 1.0, (c.x - cz.x) * 5.0));
    #else
      vec3 n = vec3(0.0, 1.0, 0.0);
    #endif
    float depth = depthAt(), big = texture2D(tNoise, xz * 0.0016 + uTime * 0.0004).r;
    // température : fissures entre les plaques, chenaux vifs, rives rougeoyantes ; la croûte refroidit au centre
    float crack = 1.0 - smoothstep(0.2, 0.41, c.x + (big - 0.5) * 0.7);
    float vein = smoothstep(0.8, 0.97, c.z) * 0.42;
    float edge = smoothstep(3.0, 0.0, depth) * 0.4;
    float river = smoothstep(0.55, 0.74, big + (c.y - 0.5) * 0.22);                // chenaux où la croûte est rompue
    float temp = clamp(crack + vein * (0.4 + big) + edge * c.y + river * (0.45 + 0.5 * c.y), 0.0, 1.1);
    temp *= 0.93 + 0.07 * sin(uTime * 0.8 + big * 30.0);
    vec3 emi = mix(vec3(0.6, 0.02, 0.0), mix(uHot, vec3(1.0, 0.4, 0.08), smoothstep(0.7, 1.05, temp)), smoothstep(0.15, 0.8, temp)) * pow(temp, 2.8) * uGlow;
    vec3 alb = mix(vec3(0.022, 0.018, 0.017), vec3(0.055, 0.045, 0.04), c.y), v = -vRel / dist;
    vec3 col = alb * 0.3183 * (uSunColor * max(0.0, dot(n, uSunDir)) + skyE(n)) * (1.0 - min(1.0, temp));
    vec3 h = normalize(v + uSunDir); col += uSunColor * pow(max(0.0, dot(n, h)), 60.0) * 0.12 * (1.0 - min(1.0, temp));
    gl_FragColor = vec4(col + emi, 1.0);
    #include <fog_fragment>
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function buildWater(env) {
  const w = env.theme.water, a = env.theme.atmosphere || {}, big = w.waves || 0, q = T.waterQuality;
  const shared = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uAtm, tNoise: { value: noiseTexture() }, tBed: { value: bedTexture(env) }, uTime: G.uTime, uWind: G.uWind,
    uCenter: { value: new THREE.Vector2(env.center.x, env.center.z) }, uSunDir: G.uSunDir, uSunColor: G.uSunColor, uSkySH: G.uSkySH,
    tCloudShadow: { value: cloudShadowTexture }, uCloudShadow: G.uCloudShadow,
    // hauteur des vagues (m), force des pentes, écume de crête, niveau de l'eau
    uWaves: { value: new THREE.Vector4(big, w.chop ?? 0.35, w.foam ?? 0, env.waterLevel) },
  };
  const col = new THREE.Color(w.color), deep = new THREE.Color(w.deep ?? w.color); if (w.deep === undefined) deep.multiplyScalar(0.3);
  const mat = w.lava ? new THREE.ShaderMaterial({
    fog: true, defines: { QUALITY: q }, vertexShader: VERT, fragmentShader: LAVA_FRAG,
    uniforms: { ...shared, uHot: { value: col }, uGlow: { value: w.glow ?? 6 } },
  }) : new THREE.ShaderMaterial({
    fog: true, transparent: true, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: VERT, fragmentShader: WATER_FRAG,
    defines: { QUALITY: q, ...(big > 0.3 && q > 0 && { WAVES: q > 1 ? 4 : 2 }), ...((a.wet ?? 0) >= 1 && q > 0 && { RAIN: 1 }), ...(w.algae && { ALGAE: 1 }), ...(env.elevated && { OPAQUE_WATER: 1 }) },
    uniforms: {
      ...shared, tOcean: { value: oceanTexture() }, uSkyCube, uDeep: { value: deep }, uShallow: { value: col }, uRipples: ripples,
      uAbsorb: { value: new THREE.Vector3(...(w.absorb || [0.42, 0.11, 0.075])) }, uAlgae: { value: w.algae || 0 }, uRain: { value: 1 },
    },
  });
  const grid = big > 0.3 && q > 0 ? (q > 1 ? radialGrid(84, 132, 9500, 3) : radialGrid(44, 80, 9500, 2.8)) : radialGrid(10, 40, 9500, 2.4);
  const m = new THREE.Mesh(grid, mat);
  m.position.set(0, env.waterLevel, 0);
  m.name = 'water'; m.frustumCulled = false; m.renderOrder = w.lava ? 1 : -4;
  mat.addEventListener('dispose', () => shared.tBed.value.dispose());
  env.group.add(m);
  env.water = m;
  env.wakes = Array.from({ length: 16 }, () => new THREE.Vector2(1e9, 0));
}

// Sillages : les capsules d'ombre des glisseurs (G.uCaps) donnent leur position ; ceux qui rasent l'eau la rident.
export function updateWater(env) {
  if (!env.water || T.waterQuality < 2) return;
  for (let i = 0; i < G.uCapCount.value; i++) {
    const c = G.uCaps.value[i * 2], last = env.wakes[i];
    if (c.y - env.waterLevel > 9 || c.y < env.waterLevel || (last.x - c.x) ** 2 + (last.y - c.z) ** 2 < 90) continue;
    last.set(c.x, c.z); waterRipple(c.x, c.z, 0.7);
  }
}
