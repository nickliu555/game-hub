/* Rank Five — the awards stage (see /shared/3d/stage3d.js). The five things stand on
 * plinths from 1st to 5th and hop past each other as the group changes its mind. */
(function () {
  'use strict';
  const K = window.Kit3D, M = window.Models3D, C = window.Cast3D, St = window.Stage3D;
  if (!K || !M || !C || !St) return;
  const { THREE, tint, merge, rod } = K, GAP = 3.25, XS = [-2, -1, 0, 1, 2].map((i) => i * GAP), TALL = [1.75, 1.4, 1.1, 0.85, 0.65], Z = -1.9, DAIS = 0.9, EVEN = 1.1, CARD = { w: 3.05, h: 1.8 };
  const COLOR = [0xffc531, 0xd5dbe6, 0xd98d52, 0x9c86e8, 0x6fb6e8], GROUP = 0x3f8cff, RANKER = 0xffb52e, FACE = { [GROUP]: 0xdbe9ff, [RANKER]: 0xfff0c9 };

  function world(S) {
    S.sky([[0, '#2a0d18'], [0.6, '#5c1a2c'], [1, '#2a0d18']]);
    S.scene.fog = new THREE.Fog(0x4a1524, 26, 60); S.light({ sky: 0xfff0dc, ground: 0x6a3a30, hemi: 1.5, sun: 0xfff0d2, sunI: 2.5, rim: 0xffc98a, rimI: 0.7, dir: [-0.3, 1, 0.5] }); S.shade(0, 0, 14);
    const boards = K.canvasTex(1024, 1024, (c) => { const q = K.rng(6); for (let x = 0; x < 8; x++) { const v = q() * 16; c.fillStyle = 'rgb(' + (150 + v) + ',' + (92 + v) + ',' + (54 + v) + ')'; c.fillRect(x * 128, 0, 128, 1024); for (let i = 0; i < 24; i++) { c.strokeStyle = 'rgba(60,26,8,' + (0.05 + q() * 0.12) + ')'; c.lineWidth = 1 + q() * 2; const gx = x * 128 + q() * 128; c.beginPath(); c.moveTo(gx, 0); c.bezierCurveTo(gx + q() * 14 - 7, 340, gx + q() * 14 - 7, 680, gx, 1024); c.stroke(); } c.fillStyle = 'rgba(40,16,4,0.5)'; c.fillRect(x * 128, 0, 3, 1024); } }, true); boards.repeat.set(9, 6);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(130, 80).rotateX(-Math.PI / 2).translate(0, 0, -20), new THREE.MeshLambertMaterial({ map: boards })); floor.receiveShadow = true; S.world.add(floor);
    // Velvet curtain, gathered at the sides
    const cloth = new THREE.PlaneGeometry(64, 20, 260, 1), p = cloth.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), side = Math.max(0, Math.abs(x) - 13); p.setZ(i, Math.sin(x * 2.3) * 0.45 + side * 0.42); }
    cloth.computeVertexNormals(); const drape = new THREE.Mesh(cloth.translate(0, 9, -10), new THREE.MeshPhongMaterial({ color: 0xb01c38, shininess: 24, specular: 0x552030, side: THREE.DoubleSide })); drape.receiveShadow = true; S.world.add(drape);
    S.add(merge([tint(rod([-14, 13.4, -8.6], [14, 13.4, -8.6], 0.22, 12), 0xffc531), ...Array.from({ length: 27 }, (_, i) => tint(M.orb(0.2, -13 + i, 13.1, -8.5), 0xffd96b))]), S.metal()).castShadow = false;
    const bulbs = new THREE.MeshBasicMaterial({ color: 0xffe2a0 }), dots = []; for (let i = 0; i < 29; i++) dots.push(new THREE.SphereGeometry(0.13, 12, 8).translate(-14 + i, 0.14, 6.9)); S.add(merge(dots.map((d) => tint(d, 0xffe2a0))), new THREE.MeshBasicMaterial({ vertexColors: true })).castShadow = false; bulbs.dispose();
  }
  function hero(S) {
    const g = new THREE.Group(), q = M.build('rankfive', S.env); q.scale.multiplyScalar(1.8); g.add(q); g.add(S.add(tint(M.rbox(3, 0.8, 2, 0.14).translate(0, 0.4, 0), 0xffc531), S.gloss(), g)); g.position.z = -3; S.live.add(g);
    S.ticks.push((t) => { const k = S.calm ? 0 : 1; q.rotation.y = Math.sin(t * 0.8) * 0.6 * k; q.position.y = 3.05 + Math.sin(t * 1.6) * 0.1 * k; });
    return g;
  }

  function game(S) {
    let lift = 0, tall = TALL, posts = [], stands = null, cards = [], order = [], extra = [], round = 0, done = new Set(), medal = null;
    const wipe = (g) => { S.live.remove(g); K.wipe(g); };
    function clear() { if (stands) wipe(stands); stands = null; posts = []; tall = TALL; cards.concat(extra).forEach((c) => wipe(c.g)); cards = []; extra = []; order = []; round = 0; if (medal) wipe(medal); medal = null; done.clear(); S.reset(); }
    function plinths(now) {
      if (stands) return;
      stands = new THREE.Group(); S.live.add(stands); lift = S.list().length > 10 ? DAIS : 0; stands.position.y = lift;   // up above a big crowd
      if (lift) S.add(tint(M.rbox(17.2, lift + 0.1, 3.4, 0.12).translate(0, 0.05 - lift / 2, 0), 0x7a1f33), S.gloss({ roughness: 0.6 }), stands).position.z = Z;
      XS.forEach((x, i) => { const h = TALL[i], b = S.add(tint(M.rbox(2.95, h, 1.7, 0.12), COLOR[i]), S.gloss({ roughness: 0.42 }), stands), n = M.text(String(i + 1), Math.min(1, h * 1.15), '#fff'); n.position.set(0, -0.02, 0.86); b.add(n); posts.push(b); b.position.set(x, h / 2, Z); if (!now) S.tween(0.5, (k) => { b.position.y = -h + h * 1.5 * k; }, { ease: 'back', delay: i * 0.07, enter: true }); });
    }
    /** For the reveal: every plinth the same height, so the two orders read as two straight rows. */
    function even(now) {
      const y0 = cards.map((c) => c.g.position.y); tall = TALL.map(() => EVEN);
      const set = (k) => { posts.forEach((b, i) => { const h = TALL[i] + (EVEN - TALL[i]) * k, q = h / TALL[i], n = b.children[0], s = 1 + (1 / Math.min(1, TALL[i] * 1.15) - 1) * k; b.scale.y = q; b.position.y = h / 2; n.scale.set(s, s / q, 1); }); cards.forEach((c, i) => { c.g.position.y = y0[i] + (top(0) - y0[i]) * k; }); };
      if (now) set(1); else S.tween(0.7, set);
    }
    /** A standing card with something written on it. Its color says whose it is: blue the group's, gold the ranker's. */
    function card(text, color) {
      const g = new THREE.Group(); S.add(merge([tint(M.rbox(CARD.w, CARD.h, 0.2, 0.09), color), tint(M.rbox(CARD.w - 0.22, CARD.h - 0.22, 0.24, 0.08), FACE[color])]), S.gloss({ roughness: 0.5 }), g); S.live.add(g);
      return { g, word: S.sheet({ cls: 'rf-word', w: CARD.w - 0.42, h: CARD.h - 0.46, max: 0.54, at: () => g.visible ? [g.position.x, g.position.y, g.position.z + 0.14] : null, text }) };
    }
    /** A sign at the left end of a row, pointing along it. */
    function sign(text, color, y, now, delay) {
      const w = 2.9, h = 1.3, x = XS[0] - CARD.w / 2 - 0.45 - w / 2, g = new THREE.Group(), tip = new THREE.CylinderGeometry(0.46, 0.46, 0.2, 3).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(w / 2 + 0.12, 0, 0);
      S.add(merge([tint(M.rbox(w, h, 0.24, 0.1), color), tint(tip, color)]), S.gloss({ roughness: 0.5 }), g); S.live.add(g); g.position.set(now ? x : x - 9, y, Z);
      extra.push({ g }); S.sheet({ cls: color === GROUP ? 'rf-sign group' : 'rf-sign', w: w - 0.3, h: h - 0.2, max: 0.5, at: () => [g.position.x, y, Z + 0.14], text });
      if (!now) S.tween(0.6, (k) => { g.position.x = x - 9 * (1 - k); }, { ease: 'back', delay, enter: true });
    }
    const top = (i) => lift + tall[i] + CARD.h / 2 + 0.03;
    /** lead: player ids that stand apart — the ranker (and the submitter). */
    function people(ranker, submitter, now) {
      const all = S.list(), a = S.who(ranker), b = submitter && submitter !== ranker ? S.who(submitter) : null, rest = all.filter((p) => p !== a && p !== b);
      const q = S.rows(rest.length, { z: 5.0, wide: 11.5, back: 1.8, size: 0.4 }); rest.forEach((p, i) => { p.party = false; p.tagUp = q[i].row > 0; S.go(p, q[i], { now }); });
      S.names = true; S.nameRoom = q.length ? q[0].gap : 0; rest.forEach((p) => { p.show = rest.length <= 9; });
      if (a) { a.party = false; a.tagUp = false; a.show = true; S.go(a, { x: 8.55, y: 0, z: 2.6, size: 0.56, yaw: -0.35 }, { now }); }
      if (b) { b.party = false; b.tagUp = false; b.show = true; S.go(b, { x: -8.55, y: 0, z: 2.6, size: 0.56, yaw: 0.35 }, { now }); }
      if (a) role(a, 'Ranker'); if (b) role(b, 'Moving the cards');
    }
    let roles = [];
    function role(p, text) { const l = S.label('rf-role', () => [p.x, p.y + p.tall * p.size + 0.7, p.z]); l.el.textContent = text; roles.push(l); }
    const unrole = () => { roles.forEach((l) => S.unpin(l)); roles = []; };
    const CAM = { x: 0, y: 6, z: 18.4, tx: 0, ty: 3.2, tz: 0, sx: 0 };
    function discuss(d, now) {
      if (round !== d.round || !cards.length) { clear(); roles = []; round = d.round; plinths(now); d.items.forEach((it) => { const c = card(it.text, GROUP); c.id = it.id; cards.push(c); }); S.camTo(CAM, now ? 0 : 0.8); people(d.rankerId, d.submitterId, now); place(d.consensusOrder, now, true); }
      else place(d.consensusOrder, now);
    }
    function place(ids, now, drop) {
      const was = order; order = ids.slice();
      ids.forEach((id, i) => {
        const c = cards.find((q) => q.id === id); if (!c) return; const p = c.g.position, x = XS[i], y = top(i);
        if (now) { S.cancel('c' + id); p.set(x, y, Z); return; }
        if (drop) { p.set(x, y + 8, Z); S.tween(0.6, (k) => { p.y = y + 8 * (1 - k); }, { ease: 'drop', delay: 0.35 + i * 0.09, key: 'c' + id }); return; }
        if (was[i] === id) return;
        const a = p.clone(), far = Math.abs(x - a.x), hop = Math.min(1.5, 0.5 + far * 0.13); S.tween(0.34, (k) => { p.set(a.x + (x - a.x) * k, a.y + (y - a.y) * k + Math.sin(k * Math.PI) * hop * (x > a.x ? 1 : 0.45), Z + Math.sin(k * Math.PI) * (x > a.x ? 0.5 : -0.4)); }, { key: 'c' + id });
      });
    }
    function reveal(r, now) {
      const text = {}; r.items.forEach((it) => { text[it.id] = it.text; });
      if (!cards.length || round !== r.round) { clear(); round = r.round; plinths(true); r.items.forEach((it) => { const c = card(it.text, GROUP); c.id = it.id; cards.push(c); }); }
      S.camTo({ x: 0, y: 6.2, z: 19.6 + lift * 1.6, tx: 0, ty: 2.95 + lift * 0.8, tz: 0, sx: 0 }, now ? 0 : 0.8); place(r.consensusOrder, true); even(now);
      unrole(); people(r.rankerId, null, now);
      const low = top(0), high = low + CARD.h + 0.85;
      sign('Group\u2019s guess', GROUP, low, now, 0.7); sign((r.rankerName || 'Ranker') + '\u2019s real order', RANKER, high, now, 1.4);
      r.rankerOrder.forEach((id, i) => {
        const c = card(text[id], RANKER), ok = r.positions[i], mine = cards.find((q) => q.id === r.consensusOrder[i]); extra.push(c); c.g.position.set(XS[i], now ? high : high + 8, Z);
        const show = () => {
          if (!mine || !c.g.parent) return;
          const m = S.label('rf-mark ' + (ok ? 'yes' : 'no'), () => c.g.parent ? [XS[i], (low + high) / 2, Z + 0.2] : null); m.el.textContent = ok ? '\u2713' : '\u2717';
          if (ok && !now) { S.burst(XS[i], high, Z + 0.6, 26); S.tween(0.4, (k) => { const q = 1 + Math.sin(k * Math.PI) * 0.12; c.g.scale.setScalar(q); mine.g.scale.setScalar(q); }); }
        };
        if (now) show(); else S.tween(0.55, (k) => { c.g.position.y = high + 8 * (1 - k); }, { ease: 'drop', delay: 2.0 + i * 0.45 }).then(show);
      });
      S.after(now ? 0 : 4.6, () => { const good = r.groupPts > r.gamePts; S.list().forEach((p) => { if (good) p.party = true; else S.mood(p, 'sad'); }); }, 'cheer');
    }
    return {
      views: ['collect', 'intro', 'rank', 'discuss', 'reveal-transition', 'reveal', 'final'], leave() { clear(); roles = []; },
      on(kind, d, now) {
        if (kind === 'collect') {
          if (!done.on) { clear(); done.on = true; S.camTo({ x: 0, y: 5.4, z: 17, tx: 0, ty: 3.2, tz: 0, sx: 0.14 }, now ? 0 : 0.8); const all = S.list(), q = S.rows(all.length, { z: 4.2, wide: 10.4, back: 2.1 }); all.forEach((p, i) => { p.tagUp = q[i].row > 0; S.go(p, q[i], { now }); }); S.names = all.length <= 24; S.nameRoom = q.length && q[0].gap < 1.5 ? q[0].gap : 0; }
          (d.players || []).forEach((q) => { const p = S.who(q.id); if (!p) return; if (q.submitted && !done.has(p.id)) { done.add(p.id); if (!now) { p.hop = 1; S.pop(p, '\u2713', '#c8ff8f'); } } else if (!q.submitted) done.delete(p.id); });
          return;
        }
        done.on = false;
        if (kind === 'intro') { clear(); S.camTo({ x: 0, y: 5.8, z: 17.8, tx: 0, ty: 3.2, tz: 0, sx: 0 }, now ? 0 : 1); const all = S.list(), q = S.rows(all.length, { z: 4.0, wide: 13, back: 2 }); all.forEach((p, i) => { p.tagUp = q[i].row > 0; S.go(p, q[i], { now }); }); S.names = all.length <= 24; S.nameRoom = q.length && q[0].gap < 1.5 ? q[0].gap : 0; }
        else if (kind === 'rank') { clear(); roles = []; plinths(now); S.camTo(CAM, now ? 0 : 0.9); XS.forEach((x, i) => { const c = card('?', RANKER); extra.push(c); c.g.position.set(x, top(i), Z); if (!now) S.tween(0.5, (k) => { c.g.position.y = top(i) + 8 * (1 - k); }, { ease: 'drop', delay: 0.4 + i * 0.08, enter: true }); }); people(d.rankerId, null, now); }
        else if (kind === 'discuss') discuss(d, now);
        else if (kind === 'order') place(d, now);
        else if (kind === 'reveal') reveal(d, now);
        else if (kind === 'final') {
          clear(); roles = []; const win = !!d.playersWin; S.camTo({ x: 0, y: 5.6, z: 17.4, tx: 0, ty: 3.2, tz: 0, sx: 0.14 }, now ? 0 : 1);
          medal = new THREE.Group(); const q = M.build('rankfive', S.env); q.scale.multiplyScalar(1.7); q.position.y = 3.1; if (!win) q.traverse((o) => { if (o.material && o.material.color) o.material.color.set(0x77707a); }); medal.add(q); S.add(tint(M.rbox(3.2, 1, 2, 0.14).translate(0, 0.5, 0), win ? 0xffc531 : 0x6a626c), S.gloss(), medal); medal.position.z = -2; S.live.add(medal);
          const mine = medal; const spin = (t) => { if (medal === mine) q.rotation.y = Math.sin(t * 0.9) * 0.6 * (S.calm ? 0 : 1); }; S.ticks.push(spin);
          const all = S.list(), at = S.rows(all.length, { z: 3.6, wide: 11.5, back: 1.9 }); all.forEach((p, i) => { p.tagUp = at[i].row > 0; S.go(p, at[i], { now }).then(() => { if (win) p.party = true; else S.mood(p, 'sad'); }); }); S.names = all.length <= 24; S.nameRoom = at.length && at[0].gap < 1.5 ? at[0].gap : 0; if (win && !now) S.after(0.8, () => S.burst(0, 5, 0, 220));
        }
      },
    };
  }

  St.SCENES.rankfive = { title: 'Rank Five', accent: '#ffb52e', deep: '#a86a08', ink: '#241a08', cam: { x: 0, y: 5.2, z: 16.5, tx: 0, ty: 2.9, tz: 0 }, z: 4.0, world, hero, game, cast: (line, p, i) => C.CAST.animal(line, p.color, i) };
})();
