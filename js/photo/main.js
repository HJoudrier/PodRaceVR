// Page photoréaliste : même jeu que js/main.js (course, menus, interface), autre moteur de rendu. Écran seulement, pas de casque.
import { createRenderer, gpuErrors } from './renderer.js';

const renderer = await createRenderer();
if (renderer) {
  // Le balisage des menus et de l'interface est celui du jeu : repris de index.html plutôt que recopié.
  const doc = new DOMParser().parseFromString(await (await fetch(new URL('../../index.html', import.meta.url))).text(), 'text/html');
  for (const n of [...doc.body.children]) if (n.tagName !== 'SCRIPT') document.body.appendChild(document.adoptNode(n));
  const { start } = await import('./game.js');
  await start(renderer, gpuErrors);
}
