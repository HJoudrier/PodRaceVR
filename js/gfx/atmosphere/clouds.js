// Nuages volumétriques : lancer de rayons dans une couche de bruit 3D (Perlin-Worley), avec marche secondaire vers le
// soleil (auto-ombrage), diffusion avant et bord argenté, dessiné dans un panorama de l'hémisphère supérieur que le dôme échantillonne.
//  - tous les paliers : un seul calcul au chargement, puis lente dérive ;
//  - T.volumetricClouds : le panorama suivant est recalculé par bandes (une par image) avec le vent, puis fondu avec
//    le précédent : nuages réellement volumétriques et vivants pour un coût constant et faible.
// Texture produite : R = racine(lumière solaire diffusée / 4), G = lumière ambiante, B = éloignement (voile atmosphérique), A = opacité.
import * as THREE from 'three';
import { T } from '../tier.js';
import { G } from '../shared.js';
import { FullPass, offscreen } from './pass.js';
import { noiseTexture, noiseVolume } from './noise.js';

export const CLOUD_V = 1.7;     // elevation = PI/2 * v^CLOUD_V : plus de texels près de l'horizon
const BANDS = 48, HOLD = 1.5;

const FRAG = `
  precision highp sampler3D;
  uniform sampler3D tVol; uniform sampler2D tNoise;
  uniform vec3 uSun; uniform vec4 uShape;   // couverture, densité, altitude, épaisseur (km)
  uniform vec4 uMove;                        // décalage xz (km), cirrus, phase de déformation
  varying vec2 vUv;
  const float R = 2400.0;                    // courbure exagérée : les nuages descendent jusqu'à l'horizon
  float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5); }
  float cover(vec2 p) {
    float a = texture2D(tNoise, p * 0.0155).r, b = texture2D(tNoise, p.yx * 0.051 + 0.37).r;
    return clamp(((a * 0.72 + b * 0.28 - 0.5) * 2.1 + uShape.x * 1.4 - 0.32) * 1.15, 0.0, 1.0);   // les plus petits flocons sont écartés
  }
  float dens(vec3 p, float h, bool fine) {
    float c = cover(p.xz);
    if (c < 0.1) return 0.0;                                                          // pas de flocons isolés
    c = (c - 0.1) * 1.111;
    float top = 0.22 + 0.78 * c, prof = smoothstep(0.0, 0.1, h) * smoothstep(top, top * 0.45, h);   // base plate, sommet d'autant plus haut que l'amas est large
    float n = texture(tVol, vec3(p.x, p.y * 1.15, p.z) * 0.16 + vec3(0.0, uMove.w, 0.0)).r;
    float d = clamp((n - (1.0 - c * prof)) / max(0.08, c * prof), 0.0, 1.0) * step(0.001, prof);
    if (d <= 0.0) return 0.0;
    if (fine) { float e = texture(tVol, p * 0.83 - vec3(0.0, uMove.w * 2.0, 0.0)).g; d = clamp(d - (1.0 - d) * mix(1.0 - e, e, clamp(h * 4.0, 0.0, 1.0)) * 0.55, 0.0, 1.0); }
    return d * uShape.y;
  }
  float alt(float t, vec3 d) { return t * d.y + t * t * (1.0 - d.y * d.y) / (2.0 * R); }
  float hit(float h, vec3 d) { float a = (1.0 - d.y * d.y) / (2.0 * R); return a < 1e-7 ? h / d.y : (-d.y + sqrt(d.y * d.y + 4.0 * a * h)) / (2.0 * a); }
  void main() {
    float e = 1.5707963 * pow(vUv.y, ${CLOUD_V.toFixed(2)}), az = vUv.x * 6.2831853;
    vec3 d = vec3(sin(az) * cos(e), sin(e), cos(az) * cos(e));
    float cs = dot(d, uSun);
    float t0 = hit(uShape.z, d), t1 = hit(uShape.z + uShape.w, d);
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float n = float(STEPS), dt = min(t1 - t0, 14.0) / n, t = t0 + dt * jit;
    float tr = 1.0, sun = 0.0, amb = 0.0, dist = 0.0, wd = 0.0;
    float ph = mix(hg(cs, 0.72), hg(cs, -0.2), 0.45);
    for (int i = 0; i < STEPS; i++) {
      float y = alt(t, d), h = (y - uShape.z) / uShape.w;
      vec3 p = vec3(d.x * t + uMove.x, y, d.z * t + uMove.y);
      float s = dens(p, h, true);
      if (s > 0.004) {
        float od = 0.0, l = 0.06;
        for (int k = 0; k < LSTEPS; k++) { vec3 q = p + uSun * l; od += dens(q, (q.y - uShape.z) / uShape.w, false) * l * 0.9; l *= 1.9; }
        od *= 7.0;
        // trois ordres de diffusion (Wrenninge) : le coeur reste lumineux, les bords s'argentent
        float lit = exp(-od) * ph + 0.55 * exp(-od * 0.42) * mix(1.0, ph, 0.4) + 0.24 * exp(-od * 0.12);
        lit *= 0.35 + 0.65 * (1.0 - exp(-s * 9.0));
        float a = 1.0 - exp(-s * dt * 9.0), w = tr * a;
        sun += w * lit; amb += w * (0.28 + 0.72 * clamp(h * 1.3, 0.0, 1.0)); dist += w * t; wd += w; tr *= 1.0 - a;
        if (tr < 0.01) break;
      }
      t += dt;
    }
    float al = 1.0 - tr;
    // voile de cirrus au-dessus : filaments étirés par le vent d'altitude
    float tc = hit(8.0, d);
    vec2 q = (d.xz * tc + uMove.xy * 1.6);
    q += (texture2D(tNoise, q * 0.0027).rg - 0.5) * 11.0;
    float fil = texture2D(tNoise, vec2(q.x * 0.0031 + q.y * 0.0012, q.y * 0.021 - q.x * 0.0081)).r * 0.6 + texture2D(tNoise, vec2(q.x * 0.006 + q.y * 0.002, q.y * 0.06 - q.x * 0.023)).r * 0.4;
    float ci = smoothstep(0.36, 0.72, fil) * smoothstep(0.44, 0.7, texture2D(tNoise, q * 0.0029 + 0.21).r + uMove.z * 0.1) * min(1.0, uMove.z * 1.1) * 0.75;
    float csun = 0.5 + 0.32 * hg(cs, 0.72), cw = ci * tr;
    sun += cw * csun; amb += cw * 0.85; dist += cw * tc * 0.55; wd += cw;
    al = 1.0 - tr * (1.0 - ci);
    float k = max(wd, 1e-4);
    gl_FragColor = vec4(sqrt(clamp(sun / k / 4.0, 0.0, 1.0)), amb / k, 1.0 - exp(-dist / k / 42.0), al);
  }`;

