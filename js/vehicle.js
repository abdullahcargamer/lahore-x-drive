// The player's car: steering, grip, handbrake slides, drifting, burnouts and barriers.
// Port of UpdateDriving / SlideStep / DriftStep / TickBurnout. Metres, radians, seconds.
import { clamp, lerp, toward, ease, G, newGearbox, gearTops, selectDirection, stepGearbox, forces, rpmAt } from './drivetrain.js';
import { WALL, pitch, height, bump, rough } from './road.js';
import { perlin } from './noise.js';

const RAD = Math.PI / 180, DEG = 180 / Math.PI;
export const unwind = a => { a = (a + Math.PI) % (2 * Math.PI); return (a < 0 ? a + 2 * Math.PI : a) - Math.PI; };

export class Vehicle {
  constructor(car, setup = {}) { this.fit(car, setup); this.reset(0); }

  // setup: { up: [engine, tyres, nitro, weight], ride: cm, sport, tcsOff }
  fit(car, setup = {}) {
    this.car = car;
    this.up = setup.up || [0, 0, 0, 0];
    this.ride = setup.ride || 0;
    this.sport = !!setup.sport;
    this.tcsOff = !!setup.tcsOff;
    const low = Math.max(0, -this.ride);
    this.grip = car.grip * (1 + 0.04 * this.up[1]) * (1 + Math.min(low, 8) * 0.005 - Math.max(0, this.ride) * 0.008);
    this.maxRoll = car.roll * clamp(1 + this.ride * 0.06, 0.3, 1.5) * (this.sport ? 0.78 : 1) * RAD;
    this.halfL = car.length * 0.48; this.halfW = car.width * 0.45;
    this.tops = gearTops(car);
  }

  reset(kmh, x = this.x || 0, y = 0) {
    Object.assign(this, {
      x, y, z: height(x), yaw: 0, yawRate: 0, vx: kmh / 3.6, vy: 0, kmh,
      steerIn: 0, steer: 0, rearSlip: 0, slide: false, free: false, donut: false,
      wheel: kmh / 3.6, wheelSlip: 0, lock: 0, hand: 0, aim: 0, aimV: 0, driftAngle: 0,
      leanP: 0, leanR: 0, bodyP: 0, bodyR: 0, blur: [0, 0], strip: false, heave: 0, roll: 0, spring: [0, 0, 0, 0], springV: [0, 0, 0, 0], wheelUp: [0, 0, 0, 0], shown: [0, 0], rumble: 0,
      burnout: false, burn: 0, burnTime: 0, warm: 0, burnYaw: 0, scrub: 0, screech: 0,
      nitro: 0.35, nitroOn: false, draft: 0, longAcc: 0, latAcc: 0, brakeLit: false,
      throttle: 0, brake: 0, launch: false, spinCool: 0, time: 0, wallHit: 0, hits: [],
    });
    this.box = newGearbox(this.car);
    if (kmh > 0) this.box.gear = this.car.cvt ? 1 : Math.min(3, this.car.ratios.length);
  }

  get canDrift() { return this.car.layout === 1; }
  get speed() { return Math.hypot(this.vx, this.vy); }

