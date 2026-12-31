import { raw, unzip } from './load.js';
// Canal Road: ground, road, kerbs, canal, trees, houses, shops, bridges, signs, lamps and boost rings.
// Every kind of object is drawn in one call however many there are. The lists are rebuilt every 50 m from tiles worked out once.
import { AdditiveBlending, CustomBlending, MaxEquation, OneFactor, RGFormat, Color, OrthographicCamera, RGBAFormat, Scene, UnsignedByteType, Vector2, WebGLRenderTarget, BufferAttribute, BufferGeometry, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshLambertMaterial, MeshBasicMaterial, NoColorSpace, Points, RepeatWrapping, ShaderMaterial, SRGBColorSpace, Texture, DynamicDrawUsage, DoubleSide } from 'three';
import { U, share, lighter, plain, END, endPars, endUniforms, ROAD_FRAG, ROAD_LITE, ROAD_SHINE, SHINE_LITE, makeSky, GLSL_ROAD } from './look.js';
import { LITE } from './tier.js';
import { SETS, placeTile, mod, strings } from './layout.js';
import { PERIOD, TILE, height, laneY } from './road.js';

const base = new URL('../assets/', import.meta.url).href;
export async function loadTexture(name, o = {}) {
  const r = await fetch(`${base}tex/${name}.webp`); if (!r.ok) throw new Error(`Picture ${name} is missing`);
  const img = await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const t = new Texture(img); t.flipY = false; t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = o.linear ? NoColorSpace : SRGBColorSpace; t.anisotropy = LITE ? (o.aniso > 4 ? 4 : 2) : o.aniso || 4;
  t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.needsUpdate = true; return t;
}

