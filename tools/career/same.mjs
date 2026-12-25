// La course libre est-elle inchangée ? Rejoue la même course (pannes, pillards et dégâts compris), tout hasard et toute horloge figés,
// et imprime l'empreinte de la trajectoire de tous les glisseurs. Usage : node tools/career/same.mjs [--root DIR] [--track oumzara]
import path from 'node:path';
import { open, arg, ROOT } from '../feel/browser.mjs';
const { page, errors, close } = await open({ root: path.resolve(arg('root', ROOT)) });
const r = await page.evaluate(async (id) => {
  const P = window.__pod, s = P.settings; P.renderer.setAnimationLoop(null);
  s.quality = 'basse'; s.laps = 2; s.opponents = 5; await P.selectTrack(id); P.renderer.setAnimationLoop(null);
  const out = [];
  for (const seed of [11, 12]) {
    window.__seed(seed); P.beginRace(); P.renderer.setAnimationLoop(null); window.__seed(seed);
    const R = P.race; let h = 0;
    // le hasard ne sert qu'à la course : sons, étincelles et secousses en consomment aussi, on les coupe
    for (const o of [R.effects, R.audio]) for (const k of Object.getOwnPropertyNames(Object.getPrototypeOf(o))) if (k !== 'constructor' && typeof o[k] === 'function') o[k] = () => {};
    for (let i = 0; i < 60 * 150 && R.racers.some((x) => !x.finished); i++) {
      let inp = { throttle: 1, brake: 0, steer: 0, boost: false, repair: false };
      if (R.state !== 'countdown') inp = { ...inp, ...R.player.autopilotInput(P.track, 600, R) };
      R.update(1 / 60, inp);
      for (const x of R.racers) h = (Math.imul(h, 31) + Math.round(x.pos.x * 1e4) + Math.round(x.pos.z * 1e4) * 7) | 0;
    }
    out.push(h + ' ' + R.racers.map((x) => x.finishTime.toFixed(4)).join(' '));
    for (const o of [R.effects, R.audio]) for (const k of Object.keys(o)) if (typeof o[k] === 'function' && k in Object.getPrototypeOf(o)) delete o[k];
  }
  return out;
}, arg('track', 'oumzara'));
console.log(r.join('\n'));
if (errors.length) console.log('erreurs', errors.slice(0, 3));
await close();
