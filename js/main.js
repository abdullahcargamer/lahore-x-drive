import { seen } from './load.js';
// Lahore x Drive for the web. This file joins the parts: driving rules, picture, sound, screens.
import { Vector3 } from 'three';
import { CARS } from './cars-data.js';
import { Vehicle, unwind } from './vehicle.js';
import { Traffic, PAINTS, ODDS } from './traffic.js';
import { Oncoming } from './oncoming.js';
import { Run, MODES, HOME } from './run.js';
import { PERIOD, WALL, height, pitch, bump, rough, inUnderpass, nextFeature } from './road.js';
import { zoneAt, ZONES } from './layout.js';
import { clamp, lerp, ease } from './drivetrain.js';
import { Picture } from './render.js';
import { World } from './world.js';
import { Cars } from './cars.js';
import { Effects } from './fx.js';
import { Eye, CAMS, SHOTS } from './camera.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { Hud, units } from './hud.js';
import { Menu, Pause } from './menu.js';
import { Net, RACE_GOAL, BATTLE_S } from './net.js';
import { U, TIMES } from './look.js';
import { drawPlate } from './plate.js';
import { rimFaces } from './carfile.js';
import { save, store, flush, paintOf, setupOf, upOf, hsv, linear, money } from './save.js';

// What rivals wear, and the colour of a rim too fast to see.
const RIMS = [[.42, .25, .06, 2], [.55, .56, .58, 2], [.02, .02, .022, 1], [.6, .6, .6, 1], [.3, .2, .1, 2]], LOUD = [[.55, .02, .02, 1], [.02, .10, .45, 1], [.70, .24, .01, 1], [.012, .012, .014, 2], [.62, .62, .62, 2], [.16, .015, .26, 1], [.55, .45, .02, 0]], OWN = [.42, .43, .45], STOCK = [.20, .205, .21];
const $ = s => document.querySelector(s), RAD = Math.PI / 180, touch = matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
const lin = c => [...linear(hsv(c[0], c[1], c[2])), c[3] ?? 0];

class Game {
  constructor() {
    this.pic = new Picture($('#view')); this.world = new World(this.pic.scene); this.cars = new Cars(this.pic.scene); this.fx = new Effects(this.pic.scene); this.eye = new Eye(this.pic.camera); this.sound = new Sound(); this.net = new Net((w, m) => this.friend(w, m));
    this.v = new Vehicle(CARS[save.car]); this.traffic = new Traffic(CARS); this.run = new Run(this.v, this.traffic); this.far = new Oncoming(this.traffic.mix);
    this.input = new Input((k, rep, e) => this.tap(k, rep, e)); this.hud = new Hud($('#hud')); this.pauseList = new Pause($('#hud'), this); this.menu = new Menu($('#menu'), this);
    this.mode = 'menu'; this.paused = false; this.time = 0; this.cam = save.camera; this.lamps = 0; this.sig = 0; this.sigT = 0; this.spin = 0; this.gearWas = 1; this.blipT = 0; this.hornT = 0; this.scrape = 0; this.mouse = { x: 0, y: 0 }; this.reel = { on: false, slow: false }; this.photo = false; this.look = {}; this.focus = new Vector3(); this.speedK = 1; this.rimPics = {}; this.ready = false; this.stats = { list: new Float32Array(2400), n: 0 };
  }

  async load() {
    const bar = $('#load b'), say = $('#load p'), mb = n => (n / 1e6).toFixed(0); let far = 0; const p = v => { far = Math.max(far, v); const net = seen.all ? seen.got / seen.all : 0; bar.style.width = `${Math.round(100 * (.8 * net + .2 * far))}%`; if (say) say.textContent = net < 1 ? `Loading Canal Road: ${mb(seen.got)} of ${mb(seen.all)} MB` : 'Starting the engine'; }; seen.show = () => p(0); const rest = () => new Promise(r => setTimeout(r, 0)), beat = this.screenBeat();
    await this.world.load(this.pic.gl, v => p(v * .6)); let t = performance.now(); for await (const v of this.cars.build()) if (performance.now() - t > 30) { p(.6 + v * .25); await rest(); t = performance.now(); }
    this.pic.guard.beat = await beat; this.refresh(); await this.cars.playerReady; this.resize(); addEventListener('resize', () => this.resize()); this.toMenu(true); p(.9); await rest();
    this.frame(1 / 60); this.warm(); seen.show = null; p(1); this.ready = true; this.pic.guard.tight = this.pic.guard.roof = clamp(save.gfx.tight || 1, .5, 1); this.calibrate(); $('#load').style.opacity = 0; setTimeout(() => $('#load').remove(), 600);
    this.listen(); this.last = performance.now(); requestAnimationFrame(t => this.loop(t));
  }
  // How often this screen shows a new picture.
  screenBeat() { return new Promise(r => { const l = []; let a = 0; const end = () => { l.sort((x, y) => x - y); r(l.length > 8 ? clamp(l[l.length >> 1], 4, 17) : 1000 / 60); }, stop = setTimeout(end, 900), f = t => { if (a) l.push(t - a); a = t; if (l.length < 40) requestAnimationFrame(f); else { clearTimeout(stop); end(); } }; requestAnimationFrame(f); }); }
  // Draws every kind of thing once while the loading screen is up, so nothing has to be prepared in the middle of a drive.
  warm() { const all = []; this.pic.scene.traverse(o => { if ((o.isMesh || o.isPoints || o.isLineSegments) && !o.visible) { all.push(o); o.visible = true; } }); const sun = this.pic.sun, was = sun.castShadow; for (const on of [!was, was]) { sun.castShadow = on; this.pic.gl.compile(this.pic.scene, this.pic.camera); this.pic.render(0, this.focus); } for (const o of all) o.visible = false; }

  resize() { this.pic.resize(innerWidth, innerHeight); this.hud.gk = ''; if (touch) this.buttons(); }

  // Reads the save into the car, the picture and the sound. Cheap when nothing changed.
  refresh() {
    const i = save.car, s = setupOf(i), rim = save.rim[CARS[i].id]; this.v.fit(CARS[i], { up: upOf(i), ride: s.ride, sport: s.sport, tcsOff: s.tcsOff && CARS[i].layout === 1 });
    this.look = { paint: lin(paintOf(i)), rim: rim ? lin(rim).slice(0, 3) : [-1, 0, 0], rimFinish: rim?.[3] || 0, tint: [0, .35, .7, 1][s.tint], plate: save.plate.style < 6, underglow: save.glow.on ? linear(hsv(...save.glow.hsv)) : null }; this.ride = s.ride / 100;
    this.cars.setPlayer(i, save.wheel[CARS[i].id] ?? -1); this.dims = { ...this.cars.playerBody.dims, eye: this.cars.playerBody.eye }; this.frameOf = { L: this.dims.L, wheels: this.cars.playerBody.hub.map(h => [-h.z, h.x]), clearance: .12 };
    const pk = save.plate.style + save.plate.text; if (pk !== this.plateKey) { this.plateKey = pk; if (save.plate.style < 6) { drawPlate(this.cars.plateCanvas, save.plate.style, save.plate.text); this.cars.plateTex.needsUpdate = true; } }
    if (this.mode === 'menu') { if (this.shownTime !== save.time) this.setTime(save.time); if (this.shownTraffic !== save.traffic) { this.shownTraffic = save.traffic; this.traffic.level = save.traffic; this.traffic.reset(this.v.x); } if (this.net.role === 'host') Object.assign(this.net.room, { time: save.time, traffic: save.traffic }); }
    const g = save.gfx, key = g.mix.join() + g.auto; if (key !== this.gfxKey) { this.gfxKey = key; this.world.view = g.mix[4]; this.fx.level = g.mix[5]; this.pic.setQuality(g.mix); this.pic.guard.on = g.auto; if (this.ready) { clearTimeout(this.calT); this.calT = setTimeout(() => this.calibrate(), 350); } }
    this.sound.engine(i); this.sound.volumes(); this.hud.show(this.hud.fps, !!save.tips);
  }
  setTime(i) { this.shownTime = i; this.pic.setTime(i); this.lamps = TIMES[i].night > .5 ? 1 : 0; this.pic.apply(); this.far.reset(this.v.x); if (this.ready) { clearTimeout(this.calT); this.calT = setTimeout(() => this.calibrate(), 250); } }