let SW = 448, SH = 1024; const fits = gl => { if (LITE) [SW, SH] = gl.capabilities.maxTextureSize >= 8192 ? [336, 768] : [224, 512]; };          // the shade strip is 18 pieces wide
// ---------------------------------------------------------------- the scenery's one material (part number -> look)
const PALETTE = 'vec3 pal(float r) { int i = int(r * 6.99); return i == 0 ? vec3(0.60, 0.57, 0.50) : i == 1 ? vec3(0.62, 0.52, 0.38) : i == 2 ? vec3(0.55, 0.55, 0.53) : i == 3 ? vec3(0.58, 0.47, 0.36) : i == 4 ? vec3(0.64, 0.60, 0.46) : i == 5 ? vec3(0.50, 0.53, 0.52) : vec3(0.52, 0.38, 0.30); }';
const PARTS_FRAG = part => `
  vec3 nW = normalize(inverseTransformDirection(normalize(vNormal) * faceDirection, viewMatrix));
  vec3 q = vec3(mod(-vWp.z, 1800.0), vWp.x, vWp.y);                    // forward, across, up
  vec2 hv = abs(nW.y) > 0.7 ? q.xy : (abs(nW.z) > abs(nW.x) ? q.yz : q.xz);
  int P = int(vPart + 0.5); float ao = vCol.r, hide = 0.0, shiny = 0.0, spec = 0.0; vec3 c = vec3(0.4), glow = vec3(0.0); float grimy = 0.0;
  float gfine = texture2D(uConcrete, hv / 2.4).g;
  if (P == ${part.plaster_w} || P == ${part.plaster}) { c = pal(vRnd.x); grimy = 1.0; }
  else if (P == ${part.trim}) { c = vec3(0.60, 0.59, 0.56); grimy = 1.15; }
  else if (P == ${part.white}) { c = vec3(0.62, 0.62, 0.60); grimy = 0.7; }
  else if (P == ${part.concrete}) { c = vec3(0.40, 0.39, 0.365); grimy = 1.1; }
  else if (P == ${part.barrier}) { c = vec3(0.46, 0.45, 0.42); grimy = 1.3; }
  else if (P == ${part.frame}) c = vec3(0.035) * mix(0.6, 1.0, ao);
  else if (P == ${part.rail_dark}) c = vec3(0.019);
  else if (P == ${part.steel}) { c = vec3(0.36, 0.37, 0.38) * mix(0.5, 1.0, ao); spec = 0.35; shiny = 24.0; }
  else if (P == ${part.window}) {
    vec3 cl = floor(q / vec3(2.25, 2.25, 3.35)); float rr = fract(sin(dot(cl, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float cu = step(0.45, rr) * step(0.30 + 0.35 * fract(rr * 9.0), abs(vUv2.x * 2.0 - 1.0));
    c = mix(vec3(0.012, 0.015, 0.018), (fract(rr * 23.0) > 0.5 ? vec3(0.20, 0.17, 0.13) : vec3(0.13, 0.05, 0.04)) * (0.35 + 0.15 * sin(vUv2.x * 90.0)), cu); spec = 1.0; shiny = 200.0;
    glow = uNight * step(0.5, uNight) * step(0.38, rr) * mix(0.2, 1.0, fract(rr * 41.0)) * (0.55 + 0.6 * vUv2.y) * (fract(rr * 77.0) > 0.75 ? vec3(0.75, 0.88, 1.0) : vec3(1.0, 0.70, 0.38)) * 0.75;
  }
  else if (P == ${part.shopglass}) {
    float rr = fract(sin(dot(floor(q.xy / 4.5), vec2(12.98, 78.2))) * 4375.5), sh = step(0.12, fract(vUv2.y * 5.0)), it = fract(sin(dot(floor(vec2(vUv2.x * 26.0, vUv2.y * 5.0)), vec2(12.98, 78.2)) + rr * 50.0) * 4375.5);
    c = mix(vec3(0.05, 0.04, 0.03), mix(vec3(0.10, 0.05, 0.03), vec3(0.06, 0.10, 0.12), it) * (0.4 + it), sh) * 0.8; spec = 0.9; shiny = 200.0;
    glow = mix(vec3(1.0, 0.62, 0.34), vec3(0.65, 0.88, 1.0), it) * (0.25 + it * it) * (0.35 + 0.65 * sh) * (0.05 + 1.1 * uNight) * (rr > 0.2 ? 1.0 : 0.15);
  }
  else if (P == ${part.curtain}) { vec2 k = floor(vUv2); float v = fract(sin(dot(k, vec2(12.98, 78.2)) + vRnd.x * 40.0) * 4375.5); c = mix(vec3(0.012, 0.030, 0.040), vec3(0.030, 0.050, 0.055), v); spec = mix(0.55, 0.22, uNight); shiny = 300.0; glow = step(0.5, uNight) * step(0.62, v) * mix(0.2, 0.9, fract(v * 31.0)) * vec3(1.0, 0.80, 0.48) * 1.05; }
  else if (P == ${part.spandrel}) c = (vRnd.x > 0.5 ? vec3(0.30, 0.31, 0.32) : vec3(0.11, 0.13, 0.15)) * mix(0.6, 1.0, ao);
  else if (P == ${part.stone}) { vec2 g = hv / vec2(0.62, 0.21); g.x += 0.37 * floor(g.y); vec2 cl = floor(g), f2 = abs(fract(g) - 0.5); c = mix(vec3(0.34, 0.28, 0.21), vec3(0.47, 0.41, 0.33), fract(sin(dot(cl, vec2(12.98, 78.2))) * 4375.5)) * mix(0.45, 1.0, 1.0 - smoothstep(0.44, 0.5, max(f2.x * 0.98, f2.y))); grimy = 0.7; }
  else if (P == ${part.paver}) { vec2 g = q.xy / vec2(0.24, 0.12); g.x += 0.5 * mod(floor(g.y), 2.0); c = mix(vec3(0.34, 0.31, 0.28), vec3(0.42, 0.27, 0.21), step(0.62, fract(sin(dot(floor(g), vec2(12.98, 78.2))) * 4375.5))) * 0.85; grimy = 1.0; }
  else if (P == ${part.brick_w}) { c = texture2D(uBrick, hv / 2.0).rgb * vec3(1.02, 0.92, 0.86); grimy = 1.0; }
  else if (P == ${part.brick}) { c = texture2D(uBrick, q.xz / 2.0).rgb; float road = step(abs(q.y), 10.5) + step(abs(q.y - 58.0), 10.5); c = mix(c, c * vec3(0.35, 0.42, 0.3), clamp((-q.z - 1.1) / 0.3, 0.0, 1.0) * (1.0 - min(road, 1.0)));
    float k = abs(cos(q.x * 3.14159 / 3.0)); glow = c * vec3(1.0, 0.84, 0.62) * min(road, 1.0) * step(q.z, -0.3) * (0.30 + 0.70 * k * k) * exp(-max(-0.2 - q.z, 0.0) / 4.2) * mix(1.0, 0.95, uNight); c = mix(c, mix(c, vec3(dot(c, vec3(0.33))), 0.22) * 1.5, min(road, 1.0) * (1.0 - uNight)); }
  else if (P == ${part.wood}) { float b = floor(hv.y / 0.14), v = fract(sin(b * 12.98) * 4375.5); c = mix(vec3(0.13, 0.055, 0.022), vec3(0.24, 0.115, 0.05), v) * (fract(hv.y / 0.14) < 0.07 ? 0.35 : 1.0) * mix(0.45, 1.0, ao); }
  else if (P == ${part.tank}) c = (vRnd.x > 0.5 ? vec3(0.02, 0.06, 0.16) : vec3(0.03)) * mix(0.5, 1.0, ao);
  else if (P == ${part.railglass}) { c = vec3(0.05, 0.075, 0.08); spec = 1.0; shiny = 200.0; }
  else if (P == ${part.shutter}) c = mix(vec3(0.30, 0.31, 0.32), vec3(0.08, 0.16, 0.24), step(0.6, fract(vRnd.x * 5.0))) * (0.75 + 0.2 * sin(hv.y * 62.0)) * mix(0.5, 1.0, ao);
  else if (P == ${part.shopsign}) { c = texture2D(uShops, vUv2).rgb * mix(0.7, 1.0, ao); glow = c * (0.02 + 0.9 * uNight); }
  else if (P == ${part.awning}) c = (fract(vUv2.x * 5.0) > 0.5 ? vec3(0.62, 0.60, 0.54) : (vRnd.x > 0.5 ? vec3(0.36, 0.035, 0.03) : vec3(0.03, 0.18, 0.10))) * mix(0.55, 1.0, ao);
  else if (P == ${part.roofing}) { c = vec3(0.36, 0.33, 0.29); grimy = 1.0; }
  else if (P == ${part.lampglobe}) { c = vec3(0.7, 0.68, 0.62); glow = vec3(1.0, 0.80, 0.52) * (0.04 + 3.5 * uNight * step(0.5, uNight)); }
  else if (P == ${part.gate}) c = vRnd.x < 0.25 ? vec3(0.016) : vRnd.x < 0.5 ? vec3(0.02, 0.055, 0.035) : vRnd.x < 0.75 ? vec3(0.10, 0.045, 0.02) : vec3(0.05);
  else if (P == ${part.grass}) { c = mix(texture2D(uGrass, q.xy / 1.8).rgb, texture2D(uGrass, q.yx / 6.0).rgb, 0.45) * vec3(0.95, 0.88, 0.85); float d = max(1.0 - smoothstep(0.0, 3.0, abs(q.y) - 8.8), 1.0 - smoothstep(0.0, 2.6, abs(q.y - 58.0) - 8.6)); c = mix(c, texture2D(uSoil, q.xy / 2.5).rgb, d * 0.75); }
  else if (P == ${part.bank}) { float k = clamp((q.z + 0.7) / 0.6 + (vnoise(q.xy / 2.5, 720.0) - 0.5) * 0.9, 0.0, 1.0); c = mix(texture2D(uSoil, vec2(q.x, q.y + q.z) / 2.25).rgb * 0.85, texture2D(uGrass, q.xy / 1.8).rgb * vec3(0.9, 0.95, 0.8), k); }
  else if (P == ${part.canal_water}) {
    c = 0.6 * mix(vec3(0.020, 0.030, 0.016), vec3(0.040, 0.046, 0.024), vnoise(q.xy / 6.0, 300.0)); vec2 a = q.xy * 0.31 + vec2(uTime * 0.09, uTime * 0.02), b = q.xy * 0.83 - vec2(uTime * 0.13, -uTime * 0.05);
    vec2 d = vec2(sin(a.x + 1.3 * sin(a.y)) + 0.5 * sin(b.x * 1.3 + b.y), cos(a.y) + 0.5 * cos(b.y * 1.7 - b.x)) * 0.05; nW = normalize(vec3(d.y, 1.0, -d.x)); spec = 0.55; shiny = 120.0; hide = 1.0; }
  else if (P == ${part.kerb}) c = mix(vec3(0.025), vec3(0.78, 0.60, 0.05), step(0.5, fract(q.x / 2.0))) * (0.7 + 0.6 * gfine);
  else if (P == ${part.rail}) { c = mix(vec3(0.03, 0.20, 0.085), vec3(0.16, 0.13, 0.10), clamp((vnoise(q.xy * 0.9, 1620.0) - 0.7) * 4.0, 0.0, 1.0) * 0.6); spec = 0.2; shiny = 20.0; }
  else if (P == ${part.fascia}) { c = mix(vec3(0.055, 0.21, 0.115), vec3(0.62, 0.61, 0.57), step(0.5, fract(q.x / 6.0))); grimy = 0.9; }
  else if (P == ${part.pier}) { c = q.z < 1.25 ? (fract((q.z + (abs(nW.z) > abs(nW.x) ? q.y : q.x)) / 0.6) > 0.5 ? vec3(0.70, 0.50, 0.04) : vec3(0.03)) : vec3(0.44, 0.43, 0.40); grimy = 0.9; }
  else if (P == ${part.rubber}) c = vec3(0.012);
  else if (P == ${part.repanel}) { vec2 g = q.xz / 1.5; g.x += 0.5 * mod(floor(g.y), 2.0); vec2 f2 = abs(fract(g) - 0.5); c = vec3(0.43, 0.415, 0.38) * mix(0.42, 1.0, 1.0 - smoothstep(0.478, 0.49, max(f2.x, f2.y))); grimy = 1.2; }
  else if (P == ${part.planter}) { c = vec3(0.36, 0.17, 0.11); grimy = 0.8; }
  else if (P == ${part.tunnel_light}) { c = vec3(0.9); glow = vec3(1.0, 0.9, 0.74) * 4.0; }
  else if (P == ${part.asphalt}) c = texture2D(uConcrete, q.xy / 4.0).rgb * 0.22;
  else if (P == ${part.paint}) { c = vec3(0.62, 0.62, 0.58); grimy = 1.2; }
  else if (P == ${part.billboard}) { c = texture2D(uBill, vec2((mod(vRnd.y, 2.0) + vUv2.x) * 0.5, 1.0 - (floor(vRnd.y * 0.5) + 1.0 - vUv2.y) * 0.25)).rgb; glow = c * (0.03 + 0.55 * uNight); }
  else if (P == ${part.sign}) { c = texture2D(uSigns, vec2(vUv2.x, 1.0 - (vRnd.y + 1.0 - vUv2.y) * 0.25)).rgb; glow = c * (0.05 + 0.30 * uNight); }
  else if (P == ${part.lamp_glow}) { c = vec3(0.9, 0.88, 0.82); glow = vec3(1.0, 0.82, 0.58) * (0.1 + 9.0 * step(0.5, uNight)); }
  else if (P == ${part.cam_body}) c = vec3(0.65, 0.48, 0.02);
  else if (P == ${part.cam_glass}) { c = vec3(0.01); glow = vec3(1.0, 0.05, 0.02) * uNight * 2.0; }
  if (grimy > 0.0) {                                                     // rain streaks from the top, splash at the bottom, dirt in the corners
    float st = texture2D(uConcrete, vec2(hv.x / 1.8, hv.y / 22.5)).g, big = texture2D(uConcrete, hv / 18.0).g, wall = 1.0 - clamp(abs(nW.y) * 1.5, 0.0, 1.0);
    float dirt = clamp((0.36 - st) * 5.0, 0.0, 1.0) * wall * 0.55 + clamp((0.33 - big) * 4.0, 0.0, 1.0) * 0.30 + clamp(1.0 - q.z / 0.55, 0.0, 1.0) * step(-0.1, q.z) * wall * 0.35;
    c *= 0.86 + 0.42 * gfine; c = mix(c, c * vec3(0.46, 0.42, 0.36), clamp(dirt * grimy, 0.0, 1.0)) * mix(0.42, 1.0, ao);
  }
  diffuseColor.rgb = c;`;