  // input: { throttle, brake, steer (-1 left .. 1 right), nitro, handbrake }
  step(dt, input) {
    this.time += dt; this.hits.length = 0;
    const car = this.car, hb = !!input.handbrake, steer = clamp(input.steer || 0, -1, 1);
    let throttle = clamp(input.throttle || 0, 0, 1), brake = clamp(input.brake || 0, 0, 1);
    this.tickBurnout(dt, throttle, brake, steer, hb);

    let c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    let vf = this.vx * c + this.vy * s, vr = -this.vx * s + this.vy * c;
    const pf = vf, pr = vr;
    this.kmh = vf * 3.6;

    const wasFree = this.free;
    this.free = this.tcsOff && this.canDrift && this.box.gear >= 1 && !this.burnout && (vf > -2 || throttle > 0.05);
    if (this.free && !wasFree) { this.wheel = vf + (this.burn > 0.2 ? 14 * this.burn : 0); this.lock = this.steer; }
    if (!this.free) { this.donut = false; this.wheelSlip = 0; }

    [throttle, brake] = selectDirection(this.box, this.kmh, throttle, brake);
    const gear0 = clamp(this.box.gear, 1, car.ratios.length) - 1;
    const holds = this.donut || (this.free && Math.abs(this.driftAngle) > 12 * RAD && this.box.gear >= 2
      && rpmAt(car, this.kmh, car.ratios[gear0]) < car.redline * lerp(this.sport ? 0.72 : 0.5, this.sport ? 0.98 : 0.96, clamp(throttle * 1.15, 0, 1)) * 0.86);
    const ratio = stepGearbox(this.box, car, dt, this.free ? this.wheel * 3.6 : this.kmh, throttle, this.sport, holds);
    if (this.burnout) {
      const top = car.redline * (0.8 + 0.19 * this.burn);
      this.box.rpm = Math.min(ease(this.box.rpm, top + car.redline * 0.02, dt, 5), car.redline * 1.01);
      if (this.box.rpm > car.redline * 0.97) this.box.rpm -= car.redline * (0.03 + 0.04 * Math.random());
      this.box.gear = 1; this.box.shift = 0;
    }

    this.nitroOn = !!input.nitro && this.nitro > 0.01 && brake < 0.1 && this.box.gear >= 1;
    if (this.nitroOn) this.nitro = Math.max(0, this.nitro - 0.22 * (1 - 0.18 * this.up[2]) * dt);
    const f = forces(car, this.box, {
      up: this.up, sport: this.sport, kmh: this.kmh, ratio, throttle, nitro: this.nitroOn, warm: this.warm,
      burn: this.burn, freeRear: this.free, handbrake: hb, draft: this.draft, ride: this.ride,
    });
    this.launch = f.launch;

    // ---- along the road
    const cap = car.top * (this.nitroOn ? 1.12 : 1) / 3.6, brakeAcc = car.brake_g * G;
    let acc = (this.box.gear === -1 ? -1 : 1) * f.drive - Math.sign(vf) * f.drag;
    if (vf > cap && acc > 0) acc = Math.min(acc, (cap - vf) * 2);
    if (this.burnout) acc = 0;
    const stopping = brake * brakeAcc * (this.slide ? 0.6 : 1) + (hb && !this.slide ? 0.3 * G : 0);
    let v = vf + acc * dt;
    if (stopping > 0) v = toward(v, 0, stopping * dt);
    if (this.box.gear === -1) v = Math.max(v, -35 / 3.6);
    else if (Math.abs(v) < 0.11 && throttle < 0.05) v = 0;

    // ---- steering: hands turn a wheel at a finite rate, and caster brings it back faster
    const abs = Math.abs(v), kmh = abs * 3.6, q = clamp(kmh / 160, 0, 1);
    const centring = Math.abs(steer) < Math.abs(this.steerIn) || steer * this.steerIn < 0;
    this.steerIn = toward(this.steerIn, steer, dt * (centring ? lerp(8, 7, q) : lerp(6.5, 4.6, q)) * (this.sport ? 1.15 : 1));
    this.steer = this.steerIn * lerp(30, 5.4, Math.pow(clamp(kmh / 260, 0, 1), 0.6)) * RAD;
    const va = Math.max(abs, 0.01), kus = car.understeer * (this.sport ? 0.36 : 0.48);
    let want = v * Math.tan(this.steer) / (car.wheelbase + kus * va * va) * (1 + 0.18 * brake - 0.08 * throttle);
    const most = this.grip * 1.08 * G / va;
    this.scrub = 0;
    if (Math.abs(want) > most && kmh > 20 && !this.slide && !this.free) {
      this.scrub = clamp(Math.abs(want) / most - 1, 0, 1);
      v -= Math.sign(v) * this.scrub * this.grip * G * 0.3 * dt;
    }
    want = clamp(want, -most, most);

    // ---- which tyres are in charge
    if (!this.free) this.rearSlip = toward(this.rearSlip, hb ? 1 : 0, dt * (hb ? 6 : 2.6));
    if (hb && !this.slide && kmh > 12 && this.box.gear >= 1 && !this.free) this.slide = true;
    if (this.free) {
      this.slide = false;
      const top = this.tops[Math.min(clamp(this.box.gear, 1, car.ratios.length) - 1, this.tops.length - 1)] / 3.6;
      [vf, vr] = this.driftStep(dt, steer, throttle, hb, vf > cap ? 0 : f.raw, brake * brakeAcc, f.drag, top, vf, vr);
      this.wheelSlip = Math.max(0, this.wheel - Math.max(vf, 0));
    } else if (this.slide) {
      [vf, vr] = this.slideStep(dt, hb, v, vr);
    } else {
      if (Math.abs(steer) < 0.05 && !hb && kmh > 30 && Math.abs(this.yaw) < 45 * RAD) want -= this.yaw * 1.7 * Math.sign(v);
      this.yawRate += (want - this.yawRate) * (1 - Math.exp(-car.steer * (this.sport ? 1.85 : 1.55) * dt));
      this.yaw = unwind(this.yaw + this.yawRate * dt);
      vf = v; vr *= Math.exp(-13 * dt);
    }
    this.driftAngle = Math.atan2(vr, Math.max(Math.abs(vf), 1));
    this.spinCool = Math.max(0, this.spinCool - dt);
    if (!this.free && this.spinCool <= 0 && kmh > 50 && Math.abs(this.yaw) > 80 * RAD) { this.spinCool = 3; this.hits.push({ type: 'spin' }); }

    c = Math.cos(this.yaw); s = Math.sin(this.yaw);
    this.vx = c * vf - s * vr; this.vy = s * vf + c * vr;
    const inv = 1 / Math.max(dt, 1e-4);
    this.longAcc = ease(this.longAcc, (vf - pf) * inv, dt, 9);
    this.latAcc = ease(this.latAcc, vf * this.yawRate + (vr - pr) * inv, dt, 11);

    // ---- how loudly the tyres complain
    const drift = Math.abs(this.driftAngle) * DEG;
    let slip = clamp((drift - 6) / 18, 0, 1);
    if (this.slide) slip = Math.max(slip, this.rearSlip * clamp(kmh / 45, 0.35, 1));
    if (this.launch) slip = Math.max(slip, 0.9);
    if (this.free) slip = Math.max(slip, clamp((this.wheelSlip - 2.5) / 9, 0, 1));
    if (brake > 0.9 && kmh > 110) slip = Math.max(slip, 0.3);
    if (this.scrub > 0.25) slip = Math.max(slip, this.scrub * 0.5);
    if (kmh < 3 && !this.launch && this.wheelSlip < 2.5) slip = 0;
    if (hb && kmh > 8) slip = Math.max(slip, 0.55 + 0.45 * this.rearSlip);
    slip = Math.max(slip, this.burn);
    this.screech = ease(this.screech, slip, dt, slip > this.screech ? 18 : 7);

    this.x += this.vx * dt; this.y += this.vy * dt;
    this.barrier(dt, kmh);
    this.z = height(this.x);
    this.pitch = pitch(this.x) * Math.cos(this.yaw);
    this.kmh = this.free ? Math.sign(vf || 1) * this.speed * 3.6 : (this.vx * c + this.vy * s) * 3.6;
    this.throttle = throttle; this.brake = brake;
    this.brakeLit = brake > 0.05;                 // the handbrake is a cable: it never lights the lamps
  }

