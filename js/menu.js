// The garage: twelve pages, the pause list, colour picker, plates, friends. Keys, mouse and touch all work.
import { CARS } from './cars-data.js';
import { MODES } from './run.js';
import { LOOKS } from './traffic.js';
import { TIMES } from './look.js';
import { CAMS } from './camera.js';
import { PRESETS } from './render.js';
import { PLATES, randomPlate, cleanPlate } from './plate.js';
import { LITE, TOUCH } from './tier.js';
import { save, store, flush, COSTS, FINISH, SWATCHES, paintOf, setupOf, upOf, css, hsv, colourName, level, money } from './save.js';
import { units, KEYLIST } from './hud.js';
const RIMS = 'NOVA STAR 5,TWIN STAR,SIX-POINT STAR,SHURIKEN,STARBURST 10,DEEP STAR,FIVE CLASSIC,SPLIT FIVE,Y-FIVE,BLADE FIVE,TRACK SIX,SPLIT SIX,RALLY SEVEN,TWIN SEVEN,TEN LIGHT,SPLIT TEN,TWELVE FORGED,FIFTEEN FINE,TWENTY SILK,MESH CLASSIC,MESH DENSE,CROSS-LACE,TURBINE,REVERSE TURBINE,CYCLONE,KATANA,TRI-BLADE,QUAD FORK,AERO DISC,AERO SLOT,DEEP DISH 5,DEEP DISH MESH,CONCAVE 10,SNOWFLAKE,CROWN,VORTEX 9'.split(',');
const PAGES = ['PLAY', 'CARS', 'PAINT', 'WHEELS', 'RIM PAINT', 'LIGHTS', 'SETUP', 'PLATE', 'TUNING', 'FRIENDS', 'GRAPHICS', 'SETTINGS'], KEY = ['play', 'cars', 'paint', 'wheels', 'rims', 'lights', 'setup', 'plate', 'tuning', 'friends', 'graphics', 'settings'];
// The cars stand in the order of the desktop garage.
const PLACE = ['RAVI HATCH X', 'KAISAR K3 SPORT', 'KAISAR K5 SPORT', 'RAVI SEDAN RS', 'RAVI COUPE 99', 'RAVI SEDAN R', 'RAVI SEDAN TURBO', 'KOHSAR GRANDE', 'HANA SPORT N', 'KOHSAR FRONTIER', 'KOHSAR GT', 'RAVI METRO 1.5', 'SCARLATTO V12', 'KOHSAR SULTAN', 'STERN GT TRACK', 'CHOTA TURBO', 'CHOTA HATCH', 'KOHSAR HUNTER 4X4'], ORDER = CARS.map((_, i) => i).sort((a, b) => (PLACE.indexOf(CARS[a].name) + 99) % 99 - (PLACE.indexOf(CARS[b].name) + 99) % 99);
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), id = () => CARS[save.car].id, wrap = (v, n) => ((v % n) + n) % n, lim = (v, a, b) => Math.max(a, Math.min(b, v));
const LEVELS = ['PERFORMANCE', 'BALANCED', 'QUALITY', 'MY OWN MIX'], SHADE = ['OFF', 'LOW', 'MEDIUM', 'HIGH'];
//           name, choices, place in save.gfx.mix, the values the choices stand for
const GFX = [['SHADOWS', SHADE, 1], ['SHADOW REACH', ['NEAR', 'MIDDLE', 'FAR'], 2], ['REFLECTIONS', ['OFF', 'LOW', 'MEDIUM', 'HIGH'], 3], ['FAR TREES', ['SHORT', 'LOW', 'MEDIUM', 'FAR'], 4], ['EFFECTS', ['MINIMUM', 'LOW', 'MEDIUM', 'HIGH'], 5], ['MOTION BLUR', ['OFF', 'LOW', 'REAL'], 6, [0, 1, 3]]];
const el = (cls, html = '', tag = 'div') => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; return e; };
// The little signs of the desktop game, drawn as shapes in a box from -1 to 1.
const teeth = (r0, r1, h, n) => Array.from({ length: n }, (_, k) => `<rect x="${r0}" y="${-h}" width="${r1 - r0}" height="${2 * h}" transform="rotate(${k * 360 / n})"/>`).join('');
const ICON = { play: '<path d="M-.5-.85V.85L.85 0z"/>', sun: `<circle r=".45"/>${teeth(.62, .98, .09, 8)}`, gear: `<circle r=".55" class="l" stroke-width=".34"/>${teeth(.6, .98, .17, 8)}`, tyre: `<circle r=".7" class="l" stroke-width=".5"/><circle r=".24" class="l" stroke-width=".14"/>${teeth(.3, .45, .06, 5)}`,
  nitro: '<path d="M-.42-.55H.42V1H-.42zM-.18-.95H.18V-.55H-.18z"/>', weight: '<circle cy="-.5" r=".32" class="l" stroke-width=".15"/><path d="M-.82.85-.52-.3H.52L.82.85z"/>', screen: '<path fill-rule="evenodd" d="M-1-.75H1V.5H-1zM-.84-.6V.35H.84V-.6zM-.1.5H.1V.8H-.1zM-.5.78H.5V.93H-.5z"/>', camera: '<path fill-rule="evenodd" d="M-1-.5H1V.75H-1zM-.4-.78H.4V-.5H-.4zM-.42.12a.42.42 0 1 0 .84 0a.42.42 0 1 0-.84 0"/><circle cy=".12" r=".24"/>',
  sound: '<path d="M-.95-.3H-.55V.3H-.95zM-.6-.3.05-.85V.85L-.6.3z"/><path class="l" stroke-width=".13" d="M.43-.39A.55.55 0 0 1 .43.39M.68-.65A.9.9 0 0 1 .68.65"/>', gauge: '<path class="l" stroke-width=".2" d="M-.85.25a.85.85 0 0 1 1.7 0"/><path d="M-.06.25.45-.4.55-.32.06.33z"/><circle cy=".25" r=".16"/>', blur: '<path d="M-1-.7H.9V-.4H-1zM-.8-.15H.65V.15H-.8zM-.6.4H.4V.7H-.6z"/>', car: '<path d="M-1-.15H1V.47H-1zM-.55-.1-.28-.62H.38L.66-.1z"/><circle cx="-.55" cy=".5" r=".27"/><circle cx=".55" cy=".5" r=".27"/>' };
