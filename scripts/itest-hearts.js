'use strict';

// Headless end-to-end integration test for Hearts. Spins up an in-process
// server, connects a host plus player sockets, and drives real socket traffic
// through the transport layer — the rules themselves are covered by
// scripts/test-hearts-engine.js, so this file is about the WIRE:
// lobby gating, seating, secrecy, illegal-play rejection, the roster surviving
// a disconnect, reconnection fidelity, and a full game to the target score.
//
//   node scripts/itest-hearts.js   (or: npm run itest:hearts)

const assert = require('assert');
const http = require('http');
const express = require('express');
const { io: Client } = require('socket.io-client');
const mountHearts = require('../server/hearts');
const { Game, PHASES, SHOW_MS } = require('../server/hearts/game');

const app = express();
const server = http.createServer(app);
mountHearts(app, server, { getPublicBaseUrl: () => 'http://localhost' });

let failed = false;
function check(cond, msg) {
  if (cond) { console.log('  ✓ ' + msg); }
  else { failed = true; console.log('  ✗ ' + msg); }
}
function section(t) { console.log('\n— ' + t); }

function connect() {
  return new Promise((resolve) => {
    const url = 'http://localhost:' + server.address().port + '/hearts';
    const s = Client(url, { transports: ['websocket'], forceNew: true });
    s.on('connect', () => resolve(s));
  });
}
function emit(sock, ev, payload) {
  return new Promise((resolve) => sock.emit(ev, payload, resolve));
}
/** Resolve on the next occurrence of `ev`, with a deadline so a hang is a failure. */
function once(sock, ev, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { sock.off(ev, h); reject(new Error('timeout waiting for ' + ev)); }, ms || 8000);
    function h(p) { clearTimeout(t); sock.off(ev, h); resolve(p); }
    sock.on(ev, h);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Every card ever seen inside a *public* broadcast, so we can prove no
// snapshot ever leaked an unplayed card.
const publicCards = [];
function watchPublic(sock) {
  ['state:lobby', 'state:deal', 'state:pass', 'state:exchange', 'state:table',
   'state:trickEnd', 'state:handEnd', 'state:final'].forEach((ev) => {
    sock.on(ev, (p) => { publicCards.push({ ev, at: Date.now(), payload: JSON.parse(JSON.stringify(p || {})) }); });
  });
}
const CARD_RE = /^(2|3|4|5|6|7|8|9|10|J|Q|K|A)[CDHS]$/;
function collectCardStrings(node, out) {
  if (typeof node === 'string') { if (CARD_RE.test(node)) out.push(node); return out; }
  if (Array.isArray(node)) { node.forEach((n) => collectCardStrings(n, out)); return out; }
  if (node && typeof node === 'object') { Object.keys(node).forEach((k) => collectCardStrings(node[k], out)); }
  return out;
}

/**
 * "Play again" from the final scoreboard. Runs on its own server with the
 * engine's phase timers shortened (a test-side patch of Game#_arm — production
 * code is untouched) so a whole game to 50 finishes in about a minute: three
 * humans driven instantly here plus one CPU at its normal think speed.
 */
