// Commandes du mode photo : caméra libre, focale, ouverture, mise au point au clic, enregistrement de l'image.
import * as THREE from 'three';
import { PhotoMode } from './photomode.js';

export class PhotoUI {
  // onClose : rendu à l'écran de pause
  constructor(renderer, post, camera, world, onClose) {
    this.mode = new PhotoMode(renderer, post, camera, world); this.renderer = renderer; this.camera = camera; this.world = world; this.onClose = onClose; this.keys = new Set(); this.look = { yaw: 0, pitch: 0 };
    const el = this.el = document.createElement('div'); el.id = 'photo-ui'; el.className = 'hidden';
    el.innerHTML = `<div class="photo-bar">
      <label>Focale <input type="range" name="fov" min="12" max="95" step="1"></label>
      <label>Ouverture <input type="range" name="ap" min="0" max="100" step="1"></label>
      <output aria-live="off"></output>
      <button class="small" name="save">Enregistrer</button><button class="small" name="close">Fermer</button></div>
      <p class="photo-hint">Glisser : orienter · ZQSD ou flèches : se déplacer · E / A : monter, descendre · Clic : mise au point</p>`;
    document.body.appendChild(el);
    const q = (n) => el.querySelector(`[name=${n}]`), cv = renderer.domElement, on = (t, k, f) => t.addEventListener(k, (e) => { if (this.mode.active) f(e); });
    this.fov = q('fov'); this.ap = q('ap'); this.out = el.querySelector('output');
    on(this.fov, 'input', () => { camera.fov = +this.fov.value; camera.updateProjectionMatrix(); this.mode.reset(); });
    on(this.ap, 'input', () => { this.mode.aperture = (this.ap.value / 100) ** 2 * 0.6; this.mode.reset(); });
    q('save').onclick = () => { this.saving = true; }; q('close').onclick = () => this.close();
    for (const i of [this.fov, this.ap]) i.addEventListener('change', () => i.blur());       // les flèches reviennent à la caméra
    let drag = null;
    on(cv, 'pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; cv.setPointerCapture(e.pointerId); });
    on(cv, 'pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.moved && Math.hypot(dx, dy) < 4) return; const k = (camera.fov / 60) * 0.003; drag = { x: e.clientX, y: e.clientY, moved: true }; this.look.yaw += dx * k; this.look.pitch = THREE.MathUtils.clamp(this.look.pitch + dy * k, -1.5, 1.5); this.aim(); });
    on(cv, 'pointerup', (e) => { if (drag && !drag.moved) this.focusAt((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2); drag = null; });
    window.addEventListener('keydown', (e) => { if (!this.mode.active) return; this.keys.add(e.code); if (e.code === 'Escape') { e.stopImmediatePropagation(); this.close(); } }, true);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code)); window.addEventListener('blur', () => this.keys.clear());
  }
  aim() { this.camera.rotation.set(this.look.pitch, this.look.yaw, 0, 'YXZ'); this.camera.updateMatrixWorld(true); this.mode.reset(); }
  open(scene) {
    const c = this.camera, p = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
    c.updateWorldMatrix(true, false); c.getWorldPosition(p); c.getWorldQuaternion(q);
    this.back = { parent: c.parent, pos: c.position.clone(), quat: c.quaternion.clone(), fov: c.fov };
    scene.add(c); c.position.copy(p); e.setFromQuaternion(q); this.look.yaw = e.y; this.look.pitch = e.x; this.mode.start(); this.aim();
    this.fov.value = c.fov; this.ap.value = 25; this.mode.aperture = 0.0375; this.focusAt(0, 0); this.el.classList.remove('hidden');
  }
  close() {
    if (!this.mode.active) return;
    const c = this.camera, b = this.back; this.mode.stop(); this.keys.clear(); this.el.classList.add('hidden');
    b.parent.add(c); c.position.copy(b.pos); c.quaternion.copy(b.quat); c.fov = b.fov; c.updateProjectionMatrix(); c.updateWorldMatrix(true, false); this.onClose();
  }
  // Netteté sur le premier point de décor ou de sol sous le pointeur (marche le long du rayon, sans lancer de rayon sur les triangles)
  focusAt(x, y) {
    const o = this.camera.getWorldPosition(new THREE.Vector3()), d = new THREE.Vector3(x, y, 0.5).unproject(this.camera).sub(o).normalize(); let hit = 400;
    for (const s of this.subjects || []) { const r = new THREE.Vector3().subVectors(s.position, o), k = r.dot(d); if (k > 1 && r.addScaledVector(d, -k).length() < 4.5) hit = Math.min(hit, k); }
    for (let s = 2; s < hit; s += Math.max(0.25, s * 0.02)) { const px = o.x + d.x * s, pz = o.z + d.z * s, g = this.world.env.heightAt(px, pz); if (o.y + d.y * s < g) { hit = s; break; } }
    this.mode.focus = hit; this.mode.reset();
  }
  update(dt) {
    // touches repérées par leur place : ZQSD d'un clavier français, WASD d'un clavier anglais
    const k = this.keys, v = new THREE.Vector3((k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0), (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0), (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0));
    if (v.lengthSq()) { this.camera.position.addScaledVector(v.applyQuaternion(this.camera.quaternion), dt * (k.has('ShiftLeft') ? 40 : 10)); this.camera.updateMatrixWorld(true); this.mode.reset(); }
    this.mode.sample();
    this.out.textContent = `${this.mode.count} / ${this.mode.max} échantillons`;
    if (this.saving) { this.saving = false; this.renderer.domElement.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'hoverrush-photo.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }, 'image/png'); }
  }
}
