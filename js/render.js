// Draws the picture. Full: the scene goes to a high-range picture first, then one last pass adds glow, speed blur, tone and sharpness.
// Light (phones, small chips): straight to the screen with smooth edges, no passes and no shadow map. The size of the picture is
// chosen once at the start and never changes while you drive; the guard at the end of this file may only thin out far-away detail.
import { DirectionalLight, HalfFloatType, LinearFilter, LinearSRGBColorSpace, Mesh, NoToneMapping, OrthographicCamera, PCFShadowMap, PerspectiveCamera, PlaneGeometry, RGBAFormat, RGBFormat, Scene, ShaderMaterial, UnsignedInt101111Type, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget } from 'three';
import { U, setTime } from './look.js';
import { LITE, TOUCH } from './tier.js';
import { save, store } from './save.js';

const EYE = [-3.55, -3.55, 0, 0], SIZES = TOUCH ? [1.7e6, 1.25e6, .92e6] : [2.1e6, 1.5e6, 1.05e6];           // light: how bright the street is to the eye; dots in the picture

export const PRESETS = [                       // sharpness %, shadows, shadow reach, reflections, far trees, effects, motion blur
  [70, 1, 0, 1, 1, 1, 1], [85, 2, 1, 2, 2, 2, 2], [100, 3, 2, 3, 3, 3, 3]];
const quad = new PlaneGeometry(2, 2), flatCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (uniforms, fragmentShader) => new ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });

export class Picture {
  constructor(canvas) {
    const gl = this.gl = new WebGLRenderer({ canvas, antialias: LITE, alpha: false, stencil: false, depth: LITE, powerPreference: 'high-performance' });
    gl.toneMapping = NoToneMapping; gl.shadowMap.enabled = !LITE; if (LITE) gl.outputColorSpace = LinearSRGBColorSpace; gl.shadowMap.type = PCFShadowMap; gl.shadowMap.autoUpdate = false; gl.info.autoReset = false; gl.autoClear = false;
    this.scene = new Scene(); this.scene.matrixWorldAutoUpdate = true;
    this.camera = new PerspectiveCamera(72, 1, .12, 1600);
    this.sun = new DirectionalLight(0xffffff, 1); this.sun.castShadow = !LITE; this.scene.add(this.sun, this.sun.target);
    this.flat = new Mesh(quad); this.flat.frustumCulled = false; this.flatScene = new Scene(); this.flatScene.add(this.flat);
    this.want = [100, 3, 2, 3, 3, 3, 3]; this.time = 0; this.flash = 0; this.blurAmount = 0; this.focus = new Vector2(.5, .5); this.fade = 0;
    this.size = new Vector2(1, 1); this.used = new Vector2(1, 1);
    this.guard = new Guard(gl);
    this.materials();
    setTime(0); this.setTime(0);
  }