async function rematchSuite() {
  section('Play again (rematch)');

  const origArm = Game.prototype._arm;
  Game.prototype._arm = function (key, ms, fn) { return origArm.call(this, key, Math.min(ms, 30), fn); };

  const app2 = express();
  const server2 = http.createServer(app2);
  mountHearts(app2, server2, { getPublicBaseUrl: () => 'http://localhost' });
  await new Promise((r) => server2.listen(0, r));
  const connect2 = () => new Promise((resolve) => {
    const s = Client('http://localhost:' + server2.address().port + '/hearts', { transports: ['websocket'], forceNew: true });
    s.on('connect', () => resolve(s));
  });

  let host2 = await connect2();
  await emit(host2, 'host:auth', {});
  const names = ['Xia', 'Yan', 'Zed'];
  const pids = {};
  const sk = {};
  const hands = {};
  for (const n of names) {
    sk[n] = await connect2();
    pids[n] = 'rm_' + n;
    await emit(sk[n], 'player:join', { playerId: pids[n], name: n });
  }
  await emit(host2, 'host:addBot', {});
  await emit(host2, 'host:setTargetScore', { targetScore: 50 });
  const lobbyBefore = await emit(host2, 'host:auth', {});
  const seatsBefore = lobbyBefore.lobby.players.map((p) => p.id + '/' + p.name + '/' + p.seat + '/' + p.isBot).join('|');
  check(lobbyBefore.lobby.players.filter((p) => p.isBot).length === 1, 'rematch table: 3 humans + 1 CPU');

  const early = await emit(host2, 'host:rematch', {});
  check(early && early.ok === false && early.reason === 'not-final', 'rematch is refused in the lobby (not-final)');

  const busy2 = {};
  async function drive2(n) {
    if (busy2[n]) return;
    busy2[n] = true;
    try {
      for (;;) {
        const h = hands[n];
        if (!h || !sk[n].connected) break;
        if (h.phase === 'PASS' && !h.passed) {
          const r = await emit(sk[n], 'player:pass', { cards: h.hand.slice(0, 3) });
          if (!r.ok && hands[n] === h) break;
          continue;
        }
        if (h.phase === 'TRICK' && h.yourTurn && h.legal.length) {
          const r = await emit(sk[n], 'player:play', { card: h.legal[0] });
          if (!r.ok && hands[n] === h) break;
          continue;
        }
        break;
      }
    } finally { busy2[n] = false; }
  }
  const listen = (n) => sk[n].on('you:hand', (h) => { hands[n] = h; drive2(n); });
  names.forEach(listen);

  // Final hand → the host taps "See the results".
  let finalPayload = null;
  const onHandEnd = (s) => { if (s.gameOver) emit(host2, 'host:nextHand', {}); };
  host2.on('state:handEnd', onHandEnd);
  const gotFinal = once(host2, 'state:final', 300000);
  const midTable = once(host2, 'state:table', 20000);
  await emit(host2, 'host:start', {});
  await midTable;
  const mid = await emit(host2, 'host:rematch', {});
  check(mid && mid.ok === false && mid.reason === 'not-final', 'rematch is refused mid-game (not-final)');
  finalPayload = await gotFinal;
  host2.off('state:handEnd', onHandEnd);
  check(finalPayload && finalPayload.standings.length === 4, 'the game reaches FINAL with all 4 standings');
  check(finalPayload.standings.some((s) => s.total >= 50), 'someone reached the target of 50');

  const notHost = await emit(sk.Zed, 'host:rematch', {});
  check(notHost && notHost.ok === false && notHost.reason === 'not-host', 'a phone cannot trigger a rematch (not-host)');
  const stillFinal = await emit(host2, 'query:status', {});
  check(stillFinal.phase === PHASES.FINAL, 'a refused rematch leaves the game on FINAL');

  // Yan's phone drops on the scoreboard — the rematch must keep his seat.
  sk.Yan.close();
  await sleep(200);

  const fresh = {};
  ['Xia', 'Zed'].forEach((n) => sk[n].once('you:hand', (h) => { fresh[n] = h; }));
  const lobbyEvt = once(host2, 'state:lobby', 5000);
  const dealEvt = once(host2, 'state:deal', 5000);
  const passEvt = once(host2, 'state:pass', 8000);
  const [r1, r2] = await Promise.all([emit(host2, 'host:rematch', {}), emit(host2, 'host:rematch', {})]);
  check(r1 && r1.ok === true, 'the host starts a rematch from FINAL');
  check(r2 && r2.ok === false && r2.reason === 'not-final', 'a double-fired rematch is refused (not-final)');
  const lobbyAfter = await lobbyEvt;
  const deal = await dealEvt;
  const seatsAfter = lobbyAfter.players.map((p) => p.id + '/' + p.name + '/' + p.seat + '/' + p.isBot).join('|');
  check(seatsAfter === seatsBefore, 'same 4 players in the same seats, CPU included');
  check(lobbyAfter.targetScore === 50 && lobbyAfter.autoAdvance === true, 'host settings (target 50, auto-advance) carry over');
  check(lobbyAfter.phase === PHASES.DEAL, 'the rematch goes straight to the deal');
  check(deal.handNumber === 1 && deal.passLabel === 'Clockwise', 'a fresh hand 1 is dealt, passing Clockwise again');
  check(deal.seats.every((s) => s.total === 0 && s.handPoints === 0), 'every score is reset to zero');
  check(deal.seats.length === 4 && deal.seats.find((s) => s.playerId === pids.Yan).connected === false,
    'the dropped player keeps his seat (shown as away)');
  await sleep(100);
  check(['Xia', 'Zed'].every((n) => fresh[n] && fresh[n].handNumber === 1 && fresh[n].hand.length === 13
    && fresh[n].total === 0 && fresh[n].passed === false && fresh[n].received.length === 0),
  'each connected phone privately gets a fresh 13-card hand 1 with a zero score');
  check(fresh.Xia && fresh.Zed && fresh.Xia.hand.every((c) => fresh.Zed.hand.indexOf(c) < 0), 'the fresh hands do not overlap');
  const again = await emit(host2, 'host:rematch', {});
  check(again && again.ok === false && again.reason === 'not-final', 'rematch is refused once the new game is running');

  // The table waits on Yan's pass; he reconnects mid-rematch onto the new hand.
  await passEvt;
  await sleep(300);
  const waiting = await emit(host2, 'query:status', {});
  check(waiting.phase === PHASES.PASS, 'the new hand waits for the dropped player rather than skipping him');
  sk.Yan = await connect2();
  const re = await emit(sk.Yan, 'player:reconnect', { playerId: pids.Yan });
  check(re && re.ok && re.phase === PHASES.PASS && !re.final, 'a phone reconnecting mid-rematch lands on the new pass');
  check(re.myHand && re.myHand.handNumber === 1 && re.myHand.hand.length === 13 && re.myHand.total === 0,
    'its private hand is the fresh hand 1');
  check(re.pass && re.pass.handNumber === 1 && re.pass.seats.every((s) => s.total === 0), 'its pass snapshot is the new game');

  host2.close();
  host2 = await connect2();
  const passSnap = once(host2, 'state:pass', 3000);
  const hostRe = await emit(host2, 'host:auth', {});
  const hostPass = await passSnap;
  check(hostRe.phase === PHASES.PASS && hostPass.handNumber === 1 && hostPass.seats.every((s) => s.total === 0),
    'a host reconnecting mid-rematch lands on the new hand 1');

  hands.Yan = re.myHand;
  listen('Yan');
  const tableEvt = once(host2, 'state:table', 15000);
  drive2('Yan');
  const t1 = await tableEvt;
  check(t1.handNumber === 1 && t1.trickNumber === 1, 'the rematch plays on into trick 1');

  names.forEach((n) => sk[n].close());
  host2.close();
  server2.close();
  Game.prototype._arm = origArm;
}

