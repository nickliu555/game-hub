(function () {
  'use strict';

  const socket = io('/nockey', { transports: ['polling', 'websocket'] });

  // ---------------- Tunables ----------------
  const FIXED_DT = 1 / 60;           // HaxBall runs at 60 Hz — this must stay 1/60
  const MAX_STEPS = 8;
  const COUNTDOWN_FROM = 3;
  const COUNTDOWN_START_FROM = 5;    // longer count on the first face-off
  const COUNTDOWN_STEP_MS = 800;
  const GOAL_CELEBRATE_MS = 4800;
  const FINAL_BEEP_FROM = 5;         // beep on each of the last five seconds
  const TIME_UP_MS = 2500;           // "TIME'S UP!" holds before the results
  const OVERLAY_FADE_MS = 220;       // transient overlay fade-out; keep in sync with ovFade
  const CLOCK_EMIT_MS = 250;
  const EMOTE_MS = 2600;

  const TIER_LABEL = { small: 'Sheet', classic: 'Classic', big: 'Big', huge: 'Arena' };

  // ---------------- Element refs ----------------
  const views = {
    lobby: document.getElementById('view-lobby'),
    match: document.getElementById('view-match'),
    final: document.getElementById('view-final'),
  };
  function show(name) {
    if (window.screenChange) window.screenChange(Object.keys(views).find(function (k) { return views[k].classList.contains('active'); }), name);
    if (name !== 'final') {
      if (window.clearConfetti) window.clearConfetti();
      if (window.stopApplause) window.stopApplause();
    }
    Object.keys(views).forEach(function (k) { views[k].classList.toggle('active', k === name); });
  }

  const qrSlot = document.getElementById('qrSlot');
  const joinUrlEl = document.getElementById('joinUrl');
  const playerCountEl = document.getElementById('playerCount');
  const playerCapEl = document.getElementById('playerCap');
  const addBotBtn = document.getElementById('addBotBtn');
  const timeRange = document.getElementById('timeRange');
  const timeVal = document.getElementById('timeVal');
  const pitchNote = document.getElementById('pitchNote');
  const slotsRed = document.getElementById('slotsRed');
  const slotsBlue = document.getElementById('slotsBlue');
  const colRed = document.getElementById('colRed');
  const colBlue = document.getElementById('colBlue');
  const countRed = document.getElementById('countRed');
  const countBlue = document.getElementById('countBlue');
  const configHint = document.getElementById('configHint');
  const startBtn = document.getElementById('startBtn');

  const canvas = document.getElementById('pitch');
  const sbRedScore = document.getElementById('sbRedScore');
  const sbBlueScore = document.getElementById('sbBlueScore');
  const sbClock = document.getElementById('sbClock');
  const sbTag = document.getElementById('sbTag');
  const countOverlay = document.getElementById('countOverlay');
  const coNum = document.getElementById('coNum');
  const coNote = document.getElementById('coNote');
  const goalBanner = document.getElementById('goalBanner');
  const gbText = document.getElementById('gbText');
  const timeUpBanner = document.getElementById('timeUpBanner');
  const tuText = document.getElementById('tuText');

  const finalTrophy = document.getElementById('finalTrophy');
  const finalHeading = document.getElementById('finalHeading');
  const fsRed = document.getElementById('fsRed');
  const fsBlue = document.getElementById('fsBlue');
  const finalRosters = document.getElementById('finalRosters');
  const playAgainBtn = document.getElementById('playAgainBtn');
  const backToLobbyBtn = document.getElementById('backToLobbyBtn');

  const fullscreenBtn = document.getElementById('fullscreenBtn');
  const emoteBtn = document.getElementById('emoteBtn');
  const resetBtn = document.getElementById('resetBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const pauseOverlay = document.getElementById('pauseOverlay');
  const supersededOverlay = document.getElementById('supersededOverlay');

  // ---------------- Modal helpers (match other games) ----------------
  function showInlineConfirm(message, onYes, opts) {
    if (typeof window.showConfirm !== 'function') {
      if (window.confirm(message)) onYes && onYes();
      return;
    }
    const okLabel = (opts && opts.okLabel) || 'Yes';
    window.showConfirm(message, okLabel, opts || {}).then(function (ok) { if (ok) onYes && onYes(); });
  }
  function showToast(message) {
    if (typeof window.showToast === 'function' && window.showToast !== showToast) { window.showToast(message); return; }
    const t = document.createElement('div');
    t.className = 'inline-toast';
    t.textContent = message;
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add('visible'); }, 10);
    setTimeout(function () { t.classList.remove('visible'); setTimeout(function () { t.remove(); }, 300); }, 3000);
  }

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
  fullscreenBtn && fullscreenBtn.addEventListener('click', function () {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(function () {});
    else document.exitFullscreen();
  });
  document.addEventListener('fullscreenchange', function () {
    if (!fullscreenBtn) return;
    fullscreenBtn.textContent = document.fullscreenElement ? '⛶ Exit' : '⛶ Fullscreen';
  });

  // ---------------- Reset + Hub ----------------
  resetBtn && resetBtn.addEventListener('click', function () {
    showInlineConfirm('Reset the entire game? All players will be kicked.', function () {
      socket.emit('host:reset', {});
    }, { okLabel: 'Reset', danger: true });
  });
  const hubBtn = document.getElementById('hubBtn');
  if (hubBtn) {
    hubBtn.addEventListener('click', function (e) {
      e.preventDefault();
      const origin = { clientX: e.clientX, clientY: e.clientY, currentTarget: hubBtn };
      showInlineConfirm('Leaving will reset the game and kick all players. Go back to the hub?', function () {
        let navigated = false;
        const go = function () {
          if (navigated) return;
          navigated = true;
          if (window.Iris && typeof window.Iris.transitionTo === 'function') {
            window.Iris.transitionTo('/', origin, window.Iris.HUB);
          } else { window.location.href = '/'; }
        };
        socket.emit('host:leave', {}, go);
        setTimeout(go, 600);
      }, { okLabel: 'Leave & Reset', danger: true });
    });
  }

  let emotesMuted = false;
  emoteBtn && emoteBtn.addEventListener('click', function () {
    emotesMuted = !emotesMuted;
    socket.emit('host:muteEmotes', { muted: emotesMuted });
    emoteBtn.textContent = emotesMuted ? '🔊 Unmute reactions' : '🔇 Mute reactions';
  });

  // ---------------- Audio (WebAudio, no external assets) ----------------
  let audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) {} }
    return audioCtx;
  }
  function unlockAudio() { const c = getAudioCtx(); if (c && c.state === 'suspended') c.resume(); }
  document.addEventListener('pointerdown', unlockAudio, { once: true });

  function blip(freq, dur, type, gain, when) {
    const c = getAudioCtx(); if (!c) return;
    const t = when || c.currentTime;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain || 0.2, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, freq, gain, q) {
    const c = getAudioCtx(); if (!c) return;
    try {
      const buf = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * dur)), c.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      const src = c.createBufferSource(); src.buffer = buf;
      const g = c.createGain(); g.gain.value = gain;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q || 1;
      src.connect(f); f.connect(g); g.connect(c.destination);
      src.start();
    } catch (_) {}
  }
  // A falling-pitch tone — impacts need a sweep, which `blip` can't do.
  function sweep(f0, f1, glide, dur, type, gain, when) {
    const c = getAudioCtx(); if (!c) return;
    const t = when || c.currentTime;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + glide);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function playJoinDing() {
    const c = getAudioCtx(); if (!c || c.state === 'suspended') return;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(880, c.currentTime);
    o.frequency.setValueAtTime(1174.66, c.currentTime + 0.08);
    g.gain.setValueAtTime(0.3, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.4);
    o.connect(g); g.connect(c.destination);
    o.start(c.currentTime); o.stop(c.currentTime + 0.4);
  }
  function playCountBlip(n) { blip(520 + (COUNTDOWN_FROM - Math.min(n, COUNTDOWN_FROM)) * 60, 0.13, 'square', 0.14); }
  // Runs-out-of-time ticks. One flat pitch, set above the rising face-off count
  // so the two countdowns never sound alike from across the room.
  function playFinalTick() { blip(860, 0.12, 'square', 0.16); }
  function playWhistle() {
    const c = getAudioCtx(); if (!c) return;
    blip(1650, 0.18, 'square', 0.13);
    blip(2100, 0.18, 'square', 0.1, c.currentTime + 0.05);
  }
  // A stick connecting with the puck: a short, dry wooden crack. A charged
  // power shot lands lower and louder, with a deeper thump under it.
  function playKickSfx(charge) {
    const k = Math.max(0, Math.min(1, charge || 0));
    sweep(760 - k * 260, 190 - k * 80, 0.045, 0.07 + k * 0.05, 'triangle', 0.16 + k * 0.06);
    noise(0.035 + k * 0.03, 1900 - k * 700, 0.06 + k * 0.05, 1.2);
    if (k >= 0.6) sweep(180, 60, 0.12, 0.16, 'sine', 0.18 * k);
  }
  // Hollow knock of the puck banging off the boards.
  function playWallSfx(v) {
    const amp = Math.min(0.2, 0.05 + v * 0.025);
    sweep(320, 110, 0.06, 0.12, 'sine', amp);
    noise(0.04, 700, amp * 0.35, 1);
  }
  function playPostSfx() { blip(1200, 0.22, 'triangle', 0.16); blip(1800, 0.16, 'sine', 0.08); }
  function playGoalSfx() {
    const c = getAudioCtx(); if (!c) return;
    const base = c.currentTime;
    [523, 659, 784, 1047].forEach(function (f, i) { blip(f, 0.35, 'sawtooth', 0.14, base + i * 0.08); });
    noise(1.1, 1000, 0.09, 1);
  }
  function playApplause() {
    const c = getAudioCtx(); if (!c) return;
    noise(1.6, 1200, 0.11, 0.8);
    [659, 784, 988, 1319].forEach(function (f, i) { blip(f, 0.5, 'triangle', 0.14, c.currentTime + i * 0.13); });
  }
  function playHorn() {
    const c = getAudioCtx(); if (!c) return;
    [330, 262].forEach(function (f, i) { blip(f, 0.6, 'sawtooth', 0.12, c.currentTime + i * 0.22); });
  }
  // Golden goal. A low rising fanfare, darker than the goal sound, so the room
  // hears that the stakes just changed.
  function playSuddenDeath() {
    const c = getAudioCtx(); if (!c) return;
    [196, 247, 294, 392].forEach(function (f, i) { blip(f, 0.55, 'sawtooth', 0.15, c.currentTime + i * 0.17); });
    noise(1.2, 520, 0.07, 1);
  }

  // ---------------- Lobby ----------------
  let lobby = { capacity: 6, perTeam: 3, total: 0, timeLimitSec: 180, tier: 'small', teams: { red: [], blue: [] }, canStart: false };
  let lastLobbyHumanTotal = -1;
  let suppressClick = false; // swallow the click that trails a real drag
  let dragActive = false;    // a chip is mid-drag; defer lobby rebuilds
  let pendingLobby = null;   // latest snapshot to apply once the drag settles

  function fmtClock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function fmtDur(sec) { const m = Math.floor(sec / 60); const s = sec % 60; return m + ':' + (s < 10 ? '0' : '') + s; }

  function renderQR() {
    fetch('/api/nockey/config')
      .then(function (r) { return r.json(); })
      .then(function (cfg) {
        const url = (cfg && cfg.joinUrl) || (window.location.origin + '/nockey/join');
        joinUrlEl.textContent = url.replace(/^https?:\/\//, '');
        return fetch('/api/nockey/qr?url=' + encodeURIComponent(url));
      })
      .then(function (r) { return r.text(); })
      .then(function (svg) { qrSlot.innerHTML = svg; })
      .catch(function () {});
  }

  function chip(p, team) {
    const el = document.createElement('div');
    el.className = 'player-chip' + (p.connected === false ? ' disconnected' : '') + (p.isBot ? ' is-bot' : '');
    el.dataset.pid = p.id;
    const label = document.createElement('span');
    label.className = 'chip-name';
    label.textContent = p.name;
    const kick = document.createElement('button');
    kick.className = 'chip-kick';
    kick.type = 'button';
    kick.textContent = '✕';
    kick.title = p.isBot ? 'Remove CPU' : 'Remove player';
    kick.addEventListener('click', function (e) {
      e.stopPropagation();
      window.confirmRemove(p.name, function () { socket.emit('host:kick', { playerId: p.id }); });
    });
    el.appendChild(label);
    el.appendChild(kick);
    el.title = 'Drag to reorder or move teams — click to swap sides';
    el.addEventListener('click', function () {
      if (suppressClick) { suppressClick = false; return; }
      const to = team === 'red' ? 'blue' : 'red';
      socket.emit('host:assign', { playerId: p.id, team: to }, function (res) {
        if (res && !res.ok && res.reason === 'team-full') showToast('That team is full (max ' + (lobby.perTeam || 3) + ').');
      });
    });
    return el;
  }

  function renderLobby(l) {
    if (!l) return;
    // Don't rebuild the chip list out from under an in-progress drag; apply the
    // latest snapshot once the drag settles.
    if (dragActive) { pendingLobby = l; return; }
    lobby = l;
    const humanTotal = l.teams.red.concat(l.teams.blue).filter(function (p) { return !p.isBot; }).length;
    if (lastLobbyHumanTotal >= 0 && humanTotal > lastLobbyHumanTotal) playJoinDing();
    lastLobbyHumanTotal = humanTotal;

    playerCountEl.textContent = l.total;
    playerCapEl.textContent = l.capacity;
    countRed.textContent = l.teams.red.length + '/' + l.perTeam;
    countBlue.textContent = l.teams.blue.length + '/' + l.perTeam;

    timeRange.value = l.timeLimitSec;
    timeVal.textContent = fmtDur(l.timeLimitSec);

    pitchNote.textContent = l.total
      ? TIER_LABEL[l.tier] + ' rink — ' + l.teams.red.length + ' v ' + l.teams.blue.length
      : 'Grows with the teams';

    function fill(slotEl, arr, team) {
      slotEl.innerHTML = '';
      arr.forEach(function (p) { slotEl.appendChild(chip(p, team)); });
      if (!arr.length) {
        const e = document.createElement('div');
        e.className = 'slot-empty';
        e.textContent = 'Needs at least one player';
        slotEl.appendChild(e);
      }
    }
    fill(slotsRed, l.teams.red, 'red');
    fill(slotsBlue, l.teams.blue, 'blue');

    startBtn.disabled = !l.canStart;
    if (addBotBtn) addBotBtn.disabled = l.total >= l.capacity;
    if (l.canStart) configHint.textContent = '';
    else if (l.total < 2) configHint.textContent = 'Waiting for players…';
    else configHint.textContent = 'Both teams need at least one player.';
    if (window.Stage3D) window.Stage3D.lobby('nockey', l);
  }

  timeRange && timeRange.addEventListener('input', function () {
    timeVal.textContent = fmtDur(Number(timeRange.value));
  });
  timeRange && timeRange.addEventListener('change', function () {
    socket.emit('host:setTimeLimit', { timeLimitSec: Number(timeRange.value) });
  });
  addBotBtn && addBotBtn.addEventListener('click', function () {
    unlockAudio();
    socket.emit('host:addBot', {}, function (res) {
      if (res && !res.ok && res.reason === 'game-full') showToast('The lobby is full.');
    });
  });
  startBtn && startBtn.addEventListener('click', function () {
    unlockAudio();
    socket.emit('host:start', {}, function (res) {
      if (res && !res.ok) showToast('Cannot start yet.');
    });
  });
  // Rematch: same players, teams and settings. The server broadcasts m:start,
  // which drops everyone (this screen included) straight into the countdown.
  playAgainBtn && playAgainBtn.addEventListener('click', function () {
    unlockAudio();
    playAgainBtn.disabled = true;
    socket.emit('host:rematch', {}, function (res) {
      playAgainBtn.disabled = false;
      if (!res || !res.ok) showToast('Could not start a new game.');
    });
  });
  backToLobbyBtn && backToLobbyBtn.addEventListener('click', function () {
    socket.emit('host:reset', {});
  });

  // ---- Smooth pointer-drag for lobby chips ---------------------------------
  // Lift the grabbed chip so it flies with the pointer while a placeholder holds
  // its drop slot; displaced teammates slide via FLIP. Handles reordering within
  // a team AND moving a chip to the other team.
  (function setupLobbyDrag() {
    let reduceMotion = false;
    try { reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}
    const slotEls = { red: slotsRed, blue: slotsBlue };
    const colEls = { red: colRed, blue: colBlue };
    let d = null; // active drag: { el, pid, downX, downY, active, team, offX, offY, ph }

    function chipsIn(team) {
      return Array.prototype.slice.call(slotEls[team].querySelectorAll('.player-chip'))
        .filter(function (c) { return !d || c !== d.el; });
    }
    // FLIP: snapshot chip tops, then animate displaced siblings from old → new.
    function measure() {
      const m = [];
      ['red', 'blue'].forEach(function (t) {
        chipsIn(t).forEach(function (c) { m.push([c, c.getBoundingClientRect().top]); });
      });
      return m;
    }
    function flip(prev) {
      if (reduceMotion || !prev) return;
      const moved = [];
      prev.forEach(function (rec) {
        const c = rec[0];
        if (!c.isConnected) return;
        const delta = rec[1] - c.getBoundingClientRect().top;
        if (delta) { c.style.transition = 'none'; c.style.transform = 'translateY(' + delta + 'px)'; moved.push(c); }
      });
      if (!moved.length) return;
      document.body.getBoundingClientRect(); // one sync reflow to commit offsets
      moved.forEach(function (c) {
        c.style.transition = 'transform 0.2s cubic-bezier(0.2,0.7,0.2,1)';
        c.style.transform = '';
      });
    }
    // Which team column is the pointer over? Prefer the one whose box contains
    // the pointer, else fall back to the nearest centre.
    function teamAt(x, y) {
      const rr = colEls.red.getBoundingClientRect();
      const br = colEls.blue.getBoundingClientRect();
      function inside(r) { return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }
      const inR = inside(rr), inB = inside(br);
      if (inR && !inB) return 'red';
      if (inB && !inR) return 'blue';
      function dist2(r) { const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2; return (x - cx) * (x - cx) + (y - cy) * (y - cy); }
      return dist2(rr) <= dist2(br) ? 'red' : 'blue';
    }
    // Move the placeholder to the slot the pointer is hovering in `team`.
    function positionPlaceholder(team, y) {
      const slots = slotEls[team];
      const chips = chipsIn(team);
      let before = null;
      for (let i = 0; i < chips.length; i++) {
        const r = chips[i].getBoundingClientRect();
        if (y < r.top + r.height / 2) { before = chips[i]; break; }
      }
      if (!before) before = slots.querySelector('.slot-empty'); // sit above the empty note
      if (d.team === team && d.ph.nextElementSibling === before) return; // already there
      const prev = measure();
      slots.insertBefore(d.ph, before); // before === null → append
      d.team = team;
      flip(prev);
    }
    function beginLift() {
      d.active = true;
      dragActive = true;
      const r = d.el.getBoundingClientRect();
      d.offX = d.downX - r.left;
      d.offY = d.downY - r.top;
      // Placeholder keeps the chip's slot in the flow so nothing collapses.
      d.ph = document.createElement('div');
      d.ph.className = 'chip-placeholder';
      d.ph.style.height = r.height + 'px';
      d.el.parentNode.insertBefore(d.ph, d.el);
      // Lift the chip out of flow so it can fly with the pointer.
      d.el.style.position = 'fixed';
      d.el.style.left = '0';
      d.el.style.top = '0';
      d.el.style.width = r.width + 'px';
      d.el.style.margin = '0';
      d.el.style.zIndex = '50';
      d.el.style.pointerEvents = 'none';
      d.el.style.transition = 'none';
      d.el.classList.add('dragging');
    }
    function onMove(e) {
      if (!d) return;
      if (e.cancelable) e.preventDefault();
      const x = e.clientX, y = e.clientY;
      if (!d.active) {
        if (Math.abs(x - d.downX) < 5 && Math.abs(y - d.downY) < 5) return; // a tap, so far
        beginLift();
      }
      d.el.style.transform = 'translate(' + (x - d.offX) + 'px,' + (y - d.offY) + 'px) scale(1.03)';
      const team = teamAt(x, y);
      colEls.red.classList.toggle('drag-over', team === 'red');
      colEls.blue.classList.toggle('drag-over', team === 'blue');
      positionPlaceholder(team, y);
    }
    function onUp() {
      if (!d) return;
      const cur = d;
      d = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!cur.active) return; // never crossed the threshold → a tap (click-to-swap)
      // Swallow the click that trails this drag. Cleared on that click, plus a
      // timer in case the release fired no click (or fired one elsewhere).
      suppressClick = true;
      setTimeout(function () { suppressClick = false; }, 400);
      colEls.red.classList.remove('drag-over');
      colEls.blue.classList.remove('drag-over');
      let next = cur.ph.nextElementSibling;
      while (next && !next.classList.contains('player-chip')) next = next.nextElementSibling;
      const beforeId = next ? next.dataset.pid : null;
      const team = cur.team;
      const el = cur.el;
      // Settle: slide the lifted chip from the pointer into the placeholder slot.
      const floatRect = el.getBoundingClientRect();
      cur.ph.parentNode.insertBefore(el, cur.ph);
      cur.ph.remove();
      el.style.position = ''; el.style.left = ''; el.style.top = '';
      el.style.width = ''; el.style.margin = ''; el.style.zIndex = '';
      el.style.pointerEvents = '';
      let cleaned = false;
      const done = function () {
        if (cleaned) return; cleaned = true;
        el.classList.remove('dragging');
        el.style.transition = ''; el.style.transform = '';
        el.removeEventListener('transitionend', done);
      };
      if (reduceMotion) { done(); }
      else {
        const dest = el.getBoundingClientRect();
        el.style.transition = 'none';
        el.style.transform = 'translate(' + (floatRect.left - dest.left) + 'px,' + (floatRect.top - dest.top) + 'px) scale(1.03)';
        document.body.getBoundingClientRect();
        el.style.transition = 'transform 0.2s cubic-bezier(0.2,0.7,0.2,1)';
        el.style.transform = '';
        el.addEventListener('transitionend', done);
        setTimeout(done, 260); // fallback if transitionend never fires
      }
      dragActive = false;
      if (pendingLobby) { const pl = pendingLobby; pendingLobby = null; renderLobby(pl); }
      socket.emit('host:assign', { playerId: cur.pid, team: team, beforeId: beforeId }, function (res) {
        if (res && !res.ok) {
          if (res.reason === 'team-full') showToast('That team is full (max ' + (lobby.perTeam || 3) + ').');
          renderLobby(lobby);
        }
      });
    }
    function onDown(e) {
      if (e.button != null && e.button !== 0) return; // primary button only
      if (!e.target || e.target.closest('.chip-kick')) return; // kick isn't a handle
      const el = e.target.closest('.player-chip');
      if (!el || d) return;
      d = { el: el, pid: el.dataset.pid, downX: e.clientX, downY: e.clientY, active: false, team: null, offX: 0, offY: 0, ph: null };
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    }
    slotsRed.addEventListener('pointerdown', onDown);
    slotsBlue.addEventListener('pointerdown', onDown);
  }());

  // ---------------- Match ----------------
  let world = null;
  let renderer = null;
  let roster = [];
  let botIds = [];
  let timeLimitSec = 180;
  let clockMs = 0;
  let redScore = 0;
  let blueScore = 0;
  let paused = false;
  let matchState = 'idle'; // idle | count | play | goal | timeup | over
  let sudden = false;      // golden goal: clock spent, next goal wins
  let lastTickSec = -1;    // last whole second announced, so a beep fires once
  let superseded = false;  // another host screen took over the simulation
  let rafId = null;
  let lastFrame = 0;
  let acc = 0;
  let lastClockEmit = 0;

  // Pausable timers: driven by the render loop, so a pause really freezes them.
  let timers = [];
  function after(ms, fn) { const t = { left: ms, fn: fn }; timers.push(t); return t; }
  function clearTimers() { timers = []; }
  function runTimers(dtMs) {
    if (!timers.length) return;
    const due = [];
    for (let i = timers.length - 1; i >= 0; i--) {
      timers[i].left -= dtMs;
      if (timers[i].left <= 0) { due.push(timers[i]); timers.splice(i, 1); }
    }
    for (let i = due.length - 1; i >= 0; i--) due[i].fn();
  }

  function updateScoreboard() {
    sbRedScore.textContent = redScore;
    sbBlueScore.textContent = blueScore;
    sbClock.textContent = fmtClock(Math.max(0, clockMs));
    sbClock.classList.toggle('urgent', !sudden && clockMs <= 15000);
    if (sbTag) sbTag.hidden = !sudden;
  }

  function startMatch(data, initial) {
    roster = (data && data.roster) || [];
    timeLimitSec = (data && data.timeLimitSec) || 180;
    const tier = (data && data.tier) || 'classic';
    redScore = initial ? initial.red : 0;
    blueScore = initial ? initial.blue : 0;
    clockMs = initial ? initial.clockMs : timeLimitSec * 1000;

    world = new window.Nockey.World({ tier: tier });
    world.setRoster(roster);
    world.kickoff(null);
    world.frozen = true;
    world.redScore = redScore;
    world.blueScore = blueScore;
    botIds = roster.filter(function (r) { return r.isBot; }).map(function (r) { return r.id; });

    renderer = new window.NockeyRender.Renderer(canvas, world);
    paused = false;
    sudden = !!(initial && initial.sudden);
    clearTimers();
    lastTickSec = -1;
    if (pauseOverlay) pauseOverlay.hidden = true;
    goalBanner.hidden = true;
    timeUpBanner.hidden = true;

    show('match');
    requestAnimationFrame(function () { renderer.resize(); });
    updateScoreboard();
    updatePauseBtn();
    startLoop();
    onScreen(function () { beginCountdown(COUNTDOWN_START_FROM, 'FACE OFF'); });
  }

  // ---------------- Transient overlays ----------------
  // Overlays fade out rather than snapping off over live play. `immediate` skips
  // the fade for hard state changes (reset) where the whole view swaps anyway.
  function showOverlay(el) {
    if (!el) return;
    if (el._fadeTimer) { clearTimeout(el._fadeTimer); el._fadeTimer = null; }
    el.classList.remove('fade-out');
    el.hidden = false;
  }
  function hideOverlay(el, immediate) {
    if (!el) return;
    if (el._fadeTimer) { clearTimeout(el._fadeTimer); el._fadeTimer = null; }
    if (immediate || el.hidden) {
      el.classList.remove('fade-out');
      el.hidden = true;
      return;
    }
    el.classList.add('fade-out');
    el._fadeTimer = setTimeout(function () {
      el._fadeTimer = null;
      el.classList.remove('fade-out');
      el.hidden = true;
    }, OVERLAY_FADE_MS);
  }

  /** Once the game is fully on screen: right away, or when the flight in from the lobby is over. */
  function onScreen(fn) { if (window.Stage3D) window.Stage3D.ready(fn); else fn(); }

  function beginCountdown(from, note) {
    matchState = 'count';
    if (world) world.frozen = true;
    lastTickSec = -1;
    goalBanner.hidden = true;
    showOverlay(countOverlay);
    coNote.hidden = !note;
    coNote.textContent = note || '';
    let n = from || COUNTDOWN_FROM;
    const tick = function () {
      coNum.textContent = n > 0 ? String(n) : 'GO!';
      coNum.style.animation = 'none';
      void coNum.offsetWidth;
      coNum.style.animation = '';
      if (n > 0) playCountBlip(n);
      socket.emit('host:countdown', { n: n, note: note || null });
      if (n <= 0) { after(420, beginPlay); return; }
      n--;
      after(COUNTDOWN_STEP_MS, tick);
    };
    tick();
  }

  function beginPlay() {
    matchState = 'play';
    hideOverlay(countOverlay);
    goalBanner.hidden = true;
    if (world) world.frozen = false;
    playWhistle();
    socket.emit('host:play', {});
    updatePauseBtn();
  }

  function onGoal(scored) {
    matchState = 'goal';
    const team = scored.team;
    redScore = world.redScore;
    blueScore = world.blueScore;
    updateScoreboard();
    renderer && renderer.goalFlash(team);
    goalSplash(team);
    playGoalSfx();
    gbText.textContent = 'GOAL!';
    gbText.style.color = team === 'red' ? 'var(--red-soft)' : 'var(--blue-soft)';
    goalBanner.hidden = false;
    socket.emit('host:goal', { team: team, red: redScore, blue: blueScore });

    after(GOAL_CELEBRATE_MS, function () {
      goalBanner.hidden = true;
      // Golden goal: the buzzer already went, so this one ends it.
      if (sudden) { endMatch(team, false); return; }
      // The conceding team takes the face-off.
      world.kickoff(team === 'red' ? 'blue' : 'red');
      beginCountdown(COUNTDOWN_FROM, null);
    });
  }

  // Nobody has gone near the puck for ten seconds — whistle it dead and drop a
  // fresh neutral face-off rather than let the match stall in a corner.
  function onPuckIdle() {
    playWhistle();
    world.kickoff(null);
    beginCountdown(COUNTDOWN_FROM, 'PUCK RESET');
  }

  // Confetti out of the net: a dense team-colour burst plus a white sparkle at
  // the ball, then a delayed second pop while the banner is still up.
  function goalSplash(team) {
    if (!renderer || !world) return;
    const col = team === 'red' ? '#FF6A5E' : '#6AA8F2';
    const bx = world.ball.x, by = world.ball.y;
    const S = world.stadium;
    const mouthX = team === 'red' ? S.halfW : -S.halfW;
    renderer.spawnBurst(bx, by, col, 90);
    renderer.spawnBurst(bx, by, '#FFFFFF', 34);
    renderer.spawnBurst(mouthX, 0, col, 50);
    after(180, function () {
      if (matchState !== 'goal' || !renderer) return;
      renderer.spawnBurst(bx, by, col, 55);
      renderer.spawnBurst(bx, by, '#FFFFFF', 20);
    });
  }

  // The buzzer gets its own beat: horn, banner, and only then the result, so
  // nobody is still watching the puck when the scores appear.
  function handleTimeUp() {
    if (matchState !== 'play') return;
    matchState = 'timeup';
    if (world) world.frozen = true;
    goalBanner.hidden = true;
    timeUpBanner.hidden = false;
    tuText.style.animation = 'none';
    void tuText.offsetWidth;
    tuText.style.animation = '';
    playHorn();
    socket.emit('host:timeup', {});
    updateScoreboard();
    updatePauseBtn();
    const winner = redScore === blueScore ? null : (redScore > blueScore ? 'red' : 'blue');
    after(TIME_UP_MS, function () {
      timeUpBanner.hidden = true;
      if (winner === null) beginSuddenDeath();
      else endMatch(winner, true);
    });
  }

  // Level at the buzzer: no more clock, next goal takes it. Everyone goes back
  // to their face-off spots and the puck is dropped on the centre dot.
  function beginSuddenDeath() {
    sudden = true;
    matchState = 'goal';
    if (world) world.frozen = true;
    socket.emit('host:sudden', {});
    updateScoreboard();
    updatePauseBtn();
    playSuddenDeath();
    gbText.textContent = 'SUDDEN DEATH';
    gbText.style.color = 'var(--accent)';
    goalBanner.hidden = false;
    gbText.style.animation = 'none';
    void gbText.offsetWidth;
    gbText.style.animation = '';
    after(GOAL_CELEBRATE_MS, function () {
      goalBanner.hidden = true;
      world.kickoff(null);
      beginCountdown(COUNTDOWN_FROM, 'NEXT GOAL WINS');
    });
  }

  /** The winning team up on the 3D podium; a draw puts everyone there. */
  function podium(winner, score, cheer) {
    if (!window.Stage3D) { cheer(); return; }
    const label = { red: 'Team Red', blue: 'Team Blue' }, on = roster.filter(function (r) { return !winner || r.team === winner; });
    window.Stage3D.final('nockey', {
      roster: roster, teams: true, now: !views.match.classList.contains('active'), cheer: cheer,
      places: [on.map(function (r) { return { id: r.id, name: r.name, score: winner ? score[winner] + ' – ' + score[winner === 'red' ? 'blue' : 'red'] : 'Draw' }; })],
      heading: 'Final score',
      rows: ['red', 'blue'].sort(function (a, b) { return score[b] - score[a]; }).map(function (t) {
        return { rank: !winner || t === winner ? 1 : 2, name: label[t], color: 'var(--' + t + ')', score: score[t], note: roster.filter(function (r) { return r.team === t; }).map(function (r) { return r.name; }).join(', ') };
      }),
    });
  }

  function endMatch(winner, hornPlayed) {
    matchState = 'over';
    if (world) world.frozen = true;
    stopLoop();
    clearTimers();
    timeUpBanner.hidden = true;
    if (!hornPlayed) playHorn();
    socket.emit('host:matchEnd', { winner: winner, red: redScore, blue: blueScore });

    finalTrophy.textContent = winner ? '🏆' : '🤝';
    finalHeading.innerHTML = '';
    const wrap = document.createElement('span');
    wrap.textContent = winner === 'red' ? 'Team Red wins!' : (winner === 'blue' ? 'Team Blue wins!' : "It's a draw!");
    finalHeading.appendChild(wrap);
    fsRed.textContent = redScore;
    fsBlue.textContent = blueScore;

    finalRosters.innerHTML = '';
    ['red', 'blue'].forEach(function (t) {
      const col = document.createElement('div');
      col.className = 'fr-col';
      const title = document.createElement('div');
      title.className = 'fr-title';
      title.textContent = t === 'red' ? 'Team Red' : 'Team Blue';
      title.style.color = t === 'red' ? 'var(--red-soft)' : 'var(--blue-soft)';
      col.appendChild(title);
      roster.filter(function (r) { return r.team === t; }).forEach(function (r) {
        const n = document.createElement('div');
        n.className = 'fr-name';
        n.textContent = (r.isBot ? '🤖 ' : '') + r.name;
        col.appendChild(n);
      });
      finalRosters.appendChild(col);
    });

    podium(winner, { red: redScore, blue: blueScore }, function () { playApplause(); if (winner) confetti(); });
    show('final');
    startFinalTicker();
  }

  // The final view has no physics loop, so run a tiny ticker for the timers.
  let finalTicker = null;
  function startFinalTicker() {
    stopFinalTicker();
    let last = performance.now();
    finalTicker = setInterval(function () {
      const now = performance.now();
      runTimers(now - last);
      last = now;
    }, 60);
  }
  function stopFinalTicker() { if (finalTicker) { clearInterval(finalTicker); finalTicker = null; } }

  function confetti() {
    if (window.Confetti) window.Confetti.burst(['#F5D547', '#E43B3B', '#2F7DE0', '#ffffff', '#7BC96F']);
  }

  // ---------------- Pause ----------------
  let resumeTimer = null;   // running resume 3-2-1, if any
  function updatePauseBtn() {
    if (!pauseBtn) return;
    pauseBtn.hidden = matchState !== 'play' && matchState !== 'count' && matchState !== 'goal';
    pauseBtn.textContent = (paused && !resumeTimer) ? '▶ Resume' : '⏸ Pause';
    pauseBtn.classList.toggle('is-paused', paused);
  }
  function pauseMatch() {
    if (paused || matchState === 'idle' || matchState === 'timeup' || matchState === 'over') return;
    clearResumeCount();
    paused = true;
    // Phones drop their held buttons on pause, so cancel every wind-up here
    // rather than let a stale one fire after the resume.
    if (world) world.players.forEach(function (p) { world.clearInput(p.id); });
    if (pauseOverlay) pauseOverlay.hidden = false;
    updatePauseBtn();
    socket.emit('host:pause', {});
  }
  function resumeMatch() {
    if (!paused) return;
    paused = false;
    if (pauseOverlay) pauseOverlay.hidden = true;
    updatePauseBtn();
    socket.emit('host:resume', { live: matchState === 'play' });
  }
  // ---- Resume countdown ----
  // Resuming into live play runs a 3-2-1 first. The game stays paused the whole
  // time (clock, movement and timers frozen), so the countdown never counts as
  // play time. Pressing Pause again cancels it; resuming anywhere else (pre-round
  // countdown, between points/rounds) is instant.
  const poTitle = pauseOverlay && pauseOverlay.querySelector('.po-title');
  const poSub = pauseOverlay && pauseOverlay.querySelector('.po-sub');
  const poTitleText = poTitle ? poTitle.textContent : '';
  const poSubText = poSub ? poSub.textContent : '';
  function showResumeCount(n) {
    if (!pauseOverlay) return;
    pauseOverlay.classList.add('resuming');
    if (poTitle) { poTitle.textContent = n; poTitle.style.animation = 'none'; void poTitle.offsetWidth; poTitle.style.animation = ''; }
    if (poSub) poSub.textContent = 'Get ready…';
  }
  function clearResumeCount() {
    if (resumeTimer) { clearInterval(resumeTimer); resumeTimer = null; }
    if (pauseOverlay) pauseOverlay.classList.remove('resuming');
    if (poTitle) poTitle.textContent = poTitleText;
    if (poSub) poSub.textContent = poSubText;
  }
  function requestResume() {
    if (!paused || resumeTimer) return;
    if (!(matchState === 'play')) { resumeMatch(); return; }
    let n = COUNTDOWN_FROM;
    const tick = function () { showResumeCount(n); socket.emit('host:resumeCount', { n: n }); playCountBlip(n); };
    tick();
    resumeTimer = setInterval(function () {
      if (!paused) { clearResumeCount(); return; }
      n--;
      if (n >= 1) { tick(); return; }
      clearResumeCount();
      resumeMatch();
    }, COUNTDOWN_STEP_MS);
    updatePauseBtn();
  }
  function cancelResume() {
    clearResumeCount();
    socket.emit('host:resumeCount', { n: 0 });
    updatePauseBtn();
  }
  pauseBtn && pauseBtn.addEventListener('click', function () {
    if (!paused) pauseMatch();
    else if (resumeTimer) cancelResume();
    else requestResume();
  });

  // ---------------- Loop ----------------
  function startLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    stopFinalTicker();
    lastFrame = performance.now();
    acc = 0;
    rafId = requestAnimationFrame(loop);
  }
  function stopLoop() { if (rafId) { cancelAnimationFrame(rafId); rafId = null; } }

  function loop(now) {
    rafId = requestAnimationFrame(loop);
    let dt = (now - lastFrame) / 1000;
    lastFrame = now;
    if (dt > 0.1) dt = 0.1;

    // Heartbeat: the full authoritative snapshot, in every state (including
    // paused), so a phone that missed an event re-syncs within 250ms.
    if (matchState !== 'idle' && matchState !== 'over' && now - lastClockEmit >= CLOCK_EMIT_MS) {
      lastClockEmit = now;
      socket.emit('host:clock', {
        ms: Math.max(0, clockMs),
        red: redScore,
        blue: blueScore,
        sudden: sudden,
        live: matchState === 'play' && !paused,
        paused: paused,
      });
    }

    if (!paused) {
      runTimers(dt * 1000);

      if (world && (matchState === 'play' || matchState === 'goal')) {
        acc += dt;
        let steps = 0;
        let scored = null;
        let idled = false;
        while (acc >= FIXED_DT && steps < MAX_STEPS) {
          world.stepBots();
          const s = world.step();
          if (s && s.team && !scored) scored = s;
          else if (s && s.idle) idled = true;
          acc -= FIXED_DT;
          steps++;
        }
        drainEvents();
        if (scored) {
          acc = 0;
          onGoal(scored);
        } else if (idled && matchState === 'play') {
          acc = 0;
          onPuckIdle();
        } else if (matchState === 'play') {
          // Overtime has no clock at all — it runs until somebody scores.
          if (!sudden) {
            clockMs -= dt * 1000;
            const secLeft = Math.ceil(Math.max(0, clockMs) / 1000);
            if (secLeft !== lastTickSec) {
              if (lastTickSec >= 0 && secLeft >= 1 && secLeft <= FINAL_BEEP_FROM) playFinalTick();
              lastTickSec = secLeft;
            }
            if (clockMs <= 0) { clockMs = 0; handleTimeUp(); }
          }
          updateScoreboard();
        }
      } else if (world && matchState === 'count') {
        // Keep resolving overlaps so nothing is stuck while frozen.
        acc = 0;
        world.step();
        world.events.length = 0;
      }
    }

    if (renderer) renderer.render((matchState === 'play' || matchState === 'goal') ? Math.min(1, acc / FIXED_DT) : 1, dt);
  }

  function drainEvents() {
    if (!world) return;
    const evs = world.events;
    let wall = 0;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      if (e.t === 'kick') playKickSfx(e.charge);
      else if (e.t === 'post') playPostSfx();
      else if (e.t === 'wall' && wall < 2) { playWallSfx(e.v); wall++; }
      else if (e.t === 'bump' && wall < 2) { playWallSfx(e.v * 0.6); wall++; }
    }
    evs.length = 0;
  }

  // ---------------- Socket ----------------
  socket.on('in', function (d) {
    if (!world || !d || paused) return;
    // d.d packs the 8-way stick as (dx+1) + (dy+1)*3.
    const dx = (d.d % 3) - 1;
    const dy = Math.floor(d.d / 3) - 1;
    world.setInput(d.id, dx, dy, d.k === 1);
  });

  socket.on('emote', function (d) {
    if (!world || !d || emotesMuted) return;
    const p = world.byId.get(d.id);
    if (p) p.emote = { e: d.e, until: Date.now() + EMOTE_MS };
  });

  // Results-screen reactions float up over the podium.
  const REACTION_EMOJIS = ['😂', '🔥', '🎉', '😱', '😭', '😡'];
  const REACTION_MAX = 30;
  const reactionLayer = document.getElementById('reactionLayer');
  socket.on('host:reaction', function (d) {
    const emoji = d && REACTION_EMOJIS[d.index];
    if (!emoji || !reactionLayer || emotesMuted) return;
    while (reactionLayer.children.length >= REACTION_MAX) reactionLayer.removeChild(reactionLayer.firstChild);
    const el = document.createElement('div');
    el.className = 'reaction-emoji';
    el.textContent = emoji;
    el.style.left = (5 + Math.random() * 90) + '%';
    el.style.fontSize = (44 * (0.85 + Math.random() * 0.5)) + 'px';
    el.style.animationDuration = (3.0 + Math.random() * 1.2) + 's';
    el.addEventListener('animationend', function () { el.remove(); });
    reactionLayer.appendChild(el);
  });

  socket.on('player:dropped', function (d) {
    if (world && d) world.setConnected(d.id, false);
  });
  socket.on('player:rejoined', function (d) {
    if (world && d) world.setConnected(d.id, true);
  });

  let authedOnce = false;
  socket.on('connect', function () {
    socket.emit('host:auth', {}, function (res) {
      if (!res || !res.ok) return;
      superseded = false;
      if (supersededOverlay) supersededOverlay.hidden = true;
      emotesMuted = !!res.emotesMuted;
      if (emoteBtn) emoteBtn.textContent = emotesMuted ? '🔊 Unmute reactions' : '🔇 Mute reactions';
      // A dropped-and-restored socket must never restart a match this screen is
      // already simulating — just carry on, the heartbeat re-syncs the players.
      if (authedOnce && matchState !== 'idle') return;
      authedOnce = true;
      renderLobby(res.lobby);
      if (res.phase === 'PLAYING' && res.match) {
        startMatch(res.match, { red: res.match.redScore, blue: res.match.blueScore, clockMs: res.match.clockMs, sudden: res.match.sudden });
      } else if (res.phase === 'FINAL' && res.match) {
        roster = res.match.roster || [];
        redScore = res.match.redScore;
        blueScore = res.match.blueScore;
        endMatch(res.match.winner || (redScore === blueScore ? null : (redScore > blueScore ? 'red' : 'blue')));
      } else {
        show('lobby');
      }
    });
  });

  // Another host screen opened: only one may drive the physics, so stand down.
  socket.on('host:superseded', function () {
    superseded = true;
    stopLoop();
    stopFinalTicker();
    clearTimers();
    world = null;
    renderer = null;
    matchState = 'idle';
    if (supersededOverlay) supersededOverlay.hidden = false;
  });

  socket.on('m:start', function (d) {
    if (superseded) return;
    startMatch(d, null);
  });

  socket.on('state:lobby', function (l) {
    if (l && l.phase === 'LOBBY') renderLobby(l);
  });

  socket.on('state:reset', function () {
    stopLoop();
    stopFinalTicker();
    clearTimers();
    world = null;
    renderer = null;
    roster = [];
    matchState = 'idle';
    paused = false;
    redScore = blueScore = 0;
    lastLobbyHumanTotal = -1;
    goalBanner.hidden = true;
    timeUpBanner.hidden = true;
    hideOverlay(countOverlay, true);
    if (pauseOverlay) pauseOverlay.hidden = true;
    show('lobby');
  });

  window.addEventListener('resize', function () { if (renderer) renderer.resize(); });

  renderQR();
}());
