// Driving with a friend: two browsers talk straight to each other (WebRTC). No account and no server:
// one makes an invitation code, the other answers with a code. Both must be on the same Wi-Fi or network.
// The host's traffic is the real one; the guest sees the same cars.
import { CARS } from './cars-data.js';
import { height } from './road.js';
import { unwind } from './vehicle.js';
const squeeze = async (t, C) => { const s = new Blob([t]).stream().pipeThrough(new C('deflate-raw')); return new Uint8Array(await new Response(s).arrayBuffer()); };
const pack = async o => { const b = await squeeze(JSON.stringify(o), CompressionStream); let s = ''; for (const c of b) s += String.fromCharCode(c); return 'LXD' + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unpack = async t => { t = t.replace(/\s/g, ''); if (!t.startsWith('LXD')) throw new Error('That is not a Lahore x Drive code'); const b = Uint8Array.from(atob(t.slice(3).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); return JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()); };
const num = (v, a, b, d = 0) => Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d;
export const GAMES = ['CRUISE', 'RACE', 'BATTLE'];
export const RACE_GOAL = 5, BATTLE_S = 180;
export class Net {
  constructor(on) { this.on = on; this.role = 'off'; this.state = 'off'; this.reset(); }
  reset() { this.them = null; this.look = null; this.lastHeard = 0; this.sendAt = 0; this.lookAt = 0; this.clock = 0; this.room = { game: 0, time: 0, traffic: 1, go: 0 }; this.seenGo = 0; this.result = 0; this.traf = new Map(); this.sent = 0; }
  get live() { return this.state === 'on'; }
  peer() {
    this.stop(true); const p = this.pc = new RTCPeerConnection({ iceServers: [] });
    p.onconnectionstatechange = () => { if (this.pc !== p) return; if (['failed', 'closed', 'disconnected'].includes(p.connectionState) && this.state === 'on') { this.state = 'lost'; this.them = null; this.on('lost'); } };
    return p;
  }
  gather(p) { return new Promise(r => { if (p.iceGatheringState === 'complete') return r(); const t = setTimeout(r, 2500); p.addEventListener('icegatheringstatechange', () => { if (p.iceGatheringState === 'complete') { clearTimeout(t); r(); } }); }); }
  open(ch) { this.ch = ch; ch.onopen = () => { this.state = 'on'; this.lookAt = 0; this.on('join'); }; ch.onclose = () => { if (this.ch === ch && this.state === 'on') { this.state = 'lost'; this.them = null; this.on('lost'); } }; ch.onmessage = e => { if (typeof e.data === 'string' && e.data.length < 20000) { let m; try { m = JSON.parse(e.data); } catch { return; } this.hear(m); } }; }
  async host() { const p = this.peer(); this.role = 'host'; this.state = 'inviting'; this.open(p.createDataChannel('road', { ordered: false, maxRetransmits: 2 })); await p.setLocalDescription(await p.createOffer()); await this.gather(p); return pack({ t: 'o', s: p.localDescription.sdp }); }
  async join(code) { const o = await unpack(code); if (o.t !== 'o') throw new Error('Paste the code from HOST A GAME here'); const p = this.peer(); this.role = 'join'; this.state = 'answering'; p.ondatachannel = e => this.open(e.channel); await p.setRemoteDescription({ type: 'offer', sdp: o.s }); await p.setLocalDescription(await p.createAnswer()); await this.gather(p); return pack({ t: 'a', s: p.localDescription.sdp }); }
  async accept(code) { const o = await unpack(code); if (o.t !== 'a' || this.role !== 'host' || !this.pc) throw new Error('Paste the answer code from your friend here'); await this.pc.setRemoteDescription({ type: 'answer', sdp: o.s }); }
  stop(quiet) { try { this.ch?.close(); this.pc?.close(); } catch { /* already closed */ } this.ch = this.pc = null; this.role = this.state = 'off'; this.reset(); if (!quiet) this.on('off'); }
  send(o) { if (this.ch?.readyState === 'open' && this.ch.bufferedAmount < 60000) this.ch.send(JSON.stringify(o)); }

  hear(m) {
    this.lastHeard = performance.now();
    if (m.k === 'c') {                                         // their car
      const a = m.a; if (!Array.isArray(a) || a.length < 14) return; const t = { x: num(a[0], -1e5, 1e8), y: num(a[1], -9, 9), yaw: num(a[2], -7, 7), vy: num(a[3], -60, 60), kmh: num(a[4], -60, 500), wheel: num(a[5], -1, 1), rpm: num(a[6], 0, 12000), flags: num(a[7], 0, 65535) | 0, score: num(a[8], 0, 1e9), km: num(a[9], 0, 1e6), fin: num(a[10], 0, 1e6), go: num(a[11], 0, 1e6) | 0, throttle: num(a[12], 0, 1), slide: num(a[13], 0, 1) };
      const o = this.them; if (o) { const px = o.x - t.x, py = o.y - t.y; t.ex = Math.abs(px) < 25 ? px : 0; t.ey = Math.abs(py) < 4 ? py : 0; t.eyaw = Math.abs(px) < 25 ? unwind(o.yaw - t.yaw) : 0; } else t.ex = t.ey = t.eyaw = 0; t.age = 0; t.bx = t.x; t.by = t.y; t.byaw = t.yaw; this.them = t;
    } else if (m.k === 'l' && m.l) { const l = m.l, col = (c, d) => Array.isArray(c) && c.length === 4 ? c.map(v => num(v, 0, 5)) : d; const car = CARS.findIndex(c => c.id === l.car); this.look = { name: String(l.name || 'FRIEND').toUpperCase().replace(/[^A-Z0-9 _-]/g, '').slice(0, 12) || 'FRIEND', car: car < 0 ? 0 : car, paint: col(l.paint, [.7, .7, .7, 0]), rim: l.rim?.[0] < 0 ? [-1, 0, 0, 0] : col(l.rim, [-1, 0, 0, 0]), tint: num(l.tint, 0, 1), wheel: num(l.wheel, -1, 35, -1) | 0 }; this.on('look'); }
    else if (m.k === 'r' && this.role === 'join') { const r = m.r || {}; this.room = { game: num(r.game, 0, 2) | 0, time: num(r.time, 0, 3) | 0, traffic: num(r.traffic, 0, 3) | 0, go: num(r.go, 0, 1e6) | 0 }; this.on('room'); }
    else if (m.k === 't' && this.role === 'join' && Array.isArray(m.t)) { this.trafX = num(m.x, -1e5, 1e8); this.trafT = performance.now(); this.pending = m.t.slice(0, 80); this.rings = (m.g || []).slice(0, 12).map(r => ({ x: num(r[0], -1e5, 1e8), lane: num(r[1], 0, 3) | 0 })); }
    else if (m.k === 'e') this.on('event', m);
  }

  // me: the numbers of my car; traffic only from the host
  tick(dt, me, look, traffic) {
    if (!this.live) return; const now = performance.now(); if (now - this.lastHeard > 8000 && this.lastHeard) { this.state = 'lost'; this.them = null; this.on('lost'); return; }
    if ((this.sendAt -= dt) <= 0) { this.sendAt = 1 / 30; this.sent++; this.send({ k: 'c', a: me }); if (this.role === 'host' && traffic && this.sent % 3 === 0) { const X = Math.round(me[0]), near = this.them ? this.them.x : me[0]; this.send({ k: 't', x: X, t: traffic.active.filter(c => !c.racer && (Math.abs(c.x - near) < 620 || Math.abs(c.x - me[0]) < 200)).slice(0, 80).map(c => [c.slot, c.gen % 1000, c.model, c.paint, (c.brakeLit ? 1 : 0) | (c.sigL ? 2 : 0) | (c.sigR ? 4 : 0) | (c.high ? 8 : 0) | (c.wrecked ? 16 : 0) | (c.hazard ? 32 : 0), +(c.x - X).toFixed(2), +c.y.toFixed(2), +c.kmh.toFixed(1), +c.vy.toFixed(2), +c.yaw.toFixed(3)]), g: traffic.rings.slice(0, 12).map(r => [Math.round(r.x), r.lane]) }); } }
    if ((this.lookAt -= dt) <= 0) { this.lookAt = 2; this.send({ k: 'l', l: look }); if (this.role === 'host') this.send({ k: 'r', r: this.room }); }
    const t = this.them; if (t) { t.age += dt; const k = Math.exp(-6 * dt); t.ex *= k; t.ey *= k; t.eyaw *= k; const a = Math.min(t.age, .6); t.x = t.bx + t.kmh / 3.6 * Math.cos(t.byaw) * a + t.ex; t.y = Math.max(-8, Math.min(8, t.by + t.vy * a + t.ey)); t.yaw = t.byaw + t.eyaw; t.z = height(t.x); }
  }
  gap(x) { return this.them ? this.them.x - x : 0; }

  // On the guest's screen the traffic object keeps its shape, but its cars come from the host.
  takeTraffic(T, dt) {
    const m = this.pending; if (m) {
      this.pending = null; const seen = new Set(), late = Math.min(.25, (performance.now() - this.trafT) / 1000);
      for (const a of m) { if (!Array.isArray(a)) continue; const slot = num(a[0], 0, T.pool.length - 1) | 0, gen = num(a[1], 0, 999) | 0, model = num(a[2], 0, CARS.length - 1) | 0, c = T.pool[slot]; seen.add(slot); const x = this.trafX + num(a[5], -5000, 5000), y = num(a[6], -9, 9), kmh = num(a[7], 0, 400);
        if (!c.active || c.netGen !== gen || c.model !== model) { if (!c.active) T.active.push(c); T.setup(c, model, num(a[3], 0, 11) | 0, 0, x, kmh); c.netGen = gen; c.nx = c.ny = 0; } else { c.nx = Math.abs(c.x - x) < 20 ? c.x - x - kmh / 3.6 * late : 0; c.ny = c.y - y; }
        const b = num(a[4], 0, 63) | 0; Object.assign(c, { bx: x + kmh / 3.6 * late, by: y, kmh, vy: num(a[8], -30, 30), yaw: num(a[9], -7, 7), brakeLit: !!(b & 1), sigL: !!(b & 2), sigR: !!(b & 4), high: !!(b & 8), wrecked: !!(b & 16), hazard: !!(b & 32), lane: Math.max(0, Math.min(3, Math.round(y / 3.7 + 1.5))) }); c.target = c.lane; }
      for (let i = T.active.length - 1; i >= 0; i--) if (!seen.has(T.active[i].slot)) T.release(i); T.rings = this.rings || [];
    }
    for (const c of T.active) { const k = Math.exp(-7 * dt); c.nx = (c.nx || 0) * k; c.ny = (c.ny || 0) * k; c.bx += c.kmh / 3.6 * dt; c.by += c.vy * dt; c.x = c.bx + c.nx; c.y = Math.max(-8, Math.min(8, c.by + c.ny)); c.z = height(c.x); c.blink += dt; }
  }
}
