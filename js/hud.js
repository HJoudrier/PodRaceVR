// Interfaces de course : HUD HTML (écran) et HUD intégré au cockpit (VR et vue cockpit).
import * as THREE from 'three';
import { SYSTEMS, SYSTEM_LABELS, SYSTEM_SHORT } from './damage.js';
import { formatTime, clamp } from './util.js';

const $ = (id) => document.getElementById(id);

// Palette commune au HUD de l'écran (css/style.css) et à celui du cockpit
const COL = { text: '#f3f5f8', muted: '#c3cad4', accent: '#ff8a3d', cool: '#86cdf9', ok: '#62d59a', warn: '#ffc857', bad: '#ff6b57', panel: 'rgba(9,11,15,0.94)', rail: 'rgba(255,255,255,0.16)', line: 'rgba(255,255,255,0.22)' };
const FONT = 'Inter, "SF Pro Text", "Segoe UI", Roboto, system-ui, sans-serif';

function healthColor(h) {
  if (h > 60) return COL.ok;
  if (h > 30) return COL.warn;
  return COL.bad;
}

function repairKeyName(source) {
  if (source === 'xr') return 'X';
  if (source === 'touch') return 'RÉPARER';
  if (source === 'gamepad') return 'X';
  return 'R';
}

export class Hud {
  constructor(track) {
    this.track = track;
    this.root = $('hud');
    this.el = {
      pos: $('hud-pos'), posCount: $('hud-poscount'), lap: $('hud-lap'), time: $('hud-time'),
      lapTime: $('hud-laptime'), best: $('hud-best'), speed: $('hud-speed'), speedBar: $('hud-speedbar'),
      heat: $('hud-heat'), boost: $('hud-boost'), damage: $('hud-damage'), repair: $('hud-repair'),
      msg: $('hud-msg'), msgSub: $('hud-msgsub'), alert: $('hud-alert'), radio: $('hud-radio'), near: $('hud-near'), wrong: $('hud-wrongway'), map: $('hud-map'),
    };
    this.rows = {};
    this.el.damage.innerHTML = '';
    for (const k of SYSTEMS) {
      const row = document.createElement('div');
      row.className = 'dmg-row';
      row.innerHTML = `<span class="dmg-sel">▶</span><span class="dmg-name"><span class="dmg-long">${SYSTEM_LABELS[k]}</span><span class="dmg-short">${SYSTEM_SHORT[k]}</span></span><span class="dmg-bar"><span class="dmg-fill"></span></span><span class="dmg-state"></span>`;
      this.el.damage.appendChild(row);
      this.rows[k] = { row, fill: row.querySelector('.dmg-fill'), state: row.querySelector('.dmg-state') };
    }
    this.msgTimer = 0;
    this.alertTimer = 0;
    this.radioTimer = 0;
    this.mapTimer = 0;
    this.buildMapPath();
  }

  setTrack(track) {
    this.track = track;
    this.buildMapPath();
  }

