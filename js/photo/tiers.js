// Niveaux du mode photoréaliste. pixels : résolution interne (rapport à l'écran) ; mp : plafond en millions de pixels.
const BASE = { surf: 2048, modelTex: 2048, cascades: 4, shadow: 2048, shadowFar: 320, lights: 6, density: 1, range: 1, gi: true, slices: 2, steps: 12, ssr: true, dof: true, sharpen: true, pixels: 1, clouds: 4096, mp: 4.2 };
export const TIERS = {
  extreme: { ...BASE, name: 'extreme', shadow: 4096, shadowFar: 420, slices: 3, steps: 16, density: 1.4, range: 1.6, lights: 8, mp: 8.3 },
  haute: { ...BASE, name: 'haute' },
  moyenne: { ...BASE, name: 'moyenne', surf: 1024, modelTex: 1024, cascades: 3, shadowFar: 220, slices: 1, steps: 8, ssr: false, density: 0.7, range: 0.75, lights: 4, pixels: 0.8, clouds: 2048, mp: 2.1 },
};
