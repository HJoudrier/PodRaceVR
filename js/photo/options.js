// Réglages propres au mode photoréaliste : niveau d'image, options sans objet retirées du menu, panneau de mesures (?perf).
import { TIERS } from './tiers.js';

const KEY = 'hoverrush-photo-level', $ = (id) => document.getElementById(id);
export const LEVELS = [['moyenne', 'Moyenne'], ['haute', 'Haute'], ['extreme', 'Extrême']];
export function loadLevel(asked) {
  let k = asked; try { k = k || localStorage.getItem(KEY); } catch (e) { /* stockage indisponible */ }
  return Object.hasOwn(TIERS, k) ? k : 'haute';
}

// Le menu est celui du jeu : on remplace la qualité par le niveau du mode, on retire casque, tactile et choix du circuit.
export function adaptMenu(level) {
  const rows = [...document.querySelectorAll('#race-opts .opt-row')], find = (t) => rows.find((r) => r.firstElementChild.textContent === t), q = find('Qualité');
  const seg = q.querySelector('.seg'); q.firstElementChild.textContent = 'Niveau d\'image'; seg.innerHTML = '';
  for (const [k, text] of LEVELS) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.setAttribute('aria-pressed', k === level); b.classList.toggle('sel', k === level);
    b.onclick = () => { if (k === level) return; try { localStorage.setItem(KEY, k); } catch (e) { /* stockage indisponible */ } const u = new URL(location.href); u.searchParams.set('niveau', k); location.replace(u); };
    seg.appendChild(b);
  }
  for (const g of document.querySelectorAll('#race-opts .opt-group')) if (/Téléphone|virtuelle/.test(g.firstElementChild.textContent)) g.remove();
  $('btn-vr').remove(); $('btn-tracks').remove();
  const c = $('track-current'); c.onclick = c.onkeydown = null; c.removeAttribute('role'); c.removeAttribute('tabindex'); c.removeAttribute('aria-label');
  const a = $('btn-photo-mode'); a.href = 'index.html'; a.textContent = 'Version classique (22 circuits)'; a.classList.remove('hidden');
  $('vr-note').textContent = 'Changer de niveau recharge la page.';
}

export class Meter {
  constructor(renderer) { this.r = renderer; this.t = []; this.at = 0; const e = this.el = document.createElement('pre'); e.id = 'photo-perf'; document.body.appendChild(e); }
  update(ms, governor, level) {
    this.t.push(ms); if (this.t.length > 240) this.t.shift();
    if (performance.now() - this.at < 500) return; this.at = performance.now();
    const s = [...this.t].sort((a, b) => a - b), mean = s.reduce((a, b) => a + b, 0) / s.length, i = this.r.info, d = this.r.domElement;
    this.el.textContent = `${(1000 / mean).toFixed(0)} images/s   ${mean.toFixed(1)} ms (1 % des pires : ${s[Math.floor(s.length * 0.99)].toFixed(1)} ms)\n${d.width} x ${d.height}   échelle ${Math.round(governor.scale * 100)} %   niveau ${level}\n${i.render.drawCalls} appels   ${(i.render.triangles / 1e6).toFixed(2)} M triangles\n${this.r.gpuName || ''}`;
  }
}
