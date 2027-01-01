/* Balloon Kart — draws the match: one chase camera per person, sharing one canvas. */
(function () {
  'use strict';
  const K = window.Kit3D, { THREE } = K, A = window.BalloonArena, B = window.BalloonModels, F = window.BalloonFX;
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), mix = (a, b, k) => a + (b - a) * k, ease = (rate, dt) => 1 - Math.exp(-rate * dt);
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DELAY = 65;                                    // play a moment behind the server, so there's always a next frame to head for

  function layout(count) {
    if (count === 1) return [[0, 0, 1, 1]];
    if (count === 2) return [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]];
    return [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]];
  }

  /** Turns the server's snapshots into smooth motion at whatever rate the screen refreshes. */
  class Timeline {
    constructor() { this.list = []; this.off = null; }
    push(s, at) {
      const off = at - s.t;
      this.off = this.off === null || Math.abs(off - this.off) > 1000 ? off : Math.min(off, this.off + 0.15);
      if (this.list.length && s.t <= this.list[this.list.length - 1].t) return;
      this.list.push(s); if (this.list.length > 30) this.list.shift();
    }
    /** The server moment being shown right now. */
    time(now) { return now - this.off - DELAY; }
    at(now) {
      const L = this.list, t = this.time(now);
      let i = L.length - 1; while (i > 0 && L[i - 1].t >= t) i--;
      const b = L[i], a = L[Math.max(0, i - 1)];
      if (b.phase === 'FINAL' && t > b.t) {
        // The server has stopped; let everyone roll to a halt.
        const roll = (1 - Math.exp(-(t - b.t) / 550)) * 0.55;
        return { ...b, shots: [], karts: b.karts.map((q) => { const p = { x: q.x + Math.sin(q.a) * q.speed * roll, z: q.z + Math.cos(q.a) * q.speed * roll }; A.contain(p, 1.15); const y = A.height(p.x, p.z); return { ...q, ...p, y: Math.max(y, q.y - (t - b.t) / 1000 * 8), speed: q.speed * (1 - roll / 0.55), spin: 0, brake: true }; }) };
      }
      if (a === b || a.karts.length !== b.karts.length) return b;
      const k = clamp((t - a.t) / Math.max(1, b.t - a.t), 0, 1.8), old = new Map(a.shots.map((s) => [s.id, s]));
      const glide = (p, q) => ({ ...q, x: mix(p.x, q.x, k), y: mix(p.y, q.y, k), z: mix(p.z, q.z, k) });
      return {
        ...b,
        karts: b.karts.map((q, n) => { const p = a.karts[n]; return { ...glide(p, q), a: p.a + wrap(q.a - p.a) * k, spin: p.spin && q.spin ? mix(p.spin, q.spin, k) : q.spin }; }),
        shots: b.shots.map((q) => (old.has(q.id) ? glide(old.get(q.id), q) : q)),
      };
    }
  }

  function nameTag(name, color) {
    const probe = document.createElement('canvas').getContext('2d'), font = '800 52px system-ui, "Segoe UI", Arial, sans-serif'; probe.font = font;
    const w = Math.ceil(probe.measureText(name).width) + 64, h = 84;
    const tex = K.canvasTex(w, h, (c) => {
      c.fillStyle = 'rgba(10,6,30,.72)'; c.beginPath(); c.roundRect ? c.roundRect(3, 3, w - 6, h - 6, 24) : c.rect(3, 3, w - 6, h - 6); c.fill();
      c.strokeStyle = color; c.lineWidth = 5; c.stroke(); c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.fillText(name, w / 2, h / 2 + 3);
    });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthWrite: false, fog: false })), k = 0.052;
    s.scale.set(k * w / h, k, 1); s.center.set(0.5, 0); s.renderOrder = 5; return s;
  }

  /** The lock-on reticle: open brackets while someone's near your line, closing on them once the shot is good. */
  function reticle(on) {
    const tex = K.canvasTex(256, 256, (c) => {
      c.translate(128, 128); c.lineCap = 'round'; c.lineJoin = 'round';
      const draw = (w, color) => { c.strokeStyle = color; c.lineWidth = w; for (let i = 0; i < 4; i++) { c.rotate(Math.PI / 2); c.beginPath(); const o = on ? 82 : 104, l = on ? 40 : 26; c.moveTo(o, o - l); c.lineTo(o, o); c.lineTo(o - l, o); c.stroke(); } if (on) { c.beginPath(); c.arc(0, 0, 50, 0, 7); c.stroke(); } };
      draw(on ? 26 : 18, 'rgba(8,4,26,.75)'); draw(on ? 14 : 8, '#fff');
    });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false })); s.renderOrder = 6; s.visible = false; return s;
  }

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
      gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap; gl.shadowMap.autoUpdate = false; gl.info.autoReset = false;
      this.scene = new THREE.Scene(); this.scene.environment = window.Models3D.studio(gl); this.scene.environmentIntensity = 0.42;
      this.animate = window.BalloonScenery.build(this.scene);
      this.glow = new F.Glow(gl); this.live = new THREE.Group(); this.scene.add(this.live);
      this.sparks = new F.Sparks(this.scene); this.scraps = new F.Scraps(this.scene); this.waves = new F.Waves(this.scene);
      this.flashes = [0, 1].map(() => { const l = new THREE.PointLight(0xffffff, 0, 26, 1.6); this.scene.add(l); return l; });
      this.quality = Math.min(window.devicePixelRatio || 1, 1.5); this.slow = 0;
    }

    start(state) {
      K.wipe(this.live); this.waves.clear(); this.scraps.list = []; this.sparks.live.fill(0);
      this.line = new Timeline(); this.t = 0; this.shots = new Map(); this.killer = new Map();
      const humans = state.karts.filter((k) => !k.cpu);
      this.karts = new Map(state.karts.map((k) => {
        const g = B.kart(k, state.max), tag = nameTag(k.name, k.color), seat = humans.findIndex((h) => h.id === k.id);
        const pool = K.glow(k.color, 1); pool.material.dispose();
        const under = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 5.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: pool.material.map, color: new THREE.Color(k.color).multiplyScalar(0.85), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); under.position.y = 0.07; g.add(under);
        const flames = B.mesh(K.merge([-1, 1].map((s) => K.tint(new THREE.ConeGeometry(0.15, 1, 12).rotateX(-Math.PI / 2).translate(s * 0.36, 0.76, -2.05), 0xffa21f))), B.neon(3, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), g, false); flames.visible = false;
        const items = {}; for (const type of Object.keys(B.COLORS)) { const m = B.weapon(type); m.visible = false; m.scale.setScalar(0.62); g.userData.hand.add(m); items[type] = m; }
        if (seat >= 0) tag.layers.set(seat + 1); this.live.add(g, tag);
        return [k.id, { g, tag, flames, spike: 0, under, items, seat, left: k.balloons, drawn: k, roll: 0, pitch: 0, wheel: 0, turn: 0, speed: 0, gone: !k.balloons, squash: 0 }];
      }));
      this.boxes = A.BOXES.map(([x, z]) => { const g = B.itemBox(); g.position.set(x, A.height(x, z), z); g.userData.show = 1; this.live.add(g); return g; });
      const rects = layout(humans.length);
      this.views = humans.map((k, i) => {
        const camera = new THREE.PerspectiveCamera(58, 1, 0.15, 420); camera.layers.enable(0);
        humans.forEach((_, j) => { if (j !== i) camera.layers.enable(j + 1); });
        const marks = [reticle(false), reticle(true)]; camera.layers.enable(11 + i); marks.forEach((m) => { m.layers.set(11 + i); this.live.add(m); });
        return { id: k.id, rect: rects[i], camera, marks, lock: 0, shake: 0, kick: 0, watch: null, yaw: k.a, y: k.y, pos: null, fov: 58, outFor: 0 };
      });
      this.intro = state.phase === 'COUNTDOWN' && !calm ? 1 : 0;
      this.settle(state);
      this.push(state);
    }
    push(state) { this.line.push(state, performance.now()); }
    /** Catch up without the fireworks, after the page was in the background. */
    settle(state) {
      for (const q of state.karts) { const k = this.karts.get(q.id); k.left = q.balloons; k.gone = !q.balloons; k.g.visible = k.tag.visible = !k.gone; k.g.userData.balloons.forEach((b, i) => { b.visible = i < k.left; }); }
    }

    /** What happened since the last frame, so it can be seen as well as counted. */
    cue(e) {
      const k = this.karts && this.karts.get(e.id), at = k && k.g.position, S = this.sparks;
      const shake = (id, n) => { const v = this.views.find((w) => w.id === id); if (v && !calm) v.shake = Math.max(v.shake, n); };
      if (e.type === 'pop') {
        const list = k.g.userData.balloons, color = k.drawn.color, p = new THREE.Vector3();
        for (let i = k.left - 1; i >= e.left; i--) {
          const b = list[i]; if (!b) continue;
          b.userData.top.getWorldPosition(p); b.visible = false;
          this.scraps.burst(p.x, p.y, p.z, color, 26); S.burst(p.x, p.y, p.z, 46, 13, { color, power: 3.2, size: 0.42, life: 0.65, drag: 3.2, fall: 3 });
          S.burst(p.x, p.y, p.z, 12, 6, { color: 0xffffff, power: 4, size: 0.6, life: 0.28, drag: 3 });
          S.add(p.x, p.y, p.z, 0, 0, 0, { color: 0xffffff, power: 3, size: 3.6, life: 0.17 }); this.waves.add('shell', p.x, p.y, p.z, color, 2.7, 0.42, 1.7);
        }
        k.left = e.left; k.squash = 1; this.flash(p, color, 90); shake(e.id, 1);
        if (e.by && this.killer) this.killer.set(e.id, e.by);
        if (e.out) {
          k.gone = true; k.g.visible = false; k.tag.visible = false;
          this.scraps.burst(at.x, at.y + 0.8, at.z, color, 40, 1.4); S.burst(at.x, at.y + 0.8, at.z, 130, 22, { color, power: 3, size: 0.6, life: 1.1, drag: 2.2, fall: 6, up: 4 });
          S.burst(at.x, at.y + 0.8, at.z, 50, 11, { color: 0xffb03a, power: 3.5, size: 1, life: 0.7, drag: 2.6 });
          this.waves.add('ring', at.x, A.height(at.x, at.z) + 0.15, at.z, color, 9, 0.75, 2); this.waves.add('shell', at.x, at.y + 0.8, at.z, 0xffffff, 5, 0.5, 1.4); shake(e.id, 1.5);
        }
      } else if (e.type === 'erupt') {
        this.waves.add('shell', e.x, e.y + 0.6, e.z, 0xff6a1f, F.rand(2.2, 3.4), 0.34, 1.9); this.flash(e, 0xff7a2a, 45);
        S.burst(e.x, e.y + 0.5, e.z, 26, 9, { color: 0xff7a1f, power: 3, size: 0.65, life: 0.5, drag: 2.6, fall: 4, up: 6 }); S.burst(e.x, e.y + 0.6, e.z, 8, 4, { color: 0xffe2a8, power: 3.4, size: 1.1, life: 0.28, drag: 3, up: 3 });
        this.views.forEach((v) => { const o = this.karts.get(v.id).g.position, d = Math.hypot(o.x - e.x, o.z - e.z); if (d < 14) shake(v.id, 0.35 * (1 - d / 14)); });
      } else if (e.type === 'boom') {
        this.waves.add('ring', e.x, A.height(e.x, e.z) + 0.15, e.z, 0xff7a2a, A.ORB.reach * 1.1, 0.55, 2.4); this.waves.add('shell', e.x, e.y, e.z, 0xff6a1f, A.ORB.reach, 0.45, 2);
        S.burst(e.x, e.y, e.z, 120, 25, { color: 0xff7a1f, power: 3, size: 0.75, life: 0.7, drag: 3, fall: 2, up: 3 }); S.burst(e.x, e.y, e.z, 26, 7, { color: 0xffe2a8, power: 3.4, size: 1.6, life: 0.4, drag: 3 });
        this.flash(e, 0xff7a2a, 160);
        this.views.forEach((v) => { const o = this.karts.get(v.id).g.position, d = Math.hypot(o.x - e.x, o.z - e.z); if (d < 26) shake(v.id, 0.8 * (1 - d / 26)); });
      } else if (e.type === 'pickup') { S.burst(e.x, e.y + 1.3, e.z, 34, 8, { color: 0xb07aff, power: 2.6, size: 0.4, life: 0.5, drag: 3 }); this.waves.add('ring', e.x, e.y + 0.2, e.z, 0x8a6bff, 2.6, 0.4, 1.6); }
      else if (e.type === 'ricochet' || e.type === 'fizzle') S.burst(e.x, e.y, e.z, e.type === 'fizzle' ? 26 : 14, 9, { color: B.COLORS.disc, power: 3, size: 0.32, life: 0.35, drag: 3, fall: 8 });
      else if (e.type === 'use') { S.burst(at.x, at.y + 1, at.z, 18, 7, { color: B.COLORS[e.item], power: 2.6, size: 0.4, life: 0.4, drag: 3 }); if (e.item === 'spikes') this.waves.add('ring', at.x, at.y + 0.2, at.z, B.COLORS[e.item], 4, 0.45, 2); }
      else if (e.type === 'bump') { const a = k.drawn.a; S.burst(at.x + Math.sin(a) * 1.3, at.y + 0.5, at.z + Math.cos(a) * 1.3, 14, 8, { color: 0xffc56b, power: 3, size: 0.24, life: 0.35, drag: 2, fall: 14 }); shake(e.id, clamp(e.power / 45, 0.12, 0.4)); }
      else if (e.type === 'land') { k.squash = 0.8; S.burst(at.x, at.y + 0.15, at.z, 16, 5, { color: 0x8f86d8, power: 0.7, size: 0.9, life: 0.4, drag: 4 }); shake(e.id, 0.22); }
    }
    flash(p, color, power) { const l = this.flashes.reduce((a, b) => (a.intensity < b.intensity ? a : b)); l.position.set(p.x, p.y + 0.6, p.z); l.color.set(color); l.intensity = power; }

    moveKart(k, dt) {
      const m = this.karts.get(k.id), { g } = m, u = g.userData, now = this.t, S = this.sparks;
      const pull = clamp((k.speed - m.speed) / Math.max(dt, 0.004), -60, 60), turn = wrap(k.a - m.drawn.a) / Math.max(dt, 0.004);
      m.speed = k.speed; m.drawn = k;
      if (m.gone) return;
      // Sit on the slope underneath, or drop the nose in the air.
      const dx = Math.sin(k.a), dz = Math.cos(k.a), front = A.height(k.x + dx, k.z + dz), back = A.height(k.x - dx, k.z - dz), left = A.height(k.x + dz, k.z - dx), right = A.height(k.x - dz, k.z + dx);
      const near = (h) => (Math.abs(h - k.y) < 1.5 ? h : k.y), slope = k.air ? 0.06 : -Math.atan2(near(front) - near(back), 2), lean = k.air ? 0 : Math.atan2(near(left) - near(right), 2);
      m.pitch = mix(m.pitch, slope, ease(12, dt)); m.roll = mix(m.roll, lean, ease(12, dt)); m.turn = mix(m.turn, clamp(turn, -4, 4), ease(9, dt));
      m.pull = mix(m.pull || 0, pull, ease(8, dt)); m.squash = Math.max(0, m.squash - dt * 3.4);
      g.position.set(k.x, k.y, k.z); g.rotation.set(m.pitch, k.a + (k.spin ? (1 - Math.pow(1 - k.spin, 2)) * Math.PI * 4 : 0), m.roll, 'YXZ');
      const bounce = Math.sin(m.squash * 9) * m.squash * 0.16; g.scale.set(1 - bounce * 0.6, 1 + bounce, 1 - bounce * 0.6);
      u.body.rotation.set(clamp(-m.pull * 0.0022, -0.07, 0.07), 0, clamp(-m.turn * m.speed * 0.0028, -0.13, 0.13)); u.body.position.y = Math.sin(now * 38) * 0.006 * (1 + Math.min(1, Math.abs(k.speed) / 10));
      u.head.rotation.set(0, clamp(-k.steer * 0.55, -0.6, 0.6), clamp(k.steer * 0.12, -0.2, 0.2));
      m.wheel += k.speed * dt / 0.4;
      for (const w of u.wheels) { w.userData.spin.rotation.x = m.wheel; if (w.userData.front) w.rotation.y = mix(w.rotation.y, -k.steer * 0.46, ease(16, dt)); }
      u.brake.material.color.setScalar(k.brake ? 4 : 0.9);
      u.body.visible = !(k.safe && !k.spin && Math.floor(now * 11) % 2);   // blinks while nothing can hit it

      // Each balloon is a weight on a spring: it trails, swings out in turns and settles.
      const tilt = clamp(-Math.abs(k.speed) * 0.021 - m.pull * 0.004, -0.75, 0.35), swing = clamp(m.turn * m.speed * 0.009, -0.6, 0.6);
      u.balloons.forEach((b, i) => {
        const d = b.userData, step = Math.min(dt, 0.033), stiff = 46 + i * 7;
        d.vp += ((tilt - d.pitch) * stiff - d.vp * 5) * step; d.pitch += d.vp * step; d.vs += ((swing - d.sway) * stiff - d.vs * 5) * step; d.sway += d.vs * step;
        b.rotation.set(d.pitch - 0.08 + Math.sin(now * 2 + i * 2) * 0.03, 0, d.rest + d.sway + Math.sin(now * 1.6 + i) * 0.03);
        d.top.rotation.set(-d.pitch * 0.5, 0, -(d.rest + d.sway) * 0.35);
      });

      // What it's carrying, spinning through the choices first.
      const types = Object.keys(m.items), shown = k.rolling ? types[Math.floor(now * 13) % types.length] : k.item;
      for (const type of types) m.items[type].visible = type === shown;
      if (shown) { const it = m.items[shown], pop = k.rolling ? 0.52 : 0.62 + Math.max(0, 0.25 - (now - (m.gotAt || 0))) * 1.6; it.scale.setScalar(pop); it.rotation.y = shown === 'disc' || shown === 'bomb' ? now * 5 : Math.sin(now * 2.4) * 0.6; it.rotation.x = shown === 'disc' ? 0.5 : 0; it.position.y = Math.sin(now * 3) * 0.06; }
      if (k.rolling || !k.item) m.gotAt = now;

      // Spike Armor punches out through the bodywork, overshoots a touch, and slides back in at the end.
      m.spike = k.over ? Math.min(1, m.spike + dt * 4.5) : Math.max(0, m.spike - dt * 5);
      u.armor.visible = m.spike > 0; if (m.spike) { const e = m.spike - 1; u.armor.scale.setScalar(0.5 + 0.5 * (1 + 2.7 * e * e * e + 1.7 * e * e)); }
      m.flames.visible = k.over; if (k.over) { m.flames.scale.set(1, 1, 0.8 + Math.random() * 0.5); m.flames.position.z = m.flames.scale.z * 1.55 - 1.55; }
      m.under.material.opacity = 0.75 + Math.sin(now * 5) * 0.1;
      m.tag.position.set(k.x, k.y + 3.75, k.z);

      if (dt > 0) {
        if (k.over && k.speed > 6) for (let i = 0; i < 2; i++) S.add(k.x - dx * 1.6 + F.rand(-0.7, 0.7), k.y + F.rand(0.2, 1.2), k.z - dz * 1.6 + F.rand(-0.7, 0.7), -dx * 4 + F.rand(-1, 1), F.rand(0.5, 3), -dz * 4 + F.rand(-1, 1), { color: i ? 0xffb21f : 0xfff0a0, power: 2.6, size: F.rand(0.25, 0.6), life: 0.55 });
        if (!k.air && Math.abs(k.slip) > 3.4) for (const s of [-1, 1]) S.add(k.x - dx * 0.95 + dz * s, k.y + 0.12, k.z - dz * 0.95 - dx * s, F.rand(-1, 1), F.rand(0.6, 2), F.rand(-1, 1), { color: Math.random() < 0.5 ? k.color : 0x9f9ad0, power: Math.random() < 0.4 ? 2 : 0.5, size: F.rand(0.25, 0.7), life: 0.35 });
        if (k.spin) S.add(k.x, k.y + 1.6, k.z, F.rand(-4, 4), F.rand(1, 5), F.rand(-4, 4), { color: 0xffe28a, power: 2.4, size: 0.3, life: 0.4 });
      }
    }

    /** The ground a bomb leaves burning, laid over whatever slopes are under it. */
    burn(m, s, dt) {
      const R = A.ORB.reach; let z = m.userData.zone; m.visible = false;
      if (!z) {
        const g = new THREE.RingGeometry(0.01, R, 72, 14).rotateX(-Math.PI / 2), p = g.attributes.position, mid = A.height(s.x, s.z);
        for (let i = 0; i < p.count; i++) p.setY(i, clamp(A.height(s.x + p.getX(i), s.z + p.getZ(i)) - mid, -2.4, 2.4));
        z = m.userData.zone = new THREE.Mesh(g, F.fire(R)); z.position.set(s.x, mid + 0.13, s.z); this.live.add(z);
      }
      z.material.uniforms.t.value = this.t; z.material.uniforms.power.value = Math.min(1, s.left * 2.5);
      for (let i = Math.round(dt * 400); i > 0; i--) {
        const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * R, x = s.x + Math.cos(a) * d, y = s.z + Math.sin(a) * d;
        if (A.inside(x, y)) this.sparks.add(x, A.height(x, y) + 0.2, y, F.rand(-0.6, 0.6), F.rand(2.5, 6), F.rand(-0.6, 0.6), { color: i % 3 ? 0xff6a1a : 0xffc04a, power: 2.4, size: F.rand(0.35, 0.85), life: F.rand(0.3, 0.6), drag: 1 });
      }
    }
    moveShots(list, dt) {
      const seen = new Set();
      for (const s of list) {
        seen.add(s.id); let m = this.shots.get(s.id);
        if (!m) {
          m = B.weapon(s.type); m.scale.setScalar(s.type === 'disc' ? 0.95 : 0.85);
          const halo = K.glow(B.COLORS[s.type], s.type === 'disc' ? 3.4 : 3); m.add(halo);
          this.live.add(m); this.shots.set(s.id, m);
        }
        m.position.set(s.x, s.y, s.z);
        if (s.type === 'disc') { m.rotation.y = this.t * 22; this.sparks.add(s.x, s.y, s.z, F.rand(-0.6, 0.6), F.rand(-0.3, 0.6), F.rand(-0.6, 0.6), { color: B.COLORS.disc, power: 2.4, size: 0.75, life: 0.34 }); }
        else {
          if (s.landed) { this.burn(m, s, dt); continue; }
          m.rotation.set(this.t * 7, this.t * 4, 0); this.sparks.add(s.x, s.y + 0.4, s.z, F.rand(-1, 1), F.rand(1, 3), F.rand(-1, 1), { color: 0xff9a3c, power: 3, size: 0.4, life: 0.3 });
        }
      }
      for (const [id, m] of this.shots) if (!seen.has(id)) {
        const z = m.userData.zone; if (z) { z.removeFromParent(); z.geometry.dispose(); z.material.dispose(); }
        m.removeFromParent(); m.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } else if (o.isSprite) o.material.dispose(); }); this.shots.delete(id);
      }
    }

    /** Whose kart this pane follows: its own, or once that's out, whoever got it (or is still going). */
    subject(v, state, dt) {
      const own = state.karts.find((k) => k.id === v.id);
      if (!this.karts.get(v.id).gone) { v.outFor = 0; v.watch = null; return own; }
      v.outFor += dt; if (v.outFor < 1.7) return own;
      let k = state.karts.find((q) => q.id === v.watch && !this.karts.get(q.id).gone);
      if (!k) { const alive = state.karts.filter((q) => !this.karts.get(q.id).gone); k = alive.find((q) => q.id === this.killer.get(v.id)) || alive[0] || own; if (v.watch !== k.id) { v.watch = k.id; v.pos = null; v.yaw = k.a; v.y = k.y; } }
      return k;
    }
    /** Only this pane's driver sees their reticle. */
    mark(v, state, dt) {
      const own = state.karts.find((k) => k.id === v.id), to = own.aim && !this.karts.get(v.id).gone && !this.karts.get(own.aim.id).gone && state.karts.find((k) => k.id === own.aim.id), on = !!to && own.aim.on;
      v.lock = to ? mix(v.lock, on ? 1 : 0, ease(18, dt)) : 0;
      v.marks.forEach((m, i) => {
        m.visible = !!to && (i === 1) === on; if (!m.visible) return;
        const size = Math.max(3.4, Math.hypot(to.x - own.x, to.z - own.z) * 0.17); m.position.set(to.x, to.y + 1, to.z);
        m.scale.setScalar(size * (on ? 1.45 - v.lock * 0.45 + Math.sin(this.t * 12) * 0.03 : 1.15)); m.material.opacity = on ? 1 : 0.6;
        if (on) m.material.color.set(B.COLORS[own.item] || 0xffffff).multiplyScalar(1.7); else m.material.color.setScalar(1);
      });
    }
    aim(v, state, dt, aspect) {
      const k = this.subject(v, state, dt), c = v.camera, own = k.id === v.id, dead = own && this.karts.get(v.id).gone;
      v.yaw += wrap(k.a - v.yaw) * ease(k.spin ? 1.2 : 6.2, dt); v.y = mix(v.y, k.y, ease(k.air ? 5 : 9, dt));
      if (dead) v.yaw += dt * 0.35;
      const fast = clamp(k.speed / 19, 0, 1.45), sweep = this.intro * this.intro * (3 - 2 * this.intro), back = 7.9 + fast * 0.4 + (dead ? 2.5 : 0) - sweep * 1.2, dx = Math.sin(v.yaw + sweep * 2.7), dz = Math.cos(v.yaw + sweep * 2.7);
      const at = { x: k.x - dx * back, z: k.z - dz * back }; A.contain(at, 0.6);
      const y = Math.max(v.y + 4.35 + (dead ? 2 : 0) - sweep * 2.2, A.height(at.x, at.z) + 1.5);
      if (!v.pos) v.pos = new THREE.Vector3(at.x, y, at.z); v.pos.set(mix(v.pos.x, at.x, ease(22, dt)), mix(v.pos.y, y, ease(12, dt)), mix(v.pos.z, at.z, ease(22, dt)));
      v.shake = Math.max(0, v.shake - dt * 2.1); const s = v.shake * v.shake * 0.55, t = this.t * 47;
      c.position.set(v.pos.x + Math.sin(t) * s, v.pos.y + Math.sin(t * 1.3 + 1) * s, v.pos.z + Math.cos(t * 1.1) * s);
      const ahead = 6 * (1 - sweep);
      c.lookAt(k.x + dx * ahead, v.y + 0.95 + sweep * 0.8 + Math.sin(t * 1.7) * s * 0.4, k.z + dz * ahead);
      v.fov = mix(v.fov, clamp(56 / Math.sqrt(aspect / 1.35), 54, 70) + fast * 5 + (k.over ? 7 : 0), ease(5, dt));
      c.aspect = aspect; c.fov = v.fov; c.updateProjectionMatrix(); c.updateMatrixWorld();
    }

    render(dt, now) {
      const w = this.canvas.offsetWidth, h = this.canvas.offsetHeight;
      if (!w || !h || !this.line) return;
      if (dt > 0.03) this.slow += dt; else this.slow = Math.max(0, this.slow - dt * 2);
      if (this.slow > 2.5 && this.quality > 0.55) { this.quality = Math.max(0.55, this.quality * 0.8); this.slow = 0; }
      const size = `${w}x${h}@${this.quality}`;
      if (size !== this.size) { this.size = size; this.gl.setPixelRatio(this.quality); this.gl.setSize(w, h, false); this.glow.size(this.canvas.width, this.canvas.height); }
      this.intro = Math.max(0, this.intro - dt / 2.7);
      this.t += dt; const state = this.line.at(now), W = this.canvas.width, H = this.canvas.height;
      this.animate(calm ? 0 : this.t);
      state.karts.forEach((k) => this.moveKart(k, dt)); this.moveShots(state.shots, dt);
      this.boxes.forEach((g, i) => {
        const u = g.userData, s = this.t; u.show = mix(u.show, state.boxes[i] ? 1 : 0, ease(9, dt)); u.cube.visible = u.show > 0.02; u.cube.scale.setScalar(Math.max(0.01, u.show));
        u.cube.rotation.set(0.45, s * 1.1 + i, 0.35); u.cube.position.y = 1.35 + Math.sin(s * 2 + i) * 0.13; u.core.rotation.set(s * 2, s * 3, 0); u.base.material.color.setScalar(0.4 + u.show * 1.2);
      });
      this.sparks.step(dt); this.scraps.step(dt, A.height); this.waves.step(dt); this.flashes.forEach((l) => { l.intensity *= Math.exp(-dt * 9); });

      const gl = this.gl, target = this.glow.main; gl.info.reset(); gl.shadowMap.needsUpdate = true;
      for (const v of this.views) {
        const [x, y, rw, rh] = v.rect, x0 = Math.round(x * W), x1 = Math.round((x + rw) * W), y0 = Math.round((1 - y - rh) * H), y1 = Math.round((1 - y) * H);
        target.viewport.set(x0, y0, x1 - x0, y1 - y0); target.scissor.copy(target.viewport); target.scissorTest = true; gl.setRenderTarget(target);
        this.aim(v, state, dt, (x1 - x0) / (y1 - y0)); this.sparks.mat.uniforms.zoom.value = (y1 - y0) / 2 * v.camera.projectionMatrix.elements[5];
        this.mark(v, state, dt); gl.render(this.scene, v.camera);
      }
      target.viewport.set(0, 0, W, H); this.glow.finish();
    }
  }

  // ---------------- The map ----------------
  const outline = (ctx, s) => { const h = A.HALF * s, c = (A.CORNER - A.HALF) * s; ctx.beginPath(); [[h, c], [c, h], [-c, h], [-h, c], [-h, -c], [-c, -h], [c, -h], [h, -c]].forEach(([x, y]) => ctx.lineTo(x, y)); ctx.closePath(); };
  function map(ctx, state, w, h, dot = 1) {
    const s = Math.min(w, h) / (A.HALF * 2 + 6);
    ctx.save(); ctx.translate(w / 2, h / 2); outline(ctx, s); ctx.fillStyle = 'rgba(20,14,48,.92)'; ctx.fill(); ctx.strokeStyle = '#8a6bff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#0a0620'; ctx.beginPath(); ctx.arc(0, 0, A.PIT.r * s, 0, 7); ctx.fill(); ctx.strokeStyle = '#ff2f92'; ctx.lineWidth = 1.5; ctx.stroke();
    for (const r of A.RAMPS) { ctx.fillStyle = r.kick ? '#8a5d1c' : '#372f6b'; ctx.fillRect(Math.min(r.from, r.to) * s, r.a0 * s, Math.abs(r.to - r.from) * s, (r.a1 - r.a0) * s); }
    for (const d of A.DECKS) { ctx.fillStyle = '#54489c'; ctx.fillRect(d.x0 * s, d.z0 * s, (d.x1 - d.x0) * s, (d.z1 - d.z0) * s); }
    ctx.fillStyle = '#7468c4'; for (const q of A.WALLS) ctx.fillRect(q.x0 * s, q.z0 * s, (q.x1 - q.x0) * s, (q.z1 - q.z0) * s);
    for (const p of A.PYLONS) { ctx.beginPath(); ctx.arc(p.x * s, p.z * s, p.r * s, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#d58cff'; A.BOXES.forEach(([x, z], i) => { if (state.boxes[i]) ctx.fillRect(x * s - 2 * dot, z * s - 2 * dot, 4 * dot, 4 * dot); });
    for (const b of state.shots) {
      if (b.landed) { ctx.fillStyle = 'rgba(255,90,31,.55)'; ctx.beginPath(); ctx.arc(b.x * s, b.z * s, A.ORB.reach * s, 0, 7); ctx.fill(); continue; }
      ctx.fillStyle = b.type === 'disc' ? '#25e0ff' : '#ff5a1f'; ctx.beginPath(); ctx.arc(b.x * s, b.z * s, 3 * dot, 0, 7); ctx.fill(); }
    for (const k of state.karts) {
      if (!k.balloons) continue;
      ctx.save(); ctx.translate(k.x * s, k.z * s); ctx.rotate(-k.a); ctx.scale(dot, dot); ctx.fillStyle = k.color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(-5.5, -5.5); ctx.lineTo(0, -3); ctx.lineTo(5.5, -5.5); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    ctx.restore();
  }
  /** Without WebGL everyone shares one big map. */
  class FlatRenderer {
    constructor(canvas) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.flat = true; }
    start(state) { this.line = new Timeline(); this.push(state); }
    push(state) { this.line.push(state, performance.now()); }
    cue() {}
    settle() {}
    render(_dt, now) {
      const w = this.canvas.offsetWidth, h = this.canvas.offsetHeight; if (!w || !h || !this.line) return;
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
      this.ctx.clearRect(0, 0, w, h); map(this.ctx, this.line.at(now), w, h, 1.8);
    }
  }
  window.BalloonKart3D = { Renderer, FlatRenderer, layout, figure: B.figure, map };
})();
