// Biomes : ce que le décor ajoute au thème d'un circuit (formes du relief, couches de sol, flore, sous-bois, débris).
// relief : dunes | rock | snow | lava | hills | salt | swamp (voir world/terrain.js)
// layers : couches de matériau du terrain [base, seconde], mélangées par sommet (aBlend) : la seconde occupe les pentes
//          si elle est rocheuse, les creux et les berges si elle est meuble, les replats si elle est végétale
// ground : couverture au sol recyclée autour de la caméra (gfx/geo/grass.js) : cases de l'atlas, teintes, taille, densité
// extra  : décors ajoutés ; near = 'rock' | 'tree' : posés en couronne autour des hôtes de ce genre (éboulis, sous-bois)
const GREENS = [0x5a7a34, 0x6a8a3c, 0x4c6e30, 0x7a9444];
const scree = (count, scale = [0.35, 1.3]) => ({ type: 'rock', count, near: 'rock', scale, small: true });

export const DEFAULT_BIOME = {
  relief: 'hills', far: 1, layers: ['sand', 'gravel'], rockLayer: 'rock', cliffLayer: 'rockStrata', leaves: GREENS,
  ground: null, pebbles: 0.5, extra: [], crowd: true,
};

export const BIOMES = {
  oumzara: {
    relief: 'dunes', layers: ['sandRipple', 'gravel'], pebbles: 1, leaves: [0x9a8a52, 0x8a7a48],
    ground: { cells: ['dry', 'dry', 'needle'], tint: [0xc2a468, 0xb09058, 0xa89a62], size: [0.6, 1.3], density: 0.3 },
    extra: [scree(420), { type: 'bush', count: 110, band: [9, 90], scale: [0.8, 1.9], colors: [0xa89460, 0x94864e, 0xb8a070] }, { type: 'wreckPart', count: 14, band: [14, 80], scale: [2.5, 5] }],
    bushCell: 'needle',
  },
  kaldrun: { relief: 'snow', layers: ['snow', 'ice'], rockLayer: 'rock', cliffLayer: 'ice', pebbles: 0.5, extra: [scree(260)] },
  tirnavel: {
    relief: 'hills', layers: ['grass', 'mud'], leaves: [0x4c6a38, 0x5a7840, 0x3e5c34, 0x66803c], fernCell: 'fern', moss: 0x5f8436,
    ground: { cells: ['grass', 'fern', 'grass', 'flower'], tint: [0x7c9a44, 0x688a3c, 0x8aa450], size: [0.7, 1.5], density: 1 },
    extra: [{ type: 'redwood', count: 620, band: [120, 560], scale: [50, 95] }, { type: 'fern', count: 420, near: 'tree', scale: [1.4, 3.2] }, { type: 'log', count: 60, band: [8, 80], scale: [8, 18] }, scree(140)],
  },
  orokhal: {
    relief: 'lava', layers: ['lava', 'gravel'], pebbles: 1, houseLayer: 'rock', extra: [scree(340)],
    ground: null,
  },
  ayurelle: {
    relief: 'hills', layers: ['grass', 'rock'], leaves: [0x6a9a3c, 0x7aa648, 0x5a8a38, 0x8ab052], houseLayer: 'concrete',
    ground: { cells: ['grass', 'grass', 'flower', 'grass'], tint: [0x9cc25a, 0x86b04c, 0xaacb68], size: [0.8, 1.6], density: 1.2 },
    extra: [{ type: 'broadleaf', count: 360, band: [120, 520], scale: [12, 26] }, { type: 'bush', count: 220, near: 'tree', scale: [1.2, 3], colors: [0x6a9a3c, 0x7aa648, 0x88a850] }, scree(120)],
  },
  nexahl: { relief: 'flat', layers: ['asphalt', 'concrete'], pebbles: 0 },
  marlowai: { relief: 'flat', layers: ['sand', 'mud'], pebbles: 0 },
  moorvash: {
    relief: 'swamp', layers: ['mud', 'grass'], leaves: [0x5c6c3a, 0x68763e, 0x4c5e36, 0x74803e], moss: 0x66803a, logColor: 0x4a3c2c,
    ground: { cells: ['reed', 'grass', 'fern', 'reed'], tint: [0x8a9650, 0x788844, 0x9aa05a], size: [0.9, 2.1], density: 1.1, water: true },
    extra: [{ type: 'swampTree', count: 340, band: [120, 520], scale: [16, 34], inWater: true }, { type: 'fern', count: 200, near: 'tree', scale: [1.2, 2.6] }, { type: 'log', count: 70, band: [6, 60], scale: [7, 16], inWater: true }],
  },
  karrokhesh: {
    relief: 'rock', layers: ['sand', 'rockStrata'], pebbles: 1, leaves: [0x9a7a48], bushCell: 'needle',
    ground: { cells: ['dry', 'needle'], tint: [0xb08a54, 0xa07848], size: [0.5, 1.1], density: 0.22 },
    extra: [scree(460, [0.4, 1.6]), { type: 'bush', count: 90, band: [9, 80], scale: [0.7, 1.7], colors: [0xa08250, 0x8c7446] }],
  },
  nerevoss: { relief: 'flat', layers: ['mud', 'rock'], pebbles: 0 },
  orbea: { relief: 'flat', layers: ['concrete', 'concrete'], pebbles: 0 },
  cascavel: { relief: 'flat', layers: ['grass', 'rock'], pebbles: 0 },
  ossuaria: { relief: 'flat', layers: ['snow', 'ice'], pebbles: 0 },
  chronaxis: { relief: 'flat', layers: ['gravel', 'rock'], pebbles: 0 },
  tempestria: { relief: 'flat', layers: ['sand', 'mud'], pebbles: 0 },
  elorun: { relief: 'flat', layers: ['snow', 'ice'], pebbles: 0 },
  hukkaroth: {
    relief: 'hills', layers: ['grass', 'mud'], leaves: [0x5a7a38, 0x68863c, 0x4c6c34, 0x7a9446], moss: 0x62883a,
    ground: { cells: ['grass', 'fern', 'flower', 'grass'], tint: [0x84a448, 0x739640, 0x94b052], size: [0.8, 1.7], density: 1.1 },
    extra: [{ type: 'giantTree', count: 130, band: [200, 760], scale: [110, 210] }, { type: 'broadleaf', count: 260, band: [100, 460], scale: [12, 28] }, { type: 'fern', count: 340, near: 'tree', scale: [1.8, 4] }, { type: 'bush', count: 160, near: 'tree', scale: [1.5, 3.6], colors: [0x5a7a38, 0x6a8a40] }, { type: 'log', count: 36, band: [10, 90], scale: [12, 26] }, scree(140)],
  },
  ruxhal: {
    relief: 'dunes', layers: ['sandRipple', 'gravel'], pebbles: 1, bushCell: 'needle',
    ground: { cells: ['dry', 'needle'], tint: [0xccb27c, 0xb8a068], size: [0.5, 1.1], density: 0.22 },
    extra: [{ type: 'wreckPart', count: 90, band: [9, 70], scale: [1.5, 5] }, scree(260)],
  },
  halkarim: { relief: 'salt', layers: ['salt', 'clay'], cliffLayer: 'salt', pebbles: 0.7, extra: [scree(220), { type: 'crystal', count: 160, near: 'rock', scale: [0.8, 2.4], colors: [0xe8483a, 0xff8a7a] }] },
  tahuriki: {
    relief: 'hills', layers: ['sand', 'grass'], leaves: [0x6a9a40, 0x7aa84a, 0x5a8c3c, 0x94a84c], fernCell: 'banana',
    ground: { cells: ['grass', 'dry', 'flower', 'grass'], tint: [0x9ab858, 0xb4b468, 0x88aa50], size: [0.7, 1.4], density: 0.8 },
    extra: [{ type: 'palm', count: 260, band: [120, 460], scale: [12, 24] }, { type: 'fern', count: 220, near: 'tree', scale: [1.4, 3] }, { type: 'bush', count: 160, near: 'tree', scale: [1, 2.6], colors: [0x6a9a40, 0x7aa84a] }, scree(160), { type: 'log', count: 26, band: [8, 70], scale: [6, 11] }],
    logColor: 0xa89a80, moss: 0xa89a80,
  },
  ixmaru: {
    relief: 'hills', layers: ['moss', 'mud'], leaves: [0x4c7434, 0x5a843a, 0x3e6630, 0x6a8e40], fernCell: 'banana', moss: 0x5a8436,
    ground: { cells: ['fern', 'grass', 'jungle', 'grass'], tint: [0x6e9440, 0x5c8438, 0x80a048], size: [0.8, 1.8], density: 1.2 },
    extra: [{ type: 'jungleTree', count: 520, band: [150, 600], scale: [28, 60] }, { type: 'fern', count: 420, near: 'tree', scale: [1.6, 3.8] }, { type: 'ruin', count: 26, band: [12, 90], scale: [7, 14] }, { type: 'log', count: 40, band: [8, 80], scale: [7, 15] }, scree(180)],
  },
  hyphael: {
    relief: 'hills', layers: ['moss', 'mud'], leaves: [0x4a9a72, 0x6aae5c, 0x3a8a80], bushCell: 'jungle', fernCell: 'fern',
    ground: { cells: ['tendril', 'grass', 'tendril', 'flower'], tint: [0x8ad0a0, 0xc890c8, 0xd8d070], size: [0.7, 1.7], density: 1 },
    extra: [{ type: 'fern', count: 200, near: 'tree', scale: [1.4, 3.2], colors: [0x4ab08a, 0x9a6ab8, 0x6ac0a0] }, { type: 'fungus', count: 260, near: 'tree', scale: [1, 4], colors: [0xe8408a, 0xffb04a, 0x40c8d0] }, scree(120)],
  },
};
export const biomeOf = (id) => ({ ...DEFAULT_BIOME, ...(BIOMES[id] || {}) });
