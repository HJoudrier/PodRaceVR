// Règles de la carrière : argent, points, ligues, atelier, poids, sauvegarde. Usage : node tools/career/test.mjs
import '../bake/hooks.mjs';
const { LEAGUES, RIVALS, FEUDS, UPGRADES, ZONES } = await import('../../js/career/data.js');
const { computeBuild, buyUpgrade, buyKit, buyShape, setPaint, maxLevel, upgradeCost, ownsShape } = await import('../../js/career/garage.js');
const C = await import('../../js/career/state.js');
const story = await import('../../js/career/story.js');
const { TRACKS } = await import('../../js/tracks/index.js');
const { PODS, physicsFromStats } = await import('../../js/config.js');

let bad = 0;
const ok = (name, cond, info = '') => { if (!cond) bad++; console.log(`${cond ? 'ok  ' : 'RATÉ'} ${name}${info !== '' ? ' — ' + info : ''}`); };
const clone = (x) => JSON.parse(JSON.stringify(x));
const mem = (init = {}) => ({ d: { ...init }, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = String(v); }, removeItem(k) { delete this.d[k]; } });
const report = (s, race, place, o = {}) => {
  const ids = C.entrants(s, race).map((e) => e.id);
  ids.splice(place - 1, 0, 'player');
  return { places: ids, contacts: [], wrecks: {}, health: { engineL: 100, engineR: 100, steering: 100, hull: 100 }, bestLap: ids[0], ...o };
};
const run = (s, race, place, o) => C.settleRace(s, race, report(s, race, place, o));
const R = (league, k) => ({ kind: 'race', league, track: LEAGUES[league].tracks[k] });

// --- données
const all = LEAGUES.flatMap((l) => l.tracks);
ok('16 planètes, chacune une seule fois', all.length === 16 && new Set(all).size === 16 && all.every((id) => TRACKS.some((t) => t.id === id)));
ok('primes croissantes', LEAGUES.every((l, i) => !i || l.prize > LEAGUES[i - 1].prize));
const ids = new Set(RIVALS.map((r) => r.id));
ok('pilotes : liens, glisseurs et répliques valides', RIVALS.length === 16 && RIVALS.every((r) => [...r.enemies, ...r.allies].every((x) => ids.has(x) && x !== r.id) && PODS.some((p) => p.id === r.pod) && ['pre', 'beaten', 'win', 'hit'].every((k) => r.lines[k]?.length)));
ok('inimitiés réciproques', RIVALS.every((r) => r.enemies.every((e) => RIVALS.find((x) => x.id === e).enemies.includes(r.id))));
ok('chaque querelle oppose deux ennemis', FEUDS.every((f) => RIVALS.find((r) => r.id === f.a).enemies.includes(f.b)));
ok('chaque ligue a son champion', LEAGUES.every((l, i) => RIVALS.find((r) => r.id === l.champion)?.league === i));

// --- engagés
let s = C.newCareer('Test', 'normal');
for (let l = 0; l < 4; l++) {
  s.league = l;
  const e = C.entrants(s, R(l, 0)), d = C.entrants(s, { kind: 'duel', league: l, track: LEAGUES[l].tracks[3] });
  ok(`ligue ${l} : 6 adversaires distincts, duel à deux`, e.length === 6 && new Set(e.map((x) => x.id)).size === 6 && d.length === 1 && d[0].id === LEAGUES[l].champion);
}
ok('engagés stables entre l\'annonce et la course', JSON.stringify(C.entrants(s, R(1, 0))) === JSON.stringify(C.entrants(s, R(1, 0))));
s = C.newCareer('T', 'normal'); s.league = 2; s.rivals.gorvak.heat = 95;
ok('un ancien rival rancunier suit le joueur dans la ligue suivante', C.entrants(s, R(2, 1)).some((e) => e.id === 'gorvak'));

// --- argent
s = C.newCareer('T', 'normal'); const c0 = s.credits;
let r = run(s, R(0, 0), 1);
ok('victoire : prime entière, 10 points', r.prize === LEAGUES[0].prize && s.credits === c0 + r.net && C.leaguePoints(s, 0) === 10);
const race2 = R(0, 1), rep2 = report(s, race2, 3);
C.settleRace(s, race2, rep2); const c1 = s.credits;
ok('la même course ne paie qu\'une fois', C.settleRace(s, race2, rep2) === null && s.credits === c1);
r = run(s, R(0, 0), 1);
ok('circuit déjà gagné : demi-prime, points inchangés', r.prize === Math.round(LEAGUES[0].prize / 2) && C.leaguePoints(s, 0) === 15);
run(s, R(0, 1), 7);
ok('le meilleur résultat est gardé', C.leaguePoints(s, 0) === 15);
const hs = { engineL: 0, engineR: 0, steering: 0, hull: 0 };
for (const l of [0, 1, 2, 3]) for (const p of [1, 4, 7]) {
  const t = C.newCareer('T', 'normal'); t.league = l; const c = t.credits, q = run(t, R(l, 0), p, { health: hs, wrecks: { player: 5 } });
  if (!(q.repairs <= 0.8 * q.gross + 1 && t.credits > c)) ok('réparations plafonnées', false, `ligue ${l} place ${p}`);
}
ok('épave en dernière place : le solde monte quand même', true);
s = C.newCareer('T', 'normal'); let low = false;
for (let k = 0; k < 40; k++) { const c = s.credits; run(s, R(0, k % 4), 7, { health: hs, wrecks: { player: 3 } }); if (s.credits < c) low = true; }
ok('40 dernières places de suite : jamais de faillite, première amélioration payable', !low && s.credits >= upgradeCost(0), s.credits + ' cr');

