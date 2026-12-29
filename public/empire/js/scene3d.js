/* Empire — the castle at dusk (see /shared/3d/stage3d.js). Everyone wears a crown; the words are
 * stone tablets before the gate, and whoever goes first is picked by a hop from head to head. */
(function () {
  'use strict';
  const K = window.Kit3D, M = window.Models3D, C = window.Cast3D, St = window.Stage3D;
  if (!K || !M || !C || !St) return;
  const { THREE, tint, merge, lathe } = K, STONE = 0xd9cdbd, DARK = 0xb8a893, ROOF = 0xb5243c, GOLD = 0xffc23a, Z = -3;

  function tower(x, z, r, h) {
    const g = [tint(lathe([[r * 1.12, 0], [r * 1.02, 0.5], [r, h], [r * 1.22, h + 0.3], [r * 1.22, h + 0.9], [0, h + 0.9]], 40), (a, y) => (Math.floor(y * 1.6) & 1) ? STONE : 0xd0c3b1)];
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; g.push(tint(M.rbox(r * 0.36, 0.5, 0.26, 0.05, 2).translate(0, h + 1.1, r * 1.1).rotateY(a), STONE)); }
    g.push(tint(new THREE.ConeGeometry(r * 1.12, r * 2.3, 40).translate(0, h + 0.9 + r * 1.15, 0), ROOF), tint(new THREE.CylinderGeometry(0.05, 0.05, 1.7, 8).translate(0, h + 1.3 + r * 2.3, 0), 0x6a4a30), tint(M.rbox(0.95, 0.5, 0.05, 0.02, 2).translate(0.5, h + 1.85 + r * 2.3, 0), GOLD));
    [0.45, 0.75].forEach((k) => g.push(tint(M.rbox(0.36, 0.85, 0.1, 0.05, 2).translate(0, h * k, r * 1.03), 0xffd98a)));
    return merge(g.map((q) => q.translate(x, 0, z)));
  }
  function wall(x, z, w, h) { const g = [tint(M.rbox(w, h, 1, 0.08, 2).translate(x, h / 2, z), DARK)]; for (let i = 0, n = Math.floor(w / 0.9); i < n; i++) g.push(tint(M.rbox(0.52, 0.56, 1.06, 0.06, 2).translate(x + (i - (n - 1) / 2) * 0.9, h + 0.24, z), STONE)); return merge(g); }
  function world(S) {
    S.sky([[0, '#26205c'], [0.45, '#8a4a86'], [0.75, '#f29a6a'], [1, '#ffd08a']]);
    S.scene.fog = new THREE.Fog(0xd98a78, 38, 100); S.light({ sky: 0xffe6d6, ground: 0x7a8a4a, hemi: 1.45, sun: 0xffe2b0, sunI: 2.5, rim: 0xb0a0ff, rimI: 0.6, dir: [-0.55, 1, 0.5] }); S.shade(0, 0, 18);
    const grass = new THREE.PlaneGeometry(150, 100, 80, 60).rotateX(-Math.PI / 2).translate(0, 0, -28);
    S.add(tint(grass, (x, y, z) => Math.abs(x - Math.sin(z * 0.12) * 0.8) < 2.6 + Math.max(0, z) * 0.25 ? 0xd9b98a : (Math.sin(x * 0.8 + z * 0.4) + Math.sin(z * 0.8 - x * 0.3)) > 0.2 ? 0x74a84a : 0x6b9e45), K.lam()).castShadow = false;
    const q = K.rng(9), hills = []; for (let i = 0; i < 9; i++) hills.push(tint(M.orb(1, -48 + i * 12, -2, -46 - q() * 8, 11 + q() * 5, 6 + q() * 5, 6), i & 1 ? 0x5f8a5a : 0x6f9a62)); S.add(merge(hills), K.lam()).castShadow = false;
    const gate = [tint(M.rbox(4.6, 6.4, 2, 0.12).translate(0, 3.2, -14), STONE), tint(M.rbox(2.5, 3.4, 0.3, 0.12).translate(0, 1.7, -12.95), 0x6a4224), tint(new THREE.CylinderGeometry(1.25, 1.25, 0.3, 32).rotateX(Math.PI / 2).translate(0, 3.4, -12.95), 0x6a4224), tint(M.orb(0.14, 0.4, 1.9, -12.75), GOLD)];
    for (let i = -2; i <= 2; i++) gate.push(tint(M.rbox(0.56, 0.6, 2.06, 0.06, 2).translate(i * 0.95, 6.65, -14), STONE));
    S.add(merge([merge(gate), wall(-6.4, -14.4, 8.6, 4.2), wall(6.4, -14.4, 8.6, 4.2), tower(-3.3, -13.6, 1.35, 7.2), tower(3.3, -13.6, 1.35, 7.2), tower(-11.4, -14, 1.7, 6), tower(11.4, -14, 1.7, 6), tower(0, -20, 2.6, 10.5), tower(-7, -21, 1.6, 9), tower(7, -21, 1.6, 9)]), K.toon());
    const trees = []; for (let i = 0; i < 20; i++) { const k = i & 1 ? 1 : -1, x = k * (15 + q() * 17), z = -5 - q() * 18, s = 0.9 + q() * 0.7; trees.push(tint(new THREE.CylinderGeometry(0.2 * s, 0.26 * s, 1.2 * s, 10).translate(x, 0.6 * s, z), 0x7a4f30)); [0, 1, 2].forEach((j) => trees.push(tint(new THREE.ConeGeometry((1.5 - j * 0.35) * s, 1.8 * s, 24).translate(x, (1.7 + j * 1.05) * s, z), j & 1 ? 0x3f7a4a : 0x47864f))); }
    S.add(merge(trees), K.toon());
  }
  function hero(S) {
    const g = new THREE.Group(), q = M.build('empire', S.env); q.scale.multiplyScalar(1.7); g.add(q); g.position.z = -3; S.live.add(g);
    S.ticks.push((t) => { const k = S.calm ? 0 : 1; q.position.y = 2.6 + Math.sin(t * 1.4) * 0.1 * k; q.rotation.y = Math.sin(t * 0.6) * 0.5 * k; });
    return g;
  }

  function game(S) {
    let wall = null, tool = '', first = null, on = false;
    const noWall = () => { if (wall) { S.live.remove(wall.g); K.wipe(wall.g); wall.words.forEach((w) => S.unpin(w)); } wall = null; };
    const find = (name) => S.list().find((p) => p.name === name);
    function crowd(now, low) {
      const all = S.list(), q = S.rows(all.length, { z: low ? 5.0 : 3.8, wide: low ? 12.6 : 11.2, back: 1.9, size: low ? 0.4 : 0.5 });
      all.forEach((p, i) => { p.party = false; p.tagUp = q[i].row > 0; p.show = all.length <= 18; S.go(p, q[i], { now }); }); S.names = true; S.nameRoom = q.length && q[0].gap < 1.5 ? q[0].gap : 0;
    }
    const wide = (now) => S.camTo({ x: 0, y: 5.6, z: 17.6, tx: 0, ty: 3.5, tz: 0, sx: 0.14 }, now ? 0 : 0.8);
    /** Tablets for every word, as many across as they need to stay readable. */
    function tablets(items, now) {
      noWall(); const n = items.length, cols = n <= 6 ? 3 : n <= 16 ? 4 : n <= 25 ? 5 : 6, lines = Math.ceil(n / cols), w = 16.2 / cols - 0.18, h = Math.min(1.5, 7.2 / lines - 0.14), g = new THREE.Group(); S.live.add(g); wall = { g, words: [] };
      S.camTo({ x: 0, y: 6.2, z: 20, tx: 0, ty: 4.0, tz: 0, sx: 0.14 }, now ? 0 : 0.8);
      items.forEach((it, i) => {
        const r = Math.floor(i / cols), inRow = r === lines - 1 ? n - r * cols : cols, x = (i % cols - (inRow - 1) / 2) * (w + 0.18), y = 2.0 + (lines - 1 - r) * (h + 0.14) + h / 2, m = S.add(merge([tint(M.rbox(w, h, 0.5, 0.12), it.bot ? 0xe8c15a : 0xcdbfa9), tint(M.rbox(w - 0.2, h - 0.2, 0.54, 0.1), it.bot ? 0xffe9b0 : 0xfff6e4)]), S.gloss({ roughness: 0.6 }), g);
        m.position.set(x, y, Z); if (!now) { m.position.y = y + 9; S.tween(0.55, (k) => { m.position.y = y + 9 * (1 - k); }, { ease: 'drop', delay: (lines - 1 - r) * 0.12 + (i % cols) * 0.04 }); }
        const b = document.createElement('div'); b.textContent = it.word; if (it.player) { const s = document.createElement('small'); s.textContent = it.player; b.appendChild(s); }
        wall.words.push(S.sheet({ cls: 'em-word', w: w - 0.34, h: h - 0.24, max: it.player ? 0.42 : 0.46, at: () => [m.position.x, m.position.y, Z + 0.28], html: b.innerHTML }));
      });
    }
    return {
      views: ['game'], leave() { noWall(); tool = ''; first = null; on = false; S.reset(); },
      on(kind, d, now) {
        if (kind === 'game') { if (on && !now) return; on = true; noWall(); S.reset(); wide(now); crowd(now); tool = ''; }
        else if (kind === 'tool') {
          if (!on || (d.id === tool && !d.fresh)) return; tool = d.id; first = null;
          if (d.items && d.items.length) { tablets(d.items, now); crowd(now, true); if (d.id === 'attributionDisplay') S.list().forEach((p) => { p.party = true; S.after(2.5, () => { p.party = false; }, 'joy' + p.id); }); }
          else { noWall(); wide(now); crowd(now); }
        }
        else if (kind === 'spin') { const p = find(d); if (first) { first = null; noWall(); wide(now); crowd(true); } else if (wall) { noWall(); wide(now); crowd(now); tool = ''; } if (p) { S.list().forEach((q) => { q.party = false; }); p.hop = 1; p.y = 0; } }
        else if (kind === 'first') { const p = find(d); if (!p) return; first = p; p.party = true; S.camTo({ x: 0, y: 5.6, z: 20, tx: 0, ty: 3.0, tz: 0, sx: 0.14 }, now ? 0 : 0.7); S.go(p, { x: 0, y: 0, z: 6, size: 0.72 }, { now }).then(() => { if (first !== p) return; p.show = true; p.tagUp = false; if (!now) S.burst(p.x, 3, p.z, 160); }); }
        else if (kind === 'rest') { if (first) { first = null; wide(now); crowd(now); } }
      },
    };
  }

  St.viewName = () => (document.getElementById('viewHostGame').offsetWidth ? 'game' : '');
  St.SCENES.empire = { title: 'Empire', accent: '#f0b429', deep: '#a8740a', ink: '#2a1a06', cam: { x: 0, y: 5.2, z: 16.5, tx: 0, ty: 2.9, tz: 0 }, world, hero, game, cast: (line, p, i) => C.CAST.royal(line, p.color, i) };
})();
