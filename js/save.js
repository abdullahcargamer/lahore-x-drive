// What the game remembers between visits. Kept only in this browser (localStorage); nothing is sent anywhere.
import { CARS } from './cars-data.js';
const KEY = 'lahore-x-drive-1';
const fresh = () => ({ cash: 50000, earned: 0, best: {}, bestKm: {}, car: 0, mode: 0, time: 0, traffic: 1, paint: {}, rim: {}, wheel: {}, up: {}, setup: {}, glow: { on: false, hsv: [212, .94, .96], strobes: false },
  plate: { style: 0, text: 'LEB-18-4821' }, gfx: { v: 2, pick: 0, slow: false, level: 2, mix: [100, 3, 2, 3, 3, 3, 3], detail: 0, size: 0 }, sound: { all: 80, engine: 80, tyres: 70, wind: 70, rain: 70, music: 60 }, mph: false, camera: 1, tips: 0, name: 'DRIVER' });
export const save = fresh();
try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'), d = fresh(); if (s.gfx?.v !== 2) delete s.gfx; for (const k in d) if (s[k] !== undefined && typeof s[k] === typeof d[k]) save[k] = d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]) ? { ...d[k], ...s[k] } : s[k]; } catch { /* a damaged save starts fresh */ }
for (const [k, n] of [['car', CARS.length], ['mode', 4], ['time', 4], ['traffic', 4], ['camera', 7]]) if (!(save[k] >= 0 && save[k] < n)) save[k] = fresh()[k];
let timer = 0;
export function store() { clearTimeout(timer); timer = setTimeout(flush, 250); }
export function flush() { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private window: play on without saving */ } }
addEventListener('pagehide', flush);

export const COSTS = [25000, 60000, 120000];
export const FINISH = [['GLOSS', 0], ['METALLIC', 1], ['PEARL', 2], ['MATTE', 3], ['CHROME', 5]];
export const HUES = [0, 18, 40, 54, 95, 145, 182, 212, 262, 325];
export const SWATCHES = [[.94, .96], [.90, .50], [.40, .96]].flatMap(([s, v]) => HUES.map(h => [h, s, v])).concat([.97, .86, .74, .62, .50, .38, .27, .17, .09, .02].map(v => [0, 0, v]));
const FIRST = [[212, .94, .96, 1], [0, 0, .97, 0], [54, .94, .96, 0], [0, 0, .09, 1], [212, .9, .5, 1], [0, .94, .96, 0], [0, 0, .97, 2], [0, 0, .27, 1], [0, 0, .74, 1], [0, .94, .96, 0], [0, 0, .97, 0], [182, .4, .96, 1], [0, 0, .09, 1], [145, .9, .5, 1], [0, 0, .5, 1], [262, .9, .5, 1], [18, .94, .96, 0], [40, .94, .96, 1]];
export const paintOf = i => save.paint[CARS[i].id] || FIRST[i % FIRST.length];
export const setupOf = i => ({ tint: 1, ride: 0, sport: false, tcsOff: false, ...(save.setup[CARS[i].id] || {}) });
export const upOf = i => save.up[CARS[i].id] || [0, 0, 0, 0];
export function hsv(h, s, v) { const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; }
export const linear = c => c.map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
export const css = (h, s, v) => `rgb(${hsv(h, s, v).map(x => Math.round(x * 255)).join(' ')})`;
export function colourName([h, s, v]) {
  if (s < .12) return v > .92 ? 'WHITE' : v > .7 ? 'SILVER' : v > .42 ? 'GREY' : v > .14 ? 'GRAPHITE' : 'BLACK';
  if (v < .14) return 'BLACK';
  const n = h < 10 || h >= 345 ? 'RED' : h < 28 ? 'ORANGE' : h < 48 ? 'GOLD' : h < 68 ? 'YELLOW' : h < 160 ? 'GREEN' : h < 195 ? 'TEAL' : h < 245 ? 'BLUE' : h < 290 ? 'PURPLE' : 'PINK';
  return (v < .6 ? 'DEEP ' : s < .55 ? 'SOFT ' : '') + n;
}
export const level = () => { const l = Math.floor(Math.sqrt(save.earned / 5000)); return { level: 1 + l, part: (save.earned - l * l * 5000) / ((2 * l + 1) * 5000) }; };
export const money = n => Math.round(n).toLocaleString('en-US');
