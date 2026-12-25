// 6 circuits « Sensations fortes » : tracés en trois dimensions (voir js/spatial/spatialTrack.js). La piste s'y referme en
// tube, s'enroule sur un cylindre, vrille, boucle, plonge ou s'interrompt au-dessus du vide.
// points = [x, y, z, largeur, 0] ; les positions des sections, plaques (pads) et obstacles (movers) sont des indices de point.

const PI2 = Math.PI * 2;
const fix = (v) => Math.round(v * 10) / 10;
const pt = (x, y, z, w) => [fix(x), fix(y), fix(z), w, 0];
const road = (base, line, dark, extra = {}) => ({ base, speckDark: 'rgba(0,0,0,0.18)', speckLight: 'rgba(255,255,255,0.08)', rippleDark: 'rgba(0,0,0,0.16)', rippleLight: 'rgba(255,255,255,0.08)', groove: 'rgba(0,0,0,0.2)', kerbA: line, kerbB: dark, line, ...extra });
// Habillage commun : piste suspendue, bordée de barrières lumineuses, sans relief ni décor de canyon.
const deck = (c, light, extra) => ({
  edge: 'rails', poles: false, wallStyle: 'city', railColor: light,
  facade: { wall: c, window: 0x2a3448, lit: light, roof: c, winW: 5, winH: 4, glow: 0.5 },
  strata: [c], plateau: c, archStone: { strata: [c, c], top: c, bandH: 2 }, archClay: { strata: [c, c], top: c, bandH: 2, smooth: true },
  mountains: { color: c, style: 'none', height: 1 }, props: [], moons: [],
  raiders: { name: 'MERCENAIRE', robe: 0x4a4e58, sash: light, head: 0x8a8e98 },
  ...extra,
});

// ------------------------------------------------------------------- tracés
const mobius = () => {
  const n = 14, out = [];
  for (let k = 0; k < 2 * n; k++) {
    const a = (k / n) * PI2, r = 640 * (1 - 0.185 * Math.cos(2 * a) + 0.05 * (1 - Math.cos(3 * a)) * Math.sin(a));
    out.push(pt(r * Math.cos(a), 70 * (1 - Math.cos(a)) + 14 * (1 - Math.cos(3 * a)) * (1 - Math.cos(a)), r * Math.sin(a), 42));
  }
  return out;
};
const spine = () => {
  const n = 22, out = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * PI2, r = 800 * (1 - 0.17 * Math.cos(2 * a) + 0.09 * Math.sin(3 * a) * (1 - Math.cos(a)));
    out.push(pt(r * Math.cos(a) * 1.05, 230 + 34 * Math.sin(3 * a) * (1 - Math.cos(a)) - 20 * (1 - Math.cos(a)), r * Math.sin(a) * 1.15, 40));
  }
  return out;
};
const eight = () => {
  const n = 24, out = [];
  for (let k = 0; k < n; k++) { const a = (k / n) * PI2; out.push(pt(900 * Math.sin(a), 118 + 46 * Math.cos(a) + 20 * Math.sin(2 * a) * Math.sin(a), 470 * Math.sin(2 * a) * (1 + 0.16 * Math.cos(a)), 40)); }
  return out;
};

