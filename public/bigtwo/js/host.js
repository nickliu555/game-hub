(function () {
  'use strict';

  const socket = io('/bigtwo', { transports: ['polling', 'websocket'] });

  const SEATS = ['N', 'E', 'S', 'W'];
  const PLACE_LABEL = { 1: '🥇 1st', 2: '🥈 2nd', 3: '🥉 3rd', 4: '4th' };

  // ---------------- Card assets ----------------
  // Shared with Hearts. Pips, aces and jokers are SVG; the court cards are
  // WebP, because their source art is far too heavy to ship as vectors.
  function cardSrc(code) {
    const rank = code.slice(0, code.length - 1);
    const ext = (rank === 'J' || rank === 'Q' || rank === 'K') ? '.webp' : '.svg';
    return '/hearts/assets/cards/' + code + ext;
  }
  function cardImg(code, cls) {
    const img = document.createElement('img');
    img.className = 'card' + (cls ? ' ' + cls : '');
    img.src = cardSrc(code);
    img.alt = cardLabel(code);
    img.draggable = false;
    return img;
  }
  const SUIT_WORD = { C: 'Clubs', D: 'Diamonds', H: 'Hearts', S: 'Spades' };
  function cardLabel(code) {
    if (code === 'BJ') return 'Black Joker';
    if (code === 'RJ') return 'Red Joker';
    return code.slice(0, code.length - 1) + ' of ' + SUIT_WORD[code.slice(-1)];
  }
  /** A player's name as its own coloured span, for use inside a sentence. */
  function nameSpan(name, seat) {
    const s = document.createElement('span');
    s.className = 'pname';
    if (seat) s.dataset.seat = seat;
    s.textContent = name || '';
    return s;
  }

  // ---------------- Element refs ----------------
  const views = {
    lobby: document.getElementById('view-lobby'),
    deal: document.getElementById('view-deal'),
    table: document.getElementById('view-table'),
    handend: document.getElementById('view-handend'),
    final: document.getElementById('view-final'),
  };

  const qrSlot = document.getElementById('qrSlot');
  const joinUrlEl = document.getElementById('joinUrl');
  const playerCountEl = document.getElementById('playerCount');
  const playerCapEl = document.getElementById('playerCap');
  const seatList = document.getElementById('seatList');
  const addBotBtn = document.getElementById('addBotBtn');
  const startBtn = document.getElementById('startBtn');
  const handsSeg = document.getElementById('handsSeg');
  const autoSeg = document.getElementById('autoSeg');

  const dealHand = document.getElementById('dealHand');
  const dealHands = document.getElementById('dealHands');
  const dealFan = document.getElementById('dealFan');
  const dealSub = document.getElementById('dealSub');

  const felt = document.getElementById('felt');
  const playArea = document.getElementById('playArea');
  const pile = document.getElementById('pile');
  const pileLabel = document.getElementById('pileLabel');
  const leadNote = document.getElementById('leadNote');
  const trickBadge = document.getElementById('trickBadge');
  const waitingNote = document.getElementById('waitingNote');

  const heHand = document.getElementById('heHand');
  const heHands = document.getElementById('heHands');
  const heTitle = document.getElementById('heTitle');
  const scoreRows = document.getElementById('scoreRows');
  const nextHandBtn = document.getElementById('nextHandBtn');
  const autoNote = document.getElementById('autoNote');

  const finalTrophy = document.getElementById('finalTrophy');
  const finalHeading = document.getElementById('finalHeading');
  const finalSub = document.getElementById('finalSub');
  const finalList = document.getElementById('finalList');
  const playAgainBtn = document.getElementById('playAgainBtn');
  const backToLobbyBtn = document.getElementById('backToLobbyBtn');

  const standingsDock = document.getElementById('standingsDock');
  const standingsBtn = document.getElementById('standingsBtn');
  const standingsPop = document.getElementById('standingsPop');
  const standingsRows = document.getElementById('standingsRows');
  const standingsFoot = document.getElementById('standingsFoot');
  const standingsNote = document.getElementById('standingsNote');
  const standingsClose = document.getElementById('standingsClose');

  const connOverlay = document.getElementById('connOverlay');
  const fullscreenBtn = document.getElementById('fullscreenBtn');
  const resetBtn = document.getElementById('resetBtn');

  // ---------------- View stack ----------------
  const DOWNTIME = ['lobby', 'handend', 'final'];
  let currentView = 'lobby';
  let t3 = null;   // the 3D table; stays null where it can't run
  let showTimer = null;
  function forceSingle(name) {
    if (name !== 'table') clearSeatBubbles();
    Object.keys(views).forEach(function (k) {
      views[k].classList.toggle('active', k === name);
      views[k].classList.remove('fading-out');
    });
    currentView = name;
    if (t3) t3.view(name);
    // The seats had no size to measure while the table was hidden; fit them now it's up.
    if (name === 'table') { fitSeatNames(); placeBubbles(); fitPile(); }
  }
  function show(name, done) {
    if (window.screenChange) window.screenChange(currentView, name, DOWNTIME);
    if (name !== 'final') {
      if (window.clearConfetti) window.clearConfetti();
      if (window.stopApplause) window.stopApplause();
    }
    if (currentView === name) { if (done) done(); return; }
    if (name !== 'table') clearSeatBubbles();
    // Clear any in-flight transition first, or two views can end up .active.
    if (showTimer) { clearTimeout(showTimer); showTimer = null; forceSingle(currentView); }
    const from = views[currentView];
    currentView = name;
    if (t3) t3.view(name);
    if (!from) { forceSingle(name); if (done) done(); return; }
    from.classList.add('fading-out');
    showTimer = setTimeout(function () {
      showTimer = null;
      forceSingle(name);
      if (done) done();
    }, 300);
  }

  // ---------------- Modal helpers ----------------
  function showInlineConfirm(message, onYes, opts) {
    if (typeof window.showConfirm !== 'function') { if (window.confirm(message)) onYes && onYes(); return; }
    const okLabel = (opts && opts.okLabel) || 'Yes';
    window.showConfirm(message, okLabel, opts || {}).then(function (ok) { if (ok) onYes && onYes(); });
  }
  function toast(message) {
    if (typeof window.showToast === 'function') window.showToast(message);
  }

  // ---------------- Wake Lock ----------------
  // The host screen sits across the room for a whole game; it must never dim.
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

  // ---------------- Audio ----------------
  let audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) {} }
    return audioCtx;
  }
  function unlockAudio() {
    const c = getAudioCtx(); if (c && c.state === 'suspended') c.resume();
    primeApplause();
  }
  document.addEventListener('pointerdown', unlockAudio, { once: true });

  function blip(freq, dur, type, gain, when) {
    const c = getAudioCtx(); if (!c) return;
    const t = (when || c.currentTime);
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain || 0.2, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function sweep(from, to, dur, type, gain, when) {
    const c = getAudioCtx(); if (!c) return;
    const t = (when || c.currentTime);
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type || 'sawtooth';
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain || 0.18, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  /** White-noise burst — the basis of card riffles, applause and glass. */
  function noise(dur, gain, filterHz, when, filterType) {
    const c = getAudioCtx(); if (!c) return;
    const t = (when || c.currentTime);
    const frames = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, frames, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = filterType || 'bandpass';
    f.frequency.setValueAtTime(filterHz || 2000, t);
    const g = c.createGain();
    g.gain.setValueAtTime(gain || 0.14, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(c.destination);
    src.start(t); src.stop(t + dur);
  }


  function playJoinDing() {
    const c = getAudioCtx(); if (!c || c.state === 'suspended') return;
    blip(880, 0.12, 'sine', 0.26);
    blip(1174.66, 0.3, 'sine', 0.22, c.currentTime + 0.08);
  }
  function playStartFanfare() {
    const c = getAudioCtx(); if (!c) return; const b = c.currentTime;
    [392, 523, 659, 784].forEach(function (f, i) { blip(f, 0.32, 'triangle', 0.2, b + i * 0.11); });
  }
  /** Cards riffling out of the deck. */
  function playDealRiffle() {
    const c = getAudioCtx(); if (!c) return; const b = c.currentTime;
    for (let i = 0; i < 13; i++) noise(0.05, 0.075, 2600 + Math.random() * 1400, b + i * 0.075);
  }
  function playCardFlip() { noise(0.07, 0.09, 3200); }
  /** A soft knock on the table for a pass. */
  function playPassKnock() {
    const c = getAudioCtx(); if (!c) return;
    blip(196, 0.12, 'sine', 0.16);
    noise(0.05, 0.06, 600, c.currentTime, 'lowpass');
  }
  /** "Look up!" cue when a new turn begins. */
  function playTurnCue() {
    const c = getAudioCtx(); if (!c) return; const b = c.currentTime;
    [659, 880].forEach(function (f, i) { blip(f, 0.16, 'sine', 0.16, b + i * 0.075); });
  }
  function playNewTrick() {
    const c = getAudioCtx(); if (!c) return; const b = c.currentTime;
    [523, 659, 784].forEach(function (f, i) { blip(f, 0.2, 'triangle', 0.15, b + i * 0.07); });
  }
  function playTrickWin() {
    const c = getAudioCtx(); if (!c) return; const b = c.currentTime;
    [784, 1047].forEach(function (f, i) { blip(f, 0.22, 'sine', 0.18, b + i * 0.08); });
  }
  /** A bomb or the joker bomb: a low boom with a crackle. */
  function playBomb(big) {
    const c = getAudioCtx(); if (!c) return; const b = c.currentTime;
    sweep(big ? 260 : 200, 40, 0.9, 'sawtooth', 0.3, b);
    blip(70, 0.8, 'square', 0.18, b);
    noise(0.7, 0.28, 380, b, 'lowpass');
    noise(0.4, 0.12, 4200, b + 0.05, 'highpass');
    if (big) [1047, 1319, 1568].forEach(function (f, i) { blip(f, 0.4, 'triangle', 0.12, b + 0.3 + i * 0.08); });
  }
  /** Someone has emptied their hand. */
  function playOut() {
    const c = getAudioCtx(); if (!c) return; const b = c.currentTime;
    [784, 988, 1175, 1568].forEach(function (f, i) { blip(f, 0.34, 'sine', 0.17, b + i * 0.08); });
  }
  function playHandEnd() {
    const c = getAudioCtx(); if (!c) return; const b = c.currentTime;
    [523, 587, 659].forEach(function (f, i) { blip(f, 0.26, 'triangle', 0.16, b + i * 0.1); });
  }
  // Real crowd applause on the final scoreboard — the same recording Trivia
  // uses. Falls back to the synth if the file can't load or play.
  const sfxApplause = document.getElementById('sfx-applause');
  let applauseFileBroken = false;
  let applausePending = false;
  if (sfxApplause) {
    sfxApplause.addEventListener('error', function () { applauseFileBroken = true; });
  }
  function playApplause() {
    if (sfxApplause && !applauseFileBroken) {
      try {
        sfxApplause.currentTime = 0;
        const p = sfxApplause.play();
        // Blocked by the autoplay policy — a reload lands on the scoreboard with
        // no gesture yet. Wait for one instead of falling back: the synth would
        // be scheduled on the suspended AudioContext and then blare out the
        // moment the page is next touched.
        if (p && p.catch) p.catch(function () { applausePending = true; });
        return;
      } catch (_) { applausePending = true; return; }
    }
    playApplauseSynth();
  }
  function playApplauseSynth() {
    const c = getAudioCtx(); if (!c) return; const b = c.currentTime;
    for (let i = 0; i < 34; i++) noise(0.1, 0.05 + Math.random() * 0.05, 1400 + Math.random() * 2600, b + Math.random() * 1.5);
    [523, 659, 784, 1047].forEach(function (f, i) { blip(f, 0.42, 'triangle', 0.16, b + i * 0.11); });
  }
  // Prime the media element during a user gesture so the later, state-driven
  // play() call is permitted by the autoplay policy.
  function primeApplause() {
    // Nothing to prime if the recording is already blocked-and-queued or
    // mid-playback — muting and pausing it here would cut the cheer off.
    if (!sfxApplause || applausePending || !sfxApplause.paused) return;
    try {
      sfxApplause.muted = true;
      const p = sfxApplause.play();
      if (p && p.then) {
        p.then(function () {
          sfxApplause.pause();
          sfxApplause.currentTime = 0;
          sfxApplause.muted = false;
        }).catch(function () { sfxApplause.muted = false; });
      } else {
        sfxApplause.muted = false;
      }
    } catch (_) { sfxApplause.muted = false; }
  }
  // A reload lands on the scoreboard with no gesture yet, so the applause is
  // blocked; replay the recording on the next one.
  document.addEventListener('pointerdown', function () {
    if (!applausePending) return;
    applausePending = false;
    if (currentView === 'final') playApplause();
  });

  // ---------------- Confetti ----------------
  function confetti() {
    if (window.Confetti) window.Confetti.burst(['#E8B83A', '#C62B45', '#4FA9D8', '#E8734A', '#A97BD8', '#86E6A4', '#ffffff']);
  }

  // ---------------- Topbar chrome ----------------
  fullscreenBtn && fullscreenBtn.addEventListener('click', function () {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(function () {});
    else document.exitFullscreen();
  });
  document.addEventListener('fullscreenchange', function () {
    if (fullscreenBtn) fullscreenBtn.textContent = document.fullscreenElement ? '⛶ Exit' : '⛶ Fullscreen';
  });

  resetBtn && resetBtn.addEventListener('click', function () {
    showInlineConfirm('Reset the entire game? All players will be kicked.', function () {
      socket.emit('host:reset', {});
    }, { okLabel: 'Reset', danger: true });
  });


  // ---------------- Emotes ----------------
  const REACTION_MAX = 30;
  const reactionLayer = document.getElementById('reactionLayer');
  function spawnReaction(emoji) {
    if (!emoji || !reactionLayer) return;
    while (reactionLayer.children.length >= REACTION_MAX) reactionLayer.removeChild(reactionLayer.firstChild);
    const e = document.createElement('div');
    e.className = 'reaction-emoji';
    e.textContent = emoji;
    e.style.left = (5 + Math.random() * 90) + '%';
    e.style.fontSize = (44 * (0.85 + Math.random() * 0.5)) + 'px';
    e.style.animationDuration = (3.0 + Math.random() * 1.2) + 's';
    e.addEventListener('animationend', function () { if (e.parentNode) e.parentNode.removeChild(e); });
    reactionLayer.appendChild(e);
  }

  const EMOTE_SHOW_MS = 3500;
  // The bubble's tail juts 9px out of it, so this leaves ~13px of clear space by the seat box.
  const BUBBLE_GAP = 22;
  const emoteLayer = document.getElementById('emoteLayer');
  const seatBubbles = {};   // playerId → { el, timer }

  /** Park the bubble off the seat box, clear of that seat's played card. */
  function placeBubble(pid) {
    const rec = seatBubbles[pid];
    const seat = seatByPlayer[pid];
    const seatEl = seat && document.getElementById('seat-' + seat);
    if (!rec) return;
    if (!seatEl || !seatEl.firstChild) { clearSeatBubble(pid); return; }
    const origin = emoteLayer.getBoundingClientRect();
    const box = seatEl.getBoundingClientRect();
    // West's and East's cards land level with their seats, so those bubbles go above the box.
    const above = seat === 'W' || seat === 'E';
    rec.el.classList.toggle('eb-up', above);
    const x = above ? box.left + box.width / 2 : box.right + BUBBLE_GAP;
    const y = above ? box.top - BUBBLE_GAP : box.top + box.height / 2;
    rec.el.style.left = Math.round(x - origin.left) + 'px';
    rec.el.style.top = Math.round(y - origin.top) + 'px';
  }
  function placeBubbles() { Object.keys(seatBubbles).forEach(placeBubble); }
  function clearSeatBubble(pid) {
    const rec = seatBubbles[pid];
    if (!rec) return;
    clearTimeout(rec.timer);
    rec.el.remove();
    delete seatBubbles[pid];
  }
  function clearSeatBubbles() { Object.keys(seatBubbles).forEach(clearSeatBubble); }

  function showSeatEmote(pid, e) {
    clearSeatBubble(pid);
    const el = document.createElement('div');
    el.className = 'emote-bubble';
    el.textContent = e;
    emoteLayer.appendChild(el);
    const rec = { el: el, timer: null };
    seatBubbles[pid] = rec;
    placeBubble(pid);
    rec.timer = setTimeout(function () {
      if (seatBubbles[pid] === rec) clearSeatBubble(pid);
    }, EMOTE_SHOW_MS);
  }
  window.addEventListener('resize', placeBubbles);

  socket.on('host:emote', function (p) {
    if (!p || typeof p.id !== 'string' || typeof p.e !== 'string') return;
    if (t3 && t3.say(p.id, p.e)) return;
    if (p.kind === 'bubble' && currentView === 'table' && seatByPlayer[p.id]) showSeatEmote(p.id, p.e);
    else spawnReaction(p.e);
  });

  let reactionsMuted = false;
  const muteBtn = document.getElementById('muteReactionsBtn');
  function updateMuteBtn() {
    if (!muteBtn) return;
    if (reactionsMuted) { muteBtn.textContent = '🔕 Reactions: Off'; muteBtn.classList.add('is-muted'); }
    else { muteBtn.textContent = '🔔 Reactions: On'; muteBtn.classList.remove('is-muted'); }
  }
  if (muteBtn) muteBtn.addEventListener('click', function () {
    socket.emit('host:setReactionsMuted', { muted: !reactionsMuted }, function (res) {
      if (res && res.ok) { reactionsMuted = !!res.reactionsMuted; updateMuteBtn(); }
    });
  });
  socket.on('state:reactionsMuted', function (p) { reactionsMuted = !!(p && p.muted); updateMuteBtn(); });
  updateMuteBtn();

  const hubBtn = document.getElementById('hubBtn');
  if (hubBtn) {
    hubBtn.addEventListener('click', function (e) {
      e.preventDefault();
      const origin = { clientX: e.clientX, clientY: e.clientY, currentTarget: hubBtn };
      showInlineConfirm('Leaving will reset the game and kick all players. Go back to the hub?', function () {
        let navigated = false;
        const go = function () {
          if (navigated) return; navigated = true;
          if (window.Iris && typeof window.Iris.transitionTo === 'function') {
            window.Iris.transitionTo('/', origin, window.Iris.HUB);
          } else window.location.href = '/';
        };
        socket.emit('host:leave', {}, go);
        setTimeout(go, 600);
      }, { okLabel: 'Leave & Reset', danger: true });
    });
  }


  // ---------------- Lobby ----------------
  let lobby = { players: [], total: 0, capacity: 4, canStart: false, handsToPlay: 5, autoAdvance: true };
  let lastHumanTotal = -1;
  let dragActive = false;    // a row is mid-drag; defer lobby rebuilds
  let pendingLobby = null;   // latest snapshot to apply once the drag settles

  function renderQR() {
    fetch('/api/bigtwo/config').then(function (r) { return r.json(); }).then(function (cfg) {
      const url = (cfg && cfg.joinUrl) || (window.location.origin + '/bigtwo/join');
      joinUrlEl.textContent = url.replace(/^https?:\/\//, '');
      return fetch('/api/bigtwo/qr?url=' + encodeURIComponent(url));
    }).then(function (r) { return r.text(); }).then(function (svg) { qrSlot.innerHTML = svg; }).catch(function () {});
  }

  function setSeg(seg, value) {
    if (!seg) return;
    Array.prototype.forEach.call(seg.querySelectorAll('.seg-btn'), function (b) {
      b.classList.toggle('on', b.dataset.value === String(value));
    });
  }

  function renderLobby(l) {
    if (!l) return;
    if (dragActive) { pendingLobby = l; return; }   // don't rebuild under a drag
    lobby = l;

    const humanTotal = l.players.filter(function (p) { return !p.isBot; }).length;
    if (lastHumanTotal >= 0 && humanTotal > lastHumanTotal) playJoinDing();
    lastHumanTotal = humanTotal;

    playerCountEl.textContent = l.total;
    playerCapEl.textContent = l.capacity;
    setSeg(handsSeg, l.handsToPlay);
    setSeg(autoSeg, l.autoAdvance ? 'on' : 'off');

    seatList.innerHTML = '';
    l.players.forEach(function (p) {
      const row = document.createElement('div');
      row.className = 'seat-row' + (p.connected === false ? ' disconnected' : '');
      row.dataset.pid = p.id;

      const grip = document.createElement('span');
      grip.className = 'seat-grip'; grip.textContent = '⠿'; grip.title = 'Drag to reseat';

      const badge = document.createElement('span');
      badge.className = 'seat-badge'; badge.dataset.seat = p.seat; badge.textContent = p.seat;

      const name = document.createElement('span');
      name.className = 'seat-name pname'; name.textContent = p.name;

      row.appendChild(grip); row.appendChild(badge); row.appendChild(name);

      if (p.isBot) {
        const tag = document.createElement('span');
        tag.className = 'seat-tag'; tag.textContent = 'CPU';
        row.appendChild(tag);
      } else if (p.connected === false) {
        const tag = document.createElement('span');
        tag.className = 'seat-tag'; tag.textContent = 'Away';
        row.appendChild(tag);
      }

      const kick = document.createElement('button');
      kick.className = 'seat-kick'; kick.type = 'button'; kick.textContent = '✕';
      kick.title = p.isBot ? 'Remove CPU' : 'Remove player';
      kick.addEventListener('click', function (e) {
        e.stopPropagation();
        window.confirmRemove(p.name, function () { socket.emit('host:kick', { playerId: p.id }); });
      });
      row.appendChild(kick);
      seatList.appendChild(row);
    });

    for (let i = l.players.length; i < l.capacity; i++) {
      const e = document.createElement('div');
      e.className = 'seat-empty';
      e.textContent = 'Open seat';
      seatList.appendChild(e);
    }

    startBtn.disabled = !l.canStart;
    addBotBtn.disabled = l.total >= l.capacity;
    if (window.Stage3D) window.Stage3D.lobby('bigtwo', l);
  }

  // ---- Pointer-drag to reseat (clockwise from North) ----
  (function setupLobbyDrag() {
    let reduceMotion = false;
    try { reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}
    let d = null;

    function rows() {
      return Array.prototype.slice.call(seatList.querySelectorAll('.seat-row'))
        .filter(function (c) { return !d || c !== d.el; });
    }
    function measure() { return rows().map(function (c) { return [c, c.getBoundingClientRect().top]; }); }
    function flip(prev) {
      if (reduceMotion || !prev) return;
      const moved = [];
      prev.forEach(function (rec) {
        const c = rec[0]; if (!c.isConnected) return;
        const delta = rec[1] - c.getBoundingClientRect().top;
        if (delta) { c.style.transition = 'none'; c.style.transform = 'translateY(' + delta + 'px)'; moved.push(c); }
      });
      if (!moved.length) return;
      document.body.getBoundingClientRect();   // force reflow before releasing
      moved.forEach(function (c) { c.style.transition = 'transform 0.2s cubic-bezier(0.2,0.7,0.2,1)'; c.style.transform = ''; });
    }
    function positionPlaceholder(y) {
      const cs = rows();
      let before = null;
      for (let i = 0; i < cs.length; i++) {
        const r = cs[i].getBoundingClientRect();
        if (y < r.top + r.height / 2) { before = cs[i]; break; }
      }
      if (!before) before = seatList.querySelector('.seat-empty');
      if (d.ph.nextElementSibling === before) return;
      const prev = measure();
      seatList.insertBefore(d.ph, before);
      flip(prev);
    }
    function beginLift() {
      d.active = true; dragActive = true;
      const r = d.el.getBoundingClientRect();
      d.offX = d.downX - r.left; d.offY = d.downY - r.top;
      d.ph = document.createElement('div');
      d.ph.className = 'chip-placeholder';
      d.ph.style.height = r.height + 'px';
      d.el.parentNode.insertBefore(d.ph, d.el);
      // The active .view keeps a filling transform animation, which makes it the
      // containing block for position:fixed — so the row has to leave it or it
      // flies to the wrong coordinates and lands off-screen.
      document.body.appendChild(d.el);
      d.el.style.position = 'fixed'; d.el.style.left = '0'; d.el.style.top = '0';
      d.el.style.width = r.width + 'px'; d.el.style.margin = '0'; d.el.style.zIndex = '120';
      d.el.style.pointerEvents = 'none'; d.el.style.transition = 'none';
      d.el.classList.add('dragging');
    }
    function onMove(e) {
      if (!d) return;
      if (e.cancelable) e.preventDefault();
      const x = e.clientX, y = e.clientY;
      if (!d.active) {
        if (Math.abs(x - d.downX) < 5 && Math.abs(y - d.downY) < 5) return;
        beginLift();
      }
      d.el.style.transform = 'translate(' + (x - d.offX) + 'px,' + (y - d.offY) + 'px) scale(1.03)';
      positionPlaceholder(y);
    }
    function onUp() {
      if (!d) return;
      const cur = d; d = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!cur.active) return;   // never crossed the threshold → it was a tap

      // A rebuild could have wiped the list out from under the drag; the row is
      // parked on <body>, so bail back to the server's ordering rather than
      // leaving it floating.
      if (!cur.ph.parentNode) {
        cur.el.remove();
        dragActive = false;
        renderLobby(pendingLobby || lobby);
        pendingLobby = null;
        return;
      }

      let next = cur.ph.nextElementSibling;
      while (next && !next.classList.contains('seat-row')) next = next.nextElementSibling;
      const beforeId = next ? next.dataset.pid : null;

      const el = cur.el;
      const floatRect = el.getBoundingClientRect();
      cur.ph.parentNode.insertBefore(el, cur.ph); cur.ph.remove();
      el.style.position = ''; el.style.left = ''; el.style.top = ''; el.style.width = '';
      el.style.margin = ''; el.style.zIndex = ''; el.style.pointerEvents = '';
      let cleaned = false;
      const done = function () {
        if (cleaned) return; cleaned = true;
        el.classList.remove('dragging'); el.style.transition = ''; el.style.transform = '';
        el.removeEventListener('transitionend', done);
      };
      if (reduceMotion) done();
      else {
        const dest = el.getBoundingClientRect();
        el.style.transition = 'none';
        el.style.transform = 'translate(' + (floatRect.left - dest.left) + 'px,' + (floatRect.top - dest.top) + 'px) scale(1.03)';
        document.body.getBoundingClientRect();
        el.style.transition = 'transform 0.2s cubic-bezier(0.2,0.7,0.2,1)';
        el.style.transform = '';
        el.addEventListener('transitionend', done);
        setTimeout(done, 260);
      }
      dragActive = false;
      if (pendingLobby) { const pl = pendingLobby; pendingLobby = null; renderLobby(pl); }
      socket.emit('host:reorder', { playerId: cur.pid, beforeId: beforeId }, function (res) {
        if (res && !res.ok) renderLobby(lobby);   // server said no — snap back
      });
    }
    function onDown(e) {
      if (e.button != null && e.button !== 0) return;
      if (!e.target || e.target.closest('.seat-kick')) return;   // kick isn't a handle
      const el = e.target.closest('.seat-row');
      if (!el || d) return;
      e.preventDefault();   // no text selection / native drag while reseating
      d = { el: el, pid: el.dataset.pid, downX: e.clientX, downY: e.clientY, active: false, offX: 0, offY: 0, ph: null };
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    }
    seatList.addEventListener('pointerdown', onDown);
  })();

  addBotBtn.addEventListener('click', function () {
    socket.emit('host:addBot', {}, function (res) { if (res && !res.ok) toast('Could not add a CPU.'); });
  });

  // Segmented config — update locally for snap, then confirm with the server.
  function wireSeg(seg, event, toPayload) {
    if (!seg) return;
    seg.addEventListener('click', function (e) {
      const btn = e.target.closest('.seg-btn');
      if (!btn || btn.classList.contains('on')) return;
      setSeg(seg, btn.dataset.value);
      socket.emit(event, toPayload(btn.dataset.value), function (res) {
        if (res && !res.ok) renderLobby(lobby);   // rejected — resync from truth
      });
    });
  }
  wireSeg(handsSeg, 'host:setHands', function (v) { return { hands: Number(v) }; });
  wireSeg(autoSeg, 'host:setAutoAdvance', function (v) { return { on: v === 'on' }; });

  startBtn.addEventListener('click', function () {
    unlockAudio();
    socket.emit('host:start', {}, function (res) {
      if (res && !res.ok) toast('Could not start — the table needs 3 or 4 players.');
      else playStartFanfare();
    });
  });

  nextHandBtn.addEventListener('click', function () {
    nextHandBtn.disabled = true;
    socket.emit('host:nextHand', {}, function (res) {
      if (res && !res.ok) nextHandBtn.disabled = false;
    });
  });

  playAgainBtn.addEventListener('click', function () {
    unlockAudio();
    playAgainBtn.disabled = true;
    socket.emit('host:rematch', {}, function (res) {
      playAgainBtn.disabled = false;
      if (!res || !res.ok) { toast('Could not start a new game.'); return; }
      playStartFanfare();
    });
  });

  backToLobbyBtn.addEventListener('click', function () {
    showInlineConfirm('Back to the lobby? Everyone will need to rejoin.', function () {
      socket.emit('host:reset', {});
    }, { okLabel: 'Back to lobby' });
  });


  // ---------------- Shared per-hand header ----------------
  /** Look up a seat letter from a player id, using the latest snapshot. */
  let seatByPlayer = {};
  function indexSeats(seats) {
    seatByPlayer = {};
    (seats || []).forEach(function (s) { seatByPlayer[s.playerId] = s.seat; });
  }

  // ---------------- Deal ----------------
  let dealKey = '';
  /** Once the game is fully on screen: right away, or when the flight in from the lobby is over. */
  function onScreen(fn) { if (window.Stage3D) window.Stage3D.ready(fn); else fn(); }

  function renderDeal(s) {
    indexSeats(s.seats);
    dealHand.textContent = s.handNumber;
    dealHands.textContent = s.handsToPlay;
    dealSub.textContent = 'Check your phone for your hand';
    // Idempotent: a presence re-broadcast must not restart the riffle.
    const key = 'h' + s.handNumber;
    if (key !== dealKey) {
      dealKey = key;
      dealFan.innerHTML = '';
      onScreen(function () { buildDealFan(s.seats.length); playDealRiffle(); });
    }
    show('deal');
  }
  function buildDealFan(count) {
    dealFan.innerHTML = '';
    const targets = count === 3
      ? [[0, -70, -4], [180, 10, 12], [-180, 10, -12]]
      : [[0, -70, -4], [180, 10, 12], [0, 80, 4], [-180, 10, -12]];
    for (let i = 0; i < 12; i++) {
      const c = document.createElement('div');
      c.className = 'card card-back';
      const t = targets[i % targets.length];
      c.style.setProperty('--dx', t[0] + 'px');
      c.style.setProperty('--dy', t[1] + 'px');
      c.style.setProperty('--rot', t[2] + 'deg');
      c.style.animationDelay = (i * 0.09) + 's';
      dealFan.appendChild(c);
    }
  }

  // ---------------- The table ----------------
  let nameProbe = null;
  // The seat box is width-capped, so a name too long for it shrinks its own
  // text down to a readable floor rather than wrapping and stealing height.
  function fitSeatName(name) {
    name.style.removeProperty('font-size');
    name.style.removeProperty('white-space');
    if (!name.textContent) return;
    const label = name.parentElement;
    const pip = label.firstElementChild;
    const labelCs = getComputedStyle(label);
    const avail = label.clientWidth - pip.offsetWidth - (parseFloat(labelCs.columnGap) || 0);
    if (avail <= 0) return;
    const cs = getComputedStyle(name);
    const natural = parseFloat(cs.fontSize) || 20;
    if (!nameProbe) {
      nameProbe = document.createElement('span');
      nameProbe.style.cssText = 'position:absolute;left:-9999px;top:0;white-space:pre;visibility:hidden;pointer-events:none;';
      document.body.appendChild(nameProbe);
    }
    nameProbe.style.font = cs.fontWeight + ' ' + natural + 'px ' + cs.fontFamily;
    nameProbe.style.letterSpacing = cs.letterSpacing;
    nameProbe.textContent = name.textContent;
    const full = nameProbe.offsetWidth;
    if (full <= avail) return;
    const fitted = Math.floor(natural * avail / full);
    name.style.fontSize = Math.max(15, fitted) + 'px';
    // Still too wide at the readable floor: let it wrap rather than spill out.
    if (fitted < 15) name.style.whiteSpace = 'normal';
  }

  function fitSeatNames() {
    SEATS.forEach(function (letter) {
      const el = document.getElementById('seat-' + letter);
      const name = el && el.querySelector('.seat-label .pname');
      if (name) fitSeatName(name);
    });
  }
  window.addEventListener('resize', fitSeatNames);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitSeatNames);

  function renderSeats(seats, opts) {
    const o = opts || {};
    SEATS.forEach(function (letter) {
      const el = document.getElementById('seat-' + letter);
      const s = (seats || []).find(function (x) { return x.seat === letter; });
      el.innerHTML = '';
      el.dataset.seat = letter;
      el.classList.remove('turn', 'winner', 'offline', 'out');
      if (!s) { el.dataset.pid = ''; return; }
      el.dataset.pid = s.playerId;

      const label = document.createElement('div');
      label.className = 'seat-label';
      const pip = document.createElement('span');
      pip.className = 'seat-pip'; pip.dataset.seat = letter; pip.textContent = letter;
      label.appendChild(pip);
      label.appendChild(nameSpan(s.name, letter));
      el.appendChild(label);

      if (s.place) {
        const place = document.createElement('div');
        place.className = 'seat-place';
        place.textContent = PLACE_LABEL[s.place] || s.place + 'th';
        el.appendChild(place);
        el.classList.add('out');
      } else {
        const info = document.createElement('div');
        info.className = 'seat-info' + (s.cardsLeft > 0 && s.cardsLeft <= 3 ? ' low' : '');
        const back = document.createElement('span');
        back.className = 'mini-back';
        info.appendChild(back);
        info.appendChild(document.createTextNode(s.cardsLeft + (s.cardsLeft === 1 ? ' card' : ' cards')));
        el.appendChild(info);
      }

      attachPassFlash(el, s.playerId);

      // A CPU is always "present"; only a real phone can be away.
      if (!s.isBot && s.connected === false) el.classList.add('offline');
      if (o.turnPlayerId && s.playerId === o.turnPlayerId) el.classList.add('turn');
      if (o.winnerId && s.playerId === o.winnerId) el.classList.add('winner');
    });
    fitSeatNames();
    placeBubbles();
    // The felt may still be hidden on the first render, where nothing has a
    // width yet to measure against.
    requestAnimationFrame(function () { fitSeatNames(); placeBubbles(); });
  }

  /** Fan the play to beat across the middle, overlapping only as much as it must. */
  let pileKey = '';
  function renderPile(cards, fromId) {
    const key = (cards || []).join(',');
    if (key === pileKey) return;
    pileKey = key;
    pile.innerHTML = '';
    pile.style.removeProperty('--card-w');
    (cards || []).forEach(function (c) { pile.appendChild(cardImg(c)); });
    fitPile();
    if (fromId) flyFromSeat(seatByPlayer[fromId]);
  }

  /**
   * Fly a fresh play out of the seat that played it, so the table can see who
   * put those cards down — and flash that seat as they land.
   */
  function flyFromSeat(seat) {
    const seatEl = seat && document.getElementById('seat-' + seat);
    if (!seatEl || currentView !== 'table') return;
    if (reduceMotion && reduceMotion.matches) return;
    const from = seatEl.getBoundingClientRect();
    if (!from.width) return;
    const fx = from.left + from.width / 2;
    const fy = from.top + from.height / 2;
    Array.prototype.forEach.call(pile.querySelectorAll('.card'), function (card, i) {
      const c = card.getBoundingClientRect();
      card.style.setProperty('--fx', Math.round(fx - (c.left + c.width / 2)) + 'px');
      card.style.setProperty('--fy', Math.round(fy - (c.top + c.height / 2)) + 'px');
      card.style.setProperty('--fr', ((i % 2 ? 1 : -1) * (8 + i * 2)) + 'deg');
      card.style.animationDelay = (i * 35) + 'ms';
      card.classList.add('fly');
    });
    seatEl.classList.remove('just-played');
    void seatEl.offsetWidth;                 // restart the animation
    seatEl.classList.add('just-played');
  }
  const reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  /**
   * Keep the pile inside the middle of the felt, clear of the seats: the cards
   * shrink until the whole fan — plus its label and badge — fits the play area
   * in both directions.
   */
  function fitPile() {
    const cards = pile.children;
    const n = cards.length;
    if (!n) return;
    pile.style.removeProperty('--card-w');
    playArea.classList.remove('tight');
    const areaW = playArea.clientWidth;
    const areaH = playArea.clientHeight;
    // offsetWidth ignores the fly-in transform, which would read the card small.
    let cardW = cards[0].offsetWidth;
    if (!areaW || !areaH || !cardW) return;

    // At most 80% of each card may hide under the next; past that the cards shrink.
    const MIN_SHOW = 0.2;
    const availW = areaW * 0.96;
    const byWidth = n > 1 ? availW / (1 + (n - 1) * MIN_SHOW) : availW;
    const gap = parseFloat(getComputedStyle(playArea).rowGap) || 0;
    // Height left once the label, badge and lead note have taken theirs.
    const byHeight = function () {
      let usedH = 0;
      Array.prototype.forEach.call(playArea.children, function (el) {
        if (el === pile || el.hidden || !el.offsetHeight) return;
        if (getComputedStyle(el).position === 'absolute') return;
        usedH += el.offsetHeight + gap;
      });
      return (areaH - usedH) / 1.4;
    };

    let fitted = Math.floor(Math.min(cardW, byHeight(), byWidth));
    // A short table: fold the label onto one line and float the badge over the
    // cards, so the cards keep a readable size.
    if (fitted < 48) {
      playArea.classList.add('tight');
      fitted = Math.floor(Math.min(cardW, byHeight(), byWidth));
    }
    fitted = Math.max(16, fitted);
    if (fitted < cardW) {
      cardW = fitted;
      pile.style.setProperty('--card-w', cardW + 'px');
    }
    const spacing = n > 1 ? Math.min(8, (availW - n * cardW) / (n - 1)) : 0;
    pile.style.setProperty('--pile-overlap', Math.max(-cardW * (1 - MIN_SHOW), spacing).toFixed(1) + 'px');
  }
  window.addEventListener('resize', fitPile);

  /** Sweep the finished round into the winner's seat. */
  function collectPile(seat) {
    const target = document.getElementById('seat-' + seat);
    if (!target) return;
    const t = target.getBoundingClientRect();
    const tx = t.left + t.width / 2;
    const ty = t.top + t.height / 2;
    Array.prototype.forEach.call(pile.querySelectorAll('.card'), function (card, i) {
      const c = card.getBoundingClientRect();
      card.style.setProperty('--cx', Math.round(tx - (c.left + c.width / 2)) + 'px');
      card.style.setProperty('--cy', Math.round(ty - (c.top + c.height / 2)) + 'px');
      card.style.setProperty('--crot', ((i % 2 ? 1 : -1) * (10 + i * 3)) + 'deg');
      card.style.animationDelay = (i * 25) + 'ms';
      card.classList.add('collect');
    });
  }

  function renderPileLabel(top) {
    pileLabel.textContent = '';
    pileLabel.classList.toggle('bomb', !!(top && top.bomb));
    if (!top) return;
    pileLabel.appendChild(document.createTextNode(top.label));
    const by = document.createElement('span');
    by.className = 'pl-by';
    by.appendChild(document.createTextNode('played by '));
    by.appendChild(nameSpan(nameOf(top.playerId), seatByPlayer[top.playerId]));
    pileLabel.appendChild(by);
  }

  let lastSeats = [];
  function nameOf(pid) {
    const s = lastSeats.find(function (x) { return x.playerId === pid; });
    return s ? s.name : '';
  }

  // Sound bookkeeping, keyed so a host that connects or re-renders mid-hand
  // adopts the current state instead of replaying it.
  let lastPlaySeq = -1;
  let lastTurnId = null;
  let lastTrickKey = '';
  let lastFinished = -1;
  // Paired with TRICK_END_DURATION_MS in server/bigtwo/game.js (2.2 s):
  // the hold plus the 0.6 s sweep must finish before the next round starts.
  const TRICK_HOLD_MS = 1400;
  let collectTimer = null;
  let collectKey = null;

  // A pass covers the passer's seat with a brief PASS plate, like a fold in
  // Hold'em. Seats are rebuilt on every update, so the plate is re-attached
  // part-way through its animation until it has run out.
  const PASS_FLASH_MS = 1250;
  const passFlashUntil = {};   // playerId → time the flash ends
  function attachPassFlash(seatEl, pid) {
    const left = (passFlashUntil[pid] || 0) - Date.now();
    if (left <= 0) { delete passFlashUntil[pid]; return; }
    const f = document.createElement('div');
    f.className = 'pass-flash';
    f.textContent = 'Pass';
    f.style.animationDelay = -(PASS_FLASH_MS - left) + 'ms';
    seatEl.appendChild(f);
    setTimeout(function () { f.remove(); }, left);
  }
  function flashPass(pid) {
    const seatEl = document.getElementById('seat-' + seatByPlayer[pid]);
    if (!seatEl) return;
    passFlashUntil[pid] = Date.now() + PASS_FLASH_MS;
    seatEl.querySelectorAll('.pass-flash').forEach(function (f) { f.remove(); });
    attachPassFlash(seatEl, pid);
  }

  /** A burst of gold sparkles rising off a seat (the Hearts J♦ effect, aimed at one seat). */
  function sparkleSeat(seat) {
    if (reduceMotion && reduceMotion.matches) return;
    const seatEl = document.getElementById('seat-' + seat);
    if (!seatEl) return;
    const r = seatEl.getBoundingClientRect();
    if (!r.width) return;
    const layer = document.createElement('div');
    layer.className = 'seat-sparkles';
    layer.style.left = Math.round(r.left + r.width / 2) + 'px';
    layer.style.top = Math.round(r.top + r.height / 2) + 'px';
    for (let i = 0; i < 32; i++) {
      const sp = document.createElement('div');
      sp.className = 'spark';
      sp.style.setProperty('--ss', (14 + Math.random() * 20).toFixed(1) + 'px');
      const angle = Math.random() * Math.PI * 2;
      const dist = 100 + Math.random() * 220;
      sp.style.setProperty('--sx', Math.round(Math.cos(angle) * dist) + 'px');
      // Biased upward, so the burst lifts off the seat.
      sp.style.setProperty('--sy', Math.round(Math.sin(angle) * dist * 0.6 - 60) + 'px');
      sp.style.setProperty('--srot', Math.round(Math.random() * 360 - 180) + 'deg');
      sp.style.animationDelay = (Math.random() * 0.2).toFixed(2) + 's';
      layer.appendChild(sp);
    }
    document.body.appendChild(layer);
    setTimeout(function () { layer.remove(); }, 2400);
  }

  function cueTable(s) {
    const onTable = currentView === 'table';
    const trickKey = s.handNumber + ':' + s.trickNumber;
    const fresh = lastPlaySeq < 0;
    if (!fresh && s.playSeq > lastPlaySeq && s.lastMove && onTable) {
      if (s.lastMove.kind === 'pass') { playPassKnock(); flashPass(s.lastMove.playerId); }
      else if (s.lastMove.bomb) {
        onLanding(800, function () { playBomb(s.lastMove.rocket); });
        felt.classList.remove('bomb-hit');
        void felt.offsetWidth;                 // restart the animation
        felt.classList.add('bomb-hit');
        setTimeout(function () { felt.classList.remove('bomb-hit'); }, 950);
      } else playCardFlip();
      // Those were their last cards: celebrate the seat that just went out.
      if (s.lastMove.kind === 'play') {
        const mover = (s.seats || []).find(function (x) { return x.playerId === s.lastMove.playerId; });
        if (mover && mover.place) sparkleSeat(mover.seat);
      }
    }
    const finished = (s.finishOrder || []).length;
    if (!fresh && finished > lastFinished && onTable) playOut();
    if (!fresh && trickKey !== lastTrickKey && s.playSeq === lastPlaySeq && onTable) playNewTrick();
    else if (s.turnPlayerId && s.turnPlayerId !== lastTurnId && onTable && !fresh) setTimeout(playTurnCue, 260);
    lastPlaySeq = s.playSeq;
    lastFinished = finished;
    lastTrickKey = trickKey;
    lastTurnId = s.turnPlayerId || null;
  }

  function renderTable(s) {
    indexSeats(s.seats);
    lastSeats = s.seats || [];
    if (collectTimer) { clearTimeout(collectTimer); collectTimer = null; }
    renderSeats(s.seats, { turnPlayerId: s.turnPlayerId });
    playArea.classList.remove('resolved');
    trickBadge.hidden = true;

    if (s.top) {
      leadNote.hidden = true;
      renderPileLabel(s.top);
      renderPile(s.top.cards, s.top.playerId);
    } else {
      renderPile([]);
      renderPileLabel(null);
      leadNote.textContent = '';
      const lead = s.seats.find(function (x) { return x.playerId === s.turnPlayerId; });
      if (lead) {
        leadNote.appendChild(nameSpan(lead.name, lead.seat));
        leadNote.appendChild(document.createTextNode(' to lead'));
        const sub = document.createElement('span');
        sub.className = 'ln-sub';
        sub.textContent = 'Any combination';
        leadNote.appendChild(sub);
      }
      leadNote.hidden = !lead;
    }

    // A dropped phone never forfeits its turn — the table just waits.
    if (s.waitingOn) {
      waitingNote.textContent = 'Waiting for ' + s.waitingOn + ' to come back…';
      waitingNote.hidden = false;
    } else {
      waitingNote.hidden = true;
    }

    show('table', function () { fitPile(); cueTable(s); });
  }

  function renderTrickEnd(s) {
    indexSeats(s.seats);
    lastSeats = s.seats || [];
    const r = s.result || {};
    renderSeats(s.seats, { winnerId: r.winnerId });
    leadNote.hidden = true;
    waitingNote.hidden = true;
    if (s.top) renderPileLabel(s.top);
    playArea.classList.add('resolved');

    trickBadge.textContent = '';
    trickBadge.appendChild(nameSpan(r.winnerName, seatByPlayer[r.winnerId]));
    trickBadge.appendChild(document.createTextNode(r.handOver ? ' — round over!' : ' takes it'));
    trickBadge.hidden = false;
    // A player's last cards can end the round outright, so this is the first
    // time the host sees them — fly them in from that seat like any other play.
    // (Cards already on the felt are left alone, so nothing flies twice.)
    renderPile(r.cards, r.winnerId);
    fitPile();

    // Let the winning play sit lit for a beat, then sweep it to its owner. A play
    // that ends the round stays put: nobody got to pass, so no trick was won.
    const key = s.handNumber + ':' + s.trickNumber;
    if (key !== collectKey) {
      collectKey = key;
      if (collectTimer) clearTimeout(collectTimer);
      if (!r.handOver) {
        collectTimer = setTimeout(function () {
          collectTimer = null;
          collectPile(seatByPlayer[r.winnerId]);
        }, TRICK_HOLD_MS);
      }
      show('table', function () {
        cueTable(s);
        if (currentView === 'table') playTrickWin();
      });
      return;
    }
    show('table', function () { cueTable(s); });
  }

  // ---------------- Hand end ----------------
  let autoTimer = null;
  function cell(text, cls) {
    const el = document.createElement('span');
    el.className = 'sr-cell ' + cls;
    el.textContent = text;
    return el;
  }
  function renderHandEnd(s) {
    indexSeats(s.seats);
    heHand.textContent = s.handNumber;
    heHands.textContent = s.handsToPlay;
    heTitle.textContent = s.gameOver ? 'Final round!' : 'Scores';

    scoreRows.innerHTML = '';
    // Rows run in this round's finishing order; the highlight marks whoever leads
    // the game overall (everyone tied for the lead).
    const bestTotal = Math.max.apply(null, (s.rows || []).map(function (r) { return r.total; }).concat(0));
    (s.rows || []).slice().sort(function (a, b) { return a.place - b.place; }).forEach(function (r) {
      const row = document.createElement('div');
      row.className = 'score-row' + (bestTotal > 0 && r.total === bestTotal ? ' leader' : '');
      row.dataset.seat = r.seat;

      const pip = document.createElement('span');
      pip.className = 'seat-pip'; pip.dataset.seat = r.seat; pip.textContent = r.seat;
      const name = document.createElement('span');
      name.className = 'sr-name pname'; name.textContent = r.name;
      const who = document.createElement('span');
      who.className = 'sr-who';
      who.appendChild(pip); who.appendChild(name);

      const delta = document.createElement('span');
      delta.className = 'sr-delta ' + (r.delta > 0 ? 'plus' : 'zero');
      delta.textContent = r.delta > 0 ? '+' + r.delta : '0';

      const total = document.createElement('span');
      total.className = 'sr-total';
      total.textContent = r.total;

      row.appendChild(who);
      row.appendChild(cell(PLACE_LABEL[r.place] || '#' + r.place, 'place' + (r.place === 1 ? ' first' : '')));
      row.appendChild(cell(r.cardsLeft ? String(r.cardsLeft) : '—', r.cardsLeft ? '' : 'muted'));
      row.appendChild(delta);
      row.appendChild(total);
      scoreRows.appendChild(row);
    });

    nextHandBtn.disabled = false;
    nextHandBtn.textContent = s.gameOver ? 'See the results' : 'Next round';

    if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
    if (s.autoAdvance && s.endsAt) {
      autoNote.hidden = false;
      const tick = function () {
        const left = Math.max(0, Math.ceil((s.endsAt - (Date.now() + clockOffset)) / 1000));
        autoNote.textContent = 'Next round in ' + left + 's…';
        if (left <= 0 && autoTimer) { clearInterval(autoTimer); autoTimer = null; }
      };
      tick();
      autoTimer = setInterval(tick, 250);
    } else {
      autoNote.hidden = true;
    }

    if (currentView !== 'handend') playHandEnd();
    show('handend');
  }

  // ---------------- Final ----------------
  function podium(s, cheer) {
    if (!window.Stage3D) { cheer(); return; }
    const all = (s.standings || []).map(function (r) { return { id: r.playerId, name: r.name, value: -r.rank, score: r.total + (Math.abs(r.total) === 1 ? ' pt' : ' pts'), total: r.total, rank: r.rank, color: 'var(--seat-' + String(r.seat).toLowerCase() + ')' }; });
    window.Stage3D.final('bigtwo', {
      roster: (s.standings || []).map(function (r) { return { id: r.playerId, name: r.name, seat: r.seat, isBot: true }; }),
      places: window.Stage3D.ranked(all, s.winnerIds), now: ['table', 'handend'].indexOf(currentView) < 0, cheer: cheer, sub: finalSub.textContent,
      rows: all.map(function (q) { return { rank: q.rank, name: q.name, color: q.color, score: q.total }; }),
    });
  }

  function renderFinal(s) {
    // Each winner's name in their own seat colour.
    const winners = (s.standings || []).filter(function (r) { return (s.winnerIds || []).indexOf(r.playerId) >= 0; });
    finalTrophy.textContent = '🏆';
    finalHeading.textContent = '';
    if (!winners.length) finalHeading.textContent = 'Game over';
    winners.forEach(function (r, i) {
      if (i) finalHeading.appendChild(document.createTextNode(' & '));
      finalHeading.appendChild(nameSpan(r.name, r.seat));
    });
    if (winners.length) finalHeading.appendChild(document.createTextNode(winners.length > 1 ? ' tie for the win!' : ' wins!'));
    finalSub.textContent = 'Highest total after ' + s.handsPlayed + (s.handsPlayed === 1 ? ' round' : ' rounds');

    finalList.innerHTML = '';
    (s.standings || []).forEach(function (r) {
      const row = document.createElement('div');
      row.className = 'final-row' + (s.winnerIds.indexOf(r.playerId) >= 0 ? ' is-winner' : '');
      row.dataset.seat = r.seat;

      const rank = document.createElement('span');
      rank.className = 'fr-rank';
      rank.textContent = r.rank === 1 ? '🥇' : (r.rank === 2 ? '🥈' : (r.rank === 3 ? '🥉' : '#' + r.rank));

      const pip = document.createElement('span');
      pip.className = 'seat-pip'; pip.dataset.seat = r.seat; pip.textContent = r.seat;

      const name = document.createElement('span');
      name.className = 'fr-name pname';
      name.textContent = r.name;

      const total = document.createElement('span');
      total.className = 'fr-total';
      total.textContent = r.total;

      row.appendChild(rank); row.appendChild(pip); row.appendChild(name); row.appendChild(total);
      finalList.appendChild(row);
    });

    const first = currentView !== 'final';
    podium(s, function () { if (first) { playApplause(); confetti(); } });
    show('final');
  }

  // ---------------- Standings peek ----------------
  // `seat.total` only moves at hand end, so mid-hand it is already the
  // "not counting this hand" figure the popup promises.
  let standingsKey = '';

  function closeStandings() {
    standingsPop.hidden = true;
    standingsBtn.setAttribute('aria-expanded', 'false');
  }

  /** Offer the peek during live play only — the scoreboards already show totals. */
  function setStandings(s) {
    if (!s || !s.seats) { closeStandings(); standingsDock.hidden = true; standingsKey = ''; return; }
    standingsDock.hidden = false;

    const rows = s.seats.slice().sort(function (a, b) {
      return b.total - a.total || a.name.localeCompare(b.name);
    });
    const key = rows.map(function (r) { return r.seat + '\u0001' + r.name + '\u0001' + r.total; })
      .join('|') + '@' + s.handNumber + '/' + s.handsToPlay;
    if (key === standingsKey) return;   // don't rebuild under the host's eyes
    standingsKey = key;
    standingsNote.textContent = 'Round ' + s.handNumber + ' of ' + s.handsToPlay + ' · not counting this round';

    standingsRows.innerHTML = '';
    let rank = 0;
    let prev = null;
    rows.forEach(function (r, i) {
      if (prev === null || r.total !== prev) { rank = i + 1; prev = r.total; }

      const row = document.createElement('div');
      row.className = 'sp-row';
      row.dataset.seat = r.seat;

      const rk = document.createElement('span');
      rk.className = 'sp-rank'; rk.textContent = '#' + rank;

      const pip = document.createElement('span');
      pip.className = 'seat-pip'; pip.dataset.seat = r.seat; pip.textContent = r.seat;

      const name = document.createElement('span');
      name.className = 'sp-name pname';
      name.textContent = r.name;

      const total = document.createElement('span');
      total.className = 'sp-total'; total.textContent = r.total;

      row.appendChild(rk); row.appendChild(pip); row.appendChild(name); row.appendChild(total);
      standingsRows.appendChild(row);
    });
    standingsFoot.textContent = 'Highest score wins · ' + s.handsToPlay + ' rounds';
  }

  standingsBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (standingsPop.hidden) {
      standingsPop.hidden = false;
      standingsBtn.setAttribute('aria-expanded', 'true');
    } else closeStandings();
  });
  standingsClose.addEventListener('click', closeStandings);
  document.addEventListener('click', function (e) {
    if (standingsPop.hidden) return;
    if (!standingsDock.contains(e.target)) closeStandings();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !standingsPop.hidden) closeStandings();
  });

  // ---------------- Clock sync ----------------
  let clockOffset = 0;
  function syncClock(payload) {
    if (payload && typeof payload.serverNow === 'number') clockOffset = payload.serverNow - Date.now();
  }

  // ---------------- Socket wiring ----------------
  function authenticate() {
    socket.emit('host:auth', {}, function (res) {
      if (!res || !res.ok) return;
      connOverlay.hidden = true;
      if (res.lobby) renderLobby(res.lobby);
      if (res.phase === 'LOBBY') {
        if (window.screenChange) window.screenChange(currentView, 'lobby', DOWNTIME);
        forceSingle('lobby');
      }
      if (window.Iris && typeof window.Iris.ready === 'function') window.Iris.ready();
    });
  }

  socket.on('connect', function () { connOverlay.hidden = true; authenticate(); });
  socket.on('disconnect', function () { connOverlay.hidden = false; });

  /** Forget everything keyed to the game that just ended, so hand 1 replays its cues. */
  function resetGameKeys() {
    if (autoTimer) { clearInterval(autoTimer); autoTimer = null; }
    dealKey = ''; pileKey = '';
    lastPlaySeq = -1; lastTurnId = null; lastTrickKey = ''; lastFinished = -1;
    collectKey = null;
    if (collectTimer) { clearTimeout(collectTimer); collectTimer = null; }
    standingsKey = '';
    setStandings(null);
  }
  /** A game state arriving over the final scoreboard means a rematch began. */
  function leavingFinal() {
    if (currentView === 'final') resetGameKeys();
  }

  socket.on('state:lobby', function (l) { renderLobby(l); if (l.phase === 'LOBBY') show('lobby'); setStandings(null); });
  socket.on('state:deal', function (s) { leavingFinal(); syncClock(s); renderDeal(s); setStandings(s); });
  socket.on('state:table', function (s) { leavingFinal(); syncClock(s); renderTable(s); setStandings(s); });
  socket.on('state:trickEnd', function (s) { leavingFinal(); syncClock(s); renderTrickEnd(s); setStandings(s); });
  socket.on('state:handEnd', function (s) { leavingFinal(); syncClock(s); renderHandEnd(s); setStandings(null); });
  socket.on('state:final', function (s) { renderFinal(s); setStandings(null); });

  socket.on('state:reset', function () {
    resetGameKeys();
    lastHumanTotal = -1;
    show('lobby');
  });

  // ---------------- 3D table ----------------
  // Follows the same snapshots, underneath this page's own labels (after the
  // handlers above, so the right screen is already up).
  if (window.BigTwoTable3D) {
    t3 = window.Table3D.start({
      socket: socket, director: window.BigTwoTable3D, views: ['deal', 'table'], back: ['handend', 'final'],
      table: { mark: '\u2660', marks: ['\u2666', '\u2660'], felt: ['#1f8a80', '#14625c', '#0a3835'], rug: '#5a1d17', wood: 0x5c2c18, src: function (c) { return c === 'back' ? '/bigtwo/assets/back.svg' : cardSrc(c); } },
      events: { 'state:deal': 'deal', 'state:table': 'table', 'state:trickEnd': 'trickEnd', 'state:handEnd': 'handEnd', 'state:final': 'final', 'state:reset': 'reset' },
      plates: function () { return SEATS.map(function (l) { return [l, document.getElementById('seat-' + l)]; }).concat([[{ x: 0, z: 1.85 }, pileLabel], [{ x: 0, z: 1.85 }, trickBadge], [{ x: 0, z: 0 }, leadNote], [{ x: 0, z: -1.75 }, waitingNote]]); },
    });
  }
  /** Sound for something the 3D table is still throwing: wait for it to land. */
  function onLanding(ms, fn) { if (t3) t3.lag(ms, fn); else fn(); }

  // ---------------- Boot ----------------
  renderQR();
})();
