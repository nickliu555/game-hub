'use strict';

// ─────────────────────────────────────────────────────────────────────────
// Big Two (played with 争上游 rules) — server-authoritative state machine.
//
// Everything that matters is decided here: the deal, whether a play is a real
// combination that beats the table, when a round ends, and how a hand scores.
// Phones only ever receive their OWN hand (getPrivateHand — the one accessor
// that exposes cards); the host screen never sees a hand.
//
// The transport layer (./index.js) owns sockets, broadcasting and the CPU
// think-timers; this class only calls the `on*` hooks when time-based
// transitions fire.
//
// Roster rule (AGENTS.md): once the game starts nobody is ever skipped,
// auto-played for, or removed. A dropped phone just means the table waits.
// ─────────────────────────────────────────────────────────────────────────

const { START_LEAD_MS } = require('../lead');
const rules = require('../../public/bigtwo/js/rules');
const { makeRng, deal, sortHand } = require('./deck');

const PHASES = {
  LOBBY: 'LOBBY',
  DEAL: 'DEAL',
  PLAY: 'PLAY',
  TRICK_END: 'TRICK_END',
  HAND_END: 'HAND_END',
  FINAL: 'FINAL',
};

const MIN_PLAYERS = 3;
const MAX_PLAYERS = 4;
// Seats run clockwise N → E → S → W; a three-handed table leaves South empty.
const SEATS_BY_COUNT = { 3: ['N', 'E', 'W'], 4: ['N', 'E', 'S', 'W'] };
const MAX_NAME_LEN = 18;

// Points by finishing place, 1st first.
const PLACE_POINTS = { 3: [2, 1, 0], 4: [3, 2, 1, 0] };

const HAND_COUNTS = [3, 5, 7, 10];
const DEFAULT_HANDS = 5;

const DEAL_DURATION_MS = 2600;
// Long enough to read who won the round before the table is cleared.
const TRICK_END_DURATION_MS = 2200;
// The play that ends the round stays up longer before the scoreboard.
const LAST_TRICK_DURATION_MS = 4000;
const AUTO_ADVANCE_MS = 15000;
// Fresh cards stay on the board this long before anyone can answer them.
const PLAY_LOCK_MS = 1500;

function makePlayer(id, name, socketId) {
  return {
    id,
    name,
    socketId: socketId || null,
    isBot: false,
    connected: true,
    order: 0,
    joinedAt: Date.now(),
    total: 0,          // running score across the whole game
    lastDelta: 0,      // what the last completed hand earned them
    hand: [],
    place: null,       // finishing place this hand, once they run out
  };
}