  buildMapPath() {
    const t = this.track;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < t.N; i++) {
      minX = Math.min(minX, t.px[i]); maxX = Math.max(maxX, t.px[i]);
      minZ = Math.min(minZ, t.pz[i]); maxZ = Math.max(maxZ, t.pz[i]);
    }
    this.mapBounds = { minX, maxX, minZ, maxZ };
  }

  mapXY(x, z, size, pad) {
    const b = this.mapBounds;
    const sc = (size - pad * 2) / Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
    const ox = (size - (b.maxX - b.minX) * sc) / 2, oz = (size - (b.maxZ - b.minZ) * sc) / 2;
    return [ox + (x - b.minX) * sc, oz + (z - b.minZ) * sc];
  }

  drawMap(ctx, size, race, pad = 14) {
    const t = this.track;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= t.N; i += 6) {
      const k = i % t.N;
      const [x, y] = this.mapXY(t.px[k], t.pz[k], size, pad);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(6,8,11,0.75)';
    ctx.lineWidth = size / 26;
    ctx.stroke();
    ctx.strokeStyle = COL.text;
    ctx.lineWidth = size / 60;
    ctx.stroke();
    // canyons (zones de tir) en orange
    ctx.strokeStyle = COL.accent;
    ctx.beginPath();
    let on = false;
    for (let i = 0; i < t.N; i += 6) {
      const [x, y] = this.mapXY(t.px[i], t.pz[i], size, pad);
      if (t.wallH[i] > 8) { if (!on) { ctx.moveTo(x, y); on = true; } else ctx.lineTo(x, y); } else on = false;
    }
    ctx.stroke();
    const [sx, sy] = this.mapXY(t.px[0], t.pz[0], size, pad);
    ctx.fillStyle = '#fff';
    ctx.fillRect(sx - size / 40, sy - 2, size / 20, 4);
    if (!race) return;
    for (const r of race.racers) {
      if (r.isPlayer) continue;
      const [x, y] = this.mapXY(r.pos.x, r.pos.z, size, pad);
      ctx.fillStyle = '#' + r.podDef.look.c1.toString(16).padStart(6, '0');
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, size / 50, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    const p = race.player;
    const [x, y] = this.mapXY(p.pos.x, p.pos.z, size, pad);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = COL.accent;
    ctx.lineWidth = size / 50;
    ctx.beginPath(); ctx.arc(x, y, size / 32, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  show(v) { this.root.classList.toggle('hidden', !v); }

  message(text, sub = '', dur = 1.5, cls = '') {
    this.el.msg.textContent = text;
    this.el.msgSub.textContent = sub;
    this.el.msg.className = 'show ' + cls;
    this.el.msgSub.className = sub ? 'show' : '';
    this.msgTimer = dur;
  }

  alert(text) {
    this.el.alert.textContent = text;
    this.el.alert.classList.add('show');
    this.alertTimer = 2.6;
  }

  // Message d'un rival (carrière)
  radio(name, text, color) {
    const e = this.el.radio;
    e.firstElementChild.textContent = name;
    e.lastElementChild.textContent = text;
    e.style.borderColor = '#' + color.toString(16).padStart(6, '0');
    e.classList.add('show');
    this.radioTimer = 3.2;
  }

  // Pilotes juste devant et juste derrière (carrière)
  neighbours(race) {
    const at = (i) => { const r = race.sorted[i]; return r ? `${r.name} ${Math.min(999, Math.round(Math.abs(r.distance - race.player.distance)))} m` : ''; };
    const i = race.sorted.indexOf(race.player), a = at(i - 1), b = at(i + 1);
    this.el.near.textContent = race.career && race.state === 'race' ? [a && `▲ ${a}`, b && `▼ ${b}`].filter(Boolean).join('\n') : '';
  }

  update(dt, race, inputSource) {
    const p = race.player;
    const e = this.el;
    if (this.radioTimer > 0) {
      this.radioTimer -= dt;
      if (this.radioTimer <= 0) e.radio.classList.remove('show');
    }
    if (this.msgTimer > 0) {
      this.msgTimer -= dt;
      if (this.msgTimer <= 0) { e.msg.className = ''; e.msgSub.className = ''; }
    }
    if (this.alertTimer > 0) {
      this.alertTimer -= dt;
      if (this.alertTimer <= 0) e.alert.classList.remove('show');
    }
    e.pos.textContent = p.place;
    e.posCount.textContent = '/' + race.racers.length;
    e.lap.textContent = `Tour ${race.displayLap(p)}/${race.laps}`;
    e.time.textContent = formatTime(race.state === 'countdown' ? 0 : p.finished ? p.finishTime : race.time);
    e.lapTime.textContent = 'Tour : ' + formatTime(race.state === 'countdown' ? 0 : (p.finished ? p.lapTimes[p.lapTimes.length - 1] : race.time - p.lapStart));
    e.best.textContent = 'Meilleur : ' + (isFinite(p.bestLap) ? formatTime(p.bestLap) : '--');
    const kmh = Math.round(Math.abs(p.speed) * 3.6);
    e.speed.textContent = kmh;
    e.speedBar.style.width = clamp(Math.abs(p.speed) / 240, 0, 1) * 100 + '%';
    e.speedBar.classList.toggle('boost', p.boost);
    const d = p.damage;
    e.heat.style.width = clamp(d.heat, 0, 100) + '%';
    e.heat.classList.toggle('hot', d.heat > 75);
    for (const k of SYSTEMS) {
      const r = this.rows[k];
      const h = d.health[k];
      r.fill.style.width = h + '%';
      r.fill.style.background = healthColor(h);
      let st = Math.round(h) + '%';
      if (d.fire[k]) st = 'FEU !';
      else if (k === 'steering' && d.jam !== 0) st = 'BLOQUÉE';
      else if (h <= 0) st = 'HS';
      r.state.textContent = st;
      r.row.classList.toggle('target', d.target === k);
      r.row.classList.toggle('repairing', d.target === k && d.repairing);
      r.row.classList.toggle('critical', !!d.fire[k] || (k === 'steering' && d.jam !== 0) || h < 30);
    }
    const urgent = d.anyProblem() || d.health.hull < 50;
    if (d.repairing) {
      e.repair.textContent = `Réparation : ${SYSTEM_LABELS[d.target]}…`;
      e.repair.className = 'show working';
    } else if (urgent && race.state !== 'countdown') {
      e.repair.textContent = `Maintenez ${repairKeyName(inputSource)} pour réparer : ${SYSTEM_LABELS[d.target]}`;
      e.repair.className = 'show';
    } else e.repair.className = '';
    e.wrong.classList.toggle('show', p.wrongWayTime > 1.2);

    this.mapTimer -= dt;
    if (this.mapTimer <= 0) {
      this.mapTimer = 1 / 20;
      const ctx = e.map.getContext('2d');
      ctx.clearRect(0, 0, e.map.width, e.map.width);
      this.drawMap(ctx, e.map.width, race);
      this.neighbours(race);
    }
  }
}

// ---------------------------------------------------------------- HUD 3D (cockpit / VR)
function makeCanvasPlane(w, h, cw, ch, opts = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: opts.depthTest !== false, depthWrite: false, fog: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  if (opts.depthTest === false) mesh.renderOrder = 999;
  return { canvas, ctx: canvas.getContext('2d'), tex, mesh };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class CockpitHud {
  constructor(hud) {
    this.hud = hud;
    this.dash = makeCanvasPlane(0.82, 0.352, 1024, 440);
    this.dash.mesh.position.z = 0.012;
    this.msg = makeCanvasPlane(2.6, 0.65, 1024, 256, { depthTest: false });
    this.msg.mesh.position.set(0, 0.55, -3.6);
    this.msg.mesh.visible = false;
    this.panel = makeCanvasPlane(2.4, 1.5, 1024, 640, { depthTest: false });
    this.panel.mesh.position.set(0, 0.05, -2.7);
    this.panel.mesh.visible = false;
    this.timer = 0;
    this.vr = false; // messages flottants uniquement en VR (l'écran a son HUD HTML)
    this.msgTimer = 0;
    this.alertText = '';
    this.alertTimer = 0;
  }

  attach(dashAnchor, dolly, hdr) {
    dashAnchor.add(this.dash.mesh);
    dolly.add(this.msg.mesh);
    dolly.add(this.panel.mesh);
    // rendu HDR : l'écran est une source de lumière, il doit rester blanc après le tone mapping de la passe finale
    this.dash.mesh.material.color.setScalar(hdr ? 1.8 : 1);
  }

  detach() {
    for (const o of [this.dash.mesh, this.msg.mesh, this.panel.mesh]) if (o.parent) o.parent.remove(o);
  }

  message(text, sub = '', dur = 1.5, color = COL.text) {
    const { ctx, canvas, tex } = this.msg;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(6,8,11,0.8)';
    ctx.font = '800 120px ' + FONT;
    ctx.lineWidth = 12;
    ctx.strokeText(text, 512, sub ? 100 : 128, 1000);
    ctx.fillStyle = color;
    ctx.fillText(text, 512, sub ? 100 : 128, 1000);
    if (sub) {
      ctx.font = '600 50px ' + FONT;
      ctx.lineWidth = 9;
      ctx.strokeText(sub, 512, 205, 1000);
      ctx.fillStyle = COL.text;
      ctx.fillText(sub, 512, 205, 1000);
    }
    tex.needsUpdate = true;
    this.msg.mesh.visible = this.vr;
    this.msgTimer = dur;
  }

  alert(text) { this.alertText = text; this.alertTimer = 2.6; }

  showPanel(title, lines, footer) {
    const { ctx, canvas, tex } = this.panel;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    roundRect(ctx, 4, 4, canvas.width - 8, canvas.height - 8, 32);
    ctx.fillStyle = COL.panel;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = COL.line;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = COL.text;
    ctx.font = '800 64px ' + FONT;
    ctx.fillText(title, 60, 96, 900);
    lines.forEach((l, i) => {
      const y = 168 + i * 50;
      if (l.highlight) { ctx.fillStyle = 'rgba(255,138,61,0.28)'; ctx.fillRect(40, y - 37, 944, 48); }
      ctx.font = (l.highlight ? '700' : '500') + ' 37px ' + FONT;
      ctx.fillStyle = l.highlight ? COL.text : COL.muted;
      ctx.fillText(l.left, 60, y);
      ctx.textAlign = 'right';
      ctx.fillText(l.right || '', 964, y);
      ctx.textAlign = 'left';
    });
    if (footer) {
      ctx.fillStyle = COL.cool;
      ctx.font = '600 36px ' + FONT;
      ctx.fillText(footer, 60, 600, 900);
    }
    tex.needsUpdate = true;
    this.panel.mesh.visible = this.vr;
  }

  hidePanel() { this.panel.mesh.visible = false; }

  update(dt, race, inputSource) {
    if (this.msgTimer > 0) {
      this.msgTimer -= dt;
      if (this.msgTimer <= 0) this.msg.mesh.visible = false;
    }
    if (this.alertTimer > 0) this.alertTimer -= dt;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 1 / 10;
    this.drawDash(race, inputSource);
  }

  // Tableau de bord : systèmes à gauche, vitesse et position au centre, carte à droite. Aucun texte sous 28 px
  // (environ 0,7 degré vu du siège, le minimum confortable dans un casque autonome).
  drawDash(race, inputSource) {
    const { ctx, canvas, tex } = this.dash;
    const p = race.player;
    const d = p.damage;
    const W = canvas.width, H = canvas.height, cx = 520;
    const slow = Math.floor(performance.now() / 500) % 2; // clignotement lent (1 Hz)
    ctx.clearRect(0, 0, W, H);
    roundRect(ctx, 3, 3, W - 6, H - 6, 26);
    ctx.fillStyle = COL.panel;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = COL.line;
    ctx.stroke();

    const bar = (x, y, w, h, k, color) => {
      ctx.fillStyle = COL.rail; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = color; ctx.fillRect(x, y, w * clamp(k, 0, 1), h);
    };
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    if (p.wrongWayTime > 1.2) {
      ctx.fillStyle = COL.bad;
      ctx.font = '800 50px ' + FONT;
      ctx.fillText('MAUVAIS', cx, 74);
      ctx.fillText('SENS', cx, 126);
    } else {
      ctx.fillStyle = p.boost ? COL.cool : COL.text;
      ctx.font = '800 132px ' + FONT;
      ctx.fillText(Math.round(Math.abs(p.speed) * 3.6), cx, 126, 290);
    }
    ctx.font = '600 28px ' + FONT;
    ctx.fillStyle = COL.muted;
    ctx.fillText('km/h', cx, 162);
    bar(cx - 130, 180, 260, 12, d.heat / 100, d.heat > 75 ? COL.bad : COL.accent);
    ctx.fillStyle = d.heat > 75 ? COL.bad : COL.muted;
    ctx.fillText(d.heat > 75 ? 'Surchauffe !' : 'Surchauffe', cx, 224);
    ctx.font = '800 66px ' + FONT;
    ctx.fillStyle = COL.text;
    ctx.fillText(`${p.place}/${race.racers.length}`, cx, 296);
    ctx.font = '600 32px ' + FONT;
    ctx.fillText(`Tour ${race.displayLap(p)}/${race.laps}`, cx, 336);
    ctx.fillText(formatTime(p.finished ? p.finishTime : Math.max(0, race.time)), cx, 374);

    ctx.textAlign = 'left';
    SYSTEMS.forEach((k, i) => {
      const y = 58 + i * 84;
      const h = d.health[k];
      const sel = d.target === k;
      if (sel) {
        ctx.fillStyle = d.repairing ? 'rgba(134,205,249,0.26)' : 'rgba(255,255,255,0.1)';
        roundRect(ctx, 16, y - 38, 338, 76, 12);
        ctx.fill();
      }
      const crit = d.fire[k] || (k === 'steering' && d.jam !== 0);
      ctx.font = (sel ? '700' : '600') + ' 30px ' + FONT;
      ctx.fillStyle = sel ? COL.text : COL.muted;
      ctx.fillText(SYSTEM_SHORT[k], 32, y - 4);
      ctx.textAlign = 'right';
      ctx.fillStyle = crit ? (slow ? COL.bad : COL.warn) : h < 30 ? COL.bad : COL.text;
      ctx.fillText(d.fire[k] ? 'FEU' : crit ? 'BLOQUÉE' : h <= 0 ? 'HS' : Math.round(h) + ' %', 338, y - 4);
      ctx.textAlign = 'left';
      bar(32, y + 10, 306, 12, h / 100, healthColor(h));
    });

    const ms = 310;
    ctx.save();
    ctx.translate(W - ms - 24, 34);
    this.hud.drawMap(ctx, ms, race, 14);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.font = '700 32px ' + FONT;
    const by = H - 24;
    if (this.alertTimer > 0) {
      ctx.fillStyle = slow ? COL.bad : COL.warn;
      ctx.fillText(this.alertText, W / 2, by, W - 60);
    } else if (d.repairing) {
      ctx.fillStyle = COL.cool;
      ctx.fillText('Réparation : ' + SYSTEM_LABELS[d.target].toLowerCase(), W / 2, by, W - 60);
    } else if (d.anyProblem()) {
      ctx.fillStyle = COL.warn;
      ctx.fillText(`Maintenez ${repairKeyName(inputSource)} : réparer ${SYSTEM_LABELS[d.target].toLowerCase()}`, W / 2, by, W - 60);
    }
    tex.needsUpdate = true;
  }
}