const WALLS = part => LITE ? PARTS_FRAG(part).replace('big = texture2D(uConcrete, hv / 18.0).g,', 'big = 0.5,') : PARTS_FRAG(part);
const LIT = `
  float under = roadDip(-vWp.z) * step(vWp.y, 0.6) * step(abs(abs(vWp.x - 29.0) - 29.0), 11.0), roofed = step(abs(wrapAt(-vWp.z, 525.0)), 22.0);
  vec3 ambient = mix(uAmbLow, uAmb, nW.y * 0.5 + 0.5) * mix(mix(0.50, 1.0, min(abs(nW.y) * 1.4, 1.0)), 1.0, max(min(under * 4.0, 1.0), uNight)) * (1.0 - under * mix(0.0, mix(-3.2, 0.60, uNight), roofed));
  totalEmissiveRadiance = diffuseColor.rgb * (ambient + lampLight(vWp, nW) + beamLight(vWp, nW) + glowLight(vWp, nW)) + glow;`;
const SPEC = `
  if (spec > 0.0) { vec3 V = normalize(vWp - cameraPosition), Rf = reflect(V, nW); float fr = 0.04 + 0.96 * pow(max(1.0 - abs(dot(V, nW)), 0.0), 5.0);
    totalEmissiveRadiance += (mix(skyAt(Rf), vec3(0.060, 0.060, 0.036) * (1.0 - 0.95 * uNight), hide * (1.0 - smoothstep(0.45, 0.85, Rf.y))) * min(fr * 1.6 + 0.10 * spec, 1.0) * spec + uSunCol * pow(max(dot(Rf, uSunDir), 0.0), shiny) * spec * 0.6 * gOpen) * uReflect; }`;

export class World {
  constructor(scene) {
    this.scene = scene; this.group = new Group(); this.group.name = 'world'; scene.add(this.group);
    this.origin = 0; this.step = NaN; this.tiles = new Map(); this.view = 3; this.trim = 0; this.reach = 1200; this.models = {}; this.rings = [];
  }

  async load(gl, progress = () => {}) {
    const names = ['asphalt', 'asphalt_n', 'bark', 'billboards', 'brick', 'concrete', 'foliage', 'grass', 'shops', 'signs', 'soil']; let done = 0;
    const tick = p => p.then(v => { progress(++done / (names.length + 1)); return v; });
    const [bin, ...tex] = await Promise.all([tick(raw('world.bin').then(unzip)),
      ...names.map(n => tick(loadTexture(n, { linear: n.endsWith('_n'), aniso: n.startsWith('asphalt') ? 8 : 4 })))]);
    const T = Object.fromEntries(names.map((n, i) => [n, { value: tex[i] }]));
    this.unpack(bin); this.materials(T); this.batches(); this.pictures(gl, T); this.shades(gl, T); this.ground(T); this.bulbs();
    this.sky = makeSky(); this.scene.add(this.sky);
  }

