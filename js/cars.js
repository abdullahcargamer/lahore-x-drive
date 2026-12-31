import { SIZES } from './sizes.js';
import { ahead } from './load.js';
import { save as kept } from './save.js';
// Every car you see: yours, traffic, rivals, the far carriageway and a friend. Also number plates, lamp glows, light on the road and the shadow under each car.
import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, ConeGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Points, ShaderMaterial, SRGBColorSpace, Vector3 } from 'three';
import { DATA, bytes, cabinFirst, fitRims, loadIndex, looks, mesh, near, pictures, wheelsOff } from './carfile.js';
import { carMaterial, INSIDE, CarBatch, placeCar } from './carmaterial.js';
import { CARS } from './cars-data.js';
import { U, share } from './look.js';
import { ODDS } from './traffic.js';
import { height, pitch } from './road.js';

const M = new Matrix4(), M2 = new Matrix4(), M3 = new Matrix4(), MR = new Matrix4(), X3 = new Vector3(), NONE = [0, 0, 0, 0];
const GOOD = [3, 9, 11, 17, 21, 24, 26, 6];                        // the wheels rivals choose from
const DOT = 'float r = length(vUv - 0.5) * 2.0;';
const additive = o => new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, ...o });

// the lowest point of the body, without its wheels
// How big the turning rim is and how far the wheel reaches out: [radius, half width] in metres.
const rimSize = (g, d, own) => { const p = g.attributes.position, f = g.attributes.info, h = d.hub[0], R = d.dims.R; let r = 0, w = .08; for (let i = 0; i < p.count; i++) if (f.getY(i) === 1) { w = Math.max(w, Math.abs(p.getX(i) - h.x)); if (own < 0 && d.mats[f.getX(i)]?.rim) r = Math.max(r, Math.hypot(p.getY(i) - h.y, p.getZ(i) - h.z)); } return [R * (own >= 0 ? .772 : r ? Math.min(.92, Math.max(.6, r / R)) : .73), Math.min(w, .17)]; };
const belly = g => { const p = g.attributes.position, f = g.attributes.info; let y = 1; for (let i = 0; i < p.count; i++) if (f.getY(i) < .5) y = Math.min(y, p.getY(i)); return y; };
// where the car's own inside mirror is: the box round its glass
const roofMirror = (g, t, eye) => { const p = g.attributes.position, f = g.attributes.info, d = t.image.data, W = t.image.width * 4, a = [9, 9, 9], b = [-9, -9, -9]; for (let i = 0; i < p.count; i++) { if (Math.round(d[f.getX(i) * W + 3]) !== 24 || Math.abs(p.getX(i)) > .55 || p.getY(i) < eye[2] - .12) continue; [p.getX(i), p.getY(i), p.getZ(i)].forEach((v, k) => { a[k] = Math.min(a[k], v); b[k] = Math.max(b[k], v); }); } return a[0] < b[0] ? [a, b] : null; };
export class Cars {
  constructor(scene) {
    this.group = new Group(); this.group.name = 'cars'; scene.add(this.group); this.batches = {}; this.rivals = []; this.near = {}; this.origin = 0;
    this.effects(); this.plates();
  }
  body(i) { return DATA[CARS[i].id]; }

  // Traffic: four lighter copies of every car, loaded side by side.
  async *build() {
    await loadIndex(); const need = CARS.map((c, i) => i).filter(i => ODDS[CARS[i].id] || ['kaisar_3', 'kohsar_z', 'ravi_x', 'kaisar_5', 'stern_gt', 'hana_n', 'scarlatto'].includes(CARS[i].id)); let n = 0;
    const got = need.map(i => { const id = CARS[i].id; return Promise.all([bytes(`${id}.far.bin`), pictures(id, 'far')]); });
    for (const [k, i] of need.entries()) {
      const [buf, pics] = await got[k], d = this.body(i), mat = carMaterial(d, looks(d), pics, false, { value: 0 }), common = ODDS[CARS[i].id] || 0;
      this.batches[i] = [6, 26, common > .5 ? 40 : 14, common > .5 ? 70 : 24].map((max, lod) => { const b = new CarBatch(mesh(buf, d.far[lod], d), mat, max); b.castShadow = lod < 2; b.receiveShadow = lod < 2; b.name = `${CARS[i].id}:${lod}`; b.renderOrder = -10; this.group.add(b); return b; });
      yield ++n / need.length;
    }
  }

