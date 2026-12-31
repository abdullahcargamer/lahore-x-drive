// Which of the two pictures this device gets. LITE: phones, tablets and small built-in graphics chips: light cars, light
// shaders, drawn straight to the screen. Everything else gets the full picture. Decided once, before anything is loaded.
import { save } from './save.js';
export const TOUCH = matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
export const CHIP = (() => { try { const g = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' }), e = g.getExtension('WEBGL_debug_renderer_info'), n = String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)); g.getExtension('WEBGL_lose_context')?.loseContext(); return n; } catch { return ''; } })();
const strong = /NVIDIA|GeForce|RTX|Radeon (RX|Pro)|Intel.*Arc|Apple (M\d|GPU)/i.test(CHIP) && !TOUCH, asked = new URLSearchParams(location.search).get('picture');
export const LITE = asked ? asked === 'light' : save.gfx.pick === 1 ? true : save.gfx.pick === 2 ? false : !strong || save.gfx.slow;
document.documentElement.classList.toggle('lite', LITE); document.documentElement.classList.toggle('touch', TOUCH);
