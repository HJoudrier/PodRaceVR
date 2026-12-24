// Réglages propres à une session WebXR : résolution, fovéation fixe, fréquence, résolution dynamique par vue.
import { T } from '../tier.js';

// Avant l'ouverture de la session (la taille des tampons ne peut plus changer ensuite).
export function prepareXR(renderer) {
  renderer.xr.setFramebufferScaleFactor(T.xrScale);
}

// Après l'ouverture : fovéation du palier et fréquence la plus proche de celle demandée. Renvoie la fréquence obtenue.
export async function tuneSession(renderer, session, want) {
  renderer.xr.setFoveation(T.foveation);
  try {
    if (session.updateTargetFrameRate && session.supportedFrameRates) {
      const best = Array.from(session.supportedFrameRates).reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
      await session.updateTargetFrameRate(best);
      return best;
    }
  } catch (e) { /* fréquence non modifiable */ }
  return session.frameRate || 72;
}

// Résolution dynamique : XRView.requestViewportScale réduit la zone rendue de chaque œil à partir de l'image suivante,
// sans réallouer de tampon ; sans cette API, seule la fovéation varie (niveau du régulateur).
export function applyXRScale(renderer, frame, governor) {
  const space = renderer.xr.getReferenceSpace();
  const pose = frame && space && frame.getViewerPose(space);
  if (!pose) return;
  for (const v of pose.views) if (v.requestViewportScale) v.requestViewportScale(governor.scale);
}
export const applyXRFoveation = (renderer, governor) => renderer.xr.setFoveation(Math.min(1, T.foveation + governor.level * 0.2));
