// One run: countdown, scoring, near misses, contacts, crashes, challenges and the four modes.
// Port of UpdateNearMisses / TickContacts / Wreck / UpdateCrash / TickMissions / TickRace.
// It draws nothing and plays nothing: it leaves notes in `events`, and the HUD, sound and effects read them.
import { clamp, lerp, ease } from './drivetrain.js';
import { unwind } from './vehicle.js';
import { WALL, laneY, height, pitch, crossed } from './road.js';

const RAD = Math.PI / 180, DEG = 180 / Math.PI;
export const MODES = [
  { id: 'endless', name: 'ENDLESS', blurb: 'One life. Weave, draft and chain near misses' },
  { id: 'time', name: 'TIME ATTACK', blurb: 'Reach each checkpoint gantry before the clock hits zero' },
  { id: 'zen', name: 'ZEN CRUISE', blurb: 'No wrecks - bump through traffic and enjoy the drive' },
  { id: 'race', name: 'STREET RACE', blurb: 'Five rivals, 7 km of live traffic, first to the line' },
];
export const NEAR = 0.95, WINDOW = 5, RACE_KM = 7, HOME = 300;      // the start line stands 300 m into the road pattern
const PRIZE = [60000, 35000, 20000, 10000, 6000, 3000];
const HYPE = [[3, 'HEATING UP'], [5, 'ON FIRE'], [8, 'UNSTOPPABLE'], [12, 'LEGENDARY'], [16, 'GODLIKE'], [20, 'TRAFFIC WIZARD'], [30, 'KING OF CANAL ROAD']];
export const TIERS = ['NEAR MISS', 'CLOSE CALL', 'RAZOR CLOSE', 'THREADED'];
const fmt = n => Math.round(n).toLocaleString('en-US');

// [text, first target, step per tier, how far along you are]
const CHALLENGES = {
  topSpeed: [t => `Hit ${t} km/h`, 200, 25, r => r.topSpeed],
  near: [t => `${t} near misses`, 5, 5, r => r.nearCount],
  combo: [t => `Chain a x${t} combo`, 3, 2, (r, m) => Math.max(m.progress, r.combo)],
  distance: [t => `Drive ${t} km`, 2, 2, r => r.km],
  drift: [t => `Drift for ${t} seconds`, 2, 2, (r, m, dt) => m.progress + (Math.abs(r.car.driftAngle) > 12 * RAD && Math.abs(r.car.kmh) > 50 ? dt : 0)],
  score: [t => `Score ${fmt(t)} points`, 20000, 20000, r => r.score],
  nitro: [t => `Nitro for ${t} seconds`, 4, 3, (r, m, dt) => m.progress + (r.car.nitroOn ? dt : 0)],
  clean: [t => `${t} km without touching a wall`, 1, 1, r => r.cleanKm],
  draft: [t => `Draft behind traffic for ${t} seconds`, 5, 4, r => r.draftTime],
  rings: [t => `Fly through ${t} boost rings`, 3, 3, r => r.ringCount],
  trap: [t => `Flash a speed camera at ${t}+`, 180, 20, r => r.bestTrap],
};

export class Run {
  constructor(car, traffic, rng = Math.random) {
    this.car = car; this.traffic = traffic; this.rng = rng;
    this.events = []; this.missions = []; this.board = [];
    this.state = 'menu'; this.mode = 'endless';
  }

