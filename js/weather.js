// Météo autour du pilote (neige, pluie, cendres, braises, pollen, lucioles, poussière, spores)
// et trafic aérien (vaisseaux qui filent le long du circuit) : deux repères de vitesse bon marché.
// Les particules vivent entièrement dans le vertex shader : une boîte périodique suit la caméra, chaque grain est étiré le long
// de sa vitesse apparente pendant le temps de pose. Un appel de rendu par couche, aucun calcul par particule côté processeur.
import * as THREE from 'three';
import { toon, mergeColored, paint } from './toon.js';
import { G } from './gfx/shared.js';
import { T } from './gfx/tier.js';
import { uAtm, fogGLSL } from './gfx/atmosphere/fog.js';
import { mulberry32 } from './util.js';

// n : nombre au palier haute ; size : diamètre (m) ; vel : vitesse propre ; wind : prise au vent (m/s) ; swirl : tourbillon (m) ;
// lit : albédo éclairé par le soleil et le ciel ; emit : luminance propre ; blink : pulsation ; alpha : opacité au repos.
const PRESETS = {
  snow: { n: 2200, color: 0xffffff, size: 0.075, vel: [0, -2.6, 0], wind: 6, swirl: 0.6, lit: 1, alpha: 0.95 },
  rain: { n: 2600, color: 0xdfeaf2, size: 0.028, vel: [0, -24, 0], wind: 9, swirl: 0, lit: 1.3, alpha: 0.75 },
  ash: { n: 1300, color: 0x4a403c, size: 0.1, vel: [0, -1.1, 0], wind: 3, swirl: 1.2, lit: 1, alpha: 0.85 },
  embers: { n: 420, color: 0xff5a14, size: 0.06, vel: [0, 2.6, 0], wind: 3.5, swirl: 1.6, emit: 9, blink: 0.6, alpha: 1 },
  pollen: { n: 700, color: 0xfff2c0, size: 0.045, vel: [0, 0.12, 0], wind: 1.2, swirl: 0.9, lit: 1.6, alpha: 0.7 },
  fireflies: { n: 340, color: 0xc8ff4a, size: 0.075, vel: [0, 0.15, 0], wind: 0.3, swirl: 1.8, emit: 7, blink: 1, alpha: 1 },
  dust: { n: 1100, color: 0xd8b080, size: 0.05, vel: [0, 0.1, 0], wind: 13, swirl: 0.8, lit: 1, alpha: 0.6 },
  saltdust: { n: 1100, color: 0xffffff, size: 0.045, vel: [0, 0.1, 0], wind: 12, swirl: 0.6, lit: 1, alpha: 0.65 },
  spores: { n: 700, color: 0xf0ff80, size: 0.08, vel: [0, 0.45, 0], wind: 0.8, swirl: 1.4, emit: 2.6, blink: 0.4, alpha: 0.9 },
};
const BOX = 110;

const VERT = `
  uniform float uSize; uniform float uSwirl; uniform float uBlink; uniform vec3 uDrift; uniform vec3 uRel; uniform float uTime; uniform float uShutter; uniform float uPix;
  attribute vec4 aSeed; varying vec2 vUv; varying float vA; varying vec3 vRel;
  void main() {
    const vec3 B = vec3(${BOX.toFixed(1)}, ${(BOX / 2).toFixed(1)}, ${BOX.toFixed(1)});
    vec3 sw = vec3(sin(uTime * (0.5 + aSeed.w) + aSeed.x * 40.0), sin(uTime * (0.7 + aSeed.w * 0.6) + aSeed.y * 40.0) * 0.6, cos(uTime * (0.6 + aSeed.w * 0.8) + aSeed.z * 40.0)) * uSwirl;
    vec3 p = mod(aSeed.xyz * B + uDrift * (0.8 + 0.4 * aSeed.w) + sw - cameraPosition, B) - 0.5 * B;
    // la boîte est avancée dans le sens de la marche : on voit surtout devant soi
    vec4 mv = viewMatrix * vec4(p + cameraPosition, 1.0);
    vec3 rv = mat3(viewMatrix) * (uRel * uShutter); float rl = length(rv); rv *= min(1.0, 7.0 / max(rl, 1e-3));
    vec4 c0 = projectionMatrix * mv, c1 = projectionMatrix * (mv + vec4(rv, 0.0));
    float d = -mv.z, size = clamp(uSize * (0.6 + 0.9 * aSeed.w), d * uPix * 1.3, d * uPix * 9.0);   // ni plus fin qu'un pixel (scintillement), ni envahissant
    vA = smoothstep(1.5, 6.0, d) * (1.0 - smoothstep(30.0, 52.0, length(p))) * min(1.0, uSize * 1.6 / size);
    vec2 dir = c1.xy / max(c1.w, 0.1) - c0.xy / max(c0.w, 0.1); dir.x *= projectionMatrix[1][1] / projectionMatrix[0][0];
    float L = length(dir); dir = L > 1e-5 ? dir / L : vec2(0.0, 1.0);
    vec2 sd = vec2(-dir.y, dir.x) * position.x * size + dir * position.y * size; vec4 e = mix(c0, c1, uv.y);
    if (d < 0.6 || c1.w < 0.2 || vA <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    e.xy += vec2(sd.x * projectionMatrix[0][0], sd.y * projectionMatrix[1][1]);
    vA *= mix(1.0, 0.5 + 0.5 * sin(uTime * (1.5 + aSeed.w * 3.0) + aSeed.x * 60.0), uBlink) * pow(size / (size + min(rl, 7.0)), 0.2);
    vUv = uv * 2.0 - 1.0; vRel = p; gl_Position = e;
  }`;
