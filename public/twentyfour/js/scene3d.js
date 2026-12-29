/* 24 — the number room (see /shared/3d/stage3d.js). Four big tiles hold the problem and
 * smash together into a 24 when it's solved; in Sprint everyone climbs their own column. */
(function () {
  'use strict';
  const K = window.Kit3D, M = window.Models3D, C = window.Cast3D, St = window.Stage3D;
  if (!K || !M || !C || !St) return;
  const { THREE, tint, merge } = K, ORANGE = 0xff7a1a, GOLD = 0xffc531, TALL = 8, ZT = -1.8, ROW = { z: 4.9, wide: 10.4, back: 1.5, size: 0.46 };

  const bar = (x, y, w, h, a) => M.rbox(w, h, 0.5, 0.12, 6).rotateZ(a || 0).translate(x, y, 0);
  const SIGNS = { '+': [[0, 0, 1.8, 0.5], [0, 0, 0.5, 1.8]], '-': [[0, 0, 1.8, 0.5]], x: [[0, 0, 1.9, 0.5, 0.785], [0, 0, 1.9, 0.5, -0.785]], '/': [[0, 0, 1.8, 0.45], [0, 0.72, 0.5, 0.5], [0, -0.72, 0.5, 0.5]], '=': [[0, 0.38, 1.7, 0.42], [0, -0.38, 1.7, 0.42]] };
  const sign = (k, color) => tint(merge(SIGNS[k].map((q) => tint(bar(...q), color))), color);

  function world(S) {
    S.sky([[0, '#ff9a3d'], [0.5, '#ffc078'], [1, '#ffe2bd']]);
    S.scene.fog = new THREE.Fog(0xffcf96, 26, 74); S.light({ sky: 0xffffff, ground: 0xe08a4a, hemi: 1.55, sun: 0xfff1da, sunI: 2.4, rim: 0xffffff, rimI: 0.4, dir: [-0.45, 1, 0.45] }); S.shade(0, 0, 14);
    // Squared paper underfoot
    const paper = K.canvasTex(512, 512, (c) => { c.fillStyle = '#fff4e2'; c.fillRect(0, 0, 512, 512); for (let i = 0; i <= 8; i++) { c.fillStyle = i % 4 ? 'rgba(236,140,60,0.35)' : 'rgba(226,110,30,0.6)'; c.fillRect(i * 64 - 1.5, 0, i % 4 ? 3 : 5, 512); c.fillRect(0, i * 64 - 1.5, 512, i % 4 ? 3 : 5); } }, true); paper.repeat.set(16, 11);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(130, 90).rotateX(-Math.PI / 2).translate(0, 0, -26), new THREE.MeshLambertMaterial({ map: paper })); floor.receiveShadow = true; S.world.add(floor);
    const pieces = [['+', -14, 3.4, -14, 1.7, 0x3ecf8e], ['x', 13.6, 3.6, -13, 1.7, 0xff5d73], ['/', -20, 7.8, -24, 2.1, 0x4da3ff], ['-', 19, 9.4, -24, 2.0, 0xb57bff], ['=', -7.5, 9.6, -26, 1.7, 0xffffff], ['+', 7, 11, -30, 2.2, 0xffd23f], ['x', -25, 13, -34, 2.6, 0xff8f3d], ['/', 27, 4.4, -26, 2.2, 0x2fd3d9]].map(([k, x, y, z, s, c], i) => { const m = S.add(sign(k, c), S.gloss({ roughness: 0.35 })); m.position.set(x, y, z); m.scale.setScalar(s); return { m, y, i }; });
    S.ticks.push((t) => pieces.forEach((q) => { const k = S.calm ? 0 : 1; q.m.position.y = q.y + Math.sin(t * 0.7 + q.i) * 0.35 * k; q.m.rotation.set(0, Math.sin(t * 0.45 + q.i * 1.4) * 0.5 * k, Math.sin(t * 0.3 + q.i) * 0.12 * k); }));
  }
  function hero(S) {
    const g = new THREE.Group(), q = M.build('twentyfour', S.env); q.scale.multiplyScalar(1.75); g.add(q); g.position.z = -3; S.live.add(g);
    S.ticks.push((t) => { const k = S.calm ? 0 : 1; q.rotation.y = 0.42 + Math.sin(t * 0.8) * 0.5 * k; q.position.y = 2.25 + Math.sin(t * 1.6) * 0.12 * k; });
    return g;
  }

  function game(S) {
    let tiles = [], cols = new Map(), key = '', mode = '', score = {}, fused = null;
    const tile = (text, color, size) => {
      const g = new THREE.Group(), m = S.add(tint(M.rbox(size, size, size * 0.42, size * 0.15), color), S.gloss(), g), t = M.text(String(text), size * 0.86, '#fff', '900 ' + (String(text).length > 1 ? 270 : 340) + 'px Inter, Arial, sans-serif');
      t.position.z = size * 0.215; m.add(t); S.live.add(g); return g;
    };
    const wipe = (g) => { S.live.remove(g); K.wipe(g); };
    function clear() { tiles.forEach(wipe); tiles = []; if (fused) wipe(fused); fused = null; cols.forEach((c) => wipe(c.g)); cols.clear(); key = mode = ''; S.reset(); }
    function line(now) {
      const all = S.list(), q = S.rows(all.length, ROW);
      all.forEach((p, i) => { p.tagUp = q[i].row > 0; p.party = false; S.go(p, q[i], { now }); });
      S.names = all.length <= 24; S.nameRoom = q.length && q[0].gap < 1.5 ? q[0].gap : 0;
    }
    /** The lowest the numbers can sit without a head in the way, seen from the camera. */
    function clearance() {
      const n = S.list().length, far = Math.max(1, St.SHAPE * S.over2d.clientHeight / Math.max(1, S.over2d.clientWidth)), cy = 3.2 + 2.2 * far, cz = 17.4 * far;
      return Math.max(1.1, ...S.rows(n, ROW).map((q) => cy + (5.2 * q.size + (q.row && n <= 24 ? 0.75 : 0) - cy) * (cz - ZT - 0.6) / (cz - q.z) + 0.15));
    }
    function problem(d, now) {
      const k = d.puzzleId + ':' + d.problemNumber; if (mode === 'race' && key === k && tiles.length) return;
      clear(); mode = 'race'; key = k; S.camTo({ x: 0, y: 5.4, z: 17.4, tx: 0, ty: 3.2, tz: 0, sx: 0.13 }, now ? 0 : 0.8); line(now);
      // Two by two, the same way round as on the phones, and always above everyone's heads.
      const low = clearance(), size = Math.min(2.65, (6.75 - low) / 2 - 0.1), step = size + 0.22;
      tiles = d.numbers.map((n, i) => {
        const g = tile(n, ORANGE, size), x = (i % 2 - 0.5) * step, y = low + size / 2 + (1 - Math.floor(i / 2)) * step; g.position.set(x, y, ZT); g.userData.y = y;
        if (!now) S.tween(0.65, (q) => { g.position.y = y + 10 * (1 - q); }, { ease: 'drop', delay: (1 - Math.floor(i / 2)) * 0.16 + (i % 2) * 0.09, enter: true });
        return g;
      });
    }
    function solved(r, now) {
      if (!tiles.length) problem({ puzzleId: r.puzzleId, problemNumber: '', numbers: r.numbers }, true);
      const w = r.winner && S.who(r.winner.id);
      S.camTo({ y: 4.3, ty: 1.95 }, now ? 0 : 0.7);   // lift everyone clear of the answer card
      if (!r.winner) { tiles.forEach((g, i) => S.tween(now ? 0 : 0.5, (q) => { g.rotation.z = (i % 2 ? -0.09 : 0.07) * q; g.children[0].material.color.setScalar(1 - 0.35 * q); }, { delay: now ? 0 : i * 0.06, ease: 'back' })); S.list().forEach((p) => S.mood(p, 'sad')); return; }
      const boom = () => { tiles.forEach((g) => { g.visible = false; }); fused = tile(24, GOLD, 3.6); fused.position.set(0, 3.5, -1.8); if (!now) { S.tween(0.5, (q) => fused.scale.setScalar(0.3 + 0.7 * q), { ease: 'back' }); S.burst(0, 4, -1, 120); } if (w) { w.party = true; if (!now) S.pop(w, '+1', '#fff'); S.go(w, { x: w.x * 0.92, z: w.z + 0.55, y: 0, size: w.size * 1.15 }, { now }).then(() => { w.tagUp = false; w.show = true; }); } };
      if (now) { boom(); return; }
      tiles.forEach((g) => { const x = g.position.x, y = g.position.y; S.tween(0.42, (q) => { g.position.x = x * (1 - q); g.position.y = y + (3.5 - y) * q; g.position.z = ZT + Math.sin(q * Math.PI) * 0.8; g.rotation.z = q * Math.sign(-x) * 0.6; }, { ease: 'in' }); });
      S.after(0.42, boom, 'boom');
    }
    /** Sprint: the leaders stand on columns as tall as their scores, everyone else in front. */
    function climb(lb, now) {
      const list = (lb || []).slice().sort((a, b) => b.score - a.score), top = list.slice(0, TALL), max = Math.max(500, ...top.map((p) => p.score)), n = top.length, gap = Math.min(1.75, 12.6 / Math.max(1, n));
      cols.forEach((c, id) => { if (!top.some((p) => String(p.id) === id)) { wipe(c.g); cols.delete(id); } });
      const rest = [];
      list.forEach((q, i) => {
        const p = S.who(q.id); if (!p) return;
        const up = score[p.id] !== undefined ? q.score - score[p.id] : 0; score[p.id] = q.score;
        if (up && !now) { p.hop = 1; S.pop(p, (up > 0 ? '+' : '\u2212') + Math.abs(up), up > 0 ? '#fff' : '#ff5a5a'); }
        if (i >= TALL) { rest.push(p); return; }
        let c = cols.get(p.id); const x = (i - (n - 1) / 2) * gap, h = 0.35 + Math.max(0, q.score) / max * 3.3;
        if (!c) { const g = new THREE.Group(); S.add(tint(M.rbox(gap * 0.88, 5, 1.5, 0.14).translate(0, -2.5, 0), p.color), S.gloss({ roughness: 0.4 }), g); S.live.add(g); g.position.set(x, 0.02, -1); cols.set(p.id, c = { g, h: 0.02, x, id: p.id }); }
        if (c.to === h && c.tx === x && !now) return;
        const a = c.h, b = c.x; c.to = h; c.tx = x; p.tagUp = true; p.show = true;
        const set = (k) => { c.h = a + (h - a) * k; c.x = b + (x - b) * k; c.g.position.set(c.x, c.h, -1); if (c.on || now) { p.x = c.x; p.y = c.h; p.z = -0.9; } };
        if (now || !c.on) { S.go(p, { x, y: h, z: -0.9, size: Math.min(0.45, gap * 0.27) }, { now, sec: 0.7 }).then(() => { c.on = true; }); }
        if (now) set(1); else S.tween(0.7, set, { key: 'col' + p.id, delay: c.on ? 0 : 0.01 });
      });
      S.rows(rest.length, { z: 4.6, wide: 12, back: 1.8, size: 0.36 }).forEach((q, i) => { const p = rest[i]; p.tagUp = false; p.show = q.gap > 0.9 && rest.length <= 14; if (Math.abs(p.x - q.x) > 0.05 || Math.abs(p.z - q.z) > 0.05) S.go(p, q, { now }); });
      S.nameRoom = gap;
    }
    return {
      views: ['intro', 'race', 'round', 'final'], leave() { clear(); score = {}; },
      on(kind, d, now) {
        if (kind === 'intro') { clear(); score = {}; S.camTo({ x: 0, y: 5.6, z: 17, tx: 0, ty: 3.4, tz: 0, sx: 0 }, now ? 0 : 1); line(now); }
        else if (kind === 'problem') problem(d, now);
        else if (kind === 'solved') solved(d, now);
        else if (kind === 'round') { clear(); mode = 'sprint'; S.camTo({ x: 0, y: 5.8, z: 17.4, tx: 0, ty: 3.0, tz: 0, sx: 0.13 }, now ? 0 : 1); climb(S.list().map((p) => ({ id: p.id, score: score[p.id] || 0 })), now); }
        else if (kind === 'scores') { if (mode === 'sprint') climb(d, now); }
        else if (kind === 'final') {
          clear(); S.camTo({ x: 0, y: 5.7, z: 17.4, tx: 0, ty: 3.1, tz: 0, sx: 0.14 }, now ? 0 : 1); const by = {}; (d || []).forEach((p) => (by[p.rank] = by[p.rank] || []).push(p));
          S.podium([1, 2, 3].map((r) => by[r]).map((g) => g && ({ players: g.map((p) => S.who(p.id)), names: g.map((p) => p.name), score: g[0].score.toLocaleString('en-US') + (g[0].score === 1 ? ' point' : ' points') })), { now });
        }
      },
    };
  }

  St.SCENES.twentyfour = { title: '24', accent: '#f97316', deep: '#b34a08', cam: { x: 0, y: 5.4, z: 16.5, tx: 0, ty: 2.9, tz: 0 }, world, hero, game, cast: (line, p, i) => C.CAST.animal(line, p.color, i) };
})();
