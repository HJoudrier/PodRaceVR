// Atelier : du glisseur du joueur (niveaux, poids, formes, couleurs) aux caractéristiques, à la physique et à l'apparence.
import { PODS, physicsFromStats } from '../config.js';
import { clamp } from '../util.js';
import { UPGRADES, LEVEL_COST, ZONES, SHAPES, PAINTS } from './data.js';

export const STOCK_KG = ZONES.reduce((s, z) => s + z.kg, 0);
const ARMOR = { '-1': 1.4, 0: 1, 1: 0.62 };       // dégâts reçus par la zone
export const MAX_LEVEL = LEVEL_COST.length;

export function newCar() {
  return {
    levels: { engine: 0, turbine: 0, steering: 0, brakes: 0, cooling: 0 },
    kits: { engine: 0, cockpit: 0, hull: 0 },
    shape: { engine: 'comete', cockpit: 'capsule', fin: 'comete' },
    paint: { c1: 0x8a5a3c, c2: 0xb9ad98, c3: 0x3a3632, flame: 0xff8a3a, binder: 0x6fd0ff },
    owned: [],                                    // 'kit:hull:1', 'shape:engine:lame'...
  };
}

export const carMass = (kits) => ZONES.reduce((s, z) => s + z.kg + (kits[z.id] < 0 ? z.light.kg : kits[z.id] > 0 ? z.heavy.kg : 0), 0);

export function computeBuild(car) {
  const stats = { armor: 5 };
  for (const u of UPGRADES) if (u.stat) stats[u.stat] = u.from + u.step * car.levels[u.id];
  const phys = physicsFromStats(stats), mass = carMass(car.kits), m = mass / STOCK_KG;
  // la masse agit sur tout ce qui change une vitesse : pousser, freiner, tourner
  phys.accel *= Math.pow(m, -0.95);
  phys.brake *= Math.pow(m, -0.7);
  phys.maxSpeed *= Math.pow(m, -0.16);
  phys.turnRate *= Math.pow(m, -0.45);
  phys.grip *= Math.pow(m, -0.6);
  phys.latAccel *= Math.pow(m, -0.5);
  phys.mass = 1.15 * Math.pow(m, 1.6);            // face aux autres glisseurs (0,85 à 1,6)
  phys.steerLag = clamp((m - 0.94) * 0.32, 0, 0.12); // s : inertie du nez
  phys.coast = 1 / m;                             // un glisseur lourd perd moins vite son élan
  const zones = {};
  for (const z of ZONES) for (const k of z.systems) zones[k] = ARMOR[car.kits[z.id]];

  const eng = PODS.find((p) => p.id === car.shape.engine) || PODS[0];
  const { engine, len, rad, spacing, intake } = eng.look;
  const look = { engine, len, rad, spacing, intake, fins: 2, cockpit: car.shape.cockpit, engineId: eng.id, finId: car.shape.fin, mods: { ...car.kits }, ...car.paint };

  const v500 = 500 / 3.6, vm = phys.maxSpeed;
  const figures = {
    kg: mass,
    kmh: Math.round(vm * 3.6),
    to500: (vm / phys.accel) * Math.atanh(Math.min(0.995, v500 / vm)),
    stop: (v500 * v500) / (2 * phys.brake),       // m pour s'arrêter depuis 500 km/h
    turn: (phys.turnRate * 180) / Math.PI,        // degrés par seconde
    boost: 100 / (17 / (1 + 0.16 * car.levels.cooling)),
    engine: 100 / zones.engineL, cockpit: 100 / zones.steering, hull: 100 / zones.hull, // résistance, 100 = standard
  };
  return { stats, phys, zones, cooling: 1 + 0.16 * car.levels.cooling, mass, look, figures };
}

// ------------------------------------------------------------------ achats : renvoient false sans rien changer si c'est impossible
export const maxLevel = (state) => Math.min(MAX_LEVEL, state.league + 2);
export const upgradeCost = (level) => (level < MAX_LEVEL ? LEVEL_COST[level] : null);
export const ownsKit = (state, zone, kit) => kit === 0 || state.car.owned.includes(`kit:${zone}:${kit}`);
export const ownsShape = (state, slot, id) => !SHAPES[slot]?.find((x) => x.id === id)?.cost || state.car.owned.includes(`shape:${slot}:${id}`);

function pay(state, cost) {
  if (!(cost >= 0) || state.credits < cost) return false;
  state.credits -= cost;
  state.stats.spent += cost;
  return true;
}

export function buyUpgrade(state, id) {
  const l = state.car.levels[id];
  if (!UPGRADES.some((u) => u.id === id) || l >= maxLevel(state) || !pay(state, upgradeCost(l))) return false;
  state.car.levels[id]++;
  return true;
}

export const kitCost = (zone, kit) => { const z = ZONES.find((x) => x.id === zone); return kit < 0 ? z.light.cost : kit > 0 ? z.heavy.cost : 0; };
export function buyKit(state, zone, kit) {
  if (!ZONES.some((z) => z.id === zone) || ![-1, 0, 1].includes(kit)) return false;
  if (!ownsKit(state, zone, kit)) {
    if (!pay(state, kitCost(zone, kit))) return false;
    state.car.owned.push(`kit:${zone}:${kit}`);
  }
  state.car.kits[zone] = kit;
  return true;
}

export function buyShape(state, slot, id) {
  const item = SHAPES[slot]?.find((x) => x.id === id);
  if (!item) return false;
  if (!ownsShape(state, slot, id)) {
    if (!pay(state, item.cost)) return false;
    state.car.owned.push(`shape:${slot}:${id}`);
  }
  state.car.shape[slot] = id;
  return true;
}

export function setPaint(state, id, color) {
  if (!PAINTS.some((p) => p.id === id) || !Number.isInteger(color) || color < 0 || color > 0xffffff) return false;
  state.car.paint[id] = color;
  return true;
}
