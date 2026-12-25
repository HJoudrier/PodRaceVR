// Planches de contrôle du lot VFX dans Chromium headless (rendu logiciel) : modèles, niveaux de détail, explosion, jets, tireurs.
// Usage : node tools/fx/gallery.mjs --out DIR [--what pods,lods,side,pilot,dash,boom,jets,raider,dust] [--quality haute] [--root DIR]
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const ROOT = path.resolve(arg('root', path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')));
const out = path.resolve(arg('out', 'shots')), quality = arg('quality', 'haute'), W = +arg('w', 1600), H = +arg('h', 1000), pick = arg('pod', 'comete');
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png' };
const srv = http.createServer((q, r) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)), f = p.endsWith(path.sep) ? p + 'index.html' : p;
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(r);
});
await new Promise((r) => srv.listen(0, r));
fs.mkdirSync(out, { recursive: true });
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errs = new Set();
page.on('pageerror', (e) => errs.add('pageerror ' + e.message + (e.stack || '').split('\n').slice(1, 4).join(' ')));
page.on('console', (m) => { if ((m.type() === 'error' || /THREE|WebGL|shader|absente/i.test(m.text())) && !/ReadPixels/.test(m.text())) errs.add(m.text().slice(0, 1800)); });
await page.goto(`http://localhost:${srv.address().port}/index.html`);
await page.waitForFunction(() => window.__pod && window.__pod.mode === 'menu', null, { timeout: 120000 });

