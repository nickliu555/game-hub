'use strict';
// Bean Run engine tests. The main one is a search-based runner that proves
// every section can be cleared with no stumble, at the slowest and top speed.
const assert = require('assert');
const E = require('../public/endlessrun/js/engine.js');

const DT = 1 / 120, HOLD = 12; // a decision every 0.1 s
const noop = () => {};
const MOVES = [];
[0, -1, 1].forEach((d) => [false, true].forEach((j) => MOVES.push([d, j])));

function solve(type, startT, seed, boosted) {
  const course = new E.Course(seed, { only: type, startT });
  course.ensure(120);
  const sec = course.sections.find((s) => s.type === type);
  const goal = sec.z1 + 2;
  let beam = [Object.assign(E.makeRunner('a', 0, 0), { z: sec.z0 - 6, boost: boosted ? E.T.BOOST_T : 0 })];
  let t = startT;
  while (beam.length) {
    const seen = new Map();
    for (const r0 of beam) {
      for (const [dir, jump] of MOVES) {
        const r = Object.assign({}, r0); r.dir = dir; if (jump) r.buffer = E.T.BUFFER;
        let tt = t, ok = true;
        for (let i = 0; i < HOLD && ok; i++) {
          tt += DT; E.stepRunner(course, r, E.speedAt(tt), tt, DT, noop);
          ok = r.alive && r.stumble === 0;
        }
        if (!ok) continue;
        if (r.z >= goal && r.y >= 0) return true;
        const key = [Math.round(r.x * 2), Math.round(r.y * 2), Math.round(r.vy / 2), Math.round(r.vx / 4), r.airJump, r.wall, r.lastWall, r.wallCoyote > 0, r.boost > 0].join();
        if (!seen.has(key)) seen.set(key, r);
      }
    }
    // Keep an even spread of states so the search stays quick.
    const all = [...seen.values()], step = Math.max(1, all.length / 200);
    beam = [];
    for (let i = 0; i < all.length; i += step) beam.push(all[Math.floor(i)]);
    t += HOLD * DT;
  }
  return false;
}

let fails = 0;
// ONLY=knives,goo checks just those sections; ONLY=none skips to the quick tests.
const only = process.env.ONLY && process.env.ONLY.split(',');
for (const type of (only && only[0] === 'none' ? [] : only) || Object.keys(E.SECTIONS)) {
  for (const [startT, boosted] of [[0, false], [60, false], [400, false], [400, true]]) {
    let ok = 0; const N = (E.SECTIONS[type].map || /saw|pendulum/i.test(type)) ? 12 : 5; // moving blades: try more timings
    for (let s = 1; s <= N; s++) if (solve(type, startT, s * 7919, boosted)) ok++;
    if (ok < N) { fails++; console.log(`  ✗ ${type} at ${E.speedAt(startT).toFixed(0)} m/s${boosted ? ' boosted' : ''}: ${ok}/${N}`); }
  }
}
assert.strictEqual(fails, 0, 'every section must be clearable');
if (only && only[0] !== 'none') { console.log('✓ clearable:', only.join(', ')); process.exit(0); }
if (!only) console.log('✓ every section is clearable at slow, mid, top and boosted top speed');

function flatWorld(n, lives) {
  const w = new E.World(1, Array.from({ length: n }, (_, i) => ({ id: 'p' + i, seat: i })), { lives: lives || 1 });
  w.course.sections = [{ type: 'flat', index: 0, z0: -50, z1: 1e6, floors: [{ x0: -6.5, x1: 6.5, z0: -50, z1: 1e6 }], boxes: [], belts: [], pads: [] }];
  w.course.end = 1e6;
  return w;
}
function run(w, sec) { const ev = []; for (let i = 0; i < sec / DT; i++) ev.push(...w.step(DT)); return ev; }

{ const a = new E.Course(42), b = new E.Course(42), c = new E.Course(43);
  [a, b, c].forEach((x) => x.ensure(2000));
  assert.deepStrictEqual(a.sections, b.sections); assert.notDeepStrictEqual(a.sections, c.sections);
  console.log('✓ same seed gives the same course'); }

{ const w = flatWorld(2); run(w, 130);
  assert.strictEqual(w.inGame().length, 2);
  assert.ok(w.gap(w.runners[0]) <= E.T.GAP_END + 1, 'gap tightens');
  console.log('✓ a clean runner is never caught'); }

