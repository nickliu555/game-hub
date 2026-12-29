'use strict';
// Socket-flow test for how a Trivia question ends. Runs its own server with fixed questions.
//   node scripts/itest-trivia.js
const http = require('http');
const express = require('express');
const { io } = require('socket.io-client');
const questions = require('../server/trivia/questions');
questions.fetchQuestions = async () => [0, 1, 2].map((i) => ({ id: 'q' + i, prompt: 'Question ' + i, choices: ['a', 'b', 'c', 'd'], correctIndex: i, category: 'Test', difficulty: 'easy', timeLimitSec: 2 }));
const mount = require('../server/trivia');

const app = express(), server = http.createServer(app);
mount(app, server, { getPublicBaseUrl: () => 'http://localhost' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, label) => { console.log((ok ? '  \u2713 ' : '  \u2717 ') + label); if (!ok) failed++; };

(async () => {
  await new Promise((r) => server.listen(0, r));
  const connect = async () => { const s = io('http://localhost:' + server.address().port + '/trivia', { transports: ['websocket'], forceNew: true }); await new Promise((r) => s.on('connect', r)); return s; };
  const ask = (s, e, p) => new Promise((r) => s.emit(e, p || {}, r));
  const host = await connect(), a = await connect(), b = await connect(), log = [];
  ['state:prompt', 'state:question', 'host:answerCount', 'state:reveal'].forEach((e) => host.on(e, (d) => log.push({ e, d, t: Date.now() })));
  const of = (e) => log.filter((x) => x.e === e);
  const until = async (e, n) => { for (let i = 0; i < 1000 && of(e).length < n; i++) await wait(10); };
  await ask(host, 'host:auth');
  await ask(a, 'player:join', { playerId: 'a', name: 'Ann' }); await ask(b, 'player:join', { playerId: 'b', name: 'Bo' });
  check((await ask(host, 'host:start', { amount: 3, timeLimitSec: 2 })).ok, 'quiz started');

  await until('state:question', 1);
  await ask(a, 'player:answer', { questionId: 'q0', choiceIndex: 0 }); await ask(b, 'player:answer', { questionId: 'q0', choiceIndex: 1 });
  await until('state:reveal', 1); await wait(150);
  check(of('state:reveal').length === 1 && of('state:reveal')[0].d.endReason === 'all-answered', 'everyone answering ends it once');
  const last = log[log.length - 2];
  check(last.e === 'host:answerCount' && last.d.answered === 2 && last.d.ids.length === 2, 'the last answer is counted before the results');

  await ask(host, 'host:next'); await until('state:reveal', 2); await wait(150);
  check(of('state:reveal').length === 2 && of('state:reveal')[1].d.endReason === 'timeout', 'running out of time ends it once');

  await ask(host, 'host:next'); await until('state:question', 3);
  const lead = [1, 2].map((i) => of('state:question')[i].t - of('state:prompt')[i].t);
  check(of('state:prompt')[2].d.isLastQuestion && Math.abs(lead[1] - lead[0]) < 300, 'the final question starts as quickly as any other: ' + lead.join(' / ') + ' ms');
  await ask(host, 'host:next'); await wait(150);
  check(of('state:reveal').length === 3 && of('state:reveal')[2].d.endReason === 'host', 'the host ending it early announces it once');

  console.log(failed ? failed + ' failed' : 'All passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
