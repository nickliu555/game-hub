(function () {
  'use strict';
  const key = 'balloonkart.';
  if (localStorage.getItem(`${key}playerId`)) { location.replace('/balloonkart/play'); return; }
  const $ = id => document.getElementById(id);
  const form = $('joinForm'), input = $('nameInput'), lock = $('joinLock'), error = $('joinError'), button = form.querySelector('button');
  const socket = io('/balloonkart', { transports: ['polling', 'websocket'] });
  let present = false, phase, total = 0, capacity = 4, pending = false;
  input.value = localStorage.getItem(`${key}playerName`) || '';
  function refresh() {
    const text = !socket.connected ? 'Connecting…' : !present ? 'Waiting for the host…' :
      phase !== 'LOBBY' ? 'Battle in progress. Wait for the next lobby.' :
        total >= capacity ? 'All four seats are taken.' : '';
    lock.hidden = !text;
    lock.firstElementChild.textContent = text;
    button.disabled = !!text || pending;
  }
  socket.on('connect', () => socket.timeout(4000).emit('query:status', {}, (err, status) => {
    if (err || !status) { lock.firstElementChild.textContent = 'Could not load the lobby. Reload to try again.'; return; }
    ({ hostPresent: present, phase, total, capacity } = status); refresh();
  }));
  socket.on('disconnect', refresh);
  socket.on('connect_error', () => { lock.firstElementChild.textContent = 'Connection lost. Trying again…'; });
  socket.on('state:hostPresence', p => { present = p.present; refresh(); });
  socket.on('state:lobby', lobby => { ({ phase, total, capacity } = lobby); refresh(); });
  socket.on('state:reset', () => { phase = 'LOBBY'; total = 0; refresh(); });
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (button.disabled) return;
    const name = input.value.trim();
    if (!name) { error.textContent = 'Enter a driver name.'; return; }
    pending = true; error.textContent = ''; refresh();
    const playerId = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
    socket.timeout(5000).emit('player:join', { playerId, name }, (err, result) => {
      if (err || !result?.ok) {
        const messages = { 'name-taken': 'That driver name is taken.', 'game-full': 'All four seats are taken.',
          'round-in-progress': 'The battle already started.', 'host-absent': 'The host has left.' };
        error.textContent = err ? 'The server did not respond. Try again.' : messages[result?.reason] || 'Could not join.';
        pending = false; refresh(); return;
      }
      localStorage.setItem(`${key}playerId`, playerId);
      localStorage.setItem(`${key}playerName`, result.player.name);
      location.replace('/balloonkart/play');
    });
  });
})();
