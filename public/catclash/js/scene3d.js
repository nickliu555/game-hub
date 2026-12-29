/* Category Clash — a giant's desk (see /shared/3d/stage3d.js). The round's letter tumbles in on a
 * block, the categories stand up as note cards, and every answer is a sheet on your own pile. */
(function () {
  'use strict';
  const K = window.Kit3D, M = window.Models3D, C = window.Cast3D, St = window.Stage3D;
  if (!K || !M || !C || !St) return;
  const { THREE, tint, merge } = K, W = 4.1, H = 1.5, Z = -3.4, RED = 0xe4572e, SHEET = 0.085, STEP = 0.3, TALL = 9, UP = 3.52;

  function pencil(len, color) {
    const n = (g) => g.toNonIndexed ? g : g, r = 0.42;
    return merge([tint(n(new THREE.CylinderGeometry(r, r, len, 6)).translate(0, len / 2 + 1, 0), color), tint(n(new THREE.CylinderGeometry(r, 0.1, 1, 24)).translate(0, 0.5, 0), 0xf3d3a0), tint(n(new THREE.ConeGeometry(0.13, 0.34, 16)).rotateX(Math.PI).translate(0, 0.02, 0), 0x2a2a33), tint(n(new THREE.CylinderGeometry(r * 1.06, r * 1.06, 0.4, 24)).translate(0, len + 1.1, 0), 0xc9ced8), tint(M.orb(r, 0, len + 1.5, 0, 1, 1.1, 1), 0xff8fa8)]);
  }
  function world(S) {
    S.sky([[0, '#ffb08a'], [0.6, '#ffd9b8'], [1, '#e8a27e']]);
    S.scene.fog = new THREE.Fog(0xffd0ac, 34, 80); S.light({ sky: 0xffffff, ground: 0xe0a880, hemi: 1.7, sun: 0xfff2dc, sunI: 2.5, rim: 0xffc9a8, rimI: 0.5, dir: [-0.45, 1, 0.5] }); S.shade(0, 0, 15);
    // The page of a notebook, lines and all
    const page = K.canvasTex(1024, 1024, (c) => { c.fillStyle = '#fffaf0'; c.fillRect(0, 0, 1024, 1024); c.strokeStyle = '#b9d2ee'; c.lineWidth = 5; for (let y = 64; y < 1024; y += 128) { c.beginPath(); c.moveTo(0, y); c.lineTo(1024, y); c.stroke(); } }, true); page.repeat.set(9, 5);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(110, 80).rotateX(-Math.PI / 2).translate(0, 0, -22), new THREE.MeshLambertMaterial({ map: page })); floor.receiveShadow = true; S.world.add(floor);
    const rule = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 80).rotateX(-Math.PI / 2).translate(-11.4, 0.01, -22), new THREE.MeshBasicMaterial({ color: 0xf29a9a })); S.world.add(rule);
    const lay = (g, x, y, z, ry, rz) => { const o = S.add(g, S.gloss({ roughness: 0.45 })); o.position.set(x, y, z); o.rotation.set(0, ry, rz); return o; };
    lay(pencil(9, 0xffc531), -18, 0.42, -6, 0.55, -Math.PI / 2); lay(pencil(8, 0x3f8cff), 12.5, 0.42, -11, -0.35, -Math.PI / 2); lay(pencil(7.5, 0x34c26b), 15.6, 0, -9.5, 0, 0.16).rotation.x = -0.1; lay(pencil(9, 0xe4572e), -15, 0, -12, 0, -0.12);
    lay(merge([tint(M.rbox(4.4, 1.5, 2.2, 0.3), 0xff9db5), tint(M.rbox(2.2, 1.56, 2.26, 0.2).translate(-1.2, 0, 0), 0x3f8cff)]), 16.5, 0.76, -2.5, 0.5, 0);
    const books = [[0x7a5cff, 9, 0], [0x24b3a8, 8.2, 0.12], [0xf5b301, 7.4, -0.1]]; books.forEach(([c, w, ry], i) => lay(merge([tint(M.rbox(w, 1.5, 6, 0.18), c), tint(M.rbox(w - 0.3, 1.1, 0.2, 0.04).translate(0.1, 0, 2.95), 0xfffaf0)]), -17, 0.76 + i * 1.52, -20, ry, 0));
  }
  function block(S, letter, size) {
    const g = new THREE.Group(), all = 'ABCDEFGHIJKLMNOPRSTW'; S.add(tint(M.rbox(size, size, size, size * 0.12), RED), S.gloss({ roughness: 0.35 }), g);
    const face = (ch, rx, ry) => { const h = new THREE.Group(), t = M.text(ch, size * 0.74, '#fff'); t.position.z = size / 2 + 0.012; h.rotation.set(rx, ry, 0); h.add(t); g.add(h); };
    const k = Math.max(0, all.indexOf(letter)), o = (i) => all[(k + i) % all.length]; face(letter, 0, 0); face(o(3), 0, Math.PI / 2); face(o(7), 0, -Math.PI / 2); face(o(11), -Math.PI / 2, 0); face(o(5), 0, Math.PI);
    return g;
  }
  function hero(S) {
    const g = new THREE.Group(), q = M.build('catclash', S.env); q.scale.multiplyScalar(2); g.add(q); g.position.z = -2.5; S.live.add(g);
    S.ticks.push((t) => { const k = S.calm ? 0 : 1; q.position.y = 2.75 + Math.sin(t * 1.5) * 0.12 * k; q.rotation.y = Math.sin(t * 0.7) * 0.4 * k; });
    return g;
  }

  function game(S) {
    let cube = null, stand = null, letter = '', cards = null, piles = new Map(), done = new Set(), phase = '', stacks = [];
    const wipe = (g) => { S.live.remove(g); K.wipe(g); };
    const noCards = () => { if (cards) { wipe(cards.g); cards.words.forEach((w) => S.unpin(w)); } cards = null; };
    const noPiles = () => { piles.forEach((q) => { if (q.g) wipe(q.g); }); piles.clear(); stacks.forEach(wipe); stacks = []; };
    const noStand = () => { if (stand) wipe(stand); stand = null; };
    function clear() { if (cube) wipe(cube); cube = null; noStand(); letter = ''; noCards(); noPiles(); done.clear(); S.reset(); }
    /** A pile of paper n sheets high, edges showing. */
    function pile(n, wide, thick, tone) {
      const g = new THREE.Group(), q = K.rng(n + 3), list = []; for (let i = 0; i < n; i++) list.push(tint(M.rbox(wide, thick * 0.86, wide * 1.05, thick * 0.2, 2).rotateY((q() - 0.5) * 0.16).translate((q() - 0.5) * 0.06, thick * (i + 0.5), (q() - 0.5) * 0.06), i % 4 === 3 ? tone : i & 1 ? 0xffffff : 0xf0e8dc));
      if (n) S.add(merge(list), S.gloss({ roughness: 0.75 }), g); S.live.add(g); return g;
    }
    function crowd(o, now) {
      const all = S.list(), q = S.rows(all.length, o); all.forEach((p, i) => { p.party = false; p.tagUp = q[i].row > 0; p.show = all.length <= 18; S.go(p, q[i], { now }); });
      S.names = true; S.nameRoom = q.length && q[0].gap < 1.5 ? q[0].gap : 0; return { all, q };
    }
    /** The letter's block: dropped tumbling on the page, then set beside the cards. */
    function roll(ch, now) {
      if (cube && letter === ch) return;
      if (cube) wipe(cube); letter = ch; cube = block(S, ch, 3.4); S.live.add(cube); const c = cube; c.position.set(0, UP, -2); if (now) return;
      S.tween(1.25, (k, raw) => { const f = 1 - raw, b = Math.abs(Math.cos(raw * Math.PI * 2.5)) * Math.pow(f, 1.3); c.position.set(-9 * f * f, UP + b * 9, -2 - f * 4); c.rotation.set(f * f * 11, f * 3.4, f * f * 7); }, { key: 'roll' }).then(() => { if (cube !== c) return; c.rotation.set(0, 0, 0); S.burst(0, 4, 0, 60); });
    }
    function round(d, now) {
      if (cards && cards.round === d.round) return;
      noCards(); noPiles(); done.clear(); roll(d.letter || '?', true); noStand(); S.camTo({ x: 0, y: 6.2, z: 19.6, tx: 0, ty: 3.5, tz: 0, sx: 0 }, now ? 0 : 0.9);
      const c = cube, a = c.position.clone(), to = [-10, 3.1, -3.2]; S.cancel('roll'); c.rotation.set(0, 0, 0); S.tween(now ? 0 : 0.8, (k) => { c.position.set(a.x + (to[0] - a.x) * k, a.y + (to[1] - a.y) * k + Math.sin(k * Math.PI) * 1.2, a.z + (to[2] - a.z) * k); c.rotation.y = 0.22 * k; });
      const g = new THREE.Group(), list = d.categories || [], cols = 4, lines = Math.ceil(list.length / cols); S.live.add(g); cards = { g, round: d.round, words: [], blocks: [] };
      list.forEach((cat, i) => {
        const x = 2.3 + (i % cols - 1.5) * (W + 0.2), y = 1.75 + (lines - 1 - Math.floor(i / cols)) * (H + 0.2), m = S.add(merge([tint(M.rbox(W, H, 0.26, 0.1), 0xffffff), tint(M.rbox(0.34, H, 0.3, 0.1).translate(-W / 2 + 0.17, 0, 0), i % 3 === 0 ? 0xf5b301 : i % 3 === 1 ? RED : 0x3fa96b)]), S.gloss({ roughness: 0.55 }), g);
        m.position.set(x, y, Z); if (!now) S.tween(0.5, (k) => { m.rotation.x = -1.5 * (1 - k); m.position.y = y - 3 * (1 - k); m.scale.setScalar(0.2 + 0.8 * k); }, { ease: 'back', delay: 0.3 + i * 0.05, enter: true });
        cards.blocks.push(m); cards.words.push(S.sheet({ cls: 'cc-word', w: W - 0.75, h: H - 0.22, max: 0.36, at: () => m.scale.x > 0.95 ? [m.position.x + 0.18, m.position.y, Z + 0.16] : null, text: cat.text }));
      });
      const s = crowd({ z: 4.4, wide: 17, back: 1.7, size: 0.42 }, now);
      if (s.all.length <= 12) s.all.forEach((p, i) => piles.set(p.id, { g: null, n: -1, at: s.q[i], tone: p.color }));
    }
    function progress(d, now) {
      if (phase !== 'round') return;
      (d.players || []).forEach((r) => {
        const p = S.who(r.id), q = piles.get(String(r.id)); if (!p) return;
        if (q && q.n !== r.filled) { const up = r.filled > q.n && q.n >= 0; if (q.g) wipe(q.g); q.g = pile(r.filled, 0.62, SHEET, p.color); q.n = r.filled; q.g.position.set(q.at.x + q.at.size * 1.55, 0, q.at.z + 0.35); if (up && !now) { const g = q.g; S.tween(0.25, (k) => g.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.16)); } }
        if (r.done && !done.has(p.id)) { done.add(p.id); if (!now) { p.hop = 1; S.pop(p, '\u2713', '#1d8a4c'); } } else if (!r.done) done.delete(p.id);
      });
    }
    /** Everyone up on the paper they earned this round. */
    function scores(d, now) {
      noCards(); noPiles(); if (cube) wipe(cube); cube = null; letter = ''; S.camTo({ x: 0, y: 5.6, z: 18.2, tx: 0, ty: 3.3, tz: 0, sx: 0.14 }, now ? 0 : 0.9);
      const list = (d.board || []).slice().sort((a, b) => b.roundPoints - a.roundPoints || a.rank - b.rank).map((r) => ({ p: S.who(r.id), n: r.roundPoints })).filter((r) => r.p), top = list.slice(0, TALL), rest = list.slice(TALL), gap = Math.min(1.9, 12.4 / Math.max(1, top.length)), best = top.length ? top[0].n : 0;
      top.forEach((r, i) => {
        const x = (i - (top.length - 1) / 2) * gap, z = rest.length ? 0 : 2.2, h = r.n * STEP, p = r.p, g = pile(r.n, gap * 0.8, STEP, p.color); stacks.push(g); g.position.set(x, 0, z); p.party = false; p.tagUp = true; p.show = true;
        const size = Math.min(0.46, gap * 0.3), stand = () => { if (r.n) { S.pop(p, '+' + r.n, '#c23a12'); } p.party = r.n > 0 && r.n === best; };
        if (now) { S.go(p, { x, y: h, z, size }, { now: true }); p.party = r.n > 0 && r.n === best; return; }
        g.scale.y = 0.001; S.go(p, { x, y: 0, z, size }).then(() => { if (!g.parent) return; S.tween(0.25 + r.n * 0.13, (k) => { g.scale.y = Math.max(0.001, k); p.y = h * k; }, { ease: 'io', key: 'pile' + p.id }).then(() => { if (g.parent) stand(); }); });
      });
      S.rows(rest.length, { z: 4.9, wide: 12, back: 1.2, gap: 1.3, size: 0.36 }).forEach((q, i) => { const p = rest[i].p; p.party = false; p.tagUp = false; p.show = rest.length <= 9; S.go(p, q, { now }); });
      S.names = true; S.nameRoom = gap < 1.6 ? gap : 0;
    }
    return {
      views: ['intro', 'round', 'reviewing', 'review', 'reveal', 'final'], dim: ['review'], leave() { clear(); phase = ''; },
      on(kind, d, now) {
        if (kind === 'progress') { progress(d, now); return; }
        phase = kind;
        if (kind === 'intro') { noCards(); noPiles(); noStand(); S.reset(); stand = S.add(merge([[0x7a5cff, 5.4, 0.45, 0.06], [0x24b3a8, 4.8, 1.35, -0.08]].map(([c, w, y, r]) => tint(M.rbox(w, 0.88, 3.8, 0.14).rotateY(r).translate(0, y, -2), c))), S.gloss({ roughness: 0.45 }), new THREE.Group()).parent; S.live.add(stand); S.camTo({ x: 0, y: 5.6, z: 17.4, tx: 0, ty: 3.7, tz: 0, sx: 0 }, now ? 0 : 0.8); crowd({ z: 4.0, wide: 14.5, back: 1.9 }, now); roll(d.letter || '?', now); }
        else if (kind === 'round') round(d, now);
        else if (kind === 'reviewing') { if (cards) cards.blocks.forEach((m, i) => { const y = m.position.y; S.tween(now ? 0 : 0.5, (k) => { m.rotation.x = -1.5 * k; m.position.y = y * (1 - k) + 0.1; m.scale.setScalar(Math.max(0.02, 1 - k)); }, { ease: 'in', delay: now ? 0 : i * 0.03 }); }); S.list().forEach((p) => S.mood(p, 'gasp')); }
        else if (kind === 'reveal') scores(d, now);
        else if (kind === 'final') { clear(); S.camTo({ x: 0, y: 5.7, z: 17.4, tx: 0, ty: 3.1, tz: 0, sx: 0.14 }, now ? 0 : 1); S.podium((d.podiumGroups || []).map((g) => ({ players: g.players.map((p) => S.who(p.id)), names: g.players.map((p) => p.name), score: g.score + (g.score === 1 ? ' point' : ' points') })), { now }); }
      },
    };
  }

  St.SCENES.catclash = { title: 'Category Clash', accent: '#e4572e', deep: '#a83513', ink: '#fff', cam: { x: 0, y: 5.2, z: 16.5, tx: 0, ty: 2.9, tz: 0 }, world, hero, game, cast: (line, p, i) => C.CAST.animal(line, p.color, i) };
})();
