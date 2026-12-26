'use strict';

// Headless end-to-end integration test for Herd Mind. Spins up an in-process
// server, connects a host + 4 player sockets, and drives a full game with
// SCRIPTED answers to force known outcomes (majority scoring, Pink Cow moves,
// and a clean win), asserting the broadcast payloads at each step.
//
//   node scripts/itest-herdmind.js   (or: npm run itest:herdmind)
//   npm run itest:herdmind -- --browser   (also checks 25-player buckets and reveal in Chromium)

// Keep grouping deterministic (no Groq) regardless of the caller's env.
delete process.env.GROQ_API_KEY;

const assert = require('assert');
const http = require('http');
const path = require('path');
const express = require('express');
const { io: Client } = require('socket.io-client');
const mountHerdMind = require('../server/herdmind');

const browserMode = process.argv.includes('--browser');
const app = express();
const server = http.createServer(app);
const baseUrl = () => 'http://127.0.0.1:' + server.address().port;
if (browserMode) app.use(express.static(path.join(__dirname, '../public')));
mountHerdMind(app, server, { getPublicBaseUrl: baseUrl });

// Answers per round → forces: R1 dog-herd + D cow; R3 A reaches target 3 alone.
const SCRIPT = {
  1: { A: 'dog', B: 'dog', C: 'dog', D: 'cat' },
  2: { A: 'sun', B: 'sun', C: 'moon', D: 'star' },
  3: { A: 'red', B: 'blue', C: 'red', D: 'green' },
};
const TARGET = 3;

let failed = false;
function check(cond, msg) {
  if (cond) { console.log('  ✓ ' + msg); }
  else { failed = true; console.log('  ✗ ' + msg); }
}

function connect() {
  return new Promise((resolve) => {
    const s = Client(baseUrl() + '/herdmind', { transports: ['websocket'], forceNew: true });
    s.on('connect', () => resolve(s));
  });
}

async function verifyReview(count) {
  const { chromium, expect } = require('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(baseUrl() + '/herdmind/host', { waitUntil: 'domcontentloaded' });
    const chips = page.locator('#reviewGrid .chip');
    await expect(chips).toHaveCount(count);
    const sizes = await page.locator('#reviewGrid').evaluate(el => ['.bucket-label', '.bucket-count', '.chip']
      .map(sel => parseFloat(getComputedStyle(el.querySelector(sel)).fontSize)));
    assert.ok(sizes[0] >= 30 && sizes[1] >= 30 && sizes[2] >= 24, `Buckets should be readable at 1920px: ${sizes}`);

    for (const viewport of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(viewport);
      await chips.last().scrollIntoViewIfNeeded();
      await expect(chips.last()).toBeInViewport({ ratio: 0.9 });
      assert.ok(await page.locator('#reviewGrid').evaluate(el => el.scrollWidth === el.clientWidth && el.getBoundingClientRect().right <= innerWidth),
        `Buckets should not overflow sideways at ${viewport.width}px`);
    }
    console.log('  ✓ 25-player bucket page is readable and scrolls at every width');
  } finally {
    await browser.close();
  }
}

