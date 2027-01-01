'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const net = require('node:net');
const { io } = require('socket.io-client');
const { Game, PHASES, ROUND_MS, ROLL_MS, SAFE_MS } = require('../server/balloonkart/game');
const Arena = require('../public/balloonkart/js/arena');
const { START_LEAD_MS } = require('../server/lead');

const FRAME = 1000 / 60;
/** A round under way with two people in it, and a clock to move it along. */
function match(config = {}) {
  const game = new Game(), clock = { t: 5000 };
  assert(game.join('p1', 'Ann', 's1').ok); assert(game.join('p2', 'Bob', 's2').ok);
  assert(game.setConfig(config).ok); assert(game.start(clock.t));
  const run = (ms) => { const seen = []; for (const end = clock.t + ms; clock.t < end && game.phase !== PHASES.FINAL;) { clock.t += FRAME; game.step(clock.t, FRAME / 1000); seen.push(...game.events.splice(0)); } return seen; };
  run(game.goAt - clock.t + FRAME);
  assert.equal(game.phase, PHASES.PLAYING);
  const [a, b] = game.karts;
  const put = (k, x, z, angle = 0) => Object.assign(k, { x, z, y: Arena.height(x, z), a: angle, vx: 0, vz: 0, vy: 0, yaw: 0, air: false, speed: 0 });
  game.boxes = [];
  return { game, clock, run, a, b, put };
}

