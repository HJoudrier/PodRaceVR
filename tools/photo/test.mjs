// Essais du mode photoréaliste. Usage : node tools/photo/test.mjs [noms...] (assets, absent, manque, decor, course, photo, taille, normal)
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = path.resolve(import.meta.dirname, '../..'), DIR = path.join(ROOT, 'assets/photo');
const want = process.argv.slice(2), tests = {};

tests.assets = async () => {
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/photo/manifest.json'))), src = fs.readFileSync(path.join(DIR, 'SOURCES.md'), 'utf8');
  for (const n of [...Object.keys(man.surfaces), ...Object.keys(man.models)]) assert.match(src, new RegExp(`^\\| ${n} \\| \\[.*polyhaven\\.com/a/.*\\| CC0 \\|$`, 'm'), `${n} : source CC0 absente`);
  for (const n of Object.keys(man.surfaces)) for (const k of ['c', 'n', 's']) assert.ok(fs.statSync(path.join(DIR, `surfaces/${n}-${k}.webp`)).size > 1000, `${n}-${k}`);
  for (const [n, m] of Object.entries(man.models)) {
    const b = fs.readFileSync(path.join(DIR, `models/${n}.bin`)), head = JSON.parse(b.subarray(4, 4 + b.readUInt32LE(0)));
    for (const t of head.materials) for (const k of ['c', 'n', 's']) if (k === 'c' || t[k]) assert.ok(fs.existsSync(path.join(DIR, `models/${t.base}-${k}.webp`)), `${t.base}-${k}`);
    m.tris.forEach((max, l) => { const tri = head.groups.reduce((s, g) => s + g.lods[l].n / 3, 0); assert.ok(tri > 0 && tri <= max * 1.6, `${n} niveau ${l} : ${tri} triangles pour ${max}`); });
  }
  let total = 0; for (const f of fs.readdirSync(DIR, { recursive: true, withFileTypes: true })) if (f.isFile()) total += fs.statSync(path.join(f.parentPath, f.name)).size;
  assert.ok(total < 150e6, `${(total / 1e6).toFixed(0)} Mo`);
  return `${(total / 1e6).toFixed(0)} Mo`;
};

const QUICK = 'manuel&surf=128&modelTex=128&shadow=256&density=0.1&gi=0&ssr=0&dof=0&clouds=256', quick = async (o, f) => {
  const { open } = await import('./browser.mjs'), b = await open({ w: 320, h: 192, query: QUICK, ...o });
  try { return await f(b); } finally { await b.close(); }
};
const errorsOf = async (b) => [...b.log.filter((l) => l.startsWith('erreur')), ...(await b.page.evaluate(() => [...window.__photo.errors, ...window.__photo.gpuErrors]))];

