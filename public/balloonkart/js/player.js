(function () {
  'use strict';
  const key = 'balloonkart.', playerId = localStorage.getItem(`${key}playerId`);
  function leave() { localStorage.removeItem(`${key}playerId`); location.replace('/balloonkart/join'); }
  if (!playerId) { leave(); return; }
  const $ = id => document.getElementById(id);
  const socket = io('/balloonkart', { transports: ['polling', 'websocket'] });
  const WEAPONS = ['disc', 'bomb', 'shield', 'overdrive'], tint = { disc: '#25e0ff', bomb: '#ff6a2a', shield: '#3dffa0', overdrive: '#ffd21f' };
  const row = new window.BalloonRow($('balloons'));
  const buttons = [...$('reactions').querySelectorAll('button')];
  let state, player, present = true, muted, seated = false, pointer = null, origin = 0;
  let cooldown, timer, lastSend = 0, roller, sent = '';
  const held = { d: 0, g: 0, b: 0 };

  function vibrate(value) { if (typeof navigator.vibrate === 'function') navigator.vibrate(value); }
  function message(title, detail, name) {
    const output = $('title');
    output.textContent = title;
    if (name) {
      const el = document.createElement('span'); el.className = 'pname'; el.style.color = name.color; el.textContent = name.name;
      output.prepend(el);
    }
    $('detail').textContent = detail;
  }
  function render() {
    if (!state || !seated) return;
    const { phase, balloons, count, winner } = state;
    const drive = (phase === 'COUNTDOWN' || phase === 'PLAYING') && balloons > 0;
    $('info').hidden = drive; $('controller').hidden = !drive; document.body.classList.toggle('driving', drive);
    if (!drive || !present) release();
    $('driver').textContent = player.name;
    row.set(balloons, state.max); drawSlot();
    const cover = !present ? 'Waiting for the host…' : phase === 'COUNTDOWN' && drive ? (count || 'Get ready') : '';
    $('cover').hidden = !cover; $('cover').classList.toggle('see-through', !!present && phase === 'COUNTDOWN'); $('coverText').textContent = cover;
    const downtime = phase === 'LOBBY' || phase === 'FINAL';
    $('reactions').hidden = !downtime || !present || !!muted;
    $('attribution').hidden = phase !== 'LOBBY';
    if (phase === 'LOBBY') message("You're in!", 'Look at the shared screen. Waiting for the host…');
    else if (phase === 'FINAL' && winner) {
      if (winner.id === playerId) message('You win!', 'Look up for the results.');
      else message(' wins!', 'Look up for the results.', winner);
    } else if (!balloons) message("You're out!", 'Watch the surviving karts on the shared screen.');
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
    if (err) { $('cover').classList.remove('see-through'); $('coverText').textContent = 'Could not reconnect. Reload to try again.'; $('cover').hidden = false; return; }
    if (!result?.ok) { leave(); return; }
    sent = ''; player = result.player; present = result.hostPresent; muted = result.muted; seated = true;
    document.body.style.setProperty('--pc', player.color); update(result.state);
  }));
  function disconnected() {
    seated = false; $('reactions').hidden = true; $('cover').hidden = false;
    $('cover').classList.remove('see-through'); $('coverText').textContent = 'Reconnecting…'; release();
  }
  socket.on('disconnect', disconnected);
  socket.on('connect_error', disconnected);
  socket.on('match:phone', update);
  socket.on('state:hostPresence', p => { present = p.present; render(); });
  socket.on('state:reactionsMuted', p => { muted = p.muted; render(); });
  socket.on('state:reset', leave);
  socket.on('player:rejected', () => {
    release(); seated = false;
    $('cover').hidden = false; $('coverText').textContent = 'Removed from the lobby';
    setTimeout(leave, 1200);
  });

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

  function lockReactions(ms) {
    clearTimeout(cooldown);
    buttons.forEach(b => { b.disabled = true; });
    cooldown = setTimeout(() => buttons.forEach(b => { b.disabled = false; }), ms);
  }
  buttons.forEach(button => button.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (button.disabled || !seated || !socket.connected) return;
    lockReactions(5000);
    socket.emit('player:reaction', { index: Number(button.dataset.index) }, res => { if (res?.retryInMs) lockReactions(res.retryInMs); });
  }));
})();
