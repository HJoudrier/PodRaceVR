// État de la carrière et règles : engagés, prime, points, rancunes, classement, sauvegarde. Aucun DOM.
import { PODS, STAT_KEYS, DIFFICULTY } from '../config.js';
import { clamp } from '../util.js';
import { LEAGUES, RIVALS, FEUDS, TRAITS, POINTS, PRIZE_SHARE, UPGRADES, ZONES, SHAPES, PAINTS } from './data.js';
import { newCar, MAX_LEVEL } from './garage.js';
import { headline } from './story.js';

const KEY = 'hoverrush-career-v1', VERSION = 1;
export const START_CREDITS = 500;
const RIVAL = Object.fromEntries(RIVALS.map((r) => [r.id, r]));
export const rivalOf = (id) => RIVAL[id];
const pair = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const cleanName = (s) => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ').slice(0, 18) : '') || 'Sans-Nom';

export function newCareer(name, difficulty) {
  const feuds = {};
  for (const f of FEUDS) feuds[pair(f.a, f.b)] = f.heat;
  return {
    v: VERSION, name: cleanName(name), difficulty: DIFFICULTY[difficulty] ? difficulty : 'normal',
    league: 0, credits: START_CREDITS, title: false, duels: [false, false, false, false],
    car: newCar(),
    results: {},                                   // circuit -> { place, points }
    // heat : rancune ; ahead / behind : fois où il a fini devant / derrière le joueur
    rivals: Object.fromEntries(RIVALS.map((r) => [r.id, { heat: 12, ahead: 0, behind: 0, hits: 0, wrecked: 0, drift: 0 }])),
    feuds, press: [],
    stats: { races: 0, wins: 0, podiums: 0, earned: 0, repairs: 0, spent: 0, wrecks: 0 },
  };
}

// ------------------------------------------------------------------ engagés
// Quatre pilotes de la ligue et deux invités : les plus remontés contre le joueur parmi les ligues déjà battues
// (en Bordure, deux curieux venus de la Confédération).
function lineup(state, league) {
  const own = RIVALS.filter((r) => r.league === league), heat = (r) => state.rivals[r.id].heat;
  const pool = league ? RIVALS.filter((r) => r.league < league).sort((a, b) => heat(b) - heat(a) || b.league - a.league) : RIVALS.filter((r) => r.id === 'darro' || r.id === 'sorne');
  return [...own, ...pool.slice(0, 2)];
}

export function entrants(state, race) {
  const lg = LEAGUES[race.league], list = race.kind === 'duel' ? [RIVAL[lg.champion]] : lineup(state, race.league);
  const ids = list.map((r) => r.id);
  return list.map((r) => {
    const t = TRAITS[r.trait], pod = PODS.find((p) => p.id === r.pod), stats = {};
    for (const k of STAT_KEYS) stats[k] = clamp(pod.base[k] + lg.offset + (r.id === lg.champion ? 0.5 : 0), 1, 10);
    const grudges = { player: clamp(state.rivals[r.id].heat + (t.ram || t.block > 0.3 ? lg.pack : 0), 0, 100) };
    for (const o of ids) if (o !== r.id) grudges[o] = r.allies.includes(o) ? 0 : state.feuds[pair(r.id, o)] || 0;
    return {
      id: r.id, name: r.name, trait: r.trait, stats, skill: r.skill, ram: t.ram, block: t.block, grudges, allies: r.allies.filter((o) => ids.includes(o)),
      pod: { id: pod.id, name: pod.name, look: { ...pod.look, ...r.look, engineId: pod.id, finId: pod.id } },
    };
  });
}

// Réglages de course de la ligue, nuancés par la difficulté choisie à la création.
export function raceRules(state, race) {
  const lg = LEAGUES[race.league], d = DIFFICULTY[state.difficulty];
  return {
    laps: lg.laps,
    difficulty: { label: d.label, ai: lg.ai * (race.kind === 'duel' ? lg.duelAi : 1) * ({ facile: 0.94, normal: 1, pilote: 1.05 }[state.difficulty]), rubber: lg.rubber, raiderCooldown: lg.raiders.cooldown, raiderSpread: lg.raiders.spread },
  };
}

// L'engagé qui en veut le plus au joueur.
export const nemesis = (state, field) => field.reduce((a, b) => (state.rivals[b.id].heat > state.rivals[a.id].heat ? b : a));

