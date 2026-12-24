// Caméra de course : poursuite, cockpit, secousses, champ de vision, vignette de confort.
import * as THREE from 'three';
import { clamp, damp, wrapAngle } from './util.js';

const tmpV = new THREE.Vector3();

// ctx = { camera, cam, race, track, settings, camMode, xr, vignette } ; cam = état persistant { yaw, fov, y, hint }
export function updateRaceCamera(ctx, dt) {
  const { camera, cam, race, track, settings, camMode, vignette } = ctx;
  if (!race) return;
  const p = race.player;
  const spd = Math.abs(p.speed);
  const sf = clamp(spd / 230, 0, 1.2);
  const cockpit = ctx.xr || camMode === 'cockpit';
  const shake = race.shake || 0;
  if (!ctx.xr) {
    if (cockpit) {
      camera.position.set((Math.random() - 0.5) * shake * 0.08, (Math.random() - 0.5) * shake * 0.08 + Math.sin(race.time * 37) * sf * 0.006, 0);
      camera.rotation.set((Math.random() - 0.5) * shake * 0.02, 0, -p.bank * 0.08);
      cam.fov = damp(cam.fov, 80 + sf * 16 + (p.boost ? 8 : 0), 3, dt);
    } else {
      cam.yaw += wrapAngle(p.yaw - cam.yaw) * (1 - Math.exp(-5.5 * dt));
      const dist = 15.5 + sf * 3;
      const bx = Math.sin(cam.yaw), bz = Math.cos(cam.yaw);
      const targetY = p.pos.y + 4.4 - sf * 0.6;
      cam.y = cam.y ? damp(cam.y, targetY, 8, dt) : targetY;
      camera.position.set(p.pos.x + bx * dist, cam.y, p.pos.z + bz * dist);
      // la caméra reste dans le canyon (pas de vue à travers la roche)
      const q = track.query(camera.position.x, camera.position.z, cam.hint ?? p.hint, cam.q || (cam.q = {}));
      cam.hint = q.index;
      if (q.wallH > 5) {
        const lim = q.width / 2 - 1.2;
        if (Math.abs(q.lateral) > lim) {
          const over = (Math.abs(q.lateral) - lim) * Math.sign(q.lateral);
          camera.position.x -= q.rx * over;
          camera.position.z -= q.rz * over;
        }
      }
      if (camera.position.y < q.y + 1.5 && !q.gap) camera.position.y = q.y + 1.5;
      // dans un tunnel, la caméra reste sous la voûte et entre les parois
      if (q.tunnel) {
        const lim = q.width / 2 - 1;
        if (Math.abs(q.lateral) > lim) {
          const over = (Math.abs(q.lateral) - lim) * Math.sign(q.lateral);
          camera.position.x -= q.rx * over;
          camera.position.z -= q.rz * over;
        }
        if (camera.position.y > q.y + 9) camera.position.y = q.y + 9;
      }
      camera.position.x += (Math.random() - 0.5) * shake * 0.5;
      camera.position.y += (Math.random() - 0.5) * shake * 0.5 + Math.sin(race.time * 41) * sf * 0.03;
      tmpV.set(p.pos.x - bx * 12, p.pos.y + 1.2, p.pos.z - bz * 12);
      camera.lookAt(tmpV);
      camera.rotateZ(-p.bank * 0.15);
      cam.fov = damp(cam.fov, 70 + sf * 20 + (p.boost ? 9 : 0), 3, dt);
    }
    camera.fov = cam.fov;
    camera.updateProjectionMatrix();
  }

  // vignette
  const u = vignette.material.uniforms;
  const dmg = race.flashDamage || 0;
  if (ctx.xr) {
    const turn = settings.vignette ? clamp(Math.abs(p.bank) * 1.4 + (p.scraping > 0.5 ? 0.3 : 0), 0, 1) * clamp(spd / 80, 0, 1) : 0;
    const s = Math.max(turn * 0.95, dmg * 0.8);
    const inner = Math.tan(THREE.MathUtils.degToRad(58 - 28 * turn));
    u.uInner.value = inner;
    u.uOuter.value = inner + 0.55;
    u.uStrength.value = s;
    u.uColor.value.setRGB(dmg > turn ? 0.6 : 0, 0, 0);
  } else {
    const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const corner = Math.hypot(tv * camera.aspect, tv);
    u.uInner.value = corner * 0.55;
    u.uOuter.value = corner * 1.02;
    u.uStrength.value = clamp(sf * 0.35 + (p.boost ? 0.15 : 0) + dmg * 0.9, 0, 1);
    u.uColor.value.setRGB(dmg > 0.05 ? 0.55 : 0.12, dmg > 0.05 ? 0.02 : 0.06, 0.02);
  }
}
