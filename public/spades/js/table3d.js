/* Spades — what the 3D table shows (see /shared/3d/table3d.js). Follows the same
 * snapshots as host.js; if the page can't do 3D none of this runs. */
(function () {
  'use strict';
  const T = window.Table3D;
  if (!T) return;
  const ORDER = ['N', 'E', 'S', 'W'], KIND = { N: 'bear', E: 'cat', S: 'fox', W: 'bunny' };

  window.SpadesTable3D = function (table, env) {
    const tricks = new T.Tricks(table, { played, taken });
    let hand = 0, broken = false, breaker = null, seatOf = {}, busted = false, bids = {};
    table.warm('23456789'.split('').concat('10', 'J', 'Q', 'K', 'A').flatMap((r) => ['C', 'D', 'H', 'S'].map((s) => r + s)));

    function fresh() { tricks.clear(); breaker = null; busted = false; bids = {}; }
    function seat(s) {
      s.seats.forEach((q) => { seatOf[q.playerId] = q.seat; });
      if (table.setSeats(ORDER.map((id) => ({ id, side: id, color: env.css(id === 'N' || id === 'S' ? '--team-red' : '--team-blue'), kind: KIND[id] })))) { fresh(); hand = 0; }
      s.seats.forEach((q) => { table.critters.get(q.seat).away = !q.isBot && q.connected === false; });
    }
    function played(id, card, code) { if (breaker === code) { breaker = null; table.breakGlass('S', T.PLAYED[id]); } }
    function taken(id, codes, now) {
      if (now) return;
      table.critters.get(id).look = null;
      table.feel(id, busted ? 'sad' : 'happy', busted ? 3 : 1.4, { cry: busted, hop: !busted });
      busted = false;
    }

    function state(kind, s, now) {
      if (kind === 'away' || kind === 'reset') { fresh(); hand = 0; return; }
      if (kind === 'final') {
        const win = [].concat(...s.standings.filter((q) => q.team === s.winnerTeam).map((q) => q.players.map((p) => p.seat)));
        table.setTurn(null); table.critters.forEach((c, id) => { const won = win.includes(id); table.feel(id, won ? 'happy' : 'sad', 600, { party: won }); if (won && !now) table.confetti(table.seats.get(id), 70); });
        return;
      }
      seat(s);
      if (s.handNumber !== hand) {
        const first = hand === 0;
        fresh(); hand = s.handNumber; broken = !!s.spadesBroken;
        if (kind === 'deal' && !now) { tricks.deal({ N: 13, E: 13, S: 13, W: 13 }); return; }
        now = now || first;
      }
      if (kind === 'deal') return;
      if (kind === 'bid') {
        s.seats.forEach((q) => { tricks.count(q.seat, q.cardsLeft); if (q.bid !== null && !bids[q.seat]) { bids[q.seat] = true; if (!now) { const c = table.critters.get(q.seat); c.reach = 1; table.hop(q.seat); if (q.nil) table.burst(Object.assign({ y: 0.6 }, table.spot(q.seat, 0, 0.6)), [0xffd45e, 0xfff3b0], 40, { v: 1.4, up: 4 }); } } });
        table.setTurn(seatOf[s.bidTurnPlayerId]);
        return;
      }
      if (kind === 'handEnd') {
        table.setTurn(null);
        s.seats.forEach((q) => { const t = s.teams && s.teams[q.team], made = q.nil ? q.tricks === 0 : !!t && t.tricks >= t.bid; table.feel(q.seat, made ? 'happy' : 'sad', 20, { party: made }); });
        return;
      }
      if (s.spadesBroken && !broken) { const c = (s.trick || []).find((t) => t.card.slice(-1) === 'S'); broken = true; if (c && !now) breaker = c.card; }
      const end = kind === 'trickEnd' && s.result;
      busted = !!(end && s.result.bustedNil);
      tricks.sync(s, { now, wait: end ? Math.max(0, (s.showMs || 0) - 950) / 1000 : 0, winner: end ? s.result.winnerId : null });
      table.setTurn(end ? null : seatOf[s.turnPlayerId]);
    }
    return { state, emote: (id) => seatOf[id] };
  };
})();
