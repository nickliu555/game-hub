/* Hearts — what the 3D table shows (see /shared/3d/table3d.js). Follows the same
 * snapshots as host.js; if the page can't do 3D none of this runs. */
(function () {
  'use strict';
  const T = window.Table3D;
  if (!T) return;
  const ORDER = ['N', 'E', 'S', 'W'], KIND = { N: 'bear', E: 'cat', S: 'fox', W: 'bunny' }, STEP = { left: 1, right: 3, across: 2, hold: 0 };
  const suitOf = (code) => code === 'QS' ? 'S' : code === 'JD' ? 'D' : code.slice(-1) === 'H' ? 'H' : null;

  window.HeartsTable3D = function (table, env) {
    const tricks = new T.Tricks(table, { played, taken });
    let hand = 0, broken = false, breaker = null, seatOf = {}, out = {}, gems = {}, arrows = [];
    table.warm('23456789'.split('').concat('10', 'J', 'Q', 'K', 'A').flatMap((r) => ['C', 'D', 'H', 'S'].map((s) => r + s)));

    function fresh() { tricks.clear(); out = {}; arrows = []; gems = {}; ORDER.forEach((id) => { gems[id] = { hearts: new Set() }; }); breaker = null; }
    function seat(s) {
      s.seats.forEach((q) => { seatOf[q.playerId] = q.seat; });
      if (table.setSeats(ORDER.map((id) => ({ id, side: id, color: env.css('--seat-' + id.toLowerCase()), kind: KIND[id] })))) { fresh(); hand = 0; }
      s.seats.forEach((q) => { table.critters.get(q.seat).away = !q.isBot && q.connected === false; });
    }

    // ---- What each player has taken: one heart with a count, the spade and the diamond ----
    const SIZE = { H: 0.95, S: 0.85, D: 0.8 }, SIDE = { N: 1, E: 1, S: 1, W: -1 };   // on the rim by their paws, on the side away from the seat label
    function gemSpot(id, suit) {
      const mine = gems[id], q = table.seats.get(id), flat = id === 'N' || id === 'S', many = mine.hearts.size > 1;
      let along = flat ? (id === 'N' && many ? 1.82 : 1.32) : 1.25;   // N's row runs leftward, so the count goes between heart and paw
      for (const k of ['H', 'S', 'D']) { if (k === suit) break; if (mine[k]) along += !flat ? 0.7 : k === 'H' && id === 'S' && many ? 1.05 : 0.55; }
      along *= SIDE[id];
      return { x: q.ex - q.fx * 0.28 + q.rx * along, y: 0.42, z: q.ez - q.fz * 0.28 + q.rz * along };
    }
    const labelSpot = (p) => ({ x: p.x + 0.44, y: 0.5, z: p.z + 0.04 });
    /** Close the gaps, so whatever they hold always starts right beside them. */
    function tidy(id, now) {
      const mine = gems[id], n = mine.hearts.size;
      if (n > 1 && mine.H) { if (mine.label) table.relabel(mine.label, '\u00d7' + n); else mine.label = table.label('\u00d7' + n, labelSpot(gemSpot(id, 'H')), '#ff9db0', 0.5); }
      ['H', 'S', 'D'].forEach((k) => {
        const g = mine[k]; if (!g || g.userData.flying) return;
        const p = gemSpot(id, k), a = g.position.clone();
        if (now) g.position.set(p.x, p.y, p.z); else table.tween(0.3, (u) => g.position.set(a.x + (p.x - a.x) * u, a.y + (p.y - a.y) * u, a.z + (p.z - a.z) * u), { key: g });
      });
    }
    function addGem(id, code, from, delay) {
      const mine = gems[id], suit = suitOf(code);
      if (suit === 'H' ? mine.hearts.has(code) : mine[suit]) return;
      const big = SIZE[suit], first = !mine[suit], g = first || from ? table.gem(suit, from || gemSpot(id, suit)) : null;
      if (suit === 'H') mine.hearts.add(code);
      if (first) mine[suit] = g;
      if (!from) { if (g) { g.scale.setScalar(big); g.rotation.set(-0.95, 0, 0); } tidy(id, true); return; }
      g.userData.flying = true;
      table.tween(0.75, (k, raw) => { const to = gemSpot(id, suit); g.position.set(from.x + (to.x - from.x) * k, 0.6 + (to.y - 0.6) * k + 5.2 * raw * (1 - raw), from.z + (to.z - from.z) * k); g.scale.setScalar(big * Math.min(1, raw * 4)); g.rotation.set(-0.95, (1 - k) * 9, 0); }, { delay, key: g }).then(() => {
        if (gems[id] !== mine) return;
        g.userData.flying = false;
        // Later hearts join the one already there, which swells as they land.
        if (!first) table.unprop(g);
        tidy(id);
        if (suit === 'H' && !mine.H.userData.flying) { const h = mine.H; table.tween(0.3, (k, raw) => h.scale.setScalar(big * (1 + 0.35 * Math.sin(raw * Math.PI))), { key: 'swell' + id }); }
      });
    }
    /** Everything taken so far, leaving out the trick still lying on the table. */
    function stockGems(s) { const live = (s.trick || []).map((t) => t.card); s.seats.forEach((q) => (q.pointCards || []).forEach((c) => { if (!live.includes(c)) addGem(q.seat, c); })); }

    // ---- Set-pieces ----
    function played(id, card, code) {
      const at = T.PLAYED[id];
      if (code === 'QS') {
        table.jolt(0.42); table.ringAt(at, 0x8b5cf6); table.darken(0.9);
        table.burst(at, [0x8b5cf6, 0x3b2a6b, 0x8b5cf6], 46, { v: 3.4, up: 2.2 });
        table.feelAll('gasp', 1.6, { but: id }); table.critters.forEach((c, k) => { if (k !== id) table.hop(k); });
        tricks.trick.forEach((q) => { if (q.card !== card) table.move(q.card, { y: q.card.userData.p.y }, 0.4, { arc: 0.4 }); });
      } else if (code === 'JD') {
        table.move(card, { yaw: card.userData.p.yaw + Math.PI * 2 }, 0.9, { arc: 1.1, spin: true }).then(() => { card.userData.p.yaw -= Math.PI * 2; });
        table.burst(Object.assign({ y: 0.5 }, at), [0xffcf4a, 0xffcf4a, 0xfff3b0], 80, { v: 1.5, up: 5, s: 0.09, spread: 0.5 });
        table.feelAll('happy', 1.5, { hop: true });
      }
      if (breaker === code) { breaker = null; table.breakGlass('H', at); }
    }
    function taken(id, codes, now) {
      const mine = codes.filter(suitOf), queen = mine.includes('QS'), bad = mine.some((c) => c !== 'JD');
      mine.forEach((c, i) => addGem(id, c, now ? null : { x: 0, z: 0 }, 0.3 + i * 0.09));
      if (now) return;
      table.critters.get(id).look = null;
      table.feel(id, bad ? 'sad' : 'happy', queen ? 3.4 : 1.4, { cry: queen, hop: !bad });
      if (queen) table.critters.forEach((c, k) => { if (k !== id) { table.feel(k, 'happy', 2, { hop: true }); c.look = table.seats.get(id); } });
    }

    // ---- Passing ----
    const next = (id, step) => ORDER[(ORDER.indexOf(id) + step) % 4];
    const LANE = { N: 2.55, S: 2.55, E: 1.2, W: 1.2 };   // passing across
    /** Where three cards lie on their way out of (or into) a hand. Across, everyone keeps to their own lane so the middle stays free. */
    function packet(id, i, step, lane) { const s = table.seats.get(id), side = step === 2 ? LANE[id] * (lane || 1) : 0, p = table.spot(id, side + (i - 1) * 0.62, 1.42); return { x: p.x, z: p.z, yaw: s.yaw - (i - 1) * 0.12, tilt: 0 }; }
    function pointTheWay(step) {
      if (arrows.length || !step) return;
      arrows = ORDER.map((id) => {
        const to = next(id, step), color = table.seats.get(id).color;
        if (step === 2) { const a = table.spot(id, LANE[id], 2.2), b = table.spot(to, -LANE[id], 1.05); return table.arrow(a, b, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, color); }
        const turn = step === 1 ? -1 : 1, ns = id === 'N' || id === 'S', a = table.spot(id, turn * 1.35, ns ? 1.05 : 1.35), b = table.spot(to, -turn * (ns ? 1.3 : 1.6), ns ? 1.35 : 1.05), n = ns ? [a, b] : [b, a];
        return table.arrow(a, b, { x: n[1].x, z: n[0].z }, color);
      });
    }
    function dropArrows() { arrows.forEach((a) => table.unprop(a)); arrows = []; }
    function pushOut(id, step, now) {
      const h = tricks.hands[id], cards = h.splice(Math.max(0, Math.floor(h.length / 2) - 1), 3);
      out[id] = cards;
      cards.forEach((c, i) => { const pose = Object.assign(packet(id, i, step), { y: 0.05 + i * 0.012 }); if (now) { table.cancel(c); table.put(c, pose); } else table.move(c, pose, 0.45, { arc: 0.5, delay: i * 0.05 }); });
      tricks.fan(id, now ? 0 : 0.35);
      const c = table.critters.get(id); if (!now) c.reach = 1;
      if (step) c.look = table.seats.get(next(id, step));
    }
    /** Everyone's cards travel at once, `wait` seconds from now, then join the new hand. */
    function handOver(step, wait) {
      const packets = out; out = {};
      ORDER.forEach((id) => {
        const to = next(id, step);
        table.after(wait, () => {
          table.critters.get(id).reach = 1;
          // The same way the arrows point: round the corner, or straight down the lane.
          const ns = id === 'N' || id === 'S', p = packet(id, 1, step), q = packet(to, 1, step), via = step === 2 ? null : { x: (ns ? q : p).x, z: (ns ? p : q).z };
          packets[id].forEach((c, i) => table.move(c, packet(to, i, step, -1), 1.05, { arc: step === 2 && !ns ? 0.4 : 0.8, delay: i * 0.05, via }));
        }, 'send' + id);
        table.after(wait + 1.2, () => { table.critters.get(to).look = { x: 0, z: 0 }; }, 'got' + to);
        table.after(wait + 2, () => { tricks.hands[to] = tricks.hands[to].concat(packets[id]); tricks.fan(to, 0.4); }, 'merge' + to);
      });
      table.after(wait + 1.15, dropArrows, 'arrows');
    }

    function state(kind, s, now) {
      if (kind === 'away' || kind === 'lobby' || kind === 'reset') { fresh(); hand = 0; return; }
      if (kind === 'final') {
        const win = s.standings.filter((q) => s.winnerIds.includes(q.playerId)).map((q) => q.seat);
        table.setTurn(null); table.critters.forEach((c, id) => { const won = win.includes(id); table.feel(id, won ? 'happy' : 'sad', 600, { party: won }); if (won && !now) table.confetti(table.seats.get(id), 90); });
        return;
      }
      seat(s);
      if (s.handNumber !== hand) {
        // A new hand, or a page that's just joined one.
        const first = hand === 0;
        fresh(); hand = s.handNumber; broken = !!s.heartsBroken;
        if (kind === 'deal' && !now) { tricks.deal({ N: 13, E: 13, S: 13, W: 13 }); return; }
        now = now || first;
      }
      if (kind === 'deal') return;
      if (kind === 'pass') {
        s.seats.forEach((q) => { if (!out[q.seat]) tricks.count(q.seat, 13); if (q.hasPassed && !out[q.seat]) pushOut(q.seat, STEP[s.passDirection], now); });
        table.setTurn(null); pointTheWay(STEP[s.passDirection]);
        return;
      }
      if (kind === 'exchange') {
        const step = STEP[s.passDirection];
        if (!step || out.done) return;
        if (now) { dropArrows(); ORDER.forEach((id) => { (out[id] || []).forEach((c) => table.drop(c)); tricks.count(id, 13); }); out = { done: true }; return; }
        // The last player's choice arrives together with the exchange: let them set their cards down first.
        const late = ORDER.filter((id) => !out[id]);
        pointTheWay(step); late.forEach((id) => { tricks.count(id, 13); pushOut(id, step); });
        handOver(step, late.length ? 0.95 : 0.2); out.done = true;
        return;
      }
      if (kind === 'handEnd') {
        const low = Math.min(...s.seats.map((q) => q.handPoints)); table.setTurn(null);
        s.seats.forEach((q) => { const good = s.moonShooterId ? q.playerId === s.moonShooterId : q.handPoints === low; table.feel(q.seat, good ? 'happy' : 'sad', 20, { party: good }); });
        if (s.moonShooterId && !now) table.confetti(table.seats.get(seatOf[s.moonShooterId]), 120);
        return;
      }
      // table / trickEnd
      dropArrows();
      ORDER.forEach((id) => { if (Array.isArray(out[id])) out[id].forEach((c) => table.drop(c)); }); out = {};
      if (s.heartsBroken && !broken) { const h = (s.trick || []).find((t) => t.card.slice(-1) === 'H'); broken = true; if (h && !now) breaker = h.card; }
      const end = kind === 'trickEnd' && s.result;
      tricks.sync(s, { now, wait: end ? Math.max(0, (s.showMs || 0) - 950) / 1000 : 0, winner: end ? s.result.winnerId : null, big: (code) => code === 'QS' });
      stockGems(s);
      table.setTurn(end ? null : seatOf[s.turnPlayerId]);
    }
    return { state, emote: (id) => seatOf[id] };
  };
})();
