// Engine, gearbox and tyre-force model. Port of the drivetrain half of ASlipCar::UpdateDriving.
// Pure functions and plain state: no Three.js, no DOM, so it runs in Node tests as it runs in the game.

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const toward = (v, to, step) => v < to ? Math.min(to, v + step) : Math.max(to, v - step);
export const ease = (v, to, dt, k) => v + (to - v) * clamp(dt * k, 0, 1);   // Unreal's FInterpTo

export const G = 9.81;
const TAU = Math.PI * 2;

export const rpmAt = (car, kmh, ratio) => Math.abs(kmh) / 3.6 / car.wheelR * ratio * car.final * 60 / TAU;

export function engineTorque(car, rpm, powerW) {
  const rise = clamp(0.5 + 0.5 * (rpm - car.idle) / Math.max(car.tq_rpm - car.idle, 1), 0.5, 1);
  const omega = Math.max(rpm, 1000) * TAU / 60;
  const t = Math.min(car.nm * rise, powerW / omega);
  return rpm > car.redline ? t * 0.15 : t;             // rev limiter
}

export function newGearbox(car) {
  return { gear: 1, rpm: car.idle, shift: 0, limiter: 0, reverseArmed: false, events: [] };
}

// Speed at the red line in each gear, for the HUD and the sound.
export function gearTops(car) {
  return car.cvt ? [car.top] : car.ratios.map(r => car.redline / Math.max(rpmAt(car, 1, r), 1e-3));
}

// A real automatic: hold the brake and the car stops and stays stopped. Let go, press again: reverse.
// Returns the pedals as the engine sees them (swapped in reverse).
export function selectDirection(box, kmh, throttle, brake) {
  const stopped = Math.abs(kmh) < 1;
  if (box.gear >= 1) {
    if (!stopped) box.reverseArmed = false;
    else if (brake < 0.1) box.reverseArmed = true;
    if (box.reverseArmed && stopped && brake > 0.3 && throttle < 0.1) { box.gear = -1; box.reverseArmed = false; }
  } else if (throttle > 0.1 && kmh > -2 && (brake < 0.1 || throttle > 0.4)) box.gear = 1;
  return box.gear === -1 ? [brake, throttle] : [throttle, brake];
}

// Picks the gear and moves the revs. `wheelKmh` is what the gearbox feels: the driven wheels, not the car.
// `hold` stops upshifts (a long slide or a doughnut). Returns the ratio in use.
export function stepGearbox(box, car, dt, wheelKmh, throttle, sport, hold = false) {
  const n = car.cvt ? 1 : car.ratios.length;
  const shiftTime = car.shift * (sport ? 0.55 : 1);
  box.events.length = 0;

  if (!car.cvt && box.gear >= 1 && box.shift <= 0) {
    box.gear = clamp(box.gear, 1, n);
    const now = rpmAt(car, wheelKmh, car.ratios[box.gear - 1]);
    const up = car.redline * lerp(sport ? 0.72 : 0.5, sport ? 0.98 : 0.96, clamp(throttle * 1.15, 0, 1));
    if (box.gear < n && now > up && throttle > 0.05 && !hold) {
      box.gear++; box.shift = shiftTime;
      box.events.push(sport && throttle > 0.7 ? 'crack' : 'shift');
    } else if (box.gear > 1) {
      const lower = rpmAt(car, wheelKmh, car.ratios[box.gear - 2]);
      if ((throttle > 0.85 && lower < car.redline * 0.86) || now < car.idle * 1.45) {
        box.gear--; box.shift = shiftTime * 0.7;
        box.events.push(sport ? 'blip' : 'down');
      }
    }
  }
  box.shift = Math.max(0, box.shift - dt);

  let ratio = box.gear === -1 ? car.ratios[0] * 1.1 : car.ratios[clamp(box.gear, 1, n) - 1];
  let target;
  if (car.cvt && box.gear >= 1) {
    // Floored it holds the engine near peak power; cruising it lets the revs fall.
    const [low, high] = car.ratios;
    const want = lerp(car.idle + 700, car.redline * 0.85, Math.pow(throttle, 0.8));
    target = clamp(want, rpmAt(car, wheelKmh, high),
      Math.max(rpmAt(car, wheelKmh, low), car.idle, rpmAt(car, wheelKmh, high)));
    ratio = clamp(target / Math.max(rpmAt(car, wheelKmh, 1), 1), high, low);
  } else {
    const wheel = rpmAt(car, wheelKmh, ratio);
    const slipping = box.gear === 1 && throttle > 0.2 && wheel < car.tq_rpm;     // clutch or converter
    target = Math.max(car.idle + throttle * (box.shift > 0 ? 0 : 500), wheel,
      slipping ? lerp(car.idle, car.tq_rpm * 1.1, throttle) : 0);
  }
  box.rpm = clamp(ease(box.rpm, target, dt, box.shift > 0 ? 24 : 18), car.idle * 0.9, car.redline * 1.02);
  if (!car.cvt && throttle > 0.6 && box.rpm > car.redline * 0.995) {
    box.limiter += dt;
    if (box.limiter % 0.1 < dt) box.rpm -= car.redline * 0.04;                   // the ECU cuts, the revs bounce
  }
  return ratio;
}

// Forces in newtons -> what the car does. `up` holds the four upgrade levels: engine, tyres, nitro, weight.
export function forces(car, box, o) {
  const up = o.up || [0, 0, 0, 0];
  const mass = Math.max(car.mass, 400) * (1 - 0.04 * up[3]);
  const power = car.kw * 1000 * (o.sport ? 1.08 : 1) * (1 + 0.07 * up[0]);
  const v = Math.abs(o.kmh) / 3.6;
  let drive = 0;
  if (box.shift <= 0 || car.cvt)
    drive = engineTorque(car, box.rpm, power) * o.ratio * car.final * 0.88 / car.wheelR * o.throttle;
  if (o.nitro) drive += 0.4 * power / Math.max(v, 8);                            // +40 % on the bottle
  const raw = drive;
  const traction = mass * G * car.traction * (1.05 + 0.22 * Math.min(o.warm || 0, 1));
  const launch = !o.freeRear && v < 14 && box.gear >= 1
    && (drive > traction || ((o.burn || 0) > 0.15 && o.throttle > 0.5));
  drive = Math.min(drive, traction * (launch ? 0.92 : 1));
  if (o.handbrake) drive *= [1, 0, 0.45][car.layout];                            // locked rears push nothing
  const cda = car.cda * (1 - (o.draft || 0) * 0.35) * (1 + (o.ride || 0) * 0.008);
  const aero = 0.6 * cda * v * v;
  const rolling = v > 0.3 ? 0.013 * mass * G : 0;
  const engineBrake = o.throttle < 0.05 && box.gear >= 1 && !car.cvt
    ? 0.18 * car.nm * o.ratio * car.final / car.wheelR * clamp(box.rpm / car.redline, 0.2, 1) : 0;
  return {
    mass, launch,
    drive: drive / (mass * 1.06),                      // m/s^2, always positive
    raw: raw / (mass * 1.06),
    drag: (aero + rolling + engineBrake) / mass,       // m/s^2, against the motion
  };
}