const FRAG = `
  uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; varying float vA; varying vec3 vRel;
  #ifdef LIT
    ${fogGLSL}
    uniform vec3 uSunColor; uniform vec3 uSunDir; uniform vec3 uSkySH[9];
  #endif
  void main() {
    float a = max(0.0, 1.0 - vUv.x * vUv.x) * max(0.0, 1.0 - pow(abs(vUv.y), 3.0));
    #ifdef LIT
      // grain translucide : diffusion vers l'avant quand on regarde vers le soleil
      float fw = pow(max(0.0, dot(normalize(vRel), uSunDir)), 6.0);
      vec3 c = uColor * (uSunColor * (0.35 + 1.6 * fw) + uSkySH[0] * 0.886) * 0.3183;
    #else
      vec3 c = uColor;
    #endif
    gl_FragColor = vec4(c, a * vA * uAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

class WeatherLayer {
  constructor(scene, preset) {
    const p = PRESETS[preset], n = Math.round(p.n * T.particles), rnd = mulberry32(preset.length * 91 + 7), seed = new Float32Array(n * 4);
    this.p = p;
    for (let i = 0; i < n * 4; i++) seed[i] = rnd();
    const q = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.setIndex(q.index); g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = n;
    const col = new THREE.Color(p.color).multiplyScalar(p.emit || p.lit);
    this.u = {
      uSize: { value: p.size }, uSwirl: { value: p.swirl }, uBlink: { value: p.blink || 0 }, uAlpha: { value: p.alpha }, uColor: { value: col },
      uDrift: { value: new THREE.Vector3() }, uRel: { value: new THREE.Vector3() }, uTime: G.uTime, uShutter: { value: T.xr ? 0.008 : 0.017 }, uPix: { value: 0.001 },
      uAtm, uSunColor: G.uSunColor, uSunDir: G.uSunDir, uSkySH: G.uSkySH,
    };
    this.points = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.u, defines: p.lit ? { LIT: 1 } : {}, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      blending: p.emit ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.points.frustumCulled = false; this.points.renderOrder = 4; this.points.name = 'meteo-' + preset;
    this.vel = new THREE.Vector3();
    scene.add(this.points);
  }

  // cam : position ; camVel : vitesse de la caméra ; scale : demi-hauteur de l'image en pixels
  update(dt, camVel, scale) {
    const w = G.uWind.value, k = this.p.wind * (0.6 + 0.8 * w.w), v = this.vel;
    v.set(this.p.vel[0] + w.x * k, this.p.vel[1], this.p.vel[2] + w.y * k);
    this.u.uDrift.value.addScaledVector(v, dt);
    this.u.uRel.value.copy(v).sub(camVel);
    this.u.uPix.value = 0.75 / scale;
  }

  dispose() {
    this.points.parent?.remove(this.points);
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

export class Weather {
  constructor(scene, cfg) {
    const list = !cfg ? [] : Array.isArray(cfg) ? cfg : [cfg];
    this.layers = list.filter((k) => PRESETS[k]).map((k) => new WeatherLayer(scene, k));
    this.cam = new THREE.Vector3(); this.camVel = new THREE.Vector3(); this._v = new THREE.Vector3(); this.started = false;
  }
  // cam : position monde de la caméra. Sa vitesse est déduite et lissée ; un saut (réapparition, menu) est ignoré.
  update(dt, cam, scale) {
    if (dt <= 0) return;
    this._v.copy(cam).sub(this.cam).divideScalar(dt); this.cam.copy(cam);
    if (this.started && this._v.lengthSq() < 160000) this.camVel.lerp(this._v, Math.min(1, dt * 8));
    this.started = true;
    for (const l of this.layers) l.update(dt, this.camVel, scale);
  }
  dispose() { for (const l of this.layers) l.dispose(); this.layers = []; }
}

// ---------------------------------------------------------------- trafic aérien
function shipGeometry() {
  return mergeColored([
    paint(new THREE.CapsuleGeometry(0.9, 3.2, 3, 8).rotateX(Math.PI / 2), 0xffffff),
    paint(new THREE.BoxGeometry(3.6, 0.2, 1.2).translate(0, 0, -0.8), 0xcccccc),
    paint(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 10).rotateX(Math.PI / 2).translate(0, 0, -2.6), 0xffd890),
  ]);
}

export class Traffic {
  constructor(scene, track, cfg) {
    this.track = track;
    const n = cfg.count || 40;
    this.ships = [];
    const L = track.length;
    for (let i = 0; i < n; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      this.ships.push({
        s: Math.random() * L,
        speed: (60 + Math.random() * 110) * (Math.random() < 0.5 ? 1 : -1),
        lat: side * (45 + Math.random() * 160),
        y: -70 + Math.random() * 150,
        color: cfg.colors[i % cfg.colors.length],
      });
    }
    this.mesh = new THREE.InstancedMesh(shipGeometry(), toon({ vertexColors: true }), n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const c = new THREE.Color();
    this.ships.forEach((s, i) => { c.set(s.color); this.mesh.setColorAt(i, c); });
    scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1); this._smp = {};
    this._up = new THREE.Vector3(0, 1, 0);
  }

  update(dt) {
    const t = this.track;
    this.ships.forEach((s, i) => {
      s.s += s.speed * dt;
      const p = t.sample(s.s, s.lat, this._smp);
      this._p.set(p.x, p.y + s.y, p.z);
      const yaw = Math.atan2(p.tx, p.tz) + (s.speed < 0 ? Math.PI : 0);
      this._q.setFromAxisAngle(this._up, yaw);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
