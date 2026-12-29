(function () {
  'use strict';

  const socket = io('/trivia', { transports: ['polling', 'websocket'] });

  // ---------------- Element refs ----------------
  const views = {
    lobby: document.getElementById('view-lobby'),
    intro: document.getElementById('view-intro'),
    question: document.getElementById('view-question'),
    reveal: document.getElementById('view-reveal'),
    final: document.getElementById('view-final'),
  };
  /** The 3D quiz stage behind the page (js/scene3d.js). Does nothing without WebGL. */
  function scene(kind, data) { if (window.Stage3D) window.Stage3D.tell('trivia', kind, data); }
  function show(name) {
    if (window.screenChange) window.screenChange(Object.keys(views).find(function (k) { return views[k].classList.contains('active'); }), name, ['lobby', 'reveal', 'final']);
    if (name !== 'final') {
      if (window.clearConfetti) window.clearConfetti();
      if (window.stopApplause) window.stopApplause();
    }
    if (name !== 'reveal' && typeof stopRevealAuto === 'function') stopRevealAuto();
    const currentName = Object.keys(views).find(function (k) {
      return views[k].classList.contains('active');
    });
    if (currentName === name) return;
    const incoming = views[name];
    if (!incoming) return;
    const outgoing = currentName ? views[currentName] : null;
    if (outgoing) {
      outgoing.classList.add('fading-out');
      setTimeout(function () {
        outgoing.classList.remove('active');
        outgoing.classList.remove('fading-out');
        incoming.classList.add('active');
      }, 350);
    } else {
      incoming.classList.add('active');
    }
  }

  // ---------------- Inline modal / toast ----------------
  // Shared shape: window.showAlert / window.showConfirm provided by /shared/modal.js.
  function showInlineConfirm(message, onYes, opts) {
    if (typeof window.showConfirm !== 'function') {
      // Fallback if the shared script failed to load.
      if (window.confirm(message)) onYes && onYes();
      return;
    }
    const okLabel = (opts && opts.okLabel) || 'Yes';
    window.showConfirm(message, okLabel, opts || {}).then(function (ok) {
      if (ok) onYes && onYes();
    });
  }

  function showToast(message) {
    if (typeof window.showToast === 'function' && window.showToast !== showToast) {
      window.showToast(message);
      return;
    }
    const t = document.createElement('div');
    t.className = 'inline-toast';
    t.textContent = message;
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add('visible'); }, 10);
    setTimeout(function () { t.classList.remove('visible'); setTimeout(function () { t.remove(); }, 300); }, 3000);
  }

  const joinUrlEl = document.getElementById('joinUrl');
  const qrImg = document.getElementById('qrImg');
  const playerList = document.getElementById('playerList');
  const playerCount = document.getElementById('playerCount');
  const startBtn = document.getElementById('startBtn');
  const startErrorEl = document.getElementById('startError');
  const catSelect = document.getElementById('catSelect');
  const diffSelect = document.getElementById('diffSelect');
  const countSelect = document.getElementById('countSelect');
  const timeSelect = document.getElementById('timeSelect');
  const autoAdvanceCheck = document.getElementById('autoAdvanceCheck');
  const loadingOverlay = document.getElementById('loadingOverlay');

  const qIndex = document.getElementById('qIndex');
  const qTotal = document.getElementById('qTotal');
  const qCat = document.getElementById('qCat');
  const qCatChip = document.getElementById('qCatChip');
  const qPrompt = document.getElementById('qPrompt');
  const answerGrid = document.getElementById('answerGrid');
  const answersReceived = document.getElementById('answersReceived');
  const answersTotal = document.getElementById('answersTotal');
  const timerRing = document.getElementById('timerRing');
  const timerText = document.getElementById('timerText');

  const introCountdown = document.getElementById('introCountdown');

  const rIndex = document.getElementById('rIndex');
  const rTotal = document.getElementById('rTotal');
  const rPrompt = document.getElementById('rPrompt');
  const barRows = document.getElementById('barRows');
  const leaderboard = document.getElementById('leaderboard');
  const nextBtn = document.getElementById('nextBtn');

  const podium = document.getElementById('podium');
  const fullLb = document.getElementById('fullLb');

  const fullscreenBtn = document.getElementById('fullscreenBtn');
  const muteReactionsBtn = document.getElementById('muteReactionsBtn');
  const resetBtn = document.getElementById('resetBtn');

  const sfxApplause = document.getElementById('sfx-applause');
  const sfxDrumroll = document.getElementById('sfx-drumroll');

  // ---------------- Wake Lock ----------------
  let wakeLock = null;
  async function acquireWakeLock() {
    if (!('wakeLock' in navigator)) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', function () { wakeLock = null; });
    } catch (e) { wakeLock = null; }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && wakeLock === null) acquireWakeLock();
  });
  acquireWakeLock();
  document.addEventListener('click', function once() {
    document.removeEventListener('click', once);
    if (wakeLock === null) acquireWakeLock();
  });

  // ---------------- Fullscreen ----------------
  fullscreenBtn.addEventListener('click', function () {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(function(){});
    } else {
      document.exitFullscreen();
    }
  });
  document.addEventListener('fullscreenchange', function () {
    fullscreenBtn.textContent = document.fullscreenElement ? '⛶ Exit' : '⛶ Fullscreen';
  });

  resetBtn.addEventListener('click', function () {
    showInlineConfirm('Reset the entire game? All players will be kicked.', function () {
      socket.emit('host:reset', {});
    }, { okLabel: 'Reset', danger: true });
  });

  // Hub button: confirm + reset before navigating so the next visit is fresh.
  var hubBtn = document.getElementById('hubBtn');
  if (hubBtn) {
    hubBtn.addEventListener('click', function (e) {
      e.preventDefault();
      var origin = { clientX: e.clientX, clientY: e.clientY, currentTarget: hubBtn };
      showInlineConfirm(
        'Leaving will reset the game and kick all players. Go back to the hub?',
        function () {
          var navigated = false;
          var go = function () {
            if (navigated) return;
            navigated = true;
            if (window.Iris && typeof window.Iris.transitionTo === 'function') {
              window.Iris.transitionTo('/', origin, window.Iris.HUB);
            } else {
              window.location.href = '/';
            }
          };
          socket.emit('host:leave', {}, go);
          // Fallback in case the ack never comes (e.g. socket disconnected).
          setTimeout(go, 600);
        },
        { okLabel: 'Leave & Reset', danger: true }
      );
    });
  }

  // ---------------- Mute player reactions ----------------
  let reactionsMuted = false;
  function updateMuteReactionsBtn() {
    if (!muteReactionsBtn) return;
    if (reactionsMuted) {
      muteReactionsBtn.textContent = '🔕 Reactions: Off';
      muteReactionsBtn.classList.add('is-muted');
      muteReactionsBtn.title = 'Player reactions are muted — click to allow';
    } else {
      muteReactionsBtn.textContent = '🔔 Reactions: On';
      muteReactionsBtn.classList.remove('is-muted');
      muteReactionsBtn.title = 'Click to mute all player reactions';
    }
  }
  updateMuteReactionsBtn();
  if (muteReactionsBtn) {
    muteReactionsBtn.addEventListener('click', function () {
      const next = !reactionsMuted;
      socket.emit('host:setReactionsMuted', { muted: next }, function (res) {
        if (res && res.ok) {
          reactionsMuted = !!res.reactionsMuted;
          updateMuteReactionsBtn();
        }
      });
    });
  }
  socket.on('state:reactionsMuted', function (p) {
    reactionsMuted = !!(p && p.muted);
    updateMuteReactionsBtn();
  });

  // ---------------- Auto-enter on load ----------------
  socket.on('connect', function () {
    socket.emit('host:auth', {}, function (res) {
      if (!res || !res.ok) return;
      qTotal.textContent = res.questionsTotal || '—';
      rTotal.textContent = res.questionsTotal || '—';
      reactionsMuted = !!res.reactionsMuted;
      updateMuteReactionsBtn();
      if (res.phase === 'LOBBY') enterLobby(res);
      // Signal to the iris transition (if any) that the page is ready.
      if (window.Iris && typeof window.Iris.ready === 'function') {
        window.Iris.ready();
      }
    });
  });

  function enterLobby(initial) {
    show('lobby');
    qTotal.textContent = initial.questionsTotal || '—';
    rTotal.textContent = initial.questionsTotal || '—';
    renderQR();
    renderLobby({ players: initial.players });
  }

  // ---------------- QR ----------------
  function renderQR() {
    fetch('/api/trivia/config')
      .then(function (r) { return r.json(); })
      .then(function (cfg) {
        const url = (cfg && cfg.joinUrl) || (window.location.origin + '/trivia/join');
        joinUrlEl.textContent = url.replace(/^https?:\/\//, '');
        qrImg.src = '/api/trivia/qr?url=' + encodeURIComponent(url);
      })
      .catch(function () {
        const url = window.location.origin + '/trivia/join';
        joinUrlEl.textContent = url.replace(/^https?:\/\//, '');
        qrImg.src = '/api/trivia/qr?url=' + encodeURIComponent(url);
      });
  }

  // ---------------- Categories ----------------
  fetch('/api/trivia/categories')
    .then(function (r) { return r.json(); })
    .then(function (data) {
      if (!data || !Array.isArray(data.categories)) return;
      data.categories.forEach(function (c) {
        const opt = document.createElement('option');
        opt.value = String(c.id);
        opt.textContent = c.name;
        catSelect.appendChild(opt);
      });
    })
    .catch(function () {
      // categories optional — Any-category still works
    });

  // ---------------- Join ding (matches Empire host lobby ding) ----------------
  // Reuses the existing getAudioCtx() defined later in this file via closure
  // hoisting (function declarations are hoisted).
  function playDing() {
    const ctx = getAudioCtx();
    if (!ctx || ctx.state === 'suspended') return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.4);
  }
  document.addEventListener('click', function () { try { getAudioCtx(); } catch (_) {} }, { once: true });
  let lastLobbyPlayerCount = -1;

  // ---------------- Lobby ----------------
  function renderLobby(s) {
    const players = s.players || [];
    if (lastLobbyPlayerCount >= 0 && players.length > lastLobbyPlayerCount) {
      playDing();
    }
    lastLobbyPlayerCount = players.length;
    playerCount.textContent = players.length;
    playerList.innerHTML = players.map(function (p) {
      const cls = 'player-chip' + (p.connected ? '' : ' disconnected');
      return '<div class="' + cls + '" data-pid="' + p.id + '" title="Click to remove">' + escapeHtml(p.name) + '</div>';
    }).join('');
    startBtn.disabled = players.length === 0;
    if (window.Stage3D) window.Stage3D.lobby('trivia', s);
  }

  playerList.addEventListener('click', function (e) {
    const chip = e.target.closest('.player-chip');
    if (!chip) return;
    const pid = chip.dataset.pid;
    const name = chip.textContent;
    showInlineConfirm('Remove "' + name + '" from the game?', function () {
      socket.emit('host:kick', { playerId: pid });
    }, { okLabel: 'Kick', danger: true });
  });

  function setLoading(on) {
    if (!loadingOverlay) return;
    loadingOverlay.hidden = !on;
    startBtn.disabled = on;
  }

  startBtn.addEventListener('click', function () {
    startErrorEl.hidden = true;
    startErrorEl.textContent = '';
    const opts = {
      category: catSelect.value || null,
      difficulty: diffSelect.value || null,
      amount: parseInt(countSelect.value, 10) || 10,
      timeLimitSec: parseInt(timeSelect.value, 10) || 20,
      autoAdvance: !!(autoAdvanceCheck && autoAdvanceCheck.checked),
    };
    setLoading(true);
    socket.emit('host:start', opts, function (res) {
      setLoading(false);
      if (!res || !res.ok) {
        const msg = (res && (res.message || res.reason)) || 'Could not start the game.';
        startErrorEl.textContent = msg;
        startErrorEl.hidden = false;
      }
    });
  });

  socket.on('host:startLoading', function () { setLoading(true); });
  socket.on('host:startError', function (p) {
    setLoading(false);
    startErrorEl.textContent = (p && p.message) || 'Could not start.';
    startErrorEl.hidden = false;
  });

  const CHOICE_LETTERS = ['A', 'B', 'C', 'D'];
  function shapeHTML(i) { return '<span class="choice-letter">' + (CHOICE_LETTERS[i] || '') + '</span>'; }
  let currentQ = null;
  let qTimer = null;
  let lastTickSec = null;

  // ---------------- Server clock sync ----------------
  let clockOffset = 0;
  function serverNow() { return Date.now() + clockOffset; }

  // ---------------- Synth tick (Web Audio API) ----------------
  let audioCtx = null;
  function getAudioCtx() {
    if (audioCtx) return audioCtx;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
    return audioCtx;
  }
  function unlockAudio() {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(function(){});
    try {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.001);
    } catch (e) {}
  }
  ['click', 'keydown', 'touchstart'].forEach(function (evt) {
    window.addEventListener(evt, unlockAudio, { once: false, capture: true });
  });

  function playTick(secLeft) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      ctx.resume().catch(function(){});
      if (ctx.state !== 'running') return;
    }
    const t = ctx.currentTime;
    const isFinal = secLeft === 0;
    const vol = isFinal ? 1.0 : 0.4 + (5 - secLeft) * 0.14;
    const freq = isFinal ? 1320 : 880;
    const dur = isFinal ? 0.55 : 0.12;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.01);
    gain.gain.setValueAtTime(vol, t + dur - 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  // ---------------- Next-question cue (Web Audio) ----------------
  // Descending two-note "doorbell" attention chime played when each new
  // question appears, signalling players to glance at the host screen.
  // Deliberately distinct (descending, longer bell decay) from the ascending
  // reveal chime so it doesn't read as "everyone answered". Skipped for the
  // very first question, which already follows the intro fanfare.
  function playNextQuestionCue() {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      ctx.resume().catch(function(){});
      if (ctx.state !== 'running') return;
    }
    const t0 = ctx.currentTime;
    const notes = [
      { freq: 1174.66, start: 0.00, dur: 0.55 }, // D6  (ding)
      { freq: 880.00,  start: 0.26, dur: 0.70 }, // A5  (dong)
    ];
    notes.forEach(function (n) {
      [
        { type: 'sine',     freq: n.freq,       vol: 0.5  },
        { type: 'triangle', freq: n.freq * 3.0, vol: 0.08 },
      ].forEach(function (layer) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = layer.type;
        osc.frequency.value = layer.freq;
        const t = t0 + n.start;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(layer.vol, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + n.dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + n.dur + 0.05);
      });
    });
  }

  // ---------------- Celebration sound ----------------
  // Uses /trivia/assets/sounds/applause.mp3 (shipped). Synth fallback if missing.
  let applauseFileAvailable = null;
  if (sfxApplause) {
    sfxApplause.addEventListener('canplaythrough', function () { applauseFileAvailable = true; });
    sfxApplause.addEventListener('error', function () { applauseFileAvailable = false; });
  }
  function playApplause(durationSec) {
    if (sfxApplause && applauseFileAvailable === true) {
      try { sfxApplause.currentTime = 0; sfxApplause.play().catch(function(){}); } catch (e) {}
      return;
    }
    playApplauseSynth(durationSec || 4);
  }
  function playApplauseSynth(durationSec) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      ctx.resume().catch(function(){});
      if (ctx.state !== 'running') return;
    }
    const t0 = ctx.currentTime;
    const dur = Math.max(1.0, durationSec || 4);
    const sampleRate = ctx.sampleRate;
    const clapLen = Math.floor(sampleRate * 0.05);
    const clapBuf = ctx.createBuffer(1, clapLen, sampleRate);
    const clapData = clapBuf.getChannelData(0);
    for (let i = 0; i < clapLen; i++) clapData[i] = (Math.random() * 2 - 1);
    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    if (window.trackApplause) window.trackApplause(master);
    const peakDensity = 24;
    const totalClaps = Math.floor(peakDensity * dur);
    for (let i = 0; i < totalClaps; i++) {
      const when = Math.random() * dur;
      let densityScale;
      if (when < 0.4) densityScale = when / 0.4;
      else if (when < dur - 0.6) densityScale = 1.0;
      else densityScale = Math.max(0, (dur - when) / 0.6);
      if (Math.random() > densityScale) continue;
      const t = t0 + when;
      const src = ctx.createBufferSource();
      src.buffer = clapBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1700 + Math.random() * 1500;
      bp.Q.value = 1.0 + Math.random() * 0.6;
      const env = ctx.createGain();
      const peakVol = 0.2 + Math.random() * 0.25;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(peakVol, t + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.05 + Math.random() * 0.03);
      let lastNode = env;
      if (ctx.createStereoPanner) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = (Math.random() * 2 - 1) * 0.7;
        env.connect(pan);
        lastNode = pan;
      }
      src.connect(bp).connect(env);
      lastNode.connect(master);
      src.start(t);
      src.stop(t + 0.06);
    }
  }

  function playCheerChord(tier) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      ctx.resume().catch(function(){});
      if (ctx.state !== 'running') return;
    }
    const t = ctx.currentTime;
    const chords = {
      3: { freqs: [261.63, 329.63, 392.00],          dur: 0.9, vol: 0.45 },
      2: { freqs: [329.63, 415.30, 493.88],          dur: 1.1, vol: 0.55 },
      1: { freqs: [392.00, 493.88, 587.33, 783.99],  dur: 1.6, vol: 0.7  },
    };
    const c = chords[tier] || chords[3];
    c.freqs.forEach(function (f, i) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const startGain = c.vol / c.freqs.length;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(startGain, t + 0.02 + i * 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + c.dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + c.dur + 0.05);
    });
  }

  function playStartFanfare() {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      ctx.resume().catch(function(){});
      if (ctx.state !== 'running') return;
    }
    const t0 = ctx.currentTime;
    const notes = [
      { freq: 523.25, start: 0.00, dur: 0.22 },
      { freq: 659.25, start: 0.14, dur: 0.22 },
      { freq: 783.99, start: 0.28, dur: 0.55 },
    ];
    notes.forEach(function (n) {
      [
        { type: 'triangle', freq: n.freq,       vol: 0.45 },
        { type: 'sine',     freq: n.freq * 0.5, vol: 0.18 },
      ].forEach(function (layer) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = layer.type;
        osc.frequency.value = layer.freq;
        const t = t0 + n.start;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(layer.vol, t + 0.015);
        gain.gain.setValueAtTime(layer.vol, t + n.dur - 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + n.dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + n.dur + 0.05);
      });
    });
  }

  // ---------------- Sting overlay ----------------
  var STING_VISIBLE_MS = 2200;
  var STING_FADE_MS = 350;
  // Wall-clock deadline (Date.now() ms) by which whichever sting is
  // currently on screen should be fully cleared. Used by the
  // visibilitychange watchdog below to force-clear a stuck overlay if
  // the tab was hidden through the entire show/hide window. Shared by
  // playSting() ("Time's up!") and
  // showFinalQuestionSting() ("🏆 Final Question!") — these are mutually
  // exclusive in the game state machine, so a single deadline is safe.
  var stingClearAt = 0;
  function playSting(reason, done) {
    var overlay = document.getElementById('stingOverlay');
    var textEl = document.getElementById('stingText');
    if (!overlay || !textEl) {
      if (typeof done === 'function') done();
      return;
    }
    var copy =
      reason === 'timeout' ? "Time's up!" :
      'Results';
    textEl.textContent = copy;
    overlay.classList.remove('timeout');
    overlay.classList.add(reason);
    // Add .visible SYNCHRONOUSLY. Previously this used requestAnimationFrame,
    // but rAF callbacks do NOT fire while the tab is hidden, whereas the
    // cleanup setTimeouts below DO still fire (throttled). When the tab was
    // hidden across the whole sting window, the cleanup ran with .visible
    // never added; on tab-return the queued rAF finally added .visible with
    // no cleanup left — leaving the overlay stuck. The CSS transition still
    // fires from a synchronous class add (overlay is a permanent opacity:0
    // node, so toggling .visible is a clean 0→1 transition).
    overlay.classList.add('visible');
    stingClearAt = Date.now() + STING_VISIBLE_MS + STING_FADE_MS;
    if (typeof done === 'function') {
      setTimeout(done, STING_VISIBLE_MS - STING_FADE_MS);
    }
    setTimeout(function () { overlay.classList.remove('visible'); }, STING_VISIBLE_MS);
  }

  function playRevealChime() {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      ctx.resume().catch(function(){});
      if (ctx.state !== 'running') return;
    }
    const t0 = ctx.currentTime;
    const notes = [
      { freq: 783.99, start: 0.00, dur: 0.32 },
      { freq: 1046.50, start: 0.13, dur: 0.45 },
    ];
    notes.forEach(function (n) {
      [
        { type: 'triangle', freq: n.freq,       vol: 0.30 },
        { type: 'sine',     freq: n.freq * 2,   vol: 0.10 },
      ].forEach(function (layer) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = layer.type;
        osc.frequency.value = layer.freq;
        const t = t0 + n.start;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(layer.vol, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + n.dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + n.dur + 0.05);
      });
    });
  }

  // Drumroll for podium suspense. Prefers /trivia/assets/sounds/drumroll.mp3
  // (capped to `durationSec` so the file's "tada" tail is never heard).
  // Falls back to a lightweight synth if the file is unavailable.
  let drumrollFileAvailable = null;
  if (sfxDrumroll) {
    sfxDrumroll.volume = 0.85;
    // `loadeddata` fires earlier than `canplaythrough` and is enough for our clip.
    sfxDrumroll.addEventListener('loadeddata',     function () { drumrollFileAvailable = true; });
    sfxDrumroll.addEventListener('canplaythrough', function () { drumrollFileAvailable = true; });
    sfxDrumroll.addEventListener('error',          function () { drumrollFileAvailable = false; });
    try { sfxDrumroll.load(); } catch (_) {}
  }

  function playDrumroll(durationSec) {
    var dur = Math.max(0.4, durationSec || 1.2);
    var fileReady = sfxDrumroll &&
      (drumrollFileAvailable === true || sfxDrumroll.readyState >= 2);
    if (fileReady && drumrollFileAvailable !== false) {
      var stopped = false;
      var cutoffTimer = null;
      try {
        sfxDrumroll.currentTime = 0;
        var p = sfxDrumroll.play();
        if (p && typeof p.catch === 'function') {
          p.catch(function (err) {
            // Transient errors (e.g. play() interrupted by pause()) are
            // common when reusing one <audio> across reveals. Don't blacklist
            // the file permanently — the next reveal can try again.
            console.warn('[drumroll] file play failed for this beat:', err);
          });
        }
      } catch (e) {
        // Hard error: fall back to synth this time only.
        return playDrumrollSynth(dur);
      }
      // Hard-stop after `dur` seconds so the trailing "tada" never plays.
      cutoffTimer = setTimeout(function () {
        try { sfxDrumroll.pause(); sfxDrumroll.currentTime = 0; } catch (_) {}
      }, dur * 1000);
      return function stop() {
        if (stopped) return;
        stopped = true;
        if (cutoffTimer) { clearTimeout(cutoffTimer); cutoffTimer = null; }
        try { sfxDrumroll.pause(); sfxDrumroll.currentTime = 0; } catch (_) {}
      };
    }
    return playDrumrollSynth(dur);
  }

  // Lightweight synth drumroll (fallback if drumroll.mp3 is unavailable).
  function playDrumrollSynth(durationSec) {
    var dur = Math.max(0.4, durationSec || 1.2);
    var stoppers = [];
    var stopped = false;
    var ctx = getAudioCtx();
    if (!ctx) return function () {};
    if (ctx.state !== 'running') ctx.resume().catch(function () {});
    var t0 = ctx.currentTime;
    var hitsPerSec = 22;
    var totalHits = Math.floor(dur * hitsPerSec);
    for (var i = 0; i < totalHits; i++) {
      var when = t0 + (i / hitsPerSec);
      var progress = i / totalHits;
      var vol = 0.08 + progress * 0.35;
      var bufferSize = Math.floor(ctx.sampleRate * 0.04);
      var buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      var data = buffer.getChannelData(0);
      for (var s = 0; s < bufferSize; s++) data[s] = (Math.random() * 2 - 1) * (1 - s / bufferSize);
      var src = ctx.createBufferSource();
      src.buffer = buffer;
      var filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 220;
      var gain = ctx.createGain();
      gain.gain.value = vol;
      src.connect(filt).connect(gain).connect(ctx.destination);
      src.start(when);
      src.stop(when + 0.05);
      stoppers.push(src);
    }
    return function stop() {
      if (stopped) return;
      stopped = true;
      stoppers.forEach(function (s) { try { s.stop(); } catch (_) {} });
    };
  }

  // ---------------- Question rendering ----------------
  function renderQuestion(q) {
    currentQ = q;
    lastTickSec = null;
    scene('question', q);
    // Capture the client/server clock offset NOW, while the socket event is
    // still fresh. startQTimer below may be deferred via requestAnimationFrame,
    // which is paused on hidden tabs — if we let startQTimer recalc the offset
    // from a delayed q.serverNow it will skew the displayed countdown.
    if (typeof q.serverNow === 'number') clockOffset = q.serverNow - Date.now();
    const wasPromptOnly = document.body.classList.contains('host-prompt-only');
    show('question');
    qIndex.textContent = q.index + 1;
    qTotal.textContent = q.total;
    qPrompt.textContent = q.prompt;
    if (qCat && qCatChip) {
      var catText = q.category || '';
      qCat.textContent = catText;
      qCatChip.hidden = !catText;
    }

    const needsTiles =
      !wasPromptOnly ||
      answerGrid.children.length !== q.choices.length ||
      Array.from(answerGrid.children).some(function (c, i) {
        const txt = c.querySelector('.text');
        return !txt || txt.textContent !== q.choices[i];
      });
    if (needsTiles) {
      answerGrid.innerHTML = q.choices.map(function (c, i) {
        return (
          '<div class="answer-card tile-color-' + i + '" data-idx="' + i + '">' +
            '<div class="shape">' + shapeHTML(i) + '</div>' +
            '<div class="text">' + escapeHtml(c) + '</div>' +
          '</div>'
        );
      }).join('');
    }

    answersReceived.textContent = '0';

    if (wasPromptOnly) {
      requestAnimationFrame(function () {
        document.body.classList.remove('host-prompt-only');
        startQTimer(q);
      });
    } else {
      document.body.classList.remove('host-prompt-only');
      startQTimer(q);
    }
  }

  // ---------------- Intro ----------------
  let introTimer = null;
  function stopIntroTimer() {
    if (introTimer) { clearInterval(introTimer); introTimer = null; }
  }
  function renderIntro(payload) {
    stopQTimer();
    stopIntroTimer();
    show('intro');
    scene('intro', payload);
    if (payload && typeof payload.serverNow === 'number') {
      clockOffset = payload.serverNow - Date.now();
    }
    const endsAt = (payload && payload.endsAt) || (Date.now() + 5000);
    function tick() {
      const left = Math.max(0, Math.ceil((endsAt - serverNow()) / 1000));
      if (introCountdown) introCountdown.textContent = left <= 0 ? 'Go!' : String(left);
      if (left <= 0) stopIntroTimer();
    }
    tick();
    introTimer = setInterval(tick, 200);
    playStartFanfare();
  }

  // ---------------- Prompt (read-the-question lead-in) ----------------
  function renderPrompt(p) {
    stopQTimer();
    stopIntroTimer();
    show('question');
    // Chime players to look up at the host screen for each new question after
    // the first (the first question follows the intro fanfare).
    if (p && typeof p.index === 'number' && p.index > 0) playNextQuestionCue();
    // For the very last question, briefly show a "🏆 Final Question!" splash
    // before the prompt content becomes readable. The server has padded this
    // prompt phase with extra time so the regular cadence is preserved.
    scene('prompt', p);
    if (p && p.isLastQuestion) {
      showFinalQuestionSting();
    }
    qIndex.textContent = (p.index + 1);
    qTotal.textContent = p.total;
    qPrompt.textContent = p.prompt;
    if (qCat && qCatChip) {
      var catText = p.category || '';
      qCat.textContent = catText;
      qCatChip.hidden = !catText;
    }
    if (Array.isArray(p.choices) && p.choices.length === 4) {
      answerGrid.innerHTML = p.choices.map(function (c, i) {
        return (
          '<div class="answer-card tile-color-' + i + '" data-idx="' + i + '">' +
            '<div class="shape">' + shapeHTML(i) + '</div>' +
            '<div class="text">' + escapeHtml(c) + '</div>' +
          '</div>'
        );
      }).join('');
    } else {
      answerGrid.innerHTML = '';
    }
    answersReceived.textContent = '0';
    if (timerText && p.timeLimitSec) timerText.textContent = String(p.timeLimitSec);
    if (timerRing) timerRing.style.setProperty('--pct', '100');
    document.body.classList.add('host-prompt-only', 'host-prompt-instant');
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        document.body.classList.remove('host-prompt-instant');
      });
    });
    if (p && typeof p.serverNow === 'number') {
      clockOffset = p.serverNow - Date.now();
    }
  }

  function startQTimer(q) {
    stopQTimer();
    const totalMs = q.timeLimitSec * 1000;
    let lastSec = -1;
    let urgent = false;
    const update = function () {
      const msLeft = Math.max(0, q.endsAt - serverNow());
      const secLeft = Math.ceil(msLeft / 1000);
      const pct = Math.max(0, (msLeft / totalMs) * 100);
      // Ring updates every frame for smoothness; cheap single style write.
      timerRing.style.setProperty('--pct', pct.toFixed(1));
      // Text + urgent + tick fire only on second-boundary changes.
      if (secLeft !== lastSec) {
        lastSec = secLeft;
        timerText.textContent = String(secLeft);
        const shouldUrgent = secLeft <= 5 && msLeft > 0;
        if (shouldUrgent !== urgent) {
          urgent = shouldUrgent;
          timerRing.classList.toggle('urgent', urgent);
        }
        if (secLeft >= 0 && secLeft <= 5 && secLeft !== lastTickSec) {
          lastTickSec = secLeft;
          playTick(secLeft);
        }
      }
      if (msLeft <= 0) { stopQTimer(); return; }
      qTimer = requestAnimationFrame(update);
    };
    qTimer = requestAnimationFrame(update);
  }
  function stopQTimer() {
    if (qTimer) { cancelAnimationFrame(qTimer); qTimer = null; }
    if (timerRing) timerRing.classList.remove('urgent');
  }

  function showFinalQuestionSting() {
    const ov = document.getElementById('stingOverlay');
    const txt = document.getElementById('stingText');
    if (!ov || !txt) return;
    txt.textContent = '🏆 Final Question!';
    ov.classList.remove('timeout');
    // Hide the question content underneath so the splash doesn't compete with it.
    document.body.classList.add('host-final-intro');
    document.body.classList.remove('host-final-intro-fading');
    // Show the splash.
    ov.classList.add('visible', 'final-question');
    // Arm the shared watchdog so this splash can't get stuck on screen
    // either if the tab was hidden through its entire 5.2s lifecycle.
    stingClearAt = Date.now() + 5200;
    // After the hold, start the splash leaving AND fade the prompt content in
    // at the same moment so it feels like one continuous transition.
    setTimeout(function () {
      ov.classList.remove('visible');
      document.body.classList.add('host-final-intro-fading');
    }, 3700);
    // Once the leave transition is done, clean up classes.
    setTimeout(function () {
      ov.classList.remove('final-question');
      document.body.classList.remove('host-final-intro', 'host-final-intro-fading');
    }, 5200);
  }

  // Watchdog: if the host tab was hidden through an entire sting lifetime,
  // tab-visibility races can leave the overlay stuck on screen. The
  // synchronous .visible adds above prevent the primary failure mode; this
  // is belt-and-suspenders for any future timing path. When the tab becomes
  // visible AFTER the sting's expected clear-by deadline (+500ms grace so
  // the normal cleanup setTimeout wins during a brief tab-flip), force-clear
  // every sting class on the overlay AND the body classes the final-question
  // splash sets. Class removal is idempotent, so over-cleanup is safe.
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    if (stingClearAt === 0) return;
    if (Date.now() < stingClearAt + 500) return; // still inside expected window
    var overlay = document.getElementById('stingOverlay');
    if (overlay) {
      overlay.classList.remove('visible', 'timeout', 'final-question');
    }
    document.body.classList.remove('host-final-intro', 'host-final-intro-fading');
    stingClearAt = 0;
  });

  // ---------------- Reveal ----------------
  function renderReveal(r) {
    stopQTimer();
    stopRevealAuto();
    show('reveal');

    const q = currentQ || { prompt: '', choices: ['', '', '', ''] };
    rIndex.textContent = r.index + 1;
    rTotal.textContent = r.total;
    rPrompt.textContent = q.prompt;
    scene('reveal', Object.assign({ choices: q.choices }, r));

    Array.from(answerGrid.children).forEach(function (card) {
      const idx = parseInt(card.dataset.idx, 10);
      card.classList.toggle('correct', idx === r.correctIndex);
      card.classList.toggle('dim', idx !== r.correctIndex);
    });

    const total = r.distribution.reduce(function (a, b) { return a + b; }, 0) || 1;
    barRows.innerHTML = [0,1,2,3].map(function (i) {
      const count = r.distribution[i];
      const pct = (count / total) * 100;
      const isCorrect = i === r.correctIndex;
      const colorVar = ['--ans-a','--ans-b','--ans-c','--ans-d'][i];
      const choiceText = (q.choices && q.choices[i]) || '';
      // Same escaped string powers the element content, the native `title`
      // fallback tooltip, and the `data-full` attribute used by the CSS
      // hover bubble (host.css). escapeHtml() covers " and ' so it's safe.
      const choiceEsc = escapeHtml(choiceText);
      const indicator = isCorrect
        ? '<div class="row-indicator correct-check" aria-label="Correct answer">✓</div>'
        : '<div class="row-indicator" aria-hidden="true"></div>';
      return (
        '<div class="bar-row ' + (isCorrect ? 'correct' : '') + '">' +
          '<div class="shape" style="color: var(' + colorVar + ')">' + shapeHTML(i) + '</div>' +
          // tabindex=0 lets keyboard users Tab to each row to surface the
          // tooltip via :focus (mirrors the :hover reveal).
          '<div class="choice-text" title="' + choiceEsc + '" data-full="' + choiceEsc + '" tabindex="0">' + choiceEsc + '</div>' +
          '<div class="bar"><div class="bar-fill" style="width:' + pct.toFixed(1) + '%; background: var(' + colorVar + ')"></div></div>' +
          '<div class="count">' + count + '</div>' +
          indicator +
        '</div>'
      );
    }).join('');

    leaderboard.innerHTML = r.leaderboardTop5.map(function (e) {
      return (
        '<div class="lb-row">' +
          '<div class="rank">' + e.rank + '</div>' +
          '<div class="name">' + escapeHtml(e.name) + '</div>' +
          '<div class="score">' + e.score + '</div>' +
        '</div>'
      );
    }).join('');

    var lbPanel = document.getElementById('leaderboardPanel');
    var revealGrid = document.getElementById('revealGrid');
    if (lbPanel) lbPanel.style.display = r.isLastQuestion ? 'none' : '';
    if (revealGrid) revealGrid.classList.toggle('solo', !!r.isLastQuestion);

    if (r.isLastQuestion) {
      nextBtn.textContent = '🏆 Show final results →';
      nextBtn.classList.remove('btn-primary');
      nextBtn.classList.add('btn-accent');
    } else {
      nextBtn.textContent = 'Next question →';
      nextBtn.classList.remove('btn-accent');
      nextBtn.classList.add('btn-primary');
    }

    // Auto-advance countdown: the server fires after revealEndsAt; reflect
    // the remaining seconds in the button label so the host knows it's coming
    // (they can still click early).
    if (r.autoAdvance && r.revealEndsAt) {
      var baseLabel = nextBtn.textContent;
      var tick = function () {
        var left = Math.max(0, Math.ceil((r.revealEndsAt - serverNow()) / 1000));
        nextBtn.textContent = baseLabel + ' (' + left + 's)';
        if (left <= 0) stopRevealAuto();
      };
      tick();
      revealAutoTimer = setInterval(tick, 250);
    }
  }

  var revealAutoTimer = null;
  function stopRevealAuto() {
    if (revealAutoTimer) { clearInterval(revealAutoTimer); revealAutoTimer = null; }
  }

  nextBtn.addEventListener('click', function () {
    stopRevealAuto();
    socket.emit('host:next', {}, function () {});
  });

  // ---------------- Final ----------------
  var SUSPENSE_MS = 3000;
  var REVEAL_HOLD_MS = 1700;
  var SCORE_ROLL_MS = 900;

  function renderFinal(f) {
    show('final');
    scene('final', f);
    var congratsEl = document.getElementById('finalCongrats');
    if (congratsEl) congratsEl.classList.remove('visible');

    var INTRO_MS = 3000;
    var intro = document.getElementById('resultsIntro');
    var finalView = document.querySelector('.final-view');
    if (finalView) finalView.classList.add('pre-reveal');
    if (intro) {
      intro.classList.remove('hide');
      requestAnimationFrame(function () { intro.classList.add('show'); });
    }
    setTimeout(function () {
      if (intro) { intro.classList.remove('show'); intro.classList.add('hide'); }
      setTimeout(function () {
        if (finalView) finalView.classList.remove('pre-reveal');
        runPodiumReveal(f);
      }, 650);
    }, INTRO_MS);
  }

  function runPodiumReveal(f) {
    // `podiumGroups` buckets players by DISTINCT rank (up to 3 groups), so
    // a tied group at any spot is rendered together in one card with a TIE
    // pill and medals follow rank. Fall back to the legacy flat `podium`
    // array (one player per group) if the server didn't send groups.
    var groups = (f && f.podiumGroups) || [];
    if (groups.length === 0 && f && f.podium && f.podium.length) {
      groups = f.podium.map(function (e) {
        return { rank: e.rank, score: e.score, players: [{ id: e.id, name: e.name }] };
      });
    }
    var g1 = groups[0]; // rank 1 (winner group)
    var g2 = groups[1]; // next distinct rank (may be undefined on a big tie)
    var g3 = groups[2];

    podium.innerHTML =
      podiumCell('place-2', '🥈', g2) +
      podiumCell('place-1', '🥇', g1) +
      podiumCell('place-3', '🥉', g3);

    fullLb.innerHTML =
      '<h3 style="margin-top:0;">Full scores</h3>' +
      (f.fullLeaderboard || []).map(function (e) {
        return (
          '<div class="lb-row">' +
            '<div class="rank">' + e.rank + '</div>' +
            '<div class="name">' + escapeHtml(e.name) + '</div>' +
            '<div class="score">' + e.score + '</div>' +
          '</div>'
        );
      }).join('');
    fullLb.classList.remove('visible');

    var steps = podium.querySelectorAll('.podium-step');
    // steps[0] = 2nd slot, steps[1] = 1st slot, steps[2] = 3rd slot.
    // Build the reveal queue bottom-up by rank, skipping any rank group
    // that doesn't exist (so a giant rank-1 tie just reveals one card).
    function suspenseLabel(tier, tied) {
      if (tier === 3) return tied ? 'Tied for third are…' : 'Third place is…';
      if (tier === 2) return tied ? 'Tied for second are…' : 'Second place is…';
      return tied ? 'And tied for the win are…' : 'And the winner is…';
    }
    var revealQueue = [];
    if (g3) revealQueue.push({ el: steps[2], group: g3, tier: 3, label: suspenseLabel(3, g3.players.length > 1), isWinner: false });
    if (g2) revealQueue.push({ el: steps[0], group: g2, tier: 2, label: suspenseLabel(2, g2.players.length > 1), isWinner: false });
    if (g1) revealQueue.push({ el: steps[1], group: g1, tier: 1, label: suspenseLabel(1, g1.players.length > 1), isWinner: true  });

    revealQueue.forEach(function (slot) {
      if (!slot.el) return;
      slot.el.classList.add('suspense');
      var namesList = slot.el.querySelector('.names-list');
      var scoreEl = slot.el.querySelector('.score');
      if (namesList) {
        namesList.dataset.finalHtml = namesList.innerHTML;
        namesList.innerHTML = '<span class="suspense-label">' + slot.label + '</span><span class="suspense-dots"><span></span><span></span><span></span></span>';
      }
      if (scoreEl) {
        scoreEl.dataset.finalScore = (slot.group && slot.group.score) || 0;
        scoreEl.textContent = '';
      }
    });

    var WINNER_SCORE_MS = 700;
    var WINNER_HOLD_MS  = 300;
    var cursor = 400;
    revealQueue.forEach(function (slot) {
      if (!slot.el || !slot.group) return;

      var rollDur = slot.isWinner
        ? (SUSPENSE_MS + WINNER_SCORE_MS + WINNER_HOLD_MS) / 1000
        : SUSPENSE_MS / 1000;
      setTimeout(function () {
        slot.el.classList.add('visible');
        scene('suspense', slot.label);
        var stopRoll = playDrumroll(rollDur);
        setTimeout(function () {
          var namesList = slot.el.querySelector('.names-list');
          var scoreEl = slot.el.querySelector('.score');
          var finalScore = scoreEl ? parseInt(scoreEl.dataset.finalScore || '0', 10) : 0;

          scene('place', slot.tier);
          function restoreNames() {
            if (!namesList) return;
            namesList.innerHTML = namesList.dataset.finalHtml || '';
            var nameEls = namesList.querySelectorAll('.name');
            nameEls.forEach(function (n, idx) {
              n.style.animationDelay = (idx * 0.15) + 's';
              n.classList.add('revealed');
            });
          }

          if (slot.isWinner) {
            restoreNames();
            slot.el.classList.remove('suspense');
            slot.el.classList.add('revealed');
            if (scoreEl) {
              scoreEl.classList.add('rolling');
              animateScoreCount(scoreEl, finalScore, WINNER_SCORE_MS);
            }
            setTimeout(function () {
              if (scoreEl) scoreEl.classList.remove('rolling');
              if (typeof stopRoll === 'function') stopRoll();
              playCheerChord(slot.tier);
              confettiBurst();
              playApplause(4);
              var congrats = document.getElementById('finalCongrats');
              if (congrats) {
                setTimeout(function () { congrats.classList.add('visible'); }, 250);
              }
              setTimeout(function () { fullLb.classList.add('visible'); }, 1100);
            }, WINNER_SCORE_MS + WINNER_HOLD_MS);
          } else {
            if (typeof stopRoll === 'function') stopRoll();
            restoreNames();
            slot.el.classList.remove('suspense');
            slot.el.classList.add('revealed');
            playCheerChord(slot.tier);
            if (scoreEl) animateScoreCount(scoreEl, finalScore, SCORE_ROLL_MS);
          }
        }, SUSPENSE_MS);
      }, cursor);

      cursor += SUSPENSE_MS + REVEAL_HOLD_MS;
      if (slot.isWinner) cursor += WINNER_SCORE_MS + WINNER_HOLD_MS;
    });
  }

  function animateScoreCount(el, to, durationMs) {
    var start = performance.now();
    function step(now) {
      var t = Math.min(1, (now - start) / durationMs);
      var eased = 1 - Math.pow(1 - t, 3);
      var v = Math.round(eased * to);
      el.textContent = v + ' pts';
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function podiumCell(klass, medal, group) {
    // Empty placeholder keeps the gold card centered in the 3-column grid
    // when a rank tier has no group (e.g. 5 tied for 1st → no rank-2 group).
    if (!group) return '<div class="podium-step ' + klass + ' empty-slot"></div>';
    var tied = group.players.length > 1;
    // Cap visible names on the card; surface the rest as "…and N more".
    var VISIBLE_MAX = 2;
    var visible = group.players.slice(0, VISIBLE_MAX);
    var overflow = group.players.length - visible.length;
    var namesHtml =
      '<div class="names-list">' +
        visible.map(function (p) {
          return '<div class="name">' + escapeHtml(p.name) + '</div>';
        }).join('') +
        (overflow > 0
          ? '<div class="more-count">…and ' + overflow + ' more</div>'
          : '') +
      '</div>';
    var pillHtml = tied ? '<div class="tie-pill">TIE</div>' : '';
    return (
      '<div class="podium-step ' + klass + (tied ? ' tied' : '') + '">' +
        pillHtml +
        '<div class="medal">' + medal + '</div>' +
        namesHtml +
        '<div class="score">' + group.score + ' pts</div>' +
      '</div>'
    );
  }

  function confettiBurst() {
    if (window.Confetti) window.Confetti.burst(['#E21B3C', '#1368CE', '#D89E00', '#26890C', '#FFC700', '#46178F']);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ---------------- Socket wiring ----------------
  socket.on('state:lobby', function (s) {
    renderLobby(s);
    answersTotal.textContent = s.total;
  });
  socket.on('state:question', renderQuestion);
  const ANSWERED_PAUSE_MS = 1200;   // keep in step with player.js and server/trivia/game.js
  let answeredPause = null;
  // Reset or moved on during that breath: the results are old news.
  ['state:prompt', 'state:question', 'state:final', 'state:reset'].forEach(function (e) { socket.on(e, function () { clearTimeout(answeredPause); }); });
  socket.on('state:reveal', function (r) {
    var reason = r && r.endReason;
    stopQTimer();
    // Sync the clock NOW, while r.serverNow is fresh. On the timeout
    // path renderReveal is delayed ~2.7s by the sting animation;
    // syncing inside that delayed call would skew the offset by the sting
    // duration and throw off the auto-advance countdown.
    if (r && typeof r.serverNow === 'number') clockOffset = r.serverNow - Date.now();
    if (reason === 'timeout') {
      Object.keys(views).forEach(function (k) {
        views[k].classList.remove('active', 'fading-out');
      });
      setTimeout(function () { playSting(reason); }, 120);
      setTimeout(function () { renderReveal(r); }, 120 + STING_VISIBLE_MS + 350);
    } else if (reason === 'all-answered') {
      // Everyone's in: the chime, a breath, then the results.
      playRevealChime();
      answeredPause = setTimeout(function () { renderReveal(r); }, ANSWERED_PAUSE_MS);
    } else {
      renderReveal(r);
    }
  });
  socket.on('state:final', renderFinal);
  socket.on('state:intro', renderIntro);
  socket.on('state:prompt', renderPrompt);

  // ---------------- Floating reactions ----------------
  const REACTION_EMOJIS = ['😂', '🔥', '🎉', '😱', '😭', '😡'];
  const REACTION_MAX_ON_SCREEN = 30;
  const reactionLayer = document.getElementById('reactionLayer');
  function spawnReaction(index) {
    if (!reactionLayer) return;
    const emoji = REACTION_EMOJIS[index];
    if (!emoji) return;
    while (reactionLayer.children.length >= REACTION_MAX_ON_SCREEN) {
      reactionLayer.removeChild(reactionLayer.firstChild);
    }
    const el = document.createElement('div');
    el.className = 'reaction-emoji';
    el.textContent = emoji;
    el.style.left = (5 + Math.random() * 90) + '%';
    const scale = 0.85 + Math.random() * 0.5;
    el.style.fontSize = (44 * scale) + 'px';
    el.style.animationDuration = (3.0 + Math.random() * 1.2) + 's';
    el.addEventListener('animationend', function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    });
    reactionLayer.appendChild(el);
  }
  socket.on('host:reaction', function (payload) {
    if (!payload || typeof payload.index !== 'number') return;
    spawnReaction(payload.index);
  });

  socket.on('state:reset', function () {
    socket.emit('host:auth', {}, function (res) {
      if (res && res.ok) {
        currentQ = null;
        stopQTimer();
        stopIntroTimer();
        document.body.classList.remove('host-prompt-only');
        reactionsMuted = !!res.reactionsMuted;
        updateMuteReactionsBtn();
        if (startErrorEl) { startErrorEl.hidden = true; startErrorEl.textContent = ''; }
        enterLobby(res);
      }
    });
  });
  socket.on('host:answerCount', function (c) {
    answersReceived.textContent = c.answered;
    answersTotal.textContent = c.total;
    scene('count', c);
  });
})();
