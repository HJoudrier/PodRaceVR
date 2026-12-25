// Carrière : calendrier, atelier, rivaux, classement et bilan de course. Tout texte passe par des nœuds texte (jamais innerHTML) :
// le nom du pilote est saisi librement.
import { DIFFICULTY } from '../config.js';
import { drawTrackPreview, trackTags } from '../ui.js';
import { LEAGUES, RIVALS, TRAITS, UPGRADES, ZONES, KIT_NAMES, SHAPES, PAINTS, PRIZE_SHARE } from './data.js';
import { computeBuild, maxLevel, upgradeCost, ownsKit, ownsShape, buyUpgrade, kitCost, buyKit, buyShape, setPaint, MAX_LEVEL } from './garage.js';
import { newCareer, loadCareer, saveCareer, clearCareer, rivalOf, entrants, raceRules, leaguePoints, duelOpen, ranking, settleRace } from './state.js';
import { briefing, aftermath, radio } from './story.js';

const $ = (id) => document.getElementById(id);
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const cr = (n) => `${Math.round(n).toLocaleString('fr-FR')} cr`;
const nth = (n) => (n === 1 ? '1er' : `${n}e`);
const clone = (o) => JSON.parse(JSON.stringify(o));
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

// Petit constructeur d'éléments : e('div.classe', { attributs }, enfants...)
function e(spec, props, ...kids) {
  const [tag, ...cls] = spec.split('.'), el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (tag === 'button') el.type = 'button';
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'on') el.onclick = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const swatch = (look) => e('span.pod-swatch', { style: `background:linear-gradient(135deg, ${hex(look.c1)} 55%, ${hex(look.c2)} 55%)` });
const choice = (key, on, label, click, extra = {}) => e('button' + (on ? '.sel' : ''), { 'data-k': key, 'aria-pressed': String(!!on), on: click, ...extra }, label);

const MOODS = [[20, 'Calme'], [45, 'Agacé'], [70, 'Remonté'], [101, 'Veut ta peau']];
const mood = (heat) => MOODS.find(([m]) => heat < m)[1];
const heatBar = (heat) => e('span.heat', { title: `Rancune : ${Math.round(heat)} sur 100` }, e('span.heat-bar', null, e('span', { style: `width:${heat}%` })), e('span.heat-word', null, mood(heat)));

// Fiche technique : [clé, libellé, unité, sens favorable (1 : plus, -1 : moins, 0 : neutre), décimales, minimum et maximum de la jauge]
const SHEET = [
  ['kg', 'Masse', 'kg', 0, 0, 900, 1600],
  ['kmh', 'Vitesse maximale', 'km/h', 1, 0, 480, 820],
  ['to500', '0 à 500 km/h', 's', -1, 1, 2, 9],
  ['stop', 'Arrêt depuis 500 km/h', 'm', -1, 0, 60, 190],
  ['turn', 'Rotation', '°/s', 1, 0, 55, 125],
  ['boost', 'Boost sans surchauffe', 's', 1, 1, 4, 12],
  ['engine', 'Résistance des moteurs', '%', 1, 0, 40, 180],
  ['cockpit', 'Résistance du cockpit', '%', 1, 0, 40, 180],
  ['hull', 'Résistance de la coque', '%', 1, 0, 40, 180],
];
const num = (v, d) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
function deltas(a, b) {
  return SHEET.map(([k, name, unit, dir, d]) => {
    const diff = +(b[k] - a[k]).toFixed(d);
    return diff ? { k, name, text: `${diff > 0 ? '+' : '−'}${num(Math.abs(diff), d)} ${unit}`, tone: !dir ? 'flat' : diff * dir > 0 ? 'good' : 'bad' } : null;
  }).filter(Boolean);
}
const TONES = [0xc8452e, 0xe0b23c, 0x3f8f5a, 0x1f6fd8, 0x7a4fc0, 0xf2f2f2, 0x8a8f98, 0x26282d];

