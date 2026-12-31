(function () {
  'use strict';
  const socket = io('/endlessrun', { transports: ['polling', 'websocket'] });
  const ER = window.EndlessRun;

  const FIXED_DT = 1 / 120;
  const COUNT_FROM = 3, COUNT_MS = 900;
  const DECIDED_MS = 1700;     // let the last wipeout play before the result
  const SLOWMO = 0.45;
  const REACTIONS = ['😂', '🔥', '🎉', '😱', '😭', '😡'];

  const $ = function (id) { return document.getElementById(id); };
  const views = { lobby: $('view-lobby'), match: $('view-match'), final: $('view-final') };
  let currentView = 'lobby';
  function show(name) {
    if (window.screenChange) window.screenChange(currentView, name, ['lobby', 'final']);
    currentView = name;
    Object.keys(views).forEach(function (k) { views[k].classList.toggle('active', k === name); });
  }
  function toast(msg) { if (window.showToast) window.showToast(msg); }
  function confirmThen(msg, okLabel, fn) {
    if (!window.showConfirm) { if (window.confirm(msg)) fn(); return; }
    window.showConfirm(msg, okLabel, { okLabel: okLabel, danger: true }).then(function (ok) { if (ok) fn(); });
  }

  let reduceMotion = false;
  try { reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}

  // ---------------- Wake lock ----------------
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
  let audioCtx = null, noise = null, rumble = null;
  function getAudioCtx() {
    if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) {} }
    return audioCtx;
  }
  function unlockAudio() { const c = getAudioCtx(); if (c && c.state === 'suspended') c.resume(); }
  document.addEventListener('pointerdown', unlockAudio, { once: true });

  function tone(f0, f1, dur, type, gain, delay) {
    const c = getAudioCtx(); if (!c || c.state !== 'running') return;
    const t = c.currentTime + (delay || 0), o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function thud(dur, freq, gain) {
    const c = getAudioCtx(); if (!c || c.state !== 'running') return;
    if (!noise) {
      noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
    s.buffer = noise; f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(60, t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(c.destination); s.start(t); s.stop(t + dur);
  }
  function arp(notes, step, type, gain) { notes.forEach(function (f, i) { tone(f, f, step * 2.2, type, gain, i * step); }); }
  const sfx = {
    join: function () { arp([880, 1175], 0.08, 'sine', 0.25); },
    lookUp: function () { arp([330, 440, 554, 659], 0.09, 'triangle', 0.16); },
    beep: function (n) { tone(560 - n * 60, 560 - n * 60, 0.12, 'square', 0.12); },
    go: function () { tone(880, 880, 0.3, 'square', 0.16); },
    jump: function () { tone(300, 560, 0.13, 'sine', 0.09); },
    airJump: function () { tone(440, 860, 0.15, 'sine', 0.09); },
    wall: function () { thud(0.12, 1800, 0.08); },
    kick: function () { tone(380, 760, 0.12, 'triangle', 0.12); },
    squelch: function () { tone(190, 70, 0.16, 'sine', 0.2); thud(0.1, 500, 0.12); },
    stumble: function () { thud(0.22, 900, 0.3); tone(240, 120, 0.2, 'triangle', 0.14); },
    die: function (cause) {
      if (cause === 'fall') tone(900, 110, 0.75, 'sine', 0.2);
      else { thud(0.4, 1400, 0.42); arp([392, 311, 233, 155], 0.1, 'triangle', 0.16); }
    },
    boost: function () { tone(260, 1040, 0.35, 'sawtooth', 0.1); thud(0.35, 3200, 0.12); },
    respawn: function () { tone(220, 520, 0.3, 'sine', 0.12); },
    pop: function () { tone(700, 1300, 0.09, 'sine', 0.14); },
    milestone: function () { arp([523, 784], 0.09, 'triangle', 0.14); },
    win: function () { arp([523, 659, 784, 1047, 1319, 1568], 0.11, 'triangle', 0.22); },
    sad: function () { arp([392, 370, 349, 262], 0.2, 'triangle', 0.18); },
  };
  /** The chaser's engine: a low growl that swells as it closes in. */
  function setRumble(level) {
    const c = getAudioCtx(); if (!c || c.state !== 'running') return;
    if (!rumble) {
      if (level <= 0) return;
      const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o.type = 'sawtooth'; o.frequency.value = 48; f.type = 'lowpass'; f.frequency.value = 190; g.gain.value = 0;
      o.connect(f); f.connect(g); g.connect(c.destination); o.start(); rumble = { o: o, g: g };
    }
    if (level <= 0) { rumble.o.stop(); rumble = null; return; }
    rumble.g.gain.setTargetAtTime(0.02 + level * level * 0.3, c.currentTime, 0.1);
    rumble.o.frequency.setTargetAtTime(44 + level * 26, c.currentTime, 0.1);
  }

  // ---------------- Topbar ----------------
  $('fullscreenBtn').addEventListener('click', function () {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(function () {});
    else document.exitFullscreen();
  });
  document.addEventListener('fullscreenchange', function () {
    $('fullscreenBtn').textContent = document.fullscreenElement ? '⛶ Exit' : '⛶ Fullscreen';
  });
  $('resetBtn').addEventListener('click', function () {
    confirmThen('Reset the game? All players will be removed.', 'Reset', function () { socket.emit('host:reset', {}); });
  });
  $('hubBtn').addEventListener('click', function (e) {
    e.preventDefault();
    const origin = { clientX: e.clientX, clientY: e.clientY, currentTarget: $('hubBtn') };
    confirmThen('Go back to the hub? This resets the game.', 'Leave', function () {
      let gone = false;
      const go = function () {
        if (gone) return; gone = true;
        if (window.Iris && typeof window.Iris.transitionTo === 'function') window.Iris.transitionTo('/', origin, window.Iris.HUB);
        else window.location.href = '/';
      };
      socket.emit('host:leave', {}, go);
      setTimeout(go, 600);
    });
  });
  let reactionsMuted = false;
  function setMuted(m) {
    reactionsMuted = !!m;
    $('muteReactionsBtn').textContent = reactionsMuted ? '🔕 Reactions: Off' : '🔔 Reactions: On';
  }
  $('muteReactionsBtn').addEventListener('click', function () { socket.emit('host:setReactionsMuted', { muted: !reactionsMuted }); });
  socket.on('state:reactionsMuted', function (p) { setMuted(p && p.muted); });
  socket.on('host:reaction', function (p) {
    const layer = $('reactionLayer'), emoji = p && REACTIONS[p.index];
    if (!emoji) return;
    while (layer.children.length >= 30) layer.removeChild(layer.firstChild);
    const e = document.createElement('div'); e.className = 'reaction-emoji'; e.textContent = emoji;
    e.style.left = (5 + Math.random() * 88) + '%'; e.style.fontSize = (42 + Math.random() * 22) + 'px';
    e.addEventListener('animationend', function () { e.remove(); });
    layer.appendChild(e);
  });

  // ---------------- Lobby ----------------
  let lastTotal = -1;
  function renderQR() {
    fetch('/api/endlessrun/config').then(function (r) { return r.json(); }).then(function (cfg) {
      $('joinUrl').textContent = cfg.joinUrl.replace(/^https?:\/\//, '');
      return fetch('/api/endlessrun/qr?url=' + encodeURIComponent(cfg.joinUrl));
    }).then(function (r) { return r.text(); }).then(function (svg) { $('qrSlot').innerHTML = svg; }).catch(function () {});
  }
  function make(cls, text, tag) { const e = document.createElement(tag || 'div'); e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function renderLobby(l) {
    if (lastTotal >= 0 && l.total > lastTotal) sfx.join();
    lastTotal = l.total;
    $('playerCount').textContent = l.total; $('playerCap').textContent = l.capacity;
    document.querySelectorAll('#mapSeg .seg-btn').forEach(function (b) { b.classList.toggle('on', b.dataset.map === l.map); });
    $('livesRange').value = l.lives; $('livesVal').textContent = l.lives;
    const list = $('slotList'); list.innerHTML = '';
    for (let i = 0; i < l.capacity; i++) {
      const p = l.players[i];
      if (!p) { list.appendChild(make('slot-empty', 'Open spot')); continue; }
      const row = make('player-chip' + (p.connected ? '' : ' disconnected')); row.style.setProperty('--pc', p.color);
      row.appendChild(make('chip-seat', String(i + 1), 'span'));
      row.appendChild(make('chip-name', p.name, 'span'));
      const kick = make('chip-kick', '✕', 'button'); kick.type = 'button'; kick.title = 'Remove player'; kick.dataset.pid = p.id;
      kick.addEventListener('click', function () { window.confirmRemove(p.name, function () { socket.emit('host:kick', { playerId: p.id }); }); });
      row.appendChild(kick); list.appendChild(row);
    }
    $('startBtn').disabled = !l.canStart || !renderer;
    $('configHint').textContent = l.canStart ? '' : 'Waiting for a player to join…';
    if (window.Stage3D) window.Stage3D.lobby('endlessrun', l);
  }
  $('mapSeg').addEventListener('click', function (e) {
    const b = e.target.closest('.seg-btn'); if (b) socket.emit('host:setMap', { map: b.dataset.map });
  });
  let livesTimer = null;
  $('livesRange').addEventListener('input', function () {
    const n = Number($('livesRange').value);
    $('livesVal').textContent = n;
    clearTimeout(livesTimer);
    livesTimer = setTimeout(function () { socket.emit('host:setLives', { lives: n }); }, 120);
  });
  function launch(ev) {
    return function () {
      unlockAudio();
      socket.emit(ev, {}, function (res) { if (res && res.ok) startMatch(res.match); else toast('Could not start.'); });
    };
  }
  $('startBtn').addEventListener('click', launch('host:start'));
  $('playAgainBtn').addEventListener('click', launch('host:rematch'));
  socket.on('host:again', launch('host:rematch')); // a solo player tapped it on their phone
  $('backToLobbyBtn').addEventListener('click', function () { socket.emit('host:reset', {}); });

  // ---------------- Match ----------------
  let renderer = null;
  try { renderer = new window.EndlessRunRender.Renderer($('stage')); renderer.reduceMotion = reduceMotion; }
  catch (e) { setTimeout(function () { toast('This browser can’t show 3D graphics.'); }, 500); }

  let world = null, roster = [], maxLives = 3, lastMap = null;
  let state = 'idle'; // idle | ready | countdown | play | decided
  let paused = false, resuming = 0;
  let phaseMs = 0;    // time spent in the current state; stops while paused
  let count = 0, winners = [], panes = {};
  let rafId = null, last = 0, acc = 0;

  function solo() { return roster.length === 1; }
  function player(id) { return roster.find(function (r) { return r.id === id; }); }
  function names(ids) { return ids.map(function (id) { return player(id).name; }).join(' & '); }
  function hearts(n) {
    const e = make('hearts');
    for (let i = 0; i < maxLives; i++) e.appendChild(make(i < n ? 'on' : '', '♥', 'i'));
    return e;
  }
  function row(p, extra) {
    const e = make('score-row'); e.style.setProperty('--pc', p.color);
    e.appendChild(make('', p.name, 'b')); e.appendChild(extra); return e;
  }
  function ordinal(n) { return n + (['th', 'st', 'nd', 'rd'][n] || 'th'); }

  function buildPanes() {
    const box = $('panes'); box.innerHTML = ''; panes = {};
    const place = function (el, r) { ['left', 'top', 'width', 'height'].forEach(function (k, i) { el.style[k] = r[i] * 100 + '%'; }); box.appendChild(el); };
    window.EndlessRunRender.layout(roster.length).forEach(function (rect, i) {
      const p = roster[i], el = make('pane'); el.style.setProperty('--pc', p.color);
      const name = make('pane-name'); name.appendChild(make('', p.name, 'b')); name.appendChild(hearts(maxLives));
      const dist = make('pane-dist', '0'), out = make('pane-out'); out.hidden = true;
      el.appendChild(name); el.appendChild(dist); el.appendChild(out);
      place(el, rect); panes[p.id] = { el: el, dist: dist, out: out, shown: 0, hearts: [name.lastChild] };
    });
    if (roster.length === 3) {
      const spare = make('pane spare'), list = make('score-list');
      roster.forEach(function (p) { const h = hearts(maxLives); list.appendChild(row(p, h)); panes[p.id].hearts.push(h); });
      spare.appendChild(list);
      place(spare, [0.5, 0.5, 0.5, 0.5]);
    }
  }
  function setHearts(id, n) {
    panes[id].hearts.forEach(function (h) {
      Array.prototype.forEach.call(h.children, function (c, i) {
        const on = i < n;
        if (!on && c.classList.contains('on')) c.classList.add('lost');
        c.classList.toggle('on', on);
      });
    });
  }
  function updatePanes() {
    let worst = 0;
    world.runners.forEach(function (r) {
      const p = panes[r.id], d = r.alive ? world.danger(r) : 0;
      const m = Math.floor(r.score);
      if (m !== p.shown) { p.shown = m; p.dist.textContent = m; }
      p.el.style.setProperty('--danger', Math.max(0, (d - 0.3) / 0.7).toFixed(2));
      p.el.classList.toggle('boost', r.boost > 0 && !paused);
      worst = Math.max(worst, d);
    });
    setRumble(state === 'play' ? Math.max(0.05, worst) : 0);
  }

  function setState(s) {
    state = s; phaseMs = 0;
    $('pauseBtn').hidden = !(s === 'countdown' || s === 'play');
  }

  /** Random never repeats the map you just played. */
  function chooseMap(map) {
    const pool = map === 'random' ? ER.MAPS.filter(function (x) { return x !== lastMap; }) : [map];
    lastMap = pool[Math.floor(Math.random() * pool.length)];
    return lastMap;
  }

  /** Once the game is fully on screen: right away, or when the flight in from the lobby is over. */
  function onScreen(fn) { if (window.Stage3D) window.Stage3D.ready(fn); else fn(); }

  function startMatch(m) {
    roster = m.roster; maxLives = m.lives; winners = [];
    show('match');
    last = performance.now();
    if (!rafId) rafId = requestAnimationFrame(loop);
    world = new ER.World((Math.random() * 0x7fffffff) | 0, roster, { lives: maxLives, map: chooseMap(m.map) });
    world.frozen = true;
    clearPause();
    buildPanes();
    renderer.setWorld(world, roster);
    socket.emit('host:runStart', {});
    sfx.lookUp();
    count = COUNT_FROM + 1;
    setState('ready');
    onScreen(function () { setState('countdown'); });
  }

  function showCount(text) {
    const el = $('bigCount'); el.hidden = !text; el.textContent = text || '';
    el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  }

  function tick(dt) {
    phaseMs += dt * 1000;
    if (state === 'countdown') {
      const n = COUNT_FROM - Math.floor(phaseMs / COUNT_MS);
      if (n === count) return;
      count = n;
      if (n > 0) { showCount(String(n)); sfx.beep(n); socket.emit('host:countdown', { n: n }); return; }
      showCount('');
      world.frozen = false; acc = 0;
      sfx.go(); setState('play'); socket.emit('host:play', {});
    } else if (state === 'play' || state === 'decided') {
      acc = Math.min(acc + dt * (state === 'decided' ? SLOWMO : 1), 0.1);
      while (acc >= FIXED_DT) { acc -= FIXED_DT; world.step(FIXED_DT).forEach(onEvent); }
      if (state === 'play') {
        const left = world.inGame();
        if (left.length <= (solo() ? 0 : 1)) {
          winners = (left.length ? left : world.runners.filter(function (r) { return r.place === 1; })).map(function (r) { return r.id; });
          setState('decided');
        }
      } else if (phaseMs >= DECIDED_MS) { endMatch(); return; }
      updatePanes();
    }
  }

  function onEvent(ev) {
    renderer.onEvent(ev);
    if (ev.type === 'die') {
      // Once the match is decided the survivor's result can't change.
      if (state !== 'play') return;
      sfx.die(ev.cause);
      const r = world.get(ev.id), out = panes[r.id].out, w = world;
      setHearts(r.id, r.lives);
      if (!r.out) { socket.emit('host:lifeLost', { id: r.id }); return; }
      socket.emit('host:eliminated', { id: r.id, score: r.score, place: r.place });
      out.appendChild(make('', 'OUT', 'b'));
      if (!solo()) out.appendChild(make('', ordinal(r.place), 'span'));
      setTimeout(function () { if (world === w) out.hidden = false; }, 900);
    } else if (sfx[ev.type]) sfx[ev.type]();
  }

  function endMatch() {
    const results = {};
    world.runners.forEach(function (r) { results[r.id] = { score: Math.floor(r.score), place: r.place || 1 }; });
    const champs = solo() ? [roster[0].id] : winners;
    stopMatch();
    socket.emit('host:matchEnd', { winnerIds: champs, results: results }, function (res) {
      const score = results[roster[0].id].score, best = (res && res.best) || score;
      renderFinal(champs, results, best, function () {
        if (solo() && score < best) return sfx.sad();
        sfx.win();
        if (window.Confetti && !reduceMotion) window.Confetti.burst([player(champs[0]).color, '#FF7043', '#FFD54A', '#7CF0D2', '#FFFFFF']);
      });
    });
  }
  function renderFinal(champs, results, best, cheer) {
    const of = function (id) { return results[id] || { score: 0, place: 9 }; };
    const score = of(roster[0].id).score;
    $('finalTitle').textContent = solo() ? score + (score === 1 ? ' point' : ' points') : names(champs) + (champs.length > 1 ? ' tie!' : ' wins!');
    $('finalTitle').style.setProperty('--wc', champs.length === 1 ? player(champs[0]).color : '#fff');
    $('finalSub').textContent = solo() ? (score >= best ? 'New best!' : 'Best ' + best) : '';
    const list = $('finalList'); list.innerHTML = '';
    if (!solo()) {
      roster.slice().sort(function (a, b) { return of(a.id).place - of(b.id).place; })
        .forEach(function (p) { list.appendChild(row(p, make('', String(of(p.id).score), 'span'))); });
    }
    if (window.Stage3D) {
      const places = window.Stage3D.ranked(roster.map(function (p) { return { id: p.id, name: p.name, value: -of(p.id).place, score: of(p.id).score, color: p.color }; }), champs);
      window.Stage3D.final('endlessrun', {
        roster: roster, places: places, now: !cheer, cheer: cheer, sub: $('finalSub').textContent,
        solo: solo() ? { id: roster[0].id, happy: score >= best } : null, heading: solo() ? 'Your run' : 'Final scores',
        rows: [].concat.apply([], places).map(function (q) { return { rank: solo() ? '' : -q.value, name: q.name, color: q.color, score: q.score }; }),
      });
    } else if (cheer) cheer();
    show('final');
  }

  function stopMatch() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    setRumble(0); clearPause(); showCount('');
    setState('idle');
  }

  function loop(now) {
    rafId = requestAnimationFrame(loop);
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (paused) { tickResume(dt); return; }
    tick(dt);
    if (rafId) renderer.render(dt, state === 'ready' ? 0 : state === 'countdown' ? phaseMs / (COUNT_FROM * COUNT_MS) : null);
  }

  // ---------------- Pause ----------------
  function clearPause() { paused = false; resuming = 0; $('pauseCover').hidden = true; $('pauseBtn').textContent = '⏸ Pause'; }
  function pause() {
    paused = true; resuming = 0;
    world.clearInputs(); setRumble(0);
    $('pauseText').textContent = '⏸'; $('pauseCover').hidden = false; $('pauseBtn').textContent = '▶ Resume';
    socket.emit('host:pause', {});
  }
  function resume() { clearPause(); socket.emit('host:resume', {}); }
  function announceResume() {
    const n = Math.ceil(resuming);
    $('pauseText').textContent = n; sfx.beep(n); socket.emit('host:resumeCount', { n: n });
  }
  function tickResume(dt) {
    if (!resuming) return;
    const before = Math.ceil(resuming);
    resuming = Math.max(0, resuming - dt / (COUNT_MS / 1000));
    if (resuming === 0) return resume();
    if (Math.ceil(resuming) !== before) announceResume();
  }
  $('pauseBtn').addEventListener('click', function () {
    if (!paused || resuming) return pause();
    if (state !== 'play') return resume();
    resuming = COUNT_FROM; $('pauseBtn').textContent = '⏸ Pause'; announceResume();
  });

  // ---------------- Relays ----------------
  function live() { return world && !paused && state === 'play'; }
  socket.on('in', function (p) { if (live()) world.setDir(p.id, p.d); });
  socket.on('jump', function (p) { if (live()) world.jump(p.id); });
  socket.on('player:dropped', function (p) { if (world) world.setDir(p.id, 0); });

  socket.on('connect', function () {
    socket.emit('host:auth', {}, function (res) {
      if (!res || !res.ok) return;
      setMuted(res.reactionsMuted);
      renderQR(); renderLobby(res.lobby);
      const m = res.match;
      if (!m) { if (state !== 'idle') stopMatch(); show('lobby'); }
      else if (m.phase === 'FINAL') {
        if (state !== 'idle') stopMatch();
        roster = m.roster; maxLives = m.lives;
        renderFinal(m.winnerIds, m.results, m.best);
      } else if (state === 'idle' && renderer) startMatch(m); // refreshed mid-match: restart the run
      if (window.Iris && typeof window.Iris.ready === 'function') window.Iris.ready();
    });
  });
  socket.on('state:lobby', function (l) { if (l && l.phase === 'LOBBY') renderLobby(l); });
  socket.on('state:reset', function () { lastTotal = -1; stopMatch(); world = null; show('lobby'); });

  if (window.ResizeObserver) new ResizeObserver(function () { if (renderer) renderer.resize(); }).observe($('stage'));
  else window.addEventListener('resize', function () { if (renderer) renderer.resize(); });

  // Read by the browser test.
  window.__endlessRun = { world: function () { return world; }, state: function () { return state; }, renderer: function () { return renderer; } };
})();
