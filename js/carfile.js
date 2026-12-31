// Reads the car models: your own desktop cars, prepared by tools/cars_to_web.py and tools/pack_cars.py.
//   <id>.near.bin  the full car with its cabin, wheels, brakes, lamps and steering wheel
//   <id>.mid.bin   the same car with fewer triangles: it casts the shadow, and is drawn when the camera is well behind the car
//   <id>.far.bin   four lighter copies for traffic
import { raw, unzip, undo } from './load.js';
import { STEPS } from './sizes.js';
import { LITE } from './tier.js';
import { BufferGeometry, BufferAttribute, DataArrayTexture, DataTexture, FloatType, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace, Vector3 } from 'three';

export const DATA = {}; let rimBytes = null;
const get = async (f, how) => { const b = await raw('cars/' + f); if (how === 'json') return JSON.parse(new TextDecoder().decode(b)); if (how === 'blob') return new Blob([b], { type: 'image/webp' }); const u = await unzip(b), [id, which] = f.split('.'), d = DATA[id]; return d && id !== 'rims' ? undo(u, which === 'far' || which === 'road' ? d.far : which === 'mid' ? [d.mid] : d.steer ? [d.near, d.steer] : [d.near], STEPS['cars/' + f]) : u; };
export async function loadIndex() { [, rimBytes] = await Promise.all([get(LITE ? 'lite.json' : 'cars.json', 'json').then(j => Object.assign(DATA, j)), get('rims.bin', 'arrayBuffer')]); for (const k in DATA) if (k !== 'rims') shape(DATA[k]); }

// The measures the rest of the game asks for.
function shape(d) {
  const [fl, , rl] = d.hubs, tilt = a => Math.tan(a * Math.PI / 180);
  d.dims = { L: d.L, W: d.W / 2, H: d.H, R: d.R, front: fl[0], rear: rl[0] }; d.hub = d.hubs.map(h => new Vector3(h[1], h[2], -h[0]));
  d.plates = Object.entries(d.plates).map(([k, [x, z, t]]) => ({ end: k === 'front' ? 1 : -1, x: x / 100, z: z / 100, tilt: tilt(t) }));
  d.pipes = d.exhaust[1].map(y => [d.exhaust[0] / 100, y / 100, d.exhaust[2] / 100]);
}

// Every look of a car in a tiny picture: three dots a look, read in the vertex shader.
const EXTRA = [{ kind: 16, tint: [.012, .012, .013], metal: 0, rough: .82 }, { kind: 16, tint: [.56, .57, .60], metal: .8, rough: .25, rim: 1 }, { kind: 16, tint: [.02, .02, .022], metal: .7, rough: .42 }, { kind: 16, tint: [.30, .30, .31], metal: .8, rough: .35 }, { kind: 16, tint: [.42, .02, .015], metal: 0, rough: .3 }];
export function looks(d) {
  const all = [...d.mats, ...EXTRA], a = new Float32Array(all.length * 12);
  all.forEach((m, i) => a.set([...(m.tint || [.5, .5, .5]), m.kind, m.rim && Math.max(...m.tint) > .5 ? Math.max(m.metal ?? 0, .7) : m.metal ?? 0, m.rough ?? .5, m.pic ?? -1, m.rim ?? 0, m.lamp ?? 0, m.gain ?? m.alpha ?? 1, m.core ?? m.ref ?? 1, m.pat ?? 0], i * 12));
  const t = new DataTexture(a, 3, all.length, RGBAFormat, FloatType); t.needsUpdate = true; return t;
}

export async function pictures(id, which) {
  const g = DATA[id][which + 'Pics']; if (!g) return blank(); const b = await createImageBitmap(await get(`${id}.${which === 'near' && LITE ? 'lite' : which}.webp`, 'blob'), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), { n, size, cols } = g, out = new Uint8Array(n * size * size * 4);
  const c = new OffscreenCanvas(size, size), x = c.getContext('2d', { willReadFrequently: true }); for (let i = 0; i < n; i++) { x.clearRect(0, 0, size, size); x.drawImage(b, -(i % cols) * size, -Math.floor(i / cols) * size); out.set(x.getImageData(0, 0, size, size).data, i * size * size * 4); } b.close();
  return finish(new DataArrayTexture(out, size, size, n), 4);
}
const finish = (t, aniso) => { t.format = RGBAFormat; t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t; };
let none; const blank = () => none ||= finish(new DataArrayTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, 1), 1);