  // A new drive begins where you are, unless that is more than 3 km from the start line. Rolling: straight back in at 120 km/h.
  start(mode, carIndex, { rolling = false, home = false } = {}) {
    const v = this.car, kmh = rolling ? 120 : 0, x = home || !(Math.abs(v.x - HOME) <= 3000) ? HOME : v.x;
    this.mode = mode; this.carIndex = carIndex;
    v.reset(kmh, x, 0);
    Object.assign(this, {
      state: rolling ? 'racing' : 'countdown', countdown: rolling ? 0 : 3.5, raceOver: 0, beep: 9, score: 0, km: 0, cleanKm: 0, topSpeed: 0,
      nearCount: 0, closeCount: 0, threadCount: 0, passCount: 0, ringCount: 0, draftTime: 0, bestCombo: 0,
      combo: 0, comboTime: 0, pot: 0, mult: 1, hype: 0, lastSide: 0, lastNear: -9, clock: 0,
      driftPot: 0, driftMult: 1, driftTime: 0, driftFlicks: 0, driftDir: 0, driftLinger: 0, bestDrift: 0,
      contactCool: 0, ghost: 0, crashTime: 0, crashSpin: 0, crashImpact: 0, dent: null, slow: 1,
      timeLeft: mode === 'time' ? 60 : 0, timeUp: false, checkpoints: 0, bestTrap: 0, missionsDone: 0,
      raceClock: 0, place: 0, pos: 6, prize: 0, earned: 0, banked: false, finishX: 0,
    });
    this.missions = []; this.board = [];
    for (let i = 0; i < 3; i++) this.newMission(i);
    this.traffic.reset(x);
    if (mode === 'race') { this.finishX = x + RACE_KM * 1000; this.traffic.startGrid(carIndex, x, this.finishX); }
  }

  note(type, data) { this.events.push({ type, ...data }); }
  banner(text) { this.note('banner', { text }); }
  addNitro(n) { this.car.nitro = Math.min(1, this.car.nitro + n); }

