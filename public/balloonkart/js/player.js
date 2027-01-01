(function () {
  'use strict';
  const key = 'balloonkart.', playerId = localStorage.getItem(`${key}playerId`);
  function leave() { localStorage.removeItem(`${key}playerId`); location.replace('/balloonkart/join'); }
  if (!playerId) { leave(); return; }
  const $ = id => document.getElementById(id);
  const socket = io('/balloonkart', { transports: ['polling', 'websocket'] });
  const WEAPONS = ['disc', 'bomb', 'spikes'], tint = { disc: '#25e0ff', bomb: '#ff6a2a', spikes: '#ffd21f' };
  const row = new window.BalloonRow($('balloons'));
  const bar = $('reactionBar'), buttons = [...bar.querySelectorAll('.reaction-btn')];
  let state, player, present = true, muted, seated = false, kicked = false, pointer = null, origin = 0;
  let reactAt = 0, ticking, timer, lastSend = 0, roller, sent = '';
  const held = { d: 0, g: 0, b: 0 };

  function vibrate(value) { if (typeof navigator.vibrate === 'function') navigator.vibrate(value); }
  function show(name) { for (const v of ['lobby', 'controller', 'out', 'final', 'kicked']) $(`view-${v}`).hidden = v !== name; document.body.classList.toggle('driving', name === 'controller'); }
  function render() {
    if (!state || !seated || kicked) return;
    const { phase, balloons, count, place, winner } = state, playing = phase === 'COUNTDOWN' || phase === 'PLAYING', drive = playing && balloons > 0;
    show(phase === 'LOBBY' ? 'lobby' : phase === 'FINAL' ? 'final' : drive ? 'controller' : 'out');
    if (!drive || !present) release();
    $('driver').textContent = $('lobbyName').textContent = player.name;
    row.set(balloons, state.max); drawSlot();
    $('count').hidden = !(drive && present && phase === 'COUNTDOWN'); $('count').textContent = count || 'Get ready';
    if (phase === 'FINAL' && winner) {
      const won = winner.id === playerId, who = document.createElement('span'); who.className = 'pname'; who.style.color = winner.color; who.textContent = winner.name;
      $('finalEmoji').textContent = won ? '🏆' : '🏁'; $('finalTitle').replaceChildren(...(won ? ['You win!'] : [who, ' wins!']));
      const pops = `${state.pops} ${state.pops === 1 ? 'pop' : 'pops'}`;
      $('finalSub').textContent = won ? pops : `You came ${['1st', '2nd', '3rd', '4th'][place - 1] || 'last'} · ${pops}`;
    }
    $('hostAbsent').hidden = present;
    const react = (phase === 'LOBBY' || phase === 'FINAL') && present && !muted;
    bar.hidden = !react; document.body.classList.toggle('reactions-on', react);
    $('attribution').hidden = phase !== 'LOBBY';
  }
  function replay(node, name) { node.classList.remove(name); void node.offsetWidth; node.classList.add(name); }
  /** The item button is the item: spinning while it's being picked, glowing once it's ready. */
  function drawSlot() {
    const { item, rolling, active } = state, slot = $('item'), show = (type) => { for (const img of slot.children) img.classList.toggle('on', img.dataset.type === type); };
    clearInterval(roller); roller = null;
    slot.className = `slot ${rolling ? 'rolling' : item ? 'ready' : active ? 'active' : 'empty'}`;
    if (rolling) { let i = 0; show(WEAPONS[0]); roller = setInterval(() => show(WEAPONS[++i % WEAPONS.length]), 90); return; }
    if (item || active) slot.style.setProperty('--ic', tint[item || active]);
    show(item || active);
  }
  const canUse = () => seated && present && socket.connected && state && state.phase === 'PLAYING' && state.item && !state.rolling && state.balloons > 0;
  function update(next) {
    if (state && next.balloons < state.balloons && next.phase !== 'LOBBY') { vibrate(next.balloons ? [90, 40, 140] : [120, 60, 120, 60, 320]); replay($('ouch'), 'go'); }
    else if (state && next.pops > state.pops) vibrate([25, 30, 25]);
    else if (state && state.rolling && next.item && !next.rolling) vibrate(35);
    if (state && next.phase === 'COUNTDOWN' && next.count && next.count !== state.count) vibrate(12);
    state = next; render();
  }
  socket.on('connect', () => socket.timeout(5000).emit('player:reconnect', { playerId }, (err, result) => {
    if (err) { disconnected(); return; }
    if (!result?.ok) { leave(); return; }
    sent = ''; player = result.player; present = result.hostPresent; muted = result.muted; seated = true; $('reconnect').hidden = true;
    document.body.style.setProperty('--pc', player.color); update(result.state);
  }));
  function disconnected() {
    if (kicked) return;
    seated = false; bar.hidden = true; $('count').hidden = true; $('reconnect').hidden = false; release();
  }
  socket.on('disconnect', disconnected);
  socket.on('connect_error', disconnected);
  socket.on('match:phone', update);
  socket.on('state:hostPresence', p => { present = p.present; render(); });
  socket.on('state:reactionsMuted', p => { muted = p.muted; render(); });
  socket.on('state:reset', leave);
  socket.on('player:rejected', () => {
    release(); kicked = true; seated = false; localStorage.removeItem(`${key}playerId`);
    show('kicked'); bar.hidden = $('attribution').hidden = true; document.body.classList.remove('reactions-on');
  });
  $('rejoinBtn').addEventListener('click', leave);

  // ---------------- Driving ----------------
  const stick = $('stick'), knob = $('knob');
  function flush() {
    clearTimeout(timer); timer = null;
    const now = JSON.stringify(held);
    if (now === sent || !seated || !socket.connected) return;
    sent = now; lastSend = Date.now(); socket.emit('in', { ...held });
  }
  /** Pedals go out at once; steering at most every 30 ms. */
  function soon() { const wait = 30 - (Date.now() - lastSend); if (wait <= 0) flush(); else if (!timer) timer = setTimeout(flush, wait); }
  function centre() { pointer = null; knob.style.transform = ''; held.d = 0; }
  function release() { centre(); for (const p of pedals) p.lift(); flush(); }
  /** Measured from where the thumb landed, with a gentle middle: small drags are small corrections. */
  function lean(e) {
    const w = stick.clientWidth, k = Math.max(-1, Math.min(1, (e.clientX - origin) / (w * 0.42))), far = Math.max(0, (Math.abs(k) - 0.06) / 0.94);
    knob.style.transform = `translateX(${k * w * 0.27}px)`;
    held.d = Math.round(Math.sign(k) * Math.pow(far, 1.7) * 100) / 100;
  }
  stick.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (pointer !== null || !seated || !present) return;
    pointer = e.pointerId; origin = e.clientX;
    try { stick.setPointerCapture(pointer); } catch { /* the finger is already up */ }
    lean(e); soon();
  });
  stick.addEventListener('pointermove', e => { if (e.pointerId === pointer) { lean(e); soon(); } });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.addEventListener(event, e => { if (e.pointerId === pointer) { centre(); flush(); } });

  const pedals = [['gas', 'g'], ['brake', 'b']].map(([id, key]) => {
    const el = $(id); let finger = null;
    const lift = () => { finger = null; held[key] = 0; el.classList.remove('down'); };
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (!seated || !present) return;
      finger = e.pointerId; held[key] = 1; el.classList.add('down'); vibrate(10); flush();
      try { el.setPointerCapture(finger); } catch { /* the finger is already up */ }
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(event, e => { if (e.pointerId === finger) { lift(); flush(); } });
    return { lift };
  });
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  $('item').addEventListener('pointerdown', e => { e.preventDefault(); if (canUse()) { socket.emit('item', {}); vibrate(20); } });
  $('item').addEventListener('click', e => { if (e.detail === 0 && canUse()) socket.emit('item', {}); });

  // ---------------- Reactions ----------------
  function cool() {
    cancelAnimationFrame(ticking);
    const left = reactAt - Date.now(), on = left > 0;
    buttons.forEach(b => { b.disabled = on; }); $('reactionCooldown').hidden = !on;
    if (on) { $('reactionCooldown').textContent = `${Math.ceil(left / 1000)}s`; ticking = requestAnimationFrame(cool); }
  }
  bar.addEventListener('pointerdown', e => {
    const button = e.target.closest('.reaction-btn');
    if (!button || button.disabled || !seated || !socket.connected) return;
    e.preventDefault(); reactAt = Date.now() + 5000; cool();
    socket.emit('player:reaction', { index: Number(button.dataset.reaction) }, res => { if (res?.retryInMs) { reactAt = Date.now() + res.retryInMs; cool(); } });
  });
})();
