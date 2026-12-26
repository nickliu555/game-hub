'use strict';

// Headless tests for Big Two: the shared combination rules, then
// thousands of seeded CPU-only hands driven straight through the engine (no
// server, no timers). Asserts every bot move is accepted, every hand finishes,
// the deck is conserved, and scores reconcile.
//
//   node scripts/test-bigtwo-bot.js   (or: npm run test:bigtwo)

const assert = require('assert');
const rules = require('../public/bigtwo/js/rules');
const { Game, PHASES, PLACE_POINTS } = require('../server/bigtwo/game');
const bot = require('../server/bigtwo/bot');

// Self-play drives moves back to back, so the 1.5 s board lock is switched off
// here — except in the test that checks the lock itself.
const lockRemaining = Game.prototype.lockRemaining;
Game.prototype.lockRemaining = function () { return 0; };

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failures.push({ name, err: e }); }
}

const C = (s) => s.split(' ');
const kind = (s) => { const c = rules.classify(C(s)); return c && c.type; };

// ─────────────── Rules ───────────────

test('classifies every shape', () => {
  assert.strictEqual(kind('7H'), 'single');
  assert.strictEqual(kind('BJ'), 'single');
  assert.strictEqual(kind('7H 7S'), 'pair');
  assert.strictEqual(kind('BJ RJ'), 'rocket');
  assert.strictEqual(kind('7H 7S 7D'), 'triple');
  assert.strictEqual(kind('7H 7S 7D 3C'), 'triple1');
  assert.strictEqual(kind('7H 7S 7D 3C 3D'), 'triple2');
  assert.strictEqual(kind('7H 7S 7D 7C'), 'bomb');
  assert.strictEqual(kind('3H 4S 5D 6C 7C'), 'straight');
  assert.strictEqual(kind('10H JS QD KC AC'), 'straight');
  assert.strictEqual(kind('5H 5S 6D 6C 7C 7D'), 'pairs');
});

test('rejects non-combinations', () => {
  assert.strictEqual(kind('7H 8S'), null);
  assert.strictEqual(kind('3H 4S 5D 6C'), null, 'straight needs 5');
  assert.strictEqual(kind('JH QS KD AC 2C'), null, 'no 2 in a straight');
  assert.strictEqual(kind('QS KD AC 2C BJ'), null);
  assert.strictEqual(kind('5H 5S 6D 6C'), null, 'pairs run needs 3 pairs');
  assert.strictEqual(kind('KH KS AD AC 2C 2D'), null, 'no 2 in a pairs run');
  assert.strictEqual(kind('7H 7S 7D BJ RJ'), null, 'jokers are not a pair');
  assert.strictEqual(kind('7H 7S 8D 8C 9C'), null);
  assert.strictEqual(kind('5H 5S 6D 6C 8C 8D'), null, 'pairs must be consecutive');
});

test('beating: same type and length, higher', () => {
  const b = (a, t) => rules.beats(rules.classify(C(a)), rules.classify(C(t)));
  assert.ok(b('8H', '7S'));
  assert.ok(!b('7H', '7S'), 'equal rank does not beat');
  assert.ok(b('2H', 'AS'));
  assert.ok(b('BJ', '2S'));
  assert.ok(b('RJ', 'BJ'));
  assert.ok(!b('8H 8S', '7S'), 'wrong shape');
  assert.ok(b('4H 5S 6D 7C 8C', '3H 4S 5D 6C 7C'));
  assert.ok(!b('4H 5S 6D 7C 8C 9H', '3H 4S 5D 6C 7C'), 'wrong length');
  assert.ok(b('8H 8S 8D 3C', '7H 7S 7D AC'), 'kicker never counts');
  assert.ok(!b('8H 8S 8D 3C', '7H 7S 7D AC AD'), 'triple+1 vs triple+pair');
  assert.ok(b('8H 8S 8D 3C 3D', '7H 7S 7D AC AD'));
});

test('bombs and the rocket', () => {
  const b = (a, t) => rules.beats(rules.classify(C(a)), rules.classify(C(t)));
  assert.ok(b('3H 3S 3D 3C', '2H 2S 2D'));
  assert.ok(b('3H 3S 3D 3C', '10H JS QD KC AC'));
  assert.ok(b('4H 4S 4D 4C', '3H 3S 3D 3C'));
  assert.ok(!b('3H 3S 3D 3C', '4H 4S 4D 4C'));
  assert.ok(!b('2H', '3H 3S 3D 3C'));
  assert.ok(b('BJ RJ', '2H 2S 2D 2C'));
  assert.ok(!b('2H 2S 2D 2C', 'BJ RJ'));
});

