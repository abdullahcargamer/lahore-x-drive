// Where you watch from: chase cameras, bonnet, bumper, cockpit, the reel director, photo mode and the garage camera.
import { Vector3 } from 'three';
import { clamp, lerp, ease } from './drivetrain.js';
import { unwind } from './vehicle.js';
import { perlin } from './noise.js';
import { height, pitch } from './road.js';
const RAD = Math.PI / 180;
export const CAMS = ['CLOSE', 'MEDIUM', 'FAR', 'BONNET', 'BUMPER', 'COCKPIT', 'CINEMATIC'];
const CHASE = [[3.85, .42, 2.6, .38], [5.9, 1.5, 3.8, .20], [9.3, 2.75, 5.6, 0]];
// The reel shots: name, how often the director picks it.
export const SHOTS = [['NOSE', 1.8], ['FRONT WHEEL', 1.8], ['SIDE', 1.8], ['ORBIT', 2], ['DRONE', 4], ['LOW PASS', 6], ['DRIFT', 0], ['HELI', 1.5], ['LONG LENS', 1.2], ['GANTRY', 8], ['REAR WHEEL', 1.4], ['HIGH WIDE', 1.2], ['FLY BY', 7]];
const [NOSE, FRONT, SIDE, ORBIT, DRONE, LOW, DRIFT, HELI, LONG, GANTRY, REAR, WIDE, FLY] = SHOTS.map((_, i) => i);
const high = s => s === GANTRY || s === HELI || s === WIDE || s === FLY || s === DRONE, planted = s => s === GANTRY || s === LOW;      // a high shot would sit inside an underpass roof
const soft = (dt, k) => 1 - Math.exp(-k * dt), sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, rnd = (a, b) => a + (b - a) * Math.random();
export class Eye {
  constructor(camera) { this.cam = camera; this.x = 0; this.y = 0; this.z = 2; this.yaw = 0; this.fov = 72; this.hold = -1; this.shot = 0; this.shotT = 0; this.zoomBy = 1; this.zoom = 1; this.tall = false; this.shake = 0; this.orbit = { a: .6, h: .25, d: 6.5, fov: 40 }; this.g = {}; this.up = new Vector3(0, 1, 0); this.reset(); }
  reset() { this.cy = null; this.cg = 0; this.surge = 0; this.sway = 0; this.f = 72; this.shake = 0; this.fresh = true; this.orbitSide = 0; }
  // Puts the camera at (x, y, z) looking at (ax, ay, az), all in game metres.
  set(x, y, z, ax, ay, az, fov, roll = 0, exact = false) {
    z = Math.max(z, height(x) + .16); Object.assign(this, { x, y, z, yaw: Math.atan2(ay - y, ax - x), fov }); const c = this.cam, o = this.origin; c.position.set(y, z, -(x - o));
    this.up.set(0, 1, 0); c.up.copy(this.up); c.lookAt(ay, az, -(ax - o)); if (roll) c.rotateZ(roll);
    // the desktop measures across the picture; a browser window can be any shape, so 16:9 is the yardstick
    const v = 2 * Math.atan(Math.tan(clamp(fov, 4, 130) * RAD / 2) / (16 / 9)), nar = c.aspect < 1.2 && !exact ? 1.35 : 1; c.fov = Math.min(v * nar / RAD, 110); c.updateProjectionMatrix(); c.updateMatrixWorld(); this.half = Math.atan(Math.tan(c.fov * RAD / 2) * c.aspect);
  }
  bump(k) { this.shake = Math.max(this.shake, k); }                 // seconds of shaking

