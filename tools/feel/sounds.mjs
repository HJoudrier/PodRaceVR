// Contrôle des sons un par un, sans jouer : bruitages (toutes les prises), boucles de moteur et de flammes, ambiances,
// réponses impulsionnelles et couches de musique. Vérifie : pas de NaN, crête < 1, début et fin sans clic, énergie
// présente, et que le worker rend exactement la même chose. Affiche crête, RMS et fréquence moyenne (passages à zéro).
import { open } from './browser.mjs';
// (la crête des réponses impulsionnelles est sans importance : le convolueur les normalise)
const { page, errors, close } = await open({ page: 'blank.html' });
const r = await page.evaluate(async () => {
  const bank = await import('/js/feel/audio/bank.js'), dsp = await import('/js/feel/audio/dsp.js'), { ZONES } = await import('/js/feel/audio/zones.js'), mu = await import('/js/feel/audio/music.js');
  const st = (d, sr, loop) => {
    let pk = 0, e = 0, nan = 0, z = 0, step = 0;
    for (let i = 0; i < d.length; i++) { if (!Number.isFinite(d[i])) nan++; pk = Math.max(pk, Math.abs(d[i])); e += d[i] * d[i]; if (i && d[i] * d[i - 1] < 0) z++; if (i) step = Math.max(step, Math.abs(d[i] - d[i - 1])); }
    const db = (x) => +(20 * Math.log10(Math.max(1e-6, x))).toFixed(1);
    const o = { crete: db(pk), rms: db(Math.sqrt(e / d.length)), hz: Math.round((z * sr) / 2 / d.length), nan };
    // raccord : un saut de boucle ne doit pas dépasser les variations normales du signal
    o.clic = loop ? Math.abs(d[0] - d[d.length - 1]) > step * 1.05 : Math.abs(d[0]) > 0.25 || Math.abs(d[d.length - 1]) > 0.02;
    return o;
  };
  const out = {}, ms = {};
  const all = (label, keys, loop) => { const t = performance.now(); for (const k of keys) { const { ch, sr } = bank.renderKey(k); out[k] = st(ch[0], sr, loop); } ms[label] = Math.round(performance.now() - t); };
  all('bruitages', bank.sfxKeys(), false);
  all('boucles', bank.loopKeys(), true);
  all('ambiances', Object.keys(dsp.AMBIENCES).map((k) => `amb:${k}:9`), true);
  all('lieux', Object.keys(ZONES).map((k) => `ir:${k}:48000:0`), false);
  // le worker du jeu : même résultat, rendu sans bloquer
  const ctx = new OfflineAudioContext(1, 48000, 48000), B = new bank.Bank(ctx, false), key = 'loop:eng2', t0 = performance.now();
  const viaWorker = await new Promise((ok) => { B.when(key, ok); setTimeout(() => ok(null), 15000); });
  const ref = bank.renderKey(key).ch[0], got = viaWorker && viaWorker.getChannelData(0);
  const worker = !!got && got.length === ref.length && got.every((v, i) => v === ref[i]);
  ms.worker = Math.round(performance.now() - t0);
  const t3 = performance.now(), m = new mu.Music(ctx, ctx.destination);
  await m.load('oumzara');
  for (const k in m.layers) out['musique ' + k] = st(m.layers[k].src.buffer.getChannelData(0), m.layers[k].src.buffer.sampleRate, true);
  ms.musique = Math.round(performance.now() - t3);
  return { out, ms, worker };
});
let bad = 0;
for (const [k, v] of Object.entries(r.out)) { const ko = v.nan || v.clic || (v.crete > 0.1 && !k.startsWith('ir')) || v.rms < -60; if (ko) bad++; console.log(k.padEnd(20), JSON.stringify(v), ko ? '<-- À REVOIR' : ''); }
console.log('worker identique au rendu direct', r.worker);
if (!r.worker) bad++;
console.log('préparation (ms)', JSON.stringify(r.ms));
await close();
if (errors.length) console.log(errors);
process.exit(bad || errors.length ? 1 : 0);