export class CareerUI {
  // h : { preview(id), track(id) -> définition, showPod(), race(race, vr), prepare(id), ready(id) -> bool, settings(), help(), vr: bool }
  constructor(h) {
    this.h = h;
    this.state = loadCareer();
    this.tab = 'courses';
    this.draft = null;
    this.rival = null;
    this.saved = true;
    this.pick();
    $('career-settings').onclick = () => this.openSettings();
    $('career-settings-close').onclick = () => this.closeSettings();
    $('career-help').onclick = () => $('help').classList.remove('hidden');
  }

  show(v) { $('career').classList.toggle('hidden', !v); if (v) this.render(); }
  save() { this.saved = saveCareer(this.state); }

  // Course proposée d'office : le duel s'il est ouvert, sinon le premier circuit à courir.
  pick(league = this.state ? this.state.league : 0) {
    const s = this.state, lg = LEAGUES[league];
    this.league = league;
    if (!s) return;
    if (duelOpen(s, league) && !s.duels[league]) this.sel = { kind: 'duel', track: lg.duel };
    else this.sel = { kind: 'race', track: lg.tracks.find((t) => !s.results[t]) || lg.tracks.reduce((a, b) => (s.results[b].place > s.results[a].place ? b : a)) };
  }

  // Glisseur à montrer au centre
  look() {
    if (!this.state) return null;
    if (this.tab === 'rivaux' && this.rival) { const r = rivalOf(this.rival); return { ...this.h.pod(r.pod), ...r.look, engineId: r.pod, finId: r.pod }; }
    return computeBuild(this.draftCar()).look;
  }

  draftCar() {
    const car = this.state.car, d = this.draft;
    if (!d) return car;
    const c = clone(car);
    if (d.type === 'upgrade') c.levels[d.id]++;
    else if (d.type === 'kit') c.kits[d.id] = d.kit;
    else c.shape[d.id] = d.shape;
    return c;
  }

  setTab(t) {
    this.tab = t; this.draft = null;
    if (t === 'rivaux' && !this.rival) this.rival = RIVALS.filter((r) => r.league <= this.state.league).reduce((a, b) => (this.state.rivals[b.id].heat > this.state.rivals[a.id].heat ? b : a)).id;
    this.render(true);
    this.h.showPod();
  }

  // ------------------------------------------------------------------ rendu
  // Le contenu est reconstruit à chaque changement ; défilement et bouton actif sont conservés.
  render(top = false) {
    const root = $('career'), s = this.state, act = document.activeElement, key = act && root.contains(act) ? act.dataset.k : null;
    const boxes = ['.career-left', '.career-side', '.career-scroll'].map((q) => root.querySelector(q)), at = boxes.map((b) => b.scrollTop);
    root.dataset.tab = s ? this.tab : 'new';
    $('career-status').replaceChildren(...(s ? [e('b', null, s.name), e('span', null, s.title ? 'Meilleur pilote de la galaxie' : LEAGUES[s.league].name), e('span.credits', null, cr(s.credits))] : [e('span', null, 'Carrière')]));
    const TABS = [['courses', 'Courses'], ['atelier', 'Atelier'], ['rivaux', 'Rivaux'], ['classement', 'Classement']];
    $('career-tabs').replaceChildren(...(s ? TABS.map(([id, t]) => choice('tab-' + id, this.tab === id, t, () => this.setTab(id))) : []));
    const [left, side, bar] = s ? this[this.tab]() : this.creation();
    if (s && !this.saved) left.unshift(e('p.notice', null, 'Ce navigateur bloque la sauvegarde : la carrière sera perdue à la fermeture de la page.'));
    boxes[0].replaceChildren(...left); boxes[1].replaceChildren(...side);
    root.querySelector('.career-act').replaceChildren(...bar);
    boxes.forEach((b, i) => { b.scrollTop = top ? 0 : at[i]; });
    if (key) root.querySelector(`[data-k="${key}"]`)?.focus({ preventScroll: true });
  }

  panel(title, ...kids) { return e('section.panel', null, title && e('h2', null, title), ...kids); }

