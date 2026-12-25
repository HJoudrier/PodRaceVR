// Pilotage sur un circuit spatial, dans le repère de la surface : abscisse s, latéral lat (bande déroulée), hauteur h, cap psi
// par rapport à la piste (> 0 vers la gauche). Les forces (poussée, frein, direction, glisse) sont celles de Racer.drive : les
// glisseurs gardent leur caractère. S'y ajoute l'adhérence : elle croît avec la vitesse et tient le glisseur au plafond.
import * as THREE from 'three';
import { clamp, lerp, damp, wrapAngle } from '../util.js';
import { springTo, springReset } from '../feel/curves.js';
import { ENGINE_Z, COCKPIT_Z } from '../podModel.js';
import { FLIGHT_G } from './spatialTrack.js';

const HOVER = 1.7, G = 30, FRONT_R = 2.7, REAR_R = 1.3;
const HOLD = 58, HOLD_V = 85;        // adhérence maximale (m/s²) et vitesse où elle est atteinte
const PAD_T = 1.3;                   // durée d'une plaque d'accélération (s)
const _q = {}, _m = new THREE.Matrix4(), _b = [], _x = new THREE.Vector3();

const hold = (v) => HOLD * clamp(Math.abs(v) / HOLD_V, 0, 1) ** 2;

export function placeSpatial(r, track, s, lat, speed = 0) {
  if (!r.fr) { r.fr = {}; r.fwd = new THREE.Vector3(); r.rgt = new THREE.Vector3(); r.up = new THREE.Vector3(0, 1, 0); r.quat = new THREE.Quaternion(); }
  r.model.free = true;
  Object.assign(r, { vF: speed, vR: 0, psi: 0, h: HOVER, vh: 0, speed, airborne: false, spin: 0, slope: 0, draft: 0, bank: 0, vy: 0, tumble: null, loose: 0, stick: 1, padT: 0, flight: null, offTrack: false });
  for (const k of [r.bankS, r.pitchS, r.heaveS, r.lagYaw, r.lagPitch]) springReset(k);
  r._speed0 = speed; r._acc = 0; r._air0 = false;
  r.trackS = track.wrapS(s); r.lateral = lat; r.ai.lat = lat; r.ai.latVel = 0;
  r.hint = Math.floor(r.trackS / track.step) % track.N;
  world(r, track);
  r._yaw0 = r.yaw;
}

// Coordonnées de surface -> position, vitesse et orientation dans le monde (lues par la caméra, le son, les effets).
function world(r, track) {
  const q = track.pose(r.trackS, r.lateral, r.h, r.fr), c = Math.cos(r.psi), sn = Math.sin(r.psi);
  if (r.tumble) { // chute à l'intérieur d'un tube : position libre dans la section, le ventre se retourne vers le fond
    const t = r.tumble, i = q.i;
    q.p.set(track.px[i] + track.Rx[i] * t.x + track.Ux[i] * t.y, track.py[i] + track.Ry[i] * t.x + track.Uy[i] * t.y, track.pz[i] + track.Rz[i] * t.x + track.Uz[i] * t.y);
    const f = q.f * track.step; q.p.addScaledVector(q.T, f);
    r.up.lerp(_x.set(0, 1, 0), 0.06).addScaledVector(q.T, -r.up.dot(q.T)).normalize();
    q.U.copy(r.up); q.R.crossVectors(q.T, q.U);
  }
  r.up.copy(q.U);
  r.fwd.copy(q.T).multiplyScalar(c).addScaledVector(q.R, -sn);
  r.rgt.copy(q.R).multiplyScalar(c).addScaledVector(q.T, sn);
  r.pos.copy(q.p);
  r.vel.copy(r.fwd).multiplyScalar(r.isPlayer ? r.vF : r.speed).addScaledVector(r.rgt, r.vR);
  r.groundY = q.p.y - r.h * q.U.y;
  _m.makeBasis(r.rgt, r.up, _x.copy(r.fwd).negate());
  r.quat.setFromRotationMatrix(_m);
  if (Math.hypot(r.fwd.x, r.fwd.z) > 0.15) r.yaw = Math.atan2(-r.fwd.x, -r.fwd.z);
}

