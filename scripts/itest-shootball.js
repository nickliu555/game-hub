'use strict';
// Headless end-to-end smoke test for Shoot Ball: lobby, teams (up to 3/side,
// >=1 each), goal target, start, turn rebroadcast, per-turn aim gating, goal /
// match-end rebroadcast, reconnect meta, and downtime-only reactions. A flow
// probe, not a unit test.
const { io } = require('socket.io-client');
const URL = process.env.SHOOTBALL_URL || 'http://localhost:3000/shootball';

function mk(opts) { return io(URL, Object.assign({ transports: ['websocket'], forceNew: true }, opts)); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(name, cond) { console.log((cond ? '  \u2713 ' : '  \u2717 FAIL ') + name); if (!cond) failures++; }

async function main() {
  const host = mk();
  await new Promise((r) => host.on('connect', r));
  const auth = await new Promise((r) => host.emit('host:auth', {}, r));
  check('host:auth ok', auth && auth.ok && auth.phase === 'LOBBY');

  const hostLobbies = [];
  host.on('state:lobby', (l) => hostLobbies.push(l));

  const p1 = mk(); await new Promise((r) => p1.on('connect', r));
  const j1 = await new Promise((r) => p1.emit('player:join', { playerId: 'p1', name: 'Alice' }, r));
  check('p1 join ok', j1 && j1.ok);
  const p2 = mk(); await new Promise((r) => p2.on('connect', r));
  const j2 = await new Promise((r) => p2.emit('player:join', { playerId: 'p2', name: 'Bob' }, r));
  check('p2 join ok, opposite team', j2 && j2.ok && j1.player.team !== j2.player.team);
  await wait(80);
  let lob = hostLobbies[hostLobbies.length - 1];
  check('1 each -> canStart true', lob && lob.total === 2 && lob.canStart === true);

  // Force both onto RED -> blue empty -> cannot start.
  await new Promise((r) => host.emit('host:assign', { playerId: 'p2', team: 'red' }, r));
  await wait(60);
  lob = hostLobbies[hostLobbies.length - 1];
  check('empty blue -> canStart false', lob && lob.canStart === false && lob.teams.red.length === 2);
  // Put p2 back on blue.
  await new Promise((r) => host.emit('host:assign', { playerId: 'p2', team: 'blue' }, r));
  await wait(40);

  // Fill up to 3/side (6 total), then 7th blocked.
  const extra = [];
  for (const [id, name] of [['p3', 'Cara'], ['p4', 'Dan'], ['p5', 'Eve'], ['p6', 'Finn']]) {
    const s = mk(); await new Promise((r) => s.on('connect', r));
    const j = await new Promise((r) => s.emit('player:join', { playerId: id, name }, r));
    check(id + ' join ok', j && j.ok);
    extra.push(s);
  }
  await wait(80);
  lob = hostLobbies[hostLobbies.length - 1];
  check('6 players, 3 per side', lob && lob.total === 6 && lob.teams.red.length === 3 && lob.teams.blue.length === 3);
  const p7 = mk(); await new Promise((r) => p7.on('connect', r));
  const j7 = await new Promise((r) => p7.emit('player:join', { playerId: 'p7', name: 'Gus' }, r));
  check('7th blocked (game-full)', j7 && !j7.ok && j7.reason === 'game-full');
  p7.close();
  // Trim back to a clean 1v1 (p1 red, p2 blue) for the turn tests.
  for (const [id] of [['p3'], ['p4'], ['p5'], ['p6']]) {
    await new Promise((r) => host.emit('host:kick', { playerId: id }, r));
  }
  extra.forEach((s) => s.close());
  await wait(80);

  // Goal target.
  await new Promise((r) => host.emit('host:setGoalTarget', { goalTarget: 2 }, r));
  await wait(40);
  lob = hostLobbies[hostLobbies.length - 1];
  check('goal target set to 2', lob && lob.goalTarget === 2);

  // Reactions: downtime only, cooldown-throttled, host-mutable.
  const ask = (s, ev, payload) => new Promise((r) => s.emit(ev, payload, r));
  const hostReactions = [];
  host.on('host:reaction', (d) => hostReactions.push(d));
  const rLobby = await ask(p1, 'player:reaction', { index: 2 });
  await wait(40);
  check('lobby reaction ok + relayed to the host', rLobby && rLobby.ok && hostReactions.some((d) => d.id === 'p1' && d.index === 2));
  const rAgain = await ask(p1, 'player:reaction', { index: 0 });
  check('second reaction inside the cooldown is refused', rAgain && !rAgain.ok && rAgain.reason === 'cooldown' && rAgain.retryInMs > 0);
  const rBad = await ask(p2, 'player:reaction', { index: 6 });
  check('out-of-range reaction refused', rBad && !rBad.ok && rBad.reason === 'bad-index');
  const muteEvs = [];
  p2.on('state:reactionsMuted', (d) => muteEvs.push(d));
  const mute = await ask(host, 'host:setReactionsMuted', { muted: true });
  await wait(40);
  check('host can mute reactions (phones told)', mute && mute.ok && mute.reactionsMuted === true && muteEvs.some((d) => d.muted === true));
  const rMuted = await ask(p2, 'player:reaction', { index: 1 });
  check('reactions refused while muted', rMuted && !rMuted.ok && rMuted.reason === 'muted');
  const recMuted = await ask(p2, 'player:reconnect', { playerId: 'p2' });
  check('reconnect snapshot carries the mute', recMuted && recMuted.ok && recMuted.reactionsMuted === true);
  const unmute = await ask(host, 'host:setReactionsMuted', { muted: false });
  await wait(40);
  check('host can unmute reactions', unmute && unmute.ok && unmute.reactionsMuted === false && muteEvs.some((d) => d.muted === false));
  const rUnmuted = await ask(p2, 'player:reaction', { index: 4 });
  check('reactions work again after unmute', rUnmuted && rUnmuted.ok);
  const notJoined = mk();
  await new Promise((r) => notJoined.on('connect', r));
  const rAnon = await ask(notJoined, 'player:reaction', { index: 0 });
  check('reaction from a non-player refused', rAnon && !rAnon.ok && rAnon.reason === 'not-joined');
  notJoined.close();

  // Start.
  const pEvents = { p1: [], p2: [] };
  ['m:start', 'm:turnIntro', 'm:turn', 'm:goal', 'm:end'].forEach((e) => {
    p1.on(e, (d) => pEvents.p1.push([e, d]));
    p2.on(e, (d) => pEvents.p2.push([e, d]));
  });
  const hostAim = [];
  ['aim:select', 'aim:move', 'aim:shoot', 'aim:cancel'].forEach((e) => host.on(e, (d) => hostAim.push([e, d])));

  const start = await new Promise((r) => host.emit('host:start', {}, r));
  check('host:start ok, roster of 2', start && start.ok && start.roster.length === 2 && start.goalTarget === 2);
  await wait(60);
  check('players got m:start', pEvents.p1.some((e) => e[0] === 'm:start') && pEvents.p2.some((e) => e[0] === 'm:start'));

  // Host announces it's p1's turn.
  host.emit('host:turnIntro', { team: 'red', playerId: 'p1', playerName: 'Alice', red: 0, blue: 0 });
  await wait(50);
  check('players got m:turnIntro (p1)', pEvents.p1.some((e) => e[0] === 'm:turnIntro' && e[1].playerId === 'p1' && e[1].team === 'red')
    && pEvents.p2.some((e) => e[0] === 'm:turnIntro' && e[1].playerId === 'p1'));
  check('m:turnIntro carries the name', pEvents.p1.some((e) => e[0] === 'm:turnIntro' && e[1].playerName === 'Alice'));
  // The turn flips on the intro, so a mid-announcement reconnect is accurate.
  const midIntro = await new Promise((r) => p2.emit('player:reconnect', { playerId: 'p2' }, r));
  check('turn flipped to p1 during the intro', midIntro && midIntro.match && midIntro.match.currentPlayerId === 'p1');

  host.emit('host:turn', { team: 'red', playerId: 'p1', playerName: 'Alice', red: 0, blue: 0 });
  await wait(50);
  check('players got m:turn (currentPlayerId=p1)', pEvents.p1.some((e) => e[0] === 'm:turn' && e[1].playerId === 'p1'));
  await wait(5100); // let the lobby reactions' cooldown lapse
  const rLive = await ask(p1, 'player:reaction', { index: 1 });
  check('no reactions mid-match (phase-closed)', rLive && !rLive.ok && rLive.reason === 'phase-closed');

  // Aim gating: p1 (current) is relayed; p2 (not current) is ignored.
  p1.emit('aim:select', { token: 2 });
  p1.emit('aim:shoot', { dx: -0.5, dy: 0.2 });
  p2.emit('aim:shoot', { dx: 0.9, dy: 0 });
  await wait(60);
  check('p1 aim:select relayed to host', hostAim.some((e) => e[0] === 'aim:select' && e[1].id === 'p1' && e[1].token === 2));
  check('p1 aim:shoot relayed to host', hostAim.some((e) => e[0] === 'aim:shoot' && e[1].id === 'p1'));
  check('p2 (not current) aim NOT relayed', !hostAim.some((e) => e[1] && e[1].id === 'p2'));

  // Goal + match end rebroadcast.
  host.emit('host:goal', { team: 'red', red: 1, blue: 0 });
  await wait(40);
  check('players got m:goal', pEvents.p1.some((e) => e[0] === 'm:goal' && e[1].red === 1));

  // What a refreshed host needs to keep the shooting order: who shot last, and who's due.
  const order = async () => (await ask(host, 'host:auth', {})).match;
  let m = await order();
  check('a goal leaves the other team due to kick off', m.next && m.next.team === 'blue' && m.next.kickoff === true && m.lastShooter.red === 'p1');
  host.emit('host:turnIntro', { team: 'blue', playerId: 'p2', playerName: 'Bob', red: 1, blue: 0 });
  await wait(40); m = await order();
  check('each side\'s last shooter is kept, and a new turn clears what was due', m.lastShooter.red === 'p1' && m.lastShooter.blue === 'p2' && m.next === null);
  host.emit('host:board', { tokens: [], ball: { x: 1, y: 1 }, next: 'red' });
  await wait(40); m = await order();
  check('a settled shot leaves the other team due, without a kickoff', m.next && m.next.team === 'red' && m.next.kickoff === false && m.currentPlayerId === 'p2');

  // Reconnect p1 mid-match -> gets match meta.
  const rec = await new Promise((r) => p1.emit('player:reconnect', { playerId: 'p1' }, r));
  check('reconnect returns PLAYING + match meta', rec && rec.ok && rec.phase === 'PLAYING' && rec.match && rec.match.goalTarget === 2);

  host.emit('host:matchEnd', { winner: 'red', red: 2, blue: 0 });
  await wait(40);
  check('players got m:end', pEvents.p1.some((e) => e[0] === 'm:end' && e[1].winner === 'red'));
  const rFinal = await ask(p1, 'player:reaction', { index: 5 });
  await wait(40);
  check('reactions open on the final results', rFinal && rFinal.ok && hostReactions.some((d) => d.id === 'p1' && d.index === 5));

  // Play again: same players, teams and goal target straight into a new match.
  const reByPlayer = await new Promise((r) => p1.emit('host:rematch', {}, r));
  check('players cannot trigger a rematch', !reByPlayer || !reByPlayer.ok);
  const startsBefore = pEvents.p2.filter((e) => e[0] === 'm:start').length;
  const re = await new Promise((r) => host.emit('host:rematch', {}, r));
  await wait(60);
  check('rematch ok with the same roster + target', re && re.ok && re.goalTarget === 2 &&
    re.roster.map((x) => x.id + ':' + x.team).sort().join() === start.roster.map((x) => x.id + ':' + x.team).sort().join());
  check('players got a fresh m:start', pEvents.p2.filter((e) => e[0] === 'm:start').length > startsBefore);
  const reRec = await new Promise((r) => p2.emit('player:reconnect', { playerId: 'p2' }, r));
  check('a rematch starts a fresh order', reRec.match.next === null && !reRec.match.lastShooter.red && !reRec.match.lastShooter.blue);
  check('rematch is PLAYING from 0–0', reRec && reRec.phase === 'PLAYING' && reRec.match.redScore === 0 && reRec.match.blueScore === 0);
  check('no rematch mid-match', !(await new Promise((r) => host.emit('host:rematch', {}, r))).ok);
  const rRematch = await ask(p2, 'player:reaction', { index: 0 });
  check('reactions close again once the rematch starts', rRematch && !rRematch.ok && rRematch.reason === 'phase-closed');

  // Reset returns everyone to the lobby.
  await new Promise((r) => host.emit('host:reset', {}, r));
  await wait(40);

  // Hub (host:leave) puts the mute back to its default.
  await ask(host, 'host:setReactionsMuted', { muted: true });
  await ask(host, 'host:leave', {});
  const authBack = await ask(host, 'host:auth', {});
  check('host:leave resets reactions to unmuted', authBack && authBack.ok && authBack.reactionsMuted === false);

  [host, p1, p2].forEach((s) => s.close());
  console.log('\n' + (failures ? (failures + ' FAILURE(S)') : 'ALL PASSED'));
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