const icon = n => `<svg viewBox="-1.1 -1.1 2.2 2.2">${ICON[n]}</svg>`;
export class Menu {
  constructor(root, app) {
    this.root = root; this.app = app; this.page = 0; this.row = 0; this.rows = [];
    root.innerHTML = '<div class="shade"></div><div class="logo">LAHORE <i>X</i> DRIVE</div><div id="wallet"></div><div id="tabs"><kbd>Q</kbd><div></div><kbd>E</kbd></div><div id="panel"><div id="body"></div></div><div id="ctl"></div><div id="foot"></div><button id="drive" class="chip on"></button><a id="credits" href="credits.html" target="_blank" rel="noopener">CREDITS</a><div id="hints"><kbd>Q &nbsp;E</kbd>PAGES<kbd>ARROWS</kbd>CHOOSE<kbd>ENTER</kbd>DRIVE</div>';
    const q = n => root.querySelector(n); this.panel = q('#panel'); this.body = q('#body'); this.tabs = q('#tabs div'); this.ctl = q('#ctl'); q('#drive').onclick = () => this.app.start(); const caps = root.querySelectorAll('#tabs kbd'); caps[0].onclick = () => this.go(this.page - 1); caps[1].onclick = () => this.go(this.page + 1);
    PAGES.forEach((p, i) => { const b = el('', p, 'button'); b.onclick = () => this.go(i); this.tabs.append(b); });
    if (TOUCH) this.ctl.style.visibility = 'hidden';                                      // a phone has no keys
    this.ctl.innerHTML = `<h4>CONTROLS</h4>${KEYLIST.map(([a, b]) => `<p><b>${a}</b>${b}</p>`).join('')}`;
  }
  get key() { return KEY[this.page]; }
  open(on) { this.root.classList.toggle('hide', !on); if (on) this.draw(); }
  go(i) { this.page = wrap(i, PAGES.length); this.row = 0; this.app.sound.play('uiclick', { gain: .4 }); this.draw(); this.body.scrollTop = 0; this.panel.style.animation = 'none'; void this.panel.offsetWidth; this.panel.style.animation = ''; this.tabs.children[this.page].scrollIntoView({ block: 'nearest', inline: 'center' }); }
  draw() {
    const L = level(), keep = this.body.scrollTop; this.root.querySelector('#wallet').innerHTML = `<div>DRIVER LEVEL ${L.level}<i><b style="width:${(L.part * 100).toFixed(0)}%"></b></i></div><span>Rs ${money(save.cash)}</span>`; [...this.tabs.children].forEach((b, i) => b.classList.toggle('sel', i === this.page));
    this.rows = []; this.note = ''; this.body.replaceChildren(); this[this.key](); this.row = Math.min(this.row, Math.max(0, this.rows.length - 1)); if (this.note) this.body.append(this.noteEl = el('note', esc(this.note), 'p')); this.mark(); this.body.scrollTop = keep; this.ctl.classList.toggle('hide', this.key !== 'settings'); this.foot();
  }
  mark(show) { const r = this.rows[this.row], on = r?.head || r?.card; for (const q of this.rows) (q.head || q.card)?.classList.toggle('sel', (q.head || q.card) === on); if (show) (r?.head || r?.card)?.scrollIntoView({ block: 'nearest' }); }
  after() { this.app.sound.play('uiclick', { gain: .35 }); store(); this.app.refresh(); this.draw(); }
  // up / down walk the rows and, inside a block of choices, its lines; left / right change the choice; Enter drives.
  tap(k) {
    const r = this.rows[this.row]; if (k === 'left' || k === 'right') return this.go(this.page + (k === 'right' ? 1 : -1));
    if (/^(up|down|stickUp|stickDown)$/.test(k)) { const d = /up$/i.test(k) ? -1 : 1, c = r?.cur?.(), to = c + d * (r?.cols || 0); if (r?.cols && (c >= 0 && to >= 0 && to < r.n || c < 0 && d > 0)) { r.pick(Math.max(to, 0)); return this.after(); } if (this.rows.length > 1) { this.row = wrap(this.row + d, this.rows.length); this.app.sound.play('uiclick', { gain: .3, rate: 1.2 }); this.draw(); this.mark(true); } }
    else if (k === 'less' || k === 'more') { if (r?.step) { r.step(k === 'more' ? 1 : -1); this.after(); } } else if (k === 'enter' || k === 'padA') { if (r?.act) { r.act(); this.after(); } else this.app.start(); }
  }
  // ---- the parts a page is made of
  head(name, val = '', o = {}) { const h = el('hd', `<span>${esc(name)}</span><b>${esc(val)}</b>`); this.body.append(h); const r = { head: h, ...o }; this.rows.push(r); h.i = this.rows.length - 1; h.onclick = () => { this.row = h.i; this.draw(); }; return r; }
  chips(r, names, cur, pick, h, sz, cols = 0, to = this.body) {
    const i = this.rows.indexOf(r), n = names.length; Object.assign(r, { n, cur, pick, cols, step: d => pick(wrap(Math.max(cur(), 0) + d, n)) }); const g = el('chips'); g.style.cssText = `--c:${cols || n};--ht:${h};--sz:${sz}`;
    names.forEach((t, k) => { const b = el('chip' + (k === cur() ? ' on' : ''), `<span>${esc(t)}</span>`, 'button'); b.onclick = () => { this.row = i; pick(k); this.after(); }; g.append(b); }); to.append(g); return g;
  }
  slide(r, get, set, max, show, to = this.body) {
    const s = el('slide', '<i><b></b></i><u></u>'), put = () => { const f = get() / max; s.style.setProperty('--f', f); if (r.head) r.head.lastElementChild.textContent = show(); }, i = this.rows.indexOf(r); r.step = d => set(lim(get() + d, 0, max)); put(); to.append(s);
    s.onpointerdown = e => { this.row = i; this.mark(); s.setPointerCapture(e.pointerId); const mv = q => { const b = s.getBoundingClientRect(), v = lim(Math.round((q.clientX - b.left) / b.width * max), 0, max); if (v !== get()) { set(v); put(); this.app.refresh(); } }; mv(e); s.onpointermove = mv; s.onpointerup = s.onpointercancel = () => { s.onpointermove = null; this.after(); }; };
  }
  foot() {
    const c = CARS[save.car], up = upOf(save.car), p = paintOf(save.car), hp = Math.round(c.kw * 1.341 * (1 + .07 * up[0])), n = this.app.net, guest = n.live && n.role === 'join';
    this.root.querySelector('#foot').innerHTML = `<h2>${c.name}</h2><div class="spec"><i style="background:${css(...p)}"></i>${FINISH.find(f => f[1] === p[3])?.[0] || 'GLOSS'} ${colourName(p)} &nbsp; ${hp} HP &nbsp; ${units(c.top)} ${save.mph ? 'MPH' : 'KM/H'}</div><div id="bars">${['TOP SPEED', 'ACCELERATION', 'GRIP', 'BRAKES'].map((n, i) => `<div>${n}<i><b style="width:${lim(c.stats[i] * 100 + up[i === 1 ? 0 : 1] * 2, 5, 100)}%"></b></i></div>`).join('')}</div>`;
    this.root.querySelector('#drive').innerHTML = `<span>${guest ? 'READY' : save.mode === 3 ? 'RACE' : 'DRIVE'}</span>${guest ? '<small>THE HOST STARTS THE DRIVE</small>' : n.live ? '<small>STARTS FOR BOTH OF YOU</small>' : ''}`;
  }