// One mesh out of a file. Attributes: position, normal, uv, info (look, wheel, share of the sky) and glint (lamps: place round the bulb).
export function mesh(buf, m, d, drop) {
  const n = m.verts, at = m.at, P = new Int16Array(buf, at.p, n * 3), N = new Int8Array(buf, at.n, n * 3), M = new Uint8Array(buf, at.m, n), W = new Uint8Array(buf, at.w, n), S = new Uint8Array(buf, at.s, n);
  const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), info = new Uint8Array(n * 4); let I = new Uint32Array(buf.slice(at.i, at.i + m.tris * 12)), solid = m.solid * 3;
  for (let i = 0; i < n; i++) { pos[i * 3] = P[i * 3 + 1] / 1e4; pos[i * 3 + 1] = P[i * 3 + 2] / 1e4; pos[i * 3 + 2] = -P[i * 3] / 1e4; nor[i * 4] = N[i * 3 + 1]; nor[i * 4 + 1] = N[i * 3 + 2]; nor[i * 4 + 2] = -N[i * 3]; info[i * 4] = M[i]; info[i * 4 + 1] = W[i]; info[i * 4 + 2] = S[i]; }
  if (drop) { const k = []; let s = 0; for (let i = 0; i < I.length; i += 3) if (W[I[i]] % 8 === 0) { k.push(I[i], I[i + 1], I[i + 2]); if (i < solid) s += 3; } I = new Uint32Array(k); solid = s; }
  face(I, pos, nor, 4, 127); const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('normal', new BufferAttribute(nor, 4, true)); g.setAttribute('info', new BufferAttribute(info, 4)); g.setAttribute('uv', new BufferAttribute(new Float32Array(buf.slice(at.u, at.u + n * 8)), 2));
  const glint = new Float32Array(n * 2); if (at.a) glint.set(new Float32Array(buf.slice(at.a, at.a + (n - m.a0) * 8)), m.a0 * 2);
  g.setAttribute('glint', new BufferAttribute(glint, 2)); g.setIndex(new BufferAttribute(I, 1)); g.userData = { solid, count: I.length }; if (m.front) Object.assign(g.userData, { front: m.front, frontSee: m.frontSee }); g.computeBoundingSphere(); return g;
}
// Turns every triangle so that its front is the side its normals point to.
function face(I, p, n, step) {
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], q = I[i] * step, r = I[i + 1] * step, s = I[i + 2] * step;
    if ((uy * vz - uz * vy) * (n[q] + n[r] + n[s]) + (uz * vx - ux * vz) * (n[q + 1] + n[r + 1] + n[s + 1]) + (ux * vy - uy * vx) * (n[q + 2] + n[r + 2] + n[s + 2]) < 0) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }
  }
}

