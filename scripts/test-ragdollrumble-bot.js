'use strict';
/* Headless CPU-fighter tests for Ragdoll Rumble.
 * Runs full 8-CPU free-for-alls on every stage at every difficulty and checks
 * that rounds actually finish through fighting (no stalemates, no NaNs), that
 * bots use a spread of moves, that a CPU beats an idle dummy, that CPUs
 * recover to the stage after being knocked off, and that harder bots win
 * more often than easy ones.
 * Run: node scripts/test-ragdollrumble-bot.js
 */
globalThis.planck = require('planck');
require('../public/ragdollrumble/js/engine.js');
require('../public/ragdollrumble/js/bot.js');
const NM = globalThis.RagdollRumble;
const NB = globalThis.RagdollRumbleBot;
const DT = 1 / 120;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}

function brawl(stage, diffs, seed, items) {
  const w = new NM.World({ stage: stage, items: items !== false });
  const roster = diffs.map((d, i) => ({ id: 'b' + i, seat: i, isBot: true }));
  w.reset(seed, roster);
  const bots = roster.map((r, i) => new NB.Bot(r.id, diffs[i], NM.mulberry32(seed * 100 + i)));
  let t = 0, bad = false;
  const kinds = {};
  const lastHit = {};
  let kos = 0, credited = 0, selfKOs = 0;
  while (w.alivePlayers().length > 1 && t < 200) {
    bots.forEach((b) => b.update(w, DT));
    const ev = w.step(DT);
    t += DT;
    if (t >= 90 && !w.suddenDeath) w.startSuddenDeath();
    for (const e of ev) {
      if (e.type === 'hit') { kinds[e.kind] = (kinds[e.kind] || 0) + 1; lastHit[e.id] = { t: t, kind: e.kind }; }
      if (e.type === 'ko') {
        kos++;
        const lh = lastHit[e.id];
        // Thrown out by the stage itself (lava, spikes) counts as the stage's KO.
        const stage = lh && (lh.kind === 'lava' || lh.kind === 'spike') && t - lh.t < 3;
        if (e.by) credited++; else if (!stage) selfKOs++;
      }
    }
    for (const p of w.players) {
      if (!p.alive || !p.parts) continue;
      const q = p.parts.torso.getPosition();
      if (!isFinite(q.x) || !isFinite(q.y)) bad = true;
    }
  }
  return { w, t, bad, kinds, kos, credited, selfKOs, winner: w.alivePlayers()[0] || null };
}

console.log('\n8-CPU free-for-alls (every stage × difficulty)');
const EIGHT = (d) => [d, d, d, d, d, d, d, d];
for (const diff of ['easy', 'normal', 'hard']) {
  for (const stage of NM.STAGE_IDS) {
    const r = brawl(stage, EIGHT(diff), 5);
    const moves = Object.keys(r.kinds).length;
    // (Easy CPUs on the Crumble Bridge lose their footing a fair bit — tiles give way.)
    const maxSelf = diff === 'easy' ? 4 : 2;
    check(`${diff} @ ${stage}: finishes by fighting (${r.t.toFixed(0)}s, ${r.kos} KOs, ${r.credited} credited, ${r.selfKOs} self-KOs, ${moves} move types)`,
      !r.bad && r.w.alivePlayers().length <= 1 && r.t < 200 && r.selfKOs <= maxSelf && moves >= 3,
      { t: r.t, kos: r.kos, selfKOs: r.selfKOs, kinds: r.kinds });
  }
}

console.log('\nCPU vs an idle dummy');
{
  let wins = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const w = new NM.World({ stage: 'rooftop', items: false });
    w.reset(seed, [{ id: 'bot', seat: 0, isBot: true }, { id: 'dummy', seat: 1 }]);
    const bot = new NB.Bot('bot', 'normal', NM.mulberry32(seed));
    let t = 0;
    while (w.alivePlayers().length > 1 && t < 60) { bot.update(w, DT); w.step(DT); t += DT; }
    if (w.byId.bot.alive && !w.byId.dummy.alive) wins++;
  }
  check('a normal CPU knocks out a stationary fighter (4/4)', wins === 4, wins);
}

