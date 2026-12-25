// Spectateurs des tribunes et postes de pillards : animations de sommets (TSL), mêmes attributs que le jeu.
import { Fn, If, attribute, float, vec2, vec3, positionLocal, instanceColor, sin, cos, fract, max, min, mix, smoothstep, clamp, select, exp, varying } from 'three/tsl';
import { uTime, uWind } from './material.js';

export function crowd(m) {
  const part = attribute('aPart', 'float'), fan = attribute('aFan', 'vec2'), t = uTime, w = t.mul(fract(fan.x.mul(3.7)).mul(3).add(5)).add(fan.x.mul(40)), j = max(0, sin(w)).mul(fan.y);
  const up = smoothstep(0.2, 0.9, sin(t.mul(0.8).add(fan.x.mul(19))).mul(0.5).add(0.5)).mul(fan.y), p = positionLocal;
  m.positionNode = p.add(vec3(sin(w.mul(0.5)).mul(0.05).mul(p.y), j.mul(0.16).add(select(part.greaterThan(1.5).and(p.y.greaterThan(1.45)), up.mul(0.38), float(0))), 0));
  const skin = mix(vec3(0.56, 0.34, 0.22), vec3(0.16, 0.08, 0.05), fract(fan.x.mul(7)));
  m.colorNode = varying(select(part.greaterThan(0.5), skin, instanceColor.rgb));
  return m;
}

const rot = (v, a) => { const c = cos(a), s = sin(a); return vec2(c.mul(v.x).sub(s.mul(v.y)), s.mul(v.x).add(c.mul(v.y))); };
// ids : numéros de pièces { FLAG, FIX, GUN, ROBE, HEAD, DECK } de js/gfx/fx/raiderMesh.js
export function raiderPose(ids) {
  const { FLAG, FIX, GUN, ROBE, HEAD, DECK } = ids;
  return Fn(() => {
    const part = attribute('aPart', 'vec4').x, aim = attribute('iAim', 'vec4'), act = attribute('iAct', 'vec4'), T = uTime;
    const p = attribute('position', 'vec3').toVar(), ph = fract(aim.w.mul(7.1)).mul(6.28), is = (k) => part.sub(k).abs().lessThan(0.5);
    If(is(FLAG), () => {
      const u = p.x.add(1.45).div(2.3), a = T.mul(uWind.z.mul(4).add(3)).add(ph);
      p.z.addAssign(u.mul(0.34).mul(sin(a.sub(u.mul(6))))); p.y.addAssign(u.mul(0.07).mul(sin(a.mul(0.7).sub(u.mul(4)))).sub(u.mul(u).mul(0.25).mul(float(1).sub(uWind.z))));
    }).ElseIf(is(FIX).not(), () => {
      const k = smoothstep(0, 0.3, T.sub(aim.z)), yaw = mix(aim.x, aim.y, k), duck = mix(act.y, act.z, smoothstep(0, select(act.z.greaterThan(act.y), 0.38, 0.55), T.sub(act.w))).toVar();
      const shot = T.sub(act.x), kick = select(shot.greaterThan(0), exp(shot.mul(-9)).mul(min(1, shot.mul(60))), 0).toVar();
      If(is(GUN), () => {
        const c = vec3(0.85, 3.7, -0.55), q = p.sub(c).toVar(); q.z.addAssign(kick.mul(0.3));
        q.yz.assign(rot(q.yz, aim.w.mul(k).mul(float(1).sub(duck.mul(0.6))).add(kick.mul(0.035)))); p.assign(q.add(c));
      }).ElseIf(is(ROBE), () => {
        const y0 = p.y.sub(DECK), low = float(1).sub(clamp(y0.div(1.35), 0, 1)), w = sin(T.mul(2.6).add(ph).add(p.x.mul(5)).add(p.z.mul(4)));
        const d = p.xz.sub(vec2(0.36, 0.72)).mul(duck).mul(0.28).add(uWind.xy.mul(low).mul(uWind.z.mul(0.13).add(0.05)).mul(w.add(1)));
        p.assign(vec3(p.x.add(d.x), y0.mul(float(1).sub(duck.mul(0.52))).add(DECK), p.z.add(d.y)));
      }).Else(() => {
        If(is(HEAD), () => {
          const c = vec3(0.36, DECK + 2.1, 0.72), q = p.sub(c).toVar();
          q.xz.assign(rot(q.xz, sin(T.mul(0.45).add(ph)).mul(0.55).mul(smoothstep(1.5, 4, T.sub(aim.z))))); q.yz.assign(rot(q.yz, duck.mul(0.42).sub(kick.mul(0.1)))); p.assign(q.add(c));
        });
        const h = vec3(0.36, DECK + 1.35, 0.72), q = p.sub(h).toVar();
        q.yz.assign(rot(q.yz, kick.mul(0.16).sub(duck.mul(0.62)))); p.assign(q.add(h)); p.y.subAssign(duck.mul(0.68)); p.z.addAssign(kick.mul(0.1).add(duck.mul(0.12)));
      });
      p.xz.assign(rot(p.xz, yaw.negate()));
    });
    return p;
  })();
}
