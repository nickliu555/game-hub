/* Herd Mind — the field (see /shared/3d/stage3d.js). Everyone is a cow with patches in
 * their own color; matching answers gather under a sign, and the odd one out turns pink. */
(function () {
  'use strict';
  const K = window.Kit3D, M = window.Models3D, C = window.Cast3D, St = window.Stage3D;
  if (!K || !M || !C || !St) return;
  const { THREE, tint, merge } = K, PINK = 0xff9cc4, SIGNS = 5;
  const lump = (x, z) => 2.7 * Math.exp(-((x + 15) ** 2 + (z + 9) ** 2) / 60) + 3.6 * Math.exp(-((x - 16) ** 2 + (z + 12) ** 2) / 90);
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; };

  function world(S) {
    S.sky([[0, '#5db7ee'], [0.55, '#bfe6f7'], [0.75, '#ffe9cf']]);
    S.scene.fog = new THREE.Fog(0xd8ecec, 34, 92); S.light({ sky: 0xffffff, ground: 0x7fae5a, hemi: 1.7, sun: 0xfff0cf, sunI: 2.5, rim: 0xffffff, rimI: 0.3, dir: [-0.5, 1, 0.45] }); S.shade(0, 1, 14);
    const lawn = new THREE.PlaneGeometry(150, 110, 90, 70).rotateX(-Math.PI / 2).translate(0, 0, -28), p = lawn.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, lump(p.getX(i), p.getZ(i)));
    lawn.computeVertexNormals();
    S.add(tint(lawn, (x, y, z) => (Math.floor((x + 200) / 2.6) + Math.floor((z + 200) / 2.6)) % 2 ? 0x86cf56 : 0x7cc64e), K.lam()).castShadow = false;
    S.add(merge([[-30, -48, 20], [2, -58, 26], [34, -50, 22], [58, -58, 24], [-58, -56, 24]].map(([x, z, r], i) => tint(M.orb(r, x, -r * 0.72, z, 1.3, 1, 0.7), i % 2 ? 0x8fd07a : 0x79c06c))), K.lam()).castShadow = false;
    const r = K.rng(9), trees = [];
    for (let i = 0; i < 26; i++) { const x = -34 + r() * 68, z = -16 - r() * 20; if (Math.abs(x) < 8 && z > -20) continue; const h = 0.8 + r() * 0.7, y = lump(x, z); trees.push(tint(new THREE.CylinderGeometry(0.22 * h, 0.32 * h, 1.6 * h, 10).translate(x, y + 0.8 * h, z), 0x8a5a38), tint(M.orb(1.25 * h, x, y + 2.5 * h, z), 0x4ea64a), tint(M.orb(0.95 * h, x + 0.7 * h, y + 1.95 * h, z + 0.3), 0x5cb554), tint(M.orb(0.85 * h, x - 0.75 * h, y + 2.0 * h, z + 0.2), 0x479c45)); }
    S.add(merge(trees), K.toon());
    const f = [];
    for (let x = -30; x <= 30; x += 2) { const y = lump(x, -11); f.push(tint(M.rbox(0.24, 1.5, 0.2, 0.06, 4).translate(x, y + 0.7, -11), 0xfffaf0)); if (x < 30) { const y2 = lump(x + 2, -11); [0.5, 1.05].forEach((h) => f.push(tint(K.rod([x, y + h, -11], [x + 2, y2 + h, -11], 0.075, 8), 0xfffaf0))); } }
    S.add(merge(f), K.toon());
    const barn = S.add(merge([tint(M.rbox(7, 4.4, 5, 0.1, 4).translate(0, 2.2, 0), 0xd2453f), tint(K.slab([[-3.9, 4.2], [3.9, 4.2], [2.6, 6.2], [0, 7.4], [-2.6, 6.2]], -2.7, 2.7), 0x5c4a52), tint(K.slab([[-3.3, 4.2], [3.3, 4.2], [2.2, 5.95], [0, 6.95], [-2.2, 5.95]], 2.6, 2.78), 0xd2453f), tint(M.rbox(2.6, 3.1, 0.2, 0.06, 4).translate(0, 1.55, 2.5), 0xfffaf0), tint(M.rbox(2.2, 2.8, 0.24, 0.06, 4).translate(0, 1.4, 2.52), 0xb23733), tint(M.orb(0.55, 0, 5.4, 2.75, 1, 1, 0.2), 0xfffaf0)]), K.toon());
    barn.position.set(17, lump(17, -17) - 0.6, -18); barn.rotation.y = -0.45;
    const blooms = []; for (let i = 0; i < 110; i++) { const x = -17 + r() * 34, z = -10 + r() * 17, y = lump(x, z); blooms.push(tint(new THREE.SphereGeometry(0.075, 8, 6).scale(1, 0.4, 1).translate(x, y + 0.05, z), [0xffffff, 0xffe98a, 0xffd0e2][i % 3])); }
    S.add(merge(blooms), K.lam());
    const clouds = [[-14, 15, -44], [9, 18, -50], [26, 14, -46]].map(([x, y, z]) => { const c = S.add(merge([[0, 0, 2.3], [2.4, -0.4, 1.7], [-2.4, -0.5, 1.6], [1, 0.9, 1.6]].map((q) => tint(M.orb(q[2], q[0], q[1], 0, 1.2, 0.8, 0.7), 0xffffff))), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })); c.castShadow = false; c.position.set(x, y, z); return c; });
    S.ticks.push((t, dt) => clouds.forEach((c) => { c.position.x += dt * 0.35; if (c.position.x > 44) c.position.x = -44; }));
  }
  /** A cowbell, not a cow: the only cows in the lobby are the players. */
  function hero(S) {
    const g = new THREE.Group(), bell = new THREE.Group(), gold = 0xffc53d, pts = [[0, 1.05], [0.62, 1.05], [0.78, 0.95], [0.86, 0.7], [1.12, -0.75], [1.3, -1.05], [1.2, -1.12], [1.02, -0.75], [0.76, 0.6], [0, 0.85]];
    S.add(tint(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 60).scale(1.15, 1, 0.8).translate(0, -1.2, 0), gold), S.gloss({ side: THREE.DoubleSide }), bell);
    S.add(merge([tint(new THREE.TorusGeometry(0.42, 0.13, 14, 40).translate(0, 0.02, 0), 0xb9791a), tint(M.orb(0.3, 0, -2.35, 0), 0x8a5a14), tint(new THREE.TorusGeometry(1.0, 0.07, 10, 60).rotateX(Math.PI / 2).scale(1.15, 1, 0.8).translate(0, -1.62, 0), 0xe86aa6)]), S.gloss(), bell);
    bell.position.y = 4.15; bell.scale.setScalar(1.25); g.add(bell); g.position.z = -3.2; S.live.add(g);
    S.ticks.push((t) => { const k = S.calm ? 0 : 1; bell.rotation.z = Math.sin(t * 2.1) * 0.2 * k; bell.rotation.y = 0.35 + Math.sin(t * 0.5) * 0.3 * k; });
    return g;
  }

  function game(S) {
    let signs = [], pink = null, done = new Set();
    const coat = (id) => {
      if (id === pink) return;
      [[pink, undefined], [id, PINK]].forEach(([w, c]) => { const p = w && S.who(w); if (p) S.dress(p, C.CAST.cow(S.line, p.color, p.look, c)); });
      pink = id || null;
    };
    function clear() { signs.forEach((g) => { S.live.remove(g); K.wipe(g); }); signs = []; S.reset(); }
    /** Everyone wanders off to a spot of their own to graze. */
    function graze(now) {
      const all = S.list(), n = all.length, r = K.rng(5 + n), taken = [], near = Math.sqrt(118 / Math.max(6, n)) * 0.78;
      all.forEach((p) => { let x, z, k = 0; do { z = -3.6 + r() * 8.4; x = (r() * 2 - 1) * (8 - Math.max(0, z) * 0.34); } while (taken.some((q) => Math.hypot(q[0] - x, (q[1] - z) * 0.8) < near * (1 - k / 500)) && k++ < 400); taken.push([x, z]); S.go(p, { x, y: 0, z, size: Math.min(0.47, near * 0.24) }, { now }).then(() => { p.graze = !done.has(p.id); }); });
      S.nameRoom = n > 12 ? near : 0; S.names = n <= 30;
    }
    /** Every answer gets a sign. Past five, the stragglers share the last one. */
    function sort(groups, cow) {
      const list = groups.map((g) => ({ label: g.label, ids: g.members.map((m) => m.playerId), names: g.members.map((m) => m.name), top: g.isMajority, cow: g.members.length === 1 && g.members[0].playerId === cow }));
      if (list.length <= SIGNS) return list;
      const keep = list.slice(0, SIGNS - 1), odd = list.slice(SIGNS - 1), c = odd.findIndex((g) => g.cow);
      if (c >= 0) { odd.push(keep.pop()); keep.push(odd.splice(c, 1)[0]); }
      keep.push({ label: odd.map((g) => g.label).join(' · '), ids: odd.flatMap((g) => g.ids), names: odd.flatMap((g) => g.names), many: odd.length });
      return keep;
    }
    function reveal(r, now) {
      clear(); S.camTo({ x: 0, y: 6.4, z: 16.8, tx: 0, ty: 2.55, tz: 0, sx: 0.14 }, now ? 0 : 1);
      if (!r.cowMovedTo) coat(r.cowHolderId);
      const list = sort(r.groups || [], r.cowMovedTo), n = list.length, all = S.list().length, wide = 13.6, w = Math.min(3.4, wide / n - 0.25), wood = K.toon();
      const xs = list.map((g, i) => (i - (n - 1) / 2) * (wide / Math.max(n, 3.4)));
      list.forEach((g, i) => {
        const post = new THREE.Group(), h = 1.75; post.position.set(xs[i], now ? 2.95 : -3, -2.6); S.live.add(post); signs.push(post);
        post.add(K.solid(merge([tint(M.rbox(w, h, 0.22, 0.09), g.top ? 0xffd36b : 0xe9b877), tint(M.rbox(w + 0.14, 0.13, 0.3, 0.05).translate(0, h / 2, 0), 0xa86f3c), tint(M.rbox(w + 0.14, 0.13, 0.3, 0.05).translate(0, -h / 2, 0), 0xa86f3c), tint(M.rbox(0.24, 2.4, 0.2, 0.07).translate(0, -h / 2 - 1, -0.12), 0xa86f3c)]), wood, S.line));
        if (!now) S.tween(0.6, (q) => { post.position.y = -3 + 5.95 * q; }, { ease: 'back', delay: 0.1 + i * 0.1, enter: true });
        const who = g.names.length > 3 ? g.names.slice(0, 2).join(', ') + ' & ' + (g.names.length - 2) + ' more' : g.names.join(', ');
        S.sheet({ cls: 'hm-sign', w: w - 0.24, h: h - 0.22, max: 0.3, at: () => [post.position.x, post.position.y, -2.45], html: esc(g.label) + '<small>' + esc(who) + '</small>' });
        const m = g.ids.length, room = Math.min(3.2, wide / n - 0.2), per = Math.max(2, Math.ceil(Math.sqrt(m * 1.3))), gap = Math.min(1.45, room / per), size = Math.min(0.45, gap * 0.36);
        g.ids.forEach((id, j) => {
          const p = S.who(id); if (!p) return;
          const row = Math.floor(j / per), c = Math.min(per, m - row * per), ready = () => { if (g.top) { if (!now) { p.hop = 1; S.pop(p, '+1', '#ffe066'); } p.party = true; } };
          p.tagUp = !row && m > per; p.show = all <= 16;
          S.go(p, { x: xs[i] + (j % per - (c - 1) / 2) * gap, y: 0, z: -0.7 + row * size * 3.6, size }, { now, delay: now ? 0 : 0.5 + j * 0.03 }).then(() => { p.show = all <= 16; if (now) ready(); else S.after(0.9 + j * 0.07, ready); });
        });
      });
      S.nameRoom = 1.45;
      const cow = r.cowMovedTo && S.who(r.cowMovedTo);
      if (cow) S.after(now ? 0 : 3, () => { coat(r.cowMovedTo); cow.show = true; cow.hop = 1; if (!now) S.burst(cow.x, 1.4, cow.z, 40); }, 'pink');
    }
    return {
      views: ['intro', 'question', 'review', 'reveal', 'final'], dim: ['review'],
      leave() { clear(); coat(null); done.clear(); },
      on(kind, d, now) {
        if (kind === 'intro' || kind === 'question') { clear(); done.clear(); S.camTo({ x: 0, y: 5.9, z: 16.8, tx: 0, ty: 3.1, tz: 0, sx: 0 }, now ? 0 : 1); graze(now); }
        else if (kind === 'count') (d.ids || []).forEach((id) => { const p = S.who(id); if (!p || done.has(p.id)) return; done.add(p.id); p.graze = false; if (now) return; p.hop = 1; S.pop(p, '\u2713', '#c8ff8f'); });
        else if (kind === 'reveal') reveal(d, now);
        else if (kind === 'final') {
          clear(); S.camTo({ x: 0, y: 5.7, z: 17.4, tx: 0, ty: 3.1, tz: 0, sx: 0.14 }, now ? 0 : 1);
          S.podium((d.podiumGroups || []).map((g) => ({ players: g.players.map((p) => S.who(p.id)), names: g.players.map((p) => p.name), score: g.score + (g.score === 1 ? ' point' : ' points') })), { now });
        }
      },
    };
  }

  St.SCENES.herdmind = { title: 'Herd Mind', accent: '#e86aa6', deep: '#b33f76', cam: { x: 0, y: 5.4, z: 16.5, tx: 0, ty: 2.9, tz: 0 }, back: 2.7, world, hero, game, cast: (line, p, i) => C.CAST.cow(line, p.color, i) };
})();
