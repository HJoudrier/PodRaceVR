// Tests des circuits spatiaux : géométrie, adhérence, chutes, sauts, tour complet.
//   node tools/spatial/test.mjs [--tracks a,b]
import { open, arg } from '../feel/browser.mjs';
const { page, errors, close } = await open();
await page.evaluate(() => window.__pod.renderer.setAnimationLoop(null));
const res = await page.evaluate(async (only) => {
  const P = window.__pod, out = [], { SPATIAL } = await import('/js/tracks/spatial.js');
  const ok = (name, cond, info = '') => out.push({ name, ok: !!cond, info: String(info) });
  const IN = { throttle: 1, brake: 0, steer: 0 }, OFF = { throttle: 0, brake: 0, steer: 0 }, frame = 1 / 60;
  let falls = 0;
  const start = () => { P.beginRace(); P.sim(4.2, 'auto'); const R = P.race; R.player.damage.triggerBreakdown = () => {}; falls = 0; const f = R.onFall.bind(R); R.onFall = (r, J) => { if (r.isPlayer) falls++; f(r, J); }; return R; };
  // déplace les adversaires au loin et pose le joueur
  const put = (R, s, lat, v) => { const p = R.player, t = P.track; for (const r of R.racers) if (!r.isPlayer) { r.placeOnTrack(t, t.wrapS(s + t.length / 2), 0, 0); } p.placeOnTrack(t, s, lat, v); return p; };
  const mid = (t, f) => { let a = 0; while (!f(a)) a++; let b = a; while (f(b % t.N) && b < a + t.N) b++; return ((a + b) / 2) % t.N; };

  for (const d of SPATIAL.filter((x) => !only || only.includes(x.id))) {
    await P.selectTrack(d.id);
    const t = P.track, id = d.id + ' : ';
    // --- géométrie
    let bad = 0, kink = 0;
    for (let i = 0; i < t.N; i++) {
      const j = (i + 1) % t.N, dt = t.Tx[i] * t.Ux[i] + t.Ty[i] * t.Uy[i] + t.Tz[i] * t.Uz[i];
      if (!(Math.abs(dt) < 1e-3) || !Number.isFinite(t.px[i] + t.curl[i] + t.width[i])) bad++;
      kink = Math.max(kink, 1 - (t.Ux[i] * t.Ux[j] + t.Uy[i] * t.Uy[j] + t.Uz[i] * t.Uz[j]));
    }
    ok(id + 'repères orthogonaux et finis', bad === 0, bad);
    ok(id + 'la surface tourne sans cassure', kink < 0.02, kink.toFixed(4));
    // --- un tour complet du pilote automatique : seul (aucune chute permise), puis dans le peloton (un accrochage peut en causer une)
    const lap = (R) => { let time = 0; const p0 = R.player.distance; while (R.player.distance - p0 < t.length && time < 90) { P.sim(1, 'auto'); time++; } return time; };
    let R = start(); const all = R.racers; R.racers = [R.player]; let time = lap(R); R.racers = all;
    ok(id + 'un tour seul, sans chute', time < 80 && falls === 0 && Number.isFinite(R.player.pos.x + R.player.vF), time + ' s, ' + falls + ' chute(s)');
    R = start(); time = lap(R);
    ok(id + 'un tour dans le peloton, une chute au plus', time < 80 && falls <= 1 && Number.isFinite(R.player.pos.x + R.player.vF), time + ' s, ' + falls + ' chute(s)');
    ok(id + 'les adversaires avancent', R.racers.every((r) => r.isPlayer || r.destroyed || r.distance > t.length * 0.6));

    if (d.id === 'nerevoss') {
      const c = mid(t, (i) => t.closed[i] > 0), s = c * t.step, top = t.width[Math.floor(c)] / 2;
      R = start(); let p = put(R, s, top, 150); P.sim(0.4, IN);
      ok(id + 'à pleine vitesse, on tient au plafond', !p.tumble && p.up.y < -0.5, p.up.y.toFixed(2));
      p = put(R, s, top, 18); let fell = false, land = false;
      for (let k = 0; k < 240; k++) { P.sim(frame, OFF); if (p.tumble) fell = true; else if (fell) { land = true; break; } }
      ok(id + 'trop lent au plafond : on se décroche et on retombe au fond', fell && land && p.up.y > 0.3, p.up.y.toFixed(2));
      ok(id + 'la chute relance le glisseur, sans réapparition', p.vF >= 30 && falls === 0, p.vF.toFixed(0));
      p = put(R, s, 0, 150); let turn = 0, last = p.lateral, sides = new Set();
      for (let k = 0; k < 420 && t.closed[p.hint] > 0; k++) { P.sim(frame, { ...IN, steer: Math.abs(p.psi) < 0.45 ? 1 : 0 }); turn += t.wrapLat(p.lateral - last, t.wrapAt(p.hint)); last = p.lateral; sides.add(Math.round(p.up.y)); }
      ok(id + 'on peut faire le tour complet du tube', Math.abs(turn) > top * 2, (Math.abs(turn) / (top * 2)).toFixed(2) + ' tour');
    }
    if (d.id === 'ossuaria') {
      const s = mid(t, (i) => t.closed[i] < 0) * t.step, w = t.width[Math.floor(s / t.step)];
      R = start(); let p = put(R, s, w * 0.5, 150); P.sim(0.5, IN);
      ok(id + 'à pleine vitesse, on roule sous la colonne', falls === 0 && p.up.y < 0, p.up.y.toFixed(2));
      p = put(R, s, w * 0.5, 15); P.sim(3, OFF);
      ok(id + 'trop lent dessous : chute puis remise en piste', falls === 1, falls);
      const a = p.distance; P.sim(12, 'auto'); ok(id + 'la course reprend après la chute', p.distance - a > 500 && falls === 1, Math.round(p.distance - a) + ' m');
    }
    if (d.id === 'orbea') {
      let far = 0, flip = -1; const h = t.N / 2;
      for (let i = 0; i < h; i += 20) { const j = Math.floor(i + h) % t.N; far = Math.max(far, Math.hypot(t.px[i] - t.px[j], t.py[i] - t.py[j], t.pz[i] - t.pz[j])); flip = Math.max(flip, t.Ux[i] * t.Ux[j] + t.Uy[i] * t.Uy[j] + t.Uz[i] * t.Uz[j]); }
      ok(id + 'un demi-tour plus loin : même ruban, autre face', far < 12 && flip < -0.95, far.toFixed(1) + ' m, ' + flip.toFixed(3));
      R = start(); const p = put(R, (h + 40) * t.step, 0, 5); P.sim(4, OFF); ok(id + 'le ruban est magnétique : aucun décrochage à l\'arrêt', falls === 0 && !p.tumble);
    }
    for (const [k, J] of t.jumps.entries()) {
      R = start(); let p = put(R, (J.lip - 25) * t.step, 0, J.vref * 1.15); P.sim((J.gapN * t.step) / J.vref + 1, IN);
      ok(id + `saut ${k + 1} : franchi avec de l'élan`, falls === 0, Math.round(J.gapN * t.step) + ' m');
      p = put(R, (J.lip - 6) * t.step, 0, 22); P.sim(8, OFF);
      ok(id + `saut ${k + 1} : trop lent, on tombe`, falls === 1, falls);
      const a = p.distance; P.sim(14, 'auto'); ok(id + `saut ${k + 1} : relancé avec assez d'élan`, falls === 1 && p.distance - a > 500, Math.round(p.distance - a) + ' m, ' + falls);
    }
  }
  return out;
}, arg('tracks', '') ? arg('tracks', '').split(',') : null).catch((e) => { errors.push(e.stack.slice(0, 900)); return []; });
let bad = 0;
for (const r of res) { if (!r.ok) bad++; console.log((r.ok ? 'ok  ' : 'KO  ') + r.name + (r.info ? ` (${r.info})` : '')); }
for (const e of errors) console.log('ERREUR ' + e);
await close();
process.exit(bad || errors.length || !res.length ? 1 : 0);
