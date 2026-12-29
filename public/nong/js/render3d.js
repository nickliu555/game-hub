/* Nong — 3D view (see /shared/3d/kit3d.js). Still neon on black: glowing tubes
 * and light spilling over a dark mirror floor. render.js draws the centre line,
 * score digits, flashes, sparks and names on top. */
(function (global) {
  'use strict';
  const K = global.Kit3D;
  if (!K) return;
  const { THREE, tint, merge, block, box } = K;
  const WALL = 0xe9e6ff, DEAD = 0x4a4560;

  /** A paddle: a glowing bar with a white strip along its top. */
  function paddle(c, L, T, h, U) {
    const mat = new THREE.MeshPhongMaterial({ color: c, emissive: c, emissiveIntensity: 0.5, shininess: 110, specular: 0xffffff, transparent: true });
    return { mat, bar: new THREE.Mesh(block(L, h, T, T * 0.4, T * 0.16), mat), strip: new THREE.Mesh(block(L * 0.86, 1.5 * U, T * 0.3, T * 0.12, 0.4 * U).translate(0, h, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true })) };
  }

  class Nong3D extends K.View {
    constructor(canvas) {
      super(canvas);
      this.scene.background = new THREE.Color(0x07060f);
      this.light({ sky: 0xb8b4ff, ground: 0x2a2050, hemi: 1.1, sun: 0xffffff, sunI: 1.5, rim: 0x8f7bff, rimI: 1, shadows: false });
      this.arena = new THREE.Group(); this.live = new THREE.Group();
      this.scene.add(this.arena, this.live);
      this.cube = new THREE.BoxGeometry(1, 1, 1);
      this.trail = new K.Copies(this.live, this.cube, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }), 24, { colors: true, round: this });
      this.ball = new THREE.Mesh(this.cube, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      this.halo = this._spill(0xffffff, 0.9);
      this.live.add(this.round(this.ball), this.halo);
      this.tmp = new THREE.Color();
    }

    /** A pool of light lying on the floor. */
    _spill(color, opacity) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: K.dotTex(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.position.y = 0.3; m.renderOrder = 2;
      return m;
    }
    /** A glowing tube from a to b, with its reflection-like spill. */
    _tube(group, a, b, color, w, h, bright) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.5) return;
      const ry = -Math.atan2(b[1] - a[1], b[0] - a[0]), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, c = new THREE.Color(color);
      const m = new THREE.Mesh(block(len + w, h, w, w * 0.45, w * 0.2), new THREE.MeshPhongMaterial({ color: c, emissive: c, emissiveIntensity: bright ? 0.55 : 0.08, shininess: 80 }));
      m.position.set(mx, 0, mz); m.rotation.y = ry; group.add(m);
      if (!bright) return;
      const s = this._spill(c, 0.5); s.position.set(mx, 0.3, mz); s.rotation.y = ry; s.scale.set(len * 1.25 + w * 6, 1, w * 11); group.add(s);
    }

    _reset(r) {
      const w = this.world = r.world, U = w.ui || 1, v = w.verts;
      K.wipe(this.arena);
      const R = Math.max(...v.map((p) => Math.hypot(p[0], p[1])));
      // Dark glass with a faint grid.
      const step = 50 * U, map = K.canvasTex(128, 128, (ctx) => { ctx.fillStyle = '#0e0b22'; ctx.fillRect(0, 0, 128, 128); ctx.strokeStyle = 'rgba(140,120,255,0.3)'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, 128, 128); }, true);
      const shape = new THREE.ShapeGeometry(new THREE.Shape(v.map((p) => new THREE.Vector2(p[0], -p[1])))), uv = shape.attributes.uv, pos = shape.attributes.position;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / step, pos.getY(i) / step);
      this.arena.add(new THREE.Mesh(shape.rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ map, shininess: 90, specular: 0x4a3f8a, emissive: 0x0a0820 })));

      this.sides = w.sides.map((s) => {
        const at = (t) => [s.ax + s.tx * t, s.ay + s.ty * t], live = new THREE.Group(), dead = new THREE.Group(), W = 9 * U, h = 16 * U;
        const own = s.owner === null ? null : w.paddles[s.owner];
        if (!own) this._tube(live, at(0), at(s.len), WALL, W, h, true);
        else {
          if (s.g0 > 0) this._tube(live, at(0), at(s.g0), WALL, W, h, true);
          if (s.g1 < s.len) this._tube(live, at(s.g1), at(s.len), WALL, W, h, true);
          this._tube(dead, at(0), at(s.len), DEAD, 13 * U, h, false);
        }
        this.arena.add(live, dead);
        return { own, live, dead };
      });

      if (this.bats) this.bats.forEach((b) => { this.live.remove(b.g); K.wipe(b.g); });
      this.bats = w.paddles.map((p) => {
        const g = new THREE.Group(), c = new THREE.Color(p.color), L = w.paddleLen, T = w.paddleThick, h = 20 * U;
        const { mat, bar, strip } = paddle(c, L, T, h, U);
        const spill = this._spill(c, 0.75); spill.scale.set(L * 1.9, 1, L * 1.05);
        g.add(bar, strip, spill);
        this.live.add(g);
        return { g, mat, strip };
      });
      this.shade(0, 0, R);
    }

    draw(r, rect, alpha, dt) {
      const w = r.world, U = w.ui || 1;
      if (w !== this.world) this._reset(r);
      this.over(rect, { tilt: 0.42 });
      this.sides.forEach((s) => { const on = !s.own || s.own.alive; s.live.visible = on; s.dead.visible = !on; });
      w.paddles.forEach((p, i) => {
        const b = this.bats[i], sd = w.sides[p.side], s = p.prevS + (p.s - p.prevS) * alpha, c = w.paddleCenter(p, s);
        b.g.visible = p.alive;
        b.g.position.set(c.x, 0, c.y); b.g.rotation.y = -Math.atan2(sd.ty, sd.tx);
        const on = p.connected || p.isBot ? 1 : 0.5; b.mat.opacity = on; b.strip.material.opacity = on;
      });
      const b = w.ball, x = b.px + (b.x - b.px) * alpha, z = b.py + (b.y - b.py) * alpha, R = w.ballR;
      const show = !b.hidden && !(b.speed === 0 && w.frozen && Math.floor(global.performance.now() / 300) % 2);
      this.ball.visible = this.halo.visible = show;
      this.ball.scale.setScalar(R * 1.9); this.ball.position.set(x, R, z);
      if (b.speed > 0) { this.ball.rotation.x += dt * 5; this.ball.rotation.y += dt * 3.6; } else this.ball.rotation.set(0, 0, 0);
      this.halo.position.set(x, 0.4, z); this.halo.scale.set(R * 13, 1, R * 13);
      this.trail.begin();
      const n = r.trail.length;
      r.trail.forEach((q, i) => { const a = (i + 1) / (n + 1), s = R * (0.6 + a); this.trail.add(q.x, R, q.y, s, s, s, i * 0.4, this.tmp.setRGB(0.55 * a, 0.5 * a, a)); });
      this.trail.end();
      this.present();
    }
  }
  // ---- The lobby shows players as the very same model (see /shared/3d/stage3d.js) ----
  Nong3D.figure = (p) => {
    const { bar, strip } = paddle(new THREE.Color(p.color), 92, 15, 20, 1), g = new THREE.Group(), holder = new THREE.Group(), body = new THREE.Group();
    // Stood on end, the way it guards the side of a two-player court.
    g.add(bar, strip); bar.castShadow = true; g.scale.setScalar(3.7 / 92); g.rotation.set(Math.PI / 2, Math.PI / 2, 0); g.position.y = 1.95; body.add(g); holder.add(body);
    return { root: holder, body, head: new THREE.Group(), tall: 4 };
  };

  global.Nong3D = Nong3D;
})(window);
