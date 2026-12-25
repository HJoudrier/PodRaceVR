// Essai de la VR sans casque : faux WebXR, puis vérifie que les deux yeux reçoivent bien l'image et que rien ne part dans la page.
//   node tools/vr-test.mjs            palier vr (casque autonome)
//   node tools/vr-test.mjs haute      casque relié à un ordinateur
//   node tools/vr-test.mjs vr carriere  course de carrière en VR : circuit préparé, course, bilan réglé une fois, retour au garage
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const pw = (() => { for (const d of [import.meta.url, '/opt/node22/lib/node_modules/']) try { return createRequire(d)('playwright'); } catch (e) { /* suivant */ } throw new Error('Playwright introuvable'); })();
const ROOT = path.resolve(import.meta.dirname, '..'), tier = process.argv[2] || 'vr';
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.webp': 'image/webp' };
const fakeXR = () => {
  const L = {}; const st = window.__xr = { cv: 0, frames: 0 };
  let sess = null;
  const proj = [1,0,0,0, 0,1,0,0, 0,0,-1.0002,-1, 0,0,-0.2,0];
  const mk = (x) => { const m = [1,0,0,0,0,1,0,0,0,0,1,0,x,0,0,1]; return { matrix: new Float32Array(m), position: { x, y: 0, z: 0, w: 1 }, orientation: { x: 0, y: 0, z: 0, w: 1 }, inverse: { matrix: new Float32Array(m) } }; };
  window.XRWebGLLayer = class { constructor(s, gl, o) { st.gl = gl; st.opts = o; this.framebufferWidth = 640; this.framebufferHeight = 320; this.framebuffer = gl.createFramebuffer();
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 640, 320);
      const d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, 640, 320);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); st.fb = this.framebuffer; st.views = [0, 0]; }
    getViewport(v) { return { x: v.eye === 'left' ? 0 : 320, y: 0, width: 320, height: 320 }; } };
  class S extends EventTarget {
    constructor() { super(); this.renderState = { depthNear: 0.1, depthFar: 1000, baseLayer: null }; this.inputSources = []; this.enabledFeatures = ['local-floor', 'viewer', 'local']; this.environmentBlendMode = 'opaque'; this.supportedFrameRates = new Float32Array([72, 90]); this.frameRate = 72; }
    updateRenderState(o) { Object.assign(this.renderState, o); }
    async updateTargetFrameRate(f) { this.frameRate = f; }
    async requestReferenceSpace(t) { st.space = t; return { getOffsetReferenceSpace() { return this; }, addEventListener() {} }; }
    requestAnimationFrame(cb) { return window.requestAnimationFrame((t) => { if (this.ended) return; st.frames++;
      cb(t, { session: this, getViewerPose: () => ({ transform: mk(0), views: [{ eye: 'left', transform: mk(-0.03), projectionMatrix: new Float32Array(proj), requestViewportScale: (s) => { st.vs = s; } }, { eye: 'right', transform: mk(0.03), projectionMatrix: new Float32Array(proj), requestViewportScale() {} }] }) }); }); }
    cancelAnimationFrame(i) { window.cancelAnimationFrame(i); }
    async end() { if (this.ended) return; this.ended = true; this.dispatchEvent(new Event('end')); }
  }
  Object.defineProperty(navigator, 'xr', { value: { isSessionSupported: async () => true, requestSession: async () => (sess = new S()) }, configurable: true });
  WebGL2RenderingContext.prototype.makeXRCompatible = async () => {};
};