  creation() {
    const name = e('input', { type: 'text', id: 'career-name', maxlength: '18', autocomplete: 'off', spellcheck: 'false', placeholder: 'Nom du pilote' });
    const go = () => { this.state = newCareer(name.value, this.diff || 'normal'); this.save(); this.pick(); this.setTab('courses'); };
    name.onkeydown = (ev) => { if (ev.key === 'Enter') go(); };
    name.value = this.typed || '';
    name.oninput = () => { this.typed = name.value; };
    return [
      [this.panel('Nouvelle carrière',
        e('p', null, 'Un glisseur d\'occasion, 500 crédits et seize pilotes qui ne veulent pas de toi. Gagne des courses, améliore ton engin, fais tomber les quatre champions.'),
        e('label.field', { for: 'career-name' }, 'Nom du pilote'), name,
        e('span.field', null, 'Difficulté'),
        e('div.seg', null, Object.entries(DIFFICULTY).map(([k, d]) => choice('diff-' + k, (this.diff || 'normal') === k, d.label, () => { this.diff = k; this.render(); }))),
        e('p.hint', null, 'La difficulté se change à tout moment dans l\'onglet Classement.'),
        e('button.big', { 'data-k': 'create', on: go }, 'Commencer la carrière'))],
      [this.panel('Les quatre ligues', e('ol.leagues', null, LEAGUES.map((l) => e('li', null, e('b', null, l.name), e('span', null, `Champion : ${rivalOf(l.champion).name}. Victoire : ${cr(l.prize)}.`)))))],
      [],
    ];
  }

  // ---------- courses
  courses() {
    const s = this.state, lg = LEAGUES[this.league], pts = leaguePoints(s, this.league), open = duelOpen(s, this.league), champ = rivalOf(lg.champion);
    const row = (track, kind) => {
      const def = this.h.track(track), duel = kind === 'duel', res = s.results[track], cv = e('canvas', { width: 144, height: 96 });
      const done = duel ? s.duels[this.league] : res;
      drawTrackPreview(cv, this.h.preview(track));
      return e('button.race-row' + (this.sel.kind === kind && this.sel.track === track ? '.sel' : '') + (duel ? '.duel' : ''), { 'data-k': `${kind}-${track}`, 'aria-pressed': String(this.sel.kind === kind && this.sel.track === track), disabled: duel && !open, on: () => { this.sel = { kind, track }; this.render(); } },
        cv, e('span.race-name', null, e('b', null, duel ? `Duel : ${champ.name}` : def.planet), e('span', null, duel ? (open ? `${def.planet}, un contre un` : `${lg.need} points pour le défier`) : def.name)),
        e('span.race-res' + (done ? '.done' : ''), null, duel ? (s.duels[this.league] ? 'Battu' : open ? 'Ouvert' : 'Fermé') : res ? `${nth(res.place)}, ${res.points} pts` : 'À courir'));
    };
    const race = { ...this.sel, league: this.league }, field = entrants(s, race), def = this.h.track(race.track), duel = race.kind === 'duel';
    const won = duel ? s.duels[this.league] : s.results[race.track]?.place === 1;
    const talk = briefing(s, race, field), prize = (k) => cr(lg.prize * k * (won ? 0.5 : 1));
    const left = [this.panel(null,
      e('div.seg.leagues-seg', { role: 'group', 'aria-label': 'Ligue' }, LEAGUES.map((l, i) => choice('league-' + i, this.league === i, l.short, () => { this.pick(i); this.render(); }, { disabled: i > s.league }))),
      e('p.desc', null, lg.desc),
      e('div.gauge', { role: 'img', 'aria-label': `${pts} points sur ${lg.need}` }, e('span', { style: `width:${Math.min(100, (pts / lg.need) * 100)}%` })),
      e('p.gauge-text', null, open ? `${pts} points : le duel contre ${champ.name} est ouvert.` : `${pts} points sur les ${lg.need} nécessaires pour défier ${champ.name}.`),
      e('div.race-list', null, lg.tracks.map((t) => row(t, 'race')), row(lg.duel, 'duel')),
      e('p.hint', null, 'Une course se recommence autant de fois que tu veux : le meilleur résultat compte. Un circuit déjà gagné rapporte moitié prime.'))];
    const side = [this.panel(duel ? `Duel contre ${champ.name}` : `${def.planet}, ${def.name}`,
      e('p.track-meta', null, [plural(lg.laps, 'tour'), ...trackTags(this.h.preview(race.track))].join(' · ')),
      e('p.prizes', null, duel ? e('span', null, e('b', null, prize(1.5)), ' et le titre au vainqueur') : [0, 1, 2].map((k) => e('span', null, `${nth(k + 1)} `, e('b', null, prize(PRIZE_SHARE[k]))))),
      e('h3', null, 'Paroles de paddock'),
      talk.map((t) => e('blockquote', null, e('p', null, t.text), e('cite', null, t.name))),
      e('h3', null, duel ? 'Ton adversaire' : 'La grille'),
      e('ul.grid-list', null, field.map((f) => {
        const war = field.filter((o) => (f.grudges[o.id] || 0) >= 40).map((o) => o.name), pals = f.allies.map((id) => rivalOf(id).name);
        return e('li', null, swatch(f.pod.look), e('span.who', null, e('b', null, f.name), e('small', null, [TRAITS[f.trait].name, war.length && `en guerre avec ${war.join(' et ')}`, pals.length && `allié de ${pals.join(' et ')}`].filter(Boolean).join(', '))), heatBar(f.grudges.player));
      })))];
    const ready = this.h.ready(race.track);
    const bar = [e('button.big', { 'data-k': 'go', disabled: this.busy, on: () => this.launch(false) }, duel ? 'Lancer le duel' : 'Lancer la course')];
    // casque : la session doit s'ouvrir dans le geste même, donc le circuit est chargé d'abord
    if (this.h.vr) bar.push(e('button.big.vr', { 'data-k': 'go-vr', disabled: this.busy, on: () => (ready ? this.launch(true) : this.hold(() => this.h.prepare(race.track))) }, ready ? 'Courir en VR' : 'Préparer le circuit pour la VR'));
    return [left, side, bar];
  }

