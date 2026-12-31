// The shape of Canal Road, in metres. Port of SlipRoad.h: road, player, traffic, lamps and bridges all
// read this one height profile, so they always agree.
// Axes for the whole game: x = forward, y = sideways (+ is the canal side, right), z = up.
// scene.js turns that into Three.js axes in one place.

export const PERIOD = 1800;          // one underpass and one flyover
export const CENTRE = 525, HALF_FLAT = 16, RAMP = 80, DEPTH = 5.6;
export const FLY_CENTRE = 1425, FLY_FLAT = 35, FLY_RAMP = 190, FLY_HEIGHT = 9;
export const LANES = 4, LANE_W = 3.7;
export const ROAD_HALF = 8.5;
export const WALL = 8.6;             // inner face of the barrier
export const TILE = 100;

export const laneY = l => (l - (LANES - 1) / 2) * LANE_W;

export function nearestLane(y) {
  return Math.max(0, Math.min(LANES - 1, Math.round(y / LANE_W + (LANES - 1) / 2)));
}

export function wrapped(x, c) {
  const l = x - c;
  return l - Math.round(l / PERIOD) * PERIOD;
}

function hump(d, flat, ramp) {
  const a = Math.abs(d);
  if (a <= flat) return 1;
  if (a >= flat + ramp) return 0;
  return 0.5 + 0.5 * Math.cos(Math.PI * (a - flat) / ramp);
}

function humpSlope(d, flat, ramp) {
  const a = Math.abs(d);
  if (a <= flat || a >= flat + ramp) return 0;
  return -Math.sign(d) * 0.5 * Math.PI / ramp * Math.sin(Math.PI * (a - flat) / ramp);
}

export function height(x) {
  return -DEPTH * hump(wrapped(x, CENTRE), HALF_FLAT, RAMP)
    + FLY_HEIGHT * hump(wrapped(x, FLY_CENTRE), FLY_FLAT, FLY_RAMP);
}

export function slope(x) {
  return -DEPTH * humpSlope(wrapped(x, CENTRE), HALF_FLAT, RAMP)
    + FLY_HEIGHT * humpSlope(wrapped(x, FLY_CENTRE), FLY_FLAT, FLY_RAMP);
}

export const pitch = x => Math.atan(slope(x));        // radians, nose up positive

export const inUnderpass = x => Math.abs(wrapped(x, CENTRE)) < HALF_FLAT + RAMP;
export const onFlyover = x => Math.abs(wrapped(x, FLY_CENTRE)) < FLY_FLAT + FLY_RAMP;

const frac = v => v - Math.floor(v);
const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

// 0..1: worn tarmac. Most of the road is smooth; now and then a stretch of 50 to 160 m is patched.
export function rough(x) {
  const cell = 210, c = Math.floor(x / cell);
  let out = 0;
  for (let k = c - 1; k <= c + 1; k++) {
    const n = ((k % 4096) + 4096) % 4096;
    const h = (a, b) => frac(Math.abs(Math.sin(n * a + b)) * 43758.547);
    if (h(12.9898, 0.7) > 0.46) continue;
    const mid = (k + 0.2 + 0.6 * h(78.233, 1.3)) * cell;
    const half = 25 + 55 * h(39.346, 2.1);
    const d = Math.abs(x - mid);
    if (d < half) out = Math.max(out, (0.55 + 0.45 * h(26.651, 0.2)) * smooth(Math.min(1, (half - d) / 12)));
  }
  return out;
}

// Height of the bumps under a tyre, metres (about +-2.5 cm). Left and right wheels meet different bumps.
export function bump(x, y) {
  const k = rough(x);
  if (k <= 0) return 0;
  const l = x % PERIOD, s = y > 0 ? 0.5 + 0.11 * y : 0.11 * y;
  return 0.01 * k * (1.25 * Math.sin(l * 0.209 + s * 2.6)
    + 0.75 * Math.sin(l * 0.471 + 1.7 + s * 4) + 0.45 * Math.sin(l * 1.26 + s * 7));
}

// Things that repeat along the road (from configure_scenery): every N tiles, at tile `phase`, `at` metres in.
export const FEATURES = {
  gantryA:    { every: 4,  phase: 1, at: 60 },
  gantryB:    { every: 12, phase: 4, at: 75 },
  checkpoint: { every: 20, phase: 9, at: 75 },
  speedTrap:  { every: 15, phase: 2, at: 65 },
};

// The feature crossed while moving from x0 to x1, or null.
export function crossed(name, x0, x1) {
  const f = FEATURES[name], step = f.every * TILE, first = f.phase * TILE + f.at;
  const at = first + Math.ceil((x0 - first) / step) * step;
  return at >= x0 && at < x1 ? at : null;
}

export function nextFeature(name, x) {
  const f = FEATURES[name], step = f.every * TILE, first = f.phase * TILE + f.at;
  return first + Math.ceil((x - first) / step) * step;
}
