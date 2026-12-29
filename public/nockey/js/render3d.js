/* Nockey — 3D view (see /shared/3d/kit3d.js). The ice markings are painted by
 * render.js's own pitch code and laid on the floor, so every line matches; aim
 * guides, charge rings and name plates are still drawn by render.js on top. */
(function (global) {
  'use strict';
  const K = global.Kit3D;
  if (!K) return;
  const { THREE, tint, merge, ball, box, post, rod, lathe } = K;
  const RED = 0xe43b3b, BLUE = 0x2f7de0, H = 12;

  /** The rink outline as floor points; `gap` leaves the goal mouths open. */
  function outline(S, grow) {
    const w = S.halfW + grow, h = S.halfH + grow, r = S.corner + grow, pts = [];
    [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].forEach(([sx, sy, q]) => {
      for (let i = 0; i <= 12; i++) { const a = (q + i / 12) * Math.PI / 2; pts.push([sx * (w - r) + Math.cos(a) * r, sy * (h - r) + Math.sin(a) * r]); }
    });
    return pts;
  }

  class Nockey3D extends K.View {
    constructor(canvas) {
      super(canvas);
      this.scene.background = new THREE.Color(0x0b1826);
      this.light({ sky: 0xf2f8ff, ground: 0x7f93ab, hemi: 1.75, sun: 0xffffff, sunI: 1.9, rim: 0x9fd0ff, rimI: 0.5, dir: [-0.4, 1, 0.35] });
      this.rink = new THREE.Group(); this.live = new THREE.Group();
      this.scene.add(this.rink, this.live);
      this.line = K.outline(0.9, 0x101a2a);
      this.actors = new Map();
      const pr = 10;
      this.puck = K.solid(merge([
        tint(lathe([[0, 0], [pr * 0.96, 0], [pr, 0.5], [pr, 4.6], [pr * 0.94, 5.2], [0, 5.2]], 28), 0x23262e),
        tint(new THREE.TorusGeometry(pr * 0.62, 0.35, 6, 28).rotateX(Math.PI / 2).translate(0, 5.2, 0), 0x565c68),
      ]), K.shiny({ shininess: 80 }), this.line);
      this.live.add(this.puck);
    }

    _reset(r) {
      const w = this.world = r.world, S = this.S = w.stadium, hw = S.halfW, hh = S.halfH, gh = S.goalHalf, d = S.netDepth;
      K.wipe(this.rink);
      this.actors.forEach((a) => { this.live.remove(a.root); K.wipe(a.root); }); this.actors.clear();

      // Ice.
      const k = 2048 / (hw * 2), map = K.canvasTex(2048, Math.round(hh * 2 * k), (ctx, cw, ch) => {
        ctx.setTransform(k, 0, 0, k, cw / 2, ch / 2); r._drawPitch(ctx, S, true);
        const q = K.rng(3); ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 0.5; // skate marks
        for (let i = 0; i < 90; i++) { const x = (q() - 0.5) * hw * 2, y = (q() - 0.5) * hh * 2, a = q() * 6.3; ctx.beginPath(); ctx.arc(x, y, 20 + q() * 50, a, a + 0.5 + q()); ctx.stroke(); }
      });
      const shape = new THREE.Shape(outline(S, 0).map((p) => new THREE.Vector2(p[0], -p[1]))), ice = new THREE.ShapeGeometry(shape), uv = ice.attributes.uv, pos = ice.attributes.position;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / (hw * 2) + 0.5, pos.getY(i) / (hh * 2) + 0.5);
      const floor = new THREE.Mesh(ice.rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ map, shininess: 140, specular: 0x33414f }));
      floor.receiveShadow = true;
      const under = new THREE.Mesh(new THREE.PlaneGeometry(6000, 4000).rotateX(-Math.PI / 2).translate(0, -3, 0), new THREE.MeshLambertMaterial({ color: 0x16283a }));

      // Boards, broken at the goal mouths, with a gold kick plate and glass behind.
      const loop = outline(S, 0), runs = [[], []];
      loop.forEach((p, i) => { runs[i < 26 ? 0 : 1].push(p); });
      runs[0].unshift([hw, gh]); runs[0].push([-hw, gh]); runs[1].unshift([-hw, -gh]); runs[1].push([hw, -gh]);
      const wall = [];
      runs.forEach((run) => wall.push(...K.boards(run, [0, 0], [[0, 2.4, 0, 5, 0xe2c368], [2.4, H, 0.4, 5, 0xf4f8fb], [H, H + 1.6, -0.2, 5.6, 0x2a5fa8]])));
      const glassGeo = merge(K.boards(runs[1], [0, 0], [[H + 1.6, H + 26, 2, 3, 0xffffff]]));
      const glass = new THREE.Mesh(glassGeo, new THREE.MeshPhongMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0.16, shininess: 120, depthWrite: false }));
      const rail = K.solid(merge(wall), K.shiny({ shininess: 40 })); rail.receiveShadow = true;
      this.rink.add(under, floor, rail, glass);

      // Goals: tube frames in the defending team's color, white netting.
      [-1, 1].forEach((s) => {
        const c = s < 0 ? 0xd8332f : 0x3b8aea, x = s * hw, b = s * (hw + d), t = 17, lo = 9, R = 1.8, g = [];
        [-gh, gh].forEach((y) => { g.push(tint(rod([x, 0, y], [x, t, y], R), c), tint(rod([x, t, y], [b, lo, y * 0.86], R), c), tint(rod([b, lo, y * 0.86], [b, 0, y * 0.86], R), c), tint(rod([x, 0.8, y], [b, 0.8, y * 0.86], R), c), tint(ball(R, x, t, y), c), tint(ball(R, b, lo, y * 0.86), c)); });
        g.push(tint(rod([x, t, -gh], [x, t, gh], R), c), tint(rod([b, lo, -gh * 0.86], [b, lo, gh * 0.86], R), c), tint(rod([b, 0.8, -gh * 0.86], [b, 0.8, gh * 0.86], R), c));
        S.posts.filter((p) => p.x * s > 0).forEach((p) => g.push(tint(post(p.r, p.r, t, p.x, 0, p.y, 14), c)));
        const pad = new THREE.Mesh(new THREE.PlaneGeometry(d, gh * 2).rotateX(-Math.PI / 2).translate(x + s * d / 2, 0.05, 0), new THREE.MeshLambertMaterial({ color: 0xcfe0ee }));
        pad.receiveShadow = true;
        const y = gh * 0.86;
        this.rink.add(pad, K.solid(merge(g), K.shiny()), K.net([[[x, t, -gh], [x, t, gh], [b, lo, y], [b, lo, -y]], [[b, lo, -y], [b, lo, y], [b, 0, y], [b, 0, -y]], [[x, t, -gh], [b, lo, -y], [b, 0, -y], [x, 0, -gh]], [[x, t, gh], [b, lo, y], [b, 0, y], [x, 0, gh]]], 7, 0xffffff, 0.55));
      });

      // Home and away fans, thinning into the dark.
      const inside = (x, y) => { const ax = Math.abs(x), ay = Math.abs(y), m = 17; if (ay < gh + 12 && ax < hw + d + 14) return true; const cx = Math.max(0, ax - (hw - S.corner)), cy = Math.max(0, ay - (hh - S.corner)); return cx && cy ? Math.hypot(cx, cy) < S.corner + m : ax < hw + m && ay < hh + m; };
      const mix = [0xf1efe6, 0x2c3e55, 0xf5c84c, 0x8a96a8];
      this.fans = K.crowd(this, this.rink, { x0: -hw - 300, x1: hw + 300, z0: -hh - 230, z1: hh + 170 }, 19, (x, y) => !inside(x, y), (x, y, p, q) => {
        const c = new THREE.Color(p < 0.55 ? (x < 0 ? RED : BLUE) : mix[Math.floor(q * 4)]);
        return c.multiplyScalar(Math.max(0.16, 0.62 - 0.0028 * Math.max(Math.abs(x) - hw, Math.abs(y) - hh, 0)));
      });
      this.shade(0, 0, hw * 1.15);
    }

    /** A little hockey player on a disc exactly as wide as their collision circle. */
    _skater(p) {
      const red = p.team === 'red', c = red ? RED : BLUE, deep = red ? 0x8e1e1e : 0x173f79, R = p.r;
      const mat = K.toon({ transparent: true }), root = new THREE.Group(), lean = new THREE.Group(), body = new THREE.Group();
      const disc = K.solid(tint(lathe([[0, 0], [R * 0.97, 0], [R, 0.8], [R, 2.6], [R * 0.93, 3.4], [0, 3.4]], 32), (x, y) => y > 3 ? c : deep), mat, this.line);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R * 0.93, 0.8, 8, 36).rotateX(Math.PI / 2).translate(0, 3.3, 0), new THREE.MeshBasicMaterial({ color: deep, transparent: true }));
      body.add(K.solid(merge([
        tint(lathe([[0, 3], [5.6, 3.2], [6.6, 6], [7.4, 11], [6.6, 15], [3.4, 17], [0, 17]], 18).scale(1.05, 1, 0.82), c),
        tint(lathe([[6.9, 7.2], [7.35, 7.6], [7.45, 9], [7.1, 9.4]], 18).scale(1.05, 1, 0.82), 0xffffff),
        tint(ball(6.2, 0, 21, 0).scale(1, 0.96, 1.04), (x, y, z) => z > 2.4 && y < 21.5 ? 0xf0c8a0 : c),
        tint(box(-4.6, 4.6, 20.4, 23, 4.2, 6.4), 0x1b2434), tint(box(-0.9, 0.9, 25.6, 27, -4.5, 4.5), 0xffffff),
        tint(rod([-6.8, 13.5, 1], [-4.4, 8, 7.5], 2.3), c), tint(rod([6.8, 13.5, 1], [5.6, 10.5, 6.5], 2.3), c), tint(ball(2.6, -4.2, 7.6, 8), 0x20283a), tint(ball(2.6, 5.4, 10.2, 7), 0x20283a),
        tint(rod([7.4, 13.5, 5], [-1.5, 1.6, 15], 0.85), 0xd9a25a), tint(box(-7.6, -0.4, 0.5, 3, 14.1, 15.6), 0x2a2320),
      ]), mat, this.line));
      lean.rotation.x = -0.34; lean.add(body); root.add(disc, rim, this.round(lean)); this.live.add(root);
      return { root, body, mat, rim, deep, yaw: red ? Math.PI / 2 : -Math.PI / 2 };
    }

    draw(r, rect, alpha, dt) {
      const w = r.world;
      if (w !== this.world) this._reset(r);
      this.over(rect, { tilt: 0.72 });
      const b = w.ball, bx = K.lerp(b.px, b.x, alpha), by = K.lerp(b.py, b.y, alpha), t = global.performance.now() / 1000;
      this.puck.position.set(bx, 0, by); this.puck.scale.set(b.r / 10, 1, b.r / 10);
      this.puck.rotation.y += Math.hypot(b.vx, b.vy) * dt * 1.4;
      const seen = new Set();
      w.players.forEach((p) => {
        seen.add(p.id);
        let a = this.actors.get(p.id);
        if (!a) this.actors.set(p.id, a = this._skater(p));
        const x = K.lerp(p.px, p.x, alpha), y = K.lerp(p.py, p.y, alpha), sp = Math.hypot(p.vx, p.vy), near = Math.hypot(bx - x, by - y) < 95;
        a.root.visible = true; a.root.position.set(x, 0, y);
        if (near) a.yaw = K.turn(a.yaw, Math.atan2(bx - x, by - y), dt * 9);
        else if (sp > 0.25) a.yaw = K.turn(a.yaw, Math.atan2(p.vx, p.vy), dt * 9);
        // Wind up while charging, then snap through the shot.
        const wind = p.inKick ? -0.5 - 0.5 * (p.charge || 0) : p.kickFlash > 0 ? 0.9 : 0;
        a.swing = K.lerp(a.swing || 0, wind, Math.min(1, dt * 18));
        a.body.rotation.y = a.yaw + a.swing; a.body.rotation.z = sp > 0.25 ? Math.sin(t * 9 + p.seat) * 0.06 : 0;
        const on = p.connected ? 1 : 0.45;
        a.mat.opacity = on; a.rim.material.opacity = on; a.rim.material.color.set(p.inKick ? 0xffffff : a.deep);
      });
      this.actors.forEach((a, id) => { if (!seen.has(id)) a.root.visible = false; });
      this.fans.position.y = r.flash > 0 ? Math.abs(Math.sin(t * 14)) * 7 * r.flash : 0;
      this.present();
    }
  }
  // ---- The lobby shows players as the very same model (see /shared/3d/stage3d.js) ----
  Nockey3D.figure = (p) => {
    const a = Nockey3D.prototype._skater.call({ line: K.outline(0.6), live: { add() {} }, round: (o) => o, unsmear() {} }, { team: p.raw.team, r: 15 }), holder = new THREE.Group(), body = new THREE.Group();
    a.body.parent.rotation.x = 0; a.root.scale.setScalar(3.7 / 27.5); body.add(a.root); holder.add(body);
    return { root: holder, body, head: new THREE.Group(), tall: 3.8, wide: 1.3 };
  };

  global.Nockey3D = Nockey3D;
})(window);