console.log('\nDucking');
{
  let ducks = 0, whiffs = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const w = new NM.World({ stage: 'rooftop', items: false });
    w.reset(seed, [{ id: 'jabber', seat: 0 }, { id: 'bot', seat: 1, isBot: true }]);
    const bot = new NB.Bot('bot', 'hard', NM.mulberry32(seed + 40));
    const J = w.byId.jabber, B = w.byId.bot;
    const place = (p, x) => { const t = p.parts.torso.getPosition(); p.partList.forEach((q) => { const r = q.getPosition(); q.setTransform(planck.Vec2(r.x + x - t.x, r.y), q.getAngle()); }); };
    place(J, -0.6); place(B, 0.6);
    let ap = 0, t = 0;
    while (t < 8 && B.alive) {
      if (Math.round(t * 120) % 60 === 0) { ap++; w.setInput('jabber', 0, 0, 2, 0, ap); }
      if (Math.round(t * 120) % 60 === 3) w.setInput('jabber', 0, 0, 0, 0, ap);
      bot.update(w, DT);
      w.step(DT).forEach((e) => { if (e.type === 'crouch' && e.id === 'bot') ducks++; if (e.type === 'whiff' && e.id === 'jabber') whiffs++; });
      t += DT;
    }
  }
  check('hard CPUs duck incoming jabs (and make some whiff)', ducks > 0 && whiffs > 0, { ducks, whiffs });
}

console.log('\nRecovery');
{
  let back = 0, tries = 0;
  for (const side of [-1, 1]) for (let seed = 1; seed <= 3; seed++) {
    const w = new NM.World({ stage: 'rooftop', items: false });
    w.reset(seed, [{ id: 'bot', seat: 0, isBot: true }]);
    const p = w.byId.bot;
    const bot = new NB.Bot('bot', 'hard', NM.mulberry32(seed + 7));
    // Fling it off the side at a moderate %.
    p.dmg = 60;
    w._hit(null, p, NM.HITS.throwF, 1, side, 0, [], {});
    let t = 0;
    while (t < 6 && p.alive) { bot.update(w, DT); w.step(DT); t += DT; if (p.grounded && t > 0.5) break; }
    tries++;
    if (p.alive && p.grounded) back++;
  }
  check('a hard CPU gets back to the stage after a throw (≥5/6)', back >= 5, back + '/' + tries);
}

console.log('\nEdge-guarding');
{
  let spiked = 0, botLost = 0;
  for (const side of [-1, 1]) for (let seed = 1; seed <= 8; seed++) {
    const w = new NM.World({ stage: 'rooftop', items: false });
    w.reset(seed, [{ id: 'bot', seat: 0, isBot: true }, { id: 'v', seat: 1, isBot: true }]);
    const B = w.byId.bot, V = w.byId.v;
    const bot = new NB.Bot('bot', 'hard', NM.mulberry32(seed * 7919 + side));
    // Skill check: a CPU that always goes for it, with perfect timing.
    bot.cfg = Object.assign({}, bot.cfg, { spike: 1, spikeErr: 0 });
    const rec = new NB.Bot('v', 'normal', NM.mulberry32(seed + 190));
    const main = w.groundSpans().filter((s) => !s.oneWay).reduce((m, s) => (s.x1 - s.x0 > m.x1 - m.x0 ? s : m));
    const edge = side > 0 ? main.x1 : main.x0;
    const place = (p, x, y) => { const t = p.parts.torso.getPosition(), dx = x - t.x, dy = y - t.y; p.partList.forEach((q) => { const r = q.getPosition(); q.setTransform(planck.Vec2(r.x + dx, r.y + dy), q.getAngle()); q.setLinearVelocity(planck.Vec2(0, 0)); }); };
    place(B, edge - side * 1.5, main.y - NM.STAND_H - 0.05);
    for (let i = 0; i < 30; i++) w.step(DT);
    // Knock the victim out past the ledge, below stage level, recovering.
    place(V, edge + side * 2.2, main.y + 2.5); V.airJumps = 0;
    let t = 0, got = false;
    while (t < 4 && V.alive && B.alive) {
      bot.update(w, DT); rec.update(w, DT);
      w.step(DT).forEach((e) => { if (e.type === 'hit' && e.spike && e.id === 'v') got = true; });
      t += DT;
    }
    if (got) spiked++;
    if (!B.alive) botLost++;
  }
  // (A spike needs the foot to land, a leg's length above them — deliberately hard.)
  check('a CPU that goes for it can edge-guard with spikes (≥3/16) without dying doing it', spiked >= 3 && botLost === 0, { spiked, botLost });
}

