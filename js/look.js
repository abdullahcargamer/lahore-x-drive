// Light, sky, weather and the road surface: everything the shaders share.
// Scene axes: X = across the road (canal side +), Y = up, Z = minus forward. The scene is moved back 1800 m at a time
// (see world.js), and every pattern on the ground repeats after 1800 m, so nothing jumps and nothing loses precision.
import { LITE } from './tier.js';
import { ClampToEdgeWrapping, RedFormat, BackSide, Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGFormat, MathUtils, Mesh, ShaderChunk, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4 } from 'three';

const sunFrom = (pitch, yaw) => { const p = MathUtils.degToRad(pitch), y = MathUtils.degToRad(yaw); return new Vector3(-Math.cos(p) * Math.sin(y), -Math.sin(p), Math.cos(p) * Math.cos(y)).normalize(); };
const C = (r, g, b) => new Color(r, g, b);
export const TIMES = [
  { name: 'MIDDAY', sun: sunFrom(-16, 163), power: 15, col: C(1, .88, .58), top: C(.22, .32, .47), hor: C(.92, .90, .80), ground: C(.24, .21, .16), amb: C(.38, .47, .56), ambLow: C(.34, .32, .23), fog: C(.80, .78, .68), glow: C(.55, .42, .25), fogK: .00080, night: 0, wet: 0, cloud: 0, exposure: 2.3, env: .95, bloom: .30, thin: .4 },
  { name: 'SUNSET', sun: sunFrom(-13.5, 150), power: 15, col: C(1, .78, .41), top: C(.30, .37, .48), hor: C(.90, .82, .66), ground: C(.22, .17, .12), amb: C(.38, .41, .44), ambLow: C(.33, .27, .19), fog: C(.74, .66, .52), glow: C(.70, .46, .20), fogK: .0010, night: .0, wet: 0, cloud: 0, exposure: 2.3, env: .95, bloom: .38, thin: .8 },
  { name: 'NIGHT', sun: sunFrom(-24, 203), power: .30, col: C(.56, .68, 1), top: C(.014, .022, .062), hor: C(.250, .118, .135), ground: C(.012, .009, .008), amb: C(.040, .045, .080), ambLow: C(.030, .022, .024), fog: C(.075, .045, .062), glow: C(.02, .022, .035), fogK: .0007, night: 1, wet: 0, cloud: .25, exposure: 1.82, env: 1.1, bloom: .85 },
  { name: 'RAIN', sun: sunFrom(-38, 203), power: .06, col: C(.6, .7, 1), top: C(.022, .019, .030), hor: C(.120, .066, .062), ground: C(.008, .007, .007), amb: C(.030, .032, .046), ambLow: C(.018, .016, .017), fog: C(.062, .050, .062), glow: C(.02, .022, .035), fogK: .0016, night: 1, wet: 1, cloud: 1, exposure: 1.75, env: 1.1, bloom: .75 },
];

// Smooth random numbers, once, in a small picture: far cheaper than working them out for every dot. Red repeats after 256 cells, green after 64.
function noisePicture() { const N = 256, a = new Uint8Array(N * N * 2); let s = 7; const r = () => (s = Math.imul(s, 1664525) + 1013904223 | 0, (s >>> 8 & 255)); const g = Array.from({ length: 4096 }, r); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { a[(y * N + x) * 2] = r(); a[(y * N + x) * 2 + 1] = g[(y & 63) * 64 + (x & 63)]; }
  const t = new DataTexture(a, N, N, RGFormat); t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; }

// After dark, for the light picture: how much lamp light falls on every spot of a 50 m piece of road, worked out once.
function lampPicture() { const W = 64, H = 128, a = new Uint8Array(W * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const gx = ((i + .5) / W - .5) * 50, y = ((j + .5) / H - .5) * 60; let s = 0; for (let k = -2; k <= 2; k++) for (const r of [-6.95, 6.95]) { const ax = (k * 50 - gx) * .62, dy = r - y, r2 = ax * ax + dy * dy + 9.55 * 9.55, c = 9.55 / Math.sqrt(r2); s += c * c * c / r2 * (.88 + .24 * c); } a[j * W + i] = Math.min(255, Math.sqrt(s * 60) * 255); }
  const t = new DataTexture(a, W, H, RedFormat); t.wrapS = RepeatWrapping; t.wrapT = ClampToEdgeWrapping; t.magFilter = t.minFilter = LinearFilter; t.needsUpdate = true; return t; }