async function verifyLeaderboard(count, playerId) {
  const { chromium, expect } = require('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(baseUrl() + '/herdmind/host', { waitUntil: 'domcontentloaded' });
    const board = page.getByRole('region', { name: 'Leaderboard · First to ' + TARGET });
    const rows = board.locator('.lb-row');
    await expect(rows).toHaveCount(count);
    const sizes = await page.locator('#rvLeaderboardTitle, #rvLeaderboard .lb-row:first-child > div')
      .evaluateAll(parts => parts.map(part => parseFloat(getComputedStyle(part).fontSize)));
    assert.ok(sizes.length === 4 && sizes.every(size => size >= 28), `Leaderboard should be readable at 1280px: ${sizes}`);
    const herd = await page.locator('#rvBars').evaluate(el => ({
      label: parseFloat(getComputedStyle(el.querySelector('.herd-label')).fontSize),
      names: parseFloat(getComputedStyle(el.querySelector('.herd-names')).fontSize),
      fits: el.scrollWidth === el.clientWidth,
    }));
    assert.ok(herd.label >= 24 && herd.names >= 16 && herd.fits, `Herd answers should be readable at 1280px: ${JSON.stringify(herd)}`);

    const nextButton = page.getByRole('button', { name: 'Next question' });
    for (const viewport of [{ width: 1280, height: 720 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(viewport);
      await board.scrollIntoViewIfNeeded();
      await board.press('Home');
      await expect(rows.first().locator('.name')).toBeInViewport({ ratio: 1 });
      await board.press('End');
      await expect(rows.last().locator('.name')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('#rvLeaderboardTitle')).toBeInViewport({ ratio: 1 });
      assert.ok(await board.evaluate(el => el.scrollTop > 0 && el.scrollWidth === el.clientWidth),
        `Leaderboard should scroll only vertically at ${viewport.width}px`);
      assert.ok(await rows.getByText('W'.repeat(18) + '01', { exact: true }).evaluate(el => el.scrollWidth === el.clientWidth),
        `A max-length name should fit at ${viewport.width}px`);
      if (viewport.width === 320) await nextButton.scrollIntoViewIfNeeded();
      await expect(nextButton).toBeInViewport({ ratio: 1 });
    }

    const phone = await browser.newPage({ viewport: { width: 375, height: 667 } });
    await phone.addInitScript(id => localStorage.setItem('herdmind.playerId', id), playerId);
    await phone.goto(baseUrl() + '/herdmind/play', { waitUntil: 'domcontentloaded' });
    await expect(phone.getByRole('heading', { name: "You've got the Pink Cow" })).toBeVisible();
    console.log('  ✓ 25-player reveal fits and scrolls at both widths; host and phone resume the reveal');
  } finally {
    await browser.close();
  }
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  // ---- Host ----
  const host = await connect();
  await new Promise((res) => host.emit('host:auth', {}, () => res()));

  // ---- Players ----
  const letters = ['A', 'B', 'C', 'D'];
  if (browserMode) letters.push(...Array.from({ length: 21 }, (_, i) => String(i + 1).padStart(2, '0')));
  const pidByLetter = {};
  for (const L of letters) {
    const s = await connect();
    const pid = 'pid_' + L;
    const name = browserMode && (L === 'D' || L.length > 1) ? L.padStart(20, 'W') : L;
    pidByLetter[L] = pid;
    await new Promise((res, rej) => {
      s.emit('player:join', { playerId: pid, name }, (ack) => {
        if (ack && ack.ok) res(); else rej(new Error('join ' + L + ' failed: ' + JSON.stringify(ack)));
      });
    });
    // Each player answers per the script when a question opens.
    // Extras match in rounds 2 and 3 in disjoint sets, so only A can reach 3.
    const extraAnswers = Number(L) <= 10 ? ['dog', 'sun', 'blue'] : ['dog', 'cloud', 'red'];
    s.on('state:question', (q) => {
      const ans = SCRIPT[q.round] && (SCRIPT[q.round][L] || extraAnswers[q.round - 1]);
      if (ans) s.emit('player:answer', { questionId: q.id, answer: ans });
    });
  }

  const done = new Promise((resolve, reject) => {
    // Host echoes the auto-grouped buckets straight back (exercises host:score
    // validation + scoring). Distinct words → one bucket per distinct answer.
    host.on('state:review', (p) => {
      const groups = (p.groups || []).map((g) => ({
        id: g.id, label: g.label,
        members: g.members.map((m) => ({ playerId: m.playerId })),
      }));
      if (browserMode && p.round === 1) {
        verifyReview(letters.length).then(() => host.emit('host:score', { groups }), reject);
      } else {
        host.emit('host:score', { groups });
      }
    });

    host.on('state:reveal', (r) => {
      console.log('\nRound ' + r.round + ' reveal:');
      if (r.round === 1) {
        const maj = r.groups.find((g) => g.isMajority);
        check(maj && maj.size === letters.length - 1, 'R1 majority bucket has all but D');
        check(r.cowHolderId === pidByLetter.D, 'R1 Pink Cow goes to sole odd-one-out D');
        check(!r.gameOver, 'R1 game not over');
      }
      if (r.round === 2) {
        check(r.cowHolderId === pidByLetter.D, 'R2 cow stays with D (two singletons)');
        const lbA = r.leaderboard.find((e) => e.id === pidByLetter.A);
        check(lbA && lbA.score === 2, 'R2 A has 2 points');
      }
      if (r.round === 3) {
        check(r.gameOver, 'R3 game is over');
        check(r.winnerId === pidByLetter.A, 'R3 winner is sole leader A');
      }
      // Advance: next question, or (when the game is won) on to the results.
      if (browserMode && r.round === 1) {
        verifyLeaderboard(letters.length, pidByLetter.D).then(() => host.emit('host:next', {}), reject);
      } else {
        setTimeout(() => host.emit('host:next', {}), 30);
      }
    });

    host.on('state:final', (f) => {
      check(f.winnerName === 'A', 'final winner name is A');
      check(f.fullLeaderboard.length === letters.length, 'final leaderboard has the full roster');
      const aRow = f.fullLeaderboard.find((e) => e.name === 'A');
      check(aRow && aRow.rank === 1 && aRow.score === 3, 'A is rank 1 with 3 points');
      resolve();
    });
  });

  // Kick off the game (short timer; all-answered ends each question fast).
  host.emit('host:start', { timeLimitSec: 30, targetScore: TARGET, autoAdvance: false });

  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), browserMode ? 30000 : 15000));
  try {
    await Promise.race([done, timeout]);
  } catch (e) {
    failed = true;
    console.log('\n✗ ' + e.message);
  }

  host.close();
  server.close();
  console.log('');
  if (failed) { console.log('✗ Integration test FAILED.'); process.exit(1); }
  console.log('✓ Herd Mind integration test passed.');
  process.exit(0);
})();