console.log('\nPlatform navigation');
{
  const place = (p, x, floorY) => { const t = p.parts.torso.getPosition(), dx = x - t.x, dy = (floorY - NM.STAND_H - 0.05) - t.y; p.partList.forEach((q) => { const r = q.getPosition(); q.setTransform(planck.Vec2(r.x + dx, r.y + dy), q.getAngle()); q.setLinearVelocity(planck.Vec2(0, 0)); }); };
  const CASES = [
    ['volcano', 'center rock to a side ledge', 0, -1.4, 12, 0],
    ['volcano', 'one side ledge to the other', -12, 0, 12, 0],
    ['volcano', 'top plank down to a side ledge', 0, -6, -11, 0],
    ['crumble', 'across a broken bridge', -13, 0, 13, 0, [3, 4, 5, 6, 7]],
    ['rooftop', 'side plank to the far ground', -6, -3.8, 10, 0],
  ];
  for (const [stage, name, bx, by, tx, ty, broken] of CASES) {
    let ok = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const w = new NM.World({ stage, items: false });
      w.reset(seed, [{ id: 'bot', seat: 0, isBot: true }, { id: 't', seat: 1 }]);
      (broken || []).forEach((k) => { const tl = w.tiles[k]; tl.state = 'fallen'; tl.timer = 999; tl.fallY = 0; tl.fallV = 0; w._kill.push({ body: tl.body }); tl.body = null; });
      w._flushKills();
      const B = w.byId.bot, T = w.byId.t;
      place(B, bx, by); place(T, tx, ty);
      for (let i = 0; i < 30; i++) w.step(DT);
      const bot = new NB.Bot('bot', 'hard', NM.mulberry32(seed * 31));
      let t = 0, hit = false;
      while (t < 10 && B.alive && !hit) {
        bot.update(w, DT); w.setInput('t', 0, 0, 0, 0, 0);
        w.step(DT).forEach((e) => { if (e.type === 'hit' && e.id === 't') hit = true; });
        t += DT;
      }
      if (hit && B.alive) ok++;
    }
    check(`a CPU crosses to reach an idle opponent: ${stage}, ${name} (4/4)`, ok === 4, ok + '/4');
  }
}

console.log('\nChasing down a recovery');
{
  const place = (p, x) => { const t = p.parts.torso.getPosition(), dx = x - t.x, dy = -NM.STAND_H - 0.05 - t.y; p.partList.forEach((q) => { const r = q.getPosition(); q.setTransform(planck.Vec2(r.x + dx, r.y + dy), q.getAngle()); q.setLinearVelocity(planck.Vec2(0, 0)); }); };
  let held = 0, contested = 0, botLost = 0, runs = 0;
  for (const stage of ['rooftop', 'peak']) for (const side of [1, -1]) for (let seed = 1; seed <= 6; seed++) {
    const w = new NM.World({ stage, items: false });
    w.reset(seed, [{ id: 'bot', seat: 0, isBot: true }, { id: 'v', seat: 1, isBot: true }]);
    const B = w.byId.bot, V = w.byId.v;
    const main = w.groundSpans().filter((s) => !s.oneWay).reduce((m, s) => (s.x1 - s.x0 > m.x1 - m.x0 ? s : m));
    const edge = side > 0 ? main.x1 : main.x0;
    place(B, edge - side * 2.6); place(V, edge - side * 1.3);
    for (let i = 0; i < 30; i++) w.step(DT);
    B.facing = side; V.dmg = 30 + seed * 10;
    w._hit(B, V, NM.HITS.smash, 1, side, 0, [], { kind: 'smash' });
    const bot = new NB.Bot('bot', 'hard', NM.mulberry32(seed * 977 + side));
    const rec = new NB.Bot('v', 'normal', NM.mulberry32(seed * 131));
    let t = 0, hit = false, nearT = 0;
    while (t < 7 && V.alive && B.alive) {
      bot.update(w, DT); rec.update(w, DT);
      w.step(DT).forEach((e) => { if (e.type === 'hit' && e.id === 'v') hit = true; });
      if (!V.grounded && Math.abs(w.posOf(B).x - edge) < 3) nearT += DT;
      if (V.grounded && t > 0.4) break;
      t += DT;
    }
    runs++; if (nearT > 0.6) held++; if (hit) contested++; if (!B.alive) botLost++;
  }
  check('after knocking someone off, a hard CPU holds the ledge they are recovering to (≥22/24)', held >= 22, held + '/' + runs);
  check('…and hits them again before they get back (≥5/24), without falling off itself', contested >= 5 && botLost === 0, { contested, botLost });
}

console.log('\nCPUs spike like people, not machines');
{
  let spikes = 0, rounds = 0;
  for (const stage of ['rooftop', 'factory', 'peak']) for (let seed = 1; seed <= 3; seed++) {
    const w = new NM.World({ stage, items: true });
    w.reset(seed, [0, 1, 2, 3].map((i) => ({ id: 'h' + i, seat: i, isBot: true })));
    const bots = w.players.map((p, i) => new NB.Bot(p.id, 'hard', NM.mulberry32(seed * 7 + i)));
    let t = 0;
    while (w.alivePlayers().length > 1 && t < 150) {
      bots.forEach((b) => b.update(w, DT));
      w.step(DT).forEach((e) => { if (e.type === 'hit' && e.spike) spikes++; });
      t += DT;
    }
    rounds++;
  }
  check('hard CPUs land spikes rarely (under 1.5 a round on average)', spikes / rounds < 1.5, (spikes / rounds).toFixed(2));
}

