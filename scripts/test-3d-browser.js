'use strict';
/**
 * Every game's Host page: the 3D lobby comes up without errors with a player in it,
 * tapping that player's character removes them, and without WebGL the plain page is
 * there instead. Also the hub's shelf of games. Runs its own server.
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
  await page.click('.s3-tag:has-text("Test Player")').catch(() => {});
  await page.click('[data-act="ok"]', { timeout: 2500 }).catch(() => {});
  await page.waitForFunction(() => document.querySelector('.s3-over')._view3d.people.size === 0, null, { timeout: 6000 }).catch(() => {});
  check(await characters(page) === 0, 'tapping their character removes them');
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
    for (const g of games) if (!only.length || only.includes(g.id)) await game(browser, g.id);
  } finally { await browser.close(); server.kill('SIGKILL'); }
  console.log(failed ? failed + ' failed' : 'All passed');
  process.exit(failed ? 1 : 0);
})();
