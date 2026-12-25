// Dôme céleste : échantillonne la table de diffusion (model.js) et le panorama de nuages (clouds.js), et dessine
// ce qui doit rester net à toute résolution : disque solaire, étoiles, voie lactée, astres, éclairs.
// Tous ces objets sont dessinés après les opaques avec z = lointain : aucun pixel caché n'est calculé.
import * as THREE from 'three';
import { mulberry32 } from '../../util.js';
import { T } from '../tier.js';
import { G } from '../shared.js';
import { atmosphere, clearTable, kelvinToRGB, sunLight } from './model.js';
import { cloudGLSL, uCloudA, uCloudB, uCloudMix, uCloudSpin } from './clouds.js';
import { noiseTexture } from './noise.js';

const clouds = { uCloudA, uCloudB, uCloudMix, uCloudSpin };
export const uFlash = { value: new THREE.Vector4(0, 0.2, 1, 0) };   // éclair : direction, intensité

const SKY_VERT = `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
    gl_Position = p.xyww;
  }`;

let lut = null;
function skyLut(theme) {
  const t = clearTable(theme), n = t.w * t.h;
  if (!lut) {
    lut = new THREE.DataTexture(new Uint16Array(n * 4), t.w, t.h, THREE.RGBAFormat, THREE.HalfFloatType);
    lut.wrapS = THREE.RepeatWrapping; lut.minFilter = lut.magFilter = THREE.LinearFilter;
  }
  const d = lut.image.data, h = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < n; i++) { for (let q = 0; q < 3; q++) d[i * 4 + q] = h(Math.min(6e4, t.data[i * 3 + q])); d[i * 4 + 3] = 15360; }
  lut.needsUpdate = true;
  return lut;
}

// GLSL : ciel clair dans une direction (table en azimut et racine de la hauteur).
const lutGLSL = `
  uniform sampler2D uSkyLut;
  vec3 clearSky(vec3 d) {
    float e = sqrt(asin(clamp(d.y, 0.0, 1.0)) * 0.63661977);
    return textureLod(uSkyLut, vec2(atan(d.x, d.z) * 0.15915494, max(0.504, 0.5 + 0.5 * e)), 0.0).rgb;
  }`;