// ------------------------------------------------------------------ progression
export const leaguePoints = (state, league) => LEAGUES[league].tracks.reduce((s, t) => s + (state.results[t]?.points || 0), 0);
export const duelOpen = (state, league) => league <= state.league && leaguePoints(state, league) >= LEAGUES[league].need;

export function ranking(state) {
  const spread = [18, 40, 66];
  const list = LEAGUES.flatMap((lg, l) => {
    const own = RIVALS.filter((r) => r.league === l && r.id !== lg.champion);
    return [...own.map((r, i) => ({ id: r.id, name: r.name, league: l, score: l * 100 + spread[i] + clamp(state.rivals[r.id].drift, -12, 12) })), { id: lg.champion, name: RIVAL[lg.champion].name, league: l, score: l * 100 + 96, champion: true }];
  });
  // la première ligue bat au mieux son troisième pilote ; seul le duel fait passer devant le champion
  const l = state.league;
  list.push({ id: 'player', name: state.name, league: l, score: state.title ? 400 : l * 100 + (leaguePoints(state, l) / 40) * 90 + (state.duels[l] ? 100 : 0) });
  return list.sort((a, b) => b.score - a.score || (a.id === 'player' ? 1 : -1));
}

// ------------------------------------------------------------------ fin de course
// report : { places: [ids, 'player' compris], contacts: [{ by, on, n }], wrecks: { id: n }, health, bestLap }
// Renvoie le bilan, ou null si cette course a déjà été réglée.
export function settleRace(state, race, report) {
  if (race.settled) return null;
  race.settled = true;
  const lg = LEAGUES[race.league], duel = race.kind === 'duel', places = report.places, idx = places.indexOf('player'), place = idx + 1;
  const prev = state.results[race.track], done = duel ? state.duels[race.league] : prev?.place === 1;
  const share = duel ? (place === 1 ? 1.5 : 0.25) : PRIZE_SHARE[Math.min(idx, PRIZE_SHARE.length - 1)];
  const prize = Math.round(lg.prize * share * (done ? 0.5 : 1));
  const bonuses = [];
  if (report.bestLap === 'player') bonuses.push({ name: 'Meilleur tour', amount: Math.round(lg.prize * 0.08) });
  const by = (a, b) => report.contacts.filter((c) => c.by === a && c.on === b).reduce((s, c) => s + c.n, 0);
  const others = places.filter((id) => id !== 'player');
  if (!duel && !others.some((id) => by('player', id))) bonuses.push({ name: 'Course propre', amount: Math.round(lg.prize * 0.06) });
  const foe = others.reduce((a, b) => (state.rivals[b].heat > state.rivals[a].heat ? b : a));
  if (!duel && state.rivals[foe].heat >= 25 && idx < places.indexOf(foe)) bonuses.push({ name: `${RIVAL[foe].name} derrière toi`, amount: Math.round(lg.prize * 0.1) });
  const gross = prize + bonuses.reduce((s, b) => s + b.amount, 0);

  // réparations : prélevées sur la prime, 80 % au plus
  const h = report.health, wrecks = report.wrecks.player || 0;
  const wear = (400 - ['engineL', 'engineR', 'steering', 'hull'].reduce((s, k) => s + clamp(h[k] ?? 100, 0, 100), 0)) / 400;
  const bill = Math.round(lg.prize * (0.4 * wear + 0.12 * wrecks)), repairs = Math.min(bill, Math.floor(gross * 0.8));
  const net = gross - repairs;
  state.credits += net;

  const points = duel ? 0 : POINTS[idx] ?? 0;
  if (!duel && (!prev || place < prev.place)) state.results[race.track] = { place, points };
  const st = state.stats;
  st.races++; st.earned += gross; st.repairs += repairs; st.wrecks += wrecks;
  if (place === 1) st.wins++;
  if (place <= 3 && !duel) st.podiums++;

  // rancunes envers le joueur
  for (const id of others) {
    const m = state.rivals[id], spite = TRAITS[RIVAL[id].trait].spite, hit = by('player', id), wreck = (report.wreckedBy || []).filter((w) => w.by === 'player' && w.on === id).length;
    let d = 0;
    if (idx < places.indexOf(id)) { m.behind++; d += place === 1 ? 7 : 4; } else { m.ahead++; d -= 4; }
    d += Math.min(4, hit) * 4 + wreck * 18;
    m.hits += hit; m.wrecked += wreck;
    m.heat = clamp(Math.round(m.heat + (d > 0 ? d * spite : d)), 0, 100);
    m.drift = clamp(m.drift + (places.length > 2 ? places.length / 2 - places.indexOf(id) : 0), -12, 12);
  }
  // querelles entre pilotes : elles s'enveniment au contact, s'apaisent un peu sinon
  let rivalCrash = null, most = 1;
  for (const c of report.contacts) {
    if (c.by === 'player' || c.on === 'player') continue;
    const k = pair(c.by, c.on);
    state.feuds[k] = clamp((state.feuds[k] || 0) + Math.min(3, c.n) * 4, 0, 100);
    if (c.n > most) { most = c.n; rivalCrash = c; }
  }

  let promoted = false, title = false;
  if (duel && place === 1 && !state.duels[race.league]) {
    state.duels[race.league] = true; promoted = true;
    if (race.league === LEAGUES.length - 1) title = state.title = true;
    else state.league = Math.max(state.league, race.league + 1);
  }
  const sum = { kind: race.kind, league: race.league, track: race.track, place, places, prize, bonuses, gross, bill, repairs, net, points, promoted, title, nemesis: foe, rivalCrash, duelOpened: !duel && duelOpen(state, race.league) && !state.duels[race.league] };
  state.press.unshift({ text: headline(state, sum), league: race.league });
  state.press.length = Math.min(state.press.length, 20);
  return sum;
}