// --- montée et titre
s = C.newCareer('T', 'normal');
ok('duel fermé au départ', !C.duelOpen(s, 0));
for (let l = 0; l < 4; l++) {
  for (let k = 0; k < 3; k++) run(s, R(l, k), 1);
  if (!C.duelOpen(s, l)) ok('duel ouvert', false, 'ligue ' + l);
  const duel = { kind: 'duel', league: l, track: LEAGUES[l].tracks[3] };
  run(s, { ...duel }, 2);
  if (s.duels[l]) ok('duel perdu : pas de montée', false);
  const w = run(s, { ...duel }, 1);
  ok(`duel gagné en ligue ${l}`, s.duels[l] && s.league === Math.min(3, l + 1) && w.promoted === true && w.title === (l === 3));
}
ok('titre galactique et première place', s.title && C.ranking(s)[0].id === 'player' && C.ranking(s).length === 17);
ok('au départ, dernier du classement', C.ranking(C.newCareer('T', 'normal')).at(-1).id === 'player');
s = C.newCareer('T', 'normal'); for (let k = 0; k < 300; k++) run(s, R(0, k % 4), 1 + (k % 7));
ok('une ligue ne suffit pas pour dépasser son champion', C.ranking(s).findIndex((x) => x.id === 'gorvak') < C.ranking(s).findIndex((x) => x.id === 'player'));
ok('journal borné', s.press.length <= 20, s.press.length);

// --- atelier
s = C.newCareer('T', 'normal'); s.credits = 1e6;
let n = 0; while (buyUpgrade(s, 'engine')) n++;
ok('niveaux limités par la ligue', n === maxLevel(s) && n < 5, n);
s.credits = 0; ok('sans argent, pas d\'achat', !buyUpgrade(s, 'turbine') && !buyKit(s, 'hull', 1) && s.credits === 0);
s.credits = 1e6; const cc = s.credits;
ok('un kit se paie une fois, puis se change librement', buyKit(s, 'hull', 1) && s.credits < cc && buyKit(s, 'hull', 0) && ((n = s.credits), buyKit(s, 'hull', 1)) && s.credits === n && s.car.kits.hull === 1);
ok('une forme se paie une fois', buyShape(s, 'engine', 'lame') && ownsShape(s, 'engine', 'lame') && computeBuild(s.car).look.engineId === 'lame');
n = s.credits; ok('couleurs gratuites, valeur absurde refusée', setPaint(s, 'c1', 0x123456) && !setPaint(s, 'c1', NaN) && !setPaint(s, 'zz', 1) && s.credits === n && computeBuild(s.car).look.c1 === 0x123456);
ok('achats inconnus refusés', !buyUpgrade(s, 'x') && !buyKit(s, 'x', 1) && !buyKit(s, 'hull', 5) && !buyShape(s, 'engine', 'x'));

// --- poids
const car = clone(s.car), B = (k) => computeBuild({ ...car, kits: { engine: k, cockpit: k, hull: k } });
const [L, M, H] = [B(-1), B(0), B(1)];
for (const [k, up] of [['accel', false], ['brake', false], ['turnRate', false], ['grip', false], ['latAccel', false], ['maxSpeed', false], ['mass', true], ['steerLag', true]])
  ok(`plus lourd : ${k} ${up ? 'monte' : 'baisse'}`, up ? L.phys[k] <= M.phys[k] && M.phys[k] < H.phys[k] : L.phys[k] > M.phys[k] && M.phys[k] > H.phys[k], [L, M, H].map((x) => x.phys[k].toFixed(3)).join(' / '));