  async hold(fn) {
    if (this.busy) return;
    this.busy = true; this.render();
    try { await fn(); } finally { this.busy = false; if (!$('career').classList.contains('hidden')) this.render(); }
  }

  launch(vr) {
    const s = this.state, race = { ...this.sel, league: this.league }, b = computeBuild(s.car);
    const opts = { race, rules: raceRules(s, race), field: entrants(s, race), player: { name: s.name, build: b, stats: b.stats }, say: radio };
    return this.hold(() => this.h.race(opts, vr));
  }

  // ---------- atelier
  atelier() {
    const s = this.state, car = s.car, d = this.draft, on = (type, id, v) => d && d.type === type && d.id === id && (v === undefined || d.kit === v || d.shape === v);
    const set = (draft) => { this.draft = draft; this.render(); this.h.showPod(); };
    const top = maxLevel(s);
    const ups = UPGRADES.map((u) => {
      const l = car.levels[u.id], cost = upgradeCost(l), locked = l >= top;
      return e('div.up-row', null, e('span.up-name', null, e('b', null, u.name), e('small', null, u.desc)),
        e('span.pips', { role: 'img', 'aria-label': `Niveau ${l} sur ${MAX_LEVEL}` }, Array.from({ length: MAX_LEVEL }, (_, i) => e('i' + (i < l ? '.on' : i === l && on('upgrade', u.id) ? '.next' : i >= top ? '.off' : '')))),
        locked ? e('span.up-lock', null, l >= MAX_LEVEL ? 'Au maximum' : 'Ligue suivante') : choice('up-' + u.id, on('upgrade', u.id), cr(cost), () => set(on('upgrade', u.id) ? null : { type: 'upgrade', id: u.id, cost }), { 'aria-label': `${u.name}, niveau ${l + 1}, ${cr(cost)}` }));
    });
    const kits = ZONES.map((z) => e('div.kit-row', null, e('b', null, z.name), e('div.kit-opts', null, [-1, 0, 1].map((k) => {
      const owned = ownsKit(s, z.id, k), cur = car.kits[z.id] === k, kg = k < 0 ? z.light.kg : k > 0 ? z.heavy.kg : 0;
      return choice(`kit-${z.id}-${k}`, d && d.type === 'kit' && d.id === z.id ? on('kit', z.id, k) : cur, [e('span', null, KIT_NAMES[k]), e('small', null, kg ? `${kg > 0 ? '+' : '−'}${Math.abs(kg)} kg` : 'origine'), e('small', null, cur ? 'monté' : owned ? 'à toi' : cr(kitCost(z.id, k)))],
        () => { if (cur) set(null); else set({ type: 'kit', id: z.id, kit: k, cost: owned ? 0 : kitCost(z.id, k) }); });
    }))));
    const shapes = [['engine', 'Moteurs'], ['cockpit', 'Cockpit'], ['fin', 'Ailerons']].map(([slot, label]) => e('div.kit-row', null, e('b', null, label), e('div.seg', null, SHAPES[slot].map((x) => {
      const cur = car.shape[slot] === x.id, owned = ownsShape(s, slot, x.id);
      return choice(`shape-${slot}-${x.id}`, d && d.type === 'shape' && d.id === slot ? on('shape', slot, x.id) : cur, [x.name, !owned && e('small', null, ' ' + cr(x.cost))],
        () => { if (cur) set(null); else if (owned) { buyShape(s, slot, x.id); this.save(); set(null); } else set({ type: 'shape', id: slot, shape: x.id, cost: x.cost }); });
    }))));
    const paints = PAINTS.map((p) => {
      const input = e('input', { type: 'color', value: hex(car.paint[p.id]), 'aria-label': p.name, 'data-k': 'paint-' + p.id });
      const paint = (c) => { setPaint(s, p.id, c); clearTimeout(this.paintT); this.paintT = setTimeout(() => { this.save(); this.h.showPod(); }, 90); };
      input.oninput = () => paint(parseInt(input.value.slice(1), 16));
      return e('div.paint-row', null, input, e('span', null, p.name), e('span.tones', null, TONES.map((c, i) => e('button.tone', { style: `background:${hex(c)}`, 'aria-label': `${p.name}, teinte ${i + 1}`, 'data-k': `tone-${p.id}-${i}`, on: () => { input.value = hex(c); paint(c); } }))));
    });
    const cur = computeBuild(car).figures, next = d ? computeBuild(this.draftCar()).figures : cur, diff = Object.fromEntries(deltas(cur, next).map((x) => [x.k, x]));
    const left = [
      this.panel('Mécanique', ups, top < MAX_LEVEL && e('p.hint', null, `La ${LEAGUES[s.league].short === 'Bordure' ? 'Bordure' : 'ligue ' + LEAGUES[s.league].short} limite les pièces au niveau ${top}.`)),
      this.panel('Poids et blindage', e('p.hint.first', null, 'Alléger rend plus vif et plus fragile. Renforcer encaisse et bouscule, mais accélère, freine et tourne moins bien.'), kits),
      this.panel('Formes', shapes), this.panel('Couleurs, gratuites', paints)];
    const side = [this.panel('Fiche technique', e('dl.sheet', null, SHEET.map(([k, name, unit, , dec, lo, hi]) => {
      const w = (v) => Math.max(3, Math.min(100, ((v - lo) / (hi - lo)) * 100));
      return e('div', null, e('dt', null, name), e('dd', null, diff[k] && e('span.delta.' + diff[k].tone, null, diff[k].text), `${num(next[k], dec)} ${unit}`), e('span.sheet-bar', null, e('i', { style: `width:${w(next[k])}%` }), e('u', { style: `left:${w(cur[k])}%` })));
    })))];
    return [left, side, this.workBar(cur, next)];
  }

