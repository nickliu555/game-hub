(function () {
  'use strict';
  // Bean Run — phone controller. A dumb input device: it sends the
  // stick's left/right lean and jump taps, and mirrors the host's match state.

  const PID = localStorage.getItem('endlessrun.playerId');
  if (!PID) { window.location.replace('/endlessrun/join'); return; }

  (function lockZoom() {
    const stop = function (e) { e.preventDefault(); };
    document.addEventListener('gesturestart', stop, { passive: false });
    document.addEventListener('gesturechange', stop, { passive: false });
    document.addEventListener('gestureend', stop, { passive: false });
    document.addEventListener('touchmove', function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false });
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
    window.addEventListener('scroll', function () { window.scrollTo(0, 0); }, { passive: true });
  })();

  const el = function (id) { return document.getElementById(id); };
  const stickZone = el('stickZone'), stickBase = el('stickBase'), stickKnob = el('stickKnob'), jumpBtn = el('jump');
  const cover = el('cover'), coverText = el('coverText');

  let phase = 'LOBBY';
  let roster = [];
  let out = false, paused = false, kicked = false;
  let hostPresent = true, reactionsMuted = false;

  // ---------------- Views ----------------
  function showView(name) {
    el('view-info').classList.toggle('active', name === 'info');
    el('view-play').classList.toggle('active', name === 'play');
    if (name !== 'play') releaseAll();
    updateChrome();
  }
  function info(emoji, title, sub, color) {
    el('infoEmoji').textContent = emoji;
    el('infoTitle').textContent = title;
    el('infoTitle').style.color = color || '';
    el('infoSub').textContent = sub || '';
    showView('info');
  }
  function setCover(text) { cover.hidden = !text; coverText.textContent = text || ''; }
  function updateChrome() {
    const open = !kicked && hostPresent && !reactionsMuted && (phase === 'LOBBY' || phase === 'FINAL');
    el('reactionBar').hidden = !open;
    document.body.classList.toggle('reactions-on', open);
    el('againBtn').hidden = !(phase === 'FINAL' && roster.length === 1 && hostPresent && !kicked);
    el('playerAttribution').hidden = phase !== 'LOBBY' || kicked;
  }
  function vibrate(p) { if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) {} } }

  function setRoster(list) {
    roster = list || [];
    const me = roster.find(function (r) { return r.id === PID; });
    if (me) document.body.style.setProperty('--pc', me.color);
  }
  function nameOf(id) { const r = roster.find(function (x) { return x.id === id; }); return r ? r.name : 'Player'; }
  function colorOf(id) { const r = roster.find(function (x) { return x.id === id; }); return r ? r.color : '#fff'; }
  function joinNames(ids) { return ids.map(nameOf).join(' & '); }
  function ordinal(n) { return n + (['th', 'st', 'nd', 'rd'][n] || 'th'); }

  function showLobby() { phase = 'LOBBY'; info('🌱', "You're in!", 'Waiting for the host…'); }
  function showOut(res) {
    out = true;
    info('💥', "You're out!", (roster.length > 1 ? ordinal(res.place) + ' · ' : '') + res.score);
  }
  function showResult(m) {
    const ids = m.winnerIds || [], won = ids.indexOf(PID) >= 0;
    phase = m.phase;
    if (roster.length === 1) {
      const score = m.results && m.results[PID] ? m.results[PID].score : 0;
      const b = el('againBtn'); b.disabled = true; setTimeout(function () { b.disabled = false; }, 600);
      return info(score >= m.best && score > 0 ? '🏆' : '🏁', String(score), 'Best ' + m.best);
    }
    if (won) vibrate([20, 50, 20, 50, 60]);
    info(won ? '🏆' : '🏁', won ? (ids.length > 1 ? 'You tied!' : 'You win!') : joinNames(ids) + (ids.length > 1 ? ' tie' : ' wins'), '', won ? '' : ids.length === 1 ? colorOf(ids[0]) : '#fff');
  }

  // ---------------- Networking ----------------
  const socket = io('/endlessrun', { transports: ['polling', 'websocket'] });

  function bailToJoin() {
    const n = localStorage.getItem('endlessrun.playerName');
    if (n) localStorage.setItem('endlessrun.rejoinName', n);
    localStorage.removeItem('endlessrun.playerId');
    localStorage.removeItem('endlessrun.playerName');
    window.location.replace('/endlessrun/join');
  }

  socket.on('connect', function () {
    socket.emit('player:reconnect', { playerId: PID }, function (res) {
      if (!res || !res.ok) return bailToJoin();
      el('netPill').hidden = true;
      reactionsMuted = !!res.reactionsMuted;
      hostPresent = res.hostPresent !== false;
      setRoster(res.lobby.players);
      const m = res.match;
      if (!m) return showLobby();
      phase = m.phase; paused = !!m.paused;
      if (phase === 'FINAL') return showResult(m);
      if (m.results[PID]) return showOut(m.results[PID]);
      out = false;
      setCover(paused ? '⏸' : phase === 'COUNTDOWN' ? '…' : '');
      showView('play');
      resend();
    });
  });
  socket.on('disconnect', function () { el('netPill').hidden = false; });
  socket.on('state:hostPresence', function (p) { hostPresent = !(p && p.present === false); updateChrome(); });
  socket.on('state:reactionsMuted', function (p) { reactionsMuted = !!(p && p.muted); updateChrome(); });
  socket.on('state:lobby', function (l) { if (l && l.players) setRoster(l.players); });
  socket.on('state:reset', bailToJoin);
  socket.on('player:rejected', function () {
    kicked = true;
    info('👋', 'Removed from the game', '');
    setTimeout(bailToJoin, 1400);
  });

  socket.on('m:start', function (m) { setRoster(m.roster); });
  socket.on('m:runStart', function () {
    phase = 'COUNTDOWN'; out = false; paused = false;
    setCover('…');
    showView('play');
  });
  socket.on('m:countdown', function (p) { if (!out) { setCover(String(p.n)); vibrate(10); } });
  socket.on('m:play', function () { phase = 'PLAYING'; paused = false; setCover(''); resend(); });
  socket.on('m:pause', function () { paused = true; setCover('⏸'); });
  socket.on('m:resumeCount', function (p) { setCover(p && p.n > 0 ? String(p.n) : '⏸'); });
  socket.on('m:resume', function () { paused = false; setCover(phase === 'COUNTDOWN' ? '…' : ''); resend(); });
  socket.on('m:eliminated', function (p) {
    if (!p || p.id !== PID) return;
    vibrate([60, 50, 90]);
    showOut(p);
  });
  socket.on('m:lifeLost', function () { vibrate([40, 40, 60]); });
  socket.on('m:end', showResult);

  // ---------------- Controls ----------------
  // The base jumps under the thumb wherever it lands on the left half. Only the
  // left/right lean is sent: running is automatic.
  const DEADZONE = 0.12, SEND_MS = 40;
  const fingers = new Map(); // every finger down in the stick zone
  let stickId = null, originX = 0, originY = 0, radius = 70;
  let dir = 0, sentDir = 0, lastSend = 0, sendTimer = null;

  function flush() {
    clearTimeout(sendTimer); sendTimer = null;
    sentDir = dir; lastSend = Date.now();
    socket.emit('in', { d: dir });
  }
  function resend() { flush(); }
  function setDir(d) {
    dir = Math.round(d * 100) / 100;
    if (dir === sentDir || sendTimer) return;
    // Letting go is sent at once; leaning is limited to about 25 updates a second.
    const wait = dir === 0 ? 0 : SEND_MS - (Date.now() - lastSend);
    if (wait <= 0) flush(); else sendTimer = setTimeout(function () { if (dir !== sentDir) flush(); else sendTimer = null; }, wait);
  }
  function moveStick(x, y) {
    let dx = x - originX, dy = y - originY;
    const len = Math.hypot(dx, dy);
    if (len > radius) { dx *= radius / len; dy *= radius / len; }
    stickKnob.style.transform = 'translate(-50%, -50%) translate(' + dx + 'px, ' + dy + 'px)';
    // Read sideways travel on its own, so a thumb that drifts up still steers fully.
    const lean = Math.max(-1, Math.min(1, (x - originX) / radius)), mag = Math.abs(lean);
    setDir(mag < DEADZONE ? 0 : Math.sign(lean) * (mag - DEADZONE) / (1 - DEADZONE));
  }
  function anchor(id, x, y) {
    stickId = id;
    const zone = stickZone.getBoundingClientRect(), half = stickBase.offsetWidth / 2;
    const bx = Math.min(Math.max(x, zone.left + half), zone.right - half), by = Math.min(Math.max(y, zone.top + half), zone.bottom - half);
    stickBase.style.position = 'absolute';
    stickBase.style.left = (bx - zone.left - half) + 'px'; stickBase.style.top = (by - zone.top - half) + 'px';
    stickBase.classList.add('active');
    originX = x; originY = y; radius = half * 0.62;
    moveStick(x, y);
  }
  function releaseStick() {
    stickId = null; fingers.clear();
    stickBase.classList.remove('active');
    stickBase.style.position = stickBase.style.left = stickBase.style.top = '';
    stickKnob.style.transform = '';
    clearTimeout(sendTimer); sendTimer = null;
    setDir(0);
  }
  function releaseAll() { releaseStick(); jumpBtn.classList.remove('on'); }

  stickZone.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    anchor(e.pointerId, e.clientX, e.clientY); // the newest finger steers
  });
  // Tracked on window: a thumb at full lean often leaves the zone.
  window.addEventListener('pointermove', function (e) {
    const f = fingers.get(e.pointerId); if (!f) return;
    f.x = e.clientX; f.y = e.clientY;
    if (e.pointerId === stickId) moveStick(f.x, f.y);
  }, { passive: false });
  let jumpId = null;
  function lift(e) {
    if (e.pointerId === jumpId) { jumpId = null; jumpBtn.classList.remove('on'); }
    if (!fingers.delete(e.pointerId) || e.pointerId !== stickId) return;
    const next = fingers.entries().next();
    if (next.done) releaseStick(); else anchor(next.value[0], next.value[1].x, next.value[1].y);
  }
  window.addEventListener('pointerup', lift);
  window.addEventListener('pointercancel', lift);
  // Backstop: iOS can drop a pointerup under multi-touch.
  ['touchend', 'touchcancel'].forEach(function (ev) {
    window.addEventListener(ev, function (e) { if (e.touches && e.touches.length === 0) releaseAll(); });
  });
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', function () { if (document.hidden) releaseAll(); });

  jumpBtn.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    jumpId = e.pointerId;
    jumpBtn.classList.add('on');
    if (phase !== 'PLAYING' || paused || out) return;
    socket.emit('jump', {});
    vibrate(10);
  });

  // ---------------- Play again (solo) ----------------
  el('againBtn').addEventListener('pointerdown', function (e) {
    e.preventDefault();
    const b = el('againBtn');
    if (b.disabled) return;
    b.disabled = true;
    socket.emit('player:again', {});
    setTimeout(function () { b.disabled = false; }, 1500);
  });

  // ---------------- Reactions ----------------
  const btns = Array.prototype.slice.call(document.querySelectorAll('.reaction-btn'));
  const cd = el('reactionCooldown');
  let until = 0, cdTimer = null;
  function tickCooldown() {
    const left = until - Date.now();
    btns.forEach(function (b) { b.disabled = left > 0; });
    cd.hidden = left <= 0;
    cd.textContent = Math.ceil(left / 1000) + 's';
    if (left <= 0) { clearInterval(cdTimer); cdTimer = null; }
  }
  function cooldown(ms) { until = Date.now() + ms; if (!cdTimer) cdTimer = setInterval(tickCooldown, 200); tickCooldown(); }
  btns.forEach(function (b) {
    b.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (b.disabled) return;
      cooldown(5000);
      socket.emit('player:reaction', { index: Number(b.dataset.reaction) }, function (res) {
        if (res && !res.ok && res.retryInMs) cooldown(res.retryInMs);
      });
    });
  });

  showLobby();
})();
