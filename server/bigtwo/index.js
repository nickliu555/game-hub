'use strict';

const path = require('path');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const { Game, PHASES, MAX_PLAYERS, MIN_PLAYERS, HAND_COUNTS } = require('./game');
const { BOT_SETTINGS, choosePlay } = require('./bot');

const HOST_ROOM = 'hosts';
const PLAYER_ROOM = 'players';
const INACTIVITY_RESET_MS = 60 * 60 * 1000;
const HOST_GRACE_MS = 15000;
// Mirrors EMOTES in public/bigtwo/js/player.js.
const ALLOWED_EMOTES = new Set(['😀', '😂', '😎', '😭', '😡', '👍', '🔥', '💪', '🎉', '😱']);
// A round on the felt shows emotes as seat bubbles; every other screen floats them.
const BUBBLE_PHASES = new Set([PHASES.PLAY, PHASES.TRICK_END]);
const EMOTE_BUBBLE_COOLDOWN_MS = 2500;
const EMOTE_FLOAT_COOLDOWN_MS = 5 * 1000;

/**
 * Mount Big Two onto the hub's Express app and HTTP server.
 *
 * @param {import('express').Application} app
 * @param {import('http').Server} httpServer
 * @param {Object} opts
 * @param {() => string} opts.getPublicBaseUrl
 */
