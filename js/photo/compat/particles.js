// Remplace js/gfx/fx/particles.js : même moteur (état écrit une fois, trajectoire calculée par la carte graphique), shaders en TSL et
// particules douces, qui se fondent dans le décor au lieu de le couper.
import * as THREE from 'three';
import { Fn, If, Discard, attribute, float, int, vec2, vec3, vec4, uniform, uniformArray, texture, positionGeometry, cameraViewMatrix, cameraWorldMatrix, cameraProjectionMatrix, sin, cos, exp, pow, sqrt, fract, floor, mod, mix, step, smoothstep, clamp, max, min, abs, length, normalize, cross, dot, select } from 'three/tsl';
import { Particles as Base } from '../../gfx/fx/particles.js?orig';
import { glow, vary, OUT } from '../fx.js';
import { aerialAt } from '../sky.js';

const ROWS = 7;
const gone = (o) => { o.assign(OUT); };

function particleMaterial(u, light) {
  const def = uniformArray(Array.from({ length: u.uDef.value.length / 4 }, (_, i) => new THREE.Vector4().fromArray(u.uDef.value, i * 4)), 'vec4');
  const now = uniform(1).onRenderUpdate(() => u.uNow.value), maxFrac = uniform(0.6).onRenderUpdate(() => u.uMaxFrac.value), wind = uniform(u.uWind.value), A = uniform(light.uSkyA.value), B = uniform(light.uSkyB.value), sunC = uniform(light.uSunCol.value), sunD = uniform(light.uSunD.value);
  const flip = texture(u.tFlip.value).onRenderUpdate(() => { if (flip.value !== u.tFlip.value) flip.value = u.tFlip.value; });
  const vUv4 = vary('vec4', 'vPaU'), vQ = vary('vec2', 'vPaQ'), vCol = vary('vec4', 'vPaC'), vEdge = vary('vec3', 'vPaE'), vL = vary('vec3', 'vPaL'), vR = vary('vec3', 'vPaR'), vU = vary('vec3', 'vPaT'), vF = vary('vec3', 'vPaF'), vK = vary('vec4', 'vPaK'), vH = vary('vec2', 'vPaH'), vW = vary('vec3', 'vPaW');
  const path = Fn(([iA, iB, floorY, t0, bounce, ph, swirl, seed]) => {
    const p = iA.toVar(), v = iB.toVar(), t = t0.toVar(), done = float(0).toVar();
    If(bounce.greaterThan(0), () => {
      for (let i = 0; i < 3; i++) If(done.lessThan(0.5), () => {
        const h = max(0, p.y.sub(floorY)), s = v.y.add(sqrt(max(v.y.mul(v.y).add(ph.y.mul(h).mul(2)), 0))).div(ph.y).toVar(), q = min(s, t).toVar();
        p.addAssign(v.mul(q)); p.y.subAssign(ph.y.mul(q).mul(q).mul(0.5));
        If(s.greaterThanEqual(t), () => { done.assign(1); }).Else(() => { p.y.assign(floorY); v.assign(vec3(v.x.mul(0.62), ph.y.mul(s).sub(v.y).mul(bounce), v.z.mul(0.62))); t.subAssign(s); });
      });
    }).Else(() => {
      const k = max(ph.x, 0.02), vi = vec3(wind.x.mul(wind.z).mul(9).mul(ph.z), ph.y.negate().div(k), wind.y.mul(wind.z).mul(9).mul(ph.z));
      p.addAssign(vi.mul(t).add(v.sub(vi).mul(float(1).sub(exp(k.mul(t).negate()))).div(k)));
      p.addAssign(vec3(sin(seed.mul(71).add(t.mul(1.9))), sin(seed.mul(37).add(t.mul(1.3))).mul(0.5), cos(seed.mul(53).add(t.mul(1.6)))).mul(ph.w).mul(min(t, 1.5)));
      const a = seed.mul(6.28).add(select(seed.greaterThan(0.5), 1, -1).mul(5.5).mul(t).div(t.add(0.4)));
      p.addAssign(vec3(cos(a), 0, sin(a)).mul(swirl).mul(t.add(0.35)));
    });
    return p;
  });
  const vertex = Fn(() => {
    const iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), iC = attribute('iC', 'vec4'), iD = attribute('iD', 'vec4'), out = vec4(OUT).toVar();
    const ty = int(floor(iC.x)).mul(ROWS).toVar(), seed = fract(iC.x).toVar(), age = now.sub(iA.w).toVar(), life = max(iB.w, 1e-3), U = clamp(age.div(life), 0, 1).toVar();
    const d = Array.from({ length: ROWS }, (_, i) => def.element(ty.add(i)).toVar()), [d0, d1, d2, d3, d4, d5, d6] = d, layer = d0.x, lit = d6.w;
    const q = positionGeometry.xy, size = mix(d1.x, d1.y, pow(U, d1.z)).mul(iC.y).toVar(), p = path(iA.xyz, iB.xyz, iC.z, age, d0.w, d4, d2.w, seed).toVar();
    If(d0.w.lessThanEqual(0).and(layer.greaterThanEqual(0)), () => { p.y.assign(max(p.y, iC.z.add(size.mul(0.22)))); });
    const mv = cameraViewMatrix.mul(vec4(p, 1)).xyz.toVar(), dist = mv.z.negate().toVar(), big = step(0.3, d1.y), near = mix(smoothstep(0.3, 1, dist), smoothstep(1.4, 7, dist), big);
    const cap = maxFrac.mul(max(dist, 0.1)).div(cameraProjectionMatrix.element(1).y).toVar(), over = min(1, cap.div(max(size, 1e-3)));
    const alpha = d2.x.mul(iD.w).mul(smoothstep(0, max(d2.y, 1e-3), U)).mul(pow(float(1).sub(U), d2.z)).mul(near).mul(mix(0.7, 1, over)).toVar();
    size.assign(select(big.greaterThan(0.5), min(size, cap), size));
    const s2 = fract(seed.mul(17.31)), a = s2.sub(0.5).mul(6.2832).mul(d3.w).add(d1.w.mul(age).mul(select(seed.greaterThan(0.5), 1, -1))), mir = select(s2.greaterThan(0.5).and(layer.greaterThanEqual(0)).and(layer.lessThan(1.5)), float(-1), float(1)).toVar(), ca = cos(a), sa = sin(a);
    const right = vec3(ca, sa, 0).toVar(), up = vec3(sa.negate(), ca, 0).toVar(), mvp = vec3(0).toVar(), wp = p.toVar();
    vQ.assign(q); vH.assign(vec2(1e3, 1));
    If(d0.y.greaterThan(0.5), () => {
      wp.assign(vec3(p.x.add(q.x.mul(ca).sub(q.y.mul(sa)).mul(size)), iC.z.add(0.06), p.z.add(q.x.mul(sa).add(q.y.mul(ca)).mul(size)))); mvp.assign(cameraViewMatrix.mul(vec4(wp, 1)).xyz);
    }).ElseIf(layer.equal(-2), () => {
      const b = cameraViewMatrix.mul(vec4(path(iA.xyz, iB.xyz, iC.z, max(0, age.sub(d0.z)), d0.w, d4, float(0), seed), 1)).xyz.toVar(), ax = mv.sub(b), px = dist.mul(0.0011), dir = select(length(ax).greaterThan(1e-4), normalize(ax), vec3(0, 1, 0)).toVar(), sd = normalize(cross(dir, normalize(mv)));
      alpha.mulAssign(clamp(size.div(px), 0.25, 1)); size.assign(max(size, px));
      mvp.assign(mix(b, mv, q.y.mul(0.5).add(0.5)).add(sd.mul(q.x).mul(size)).add(dir.mul(q.y).mul(size)));
    }).Else(() => {
      mvp.assign(mv.add(right.mul(q.x).add(up.mul(q.y)).mul(size))); wp.assign(cameraWorldMatrix.mul(vec4(mvp, 1)).xyz);
      vH.assign(vec2(wp.y.sub(iC.z), select(layer.greaterThanEqual(0), float(1).div(size.mul(0.22).add(0.35)), 1e3))); mvp.z.addAssign(size.mul(0.25));
    });
    const loop = d3.z.greaterThan(0), fr = select(loop, mod(seed.mul(64).add(age.mul(d3.z)), 64), mix(d3.x, d3.y, U)).toVar(), f0 = floor(fr).toVar(), f1 = select(loop, mod(f0.add(1), 64), min(f0.add(1), 63)).toVar();
    const uv = vec2(q.x.mul(mir).mul(0.5).add(0.5), float(0.5).sub(q.y.mul(0.5))).mul(0.984).add(0.008), at = (f) => uv.add(vec2(mod(f, 8), floor(f.div(8)))).mul(0.125);
    vUv4.assign(vec4(at(f0), at(f1))); vK.assign(vec4(layer, fract(fr), d5.w, select(lit.greaterThan(0.5), 0, 1))); vEdge.assign(d6.xyz.mul(iD.xyz)); vW.assign(wp);
    vCol.assign(vec4(select(layer.greaterThanEqual(1), d5.xyz, mix(d5.xyz, d6.xyz, select(layer.equal(-2), sqrt(U), U))).mul(iD.xyz), alpha));
    // éclairage à six directions : soleil et ciel projetés sur les axes de la planche
    const s = cameraViewMatrix.mul(vec4(sunD, 0)).xyz, sun = sunC.mul(iC.w).mul(0.3183).toVar(), R = right.mul(mir), wu = cameraViewMatrix.element(1).xyz, sr = dot(s, R), su = dot(s, up), uR = dot(wu, R), uU = dot(wu, up), zen = A.xyz, gnd = B.xyz;
    const half = (k, l) => sun.mul(max(0, k)).add(zen.mul(max(0, l)).mul(0.5)).add(gnd.mul(max(0, l.negate())).mul(0.5));
    vR.assign(half(sr, uR)); vL.assign(half(sr.negate(), uR.negate())); vU.assign(sun.mul(max(0, su)).add(zen.mul(max(0, uU)).mul(0.6)));
    vF.assign(zen.add(gnd).mul(0.275).add(gnd.mul(max(0, su.negate())).mul(0.15)).add(sun.mul(max(0, s.z).mul(0.55).add(pow(max(0, s.z.negate()), 4).mul(0.7)))));
    out.assign(cameraProjectionMatrix.mul(vec4(mvp, 1)));
    If(age.lessThan(0).or(age.greaterThanEqual(life)).or(alpha.lessThan(0.004)).or(dist.lessThan(0.1)), () => { gone(out); });
    return out;
  })();
  const fragment = Fn(() => {
    const a = float(0).toVar(), add = vK.w.toVar(), c = vec3(0).toVar(), lay = vK.x;
    const read = (uv, l) => flip.sample(uv).depth(int(l)).level(0);
    If(lay.greaterThanEqual(-0.01), () => {
      const l = floor(lay.add(0.5)), t = mix(read(vUv4.xy, l), read(vUv4.zw, l), vK.y).toVar(), e = smoothstep(vec2(1), vec2(0.72), abs(vQ));
      a.assign(t.a.mul(vCol.a).mul(clamp(vH.x.mul(vH.y), 0, 1)).mul(e.x).mul(e.y));
      const six = (k) => vL.mul(k).add(vU.mul(t.g)).add(vR.mul(t.b)).add(vF);
      If(lay.lessThan(0.5), () => { c.assign(vCol.rgb.mul(six(t.r))); }).Else(() => {
        const h = clamp(t.r.mul(vCol.a.mul(0.65).add(0.35)), 0, 1);
        c.assign(vec3(0.03, 0.027, 0.025).mul(six(clamp(float(1.1).sub(t.b.mul(0.6)), 0, 1))).add(mix(vEdge, vCol.rgb, smoothstep(0.15, 0.95, h)).mul(h).mul(h).mul(vK.z).mul(1.6))); add.assign(h.mul(float(1).sub(t.a)).mul(0.6));
      });
    }).ElseIf(lay.greaterThan(-1.5), () => { const g = pow(max(float(1).sub(length(vQ)), 0), 2.4); a.assign(g.add(pow(g, 6).mul(1.5)).mul(vCol.a)); c.assign(vCol.rgb.mul(vK.z)); })
      .ElseIf(lay.greaterThan(-2.5), () => { a.assign(float(1).sub(vQ.x.mul(vQ.x)).mul(smoothstep(-1, 0.6, vQ.y)).mul(smoothstep(1, 0.8, vQ.y)).mul(vCol.a)); c.assign(vCol.rgb.mul(select(add.greaterThan(0.5), vec3(vK.z.mul(2)), vU.add(vF)))); })
      .ElseIf(lay.greaterThan(-3.5), () => { const d = length(vQ); a.assign(smoothstep(0.62, 0.93, d).mul(smoothstep(1, 0.95, d)).mul(vCol.a)); c.assign(vCol.rgb.mul(vK.z)); })
      .Else(() => { a.assign(smoothstep(1, 0.2, length(vQ).add(float(0.6).sub(read(vQ.mul(0.42).add(0.5).add(vec2(4, 3)).mul(0.125), float(0)).a).mul(0.55))).mul(vCol.a)); c.assign(vCol.rgb.mul(vU.add(vF))); });
    If(a.lessThan(0.004), () => { Discard(); });
    const seen = aerialAt(c, vW);
    return vec4(seen.mul(a), a.mul(max(float(1).sub(add), min(1, max(c.r, max(c.g, c.b)).mul(0.5)).mul(0.8))));
  })();
  return glow(vertex, fragment);
}