test('describe reads naturally', () => {
  const d = (s) => rules.describe(rules.classify(C(s)));
  assert.strictEqual(d('7H 7S'), 'Pair of 7s');
  assert.strictEqual(d('3H 4S 5D 6C 7C'), 'Straight 3–7');
  assert.strictEqual(d('10H JS QD KC AC'), 'Straight 10–A');
  assert.strictEqual(d('JH JS QD QC KC KD'), 'Pairs J–K');
  assert.strictEqual(d('AH AS AD 3C'), 'Triple Aces + 1');
  assert.strictEqual(d('7H 7S 7D 3C 3D'), 'Triple 7s + pair');
  assert.strictEqual(d('2H 2S'), 'Pair of 2s');
  assert.strictEqual(d('BJ RJ'), 'Joker bomb');
});

// ─────────────── Bot candidates ───────────────

test('every bot candidate is a real combination from its own hand', () => {
  const g = new Game(7);
  for (let i = 0; i < 4; i++) g.addBot();
  g.start(); g._clearTimers();
  for (const p of g.seatOrder()) {
    for (const cand of bot.candidates(p.hand)) {
      assert.ok(rules.classify(cand.cards));
      for (const c of cand.cards) assert.ok(p.hand.indexOf(c) >= 0);
      assert.strictEqual(new Set(cand.cards).size, cand.cards.length);
    }
  }
});

// ─────────────── Self-play ───────────────

/** Drive a whole game with CPUs only, stepping the phase timers by hand. */
function selfPlay(seed, count, opts) {
  const g = new Game(seed);
  for (let i = 0; i < count; i++) g.addBot();
  g.setHandsToPlay(opts && opts.hands || 3);
  g.start();
  let moves = 0;
  let hands = 0;
  while (g.phase !== PHASES.FINAL) {
    g._clearTimers();
    if (g.phase === PHASES.DEAL) {
      const total = g.seatOrder().reduce((n, p) => n + p.hand.length, 0);
      assert.strictEqual(total, 54, 'deck conserved after the deal');
      g._startPlay();
    } else if (g.phase === PHASES.PLAY) {
      const cur = g.currentPlayer();
      assert.ok(cur.hand.length > 0, 'turn never lands on a finished player');
      const cards = bot.choosePlay(g.botView(cur.id));
      const res = cards ? g.playCards({ playerId: cur.id, cards }) : g.passTurn({ playerId: cur.id });
      assert.ok(res.ok, 'bot move rejected: ' + (res.reason || '') + ' ' + JSON.stringify(cards));
      moves++;
      assert.ok(moves < 5000, 'hand never finished');
    } else if (g.phase === PHASES.TRICK_END) {
      const handOver = g.lastTrick.handOver;
      if (handOver) g._enterHandEnd();
      else {
        const order = g.seatOrder();
        const wi = order.findIndex((q) => q.id === g.lastTrick.winnerId);
        g._enterTrick(order[wi].hand.length > 0 ? wi : g._nextActiveIndex(wi));
      }
    } else if (g.phase === PHASES.HAND_END) {
      hands++;
      const rows = g.lastHand.rows;
      const places = rows.map((r) => r.place).sort();
      assert.deepStrictEqual(places, rows.map((_, i) => i + 1), 'every place handed out once');
      const pts = rows.reduce((n, r) => n + r.delta, 0);
      assert.strictEqual(pts, PLACE_POINTS[count].reduce((a, b) => a + b, 0));
      assert.strictEqual(rows.filter((r) => r.cardsLeft > 0).length, 1, 'exactly one player left holding cards');
      g.nextHand();
    }
  }
  const totals = g.seatOrder().map((p) => p.total);
  const best = Math.max.apply(null, totals);
  for (const id of g.winnerIds) assert.strictEqual(g.players.get(id).total, best);
  return { hands, moves };
}