  // A car with everything in it. wheel: -1 = as made, else one of the 36 rims.
  async full(i, wheel, name, max) {
    const d = this.body(i), { buf, pics, mid, looks: t } = await near(CARS[i].id), solid = carMaterial(d, t, pics), see = carMaterial(d, t, pics, true); let g = mesh(buf, d.near, d, wheel >= 0); if (wheel >= 0) g = fitRims(g, wheel, d); if (name === 'player') await cabinFirst(g, d.eye, t);
    const b = new CarBatch(g, solid, max, see); b.sit = [solid, see]; b.belly = belly(g); b.rimSize = rimSize(g, d, wheel); b.inMirror = roofMirror(g, t, d.eye); b.castShadow = b.receiveShadow = true; b.name = name; b.renderOrder = -20; b.insideView();
    if (mid) {                                       // follows the full car exactly: same place, paint and lamps, by sharing its lists
      let q = mesh(mid, d.mid, d, wheel >= 0); if (wheel >= 0) q = fitRims(q, wheel, d); if (name === 'player') await cabinFirst(q, d.eye, t); const m = b.mid = new CarBatch(q, solid, max, see), solids = q.userData.solid; m.instanceMatrix = m.glass.instanceMatrix = b.instanceMatrix;
      for (const k in b.fields) { q.setAttribute(k, b.fields[k]); m.glass.geometry.setAttribute(k, b.fields[k]); } m.fields = b.fields; m.castShadow = m.receiveShadow = true; m.name = name + ' mid'; m.renderOrder = -20; b.castShadow = false; b.far = false;
      m.onBeforeShadow = () => q.setDrawRange(0, solids); m.onBeforeRender = () => q.setDrawRange(0, !b.far ? 0 : INSIDE.value ? q.userData.front : solids); m.glass.onBeforeRender = () => m.glass.geometry.setDrawRange(solids, INSIDE.value ? q.userData.frontSee : q.userData.count - solids);
    }
    if (d.steer) { b.steer = new CarBatch(mesh(buf, d.steer, d), solid, max, see); b.steer.receiveShadow = true; b.steer.name = 'steer'; b.steer.renderOrder = -21; b.add3(b.steer); } return b;
  }
  // Your own car with the traffic model's body: what a weak graphics chip draws while you drive.
  async light(i, wheel) {
    const d = this.body(i), id = CARS[i].id, [buf, pics] = await Promise.all([bytes(`${id}.far.bin`), pictures(id, 'far')]); let g = mesh(buf, d.far[0], d, wheel >= 0); if (wheel >= 0) g = fitRims(g, wheel, d);
    const m = carMaterial(d, looks(d), pics, false, { value: 0 }), b = new CarBatch(g, m, 2); b.sit = [m]; b.castShadow = b.receiveShadow = true; b.name = 'player light'; b.renderOrder = -20; b.car = i; return b;
  }
  // Which of the two is drawn. Called after end(), and by the speed test.
  choose(full) { const l = this.lite && this.simple && !full && !INSIDE.value; const P = this.player; if (P) { P.visible = !l && P.n > 0; if (P.mid) { P.far = !full && (INSIDE.value ? !!this.simple : this.measuring || this.away > (P.far ? 5 : 5.5)); const m = P.mid; m.count = m.glass.count = P.n; m.visible = P.visible; m.glass.visible = P.far; if (P.far) P.visible = false; const home = P.far ? m : P; if (P.steer && P.steer.parent !== home) home.add3(P.steer); } } if (this.player?.steer) this.player.steer.visible = !l && this.player.n > 0; if (this.lite) this.lite.visible = !!l && this.lite.n > 0; }
  // Your own car. Called again only when the car or its wheels change; the old one stays until the new one is ready.
  setPlayer(i, wheel = -1) {
    const key = `${i}:${wheel}`; if (key === this.playerKey) return this.playerReady; this.playerKey = key; this.busy = true; document.body.classList.add('fetching'); const over = () => { if (key === this.playerKey) { this.busy = false; document.body.classList.remove('fetching'); } }; this.playerIndex = i; const body = this.playerBody = this.body(i);
    return this.playerReady = Promise.all([this.full(i, wheel, 'player', 2), this.light(i, wheel)]).then(([b, l]) => { if (key !== this.playerKey) { l.free(); return b.free(); } this.lite?.free(); this.lite = l; this.group.add(l); if (b.mid) this.group.add(b.mid); this.player?.steer?.free(); this.player?.free(); this.player = b; b.car = i; this.group.add(b); this.placePlates(body); this.placeDials(body); over(); }).catch(e => { console.error(e); over(); if (key === this.playerKey) this.playerKey = ''; });
  }
  // The five rivals have built their cars: wheels out of the garage, a design each. Made one by one while the grid waits; until then they stand on their own wheels.
  async setRivals(list) {
    const key = list.map(c => `${c.model}:${GOOD[(c.first + c.seat * 3) % 8]}`).join(); if (key === this.rivalKey) return this.rivalsReady; this.rivalKey = key; for (const r of this.rivals) for (const b of r?.lods || []) b.free(); this.rivals = []; const jobs = list.map(c => [c.seat, c.model, GOOD[(c.first + c.seat * 3) % 8]]);
    return this.rivalsReady = (async () => { for (const [seat, model, wheel] of jobs) { const from = this.batches[model], lods = []; if (!from) continue; for (let k = 0; k < 3; k++) {
      await new Promise(r => setTimeout(r)); if (key !== this.rivalKey) { for (const b of lods) b.free(); return; }
      const b = new CarBatch(fitRims(wheelsOff(from[k].geometry), wheel, this.body(model)), from[k].material, 1); b.castShadow = b.receiveShadow = k < 2; b.name = `rival ${seat}:${k}`; b.renderOrder = -10; b.visible = false; this.group.add(b); lods.push(b); }
      this.rivals[seat] = { model, wheel, lods: [...lods, from[3]] }; } })();
  }
  // A friend's car over the network.
  setGuest(i, wheel = -1) {
    const key = i == null ? '' : `${i}:${wheel}`; if (key === this.guestKey) return; this.guestKey = key; const drop = () => { this.guest?.steer?.free(); this.guest?.free(); this.guest = null; }; if (i == null) return drop();
    this.full(i, wheel, 'guest', 1).then(b => { if (key !== this.guestKey) return b.free(); drop(); this.guest = b; b.car = i; this.group.add(b); }).catch(e => console.error(e));
  }
  // The steering wheel turns round its own column.
  turnWheel(b, i, d, angle) {
    const t = b.steer; if (!t) return; const S = d.steer, c = S.c, p = S.pivot, a = S.axis; X3.set(a[1], a[2], -a[0]).normalize();
    M2.makeTranslation(c[1] + p[1], c[2] + p[2], -c[0] - p[0]).multiply(M3.makeRotationAxis(X3, angle)).multiply(M3.makeTranslation(-p[1], -p[2], p[0])).premultiply(M); t.add(M2); for (const k in t.fields) t.fields[k].array.set(b.fields[k].array.subarray(i * 4, i * 4 + 4), i * 4);
  }
  // The live instruments sit where the model has its own panel.
  placeDials(d) {
    const { centre: c, normal: n, size: s } = d.cluster, N = new Vector3(n[1], n[2], -n[0]).normalize(), R = new Vector3(0, 1, 0).cross(N).normalize(), Uq = N.clone().cross(R); this.dialAt = new Matrix4().makeBasis(R.multiplyScalar(s[0] / 100), Uq.multiplyScalar(s[1] / 100), N).setPosition(c[1] / 100 + N.x * .04, c[2] / 100 + N.y * .04, -c[0] / 100 + N.z * .04);
    const h = Math.round(Math.min(350, Math.max(125, 640 * s[1] / s[0]))); this.screenAt = null; if (d.screen?.[1]) { const [c2, n2, w, hh] = d.screen, N2 = new Vector3(n2[1], n2[2], -n2[0]).normalize(), R2 = new Vector3(0, 1, 0).cross(N2).normalize(), Q2 = N2.clone().cross(R2), L2 = N2.clone().multiplyScalar(.006); this.screenAt = new Matrix4().makeBasis(R2.multiplyScalar(w / 100), Q2.multiplyScalar(hh / 100), N2).setPosition(c2[1] / 100 + L2.x, c2[2] / 100 + L2.y, -c2[0] / 100 + L2.z); this.screenShape = w / hh; this.clock = ''; }
    if (this.dialCanvas.height !== h) { this.dialCanvas.height = h; this.dialTex.dispose(); }
  }

