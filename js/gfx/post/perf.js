// Panneau de profilage (?perf) : temps processeur, temps GPU par passe (EXT_disjoint_timer_query_webgl2 si disponible),
// appels, triangles, textures, programmes, mémoire des cibles, résolution et palier.
import { T } from '../tier.js';
import { exposureToEV } from './tonemap.js';

// Chronomètre GPU : une requête par passe, relue quelques images plus tard sans jamais attendre la carte.
export class GpuTimer {
  constructor(renderer) {
    this.gl = renderer.getContext();
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.pool = []; this.pending = []; this.ms = new Map(); this.total = 0; this.frame = 0;
    this.on = !!this.ext;
  }
  begin(name) {
    if (!this.on || this.cur) return;
    const q = this.pool.pop() || this.gl.createQuery();
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.cur = { q, name, frame: this.frame };
  }
  end() {
    if (!this.cur) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.cur);
    this.cur = null;
  }
  // Relève les résultats prêts ; total = somme lissée des passes d'une image, en secondes.
  poll() {
    if (!this.on) return 0;
    const gl = this.gl, bad = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.pending.length && gl.getQueryParameter(this.pending[0].q, gl.QUERY_RESULT_AVAILABLE)) {
      const p = this.pending.shift();
      if (!bad) {
        const ms = gl.getQueryParameter(p.q, gl.QUERY_RESULT) / 1e6, old = this.ms.get(p.name);
        this.ms.set(p.name, old === undefined ? ms : old + (ms - old) * 0.1);
        if (p.frame !== this.sumFrame) { if (this.sum) this.total += (this.sum / 1000 - this.total) * 0.1; this.sum = 0; this.sumFrame = p.frame; }
        this.sum += ms;
      }
      this.pool.push(p.q);
    }
    this.frame++;
    return this.total;
  }
}

export class PerfPanel {
  constructor(renderer, pipeline, timer, governor) {
    Object.assign(this, { renderer, pipeline, timer, governor });
    this.el = document.createElement('pre');
    this.el.id = 'perf';
    document.body.appendChild(this.el);
    this.cpu = 0; this.t = 0; this.dt = 0;
    renderer.info.autoReset = false; // les compteurs couvrent toute l'image, pas seulement la dernière passe
  }
  begin() { this.renderer.info.reset(); this.t0 = performance.now(); }
  end(dt) {
    this.cpu += (performance.now() - this.t0 - this.cpu) * 0.1;
    this.dt += (dt * 1000 - this.dt) * 0.1;
    this.t += dt;
    if (this.t < 0.5) return;
    this.t = 0;
    const i = this.renderer.info, p = this.pipeline, g = this.governor, B = T.budget;
    const flag = (v, m) => v + (v > m ? ' ! budget ' + m : ' / ' + m);
    const on = p.active;
    const lines = [
      `palier    ${T.name}  allègement ${g.level}  échelle ${g.scale.toFixed(2)}${g.enabled ? '' : ' (régulateur arrêté)'}`,
      `image     ${this.dt.toFixed(1)} ms   processeur ${this.cpu.toFixed(1)} ms   GPU ${this.timer.on ? (this.timer.total * 1000).toFixed(1) + ' ms' : 'non mesurable'}`,
      `appels    ${flag(i.render.calls, B.calls)}`,
      `triangles ${flag(i.render.triangles, B.tris)}`,
      `textures  ${i.memory.textures}   géométries ${i.memory.geometries}   programmes ${i.programs.length}`,
      `exposition EV100 ${exposureToEV(this.renderer.toneMappingExposure).toFixed(1)} (avant adaptation)`,
    ];
    if (on) {
      lines.push(`cible     ${p.w}x${p.h} -> ${p.W}x${p.H}   msaa ${p.rt ? p.rt.samples : 0}   cibles ${p.memoryMB.toFixed(0)} Mo`);
      const ms = (n) => (this.timer.ms.has(n) ? this.timer.ms.get(n).toFixed(2).padStart(7) + ' ms' : '');
      lines.push('passes    ' + (p.graph.lastPasses.length + 1));
      for (const n of ['scène', ...p.graph.lastPasses]) lines.push('  ' + n.padEnd(22) + ms(n));
    } else lines.push('passes    aucune passe plein écran');
    this.el.textContent = lines.join('\n');
  }
}
