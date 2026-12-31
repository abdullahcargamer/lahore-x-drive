// Everybody else on Canal Road. Port of TrafficManager / TrafficCar / the rivals of SlipCarRace.
// Each driver has his own speed and temper and reacts to the others (Intelligent Driver Model).
// Plain objects from a fixed pool: nothing is allocated while you drive, so nothing has to be cleaned up mid-corner.
import { clamp, lerp, ease } from './drivetrain.js';
import { LANES, WALL, laneY, nearestLane, height, pitch, bump } from './road.js';

const POOL = 110, BEHIND = 60;
const KMH = 1 / 3.6;
// How common each car is on the road (from the desktop game). Cars that are not listed are never in traffic.
export const ODDS = { chota_t: 3.2, ravi_c: 3, kohsar_g: 3, chota_h: 2.4, ravi_s10: 2, ravi_s11: 1.6, kohsar_h: 0.9, kohsar_f: 0.7,
  ravi_99: 0.35, kohsar_s: 0.22, ravi_r: 0.2, kaisar_5: 0.05, stern_gt: 0.018 };
//             mean gap m, bunched, longest gap, speed x, seen ahead m, slow stretches, how slow
export const LOOKS = [
  { name: 'LIGHT', gap: 210, tight: 0.03, most: 360, kmh: 1.46, ahead: 900, jam: 0, slow: 1 },
  { name: 'NORMAL', gap: 110, tight: 0.14, most: 210, kmh: 1.36, ahead: 800, jam: 0.03, slow: 0.78 },
  { name: 'HEAVY', gap: 64, tight: 0.34, most: 120, kmh: 1.22, ahead: 660, jam: 0.16, slow: 0.62 },
  { name: 'RUSH HOUR', gap: 30, tight: 0.58, most: 48, kmh: 1.02, ahead: 520, jam: 0.65, slow: 0.42 },
];
export const RIVALS = 5;
const WHO = ['HAMZA', 'ZAIN', 'BILAL', 'SHERRY', 'RAZA', 'DANIYAL', 'TAIMOOR', 'ALI J'];
const FAST = ['kaisar_3', 'kohsar_z', 'ravi_x', 'kaisar_5', 'stern_gt', 'hana_n', 'scarlatto'];
const GRID = [[0, -4], [0, 4], [7.6, -2.05], [7.6, 2.05], [15, 0]];
// Lahore paint: mostly white, a lot of black, silver, navy; the rest rare. [weight, linear r, g, b, metallic]
export const PAINTS = [
  [30, .70, .70, .68, 0], [12, .68, .68, .66, 1], [14, .012, .012, .014, 1], [6, .015, .015, .017, 0],
  [9, .46, .47, .48, 1], [4, .20, .21, .22, 1], [5, .26, .012, .016, 1], [4, .035, .07, .22, 1],
  [9, .018, .022, .075, 1], [2, .32, .25, .15, 1], [1, .025, .07, .045, 1], [1, .30, .12, .02, 1]];
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export class Traffic {
  // cars: the car list; weights: { id: how common }; rng: 0..1 (replaceable in tests)
  constructor(cars, weights = ODDS, rng = Math.random) {
    this.cars = cars; this.rng = rng; this.level = 1;
    this.mix = cars.map((c, i) => [i, weights[c.id] ?? 0]).filter(m => m[1] > 0);
    this.mixTotal = this.mix.reduce((a, m) => a + m[1], 0);
    this.pool = Array.from({ length: POOL }, (_, i) => ({ slot: i, active: false, gen: 0 }));
    this.active = []; this.racers = []; this.rings = []; this.events = []; this.obstacles = [];
    this.player = { x: 0, y: 0, vy: 0, kmh: 0, halfL: 2.2, halfW: .85, racing: false, menu: false };
    this.reset(0);
  }

  range(a, b) { return a + (b - a) * this.rng(); }
  get calm() { return this.level === 0 || this.racers.length > 0; }

  reset(x) {
    for (const c of this.pool) c.active = false;
    this.active.length = this.racers.length = this.rings.length = this.events.length = 0;
    this.seed = 1 + Math.floor(this.rng() * 1e6);
    this.nextRing = x + 300; this.nextBreakdown = x + this.range(600, 1800);
    this.clock = 0; this.eventClock = this.range(14, 28); this.wallClock = 0; this.lastEvent = -1;
    this.player.x = x;
    this.tickRoad(0);
  }

  // ---------------------------------------------------------------- questions drivers ask
  carAhead(lane, x, self) {
    let best = null, gap = 1e9;
    for (const c of this.active) {
      if (c === self || (c.lane !== lane && c.target !== lane)) continue;
      const d = c.x - x;
      if (d > 0 && d < gap) { gap = d; best = c; }
    }
    this.gap = gap;
    return best;
  }

  // Room in a lane: `front` and `back` in metres; with a speed, also nobody arriving within `secs`.
  laneClear(lane, x, front, back, self, kmh = -1, secs = 0) {
    for (const c of this.active) {
      if (c === self || (c.lane !== lane && c.target !== lane)) continue;
      const d = c.x - x;
      // Look in the mirror: somebody racing up from behind needs far more room than somebody rolling along.
      const more = kmh >= 0 && d < 0 ? Math.max(0, c.kmh - kmh) * KMH * (c.racer || c.pace === 2 ? 1.9 : 0) : 0;
      if (d < front && d > -back - more) return false;
    }
    const p = this.player, d = p.x - x;
    const warn = kmh >= 0 ? Math.max(0, p.kmh - kmh) * KMH * secs * [2.6, 1.7, 1, 1][this.level] : 0;
    return !(Math.abs(p.y - laneY(lane)) < 2.775 && d < front && d > -back - warn);
  }

  // Now and then the whole road chokes for a stretch. The same place is slow for everybody.
  flowAt(x) {
    const k = LOOKS[this.level], cell = 1300, i = Math.floor(x / cell);
    if (this.racers.length || !k.jam) return 1;
    let f = 1;
    for (let c = i - 1; c <= i + 1; c++) {
      const h = n => { const v = Math.sin((c % 9973) * 127.1 + n * 311.7 + this.seed * 0.137) * 43758.5453; return v - Math.floor(v); };
      if (h(1) > k.jam) continue;
      const mid = (c + 0.2 + 0.6 * h(2)) * cell, half = 90 + 150 * h(3), deep = clamp(k.slow * (0.8 + 0.9 * h(4)), 0.36, 0.86);
      f = Math.min(f, lerp(1, deep, 1 - smooth((Math.abs(x - mid) - half) / 90)));
    }
    return f;
  }

  laneGap(x, lane) {
    const k = LOOKS[this.level], open = this.openness(), f = this.flowAt(x);
    const g = this.rng() < k.tight ? this.range(10.5, 23) * open * lerp(0.85, 1, f)
      : this.range(k.gap * 0.8, Math.min(k.gap * 2.3, k.most)) * lerp(0.42, 1, f) * open;
    return Math.max(g, 8.5);
  }
  openness() { return this.racers.length ? [1, 1.3, 1.3, 1.6][this.level] : 1; }

  // ---------------------------------------------------------------- people joining and leaving
  take() { for (const c of this.pool) if (!c.active) return c; return null; }

  release(i) { this.active[i].active = false; this.active[i] = this.active[this.active.length - 1]; this.active.pop(); }

  spawn(x, lane, kmh, pace, force = false) {
    if (!force && !this.laneClear(lane, x, 9, 9, null)) return null;
    const c = this.take();
    if (!c) return null;
    let r = this.rng() * this.mixTotal, model = this.mix[0][0];
    for (const [i, w] of this.mix) { r -= w; if (r <= 0) { model = i; break; } }
    let p = this.rng() * 98, paint = 0;
    while (paint < PAINTS.length - 1 && (p -= PAINTS[paint][0]) > 0) paint++;
    this.setup(c, model, paint, lane, x, kmh);
    c.pace = pace;
    if (pace > 0) {
      c.temper = pace === 2 ? 1 : this.range(0.7, 1); c.changeTime = pace === 2 ? 1.15 : 1.9; c.wander = 0.05;
      c.decide = this.range(0.2, 1); c.quiet = pace === 2 && this.rng() < 0.4;
    }
    this.active.push(c);
    return c;
  }

  setup(c, model, paint, lane, x, kmh) {
    const car = this.cars[model], t = Math.pow(this.rng(), 1.3);
    Object.assign(c, {
      active: true, gen: c.gen + 1, model, paint, lane, target: lane, blend: 0, x, y: laneY(lane), z: height(x),
      yaw: 0, roll: 0, dive: 0, kmh, cruise: kmh * lerp(0.93, 1.1, t), acc: 0, vy: 0, temper: t, pace: 0,
      halfL: car.length * 0.5, halfW: car.width * 0.5, changeTime: lerp(4.2, 2, t), quiet: this.rng() < 0.12,
      offset: this.range(-0.28, 0.28), phase: this.range(0, 6.28), rate: this.range(0.35, 0.9),
      wander: this.range(0.05, 0.22) * (1.2 - t * 0.4), decide: this.range(2, 8), signal: 0, blink: 0,
      nudgeY: 0, nudgeV: 0, nudgeYaw: 0, tap: 0, urge: 0, urgeKmh: 0, panic: 0, pendingFlash: -1, held: 0,
      honkCool: this.range(2, 6), flash: 0, brakeLit: false, hazard: false, sigL: false, sigR: false, high: false,
      parked: false, convoy: false, wrecked: false, racer: false, passed: false, spin: 0, wvx: 0, wvy: 0, dent: 0, spinRoll: 0, dentY: 0, rockP: 0, rockR: 0, rockZ: 0, rocks: false, name: '',
    });
    c.y += c.offset;
  }

  spawnDriver(lane, x, fromBehind) {
    const k = LOOKS[this.level], d = this.rng(), racing = this.racers.length > 0;
    let kmh = [54, 68, 82, 97][lane] * this.range(0.94, 1.06), pace = 0;
    if (this.calm) {                                     // all much of a pace, so nobody boxes you in
      kmh = lerp(kmh, 84, 0.35) * (d < 0.8 ? 1 : 1.1); pace = d > 0.97 ? 1 : 0;
      if (racing) kmh = Math.max(kmh * 1.18, 88);
    } else if (d < 0.08) kmh *= lane <= 1 ? 0.72 : 0.86;
    else if (d < 0.32) kmh *= 0.9;
    else if (d < 0.66) { /* like everybody */ }
    else if (d < 0.85) kmh *= 1.17;
    else if (d < 0.96 || this.level === 3) { kmh = Math.max(kmh * 1.38, 104); pace = 1; }
    else { kmh = this.range(138, 178); pace = 2; }
    if (pace !== 2) kmh *= k.kmh * (racing ? 1.12 : 1);
    if (fromBehind && kmh < this.player.kmh + 14) { kmh = this.player.kmh + this.range(16, 38); pace = Math.max(pace, 1); }
    const c = this.spawn(x, lane, kmh, pace);
    if (!c) return null;
    c.kmh = c.cruise * this.flowAt(x);
    const lead = this.carAhead(lane, x, c);
    if (lead && this.gap < 35) c.kmh = Math.min(c.kmh, lead.kmh + 4);
    return c;
  }

  tickRoad(dt) {
    const k = LOOKS[this.level], p = this.player, front = p.x, racing = this.racers.length > 0;
    const behind = p.kmh < 95 ? 155 : BEHIND;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const c = this.active[i];
      if (!c.racer && (c.x < front - behind - 15 || c.x > front + k.ahead * 1.15)) this.release(i);
    }
    // The road ahead holds a number of cars, and that is that: holes are not filled for ever.
    const mean = k.tight * 16.75 + (1 - k.tight) * 0.5 * (k.gap * 0.8 + Math.min(k.gap * 2.3, k.most));
    const holds = Math.ceil(LANES * k.ahead / (mean * this.openness()) * (this.level === 3 ? 1.6 : 1.08));
    let ahead = 0;
    for (const c of this.active) if (!c.racer && !c.parked && c.x > front - 10) ahead++;
    for (let l = 0; l < LANES; l++) {
      let far = front + (racing ? 260 : 70) + l * 7 - 9 * (l % 2), near = 1e18;
      for (const c of this.active) {
        if (c.racer || c.parked || (c.lane !== l && c.target !== l)) continue;
        far = Math.max(far, c.x); near = Math.min(near, c.x);
      }
      for (let n = 0; n < 60; n++) {
        const at = far + this.laneGap(far, l);
        if (at > front + k.ahead || ahead >= holds) break;
        far = at;
        if (this.spawnDriver(l, at, false)) ahead++;
        else if (this.active.length >= POOL) break;
      }
      if (p.menu && Math.abs(laneY(l) - p.y) < 4.2) continue;            // the showroom camera stands there
      if (p.kmh < 95 && dt > 0 && near < 1e17 && near > front - 150 + k.gap * 0.9 && this.rng() < dt * 1.6)
        this.spawnDriver(l, front - 150, true);
    }
    while (this.nextRing < front + k.ahead) {
      this.rings.push({ x: this.nextRing, lane: Math.floor(this.rng() * LANES) });
      this.nextRing += this.range(260, 700);
    }
    while (this.rings.length && this.rings[0].x < front - 30) this.rings.shift();
    if ((this.wallClock -= dt) <= 0) { this.wallClock = 0.4; this.openWalls(); }
  }

  collectRings(x, y, halfL, halfW) {
    let got = 0;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      if (Math.abs(r.x - x) < halfL + 0.6 && Math.abs(laneY(r.lane) - y) < halfW + 0.9) { this.rings.splice(i, 1); got++; }
    }
    return got;
  }

  // There is always a way through: whoever closes the last gap moves on or drops back.
  openWalls() {
    const front = this.player.x, racing = this.racers.length > 0;
    if (this.level <= 1 || racing) {
      const span = this.calm ? 52 : 30, full = this.calm ? 3 : 4;
      const q = this.active.filter(c => !c.racer && !c.wrecked && !c.parked && c.x - front > 25 && c.x - front < 850).sort((a, b) => a.x - b.x);
      for (let i = 0; i < q.length; i++) {
        let mask = 1 << q[i].lane, j = i;
        while (j + 1 < q.length && q[j + 1].x - q[i].x < span) mask |= 1 << q[++j].lane;
        let lanes = 0; for (let m = mask; m; m >>= 1) lanes += m & 1;
        if (lanes < full) continue;
        this.push(q[j], 20, 1.6);
        if (q[i].kmh > 72) this.push(q[i], -10, 1.6);
        i = j;
      }
    }
    for (const a of this.active) {
      if (a.lane !== LANES - 1 || a.racer || a.wrecked || a.x < front + 5 || a.x > front + (racing ? 600 : 300)) continue;
      const row = this.active.filter(b => b.lane >= 0 && Math.abs(b.x - a.x) < 7.8);
      if (new Set(row.map(b => b.lane)).size < LANES) continue;
      this.carAhead(a.lane, a.x, a);
      if (this.gap > 19) { this.push(a, 26, 2.5); continue; }
      const b = row.find(o => o.lane < LANES - 1);
      this.carAhead(b.lane, b.x, b);
      this.push(b, this.gap > 19 ? 24 : -16, 2.5);
    }
  }
  push(c, kmh, secs) { c.urgeKmh = kmh; c.urge = secs; }

  // ---------------------------------------------------------------- things that happen
  honk(c, pitch = 1) { this.events.push({ type: 'horn', x: c.x, y: c.y, pitch }); }

  tickEvents(dt) {
    const p = this.player, k = LOOKS[this.level];
    if (this.nextBreakdown < p.x + k.ahead) {
      const c = this.spawn(this.nextBreakdown, 0, 1, 0);
      if (c) { c.parked = c.hazard = true; c.kmh = c.cruise = 0; c.lane = c.target = -1; c.y = -7.42 + this.range(-.08, .08); c.yaw = this.range(-.0436, .0262); }
      this.nextBreakdown += this.range(1500, 4200);
    }
    if (!p.racing || p.kmh < 40 || (this.eventClock -= dt) > 0) return;
    this.eventClock = this.range(16, 38) * (this.level === 0 ? 1.4 : 1);
    let e = Math.floor(this.rng() * 5);
    if (e === this.lastEvent) e = (e + 1) % 5;
    if (this.calm) e = 2; else if (this.level === 1 && e < 2) e += 2;      // calm roads: nothing that makes you brake
    this.lastEvent = e;
    const look = clamp(p.kmh * KMH * 2.2, 50, 170), mine = nearestLane(p.y);      // about two seconds of warning
    const pick = (a, b, ok) => {
      let best = null;
      for (const c of this.active) {
        const d = c.x - p.x;
        if (d < a || d > b || c.racer || c.parked || c.wrecked || c.target !== c.lane || !ok(c)) continue;
        if (!best || c.x < best.x) best = c;
      }
      return best;
    };
    if (e === 0) {
      const c = pick(look, look + 140, a => a.kmh > 45);
      if (c) { c.panic = this.range(1.8, 3.2); this.honk(c, 0.9); }
    } else if (e === 1) {
      const c = pick(look * 0.8, look + 90, a => Math.abs(a.lane - mine) === 1 && this.laneClear(mine, a.x, 8, 8, a));
      if (c) { c.target = mine; c.signal = this.range(0.12, 0.45); c.changeTime = 1.15; c.blink = 0; }
    } else if (e === 3) {                                  // a wedding party: nose to tail, hazards on
      const l = this.rng() < 0.5 ? 1 : 2;
      for (let i = 0; i < 5; i++) { const c = this.spawn(p.x + k.ahead * 0.93 + i * 11.5, l, 56, 0); if (c) { c.convoy = c.hazard = true; c.cruise = c.kmh = 56; c.decide = 1e9; } }
    } else if (e === 4) {                                  // the fast lane has fallen asleep
      const c = pick(look, look + 160, a => a.lane >= LANES - 2);
      if (c) this.push(c, -34, 11);
    } else if (!this.racers.length && p.kmh < 185) {
      for (let i = 0; i < 2; i++) this.spawn(p.x - 52 - i * 15, LANES - 1 - i, clamp(p.kmh + 52, 150, 235), 2);
    }
  }

  // ---------------------------------------------------------------- one frame
  step(dt, player) {
    Object.assign(this.player, player);
    this.events.length = 0;
    this.clock += dt;
    this.tickRoad(dt);
    this.tickEvents(dt);
    for (const c of this.active) {
      if (!c.racer) this.rock(c);
      c.turn = (c.turn || 0) + Math.min(c.kmh * KMH / this.cars[c.model].wheelR, (520 + c.kmh * .8) * .01745) * dt;
      if (c.racer) this.driveRacer(c, dt);
      else if (c.wrecked) this.driveWreck(c, dt);
      else if (c.parked) c.blink += dt;
      else this.drive(c, dt);
    }
  }

  // Worn tarmac rocks the cars round you on their springs. Only the near ones: nobody sees the others move.
  rock(c) {
    const d = Math.abs(c.x - this.player.x); if (c.rocks ? d > 55 : d > 45) { c.rocks = false; c.rockP = c.rockR = c.rockZ = 0; return; }
    c.rocks = true; if (c.wrecked || c.kmh < 5) { c.rockP = c.rockR = c.rockZ = 0; return; }
    const f = bump(c.x + 1.3, c.y), r = bump(c.x - 1.3, c.y), a = bump(c.x, c.y - .75), b = bump(c.x, c.y + .75);
    c.rockP = (f - r) * .2793; c.rockR = (a - b) * .3840; c.rockZ = Math.max(0, (f + r) * .45);
  }

  drive(c, dt) {
    const v = c.kmh * KMH, t = c.temper, p = this.player;
    if (c.pendingFlash > 0 && (c.pendingFlash -= dt) <= 0) { c.tap = 0.45; this.yieldTo(c); }
    c.tap = Math.max(0, c.tap - dt); c.urge = Math.max(0, c.urge - dt); c.panic = Math.max(0, c.panic - dt);

    const a = lerp(1.1, 2.6, t), b = 3.4, head = lerp(0.95, 0.34, t), s0 = lerp(2.6, 1.3, t);
    const flow = this.flowAt(c.x);
    const want = Math.max((c.cruise + (c.urge > 0 ? c.urgeKmh : 0)) * (c.pace === 2 ? lerp(1, flow, 0.6) : flow), 18);
    const free = 1 - Math.pow(v / (want * KMH), 4);
    let acc = Math.max(a * free, -2.4);
    const follow = (gap, kmh) => {
      const s = s0 + Math.max(0, v * head + v * (v - kmh * KMH) / (2 * Math.sqrt(a * b)));
      acc = Math.min(acc, a * (free - (s / Math.max(gap - 4.5, 0.3)) ** 2));
    };
    const lead = this.carAhead(c.lane, c.x, c), leadGap = this.gap;
    if (lead) follow(leadGap, lead.kmh);
    if (c.target !== c.lane) { const o = this.carAhead(c.target, c.x, c); if (o) follow(this.gap, o.kmh); }
    const pd = p.x - c.x, py = Math.abs(p.y - c.y);
    if (pd > 0 && pd < 80 && py < 2.8) follow(pd, Math.max(0, p.kmh));                // you are traffic too
    if (c.panic > 0 && c.kmh > 12) acc = Math.min(acc, -7.5);
    acc = clamp(acc, -8.5, a);
    c.acc = ease(c.acc, acc, dt, 4);
    c.kmh = Math.max(0, c.kmh + acc * 3.6 * dt);
    if (c.acc < -0.9) c.brakeLit = true; else if (c.acc > -0.3) c.brakeLit = false;
    if (c.acc < -6) c.hazard = true; else if (!c.convoy && c.panic <= 0 && c.kmh > want * 0.8) c.hazard = false;

    // Overtake on the right, then keep left again.
    c.decide -= dt;
    if (c.target === c.lane && c.decide <= 0 && c.signal <= 0) {
      c.decide = this.range(1.5, 4.5) * lerp(1.6, 0.7, t) * [1, 0.55, 0.2][c.pace];
      const held = (lead && leadGap < 35 + v * (c.pace === 2 ? 1.5 : 0.6) && lead.kmh < want - 5)
        || (pd > 0 && pd < 35 + v * 0.9 && py < 2.4 && p.kmh < want - 6);
      let to = c.lane;
      if (held) {
        if (c.lane + 1 < LANES) to = c.lane + 1;
        else if (c.pace === 2 || this.rng() < t * 0.6) to = c.lane - 1;
        if (c.pace === 2 && to > c.lane && c.lane > 0 && !this.laneClear(to, c.x, 22 + v * 0.4, 12, c)) to = c.lane - 1;
      } else if (c.lane > 0 && this.rng() < lerp(0.6, 0.15, t) * (this.calm ? 0.12 : 1)) to = c.lane - 1;
      const room = clamp((c.kmh - 15) / 35, 0, 1);
      if (to !== c.lane && this.laneClear(to, c.x, lerp(7.8, 15 + v * 0.32, room), lerp(7.2, 12 + v * 0.24, room), c, c.kmh, lerp(2.4, 0.9, t))) {
        c.target = to; c.blink = 0;
        c.signal = c.quiet ? 0.15 : lerp(2, 0.5, t) * this.range(0.8, 1.2);
      }
    }
    c.sigL = c.sigR = c.hazard;
    if (c.target !== c.lane) {
      if (!c.quiet && !c.hazard) { c.sigR = c.target > c.lane; c.sigL = !c.sigR; }
      if (c.signal > 0) {
        c.signal -= dt;
        if (c.signal <= 0 && !this.laneClear(c.target, c.x, Math.min(20, 7 + v * 0.6), Math.min(20, 6.5 + v * 0.6), c, c.kmh, lerp(1.6, 0.7, t))) {
          c.target = c.lane; c.decide = this.range(1, 3);                             // mirror check failed
        }
      } else {
        c.blend = Math.min(1, c.blend + dt / c.changeTime * clamp(c.kmh / 14, 0, 1));
        if (c.blend >= 1) { c.lane = c.target; c.blend = 0; }
      }
    }
    c.blink += dt;

    // Stuck behind a dawdler in the fast lane: two flashes, perhaps the horn.
    const stuck = lead && c.target === c.lane && leadGap < 25 && lead.kmh < c.cruise - 8 && c.lane >= LANES - 2;
    c.held = stuck ? c.held + dt : Math.max(0, c.held - dt * 2);
    c.honkCool -= dt;
    if (stuck && c.held > lerp(5, 1.8, t) && t > 0.45 && c.honkCool <= 0) {
      c.honkCool = this.range(6, 14); c.flash = 0.7; c.held = 0;
      if (this.rng() < 0.55) this.honk(c, this.range(0.85, 1.2));
      if (!lead.racer) lead.pendingFlash = this.range(0.5, 1.4);
    }
    c.flash = Math.max(0, c.flash - dt);
    c.high = c.flash > 0 && c.flash % 0.35 > 0.17;

    c.phase += c.rate * dt;
    this.settle(c, dt);
    const y = c.nudgeY + lerp(laneY(c.lane), laneY(c.target), smooth(c.blend)) + c.offset
      + (Math.sin(c.phase) + 0.3 * Math.sin(c.phase * 2.3 + 1)) * c.wander;
    this.place(c, dt, y);
  }

  settle(c, dt) {
    c.nudgeV += (-c.nudgeY * 9 - c.nudgeV * 5) * dt; c.nudgeY += c.nudgeV * dt;
    c.nudgeYaw = ease(c.nudgeYaw, 0, dt, 3);
  }

  place(c, dt, y) {
    const vy = dt > 0 ? (y - c.y) / dt : 0, ay = dt > 0 ? (vy - c.vy) / dt : 0;
    c.x += c.kmh * KMH * dt; c.y = y; c.vy = vy; c.z = height(c.x);
    c.yaw = Math.atan2(vy, Math.max(c.kmh * KMH, 3)) + c.nudgeYaw;
    c.roll = ease(c.roll, clamp(-ay * 0.014, -0.044, 0.044), dt, 5);
    c.dive = clamp(c.acc * 0.0038, -0.028, 0.014);
  }

  // ---------------------------------------------------------------- what the player does to them
  yieldTo(c) {
    if (c.wrecked || c.parked || c.racer || c.target !== c.lane || c.signal > 0) return;
    for (const d of [-1, 1]) {
      const to = c.lane + d;
      if (to < 0 || to >= LANES || !this.laneClear(to, c.x, 18, 18, c)) continue;
      c.target = to; c.signal = 0.6; c.blink = 0; c.decide = this.range(6, 12);
      return;
    }
  }
  // Horn or lights from behind: everybody ahead of you in your lane hears it or sees it, the nearest first.
  hail(horn) {
    const p = this.player;
    for (const c of this.active) {
      const d = c.x - p.x, side = Math.abs(c.y - p.y); if (c.racer || c.wrecked || c.parked) continue;
      if (horn) { if (d > 3 && d < 70 && side < 2.2) this.yieldTo(c); } else if (d > 4 && d < 120 && side < 2.6) c.pendingFlash = .35 + d / 120 * .6 + this.range(0, .4);
    }
  }
  nudge(c, dir, strength) {
    c.nudgeV += dir * strength; c.nudgeYaw = clamp(c.nudgeYaw + dir * strength * 0.035, -0.1047, 0.1047);
    c.tap = 0.8;
    if (c.honkCool > 0.15) { c.honkCool = 0.15; this.honk(c, this.range(0.9, 1.15)); }
  }
  bump(c, kmh) { c.kmh = Math.max(0, c.kmh + kmh); c.tap = 0.6; }

  // Struck from behind: thrown forward, pushed off the corner that was hit and turned by it.
  wreck(c, playerKmh, side) {
    if (c.racer) { c.kmh *= 0.8; this.nudge(c, -side, 1.6); return; }
    const d = Math.max(playerKmh - c.kmh, 20) * KMH, hard = clamp(d / (120 * KMH), 0.15, 1);
    c.wrecked = c.hazard = c.sigL = c.sigR = c.brakeLit = true; c.parked = false;
    c.wvx = d * 0.55; c.wvy = -side * d * 0.13; c.spin = -side * this.range(1.9, 3.3) * hard;
    c.spinRoll = -side * 0.0873 * hard; c.rockP = c.rockR = c.rockZ = 0;
  }

  driveWreck(c, dt) {
    c.kmh = ease(c.kmh, 0, dt, 0.8); c.blink += dt;
    c.x += (c.kmh * KMH + c.wvx) * dt; c.y += c.wvy * dt; c.yaw += c.spin * dt; c.vy = c.wvy;
    const lim = WALL - 0.2 - c.halfW;
    if (Math.abs(c.y) > lim) { c.y = Math.sign(c.y) * lim; c.wvy *= -0.3; c.spin *= 0.6; }
    c.z = height(c.x);
    c.roll = c.spinRoll * clamp(Math.abs(c.spin) / 1.5708, 0, 1);
    const k = Math.exp(-1.2 * dt); c.wvx *= k; c.wvy *= k; c.spin *= Math.exp(-1.1 * dt);
  }

  // ---------------------------------------------------------------- five rivals
  startGrid(playerCar, x, finishX) {
    for (let i = this.active.length - 1; i >= 0; i--) this.release(i);
    this.racers.length = 0;
    const pick = FAST.map(id => this.cars.findIndex(c => c.id === id)).filter(i => i >= 0 && i !== playerCar);
    for (let i = pick.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [pick[i], pick[j]] = [pick[j], pick[i]]; }
    const top = Math.max(this.cars[playerCar].top, 205), first = Math.floor(this.rng() * WHO.length);
    for (let i = 0; i < RIVALS; i++) {
      const c = this.take(), y = GRID[i][1];
      this.setup(c, pick[i % pick.length], (first + i) % 7, 0, x + GRID[i][0], 0);
      Object.assign(c, {
        halfL: this.cars[c.model].length * .48, halfW: this.cars[c.model].width * .45, first, seat: i,
        racer: true, go: false, name: WHO[(first + i) % WHO.length], topKmh: top * (1.015 + 0.012 * i), skill: 0.9 + 0.025 * i,
        ry: y, y, line: y, lineS: y, rvy: 0, ray: 0, tail: 0, finishX, clock: 0, finish: 0, touch: 0,
        plan: this.rng() * 0.06, freeS: 9, leadKmh: 0, leadGap: 1e4, brakeLit: true, lane: nearestLane(y), target: nearestLane(y),
      });
      this.active.push(c); this.racers.push(c);
    }
  }
  go() { for (const c of this.racers) c.go = true; }

  // The line across the road that stays free the longest, tried at 37 places.
  planLine(c) {
    const ob = this.obstacles, v = c.kmh * KMH, p = this.player;
    ob.length = 0;
    for (const o of this.active) {
      if (o === c) continue;
      const d = o.x - c.x;
      if (d < -9 || d > 300 || (d < 0 && Math.abs(o.y - c.y) < c.halfW + o.halfW)) continue;
      const ov = o.kmh * KMH;
      ob.push([d, o.y, o.vy, ov, o.halfW, o.halfL]);
      if (o.racer && d > 0 && Math.abs(o.line - o.y) > 0.6) ob.push([d, lerp(o.y, o.line, 0.6), 0, ov, o.halfW, o.halfL]);
      else if (!o.racer && o.target !== o.lane && o.target >= 0) ob.push([d, laneY(o.target), 0, ov, o.halfW, o.halfL]);
    }
    const pd = p.x - c.x;
    if (pd > -7 && pd < 200 && !(pd < 0 && Math.abs(p.y - c.y) < c.halfW + 0.9)) ob.push([pd, p.y, p.vy, p.kmh * KMH, 0.92, 2.3]);
    const edge = 8.38 - c.halfW;
    let bestScore = -1e9, bestY = c.ry;
    for (let k = 0; k <= 36; k++) {
      const y = lerp(-edge, edge, k / 36);
      let free = 5, lk = 0, lg = 1e4, room = 10;
      for (const [d, oy, ovy, ov, ow, ol] of ob) {
        const cl = v - ov, len = ol + 2.4;
        const t0 = d < len ? 0 : cl > 0.3 ? (d - len) / cl : 99, t1 = cl > 0.3 ? Math.max(t0, (d + len) / cl) : 99;
        if (t0 >= free || (d < -len && (ov < v + 0.6 || (-d - len) / (ov - v) > 0.9))) continue;
        let need = c.halfW + ow + 0.14;
        const side = Math.abs(c.y - oy);
        if (d < len && side < need && side > c.halfW + ow - 0.3) need = Math.max(side - 0.03, 0);
        let mn = 1e9;
        for (let s = 0; s < 3; s++) {
          const t = Math.min(lerp(t0, t1, s * 0.5), 5), reach = 6.2 * Math.max(t - 0.16, 0);
          mn = Math.min(mn, Math.abs(c.y + clamp(y - c.y, -reach, reach) - (oy + ovy * Math.min(t, 0.8))));
        }
        if (mn < need) { free = t0; lk = ov * 3.6; lg = Math.max(d - len, 0); } else room = Math.min(room, mn - need);
      }
      const score = 5200 * (1 - Math.exp(-free / 1.5)) - Math.abs(y - c.y) * 40 - Math.min(Math.abs(y - c.line), 2.6) * 110
        + Math.min(room, 0.7) * 300 - Math.max(0, Math.abs(y) - 6.5) * 150;
      if (score > bestScore) { bestScore = score; bestY = y; c.freeS = free; c.leadKmh = lk; c.leadGap = lg; }
    }
    c.line = bestY;
  }

  driveRacer(c, dt) {
    if (dt <= 0) return;
    c.touch = Math.max(0, c.touch - dt);
    if (c.go && !c.finish) { c.clock += dt; if (c.x >= c.finishX) c.finish = c.clock; }
    if ((c.plan -= dt) <= 0 && c.go) { c.plan = 0.04; this.planLine(c); }
    let want = 0;
    if (c.go) {
      want = c.topKmh;
      if (c.finish) want = 150;
      else {                                    // never out of reach, never out of sight
        const gap = c.x - this.player.x;
        want *= gap > 0 ? lerp(1, 0.8, clamp((gap - 30) / 300, 0, 1)) : lerp(1.16, 1.03, clamp((gap + 300) / 275, 0, 1));
      }
      if (c.leadGap < 1e3 && c.freeS < 4.2) {
        const room = Math.max(c.leadGap - 3.5, 0), vl = c.leadKmh * KMH;
        want = Math.min(want, room < 0.5 ? Math.max(c.leadKmh - 6, 0) : Math.sqrt(vl * vl + 15.6 * c.skill * room) * 3.6);
      }
    }
    const was = c.kmh;
    if (want > c.kmh) {
      const q = c.kmh / Math.max(c.topKmh * 1.1, 60);
      c.kmh = Math.min(want, c.kmh + (34 * (1 - q * q) + 5) * (c.kmh < 60 ? 0.85 : 1) * dt);
    } else c.kmh = Math.max(want, c.kmh - 41 * c.skill * dt);
    c.acc = ease(c.acc, (c.kmh - was) * KMH / dt, dt, 8);

    const v = c.kmh * KMH, maxVy = Math.min(v * 0.2, 7.8), maxAy = Math.min(14.5 * c.skill, v * 0.75);
    c.lineS = ease(c.lineS, c.line, dt, c.freeS < 1.3 ? 30 : 13);
    const wantVy = clamp((c.lineS - c.ry) * 3.6, -maxVy, maxVy);
    c.ray = ease(c.ray, clamp((wantVy - c.rvy) * 8.5, -maxAy, maxAy), dt, 17);
    c.rvy += c.ray * dt; c.ry += c.rvy * dt;
    const edge = 8.5 - c.halfW;
    if (Math.abs(c.ry) > edge) { c.ry = clamp(c.ry, -edge, edge); c.rvy = 0; }
    this.settle(c, dt);
    c.x += v * dt; c.y = c.ry + c.nudgeY;

    for (const o of this.active) {
      if (o === c || o.wrecked) continue;
      const dx = o.x - c.x, dy = o.y - c.y, px = c.halfL + o.halfL + 0.25 - Math.abs(dx), py = c.halfW + o.halfW + 0.1 - Math.abs(dy);
      if (px <= 0 || py <= 0) continue;
      const s = dy >= 0 ? 1 : -1;
      if (py < 0.7 || px > 2.4) {
        const off = Math.min(py * Math.min(1, dt * 9), 3.2 * dt);
        c.ry -= s * off; c.y -= s * off;
        if (c.rvy * s > 0) c.rvy = ease(c.rvy, 0, dt, 16);
        if (py > 0.16 && c.touch <= 0 && !o.racer) { this.nudge(o, s, 0.7); c.kmh *= 0.98; c.touch = 1.4; }
      } else if (dx > 0 && c.kmh > o.kmh - 3) {
        c.kmh = ease(c.kmh, Math.max(o.kmh - 8, 0), dt, 14); c.x -= Math.min(px, 0.6) * Math.min(1, dt * 5);
        if (px > 0.4 && c.touch <= 0) { this.bump(o, 6); c.touch = 1.4; }
      }
    }
    c.lane = c.target = nearestLane(c.y); c.vy = c.rvy; c.z = height(c.x);
    c.brakeLit = !c.go || c.acc < -2;
    c.roll = ease(c.roll, clamp(-c.ray * 0.0043, -0.056, 0.056), dt, 6);
    c.tail = ease(c.tail, clamp(c.ray / 13, -1, 1) * clamp(c.kmh / 110, 0, 1) * 0.056
      + (c.acc > 5 && c.kmh < 70 ? 0.038 * Math.sin(c.clock * 7 + c.skill * 40) : 0), dt, 6);
    c.yaw = (v > 1 ? Math.atan2(c.rvy, v) + c.tail : 0) + c.nudgeYaw;
    c.dive = clamp(c.acc * 0.0028, -0.023, 0.016);
  }
}
