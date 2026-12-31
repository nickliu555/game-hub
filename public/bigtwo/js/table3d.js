/* Big Two — what the 3D table shows (see /shared/3d/table3d.js). Follows the same
 * snapshots as host.js; if the page can't do 3D none of this runs. */
(function () {
  'use strict';
  const T = window.Table3D;
  if (!T) return;
  const KIND = { N: 'bear', E: 'cat', S: 'fox', W: 'bunny' };

  window.BigTwoTable3D = function (table, env) {
    const hold = new T.Tricks(table);   // for the hands
    let hand = 0, seatOf = {}, top = [], topKey = '', seq = -1, out = {}, swept = '';
    table.warm('23456789'.split('').concat('10', 'J', 'Q', 'K', 'A').flatMap((r) => ['C', 'D', 'H', 'S'].map((s) => r + s)).concat('BJ', 'RJ'));

    function fresh() { hold.clear(); top = []; topKey = ''; out = {}; swept = ''; }
    function seat(s) {
      s.seats.forEach((q) => { seatOf[q.playerId] = q.seat; });
      if (table.setSeats(s.seats.map((q) => ({ id: q.seat, side: q.seat, color: env.css('--seat-' + q.seat.toLowerCase()), kind: KIND[q.seat] })))) { fresh(); hand = 0; }
      s.seats.forEach((q) => { table.critters.get(q.seat).away = !q.isBot && q.connected === false; });
    }

    /** What's been beaten disappears under the play that beat it. */
    function bury(now) {
      top.forEach((c) => { if (now) table.drop(c); else table.move(c, { x: 0, z: 0.1, y: 0.01, s: 0.4 }, 0.25, { delay: 0.3 }).then(() => table.drop(c)); });
      top = [];
    }
    function lay(id, codes, now, bomb) {
      bury(now);
      const n = codes.length, size = n > 8 ? 1.3 : 1.56, gap = n > 1 ? Math.min(size * 1.05, (7.1 - size) / (n - 1)) : 0;
      top = codes.map((code, i) => {
        const c = hold.draw(id, code), pose = { x: (i - (n - 1) / 2) * gap, z: 0.1, y: 0.08 + i * 0.013, yaw: T.wobble(code) * 0.03, tilt: 0, flip: 0, s: size };
        if (now) { table.cancel(c); table.put(c, pose); } else table.move(c, pose, bomb ? 0.8 : 0.45, bomb ? { arc: 3, slam: true } : { arc: 1.2, delay: i * 0.035 });
        return c;
      });
      if (now) return;
      const who = table.critters.get(id), at = { x: 0, z: 0.1 }; who.reach = 1; table.lookAt(at);
      if (bomb) table.after(0.8, () => {
        table.jolt(bomb === 'rocket' ? 0.7 : 0.5); table.ringAt(at, 0xff7a2e, { to: 9 }); table.ringAt(at, 0xffd45e, { to: 6, delay: 0.12 }); table.darken(0.35);
        table.burst(at, [0xff5a1f, 0xffb02e, 0xfff0a8], bomb === 'rocket' ? 140 : 90, { v: 4, up: 4, s: 0.1 });
        table.feelAll('gasp', 1.6, { but: id, hop: true }); table.feel(id, 'happy', 2, { hop: true });
      }, 'bomb');
    }
    /** The round goes to whoever nobody could beat, and out of the game. */
    function sweep(id) {
      const cards = top, p = table.spot(id, 0, -0.3), yaw = table.seats.get(id).yaw; top = []; topKey = '';
      cards.forEach((c, i) => table.move(c, { x: 0, z: 0, y: 0.05 + i * 0.01, s: 0.95, yaw, flip: T.DOWN }, 0.22, { ease: 'out' }).then(() => table.move(c, { x: p.x, z: p.z, y: 0.1, s: 0.3 }, 0.34, { arc: 1, delay: i * 0.012 })).then(() => table.drop(c)));
      table.critters.get(id).look = null; table.feel(id, 'happy', 1.3, { hop: true });
    }

    function state(kind, s, now) {
      if (kind === 'away' || kind === 'reset') { fresh(); hand = 0; seq = -1; return; }
      if (kind === 'final') {
        const win = s.standings.filter((q) => s.winnerIds.includes(q.playerId)).map((q) => q.seat);
        table.setTurn(null); table.critters.forEach((c, id) => { const won = win.includes(id); table.feel(id, won ? 'happy' : 'sad', 600, { party: won }); if (won && !now) table.confetti(table.seats.get(id), 90); });
        return;
      }
      seat(s);
      if (s.handNumber !== hand) {
        const first = hand === 0; fresh(); hand = s.handNumber; seq = -1;
        if (kind === 'deal' && !now) { const n = {}; s.seats.forEach((q) => { n[q.seat] = q.cardsLeft; }); hold.deal(n); return; }
        now = now || first;
      }
      if (kind === 'deal') return;
      if (kind === 'handEnd') { table.setTurn(null); const best = Math.min(...s.seats.map((q) => q.place || 9)); s.seats.forEach((q) => table.feel(q.seat, q.place === best ? 'happy' : 'sad', 20, { party: q.place === best, cry: !!q.cardsLeft })); return; }

      const end = kind === 'trickEnd' ? s.result : null, cards = end ? end.cards || [] : s.top ? s.top.cards : [], key = cards.join(','), by = end ? end.winnerId : s.top && s.top.playerId, move = s.lastMove;
      if (key !== topKey) {
        if (cards.length) { lay(seatOf[by], cards, now, move && move.kind === 'play' && move.bomb ? (move.rocket ? 'rocket' : 'bomb') : null); topKey = key; }
        else { top.forEach((c) => table.drop(c)); top = []; topKey = ''; }   // a round we didn't see end
      }
      s.seats.forEach((q) => { hold.count(q.seat, q.cardsLeft, now ? 0 : 0.35); hold.fan(q.seat, now ? 0 : 0.35); });
      if (!now && seq >= 0 && s.playSeq > seq && move && move.kind === 'pass') table.nope(seatOf[move.playerId]);
      seq = s.playSeq;
      s.seats.forEach((q) => { if (q.place && !out[q.seat]) { out[q.seat] = true; if (!now) table.after(0.6, () => {
        // The last player is given their place while still holding cards: nothing to celebrate.
        if (q.cardsLeft) { table.feel(q.seat, 'sad', 20, { cry: true }); return; }
        table.feel(q.seat, 'happy', 3, { party: true }); table.burst(Object.assign({ y: 1 }, table.spot(q.seat, 0, -0.6)), [0xffcf4a, 0xfff3b0], 70, { v: 1.6, up: 5, s: 0.09 }); }, 'out' + q.seat); } });
      const round = s.handNumber + ':' + s.trickNumber;
      if (end && !end.handOver && swept !== round) { swept = round; table.after(now ? 0.2 : 1.4, () => { if (top.length) sweep(seatOf[end.winnerId]); }, 'sweep'); }
      table.setTurn(end ? null : seatOf[s.turnPlayerId]);
    }
    return { state, emote: (id) => seatOf[id] };
  };
})();