// Pesanteur et adhérence au point occupé : { side : pesanteur vers la droite locale, up : composante qui plaque, load : marge }
function gravity(track, i, lat, v, o) {
  const g = track.curl[i] * lat, c = Math.cos(g), s = Math.sin(g);
  const ry = c * track.Ry[i] + s * track.Uy[i], uy = c * track.Uy[i] - s * track.Ry[i];
  const press = v * v * (track.kn[i] * c + track.curv[i] * s);
  if (track.def.magnet) { o.side = 0; o.uy = 1; o.load = 60; } else { o.side = -G * ry; o.uy = uy; o.load = G * uy + hold(v) + Math.max(0, press); }
  o.kg = track.curv[i] * c - track.kn[i] * s;
  // facteur de longueur : l'intérieur d'un virage est plus court
  const X = Math.abs(track.curl[i]) > 1e-6 ? s / track.curl[i] : lat, Y = Math.abs(track.curl[i]) > 1e-6 ? (1 - c) / track.curl[i] : 0;
  o.m = clamp(1 + track.curv[i] * X - track.kn[i] * Y, 0.45, 2.2);
  return o;
}

export function spatialPlayer(r, dt, input, track, ctx) {
  const i = r.hint, N = track.N, o = gravity(track, i, r.lateral, r.vF, _q);
  // plonger donne de l'élan, une plaque aussi
  const dive = track.def.magnet ? 0 : -track.Ty[i] * G * (track.Ty[i] < 0 ? 0.55 : 0.12);
  r.padT = Math.max(0, r.padT - dt);
  const push = 1 + 0.2 * Math.min(1, r.padT * 2) + 0.18 * Math.max(0, -track.Ty[i]);
  const d = r.drive(dt, input, r.vF, r.vR, track.curv[i], push);
  r.psi = wrapAngle(r.psi + d.turn);
  // en vol, une avarie ne freine pas : l'élan reste (seul le frein le casse)
  if (r.flight && !(input.brake > 0)) d.vF = Math.max(d.vF, r.vF - 3 * dt);
  r.vF = d.vF + dive * dt; r.vR = d.vR;
  let c = Math.cos(r.psi), sn = Math.sin(r.psi);
  // la pesanteur attire vers le bas du tube ; à pleine vitesse, elle ne se sent presque plus
  const free = 1 - 0.88 * clamp(hold(r.vF) / HOLD, 0, 1);
  let side = r.airborne ? 0 : o.side * free * 2;
  const gust = gustAt(track, i, ctx.time);
  if (gust) side += gust * (r.airborne ? 1.3 : 1);
  r.gust = gust;
  r.vR += side * c * dt; r.vF -= side * sn * dt;
  const vs = r.vF * c + r.vR * sn;
  let vl = -r.vF * sn + r.vR * c;
  const ds = (vs * dt) / o.m;
  r.psi = wrapAngle(r.psi - (r.airborne && !r.flight ? 0 : o.kg) * ds);

  const s0 = r.trackS, s = track.wrapS(s0 + ds), i1 = Math.floor(s / track.step) % N;
  r.lateral += vl * dt;
  // la bande se referme ou se rouvre : elle emporte le glisseur avec elle
  if (track.morph[i]) { const f = s / track.step - i1, f0 = s0 / track.step - i, w1 = lerp(track.width[i1], track.width[(i1 + 1) % N], f), w0 = lerp(track.width[i], track.width[(i + 1) % N], f0); r.lateral *= w1 / w0; }
  r.trackS = s; r.hint = i1; r.distance += ds; r.speed = r.vF;
  r.slope = 0;

  const w = track.wrapAt(i1), e = track.width[i1] / 2;
  r.scraping = Math.max(0, r.scraping - dt * 4);
  if (w) r.lateral = track.wrapLat(r.lateral, w);
  else if (!r.tumble) {
    c = Math.cos(r.psi); sn = Math.sin(r.psi);
    const limit = e + 0.4;
    for (const [off, rad] of [[-ENGINE_Z, FRONT_R], [-COCKPIT_Z, REAR_R], [0, 2.2]]) {
      const lat = r.lateral - sn * off, over = Math.abs(lat) + rad - limit;
      if (over <= 0) continue;
      const sg = Math.sign(lat);
      r.lateral -= sg * over;
      vl = (-r.vF * sn + r.vR * c) * sg;
      if (vl > 0) {
        const loss = 1 - clamp(vl / 120, 0.02, r.flight ? 0.05 : 0.45), nl = -0.35 * vl * sg, vs2 = r.vF * c + r.vR * sn;
        const ahead = Math.abs(r.psi) < Math.PI / 2 ? 0 : Math.PI;
        r.psi += wrapAngle(ahead - r.psi) * clamp(vl / 80, 0.05, 0.4);
        const c2 = Math.cos(r.psi), s2 = Math.sin(r.psi);
        r.vF = (vs2 * c2 - nl * s2) * loss; r.vR = (vs2 * s2 + nl * c2) * loss;
        if (r.hitCooldown <= 0 && vl > 6) { ctx.onImpact(r, vl * 0.5, sg, 'wall', lat); r.hitCooldown = 0.25; }
      }
      r.scraping = 1;
      if (Math.abs(r.vF) > 20) { r.damage.applyHit(Math.abs(r.vF) * 0.012 * dt, sg, 'wall', ctx.time); ctx.onScrape(r, sg, lat); }
    }
  }
  obstacles(r, track, ctx, ds, w);
  for (const P of track.pads) if (passed(track, P.s, s0, ds) && Math.abs(track.wrapLat(r.lateral - P.lat, w)) < P.half + 1.5 && !r.airborne) { r.padT = PAD_T; r.vF += 14; if (ctx.onPad) ctx.onPad(r); }

  if (!height(r, dt, track, ctx, o, i1, e)) return;
  world(r, track);
  r.wrongWayTime = c < -0.35 && r.vF > 8 ? r.wrongWayTime + dt : Math.max(0, r.wrongWayTime - dt * 2);
  r.hitCooldown -= dt;
  r.bank = clamp(springTo(r.bankS, clamp(-d.yawRate * 0.42 - r.vR * 0.004, -0.6, 0.6), 8.5, 0.72, dt), -0.75, 0.75);
}

