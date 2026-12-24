// Lointains : trois plans de relief éclairé (parallaxe réelle, perspective aérienne) ou une ligne de gratte-ciel.
// Un seul maillage fusionné, un appel de rendu. Les plans dépassent le plan lointain de la caméra : la profondeur est bornée.
import * as THREE from 'three';
import { mulberry32, noise2 } from '../../util.js';
import { T } from '../tier.js';
import { G } from '../shared.js';
import { uAtm } from './fog.js';
import { noiseTexture } from './noise.js';

// Silhouettes : crête(angle normalisé sur un cercle, plan) -> 0..1, raideur du versant, terrasses
const ridge = (x, y, o = 4) => { let s = 0, a = 0.55, f = 1; for (let k = 0; k < o; k++) { s += a * (1 - Math.abs(noise2(x * f + k * 7.7, y * f - k * 3.1))); a *= 0.48; f *= 2.1; } return s; };
const SHAPES = {
  alpine: { h: (x, y) => ridge(x * 1.3, y * 1.3, 5) ** 2.4 * 1.15 + 0.1, slope: 1.25, relief: 1 },
  hills: { h: (x, y) => 0.32 + 0.3 * noise2(x * 0.9, y * 0.9) + 0.14 * noise2(x * 2.7, y * 2.7) + 0.03 * noise2(x * 9, y * 9), slope: 1.9, relief: 0.45 },
  mesa: { h: (x, y) => { const m = noise2(x * 1.15, y * 1.15) * 0.65 + noise2(x * 3.1, y * 3.1) * 0.3; return 0.1 + 0.62 * THREE.MathUtils.smoothstep(m, 0.02, 0.1) + 0.24 * THREE.MathUtils.smoothstep(m, 0.3, 0.36) + 0.025 * noise2(x * 13, y * 13); }, slope: 0.5, relief: 0.55 },
  volcano: { h: (x, y) => { const p = ridge(x * 1.1, y * 1.1, 4) ** 3; const c = Math.max(0, noise2(x * 0.8 + 5, y * 0.8)); return 0.12 + p * 0.7 + c * 0.55; }, slope: 1.5, relief: 1 },
  karst: { h: (x, y) => { const t = Math.max(0, noise2(x * 2.6, y * 2.6) - 0.02), u = Math.max(0, noise2(x * 5.3 + 9, y * 5.3)); return 0.14 + 0.95 * t ** 0.55 * 0.75 + 0.3 * u ** 0.7; }, slope: 0.42, relief: 0.8 },
  islands: { h: (x, y) => { const t = noise2(x * 1.4, y * 1.4) - 0.08; return t > 0 ? t ** 0.7 * (0.75 + 0.3 * ridge(x * 4, y * 4, 3)) : t * 2; }, slope: 1.3, relief: 0.9 },
};