  // While drawing, v is the body on its springs; the chase cameras hang on the car itself, not on its springs.
  drive(mode, v, dt, o) {
    const wreck = o.crash; if ((o.look || wreck) && mode > 2) mode = 0;                       // looking back and wrecks are always seen from outside
    const d = o.dims, L = d.L, W = d.W * 2, H = d.H, sp = clamp((Math.abs(v.kmh) - 80) / (v.car.top * 1.12 - 80), 0, 1), t = o.time;
    this.shake = Math.max(0, this.shake - dt); this.near = Math.max(0, (this.near || 0) - dt * 2.5); const buzz = sp * .006 + this.shake * .22, jy = perlin(t * 23) * buzz, jz = perlin(t * 29 + 7) * buzz;
    const back = !!o.look, want = lerp(72, 98, sp ** 1.4) + (v.nitroOn ? 6 : 0) + this.near * 1.5;
    if (mode >= 3 && mode <= 5) {
      const [f, s, u, fov, dip] = mode === 3 ? [.24 * L, 0, .83 * H, 80, -4] : mode === 4 ? [.5 * L + .08, 0, .36 * H, 82, -1] : [o.eye[0] - .07, o.eye[1], o.eye[2] - .015, 86, -2.2], full = fov + (want - 72) * .5;
      if (mode !== this.was || back !== this.back) { this.f = full; this.was = mode; this.back = back; } this.f = ease(this.f, full, dt, 4);
      const cos = Math.cos(v.yaw), sin = Math.sin(v.yaw), g = Math.tan(v.pitch), f2 = f - u * Math.sin(v.pitch), s2 = s + u * Math.sin(v.roll), x = v.x + f2 * cos - s2 * sin, y = v.y + f2 * sin + s2 * cos + jy * .35, z = v.z + u + f * g - s * Math.sin(v.roll) + jz * .35, p = Math.tan(v.pitch + dip * RAD);
      this.fresh = true; this.set(x, y, z, x + cos * 10, y + sin * 10, z + p * 10, this.f, -v.roll); return;
    }
    if (mode !== this.was || back !== this.back) { this.f = want; this.was = mode; this.back = back; } const lens = Math.min(want, this.f); this.f = ease(this.f, want, dt, 4);
    const [gap, up, ahead, az] = CHASE[mode], dr = v.driftAngle || 0, moving = Math.hypot(v.vx, v.vy) > 2.5, course = moving ? Math.atan2(v.vy, v.vx) : v.yaw, z0 = height(v.x), grade = pitch(v.x);
    if (this.fresh || this.cy == null) { this.cy = v.yaw; this.cg = grade; this.surge = this.sway = 0; }
    const turn = v.donut ? this.cy + unwind(v.yaw - this.cy) * .35 : v.free && v.vx > 2.5 ? v.yaw + unwind(course - v.yaw) * .72 : v.yaw + (v.slide && Math.abs(v.kmh) > 15 ? clamp(dr, -1.2217, 1.2217) * .6 : 0);
    if (this.fresh) { this.cy = turn; this.fresh = false; }
    this.cy += unwind(turn - this.cy) * soft(dt, 5); this.cg += (grade - this.cg) * soft(dt, 5); this.surge += (clamp(v.longAcc * .0396, -.45, .45) - this.surge) * soft(dt, 3); this.sway += (clamp(-v.vy * .07, -.55, .55) - this.sway) * soft(dt, 6);
    const dist = L / 2 + gap * lerp(1, .9, sp) + (back ? 0 : this.surge), orbit = wreck && !wreck.timeUp ? sm((wreck.t - .55) / 2.15) : 0;
    // After a wreck the camera walks round to the front of the car, on the side with room, to show what is left of it.
    if (orbit > 0 && !this.orbitSide) this.orbitSide = v.y > 0 ? 1 : -1; if (orbit <= 0) this.orbitSide = 0;
    const a = back ? v.yaw + Math.PI : this.cy + this.orbitSide * (142 * orbit + 4 * Math.max(0, (wreck?.t || 0) - 2.7)) * RAD, cg = this.cg * (1 - orbit), ca = Math.cos(a) * Math.cos(cg), sa = Math.sin(a) * Math.cos(cg), k = Math.sin(cg), m = z0 + H / 2;
    let x = v.x - ca * dist, y = v.y - sa * dist + (back ? 0 : this.sway); if (orbit > 0) y = clamp(y, -9.4, 9.4); const z = Math.max(m + H / 2 + up - k * dist, height(x) + .7), far = ahead * (1 - orbit);
    // The car must stand in the lower part of the picture: if its lowest corner would fall out, the camera looks down a little more.
    const ax = v.x + ca * far - x, ay = v.y + sa * far - y; let az2 = m + az + k * far - z; const fl = Math.hypot(ax, ay), p0 = Math.atan2(az2, fl), fx = ax / fl, fy = ay / fl, cp = Math.cos(p0), sn = Math.sin(p0), lim = Math.tan(lens * RAD / 2) / (16 / 9) * .8, cos = Math.cos(v.yaw), sin = Math.sin(v.yaw); let low = 9;
    for (let c = 0; c < 4; c++) { const u = (c & 1 ? .5 : -.5) * L, w = (c & 2 ? .5 : -.5) * W, px = v.x + cos * u - sin * w - x, py = v.y + sin * u + cos * w - y, pz = z0 - z, f = px * fx + py * fy; low = Math.min(low, (pz * cp - f * sn) / Math.max(f * cp + pz * sn, .4)); }
    if (low < -lim) az2 = fl * Math.tan(p0 - (Math.atan(-low) - Math.atan(lim)));
    this.set(x, y + jy, z + jz, x + ax, y + ay + jy, z + az2 + jz, this.f);
  }

