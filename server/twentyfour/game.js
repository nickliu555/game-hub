'use strict';

const { START_LEAD_MS } = require('../lead');
const { buildQueue, solutionFor } = require('./puzzles');
const { replay, describeSolution } = require('./solver');

const PHASES = {
  LOBBY: 'LOBBY',
  INTRO: 'INTRO',
  ROUND: 'ROUND',
  FINAL: 'FINAL',
  // Race mode: everyone faces the SAME problem; first correct solve wins a
  // point. RACE_PROBLEM = problem live, RACE_REVEAL = solution shown while we
  // wait for the host (or the auto-advance timer) to move to the next problem.
  RACE_PROBLEM: 'RACE_PROBLEM',
  RACE_REVEAL: 'RACE_REVEAL',
};

const MAX_NAME_LEN = 18;
const SKIP_LOCKOUT_MS = 10 * 1000;
// Kahoot/Trivia-style scoring: every solve awards 500-1000 points based on
// how quickly the player solved (measured from when the puzzle was served).
// The first SOLVE_GRACE_MS is "free" — full 1000 points — so players aren't
// penalized for the time it takes to read the four numbers and tap out a
// solution. After the grace window, points ramp linearly down to 500 over
// SOLVE_TIME_LIMIT_MS (so 500 is reached at grace + limit), flat 500 after.
// Skips deduct a flat penalty. Negative scores allowed.
const SOLVE_GRACE_MS = 2 * 1000;
const SOLVE_TIME_LIMIT_MS = 30 * 1000;
const SKIP_PENALTY = 200;
const DEFAULT_DURATION_MIN = 2;

// ---- Race mode ----
// First player to a correct solution scores a flat 1 point; first to
// TARGET_SCORE wins. Each problem has a required time limit; if it expires
// with no winner the canonical solution is revealed and no points are awarded.
const DEFAULT_TARGET_SCORE = 5;
const MIN_TARGET_SCORE = 3;
const MAX_TARGET_SCORE = 15;
const DEFAULT_PROBLEM_TIME_SEC = 60;
const MIN_PROBLEM_TIME_SEC = 30;
const MAX_PROBLEM_TIME_SEC = 120;
// When auto-advance is enabled, the reveal holds for this long before the
// game automatically moves to the next problem (host can still advance early).
const RACE_AUTO_ADVANCE_MS = 12 * 1000;

function pointsForSolve(responseMs) {
  // Subtract the grace window first so solves inside it stay at full points,
  // then decay over SOLVE_TIME_LIMIT_MS.
  const effective = Math.max(0, responseMs - SOLVE_GRACE_MS);
  const clamped = Math.min(effective, SOLVE_TIME_LIMIT_MS);
  return Math.round(1000 * (1 - 0.5 * (clamped / SOLVE_TIME_LIMIT_MS)));
}
// Pre-round "Get ready" splash so players aren't yanked straight from the
// lobby into puzzle #1. Mirrors trivia's INTRO phase exactly so players
// hopping between games feel the same pre-round beat.
const INTRO_DURATION_MS = 4000;
const INTRO_GO_HOLD_MS = 1100;

