/* Game Hub — the 3D stage: a world with every player standing in it (needs kit3d.js,
 * models3d.js and cast3d.js).
 *
 * Every game's lobby uses it, and so do the games that are mostly words: the world is
 * 3D and the words stay ordinary page elements on top, pinned to spots in the world.
 *
 * SCENES[game id] describes a game (see worlds3d.js and each game's scene3d.js):
 *   { accent, deep, ink: colors of the lobby's main button,
 *     world(S), hero(S): the centerpiece shown in the lobby,
 *     cast(line, player, i): a character from Cast3D, color(player, i),
 *     cam: { x, y, z, tx, ty, tz },
 *     game(S): the rest of the game, for games played on the stage: { views: screens that show
 *       the world, dim: the ones that dim it, on(kind, data, now), leave(): back to the lobby } }
 *
 * Stage3D.start(id) puts it behind the page and returns null without WebGL, in which
 * case the page's own 2D lobby and views simply stay as they are.
 */
(function (global) {
  'use strict';
  const K = global.Kit3D, M = global.Models3D, C = global.Cast3D;
  if (!K || !M || !C) { global.Stage3D = { SCENES: {}, start: () => null }; return; }
  const { THREE, tint, merge, clamp, lerp } = K, TAU = Math.PI * 2;
  const COLORS = ['#ff5d73', '#4da3ff', '#ffc53d', '#3ecf8e', '#b57bff', '#ff8f3d', '#2fd3d9', '#ff7ec2', '#a4d63a', '#8c9bff', '#f2a7a0', '#d0b48a'];
  const ease = {
    io: (k) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2, out: (k) => 1 - Math.pow(1 - k, 3), in: (k) => k * k, line: (k) => k,
    back: (k) => 1 + 2.4 * Math.pow(k - 1, 3) + 1.4 * Math.pow(k - 1, 2),
    drop: (k) => k < 0.62 ? Math.pow(k / 0.62, 2) : 1 - 0.13 * (1 - Math.pow((k - 0.81) / 0.19, 2)),
  };
  // Scenes are laid out for a picture this many times as wide as it is tall; on anything
  // squarer (fullscreen has no top bar) the camera steps back so the sides still fit.
  const SHAPE = 1.92;
  const V = new THREE.Vector3(), W = new THREE.Vector3();
  const SCENES = {};

  class Stage extends K.View {
    constructor(canvas, labels) {
      super(canvas);
      this.labels = labels;
      this.world = new THREE.Group(); this.live = new THREE.Group(); this.scene.add(this.world, this.live);
      this.line = K.outline(0.02, 0x2a1712); this.line.userData.shared = true;
      this.env = M.studio(this.gl);
      this.t = 0; this.tweens = []; this.ticks = []; this.bits = []; this.tags = new Set();
      this.people = new Map(); this.seen = 0;
      this.leaving = new Set();
      this.pose = { x: 0, y: 5, z: 16, tx: 0, ty: 2.8, tz: 0, sx: 0 };
      this.names = true; this.nameRoom = 0;
      this.calm = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
      this.confetti = new K.Copies(this.live, tint(new THREE.BoxGeometry(1, 1, 0.12), 0xffffff), K.lam(), 500, { colors: true });
    }
    gloss(o) { return M.gloss(this.env, o); }
    metal(o) { return M.metal(this.env, o); }
    /** Scenery (or, with a parent, part of something). */
    add(geo, mat, parent) { const m = new THREE.Mesh(geo, mat || K.toon()); m.castShadow = m.receiveShadow = true; (parent || this.world).add(m); return m; }
    sky(stops) { this.scene.background = K.canvasTex(16, 512, (c) => { const g = c.createLinearGradient(0, 0, 0, 512); stops.forEach((s) => g.addColorStop(s[0], s[1])); c.fillStyle = g; c.fillRect(0, 0, 16, 512); }); }

    // ---------------- Clock ----------------
    /** o: { delay, ease, key } — starting something with a key drops whatever had it. */
    /** o: { ease, delay, key, enter: take up the starting pose now rather than when the delay is over }. */
    tween(sec, fn, o) {
      o = o || {};
      if (o.key) this.cancel(o.key);
      if (o.enter) fn(0, 0);
      return new Promise((done) => this.tweens.push({ t: -(o.delay || 0), sec: this.calm ? Math.min(sec, 0.25) : sec, fn, e: ease[o.ease || 'io'], key: o.key, done }));
    }
    after(sec, fn, key) { return this.tween(0, fn, { delay: sec, key }); }
    cancel(key) { this.tweens = this.tweens.filter((w) => w.key !== key); }
    /** A character by player id. */
    who(id) { return this.people.get(String(id)); }
    camTo(p, sec) { const a = Object.assign({}, this.pose), b = Object.assign({}, a, p); this.cancel('cam'); if (!sec) { this.pose = b; return; } this.tween(sec, (k) => { Object.keys(b).forEach((n) => { this.pose[n] = lerp(a[n], b[n], k); }); }, { key: 'cam' }); }
    /** Catch up after the tab was hidden: whatever was moving has arrived. */
    settle() { for (let i = 0; i < 40 && this.tweens.length; i++) this._run(5); this.bits = []; }
    _run(dt) {
      const live = this.tweens; this.tweens = [];
      const keep = live.filter((w) => { w.t += dt; if (w.t < 0) return true; const raw = w.sec ? Math.min(1, w.t / w.sec) : 1; w.fn(w.e(raw), raw); if (raw >= 1) w.done(); return raw < 1; });
      const fresh = new Set(this.tweens.map((w) => w.key).filter(Boolean));
      this.tweens = keep.filter((w) => !w.key || !fresh.has(w.key)).concat(this.tweens);
    }

    // ---------------- Players ----------------
    /**
     * Match the characters to the roster. list: [{ id, name, color, away, look }] in order;
     * make(player, i) builds a character. Returns the newcomers.
     */
    sync(list, make) {
      const want = new Set(list.map((q) => q.id)), fresh = [];
      this.people.forEach((p, id) => { if (!want.has(id)) this.drop(p); });
      list.forEach((q, i) => {
        let p = this.people.get(q.id);
        const color = q.color || (p && p.color) || COLORS[this.seen++ % COLORS.length], look = q.look === undefined ? (p ? p.look : i) : q.look;
        if (!p) {
          const tag = document.createElement('div'); tag.className = 's3-tag'; tag.innerHTML = '<i></i><span></span>'; tag.dataset.for = q.id; this.labels.appendChild(tag);
          p = { id: q.id, tag, x: 0, y: 0, z: 0, size: 0.45, yaw: 0, turn: 0, hop: 0, walk: 0, squash: 0, show: true, phase: (this.people.size * 1.7) % 6 };
          this.people.set(q.id, p); fresh.push(p);
        }
        p.i = i;
        if (p.color !== color || p.look !== look) this.dress(p, make(Object.assign({}, q, { color }), look), color, look);
        if (p.name !== q.name) { p.name = q.name; p.tag.lastChild.textContent = q.name; }
        p.tag.classList.toggle('away', !!q.away); if (p.away !== !!q.away || p.dressed) this.dim(p, !!q.away); p.dressed = false;
      });
      return fresh;
    }
    /** Give a player a new character. */
    dress(p, c, color, look) {
      if (p.root) { this.live.remove(p.root); K.wipe(p.root); }
      Object.assign(p, { paws: null, legs: null, mouths: null, eyes: null, tears: null, lean: 0, headY: 0, pawY: 0, tick: null, face: null, wide: 1, dressed: true }, c);
      p.headAt = p.head.position.y; p.bodyAt = p.body.position.y;
      if (color) { p.color = color; p.look = look; p.tag.style.setProperty('--c', color); }
      this.live.add(p.root);
    }
    /** Someone whose phone dropped stands in the shade until they're back. */
    dim(p, on) {
      p.away = on;
      p.root.traverse((o) => [].concat(o.material || []).forEach((m) => { if (!m.color || m.side === THREE.BackSide) return; if (!m.userData.lit) m.userData.lit = m.color.clone(); m.color.copy(m.userData.lit).multiplyScalar(on ? 0.4 : 1); }));
    }
    drop(p) { this.people.delete(p.id); this.leaving.add(p); p.tag.remove(); this.cancel('go' + p.id); const s = p.size; this.tween(0.35, (k) => { p.root.scale.setScalar(Math.max(0.001, s * (1 - k))); }, { ease: 'in' }).then(() => this.gone(p)); }
    gone(p) { if (this.leaving.delete(p)) { this.live.remove(p.root); K.wipe(p.root); } }
    list() { return Array.from(this.people.values()).sort((a, b) => a.i - b.i); }
    mood(p, m) { if (p.mouths) ['happy', 'sad', 'gasp'].forEach((n) => { p.mouths[n].visible = n === m; }); if (p.tears) p.tears.visible = m === 'sad'; if (p.face) p.face.material.map = p.faces[m === 'sad' ? 'limp' : 'calm']; }
    /** Everyone back to neutral, and anything a scene was in the middle of dropped. */
    reset() {
      this.tweens = this.tweens.filter((w) => w.key === 'cam'); this.bits = [];
      this.leaving.forEach((p) => this.gone(p));   // halfway out when the screen changed
      this.tags.forEach((t) => { if (t.temp) { t.el.remove(); this.tags.delete(t); } });
      this.names = true; this.nameRoom = 0;
      this.people.forEach((p) => { p.party = p.tagUp = p.graze = p.falling = false; p.walk = p.hop = p.squash = 0; p.show = true; p.room = 0; this.mood(p, 'happy'); });
      if (this.stand) { this.live.remove(this.stand); K.wipe(this.stand); this.stand = null; }
    }
    /** Walk somewhere; with o.now they're simply there. */
    go(p, to, o) {
      o = o || {};
      // Still dropping in: land in the new place instead.
      if (p.falling && !o.now) { ['x', 'z', 'size'].forEach((n) => { if (to[n] !== undefined) p[n] = to[n]; }); return Promise.resolve(); }
      p.falling = false; p.show = true;
      const key = 'go' + p.id, end = to.yaw || 0, b = { x: p.x, y: p.y, z: p.z, size: p.size };
      ['x', 'y', 'z', 'size'].forEach((n) => { if (to[n] !== undefined) b[n] = to[n]; });
      if (o.now) { this.cancel(key); Object.assign(p, b, { yaw: end, turn: end, walk: 0 }); return Promise.resolve(); }
      let a = null;
      const far = Math.hypot(b.x - p.x, b.z - p.z), sec = o.sec || clamp(far / 5.5, 0.4, 1.7);
      return this.tween(sec, (k) => {
        if (!a) { a = { x: p.x, y: p.y, z: p.z, size: p.size }; if (far > 0.4) { p.walk = 1; p.yaw = Math.atan2(b.x - a.x, b.z - a.z); } }
        p.x = lerp(a.x, b.x, k); p.y = lerp(a.y, b.y, k); p.z = lerp(a.z, b.z, k); p.size = lerp(a.size, b.size, k);
      }, { delay: o.delay, key }).then(() => { p.walk = 0; p.yaw = end; });
    }
    /** Fall in from above and land with a squash. */
    fall(p, to, delay) {
      const y = to.y || 0; Object.assign(p, to, { y: y + 9, yaw: 0, walk: 0, show: false, falling: true });
      return this.tween(0.75, (k, raw) => { p.y = y + 9 * (1 - k); if (raw >= 1) p.falling = false; p.squash = raw > 0.6 ? Math.sin((raw - 0.6) / 0.4 * Math.PI) * 0.22 : 0; if (raw > 0.6) p.show = true; }, { ease: 'drop', delay, key: 'go' + p.id });
    }
    /**
     * Places for n players in up to four rows. o: { z, back (between rows), x, wide, gap, size }.
     * Everyone keeps clear of their neighbors however many there are.
     */
    rows(n, o) {
      const per0 = Math.max(4, Math.floor(o.wide / 1.02)), count = Math.min(4, Math.ceil(n / per0)), per = Math.max(1, Math.ceil(n / count)), gap = Math.min(o.gap || 1.75, o.wide / per), size = Math.min(o.size || 0.5, gap * 0.34);
      return Array.from({ length: n }, (_, i) => { const r = Math.floor(i / per), m = Math.min(per, n - r * per); return { x: (o.x || 0) + (i % per - (m - 1) / 2) * gap, y: 0, z: o.z - r * (o.back || 2.2) * (0.35 + size * 1.3), size, row: r, gap }; });
    }

    // ---------------- Words and sparkle ----------------
    /** A page element pinned to a spot: at() gives [x, y, z]; anchor 0 hangs below it, 1 sits above. */
    pin(el, at, anchor) { const t = { el, at, anchor: anchor === undefined ? 0.5 : anchor }; this.tags.add(t); return t; }
    label(cls, at, anchor) { const el = document.createElement('div'); el.className = cls; this.labels.appendChild(el); const t = this.pin(el, at, anchor); t.temp = true; return t; }
    unpin(t) { if (t.temp) t.el.remove(); this.tags.delete(t); }
    /** Something floats up off a player's head: "+1", a tick. */
    pop(p, text, color) {
      let up = 0; const t = this.label('s3-pop', () => [p.x, p.y + p.tall * p.size + 0.35 + up, p.z]); t.el.textContent = text; t.el.style.color = color || '#fff';
      this.tween(1.5, (k) => { up = k * 0.9; t.el.style.opacity = k > 0.7 ? (1 - k) / 0.3 : 1; }, { ease: 'out' }).then(() => this.unpin(t));
    }
    burst(x, y, z, n) { if (this.calm) return; for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = Math.random() * 4; this.bits.push({ x, y, z, vx: Math.cos(a) * v, vy: 6 + Math.random() * 6, vz: Math.sin(a) * v * 0.6, r: Math.random() * 6, w: 3 + Math.random() * 8, t: 0, c: COLORS[i % 8] }); } }
    /**
     * Words lying on something in the world, shrunk until they fit it. o: { cls, at() => [x, y, z],
     * w, h: size in units, max: biggest text as a share of h, html or text }. Change them with .say().
     */
    sheet(o) {
      const t = this.label('s3-sheet ' + (o.cls || ''), o.at), box = document.createElement('div'); t.el.appendChild(box);
      t.o = o; t.fit = (force) => {
        const at = o.at(); if (!at) return;
        const u = this.scaleAt(at[0], at[1], at[2]), key = Math.round(u * 2);
        if (!force && t.key === key) return;
        t.key = key; const w = u * o.w, h = u * o.h, top = Math.min(h * (o.max || 0.5), 120);
        t.el.style.width = w + 'px'; t.el.style.height = h + 'px';
        // Whole words if they fit at a decent size; only then break one up.
        const fits = (wrap, low) => { box.style.overflowWrap = wrap; for (let px = top; px > low; px *= 0.9) { t.el.style.fontSize = px + 'px'; if (box.scrollHeight <= h + 1 && box.scrollWidth <= w + 1) return true; } return false; };
        if (!fits('normal', top * 0.42)) fits('anywhere', 6);
      };
      t.say = (q) => { if (q.html !== undefined) box.innerHTML = q.html; else box.textContent = q.text; t.fit(true); };
      t.say(o); return t;
    }
    /**
     * The winners' podium. places: [{ players: [character], names: [string], score: 'text' }] for 1st, 2nd
     * and 3rd; ties share a step and everyone else watches from the front. One winner and one loser
     * (two players, or o.duel: two sides) isn't a ranking: the winner gets a stand of their own.
     * Whoever is on it is never seen on the ground: they first appear landing on their step.
     * o: { now, set: the others are already standing there, hold: don't reveal yet — call the returned rise(0…2) for each }.
     */
    podium(places, o) {
      o = o || {};
      const duel = o.duel || (this.list().length === 2 && places.filter((q) => q && q.names.length).length === 2);
      if (duel) places = places.slice(0, 1);
      const placed = places.reduce((n, q) => n + (q ? q.players.filter(Boolean).slice(0, 16).length : 0), 0), lift = placed < this.list().length ? 0.85 : 0;   // clear of the crowd in front
      const g = this.stand = new THREE.Group(), mat = this.gloss({ roughness: 0.4 }), on = new Set(), up = []; this.live.add(g);
      [[0, 2.7, 0xffc53d], [-2.6, 1.9, 0xd5dbe6], [2.6, 1.4, 0xd98d52]].forEach(([x, low, c], i) => {
        const h = low + lift, q = places[i], team = q ? q.players.filter(Boolean).slice(0, 16) : [];
        if (!q || !q.names.length) return;
        const b = this.add(tint(M.rbox(duel ? 3.3 : 2.4, h, 2.1, 0.16), c), mat, g); b.position.set(x, -h, 0.4);
        if (duel) this.winnersStand(b, h, q.names.length > 1, mat);
        else { const t = M.text(String(i + 1), 1.1, '#fff'); t.position.set(0, h / 2 - 0.5, 1.06); b.add(t); }
        const n = team.length, size = (i ? 0.5 : lift ? 0.52 : 0.62) * (n > 1 ? Math.max(0.4, 1.25 / Math.sqrt(n * 1.7)) : 1), crowd = q.names.length > 1 || n < q.names.length;
        team.forEach((p) => { on.add(p); this.go(p, { x, y: -9, z: 0.4 }, { now: true }); p.show = false; });
        up[i] = (now) => {
          const land = (p, spot) => { p.tagUp = true; p.room = 0; p.show = !crowd; p.party = true; if (!now) this.burst(spot.x, h + 1.5, 1, i ? 40 : 170); };
          if (now) b.position.y = h / 2; else this.tween(0.7, (k) => { b.position.y = -h + h * 1.5 * k; }, { ease: 'back' });
          team.forEach((p, k) => { const spot = { x: x + (k - (n - 1) / 2) * Math.min(1.1, 2.1 / n), y: h, z: 0.4 + (k % 2) * 0.35, size }; if (now) { this.go(p, spot, { now: true }); land(p, spot); } else this.fall(p, spot, 0.5).then(() => land(p, spot)); });
          if (duel) this.after(now ? 0 : 0.6, () => rest.forEach((p) => this.mood(p, 'sad')), 'beaten');
          const s = this.label('s3-score', () => { const y = b.position.y + h / 2 - (duel ? 2.12 : 1.05); return [b.position.x, y < 0.2 ? -99 : y, 1.5]; });   // not until its step is out of the ground
          s.el.textContent = q.score; if (q.score === '') s.el.style.display = 'none';
          if (crowd) { const c2 = this.label('s3-tag s3-tie', () => [x, h + 4.1 * size + 0.75, 0.4]); c2.el.textContent = q.names.length > 3 ? q.names.slice(0, 2).join(', ') + ' & ' + (q.names.length - 2) + ' more' : q.names.join(', '); }
        };
      });
      const rest = this.list().filter((p) => !on.has(p));
      if (!o.hold) [2, 1, 0].forEach((i, k) => { if (up[i]) { if (o.now) up[i](true); else this.after(0.4 + k * 0.8, () => up[i](), 'rise' + i); } });
      // One beaten player stands beside the winner; everyone else lines up in front.
      const n = rest.length, spots = duel && n === 1 ? [{ x: 3.7, y: 0, z: 2, size: 0.46 }] : n ? this.rows(n, { z: 4.0, wide: o.wide || 8.5, back: 1.4, gap: 1.35, size: 0.36 }) : [];
      spots.forEach((q, i) => { const p = rest[i]; this.go(p, q, { now: o.now || o.set }); p.show = n <= 9; p.room = q.gap || 0; });
      return (i, now) => { if (up[i]) up[i](now); };
    }

    /** What makes it the winner's: a wide base, a trophy and the word, where a step would have its number. */
    winnersStand(b, h, many, mat) {
      const cup = new THREE.Group(), gold = 0xfff3c4, y = h / 2;
      this.add(tint(M.rbox(4.5, 0.62, 2.9, 0.16), 0xfff6e0), mat, b).position.y = 0.31 - y;
      this.add(tint(M.rbox(3.9, 0.5, 2.5, 0.14), 0xe8495f), mat, b).position.y = 0.8 - y;
      const bowl = new THREE.LatheGeometry([[0, -0.42], [0.25, -0.42], [0.25, -0.33], [0.07, -0.27], [0.06, -0.1], [0.2, 0], [0.31, 0.2], [0.33, 0.42], [0, 0.42]].map(([r, v]) => new THREE.Vector2(r, v)), 32);
      const ears = [-1, 1].map((k) => new THREE.TorusGeometry(0.15, 0.042, 10, 24).translate(k * 0.33, 0.23, 0));
      this.add(merge([bowl, ...ears].map((q) => tint(q, gold))), mat, cup); cup.scale.setScalar(0.95); cup.position.set(0, y - 0.62, 1.1); b.add(cup);
      const t = M.text(many ? 'WINNERS' : 'WINNER', 3.3, '#fff', '900 ' + (many ? 92 : 104) + 'px Inter, "Arial Black", Arial, sans-serif'); t.position.set(0, y - 1.5, 1.06); b.add(t);
    }

    // ---------------- Frame ----------------
    pixel(x, y, z) { V.set(x, y, z).project(this.camera); return { x: (V.x + 1) / 2 * this.over2d.clientWidth, y: (1 - V.y) / 2 * this.over2d.clientHeight }; }
    /** Pixels per unit at a spot, for sizing words that sit on things. */
    scaleAt(x, y, z) { return this.pixel(x + 0.5, y, z).x - this.pixel(x - 0.5, y, z).x; }
    step(dt) {
      this.t += dt; this._run(dt); dt = Math.min(dt, 0.05);
      const t = this.t, cv = this.over2d, w = cv.clientWidth, h = Math.max(1, cv.clientHeight), still = this.calm ? 0 : 1;
      this.people.forEach((p) => {
        p.hop = Math.max(0, p.hop - dt * 1.7);
        const up = p.party ? Math.abs(Math.sin(t * 6 + p.phase)) * 0.7 * still : p.walk ? Math.abs(Math.sin(t * 13 + p.phase)) * 0.28 * still : Math.sin(p.hop * Math.PI) * 0.8 * still, sq = p.squash, breathe = p.away ? 0 : Math.sin(t * 2.1 + p.phase) * 0.018 * still;
        p.turn = K.turn(p.turn, p.yaw + (p.lean && !p.walk ? p.lean * (p.x > 0 ? -1 : 1) : 0), dt * 9);
        p.root.position.set(p.x, p.y + up * p.size, p.z); p.root.rotation.y = p.turn; p.root.scale.set(p.size * (1 + sq), p.size * (1 - sq + breathe), p.size * (1 + sq));
        if (p.headY || p.legs) { p.head.rotation.y = p.away ? 0 : Math.sin(t * 0.7 + p.phase * 2) * 0.22 * still; p.head.rotation.x = p.away ? 0.4 : p.graze ? 0.5 + Math.sin(t * 3 + p.phase) * 0.08 : Math.sin(t * 1.1 + p.phase) * 0.05; }
        else p.body.rotation.y = Math.sin(t * 0.7 + p.phase * 2) * 0.16 * still;
        if (p.tick) p.tick(t, p);
        if (p.legs) p.legs.forEach((l, i) => { l.rotation.x = p.walk ? Math.sin(t * 13 + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.6 : 0; });
        if (p.paws) p.paws.forEach((m, i) => { m.position.y = p.pawY + (p.party || p.hop ? 1.2 : Math.sin(t * 2 + p.phase + i) * 0.04); });
        if (p.eyes) p.eyes.children.forEach((e) => { e.scale.y = p.away || (t + p.phase) % 3.9 < 0.12 ? 0.12 : 1; });
      });
      this.confetti.begin();
      this.bits = this.bits.filter((b) => { b.t += dt; b.vy = Math.max(b.vy - 9 * dt, -2.6); b.vx *= 0.985; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.y < 0.03) { b.y = 0.03; b.vx = b.vz = 0; } else b.r += b.w * dt; const s = 0.15 * Math.min(1, (6 - b.t) * 2); this.confetti.add(b.x, b.y, b.z, s, s * 0.7, s, b.r, b.c, b.r * 0.7, b.r * 0.4); return b.t < 6; });
      this.confetti.end();
      this.ticks.forEach((f) => f(t, dt));
      const q = this.pose, cam = this.camera, asp = w / h, far = Math.max(1, SHAPE / asp), sway = Math.sin(t * 0.23) * 0.35 * still * (q.still ? 0 : 1);
      cam.fov = 36; cam.aspect = asp; cam.near = 0.5; cam.far = 170;
      // `sx` slides the picture left by that share of the width, to make room for a panel.
      if (q.sx) cam.setViewOffset(w, h, q.sx * w, 0, w, h); else cam.clearViewOffset();
      cam.position.set(q.tx + (q.x - q.tx) * far + sway, q.ty + (q.y - q.ty) * far, q.tz + (q.z - q.tz) * far); cam.lookAt(q.tx, q.ty, q.tz); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      this.present();
      const place = (el, x, y, lift) => { el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,' + lift + '%)'; };
      this.people.forEach((p) => {
        const el = p.tag, on = p.show && this.names;
        el.style.opacity = on ? 1 : 0; el.style.visibility = on ? '' : 'hidden';
        if (!on) return;
        const s = p.tagUp ? this.pixel(p.x, p.y + p.tall * p.size + 0.42, p.z) : this.pixel(p.x, p.y - 0.06, p.z + 0.25);
        // Side by side, each name gets one line and the space between players.
        const room = p.room || this.nameRoom; el.classList.toggle('one', !!room); el.style.maxWidth = room ? Math.max(34, this.scaleAt(p.x, p.y, p.z) * room - 6) + 'px' : '';
        const hw = el.offsetWidth / 2, eh = el.offsetHeight;
        place(el, clamp(s.x, hw + 6, Math.max(hw + 6, w - hw - 6)), Math.min(s.y, h - eh * (p.tagUp ? 0.5 : 1) - 6), p.tagUp ? -50 : 0);
      });
      this.tags.forEach((g) => { if (g.fit) g.fit(); const a = g.at(); if (!a) { g.el.style.visibility = 'hidden'; return; } g.el.style.visibility = ''; const s = this.pixel(a[0], a[1], a[2]); place(g.el, s.x, s.y, g.anchor * -100); });
    }
  }

  // ---------------- The lobby ----------------
  /**
   * Re-lays the page's own lobby over the world: join code on the left, players and
   * settings on the right, title in the middle. Every control is the page's own.
   */
  class Lobby {
    constructor(S, el, def, id) {
      this.S = S; this.el = el; this.def = def; this.last = null; this.on = false;
      const grid = this.grid = el.querySelector('.lobby-grid') || el, kids = Array.from(grid.children).filter((k) => !k.classList.contains('s3-layer'));
      grid.classList.add('s3-grid'); kids[0].classList.add('s3-qr'); this.side = kids[1]; this.side.classList.add('s3-side');
      this.roster = this.side.querySelector('.player-list, .player-grid, .seat-list, .slot-list, .teams-wrap, .team-cols');
      // Seats and teams are arranged by dragging, so those lists always show.
      this.drags = !!this.side.querySelector('.seat-list, .slot-list, .teams-wrap, .team-cols');
      const logo = this.logo = document.createElement('div'); logo.className = 's3-logo'; logo.innerHTML = '<h1></h1><span></span>'; logo.firstChild.textContent = def.title; grid.insertBefore(logo, this.side);
      S.labels.addEventListener('click', (e) => { const t = e.target.closest('.s3-tag'); if (t && this.on) this.remove(t.dataset.for); });
      this.heroObj = null;
      // `busy`: the game has taken the stage while the lobby is still fading out, so leave the players be.
      this.busy = false;
      new ResizeObserver(() => { if (this.on && !this.busy) this.place(true); }).observe(this.side);
      global.addEventListener('resize', () => { if (this.on) requestAnimationFrame(() => { if (!this.busy) this.place(true); }); });
    }
    /** Tapping a character is the same as tapping their name in the list. */
    remove(pid) {
      const row = Array.from(this.side.querySelectorAll('[data-pid]')).find((r) => r.dataset.pid === pid); if (!row) return;
      const kick = row.matches('button') ? row : row.querySelector('.kick, .chip-kick, .seat-kick, button'); (kick || row).click();
    }
    show(on) {
      if (on === this.on) return;
      this.on = on; this.busy = false;
      const S = this.S;
      if (on) {
        if (!this.heroObj && this.def.hero) this.heroObj = this.def.hero(S);
        S.reset(); S.camTo(Object.assign({ sx: 0 }, this.def.cam), 0); this.place(true);
      }
      if (this.heroObj) this.heroObj.visible = on;
    }
    update(list, now) {
      const S = this.S, n = list.length;
      this.n = n; this.busy = false;
      const many = n > 24; document.body.classList.toggle('s3-roster', this.drags || many); document.body.classList.toggle('s3-many', many); this.many = many;
      this.logo.lastChild.textContent = n ? n + (n === 1 ? ' player' : ' players') + ' in' : 'Waiting for players…';
      const fresh = S.sync(list, (p, i) => this.def.cast(S.line, p, i));
      this.place(now, new Set(now ? [] : fresh));
    }
    place(now, fresh) {
      const S = this.S, all = S.list(), n = all.length, cv = S.over2d, w = cv.clientWidth, h = cv.clientHeight; if (!n || !w || !this.on) return;
      // Stay out from under a panel that reaches down to where the players stand.
      const r = this.side.getBoundingClientRect(), c = cv.getBoundingClientRect(), q = this.grid.querySelector('.s3-qr').getBoundingClientRect(), z = this.def.z || 4.3, low = h * 0.7;
      const right = r.bottom - c.top > low ? r.left - c.left - 14 : w - 24, left = q.bottom - c.top > low ? q.right - c.left + 14 : 24;
      const far = Math.max(1, SHAPE / (w / h)), cam = this.def.cam, dist = Math.hypot(cam.y - cam.ty, cam.z - cam.tz) * far, unit = h / (2 * Math.tan(18 * Math.PI / 180) * (dist - (z - cam.tz)));
      const wide = Math.max(4, (right - left) / unit - 0.6), x = ((left + right) / 2 - w / 2) / unit;
      // Broad characters (a skater on a disc) get more elbow room.
      const broad = Math.max(1, ...all.map((p) => p.wide || 1)), spots = S.rows(n, { z, x, wide, gap: 1.75 * broad, back: this.def.back || 2.5 });
      S.names = !this.many; S.nameRoom = spots[0].gap < 1.5 ? spots[0].gap : 0;
      all.forEach((p, i) => { p.tagUp = spots[i].row > 0; if (fresh && fresh.has(p)) { S.fall(p, spots[i], 0.05); if (this.many) { const t = S.label('s3-tag one', () => [p.x, p.y + p.tall * p.size + 0.5, p.z]); t.el.innerHTML = '<i></i><span></span>'; t.el.lastChild.textContent = p.name; t.el.style.setProperty('--c', p.color); S.after(3, () => S.unpin(t)); } } else S.go(p, spots[i], { now }); });
    }
  }

  // ---------------- The results of games played off the stage ----------------
  /** Three notes for the podium: 3rd, 2nd, then a full chord for the winner. */
  let ear = null;
  function riseSound(i) {
    try {
      ear = ear || new (global.AudioContext || global.webkitAudioContext)(); if (ear.state !== 'running') { ear.resume().catch(() => {}); if (ear.state !== 'running') return; }
      const t0 = ear.currentTime, note = (f, at, len, vol, type) => { const o = ear.createOscillator(), g = ear.createGain(); o.type = type || 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(vol, t0 + at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len); o.connect(g); g.connect(ear.destination); o.start(t0 + at); o.stop(t0 + at + len + 0.05); };
      note(98, 0, 0.35, 0.4, 'sine');
      if (i) { const f = i === 2 ? 392 : 523.25; note(f, 0.42, 0.5, 0.22); note(f * 2, 0.42, 0.4, 0.07, 'sine'); }
      else [523.25, 659.25, 783.99, 1046.5].forEach((f, k) => note(f, 0.42 + k * 0.07, 1.1 - k * 0.1, 0.17));
    } catch (_) {}
  }
  ['pointerdown', 'keydown'].forEach((t) => document.addEventListener(t, () => { if (!ear) try { ear = new (global.AudioContext || global.webkitAudioContext)(); ear.resume().catch(() => {}); } catch (_) {} }, { once: true }));

  /**
   * The podium, in the lobby's world with the lobby's characters. See Stage3D.final() for what it's given.
   */
  function results(S) {
    let next = null, on = false, lent = [], box = null;
    const page = () => document.getElementById('view-final');
    function put(el, cls, text) { const e = document.createElement('div'); e.className = cls; if (text !== undefined) e.textContent = text; el.appendChild(e); return e; }
    function clear() {
      lent.forEach(([el, mark]) => { mark.replaceWith(el); }); lent = [];
      if (box) box.remove(); box = null; const title = page() && page().querySelector('.final-heading, #finalTitle'); if (title) title.style.fontSize = ''; on = false; S.reset();
      if (page()) page().classList.remove('s3-wait', 's3-open');
    }
    /** The scores down the right: the same panel for every game. */
    function panel(d) {
      box = document.createElement('div'); box.className = 's3-panel s3-scores';
      const h = document.createElement('h3'); h.textContent = d.heading || 'Final scores'; box.appendChild(h);
      if (d.sub) put(box, 's3-sub', d.sub);
      const list = put(box, 's3-rows');
      (d.rows || []).forEach((q) => {
        const row = put(list, 'lb-row' + (q.rank === 1 ? ' first' : ''));
        put(row, 'rank', q.rank || ''); const n = put(row, 'name'), dot = document.createElement('i'); dot.style.background = q.color || '#8b8499'; n.append(dot, q.name); if (q.note) put(n, 's3-note', q.note);
        put(row, 'score', q.score === undefined ? '' : q.score);
      });
      if (!(d.rows || []).length) list.remove();
      (d.extra || []).forEach((el) => { if (!el || el.hidden) return; const mark = document.createComment(''); el.replaceWith(mark); lent.push([el, mark]); box.appendChild(el); });
      if (d.more) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 's3-more'; b.textContent = d.more; box.appendChild(b);
        b.addEventListener('click', (e) => { e.stopPropagation(); page().classList.add('s3-open'); });
      }
      page().appendChild(box);
      const title = page().querySelector('.final-heading, #finalTitle');
      if (title) { title.style.fontSize = ''; for (let px = parseFloat(getComputedStyle(title).fontSize); px > 18 && title.offsetHeight > innerHeight * 0.17; px *= 0.9) title.style.fontSize = px + 'px'; }   // everyone tied
    }
    function run(d) {
      const now = d.now || document.hidden;
      clear(); on = true; panel(d);
      S.camTo({ x: 0, y: 5.7, z: 17.4, tx: 0, ty: 3.1, tz: 0, sx: 0.14 }, 0);
      const cheer = () => { if (d.cheer) d.cheer(); };
      const places = (d.places || []).filter((g) => g && g.length);
      if (d.solo) {   // nobody to beat but yourself
        const p = S.who(d.solo.id); if (p) { S.go(p, { x: 0, y: 0, z: 2.4, size: 0.75 }, { now: true }); p.tagUp = true; if (d.solo.happy) p.party = true; else S.mood(p, 'sad'); }
        if (!d.now) cheer(); return;
      }
      const team = (g) => ({ players: g.map((q) => S.who(q.id)), names: g.map((q) => q.name), score: g[0].score === undefined ? '' : g[0].score });
      const count = places.reduce((n, g) => n + g.length, 0), duel = d.teams ? places.length > 0 && places[0].length < S.list().length : places.length === 2 && count === 2, steps = places.slice(0, duel ? 1 : 3);
      const rise = S.podium(steps.map(team), { hold: true, set: true, now, duel }), top = new Set(steps.flat().map((q) => String(q.id)));
      const end = () => {
        S.list().forEach((p) => { if (!top.has(p.id)) S.mood(p, 'sad'); });
        page().classList.remove('s3-wait'); };
      if (now) { steps.forEach((_, i) => rise(i, true)); end(); if (!d.now) cheer(); return; }
      page().classList.add('s3-wait');
      let at = 0.55;
      for (let i = steps.length - 1; i >= 0; i--) { S.after(at, () => { rise(i); riseSound(i); }, 'rise' + i); at += i ? 1.0 : 0.95; }
      S.after(at, () => { end(); cheer(); }, 'cheer');
      if (!steps.length) { S.cancel('cheer'); end(); cheer(); }
    }
    document.addEventListener('click', (e) => { const v = page(); if (v && v.classList.contains('s3-open') && !e.target.closest('.scroll-region, .final-list, .final-legend')) v.classList.remove('s3-open'); }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && page()) page().classList.remove('s3-open'); });
    let view = '';
    return {
      views: ['final'], results: true, leave: clear,
      view(name) { view = name; if (name === 'final') { if (next) { const d = next; next = null; run(d); } } else if (on) clear(); },
      on(kind, d) { if (view === 'final') run(Object.assign({}, d, { now: d.now || on })); else next = d; },
    };
  }

  // ---------------- Behind the page ----------------
  let host = null;
  /** Who's in the lobby, from whatever shape the game sends. */
  function players(s) { return s.players || (s.teams ? ['red', 'blue'].flatMap((t) => s.teams[t].map((p, n) => Object.assign({ team: t, n }, p))) : []); }

  function start(id) {
    const def = SCENES[id], el = document.getElementById('view-lobby') || document.getElementById('viewHostSubmission');
    if (host || !def || !el || !global.WebGLRenderingContext) return host;
    let home = el.closest('.host-main') || el;
    if (home === el) {
      // This page's screens sit straight under the top bar: give them a shared box the world can fill.
      home = document.createElement('div'); home.className = 's3-stage'; el.parentNode.insertBefore(home, el);
      Array.from(home.parentNode.querySelectorAll(':scope > .view')).forEach((v) => home.appendChild(v));
    }
    const layer = document.createElement('div'), canvas = document.createElement('canvas'), labels = document.createElement('div');
    layer.className = 's3-layer'; canvas.className = 's3-over'; labels.className = 's3-labels'; layer.append(canvas, labels);
    layer.hidden = true; home.insertBefore(layer, home.firstChild);
    home.classList.add('s3-home');
    let S;
    try { layer.hidden = false; S = new Stage(canvas, labels); def.world(S); } catch (e) { console.warn('3D is not available here, keeping the 2D lobby.', e); layer.remove(); return null; }
    canvas._view3d = S;
    ['accent', 'deep', 'ink'].forEach((n) => { if (def[n]) document.body.style.setProperty('--s3-' + n, def[n]); });
    const lobby = new Lobby(S, el, def, id), game = (def.game || results)(S);
    // Games with a match of their own leave the lobby by flying into it.
    const off = !!game.results, body = document.body.classList;
    let raf = 0, last = 0, snap = null, view = '', leaving = null, since = 0, slide = 0, faded = 0;
    const isLobby = () => el.classList.contains('view') ? el.classList.contains('active') : !slide && el.offsetWidth > 0;   // sliding off keeps it in the layout
    const live = () => !S.lost && (lobby.on || !!leaving || (game && game.views.includes(view)));
    function frame(now) {
      raf = 0; if (!live() || document.hidden) return;
      const d = Math.min(2, global.devicePixelRatio || 1), w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
      if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
      const dt = Math.max(0, (now - last) / 1000); last = now; S.step(leaving ? Math.min(dt, 0.05) : dt);   // the match may still be loading
      raf = requestAnimationFrame(frame);
    }
    function wake() {
      const on = live();
      body.toggle('s3-dim', on && !!game && !lobby.on && (game.dim || []).includes(view));
      layer.hidden = !on; body.toggle('s3', on); body.toggle('s3-lobby', on && (lobby.on || !!leaving || !!slide)); body.toggle('s3-game', on && !lobby.on && !leaving); body.toggle('s3-podium', on && off && view === 'final' && !leaving);
      if (on && !raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); }
    }
    /**
     * The game is starting: the panels slide off, the camera dives at whatever stands in the
     * middle of the lobby, and the match opens on its own middle and pulls back.
     */
    function depart() {
      if (leaving || !lobby.on || document.hidden || S.lost || !snap || !snap.length || performance.now() - since < 900) return;
      const me = leaving = {}; body.add('s3-leaving');
      if (S.calm) { S.tween(0.25, (k) => { if (leaving === me) layer.style.opacity = 1 - k; }).then(() => arrived(me)); return; }
      const h = lobby.heroObj, box = h && new THREE.Box3().setFromObject(h), at = box ? box.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, 2.5, -3), card = !!document.querySelector('.t3d-layer');
      S.names = false; lobby.busy = true;
      S.list().forEach((p, i) => { p.falling = false; S.go(p, { x: p.x * (card ? 0.42 : 0.5), z: card ? Math.min(p.z - 3.4, 0.6) : p.z - 3.2 }, { sec: 0.62, delay: i * 0.02 }); });
      // Cards: up and over the table. Everything else: straight at it, until it fills the screen.
      S.camTo(card ? { x: 0, y: 11.5, z: at.z + 7.4, tx: 0, ty: 1.4, tz: at.z, sx: 0 } : { x: at.x, y: at.y + 0.25, z: at.z + 3.1, tx: at.x, ty: at.y, tz: at.z, sx: 0 }, 0.85);
      S.tween(0.32, (k) => { if (leaving === me) layer.style.opacity = 1 - k; }, { delay: 0.62, ease: 'line', key: 'away' }).then(() => arrived(me));
      S.after(0.42, () => { if (leaving === me) pullBack(); }, 'pull');
    }
    /** The match's own picture starts close up and settles back. */
    function pullBack() {
      const table = global.Table3D && document.querySelector('.t3d-over');
      still = performance.now() + (table ? 850 : 700);
      if (table) { if (table._view3d && table._view3d.enter) table._view3d.enter(); return; }
      const v = document.querySelector('.view.active'); if (!v || v === el) return;
      v.querySelectorAll('canvas').forEach((c) => {
        if (!c.animate || !c.offsetWidth) return; const f = c.parentElement, was = f.style.overflow; f.style.overflow = 'hidden';
        const done = () => { f.style.overflow = was; }, a = c.animate([{ transform: 'scale(1.9)' }, { transform: 'scale(1)' }], { duration: 700, easing: 'cubic-bezier(.16,.84,.3,1)', fill: 'backwards' }); a.onfinish = a.oncancel = done;
      });
    }
    // ---- Fully on the game screen: whatever has to wait for that (see Stage3D.ready) ----
    let waiting = [], still = 0, landing = 0;
    const moving = () => !!leaving || !!slide || lobby.on || performance.now() < still;
    function landed() {
      clearTimeout(landing); landing = 0; if (!waiting.length) return;
      if (moving() && !document.hidden && !leaving && !slide && !lobby.on) { landing = setTimeout(landed, still - performance.now() + 5); return; }
      if (moving() && !document.hidden) return;
      const all = waiting; waiting = []; all.forEach((w) => { clearTimeout(w.late); w.fn(); });
    }
    function ready(fn) {
      look(); if (document.hidden || !moving()) return fn();
      const w = { fn, late: setTimeout(() => { const i = waiting.indexOf(w); if (i < 0) return; waiting.splice(i, 1); fn(); }, 3500) }; waiting.push(w); landed();
    }
    function arrived(me) {
      if (leaving !== me) return;
      leaving = null; body.remove('s3-leaving'); layer.style.opacity = '';
      S.cancel('away'); S.cancel('pull'); S.names = true;
      if (view !== 'lobby') { lobby.show(false); wake(); landed(); } else if (lobby.on) { S.reset(); S.camTo(Object.assign({ sx: 0 }, def.cam), 0); lobby.busy = false; lobby.place(true); }
    }
    /** Follow the page from screen to screen. */
    function look() {
      const active = document.querySelector('.view.active');
      // Between two screens (a sound sting, a fade): stay where we are.
      if (!active && document.querySelector('.view') && !isLobby()) return;
      if (el.classList.contains('fading-out')) faded = performance.now();
      if (off && el.classList.contains('fading-out') && !document.querySelector('.view.active:not(#view-lobby)')) depart();
      const next = isLobby() ? 'lobby' : active ? active.id.replace('view-', '') : (!slide && el.offsetWidth ? 'lobby' : (global.Stage3D.viewName ? global.Stage3D.viewName() : ''));
      if (next === view) return;
      const was = view; view = next;
      // On the stage the panels only have to get out of the way (a page that fades does that itself).
      if (!off && was === 'lobby' && !S.calm && !document.hidden && performance.now() - since > 900 && performance.now() - faded > 600) { clearTimeout(slide); body.add('s3-sliding'); slide = setTimeout(() => { slide = 0; body.remove('s3-sliding'); look(); wake(); landed(); }, 380); }
      if (next === 'lobby') { clearTimeout(slide); slide = 0; body.remove('s3-sliding'); since = performance.now(); still = 0; waiting.forEach((w) => clearTimeout(w.late)); waiting = []; if (leaving) { view = was; arrived(leaving); view = next; } }
      else if (off && was === 'lobby' && next !== 'final') { depart(); if (leaving) { game.view(next, was); wake(); return; } }
      // The panel has no size until the page wears the 3D layout.
      if (next === 'lobby') { document.body.classList.add('s3', 's3-lobby'); layer.hidden = false; }
      lobby.show(next === 'lobby');
      if (next === 'lobby' && snap) lobby.update(snap, true);
      if (next === 'lobby' && game.leave) game.leave();
      if (game.view && (off || next !== 'lobby')) game.view(next, was);
      wake(); landed();
    }
    new MutationObserver(look).observe(home.parentNode || document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'style'] });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { S.settle(); if (lobby.on && !lobby.busy) lobby.place(true); wake(); } });
    S.canvas.addEventListener('webglcontextlost', () => setTimeout(wake)); S.canvas.addEventListener('webglcontextrestored', () => setTimeout(wake));
    host = {
      S, game, lobby, ready,
      /** The roster changed. now: don't animate (first look, or nobody's watching). */
      update(s) {
        const list = players(s).map((p, i) => ({ id: String(p.id), name: p.name, away: !p.isBot && p.connected === false, raw: p, color: def.color ? def.color(p, i) : p.color, look: def.look ? def.look(p, i) : undefined })), first = !snap;
        snap = list; look();
        if (lobby.on) lobby.update(list, first || document.hidden);
        else if (list.length) S.sync(list, host.make);
      },
      /** Is the 3D world what's on screen? */
      get on() { return live(); },
      /** Were they just looking at the lobby? If not, the page has only now opened: nothing to animate from. */
      get seen() { return !!slide || (lobby.on && !!snap && performance.now() - since > 900); },
      make: (p, i) => def.cast(S.line, p, i),
    };
    look();
    return host;
  }

  global.Stage3D = {
    SCENES, COLORS, SHAPE, start, Stage,
    /** Run fn once the game is fully on screen: countdowns, deals and clocks wait for the flight in from the lobby. */
    ready(fn) { if (host) host.ready(fn); else fn(); },
    /** Tell a game's scene what the page is showing. kind and data are the game's own. */
    tell(id, kind, data) { try { const h = host || start(id); if (h && h.game && h.game.on) { h.lobby.busy = true; h.game.on(kind, data, document.hidden || !(h.told || h.seen)); h.told = true; } } catch (e) { console.error('3D scene:', e); } },
    /**
     * A finished game, for the ones played off this stage: call it from renderFinal(), before the
     * page switches to its final view. Without WebGL the page keeps its own results and cheers at once.
     * d: { roster: everyone, as the lobby had them (only needed after a refresh),
     *      places: [[{ id, name, score }] for 1st, 2nd…], teams: two sides, so only winners go up,
     *      solo: { id, happy }, rows: [{ rank, name, color, score, note }], heading, sub: lines for the panel,
     *      extra: page elements to show under the rows, more: label of a button that opens the page's own full list,
     *      cheer(): sounds and confetti, once the winner is up; now: they've seen it already }
     */
    final(id, d) {
      const h = host || start(id);
      if (!h || !h.game.results || h.S.lost) { if (d.cheer) d.cheer(); return; }
      try {
        const ids = new Set(h.S.list().map((p) => p.id)), all = d.roster || [], seen = {};
        if (all.length && !all.every((p) => ids.has(String(p.id)))) h.update({ players: all.map((p) => Object.assign({}, p, p.team && p.n === undefined ? { n: (seen[p.team] = (seen[p.team] === undefined ? -1 : seen[p.team]) + 1) } : {})) });
        h.game.on('final', d);
      } catch (e) { console.error('3D scene:', e); if (d.cheer) d.cheer(); }
    },
    /** Sort players into places by a number, best first: [[1st…], [2nd…]…]. `first`: ids that won whatever the numbers say. */
    ranked(list, first) {
      const won = new Set(first || []), out = [], top = list.filter((q) => won.has(q.id)); if (top.length) out.push(top);
      list.filter((q) => !won.has(q.id)).sort((a, b) => b.value - a.value).forEach((q) => { const last = out[out.length - 1]; if (last && last !== top && last[0].value === q.value) last.push(q); else out.push([q]); });
      return out;
    },
    /** Called by every game's renderLobby(), and with the roster when a page joins mid-game. */
    lobby(id, s) { try { const h = host || start(id); if (h && s) h.update(s); } catch (e) { console.error('3D lobby:', e); } },
    get host() { return host; },
  };
})(window);
