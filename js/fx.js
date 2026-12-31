// Smoke, sparks, spray, tyre marks, rain and lightning. Fixed pools: nothing is created while you drive.
import { AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, LineSegments, Mesh, Points, ShaderMaterial } from 'three';
import { U, GLSL_ROAD, END, endPars, endUniforms } from './look.js';
import { LITE } from './tier.js';
import { height } from './road.js';
const SM = LITE ? 110 : 260, SP = LITE ? 220 : 420, MARKS = LITE ? 500 : 900;
const buf = (n, k) => new BufferAttribute(new Float32Array(n * k), k).setUsage(DynamicDrawUsage);
export class Effects {
  constructor(scene) {
    this.group = new Group(); scene.add(this.group); this.origin = 0; this.level = 3;
    // smoke: soft balls that grow and fade; lit by the sky, warmer by night lamps
    this.smoke = Array.from({ length: SM }, () => ({ life: 0 })); this.si = 0;
    const g = this.sg = new BufferGeometry(); g.setAttribute('position', buf(SM, 3)); g.setAttribute('look', buf(SM, 4));
    this.sm = new ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, uniforms: { uSize: { value: 900 }, uAmb: U.uAmb, uSunCol: U.uSunCol, uNight: U.uNight, ...endUniforms() }, vertexShader: `attribute vec4 look; varying vec4 vL; varying vec3 vP; varying float vF; uniform float uSize; void main() { vL = look; vP = position; vec4 p = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; float d = max(-p.z, 0.3);
      if (look.z > 1.5) { gl_PointSize = min(uSize / 1.25 * 0.5 * projectionMatrix[1][1] * look.x * 1.2 / d, 1023.0); vL.y *= clamp((length(p.xyz) - 1.5) / 3.5, 0.0, 1.0); vF = 1.2 * max(0.15, (cameraPosition.y - position.y) / length(p.xyz)); }
      else { gl_PointSize = min(uSize * look.x / d, 420.0); vL.y *= smoothstep(0.3, 2.0, -p.z); vF = 0.0; } }`,
      fragmentShader: `varying vec4 vL; varying vec3 vP; varying float vF; uniform vec3 uAmb, uSunCol; uniform float uNight; ${endPars} void main() { vec2 q = (gl_PointCoord - 0.5) * 2.0;
      if (vL.z > 1.5) {                              // tyre smoke: a low, wide ball of haze, thick in the middle, thinner where it meets the road
        float up = -q.y * 2.0, rr = q.x * q.x + up * up; if (rr >= 1.0) discard; vec3 p = vec3(-vP.z, vP.x + q.x * vL.x * 0.6, vP.y + up * vL.x * 0.3) * 0.9; float wisp = 0.55 + 0.45 * sin(p.x + sin(p.z * 1.7) * 2.0) * sin(p.y * 1.3 + sin(p.x * 0.9) * 2.0);
        float o = pow(1.0 - rr, 1.3) * vL.y * wisp * clamp((vL.w + up * vL.x * 0.3) / vF, 0.0, 1.0); if (o < 0.003) discard; gl_FragColor = vec4(0.62, 0.62, 0.63, o); ${END()} return; }
      float a = vL.w; q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q; float r = length(q), n = 0.5 + 0.5 * sin(q.x * 5.0 + a * 7.0) * sin(q.y * 4.0 + a * 3.0); float k = smoothstep(1.0, 0.1, r + n * 0.28) * vL.y; if (k < 0.004) discard; gl_FragColor = vec4((uAmb * 0.9 + uSunCol * 0.42 + vec3(0.10, 0.085, 0.07) * uNight) * vL.z, k); ${END()} }` });
    this.sPts = new Points(g, this.sm); this.sPts.frustumCulled = false; this.sPts.renderOrder = 1200; this.group.add(this.sPts);
    // sparks and water drops: short bright streaks
    this.spark = Array.from({ length: SP }, () => ({ life: 0 })); this.pi = 0; const h = this.pg = new BufferGeometry(); h.setAttribute('position', buf(SP * 2, 3)); h.setAttribute('color', buf(SP * 2, 3));
    this.pLines = new LineSegments(h, new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, uniforms: endUniforms(), vertexShader: 'attribute vec3 color; varying vec3 vC; void main() { vC = color; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }', fragmentShader: `varying vec3 vC; ${endPars} void main() { gl_FragColor = vec4(vC, 1.0); ${END(1)} }` })); this.pLines.frustumCulled = false; this.pLines.renderOrder = 1201; this.group.add(this.pLines);
    // tyre marks
    const m = this.mg = new BufferGeometry(); m.setAttribute('position', buf(MARKS * 4, 3)); m.setAttribute('dark', buf(MARKS * 4, 1)); m.setAttribute('across', new BufferAttribute(Float32Array.from({ length: MARKS * 4 }, (_, i) => i % 2 ? -1 : 1), 1)); const idx = new Uint16Array(MARKS * 6); for (let i = 0; i < MARKS; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6); m.setIndex(new BufferAttribute(idx, 1)); this.mi = 0; this.lastMark = {};
    this.marks = new Mesh(m, new ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, side: 2, uniforms: endUniforms(), vertexShader: 'attribute float dark, across; varying float vD, vW; varying vec2 vQ; void main() { vW = across; vQ = vec2(-position.z, position.x) * 100.0; vec4 p = modelViewMatrix * vec4(position, 1.0); vD = dark * smoothstep(170.0, 60.0, -p.z); p.xyz *= 0.999; gl_Position = projectionMatrix * p; }', fragmentShader: `${endPars} varying float vD, vW; varying vec2 vQ; float hk(vec2 z) { return fract(sin(dot(z, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() { float w = abs(vW), e = 1.0 - smoothstep(0.80, 1.0, w), r = 0.62 + 0.38 * smoothstep(0.35, 0.75, w); r *= 1.0 - 0.45 * smoothstep(0.80, 0.98, abs(sin((vW * 0.5 + 0.5) * 15.7))); vec2 q = mod(abs(vQ), 5000.0) * vec2(0.35, 0.9), i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); float n = mix(mix(hk(i), hk(i + vec2(1, 0)), f.x), mix(hk(i + vec2(0, 1)), hk(i + vec2(1, 1)), f.x), f.y);
      gl_FragColor = vec4(0.006, 0.006, 0.007, clamp(vD * 1.5 * e * r * (0.6 + 0.6 * n), 0.0, 1.0) * 0.9); ${END()} }` })); this.marks.frustumCulled = false; this.marks.renderOrder = 605; this.group.add(this.marks);
    // rain: lines in a box that travels with the camera, moved entirely by the graphics chip
    const N = 2600, r = new BufferGeometry(), a = new Float32Array(N * 6), t = new Float32Array(N * 2); for (let i = 0; i < N; i++) { const p = [Math.random(), Math.random(), Math.random()]; a.set([...p, ...p], i * 6); t[i * 2 + 1] = 1; } r.setAttribute('position', new BufferAttribute(a, 3)); r.setAttribute('end', new BufferAttribute(t, 1)); this.rainN = N;
    this.rainMat = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, uniforms: { ...U, ...endUniforms(), uMove: { value: 0 }, uSpeed: { value: 0 } }, vertexShader: `attribute float end; varying float vA; varying vec3 vC; uniform float uTime, uMove, uSpeed, uNight, uFlash; ${GLSL_ROAD.split('\n').filter(l => /^float/.test(l)).join('\n')}
      void main() { vec3 box = vec3(26.0, 12.0, 34.0), p = position * box; p.y -= uTime * 10.5; p = mod(p - vec3(cameraPosition.x, cameraPosition.y, cameraPosition.z), box) - box * 0.5 + cameraPosition; p.z -= 9.0; p += end * vec3(0.03, 0.30, -0.004 - uSpeed * 0.006);
      float under = roadDip(-p.z) * step(abs(wrapAt(-p.z, 525.0)), 20.0); vec4 q = viewMatrix * vec4(p, 1.0); float d = -q.z; vA = (1.0 - end * 0.7) * smoothstep(0.8, 3.0, d) * smoothstep(26.0, 10.0, d) * (1.0 - under); float k = -p.z / 50.0, l = abs(k - floor(k + 0.5)) * 50.0; vC = vec3(0.16, 0.17, 0.20) + vec3(1.0, 0.75, 0.45) * exp(-l * l / 60.0) * exp(-pow(abs(p.x) - 7.5, 2.0) / 14.0) * 0.8 + uFlash * 0.8; gl_Position = projectionMatrix * q; }`, fragmentShader: `varying float vA; varying vec3 vC; ${endPars} void main() { gl_FragColor = vec4(vC * vA * 0.55, 1.0); ${END(.6)} }` });
    this.rain = new LineSegments(r, this.rainMat); this.rain.frustumCulled = false; this.rain.renderOrder = 1202; this.rain.visible = false; this.group.add(this.rain);
    this.storm = { next: 6, flash: 0, t: 0 };
  }
  clear() { for (const s of this.smoke) s.life = 0; for (const s of this.spark) s.life = 0; this.mg.attributes.dark.array.fill(0); this.mg.attributes.dark.needsUpdate = true; this.lastMark = {}; }
  puff(x, y, z, o = {}) { if (!this.level) return; const s = this.smoke[this.si = (this.si + 1) % SM]; Object.assign(s, { ball: false, x, y, z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz ?? .5, size: o.size || .5, grow: o.grow || 1.7, alpha: o.alpha || .35, shade: o.shade ?? .9, life: o.life || 1.3, max: o.life || 1.3, turn: Math.random() * 6 }); }
  streak(x, y, z, vx, vy, vz, c, life = .5) { if (!this.level) return; const s = this.spark[this.pi = (this.pi + 1) % SP]; Object.assign(s, { x, y, z, vx, vy, vz, c, life, max: life }); }
  // A shower of sparks: n of them thrown along (dx, dy, dz) at about `speed` m/s, carried on by the car (vx, vy).
  burst(x, y, z, dx, dy, dz, n, speed, vx, vy) {
    const l = Math.hypot(dx, dy, dz); for (let i = 0; i < n; i++) { const a = Math.random() * 6.2832, u = Math.random() * 2 - 1, q = Math.sqrt(1 - u * u), X = dx / l + q * Math.cos(a) * .6, Y = dy / l + q * Math.sin(a) * .6, Z = dz / l + u * .6, k = speed * (.4 + .8 * Math.random()) / Math.hypot(X, Y, Z); this.streak(x, y, z, X * k + vx * .8, Y * k + vy * .8, Z * k, [6, 2.6 + Math.random() * 1.6, .5], .25 + Math.random() * .35); }
  }
  // One ball of tyre smoke. thick: rubber smoke from tyres that spin, it rolls out and hangs behind the car.
  smokeBall(x, y, z, vx, vy, vz, strength, thick) {
    if (!this.level) return; const R = (a, b) => a + (b - a) * Math.random(), s = this.smoke[this.si = (this.si + 1) % SM], k = thick ? .8 : .35, e = thick ? .6 : .8, life = thick ? R(2.4, 3.8) : R(1.4, 2.4);
    Object.assign(s, { ball: true, x: x + R(-.15, .15), y: y + R(-.15, .15), z, vx: vx * k + R(-e, e), vy: vy * k + R(-e, e), vz: vz * k + (thick ? R(.6, 2.3) : R(.15, .7)), s0: thick ? R(.35, .55) : R(.4, .6), s1: thick ? R(3, 4.8) : R(1.4, 2), alpha: (thick ? .52 : .16) * Math.min(1, Math.max(.2, strength)), life, max: life });
  }
  // What your own rear tyres do to the air and to the road. o: { v, dims, crashed, hit (closing speed), t (seconds since) }
  tyres(o, dt) {
    const v = o.v, d = o.dims, c = Math.cos(v.yaw), s = Math.sin(v.yaw), kmh = v.speed * 3.6, at = (f, r) => [v.x + f * c - r * s, v.y + f * s + r * c], rear = [-1, 1].map(q => at(d.rear, q * d.W * .84)), R = Math.random; let lay = 0; this.acc ||= 0;
    if (o.crashed) {
      const sl = Math.min(1, Math.max(0, (kmh - 12) / 40)); this.acc += dt * 22 * sl; for (; this.acc >= 1; this.acc--) { const p = rear[R() < .5 ? 0 : 1]; this.smokeBall(p[0], p[1], height(p[0]) + .15, v.vx, v.vy, 0, .8); } lay = Math.min(.9, Math.max(0, (kmh - 6) / 25));
      if (o.hit > 60 && o.t > .8 && R() < dt * 7) { const p = at(d.L * .4, R() * .8 - .4); this.smokeBall(p[0], p[1], v.z + d.H / 2 + .1, v.vx, v.vy, 1.6, .9); }                // steam from the broken radiator
    } else {
      if (v.screech > .3 && !v.burnout) { this.acc += dt * (v.free ? 20 + 10 * Math.min(1, Math.max(0, v.wheelSlip / 12)) : v.slide ? 30 : 16) * (v.screech - .2); for (; this.acc >= 1; this.acc--) for (const p of rear) v.free ? this.smokeBall(p[0], p[1], height(p[0]) + .15, v.vx * .35 - c * v.wheelSlip * .22, v.vy * .35 - s * v.wheelSlip * .22, 0, v.screech * .8, true) : this.smokeBall(p[0], p[1], height(p[0]) + .15, v.vx, v.vy, 0, v.screech); }
      if (v.burn > .05) { this.acc += dt * 17 * v.burn; for (; this.acc >= 1; this.acc--) for (const q of [-1, 1]) { const p = at(d.rear - .25, q * d.W * .84), b = 2.5 + 4.5 * R(), out = q * 4.2 * R(); this.smokeBall(p[0], p[1], height(p[0]) + .18, v.vx - c * b - s * out, v.vy - s * b + c * out, 0, v.burn, true); } }
      const ang = Math.abs(v.driftAngle) * 57.2958, k = x => Math.min(1, Math.max(0, x)); lay = v.burn > .2 ? v.burn : kmh > 5 ? Math.max(v.slide ? k(v.rearSlip * 1.1) : 0, k((ang - 7) / 12)) : 0; if (v.free) lay = Math.max(lay, k((v.wheelSlip - 2) / 7));
    }
    // The print is as wide as the tyre rolls, wider when it is dragged sideways.
    const side = kmh > 1 ? Math.abs(Math.sin(v.yaw - Math.atan2(v.vy, v.vx))) : 0; rear.forEach((p, i) => this.mark(`me${i}`, p[0], p[1], .105 + .08 * side, lay < .15 ? 0 : lay));
  }
  sparks(x, y, z, side, kmh, n) { const v = kmh / 3.6; for (let i = 0; i < n; i++) this.streak(x + Math.random() - .5, y, z + Math.random() * .3, v * (.55 + Math.random() * .4), side * (1 + Math.random() * 4), 1 + Math.random() * 4, [6, 2.6 + Math.random() * 1.6, .5], .25 + Math.random() * .5); }
  mark(id, x, y, w, dark) {                       // called every frame while a tyre slides; id = which tyre
    const L = this.lastMark[id]; if (!L || dark < .03) { this.lastMark[id] = dark < .03 ? null : { x, y, dark: 0 }; return; } const dx = x - L.x, dy = y - L.y, l = Math.hypot(dx, dy); if (l < .4) return; if (l > 9) { this.lastMark[id] = { x, y, dark: 0 }; return; }
    const nx = -dy / l * w, ny = dx / l * w, i = this.mi = (this.mi + 1) % MARKS, P = this.mg.attributes.position, D = this.mg.attributes.dark, o = this.origin, prev = L.p || [[L.x + nx, L.y + ny], [L.x - nx, L.y - ny]], now = [[x + nx, y + ny], [x - nx, y - ny]];
    [...prev, ...now].forEach(([a, b], k) => { P.setXYZ(i * 4 + k, b, height(a) + .012, -(a - o)); D.setX(i * 4 + k, k < 2 ? L.dark : dark); });
    P.addUpdateRange(i * 12, 12); D.addUpdateRange(i * 4, 4); P.needsUpdate = D.needsUpdate = true; this.lastMark[id] = { x, y, dark, p: now };
  }
  shift(d) { const a = this.mg.attributes.position; for (let i = 2; i < a.array.length; i += 3) a.array[i] += d; a.clearUpdateRanges(); a.needsUpdate = true; }     // the world was moved back

  // Everything a car does to the air and the road. c: { x, y, yaw, vx, vy, slip 0..1, wheelBurn 0..1, wet, dims, id, front }
  car(c, dt) {
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw), d = c.dims, wet = U.uWet.value, v = Math.hypot(c.vx, c.vy);
    if (!c.own) for (const side of [-1, 1]) for (const f of c.slip > .05 && c.all ? [d.rear, d.front] : [d.rear]) {
      const x = c.x + f * k - side * d.W * .84 * s, y = c.y + f * s + side * d.W * .84 * k, id = `${c.id}${side}${f}`; this.mark(id, x, y, .10, Math.min(.62, c.slip * .75 * (1 - wet * .75)));
      if (c.slip > .22 && Math.random() < dt * 60 * c.slip * .8) this.puff(x - k * .3, y - s * .3, height(x) + .15, { vx: c.vx * .35 + (Math.random() - .5), vy: c.vy * .35 + side * .5 + (Math.random() - .5), size: wet ? .4 : .55, grow: wet ? 1.4 : 2.6, alpha: (wet ? .14 : .32) * c.slip, life: wet ? .6 : 1.7, shade: 1 });
    }
    if (wet && v > 14 && Math.random() < dt * 50 * Math.min(1, v / 40)) this.puff(c.x + (d.rear - .6) * k, c.y + (Math.random() - .5) * d.W * 1.6, height(c.x) + .25, { vx: c.vx * .55, vy: (Math.random() - .5) * 1.5, vz: .8, size: .5, grow: 2.6, alpha: .055 + v * .0012, life: .75, shade: .95 });
  }

  update(dt, origin, pixels, cam, kmh, thunder) {
    if (origin !== this.origin) { this.shift(origin - this.origin); this.origin = origin; }
    const o = this.origin, P = this.sg.attributes.position, L = this.sg.attributes.look; let n = 0;
    for (const s of this.smoke) { if (s.life <= 0) continue; s.life -= dt; if (s.ball) { if (s.life <= 0) continue; const T = 1 - s.life / s.max, q = Math.exp(-1.6 * dt), S = s.s0 + (s.s1 - s.s0) * (1 - (1 - T) ** 2); s.vx *= q; s.vy *= q; s.vz = s.vz * q + .25 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; const g = height(s.x), z = Math.max(s.z, g + S * .35); P.setXYZ(n, s.y, z, -(s.x - o)); L.setXYZW(n, S, s.alpha * Math.min(1, T * s.max * 8) * (1 - T) ** 1.6, 2, z - g); n++; continue; } const a = s.life / s.max, dr = Math.exp(-1.8 * dt); s.vx *= dr; s.vy *= dr; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; s.size += s.grow * dt; if (a <= 0) continue; P.setXYZ(n, s.y, s.z, -(s.x - o)); L.setXYZW(n, s.size, s.alpha * Math.min(1, (1 - a) * 8) * a, s.shade, s.turn + (1 - a)); n++; }
    this.sPts.visible = n > 0; this.sg.setDrawRange(0, n); if (n) for (const a of [P, L]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } this.sm.uniforms.uSize.value = pixels * 1.25;
    const Q = this.pg.attributes.position, K = this.pg.attributes.color; n = 0;
    for (const s of this.spark) { if (s.life <= 0) continue; s.life -= dt; s.vz -= 9.8 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; const g = height(s.x) + .02; if (s.z < g) { s.z = g; s.vz *= -.35; } const a = Math.max(0, s.life / s.max); Q.setXYZ(n * 2, s.y, s.z, -(s.x - o)); Q.setXYZ(n * 2 + 1, s.y - s.vy * .022, s.z - s.vz * .022, -(s.x - s.vx * .022 - o)); K.setXYZ(n * 2, s.c[0] * a, s.c[1] * a, s.c[2] * a); K.setXYZ(n * 2 + 1, 0, 0, 0); n++; }
    this.pLines.visible = n > 0; this.pg.setDrawRange(0, n * 2); if (n) for (const a of [Q, K]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 2 * a.itemSize); a.needsUpdate = true; }
    const wet = U.uWet.value > .5; this.rain.visible = wet && this.level > 0; if (wet) { this.rainMat.uniforms.uSpeed.value = Math.min(kmh, 260); this.rain.geometry.setDrawRange(0, this.rainN * 2 * [0, .4, .7, 1][this.level]); }
    const S = this.storm; S.flash = Math.max(0, S.flash - dt * 3.2);
    if (wet && (S.next -= dt) <= 0) { S.next = 9 + Math.random() * 16; S.again = Math.random() < .6 ? .13 : 0; S.flash = .5 + Math.random() * .5; thunder(.4 + Math.random() * 2.2, S.flash); }
    if (S.again > 0 && (S.again -= dt) <= 0) S.flash = .8; if (!wet) S.flash = 0; return S.flash;
  }
}
