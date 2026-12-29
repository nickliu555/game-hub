/* Camo — the jungle clearing (see /shared/3d/stage3d.js). The sixteen words are a wall of
 * blocks behind the players, and whoever was faking turns into the chameleon they are. */
(function () {
  'use strict';
  const K = window.Kit3D, M = window.Models3D, C = window.Cast3D, St = window.Stage3D;
  if (!K || !M || !C || !St) return;
  const { THREE, tint, merge } = K, W = 3.75, H = 1.24, Z = -3.2, BLOCK = 0x7a4bb0;

  function leaf(x, y, z, len, turn, tip, color) { return tint(M.orb(1, 0, 0, 0, len, 0.07, len * 0.3).translate(len * 0.95, 0, 0).rotateZ(tip).rotateY(turn).translate(x, y, z), color); }
  function world(S) {
    S.sky([[0, '#170b2c'], [0.55, '#3b1d63'], [0.8, '#4b7a4a'], [1, '#1d3a22']]);
    S.scene.fog = new THREE.Fog(0x2c2250, 26, 66); S.light({ sky: 0xe8dcff, ground: 0x4f7a3c, hemi: 1.5, sun: 0xfff0d0, sunI: 2.2, rim: 0xb6ff7a, rimI: 0.7, dir: [-0.4, 1, 0.5] }); S.shade(0, 0, 14);
    const floor = new THREE.PlaneGeometry(130, 90, 70, 50).rotateX(-Math.PI / 2).translate(0, 0, -26), q = K.rng(14);
    S.add(tint(floor, (x, y, z) => (Math.sin(x * 0.7 + z * 0.3) + Math.sin(z * 0.9 - x * 0.2)) > 0.2 ? 0x3f7d3c : 0x376f36), K.lam()).castShadow = false;
    const g = [], trunk = (x, z, h, r) => g.push(tint(M.tube([[x, 0, z], [x + q() - 0.5, h * 0.5, z], [x + (q() - 0.5) * 2, h, z]], r, 14), 0x4a3050));
    for (let i = 0; i < 16; i++) { const x = -32 + i * 4.3, z = -12 - q() * 14; if (Math.abs(x) < 8 && z > -15) continue; trunk(x, z, 16, 0.5 + q() * 0.6); }
    // Big leaves crowding in from both sides and above
    for (let i = 0; i < 34; i++) { const k = i & 1 ? 1 : -1, x = k * (9.5 + q() * 9), z = -3 - q() * 12, y = q() * 1.2; for (let j = 0; j < 4; j++) g.push(leaf(x, y, z, 1.6 + q() * 1.8, q() * 6.28, 0.35 + q() * 0.6, [0x3a9a4a, 0x2f8544, 0x57b552, 0x246f4c][j])); }
    for (let i = 0; i < 18; i++) g.push(leaf(-19 + i * 2.2, 12.6 + q() * 1.6, -7 - q() * 5, 2.4 + q() * 1.6, q() * 6.28, -0.5 - q() * 0.5, i & 1 ? 0x2c7a45 : 0x3f9a4f));
    S.add(merge(g), K.toon());
    const bugs = Array.from({ length: 22 }, (_, i) => { const s = K.glow(i & 1 ? 0xd8ff7a : 0xffe27a, 0.55); s.position.set(-15 + q() * 30, 1 + q() * 7, -6 + q() * 8); S.world.add(s); return { s, a: q() * 6, x: s.position.x, y: s.position.y }; });
    S.ticks.push((t) => bugs.forEach((b) => { const k = S.calm ? 0 : 1; b.s.position.x = b.x + Math.sin(t * 0.5 + b.a) * 0.9 * k; b.s.position.y = b.y + Math.sin(t * 0.8 + b.a * 2) * 0.6 * k; b.s.material.opacity = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.6 + b.a * 3), 2); }));
  }
  /** The chameleon as a character; its skin drifts through colors. */
  function chameleon(S) {
    const root = new THREE.Group(), body = new THREE.Group(), q = M.build('camo', S.env), c = new THREE.Color(), skins = [];
    q.scale.multiplyScalar(2.35); q.position.y = 1.75; q.rotation.y = 0.15; q.traverse((o) => { if (o.material) skins.push(o.material); }); body.add(q); root.add(body);
    return { root, body, head: new THREE.Group(), mat: skins[0], tall: 3.6, tick(t) { c.setHSL((t * 0.09) % 1, 0.75, 0.78); skins.forEach((m) => m.color.copy(c)); } };
  }
  function hero(S) { const c = chameleon(S), g = new THREE.Group(); g.add(c.root); g.position.set(0, 0.35, -3); S.live.add(g); S.ticks.push((t) => { if (!g.visible) return; const k = S.calm ? 0 : 1; c.tick(t * k); c.body.rotation.y = Math.sin(t * 0.6) * 0.45 * k; }); return g; }

  function game(S) {
    let wall = null, key = '', liar = null, done = new Set(), phase = '';
    function pull() { if (wall) { S.live.remove(wall.g); K.wipe(wall.g); wall.words.forEach((w) => S.unpin(w)); } wall = null; key = ''; }
    function unmask() { if (!liar) return; const p = S.who(liar); if (p) S.dress(p, C.CAST.animal(S.line, p.color, p.look)); liar = null; }
    function mask(id, now) { const p = S.who(id); if (!p || liar === id) return p; unmask(); liar = id; S.dress(p, chameleon(S)); p.tall = 3.6; if (!now) S.burst(p.x, 1.6, p.z, 60); return p; }
    /** Sixteen blocks, four by four; kept from the first look at the topic until the round is over. */
    function build(grid, now) {
      const words = (grid && grid.words) || [], k = words.join('|'); if (k === key && wall) return;
      pull(); S.reset(); key = k; const g = new THREE.Group(), blocks = []; S.live.add(g); wall = { g, blocks, words: [] };
      const cols = 4, rows = Math.ceil(words.length / cols);
      words.forEach((w, i) => {
        const x = (i % cols - (cols - 1) / 2) * (W + 0.14), y = 1.55 + (rows - 1 - Math.floor(i / cols)) * (H + 0.13), m = S.add(tint(M.rbox(W, H, 0.7, 0.16), 0xffffff), S.gloss({ roughness: 0.45, color: BLOCK }), g); m.position.set(x, now ? y : y + 9, Z); blocks.push(m);
        if (!now) S.tween(0.55, (q) => { m.position.y = y + 9 * (1 - q); }, { ease: 'drop', delay: 0.15 + (rows - Math.floor(i / cols)) * 0.12 + (i % cols) * 0.04 });
        wall.words.push(S.sheet({ cls: 'cm-word', w: W - 0.24, h: H - 0.12, max: 0.56, at: () => [m.position.x, m.position.y, Z + 0.37], text: w }));
      });
    }
    /** ids: speaking order if there is one. front: who's stepped forward. */
    function line(ids, front, now, part) {
      const all = S.list(), list = ids ? ids.map((id) => S.who(id)).filter(Boolean) : all.filter((p) => !part || p.id !== String(part)), n = list.length, half = Math.ceil(n / 2), gap = Math.min(part ? Math.min(1.55, 3.9 / Math.max(1, half - 1)) : 1.75, 13 / Math.max(1, n));
      list.forEach((p, i) => { const on = front && p.id === String(front); p.party = false; p.tagUp = false; p.show = true; S.go(p, { x: part ? (i < half ? -2.5 - (half - 1 - i) * gap : 2.7 + (i - half) * gap) : (i - (n - 1) / 2) * gap, y: 0, z: on ? 5.0 : 3.6, size: on ? 0.56 : 0.42 }, { now }); if (on && !now) p.hop = 1; });
      S.nameRoom = gap < 1.6 ? gap : 0;
    }
    const CAM = { x: 0, y: 6.0, z: 19.4, tx: 0, ty: 3.35, tz: 0, sx: 0.13 };
    const spot = (tone) => { if (wall) wall.blocks.forEach((m, i) => { const c = new THREE.Color(tone(i)), a = m.material.color.clone(); S.tween(0.4, (k) => m.material.color.copy(a).lerp(c, k)); }); };
    return {
      views: ['intro', 'role', 'clues', 'vote', 'guess', 'reveal', 'final'], leave() { pull(); unmask(); done.clear(); phase = ''; S.reset(); },
      on(kind, d, now) {
        if (kind === 'ready') { (d.ids || []).forEach((id) => { const p = S.who(id); if (!p || done.has(p.id)) return; done.add(p.id); if (now) return; p.hop = 1; S.pop(p, '\u2713', '#d8ff7a'); }); return; }
        if (kind !== phase) { done.clear(); phase = kind; }
        if (kind === 'intro') { pull(); unmask(); S.reset(); S.camTo({ x: 0, y: 5.6, z: 17, tx: 0, ty: 3.6, tz: 0, sx: 0 }, now ? 0 : 1); line(null, null, now); return; }
        if (kind === 'final') {
          pull(); unmask(); S.reset(); S.camTo({ x: 0, y: 5.7, z: 17.4, tx: 0, ty: 3.1, tz: 0, sx: 0.14 }, now ? 0 : 1);
          S.podium((d.podiumGroups || []).map((g) => ({ players: g.players.map((p) => S.who(p.id)), names: g.players.map((p) => p.name), score: g.score + (g.score === 1 ? ' point' : ' points') })), { now }); return;
        }
        if (kind === 'role') { unmask(); build(d.grid, now); S.camTo(CAM, now ? 0 : 1); line(null, null, now); }
        else if (kind === 'clues') { build(d.grid, now); S.camTo(CAM, now ? 0 : 0.8); line(d.order.map((q) => q.id), d.currentId, now); }
        else if (kind === 'vote') { build(d.grid, now); S.camTo(CAM, now ? 0 : 0.8); line(d.order.map((q) => q.id), null, now); }
        else if (kind === 'guess') { build(d.grid, now); S.camTo(CAM, now ? 0 : 0.8); line(null, null, now, d.chameleonId); const p = mask(d.chameleonId, now); if (p) S.go(p, { x: 0, z: 4.4, y: 0, size: 0.62 }, { now }); }
        else if (kind === 'reveal') {
          build(d.grid, now); S.camTo(CAM, now ? 0 : 0.8); line(null, null, now, d.chameleonId); const p = mask(d.chameleonId, now), got = {}; (d.scorers || []).forEach((q) => { got[q.playerId] = q.points; });
          if (p) S.go(p, { x: 0, z: 4.4, y: 0, size: 0.62 }, { now });
          spot((i) => i === d.secretIndex ? 0xffc531 : i === d.guessIndex ? 0xe0506a : 0x3d2a5c); if (wall) wall.words.forEach((w, i) => { w.el.classList.toggle('dim', i !== d.secretIndex && i !== d.guessIndex); w.el.classList.toggle('gold', i === d.secretIndex); });
          S.after(now ? 0 : 1.1, () => S.list().forEach((q) => { if (got[q.id]) { q.party = true; if (!now) S.pop(q, '+' + got[q.id], '#ffe066'); } else if (q !== p) S.mood(q, 'sad'); }), 'score');
        }
      },
    };
  }

  St.SCENES.camo = { title: 'Camo', accent: '#8fd12f', deep: '#5a8a14', ink: '#1a2408', cam: { x: 0, y: 5.2, z: 16.5, tx: 0, ty: 2.9, tz: 0 }, world, hero, game, cast: (line, p, i) => C.CAST.animal(line, p.color, i) };
})();
