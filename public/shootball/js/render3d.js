/* Shoot Ball — 3D view (see /shared/3d/kit3d.js). The turf is painted by
 * render.js's own pitch code and laid on the floor, so every line matches; the
 * slingshot aim, highlight and particles are still drawn by render.js on top. */
(function (global) {
  'use strict';
  const K = global.Kit3D;
  if (!K) return;
  const { THREE, tint, merge, ball, post, rod, lathe } = K;
  const TOKEN_H = 17;

  class ShootBall3D extends K.View {
    constructor(canvas) {
      super(canvas);
      this.scene.background = new THREE.Color(0x0c3a22);
      this.light({ sky: 0xf4fbff, ground: 0x6f8f66, hemi: 1.7, sun: 0xfff3da, sunI: 2.2, rim: 0xffffff, rimI: 0.4, dir: [-0.5, 1, 0.3] });
      this.pitch = new THREE.Group(); this.live = new THREE.Group();
      this.scene.add(this.pitch, this.live);
      this.line = K.outline(2.2, 0x14201a);
      this.tokens = new Map();
    }

    _reset(r) {
      const f = r.f, W = f.W, H = f.H, D = f.GOAL_DEPTH, cc = f.CORNER_CHAMFER || 0;
      this.world = r.world;
      K.wipe(this.pitch); this.tokens.forEach((t) => { this.live.remove(t); K.wipe(t); }); this.tokens.clear();
      if (this.ball) { this.live.remove(this.ball, this.hoop, this.halo); K.wipe(this.ball); K.wipe(this.hoop); K.wipe(this.halo); this.halo.geometry.dispose(); this.halo.material.map.dispose(); this.halo.material.dispose(); }

      const m = 620, bg = K.canvasTex(1024, Math.round(1024 * (H + m * 2) / (W + m * 2)), (ctx, cw, ch) => {
        ctx.fillStyle = '#0f4026'; ctx.fillRect(0, 0, cw, ch);
        const k = cw / (W + m * 2); ctx.setTransform(k, 0, 0, k, m * k, m * k); r._drawEndZones.call({ ctx, f });
      });
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(W + m * 2, H + m * 2).rotateX(-Math.PI / 2).translate(W / 2, -2, H / 2), new THREE.MeshLambertMaterial({ map: bg }));
      const turf = K.canvasTex(2048, Math.round(2048 * H / W), (ctx, cw) => {
        const k = cw / W; ctx.setTransform(k, 0, 0, k, 0, 0); r._drawPitch.call({ ctx, f });
        const q = K.rng(5); ctx.setTransform(1, 0, 0, 1, 0, 0);
        for (let i = 0; i < 26000; i++) { ctx.fillStyle = q() < 0.5 ? 'rgba(10,60,25,0.16)' : 'rgba(190,255,170,0.1)'; ctx.fillRect(q() * 2048, q() * ctx.canvas.height, 1.5, 4); }
      });
      const oct = [[cc, 0], [W - cc, 0], [W, cc], [W, H - cc], [W - cc, H], [cc, H], [0, H - cc], [0, cc]];
      const g = new THREE.ShapeGeometry(new THREE.Shape(oct.map((p) => new THREE.Vector2(p[0], -p[1])))), uv = g.attributes.uv, pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / W, 1 + pos.getY(i) / H);
      const grass = new THREE.Mesh(g.rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: turf }));
      grass.receiveShadow = ground.receiveShadow = true;

      // White rails round the pitch and the goal pockets.
      const rail = [[0, 6, 0, 13, 0x1d3a2a], [6, 24, 1, 12, 0xf4f9f5], [24, 28, -1, 14, 0xffffff]], mid = [W / 2, H / 2];
      const walls = [].concat(
        K.boards([[0, f.GOAL_TOP], [0, cc], [cc, 0], [W - cc, 0], [W, cc], [W, f.GOAL_TOP]], mid, rail),
        K.boards([[0, f.GOAL_BOT], [0, H - cc], [cc, H], [W - cc, H], [W, H - cc], [W, f.GOAL_BOT]], mid, rail));
      const wall = K.solid(merge(walls), K.shiny({ shininess: 30 })); wall.receiveShadow = true;
      this.pitch.add(ground, grass, wall);

      [[0, -D], [W, W + D]].forEach(([x, b], i) => {
        const T = f.GOAL_TOP, B = f.GOAL_BOT, h = 62, lo = 34, R = 5, c = 0xffffff, s = i ? 1 : -1, parts = [];
        [T, B].forEach((y) => parts.push(tint(rod([x, h, y], [b, lo, y], R), c), tint(rod([b, lo, y], [b, 0, y], R), c), tint(rod([x, 3, y], [b, 3, y], R), c), tint(ball(R, b, lo, y), c)));
        parts.push(tint(rod([x, h, T - 8], [x, h, B + 8], R + 1), c), tint(rod([b, lo, T], [b, lo, B], R), c), tint(rod([b, 3, T], [b, 3, B], R), c));
        f.posts.filter((p) => (p.x > W / 2) === !!i).forEach((p) => parts.push(tint(post(f.POST_R, f.POST_R, h + 5, p.x, 0, p.y, 18), c)));
        const pad = new THREE.Mesh(new THREE.PlaneGeometry(D, B - T).rotateX(-Math.PI / 2).translate(x + s * D / 2, 0.5, (T + B) / 2), new THREE.MeshLambertMaterial({ color: i ? 0x2b6bb8 : 0xb8443a }));
        const line = new THREE.Mesh(new THREE.PlaneGeometry(8, B - T).rotateX(-Math.PI / 2).translate(x, 0.9, (T + B) / 2), new THREE.MeshBasicMaterial({ color: 0xf4f9f5 }));
        pad.receiveShadow = true;
        this.pitch.add(pad, line, K.solid(merge(parts), K.shiny({ shininess: 50 })), K.net([[[x, h, T], [x, h, B], [b, lo, B], [b, lo, T]], [[b, lo, T], [b, lo, B], [b, 0, B], [b, 0, T]], [[x, h, T], [b, lo, T], [b, 0, T], [x, 0, T]], [[x, h, B], [b, lo, B], [b, 0, B], [x, 0, B]]], 17, 0xffffff, 0.6));
      });

      // Supporters: each end wears its team's color.
      const near = (x, y) => (x > -46 && x < W + 46 && y > -46 && y < H + 46) || (x > -D - 40 && x < W + D + 40 && y > f.GOAL_TOP - 40 && y < f.GOAL_BOT + 40);
      const mix = [0xf5f2e8, 0xf4c430, 0x394a5e, 0x9fb3a4];
      this.fans = K.crowd(this, this.pitch, { x0: -560, x1: W + 560, z0: -420, z1: H + 300 }, 46, (x, y) => !near(x, y), (x, y, p, q) => {
        const c = new THREE.Color(p < 0.7 ? (x < W / 2 ? 0xe4483b : 0x2f7de0) : mix[Math.floor(q * 4)]);
        return c.multiplyScalar(0.5);
      });

      // Ball: white leather with real pentagons and stitched seams.
      const R = r.world.ball.r, geo = global.ShootBallRender.BALL_GEO, up = (v, k) => new THREE.Vector3(v[0], v[2], v[1]).normalize().multiplyScalar(R * k), tri = [];
      geo.pentFaces.forEach((pf) => {
        const c = up(pf.c, 1.012);
        for (let i = 0; i < 5; i++) {
          const a = up(pf.verts[i], 1.012), b = up(pf.verts[(i + 1) % 5], 1.012), ab = a.clone().add(b).setLength(R * 1.012), ca = c.clone().add(a).setLength(R * 1.012), cb = c.clone().add(b).setLength(R * 1.012);
          [[c, ca, cb], [ca, a, ab], [ca, ab, cb], [cb, ab, b]].forEach((q) => { const n = q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])); if (n.dot(q[0]) < 0) q.reverse(); q.forEach((v) => tri.push(v.x, v.y, v.z)); });
        }
      });
      const pent = new THREE.BufferGeometry(); pent.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
      pent.setAttribute('normal', new THREE.Float32BufferAttribute(tri.map((v) => v / R), 3)); pent.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(tri.length / 3 * 2).fill(0), 2));
      const seams = geo.seams.map((q) => { const a = up(q[0], 1.0), b = up(q[1], 1.0); return tint(rod(a.toArray(), b.toArray(), R * 0.022, 5), 0x4a525c); });
      this.ball = K.solid(merge([tint(new THREE.SphereGeometry(R, 28, 20), 0xffffff), tint(pent, 0x1c2530), ...seams]), K.shiny({ shininess: 70, specular: 0x555555 }), this.line);
      this.live.add(this.round(this.ball));
      this.hoop = new THREE.Mesh(new THREE.TorusGeometry(1, 0.1, 4, 8), new THREE.MeshPhongMaterial({ color: '#ffd23a', emissive: '#ffb400', specular: 0xffffff, shininess: 80 }));
      this.hoop.rotation.x = -Math.PI / 2; this.hoop.castShadow = true; this.live.add(this.hoop);
      this.halo = this._glow(r.world.tokens[0].r, '255,214,50'); this.live.add(this.halo);
      this.shade(W / 2, H / 2, W * 0.62);
    }

    /** A heavy flicking disc with its number on top. */
    _token(t) {
      const red = t.team === 'red', R = t.r, g = new THREE.Group();
      const face = K.canvasTex(256, 256, (ctx) => {
        const q = ctx.createRadialGradient(90, 80, 10, 128, 128, 130); q.addColorStop(0, red ? '#ff7a6e' : '#7ab4f8'); q.addColorStop(1, red ? '#c8362b' : '#2766bf');
        ctx.fillStyle = q; ctx.fillRect(0, 0, 256, 256);
        ctx.strokeStyle = red ? '#ffd2cc' : '#cfe2fb'; ctx.lineWidth = 9; ctx.beginPath(); ctx.arc(128, 128, 104, 0, Math.PI * 2); ctx.stroke();
        ctx.font = '900 142px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 12; ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.strokeText(String(t.idx + 1), 128, 138); ctx.fillStyle = '#fff'; ctx.fillText(String(t.idx + 1), 128, 138);
      });
      const h = TOKEN_H, side = red ? 0xa52a22 : 0x1b4e96, light = red ? 0xffa79c : 0xa9cdf8;
      g.add(K.solid(tint(lathe([[0, 0], [R * 0.94, 0], [R, 2], [R, h * 0.4], [R * 0.985, h * 0.45], [R * 0.985, h * 0.6], [R, h * 0.65], [R, h - 3], [R * 0.93, h], [0, h]], 40), (x, y) => y > h * 0.43 && y < h * 0.62 ? light : side), K.shiny({ shininess: 70 }), this.line));
      const top = new THREE.Mesh(new THREE.CircleGeometry(R * 0.925, 40).rotateX(-Math.PI / 2).translate(0, h + 0.4, 0), new THREE.MeshPhongMaterial({ map: face, shininess: 60, specular: 0x333333 }));
      top.receiveShadow = true;
      g.add(top); this.live.add(g);
      return g;
    }

    /** Light on the turf round a token of radius R, in an 'r,g,b' color. `line`: with a crisp white ring. */
    _glow(R, c, line) {
      const size = R * 4.6, tex = K.canvasTex(256, 256, (ctx) => {
        const k = 256 / size, g = ctx.createRadialGradient(128, 128, R * k, 128, 128, 126);
        g.addColorStop(0, 'rgba(' + c + ',0.95)'); g.addColorStop(0.35, 'rgba(' + c + ',0.5)'); g.addColorStop(1, 'rgba(' + c + ',0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
        if (!line) return;
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 5.5 * k; ctx.beginPath(); ctx.arc(128, 128, (R + 7) * k, 0, Math.PI * 2); ctx.stroke();
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      m.position.y = 1.4; m.visible = false; return m;
    }

    draw(r, rect, active, up) {
      const w = r.world, t = global.performance.now() / 1000;
      if (w !== this.world) this._reset(r);
      this.over(rect, { tilt: 0.65 });
      const beat = 0.5 + 0.5 * Math.sin(t * 3.4);   // every glow breathes together
      w.tokens.forEach((k) => {
        const id = k.team + k.idx;
        let g = this.tokens.get(id);
        if (!g) { this.tokens.set(id, g = this._token(k)); g.add(g.userData.glow = this._glow(k.r, k.team === 'red' ? '255,96,80' : '110,180,255', true)); }
        g.position.set(k.x, 0, k.y);
        const glow = g.userData.glow, on = up === k.team;
        glow.userData.k = Math.max(0, Math.min(1, (glow.userData.k || 0) + (on ? 0.07 : -0.1)));
        glow.visible = glow.userData.k > 0; glow.material.opacity = glow.userData.k * (0.7 + beat * 0.3); glow.scale.setScalar(1 + beat * 0.07);
      });
      // The selected token wears a glowing hoop around its middle.
      const pick = active && w.tokens.find((k) => k.team === active.team && k.idx === active.idx);
      this.hoop.visible = !!pick;
      this.halo.userData.k = pick ? Math.min(1, (this.halo.userData.k || 0) + 0.12) : 0;
      this.halo.visible = !!pick;
      if (pick) {
        if (!this.hoop.geometry.parameters || this.hoop.geometry.parameters.radius !== pick.r + 4.5) { this.hoop.geometry.dispose(); this.hoop.geometry = new THREE.TorusGeometry(pick.r + 4.5, 3.6, 16, 80); }
        const pulse = 0.5 + 0.5 * Math.sin(t * 7);
        this.hoop.position.set(pick.x, TOKEN_H / 2, pick.y); this.hoop.scale.set(1 + pulse * 0.07, 1 + pulse * 0.07, 1);
        this.hoop.material.emissiveIntensity = 0.45 + pulse * 0.4;
        this.halo.position.set(pick.x, 1.8, pick.y); this.halo.scale.setScalar(1 + beat * 0.07); this.halo.material.opacity = this.halo.userData.k * (0.7 + beat * 0.3);
      }
      const b = w.ball, m = r._ballRot;
      this.ball.position.set(b.x, b.r, b.y);
      // The 2D roll matrix is in (right, down, toward you); here that's (x, z, y).
      const M = this._m || (this._m = new THREE.Matrix4());
      M.set(m[0], m[2], m[1], 0, m[6], m[8], m[7], 0, m[3], m[5], m[4], 0, 0, 0, 0, 1);
      this.ball.quaternion.setFromRotationMatrix(M);
      this.fans.position.y = r.particles.length > 60 ? Math.abs(Math.sin(t * 13)) * 16 : 0;
      this.present();
    }
  }
  // ---- The lobby shows players as the very same model (see /shared/3d/stage3d.js) ----
  ShootBall3D.figure = (p) => {
    const R = global.ShootBall && global.ShootBall.TOKEN_R || 38, g = ShootBall3D.prototype._token.call({ line: K.outline(0.6), live: { add() {} }, round: (o) => o, unsmear() {} }, { team: p.raw.team, idx: p.look, r: R }), holder = new THREE.Group(), body = new THREE.Group();
    // Tipped up on its edge, so its number faces the room.
    g.scale.setScalar(1.5 / R); g.rotation.x = 1.12; g.position.set(0, 1.42, -0.5); body.add(g); holder.add(body);
    return { root: holder, body, head: new THREE.Group(), tall: 3 };
  };

  global.ShootBall3D = ShootBall3D;
})(window);
