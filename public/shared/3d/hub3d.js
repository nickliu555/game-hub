/* Game Hub — the game shelf (needs kit3d.js and models3d.js).
 *
 * The hub's own page lays everything out; this draws wooden shelves behind it and stands every
 * game's model on them. One unit is one CSS pixel and the plane at z = 0 lands exactly on the
 * page (an off-centre lens, with the eye above the top shelf), so the names printed on the front
 * of each shelf stay ordinary text. Without WebGL, or in a narrow window, the page keeps its icons.
 */
(function (global) {
  'use strict';
  const K = global.Kit3D, M = global.Models3D;
  if (!K || !M || !global.WebGLRenderingContext) return;
  const { THREE, tint, merge } = K, lerp = K.lerp, NARROW = 760, BACK = -250, STAND = -118;
  const GLOW = { Social: 0xff6fa5, Arcade: 0x3fd0ff, Strategy: 0xffb43d };
  const calm = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const ease = (k) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;

  function wood() {
    const t = K.canvasTex(1024, 256, (c) => {
      const q = K.rng(12); c.fillStyle = '#a8693a'; c.fillRect(0, 0, 1024, 256);
      for (let i = 0; i < 90; i++) { const y = q() * 256, a = (q() - 0.5) * 18; c.strokeStyle = 'rgba(' + (q() > 0.5 ? '70,34,12,' : '224,160,98,') + (0.05 + q() * 0.13) + ')'; c.lineWidth = 0.6 + q() * 2.6; c.beginPath(); c.moveTo(0, y); c.bezierCurveTo(340, y + a, 680, y - a, 1024, y); c.stroke(); }
    }, true);
    t.repeat.set(1 / 900, 1 / 230); return t;
  }
  /** Lay a picture across a shape by position, so grain runs the same way on boards of any length. */
  function byPlace(g) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) + p.getZ(i) * 0.37, p.getY(i) + p.getZ(i)); return g; }

  class Shelf {
    /** games: the list; cards: id -> the page's card element; page: the element holding them all. */
    constructor(canvas, page, games, cards) {
      Object.assign(this, { canvas, page, games, cards, items: new Map(), rows: [], t: 0, last: 0, raf: 0, hot: null, picked: null, look: 0, lookTo: 0, sharp: 1, n: 0, slow: 0 });
      const gl = this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap;
      const s = this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(); this.env = M.studio(gl);
      s.background = new THREE.Color(0x131c2b);
      this.sun = new THREE.DirectionalLight(0xfff1dd, 2.0); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); const rim = new THREE.DirectionalLight(0x9fc4ff, 0.7); rim.position.set(4, 2, -3);
      s.add(new THREE.HemisphereLight(0xf2f5ff, 0x5a4a52, 1.35), this.sun, this.sun.target, rim);
      this.shelf = new THREE.Group(); this.front = new THREE.Group(); s.add(this.shelf, this.front);
      this.oak = new THREE.MeshStandardMaterial({ map: wood(), roughness: 0.62, metalness: 0, envMap: this.env, envMapIntensity: 0.35 });
      const paper = K.canvasTex(256, 256, (c) => { c.fillStyle = '#24344f'; c.fillRect(0, 0, 256, 256); [0, 128].forEach((x, i) => { c.fillStyle = i ? '#273957' : '#213048'; c.fillRect(x, 0, 128, 256); c.fillStyle = 'rgba(255,255,255,0.035)'; c.fillRect(x, 0, 3, 256); }); }, true);
      this.wall = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshLambertMaterial({ map: paper })); this.wall.receiveShadow = true; s.add(this.wall);
      // In front of the shelves while one game is being looked at.
      this.veil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })); this.halo = K.glow(0xffffff, 1); this.halo.material.opacity = 0; this.veil.visible = this.halo.visible = false; s.add(this.veil, this.halo);

      games.forEach((g, i) => this.items.set(g.id, this._item(g, i)));
      this.mark = M.build('hub', this.env); this.front.add(this.mark);
      global.addEventListener('pointermove', (e) => { this.lookTo = (e.clientX / innerWidth - 0.5) * 2; });
      document.addEventListener('visibilitychange', () => this.wake());
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.wake(); }); canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.wake(); });
      new ResizeObserver(() => this.wake(true)).observe(page); global.addEventListener('resize', () => this.wake(true));
      this.wake(true);
    }
    get on() { return !this.lost && innerWidth >= NARROW; }

    /** A game's model on a little stand in the game's color. */
    _item(g, i) {
      const root = new THREE.Group(), model = M.build(g.id, this.env), turn = new THREE.Group(), c = new THREE.Color(g.color || '#666'), hsl = c.getHSL({});
      c.setHSL(hsl.h, Math.min(0.8, hsl.s * 0.9 + 0.1), Math.max(0.42, Math.min(0.56, hsl.l + 0.2)));
      turn.add(model); const b = new THREE.Box3().setFromObject(model, true); model.position.y -= b.min.y; model.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
      const base = new THREE.Mesh(tint(new THREE.CylinderGeometry(0.92, 1.0, 0.16, 56).translate(0, 0.08, 0), c.getHex()), M.gloss(this.env, { roughness: 0.4 })); base.castShadow = base.receiveShadow = true;
      turn.position.y = 0.2; root.add(base, turn); this.shelf.add(root);
      return { id: g.id, color: c, root, turn, i, tall: b.max.y - b.min.y, hot: 0, spin: 0, out: 0, at: { x: 0, y: 0, s: 1 } };
    }

    /** Read where the page put everything and build the shelves to match. */
    layout() {
      const W = innerWidth, H = innerHeight, top = this.page.getBoundingClientRect().top; this.W = W; this.H = H;
      this.D = Math.max(H * 2.3, W * 1.25); this.eye = H * 0.5 + 150;
      this.page0 = top;
      const lines = new Map(), y = (py) => H / 2 - py;
      this.items.forEach((q) => {
        const card = this.cards[q.id], slot = card.querySelector('.game-tile').getBoundingClientRect(), tag = card.querySelector('.game-info').getBoundingClientRect(), k = Math.round(tag.top - top);
        if (!lines.has(k)) lines.set(k, { x0: 1e9, x1: -1e9, top: y(tag.top), low: y(tag.bottom), head: y(slot.top), cat: card.closest('.shelf').dataset.category });
        const l = lines.get(k); l.x0 = Math.min(l.x0, slot.left - W / 2); l.x1 = Math.max(l.x1, slot.right - W / 2);
        // Set back on the board, so it's drawn slightly smaller and nearer the middle: allow for both.
        const back = (this.D - STAND) / this.D, lift = (this.eye - l.top) * (1 - 1 / back), tall = Math.max(60, slot.height - lift - 10);
        q.at = { x: (slot.left + slot.width / 2 - W / 2) * back, y: l.top, s: Math.min(tall * 0.88 / (q.tall + 0.2), slot.width * 0.36) * back };
      });
      const rows = Array.from(lines.values()).sort((a, b) => b.top - a.top), key = rows.map((r) => [r.x0, r.x1, r.top, r.low].map(Math.round).join()).join('|') + W + 'x' + H + '@' + top;
      if (key === this.key) return; this.key = key;
      this.rows.forEach((o) => { this.shelf.remove(o); o.traverse((m) => { if (m.geometry) m.geometry.dispose(); if (m.material && m.material !== this.oak) m.material.dispose(); }); }); this.rows = [];
      const put = (o) => { this.shelf.add(o); this.rows.push(o); return o; }, solid = (g) => { const m = new THREE.Mesh(byPlace(g), this.oak); m.castShadow = m.receiveShadow = true; return put(m); };
      const x0 = Math.min(...rows.map((r) => r.x0)) - 14, x1 = Math.max(...rows.map((r) => r.x1)) + 14, wide = x1 - x0, mid = (x0 + x1) / 2;
      rows.forEach((r) => {
        solid(M.rbox(wide, r.top - r.low, 236, 9, 8).translate(mid, (r.top + r.low) / 2, -118));
        const h = r.head - r.top + 90, glow = put(new THREE.Mesh(new THREE.PlaneGeometry(wide * 1.12, h * 1.5), new THREE.MeshBasicMaterial({ map: this._wash(), color: GLOW[r.cat] || 0x8fb4ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }))); glow.position.set(mid, r.top + h * 0.42, BACK + 4);
      });
      const low = rows[rows.length - 1].low, up = rows[0].head + 22;
      [x0 - 13, x1 + 13].forEach((x) => solid(M.rbox(30, up - low + 26, 244, 9, 8).translate(x, (up + low) / 2 - 13 + 13, -118)));
      const sun = this.sun, c = sun.shadow.camera, half = Math.max(W, up - low, H) * 0.62; sun.target.position.set(0, (up + low) / 2, -100); sun.position.set(-0.34, 0.8, 1).normalize().multiplyScalar(half * 3).add(sun.target.position); sun.target.updateMatrixWorld();
      c.left = c.bottom = -half; c.right = c.top = half; c.near = half; c.far = half * 5; c.updateProjectionMatrix(); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 1.2;
      this.wall.position.set(0, (up + low) / 2, BACK); this.wall.scale.set(W * 1.7, (up - low) + H * 2.4, 1); this.wall.material.map.repeat.set(W * 1.7 / 190, 1);
    }
    // Opaque on purpose: Safari leaves colored specks in faint see-through pictures.
    _wash() { return this.wash || (this.wash = K.canvasTex(256, 256, (c) => { const g = c.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, '#dedede'); g.addColorStop(0.5, '#929292'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, 256, 256); }, true)); }

    // ---- What the page tells it ----
    /** The game being pointed at, or null. */
    point(id) { const q = this.items.get(id); if (q && this.hot !== id && !calm) q.spin += Math.PI * 2; this.hot = id; this.wake(); }
    /** Bring a game forward, or put it back with null. */
    open(id) { this.picked = id; const q = this.items.get(id); if (q) { this.veil.material.color.copy(q.color).multiplyScalar(0.2); this.halo.material.color.copy(q.color).lerp(new THREE.Color(0xffffff), 0.25); } this.wake(); }

    wake(relay) {
      document.body.classList.toggle('h3', this.on); this.canvas.hidden = !this.on;
      if (!this.on || document.hidden) return;
      if (relay) this.stale = true;
      if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame((n) => this.frame(n)); }
    }
    frame(now) {
      this.raf = 0; if (!this.on || document.hidden) return;
      const gap = now - this.last, dt = Math.min(0.05, gap / 1000); this.last = now;
      // Struggling to keep up: draw fewer pixels, then refresh the shadows less often.
      if (this.shown && gap < 400) { this.n++; if (gap > 26) this.slow++; if (this.n >= 90) { if (this.slow > 30 && this.sharp > 0.55) this.sharp *= 0.8; this.n = this.slow = 0; } }
      this.gl.shadowMap.autoUpdate = this.sharp > 0.7 || this.n % 3 === 0;
      this.draw(dt); this.raf = requestAnimationFrame((n) => this.frame(n));
    }
    draw(dt) {
      if (this.stale) { this.stale = false; this.layout(); }
      const { W, H, D, gl, cam } = this, k = Math.min(1, dt * 11), d = Math.min(2, global.devicePixelRatio || 1, Math.sqrt(2.6e6 / (W * H))) * this.sharp;
      if (this.px !== W * d || this.py !== H * d) { this.px = W * d; this.py = H * d; gl.setPixelRatio(d); gl.setSize(W, H, false); }
      this.t += dt; const t = calm ? 0 : this.t, scroll = this.page0 - this.page.getBoundingClientRect().top; this.shelf.position.y = scroll; this.wall.position.y = this.shelf.position.y;
      this.look = lerp(this.look, calm ? 0 : this.lookTo, Math.min(1, dt * 4)); const ex = this.look * 90, ey = this.eye;
      cam.position.set(ex, ey, D); const n = D * 0.25, f = n / D; cam.near = n; cam.projectionMatrix.makePerspective((-W / 2 - ex) * f, (W / 2 - ex) * f, (H / 2 - ey) * f, (-H / 2 - ey) * f, n, D * 2.2); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.updateMatrixWorld();

      let veil = 0;
      this.items.forEach((q) => {
        const on = this.hot === q.id && !this.picked; q.hot = lerp(q.hot, on ? 1 : 0, k); q.out = Math.max(0, Math.min(1, q.out + (this.picked === q.id ? dt * 1.9 : -dt * 2.4))); if (calm) q.out = this.picked === q.id ? 1 : 0;
        const e = ease(q.out), left = q.spin * Math.min(1, dt * 5); q.spin -= left; q.angle = (q.angle || 0) + left; veil = Math.max(veil, e);
        // Out in front: large, over on the left, clear of the page's panel.
        const z = D * 0.3, near = (D - z) / D, size = Math.min(H * 0.56 / (q.tall + 0.3), W * 0.17), hx = (-W * 0.235) * near + ex * (1 - near), hy = ey + (-H * 0.25 - ey) * near - scroll, s = q.at.s * (1 + 0.13 * q.hot);
        q.root.position.set(lerp(q.at.x, hx, e), lerp(q.at.y, hy, e) + Math.sin(e * Math.PI) * H * 0.05, lerp(STAND + 26 * q.hot, z, e)); q.root.scale.setScalar(lerp(s, size * near, e));
        q.turn.position.y = 0.2 + 0.2 * q.hot + 0.12 * e * (1 + Math.sin(t * 1.7)); q.turn.rotation.y = q.angle + Math.sin(t * 0.55 + q.i * 1.7) * 0.2 * (1 - e) + (calm ? 0 : e * (Math.sin(t * 0.8) * 0.65));
      });
      this.veil.visible = this.halo.visible = veil > 0.001;
      if (veil > 0.001) { const z = D * 0.16, m = (D - z) / D; this.veil.position.set(0, 0, z); this.veil.scale.set(W * 2, H * 2.4, 1); this.veil.material.opacity = 0.94 * veil; this.halo.position.set(-W * 0.235 * m, ey + (H * 0.02 - ey) * m, z + 4); this.halo.scale.setScalar(H * 1.15 * m); this.halo.material.opacity = 0.42 * veil; }
      // The page's own mark, in the round.
      const r = document.querySelector('.hub-mark').getBoundingClientRect(); this.mark.visible = r.bottom > 0; this.mark.position.set(r.left + r.width / 2 - W / 2, H / 2 - (r.top + r.height / 2), 0); this.mark.scale.setScalar(r.height * 0.46); this.mark.rotation.y = Math.sin(t * 0.8) * 0.4;
      gl.render(this.scene, cam);
      if (!this.shown) { this.shown = true; document.body.classList.add('h3-ready'); if (this.onready) this.onready(); }
    }
  }
  global.Hub3D = { start(canvas, page, games, cards) { try { return new Shelf(canvas, page, games, cards); } catch (e) { console.warn('3D is not available here, keeping the plain page.', e); document.body.classList.remove('h3'); canvas.hidden = true; return null; } } };
})(window);