function mountBigTwo(app, httpServer, opts) {
  const getPublicBaseUrl = (opts && opts.getPublicBaseUrl) || (() => '');

  // ---------------- Game state ----------------
  const game = new Game();
  let hostCount = 0;
  let lastHostSeenAt = 0;
  let hostGraceTimer = null;
  let hostLeftIntentionally = false;

  // CPU think-timer. `botSeq` is bumped on every state change so a timer that
  // was armed for a turn that has since moved on can never fire a play.
  let botTimer = null;
  let botSeq = 0;

  let reactionsMuted = false;
  const nextEmoteAt = new Map();

  function isHostPresent() {
    if (hostLeftIntentionally) return false;
    if (hostCount > 0) return true;
    return lastHostSeenAt > 0 && (Date.now() - lastHostSeenAt) < HOST_GRACE_MS;
  }
  function emitHostPresence(present) {
    ns.emit('state:hostPresence', { present: !!present });
  }

  let lastActivity = Date.now();
  function touchActivity() { lastActivity = Date.now(); }
  setInterval(() => {
    if (Date.now() - lastActivity >= INACTIVITY_RESET_MS) {
      clearBots();
      game.reset();
      ns.emit('state:reset');
      touchActivity();
    }
  }, 60 * 1000).unref();

  // ---------------- Page routes ----------------
  const pub = (f) => path.join(__dirname, '..', '..', 'public', 'bigtwo', f);
  app.get('/bigtwo/host', (_req, res) => res.sendFile(pub('host.html')));
  app.get('/bigtwo/join', (_req, res) => res.sendFile(pub('join.html')));
  app.get('/bigtwo/play', (_req, res) => res.sendFile(pub('player.html')));

  // ---------------- REST endpoints ----------------
  app.get('/api/bigtwo/config', (_req, res) => {
    const base = getPublicBaseUrl();
    res.json({
      joinUrl: `${base}/bigtwo/join`,
      capacity: MAX_PLAYERS,
      minPlayers: MIN_PLAYERS,
      handCounts: HAND_COUNTS,
    });
  });

  app.get('/api/bigtwo/qr', async (req, res) => {
    const url = String(req.query.url || '');
    if (!url || url.length > 500) return res.status(400).send('bad url');
    try {
      const svg = await QRCode.toString(url, {
        type: 'svg', margin: 1, width: 320,
        color: { dark: '#5A0E0E', light: '#FFFFFF' },
      });
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'no-store');
      res.send(svg);
    } catch (e) {
      res.status(500).send('qr error');
    }
  });

  // ---------------- Socket.IO namespace ----------------
  // Reuse the single Socket.IO Server shared by all games (attaching a second
  // Server to the same HTTP server breaks WebSocket upgrades).
  if (!httpServer._triviaIo) {
    httpServer._triviaIo = new Server(httpServer, { cors: { origin: '*' } });
  }
  const io = httpServer._triviaIo;
  const ns = io.of('/bigtwo');

  // ---------------- Broadcast helpers ----------------
  function broadcastLobby() { ns.emit('state:lobby', game.getLobbyPublic()); }

  /**
   * Deal each phone its own hand. One socket at a time — a hand must never ride
   * a broadcast, and the host screen is never a recipient.
   */
  function sendHands(target) {
    for (const p of game.players.values()) {
      if (p.isBot || !p.socketId) continue;
      if (target && p.socketId !== target) continue;
      const priv = game.getPrivateHand(p.id);
      if (priv) ns.to(p.socketId).emit('you:hand', priv);
    }
  }

  function broadcastDeal() { ns.emit('state:deal', game.getDealPublic()); sendHands(); }
  function broadcastTable() { ns.emit('state:table', game.getTablePublic()); sendHands(); }
  function broadcastTrickEnd() { ns.emit('state:trickEnd', game.getTrickEndPublic()); sendHands(); }
  function broadcastHandEnd() { ns.emit('state:handEnd', game.getHandEndPublic()); sendHands(); }
  function broadcastFinal() { ns.emit('state:final', game.getFinalPublic()); sendHands(); }

  /** Push whichever screen the current phase calls for, to everyone. */
  function broadcastPhase() {
    switch (game.phase) {
      case PHASES.LOBBY: broadcastLobby(); break;
      case PHASES.DEAL: broadcastDeal(); break;
      case PHASES.PLAY: broadcastTable(); break;
      case PHASES.TRICK_END: broadcastTrickEnd(); break;
      case PHASES.HAND_END: broadcastHandEnd(); break;
      case PHASES.FINAL: broadcastFinal(); break;
      default: break;
    }
  }

  /** Re-push the current view so a drop dims (and a return un-dims) right away. */
  function broadcastPresence() { broadcastPhase(); }

  /** The current phase's public snapshot, for a reconnecting host or phone. */
  function phaseSnapshot() {
    switch (game.phase) {
      case PHASES.DEAL: return { event: 'state:deal', key: 'deal', data: game.getDealPublic() };
      case PHASES.PLAY: return { event: 'state:table', key: 'table', data: game.getTablePublic() };
      case PHASES.TRICK_END: return { event: 'state:trickEnd', key: 'trickEnd', data: game.getTrickEndPublic() };
      case PHASES.HAND_END: return { event: 'state:handEnd', key: 'handEnd', data: game.getHandEndPublic() };
      case PHASES.FINAL: return { event: 'state:final', key: 'final', data: game.getFinalPublic() };
      default: return null;
    }
  }

  // ---------------- CPU driver ----------------
  function clearBots() {
    if (botTimer) clearTimeout(botTimer);
    botTimer = null;
    botSeq++;
  }

  /**
   * Re-arm the CPU think-timer for whoever currently owes the table an action.
   * Called after every state change, so a timer armed for a turn that has since
   * moved on is discarded. Humans are NEVER driven this way — a dropped phone
   * makes the table wait, it is never auto-played for.
   */
  function syncBots() {
    clearBots();
    const pending = game.pendingBot();
    if (!pending) return;
    const seq = botSeq;
    // Never before the last play has had its time on the board.
    const opening = game.trickNumber === 1 && !game.top;
    const delay = Math.max(
      BOT_SETTINGS.playMs + Math.floor(game.rng() * BOT_SETTINGS.jitterMs) + (opening ? BOT_SETTINGS.openingMs : 0),
      game.lockRemaining() + 100
    );
    botTimer = setTimeout(() => {
      botTimer = null;
      if (seq !== botSeq) return;
      runBot(pending.player);
    }, delay);
    if (botTimer.unref) botTimer.unref();
  }

  /** Broadcast the current phase and re-arm the CPUs. The one way to advance. */
  function pushState() {
    broadcastPhase();
    syncBots();
  }

  function runBot(bot) {
    if (game.phase !== PHASES.PLAY) return;
    const current = game.currentPlayer();
    if (!current || current.id !== bot.id) return;
    const cards = choosePlay(game.botView(bot.id));
    const res = cards
      ? game.playCards({ playerId: bot.id, cards })
      : game.passTurn({ playerId: bot.id });
    if (res.ok) pushState();
  }

  // ---------------- Game → transport hooks ----------------
  game.onDealEnd = pushState;
  game.onTrickEnd = pushState;
  game.onAutoAdvance = pushState;

  // ---------------- Socket handlers ----------------
  ns.on('connection', (socket) => {
    let role = null;
    let playerId = null;

    socket.on('query:status', (_p, ack) => {
      ack && ack({
        hostPresent: isHostPresent(),
        phase: game.phase,
        full: game.players.size >= MAX_PLAYERS,
        capacity: MAX_PLAYERS,
      });
    });

    // ---- Player flows ----
    socket.on('player:join', ({ playerId: pid, name } = {}, ack) => {
      touchActivity();
      if (!pid || typeof pid !== 'string') return ack && ack({ ok: false, reason: 'bad-player-id' });
      if (!isHostPresent()) return ack && ack({ ok: false, reason: 'host-absent' });
      const res = game.addPlayer({ playerId: pid, name, socketId: socket.id });
      if (!res.ok) return ack && ack(res);
      role = 'player';
      playerId = pid;
      socket.join(PLAYER_ROOM);
      ack && ack({
        ok: true,
        player: { id: res.player.id, name: res.player.name },
        hostPresent: isHostPresent(),
        reactionsMuted,
      });
      broadcastLobby();
    });

    socket.on('player:reconnect', ({ playerId: pid } = {}, ack) => {
      if (!pid) return ack && ack({ ok: false, reason: 'bad-player-id' });
      const res = game.reconnectPlayer({ playerId: pid, socketId: socket.id });
      if (!res.ok) return ack && ack(res);
      role = 'player';
      playerId = pid;
      socket.join(PLAYER_ROOM);
      const payload = {
        ok: true,
        player: { id: res.player.id, name: res.player.name, seat: game.seatOf(pid) },
        phase: game.phase,
        hostPresent: isHostPresent(),
        reactionsMuted,
        lobby: game.getLobbyPublic(),
      };
      const snap = phaseSnapshot();
      if (snap) payload[snap.key] = snap.data;
      if (game.phase !== PHASES.LOBBY && game.phase !== PHASES.FINAL) {
        payload.myHand = game.getPrivateHand(pid);
      }
      ack && ack(payload);
      broadcastPresence();
    });

    socket.on('player:play', ({ cards } = {}, ack) => {
      touchActivity();
      if (!playerId) return ack && ack({ ok: false, reason: 'not-joined' });
      const res = game.playCards({ playerId, cards });
      if (!res.ok) {
        ack && ack(res);
        sendHands(socket.id); // resync the phone; its view was stale
        return;
      }
      ack && ack({ ok: true, wentOut: !!res.wentOut });
      pushState();
    });

    socket.on('player:pass', (_p, ack) => {
      touchActivity();
      if (!playerId) return ack && ack({ ok: false, reason: 'not-joined' });
      const res = game.passTurn({ playerId });
      if (!res.ok) {
        ack && ack(res);
        sendHands(socket.id);
        return;
      }
      ack && ack({ ok: true });
      pushState();
    });

    socket.on('player:emote', ({ e } = {}, ack) => {
      if (!playerId) return ack && ack({ ok: false, reason: 'not-joined' });
      if (!isHostPresent()) return ack && ack({ ok: false, reason: 'host-absent' });
      if (typeof e !== 'string' || !ALLOWED_EMOTES.has(e)) return ack && ack({ ok: false, reason: 'bad-emote' });
      if (reactionsMuted) return ack && ack({ ok: false, reason: 'muted' });
      const now = Date.now();
      const kind = BUBBLE_PHASES.has(game.phase) ? 'bubble' : 'float';
      // A cooldown only holds within the kind that set it, so a float never delays the first bubble.
      const last = nextEmoteAt.get(playerId);
      if (last && last.kind === kind && now < last.at) {
        return ack && ack({ ok: false, reason: 'cooldown', retryInMs: last.at - now });
      }
      const cooldownMs = kind === 'bubble' ? EMOTE_BUBBLE_COOLDOWN_MS : EMOTE_FLOAT_COOLDOWN_MS;
      nextEmoteAt.set(playerId, { at: now + cooldownMs, kind });
      ack && ack({ ok: true, kind, cooldownMs });
      ns.to(HOST_ROOM).emit('host:emote', { id: playerId, e, kind });
    });

    // ---- Host flows ----
    function requireHost(ack) {
      if (role !== 'host') { ack && ack({ ok: false, reason: 'not-host' }); return false; }
      return true;
    }

    socket.on('host:auth', (_p, ack) => {
      role = 'host';
      socket.join(HOST_ROOM);
      if (hostGraceTimer) { clearTimeout(hostGraceTimer); hostGraceTimer = null; }
      const wasAbsent = !isHostPresent();
      hostLeftIntentionally = false;
      hostCount += 1;
      lastHostSeenAt = Date.now();
      if (wasAbsent) emitHostPresence(true);
      ack && ack({
        ok: true,
        phase: game.phase,
        lobby: game.getLobbyPublic(),
        capacity: MAX_PLAYERS,
      });
      const snap = phaseSnapshot();
      if (snap) socket.emit(snap.event, snap.data);
    });

    socket.on('host:addBot', (_p, ack) => {
      if (!requireHost(ack)) return;
      touchActivity();
      const res = game.addBot();
      if (!res.ok) return ack && ack(res);
      ack && ack({ ok: true });
      broadcastLobby();
    });

    socket.on('host:reorder', ({ playerId: pid, beforeId } = {}, ack) => {
      if (!requireHost(ack)) return;
      const res = game.reorderPlayer(pid, beforeId);
      if (!res.ok) return ack && ack(res);
      ack && ack({ ok: true });
      broadcastLobby();
    });

    socket.on('host:setHands', ({ hands } = {}, ack) => {
      if (!requireHost(ack)) return;
      const res = game.setHandsToPlay(hands);
      if (!res.ok) return ack && ack(res);
      ack && ack({ ok: true, handsToPlay: game.handsToPlay });
      broadcastLobby();
    });

    socket.on('host:setAutoAdvance', ({ on } = {}, ack) => {
      if (!requireHost(ack)) return;
      const res = game.setAutoAdvance(on);
      if (!res.ok) return ack && ack(res);
      ack && ack({ ok: true, autoAdvance: game.autoAdvance });
      broadcastLobby();
    });

    socket.on('host:start', (_p, ack) => {
      if (!requireHost(ack)) return;
      touchActivity();
      clearBots();
      const res = game.start();
      if (!res.ok) return ack && ack(res);
      ack && ack({ ok: true });
      broadcastLobby();
      pushState();
    });

    socket.on('host:rematch', (_p, ack) => {
      if (!requireHost(ack)) return;
      touchActivity();
      const res = game.rematch();
      if (!res.ok) return ack && ack(res);
      clearBots();
      ack && ack({ ok: true });
      broadcastLobby();
      pushState();
    });

    socket.on('host:nextHand', (_p, ack) => {
      if (!requireHost(ack)) return;
      touchActivity();
      clearBots();
      const res = game.nextHand();
      if (!res.ok) return ack && ack(res);
      ack && ack({ ok: true, phase: game.phase });
      pushState();
    });

    socket.on('host:setReactionsMuted', ({ muted } = {}, ack) => {
      if (!requireHost(ack)) return;
      reactionsMuted = !!muted;
      ack && ack({ ok: true, reactionsMuted });
      ns.emit('state:reactionsMuted', { muted: reactionsMuted });
    });

    socket.on('host:kick', ({ playerId: pid } = {}, ack) => {
      if (!requireHost(ack)) return;
      const p = game.removePlayer(pid);
      if (!p) return ack && ack({ ok: false, reason: 'unknown-player' });
      if (p.socketId) ns.to(p.socketId).emit('player:rejected', { reason: 'kicked' });
      ack && ack({ ok: true });
      broadcastLobby();
    });

    socket.on('host:reset', (_p, ack) => {
      if (!requireHost(ack)) return;
      clearBots();
      game.reset();
      ack && ack({ ok: true });
      ns.emit('state:reset');
      broadcastLobby();
    });

    socket.on('host:leave', (_p, ack) => {
      if (!requireHost(ack)) return;
      clearBots();
      game.reset();
      hostLeftIntentionally = true;
      if (hostGraceTimer) { clearTimeout(hostGraceTimer); hostGraceTimer = null; }
      reactionsMuted = false;
      // Phones drop their seat now (back to join) — the host-absent overlay covers it.
      ns.except(HOST_ROOM).emit('state:reset');
      emitHostPresence(false);
      ack && ack({ ok: true });
    });

    socket.on('disconnect', () => {
      if (role === 'player') {
        // A dropped phone is backgrounded, not gone. The roster, the seat order
        // and every score stay exactly as they were, and if it was their turn
        // the table simply waits for them to come back.
        game.markDisconnected(socket.id);
        broadcastPresence();
      } else if (role === 'host') {
        hostCount = Math.max(0, hostCount - 1);
        lastHostSeenAt = Date.now();
        if (hostCount === 0) {
          if (hostGraceTimer) clearTimeout(hostGraceTimer);
          hostGraceTimer = setTimeout(() => {
            hostGraceTimer = null;
            if (!isHostPresent()) emitHostPresence(false);
          }, HOST_GRACE_MS);
        }
      }
    });
  });
}

module.exports = mountBigTwo;
