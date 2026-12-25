// Revêtement survolé : choisi d'après le circuit, la section (pont, tunnel, trou) et l'écart latéral.
// Utilisé par le son (souffle du coussin, chocs) ; les effets visuels peuvent lire racer.surface.
// Matières : sand, rock, dirt, grass, snow, ice, salt, metal, water, lava, void.
const TABLE = {
  // [piste, bas-côté]
  oumzara: ['sand', 'sand'], kaldrun: ['ice', 'snow'], tirnavel: ['dirt', 'grass'], orokhal: ['rock', 'rock'],
  ayurelle: ['dirt', 'grass'], nexahl: ['metal', 'metal'], marlowai: ['metal', 'metal'], moorvash: ['dirt', 'grass'],
  karrokhesh: ['rock', 'sand'], elorun: ['metal', 'metal'], hukkaroth: ['dirt', 'grass'], ruxhal: ['sand', 'sand'],
  halkarim: ['salt', 'salt'], tahuriki: ['sand', 'grass'], ixmaru: ['dirt', 'grass'], hyphael: ['dirt', 'grass'],
  nerevoss: ['metal', 'metal'], orbea: ['metal', 'metal'], cascavel: ['metal', 'metal'], ossuaria: ['rock', 'rock'], chronaxis: ['metal', 'metal'], tempestria: ['metal', 'metal'],
};
const DEFAULT = ['sand', 'sand'];

export function roadSurface(track) { return (TABLE[track.def.id] || DEFAULT)[0]; }

export function surfaceAt(track, racer) {
  const i = racer.hint;
  if (track.gap[i]) return track.waterLevel === null ? 'void' : track.theme.water.lava ? 'lava' : 'water';
  if (track.deck[i]) return 'metal';
  return (TABLE[track.def.id] || DEFAULT)[racer.offTrack ? 1 : 0];
}
