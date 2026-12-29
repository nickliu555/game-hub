/* Noggle — the tray of letter dice (see /shared/3d/stage3d.js). It's shaken and thrown at
 * the start of a round, and lies there with the same letters the phones have. */
(function () {
  'use strict';
  const K = window.Kit3D, M = window.Models3D, C = window.Cast3D, St = window.Stage3D;
  if (!K || !M || !C || !St) return;
  const { THREE, tint, merge } = K, TAU = Math.PI * 2, HOME = { x: -2.2, z: 1.2 }, WIDE = 6.5;   // the tray is this wide inside whatever the board size
  const FACES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').concat('Qu'), SAMPLE = ['NOGGL', 'EATSR', 'LPIGE', 'CHADW', 'OWLSR'];
  let sheet = null;
  function letters() {
    // The upper half has the letters; the lower half has them faint, for the sides of the dice.
    sheet = K.canvasTex(2048, 3072, (c) => {
      c.fillStyle = '#fff1d6'; c.fillRect(0, 0, 2048, 3072); c.fillStyle = '#12302a'; c.textAlign = 'center'; c.textBaseline = 'middle';
      [0, 1536].forEach((y) => { c.globalAlpha = y ? 0.2 : 1; FACES.forEach((f, i) => { c.font = '900 ' + (f.length > 1 ? 140 : 205) + 'px Inter, Arial, sans-serif'; c.fillText(f, (i % 8) * 256 + 128, y + Math.floor(i / 8) * 384 + 200); }); });
    });
    sheet.anisotropy = 8; sheet.userData.shared = true;
  }

  function world(S) {
    S.scene.background = K.canvasTex(1024, 512, (c) => { const g = c.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, '#0d2f27'); g.addColorStop(0.45, '#2b7a66'); g.addColorStop(1, '#1e5f4f'); c.fillStyle = g; c.fillRect(0, 0, 1024, 512); const q = K.rng(5); for (let i = 0; i < 26; i++) { const x = q() * 1024, y = 20 + q() * 190, r = 14 + q() * 40, b = c.createRadialGradient(x, y, r * 0.7, x, y, r); b.addColorStop(0, i % 3 ? 'rgba(255,214,140,0.16)' : 'rgba(190,255,225,0.13)'); b.addColorStop(1, 'rgba(255,214,140,0)'); c.fillStyle = b; c.fillRect(x - r, y - r, r * 2, r * 2); } });
    S.scene.fog = new THREE.Fog(0x2b7a66, 26, 62); S.light({ sky: 0xfff6e6, ground: 0x2f6b58, hemi: 1.45, sun: 0xfff0d6, sunI: 2.5, rim: 0xbfffe8, rimI: 0.5, dir: [-0.45, 1, 0.35] }); S.shade(0, 0, 13);
    const wood = K.canvasTex(1024, 1024, (c) => { const q = K.rng(12); for (let y = 0; y < 8; y++) { const v = q() * 16; c.fillStyle = 'rgb(' + (176 + v) + ',' + (120 + v) + ',' + (72 + v * 0.7) + ')'; c.fillRect(0, y * 128, 1024, 128); for (let i = 0; i < 34; i++) { c.strokeStyle = 'rgba(90,48,20,' + (0.05 + q() * 0.13) + ')'; c.lineWidth = 1 + q() * 2.5; const gy = y * 128 + q() * 128; c.beginPath(); c.moveTo(0, gy); c.bezierCurveTo(340, gy + q() * 14 - 7, 680, gy + q() * 14 - 7, 1024, gy); c.stroke(); } c.fillStyle = 'rgba(60,30,12,0.5)'; c.fillRect(0, y * 128, 1024, 3); } }, true); wood.repeat.set(5, 4);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(70, 46).rotateX(-Math.PI / 2).translate(0, 0, -6), new THREE.MeshLambertMaterial({ map: wood })); top.receiveShadow = true; S.world.add(top);
  }

  /** A tray holding `grid` (rows of letters; 'QU' is one die). */
  function tray(S, grid) {
    if (!sheet) letters();
    const n = grid.length, gap = WIDE / n, r = K.rng(31), g = new THREE.Group(), w = WIDE + 0.35, wall = (x, z, a, b) => tint(M.rbox(a, 0.95, b, 0.16).translate(x, 0.42, z), 0x7a4526);
    g.add(K.solid(merge([wall(0, -w / 2 - 0.2, w + 0.8, 0.42), wall(0, w / 2 + 0.2, w + 0.8, 0.42), wall(-w / 2 - 0.2, 0, 0.42, w + 0.8), wall(w / 2 + 0.2, 0, 0.42, w + 0.8)]), S.gloss({ roughness: 0.45, clearcoat: 0.4 })));
    S.add(tint(M.rbox(w + 0.3, 0.14, w + 0.3, 0.05).translate(0, 0.07, 0), 0x1e6b57), K.lam(), g).castShadow = false;
    const size = gap * 0.86, mat = S.gloss({ vertexColors: false, map: sheet, roughness: 0.7, clearcoat: 0.12, envMapIntensity: 0.3 }), rest = 0.15 + size / 2, dice = [];
    grid.forEach((row, y) => Array.from(row).forEach((ch, x) => {
      const geo = M.rbox(size, size, size, size * 0.15, 8), uv = geo.attributes.uv, per = uv.count / 6, main = ch.length > 1 ? 26 : ch.charCodeAt(0) - 65;
      for (let f = 0; f < 6; f++) { const c = f === 2 ? main : Math.floor(r() * 26); for (let k = f * per; k < (f + 1) * per; k++) uv.setXY(k, ((c % 8) + uv.getX(k)) / 8, 1 - ((f === 2 ? 0 : 1536) + Math.floor(c / 8) * 384 + 72 + (1 - uv.getY(k)) * 256) / 3072); }
      const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m);
      const s = { x: (x - (n - 1) / 2) * gap, z: (y - (n - 1) / 2) * gap }; m.position.set(s.x, rest, s.z); dice.push({ m, s, a: [r() * TAU, r() * TAU, r() * TAU], spin: 2 + r() * 3 });
    }));
    S.live.add(g); return { g, dice, rest, key: grid.map((q) => Array.from(q).join('')).join('/') };
  }
  function hero(S) {
    const t0 = tray(S, SAMPLE); t0.g.scale.setScalar(0.62); t0.g.position.set(0, 0, -2.6);
    S.ticks.push((t) => { if (!t0.g.visible) return; const k = S.calm ? 0 : 1; t0.g.rotation.y = 0.45 + Math.sin(t * 0.35) * 0.35 * k; [6, 12, 18, 8].forEach((i, j) => { const d = t0.dice[i], u = Math.min(1, ((t * 0.5 + j * 0.25) % 1) * 1.6) * k; d.m.position.y = t0.rest + Math.sin(u * Math.PI) * 3.4; d.m.rotation.set(u * TAU, u * TAU, 0); }); });
    return t0.g;
  }

  function game(S) {
    let box = null, extras = [], score = {}, live = false;
    function clear() { if (box) { S.live.remove(box.g); K.wipe(box.g); box = null; } extras.forEach((o) => { o.visible = false; }); live = false; S.reset(); }
    function props() {
      if (extras.length) return;
      const pad = M.build('catclash', S.env); pad.scale.multiplyScalar(2.1); pad.rotation.set(-1.25, 0.35, 0.12); pad.position.set(3.4, 0.9, 4.4); S.live.add(pad); extras.push(pad);
    }
    const put = (p, to, now) => { p.tagUp = false; S.go(p, to, { now }); };
    /** Everyone lines up behind the tray to play, each name held to its own space. */
    function seat(now) {
      const all = S.list(), n = all.length, rows = Math.min(4, Math.max(1, Math.ceil(n / 9))), per = Math.ceil(n / rows), gap = Math.min(1.62, 13.4 / per), size = Math.min(0.42, gap * 0.3);
      all.forEach((p, i) => { const row = Math.floor(i / per), m = Math.min(per, n - row * per); put(p, { x: (n > 5 ? -1.4 : HOME.x) + (i % per - (m - 1) / 2) * gap, z: -4.5 - row * 1.55, size }, now); });
      S.names = rows === 1; S.nameRoom = gap;
    }
    function lay(board, now) {
      const grid = board.grid;
      const t = box = tray(S, grid); t.g.position.set(HOME.x, 0, HOME.z); props(); extras.forEach((o) => { o.visible = true; });
      if (now) return;
      // Shake, throw, land letter-side up — quick, so nobody waits to read it.
      const snap = (v) => Math.round(v / TAU) * TAU; let thrown = false;
      S.tween(0.7, (k, raw) => {
        const f = raw * 24; t.g.position.set(HOME.x + Math.sin(f) * 0.28, 0.7 * Math.sin(raw * Math.PI), HOME.z + Math.cos(f * 1.2) * 0.14); t.g.rotation.z = Math.sin(f) * 0.045;
        t.dice.forEach((d) => { const q = 1 - raw * 0.4; d.m.position.set(d.s.x * 0.8 + Math.sin(f + d.a[0]) * 0.3 * q, t.rest + 0.5 + Math.abs(Math.sin(f * 0.8 + d.a[1])) * 1.3 * q, d.s.z * 0.8 + Math.cos(f + d.a[2]) * 0.3 * q); d.m.rotation.set(d.a[0] + raw * d.spin * 2, d.a[1] * (1 - raw), d.a[2] + raw * d.spin); });
      }, { ease: 'line', key: 'shake' }).then(() => {
        if (thrown || box !== t) return; thrown = true; t.g.position.set(HOME.x, 0, HOME.z); t.g.rotation.set(0, 0, 0);
        t.dice.forEach((d, i) => { const a = d.m.position.clone(), r = d.m.rotation.clone(), b = [snap(r.x), snap(r.y), snap(r.z)]; S.tween(0.55, (k, raw) => { const u = Math.min(1, raw * 1.45); d.m.position.set(a.x + (d.s.x - a.x) * u, a.y + (t.rest - a.y) * k + Math.sin(u * Math.PI) * 0.7 * (1 - raw), a.z + (d.s.z - a.z) * u); d.m.rotation.set(r.x + (b[0] - r.x) * u, r.y + (b[1] - r.y) * u, r.z + (b[2] - r.z) * u); }, { ease: 'drop', delay: i * 0.008 }); });
      });
    }
    return {
      views: ['intro', 'round', 'final'], leave: clear,
      on(kind, d, now) {
        if (kind === 'intro') { clear(); score = {}; S.camTo({ x: 0, y: 6, z: 16.5, tx: 0, ty: 3.4, tz: 0, sx: 0 }, now ? 0 : 1); const all = S.list(), q = S.rows(all.length, { z: 3.6, wide: 13, back: 2.2 }); all.forEach((p, i) => { p.tagUp = q[i].row > 0; S.go(p, q[i], { now }); }); S.nameRoom = q.length && q[0].gap < 1.5 ? q[0].gap : 0; S.names = all.length <= 24; }
        else if (kind === 'round') {
          const grid = d.board && d.board.grid; if (!grid) return;
          if (live && box && box.key === grid.map((q) => q.join('')).join('/')) return;
          clear(); live = true; S.camTo({ x: 0, y: 15.6, z: 9.6, tx: 0, ty: 0, tz: -0.7, sx: 0, still: true }, now ? 0 : 0.9); seat(now); lay(d.board, now);
        } else if (kind === 'counts') (d || []).forEach((q) => { const was = score[q.id], p = S.who(q.id); score[q.id] = q.score || 0; if (now || !live || !p || was === undefined || score[q.id] <= was) return; const v = score[q.id] - was; p.hop = 1; S.pop(p, '+' + v, v > 2 ? '#ffe066' : '#fff'); });
        else if (kind === 'final') {
          clear(); S.pose.still = false; S.camTo({ x: 0, y: 5.7, z: 17.4, tx: 0, ty: 3.1, tz: 0, sx: 0.16 }, now ? 0 : 1);
          const by = {}; (d.podium || []).forEach((p) => (by[p.rank] = by[p.rank] || []).push(p));
          S.podium([1, 2, 3].map((r) => by[r]).map((g) => g && ({ players: g.map((p) => S.who(p.id)), names: g.map((p) => p.name), score: g[0].score + ' pts' })), { now });
        }
      },
    };
  }

  St.SCENES.noggle = { title: 'Noggle', accent: '#e6a93a', deep: '#a06d12', ink: '#241a08', cam: { x: 0, y: 6.4, z: 16, tx: 0, ty: 2.6, tz: 0 }, z: 4.0, world, hero, game, cast: (line, p, i) => C.CAST.animal(line, p.color, i) };
})();