// Partagé avec le dôme, les étoiles et les astres.
export const uCloudA = { value: null }, uCloudB = { value: null }, uCloudMix = { value: 0 }, uCloudSpin = { value: 0 };

// Ombre des nuages au sol : tuile périodique (R = transmission du soleil), une seule texture pour tous les circuits.
// Lecture : texture2D(cloudShadowTexture, posMonde.xz * G.uCloudShadow.z + G.uCloudShadow.xy).r, puis mix(1.0, r, G.uCloudShadow.w).
const SH = 128;
export const cloudShadowTexture = new THREE.DataTexture(new Uint8Array(SH * SH).fill(255), SH, SH, THREE.RedFormat);
cloudShadowTexture.wrapS = cloudShadowTexture.wrapT = THREE.RepeatWrapping;
cloudShadowTexture.minFilter = THREE.LinearMipmapLinearFilter; cloudShadowTexture.magFilter = THREE.LinearFilter;
cloudShadowTexture.generateMipmaps = true;

function fillShadow(cover) {
  const n = noiseTexture().image.data, d = cloudShadowTexture.image.data;
  for (let y = 0; y < SH; y++) for (let x = 0; x < SH; x++) {
    const a = n[(y * 2 * 256 + x * 2) * 4] / 255, b = n[(((y * 6) & 255) * 256 + ((x * 6) & 255)) * 4 + 1] / 255;
    const c = Math.min(1, Math.max(0, ((a * 0.8 + b * 0.2 - 0.5) * 2.4 + cover * 1.3 - 0.42) * 2.2));
    d[y * SH + x] = 255 * (1 - c * c * (3 - 2 * c));
  }
  cloudShadowTexture.needsUpdate = true;
}

