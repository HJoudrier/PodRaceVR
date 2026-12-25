// Rivalités en piste : fermer la porte à celui qui arrive derrière, percuter celui qui est à côté. Appelé par Racer.planLine pour les
// pilotes de la carrière seulement ; les obstacles restent prioritaires (planLine les traite ensuite).
import { clamp } from '../util.js';

const PEACE = 7;                    // s de paix après le départ
const RAM_MIN = 0.22, BLOCK_MIN = 0.16;

function gapTo(o, r, L) {
  let ds = (o.distance - r.distance) % L;
  if (ds > L / 2) ds -= L; else if (ds < -L / 2) ds += L;
  return ds;
}

// Renvoie la position latérale à viser. target : trajectoire normale ; lim : bord de la piste.
export function rivalLine(r, race, target, lim) {
  const m = r.duel || (r.duel = { mode: null, foe: null, until: 0, next: PEACE + Math.random() * 3 });
  const t = race.time, L = race.track.length;
  if (m.mode) {
    const o = m.foe, ds = gapTo(o, r, L);
    if (t > m.until || o.destroyed || o.finished || (m.mode === 'ram' ? Math.abs(ds) > 15 : ds > -3 || ds < -70)) return stop(m, t, target);
    const want = clamp(o.lateral, -lim, lim);
    return m.mode === 'ram' ? want : target + clamp(want - target, -9, 9);
  }
  if (t < m.next || r.destroyed || r.damage.health.hull < 35) return target;
  m.next = t + 0.12;
  let best = 0, mode = null, foe = null;
  for (const o of race.racers) {
    if (o === r || o.destroyed || o.finished) continue;
    const g = (r.rival.grudges[o.id] || 0) / 100;
    if (!g) continue;
    const ds = gapTo(o, r, L), side = Math.abs(o.lateral - r.lateral);
    if (Math.abs(ds) < 12 && side > 4 && side < 16 && g * r.rival.ram > Math.max(RAM_MIN, best)) { best = g * r.rival.ram; mode = 'ram'; foe = o; }
    else if (ds < -9 && ds > -55 && o.speed > r.speed - 4 && g * r.rival.block > Math.max(BLOCK_MIN, best)) { best = g * r.rival.block; mode = 'block'; foe = o; }
  }
  if (!mode) return target;
  m.mode = mode; m.foe = foe; m.heat = best;
  m.until = t + (mode === 'ram' ? 1.5 : 1.6 + best * 2);
  if (foe.isPlayer) race.onRivalry(r, mode);
  return target;
}

// Plus la haine est forte, plus il recommence vite.
function stop(m, t, target) {
  m.next = t + (m.mode === 'ram' ? 9 : 5) * (1.3 - m.heat) + Math.random() * 2;
  m.mode = null; m.foe = null;
  return target;
}