// Sans WebGPU : message et lien vers le jeu normal
tests.absent = () => quick({ webgpu: false }, async (b) => {
  await b.page.waitForFunction(() => !document.getElementById('photo-unsupported').classList.contains('hidden'), null, { timeout: 10000 });
  assert.equal(await b.page.getAttribute('#photo-unsupported a', 'href'), 'index.html');
});
// Une surface et un modèle introuvables : la page démarre quand même. Puis carte graphique perdue : message.
tests.manque = () => quick({ missing: /surfaces\/sable-|models\/rocher1/ }, async (b) => {
  await b.ready(50);
  const f = await b.page.evaluate(() => window.__photo.failures); assert.ok(f.includes('sable') && f.includes('rocher1'), f.join());
  await b.page.evaluate(() => window.__photo.renderer.backend.device.destroy());
  await b.page.waitForFunction(() => !document.getElementById('photo-lost').classList.contains('hidden'), null, { timeout: 5000 });
});
// Placement du décor : identique à graine égale, jamais sur la piste
tests.decor = () => quick({}, async (b) => {
  await b.ready(50);
  const r = await b.page.evaluate(async () => {
    const { place, placeWalls, KINDS } = await import('./js/photo/scatter.js'), { env, track } = window.__photo.world, nn = { d: 0, i: -1 }, bad = []; let n = 0, same = true;
    for (let k = 0; k < KINDS.length; k++) { const l = place(env, k, 0.5); n += l.length; same &&= JSON.stringify(l) === JSON.stringify(place(env, k, 0.5)); for (const o of l) { env.grid.nearest(o.x, o.z, 200, nn); if (nn.i >= 0 && nn.d < track.width[nn.i] / 2 + 1) bad.push(KINDS[k].model); } }
    for (const l of placeWalls(env)) for (const o of l) { n++; env.grid.nearest(o.x, o.z, 200, nn); if (nn.d < track.width[nn.i] / 2 + 4) bad.push('paroi'); }
    return { n, same, bad: bad.length };
  });
  assert.ok(r.same, 'placement instable'); assert.equal(r.bad, 0, `${r.bad} objets sur la piste`); assert.ok(r.n > 2000, `${r.n} objets`);
  return `${r.n} objets`;
});
// Course complète en pilote automatique, puis pause et mode photo : course figée, bruit en baisse
tests.course = () => quick({}, async (b) => {
  await b.ready(50);
  const r = await b.page.evaluate(async () => { const P = window.__photo; P.settings.laps = 1; P.beginRace(); P.step(1 / 60); P.post.render(); P.sim(400); return { state: P.race.state, results: P.race.results().find((q) => q.isPlayer) }; });
  assert.equal(r.state, 'finished'); assert.ok(isFinite(r.results.time)); assert.deepEqual(await errorsOf(b), []);
  return `arrivée en ${r.results.time.toFixed(0)} s`;
});
tests.photo = () => quick({}, async (b) => {
  await b.ready(50);
  const r = await b.page.evaluate(async () => {
    const P = window.__photo, state = () => { const p = P.race.player, c = P.camera; return JSON.stringify([p.pos, p.speed, P.race.time, c.position, c.fov, c.projectionMatrix.elements]); };
    P.beginRace(); P.sim(8); P.step(1 / 60); P.pause(); const a = state(); P.openPhoto(); const M = P.photo.mode, gap = [];
    const read = async () => { const h = await P.renderer.readRenderTargetPixelsAsync(M.acc[0], 0, 0, 64, 64); return Float32Array.from(h, (v) => { const e = (v >> 10) & 31, m = v & 1023; return (e ? 2 ** (e - 15) * (1 + m / 1024) : m * 2 ** -24); }); };
    let last = null; for (const n of [4, 5, 23, 24]) { while (M.count < n) M.sample(); const q = await read(); if (n === 5 || n === 24) gap.push(q.reduce((s, v, i) => s + Math.abs(v - last[i]), 0) / q.length); last = q; }
    P.photo.close(); return { same: a === state(), gap, mode: P.mode, bad: last.some((v) => !isFinite(v)) };
  });
  assert.ok(r.same, 'la course ou la caméra a bougé'); assert.equal(r.mode, 'paused'); assert.ok(!r.bad); assert.ok(r.gap[1] < r.gap[0] * 0.5, `écart ${r.gap}`); assert.deepEqual(await errorsOf(b), []);
  return `écart entre échantillons ${r.gap.map((v) => v.toFixed(4)).join(' -> ')}`;
});
// Mode photo : touches repérées par leur place (Q d'un clavier français = KeyA), et fenêtre redimensionnée en cours d'accumulation
tests.photoCommandes = () => quick({}, async (b) => {
  await b.ready(50);
  const move = (code) => b.page.evaluate((c) => { const P = window.__photo, q = P.camera, a = q.position.clone(); dispatchEvent(new KeyboardEvent('keydown', { code: c })); P.photo.update(0.1); dispatchEvent(new KeyboardEvent('keyup', { code: c })); const d = q.position.clone().sub(a).applyQuaternion(q.quaternion.clone().invert()); return [d.x, d.y, d.z].map((v) => Math.sign(Math.round(v * 100)) + 0); }, code);
  await b.page.evaluate(() => { const P = window.__photo; P.beginRace(); P.sim(5); P.step(1 / 60); P.pause(); P.openPhoto(); });
  assert.deepEqual(await move('KeyW'), [0, 0, -1]); assert.deepEqual(await move('KeyA'), [-1, 0, 0]); assert.deepEqual(await move('KeyD'), [1, 0, 0]); assert.deepEqual(await move('KeyE'), [0, 1, 0]); assert.deepEqual(await move('KeyQ'), [0, -1, 0]);
  await b.page.setViewportSize({ width: 480, height: 270 }); await b.page.waitForTimeout(300);
  const r = await b.page.evaluate(() => { const P = window.__photo, M = P.photo.mode; P.photo.update(0); return { acc: [M.acc[0].width, M.acc[0].height], cv: [P.renderer.domElement.width, P.renderer.domElement.height] }; });
  assert.deepEqual(r.acc, r.cv); assert.deepEqual(await errorsOf(b), []);
});
// Carte graphique aux limites minimales de WebGPU (16 textures par shader, 8 tampons de sommets), tous effets actifs, niveau extrême
tests.limites = () => quick({ query: 'manuel&niveau=extreme&surf=128&modelTex=128&shadow=256&density=0.1&slices=1&steps=2&clouds=256', init: () => { const f = GPUAdapter.prototype.requestDevice; GPUAdapter.prototype.requestDevice = function (d = {}) { return f.call(this, { ...d, requiredLimits: {} }); }; } }, async (b) => {
  await b.ready(60);
  const n = await b.page.evaluate(async () => { const P = window.__photo; P.beginRace(); P.sim(6); for (let i = 0; i < 2; i++) { P.step(1 / 60); P.post.render(); } await P.renderer.backend.device.queue.onSubmittedWorkDone(); return P.renderer.backend.device.limits.maxSampledTexturesPerShaderStage; });
  assert.equal(n, 16); assert.deepEqual(await errorsOf(b), []);
});
// Fenêtre redimensionnée, réduite à presque rien puis très grande
tests.taille = () => quick({}, async (b) => {
  await b.ready(50);
  for (const [w, h] of [[640, 360], [2, 2], [1600, 900]]) { await b.page.setViewportSize({ width: w, height: h }); await b.page.evaluate(() => new Promise((r) => setTimeout(r, 200)).then(() => { window.__photo.step(0); window.__photo.post.render(); })); }
  assert.deepEqual(await errorsOf(b), []);
});
// Ce qui est dessiné dans le canevas affiché est bien l'image du jeu (les captures, elles, passent par une cible interne)
tests.ecran = () => quick({}, async (b) => {
  await b.ready(50);
  const r = await b.page.evaluate(async () => {
    const P = window.__photo, cv = P.renderer.domElement, mean = (d) => { const s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += (d[i + k] * 4) / d.length; return s; };
    const inner = mean((await P.shot(2)).px), blob = await new Promise((ok) => { P.step(0); P.post.render(); cv.toBlob(ok); }), g = new OffscreenCanvas(cv.width, cv.height).getContext('2d');
    g.drawImage(await createImageBitmap(blob), 0, 0); const d = g.getImageData(0, 0, cv.width, cv.height).data, half = d.length / 2;
    return { inner, seen: mean(d), top: mean(d.subarray(0, half)), low: mean(d.subarray(half)) };
  });
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(r.inner[k] - r.seen[k]) < 6, `interne ${r.inner} écran ${r.seen}`);
  assert.ok(r.top[2] > r.low[2] + 15, 'le ciel doit être en haut');
  return `moyenne ${r.seen.map((v) => v.toFixed(0))}`;
});
// Menu : trois niveaux, options du casque retirées, cadence adaptée quand la carte peine
tests.menu = () => quick({}, async (b) => {
  await b.ready(50);
  const r = await b.page.evaluate(() => ({ levels: [...document.querySelectorAll('#race-opts .seg')].map((s) => [...s.children].map((c) => c.textContent).join()).filter((t) => /Extrême/.test(t)), vr: !!document.getElementById('btn-vr'), text: document.getElementById('race-opts').textContent, back: document.getElementById('btn-photo-mode').getAttribute('href') }));
  assert.deepEqual(r.levels, ['Moyenne,Haute,Extrême']); assert.ok(!r.vr && !/VR|Tactile/.test(r.text)); assert.equal(r.back, 'index.html'); assert.deepEqual(await errorsOf(b), []);
});
// Dans le jeu normal, le lien reste caché sans WebGPU
tests.lien = async () => {
  const { open } = await import('./browser.mjs'), b = await open({ webgpu: false, w: 640, h: 360, file: 'index.html' });
  try { await b.page.waitForFunction(() => !document.getElementById('menu').classList.contains('hidden'), null, { timeout: 60000 }); assert.ok(await b.page.evaluate(() => document.getElementById('btn-photo-mode').classList.contains('hidden'))); } finally { await b.close(); }
};
// Le jeu normal ne charge rien de ce mode
tests.normal = () => {
  const seen = new Set(), walk = (f) => { if (seen.has(f) || !fs.existsSync(f)) return; seen.add(f); for (const m of fs.readFileSync(f, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) walk(path.resolve(path.dirname(f), m[1])); };
  walk(path.join(ROOT, 'js/main.js')); assert.ok(seen.size > 50); assert.deepEqual([...seen].filter((f) => /photo/.test(f)), []);
  return `${seen.size} modules`;
};

let failed = 0;
for (const [n, f] of Object.entries(tests)) {
  if (want.length && !want.includes(n)) continue;
  try { console.log(`ok    ${n}${' : ' + ((await f()) || '')}`); } catch (e) { failed++; console.log(`ÉCHEC ${n} : ${e.message}`); }
}
process.exit(failed ? 1 : 0);
