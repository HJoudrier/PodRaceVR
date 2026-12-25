// Nuages volumiques calculés une fois au chargement dans un panorama (azimut x élévation) : 90 pas d'intégration et bruit 3D, donc
// une qualité impossible à chaque image, pour une seule lecture de texture par pixel pendant la course.
import * as THREE from 'three';
import { QuadMesh, NodeMaterial } from 'three/webgpu';
import { Fn, If, Loop, Break, texture3D, uniform, float, vec2, vec3, vec4, uv, max, mix, smoothstep, dot, exp, pow, clamp, sin, cos, fract } from 'three/tsl';

const N = 48;
// Bruit périodique : R cellules de Worley adoucies par un bruit de valeur (masses), V Worley fin (choux-fleurs), B bruit de valeur (étendue)
function volume() {
  const d = new Uint8Array(N * N * N * 4); let s = 99; const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
  const worley = (c) => { const p = Float32Array.from({ length: c ** 3 * 3 }, rnd); return (x, y, z) => { let m = 9; const X = x * c, Y = y * c, Z = z * c, i = X | 0, j = Y | 0, k = Z | 0; for (let e = -1; e < 2; e++) for (let f = -1; f < 2; f++) for (let g = -1; g < 2; g++) { const o = ((((k + g + c) % c) * c + ((j + f + c) % c)) * c + ((i + e + c) % c)) * 3, a = i + e + p[o] - X, b = j + f + p[o + 1] - Y, h = k + g + p[o + 2] - Z, q = a * a + b * b + h * h; if (q < m) m = q; } return 1 - Math.min(1, Math.sqrt(m)); }; };
  const value = (c) => { const p = Float32Array.from({ length: c ** 3 }, rnd), f = (t) => t * t * (3 - 2 * t); return (x, y, z) => { const X = x * c, Y = y * c, Z = z * c, i = X | 0, j = Y | 0, k = Z | 0, u = f(X - i), v = f(Y - j), w = f(Z - k), g = (a, b, e) => p[(((k + e) % c) * c + ((j + b) % c)) * c + ((i + a) % c)], l = (a, b, t) => a + (b - a) * t; return l(l(l(g(0, 0, 0), g(1, 0, 0), u), l(g(0, 1, 0), g(1, 1, 0), u), v), l(l(g(0, 0, 1), g(1, 0, 1), u), l(g(0, 1, 1), g(1, 1, 1), u), v), w); }; };
  const w1 = worley(4), w2 = worley(8), w3 = worley(16), v1 = value(4), v2 = value(8), v3 = value(16);
  for (let k = 0, o = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++, o += 4) {
    const x = i / N, y = j / N, z = k / N, a = w1(x, y, z), b = w2(x, y, z), c = w3(x, y, z), v = v1(x, y, z) * 0.55 + v2(x, y, z) * 0.3 + v3(x, y, z) * 0.15;
    d[o] = 255 * Math.min(1, 0.55 * v + 0.45 * (a * 0.65 + b * 0.35)); d[o + 1] = 255 * Math.min(1, b * 0.6 + c * 0.4); d[o + 2] = 255 * v; d[o + 3] = 255;
  }
  const t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

// Panorama : u = azimut, v = racine de l'élévation / 90°. Renvoie la texture (RVB : lumière diffusée, A : transparence).
export async function bakeClouds(renderer, { cover, sunDir, sunColor, zenith, horizon, w = 4096, h = 1024 }) {
  const rt = new THREE.RenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  rt.texture.wrapS = THREE.RepeatWrapping;
  if (cover < 0.02) return rt.texture;
  const vol = texture3D(volume()), S = uniform(sunDir), L = uniform(sunColor), Z = uniform(zenith), H = uniform(horizon), C = uniform(cover), H0 = 1700, TH = 1500, STEPS = 90;
  const dens = (p, fine) => {
    const y = clamp(p.y.sub(H0).div(TH), 0, 1), q = p.add(vec3(3100, 0, 900));
    const field = smoothstep(float(0.72).sub(C.mul(0.62)), float(0.92).sub(C.mul(0.35)), vol.sample(vec3(q.x, float(700), q.z).div(26000)).level(0).b);
    const prof = smoothstep(0, 0.09, y).mul(smoothstep(1, 0.25, y.div(field.mul(0.9).add(0.12)).min(1)));
    let d = vol.sample(q.div(5200)).level(0).r.sub(float(0.66).sub(field.mul(0.26))).mul(prof).mul(3.6);
    if (fine) d = d.sub(vol.sample(q.div(1150).add(vec3(0.3))).level(0).g.mul(0.3)).sub(vol.sample(q.div(370)).level(0).g.mul(0.13));
    return max(d.mul(field), 0);
  };
  const m = new NodeMaterial();
  m.fragmentNode = Fn(() => {
    const az = uv().x.mul(Math.PI * 2), el = pow(uv().y, 2).mul(Math.PI / 2).max(0.012), dir = vec3(sin(az).mul(cos(el)), sin(el), cos(az).mul(cos(el))).toVar(), out = vec4(0, 0, 0, 1).toVar();
    const R = 6371e3, reach = (a) => { const b = dir.y.mul(R); return b.mul(b).add(2 * R * a + a * a).sqrt().sub(b); };        // couche courbe : l'horizon reste fini
    const t0 = reach(H0), ds = reach(H0 + TH).sub(t0).div(STEPS).min(170).toVar(), t = t0.add(ds.mul(fract(sin(dot(uv(), vec2(127.1, 311.7).mul(97))).mul(43758.5)))).toVar(), c = dot(dir, S);
    const hg = (g) => float(1 - g * g).div(pow(float(1 + g * g).sub(c.mul(2 * g)), 1.5)), phase = hg(0.72).mul(0.32).add(hg(-0.2).mul(0.5)).add(0.25);
    Loop(STEPS, () => {
      const alt = dir.y.mul(t).add(t.mul(t).mul(1 / (2 * R))), p = vec3(dir.x.mul(t), alt, dir.z.mul(t)).toVar(), d = dens(p, true).toVar();
      If(d.greaterThan(0.004), () => {
        const sd = float(0).toVar();
        for (let k = 1; k <= 5; k++) sd.addAssign(dens(p.add(S.mul(28 * k * k)), k < 3).mul(28 * (2 * k - 1)));
        const y = clamp(p.y.sub(H0).div(TH), 0, 1), beer = exp(sd.mul(-0.03)).add(exp(sd.mul(-0.006)).mul(0.34)).add(exp(sd.mul(-0.0012)).mul(0.1)), powder = float(1).sub(exp(d.mul(-7)).mul(0.55));
        const src = L.mul(beer).mul(phase).mul(powder).mul(0.34).add(mix(H, Z, y.mul(0.7).add(0.3)).mul(mix(0.5, 1.15, y))), a = float(1).sub(exp(d.mul(ds).mul(-0.03)));
        out.rgb.addAssign(src.mul(a).mul(out.a)); out.a.mulAssign(float(1).sub(a));
      });
      t.addAssign(ds);
      If(out.a.lessThan(0.01), () => { Break(); });
    });
    return out;
  })();
  // par bandes : une seule passe aussi longue déclencherait le chien de garde de la carte graphique
  const quad = new QuadMesh(m), tiles = Math.max(1, Math.round(w / 256));
  rt.scissorTest = true;
  for (let i = 0; i < tiles; i++) {
    rt.scissor.set((i * w) / tiles, 0, w / tiles, h);
    renderer.autoClear = i === 0; renderer.setRenderTarget(rt); quad.render(renderer); renderer.setRenderTarget(null);
    await renderer.backend.device.queue.onSubmittedWorkDone();
  }
  renderer.autoClear = true; m.dispose();
  return rt.texture;
}
