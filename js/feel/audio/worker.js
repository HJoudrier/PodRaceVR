// Rendu des sons hors du fil principal : reçoit une liste de clés, renvoie chaque son dès qu'il est prêt.
import { renderKey } from './bank.js';

self.onmessage = async (e) => {
  for (const key of e.data) {
    const { ch, sr } = renderKey(key);
    self.postMessage({ key, ch, sr }, ch.map((c) => c.buffer));
    await new Promise((r) => setTimeout(r, 0)); // laisse passer les demandes suivantes (ambiance, lieux)
  }
};