{ const w = flatWorld(2); run(w, 2);
  const r = w.runners[0]; const g0 = w.gap(r);
  r.stumble = E.T.STUMBLE_T; run(w, 1); assert.ok(w.gap(r) < g0 - 2);
  run(w, 10); assert.ok(w.gap(r) > g0 - 1, 'clean running wins the gap back');
  for (let i = 0; i < 6; i++) { r.stumble = E.T.STUMBLE_T; run(w, 0.75); }
  assert.strictEqual(r.cause, 'caught'); assert.strictEqual(r.place, 2); assert.ok(w.runners[1].alive);
  console.log('✓ stumbles cost ground, and too many get you caught'); }

{ const w = flatWorld(1); const r = w.runners[0];
  w.jump('p0'); run(w, 0.3); w.jump('p0'); run(w, 0.3); const vy = r.vy; w.jump('p0'); run(w, 0.05);
  assert.ok(r.vy < vy, 'no triple jump'); run(w, 1.5); assert.ok(r.grounded);
  r.x = 3; w.setDir('p0', 1); w.jump('p0'); run(w, 0.45); assert.strictEqual(r.wall, 1);
  w.jump('p0'); run(w, 0.05); assert.strictEqual(r.wall, 0); assert.ok(r.vx < 0 && r.vy > 0);
  console.log('✓ double jump, wall run and wall kick'); }

{ // Leaving a wall just before pressing jump still leaps off it, with the second jump to come.
  const leave = (side, off, wait) => {
    const w = flatWorld(1), r = w.runners[0]; r.x = side * 3; w.setDir('p0', side); w.jump('p0'); run(w, 0.45); assert.strictEqual(r.wall, side);
    if (off === null) while (r.wall) { r.y = Math.max(r.y, 2); w.step(DT); } else { w.setDir('p0', off * side); run(w, DT); }
    assert.strictEqual(r.wall, 0); r.y = 3; run(w, wait);
    const press = () => { w.jump('p0'); return run(w, 0.05).map((e) => e.type).filter((t) => /kick|jump/i.test(t)).join(); };
    const first = press(), away = r.vx * side < 0; run(w, 0.1); return [first, away, press(), press()];
  };
  for (const side of [-1, 1]) for (const off of [-1, 0, null]) assert.deepStrictEqual(leave(side, off, 0.12), ['kick', true, 'airJump', ''], 'side ' + side + ', stick ' + off);
  assert.strictEqual(leave(1, 0, 0.35)[0], 'airJump', 'long after leaving, it is a mid-air jump');
  console.log('✓ a jump just after leaving a wall still leaps off it'); }

{ const w = flatWorld(2); w.setDir('p0', 0.4); w.setDir('p1', 1); run(w, 0.25);
  const [a, b] = w.runners; assert.ok(a.vx > 0 && a.vx < b.vx * 0.5, 'a gentle push steers gently');
  w.setDir('p0', 5); assert.strictEqual(a.dir, 1);
  console.log('✓ steering is analog and clamped'); }

{ const w = flatWorld(3); run(w, 1);
  w.runners[0].z -= 20; w.runners[1].z -= 20; w.step(DT);
  assert.deepStrictEqual(w.runners.map((r) => r.place), [2, 2, 0]);
  console.log('✓ simultaneous deaths share a place'); }

{ const w = flatWorld(2); const [a, b] = w.runners; b.x = 4;
  w.course.sections[0].pads.push({ x0: a.x - 1, x1: a.x + 1, z0: 10, z1: 14 });
  const ev = run(w, E.T.BOOST_T + 1.2);
  assert.strictEqual(ev.filter((e) => e.type === 'boost').length, 1);
  assert.ok(a.z > b.z + 5 && a.score > b.score + 30, 'boost is faster and scores double');
  const top = a.boost; assert.strictEqual(top, 0, 'boost wears off');
  for (let i = 0; i < 40; i++) { a.boost = E.T.BOOST_T; run(w, 1.5); }
  assert.ok(b.alive, 'a rival boosting ahead never gets a clean runner caught');
  console.log('✓ boosts speed you up, double the score and wear off'); }

{ for (const t of [0, 60, 400]) { const w = flatWorld(1); w.t = t; w.chaserZ = -E.maxGapAt(t); w.runners[0].stumble = E.T.STUMBLE_T; run(w, 1); assert.ok(w.runners[0].alive); }
  assert.ok(E.speedAt(30) > E.speedAt(0) * 1.3 && E.speedAt(120) > E.speedAt(60) * 1.15);
  console.log('✓ speed keeps climbing, and one trip is survivable at any speed'); }

