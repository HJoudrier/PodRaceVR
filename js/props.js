// Catalogue des décors procéduraux. `radius` : emprise au sol pour une échelle 1 (sert au placement, sans
// construire la géométrie, donc aussi hors ligne) ; `kind` : règle de biome ; `make(ctx)` : modèles et niveaux de détail.
//   make -> { radius, tint: [couleurs], impostor, lodUniform, variants: [{ lods: [[{ geo, mat, tint }]], errs }] }
import { rock, mesa, spire, iceSpike, lavaSpike, crystal } from './gfx/geo/props/rocks.js';
import { broadleaf, redwood, giantTree, swampTree, jungleTree, palm } from './gfx/geo/props/trees.js';
import { bush, fern, log, fungus, stalkPlant } from './gfx/geo/props/plants.js';
import { building, domeHouse, tower, stiltPod, temple, ruin, wreckHull, wreckRing, wreckPart } from './gfx/geo/props/built.js';
import { cloudPuff } from './gfx/geo/props/clouds.js';

export const PROP_TYPES = {
  rock: { radius: 1, tilt: 0.25, kind: 'rock', make: rock },
  mesa: { radius: 1.35, kind: 'rock', make: mesa },
  spire: { radius: 0.5, kind: 'rock', make: spire },
  iceSpike: { radius: 0.42, tilt: 0.12, kind: 'rock', make: iceSpike },
  lavaSpike: { radius: 0.45, tilt: 0.1, kind: 'rock', make: lavaSpike },
  crystal: { radius: 0.35, tilt: 0.12, kind: 'rock', make: crystal },
  bush: { radius: 0.9, kind: 'plant', make: bush },
  fern: { radius: 0.7, kind: 'plant', make: fern },
  log: { radius: 0.55, tilt: 0.12, kind: 'debris', make: log },
  redwood: { radius: 0.075, kind: 'tree', make: redwood },
  broadleaf: { radius: 0.16, kind: 'tree', make: broadleaf },
  giantTree: { radius: 0.13, kind: 'tree', make: giantTree },
  swampTree: { radius: 0.17, kind: 'tree', make: swampTree },
  palm: { radius: 0.12, kind: 'tree', make: palm },
  jungleTree: { radius: 0.085, kind: 'tree', make: jungleTree },
  fungus: { radius: 0.2, tilt: 0.12, kind: 'tree', make: fungus },
  stalkPlant: { radius: 0.2, kind: 'plant', make: stalkPlant },
  domeHouse: { radius: 1.3, kind: 'built', make: domeHouse },
  tower: { radius: 0.35, kind: 'built', make: tower },
  stiltPod: { radius: 0.62, kind: 'built', make: stiltPod },
  building: { radius: 0.72, kind: 'built', building: true, make: building },
  temple: { radius: 0.85, kind: 'built', make: temple },
  ruin: { radius: 0.95, tilt: 0.05, kind: 'built', make: ruin },
  wreckHull: { radius: 1, tilt: 0.3, kind: 'debris', make: wreckHull },
  wreckRing: { radius: 0.6, tilt: 0.25, kind: 'debris', make: wreckRing },
  wreckPart: { radius: 0.65, tilt: 0.3, kind: 'debris', make: wreckPart },
  cloudPuff: { radius: 1.1, kind: 'cloud', make: cloudPuff },
};
