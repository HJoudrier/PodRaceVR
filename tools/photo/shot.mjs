// Captures du mode photoréaliste. Rendu logiciel : la durée ne dit rien de la fluidité sur une vraie carte.
//   node tools/photo/shot.mjs --out DIR [--at s,h[,lat,pitch,turn,fov];...] [--view menu|race|cockpit] [--t 12] [--frames 24]
//        [--show gi|ao|alb|ind|nrm|surf|ssr] [--query "niveau=moyenne"] [--w 960] [--h 540]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { open } from './browser.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const out = path.resolve(arg('out', 'shots')), frames = +arg('frames', 24), show = arg('show', null), W = +arg('w', 960), H = +arg('h', 540);
fs.mkdirSync(out, { recursive: true });

// PNG minimal (RVB)
function png(w, h, px) {
  const raw = Buffer.alloc((w * 3 + 1) * h), T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) raw[y * (w * 3 + 1) + 1 + x * 3 + c] = px[(y * w + x) * 4 + c];
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(d.length + 12); let c = 0xffffffff; for (const v of b) c = T[(c ^ v) & 255] ^ (c >>> 8); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE((c ^ 0xffffffff) >>> 0, d.length + 8); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const t0 = Date.now(), b = await open({ query: 'manuel&' + arg('query', ''), w: W, h: H });
let bad = 0;
try {
  await b.ready(+arg('wait', 50));
  console.log(`chargé en ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const view = arg('view', 'menu'), at = arg('at', '');
  if (view !== 'menu') await b.page.evaluate(({ view, t }) => { const P = window.__photo; P.settings.camera = view === 'cockpit' ? 'cockpit' : 'chase'; P.beginRace(); P.sim(t); }, { view, t: +arg('t', 12) });
  const cams = at ? at.split(';').map((s) => { const [a, h, lat, pitch, turn, fov] = s.split(',').map(Number); return { s: a, h, lat: lat || 0, pitch: pitch || undefined, turn: turn || 0, fov: fov || 60 }; }) : [null];
  for (const [i, c] of cams.entries()) {
    const r = await b.page.evaluate(async ({ c, frames, show }) => { const P = window.__photo; P.setCamera(c); const q = await P.shot(frames, show); let s = ''; for (let k = 0; k < q.px.length; k += 32768) s += String.fromCharCode(...q.px.subarray(k, k + 32768)); return { w: q.w, h: q.h, px: btoa(s), ms: q.ms, info: { ...P.renderer.info.render } }; }, { c, frames, show });
    const f = path.join(out, `${arg('name', view)}${at ? '-' + i : ''}${show ? '-' + show : ''}.png`); fs.writeFileSync(f, png(r.w, r.h, Buffer.from(r.px, 'base64')));
    console.log(f, `${r.info.drawCalls} appels, ${(r.info.triangles / 1e6).toFixed(2)} M triangles, ${((Date.now() - t0) / 1000).toFixed(0)} s (images : ${r.ms.slice(0, 3)}... ${r.ms.at(-1)} ms)`);
  }
  const e = await b.page.evaluate(() => [...window.__photo.errors, ...window.__photo.gpuErrors, ...window.__photo.failures]); bad += e.length;
} catch (e) { bad++; console.log(e.message); await b.page.screenshot({ path: path.join(out, 'echec.png') }).catch(() => {}); }
const seen = new Set(); for (const l of b.log) { const k = l.slice(0, 200); if (seen.has(k)) continue; seen.add(k); if (l.startsWith('erreur')) bad++; if (seen.size < 14) console.log(l); }
await b.close(); process.exit(bad ? 1 : 0);
