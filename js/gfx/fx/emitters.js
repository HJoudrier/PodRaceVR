// Bibliothèque d'effets déclarative (à la manière d'un éditeur de particules) : TYPES décrit l'aspect et la physique d'une particule,
// SYSTEMS assemble des émetteurs. Rien n'est codé en dur ailleurs : ajouter un effet = ajouter des lignes ici.
//
// TYPES : layer  0 fumée, 1 explosion, 2 flammes (planches), -1 lueur ronde, -2 trait étiré, -3 anneau, -4 brûlure au sol
//   size [début, fin, exposant]   alpha [opacité, montée, descente]   frames [première, dernière, images/s (boucle si > 0)]
//   phys [frottement, gravité, part du vent, turbulence]   bounce (rebond au sol, trajectoire balistique)   swirl (rayon du tourbillon)
//   emit (émission HDR)   lit (éclairée par le ciel et le soleil ; sinon additive)   spin   stretch (s de traînée)   flat (couchée au sol)
//   c0, c1 : couleurs de début et de fin (pour les flammes : cœur et bord)
const D = { layer: -1, size: [1, 1, 1], alpha: [1, 0.05, 1], frames: [0, 63, 0], phys: [1, 0, 0, 0], bounce: 0, swirl: 0, emit: 0, lit: 0, spin: 0, stretch: 0, flat: 0, turn: 1, c0: 0xffffff, c1: 0xffffff };
export const TYPES = {
  spark: { ...D, layer: -2, size: [0.055, 0.02, 1], alpha: [1, 0.0, 0.6], phys: [0, 26, 0, 0], bounce: 0.42, emit: 26, stretch: 0.028, c0: 0xfff0c0, c1: 0xff4a08 },
  ember: { ...D, layer: -1, size: [0.10, 0.03, 1], alpha: [1, 0.05, 1], phys: [1.4, -3, 1, 2.2], emit: 14, c0: 0xffc070, c1: 0xff2a04 },
  glow: { ...D, layer: -1, size: [1, 1.5, 0.5], alpha: [0.85, 0.0, 2.2], phys: [0, 0, 0, 0], emit: 5 },
  ring: { ...D, layer: -3, size: [1, 13, 0.45], alpha: [0.55, 0.0, 1.6], phys: [0, 0, 0, 0], emit: 2.2, flat: 1, c0: 0xffd9a8, c1: 0xff9040 },
  blast: { ...D, layer: 1, size: [3.2, 8.5, 0.32], alpha: [1, 0.0, 0.7], frames: [1, 40, 0], phys: [2.6, -2.5, 0.3, 0.3], emit: 26, lit: 1, spin: 0.25, c0: 0xffd890, c1: 0xff2c04 },
  soot: { ...D, layer: 1, size: [4.5, 12, 0.5], alpha: [0.85, 0.10, 1.3], frames: [30, 63, 0], phys: [1.5, -1.6, 0.8, 0.7], emit: 5, lit: 1, spin: 0.15, c0: 0xff9040, c1: 0xff1c02 },
  flame: { ...D, layer: 2, size: [1.0, 1.5, 0.7], alpha: [1, 0.10, 1.1], frames: [0, 63, 46], phys: [2.2, -5, 0.3, 0.4], emit: 20, lit: 1, turn: 0.10, c0: 0xffcf80, c1: 0xff3006 },
  smoke: { ...D, layer: 0, size: [0.9, 5.2, 0.6], alpha: [0.75, 0.06, 1.3], frames: [4, 63, 0], phys: [1.5, -1.6, 0.9, 0.5], lit: 1, spin: 0.35, c0: 0x2a2624, c1: 0x4a4542 },
  haze: { ...D, layer: 0, size: [0.8, 4.6, 0.6], alpha: [0.42, 0.08, 1.3], frames: [6, 63, 0], phys: [1.5, -1.3, 0.9, 0.5], lit: 1, spin: 0.35, c0: 0x9a948c, c1: 0xb8b2aa },
  steam: { ...D, layer: 0, size: [0.35, 2.6, 0.6], alpha: [0.38, 0.05, 1.5], frames: [8, 63, 0], phys: [2.4, -2.2, 0.8, 0.4], lit: 1, spin: 0.5, c0: 0xf0f4f8, c1: 0xffffff },
  dust: { ...D, layer: 0, size: [1.3, 6.8, 0.55], alpha: [0.46, 0.09, 1.6], frames: [2, 60, 0], phys: [1.3, -0.35, 0.8, 0.6], lit: 1, spin: 0.4 },
  vortex: { ...D, layer: 0, size: [0.9, 4.4, 0.6], alpha: [0.40, 0.12, 1.5], frames: [10, 63, 0], phys: [1.0, -0.6, 0.7, 0.3], swirl: 1.5, lit: 1, spin: 1.6 },
  downwash: { ...D, layer: 0, size: [0.6, 3.6, 0.5], alpha: [0.34, 0.10, 1.5], frames: [4, 56, 0], phys: [2.4, 0, 0.5, 0.3], lit: 1, spin: 0.6 },
  grit: { ...D, layer: -2, size: [0.035, 0.03, 1], alpha: [0.9, 0.0, 0.8], phys: [0, 22, 0, 0], bounce: 0.25, lit: 1, stretch: 0.014 },
  splash: { ...D, layer: 0, size: [0.7, 4.0, 0.5], alpha: [0.75, 0.03, 1.5], frames: [0, 44, 0], phys: [0.7, 11, 0.4, 0.2], lit: 1, spin: 0.3, c0: 0xf4f8fa, c1: 0xffffff },
  drop: { ...D, layer: -2, size: [0.05, 0.04, 1], alpha: [0.8, 0.0, 0.7], phys: [0, 24, 0, 0], bounce: 0.01, lit: 1, stretch: 0.03, c0: 0xffffff, c1: 0xffffff },
  scorch: { ...D, layer: -4, size: [2.4, 2.8, 0.3], alpha: [0.85, 0.01, 0.5], phys: [0, 0, 0, 0], lit: 1, flat: 1, c0: 0x0c0a09, c1: 0x14110f },
};
export const TYPE_NAMES = Object.keys(TYPES);

