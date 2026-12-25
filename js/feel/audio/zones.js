// Lieux et leur réverbération (données seules : lues par le jeu et par le worker de rendu).
// dur, rt60 (s) ; pre : pré-délai ; gap : distance entre parois (m) ; echoes / echo / keep : échos francs ;
// tail / build : queue diffuse ; bright / damp : aigus et leur extinction ; comb : résonance (Hz) ; send : niveau
export const ZONES = {
  open: { dur: 0.5, rt60: 0.45, pre: 0.012, gap: 60, echoes: 1, echo: 0.3, keep: 0.4, tail: 0.25, build: 0.02, bright: 0.35, damp: 5, comb: 0, send: 0.05 },
  forest: { dur: 0.8, rt60: 0.8, pre: 0.02, gap: 22, echoes: 6, echo: 0.35, keep: 0.75, tail: 0.3, build: 0.06, bright: 0.3, damp: 4, comb: 0, send: 0.12 },
  canyon: { dur: 1.7, rt60: 1.7, pre: 0.03, gap: 26, echoes: 9, echo: 0.9, keep: 0.72, tail: 0.32, build: 0.05, bright: 0.45, damp: 1.8, comb: 0, send: 0.24 },
  city: { dur: 1.4, rt60: 1.3, pre: 0.02, gap: 34, echoes: 7, echo: 1, keep: 0.7, tail: 0.3, build: 0.03, bright: 0.75, damp: 1.6, comb: 0, send: 0.2 },
  tunnel: { dur: 2, rt60: 2.1, pre: 0.006, gap: 13, echoes: 10, echo: 0.6, keep: 0.8, tail: 0.6, build: 0.01, bright: 0.5, damp: 1.3, comb: 92, send: 0.42 },
  ice: { dur: 2.1, rt60: 2.3, pre: 0.008, gap: 15, echoes: 10, echo: 0.8, keep: 0.82, tail: 0.55, build: 0.01, bright: 0.95, damp: 0.7, comb: 131, send: 0.4 },
};