ok('plus lourd : chaque zone encaisse mieux', ZONES.every((z) => z.systems.every((y) => L.zones[y] > M.zones[y] && M.zones[y] > H.zones[y])));
const one = computeBuild({ ...car, kits: { engine: 1, cockpit: 0, hull: 0 } });
ok('renforcer les moteurs ne protège que les moteurs', one.zones.engineL < 1 && one.zones.hull === 1 && one.zones.steering === 1);
for (const u of UPGRADES) {
  const a = clone(car); a.levels[u.id] = 0; const b = clone(a); b.levels[u.id] = 5; const x = computeBuild(a), y = computeBuild(b);
  ok(`${u.name} : le niveau 5 dépasse le niveau 0`, u.id === 'cooling' ? y.cooling > x.cooling : y.stats[u.stat] > x.stats[u.stat] + 3);
}
ok('chiffres affichables', Object.values(H.figures).every(Number.isFinite), JSON.stringify(H.figures));
ok('physique de la course libre intacte', JSON.stringify(Object.keys(physicsFromStats(PODS[0].base))) === JSON.stringify(['accel', 'maxSpeed', 'turnRate', 'grip', 'latAccel', 'brake', 'armor', 'mass']));

// --- rivalités
s = C.newCareer('T', 'normal'); const h0 = s.rivals.zuu.heat;
run(s, R(0, 0), 1, { contacts: [{ by: 'player', on: 'zuu', n: 3 }] });
ok('percuté et battu : la rancune monte', s.rivals.zuu.heat > h0 + 10, s.rivals.zuu.heat);
for (let k = 0; k < 50; k++) run(s, R(0, 0), 1, { contacts: [{ by: 'player', on: 'zuu', n: 9 }] });
ok('rancune bornée à 100', Object.values(s.rivals).every((x) => x.heat >= 0 && x.heat <= 100));
ok('le pire ennemi est celui qu\'on a le plus provoqué', ['zuu', 'gorvak', 'kerrig', 'malley'].includes(C.nemesis(s, C.entrants(s, R(0, 0))).id));
const low1 = C.entrants(C.newCareer('T', 'normal'), R(0, 0)), hi = (() => { const t = C.newCareer('T', 'normal'); t.league = 3; return C.entrants(t, R(3, 0)); })();
ok('en haut, on se ligue contre le joueur', Math.max(...hi.map((e) => e.grudges.player)) > Math.max(...low1.map((e) => e.grudges.player)));
const txt = [];
for (let l = 0; l < 4; l++) for (let k = 0; k < 4; k++) {
  const t = C.newCareer('T', 'normal'); t.league = l; const e = C.entrants(t, R(l, k)); txt.push(...story.briefing(t, R(l, k), e));
  const q = run(t, R(l, k), 1 + k); txt.push(...story.aftermath(t, q)); txt.push(...t.press.map((p) => ({ who: 'x', text: p.text })));
}
for (const x of RIVALS) txt.push({ who: x.id, text: story.radio(x.id, 'hit', 0) }, { who: x.id, text: story.radio(x.id, 'ram', 1) });
ok('dialogues complets', txt.length > 60 && txt.every((x) => x.who && x.text && !/undefined|null|NaN|\{/.test(x.text)), txt.length + ' répliques');

// --- sauvegarde
const st = mem(); s = C.newCareer('Zoé', 'pilote'); run(s, R(0, 0), 2); C.saveCareer(s, st);
ok('relecture fidèle', JSON.stringify(C.loadCareer(st)) === JSON.stringify(s));
ok('aucune sauvegarde : rien', C.loadCareer(mem()) === null);
const K = Object.keys(st.d)[0];
for (const junk of ['{', 'null', '[]', '42', '{"v":1}', '{"v":99,"name":5,"league":"x","credits":"NaN","car":null,"rivals":[1],"results":{"zz":{"place":1}}}', JSON.stringify({ ...s, league: 12, credits: -50, duels: 'x', car: { levels: { engine: 99, turbine: -4 }, kits: { hull: 7 }, shape: { engine: 'zz' }, paint: { c1: 'rouge' }, owned: 3 }, press: 'x', rivals: { zuu: { heat: 1e9 } } })]) {
  let good = false; try { const t = C.loadCareer(mem({ [K]: junk })); good = t === null || (computeBuild(t.car).phys.accel > 0 && t.credits >= 0 && t.league >= 0 && t.league <= 3 && C.entrants(t, R(0, 0)).length === 6 && C.ranking(t).length === 17 && !!run(t, R(0, 0), 3)); } catch (e) { console.log(e); }
  ok('sauvegarde abîmée : ' + junk.slice(0, 30), good);
}
const broken = { getItem() { throw new Error('bloqué'); }, setItem() { throw new Error('plein'); }, removeItem() { throw new Error('x'); } };
ok('stockage indisponible : signalé, pas d\'erreur', C.loadCareer(broken) === null && C.saveCareer(s, broken) === false);
ok('nom vide ou trop long', C.newCareer('   ', 'normal').name.length > 0 && C.newCareer('x'.repeat(90), 'zz').name.length <= 18);

console.log(bad ? `${bad} échec(s)` : 'Tout est bon.');
process.exit(bad ? 1 : 0);
