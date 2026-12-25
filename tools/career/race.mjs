// Équilibre d'une ligue et rivalités en piste, en simulation accélérée (pilote automatique, sans boost).
// Usage : node tools/career/race.mjs --league 0 [--seeds 4] [--levels 0,1,2] [--heat 0|100] [--kit -1|0|1]
import { open, arg } from '../feel/browser.mjs';
const { page, errors, close } = await open();
const o = { league: +arg('league', 0), seeds: +arg('seeds', 4), levels: arg('levels', '').split(',').filter(Boolean).map(Number), heat: arg('heat', null), kit: +arg('kit', 0), tracks: +arg('tracks', 2), duel: process.argv.includes('--duel') };
if (!o.levels.length) o.levels = [o.league, o.league + 1, Math.min(5, o.league + 2)];
const rows = await page.evaluate(async (o) => {
  const P = window.__pod; P.renderer.setAnimationLoop(null); P.settings.quality = 'basse';
  const C = await import('/js/career/state.js'), { computeBuild } = await import('/js/career/garage.js'), { LEAGUES } = await import('/js/career/data.js');
  const rows = [];
  for (const track of o.duel ? [LEAGUES[o.league].duel] : LEAGUES[o.league].tracks.slice(0, o.tracks)) {
    await P.selectTrack(track); P.renderer.setAnimationLoop(null);
    for (const lv of o.levels) {
      const places = [], hit = { subi: 0, donne: 0, entre: 0 }, att = { ram: 0, block: 0 }, r = { chutes: 0, epaves: 0, pillier: 0 }; let bill = 0, t = 0, ta = 0;
      for (let k = 0; k < o.seeds; k++) {
        const s = C.newCareer('Test', 'normal'); s.league = o.league;
        for (const z in s.car.levels) s.car.levels[z] = lv; for (const z in s.car.kits) s.car.kits[z] = o.kit;
        for (const id in s.rivals) s.rivals[id].heat = o.heat !== null ? +o.heat : 20;
        const race = { kind: o.duel ? 'duel' : 'race', league: o.league, track }, field = C.entrants(s, race);
        if (o.heat === '0') for (const f of field) f.grudges.player = 0;
        window.__seed(500 + k * 31);
        P.beginRace({ rules: C.raceRules(s, race), field, player: { name: 'Test', build: computeBuild(s.car) }, say: () => 'x' });
        P.renderer.setAnimationLoop(null);
        const R = P.race, f0 = R.onFall.bind(R), i0 = R.onImpact.bind(R);
        R.onFall = (x, J) => { if (x.isPlayer) r.chutes++; f0(x, J); };
        R.onImpact = (x, a, sd, kind, ...b) => { if (!x.isPlayer && kind === 'obstacle') r.pillier++; i0(x, a, sd, kind, ...b); };
        const v0 = R.onRivalry.bind(R); R.onRivalry = (x, mode) => { att[mode]++; v0(x, mode); };
        P.sim(400, 'auto', 600);
        const rep = R.report(); places.push(rep.places.indexOf('player') + 1); t += R.player.finishTime;
        ta += R.racers.filter((x) => !x.isPlayer).reduce((a, x) => a + (x.finished ? x.finishTime : R.time + 5), 0) / field.length;
        for (const c of rep.contacts) hit[c.on === 'player' ? 'subi' : c.by === 'player' ? 'donne' : 'entre'] += c.n;
        r.epaves += rep.wrecks.player || 0; bill += C.settleRace(s, race, rep).repairs;
      }
      const m = (x) => +(x / o.seeds).toFixed(1);
      rows.push(`L${o.league} ${track} niv ${lv} : places ${places.join(' ')} (moy ${m(places.reduce((a, b) => a + b))}) ; temps ${m(t)} / IA ${m(ta)} ; chocs subis ${m(hit.subi)} donnés ${m(hit.donne)} entre IA ${m(hit.entre)} ; attaques ${m(att.ram)} portes fermées ${m(att.block)} ; IA dans décor ${m(r.pillier)} ; chutes ${m(r.chutes)} épaves ${m(r.epaves)} ; réparations ${m(bill)}`);
    }
  }
  return rows;
}, o);
console.log(rows.join('\n'));
if (errors.length) { console.log('erreurs', [...new Set(errors)].slice(0, 3)); process.exitCode = 1; }
await close();