{ const w = flatWorld(2, 3); const [a, b] = w.runners;
  const lose = () => { a.z = w.chaserZ; return run(w, 0.05); };
  run(w, 1); lose();
  assert.deepStrictEqual([a.lives, a.out, a.alive, w.inGame().length], [2, false, false, 2]);
  const ev = run(w, 1.4); assert.ok(ev.some((e) => e.type === 'respawn') && a.alive && a.bubble > 0);
  assert.ok(Math.abs(a.z - b.z) < 6 && w.gap(a) > 10, 'rejoins the pack, clear of the chaser');
  const s0 = a.score; run(w, 1); assert.strictEqual(a.score, s0, 'no score while floating');
  run(w, 2); assert.ok(a.bubble === 0 && a.grounded && a.score > s0);
  lose(); run(w, 5); lose();
  assert.deepStrictEqual([a.lives, a.out, a.place, w.inGame().length], [0, true, 2, 1]);
  run(w, 3); assert.ok(!a.alive, 'no respawn once out');
  console.log('✓ lives: respawn in a bubble, out at zero'); }

{ // On real courses the bubble must always drop you somewhere survivable.
  let pops = 0, quick = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const w = new E.World(seed, [{ id: 'p0', seat: 0 }], { map: E.MAPS[seed % 4], lives: 5, startT: (seed % 4) * 40 });
    let popAt = -1;
    for (let i = 0; i < 90 / DT && w.inGame().length; i++) {
      for (const e of w.step(DT)) {
        if (e.type === 'pop') { pops++; popAt = w.t; }
        if (e.type === 'die' && popAt >= 0 && w.t - popAt < 0.5) quick++;
      }
    }
  }
  assert.ok(pops > 150); assert.strictEqual(quick, 0, 'nobody dies within half a second of the bubble popping');
  console.log(`✓ ${pops} respawns on random courses, none dropped into a trap`); }

{ // Crusher rows: only one is ever down, with a clear beat between drops.
  const c = new E.Course(3, { only: 'crushers' }); c.ensure(100);
  const all = c.sections.find((s) => s.type === 'crushers').boxes;
  for (const z of new Set(all.map((b) => b.z0))) {
    const row = all.filter((b) => b.z0 === z), o = {};
    let most = 0, open = 0, shortest = 9;
    for (let t = 0; t < 12; t += 0.01) {
      const down = row.filter((b) => E.offsetOf(b, t, o).y < E.T.H).length;
      most = Math.max(most, down);
      if (!down) open += 0.01; else { if (open && t > 2) shortest = Math.min(shortest, open); open = 0; }
    }
    assert.strictEqual(most, 1); assert.ok(shortest > 0.4, 'pause between drops: ' + shortest);
  }
  console.log('✓ crushers drop one at a time with a pause in between'); }

{ // Each saw surface asks for its own move: check against a runner put in its path.
  const hits = (type, mount, y) => {
    let n = 0, all = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const c = new E.Course(seed, { only: type }); c.ensure(90);
      const s = c.sections.find((x) => x.type === type);
      for (const b of s.boxes.filter((q) => q.move && q.move.mount === mount)) {
        for (let t = 0; t < 3; t += 0.25) {
          const o = E.offsetOf(b, t, {}), r = E.makeRunner('a', 0, 0);
          const x = Math.max(-6.15, Math.min(6.15, (b.x0 + b.x1) / 2 + o.x));
          Object.assign(r, { x, y, z: b.z0, sec: s.index, grounded: y === 0 });
          E.stepRunner(c, r, 0.01, t, 1e-4, noop); all++; if (!r.alive) n++;
        }
      }
    }
    return n / all;
  };
  assert.strictEqual(hits('sawGauntlet', 'floor', 0), 1, 'floor saws hit a runner on the ground');
  assert.strictEqual(hits('sawGauntlet', 'floor', 1.6), 0, 'and miss one in the air');
  assert.ok(hits('pendulums', 'swing', 0) > 0.5, 'swinging saws reach a runner on the ground');
  for (const type of ['saw', 'pendulums', 'sawGauntlet', 'doubleSaw']) {
    const c = new E.Course(1, { only: type }); c.ensure(90);
    const rows = new Set(c.sections.find((x) => x.type === type).boxes.map((q) => q.z0));
    assert.ok(rows.size >= 5, type + ' has a long run of rows: ' + rows.size);
  }
  const wall = hits('saw', 'wall', 0); assert.ok(wall > 0.2 && wall < 0.9, 'wall saws make hugging the wall a gamble: ' + wall);
  console.log('✓ floor, swinging and wall saws all bite, five or more rows at a time'); }

