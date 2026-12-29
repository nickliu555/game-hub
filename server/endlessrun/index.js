'use strict';

const path = require('path');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { Game, PHASES, MAX_PLAYERS } = require('./game');

const HOST_ROOM = 'hosts';
const PLAYER_ROOM = 'players';
const INACTIVITY_RESET_MS = 60 * 60 * 1000;
const HOST_GRACE_MS = 15000;
const REACTION_COUNT = 6;
const REACTION_COOLDOWN_MS = 5000;

/**
 * Mount Bean Run: a thin input relay + lobby manager (the run itself is
 * simulated on the host browser). Reuses the hub's single shared Socket.IO
 * server — a second one would crash on the first WebSocket upgrade.
 */
function mountEndlessRun(app, httpServer, opts) {
  const getPublicBaseUrl = (opts && opts.getPublicBaseUrl) || (() => '');
  const game = new Game();
  let hostCount = 0;
  let lastHostSeenAt = 0;
  let hostGraceTimer = null;
  let hostLeftIntentionally = false;
  let reactionsMuted = false;
  const lastReactionAt = new Map();

  if (!httpServer._triviaIo) httpServer._triviaIo = new Server(httpServer, { cors: { origin: '*' } });
  const ns = httpServer._triviaIo.of('/endlessrun');

  function isHostPresent() {
    if (hostLeftIntentionally) return false;
    if (hostCount > 0) return true;
    return lastHostSeenAt > 0 && (Date.now() - lastHostSeenAt) < HOST_GRACE_MS;
  }
  function emitHostPresence(present) { ns.emit('state:hostPresence', { present: !!present }); }
  function broadcastLobby() { ns.emit('state:lobby', game.getLobby()); }
  function toPlayers(ev, payload) { ns.to(PLAYER_ROOM).emit(ev, payload || {}); }

  let lastActivity = Date.now();
  function touchActivity() { lastActivity = Date.now(); }
  setInterval(() => {
    if (Date.now() - lastActivity < INACTIVITY_RESET_MS) return;
    game.reset();
    lastReactionAt.clear();
    ns.emit('state:reset');
    broadcastLobby();
    touchActivity();
  }, 60 * 1000).unref();

  // ---------------- Routes ----------------
  const page = (file) => (_req, res) => res.sendFile(path.join(__dirname, '..', '..', 'public', 'endlessrun', file));
  app.get('/endlessrun/host', page('host.html'));
  app.get('/endlessrun/join', page('join.html'));
  app.get('/endlessrun/play', page('player.html'));

  app.get('/api/endlessrun/config', (_req, res) => {
    res.json({ joinUrl: `${getPublicBaseUrl()}/endlessrun/join`, maxPlayers: MAX_PLAYERS });
  });
  app.get('/api/endlessrun/qr', async (req, res) => {
    const url = String(req.query.url || '');
    if (!url || url.length > 500) return res.status(400).send('bad url');
    try {
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 320, color: { dark: '#17324D', light: '#FFFFFF' } });
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'no-store');
      res.send(svg);
    } catch (e) {
      res.status(500).send('qr error');
    }
  });

  // ---------------- Sockets ----------------
  ns.on('connection', (socket) => {
    let role = null;
    let playerId = null;

    socket.on('query:status', (_p, ack) => {
      ack && ack({ hostPresent: isHostPresent(), phase: game.phase, total: game.players.size, capacity: MAX_PLAYERS });
    });

    // ---- Players ----
    function seat(pid) { role = 'player'; playerId = pid; socket.join(PLAYER_ROOM); }

    socket.on('player:join', ({ playerId: pid, name } = {}, ack) => {
      touchActivity();
      if (!isHostPresent()) return ack && ack({ ok: false, reason: 'host-absent' });
      const res = game.addPlayer({ playerId: pid, name, socketId: socket.id });
      if (!res.ok) return ack && ack(res);
      seat(pid);
      ack && ack({ ok: true, player: { id: pid, name: res.player.name }, phase: game.phase });
      broadcastLobby();
    });

    socket.on('player:reconnect', ({ playerId: pid } = {}, ack) => {
      const res = game.reconnectPlayer({ playerId: pid, socketId: socket.id });
      if (!res.ok) return ack && ack(res);
      seat(pid);
      ack && ack({
        ok: true, player: { id: pid, name: res.player.name }, phase: game.phase,
        hostPresent: isHostPresent(), reactionsMuted, lobby: game.getLobby(),
        match: game.phase === PHASES.LOBBY ? null : game.getMatchMeta(),
      });
      broadcastLobby();
    });

    socket.on('in', (msg) => {
      if (role !== 'player' || !game.controlsActive(playerId)) return;
      const d = Number(msg && msg.d);
      if (!Number.isFinite(d)) return;
      ns.to(HOST_ROOM).emit('in', { id: playerId, d: Math.max(-1, Math.min(1, d)) });
    });
    socket.on('jump', () => {
      if (role !== 'player' || !game.controlsActive(playerId)) return;
      ns.to(HOST_ROOM).emit('jump', { id: playerId });
    });

    socket.on('player:again', (_p, ack) => {
      const ok = role === 'player' && isHostPresent() && game.canPlayAgain(playerId);
      if (ok) ns.to(HOST_ROOM).emit('host:again');
      if (typeof ack === 'function') ack({ ok });
    });

    socket.on('player:reaction', ({ index } = {}, ack) => {
      const fail = (reason, extra) => ack && ack(Object.assign({ ok: false, reason }, extra));
      if (role !== 'player' || !game.players.has(playerId)) return fail('not-joined');
      if (!isHostPresent()) return fail('host-absent');
      if (!Number.isInteger(index) || index < 0 || index >= REACTION_COUNT) return fail('bad-index');
      if (!game.reactionsOpen()) return fail('phase-closed');
      if (reactionsMuted) return fail('muted');
      const since = Date.now() - (lastReactionAt.get(playerId) || 0);
      if (since < REACTION_COOLDOWN_MS) return fail('cooldown', { retryInMs: REACTION_COOLDOWN_MS - since });
      lastReactionAt.set(playerId, Date.now());
      ack && ack({ ok: true });
      ns.to(HOST_ROOM).emit('host:reaction', { index, id: playerId });
    });

    // ---- Host ----
    socket.on('host:auth', (_p, ack) => {
      const wasAbsent = !isHostPresent();
      if (role !== 'host') hostCount += 1;
      role = 'host';
      socket.join(HOST_ROOM);
      if (hostGraceTimer) { clearTimeout(hostGraceTimer); hostGraceTimer = null; }
      hostLeftIntentionally = false;
      lastHostSeenAt = Date.now();
      if (wasAbsent) emitHostPresence(true);
      ack && ack({
        ok: true, phase: game.phase, lobby: game.getLobby(), reactionsMuted,
        match: game.phase === PHASES.LOBBY ? null : game.getMatchMeta(),
      });
    });

    /** Register a host-only event; anyone else is refused. */
    function onHost(ev, fn) {
      socket.on(ev, (p, ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        if (role !== 'host') return reply({ ok: false, reason: 'not-host' });
        fn(p || {}, reply);
      });
    }

    onHost('host:setMap', ({ map }, ack) => { ack(game.setMap(map)); broadcastLobby(); });
    onHost('host:setLives', ({ lives }, ack) => { ack(game.setLives(lives)); broadcastLobby(); });
    onHost('host:setReactionsMuted', ({ muted }, ack) => {
      reactionsMuted = !!muted;
      ack({ ok: true, reactionsMuted });
      ns.emit('state:reactionsMuted', { muted: reactionsMuted });
    });
    onHost('host:kick', ({ playerId: pid }, ack) => {
      const res = game.kick(pid);
      if (!res.ok) return ack(res);
      if (res.player.socketId) ns.to(res.player.socketId).emit('player:rejected', { reason: 'kicked' });
      ack({ ok: true });
      broadcastLobby();
    });

    function begin(res, ack) {
      touchActivity();
      if (!res.ok) return ack(res);
      const meta = game.getMatchMeta();
      ack({ ok: true, match: meta });
      ns.emit('m:start', meta);
    }
    onHost('host:start', (_p, ack) => begin(game.startMatch(), ack));
    onHost('host:rematch', (_p, ack) => begin(game.rematch(), ack));

    onHost('host:runStart', () => {
      touchActivity();
      if (game.runStart()) toPlayers('m:runStart');
    });
    onHost('host:countdown', ({ n }) => toPlayers('m:countdown', { n }));
    onHost('host:play', () => { if (game.play()) toPlayers('m:play'); });
    onHost('host:pause', () => { touchActivity(); game.setPaused(true); toPlayers('m:pause'); });
    onHost('host:resumeCount', ({ n }) => toPlayers('m:resumeCount', { n: Math.max(0, Math.min(9, n | 0)) }));
    onHost('host:resume', () => { touchActivity(); game.setPaused(false); toPlayers('m:resume'); });
    onHost('host:lifeLost', ({ id }) => {
      const p = game.players.get(id);
      if (p && p.socketId) ns.to(p.socketId).emit('m:lifeLost');
    });
    onHost('host:eliminated', (p) => {
      touchActivity();
      const res = game.eliminate(p);
      if (res) toPlayers('m:eliminated', Object.assign({ id: p.id }, res));
    });
    onHost('host:matchEnd', (p, ack) => {
      if (!game.matchEnd(p)) return ack({ ok: false });
      ack({ ok: true, best: game.best });
      toPlayers('m:end', game.getMatchMeta());
    });

    onHost('host:reset', (_p, ack) => {
      game.reset(game.phase !== PHASES.LOBBY);
      lastReactionAt.clear();
      ack({ ok: true });
      ns.emit('state:reset');
      broadcastLobby();
    });
    onHost('host:leave', (_p, ack) => {
      game.reset();
      lastReactionAt.clear();
      reactionsMuted = false;
      ns.except(HOST_ROOM).emit('state:reset');
      hostLeftIntentionally = true;
      if (hostGraceTimer) { clearTimeout(hostGraceTimer); hostGraceTimer = null; }
      emitHostPresence(false);
      ack({ ok: true });
    });

    socket.on('disconnect', () => {
      if (role === 'player') {
        // Only if this socket still owns the seat: a fast reload may have replaced it.
        if (game.markDisconnected(socket.id)) {
          broadcastLobby();
          ns.to(HOST_ROOM).emit('player:dropped', { id: playerId });
        }
      } else if (role === 'host') {
        hostCount = Math.max(0, hostCount - 1);
        lastHostSeenAt = Date.now();
        if (hostCount === 0) {
          if (hostGraceTimer) clearTimeout(hostGraceTimer);
          hostGraceTimer = setTimeout(() => {
            hostGraceTimer = null;
            if (!isHostPresent()) emitHostPresence(false);
          }, HOST_GRACE_MS + 50);
        }
      }
    });
  });
}

module.exports = mountEndlessRun;