await page.evaluate(async ({ quality, W, H, pick }) => {
  const THREE = await import('three'), { PODS } = await import('/js/config.js'), { buildPod, animatePod } = await import('/js/podModel.js');
  const { setTier } = await import('/js/gfx/tier.js'), { G } = await import('/js/gfx/shared.js'), { dynLights } = await import('/js/gfx/lights.js'), { Effects } = await import('/js/effects.js');
  window.__pod.renderer.setAnimationLoop(null);
  setTier(quality);
  document.body.innerHTML = ''; document.body.style.margin = 0;
  // moteur du jeu (ses blocs d'uniforms sont partagés par les matériaux) ; l'image rendue est recopiée dans un canevas 2D
  const R = window.__pod.renderer, view = document.createElement('canvas');
  view.width = W; view.height = H; view.style.cssText = 'position:fixed;inset:0'; document.body.appendChild(view);
  R.setRenderTarget(null); R.setPixelRatio(1); R.setSize(W, H);
  if (R.toneMapping === THREE.NoToneMapping) R.toneMapping = THREE.ACESFilmicToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
  // ciel de studio extérieur : dôme dégradé, soleil bas, sol sable
  const sun = new THREE.Vector3(-0.55, 0.62, 0.45).normalize();
  const dome = (disc) => new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { s: { value: sun } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 d; uniform vec3 s; void main(){ vec3 n = normalize(d); vec3 c = mix(vec3(0.80,0.72,0.62), vec3(0.16,0.30,0.62), smoothstep(0.0,0.6,n.y)); c = mix(vec3(0.42,0.29,0.18), c, smoothstep(-0.03,0.03,n.y)); c += vec3(1.0,0.8,0.5) * ${disc ? 'pow(max(0.0,dot(n,s)),24.0)*2.0' : 'pow(max(0.0,dot(n,s)),6.0)*0.5'}; gl_FragColor = vec4(c,1.0); #include <tonemapping_fragment>\n #include <colorspace_fragment>\n }`.replace(' #include <tone', '\n#include <tone') }));
  const env = new THREE.Scene(); env.add(dome(true));
  const pm = new THREE.PMREMGenerator(R), envTex = pm.fromScene(env, 0.02, 0.1, 1000).texture;
  // harmoniques sphériques de ce même ciel
  const sh = G.uSkySH.value; sh.forEach((v) => v.set(0, 0, 0));
  const N = 4000; for (let i = 0; i < N; i++) {
    const y = 1 - 2 * (i + 0.5) / N, a = i * 2.39996, r = Math.sqrt(1 - y * y), x = Math.cos(a) * r, z = Math.sin(a) * r, k = THREE.MathUtils.smoothstep(y, 0, 0.6);
    const c = y < 0 ? [0.42, 0.29, 0.18] : [0.80 + (0.16 - 0.80) * k, 0.72 + (0.30 - 0.72) * k, 0.62], w = 4 * Math.PI / N;
    const b = [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
    b.forEach((q, j) => { sh[j].x += c[0] * q * w; sh[j].y += c[1] * q * w; sh[j].z += c[2] * q * w; });
  }
  G.uSunDir.value.copy(sun); G.uSunColor.value.set(4.2, 3.5, 2.7);
  window.__gal = { shot(o) { return run(o); } };
  const st = (o) => ({ throttle: 0.8, steer: 0, boost: false, bank: 0, engineHealth: [1, 1], fire: [false, false], speedFactor: 0.7, hull: 1, ...o });
  const scene = () => {
    const s = new THREE.Scene(); s.environment = envTex; s.environmentIntensity = 1; s.add(dome(false));
    const l = new THREE.DirectionalLight(new THREE.Color(1, 0.84, 0.64), 4.2); l.position.copy(sun).multiplyScalar(60); l.castShadow = true; l.shadow.mapSize.set(4096, 4096);
    Object.assign(l.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 160 }); l.shadow.bias = -0.0004; l.shadow.normalBias = 0.03; s.add(l);
    const g = new THREE.Mesh(new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xb08a5c, roughness: 0.95 })); g.receiveShadow = true; s.add(g);
    return s;
  };
  const track = { theme: { ground: { base: 0xb98d5c }, shoulder: 0xc99a62, water: null }, waterLevel: null, query: (x, z, h, o) => { o = o || {}; o.y = 0; o.gap = false; o.i = 0; return o; } };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let time = 5;
  async function run(o) {
    const s = scene(), cam = new THREE.PerspectiveCamera(o.fov || 32, W / H, 0.05, 900), pods = [];
    cam.position.fromArray(o.cam); cam.lookAt(...o.at); s.add(cam);
    const fx = new Effects(s); fx.setTrack(track); fx.setQuality(quality === 'haute' ? 1 : quality === 'moyenne' ? 0.7 : 0.4);
    let build = null; const world = new THREE.Group(); s.add(world);
    for (const p of o.pods || []) {
      const look = p.look || PODS.find((q) => q.id === (p.id || pick)).look, pod = buildPod(look, { player: p.player });
      pod.root.position.set(...p.at); pod.root.rotation.y = p.yaw || 0; world.add(pod.root);
      if (p.lod !== undefined) { pod.lod.autoUpdate = false; pod.lod.levels.forEach((l, i) => { l.object.visible = i === p.lod; }); pod.lod._currentLevel = p.lod; }
      if (p.hands) pod.pilot.visible = false;
      pods.push([pod, st(p.st || {}), p]);
    }
    if (o.raider || o.jets) build = await o_extra(o, s, fx);
    const dt = 1 / 60, v0 = new THREE.Vector3();
    const step = (n) => { for (let i = 0; i < n; i++) { time += dt; G.uTime.value = time; if (o.run) { world.position.z += o.run * dt; for (const [pod] of pods) pod.root.position.z -= o.run * dt; } for (const [pod, t, p] of pods) { if (p.kill && time - t0 > p.kill && !t.destroyed) { t.destroyed = true; t.hull = 0; pod.root.visible = false; fx.explosion(pod.root.position.clone()); } animatePod(pod, t, time, dt); } if (o.each) new Function('fx', 'V', 'i', 't', o.each)(fx, THREE.Vector3, i, time - t0); if (build) build(dt, time - t0); fx.update(dt, cam.position, v0, 0, false, 0); dynLights.update(cam, dt); } };
    let t0 = time;
    step(2); R.render(s, cam); await wait(900); t0 = time;
    step(o.steps ?? 40);
    R.info.autoReset = true; R.render(s, cam); view.getContext('2d').drawImage(R.domElement, 0, 0);
    const res = { calls: R.info.render.calls, tris: R.info.render.triangles };
    if (o.count) res.pods = pods.map(([pod, , p]) => { const l = []; pod.root.traverseVisible((m) => { if (m.isMesh) l.push(Math.round(m.geometry.index.count / 3 * (m.geometry.instanceCount > 0 && isFinite(m.geometry.instanceCount) ? m.geometry.instanceCount : 1))); }); return (p.id || pick) + ':' + l.join('+'); });
    const all = []; s.traverse((m) => { if (m.geometry) all.push(m.geometry); }); all.forEach((g) => g.dispose());
    return res;
  }
  async function o_extra(o, s, fx) {
    const audio = new Proxy({}, { get: () => () => {} });
    if (o.jets) {
      const { Hazards } = await import('/js/hazards.js');
      const t = { ...track, N: 3, px: [0, 0, 0], py: [0, 0, 0], pz: [0, 11, 24], rx: [1, 1, 1], rz: [0, 0, 0], width: [24, 24, 24], flameZones: ['fire', 'toxic', 'plasma'].map((color, i) => ({ color, i0: i, n: 0, count: 1, kind: o.jets })) };
      const Hz = new Hazards(s, t, fx, audio);
      Hz.build(); Hz.jets.forEach((j) => { j.offset = 0; j.period = 4; });
      return (dt) => Hz.update(dt, { racers: [], player: { pos: new THREE.Vector3() } }, new THREE.Vector3());
    }
    const { Raiders } = await import('/js/raiders.js'), { THEMES } = await import('/js/tracks/common.js').catch(() => ({}));
    void THEMES;
    const look = window.__pod.race?.track?.theme?.raiders || { robe: 0x8a6a44, sash: 0xa8321c, head: 0xcbb48c };
    const t = { ...track, theme: { ...track.theme, raiders: look }, N: 1, step: 1, wallH: [0] };
    const Rd = new Raiders(s, t, fx, audio); Rd.list = [];
    for (const [x, z, yaw] of [[-4, 0, 0.5], [3, 1, -0.4]]) Rd.list.push({ pos: new THREE.Vector3(x, 0.6, z), yaw, base: yaw, cd: 99, muzzle: new THREE.Vector3(), gi: [0.35, 0.3, 0.26, 1], d: 0, slot: -1, aim: [0, 0, -10, -0.2], act: [-10, 1, 1, -10] });
    Rd.build(); Rd.configure({ active: true, rate: 1 }, { raiderCooldown: 1, raiderSpread: 0 });
    const tgt = { pos: new THREE.Vector3(10, 1, -60), vel: new THREE.Vector3(), groundY: 0, isPlayer: true, destroyed: false, collisionCircles: () => [] };
    let shot = false;
    return (dt, tt) => { Rd.update(dt, { racers: [], player: { pos: new THREE.Vector3() }, state: 'race' }); if (tt > 0.5 && !shot) { shot = true; Rd.cover(Rd.list[0], 0); Rd.fire(Rd.list[0], tgt); } };
  }
}, { quality, W, H, pick });

