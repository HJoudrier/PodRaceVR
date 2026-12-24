// Banc d'essai du décor seul (sans le jeu) : temps de construction, appels et triangles du lot GEO, captures en
// n'importe quel point d'un circuit. Rendu logiciel : aucune notion d'images par seconde ici.
// Usage : node tools/geo/view.mjs --out DIR [--tracks a,b] [--quality haute] [--at 0,0.3] [--h 5] [--lat 0] [--yaw 0]
//         [--pitch 0] [--fov 72] [--w 1280] [--hpx 720] [--bench 1] [--prop type] [--root DIR] [--pvs 0 : sans visibilité précalculée] [--prof 1 : profil CPU de la construction]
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
const out = path.resolve(arg('out', 'shots'));
const o = {
  quality: arg('quality', 'haute'), at: arg('at', '0.02').split(',').map(Number), h: +arg('h', 5), lat: +arg('lat', 0),
  yaw: +arg('yaw', 0), pitch: +arg('pitch', 0), fov: +arg('fov', 72), bench: +arg('bench', 0), prop: arg('prop', null), xr: arg('quality', '') === 'vr', pvs: +arg('pvs', 1), mat: fs.existsSync(path.join(ROOT, 'js/gfx/materials/index.js')), exposure: +arg('exposure', 0.8),
};
const W = +arg('w', 1280), H = +arg('hpx', 720);
const MIME = { '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const PAGE = `<!doctype html><body style="margin:0;background:#000"><script type="importmap">
{ "imports": { "three": "/lib/three.module.min.js", "three/addons/": "/lib/" } }</script></body>`;
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (u === '/') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(PAGE); }
  const f = path.join(ROOT, u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(r);
});
await new Promise((r) => srv.listen(0, r));
fs.mkdirSync(out, { recursive: true });
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
for (const id of arg('tracks', 'oumzara').split(',')) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message + (e.stack || '').slice(0, 400)));
  page.on('console', (m) => { if (/ReadPixels/.test(m.text())) return; if (m.type() === 'error' || (m.type() === 'warning' && /THREE|WebGL|shader/i.test(m.text()))) errs.push(m.text().slice(0, 1500)); });
  await page.goto(`http://localhost:${srv.address().port}/`);
  const cdp = arg('prof', null) && await page.context().newCDPSession(page);
  if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
  const info = await page.evaluate(async ({ id, o }) => {
    const THREE = await import('three');
    const { T, setTier } = await import('/js/gfx/tier.js');
    const { G } = await import('/js/gfx/shared.js');
    const { getTrackDef } = await import('/js/tracks/index.js');
    const { Track } = await import('/js/track.js');
    const { Environment } = await import('/js/environment.js');
    const { bake } = await import('/js/gfx/bake.js');
    setTier(o.xr ? 'moyenne' : o.quality, { xr: o.xr });
    await bake.load(id);
    const R = new THREE.WebGLRenderer({ antialias: T.msaa > 0, preserveDrawingBuffer: true });
    R.setSize(innerWidth, innerHeight);
    document.body.appendChild(R.domElement);
    // textures et tone mapping, si le lot matériaux est présent
    const M = o.mat && await import('/js/gfx/materials/index.js');
    if (M) { M.preloadTextures(R); R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = o.exposure; }
    window.__tex = M;
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(o.fov, innerWidth / innerHeight, 0.15, 7000);
    scene.add(cam);
    const def = getTrackDef(id);
    if (o.prop) { // vitrine : un seul type de décor, le long de la ligne de départ
      def.theme = { ...def.theme, props: [] };
    }
    const track = new Track(def);
    scene.add(track.build());
    const times = [];
    let env, longest = 0;
    for (let k = 0; k <= o.bench; k++) {
      if (env) env.dispose();
      const t0 = performance.now();
      env = new Environment(scene, track, { density: T.density });
      if (k === 0 && env.steps) { let a = t0; for (const it = env.steps(); !it.next().done;) { const b = performance.now(); longest = Math.max(longest, Math.round(b - a)); a = b; } } else env.build();
      times.push(Math.round(performance.now() - t0));
    }
    if (o.pvs && env.visibility) env.visibility.step(0, 0, 1e9); else env.visibility = null;
    window.__v = { THREE, R, scene, cam, env, track, T, G };
    if (o.prop) {
      const { showcase } = await import('/js/world/scatter.js');
      showcase(env, o.prop);
    }
    return { build: times, longest, len: Math.round(track.length) };
  }, { id, o });
  if (cdp) { // temps cumulé (ms) par fonction du projet
    const { profile } = await cdp.send('Profiler.stop'), nodes = new Map(profile.nodes.map((n) => [n.id, n])), self = new Map(), tot = new Map();
    profile.samples.forEach((s, k) => self.set(s, (self.get(s) || 0) + profile.timeDeltas[k] / 1000));
    const walk = (n, stack) => {
      const f = n.callFrame, key = f.functionName + ' ' + path.basename(f.url) + ':' + (f.lineNumber + 1);
      let t = self.get(n.id) || 0; const st = new Set(stack).add(key);
      for (const c of n.children || []) t += walk(nodes.get(c), st);
      if (!stack.has(key)) tot.set(key, (tot.get(key) || 0) + t);
      return t;
    };
    walk(profile.nodes[0], new Set());
    for (const [k, v] of [...tot].filter(([k, v]) => v > 6 && /\.js/.test(k) && !/three\.module/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log(v.toFixed(0).padStart(6), k);
  }
  await page.evaluate(async () => { const { R, scene, cam, env } = window.__v;
    // comme le jeu : l'atlas d'ombres doit exister avant le premier rendu, le matériau y lit un échantillonneur à comparaison
    const { dynShadows } = await import('/js/gfx/shadows.js').catch(() => ({}));
    if (dynShadows) { dynShadows.update(R, cam, []); if (dynShadows.rt) R.initRenderTarget(dynShadows.rt); }
    env.update(cam, 0.016, 360, false); R.render(scene, cam); if (window.__tex) { await new Promise((f) => setTimeout(f, 300)); await window.__tex.texturesReady(); } });
  const shots = [];
  for (const at of o.at) {
    const r = await page.evaluate(async ({ at, o }) => {
      const { R, scene, cam, env, track, G } = window.__v;
      const s = track.sample(at * track.length, o.lat);
      cam.position.set(s.x, s.y + o.h, s.z);
      cam.rotation.set(o.pitch, Math.atan2(-s.tx, -s.tz) + o.yaw, 0, 'YXZ');
      cam.updateMatrixWorld(true);
      R.info.autoReset = false;
      let info, updates = 0;
      for (let k = 0; k < 3; k++) { G.uTime.value += 0.4; env.update(cam, 0.016, 360, false); R.render(scene, cam); await new Promise((f) => requestAnimationFrame(f)); }
      const t0 = performance.now();
      for (let k = 0; k < 60; k++) { cam.position.x += k % 2 ? 2.5 : -2.5; cam.updateMatrixWorld(true); env.update(cam, 0.016, 360, false); updates++; }
      const upd = (performance.now() - t0) / updates;
      const count = () => { R.info.reset(); R.render(scene, cam); return [R.info.render.calls, R.info.render.triangles]; };
      const vis = track.group.visible; track.group.visible = false;
      const geo = count();
      const detail = {};
      const kids = env.group.children.map((c) => [c, c.visible]);
      const all = kids.filter(([c, v]) => v);
      for (const [c] of all) c.visible = false;
      for (const [c] of all) { c.visible = true; const [a, b] = count(); if (a) { const d = detail[c.name || c.type] || (detail[c.name || c.type] = [0, 0]); d[0] += a; d[1] += b; } c.visible = false; }
      for (const [c] of all) c.visible = true;
      track.group.visible = vis;
      const tot = count();
      return { at, total: tot, geo, updMs: +upd.toFixed(3), detail, programs: R.info.programs.length };
    }, { at, o });
    const file = path.join(out, `${id}-${o.prop ? o.prop + '-' : ''}${at}-${o.quality}.png`);
    await page.screenshot({ path: file, timeout: 120000 });
    shots.push({ ...r, file });
  }
  const uniq = [...new Set(errs)];
  if (uniq.length) failed++;
  console.log(JSON.stringify({ id, quality: o.quality, ...info, shots, errors: uniq.slice(0, 6) }));
  await page.close();
}
await browser.close(); srv.close();
process.exit(failed ? 1 : 0);