  materials() {
    const v = () => ({ value: null });
    this.bright = pass({ t: v(), px: { value: new Vector2() }, area: { value: new Vector2(1, 1) } }, `varying vec2 vUv; uniform sampler2D t; uniform vec2 px, area;
      vec3 g(vec2 o) { vec3 c = texture2D(t, min(vUv * area + o * px, area - px)).rgb; if (!(c.r + c.g + c.b >= 0.0 && c.r + c.g + c.b < 60000.0)) return vec3(0.0); c = min(c, vec3(24.0)); float l = max(c.r, max(c.g, c.b)); if (!(l >= 0.0 && l < 30.0)) return vec3(0.0); return c * smoothstep(1.35, 3.2, l) / (1.0 + l * 0.08); }
      void main() { gl_FragColor = vec4((g(vec2(-1, -1)) + g(vec2(1, -1)) + g(vec2(-1, 1)) + g(vec2(1, 1))) * 0.25, 1.0); }`);
    this.blur = pass({ t: v(), d: { value: new Vector2() } }, `varying vec2 vUv; uniform sampler2D t; uniform vec2 d;
      void main() { vec3 c = texture2D(t, vUv).rgb * 0.227; c += (texture2D(t, vUv + d * 1.385).rgb + texture2D(t, vUv - d * 1.385).rgb) * 0.316; c += (texture2D(t, vUv + d * 3.231).rgb + texture2D(t, vUv - d * 3.231).rgb) * 0.0705; gl_FragColor = vec4(c, 1.0); }`);
    // The eye: measures how bright the picture is and gets used to it, brighter fast and darker slowly, as on the desktop. One dot, all on the graphics chip.
    this.meter = pass({ t: v(), old: v(), area: { value: new Vector2(1, 1) }, dt: { value: 1 } }, `varying vec2 vUv; uniform sampler2D t, old; uniform vec2 area; uniform float dt;
      void main() { float a[100]; float sum = 0.0, dev = 0.0;
        for (int i = 0; i < 100; i++) { vec2 u = (vec2(float(i % 10), float(i / 10)) + 0.5) / 10.0; vec3 c = texture2D(t, u * area).rgb; float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); l = l >= 0.0 && l < 60000.0 ? log2(clamp(l, 0.0005, 200.0)) : -3.0; a[i] = l; sum += l; }
        float m = sum / 100.0; for (int i = 0; i < 100; i++) dev += abs(a[i] - m); dev /= 100.0; float lo = m - dev * 1.6, hi = m + dev * 1.6, w = 0.0; sum = 0.0;      // the darkest and brightest tenth do not count
        for (int i = 0; i < 100; i++) if (a[i] >= lo && a[i] <= hi) { sum += a[i]; w += 1.0; }
        float now = m, was = texture2D(old, vec2(0.5)).r, d = now - was, sp = d > 0.0 ? 3.0 : 1.0;
        gl_FragColor = vec4(dt > 0.9 ? now : was + (abs(d) > 1.5 ? sign(d) * min(abs(d), sp * dt) : d * (1.0 - exp(-dt * sp / 1.5))), m, dev, 1.0); }`);
    this.eyes = [0, 1].map(() => new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false })); this.eyeNew = true;
    this.last = pass({ t: v(), eye: v(), key: { value: 0 }, b0: v(), b1: v(), b2: v(), area: { value: new Vector2(1, 1) }, px: { value: new Vector2() }, bloom: { value: .5 }, exposure: { value: 1 }, speed: { value: 0 }, focus: { value: this.focus }, sharp: { value: .25 }, fade: { value: 0 }, night: U.uNight, steps: { value: 0 }, soft: { value: 0 }, frame: { value: 0 }, sat: { value: 1 } }, `
      varying vec2 vUv; uniform sampler2D t, b0, b1, b2, eye; uniform vec2 area, px, focus; uniform float key, bloom, exposure, speed, sharp, fade, night, soft, frame, sat; uniform int steps;
      vec3 at(vec2 u) { vec3 c = texture2D(t, clamp(u, vec2(0.0005), vec2(0.9995)) * area).rgb; return c.r + c.g + c.b >= 0.0 ? c : vec3(0.0); }      // one broken point must never spoil the picture
      vec3 tone(vec3 x) { x *= exposure * mix(exp2(clamp(key - texture2D(eye, vec2(0.5)).r, -2.5, 2.5)), 1.0, night); const mat3 A = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777); const mat3 B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
        x = A * x; x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081); return clamp(B * x, 0.0, 1.0); }
      void main() {
        vec3 c = at(vUv); float away = length((vUv - focus) * vec2(1.6, 1.0));
        if (steps == 0 || speed < 0.002) {                                      // sharpen, held inside the neighbours' range so nothing rings
          vec2 o = px / area; vec3 a = at(vUv + vec2(o.x, 0.0)), b = at(vUv - vec2(o.x, 0.0)), d = at(vUv + vec2(0.0, o.y)), e = at(vUv - vec2(0.0, o.y));
          c = clamp(c + (c * 4.0 - a - b - d - e) * sharp, min(c, min(min(a, b), min(d, e))), max(c, max(max(a, b), max(d, e))));
        } else {
          float k = speed * smoothstep(0.22, 0.95, away), j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + frame) * 43758.5); vec3 s = c; vec2 dir = (vUv - focus) * k; dir *= min(1.0, 0.045 / max(length(dir * vec2(1.0, 0.5625)), 0.0001));      // never longer than 4.5 % of the picture, as on the desktop
         
          for (int i = 1; i <= 8; i++) { if (i > steps) break; s += at(vUv - dir * (float(i) - j) / float(steps)); }
          c = s / float(steps + 1);
        }
        if (soft > 0.0) { float k = soft * smoothstep(0.42, 0.95, away); vec3 s = vec3(0.0); for (int i = 0; i < 12; i++) { float a = float(i) * 2.4, r = sqrt(float(i) + 0.5) * 0.0032 * k; s += at(vUv + vec2(cos(a), sin(a) * 1.78) * r); } c = mix(c, s / 12.0, step(0.01, k)); }
        c += (texture2D(b0, vUv).rgb * 0.45 + texture2D(b1, vUv).rgb * 0.35 + texture2D(b2, vUv).rgb * 0.45) * bloom;
        c *= 1.0 - 0.22 * smoothstep(0.35, 1.15, length((vUv - 0.5) * vec2(1.25, 1.0)) * 1.35);
        c = tone(c); c *= mix(c / (c + vec3(0.026, 0.011, 0.008)), vec3(1.0), night);      // by day the shadows are deep and a little blue, as on the desktop
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(l), c, 1.06 * sat);
        c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0001)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        c += (fract(sin(dot(gl_FragCoord.xy + frame, vec2(12.9898, 78.233))) * 43758.5) - 0.5) / 255.0;
        gl_FragColor = vec4(c * (1.0 - fade), 1.0);
      }`);
  }

  setTime(i) {
    this.time = i; this.eyeNew = true; const L = setTime(i);
    this.sun.color.copy(L.col); this.sun.intensity = L.power; this.last.uniforms.exposure.value = L.exposure; this.last.uniforms.bloom.value = L.bloom; this.look = L;
    this.camera.far = L.fogK > .002 ? 1000 : 1600; this.camera.updateProjectionMatrix();
  }

  // The seven graphics settings, straight from the GRAPHICS page.
  setQuality(q) {
    this.want = q.slice(); this.guard.reset(); this.built = ''; this.apply(); this.resize(this.cssW || innerWidth, this.cssH || innerHeight);
  }
  apply() {
    const [, sh, reach, refl, , fx, mb] = this.want, cut = this.guard.cut, shadow = cut > 2 ? 0 : cut > 1 ? Math.min(sh, 1) : Math.max(0, sh - cut);
    const size = [0, 1024, 1536, 2048][shadow], on = !LITE && size > 0 && this.look.night < .5;
    this.reach = [30, 45, 60][reach] * (cut > 1 ? .7 : 1);
    if (this.sun.castShadow !== on) this.sun.castShadow = on;
    if (on && this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    const s = this.sun.shadow; s.bias = -.0006; s.normalBias = .035; s.radius = shadow > 1 ? 1.6 : 1; const c = s.camera, r = this.reach; c.left = -r * .62; c.right = r * .62; c.top = r * .62; c.bottom = -r * .62; c.near = 1; c.far = 340; c.updateProjectionMatrix();
    U.uReflect.value = [0, .55, .85, 1][refl]; this.bloomOn = fx > 0; this.last.uniforms.steps.value = cut > 1 ? 0 : [0, 3, 5, 8][mb]; this.blurMax = [0, .035, .055, .075][mb];
  }

  resize(w, h) {
    this.cssW = w; this.cssH = h; const most = LITE ? SIZES[Math.max(this.step || 0, save.gfx.size)] || SIZES[2] : 5.2e6 * (this.want[0] / 100) ** 2, dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(most / (w * h))) * (LITE ? 1 : Math.min(1, this.want[0] / 100)), W = Math.max(2, Math.round(w * dpr)), H = Math.max(2, Math.round(h * dpr));
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const samples = [0, 2, 4, 4][this.want[5]], tag = `${W}x${H}x${samples}`; if (tag === this.built) return; this.built = tag;
    this.gl.setPixelRatio(1); this.gl.setSize(W, H, false); this.size.set(W, H); this.used.set(W, H); if (LITE) return;
    this.main?.dispose(); this.small?.forEach(p => p.forEach(t => t.dispose()));
    const type = this.gl.extensions.has('EXT_color_buffer_float') ? { type: UnsignedInt101111Type, format: RGBFormat } : { type: HalfFloatType, format: RGBAFormat };
    this.main = new WebGLRenderTarget(W, H, { ...type, samples, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, stencilBuffer: false });
    this.small = [4, 8, 16].map(d => [0, 1].map(() => new WebGLRenderTarget(Math.max(1, Math.ceil(W / d)), Math.max(1, Math.ceil(H / d)), { ...type, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false })));
    const u = this.last.uniforms; u.t.value = this.main.texture; this.small.forEach((p, i) => u[`b${i}`].value = p[0].texture);
  }

  draw(material, target) { this.flat.material = material; this.gl.setRenderTarget(target); this.gl.render(this.flatScene, flatCam); }

  render(dt, focusOn) {
    const gl = this.gl, g = this.guard; gl.info.reset();
    U.uTime.value = (U.uTime.value + dt) % 3600; U.uFlash.value = this.flash; this.frame = (this.frame || 0) + 1;
    const key = -2.95 + .32 * Math.max(0, -this.camera.getWorldDirection(this.see ||= new Vector3()).dot(U.uSunDir.value));      // with the sun behind you the street is bright
    if (LITE) {
      const night = this.look.night > .5, x = -this.camera.position.z + (this.origin || 0), l = x - 525, dark = !night && Math.abs(l - Math.round(l / 1800) * 1800) < 21 ? 1 : 0; this.dark = (this.dark || 0) + (dark - (this.dark || 0)) * Math.min(1, dt * 2.5);                     // the eye gets used to the underpass
      U.uExpo.value = this.look.exposure * (night ? 1 : 2 ** (key - EYE[this.time] + this.dark * .5)); gl.setRenderTarget(null); g.begin(); gl.clear(true, true, false); gl.render(this.scene, this.camera); g.end(); return;
    }
    // The shadow map follows the car in steps of whole shadow dots, so edges do not crawl.
    if (this.sun.castShadow && focusOn) {
      const s = this.sun, d = U.uSunDir.value, r = this.reach * 1.24 / s.shadow.mapSize.x, ahead = this.reach * .30, f = this.v ||= new Vector3(); this.camera.getWorldDirection(f); f.y = 0; f.normalize();
      const t = s.target.position.copy(focusOn).addScaledVector(f, ahead), q = (a, b) => Math.round(a / b) * b, k = r * 8; t.set(q(t.x, k), q(t.y, k), q(t.z, k)); s.position.copy(t).addScaledVector(d, 170); s.target.updateMatrixWorld(); s.updateMatrixWorld();
      gl.shadowMap.needsUpdate = true;
    }
    const u = this.last.uniforms;
    g.begin();
    gl.setRenderTarget(this.main); gl.clear(true, true, false); gl.render(this.scene, this.camera);
     u.px.value.set(1 / this.size.x, 1 / this.size.y);
    if (!(this.look.night > .5)) {
      const M = this.meter.uniforms, [a, b] = this.eyes; M.t.value = this.main.texture; M.old.value = a.texture; M.area.value.copy(u.area.value); M.dt.value = this.eyeNew ? 1 : Math.min(dt, .1); this.eyeNew = false; this.draw(this.meter, b); this.eyes = [b, a];
    }
    u.eye.value = this.eyes[0].texture; u.key.value = key;
    if (this.bloomOn) {
      this.bright.uniforms.t.value = this.main.texture; this.bright.uniforms.px.value.copy(u.px.value); this.bright.uniforms.area.value.copy(u.area.value); this.draw(this.bright, this.small[0][0]);
      for (let i = 0; i < 3; i++) {
        const [a, b] = this.small[i], B = this.blur.uniforms;
        if (i) { B.t.value = this.small[i - 1][0].texture; B.d.value.set(0, 0); this.draw(this.blur, a); }
        B.t.value = a.texture; B.d.value.set(1 / a.width, 0); this.draw(this.blur, b); B.t.value = b.texture; B.d.value.set(0, 1 / a.height); this.draw(this.blur, a);
      }
    }
    u.bloom.value = this.bloomOn ? this.look.bloom : 0; u.speed.value = this.blurAmount * this.blurMax; u.sharp.value = this.want[0] < 99 ? .30 : .10; u.fade.value = this.fade; u.frame.value = this.frame % 61;
    this.draw(this.last, null); g.end();
  }
  get calls() { return this.gl.info.render.calls; }
  get triangles() { return this.gl.info.render.triangles; }
}

