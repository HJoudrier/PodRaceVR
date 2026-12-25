// Remplace js/gfx/fx/plume.js : flammes de réacteur, arc d'énergie, halos et jets du circuit. Géométrie et réglages du jeu, volumes
// intégrés en 24 pas.
import * as THREE from 'three';
import { Fn, If, Loop, Discard, attribute, float, vec2, vec3, vec4, mat3, transpose, uniform, positionGeometry, modelViewMatrix, cameraProjectionMatrix, sin, floor, fract, mix, smoothstep, clamp, max, min, abs, pow, exp, length, normalize, cross, dot, select, step } from 'three/tsl';
import { makePlume as basePlume, makeJets as baseJets } from '../../gfx/fx/plume.js?orig';
import { glow, vary, plumeNoise, rayTube, veil, OUT, time } from '../fx.js';
import { noiseAt } from '../scan.js';
export * from '../../gfx/fx/plume.js?orig';

const STEPS = 24;
const h1 = (n) => fract(sin(n.mul(127.1)).mul(43758.5453)).mul(2).sub(1);
const jag = (x, s) => { const i = floor(x); return mix(h1(i.add(s)), h1(i.add(1).add(s)), fract(x)); };

export function makePlume(look, noz, electrode) {
  const mesh = basePlume(look, noz, electrode), U = mesh.material.uniforms;
  mesh.material.dispose();
  const E = U.uEng.value.map((m) => uniform(m)), st = uniform(U.uState.value), hp2 = uniform(U.uHealth.value), arc = uniform(U.uArc.value), flameC = uniform(U.uFlame.value), arcC = uniform(U.uArcCol.value), tN = plumeNoise();
  const vP = vary('vec3', 'vPlP'), vK = vary('vec4', 'vPlK'), vQ = vary('vec2', 'vPlQ'), vCam = vary('vec3', 'vPlC');
  const vertex = Fn(() => {
    const F = attribute('aFx', 'vec4'), Z = attribute('aNoz', 'vec4'), p0 = positionGeometry, left = F.y.lessThan(0.5), t = st.x, thr = st.y, boost = st.z;
    const M = modelViewMatrix.mul(E[0]).toVar(); If(left.not(), () => { M.assign(modelViewMatrix.mul(E[1])); });
    const hp = select(left, hp2.x, hp2.y), out = vec4(OUT).toVar();
    vK.assign(vec4(F.x, 0, 1, 1)); vQ.assign(p0.xy); vP.assign(vec3(0)); vCam.assign(vec3(0));
    If(F.x.lessThan(0.5), () => {
      const flick = sin(t.mul(61).add(F.z.mul(40))).mul(0.06).add(0.94).add(float(1).sub(hp).mul(0.45).mul(h1(floor(t.mul(14)).add(F.z.mul(7)))));
      const len = thr.mul(3.5).add(boost.mul(2.9)).add(0.7).mul(Z.w).mul(flick).mul(hp.mul(0.7).add(0.3)), R = Z.z.mul(1.28), off = vec3(0, Z.x, Z.y);
      const q = vec3(p0.xy.mul(R), p0.z.mul(len)).toVar(), o = M.mul(vec4(off, 1)).xyz, mv = M.mul(vec4(q.add(off), 1)).toVar();
      vP.assign(q); vCam.assign(transpose(mat3(M)).mul(o).negate());
      vK.assign(vec4(0, thr.mul(0.75).add(0.25).add(boost.mul(0.35)).mul(hp.mul(0.65).add(0.35)).mul(veil(mv.z)), len, Z.z));
      out.assign(select(thr.add(boost).lessThan(0.02), OUT, cameraProjectionMatrix.mul(mv)));
    }).ElseIf(F.x.lessThan(1.5), () => {
      const A = E[0].mul(vec4(arc.x.negate(), arc.y, arc.z, 1)).xyz, B = E[1].mul(vec4(arc.x, arc.y, arc.z, 1)).xyz, sd = F.z;
      const strand = (u) => {
        const env = pow(max(sin(clamp(u, 0, 1).mul(3.14159)), 0), 0.7), f = t.mul(17).add(sd.mul(3.1)), k = floor(f), m = smoothstep(0.55, 1, fract(f));
        const o2 = (i) => { const s = sd.mul(91).add(k.add(i).mul(13.7)); return vec2(jag(u.mul(5), s).add(jag(u.mul(13), s.add(5)).mul(0.5)).add(jag(u.mul(31), s.add(9)).mul(0.22)), jag(u.mul(5), s.add(40)).add(jag(u.mul(13), s.add(45)).mul(0.5)).add(jag(u.mul(31), s.add(49)).mul(0.22))); };
        const o = mix(o2(0), o2(1), m).mul(env).mul(arc.w).mul(select(sd.lessThan(0.5), 0.75, 1.5));
        return modelViewMatrix.mul(vec4(mix(A, B, u).add(vec3(0, o.x.add(env.mul(0.1).mul(sin(t.mul(2.3).add(sd.mul(4))))), o.y)), 1)).xyz;
      };
      const a = strand(F.w.sub(0.012)).toVar(), b = strand(F.w.add(0.012)).toVar(), c = a.add(b).mul(0.5), n = normalize(cross(normalize(b.sub(a)), normalize(c)));
      const w = select(sd.lessThan(0.5), 0.3, 0.13).mul(boost.mul(0.5).add(1));
      vK.assign(vec4(1, st.w.mul(veil(c.z)).mul(select(sd.lessThan(0.5), 1, step(0, h1(floor(t.mul(11)).add(sd.mul(3)))).mul(0.65).add(0.35))), 1, 1));
      out.assign(select(st.w.lessThan(0.01), OUT, cameraProjectionMatrix.mul(vec4(c.add(n.mul(p0.y).mul(w)), 1))));
    }).Else(() => {
      const isArc = F.z.greaterThan(0.5), p = select(isArc, vec3(select(left, arc.x.negate(), arc.x), arc.y, arc.z), vec3(0, Z.x, Z.y.add(Z.z.mul(0.3))));
      const mv = M.mul(vec4(p, 1)).toVar(), face = max(0, dot(normalize(mv.xyz.negate()), normalize(M.element(2).xyz))).mul(0.75).add(0.25);
      const I = select(isArc, st.w.mul(0.55), thr.mul(0.5).add(0.1).add(boost.mul(0.7)).mul(face).mul(hp.mul(0.65).add(0.35))).mul(veil(mv.z)).toVar();
      vK.assign(vec4(2, I, select(isArc, 1, 0), 1));
      mv.xy.addAssign(p0.xy.mul(select(isArc, 0.42, Z.z.mul(boost.mul(0.8).add(2.7))))); mv.z.addAssign(select(isArc, 0.05, Z.z.mul(0.4)));
      out.assign(select(I.lessThan(0.01), OUT, cameraProjectionMatrix.mul(mv)));
    });
    return out;
  })();
  const fragment = Fn(() => {
    const col = vec3(0).toVar(), t = st.x, boost = st.z;
    If(vK.x.lessThan(0.5), () => {
      const d = normalize(vP.sub(vCam)), R = vK.w, L = vK.z, r2 = rayTube(vCam, d, R.mul(1.26), L), ds = r2.y.sub(r2.x).div(STEPS).toVar();
      If(ds.lessThanEqual(0), () => { Discard(); });
      const hot = mix(vec3(1, 0.7, 0.36), vec3(0.42, 0.68, 1), boost), body = mix(flameC, vec3(0.12, 0.34, 1), boost.mul(0.85)), s = r2.x.add(ds.mul(noiseAt(5))).toVar(), cell = R.mul(mix(1.55, 1.9, boost));
      Loop(STEPS, () => {
        const p = vCam.add(d.mul(s)).toVar(); s.addAssign(ds);
        const z = clamp(p.z.div(L), 0, 1), n = tN.sample(vec2(p.x.mul(0.9).add(p.y.mul(0.55)), p.z.mul(0.24).sub(t.mul(2.6)))).level(0).g.sub(0.5);
        const r = length(p.xy).div(R.mul(float(1.05).sub(pow(z, 1.35).mul(0.75))).mul(n.mul(z.mul(1.5).add(0.25)).add(1))), k = p.z.div(cell), fall = float(1).sub(z);
        const w = fract(k.add(0.35)).sub(0.5).mul(4.6), dia = exp(w.mul(w).negate()).mul(exp(r.mul(r).mul(-7.29))).mul(exp(k.mul(-0.32)));
        const core = exp(r.mul(r).mul(-7)).mul(fall).mul(fall), sheath = exp(r.mul(r).mul(-2.2)).mul(fall).mul(n.mul(0.9).add(0.55));
        col.addAssign(hot.mul(core.mul(1.5).add(dia.mul(boost.mul(3).add(3)))).add(body.mul(max(0, sheath)).mul(1.7)).mul(smoothstep(1.25, 0.85, r)));
      });
      col.mulAssign(ds.div(R).mul(vK.y).mul(3.4)); col.divAssign(max(col.r, max(col.g, col.b)).mul(0.12).add(1));
    }).ElseIf(vK.x.lessThan(1.5), () => {
      const v = abs(vQ.y), v2 = v.mul(v);
      col.assign(vec3(0.8, 0.92, 1).mul(exp(v2.mul(-420))).mul(34).add(arcC.mul(exp(v2.mul(-40)).mul(3.6).add(pow(max(0, float(1).sub(v)), 3).mul(0.4)))).mul(vK.y));
    }).Else(() => {
      const v = length(vQ), g = pow(max(0, float(1).sub(v)), 2.6);
      col.assign(mix(mix(flameC, vec3(0.5, 0.75, 1), boost.mul(0.7)), arcC, vK.z).mul(g.mul(0.3).add(pow(g, 5).mul(2.4))).mul(vK.y));
    });
    return vec4(col, min(1, max(col.r, max(col.g, col.b)).mul(0.5)));
  })();
  mesh.material = glow(vertex, fragment, { side: THREE.BackSide });
  mesh.material.uniforms = U;                              // le jeu écrit l'état du réacteur dans ces mêmes objets
  return mesh;
}

