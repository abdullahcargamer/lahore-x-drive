// Keyboard, gamepad and touch. Held controls are read as numbers, taps are sent to one listener as names.
import { toward } from './drivetrain.js';
// The browser is asked for gamepads only after one was plugged in or used
let pads = false; addEventListener('gamepadconnected', () => { pads = true; });
export const KEYS = { KeyV: 'camera', Escape: 'pause', KeyP: 'pause', KeyM: 'menu', KeyU: 'hud', KeyL: 'lights', KeyQ: 'left', KeyE: 'right', KeyX: 'hazard', KeyK: 'cruise', KeyG: 'sport', KeyB: 'traction', KeyJ: 'strobes', KeyR: 'reel', KeyO: 'photo', KeyH: 'jump', KeyT: 'radio', Period: 'song+', BracketRight: 'song+', Comma: 'song-', BracketLeft: 'song-', Equal: 'loud+', NumpadAdd: 'loud+', PageUp: 'loud+', Minus: 'loud-', NumpadSubtract: 'loud-', PageDown: 'loud-', Enter: 'enter', NumpadEnter: 'enter', KeyN: 'slowmo', KeyY: 'tall', KeyI: 'blur', Backspace: 'back', Delete: 'back',
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'less', ArrowRight: 'more', KeyW: 'up', KeyS: 'down', KeyA: 'less', KeyD: 'more', ...Object.fromEntries([...Array(10)].map((_, i) => [`Digit${i}`, `shot${i}`])) };
const PAD = ['nitro', 'back', 'horn', 'camera', null, null, null, null, 'menu', 'pause', 'lights', 'sport', 'up', 'down', 'less', 'more'];
export class Input {
  constructor(tap) {
    this.tap = tap; this.down = new Set(); this.touch = {}; this.steer = 0; this.pad = []; this.state = { throttle: 0, brake: 0, steer: 0, nitro: false, handbrake: false, horn: false, flash: false, look: false }; this.typing = null;
    addEventListener('keydown', e => {
      if (this.typing) { if (this.typing(e)) e.preventDefault(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (/^(Arrow|Space|Page|Tab|Backspace)/.test(e.code)) e.preventDefault();
      if (e.repeat) { if (/^(Arrow|Equal|Minus)/.test(e.code)) tap(KEYS[e.code], true, e); return; }
      this.down.add(e.code); if (KEYS[e.code]) tap(KEYS[e.code], false, e);
    });
    addEventListener('keyup', e => { this.down.delete(e.code); if (e.code === 'KeyR') tap('reelUp'); });
    addEventListener('blur', () => { this.down.clear(); for (const k in this.touch) this.touch[k] = false; });
  }
  on(...k) { return k.some(c => this.down.has(c)); }
  read(dt) {
    const s = this.state, t = this.touch; let left = this.on('KeyA', 'ArrowLeft') || t.left ? 1 : 0, right = this.on('KeyD', 'ArrowRight') || t.right ? 1 : 0;
    s.throttle = this.on('KeyW', 'ArrowUp') || t.gas ? 1 : 0; s.brake = this.on('KeyS', 'ArrowDown') || t.brake ? 1 : 0; s.steer = right - left; s.nitro = this.on('ShiftLeft', 'ShiftRight') || !!t.nitro; s.handbrake = this.on('Space') || !!t.drift; s.horn = this.on('KeyZ') || !!t.horn; s.flash = this.on('KeyF'); s.look = this.on('KeyC');
    const p = pads && [...(navigator.getGamepads?.() || [])].find(g => g && g.connected && g.buttons.length > 9);
    if (p) {
      const b = i => p.buttons[i]?.value || 0, a = p.axes[0] || 0, dead = Math.abs(a) < .12 ? 0 : (Math.abs(a) - .12) / .88 * Math.sign(a);
      s.throttle = Math.max(s.throttle, b(7)); s.brake = Math.max(s.brake, b(6)); if (dead) s.steer = Math.sign(dead) * Math.abs(dead) ** 1.4; s.nitro ||= b(0) > .5; s.handbrake ||= b(5) > .5; s.horn ||= b(2) > .5; s.look ||= b(4) > .5;
      PAD.forEach((n, i) => { const on = b(i) > .5; if (on && !this.pad[i] && n && !['horn'].includes(n)) this.tap(n === 'nitro' ? 'padA' : n, false); this.pad[i] = on; });
      const go = Math.abs(p.axes[1]) > .6 ? Math.sign(p.axes[1]) : 0; if (go && go !== this.stick) this.tap(go > 0 ? 'stickDown' : 'stickUp'); this.stick = go;
    }
    return s;
  }
}