const passed = (track, at, s0, ds) => { let d = at - s0; if (d < -track.length / 2) d += track.length; return d >= 0 && d < Math.max(0, ds); };

// Hauteur : coussin, vol au-dessus d'un trou, décrochage la tête en bas. Renvoie faux après une chute.
function height(r, dt, track, ctx, o, i, e) {
  const target = HOVER + Math.sin(ctx.time * 2.1 + r.name.length) * 0.08;
  if (r.tumble) {
    // chute libre dans la section du tube, jusqu'à la paroi opposée
    const t = r.tumble, R = 1 / track.curl[i];
    if (!track.closed[i]) { r.tumble = null; r.airborne = false; r.h = HOVER; return true; }
    t.vx -= G * track.Ry[i] * dt; t.vy -= G * track.Uy[i] * dt; t.x += t.vx * dt; t.y += t.vy * dt;
    const dx = t.x, dy = t.y - R, d = Math.hypot(dx, dy);
    if (d >= R - HOVER && t.vx * dx + t.vy * dy > 0) {
      r.lateral = Math.atan2(dx, -dy) * R; r.tumble = null; r.airborne = false; r.h = HOVER; r.vh = 0; r.loose = -0.6;
      r.vF = Math.max(r.vF * 0.8, 45); r.vR = 0; r.psi = 0;
      ctx.onLand(r, 15 + Math.hypot(t.vx, t.vy) * 0.9);
    }
    return true;
  }
  const J = track.gap[i] ? track.jumps[track.jumpOf[i]] : null;
  if (J) {
    // vol : l'arc de la piste est la trajectoire balistique d'un glisseur lancé à vref ; plus lent, il passe dessous
    if (!r.airborne) { r.airborne = true; r.airTime = 0; r.flight = J; r.vh = Math.max(r.vh, 0); if (ctx.onTakeoff && J.fly) ctx.onTakeoff(r, J); }
    r.airTime += dt;
    const a = clamp(FLIGHT_G * ((r.vF * r.vF) / (J.vref * J.vref) - 1), -G, 9);
    r.vh += (a - (r.h > 7 ? (r.h - 7) * 3 : 0) - r.vh * 0.8) * dt;
    r.h += r.vh * dt;
    if (r.h < -7) { ctx.onFall(r, J); return false; }
    return true;
  }
  if (r.flight) {
    const J2 = r.flight; r.flight = null;
    if (r.h < -1.6) { ctx.onFall(r, J2); return false; }
    r.airborne = r.h > target + 0.6;
  }
  if (r.airborne) {
    r.vh -= G * dt; r.h += r.vh * dt;
    if (r.h <= target) { if (r.vh < -13) ctx.onLand(r, -r.vh); r.airborne = false; r.h = Math.max(r.h, 0.8); r.vh = Math.max(r.vh, -12); }
    return true;
  }
  r.vh = (r.vh + dt * 169 * (target - r.h)) / (1 + 2 * 0.72 * 13 * dt + 169 * dt * dt);
  r.h = Math.max(0.8, r.h + r.vh * dt);
  // adhérence : marge affichée (1 = bien collé, 0 = décroche)
  r.stick = o.uy > 0.25 ? 1 : clamp(o.load / 26, 0, 1);
  r.loose = o.load < 0 ? r.loose + dt : Math.max(-0.6, r.loose - dt * 3, r.loose < 0 ? r.loose + dt : 0);
  if (r.loose > 0.35) {
    r.loose = 0;
    if (track.closed[i] > 0) {
      const g = track.curl[i] * r.lateral, q = 1 / track.curl[i] - r.h;
      r.tumble = { x: q * Math.sin(g), y: 1 / track.curl[i] - q * Math.cos(g), vx: 0, vy: 0 }; r.airborne = true;
      if (ctx.onUnstick) ctx.onUnstick(r);
    } else { ctx.onFall(r, null); return false; }
  }
  return true;
}

