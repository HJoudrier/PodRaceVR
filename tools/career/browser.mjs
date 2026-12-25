// La carrière de bout en bout dans le navigateur, avec captures. Usage : node tools/career/browser.mjs [--part jeu|bureau|paysage|portrait] [--out DIR]
import path from 'node:path';
import { open, arg } from '../feel/browser.mjs';
const part = arg('part', 'jeu'), out = arg('out', '/tmp');
const [w, h] = { jeu: [640, 360], bureau: [1440, 810], paysage: [844, 390], portrait: [390, 844] }[part];
const { page, errors, close } = await open({ w, h, query: '?tier=basse' });
let bad = 0;
const ok = (name, c, info = '') => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'RATÉ'} ${name} ${info}`); };
const click = (sel) => page.evaluate((s) => { const el = [...document.querySelectorAll(s)].find((x) => x.offsetParent !== null || x.getClientRects().length); if (!el) throw new Error('introuvable : ' + s); if (el.disabled) throw new Error('désactivé : ' + s); el.click(); }, sel);
const k = (key) => click(`[data-k="${key}"]`);
const st = () => page.evaluate(() => JSON.parse(localStorage.getItem('hoverrush-career-v1')));
const freeze = () => page.evaluate(() => window.__pod.renderer.setAnimationLoop(null));
await freeze(); // l'image n'est redessinée que pour les captures : rendu logiciel, très lent
const draw = () => page.evaluate(async () => { window.__pod.resume(); await new Promise((r) => setTimeout(r, 500)); window.__pod.renderer.setAnimationLoop(null); });
const NAME = '<img src=x onerror=1>'.slice(0, 18);
const create = async () => { await click('#menu [data-mode=carriere]'); await page.fill('#career-name', part === 'jeu' ? NAME : 'Aren Solis'); await k('create'); };
// course accélérée sans rendu, jusqu'au bilan
const race = async (setup = '') => {
  await freeze(); await k('go');
  await page.waitForFunction(() => window.__pod.mode === 'race', null, { timeout: 200000 }); await freeze();
  await page.evaluate((s) => { const P = window.__pod; if (s === 'gagne') { P.race.player.phys.maxSpeed *= 1.6; P.race.player.phys.accel *= 2; } if (s !== 'abandon') { P.sim(500, 'auto', 900); P.resume(); } }, setup);
};

if (part === 'jeu') {
  await page.evaluate(() => { window.__pod.settings.quality = 'basse'; });
  const free = await page.evaluate(() => window.__pod.settings.trackId);
  await create();
  let s = await st();
  ok('nom piégé affiché tel quel', (await page.textContent('#career-status b')) === s.name && s.name.startsWith('<img') && !(await page.$('#career img')), s.name);
  await k('tab-atelier');
  const kg = () => page.textContent('.sheet div:first-child dd');
  const kg0 = await kg(); await k('kit-hull--1');
  ok('poids et effets montrés avant achat', (await kg()) !== kg0 && (await st()).credits === 500, `${kg0} -> ${await kg()}`);
  ok('achat impossible sans argent', await page.evaluate(() => document.querySelector('[data-k=buy]').disabled));
  await k('cancel'); await k('up-engine'); await k('buy'); s = await st();
  ok('achat : niveau et crédits', s.car.levels.engine === 1 && s.credits === 100, `${s.credits} cr`);
  await k('tone-c1-3'); await page.waitForFunction(() => JSON.parse(localStorage.getItem('hoverrush-career-v1')).car.paint.c1 === 0x1f6fd8, null, { timeout: 5000 }).catch(() => {}); s = await st();
  ok('couleur gratuite et enregistrée', s.car.paint.c1 === 0x1f6fd8 && s.credits === 100);
  await k('tab-courses'); await k('race-ruxhal'); await race('gagne');
  await page.waitForFunction(() => window.__pod.mode === 'results', null, { timeout: 60000 }); await freeze(); s = await st();
  ok('arrivée : bilan et prime', s.stats.races === 1 && s.credits > 100 && s.results.ruxhal, `${s.credits} cr, place ${s.results.ruxhal?.place}`);
  ok('nom piégé dans le bilan', (await page.textContent('#career-results .me b')) === s.name && !(await page.$('#career-results img')));
  ok('circuit de la course libre intact', (await page.evaluate(() => window.__pod.settings.trackId)) === free && (await page.evaluate(() => window.__pod.track.def.id)) === 'ruxhal');
  const c0 = s.credits; await page.evaluate(() => { for (let i = 0; i < 3; i++) window.__pod.showResults(); }); s = await st();
  ok('prime versée une seule fois', s.credits === c0 && s.stats.races === 1);
  await click('#career-continue'); ok('retour au garage', await page.evaluate(() => !document.getElementById('career').classList.contains('hidden') && document.getElementById('menu').classList.contains('hidden')));
  await race('abandon'); await page.evaluate(() => { window.__pod.pause(); });
  ok('pause : abandon, pas de recommencer', (await page.textContent('#btn-quit')) === 'Abandonner la course' && await page.evaluate(() => document.getElementById('btn-restart').classList.contains('hidden')));
  await click('#btn-quit'); s = await st(); ok('abandon : ni prime ni perte', s.credits === c0 && s.stats.races === 1);
  await click('#career [data-mode=libre]'); await page.waitForFunction((id) => window.__pod.track.def.id === id && document.getElementById('loading').classList.contains('hidden'), free, { timeout: 200000 });
  await freeze(); await page.evaluate(() => window.__pod.beginRace()); await freeze();
  ok('course libre : aucune trace de la carrière', await page.evaluate(() => { const R = window.__pod.race; return R.career === null && R.player.name === 'Vous' && !R.racers.some((r) => r.rival) && !document.getElementById('btn-restart').classList.contains('hidden'); }));
  await page.reload(); await page.waitForFunction(() => window.__pod && window.__pod.mode === 'menu', null, { timeout: 200000 }); await freeze();
  await click('#menu [data-mode=carriere]'); ok('carrière retrouvée après rechargement', (await page.textContent('#career-status .credits')).replace(/\D/g, '') === String(c0));
  // dernier duel : le titre
  await page.evaluate(() => { const c = window.__pod.career, q = c.state; q.league = 3; q.duels = [true, true, true, false]; c.pick(3); const f = { kind: 'duel', league: 3, track: 'nexahl' }; window.__t = c.finish(f, { places: ['player', 'valt'], contacts: [], wrecks: {}, wreckedBy: [], health: {}, bestLap: 'player' }); document.getElementById('career-results').classList.remove('hidden'); });
  ok('dernier duel gagné : meilleur pilote de la galaxie', (await page.textContent('#career-results h2')) === 'Meilleur pilote de la galaxie' && (await st()).title === true);
} else {
  const shot = async (n) => { await draw(); await page.screenshot({ path: path.join(out, `c-${part}-${n}.png`), timeout: 120000 }); };
  const over = async (n) => { const r = await page.evaluate(() => ({ x: document.documentElement.scrollWidth - innerWidth, cut: [...document.querySelectorAll('#career button, #career dd, #career b')].filter((q) => q.getClientRects().length && q.scrollWidth > q.clientWidth + 2 && getComputedStyle(q).display !== 'inline').map((q) => q.textContent.slice(0, 30)) })); ok(`${n} : rien ne déborde`, r.x <= 0 && !r.cut.length, r.cut.join(' | ')); };
  await click('#menu [data-mode=carriere]'); await shot('0-creation'); await page.fill('#career-name', 'Aren Solis'); await k('create');
  await page.evaluate(() => { const q = window.__pod.career, s = q.state; s.league = 1; s.credits = 3400; s.duels[0] = true; s.car.levels.engine = 2; s.car.levels.turbine = 1; s.results = { oumzara: { place: 1, points: 10 }, ayurelle: { place: 2, points: 7 }, tahuriki: { place: 1, points: 10 } }; Object.assign(s.rivals.gorvak, { heat: 78, behind: 4, ahead: 1, hits: 3, wrecked: 1 }); s.rivals.tremm.heat = 52; s.press = [{ text: 'Aren Solis fait tomber Gorvak.', league: 0 }]; q.pick(); q.render(); });
  await shot('1-courses'); await over('courses');
  await k('tab-atelier'); await k('kit-hull-1'); await shot('2-atelier'); await over('atelier');
  await k('tab-rivaux'); await shot('3-rivaux'); await over('rivaux');
  if (part !== 'paysage') { await k('tab-classement'); await shot('4-classement'); await over('classement'); }
  await page.evaluate(() => { const c = window.__pod.career; c.finish({ kind: 'race', league: 1, track: 'kaldrun' }, { places: ['fenn', 'player', 'tremm', 'gorvak', 'sorne', 'darro', 'kerrig'], contacts: [{ by: 'player', on: 'tremm', n: 2 }, { by: 'gorvak', on: 'sorne', n: 3 }], wrecks: { sorne: 1 }, wreckedBy: [], health: { engineL: 60, engineR: 90, steering: 80, hull: 55 }, bestLap: 'player' }); document.getElementById('career-results').classList.remove('hidden'); });
  await shot('5-bilan');
  await click('#career-continue');
  if (part !== 'portrait') {
    await page.evaluate(() => { const q = window.__pod.career; q.tab = 'courses'; q.pick(0); q.sel = { kind: 'race', track: window.__pod.track.def.id }; q.render(); });
    await race('abandon');
    await page.evaluate(() => { const P = window.__pod; P.sim(14, 'auto', 600); const r = P.race.racers.find((x) => !x.isPlayer); P.race.radioAt = -99; P.race.radio(r, 'ram'); });
    await shot('6-course');
  }
}
ok('aucune erreur', !errors.length, errors.slice(0, 3).join(' | '));
await close();
process.exit(bad ? 1 : 0);