function lineMaterial(L) {
  const U = Object.fromEntries(['uCam', 'uVel', 'uLine', 'uTint', 'uSkyA', 'uSunCol'].map((k) => [k, uniform(L[k].value)])), vC = vary('vec3', 'vLiC'), vQ = vary('vec2', 'vLiQ');
  const vertex = Fn(() => {
    const seed = attribute('iSeed', 'vec3'), q = positionGeometry, B = vec3(U.uLine.x.mul(2), 13, U.uLine.x.mul(2)), c = vec3(U.uCam.x, 0, U.uCam.z), p = fract(seed.sub(c.div(B))).sub(0.5).mul(B).add(c).toVar();
    p.y.assign(U.uLine.y.add(0.25).add(seed.y.mul(seed.y).mul(12.5)));
    const a = cameraViewMatrix.mul(vec4(p, 1)).xyz.toVar(), b = cameraViewMatrix.mul(vec4(p.sub(U.uVel.mul(U.uLine.z).mul(seed.z.mul(0.8).add(0.6))), 1)).xyz.toVar(), d = a.z.negate(), r = p.xz.sub(U.uCam.xz);
    const edge = float(1).sub(smoothstep(0.55, 0.98, length(r).div(U.uLine.x))), vv = U.uVel.xz, side = smoothstep(1.6, 4.5, length(r.sub(vv.mul(dot(r, vv)).div(max(1, dot(vv, vv))))));
    const ax = a.sub(b), n = normalize(cross(select(length(ax).greaterThan(1e-3), normalize(ax), vec3(1, 0, 0)), normalize(a))), w = max(0.012, d.mul(0.0009));
    vQ.assign(q.xy); vC.assign(U.uTint.mul(U.uSkyA.xyz.add(U.uSunCol.mul(0.255))).mul(edge).mul(side).mul(smoothstep(1.5, 5, d)).mul(U.uLine.w).mul(clamp(float(0.012).div(w), 0.25, 1)));
    return select(d.lessThan(0.3).or(b.z.greaterThan(-0.3)).or(U.uLine.w.lessThan(0.01)), OUT, cameraProjectionMatrix.mul(vec4(mix(b, a, q.y.mul(0.5).add(0.5)).add(n.mul(q.x).mul(w)), 1)));
  })();
  return glow(vertex, vec4(vC.mul(float(1).sub(vQ.x.mul(vQ.x))).mul(vQ.y.mul(0.22).add(0.22)), 0));
}

export class Particles extends Base {
  constructor(scene, max_ = 6144) {
    super(scene, max_);
    const old = this.mat;
    this.mesh.material = this.mat = particleMaterial(this.uniforms, this.light); this.mat.defines = { FX_DYN: 2 };
    this.lines.material.dispose(); this.lines.material = lineMaterial(this.lineU); old.dispose();
  }
  update(...a) {
    super.update(...a);
    // l'envoi suit toujours cette mise à jour : la plage écrite peut être oubliée tout de suite
    this.dirty0 = this.max; this.dirty1 = -1;
  }
}
