/* Balloon Kart — sparks, bursts, shockwaves, energy bubbles, and the glow over the whole picture. */
(function () {
  'use strict';
  const K = window.Kit3D, { THREE, tint } = K, B = window.BalloonModels;
  const rand = (a, b) => a + Math.random() * (b - a);

  /** Glowing dots, drawn in one go; they face every pane's camera by themselves. */
  class Sparks {
    constructor(scene, max = 1800) {
      this.max = max; this.i = 0; this.live = new Float32Array(max); this.span = new Float32Array(max);
      this.v = new Float32Array(max * 3); this.drag = new Float32Array(max); this.fall = new Float32Array(max); this.big = new Float32Array(max); this.base = new Float32Array(max * 3);
      const g = this.geo = new THREE.BufferGeometry();
      for (const [name, n] of [['position', 3], ['tone', 3], ['size', 1]]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage));
      this.mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { zoom: { value: 400 } },
        vertexShader: 'attribute vec3 tone; attribute float size; uniform float zoom; varying vec3 c; void main(){ c = tone; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = min(size * zoom / max(0.1, -p.z), 220.0); }',
        fragmentShader: 'varying vec3 c; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, r); gl_FragColor = vec4(c * a * a, 1.0); }',
      });
      const m = new THREE.Points(g, this.mat); m.frustumCulled = false; scene.add(m);
    }
    /** o: { color, power, size, life, drag, fall } */
    add(x, y, z, vx, vy, vz, o) {
      const i = this.i = (this.i + 1) % this.max, p = this.geo.attributes.position.array, c = Sparks.c.set(o.color), k = o.power || 2;
      p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z; this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
      this.base[i * 3] = c.r * k; this.base[i * 3 + 1] = c.g * k; this.base[i * 3 + 2] = c.b * k;
      this.live[i] = this.span[i] = o.life || 0.6; this.big[i] = o.size || 0.3; this.drag[i] = o.drag === undefined ? 2 : o.drag; this.fall[i] = o.fall || 0;
    }
    burst(x, y, z, n, speed, o) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, u = rand(-1, 1), r = Math.sqrt(1 - u * u), s = speed * rand(0.35, 1);
        this.add(x, y, z, Math.cos(a) * r * s, u * s + (o.up || 0), Math.sin(a) * r * s, { ...o, life: (o.life || 0.6) * rand(0.6, 1.2), size: (o.size || 0.3) * rand(0.6, 1.3) });
      }
    }
    step(dt) {
      const p = this.geo.attributes.position.array, c = this.geo.attributes.tone.array, s = this.geo.attributes.size.array;
      for (let i = 0; i < this.max; i++) {
        if (this.live[i] <= 0) { s[i] = 0; continue; }
        this.live[i] -= dt; const k = Math.max(0, this.live[i] / this.span[i]), d = Math.exp(-this.drag[i] * dt);
        for (let j = 0; j < 3; j++) { const q = i * 3 + j; this.v[q] *= d; p[q] += this.v[q] * dt; c[q] = this.base[q] * k; }
        this.v[i * 3 + 1] -= this.fall[i] * dt; s[i] = this.big[i] * (0.4 + 0.6 * k);
      }
      for (const n of ['position', 'tone', 'size']) this.geo.attributes[n].needsUpdate = true;
    }
  }
  Sparks.c = new THREE.Color();

  /** Scraps of burst balloon, tumbling to the floor. */
  class Scraps {
    constructor(scene) {
      const patch = new THREE.SphereGeometry(0.34, 5, 4, 0, 1.25, 0.8, 1.1).translate(-0.2, -0.05, -0.2);
      this.list = []; this.copies = new K.Copies(scene, tint(patch, 0xffffff), new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.25, clearcoat: 1, emissive: 0xffffff, emissiveIntensity: 0.05 }), 260, { colors: true, cast: true });
    }
    burst(x, y, z, color, n, power = 1) {
      const c = new THREE.Color(color), light = c.clone().lerp(new THREE.Color(0xffffff), 0.35);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, s = rand(2.5, 8.5) * power;
        this.list.push({ x, y, z, vx: Math.cos(a) * s, vy: rand(1, 9) * power, vz: Math.sin(a) * s, r: [rand(0, 6), rand(0, 6), rand(0, 6)], w: [rand(-14, 14), rand(-14, 14), rand(-14, 14)], s: rand(0.6, 1.35), t: rand(1.1, 1.9), c: i % 3 ? c : light });
      }
      if (this.list.length > 260) this.list.splice(0, this.list.length - 260);
    }
    step(dt, floor) {
      this.copies.begin();
      this.list = this.list.filter((p) => {
        p.t -= dt; if (p.t <= 0) return false;
        p.vy -= 15 * dt; const d = Math.exp(-1.5 * dt); p.vx *= d; p.vz *= d; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const y = floor(p.x, p.z) + 0.08; if (p.y < y) { p.y = y; p.vy *= -0.3; p.vx *= 0.7; p.vz *= 0.7; p.w = p.w.map((w) => w * 0.6); }
        for (let i = 0; i < 3; i++) p.r[i] += p.w[i] * dt;
        const s = p.s * Math.min(1, p.t * 3); this.copies.add(p.x, p.y, p.z, s, s, s, p.r[1], p.c, p.r[0], p.r[2]); return true;
      });
      this.copies.end();
    }
  }

  /** Shells and rings that swell and fade. */
  class Waves {
    constructor(scene) {
      this.scene = scene; this.list = [];
      this.shell = new THREE.SphereGeometry(1, 28, 18); this.ring = new THREE.RingGeometry(0.82, 1, 56).rotateX(-Math.PI / 2);
    }
    add(kind, x, y, z, color, size, life, power = 1.6) {
      const mat = kind === 'shell' ? field(color, 1) : new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(this[kind], mat); m.position.set(x, y, z); m.scale.setScalar(0.01); this.scene.add(m); this.list.push({ m, t: 0, life, size, kind, power });
    }
    step(dt) {
      this.list = this.list.filter((w) => {
        w.t += dt; const k = w.t / w.life;
        if (k >= 1) { w.m.removeFromParent(); w.m.material.dispose(); return false; }
        w.m.scale.setScalar(w.size * (1 - Math.pow(1 - k, 3))); const f = 1 - k;
        if (w.kind === 'shell') w.m.material.uniforms.power.value = w.power * f * f; else w.m.material.opacity = f; return true;
      });
    }
    clear() { this.list.forEach((w) => { w.m.removeFromParent(); w.m.material.dispose(); }); this.list = []; }
  }

  /** An energy bubble: bright at the rim, hexagons across the front. */
  function field(color, power) {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { c: { value: new THREE.Color(color) }, t: { value: 0 }, power: { value: power } },
      vertexShader: 'varying vec3 n, v, o; void main(){ o = position; vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalize(normalMatrix * normal); v = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader: `varying vec3 n, v, o; uniform vec3 c; uniform float t, power;
        float hex(vec2 p){ p.x *= 1.1547; p.y += mod(floor(p.x), 2.0) * 0.5; p = abs(mod(p, 1.0) - 0.5); return abs(max(p.x * 1.5 + p.y, p.y * 2.0) - 1.0); }
        void main(){ float f = pow(1.0 - abs(dot(normalize(n), normalize(v))), 2.4); vec3 q = normalize(o);
          float h = smoothstep(0.1, 0.0, hex(vec2(atan(q.x, q.z) * 3.2, q.y * 4.2 + t * 0.35)));
          float band = 0.5 + 0.5 * sin(q.y * 9.0 - t * 7.0);
          gl_FragColor = vec4(c * power * (f * 1.7 + h * (0.16 + 0.3 * band) + 0.035), 1.0); }`,
    });
  }

  /** Renders to a deep-color picture first, then adds a soft bloom and grades it for the screen. */
  class Glow {
    constructor(gl) {
      this.gl = gl; this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.scene = new THREE.Scene(); this.steps = [];
      this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad);
      const pass = (frag, uniforms, o) => new THREE.ShaderMaterial({ uniforms: { map: { value: null }, px: { value: new THREE.Vector2() }, ...uniforms }, depthTest: false, depthWrite: false, ...o, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'varying vec2 u; uniform sampler2D map; uniform vec2 px;\n' + frag });
      this.down = pass(`uniform float cut; vec3 s(vec2 o){ vec3 c = min(texture2D(map, u + o * px).rgb, vec3(8.0)); float l = max(c.r, max(c.g, c.b)); return cut > 0.0 ? c * smoothstep(cut, cut + 0.7, l) : c; }
        void main(){ gl_FragColor = vec4((s(vec2(0.0)) * 4.0 + s(vec2(1.0)) + s(vec2(-1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0))) / 8.0, 1.0); }`, { cut: { value: 0 } });
      this.up = pass(`vec3 s(float x, float y){ return texture2D(map, u + vec2(x, y) * px).rgb; }
        void main(){ gl_FragColor = vec4((s(-2.0, 0.0) + s(2.0, 0.0) + s(0.0, 2.0) + s(0.0, -2.0) + 2.0 * (s(-1.0, 1.0) + s(1.0, 1.0) + s(1.0, -1.0) + s(-1.0, -1.0))) / 12.0, 1.0); }`, {}, { blending: THREE.AdditiveBlending, transparent: true });
      this.show = pass(`uniform sampler2D glow; vec3 film(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
        void main(){ vec3 c = texture2D(map, u).rgb + texture2D(glow, u).rgb * 0.27; c = film(c * 0.92); c = pow(c, vec3(1.0 / 2.2)); gl_FragColor = vec4(mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.1), 1.0); }`, { glow: { value: null } });
    }
    size(w, h) {
      if (this.main) { this.main.dispose(); this.steps.forEach((s) => s.dispose()); }
      this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
      this.steps = [2, 4, 8, 16, 32].map((d) => new THREE.WebGLRenderTarget(Math.max(2, w / d | 0), Math.max(2, h / d | 0), { type: THREE.HalfFloatType, depthBuffer: false }));
    }
    draw(mat, from, to) {
      mat.uniforms.map.value = from.texture; mat.uniforms.px.value.set(1 / from.width, 1 / from.height); this.quad.material = mat;
      this.gl.setRenderTarget(to); this.gl.render(this.scene, this.cam);
    }
    finish() {
      const gl = this.gl, auto = gl.autoClear; gl.autoClear = false; gl.shadowMap.needsUpdate = false;
      let from = this.main; this.main.scissorTest = false;
      this.steps.forEach((s, i) => { this.down.uniforms.cut.value = i ? 0 : 0.95; this.draw(this.down, from, s); from = s; });
      for (let i = this.steps.length - 1; i > 0; i--) this.draw(this.up, this.steps[i], this.steps[i - 1]);
      this.show.uniforms.glow.value = this.steps[0].texture; this.draw(this.show, this.main, null); gl.autoClear = auto;
    }
  }

  /** Burning ground: churning flame with a bright edge where it starts to hurt. */
  function fire(reach) {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, power: { value: 1 }, reach: { value: reach } },
      vertexShader: 'varying vec2 q; uniform float reach; void main(){ q = position.xz / reach; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 q; uniform float t, power;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.55); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + 1.0), f.x), f.y); }
        void main(){ float r = length(q); if (r > 1.0) discard; vec2 p = q * 4.5;
          float f = n(p + vec2(0.0, t * 1.6)) * 0.6 + n(p * 2.3 - vec2(t * 2.1, 0.0)) * 0.4; f = smoothstep(0.34, 0.8, f);
          float edge = smoothstep(0.9, 0.955, r) * smoothstep(1.0, 0.975, r);
          vec3 c = mix(vec3(0.34, 0.025, 0.01), vec3(1.5, 0.33, 0.03), f) * (0.45 + f * 0.75) + vec3(2.4, 0.42, 0.05) * edge;
          gl_FragColor = vec4(c * power, 1.0); }`,
    });
  }

  window.BalloonFX = { fire, Sparks, Scraps, Waves, Glow, field, rand };
})();
