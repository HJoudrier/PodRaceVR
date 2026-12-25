// Moteur WebGPU du mode photoréaliste, et messages quand il n'est pas disponible.
import { WebGPURenderer } from 'three/webgpu';

const show = (id) => document.getElementById(id).classList.remove('hidden');
export const gpuErrors = [];

export async function createRenderer() {
  const adapter = navigator.gpu && (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null));
  if (!adapter) { show('photo-unsupported'); return null; }
  const lim = adapter.limits, r = new WebGPURenderer({ antialias: false, powerPreference: 'high-performance', alpha: false, requiredLimits: { maxSampledTexturesPerShaderStage: Math.min(32, lim.maxSampledTexturesPerShaderStage), maxTextureDimension2D: Math.min(16384, lim.maxTextureDimension2D), maxBufferSize: Math.min(1 << 30, lim.maxBufferSize) } });
  await r.init();
  if (!r.backend.isWebGPUBackend) { r.dispose(); show('photo-unsupported'); return null; }
  r.shadowMap.enabled = true; const inf = adapter.info; r.gpuName = inf ? inf.description || [inf.vendor, inf.architecture].filter(Boolean).join(' ') : '';
  const dev = r.backend.device;
  dev.lost.then((i) => { if (r._closed) return; console.warn('Carte graphique perdue : ' + i.message); r.setAnimationLoop(null); show('photo-lost'); });
  dev.addEventListener('uncapturederror', (e) => { gpuErrors.push(e.error.message); console.error('GPU : ' + e.error.message.slice(0, 1200)); });
  document.body.appendChild(r.domElement);
  return r;
}
