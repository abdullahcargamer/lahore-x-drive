// The look of every car. A number on each vertex picks a row in the car's own table of looks (carfile.js): paint, glass,
// leather, chrome, a picture, or the lit part of a lamp. So a car with its four turning wheels is one draw call, and so are forty.
//
// Per car (instanced) values:
//   iPaint  r, g, b, finish (0 solid, 1 metallic, 2 pearl, 3 matte, 5 chrome)
//   iLamps  headlamps 0..1 (2 = main beam), brake, left indicator, right indicator
//   iWheel  how far the wheels have turned (radians), front wheel lock (radians), dent depth (m), dent side (m)
//   iRim    r, g, b (r below 0 = as made), window tint 0..1
import { Vector4, BufferGeometry, CustomBlending, DoubleSide, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, DynamicDrawUsage, Matrix4, OneFactor, OneMinusSrcAlphaFactor } from 'three';
import { share, lighter } from './look.js';
import { LITE } from './tier.js';

export const INSIDE = { value: 0 };
const PARS = 'flat varying vec4 vLook, vMore, vLamp; flat varying vec4 vPaint, vLamps, vRim; varying vec4 vUvSky; varying vec4 vEye;';
const VERT_PARS = `
  attribute vec4 info; attribute vec2 glint; attribute vec4 iPaint, iLamps, iWheel, iRim; uniform sampler2D uLooks; uniform vec3 uHub[4]; uniform float uInside, uRear, uTuck; uniform mat4 uRoad; uniform vec4 uUp; ${PARS}
  vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }`;
const VERT_NORMAL = `
  int wh = int(info.y + 0.5); bool spins = wh > 0 && wh < 5, leads = wh == 1 || wh == 2 || wh == 5 || wh == 6; float spun = iWheel.x + (wh > 2 ? uRear : 0.0);
  if (spins) objectNormal.zy = turn(objectNormal.zy, spun);
  if (leads) objectNormal.zx = turn(objectNormal.zx, -iWheel.y);`;
const VERT_POS = `
  if (wh > 0) {
    vec3 hub = uHub[(wh - 1) & 3]; if (wh == 5) hub = uHub[0]; if (wh == 6) hub = uHub[1];
    if (wh == 8 && uInside < 0.5) transformed = vec3(0.0);      // doors of a borrowed cabin: only seen from inside
    if (spins) transformed.zy = hub.zy + turn(transformed.zy - hub.zy, spun);
    if (leads) { vec2 pin = vec2(hub.z, hub.x * 0.92); transformed.zx = pin + turn(transformed.zx - pin, -iWheel.y); }
    // The body leans, dives and sits low; uRoad takes that back for the wheels: they stay on the road. Lowered: pulled in and leaned over at the top so they stay under the wings.
    if (wh < 8) { float side = sign(hub.x); if (!spins) transformed.x *= 1.0 - 0.07 * uTuck / abs(hub.x); else if (uTuck > 0.0) { transformed.xy = hub.xy + turn(transformed.xy - hub.xy, side * 0.0873 * uTuck); transformed.x -= side * 0.07 * uTuck; } transformed = (uRoad * vec4(transformed, 1.0)).xyz; transformed.y += uUp[(wh - 1) & 3]; }
  } else if (iWheel.z != 0.0) {
    // Crumpled where it was hit: positive depth = the nose, negative = the tail.
    float end = iWheel.z > 0.0 ? -1.0 : 1.0;
    vec3 q = vec3((position.x - iWheel.w) / 0.92, (position.y - 0.62) / 0.66, max(0.0, 2.25 - position.z * end) / 0.72);
    float k = exp(-dot(q, q));
    transformed.z -= end * abs(iWheel.z) * k;
    transformed.y += abs(iWheel.z) * k * 0.22 * sin(position.x * 9.0 + position.z * 5.0);
  }
  int row = int(info.x + 0.5); vLook = texelFetch(uLooks, ivec2(0, row), 0); vMore = texelFetch(uLooks, ivec2(1, row), 0); vLamp = texelFetch(uLooks, ivec2(2, row), 0);
  vPaint = iPaint; vLamps = iLamps; vRim = iRim; vUvSky = vec4(uv, info.z / 255.0, 0.0);`;
