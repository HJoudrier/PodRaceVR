// Tests des sensations de jeu : tampon d'entrées, courbes, ressorts, caméra, VR, arrêt sur impact, tremplins,
// départ canon, suspension. Usage : node tools/feel/test.mjs
import { open } from './browser.mjs';
const { page, errors, close } = await open();
await page.evaluate(() => window.__pod.renderer.setAnimationLoop(null));
const res = await page.evaluate(async () => {
  const P = window.__pod, out = [];
  const ok = (name, cond, info = '') => out.push({ name, ok: !!cond, info: String(info) });
  const { InputBuffer } = await import('/js/feel/buffer.js');
  const { stick, trigger, spring, springTo, shakeNoise } = await import('/js/feel/curves.js');
  const { updateRaceCamera } = await import('/js/camera.js');
  const { Input } = await import('/js/input.js');
  const { haptics } = await import('/js/feel/haptics.js');
  const dt = 1 / 60, IN = { throttle: 1, brake: 0, steer: 0, boost: false, repair: false, cycle: false, reset: false };

  // --- tampon d'entrées
  let b = new InputBuffer(), n = 0;
  b.apply({ ...IN, boost: true }, dt); for (let i = 0; i < 60; i++) if (b.apply(IN, dt).boost) n++;
  ok('appui bref sur boost prolongé (env. 0,28 s)', n >= 14 && n <= 18, n + ' images');
  b = new InputBuffer(); b.apply({ ...IN, boost: true }, dt, false); for (let i = 0; i < 8; i++) b.apply(IN, dt, false);
  ok('boost demandé trop tôt : part dès que possible', b.apply(IN, dt, true).boost);
  b = new InputBuffer(); for (let i = 0; i < 30; i++) b.apply({ ...IN, repair: true }, dt);
  let o = b.apply({ ...IN, repair: true, boost: true }, dt);
  ok('le boost annule la réparation à la même image', o.boost && !o.repair);
  for (let i = 0; i < 40; i++) o = b.apply({ ...IN, repair: true }, dt);
  ok('la réparation reprend ensuite', o.repair && !o.boost);
  o = b.apply({ ...IN, repair: true, brake: 1 }, dt);
  ok('le frein annule la réparation', !o.repair);
  // --- courbes
  ok('zone morte, butée et symétrie du manche', stick(0.08) === 0 && stick(1) === 1 && stick(-0.5) === -stick(0.5) && stick(0.5) < 0.5);
  ok('gâchette', trigger(0.03) === 0 && trigger(0.97) === 1);
  const s = spring(0); let mx = 0; for (let i = 0; i < 400; i++) mx = Math.max(mx, springTo(s, 1, 12, 1, 0.05));
  ok('ressort critique stable à dt = 50 ms, sans dépassement', Math.abs(s.x - 1) < 1e-3 && mx < 1.001, mx);
  let dn = 0; for (let i = 1; i < 4000; i++) dn = Math.max(dn, Math.abs(shakeNoise(i * dt * 17, 1) - shakeNoise((i - 1) * dt * 17, 1)));
  ok('bruit des secousses continu', dn < 1.1, dn.toFixed(2));
  // --- clavier : temps pour braquer à 60 %
  const inp = new Input(); inp.keys.add('ArrowRight'); let t = 0; while (inp.poll(dt, null).steer < 0.6 && t < 1) t += dt;
  ok('clavier : 60 % de braquage en moins de 0,13 s', t < 0.13, t.toFixed(3) + ' s');

  // --- course
  P.settings.raiders = 'off'; P.settings.quality = 'basse';
  await P.selectTrack('kaldrun');
  const start = (press) => {
    window.__seed(3); P.beginRace(); const R = P.race;
    for (const r of R.racers) r.damage.breakdownRate = 0;
    for (let i = 0; i < 600 && R.state === 'countdown'; i++) R.update(dt, { ...IN, throttle: press !== null && R.countdown - 0.2 < press ? 1 : 0 });
    return R;
  };
  let R = start(0.3); const vC = R.player.vel.length();
  R = start(2.5); const vN = R.player.vel.length();
  R = start(null); R.update(dt, { ...IN, throttle: 0 }); for (let i = 0; i < 6; i++) R.update(dt, IN); const vL = R.player.speed;
  ok('départ canon : gaz juste avant le feu', vC > 20 && Math.abs(vN - 12) < 0.1, vC.toFixed(1) + ' contre ' + vN.toFixed(1));
  ok('départ canon : tolérance juste après le feu', vL > 20, vL.toFixed(1));

  // --- suspension et caméra sur un tour complet
  R = start(0.3);
  const p = R.player, cam = { yaw: p.yaw, fov: 72, y: 0 }, camera = P.camera.clone();
  P.scene.add(camera);
  const u = { uInner: {}, uOuter: {}, uStrength: {}, uColor: { value: { setRGB() {} } } };
  const ctx = { camera, cam, race: R, track: P.track, settings: { ...P.settings, shake: 1 }, camMode: 'chase', xr: false, vignette: { material: { uniforms: u } } };
  let low = 9, jerk = 0, off = 0, nan = false, bot = 0, frames = 0, shakes = 0, air = 0;
  const V = P.camera.position.clone(), prev = V.clone(), rel = V.clone(), q = P.track.query.bind(P.track), dir = V.clone(), d0 = V.clone();
  for (let i = 0; i < 60 * 70 && !p.finished && p.maxLapIndex < 1; i++) {
    R.update(dt, { ...IN, ...p.autopilotInput(P.track, 600, R), repair: false });
    updateRaceCamera(ctx, dt);
    if (p.destroyed) { prev.set(0, 0, 0); continue; }
    frames++;
    if (p.airborne) air++;
    if (!p.airborne) low = Math.min(low, p.pos.y - p.groundY);
    rel.copy(camera.position).sub(p.pos);
    if (prev.lengthSq() && R.shake < 0.05) jerk = Math.max(jerk, rel.distanceTo(prev));
    prev.copy(rel);
    camera.getWorldDirection(dir); d0.set(p.pos.x, p.pos.y, p.pos.z).sub(camera.position).normalize();
    off = Math.max(off, Math.acos(Math.min(1, dir.dot(d0))));
    if (![...camera.position.toArray(), camera.fov, camera.quaternion.x].every(Number.isFinite)) nan = true;
  }
  ok('caméra : aucune valeur invalide sur un tour', !nan && frames > 1500, frames + ' images, ' + air + ' en vol');
  ok('caméra : pas d\'à-coup hors choc (< 1,2 m par image)', jerk < 1.2, jerk.toFixed(2) + ' m');
  ok('caméra : le pod reste près du centre (< 20 degrés)', off < 0.35, (off * 57.3).toFixed(1) + ' degrés');
  ok('suspension : garde au sol toujours > 0,75 m', low > 0.75, low.toFixed(2) + ' m');
  // --- VR : la caméra n'est jamais touchée
  camera.position.set(1, 2, 3); camera.rotation.set(0.1, 0.2, 0.3); const f0 = camera.fov;
  R.shake = 1; R.kick = 1;
  updateRaceCamera({ ...ctx, xr: true }, dt);
  ok('VR : position, rotation et champ de vision intacts', camera.position.x === 1 && camera.position.y === 2 && camera.rotation.z === 0.3 && camera.fov === f0);
  // --- arrêt sur impact
  R.cockpitHud.vr = false; R.stopCd = 0; R.hitStop(0.2); ok('petit choc : pas d\'arrêt', R.stopT === 0);
  R.hitStop(1); R.update(dt, IN); const ts = R.timeScale; let back = 0; while (R.timeScale < 1 && back < 1) { R.update(dt, IN); back += dt; }
  ok('gros choc : ralenti bref', ts < 0.2 && back < 0.25, ts.toFixed(2) + ' puis retour en ' + back.toFixed(2) + ' s');
  R.stopCd = 0; R.cockpitHud.vr = true; R.hitStop(1); ok('jamais en VR', R.stopT <= 0); R.cockpitHud.vr = false;
  R.stopCd = 0; R.settings = { ...R.settings, shake: 0 }; R.hitStop(1); ok('jamais si les secousses sont coupées', R.stopT <= 0);
  // --- tremplin : vitesse minimale qui passe, avec et sans tolérance
  const J = P.track.jumps[0], T = P.track, minSpeed = (assist) => {
    for (let v = 15; v < 80; v += 1) {
      R = start(0.3); const pl = R.player; let fell = false, landed = false;
      const f = R.onFall.bind(R); R.onFall = (r, j) => { if (r === pl) fell = true; else f(r, j); };
      if (!assist) pl.saveJump = () => {};
      const s0 = J.lip * T.step - 90; pl.placeOnTrack(T, s0, 0); pl.distance = s0;
      for (let i = 0; i < 900 && !fell && !landed; i++) { const c = pl.speed; pl.vel.multiplyScalar(c > 1 ? v / c : 1); if (c <= 1) pl.vel.copy(pl.forward()).multiplyScalar(v); R.update(dt, { ...IN, throttle: 0 }); let d = pl.distance - J.land * T.step; landed = d > 10 && !pl.airborne; }
      if (landed && !fell) return v;
    }
    return 99;
  };
  const a = minSpeed(true), w = minSpeed(false);
  ok('tremplin : la tolérance abaisse un peu la vitesse minimale', a < w && w - a <= 12, `${a} m/s au lieu de ${w}`);
  ok('haptique : motifs joués sans périphérique, sans erreur', haptics.count > 0, haptics.count);
  return out;
});
let bad = 0;
for (const r of res) { if (!r.ok) bad++; console.log(r.ok ? 'ok ' : 'KO ', r.name, r.info && `(${r.info})`); }
await close();
if (errors.length) console.log('erreurs', [...new Set(errors)].slice(0, 5));
process.exit(bad || errors.length ? 1 : 0);