let targets = null, pass = null, key = '';
export function forgetClouds() { targets = null; pass = null; key = ''; }
export class Clouds {
  constructor(theme) {
    const c = (theme.atmosphere && theme.atmosphere.clouds) || {};
    this.speed = (c.speed ?? 1) * 0.02;                 // km/s : accéléré pour rester perceptible
    const cover = c.cover ?? 0;
    this.shape = new THREE.Vector4(cover, c.density ?? 1, c.alt ?? 1.4, c.thick ?? 1.5);
    this.cirrus = c.cirrus ?? 0;
    this.sun = new THREE.Vector3(...theme.sunDir);
    this.seed = [this.sun.x * 173, this.sun.z * 211];    // un ciel différent par planète
    this.time = 0; this.band = 0; this.mix = 0; this.ready = false; this.live = T.volumetricClouds;
    fillShadow(cover);
    // un ciel couvert n'a pas d'ombres de nuages distinctes : le soleil direct est déjà atténué
    G.uCloudShadow.value.set(0, 0, 1 / 1500, cover > 0.05 && cover < 0.7 ? 0.75 : 0);
  }

  prepare(renderer) {
    const W = this.live ? 2048 : 1024, H = this.live ? 512 : 320, k = `${W}-${this.live}`;
    if (key !== k) {
      if (targets) targets.forEach((t) => t.dispose());
      targets = [0, 1].slice(0, this.live ? 2 : 1).map(() => new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, wrapS: THREE.RepeatWrapping }));
      if (pass) pass.dispose();
      pass = new FullPass(FRAG, {
        tVol: { value: noiseVolume(renderer) }, tNoise: { value: noiseTexture() }, uSun: { value: new THREE.Vector3() },
        uShape: { value: new THREE.Vector4() }, uMove: { value: new THREE.Vector4() },
      }, { STEPS: this.live ? 56 : 40, LSTEPS: this.live ? 6 : 4 });
      key = k;
    }
    this.draw(renderer, 0, 0, 1);
    uCloudA.value = targets[0].texture; uCloudB.value = targets[targets.length - 1].texture; uCloudMix.value = 0;
    this.front = 0; this.band = 0; this.mix = 0; this.t0 = this.time; this.ready = true;
    this.bakeAt = this.time + 6;
  }

  draw(renderer, target, y0, y1) {
    const u = pass.uniforms, rt = targets[target], t = this.bakeAt || 0;
    u.uSun.value.copy(this.sun); u.uShape.value.copy(this.shape);
    u.uMove.value.set(this.seed[0] + t * this.speed * G.uWind.value.x, this.seed[1] + t * this.speed * G.uWind.value.y, this.cirrus, t * 0.0011);
    rt.scissor.set(0, Math.floor(y0 * rt.height), rt.width, Math.ceil((y1 - y0) * rt.height)); rt.scissorTest = true;
    pass.render(renderer, rt);
  }

  // Une bande par image, puis fondu vers le nouveau panorama.
  update(renderer, dt) {
    this.time += dt;
    G.uCloudShadow.value.x = (this.time * 14 * G.uWind.value.x) / -1500; G.uCloudShadow.value.y = (this.time * 14 * G.uWind.value.y) / -1500;
    if (!this.live) { uCloudSpin.value = this.time * 4e-5; return; }
    const back = 1 - this.front;
    if (this.band < BANDS) { this.draw(renderer, back, this.band / BANDS, (this.band + 1) / BANDS); this.band++; return; }
    this.mix += dt / HOLD;
    uCloudMix.value = this.front === 0 ? Math.min(1, this.mix) : 1 - Math.min(1, this.mix);
    if (this.mix >= 1) { this.front = back; this.band = 0; this.mix = 0; this.bakeAt = this.time + HOLD + 1.5; }
  }
}

// GLSL : lecture du panorama (d = direction monde) avec affinage des bords par un bruit fin.
export const cloudGLSL = `
  uniform sampler2D uCloudA; uniform float uCloudSpin;
  #ifdef CLOUD_BLEND
    uniform sampler2D uCloudB; uniform float uCloudMix;
  #endif
  vec4 cloudAt(vec3 d) {
    float e = asin(clamp(d.y, 0.0, 1.0)) * 0.63661977;
    vec2 uv = vec2(atan(d.x, d.z) * 0.15915494 + uCloudSpin, pow(e, ${(1 / CLOUD_V).toFixed(4)}));
    vec4 c = textureLod(uCloudA, uv, 0.0);
    #ifdef CLOUD_BLEND
      c = mix(c, textureLod(uCloudB, uv, 0.0), uCloudMix);
    #endif
    c.a *= smoothstep(0.0, 0.012, d.y);
    return c;
  }`;
