'use strict';
// Socket-flow test for Bean Run against a running server (ER_URL to override).
const { io } = require('socket.io-client');
const BASE = process.env.ER_URL || 'http://localhost:3000';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ask = (s, ev, p) => new Promise((r) => s.emit(ev, p || {}, r));
let fails = 0;
const check = (name, ok) => { console.log((ok ? '  ✓ ' : '  ✗ FAIL ') + name); if (!ok) fails++; };
const socks = [];
async function mk() {
  const s = io(BASE + '/endlessrun', { transports: ['websocket'], forceNew: true });
  socks.push(s);
  await new Promise((r) => s.on('connect', r));
  return s;
}
function log(s, ...evs) { const l = []; evs.forEach((e) => s.on(e, (p) => l.push([e, p]))); return l; }

(async () => {
  for (const p of ['/endlessrun/host', '/endlessrun/join', '/endlessrun/play', '/endlessrun/vendor/three.min.js', '/api/endlessrun/config']) {
    check('GET ' + p, (await fetch(BASE + p)).status === 200);
  }

  // Start from an empty lobby whatever the server was doing before.
  const cleaner = await mk();
  await ask(cleaner, 'host:auth');
  await ask(cleaner, 'host:leave');
  cleaner.close();

  const early = await mk();
  check('join refused without a host', (await ask(early, 'player:join', { playerId: 'x', name: 'X' })).reason === 'host-absent');
  const host = await mk();
  check('host auth', (await ask(host, 'host:auth')).phase === 'LOBBY');
  check('cannot start empty', !(await ask(host, 'host:start')).ok);
  const ps = [];
  for (let i = 1; i <= 4; i++) {
    const s = await mk();
    check('join p' + i, (await ask(s, 'player:join', { playerId: 'p' + i, name: 'Player ' + i })).ok);
    ps.push(s);
  }
  check('5th player refused', (await ask(early, 'player:join', { playerId: 'p5', name: 'Five' })).reason === 'game-full');
  check('player cannot start', (await ask(ps[0], 'host:start')).reason === 'not-host');
  check('map defaults to random', (await ask(host, 'host:auth')).lobby.map === 'random');
  check('unknown map refused', !(await ask(host, 'host:setMap', { map: 'moon' })).ok);
  check('player cannot set the map', !(await ask(ps[0], 'host:setMap', { map: 'lab' })).ok);
  check('map set', (await ask(host, 'host:setMap', { map: 'lab' })).ok);
  check('bad lives refused', !(await ask(host, 'host:setLives', { lives: 'x' })).ok);
  await ask(host, 'host:setLives', { lives: 99 });
  check('lives clamped to 5', (await ask(host, 'host:auth')).lobby.lives === 5);
  check('lives set to 1', (await ask(host, 'host:setLives', { lives: 1 })).ok);
  await ask(host, 'host:kick', { playerId: 'p4' });

  const relay = log(host, 'in', 'jump', 'player:dropped');
  const seen = log(ps[1], 'm:eliminated', 'state:reset');
  const started = await ask(host, 'host:start');
  check('start with 3', started.ok && started.match.roster.length === 3);
  check('chosen map reaches the match', started.match.map === 'lab');
  check('map locked mid-game', !(await ask(host, 'host:setMap', { map: 'temple' })).ok);
  check('kick refused mid-game', !(await ask(host, 'host:kick', { playerId: 'p1' })).ok);
  host.emit('host:runStart', {});
  ps[0].emit('in', { d: 1 });
  await wait(80);
  check('input ignored in countdown', relay.length === 0);
  check('reaction refused in countdown', (await ask(ps[0], 'player:reaction', { index: 1 })).reason === 'phase-closed');
  host.emit('host:play', {});
  await wait(50);
  ps[0].emit('in', { d: 0.5 }); ps[0].emit('jump', {}); ps[0].emit('in', { d: 'x' }); ps[0].emit('in', {});
  await wait(80);
  check('steer + jump relayed, junk dropped', relay.length === 2 && relay[0][1].d === 0.5 && relay[1][1].id === 'p1');
  host.emit('host:pause', {});
  await wait(40);
  ps[0].emit('jump', {});
  await wait(60);
  check('input ignored while paused', relay.length === 2);
  host.emit('host:resume', {});
  await wait(40);

  ps[2].close();
  await wait(80);
  check('host told about the drop', relay.some((r) => r[0] === 'player:dropped' && r[1].id === 'p3'));
  const back = await mk();
  const rc = await ask(back, 'player:reconnect', { playerId: 'p3' });
  check('dropped player keeps the seat', rc.ok && rc.match.roster.length === 3 && rc.match.phase === 'PLAYING');

  host.emit('host:eliminated', { id: 'p1', score: 321.7, place: 3 });
  await wait(60);
  ps[0].emit('jump', {});
  await wait(60);
  check('eliminated player has no controls', relay.filter((r) => r[0] === 'jump').length === 1);
  check('elimination broadcast', seen.some((e) => e[0] === 'm:eliminated' && e[1].id === 'p1' && e[1].score === 321 && e[1].place === 3));
  const outBack = await mk();
  check('reconnect while out restores the result', (await ask(outBack, 'player:reconnect', { playerId: 'p1' })).match.results.p1.place === 3);

  const hits = log(ps[1], 'm:lifeLost');
  host.emit('host:lifeLost', { id: 'p2' });
  await wait(50);
  check('life lost reaches that player', hits.length === 1);
  const end = await ask(host, 'host:matchEnd', { winnerIds: ['p2'], results: { p2: { score: 500, place: 1 }, p1: { score: 9, place: 1 } } });
  check('match end returns best score', end.ok && end.best === 500);
  check('reaction allowed on results', (await ask(ps[1], 'player:reaction', { index: 2 })).ok);
  check('reaction cooldown', (await ask(ps[1], 'player:reaction', { index: 2 })).reason === 'cooldown');
  check('phone play-again refused with several players', !(await ask(ps[1], 'player:again')).ok);
  const h2 = await mk();
  const ha = await ask(h2, 'host:auth');
  check('refreshed host sees final', ha.phase === 'FINAL' && ha.match.winnerIds[0] === 'p2' && ha.match.results.p1.score === 321);
  h2.close();
  const again = await ask(host, 'host:rematch');
  check('rematch keeps players, clears results', again.ok && again.match.roster.length === 3 && Object.keys(again.match.results).length === 0);

  await ask(host, 'host:leave');
  await wait(60);
  check('leaving resets the phones', seen.some((e) => e[0] === 'state:reset'));
  const st = await ask(early, 'query:status');
  check('host absent + empty lobby', !st.hostPresent && st.phase === 'LOBBY' && st.total === 0);
  const fresh = (await ask(host, 'host:auth')).lobby;
  check('defaults restored', fresh.lives === 3 && fresh.map === 'random');
  // Solo: the only player can restart from their phone, once the run is over.
  const solo = await mk();
  await ask(solo, 'player:join', { playerId: 's1', name: 'Solo' });
  await ask(host, 'host:start');
  host.emit('host:play', {});
  check('solo play-again refused mid-run', !(await ask(solo, 'player:again')).ok);
  await ask(host, 'host:matchEnd', { winnerIds: ['s1'], results: { s1: { score: 42, place: 1 } } });
  const askHost = log(host, 'host:again');
  check('solo play-again reaches the host', (await ask(solo, 'player:again')).ok && (await wait(50), askHost.length === 1));

  await ask(host, 'host:leave');
  socks.forEach((s) => s.close());
  console.log(fails ? `\n${fails} FAILED` : '\nAll passed');
  process.exit(fails ? 1 : 0);
})();