  unpack(buf) {
    const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), at = 4 + n;
    this.part = Object.fromEntries(head.parts.map((p, i) => [p, i]));
    const half = h => { const s = h & 0x8000 ? -1 : 1, e = h >> 10 & 31, f = h & 1023; return s * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * f / 1024); };
    for (const [name, m] of Object.entries(head.models)) {
      // file axes: x forward, y up, z across -> scene: X = z, Y = y, Z = -x
      const p = new Uint16Array(buf, at + m.p, m.n * 3), q = new Int8Array(buf, at + m.nrm, m.n * 3), t = new Uint16Array(buf, at + m.uv, m.n * 2), pos = new Float32Array(m.n * 3), nor = new Int8Array(m.n * 4), uv = new Float32Array(m.n * 2);
      const at3 = (i, k) => m.lo[k] + p[i * 3 + k] / 65535 * m.size[k];
      for (let i = 0; i < m.n; i++) {
        pos[i * 3] = at3(i, 2); pos[i * 3 + 1] = at3(i, 1); pos[i * 3 + 2] = -at3(i, 0);
        nor[i * 4] = q[i * 3 + 2]; nor[i * 4 + 1] = q[i * 3 + 1]; nor[i * 4 + 2] = -q[i * 3]; uv[i * 2] = half(t[i * 2]); uv[i * 2 + 1] = 1 - half(t[i * 2 + 1]);
      }
      const idx = m.wide ? new Uint32Array(buf, at + m.i, m.ni) : new Uint16Array(buf, at + m.i, m.ni), kind = new Uint8Array(buf, at + m.m, m.n), col = new Uint8Array(m.n * 4), c0 = new Uint8Array(buf, at + m.c, m.n * 3), pt = new Float32Array(m.n);
      for (let i = 0; i < m.n; i++) { pt[i] = kind[i]; col.set(c0.subarray(i * 3, i * 3 + 3), i * 4); }
      const attrs = { position: new BufferAttribute(pos, 3), normal: new BufferAttribute(nor, 4, true), uv: new BufferAttribute(uv, 2), tone: new BufferAttribute(col, 4, true), part: new BufferAttribute(pt, 1) };
      const leaf = this.part.foliage, green = /^(Tree|Bush|Hedge)/.test(name), cut = [], solid = [];
      for (let i = 0; i < idx.length; i += 3) (green || kind[idx[i]] === leaf ? cut : solid).push(idx[i], idx[i + 1], idx[i + 2]);
      const make = list => { if (!list.length) return null; const g = new BufferGeometry(); for (const k in attrs) g.setAttribute(k, attrs[k]); g.setIndex(m.n > 65535 ? new BufferAttribute(new Uint32Array(list), 1) : new BufferAttribute(new Uint16Array(list), 1)); return g; };
      this.models[name] = { cut: make(cut), solid: make(solid), x: [m.lo[0], m.lo[0] + m.size[0]], name, r: Math.hypot(Math.max(Math.abs(m.lo[0]), Math.abs(m.lo[0] + m.size[0])), Math.max(Math.abs(m.lo[2]), Math.abs(m.lo[2] + m.size[2]))) };
      if (m.fn) for (const [tail, a, n] of [['~', m.fi, m.fn], ['~~', m.gi, m.gn]]) this.models[name + tail] = { solid: make([...(m.wide ? new Uint32Array(buf, at + a, n) : new Uint16Array(buf, at + a, n))]), cut: null };
    }
  }

  materials(T) {
    const tex = { uConcrete: T.concrete, uBrick: T.brick, uShops: T.shops, uSigns: T.signs, uBill: T.billboards, uGrass: T.grass, uSoil: T.soil }, decl = `uniform sampler2D ${Object.keys(tex).join(', ')};`;
    const vertPars = 'attribute float part; attribute vec4 tone; attribute vec2 iRnd; attribute vec2 uv; flat varying float vPart; varying vec4 vCol; flat varying vec2 vRnd; varying vec2 vUv2;';
    const set = 'vPart = part; vCol = tone; vRnd = iRnd; vUv2 = uv;';
    const vp = vertPars.replace('attribute vec2 uv; ', '');
    this.solid = new MeshLambertMaterial();
    this.solid.onBeforeCompile = sh => {
      share(sh, { high: 1, uniforms: tex, vertPars: vp, vertWorld: set, fragPars: `${decl} flat varying float vPart; varying vec4 vCol; flat varying vec2 vRnd; varying vec2 vUv2; ${PALETTE}` });
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '').replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${WALLS(this.part)}\n${LIT}\n${SPEC}`); lighter(sh);
    };
    const leafy = { uLeaf: T.foliage, uBark: T.bark };
    this.leaves = new MeshLambertMaterial({ side: DoubleSide });
    this.leaves.onBeforeCompile = sh => {
      share(sh, { high: 1, uniforms: leafy, vertPars: vp, fragPars: 'uniform sampler2D uLeaf, uBark; flat varying float vPart; varying vec4 vCol; flat varying vec2 vRnd; varying vec2 vUv2;',
        vertWorld: `${set} { float sw = tone.g; float s = sin(uTime * 1.3 - wq.z * 0.6 + wq.x * 0.8 + iRnd.x * 6.0) + 0.45 * sin(uTime * 2.9 + wq.y * 1.3); wq.xyz += vec3(0.7, 0.15, -1.0) * s * 0.045 * sw * (1.0 + uWet); }` });
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '')
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          vec3 nW = normalize(inverseTransformDirection(normalize(vNormal), viewMatrix)), glow = vec3(0.0); 
          if (int(vPart + 0.5) == ${this.part.foliage}) {
            vec4 t = texture2D(uLeaf, vUv2, -0.6); vec2 px = fwidth(vUv2) * 1024.0; float mip = max(0.0, 0.5 * log2(max(dot(px, px), 1.0)));
            if (t.a * (1.0 + mip * 0.28) < 0.5) discard;
            vec3 tint = mix(vec3(0.88, 0.98, 0.84), vec3(1.18, 1.06, 0.74), vCol.b) * mix(0.86, 1.10, fract(vRnd.x * 7.31));
            vec3 g = mix(t.rgb * tint, dot(t.rgb, vec3(0.3, 0.6, 0.1)) * vec3(1.12, 1.02, 0.80), 0.24 + 0.12 * vRnd.x);
            diffuseColor.rgb = g * mix(0.30, 1.12, vCol.r);
            float back = pow(max(dot(normalize(vWp - cameraPosition), uSunDir), 0.0), 3.0);      // sunlight shining through the leaves
            glow = mix(t.rgb, vec3(dot(t.rgb, vec3(0.3, 0.6, 0.1))), 0.18) * (vec3(1.05, 1.12, 0.62) * uSunCol * gOpen * (0.44 + 0.50 * back) + uAmb * vec3(0.95, 1.30, 1.25) * (1.0 - uNight)) * mix(0.16, 1.05, vCol.r);
            nW = normalize(nW * 0.6 + vec3(0.0, 0.8, 0.0));
          } else diffuseColor.rgb = texture2D(uBark, vUv2).rgb * mix(vec3(0.95, 0.9, 0.85), vec3(1.15, 1.12, 1.05), vRnd.x) * mix(0.45, 1.0, vCol.r);
          ${LIT}`); lighter(sh);
    };
  }

  batches() {
    // [model, most copies at once, casts a shadow, name of the list]
    const kinds = [...new Set(SETS.map(s => s.model))]; this.lists = {};
    const add = (key, model, max, shadow) => {
      const M = this.models[model], l = { meshes: [], max, n: 0, mat: new Float32Array(max * 16), rnd: new Float32Array(max * 2) };
      for (const [g, mat] of [[M.solid, this.solid], [M.cut, this.leaves]]) {
        if (!g) continue;
        const geo = g.clone(); for (const k in g.attributes) geo.setAttribute(k, g.attributes[k]); geo.setIndex(g.index);
        const rnd = new InstancedBufferAttribute(l.rnd, 2).setUsage(DynamicDrawUsage); geo.setAttribute('iRnd', rnd);
        const im = new InstancedMesh(geo, mat, 1); im.instanceMatrix = new InstancedBufferAttribute(l.mat, 16).setUsage(DynamicDrawUsage); im.count = 0;
        im.frustumCulled = false; im.castShadow = !!shadow; im.receiveShadow = true; im.name = key; im.rnd = rnd; im.renderOrder = mat === this.leaves ? 20 : key === 'CanalSection' ? 410 : 0;
        this.group.add(im); l.meshes.push(im);
      }
      this.lists[key] = l;
    };
    for (const k of kinds) {
      if (k.startsWith('Tree')) { add(`${k}:near`, `${k}_LOD1`, 160, 0); add(`${k}:far`, `${k}_LOD2`, 120, 0); }
      else if (/^(Bush|Hedge)/.test(k)) add(k, `${k}_LOD1`, 220, 0);
      else { add(k, k, /Billboard|Gantry/.test(k) ? 60 : 40, 0); for (const f of ['~', '~~']) if (this.models[k + f]) add(k + f, k + f, 60, 0); }
    }
    add('CanalSection', 'CanalSection', 24, 0); add('StreetLight', 'StreetLight', 100, 0); add('BoostRing', 'BoostRing', 40, 0);
    this.lists.BoostRing.meshes[0].material = this.ringMat = plain(new MeshBasicMaterial({ color: 0x55e0ff, toneMapped: true }));
    this.ringMat.color.multiplyScalar(2.2); this.lists.BoostRing.meshes[0].receiveShadow = false;
  }

  // The shade of everything that stands still. The road is 18 slots of 100 m, used again and again; a slot is drawn once, when its
  // stretch comes into range, looking along the sun's rays. No tree has to be drawn a second time for its shadow after that.
  shades(gl, T) {
    fits(gl); this.gl = gl; const rt = this.shadeRt = new WebGLRenderTarget(18 * SW, SH, { format: RGFormat, type: UnsignedByteType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: LITE ? 4 : 8, wrapS: RepeatWrapping });
    U.uShade.value = rt.texture; this.slots = new Array(18).fill(null); this.shadeOne = new WebGLRenderTarget(448, 1024, { format: RGFormat, type: UnsignedByteType, depthBuffer: false, samples: 4, minFilter: LinearFilter, magFilter: LinearFilter }); this.shadeCopy = new Scene(); { const q = new Mesh(new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), new ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: this.shadeOne.texture } }, vertexShader: 'varying vec2 vU; void main() { vU = position.xy * 0.5 + 0.5; gl_Position = vec4(position, 1.0); }', fragmentShader: 'varying vec2 vU; uniform sampler2D t; void main() { gl_FragColor = texture2D(t, vU) * 0.28 + (texture2D(t, vU + vec2(0.0036, 0.0)) + texture2D(t, vU - vec2(0.0036, 0.0)) + texture2D(t, vU + vec2(0.0, 0.0022)) + texture2D(t, vU - vec2(0.0, 0.0022))) * 0.18; }' })); q.frustumCulled = false; this.shadeCopy.add(q); } const sc = this.shadeScene = new Scene(); this.shadeCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1); this.shadeFrom = { value: 0 }; this.shadeSets = {};
    const mat = new ShaderMaterial({ side: DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor, uniforms: { uLeaf: T.foliage, uFrom: this.shadeFrom, uThin: this.shadeThin = { value: .4 }, uSunDir: U.uSunDir },
      vertexShader: 'attribute float part; varying float vP, vH; varying vec2 vU; uniform float uFrom; uniform vec3 uSunDir; void main() { vP = part; vU = uv; vec3 p = (instanceMatrix * vec4(position, 1.0)).xyz; vH = p.y; p -= uSunDir * (p.y / uSunDir.y); gl_Position = vec4((-p.z - uFrom) / 50.0 - 1.0, (p.x + 46.0) / 64.0 - 1.0, 0.5, 1.0); }',
      fragmentShader: `varying float vP, vH; varying vec2 vU; uniform sampler2D uLeaf; uniform float uThin; void main() { if (vH < 0.12 || (int(vP + 0.5) == ${this.part.foliage} && texture2D(uLeaf, vU).a < uThin)) discard; gl_FragColor = vec4(1.0, vH / 40.0, 0.0, 1.0); }` });
    const add = (key, model) => { const M = this.models[model], l = this.shadeSets[key] = { n: 0, max: 60, mat: new Float32Array(60 * 16), meshes: [] }; for (const g of [M.solid, M.cut]) { if (!g) continue; const m = new InstancedMesh(g, mat, 1); m.instanceMatrix = new InstancedBufferAttribute(l.mat, 16).setUsage(DynamicDrawUsage); m.frustumCulled = false; sc.add(m); l.meshes.push(m); } };
    for (const k of new Set(SETS.map(s => s.model))) if (!/^Office/.test(k)) add(k, this.models[`${k}_LOD1`] ? `${k}_LOD1` : this.models[k + '~'] ? k + '~' : k); add('StreetLight', 'StreetLight');
  }
  shadeTile(t) {
    const S = this.shadeSets, put = (key, x, y, z, yaw, size) => { const l = S[key]; if (!l || l.n >= l.max) return; const c = Math.cos(yaw) * size, s = Math.sin(yaw) * size; l.mat.set([c, 0, -s, 0, 0, size, 0, 0, s, 0, c, 0, y, z, -(x - t * TILE), 1], l.n++ * 16); };
    for (const k in S) S[k].n = 0;
    for (let i = t - 1; i <= t + 1; i++) {
      let list = this.tiles.get(i); if (!list) this.tiles.set(i, list = placeTile(i, m => this.models[m].x));
      for (const [k, px, py, pz, turned, size] of list) if (py > -80 && py < 90) put(SETS[k].model, px, py, pz, turned, size);
      for (const lx of [0, 50]) for (const s of [-1, 1]) put('StreetLight', i * TILE + lx, s * 9.7, Math.max(0, height(i * TILE + lx)), s > 0 ? Math.PI : 0, 1);
    }
    for (const k in S) for (const m of S[k].meshes) { m.count = S[k].n; m.visible = S[k].n > 0; m.instanceMatrix.needsUpdate = true; }
    const gl = this.gl, rt = this.shadeRt, at = mod(t, 18) * SW, old = gl.getRenderTarget(), c = gl.getClearColor(new Color()), a = gl.getClearAlpha();
    gl.setRenderTarget(this.shadeOne); gl.setClearColor(0, 0); gl.clear(true, false, false); gl.render(this.shadeScene, this.shadeCam);          // four samples per dot: straight edges stay straight
    rt.viewport.set(at, 0, SW, SH); rt.scissor.set(at, 0, SW, SH); rt.scissorTest = true; gl.setRenderTarget(rt); gl.render(this.shadeCopy, this.shadeCam); gl.setRenderTarget(old); gl.setClearColor(c, a);
    this.slots[mod(t, 18)] = t;
  }
  shade(x) {                                              // one slot a picture at the most; all of them when the sun has moved
    if (!this.gl || U.uNight.value > .5) return; const sun = U.uSunDir.value; if (this.shadeSun !== sun.x + sun.y) { this.shadeSun = sun.x + sun.y; this.slots.fill(null); this.shadeThin.value = sun.y < .25 ? .8 : .4; }
    const f = Math.floor(x / TILE); let many = 0; for (let k = 0; k < 18; k++) { const t = f + (k < 13 ? k : 12 - k); if (this.slots[mod(t, 18)] !== t) many++; }
    let left = many > 3 ? 18 : 1; for (let k = 0; k < 18 && left; k++) { const t = f + (k < 13 ? k : 12 - k); if (this.slots[mod(t, 18)] !== t) { this.shadeTile(t); left--; } }
  }

  // Far trees: a flat picture of each real tree, taken once at loading, that always faces you. Two triangles instead of 180.
  pictures(gl, T) {
    const kinds = Object.keys(this.models).filter(k => /^Tree.*LOD1$/.test(k)), n = kinds.length, S = 256, rt = new WebGLRenderTarget(S * n, S, { format: RGBAFormat, type: UnsignedByteType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 2 }), sc = new Scene(), size = [];
    const mat = new ShaderMaterial({ side: DoubleSide, toneMapped: false, uniforms: { uLeaf: T.foliage, uBark: T.bark }, vertexShader: 'attribute float part; attribute vec4 tone; varying float vP; varying vec4 vT; varying vec2 vU; void main() { vP = part; vT = tone; vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying float vP; varying vec4 vT; varying vec2 vU; uniform sampler2D uLeaf, uBark; void main() { vec3 c; if (int(vP + 0.5) == ${this.part.foliage}) { vec4 t = texture2D(uLeaf, vU); if (t.a < 0.4) discard; c = t.rgb * mix(vec3(0.88, 0.98, 0.84), vec3(1.18, 1.06, 0.74), vT.b) * mix(0.30, 1.12, vT.r); } else c = texture2D(uBark, vU).rgb * mix(0.45, 1.0, vT.r); gl_FragColor = vec4(sqrt(clamp(c, 0.0, 1.0)), 1.0); }` });
    const old = gl.getClearColor(new Color()), oa = gl.getClearAlpha(); gl.setClearColor(new Color(.30, .36, .16), 0); gl.setRenderTarget(rt); gl.clear(true, true, true);
    kinds.forEach((k, i) => { const M = this.models[k], g = M.cut, b = (g.computeBoundingBox(), g.boundingBox), w = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z) * 1.02, h = b.max.y * 1.01, cam = new OrthographicCamera(-w, w, h, 0, .1, 80); cam.position.set(0, 0, 40); size.push(new Vector2(w * 2, h)); const m = new Mesh(g, mat); m.frustumCulled = false; sc.add(m); rt.viewport.set(i * S, 0, S, S); rt.scissor.set(i * S, 0, S, S); rt.scissorTest = true; gl.setRenderTarget(rt); gl.render(sc, cam); sc.remove(m); });
    rt.scissorTest = false; gl.setRenderTarget(null); gl.setClearColor(old, oa); this.kinds = Object.fromEntries(kinds.map((k, i) => [k.slice(0, -5), i]));
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, -.5, 1, 0, .5, 1, 0], 3)); g.setAttribute('normal', new Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 1, 3, 2]);
    const l = this.lists['Tree:flat'] = { meshes: [], max: 900, n: 0, mat: new Float32Array(900 * 16), rnd: new Float32Array(1800) }, m = this.flatMat = new MeshLambertMaterial();
    m.onBeforeCompile = sh => {
      share(sh, { high: 1, uniforms: { uFlat: { value: rt.texture }, uDim: { value: size } }, vertPars: `attribute vec2 iRnd; uniform vec2 uDim[${n}]; flat varying vec2 vRnd; varying vec2 vU; varying vec3 vSide;`, vertWorld: `{ vec3 o = instanceMatrix[3].xyz; vec2 d = normalize(cameraPosition.xz - o.xz); int k = int(iRnd.y + 0.5); vec2 z = uDim[k] * length(instanceMatrix[1].xyz); vec3 r = vec3(d.y, 0.0, -d.x); float fl = iRnd.x > 0.5 ? 1.0 : -1.0; wq = vec4(o + r * position.x * z.x + vec3(0.0, position.y * z.y, 0.0), 1.0); vU = vec2((float(k) + clamp(position.x * fl + 0.5, 0.004, 0.996)) / ${n}.0, position.y); vRnd = iRnd; vSide = r * position.x * 1.5 + vec3(d.x, 0.0, d.y) * 0.35 + vec3(0.0, 0.35 + position.y * 0.5, 0.0); }`,
        fragPars: 'uniform sampler2D uFlat; flat varying vec2 vRnd; varying vec2 vU; varying vec3 vSide;' });
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '').replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        vec4 t = texture2D(uFlat, vU); if (t.a < 0.42) discard; vec3 nW = normalize(vSide), glow = vec3(0.0); normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz); vec3 c = t.rgb * t.rgb;
        diffuseColor.rgb = mix(c, dot(c, vec3(0.3, 0.6, 0.1)) * vec3(1.12, 1.02, 0.80), 0.10 + 0.12 * vRnd.x) * mix(0.86, 1.10, fract(vRnd.x * 7.31)); float back = pow(max(dot(normalize(vWp - cameraPosition), uSunDir), 0.0), 3.0); glow = c * (vec3(1.05, 1.12, 0.62) * uSunCol * gOpen * (0.44 + 0.50 * back) + uAmb * vec3(0.95, 1.30, 1.25) * (1.0 - uNight));
        totalEmissiveRadiance = diffuseColor.rgb * (mix(uAmbLow, uAmb, nW.y * 0.5 + 0.5) + lampLight(vWp, nW)) + glow;`); lighter(sh);
    };
    const rnd = new InstancedBufferAttribute(l.rnd, 2).setUsage(DynamicDrawUsage); g.setAttribute('iRnd', rnd); const im = new InstancedMesh(g, m, 1); im.instanceMatrix = new InstancedBufferAttribute(l.mat, 16).setUsage(DynamicDrawUsage); im.count = 0; im.frustumCulled = false; im.name = 'Tree:flat'; im.rnd = rnd; im.renderOrder = 22; im.receiveShadow = false; this.group.add(im); l.meshes.push(im);
  }

  put(key, x, y, z, yaw, size, rnd, variant) {
    const l = this.lists[key]; if (!l || l.n >= l.max) return;
    const c = Math.cos(yaw) * size, s = Math.sin(yaw) * size, m = l.mat, o = l.n * 16;     // yaw turns right, seen from above
    m[o] = c; m[o + 1] = 0; m[o + 2] = -s; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = size; m[o + 6] = 0; m[o + 7] = 0; m[o + 8] = s; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0;
    m[o + 12] = y; m[o + 13] = z; m[o + 14] = -(x - this.origin); m[o + 15] = 1; l.rnd[l.n * 2] = rnd; l.rnd[l.n * 2 + 1] = variant; l.n++;
  }

  ground(T) {
    // Strips that follow the camera; the hills and dips are worked out in the shader from the same formula as the driving.
    const strip = (y0, y1, step, from, to, mat, order) => {
      const n = Math.round((to - from) / step), pos = [], nor = [], idx = [];
      for (let i = 0; i <= n; i++) for (const y of [y0, y1]) { pos.push(y, 0, -(from + i * step)); nor.push(0, 1, 0); }
      for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(nor, 3)); g.setIndex(idx);
      const m = new Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; m.renderOrder = 500 + order; this.group.add(m); (this.strips ||= []).push(m); return m;
    };
    this.road = new MeshLambertMaterial();
    const tex = { uAsphalt: T.asphalt, uAsphaltN: T.asphalt_n };
    this.road.onBeforeCompile = sh => {
      share(sh, { uniforms: tex, fragPars: 'uniform sampler2D uAsphalt, uAsphaltN;', vertWorld: 'float rx = -wq.z; wq.y += roadHeight(rx); { float c = wq.x > 29.0 ? 58.0 : 0.0; wq.x = c + (wq.x - c) * (1.0 + 0.112 * step(0.0005, roadDip(rx))); }' });
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '').replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${LITE ? ROAD_LITE : ROAD_FRAG}
        diffuseColor.rgb = col; vec3 nW = N, glow = eye * mix(vec3(0.9, 0.9, 0.85), vec3(1.0, 0.55, 0.05), step(7.2, ay)) * (0.15 + beamLight(vWp, vec3(0.0, 1.0, 0.0)) * 1.5); normal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
        ${LIT}\n${LITE ? SHINE_LITE : ROAD_SHINE}\ntotalEmissiveRadiance += shine * (1.0 - 0.8 * under * roofed);`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { // tarmac facing the sun is bright and pale at a flat angle, dark and golden when you look down on it
          float look = smoothstep(0.50, 0.12, -V.y) * (0.5 + 0.5 * dot(normalize(V.xz + 0.0001), normalize(uSunDir.xz + 0.0001))); reflectedLight.directDiffuse *= mix(mix(vec3(0.43, 0.30, 0.14), vec3(1.0, 0.97, 0.90), look), vec3(1.0), max(uNight, m * 0.75)); sheen *= mix(vec3(0.62, 0.54, 0.40), vec3(1.0), look); }
        reflectedLight.directDiffuse += gDir * sheen;`); lighter(sh);
    };
    strip(-8.5, 8.5, 4, -240, 1560, this.road, -5); strip(49.5, 66.5, 8, -240, 1560, this.road, -4);
    this.grassMat = new MeshLambertMaterial();
    this.grassMat.onBeforeCompile = sh => {
      share(sh, { uniforms: { uGrass: T.grass, uSoil: T.soil }, fragPars: 'uniform sampler2D uGrass, uSoil;', vertWorld: '{ float dp = step(0.0005, roadDip(-wq.z)); if (abs(wq.x + 8.5) < 0.1) wq.x -= 0.95 * dp; if (abs(wq.x - 66.5) < 0.1) wq.x += 0.95 * dp; }' });
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '').replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        vec2 q = vec2(mod(-vWp.z, 1800.0), vWp.x); vec3 g = mix(texture2D(uGrass, q / 1.8).rgb, texture2D(uGrass, q.yx / 6.0).rgb, 0.45), soil = texture2D(uSoil, q / 2.5).rgb;
        float mac = vnoise(q / 9.0, 200.0), dust = max(1.0 - smoothstep(0.0, 3.0, abs(q.y) - 8.8), 1.0 - smoothstep(0.0, 2.6, abs(q.y - 58.0) - 8.6));
        diffuseColor.rgb = mix(g * vec3(0.95, 1.0, 0.85), soil * vec3(1.05, 0.98, 0.9), clamp(0.46 + clamp((mac - 0.60) * 5.0, 0.0, 1.0) * 0.7 + dust * 0.75, 0.0, 1.0)) * mix(vec3(1.0), vec3(1.45, 1.10, 0.90), gOpen * (1.0 - uNight)) * (0.82 + 0.32 * vnoise(q / 30.0, 60.0));
        vec3 nW = vec3(0.0, 1.0, 0.0), glow = vec3(0.0);\n${LIT}`); lighter(sh);
    };
    strip(-420, -8.5, 8, -240, 1560, this.grassMat, -3); strip(66.5, 420, 8, -240, 1560, this.grassMat, -2);
    // Black and yellow kerbs, 25 cm wide and 32 cm high; the bridges bring their own walls.
    const pos = [], nor = [], pt = [], idx = [], n = 225;
    for (const s of [-1, 1]) for (const [a, b, N] of [[[8.575 * s, 0], [8.575 * s, .32], [-s, 0, 0]], [[8.575 * s, .32], [8.825 * s, .32], [0, 1, 0]], [[8.825 * s, .32], [8.825 * s, 0], [s, 0, 0]]]) {
      const o = pos.length / 3; for (let i = 0; i <= n; i++) for (const v of [a, b]) { pos.push(v[0], v[1], 240 - i * 8); nor.push(...N); pt.push(this.part.kerb); }
      for (let i = 0; i < n; i++) { const k = o + i * 2; s > 0 ? idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3) : idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    this.kerbMat = new MeshLambertMaterial({ side: DoubleSide });
    this.kerbMat.onBeforeCompile = sh => {
      share(sh, {});
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', 'if (abs(wrapAt(-vWp.z, 550.0)) < 150.0 || abs(wrapAt(-vWp.z, 1425.0)) < 225.0) discard;      // whole pieces of road, as on the desktop').replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        diffuseColor.rgb = mix(vec3(0.025), vec3(0.74, 0.55, 0.05), step(0.5, fract(-vWp.z / 2.0))) * (0.8 + 0.3 * vnoise(vec2(-vWp.z, vWp.x) * 3.0, 5400.0)); vec3 nW = normalize(inverseTransformDirection(normal, viewMatrix)), glow = vec3(0.0);\n${LIT}`); lighter(sh);
    };
    const kerb = new Mesh(g, this.kerbMat); kerb.frustumCulled = false; kerb.receiveShadow = true; kerb.renderOrder = 400; this.group.add(kerb); this.strips.push(kerb);
  }

  bulbs() {                                              // festival lights over the canal: six strings of coloured bulbs every 100 m, after dark
    const pos = [], col = [], C = [[1, .55, .12], [1, .1, .5], [.15, .9, .35]];           // 18 pieces, used in turn; written twice so 10 can be drawn from any one
    for (let t = 0; t < 28; t++) for (const [x, k, c, light] of strings(t % 18)) { pos.push(16.7 + k * 24.6, 5.6 - 1.9 * 4 * k * (1 - k), -(t * 100 + x)); const g = light / .0525; col.push(C[c][0] * g, C[c][1] * g, C[c][2] * g); }
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('color', new Float32BufferAttribute(col, 3));
    this.bulbMat = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { ...U, ...endUniforms(), uSize: { value: 900 } },
      vertexShader: 'attribute vec3 color; varying vec3 vC; uniform float uSize, uTime; void main() { vC = color * (0.75 + 0.25 * sin(uTime * 3.0 + position.x * 9.0 + position.z)); vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = clamp(uSize * 0.16 / -p.z, 1.5, 14.0); vC *= smoothstep(700.0, 200.0, -p.z); }',
      fragmentShader: `varying vec3 vC; ${endPars} void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vC * (exp(-r * r * 5.0) * 2.2 + 0.6 * smoothstep(0.5, 0.2, r)), 1.0); ${END(1)} }` });
    this.festival = new Points(g, this.bulbMat); this.festival.frustumCulled = false; this.group.add(this.festival);
  }

  // Called every frame. x = your place on the road; eye = the camera { x, y, yaw, half } (half = half the picture's width in radians).
  update(x, rings, eye, force = false) {
    const origin = Math.floor(x / PERIOD) * PERIOD, step = Math.floor(eye.x / 12), turn = Math.round(eye.yaw / .12) * .12, half = Math.ceil(eye.half / .1) * .1 + .16; let moved = false;
    if (origin !== this.origin || step !== this.step || turn !== this.turn || half !== this.half || force) { moved = origin !== this.origin; this.origin = origin; this.step = step; this.turn = turn; this.half = half; this.rebuild(eye.x, eye.y, turn, half); }
    this.shade(x);
    const snap = -(Math.floor((x - origin) / 8) * 8); for (const m of this.strips) m.position.z = snap;
    { const t = Math.floor(x / TILE) - 2, i = mod(t + 3, 18); this.festival.geometry.setDrawRange(i * 204, 10 * 204); this.festival.position.z = -((t - i) * TILE - origin); } this.festival.visible = U.uNight.value > .5 && this.view > 0;
    const l = this.lists.BoostRing; l.n = 0; for (const r of rings) this.put('BoostRing', r.x, laneY(r.lane), height(r.x) + 1.35, U.uTime.value * 1.6 + r.x, 1, 0, 0); this.flush(l);
    return moved;
  }

  rebuild(x, y, yaw, half) {
    const v = Math.max(0, this.view - this.trim), first = Math.floor(x / TILE), [ahead, near, cullK, detail, reach] = LITE ? [[9, 34, .60, 42, 600], [8, 26, .50, 34, 520], [7, 18, .42, 26, 450]][Math.min(2, this.trim)] : [[6, 9, 12, 15][v], [35, 55, 75, 95][v], [.45, .6, .75, .9][v], [45, 70, 95, 120][v], [450, 600, 800, 1200][v]];
    this.reach = reach; const fx = Math.cos(yaw), fy = Math.sin(yaw), cosH = Math.cos(half), sinH = Math.sin(half);
    // Is a circle of radius r at (px, py) inside the wedge the camera sees? Things near you stay, for their shadows.
    const seen = (px, py, r, keep) => { const dx = px - x, dy = py - y, f = dx * fx + dy * fy, s = Math.abs(dy * fx - dx * fy); if (dx * dx + dy * dy < (r + keep) * (r + keep)) return true; return half > 1.5 ? f > -r : s * cosH - f * sinH < r; };
    for (const k in this.lists) if (k !== 'BoostRing') this.lists[k].n = 0;
    for (const k of this.tiles.keys()) if (k < first - 17 || k > first + 18) this.tiles.delete(k);
    const back = fx > .35 ? 1 : ahead, on = fx < -.35 ? 1 : ahead;
    for (let t = first - back; t <= first + on; t++) {
      let list = this.tiles.get(t); if (!list) this.tiles.set(t, list = placeTile(t, m => this.models[m].x));
      for (const [k, px, py, pz, turned, size, variant, rnd] of list) {
        const s = SETS[k], d = Math.hypot(px - x, py - y), tree = s.model.startsWith('Tree'), r = tree ? 9 * size : (this.models[s.model] || this.models[`${s.model}_LOD1`]).r * size;
        if (!seen(px, py, r, s.shadow ? 45 : 3)) continue;
        if (tree && d > s.cull * cullK) continue;                       // the desktop stops drawing trees here
        if (tree && (d > near * 1.9 || (Math.abs(py) > 52 && d > near * 1.2))) this.put('Tree:flat', px, py, pz, 0, size, rnd, this.kinds[s.model]);
        else if (tree) this.put(`${s.model}:${d > near || Math.abs(py) > 52 ? 'far' : 'near'}`, px, py, pz, turned, size, rnd, 0);
        else if (d - r < s.cull * cullK) { const g = d - (r > 60 ? r * .5 : r * .8); this.put(this.lists[`${s.model}~`] && g > detail ? s.model + (g > detail * 2.6 && r < 100 ? '~~' : '~') : s.model, px, py, pz, turned, size, rnd, variant); }
      }
      if (seen(t * TILE + 50, 38, 58, 0)) this.put('CanalSection', t * TILE, 0, 0, 0, 1, 0, 0);
      for (const lx of [0, 50]) for (const s of [-1, 1]) if (seen(t * TILE + lx, s * 9.7, 4, 30)) this.put('StreetLight', t * TILE + lx, s * 9.7, Math.max(0, height(t * TILE + lx)), s > 0 ? Math.PI : 0, 1, 0, 0);
    }
    for (const k in this.lists) if (k !== 'BoostRing') this.flush(this.lists[k]);
  }
  flush(l) {
    for (const m of l.meshes) { m.count = l.n; m.visible = l.n > 0; if (!l.n) continue; m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, l.n * 16); m.instanceMatrix.needsUpdate = true; m.rnd.clearUpdateRanges(); m.rnd.addUpdateRange(0, l.n * 2); m.rnd.needsUpdate = true; }
  }
}
