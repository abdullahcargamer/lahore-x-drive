// Sound. Port of UpdateAudio: eight recordings of each engine along the revs, each with the foot down and with the foot off,
// and all of that once with the factory exhaust and once with the valves open (Sport). The rest is wind, road, tyres and one-shots.
import { clamp, lerp, ease } from './drivetrain.js';
import { CARS } from './cars-data.js';
import { save } from './save.js';
import { perlin } from './noise.js';
const base = new URL('../assets/audio/', import.meta.url).href;
const ONE = ['beep', 'blowoff', 'crash', 'go', 'handbrake', 'pop', 'shift', 'start', 'thunder', 'tick', 'traffichorn', 'uiclick', 'uiconfirm', 'whoosh', 'passby'], LOOP = ['nitro', 'rain', 'road', 'rumble', 'scrape', 'screech', 'slide', 'turbo', 'wind'];
const BANKS = ['on', 'off', 'son', 'soff'], HALF = Math.PI / 2;
export const mixK = x => { const v = x / 100; return v * v * (2 - v); };                  // ears hear in steps, not in halves
export class Sound {
  constructor() { this.buf = {}; this.loops = {}; this.ready = false; this.sportK = 0; this.gas = 0; this.bark = 0; this.was = 0; this.boost = 0; this.slid = 0; this.n2o = 0; this.blip = 0; this.radio = { songs: [], i: 0, on: false, el: null }; }
  // Browsers allow sound only after a click or key: called from the first one.
  async wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); this.out = c.createDynamicsCompressor(); this.out.threshold.value = -3; this.out.knee.value = 3; this.out.ratio.value = 12; this.out.attack.value = .002; this.out.release.value = .12; this.master = c.createGain(); this.master.connect(this.out); this.out.connect(c.destination);
    this.bus = {}; for (const b of ['engine', 'tyres', 'wind', 'rain', 'ui']) { const g = c.createGain(); g.connect(this.master); this.bus[b] = g; }
    const low = (to, hz) => { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = -3; f.frequency.value = hz; f.connect(to); return f; };
    this.open = low(this.bus.engine, 20000); this.glass = low(this.bus.wind, 20000); this.roadGlass = low(this.bus.wind, 20000); this.rubber = low(this.bus.tyres, 20000); this.gasGlass = low(this.bus.engine, 20000); this.volumes();
    await Promise.all([...ONE, ...LOOP].map(n => this.load(n))); const to = { rain: this.bus.rain, road: this.roadGlass, wind: this.glass, rumble: this.bus.ui, scrape: this.bus.ui, nitro: this.gasGlass, turbo: this.gasGlass, screech: this.rubber, slide: this.bus.tyres }; for (const n of LOOP) if (this.buf[n]) this.loops[n] = this.loop(n, to[n]);
    this.ready = true; if (this.want != null) { const i = this.want; this.want = null; this.engine(i); }
  }
  async load(n) { if (this.buf[n]) return this.buf[n]; try { const r = await fetch(`${base}${n}.ogg`); if (!r.ok) throw 0; return this.buf[n] = await this.ctx.decodeAudioData(await r.arrayBuffer()); } catch { return null; } }
  // A loop sleeps until somebody can hear it.
  loop(n, to) { const g = this.ctx.createGain(); g.gain.value = 0; g.connect(to); return { n, g, s: null, v: 0, idle: 0 }; }
  volumes() { if (!this.ctx) return; const v = save.sound; this.master.gain.value = v.all / 100; this.bus.engine.gain.value = mixK(v.engine); this.bus.tyres.gain.value = mixK(v.tyres); this.bus.wind.gain.value = mixK(v.wind); this.bus.rain.gain.value = mixK(v.rain); this.bus.ui.gain.value = 1; if (this.radio.el) this.radio.el.volume = clamp(mixK(v.music) * v.all / 100, 0, 1); }
  play(n, { gain = 1, rate = 1, pan = 0, bus = 'ui', delay = 0 } = {}) {
    if (!this.ready || !this.buf[n]) return; const c = this.ctx, s = c.createBufferSource(), g = c.createGain(); s.buffer = this.buf[n]; s.playbackRate.value = rate; g.gain.value = gain; s.connect(g); if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); p.connect(this.bus[bus]); } else g.connect(this.bus[bus]); s.start(c.currentTime + delay);
  }
  async engine(i) {
    if (!this.ready) { this.want = i; return; } if (this.carI === i) return; this.carI = i; const id = CARS[i].id, N = CARS[i].bank.length, names = BANKS.flatMap(b => Array.from({ length: N }, (_, k) => `${b}${k}_${id}`)), horn = `horn_${id}`;
    await Promise.all([...names, horn].map(n => this.load(n))); if (this.carI !== i) return;
    for (const l of [...(this.bank || []).flat(), this.hornLoop]) if (l) { l.g.gain.setTargetAtTime(0, this.ctx.currentTime, .05); l.s?.stop(this.ctx.currentTime + .4); }
    const keep = new Set([...names, horn]); for (const n in this.buf) if (/^(on|off|son|soff)\d_|^horn_/.test(n) && !keep.has(n)) delete this.buf[n];          // the last car's recordings make room
    this.bank = BANKS.map(b => Array.from({ length: N }, (_, k) => this.buf[`${b}${k}_${id}`] ? this.loop(`${b}${k}_${id}`, this.open) : null)); this.hornLoop = this.buf[horn] ? this.loop(horn, this.bus.ui) : null; this.boost = 0;
  }
  set(l, v, rate, dt) {
    if (!l) return; const t = this.ctx.currentTime;
    if (v < .0015) { if (l.s && (l.idle += dt) > .4) { l.s.stop(); l.s = null; } if (l.v) { l.v = 0; l.g.gain.setTargetAtTime(0, t, .012); } return; }
    l.idle = 0; if (!l.s) { const s = l.s = this.ctx.createBufferSource(); s.buffer = this.buf[l.n]; s.loop = true; s.playbackRate.value = clamp(rate, .4, 3); s.connect(l.g); s.start(0, Math.random() * s.buffer.duration); l.rate = rate; }
    if (Math.abs(v - l.v) > .0005) { l.v = v; l.g.gain.setTargetAtTime(v, t, .012); } if (Math.abs(rate - l.rate) > .0005) { l.rate = rate; l.s.playbackRate.setTargetAtTime(clamp(rate, .4, 3), t, .012); }
  }
  filter(f, hz) { if (Math.abs((f.now || 0) - hz) > 4) { f.now = hz; f.frequency.setTargetAtTime(hz, this.ctx.currentTime, .015); } }
  // s: rpm, throttle, kmh, sport, mode ('menu', 'drive', 'crashed'), crashTime, inCar, cockpit, screech, slipMs, loud, rumble, scrape, nitro, wet, rain (0..1 heard), horn
  // Gives back true when the exhaust pops.
  drive(s, dt) {
    if (!this.ready || !this.bank) return false; const car = CARS[this.carI], S = this.loops, T = performance.now() / 1000, menu = s.mode === 'menu', all = menu ? .6 : 1, inside = s.inCar, spd = Math.abs(s.kmh); let popped = false;
    const gas = s.throttle, want = Math.max(gas, this.blip > 0 ? .8 : 0); this.gas = ease(this.gas, want, dt, gas > this.gas ? lerp(9, 24, this.sportK) : lerp(6, 13, this.sportK)); this.blip = Math.max(0, this.blip - dt);
    this.bark = Math.max(ease(this.bark, 0, dt, 3.5), clamp((gas - this.was) / Math.max(dt, .004) * .02, 0, 1)); const rev = clamp((s.rpm - 900) / Math.max(car.redline - 900, 1), 0, 1), R = car.bank, N = R.length;
    // The two loops recorded nearest the revs, cross-faded and pitched only a little; foot down and foot off are different recordings.
    let lo = 0; while (lo < N - 2 && s.rpm > R[lo + 1]) lo++; const t = clamp((s.rpm - R[lo]) / Math.max(R[lo + 1] - R[lo], 1), 0, 1), down = clamp(.15 + .85 * this.gas, 0, 1) * HALF, onW = Math.sin(down), offW = Math.cos(down);
    const vol = (s.mode === 'crashed' ? (s.crashTime > 2 ? 0 : .5) : 1) * all * (inside ? 1.1 : 1) * (.62 + .30 * this.gas + .22 * rev + .22 * this.bark * (.4 + .6 * this.sportK)); this.sportK = ease(this.sportK, s.sport ? 1 : 0, dt, 6);
    const sport = this.sportK, stock = (1 - sport) * (car.everyday ? .30 : 1) * car.stock, o = clamp(.25 + .45 * this.gas + .4 * rev + .2 * this.bark, 0, 1); this.filter(this.open, Math.min(lerp(lerp(700, 4200, o * o), lerp(2600, 17000, o * o), sport), s.cockpit ? 3400 : 20000));
    const gain = [onW * .95 * sport, offW * .8 * sport, onW * .95 * stock, offW * .8 * stock]; for (let k = 0; k < N; k++) { const w = k === lo ? Math.cos(t * HALF) : k === lo + 1 ? Math.sin(t * HALF) : 0; for (let b = 0; b < 4; b++) this.set(this.bank[b][k], w * gain[b] * vol, s.rpm / R[k], dt); }
    // The turbo spools with load; lifting off at boost vents the valve.
    const spool = car.turbo ? this.gas * clamp((s.rpm - car.redline * .3) / (car.redline * .5), 0, 1) : 0; this.boost = ease(this.boost, spool, dt, spool > this.boost ? 2.5 : 6); this.set(S.turbo, this.boost ** 2 * .07 * (s.sport ? 1.6 : 1) * all * (car.everyday ? sport : 1), .8 + this.boost * .35, dt);
    if (this.was > .6 && gas < .2 && this.boost > .45 && car.blowoff) { this.play('blowoff', { gain: .55 * this.boost, rate: .95 + Math.random() * .13, bus: 'engine' }); this.boost *= .3; }
    if (s.sport && this.was > .55 && gas < .15 && s.rpm > car.redline * .45 && s.mode === 'drive') { this.play('pop', { gain: .45, rate: .9 + Math.random() * .2, bus: 'engine' }); popped = true; } this.was = gas;
    // Wind and road. In a quiet everyday car the wind IS the soundtrack: fuller, with slow gusts.
    this.filter(this.glass, s.cockpit ? 2600 : 20000); this.filter(this.rubber, s.cockpit ? 2600 : 20000); this.filter(this.gasGlass, s.cockpit ? 2600 : 20000); this.filter(this.roadGlass, s.cockpit ? 1500 : 20000);
    const quiet = 1 - .3 * sport, hush = car.everyday ? lerp(1.55, 1, sport) : 1, gust = 1 + .22 * perlin(T * .45) + .08 * perlin(T * 2.3 + 5), air = clamp(.04 * clamp(spd / 40, 0, 1) + (spd / 280) ** 1.6, 0, 1.15);
    this.set(S.wind, air * (inside ? .5 : .95) * quiet * all * hush * gust, (.62 + spd / 430) * (1 + .035 * perlin(T * .8 + 11)), dt); this.set(S.road, clamp(spd / 180, 0, 1) * (inside ? .26 : .38) * quiet * all, clamp(.75 + spd / 400, .6, 1.6) * (inside ? .92 : 1), dt);
    this.set(S.rumble, s.rumble * clamp(spd / 70, 0, 1) * .75 * all, clamp(.4 + spd / 220, .4, 1.8), dt); this.set(S.scrape, s.scrape * .7 * all, .8 + spd / 400, dt);
    // Tyres: the howl of rubber let go sideways, and the deep tearing roar under it.
    this.slid = ease(this.slid, s.slipMs, dt, 9); let q = clamp((s.screech - .12) / .68, 0, 1); q = q * q * (3 - 2 * q); const hard = clamp(this.slid / 16, 0, 1), move = !menu && s.rolling;
    this.set(S.screech, move ? q * (s.loud ? .30 + .28 * hard : .26) * (s.wet ? .45 : 1) * all * (inside ? .75 : 1) : 0, (.94 + .13 * hard) * (1 + .022 * perlin(T * 1.7)), dt); this.set(S.slide, move ? q * (.22 + .40 * hard) * all : 0, .92 + .16 * hard, dt);
    this.n2o = ease(this.n2o, s.nitro ? 1 : 0, dt, 6); this.set(S.nitro, this.n2o * .45, .9 + this.n2o * .2, dt);
    this.set(S.rain, s.wet ? (1 + .35 * gust - .35) * ((inside ? .8 : .62) + .16 * clamp(spd / 200, 0, 1)) * (s.under ? .25 : 1) : 0, 1, dt); this.set(this.hornLoop, s.horn ? .85 : 0, 1, dt); return popped;
  }
  silence() { for (const l of [...Object.values(this.loops), ...(this.bank || []).flat(), this.hornLoop]) if (l && this.ctx) { l.v = 0; l.g.gain.setTargetAtTime(0, this.ctx.currentTime, .03); } }

  // Your own music: files you choose on this computer. They are never uploaded.
  addSongs(files) { for (const f of files) if (/^audio\//.test(f.type) || /\.(mp3|m4a|ogg|wav|flac|aac|opus)$/i.test(f.name)) this.radio.songs.push({ name: f.name.replace(/\.[^.]+$/, ''), url: URL.createObjectURL(f) }); return this.radio.songs.length; }
  song(step = 0) { const r = this.radio; if (!r.songs.length) return null; if (!r.el) { r.el = new Audio(); r.el.addEventListener('ended', () => this.song(1)); r.el.addEventListener('error', () => { if (r.songs.length > 1) this.song(1); }); } r.i = (r.i + step + r.songs.length) % r.songs.length; r.el.src = r.songs[r.i].url; r.on = true; this.volumes(); r.el.play().catch(() => { r.on = false; }); return r.songs[r.i].name; }
  toggleRadio() { const r = this.radio; if (!r.songs.length) return null; if (!r.el) return this.song(0); r.on = !r.on; if (r.on) r.el.play().catch(() => {}); else r.el.pause(); return r.songs[r.i].name; }
}