// Rafale : pousse d'un côté puis de l'autre, par à-coups (m/s²).
export function gustAt(track, i, time) {
  for (const Z of track.gusts) {
    const n = (Z.i1 - Z.i0 + track.N) % track.N, k = (i - Z.i0 + track.N) % track.N;
    if (k <= n) { const w = Math.sin((time / Z.period) * Math.PI * 2 + Z.phase); return Z.force * Math.sign(w) * Math.abs(w) ** 1.6 * Math.min(1, k / 20, (n - k) / 20); }
  }
  return 0;
}

// Chocs contre les obstacles du circuit. ds : chemin parcouru pendant le pas.
function obstacles(r, track, ctx, ds, w) {
  const M = track.movers;
  if (!M || r.tumble) return;
  const L = track.length, player = r.isPlayer;
  for (const m of M.items) {
    let d = m.s - r.trackS;
    if (d < -L / 2) d += L; else if (d > L / 2) d -= L;
    if (d < -m.dep - 8 || d > m.dep + 12) continue;
    for (const b of M.blocks(m, M.time, _b)) {
      for (const off of [-ENGINE_Z, -COCKPIT_Z]) {
        const rad = off === -ENGINE_Z ? FRONT_R : REAR_R, dz = d - off;
        if (Math.abs(dz) > m.dep + rad + Math.abs(ds)) continue;
        const dl = track.wrapLat(r.lateral - Math.sin(r.psi) * off - b.lat, w), lim = b.half + (m.soft ? 0.4 : rad * 0.85);
        if (Math.abs(dl) >= lim) continue;
        if (m.soft) { if ((r.flameCd || 0) <= 0) { r.flameCd = 0.7; r.vF *= 0.8; if (!player) r.speed *= 0.8; ctx.onArc(r, Math.sign(dl) || 1); } break; }
        const sg = Math.sign(dl) || 1, v = player ? r.vF : r.speed;
        // choc de face : on est rejeté sur le côté le plus proche et freiné
        r.lateral += sg * Math.min(lim - Math.abs(dl), 3.5);
        if (!player) { r.ai.lat = r.lateral; r.ai.latVel = sg * 9; }
        if (r.hitCooldown <= 0) {
          const face = clamp((lim - Math.abs(dl)) / 3, 0.25, 1);
          ctx.onImpact(r, Math.min(46, v * 0.3 * face + 4), -sg, 'obstacle', null, null);
          if (player) { r.vF *= 1 - (r.flight ? 0.16 : 0.55) * face; r.vR += sg * 10; } // en vol, un débris gêne sans condamner à la chute
          else r.speed *= 1 - 0.55 * face;
          r.hitCooldown = 0.5;
        }
        break;
      }
    }
  }
}

