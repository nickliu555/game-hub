/* Liar's Dice — what the 3D table shows (see /shared/3d/table3d.js). Follows the
 * same snapshots as host.js; if the page can't do 3D none of this runs. */
(function () {
  'use strict';
  const T = window.Table3D;
  if (!T) return;
  const { THREE, tint, merge, lathe, solid } = window.Kit3D, DIE = 0.56;

  window.LiarsDiceTable3D = function (table, env) {
    let cups = {}, round = 0, acted = -1, open = '';
    table.glow = [5.2, 3];

    function fresh() { table.clear(); cups = {}; open = ''; }
    const home = (id) => table.spot(id, 0, 0.25);
    /** An upturned leather cup with a band in the player's color. */
    function cup(id, n) {
      const s = table.seats.get(id), g = table.prop(new THREE.Group()), at = home(id);
      const m = solid(merge([
        tint(lathe([[0, 1.12], [0.44, 1.12], [0.5, 1.06], [0.62, 0.12], [0.7, 0.1], [0.7, 0], [0.6, 0], [0.6, 0.02]], 36), 0x7a4527),
        tint(lathe([[0.555, 0.56], [0.6, 0.55], [0.625, 0.33], [0.59, 0.32]], 36), new THREE.Color(s.color).getHex()),
        tint(new THREE.TorusGeometry(0.69, 0.035, 8, 40).rotateX(Math.PI / 2).translate(0, 0.05, 0), 0xd8a84a),
      ]), new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 35, specular: 0x4a2c18, side: THREE.DoubleSide }), table.line);
      g.add(m); g.position.set(at.x, 0, at.z); g.scale.setScalar(s.size);
      return (cups[id] = { g, n, dice: null, label: table.label('\u00d7' + n, { x: at.x + 0.95 * s.size, y: 0.35, z: at.z + 0.2 }) });
    }
    function shake(id, i) {
      const c = cups[id], at = home(id);
      T.onScreen(() => { if (cups[id] !== c) return; table.critters.get(id).reach = 1; roll(id, i, c, at); });
    }
    function roll(id, i, c, at) {
      table.tween(1.7, (k, raw) => {
        const live = 1 - Math.pow(raw, 4), t = raw * 34 + i * 1.7;
        c.g.position.set(at.x + Math.sin(t) * 0.22 * live, Math.abs(Math.sin(t * 0.5)) * 0.5 * live, at.z + Math.cos(t * 0.8) * 0.16 * live); c.g.rotation.set(Math.sin(t * 1.1) * 0.25 * live, 0, Math.cos(t) * 0.3 * live);
      }, { ease: 'line', key: c.g, delay: 0.1 + (i % 4) * 0.06 }).then(() => { if (cups[id] === c) { c.g.position.set(at.x, 0, at.z); c.g.rotation.set(0, 0, 0); table.ringAt(at, 0xffe0a8, { to: 1.2, from: 0.4, dur: 0.35, alpha: 0.5 }); } });
    }

    const hits = (rv, f) => f === rv.bid.face || (rv.bid.face !== 1 && f === 1);
    function lift(id, rv, quiet) {
      const c = cups[id]; if (!c || c.dice) return;
      const s = table.seats.get(id), at = home(id), faces = rv.dice[id] || [], n = faces.length, per = n > 4 ? 3 : Math.max(2, n), rows = Math.ceil(n / per), k0 = s.size;
      const side = table.spot(id, -1.75 * k0, -0.25), mid = table.spot(id, 0, 0.3);
      c.dice = faces.map((f, i) => {
        const d = table.die(DIE * k0, true), row = Math.floor(i / per), inRow = Math.min(per, n - row * per), hit = hits(rv, f);
        const to = { x: mid.x + (i % per - (inRow - 1) / 2) * 0.7 * k0, z: mid.z + (row - (rows - 1) / 2) * 0.7 * k0 }, yaw = T.wobble(id + i) * 0.22, rest = DIE * k0 / 2;
        table.dieUp(d, f, yaw); d.material = table.dieMats[hit ? 'hit' : 'dull'];
        const place = (k, hop) => d.position.set(at.x + (to.x - at.x) * k, rest + hop, at.z + (to.z - at.z) * k);
        if (quiet) place(1, 0); else { place(0.35, 0); d.visible = false; table.tween(0.4, (k, raw) => { d.visible = true; place(0.35 + 0.65 * k, Math.sin(raw * Math.PI) * (hit ? 0.75 : 0.2)); }, { delay: 0.16 + i * 0.03, key: d }); }
        return d;
      });
      c.label.visible = false;
      const set = (k, up) => { c.g.position.set(at.x + (side.x - at.x) * k, up, at.z + (side.z - at.z) * k); };
      if (quiet) { set(1, 0); return; }
      table.critters.get(id).reach = 1; table.lookAt(at);
      table.tween(0.55, (k, raw) => { set(Math.max(0, (k - 0.25) / 0.75), Math.sin(raw * Math.PI) * 1.7); c.g.rotation.z = Math.sin(raw * Math.PI) * 0.5; }, { key: c.g });
      const good = faces.filter((f) => hits(rv, f)).length; if (good) table.after(0.4, () => table.burst(Object.assign({ y: 0.5 }, mid), [0xffcf4a, 0xfff3b0], 10 * good, { v: 1.2, up: 2.6 }), 'glint' + id);
    }

    function reveal(s, now) {
      const rv = s.reveal, key = rv.startAt + ':' + rv.callerId, t = (at) => (at - s.serverNow) / 1000;
      if (open === key && !now) return;
      open = key;
      if (!now) { table.feel(rv.bid.playerId, 'gasp', 2.4, { hop: true }); table.hop(rv.callerId); table.critters.forEach((c, id) => { c.look = table.seats.get(id === rv.bid.playerId ? rv.callerId : rv.bid.playerId) || null; }); }
      rv.order.forEach((id, i) => { const w = t(rv.startAt + i * rv.stepMs); if (w <= 0) lift(id, rv, true); else table.after(w, () => lift(id, rv), 'lift' + id); });
      const verdict = () => {
        const win = rv.correct ? rv.callerId : rv.type === 'bs' ? rv.bid.playerId : null, lose = rv.loserId;
        if (win) { table.feel(win, 'happy', 4, { party: true }); } if (lose) table.feel(lose, 'sad', 5, { cry: true });
        table.lookAt(null); table.critters.forEach((c, id) => { if (id !== lose && lose) c.look = table.seats.get(lose); });
        if (rv.correct) table.jolt(0.22);
      };
      const change = () => {
        const lose = rv.loserId && cups[rv.loserId], gain = rv.gainerId && !rv.capped && cups[rv.gainerId];
        if (lose && lose.dice && lose.dice.length) { const d = lose.dice.pop(), from = d.position.clone(), away = table.spot(rv.loserId, 3.4, -2.2); table.tween(0.9, (k, raw) => { d.position.set(from.x + (away.x - from.x) * raw, from.y + 4.5 * raw - 9 * raw * raw, from.z + (away.z - from.z) * raw); d.rotation.x += 0.3; d.rotation.z += 0.2; }, { ease: 'line', key: d }).then(() => table.unprop(d)); }
        if (gain) { const d = table.die(DIE, true), p = table.spot(rv.gainerId, 1.5, 0.9); gain.dice = (gain.dice || []).concat(d); d.material = table.dieMats.hit; table.tween(0.7, (k, raw) => { d.position.set(p.x, DIE / 2 + (1 - k) * 4, p.z); d.rotation.set((1 - raw) * 9, raw, 0); }, { ease: 'bounce', key: d }); table.burst(Object.assign({ y: 0.6 }, p), [0xffcf4a, 0xfff3b0], 40, { v: 1.5, up: 3.6, spread: 0.6 }); }
      };
      const at = (when, fn, k) => { const w = t(when); if (w > 0) table.after(w, fn, k); };
      if (t(rv.verdictAt) <= 0) verdict(); else at(rv.verdictAt, verdict, 'verdict');
      at(rv.verdictAt + 1300, change, 'change');
      rv.knockedOut.forEach((id) => { const w = t(rv.verdictAt + 2800); if (w > 0) table.after(w, () => table.leave(id), 'ko' + id); else table.leave(id, true); });
    }

    function state(kind, s, now) {
      if (kind === 'away' || kind === 'reset') { fresh(); round = 0; acted = -1; return; }
      if (kind === 'final') { table.setTurn(null); if (table.critters.has(s.winnerId)) { table.feel(s.winnerId, 'happy', 600, { party: true }); if (!now) table.confetti(table.seats.get(s.winnerId), 120); } return; }
      const list = s.seats.filter((q) => !q.busted), moved = table.setSeats(list.map((q, i) => ({ id: q.playerId, turn: i / list.length, color: env.css('--seat-' + q.seat), kind: T.KINDS[(q.seat - 1) % 8] })));
      list.forEach((q) => { table.critters.get(q.playerId).away = !q.isBot && q.connected === false; });
      if (moved || s.round !== round) {
        fresh(); round = s.round;
        list.forEach((q, i) => { cup(q.playerId, q.diceCount); if (s.phase === 'ROLL' && !now) shake(q.playerId, i); });
      }
      const a = s.lastActed; if (!now && acted >= 0 && a && a.seq !== acted && a.type === 'bid' && table.critters.has(a.playerId)) { table.critters.get(a.playerId).reach = 1; table.hop(a.playerId); }
      acted = a ? a.seq : 0;
      if (s.phase === 'REVEAL' && s.reveal) { table.setTurn(null); reveal(s, now); return; }
      list.forEach((q) => { const c = cups[q.playerId]; if (c && c.n !== q.diceCount) { c.n = q.diceCount; table.relabel(c.label, '\u00d7' + c.n); } });
      table.setTurn(s.phase === 'BIDDING' ? s.turnPlayerId : null);
    }
    return { state, emote: (id) => id };
  };
})();
