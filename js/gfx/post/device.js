// Détection de l'appareil, faite UNE fois avant de construire le monde : le palier est choisi d'emblée, le circuit n'est
// jamais chargé deux fois.
export const params = new URLSearchParams(location.search);

// La VR immersive est-elle possible ? Réponse asynchrone, bornée dans le temps pour ne jamais bloquer le chargement.
async function immersiveVR() {
  if (!navigator.xr || !navigator.xr.isSessionSupported) return false;
  const late = new Promise((r) => setTimeout(() => r(false), /OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent) ? 8000 : 1500));
  try { return await Promise.race([navigator.xr.isSessionSupported('immersive-vr'), late]); } catch (e) { return false; }
}

// xr : VR possible ; headset : casque autonome (GPU mobile) ; tier : palier imposé par l'adresse (?tier=vr|ultra...)
export async function detectDevice() {
  const xr = await immersiveVR();
  const headset = xr && /OculusBrowser|Quest|Pico|Wolvic|Vive Focus/i.test(navigator.userAgent);
  return { xr, headset: headset || params.get('tier') === 'vr', tier: params.get('tier') };
}
