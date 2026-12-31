// What stands where along Canal Road. Port of configure_scenery + AHighwayStreamer::PlaceTile, in metres.
// No graphics in here, so it can be tested on its own.
import { CENTRE, FLY_CENTRE, HALF_FLAT, RAMP, FLY_FLAT, FLY_RAMP, TILE, height, wrapped } from './road.js';
import { Stream } from './noise.js';

const S = (model, per, band, size, side, shadow, cull = 420, o = {}) => ({ model, per, band, size, side, shadow, cull, yaw: 0, ...o });
const F = (model, every, phases, xs, y, side, o = {}) => ({ model, every, phases, xs, y, side, size: [1, 1], yaw: 5, cull: 1e9, ...o });
const R = 1, L = -1;
export const SETS = [
  S('Tree_Shisham', 2.6, [11.1, 14], [.85, 1.12], R, 1), S('Tree_Safeda', 1.5, [11.2, 14.2], [.8, 1.1], R, 1), S('Tree_Gulmohar', .7, [11.3, 13.8], [.85, 1.1], R, 1),
  S('Tree_Willow', 1.5, [15.7, 16.8], [.9, 1.2], R, 1, 420, { z: -.15 }), S('Tree_Willow', 1.6, [41.8, 42.9], [.9, 1.25], R, 0, 420, { z: -.15 }), S('Tree_Shisham2', 2.6, [44, 47.8], [.85, 1.15], R, 0),
  S('Tree_Safeda', 1.2, [44, 48], [.85, 1.1], R, 0), S('Tree_Peepal', .8, [69.5, 72], [.8, 1], R, 0), S('Tree_Shisham', 3, [69, 72.5], [.85, 1.15], R, 0), S('Tree_Shisham2', 3.2, [92, 125], [1, 1.4], R, 0),
  S('Tree_Shisham', 2.4, [11.3, 14.5], [.85, 1.12], L, 1), S('Tree_Shisham2', 1.8, [12, 19], [.85, 1.1], L, 1), S('Tree_Peepal', .7, [15, 19], [.75, 1], L, 1), S('Tree_Gulmohar', .9, [11.4, 17], [.85, 1.1], L, 1),
  S('Tree_Safeda', 1.6, [13, 19.5], [.85, 1.15], L, 1), S('Tree_Shisham', 1.3, [24.2, 27], [.7, .9], L, 0), S('Tree_Shisham2', 4.2, [54, 76], [1, 1.45], L, 0), S('Tree_Peepal', 1.4, [56, 80], [1, 1.35], L, 0), S('Tree_Safeda', 2, [54, 90], [1, 1.4], L, 0),
  S('Bush', 5, [9.6, 14.2], [.7, 1.4], R, 0, 140), S('Bush_Flower', 2.6, [9.8, 14.2], [.8, 1.4], R, 0, 160), S('Bush', 5, [10, 20.5], [.7, 1.5], L, 0, 140), S('Bush_Flower', 3, [10, 21], [.8, 1.5], L, 0, 160),
  S('Hedge', 4, [21.1, 21.5], [.9, 1.15], L, 0, 200, { yaw: 4 }),
  F('Wall_A', 6, [0, 4], [0], 22.5, L), F('Wall_B', 6, [1], [0], 22.5, L), F('Wall_C', 6, [3], [0], 22.5, L),
  F('House_A', 6, [0, 3], [3, 53], 33.5, L, { cull: 600 }), F('House_B', 6, [0, 1, 4], [27, 77], 34, L, { cull: 600 }), F('House_C', 6, [1, 4], [2.5, 52], 33, L, { cull: 600 }),
  F('Plaza_A', 6, [2], [4], 28.5, L), F('Plaza_B', 6, [2], [45], 29, L), F('Plaza_A', 6, [5], [6], 29.5, L), F('House_A', 6, [5], [56], 33.5, L, { cull: 600 }),
  F('Wall_A', 6, [1, 4], [100], 73.5, R), F('Wall_C', 6, [0, 3], [100], 73.5, R), F('House_B', 6, [0, 3], [22, 72], 84, R, { cull: 600 }), F('House_A', 6, [1, 4], [47, 97], 84, R, { cull: 600 }), F('Plaza_B', 6, [2, 5], [35, 85], 79, R),
  S('Office_A', .35, [130, 240], [1, 1.5], 0, 0, 1e9, { yaw: 2 }), S('Office_B', .3, [140, 260], [1, 1.6], 0, 0, 1e9, { yaw: 2 }),
  S('Billboard', .6, [21, 25], [1, 1], L, 0, 300, { yaw: 3, variants: 8 }), S('Billboard', .35, [69, 73], [1, 1], R, 0, 300, { yaw: 3, variants: 8 }),
  // these stand in the desktop's own order: the place in this list is part of every random number
  F('Gantry', 4, [1], [60], 0, 0, { yaw: 4, variants: 3, road: 1, size: [.8, 1.2] }), F('Overpass', 18, [5], [25], 0, 0, { yaw: 4 }), F('Flyover', 18, [14], [25], 0, 0, { yaw: 4 }),
  F('Gantry', 12, [4], [75], 0, 0, { yaw: 4, variants: 3, road: 1, size: [.8, 1.2] }), F('Gantry', 20, [9], [75], 0, 0, { yaw: 4, variants: 1, fixed: 3, road: 1, size: [.8, 1.2] }), F('SpeedCamera', 15, [2], [65], 11.5, L, { yaw: 4, trap: 1, size: [.8, 1.2] }),
];
export const mod = (a, n) => ((a % n) + n) % n;
export const isDip = x0 => Math.abs(wrapped(x0 + TILE / 2, CENTRE)) < HALF_FLAT + RAMP + TILE / 2;
export const isFly = x0 => Math.abs(wrapped(x0 + TILE / 2, FLY_CENTRE)) < FLY_FLAT + FLY_RAMP + TILE / 2;