export function makeJets(n) {
  const J = baseJets(n), old = J.mesh, tN = plumeNoise();
  // les matrices des jets sont lues comme quatre attributs : le volume est décrit dans le repère de la buse
  const im = new THREE.InstancedInterleavedBuffer(old.instanceMatrix.array, 16, 1), g = old.geometry;
  for (let i = 0; i < 4; i++) g.setAttribute('iM' + i, new THREE.InterleavedBufferAttribute(im, 4, i * 4));
  g.instanceCount = n;
  const mesh = new THREE.Mesh(g); mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.count = n;
  mesh.instanceMatrix = old.instanceMatrix; mesh.setMatrixAt = (i, m) => { m.toArray(old.instanceMatrix.array, i * 16); im.needsUpdate = true; };
  const vP = vary('vec3', 'vJP'), vCam = vary('vec3', 'vJC'), vJ = vary('vec4', 'vJJ'), vA = vary('vec3', 'vJA'), vB = vary('vec3', 'vJB'), vU = vary('vec4', 'vJU');
  const vertex = Fn(() => {
    const j = attribute('iJet', 'vec4'), c = attribute('iCore', 'vec4'), m = [0, 1, 2, 3].map((i) => attribute('iM' + i, 'vec4')), p0 = positionGeometry;
    const grow = smoothstep(0, 0.16, time.sub(j.x)).mul(float(1).sub(smoothstep(0, 0.32, time.sub(j.y)))).toVar(), L = j.z.mul(grow.mul(0.85).add(0.15)), R = j.w;
    const U = vec3(m[0].y, m[1].y, m[2].y), q = vec3(p0.xy.mul(R), p0.z.mul(L)).toVar();
    q.addAssign(U.mul(max(0, float(0.08).sub(c.w.add(dot(q, U))))));
    const world = (v) => m[0].xyz.mul(v.x).add(m[1].xyz.mul(v.y)).add(m[2].xyz.mul(v.z)).add(m[3].xyz), view = (v) => modelViewMatrix.mul(vec4(world(v), 1)).xyz, o = view(vec3(0)).toVar();
    const ax = [0, 1, 2].map((i) => mat3(modelViewMatrix).mul(m[i].xyz));
    vP.assign(q); vCam.assign(vec3(dot(ax[0], o), dot(ax[1], o), dot(ax[2], o)).negate()); vJ.assign(vec4(L, R, grow, fract(m[3].x.mul(0.137).add(m[3].z.mul(0.071))).mul(9)));
    vA.assign(c.rgb); vB.assign(attribute('iEdge', 'vec3')); vU.assign(vec4(U, c.w));
    return select(grow.lessThanEqual(0.001), OUT, cameraProjectionMatrix.mul(vec4(view(q), 1)));
  })();
  const fragment = Fn(() => {
    const d = normalize(vP.sub(vCam)), L = vJ.x, R = vJ.y, r2 = rayTube(vCam, d, R, L), ds = r2.y.sub(r2.x).div(STEPS).toVar(), s = r2.x.add(ds.mul(noiseAt(6))).toVar(), tr = float(1).toVar(), col = vec3(0).toVar();
    If(ds.lessThanEqual(0), () => { Discard(); });
    Loop(STEPS, () => {
      const p = vCam.add(d.mul(s)).toVar(); s.addAssign(ds);
      const h = vU.w.add(dot(p, vU.xyz)), z = clamp(p.z.div(L), 0, 1).toVar(), sp = time.mul(1.55).add(vJ.w);
      const n = tN.sample(vec2(p.x.mul(0.11).add(p.y.mul(0.05)), p.z.mul(0.062).sub(sp))).level(0).r.mul(0.62).add(tN.sample(vec2(p.y.mul(0.17).sub(p.x.mul(0.07)), p.z.mul(0.12).sub(sp.mul(1.7)))).level(0).b.mul(0.55)).toVar();
      p.subAssign(vU.xyz.mul(z.mul(z).mul(0.9)));
      const w = R.mul(pow(z, 0.62).mul(0.68).add(0.1)).mul(float(1).sub(smoothstep(0.7, 1, z).mul(0.5))), r = length(p.xy).div(w);
      const den = clamp(float(1.12).sub(r).mul(1.5).add(n.sub(0.62).mul(z.mul(3.2).add(1.3))), 0, 1).mul(smoothstep(1, 0.6, z.add(float(0.5).sub(n).mul(0.5)))).mul(smoothstep(-0.05, 0.9, h));
      const a = float(1).sub(exp(den.mul(ds).mul(-0.6))), heat = clamp(den.mul(0.5).add(n.sub(0.6).mul(2.4)).sub(z.mul(0.6)).sub(r.mul(0.3)).add(0.5), 0, 1);
      const e = mix(mix(vB.mul(vB).mul(0.5), vB.mul(0.9).add(vA.mul(0.05)), smoothstep(0, 0.35, heat)), mix(vB.mul(1.1).add(vA.mul(0.24)), vA, smoothstep(0.6, 1, heat)), smoothstep(0.2, 0.7, heat)).mul(heat.mul(0.5).add(0.3).add(heat.mul(heat).mul(heat).mul(3.5)));
      col.addAssign(e.mul(a).mul(tr)); tr.mulAssign(float(1).sub(a.mul(0.85)));
    });
    return vec4(col.mul(vJ.z).mul(1.5), float(1).sub(tr).mul(vJ.z));
  })();
  mesh.material = glow(vertex, fragment, { side: THREE.BackSide });
  old.material.dispose();
  return { ...J, mesh };
}
