// Petit serveur de fichiers + Chromium headless, partagés par les tests du lot « sensations ».
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.wasm': 'application/wasm' };

// hasard déterministe : réamorçable depuis la page avec window.__seed(n)
const SEED = () => {
  let a = 7;
  window.__seed = (n) => { a = n | 0; };
  Math.random = () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
};

export async function open({ root = ROOT, page: file = 'index.html', w = 640, h = 360, query = '' } = {}) {
  const srv = http.createServer((q, r) => {
    const p = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (p.endsWith('blank.html')) { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<!doctype html><title>test</title>'); }
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(p).pipe(r);
  });
  await new Promise((r) => srv.listen(0, r));
  const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text().slice(0, 800)); });
  await page.addInitScript(SEED);
  await page.goto(`http://localhost:${srv.address().port}/${file}${query}`);
  if (file === 'index.html') await page.waitForFunction(() => window.__pod && window.__pod.mode === 'menu', null, { timeout: 240000 });
  return { page, errors, close: async () => { await browser.close(); srv.close(); } };
}