{ // Crusher warning: always comes before the drop, and only ever marks one per row.
  const c = new E.Course(3, { only: 'crushers' }); c.ensure(100);
  const all = c.sections.find((s) => s.type === 'crushers').boxes, o = {};
  for (const z of new Set(all.map((b) => b.z0))) {
    const row = all.filter((b) => b.z0 === z), lit = new Map();
    let drops = 0;
    for (let t = 0; t < 32; t += 0.01) {
      const next = row.filter((b) => { const w = E.crusherWarn(b.move, t); return w > 0 && w < 1; });
      assert.ok(next.length <= 1, 'one crusher marked at a time');
      for (const b of row) {
        const warned = E.crusherWarn(b.move, t) > 0, y = E.offsetOf(b, t, o).y;
        if (warned && !lit.has(b)) lit.set(b, t);
        if (!warned) { lit.delete(b); assert.ok(y > 0, 'never down without a warning'); }
        if (warned && lit.get(b) > 0.05 && y < b.move.lift && !b.seen) { drops++; b.seen = true; assert.ok(t - lit.get(b) > E.WARN - 0.1, 'warning leads the drop by ' + (t - lit.get(b))); }
        if (!warned) b.seen = false;
      }
    }
    assert.ok(drops >= 8);
  }
  console.log('✓ each crusher warns well before it drops, one at a time'); }

{ // Toy factory traps. `struck` puts a still runner at x,y in front of one and runs the clock.
  const struck = (type, look, x, y) => {
    const c = new E.Course(4, { only: type }); c.ensure(90);
    const s = c.sections.find((q) => q.type === type), b = s.boxes.filter((q) => q.look === look)[0];
    s.boxes = [b]; // one trap at a time: rows can have a glove on each side
    let hit = false, unwarned = false;
    for (let t = 1; t < 9; t += DT) {
      const r = Object.assign(E.makeRunner('a', 0, 0), { x, y, z: (b.z0 + b.z1) / 2, sec: s.index, grounded: y === 0 });
      E.stepRunner(c, r, 0.01, t, 1e-4, noop);
      if (!r.alive || r.stumble > 0) { hit = r.alive ? 'trip' : 'dead'; if (E.strikeWarn(b.move, t) === 0 && E.offsetOf(b, t, {}).x === 0) unwarned = true; }
    }
    assert.ok(!unwarned, look + ' never strikes without a warning');
    return hit;
  };
  const c = new E.Course(4, { only: 'gloves' }); c.ensure(90);
  const side = Math.sign(c.sections.find((q) => q.type === 'gloves').boxes[0].x0);
  assert.strictEqual(struck('gloves', 'glove', side * 4, 0), 'dead'); assert.strictEqual(struck('gloves', 'glove', -side * 4, 0), false, 'the other half is safe');
  assert.strictEqual(struck('trains', 'train', 0, 0), 'dead'); assert.strictEqual(struck('trains', 'train', 0, 1.4), false, 'trains can be jumped');
  assert.strictEqual(struck('blocks', 'block', 0, 0), 'trip', 'blocks trip you, not kill you');
  for (const map of E.MAPS) {
    const seen = new Set(); for (let i = 1; i <= 14; i++) { const q = new E.Course(i, { map }); q.ensure(2000); q.sections.forEach((x) => seen.add(x.type)); }
    for (const [t, def] of Object.entries(E.SECTIONS)) {
      const belongs = (!def.map || def.map === map) && !(def.not || []).includes(map);
      assert.strictEqual(seen.has(t), belongs, `${t} on ${map}`);
    }
  }
  const other = new E.Course(5, { map: 'none' }); other.ensure(3000);
  assert.ok(!other.sections.some((x) => E.SECTIONS[x.type] && E.SECTIONS[x.type].map), 'map traps stay on their own map');
  console.log('✓ gloves, trains and blocks work, and every map gets exactly its own traps'); }

{ // Goo: no jump, no rescue in the air, and the clean strip still works.
  const jumpAt = (x, goo) => { const w = flatWorld(1), r = w.runners[0]; w.course.sections[0].goo = goo; r.x = x; run(w, 0.05); w.jump('p0'); const ev = run(w, 0.1); return ev.map((e) => e.type); };
  const goo = [{ x0: -6.5, x1: 0, z0: -5, z1: 500 }];
  assert.deepStrictEqual(jumpAt(-3, goo), ['squelch']); assert.deepStrictEqual(jumpAt(3, goo), ['jump']);
  const w = flatWorld(1), r = w.runners[0];
  Object.assign(w.course.sections[0], { goo: [{ x0: -6.5, x1: 6.5, z0: 0, z1: 20 }], floors: [{ x0: -6.5, x1: 6.5, z0: -50, z1: 20 }, { x0: -6.5, x1: 6.5, z0: 25, z1: 900 }] });
  for (let i = 0; i < 4 / DT && r.alive; i++) { if (i % 6 === 0) w.jump('p0'); w.step(DT); }
  assert.strictEqual(r.cause, 'fall', 'mashing jump cannot save you from goo');
  console.log('✓ goo stops you jumping until you reach clean floor'); }

