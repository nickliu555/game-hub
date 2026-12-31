'use strict';

const path = require('path');
const QRCode = require('qrcode');
const { Game, PHASES, MAX_PLAYERS } = require('./game');

module.exports = function mountBalloonKart(app, httpServer, { getPublicBaseUrl }) {
  const game = new Game();
  const ns = httpServer._triviaIo.of('/balloonkart');
  const HOST = 'hosts';
  const grace = 15000;
  let hostPresent = false, intentionallyLeft = false, graceTimer, muted = false, activity = Date.now();
  const reactions = new Map();
  const presence = (present) => { hostPresent = present; ns.emit('state:hostPresence', { present }); };
  const lobby = () => ns.emit('state:lobby', game.lobby());
  const replyPlayer = (p) => ({
    ok: true, player: { id: p.id, name: p.name, color: p.color }, hostPresent, muted,
    phase: game.phase, state: phoneState(p.id, Date.now()),
  });
  function phoneState(id, now) {
    const k = game.kart(id), winner = game.kart(game.winnerId), counting = game.phase === PHASES.COUNTDOWN && now >= game.countAt;
    return {
      phase: game.phase, count: counting ? Math.max(1, Math.ceil((game.goAt - now) / 1000)) : 0, max: game.config.balloons,
      balloons: k ? k.balloons : 0, pops: k ? k.pops : 0, place: k ? k.place : 0, item: k ? k.item : null, rolling: !!k && k.rollUntil > now,
      active: k && k.overUntil > now ? 'overdrive' : k && k.shieldUntil > now ? 'shield' : null,
      winner: winner ? { id: winner.id, name: winner.name, color: winner.color } : null,
    };
  }
  /** Phones only hear about what changed for them. */
  const told = new Map();
  function tellPhones(now) {
    for (const p of game.players.values()) {
      if (!p.socketId) continue;
      const state = phoneState(p.id, now), key = p.socketId + JSON.stringify(state);
      if (told.get(p.id) === key) continue;
      told.set(p.id, key); ns.to(p.socketId).emit('match:phone', state);
    }
  }
  function broadcast(now) { ns.to(HOST).emit('match:state', game.snapshot(now)); tellPhones(now); }
  function reset(keepConfig) { game.reset(keepConfig); reactions.clear(); told.clear(); activity = Date.now(); if (!keepConfig) muted = false; }

  for (const [route, file] of [['host', 'host'], ['join', 'join'], ['play', 'player']]) {
    app.get(`/balloonkart/${route}`, (_req, res) => res.sendFile(path.join(__dirname, '../../public/balloonkart', `${file}.html`)));
  }
  app.get('/api/balloonkart/config', (_req, res) => res.json({ joinUrl: `${getPublicBaseUrl()}/balloonkart/join`, maxPlayers: MAX_PLAYERS }));
  app.get('/api/balloonkart/qr', async (req, res) => {
    const url = req.query.url;
    if (typeof url !== 'string' || !url || url.length > 500) return res.status(400).send('bad url');
    try {
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 320 });
      res.type('svg').set('Cache-Control', 'no-store').send(svg);
    } catch (error) {
      console.error('Balloon Kart QR generation failed:', error);
      res.status(500).send('qr error');
    }
  });

  let previous = Date.now(), nextFrame = 0, lastPhase;
  setInterval(() => {
    const now = Date.now(), dt = (now - previous) / 1000;
    previous = now;
    if (now - activity > 3600000) { reset(); ns.emit('state:reset'); lobby(); return; }
    if (game.phase === PHASES.LOBBY || game.phase === PHASES.FINAL) return;
    game.step(now, dt);
    const events = game.events.splice(0);
    if (events.length) ns.to(HOST).emit('match:cues', { t: now, list: events });
    if (game.phase !== lastPhase || now >= nextFrame) {
      const hosts = ns.to(HOST);
      (game.phase === lastPhase ? hosts.volatile : hosts).emit('match:state', game.snapshot(now));
      nextFrame = now + 22;
    }
    tellPhones(now);
    lastPhase = game.phase;
  }, 1000 / 60).unref();

  ns.on('connection', (socket) => {
    let role, id;
    const ownsSeat = () => role === 'player' && game.players.get(id)?.socketId === socket.id;
    const on = (event, fn) => socket.on(event, (payload, ack) => fn(payload && typeof payload === 'object' ? payload : {}, typeof ack === 'function' ? ack : () => {}));
    const host = (event, fn) => on(event, (p, ack) => role === 'host' ? fn(p, ack) : ack({ ok: false, reason: 'not-host' }));

    on('query:status', (_p, ack) => ack({ hostPresent, phase: game.phase, total: game.players.size, capacity: MAX_PLAYERS }));
    on('player:join', (p, ack) => {
      if (role || !hostPresent) return ack({ ok: false, reason: role ? 'already-joined' : 'host-absent' });
      const result = game.join(p.playerId, p.name, socket.id);
      if (!result.ok) return ack(result);
      role = 'player'; id = result.player.id; activity = Date.now();
      ack(result); lobby();
    });
    on('player:reconnect', (p, ack) => {
      const player = game.players.get(p.playerId);
      if (!player || player.isBot || role === 'host' || (role === 'player' && id !== p.playerId)) return ack({ ok: false, reason: 'not-joined' });
      player.socketId = socket.id; role = 'player'; id = player.id;
      game.release(id);
      ack(replyPlayer(player)); lobby();
    });
    on('in', (p) => { if (ownsSeat()) game.input(id, p); });
    on('item', () => { if (ownsSeat()) game.use(game.kart(id), Date.now()); });
    on('player:reaction', ({ index }, ack) => {
      if (!ownsSeat() || !hostPresent) return ack({ ok: false, reason: 'not-joined' });
      if (game.phase !== PHASES.LOBBY && game.phase !== PHASES.FINAL) return ack({ ok: false, reason: 'phase-closed' });
      if (muted || !Number.isInteger(index) || index < 0 || index > 5) return ack({ ok: false, reason: muted ? 'muted' : 'bad-index' });
      const now = Date.now(), retryInMs = (reactions.get(id) || 0) + 5000 - now;
      if (retryInMs > 0) return ack({ ok: false, reason: 'cooldown', retryInMs });
      reactions.set(id, now); ns.to(HOST).emit('host:reaction', { index, id }); ack({ ok: true });
    });

    on('host:auth', (_p, ack) => {
      if (role === 'player') return ack({ ok: false, reason: 'not-host' });
      role = 'host'; socket.join(HOST);
      intentionallyLeft = false; clearTimeout(graceTimer); activity = Date.now();
      if (!hostPresent) presence(true);
      ack({ ok: true, lobby: game.lobby(), muted, state: game.snapshot(Date.now()) });
    });
    host('host:addBot', (_p, ack) => {
      const res = game.addBot();
      activity = Date.now(); ack(res);
      if (res.ok) lobby();
    });
    host('host:config', (p, ack) => {
      const res = game.setConfig(p);
      activity = Date.now(); ack(res); lobby();
    });
    host('host:kick', ({ playerId }, ack) => {
      const player = game.players.get(playerId);
      if (game.phase !== PHASES.LOBBY || !player) return ack({ ok: false, reason: 'kick-unavailable' });
      game.players.delete(playerId); reactions.delete(playerId);
      if (player.socketId) ns.to(player.socketId).emit('player:rejected', { reason: 'kicked' });
      ack({ ok: true }); lobby();
    });
    host('host:setReactionsMuted', (p, ack) => {
      muted = !!p.muted; ns.emit('state:reactionsMuted', { muted }); ack({ ok: true });
    });
    for (const [event, again] of [['host:start', false], ['host:rematch', true]]) {
      host(event, (_p, ack) => {
        const now = Date.now();
        if (!game.start(now, again)) return ack({ ok: false, reason: 'cannot-start' });
        activity = now; ack({ ok: true }); lobby(); broadcast(now);
      });
    }
    // Back from a match the settings stay; resetting from the lobby clears them too.
    host('host:reset', (_p, ack) => { reset(game.phase !== PHASES.LOBBY); ns.emit('state:reset'); ns.emit('state:reactionsMuted', { muted }); lobby(); ack({ ok: true }); });
    host('host:leave', (_p, ack) => {
      reset(); ns.except(HOST).emit('state:reset');
      intentionallyLeft = true; clearTimeout(graceTimer); presence(false); lobby();
      ack({ ok: true });
    });
    socket.on('disconnect', () => {
      if (ownsSeat()) {
        game.players.get(id).socketId = null;
        game.release(id);
        lobby();
      }
      if (role === 'host' && !intentionallyLeft && !ns.adapter.rooms.get(HOST)?.size) {
        clearTimeout(graceTimer);
        graceTimer = setTimeout(() => presence(false), grace);
      }
    });
  });
};