// SYSTEMS : liste d'émetteurs { type, n (salve) | rate + dur (continu), life [min, max], at (dispersion m), speed [min, max],
//   up (biais vertical), dir (part de la direction fournie), inherit (part de la vitesse fournie), scale [min, max], ring (départ horizontal) }
export const SYSTEMS = {
  sparks: [{ type: 'spark', n: 1, life: [0.35, 1.0], speed: [0.15, 1], up: 0.35, dir: 0.6, inherit: 1, scale: [0.6, 1.5] }],
  flash: [{ type: 'glow', n: 1, life: [0.12, 0.12] }],
  impact: [
    { type: 'dust', n: 5, life: [0.7, 1.4], at: 0.6, speed: [3, 9], up: 0.5, inherit: 0.2, scale: [0.6, 1.0] },
    { type: 'grit', n: 14, life: [0.5, 1.2], speed: [5, 17], up: 0.7, inherit: 0.25, scale: [0.7, 1.8] },
  ],
  landing: [
    { type: 'dust', n: 12, life: [0.8, 1.7], at: 1.0, speed: [8, 20], ring: 1, up: 0.12, inherit: 0.3, scale: [0.6, 1.1] },
    { type: 'grit', n: 14, life: [0.4, 1.0], speed: [6, 18], up: 0.6, inherit: 0.4, scale: [0.7, 1.6] },
  ],
  splash: [
    { type: 'splash', n: 12, life: [0.7, 1.5], at: 1.6, speed: [4, 15], up: 1.1, scale: [0.8, 1.7] },
    { type: 'drop', n: 44, life: [0.7, 1.7], at: 1.0, speed: [7, 20], up: 1.1, scale: [0.6, 1.8] },
    { type: 'ring', n: 1, life: [0.9, 0.9], scale: [0.7, 0.7] },
  ],
  explosion: [
    { type: 'glow', n: 1, life: [0.30, 0.30], scale: [26, 26] },
    { type: 'ring', n: 1, life: [0.55, 0.55], scale: [1.6, 1.6] },
    { type: 'blast', n: 9, life: [1.0, 1.9], at: 2.6, speed: [3, 15], up: 0.35, inherit: 0.5, scale: [0.6, 1.25] },
    { type: 'soot', n: 9, life: [2.2, 4.0], at: 2.8, speed: [2, 10], up: 0.6, inherit: 0.35, scale: [0.6, 1.15] },
    { type: 'dust', n: 14, life: [1.2, 2.6], at: 1.4, speed: [14, 34], ring: 1, up: 0.05, inherit: 0.1, scale: [0.8, 1.5] },
    { type: 'spark', n: 70, life: [0.6, 1.8], speed: [12, 48], up: 0.4, inherit: 0.5, scale: [0.9, 2.4] },
    { type: 'ember', n: 26, life: [1.2, 3.4], at: 3, speed: [2, 12], up: 0.9, inherit: 0.2, scale: [0.7, 1.8] },
  ],
  // foyer persistant à l'endroit de l'explosion
  wreckfire: [
    { type: 'flame', rate: 13, dur: 3.4, life: [0.6, 1.1], at: 1.7, speed: [0.5, 2], up: 1, scale: [1.2, 2.6] },
    { type: 'soot', rate: 4.5, dur: 6, life: [2.4, 4.0], at: 1.5, speed: [1, 3], up: 1.6, scale: [0.5, 0.9] },
    { type: 'ember', rate: 9, dur: 5, life: [1, 2.4], at: 2, speed: [1, 5], up: 1.6, scale: [0.6, 1.2] },
  ],
  burning: [
    { type: 'flame', n: 1, life: [0.28, 0.5], at: 0.22, speed: [0.4, 2.2], up: 0.5, inherit: 0.86, scale: [1.0, 1.7] },
    { type: 'ember', n: 0.35, life: [0.4, 1.1], at: 0.3, speed: [1, 6], up: 0.4, inherit: 0.6, scale: [0.5, 1.1] },
  ],
  smoke: [{ type: 'smoke', n: 1, life: [0.9, 1.9], at: 0.2, speed: [0.5, 2.6], up: 0.6, inherit: 0.72, scale: [0.7, 1.1] }],
  haze: [{ type: 'haze', n: 1, life: [0.7, 1.4], at: 0.2, speed: [0.4, 2.2], up: 0.5, inherit: 0.74, scale: [0.6, 1.0] }],
  steam: [{ type: 'steam', n: 1, life: [0.4, 0.9], at: 0.1, speed: [2, 5], up: 1.2, inherit: 0.8, scale: [0.6, 1.2] }],
  dust: [{ type: 'dust', n: 1, life: [0.8, 1.8], at: 1.3, speed: [1, 5], up: 0.4, inherit: 0.24, scale: [0.55, 1.0] }],
  vortex: [{ type: 'vortex', n: 1, life: [1.0, 1.9], at: 0.4, speed: [0.5, 2], up: 0.5, inherit: 0.16, scale: [0.6, 1.0] }],
  downwash: [{ type: 'downwash', n: 1, life: [0.5, 1.1], at: 0.8, speed: [7, 15], ring: 1, up: 0.03, inherit: 0.4, scale: [0.6, 1.1] }],
  grit: [{ type: 'grit', n: 1, life: [0.4, 0.9], at: 1.0, speed: [2, 9], up: 1.0, inherit: 0.45, scale: [0.7, 1.7] }],
  trail: [{ type: 'smoke', n: 1, life: [0.9, 1.9], at: 0.1, speed: [0.2, 1], up: 1, inherit: 0.12, scale: [0.35, 0.65] }],
  trailfire: [{ type: 'flame', n: 1, life: [0.3, 0.55], at: 0.1, speed: [0.2, 1], up: 0.6, inherit: 0.5, scale: [0.8, 1.5] }],
  muzzle: [
    { type: 'glow', n: 1, life: [0.09, 0.09], scale: [3.4, 3.4] },
    { type: 'spark', n: 7, life: [0.12, 0.35], speed: [6, 26], dir: 1.4, scale: [0.6, 1.2] },
    { type: 'steam', n: 2, life: [0.4, 0.8], speed: [1, 5], dir: 1.2, scale: [0.6, 1.1] },
  ],
  jetember: [
    { type: 'ember', n: 1, life: [0.4, 1.1], at: 0.7, speed: [0.1, 0.35], dir: 0.75, scale: [0.9, 2.2] },
    { type: 'smoke', n: 0.3, life: [0.8, 1.5], at: 0.5, speed: [0.05, 0.15], dir: 0.5, scale: [0.6, 0.9] },
  ],
  pilotlight: [{ type: 'flame', n: 1, life: [0.2, 0.4], at: 0.25, speed: [0.05, 0.12], dir: 0.35, scale: [0.9, 1.6] }],
};
