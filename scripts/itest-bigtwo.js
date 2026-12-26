'use strict';

// Headless end-to-end integration test for Big Two. Spins up an
// in-process server, connects a host plus player sockets, and drives real
// socket traffic through the transport layer — the rules themselves are
// covered by scripts/test-bigtwo-bot.js, so this file is about the
// WIRE: lobby gating, secrecy, illegal-play rejection, the table waiting on a
// dropped phone, reconnection fidelity, and a full game to FINAL.
//
// The engine's phase timers and the CPU's think time are shortened (test-side
// patches — production code is untouched) so a whole game finishes quickly.
//
//   node scripts/itest-bigtwo.js   (or: npm run itest:bigtwo)

const http = require('http');
const express = require('express');
const { io: Client } = require('socket.io-client');
const { Game, PHASES } = require('../server/bigtwo/game');
const bot = require('../server/bigtwo/bot');

const origArm = Game.prototype._arm;
Game.prototype._arm = function (key, ms, fn) { return origArm.call(this, key, Math.min(ms, 40), fn); };
// The CPU's think time too — swapped in before the transport reads it.
bot.BOT_SETTINGS = { playMs: 30, jitterMs: 10, openingMs: 600 };
// …and the board lock after each play, kept on but short so the game still moves.
const origReset = Game.prototype._resetGameState;
Game.prototype._resetGameState = function () { origReset.call(this); this.playLockMs = 200; };
const mountBigTwo = require('../server/bigtwo');

const app = express();
const server = http.createServer(app);
mountBigTwo(app, server, { getPublicBaseUrl: () => 'http://localhost' });

let failed = false;
function check(cond, msg) {
  if (cond) { console.log('  ✓ ' + msg); }
  else { failed = true; console.log('  ✗ ' + msg); }
}
function section(t) { console.log('\n— ' + t); }

function connect() {
  return new Promise((resolve) => {
    const url = 'http://localhost:' + server.address().port + '/bigtwo';
    const s = Client(url, { transports: ['websocket'], forceNew: true });
    s.on('connect', () => resolve(s));
  });
}
function emit(sock, ev, payload) {
  return new Promise((resolve) => sock.emit(ev, payload, resolve));
}
/** Resolve on the next occurrence of `ev` matching `pred`, with a deadline so a hang is a failure. */
function once(sock, ev, ms, pred) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { sock.off(ev, h); reject(new Error('timeout waiting for ' + ev)); }, ms || 8000);
    function h(p) {
      if (pred && !pred(p)) return;
      clearTimeout(t); sock.off(ev, h); resolve(p);
    }
    sock.on(ev, h);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Every card seen inside a *public* broadcast, to prove no snapshot leaks a hand.
const publicCards = [];
function watchPublic(sock) {
  ['state:lobby', 'state:deal', 'state:table',
    'state:trickEnd', 'state:handEnd', 'state:final'].forEach((ev) => {
    sock.on(ev, (p) => { publicCards.push({ ev, payload: JSON.parse(JSON.stringify(p || {})) }); });
  });
}
const CARD_RE = /^((2|3|4|5|6|7|8|9|10|J|Q|K|A)[CDHS]|BJ|RJ)$/;
function collectCardStrings(node, out) {
  if (typeof node === 'string') { if (CARD_RE.test(node)) out.push(node); return out; }
  if (Array.isArray(node)) { node.forEach((n) => collectCardStrings(n, out)); return out; }
  if (node && typeof node === 'object') Object.keys(node).forEach((k) => collectCardStrings(node[k], out));
  return out;
}

