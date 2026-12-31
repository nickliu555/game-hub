'use strict';

// Bean Run — server-side lobby + match-meta state machine.
//
// The live run (course, physics, chaser) is simulated on the HOST browser for
// the lowest input latency. This module owns the lobby and caches just enough
// match meta to put a reconnecting phone or a refreshed host on the right screen.

const PHASES = {
  LOBBY: 'LOBBY',
  COUNTDOWN: 'COUNTDOWN',
  PLAYING: 'PLAYING',
  FINAL: 'FINAL',
};

const MIN_PLAYERS = 1;
const MAX_PLAYERS = 4;
const MAX_NAME_LEN = 18;
const MIN_LIVES = 1;
const MAX_LIVES = 5;
const DEFAULT_LIVES = 3;
const MAPS = ['random', 'factory', 'kitchen', 'lab', 'temple'];
const PLAYER_COLORS = ['#FF5D5D', '#3FA9FF', '#4CD97B', '#FFC93C'];

class Game {
  constructor() { this.reset(); }

  _freshMatch() {
    return { paused: false, results: {}, winnerIds: [] };
  }

  reset(keepConfig) {
    this.phase = PHASES.LOBBY;
    /** @type {Map<string, object>} */
    this.players = new Map();
    this._orderSeq = 0;
    if (!keepConfig) { this.lives = DEFAULT_LIVES; this.map = 'random'; }
    this.best = 0; // highest score of the session
    this.match = this._freshMatch();
  }

  // ---------------- Players ----------------

  sanitizeName(raw) {
    if (typeof raw !== 'string') return '';
    return raw.replace(/[^\p{L}\p{N} '._-]/gu, '').trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LEN).trim();
  }

  nameIsTaken(name) {
    const lower = name.toLowerCase();
    return Array.from(this.players.values()).some((p) => p.name.toLowerCase() === lower);
  }

  addPlayer({ playerId, name, socketId }) {
    if (!playerId || typeof playerId !== 'string') return { ok: false, reason: 'bad-player-id' };
    if (this.players.has(playerId)) return this.reconnectPlayer({ playerId, socketId });
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'round-in-progress' };
    if (this.players.size >= MAX_PLAYERS) return { ok: false, reason: 'game-full' };
    const clean = this.sanitizeName(name);
    if (!clean) return { ok: false, reason: 'name-too-short' };
    if (this.nameIsTaken(clean)) return { ok: false, reason: 'name-taken', name: clean };
    const player = { id: playerId, name: clean, socketId, connected: true, order: this._orderSeq++ };
    this.players.set(playerId, player);
    return { ok: true, player };
  }

  reconnectPlayer({ playerId, socketId }) {
    const p = this.players.get(playerId);
    if (!p) return { ok: false, reason: 'unknown-player' };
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

  /** Lobby only: once a match starts the roster is locked. */
  kick(playerId) {
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'not-lobby' };
    const player = this.players.get(playerId);
    if (!player) return { ok: false, reason: 'unknown-player' };
    this.players.delete(playerId);
    return { ok: true, player };
  }

  setMap(map) {
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'not-lobby' };
    if (!MAPS.includes(map)) return { ok: false, reason: 'bad-map' };
    this.map = map;
    return { ok: true };
  }

  setLives(n) {
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'not-lobby' };
    const v = Math.round(Number(n));
    if (!Number.isFinite(v)) return { ok: false, reason: 'bad-lives' };
    this.lives = Math.min(MAX_LIVES, Math.max(MIN_LIVES, v));
    return { ok: true };
  }

  // ---------------- Match ----------------

  canStart() { return this.phase === PHASES.LOBBY && this.players.size >= MIN_PLAYERS; }

  _begin() {
    this.match = this._freshMatch();
    this.phase = PHASES.COUNTDOWN;
    return { ok: true, roster: this.getRoster() };
  }
  startMatch() { return this.canStart() ? this._begin() : { ok: false, reason: 'cannot-start' }; }
  rematch() { return this.phase === PHASES.FINAL ? this._begin() : { ok: false, reason: 'not-final' }; }

  inMatch() { return this.phase !== PHASES.LOBBY && this.phase !== PHASES.FINAL; }

  /** The host is (re)starting the run, e.g. after a page refresh. */
  runStart() {
    if (!this.inMatch()) return false;
    this.match = this._freshMatch();
    this.phase = PHASES.COUNTDOWN;
    return true;
  }
  play() {
    if (this.phase !== PHASES.COUNTDOWN) return false;
    this.phase = PHASES.PLAYING;
    return true;
  }
  setPaused(on) { this.match.paused = !!on; }

  /** A runner is out of lives: remember their score and where they placed. */
  eliminate({ id, score, place } = {}) {
    if (this.phase !== PHASES.PLAYING || !this.players.has(id) || this.match.results[id]) return null;
    const res = { score: toInt(score), place: toInt(place) };
    this.match.results[id] = res;
    this.best = Math.max(this.best, res.score);
    return res;
  }

  /** `results` fills in anyone not eliminated, i.e. the winner. */
  matchEnd({ winnerIds, results } = {}) {
    if (this.phase !== PHASES.PLAYING) return false;
    for (const id of Object.keys(results || {})) this.eliminate(Object.assign({}, results[id], { id }));
    this.match.winnerIds = this._ids(winnerIds);
    this.phase = PHASES.FINAL;
    return true;
  }
  _ids(list) { return Array.isArray(list) ? list.filter((id) => this.players.has(id)) : []; }

  reactionsOpen() {
    return this.phase === PHASES.LOBBY || this.phase === PHASES.FINAL;
  }
  /** Playing alone, the player may restart from their phone. */
  canPlayAgain(id) { return this.phase === PHASES.FINAL && this.players.size === 1 && this.players.has(id); }
  controlsActive(id) {
    return this.phase === PHASES.PLAYING && !this.match.paused && this.players.has(id) && !this.match.results[id];
  }

  // ---------------- Payloads ----------------

  getRoster() {
    return Array.from(this.players.values()).sort((a, b) => a.order - b.order)
      .map((p, seat) => ({ id: p.id, name: p.name, seat, color: PLAYER_COLORS[seat], connected: p.connected }));
  }
  getLobby() {
    return {
      phase: this.phase, players: this.getRoster(), total: this.players.size, capacity: MAX_PLAYERS,
      lives: this.lives, map: this.map, canStart: this.canStart(),
    };
  }
  getMatchMeta() {
    return Object.assign({ roster: this.getRoster(), lives: this.lives, map: this.map, phase: this.phase, best: this.best }, this.match);
  }
}

function toInt(v) { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; }

module.exports = { Game, PHASES, MIN_PLAYERS, MAX_PLAYERS };