function engine() {
  {
    const game = new Game();
    assert(game.join('p1', 'Ann', 's1').ok);
    assert.equal(game.start(0), false, 'one kart is not a battle');
    assert(game.addBot().ok);
    assert.equal(game.lobby().players[1].isBot, true);
    assert.equal(game.join('cpu-7', 'Sneaky', 's').ok, false, 'a phone cannot pose as a CPU');
    game.addBot(); game.addBot();
    assert.equal(game.addBot().reason, 'game-full');
    for (const bad of [{ balloons: 0 }, { balloons: 6 }, { balloons: 2.5 }, { cpuLevel: 'toString' }]) assert.equal(game.setConfig(bad).ok, false);
    assert(game.setConfig({ balloons: 5, cpuLevel: 'hard' }).ok);
    assert(game.start(1000));
    assert(game.karts.every((k) => k.balloons === 5));
    assert.equal(game.snapshot(1000).count, 0, 'no number while the lobby is still flying away');
    assert.equal(game.snapshot(1000 + START_LEAD_MS).count, 3);
    assert.equal(game.setConfig({ balloons: 1 }).ok, false, 'settings are locked during a match');
    game.reset(true); assert.equal(game.config.balloons, 5); game.reset(); assert.equal(game.config.balloons, 3);
  }
  {
    const { game, run, a, b, put } = match();
    put(b, 36, 30); put(a, -35, -20, 0);
    run(500); assert(Math.abs(a.speed) < 0.1, 'karts wait for the gas');
    game.input('p1', { g: 1 }); run(900); const quick = a.speed; assert(quick > 10, 'gas drives forward');
    game.input('p1', { g: 0, b: 1 }); run(250); assert(a.speed < quick - 6 && a.speed >= 0, 'the brake slows it first');
    run(900); assert(a.speed < -5, 'then backs it up');
    const heading = a.a; game.input('p1', { d: 1 }); run(300); assert(a.a > heading, 'steering flips in reverse');
    game.release('p1'); put(a, -35, -20, 0); game.input('p1', { d: 1, g: 1 }); run(900); assert(a.a < -0.3, 'right on the stick turns right');
  }
  {
    const { game, run, a, b, put } = match();
    put(b, 36, 30); put(a, 9, 32, 0); game.input('p1', { g: 1 }); run(1500);
    assert(a.z < 42 && a.y < 0.1, 'a deck wall stops a kart');
    put(a, 32, 49, -Math.PI / 2); run(1900); assert(a.y > 2.9, 'its ramp leads up to it');
    put(a, 36, 0, -Math.PI / 2); let top = 0, flew = false; for (let i = 0; i < 130; i++) { run(FRAME); top = Math.max(top, a.y); flew = flew || a.air; }
    assert(flew && top > 2.4, 'a gold ramp launches it');
  }
  {
    const { game, clock, run, a, b, put } = match();
    game.boxes = [{ x: -35, z: -20, y: 0, ready: 0 }];
    put(b, 36, 30); put(a, -35, -20);
    assert(run(50).some((e) => e.type === 'pickup')); assert(a.item);
    assert.equal(game.use(a, clock.t), false, 'not while it is still rolling');
    assert(run(ROLL_MS + 40).some((e) => e.type === 'ready')); assert.equal(game.use(a, clock.t), true); assert.equal(a.item, null);
  }
  {
    const { game, clock, run, a, b, put } = match({ balloons: 2 });
    const fire = (item, gap) => { put(a, -35, -26); put(b, -35, -26 + gap); a.item = item; assert(game.use(a, clock.t)); return run(1500); };
    const hit = fire('disc', 8).find((e) => e.type === 'pop');
    assert.deepEqual({ ...hit }, { type: 'pop', id: 'p2', by: 'p1', how: 'disc', left: 1, out: false });
    fire('disc', 8); assert.equal(b.balloons, 1, 'a flashing kart cannot be hit again');
    run(SAFE_MS);
    b.overUntil = clock.t + 1600; fire('disc', 8); assert.equal(b.balloons, 1, 'nothing gets through Spike Armor');
    run(200); const blast = fire('bomb', 13); assert(blast.some((e) => e.type === 'boom'));
    assert(blast.some((e) => e.type === 'pop' && e.how === 'bomb' && e.out));
    assert.equal(game.phase, PHASES.FINAL); assert.equal(game.winnerId, 'p1'); assert.deepEqual([a.place, b.place, a.pops], [1, 2, 2]);
    assert(game.start(clock.t, true)); assert.equal(game.snapshot(clock.t).count, 3, 'a rematch counts at once'); assert.equal(game.karts[1].balloons, 2);
  }
  {
    // A Blast Orb goes off as it lands and burns on, but never takes two balloons off one kart.
    const { game, clock, run, a, b, put } = match();
    const drop = (x) => { b.safeUntil = 0; b.balloons = 3; put(a, -35, -20); put(b, x, -20); game.shots = [{ id: 1, owner: a.id, type: 'bomb', x: -35, z: -20, y: 1, vx: 0, vz: 0, vy: 0, until: clock.t + 6000 }]; };
    const pops = (events) => events.filter((e) => e.type === 'pop').length;
    drop(-27); const first = run(200); assert(first.some((e) => e.type === 'boom') && pops(first) === 1, 'it explodes the moment it lands');
    let more = []; for (let i = 0; i < 40; i++) { put(b, -32, -20); more = more.concat(run(50)); }
    assert(more.some((e) => e.type === 'erupt') && !pops(more) && b.balloons === 2, 'one bomb, one balloon, even parked in the fire'); assert.equal(a.balloons, 3, 'your own fire is safe');
    drop(-15); assert.equal(pops(run(1000)), 0); put(b, -30, -20); assert.equal(pops(run(100)), 1, 'driving into it later still counts');
    drop(-15); run(Arena.ORB.ms + 200); put(b, -30, -20); assert.equal(pops(run(500)), 0, 'then it burns out'); assert.equal(game.shots.length, 0);
  }
  {
    // Soft lock-on: small misses are put right, bigger ones and dodges aren't, and CPUs get no help.
    const { game, clock, run, a, b, put } = match({ balloons: 5 });
    const shoot = (item, angle, { gap = 20, swerve = 0, cpu = false, drift = 0 } = {}) => {
      b.safeUntil = 0; put(a, -35, -20, angle * Math.PI / 180); put(b, -35, -20 + gap, Math.PI / 2); b.vx = drift; b.speed = drift;
      a.item = item; a.cpu = cpu; const aim = game.findAim(a, item, clock.t); assert(game.use(a, clock.t)); a.cpu = false;
      if (swerve) { b.x += swerve; }
      return { aim, hit: run(1400).some((e) => e.type === 'pop') };
    };
    assert.deepEqual([shoot('disc', 8).hit, shoot('disc', 8, { cpu: true }).hit], [true, false], 'a near miss is nudged on target, for people only');
    const wide = shoot('disc', 14); assert(wide.aim && !wide.aim.on && !wide.hit, 'a wide one shows open brackets and misses');
    assert.equal(shoot('disc', 25).aim, null, 'and past that there is no reticle');
    const dodge = shoot('disc', 0, { swerve: 5 }); assert(dodge.aim.on && !dodge.hit, 'a locked shot can still be dodged');
    const orb = shoot('bomb', 3, { gap: 15 }); assert(orb.aim.on && orb.hit, 'an orb is thrown a touch further to reach');
    assert.equal(shoot('bomb', 0, { gap: 27 }).aim.on, false, 'but not from anywhere');
    put(a, 9, 32); put(b, 9, 47); assert.equal(game.findAim(a, 'disc', clock.t + 9000), null, 'no locking on through a wall');
  }
  {
    const { game, clock, run, a, b, put } = match();
    put(a, -35, -20); put(b, -35, -16); a.overUntil = clock.t + 3000; game.input('p1', { g: 1 });
    assert(run(600).some((e) => e.type === 'pop' && e.how === 'spikes' && e.by === 'p1'), 'ramming with Spike Armor pops');
  }
  {
    const { game, run, a, b, put } = match();
    put(a, -35, -20); put(b, 36, 30); b.balloons = 2; run(ROUND_MS + 100);
    assert.equal(game.phase, PHASES.FINAL); assert.equal(game.winnerId, 'p1', 'most balloons wins on time');
  }
  {
    // CPUs alone can always finish a round, wherever they start and however they're set.
    for (const cpuLevel of ['easy', 'normal', 'hard']) {
      const game = new Game(); game.join('p1', 'Ann', 's1'); game.addBot(); game.addBot(); game.setConfig({ cpuLevel }); game.start(0);
      let t = 0, pops = 0; while (game.phase !== PHASES.FINAL && t < ROUND_MS + 9000) { t += FRAME; game.step(t, FRAME / 1000); pops += game.events.splice(0).filter((e) => e.type === 'pop').length; }
      assert.equal(game.phase, PHASES.FINAL); assert(pops > 0, `${cpuLevel} CPUs land hits`);
      assert(game.karts.every((k) => Number.isFinite(k.x + k.y + k.z) && Arena.inside(k.x, k.z, 0)), 'and nobody leaves the arena');
    }
  }
  console.log('Engine: CPUs, settings, pedals, ramps, weapons, lock-on, protection, knockouts and finishing passed.');
}