  // The body on its springs: it leans and dives, each corner follows the road under its own tyre, and the gap to the road is the limit.
  // body: { L, wheels: [[x, y] FL, FR, RL, RR], clearance, H } in metres. Only what you see moves; the tyres' grip does not know.
  settle(dt, body, driving, crashed, hb) {
    const r = this.car.wheelR, rate = Math.abs(this.kmh / 3.6 / r), back = this.free ? Math.abs(this.wheel) / r : this.burn > 0.02 ? 40.14 * this.burn : rate, show = w => Math.min(w, 9.076 + w * 0.02);
    this.shown[0] += (this.kmh < 0 ? -1 : 1) * show(rate) * dt;
    if (!hb || this.free) this.shown[1] += (this.kmh < -0.5 ? -1 : 1) * show(back) * dt;
    this.blur = [rate, hb ? 0 : back];
    if (crashed) return;
    const top = this.maxRoll * DEG, roll = clamp(-this.latAcc / 13, -1, 1) * top, dive = clamp(this.longAcc / 12.5, -1, 1) * top * 0.45 + this.burn * (1.1 + 0.25 * Math.sin(this.time * 47));
    const stiff = clamp(6 - this.ride * 0.45, 3.5, 13) * (this.sport ? 1.3 : 1); this.leanR = ease(this.leanR, roll, dt, stiff); this.leanP = ease(this.leanP, dive, dt, stiff);
    const move = driving ? clamp(Math.abs(this.kmh) / 25, 0, 1) : 0, om = 2 * Math.PI * clamp(1.55 - this.ride * 0.035, 1.35, 2.1) * (this.sport ? 1.12 : 1), damp = this.sport ? 0.42 : 0.32, n = clamp(Math.ceil(dt / 0.008), 1, 8), h = Math.min(dt, 0.064) / n, S = this.spring, V = this.springV;
    for (let k = 0; k < 4; k++) {
      const [wx, wy] = body.wheels[k], now = move * bump(this.x + wx, this.y + wy) * 100, was = this.wheelUp[k];
      for (let i = 1; i <= n; i++) { V[k] += (om * om * (lerp(was, now, i / n) * 1.25 - S[k]) - 2 * damp * om * V[k]) * h; S[k] += V[k] * h; }
      S[k] = clamp(S[k], -5, 5); this.wheelUp[k] = now;
    }
    const clear = body.clearance * 100, down = Math.max((S[0] + S[1] + S[2] + S[3]) / 4, -(clear - 2) * 0.5), left = Math.max(0.4, clear + down - 1.2), mp = left / (body.L * 50), mr = left / 88;
    this.heave = down / 100;
    this.bodyP = clamp(this.leanP * RAD + (S[0] + S[1] - S[2] - S[3]) * 0.5 / 260, -mp, mp);
    this.bodyR = clamp(this.leanR * RAD + (S[0] - S[1] + S[2] - S[3]) * 0.5 / 155, -mr, mr);
    const outer = Math.abs(this.y) + this.halfW * 0.85; this.strip = driving && outer > 7.58 && outer < 8.30 && Math.abs(this.kmh) > 15;
    this.rumble = ease(this.rumble, this.strip ? 1 : move * rough(this.x) * 0.22, dt, 14);
  }

