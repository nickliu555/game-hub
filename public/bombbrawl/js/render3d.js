/* Bomb Brawl — 3D view (see /shared/3d/kit3d.js). One tile = one unit; render.js
 * still owns the effects, name tags and labels and draws them on top. */
(function (global) {
  'use strict';
  const K = global.Kit3D, BB = global.BombBrawl;
  if (!K) return;
  const { THREE, tint, merge, ball, box, post, rod, lathe, taper, block } = K;
  const TILE = BB.TILE, POW = BB.POW;
  const HARD_H = 0.66, SOFT_H = 0.6, LEAN = 0.42, DEATH_SEC = 1.4;   // characters lean back so the high camera sees their faces
  const YAW = [Math.PI, 0, -Math.PI / 2, Math.PI / 2];

  class BombBrawl3D extends K.View {
    constructor(canvas) {
      super(canvas);
      this.scene.background = new THREE.Color(0x0d0a22);
      this.light({ sky: 0xdcd8ff, ground: 0x5a4a78, hemi: 1.7, sun: 0xfff0d8, sunI: 2.3, rim: 0x8f7bff, rimI: 0.9 });
      this.board = new THREE.Group(); this.live = new THREE.Group();
      this.scene.add(this.board, this.live);
      this.line = K.outline(0.028);
      this.toon = K.toon(); this.gloss = K.shiny({ shininess: 90 });

      // Riveted steel pillars and nailed crates.
      const steel = merge([
        tint(block(0.98, HARD_H, 0.98, 0.12, 0.07), (x, y) => y > HARD_H - 0.03 ? 0x7c8ba6 : y > HARD_H - 0.09 ? 0x9fb0c9 : 0x465066),
        tint(block(0.62, 0.03, 0.62, 0.08, 0.012).translate(0, HARD_H, 0), 0x68768f),
        ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map((q) => tint(new THREE.SphereGeometry(0.05, 8, 5).scale(1, 0.6, 1).translate(q[0] * 0.38, HARD_H, q[1] * 0.38), 0xc3d0e4)),
      ]);
      const wood = (y0, y1, x0, x1, z0, z1, c) => tint(box(x0, x1, y0, y1, z0, z1), c);
      const t = SOFT_H, e = 0.45, f = 0.13, crate = [wood(0, t - 0.04, -0.41, 0.41, -0.41, 0.41, 0x9a5a30)];
      for (let i = -2; i <= 2; i++) if (i) crate.push(wood(t - 0.045, t - 0.03, i * 0.16 - 0.012, i * 0.16 + 0.012, -0.4, 0.4, 0x6b3a1c));
      [[-e, -e + f], [e - f, e]].forEach((q) => { crate.push(wood(t - 0.09, t, q[0], q[1], -e, e, 0xd08a50), wood(t - 0.09, t - 0.004, -e, e, q[0], q[1], 0xc47e45)); crate.push(wood(0, 0.12, q[0], q[1], -e, e, 0xa9683a), wood(0, 0.12, -e, e, q[0], q[1], 0xa9683a)); });
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach((q) => crate.push(wood(0, t - 0.01, q[0] * e - (q[0] > 0 ? f : 0), q[0] * e + (q[0] < 0 ? f : 0), q[1] * e - (q[1] > 0 ? f : 0), q[1] * e + (q[1] < 0 ? f : 0), 0xb87240)));
      crate.push(tint(box(-0.5, 0.5, -0.05, 0.05, 0.4, 0.43).rotateZ(0.42).translate(0, t / 2, 0), 0xc98149));
      this.hard = new K.Copies(this.board, steel, K.shiny({ shininess: 35 }), 400, { cast: true, receive: true });
      this.soft = new K.Copies(this.board, merge(crate), K.lam(), 400, { cast: true, receive: true });

      // Falling blocks in sudden death reuse the pillar.
      this.drop = new K.Copies(this.live, steel, this.hard.mesh.material, 60, { cast: true });

      // Bombs: glossy ball, owner's band, cap and rope.
      this.bombs = new K.Pool(this.live, () => {
        const g = new THREE.Group(), body = new THREE.MeshPhongMaterial({ color: 0x1a1730, shininess: 110, specular: 0xaaaaaa });
        const band = new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 60 });
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.36, 22, 16), body), r = new THREE.Mesh(new THREE.TorusGeometry(0.345, 0.04, 8, 28).rotateX(Math.PI / 2 - 0.5), band);
        const cap = new THREE.Mesh(merge([tint(post(0.11, 0.1, 0.1, 0, 0.33, 0), 0x9aa1ab), tint(rod([0, 0.42, 0], [0.08, 0.53, 0.02], 0.028), 0xd8b47a), tint(rod([0.08, 0.53, 0.02], [0.2, 0.57, 0.03], 0.028), 0xd8b47a)]), this.gloss);
        const spark = K.glow(0xffc04a, 0.6), core = K.glow(0xffffff, 0.25);
        spark.position.set(0.2, 0.58, 0.03); core.position.copy(spark.position);
        b.castShadow = true; b.add(new THREE.Mesh(b.geometry, this.line));
        const roll = new THREE.Group(); roll.add(b, r, cap); g.add(roll, spark, core);
        g.userData = { body, band, spark, core, roll };
        return this.round(g);
      });

      // Flames: three nested, additive shells.
      const pill = new THREE.SphereGeometry(0.5, 16, 12), soft = pill.attributes.position, fire = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
      // Square the ball off a little, so neighbouring flames join into one beam.
      for (let i = 0; i < soft.count; i++) { const e = (v) => Math.sign(v) * 0.5 * Math.pow(Math.abs(v) * 2, 0.55); soft.setXYZ(i, e(soft.getX(i)), soft.getY(i), e(soft.getZ(i))); }
      this.fire = [[0xff4a08, 0.75], [0xff9a1e, 0.8], [0xfff0b0, 0.9]].map((q, i) => new K.Copies(this.live, pill, fire(q[0], q[1]), 260, { order: 5 + i, colors: true }));
      this.lamps = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff8a30, 0, 7, 1.3); this.live.add(l); return l; });

      this.items = {};
      this.actors = new Map();
      this.sig = '';
    }

    _reset(r) {
      const w = r.world;
      this.world = w; this.sig = '';
      this.actors.forEach((a) => { this.live.remove(a.root, a.ghost); K.wipe(a.root); K.wipe(a.ghost); }); this.actors.clear();
      if (this.floor) { this.board.remove(this.floor); this.floor.material.map.dispose(); this.floor.material.dispose(); this.floor.geometry.dispose(); }
      const px = 72, map = K.canvasTex(w.W * px, w.H * px, (ctx) => {
        const q = K.rng(9);
        for (let y = 0; y < w.H; y++) for (let x = 0; x < w.W; x++) {
          ctx.fillStyle = (x + y) & 1 ? '#3d3a78' : '#343168'; ctx.fillRect(x * px, y * px, px, px);
          ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(x * px + 2, y * px + 2, px - 4, 3); ctx.fillRect(x * px + 2, y * px + 2, 3, px - 4);
          ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(x * px, y * px + px - 3, px, 3); ctx.fillRect(x * px + px - 3, y * px, 3, px);
          for (let i = 0; i < 4; i++) { ctx.fillStyle = 'rgba(0,0,0,0.07)'; ctx.fillRect(x * px + q() * px, y * px + q() * px, 5, 3); }
        }
      });
      this.floor = new THREE.Mesh(new THREE.PlaneGeometry(w.W, w.H).rotateX(-Math.PI / 2).translate(w.W / 2, 0, w.H / 2), new THREE.MeshLambertMaterial({ map }));
      this.floor.receiveShadow = true;
      this.board.add(this.floor);
      this.shade(w.W / 2, w.H / 2, Math.max(w.W, w.H) * 0.62);
    }

    _blocks(w) {
      let sig = '';
      for (let r = 0; r < w.H; r++) sig += w.grid[r].join('');
      if (sig === this.sig) return;
      this.sig = sig; this.hard.begin(); this.soft.begin();
      for (let r = 0; r < w.H; r++) for (let c = 0; c < w.W; c++) {
        const t = w.grid[r][c];
        if (t === TILE.HARD) this.hard.add(c + 0.5, 0, r + 0.5, 1);
        else if (t === TILE.SOFT) this.soft.add(c + 0.5, 0, r + 0.5, 1, 1, 1, ((r * 7 + c * 3) % 5 - 2) * 0.02);
      }
      this.hard.end(); this.soft.end();
    }

    /** Power-ups are chunky coins with the 2D icon on their face. */
    _coin(r, type) {
      const st = r.itemStyle(type), face = K.canvasTex(128, 128, (ctx) => {
        const g = ctx.createRadialGradient(52, 46, 6, 64, 64, 66); g.addColorStop(0, st.ring); g.addColorStop(0.6, st.bg); g.addColorStop(1, st.bg);
        ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128); r._itemIcon(ctx, type, 64, 64, 200, st.ring);
      });
      const g = new THREE.Group(), rim = new THREE.MeshPhongMaterial({ color: st.ring, shininess: 90, specular: 0x999999 });
      const edge = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.055, 10, 32).rotateX(Math.PI / 2), rim);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.33, 32).rotateX(-Math.PI / 2).translate(0, 0.03, 0), new THREE.MeshLambertMaterial({ map: face, emissive: 0xffffff, emissiveMap: face, emissiveIntensity: 0.35 }));
      edge.castShadow = disc.castShadow = true;
      const halo = K.glow(st.ring, 1.3); halo.material.opacity = 0.4;
      g.add(edge, disc, halo);
      return this.round(g);
    }

    _bomber(p) {
      const c = new THREE.Color(p.color), dark = c.clone().multiplyScalar(0.45).getHex(), hex = c.getHex(), pale = c.clone().lerp(new THREE.Color(0xffffff), 0.55).getHex();
      const mat = K.toon({ transparent: true }), root = new THREE.Group(), lean = new THREE.Group(), body = new THREE.Group();
      const add = (geo, parent, x, y, z) => { const m = K.solid(geo, mat, this.line); m.position.set(x || 0, y || 0, z || 0); (parent || body).add(m); return m; };
      add(merge([
        tint(lathe([[0, 0.1], [0.17, 0.11], [0.235, 0.18], [0.24, 0.28], [0.19, 0.4], [0.1, 0.45], [0, 0.45]], 18).scale(1, 1, 0.88), hex),
        tint(new THREE.TorusGeometry(0.232, 0.035, 8, 22).rotateX(Math.PI / 2).scale(1, 1.2, 0.9).translate(0, 0.21, 0), dark),
        tint(box(-0.05, 0.05, 0.17, 0.25, 0.19, 0.235), 0xffd23f),
      ]));
      const head = add(merge([
        tint(new THREE.SphereGeometry(0.31, 22, 16).scale(1, 0.94, 0.95), pale),
        tint(new THREE.SphereGeometry(0.3, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(1.05, 1.02, 1.0).translate(0, 0.005, -0.012), hex),
        tint(new THREE.SphereGeometry(0.25, 18, 12).scale(0.98, 0.62, 0.45).translate(0, -0.02, 0.2), 0x17132e),
        tint(rod([0, 0.28, 0], [0, 0.4, 0], 0.022), dark), tint(ball(0.07, 0, 0.44, 0), 0xffd23f),
        ...[-1, 1].map((s) => tint(ball(0.1).scale(0.45, 1, 1).translate(s * 0.31, -0.02, 0), dark)),
      ]), body, 0, 0.66, 0);
      const eyes = new THREE.Mesh(merge([-1, 1].map((s) => tint(ball(0.052).scale(0.8, 1.5, 0.5).translate(s * 0.095, -0.015, 0.305), 0xffffff))), K.flat({ transparent: true }));
      head.add(eyes);
      const foot = () => add(tint(ball(0.1).scale(0.95, 0.7, 1.35).translate(0, 0, 0.03), dark)), hand = () => add(tint(ball(0.078), pale));
      const a = { root, lean, body, head, eyes, mat, feet: [foot(), foot()], hands: [hand(), hand()], yaw: YAW[p.dir] || 0 };
      lean.add(body); root.add(lean); this.live.add(this.round(root));
      a.died = -1; a.ghost = this._spirit(pale); this.live.add(this.round(a.ghost));
      return a;
    }

    /** The little ghost that leaves a fallen bomber. */
    _spirit(pale) {
      const g = new THREE.Group(), n = new THREE.Group(), mat = K.toon({ transparent: true, color: new THREE.Color(pale).lerp(new THREE.Color(0xffffff), 0.55), emissive: pale, emissiveIntensity: 0.12 });
      const sheet = lathe([[0.27, 0], [0.28, 0.16], [0.28, 0.4], [0.24, 0.57], [0.14, 0.68], [0, 0.72]], 28), p = sheet.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.05) p.setY(i, 0.05 * Math.sin(Math.atan2(p.getX(i), p.getZ(i)) * 6));
      mat.side = THREE.DoubleSide;
      const sleepy = [-1, 1].flatMap((s) => [[-0.055, 0.475, -0.02, 0.45], [-0.02, 0.45, 0.02, 0.45], [0.02, 0.45, 0.055, 0.475]].map((q) => tint(rod([s * 0.095 + q[0], q[1], 0.265], [s * 0.095 + q[2], q[3], 0.265], 0.016, 5), 0x2a2550)));
      const face = new THREE.Mesh(merge([...sleepy, tint(ball(0.032).scale(1, 1.2, 0.5).translate(0, 0.35, 0.28), 0x2a2550)]), K.flat({ transparent: true }));
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.024, 8, 26).rotateX(Math.PI / 2 - 0.25).translate(0, 0.86, 0), new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true }));
      n.add(new THREE.Mesh(tint(sheet, 0xffffff), mat), ...[-1, 1].map((s) => new THREE.Mesh(tint(ball(0.07, s * 0.3, 0.34, 0.06), 0xffffff), mat)), face, halo);
      n.children.forEach((m) => { m.renderOrder = 9; });
      n.rotation.x = -LEAN; g.add(n); g.visible = false;
      g.userData = { mats: [mat, face.material, halo.material] };
      return g;
    }

    /** Caught in the blast: scorched black for a beat, crumble to ash, and the ghost drifts off. */
    _fall(a, p, r, real) {
      a.died = a.died < 0 ? 0 : a.died + real;
      const t = a.died, on = t < DEATH_SEC, g = a.ghost;
      a.root.visible = on; g.visible = on && t > 0.38;
      if (!on) return;
      const hit = K.clamp(t / 0.34, 0, 1), fall = K.clamp((t - 0.34) / 0.26, 0, 1), sink = fall * fall, gone = K.clamp((t - 0.75) / 0.3, 0, 1);
      const jolt = r.reduced ? 0 : (1 - hit) * Math.sin(t * 62), pop = r.reduced ? 0 : Math.sin(hit * Math.PI) * 0.16;
      a.root.position.set(p.x + jolt * 0.05, 0, p.y);
      a.body.rotation.y = K.turn(a.body.rotation.y, 0, real * 16); a.body.position.y = 0;   // face the camera
      const wide = (1 - pop * 0.5 + sink * 0.35) * (1 - gone);
      a.body.scale.set(Math.max(0.01, wide), Math.max(0.01, (1 + pop) * (1 - sink * 0.9) * (1 - gone)), Math.max(0.01, wide));
      a.head.rotation.z = sink * 0.5; a.head.position.y = 0.66 - sink * 0.2;
      a.feet.forEach((m, i) => m.position.set((i ? 1 : -1) * 0.12, 0.07, 0));
      a.hands.forEach((m, i) => m.position.set((i ? 1 : -1) * (0.29 + pop * 0.5), 0.3 + pop * 1.6, 0.05));
      const glow = Math.max(0, 1 - hit * 2.4);
      a.mat.color.setScalar(0.022); a.mat.emissive.setRGB(0.6 * glow, 0.18 * glow, 0.02 * glow);
      a.eyes.visible = fall < 0.5; a.eyes.scale.set(1.25, t > 0.17 && t < 0.24 ? 0.15 : 1.3, 1);   // two wide eyes blink out of the soot
      if (!g.visible) return;
      const u = K.clamp((t - 0.38) / (DEATH_SEC - 0.38), 0, 1), s = Math.min(1, u * 5), up = 1 - (1 - u) * (1 - u);
      g.position.set(p.x + (r.reduced ? 0 : Math.sin(u * 9) * 0.1), 0.2 + up * 1.9, p.y);
      g.scale.set(s * (0.8 + 0.2 * s), s * (1.25 - 0.25 * s), s * (0.8 + 0.2 * s));
      g.children[0].rotation.z = r.reduced ? 0 : Math.cos(u * 9) * 0.14;
      g.userData.mats.forEach((m) => { m.opacity = 0.95 * (1 - K.clamp((u - 0.6) / 0.4, 0, 1)); });
    }

    _pose(a, p, r, dt, real) {
      if (!p.alive) { this._fall(a, p, r, real); return; }
      if (a.died >= 0) { a.died = -1; a.ghost.visible = false; a.mat.color.setScalar(1); a.mat.emissive.set(0); a.eyes.visible = true; a.eyes.scale.set(1, 1, 1); }
      a.root.visible = true;
      const go = p.moving && !r.reduced, ph = p.walk * 7.5, sw = go ? Math.sin(ph) : 0, hop = go ? Math.abs(Math.sin(ph)) * 0.09 : 0;
      a.yaw = K.turn(a.yaw, YAW[p.dir] === undefined ? 0 : YAW[p.dir], dt * 14);
      a.root.position.set(p.x, 0, p.y); a.lean.rotation.x = -LEAN;
      a.body.rotation.y = a.yaw; a.body.position.y = hop;
      const breathe = go || r.reduced ? 1 : 1 + Math.sin(r.t * 2.6) * 0.025;
      a.body.scale.set(2 - breathe, breathe, 2 - breathe);
      a.head.rotation.z = sw * 0.06; a.head.position.y = 0.66 + (go ? Math.abs(Math.cos(ph)) * 0.02 : 0);
      a.feet.forEach((m, i) => { const q = i ? sw : -sw; m.position.set((i ? 1 : -1) * 0.12, 0.07 + Math.max(0, q) * 0.07, q * 0.14); });
      a.hands.forEach((m, i) => { const q = i ? -sw : sw; m.position.set((i ? 1 : -1) * 0.29, 0.3, 0.05 + q * 0.13); });
    }

    draw(r, rect, dt) {
      const w = r.world, t = r.t, now = global.performance.now();
      // Deaths play in real time, so the slow motion on the last one doesn't cut it short.
      const real = dt > 0 ? Math.min(0.05, (now - (this._now || now)) / 1000) : 0; this._now = now;
      if (w !== this.world) this._reset(r);
      this.over(rect, { tilt: 0.52 });
      this._blocks(w);

      Object.values(this.items).forEach((p) => p.begin());
      w.items.forEach((it) => {
        const pool = this.items[it.type] || (this.items[it.type] = new K.Pool(this.live, () => this._coin(r, it.type)));
        // What a fallen bomber drops pops up once they've crumbled, not on top of them.
        const from = w.players.find((p) => !p.alive && Math.floor(p.x) === it.c && Math.floor(p.y) === it.r), a = from && this.actors.get(from.id);
        const g = pool.next(), ph = t * 2.6 + it.r + it.c; g.scale.setScalar(a ? K.clamp((a.died - 0.5) / 0.18, 0.001, 1) : 1);
        g.position.set(it.c + 0.5, 0.26 + (r.reduced ? 0 : Math.sin(ph) * 0.06), it.r + 0.5);
        g.rotation.set(0.3 + (r.reduced ? 0 : Math.sin(ph * 0.8) * 0.16), 0, r.reduced ? 0 : Math.cos(ph * 0.7) * 0.2);
      });
      Object.values(this.items).forEach((p) => p.end());

      this.bombs.begin();
      w.bombs.forEach((b) => {
        const g = this.bombs.next(), u = g.userData, burned = K.clamp(1 - b.fuse / BB.FUSE_SEC, 0, 1), hot = K.clamp((burned - 0.76) / 0.24, 0, 1);
        const s = r.reduced ? 1 : 1 + 0.1 * Math.sin(t * (6 + burned * 22)), fl = 0.7 + 0.5 * Math.abs(Math.sin(t * (12 + burned * 30)));
        g.position.set(b.x, 0.36, b.y); g.scale.setScalar(s);
        u.body.color.set(0x1a1730).lerp(new THREE.Color(0xff3b30), hot * 0.8); u.body.emissive.setRGB(hot * 0.45, hot * 0.04, 0);
        u.band.color.set(b.color); u.spark.scale.setScalar(0.65 * fl); u.core.scale.setScalar(0.28 * fl);
        if (b.vx || b.vy) { u.roll.rotation.z -= b.vx * dt * 2.8; u.roll.rotation.x += b.vy * dt * 2.8; } else u.roll.rotation.set(0, 0, 0);
      });
      this.bombs.end();

      let lamp = 0;
      this.lamps.forEach((l) => { l.intensity = 0; });
      this.fire.forEach((f) => f.begin());
      w.flames.forEach((f) => {
        const grow = K.clamp((f.max - f.t) / 0.09, 0, 1), fade = K.clamp(f.t / (f.max * 0.55), 0, 1), arm = f.type === 'arm';
        const fl = r.reduced ? 1 : 0.88 + 0.16 * Math.sin(t * 31 + f.r * 5 + f.c * 3), end = f.cap ? 0.82 : 1.16;
        this.fire.forEach((c, i) => {
          const k = [1, 0.72, 0.42][i], long = arm ? grow * end : 0.95 * (0.6 + 0.4 * grow), wide = (arm ? 0.8 : 1) * ([0.72, 0.45, 0.15][i] + [0.28, 0.55, 0.85][i] * fade) * fl * k;   // the outer flame stays tile-sized while it can still hurt
          const col = this._fc || (this._fc = new THREE.Color()); col.setScalar(0.45 + 0.55 * fade);
          const lx = arm && f.axis === 'h' ? long : wide, lz = arm && f.axis !== 'h' ? long : wide;
          c.add(f.c + 0.5, 0.3, f.r + 0.5, lx * (arm ? 1.05 : 1.1), wide * (arm ? 0.9 : 1.25), lz * (arm ? 1.05 : 1.1), 0, col);
        });
        if (!arm && lamp < this.lamps.length) { const l = this.lamps[lamp++]; l.position.set(f.c + 0.5, 1.4, f.r + 0.5); l.intensity = 26 * fade; }
      });
      this.fire.forEach((f) => f.end());

      this.drop.begin();
      if (w.suddenDeath) w.sdPending.forEach((p) => { const k = K.clamp(1 - p.t / p.max, 0, 1); this.drop.add(p.c + 0.5, (1 - k * k) * 5, p.r + 0.5, 1, 1, 1, (1 - k) * 0.7); });
      this.drop.end();

      const seen = new Set();
      w.players.forEach((p) => {
        seen.add(p.id);
        let a = this.actors.get(p.id);
        if (!a) this.actors.set(p.id, a = this._bomber(p));
        this._pose(a, p, r, dt, real);
      });
      this.actors.forEach((a, id) => { if (!seen.has(id)) a.root.visible = a.ghost.visible = false; });
      this.present();
    }
  }
  // ---- The lobby shows players as the very same model (see /shared/3d/stage3d.js) ----
  BombBrawl3D.figure = (p) => {
    const a = BombBrawl3D.prototype._bomber.call({ line: K.outline(0.03), live: { add() {} }, round: (o) => o, unsmear() {}, _spirit: () => new THREE.Group() }, { color: p.color, dir: null }), holder = new THREE.Group();
    a.lean.rotation.set(0, 0, 0); a.root.scale.setScalar(3.7); holder.add(a.root);
    a.feet.forEach((m, i) => m.position.set((i ? 1 : -1) * 0.12, 0.07, 0));
    return { root: holder, body: a.body, head: a.head, headY: 0.66, tall: 4.3, tick(t, q) { const up = q.party || q.hop ? 1 : 0; a.up = K.lerp(a.up || 0, up, 0.18); a.hands.forEach((m, i) => m.position.set((i ? 1 : -1) * 0.29, 0.3 + a.up * 0.5 + Math.sin(t * 2 + q.phase + i) * 0.012, 0.05)); } };
  };

  global.BombBrawl3D = BombBrawl3D;
})(window);