  // ---------------------------------------------------------------- the reel director
  // Two shots in three let the car storm past or fly the camera round it. Sliding: the angles that show the slide.
  choose(v, dip, slide) {
    const w = SHOTS.map(s => s[1]); if (slide > 12 || v.donut) { w.forEach((q, i) => w[i] = q * .1); w[DRIFT] = 7; w[ORBIT] = 5; w[FRONT] = 2; w[SIDE] = 2; }
    if (this.tall) { w[SIDE] *= .4; w[FLY] *= .5; w[NOSE] *= 2; w[DRONE] *= 1.6; } if (v.kmh < 40) w[GANTRY] = w[LOW] = 0; w[this.shot] = 0; if (dip) w.forEach((_, i) => { if (high(i)) w[i] = 0; });
    let r = Math.random() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < w.length; i++) { if (w[i] > 0 && r <= w[i]) return i; r -= w[i]; } return NOSE;
  }
  // A shot picked by number (or -1: cut by itself).
  pick(i) { this.hold = i; this.zoomBy = 1; this.cut = true; }
  // others: the cars on the road; the camera rises over whoever stands in the way. rdt: real seconds.
  reel(v, dt, d, others, rdt = dt) {
    const L = d.L, W = d.W * 2, H = d.H, T = this.reelT = (this.reelT || 0) + rdt, z0 = height(v.x), car = [v.x, v.y, z0 + H / 2], held = this.hold >= 0, speed = Math.hypot(v.vx, v.vy), move = Math.atan2(v.vy, v.vx), lim = 7.3;
    const dip = z0 < -.4 || height(v.x + 60) < -.4 || height(v.x + 25) < -.4, slide = speed < 3.5 ? 0 : Math.abs(unwind(move - v.yaw)) / RAD; this.zoom += (this.zoomBy - this.zoom) * soft(rdt, 5); this.age = (this.age || 0) + dt; this.fresh = true; this.shake = Math.max(0, this.shake - dt);
    const s0 = this.shot, P = this.post || [0, 0, 0], passed = planted(s0) && (P[0] < v.x - (s0 === GANTRY ? 32 : 24) || Math.hypot(P[0] - car[0], P[1] - car[1], P[2] - car[2]) > 150);
    if (this.cut || (!held && this.age > this.len) || passed || (high(s0) && dip && this.age > .6) || (!held && this.blocked > .35 && this.age > 1.2) || (held && s0 !== this.hold && !(high(this.hold) && dip))) {
      let n = held ? this.hold : this.choose(v, dip, slide); if (high(n) && dip) n = NOSE; if (planted(n) && v.kmh < 15) n = ORBIT;        // nobody drives past a parked camera while standing
      this.cut = false; this.shot = n; this.age = this.blocked = this.lift = 0; this.len = planted(n) ? 12 : rnd(5.5, 8.5); this.side = v.y > 0 ? -1 : 1; this.ry = Math.abs(unwind(v.yaw)) < 40 * RAD ? unwind(v.yaw) : 0; this.cy2 = v.y; this.dir = speed > 3 ? move : v.yaw; this.turn = rnd(20, 60);
      if (n === GANTRY) { const x = v.x + clamp(Math.max(v.vx, 8) * 2.2, 15, 90); this.post = [x, (v.y > 0 ? -1 : 1) * (8.5 - rnd(3.8, 6.5)), height(x) + rnd(4.2, 7)]; }
      else if (n === LOW) { const x = v.x + clamp(v.vx * 1.7, 12, 65), near = v.y >= 0 ? 1 : -1; this.post = [x, (Math.abs(v.y) < 3.3 ? near : -near) * 7.9, height(x) + .58]; }
    }
    // The camera car has its own calm driver: it does not copy every twitch of your steering.
    { const y = unwind(v.yaw), along = Math.abs(y) < 60 * RAD ? y * .35 : 0; this.ry += unwind(along - this.ry) * soft(dt, 1.8); this.cy2 += (v.y - this.cy2) * soft(dt, 3.2); if (speed > 3) this.dir += unwind(move - this.dir) * soft(dt, 2.2); this.turn += 24 * dt; }
    const shot = this.shot, q = this.age / Math.max(this.len, .1), k = held ? .5 - .5 * Math.cos(Math.PI * q) : clamp(q, 0, 1), c = Math.cos(this.ry), n = Math.sin(this.ry), mz = car[2]; let loc, aim, lens, whole;
    const build = sd => {
      const rel = (x, y, z, own = false) => [v.x + x * c - y * sd * n, (own ? v.y : this.cy2) + x * n + y * sd * c, mz + z]; whole = true; aim = [v.x, v.y, mz + .1]; lens = 40;
      switch (shot) {
        case GANTRY: case LOW: { loc = [...this.post]; aim[2] = mz + (shot === GANTRY ? .4 : .15); const far = Math.max(Math.hypot(loc[0] - aim[0], loc[1] - aim[1], loc[2] - aim[2]), .01); lens = clamp(2 * Math.atan((shot === GANTRY ? 7.8 : 6.2) / far) / RAD, 9, 62); break; }
        case NOSE: loc = rel(L / 2 + lerp(6.2, 4, k), 1.3, -H * .22); lens = 34; break;
        case SIDE: { loc = rel(lerp(-L * .4, L * .45, k), W / 2 + 5.2, H * .05); const f = lerp(-L * .1, L * .1, k); aim = [v.x + f * c, v.y + f * n, mz]; break; }
        case REAR: loc = rel(-L * .42, W / 2 + .62, -H * .12, true); aim = rel(L * 4, W * .25, -H * .1); lens = 62; whole = false; break;
        case FRONT: loc = rel(L / 2 + lerp(.7, .25, k), W / 2 + 1.2, -H * .24, true); aim = rel(L * .24, W * .42, -H * .24, true); lens = 52; whole = false; break;
        case HELI: loc = rel(lerp(-14, -7, k), lerp(5, 8.5, k), 11); lens = 20; break;
        case LONG: loc = rel(-26 - 2 * k, .9, -H * .05); lens = 11; break;
        case WIDE: loc = rel(lerp(-19, -15, k), lerp(-2.6, 2.6, k), lerp(8.2, 6.8, k)); aim = rel(9, 0, 0); lens = 34; break;
        case FLY: loc = rel(lerp(-6, 9, k), W / 2 + 13, 5.6); aim = rel(lerp(-1, 2.5, k), 0, 0); lens = 30; break;
        case ORBIT: { const a = this.turn * RAD, y = 5.6 * Math.sin(a), at = v.y + y; loc = [v.x + (L / 2 + 4.3) * Math.cos(a), at, mz + .45 + .35 * Math.sin(a / 2) + Math.max(0, Math.abs(y) - Math.abs(clamp(at, -lim, lim) - v.y)) * .6]; lens = 46; break; }      // where the wall leaves no room it goes over instead
        case DRONE: { const e = k * k * (3 - 2 * k); loc = rel(lerp(-L / 2 - 3.3, -25, e), lerp(0, 2.6, e), lerp(.55, 13.5, e * e * .4 + e * .6)); aim = [v.x + 5 * e, v.y, mz + .1]; lens = lerp(56, 40, e); break; }
        default: { const a = Math.cos(this.dir), b = Math.sin(this.dir), f = -L / 2 - 4.3, y = 1.3 * sd; loc = [v.x + f * a - y * b, v.y + f * b + y * a, mz + .85]; aim = [v.x + .6 * a, v.y + .6 * b, mz]; lens = 54; }      // follows where the car is GOING, so the whole slide is on show
      }
      if (shot !== LOW && !high(shot)) loc[1] = clamp(loc[1], -lim, lim);
    };
    // How far the camera must rise to clear the traffic round it and the traffic between it and the car.
    const rise = () => {
      let up = 0; const tx = v.x - loc[0], ty = v.y - loc[1], tz = mz - loc[2], tt = tx * tx + ty * ty + tz * tz;
      for (const o of others) {
        const h = o.h || 1.5, oz = height(o.x) + h / 2, dx = o.x - loc[0], dy = o.y - loc[1], dz = oz - loc[2]; if (Math.abs(dx) > 160) continue; if (Math.abs(dy) < o.halfW + .7 && Math.abs(dx) < o.halfL + 5) up = Math.max(up, dz + h / 2 + .7);
        let a = 0, b = 1, hit = true; for (const [p, r, e] of [[dx, tx, o.halfL + .15], [dy, ty, o.halfW + .15], [dz, tz, h / 2 + .05]]) { if (Math.abs(r) < 1e-6) { if (Math.abs(p) > e) hit = false; continue; } const u = (p - e) / r, w = (p + e) / r; a = Math.max(a, Math.min(u, w)); b = Math.min(b, Math.max(u, w)); } if (!hit || a > b) continue;
        const f = clamp((dx * tx + dy * ty + dz * tz) / Math.max(tt, 1e-4), .05, .7); up = Math.max(up, (oz + h / 2 + .25 - mz * f) / (1 - f) - loc[2]);
      } return up;
    };
    build(this.side); let up = rise(); this.blocked = up > (planted(shot) ? .4 : 2.3) ? (this.blocked || 0) + dt : 0;
    if (held && this.blocked > .5 && (shot === SIDE || shot === FRONT)) { this.blocked = 0; const room = Math.abs(v.y - this.side * (W / 2 + 1.5)) < lim; build(-this.side); const other = rise(); if (room && other < .6) { this.side = -this.side; this.lift = 0; up = other; } else build(this.side); }
    if (!planted(shot)) { up = clamp(up, 0, 4.2); this.lift += (up - this.lift) * soft(dt, up > this.lift ? 6 : 1.6); loc[2] += Math.max(this.lift, 0); } loc[2] = Math.max(loc[2], height(loc[0]) + .32);
    const asp = this.tall ? 9 / 16 : this.cam.aspect, dx = aim[0] - loc[0], dy = aim[1] - loc[1]; let yaw = Math.atan2(dy, dx), pit = Math.atan2(aim[2] - loc[2], Math.hypot(dx, dy)); if (asp < 1) lens *= .6; if (whole) lens = Math.max(lens, this.fit(loc, yaw, pit, car, [L, W, H], v.yaw, asp)); lens = clamp(lens * this.zoom, 5, 96);
    const hand = lens / 60 * RAD; pit += perlin(T * .55) * .5 * hand; yaw += perlin(T * .47 + 9) * .6 * hand; const across = Math.tan(lens * RAD / 2), wide = 2 * Math.atan(across / asp * (16 / 9)) / RAD;       // a hand on the lens: slow, small, never a shake
    this.set(...loc, loc[0] + Math.cos(yaw) * 10, loc[1] + Math.sin(yaw) * 10, loc[2] + Math.tan(pit) * 10, wide, 0, true);
  }
  // The width of lens that keeps every corner of the car inside the picture.
  fit(loc, yaw, pit, car, size, carYaw, asp) {
    const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pit), sp = Math.sin(pit), a = Math.cos(carYaw), b = Math.sin(carYaw); let need = 0;
    for (let i = 0; i < 8; i++) { const u = (i & 1 ? .5 : -.5) * size[0], w = (i & 2 ? .5 : -.5) * size[1], x = car[0] + u * a - w * b - loc[0], y = car[1] + u * b + w * a - loc[1], z = car[2] + (i & 4 ? .5 : -.5) * size[2] - loc[2], h = x * c + y * s, f = Math.max(h * cp + z * sp, .4); need = Math.max(need, Math.abs(y * c - x * s) / f, Math.abs(z * cp - h * sp) / f * asp); }
    return 2 * Math.atan(need / .86) / RAD;
  }

  photo(v, d) { this.fresh = true; const o = this.orbit, a = v.yaw + o.a, r = o.d, m = v.z + d.H * .35; this.set(v.x + Math.cos(a) * Math.cos(o.h) * r, v.y + Math.sin(a) * Math.cos(o.h) * r, Math.max(m + Math.sin(o.h) * r, v.z + .25), v.x, v.y, m, o.fov); }

  // The showroom camera of the desktop: every page has its own angle, the camera flies between them on a spring and leans into the
  // turn, and the lens is chosen so that the whole car fills the part of the screen the panel leaves free. Lengths in metres.
  garage(v, d, page, dt, t, mouse, nose) {
    //            angle, sway, rate, distance, height, tight
    const V = nose ? [.30, .12, .20, .84, .20, .35] : { cars: [0, 0, 0, 1, .52, 0], paint: [.62, .42, .23, .94, .86, 0], rims: [1.12, .20, .31, .74, .06, .86], lights: [2.45, .40, .21, 1, .14, 0], setup: [1.50, .22, .25, .98, .22, 0], plate: [2.92, .10, .40, .78, .24, .62], tuning: [.34, .24, .24, .88, 1.5, .34], play: [3.55, .16, .22, 1.10, 1.7, 0], friends: [5.55, .30, .20, 1.12, .60, 0], graphics: [.78, .35, .18, .96, .40, 0], settings: [.95, .50, .15, 1.04, .64, 0], wheels: [1.22, .12, .31, .70, .04, .9] }[page];
    const L = d.L, W = d.W * 2, H = d.H, sd = Math.min(dt, .05), g = this.g, asp = this.cam.aspect, wide = asp >= 1; this.spin = (this.spin || 0) + sd * .13;
    const foc = page === 'rims' || page === 'wheels' ? [d.front, W * .42, .33 - H / 2] : page === 'plate' ? [-L * .46, 0, -H * .05] : page === 'tuning' ? [L * .24, 0, 0] : [0, 0, 0], ang = (page === 'cars' ? this.spin : V[0] + V[1] * Math.sin(t * V[2] * 2)) + mouse.x * .10, want = [0, V[3], V[4] - mouse.y * .14, V[5], ...foc];
    if (!g.c) { g.c = [ang, ...want.slice(1)]; g.v = [0, 0, 0, 0, 0, 0, 0]; g.L = L; } if (g.L !== L) { g.L = L; g.v[0] += 2.6; g.v[1] += .55; }
    for (let i = 0; i < 7; i++) { const om = i ? 2.9 : 2.3, z = i ? .92 : .82; for (let k = 0; k < 4; k++) { const to = i ? want[i] - g.c[i] : unwind(ang - g.c[0]); g.v[i] += (om * om * to - 2 * z * om * g.v[i]) * sd * .25; g.c[i] += g.v[i] * sd * .25; } }
    const [A, D, Z, T, Fx, Fy, Fz] = g.c, R = (L * 1.5 + 2.3) * D, k = clamp(T * 1.15, 0, 1), P = [Fx * T * .7 + Math.cos(A) * R, Math.sin(A) * Math.min(R, 7.6), Math.max(Z + .08 * Math.sin(t * .4), -H / 2 + .34)], dx = Fx * k - P[0], dy = Fy * k - P[1], dz = lerp(-H * .1, Fz, k) - P[2];
    let yaw = Math.atan2(dy, dx), pit = Math.atan2(dz, Math.hypot(dx, dy)); const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pit), sp = Math.sin(pit), tg = clamp(T, 0, .9), bx = L * (1 - tg * .86), by = W * (1 - tg * .6), bz = H * (1 - tg * .42), f1 = Math.min(1, tg * 1.15); let a = 9, b = -9, c = 9, e = -9;
    for (let i = 0; i < 8; i++) { const x = Fx * f1 + (i & 1 ? .5 : -.5) * bx - P[0], y = Fy * f1 + (i & 2 ? .5 : -.5) * by - P[1], z = Fz * f1 + (i & 4 ? .5 : -.5) * bz - P[2], h = x * cy + y * sy, q = Math.max(h * cp + z * sp, .6), r = (y * cy - x * sy) / q, u = (z * cp - h * sp) / q; a = Math.min(a, r); b = Math.max(b, r); c = Math.min(c, u); e = Math.max(e, u); }
    // free part: right of the panel on a wide screen, above it on a phone held upright
    const l = wide ? Math.min(-1 + 2 * (700 / 1080) / asp, -.2) : -.95, r = .95, mid = (l + r) / 2, half = clamp(Math.max((b - a) / ((r - l) * .93), (e - c) * asp / (wide ? 1.05 : .62)), .17, .85); yaw += Math.atan((a + b) / 2) - Math.atan(mid * half); pit += Math.atan((c + e) / 2) - Math.atan((wide ? .06 : .30) * half / asp);
    const X = v.x + P[0], Y = v.y + P[1], q = v.z + H / 2 + P[2]; this.set(X, Y, q, X + Math.cos(yaw) * 10, Y + Math.sin(yaw) * 10, q + Math.tan(pit) * 10, 2 * Math.atan(half / asp * (16 / 9)) / RAD, -clamp(g.v[0] * 3.4, -7, 7) * RAD, true);
  }
}