(async () => {
  await new Promise((r) => server.listen(0, r));

  // ═══════════ Lobby gating ═══════════
  section('Lobby');

  const host = await connect();
  watchPublic(host);
  const auth = await emit(host, 'host:auth', {});
  check(auth && auth.ok, 'host authenticates');

  const status = await emit(host, 'query:status', {});
  check(status && status.capacity === 4 && status.full === false, 'status reports capacity 4, not full');

  // Two humans.
  const players = {};
  const socks = {};
  for (const name of ['Alice', 'Bob']) {
    const s = await connect();
    const pid = 'pid_' + name;
    const ack = await emit(s, 'player:join', { playerId: pid, name });
    check(ack && ack.ok, name + ' joins');
    players[name] = pid;
    socks[name] = s;
  }

  let lobby = await emit(host, 'host:addBot', {});
  check(lobby && lobby.ok, 'host adds CPU #1');
  lobby = await emit(host, 'host:addBot', {});
  check(lobby && lobby.ok, 'host adds CPU #2');

  // A fifth player must be turned away.
  const spare = await connect();
  const fifth = await emit(spare, 'player:join', { playerId: 'pid_Eve', name: 'Eve' });
  check(fifth && fifth.ok === false && fifth.reason === 'game-full', 'a 5th player is rejected with game-full');
  const fullStatus = await emit(spare, 'query:status', {});
  check(fullStatus && fullStatus.full === true, 'status now reports the table as full');
  spare.close();

  const lobbyReact = await emit(socks.Bob, 'player:emote', { e: '😀' });
  check(lobbyReact && lobbyReact.ok && lobbyReact.kind === 'float', 'a lobby emote floats');

  // ═══════════ Seating order ═══════════
  section('Seating');

  const lobbyState = once(host, 'state:lobby');
  const aliceLobby = once(socks.Alice, 'state:lobby');
  await emit(host, 'host:reorder', { playerId: players.Bob, beforeId: players.Alice });
  const reordered = await lobbyState;
  check(reordered.players[0].id === players.Bob, 'drag-reorder puts Bob first');
  check(reordered.players.map((p) => p.seat).join('') === 'NESW', 'seats are always N/E/S/W in order');
  check(reordered.canStart === true, 'lobby can start with exactly 4');

  // The reseated player must learn their new seat without reloading, so the
  // broadcast has to reach the phones with their own seat in it.
  const aliceSeen = await aliceLobby;
  const aliceRow = aliceSeen.players.filter((p) => p.id === players.Alice)[0];
  check(!!aliceRow && aliceRow.seat === 'E', 'the reseated player is told their new seat (E) by the lobby broadcast');

  // ═══════════ Start + deal + passing ═══════════
  section('Deal & pass');

  // Capture each human's private hand as it arrives.
  const priv = {};
  ['Alice', 'Bob'].forEach((n) => { socks[n].on('you:hand', (h) => { priv[n] = h; }); });

  const dealt = once(host, 'state:deal');
  const startAck = await emit(host, 'host:start', {});
  check(startAck && startAck.ok, 'host starts the game');
  const deal = await dealt;
  check(deal.seats.length === 4, 'deal broadcast carries 4 seats');
  check(deal.passLabel === 'Clockwise', 'hand 1 passes Clockwise');

  const passPhase = await once(host, 'state:pass', 6000);
  check(passPhase.total === 4, 'pass phase tracks all 4 seats');
  check(priv.Alice && priv.Alice.hand.length === 13, 'Alice privately receives 13 cards');
  check(priv.Bob && priv.Bob.hand.length === 13, 'Bob privately receives 13 cards');
  const overlap = priv.Alice.hand.filter((c) => priv.Bob.hand.indexOf(c) >= 0);
  check(overlap.length === 0, 'two hands never share a card');

  // Bad pass attempts.
  const badCount = await emit(socks.Alice, 'player:pass', { cards: priv.Alice.hand.slice(0, 2) });
  check(badCount && badCount.reason === 'need-three', 'passing 2 cards is rejected');
  const dupe = await emit(socks.Alice, 'player:pass', { cards: [priv.Alice.hand[0], priv.Alice.hand[0], priv.Alice.hand[1]] });
  check(dupe && dupe.reason === 'duplicate-card', 'passing duplicates is rejected');
  const notMine = await emit(socks.Alice, 'player:pass', { cards: priv.Bob.hand.slice(0, 3) });
  check(notMine && notMine.reason === 'not-in-hand', "passing another player's cards is rejected");

  const aliceSent = priv.Alice.hand.slice(0, 3);
  const bobSent = priv.Bob.hand.slice(0, 3);
  await emit(socks.Alice, 'player:pass', { cards: aliceSent });
  const twice = await emit(socks.Alice, 'player:pass', { cards: priv.Alice.hand.slice(3, 6) });
  check(twice && twice.reason === 'already-passed', 'passing twice is rejected');
  await emit(socks.Bob, 'player:pass', { cards: bobSent });

  // Alice passes Left — with seats N=Bob, E=Alice, S=CPU, W=CPU, Alice's cards
  // land on the next seat clockwise. We only assert they LEFT her hand and the
  // deck is still whole once the exchange lands.
  await once(host, 'state:exchange', 8000);
  const table = await once(host, 'state:table', 10000);
  check(table.trickNumber === 1, 'play starts on trick 1');
  check(aliceSent.every((c) => priv.Alice.hand.indexOf(c) < 0), 'the 3 cards Alice passed left her hand');
  check(priv.Alice.hand.length === 13, 'Alice still holds 13 cards after the swap');
  check(priv.Alice.received.length === 3, 'Alice was told which 3 cards she received');

  // ═══════════ Turn & legality enforcement ═══════════
  section('Playing');

  // Whoever is NOT on turn must be refused.
  const idle = ['Alice', 'Bob'].find((n) => table.turnPlayerId !== players[n]);
  const wrongTurn = await emit(socks[idle], 'player:play', { card: priv[idle].hand[0] });
  check(wrongTurn && wrongTurn.reason === 'not-your-turn', 'a player off-turn cannot play');

  // Drive the two humans for the rest of the game. `you:hand` is re-sent after
  // every state change, so the driver is serialized per player and always acts
  // on the LATEST snapshot — otherwise a stale `legal` list races the server.
  let provedIllegal = false;
  let provedNotInHand = false;
  let illegalKeptHand = null;
  let stallBob = false;        // set when we want Bob to freeze mid-trick
  let bobStalled = null;
  const busy = { Alice: false, Bob: false };

  async function drive(name) {
    if (busy[name]) return;
    busy[name] = true;
    try {
      // Loop because the state may move on while we were awaiting an ack.
      for (;;) {
        const h = priv[name];
        if (!h) break;

        if (h.phase === 'PASS' && !h.passed) {
          await emit(socks[name], 'player:pass', { cards: h.hand.slice(0, 3) });
          continue;
        }

        if (h.phase === 'TRICK' && h.yourTurn) {
          if (name === 'Bob' && stallBob) { bobStalled = h; break; }

          if (!provedNotInHand) {
            const ghost = await emit(socks[name], 'player:play', { card: 'ZZ' });
            provedNotInHand = !!(ghost && ghost.reason === 'not-in-hand');
          }
          const illegal = h.hand.filter((c) => h.legal.indexOf(c) < 0);
          if (illegal.length && !provedIllegal) {
            const before = h.hand.slice();
            const res = await emit(socks[name], 'player:play', { card: illegal[0] });
            provedIllegal = !!(res && res.reason === 'illegal-card');
            // The rejection must not have consumed the card.
            illegalKeptHand = JSON.stringify(priv[name].hand) === JSON.stringify(before);
          }
          const latest = priv[name];
          if (!latest.yourTurn) continue;
          await emit(socks[name], 'player:play', { card: latest.legal[0] });
          continue;
        }
        break;
      }
    } finally {
      busy[name] = false;
    }
  }

  ['Alice', 'Bob'].forEach((n) => {
    socks[n].on('you:hand', (h) => { priv[n] = h; drive(n); });
  });
  drive('Alice'); drive('Bob');

  // ═══════════ Roster lock: a drop must not advance the game ═══════════
  section('Disconnect safety');

  // Freeze Bob the next time it is his turn, then yank his socket and confirm
  // the trick stalls on him rather than being skipped or auto-played.
  stallBob = true;
  const deadline = Date.now() + 60000;
  while (!bobStalled && Date.now() < deadline) await sleep(40);

  if (bobStalled) {
    const frozen = bobStalled;
    socks.Bob.close();
    await sleep(1500);

    const after = await emit(host, 'query:status', {});
    check(after.phase === PHASES.TRICK, 'the game stays in TRICK while a dropped player is on turn');
    check(after.full === true, 'the dropped player keeps their seat (table still full)');

    // Reconnect and confirm the hand comes back intact.
    const bob2 = await connect();
    const re = await emit(bob2, 'player:reconnect', { playerId: players.Bob });
    check(re && re.ok, 'Bob reconnects');
    check(re.player.seat && 'NESW'.indexOf(re.player.seat) >= 0, 'Bob gets his seat back');
    check(!!re.myHand, 'the reconnect ack carries his private hand');
    check(JSON.stringify(re.myHand.hand) === JSON.stringify(frozen.hand),
      'the restored hand is exactly the hand he had');
    check(re.myHand.yourTurn === true, 'it is still his turn — nobody played for him');

    socks.Bob = bob2;
    priv.Bob = re.myHand;
    stallBob = false;
    bob2.on('you:hand', (h) => { priv.Bob = h; drive('Bob'); });
    drive('Bob');
  } else {
    check(false, 'never observed a human turn to test a mid-trick disconnect');
    stallBob = false;
  }

  // ═══════════ Hand end & next hand ═══════════
  section('Hand end');

  // A full game to 50 takes several real-time hands (3s trick pauses, CPU
  // think time), so the WIRE test covers one complete hand plus the roll into
  // the next. Whole games to the target score are exercised headlessly and
  // deterministically in scripts/test-hearts-engine.js.
  const handEnd = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('hand 1 never ended')), 240000);
    host.once('state:handEnd', (s) => { clearTimeout(t); resolve(s); });
  });

  check(handEnd.handNumber === 1, 'hand 1 reports as hand 1');
  check(handEnd.rows.length === 4, 'the scoreboard lists all 4 players');
  check(handEnd.rows.reduce((a, r) => a + r.hearts, 0) === 13, 'all 13 hearts were accounted for');
  check(handEnd.rows.filter((r) => r.queen).length === 1, 'exactly one player took the Q♠');
  check(handEnd.rows.filter((r) => r.jack).length === 1, 'exactly one player took the J♦');
  const totalDelta = handEnd.rows.reduce((a, r) => a + r.delta, 0);
  const expected = handEnd.moonShooterId ? 26 * 3 - 10 : 26 - 10;
  check(totalDelta === expected,
    'the hand scored ' + expected + ' points in total (got ' + totalDelta + ')');
  check(handEnd.rows.every((r) => r.total === r.delta), 'hand 1 totals equal the hand deltas');

  // ═══════════ Emotes ═══════════
  section('Emotes');

  const gotEmote = once(host, 'host:emote', 3000);
  const emote1 = await emit(socks.Alice, 'player:emote', { e: '🎉' });
  check(emote1 && emote1.ok && emote1.kind === 'float' && emote1.cooldownMs === 5000,
    'an emote on the scoreboard floats, with the 5s cooldown');
  const seenEmote = await gotEmote;
  check(seenEmote && seenEmote.e === '🎉' && seenEmote.id === players.Alice && seenEmote.kind === 'float',
    'the host receives who sent which emote, and that it floats');

  const emote2 = await emit(socks.Alice, 'player:emote', { e: '😂' });
  check(emote2 && emote2.ok === false && emote2.reason === 'cooldown' && emote2.retryInMs > 2500,
    'a second floating emote inside 5s is refused with a retry hint');
  const badEmote = await emit(socks.Bob, 'player:emote', { e: '⚽' });
  check(badEmote && badEmote.reason === 'bad-emote', 'an emoji outside the set is rejected');
  const stranger = await connect();
  const unjoined = await emit(stranger, 'player:emote', { e: '😀' });
  check(unjoined && unjoined.reason === 'not-joined', 'a socket that never joined cannot emote');
  stranger.close();

  const mutedEvt = once(socks.Bob, 'state:reactionsMuted', 3000);
  const muteAck = await emit(host, 'host:setReactionsMuted', { muted: true });
  check(muteAck && muteAck.ok && muteAck.reactionsMuted === true, 'the host can mute emotes');
  const mutedPayload = await mutedEvt;
  check(mutedPayload && mutedPayload.muted === true, 'players are told emotes are muted');
  const whileMuted = await emit(socks.Bob, 'player:emote', { e: '😀' });
  check(whileMuted && whileMuted.reason === 'muted', 'an emote sent while muted is refused');
  const unmute = await emit(socks.Bob, 'host:setReactionsMuted', { muted: false });
  check(unmute && unmute.ok === false && unmute.reason === 'not-host', 'a player cannot unmute emotes');
  await emit(host, 'host:setReactionsMuted', { muted: false });

  const nextDeal = once(host, 'state:deal', 10000);
  const nextAck = await emit(host, 'host:nextHand', {});
  check(nextAck && nextAck.ok, 'host advances to the next hand');
  const deal2 = await nextDeal;
  check(deal2.handNumber === 2, 'hand 2 is dealt');
  check(deal2.passLabel === 'Counter-clockwise', 'hand 2 passes Counter-clockwise');
  check(deal2.seats.every((s) => s.handPoints === 0), 'hand points reset for the new hand');
  check(deal2.seats.reduce((a, s) => a + s.total, 0) === totalDelta,
    'running totals carry over into hand 2');

  // The swap lasts 7s, so a float sent here is still cooling when the first trick starts.
  await once(host, 'state:exchange', 30000);
  const duringSwap = await emit(socks.Bob, 'player:emote', { e: '👍' });
  check(duringSwap && duringSwap.ok && duringSwap.kind === 'float', 'emotes stay open while the cards are swapped');

  // Mid-trick: a seat bubble on a short cooldown.
  await once(host, 'state:table', 30000);
  const bobBubble = await emit(socks.Bob, 'player:emote', { e: '😎' });
  check(bobBubble && bobBubble.ok && bobBubble.kind === 'bubble',
    "a float's 5s cooldown does not hold back the first bubble once play starts");
  const aliceWait = await emit(socks.Alice, 'player:emote', { e: '😎' });
  let midTrick = aliceWait;
  if (aliceWait && aliceWait.reason === 'cooldown') {
    await sleep(aliceWait.retryInMs + 50);
    midTrick = await emit(socks.Alice, 'player:emote', { e: '😎' });
  }
  check(midTrick && midTrick.ok && midTrick.kind === 'bubble' && midTrick.cooldownMs === 2500,
    'an emote during a trick is a seat bubble, with the 2.5s cooldown');
  const bubbleAgain = await emit(socks.Alice, 'player:emote', { e: '😭' });
  check(bubbleAgain && bubbleAgain.reason === 'cooldown' && bubbleAgain.retryInMs <= 2500,
    'a second bubble inside 2.5s is refused');
  await sleep(2600);
  const bubbleLater = await emit(socks.Alice, 'player:emote', { e: '😭' });
  check(bubbleLater && bubbleLater.ok, 'the next bubble is allowed once 2.5s have passed');

  check(provedIllegal, 'an illegal card was rejected during play');
  check(illegalKeptHand === true, 'a rejected play left the hand untouched');
  check(provedNotInHand, 'a card not in hand was rejected during play');

  // ═══════════ Last-trick peek ═══════════
  section('Last trick');

  const trickResults = {};
  publicCards.filter((r) => r.ev === 'state:trickEnd').forEach((r) => {
    trickResults[r.payload.handNumber + ':' + r.payload.result.number] = r.payload.result;
  });
  const tables = publicCards.filter((r) => r.ev === 'state:table').map((r) => r.payload);
  const firstTricks = tables.filter((t) => t.trickNumber === 1);
  const laterTricks = tables.filter((t) => t.trickNumber > 1);
  check(firstTricks.length > 0 && firstTricks.every((t) => t.lastTrick === null),
    'trick 1 of a hand has no last trick to show');
  check(laterTricks.length > 0 && laterTricks.every((t) => {
    const lt = t.lastTrick;
    const truth = trickResults[t.handNumber + ':' + (t.trickNumber - 1)];
    return lt && truth && lt.number === t.trickNumber - 1 && lt.cards.length === 4
      && lt.winnerId === truth.winnerId && lt.points === truth.points
      && JSON.stringify(lt.cards) === JSON.stringify(truth.cards);
  }), 'every later trick carries exactly the previous trick, as it was resolved');
  check(deal2.lastTrick === undefined, 'a new deal does not carry the old hand\'s last trick');

  // ═══════════ Big moments hold the turn ═══════════
  section('Big moments');

  // The first snapshot showing each landmark card, and when play was next possible.
  const waits = [];
  publicCards.forEach((r, i) => {
    if (r.ev !== 'state:table' || !r.payload.trick.length) return;
    const p = r.payload;
    const prev = publicCards[i - 1].payload;
    const card = p.trick[p.trick.length - 1].card;
    const isNew = !prev.trick || prev.trick.length !== p.trick.length;
    const broke = p.heartsBroken && prev.heartsBroken === false && card.slice(-1) === 'H';
    const need = !isNew ? 0 : broke ? SHOW_MS.hearts : card === 'QS' ? SHOW_MS.queen : card === 'JD' ? SHOW_MS.jack : 0;
    if (!need) return;
    const next = publicCards.slice(i).find((q) => q.ev !== 'state:table' || q.payload.turnPlayerId);
    if (next && next.ev === 'state:table') waits.push({ card, need, took: next.at - r.at });
  });
  check(waits.length > 0 && waits.every((w) => w.took >= w.need - 60),
    'nobody gets the turn until a big moment has played out (' + waits.length + ' seen)');
  check(publicCards.filter((r) => r.ev === 'state:trickEnd').every((r) => typeof r.payload.showMs === 'number'),
    'a finished trick says how long its last card needs');

  // ═══════════ Secrecy ═══════════
  section('Secrecy');

  // Reconstruct, per public payload, which cards were legitimately visible:
  // only cards already played to a trick. Anything else is a leak.
  let leaks = 0;
  const playedEver = new Set();
  for (const rec of publicCards) {
    const seen = collectCardStrings(rec.payload, []);
    (rec.payload.trick || []).forEach((t) => playedEver.add(t.card));
    if (rec.payload.result && Array.isArray(rec.payload.result.cards)) {
      rec.payload.result.cards.forEach((c) => playedEver.add(typeof c === 'string' ? c : c.card));
    }
    for (const c of seen) {
      if (!playedEver.has(c)) {
        leaks++;
        if (leaks <= 3) console.log('      leak in ' + rec.ev + ': ' + c);
      }
    }
  }
  check(publicCards.length > 20, 'captured a meaningful number of public broadcasts (' + publicCards.length + ')');
  check(leaks === 0, 'no public broadcast ever exposed an unplayed card');

  Object.keys(socks).forEach((n) => socks[n].close());
  host.close();

  await rematchSuite();

  // ═══════════ Done ═══════════
  server.close();

  console.log('\n' + (failed ? '✗ hearts integration: FAILURES above' : '✓ hearts integration: all checks passed'));
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('\n✗ hearts integration crashed:', e);
  process.exit(1);
});