function fisherYates(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Pure state machine for the "24" math game.
 *
 * Self-paced per-player puzzle queue. Round runs for a fixed duration. Each
 * solve awards Kahoot-style decay points (1000 for the first SOLVE_GRACE_MS,
 * then ramping down to 500 over SOLVE_TIME_LIMIT_MS, flat 500 after); each
 * skip deducts SKIP_PENALTY. Negative scores allowed.
 * Ties on exact score are broken by who reached that score first
 * (lastScoreAt ascending). Skipping a puzzle requires the player to have
 * been on it for at least SKIP_LOCKOUT_MS (server-authoritative).
 *
 * The transport layer (./index.js) is responsible for socket events,
 * broadcasting, and the per-player `puzzle:next` emission — this module just
 * exposes intent-based methods and getters.
 */
class Game {
  constructor() {
    this.phase = PHASES.LOBBY;
    this.difficulty = 'any';
    this.durationMs = DEFAULT_DURATION_MIN * 60 * 1000;
    this.roundStartTs = 0;
    this.roundEndsAt = 0;
    /** @type {Map<string, Player>} */
    this.players = new Map();
    this._roundTimer = null;
    this._introTimer = null;
    this.introStartTs = 0;
    this.introEndsAt = 0;
    this.onRoundEnd = null; // callback wired by the transport layer
    this.onIntroEnd = null; // callback wired by the transport layer
    // ONE shared, freshly-shuffled puzzle sequence for the active round.
    // Every player advances through this same list at their own pace, so
    // puzzle #N is the same puzzle for everyone (fair scoring).
    this.sharedQueue = [];

    // ---------------- Race mode ----------------
    this.mode = 'sprint'; // 'sprint' (timed self-paced) | 'race' (first-to-solve)
    this.targetScore = DEFAULT_TARGET_SCORE;
    this.problemTimeLimitMs = DEFAULT_PROBLEM_TIME_SEC * 1000;
    // 0 = wait for host click; RACE_AUTO_ADVANCE_MS = auto-advance the reveal.
    this.autoAdvanceMs = 0;
    this.raceQueue = [];
    this.raceIndex = -1;
    // Total race problems served this game (race is synchronized, so the same
    // for every player). Surfaced on the player recap as "rounds played".
    this.raceRoundsPlayed = 0;
    this.currentRacePuzzle = null; // { id, numbers } — ONE shared order for all
    this.problemStartTs = 0;
    this.problemEndsAt = 0;
    this.raceWinnerId = null;
    this.raceWinningSolution = null; // expression string shown on the reveal
    this.raceRevealReason = null; // 'solved' | 'timeout'
    this.revealEndsAt = 0; // absolute ts when auto-advance fires (0 = off)
    this._problemTimer = null;
    this._raceRevealTimer = null;
    this.onRaceProblemEnd = null; // wired by transport: timeout → reveal broadcast
    this.onRaceRevealEnd = null; // wired by transport: auto-advance → next problem
  }

  // ---------------- Names / players ----------------

  sanitizeName(raw) {
    if (typeof raw !== 'string') return '';
    let n = raw.replace(/[^\p{L}\p{N} '._-]/gu, '').trim().replace(/\s+/g, ' ');
    if (n.length > MAX_NAME_LEN) n = n.slice(0, MAX_NAME_LEN);
    return n;
  }

  nameIsTaken(name) {
    const lower = name.toLowerCase();
    for (const p of this.players.values()) {
      if (p.name.toLowerCase() === lower) return true;
    }
    return false;
  }

  addPlayer({ playerId, name, socketId }) {
    if (!playerId || typeof playerId !== 'string') {
      return { ok: false, reason: 'bad-player-id' };
    }
    if (this.players.has(playerId)) {
      return this.reconnectPlayer({ playerId, socketId });
    }
    // New players can only join while the host hasn't started a round yet.
    // Once a round is in progress (or the final screen is up), the QR/join
    // page locks until reset.
    if (this.phase !== PHASES.LOBBY) {
      return { ok: false, reason: 'round-in-progress' };
    }
    const clean = this.sanitizeName(name);
    if (clean.length < 1) return { ok: false, reason: 'name-too-short' };
    if (this.nameIsTaken(clean)) {
      return { ok: false, reason: 'name-taken', name: clean };
    }
    const player = makePlayer(playerId, clean, socketId);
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
      if (p.socketId === socketId) {
        p.connected = false;
        return p;
      }
    }
    return null;
  }

  removePlayer(playerId) {
    const p = this.players.get(playerId);
    if (!p) return null;
    this.players.delete(playerId);
    return p;
  }

  // ---------------- Round control ----------------

  start({ mode, difficulty, durationMin, targetScore, problemTimeLimitSec, autoAdvance } = {}, leadMs = START_LEAD_MS) {
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'already-started' };
    if (this.players.size === 0) return { ok: false, reason: 'no-players' };
    const diff = ['easy', 'medium', 'hard', 'any'].includes(difficulty)
      ? difficulty
      : 'any';
    this.difficulty = diff;
    this.mode = mode === 'race' ? 'race' : 'sprint';
    this.autoAdvanceMs = autoAdvance ? RACE_AUTO_ADVANCE_MS : 0;
    if (this.mode === 'race') {
      const ts = Number.isFinite(targetScore)
        ? Math.min(MAX_TARGET_SCORE, Math.max(MIN_TARGET_SCORE, Math.round(targetScore)))
        : DEFAULT_TARGET_SCORE;
      const secs = Number.isFinite(problemTimeLimitSec)
        ? Math.min(MAX_PROBLEM_TIME_SEC, Math.max(MIN_PROBLEM_TIME_SEC, Math.round(problemTimeLimitSec)))
        : DEFAULT_PROBLEM_TIME_SEC;
      this.targetScore = ts;
      this.problemTimeLimitMs = secs * 1000;
    } else {
      const mins = Number.isFinite(durationMin) && durationMin > 0
        ? durationMin
        : DEFAULT_DURATION_MIN;
      this.durationMs = Math.round(mins * 60 * 1000);
    }
    // Settings are locked in NOW, but the round timer + queue + puzzle
    // serves are deferred until _endIntro() so the "Get ready" countdown
    // is pure leeway and doesn't eat into playable time.
    this._enterIntro(leadMs);
    return { ok: true };
  }

  /**
   * "Play again" from the results: same roster, same settings, straight back
   * through the normal start flow (Get ready → first puzzle) with every score
   * and stat zeroed. If starting fails we stay on the results screen.
   */
  rematch() {
    if (this.phase !== PHASES.FINAL) return { ok: false, reason: 'not-final' };
    if (this.players.size === 0) return { ok: false, reason: 'no-players' };
    const settings = {
      mode: this.mode,
      difficulty: this.difficulty,
      durationMin: this.durationMs / 60000,
      targetScore: this.targetScore,
      problemTimeLimitSec: this.problemTimeLimitMs / 1000,
      autoAdvance: this.autoAdvanceMs > 0,
    };
    if (this._roundTimer) { clearTimeout(this._roundTimer); this._roundTimer = null; }
    this._clearRaceTimers();
    this.phase = PHASES.LOBBY;
    let res;
    try {
      res = this.start(settings, 0);
    } catch (_) {
      res = { ok: false, reason: 'start-failed' };
    }
    if (!res || !res.ok) {
      if (this._introTimer) { clearTimeout(this._introTimer); this._introTimer = null; }
      this.phase = PHASES.FINAL;
      return res || { ok: false, reason: 'start-failed' };
    }
    // Zero everyone now so the intro, lobby list and any reconnect snapshot
    // don't show last game's scores before the first puzzle is served.
    for (const player of this.players.values()) this._initQueue(player);
    this.sharedQueue = [];
    this.roundStartTs = 0;
    this.roundEndsAt = 0;
    this.raceQueue = [];
    this.raceIndex = -1;
    this.raceRoundsPlayed = 0;
    this.currentRacePuzzle = null;
    this.problemStartTs = 0;
    this.problemEndsAt = 0;
    this.raceWinnerId = null;
    this.raceWinningSolution = null;
    this.raceRevealReason = null;
    this.revealEndsAt = 0;
    return { ok: true };
  }

  _enterIntro(leadMs = 0) {
    if (this._introTimer) { clearTimeout(this._introTimer); this._introTimer = null; }
    this.phase = PHASES.INTRO;
    this.introStartTs = Date.now();
    this.introEndsAt = this.introStartTs + leadMs + INTRO_DURATION_MS;
    // Hold a beat past the visible countdown so clients can show "Go!"
    // before puzzles materialise.
    this._introTimer = setTimeout(() => {
      this._introTimer = null;
      this._endIntro();
    }, leadMs + INTRO_DURATION_MS + INTRO_GO_HOLD_MS);
  }

  _endIntro() {
    if (this.phase !== PHASES.INTRO) return;
    if (this._introTimer) { clearTimeout(this._introTimer); this._introTimer = null; }
    if (this.mode === 'race') {
      this._startRace();
    } else {
      this._startSprint();
    }
    if (typeof this.onIntroEnd === 'function') {
      try { this.onIntroEnd(); } catch (_) {}
    }
  }

  _startSprint() {
    this.roundStartTs = Date.now();
    this.roundEndsAt = this.roundStartTs + this.durationMs;
    this.phase = PHASES.ROUND;
    // ONE shared shuffled queue for the whole round so every player faces
    // the same puzzles in the same order. They just advance through it at
    // their own pace. Each entry's on-screen number order is shuffled ONCE
    // here (fresh objects, so the shared POOLS are never mutated) so puzzle
    // #N looks pixel-identical on every screen.
    this.sharedQueue = buildQueue(this.difficulty).map((p) => ({
      id: p.id,
      numbers: fisherYates(p.numbers.slice()),
    }));
    // Wipe per-round state on every player and serve them puzzle #1.
    for (const player of this.players.values()) {
      this._initQueue(player);
      this._serveNext(player);
    }
    this._armRoundTimer();
  }

  _startRace() {
    this.raceQueue = buildQueue(this.difficulty);
    this.raceIndex = -1;
    this.raceRoundsPlayed = 0;
    for (const player of this.players.values()) {
      this._initQueue(player);
    }
    this._serveRaceProblem();
  }

  _armRoundTimer() {
    if (this._roundTimer) clearTimeout(this._roundTimer);
    const ms = Math.max(0, this.roundEndsAt - Date.now());
    this._roundTimer = setTimeout(() => {
      this._roundTimer = null;
      this._endRound();
    }, ms + 50);
  }

  _endRound() {
    if (this.phase !== PHASES.ROUND) return;
    this.phase = PHASES.FINAL;
    if (typeof this.onRoundEnd === 'function') {
      try { this.onRoundEnd(); } catch (_) {}
    }
  }

  _initQueue(player) {
    player.score = 0;
    player.solvedCount = 0;
    player.skippedCount = 0;
    // Per-player list of puzzle ids that the player hit Skip on. Used at
    // round end (via getPersonalFinal) to show "puzzles you didn't finish"
    // on the player's personal stats card.
    player.skippedIds = [];
    // Timestamp of the player's most recent score increment. Used as a
    // tiebreaker in the leaderboard sort so that within a score+skips tie
    // the player who reached the current score FIRST is ranked above
    // those who caught up later. Zero means "hasn't scored yet this round".
    player.lastScoreAt = 0;
    player.cursor = -1;
    player.currentPuzzleId = null;
    player.currentNumbers = null;
    player.currentServedAt = 0;
    player.done = false;
  }

  /**
   * Move this player to the next puzzle in the SHARED queue. If they walk
   * past the end (the pool has 454+ puzzles per difficulty, so reaching
   * this is a real flex) we mark them `done` and return null — they stay
   * locked on a "you solved them all" screen until the round timer fires.
   * Mutates player.* state and returns the public puzzle payload (or null
   * if the round is over or the player has exhausted the queue).
   */
  _serveNext(player) {
    if (this.phase !== PHASES.ROUND) return null;
    player.cursor++;
    if (player.cursor >= this.sharedQueue.length) {
      player.done = true;
      player.cursor = this.sharedQueue.length; // pin so puzzleNumber stays sane
      player.currentPuzzleId = null;
      player.currentNumbers = null;
      player.currentServedAt = 0;
      return null;
    }
    const puzzle = this.sharedQueue[player.cursor];
    // The on-screen order was shuffled ONCE when the shared queue was built
    // (in _startSprint), so every player sees the identical order for puzzle
    // #N. We just hand out a copy here — the math is unchanged.
    player.currentNumbers = puzzle.numbers.slice();
    player.currentPuzzleId = puzzle.id;
    player.currentServedAt = Date.now();
    return this.getPuzzlePayloadFor(player.id);
  }

  /**
   * Player submitted a sequence of combine steps. We replay the steps with
   * exact rational arithmetic; if the final tile equals 24 they earn Kahoot
   * decay points based on how fast they solved and advance. If the steps
   * don't reach 24, we tell the client "wrong" so it can show the
   * shake/toast and re-render the puzzle from scratch (the server doesn't
   * change cursor; same puzzle remains current).
   */
  submitSolve({ playerId, puzzleId, steps }) {
    if (this.phase !== PHASES.ROUND) return { ok: false, reason: 'round-over' };
    const p = this.players.get(playerId);
    if (!p) return { ok: false, reason: 'unknown-player' };
    if (p.currentPuzzleId !== puzzleId) return { ok: false, reason: 'stale-puzzle' };
    const res = replay(p.currentNumbers, steps);
    if (!res.ok) return { ok: false, reason: res.reason };
    if (!res.reached24) {
      // Valid combines, but didn't reach 24. Don't advance; let the client
      // shake + auto-reset. We deliberately do NOT penalize.
      return { ok: true, accepted: false };
    }
    const responseMs = Date.now() - (p.currentServedAt || Date.now());
    const pointsAwarded = pointsForSolve(responseMs);
    p.score += pointsAwarded;
    p.solvedCount++;
    p.lastScoreAt = Date.now();
    const next = this._serveNext(p);
    return { ok: true, accepted: true, score: p.score, pointsAwarded, next, done: !!p.done };
  }

  requestSkip({ playerId, puzzleId }) {
    if (this.phase !== PHASES.ROUND) return { ok: false, reason: 'round-over' };
    const p = this.players.get(playerId);
    if (!p) return { ok: false, reason: 'unknown-player' };
    if (p.currentPuzzleId !== puzzleId) return { ok: false, reason: 'stale-puzzle' };
    const elapsed = Date.now() - p.currentServedAt;
    if (elapsed < SKIP_LOCKOUT_MS) {
      return { ok: false, reason: 'too-early', msRemaining: SKIP_LOCKOUT_MS - elapsed };
    }
    p.skippedCount++;
    // Flat penalty; negatives allowed so we don't clamp at zero.
    p.score -= SKIP_PENALTY;
    p.lastScoreAt = Date.now();
    // Track which puzzle was skipped so the player can review the answer
    // at round end. Capture BEFORE _serveNext clears currentPuzzleId.
    if (typeof p.currentPuzzleId === 'number') {
      p.skippedIds.push(p.currentPuzzleId);
    }
    const next = this._serveNext(p);
    return { ok: true, penalty: SKIP_PENALTY, score: p.score, next, done: !!p.done };
  }

  // ---------------- Race mode control ----------------

  _clearRaceTimers() {
    if (this._problemTimer) { clearTimeout(this._problemTimer); this._problemTimer = null; }
    if (this._raceRevealTimer) { clearTimeout(this._raceRevealTimer); this._raceRevealTimer = null; }
  }

  /**
   * Serve the next shared race problem to everyone. The four numbers are
   * shuffled ONCE here so the host spectator screen and every player see the
   * identical board. Arms the per-problem countdown; if it expires with no
   * winner we fall into the reveal with the canonical solution.
   */
  _serveRaceProblem() {
    this._clearRaceTimers();
    this.raceIndex++;
    if (this.raceIndex >= this.raceQueue.length) {
      // Practically unreachable (pool is 454+ per difficulty, target ≤ 15),
      // but reshuffle defensively so the race never runs dry.
      this.raceQueue = buildQueue(this.difficulty);
      this.raceIndex = 0;
    }
    const entry = this.raceQueue[this.raceIndex];
    this.raceRoundsPlayed++;
    this.currentRacePuzzle = {
      id: entry.id,
      numbers: fisherYates(entry.numbers.slice()),
    };
    this.raceWinnerId = null;
    this.raceWinningSolution = null;
    this.raceRevealReason = null;
    this.revealEndsAt = 0;
    this.problemStartTs = Date.now();
    this.problemEndsAt = this.problemStartTs + this.problemTimeLimitMs;
    this.phase = PHASES.RACE_PROBLEM;
    this._problemTimer = setTimeout(() => {
      this._problemTimer = null;
      this._endRaceProblem('timeout');
    }, this.problemTimeLimitMs + 50);
  }

  /**
   * Player submitted a candidate solution to the current race problem. The
   * FIRST valid solve (server arrival order) wins the point. Later correct
   * solves for the same problem are rejected as 'too-late'. Wrong combines
   * that don't reach 24 are a no-op (client shakes locally).
   */
  submitRaceSolve({ playerId, puzzleId, steps }) {
    if (this.phase !== PHASES.RACE_PROBLEM) return { ok: false, reason: 'not-live' };
    const p = this.players.get(playerId);
    if (!p) return { ok: false, reason: 'unknown-player' };
    if (!this.currentRacePuzzle || this.currentRacePuzzle.id !== puzzleId) {
      return { ok: false, reason: 'stale-puzzle' };
    }
    if (this.raceWinnerId) return { ok: true, accepted: false, reason: 'too-late' };
    const res = replay(this.currentRacePuzzle.numbers, steps);
    if (!res.ok) return { ok: false, reason: res.reason };
    if (!res.reached24) {
      // Valid combines but not 24 — don't end the problem, let them retry.
      return { ok: true, accepted: false };
    }
    this.raceWinnerId = p.id;
    this.raceRevealReason = 'solved';
    // Show the winner's actual solution; fall back to the canonical string
    // if for some reason we can't render their steps.
    this.raceWinningSolution =
      describeSolution(this.currentRacePuzzle.numbers, steps) || solutionFor(puzzleId);
    p.score += 1;
    p.solvedCount += 1;
    p.lastScoreAt = Date.now();
    this._enterRaceReveal();
    return {
      ok: true,
      accepted: true,
      won: true,
      score: p.score,
      gameOver: p.score >= this.targetScore,
    };
  }

  /** Per-problem timer fired with no winner → reveal the canonical solution. */
  _endRaceProblem(reason) {
    if (this.phase !== PHASES.RACE_PROBLEM) return;
    if (this._problemTimer) { clearTimeout(this._problemTimer); this._problemTimer = null; }
    this.raceWinnerId = null;
    this.raceRevealReason = reason || 'timeout';
    this.raceWinningSolution = solutionFor(
      this.currentRacePuzzle ? this.currentRacePuzzle.id : -1
    );
    this._enterRaceReveal();
    if (typeof this.onRaceProblemEnd === 'function') {
      try { this.onRaceProblemEnd(); } catch (_) {}
    }
  }

  /** Enter the reveal phase; arm auto-advance when enabled. */
  _enterRaceReveal() {
    this.phase = PHASES.RACE_REVEAL;
    if (this._problemTimer) { clearTimeout(this._problemTimer); this._problemTimer = null; }
    if (this.autoAdvanceMs > 0) {
      this.revealEndsAt = Date.now() + this.autoAdvanceMs;
      this._raceRevealTimer = setTimeout(() => {
        this._raceRevealTimer = null;
        if (typeof this.onRaceRevealEnd === 'function') {
          try { this.onRaceRevealEnd(); } catch (_) {}
        }
      }, this.autoAdvanceMs);
    } else {
      this.revealEndsAt = 0;
    }
  }

  /**
   * Advance from the reveal: if anyone has reached the target score the game
   * ends (FINAL), otherwise serve the next problem. Called by the host's
   * "Next problem" action AND by the auto-advance timer — both go through
   * here so manual and automatic paths are identical. The transport layer
   * inspects the returned phase to decide what to broadcast.
   */
  nextRaceProblem() {
    if (this.phase !== PHASES.RACE_REVEAL) return { ok: false, reason: 'not-reveal' };
    if (this._raceRevealTimer) { clearTimeout(this._raceRevealTimer); this._raceRevealTimer = null; }
    let champion = null;
    for (const p of this.players.values()) {
      if (p.score >= this.targetScore && (!champion || p.lastScoreAt < champion.lastScoreAt)) {
        champion = p;
      }
    }
    if (champion) {
      this.phase = PHASES.FINAL;
      return { ok: true, phase: PHASES.FINAL };
    }
    this._serveRaceProblem();
    return { ok: true, phase: PHASES.RACE_PROBLEM };
  }

  // ---------------- Views / serialization ----------------

  getRoundPublic() {
    return {
      phase: this.phase,
      roundEndsAt: this.roundEndsAt,
      serverNow: Date.now(),
      durationMs: this.durationMs,
      difficulty: this.difficulty,
    };
  }

  getIntroPublic() {
    return {
      endsAt: this.introEndsAt,
      serverNow: Date.now(),
      durationMs: INTRO_DURATION_MS,
      difficulty: this.difficulty,
    };
  }

  /** Public payload for the current live race problem (host + all players). */
  getRacePayload() {
    if (!this.currentRacePuzzle) return null;
    return {
      puzzleId: this.currentRacePuzzle.id,
      numbers: this.currentRacePuzzle.numbers.slice(),
      endsAt: this.problemEndsAt,
      serverNow: Date.now(),
      problemNumber: this.raceIndex + 1,
      targetScore: this.targetScore,
      difficulty: this.difficulty,
      autoAdvance: this.autoAdvanceMs > 0,
      leaderboard: this.getLeaderboard(),
    };
  }

  /** Public payload for the race reveal (winner / canonical solution). */
  getRaceReveal() {
    const winner = this.raceWinnerId ? this.players.get(this.raceWinnerId) : null;
    const lb = this.getLeaderboard();
    // Leaderboard is sorted score desc then earliest-to-reach, so the first
    // entry at/above target is the champion.
    const champ = lb.find((p) => p.score >= this.targetScore) || null;
    return {
      puzzleId: this.currentRacePuzzle ? this.currentRacePuzzle.id : null,
      numbers: this.currentRacePuzzle ? this.currentRacePuzzle.numbers.slice() : [],
      winner: winner ? { id: winner.id, name: winner.name } : null,
      solution: this.raceWinningSolution || null,
      reason: this.raceRevealReason || 'timeout',
      leaderboard: lb,
      targetScore: this.targetScore,
      gameOver: !!champ,
      championName: champ ? champ.name : null,
      revealEndsAt: this.revealEndsAt || 0,
      serverNow: Date.now(),
      autoAdvance: this.autoAdvanceMs > 0,
    };
  }

  getLeaderboard(limit) {
    const arr = Array.from(this.players.values())
      .map((p) => ({
        id: p.id,
        name: p.name,
        score: p.score,
        solvedCount: p.solvedCount,
        skippedCount: p.skippedCount,
        lastScoreAt: p.lastScoreAt || 0,
      }))
      // Sort: highest score first, then whoever reached the current score
      // earliest ranks above those who caught up later (lastScoreAt
      // ascending). Players who haven't scored yet share lastScoreAt = 0,
      // so they fall back to insertion order via Array's stable sort.
      // Skip count is intentionally NOT in the sort — every skip is
      // already baked into the score via SKIP_PENALTY.
      .sort((a, b) =>
        (b.score - a.score)
        || (a.lastScoreAt - b.lastScoreAt)
      );
    // Assign competition-style ranks so true ties share a rank (1, 1, 3).
    // With Kahoot scoring exact-score ties are rare but still possible
    // (e.g. two players who haven't scored yet).
    let prevScore = null;
    let prevRank = 0;
    arr.forEach((p, i) => {
      if (p.score === prevScore) {
        p.rank = prevRank;
      } else {
        p.rank = i + 1;
        prevScore = p.score;
        prevRank = p.rank;
      }
    });
    return typeof limit === 'number' ? arr.slice(0, limit) : arr;
  }

  /**
   * Per-player end-of-round payload sent privately to each socket so the
   * player can review puzzles they didn't finish. "Unfinished" means
   * skipped during the round, plus the in-flight puzzle they were on
   * when the timer expired (if any). Most recent unfinished first so the
   * in-flight one (freshest in the player's head) appears at the top.
   * Capped defensively at 50 entries — realistic max in a 5-min round
   * is well under 20.
   */
  getPersonalFinal(playerId) {
    const p = this.players.get(playerId);
    if (!p) return { unfinishedIds: [] };
    const unfinished = [];
    // In-flight puzzle: present if the timer caught the player mid-puzzle
    // (currentPuzzleId set AND they didn't just clear the queue). Goes
    // first so it's the prominent entry on the card.
    if (!p.done && typeof p.currentPuzzleId === 'number') {
      unfinished.push(p.currentPuzzleId);
    }
    // Then skipped puzzles, most-recent first.
    if (Array.isArray(p.skippedIds)) {
      for (let i = p.skippedIds.length - 1; i >= 0; i--) {
        unfinished.push(p.skippedIds[i]);
      }
    }
    return { unfinishedIds: unfinished.slice(0, 50) };
  }

  /**
   * Podium = the top scorers, including ties. If 3 people are tied for 1st,
   * the podium has 3 entries all at rank 1 and the silver/bronze slots are
   * empty. Otherwise we take top-3 by rank (ties at any tier are bundled).
   */
  getPodium() {
    const lb = this.getLeaderboard();
    if (lb.length === 0) return [];
    // Group by rank, then take groups until we have at least 3 entries OR
    // we've covered all ranks 1..3.
    const podium = [];
    let i = 0;
    while (i < lb.length && podium.length < 3) {
      const tierRank = lb[i].rank;
      if (tierRank > 3) break;
      while (i < lb.length && lb[i].rank === tierRank) {
        podium.push(lb[i]);
        i++;
      }
    }
    return podium;
  }

  getLobbyPlayers() {
    return Array.from(this.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      connected: p.connected,
      score: p.score || 0,
    }));
  }

  getPuzzlePayloadFor(playerId) {
    const p = this.players.get(playerId);
    if (!p || p.currentPuzzleId == null) return null;
    if (!p.currentNumbers) return null;
    return {
      puzzleId: p.currentPuzzleId,
      numbers: p.currentNumbers.slice(),
      servedAt: p.currentServedAt,
      skipEligibleAt: p.currentServedAt + SKIP_LOCKOUT_MS,
      serverNow: Date.now(),
      puzzleNumber: (p.solvedCount + p.skippedCount) + 1, // human-friendly counter
    };
  }

  reset() {
    if (this._roundTimer) { clearTimeout(this._roundTimer); this._roundTimer = null; }
    if (this._introTimer) { clearTimeout(this._introTimer); this._introTimer = null; }
    this._clearRaceTimers();
    this.phase = PHASES.LOBBY;
    this.players = new Map();
    this.difficulty = 'any';
    this.mode = 'sprint';
    this.durationMs = DEFAULT_DURATION_MIN * 60 * 1000;
    this.roundStartTs = 0;
    this.roundEndsAt = 0;
    this.introStartTs = 0;
    this.introEndsAt = 0;
    this.sharedQueue = [];
    // Race state
    this.targetScore = DEFAULT_TARGET_SCORE;
    this.problemTimeLimitMs = DEFAULT_PROBLEM_TIME_SEC * 1000;
    this.autoAdvanceMs = 0;
    this.raceQueue = [];
    this.raceIndex = -1;
    this.raceRoundsPlayed = 0;
    this.currentRacePuzzle = null;
    this.problemStartTs = 0;
    this.problemEndsAt = 0;
    this.raceWinnerId = null;
    this.raceWinningSolution = null;
    this.raceRevealReason = null;
    this.revealEndsAt = 0;
  }
}

function makePlayer(id, name, socketId) {
  return {
    id,
    name,
    socketId,
    connected: true,
    joinedAt: Date.now(),
    score: 0,
    solvedCount: 0,
    skippedCount: 0,
    // Timestamp of the player's most recent score increment. Initialized
    // to 0 here for shape; _initQueue resets it at the start of each round.
    lastScoreAt: 0,
    // Per-round cursor into Game.sharedQueue
    cursor: -1,
    currentPuzzleId: null,
    currentNumbers: null,
    currentServedAt: 0,
    // True once this player has walked past the end of the shared queue
    // (i.e. solved/skipped every puzzle in the round). Locks them out of
    // further puzzle serves until the round ends.
    done: false,
  };
}

module.exports = {
  Game,
  PHASES,
  MAX_NAME_LEN,
  SKIP_LOCKOUT_MS,
  DEFAULT_DURATION_MIN,
  DEFAULT_TARGET_SCORE,
  MIN_TARGET_SCORE,
  MAX_TARGET_SCORE,
  DEFAULT_PROBLEM_TIME_SEC,
  MIN_PROBLEM_TIME_SEC,
  MAX_PROBLEM_TIME_SEC,
};