// Watches for late pictures. The goal is 60 a second on every screen. The size of the picture is never touched while you drive.
// If too many pictures come late, far-away detail is thinned one step at a time (you hardly see it at speed), and what was learned is kept.
export class Guard {
  constructor(gl) {
    this.gl = gl.getContext(); this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.queue = []; this.free = []; this.top = LITE ? 2 : 3; this.cut = Math.max(0, Math.min(this.top, (save.gfx.detail || 0) - 1)); this.changed = true; this.ms = 0; this.reset();
  }
  reset() { this.n = this.late = this.bad = this.sum = 0; }
  begin() { if (!this.ext || !save.tips && LITE || this.active || this.queue.length > 5) return; const q = this.free.pop() || this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.active = q; }
  end() { if (!this.active) return; this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.queue.push(this.active); this.active = null; }
  // dt: ms between two pictures; driving: only a real drive counts
  tick(dt, driving) {
    while (this.queue.length && this.gl.getQueryParameter(this.queue[0], this.gl.QUERY_RESULT_AVAILABLE)) { const q = this.queue.shift(); if (!this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)) { const ms = this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) / 1e6; this.ms = this.ms ? this.ms + (ms - this.ms) * .1 : ms; } this.free.push(q); }
    if (!driving || dt > 250) { this.reset(); return; }
    this.sum += dt; if (dt > 21) this.late++; if (++this.n < 120) return;
    const slow = this.late > 18 || this.sum / this.n > 18.5; this.bad = slow ? this.bad + 1 : 0; this.n = this.late = this.sum = 0;
    if (this.bad < 2) return; this.bad = 0;
    if (this.cut < this.top) { this.cut++; this.changed = true; save.gfx.detail = this.cut + 1; store(); }
    else if (LITE) { if (save.gfx.size < SIZES.length - 1 && !this.told) { this.told = true; save.gfx.size++; store(); } }          // counts from the next visit to the garage
    else if (!save.gfx.slow) { save.gfx.slow = true; store(); }                                                                       // the next visit starts with the light picture
  }
}
