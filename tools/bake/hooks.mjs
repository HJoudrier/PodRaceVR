// Permet à Node de charger les modules du jeu tels quels : résolution de `three` vers lib/ et bouchon de `document`
// (les textures dessinées dans un canvas ne servent à rien ici).
import { registerHooks } from 'node:module';
const LIB = new URL('../../lib/', import.meta.url).href;
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'three') return { url: LIB + 'three.module.min.js', format: 'module', shortCircuit: true };
    if (spec.startsWith('three/addons/')) return { url: LIB + spec.slice('three/addons/'.length), format: 'module', shortCircuit: true };
    return next(spec, ctx);
  },
});
const sink = new Proxy(function () {}, {
  get: (t, k) => (k === 'data' ? new Uint8ClampedArray(4 * 1024 * 1024) : k === Symbol.toPrimitive ? () => 0 : sink),
  set: () => true, apply: () => sink, construct: () => sink,
});
globalThis.document ??= {
  createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => sink }),
  createElementNS: () => ({ style: {} }),
};
