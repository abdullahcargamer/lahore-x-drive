// Draws the picture: the scene goes to a high-range picture first, then one last pass adds glow, speed blur, tone and sharpness.
// The frame-rate guard lives here too: it measures the graphics chip and lowers sharpness (then extras) before a frame is ever late.
import { Color, DepthTexture, DirectionalLight, HalfFloatType, LinearFilter, Mesh, NoToneMapping, OrthographicCamera, PCFShadowMap, PerspectiveCamera, PlaneGeometry, RGBAFormat, RGBFormat, Scene, ShaderMaterial, UnsignedInt101111Type, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget } from 'three';
import { U, TIMES, setTime } from './look.js';

export const PRESETS = [                       // sharpness %, shadows, shadow reach, reflections, far trees, effects, motion blur
  [70, 1, 0, 1, 1, 1, 1], [85, 2, 1, 2, 2, 2, 2], [100, 3, 2, 3, 3, 3, 3]];
const quad = new PlaneGeometry(2, 2), flatCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (uniforms, fragmentShader) => new ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });

export class Picture {
  constructor(canvas) {
    const gl = this.gl = new WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    gl.toneMapping = NoToneMapping; gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap; gl.shadowMap.autoUpdate = false; gl.info.autoReset = false; gl.autoClear = false;
    this.scene = new Scene(); this.scene.matrixWorldAutoUpdate = true;
    this.camera = new PerspectiveCamera(72, 1, .12, 1600);
    this.sun = new DirectionalLight(0xffffff, 1); this.sun.castShadow = true; this.scene.add(this.sun, this.sun.target);
    this.flat = new Mesh(quad); this.flat.frustumCulled = false; this.flatScene = new Scene(); this.flatScene.add(this.flat);
    this.scale = 1; this.want = [100, 3, 2, 3, 3, 3, 3]; this.time = 0; this.flash = 0; this.blurAmount = 0; this.focus = new Vector2(.5, .5); this.fade = 0;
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
    const size = [0, 1024, 1536, 2048][shadow], on = size > 0 && this.look.night < .5;
    this.reach = [30, 45, 60][reach] * (cut > 1 ? .7 : 1);
    if (this.sun.castShadow !== on) this.sun.castShadow = on;
    if (on && this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    const s = this.sun.shadow; s.bias = -.0006; s.normalBias = .035; s.radius = shadow > 1 ? 1.6 : 1; const c = s.camera, r = this.reach; c.left = -r * .62; c.right = r * .62; c.top = r * .62; c.bottom = -r * .62; c.near = 1; c.far = 340; c.updateProjectionMatrix();
    U.uReflect.value = [0, .55, .85, 1][refl]; this.bloomOn = fx > 0; this.last.uniforms.steps.value = cut > 1 ? 0 : [0, 3, 5, 8][mb]; this.blurMax = [0, .035, .055, .075][mb];
  }

  resize(w, h) {
    this.cssW = w; this.cssH = h; const dpr = Math.min(devicePixelRatio || 1, 2) * [1, 1, 1, 1, .82, .66][this.guard.cut], W = Math.max(2, Math.round(w * dpr)), H = Math.max(2, Math.round(h * dpr));
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const samples = this.want[5] === 0 || this.guard.cut > 1 ? 0 : this.want[5] === 1 || this.guard.cut > 0 ? 2 : 4, tag = `${W}x${H}x${samples}`; if (tag === this.built) return; this.built = tag;
    this.gl.setPixelRatio(1); this.gl.setSize(W, H, false); this.size.set(W, H);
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
    // The shadow map follows the car in steps of whole shadow dots, so edges do not crawl.
    if (this.sun.castShadow && focusOn) {
      const s = this.sun, d = U.uSunDir.value, r = this.reach * 1.24 / s.shadow.mapSize.x, ahead = this.reach * .30, f = this.v ||= new Vector3(); this.camera.getWorldDirection(f); f.y = 0; f.normalize();
      const t = s.target.position.copy(focusOn).addScaledVector(f, ahead), q = (a, b) => Math.round(a / b) * b, k = r * 8; t.set(q(t.x, k), q(t.y, k), q(t.z, k)); s.position.copy(t).addScaledVector(d, 170); s.target.updateMatrixWorld(); s.updateMatrixWorld();
      gl.shadowMap.needsUpdate = true;
    }
    const k = this.want[0] / 100 * g.scale, w = Math.max(2, Math.round(this.size.x * k)), h = Math.max(2, Math.round(this.size.y * k)), u = this.last.uniforms;
    this.used.set(w, h); this.main.viewport.set(0, 0, w, h); this.main.scissor.set(0, 0, w, h); this.main.scissorTest = true;
    g.begin();
    gl.setRenderTarget(this.main); gl.clear(true, true, false); gl.render(this.scene, this.camera);
    u.area.value.set(w / this.size.x, h / this.size.y); u.px.value.set(1 / this.size.x, 1 / this.size.y);
    if (!(this.look.night > .5)) {
      const M = this.meter.uniforms, [a, b] = this.eyes; M.t.value = this.main.texture; M.old.value = a.texture; M.area.value.copy(u.area.value); M.dt.value = this.eyeNew ? 1 : Math.min(dt, .1); this.eyeNew = false; this.draw(this.meter, b); this.eyes = [b, a];
    }
    u.eye.value = this.eyes[0].texture; u.key.value = (this.eyeKey ?? -2.95) + .32 * Math.max(0, -this.camera.getWorldDirection(this.see ||= new Vector3()).dot(U.uSunDir.value));      // with the sun behind you the street is bright
    if (this.bloomOn) {
      this.bright.uniforms.t.value = this.main.texture; this.bright.uniforms.px.value.copy(u.px.value); this.bright.uniforms.area.value.copy(u.area.value); this.draw(this.bright, this.small[0][0]);
      for (let i = 0; i < 3; i++) {
        const [a, b] = this.small[i], B = this.blur.uniforms;
        if (i) { B.t.value = this.small[i - 1][0].texture; B.d.value.set(0, 0); this.draw(this.blur, a); }
        B.t.value = a.texture; B.d.value.set(1 / a.width, 0); this.draw(this.blur, b); B.t.value = b.texture; B.d.value.set(0, 1 / a.height); this.draw(this.blur, a);
      }
    }
    u.bloom.value = this.bloomOn ? this.look.bloom : 0; u.speed.value = this.blurAmount * this.blurMax; u.sharp.value = k < .99 ? .30 : .10; u.fade.value = this.fade; u.frame.value = this.frame % 61;
    this.draw(this.last, null); g.end();
  }
  get calls() { return this.gl.info.render.calls; }
  get triangles() { return this.gl.info.render.triangles; }
}

// Keeps the frame rate. The screen shows a new picture every `beat` ms; a picture that takes longer is a visible stutter.
// So the guard aims well below the beat, reacts to the first slow pictures at once, and gives quality back slowly.
export class Guard {
  constructor(gl) {
    this.gl = gl.getContext(); this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.queue = []; this.free = []; this.on = true; this.beat = 1000 / 60; this.beats = []; this.tight = 1; this.roof = 1; this.clean = 0; this.reset();
    // A real graphics card keeps the full picture. Cutting shadows and detail while driving costs it more time than it wins, and a chip
    // with less to do slows its own clock, which looked like more load and brought the next cut. Only a card that is truly too slow gives this up.
    const e = this.gl.getExtension('WEBGL_debug_renderer_info'); this.strong = /NVIDIA|GeForce|RTX|Radeon (RX|Pro)|Intel.*Arc|Apple M/i.test(e ? this.gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''); this.over = 0;
    this.mains = true; navigator.getBattery?.().then(b => { const f = () => { this.mains = b.charging; this.over = 0; if (b.charging) { this.scale = 1; if (this.strong && this.cut) { this.cut = this.base = 0; this.changed = true; } } }; f(); b.onchargingchange = f; }).catch(() => {});
  }
  reset() { this.scale = 1; this.cut = 0; this.ms = 0; this.late = 0; this.calm = 0; this.wait = 40; this.changed = true; this.hist = []; }
  begin() { if (!this.ext || this.active || this.queue.length > 5) return; const q = this.free.pop() || this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.active = q; }
  end() { if (!this.active || this.active === 1) return; this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.queue.push(this.active); this.active = null; }
  // The smallest picture allowed: half the screen each way. Smaller than that looks broken, whatever the speed.
  get floor() { return [.5, .5, .5, .5, .61, .76][this.cut]; }
  get target() { return Math.min(Math.max(this.beat, 1000 / 165), 9.4); }        // at least 106 a second wherever the screen can show it
  // dt: ms between two pictures; cpu: ms our own code took
  tick(dt, cpu) {
    if (dt > 2 && dt < 60) { this.beats.push(dt); if (this.beats.length > 90) { const s = this.beats.slice().sort((a, b) => a - b); const b = s[Math.floor(s.length * .15)]; this.beat = [1000 / 240, 1000 / 165, 1000 / 144, 1000 / 120, 1000 / 100, 1000 / 90, 1000 / 75, 1000 / 60].reduce((p, c) => Math.abs(c - b) < Math.abs(p - b) ? c : p); this.beats.length = 0; } }
    while (this.queue.length && this.gl.getQueryParameter(this.queue[0], this.gl.QUERY_RESULT_AVAILABLE)) { const q = this.queue.shift(); if (!this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)) { const ms = this.gl.getQueryParameter(q, this.gl.QUERY_RESULT) / 1e6; this.ms = this.ms ? this.ms + (ms - this.ms) * (ms > this.ms ? .35 : .08) : ms; } this.free.push(q); }
    this.cpu = (this.cpu || 0) + (cpu - (this.cpu || 0)) * .1;
    if (!this.on || dt > 250) return;
    // Learns from every slow picture: how much of the time between two pictures this chip may really use. It stays under the level that
    // was too much, and only tries a little more again after a long clean stretch.
    if (dt > this.beat * 1.45 && dt > 9.9 && dt < 60 && cpu < this.beat * .7 && this.ms > this.beat * .45 && !(this.hush > 0)) {
      this.clean = 0; if ((this.slow = (this.slow || 0) + 1) > 1) { this.slow = 0; this.hush = 50; this.roof = Math.max(.6, Math.min(this.roof, this.tight)); this.tight = Math.max(.6, this.tight - .03); this.late = Math.max(this.late, 4); }
    } else if (this.hush = Math.max(0, (this.hush || 0) - 1), ++this.clean % 240 === 0) { this.slow = 0; if (this.clean > 7200) this.roof = Math.min(1, this.roof + .02); this.tight = Math.min(this.roof * .97 + (this.roof > .99 ? .03 : 0), this.tight + .004); }
    if (this.strong) {
      // With the charger in: the full picture, always (measured: a smaller one is not faster). Two small savings only, for a card on battery power: a slightly smaller picture (never under 72 %), and once, smoother edges with two samples in place of four.
      if (this.mains) { this.over = this.ms > 22 && dt > 20 ? this.over + 1 : Math.max(0, this.over - 1); if (this.over > 600) this.strong = false; return; }
      const slow = this.ms > 8.2 && dt > 9.9, least = this.cut ? .72 : .85; this.late = slow ? this.late + 1 : Math.max(0, this.late - .1); this.calm = this.ms < 5.8 ? this.calm + 1 : 0;
      if (this.late > 8) {
        this.late = 0; this.calm = -300;
        if (this.scale > least) this.scale = Math.max(least, this.scale - .05); else if (!this.cut) { this.cut = this.base = 1; this.changed = true; } else if (this.ms > 15 && ++this.over > 40) this.strong = false;
      } else if (this.calm > 300 && this.scale < 1) { this.scale = Math.min(1, this.scale + .05); this.calm = 0; }
      return;
    }
    if (this.wait > 0) { this.wait--; return; }
    // Without the timer the only sign is a late picture; with it the guard acts before one is late.
    const goal = (this.goal || Math.min(this.beat, this.target) * .72) * 1.08 * this.tight, busy = !this.ms || this.ms > dt * .5, load = this.ext && this.ms ? (busy ? this.ms / goal : Math.min(.9, this.ms / goal)) : dt > Math.max(this.beat, this.target) * 1.35 ? 1.25 : .9;
    this.late = load > 1 ? this.late + 1 : Math.max(0, this.late - 2); this.calm = load < (this.scale < .98 ? .84 : .72) ? this.calm + 1 : 0;
    if (this.late > (load > 1.4 ? 2 : 6)) {
      const f = Math.max(.72, Math.min(.95, Math.sqrt(1 / load)));
      if (this.scale > this.floor) this.scale = Math.max(this.floor, this.scale * f); else if (this.cut < 5) { this.cut++; this.scale = Math.max(this.floor, Math.min(.7, this.scale * 1.12)); this.changed = true; }
      this.late = 0; this.wait = 10; this.calm = -240;
    } else if (this.calm > 90 && (this.scale < 1 || this.cut > (this.base || 0))) {
      if (this.scale < .98) this.scale = Math.min(1, this.scale * 1.04); else if (this.cut > (this.base || 0)) { this.cut--; this.changed = true; this.calm = -600; }
      this.wait = 8; this.calm = Math.min(this.calm, 60);
    }
  }
}