  workBar(cur, next) {
    const s = this.state, d = this.draft;
    if (!d) return [e('p.act-text', null, 'Touche une pièce pour voir son effet avant de payer.')];
    const zone = d.type === 'kit' && ZONES.find((z) => z.id === d.id), miss = d.cost - s.credits;
    const label = d.type === 'upgrade' ? `${UPGRADES.find((u) => u.id === d.id).name}, niveau ${s.car.levels[d.id] + 1}` : zone ? zone.name + (d.kit ? ` ${KIT_NAMES[d.kit].toLowerCase()}${{ engine: 's', hull: 'e' }[zone.id] || ''}` : ' standard') : SHAPES[d.id].find((x) => x.id === d.shape).name;
    const buy = () => {
      const ok = d.type === 'upgrade' ? buyUpgrade(s, d.id) : d.type === 'kit' ? buyKit(s, d.id, d.kit) : buyShape(s, d.id, d.shape);
      if (ok) this.save();
      this.draft = null; this.render(); this.h.showPod();
    };
    return [e('p.act-text', null, e('b', null, label), miss > 0 && ` : il te manque ${cr(miss)}.`),
      e('div.chips', null, d.type === 'shape' ? e('span', null, 'Aucun effet sur la conduite') : deltas(cur, next).map((x) => e('span.' + x.tone, null, `${x.name} ${x.text}`))),
      e('div.row-btns', null, e('button.big', { 'data-k': 'buy', disabled: miss > 0, on: buy }, d.cost ? `Acheter pour ${cr(d.cost)}` : 'Monter'), e('button.big.alt', { 'data-k': 'cancel', on: () => { this.draft = null; this.render(); this.h.showPod(); } }, 'Annuler'))];
  }

