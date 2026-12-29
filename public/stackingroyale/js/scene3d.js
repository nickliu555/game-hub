/* Stacking Royale — the arena (see /shared/3d/stage3d.js). The leaders' boards are towers of solid
 * blocks with their player on top, attacks fly across as blocks, and everyone else watches below. */
(function () {
  'use strict';
  const K = window.Kit3D, M = window.Models3D, C = window.Cast3D, St = window.Stage3D;
  if (!K || !M || !C || !St) return;
  const { THREE, tint, merge } = K, CELL = 0.42, BW = CELL * 10, BH = CELL * 20, GAP = 5.35, Z = -2.4, MAX = 212;
  const HUE = { I: 0x22c7e8, O: 0xffce2e, T: 0xb45cf5, S: 0x3fd07a, Z: 0xf4495c, J: 0x3f86ff, L: 0xff9a2e, X: 0x8b87a0 };
  const SHAPE = { I: [[0, 0], [1, 0], [2, 0], [3, 0]], O: [[0, 0], [1, 0], [0, 1], [1, 1]], T: [[0, 0], [1, 0], [2, 0], [1, 1]], S: [[0, 0], [1, 0], [1, 1], [2, 1]], Z: [[0, 1], [1, 1], [1, 0], [2, 0]], J: [[0, 0], [1, 0], [2, 0], [0, 1]], L: [[0, 0], [1, 0], [2, 0], [2, 1]] };
  const piece = (t, size) => merge(SHAPE[t].map(([x, y]) => tint(M.rbox(size * 0.97, size * 0.97, size * 0.97, size * 0.16, 6).translate((x - 1) * size, (y - 0.5) * size, 0), HUE[t])));

  function world(S) {
    S.sky([[0, '#140a33'], [0.55, '#3a1f7d'], [0.85, '#7a3fb8'], [1, '#2a165c']]);
    S.scene.fog = new THREE.Fog(0x3a1f7d, 36, 90); S.light({ sky: 0xe6dcff, ground: 0x5a3aa0, hemi: 1.45, sun: 0xffffff, sunI: 2.3, rim: 0x7ad8ff, rimI: 0.8, dir: [-0.35, 1, 0.6] }); S.shade(0, 0, 17);
    const tiles = K.canvasTex(512, 512, (c) => { c.fillStyle = '#3b2478'; c.fillRect(0, 0, 512, 512); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) & 1 ? '#432a86' : '#3a2275'; c.beginPath(); c.roundRect ? c.roundRect(i * 128 + 5, j * 128 + 5, 118, 118, 16) : c.rect(i * 128 + 5, j * 128 + 5, 118, 118); c.fill(); } }, true); tiles.repeat.set(12, 9);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(130, 96).rotateX(-Math.PI / 2).translate(0, 0, -26), new THREE.MeshLambertMaterial({ map: tiles })); floor.receiveShadow = true; S.world.add(floor);
    const q = K.rng(21), drift = Object.keys(SHAPE).concat(['T', 'L', 'S', 'I', 'Z']).map((t, i) => {
      const m = S.add(piece(t, 1.15 + q() * 0.6), S.gloss({ roughness: 0.4 })), side = i & 1 ? 1 : -1, x = side * (8 + q() * 17), y = 5 + q() * 12; m.castShadow = false; m.position.set(x, y, -15 - q() * 12); m.rotation.set(q() * 6, q() * 6, q() * 6);
      return { m, y, a: q() * 6, v: 0.1 + q() * 0.2 };
    });
    S.ticks.push((t, dt) => { if (S.calm) return; drift.forEach((d) => { d.m.position.y = d.y + Math.sin(t * 0.4 + d.a) * 0.7; d.m.rotation.x += d.v * dt; d.m.rotation.y += d.v * dt; }); });
  }
  function hero(S) {
    const g = new THREE.Group(), q = M.build('stackingroyale', S.env); q.scale.multiplyScalar(2); g.add(q); g.position.z = -2.5; S.live.add(g);
    S.ticks.push((t) => { const k = S.calm ? 0 : 1; q.position.y = 2.7 + Math.sin(t * 1.4) * 0.12 * k; q.rotation.y = Math.sin(t * 0.7) * 0.5 * k; });
    return g;
  }

  function game(S) {
    const slots = []; let match = null, count = 0, base = 1.5, crowdKey = '', finalKey = '';
    const G = { cell: null, mat: null, ghost: null }, D = new THREE.Object3D(), col = new THREE.Color();
    const wipe = (g) => { S.live.remove(g); K.wipe(g); };
    const clear = () => { slots.forEach((b) => { if (b) { S.unpin(b.plate); wipe(b.g); } }); slots.length = 0; match = null; count = 0; crowdKey = ''; finalKey = ''; S.reset(); };
    function board(i, n) {
      const g = new THREE.Group(), x = (i - (n - 1) / 2) * GAP, rim = S.gloss({ roughness: 0.35, color: 0xffffff }), white = (geo) => tint(geo, 0xffffff);
      S.add(tint(new THREE.BoxGeometry(BW, BH, 0.1).translate(0, BH / 2, -CELL * 0.62), (px, py) => 0x1b1238), K.lam(), g);
      const lines = []; for (let c = 1; c < 10; c++) lines.push(tint(new THREE.BoxGeometry(0.022, BH, 0.02).translate((c - 5) * CELL, BH / 2, -CELL * 0.48), 0x33245f)); for (let r = 1; r < 20; r++) lines.push(tint(new THREE.BoxGeometry(BW, 0.022, 0.02).translate(0, r * CELL, -CELL * 0.48), 0x33245f)); S.add(merge(lines), K.flat(), g).castShadow = false;
      S.add(merge([white(M.rbox(0.24, BH + 0.24, 0.72, 0.09).translate(-BW / 2 - 0.13, BH / 2, 0)), white(M.rbox(0.24, BH + 0.24, 0.72, 0.09).translate(BW / 2 + 0.13, BH / 2, 0)), white(M.rbox(BW + 0.5, 0.24, 0.72, 0.09).translate(0, -0.13, 0)), white(M.rbox(BW + 0.5, 0.24, 0.9, 0.09).translate(0, BH + 0.13, 0))]), rim, g);
      const stand = S.add(tint(M.rbox(BW + 0.7, base, 1.7, 0.14).translate(0, -base / 2 - 0.26, 0), 0x2a1a58), S.gloss({ roughness: 0.5 }), g); stand.receiveShadow = true;
      if (!G.cell) { G.cell = M.rbox(CELL * 0.95, CELL * 0.95, CELL * 0.95, CELL * 0.15, 4); }
      const cells = new THREE.InstancedMesh(G.cell.clone(), S.gloss({ roughness: 0.32 }), MAX), ghost = new THREE.InstancedMesh(G.cell.clone(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.26, depthWrite: false }), 4);
      cells.geometry.deleteAttribute('color'); ghost.geometry.deleteAttribute('color'); [cells, ghost].forEach((m) => { m.material.vertexColors = false; m.frustumCulled = false; m.count = 0; m.setColorAt(0, col.set(0xffffff)); g.add(m); }); cells.castShadow = false;
      g.position.set(x, base + 0.26, Z); S.live.add(g);
      const b = { g, x, rim, cells, ghost, id: null, key: '', lines: 0, locks: 0, shake: 0 };
      b.plate = S.sheet({ cls: 'sr-plate', w: BW + 0.3, h: 1.12, max: 0.46, at: () => [x, base - 0.62, Z + 0.88], html: '' });
      return b;
    }
    const spot = (b) => ({ x: b.x, y: base + 0.26 + BH + 0.26, z: Z, size: 0.42 });
    function put(mesh, i, x, y, type, dim) { D.position.set((x - 4.5) * CELL, (19.5 - y) * CELL, 0); D.updateMatrix(); mesh.setMatrixAt(i, D.matrix); col.set(HUE[type] || HUE.X); if (dim) { const v = (col.r + col.g + col.b) / 3 * 0.42; col.setRGB(v, v, v * 1.15); } mesh.setColorAt(i, col); }
    function draw(b, view, out, now) {
      const key = view.grid.map((r) => Array.from(r).join('')).join('') + JSON.stringify(view.active) + JSON.stringify(view.ghost) + out; if (key === b.key) return; b.key = key;
      let n = 0; view.grid.forEach((row, y) => Array.from(row).forEach((t, x) => { if (t !== '_') put(b.cells, n++, x, y, t, out); }));
      if (!out) (view.active || []).forEach((c) => { if (c.y >= 0) put(b.cells, n++, c.x, c.y, c.type); });
      b.cells.count = n; n = 0; if (!out) (view.ghost || []).forEach((c) => { if (c.y >= 0) put(b.ghost, n++, c.x, c.y, c.type); }); b.ghost.count = n;
      [b.cells, b.ghost].forEach((m) => { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });
      if (!now && view.lines > b.lines && view.locks > b.locks) cleared(b, (view.clearRows || []).filter((r) => r >= 0 && r < 20), view.lines - b.lines);
      b.lines = view.lines; b.locks = view.locks;
    }
    /** Finished rows flash across the board and spray. */
    function cleared(b, rows, n) {
      rows.slice(0, 4).forEach((r) => {
        const y = (19.5 - r) * CELL, m = new THREE.Mesh(new THREE.BoxGeometry(BW, CELL, CELL * 1.1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true })); m.position.set(0, y, 0.05); b.g.add(m);
        S.tween(0.42, (k) => { m.scale.set(1 + k * 0.1, 1 - k * 0.85, 1); m.material.opacity = 1 - k; }).then(() => { b.g.remove(m); K.wipe(m); }); S.burst(b.x, base + y - 1, Z + 0.7, 7 * n);
      });
      const p = S.who(b.id); if (p) { p.hop = 1; if (n >= 2) S.pop(p, n === 4 ? 'Four lines!' : n + ' lines', '#ffe066'); }
    }
    function crowd(rest, now) {
      const key = rest.map((p) => p.id).join() + '|' + base; if (key === crowdKey) return; crowdKey = key;
      const q = S.rows(rest.length, { z: rest.length > 12 ? 5.4 : 3.6, wide: 18, back: 1.3, size: 0.42 }); S.nameRoom = q.length && q[0].gap < 1.5 ? q[0].gap : 0;
      rest.forEach((p, i) => { p.tagUp = false; S.go(p, q[i], { now }).then(() => { p.show = rest.length <= 14 && q[i].row === 0; }); p.show = false; });
    }
    function play(d, now) {
      const s = d.state, picked = d.selected.slice(0, 4), n = Math.min(4, Math.max(1, picked.length)), all = S.list(), many = all.length > 4;
      if (match !== s.matchId || count !== n) { clear(); match = s.matchId; count = n; base = many ? 2.5 : 1.5; const wide = n > 3 ? 1.02 : n > 2 ? 0.98 : 0.95; S.camTo({ x: 0, y: 7.2, z: Z + (many ? 29 : 27.5) * wide, tx: 0, ty: many ? 7 : 6.7, tz: Z, sx: 0.14 }, now ? 0 : 0.8); for (let i = 0; i < n; i++) slots.push(board(i, n)); }
      // Whoever still leads keeps their board; newcomers take the ones that came free.
      const fresh = picked.filter((id) => !slots.some((b) => b.id === id));
      slots.forEach((b) => { if (!picked.includes(b.id)) { b.id = fresh.shift() || null; b.key = b.text = ''; b.lines = Infinity; const p = S.who(b.id); if (p) { b.rim.color.set(p.color); S.go(p, spot(b), { now, sec: 0.7 }).then(() => { p.show = false; }); p.show = false; } } });
      const by = {}; s.players.forEach((p) => { by[p.id] = p; });
      slots.forEach((b) => {
        const r = by[b.id], p = S.who(b.id); if (!r) return; const out = r.alive === false, text = r.name + '|' + (out ? 'Out' : (r.lines || 0));
        if (r.view) draw(b, r.view, out, now);
        if (b.text !== text) { b.text = text; const name = document.createElement('b'); name.textContent = r.name; name.style.color = r.color; b.plate.say({ html: name.outerHTML + '<small>' + (out ? 'Topped out' : (r.lines || 0) + (r.lines === 1 ? ' line' : ' lines')) + '</small>' }); b.rim.color.set(out ? '#5b5470' : r.color); }
        if (p) { const won = s.phase === 'GAME_OVER' && s.winnerIds.includes(b.id); p.party = won; if (won && !b.won && !now) S.burst(b.x, base + BH, Z + 1, 160); b.won = won; if (p.out !== out) { p.out = out; S.mood(p, out ? 'sad' : 'happy'); } }
      });
      crowd(all.filter((p) => !slots.some((b) => b.id === p.id)), now);
      all.forEach((p) => { const r = by[p.id], out = r && r.alive === false; if (p.out !== !!out) { p.out = !!out; S.mood(p, out ? 'sad' : 'happy'); } });
    }
    function attack(e) {
      const at = (id) => { const b = slots.find((q) => q.id === id), p = S.who(id); return b ? { x: b.x, y: base + 4.6, z: Z + 0.8, b } : p ? { x: p.x, y: 1.2, z: p.z, p } : null; }, a = at(e.from), b = at(e.to), n = Math.min(4, e.rows || 1); if (!a || !b || S.calm) return;
      for (let i = 0; i < n; i++) {
        const m = S.add(tint(M.rbox(0.5, 0.5, 0.5, 0.09, 4), HUE.X), S.gloss({ roughness: 0.4 }), S.live); m.position.set(a.x, a.y, a.z); m.visible = false;
        S.tween(0.6, (k, raw) => { m.visible = true; m.position.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k + Math.sin(raw * Math.PI) * 2.6, a.z + (b.z - a.z) * k + Math.sin(raw * Math.PI) * 2.4); m.rotation.set(raw * 7, raw * 5, 0); }, { delay: i * 0.09 }).then(() => { S.live.remove(m); K.wipe(m); if (i) return; if (b.b) b.b.shake = 1; if (b.p) b.p.hop = 1; });
      }
    }
    S.ticks.push((t, dt) => slots.forEach((b) => { if (!b.shake) return; b.shake = Math.max(0, b.shake - dt * 2.4); b.g.position.x = b.x + Math.sin(t * 60) * 0.12 * b.shake; }));
    return {
      views: ['match', 'final'], leave: clear,
      on(kind, d, now) {
        if (kind === 'attack') { if (!now && match !== null) attack(d); return; }
        if (kind === 'match') play(d, now);
        else if (kind === 'final') {
          const s = d.state, key = s.matchId + s.players.map((p) => p.id).join(); if (finalKey === key) return; clear(); finalKey = key;
          S.list().forEach((p) => { p.out = false; }); S.camTo({ x: 0, y: 5.7, z: 17.4, tx: 0, ty: 3.1, tz: 0, sx: 0.14 }, now ? 0 : 0.8);
          const steps = Array.from(new Set(s.players.map((p) => p.placement).filter(Boolean))).sort((a, b) => a - b).slice(0, 3).map((n) => s.players.filter((p) => p.placement === n));
          S.podium(steps.map((g) => ({ players: g.map((p) => S.who(p.id)), names: g.map((p) => p.name), score: Math.max(...g.map((p) => p.lines || 0)) + ' lines' })), { now });
        }
      },
    };
  }

  St.viewName = () => ['match', 'final'].find((n) => !document.getElementById('view-' + n).hidden) || '';
  St.SCENES.stackingroyale = { title: 'Stacking Royale', accent: '#a855f7', deep: '#6d28d9', ink: '#fff', cam: { x: 0, y: 5.2, z: 16.5, tx: 0, ty: 2.9, tz: 0 }, world, hero, game, cast: (line, p) => C.CAST.cube(line, p.color) };
})();