test('3-player self-play completes', () => {
  for (let s = 1; s <= 400; s++) selfPlay(s, 3, { hands: 3 });
});
test('4-player self-play completes', () => {
  for (let s = 1; s <= 400; s++) selfPlay(1000 + s, 4, { hands: 3 });
});
test('last place in the previous round leads the next one', () => {
  const g = new Game(61);
  for (let i = 0; i < 3; i++) g.addBot();
  g.start(); g._clearTimers();
  g.prevLoserId = g.seatOrder()[2].id;
  g.handIndex = 1;
  g._enterDeal(); g._clearTimers(); g._startPlay();
  assert.strictEqual(g.currentPlayer().id, g.prevLoserId);
});
test('a finished round records its last place as the next leader', () => {
  const g = new Game(62);
  for (let i = 0; i < 3; i++) g.addBot();
  g.start(); g._clearTimers();
  const order = g.seatOrder();
  g.finishOrder = [order[1].id, order[0].id, order[2].id];
  order.forEach((p, i) => { p.place = g.finishOrder.indexOf(p.id) + 1; });
  g._enterHandEnd(); g._clearTimers();
  assert.strictEqual(g.prevLoserId, order[2].id);
});
test('names are capped at 12 characters', () => {
  const g = new Game(71);
  const r = g.addPlayer({ playerId: 'x', name: 'Abcdefghijklmnopqrst', socketId: 's' });
  assert.strictEqual(r.player.name, 'Abcdefghijkl');
});

// ─────────────── Engine specifics ───────────────

function freshGame(count, seed) {
  const g = new Game(seed || 3);
  for (let i = 0; i < count; i++) g.addBot();
  g.start(); g._clearTimers(); g._startPlay();
  return g;
}

test('round 1 is led by a random player, who can lead anything', () => {
  const leaders = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const g = freshGame(4, seed);
    const cur = g.currentPlayer();
    leaders.add(g.seatOrder().indexOf(cur));
    if (seed === 1) {
      assert.strictEqual(g.passTurn({ playerId: cur.id }).reason, 'must-lead');
      const high = cur.hand[cur.hand.length - 1];
      assert.ok(g.playCards({ playerId: cur.id, cards: [high] }).ok, 'any card may lead');
    }
  }
  assert.strictEqual(leaders.size, 4, 'every seat leads round 1 sometimes');
});

test('deal sizes: 18 each for 3, 14/14/13/13 for 4', () => {
  assert.deepStrictEqual(freshGame(3).seatOrder().map((p) => p.hand.length), [18, 18, 18]);
  assert.deepStrictEqual(freshGame(4).seatOrder().map((p) => p.hand.length).sort(), [13, 13, 14, 14]);
});

test('a play that cannot beat the table is rejected, and out of turn too', () => {
  const g = freshGame(4, 21);
  const lead = g.currentPlayer();
  assert.ok(g.playCards({ playerId: lead.id, cards: [lead.hand[0]] }).ok);
  const next = g.currentPlayer();
  const notNext = g.seatOrder().find((p) => p !== next && p !== lead);
  assert.strictEqual(g.passTurn({ playerId: notNext.id }).reason, 'not-your-turn');
  const pair = bot.candidates(next.hand).find((c) => c.combo.type === 'pair');
  if (pair) assert.strictEqual(g.playCards({ playerId: next.id, cards: pair.cards }).reason, 'wrong-shape');
});

test('everyone else passing ends the round and the winner leads', () => {
  const g = freshGame(3, 31);
  const lead = g.currentPlayer();
  g.playCards({ playerId: lead.id, cards: [lead.hand[0]] });
  g.passTurn({ playerId: g.currentPlayer().id });
  g.passTurn({ playerId: g.currentPlayer().id });
  assert.strictEqual(g.phase, PHASES.TRICK_END);
  assert.strictEqual(g.lastTrick.winnerId, lead.id);
});


/** Move both jokers into `p`'s hand, swapping out cards so hand sizes stay the same. */
function giveJokers(g, p) {
  for (const j of ['BJ', 'RJ']) {
    if (p.hand.indexOf(j) >= 0) continue;
    const owner = g.seatOrder().find((q) => q.hand.indexOf(j) >= 0);
    const swap = p.hand.find((c) => c !== 'BJ' && c !== 'RJ');
    owner.hand.splice(owner.hand.indexOf(j), 1, swap);
    p.hand.splice(p.hand.indexOf(swap), 1, j);
  }
}

