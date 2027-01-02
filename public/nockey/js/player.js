(function () {
  'use strict';

  const playerId = localStorage.getItem('nockey.playerId');
  const playerName = localStorage.getItem('nockey.playerName') || 'Player';
  if (!playerId) { window.location.replace('/nockey/join'); return; }

  const EMOTES = ['😂', '🔥', '👏', '😱', '😭', '😡'];
  const EMOTE_COOLDOWN_MS = 2000;
  const SEND_MIN_MS = 40;          // don't flood the relay
  const STICK_DEADZONE = 0.28;

  // ---------------- Kill all zoom / scroll / selection behaviour ----------------
  // A two-thumb controller (stick + hit) reads as a pinch to the browser, and
  // iOS Safari ignores maximum-scale/user-scalable — so lock it in JS too. The
  // page never scrolls, so every touch move is swallowed outright.
  (function lockZoom() {
    const stop = function (e) { e.preventDefault(); };
    document.addEventListener('gesturestart', stop, { passive: false });
    document.addEventListener('gesturechange', stop, { passive: false });
    document.addEventListener('gestureend', stop, { passive: false });
    document.addEventListener('touchmove', function (e) {
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    let lastTouchEnd = 0;
    document.addEventListener('touchend', function (e) {
      const now = Date.now();
      if (now - lastTouchEnd <= 350) e.preventDefault();
      lastTouchEnd = now;
    }, { passive: false });
    document.addEventListener('dblclick', stop, { passive: false });
    document.addEventListener('contextmenu', stop, { passive: false });
    document.addEventListener('selectstart', stop, { passive: false });
    document.addEventListener('dragstart', stop, { passive: false });
    // iOS still scrolls the document behind a fixed body on some versions.
    window.addEventListener('scroll', function () { window.scrollTo(0, 0); }, { passive: true });
  })();

  const socket = io('/nockey', { transports: ['polling', 'websocket'] });

  // ---------------- Element refs ----------------
  const body = document.body;
  const views = {
    lobby: document.getElementById('view-lobby'),
    controller: document.getElementById('view-controller'),
    final: document.getElementById('view-final'),
    kicked: document.getElementById('view-kicked'),
  };
  const lobbyName = document.getElementById('lobbyName');
  const lobbyTeam = document.getElementById('lobbyTeam');
  const hudName = document.getElementById('hudName');
  const hudRed = document.getElementById('hudRed');
  const hudBlue = document.getElementById('hudBlue');
  const hudClock = document.getElementById('hudClock');
  const emoteBar = document.getElementById('emoteBar');
  const stickLayer = document.getElementById('stickLayer');
  const stickBase = document.getElementById('stickBase');
  const stickKnob = document.getElementById('stickKnob');
  const stickHint = document.getElementById('stickHint');
  const kickBtn = document.getElementById('kickBtn');
  const kickRing = document.getElementById('kickRing');
  const ctrlOverlay = document.getElementById('ctrlOverlay');
  const coNote = document.getElementById('coNote');
  const coCount = document.getElementById('coCount');
  const finalEmoji = document.getElementById('finalEmoji');
  const finalTitle = document.getElementById('finalTitle');
  const finalSub = document.getElementById('finalSub');
  const kickRejoinBtn = document.getElementById('kickRejoinBtn');
  const hostAbsentOverlay = document.getElementById('hostAbsentOverlay');
  const reconnectOverlay = document.getElementById('reconnectOverlay');
  const pauseCover = document.getElementById('pauseCover');
  const playerAttribution = document.getElementById('playerAttribution');
  const gamepadBadge = document.getElementById('gamepadBadge');

  // ---------------- State ----------------
  let myTeam = 'red';
  // The controller accepts touches through the countdown and goal celebration:
  // the host freezes the world, so a pre-loaded stick only takes effect on the
  // whistle — but it takes effect instantly, with no lift-and-press first.
  let armed = false;
  let viewName = '', hostPresent = true, emotesMuted = false;
  let kicked = false;
  let paused = false;

  function showView(name) {
    if (kicked && name !== 'kicked') return;
    Object.keys(views).forEach(function (k) {
      if (views[k]) views[k].style.display = (k === name) ? '' : 'none';
    });
    armed = name === 'controller';
    if (!armed) { resetStick(); setKick(false); }
    body.classList.toggle('playing', name === 'controller');
    // Attribution only shows while waiting in the lobby, never in-game.
    if (playerAttribution) playerAttribution.style.display = (name === 'lobby') ? '' : 'none';
    viewName = name;
    updateReactionBar();
  }
  if (lobbyName) lobbyName.textContent = playerName;
  if (hudName) hudName.textContent = playerName;

  function setTeam(team) {
    myTeam = team === 'blue' ? 'blue' : 'red';
    body.classList.toggle('team-blue', myTeam === 'blue');
    body.classList.toggle('team-red', myTeam === 'red');
    if (lobbyTeam) {
      lobbyTeam.textContent = myTeam === 'blue' ? 'Team Blue' : 'Team Red';
      lobbyTeam.className = 'lc-team ' + (myTeam === 'blue' ? 'is-blue' : 'is-red');
    }
  }
  setTeam('red');

  function fmtClock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  // Overtime has no clock left to show, so the slot becomes a status badge.
  function setClock(ms, sudden) {
    if (!hudClock) return;
    hudClock.textContent = sudden ? 'SD' : fmtClock(ms);
    hudClock.classList.toggle('sudden', !!sudden);
    hudClock.classList.toggle('urgent', !sudden && ms <= 15000);
  }

  function vibrate(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
  }

  // ---------------- Host presence / pause ----------------
  function setHostPresent(present) { hostPresent = !!present; if (hostAbsentOverlay) hostAbsentOverlay.hidden = hostPresent; updateReactionBar(); }
  socket.on('state:hostPresence', function (p) { setHostPresent(!(p && p.present === false)); });
  function setPaused(on) {
    paused = !!on;
    if (pauseCover) pauseCover.hidden = !paused;
    if (paused) { resetStick(); setKick(false); }
  }

  // ---------------- Input ----------------
  // The stick is quantised to the eight compass directions and packed with the
  // kick flag into a single tiny message, sent only when something changes.
  let dirX = 0, dirY = 0, kicking = false;
  let touchKicking = false, gamepadKicking = false;
  let lastSentCode = -1, lastSentKick = -1, lastSendAt = 0;
  let sendTimer = null;

  function code() { return (dirX + 1) + (dirY + 1) * 3; }

  function flush() {
    if (sendTimer) { clearTimeout(sendTimer); sendTimer = null; }
    const c = code();
    const k = kicking ? 1 : 0;
    if (c === lastSentCode && k === lastSentKick) return;
    lastSentCode = c;
    lastSentKick = k;
    lastSendAt = Date.now();
    socket.emit('in', { d: c, k: k });
  }
  function queueSend() {
    if (!armed || paused) return;
    const since = Date.now() - lastSendAt;
    if (since >= SEND_MIN_MS) { flush(); return; }
    if (sendTimer) return;
    sendTimer = setTimeout(function () { sendTimer = null; flush(); }, SEND_MIN_MS - since);
  }

  // A kickoff wipes every input on the host, so the cached "already sent" state
  // is stale: push the stick's real position again or a held thumb does nothing.
  function resendInput() {
    lastSentCode = -1;
    lastSentKick = -1;
    queueSend();
  }

  function setDir(x, y) {
    if (x === dirX && y === dirY) return;
    dirX = x; dirY = y;
    queueSend();
  }
  function setKick(on, source) {
    if (source === 'gamepad') gamepadKicking = !!on;
    else touchKicking = !!on;
    const next = touchKicking || gamepadKicking;
    if (next === kicking) return;
    kicking = next;
    if (kickBtn) kickBtn.classList.toggle('held', kicking);
    if (kicking) { vibrate(12); startCharge(); } else stopCharge();
    // Shots fire on release, so press and release skip the send throttle — a
    // quick tap reaches the host as fast as the network allows.
    if (armed && !paused) flush();
  }

  // Mirrors the host's 1.5 s wind-up on the HIT button, with a buzz at full power.
  const CHARGE_MS = 1500;
  let chargeStart = 0, chargeRaf = null, chargeFull = false;
  function drawCharge() {
    chargeRaf = null;
    if (!kickRing) return;
    const f = Math.min(1, (Date.now() - chargeStart) / CHARGE_MS);
    const g = Math.round(176 - 80 * f);
    kickRing.style.background = 'conic-gradient(rgb(255,' + g + ',0) ' + (f * 360) + 'deg, rgba(255,255,255,0.14) 0deg)';
    if (f >= 1) {
      if (!chargeFull) { chargeFull = true; kickRing.classList.add('full'); vibrate(30); }
      return;
    }
    chargeRaf = requestAnimationFrame(drawCharge);
  }
  function startCharge() {
    chargeStart = Date.now();
    chargeFull = false;
    if (chargeRaf) cancelAnimationFrame(chargeRaf);
    drawCharge();
  }
  function stopCharge() {
    if (chargeRaf) { cancelAnimationFrame(chargeRaf); chargeRaf = null; }
    chargeFull = false;
    if (kickRing) { kickRing.classList.remove('full'); kickRing.style.background = ''; }
  }

  // ---- Floating thumbstick ----
  let stickId = null;
  let stickOX = 0, stickOY = 0;
  let stickRadius = 70;

  function measureStick() {
    if (!stickBase) return;
    const r = stickBase.getBoundingClientRect();
    if (r.width) stickRadius = r.width * 0.42;
  }
  window.addEventListener('resize', measureStick);
  window.addEventListener('orientationchange', measureStick);

  function moveKnob(px, py) {
    if (stickKnob) stickKnob.style.transform = 'translate(-50%, -50%) translate(' + px + 'px, ' + py + 'px)';
  }

  function updateStick(cx, cy) {
    let dx = cx - stickOX;
    let dy = cy - stickOY;
    const dist = Math.sqrt(dx * dx + dy * dy) || 0;
    let kx = dx, ky = dy;
    if (dist > stickRadius) { kx = (dx / dist) * stickRadius; ky = (dy / dist) * stickRadius; }
    moveKnob(kx, ky);
    if (dist < stickRadius * STICK_DEADZONE) { setDir(0, 0); return; }
    // Snap the heading to one of 8 directions (45° sectors).
    const ang = Math.atan2(dy, dx);
    const sector = Math.round(ang / (Math.PI / 4));
    const table = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
    const t = table[((sector % 8) + 8) % 8];
    setDir(t[0], t[1]);
  }

  function grabStick(e) {
    if (stickId !== null || !stickBase || !stickLayer) return;
    stickId = e.pointerId;
    measureStick();
    const zone = stickLayer.getBoundingClientRect();
    const half = stickBase.getBoundingClientRect().width / 2;
    const x = Math.min(Math.max(e.clientX, zone.left + half), zone.right - half);
    const y = Math.min(Math.max(e.clientY, zone.top + half), zone.bottom - half);
    stickBase.style.left = (x - zone.left - half) + 'px';
    stickBase.style.top = (y - zone.top - half) + 'px';
    stickOX = x; stickOY = y;
    stickBase.classList.add('active');
    if (stickHint) stickHint.classList.add('faded');
    updateStick(e.clientX, e.clientY);
  }
  function dragStick(e) {
    if (stickId === null || e.pointerId !== stickId) return;
    updateStick(e.clientX, e.clientY);
  }
  function resetStick(e) {
    if (e && (stickId === null || e.pointerId !== stickId)) return;
    stickId = null;
    if (stickBase) {
      stickBase.classList.remove('active');
      stickBase.style.left = '';
      stickBase.style.top = '';
    }
    moveKnob(0, 0);
    if (stickHint) stickHint.classList.remove('faded');
    setDir(0, 0);
  }

  if (stickLayer) {
    stickLayer.addEventListener('pointerdown', function (e) {
      if (paused || !armed) return;
      e.preventDefault();
      try { stickLayer.setPointerCapture(e.pointerId); } catch (_) {}
      grabStick(e);
    });
    stickLayer.addEventListener('pointermove', function (e) { e.preventDefault(); dragStick(e); });
    stickLayer.addEventListener('pointerup', function (e) { resetStick(e); });
    stickLayer.addEventListener('pointercancel', function (e) { resetStick(e); });
  }
  if (kickBtn) {
    kickBtn.addEventListener('pointerdown', function (e) {
      if (paused || !armed) return;
      e.preventDefault();
      try { kickBtn.setPointerCapture(e.pointerId); } catch (_) {}
      setKick(true);
    });
    kickBtn.addEventListener('pointerup', function (e) { e.preventDefault(); setKick(false); });
    kickBtn.addEventListener('pointercancel', function () { setKick(false); });
    kickBtn.addEventListener('lostpointercapture', function () { setKick(false); });
  }
  // A backgrounded phone must not leave a direction / kick stuck on.
  window.addEventListener('blur', function () { resetStick(); setKick(false); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') { resetStick(); setKick(false); }
  });

  // ---------------- Bluetooth / USB gamepad support ----------------
  const GP_DEADZONE = 0.35;
  let gpIndex = null;
  let gpSteering = false;

  function anyGamepad() {
    const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
    for (let i = 0; i < pads.length; i++) if (pads[i]) return true;
    return false;
  }
  function activeGamepad() {
    const pads = (navigator.getGamepads && navigator.getGamepads()) || [];
    if (gpIndex !== null && pads[gpIndex]) return pads[gpIndex];
    for (let i = 0; i < pads.length; i++) if (pads[i]) { gpIndex = i; return pads[i]; }
    return null;
  }
  function mapGamepad(gp) {
    const axes = gp.axes || [];
    const buttons = gp.buttons || [];
    const down = function (index) {
      const button = buttons[index];
      return !!(button && (button.pressed || button.value > 0.5));
    };
    let x = Math.abs(axes[0] || 0) >= GP_DEADZONE ? axes[0] : 0;
    let y = Math.abs(axes[1] || 0) >= GP_DEADZONE ? axes[1] : 0;
    if (down(14)) x = -1; else if (down(15)) x = 1;
    if (down(12)) y = -1; else if (down(13)) y = 1;
    if (x || y) {
      const sector = Math.round(Math.atan2(y, x) / (Math.PI / 4));
      const directions = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
      const direction = directions[((sector % 8) + 8) % 8];
      x = direction[0]; y = direction[1];
    }
    return {
      x: x,
      y: y,
      kick: down(0) || down(1) || down(2) || down(3) || down(4) || down(5) || down(6) || down(7),
    };
  }
  function releaseGamepadInput() {
    if (gpSteering && stickId === null) setDir(0, 0);
    gpSteering = false;
    moveKnob(0, 0);
    setKick(false, 'gamepad');
  }
  function setGamepadBadge(on) {
    if (gamepadBadge) gamepadBadge.hidden = !on;
    body.classList.toggle('has-gamepad', !!on);
  }
  function pollGamepad() {
    requestAnimationFrame(pollGamepad);
    const gp = activeGamepad();
    if (!gp) return;
    const mapped = mapGamepad(gp);
    const canControl = armed && !paused;
    setKick(canControl && mapped.kick, 'gamepad');
    if (stickId !== null) { gpSteering = false; return; }
    const pushing = canControl && (mapped.x !== 0 || mapped.y !== 0);
    if (pushing || gpSteering) {
      gpSteering = pushing;
      setDir(pushing ? mapped.x : 0, pushing ? mapped.y : 0);
      moveKnob(pushing ? mapped.x * stickRadius * 0.7 : 0, pushing ? mapped.y * stickRadius * 0.7 : 0);
    }
  }
  window.addEventListener('gamepadconnected', function (e) {
    gpIndex = e.gamepad.index;
    setGamepadBadge(true);
  });
  window.addEventListener('gamepaddisconnected', function (e) {
    if (gpIndex === e.gamepad.index) { gpIndex = null; releaseGamepadInput(); }
    setGamepadBadge(anyGamepad());
  });
  if (anyGamepad()) setGamepadBadge(true);
  pollGamepad();

  // ---------------- Reactions ----------------
  /** Muted by the host: the bar goes away instead of sitting there doing nothing. */
  function setEmotesMuted(muted) { emotesMuted = !!muted; emoteBar.hidden = emotesMuted; updateReactionBar(); }
  socket.on('state:emotesMuted', function (p) { setEmotesMuted(p && p.muted); });
  let lastEmoteAt = 0;
  EMOTES.forEach(function (e) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emote-btn';
    b.textContent = e;
    b.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      const now = Date.now();
      if (now - lastEmoteAt < EMOTE_COOLDOWN_MS) return;
      lastEmoteAt = now;
      socket.emit('emote', { e: e });
      b.classList.add('sent');
      vibrate(10);
      setTimeout(function () { b.classList.remove('sent'); }, EMOTE_COOLDOWN_MS);
    });
    emoteBar.appendChild(b);
  });

  // The results screen has the same six-emoji bar as the other games.
  const REACTION_COOLDOWN_MS = 5000;
  const reactionBar = document.getElementById('reactionBar');
  const reactionCooldown = document.getElementById('reactionCooldown');
  let reactionUntil = 0, cooldownRaf = null;
  function updateReactionBar() {
    const bar = document.getElementById('reactionBar');
    const on = viewName === 'final' && hostPresent && !emotesMuted;
    if (bar) bar.hidden = !on;
    body.classList.toggle('reactions-on', on);
  }
  function tickCooldown() {
    cancelAnimationFrame(cooldownRaf);
    const left = reactionUntil - Date.now();
    reactionBar.querySelectorAll('.reaction-btn').forEach(function (b) { b.disabled = left > 0; });
    reactionCooldown.hidden = left <= 0;
    if (left <= 0) return;
    reactionCooldown.textContent = Math.ceil(left / 1000) + 's';
    cooldownRaf = requestAnimationFrame(tickCooldown);
  }
  reactionBar.addEventListener('pointerdown', function (e) {
    const btn = e.target.closest('.reaction-btn');
    if (!btn || btn.disabled) return;
    e.preventDefault();
    reactionUntil = Date.now() + REACTION_COOLDOWN_MS;
    tickCooldown();
    vibrate(10);
    socket.emit('player:reaction', { index: Number(btn.dataset.reaction) }, function (res) {
      if (res && res.reason === 'cooldown' && res.retryInMs) { reactionUntil = Date.now() + res.retryInMs; tickCooldown(); }
    });
  });

  // ---------------- Match state ----------------
  function setLive(on) {
    const live = !!on;
    if (ctrlOverlay) ctrlOverlay.hidden = live;
    if (live && stickHint) stickHint.classList.remove('faded');
  }

  function applyMatch(m) {
    if (!m) return;
    if (hudRed) hudRed.textContent = m.redScore;
    if (hudBlue) hudBlue.textContent = m.blueScore;
    setClock(m.clockMs, !!m.sudden);
    setPaused(!!m.paused);
    setLive(!!m.live && !m.paused);
  }

  socket.on('m:start', function (d) {
    if (d && d.roster) {
      const mine = d.roster.filter(function (r) { return r.id === playerId; })[0];
      if (mine) setTeam(mine.team);
    }
    if (hudRed) hudRed.textContent = '0';
    if (hudBlue) hudBlue.textContent = '0';
    setClock((d && d.timeLimitSec ? d.timeLimitSec : 180) * 1000, false);
    setPaused(false);
    if (coNote) { coNote.textContent = ''; coNote.hidden = true; }
    if (coCount) coCount.textContent = '';
    setLive(false);
    showView('controller');
    vibrate(30);
  });

  socket.on('m:countdown', function (d) {
    setLive(false);
    resendInput();
    if (ctrlOverlay) ctrlOverlay.hidden = false;
    if (coCount) coCount.textContent = (d && d.n > 0) ? String(d.n) : 'GO!';
    if (coNote) {
      coNote.textContent = (d && d.note) || '';
      coNote.hidden = !(d && d.note);
    }
  });
  socket.on('m:play', function () { setLive(true); resendInput(); vibrate(20); });
  socket.on('m:clock', function (d) {
    if (!d) return;
    setClock(d.ms, !!d.sudden);
    // The clock is also the match heartbeat — trust it over any event we may
    // have missed while the phone was asleep or the signal dropped.
    if (typeof d.red === 'number' && hudRed) hudRed.textContent = d.red;
    if (typeof d.blue === 'number' && hudBlue) hudBlue.textContent = d.blue;
    if (typeof d.paused === 'boolean') setPaused(d.paused);
    if (typeof d.live === 'boolean') setLive(d.live && !paused);
  });
  socket.on('m:goal', function (d) {
    if (!d) return;
    setLive(false);
    if (hudRed) hudRed.textContent = d.red;
    if (hudBlue) hudBlue.textContent = d.blue;
    if (coNote) { coNote.textContent = d.team === myTeam ? 'GOAL! 🎉' : 'They scored'; coNote.hidden = false; }
    if (coCount) coCount.textContent = d.red + ' – ' + d.blue;
    if (ctrlOverlay) ctrlOverlay.hidden = false;
    vibrate(d.team === myTeam ? [30, 60, 30] : 60);
  });
  socket.on('m:timeup', function () {
    setLive(false);
    resetStick();
    setKick(false);
    // The wide 74px count slot would overflow on a narrow phone, so the words
    // go in the small note line instead.
    if (coNote) { coNote.textContent = "Time's up!"; coNote.hidden = false; }
    if (coCount) coCount.textContent = '';
    if (ctrlOverlay) ctrlOverlay.hidden = false;
    vibrate(60);
  });
  socket.on('m:sudden', function () {
    setLive(false);
    resetStick();
    setKick(false);
    setClock(0, true);
    if (coNote) { coNote.textContent = 'SUDDEN DEATH'; coNote.hidden = false; }
    if (coCount) coCount.textContent = '';
    if (ctrlOverlay) ctrlOverlay.hidden = false;
    vibrate([40, 60, 40, 60, 40]);
  });
  socket.on('m:pause', function () { setPaused(true); });
  socket.on('m:resume', function (d) { setPaused(false); setLive(!!(d && d.live)); });
  socket.on('m:end', function (d) {
    setLive(false);
    setPaused(false);
    const drew = d && !d.winner;
    const won = d && d.winner === myTeam;
    if (finalEmoji) finalEmoji.textContent = drew ? '🤝' : (won ? '🏆' : '😤');
    if (finalTitle) finalTitle.textContent = drew ? "It's a draw!" : (won ? 'Your team wins!' : 'Your team lost');
    if (finalSub) finalSub.textContent = d ? (d.red + ' – ' + d.blue) : '';
    showView('final');
    vibrate(won ? [40, 80, 40] : 120);
  });

  socket.on('state:lobby', function (l) {
    if (!l || l.phase !== 'LOBBY') return;
    const all = l.teams.red.concat(l.teams.blue);
    const mineRed = l.teams.red.some(function (p) { return p.id === playerId; });
    const mine = all.filter(function (p) { return p.id === playerId; })[0];
    if (!mine) return;
    setTeam(mineRed ? 'red' : 'blue');
    showView('lobby');
  });

  socket.on('state:reset', function () {
    setLive(false);
    setPaused(false);
    localStorage.removeItem('nockey.playerId');
    localStorage.setItem('nockey.rejoinName', playerName);
    window.location.replace('/nockey/join');
  });

  socket.on('player:rejected', function () {
    kicked = true;
    setLive(false);
    localStorage.removeItem('nockey.playerId');
    showView('kicked');
  });

  kickRejoinBtn && kickRejoinBtn.addEventListener('click', function () {
    localStorage.setItem('nockey.rejoinName', playerName);
    window.location.replace('/nockey/join');
  });

  // ---------------- Boot / reconnect ----------------
  // A dropped phone is never a forfeit: if the server can't place us we keep
  // retrying behind a "Reconnecting" cover instead of throwing the player back
  // to the join page, which would lock them out for the rest of the match.
  let reconnectTries = 0;
  function setReconnecting(on) { if (reconnectOverlay) reconnectOverlay.hidden = !on; }

  function backToJoin() {
    localStorage.setItem('nockey.rejoinName', playerName);
    localStorage.removeItem('nockey.playerId');
    window.location.replace('/nockey/join');
  }

  function attemptReconnect() {
    socket.emit('player:reconnect', { playerId: playerId }, function (res) {
      if (!res || !res.ok) {
        reconnectTries++;
        // Only give up once the server is clearly in a fresh lobby (restarted or
        // reset) — then rejoining is possible and is the right thing to do.
        if (res && res.reason === 'unknown-player' && reconnectTries >= 3) return backToJoin();
        setReconnecting(true);
        setTimeout(function () { if (socket.connected) attemptReconnect(); }, 1500);
        return;
      }
      setEmotesMuted(res.emotesMuted);
      reconnectTries = 0;
      setReconnecting(false);
      kicked = false;
      setHostPresent(res.hostPresent !== false);
      setTeam(res.player && res.player.team);
      // A fresh socket has no input state on the host — force the next send.
      lastSentCode = -1; lastSentKick = -1;
      if (res.phase === 'PLAYING' && res.match) {
        showView('controller');
        // Clear any stale countdown text; the heartbeat repaints within 250ms.
        if (coNote) { coNote.textContent = 'Get ready…'; coNote.hidden = false; }
        if (coCount) coCount.textContent = '';
        applyMatch(res.match);
      } else if (res.phase === 'FINAL' && res.match) {
        const drew = !res.match.winner;
        const won = res.match.winner === (res.player && res.player.team);
        if (finalEmoji) finalEmoji.textContent = drew ? '🤝' : (won ? '🏆' : '😤');
        if (finalTitle) finalTitle.textContent = drew ? "It's a draw!" : (won ? 'Your team wins!' : 'Your team lost');
        if (finalSub) finalSub.textContent = res.match.redScore + ' – ' + res.match.blueScore;
        showView('final');
      } else {
        showView('lobby');
      }
    });
  }

  socket.on('connect', function () { attemptReconnect(); });
  socket.on('disconnect', function () { setReconnecting(true); resetStick(); setKick(false); });

  showView('lobby');
  measureStick();
  // Resume countdown from the host: the pause cover shows the 3-2-1.
  (function () {
    const cover = document.getElementById('pauseCover');
    if (!cover) return;
    const title = cover.querySelector('.pc-title, .pc-note');
    const sub = cover.querySelector('.pc-sub');
    const titleText = title ? title.textContent : '';
    const subText = sub ? sub.textContent : '';
    function reset() {
      cover.classList.remove('resuming');
      if (title) title.textContent = titleText;
      if (sub) sub.textContent = subText;
    }
    socket.on('m:resumeCount', function (d) {
      const n = d && Number(d.n);
      if (!(n > 0)) { reset(); return; }
      cover.classList.add('resuming');
      if (title) { title.textContent = n; title.style.animation = 'none'; void title.offsetWidth; title.style.animation = ''; }
      if (sub) sub.textContent = 'Get ready…';
    });
    socket.on('m:resume', reset);
    socket.on('m:pause', reset);
  })();
})();