// Puts the triangles the driver can see first in the list, so the view from inside draws only those.
// What can be seen is worked out once, by drawing the solid parts from three places round the driver's eye into a small picture of numbers.
export async function cabinFirst(g, eye, looks) {
  const L = looks.image.data, LW = looks.image.width * 4, holed = i => Math.round(L[W[I[i] * 4] * LW + 3]) === 17;      // parts with holes in their picture hide nothing
  if (g.userData.front) return g;                       // the light cars come with this already done
  const I = g.index.array, p = g.attributes.position.array, W = g.attributes.info.array, edge = -(eye[0] - .35), out = new Uint32Array(I.length), { solid, count } = g.userData; let o = 0;
  const own = i => { const w = W[I[i] * 4 + 1]; return (w === 0 || w === 8) && Math.min(p[I[i] * 3 + 2], p[I[i + 1] * 3 + 2], p[I[i + 2] * 3 + 2]) < edge; };
  const t0 = performance.now(), w = 1400, h = 1000, SX = 2, SY = 1.45, z = new Float32Array(w * h), id = new Int32Array(w * h), seen = new Uint8Array(I.length / 3), touch = new Uint8Array(p.length / 3), q = new Float32Array(p.length);
  for (const [dx, dy, dz] of [[0, 0, 0], [-.05, .03, .04], [.05, -.03, -.05]]) {
    await new Promise(r => setTimeout(r)); const ex = eye[1] + dx, ey = eye[2] - .015 + dy, ez = -(eye[0] - .07) + dz; z.fill(0); id.fill(-1);
    for (let i = 0; i < p.length; i += 3) { const k = ez - p[i + 2]; q[i + 2] = k > .04 ? 1 / k : -1; q[i] = ((p[i] - ex) / k / SX * .5 + .5) * w; q[i + 1] = ((p[i + 1] - ey) / k / SY * .5 + .5) * h; }
    for (let i = 0; i < solid; i += 3) {
      if (!own(i)) continue; if (holed(i)) { seen[i / 3] = 1; continue; } const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, za = q[a + 2], zb = q[b + 2], zc = q[c + 2]; if (za < 0 && zb < 0 && zc < 0) continue; if (za < 0 || zb < 0 || zc < 0) { seen[i / 3] = 1; continue; }
      const ax = q[a], ay = q[a + 1], bx = q[b], by = q[b + 1], cx = q[c], cy = q[c + 1], x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - .5)), x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - .5)), y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - .5)), y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - .5)); if (Math.min(ax, bx, cx) < 0 || Math.max(ax, bx, cx) > w) seen[i / 3] = 1; if (x0 > x1 || y0 > y1) continue;
      const D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (!D) continue; const ux = (cy - ay) / D, uy = -(cx - ax) / D, vx = -(by - ay) / D, vy = (bx - ax) / D;
      for (let y = y0; y <= y1; y++) for (let x = x0, u = (x0 + .5 - ax) * ux + (y + .5 - ay) * uy, v = (x0 + .5 - ax) * vx + (y + .5 - ay) * vy, n = y * w + x0; x <= x1; x++, n++, u += ux, v += vx) if (u >= 0 && v >= 0 && u + v <= 1) { const d = za + (zb - za) * u + (zc - za) * v; if (d > 8.33) continue; /* nearer than the camera draws */ if (d > z[n]) { z[n] = d; id[n] = i / 3; } }
    }
    for (let n = 0; n < id.length; n++) if (id[n] >= 0) seen[id[n]] = 1;
    // Slivers too thin for the small picture: kept when a corner lies on or in front of what is seen there.
    for (let i = 0; i < p.length; i += 3) { const x = q[i] | 0, y = q[i + 1] | 0; if (q[i + 2] > 0 && x > 0 && y > 0 && x < w - 1 && y < h - 1) { const n = y * w + x, m = Math.min(z[n], z[n - 1], z[n + 1], z[n - w], z[n + w]); if (q[i + 2] >= m * .985) touch[i / 3] = 1; } }
  }
  const see = i => seen[i / 3] || touch[I[i]] || touch[I[i + 1]] || touch[I[i + 2]];
  const part = (a, b, all) => { const back = [], from = o; for (let i = a; i < b; i += 3) if (own(i) && (all || see(i))) { out[o++] = I[i]; out[o++] = I[i + 1]; out[o++] = I[i + 2]; } else back.push(I[i], I[i + 1], I[i + 2]); const n = o - from; out.set(back, o); o += back.length; return n; };
  g.userData.front = part(0, solid, false); g.userData.frontSee = part(solid, count, true); I.set(out); g.userData.took = performance.now() - t0; return g;
}
const rim = i => { const m = DATA.rims[i], n = m.verts; return { n, m, P: new Int16Array(rimBytes, m.at, n * 6), B: new Int8Array(rimBytes, m.at, n * 12), I: new Uint16Array(rimBytes, m.at + n * 12, m.tris * 3) }; };
// The same car without its own wheels (the points are shared, only the list of triangles is new).
export function wheelsOff(g) {
  const I = g.index.array, W = g.attributes.info.array, k = []; let s = 0; for (let i = 0; i < I.length; i += 3) if (W[I[i] * 4 + 1] % 8 === 0) { k.push(I[i], I[i + 1], I[i + 2]); if (i < g.userData.solid) s += 3; }
  const q = new BufferGeometry(); for (const n of ['position', 'normal', 'info', 'uv', 'glint']) q.setAttribute(n, g.attributes[n]); q.setIndex(new BufferAttribute(new Uint32Array(k), 1)); q.userData = { solid: s, count: k.length }; return q;
}
// One of the 36 rims with its tyre on all four corners, added to a car whose own wheels were left out.
export function fitRims(g, i, d) {
  const A = g.attributes, parts = [[rim(i), 1], [rim(36), 0]], n0 = A.position.count, add = parts.reduce((s, [r]) => s + r.n * 4, 0), n = n0 + add, base = d.mats.length;
  const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), info = new Uint8Array(n * 4), uv = new Float32Array(n * 2), gl = new Float32Array(n * 2); pos.set(A.position.array); nor.set(A.normal.array); info.set(A.info.array); uv.set(A.uv.array); gl.set(A.glint.array); const idx = []; let o = n0; const half = Math.min(.17, Math.max(.10, d.R * .36));
  for (const [r, turns] of parts) for (let w = 0; w < 4; w++) {
    const h = d.hub[w], side = h.x > 0 ? -1 : 1, end = !turns && w > 1 ? -1 : 1, from = idx.length;
    for (let k = 0; k < r.n; k++) { const x = r.P[k * 6] / 1e4 * d.R * end, y = r.P[k * 6 + 1] / 1e4 * half * side, z = r.P[k * 6 + 2] / 1e4 * d.R, q = o + k; pos.set([h.x + y, h.y + z, h.z - x], q * 3); nor.set([r.B[k * 12 + 9] * side, r.B[k * 12 + 10], -r.B[k * 12 + 8] * end], q * 4); info.set([base + r.P[k * 6 + 3], turns ? w + 1 : w < 2 ? w + 5 : 7, 215], q * 4); }
    for (const k of r.I) idx.push(o + k); o += r.n; const part = new Uint32Array(idx.slice(from)); face(part, pos, nor, 4); for (let k = 0; k < part.length; k++) idx[from + k] = part[k];
  }
  const s = g.userData.solid, old = g.index.array, I = new Uint32Array(old.length + idx.length); I.set(old.subarray(0, s)); I.set(idx, s); I.set(old.subarray(s), s + idx.length); const q = new BufferGeometry();
  q.setAttribute('position', new BufferAttribute(pos, 3)); q.setAttribute('normal', new BufferAttribute(nor, 4, true)); q.setAttribute('info', new BufferAttribute(info, 4)); q.setAttribute('uv', new BufferAttribute(uv, 2)); q.setAttribute('glint', new BufferAttribute(gl, 2)); q.setIndex(new BufferAttribute(I, 1)); q.userData = { solid: s + idx.length, count: I.length }; if (g.userData.front) Object.assign(q.userData, { front: g.userData.front, frontSee: g.userData.frontSee }); q.computeBoundingSphere(); g.dispose(); return q;
}
// Triangles of a rim for the small pictures in the garage: [depth, brightness, three corners].
export function rimFaces(i) {
  const r = rim(i), T = []; for (let k = 0; k < r.I.length; k += 3) { const v = [r.I[k], r.I[k + 1], r.I[k + 2]], s = r.P[v[0] * 6 + 3]; if (s !== 1 && s !== 2) continue; const c = v.map(q => [r.P[q * 6] / 1e4, r.P[q * 6 + 2] / 1e4]), n = v.reduce((a, q) => [a[0] + r.B[q * 12 + 8], a[1] + r.B[q * 12 + 9], a[2] + r.B[q * 12 + 10]], [0, 0, 0]).map(q => q / 381); if (n[1] > .2) continue; T.push([-v.reduce((a, q) => a + r.P[q * 6 + 1], 0), (s === 1 ? 1 : .18) * (.42 + .42 * Math.abs(n[1]) + .22 * n[2] - .1 * n[0]), c]); }
  return T.sort((a, b) => a[0] - b[0]);
}
const cache = new Map();
export const bytes = f => get(f, 'arrayBuffer');
// The last four cars you looked at stay ready.
export function near(id) { if (!cache.has(id)) { cache.set(id, Promise.all([bytes(`${id}.${LITE ? 'lite' : 'near'}.bin`), pictures(id, 'near'), DATA[id].mid ? bytes(`${id}.mid.bin`) : null]).then(([buf, pics, mid]) => ({ buf, pics, mid, looks: looks(DATA[id]) })).catch(e => { cache.delete(id); throw e; })); if (cache.size > 4) cache.delete(cache.keys().next().value); } return cache.get(id); }