export function spatialAI(r, dt, track, race) {
  const ai = r.ai, N = track.N, L = track.length, dmg = r.damage;
  const a = r.aiCommon(dt, track, race), plan = a.plan, i = r.hint, w = track.wrapAt(i);
  const push = r.padT > 0 ? 1.12 : 1;
  r.padT = Math.max(0, r.padT - dt);
  const vt = plan.vt * push, vmax = plan.vmax * push;
  if (r.speed < vt) r.speed += a.acc * Math.max(0.15, 1 - (r.speed / vmax) ** 2) * dt; else r.speed = Math.max(vt, r.speed - plan.brake * dt);
  r.speed += -track.Ty[i] * G * (track.Ty[i] < 0 ? 0.3 : 0.08) * dt;
  // en vol et la tête en bas, l'IA garde toujours l'élan nécessaire (elle n'a pas de décrochage)
  if (track.gap[i]) r.speed = Math.max(r.speed, track.jumps[track.jumpOf[i]].vref * 0.98); else if (track.Uy[i] < 0.2) r.speed = Math.max(r.speed, 70);
  r.throttle = r.leverL = r.leverR = r.speed < vt ? 1 : 0.2; r.boost = false;
  ai.targetLat = plan.targetLat;
  const top = 48 + 30 * (r.phys.turnRate - 0.9);
  const la = clamp((ai.targetLat - ai.lat) * 6 - ai.latVel * 3.9, -top, top) + dmg.jam * 10 + gustAt(track, i, race.time) * 0.35;
  ai.latVel += la * dt; ai.lat += ai.latVel * dt;
  const lim = track.width[i] / 2 - FRONT_R - 0.2;
  if (!w && Math.abs(ai.lat) > lim) { ai.lat = Math.sign(ai.lat) * lim; if (ai.latVel * ai.lat > 0) ai.latVel *= -0.3; }
  const s0 = r.trackS, ds = r.speed * dt;
  r.distance += ds; r.trackS = track.wrapS(r.distance);
  const j = Math.floor(r.trackS / track.step) % N;
  if (track.morph[i]) ai.lat *= track.width[j] / track.width[i];
  r.lateral = ai.lat = track.wrapLat(ai.lat, track.wrapAt(j));
  r.hint = j;
  obstacles(r, track, race, ds, track.wrapAt(j));
  ai.lat = r.lateral;
  for (const P of track.pads) if (passed(track, P.s, s0, ds) && Math.abs(track.wrapLat(r.lateral - P.lat, w)) < P.half + 1.5) r.padT = PAD_T;
  r.airborne = !!track.gap[j];
  r.h = damp(r.h, HOVER + (r.airborne ? 2.2 : 0), 3, dt);
  r.psi = -Math.atan2(ai.latVel, Math.max(10, r.speed));
  r.vR = 0; r.stick = 1;
  world(r, track);
  const k = track.curvAt(r.trackS);
  r.steer = clamp(-k * 150 - ai.latVel * 0.05, -1, 1);
  r.bank = clamp(springTo(r.bankS, clamp(k * r.speed * 0.9 - ai.latVel * 0.02, -0.6, 0.6), 7.5, 0.72, dt), -0.75, 0.75);
  r.hitCooldown -= dt;
}