  // ---------- rivaux
  rivaux() {
    const s = this.state, r = rivalOf(this.rival), m = s.rivals[r.id], t = TRAITS[r.trait], names = (ids) => ids.map((id) => rivalOf(id).name).join(', ') || 'personne';
    const left = LEAGUES.map((lg, l) => this.panel(lg.name, e('div.rival-list', null, RIVALS.filter((x) => x.league === l).map((x) => e('button.rival-row' + (x.id === r.id ? '.sel' : ''), { 'data-k': 'rival-' + x.id, 'aria-pressed': String(x.id === r.id), on: () => { this.rival = x.id; this.render(); this.h.showPod(); } },
      swatch({ ...this.h.pod(x.pod), ...x.look }), e('span.who', null, e('b', null, x.name), e('small', null, x.id === lg.champion ? (s.duels[l] ? 'Champion déchu' : 'Champion en titre') : TRAITS[x.trait].name)), heatBar(s.rivals[x.id].heat))))));
    const side = [this.panel(r.name, e('p', null, r.bio), e('p', null, e('b', null, t.name + '. '), t.desc),
      e('dl.facts', null, [['Face à toi', m.ahead + m.behind ? `${m.ahead} fois devant, ${m.behind} fois derrière` : 'jamais affronté'], ['Accrochages de ta part', m.wrecked ? `${m.hits}, dont ${plural(m.wrecked, 'glisseur')} détruit${m.wrecked > 1 ? 's' : ''}` : m.hits], ['Ennemis', names(r.enemies)], ['Alliés', names(r.allies)]].map(([k, v]) => e('div', null, e('dt', null, k), e('dd', null, String(v))))),
      e('blockquote', null, e('p', null, r.lines.pre[(m.ahead + m.behind) % r.lines.pre.length]), e('cite', null, r.name)))];
    return [left, side, []];
  }

  // ---------- classement
  classement() {
    const s = this.state, st = s.stats;
    const left = [this.panel('Pilotes de la galaxie', e('ol.ranking', null, ranking(s).map((r, i) => e('li' + (r.id === 'player' ? '.me' : ''), null, e('span', null, String(i + 1)), e('b', null, r.name), e('small', null, r.champion && !s.duels[r.league] ? `${LEAGUES[r.league].short}, tenant du titre` : LEAGUES[r.league].short)))))];
    const side = [this.panel('La presse', s.press.length ? e('ul.press', null, s.press.slice(0, 8).map((p) => e('li', null, p.text))) : e('p', null, 'Personne ne parle encore de toi.')),
      this.panel('Palmarès', e('dl.facts', null, [['Courses', st.races], ['Victoires', st.wins], ['Podiums', st.podiums], ['Glisseurs détruits', st.wrecks], ['Gains', cr(st.earned)], ['Réparations', cr(st.repairs)], ['Atelier', cr(st.spent)]].map(([k, v]) => e('div', null, e('dt', null, k), e('dd', null, String(v)))))),
      this.panel('Difficulté', e('div.seg', null, Object.entries(DIFFICULTY).map(([k, d]) => choice('diff-' + k, s.difficulty === k, d.label, () => { s.difficulty = k; this.save(); this.render(); }))),
        this.sure ? e('div', null, e('p', null, 'Effacer cette carrière pour toujours ?'), e('div.row-btns', null, e('button.small', { 'data-k': 'wipe-no', on: () => { this.sure = false; this.render(); } }, 'Garder'), e('button.small.danger', { 'data-k': 'wipe-yes', on: () => { this.sure = false; clearCareer(); this.state = null; this.draft = null; this.rival = null; this.tab = 'courses'; this.render(true); this.h.showPod(); } }, 'Effacer')))
          : e('button.small.danger', { 'data-k': 'wipe', on: () => { this.sure = true; this.render(); } }, 'Recommencer une carrière'))];
    return [left, side, []];
  }

