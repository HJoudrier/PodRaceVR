// Contrôle des sons un par un, sans jouer : bruitages, boucles d'ambiance, réponses impulsionnelles et couches
// de musique. Vérifie : pas de NaN, crête < 1, début et fin sans clic, énergie présente. Affiche crête, RMS et
// fréquence moyenne (centre de gravité estimé par passages à zéro).
import { open } from './browser.mjs';
// (la crête des réponses impulsionnelles est sans importance : le convolueur les normalise)
const { page, errors, close } = await open();
await page.evaluate(() => window.__pod.renderer.setAnimationLoop(null));
const r = await page.evaluate(async () => {
  const sfx = await import('/js/feel/audio/sfx.js'), dsp = await import('/js/feel/audio/dsp.js'), ac = await import('/js/feel/audio/acoustics.js'), mu = await import('/js/feel/audio/music.js');
  const st = (d, sr, loop) => {
    let pk = 0, e = 0, nan = 0, z = 0, step = 0;
    for (let i = 0; i < d.length; i++) { if (!Number.isFinite(d[i])) nan++; pk = Math.max(pk, Math.abs(d[i])); e += d[i] * d[i]; if (i && d[i] * d[i - 1] < 0) z++; if (i) step = Math.max(step, Math.abs(d[i] - d[i - 1])); }
    const db = (x) => +(20 * Math.log10(Math.max(1e-6, x))).toFixed(1);
    const o = { crete: db(pk), rms: db(Math.sqrt(e / d.length)), hz: Math.round((z * sr) / 2 / d.length), nan };
    // raccord : un saut de boucle ne doit pas dépasser les variations normales du signal
    o.clic = loop ? Math.abs(d[0] - d[d.length - 1]) > step * 1.05 : Math.abs(d[0]) > 0.25 || Math.abs(d[d.length - 1]) > 0.02;
    return o;
  };
  const out = {};
  const t0 = performance.now();
  for (const k of Object.keys(sfx.SFX)) out['sfx ' + k] = st(sfx.renderSfx(k), sfx.SFX_RATE);
  const t1 = performance.now();
  for (const k of Object.keys(dsp.AMBIENCES)) out['ambiance ' + k] = st(dsp.ambienceLoop(22050, 9, k, 40), 22050, true);
  const t2 = performance.now();
  for (const k of Object.keys(ac.ZONES)) out['lieu ' + k] = st(dsp.impulse(48000, ac.ZONES[k], 9)[0], 48000);
  const t3 = performance.now();
  out['grain'] = st(dsp.grainLoop(32000, 2.4, 21), 32000, true);
  const ctx = new OfflineAudioContext(1, 48000, 48000), m = new mu.Music(ctx, ctx.destination);
  await m.load('oumzara');
  for (const k in m.layers) out['musique ' + k] = st(m.layers[k].src.buffer.getChannelData(0), m.layers[k].src.buffer.sampleRate, true);
  return { out, ms: { sfx: t1 - t0, ambiances: t2 - t1, lieux: t3 - t2, musique: performance.now() - t3 } };
});
let bad = 0;
for (const [k, v] of Object.entries(r.out)) { const ko = v.nan || v.clic || (v.crete > 0.1 && !k.startsWith('lieu')) || v.rms < -60; if (ko) bad++; console.log(k.padEnd(20), JSON.stringify(v), ko ? '<-- À REVOIR' : ''); }
console.log('préparation (ms)', JSON.stringify(r.ms));
await close();
if (errors.length) console.log(errors);
process.exit(bad || errors.length ? 1 : 0);