export class Dome {
  constructor(theme) {
    const a = atmosphere(theme), sun = sunLight(theme), sd = (theme.suns || [])[0];
    this.group = new THREE.Group(); this.group.name = 'sky';
    this.space = !!(theme.elevated && theme.elevated.void); // pas d'horizon : le ciel fait tout le tour
    this.stars = theme.stars || 0;
    const sunAtClouds = a.trans(6360 + 3, a.dir[1], [0, 0, 0]).map((v, q) => v * a.topE[q]);
    // rayon angulaire : 0,53 degré vu de la Terre, agrandi pour le spectacle ; luminance bornée pour le halo (bloom)
    const rad = sd ? 0.0075 * (sd.size || 1) : 0, disk = sun.color.map((v) => v * (theme.time.lunar ? 3 : 45));
    const cover = a.cover;
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      defines: { ...(T.volumetricClouds && { CLOUD_BLEND: 1 }), ...(this.stars > 0.15 && { MILKY: 1 }), ...((theme.atmosphere.storm || 0) > 0 && { STORM: 1 }), ...(T.name !== 'basse' && { REFINE: 1 }) },
      uniforms: {
        uSkyLut: { value: skyLut(theme) }, tNoise: { value: noiseTexture() }, ...clouds, uFlash, uTime: G.uTime,
        uSunDir: G.uSunDir, uDisk: { value: new THREE.Vector4(...disk, 1) }, uRad: { value: Math.max(rad, 1e-4) },
        uAureole: { value: new THREE.Vector3(...sun.color) },
        uCloudSun: { value: new THREE.Vector3(...sunAtClouds.map((v, q) => (v * 0.3 * a.deck[q]) * (1 - 0.72 * cover * cover))) },
        uCloudAmb: { value: new THREE.Vector3(...a.skyDown.map((v, q) => (v * 0.62 * a.deck[q]) / Math.PI * (1 + 0.5 * cover))) },
        uStars: { value: this.stars },
      },
      vertexShader: SKY_VERT,
      fragmentShader: `
        ${lutGLSL} ${cloudGLSL}
        uniform sampler2D tNoise; uniform vec3 uSunDir; uniform vec4 uDisk; uniform vec3 uAureole; uniform float uRad; uniform float uTime;
        uniform vec3 uCloudSun; uniform vec3 uCloudAmb; uniform vec4 uFlash; uniform float uStars;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 sky = clearSky(d);
          #ifdef MILKY
            // voie lactée : bande gaussienne modulée par des nuages de poussière
            vec3 mn = vec3(0.52, 0.46, -0.72); float ml = dot(d, mn);
            vec2 mu = vec2(atan(dot(d, vec3(0.81, 0.0, 0.585)), dot(d, vec3(0.27, -0.888, -0.373))) * 0.6366, ml * 1.3);
            float dust = texture2D(tNoise, mu * vec2(0.5, 0.9) + 0.13).r, clump = texture2D(tNoise, mu * vec2(1.0, 1.7)).a;
            float band = exp(-ml * ml * 22.0) * (0.35 + clump) - smoothstep(0.5, 0.72, dust) * exp(-ml * ml * 90.0) * 0.9;
            sky += vec3(0.62, 0.72, 1.0) * max(0.0, band) * uStars * 0.05${this.space ? '' : ' * smoothstep(0.0, 0.3, d.y)'};
          #endif
          vec4 c = cloudAt(d);
          #ifdef REFINE
            vec2 q = d.xz / (d.y + 0.12);
            float n = texture2D(tNoise, q * 0.42).b + texture2D(tNoise, q * 1.3).g * 0.5 - 0.72;
            c.a = clamp(c.a + n * c.a * (1.0 - c.a) * 2.2, 0.0, 1.0); c.r *= 1.0 + n * 0.12;
          #endif
          float cs = clamp(dot(d, uSunDir), -1.0, 1.0), ang = acos(cs), clear = 1.0 - c.a;
          // aréole de diffusion avant, plus fine que la table
          sky += uAureole * uDisk.w * (0.006 / (0.0016 + ang * ang * 6.0)) * 0.05 * clear;
          vec3 cl = uCloudSun * (c.r * c.r * 4.0) + uCloudAmb * c.g;
          #ifdef STORM
            float fl = pow(max(0.0, dot(d, uFlash.xyz)), 18.0) * uFlash.w;
            cl += vec3(0.7, 0.8, 1.0) * fl * (0.4 + c.g);
          #endif
          vec3 col = mix(sky, mix(cl, sky, c.b), c.a);
          // disque solaire : assombrissement centre-bord, un canal après l'autre (le bord est plus rouge)
          float r = ang / uRad, edge = 1.0 - smoothstep(0.97, 1.03, r);
          float muS = sqrt(max(0.0, 1.0 - min(r, 1.0) * min(r, 1.0)));
          col += uDisk.rgb * uDisk.w * edge * pow(vec3(muS + 1e-3), vec3(0.34, 0.46, 0.62)) * clear * clear * smoothstep(-0.004, 0.004, d.y);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), this.mat);
    dome.renderOrder = 900; dome.frustumCulled = false; dome.name = 'dome';
    this.group.add(dome);
    this.bodies = [...(theme.planet ? [theme.planet] : []), ...(theme.moons || [])];
    this.bodies.forEach((b) => this.addBody(b, a, theme));
    if (this.stars > 0) this.addStars(theme);
  }

  // Géante gazeuse ou lune : sphère éclairée par le soleil (terminateur doux), bandes turbulentes ou cratères, limbe
  // atmosphérique, anneaux avec ombres croisées. Lumière ajoutée au ciel : la face nocturne reste donc couleur du ciel.
  addBody(b, a, theme) {
    const dir = new THREE.Vector3(...b.dir).normalize(), ext = b.ring ? 2.5 : 1.06, s = Math.tan(b.size) * 100 * ext;
    const U = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize(), V = new THREE.Vector3().crossVectors(dir, U);
    const tr = a.trans(6360.3, dir.y, [0, 0, 0]);
    const E = a.topE.map((v, q) => v * tr[q] * (b.gain ?? 0.55) / Math.PI);
    // soleil dans le repère de l'astre, ramené de côté pour que le terminateur soit visible
    const L = new THREE.Vector3(G.uSunDir.value.dot(U), G.uSunDir.value.dot(V), -G.uSunDir.value.dot(dir));
    L.z = Math.max(-0.15, Math.min(0.45, L.z)) ; L.normalize();
    const geo = new THREE.BufferGeometry(), P = [], uv = [];
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = dir.clone().multiplyScalar(100).addScaledVector(U, -x * s).addScaledVector(V, y * s);
      P.push(p.x, p.y, p.z); uv.push(x * ext, y * ext);
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex([0, 2, 1, 0, 3, 2]);
    L.x = -L.x;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      defines: { ...(b.ring && { RING: 1 }), ...(b.kind === 'rock' ? { ROCK: 1 } : { GAS: 1 }), ...(T.volumetricClouds && { CLOUD_BLEND: 1 }) },
      uniforms: { tNoise: { value: noiseTexture() }, ...clouds, uL: { value: L }, uE: { value: new THREE.Vector3(...E) }, uTime: G.uTime,
        uC1: { value: new THREE.Color(b.color) }, uC2: { value: new THREE.Color(b.color2 || b.color) }, uBands: { value: b.bands || 6 }, uSeed: { value: b.size * 7.3 } },
      vertexShader: 'varying vec3 vDir; varying vec2 vP; void main() { vDir = position; vP = uv; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `
        ${cloudGLSL}
        uniform sampler2D tNoise; uniform vec3 uL; uniform vec3 uE; uniform vec3 uC1; uniform vec3 uC2; uniform float uBands; uniform float uSeed; uniform float uTime;
        varying vec3 vDir; varying vec2 vP;
        const float K = 0.27;                                        // inclinaison des anneaux (aplatissement apparent)
        float ringD(float r) { float x = (r - 1.28) / 1.02; if (x < 0.0 || x > 1.0) return 0.0;
          float t = textureLod(tNoise, vec2(x * 0.43, 0.37), 1.0).r * 0.75 + textureLod(tNoise, vec2(x * 1.1, 0.71), 2.0).r * 0.45;
          return smoothstep(0.35, 0.8, t) * smoothstep(0.0, 0.06, x) * smoothstep(1.0, 0.9, x) * (1.0 - 0.9 * smoothstep(0.03, 0.0, abs(x - 0.58))); }
        void main() {
          vec2 p = mat2(0.94, 0.342, -0.342, 0.94) * vP;               // axe incliné
          vec3 l = vec3(mat2(0.94, 0.342, -0.342, 0.94) * uL.xy, uL.z);
          float r2 = dot(p, p), aa = fwidth(r2) + 1e-4; vec3 col = vec3(0.0); float solid = 0.0;
          if (r2 < 1.0 + aa) {
            vec3 n = vec3(p, sqrt(max(0.0, 1.0 - r2)));
            vec2 sph = vec2(atan(n.x, n.z) * 0.159 + uTime * 0.0006, asin(clamp(n.y, -1.0, 1.0)) * 0.318);
            vec3 alb; vec3 nn = n;
            #ifdef GAS
              vec2 w = texture2D(tNoise, sph * vec2(2.0, 5.0) + uSeed).rg - 0.5;
              float y = sph.y * uBands + w.x * 0.32 + sin(sph.x * 25.0 + sph.y * 40.0) * 0.012;
              float b1 = texture2D(tNoise, vec2(uSeed, y * 0.13)).r * 1.3 + texture2D(tNoise, vec2(sph.x * 3.0 + w.y * 0.1, y * 0.9)).b * 0.45 - 0.42;
              alb = mix(uC2, uC1, smoothstep(0.1, 0.75, b1)); alb = mix(alb, vec3(0.92, 0.88, 0.8), smoothstep(0.68, 0.95, b1) * 0.5);
              float limb = pow(max(0.0, n.z), 0.4);
            #else
              vec2 q = sph * vec2(3.0, 3.0) + uSeed; float h = texture2D(tNoise, q).r, k = texture2D(tNoise, q * 1.7).g;
              nn = normalize(n + vec3(h - texture2D(tNoise, q + vec2(0.006, 0.0)).r, h - texture2D(tNoise, q + vec2(0.0, 0.006)).r, 0.0) * 3.2 + vec3(k - texture2D(tNoise, q * 1.7 + vec2(0.008, 0.0)).g, k - texture2D(tNoise, q * 1.7 + vec2(0.0, 0.008)).g, 0.0) * 1.1);
              alb = mix(uC2, uC1, smoothstep(0.38, 0.6, h)) * (0.72 + 0.4 * k); float limb = 1.0;
            #endif
            float nl = dot(nn, l), lit = smoothstep(-0.06, 1.0, nl) * 1.15 * smoothstep(-0.1, 0.15, dot(n, l));
            #ifdef RING
              // ombre portée des anneaux sur la planète
              vec3 rn = normalize(vec3(0.0, 1.0, K)); float tt = -dot(n, rn) / dot(l, rn); if (tt > 0.0) lit *= 1.0 - 0.75 * ringD(length(n + l * tt));
            #endif
            col = alb * lit * mix(0.55, 1.0, limb);
            col += mix(uC1, vec3(0.6, 0.75, 1.0), 0.5) * pow(1.0 - n.z, 3.0) * max(0.0, dot(n, l) + 0.15) * 0.5;
            solid = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r2); col *= solid;
          }
          #ifdef RING
            float rr = length(vec2(p.x, p.y / K)), front = step(p.y, 0.0), rd = ringD(rr);
            vec3 rp = vec3(p.x, p.y, -p.y / K); float along = dot(rp, l), sh = along < 0.0 && dot(rp, rp) - along * along < 1.0 ? 0.08 : 1.0;
            float vis = rd * (1.0 - solid * (1.0 - front));
            col = mix(col, mix(uC1, uC2, 0.4) * 1.15 * sh, vis * 0.85);
          #endif
          float haze = ${this.space ? '1.0' : 'smoothstep(0.0, 0.16, normalize(vDir).y)'};
          gl_FragColor = vec4(col * uE * haze * (1.0 - cloudAt(normalize(vDir)).a), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const m = new THREE.Mesh(geo, mat); m.renderOrder = -8; m.frustumCulled = false; m.name = 'astre';
    this.group.add(m);
  }

  addStars() {
    const n = Math.round((this.space ? 4600 : 2600) * T.density * (0.35 + 0.65 * this.stars)), rnd = mulberry32(42), pos = [], col = [], v = new THREE.Vector3();
    const mn = new THREE.Vector3(0.52, 0.46, -0.72).normalize(), hide = this.bodies.map((b) => [new THREE.Vector3(...b.dir).normalize(), Math.cos(b.size)]);
    while (pos.length < n * 3) {
      v.set(rnd() * 2 - 1, this.space ? rnd() * 2 - 1 : rnd(), rnd() * 2 - 1);
      if (v.lengthSq() > 1 || v.lengthSq() < 0.01) continue;
      v.normalize();
      if ((v.y < 0.02 && !this.space) || hide.some(([d, c]) => v.dot(d) > c)) continue;
      const band = Math.exp(-(v.dot(mn) ** 2) * 18);
      if (rnd() > 0.35 + 0.65 * band) continue;                      // concentration vers la voie lactée
      const mag = Math.pow(rnd(), 11), c = kelvinToRGB(3200 + 12000 * rnd() * rnd());
      const k = (0.16 + 2.6 * mag) * this.stars;
      pos.push(v.x * 100, v.y * 100, v.z * 100); col.push(c[0] * k, c[1] * k, c[2] * k);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, vertexColors: true,
      defines: T.volumetricClouds ? { CLOUD_BLEND: 1 } : {},
      uniforms: { ...clouds, uTime: G.uTime, uPx: (this.uPx = { value: 1.6 }) },
      vertexShader: `
        ${cloudGLSL}
        uniform float uTime; uniform float uPx; varying vec3 vC;
        void main() {
          vec3 d = normalize(position); vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position = p.xyww;
          float tw = 1.0 + 0.35 * (1.0 - d.y) * sin(uTime * (3.0 + fract(position.x * 7.1) * 5.0) + position.z * 9.0);   // scintillation, forte près de l'horizon
          float m = max(color.r, max(color.g, color.b));
          vC = color * tw${this.space ? '' : ' * smoothstep(0.02, 0.32, d.y)'} * (1.0 - cloudAt(d).a);
          gl_PointSize = uPx * (0.9 + min(1.1, m * 0.55));
        }`,
      fragmentShader: `varying vec3 vC; void main() { vec2 q = gl_PointCoord - 0.5; gl_FragColor = vec4(vC * max(0.0, 1.0 - dot(q, q) * 4.0), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    }));
    m.renderOrder = -9; m.frustumCulled = false; m.name = 'etoiles';
    this.group.add(m);
  }
}