class Game {
  constructor(seed) {
    this.rng = makeRng(seed || (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
    /** @type {Map<string, object>} */
    this.players = new Map();
    this._orderSeq = 0;

    this.handsToPlay = DEFAULT_HANDS;
    this.autoAdvance = true;
    this.playLockMs = PLAY_LOCK_MS;

    this._resetGameState();

    // Time-based transitions. The transport layer supplies these.
    this.onDealEnd = null;
    this.onTrickEnd = null;
    this.onAutoAdvance = null;
  }

  _resetGameState() {
    this.phase = PHASES.LOBBY;
    this.handIndex = 0;
    this.trickNumber = 0;          // rounds started this hand
    this.turnIndex = 0;            // index into seatOrder()
    this.top = null;               // { playerId, cards, combo } — the play to beat
    this.actions = {};             // playerId → latest { kind: 'play'|'pass', cards?, combo? } this round
    this.passesSinceTop = 0;
    this.finishOrder = [];         // playerIds in the order they ran out
    this.lastTrick = null;         // round result during TRICK_END
    this.lastHand = null;          // scoring rows during HAND_END
    this.prevLoserId = null;       // last hand's last place — leads the next one
    this.winnerIds = [];
    this.playSeq = 0;              // bumped on every play / pass, for the host's cues
    this.lastMove = null;          // { playerId, kind, combo? } — the move that bumped it
    this.playLockUntil = 0;        // no play or pass is accepted before this time
    this.phaseEndsAt = 0;
    this._timers = {};
    this._seq = 0;                 // bumped on every transition; invalidates stale timers
  }

  // ─────────────────── Roster ───────────────────

  capacity() { return MAX_PLAYERS; }
  rosterCount() { return this.players.size; }

  sanitizeName(raw) {
    if (typeof raw !== 'string') return '';
    let n = raw.replace(/[^\p{L}\p{N} '._-]/gu, '').trim().replace(/\s+/g, ' ');
    if (n.length > MAX_NAME_LEN) n = n.slice(0, MAX_NAME_LEN);
    return n;
  }

  nameIsTaken(name) {
    const lower = name.toLowerCase();
    for (const p of this.players.values()) if (p.name.toLowerCase() === lower) return true;
    return false;
  }

  addPlayer({ playerId, name, socketId }) {
    if (!playerId || typeof playerId !== 'string') return { ok: false, reason: 'bad-player-id' };
    if (this.players.has(playerId)) return this.reconnectPlayer({ playerId, socketId });
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'game-in-progress' };
    if (this.players.size >= MAX_PLAYERS) return { ok: false, reason: 'game-full' };
    const clean = this.sanitizeName(name);
    if (clean.length < 1) return { ok: false, reason: 'name-too-short' };
    if (this.nameIsTaken(clean)) return { ok: false, reason: 'name-taken', name: clean };
    const player = makePlayer(playerId, clean, socketId);
    player.order = this._orderSeq++;
    this.players.set(playerId, player);
    return { ok: true, player };
  }

  /** Fill an empty seat with a CPU so fewer humans can still play. */
  addBot() {
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'not-lobby' };
    if (this.players.size >= MAX_PLAYERS) return { ok: false, reason: 'game-full' };
    let n = 1;
    while (this.players.has('bot-' + n)) n++;
    let name = 'CPU';
    if (this.nameIsTaken(name)) { let k = 2; while (this.nameIsTaken('CPU ' + k)) k++; name = 'CPU ' + k; }
    const bot = makePlayer('bot-' + n, name, null);
    bot.isBot = true;
    bot.order = this._orderSeq++;
    this.players.set(bot.id, bot);
    return { ok: true, player: bot };
  }

  reconnectPlayer({ playerId, socketId }) {
    const p = this.players.get(playerId);
    if (!p || p.isBot) return { ok: false, reason: 'unknown-player' };
    p.socketId = socketId;
    p.connected = true;
    return { ok: true, player: p };
  }

  markDisconnected(socketId) {
    for (const p of this.players.values()) {
      if (p.socketId === socketId) { p.connected = false; return p; }
    }
    return null;
  }

  /** Host kick — lobby only. Once a hand is dealt the roster is locked. */
  removePlayer(playerId) {
    if (this.phase !== PHASES.LOBBY) return null;
    const p = this.players.get(playerId);
    if (!p) return null;
    this.players.delete(playerId);
    this._renumber();
    return p;
  }

  _renumber() {
    this.seatOrder().forEach((p, i) => { p.order = i; });
  }

  /** Roster in seat order, clockwise from North. */
  seatOrder() {
    return Array.from(this.players.values()).sort((a, b) => a.order - b.order);
  }

  seatLetters() {
    return SEATS_BY_COUNT[this.players.size] || SEATS_BY_COUNT[MAX_PLAYERS];
  }

  seatOf(playerId) {
    const i = this.seatOrder().findIndex((p) => p.id === playerId);
    return i < 0 ? null : this.seatLetters()[i];
  }

  /** Drag-and-drop seat assignment from the host lobby. */
  reorderPlayer(playerId, beforeId) {
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'not-lobby' };
    const p = this.players.get(playerId);
    if (!p) return { ok: false, reason: 'unknown-player' };
    const list = this.seatOrder().filter((q) => q.id !== playerId);
    let idx = beforeId ? list.findIndex((q) => q.id === beforeId) : -1;
    if (idx < 0) idx = list.length;
    list.splice(idx, 0, p);
    list.forEach((q, i) => { q.order = i; });
    return { ok: true };
  }

  // ─────────────────── Lobby config ───────────────────

  setHandsToPlay(value) {
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'not-lobby' };
    const n = Math.round(Number(value));
    if (HAND_COUNTS.indexOf(n) < 0) return { ok: false, reason: 'bad-hands' };
    this.handsToPlay = n;
    return { ok: true };
  }

