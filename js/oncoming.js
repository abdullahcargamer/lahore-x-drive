// The far carriageway: fourteen cars coming the other way. Port of the oncoming half of TrafficManager; they never reach your side.
import { height, pitch } from './road.js';
import { CARS } from './cars-data.js';
import { PAINTS } from './traffic.js';
export class Oncoming {
  constructor(mix, rng = Math.random) { this.rng = rng; this.mix = mix; this.cars = []; }
  pick(list, w) { let r = this.rng() * list.reduce((a, m) => a + m[w], 0); return Math.max(0, list.findIndex(m => (r -= m[w]) < 0)); }
  reset(x) { this.cars = Array.from({ length: 14 }, (_, i) => this.place({}, x + 40 + i * 90)); }
  place(c, x) {
    const lane = Math.floor(this.rng() * 4), fast = 1 - lane / 3;                          // lane 0 is their fast lane, by the canal
    return Object.assign(c, { model: this.mix[this.pick(this.mix, 1)][0], paint: PAINTS[this.pick(PAINTS, 0)].slice(1), lane, kmh: (70 + 55 * fast) * (.92 + .16 * this.rng()), x, y: 58 + (lane - 1.5) * 3.7, z: height(x), pitch: -pitch(x), yaw: Math.PI, spin: 0 });
  }
  step(dt, x) {
    for (const c of this.cars) {
      c.x -= c.kmh / 3.6 * dt; c.z = height(c.x); c.pitch = -pitch(c.x); c.spin += Math.min(c.kmh / 3.6 / CARS[c.model].wheelR, (520 + c.kmh * .8) * .01745) * dt;
      if (c.x < x - 40 || c.x > x + 700) this.place(c, x + 300 + this.rng() * 300);         // gone behind you: back far ahead, spread out
    }
  }
}