// Where the eye is, seen from the car itself (forward, right, up): lamp optics slide with it.
const VERT_EYE = `{ vec3 e = cameraPosition - wq.xyz; mat3 im = mat3(instanceMatrix); vec3 l = vec3(dot(e, im[0]), dot(e, im[1]), dot(e, im[2])); vEye = vec4(-l.z, l.x, glint); vUvSky.w = l.y; }`;
// The lit part of a lamp: the desktop game's own lens shader (look_build.py).
const LAMP = `
vec3 lampGlow(float kind, float gain, float R, float pat, vec2 d, vec3 VL, float ndv, vec3 tx) {
  int k = int(kind + 0.5), pt = int(pat + 0.5); vec3 amber = vec3(1.0, 0.27, 0.012), red = vec3(1.0, 0.012, 0.006), white = vec3(0.93, 0.96, 1.0), col = white; float lv = 0.0, power = 1.0, narrow = 0.0; R = max(R, 0.5);
  float on = min(vLamps.x, 1.0), hb = max(vLamps.x - 1.0, 0.0), drl = max(0.55, on), rear = on;
  if (k <= 2) { lv = drl * 0.62 + hb * 2.6; power = 10.0; }
  else if (k <= 4) { float s = k == 3 ? vLamps.z : vLamps.w; lv = mix(drl * 0.62 + hb * 2.6, s, s); power = mix(10.0, 58.0, s); col = mix(white, amber, s); }
  else if (k == 5) { lv = on * (0.42 + hb * 3.2); power = 24.0; narrow = mix(1.0, 0.6, hb); }
  else if (k == 6) { lv = hb; power = 120.0; narrow = 1.3; }
  else if (k == 7) { lv = rear * 0.42; power = 9.0; col = red; }
  else if (k == 8) { lv = vLamps.y; power = 20.0; col = red; }
  else if (k == 9) { lv = max(rear * 0.42, vLamps.y * 2.0); power = 9.0; col = red; }
  else if (k == 10) { lv = vLamps.z; power = 64.0; col = amber; }
  else if (k == 11) { lv = vLamps.w; power = 64.0; col = amber; }
  else if (k == 12 || k == 13) lv = 0.0;
  else { lv = max(on * 0.42, hb * 6.0); power = 25.0; narrow = mix(1.2, 0.8, hb); }
  if (k <= 6 || k > 13) col = mix(col * (k == 3 || k == 4 ? vec3(1.0) : vec3(1.0, 0.93, 0.82)), vec3(0.74, 0.87, 1.0) * (k == 3 || k == 4 ? col : vec3(1.0)), hb * 0.85);
  if (lv <= 0.001) return vec3(0.0);
  float r = length(d), px = max(fwidth(d.x), fwidth(d.y)) + 1e-4, sh; vec2 pv = VL.yz * 1.6;
  if (pt == 1) { vec2 q = d + pv; float hot = exp(-dot(q, q) / (R * R * 0.55)), wall = exp(-r / (R * 3.2)), fl = mix(1.0, 0.45 + 1.1 * pow(abs(sin(d.x * 1.35 + VL.y * 7.0)), 2.0), clamp(1.4 - px * 1.4, 0.0, 1.0)); sh = hot * 2.6 + wall * fl * 0.62 + 0.10; }
  else if (pt == 2) { vec2 q = d - pv * R * 0.7, w = q * vec2(0.62, 1.0); float bl = 1.0 - smoothstep(R * 2.2, R * 2.45, r), rm = (r - R * 2.15) / (R * 0.22); sh = bl * (0.20 + 2.4 * exp(-dot(w, w) / (R * R * 0.75))) + exp(-rm * rm) * 0.5 + 0.03; }
  else if (pt == 3) { vec2 q = fract(d / R + pv * 0.15) - 0.5; sh = mix(0.66, exp(-dot(q, q) * 20.0) * 3.2 + 0.18, clamp(1.3 - px / R * 2.2, 0.0, 1.0)); }
  else if (pt == 4) { float lum = dot(tx, vec3(0.33, 0.50, 0.17)); sh = pow(clamp(lum * 1.2, 0.0, 1.0), 1.7) * 1.35 + exp(-r * r / (R * R * 1.6)) * (0.35 + lum) + 0.05; }
  else if (pt == 5) { vec2 q = abs(fract(d / 0.62 + pv * 0.12) - 0.5) * 2.0; sh = mix(1.0, 0.45 + 1.05 * (1.0 - max(q.x, q.y)) + 0.25 * q.x * q.y, clamp(1.5 - px * 2.6, 0.0, 1.0)) * (0.50 + 0.85 * exp(-r / (R * 3.0))); }
  else if (pt == 6) { vec2 q = fract(d / (R * 1.35) + 0.5) - 0.5; sh = mix(0.85, exp(-dot(q, q) * 7.0) * 1.7 * (1.0 - smoothstep(0.42, 0.49, max(abs(q.x), abs(q.y) * 0.96))) + 0.10, clamp(1.4 - px / R * 1.8, 0.0, 1.0)); }
  else sh = 0.78 + 0.34 * ndv + 0.05 * sin(d.x * 2.1);
  float ahead = clamp(VL.x, 0.0, 1.0);
  if (narrow > 0.0) sh *= mix(1.0, 0.42 + 2.6 * pow(ahead, 14.0), min(narrow, 1.0)) * (1.0 + (narrow > 1.0 ? pow(ahead, 40.0) * 2.0 : 0.0));
  sh *= 0.45 + 0.55 * ndv; float burn = clamp((sh * lv - 1.1) * 0.35, 0.0, 1.0);
  col = mix(col, k >= 7 && k <= 9 ? vec3(1.0, 0.16, 0.07) : k == 10 || k == 11 ? vec3(1.0, 0.55, 0.16) : vec3(1.0), burn);
  return col * lv * power * sh * gain * mix(0.16, 0.24, uNight);
}`;
const PAINT_FRAG = `
  int P = int(vLook.a + 0.5); float fin = vPaint.a, mirror = 0.04, blur = 0.0, metal = 0.0, clear = 1.0, alpha = 1.0, skyPart = vUvSky.z; vec3 glow = vec3(0.0), tone = vec3(0.03);
  vec3 nW = normalize(inverseTransformDirection(normalize(vNormal + vec3(0.0, 1e-4, 0.0)) * faceDirection, viewMatrix)), V = normalize(vWp - cameraPosition);
  float facing = clamp(-dot(V, nW), 0.0, 1.0); vec4 px = texture(uPics, vec3(vUvSky.xy, max(vMore.b, 0.0))); bool atlas = false;
  if (P == 19) {                                            // the whole body is one picture: its alpha says paint, window or neither
    float A = (px.a - 0.4) / 0.6, win = clamp(1.0 - abs(A - 0.5) * 5.0, 0.0, 1.0), pt = clamp((A - 0.72) * 5.0, 0.0, 1.0), sh = clamp(pow(max(dot(px.rgb, vec3(0.3, 0.6, 0.1)), 1e-4) / vLamp.b, 0.6), 0.35, 1.25);
    if (vMore.a > 0.5 && vRim.r >= 0.0) { P = 16; tone = vRim.rgb * sh; float rf = floor(vRim.a * 0.5 + 0.001); metal = rf < 0.5 ? 0.25 : rf < 2.5 ? 0.55 : rf < 3.5 ? 0.1 : 1.0; clear = rf > 2.5 && rf < 3.5 ? 0.08 : 0.9; }
    else if (pt > 0.5) { P = 0; tone = vec3(sh); } else { P = 16; tone = mix(px.rgb, vec3(0.006, 0.007, 0.008), win); clear = max(win, 0.35); blur = 1.0 - win; } atlas = true;
  }
  if (P == 0) {
    tone = vPaint.rgb * (atlas ? tone : vec3(1.0));
    if (fin > 4.5) { metal = 1.0; tone = mix(vec3(0.80), vPaint.rgb, 0.65); }
    else if (fin > 2.5) { blur = 1.0; clear = 0.35; }
    else if (fin > 1.5) { float f = 1.0 - facing; tone = mix(tone, tone.gbr * 0.6 + 0.30, f * f * 0.6); metal = 0.25; }
    else if (fin > 0.5) { metal = 0.55; tone *= 1.12; }
  }
  else if (P == 1) { tone = mix(vec3(0.022, 0.028, 0.030), vec3(0.003), mod(vRim.a, 2.0)); mirror = 0.07; alpha = SEE ? mix(0.30, 0.94, mod(vRim.a, 2.0)) * mix(1.0, 0.12, uInside) : 1.0; }
  else if (P == 16 || P == 17 || P == 21) {
    if (!atlas) {
      if (P == 17 && px.a < 0.5) discard;
      tone = vLook.rgb * (vMore.b < 0.0 ? vec3(1.0) : px.rgb); metal = vMore.r; float rg = vMore.g; if (P == 21) alpha = vMore.b < 0.0 ? vLamp.g : px.a * vLamp.g;
      if (vMore.a > 0.5 && vRim.r >= 0.0) { tone = vRim.rgb; float rf = floor(vRim.a * 0.5 + 0.001); metal = rf < 0.5 ? 0.30 : rf < 2.5 ? 0.65 : rf < 3.5 ? 0.15 : 1.0; rg = rf > 4.5 ? 0.06 : rf > 2.5 ? 0.70 : 0.25; }
      blur = smoothstep(0.10, 0.60, rg); clear = 1.0 - 0.92 * smoothstep(0.15, 0.85, rg);
    }
  }
  else if (P == 18) {                                       // the game's own emblem: a road that bends away inside a chrome ring
    vec2 p = vec2(vUvSky.x, 1.0 - vUvSky.y) * 2.0 - 1.0; float r = length(p), w = max(fwidth(r), 0.004), ring = smoothstep(0.86 - w, 0.86 + w, r), hf = mix(0.25, 0.075, clamp(p.y * 0.62 + 0.5, 0.0, 1.0)), d = abs(p.x - 0.34 * sin(p.y * 2.9)), e = max(fwidth(d), 0.004);
    float chrome = clamp(ring + (smoothstep(hf + e, hf - e, d) * smoothstep(hf * 0.62 - e, hf * 0.62 + e, d) + smoothstep(hf * 0.13 + e, hf * 0.13 - e, d) * step(0.45, fract(p.y * 3.2 + 0.2))) * smoothstep(0.72, 0.68, r), 0.0, 1.0);
    tone = mix(vec3(0.008, 0.018, 0.03), vec3(0.80, 0.81, 0.83), chrome); metal = chrome;
  }
  else if (P == 20) { tone = vec3(0.0); alpha = 0.0; clear = 0.0; vec3 VL = normalize(vec3(vEye.xy, vUvSky.w)); glow = lampGlow(vLamp.r, vLamp.g, vLamp.b, vLamp.a, vEye.zw * 50.0, VL, facing, px.rgb); if (dot(glow, vec3(1.0)) < 0.002) discard; }
  else if (P == 22) { tone = vec3(0.02, 0.022, 0.024); alpha = 0.10; }
  else if (P == 23) { tone = vec3(0.17, 0.004, 0.004); alpha = SEE ? 0.55 : 1.0; glow = vec3(1.0, 0.02, 0.01) * (min(vLamps.x, 1.0) * 0.06 + vLamps.y * 0.30); }
  else if (P == 24) { tone = vec3(0.030, 0.034, 0.040); clear = 0.30; blur = 0.6; }       // mirror glass: plain dark glass, it shows no road
  else if (P == 4) { tone = vec3(0.5); metal = 0.4; float on = min(vLamps.x, 1.0); glow = vec3(0.92, 0.96, 1.0) * (0.35 + on * 4.0 + max(0.0, vLamps.x - 1.0) * 14.0); }
  else if (P == 5) { tone = vec3(0.24, 0.008, 0.010); glow = vec3(1.0, 0.03, 0.02) * (min(vLamps.x, 1.0) * 1.0 + vLamps.y * 4.5); }
  else if (P == 8) { tone = vec3(0.32, 0.010, 0.012); glow = vec3(1.0, 0.045, 0.03) * vLamps.y * 7.0; }
  else if (P == 6) { tone = vec3(0.45, 0.14, 0.01); glow = vec3(1.0, 0.36, 0.02) * vLamps.z * 6.0; }
  else if (P == 7) { tone = vec3(0.45, 0.14, 0.01); glow = vec3(1.0, 0.36, 0.02) * vLamps.w * 6.0; }
  float day = 1.0 - max(max(uNight, uCloud), uInside); diffuseColor.rgb = tone * (1.0 - metal) * alpha * (P == 0 && fin > 0.5 ? mix(1.0, 0.45, day) : 1.0); diffuseColor.a = alpha;
  skyPart = max(skyPart, 0.34 * uInside);                                    // the driver's eye has got used to the cabin
  float low = skyPart, open_ = smoothstep(0.0, 0.65, skyPart);        // how much of the sky this spot sees
  float under = roadDip(-vWp.z), roofed = step(abs(wrapAt(-vWp.z, 525.0)), 22.0);
  vec3 ambient = mix(uAmbLow, uAmb, nW.y * 0.5 + 0.5) * low * (1.0 - under * mix(0.35, mix(-0.6, 0.72, uNight), roofed));
  ambient *= mix(0.55, 1.0, max(max(uNight, uCloud), uInside));
  totalEmissiveRadiance = diffuseColor.rgb * (ambient + lampLight(vWp, nW) * mix(0.15, 1.0, open_) + beamLight(vWp, nW)) + glow;
  // What the paint mirrors: sky above, a line of trees and houses at the horizon, road below.
  vec3 Rf = reflect(V, nW); float fr = pow(1.0 - facing, mix(4.4, 5.0, max(uNight, uInside))) * mix(1.0, 0.12, blur * (1.0 - metal)), k = (mirror + (1.0 - mirror) * fr * 0.75) * clear;
  float az = atan(Rf.x, -Rf.z) * 9.0 - vWp.z * 0.045, line = 0.10 + 0.07 * sin(az) + 0.05 * sin(az * 2.7 + 1.0);
  float soft = mix(0.05, 0.35, blur);
  vec3 env = skyAt(Rf), street = uAmbLow * vec3(0.55, 0.62, 0.42) + uSunCol * mix(vec3(0.072, 0.082, 0.050), vec3(0.28, 0.275, 0.25), smoothstep(0.35, 0.8, sin(az * 0.55 + 2.0))), ground = (uAmb * 0.55 + uSunCol * 0.62) * 0.22 + lampLight(vWp, vec3(0.0, 1.0, 0.0)) * 0.05;
  if (day > 0.01) {                                         // the trees along the road stand dark against the sky, with light between the leaves
    float tl = 0.46 + 0.14 * sin(az * 0.8 + 1.3) + 0.07 * sin(az * 3.1), gap = 0.5 + 0.5 * sin(az * 4.3 + Rf.y * 31.0) * sin(az * 1.9 - Rf.y * 47.0); vec3 trees = uAmbLow * vec3(0.10, 0.13, 0.07) + uSunCol * vec3(0.012, 0.018, 0.006) * gap;
    env = mix(mix(env, trees, 0.88 * day), env, smoothstep(tl - 0.10 - soft, tl + 0.10 + soft, Rf.y)); }
  env = mix(street, env, smoothstep(line - soft, line + soft, Rf.y)); env = mix(ground, env, smoothstep(-0.06 - soft, 0.02, Rf.y));
  env *= 1.0 - under * mix(0.2, mix(0.30, 0.85, uNight), roofed);
  env *= mix(mix(2.2, 1.3, metal * step(0.5, tone.r + tone.g + tone.b)), 1.0, max(max(uNight, uCloud), uInside));             // by day the street is far brighter than the picture shows: the paint mirrors all of it
  float s = max(dot(Rf, uSunDir), 0.0); vec3 hot = uSunCol * (pow(s, mix(420.0, 18.0, blur)) * mix(9.0, 0.35, blur) * clear) * gOpen * (1.0 - uNight) * (1.0 - under * roofed);
  if (uNight > 0.5) {                                       // every street lamp slides over the bodywork as you pass it
    float kk = floor(-vWp.z / 50.0);
    for (int i = -1; i <= 2; i++) for (int q = 0; q < 2; q++) { float lx = (kk + float(i)) * 50.0; vec3 d = normalize(vec3(q == 0 ? -6.9 : 6.9, 9.7 + 9.0 * roadFly(lx), -lx) - vWp); hot += vec3(1.0, 0.74, 0.44) * pow(max(dot(Rf, d), 0.0), mix(700.0, 30.0, blur)) * mix(3.0, 0.16, blur) * clear; }
  }
  if (P != 20) totalEmissiveRadiance += (env * mix(vec3(k), tone, metal * mix(1.0, 0.45, blur)) + hot * mix(vec3(clamp(k * 4.0, 0.10, mix(2.0, 0.30, uNight))), tone, metal)) * open_ * (P == 22 ? 0.6 : 1.0) * (uInside > 0.5 && (P == 1 || P == 22) ? 0.06 : 1.0) * mix(0.45, 1.0, uReflect);
`;
// The light picture: the same looks; what the paint mirrors is a plain sky, tree line and street, and only the nearest lamps slide over it.
const PAINT_LITE = (() => {
  let s = PAINT_FRAG; const cut = (a, b, by) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error('paint: ' + a); s = s.slice(0, i) + by + s.slice(j); };
  cut('float az = atan(', 'float soft =', '#ifdef HERO\n float az = Rf.x * 11.0 - vWp.z * 0.045, line = 0.10 + 0.07 * sin(az) + 0.05 * sin(az * 2.7 + 1.0);\n#else\n float az = 0.0, line = 0.10;\n#endif\n  ');
  cut('float tl = 0.46', 'env = mix(mix(env, trees', '#ifdef HERO\n float tl = 0.46 + 0.14 * sin(az * 0.8 + 1.3) + 0.07 * sin(az * 3.1), gap = 0.5 + 0.5 * sin(az * 4.3 + Rf.y * 31.0) * sin(az * 1.9 - Rf.y * 47.0);\n#else\n float tl = 0.46, gap = 0.4;\n#endif\n vec3 trees = uAmbLow * vec3(0.10, 0.13, 0.07) + uSunCol * vec3(0.012, 0.018, 0.006) * gap;\n    ');
  s = s.replace('if (uNight > 0.5) {                                       // every', '#ifdef HERO\n  if (uNight > 0.5) {                                       // every').replace('i = -1; i <= 2; i++) for (int q', 'i = 0; i <= 1; i++) for (int q').replace("clear; }\n  }\n", "clear; }\n  }\n#endif\n");
  return s.replace('* open_ * (P == 22 ? 0.6 : 1.0)', '* open_ * (P == 22 || P == 1 ? 0.5 : 1.0)').replace('float low = skyPart,', 'gOpen *= smoothstep(0.03, 0.30, vUvSky.z); float low = skyPart,');         // no shadow map: what sees little sky gets little sun
})();
// d: the car's measures; looks and pics from carfile.js; see: the see-through half (glass, lamp glow), drawn after the rest.
export function carMaterial(d, looks, pics, see = false, inside = INSIDE) {
  const hero = inside === INSIDE;
  const m = new MeshLambertMaterial({ side: DoubleSide }); if (see) Object.assign(m, { transparent: true, forceSinglePass: LITE, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
  m.uniformsOfCar = { uLooks: { value: looks }, uPics: { value: pics }, uHub: { value: d.hub }, uInside: inside, uRoad: { value: new Matrix4() }, uUp: { value: new Vector4(0, 0, 0, 0) }, uRear: { value: 0 }, uTuck: { value: 0 } };
  m.onBeforeCompile = sh => {
    share(sh, { uniforms: m.uniformsOfCar, vertPars: VERT_PARS, vertWorld: VERT_EYE, fragPars: `#define SEE ${see}\n${hero ? '#define HERO\n' : ''}uniform sampler2DArray uPics; uniform float uInside; ${PARS} ${LAMP}` });
    sh.vertexShader = sh.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${VERT_NORMAL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_POS}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '').replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${LITE ? PAINT_LITE : PAINT_FRAG}`); lighter(sh);
  };
  m.customProgramCacheKey = () => `car:${see}:${hero}`; return m;
}

const FIELDS = { iPaint: [.7, .7, .7, 0], iLamps: [0, 0, 0, 0], iWheel: [0, 0, 0, 0], iRim: [.6, .6, .62, 0] };

export class CarBatch extends InstancedMesh {
  constructor(g, material, max, see) {
    super(g, material, max);
    this.max = max; this.count = 0;
    this.frustumCulled = false;                       // the caller leaves out what cannot be seen
    this.instanceMatrix.setUsage(DynamicDrawUsage);
    this.fields = {};
    for (const [k, v] of Object.entries(FIELDS)) {
      const a = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage);
      for (let i = 0; i < max; i++) a.setXYZW(i, ...v);
      g.setAttribute(k, a); this.fields[k] = a;
    }
    if (see) {                                        // glass and lamp glow: the same points, the last part of the list, its own drawing
      const q = new BufferGeometry(), { solid, count } = g.userData; for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); q.setIndex(g.index); q.setDrawRange(solid, count - solid); g.setDrawRange(0, solid);
      this.glass = new InstancedMesh(q, see, max); this.glass.instanceMatrix = this.instanceMatrix; this.glass.frustumCulled = false; this.glass.renderOrder = 900; this.glass.count = 0; this.glass.name = 'glass'; this.add3(this.glass);
    }
  }
  // Seen from the driver's seat only the parts ahead are drawn; their shadow is still cast by the whole car.
  insideView() {
    const u = this.geometry.userData, whole = (o, a, n) => () => { o.geometry.setDrawRange(a, n); }; if (!u.front) return;
    this.onBeforeShadow = whole(this, 0, u.solid); this.onBeforeRender = () => this.geometry.setDrawRange(0, INSIDE.value ? u.front : u.solid);
    this.glass.onBeforeRender = () => this.glass.geometry.setDrawRange(u.solid, INSIDE.value ? u.frontSee : u.count - u.solid);
  }
  add3(o) { super.add(o); }
  free() { this.mid?.free(); this.removeFromParent(); this.geometry.dispose(); this.glass?.geometry.dispose(); }
  begin() { this.n = 0; }
  // Returns the slot, or -1 when the batch is full.
  add(matrix) {
    if (this.n >= this.max) return -1;
    this.setMatrixAt(this.n, matrix);
    return this.n++;
  }
  set(field, i, x, y, z, w) { const a = this.fields[field].array, k = i * 4; a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = w; }
  end() {
    this.count = this.n; this.visible = this.n > 0; if (this.glass) this.glass.count = this.n;
    if (!this.n) return;
    for (const a of [this.instanceMatrix, ...Object.values(this.fields)]) {
      a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true;
    }
  }
}

// Game position and angles -> a Three.js matrix. x forward, y right, z up; yaw turns right, pitch nose up, roll leans right.
export function placeCar(m, x, y, z, yaw, pitch = 0, roll = 0) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  // the car's own forward, right and up, in game axes
  const fx = cp * cy, fy = cp * sy, fz = sp;
  const ax = -sy, ay = cy, bx = -sp * cy, by = -sp * sy, bz = cp;
  const rx = ax * cr + bx * -sr, ry = ay * cr + by * -sr, rz = bz * -sr;
  const ux = bx * cr + ax * sr, uy = by * cr + ay * sr, uz = bz * cr;
  return m.set(ry, uy, -fy, y, rz, uz, -fz, z, -rx, -ux, fx, -x, 0, 0, 0, 1);
}
export const scratch = new Matrix4();