const srv = http.createServer((q, r) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1) || 'index.html');
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const career = process.argv.includes('carriere');
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 480, height: 270 } }), errors = [];
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await page.addInitScript((quality) => localStorage.setItem('hoverrush-settings-v1', JSON.stringify({ trackId: 'oumzara', quality })), tier === 'vr' ? 'auto' : tier);
await page.addInitScript(fakeXR);
await page.goto(`http://127.0.0.1:${srv.address().port}/${tier === 'vr' ? '?tier=vr' : ''}`);
await page.waitForFunction(() => window.__pod && __pod.mode === 'menu' && document.getElementById('loading').classList.contains('hidden'), null, { timeout: 120000 });
await page.evaluate(() => {
  const gl = __pod.renderer.getContext(), o = window.__draws = { casque: 0, page: 0, cartes: 0 }; let cur = null;
  const bf = gl.bindFramebuffer.bind(gl); gl.bindFramebuffer = (t, f) => { if (t !== gl.READ_FRAMEBUFFER) cur = f; bf(t, f); };
  for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) { const d = gl[n].bind(gl); gl[n] = (...a) => { o[cur === null ? 'page' : cur === __xr.fb ? 'casque' : 'cartes']++; d(...a); }; }
  document.getElementById('btn-vr').click();
});
await page.waitForFunction(() => __xr.frames > 4 && __pod.mode === 'race', null, { timeout: 120000 });
await page.evaluate(() => { Object.assign(__draws, { casque: 0, page: 0, cartes: 0 }); __xr.frames = 0; });
await page.waitForFunction(() => __xr.frames > 6, null, { timeout: 120000 });
const r = await page.evaluate(() => {
  const gl = __xr.gl, p = new Uint8Array(640 * 320 * 4), eye = [0, 0];
  gl.bindFramebuffer(gl.FRAMEBUFFER, __xr.fb); gl.readPixels(0, 0, 640, 320, gl.RGBA, gl.UNSIGNED_BYTE, p);
  for (let i = 0; i < 640 * 320; i++) eye[(i % 640) < 320 ? 0 : 1] += (p[i * 4] + p[i * 4 + 1] + p[i * 4 + 2]) / 3 / (320 * 320);
  return { palier: __pod.T.name, dessins: __draws, yeux: eye.map((v) => Math.round(v)) };
});
if (career) {
  // deuxième partie : la carrière, casque déjà détecté
  const c = await page.evaluate(async () => {
    const wait = async (f, ms = 90000) => { const end = performance.now() + ms; while (!f()) { if (performance.now() > end) throw new Error('attente : ' + f); await new Promise((r) => setTimeout(r, 100)); } };
    const P = __pod, key = (k) => document.querySelector(`#career [data-k="${k}"]`), out = {}, xr = () => P.renderer.xr.isPresenting;
    P.goMenu(); await wait(() => P.mode === 'menu' && !xr());
    document.querySelector('#menu [data-mode=carriere]').click(); key('create').click();
    key('race-ruxhal').click(); out.avant = key('go-vr').textContent; key('go-vr').click();
    await wait(() => P.track.def.id === 'ruxhal' && !document.getElementById('loading').offsetParent && key('go-vr') && !key('go-vr').disabled);
    out.apres = key('go-vr').textContent; key('go-vr').click();
    await wait(() => P.mode === 'race' && xr()); out.casque = !!P.race.career;
    P.sim(400, 'auto', 600); await wait(() => P.mode === 'results');
    const s = P.career.state; out.courses = s.stats.races; out.credits = s.credits;
    P.renderer.xr.getSession().end(); await wait(() => P.mode === 'menu' && !xr());
    out.garage = !document.getElementById('career').classList.contains('hidden'); out.fin = s.stats.races; out.creditsFin = s.credits;
    return out;
  });
  r.carriere = c;
  if (!(c.casque && c.garage && c.courses === 1 && c.fin === 1 && c.credits > 500 && c.creditsFin === c.credits)) errors.push('carrière en VR');
}
await browser.close(); srv.close();
const ok = r.dessins.casque > 0 && r.dessins.page === 0 && r.yeux.every((v) => v > 10) && !errors.length;
console.log(ok ? 'ok ' : 'ECHEC', JSON.stringify(r), errors.slice(0, 5).join(' | '));
process.exit(ok ? 0 : 1);
