// Mesure du mixage hors ligne : une vraie course (pilote automatique) est jouée dans un OfflineAudioContext,
// puis on mesure crête, niveau moyen (RMS), valeurs invalides et équilibre gauche / droite, bus par bus.
// Usage : node tools/feel/audio.mjs [--tracks oumzara,kaldrun] [--sec 14] [--wav DIR] [--basse] (palier « basse » : circuit reconstruit, très long sans carte graphique)
import fs from 'node:fs';
import path from 'node:path';
import { open, arg } from './browser.mjs';

const tracks = arg('tracks', 'oumzara').split(','), sec = +arg('sec', 14), wav = arg('wav', '');
const { page, errors, close } = await open();
await page.evaluate(() => window.__pod.renderer.setAnimationLoop(null));
let bad = 0;
const run = (o) => page.evaluate(async ({ id, sec, solo, quality, pcm, scene }) => {
  const P = window.__pod, { AudioSys } = await import('/js/audio.js'), { T, setTier } = await import('/js/gfx/tier.js');
  P.settings.quality = quality; P.settings.raiders = 'off';
  await P.selectTrack(id);
  setTier(quality);
  window.__seed(5);
  P.beginRace();
  P.sim(0.01, 'auto', 600);
  const race = P.race, p = race.player, SR = 48000;
  const ctx = new OfflineAudioContext(2, SR * sec, SR), sys = new AudioSys();
  const t0 = performance.now();
  sys.init(ctx);
  race.audio = sys;
  sys.setWorld(P.track, race);
  sys.startRace(race.racers.length - 1);
  for (let i = 0; i < 400 && !sys.music.layers; i++) await new Promise((r) => setTimeout(r, 25));
  // la musique est rendue avant le début : ses boucles démarrent à t = 0,08 s
  const setup = performance.now() - t0;
  if (solo) for (const k of Object.keys(sys.mixer.bus)) if (k !== solo) { sys.mixer.bus[k].disconnect(); }
  const listener = { pos: p.pos.clone(), fwd: p.forward().clone(), vel: p.vel };
  const dt = 1 / 30, log = [];
  const cpu = { t: 0, n: 0 };
  for (let k = 1; k * dt < sec - 0.05; k++) {
    ctx.suspend(k * dt).then(() => {
      const t = k * dt;
      if (scene) scene === 'panne' && t > 5 && (p.damage.health.engineL = 20);
      P.sim(dt * 0.99, 'auto', 600);
      if (Math.abs(t - 6) < dt / 2) { const s = race.player.pos.clone(); s.x += 40; sys.explosion(s); sys.hit(1, 'rock', -1); }
      if (Math.abs(t - 8) < dt / 2) { sys.alarm(); sys.hit(0.6, 'metal', 1); sys.boostOn(); }
      listener.pos.set(p.pos.x + Math.sin(p.yaw) * 15, p.pos.y + 4, p.pos.z + Math.cos(p.yaw) * 15);
      p.forward(listener.fwd);
      const a = performance.now();
      sys.update(dt + 0.001, listener, p, race.racers.filter((r) => !r.isPlayer), false);
      cpu.t += performance.now() - a; cpu.n++;
      ctx.resume();
    });
  }
  const r0 = performance.now();
  const out = await ctx.startRendering();
  const render = performance.now() - r0;
  const [L, R] = [out.getChannelData(0), out.getChannelData(1)];
  const stat = (a, b) => {
    let pk = 0, e = 0, el = 0, er = 0, nan = 0, clip = 0;
    for (let i = Math.floor(a * SR); i < b * SR; i++) {
      const l = L[i], r = R[i];
      if (!Number.isFinite(l + r)) { nan++; continue; }
      const m = Math.max(Math.abs(l), Math.abs(r)); pk = Math.max(pk, m); if (m >= 0.985) clip++;
      e += (l * l + r * r) / 2; el += l * l; er += r * r;
    }
    const n = (b - a) * SR, db = (x) => +(20 * Math.log10(Math.max(1e-6, x))).toFixed(1);
    return { crete: db(pk), rms: db(Math.sqrt(e / n)), gd: +(10 * Math.log10((el + 1e-9) / (er + 1e-9))).toFixed(1), nan, clip };
  };
  const res = { grille: stat(0.5, 4), course: stat(9, sec), choc: stat(5.9, 8.6), total: stat(0, sec), maj_ms: +(cpu.t / cpu.n).toFixed(3), prep_ms: Math.round(setup), rendu_x: +((sec * 1000) / render).toFixed(1) };
  if (pcm) { const s = new Int16Array(L.length * 2); for (let i = 0; i < L.length; i++) { s[2 * i] = L[i] * 32767; s[2 * i + 1] = R[i] * 32767; } let bin = ''; const u = new Uint8Array(s.buffer); for (let i = 0; i < u.length; i += 32768) bin += String.fromCharCode(...u.subarray(i, i + 32768)); res.pcm = btoa(bin); }
  return res;
}, { sec, solo: null, quality: 'haute', pcm: false, scene: null, ...o });

for (const id of tracks) {
  const cases = [['mix', {}], ...(process.argv.includes('--basse') ? [['mix basse', { quality: 'basse' }]] : []), ['moteur G abîmé', { scene: 'panne', solo: 'engine' }], ...['engine', 'air', 'sfx', 'ambience', 'music'].map((s) => ['seul ' + s, { solo: s }])];
  for (const [name, o] of cases) {
    const r = await run({ id, ...o, pcm: !!wav && name === 'mix' });
    if (r.pcm) {
      const d = Buffer.from(r.pcm, 'base64'), h = Buffer.alloc(44);
      h.write('RIFF', 0); h.writeUInt32LE(36 + d.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
      h.writeUInt32LE(48000, 24); h.writeUInt32LE(192000, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(d.length, 40);
      fs.mkdirSync(wav, { recursive: true });
      fs.writeFileSync(path.join(wav, id + '.wav'), Buffer.concat([h, d]));
      delete r.pcm;
    }
    if (r.total.nan || r.total.clip) bad++;
    console.log(id, name, JSON.stringify(r));
  }
}
await close();
if (errors.length) console.log('erreurs', [...new Set(errors)].slice(0, 6));
process.exit(bad || errors.length ? 1 : 0);
