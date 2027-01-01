/* Game Hub — the lobby worlds of the games that draw their own 3D matches
 * (needs stage3d.js). Games played on the 3D stage keep theirs in their scene3d.js. */
(function (global) {
  'use strict';
  const K = global.Kit3D, M = global.Models3D, C = global.Cast3D, SC = global.Stage3D && global.Stage3D.SCENES;
  if (!K || !M || !C || !SC) return;
  const { THREE, tint, merge, rod, lathe, block } = K, { CAST, KINDS } = C, TAU = Math.PI * 2;
  const CAM = { x: 0, y: 5.4, z: 16.5, tx: 0, ty: 2.9, tz: 0 };
  const css = (name) => global.getComputedStyle(document.body).getPropertyValue(name).trim();

  /** Players look exactly as they do in the match: each game's own renderer builds them. */
  const real = (find) => (line, p) => find().figure(p);

  // ---------------- Shared scenery ----------------
  function ground(S, tex, o) {
    o = o || {}; const m = new THREE.Mesh(new THREE.PlaneGeometry(130, 90).rotateX(-Math.PI / 2).translate(0, 0, -26), new THREE.MeshLambertMaterial(typeof tex === 'number' ? { color: tex } : { map: tex }));
    if (o.repeat) tex.repeat.set(o.repeat[0], o.repeat[1]); m.receiveShadow = true; S.world.add(m); return m;
  }
  /** Out-of-focus lights in the distance. */
  function dusk(S, stops, dots, seed) {
    S.scene.background = K.canvasTex(1024, 512, (c) => {
      const g = c.createLinearGradient(0, 0, 0, 512); stops.forEach((s) => g.addColorStop(s[0], s[1])); c.fillStyle = g; c.fillRect(0, 0, 1024, 512);
      const q = K.rng(seed || 5); for (let i = 0; i < 26; i++) { const x = q() * 1024, y = 20 + q() * 190, r = 14 + q() * 40, b = c.createRadialGradient(x, y, r * 0.7, x, y, r), col = dots[i % dots.length]; b.addColorStop(0, 'rgba(' + col + ',0.17)'); b.addColorStop(1, 'rgba(' + col + ',0)'); c.fillStyle = b; c.fillRect(x - r, y - r, r * 2, r * 2); }
    });
  }
  function planks(base, seed) {
    return K.canvasTex(1024, 1024, (ctx) => {
      const q = K.rng(seed || 4);
      for (let y = 0; y < 8; y++) { const v = q() * 18; ctx.fillStyle = 'rgb(' + (base[0] + v) + ',' + (base[1] + v) + ',' + (base[2] + v * 0.7) + ')'; ctx.fillRect(0, y * 128, 1024, 128); for (let i = 0; i < 30; i++) { ctx.strokeStyle = 'rgba(0,0,0,' + (0.04 + q() * 0.11) + ')'; ctx.lineWidth = 1 + q() * 2.5; const gy = y * 128 + q() * 128; ctx.beginPath(); ctx.moveTo(0, gy); ctx.bezierCurveTo(340, gy + q() * 14 - 7, 680, gy + q() * 14 - 7, 1024, gy); ctx.stroke(); } ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, y * 128, 1024, 3); }
    }, true);
  }
  const checks = (a, b, n) => K.canvasTex(512, 512, (c) => { const s = 512 / (n || 8); for (let y = 0; y < (n || 8); y++) for (let x = 0; x < (n || 8); x++) { c.fillStyle = (x + y) & 1 ? a : b; c.fillRect(x * s, y * s, s, s); } }, true);
  /** The game's own model, slowly turning above whatever it stands on. */
  function float(S, id, size, y, z, extra) {
    const g = new THREE.Group(), m = M.build(id, S.env); m.scale.multiplyScalar(size); g.add(m); g.position.z = z === undefined ? -3 : z; S.live.add(g);
    if (extra) extra(g);
    S.ticks.push((t) => { if (!g.visible) return; m.rotation.y = Math.sin(t * 0.7) * 0.5 * (S.calm ? 0 : 1); m.position.y = y + Math.sin(t * 1.6) * 0.1 * (S.calm ? 0 : 1); });
    return g;
  }
  const crowd = (S, rows, z, colors) => { const q = K.rng(17), g = []; for (let r = 0; r < rows; r++) for (let x = -34 + (r % 2) * 0.7; x <= 34; x += 1.4) { const c = colors[Math.floor(q() * colors.length)], y = 1.2 + r * 1.15, d = z - r * 1.5, px = x + q() * 0.4; g.push(tint(new THREE.SphereGeometry(0.55, 8, 6).scale(1, 1.15, 0.8).translate(px, y, d), c), tint(new THREE.SphereGeometry(0.36, 8, 6).translate(px, y + 0.85, d), 0xf0c8a0)); } const m = S.add(merge(g), K.lam()); m.castShadow = false; return m; };

  // ---------------- Card room ----------------
  function cardRoom(o) {
    return {
      world(S) {
        dusk(S, [[0, '#120a0c'], [0.5, o.wall], [1, '#120a0c']], ['255,206,140', '255,170,90', '255,226,190'], 7);
        S.scene.fog = new THREE.Fog(new THREE.Color(o.wall).multiplyScalar(0.8), 24, 62);
        S.light({ sky: 0xfff1dc, ground: 0x4a3226, hemi: 1.35, sun: 0xffe3b8, sunI: 2.5, rim: 0x8fb4ff, rimI: 0.4, dir: [-0.35, 1, 0.4] }); S.shade(0, 0, 13);
        ground(S, planks([66, 40, 26], 4), { repeat: [9, 6] });
        const rug = '#' + new THREE.Color(o.rug).getHexString(), dark = '#' + new THREE.Color(o.rug).multiplyScalar(0.55).getHexString();
        const disc = new THREE.Mesh(new THREE.CircleGeometry(12.5, 90).rotateX(-Math.PI / 2).scale(1.2, 1, 0.72).translate(0, 0.02, 0.6), new THREE.MeshLambertMaterial({ map: K.canvasTex(1024, 1024, (c) => { const ring = (r, w, col) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(512, 512, r, 0, TAU); c.stroke(); }; c.fillStyle = rug; c.fillRect(0, 0, 1024, 1024); ring(500, 24, '#c79a45'); ring(462, 7, '#c79a45'); ring(400, 86, dark); ring(348, 7, '#c79a45'); for (let i = 0; i < 36; i++) { const a = i / 36 * TAU; c.save(); c.translate(512 + Math.cos(a) * 402, 512 + Math.sin(a) * 402); c.rotate(a + Math.PI / 2); c.fillStyle = '#d9b463'; c.font = '50px serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(o.marks[i % o.marks.length] + '\uFE0E', 0, 0); c.restore(); } }) })); disc.receiveShadow = true; S.world.add(disc);
        // Hanging lamps
        [-8.5, 8.5].forEach((x) => { S.add(merge([tint(rod([x, 12, -7], [x, 6.6, -7], 0.05, 6), 0x2a1c16), tint(lathe([[0.25, 6.7], [0.5, 6.5], [1.35, 5.6], [1.25, 5.55], [0.3, 6.4]], 30).translate(x, 0, -7), o.lamp || 0xb5122a)]), S.gloss()).castShadow = false; const g = K.glow(0xffc97a, 5.5); g.position.set(x, 5.4, -7); S.world.add(g); });
      },
      hero(S) {
        return float(S, o.id, 1.12, 4.35, -3.1, (g) => {
          const wood = o.wood || 0x7a4526;
          g.add(S.add(merge([tint(lathe([[0, 0], [1.5, 0], [1.35, 0.25], [0.45, 0.5], [0.4, 1.7], [1.1, 2.1], [0, 2.1]], 48), new THREE.Color(wood).multiplyScalar(0.75).getHex()), tint(lathe([[0, 2.05], [2.9, 2.05], [3.05, 2.2], [3.05, 2.4], [2.9, 2.55], [2.7, 2.42], [0, 2.42]], 90), wood)]), S.gloss({ roughness: 0.45 }), g), S.add(tint(new THREE.CylinderGeometry(2.7, 2.7, 0.05, 80).translate(0, 2.42, 0), o.felt), K.lam(), g));
          if (o.dress) o.dress(S, g);
        });
      },
    };
  }
  /** A fan of face-down cards on the table. */
  const fan = (color) => (S, g) => { for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.17, m = S.add(merge([tint(M.rbox(0.72, 0.03, 1.0, 0.012, 3), 0xffffff), tint(new THREE.BoxGeometry(0.62, 0.035, 0.9), color), tint(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 20), 0xfff3dc)]), K.lam(), g); m.position.set(Math.sin(a) * 2.2, 2.47 + i * 0.012, 2.75 - Math.cos(a) * 1.4); m.rotation.y = -a; } };
  const chips = (S, g) => { const cols = [0xd8213d, 0x2456c9, 0x1f7a4d, 0x20242e, 0xe8a91f], list = []; [[-1.7, 0.9, 6], [-1.15, 1.45, 4], [1.6, 0.9, 7], [1.1, 1.5, 3], [0.1, 1.75, 5]].forEach(([x, z, n], k) => { for (let i = 0; i < n; i++) list.push(tint(new THREE.CylinderGeometry(0.3, 0.3, 0.075, 40).rotateY(i).translate(x, 2.49 + i * 0.085, z), (px, py, pz) => { const a = (Math.atan2(pz - z, px - x) / TAU * 6 + 6) % 1; return Math.hypot(px - x, pz - z) > 0.2 && a < 0.4 ? 0xffffff : cols[(k + (i > 3 ? 1 : 0)) % 5]; })); }); S.add(merge(list), S.gloss(), g); };
  const seatKind = { N: 'bear', E: 'cat', S: 'fox', W: 'bunny' };
  const seated = { cast: (line, p, i) => CAST.animal(line, p.color, 0, i), look: (p) => seatKind[p.seat], color: (p) => css('--seat-' + String(p.seat).toLowerCase()) };
  const around = { cast: (line, p, i) => CAST.animal(line, p.color, 0, i), look: (p) => KINDS[(p.seat - 1) % 8], color: (p) => css('--seat-' + p.seat) };
  const RED = { accent: '#e0304c', deep: '#9c1a30' }, GOLD = { accent: '#ffc53d', deep: '#b98500', ink: '#241a08' };

  Object.assign(SC, {
    hearts: Object.assign({ title: 'Hearts', cam: CAM }, RED, seated, cardRoom({ id: 'hearts', wall: '#4a1826', rug: 0x7a1a2c, felt: 0x1f6e49, marks: ['\u2665', '\u2666'], dress: fan(0xb5122a) })),
    spades: Object.assign({ title: 'Spades', cam: CAM, accent: '#4f7bff', deep: '#2a49b0' }, seated, { color: (p) => css(p.team === 'red' ? '--team-red' : '--team-blue') }, cardRoom({ id: 'spades', wall: '#1c2750', rug: 0x24305e, felt: 0x24407e, marks: ['\u2660', '\u2663'], lamp: 0x24407e, dress: fan(0x1d2a55) })),
    bigtwo: Object.assign({ title: 'Big Two', cam: CAM }, RED, seated, cardRoom({ id: 'bigtwo', wall: '#5a1a14', rug: 0x8a1f16, felt: 0x17604f, marks: ['\u2660', '\u2666'], dress: fan(0xd23a26) })),
    holdempoker: Object.assign({ title: "Hold'em Poker", cam: CAM }, GOLD, around, cardRoom({ id: 'holdempoker', wall: '#173a2a', rug: 0x1d5038, felt: 0x1c6b45, marks: ['\u2663', '\u2666'], lamp: 0x1f7a4d, dress: chips })),
    liarsdice: Object.assign({ title: "Liar's Dice", cam: CAM }, GOLD, around, cardRoom({ id: 'liarsdice', wall: '#3a2414', rug: 0x5a2a1c, felt: 0x8a5a34, wood: 0x5c3820, marks: ['\u2660', '\u2663'], lamp: 0xb0702a, dress(S, g) { [[-1.6, 1.1], [1.7, 0.9]].forEach(([x, z]) => S.add(tint(lathe([[0, 0.95], [0.5, 0.95], [0.56, 0.85], [0.64, 0.08], [0.7, 0], [0, 0]], 40).translate(x, 2.45, z), 0x9a4a24), S.gloss(), g)); } })),

    shootball: {
      title: 'Shoot Ball', cam: CAM, accent: '#2fbf5f', deep: '#1a7a3a', color: (p) => css('--' + p.team), look: (p) => p.n, cast: real(() => global.ShootBall3D),
      // An evening kickoff: dusk over the stands, floodlights on, each team's color glowing at its own end as it does in the match.
      world(S) {
        const FAR = -96, flat = (o) => new THREE.MeshBasicMaterial(Object.assign({ fog: false }, o));
        S.scene.background = new THREE.Color(0x0b1436); S.scene.fog = new THREE.Fog(0x1d2a4c, 34, 120);
        S.light({ sky: 0xe2e8ff, ground: 0x3c7a4a, hemi: 1.4, sun: 0xfff6e0, sunI: 2.7, rim: 0xffb07a, rimI: 0.7, dir: [-0.5, 1, 0.45] }); S.shade(0, 0, 14);
        const sky = K.canvasTex(2048, 512, (c) => {
          const g = c.createLinearGradient(0, 0, 0, 512), q = K.rng(13); [[0, '#0b1436'], [0.45, '#141f52'], [0.7, '#3d3478'], [0.86, '#94507f'], [0.95, '#d9795f'], [1, '#f0a066']].forEach((t) => g.addColorStop(t[0], t[1])); c.fillStyle = g; c.fillRect(0, 0, 2048, 512);
          for (let n = 0; n < 240; n++) { c.fillStyle = 'rgba(255,255,255,' + (0.2 + q() * 0.55).toFixed(2) + ')'; c.beginPath(); c.arc(q() * 2048, q() * 330, 0.6 + q() * 0.8, 0, 7); c.fill(); }
        });
        const back = new THREE.Mesh(new THREE.PlaneGeometry(300, 66), flat({ map: sky, depthWrite: false })); back.position.set(0, 33, FAR); back.renderOrder = -3; S.world.add(back);
        ground(S, K.canvasTex(512, 512, (c) => { for (let n = 0; n < 8; n++) { c.fillStyle = n & 1 ? '#2c8440' : '#257638'; c.fillRect(n * 64, 0, 64, 512); } }, true), { repeat: [5, 1] });
        const lines = [], L = (x0, z0, x1, z1) => lines.push(tint(new THREE.BoxGeometry(Math.abs(x1 - x0) + 0.16, 0.02, Math.abs(z1 - z0) + 0.16).translate((x0 + x1) / 2, 0.02, (z0 + z1) / 2), 0xffffff)); L(-40, -9, 40, -9); L(-7.5, -9, -7.5, -3); L(7.5, -9, 7.5, -3); L(-7.5, -3, 7.5, -3); S.add(merge(lines), K.lam()).castShadow = false;
        S.add(merge([tint(rod([-4.6, 0, -9], [-4.6, 4.4, -9], 0.14, 14), 0xffffff), tint(rod([4.6, 0, -9], [4.6, 4.4, -9], 0.14, 14), 0xffffff), tint(rod([-4.6, 4.4, -9], [4.6, 4.4, -9], 0.14, 14), 0xffffff)]), S.gloss());
        S.world.add(K.net([[[-4.6, 4.4, -9], [4.6, 4.4, -9], [4.6, 0, -12], [-4.6, 0, -12]], [[-4.6, 4.4, -9], [-4.6, 4.4, -9], [-4.6, 0, -12], [-4.6, 0, -9]], [[4.6, 4.4, -9], [4.6, 4.4, -9], [4.6, 0, -12], [4.6, 0, -9]]], 0.45, 0xffffff, 0.75));
        // Stands
        const dark = []; for (let r = 0; r < 7; r++) dark.push(tint(new THREE.BoxGeometry(130, 1.2, 1.6).translate(0, 0.9 + r * 1.15, -17.2 - r * 1.5), r & 1 ? 0x1b2547 : 0x161f3d));
        S.add(merge(dark), K.lam()).castShadow = false;
        S.add(merge([-1, 1].flatMap((k) => [tint(new THREE.BoxGeometry(45, 1.5, 0.5).translate(k * 22.5, 0.75, -15), k < 0 ? 0xb52f2f : 0x2456c9), tint(new THREE.BoxGeometry(45, 0.18, 0.6).translate(k * 22.5, 1.5, -15), 0xffffff)])), K.lam());
        [[-1, [0xe43b3b, 0xe43b3b, 0xc22f2f, 0xffd23f, 0xe9e4da]], [1, [0x2f7de0, 0x2f7de0, 0x2563b8, 0xffd23f, 0xe9e4da]]].forEach(([k, cols]) => {
          const q = K.rng(17 + k), g = []; for (let r = 0; r < 6; r++) for (let x = 0.7 + (r % 2) * 0.7; x <= 40; x += 1.4) { const c = new THREE.Color(cols[Math.floor(q() * cols.length)]).multiplyScalar(0.46), y = 2 + r * 1.15, z = -17 - r * 1.5, px = k * (x + q() * 0.4); g.push(tint(new THREE.SphereGeometry(0.55, 8, 6).scale(1, 1.15, 0.8).translate(px, y, z), c), tint(new THREE.SphereGeometry(0.36, 8, 6).translate(px, y + 0.85, z), 0x7d6656)); }
          S.add(merge(g), K.lam()).castShadow = false;
          const end = K.glow(k < 0 ? 0xff4a3c : 0x3f8dff, 34); end.position.set(k * 27, 4, -15.5); end.material.opacity = 0.42; end.material.fog = false; S.world.add(end);
        });
        // Floodlights: lamps, their glare, and the light they throw on the grass
        const mast = [], lamps = []; [-37, -24.5, -12, 12, 24.5, 37].forEach((x) => {
          mast.push(tint(rod([x, 5, -31], [x, 11.6, -31], 0.24, 10), 0x2b3763), tint(M.rbox(4.5, 2.1, 0.5, 0.12, 4).translate(x, 11.9, -31), 0x1f2950));
          for (let r = 0; r < 2; r++) for (let n = 0; n < 4; n++) lamps.push(tint(new THREE.CircleGeometry(0.4, 20).translate(x - 1.56 + n * 1.04, 11.42 + r * 0.96, -30.7), 0xffe3a0));
          const g = K.glow(0xfff0c4, 11); g.position.set(x, 11.9, -30.2); g.material.opacity = 0.75; g.material.fog = false; S.world.add(g);
        });
        S.add(merge(mast), K.lam()).castShadow = false; S.add(merge(lamps), K.flat({ fog: false })).castShadow = false;
        const pool = new THREE.Mesh(new THREE.PlaneGeometry(46, 26).rotateX(-Math.PI / 2).translate(0, 0.03, 1), new THREE.MeshBasicMaterial({ map: K.dotTex(), color: 0xd8ffb0, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending })); S.world.add(pool);
      },
      hero: (S) => float(S, 'shootball', 1.25, 1.5, -2.6),
    },
    nockey: {
      title: 'Nockey', cam: CAM, accent: '#3d9be8', deep: '#22649e', color: (p) => css('--' + p.team), cast: real(() => global.Nockey3D),
      world(S) {
        dusk(S, [[0, '#0d2238'], [0.5, '#2a5f8a'], [1, '#9cc8e4']], ['190,225,255', '255,255,255'], 3); S.scene.fog = new THREE.Fog(0x5d93b8, 32, 80);
        S.light({ sky: 0xffffff, ground: 0x9cc4dc, hemi: 1.55, sun: 0xffffff, sunI: 2.1, rim: 0x9fd4ff, rimI: 0.6, dir: [-0.4, 1, 0.45] }); S.shade(0, 0, 14);
        ground(S, K.canvasTex(1024, 1024, (c) => { c.fillStyle = '#dff1fb'; c.fillRect(0, 0, 1024, 1024); const q = K.rng(8); for (let i = 0; i < 260; i++) { c.strokeStyle = 'rgba(120,170,205,' + (0.08 + q() * 0.2) + ')'; c.lineWidth = 1 + q(); const x = q() * 1024, y = q() * 1024; c.beginPath(); c.arc(x, y, 40 + q() * 160, q() * 6, q() * 6 + 0.8); c.stroke(); } }, true), { repeat: [5, 4] });
        S.add(merge([tint(new THREE.BoxGeometry(120, 0.03, 0.5).translate(0, 0.015, -4.6), 0xd8213d), tint(new THREE.TorusGeometry(3.4, 0.09, 6, 80).rotateX(Math.PI / 2).translate(0, 0.02, -2.6), 0x2456c9)]), K.lam()).castShadow = false;
        S.add(merge([tint(new THREE.BoxGeometry(100, 2.0, 0.5).translate(0, 1.0, -12), 0xffffff), tint(new THREE.BoxGeometry(100, 0.35, 0.6).translate(0, 0.2, -12), 0xffc53d), tint(new THREE.BoxGeometry(100, 0.22, 0.7).translate(0, 2.05, -12), 0xd8213d)]), K.lam());
        const glass = new THREE.Mesh(new THREE.PlaneGeometry(100, 2.6).translate(0, 3.5, -12), new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.16 })); S.world.add(glass); crowd(S, 5, -14.5, [0xe43b3b, 0x2f7de0, 0xffffff, 0xffd23f]);
      },
      hero: (S) => float(S, 'nockey', 1.6, 2.1, -3),
    },
    nong: {
      title: 'Nong', cam: CAM, accent: '#ff4d8d', deep: '#b02a5c', cast: real(() => global.Nong3D),
      world(S) {
        S.sky([[0, '#0a0a1c'], [0.55, '#2a1052'], [0.75, '#5a1e8c'], [1, '#12081f']]); S.scene.fog = new THREE.Fog(0x2a1052, 22, 60);
        S.light({ sky: 0xe6d8ff, ground: 0x4a2a86, hemi: 1.5, sun: 0xffffff, sunI: 2, rim: 0xff6bc0, rimI: 1, dir: [-0.3, 1, 0.5] }); S.shade(0, 0, 13); ground(S, 0x140a28);
        const v = []; for (let i = -40; i <= 40; i += 2) v.push(i, 0.02, 14, i, 0.02, -60); for (let z = -60; z <= 14; z += 2) v.push(-60, 0.02, z, 60, 0.02, z); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); S.world.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xc84bff, transparent: true, opacity: 0.55 })));
        const sun = new THREE.Mesh(new THREE.CircleGeometry(9, 64), new THREE.MeshBasicMaterial({ fog: false, map: K.canvasTex(256, 256, (c) => { const q = c.createLinearGradient(0, 0, 0, 256); q.addColorStop(0, '#ffd45e'); q.addColorStop(1, '#ff3d8b'); c.fillStyle = q; c.fillRect(0, 0, 256, 256); }) })); sun.position.set(0, 7, -58); S.world.add(sun);
        S.add(merge([-1, 1].flatMap((k) => [0x38e1ff, 0xff4d8d].map((c, i) => tint(M.rbox(0.4, 4.5 - i, 0.4, 0.15, 4).translate(k * (10 + i * 1.6), 2.4 - i * 0.5, -8 - i * 2), c)))), K.flat());
      },
      hero: (S) => float(S, 'nong', 1.5, 2.2, -3),
    },
    blobball: {
      title: 'Blob Ball', cam: CAM, accent: '#ff9f2e', deep: '#b8640c', cast: real(() => global.BlobBall3D),
      // The same sunset the match is played in (blobball/js/render3d.js).
      world(S) {
        const FAR = -124, flat = (o) => new THREE.MeshBasicMaterial(Object.assign({ fog: false }, o)), put = (m, x, y, z) => { m.position.set(x, y, z); S.world.add(m); return m; };
        S.scene.background = new THREE.Color(0x1b2660); S.scene.fog = new THREE.Fog(0xd98a86, 46, 190);
        S.light({ sky: 0xffe6d8, ground: 0xb07a5a, hemi: 1.45, sun: 0xffd9a0, sunI: 2.2, rim: 0xff9ac0, rimI: 1.1, dir: [0.55, 0.9, 0.5] }); S.shade(0, 0, 14);
        // Sky: stands on the horizon, so its glow stays there whatever shape the window is.
        const sky = K.canvasTex(2048, 512, (c) => {
          const g = c.createLinearGradient(0, 0, 0, 512), q = K.rng(7); [[0, '#1b2660'], [0.5, '#1b2660'], [0.72, '#4d3a8f'], [0.87, '#c8668a'], [0.96, '#f59a72'], [1, '#ffc98a']].forEach((t) => g.addColorStop(t[0], t[1])); c.fillStyle = g; c.fillRect(0, 0, 2048, 512);
          for (let i = 0; i < 260; i++) { c.fillStyle = 'rgba(255,255,255,' + (0.25 + q() * 0.55).toFixed(2) + ')'; c.beginPath(); c.arc(q() * 2048, q() * 360, 0.6 + q() * 0.8, 0, 7); c.fill(); }
        });
        put(new THREE.Mesh(new THREE.PlaneGeometry(360, 76), flat({ map: sky, depthWrite: false })), 0, 38, FAR - 2).renderOrder = -3;
        const SX = 21; put(new THREE.Mesh(new THREE.CircleGeometry(8.6, 64), flat({ color: 0xffe7ae, depthWrite: false })), SX, 1.6, FAR - 1).renderOrder = -2;
        const halo = K.glow(0xffa060, 74); halo.material.fog = false; halo.material.opacity = 0.75; put(halo, SX, 2, FAR - 0.5).renderOrder = -1;
        put(new THREE.Mesh(merge([[-62, 32, 5.4], [-40, 24, 3.2], [74, 30, 4.4]].map(([x, w, h]) => tint(new THREE.SphereGeometry(1, 40, 20).scale(w, h, 2).translate(x, 0, 0), 0x6a4a86))), K.flat({ fog: false })), 0, 0, FAR);
        const mist = flat({ color: 0xffd6e2, transparent: true, opacity: 0.34, depthWrite: false });
        [[-31, 21, 9], [-9, 13, 12], [34, 20, 10], [51, 13, 9], [-54, 14, 10], [9, 25, 7]].forEach(([x, y, w], n) => { const g = new THREE.Group(); [[0, 0, 1, 0.17], [-0.35, 0.1, 0.45, 0.19], [0.27, 0.13, 0.38, 0.2]].forEach((e) => { const m = new THREE.Mesh(new THREE.CircleGeometry(1, 32), mist); m.scale.set(w * e[2], w * e[3], 1); m.position.set(e[0] * w, e[1] * w, 0); g.add(m); }); put(g, x, y, FAR + 2); S.ticks.push((t) => { if (!S.calm) g.position.x = x + Math.sin(t * 0.05 + n) * 3; }); });
        // Sea, with the sun's path across it, and the sand
        const wave = K.canvasTex(512, 512, (c) => { c.fillStyle = '#3d80b4'; c.fillRect(0, 0, 512, 512); const q = K.rng(8); for (let i = 0; i < 110; i++) { const x = q() * 512, y = q() * 512, l = 24 + q() * 70; c.strokeStyle = q() < 0.55 ? 'rgba(255,214,176,0.42)' : 'rgba(20,50,110,0.35)'; c.lineWidth = 1.5 + q() * 2; [0, -512].forEach((o) => { c.beginPath(); c.moveTo(x + o, y); c.quadraticCurveTo(x + o + l / 2, y - 6, x + o + l, y); c.stroke(); }); } }, true); wave.repeat.set(26, 9);
        S.world.add(new THREE.Mesh(new THREE.PlaneGeometry(360, 105).rotateX(-Math.PI / 2).translate(0, 0.05, -71.5), flat({ map: wave }))); S.ticks.push((t) => { if (!S.calm) wave.offset.y = t * 0.012; });
        const path = new THREE.Mesh(new THREE.PlaneGeometry(13, 112).rotateX(-Math.PI / 2).rotateY(-Math.atan(SX / 140)).translate(SX * 0.62, 0.09, -72), flat({ map: K.dotTex(), color: 0xffc27a, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })); S.world.add(path);
        S.world.add(new THREE.Mesh(new THREE.PlaneGeometry(360, 0.9).rotateX(-Math.PI / 2).translate(0, 0.07, -19.2), flat({ color: 0xffe9dc })));
        const sand = K.canvasTex(512, 512, (c) => { c.fillStyle = '#f3d9a2'; c.fillRect(0, 0, 512, 512); const q = K.rng(21); for (let i = 0; i < 5200; i++) { c.fillStyle = q() < 0.5 ? 'rgba(170,115,55,0.2)' : 'rgba(255,248,225,0.35)'; c.fillRect(q() * 512, q() * 512, 2, 2); } }, true);
        const beach = ground(S, sand, { repeat: [14, 10] }); beach.geometry.dispose(); beach.geometry = new THREE.PlaneGeometry(200, 60).rotateX(-Math.PI / 2).translate(0, 0, 10.5);
        S.add(merge([-7, 7].map((x) => tint(rod([x, 0, -6.5], [x, 5, -6.5], 0.17, 14), 0xff5c4d)).concat([tint(rod([-7, 4.8, -6.5], [7, 4.8, -6.5], 0.07, 8), 0xffffff)])), S.gloss()); S.world.add(K.net([[[-7, 4.8, -6.5], [7, 4.8, -6.5], [7, 2.4, -6.5], [-7, 2.4, -6.5]]], 0.5, 0xffffff, 0.9));
        const palm = []; [[-13, -10, 1], [14, -11, -1], [18, -14, 1]].forEach(([x, z, k]) => { palm.push(tint(M.tube([[x, 0, z], [x + k * 0.6, 3, z], [x + k * 1.7, 6.4, z]], 0.32, 20), 0x7a4d30)); for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; palm.push(tint(M.orb(1.7, 0, 0, 0, 1, 0.1, 0.3).translate(1.5, 0, 0).rotateZ(-0.45).rotateY(a).translate(x + k * 1.7, 6.5, z), i & 1 ? 0x2b7d4d : 0x3a9a62)); } }); S.add(merge(palm), K.toon());
      },
      // The ball only: a blob here would look like someone who has already joined.
      hero(S) {
        const g = new THREE.Group(), W = 1536, H = 768;
        // Painted per pixel, since the camera flies right up to it.
        const skin = K.canvasTex(W, H, (c) => { const im = c.createImageData(W, H), d = im.data; for (let j = 0, n = 0; j < H; j++) for (let i = 0; i < W; i++) { const a = (i + 0.5) / W * TAU, b = (j + 0.5) / H * Math.PI, h = M.panels(-Math.cos(a) * Math.sin(b), Math.cos(b), Math.sin(a) * Math.sin(b)); d[n++] = h >> 16; d[n++] = h >> 8 & 255; d[n++] = h & 255; d[n++] = 255; } c.putImageData(im, 0, 0); });
        const ball = S.add(tint(new THREE.SphereGeometry(1.45, 64, 48), 0xffffff), S.gloss({ map: skin }), g); g.position.z = -2.8; S.live.add(g);
        S.ticks.push((t) => { const k = S.calm ? 0 : 1, up = Math.abs(Math.sin(t * 1.7)) * k; ball.position.y = 1.5 + up * 1.15; ball.rotation.set(0.4 + t * 0.5 * k, 0.5 + t * 0.35 * k, 0.2); });
        return g;
      },
    },
    chompman: {
      title: 'Chomp-Man', cam: CAM, accent: '#ffd21f', deep: '#b98f00', ink: '#241a08', cast: real(() => global.ChompMan3D),
      world(S) {
        S.sky([[0, '#04041a'], [0.6, '#14144a'], [1, '#05051e']]); S.scene.fog = new THREE.Fog(0x0a0a30, 22, 58);
        S.light({ sky: 0xdfe4ff, ground: 0x4a4a9a, hemi: 1.7, sun: 0xffffff, sunI: 2, rim: 0x7f8cff, rimI: 0.9, dir: [-0.35, 1, 0.5] }); S.shade(0, 0, 13); ground(S, 0x14143c);
        const body = [], neon = [], wall = (x, z, w, d) => { body.push(tint(block(w, 1.5, d, 0.5, 0.12).translate(x, 0, z), 0x1c1ca8)); const a = w / 2 - 0.3, b = d / 2 - 0.3, y = 1.52; [[-a, -b, a, -b], [a, -b, a, b], [a, b, -a, b], [-a, b, -a, -b]].forEach((l) => neon.push(tint(rod([x + l[0], y, z + l[1]], [x + l[2], y, z + l[3]], 0.07, 8), 0x7f8cff))); };
        wall(-9, -4, 5, 2); wall(9, -4, 5, 2); wall(-13, -9, 9, 2); wall(13, -9, 9, 2); wall(0, -9.5, 8, 2); wall(-7, -14, 10, 2); wall(8, -14, 10, 2); wall(-15.5, 1, 3, 4); wall(15.5, 1, 3, 4); wall(0, -19, 34, 2); S.add(merge(body), S.gloss({ roughness: 0.4 })); S.add(merge(neon), K.flat()).castShadow = false;
        const dots = []; for (let x = -18; x <= 18; x += 1.5) dots.push(tint(new THREE.SphereGeometry(0.16, 10, 8).translate(x, 0.45, -6.6), 0xffdcae)); S.add(merge(dots), K.flat()).castShadow = false;
      },
      hero: (S) => float(S, 'chompman', 1.6, 2.1, -3),
    },
    bombbrawl: {
      title: 'Bomb Brawl', cam: CAM, accent: '#ff7a1f', deep: '#b34a08', cast: real(() => global.BombBrawl3D),
      world(S) {
        S.sky([[0, '#0d0a22'], [0.6, '#2c2560'], [1, '#171233']]); S.scene.fog = new THREE.Fog(0x211b4a, 24, 60);
        S.light({ sky: 0xe8e4ff, ground: 0x4a4488, hemi: 1.55, sun: 0xfff0dc, sunI: 2.4, rim: 0xff9a5a, rimI: 0.6, dir: [-0.4, 1, 0.45] }); S.shade(0, 0, 13); ground(S, checks('#3d3a78', '#343168'), { repeat: [8, 5.6] });
        const steel = [], wood = [], crate = (x, z) => { wood.push(tint(M.rbox(1.8, 1.8, 1.8, 0.08, 4).translate(x, 0.9, z), 0xa9683a)); [-0.75, 0.75].forEach((k) => wood.push(tint(new THREE.BoxGeometry(0.28, 1.86, 1.9).translate(x + k, 0.92, z), 0xd08a50), tint(new THREE.BoxGeometry(1.9, 0.28, 1.92).translate(x, 0.92 + k, z), 0xc47e45))); };
        const pillar = (x, z) => steel.push(tint(block(1.95, 2.1, 1.95, 0.25, 0.14).translate(x, 0, z), (a, y) => y > 2.0 ? 0x7c8ba6 : 0x4d5a72));
        for (let x = -18; x <= 18; x += 4) { pillar(x, -8); pillar(x, -12); if (Math.abs(x) > 3) crate(x + 2, -8); crate(x + 2, -12); } [[-8, -4], [8, -4], [-12, -4], [12, -4]].forEach(([x, z]) => pillar(x, z)); crate(-10, -4); crate(10, -4); S.add(merge(steel), S.gloss({ roughness: 0.4 })); S.add(merge(wood), K.lam());
      },
      hero: (S) => float(S, 'bombbrawl', 1.6, 1.9, -2.8),
    },
    ragdollrumble: {
      title: 'Ragdoll Rumble', cam: CAM, accent: '#f0263f', deep: '#a01428', cast: real(() => global.RagdollRumbleRender3D),
      world(S) {
        S.sky([[0, '#2a1650'], [0.45, '#8a3a78'], [0.7, '#ff9a5e'], [1, '#ffd49a']]); S.scene.fog = new THREE.Fog(0xb0607a, 30, 84);
        S.light({ sky: 0xffe0d0, ground: 0x5a3a6a, hemi: 1.5, sun: 0xffd9a8, sunI: 2.5, rim: 0xff8a6a, rimI: 0.8, dir: [-0.5, 1, 0.45] }); S.shade(0, 0, 13); ground(S, checks('#5d4f9e', '#56488f', 4), { repeat: [7, 5] });
        const q = K.rng(12), g = []; for (let i = 0; i < 26; i++) { const x = -44 + i * 3.5, h = 6 + q() * 13; g.push(tint(new THREE.BoxGeometry(3.2, h, 3).translate(x, h / 2 - 3, -36 - q() * 8), i & 1 ? 0x4a2a5e : 0x5a3468)); for (let k = 0; k < 6; k++) if (q() < 0.6) g.push(tint(new THREE.BoxGeometry(0.5, 0.6, 0.1).translate(x - 0.9 + (k % 2) * 1.7, h - 5 - Math.floor(k / 2) * 1.6, -33.4), 0xffd98a)); } S.add(merge(g), K.lam()).castShadow = false;
        const post = [-9.5, 9.5].map((x) => tint(M.rbox(0.7, 4.6, 0.7, 0.12, 4).translate(x, 2.3, -7), x < 0 ? 0xd8213d : 0x2456c9)), rope = [1.5, 2.6, 3.7].map((y, i) => tint(rod([-9.5, y, -7], [9.5, y, -7], 0.12, 10), [0xffffff, 0xffc53d, 0xffffff][i])); S.add(merge(post.concat(rope)), S.gloss());
      },
      hero: (S) => float(S, 'ragdollrumble', 1.55, 2.2, -3),
    },
    balloonkart: {
      title: 'Balloon Kart', cam: CAM, accent: '#ff2f86', deep: '#a30f58', cast: real(() => global.BalloonKart3D),
      world(S) {
        dusk(S, [[0, '#06041a'], [0.45, '#1c1150'], [0.72, '#5a1460'], [1, '#1c0b3c']], ['255,47,146', '31,214,255', '138,75,255'], 11);
        S.scene.fog = new THREE.Fog(0x1c0e46, 30, 84);
        S.light({ sky: 0xb9adff, ground: 0x4a1f66, hemi: 1.35, sun: 0xf2edff, sunI: 2.4, rim: 0xff4fb0, rimI: 1.1, dir: [-0.5, 1, 0.45] }); S.shade(0, 0, 13);
        const N = 512, deck = K.canvasTex(N, N, (c) => { c.fillStyle = '#1b1636'; c.fillRect(0, 0, N, N); c.strokeStyle = '#0c0920'; c.lineWidth = 6; c.strokeRect(0, 0, N, N); c.strokeStyle = '#6a4bff'; c.lineWidth = 3; c.strokeRect(1, 1, N, N); c.strokeStyle = 'rgba(120,105,220,.25)'; c.lineWidth = 2; for (let i = 128; i < N; i += 128) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, N); c.moveTo(0, i); c.lineTo(N, i); c.stroke(); } }, true);
        ground(S, deck, { repeat: [26, 18] });
        const glow = (list, k) => { const m = S.add(merge(list), K.flat({ color: new THREE.Color(k, k, k) })); m.castShadow = m.receiveShadow = false; return m; };
        // The arena's rail, its pylons and the stands behind
        const dark = [], neon = [], q = K.rng(9);
        for (let x = -44; x <= 44; x += 8) { dark.push(tint(M.rbox(7.9, 1.5, 1, 0.14, 4).translate(x, 0.75, -11), 0x2e2852)); neon.push(tint(new THREE.BoxGeometry(7.6, 0.14, 0.16).translate(x, 1.53, -10.7), (x / 8) & 1 ? 0xff2f92 : 0x1fd6ff)); }
        [-12.5, 12.5].forEach((x, i) => { const col = i ? 0xff2f92 : 0x1fd6ff; dark.push(tint(new THREE.CylinderGeometry(0.62, 0.95, 9, 8).translate(x, 4.5, -8), 0x2a2548), tint(new THREE.CylinderGeometry(1.5, 0.7, 0.8, 8).translate(x, 9, -8), 0x3a3462)); [1.4, 3.6, 5.8, 8].forEach((y) => neon.push(tint(new THREE.TorusGeometry(0.98 - y * 0.015, 0.08, 8, 30).rotateX(Math.PI / 2).translate(x, y, -8), col))); });
        for (let r = 0; r < 6; r++) dark.push(tint(new THREE.BoxGeometry(100, 1.4, 2.2).translate(0, 1.4 + r * 1.3, -15 - r * 2.2), r & 1 ? 0x1f1a38 : 0x19152f));
        for (let i = 0; i < 34; i++) { const x = -66 + i * 4, h = 14 + q() * 26; dark.push(tint(new THREE.BoxGeometry(3.6, h, 3).translate(x, h / 2, -44 - q() * 12), 0x17122f)); for (let k = 0; k < 12; k++) if (q() < 0.5) neon.push(tint(new THREE.BoxGeometry(0.5, 0.6, 0.1).translate(x - 1 + (k % 3), h - 2 - Math.floor(k / 3) * 1.8, -40.4), [0xffcf8a, 0x8ad8ff, 0xff8ad0][k % 3]).scale(1, 1, 1)); }
        S.add(merge(dark), K.lam()).castShadow = false; glow(neon, 1.1);
        crowd(S, 6, -15, [0x5a4bd8, 0xc23a86, 0x2a8fc0, 0x7a3fc0, 0x46407c]);
        [[-12.5, 0x1fd6ff], [12.5, 0xff2f92]].forEach(([x, col]) => { const g = K.glow(col, 9); g.position.set(x, 5, -6.6); g.material.opacity = 0.35; S.world.add(g); });
      },
      hero: (S) => float(S, 'balloonkart', 1.9, 2.5, -3),
    },
  });
})(window);
