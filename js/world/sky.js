// Ciel, lumière du ciel et lointains : dôme céleste, soleils, brouillard, mer de nuages, montagnes.
import * as THREE from 'three';
import { mulberry32, noise2 } from '../util.js';

function makeSky(theme) {
  const geo = new THREE.SphereGeometry(5000, 32, 16);
  const suns = (theme.suns || []).slice(0, 2);
  const sunU = (k) => {
    const s = suns[k];
    return {
      dir: new THREE.Vector3(...(s ? s.dir : [0, 1, 0])).normalize(),
      col: new THREE.Color(s ? s.color : 0xffffff),
      glow: new THREE.Color(s ? s.glow || s.color : 0xffffff),
      size: s ? s.size || 1 : 0,
    };
  };
  const s0 = sunU(0), s1 = sunU(1);
  const pl = theme.planet;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(theme.skyTop) },
      horizon: { value: new THREE.Color(theme.skyHorizon) },
      s0Dir: { value: s0.dir }, s0Col: { value: s0.col }, s0Glow: { value: s0.glow }, s0Size: { value: s0.size },
      s1Dir: { value: s1.dir }, s1Col: { value: s1.col }, s1Glow: { value: s1.glow }, s1Size: { value: s1.size },
      uStars: { value: theme.stars || 0 },
      pDir: { value: new THREE.Vector3(...(pl ? pl.dir : [0, 1, 0])).normalize() },
      pSize: { value: pl ? pl.size : 0 },
      pCol: { value: new THREE.Color(pl ? pl.color : 0xffffff) },
      pCol2: { value: new THREE.Color(pl ? pl.color2 || pl.color : 0xffffff) },
      pBands: { value: pl ? pl.bands || 6 : 0 },
      pRing: { value: pl && pl.ring ? 1 : 0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      uniform vec3 top; uniform vec3 horizon;
      uniform vec3 s0Dir; uniform vec3 s0Col; uniform vec3 s0Glow; uniform float s0Size;
      uniform vec3 s1Dir; uniform vec3 s1Col; uniform vec3 s1Glow; uniform float s1Size;
      uniform float uStars;
      uniform vec3 pDir; uniform float pSize; uniform vec3 pCol; uniform vec3 pCol2; uniform float pBands; uniform float pRing;
      varying vec3 vDir;
      float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      vec3 sun(vec3 col, vec3 d, vec3 dir, vec3 c, vec3 g, float size) {
        if (size <= 0.0) return col;
        float s = dot(d, dir);
        float r = 0.0185 * size;               // rayon angulaire (radians)
        float cr = cos(r);
        col += g * smoothstep(cos(r * 14.0), 1.0, s) * 0.35;
        return mix(col, c, smoothstep(cr - 0.00025, cr, s));
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(horizon, top, pow(smoothstep(-0.03, 0.55, h), 0.75));
        if (uStars > 0.0) {
          float st = step(0.9965, hash3(floor(d * 260.0)));
          col += vec3(st) * uStars * smoothstep(0.02, 0.35, h);
        }
        if (pSize > 0.0) {
          float cs = dot(d, pDir);
          vec3 pu = normalize(cross(pDir, vec3(0.0, 1.0, 0.0)));
          vec3 pv = cross(pu, pDir);
          vec3 off = d - pDir * cs;
          float sr = sin(pSize);
          float lu = dot(off, pu) / sr, lv = dot(off, pv) / sr;
          float inside = step(cos(pSize), cs);
          if (pRing > 0.5) {
            float er = length(vec2(lu, lv * 3.2));
            float ring = step(1.35, er) * step(er, 1.85) * (1.0 - inside * step(0.0, lv));
            col = mix(col, mix(pCol, pCol2, 0.5) * 1.05, ring * 0.75 * step(0.0, cs));
          }
          if (inside > 0.5) {
            float band = step(0.0, sin(lv * pBands * 3.14159 + sin(lu * 3.0) * 0.6));
            vec3 pc = mix(pCol, pCol2, band);
            float shade = smoothstep(-1.1, 0.4, lu * 0.8 + lv * 0.3);
            col = mix(col, pc * (0.45 + 0.55 * shade), 0.92);
          }
        }
        col = sun(col, d, s0Dir, s0Col, s0Glow, s0Size);
        col = sun(col, d, s1Dir, s1Col, s1Glow, s1Size);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  sky.name = 'sky';
  return sky;
}

function cloudTexture(c1, c2) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#' + new THREE.Color(c2).getHexString();
  g.fillRect(0, 0, S, S);
  const rnd = mulberry32(9);
  for (let k = 0; k < 70; k++) {
    const x = rnd() * S, y = rnd() * S, r = 14 + rnd() * 40;
    for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
      const grd = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      grd.addColorStop(0, '#' + new THREE.Color(c1).getHexString());
      grd.addColorStop(0.7, '#' + new THREE.Color(c1).getHexString());
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(14, 14);
  return t;
}

export function buildSky(env) {
  const th = env.theme;
  env.sky = makeSky(th);
  env.group.add(env.sky);
  env.scene.fog = new THREE.Fog(th.fog, th.fogNear, th.fogFar);
  env.scene.background = new THREE.Color(th.skyHorizon);

  env.group.add(new THREE.HemisphereLight(th.hemiSky, th.hemiGround, th.hemiIntensity));
  const sun = new THREE.DirectionalLight(th.sunColor, th.sunIntensity);
  sun.position.set(...th.sunDir).multiplyScalar(1000);
  env.group.add(sun);
  env.sun = sun;
  if (th.clouds) buildClouds(env);
  buildMountains(env);
}

// Appelé à chaque image (camPos : position monde de la caméra).
export function updateSky(env, camPos, dt) {
  if (env.sky) env.sky.position.copy(camPos);
}

function buildClouds(env) {
  const c = env.theme.clouds;
  const g = new THREE.PlaneGeometry(14000, 14000, 1, 1);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: cloudTexture(c.color, c.color2 || c.color) }));
  m.position.set(env.center.x, c.y, env.center.z);
  m.name = 'clouds';
  env.group.add(m);
}

function buildMountains(env) {
  const th = env.theme;
  const mt = th.mountains || {};
  if (mt.style === 'none') return;
  const R = 4300, segs = mt.style === 'city' ? 220 : 160;
  const pos = [], col = [], idx = [];
  const cTop = new THREE.Color(mt.color).lerp(new THREE.Color(th.fog), 0.35);
  const cBot = new THREE.Color(th.fog);
  const base = env.elevated ? env.elevated.floorY : env.baseline - 40;
  const hm = mt.height || 1;
  const rnd = mulberry32(31);
  let cityH = 0;
  for (let k = 0; k <= segs; k++) {
    const a = (k / segs) * Math.PI * 2;
    const x = env.center.x + Math.cos(a) * R, z = env.center.z + Math.sin(a) * R;
    const kk = k % segs;
    let hgt;
    if (mt.style === 'city') {
      if (k % 2 === 0) cityH = (120 + rnd() * 380) * hm;
      hgt = cityH;
    } else {
      hgt = (90 + 260 * Math.max(0, noise2(kk * 0.11, 3.7) * 0.6 + noise2(kk * 0.37, 9.1) * 0.4 + 0.25)) * hm;
    }
    pos.push(x, base, z, x, base + hgt + (env.elevated ? -env.elevated.floorY * 0.6 : 40), z);
    col.push(cBot.r, cBot.g, cBot.b, cTop.r, cTop.g, cTop.b);
  }
  for (let k = 0; k < segs; k++) {
    const a = 2 * k;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  m.renderOrder = -5;
  m.name = 'mountains';
  env.group.add(m);
}