// Everything on tile `index`: [set number, x, y, z, yaw, scale, variant, random]. bounds(model) = [x min, x max] of the model.
export function placeTile(index, bounds) {
  const out = [], x0 = index * TILE, dip = isDip(x0), fly = isFly(x0);
  SETS.forEach((s, k) => {
    const R = new Stream(index * 7919 + k * 104729 + 17), range = (a, b) => R.range(a, b), here = out.length;
    const make = (x, y, side) => {
      const size = range(...s.size); R.frac();          // the second number is the desktop's height factor, always 1
      const yaw = s.yaw === 0 ? range(0, 2 * Math.PI) : s.yaw === 2 ? R.int(0, 3) * Math.PI / 2 : s.yaw === 3 ? range(-Math.PI / 18, Math.PI / 18) : s.yaw === 5 && side > 0 ? Math.PI : 0;
      const h = height(x0 + x), fromRoad = Math.min(Math.abs(y), Math.abs(y - 58));
      if (s.every && Math.abs(y) > 20) {                 // buildings keep clear of the cross streets
        const [a, b] = bounds(s.model), xa = yaw > 1.57 ? x - b * size : x + a * size, xb = yaw > 1.57 ? x - a * size : x + b * size;
        for (const c of [FLY_CENTRE, CENTRE]) if (Math.abs(wrapped(x0 + (xa + xb) / 2, c)) < (xb - xa) / 2 + (c === CENTRE ? 18 : 10)) return;
      }
      if (fly && !s.road && !s.every) {                  // nothing grows through the flyover
        if (fromRoad < 10 + Math.min(Math.max(h * .9, 0), 6.2)) return;
        if (Math.abs(wrapped(x0 + x, FLY_CENTRE)) < 15 && Math.abs(y) < 90) return;
      }
      if (dip && !s.every && fromRoad < 10.5) return;
      if (s.trap && h > 0) y = Math.sign(y) * 9.45;
      out.push([k, x0 + x, y, (s.z || 0) + (s.road || (s.trap && h > 0) ? h : 0), yaw, size, s.fixed ?? 0, new Stream(out.length * 7919 + index * 104729).frac()]);
    };
    if (s.every) {
      if (!s.phases.some(p => mod(index - p, s.every) === 0)) return;
      for (const x of s.xs) if (s.y === 0) make(x, 0, 1); else make(x, s.side * s.y, s.side);
    } else for (const side of [1, -1]) {
      if (s.side && s.side !== side) continue;
      const n = Math.floor(s.per) + (R.frac() < s.per % 1 ? 1 : 0);
      for (let i = 0; i < n; i++) { const y = side * range(...s.band); make(range(0, TILE), y, side); }      // sideways first: the order the desktop's compiler works in
    }
    if (s.variants && s.fixed === undefined) for (let i = here; i < out.length; i++) out[i][6] = R.int(0, s.variants - 1);
  });
  return out;
}
export const ZONES = ['THOKAR NIAZ BAIG', 'JOHAR TOWN', 'FAISAL TOWN', 'FEROZEPUR ROAD UNDERPASS', 'JAIL ROAD', 'MALL ROAD UNDERPASS', 'DHARAMPURA', 'HARBANSPURA'];
const hash32 = x => { x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b); x ^= x >>> 16; return x >>> 0; };
export function zoneAt(x) {
  const z = Math.floor(Math.floor(x / TILE) / 25), n = ZONES.length, raw = k => k <= 0 ? 0 : hash32(Math.imul(k, 2654435761) + 977 | 0) % n;
  if (z <= 0) return 0;
  return raw(z) === raw(z - 1) ? (raw(z) + 1) % n : raw(z);
}
// Festival bulbs of the 18 pieces of road the desktop uses in turn: [x, k along the string, colour, brightness].
export function strings(i) {
  const R = new Stream(i * 131 + 7), out = [];
  for (let c = 0; c < 3; c++) { const at = out.length; for (let s = 0; s < 6; s++) { const x = (s + .5) * TILE / 6 + R.range(-1.5, 1.5); for (let b = c; b < 34; b += 3) { const k = (b + .5) / 34; out.push([x + (k - .5) * 1.2, k, c, 0]); } } for (let j = at; j < out.length; j++) out[j][3] = R.range(.035, .07); }
  return out;
}