  plates() {
    this.plateCanvas = Object.assign(document.createElement('canvas'), { width: 512, height: 128 }); this.plateTex = new CanvasTexture(this.plateCanvas); this.plateTex.colorSpace = SRGBColorSpace; this.plateTex.anisotropy = 8; this.plateTex.minFilter = LinearMipmapLinearFilter;
    const m = this.plateMat = new MeshLambertMaterial(), T = { uPlate: { value: this.plateTex } };
    m.onBeforeCompile = sh => { share(sh, { uniforms: T, vertPars: 'varying vec2 vU;', vertWorld: 'vU = uv;', fragPars: 'uniform sampler2D uPlate; varying vec2 vU;' }); sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb = texture2D(uPlate, vU).rgb * 0.82;').replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      vec3 nW = normalize(inverseTransformDirection(normal, viewMatrix)); totalEmissiveRadiance = diffuseColor.rgb * (mix(uAmbLow, uAmb, nW.y * 0.5 + 0.5) + lampLight(vWp, nW) + vec3(0.30, 0.28, 0.24) * uNight);`); };
    const dg = new CircleGeometry(1, 48); dg.rotateY(Math.PI / 2); const dm = new MeshLambertMaterial({ transparent: true, side: DoubleSide, forceSinglePass: true, depthWrite: false }); dm.onBeforeCompile = sh => { share(sh, { vertPars: 'attribute vec4 spin; varying vec4 vS; varying float vR;', vertWorld: 'vS = spin; vR = length(position);', fragPars: 'varying vec4 vS; varying float vR;' }); sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `float r = vR, gg = 0.80 + 0.13 * sin(r * 17.0 + 0.8) + 0.05 * sin(r * 41.0), k = mix(0.80, 0.52, smoothstep(0.22, 0.85, r)); k = mix(1.0, mix(k, 1.0, smoothstep(0.92, 0.95, r)), smoothstep(0.15, 0.2, r));
      diffuseColor = vec4(vS.rgb * mix(0.30 * gg, 0.72, smoothstep(0.90, 0.97, r)) * mix(0.45, 1.0, smoothstep(0.10, 0.22, r)), vS.a * k * step(r, 0.995));`).replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      vec3 nW = normalize(inverseTransformDirection(normal, viewMatrix)); totalEmissiveRadiance = diffuseColor.rgb * (mix(uAmbLow, uAmb, nW.y * 0.5 + 0.5) + lampLight(vWp, nW));`); };
    this.discs = new InstancedMesh(dg, dm, 4); this.discs.spin = new InstancedBufferAttribute(new Float32Array(16), 4); dg.setAttribute('spin', this.discs.spin); this.discs.frustumCulled = false; this.discs.visible = false; this.discs.renderOrder = 910; this.discs.name = 'discs'; this.group.add(this.discs);
    // Exhaust flames, the desktop's own jet: blue at the pipe, orange at the tip, nothing at the rim.
    const fg = new ConeGeometry(.5, 1, 20, 6, true); fg.rotateX(Math.PI / 2); this.flames = new InstancedMesh(fg, additive({ side: DoubleSide, uniforms: { uTime: U.uTime }, vertexShader: 'attribute float hot; varying float vT, vH; varying vec3 vN, vV; void main() { vT = position.z + 0.5; vH = hot; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vN = mat3(modelMatrix * instanceMatrix) * (normal / vec3(0.008, 0.008, 0.12)); vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uTime; varying float vT, vH; varying vec3 vN, vV; void main() { float t = clamp(vT, 0.0, 1.0), f = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0); f = f * f; f = f * f; float w = 0.75 + 0.25 * sin(uTime * 71.0 + t * 19.0) * sin(uTime * 53.0 - t * 11.0);
      gl_FragColor = vec4(mix(vec3(0.05, 0.17, 1.0), vec3(0.95, 0.22, 0.03), smoothstep(0.22, 0.85, t)) * f * pow(max(1.0 - t, 0.0), 1.4) * smoothstep(0.0, 0.06, t) * w * 3.4 * vH, 1.0); }` }), 4);
    this.flames.hot = new InstancedBufferAttribute(new Float32Array(4), 1); fg.setAttribute('hot', this.flames.hot); this.flames.frustumCulled = false; this.flames.visible = false; this.flames.renderOrder = 920; this.flames.name = 'flames'; this.group.add(this.flames);
    this.dialCanvas = Object.assign(document.createElement('canvas'), { width: 640, height: 250 }); this.dialTex = new CanvasTexture(this.dialCanvas); this.dialTex.colorSpace = SRGBColorSpace; this.dialTex.generateMipmaps = false; this.dialTex.minFilter = LinearFilter; this.dials = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: this.dialTex })); this.dials.matrixAutoUpdate = false; this.dials.frustumCulled = false; this.dials.visible = false; this.dials.name = 'dials'; this.group.add(this.dials);
    this.screenCanvas = Object.assign(document.createElement('canvas'), { width: 640, height: 320 }); this.screenTex = new CanvasTexture(this.screenCanvas); this.screenTex.colorSpace = SRGBColorSpace; this.screenTex.generateMipmaps = false; this.screenTex.minFilter = LinearFilter; this.screen = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: this.screenTex })); this.screen.matrixAutoUpdate = false; this.screen.frustumCulled = false; this.screen.visible = false; this.screen.name = 'screen'; this.group.add(this.screen);
    this.plateMesh = [0, 1].map(() => { const q = new Mesh(new PlaneGeometry(1, 1), m); q.matrixAutoUpdate = false; q.frustumCulled = false; q.visible = false; this.group.add(q); return q; });
  }
  // The centre screen: the time, where you are, and a small map.
  drawScreen(zone) {
    const now = new Date(), t = `${now.getHours() % 12 || 12}:${String(now.getMinutes()).padStart(2, '0')}`, key = t + zone + this.screenShape; if (key === this.clock) return; this.clock = key; const c = this.screenCanvas, W = 640, H = Math.round(W / this.screenShape); if (c.height !== H) { c.height = H; this.screenTex.dispose(); }
    const g = c.getContext('2d', { willReadFrequently: true }), line = (col, w, x) => { g.strokeStyle = col; g.lineWidth = H * w; g.beginPath(); g.moveTo(W * x, H); g.bezierCurveTo(W * (x - .04), H * .6, W * (x + .06), H * .4, W * (x + .02), 0); g.stroke(); }; g.fillStyle = '#0a0e15'; g.fillRect(0, 0, W, H);
    g.save(); g.beginPath(); g.rect(W * .42, 0, W * .58, H); g.clip(); g.fillStyle = '#121a24'; g.fillRect(0, 0, W, H); g.strokeStyle = '#243243'; g.lineWidth = H * .05; for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(W * (.4 + i * .11), H); g.lineTo(W * (.5 + i * .11), 0); g.moveTo(W * .4, H * (.1 + i * .22)); g.lineTo(W, H * (i * .22 - .02)); g.stroke(); } line('#1d5a8c', .07, .82); line('#59b8ff', .06, .70); g.fillStyle = '#fff'; g.beginPath(); for (const [x, y] of [[.69, .56], [.72, .72], [.69, .68], [.66, .72]]) g.lineTo(W * x, H * y); g.fill(); g.restore();
    const say = (s, col, w, px, y) => { g.fillStyle = col; g.font = `${w} ${H * px}px Bahnschrift,sans-serif`; g.fillText(s, W * .04, H * y, W * .35); }; g.textAlign = 'left'; g.textBaseline = 'middle'; say(t, '#fff', 600, .27, .30); say(zone, '#59b8ff', 600, .10, .57); say('CANAL ROAD', '#8f9aa8', 400, .085, .72); this.screenTex.needsUpdate = true;
  }
  drawDials(o) {
    const key = [Math.round(o.speed), Math.round(o.rpm / 40), o.gear, o.left, o.right, o.sport, o.unit, o.round, o.max, this.playerKey, this.dialCanvas.height].join(); if (key === this.dialKey) return; this.dialKey = key; const c = this.dialCanvas, g = c.getContext('2d', { willReadFrequently: true }), W = c.width, H = c.height, max = Math.ceil((o.redline + 700) / 1000) * 1000, rk = Math.min(1, o.rpm / max), red = o.redline / max, F = (w, px) => { g.font = `${w} ${px}px Bahnschrift,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; };
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, o.sport ? '#2c1010' : '#10151f'); bg.addColorStop(1, '#040407'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    if (o.round) {
      const R = Math.min(H * .47, W * .21), dial = (x, k, top, step, div, from, cap) => { const y = H / 2, a = q => (140 + 260 * q) * Math.PI / 180; g.fillStyle = '#0c0d10'; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill(); g.strokeStyle = '#8d9299'; g.lineWidth = R * .035; g.stroke(); if (from < 1) { g.strokeStyle = '#ff3b2a'; g.lineWidth = R * .07; g.beginPath(); g.arc(x, y, R * .9, a(from), a(1)); g.stroke(); }
        const N = Math.round(top / step); for (let i = 0; i <= N * 2; i++) { const q = i / N / 2, u = Math.cos(a(q)), w = Math.sin(a(q)); g.strokeStyle = q >= from ? '#ff3b2a' : '#fff'; g.lineWidth = W / (i % 2 ? 512 : 256); g.beginPath(); g.moveTo(x + u * R * (i % 2 ? .87 : .81), y + w * R * (i % 2 ? .87 : .81)); g.lineTo(x + u * R * .93, y + w * R * .93); g.stroke(); if (i % 2 === 0) { F(700, R * (N > 9 ? .135 : .19)); g.fillStyle = g.strokeStyle; g.fillText(Math.round(i / 2 * step / div), x + u * R * .665, y + w * R * .665); } }
        F(400, R * .105); g.fillStyle = '#9aa2ad'; g.fillText(cap, x, y - R * .27); const u = Math.cos(a(k)), w = Math.sin(a(k)); g.fillStyle = '#ff3b2a'; g.beginPath(); g.moveTo(x - w * R * .045 - u * R * .18, y + u * R * .045 - w * R * .18); g.lineTo(x + w * R * .045 - u * R * .18, y - u * R * .045 - w * R * .18); g.lineTo(x + u * R * .86, y + w * R * .86); g.fill(); g.fillStyle = '#3a3a3e'; g.beginPath(); g.arc(x, y, R * .12, 0, 7); g.fill(); };
      dial(R * 1.03 + 6, rk, max, 1000, 1000, red, 'x1000 RPM'); dial(W - R * 1.03 - 6, Math.min(1, o.speed / o.max), o.max, 20, 1, 2, o.unit); F(700, H * .20); g.fillStyle = '#fff'; g.fillText(o.gear, W / 2, H * .36); F(700, H * .15); g.fillText(o.speed, W / 2, H * .62); F(400, H * .07); g.fillStyle = '#9aa2ad'; g.fillText(o.unit, W / 2, H * .74);
    } else {
      const x0 = W * .07, w = W * .86, y = H * .10, h = H * .15; g.fillStyle = '#ffffff1c'; g.fillRect(x0, y, w, h); g.fillStyle = '#ff3b2a70'; g.fillRect(x0 + w * red, y, w * (1 - red), h); g.fillStyle = o.rpm > o.redline * .965 ? '#ff3b2a' : o.sport ? '#ff6a4d' : '#59b8ff'; g.fillRect(x0, y, w * rk, h); F(600, H * .085); g.fillStyle = '#c4cad4'; for (let i = 0; i <= max / 1000; i++) g.fillText(i, x0 + w * i * 1000 / max, H * .33);
      F(800, H * .42); g.fillStyle = '#fff'; g.fillText(o.speed, W / 2, H * .62); F(600, H * .10); g.fillStyle = '#9aa2ad'; g.fillText(o.unit, W / 2, H * .89); F(800, H * .30); g.fillStyle = o.sport ? '#ff6a4d' : '#59b8ff'; g.fillText(o.gear, W * .82, H * .62); F(600, H * .10); g.fillStyle = '#9aa2ad'; g.fillText(o.sport ? 'SPORT' : 'COMFORT', W * .18, H * .62);
    }
    g.fillStyle = '#35e06a'; for (const [on, e] of [[o.left, -1], [o.right, 1]]) if (on) { const x = W / 2 + e * W * .12, y = H * .87; g.beginPath(); g.moveTo(x + e * H * .09, y); g.lineTo(x, y - H * .07); g.lineTo(x, y + H * .07); g.fill(); } this.dialTex.needsUpdate = true;
  }
  placePlates(body) {
    this.plateAt = body.plates.map(({ end: f, x, z, tilt: t }) => { const w = .46, h = .115, k = Math.hypot(1, t), up = h / k; return new Matrix4().set(-f * w, 0, 0, 0, 0, up, -f * t / k, z, 0, up * t, -f / k, -x - f * .004, 0, 0, 0, 1).multiply(M3.makeScale(f > 0 ? 1 : 1, 1, 1)); });
  }

  effects() {
    // glows: a bright dot with a soft ring round every lamp that is on
    const N = 700, g = this.glow = new BufferGeometry(); this.glowMax = N;
    for (const [k, n] of [['position', 3], ['color', 3], ['size', 1]]) g.setAttribute(k, new BufferAttribute(new Float32Array(N * n), n).setUsage(DynamicDrawUsage));
    this.glowMat = additive({ uniforms: { uSize: { value: 900 }, uFogK: U.uFogK }, vertexShader: 'attribute vec3 color; attribute float size; varying vec3 vC; uniform float uSize, uFogK; void main() { vec4 p = viewMatrix * vec4(position, 1.0); float d = max(-p.z, 0.5); vC = color * exp(-pow(d * uFogK * 0.7, 1.25)) * smoothstep(1.2, 4.0, d); p.xyz *= 1.0 - min(0.35 / d, 0.5); gl_Position = projectionMatrix * p; gl_PointSize = clamp(uSize * size / d, 2.0, 220.0); vC *= min(1.0, uSize * size / d / 2.0); }',
      fragmentShader: 'varying vec3 vC; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float k = exp(-r * r * 26.0) * 1.6 + exp(-r * 4.2) * 0.32 * smoothstep(1.0, 0.6, r); gl_FragColor = vec4(vC * k, 1.0); }' });
    this.glowPts = new Points(g, this.glowMat); this.glowPts.frustumCulled = false; this.glowPts.renderOrder = 1300; this.group.add(this.glowPts);
    // flat patches on the road: contact shadows, lamp light, brake light, underglow
    const patch = (max, mat, order) => {
      const geo = new PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2); const m = new InstancedMesh(geo, mat, max); m.frustumCulled = false; m.renderOrder = 600 + order; m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.tint = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage); geo.setAttribute('tint', m.tint); m.max = max; m.n = 0; this.group.add(m); return m;
    };
    const vs = 'attribute vec4 tint; varying vec4 vT; varying vec2 vUv; varying float vD; void main() { vT = tint; vUv = uv; vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vD = -p.z; p.xyz *= 0.9985; gl_Position = projectionMatrix * p; }';
    this.shade = patch(150, new ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, vertexShader: vs, fragmentShader: 'varying vec4 vT; varying vec2 vUv; varying float vD; void main() { vec2 q = abs(vUv - 0.5) * 2.0; float k = (1.0 - smoothstep(0.55, 1.0, q.x)) * (1.0 - smoothstep(0.74, 1.0, q.y)); gl_FragColor = vec4(0.0, 0.0, 0.0, k * vT.a * smoothstep(260.0, 120.0, vD)); }' }), 10);
    this.pool = patch(200, additive({ vertexShader: vs, uniforms: { uFogK: U.uFogK }, fragmentShader: `varying vec4 vT; varying vec2 vUv; varying float vD; uniform float uFogK; void main() { float k; if (vT.a > 0.5) { float f = vUv.y, s = abs(vUv.x - 0.5) * 2.0 / (0.30 + 0.70 * f); k = smoothstep(0.0, 0.10, f) * pow(max(1.0 - f, 0.0), 1.6) * exp(-s * s * 3.0) * 1.8; } else { ${DOT} k = exp(-r * r * 3.2) * smoothstep(1.0, 0.7, r); } gl_FragColor = vec4(vT.rgb * k * exp(-vD * uFogK), 1.0); }` }), 11);
  }
  putPatch(p, x, y, z, yaw, w, l, r, g, b, a, slope = 0) {
    if (p.n >= p.max) return; const c = Math.cos(yaw), s = Math.sin(yaw), i = p.n++, k = i * 16, m = p.instanceMatrix.array;
    // local X = across (right), local -Z = forward
    m[k] = c * w; m[k + 1] = 0; m[k + 2] = s * w; m[k + 3] = 0; m[k + 4] = 0; m[k + 5] = 1; m[k + 6] = 0; m[k + 7] = 0; m[k + 8] = -s * l; m[k + 9] = -slope * l; m[k + 10] = c * l; m[k + 11] = 0; m[k + 12] = y; m[k + 13] = z; m[k + 14] = -x; m[k + 15] = 1;
    p.tint.setXYZW(i, r, g, b, a);
  }
  dot(x, y, z, r, g, b, size) {
    const i = this.glowN; if (i >= this.glowMax) return; this.glowN++; const G = this.glow.attributes; G.position.setXYZ(i, y, z, -x); G.color.setXYZ(i, r, g, b); G.size.setX(i, size);
  }

  begin(origin, camX, camY, fov) { this.origin = origin; this.camX = camX; this.camY = camY; this.zoom = 72 / fov; this.glowN = this.shade.n = this.pool.n = 0; for (const k in this.batches) for (const b of this.batches[k]) b.begin(); for (const r of this.rivals) if (r) for (let k = 0; k < 3; k++) r.lods[k].begin(); this.player?.begin(); this.lite?.begin(); this.player?.steer?.begin(); this.guest?.steer?.begin(); this.guest?.begin(); }

  // One traffic car. c = { model, paint:[r,g,b,metal], x, y, z, yaw, roll, dive, kmh, lamps... }
  add(c, o = {}) {
    const x = c.x - this.origin, rel = x - this.camX, far = Math.hypot(rel, c.y - this.camY) / this.zoom, own = c.rim && this.rivals[c.seat], lods = own && own.model === c.model ? own.lods : this.batches[c.model]; if (!lods) return;
    const car = CARS[c.model], d = this.body(c.model), P = c.pitch ?? (c.wrecked ? 0 : pitch(c.x)), z = c.z ?? height(c.x);
    placeCar(M, x, c.y, z, c.yaw || 0, P + (c.dive || 0), c.roll || 0);
    const q = far * (this.crude || 1); let b = lods[q < 16 ? 0 : q < 42 ? 1 : q < 105 ? 2 : 3], i = b.add(M); if (i < 0) { b = lods[b === lods[0] ? 1 : 3]; i = b.add(M); if (i < 0) return; }
    const p = c.paint || [.7, .7, .7, 0], night = U.uNight.value, on = night > .5 || c.rim ? 1 : o.day ?? .0, blink = c.blink ?? true, L = (c.sigL || c.hazard) && blink ? 1 : 0, R = (c.sigR || c.hazard) && blink ? 1 : 0, brake = c.brakeLit ? 1 : 0;
    b.set('iPaint', i, p[0], p[1], p[2], p[3]); b.set('iLamps', i, on + (c.high ? 1 : 0), brake, L, R); b.set('iWheel', i, (c.spin ?? (c.x / car.wheelR)) % 6.28318, c.steer || 0, c.dent || 0, c.dentY || 0); const w = c.rim; if (w) b.set('iRim', i, w[0], w[1], w[2], 1 + 2 * w[3]); else b.set('iRim', i, -1, 0, 0, c.model % 3 === 0 ? .7 : .3);
    this.lights(c, car, d, x, z, c.yaw || 0, P, on, brake, L, R, far, c.high);
  }

  lights(c, car, d, x, z, yaw, P, on, brake, L, R, far, high, own) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), tz = Math.tan(P), at = (f, s, u, fn) => fn(x + f * cy - s * sy, c.y + f * sy + s * cy, z + u + f * tz);
    this.putPatch(this.shade, x, c.y, z + .02, yaw, car.width * 1.16, car.length * 1.07, 0, 0, 0, own ? .80 : .72, tz);
    if (far > 420 && !on) return;
    const night = U.uNight.value > .5, D = d.lamps, toCam = (this.camX - x) * cy + (this.camY - c.y) * sy, front = toCam > 0;
    if (on) {
      if (front && !own) for (const s of [-1, 1]) at(D.head[0] + .06, s * D.head[1], D.head[2], (a, b, h) => this.dot(a, b, h, high ? 5 : 2.6, high ? 5.2 : 2.7, high ? 5.4 : 2.7, high ? 2.6 : 1.7));
      if (!front && far < 500) for (const s of [-1, 1]) at(D.tail[0] - .05, s * D.tail[1], D.tail[2], (a, b, h) => this.dot(a, b, h, brake ? 2.6 : .75, brake ? .10 : .03, .02, brake ? 1.25 : .8));
      if (!own && far < 170) at(D.head[0] + 7.5, 0, .03 - (D.head[0] + 7.5) * tz, (a, b, h) => this.putPatch(this.pool, a, b, height(a + this.origin) + .03, yaw, 7.5, 15, ...[.26, .25, .22].map(q => q * Math.min(1, (190 - far) / 110)), 1, tz));
      if (far < 160) at(D.tail[0] - 1.1, 0, 0, (a, b, h) => this.putPatch(this.pool, a, b, h + .025, yaw, 3.2, 3.4, brake ? .22 : .05, brake ? .008 : .002, .001, 0, tz));
      if (U.uWet.value > .5 && far < 140 && !front) at(D.tail[0] - 4.5, 0, 0, (a, b, h) => this.putPatch(this.pool, a, b, h + .024, yaw, 2.4, 11, brake ? .16 : .045, .003, .002, 0, tz));
    } else if (brake && !front && far < 220) for (const s of [-1, 1]) at(D.tail[0] - .05, s * D.tail[1], D.tail[2], (a, b, h) => this.dot(a, b, h, .8, .03, .01, .55));
    if ((L || R) && far < 300) for (const [k, s] of [[L, -1], [R, 1]]) if (k) at(front ? D.head[0] : D.tail[0], s * (D.tail[1] + .06), (front ? D.head : D.tail)[2] - .04, (a, b, h) => this.dot(a, b, h, night ? 1.6 : .8, night ? .55 : .28, .01, .85));
  }

  // How far the ride height setting (m) really moves the body: low cars on big wheels have less room, and nothing may touch the road.
  sit(ride) {
    const d = this.playerBody?.dims; if (!d) return 0; const room = Math.min(1, Math.max(.55, 1 - (d.R / d.H - .23) * 9)), low = this.player?.belly ?? .12, drop = Math.max(ride < 0 ? ride * room : ride, Math.min(0, .045 - low));
    this.tuck = d.H > 1.75 ? 0 : Math.min(1, Math.max(0, (-ride * 100 - 2) / 12)); this.clearance = Math.max(.02, low + drop); return drop;
  }
  // The body hangs on its springs, the wheels stand on the road: v is the body, v.road the car without lean or springs.
  stand(v, d, x, o) {
    const r = v.road; placeCar(MR, x, v.y, r.z, v.yaw, r.pitch, 0); M2.copy(M).invert().multiply(MR); const up = r.up || NONE;
    for (const b of [this.player, this.lite]) if (b?.sit) for (const m of b.sit) { const u = m.uniformsOfCar; u.uRoad.value.copy(M2); u.uUp.value.set(up[0], up[1], up[2], up[3]); u.uRear.value = (o.rearSpin || 0) - (o.spin || 0); u.uTuck.value = this.tuck || 0; }
    // Spokes faster than the eye: a see-through ring in their colour lies over each wheel.
    const D = this.discs, w = this.player.rimSize; let n = 0; if (o.blur) for (let k = 0; k < 4; k++) {
      const t = Math.min(1, Math.max(0, (o.blur[k >> 1] - 9.774) / 30.37)), a = t * t * (3 - 2 * t); if (a <= .02) continue; const h = d.hub[k], s = Math.sign(h.x), c = this.tuck || 0;
      M2.copy(MR).multiply(M3.makeTranslation(h.x * .92 - s * .07 * c, h.y + up[k], h.z)); if (k < 2) M2.multiply(M3.makeRotationY(-(v.wheel || 0))); M2.multiply(M3.makeRotationZ(s * .0873 * c)).multiply(M3.makeTranslation(h.x * .08 + s * (w[1] - .006), 0, 0)).multiply(M3.makeScale(1, w[0], w[0])); D.setMatrixAt(n, M2); D.spin.setXYZW(n++, ...o.discColour, a);
    }
    D.count = n; D.visible = n > 0; if (n) { D.instanceMatrix.needsUpdate = true; D.spin.needsUpdate = true; }
  }
  // The same box on the screen, as parts of its width and height: [left, top, width, height], or null.
  mirrorAt(cam, v) {
    const m = this.player?.inMirror; if (!m) return null; placeCar(M, v.x - this.origin, v.y, v.z, v.yaw, v.pitch, v.roll); let l = 9, r = -9, t = -9, b = 9;
    for (let i = 0; i < 8; i++) { X3.set(m[i & 1][0], m[i >> 1 & 1][1], m[i >> 2][2]).applyMatrix4(M).project(cam); if (X3.z > 1) return null; l = Math.min(l, X3.x); r = Math.max(r, X3.x); t = Math.max(t, X3.y); b = Math.min(b, X3.y); } return [(l + 1) / 2, (1 - t) / 2, (r - l) / 2, (t - b) / 2];
  }
  // Your own car. look = { paint, rim, tint, plate, underglow, strobes }
  addPlayer(v, look, o = {}) {
    this.inGarage = !!o.garage;
    if (!this.player) return; const x = v.x - this.origin; this.away = Math.hypot(this.camX - x, this.camY - v.y); const b = this.player, car = CARS[b.car], d = this.body(b.car); placeCar(M, x, v.y, v.z, v.yaw, v.pitch, v.roll); const i = b.add(M);
    b.set('iPaint', i, ...look.paint); b.set('iLamps', i, o.lamps ?? 0, o.brake ? 1 : 0, o.left ? 1 : 0, o.right ? 1 : 0); b.set('iWheel', i, (o.spin || 0) % 6.28318, v.wheel || 0, o.dent || 0, o.dentY || 0); b.set('iRim', i, look.rim[0], look.rim[1], look.rim[2], look.tint + 2 * (look.rimFinish || 0)); this.turnWheel(b, i, d, 0); this.stand(v, d, x, o);
    if (this.lite) { const l = this.lite, j = l.add(M); for (const f in l.fields) l.fields[f].array.set(b.fields[f].array.subarray(i * 4, i * 4 + 4), j * 4); }
    for (let k = 0; k < 2; k++) { const q = this.plateMesh[k]; q.visible = look.plate && !!this.plateAt?.[k]; if (q.visible) { q.matrix.multiplyMatrices(M, this.plateAt[k]); q.matrixWorldNeedsUpdate = true; } }
    this.screen.visible = !!o.dials && !!this.screenAt; if (this.screen.visible) { this.screen.matrix.multiplyMatrices(M, this.screenAt); this.screen.matrixWorldNeedsUpdate = true; this.screen.material.color.setScalar(U.uNight.value > .5 ? .22 : .8); this.drawScreen(o.dials.zone); }
    this.dials.visible = !!o.dials; INSIDE.value = o.dials ? 1 : 0; if (o.dials) { this.dials.matrix.multiplyMatrices(M, this.dialAt); this.dials.matrixWorldNeedsUpdate = true; if ((this.dialT = (this.dialT || 0) - o.dt) <= 0) { this.dialT = .03; this.drawDials({ ...o.dials, round: d.dials, left: o.left, right: o.right }); } this.dials.material.color.setScalar(U.uNight.value > .5 ? .22 : .8); }
    if (o.hidden) return;
    this.lights({ y: v.y }, car, d, x, height(v.x), v.yaw, pitch(v.x), o.lamps ? Math.min(1, o.lamps) : 0, o.brake ? 1 : 0, o.left, o.right, 8, false, true);
    const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), at = (f, s) => [x + f * cy - s * sy, v.y + f * sy + s * cy], hz = height(v.x);
    if (look.underglow) { const [r, g, bl] = look.underglow; this.putPatch(this.pool, x, v.y, hz + .03, v.yaw, car.width * 2.1, car.length * 1.45, r * 1.5, g * 1.5, bl * 1.5, 0, Math.tan(pitch(v.x))); }
    if (o.strobe) { const [a, y] = at(d.dims.L / 2 - .02, o.strobe > 0 ? -.34 : .34), red = o.strobe > 0; this.dot(a, y, v.z + d.lamps.head[2] - .06, red ? 7 : .3, .25, red ? .2 : 8, 2.6); this.dot(a, y, v.z + d.lamps.head[2] - .06, 1.5, 1.5, 1.5, .5); const [q, w] = at(d.dims.L / 2 + 3, o.strobe > 0 ? -1.4 : 1.4); this.putPatch(this.pool, q, w, height(q + this.origin) + .032, v.yaw, 8, 8, red ? .7 : .02, .02, red ? .02 : .9, 0); }
    const F = this.flames, fire = o.nitro ? 1 : o.pop ? .8 : 0, any = (a, b) => a + (b - a) * Math.random(); let nf = 0;
    if (fire) for (const p of d.pipes.slice(0, 4)) { const l = (o.nitro ? .42 : .26) * any(.65, 1.25), w = any(.075, .1); F.setMatrixAt(nf, M2.copy(M).multiply(M3.makeTranslation(p[1], p[2], -p[0] + .14)).multiply(M3.makeScale(w, w, l))); F.hot.array[nf++] = fire * any(.45, .8); }
    F.count = nf; F.visible = nf > 0; if (nf) { F.instanceMatrix.needsUpdate = true; F.hot.needsUpdate = true; const [a, y] = at(d.pipes[0][0] - .5, d.pipes[0][1]), g = fire * any(.12, .3) * (U.uNight.value > .5 ? 1 : .35); this.putPatch(this.pool, a, y, height(a + this.origin) + .033, v.yaw, 3, 3, g, g * .45, g * .15, 0); }
  }
  addGuest(g) {
    if (!this.guest) return; const x = g.x - this.origin; placeCar(M, x, g.y, g.z, g.yaw, g.pitch || 0, g.roll || 0); const i = this.guest.add(M), car = CARS[g.car], d = this.body(g.car);
    this.guest.set('iPaint', i, ...g.paint); this.guest.set('iLamps', i, g.lamps, g.brake ? 1 : 0, g.left ? 1 : 0, g.right ? 1 : 0); this.guest.set('iWheel', i, (g.x / car.wheelR) % 6.28318, g.wheel || 0, 0, 0); this.guest.set('iRim', i, ...(g.rim || [-1, 0, 0]), g.tint || 0);
    this.turnWheel(this.guest, i, d, 0);
    this.lights(g, car, d, x, height(g.x), g.yaw, pitch(g.x), g.lamps ? 1 : 0, g.brake ? 1 : 0, g.left, g.right, 10, false);
  }

  end(pixels) {
    for (const k in this.batches) for (const b of this.batches[k]) b.end(); for (const r of this.rivals) if (r) for (let k = 0; k < 3; k++) r.lods[k].end(); this.player?.end(); this.player?.steer?.end(); this.guest?.steer?.end(); this.guest?.end(); this.lite?.end(); this.choose(this.inGarage); this.glowMat.uniforms.uSize.value = pixels * .11;
    for (const p of [this.shade, this.pool]) { p.count = p.n; p.visible = p.n > 0; if (p.n) { p.instanceMatrix.clearUpdateRanges(); p.instanceMatrix.addUpdateRange(0, p.n * 16); p.instanceMatrix.needsUpdate = true; p.tint.clearUpdateRanges(); p.tint.addUpdateRange(0, p.n * 4); p.tint.needsUpdate = true; } }
    this.glow.setDrawRange(0, this.glowN); this.glowPts.visible = this.glowN > 0; for (const k of ['position', 'color', 'size']) { const a = this.glow.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, this.glowN * a.itemSize); a.needsUpdate = true; }
  }
}

// Everything the first picture needs is asked for at once.
{ const go = (id, w) => { ahead(`cars/${id}.${w}.bin`); if (SIZES[`cars/${id}.${w}.webp`]) ahead(`cars/${id}.${w}.webp`); }, own = CARS[kept.car].id; ahead('cars/cars.json'); ahead('world.bin'); ahead('cars/rims.bin'); go(own, 'near'); if (SIZES[`cars/${own}.mid.bin`]) go(own, 'mid'); for (const c of CARS) if (ODDS[c.id] || ['kaisar_3', 'kohsar_z', 'ravi_x', 'kaisar_5', 'stern_gt', 'hana_n', 'scarlatto'].includes(c.id)) go(c.id, 'far'); }
