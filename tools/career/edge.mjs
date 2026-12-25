// Arriver du désert, très loin de la piste, sur l'entrée d'un canyon : le glisseur doit être ramené au bord, pas projeté à l'infini.
// Usage : node tools/career/edge.mjs [--root DIR]
import path from 'node:path';
import { open, arg, ROOT } from '../feel/browser.mjs';
const { page, close } = await open({ root: path.resolve(arg('root', ROOT)) });
const r = await page.evaluate(async () => {
  const P = window.__pod; P.settings.quality = 'basse'; P.settings.raiders = 'aucun'; await P.selectTrack('oumzara'); P.beginRace(); P.renderer.setAnimationLoop(null);
  const T = P.track, p = P.race.player, i = T.hard.findIndex((h, k) => h && !T.gap[k] && k > 20), out = [];
  for (const side of [1, -1]) for (const far of [20, 60, 110]) {
    const smp = T.sample(i * T.step + 4, side * far);
    p.pos.set(smp.x, smp.y + 1.7, smp.z); p.vel.set(0, 0, 0); p.yaw = Math.atan2(-smp.tx, -smp.tz); p.hint = i;
    for (let k = 0; k < 120; k++) p.updatePlayerPhysics(1 / 120, { throttle: 0, brake: 0, steer: 0 }, T, P.race);
    out.push([side * far, Math.abs(p.lateral) < 40 ? 'ramené' : 'PERDU', +p.lateral.toPrecision(3)]);
  }
  return out;
});
for (const x of r) console.log(x[1] === 'ramené' ? 'ok  ' : 'RATÉ', ...x);
await close();
process.exit(r.some((x) => x[1] !== 'ramené') ? 1 : 0);
