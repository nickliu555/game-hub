/* Hold'em Poker — what the 3D table shows (see /shared/3d/table3d.js). Follows the
 * same snapshots as host.js; if the page can't do 3D none of this runs. */
(function () {
  'use strict';
  const T = window.Table3D;
  if (!T) return;
  const { THREE, lathe, tint, canvasTex } = window.Kit3D;
  const POT = { x: -1.75, z: 1.32 }, BOARD_Z = -0.72, CHIPS = { sb: 1, bb: 1, call: 1, bet: 1, raise: 1, allin: 1 };

  window.HoldemTable3D = function (table, env) {
    let hand = 0, holes = {}, board = [], acted = -1, collected = -1, shown = {}, bets = {}, labels = {}, paid = {}, puck = null, seats = [], potHeld = false;
    table.glow = [5.2, 3];
    table.warm('23456789'.split('').concat('10', 'J', 'Q', 'K', 'A').flatMap((r) => ['C', 'D', 'H', 'S'].map((s) => r + s)));

    function fresh() { table.clear(); holes = {}; board = []; shown = {}; bets = {}; labels = {}; paid = {}; puck = null; potHeld = false; }
    const size = () => (seats.length ? table.seats.get(seats[0]).size : 1);
    const betAt = (id) => table.spot(id, 0, 1.42 * size()), stackAt = (id) => stackRow(id)[1];
    // What a player still has is scenery: neat columns back against the rail, so chips out on the felt are always a bet or the pot.
    const stackRow = (id) => table.railRow(id, 1.5 * size(), 3, 0.42 * size(), 0.34 * size());
    function holeAt(id, i, up) {
      const s = table.seats.get(id), k = s.size, p = up ? table.spot(id, -0.25 * k, 0.45) : table.spot(id, (i - 0.5) * 0.52 * k - 0.1, 0);
      return up ? { x: p.x + (i - 0.5) * 1.32 * k, z: p.z, y: 0.06 + i * 0.012, yaw: (0.5 - i) * 0.05, tilt: 0, flip: 0, s: 1.28 * k } : { x: p.x, z: p.z, y: 0.03 + i * 0.012, yaw: s.yaw - (i - 0.5) * 0.12, tilt: 0, flip: T.DOWN, s: 0.88 * k };
    }
    const boardAt = (i) => ({ x: (i - 2) * 1.62, z: BOARD_Z, y: 0.03, yaw: 0, tilt: 0, flip: 0, s: 1.5 });

    function setBet(id, n) {
      bets[id] = n; const at = betAt(id); table.pile('bet' + id, n || null, at, { high: 5 });
      if (!n) { if (labels[id]) { table.unprop(labels[id]); delete labels[id]; } return; }
      const text = n.toLocaleString('en-US'), spot = { x: at.x + (table.seats.get(id).fx < -0.3 ? -0.8 : 0.8), y: 0.35, z: at.z + 0.1 };   // on the side away from their cards
      if (labels[id]) table.relabel(labels[id], text); else labels[id] = table.label(text, spot, '#ffe08a');
    }
    function setPot(n) { table.pile('pot', n || null, POT, { high: 7 }); }
    // The button rides on the wooden rail: at a full table nowhere on the felt is clear of everyone's turned-up cards.
    const RAIL_Y = 0.245;
    function moveButton(id, now) {
      if (!puck) { const map = canvasTex(128, 128, (c) => { c.fillStyle = '#fffaf0'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#2a1712'; c.font = '900 84px Inter, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('D', 64, 70); });
        puck = table.prop(new THREE.Group()); const rim = new THREE.Mesh(tint(lathe([[0, 0], [0.3, 0], [0.32, 0.03], [0.32, 0.08], [0.3, 0.11], [0, 0.11]], 32), 0xe8dcc4), new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60 })); rim.castShadow = true;
        puck.add(rim, new THREE.Mesh(new THREE.CircleGeometry(0.28, 32).rotateX(-Math.PI / 2).translate(0, 0.115, 0), new THREE.MeshLambertMaterial({ map }))); puck.scale.setScalar(0.85); now = true; }
      const to = table.railRow(id, -1.6 * size(), 1, 0, -0.28)[0], from = puck.position.clone();
      if (now) { puck.position.set(to.x, RAIL_Y, to.z); return; }
      if (Math.hypot(to.x - from.x, to.z - from.z) < 0.05) return;
      table.tween(0.6, (k, raw) => puck.position.set(from.x + (to.x - from.x) * k, RAIL_Y + Math.sin(raw * Math.PI) * 0.5, from.z + (to.z - from.z) * k), { key: puck });
    }

    /** The winning five for a pot, and whose they are. */
    function best(r, i) {
      if (!r || r.type !== 'showdown' || !r.pots[i]) return null;
      const who = r.pots[i].winners.map((w) => w.playerId), out = new Set();
      r.shown.forEach((x) => { if (who.includes(x.playerId)) (x.best || []).forEach((c) => out.add(c)); });
      return out.size ? out : null;
    }
    function light(set) {
      board.forEach((c) => { const hit = set && set.has(c.userData.code); table.dim(c, !!set && !hit); table.move(c, { y: hit ? 0.35 : 0.03, z: BOARD_Z + (hit ? 0.12 : 0), s: hit ? 1.58 : 1.5 }, 0.35, { ease: 'back' }); });
      Object.keys(holes).forEach((id) => holes[id].forEach((c) => { if (c.userData.code) table.dim(c, !!set && !set.has(c.userData.code)); }));
    }
    function pay(r, i, now) {
      if (paid[i]) return; paid[i] = true;
      const left = r.pots.reduce((a, p, k) => a + (paid[k] ? 0 : p.amount), 0);
      setPot(left);
      light(best(r, i));
      r.pots[i].winners.forEach((w) => {
        if (!table.seats.has(w.playerId)) return;
        table.feel(w.playerId, 'happy', 3.4, { party: true, hop: true });
        if (now) return;
        table.toss(w.amount, POT, stackAt(w.playerId), { arc: 1.3, dur: 0.75, gap: 0.05, max: 16 }); table.burst(Object.assign({ y: 0.8 }, table.spot(w.playerId, 0, 0)), [0xffcf4a, 0xfff3b0], 36, { v: 1.4, up: 4 });
      });
    }

    function state(kind, s, now) {
      if (kind === 'away' || kind === 'reset') { fresh(); hand = 0; acted = collected = -1; return; }
      if (kind === 'final') { table.setTurn(null); if (table.critters.has(s.winnerId)) { table.feel(s.winnerId, 'happy', 600, { party: true }); if (!now) table.confetti(table.seats.get(s.winnerId), 120); } return; }
      const r = kind === 'handEnd' ? s.result : null, out = {}; if (r) (r.busted || []).forEach((b) => { out[b.playerId] = true; });
      const list = s.seats.filter((q) => !q.busted || out[q.playerId]);
      seats = list.map((q) => q.playerId);
      const moved = table.setSeats(list.map((q, i) => ({ id: q.playerId, turn: i / list.length, color: env.css('--seat-' + q.seat), kind: T.KINDS[(q.seat - 1) % 8] })));
      list.forEach((q) => { table.critters.get(q.playerId).away = !q.isBot && q.connected === false; });
      const first = hand === 0;
      if (s.handNumber !== hand || moved) { fresh(); if (s.handNumber !== hand && !first && !now && s.phase === 'DEAL') dealOut(list); hand = s.handNumber; now = now || first; if (first && s.phase === 'DEAL' && !document.hidden) { dealOut(list); } }

      // Hole cards: dealt, folded or turned over.
      list.forEach((q) => {
        const id = q.playerId; let mine = holes[id];
        if (q.hasCards || q.cards) {
          if (!mine) mine = holes[id] = [0, 1].map((i) => table.card(null, holeAt(id, i)));
          if (q.cards && !shown[id]) { shown[id] = true; mine.forEach((c, i) => { table.reveal(c, q.cards[i]); const to = holeAt(id, i, true); if (now) { table.cancel(c); table.put(c, to); } else table.move(c, to, 0.55, { arc: 0.9, delay: 0.1 + i * 0.12 }); }); if (!now) table.critters.get(id).reach = 1; }
        } else if (mine) {
          delete holes[id];
          mine.forEach((c, i) => { if (now) table.drop(c); else table.move(c, { x: 3.9 + i * 0.25, z: 1.35, y: 0.04, yaw: 0.5 + i, s: 0.7 }, 0.5, { arc: 0.5, delay: i * 0.05 }).then(() => table.drop(c)); });
          if (!now) table.nope(id);
        }
      });

      // The board.
      if (board.length > s.board.length) { board.forEach((c) => table.drop(c)); board = []; }
      s.board.slice(board.length).forEach((code, k) => {
        const i = board.length, c = table.card(code, { x: 5, z: -2.4, y: 0.2, yaw: 0.6, flip: T.DOWN, s: 1 }); board.push(c);
        if (now) table.put(c, boardAt(i)); else table.move(c, boardAt(i), 0.55, { arc: 1.3, delay: k * 0.16 });
      });
      if (!now && s.lastEvent && s.lastEvent.type === 'street') table.lookAt({ x: 0, z: BOARD_Z });

      // Chips.
      const a = s.lastActed, c = s.lastCollect, act = !now && acted >= 0 && a && a.seq !== acted ? a : null, sweep = !now && collected >= 0 && c && c.seq !== collected ? c : null;
      acted = a ? a.seq : 0; collected = c ? c.seq : 0;
      const pot = r ? r.pots.reduce((n, p, i) => n + (paid[i] ? 0 : p.amount), 0) : s.potTotal;
      let land = 0;
      if (act && table.seats.has(act.playerId)) {
        const who = table.critters.get(act.playerId);
        if (CHIPS[act.type]) { land = 0.5; who.reach = 1; table.toss(act.amount || s.bigBlind, stackAt(act.playerId), betAt(act.playerId), { dur: 0.42, max: 8 }); }
        if (act.type === 'check') { who.reach = 1; table.ringAt(table.spot(act.playerId, 0, 0.5), 0xffffff, { to: 1.2, from: 0.2, dur: 0.4, alpha: 0.4 }); }
        if (act.type === 'allin') { table.feelAll('gasp', 1.6, { but: act.playerId, hop: true }); table.hop(act.playerId); table.after(0.5, () => { const at = betAt(act.playerId); table.ringAt(at, 0xff5a4d, { to: 4 }); table.jolt(0.25); table.burst(at, [0xffcf4a, 0xff7a5c], 40, { v: 2, up: 3 }); }, 'allin'); }
      }
      if (sweep) {
        const was = Object.assign({}, bets); Object.keys(sweep.bets).forEach((id) => { if (table.seats.has(id)) was[id] = sweep.bets[id]; });
        Object.keys(was).forEach((id) => { if (table.seats.has(id) && was[id]) { if (act && act.playerId === id && land) table.after(land, () => setBet(id, was[id]), 'bet' + id); else setBet(id, was[id]); } });
        potHeld = true;
        table.after(land + 0.25, () => { Object.keys(was).forEach((id) => { if (table.seats.has(id) && was[id]) { setBet(id, 0); table.toss(was[id], betAt(id), POT, { dur: 0.5, arc: 0.4, max: 8 }); } }); }, 'sweep');
        table.after(land + 0.95, () => { potHeld = false; setPot(potGoal); }, 'pot');
        list.forEach((q) => { if (q.bet) table.after(land + 1.1, () => setBet(q.playerId, q.bet), 'bet' + q.playerId); });
      } else if (!potHeld) list.forEach((q) => { if (land && act.playerId === q.playerId) table.after(land, () => setBet(q.playerId, q.bet), 'bet' + q.playerId); else if ((bets[q.playerId] || 0) !== q.bet) setBet(q.playerId, q.bet); });
      potGoal = pot; if (!potHeld) setPot(pot);
      list.forEach((q) => table.pile('stack' + q.playerId, q.stack || null, stackAt(q.playerId), { high: 8, row: stackRow(q.playerId), size: 0.85 * size() }));
      if (s.buttonId && table.seats.has(s.buttonId)) moveButton(s.buttonId, now);

      if (r) {
        table.setTurn(null);
        const wait = (at) => Math.max(0, (at - s.serverNow) / 1000), order = r.pots.map((p, i) => i).reverse(), split = r.awardFrom && r.awardMs && r.pots.length > 1;
        order.forEach((i, k) => { if (!paid[i]) { const t = split ? wait(r.awardFrom + k * r.awardMs) : (r.type === 'showdown' ? 0.9 : 0.2) + (sweep ? land + 1 : 0); if (now && !split) pay(r, i, true); else table.after(t, () => { potHeld = false; pay(r, i); }, 'pay' + i); } });
        (r.busted || []).forEach((b) => { if (table.critters.has(b.playerId)) table.after(r.knockoutAt ? wait(r.knockoutAt) : 1, () => table.leave(b.playerId), 'ko' + b.playerId); });
      } else table.setTurn(s.turnPlayerId);
    }
    let potGoal = 0;
    function dealOut(list) {
      const inn = list.filter((q) => q.hasCards);
      const go = [];
      for (let i = 0; i < 2; i++) inn.forEach((q, k) => {
        const c = table.card(null, { x: 0, z: -0.4, y: 0.4, yaw: 0.3, s: 0.8 }); (holes[q.playerId] = holes[q.playerId] || [])[i] = c;
        go.push(() => { if ((holes[q.playerId] || [])[i] === c) table.move(c, holeAt(q.playerId, i), 0.42, { arc: 0.7, delay: 0.15 + (i * inn.length + k) * Math.min(0.09, 1.2 / (2 * inn.length)), ease: 'out' }); });
      });
      T.onScreen(() => go.forEach((f) => f()));
    }
    return { state, emote: (id) => id };
  };
})();