(async () => {
  await new Promise((r) => server.listen(0, r));

  // ═══════════ Lobby ═══════════
  section('Lobby');

  const early = await connect();
  const noHost = await emit(early, 'player:join', { playerId: 'early', name: 'Early' });
  check(noHost && noHost.reason === 'host-absent', 'joining with no host is refused (host-absent)');
  early.close();

  const host = await connect();
  watchPublic(host);
  const auth = await emit(host, 'host:auth', {});
  check(auth && auth.ok && auth.phase === PHASES.LOBBY && auth.capacity === 4, 'host authenticates into an empty lobby');

  const names = ['Alice', 'Bob', 'Cara'];
  const socks = {};
  const pids = {};
  for (const n of names.slice(0, 2)) {
    socks[n] = await connect();
    pids[n] = 'p_' + n;
    const r = await emit(socks[n], 'player:join', { playerId: pids[n], name: n });
    check(r && r.ok, n + ' joins');
  }
  const two = await emit(host, 'host:start', {});
  check(two && two.ok === false && two.reason === 'cannot-start', 'two players cannot start (needs 3)');

  socks.Cara = await connect();
  pids.Cara = 'p_Cara';
  const lobbyAfter3 = once(host, 'state:lobby', 3000);
  await emit(socks.Cara, 'player:join', { playerId: pids.Cara, name: 'Cara' });
  const l3 = await lobbyAfter3;
  check(l3.canStart === true && l3.players.map((p) => p.seat).join('') === 'NEW',
    'three players can start, seated North / East / West');

  const dupe = await connect();
  const dupeName = await emit(dupe, 'player:join', { playerId: 'dupe', name: 'alice' });
  check(dupeName && dupeName.reason === 'name-taken', 'a duplicate name is refused');

  const botAck = await emit(host, 'host:addBot', {});
  check(botAck && botAck.ok, 'host adds a CPU as the fourth player');
  const full = await emit(dupe, 'player:join', { playerId: 'dupe', name: 'Dee' });
  check(full && full.reason === 'game-full', 'a fifth player is refused (game-full)');
  const full2 = await emit(host, 'host:addBot', {});
  check(full2 && full2.reason === 'game-full', 'no CPU past four seats');
  dupe.close();

  const badHands = await emit(host, 'host:setHands', { hands: 4 });
  check(badHands && badHands.ok === false, 'an unsupported hand count is refused');
  const notHost = await emit(socks.Alice, 'host:setHands', { hands: 7 });
  check(notHost && notHost.reason === 'not-host', 'a phone cannot change settings');
  const handsAck = await emit(host, 'host:setHands', { hands: 3 });
  check(handsAck && handsAck.ok && handsAck.handsToPlay === 3, 'host sets 3 rounds');
  const status = await emit(host, 'query:status', {});
  check(status.full === true && status.phase === PHASES.LOBBY, 'query:status reports a full lobby');

  // ═══════════ Dealing & secrecy of hands ═══════════
  section('Deal');

  const hands = {};
  names.forEach((n) => socks[n].on('you:hand', (h) => { hands[n] = h; }));
  const dealEvt = once(host, 'state:deal', 3000);
  const startAck = await emit(host, 'host:start', {});
  check(startAck && startAck.ok, 'host starts the game');
  const deal = await dealEvt;
  check(deal.handNumber === 1 && deal.handsToPlay === 3 && deal.seats.length === 4, 'hand 1 of 3 is dealt to four seats');
  await sleep(100);
  const all = [].concat(...names.map((n) => hands[n].hand));
  check(new Set(all).size === all.length, 'the three human hands never overlap');
  check(names.every((n) => hands[n].hand.length === 13 || hands[n].hand.length === 14),
    'every phone holds 13 or 14 cards');
  const lateJoin = await connect();
  const locked = await emit(lateJoin, 'player:join', { playerId: 'late', name: 'Late' });
  check(locked && locked.reason === 'game-in-progress', 'nobody can join once the game has started');
  lateJoin.close();

  // ═══════════ Play: rejections, then the table waits on a dropped phone ═══════════
  section('Play');

  // Wait for a human to hold the turn.
  async function humanTurn(pred) {
    for (let i = 0; i < 400; i++) {
      const n = names.find((x) => hands[x] && hands[x].phase === 'PLAY' && hands[x].yourTurn && (!pred || pred(hands[x])));
      if (n) return n;
      await sleep(25);
    }
    return null;
  }

  const first = await humanTurn();
  check(!!first, 'a human gets the turn');
  await sleep((hands[first].waitMs || 0) + 60);   // let any fresh play's board lock run out
  const h0 = hands[first];
  const other = names.find((n) => n !== first);
  const oot = await emit(socks[other], 'player:pass', {});
  check(oot && oot.reason === 'not-your-turn', 'acting out of turn is refused');
  const sorted = h0.hand.slice();
  const lo = sorted[0];
  const hi = sorted.find((c) => c.replace(/[CDHS]$/, '') !== lo.replace(/[CDHS]$/, '') && c !== 'BJ' && c !== 'RJ');
  const notCombo = await emit(socks[first], 'player:play', { cards: [lo, hi] });
  check(notCombo && notCombo.reason === 'not-a-combo', 'two unmatched cards are refused (not-a-combo)');
  const ghost = await emit(socks[first], 'player:play', { cards: [names.map((n) => hands[n].hand).flat().find((c) => h0.hand.indexOf(c) < 0)] });
  check(ghost && ghost.reason === 'not-in-hand', "playing someone else's card is refused");
  if (h0.leading) {
    const leadPass = await emit(socks[first], 'player:pass', {});
    check(leadPass && leadPass.reason === 'must-lead', 'the leader cannot pass');
  }
  check(hands[first].hand.length === h0.hand.length, 'rejected plays leave the hand untouched');

  // Drop Bob's phone on his turn: the table must wait, never skip him.
  const turnOn = (n) => names.find((x) => x === n);
  let driving = true;
  const busy = {};
  async function drive(n) {
    if (busy[n] || !driving) return;
    busy[n] = true;
    try {
      for (;;) {
        const h = hands[n];
        if (!h || !socks[n] || !socks[n].connected || !driving) break;
        if (h.phase === 'PLAY' && h.yourTurn) {
          if (n === 'Bob' && holdBob) break;
          const cards = bot.choosePlay({ hand: h.hand, top: h.top && h.top.combo, opponents: [] });
          const r = cards ? await emit(socks[n], 'player:play', { cards }) : await emit(socks[n], 'player:pass', {});
          if (!r.ok && r.reason === 'too-soon') { tooSoon++; await sleep(r.retryInMs + 20); continue; }
          if (!r.ok && hands[n] === h) break;
          continue;
        }
        break;
      }
    } finally { busy[n] = false; }
  }
  let holdBob = true;
  let tooSoon = 0;
  names.forEach((n) => socks[n].on('you:hand', () => drive(n)));
  names.forEach(drive);

  const bobTurn = await humanTurn((h) => h === hands.Bob);
  check(turnOn(bobTurn) === 'Bob', 'play reaches Bob');
  socks.Bob.close();
  const waitSnap = await once(host, 'state:table', 3000, (s) => s.waitingOn === 'Bob');
  check(waitSnap.turnPlayerId === pids.Bob, 'with Bob dropped, the turn stays on Bob (waitingOn)');
  check(waitSnap.seats.find((s) => s.playerId === pids.Bob).connected === false, 'Bob shows as away, still seated');
  await sleep(600);
  const still = await emit(host, 'query:status', {});
  check(still.phase === PHASES.PLAY, 'the table is still waiting — nobody plays for Bob');

  socks.Bob = await connect();
  socks.Bob.on('you:hand', (h) => { hands.Bob = h; drive('Bob'); });
  const re = await emit(socks.Bob, 'player:reconnect', { playerId: pids.Bob });
  check(re && re.ok && re.phase === PHASES.PLAY && re.table && re.myHand, 'Bob reconnects into the live table with his hand');
  check(re.myHand.yourTurn === true && re.table.turnPlayerId === pids.Bob, "it is still Bob's turn");
  hands.Bob = re.myHand;

  // ═══════════ Emotes ═══════════
  section('Emotes');
  const bubble = await emit(socks.Alice, 'player:emote', { e: '😎' });
  check(bubble && bubble.ok && bubble.kind === 'bubble', 'an emote during play is a seat bubble');
  const bad = await emit(socks.Alice, 'player:emote', { e: '⚽' });
  check(bad && bad.reason === 'bad-emote', 'an emoji outside the set is refused');

  // ═══════════ A full game ═══════════
  section('Full game');

  let scoresOk = true;
  let lastPlaceId = null;
  let loserLeadChecks = 0;
  let loserLeadOk = true;
  host.on('state:table', (s) => {
    if (!lastPlaceId || s.trickNumber !== 1 || s.top) return;
    if (s.turnPlayerId !== lastPlaceId) loserLeadOk = false;
    loserLeadChecks++;
    lastPlaceId = null;
  });
  host.on('state:handEnd', (s) => {
    const sum = s.rows.reduce((a, r) => a + r.delta, 0);
    if (sum !== 6) scoresOk = false;
    if (!s.gameOver) lastPlaceId = s.rows.find((r) => r.place === s.rows.length).playerId;
    // The last hand's scoreboard waits for the host's "See the results".
    if (s.gameOver) emit(host, 'host:nextHand', {});
  });
  const gotFinal = once(host, 'state:final', 60000);
  holdBob = false;
  drive('Bob');
  const fin = await gotFinal;
  check(fin && fin.standings.length === 4 && fin.handsPlayed === 3, 'the game reaches FINAL after 3 hands');
  const best = Math.max(...fin.standings.map((s) => s.total));
  check(fin.winnerIds.length >= 1 && fin.standings.filter((s) => fin.winnerIds.includes(s.playerId)).every((s) => s.total === best),
    'the winner has the highest total');
  check(fin.standings.reduce((a, s) => a + s.total, 0) === 18, 'every hand handed out 3 + 2 + 1 + 0 points');
  check(scoresOk, 'every round scored 3 + 2 + 1 + 0');
  check(tooSoon > 0, 'answering a fresh play straight away is refused until it has been on the board (' + tooSoon + ' times)');
  check(loserLeadChecks >= 2 && loserLeadOk, 'every new round is led by the previous round\'s last place (' + loserLeadChecks + ' checked)');

  const floatEmote = await emit(socks.Cara, 'player:emote', { e: '🎉' });
  check(floatEmote && floatEmote.ok && floatEmote.kind === 'float', 'an emote on the final scoreboard floats');

  // ═══════════ Secrecy ═══════════
  section('Secrecy');
  let leaks = 0;
  const visible = new Set();
  for (const rec of publicCards) {
    const p = rec.payload;
    if (p.top) p.top.cards.forEach((c) => visible.add(c));
    if (p.result && p.result.cards) p.result.cards.forEach((c) => visible.add(c));
    Object.values(p.actions || {}).forEach((a) => (a.cards || []).forEach((c) => visible.add(c)));
    for (const c of collectCardStrings(p, [])) {
      if (!visible.has(c)) {
        leaks++;
        if (leaks <= 3) console.log('      leak in ' + rec.ev + ': ' + c);
      }
    }
  }
  check(publicCards.length > 30, 'captured a meaningful number of public broadcasts (' + publicCards.length + ')');
  check(leaks === 0, 'no public broadcast ever exposed an unplayed card');

  // ═══════════ Rematch & Hub ═══════════
  section('Rematch and leaving to the hub');
  driving = false;
  const dealAgain = once(host, 'state:deal', 3000);
  const rm = await emit(host, 'host:rematch', {});
  check(rm && rm.ok, 'Play again starts a rematch');
  const d2 = await dealAgain;
  check(d2.handNumber === 1 && d2.seats.every((s) => s.total === 0),
    'the rematch deals a fresh round 1 with zero scores');

  const resets = names.map((n) => once(socks[n], 'state:reset', 3000));
  const absent = once(socks.Alice, 'state:hostPresence', 3000, (p) => p.present === false);
  const leave = await emit(host, 'host:leave', {});
  check(leave && leave.ok, 'the host leaves to the hub');
  await Promise.all(resets);
  check(true, 'every phone is told the game was reset');
  await absent;
  check(true, 'phones are told the host has left');
  const after = await emit(socks.Alice, 'query:status', {});
  check(after.phase === PHASES.LOBBY && after.hostPresent === false && after.full === false,
    'the game is back to an empty lobby with the host away');
  const lobbyNow = await emit(host, 'host:auth', {});
  check(lobbyNow.lobby.total === 0 && lobbyNow.lobby.handsToPlay === 5,
    'a returning host finds default settings and no players');

  // ═══════════ A CPU's opening play ═══════════
  section('CPU opening play');
  for (let i = 0; i < 3; i++) await emit(host, 'host:addBot', {});
  const openTable = once(host, 'state:table', 5000, (s) => s.trickNumber === 1 && !s.top);
  const firstPlay = once(host, 'state:table', 5000, (s) => s.top).then((s) => ({ s, at: Date.now() }));
  await emit(host, 'host:start', {});
  await openTable;
  const openedAt = Date.now();
  const opened = await firstPlay;
  const nextMove = await once(host, 'state:table', 5000, (s) => s.playSeq > opened.s.playSeq).then(() => Date.now());
  check(opened.at - openedAt >= 600, 'a CPU leading the round takes the extra opening pause (' + (opened.at - openedAt) + ' ms)');
  check(nextMove - opened.at < 600, 'the next CPU move does not (' + (nextMove - opened.at) + ' ms)');

  names.forEach((n) => socks[n].close());
  host.close();
  server.close();
  console.log('\n' + (failed ? '✗ bigtwo integration: FAILURES above' : '✓ bigtwo integration: all checks passed'));
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('\n✗ bigtwo integration crashed:', e);
  process.exit(1);
});