const IDS = ['comete', 'scarabee', 'renard', 'lame', 'leviathan', 'mirage', 'mammouth', 'sirocco'];
const { newCar, computeBuild } = await import('../../js/career/garage.js').catch(async () => { await import('../bake/hooks.mjs'); return import('../../js/career/garage.js?2'); });
const custom = (shape, k, paint = {}) => { const car = newCar(); Object.assign(car.paint, paint); return computeBuild({ ...car, shape, kits: { engine: k, cockpit: k, hull: k } }).look; };
const S = {
  pods: { cam: [-24, 15, -40], at: [0, 0.5, 2], fov: 30, count: 1, pods: IDS.map((id, i) => ({ id, at: [(i % 4 - 1.5) * -12, 1.7, i < 4 ? -8 : 13], yaw: 0 })) },
  rear: { cam: [20, 12, 40], at: [0, 0.5, 2], fov: 30, pods: IDS.map((id, i) => ({ id, at: [(i % 4 - 1.5) * -12, 1.7, i < 4 ? -8 : 13], yaw: 0 })) },
  lods: { cam: [-22, 11, -26], at: [0, 1, 0], fov: 32, count: 1, pods: [{ player: true, at: [11, 1.7, 0] }, { player: false, lod: 0, at: [0, 1.7, 0] }, { player: false, lod: 1, at: [-10, 1.7, 0] }] },
  side: { cam: [-9, 3.6, -14], at: [0.3, 1.5, -4], fov: 34, pods: [{ at: [0, 1.7, 0] }] },
  engine: { cam: [-6.5, 3.2, -14.5], at: [-1.9, 1.8, -7.4], fov: 26, pods: [{ at: [0, 1.7, 0] }] },
  nozzle: { run: 90, cam: [-6.0, 3.6, 1.0], at: [-1.6, 1.7, -5.6], fov: 30, pods: [{ at: [0, 1.7, 0], st: { boost: true, throttle: 1 } }] },
  pilot: { run: 90, cam: [-2.4, 3.1, 1.6], at: [0.05, 2.3, 4.3], fov: 32, pods: [{ at: [0, 1.7, 0], st: { steer: 0.6, bank: 0.3 } }] },
  dash: { cam: [0, 2.52, 4.15], at: [0, 1.9, 1.0], fov: 74, pods: [{ at: [0, 1.7, 0], player: true, hands: 1 }] },
  // carrière : même glisseur allégé, standard, renforcé ; puis pièces mélangées
  poids: { cam: [-15, 8, -21], at: [0.5, 1.2, 0], fov: 38, pods: [-1, 0, 1].map((k, i) => ({ at: [(1 - i) * 8.6, 1.7, 0], look: custom({ engine: 'comete', fin: 'comete', cockpit: 'capsule' }, k) })) },
  mix: { cam: [-15, 8, -21], at: [0.5, 1.2, 0], fov: 38, pods: [['lame', 'mirage', 'wedge', 0, 0x1f6fd8, 0xf2f2f2], ['leviathan', 'renard', 'tub', 1, 0x2c2c30, 0xe0b23c], ['renard', 'lame', 'wedge', -1, 0xd8262a, 0xf0e6d2]].map(([e, f, c, k, a, b], i) => ({ at: [(1 - i) * 8.6, 1.7, 0], look: custom({ engine: e, fin: f, cockpit: c }, k, { c1: a, c2: b }) })) },
  boom1: { cam: [-16, 6, -22], at: [0, 3, 0], fov: 40, steps: 22, pods: [{ at: [0, 1.7, 0], kill: 0.1 }] },
  boom2: { cam: [-16, 6, -22], at: [0, 3, 0], fov: 40, steps: 55, pods: [{ at: [0, 1.7, 0], kill: 0.1 }] },
  boom3: { cam: [-16, 6, -22], at: [0, 3, 0], fov: 40, steps: 170, pods: [{ at: [0, 1.7, 0], kill: 0.1 }] },
  jets: { cam: [-9, 6, -17], at: [1, 1.5, 6], fov: 52, steps: 215, jets: 'side' },
  geysers: { cam: [-9, 6, -22], at: [1, 6, 6], fov: 60, steps: 215, jets: 'geyser' },
  raider: { cam: [-5, 5.6, -10], at: [-1, 3.2, 0], fov: 44, steps: 32, raider: 1 },
  dust: { cam: [-14, 6, -20], at: [0, 2, 8], fov: 44, steps: 90, each: 'const v = new V(0,0,-60); const p = new V((Math.random()-0.5)*5, 0.3, 20 - (i % 90) * 0.0 ); fx.dust(p, v, 1); if (i % 2) fx.smoke(new V(-8,2,6), new V(0,0,-20), 0.9); if (i % 3 === 0) fx.fire(new V(8,2,2), new V(0,0,-6)); if (i % 30 === 0) fx.sparks(new V(0,1.5,-6), null, 30, 25); if (i === 60) fx.impactDust(new V(-3,0.2,-8));' },
};
for (const w of arg('what', 'pods,lods,side').split(',')) {
  const info = await page.evaluate((o) => window.__gal.shot(o), S[w]);
  const file = path.join(out, `g-${w}-${quality}.png`);
  await page.screenshot({ path: file, timeout: 120000 });
  console.log(JSON.stringify({ w, ...info, file }));
}
if (errs.size) console.log([...errs].slice(0, 6).join('\n---\n'));
await browser.close(); srv.close();
process.exit(errs.size ? 1 : 0);