function reliefGeometry(env, mt, shape) {
  const layers = [[4350, 0.52], [5500, 0.85], [7400, 1.35]], segs = Math.round(300 * Math.max(0.5, T.lodBias)), rows = T.name === 'basse' ? 4 : 7;
  const pos = [], idx = [], ao = [], base = env.elevated ? env.elevated.floorY : env.horizonBase;
  const H = 620 * (mt.height || 1);
  layers.forEach(([R, k], L) => {
    const start = pos.length / 3;
    for (let r = 0; r < rows; r++) for (let s = 0; s <= segs; s++) {
      const a = ((s % segs) / segs) * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a), u = cx * R * 0.0011 + L * 31, v = cz * R * 0.0011 + L * 17;
      const f = r / (rows - 1), crest = shape.h(u, v) * H * k;
      const gully = (noise2(u * 7 + f * 1.4, v * 7) * 0.6 + noise2(u * 17, v * 17 + f * 3) * 0.4) * shape.relief;
      const rr = R - (1 - f) ** 0.8 * Math.max(crest, 60) * shape.slope * (1 + gully * 0.5) + gully * 60;
      const y = base - 45 + Math.max(crest, 0) * (f ** 1.15) * (1 + gully * 0.16 * (1 - f)) + 45 * Math.min(1, f * 3);
      pos.push(env.center.x + cx * rr, crest < -20 ? base - 80 : y, env.center.z + cz * rr);
      ao.push(0.55 + 0.45 * f - Math.max(0, -gully) * 0.35 * (1 - f), Math.max(0, crest) * f / (H * 1.2));
    }
    for (let r = 0; r < rows - 1; r++) for (let s = 0; s < segs; s++) {
      const a = start + r * (segs + 1) + s, b = a + segs + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aRel', new THREE.Float32BufferAttribute(ao, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function cityGeometry(env, mt) {
  const rnd = mulberry32(31), pos = [], nrm = [], rel = [], idx = [], base = env.elevated ? env.elevated.floorY : env.horizonBase;
  const box = (x, z, y0, w, d, h, a) => {
    const c = Math.cos(a), s = Math.sin(a), P = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([p, q]) => [x + p * c - q * s, z + p * s + q * c]);
    for (let k = 0; k < 4; k++) {
      const A = P[k], B = P[(k + 1) % 4], nx = B[1] - A[1], nz = A[0] - B[0], l = Math.hypot(nx, nz), o = pos.length / 3;
      for (const [q, y] of [[A, y0], [B, y0], [B, y0 + h], [A, y0 + h]]) { pos.push(q[0], y, q[1]); nrm.push(nx / l, 0, nz / l); rel.push(1, rnd.k); }
      idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
    }
    const o = pos.length / 3;
    for (const q of P) { pos.push(q[0], y0 + h, q[1]); nrm.push(0, 1, 0); rel.push(1, rnd.k); }
    idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
  };
  const n = Math.round(230 * Math.max(0.5, T.lodBias));
  for (const [R, hk] of [[3300, 0.75], [4400, 1], [6000, 1.5]]) for (let i = 0; i < n; i++) {
    const a = ((i + rnd()) / n) * Math.PI * 2, r = R * (0.88 + rnd() * 0.24), x = env.center.x + Math.cos(a) * r, z = env.center.z + Math.sin(a) * r;
    const core = Math.max(0, noise2(Math.cos(a) * 1.7 + 4, Math.sin(a) * 1.7)) ** 1.2;    // quartiers d'affaires : la ligne a des sommets
    const w = 26 + rnd() * 46, h = (150 + rnd() * 260 + core * 900 * (0.35 + rnd() * 0.65)) * hk * (mt.height || 1);
    rnd.k = rnd();
    box(x, z, base, w, w * (0.7 + rnd() * 0.5), h, a);
    if (h > 420) box(x, z, base + h, w * 0.55, w * 0.55, h * 0.24, a);
    if (h > 620) box(x, z, base + h * 1.24, 3, 3, h * 0.2, a);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aRel', new THREE.Float32BufferAttribute(rel, 2)); g.setIndex(idx);
  return g;
}

export function buildHorizon(env) {
  const th = env.theme, mt = th.mountains || {};
  if (mt.style === 'none') return null;
  const city = mt.style === 'city', shape = SHAPES[mt.shape] || SHAPES.hills;
  const geo = city ? cityGeometry(env, mt) : reliefGeometry(env, mt, shape), f = th.facade || {};
  const mat = new THREE.ShaderMaterial({
    fog: true, side: THREE.DoubleSide,
    defines: city ? { CITY: 1 } : { ...((mt.snow ?? 1) < 1 && { SNOW: 1 }), ...(mt.glow && { GLOW: 1 }), ...(mt.strata && { STRATA: 1 }) },
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uAtm, tNoise: { value: noiseTexture() }, uSunDir: G.uSunDir, uSunColor: G.uSunColor, uSkySH: G.uSkySH,
      uC1: { value: new THREE.Color(mt.color ?? 0x888888) }, uC2: { value: new THREE.Color(mt.color2 ?? mt.color ?? 0x666666) },
      uSnowLine: { value: mt.snow ?? 1 }, uGlow: { value: mt.glow || 0 },
      uWin: { value: new THREE.Color(f.lit ?? 0xffd890) },
    },
    vertexShader: `
      attribute vec2 aRel; varying vec3 vP; varying vec3 vN; varying vec2 vRel;
      #include <fog_pars_vertex>
      void main() {
        vP = position; vN = normal; vRel = aRel;
        vec4 mvPosition = viewMatrix * modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition; gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999);
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D tNoise; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkySH[9]; uniform vec3 uC1; uniform vec3 uC2; uniform float uSnowLine; uniform float uGlow; uniform vec3 uWin;
      varying vec3 vP; varying vec3 vN; varying vec2 vRel;
      #include <fog_pars_fragment>
      vec3 skyE(vec3 n) { return max(vec3(0.0), uSkySH[0] * 0.886227 + 1.023328 * (uSkySH[1] * n.y + uSkySH[2] * n.z + uSkySH[3] * n.x)); }
      void main() {
        vec3 n = normalize(vN), emi = vec3(0.0), alb; float shade = 1.0;
        #ifdef CITY
          vec2 uv = vec2(abs(n.x) > abs(n.z) ? vP.z : vP.x, vP.y), c = uv / vec2(7.0, 5.2), id = floor(c), q = fract(c);
          float h = fract(sin(dot(id, vec2(12.9898, 78.233)) + vRel.y * 91.7) * 43758.5453), fl = fract(sin(id.y * 7.13 + vRel.y * 311.7) * 5413.7);
          float side = 1.0 - step(0.5, n.y), w = step(0.12, q.x) * step(q.x, 0.88) * step(0.3, q.y) * step(q.y, 0.85) * side;
          float lod = smoothstep(0.12, 0.55, max(fwidth(c.x), fwidth(c.y)));                       // fenêtres moyennées quand elles deviennent plus petites qu'un pixel
          float lit = mix(step(0.72 - 0.25 * step(0.86, fl), h) * w, 0.13 * side, lod);
          alb = mix(uC1, uC2, vRel.y) * mix(1.0, 0.45, mix(w, 0.5, lod));
          emi = mix(uWin, vec3(0.55, 0.85, 1.0), step(0.8, fract(vRel.y * 17.0))) * lit * uGlow * mix(0.4 + 0.9 * fract(h * 57.0), 0.8, lod);
          shade = smoothstep(-0.1, 0.5, (vP.y + 340.0) / 420.0);
        #else
          vec2 q = vP.xz * 0.0021; float y = vP.y * 0.0035;
          vec4 t1 = texture2D(tNoise, q + y * 0.35), t2 = texture2D(tNoise, q * 4.3 + vec2(y * 1.7, -y));
          vec3 rnd = vec3(t1.r + t2.r - 1.0, 0.0, t1.b + t2.b - 1.0);
          n = normalize(n * sign(n.y + 0.2) + rnd * 1.15);
          float rock = smoothstep(0.35, 0.75, t1.a * 0.6 + t2.g * 0.5 + (0.75 - n.y) * 0.4);
          alb = mix(uC1, uC2, rock) * (0.72 + 0.5 * t2.r);
          #ifdef STRATA
            float bd = texture2D(tNoise, vec2(vP.y * 0.0047 + t1.r * 0.06, 0.31)).r; alb *= 0.62 + 0.8 * smoothstep(0.25, 0.75, bd);
          #endif
          #ifdef SNOW
            float sn = smoothstep(-0.05, 0.08, vRel.y - uSnowLine + (t1.r - 0.5) * 0.35 + (n.y - 0.6) * 0.3); alb = mix(alb, vec3(0.86, 0.89, 0.93), sn);
          #endif
          #ifdef GLOW
            // coulées de lave dans les ravines, plus vives vers le sommet
            float lv = smoothstep(0.86, 0.99, texture2D(tNoise, vec2(q.x * 3.1 + q.y * 3.1, y * 0.35) + (t1.rg - 0.5) * 0.1).a) * smoothstep(0.12, 0.6, vRel.y);
            emi = vec3(1.0, 0.2, 0.03) * lv * uGlow;
          #endif
          shade = vRel.x;
        #endif
        float nl = max(0.0, dot(n, uSunDir));
        vec3 col = alb * 0.3183 * (uSunColor * nl * shade + skyE(n) * shade) + emi;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.name = 'mountains'; m.frustumCulled = false; m.renderOrder = 890;  // après les opaques : l'avant-plan le masque sans surcoût
  return m;
}
