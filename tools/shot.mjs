// Captures et mesures du jeu dans Chromium headless (rendu logiciel : les FPS n'ont pas de sens, seuls
// les appels de rendu, les triangles, les textures et l'image comptent).
// Usage : node tools/shot.mjs --out DIR [--tracks a,b] [--quality basse|moyenne|haute|ultra] [--view race|cockpit|menu]
//         [--t 12] [--w 1280] [--h 720] [--port 8123] [--query "x=1"]
//         [--tier vr]                   palier imposé (équivaut à ?tier=vr : rendu du casque, à l'écran)
//         [--at 300[,h[,lat[,pitch]]]]  caméra fixe à 300 m du départ, à h mètres (5) au-dessus de la piste
//         [--free x,y,z,yaw,pitch[,fov]] caméra libre (radians)
//         [--nohud]                     image seule, sans interface
//         [--frames 6]                  images rendues avant la capture (TAA, adaptation de l'œil)
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const out = path.resolve(arg('out', 'shots'));
const tracks = arg('tracks', 'oumzara').split(',');
const quality = arg('quality', 'haute'), view = arg('view', 'race'), t = +arg('t', 12);
const nums = (n) => { const v = arg(n, null); return v === null ? null : v.split(',').map(Number); };
const at = nums('at'), free = nums('free'), nohud = process.argv.includes('--nohud'), frames = +arg('frames', 6), tier = arg('tier', '');
const cam = free ? { x: free[0], y: free[1], z: free[2], yaw: free[3] || 0, pitch: free[4] || 0, fov: free[5] } : at ? { s: at[0], h: at[1], lat: at[2], pitch: at[3] } : null;
const W = +arg('w', 1280), H = +arg('h', 720), query = [arg('query', ''), tier && 'tier=' + tier].filter(Boolean).join('&');
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const srv = http.createServer((q, r) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  const f = p.endsWith(path.sep) ? p + 'index.html' : p;
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(r);
});
await new Promise((r) => srv.listen(+arg('port', 0), r));
const base = `http://localhost:${srv.address().port}/index.html${query ? '?' + query : ''}`;
fs.mkdirSync(out, { recursive: true });
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
for (const id of tracks) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => { if (/ReadPixels/.test(m.text())) return; if (m.type() === 'error' || /THREE|WebGL|shader/i.test(m.text()) && m.type() === 'warning') errs.push(m.text().slice(0, 1500)); });
  page.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) errs.push(r.status() + ' ' + r.url()); });
  // hasard déterministe : deux captures du même code sont comparables
  await page.addInitScript(() => { let a = 7; Math.random = () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; });
  // circuit et qualité réglés avant le chargement : un seul circuit construit, au bon palier
  await page.addInitScript(({ k, v }) => localStorage.setItem(k, JSON.stringify(v)), { k: 'hoverrush-settings-v1', v: { trackId: id, quality, camera: view === 'cockpit' ? 'cockpit' : 'chase', dynRes: false } });
  await page.goto(base);
  await page.waitForFunction(() => window.__pod && window.__pod.mode === 'menu', null, { timeout: 240000 });
  await page.evaluate(({ quality, id, view }) => {
    const s = window.__pod.settings; s.quality = quality; s.camera = view === 'cockpit' ? 'cockpit' : 'chase';
    s.dynRes = false; // résolution fixe : le rendu logiciel ferait tomber le régulateur au minimum
    return window.__pod.selectTrack(id);
  }, { quality, id, view });
  const info = await page.evaluate(async ({ view, t, cam, nohud, frames }) => {
    const P = window.__pod, R = P.renderer;
    if (view !== 'menu') { P.beginRace(); P.sim(t, 'auto', 600); }
    if (nohud) document.head.insertAdjacentHTML('beforeend', '<style>body > :not(canvas) { display: none !important; }</style>');
    if (cam) P.setCamera(cam);
    const wait = (n) => new Promise((r) => { const f = () => (n-- <= 0 ? r() : requestAnimationFrame(f)); f(); });
    await wait(frames);
    R.info.autoReset = false; R.info.reset();
    await wait(1);
    R.info.reset(); await wait(1);
    const o = { calls: R.info.render.calls, tris: R.info.render.triangles, tex: R.info.memory.textures, geo: R.info.memory.geometries, programs: R.info.programs.length };
    R.info.autoReset = true;
    return o;
  }, { view, t, cam, nohud, frames });
  const file = path.join(out, `${id}-${view}-${tier || quality}${at ? '-s' + at[0] : free ? '-libre' : ''}.png`);
  await page.screenshot({ path: file, timeout: 120000 });
  const uniq = [...new Set(errs)];
  if (uniq.length) failed++;
  console.log(JSON.stringify({ id, view, quality: tier || quality, ...info, file, errors: uniq.slice(0, 6) }));
  await page.close();
}
await browser.close(); srv.close();
process.exit(failed ? 1 : 0);