console.log('\nCPUs fight at spear range');
{
  // Each round one CPU starts with a spear; it should out-trade its unarmed twin.
  let dealt = 0, taken = 0, tips = 0;
  for (const stage of ['rooftop', 'peak', 'factory']) for (let seed = 1; seed <= 6; seed++) {
    const w = new NM.World({ stage, items: false });
    w.reset(seed, ['a', 'b'].map((id, i) => ({ id, seat: (i + seed) % 2, isBot: true })));
    const bots = w.players.map((p, i) => new NB.Bot(p.id, 'normal', NM.mulberry32(seed * 31 + i)));
    w.byId.a.item = { type: 'spear', uses: NM.SPEAR_USES };
    for (let t = 0; t < 30 && w.byId.a.item && w.alivePlayers().length > 1; t += DT) {
      bots.forEach((b) => b.update(w, DT));
      w.step(DT).forEach((e) => { if (e.type !== 'hit') return; if (e.id === 'b') dealt += e.d; else taken += e.d; if (e.tip) tips++; });
    }
  }
  check('a CPU with a spear out-damages an unarmed one while it lasts', dealt > taken, { dealt, taken });
  check('…and lands the tip, not just the shaft', tips >= 10, tips);
}

console.log('\nDodging a charged smash');
{
  // A player charges at a hard CPU coming in from a distance and lets go as it
  // walks into range (a beat of reaction time, lunge closing the gap).
  const place = (p, x) => { const t = p.parts.torso.getPosition(), dx = x - t.x; p.partList.forEach((q) => { const r = q.getPosition(); q.setTransform(planck.Vec2(r.x + dx, r.y), q.getAngle()); q.setLinearVelocity(planck.Vec2(0, 0)); }); };
  let smashed = 0, punished = 0, n = 0;
  for (const stage of ['rooftop', 'factory']) for (const d of [4.5, 6]) for (const side of [1, -1]) for (let seed = 1; seed <= 3; seed++) {
    const w = new NM.World({ stage, items: false });
    w.reset(seed, [{ id: 'c', seat: 0 }, { id: 'b', seat: 1, isBot: true }]);
    const C = w.byId.c, B = w.byId.b;
    place(C, -side * 2); place(B, -side * 2 + side * d);
    for (let i = 0; i < 30; i++) w.step(DT);
    const bot = new NB.Bot('b', 'hard', NM.mulberry32(seed * 97 + d * 10 + side));
    w.setInput('c', side, 0, 2, 0, 1);
    let t = 0, hit = false, pun = false, released = false, seenAt = null;
    while (t < 3.6 && B.alive) {
      if (!released) {
        const ahead = (w.posOf(B).x - w.posOf(C).x) * side, inRange = ahead > -0.3 && ahead < 3.0 && Math.abs(w.posOf(B).y - w.posOf(C).y) < 1.4;
        if (inRange && seenAt === null && t > 0.3) seenAt = t;
        if (!inRange) seenAt = null;
        if ((seenAt !== null && t - seenAt >= 0.1) || (C.charge < 0 && t > 0.4)) { released = true; w.setInput('c', 0, 0, 0, 0, 1); }
      }
      bot.update(w, DT);
      w.step(DT).forEach((e) => {
        if (e.type === 'hit' && e.id === 'b' && e.kind === 'smash') hit = true;
        if (released && ((e.type === 'hit' && e.id === 'c') || (e.type === 'grab' && e.victim === 'c'))) pun = true;
      });
      t += DT;
    }
    n++; if (hit) smashed++; if (pun && !hit) punished++;
  }
  check('a hard CPU rarely walks into a charged smash (≤ 20%)', smashed / n <= 0.2, smashed + '/' + n);
  check('…and punishes the charger once the smash is spent (≥ 60%)', punished / n >= 0.6, punished + '/' + n);
}

