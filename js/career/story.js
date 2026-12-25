// Ce que disent les pilotes et la presse. Les textes propres à chaque pilote sont dans data.js.
import { RIVALS, FEUDS, LEAGUES } from './data.js';
import { nemesis, rivalOf } from './state.js';

const pick = (list, n) => list[Math.abs(n) % list.length];
const nameOf = (id, state) => (id === 'player' ? state.name : rivalOf(id).name);

// Avant la course : une querelle entre deux engagés, puis un mot du pire ennemi du joueur.
export function briefing(state, race, field) {
  const turn = state.stats.races, out = [];
  if (race.kind === 'duel') {
    const c = rivalOf(LEAGUES[race.league].champion);
    return [{ who: c.id, name: c.name, text: c.lines.duel }];
  }
  const on = FEUDS.filter((f) => field.some((e) => e.id === f.a) && field.some((e) => e.id === f.b));
  if (on.length) for (const [who, text] of pick(on, turn).talk) out.push({ who, name: rivalOf(who).name, text });
  const n = nemesis(state, field), r = rivalOf(n.id), m = state.rivals[n.id];
  let text = pick(r.lines.pre, turn);
  if (m.wrecked > 0 && turn % 3 === 0) text = 'Tu as détruit mon glisseur. Aujourd\'hui, je te rends la pareille.';
  else if (m.behind >= 3 && m.behind > m.ahead && turn % 3 === 1) text = `Tu m'as battu ${m.behind} fois. Je les ai toutes comptées.`;
  else if (m.ahead >= 3 && m.ahead > 2 * m.behind && turn % 3 === 1) text = `Déjà ${m.ahead} fois derrière moi. Tu dois aimer la vue.`;
  out.push({ who: r.id, name: r.name, text });
  return out;
}

// Après la course : la réaction du pilote que le résultat concerne le plus.
export function aftermath(state, sum) {
  const turn = state.stats.races, r = rivalOf(sum.nemesis), out = [];
  const beat = sum.places.indexOf('player') < sum.places.indexOf(r.id);
  out.push({ who: r.id, name: r.name, text: pick(beat ? r.lines.beaten : r.lines.win, turn) });
  const other = sum.places.find((id) => id !== 'player' && id !== r.id);
  if (other && turn % 2) { const o = rivalOf(other); out.push({ who: o.id, name: o.name, text: pick(sum.places.indexOf('player') < sum.places.indexOf(o.id) ? o.lines.beaten : o.lines.win, turn + 1) }); }
  return out;
}

// Messages radio en course.
const RADIO = {
  ram: ['Dégage de là !', 'Tu vas goûter la paroi.', 'C\'est pour la dernière fois !', 'Prends ça !'],
  block: ['Tu ne passeras pas.', 'La porte est fermée.', 'Cherche une autre route.'],
};
export function radio(id, kind, n) {
  return kind === 'hit' ? pick(rivalOf(id).lines.hit, n) : pick(RADIO[kind], n + id.length);
}

// Gros titre de la course.
export function headline(state, sum) {
  const lg = LEAGUES[sum.league], w = sum.places[0], turn = state.stats.races, me = state.name;
  if (sum.title) return `${me} détrône Rekko Valt. La galaxie a un nouveau numéro un.`;
  if (sum.promoted) return `${me} fait tomber ${rivalOf(lg.champion).name}. ${LEAGUES[sum.league + 1].name}, prépare-toi.`;
  if (sum.kind === 'duel') return `${rivalOf(lg.champion).name} garde son titre. ${me} promet de revenir.`;
  if (sum.rivalCrash) return `${nameOf(sum.rivalCrash.by, state)} et ${nameOf(sum.rivalCrash.on, state)} règlent leurs comptes en pleine course.`;
  if (w === 'player') return pick([`Victoire de ${me} : ${lg.short} commence à s'inquiéter.`, `${me} gagne encore. Les paddocks grincent des dents.`, `Qui arrêtera ${me} ? Pas ${nameOf(sum.places[1], state)}, visiblement.`], turn);
  const place = sum.places.indexOf('player') + 1;
  if (place <= 3) return pick([`${nameOf(w, state)} l'emporte, ${me} sur le podium.`, `${me} finit ${place}e et se fait remarquer.`], turn);
  return pick([`${nameOf(w, state)} s'impose devant ${nameOf(sum.places[1], state)}.`, `${nameOf(w, state)} sans rival. ${me} termine ${place}e.`], turn);
}

export const feudReason = (id) => rivalOf(id).enemies.map((e) => RIVALS.find((r) => r.id === e).name);
