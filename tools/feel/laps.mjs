// Temps au tour en simulation accélérée (sans rendu, hasard déterministe) : pilote automatique du joueur et IA.
// Sert à vérifier qu'un changement de physique ne change pas l'équilibre.
// Usage : node tools/feel/laps.mjs [--root DIR] [--tracks a,b] [--laps 2] [--seeds 2] [--pod comete] [--full 1]
//   --solo 1 : joueur seul en piste (temps purs : ni adversaires, ni dégâts) ;
//   --full 1 : course normale avec pannes et pillards ; par défaut pannes et pillards coupés (mesure pure).
import path from 'node:path';
import { open, arg, ROOT } from './browser.mjs';

const root = path.resolve(arg('root', ROOT));
const tracks = arg('tracks', 'oumzara,kaldrun,nexahl,marlowai').split(',');
const o = { laps: +arg('laps', 2), seeds: +arg('seeds', 2), pod: arg('pod', 'comete'), full: arg('full', '0') === '1', solo: arg('solo', '0') === '1' };
const { page, errors, close } = await open({ root });
await page.evaluate(() => window.__pod.renderer.setAnimationLoop(null));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
for (const id of tracks) {
  const t0 = Date.now();
  await page.evaluate(({ id, o }) => {
    const s = window.__pod.settings;
    s.quality = 'basse'; s.laps = o.laps; s.podId = o.pod; s.opponents = 5; s.raiders = o.full ? 'normaux' : 'off';
    return window.__pod.selectTrack(id);
  }, { id, o });
  const runs = [];
  for (let k = 0; k < o.seeds; k++) {
    runs.push(await page.evaluate(({ k, o }) => {
      const P = window.__pod;
      window.__seed(1000 + k * 77);
      P.beginRace();
      const R = P.race;
      if (!o.full) for (const r of R.racers) r.damage.breakdownRate = 0;
      if (o.solo) for (const r of R.racers.splice(0)) { if (r.isPlayer) R.racers.push(r); else { r.model.root.removeFromParent(); r.model.shadow.removeFromParent(); } }
      if (o.solo) R.player.damage.applyHit = R.player.damage.triggerBreakdown = () => {};
      let falls = 0, hits = 0;
      const f0 = R.onFall.bind(R), i0 = R.onImpact.bind(R);
      R.onFall = (r, J) => { if (r.isPlayer) falls++; f0(r, J); };
      R.onImpact = (r, ...a) => { if (r.isPlayer) hits++; i0(r, ...a); };
      P.sim(600, 'auto', 600);
      // les IA qui n'ont pas fini : on laisse la course continuer
      for (let j = 0; j < 60 * 120 && R.racers.some((r) => !r.finished); j++) R.update(1 / 60, { throttle: 0, brake: 0, steer: 0, boost: false, repair: false });
      const p = R.player;
      const bad = R.racers.some((r) => ![r.pos.x, r.pos.y, r.pos.z, r.yaw, r.speed].every(isFinite));
      return {
        me: p.lapTimes, ai: R.racers.filter((r) => !r.isPlayer).map((r) => r.finishTime),
        place: p.finished ? R.finishOrder.indexOf(p) + 1 : 0, falls, hits, bad,
      };
    }, { k, o }));
  }
  const me = runs.flatMap((r) => r.me), ai = runs.flatMap((r) => r.ai);
  console.log(JSON.stringify({
    id, joueur: +mean(me).toFixed(2), tours: o.solo ? me.map((v) => v.toFixed(2)).join(' ') : undefined, ia: ai.length ? +(mean(ai.filter(isFinite)) / o.laps).toFixed(2) : null, iaFinies: `${ai.filter(isFinite).length}/${ai.length}`,
    places: runs.map((r) => r.place).join(','), chutes: runs.reduce((s, r) => s + r.falls, 0), chocs: runs.reduce((s, r) => s + r.hits, 0),
    nan: runs.some((r) => r.bad), ms: Date.now() - t0,
  }));
}
await close();
if (errors.length) { console.log('erreurs', [...new Set(errors)].slice(0, 5)); process.exit(1); }