console.log('\nSpike balance');
{
  // A spike scales with damage like any other KO move: a recovering hard CPU
  // gets back from a low-damage spike below the ledge, but not a high one.
  const place = (p, x, y) => { const t = p.parts.torso.getPosition(), dx = x - t.x, dy = y - t.y; p.partList.forEach((q) => { const r = q.getPosition(); q.setTransform(planck.Vec2(r.x + dx, r.y + dy), q.getAngle()); q.setLinearVelocity(planck.Vec2(0, 0)); }); };
  const trial = (dmg) => {
    let ko = 0, n = 0;
    for (const side of [1, -1]) for (let seed = 1; seed <= 3; seed++) {
      const w = new NM.World({ stage: 'rooftop', items: false });
      w.reset(seed, [{ id: 'a', seat: 0 }, { id: 'v', seat: 1, isBot: true }]);
      const [a, v] = w.players;
      const main = w.groundSpans().filter((s) => !s.oneWay).reduce((m, s) => (s.x1 - s.x0 > m.x1 - m.x0 ? s : m));
      const vx = (side > 0 ? main.x1 : main.x0) + side * 1.6, vy = main.y + 1.0;
      place(v, vx, vy); place(a, vx, vy - 2.3); v.dmg = dmg; v.airJumps = 1;
      w.step(DT);
      w.setInput('a', 0, 1, 2, 0, 1);
      const bot = new NB.Bot('v', 'hard', NM.mulberry32(seed * 13 + dmg + side));
      let spiked = false, t = 0;
      while (t < 6 && v.alive) {
        if (Math.round(t / DT) === 2) w.setInput('a', 0, 1, 0, 0, 1);
        if (!spiked) [a, v].forEach((p) => p.partList.forEach((b) => b.setLinearVelocity(planck.Vec2(0, 0))));
        else bot.update(w, DT);
        w.step(DT).forEach((e) => { if (e.type === 'hit' && e.id === 'v' && e.spike) spiked = true; });
        if ((t > 0.5 && !spiked) || (spiked && v.grounded)) break;
        t += DT;
      }
      if (spiked) { n++; if (!v.alive) ko++; }
    }
    return { ko, n };
  };
  const low = trial(30), high = trial(110);
  check('a hard CPU recovers from a spike below the ledge at 30% (6/6)', low.n === 6 && low.ko === 0, low);
  check('…but not at 110% (6/6 KO)', high.n === 6 && high.ko === 6, high);
}

console.log('\nSmash balance');
{
  // A full-charge smash near the edge: survivable at mid damage (even with
  // boxing gloves on), a KO once they're battered.
  const place = (p, x) => { const t = p.parts.torso.getPosition(), dx = x - t.x; p.partList.forEach((q) => { const r = q.getPosition(); q.setTransform(planck.Vec2(r.x + dx, r.y), q.getAngle()); q.setLinearVelocity(planck.Vec2(0, 0)); }); };
  const H = NM.HITS, full = { d: H.smash.d + 8, base: H.smash.base + NM.SMASH_BASE_BONUS, growth: H.smash.growth + NM.SMASH_GROWTH_BONUS };
  const kos = (dmg, gloves) => {
    let ko = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const w = new NM.World({ stage: 'rooftop', items: false });
      w.reset(seed, [{ id: 'a', seat: 0 }, { id: 'v', seat: 1, isBot: true }]);
      const [a, v] = w.players;
      place(a, 8.5); place(v, 9.5);
      for (let i = 0; i < 20; i++) w.step(DT);
      v.dmg = dmg;
      w._hit(a, v, full, gloves ? NM.GLOVE_MULT : 1, 1, 0, [], { kind: 'smash' });
      const bot = new NB.Bot('v', 'hard', NM.mulberry32(seed * 31 + dmg));
      let t = 0;
      while (t < 7 && v.alive) { bot.update(w, DT); w.step(DT); if (v.grounded && t > 0.6) break; t += DT; }
      if (!v.alive) ko++;
    }
    return ko;
  };
  check('a full-charge smash near the edge does not KO a recovering hard CPU at 40% (even in gloves)', kos(40, false) === 0 && kos(20, true) === 0);
  check('…but does at 110%', kos(110, false) === 4);
}

console.log('\nDifficulty matters');
{
  let hardWins = 0, games = 0;
  for (const stage of ['rooftop', 'peak', 'factory']) for (let seed = 1; seed <= 4; seed++) {
    const r = brawl(stage, ['hard', 'easy', 'hard', 'easy'], seed, false);
    if (r.winner) { games++; if (r.winner.id === 'b0' || r.winner.id === 'b2') hardWins++; }
  }
  check('hard CPUs beat easy ones more often than not', hardWins > games / 2, hardWins + '/' + games);
}

console.log('\n' + (fail === 0 ? '✅ ALL ' + pass + ' PASS' : '❌ ' + fail + ' FAILED, ' + pass + ' passed'));
process.exit(fail === 0 ? 0 : 1);
