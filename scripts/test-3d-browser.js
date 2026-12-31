'use strict';
/**
 * Every game's Host page: the 3D lobby comes up without errors with a player in it,
 * tapping that player's character asks before removing them, and without WebGL the plain page is
 * there instead. Starting a game slides the lobby away and leaves nothing of it behind, and games
 * played off the stage end on the shared podium. Also the hub's shelf of games. Runs its own server.
 *
 *   node scripts/test-3d-browser.js [gameId… | hub]
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');
const { io } = require('socket.io-client');
const games = require('../games');

const PORT = Number(process.env.TEST_PORT || 3127), BASE = 'http://localhost:' + PORT;
const only = process.argv.slice(2), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, label) => { console.log((ok ? '  \u2713 ' : '  \u2717 ') + label); if (!ok) failed++; };
const characters = (page) => page.evaluate(() => { const c = document.querySelector('.s3-over'); return document.body.classList.contains('s3-lobby') && c ? c._view3d.people.size : -1; });

async function game(browser, id) {
  console.log(id);
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } }), errors = [];
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (/3D (scene|lobby)/.test(m.text())) errors.push(m.text()); });
  await page.goto(BASE + '/' + id + '/host');
  await page.waitForFunction(() => document.body.classList.contains('s3-lobby'), null, { timeout: 15000 }).catch(() => {});
  const phone = io(BASE + '/' + id, { forceNew: true, transports: ['websocket'] });
  await new Promise((r) => phone.on('connect', r));
  const ask = (event, data) => new Promise((r) => phone.emit(event, data, r));
  const joined = id === 'empire' ? await ask('player:submit', { playerId: 'p1', name: 'Test Player', word: 'apple', skipCategoryCheck: true }) : await ask('player:join', { playerId: 'p1', name: 'Test Player' });
  check(joined && joined.ok, 'a phone can join');
  await page.waitForFunction(() => { const c = document.querySelector('.s3-over'); return c && c._view3d.people.size === 1; }, null, { timeout: 8000 }).catch(() => {});
  check(await characters(page) === 1, 'they stand in the 3D lobby');
  await sleep(1200);
  const popup = () => page.evaluate(() => { const m = document.querySelector('.gm-overlay.is-open .gm-msg'); return m && m.textContent; }), tapThem = () => page.click('.s3-tag:has-text("Test Player")').catch(() => {});
  await tapThem(); await sleep(200);
  check(await popup() === 'Remove Test Player from the game?', 'tapping their character asks first');
  await page.click('[data-act="cancel"]', { timeout: 2500 }).catch(() => {}); await sleep(400);
  check(await characters(page) === 1, 'and Cancel keeps them');
  await tapThem(); await page.click('[data-act="ok"]', { timeout: 2500 }).catch(() => {});
  await page.waitForFunction(() => document.querySelector('.s3-over')._view3d.people.size === 0, null, { timeout: 6000 }).catch(() => {});
  check(await characters(page) === 0, 'Remove takes them out');
  check(!errors.length, 'no errors' + (errors.length ? ': ' + errors[0] : ''));
  phone.close(); await page.close();

  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } }), plain = await context.newPage(), broken = [];
  await context.addInitScript(() => { delete window.WebGLRenderingContext; });
  plain.on('pageerror', (e) => broken.push(String(e)));
  await plain.goto(BASE + '/' + id + '/host'); await sleep(900);
  const flat = await plain.evaluate(() => { const l = document.querySelector('#view-lobby, #viewHostSubmission'); return !document.body.classList.contains('s3') && l.getBoundingClientRect().height > 200; });
  check(flat && !broken.length, 'without WebGL the plain page works' + (broken.length ? ': ' + broken[0] : ''));
  await context.close();
}

const PODIUM = ['shootball', 'nockey', 'nong', 'blobball', 'chompman', 'bombbrawl', 'ragdollrumble', 'balloonkart', 'hearts', 'spades', 'bigtwo', 'holdempoker', 'liarsdice'];
async function start(browser, id) {
  if (id === 'trivia') return;   // its questions come from the internet
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } }), errors = [], phones = [];
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (/3D (scene|table|lobby)/.test(m.text())) errors.push(m.text()); });
  await page.goto(BASE + '/' + id + '/host');
  await page.waitForFunction(() => document.body.classList.contains('s3-lobby'), null, { timeout: 15000 }).catch(() => {});
  let cut = true;
  for (let i = 0; i < 4; i++) {
    const s = io(BASE + '/' + id, { forceNew: true, transports: ['websocket'] }), name = (i + 'W'.repeat(40)); phones.push(s);
    await new Promise((r) => s.on('connect', r));
    const res = await new Promise((r) => (id === 'empire' ? s.emit('player:submit', { playerId: 'p' + i, name, word: 'w' + i, skipCategoryCheck: true }, r) : s.emit('player:join', { playerId: 'p' + i, name }, r)));
    cut = cut && res.ok && (!res.player || res.player.name.length === 18);
  }
  check(cut, 'names are cut to 18 characters');
  if (id === 'rankfive') await page.click('#customWordsSeg [data-cw=off]');
  await sleep(1500);
  if (PODIUM.includes(id)) {
    await page.evaluate((id) => {
      const list = Stage3D.host.S.list().map((p, i) => ({ id: p.id, name: p.name, value: -i, score: 9 - i })); window.__cheers = 0;
      Stage3D.final(id, { roster: list, places: Stage3D.ranked(list, [list[0].id]), rows: list.map((p, i) => ({ rank: i + 1, name: p.name, score: p.score })), cheer: () => { window.__cheers++; } });
      document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-final'));
    }, id);
    await sleep(400);
    check(await page.evaluate(() => window.__cheers === 0 && document.getElementById('view-final').classList.contains('s3-wait')), 'the podium keeps the winner till last');
    const ground = await page.evaluate(async () => { const S = Stage3D.host.S, seen = new Set(), t0 = performance.now(); while (!window.__cheers && performance.now() - t0 < 6000) { S.list().slice(0, 3).forEach((p) => { if (p.y > -5 && p.y < 0.5) seen.add(p.name); }); await new Promise(requestAnimationFrame); } return [...seen]; });
    check(!ground.length, 'and whoever is on it never stands on the ground' + (ground.length ? ': ' + ground : ''));
    await page.waitForFunction(() => window.__cheers, null, { timeout: 9000 }).catch(() => {}); await sleep(1200);
    const end = await page.evaluate(() => { const S = Stage3D.host.S, up = S.list().slice(0, 4).map((p) => p.y), b = document.querySelector('.s3-scores').getBoundingClientRect(), a = document.querySelector('#view-final .final-actions, #view-final .final-foot').getBoundingClientRect(); return { cheers: window.__cheers, up, rows: document.querySelectorAll('.s3-scores .lb-row').length, fits: b.bottom < a.top && b.right <= innerWidth && a.bottom <= innerHeight }; });
    check(end.cheers === 1 && end.up[0] > end.up[1] && end.up[1] > end.up[2] && end.up[2] > 0.5 && end.up[3] < 0.5, 'then 1st stands above 2nd and 3rd' + (end.up[0] > end.up[1] ? '' : ': ' + JSON.stringify(end)));
    check(end.rows === 4 && end.fits, 'with everyone\'s score beside it');
    const stand = await page.evaluate(async (id) => {
      const S = Stage3D.host.S, list = S.list().map((p) => ({ id: p.id, name: p.name, score: 1 })), seen = [], real = S.winnersStand;
      S.winnersStand = function (b, h, many, mat) { seen.push(many); return real.call(this, b, h, many, mat); };
      for (const places of [[list.slice(0, 2)], [list]]) { Stage3D.final(id, { roster: list, places, teams: true, now: true, rows: [] }); await new Promise((r) => setTimeout(r, 300)); }
      delete S.winnersStand; return seen;
    }, id);
    check(stand.length === 1 && stand[0], 'one side beating the other gets the winners\' stand, and a draw does not');
    await page.evaluate(() => document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-lobby'))); await sleep(1200);
    check(await characters(page) === 4 && await page.evaluate(() => !document.querySelector('.s3-scores')), 'and the lobby comes back clean');
  }
  await page.evaluate(() => {
    window.__left = false;
    new MutationObserver(() => { if (document.body.matches('.s3-leaving, .s3-sliding') || document.querySelector('#view-lobby.fading-out')) window.__left = true; }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['class'] });
    // Every frame: is the page still on the move, and has anything begun counting, dealing or rolling?
    const T = window.__times = { still: 0, began: 0, first: '' }, t0 = performance.now(), seen = (e) => e && e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    let deck = null;
    (function look() {
      const t = performance.now() - t0, over = document.querySelector('.t3d-over'), table = over && over._view3d, view = document.querySelector('.view.active:not(#view-lobby)');
      if (document.body.matches('.s3-leaving, .s3-sliding') || document.querySelector('#view-lobby.fading-out') || (table && table.near > 0) || (view && [...view.querySelectorAll('canvas')].some((c) => c.getAnimations().length))) T.still = t;
      if (!T.began) {
        const n = ['coNum', 'introCountdown', 'bigCount', 'matchOverlayTitle'].map((i) => document.getElementById(i)).find((e) => seen(e) && /^\d$/.test(e.textContent.trim()));
        if (n) { T.began = t; T.first = n.textContent.trim(); }
        if (table && table.cards) { const at = [...table.cards].map((c) => c.position.x.toFixed(2)).join(); if (deck && at !== deck) { T.began = t; T.first = 'cards'; } if (at) deck = at; }
      }
      if (t < 2500) requestAnimationFrame(look);
    })();
    (document.getElementById('startBtn') || [...document.querySelectorAll('button')].find((b) => /start/i.test(b.textContent) && b.getClientRects().length)).click();
  });
  await sleep(2600);
  const after = await page.evaluate(() => ({ left: window.__left, on: document.body.className, lobby: document.querySelector('#view-lobby, #viewHostSubmission').checkVisibility({ opacityProperty: true, visibilityProperty: true }) }));
  check(after.left && !after.lobby && !/s3-(lobby|leaving|sliding)/.test(after.on), 'starting slides the lobby away' + (after.left && !after.lobby ? '' : ': ' + JSON.stringify(after)));
  check(!errors.length, 'no errors on the way' + (errors.length ? ': ' + errors[0] : ''));
  if (id !== 'empire' && id !== 'liarsdice') {
    const t = await page.evaluate(() => window.__times);
    check(t.began > t.still - 20 && t.began < 2500 && /^([345]|cards)$/.test(t.first), 'nothing counts down or gets dealt until the game is fully on screen (' + Math.round(t.still) + ' ms, then ' + Math.round(t.began) + ' ms)');
  }
  await new Promise((r) => { const s = phones[0]; s.emit('host:auth', {}, r); setTimeout(r, 500); });
  phones[0].emit('host:leave', {}, () => {}); await sleep(200);
  phones.forEach((s) => s.close()); await page.close();
}

async function hub(browser) {
  console.log('hub');
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } }), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE + '/');
  await page.waitForFunction(() => document.body.classList.contains('h3-ready'), null, { timeout: 15000 }).catch(() => {});
  const state = () => page.evaluate(() => ({ three: document.body.classList.contains('h3'), cards: document.querySelectorAll('.game-card').length, open: !!document.querySelector('.hub-modal-overlay:not([hidden])'), fits: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight }));
  let s = await state();
  check(s.three && s.cards === games.length, 'every game is on the 3D shelf');
  check(s.fits, 'the shelf fits the screen');
  const cut = [];
  for (const g of games) {
    await page.click('.game-card:has(.game-name:text-is("' + g.name + '"))');
    const ok = await page.evaluate((name) => { const m = document.querySelector('.hub-modal'), b = m.getBoundingClientRect(); return m.querySelector('.game-name').textContent === name && b.top >= 0 && b.bottom <= innerHeight && m.querySelector('.btn-play').getBoundingClientRect().bottom <= b.bottom && m.scrollWidth <= m.clientWidth; }, g.name);
    if (!ok) cut.push(g.id);
    await page.keyboard.press('Escape');
  }
  check(!cut.length && !(await state()).open, "each game's details open, fit and close" + (cut.length ? ': ' + cut.join(', ') : ''));
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(400);
  s = await page.evaluate(() => ({ three: document.body.classList.contains('h3'), wide: document.documentElement.scrollWidth > innerWidth }));
  check(!s.three && !s.wide, 'a phone-sized window gets the plain page');
  check(!errors.length, 'no errors' + (errors.length ? ': ' + errors[0] : ''));
  await page.close();

  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } }), plain = await context.newPage(), broken = [];
  await context.addInitScript(() => { delete window.WebGLRenderingContext; });
  plain.on('pageerror', (e) => broken.push(String(e)));
  await plain.goto(BASE + '/'); await sleep(900); await plain.click('.game-card');
  check(!broken.length && await plain.evaluate(() => !document.body.classList.contains('h3') && getComputedStyle(document.querySelector('.game-card img')).opacity === '1'), 'without WebGL the plain page works' + (broken.length ? ': ' + broken[0] : ''));
  await context.close();
}

(async () => {
  const server = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { PORT: String(PORT), GROQ_API_KEY: 'test-key-not-real' }), stdio: 'ignore' });
  const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
  try {
    for (let i = 0; i < 40; i++) { if (await fetch(BASE).then((r) => r.ok, () => false)) break; await sleep(250); }
    if (!only.length || only.includes('hub')) await hub(browser);
    for (const g of games) if (!only.length || only.includes(g.id)) { await game(browser, g.id); await start(browser, g.id); }
  } finally { await browser.close(); server.kill('SIGKILL'); }
  console.log(failed ? failed + ' failed' : 'All passed');
  process.exit(failed ? 1 : 0);
})();