// Pilote automatique du joueur (après l'arrivée, essais).
export function spatialAutopilot(r, track, cruise, race) {
  const i = r.hint, w = track.wrapAt(i), v = Math.abs(r.vF), plan = r.planLine(track, race, r.trackS, r.lateral, 1, false), vt = Math.min(plan.vt, cruise);
  const look = 18 + v * 0.32, dl = track.wrapLat(plan.targetLat - r.lateral, w);
  const slip = v > 25 ? Math.atan2(r.vR, r.vF) : 0, k = gravity(track, Math.floor(track.wrapS(r.trackS + v * 0.12) / track.step) % track.N, r.lateral, v, {}).kg;
  // cap voulu, plus la rotation qu'exige la courbure de la surface
  const want = -Math.atan2(dl, look), err = wrapAngle(want - (r.psi - clamp(slip, -0.4, 0.4)));
  const steer = -(err * 3.4 + (k * v) / Math.max(0.3, r.phys.turnRate * (1 - 0.32 * clamp(v / 230, 0, 1))));
  return { throttle: v < vt ? 1 : 0, brake: v > vt + 6 ? clamp((v - vt) / 25, 0.2, 1) : 0, steer: clamp(steer, -1, 1), boost: false, repair: r.damage.anyProblem() };
}

// Chocs entre glisseurs, dans le plan (lat, -s) : mêmes masses et mêmes sévérités que sur les circuits classiques.
export function spatialCollisions(race) {
  const rs = race.racers, t = race.track, L = t.length;
  const C = (r) => { const s = Math.sin(r.psi), c = Math.cos(r.psi); return [[-s * -ENGINE_Z, c * -ENGINE_Z, FRONT_R], [-s * -COCKPIT_Z, c * -COCKPIT_Z, REAR_R]]; };
  const shove = (r, l, s, dvl, dvs) => {
    r.lateral += l;
    if (r.isPlayer) { const c = Math.cos(r.psi), sn = Math.sin(r.psi); r.vF += dvs * c - dvl * sn; r.vR += dvs * sn + dvl * c; r.trackS = t.wrapS(r.trackS + s); r.distance += s; } else { r.ai.lat = r.lateral; r.ai.latVel += dvl * 0.8; r.speed = Math.max(0, r.speed + dvs); r.distance += s; }
  };
  const vel = (r) => { const c = Math.cos(r.psi), sn = Math.sin(r.psi), f = r.isPlayer ? r.vF : r.speed; return [-f * sn + r.vR * c, f * c + r.vR * sn]; };
  for (let a = 0; a < rs.length; a++) for (let b = a + 1; b < rs.length; b++) {
    const A = rs[a], B = rs[b];
    if (A.destroyed || B.destroyed || A.tumble || B.tumble || Math.abs(A.h - B.h) > 4) continue;
    let ds = A.trackS - B.trackS; if (ds > L / 2) ds -= L; else if (ds < -L / 2) ds += L;
    if (Math.abs(ds) > 25) continue;
    const dl = t.wrapLat(A.lateral - B.lateral, t.wrapAt(A.hint));
    if (Math.abs(dl) > 14) continue;
    for (const p of C(A)) for (const q of C(B)) {
      const x = dl + p[0] - q[0], y = ds + p[1] - q[1], d = Math.hypot(x, y), min = p[2] + q[2];
      if (d >= min || d < 1e-4) continue;
      const nx = x / d, ny = y / d, ma = A.phys.mass, mb = B.phys.mass, ov = min - d, va = vel(A), vb = vel(B), vn = (va[0] - vb[0]) * nx + (va[1] - vb[1]) * ny;
      const J = vn < 0 ? (-1.35 * vn) / (1 / ma + 1 / mb) : 0;
      shove(A, (nx * ov * mb) / (ma + mb), 0, (J / ma) * nx, (J / ma) * ny); shove(B, (-nx * ov * ma) / (ma + mb), 0, (-J / mb) * nx, (-J / mb) * ny);
      if (-vn > 4 && (A.hitCooldown <= 0 || B.hitCooldown <= 0)) {
        race.onImpact(A, (-vn - 2) * 0.45 * (mb / ma), nx < 0 ? 1 : -1, 'racer'); race.onImpact(B, (-vn - 2) * 0.45 * (ma / mb), nx < 0 ? -1 : 1, 'racer');
        A.hitCooldown = B.hitCooldown = 0.35;
      }
      return;
    }
  }
}