  // Glance off the barrier: bounce, align with the wall, scrub speed.
  barrier(dt, kmh) {
    this.wallHit = 0;
    const limit = WALL - (this.halfW * Math.abs(Math.cos(this.yaw)) + this.halfL * Math.abs(Math.sin(this.yaw)));
    if (Math.abs(this.y) <= limit) return;
    const into = Math.abs(this.vy), side = Math.sign(this.y);
    this.y = side * limit;
    this.vy *= -0.2;
    const along = Math.abs(this.yaw) > Math.PI / 2 ? Math.PI * Math.sign(this.yaw) : 0;
    this.yaw = ease(this.yaw, along, dt, 6 + clamp(into / 3, 0, 10));
    this.yawRate *= this.free && into < 4.2 ? 0.85 : 0.5;
    const loss = clamp(into / 25, 0, 0.35) + Math.min(0.6 * dt, 0.05);
    this.vx *= 1 - loss;
    this.wallHit = into;
    if (kmh > 30) this.hits.push({ type: 'wall', side, into, loss });
  }

  // Handbrake: locked rears only drag against the way they are moving; the fronts still steer.
  slideStep(dt, hb, vf, vr) {
    const lm = this.car.wheelbase, a = lm / 2, kz = a * a * 1.2, mu = this.grip, muLock = this.grip * 0.74;
    let u = vf, v = vr, r = this.yawRate, psi = this.yaw;
    const n = clamp(Math.ceil(dt * 250), 1, 16), h = dt / n, squirm = 0.35 * perlin(this.time * 1.7 + 3);
    for (let i = 0; i < n; i++) {
      const au = Math.max(Math.abs(u), 1.5), sg = u >= 0 ? 1 : -1, sp = Math.hypot(u, v);
      const path = Math.atan2(v + a * r, au);
      const delta = clamp(this.steer * sg * 1.15 + path * 0.62, -0.62, 0.62);
      const fyf = -mu * G * 0.53 * Math.tanh(8 * (path - delta)), fxf = -Math.abs(fyf * Math.sin(delta)) * sg;
      const w = v - a * r, sr = Math.hypot(u, w) + 0.3;
      const gripY = -mu * G * 0.47 * Math.tanh(9 * Math.atan2(w, au));
      const fyr = lerp(gripY, -muLock * G * 0.47 * w / sr, this.rearSlip);
      const fxr = -muLock * G * 0.47 * u / sr * this.rearSlip;
      const damp = 0.9 + clamp((sp - 25) / 30, 0, 1) * 1.3;
      const rd = a * (fyf - fyr) / kz - damp * r + squirm * this.rearSlip * clamp(sp / 20, 0, 1);
      const ud = fxf + fxr + v * r, vd = fyf + fyr - u * r;
      u += ud * h; v += vd * h; r += rd * h; psi += r * h;
      if (this.rearSlip > 0.5 && sp < 0.6) { u = v = r = 0; break; }
    }
    this.yawRate = r; this.yaw = unwind(psi);
    if (!hb && this.rearSlip < 0.02 && (Math.abs(v) < 0.5 || Math.abs(u) < 1.5)) this.slide = false;
    return [u, v];
  }

