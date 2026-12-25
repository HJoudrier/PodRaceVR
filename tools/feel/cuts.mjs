// Le son ne doit jamais se couper, et le régime moteur doit s'entendre. Banc sans le jeu (page vide, faux pilote,
// scénarios isolés, contexte hors ligne) : quelques secondes. Usage : node tools/feel/cuts.mjs [--wav DIR]
import fs from 'node:fs';
import path from 'node:path';
import { open, arg } from './browser.mjs';

const wav = arg('wav', '');
const { page, errors, close } = await open({ page: 'blank.html' });
const res = await page.evaluate(async (pcm) => {
  const { AudioSys } = await import('/js/audio.js'), { setTier } = await import('/js/gfx/tier.js');
  const SR = 48000, out = [], files = {};
  const ok = (name, cond, info = '') => out.push({ name, ok: !!cond, info: String(info) });
  const player = () => ({
    isPlayer: true, pos: { x: 0, y: 2, z: 0 }, vel: { x: 0, y: 0, z: -180 }, speed: 180, throttle: 1, brake: 0, leverL: 1, leverR: 1, boost: false, airborne: false,
    destroyed: false, draft: 0, groundY: 0, surface: 'sand', scraping: 0, hint: 0, place: 3,
    damage: { health: { engineL: 100, engineR: 100, steering: 100, hull: 100 }, fire: { engineL: false, engineR: false }, heat: 0, repairing: false },
  });
  const makeTrack = () => ({
    N: 100, def: { id: 'oumzara' }, theme: { wallStyle: 'rock' }, tunnel: new Array(100).fill(0).map((_, i) => +(i === 50)), wallH: new Array(100).fill(0).map((_, i) => (i === 25 ? 20 : 0)),
    deck: [], railed: false, query: (x, z, i, q = {}) => Object.assign(q, { index: i, wallH: 0, tunnel: 0, lateral: 0, width: 30 }),
  });
  // joue un scénario ; solo : un seul bus ; renvoie l'enveloppe (dB, fenêtres de 40 ms) et les mesures
  const run = async ({ tier = 'haute', script = null, solo = null, rivals = 5, sec = 7, keep = null } = {}) => {
    setTier(tier);
    const ctx = new OfflineAudioContext(2, SR * sec, SR), sys = new AudioSys();
    sys.musicVolume = 0;
    sys.init(ctx);
    const p = player(), track = makeTrack(), race = { player: p, racers: [p], state: 'race', laps: 3, displayLap: () => 1 };
    for (let k = 0; k < rivals; k++) race.racers.push({ ...player(), isPlayer: false, pos: { x: 14 + k * 9, y: 2, z: -30 * k }, hint: 0 });
    sys.setWorld(track, race);
    sys.startRace(rivals);
    if (sys.pool.queue) while (sys.pool.queue.length) sys.pool.warm();
    if (solo) for (const k of Object.keys(sys.mixer.bus)) if (k !== solo) sys.mixer.bus[k].disconnect();
    const L = { pos: { x: 0, y: 4, z: 15 }, fwd: { x: 0, y: 0, z: -1 }, vel: p.vel }, dt = 1 / 30, rpm = [];
    let slow = 0, js = 0;
    for (let k = 1; k * dt < sec - 0.1; k++) {
      ctx.suspend(k * dt).then(() => {
        if (script) script(k * dt, p, sys, track, k);
        const a = performance.now();
        sys.update(dt + 0.001, L, p, race.racers.slice(1), false);
        const ms = performance.now() - a;
        js += ms;
        if (k > 3) slow = Math.max(slow, ms);
        rpm.push(sys.engines[0].rpm);
        ctx.resume();
      });
    }
    const t0 = performance.now(), b = await ctx.startRendering(), load = (performance.now() - t0 - js) / sec / 10; // calcul audio seul, en % d'un coeur
    const l = b.getChannelData(0), r = b.getChannelData(1), W = SR * 0.04, env = [];
    let nan = 0, peak = 0;
    for (let i = 0; i + W <= l.length; i += W) {
      let s = 0;
      for (let j = i; j < i + W; j++) { if (!Number.isFinite(l[j] + r[j])) nan++; s += l[j] * l[j] + r[j] * r[j]; peak = Math.max(peak, Math.abs(l[j]), Math.abs(r[j])); }
      env.push(10 * Math.log10(s / W / 2 + 1e-12));
    }
    if (keep && pcm) { const s = new Int16Array(l.length * 2); for (let i = 0; i < l.length; i++) { s[2 * i] = l[i] * 32767; s[2 * i + 1] = r[i] * 32767; } const u = new Uint8Array(s.buffer); let bin = ''; for (let i = 0; i < u.length; i += 32768) bin += String.fromCharCode(...u.subarray(i, i + 32768)); files[keep] = btoa(bin); }
    const cut = (a, z) => env.slice(Math.round(a / 0.04), Math.round(z / 0.04)), med = (e) => [...e].sort((x, y) => x - y)[e.length >> 1];
    return { env, load, slow, nan, peak, rpm, l, cut, med, level: (a, z) => med(cut(a, z)), hole: (a, z, ref) => (ref ?? med(cut(a, z))) - Math.min(...cut(a, z)) };
  };
  // fréquence centrale (centre de gravité du spectre sous 4 kHz) : ce que l'oreille suit du régime
  const centre = (d, from, sec = 1) => {
    const N = 4096, c = new Float64Array(200); let num = 0, den = 0;
    for (let k = 1; k < 200; k++) { const w = (2 * Math.PI * k * 20) / SR; for (let s = 0; s < 4; s++) { let re = 0, im = 0; const o = Math.floor((from + (sec * s) / 4) * SR); for (let i = 0; i < N; i++) { const h = d[o + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); re += h * Math.cos(w * i); im += h * Math.sin(w * i); } c[k] += re * re + im * im; } num += c[k] * k * 20; den += c[k]; }
    return num / den;
  };
  const F = (x) => x.toFixed(1);

  // --- coupures (le coût d'abord : ensuite, les contextes déjà utilisés encore en mémoire faussent la mesure)
  const mix = await run({ keep: 'mix' }), load = Math.min(mix.load, (await run()).load, (await run()).load);
  // selon la charge de la machine : 3,8 à 5 % ; la version aux PannerNode mobiles : plus de 10 %
  ok('graphe audio léger (< 7 % d\'un cœur)', load < 7, F(load) + ' %');
  const base = await run({ solo: 'engine', rivals: 0, sec: 5 }), ref = base.level(2, 4.5);
  ok('moteur continu à vitesse stable (creux < 4 dB)', base.hole(2, 4.5) < 4, F(base.hole(2, 4.5)) + ' dB');
  const far = await run({ solo: 'engine', rivals: 0, sec: 6, script: (t, p, s, tr, k) => { if (k === 90) s.explosion({ x: 500, y: 2, z: 0 }); } });
  ok('explosion lointaine : le moteur ne faiblit pas (< 4 dB)', far.hole(3, 5) < 4, F(far.hole(3, 5)) + ' dB');
  const close1 = await run({ solo: 'engine', rivals: 0, sec: 6, script: (t, p, s, tr, k) => { if (k === 90) s.explosion({ x: 15, y: 2, z: 0 }); } });
  ok('explosion proche : le moteur reste présent (< 6 dB)', close1.hole(3, 5) < 6, F(close1.hole(3, 5)) + ' dB');
  const hits = await run({ solo: 'engine', rivals: 0, sec: 7, script: (t, p, s, tr, k) => { if (k % 20 === 0) { s.hit(1, 'rock', 1); s.laserHit(); s.alarm(); } } });
  ok('chocs et alarmes répétés : moteur continu (< 5 dB)', hits.hole(2, 6.5, ref) < 5, F(hits.hole(2, 6.5, ref)) + ' dB');
  const fire = await run({ solo: 'engine', rivals: 0, sec: 7, script: (t, p) => { p.damage.fire.engineL = p.damage.fire.engineR = true; p.damage.health.engineL = p.damage.health.engineR = 20; } });
  ok('moteurs en feu et abîmés : ils toussent sans se couper (< 8 dB)', fire.hole(2, 6.5) < 8, F(fire.hole(2, 6.5)) + ' dB');
  const fall = await run({ sec: 8, rivals: 0, script: (t, p) => { p.destroyed = t > 3 && t < 5.5; p.speed = p.destroyed ? 0 : 180; } });
  ok('chute ou destruction : jamais de silence (> -45 dB)', Math.min(...fall.cut(3, 7.5)) > -45, F(Math.min(...fall.cut(3, 7.5))) + ' dB');
  const zones = await run({ solo: 'engine', script: (t, p) => { p.hint = [0, 25, 50][Math.floor(t * 1.5) % 3]; } });
  ok('tunnel, canyon, plein air : aucun calcul long en course (< 8 ms)', zones.slow < 8, F(zones.slow) + ' ms');
  ok('aucune valeur invalide, crête < 0,98', [base, far, hits, fire, fall, zones, mix].every((r) => !r.nan && r.peak < 0.98), F(20 * Math.log10(Math.max(hits.peak, mix.peak, fire.peak))) + ' dB');

  // --- présence et régimes
  ok('moteur puissant (> -17 dB en moyenne)', ref > -17, F(ref) + ' dB');
  const all = mix.level(2, 6.5);
  ok('le moteur domine le mixage (à moins de 4 dB du total)', all - ref < 4, F(all - ref) + ' dB');
  const still = (p) => { p.speed = 0; p.vel.z = 0; };
  const rev = await run({ solo: 'engine', rivals: 0, sec: 8, keep: 'grille', script: (t, p) => { still(p); p.throttle = p.leverL = p.leverR = t > 3 && t < 5.5 ? 0.6 : 0; } });
  const cIdle = centre(rev.l, 1.8), cRev = centre(rev.l, 4.2);
  ok('ralenti puis coup de gaz sur la grille : le son monte nettement', cRev > cIdle * 1.5, `${cIdle.toFixed(0)} -> ${cRev.toFixed(0)} Hz, ${F(rev.level(4, 5.4) - rev.level(1.5, 2.8))} dB`);
  const lift = await run({ solo: 'engine', rivals: 0, sec: 7, keep: 'lacher', script: (t, p) => { if (t > 3) p.throttle = p.leverL = p.leverR = 0; } });
  ok('gaz coupés à pleine vitesse : le régime tombe', lift.rpm[lift.rpm.length - 1] < lift.rpm[80] * 0.8 && centre(lift.l, 5) < centre(lift.l, 1.8) * 0.85, `régime ${lift.rpm[80].toFixed(2)} -> ${lift.rpm.at(-1).toFixed(2)}, ${centre(lift.l, 1.8).toFixed(0)} -> ${centre(lift.l, 5).toFixed(0)} Hz`);
  const up = await run({ solo: 'engine', rivals: 0, sec: 12, keep: 'montee', script: (t, p) => { p.speed = 225 * (1 - Math.exp(-Math.max(0, t - 1) / 3.2)); } });
  // un passage : le régime perd plus de 0,06 depuis son dernier sommet, puis repart
  let drops = 0, top = 0, low = 0, falling = false;
  for (const v of up.rpm) {
    if (falling) { low = Math.min(low, v); if (v > low + 0.02) { falling = false; top = v; } } else { top = Math.max(top, v); if (v < top - 0.06) { drops++; falling = true; low = v; } }
  }
  ok('accélération : plusieurs étages de poussée audibles', drops >= 3, drops + ' passages');
  const boost = await run({ sec: 8, rivals: 0, keep: 'boost', script: (t, p, s) => { const b = t > 3 && t < 6; if (b && !p.boost) s.boostOn(); p.boost = b; } });
  ok('boost : gain net de puissance (> 2,5 dB)', boost.level(3.2, 5.8) - boost.level(1.5, 2.9) > 2.5, F(boost.level(3.2, 5.8) - boost.level(1.5, 2.9)) + ' dB');
  const over = async (name, fn, need, keep) => { const r = await run({ sec: 5, keep, script: (t, p, s, tr, k) => { if (k === 90) fn(s); } }), d = Math.max(...r.cut(3, 3.6)) - r.level(1.5, 2.9); ok(name, d > need, '+' + F(d) + ' dB'); };
  await over('collision violente : passe par-dessus les moteurs (> 4 dB)', (s) => s.hit(1, 'rock', 1), 4, 'choc-roche');
  await over('collision métallique (> 4 dB)', (s) => s.hit(1, 'metal', -1), 4, 'choc-metal');
  await over('choc entre glisseurs : celui de l\'adversaire ne masque pas le nôtre (> 6 dB)', (s) => { s.crash({ x: 60, y: 2, z: 0 }, 0.5, 'metal'); s.hit(1, 'metal', 1); }, 6);
  await over('explosion proche (> 5 dB)', (s) => s.explosion({ x: 15, y: 2, z: -10 }), 5, 'explosion');
  await over('jet de flammes proche (> 2 dB)', (s) => s.flameBurst({ x: 12, y: 2, z: -10 }), 2, 'flammes');

  // --- contexte audio suspendu par le système en pleine course (notification, changement de sortie)
  const live = new AudioSys(); live.musicVolume = 0; live.init();
  await live.ctx.resume();
  const p = player(), t = makeTrack(), race = { player: p, racers: [p], state: 'race', laps: 3, displayLap: () => 1 };
  live.setWorld(t, race); live.startRace(0);
  const L = { pos: { x: 0, y: 4, z: 15 }, fwd: { x: 0, y: 0, z: -1 }, vel: p.vel }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await live.ctx.suspend();
  for (let i = 0; i < 40 && live.ctx.state !== 'running'; i++) { live.update(0.034, L, p, [], false); await wait(34); }
  ok('contexte suspendu en course : relancé tout seul', live.ctx.state === 'running', live.ctx.state);
  await live.ctx.close();
  return { out, files };
}, !!wav);
if (wav) {
  fs.mkdirSync(wav, { recursive: true });
  for (const [k, v] of Object.entries(res.files)) {
    const d = Buffer.from(v, 'base64'), h = Buffer.alloc(44);
    h.write('RIFF', 0); h.writeUInt32LE(36 + d.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
    h.writeUInt32LE(48000, 24); h.writeUInt32LE(192000, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(d.length, 40);
    fs.writeFileSync(path.join(wav, k + '.wav'), Buffer.concat([h, d]));
  }
}
let bad = 0;
for (const r of res.out) { if (!r.ok) bad++; console.log(r.ok ? 'ok ' : 'KO ', r.name, r.info && `(${r.info})`); }
await close();
if (errors.length) console.log('erreurs', [...new Set(errors)].slice(0, 5));
process.exit(bad || errors.length ? 1 : 0);
