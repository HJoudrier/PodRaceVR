// Navigateur WebGPU des essais : serveur local et Chromium piloté par un moteur Vulkan logiciel (lavapipe) quand il n'y a pas de carte graphique.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../..');
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.webp': 'image/webp' };
const req = (n) => { try { return createRequire(import.meta.url)(n); } catch { return createRequire('/opt/node22/lib/node_modules/')(n); } };

// missing : motif d'adresses auxquelles le serveur répond 404 (essai de ressource absente)
export async function open({ webgpu = true, query = '', w = 960, h = 540, missing = null, init = null, file = 'photo.html' } = {}) {
  const srv = http.createServer((q, r) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || (missing && missing.test(p)) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  await new Promise((r) => srv.listen(0, r));
  const icd = process.env.PHOTO_ICD || '/opt/lavapipe/lvp_icd.json', env = { ...process.env, ...(fs.existsSync(icd) ? { VK_ICD_FILENAMES: icd, VK_DRIVER_FILES: icd } : {}) };
  const browser = await req('playwright').chromium.launch({ env, args: webgpu ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--disable-vulkan-surface', '--use-angle=vulkan', '--ignore-gpu-blocklist'] : ['--disable-features=WebGPU', '--disable-gpu'] });
  const page = await browser.newPage({ viewport: { width: w, height: h } }), log = [];
  page.on('pageerror', (e) => log.push('erreur ' + e.stack)); page.on('crash', () => log.push('erreur PLANTAGE'));
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push(`${m.type() === 'error' ? 'erreur' : 'alerte'} ${m.text().slice(0, 2500)}`); });
  // hasard déterministe : deux captures du même code sont comparables
  await page.addInitScript(() => { let a = 7; Math.random = () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; });
  if (init) await page.addInitScript(init);
  await page.goto(`http://localhost:${srv.address().port}/${file}?${query}`);
  // attend le jeu ; s'arrête à la première erreur de la page au lieu d'attendre la fin du délai
  const ready = (sec) => page.waitForFunction(() => (window.__photo && window.__photo.ready) || (document.getElementById('error') && !document.getElementById('error').classList.contains('hidden')) || window.__dead, null, { timeout: sec * 1000 }).then(() => page.evaluate(() => { if (!window.__photo) throw new Error('la page ne démarre pas'); }));
  page.on('pageerror', () => page.evaluate(() => { window.__dead = true; }).catch(() => {}));
  return { page, log, browser, ready, async close() { await browser.close(); srv.close(); } };
}
