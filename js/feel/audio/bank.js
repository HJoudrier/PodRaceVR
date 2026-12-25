// Banque de sons : tout est synthétisé une fois, dans un worker, puis relu. Le jeu ne calcule donc aucun son pendant
// la course. Sans worker (tests hors ligne, vieux navigateur), le rendu se fait sur place, au premier besoin.
import { pinkNoise, misfireLoop, ambienceLoop, impulse, loopable, normalize } from './dsp.js';
import { BANDS, engineLoop, burnerLoop, crackleLoop, fireLoop, scrapeLoop } from './enginesynth.js';
import { SFX, SFX_RATE, renderSfx } from './sfx.js';
import { ZONES } from './zones.js';

const SR = 32000;
const LOOPS = {
  burner: () => burnerLoop(SR, 2.7, 51), crackle: () => crackleLoop(SR, 3.7, 23), fire: () => fireLoop(SR, 3.1, 77), scrape: () => scrapeLoop(SR, 1.9, 12), pink: () => normalize(loopable(pinkNoise(SR, 3.2, 3), SR * 0.2), 0.95),
};
BANDS.forEach((_, k) => { LOOPS['eng' + k] = () => engineLoop(SR, k); });

// Clé « famille:nom:options » -> { ch: [Float32Array], sr }. Appelé par le worker ou sur place.
export function renderKey(key) {
  const [kind, name, a, b] = key.split(':');
  if (kind === 'loop') return name === 'misfire' ? { ch: [misfireLoop(8000, 3.1, 8)], sr: 8000 } : { ch: [LOOPS[name]()], sr: SR };
  if (kind === 'sfx') return { ch: [renderSfx(name, +a)], sr: SFX_RATE };
  if (kind === 'amb') return { ch: [ambienceLoop(22050, +a, name, 40)], sr: 22050 };
  const z = ZONES[name]; // 'ir' : réponse d'un lieu, à la fréquence du contexte ; b = 1 : version courte
  return { ch: impulse(+a, +b ? { ...z, dur: Math.min(0.9, z.dur) } : z, 5 + name.length * 13), sr: +a };
}

export const loopKeys = () => ['misfire', ...Object.keys(LOOPS)].map((k) => 'loop:' + k);
export const sfxKeys = () => Object.keys(SFX).flatMap((k) => Array.from({ length: SFX[k].takes || 1 }, (_, i) => `sfx:${k}:${i}`));

const data = new Map(), waiting = new Map(); // partagés par tous les AudioSys de la page
let worker = null, dead = typeof Worker === 'undefined';

function deliver(key, d) {
  if (!data.has(key)) data.set(key, d);
  const w = waiting.get(key);
  waiting.delete(key);
  if (w) for (const f of w) f();
}

// Plus de worker (politique de sécurité, vieux navigateur) : le reste est rendu ici, un son à la fois.
function fallback() {
  dead = true; worker = null;
  const next = () => { const k = waiting.keys().next().value; if (k === undefined) return; deliver(k, data.get(k) || renderKey(k)); setTimeout(next, 30); };
  setTimeout(next, 0);
}

function request(keys) {
  const todo = keys.filter((k) => !data.has(k) && !waiting.has(k));
  if (!todo.length) return;
  for (const k of todo) waiting.set(k, []);
  if (!dead && !worker) {
    try {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => deliver(e.data.key, e.data);
      worker.onerror = fallback;
    } catch (e) { worker = null; }
  }
  if (worker) worker.postMessage(todo); else fallback();
}

// Demande d'avance les sons communs à toutes les courses (dès le chargement de la page).
export function preload() { if (!dead) request([...sfxKeys().filter((k) => /:ui/.test(k)), ...loopKeys(), ...sfxKeys()]); }

export class Bank {
  constructor(ctx, sync) { this.ctx = ctx; this.sync = sync; this.buffers = new Map(); }

  // Tampon prêt à jouer, tout de suite (rendu sur place s'il manque encore).
  now(key) {
    let b = this.buffers.get(key);
    if (b) return b;
    if (!data.has(key)) deliver(key, renderKey(key));
    const d = data.get(key);
    b = this.ctx.createBuffer(d.ch.length, d.ch[0].length, d.sr);
    d.ch.forEach((c, k) => b.copyToChannel(c, k));
    if (!key.startsWith('ir')) this.buffers.set(key, b);
    return b;
  }

  has(key) { return data.has(key); }

  // Appelle fn(tampon) dès que le son est prêt, sans jamais bloquer l'image.
  when(key, fn) {
    if (this.sync || data.has(key)) { fn(this.now(key)); return; }
    request([key]);
    waiting.get(key).push(() => fn(this.now(key)));
  }

  // Boucle prête à brancher ; elle démarre quand son tampon arrive. frac : départ dans la boucle (0..1).
  loop(name, frac = 0) {
    const s = this.ctx.createBufferSource();
    s.loop = true;
    this.when('loop:' + name, (b) => { s.buffer = b; s.start(0, frac * b.duration); });
    return s;
  }
}