// ------------------------------------------------------------------ sauvegarde
export function saveCareer(state, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
}
export function clearCareer(storage = globalThis.localStorage) {
  try { storage.removeItem(KEY); } catch (e) { /* stockage indisponible */ }
}

// Relit la sauvegarde en ne gardant que des valeurs plausibles : un fichier abîmé ne bloque jamais la carrière.
export function loadCareer(storage = globalThis.localStorage) {
  let r;
  try { r = JSON.parse(storage.getItem(KEY) || 'null'); } catch (e) { return null; }
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const int = (v, a, b, d) => (Number.isFinite(v) ? clamp(Math.round(v), a, b) : d);
  const s = newCareer(r.name, r.difficulty), car = obj(r.car);
  s.league = int(r.league, 0, LEAGUES.length - 1, 0);
  s.credits = int(r.credits, 0, 1e9, START_CREDITS);
  s.title = r.title === true;
  if (Array.isArray(r.duels)) s.duels = s.duels.map((_, i) => r.duels[i] === true);
  for (const u of UPGRADES) s.car.levels[u.id] = int(obj(car.levels)[u.id], 0, MAX_LEVEL, 0);
  for (const z of ZONES) s.car.kits[z.id] = int(obj(car.kits)[z.id], -1, 1, 0);
  for (const k of Object.keys(SHAPES)) { const id = obj(car.shape)[k]; if (SHAPES[k].some((x) => x.id === id)) s.car.shape[k] = id; }
  for (const p of PAINTS) s.car.paint[p.id] = int(obj(car.paint)[p.id], 0, 0xffffff, s.car.paint[p.id]);
  if (Array.isArray(car.owned)) s.car.owned = [...new Set(car.owned.filter((x) => typeof x === 'string' && /^(kit|shape):\w+:-?\w+$/.test(x)))];
  for (const lg of LEAGUES) for (const t of lg.tracks) {
    const q = obj(r.results)[t];
    if (q && q.place >= 1 && q.place <= 7) { const place = Math.round(q.place); s.results[t] = { place, points: POINTS[place - 1] }; }
  }
  for (const id of Object.keys(s.rivals)) {
    const m = obj(obj(r.rivals)[id]);
    s.rivals[id] = { heat: int(m.heat, 0, 100, 12), ahead: int(m.ahead, 0, 1e6, 0), behind: int(m.behind, 0, 1e6, 0), hits: int(m.hits, 0, 1e6, 0), wrecked: int(m.wrecked, 0, 1e6, 0), drift: Number.isFinite(m.drift) ? clamp(m.drift, -12, 12) : 0 };
  }
  for (const [k, v] of Object.entries(obj(r.feuds))) { const [a, b] = k.split('|'); if (RIVAL[a] && RIVAL[b]) s.feuds[k] = int(v, 0, 100, 0); }
  if (Array.isArray(r.press)) s.press = r.press.filter((p) => p && typeof p.text === 'string').slice(0, 20).map((p) => ({ text: p.text.slice(0, 300), league: int(p.league, 0, 3, 0) }));
  for (const k of Object.keys(s.stats)) s.stats[k] = int(obj(r.stats)[k], 0, 1e12, 0);
  return s;
}