function event(socket, name, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off(name, receive); reject(new Error(`Timed out waiting for ${name}`)); }, 8000);
    function receive(payload) {
      if (!predicate(payload)) return;
      clearTimeout(timer); socket.off(name, receive); resolve(payload);
    }
    socket.on(name, receive);
  });
}

async function integration() {
  const reserve = net.createServer().listen(0);
  await once(reserve, 'listening');
  const { port } = reserve.address();
  await new Promise(resolve => reserve.close(resolve));
  const base = `http://localhost:${port}`;
  const server = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  const sockets = [];
  const ask = (s, name, p = {}) => s.timeout(4000).emitWithAck(name, p);
  async function connect() {
    const s = io(`${base}/balloonkart`, { forceNew: true, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    await event(s, 'connect');
    return s;
  }
  try {
    const start = Date.now();
    for (;;) {
      if (server.exitCode !== null || Date.now() - start > 8000) throw new Error('Test server did not start');
      try { if ((await fetch(`${base}/api/balloonkart/config`)).ok) break; }
      catch (err) { if (!['ECONNREFUSED', 'ECONNRESET'].includes(err.cause?.code)) throw err; }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    for (const route of ['/host', '/join', '/play']) assert.equal((await fetch(`${base}/balloonkart${route}`)).status, 200);
    const host = await connect(), unseated = await connect();
    assert.equal((await ask(unseated, 'player:join', { playerId: 'p0', name: 'Late' })).reason, 'host-absent');
    assert.equal((await ask(host, 'host:auth')).lobby.total, 0);
    assert.equal((await ask(host, 'host:start')).ok, false);
    assert((await ask(host, 'host:addBot')).ok);
    const cpu = (await ask(host, 'host:auth')).lobby.players[0];
    assert.equal(cpu.isBot, true);
    assert.equal((await ask(unseated, 'player:reconnect', { playerId: cpu.id })).ok, false, 'nobody can take over a CPU');
    assert((await ask(host, 'host:kick', { playerId: cpu.id })).ok);
    assert((await ask(host, 'host:config', { balloons: 4 })).ok);
    const players = [];
    for (let i = 1; i <= 4; i++) {
      const s = await connect();
      const res = await ask(s, 'player:join', { playerId: `p${i}`, name: `${i}${'W'.repeat(30)}` });
      assert.equal(res.player.name.length, 18);
      players.push(s);
    }
    assert.equal((await ask(unseated, 'player:join', { playerId: 'p5', name: 'Extra' })).reason, 'game-full');
    for (const e of ['host:start', 'host:addBot', 'host:config']) assert.equal((await ask(players[0], e)).reason, 'not-host');
    const matchStart = event(host, 'match:state', s => s.phase === PHASES.COUNTDOWN);
    const firstCount = event(host, 'match:state', s => s.count === 3);
    const play = event(host, 'match:state', s => s.phase === PHASES.PLAYING);
    const before = Date.now();
    assert((await ask(host, 'host:start')).ok);
    const initial = await matchStart;
    assert.equal(initial.karts.length, 4);
    assert.equal(initial.count, 0);
    assert.equal((await ask(host, 'host:kick', { playerId: 'p1' })).ok, false);
    assert.equal((await ask(players[0], 'player:reaction', { index: 1 })).reason, 'phase-closed');
    assert.equal((await firstCount).count, 3);
    assert(Date.now() - before >= START_LEAD_MS - 30);
    const playing = await play, a = playing.karts[0];
    players[0].emit('in', { d: 1, g: 1 });
    const turned = await event(host, 'match:state', s => s.karts[0].a < a.a - 0.2 && s.karts[0].speed > 1);
    assert.notEqual(turned.karts[0].x, a.x);
    players[0].close();
    const replacement = await connect(), reconnect = await ask(replacement, 'player:reconnect', { playerId: 'p1' });
    assert.equal(reconnect.state.phase, PHASES.PLAYING);
    assert.equal(reconnect.state.balloons, 4);
    host.close();
    const hostBack = await connect(), hostState = await ask(hostBack, 'host:auth');
    assert.equal(hostState.state.phase, PHASES.PLAYING);
    assert.equal(hostState.state.karts.length, 4);
    const reset = event(replacement, 'state:reset'), left = event(replacement, 'state:hostPresence', p => !p.present);
    assert((await ask(hostBack, 'host:leave')).ok);
    await Promise.all([reset, left]);
    const status = await ask(unseated, 'query:status');
    assert.deepEqual(status, { hostPresent: false, phase: PHASES.LOBBY, total: 0, capacity: 4 });
    for (const route of ['/endlessrun/host', '/endlessrun/join', '/endlessrun/play', '/api/games/endlessrun']) {
      assert.equal((await fetch(`${base}${route}`)).status, 404);
    }
    assert.equal((await ask(await connect(), 'host:auth')).lobby.config.balloons, 3, 'Hub puts the settings back');
    console.log('Integration: seat limits, CPUs, settings, countdown, input, reconnect, Hub reset and retired routes passed.');
  } finally {
    for (const s of sockets) s.close();
    if (server.exitCode === null && server.signalCode === null) {
      const exit = once(server, 'exit'); server.kill(); await exit;
    }
  }
}

Promise.resolve().then(engine).then(integration).catch(error => { console.error(error); process.exitCode = 1; });