  // Traction control off: power slides, flicks, long held angles and doughnuts.
  driftStep(dt, steer, throttle, hb, driveAcc, brakeAcc, dragAcc, wheelTop, vf, vr) {
    const a = Math.max(this.car.wheelbase, 2) / 2, kz = a * a * 1.25;
    const mu = clamp(this.grip, 0.95, 1.35), muF = mu * 1.05, muR = mu * 0.93;
    let u = vf, v = vr, r = this.yawRate, psi = this.yaw;
    const n = clamp(Math.ceil(dt * 250), 1, 16), h = dt / n, gas = throttle > 0.3;
    const rate = steer * this.hand < 0 ? 2.1 : Math.abs(steer) < Math.abs(this.hand) ? 3.2 : 2.6;
    this.hand = toward(this.hand, steer, dt * rate);
    steer = Math.sign(this.hand) * lerp(Math.abs(this.hand), this.hand * this.hand, 0.35);
    const hands = Math.abs(steer);
    for (let i = 0; i < n; i++) {
      const sp = Math.hypot(u, v), au = Math.max(Math.abs(u), 2);
      const path = Math.atan2(v + a * r, au), beta = Math.atan2(v, Math.max(u, 1));
      const loose = clamp((Math.abs(beta) - 0.05) / 0.15, 0, 1);
      this.donut = gas && throttle > 0.6 && hands > 0.6 && !hb && sp < (this.donut ? 13 : 9);
      const gripLock = (32 / (1 + Math.pow(sp / 11, 1.5)) + 2.2) * RAD;
      const want = clamp((1 - loose) * this.steerIn * gripLock + loose * (path * 0.86 + steer * 0.297), -0.66, 0.66);
      this.lock += (want - this.lock) * Math.min(1, h * lerp(14, 9, loose));
      const fyf = -muF * G * 0.5 * Math.tanh(7 * (path - this.lock)), fxf = -Math.abs(fyf * Math.sin(this.lock)) * 0.55;
      if (hb) this.wheel -= this.wheel * Math.min(1, h * 18);
      const w = v - a * r, den = Math.max(Math.abs(u), Math.abs(this.wheel), 3);
      const sx = (this.wheel - u) / den, sy = w / Math.max(Math.abs(u), 3), sq = Math.hypot(sx, sy) + 1e-6;
      const fr = muR * G * 0.5 * Math.tanh(9 * sq) * (1 - 0.22 * Math.min(1, sq));
      const fxr = fr * sx / sq, fyr = -fr * sy / sq;
      if (!hb) {
        const push = this.wheel < wheelTop ? Math.min(driveAcc, mu * G * 0.95) : -4;
        this.wheel += (push - fxr) * h / 0.09 - 0.6 * (1 - throttle) * Math.max(this.wheel - u, 0) * h * 6;
        this.wheel = clamp(this.wheel, Math.min(0, u), Math.max(u, 0) + 22);
      }
      const d = beta > 0 ? -1 : 1, into = steer * d, side = fyf + fyr;
      const pathRate = side * Math.cos(beta) / Math.max(sp, 5);
      let help = 0;
      if (this.donut) help = (steer * 2.15 - r) * 5;
      else if (loose > 0 && sp > 5) {
        const hold = gas || hb ? (32 + 21 * Math.max(0, into) - 56 * Math.max(0, -into)) * RAD : 0;
        const w0 = hb ? 6.5 : 4.2;
        this.aimV = clamp(this.aimV + ((-d * hold - this.aim) * w0 * w0 - 2 * w0 * this.aimV) * h, -1.5, 1.5);
        this.aim += this.aimV * h;
        help = loose * clamp((beta - this.aim) * 13 - (r - pathRate + this.aimV) * 5, -7, 7);
      } else if (hands < 0.05 && sp > 8 && Math.abs(psi) < 0.8) help = -psi * 2.2;
      if (loose <= 0 || sp <= 5 || this.donut) { this.aim = beta; this.aimV = 0; }
      const damp = (1.1 + clamp((sp - 15) / 30, 0, 1) * 1.2) * (this.donut ? 0.35 : 1);
      const rd = a * (fyf - fyr) / kz - damp * r + help;
      let ud = fxf + fxr + v * r, vd = side - u * r;
      if (sp > 0.3) {
        const slow = -(dragAcc + brakeAcc) / sp;
        ud += u * slow; vd += v * slow;
        if (this.donut && sp > 4.6) { const k = (4.6 / sp - 1) * 1.6; ud += u * k; vd += v * k; }
      }
      if (loose > 0.5 && throttle > 0.6 && !hb && !this.donut && sp > 7) {
        const k = 3.4 * loose * clamp((45 - sp) / 12, 0, 1) / sp; ud += u * k; vd += v * k;
      }
      if (brakeAcc * h > sp && throttle < 0.05) { u = v = ud = vd = 0; r *= 0.8; }
      u += ud * h; v += vd * h; r += rd * h; psi += r * h;
      if (!this.donut && loose > 0 && sp > 7) {
        // Hands off, the car keeps running down the road instead of circling into the wall.
        let course = unwind(psi + Math.atan2(v, u));
        if (Math.abs(course) > Math.PI / 2) course = unwind(course - Math.PI);
        const free = loose * (1 - Math.min(hands, 1)) ** 2, edge = clamp((Math.abs(this.y) - 3.8) / 3, 0, 1);
        psi -= ((pathRate * 0.95 + course * 1.5) * free + (course * this.y > 0 ? course * 2.6 * edge * loose : 0)) * h;
      }
    }
    this.yawRate = r; this.yaw = unwind(psi); this.steer = this.lock;
    this.rearSlip = toward(this.rearSlip, hb ? 1 : 0, dt * 6);
    return [u, v];
  }

  // Rear-drive cars: both pedals down at a standstill and the rear tyres go up in smoke.
  tickBurnout(dt, throttle, brake, steer, hb) {
    const was = this.burnout;
    this.burnout = this.canDrift && Math.abs(this.kmh) < 6 && !hb && throttle > 0.4 && brake > 0.4;
    if (this.burnout && !was) this.burnTime = 0;
    this.burn = toward(this.burn, this.burnout ? 1 : 0, dt * (this.burnout ? 1.5 : throttle > 0.5 ? 0.55 : 2.2));
    if (this.burnout) {
      this.burnTime += dt;
      if (this.burnTime > 1.2) this.warm = Math.min(this.warm + dt * 0.4, 1.6);
    } else this.warm = Math.max(0, this.warm - dt * 0.16);
    const t = this.time, before = this.burnYaw;
    const want = this.burnout ? steer * 16 + (Math.sin(t * 2.1) * 1.3 + Math.sin(t * 5.3) * 0.5) * this.burn : 0;
    this.burnYaw = ease(this.burnYaw, want, dt, this.burnout ? 1.6 : 3);
    if (this.burnout) this.yaw = unwind(this.yaw + (this.burnYaw - before) * RAD);
  }
}
