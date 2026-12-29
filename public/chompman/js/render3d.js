/* Chomp-Man — 3D view (see /shared/3d/kit3d.js). One tile = one unit, tile
 * centres at +0.5; render.js draws power auras, death sparks and names on top. */
(function (global) {
  'use strict';
  const K = global.Kit3D;
  if (!K) return;
  const { THREE, tint, merge, ball, box, rod, lathe } = K;
  const WALL_H = 0.55, LEAN = 0.5, TILT = 0.66;
  // Chompers are built facing +x and always show you their profile, turned a touch
  // toward the camera; going up or down they tip that way.
  const RIGHT = -0.3, LEFT = 0.3 - Math.PI;

  class ChompMan3D extends K.View {
    constructor(canvas) {
      super(canvas);
      this.scene.background = new THREE.Color(0x05051e);
      this.light({ sky: 0xdfe4ff, ground: 0x4a4a9a, hemi: 1.8, sun: 0xffffff, sunI: 2, rim: 0x7f8cff, rimI: 0.8 });
      this.maze = new THREE.Group(); this.live = new THREE.Group();
      this.scene.add(this.maze, this.live);
      this.line = K.outline(0.035, 0x0a0a1c);
      this.pellets = new K.Copies(this.live, new THREE.SphereGeometry(0.105, 10, 8), new THREE.MeshLambertMaterial({ color: 0xffdcae, emissive: 0xb0793a, emissiveIntensity: 0.7 }), 1200, { round: this });
      this.powers = new K.Pool(this.live, () => { const g = new THREE.Group(), m = K.solid(tint(new THREE.SphereGeometry(0.27, 18, 14), 0xffe3b8), K.shiny({ emissive: 0xff9a3a, emissiveIntensity: 0.45 }), this.line); g.add(m, K.glow(0xffb45a, 1.5)); return this.round(g); });

      this.fruit = K.solid(merge([
        tint(ball(0.21, -0.17, 0.2, 0.08), 0xff2f45), tint(ball(0.21, 0.17, 0.22, 0), 0xf02440),
        tint(rod([-0.17, 0.38, 0.06], [0.02, 0.72, -0.08], 0.028), 0x5c8a2a), tint(rod([0.17, 0.4, 0], [0.02, 0.72, -0.08], 0.028), 0x5c8a2a),
        tint(ball(0.13).scale(1.3, 0.35, 0.7).translate(0.16, 0.73, -0.08), 0x74b83a), tint(ball(0.05, -0.25, 0.33, 0.18), 0xffd0d6),
      ]), K.shiny({ shininess: 100 }), this.line);
      this.live.add(this.round(this.fruit));
      this.ghosts = []; this.actors = new Map();
    }

    _reset(r) {
      const b = this.boardRef = r.world.board; this.world = r.world;
      K.wipe(this.maze);
      this.actors.forEach((a) => { this.live.remove(a.root); K.wipe(a.root); }); this.actors.clear();
      this.ghosts.forEach((a) => { this.live.remove(a.root); K.wipe(a.root); }); this.ghosts = [];
      const wall = (y, x) => y >= 0 && x >= 0 && y < b.h && x < b.w && b.tiles[y][x] === 0;
      // Joined-up walls: a pad on every wall tile, bridged to its neighbors, with
      // a neon tube tracing the top.
      const body = [], neon = [], door = [], c1 = 0x1c1ca8, c2 = 0x2a2ad0;
      const part = (x0, x1, z0, z1) => body.push(tint(box(x0, x1, 0, WALL_H, z0, z1), (x, y) => y > WALL_H - 0.02 ? c2 : c1));
      for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
        const cx = x + 0.5, cz = y + 0.5;
        if (b.tiles[y][x] === 2) door.push(tint(box(x, x + 1, 0.14, 0.26, cz - 0.08, cz + 0.08), 0xff9edd));
        if (!wall(y, x)) continue;
        body.push(tint(new THREE.CylinderGeometry(0.33, 0.33, WALL_H, 14).translate(cx, WALL_H / 2, cz), (px, py) => py > WALL_H - 0.02 ? c2 : c1));
        const e = wall(y, x + 1), s = wall(y + 1, x), w = wall(y, x - 1), n = wall(y - 1, x);
        if (e) { part(cx, cx + 1, cz - 0.33, cz + 0.33); }
        if (s) { part(cx - 0.33, cx + 0.33, cz, cz + 1); }
        if (e && s && wall(y + 1, x + 1)) part(cx, cx + 1, cz, cz + 1);
        // Neon along every open edge, so solid blocks get an outline, not a grid.
        const t = WALL_H + 0.01, q = 0.3, tube = (a, d) => neon.push(tint(rod(a, d, 0.036, 6), 0x7f8cff));
        const x0 = w ? x : cx - q, x1 = e ? x + 1 : cx + q, z0 = n ? y : cz - q, z1 = s ? y + 1 : cz + q;
        if (!n) tube([x0, t, cz - q], [x1, t, cz - q]);
        if (!s) tube([x0, t, cz + q], [x1, t, cz + q]);
        if (!w) tube([cx - q, t, z0], [cx - q, t, z1]);
        if (!e) tube([cx + q, t, z0], [cx + q, t, z1]);
        if (n && w && !wall(y - 1, x - 1)) { tube([x, t, cz - q], [cx - q, t, cz - q]); tube([cx - q, t, y], [cx - q, t, cz - q]); }
        if (n && e && !wall(y - 1, x + 1)) { tube([cx + q, t, cz - q], [x + 1, t, cz - q]); tube([cx + q, t, y], [cx + q, t, cz - q]); }
        if (s && w && !wall(y + 1, x - 1)) { tube([x, t, cz + q], [cx - q, t, cz + q]); tube([cx - q, t, cz + q], [cx - q, t, y + 1]); }
        if (s && e && !wall(y + 1, x + 1)) { tube([cx + q, t, cz + q], [x + 1, t, cz + q]); tube([cx + q, t, cz + q], [cx + q, t, y + 1]); }
      }
      const walls = K.solid(merge(body), K.shiny({ shininess: 50, specular: 0x4444aa })); walls.receiveShadow = true;
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(b.w + 60, b.h + 60).rotateX(-Math.PI / 2).translate(b.w / 2, 0, b.h / 2), new THREE.MeshLambertMaterial({ color: 0x14143c }));
      floor.receiveShadow = true;
      this.maze.add(floor, walls, new THREE.Mesh(merge(neon), K.flat()));
      if (door.length) this.maze.add(new THREE.Mesh(merge(door), K.flat()));
      this.shade(b.w / 2, b.h / 2, Math.max(b.w, b.h) * 0.62);
    }

    _ghost() {
      const root = new THREE.Group(), lean = new THREE.Group(), turn = new THREE.Group(), mat = K.toon({ emissiveIntensity: 0.25 });
      const g = lathe([[0.4, 0.1], [0.42, 0.22], [0.42, 0.5], [0.39, 0.68], [0.3, 0.83], [0.16, 0.92], [0, 0.94]], 32), p = g.attributes.position;
      // Wavy hem.
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 0.15) p.setY(i, 0.1 + 0.075 * Math.sin(Math.atan2(p.getX(i), p.getZ(i)) * 7));
      const body = K.solid(tint(g, 0xffffff), mat, this.line); mat.side = THREE.DoubleSide;
      const eyes = new THREE.Group(), whites = new THREE.Mesh(merge([-1, 1].map((s) => tint(ball(0.125).scale(0.9, 1.15, 0.7).translate(s * 0.155, 0.6, 0.33), 0xffffff))), K.lam({ emissive: 0x888888 }));
      const pupils = new THREE.Mesh(merge([-1, 1].map((s) => tint(ball(0.062).translate(s * 0.155, 0.6, 0.41), 0x1c1cb0))), K.flat());
      eyes.add(whites, pupils);
      const scared = new THREE.Mesh(merge([...[-1, 1].map((s) => tint(ball(0.052).translate(s * 0.14, 0.64, 0.38), 0xffffff)), ...[0, 1, 2, 3, 4, 5].map((i) => { const X = (k) => -0.24 + k * 0.08, Y = (k) => k % 2 ? 0.46 : 0.38; return tint(rod([X(i), Y(i), 0.41 - Math.abs(i - 2.5) * 0.02], [X(i + 1), Y(i + 1), 0.41 - Math.abs(i - 2.5) * 0.02], 0.022, 5), 0xffffff); })]), K.flat());
      turn.add(body); lean.add(turn, eyes, scared); lean.rotation.x = -LEAN; root.add(lean); this.live.add(this.round(root));
      return { root, lean, body, eyes, pupils, scared, mat };
    }

    /** A round little fellow: a ball in two halves that open like a mouth, with big shiny eyes and rosy cheeks. */
    _chomper(p) {
      const root = new THREE.Group(), lean = new THREE.Group(), roll = new THREE.Group(), turn = new THREE.Group();
      const mat = K.toon({ transparent: true, color: p.color }), inside = new THREE.MeshLambertMaterial({ color: new THREE.Color(p.color).multiplyScalar(0.3), side: THREE.DoubleSide, transparent: true }), flat = K.flat({ transparent: true });
      const jaws = [1, -1].map((s) => {
        const j = new THREE.Group(), shell = K.solid(tint(new THREE.SphereGeometry(1, 30, 14, 0, Math.PI * 2, s > 0 ? 0 : Math.PI / 2, Math.PI / 2), 0xffffff), mat, this.line);
        j.add(shell, new THREE.Mesh(new THREE.CircleGeometry(0.985, 30).rotateX(-Math.PI / 2), inside)); turn.add(j); return j;
      });
      // A shallow button set into the ball; `up` and `side` are angles from the way it faces.
      const button = (rad, up, side, k, tall) => ball(rad).scale(0.25, tall || 1, 1).translate(k, 0, 0).rotateZ(up).rotateY(-side);
      const eyes = new THREE.Mesh(merge([-1, 1].flatMap((s) => [
        tint(button(0.31, 0.7, s * 0.85, 0.95, 1.15), 0xffffff), tint(button(0.215, 0.69, s * 0.8, 1.005, 1.15), 0x1b1720),
        tint(button(0.08, 0.79, s * 0.88, 1.055), 0xffffff), tint(button(0.04, 0.6, s * 0.72, 1.055), 0xffffff)])), flat);
      jaws[0].add(new THREE.Mesh(merge([-1, 1].map((s) => tint(button(0.15, 0.17, s * 1.3, 0.98, 0.75), 0xff8fa8))), flat));
      jaws[1].add(new THREE.Mesh(tint(ball(1).scale(0.36, 0.1, 0.3).translate(0.5, 0, 0), 0xff8fa8), flat));
      turn.add(eyes); roll.add(turn); lean.add(roll); lean.rotation.x = -0.95; root.add(lean); this.live.add(this.round(root));
      return { root, roll, turn, jaws, mat, inside, eyes, side: RIGHT, yaw: null, tip: 0 };
    }

    /**
     * The classic end: from facing up, the mouth opens right round until there's nothing
     * left. gap is how far each lip has swung from where the mouth points, 0 to π.
     */
    _fold(a, gap) {
      if (!a.fold) {
        const shell = K.solid(tint(new THREE.SphereGeometry(1, 40, 18), 0xffffff), a.mat, this.line), lips = [1, -1].map(() => new THREE.Mesh(new THREE.CircleGeometry(0.985, 24, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2), a.inside)), g = new THREE.Group();
        g.add(shell, ...lips); a.turn.add(g); a.fold = { g, geo: shell.geometry, lips };
      }
      const f = a.fold, p = f.geo.attributes.position, n = f.geo.attributes.normal, uv = f.geo.attributes.uv, span = 2 * (Math.PI - gap);
      for (let i = 0; i < p.count; i++) { const t = gap + uv.getX(i) * span, v = (1 - uv.getY(i)) * Math.PI, q = Math.sin(v); p.setXYZ(i, q * Math.cos(t), q * Math.sin(t), Math.cos(v)); n.setXYZ(i, p.getX(i), p.getY(i), p.getZ(i)); }
      p.needsUpdate = n.needsUpdate = true; f.lips[0].rotation.z = gap; f.lips[1].rotation.z = -gap;
    }

    draw(r, rect, dt) {
      const w = r.world, b = w.board, ac = w.animClock != null ? w.animClock : w.now;
      if (b !== this.boardRef || w !== this.world) this._reset(r);
      this.tilted(b.w, b.h, TILT, r.cssW, r.cssH, 1.3);

      this.pellets.begin();
      b.pellets.forEach((key) => { const i = key.indexOf(','); this.pellets.add(+key.slice(i + 1) + 0.5, 0.2, +key.slice(0, i) + 0.5, 1); });
      this.pellets.end();
      this.powers.begin();
      b.powerPellets.forEach((key) => { const i = key.indexOf(','), g = this.powers.next(); g.position.set(+key.slice(i + 1) + 0.5, 0.32 + 0.05 * Math.sin(ac * 4), +key.slice(0, i) + 0.5); g.scale.setScalar(0.8 + 0.25 * Math.sin(ac * 6)); });
      this.powers.end();
      this.fruit.visible = !!w.fruit;
      if (w.fruit) { this.fruit.position.set(w.fruit.c + 0.5, 0.06 + 0.05 * Math.sin(ac * 3), w.fruit.r + 0.55); this.fruit.rotation.set(-0.35, Math.sin(ac * 1.7) * 0.5, 0); }

      const flash = typeof w.flashSec === 'function' ? w.flashSec() : 2, left = w.frightUntil - ac;
      w.ghosts.forEach((g, i) => {
        const a = this.ghosts[i] || (this.ghosts[i] = this._ghost()), fright = g.state === 'frightened', eyes = g.state === 'eyes', white = fright && left < flash && Math.floor(ac * 6) % 2 === 0;
        a.root.visible = true; a.body.visible = !eyes; a.eyes.visible = !fright; a.scared.visible = fright;
        a.root.position.set(g.x + 0.5, 0.05 + 0.04 * Math.sin(ac * 5 + i * 1.6), g.y + 0.62);
        a.mat.color.set(fright ? (white ? 0xffffff : 0x2b2bff) : g.color); a.mat.emissive.set(fright && !white ? 0x2020ff : g.color);
        a.scared.material.color.set(white ? 0xff2f45 : 0xffffff);
        const d = g.dirIdx >= 0 ? g.dirIdx : 3; // eyes glance where they're heading; the face stays toward you
        a.eyes.rotation.y = K.lerp(a.eyes.rotation.y, d === 2 ? -0.5 : d === 3 ? 0.5 : 0, Math.min(1, dt * 12));
        a.pupils.position.y = K.lerp(a.pupils.position.y, d === 0 ? 0.05 : d === 1 ? -0.05 : 0, Math.min(1, dt * 12));
        a.body.rotation.y = Math.sin(ac * 6 + i) * 0.12;
        a.lean.rotation.z = fright ? Math.sin(ac * 22 + i) * 0.05 : 0;
      });
      for (let i = w.ghosts.length; i < this.ghosts.length; i++) this.ghosts[i].root.visible = false;

      const DEATH = (global.ChompMan && global.ChompMan.DEATH_ANIM_SEC) || 0.9, seen = new Set();
      w.players.forEach((p) => {
        seen.add(p.id);
        let a = this.actors.get(p.id);
        if (!a) this.actors.set(p.id, a = this._chomper(p));
        const die = p.alive ? 0 : p.dying != null ? (w.now - p.dying) / DEATH : 1;
        a.root.visible = p.alive || (die >= 0 && global.ChompManRender.gone(die) < 1);
        if (!a.root.visible) return;
        const face = p.facing != null ? p.facing : p.dirIdx >= 0 ? p.dirIdx : 3, R = 0.44 * (p.alive && p.powered ? 1.5 : 1);
        const open = p.alive ? 0.06 + 0.42 * Math.abs(Math.sin(p.mouth || 0)) : 0.1, gap = p.alive ? 0 : 0.1 + (Math.PI - 0.1) * global.ChompManRender.gone(die);
        if (face === 3) a.side = RIGHT; else if (face === 2) a.side = LEFT;
        const yaw = p.alive ? a.side : a.side === RIGHT ? 0 : -Math.PI, tip = (!p.alive ? Math.PI / 2 : face === 0 ? 1.35 : face === 1 ? -1.35 : 0) * (a.side === RIGHT ? 1 : -1), k = Math.min(1, dt * 16);
        a.yaw = a.yaw === null ? yaw : K.lerp(a.yaw, yaw, k); a.tip = K.lerp(a.tip, tip, k);
        a.turn.rotation.y = a.yaw; a.roll.rotation.z = a.tip;
        a.jaws[0].rotation.z = open; a.jaws[1].rotation.z = -open; a.eyes.rotation.z = p.alive ? open * 0.5 : gap;
        if (!p.alive) this._fold(a, gap);
        a.jaws.forEach((j) => { j.visible = p.alive; }); if (a.fold) a.fold.g.visible = !p.alive;
        a.root.scale.setScalar(Math.max(0.01, R)); a.root.position.set(p.x + 0.5, Math.max(0.05, R * 0.9), p.y + 0.5);
        // End-of-power blink, on the same beat as the 2D view.
        let on = 1;
        if (p.alive && p.powered && !w.settleFreeze) { const rem = p.poweredEnd - ac; if (rem < flash) on = Math.floor(ac * (rem < 1 ? 14 : 8)) % 2 === 0 ? 1 : 0.25; }
        a.mat.opacity = on; a.inside.opacity = on; a.eyes.material.opacity = p.alive ? on : Math.max(0, Math.min(1, (1.5 - gap) * 2)); a.eyes.visible = a.eyes.material.opacity > 0;
        a.mat.emissive.set(p.powered && p.alive ? p.color : 0); a.mat.emissiveIntensity = 0.3;
      });
      this.actors.forEach((a, id) => { if (!seen.has(id)) a.root.visible = false; });
      this.present();
    }
  }
  // ---- The lobby shows players as the very same model (see /shared/3d/stage3d.js) ----
  ChompMan3D.figure = (p) => {
    const a = ChompMan3D.prototype._chomper.call({ line: K.outline(0.025, 0x0a0a1c), live: { add() {} }, round: (o) => o, unsmear() {} }, { color: p.color }), holder = new THREE.Group(), body = new THREE.Group(), lean = a.root.children[0];
    lean.rotation.set(0, 0, 0); a.turn.rotation.y = -1.05; a.root.scale.setScalar(1.45); a.root.position.y = 1.5; body.add(a.root); holder.add(body);
    return { root: holder, body, head: new THREE.Group(), tall: 3.1, tick(t, q) { const open = 0.07 + (q.party ? 0.42 : 0.16) * Math.abs(Math.sin(t * (q.party ? 7 : 1.8) + q.phase)); a.jaws[0].rotation.z = open; a.jaws[1].rotation.z = -open; a.eyes.rotation.z = open * 0.5; } };
  };

  global.ChompMan3D = ChompMan3D;
})(window);