  // A speed test of half a second or so: finds the best picture this computer can draw with time to spare.
  calibrate() {
    const P = this.pic, G = P.guard; if (!save.gfx.auto || !this.ready) return; if (this.mode !== 'menu' && !this.paused) { this.calLater = true; return; } this.calLater = false; if (G.strong) { if (G.scale > .98) G.cut = G.base = 0; G.late = G.calm = 0; this.applyCut(); return; } const gl = P.gl.getContext(), px = new Uint8Array(4), fast = Math.min(G.beat, G.target) * .72, safe = 9.4 * .70, tr = []; let goal = fast; this.measuring = true;
    const cost = s => { G.scale = s; const go = n => { const t = performance.now(); for (let i = 0; i < n; i++) P.render(0, this.focus); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - t) / n; }; go(1); return Math.min(go(3), go(3)); };
    for (const g of fast < safe ? [fast, safe] : [safe]) { goal = g * G.tight; const last = g === safe; let done = false; tr.push('/');
    for (let cut = 0; cut <= 5; cut++) { G.cut = cut; this.applyCut(); const a = cost(1); tr.push(a); if (a <= goal) { G.scale = 1; done = true; break; } const b = cost(.5), k = Math.max((a - b) / .75, .01), s = Math.sqrt(Math.max(.01, (goal - (a - k)) / k)); if (s >= .72 || (last && cut === 5)) { G.scale = clamp(s, G.floor, 1); done = true; break; } if (!last && cut === 3) break; }
    if (done) break; }
    this.cars.measuring = this.measuring = false; this.cars.choose(this.mode === 'menu' || this.photo); G.goal = goal / G.tight;
    G.base = G.cut; G.ms = 0; G.late = 0; G.calm = 0; G.wait = 60; G.changed = false; this.calibration = { goal: +goal.toFixed(1), tried: tr.map(v => v === '/' ? v : +v.toFixed(1)), cut: G.cut, scale: +G.scale.toFixed(2) }; this.last = performance.now();
  }
  applyCut() { const G = this.pic.guard; G.changed = false; this.pic.apply(); this.pic.resize(innerWidth, innerHeight); this.world.trim = [0, 0, 1, 1, 2, 3][G.cut]; this.cars.crude = [1, 1, 1.2, 1.5, 2, 2.6][G.cut]; this.cars.simple = G.cut > 3; this.cars.measuring = this.measuring; if (this.measuring) this.cars.choose(false); this.world.update(this.v.x, this.traffic.rings, this.eye, true); }
  chip() { const g = this.pic.gl.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'), n = e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL).replace(/^ANGLE \(|, D3D.*|Direct3D.*$|\)$/g, '') : 'unknown', c = this.calibration; return `Graphics chip in use: ${n}. Screen: ${Math.round(1000 / this.pic.guard.beat)} pictures a second.${c ? ` Now drawing at ${Math.round(this.pic.guard.scale * save.gfx.mix[0])}% sharpness.` : ''}${/Intel/.test(n) ? ' This is the small built-in chip. If this computer also has an NVIDIA or AMD chip, open Windows Settings, System, Display, Graphics, add your browser and choose High performance.' : ''}`; }

  listen() {
    const wake = () => this.sound.wake(); addEventListener('pointerdown', wake); addEventListener('keydown', wake); addEventListener('pointermove', e => { this.mouse.x = e.clientX / innerWidth * 2 - 1; this.mouse.y = e.clientY / innerHeight * 2 - 1; if (this.photo && e.buttons) { const o = this.eye.orbit; o.a += e.movementX * .006; o.h = clamp(o.h - e.movementY * .004, -12 * RAD, 60 * RAD); } });
    addEventListener('wheel', e => { const k = Math.exp(e.deltaY * .001); if (this.photo) this.eye.orbit.d = clamp(this.eye.orbit.d * k, 2.5, 24); else if (this.reel.on) this.eye.zoomBy = clamp(this.eye.zoomBy * k, .4, 1.8); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (this.mode === 'drive' && !this.net.live && this.run.state === 'racing' && !this.test) this.pause(true); this.sound.silence(); flush(); } this.last = performance.now(); });
    $('#view').addEventListener('webglcontextlost', e => { e.preventDefault(); flush(); }); $('#view').addEventListener('webglcontextrestored', () => location.reload());
  }

  // ---------------------------------------------------------------- pages
  toMenu(first) {
    if (!first && save.gfx.auto) { save.gfx.tight = +this.pic.guard.tight.toFixed(3); store(); }
    this.mode = 'menu'; this.pause(false); this.photo = false; this.reel.on = false; this.hud.clear(); this.hud.root.classList.add('off'); { const x = this.v.x; this.v.reset(0, first || !(Math.abs(x - HOME) <= 3000) ? HOME : x, 0); } this.blipT = 0; this.traffic.racers.length = 0; this.shownTraffic = -1; this.shownTime = -1; this.fx.clear(); this.eye.reset(); this.eye.g = {}; this.refresh(); this.menu.open(true); this.run.state = 'menu'; this.sig = 0; if (!first) this.sound.play('whoosh', { gain: .3 });
    this.showTouch(false);
  }
  // rolling: straight back in at speed after a wreck, without a countdown.
  start(fromHost, rolling = false) {
    if (this.cars.busy && this.mode === 'menu' && !fromHost) { this.cars.playerReady.then(() => { if (this.mode === 'menu') this.start(); }); return; }      // the chosen car is still on its way
    const n = this.net; if (n.live && n.role === 'join' && !fromHost) { this.menu.msg = ''; this.hud.banner('THE HOST STARTS THE DRIVE'); return; }
    const time = fromHost ? n.room.time : save.time, level = fromHost ? n.room.traffic : save.traffic; if (n.live && n.role === 'host') { Object.assign(n.room, { time, traffic: level, go: n.room.go + 1 }); n.lookAt = 0; }
    if (this.shownTime !== time) this.setTime(time); this.mode = 'drive'; this.pause(false); this.photo = false; this.menu.open(false); this.hud.clear(); this.hud.root.classList.remove('off'); this.fx.clear(); this.eye.reset(); this.traffic.level = level; this.refresh();
    const m = n.live ? 'endless' : MODES[save.mode].id; this.hud.oldBest = save.best[m] || 0; this.run.start(m, save.car, { rolling, home: n.live }); if (n.live) { this.v.y = n.role === 'host' ? -1.85 : 1.85; n.clock = 0; n.result = 0; n.fin = 0; this.run.missions = []; }
    if (this.traffic.racers.length) this.cars.setRivals(this.traffic.racers); this.far.reset(this.v.x); this.gearWas = this.v.box.gear; this.cruise = 0; this.sig = 0; this.zone = -1; this.cam = save.camera; this.reel.on = this.cam === 6; this.lamps = TIMES[time].night > .5 ? 1 : 0; this.strobes = save.glow.strobes; this.v.sport = setupOf(save.car).sport; this.sound.engine(save.car); if (!rolling) this.sound.play('start', { gain: .8 }); this.showTouch(touch); if (document.activeElement) document.activeElement.blur(); this.speedK = 1; this.stats.n = 0; store();
    if (!this.toldPower) navigator.getBattery?.().then(b => { if (!b.charging && !this.toldPower) { this.toldPower = true; this.hud.banner('PLUG IN THE CHARGER FOR THE BEST PICTURE'); } }).catch(() => {});
  }
  pause(on) { if (on && (this.mode !== 'drive' || this.run.state === 'menu')) return; this.paused = on && !this.net.live; this.pauseOpen = on; this.pauseList.open(on); if (on) { if (this.paused) this.sound.silence(); } else { if (this.calLater) this.calibrate(); this.last = performance.now(); } }

  tap(k, rep, e) {
    if (!k) return; const menu = this.mode === 'menu', R = this.run, v = this.v;
    if (menu) { if (k === 'back' || k === 'pause') { if (this.menu.page) this.menu.go(0); } else this.menu.tap(k); return; }
    if (this.pauseOpen) { if (k === 'pause' || k === 'back') this.pause(false); else if (k === 'menu') this.toMenu(); else this.pauseList.tap(k); return; } if (rep) return;
    if (k === 'enter' || k === 'padA') { const n = this.net, S = this.sound; if (n.live) { if (n.result && n.role === 'host') { S.play('uiconfirm', { gain: .8 }); this.start(); return; } } else if (R.state === 'crashed') { if (R.crashTime > .6) { S.play('uiconfirm', { gain: .6 }); this.again(); } return; } else if (R.place && R.raceOver > 1) { S.play('uiconfirm', { gain: .8 }); return this.start(); } }
    if (R.state === 'crashed' && !this.net.live && (k === 'pause' || k === 'back') && !this.photo) return this.toMenu(); if (this.photo && ['pause', 'photo', 'back'].includes(k)) { this.photo = false; this.hud.root.classList.toggle('off', !!this.hidden); this.last = performance.now(); return; }
    switch (k) {
      case 'pause': return this.pause(true); case 'menu': return this.toMenu();
      case 'camera': this.cam = (this.cam + 1) % 7; this.reel.on = this.cam === 6; this.eye.pick(-1); this.sound.play('uiclick', { gain: .35 }); this.hud.camera(CAMS[this.cam]); break;
      case 'reel': this.reelAt = performance.now(); break; case 'reelUp': if (this.reelAt) { this.reel.on = !this.reel.on; this.cam = this.reel.on ? 6 : save.camera === 6 ? 1 : save.camera; this.eye.pick(-1); this.reelAt = 0; if (!this.reel.on) { this.reel.slow = this.eye.tall = this.reel.blur = false; this.hud.root.classList.toggle('off', !!this.hidden); document.getElementById('tall')?.remove(); } else this.hud.root.classList.add('off'); } break;
      case 'slowmo': if (this.reel.on && !this.net.live) this.reel.slow = !this.reel.slow; break; case 'blur': if (this.reel.on) this.reel.blur = !this.reel.blur; break; case 'tall': if (this.reel.on) { const t = document.getElementById('tall'); this.eye.tall = !t; if (t) t.remove(); else { const d = document.createElement('div'); d.id = 'tall'; d.className = 'keep'; d.innerHTML = '<i></i><i></i>'; this.hud.root.append(d); } } break;
      case 'photo': if (!this.net.live) { this.photo = true; this.hud.root.classList.add('off'); this.eye.orbit = { a: 35 * RAD, h: 6 * RAD, d: Math.max(this.dims.L * 1.35, 5.2), fov: 40 }; } break;
      case 'hud': this.hidden = !this.hidden; this.hud.root.classList.toggle('off', this.hidden); break; case 'lights': this.lamps = (this.lamps + 1) % 3; this.sound.play('tick', { gain: .6, rate: .8 }); break;
      case 'left': this.signal(-1); break; case 'right': this.signal(1); break; case 'hazard': this.signal(2); break; case 'cruise': this.cruise = this.cruise ? 0 : v.kmh > 25 ? v.kmh : 0; this.sound.play('uiclick', { gain: .35 }); break;
      case 'sport': v.sport = !v.sport; save.setup[CARS[save.car].id] = { ...setupOf(save.car), sport: v.sport }; { const up = v.car; v.fit(up, { up: v.up, ride: v.ride, sport: v.sport, tcsOff: v.tcsOff }); } store(); this.sound.play('uiconfirm', { gain: .5, rate: v.sport ? 1.25 : .85 }); if (v.sport) { this.sound.blip = .3; this.sound.play('pop', { gain: .6 }); this.popT = .2; } this.hud.banner(v.sport ? 'SPORT' : 'COMFORT'); break;
      case 'traction': if (v.canDrift) { v.tcsOff = !v.tcsOff; save.setup[CARS[save.car].id] = { ...setupOf(save.car), tcsOff: v.tcsOff }; store(); this.hud.banner(v.tcsOff ? 'TRACTION OFF   DRIFT IT' : 'TRACTION ON'); } else this.hud.banner('REAR-WHEEL-DRIVE CARS ONLY'); break;
      case 'strobes': if (save.glow.strobes) this.strobes = !this.strobes; else this.hud.banner('FIT STROBES ON THE LIGHTS PAGE'); break; case 'jump': this.jump(); break;
      case 'radio': { const n = this.sound.toggleRadio(); if (n) this.hud.songCard(this.sound.radio.on ? n : 'OFF'); else this.hud.banner('ADD YOUR SONGS ON THE SETTINGS PAGE'); break; } case 'song+': case 'song-': { const n = this.sound.song(k === 'song+' ? 1 : -1); if (n) this.hud.songCard(n); break; }
      case 'loud+': case 'loud-': save.sound.music = clamp(save.sound.music + (k === 'loud+' ? 10 : -10), 0, 100); this.sound.volumes(); this.hud.banner(`MUSIC ${save.sound.music}%`); store(); break;
      default: if (/^shot/.test(k) && this.reel.on) { this.eye.pick(+k.slice(4) - 1); }
    }
  }
  signal(s) { this.sig = this.sig === s ? 0 : s; this.sigT = 0; this.sigX = 0; }
  // Enter after a wreck. A race goes on where it was; everything else starts again, rolling at 120 km/h.
  again() { const R = this.run; this.cruise = 0; this.sig = 0; if (R.mode === 'race' && this.traffic.racers.length && !R.place) { R.rejoin(); this.events(); R.events.length = 0; } else if (R.mode === 'race') this.start(); else this.start(false, true); }
  pickSongs() { const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'audio/*', multiple: true }); i.onchange = () => { this.sound.wake(); this.sound.addSongs(i.files); if (this.mode === 'menu') this.menu.draw(); }; i.click(); }

  // ---------------------------------------------------------------- the friend
  friend(what, m) {
    const n = this.net; if (what === 'look') this.cars.setGuest(n.look.car, n.look.wheel); else if (what === 'room') { if (n.room.go !== n.seenGo) { const first = !n.seenGo && this.mode !== 'menu'; n.seenGo = n.room.go; if (!first) this.start(true); } } else if (what === 'join') { this.hud.banner('FRIEND CONNECTED'); if (this.mode === 'menu') this.menu.draw(); } else if (what === 'lost' || what === 'off') { this.cars.setGuest(null); if (what === 'lost' && this.mode === 'drive') this.hud.banner('YOUR FRIEND LEFT'); if (this.mode === 'menu') this.menu.draw(); }
    else if (what === 'event') { const T = this.traffic, c = T.pool[m.s]; if (n.role === 'host' && c?.active && c.gen % 1000 === m.g) { if (m.w === 'wreck') T.wreck(c, clamp(+m.a || 0, 0, 400), m.b > 0 ? 1 : -1); else if (m.w === 'nudge') T.nudge(c, m.a > 0 ? 1 : -1, clamp(+m.b || 0, 0, 5)); else if (m.w === 'bump') T.bump(c, clamp(+m.a || 0, -60, 120)); } }
  }
  // A guest's touch on a traffic car is told to the host, whose traffic is the real one.
  tell() { const T = this.traffic, n = this.net, g = () => n.live && n.role === 'join'; for (const w of ['wreck', 'nudge', 'bump']) { const f = Traffic.prototype[w]; T[w] = (c, a, b) => { if (g()) n.send({ k: 'e', w, s: c.slot, g: c.netGen, a, b }); f.call(T, c, a, b); }; } const st = Traffic.prototype.step; T.step = (dt, p) => { if (g() && this.mode === 'drive') { Object.assign(T.player, p); T.events.length = 0; n.takeTraffic(T, dt); } else st.call(T, dt, p); }; }
  jump() { const n = this.net, v = this.v; if (!n.live || !n.them || n.room.game === 1 || Math.abs(n.gap(v.x)) < 120) return; let x = n.them.x - 14; for (let i = 0; i < 20; i++, x -= 6) for (const l of [1, 2, 0, 3]) if (this.run.roomAt(l, x)) { const keep = v.nitro; v.reset(Math.max(60, n.them.kmh), x, (l - 1.5) * 3.7); v.nitro = keep; this.run.ghost = 2; this.eye.reset(); this.fx.clear(); return; } }
  friendRules(dt) {
    const n = this.net, R = this.run, v = this.v; if (!n.live) return; if (R.state !== 'countdown') n.clock += dt; const g = n.room.game, t = n.them; if (R.state === 'crashed' && R.crashTime > 2.6) R.rejoin();
    if (g === 1 && !n.fin && R.km >= RACE_GOAL) n.fin = n.clock; if (g === 2 && !n.fin && n.clock >= BATTLE_S) { n.fin = n.clock; n.score = Math.floor(R.score); }
    if (!n.result && g && t) { let r = 0; if (g === 1 && (n.fin || t.fin)) r = !t.fin ? 1 : !n.fin ? 2 : n.fin < t.fin ? 1 : n.fin > t.fin ? 2 : 4; if (g === 2 && n.fin) r = t.fin ? (n.score > t.score ? 1 : n.score < t.score ? 2 : 4) : 0; if (r) { n.result = r; this.hud.banner(r === 1 ? 'YOU WIN' : r === 2 ? `${n.look?.name || 'FRIEND'} WINS` : 'DEAD HEAT'); this.sound.play(r === 1 ? 'uiconfirm' : 'whoosh', { gain: .6 }); if (n.role === 'host') setTimeout(() => this.mode === 'drive' && n.result && this.hud.banner('ENTER   ANOTHER ROUND'), 2600); } }
    if (t && R.state === 'racing' && R.ghost <= 0) { const gc = CARS[n.look?.car ?? 0], dx = v.x - t.x, dy = v.y - t.y, lx = v.halfL + gc.length * .48, ly = v.halfW + gc.width * .45; if (Math.abs(dx) < lx && Math.abs(dy) < ly) { if (lx - Math.abs(dx) < 1.2 && Math.abs(dy) < ly * .7) { v.x += Math.sign(dx) * (lx - Math.abs(dx)); v.vx = lerp(v.vx, t.kmh / 3.6, .5); } else { v.y += Math.sign(dy || 1) * (ly - Math.abs(dy)) * .6; v.vy = Math.sign(dy || 1) * .8; } if (!this.friendHit) { this.sound.play('crash', { gain: .22, rate: 1.4 }); this.eye.bump(.3); } this.friendHit = .4; } } this.friendHit = Math.max(0, (this.friendHit || 0) - dt);
  }

  // ---------------------------------------------------------------- what the rules reported
  events() {
    const v = this.v, S = this.sound, H = this.hud, R = this.run;
    for (const e of R.events) switch (e.type) {
      case 'beep': H.count(e.n); S.play('beep', { gain: .7 }); break; case 'go': H.count('GO!'); S.play('go', { gain: .8 }); break; case 'banner': H.banner(e.text); break;
      case 'near': H.near(e); this.eye.near = 1; this.eye.bump(.05 + .05 * e.tier); if (e.honk) S.play('traffichorn', { gain: .2 + .3 * e.close, rate: .85 + Math.random() * .3 }); break;
      case 'hype': H.hype(e.text); S.play('uiconfirm', { gain: .7, rate: 1 + e.level * .08 }); break; case 'bank': H.pop(`BANKED  +${money(e.points)}`, '#ffc76f'); S.play('uiconfirm', { gain: .8, rate: 1.35 }); break; case 'lost': H.pop(`LOST  ${money(e.points)}`, '#ff7b6c'); break;
      case 'drift': H.pop(`DRIFT  +${money(e.points)}`, '#ffc76f'); break; case 'driftLost': H.pop('DRIFT LOST', '#ff685a'); break; case 'flick': H.pop('FLICK  +0.5', '#ffc93d'); break; case 'ring': H.pop(`BOOST RING  +${money(e.points)}`, '#a8f3ff', 31); S.play('uiconfirm', { gain: .8, rate: 1.5 }); S.play('whoosh', { gain: .5, rate: 1.3, bus: 'wind' }); break;
      case 'trap': H.trap(e); this.flashT = .16; S.play('beep', { gain: .7, rate: 1.7 }); break; case 'checkpoint': S.play('go', { gain: .6, rate: 1.1 }); break; case 'mission': S.play('uiconfirm', { gain: .9, rate: .9 }); S.play('uiconfirm', { gain: .6, rate: 1.35 }); break; case 'tick': S.play('beep', { gain: .5, rate: 1.3 }); break; case 'position': S.play('uiclick', { gain: .4, rate: e.up ? 1.5 : .7 }); break; case 'horn': S.play('traffichorn', { gain: clamp(12 / Math.max(6, Math.hypot(e.x - v.x, e.y - v.y)), 0, 1) * .45, rate: e.pitch, pan: clamp((e.y - v.y) / 6, -1, 1), bus: 'rain' }); break;
      case 'scrape': this.scrape = .25; this.fx.burst(e.x, e.y, v.z + .6, -1, e.side * .4, .35, 4, Math.max(Math.abs(e.close) / 3.6 * .5, 3.5), v.vx, v.vy); if (e.first) { this.eye.bump(clamp(.12 + e.lat / 15, .12, .4)); S.play('crash', { gain: clamp(.18 + e.lat / 15, .18, .55), rate: 1.25 + Math.random() * .25 }); } break;
      case 'bump': { const out = R.state === 'crashed'; S.play('crash', out ? { gain: clamp(.25 + e.hit / 100, .25, .8), rate: 1.1 } : { gain: clamp(.2 + e.hit / 130, .2, .7), rate: 1.2 }); this.fx.burst(e.x, e.y, v.z + .6, -1, e.side * (out ? 1 : .3), .5, out ? 24 : 6 + Math.round(e.hit / 6), out ? 7 : 5, v.vx, v.vy); this.eye.bump(out ? .3 : .15 + e.hit / 200); } break;
      case 'wall': { const w = Math.sign(e.side || v.y), out = R.state === 'crashed'; this.fx.burst(v.x + (out ? 0 : Math.random() * 3 - 1.5), w * (WALL - .05), v.z + .5, -1, -w * (out ? .4 : .3), out ? .4 : .3, out ? 18 : e.into > 3 ? 14 : 3, out ? 8 : Math.max(v.vx * .25, 4), v.vx, v.vy); this.scrape = .18; if (R.state === 'crashed') { this.eye.bump(.25); S.play('crash', { gain: clamp(e.into / 12, .15, .6), rate: 1.25 }); } else { if (e.into > 1.5) this.eye.bump(.15 + (e.loss || 0)); if (e.into > 3) S.play('crash', { gain: clamp(e.into / 25, .15, .5), rate: 1.3 }); } } break;
      case 'wreck': S.play('crash', { gain: 1, rate: .92 + Math.random() * .13 }); this.eye.bump(.6); this.fx.burst(e.x, e.y, v.z + .6, -1, e.side, .6, 60, Math.max(e.closing / 3.6 * .6, 7), v.vx, v.vy); this.cruise = 0; break;
      case 'rejoin': this.eye.reset(); this.sig = 0; break; case 'timeUp': S.play('go', { gain: .8, rate: .7 }); break; case 'finish': S.play('go', { gain: .8, rate: e.place === 1 ? 1.2 : .8 }); if (e.place === 1) S.play('uiconfirm', { gain: .9, rate: 1.4 }); break;
      case 'banked': save.cash += e.cash; save.earned += e.score; save.best[e.mode] = Math.max(save.best[e.mode] || 0, e.score); store(); break;
    }
  }

  // ---------------------------------------------------------------- one moment of the game
  step(dt, inp) {
    const v = this.v, R = this.run, x0 = v.x, menu = this.mode === 'menu';
    if (menu) { this.traffic.step(dt, { x: v.x, y: v.y, vy: 0, kmh: 0, halfL: v.halfL, halfW: v.halfW, racing: false, menu: true }); this.blipT += dt; const b = this.blipT > 2 && this.blipT % 6 < .35; v.box.rpm = ease(v.box.rpm, b ? 5100 : 900, dt, b ? 9 : 4); this.menuGas = b ? 1 : 0; this.far.step(dt, v.x); this.settle(dt, false, false); return; }
    if (this.cruise) { if (inp.brake > .05 || R.state !== 'racing') this.cruise = 0; else inp.throttle = Math.max(inp.throttle, clamp(.35 + (this.cruise - v.kmh) * .12, 0, 1)); }
    R.step(dt, inp); if (this.net.live) { R.slow = 1; this.friendRules(dt); } this.events(); this.far.step(dt * R.slow, v.x);
    const d = dt * R.slow; this.settle(d, R.state !== 'crashed', R.state === 'crashed', inp.handbrake); this.shifted(); this.passBy(); if (v.burnout) this.eye.bump(.05); if (v.strip && R.state === 'racing') this.eye.bump(.06);
    const s = Math.abs(this.sig) === 1; if (this.sig) { const was = this.sigT % .66 < .36; this.sigT += d; if ((this.sigT % .66 < .36) !== was) this.sound.play('tick', { gain: was ? .3 : .45, rate: was ? .82 : 1 }); if (s) { this.sigX += (v.y - (this.ly ?? v.y)) * this.sig; if (this.sigX > 3 && Math.abs(v.steerIn) < .12) this.sig = 0; } } this.ly = v.y;
    this.fx.car({ x: v.x, y: v.y, yaw: v.yaw, vx: v.vx, vy: v.vy, slip: 0, dims: this.dims, own: true }, d); this.fx.tyres({ v, dims: this.dims, crashed: R.state === 'crashed', hit: R.timeUp ? 0 : R.crashImpact, t: R.crashTime }, d);
    if (U.uWet.value > .5) for (const c of this.traffic.active) if (Math.abs(c.x - v.x) < 90 && c.kmh > 50 && Math.random() < d * 9) this.fx.puff(c.x - c.halfL, c.y + (Math.random() - .5) * 1.4, c.z + .25, { vx: c.kmh / 3.6 * .55, vz: .8, size: .5, grow: 2.4, alpha: .09, life: .8, shade: .95 });
    if (this.scrape > 0) { this.scrape -= dt; }
    const z = zoneAt(v.x); if (z !== this.zone && R.state === 'racing') { this.zone = z; this.hud.area(ZONES[z]); }
    this.result();
  }
  settle(dt, driving, crashed, hb = false) { if (this.frameOf) this.v.settle(Math.min(dt, .064), this.frameOf, driving, crashed, hb); }
  // The gearbox is heard: a thump up, a softer one down; in Sport the exhaust answers.
  shifted() {
    const v = this.v, g = v.box.gear, was = this.gearWas, S = this.sound; if (g === was) return; this.gearWas = g; if (this.run.state !== 'racing' || v.car.cvt || g < 1 || was < 1 || v.burnout) return;
    if (g > was) { S.play('shift', { gain: .3 }); if (v.sport && v.throttle > .7) { S.play('pop', { gain: .5, rate: .85 + Math.random() * .2, bus: 'engine' }); this.popT = .12; } else if (v.car.blowoff && v.throttle > .7) this.popT = .14; } else { S.play('shift', { gain: .2, rate: .9 }); if (v.sport) S.blip = .16; }
  }
  // Everything you pass punches a hole in the air: heard on its own side, harder the closer and the faster.
  passBy() {
    const v = this.v, heard = this.heard ||= new Set(); if (this.run.state === 'countdown') return;
    for (const c of this.traffic.active) {
      const dx = c.x - v.x, dy = c.y - v.y, key = c.slot * 1e6 + (c.gen % 1e6); if (Math.abs(dx) > 16) { heard.delete(key); continue; } const closing = Math.abs(v.kmh - c.kmh); if (closing < 28 || Math.abs(dy) > 6.4 || heard.has(key) || Math.abs(dx) > closing / 3.6 * .10 + 1.2) continue; heard.add(key); if (heard.size > 200) heard.clear();
      const near = 1 - clamp(Math.max(0, Math.abs(dy) - v.halfW - c.halfW) / 4.3, 0, 1), fast = clamp((closing - 20) / 110, 0, 1), big = c.halfL > 2.85 ? 1.35 : 1; this.sound.play('passby', { gain: Math.min((.35 + 1.15 * near * near) * (.35 + .9 * fast) * big * (this.cam > 2 && !this.reel.on ? .7 : 1), 1.6), rate: clamp((.78 + closing / 420) / Math.sqrt(big), .7, 1.45), pan: Math.sign(dy) * .75, bus: 'wind' });
    }
  }
  // The board after a wreck, after the clock ran out and after the line.
  result() {
    const R = this.run, H = this.hud, open = document.getElementById('end'); if (this.net.live) return;
    if (R.state === 'crashed' && (R.timeUp || R.crashTime > 1.3)) { if (!open) H.end(R, () => this.again(), () => this.toMenu()); } else if (R.place && R.raceOver > .5) H.raceEnd(R, () => this.start()); else open?.remove();
  }

  // Draws the world as it is now. dt in real seconds.
  frame(dt) {
    const v = this.v, R = this.run, menu = this.mode === 'menu', origin = Math.floor(v.x / PERIOD) * PERIOD, E = this.eye, D = this.dims; E.origin = origin; this.time += dt; const inp = this.input.state, night = U.uNight.value > .5, crash = !menu && R.state === 'crashed' && !R.timeUp;
    // body height: springs, bumps and the ride setting
    const z0 = v.z, pitch0 = v.pitch, roll0 = v.roll || 0; const gz = height(v.x), gp = pitch(v.x) * Math.cos(v.yaw), up = this.upNow ||= [0, 0, 0, 0]; for (let i = 0; i < 4; i++) up[i] = Math.max(0, v.wheelUp[i] * .8) / 100; v.z = gz + this.cars.sit(this.ride) + v.heave; v.pitch = gp + (v.bodyP || 0); v.roll = v.bodyR || 0; this.frameOf.clearance = this.cars.clearance ?? .12;
    const cockpit = !menu && !this.photo && !crash && !this.reel.on && this.cam === 5;
    if (menu) E.garage(v, D, this.menu.key, dt, this.time, touch ? { x: 0, y: 0 } : this.mouse, this.menu.key === 'lights' && this.menu.row === 5); else if (this.photo) E.photo(v, D); else if (this.reel.on && !crash) { for (const c of this.traffic.active) c.h = CARS[c.model].height; E.reel(v, this.paused ? 0 : dt * this.speedK, D, this.traffic.active, this.paused ? 0 : dt); } else E.drive(Math.min(this.cam, 5), v, this.paused ? 0 : dt, { dims: D, eye: D.eye, look: inp.look, time: this.time, crash: !menu && R.state === 'crashed' ? { t: R.crashTime, timeUp: R.timeUp } : null });
    const W = this.world, moved = W.update(v.x, this.traffic.rings, E), C = this.cars, blink = this.sig && this.sigT % .66 < .36, strobe = !menu && this.strobes && save.glow.strobes || menu && save.glow.strobes && this.menu.key === 'lights', st = strobe ? (Math.floor(this.time * 14) % 8 < 3 ? (this.time * 14 % 1 < .5 ? 1 : 0) : Math.floor(this.time * 14) % 8 > 3 ? (this.time * 14 % 1 < .5 ? -1 : 0) : 0) : 0;
    const lamps = menu ? (night || this.menu.key === 'lights' ? 1 : 0) : this.lamps, high = lamps > 1 || (!menu && inp.flash), X = v.x - origin, sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    U.uCar.value.set(v.y + sy * D.L * .46, v.z + .66, -(X + cy * D.L * .46)); U.uFwd.value.set(sy, -cy); U.uBeam.value = high ? 2 : lamps ? 1 : 0; U.uTail.value.set(D.L * .95, .68, .8, (lamps ? .42 : 0) + (!menu && (v.brakeLit || R.state === 'countdown' && inp.brake) ? 1.25 : 0)); U.uHead.value.set(0, .68, .68, high ? 2.25 : lamps ? .75 : 0); U.uInd.value.set(blink && this.sig !== 1 ? 1 : 0, blink && this.sig !== -1 ? 1 : 0);
    C.begin(origin, E.x - origin, E.y, Math.max(20, E.fov));
    const fx = Math.cos(E.yaw), fy = Math.sin(E.yaw), ch = Math.cos(E.half + .12), sh = Math.sin(E.half + .12), seen = c => { const dx = c.x - E.x, dy = c.y - E.y; if (dx * dx + dy * dy < 160) return true; return Math.abs(dy * fx - dx * fy) * ch - (dx * fx + dy * fy) * sh < 5; };
    const show = this.shown ||= {}; for (const c of this.traffic.active) { if (!seen(c)) continue; const p = PAINTS[c.paint] || PAINTS[0]; if (c.x - v.x > W.reach) continue; Object.assign(show, { model: c.model, paint: c.pal ||= null, x: c.x, y: c.y, z: c.z + (c.rockZ || 0), yaw: c.yaw, roll: c.roll + (c.rockR || 0), dive: c.dive + (c.rockP || 0) + (c.wrecked ? 0 : pitch(c.x) * (Math.cos(c.yaw) - 1)), rim: c.racer ? RIMS[(c.first + c.seat) % 5] : null, seat: c.seat, kmh: c.kmh, sigL: c.sigL, sigR: c.sigR, hazard: c.hazard, blink: c.blink % .66 < .36, brakeLit: c.brakeLit, high: c.high || c.flash > 0, wrecked: c.wrecked, dent: c.dent ? -c.dent : 0, dentY: c.dentY || 0, spin: c.turn || 0, steer: 0, pitch: undefined }); this.pt ||= [0, 0, 0, 0]; const lp = c.racer ? LOUD[(c.first + c.seat) % LOUD.length] : null; for (let i = 0; i < 4; i++) this.pt[i] = lp ? lp[i] : p[i + 1]; show.paint = this.pt; C.add(show); }
    for (const c of this.far.cars) if (seen(c)) C.add(c);
    const n = this.net; if (n.live && n.them && n.look && C.guest) { const t = n.them; C.addGuest({ x: t.x, y: t.y, z: t.z ?? height(t.x), yaw: t.yaw, pitch: pitch(t.x), roll: 0, car: n.look.car, paint: n.look.paint, rim: n.look.rim.slice(0, 3), tint: n.look.tint, lamps: t.flags & 3, brake: t.flags & 32, left: (t.flags >> 2 & 1) && this.time % .66 < .36, right: (t.flags >> 3 & 1) && this.time % .66 < .36, wheel: t.wheel }); if (t.slide > .2) this.fx.car({ x: t.x, y: t.y, yaw: t.yaw, vx: t.kmh / 3.6, vy: t.vy, slip: t.slide, dims: C.body(n.look.car).dims, id: 'pal' }, dt); }
    v.wheelView = menu ? 0 : v.steer * (v.free ? 1.05 : 1.4); const wv = { road: { z: gz, pitch: gp, up }, x: v.x, y: v.y, z: v.z, yaw: v.yaw, pitch: v.pitch, roll: v.roll, wheel: v.wheelView };
    this.seenAs = wv; C.addPlayer(wv, this.look, { dt, garage: menu || this.photo, dials: cockpit && { zone: ZONES[Math.max(0, this.zone)], speed: units(Math.abs(v.kmh)), unit: save.mph ? 'MPH' : 'KM/H', max: save.mph ? 160 : v.car.top > 240 ? 320 : 240, rpm: v.box.rpm, redline: v.car.redline, gear: v.box.gear < 0 ? 'R' : v.box.gear === 0 ? 'N' : v.car.cvt ? 'D' : v.box.gear, sport: v.sport }, lamps: high ? 2 : lamps ? 1 : 0, brake: !menu && (v.brakeLit || R.state === 'countdown' && inp.brake), left: blink && this.sig !== 1, right: blink && this.sig !== -1, spin: v.shown[0], rearSpin: v.shown[1], blur: menu || this.photo || R.state === 'crashed' ? null : v.blur, discColour: this.look.rim[0] >= 0 ? this.look.rim : (save.wheel[CARS[save.car].id] ?? -1) >= 0 ? OWN : STOCK, strobe: st, nitro: !menu && v.nitroOn, pop: this.popT > 0, dent: R.dent && !menu ? R.dent.depth : 0, dentY: R.dent ? R.dent.y : 0 }); this.popT = Math.max(0, (this.popT || 0) - dt); C.end(this.pic.used.y * 1);
    this.pic.flash = this.fx.update(this.paused || this.photo ? 0 : dt * (menu ? 1 : R.slow || 1) * this.speedK, origin, this.pic.used.y, E, menu ? 0 : v.kmh, (delay, g) => this.sound.play('thunder', { gain: .5 + g * .4, delay, bus: 'rain', rate: .85 + Math.random() * .3 })) * .5 + (this.flashT > 0 ? .5 : 0); this.flashT = Math.max(0, (this.flashT || 0) - dt);
    this.pic.blurAmount = menu || this.photo ? 0 : clamp((Math.abs(v.kmh) - 60) / 200, 0, 1) * (this.reel.on ? .5 : 1) + (v.nitroOn ? .25 : 0); this.pic.last.uniforms.soft.value = this.photo || this.reel.blur ? 1 : 0; this.focus.set(v.y, v.z, -X); this.pic.last.uniforms.focus.value.set(.5, menu || crash ? .5 : .52);
    this.pic.render(dt, this.focus); v.z = z0; v.pitch = pitch0; v.roll = roll0; return moved;
  }

  overlay(dt) {
    const v = this.v, R = this.run, n = this.net; if (this.mode === 'menu') return; const blink = this.sig && this.sigT % .66 < .36; let pal = null; if (n.live) { const g = n.gap(v.x), a = Math.abs(g), t = n.them; pal = [n.look?.name || 'FRIEND', !t || !(t.flags & 256) ? 'IN THE GARAGE' : a < 6 ? 'BESIDE YOU' : (a < 1000 ? `${Math.round(a)} M` : `${(a / 1000).toFixed(1)} KM`) + (g > 0 ? ' AHEAD' : ' BEHIND'), n.room.game === 1 ? `${Math.max(0, RACE_GOAL - R.km).toFixed(1)} KM TO GO` : n.room.game === 2 ? `${Math.floor(Math.max(0, BATTLE_S - n.clock) / 60)}:${String(Math.floor(Math.max(0, BATTLE_S - n.clock) % 60)).padStart(2, '0')} LEFT` : a > 120 ? 'H TO JUMP THERE' : 'CRUISE', n.room.game === 1 ? '' : money(t?.score || 0)]; }
    this.hud.update({ run: R, v, dt, time: this.time, net: n, cruise: this.cruise, lamps: this.lamps, strobes: this.strobes && save.glow.strobes, left: blink && this.sig !== 1, right: blink && this.sig !== -1, pal, car: this.dims, cockpit: this.cam === 5 && !this.photo && !this.reel.on && R.state !== 'crashed', zone: ZONES[Math.max(0, this.zone)], radio: this.sound.radio.on });
    if (this.cam === 5 && !this.reel.on && R.state !== 'crashed') { const css = (a, b, c) => `rgb(${[a, b, c].map(v => Math.round(255 * Math.min(1, v) ** (1 / 2.2) * (U.uNight.value > .5 ? .4 : 1))).join()})`, t = this.shownTime, list = this.traffic.active.map(c => ({ x: c.x, y: c.y, w: CARS[c.model].width, h: CARS[c.model].height, col: css(...PAINTS[c.paint].slice(1, 4)) })); if (n.live && n.them && n.look) list.push({ x: n.them.x, y: n.them.y, w: CARS[n.look.car].width, h: CARS[n.look.car].height, col: css(...n.look.paint) }); this.hud.mirror(v, list, { night: t > 1, sky: [['#7fa3c8', '#c9d6e0'], ['#8a7f9a', '#f0b98a'], ['#0b0a18', '#2a2233'], ['#08080e', '#1c1a24']][t] }, dt); }
    const tags = [], q = this.q ||= new Vector3(), put = (c, name, pal) => { q.set(c.y, (c.z ?? height(c.x)) + 1.75, -(c.x - this.world.origin)); const away = Math.abs(c.x - v.x); if (away > 260 || away < 4) return; q.project(this.pic.camera); if (q.z < 1 && Math.abs(q.x) < 1 && Math.abs(q.y) < 1) tags.push({ name, x: (q.x + 1) / 2 * innerWidth, y: (1 - q.y) / 2 * innerHeight, pal }); }; for (const c of this.traffic.racers) put(c, c.name); if (n.live && n.them) put(n.them, n.look?.name || 'FRIEND', true); this.hud.names(this.photo || this.reel.on ? [] : tags);
  }

  // One turn of everything: rules in small steps, then sound, screens and the picture.
  tick(dt) {
    const v = this.v, menu = this.mode === 'menu', inp = this.input.read(dt), still = this.paused || this.photo; if (this.reelAt && performance.now() - this.reelAt > 450) this.reelAt = 0;
    if (this.pauseOpen && !this.paused) { inp.throttle = inp.brake = inp.steer = 0; inp.nitro = false; } this.speedK = ease(this.speedK, this.reel.slow ? .28 : 1, dt, 5);
    if (!still) { this.hornT -= dt; if (!menu && inp.horn && this.hornT <= 0 && this.run.state === 'racing') { this.hornT = .4; this.traffic.hail(true); } if (!menu && inp.flash && !this.flashWas) this.traffic.hail(false); this.flashWas = inp.flash; const all = Math.min(dt, .1) * this.speedK, n = Math.max(1, Math.ceil(all / .0125)); for (let i = 0; i < n; i++) this.step(all / n, { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, nitro: inp.nitro, handbrake: inp.handbrake }); }
    if (this.net.live) { const s = this.sig, drive = !menu; this.net.tick(dt, [+v.x.toFixed(2), +v.y.toFixed(2), +v.yaw.toFixed(4), +v.vy.toFixed(2), +(drive ? v.kmh : 0).toFixed(1), +v.steer.toFixed(3), Math.round(v.box.rpm), Math.min(3, this.lamps) | (s === -1 || s === 2 ? 4 : 0) | (s === 1 || s === 2 ? 8 : 0) | (inp.horn ? 16 : 0) | (v.brakeLit ? 32 : 0) | (v.nitroOn ? 64 : 0) | (this.run.state === 'crashed' ? 128 : 0) | (drive ? 256 : 0), Math.floor(this.net.fin ? this.net.score ?? this.run.score : this.run.score || 0), +(this.run.km || 0).toFixed(3), +(this.net.fin || 0).toFixed(2), this.net.room.go, +v.throttle.toFixed(2), +clamp(v.screech, 0, 1).toFixed(2)], { name: save.name, car: CARS[save.car].id, paint: this.look.paint, rim: [...this.look.rim, 0], tint: this.look.tint, wheel: save.wheel[CARS[save.car].id] ?? -1 }, menu ? null : this.traffic); }
    if (!still) { const wet = U.uWet.value > .5; const st = this.run.state, spd = Math.abs(v.kmh), inCar = !menu && !this.reel.on && st !== 'crashed' && !inp.look && this.cam > 2 && this.cam < 6, slip = Math.max(Math.abs(Math.sin(v.driftAngle)) * spd / 3.6, v.wheelSlip, v.burn * 14, v.slide ? v.rearSlip * spd / 5 : 0);
      const pop = this.sound.drive({ rpm: v.box.rpm, throttle: menu ? this.menuGas || 0 : st === 'countdown' ? inp.throttle : v.throttle, kmh: menu ? 0 : v.kmh, sport: v.sport, mode: menu ? 'menu' : st === 'crashed' ? 'crashed' : 'drive', crashTime: this.run.crashTime, inCar, cockpit: inCar && this.cam === 5, screech: v.screech, slipMs: slip, loud: inp.handbrake || v.slide || v.free || v.burn > .1, rolling: spd > 5 || v.burn > .05 || v.wheelSlip > 2.5, rumble: menu ? 0 : v.rumble, scrape: this.scrape > 0 ? 1 : 0, nitro: v.nitroOn, wet, under: inUnderpass(v.x), horn: !menu && inp.horn }, dt); if (pop) this.popT = .1; }
    if (this.photo) {                                            // A D round, W S up and down, Q E nearer and farther, as on the desktop
      const I = this.input, k = (...a) => I.on(...a) ? 1 : 0, o = this.eye.orbit; o.a += (k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft')) * 70 * RAD * dt; o.h = clamp(o.h + (k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown')) * 35 * RAD * dt, -12 * RAD, 60 * RAD); o.d = clamp(o.d * 1.8 ** ((k('KeyE') - k('KeyQ')) * dt), 2.5, 24);
    }
    this.overlay(dt); this.frame(dt); if (this.cam === 5 && !menu && !this.photo && !this.reel.on && this.run.state !== 'crashed') this.hud.placeMirror(this.cars.mirrorAt(this.pic.camera, this.seenAs)); if (this.pic.guard.changed) this.applyCut();
  }

  loop(now) {
    requestAnimationFrame(t => this.loop(t)); if (save.gfx.half && (this.odd = !this.odd)) return; const ms = now - this.last; if (ms <= 0) return; this.last = now; const t0 = performance.now(); this.tick(Math.min(ms / 1000, .1)); const cpu = performance.now() - t0; if (!document.hidden) { this.pic.guard.tick(save.gfx.half ? ms / 2 : ms, cpu); const s = this.stats; s.list[s.n++ % s.list.length] = ms; }
    if (save.tips && (this.fpsT = (this.fpsT || 0) - ms) <= 0) { this.fpsT = 500; const r = this.speed(120); this.hud.fps.textContent = `${r.fps} fps   lowest ${r.low}   ${this.pic.guard.ms ? this.pic.guard.ms.toFixed(1) + ' ms chip   ' : ''}${cpu.toFixed(1)} ms code   ${this.pic.used.x} x ${this.pic.used.y}`; }
  }
  // Average and slowest-1% frame rate over the last pictures.
  speed(n = 2400) { const s = this.stats, k = Math.min(n, s.n, s.list.length), a = []; for (let i = 0; i < k; i++) a.push(s.list[(s.n - 1 - i) % s.list.length]); if (!k) return { fps: 0, low: 0 }; const sum = a.reduce((x, y) => x + y, 0); a.sort((x, y) => y - x); return { fps: Math.round(1000 * k / sum), low: Math.round(1000 / a[Math.floor(k * .01)]), worst: +a[0].toFixed(1), n: k }; }

  // ---------------------------------------------------------------- small pictures of the rims, and touch buttons
  rimPicture(i) {
    if (this.rimPics[i]) return this.rimPics[i]; const c = Object.assign(document.createElement('canvas'), { width: 128, height: 128 }), g = c.getContext('2d'); g.translate(64, 64); g.fillStyle = '#0b0b0c'; g.beginPath(); g.arc(0, 0, 63, 0, 7); g.fill();
    for (const [, k, p] of rimFaces(i)) { const s = Math.round(Math.min(1, k) * 235); g.fillStyle = g.strokeStyle = `rgb(${s},${s},${Math.min(255, s + 5)})`; g.lineWidth = .6; g.beginPath(); for (const [x, y] of p) g.lineTo(x * 78, -y * 78); g.closePath(); g.fill(); g.stroke(); } return this.rimPics[i] = c.toDataURL('image/webp', .85);
  }
  buttons() {
    this.pads?.forEach(e => e.remove()); const tall = innerHeight > innerWidth, K = tall ? innerWidth / 1080 : Math.min(innerWidth / 1920, innerHeight / 1080) * 1.15, top = tall ? 520 : 250, W = innerWidth, H = innerHeight, add = (n, x, y, w, h, t, tap) => { const e = document.createElement('div'); e.className = 'touch'; e.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`; e.textContent = t; const set = on => { e.classList.toggle('on', on); if (tap) { if (on) this.tap(tap); } else this.input.touch[n] = on; }; e.onpointerdown = q => { q.preventDefault(); e.setPointerCapture(q.pointerId); set(true); }; e.onpointerup = e.onpointercancel = () => set(false); $('#hud').append(e); return e; };
    this.pads = [add('left', 60 * K, H - 320 * K, 230 * K, 260 * K, '◀'), add('right', 310 * K, H - 320 * K, 230 * K, 260 * K, '▶'), add('gas', W - 290 * K, H - 420 * K, 230 * K, 360 * K, 'GAS'), add('brake', W - 540 * K, H - 280 * K, 230 * K, 220 * K, 'BRAKE'), add('nitro', W - 540 * K, H - 440 * K, 230 * K, 140 * K, 'NITRO'), add('horn', W - 290 * K, H - 570 * K, 230 * K, 130 * K, 'HORN'), add('', 60 * K, top * K, 110 * K, 80 * K, 'II', 'pause'), add('', 185 * K, top * K, 150 * K, 80 * K, 'VIEW', 'camera'), add('', 350 * K, top * K, 150 * K, 80 * K, 'LIGHTS', 'lights')]; this.showTouch(this.mode === 'drive');
  }
  showTouch(on) { this.pads?.forEach(e => e.classList.toggle('hide', !on)); }
}
const game = window.LXD = new Game(); game.tell();
game.load().catch(e => { console.error(e); const p = $('#load p'); if (p) p.textContent = `The game could not start: ${e.message}`; });
