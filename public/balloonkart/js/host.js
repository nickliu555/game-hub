(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const socket = io('/balloonkart', { transports: ['polling', 'websocket'] });
  const render3d = window.BalloonKart3D;
  const stage = window.Stage3D;
  const reactions = ['😂', '🔥', '🎉', '😱', '😭', '😡'];
  const sound = window.BalloonSound, WEAPONS = ['disc', 'bomb', 'shield', 'overdrive'];
  const tint = { disc: '#25e0ff', bomb: '#ff6a2a', shield: '#3dffa0', overdrive: '#ffd21f' };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer, view = 'lobby', total, muted = false, snapshot, ready = false, frame = 0, last = 0;
  let shownCount = 0, shownPhase, shownSeconds, finalTimer, epoch = 0, wakeLock, cues = [];
  const panes = new Map(), chips = new Map();
  function make(tag, cls, text) {
    const node = document.createElement(tag); node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function show(next) {
    if (next === view) return;
    if (window.screenChange) window.screenChange(view, next, ['lobby', 'final']);
    if (view !== 'match' && next !== 'final') sound.fresh();
    $(`view-${view}`).classList.remove('active'); $(`view-${next}`).classList.add('active');
    view = next;
  }
  function fallback() {
    const canvas = $('stage').cloneNode(false);
    $('stage').replaceWith(canvas);
    renderer = new render3d.FlatRenderer(canvas);
    if (snapshot && view === 'match') renderer.start(snapshot);
  }
  if ('WebGLRenderingContext' in window) {
    try { renderer = new render3d.Renderer($('stage')); }
    catch (error) { console.warn('Balloon Kart is using its 2D view:', error.message); fallback(); }
  } else fallback();
  $('stage').addEventListener('webglcontextlost', fallback, { once: true });

  async function acquireWakeLock() {
    if (!('wakeLock' in navigator) || wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (e) { wakeLock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) acquireWakeLock(); });
  document.addEventListener('click', acquireWakeLock, { once: true });
  acquireWakeLock();

  document.addEventListener('pointerdown', sound.unlock, { once: true });
  document.addEventListener('keydown', sound.unlock, { once: true });

  function request(event, data = {}, done) {
    socket.timeout(4000).emit(event, data, (error, res) => {
      if (error || !res || !res.ok) return window.showToast(`Could not complete the action${res?.reason ? ` (${res.reason})` : ''}.`);
      if (done) done(res);
    });
  }
  $('fullscreenBtn').onclick = () => {
    const result = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
    if (result) result.catch(() => window.showToast('Fullscreen is unavailable.'));
  };
  document.addEventListener('fullscreenchange', () => { $('fullscreenBtn').textContent = document.fullscreenElement ? '⛶ Exit' : '⛶ Fullscreen'; });
  $('resetBtn').onclick = async () => {
    if (await window.showConfirm('Reset the game? All drivers will be removed.', 'Reset', { danger: true })) request('host:reset');
  };
  $('hubBtn').onclick = async (e) => {
    e.preventDefault();
    const origin = { clientX: e.clientX, clientY: e.clientY, currentTarget: $('hubBtn') };
    if (!await window.showConfirm('Go back to the hub? This resets the game.', 'Leave', { danger: true })) return;
    request('host:leave', {}, () => {
      if (window.Iris?.transitionTo) window.Iris.transitionTo('/', origin, window.Iris.HUB);
      else location.href = '/';
    });
  };
  $('muteReactionsBtn').onclick = () => request('host:setReactionsMuted', { muted: !muted });
  $('startBtn').onclick = () => { sound.unlock(); request('host:start'); };
  $('playAgainBtn').onclick = () => { sound.unlock(); request('host:rematch'); };
  $('backToLobbyBtn').onclick = () => request('host:reset');

  function setMuted(value) {
    muted = value;
    $('muteReactionsBtn').textContent = muted ? '🔕 Reactions: Off' : '🔔 Reactions: On';
  }
  async function renderQR() {
    const config = await fetch('/api/balloonkart/config');
    if (!config.ok) throw new Error('Join link unavailable');
    const { joinUrl } = await config.json();
    $('joinUrl').textContent = joinUrl.replace(/^https?:\/\//, '');
    const qr = await fetch(`/api/balloonkart/qr?url=${encodeURIComponent(joinUrl)}`);
    if (!qr.ok) throw new Error('QR code unavailable');
    $('qrSlot').innerHTML = await qr.text();
  }
  renderQR().catch(error => { $('qrSlot').textContent = error.message; window.showToast(error.message); });

  function choose(seg, value) { for (const b of $(seg).children) { const on = b.dataset.value === String(value); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } }
  $('balloonsSeg').onclick = e => { if (e.target.dataset.value) request('host:config', { balloons: Number(e.target.dataset.value) }); };
  $('cpuSeg').onclick = e => { if (e.target.dataset.value) request('host:config', { cpuLevel: e.target.dataset.value }); };
  $('addBotBtn').onclick = () => { sound.unlock(); request('host:addBot'); };
  function renderLobby(lobby) {
    if (stage && view !== 'final') stage.lobby('balloonkart', lobby);
    if (total !== undefined && lobby.total > total && view === 'lobby') sound.play.join();
    total = lobby.total;
    $('playerCount').textContent = total;
    $('startBtn').disabled = !lobby.canStart; $('addBotBtn').disabled = total >= lobby.capacity;
    choose('balloonsSeg', lobby.config.balloons); choose('cpuSeg', lobby.config.cpuLevel);
    $('configHint').textContent = lobby.canStart ? '' : lobby.players.some(p => !p.isBot) ? 'Add a CPU or another driver to start.' : 'Scan the code to join.';
    const rows = Array.from({ length: lobby.capacity }, (_, i) => {
      const p = lobby.players[i];
      if (!p) return make('div', 'slot-empty', 'Open spot');
      const row = make('div', `player-chip${p.connected ? '' : ' disconnected'}${p.isBot ? ' is-bot' : ''}`), dot = make('i', 'chip-dot');
      row.dataset.pid = p.id; row.style.setProperty('--pc', p.color); dot.style.background = p.color;
      const kick = make('button', 'chip-kick', '✕'); kick.type = 'button'; kick.setAttribute('aria-label', `Remove ${p.name}`);
      kick.onclick = e => { e.stopPropagation(); window.confirmRemove(p.name, () => request('host:kick', { playerId: p.id })); };
      row.append(dot, make('span', 'pname', p.name), kick);
      return row;
    });
    $('slotList').replaceChildren(...rows);
  }

  // ---------------- On top of the match ----------------
  function picture(type) { const img = make('img', ''); img.src = `/balloonkart/img/${type}.webp`; img.alt = ''; img.dataset.type = type; return img; }
  function place(node, rect) { ['left', 'top', 'width', 'height'].forEach((side, i) => { node.style[side] = `${rect[i] * 100}%`; }); $('panes').append(node); }
  function buildPanes(state) {
    const humans = state.karts.filter(k => !k.cpu), rects = render3d.layout(humans.length);
    $('panes').replaceChildren(); $('panes').className = humans.length === 1 ? 'solo' : ''; panes.clear(); chips.clear(); $('feed').replaceChildren(); $('bigCount').hidden = true;
    humans.forEach((k, i) => {
      const node = make('div', `pane${rects[i][0] > 0 ? ' right' : ''}`), slot = make('div', 'slot'), plate = make('div', 'plate'), row = make('div', 'bln-row'), shout = make('div', 'shout'), watching = make('div', 'watching');
      node.dataset.pid = k.id; node.style.setProperty('--pc', k.color); watching.hidden = true;
      slot.append(...WEAPONS.map(picture)); plate.append(row, make('b', 'who', k.name));
      node.append(make('div', 'rush'), make('div', 'hurt'), slot, plate, shout, watching);
      panes.set(k.id, { node, slot, shout, watching, balloons: new window.BalloonRow(row), shown: null }); place(node, rects[i]);
    });
    if (humans.length === 3) place(make('div', 'pane spare'), rects[3]);
    $('map').className = ['solo', 'duo', 'trio', 'quad'][humans.length - 1]; $('map').hidden = !!renderer.flat;
    const clock = make('output', ''), half = Math.ceil(state.karts.length / 2), bar = state.karts.map(k => {
      const chip = make('span', 'chip'), count = make('b', ''), icon = make('span', 'bln-row'); chip.style.setProperty('--pc', k.color); new window.BalloonRow(icon).set(1, 1);
      chip.append(icon, count); chips.set(k.id, { chip, count, n: null }); return chip;
    });
    clock.id = 'clock'; $('scorebar').replaceChildren(...bar.slice(0, half), clock, ...bar.slice(half));
  }
  function setSlot(p, k) {
    const active = k.over ? 'overdrive' : k.shield ? 'shield' : null, state = k.rolling ? 'rolling' : k.item ? 'ready' : active ? 'active' : '';
    const type = k.rolling ? WEAPONS[Math.floor(performance.now() / 85) % WEAPONS.length] : k.item || active, key = state + type;
    if (p.shown === key) return;
    p.shown = key; p.slot.className = `slot ${state}`; if (type) p.slot.style.setProperty('--ic', tint[type]);
    for (const img of p.slot.children) img.classList.toggle('on', img.dataset.type === type);
  }
  function renderHUD(state) {
    for (const k of state.karts) {
      const c = chips.get(k.id), p = panes.get(k.id);
      if (c && c.n !== k.balloons) { if (c.n !== null) { c.chip.classList.remove('bump'); void c.chip.offsetWidth; c.chip.classList.add('bump'); } c.n = k.balloons; c.count.textContent = k.balloons; c.chip.classList.toggle('dead', !k.balloons); }
      if (!p) continue;
      p.balloons.set(k.balloons, state.max); setSlot(p, k); p.node.classList.toggle('over', k.over); p.node.classList.toggle('out', !k.balloons);
      const seen = renderer.views?.find(v => v.id === k.id)?.watch, other = !k.balloons && seen !== k.id && state.karts.find(q => q.id === seen);
      p.watching.hidden = !other; if (other && p.watching.dataset.id !== seen) { const who = make('span', 'pname', other.name); who.style.color = other.color; p.watching.dataset.id = seen; p.watching.replaceChildren('👁 ', who); }
    }
    const clock = $('clock'), s = state.phase === 'COUNTDOWN' ? 180 : state.seconds, playing = state.phase === 'PLAYING';
    if (s !== shownSeconds) {
      shownSeconds = s; clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; clock.classList.toggle('hurry', playing && s <= 10);
      if (playing && s <= 10 && s > 0) sound.play.count(); else if (playing && s === 30) sound.play.hurry();
    }
    const count = ready ? state.count : 0;
    if (count && count !== shownCount) { big(count); sound.play.count(); }
    if (playing && shownPhase === 'COUNTDOWN') { big('GO!', true); sound.play.go(); }
    shownCount = count; shownPhase = state.phase;
  }
  function big(text, small) { const n = $('bigCount'); n.textContent = text; n.hidden = false; n.className = small ? 'small' : ''; void n.offsetWidth; n.classList.add('beat'); }
  $('bigCount').onanimationend = () => { $('bigCount').hidden = true; };
  function shout(id, word, color, name) {
    const p = panes.get(id); if (!p) return;
    p.shout.style.setProperty('--sc', color); p.shout.replaceChildren(make('b', '', word));
    if (name) { const who = make('span', 'pname', name.name); who.style.setProperty('--nc', name.color); p.shout.append(who); }
    p.shout.classList.remove('go'); void p.shout.offsetWidth; p.shout.classList.add('go');
  }
  function feed(by, how, victim, out) {
    const line = make('div', ''), name = k => { const n = make('span', 'pname', k.name); n.style.setProperty('--pc', k.color); return n; };
    line.append(...(by ? [name(by)] : []), picture(how), name(victim), ...(out ? ['💥'] : [])); line.onanimationend = () => line.remove();
    $('feed').append(line); while ($('feed').children.length > 3) $('feed').firstChild.remove();
  }
  function happen(e) {
    renderer.cue(e);
    const { play } = sound, of = id => snapshot.karts.find(k => k.id === id), human = panes.has(e.id);
    if (e.type === 'pop') {
      const victim = of(e.id), by = of(e.by), pane = panes.get(e.id);
      play.pop(); if (e.out) play.out(); feed(by, e.how, victim, e.out);
      if (pane) { pane.node.classList.remove('hit'); void pane.node.offsetWidth; pane.node.classList.add('hit'); shout(e.id, e.out ? 'OUT!' : 'HIT!', '#ff4058', by); }
      if (by) shout(e.by, e.out ? 'KO!' : 'POP!', victim.color, victim);
    } else if (e.type === 'use') { if (play[e.item]) play[e.item](); }
    else if (e.type === 'pickup' || e.type === 'ready') { if (human) play[e.type](); }
    else if (e.type === 'bump') { if (human) play.bump(e.power); }
    else if (e.type === 'boom' || e.type === 'block' || e.type === 'ricochet') play[e.type]();
  }
  function draw(now) {
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60, map = $('map');
    last = now;
    const t = renderer.line.time(performance.now()), due = cues.filter(c => c.t <= t);
    if (due.length) {
      cues = cues.filter(c => c.t > t);
      if (due.some(c => c.t < t - 1500)) renderer.settle(snapshot); else due.forEach(c => c.list.forEach(happen));
    }
    renderer.render(dt, performance.now()); renderHUD(snapshot);
    sound.engines(snapshot.phase === 'FINAL' ? null : snapshot.karts.filter(k => !k.cpu));
    if (!map.hidden && map.offsetWidth) {
      const ratio = Math.min(2, window.devicePixelRatio || 1), w = Math.round(map.offsetWidth * ratio), ctx = map.getContext('2d');
      if (map.width !== w) map.width = map.height = w;
      ctx.clearRect(0, 0, w, w); render3d.map(ctx, snapshot, w, w, w / 190);
    }
    frame = requestAnimationFrame(draw);
  }
  function stop() {
    epoch++; cancelAnimationFrame(frame); clearTimeout(finalTimer);
    snapshot = null; frame = 0; last = 0; shownCount = 0; shownPhase = shownSeconds = undefined; finalTimer = null; cues = []; sound.engines(null);
  }
  function renderFinal(state, reconnect) {
    const ranked = state.karts.slice().sort((a, b) => a.place - b.place), winner = ranked[0];
    stop();
    $('finalTitle').textContent = `${winner.name} wins!`;
    $('finalList').replaceChildren(...ranked.map(k => {
      const row = make('li', ''); row.style.setProperty('--pc', k.color);
      row.append(make('span', '', String(k.place)), make('b', 'pname', k.name), make('span', '', `${k.balloons} 🎈 · ${k.pops} pops`));
      return row;
    }));
    const cheer = reconnect ? undefined : () => {
      if (winner.cpu) sound.play.lose(); else sound.play.win();
      if (!winner.cpu && !calm) window.Confetti?.burst([winner.color, '#ff2f92', '#1fd6ff', '#ffd21f', '#ffffff']);
    };
    if (stage) stage.final('balloonkart', {
      roster: ranked.map(k => ({ ...k, isBot: k.cpu })), places: ranked.map(k => [{ ...k, score: `${k.balloons} 🎈` }]), now: reconnect, cheer,
      heading: 'Battle results',
      rows: ranked.map(k => ({ rank: k.place, name: k.name, color: k.color, score: `${k.balloons} 🎈`, note: `${k.pops} ${k.pops === 1 ? 'pop' : 'pops'}` })),
    });
    else if (cheer) cheer();
    show('final');
  }
  function update(state, reconnect = false) {
    if (state.phase === 'LOBBY') { stop(); show('lobby'); return; }
    if (state.phase === 'FINAL') {
      if (reconnect || view !== 'match') return renderFinal(state, reconnect);
      snapshot = state; renderer.push(state);
      if (!finalTimer) finalTimer = setTimeout(() => renderFinal(state, false), 2600);
      return;
    }
    snapshot = state;
    if (view !== 'match' || !frame) {
      cancelAnimationFrame(frame); ready = false; cues = []; buildPanes(state); renderer.start(state); show('match');
      const ticket = ++epoch;
      const landed = () => { if (epoch === ticket && snapshot) ready = true; };
      if (stage) stage.ready(landed); else landed();
      if (!reconnect) sound.play.start();
      frame = requestAnimationFrame(draw);
    } else renderer.push(state);
  }
  socket.on('connect', () => request('host:auth', {}, res => {
    setMuted(res.muted); renderLobby(res.lobby); update(res.state, true);
  }));
  socket.on('connect_error', () => window.showToast('Could not connect to Balloon Kart.'));
  socket.on('state:reset', () => { stop(); show('lobby'); });
  socket.on('state:lobby', renderLobby);
  socket.on('state:reactionsMuted', p => setMuted(p.muted));
  socket.on('match:state', state => update(state));
  socket.on('match:cues', batch => { if (view === 'match' && snapshot) cues.push(batch); });
  socket.on('host:reaction', ({ index }) => {
    if (!reactions[index] || view === 'match') return;
    const layer = $('reactionLayer'), node = make('div', 'reaction-emoji', reactions[index]);
    node.style.left = `${5 + Math.random() * 85}%`; node.onanimationend = () => node.remove(); layer.append(node);
  });
})();
