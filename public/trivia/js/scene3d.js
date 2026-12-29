/* Trivia — the quiz show stage (see /shared/3d/stage3d.js). The four answers are blocks
 * that rise up with the question and turn into the results chart. */
(function () {
  'use strict';
  const K = window.Kit3D, M = window.Models3D, C = window.Cast3D, St = window.Stage3D;
  if (!K || !M || !C || !St) return;
  const { THREE, tint, merge } = K, ANS = [0xe21b3c, 0x1368ce, 0xd89e00, 0x26890c], XS = [-6.15, -2.05, 2.05, 6.15], SHOW = { y: 6, z: 20, ty: 3.85 }, LIT = { hemi: 1.5, sun: 2.3 };

  function world(S) {
    S.sky([[0, '#180636'], [0.6, '#43168c'], [1, '#22094d']]);
    S.scene.fog = new THREE.Fog(0x2c0e5c, 30, 70); S.light({ sky: 0xe6d8ff, ground: 0x4a2a86, hemi: LIT.hemi, sun: 0xfff2dc, sunI: LIT.sun, rim: 0xb28bff, rimI: 1.2, dir: [-0.25, 1, 0.55] }); S.shade(0, 0, 14);
    S.add(tint(new THREE.CylinderGeometry(60, 60, 0.4, 60).translate(0, -1.05, 0), 0x2a0d5e), K.lam()).castShadow = false;
    S.add(tint(new THREE.CylinderGeometry(11.5, 11.8, 0.85, 110).scale(1, 1, 0.68).translate(0, -0.43, 0.6), (x, y) => y > -0.02 ? 0x44208f : 0x35147a), S.gloss({ roughness: 0.4, clearcoat: 0.25, envMapIntensity: 0.22 }));
    S.add(new THREE.TorusGeometry(11.72, 0.07, 10, 160).rotateX(Math.PI / 2).scale(1, 1, 0.68).translate(0, -0.12, 0.6), new THREE.MeshBasicMaterial({ color: 0xffd23f })).castShadow = false;
    // What the lights are doing, and where they're heading. hush: down low, on the answers. gold: the last question.
    const mood = S.lights = { hush: 0, gold: 0, to: { hush: 0, gold: 0 }, set(q, now) { Object.assign(this.to, q); if (now) Object.assign(this, this.to); } };
    S.ticks.push((t, dt) => { ['hush', 'gold'].forEach((n) => { mood[n] += (mood.to[n] - mood[n]) * Math.min(1, dt * (n === 'hush' ? 7 : 2.5)); }); S.sun.intensity = LIT.sun * (1 - 0.72 * mood.hush); S.hemi.intensity = LIT.hemi * (1 - 0.6 * mood.hush); });
    const bars = [], lo = new THREE.Color(0x35127a), hi = new THREE.Color(0x8a4dff), loGold = new THREE.Color(0x6a3a05), hiGold = new THREE.Color(0xffc531), a1 = new THREE.Color(), a2 = new THREE.Color(), geo = M.rbox(0.62, 8.5, 0.25, 0.1, 6);
    for (let i = 0; i < 31; i++) { const a = (i - 15) / 15 * 1.12, m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x7c3aed })); m.position.set(Math.sin(a) * 19, 3.5, 5.5 - Math.cos(a) * 17); m.rotation.y = -a; S.world.add(m); bars.push(m); }
    S.ticks.push((t) => { a1.copy(lo).lerp(loGold, mood.gold); a2.copy(hi).lerp(hiGold, mood.gold); bars.forEach((b, i) => b.material.color.copy(a1).lerp(a2, 0.18 + 0.5 * Math.pow(0.5 + 0.5 * Math.sin(t * 0.9 + i * 0.42), 3)).multiplyScalar(1 - 0.65 * mood.hush)); });
    const cone = new THREE.ConeGeometry(2.6, 17, 40, 1, true).translate(0, -8.5, 0), fade = K.canvasTex(4, 256, (c) => { const g = c.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 4, 256); });
    const beams = [-9, -4.5, 4.5, 9].map((x, i) => { const m = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ map: fade, color: [0xff8fd0, 0xffd98a, 0x8fd0ff, 0xc79bff][i], transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); m.position.set(x, 14, -5); S.world.add(m); return m; });
    S.ticks.push((t) => beams.forEach((b, i) => { const k = S.calm ? 0 : 1, h = mood.hush, mix = K.lerp;
      // Usually they wander; in the hush each one finds an answer.
      b.rotation.z = mix(Math.sin(t * 0.5 + i * 1.3) * 0.22 * k - b.position.x * 0.02, Math.atan2(XS[i] - b.position.x, 10), h); b.rotation.x = mix(-0.12 + Math.sin(t * 0.37 + i) * 0.08 * k, -0.27, h); b.material.opacity = 0.3 + 0.2 * h; }));
  }
  function hero(S) {
    const g = new THREE.Group(), q = M.build('trivia', S.env); q.scale.multiplyScalar(1.75); g.add(q); g.add(S.add(tint(new THREE.CylinderGeometry(1.5, 1.7, 0.7, 60).translate(0, 0.35, 0), 0x8a4dff), S.gloss(), g)); g.position.z = -3; S.live.add(g);
    S.ticks.push((t) => { const k = S.calm ? 0 : 1; q.rotation.y = Math.sin(t * 0.9) * 0.6 * k; q.position.y = 2.85 + Math.sin(t * 1.7) * 0.12 * k; });
    return g;
  }

  function game(S) {
    let blocks = [], shown = null, done = new Set(), rise = null, say = null;
    function clear() { blocks.forEach((b) => { S.live.remove(b.g); K.wipe(b.g); }); blocks = []; shown = null; rise = say = null; done.clear(); S.reset(); S.lights.set({ hush: 0, gold: 0 }); }
    function lay(choices) {
      if (blocks.length) return;
      blocks = ANS.slice(0, choices.length).map((c, i) => {
        const g = new THREE.Group(), m = S.add(tint(M.rbox(3.85, 2.5, 1.5, 0.24), c), S.gloss({ roughness: 0.38 }), g), t = M.text('ABCD'[i], 0.95, 'rgba(255,255,255,0.95)');
        t.position.set(-1.5, 0.84, 0.76); m.add(t); S.add(tint(M.rbox(3.5, 6, 1.2, 0.12), new THREE.Color(c).multiplyScalar(0.62).getHex()), m.material, m).position.set(0, -4.2, -0.05);
        g.position.set(XS[i], -3, -2.2); S.live.add(g);
        return { g, m, word: S.sheet({ cls: 'tv-ans', w: 2.65, h: 2.05, max: 0.27, at: () => [g.position.x + 0.3, g.position.y - 0.02, g.position.z + 0.8], text: choices[i] }) };
      });
      shown = choices;
    }
    function line(now) {
      const all = S.list(), spots = S.rows(all.length, { z: 5.0, back: 1.9, wide: 13.6, size: 0.42 });
      all.forEach((p, i) => { p.tagUp = spots[i].row > 0; S.go(p, spots[i], { now }); });
      S.names = all.length <= 24; S.nameRoom = spots.length && spots[0].gap < 1.5 ? spots[0].gap : 0;
    }
    /** The right answer steps forward in a glowing gold frame, under a sign that says so. */
    function right(b, now) {
      const gold = new THREE.MeshBasicMaterial({ color: 0xffd23f }), frame = new THREE.Mesh(M.rbox(4.3, 2.95, 1.2, 0.3), gold), halo = K.glow(0xffc21f, 11); frame.position.z = -0.32; halo.position.set(0, 0, -0.9); b.m.add(frame, halo);
      const sign = S.label('tv-right', () => [b.g.position.x, b.g.position.y + 2.95, b.g.position.z + 0.4]); sign.el.textContent = '\u2713 Correct answer';
      S.tween(now ? 0 : 0.55, (k) => { b.g.scale.setScalar(1 + 0.1 * k); b.g.position.z = -2.2 + 0.9 * k; frame.scale.setScalar(Math.max(0.01, k)); sign.el.style.opacity = Math.min(1, k * 2); }, { ease: 'back' });
      const pulse = () => { if (!b.g.parent || !blocks.includes(b)) return; S.tween(1.1, (k, raw) => { halo.material.opacity = 0.55 + 0.45 * Math.cos(raw * Math.PI * 2); gold.color.setRGB(1, 0.82 + 0.1 * Math.cos(raw * Math.PI * 2), 0.25 + 0.3 * Math.cos(raw * Math.PI * 2)); }, { key: 'gold' }).then(pulse); }; if (!S.calm) pulse();
    }
    /**
     * How high the answers must sit for nobody to cover the words: follow the line from
     * the camera over the top of each head (ears, crowns and a cheer included) to the blocks.
     */
    function clearance(spots) {
      const far = Math.max(1, St.SHAPE * S.over2d.clientHeight / Math.max(1, S.over2d.clientWidth)), cy = SHOW.ty + (SHOW.y - SHOW.ty) * far, cz = SHOW.z * far, face = -0.5;
      return Math.max(1.25, ...spots.flat().map(({ to }) => cy + (6 * to.size - cy) * (cz - face) / (cz - to.z) + 1.2));
    }
    /** The question is over: lights down, everyone turns to the answers, and a glow runs along them. Any of the four? */
    function hush(d) {
      S.lights.set({ hush: 1 }); S.camTo({ z: 15.9, ty: 3.35 }, 1.1);
      S.list().forEach((p) => { if (done.has(p.id)) p.yaw = Math.PI - p.x * 0.05; else S.mood(p, 'gasp'); });
      const n = blocks.length, glow = blocks.map((b) => b.m.material); glow.forEach((m, i) => m.emissive.set(ANS[i]));
      S.tween(1.15, (k, raw) => glow.forEach((m, i) => { const at = raw * 2 * n - i, near = Math.min(...[0, n].map((q) => Math.abs(at - 0.5 - q))); m.emissiveIntensity = raw < 1 ? 0.25 + 1.1 * Math.max(0, 1 - near / 0.9) : 0; }), { ease: 'line', key: 'hush' });
    }
    function reveal(r, now) {
      const fresh = !blocks.length || shown.join() !== r.choices.join(); if (fresh) { clear(); lay(r.choices); }
      S.lights.set({ hush: 0, gold: r.isLastQuestion ? 1 : 0 }, now); S.cancel('hush'); blocks.forEach((b) => { b.m.material.emissiveIntensity = 0; });
      S.camTo({ x: 0, y: SHOW.y, z: SHOW.z, tx: 0, ty: SHOW.ty, tz: 0, sx: r.isLastQuestion ? 0 : 0.14 }, now ? 0 : 1);
      const all = S.list(), picks = r.picks || {}, groups = r.choices.map((_, i) => all.filter((p) => picks[p.id] === i)), idle = all.filter((p) => picks[p.id] === undefined), max = Math.max(1, ...r.distribution);
      // Where everyone will stand, worked out first so the answers can sit above their heads.
      const spots = groups.map((g, i) => {
        const n = g.length, per = Math.max(2, Math.ceil(Math.sqrt(n * 1.5))), gap = Math.min(1.4, 3.4 / per), size = Math.min(0.42, gap * 0.34);
        return g.map((p, j) => { const row = Math.floor(j / per), m = Math.min(per, n - row * per); return { p, up: !row && n > per, to: { x: XS[i] * 0.86 + (j % per - (m - 1) / 2) * gap, y: 0, z: 1.5 + row * size * 3.4, size } }; });
      });
      const low = clearance(spots);
      blocks.forEach((b) => { b.y = low; if (now || fresh) b.g.position.y = b.y; else S.tween(0.6, ((a) => (k) => { b.g.position.y = a + (b.y - a) * k; })(b.g.position.y)); });
      S.names = all.length <= 14; S.nameRoom = 1.45;
      spots.forEach((g) => g.forEach((q) => { q.p.tagUp = q.up; S.go(q.p, q.to, { now }); }));
      S.rows(idle.length, { z: 5.0, back: 1.4, wide: 12, size: 0.34 }).forEach((q, i) => { idle[i].tagUp = false; S.go(idle[i], q, { now }); });
      const wait = now ? 0 : 1.3;
      blocks.forEach((b, i) => {
        const share = r.distribution[i] || 0, l = S.label('tv-count', () => [b.g.position.x, b.g.position.y + 1.72, -2.2]); l.el.textContent = now ? share : ''; l.el.style.opacity = now ? 1 : 0;
        S.tween(now ? 0 : 0.9, (k) => { b.g.position.y = b.y + share / max * 1.45 * k; l.el.style.opacity = 1; l.el.textContent = Math.round(share * k); }, { delay: wait });
      });
      S.after(wait + (now ? 0 : 1.1), () => {
        blocks.forEach((b, i) => { if (i === r.correctIndex) right(b, now); else S.tween(now ? 0 : 0.5, (k) => { b.m.material.color.setScalar(1 - 0.84 * k); b.word.el.style.opacity = 1 - 0.6 * k; }); });
        groups.forEach((g, i) => g.forEach((p) => { if (i === r.correctIndex) p.party = true; else S.mood(p, 'sad'); })); idle.forEach((p) => S.mood(p, 'sad'));
        if (!now && r.distribution[r.correctIndex]) S.burst(XS[r.correctIndex], 5, -1, 110);
      });
    }
    return {
      views: ['intro', 'question', 'reveal', 'final'],
      leave: clear,
      on(kind, d, now) {
        const cam = { x: 0, y: 5, z: 17, tx: 0, ty: 3.1, tz: 0, sx: 0 };
        if (kind === 'intro' || kind === 'prompt') { clear(); S.lights.set({ gold: d && d.isLastQuestion ? 1 : 0 }, now); S.camTo(cam, now ? 0 : 1); line(now); }
        else if (kind === 'question') {
          if (blocks.length) { clear(); }
          S.lights.set({ hush: 0, gold: d.index + 1 === d.total ? 1 : 0 }, now);
          S.camTo(cam, now ? 0 : 0.8); line(now); lay(d.choices);
          blocks.forEach((b, i) => { if (now) b.g.position.y = 2.75; else S.tween(0.7, (k) => { b.g.position.y = -3 + 5.75 * k; }, { ease: 'back', delay: 0.1 + i * 0.12 }); });
        } else if (kind === 'count') (d.ids || []).forEach((id) => { const p = S.who(id); if (!p || done.has(p.id)) return; done.add(p.id); if (now) return; p.hop = 1; S.pop(p, '\u2713', '#c8ff8f'); });
        else if (kind === 'hush') hush(d);
        else if (kind === 'reveal') reveal(d, now);
        else if (kind === 'final') {
          clear(); S.camTo({ x: 0, y: 5.7, z: 17.4, tx: 0, ty: 3.1, tz: 0, sx: 0.14 }, now ? 0 : 1);
          rise = S.podium((d.podiumGroups || []).map((g) => ({ players: g.players.map((p) => S.who(p.id)), names: g.players.map((p) => p.name), score: g.score + ' pts' })), { hold: true, now });
        } else if (kind === 'suspense') { if (!say) { say = S.label('tv-say', () => [0, 6.3, 0]); } say.el.textContent = d; }
        else if (kind === 'place') { if (say) { S.unpin(say); say = null; } if (rise) rise(d - 1); }
      },
    };
  }

  St.SCENES.trivia = { title: 'Trivia', accent: '#ffc700', deep: '#b98500', ink: '#241a08', cam: { x: 0, y: 4.8, z: 16.5, tx: 0, ty: 2.9, tz: 0 }, z: 4.2, world, hero, game, cast: (line, p, i) => C.CAST.animal(line, p.color, i) };
})();