  // dt is real time. A crash runs in slow motion, so the caller reads `slow` for its own effects.
  step(realDt, input) {
    this.events.length = 0;
    const dt = realDt * this.slow, v = this.car, x0 = v.x;
    this.clock += dt;
    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown - 0.5);
      if (n !== this.beep && n <= 3) { this.beep = n; this.note(n > 0 ? 'beep' : 'go', { n }); }
      v.tickBurnout(dt, input.throttle || 0, input.brake || 0, input.steer || 0, false);
      v.box.rpm = ease(v.box.rpm, v.car.idle + (input.throttle || 0) * v.car.redline * 0.7, dt, 6);
      v.screech = ease(v.screech, v.burn, dt, 7);
      if (this.countdown <= 0.5) { this.state = 'racing'; if (this.mode === 'race') this.traffic.go(); }
    } else if (this.state === 'racing') {
      v.step(dt, input);
      this.ghost = Math.max(0, this.ghost - dt);
      for (const h of v.hits) this.wallHit(h);
      const km = Math.max(0, v.x - x0) / 1000;
      this.km += km; this.cleanKm += km; this.topSpeed = Math.max(this.topSpeed, v.kmh);
      this.score += Math.max(0, v.kmh - 50) * dt * 0.1 * (1 + this.combo * 0.25);
      this.tickDrift(dt); this.tickNear(dt); this.tickRoadside(x0, dt);
      if (this.state === 'racing') this.tickMissions(dt);
    } else if (this.state === 'crashed') this.tickCrash(realDt, dt);
    if (this.place) this.raceOver += realDt;

    this.traffic.step(dt, { x: v.x, y: v.y, vy: v.vy, kmh: Math.max(v.kmh, 0), halfL: v.halfL, halfW: v.halfW, racing: this.state === 'racing', menu: false });
    for (const e of this.traffic.events) this.events.push(e);
    if (this.state === 'racing') this.tickContacts(dt);
    if (this.mode === 'race' && this.state !== 'countdown') this.tickRace(dt);
  }

  wallHit(h) {
    if (h.type === 'spin') { this.losePot(); this.banner('SPUN OUT!   CHAIN LOST'); return; }
    this.cleanKm = 0;
    if (h.into > 2.6) this.loseDrift();
    this.note('wall', h);
  }

  // ---------------------------------------------------------------- near misses, draft, rings
  tickNear(dt) {
    const v = this.car, T = this.traffic;
    if (this.combo > 0) {
      this.comboTime -= dt * (v.kmh < 90 ? 2.5 : 1);
      if (v.kmh > 90) this.pot += (v.kmh - 90) * 0.5 * this.mult * dt;
      if (this.comboTime <= 0) this.bankPot();
    }
    let draft = 0;
    if (v.kmh > 90) for (const c of T.active) {
      const d = c.x - v.x - v.halfL * 2;
      if (d < 0.5 || d > 32 || Math.abs(c.y - v.y) > 1.15) continue;
      draft = Math.max(draft, 1 - clamp((d - 5) / 27, 0, 1));
    }
    v.draft = ease(v.draft, draft, dt, draft > v.draft ? 3 : 5);
    if (v.draft > 0.05) {
      this.addNitro(0.075 * v.draft * dt);
      this.score += v.draft * v.kmh * dt * 0.05 * (1 + this.combo * 0.25);
      if (v.draft > 0.3) this.draftTime += dt;
    }
    const got = T.collectRings(v.x, v.y, v.halfL, v.halfW);
    if (got) {
      const points = 300 * got * (1 + Math.floor(this.combo / 2));
      this.ringCount += got; this.score += points; this.addNitro(0.22 * got);
      this.note('ring', { points });
    }
    for (const c of T.active) {
      if (c.x > v.x + 20) c.passed = false;
      if (c.passed || c.wrecked || c.x > v.x - v.halfL * 0.5) continue;
      c.passed = true;
      if (c.x < v.x - v.halfL * 3) continue;
      if (v.kmh > 20) this.passCount++;
      const gap = Math.abs(c.y - v.y) - v.halfW - c.halfW;
      if (gap < NEAR && gap > -0.05 && v.kmh > 60) this.nearMiss(c, gap);
    }
  }

  nearMiss(c, gap) {
    const v = this.car, side = c.y > v.y ? 1 : -1, close = 1 - clamp(gap / NEAR, 0, 1);
    const thread = this.lastSide === -side && this.clock - this.lastNear < 0.6;
    this.lastSide = side; this.lastNear = this.clock;
    const tier = thread ? 3 : gap < 0.18 ? 2 : gap < 0.45 ? 1 : 0, fast = v.kmh > 240 ? 2 : v.kmh > 180 ? 1 : 0;
    this.combo = Math.min(this.combo + 1, 99); this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.comboTime = WINDOW; this.nearCount++;
    if (tier >= 1) this.closeCount++;
    if (tier === 3) this.threadCount++;
    this.mult = Math.min(1 + this.combo * 0.25, 12);
    const points = Math.round((100 + 300 * close) * (v.kmh / 150) * [1, 2, 3.5, 5][tier] * [1, 1.5, 2][fast] * this.mult);
    this.pot += points;
    this.addNitro(0.08 + 0.07 * close);
    this.note('near', { tier, fast, points, side, close, honk: close > 0.55 && this.rng() < 0.4 });
    for (let h = HYPE.length - 1; h >= 0; h--) if (this.combo >= HYPE[h][0] && this.hype <= h) {
      this.hype = h + 1; this.addNitro(0.15); this.note('hype', { text: HYPE[h][1], level: h });
      break;
    }
  }

  bankPot() {
    const n = Math.floor(this.pot);
    if (n > 0) { this.score += n; this.note('bank', { points: n }); }
    this.clearChain();
  }
  losePot() { if (this.pot >= 1) this.note('lost', { points: Math.floor(this.pot) }); this.clearChain(); }
  clearChain() { this.pot = this.combo = this.hype = this.comboTime = 0; this.mult = 1; }

  // ---------------------------------------------------------------- drift score
  tickDrift(dt) {
    const v = this.car, kmh = v.speed * 3.6, ang = Math.abs(v.driftAngle) * DEG;
    if (!v.free && ang > 12 && kmh > 60) this.score += ang * kmh * dt * 0.02;
    if (v.tcsOff && v.canDrift && !v.burnout && ((ang > 11 && kmh > 22) || (v.donut && Math.abs(v.yawRate) > 1))) {
      if (this.driftPot <= 0) this.driftTime = this.driftFlicks = this.driftDir = 0;
      this.driftTime += dt; this.driftLinger = 1.3;
      const dir = v.donut ? Math.sign(v.yawRate) : Math.sign(v.driftAngle);
      if (this.driftDir && dir !== this.driftDir && !v.donut) { this.driftFlicks++; this.note('flick'); }
      this.driftDir = dir;
      this.driftMult = Math.min(1 + 0.25 * Math.floor(this.driftTime / 2) + 0.5 * this.driftFlicks, 8);
      const wall = clamp((Math.abs(v.y) - 4.8) / 1.6, 0, 1);
      this.driftPot += (v.donut ? 110 : Math.min(ang, 60) * (0.6 + kmh / 55) * (1 + 0.6 * wall)) * this.driftMult * dt;
    } else if (this.driftPot > 0 && (this.driftLinger -= dt) <= 0) {
      const n = Math.round(this.driftPot);
      if (n >= 60) {
        this.score += n; this.bestDrift = Math.max(this.bestDrift, n); this.addNitro(Math.min(n / 9000, 0.35));
        this.note('drift', { points: n });
      }
      this.driftPot = 0; this.driftMult = 1;
    }
  }
  loseDrift() {
    if (this.driftPot > 60) this.note('driftLost', { points: Math.round(this.driftPot) });
    this.driftPot = 0; this.driftMult = 1;
  }

  // ---------------------------------------------------------------- speed cameras, checkpoints, the clock
  tickRoadside(x0, dt) {
    const v = this.car;
    if (crossed('speedTrap', x0, v.x) !== null) {
      const kmh = Math.abs(v.kmh), points = kmh >= 120 ? Math.round(kmh * 1.2) * 10 : 0;
      this.bestTrap = Math.max(this.bestTrap, kmh); this.score += points;
      this.note('trap', { kmh, points });
    }
    if (crossed('checkpoint', x0, v.x) !== null) {
      this.checkpoints++;
      const bonus = Math.max(18, 32 - this.checkpoints);
      if (this.mode === 'time') this.timeLeft += bonus; else this.score += 1000;
      this.note('checkpoint');
      this.banner(`CHECKPOINT ${this.checkpoints}   ${this.mode === 'time' ? `+${bonus} SEC` : '+1,000'}`);
    }
    if (this.mode !== 'time') return;
    const was = this.timeLeft;
    this.timeLeft = Math.max(0, was - dt);
    if (this.timeLeft < 10 && Math.floor(was) !== Math.floor(this.timeLeft)) this.note('tick');
    if (this.timeLeft <= 0) {
      this.bankPot(); this.timeUp = true; this.state = 'crashed'; this.crashTime = this.crashSpin = 0;
      this.bankRun(); this.note('timeUp');
    }
  }

  // ---------------------------------------------------------------- challenges
  newMission(slot) {
    const tier = Math.floor(this.missionsDone / 3), top = this.car.car.top;
    const free = Object.keys(CHALLENGES).filter(k => !this.missions.some((m, i) => i !== slot && m && m.kind === k && !m.done));
    const kind = free[Math.floor(this.rng() * free.length)], [text, first, step] = CHALLENGES[kind];
    let target = first + step * tier;
    if (kind === 'topSpeed') target = Math.min(target, top + 40);
    if (kind === 'trap') target = Math.min(target, top + 30);
    this.missions[slot] = { kind, target, text: text(target), progress: 0, reward: 2500 * (tier + 1), done: false, age: 0 };
  }

  tickMissions(dt) {
    this.missions.forEach((m, i) => {
      if (m.done) { if ((m.age += dt) > 2.5) this.newMission(i); return; }
      m.progress = CHALLENGES[m.kind][3](this, m, dt);
      if (m.progress < m.target) return;
      m.progress = m.target; m.done = true; this.missionsDone++;
      this.score += m.reward; this.addNitro(0.3);
      this.note('mission', { reward: m.reward }); this.banner(`CHALLENGE COMPLETE   +${fmt(m.reward)}`);
    });
  }

  // ---------------------------------------------------------------- touching other cars
  // Two turned boxes: the axis they overlap least on is the way they touched.
  overlap(c) {
    const v = this.car, ha = [v.halfL * 0.985, v.halfW * 0.97], hb = [c.halfL * 0.97, c.halfW * 0.95];
    const ca = Math.cos(v.yaw), sa = Math.sin(v.yaw), cb = Math.cos(c.yaw), sb = Math.sin(c.yaw), dx = v.x - c.x, dy = v.y - c.y;
    let pen = 1e9, long = 1e9, nx = 0, ny = 0;
    for (const [ax, ay] of [[ca, sa], [-sa, ca], [cb, sb], [-sb, cb]]) {
      const ra = ha[0] * Math.abs(ca * ax + sa * ay) + ha[1] * Math.abs(-sa * ax + ca * ay);
      const rb = hb[0] * Math.abs(cb * ax + sb * ay) + hb[1] * Math.abs(-sb * ax + cb * ay);
      const dist = dx * ax + dy * ay, p = ra + rb - Math.abs(dist);
      if (p <= 0) return null;
      if (Math.abs(ax) > 0.7) long = Math.min(long, p);
      if (p < pen) { pen = p; const s = dist >= 0 ? 1 : -1; nx = ax * s; ny = ay * s; }
    }
    return { pen, long, nx, ny, dx, dy };
  }

  tickContacts(dt) {
    const v = this.car, T = this.traffic;
    this.contactCool = Math.max(0, this.contactCool - dt);
    if (this.ghost > 0) return;
    for (const c of T.active) {
      if (c.wrecked || Math.abs(c.x - v.x) > v.halfL + c.halfL + 1.2) continue;
      const o = this.overlap(c);
      if (!o) continue;
      const closing = v.kmh - c.kmh, side = o.ny ? Math.sign(o.ny) : 1;
      const at = { x: clamp(v.x, c.x - c.halfL, c.x + c.halfL), y: (v.y - side * v.halfW + c.y + side * c.halfW) / 2, side };
      const over = v.halfW + c.halfW - Math.abs(o.dy);
      const tail = Math.abs(o.nx) > 0.7 || (o.long < Math.max(1.3, Math.abs(closing) / 3.6 * dt * 1.5) && over > 0.42);

      if (!tail) {                                   // paint is traded, both are pushed apart, you keep driving
        const lat = Math.max(0, -(v.vy - c.vy) * side);
        v.y += side * Math.min(o.pen * 0.6 + 0.005, 0.3);
        T.nudge(c, -side, clamp(lat * 0.55 + o.pen * 6, 0.4, 4.2) * (this.contactCool > 0 ? 0.25 : 1));
        v.vy = side * clamp(lat * 0.35 + 0.35, 0.35, 2.6);
        v.yawRate += side * clamp(lat / 22, 0, 0.2);
        if (Math.abs(v.yaw) < 60 * RAD) v.yaw = ease(v.yaw, 0, dt, v.free ? 2 : 5);
        v.vx -= Math.sign(closing) * (Math.abs(closing) * 0.55 + 12) * dt / 3.6;
        this.note('scrape', { ...at, hard: clamp(0.35 + Math.abs(closing) / 120, 0, 1), first: this.contactCool <= 0, lat, close: closing });
        if (this.contactCool <= 0) {
          this.loseDrift(); v.vx -= clamp(closing * 0.05 + lat, 0, 16) / 3.6;
          this.cleanKm = 0; c.passed = true;
          if (this.combo > 0) {
            this.pot *= 0.5; this.combo >>= 1; this.mult = 1 + this.combo * 0.25;
            this.banner('TRADED PAINT   CHAIN HALVED');
          }
        }
        this.contactCool = 0.7;
        continue;
      }

      const behind = o.dx < 0, hit = Math.abs(closing);
      if (hit < 32 || this.mode === 'zen' || !behind || c.racer) {        // a bump: speeds even out, nobody is wrecked
        v.x += (behind ? -1 : 1) * Math.min(o.long + 0.02, 0.9);
        const shared = (v.kmh + c.kmh) / 2;
        v.vx = (behind ? Math.min(v.kmh, shared - hit * 0.12) : Math.max(v.kmh, shared)) / 3.6;
        if (hit >= 32 && !c.racer) T.wreck(c, c.kmh + hit * 0.6, side); else T.bump(c, behind ? hit * 0.5 : -hit * 0.3);
        if (this.contactCool <= 0) { this.losePot(); this.note('bump', { ...at, hit }); }
        this.contactCool = 0.5;
        v.kmh = v.vx * 3.6;
        continue;
      }
      this.wreck(c, at, closing);
      return;
    }
  }

  wreck(c, at, closing) {
    const v = this.car, off = clamp((v.y - c.y) / 1.8, -1, 1), ckmh = c.kmh;
    this.traffic.wreck(c, v.kmh, at.side);
    v.vx = (ckmh + closing * 0.42) / 3.6;
    v.vy += off * clamp(closing, 20, 160) * 0.034;
    this.crashSpin = v.yawRate + (Math.abs(off) < 0.12 ? this.rng() * 0.24 - 0.12 : -off) * clamp(closing * 2.3, 60, 330) * RAD;
    this.crashImpact = closing; this.crashTime = 0;
    this.dent = { y: clamp((c.y - v.y) / 2, -v.halfW * 0.8, v.halfW * 0.8), depth: clamp(closing * 0.0034, 0.09, 0.38) };
    c.dent = this.dent.depth * 0.8; c.dentY = -this.dent.y;
    this.losePot(); this.loseDrift();
    v.burnout = false; v.burn = 0;
    this.state = 'crashed'; this.slow = 0.25;
    if (this.mode !== 'race') this.bankRun();
    this.note('wreck', { ...at, closing });
  }

  tickCrash(realDt, dt) {
    const v = this.car, sp = v.speed;
    this.crashTime += realDt;
    if (sp > 0.01) {                                  // across the road the tyres scrub, along it they still roll
      const across = Math.abs(Math.sin(v.yaw - Math.atan2(v.vy, v.vx))), k = Math.max(0, 1 - lerp(4.2, 8.3, across) * dt / sp);
      v.vx *= k; v.vy *= k;
    }
    this.crashSpin *= Math.exp(-(sp < 3 ? 5 : 0.75) * dt);
    v.yaw = unwind(v.yaw + this.crashSpin * dt); v.yawRate = 0;
    v.steer = ease(v.steer, clamp(-this.crashSpin * 0.15, -0.35, 0.35), dt, 3);
    v.x += v.vx * dt; v.y += v.vy * dt;
    const lim = WALL - (v.halfW * Math.abs(Math.cos(v.yaw)) + v.halfL * Math.abs(Math.sin(v.yaw)));
    if (Math.abs(v.y) > lim) {
      const s = Math.sign(v.y), into = Math.abs(v.vy);
      v.y = s * lim;
      if (v.vy * s > 0) {
        v.vy *= -0.28; v.vx *= 0.9; this.crashSpin *= -0.45;
        if (into > 0.8) this.note('wall', { type: 'wall', side: s, into, loss: 0.1 });
      }
    }
    if (sp > 2.5) for (const c of this.traffic.active) {          // anything in the way is knocked on too
      if (c.wrecked || Math.abs(c.x - v.x) > v.halfL + c.halfL || Math.abs(c.y - v.y) > v.halfW + c.halfW + 0.3 * Math.abs(Math.sin(v.yaw))) continue;
      const s = Math.sign(v.y - c.y + 1e-4), hit = Math.abs(v.kmh - c.kmh), ck = c.kmh;
      this.traffic.wreck(c, Math.max(v.kmh, ck + 15), s);
      v.vx = lerp(v.vx, ck / 3.6, 0.45); v.vy += s * 0.9; this.crashSpin += s * Math.min(hit, 60) * RAD;
      this.note('bump', { x: (v.x + c.x) / 2, y: (v.y + c.y) / 2, side: s, hit });
    }
    v.z = height(v.x); v.pitch = pitch(v.x) * Math.cos(v.yaw); v.kmh = v.vx * 3.6;
    v.throttle = v.brake = 0; v.nitroOn = false; v.driftAngle = 0;
    v.box.rpm = ease(v.box.rpm, this.crashTime > 2 ? 0 : 900, dt, 3);
    const slide = clamp((sp * 3.6 - 12) / 40, 0, 1);
    v.screech = ease(v.screech, slide * 0.95, dt, 6);
    // The body leans out of the slide and dives, settling when it stops.
    v.bodyR = ease(v.bodyR || 0, clamp(Math.sin(v.yaw) * slide * 5, -5, 5) * RAD, dt, 7);
    v.bodyP = ease(v.bodyP || 0, clamp(-slide * 1.6 * Math.abs(Math.cos(v.yaw)) - 0.8, -3, 0) * RAD, dt, 7);
    if (this.crashTime > 1.2) this.slow = Math.min(1, ease(this.slow, 1, realDt, 3) + realDt * 0.05);
  }

  // A wreck in a race costs time, not the race.
  rejoin() {
    const v = this.car;
    let x = v.x, lane = 1, found = false;
    for (let k = 0; k < 24 && !found; k++, x -= found ? 0 : 5)
      for (const l of [1, 2, 0, 3]) if (this.roomAt(l, x)) { lane = l; found = true; break; }
    v.reset(100, x, laneY(lane)); this.clearChain(); this.driftPot = 0; this.driftMult = 1;
    this.bestCombo = this.ringCount = this.cleanKm = this.draftTime = this.bestTrap = 0;
    this.ghost = 1.8; this.slow = 1; this.dent = null; this.contactCool = 0; this.state = 'racing';
    this.note('rejoin');
  }
  roomAt(lane, x) {
    return !this.traffic.active.some(c => c.x - x < 30 && x - c.x < 18 && Math.abs(c.y - laneY(lane)) < 2);
  }

  // ---------------------------------------------------------------- the race
  tickRace(dt) {
    const v = this.car, rivals = this.traffic.racers;
    if (!rivals.length) return;
    if (!this.place) {
      this.raceClock += dt;
      const pos = 1 + rivals.filter(c => c.finish || c.x > v.x).length;
      if (pos !== this.pos && this.raceClock > 2 && this.state === 'racing') {
        const up = pos < this.pos;
        const who = rivals.filter(c => (up ? c.x <= v.x : c.x > v.x)).sort((a, b) => Math.abs(a.x - v.x) - Math.abs(b.x - v.x))[0];
        if (who && Math.abs(who.x - v.x) < 40) {
          this.banner(up ? `PASSED ${who.name}   P${pos}` : `${who.name} GOT PAST`);
          if (up) this.addNitro(0.1);
        }
        this.note('position', { up, pos });
      }
      this.pos = pos;
      if (v.x >= this.finishX && this.state === 'racing') {
        this.place = pos; this.prize = PRIZE[Math.min(pos, 6) - 1];
        this.bankPot(); this.score += this.prize / 4; this.earned += this.prize;
        this.bankRun(); this.note('finish', { place: pos, prize: this.prize });
      }
    }
    this.board = rivals.map(c => ({ name: c.name, gap: c.x - v.x, time: c.finish, me: false }));
    this.board.push({ name: 'YOU', gap: 0, time: this.place ? this.raceClock : 0, me: true });
    this.board.sort((a, b) => (!!b.time - !!a.time) || (a.time ? a.time - b.time : b.gap - a.gap));
  }

  // Score turns into money and experience once per run. The save file is the caller's job.
  bankRun() {
    if (this.banked) return;
    this.banked = true;
    this.earned += Math.floor(this.score / 4);
    this.note('banked', { mode: this.mode, score: Math.floor(this.score), cash: this.earned });
  }
}