export const U = {
  uExpo: { value: 1 }, ...(LITE ? { uLampMap: { value: lampPicture() } } : {}),
  uNoise: { value: noisePicture() },
  uTime: { value: 0 }, uNight: { value: 0 }, uWet: { value: 0 }, uSunDir: { value: new Vector3(0, 1, 0) }, uSunCol: { value: C(1, 1, 1) },
  uSkyTop: { value: C(0, 0, 0) }, uSkyHor: { value: C(0, 0, 0) }, uSkyGround: { value: C(0, 0, 0) }, uAmb: { value: C(0, 0, 0) }, uAmbLow: { value: C(0, 0, 0) },
  uFogCol: { value: C(0, 0, 0) }, uFogGlow: { value: C(0, 0, 0) }, uFogK: { value: .001 }, uFlash: { value: 0 }, uCloud: { value: .4 },
  uCar: { value: new Vector3() }, uFwd: { value: new Vector2(0, -1) }, uBeam: { value: 0 }, uReflect: { value: 1 },
  uShade: { value: null },                           // where trees, walls and signs keep the sun off (see world.js)
  uTail: { value: new Vector4(2.3, .68, .8, 0) }, uHead: { value: new Vector4(2.2, .68, .7, 0) }, uInd: { value: new Vector2() },   // your own lamps in the wet road: along, across, up, strength
  uGlowCar: { value: new Vector4(0, 0, 0, 0) },      // underglow colour and strength
};
export function setTime(i) {
  const L = TIMES[i];
  U.uNight.value = L.night; U.uWet.value = L.wet; U.uSunDir.value.copy(L.sun); U.uSunCol.value.copy(L.col).multiplyScalar(L.power / Math.PI);
  U.uSkyTop.value.copy(L.top); U.uSkyHor.value.copy(L.hor); U.uSkyGround.value.copy(L.ground); U.uAmb.value.copy(L.amb); U.uAmbLow.value.copy(L.ambLow);
  U.uFogCol.value.copy(L.fog); U.uFogGlow.value.copy(L.glow); U.uFogK.value = L.fogK; U.uCloud.value = L.cloud;
  return L;
}