  play() {
    this.chips(this.head('MODE'), MODES.map(m => m.name), () => save.mode, i => save.mode = i, 64, 18); this.chips(this.head('TIME AND WEATHER'), TIMES.map(t => t.name), () => save.time, i => save.time = i, 64, 18); this.chips(this.head('TRAFFIC'), LOOKS.map(t => t.name), () => save.traffic, i => save.traffic = i, 64, 18);
    this.body.append(el('best', `<span>BEST SCORE</span><b>${money(save.best[MODES[save.mode].id] || 0)}</b>`)); this.note = MODES[save.mode].blurb;
  }
  cars() { this.chips(this.head('YOUR GARAGE', `${CARS.length} CARS`), ORDER.map(i => CARS[i].name), () => ORDER.indexOf(save.car), i => save.car = ORDER[i], 56, 19, 2); this.note = CARS[save.car].tagline; }
  // Finish, forty ready colours, then the square and the rainbow for everything in between.
  picker(get, set) {
    const same = s => s.every((v, k) => Math.abs(v - get()[k]) < .005), fin = () => get()[3] ?? 0, r = this.head('COLOUR', colourName(get())), i = this.rows.length - 1, g = el('sw', SWATCHES.map(s => `<button aria-label="${colourName(s)}" style="--k:${css(...s)}" class="${same(s) ? 'sel' : ''}"></button>`).join('')); this.body.append(g);
    const cur = () => SWATCHES.findIndex(same), pick = k => set([...SWATCHES[k], fin()]); Object.assign(r, { n: SWATCHES.length, cols: 10, cur, pick, step: d => pick(wrap(Math.max(cur(), 0) + d, SWATCHES.length)) }); [...g.children].forEach((b, k) => b.onclick = () => { this.row = i; pick(k); this.after(); });
    const name = ['MIX YOUR OWN', 'MIX YOUR OWN: STRENGTH', 'MIX YOUR OWN: BRIGHTNESS'][lim(this.row - i - 1, 0, 2)], m = this.head(name, 'DRAG'), turn = k => d => { const c = get().slice(); c[3] ??= 0; c[k] = k ? lim(c[k] + d * .05, 0, 1) : wrap(c[0] + d * 6, 360); set(c); }; m.step = turn(0); this.rows.push({ head: m.head, step: turn(1) }, { head: m.head, step: turn(2) });
    const box = el('pick', '<div class="sq"><i></i></div><div class="hue"><i></i></div>'), [sq, bar] = box.children, put = () => { const [h, s, v] = get(); sq.style.setProperty('--k', css(h, 1, 1)); sq.firstChild.style.cssText = `left:${s * 100}%;top:${(1 - v) * 100}%;background:${css(h, s, v)}`; bar.firstChild.style.cssText = `left:${h / 3.6}%;background:${css(h, 1, 1)}`; r.head.lastElementChild.textContent = colourName(get()); };
    const drag = (e, fn) => { e.onpointerdown = q => { e.setPointerCapture(q.pointerId); this.row = i + 1; const mv = q => { const b = e.getBoundingClientRect(); fn(lim((q.clientX - b.left) / b.width, 0, 1), lim((q.clientY - b.top) / b.height, 0, 1)); put(); this.app.refresh(); }; mv(q); e.onpointermove = mv; e.onpointerup = e.onpointercancel = () => { e.onpointermove = null; this.after(); }; }; };
    drag(sq, (x, y) => set([get()[0], x, 1 - y, fin()])); drag(bar, x => { const c = get(); set([Math.min(359.9, x * 360), c[1] || .9, c[2] || .9, fin()]); }); put(); this.body.append(box);
  }
  paint() { const get = () => paintOf(save.car), set = c => save.paint[id()] = c; this.chips(this.head('FINISH'), FINISH.map(f => f[0]), () => FINISH.findIndex(f => f[1] === (get()[3] ?? 0)), i => set([...get().slice(0, 3), FINISH[i][1]]), 46, 17); this.picker(get, set); }
  wheels() {
    const w = save.wheel[id()] ?? -1, r = this.head(w < 0 ? 'FACTORY' : RIMS[w], `${w + 1} OF 36`), g = this.chips(r, ['FACTORY', ...RIMS], () => (save.wheel[id()] ?? -1) + 1, i => save.wheel[id()] = i - 1, 80.3, 16, 6); g.classList.add('rims');
    [...g.children].forEach((b, i) => { if (i) { b.setAttribute('aria-label', RIMS[i - 1]); b.innerHTML = `<img alt="" src="${this.app.rimPicture(i - 1)}">`; } }); this.note = 'Every design fits every car. Colour and finish: next page, RIM PAINT.';
  }
  rims() { const get = () => save.rim[id()] || [0, 0, .74, 0], set = c => save.rim[id()] = c; this.chips(this.head('FINISH'), ['AS MADE', ...FINISH.map(f => f[0])], () => save.rim[id()] ? 1 + FINISH.findIndex(f => f[1] === (get()[3] ?? 0)) : 0, i => { if (i) set([...get().slice(0, 3), FINISH[i - 1][1]]); else delete save.rim[id()]; }, 46, 15); this.picker(get, set); }
  lights() { const g = save.glow; this.chips(this.head('UNDERGLOW'), ['OFF', 'ON'], () => +g.on, i => g.on = !!i, 44, 18); this.picker(() => g.hsv, c => { g.hsv = c.slice(0, 3); g.on = true; }); this.chips(this.head('LED STROBES IN THE GRILLE', 'RED + BLUE'), ['NOT FITTED', 'FITTED'], () => +g.strobes, i => g.strobes = !!i, 44, 18); this.note = 'J switches the strobes on and off while you drive.'; }
  setup() {
    const s = setupOf(save.car), set = o => save.setup[id()] = { ...setupOf(save.car), ...o }, ride = () => setupOf(save.car).ride, rear = CARS[save.car].layout === 1; this.chips(this.head('WINDOW TINT'), ['CLEAR', 'LIGHT 35%', 'DARK 20%', 'LIMO 5%'], () => s.tint, i => set({ tint: i }), 50, 17);
    const r = this.head('RIDE HEIGHT', ' '); this.slide(r, () => ride() + 14, v => set({ ride: v - 14 }), 20, () => ride() ? `${ride() > 0 ? '+' : ''}${ride()} CM` : 'STOCK'); this.body.append(el('ends', '<span>SLAMMED</span><span>LIFTED</span>'));
    this.chips(this.head('DRIVE MODE'), ['COMFORT', 'SPORT'], () => +s.sport, i => set({ sport: !!i }), 50, 18); this.chips(this.head('TRACTION CONTROL', rear ? 'REAR-WHEEL DRIVE' : 'REAR-WHEEL CARS ONLY'), ['ON', 'OFF  -  DRIFT'], () => rear && s.tcsOff ? 1 : 0, i => { if (rear) set({ tcsOff: !!i }); }, 50, 18);
    this.note = this.row === 3 ? 'Off: tap the handbrake in a bend, hold the throttle, steer into the slide. B while driving.' : this.row === 2 ? 'Sport: sharper steering, louder exhaust, quicker shifts. G while driving.' : 'However low you go, the car never touches the road.';
  }
  plate() {
    const p = save.plate; this.chips(this.head('PROVINCE'), PLATES, () => p.style, i => p.style = i, 54, 18, 2); if (p.style > 5) { this.note = 'Official designs, front and rear.'; return; }
    const r = this.head('YOUR NUMBER'), i = Object.assign(el('num', '', 'input'), { type: 'text', maxLength: 11, spellcheck: false, autocomplete: 'off', value: p.text, placeholder: 'TYPE HERE' }), two = el('chips'), roll = () => p.text = randomPlate(p.style); i.setAttribute('aria-label', 'Plate text'); i.oninput = () => { p.text = i.value = cleanPlate(i.value); store(); this.app.refresh(); }; i.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') i.blur(); };
    two.style.cssText = '--c:2;--ht:56;--sz:20'; const [a, b] = ['TYPE IT', 'RANDOM'].map(t => el('chip', `<span>${t}</span>`, 'button')); two.append(a, b); a.onclick = () => { i.focus(); i.select(); }; b.onclick = () => { roll(); this.after(); }; i.onfocus = () => { a.classList.add('on'); a.firstChild.textContent = 'SAVE'; this.noteEl.textContent = 'Letters, numbers, dash or space. Enter saves.'; }; i.onblur = () => setTimeout(() => { if (i.isConnected) this.draw(); }, 120); r.step = roll; this.body.append(i, two); this.note = 'Official designs, front and rear.';
  }
  tuning() {
    const u = upOf(save.car).slice(); [['ENGINE', 'gear', '+7% POWER PER LEVEL'], ['TYRES', 'tyre', '+4% GRIP PER LEVEL'], ['NITRO', 'nitro', 'NITRO LASTS 18% LONGER PER LEVEL'], ['WEIGHT', 'weight', '-4% WEIGHT PER LEVEL']].forEach(([n, ic, note], i) => {
      const l = u[i], cost = COSTS[l], rich = l < 3 && save.cash >= cost, c = el('card', `${icon(ic)}<div><h4>${n}</h4>${[0, 1, 2].map(k => `<i class="${k < l ? 'on' : ''}"></i>`).join('')}</div>`), b = el('chip' + (rich ? ' on' : ''), `<span>${l > 2 ? 'MAXED' : `Rs ${money(cost)}`}</span>`, 'button');
      const act = () => { if (l > 2) return; if (!rich) { this.msg = `You need Rs ${money(cost - save.cash)} more. Score turns into money.`; return; } save.cash -= cost; u[i]++; save.up[id()] = u; this.app.sound.play('uiconfirm', { gain: .5 }); }; c.append(b); this.body.append(c); this.rows.push({ card: c, act }); c.onclick = () => { this.row = i; this.draw(); }; b.onclick = e => { e.stopPropagation(); this.row = i; act(); this.after(); }; if (i === this.row) this.note = note;
    }); if (this.msg) { this.note = this.msg; this.msg = ''; }
  }
  // A web page cannot look for games on the Wi-Fi by itself, so the two players swap one short code each. After that it is the same.
  friends() {
    const n = this.app.net, cur = () => n.state === 'off' ? (this.joining ? 2 : 0) : n.role === 'host' ? 1 : 2, say = t => { this.noteEl.textContent = t; }, bad = e => say(e.message.length < 90 ? e.message : 'That code did not work. Copy the whole code and try again.');
    this.chips(this.head('SAME WI-FI, TWO SCREENS'), ['OFF', 'HOST', 'JOIN'], cur, i => { if (n.state !== 'off') n.stop(); this.code = ''; this.joining = i === 2; if (i === 1) n.host().then(c => { this.code = c; this.draw(); }).catch(bad); }, 52, 19); const guest = n.role === 'join' && n.state !== 'off';
    this.chips(this.head(guest ? 'GAME  (THE HOST PICKS)' : 'GAME'), ['CRUISE', 'RACE', 'BATTLE'], () => n.room.game, i => { if (!guest) n.room.game = i; }, 52, 19); const line = (t, s, c = '#fff') => `<p style="--sz:${s};color:${c}">${esc(t)}</p>`, k = cur(), gold = '#ffdc3f';
    const box = el('net' + (n.live ? ' live' : ''), n.live ? line('CONNECTED', 22, '#a0ff7c') + line(n.look?.name || 'FRIEND', 38) + line(n.look ? CARS[n.look.car].name : '', 17, gold) : k === 1 ? line('SEND THIS CODE TO YOUR FRIEND', 24) + line('THEN PASTE THE ANSWER HERE AND PRESS CONNECT', 16, gold) : k === 2 ? line(guest ? 'SEND THIS ANSWER BACK TO THE HOST' : 'PASTE THE CODE FROM THE HOST', 24) + line(guest ? 'THE GAME THEN CONNECTS BY ITSELF' : 'THEN PRESS CONNECT', 16, gold) : line(n.state === 'lost' ? 'CONNECTION LOST' : 'DRIVE TOGETHER ON ONE ROAD', 26) + line('ONE HOSTS, THE OTHER JOINS', 18, gold)); this.body.append(box);
    if (!n.live && k) {
      const ta = Object.assign(el('', '', 'textarea'), { value: this.code || '', placeholder: 'The code comes here' }), two = el('chips'), [a, b] = ['COPY THE CODE', 'CONNECT'].map(t => el('chip', `<span>${t}</span>`, 'button')); ta.setAttribute('aria-label', 'Code'); two.style.cssText = '--c:2;--ht:48;--sz:18'; two.append(a, b); this.body.append(ta, two); ta.onfocus = () => ta.select();
      a.onclick = async () => { ta.select(); try { await navigator.clipboard.writeText(ta.value); } catch { document.execCommand('copy'); } say('Copied. Send it to your friend.'); }; b.onclick = async () => { try { const t = ta.value.trim(); if (n.role === 'host' && n.state !== 'off') { await n.accept(t); say('Connecting...'); } else { this.code = await n.join(t); this.draw(); } } catch (e) { bad(e); } };
    }
    this.head('YOUR NAME'); const nm = Object.assign(el('', '', 'input'), { type: 'text', maxLength: 12, value: save.name, spellcheck: false }); nm.setAttribute('aria-label', 'Your name'); nm.onchange = () => { save.name = nm.value.toUpperCase().replace(/[^A-Z0-9 _-]/g, '').slice(0, 12) || 'DRIVER'; store(); this.draw(); }; this.body.append(nm);
    this.note = ['Cruise: just drive together. H brings you to your friend.', 'Race: first to 5 km. The host picks time of day and traffic.', 'Battle: most points from near misses in 3 minutes.'][n.room.game];
  }
  graphics() {
    const g = save.gfx, own = f => { f(); g.level = 3; }; this.chips(this.head('PICTURE'), ['AUTO', 'SMOOTH', 'FULL'], () => g.pick, i => { if (i === g.pick) return; g.pick = i; g.slow = false; g.detail = g.size = 0; flush(); location.reload(); }, 48, 17);
    const line = (n, names, cur, pick) => { const w = el('two', `<span>${n}</span>`); this.body.append(w); this.rows.push({ head: w }); this.chips(this.rows.at(-1), names, cur, pick, 42, 15, 0, w); };
    if (!LITE) { this.chips(this.head('READY-MADE'), LEVELS, () => g.level, i => { g.level = i; if (i < 3) g.mix = PRESETS[i].slice(); }, 48, 15); this.slide(this.head('SHARPNESS', ' '), () => (g.mix[0] - 40) / 5, v => own(() => g.mix[0] = 40 + v * 5), 12, () => `${g.mix[0]}%`); this.body.lastChild.classList.add('tight');
      for (const [n, names, at, vals] of GFX) line(n, names, () => vals ? Math.max(0, vals.findIndex(v => v >= g.mix[at])) : g.mix[at], i => own(() => g.mix[at] = vals ? vals[i] : i)); }
    line('SHOW FPS', ['OFF', 'ON'], () => save.tips ? 1 : 0, i => save.tips = i);
    this.note = this.row === 0 ? 'Auto picks the best for your device. Smooth is the fast picture for phones and small chips. Full needs a gaming computer. The game loads again.' : this.app.chip();
  }
  settings() {
    const s = save.sound; [['all', 'VOLUME'], ['engine', 'ENGINE'], ['tyres', 'TYRES'], ['wind', 'WIND + ROAD'], ['rain', 'RAIN + TRAFFIC'], ['music', 'MUSIC']].forEach(([k, n]) => { const w = el('vol', `<span>${n}</span><b></b>`); this.body.append(w); const r = { head: w }; this.rows.push(r); this.slide(r, () => Math.round(s[k] / 10), v => { s[k] = v * 10; this.app.sound.volumes(); }, 10, () => `${s[k]}%`, w); w.insertBefore(w.lastChild, w.children[1]); });
    this.chips(this.head('SPEED'), ['KM/H', 'MPH'], () => +save.mph, i => save.mph = !!i, 48, 18); this.chips(this.head('START CAMERA'), CAMS, () => save.camera, i => save.camera = i, 48, 15, 4);
    const r = this.head('YOUR MUSIC', `${this.app.sound.radio.songs.length} SONGS`, { act: () => this.app.pickSongs() }), g = el('chips'), b = el('chip', '<span>ADD YOUR SONGS</span>', 'button'); g.style.cssText = '--c:1;--ht:48;--sz:18'; b.onclick = r.act; g.append(b); this.body.append(g);
  }
}
const REEL = [['1', 'Front bumper'], ['2', 'Front wheel'], ['3', 'Side'], ['4', 'Circle the car'], ['5', 'Drone pull-away'], ['6', 'Drive-by'], ['7', 'Drift follow'], ['8', 'Helicopter'], ['9', 'Long lens'], ['0', 'Automatic cuts'], ['N', 'Slow motion'], ['Y', 'Upright 9:16 for reels'], ['I', 'Focus blur'], ['WHEEL', 'Zoom'], ['R', 'Leave']];
export class Pause {
  constructor(hud, app) { this.app = app; this.row = 0; this.el = el('keep hide', `<h2>PAUSED</h2><div class="list"></div><p>W / S  SELECT        A / D  CHANGE        ENTER  CONFIRM        ESC  RESUME</p><div class="reel"><h4>CINEMATIC CAMERA</h4>${REEL.map(([a, b]) => `<p><b>${a}</b>${b}</p>`).join('')}</div>`); this.el.id = 'pause'; hud.append(this.el); }
  open(on) { this.el.classList.toggle('hide', !on); this.row = 0; if (on) this.draw(); }
  after() { this.app.sound.play('uiclick', { gain: .35 }); store(); this.app.refresh(); if (this.app.paused) this.draw(); }
  draw() {
    const g = save.gfx, A = this.app, R = this.rows = [], add = (name, ic, val, step, act) => R.push({ name, ic, val, step, act }), snd = k => d => { save.sound[k] = lim(save.sound[k] + d * 10, 0, 100); A.sound.volumes(); }; add('RESUME', 'play', '', null, () => A.pause(false)); add('RESTART', 'sun', '', null, () => A.start()); if (!LITE) { add('GRAPHICS', 'screen', LEVELS[g.level], d => { g.level = wrap(g.level + d, 4); if (g.level < 3) g.mix = PRESETS[g.level].slice(); }); add('SHARPNESS', 'camera', `${g.mix[0]}%`, d => { g.mix[0] = lim(g.mix[0] + d * 5, 40, 100); g.level = 3; }); add('SHADOWS', 'sun', SHADE[g.mix[1]], d => { g.mix[1] = wrap(g.mix[1] + d, 4); g.level = 3; }); }
    add('VOLUME', 'sound', `${save.sound.all}%`, snd('all')); add('WIND + ROAD SOUND', 'sound', `${save.sound.wind}%`, snd('wind')); add('SPEED UNITS', 'gauge', save.mph ? 'MPH' : 'KM/H', () => save.mph = !save.mph); if (!LITE) { const [, bn, , bv] = GFX[5], bi = Math.max(0, bv.findIndex(v => v >= g.mix[6])); add('MOTION BLUR', 'blur', bn[bi], d => { g.mix[6] = bv[wrap(bi + d, 3)]; g.level = 3; }); } add('MAIN MENU', 'car', '', null, () => A.toMenu());
    this.el.classList.toggle('cine', !!A.reel?.on); this.el.querySelector('.list').replaceChildren(...R.map((r, i) => { const d = el('pl' + (i === this.row ? ' sel' : ''), `${icon(r.ic)}<span>${r.name}</span>${r.step ? `<button aria-label="less">‹</button><b>${r.val}</b><button aria-label="more">›</button>` : ''}`); d.querySelectorAll('button').forEach((b, k) => b.onclick = e => { e.stopPropagation(); this.row = i; r.step(k ? 1 : -1); this.after(); }); d.onclick = () => { this.row = i; if (r.act) r.act(); this.after(); }; d.onpointerenter = () => { if (this.row !== i) { this.row = i; [...d.parentNode.children].forEach((e, k) => e.classList.toggle('sel', k === i)); } }; return d; }));
  }
  tap(k) { const r = this.rows[this.row]; if (/^(up|down|stickUp|stickDown)$/.test(k)) { this.row = wrap(this.row + (/up$/i.test(k) ? -1 : 1), this.rows.length); this.draw(); } else if ((k === 'less' || k === 'more') && r.step) { r.step(k === 'more' ? 1 : -1); this.after(); } else if (k === 'enter' || k === 'padA') { r.act ? r.act() : r.step?.(1); this.after(); } }
}