  setAutoAdvance(on) {
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'not-lobby' };
    this.autoAdvance = !!on;
    return { ok: true };
  }

  canStart() {
    return this.phase === PHASES.LOBBY &&
      this.players.size >= MIN_PLAYERS && this.players.size <= MAX_PLAYERS;
  }

  // ─────────────────── Timers ───────────────────

  _clearTimers() {
    for (const key of Object.keys(this._timers)) {
      if (this._timers[key]) clearTimeout(this._timers[key]);
      this._timers[key] = null;
    }
  }

  /** Arm a transition timer that no-ops if the phase moved on underneath it. */
  _arm(key, ms, fn) {
    if (this._timers[key]) clearTimeout(this._timers[key]);
    const seq = this._seq;
    this._timers[key] = setTimeout(() => {
      this._timers[key] = null;
      if (seq !== this._seq) return;
      fn();
    }, ms);
    if (this._timers[key].unref) this._timers[key].unref();
  }

  // ─────────────────── Hand lifecycle ───────────────────

  start() {
    if (!this.canStart()) return { ok: false, reason: 'cannot-start' };
    this._beginGame(START_LEAD_MS);
    return { ok: true };
  }

  /** Host "Play again" from the final scoreboard: same seats, same settings, scores to zero. */
  rematch() {
    if (this.phase !== PHASES.FINAL) return { ok: false, reason: 'not-final' };
    if (this.players.size < MIN_PLAYERS) return { ok: false, reason: 'cannot-start' };
    this._beginGame();
    return { ok: true };
  }

  _beginGame(leadMs = 0) {
    for (const p of this.players.values()) {
      p.total = 0;
      p.lastDelta = 0;
    }
    this.handIndex = 0;
    this.winnerIds = [];
    this.prevLoserId = null;
    this._enterDeal(leadMs);
  }

  _enterDeal(leadMs = 0) {
    this._seq++;
    this._clearTimers();
    this.phase = PHASES.DEAL;
    this.top = null;
    this.actions = {};
    this.passesSinceTop = 0;
    this.trickNumber = 0;
    this.finishOrder = [];
    this.lastTrick = null;
    this.lastHand = null;
    this.lastMove = null;

    const order = this.seatOrder();
    const hands = deal(this.rng, order.length, this.handIndex % order.length);
    order.forEach((p, i) => {
      p.hand = hands[i];
      p.place = null;
    });


    this.phaseEndsAt = Date.now() + leadMs + DEAL_DURATION_MS;
    this._arm('deal', leadMs + DEAL_DURATION_MS, () => {
      if (this.phase !== PHASES.DEAL) return;
      this._startPlay();
      if (this.onDealEnd) this.onDealEnd();
    });
  }

  /** First lead (anything goes): a random player in hand 1, last hand's last place after that. */
  _startPlay() {
    const order = this.seatOrder();
    let lead = this.handIndex > 0 ? order.findIndex((p) => p.id === this.prevLoserId) : -1;
    if (lead < 0) lead = Math.floor(this.rng() * order.length);
    this._enterTrick(lead);
  }

  _enterTrick(leadIndex) {
    this._seq++;
    this.phase = PHASES.PLAY;
    this.phaseEndsAt = 0;
    this.top = null;
    this.actions = {};
    this.passesSinceTop = 0;
    this.trickNumber += 1;
    this.turnIndex = leadIndex;
    this.playLockUntil = 0;
  }

  currentPlayer() {
    const order = this.seatOrder();
    return order[this.turnIndex % order.length] || null;
  }

  activePlayers() { return this.seatOrder().filter((p) => p.hand.length > 0); }

  /** The next seat clockwise from `index` that still holds cards. */
  _nextActiveIndex(index) {
    const order = this.seatOrder();
    for (let step = 1; step <= order.length; step++) {
      const i = (index + step) % order.length;
      if (order[i].hand.length > 0) return i;
    }
    return index;
  }

  _check(playerId) {
    if (this.phase !== PHASES.PLAY) return { ok: false, reason: 'not-playing' };
    const p = this.players.get(playerId);
    if (!p) return { ok: false, reason: 'unknown-player' };
    const current = this.currentPlayer();
    if (!current || current.id !== playerId) return { ok: false, reason: 'not-your-turn' };
    const wait = this.lockRemaining();
    if (wait > 0) return { ok: false, reason: 'too-soon', retryInMs: wait };
    return { ok: true, player: p };
  }

  /** How long (ms) the cards just played still hold the table before the next move. */
  lockRemaining() {
    return Math.max(0, this.playLockUntil - Date.now());
  }

  playCards({ playerId, cards }) {
    const chk = this._check(playerId);
    if (!chk.ok) return chk;
    const p = chk.player;
    if (!Array.isArray(cards) || !cards.length) return { ok: false, reason: 'no-cards' };
    if (new Set(cards).size !== cards.length) return { ok: false, reason: 'duplicate-card' };
    for (const c of cards) if (typeof c !== 'string' || p.hand.indexOf(c) < 0) return { ok: false, reason: 'not-in-hand' };
    const combo = rules.classify(cards);
    if (!combo) return { ok: false, reason: 'not-a-combo' };
    if (this.top && !rules.beats(combo, this.top.combo)) {
      const sameShape = !rules.isBomb(combo) && !rules.isBomb(this.top.combo) &&
        combo.type === this.top.combo.type && combo.length === this.top.combo.length;
      return { ok: false, reason: sameShape || rules.isBomb(this.top.combo) ? 'too-low' : 'wrong-shape' };
    }

    for (const c of cards) p.hand.splice(p.hand.indexOf(c), 1);
    let played = sortHand(cards);
    // Lead with the triple — it's what has to be beaten — then its extra card(s).
    if (combo.type === 'triple1' || combo.type === 'triple2') {
      const inTriple = (c) => rules.rankValue(c) === combo.rank;
      played = played.filter(inTriple).concat(played.filter((c) => !inTriple(c)));
    }
    this.top = { playerId, cards: played, combo };
    this.actions[playerId] = { kind: 'play', cards: played, combo };
    this.passesSinceTop = 0;
    this.playSeq += 1;
    this.lastMove = { playerId, kind: 'play', combo };
    this.playLockUntil = Date.now() + this.playLockMs;

    let wentOut = false;
    if (p.hand.length === 0) {
      wentOut = true;
      this.finishOrder.push(p.id);
      p.place = this.finishOrder.length;
      const left = this.activePlayers();
      if (left.length <= 1) {
        for (const q of left) { this.finishOrder.push(q.id); q.place = this.finishOrder.length; }
        this._endTrick(true);
        return { ok: true, combo, wentOut };
      }
    }
    // Nothing beats the joker bomb, so nobody is asked: the round is theirs now.
    if (combo.type === 'rocket') {
      this._endTrick(false);
      return { ok: true, combo, wentOut };
    }
    this.turnIndex = this._nextActiveIndex(this.turnIndex);
    return { ok: true, combo, wentOut };
  }

  passTurn({ playerId }) {
    const chk = this._check(playerId);
    if (!chk.ok) return chk;
    if (!this.top) return { ok: false, reason: 'must-lead' };

    this.actions[playerId] = { kind: 'pass' };
    this.passesSinceTop += 1;
    this.playSeq += 1;
    this.lastMove = { playerId, kind: 'pass' };

    // Everyone still holding cards, other than whoever made the top play, has
    // passed in a row — the round is theirs.
    const others = this.activePlayers().filter((q) => q.id !== this.top.playerId).length;
    if (this.passesSinceTop >= others) this._endTrick(false);
    else this.turnIndex = this._nextActiveIndex(this.turnIndex);
    return { ok: true };
  }

  _endTrick(handOver) {
    this._seq++;
    this.phase = PHASES.TRICK_END;
    const winner = this.players.get(this.top.playerId);
    this.lastTrick = {
      number: this.trickNumber,
      winnerId: winner.id,
      winnerName: winner.name,
      cards: this.top.cards.slice(),
      label: rules.describe(this.top.combo),
      handOver: !!handOver,
    };

    const order = this.seatOrder();
    const winnerIndex = order.findIndex((q) => q.id === winner.id);
    // A player who went out on the winning play hands the lead to the next seat still in.
    const nextLead = winner.hand.length > 0 ? winnerIndex : this._nextActiveIndex(winnerIndex);

    const holdMs = handOver ? LAST_TRICK_DURATION_MS : TRICK_END_DURATION_MS;
    this.phaseEndsAt = Date.now() + holdMs;
    this._arm('trickEnd', holdMs, () => {
      if (this.phase !== PHASES.TRICK_END) return;
      if (handOver) this._enterHandEnd();
      else this._enterTrick(nextLead);
      if (this.onTrickEnd) this.onTrickEnd();
    });
  }

  _scoreHand() {
    const order = this.seatOrder();
    const seats = this.seatLetters();
    const points = PLACE_POINTS[order.length] || PLACE_POINTS[MAX_PLAYERS];
    return order.map((p, i) => {
      const delta = points[(p.place || order.length) - 1] || 0;
      p.lastDelta = delta;
      p.total += delta;
      return {
        playerId: p.id,
        name: p.name,
        seat: seats[i],
        isBot: !!p.isBot,
        place: p.place,
        cardsLeft: p.hand.length,
        delta,
        total: p.total,
      };
    });
  }

  _enterHandEnd() {
    this._seq++;
    this.phase = PHASES.HAND_END;
    this.top = null;
    this.actions = {};

    const rows = this._scoreHand();
    this.prevLoserId = this.finishOrder[this.finishOrder.length - 1] || null;
    const gameOver = this.handIndex + 1 >= this.handsToPlay;
    this.lastHand = { handNumber: this.handIndex + 1, rows, gameOver };

    if (gameOver) {
      this.phaseEndsAt = 0;
      return;
    }
    if (this.autoAdvance) {
      this.phaseEndsAt = Date.now() + AUTO_ADVANCE_MS;
      this._arm('autoAdvance', AUTO_ADVANCE_MS, () => {
        if (this.phase !== PHASES.HAND_END) return;
        this.nextHand();
        if (this.onAutoAdvance) this.onAutoAdvance();
      });
    } else {
      this.phaseEndsAt = 0;
    }
  }

  /** Host "Next hand" (or the auto-advance timer). */
  nextHand() {
    if (this.phase !== PHASES.HAND_END) return { ok: false, reason: 'not-hand-end' };
    if (this.lastHand && this.lastHand.gameOver) {
      this._enterFinal();
      return { ok: true, phase: this.phase };
    }
    this.handIndex += 1;
    this._enterDeal();
    return { ok: true, phase: this.phase };
  }

  _enterFinal() {
    this._seq++;
    this._clearTimers();
    this.phase = PHASES.FINAL;
    this.phaseEndsAt = 0;
    const totals = this.seatOrder().map((p) => p.total);
    const best = Math.max.apply(null, totals);
    this.winnerIds = this.seatOrder().filter((p) => p.total === best).map((p) => p.id);
  }

  /**
   * Which CPU owes the table an action right now. The transport polls this
   * after every state change and re-arms its think-timer, so a timer can never
   * survive the turn it was armed for.
   */
  pendingBot() {
    if (this.phase === PHASES.PLAY) {
      const current = this.currentPlayer();
      if (current && current.isBot) return { phase: PHASES.PLAY, player: current };
    }
    return null;
  }

  /** Everything a CPU is allowed to know: its own cards plus the public table. */
  botView(playerId) {
    const p = this.players.get(playerId);
    if (!p) return null;
    return {
      hand: p.hand.slice(),
      top: this.top ? Object.assign({}, this.top.combo) : null,
      opponents: this.activePlayers().filter((q) => q.id !== playerId).map((q) => q.hand.length),
    };
  }

  reset() {
    this._clearTimers();
    this.players.clear();
    this._orderSeq = 0;
    this._resetGameState();
    this.handsToPlay = DEFAULT_HANDS;
    this.autoAdvance = true;
  }

  // ─────────────────── Public snapshots (never contain a hand) ───────────────────

  getLobbyPublic() {
    const order = this.seatOrder();
    const seats = this.seatLetters();
    return {
      phase: this.phase,
      players: order.map((p, i) => ({
        id: p.id,
        name: p.name,
        seat: seats[i],
        isBot: !!p.isBot,
        connected: p.isBot ? true : !!p.connected,
      })),
      total: order.length,
      capacity: MAX_PLAYERS,
      minPlayers: MIN_PLAYERS,
      canStart: this.canStart(),
      handsToPlay: this.handsToPlay,
      autoAdvance: this.autoAdvance,
    };
  }

  _seatsPublic() {
    const seats = this.seatLetters();
    return this.seatOrder().map((p, i) => ({
      playerId: p.id,
      name: p.name,
      seat: seats[i],
      isBot: !!p.isBot,
      connected: p.isBot ? true : !!p.connected,
      total: p.total,
      cardsLeft: p.hand.length,
      place: p.place,
    }));
  }

  _nameOf(id) { return (this.players.get(id) || {}).name || null; }

  _handMeta() {
    return {
      handNumber: this.handIndex + 1,
      handsToPlay: this.handsToPlay,
      seats: this._seatsPublic(),
      serverNow: Date.now(),
    };
  }

  getDealPublic() {
    return Object.assign(this._handMeta(), { endsAt: this.phaseEndsAt });
  }

  getTablePublic() {
    const current = this.phase === PHASES.PLAY ? this.currentPlayer() : null;
    const waitingOn = current && !current.isBot && !current.connected ? current.name : null;
    const actions = {};
    for (const id of Object.keys(this.actions)) {
      const a = this.actions[id];
      actions[id] = a.kind === 'pass'
        ? { kind: 'pass' }
        : { kind: 'play', cards: a.cards.slice(), label: rules.describe(a.combo) };
    }
    return Object.assign(this._handMeta(), {
      trickNumber: Math.max(1, this.trickNumber),
      top: this.top
        ? {
          playerId: this.top.playerId,
          cards: this.top.cards.slice(),
          label: rules.describe(this.top.combo),
          bomb: rules.isBomb(this.top.combo),
        }
        : null,
      actions,
      turnPlayerId: current ? current.id : null,
      turnIsBot: !!(current && current.isBot),
      waitingOn,
      playSeq: this.playSeq,
      lastMove: this.lastMove
        ? {
          playerId: this.lastMove.playerId,
          kind: this.lastMove.kind,
          bomb: this.lastMove.kind === 'play' && rules.isBomb(this.lastMove.combo),
          rocket: this.lastMove.kind === 'play' && this.lastMove.combo.type === 'rocket',
        }
        : null,
      finishOrder: this.finishOrder.slice(),
    });
  }

  getTrickEndPublic() {
    return Object.assign(this.getTablePublic(), {
      result: this.lastTrick,
      endsAt: this.phaseEndsAt,
    });
  }

  getHandEndPublic() {
    const h = this.lastHand || { handNumber: this.handIndex + 1, rows: [], gameOver: false };
    return Object.assign(this._handMeta(), {
      handNumber: h.handNumber,
      rows: h.rows,
      gameOver: h.gameOver,
      autoAdvance: this.autoAdvance && !h.gameOver,
      endsAt: this.phaseEndsAt,
    });
  }

  getFinalPublic() {
    const order = this.seatOrder();
    const seats = this.seatLetters();
    const standings = order
      .map((p, i) => ({ playerId: p.id, name: p.name, seat: seats[i], total: p.total, isBot: !!p.isBot }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    let rank = 0;
    let prev = null;
    standings.forEach((s, i) => {
      if (prev === null || s.total !== prev) { rank = i + 1; prev = s.total; }
      s.rank = rank;
    });
    return {
      standings,
      winnerIds: this.winnerIds.slice(),
      winnerNames: this.winnerIds.map((id) => this._nameOf(id)).filter(Boolean),
      handsPlayed: this.handIndex + 1,
    };
  }

  // ─────────────────── Private snapshot ───────────────────

  /**
   * THE ONLY accessor that exposes cards. Must be delivered to a single socket
   * — never broadcast, and never sent to the host screen.
   */
  getPrivateHand(playerId) {
    const p = this.players.get(playerId);
    if (!p) return null;
    const cur = this.phase === PHASES.PLAY ? this.currentPlayer() : null;
    const isTurn = !!cur && cur === p;
    return {
      phase: this.phase,
      hand: p.hand.slice(),
      yourTurn: isTurn,
      waitMs: isTurn ? this.lockRemaining() : 0,
      leading: isTurn && !this.top,
      top: this.top
        ? {
          cards: this.top.cards.slice(),
          combo: Object.assign({}, this.top.combo),
          playerName: this._nameOf(this.top.playerId),
          playerSeat: this.seatOf(this.top.playerId),
        }
        : null,
      turnName: cur ? cur.name : null,
      turnSeat: cur ? this.seatOf(cur.id) : null,
      place: p.place,
      total: p.total,
      trickNumber: Math.max(1, this.trickNumber),
      handNumber: this.handIndex + 1,
      handsToPlay: this.handsToPlay,
    };
  }
}

module.exports = {
  Game,
  PHASES,
  MIN_PLAYERS,
  MAX_PLAYERS,
  SEATS_BY_COUNT,
  PLACE_POINTS,
  HAND_COUNTS,
  DEFAULT_HANDS,
  DEAL_DURATION_MS,
  TRICK_END_DURATION_MS,
  LAST_TRICK_DURATION_MS,
  AUTO_ADVANCE_MS,
  PLAY_LOCK_MS,
  MAX_NAME_LEN,
};