{ // Electric tunnel: safe on your feet, deadly if you jump.
  const c = new E.Course(2, { only: 'tunnel' }); c.ensure(90);
  const s = c.sections.find((q) => q.type === 'tunnel'); s.boxes = s.boxes.filter((q) => q.look === 'grid');
  for (const jump of [false, true]) {
    const r = Object.assign(E.makeRunner('a', 0, 0), { z: s.z0 + 12, sec: s.index });
    if (jump) r.buffer = 0.1;
    for (let t = 1; t < 2.4; t += DT) E.stepRunner(c, r, 12, t, DT, noop);
    assert.strictEqual(r.alive, !jump);
  }
  console.log('✓ the electric tunnel only punishes jumping'); }

{ // Traps that take turns: the whole row is clear for a beat before the next one strikes,
  // and nothing starts flashing until the last one is out of the way.
  for (const type of ['gloves', 'knives', 'burners', 'toast', 'thorns', 'lasers', 'pistons', 'crushers', 'crumble']) for (const seed of [1, 2]) {
    const c = new E.Course(seed, { only: type }); c.ensure(100);
    const sec = c.sections.find((x) => x.type === type), rows = new Map(), o = {};
    const traps = type === 'crumble' ? sec.floors.filter((f) => f.cycle) : sec.boxes.filter((b) => b.move);
    traps.forEach((b) => rows.set(b.z0, (rows.get(b.z0) || []).concat(b)));
    const warns = (b, t) => type === 'crumble' ? E.tileState(b, t).warn : (b.move.axis === 'y' ? E.crusherWarn : E.strikeWarn)(b.move, t);
    const active = (b, t) => {
      if (type === 'crumble') return !E.tileState(b, t).solid;
      E.offsetOf(b, t, o); return b.y0 + o.y < E.T.H && b.y1 + o.y > 0.01 && b.x0 + o.x < 6.49 && b.x1 + o.x > -6.49;
    };
    for (const row of rows.values()) {
      let clear = null, strikes = 0;
      for (let t = 0; t < 30; t += DT) {
        if (!row.some((b) => active(b, t))) { if (clear !== null) clear += DT; continue; }
        assert.ok(!row.some((b) => { const w = warns(b, t); return !active(b, t) && w > 0 && w < 1; }), type + ': the next one flashes while one is still up');
        if (clear > 0) { strikes++; assert.ok(clear > E.PAUSE - 0.03, type + ' only pauses for ' + clear.toFixed(2)); }
        clear = 0;
      }
      assert.ok(strikes >= 4, type + ' still strikes');
    }
  }
  console.log('✓ traps that take turns leave a clear pause in between'); }

{ // Timed traps always warn first, and crumbling floor shakes before it drops.
  assert.ok(E.WARN >= 1.5, 'long enough to see it coming and move');
  for (const type of ['blocks', 'gloves', 'trains', 'knives', 'burners', 'toast', 'lasers', 'pistons', 'thorns', 'rams', 'crushers']) {
    const c = new E.Course(6, { only: type }); c.ensure(90);
    for (const b of c.sections.find((q) => q.type === type).boxes.filter((q) => q.move)) {
      assert.ok(E.dangerZone(b), type + ' marks the floor');
      let lit = 0, strikes = 0, was = E.trapWarn(b.move, 0);
      for (let t = 0; t < 26; t += 0.01) { const w = E.trapWarn(b.move, t); lit = w > 0 ? lit + 0.01 : 0; if (w === 1 && was < 1 && t > 2) { strikes++; assert.ok(lit > E.WARN - 0.05, type + ' warned for ' + lit); } was = w; }
      assert.ok(strikes, type + ' still goes off');
    }
  }
  const c = new E.Course(6, { only: 'crumble' }); c.ensure(90);
  const tiles = c.sections.find((q) => q.type === 'crumble').floors.filter((f) => f.cycle);
  for (const f of tiles) { let shook = 0, solid = true; for (let t = 0; t < 26; t += 0.01) { const s = E.tileState(f, t); if (solid && !s.solid && t > 2) assert.ok(shook > E.WARN - 0.05); shook = s.warn > 0 ? shook + 0.01 : 0; solid = s.solid; } }
  console.log('✓ every timed trap warns before it strikes'); }