test('the joker bomb ends the round at once — nobody else is asked', () => {
  const g = freshGame(4, 91);
  const lead = g.currentPlayer();
  assert.ok(g.playCards({ playerId: lead.id, cards: [lead.hand[0]] }).ok);
  const bomber = g.currentPlayer();
  giveJokers(g, bomber);
  assert.ok(g.playCards({ playerId: bomber.id, cards: ['BJ', 'RJ'] }).ok);
  assert.strictEqual(g.phase, PHASES.TRICK_END, 'straight to the end of the round');
  assert.strictEqual(g.lastTrick.winnerId, bomber.id);
  assert.strictEqual(g.lastTrick.handOver, false);
  g._clearTimers();
  const order = g.seatOrder();
  g._enterTrick(order.indexOf(bomber));
  assert.strictEqual(g.currentPlayer().id, bomber.id, 'the bomber leads the next round');
});

test('a joker bomb with your last cards hands the lead to the next seat still in', () => {
  const g = freshGame(4, 92);
  const bomber = g.currentPlayer();
  giveJokers(g, bomber);
  const others = g.seatOrder().filter((q) => q !== bomber);
  bomber.hand = ['BJ', 'RJ'];
  g._arm = function (key, ms, fn) { if (key === 'trickEnd') fn(); };   // skip the board hold
  assert.ok(g.playCards({ playerId: bomber.id, cards: ['BJ', 'RJ'] }).ok);
  assert.strictEqual(bomber.place, 1);
  assert.ok(others.every((q) => q.hand.length > 0));
  assert.strictEqual(g.phase, PHASES.PLAY, 'a new round starts');
  const order = g.seatOrder();
  assert.strictEqual(g.currentPlayer().id, order[(order.indexOf(bomber) + 1) % order.length].id,
    'the next seat clockwise leads');
});

test('a triple is shown before its extra card or pair', () => {
  const shown = (cards) => {
    const g = freshGame(3, 96);
    const lead = g.currentPlayer();
    lead.hand = cards.concat('KS');
    assert.ok(g.playCards({ playerId: lead.id, cards }).ok);
    return g.getTablePublic().top.cards.join(' ');
  };
  assert.strictEqual(shown(['3D', '8D', '8C', '8H']), '8D 8C 8H 3D');
  assert.strictEqual(shown(['3D', '8D', '3H', '8C', '8H']), '8D 8C 8H 3D 3H');
  assert.strictEqual(shown(['9D', '9H', '8D', '8C', '8H']), '8D 8C 8H 9D 9H');
  assert.strictEqual(shown(['7H', '5D', '6C', '4S', '3D']), '3D 4S 5D 6C 7H', 'runs stay low to high');
});

test('the play that ends the round is held for 4 s, any other for 2.2 s', () => {
  const holdFor = (setup) => {
    const g = freshGame(3, 95);
    let held = null;
    g._arm = (key, ms) => { if (key === 'trickEnd') held = ms; };
    setup(g);
    assert.strictEqual(g.phase, PHASES.TRICK_END);
    return held;
  };
  assert.strictEqual(holdFor((g) => {
    const lead = g.currentPlayer();
    g.playCards({ playerId: lead.id, cards: [lead.hand[0]] });
    g.passTurn({ playerId: g.currentPlayer().id });
    g.passTurn({ playerId: g.currentPlayer().id });
  }), 2200);
  assert.strictEqual(holdFor((g) => {
    const lead = g.currentPlayer();
    const out = g.seatOrder().find((p) => p !== lead);
    out.hand = []; out.place = 1; g.finishOrder = [out.id];
    lead.hand = [lead.hand[0]];
    g.playCards({ playerId: lead.id, cards: lead.hand.slice() });
  }), 4000);
});

test('a fresh play holds the board for 1.5 s before the next move', () => {
  Game.prototype.lockRemaining = lockRemaining;
  try {
    const g = freshGame(3, 81);
    const lead = g.currentPlayer();
    assert.ok(g.playCards({ playerId: lead.id, cards: [lead.hand[0]] }).ok);
    const next = g.currentPlayer();
    const early = g.passTurn({ playerId: next.id });
    assert.strictEqual(early.reason, 'too-soon');
    assert.ok(early.retryInMs > 1000 && early.retryInMs <= 1500);
    assert.ok(g.getPrivateHand(next.id).waitMs > 1000, 'the phone is told how long to wait');
    g.playLockUntil = Date.now() - 1;
    assert.ok(g.passTurn({ playerId: next.id }).ok, 'allowed once the lock runs out');
    assert.strictEqual(g.lockRemaining(), 0, 'a pass does not lock the board');
  } finally {
    Game.prototype.lockRemaining = function () { return 0; };
  }
});

for (const f of failures) {
  console.log('✗ ' + f.name);
  console.log('   ' + (f.err && f.err.stack || f.err));
}
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