  // ------------------------------------------------------------------ bilan de course
  // Règle la course une seule fois, affiche le bilan et renvoie les lignes du panneau du casque.
  finish(race, report) {
    const s = this.state, before = s.league, sum = settleRace(s, race, report);
    if (!sum) return null;
    this.save();
    this.pick(s.league > before ? s.league : race.league);
    const lg = LEAGUES[sum.league], duel = sum.kind === 'duel', nameOf = (id) => (id === 'player' ? s.name : rivalOf(id).name);
    const title = sum.title ? 'Meilleur pilote de la galaxie' : sum.promoted ? `${rivalOf(lg.champion).name} est détrôné` : sum.place === 1 ? 'Victoire' : `${nth(sum.place)} place`;
    const lines = [[duel ? 'Prime du duel' : `Prime, ${nth(sum.place)} place`, sum.prize], ...sum.bonuses.map((b) => [b.name, b.amount]), ['Réparations', -sum.repairs]];
    const next = sum.title ? 'Quatre ligues, seize pilotes, tous derrière toi.' : sum.promoted ? `Tu entres en ${LEAGUES[s.league].name} : pièces de niveau ${maxLevel(s)}, primes jusqu'à ${cr(LEAGUES[s.league].prize)}.`
      : sum.duelOpened ? `Tu as assez de points pour défier ${rivalOf(lg.champion).name}.` : duel ? (sum.place === 1 ? 'Le titre reste à toi.' : 'Le duel peut être retenté quand tu veux.') : `${plural(sum.points, 'point')} sur ce circuit, ${leaguePoints(s, sum.league)} dans la ligue.`;
    const box = $('career-results');
    box.classList.toggle('glory', sum.title);
    $('career-results-body').replaceChildren(
      e('h2', null, title), e('p.lead', null, s.press[0].text),
      e('div.res-cols', null,
        e('ol.ranking', null, sum.places.map((id, i) => e('li' + (id === 'player' ? '.me' : ''), null, e('span', null, String(i + 1)), e('b', null, nameOf(id)), report.wrecks[id] ? e('small', null, `${plural(report.wrecks[id], 'glisseur')} détruit${report.wrecks[id] > 1 ? 's' : ''}`) : null))),
        e('div', null,
          e('dl.facts.money', null, lines.map(([k, v]) => e('div', null, e('dt', null, k), e('dd' + (v < 0 ? '.bad' : ''), null, v < 0 ? `−${cr(-v)}` : cr(v)))), e('div.total', null, e('dt', null, 'Gain net'), e('dd', null, cr(sum.net))), e('div', null, e('dt', null, 'En caisse'), e('dd', null, cr(s.credits)))),
          sum.bill > sum.repairs && e('p.hint', null, 'La facture dépassait la prime : les mécanos ont limité la note.'),
          e('p.next', null, next))),
      ...aftermath(s, sum).map((t) => e('blockquote', null, e('p', null, t.text), e('cite', null, t.name))),
      e('div.row-btns', null, e('button.big', { id: 'career-continue', on: () => this.h.leave() }, 'Continuer')));
    return { title, lines: [...lines.map(([k, v]) => ({ left: k, right: v < 0 ? `−${cr(-v)}` : cr(v) })), { left: 'Gain net', right: cr(sum.net), highlight: true }], next };
  }

  // ------------------------------------------------------------------ réglages (image, son, commandes) empruntés au hangar
  openSettings() {
    $('career-settings-body').append(...document.querySelectorAll('#race-opts > details'));
    $('career-options').classList.remove('hidden');
  }
  closeSettings() {
    $('race-opts').append(...document.querySelectorAll('#career-settings-body > details'));
    $('career-options').classList.add('hidden');
  }
}