export const SPATIAL = [
  // ----------------------------------------------------------------- NEREVOSS
  {
    id: 'nerevoss', name: 'Artère Abyssale', planet: 'Nerevoss', spatial: true,
    desc: 'Un tube de verre au fond de l\'océan : roulez au mur, au plafond, où vous voulez. Seule la vitesse vous y tient. Gare aux hélices !',
    style: 'rapide',
    points: [
      [0, 0, 0, 46, 0], [0, 0, 200, 46, 0], [-20, -10, 440, 46, 0], [-160, -50, 680, 46, 0], [-420, -100, 760, 46, 0], [-660, -120, 600, 46, 0], [-700, -60, 330, 46, 0],
      [-900, 10, 130, 46, 0], [-1180, 20, 180, 46, 0], [-1400, -60, 20, 46, 0], [-1380, -140, -250, 46, 0], [-1130, -150, -400, 46, 0], [-900, -60, -290, 46, 0],
      [-660, 30, -330, 46, 0], [-560, 60, -590, 46, 0], [-330, 20, -800, 46, 0], [-60, -20, -720, 46, 0], [10, 0, -480, 46, 0], [0, 0, -230, 46, 0],
    ],
    sections: [{ type: 'tube', from: 1.1, to: 9.7, radius: 17, ramp: 180, glass: true }, { type: 'tube', from: 9.9, to: 17.2, radius: 17, ramp: 180, glass: true }],
    movers: [
      { type: 'fan', at: 3.6, arms: 3, w: 0.55 }, { type: 'fan', at: 5.6, arms: 3, w: -0.7 }, { type: 'fan', at: 7.5, arms: 4, w: 0.5, count: 2, spacing: 150 },
      { type: 'fan', at: 11.7, arms: 3, w: 0.8 }, { type: 'fan', at: 13.4, arms: 4, w: -0.6, count: 2, spacing: 140 }, { type: 'fan', at: 15.4, arms: 5, w: 0.45 },
    ],
    pads: [{ at: 2.6, lat: 0 }, { at: 4.6, lat: 0.95 }, { at: 6.6, lat: -0.5 }, { at: 8.4, lat: 0.5 }, { at: 12.6, lat: 1 }, { at: 14.6, lat: -0.35 }, { at: 16.2, lat: 0.3 }],
    theme: deck(0x3a4a58, 0x4affd8, {
      // Abysse : presque noir, bleu-vert ; toute la lumière vient de la vie et des machines.
      time: { label: 'Nuit abyssale', az: 30, el: 62, kelvin: 9000, lux: 9000, ev: -1.4 },
      atmosphere: { rayleigh: [2, 9, 15], mie: 9, mieColor: [0.25, 0.85, 1], mieG: 0.6, fog: { visibility: 900, height: 900, air: 0.5 }, clouds: { cover: 0, cirrus: 0, density: 0 } },
      grade: { fixed: 1.2, ev: 0.2, temp: -0.35, contrast: 1.1, saturation: 1.12, shadows: 0x2a6a90, highlights: 0xc8fff0 },
      layers: { ground: 'mud', groundAlt: 'rock', road: 'metalPainted', wall: 'metal', plateau: 'metal', arch: 'metal', tunnel: 'metal', rock: 'rock' },
      underwater: 0x1a8a90, murk: { dense: 0.5, near: 10, light: 0.07 }, fill: { color: 0x4aa8b8, k: 0.35 },
      skyTop: 0x04202e, skyHorizon: 0x0a4a58, suns: [], stars: 0,
      ground: { base: 0x24404a, dark: 0x142a32, light: 0x3a5a5e }, elevated: { floorY: -240, pylons: true, pylonColor: 0x3a5058, deckColor: 0x3e5560 },
      road: road('#4a5c66', '#4affd8', '#1a2c34'), hoops: { every: 48, frame: 0x54707c, light: 0x4affd8, portal: false }, tubeGlass: 0x7adfff, padColor: 0xffb03a,
      movers: { body: 0x5a6c74, warn: 0xd88a2a, glow: 0xff5a3a }, markerColors: [0x4affd8, 0x1a2c34],
      stands: { a: 0x54707c, b: 0x3a5058, awnings: [0x4affd8, 0xffb03a] }, gantry: { frame: 0x54707c, cap: 0x24343c, beam: 0x3a5058, banner: 0x1a9a90 },
      weather: 'spores', panorama: 'abyss',
    }),
  },

  // ----------------------------------------------------------------- ORBÉA
  {
    id: 'orbea', name: 'Ruban de Möbius', planet: 'Orbéa', spatial: true, magnet: true, ribbon: 1.25,
    desc: 'Un ruban aimanté en orbite, tordu d\'un demi-tour : un tour de course passe sur ses deux faces. En bas, en haut ? Il n\'y en a plus.',
    style: 'mixte', points: mobius(), bankMax: 0.55,
    sections: [{ type: 'twist', from: 4.6, to: 9.4, turns: 0.5 }, { type: 'twist', from: 18.6, to: 23.4, turns: 0.5 }],
    movers: [
      { type: 'arc', at: 2.2, period: 2.6 }, { type: 'arc', at: 5.2, period: 2.4, count: 2, spacing: 170 }, { type: 'rock', at: 8.2, r: 6, amp: 0.6, period: 7, count: 3, spacing: 110, fly: true },
      { type: 'arc', at: 11.2, period: 2.8, count: 2, spacing: 150 }, { type: 'rock', at: 15.7, r: 5.5, amp: 0.55, period: 6, count: 3, spacing: 120, fly: true },
      { type: 'arc', at: 18.4, period: 2.3, count: 3, spacing: 160 }, { type: 'rock', at: 22.6, r: 7, amp: 0.5, period: 8, count: 2, spacing: 150, fly: true }, { type: 'arc', at: 25.2, period: 2.6 },
    ],
    pads: [{ at: 1.4, lat: 0 }, { at: 4.4, lat: 0.5 }, { at: 7.2, lat: -0.5 }, { at: 10.3, lat: 0 }, { at: 15.2, lat: 0 }, { at: 17.6, lat: -0.5 }, { at: 21.4, lat: 0.5 }, { at: 24.4, lat: 0 }],
    theme: deck(0xa8b0bc, 0x5ab4ff, {
      // L'espace : soleil cru sans air, ombres noires, la géante aux anneaux pour seule lampe d'appoint.
      time: { label: 'Orbite haute', az: 62, el: 34, kelvin: 5700, ev: -0.2 },
      atmosphere: { rayleigh: [0.05, 0.05, 0.08], mie: 0.01, mieColor: [1, 1, 1], mieG: 0.7, fog: { visibility: 4000000, height: 10, air: 0.001 }, clouds: { cover: 0, cirrus: 0, density: 0 } },
      grade: { fixed: 1, ev: 0, temp: 0, contrast: 1.12, saturation: 1.08, shadows: 0x5a78c8, highlights: 0xfff2e0 },
      layers: { ground: 'metal', groundAlt: 'metal', road: 'metalPainted', wall: 'metal', plateau: 'metal', arch: 'metal', tunnel: 'metal', rock: 'rock' },
      fill: { color: 0xc8a890, k: 0.34 },
      skyTop: 0x05060c, skyHorizon: 0x090c18, suns: [{ color: 0xffffff, size: 0.7 }], stars: 1,
      planet: { az: -24, el: 9, size: 0.62, color: 0xe8b87a, color2: 0x9a5a48, bands: true, ring: true, kind: 'gas' },
      moons: [{ az: 34, el: 21, size: 0.05, color: 0xc8ccd8, color2: 0x8a90a0, kind: 'rock' }],
      ground: { base: 0x20242c, dark: 0x101218, light: 0x303642 }, elevated: { floorY: -900, pylons: false, deckColor: 0x8a94a4, void: true },
      road: road('#5a6474', '#5ab4ff', '#e8ecf2'), hoops: { every: 150, frame: 0xc0c8d4, light: 0x5ab4ff, height: 19, portal: true }, padColor: 0xffc23a,
      movers: { body: 0x98a2b0, warn: 0xe0a030, glow: 0x7ab8ff, stone: 0x8a8078 }, markerColors: [0x5ab4ff, 0xe8ecf2],
      stands: { a: 0xb8c0cc, b: 0x8a94a4, awnings: [0x5ab4ff, 0xe86a3a] }, gantry: { frame: 0xc0c8d4, cap: 0x4a5464, beam: 0x98a2b0, banner: 0x2a6ac0 },
      traffic: { count: 26, colors: [0xe86a3a, 0xe8ecf2, 0x5ab4ff] }, panorama: 'orbit',
    }),
  },

  // ----------------------------------------------------------------- CASCAVEL
  {
    id: 'cascavel', name: 'Chute Libre', planet: 'Cascavel', spatial: true,
    desc: 'Du haut des plus grandes cascades connues, la piste tombe à pic : 390 m de chute, un looping, un mur à la verticale et un vol au-dessus du fleuve.',
    style: 'mixte',
    points: [
      [0, 430, 0, 44, 0], [0, 430, 200, 44, 0], [30, 426, 430, 42, 0], [180, 420, 620, 40, 0], [420, 414, 670, 40, 0], [650, 409, 590, 40, 0], [835, 402, 520, 40, 0],
      [945, 325, 494, 40, 0], [985, 195, 488, 40, 0], [1050, 70, 484, 42, 0], [1210, 14, 480, 42, 0], [1460, 11, 470, 42, 0], [1720, 14, 430, 42, 0], [1950, 26, 290, 42, 0],
      [2000, 46, 30, 42, 0], [1850, 58, -200, 42, 0], [1570, 74, -320, 42, 0], [1290, 132, -400, 40, 0], [1020, 214, -470, 40, 0], [760, 298, -420, 40, 0], [520, 372, -490, 40, 0],
      [260, 418, -560, 42, 0], [50, 430, -430, 44, 0], [0, 430, -210, 44, 0],
    ],
    sections: [
      { type: 'dive', from: 5.7, to: 10.2 }, { type: 'loop', at: 11.1, radius: 44, shift: 58, blend: 200 },
      { type: 'wall', from: 12.5, to: 15.2, angle: 62, ramp: 170 }, { type: 'gap', at: 16.1, len: 120, vref: 105, rise: 0.4 },
    ],
    movers: [
      { type: 'rock', at: 2.7, lat: [-0.5, 0.45, 0], r: 4.5, count: 3, spacing: 95 }, { type: 'rock', at: 7.4, lat: [0.5, -0.45, 0.1], r: 5, count: 3, spacing: 70, amp: 0.3, period: 5 },
      { type: 'pendulum', at: 13.3, amp: 0.55, period: 4.4 }, { type: 'pendulum', at: 14.4, amp: 0.6, period: 3.8 }, { type: 'rock', at: 18.4, lat: [0.5, -0.5, 0.35, -0.3], r: 4.5, count: 4, spacing: 105 },
    ],
    pads: [{ at: 5.5, lat: 0 }, { at: 10.4, lat: 0, half: 7 }, { at: 12.4, lat: 0.4 }, { at: 15.6, lat: 0 }, { at: 17.6, lat: -0.4 }, { at: 19.7, lat: 0.4 }],
    theme: deck(0x8a8a78, 0xffa63a, {
      // Fin d'après-midi tropicale : falaises vertes à contre-jour, embruns dorés.
      time: { label: 'Après-midi doré', az: 48, el: 27, kelvin: 5300 },
      atmosphere: { rayleigh: [6, 13.5, 32], mie: 2.4, mieColor: [1, 0.93, 0.8], mieG: 0.76, fog: { visibility: 6500, height: 160, air: 5 }, clouds: { cover: 0.42, cirrus: 0.5, density: 0.9 }, mist: 0.6 },
      grade: { ev: 0, temp: 0.08, contrast: 1.08, saturation: 1.08, shadows: 0x7a9ac0, highlights: 0xfff0d0 },
      layers: { ground: 'grass', groundAlt: 'rock', road: 'concrete', wall: 'cliff', plateau: 'grass', arch: 'metalPainted', tunnel: 'metal', rock: 'rock' },
      skyTop: 0x3f78b8, skyHorizon: 0xdfe4d4, suns: [{ color: 0xfff2d8, size: 1.1 }], stars: 0,
      ground: { base: 0x4a6a34, dark: 0x33502a, light: 0x6a8a44 }, elevated: { floorY: -14, pylons: true, pylonColor: 0x9a968a, deckColor: 0x8a8a80 },
      water: { level: 0, color: 0x2a8078, deep: 0x0a2c2e, waves: 0.5, chop: 0.6, foam: 0.6 },
      road: road('#8f8e86', '#ffa63a', '#f2efe6'), hoops: { every: 170, frame: 0x8a8a80, light: 0xffa63a, height: 18, portal: true }, padColor: 0x3ad8ff,
      movers: { body: 0x6a6a62, warn: 0xe08a2a, glow: 0xff6a2a, stone: 0x6a6a56, stoneLayer: 'rock' }, markerColors: [0xffa63a, 0xf2efe6],
      stands: { a: 0xc8c2b0, b: 0x9a968a, awnings: [0xffa63a, 0x2a8a90] }, gantry: { frame: 0xb0aa98, cap: 0x5a5a52, beam: 0x8a8a80, banner: 0xd87020 },
      props: [{ type: 'jungleTree', count: 420, band: [16, 260], scale: [18, 42] }, { type: 'jungleTree', count: 90, place: 'far', scale: [26, 52], far: [500, 1500] }, { type: 'bush', count: 260, band: [6, 120], scale: [2, 6] }],
      panorama: 'falls',
    }),
  },

  // ----------------------------------------------------------------- OSSUARIA
  {
    id: 'ossuaria', name: 'Dos du Léviathan', planet: 'Ossuaria', spatial: true,
    desc: 'La piste s\'enroule autour de la colonne vertébrale d\'un colosse pétrifié : on roule dessus, sur les flancs, et même dessous si l\'on va assez vite.',
    style: 'technique', points: spine(), bankMax: 0.7,
    sections: [{ type: 'spine', from: 1.7, to: 9.3, radius: 17, ramp: 170 }, { type: 'gap', at: 10.4, len: 130, vref: 110, rise: 0.4 }, { type: 'spine', from: 11.9, to: 20.2, radius: 15, ramp: 170 }],
    movers: [
      { type: 'rib', at: 2.6, lat: [0.68, -0.68], count: 46, spacing: 33 }, { type: 'rib', at: 12.7, lat: [0.68, -0.68], count: 54, spacing: 33 },
      { type: 'spike', at: 3.0, lat: [0, 0.33, -0.33, 0.12, -0.2], r: 2.8, h: 17, count: 5, spacing: 75 }, { type: 'spike', at: 4.9, lat: [0, 0.25, -0.25], r: 3.4, h: 22, count: 6, spacing: 62 },
      { type: 'spike', at: 7.0, lat: [0.1, -0.3, 0.45, -0.08, 0.3], r: 3, h: 18, count: 6, spacing: 58 }, { type: 'spike', at: 13.2, lat: [0, 0.3, -0.3, 0.1], r: 3, h: 18, count: 6, spacing: 66 },
      { type: 'spike', at: 15.3, lat: [-0.12, 0.2, 0.5, -0.35], r: 3.3, h: 21, count: 7, spacing: 56 }, { type: 'spike', at: 17.4, lat: [0, -0.22, 0.22], r: 3, h: 18, count: 6, spacing: 70 },
    ],
    pads: [{ at: 1.4, lat: 0 }, { at: 4.5, lat: 0.4 }, { at: 6.3, lat: -0.35 }, { at: 9.6, lat: 0, half: 7 }, { at: 12.9, lat: 0.3 }, { at: 14.8, lat: -0.4 }, { at: 16.9, lat: 0.4 }, { at: 19, lat: 0 }],
    theme: deck(0xd8cbb0, 0xff6a5a, {
      // Aube rouge au-dessus d'une mer de nuages : os ivoire contre ciel pourpre.
      time: { label: 'Aube rouge', az: 24, el: 9, kelvin: 4700, ev: -0.5 },
      atmosphere: { rayleigh: [10, 9, 26], mie: 2.4, mieColor: [1, 0.66, 0.5], mieG: 0.75, absorb: [0.4, 7, 3], fog: { visibility: 6500, height: 90, air: 5 }, clouds: { cover: 0.34, cirrus: 0.9, alt: 2.4, density: 0.8 } },
      grade: { ev: 0, temp: 0.08, contrast: 1.1, saturation: 1.05, shadows: 0x7a5aa0, highlights: 0xffd0a0 },
      layers: { ground: 'concrete', groundAlt: 'concrete', road: 'salt', wall: 'concrete', plateau: 'concrete', arch: 'rock', tunnel: 'metal', rock: 'rock' },
      skyTop: 0x4a2a5a, skyHorizon: 0xe88a5a, suns: [{ color: 0xffd0a0, size: 1.5 }], stars: 0.4,
      moons: [{ az: -46, el: 30, size: 0.09, color: 0xd8b8a8, color2: 0x9a6a70, kind: 'rock' }],
      ground: { base: 0xf0b8a0, dark: 0xd89a90, light: 0xffd8c0 }, elevated: { floorY: -260, pylons: false, deckColor: 0xc8b898 }, clouds: { y: 20, color: 0xffd0b8, color2: 0xc87a90 },
      road: road('#cfc2a4', '#ff6a5a', '#8a7a5a', { speckDark: 'rgba(90,60,30,0.16)', groove: 'rgba(90,60,30,0.2)' }), hoops: { every: 90, frame: 0xe0d4b8, light: 0xff6a5a, height: 18, portal: false, halo: false }, padColor: 0x4affc8,
      movers: { body: 0xb0a488, warn: 0xd8702a, glow: 0xff5a3a, stone: 0xeadfc4, stoneLayer: 'salt' }, markerColors: [0xff6a5a, 0xe0d4b8],
      stands: { a: 0xe0d4b8, b: 0xb0a488, awnings: [0xff6a5a, 0x8a4a80] }, gantry: { frame: 0xd8cbb0, cap: 0x8a7a5a, beam: 0xb0a488, banner: 0xc83a3a },
      panorama: 'bones',
    }),
  },

  // ----------------------------------------------------------------- CHRONAXIS
  {
    id: 'chronaxis', name: 'Horlogerie Titanesque', planet: 'Chronaxis', spatial: true,
    desc: 'Un huit au cœur d\'une horloge grande comme une ville : balanciers, presses et portes battent la mesure. Deux vrilles complètes en prime.',
    style: 'technique', points: eight(), bankMax: 0.75,
    sections: [{ type: 'twist', from: 6.9, to: 9.4, turns: 1 }, { type: 'twist', from: 17.8, to: 20.2, turns: -1 }],
    movers: [
      { type: 'pendulum', at: 1.6, amp: 0.6, period: 4.2, r: 5.5, count: 3, spacing: 105 }, { type: 'press', at: 4.1, period: 3.4, count: 2, spacing: 120 }, { type: 'door', at: 6.3, gap: 9, amp: 0.45, period: 5 },
      { type: 'pendulum', at: 10.1, amp: 0.62, period: 3.6, r: 5, count: 3, spacing: 95 }, { type: 'press', at: 12.6, period: 3.1, count: 3, spacing: 110 }, { type: 'door', at: 15.2, gap: 9, amp: 0.5, period: 4.4, count: 2, spacing: 150 },
      { type: 'pendulum', at: 17, amp: 0.6, period: 4, r: 5.5, count: 2, spacing: 100 }, { type: 'press', at: 21, period: 3.3 },
    ],
    pads: [{ at: 1.1, lat: 0 }, { at: 3.6, lat: 0.5 }, { at: 6.7, lat: 0 }, { at: 9.6, lat: -0.5 }, { at: 11.6, lat: 0 }, { at: 14.5, lat: 0.5 }, { at: 17.6, lat: 0 }, { at: 20.5, lat: -0.5 }],
    theme: deck(0x8a6a3e, 0xffb84a, {
      // Forge : pénombre fumeuse, éclairage par le bas du métal en fusion, laiton chaud contre acier bleu.
      time: { label: 'Nuit de forge', az: -34, el: 24, kelvin: 7800, lux: 22000, ev: -1 },
      atmosphere: { rayleigh: [6, 7, 11], mie: 6, mieColor: [1, 0.66, 0.4], mieG: 0.68, absorb: [0.4, 3, 6], fog: { visibility: 3000, height: 170, air: 5 }, clouds: { cover: 0.7, density: 1.4, cirrus: 0.2, tint: [0.7, 0.55, 0.45], sunThrough: 0.4 }, heat: 1 },
      grade: { fixed: 1.35, ev: 0.25, temp: 0.05, contrast: 1.1, saturation: 1, shadows: 0x4a5a80, highlights: 0xffcf90 },
      layers: { ground: 'metalRusty', groundAlt: 'rock', road: 'metalPainted', wall: 'metalRusty', plateau: 'metal', arch: 'metal', tunnel: 'metal', rock: 'rock' },
      skyTop: 0x2a2430, skyHorizon: 0xa8603a, suns: [], stars: 0,
      ground: { base: 0x2e2620, dark: 0x1a1512, light: 0x443830 }, elevated: { floorY: -30, pylons: true, pylonColor: 0x6a5236, deckColor: 0x7a6040 },
      water: { level: 0, color: 0xff6a14, lava: true, glow: 6 },
      road: road('#5a5148', '#ffb84a', '#2c241c'), hoops: { every: 130, frame: 0xa87e42, light: 0xffb84a, height: 20, portal: true }, padColor: 0x4ad8ff,
      movers: { body: 0x6a5c4c, warn: 0xc8923a, glow: 0xff5a1a }, markerColors: [0xffb84a, 0x2c241c],
      stands: { a: 0x8a6e48, b: 0x5e4a32, awnings: [0xffb84a, 0x3a6a8a] }, gantry: { frame: 0xa87e42, cap: 0x3a2e22, beam: 0x7a5c34, banner: 0xb8601a },
      weather: 'embers', panorama: 'clock',
    }),
  },

  // ----------------------------------------------------------------- TEMPESTRIA
  {
    id: 'tempestria', name: 'Œil du Cyclone', planet: 'Tempestria', spatial: true,
    desc: 'Une hélice de deux tours grimpe le long du mur d\'un cyclone, puis plus rien : un vol plané de 400 m à travers l\'œil, dans les rafales et les débris.',
    style: 'rapide',
    points: [
      [520, 40, 0, 44, 0], [520, 40, 200, 44, 0], [440, 50, 410, 42, 0], [230, 72, 520, 42, 0], [-40, 100, 540, 42, 0], [-300, 128, 430, 42, 0], [-480, 156, 210, 42, 0], [-530, 185, -60, 42, 0],
      [-440, 214, -320, 42, 0], [-215, 243, -480, 42, 0], [60, 272, -520, 42, 0], [315, 300, -420, 42, 0], [490, 330, -205, 42, 0], [530, 360, 60, 42, 0], [430, 388, 315, 42, 0], [205, 408, 490, 42, 0],
      [-70, 420, 505, 42, 0], [-310, 428, 385, 42, 0], [-425, 430, 165, 46, 0], [-370, 426, -60, 50, 0], [-190, 414, -165, 56, 0], [40, 378, -140, 66, 0], [235, 334, -20, 60, 0],
      [290, 298, 170, 48, 0], [170, 258, 320, 42, 0], [-50, 214, 335, 42, 0], [-240, 170, 210, 42, 0], [-290, 130, -20, 42, 0], [-180, 95, -240, 42, 0], [20, 66, -370, 42, 0], [255, 45, -440, 42, 0], [445, 40, -375, 44, 0], [518, 40, -190, 44, 0],
    ],
    sections: [
      { type: 'gap', at: 19.95, len: 400, vref: 124, rise: 0.35, fly: true }, { type: 'gust', from: 4, to: 7.4, force: 26, period: 3.4 }, { type: 'gust', from: 9.6, to: 13, force: 34, period: 3 },
      { type: 'gust', from: 19.8, to: 21.9, force: 30, period: 4.6 }, { type: 'gust', from: 25, to: 28, force: 30, period: 2.8 },
    ],
    movers: [
      { type: 'rock', at: 3.4, r: 5, amp: 0.6, period: 5, count: 2, spacing: 120, fly: true }, { type: 'rock', at: 8.1, r: 5.5, amp: 0.65, period: 5.5, count: 3, spacing: 110, fly: true }, { type: 'arc', at: 13.7, period: 2.5, count: 3, spacing: 150 },
      { type: 'rock', at: 20.45, r: 6.5, amp: 0.55, period: 7, count: 3, spacing: 95, fly: true }, { type: 'rock', at: 24.4, r: 5, amp: 0.6, period: 4.6, count: 3, spacing: 120, fly: true }, { type: 'arc', at: 29, period: 2.6, count: 2, spacing: 170 },
    ],
    pads: [{ at: 1.5, lat: 0 }, { at: 5.6, lat: -0.5 }, { at: 9.2, lat: 0.5 }, { at: 12.6, lat: 0 }, { at: 16.4, lat: 0 }, { at: 18.9, lat: 0, half: 8 }, { at: 23.4, lat: 0 }, { at: 27.6, lat: -0.4 }],
    theme: deck(0x6a7684, 0xa8d8ff, {
      // L'œil : un puits de lumière froide au milieu d'un mur de nuages noirs.
      time: { label: 'Œil de la tempête', az: 16, el: 40, kelvin: 6400, ev: -0.5 },
      atmosphere: { rayleigh: [6, 12, 22], mie: 4, mieColor: [0.9, 0.96, 1], mieG: 0.72, fog: { visibility: 3600, height: 500, air: 4 }, clouds: { cover: 0.55, density: 1.4, thick: 1.4, alt: 1.5, tint: [0.62, 0.68, 0.76], sunThrough: 0.5, speed: 4 }, wind: 1, storm: 1, wet: 0.7 },
      grade: { ev: 0.05, temp: -0.12, contrast: 1.12, saturation: 0.92, shadows: 0x6a88a8, highlights: 0xf0f6ff },
      layers: { ground: 'rock', groundAlt: 'rock', road: 'asphalt', wall: 'metalPainted', plateau: 'metal', arch: 'metalPainted', tunnel: 'metal', rock: 'rock' },
      skyTop: 0x4a5a6e, skyHorizon: 0xb8c6d0, suns: [], stars: 0,
      ground: { base: 0x28343c, dark: 0x1a242a, light: 0x34424a }, elevated: { floorY: -30, pylons: true, pylonColor: 0x7a8694, deckColor: 0x5a6674 },
      water: { level: 0, color: 0x2a5a60, deep: 0x08181e, waves: 3, chop: 1, foam: 1 },
      road: road('#59626c', '#a8d8ff', '#28323c'), hoops: { every: 160, frame: 0x7a8694, light: 0xa8d8ff, height: 18, portal: true }, padColor: 0xffc23a,
      movers: { body: 0x7a8694, warn: 0xd89a3a, glow: 0x9ac8ff, stone: 0x6a6460 }, markerColors: [0xa8d8ff, 0x28323c],
      stands: { a: 0x8a96a4, b: 0x5a6674, awnings: [0xa8d8ff, 0xe0903a] }, gantry: { frame: 0x8a96a4, cap: 0x3a4450, beam: 0x6a7684, banner: 0x3a78b8 },
      weather: 'rain', panorama: 'cyclone',
    }),
  },
];