// ---------------------------------------------------------------- GLSL shared by every material
// The light picture goes straight to the screen, so every material ends with the same film look the full picture gets in its last pass.
export const FILM = `
vec3 film(vec3 x) {
  x = max(x, vec3(0.0)) * uExpo; const mat3 A = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777); const mat3 B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  x = A * x; x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081); x = clamp(B * x, 0.0, 1.0); x *= mix(x / (x + vec3(0.026, 0.011, 0.008)), vec3(1.0), uNight);
  x = mix(vec3(dot(x, vec3(0.2126, 0.7152, 0.0722))), x, 1.06); return 1.055 * pow(max(x, vec3(0.0001)), vec3(0.41667)) - 0.055;
}`;
// The last line of a hand-written material. add: how strongly a light that is added on top counts.
export const END = add => LITE ? `gl_FragColor.rgb = max(film(gl_FragColor.rgb), vec3(0.0))${add ? ' * ' + add.toFixed(2) : ''};` : '';
export const endPars = LITE ? `uniform float uExpo; ${FILM.replace(/uNight/g, 'uFilmNight')}`.replace('uniform float uExpo;', 'uniform float uExpo, uFilmNight;') : '';
export const endUniforms = () => LITE ? { uExpo: U.uExpo, uFilmNight: U.uNight } : {};
// Three.js's own plain materials (instruments, rings) in the light picture.
export const plain = m => { if (LITE) m.onBeforeCompile = sh => { Object.assign(sh.uniforms, endUniforms()); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${endPars}`).replace('#include <colorspace_fragment>', END()); }; return m; };
const HEAD = `
uniform float uExpo, uTime, uNight, uWet, uFogK, uFlash, uCloud, uBeam, uReflect; uniform vec3 uSunDir, uSunCol, uSkyTop, uSkyHor, uSkyGround, uAmb, uAmbLow, uFogCol, uFogGlow, uCar; uniform vec2 uFwd; uniform vec4 uGlowCar; uniform sampler2D uNoise, uShade; uniform vec4 uTail, uHead; uniform vec2 uInd;
float hump(float d, float flat_, float ramp) { float a = abs(d); return a <= flat_ ? 1.0 : a >= flat_ + ramp ? 0.0 : 0.5 + 0.5 * cos(3.14159265 * (a - flat_) / ramp); }
float wrapAt(float x, float c) { float l = x - c; return l - floor(l / 1800.0 + 0.5) * 1800.0; }
float roadDip(float x) { return hump(wrapAt(x, 525.0), 16.0, 80.0); }
float roadFly(float x) { return hump(wrapAt(x, 1425.0), 35.0, 190.0); }
float roadHeight(float x) { return -5.6 * roadDip(x) + 9.0 * roadFly(x); }
`;
export const GLSL_ROAD = HEAD;
const LIGHTS = `
vec3 skyAt(vec3 d) {
  float h = d.y;
  vec3 c = h > 0.0 ? mix(uSkyHor, uSkyTop, pow(clamp(h, 0.0, 1.0), 0.45)) : mix(uSkyHor * 0.75, uSkyGround, clamp(-h * 5.0, 0.0, 1.0));
  float s = max(dot(d, uSunDir), 0.0);
  return c + uSunCol * (0.10 * pow(s, 8.0) + 0.35 * pow(s, 90.0)) * step(-0.02, h) + vec3(0.5, 0.55, 0.7) * uFlash * step(0.0, h);
}
// Is this place in the sun? The shade of everything that stands still is drawn once per 100 m, seen along the sun's rays onto the
// ground: red = shaded, green = how high the thing is that shades it. So the whole road has its tree shadows, however far.
float gOpen = 1.0; vec3 gDir = vec3(0.0);                 // gDir: the sunlight that arrives here, after every shadow
float sunOpen(vec3 p, float low) {
  if (uNight > 0.5) return 1.0;
  vec2 q = p.xz - uSunDir.xz * (p.y / uSunDir.y); float v = (q.x + 46.0) / 128.0; if (v < 0.004 || v > 0.996) return 1.0;
  vec2 t = texture2D(uShade, vec2(-q.y / 1800.0, v)).rg;
  return low > 0.5 && p.y < 2.2 ? 1.0 - t.r : 1.0 - smoothstep(0.4, 1.6, t.g * 40.0 - p.y);
}
// Street lamps stand every 50 m on both kerbs: they are worked out here, not placed as lights, so there can be any number of them.
vec3 lampLight(vec3 p, vec3 n) {
  if (uNight < 0.5) return vec3(0.0);
  float gx = -p.z, k = floor(gx / 50.0 + 0.5), row = p.x > 29.0 ? 58.0 : 0.0; float sum = 0.0;
  for (int i = -1; i <= 1; i++) {
    float lx = (k + float(i)) * 50.0, fly = 9.0 * roadFly(gx), h = 9.55 + fly - min(p.y, 7.0 + fly), ax = (lx - gx) * 0.62;      // street optics throw the light along the road
    for (int s = 0; s < 2; s++) { float dy = row + (s == 0 ? -6.95 : 6.95) - p.x, r2 = ax * ax + dy * dy + h * h, c = h * inversesqrt(r2); sum += c * c * c / r2 * (0.88 + 0.24 * (n.y * c + n.x * dy * inversesqrt(r2))); }
  }
  float under = roadDip(gx) * step(p.y, 0.4);        // lamps up on the street do not reach into the underpass
  return vec3(1.0, 0.66, 0.34) * (180.0 * sum) * (1.0 - 0.9 * smoothstep(0.5, 1.0, under)) + vec3(1.0, 0.84, 0.62) * smoothstep(0.90, 1.0, under) * 0.42;
}
// The player's own headlamps: a low beam with its cut-off, or the main beam.
vec3 beamLight(vec3 p, vec3 n) {
  if (uBeam < 0.01) return vec3(0.0);
  vec3 d = p - uCar; float f = d.x * uFwd.x + d.z * uFwd.y, s = d.x * -uFwd.y + d.z * uFwd.x;
  if (f < 0.4) return vec3(0.0);
  float hi = clamp(uBeam - 1.0, 0.0, 1.0), lo = min(uBeam, 1.0), a = s / f, v = (d.y - 0.02) / f;
  float wide = exp(-a * a * mix(5.0, 9.0, hi)) + 0.6 * exp(-pow(a - 0.05, 2.0) * 90.0);
  float cut = mix(1.0 - smoothstep(-0.004, 0.028 + max(-a, 0.0) * 0.05, v), 1.0 - smoothstep(0.05, 0.22, v), hi);
  float r2 = dot(d, d); vec3 l = -d * inversesqrt(r2);
  float reach = 1.0 / (r2 * 0.10 + 9.0) * smoothstep(0.4, 4.0, f);
  return vec3(1.0, 0.97, 0.90) * (wide * cut * reach * (62.0 * lo + 190.0 * hi) * (max(dot(n, l), 0.0) * 0.55 + 0.45 * step(0.0, dot(n, l))) * mix(0.10, 1.0, uNight));
}
vec3 glowLight(vec3 p, vec3 n) {
  if (uGlowCar.w < 0.01) return vec3(0.0);
  vec3 d = p - uCar; float f = d.x * uFwd.x + d.z * uFwd.y + 2.2, s = d.x * -uFwd.y + d.z * uFwd.x;
  float q = length(max(abs(vec2(f, s)) - vec2(1.7, 0.6), 0.0));
  return uGlowCar.rgb * uGlowCar.w * exp(-q * q * 1.5) * smoothstep(1.2, 0.0, d.y + 0.5) * max(n.y, 0.1);
}
vec3 airTo(vec3 c, vec3 p) {
  vec3 d = p - cameraPosition; float r = length(d); d /= r;
  float k = 1.0 - exp(-pow(r * uFogK, 1.25));
  vec3 a = uFogCol + uFogGlow * pow(max(dot(d, uSunDir), 0.0), 7.0) + vec3(0.25, 0.28, 0.36) * uFlash;
  return mix(c, a, clamp(k, 0.0, 1.0));
}
float hash21(vec2 q) { vec3 p3 = fract(vec3(q.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 cells(vec2 q) { vec2 i = floor(q), f = q - i; return texture2D(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0).rg; }
float vnoise(vec2 q, float wrap) { return cells(q).r; }
`;

// The same light, far cheaper: air and road shape come from the corners, lamp light from its small picture.
const LIGHTS_LITE = `
varying vec4 vAir; varying vec2 vRoad; uniform sampler2D uLampMap;
vec3 skyAt(vec3 d) {
  float h = d.y; vec3 c = h > 0.0 ? mix(uSkyHor, uSkyTop, sqrt(min(h, 1.0))) : mix(uSkyHor * 0.75, uSkyGround, min(-h * 5.0, 1.0));
  float s = max(dot(d, uSunDir), 0.0); s *= s; s *= s; s *= s; return c + uSunCol * (0.10 * s) * step(-0.02, h) + vec3(0.5, 0.55, 0.7) * uFlash * step(0.0, h);
}
` + LIGHTS.slice(LIGHTS.indexOf('float gOpen = 1.0'), LIGHTS.indexOf('// Street lamps stand')) + `
vec3 lampLight(vec3 p, vec3 n) {
  if (uNight < 0.5) return vec3(0.0); float s = texture2D(uLampMap, vec2(-p.z / 50.0 + 0.5, (p.x - (p.x > 29.0 ? 58.0 : 0.0)) / 60.0 + 0.5)).r, up = clamp(p.y - 9.0 * vRoad.y, 0.0, 6.0), under = vRoad.x * step(p.y, 0.4);
  return vec3(1.0, 0.66, 0.34) * (3.0 * s * s * 9.55 / (9.55 - up) * (0.9 + 0.12 * n.y)) * (1.0 - 0.9 * smoothstep(0.5, 1.0, under)) + vec3(1.0, 0.84, 0.62) * smoothstep(0.90, 1.0, under) * 0.42;
}
` + LIGHTS.slice(LIGHTS.indexOf('// The player\'s own headlamps'), LIGHTS.indexOf('vec3 airTo(')).replace('if (f < 0.4)', 'if (f < 0.4 || f > 130.0)') + `
vec3 airTo(vec3 c, vec3 p) { return mix(c, vAir.rgb, vAir.a); }
` + LIGHTS.slice(LIGHTS.indexOf('float hash21')) + FILM;
const AIR_LITE = `{ vRoad = vec2(roadDip(-wq.z), roadFly(-wq.z)); vec3 d = wq.xyz - cameraPosition; float r = max(length(d), 0.01); d /= r; float s = max(dot(d, uSunDir), 0.0); vAir = vec4(uFogCol + uFogGlow * (s * s * s * s * s * s * s) + vec3(0.25, 0.28, 0.36) * uFlash, clamp(1.0 - exp(-pow(r * uFogK, 1.25)), 0.0, 1.0)); }`;
const cheap = s => LITE ? s.replaceAll('roadDip(-vWp.z)', 'vRoad.x').replaceAll('roadFly(-vWp.z)', 'vRoad.y') : s;

// Adds the shared light, fog and a world position to one of Three.js's own materials.
export function share(sh, opts = {}) {
  Object.assign(sh.uniforms, U, opts.uniforms || {});
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\n${HEAD}\nvarying vec3 vWp;\n${LITE ? 'varying vec4 vAir; varying vec2 vRoad;' : ''}\n${opts.vertPars || ''}`)
    .replace('#include <project_vertex>', `vec4 wq = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wq = instanceMatrix * wq;
      #endif
      wq = modelMatrix * wq; ${opts.vertWorld || ''} vWp = wq.xyz; ${LITE ? AIR_LITE : ''} vec4 mvPosition = viewMatrix * wq; gl_Position = projectionMatrix * mvPosition;`)
    .replace('#include <worldpos_vertex>', '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\n vec4 worldPosition = wq;\n#endif');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vWp;\n${HEAD}\n${LITE ? LIGHTS_LITE : LIGHTS}\n${opts.fragPars || ''}`)
    .replace('#include <map_fragment>', `gOpen = sunOpen(vWp, ${opts.high ? '0.0' : '1.0'});\n#include <map_fragment>`)
    .replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= gOpen;').replaceAll('RE_Direct( directLight', 'gDir = directLight.color; RE_Direct( directLight'))
    .replace('#include <opaque_fragment>', `outgoingLight = airTo(outgoingLight, vWp);\n#include <opaque_fragment>${LITE ? '\n gl_FragColor.rgb = film(gl_FragColor.rgb);' : ''}`);
}
// Call after a material has put its own code in.
export const lighter = sh => { sh.fragmentShader = cheap(sh.fragmentShader); };

// ---------------------------------------------------------------- the road surface (metres; x repeats after 1800)
export const ROAD_FRAG = `
  float gx = mod(-vWp.z, 1800.0), gy = vWp.x, fx = gx, side = 1.0;
  if (gy > 45.0) { gy = 58.0 - gy; side = -1.0; }                    // the other carriageway is this one turned round
  float ay = abs(gy); vec2 P = vec2(gx, gy);
  float far = length(vWp - cameraPosition), fine = 1.0 - smoothstep(20.0, 90.0, far);
  float n = 0.5 * cells(P * (64.0 / 1800.0)).g + 0.25 * cells(P * (256.0 / 1800.0)).r + 0.125 * cells(P * (1024.0 / 1800.0)).r;
  vec3 col = mix(vec3(0.066, 0.066, 0.068), vec3(0.13, 0.126, 0.12), clamp(n * 1.25, 0.0, 1.0));
  vec3 det = texture2D(uAsphalt, P / 2.25).rgb, det2 = texture2D(uAsphalt, vec2(P.x, P.y + 0.31) / 0.6).rgb;
  col *= mix(det, det2, 0.4 * fine) * 3.3;
  float rough = 0.84 - n * 0.06;
  float within = mod(gy + 7.4, 3.7) - 1.85, onLane = step(ay, 7.4);
  col *= 1.0 - (1.0 - smoothstep(0.18, 0.45, abs(abs(within) - 0.88))) * onLane * 0.24;
  vec2 cell = vec2(floor(gx / 25.0), floor((gy + 8.5) / 3.7)), lc = vec2(fract(gx / 25.0), fract((gy + 8.5) / 3.7));
  float rp = step(0.8, hash21(cell + 7.31)) * step(0.18, lc.x) * step(lc.x, 0.18 + 0.55 * hash21(cell + 3.7)) * step(0.12, lc.y) * step(lc.y, 0.88);
  col = mix(col, vec3(0.030), rp);
  float jd = abs(fract(gx / 15.0 + 0.5) - 0.5) * 15.0; col *= 1.0 - (1.0 - smoothstep(0.01, 0.035 + far * 0.0008, jd)) * 0.5 * fine;
  float sh = smoothstep(7.46, 7.54, ay); col = mix(col, col * 1.25 + vec3(0.012, 0.010, 0.006), sh);
  col = mix(col, vec3(0.07, 0.06, 0.045), smoothstep(8.25, 8.5, ay) * 0.7);
  vec2 tc = vec2(floor(gx / 18.0), floor((gy + 8.5) / 1.85)); float th = hash21(tc + 1.7);
  float tw = sin(gx / 1.4 + th * 30.0) * 0.5 + sin(gx / 0.47 + th * 9.0) * 0.12, tl = fract((gy + 8.5) / 1.85) * 1.85 - 0.925;
  col = mix(col, vec3(0.012), 0.55 * step(0.93, th) * (1.0 - smoothstep(0.008, 0.018 + far * 0.001, abs(tl - tw))) * onLane * fine);
  col *= 1.0 - (1.0 - smoothstep(0.10, 0.38, abs(within))) * onLane * clamp(n * 2.2 - 0.7, 0.0, 1.0) * 0.35;
  float sc = floor(gx / 90.0), sh2 = hash21(vec2(sc, 4.2)), sl = fract(gx / 90.0) * 90.0;
  float slane = -7.4 + (floor(sh2 * 4.0) + 0.5) * 3.7 + sin(sl / 9.0) * 0.6;
  col *= 1.0 - step(0.45, sh2) * step(sl, 26.0) * (1.0 - smoothstep(0.07, 0.11, abs(abs(gy - slane) - 0.78))) * (1.0 - sl / 26.0) * 0.55;
  // thermoplastic lines: white, and yellow on the canal side
  float aa = max(fwidth(gy), 0.005), dash = smoothstep(0.0, 0.004, fract(gx / 12.0)) * (1.0 - smoothstep(0.371, 0.375, fract(gx / 12.0)));
  float m = (1.0 - smoothstep(0.075 - aa, 0.075 + aa, abs(ay - 7.4))) * min(1.0, 0.15 / aa);
  for (int k = 1; k < 4; k++) m = max(m, (1.0 - smoothstep(0.06 - aa, 0.06 + aa, abs(gy + 7.4 - float(k) * 3.7))) * dash * min(1.0, 0.12 / aa));
  float wear = clamp(0.55 + n * 0.7, 0.0, 1.0);
  vec3 paint = mix(vec3(0.8, 0.8, 0.77), vec3(0.80, 0.52, 0.05), step(abs(gy - 7.4), 0.12)) * mix(0.82, 1.0, wear);
  col = mix(col, paint, m * (0.7 + 0.3 * wear)); rough = mix(rough, 0.48, m);
  // cat's eyes in the gaps between the dashes
  float best = 9.0; for (int k = 0; k < 5; k++) best = min(best, abs(gy + 7.4 - float(k) * 3.7));
  float eye = (1.0 - smoothstep(0.04, 0.08, best)) * (1.0 - smoothstep(0.05, 0.10, abs(abs(fract(gx / 12.0 + 0.5) - 0.5) * 12.0 - 4.5)));
  // after dark the tarmac is darker; in the rain it stands in puddles
  float pud = smoothstep(0.40, 0.55, n) * step(ay, 8.5), slick = uNight * (1.0 - m * 0.5);
  col *= mix(1.0, 0.62, slick) * vec3(0.94, 1.0, 1.075); rough = mix(rough, mix(0.44, 0.13, pud), slick * 0.92);
  if (uWet > 0.5) { pud = smoothstep(0.50, 0.60, 0.64 * cells(P * (296.0 / 1800.0)).r + 0.36 * cells(P * (960.0 / 1800.0) + 31.0).g + 0.05 * (1.0 - step(0.45, abs(abs(within) - 0.88)))); col *= mix(0.52, 0.27, pud); rough = mix(0.235, 0.05, pud); }
  vec3 N = vec3(0.0, 1.0, 0.0);
  if (uWet > 0.5) { vec2 r = vec2(sin(gx * 9.0 + uTime * 5.0) + sin(gx * 23.0 - uTime * 7.0 + gy * 11.0), sin(gy * 13.0 + uTime * 4.0) + sin(gy * 31.0 + uTime * 6.0 + gx * 7.0)) * 0.006 * fine; N = normalize(vec3(r.y, 1.0, r.x)); }
  else { vec3 t = texture2D(uAsphaltN, P / 2.25).xyz * 2.0 - 1.0; N = normalize(vec3(t.y * 0.30 * fine, 1.0, t.x * 0.30 * fine)); }
`;
// The light road: the same tarmac, wheel tracks, lines and puddles without the small cracks, joints and patches.
export const ROAD_LITE = `
  float gx = mod(-vWp.z, 1800.0), gy = vWp.x; if (gy > 45.0) gy = 58.0 - gy; float ay = abs(gy), far = length(vWp - cameraPosition), rp = 0.0; vec2 P = vec2(gx, gy), nz = cells(P * (128.0 / 1800.0));
  float n = 0.55 * nz.g + 0.30 * nz.r, within = mod(gy + 7.4, 3.7) - 1.85, onLane = step(ay, 7.4);
  vec3 col = mix(vec3(0.066, 0.066, 0.068), vec3(0.13, 0.126, 0.12), clamp(n * 1.25, 0.0, 1.0)) * texture2D(uAsphalt, P / 2.25).rgb * 3.3; float rough = 0.84 - n * 0.06;
  col *= 1.0 - (1.0 - smoothstep(0.18, 0.45, abs(abs(within) - 0.88))) * onLane * 0.24; col *= 1.0 - (1.0 - smoothstep(0.10, 0.38, abs(within))) * onLane * clamp(n * 2.2 - 0.7, 0.0, 1.0) * 0.35;
  col = mix(col, col * 1.25 + vec3(0.012, 0.010, 0.006), smoothstep(7.46, 7.54, ay)); col = mix(col, vec3(0.07, 0.06, 0.045), smoothstep(8.25, 8.5, ay) * 0.7);
  float aa = max(fwidth(gy), 0.005), ln = abs(mod(gy + 9.25, 3.7) - 1.85), dx = fract(gx / 12.0), ax = max(fwidth(gx) / 12.0, 0.004); if (ax > 0.4) ax = 0.4;
  float m = (1.0 - smoothstep(0.075 - aa, 0.075 + aa, abs(ay - 7.4))) * min(1.0, 0.15 / aa), dash = smoothstep(0.0, ax, dx) * (1.0 - smoothstep(0.375 - ax, 0.375, dx)); m = max(m, (1.0 - smoothstep(0.06 - aa, 0.06 + aa, ln)) * step(ay, 5.5) * dash * min(1.0, 0.12 / aa));
  vec3 paint = mix(vec3(0.8, 0.8, 0.77), vec3(0.80, 0.52, 0.05), step(abs(gy - 7.4), 0.12)) * 0.92; col = mix(col, paint, m * 0.92); rough = mix(rough, 0.48, m);
  float eye = far < 60.0 ? (1.0 - smoothstep(0.04, 0.08, ln)) * step(ay, 7.6) * (1.0 - smoothstep(0.05, 0.10, abs(abs(fract(gx / 12.0 + 0.5) - 0.5) * 12.0 - 4.5))) : 0.0;
  float pud = smoothstep(0.40, 0.55, n) * step(ay, 8.5), slick = uNight * (1.0 - m * 0.5); col *= mix(1.0, 0.62, slick) * vec3(0.94, 1.0, 1.075); rough = mix(rough, mix(0.44, 0.13, pud), slick * 0.92); vec3 N = vec3(0.0, 1.0, 0.0);
  if (uWet > 0.5) { pud = smoothstep(0.50, 0.60, 0.64 * nz.r + 0.36 * nz.g + 0.05 * (1.0 - step(0.45, abs(abs(within) - 0.88)))); col *= mix(0.52, 0.27, pud); rough = mix(0.235, 0.05, pud); }
`;
export const ROAD_SHINE = `
  // What the surface mirrors: the sky, the sun's path on it, and after dark every lamp as a long streak.
  vec3 V = normalize(vWp - cameraPosition), R = reflect(V, N); R.y = abs(R.y);
  float fr = 0.03 + 0.97 * pow(1.0 - clamp(dot(-V, N), 0.0, 1.0), 5.0), gl = clamp(1.0 - rough * 1.7, 0.0, 1.0);
  vec3 shine = skyAt(R) * fr * mix(mix(0.012, 0.10, uNight), 0.60, gl) * uReflect * mix(0.25, 1.0, gOpen);
  float sp = max(dot(R, uSunDir), 0.0); vec3 sheen = vec3(1.0, 0.84, 0.56) * ((pow(sp, 3.0) * 0.012 + pow(sp, 20.0) * 0.022) * (1.0 - uNight) * (1.0 - m) * (1.0 - 0.75 * rp));
  if (uNight > 0.5) {
    R = normalize(mix(vec3(V.x, abs(V.y), V.z), R, 0.25)); float kk = floor(-vWp.z / 50.0 + 0.5), way = V.z < 0.0 ? 1.0 : -1.0, hl = max(length(R.xz), 0.001), row = vWp.x > 29.0 ? 58.0 : 0.0, tight = mix(0.030, 0.012, gl), tall = mix(0.55, 0.20, gl), st = 0.0;
    for (int i = -1; i < 4; i++) for (int s = 0; s < 2; s++) {
      vec2 to = vec2(row + (s == 0 ? -6.95 : 6.95) - vWp.x, -(kk + float(i) * way) * 50.0 - vWp.z); float D = max(length(to), 0.5), a = (to.x * R.z - to.y * R.x) / hl / D / tight, b = ((9.55 + 9.0 * roadFly(-vWp.z) - vWp.y) / D - R.y / hl) / tall;
      st += step(0.0, dot(to, R.xz)) * exp(-a * a - b * b) / (1.0 + D * D * 2.5e-4);
    }
    shine += vec3(1.0, 0.66, 0.34) * st * fr * mix(0.30, 1.5, gl) * 4.5 * smoothstep(-3.6, -1.6, vWp.y) * uReflect;
    vec2 rel = vWp.xz - uCar.xz;
    if (uWet > 0.5 && dot(rel, rel) < 1600.0) {                                    // your own lamps, mirrored
      vec2 rt = vec2(-uFwd.y, uFwd.x); float fo = 0.10 + 0.90 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 3.2); vec3 own = vec3(0.0);
      for (int o = 0; o < 8; o++) {
        float sd = (o & 1) == 1 ? 1.0 : -1.0; int g = o >> 1; bool bk = g == 0 || g == 2; vec3 lp = bk ? vec3(-uTail.x, uTail.yz) : uHead.xyz;
        float lv = g == 0 ? uTail.w : g == 1 ? uHead.w : ((o & 1) == 1 ? uInd.y : uInd.x) * 1.5; if (lv < 0.01) continue;
        vec3 lc = g == 0 ? vec3(1.0, 0.018, 0.010) : g == 1 ? vec3(0.86, 0.93, 1.0) : vec3(1.0, 0.30, 0.012);
        vec2 to = uFwd * lp.x + rt * lp.y * sd - rel; float D = length(to) + 0.25, face = smoothstep(-0.15, 0.75, dot(-to / D, bk ? -uFwd : uFwd));
        float a = max(abs(to.x * R.z - to.y * R.x) / hl - 0.15, 0.0) / D / mix(0.050, 0.026, gl), b = (lp.z / D - R.y / hl) / mix(0.42, 0.26, gl), gr = 1.0 / (1.0 + dot(to, to) * 0.09);
        own += lc * lv * face * (step(0.0, dot(to, R.xz)) * exp(-a * a - b * b) * fo * 3.8 + gr * gr * 0.016);
      }
      shine += own * mix(0.75, 1.2, gl);
    }
  }
`;
export const SHINE_LITE = ROAD_SHINE.replace('for (int i = -1; i < 4; i++)', 'for (int i = 0; i < 3; i++) if (i < 2 || uWet > 0.5)').replace('for (int o = 0; o < 8; o++)', 'for (int o = 0; o < 4; o++)').replace('pow(1.0 - clamp(dot(-V, N), 0.0, 1.0), 5.0)', 'pow(1.0 - clamp(-V.y, 0.0, 1.0), 5.0)').replaceAll('roadFly(-vWp.z)', 'vRoad.y');

export function makeSky() {
  const m = new ShaderMaterial({
    side: BackSide, depthWrite: false, depthTest: false, fog: false, toneMapped: true, uniforms: U,
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; ${HEAD} ${LIGHTS} ${LITE ? FILM : ''}
      void main() {
        vec3 d = normalize(vD); vec3 c = skyAt(d);
        float s = max(dot(d, uSunDir), 0.0);
        if (uNight < 0.5) c += uSunCol * (smoothstep(0.9992, 0.9997, s) * 14.0 + pow(s, 500.0) * 1.2 + pow(s, 40.0) * 0.10);
        else {                                                    // blue hour over Lahore, as in the desktop game
          float up = d.y, h = clamp(up, 0.0, 1.0), ang = atan(d.x, -d.z), town = 0.55 + 0.30 * cos(ang - 0.35) + 0.15 * sin(ang * 3.0 + 1.0);
          c = mix(vec3(0.018, 0.030, 0.080), vec3(0.0065, 0.0125, 0.040), smoothstep(0.12, 0.75, h)); c = mix(vec3(0.090, 0.062, 0.088), c, smoothstep(0.0, 0.26, h));
          c += vec3(0.26, 0.105, 0.040) * town * exp(-h * 9.0) + vec3(0.10, 0.030, 0.055) * town * exp(-h * 4.0);
          float a = acos(clamp(dot(d, uSunDir), -1.0, 1.0)); vec3 moon = vec3(1.0, 0.95, 0.84) * ((1.0 - smoothstep(0.0205, 0.0220, a)) * 1.7 + exp(-a * 34.0) * 0.16 + exp(-a * 7.0) * 0.045);
          float cl = 0.0; vec2 q = vec2(-d.z, d.x) / (max(up, 0.0) + 0.12) * 1.15 + uTime * vec2(0.0012, 0.0005);
          if (up > 0.015) { cl = 0.55 * cells(q).r + 0.275 * cells(mat2(1.6, 1.2, -1.2, 1.6) * q + 7.3).r + 0.1375 * cells(mat2(1.12, 3.84, -3.84, 1.12) * q + 19.0).r + 0.069 * cells(q * 8.0 + 41.0).r; cl = smoothstep(0.50, 0.86, cl) * smoothstep(0.015, 0.14, up); }
          if (uWet > 0.5) {
            float lump = 0.62 + 0.75 * cl; c = vec3(0.034, 0.030, 0.046) * lump + vec3(0.21, 0.105, 0.085) * (0.6 + 0.8 * town) * exp(-h * 3.2) * lump + vec3(0.030, 0.012, 0.040) * exp(-h * 1.6);
            c = mix(c, vec3(dot(c, vec3(0.333))), 0.35) * 0.62 + vec3(0.5, 0.55, 0.7) * uFlash * (0.4 + cl);
          } else {
            vec2 g = vec2(ang, asin(clamp(up, -1.0, 1.0))) * 57.2958 * 1.55, i = floor(g), f = fract(g) - 0.5; float n = hash21(i + 200.0), n2 = fract(n * 91.7); vec2 o = (vec2(n2, fract(n * 47.3)) - 0.5) * 0.7;
            vec3 st = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.86, 0.7), n2) * step(0.82, n) * exp(-dot(f - o, f - o) * 420.0) * (0.10 + 0.5 * pow(n2, 5.0)) * (0.75 + 0.25 * sin(uTime * (2.0 + n2 * 3.0) + n * 40.0));
            vec3 cc = vec3(0.105, 0.105, 0.165) * (0.22 + 0.9 * pow(s, 5.0)) + vec3(0.17, 0.075, 0.045) * town * exp(-h * 5.0);
            c = mix(c + moon + st * smoothstep(0.08, 0.35, h), cc + moon * 0.35, cl * 0.82);
          }
        }
        gl_FragColor = vec4(c, 1.0); ${LITE ? END() : `
        #include <tonemapping_fragment>
        #include <colorspace_fragment>`}
      }` });
  const s = new Mesh(new SphereGeometry(1, 32, 24), m); s.frustumCulled = false; s.renderOrder = 1000; s.name = 'sky';
  m.depthTest = true;                                   // drawn last, only where nothing else was: no pixel of sky is painted for nothing
  return s;
}
