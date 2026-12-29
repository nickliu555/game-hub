/* Bean Run — course generator + runner physics (host-authoritative).
 *
 * Pure logic: no DOM, no WebGL, no sockets. host.js steps it at a fixed
 * timestep, render.js draws it, and scripts/test-endlessrun-engine.js proves
 * every section can be cleared.
 *
 * Units are metres and seconds. x = left(-)/right(+), y = up, z = distance run.
 * Everyone shares one clock, so everyone always has the same running speed;
 * only a stumble costs ground, and that is what lets the chaser catch up.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EndlessRun = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const T = {
    HALF_W: 6.5,          // corridor half width
    R: 0.35,              // runner half width
    H: 1.45,              // runner height
    V0: 12, VMAX: 30, VRAMP: 80,
    STEER: 11, ACC_GROUND: 90, ACC_AIR: 62,
    BOOST_T: 4, BOOST: 0.4, BOOST_SCORE: 2,   // pads: +40% speed and double score
    G: 26, JUMP: 9.6, AIR_JUMP: 8.8,
    COYOTE: 0.1, BUFFER: 0.14,
    WALL_PUSH: 0.35,      // how far the stick must lean into a wall to run on it
    WALL_TIME: 1.1, WALL_G: 4, WALL_VY: 1.5,
    WALL_COYOTE: 0.25,    // after leaving a wall, how long a jump still leaps off it
    KICK_X: 10.5, KICK_Y: 9.2, KICK_LOCK: 0.18,
    STUMBLE_T: 0.7, STUMBLE_LOSS: 6, STUMBLE_SAFE: 1.0,
    LEDGE: 0.6,           // how far below a ledge still counts as making it
    FALL_DEATH: -1.4,
    GAP_START: 16, GAP_END: 11, GAP_TIME: 120, CATCH_UP: 0.1, CHASE: 0.08, CAUGHT: 0.8,
    LIVES: 3, RESPAWN_T: 1.3, BUBBLE_T: 1.6, BUBBLE_Y: 1.3, INV_T: 1.2,
    RUNWAY: 30,
  };

  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function speedAt(t) { return T.V0 + (T.VMAX - T.V0) * (1 - Math.exp(-Math.max(0, t) / T.VRAMP)); }
  function maxGapAt(t) { return T.GAP_START + (T.GAP_END - T.GAP_START) * Math.min(1, Math.max(0, t) / T.GAP_TIME); }

  const W = T.HALF_W;

  // When traps in a row take turns, the last one is fully away for this many seconds
  // before the next one strikes. Longer than any warning, so a trap only ever starts
  // flashing in a row that has just gone clear.
  const PAUSE = 2;
  // Every trap that goes off on a timer shows it this many seconds ahead: time to see it from
  // two rows back, decide, and move.
  const WARN = 1.8;
  /** Cycle length for a row where `n` traps take turns, each busy for `busy` seconds. */
  function turns(n, busy) { return n * (busy + PAUSE); }
  // One slam of a crusher or knife, in seconds.
  const SLAM = { DROP: 0.2, HOLD: 0.3, RISE: 0.35 };
  const SLAM_BUSY = SLAM.DROP + SLAM.HOLD + SLAM.RISE;
  function slamClock(m, t) { return ((((t / m.per + m.ph) % 1) + 1) % 1) * m.per; }
  /** 0 = idle, rising to 1 as this crusher is about to drop; stays 1 until it lifts. */
  function crusherWarn(m, t) {
    const s = slamClock(m, t);
    if (s < SLAM.DROP + SLAM.HOLD) return 1;
    return Math.max(0, 1 - (m.per - s) / WARN);
  }
  /** Crusher height above its resting (down) position. */
  function crusherLift(m, t) {
    const s = slamClock(m, t);
    if (s < SLAM.DROP) return m.lift * (1 - s / SLAM.DROP);
    if (s < SLAM.DROP + SLAM.HOLD) return 0;
    return Math.min(m.lift, m.lift * (s - SLAM.DROP - SLAM.HOLD) / SLAM.RISE);
  }
  // Timings in seconds for the toy factory's own traps.
  const PUNCH = { OUT: 0.16, HOLD: 0.35, BACK: 0.5 };
  const PUNCH_BUSY = PUNCH.OUT + PUNCH.HOLD + PUNCH.BACK, SINK = 0.3; // SINK: pop-ups going back down
  const TRAIN = { CROSS: 2, FROM: 12 };
  const BLOCK = { FALL: 0.35, CROSS: 2.1, FROM: W + 0.9, DROP: 2.6 };
  /** Gloves, trains, blocks, flames, lasers, pop-ups: 0 = idle, rising to 1 as it is about to strike. */
  function strikeWarn(m, t) {
    const s = slamClock(m, t), busy = m.on || (m.axis === 'punch' ? PUNCH.OUT + PUNCH.HOLD : m.axis === 'tumble' ? BLOCK.CROSS : TRAIN.CROSS);
    return s < busy ? 1 : Math.max(0, 1 - (m.per - s) / WARN);
  }
  /** The warning for any timed trap, whatever kind it is. */
  function trapWarn(m, t) { return m.axis === 'y' ? crusherWarn(m, t) : strikeWarn(m, t); }
  /** The part of the floor a timed trap is about to hit: x0, x1, and the side it comes from (0 = all at once). */
  function dangerZone(box) {
    const m = box.move, side = Math.sign(box.x0 + box.x1);
    if (m.axis === 'punch') return { x0: side > 0 ? W - m.reach : -W, x1: side > 0 ? W : m.reach - W, from: side };
    if (m.axis === 'train' || m.axis === 'tumble') return { x0: -W, x1: W, from: -m.dir };
    return m.axis === 'y' || m.axis === 'flare' || m.axis === 'pop' ? { x0: box.x0, x1: box.x1, from: 0 } : null;
  }
  function punchReach(m, t) {
    const s = slamClock(m, t);
    if (s < PUNCH.OUT) return s / PUNCH.OUT;
    if (s < PUNCH.OUT + PUNCH.HOLD) return 1;
    return Math.max(0, 1 - (s - PUNCH.OUT - PUNCH.HOLD) / PUNCH.BACK);
  }
  function offsetOf(box, t, out) {
    out.x = 0; out.y = 0; out.z = 0; out.a = 0;
    const m = box.move;
    if (!m) return out;
    const wave = Math.sin(2 * Math.PI * (t / m.per + m.ph));
    if (m.axis === 'x') out.x = m.amp * wave;
    else if (m.axis === 'up') out.y = m.amp * wave;
    else if (m.axis === 'swing') { out.a = m.arc * wave; out.x = m.len * Math.sin(out.a); out.y = m.len * (1 - Math.cos(out.a)); }
    else if (m.axis === 'punch') out.x = -Math.sign(box.x0 + box.x1) * m.reach * punchReach(m, t);
    else if (m.axis === 'train') out.x = m.dir * TRAIN.FROM * (Math.min(1, slamClock(m, t) / TRAIN.CROSS) * 2 - 1);
    else if (m.axis === 'tumble') {
      // Drops from a chute in one wall, bounces across, and leaves by the other.
      const s = Math.min(slamClock(m, t), BLOCK.CROSS), k = s / BLOCK.CROSS;
      out.x = m.dir * BLOCK.FROM * (k * 2 - 1);
      out.y = s < BLOCK.FALL ? BLOCK.DROP * (1 - (s / BLOCK.FALL) * (s / BLOCK.FALL)) : 0.3 * Math.abs(Math.sin((s - BLOCK.FALL) * 6));
      out.a = -m.dir * k * Math.PI * 4;
    } else if (m.axis === 'flare') {
      // On for `on` seconds of each cycle; parked far below while off.
      out.y = slamClock(m, t) < m.on ? 0 : -50;
    } else if (m.axis === 'pop') {
      // Springs up through the floor, stays `on` seconds, then sinks back.
      const s = slamClock(m, t), down = -(box.y1 - box.y0) - 0.2;
      out.y = s < 0.12 ? down * (1 - s / 0.12) : s < m.on ? 0 : Math.max(down, down * (s - m.on) / SINK);
    } else if (m.axis === 'roll') {
      // Rolls the length of its section toward the runners, then starts again.
      const k = slamClock(m, t) / m.per;
      out.z = m.len * (0.5 - k); out.a = m.len * k;
      if (k < 0.05 || k > 0.95) out.y = -50;
    } else out.y = crusherLift(m, t);
    return out;
  }

  // ---------------- Sections ----------------
  // Lengths are for the starting speed and get stretched as the run speeds up.
  // `b` is the builder: b.floor(x0,x1,z0,z1), b.boost(x,z), b.box(look,x0,x1,y0,y1,z,depth,move).
  const CEILING = 5.6; // height of the beams that swinging saws hang from

  // Saws come on every surface, and each asks for a different move.
  /** Slides along the floor: jump it, or time it. */
  function floorSaw(b, x, z, amp, per, ph) {
    b.box('saw', x - 0.9, x + 0.9, 0, 1.1, z, 0.4, { axis: 'x', amp: amp, per: per, ph: ph, mount: 'floor' });
  }
  /** Swings from a beam, lowest in the middle of its arc: steer around it. */
  function swingSaw(b, x, z, arc, per, ph) {
    const y = 1.05;
    b.box('saw', x - 0.9, x + 0.9, y - 0.9, y + 0.9, z, 0.4, { axis: 'swing', arc: arc, len: CEILING - y, per: per, ph: ph, mount: 'swing' });
  }
  /** Rides up and down a side wall (-1 left, 1 right): no hugging the wall. */
  function wallSaw(b, side, z, per, ph) {
    const x = side * (W - 0.25);
    b.box('saw', x - 0.9, x + 0.9, 1.1, 2.9, z, 0.4, { axis: 'up', amp: 1.3, per: per, ph: ph, mount: 'wall' });
  }

  /** Springs out of a side wall (-1 left, 1 right) as far as the middle. */
  function glove(b, side, z, per, ph) {
    b.box('glove', side > 0 ? W : -W - 7, side > 0 ? W + 7 : -W, 0.3, 1.75, z, 1.2, { axis: 'punch', reach: 6.7, per: per, ph: ph });
  }

  // A section with a `map` only turns up on that map.
  const SECTIONS = {
    blocks: { tier: 1, len: 40, map: 'factory', build: function (b) {
      b.floor(-W, W, 0, 40);
      const ph = b.rnd();
      for (let i = 0; i < 5; i++) b.box('block', -0.7, 0.7, 0, 1.4, 5 + i * 7.5, 1.4, { axis: 'tumble', dir: i % 2 ? 1 : -1, per: turns(1, BLOCK.CROSS), ph: ph + i * 0.3 });
      b.boost(0, 16);
    } },
    gloves: { tier: 1, len: 44, map: 'factory', build: function (b) {
      b.floor(-W, W, 0, 44);
      const ph = b.rnd(), per = turns(2, PUNCH_BUSY);
      for (let i = 0; i < 4; i++) { glove(b, -1, 7 + i * 10, per, ph + i * 0.35); glove(b, 1, 7 + i * 10, per, ph + i * 0.35 + 0.5); }
    } },
    trains: { tier: 2, len: 42, map: 'factory', build: function (b) {
      b.floor(-W, W, 0, 42);
      const ph = b.rnd();
      for (let i = 0; i < 3; i++) b.box('train', -2.75, 2.75, 0, 1.15, 8 + i * 13, 1.2, { axis: 'train', dir: i % 2 ? 1 : -1, per: turns(1, TRAIN.CROSS), ph: ph + i * 0.4 });
      b.boost(0, 27);
    } },
    beltMaze: { tier: 2, len: 50, map: 'factory', build: function (b) {
      b.floor(-W, W, 0, 50);
      [[2, 6], [18, -6], [34, 6]].forEach(function (row, i) {
        const z = row[0], right = row[1] > 0;
        b.belt(-W, W, z, z + 13, row[1]);
        b.box('spikes', right ? 0.5 : -W, right ? W : -0.5, 0, 0.55, z + 9, 5);
        if (i === 1) b.boost(3.6, z + 9);
      });
    } },
    // ---- Giant kitchen ----
    knives: { tier: 1, len: 46, map: 'kitchen', build: function (b) {
      // Every other knife chops while its neighbours lift.
      b.floor(-W, W, 0, 46);
      const ph = b.rnd();
      for (let row = 0; row < 5; row++) {
        for (let i = 0; i < 5; i++) {
          const x = -W + 1.3 + i * 2.6;
          b.box('knife', x - 1.15, x + 1.15, 0, 2.3, 6 + row * 9, 0.4, { axis: 'y', lift: 3.3, per: turns(2, SLAM_BUSY), ph: ph + row * 0.3 + (i % 2) * 0.5 });
        }
      }
    } },
    burners: { tier: 1, len: 48, map: 'kitchen', build: function (b) {
      b.floor(-W, W, 0, 48);
      const ph = b.rnd();
      for (let row = 0; row < 5; row++) {
        [-4.3, 0, 4.3].forEach(function (x, i) {
          b.box('flame', x - 1.5, x + 1.5, 0, 2.6, 6 + row * 9.5, 2.4, { axis: 'flare', on: 1, per: turns(2, 1), ph: ph + row * 0.3 + (i % 2) * 0.5 });
        });
      }
      b.boost(0, 20);
    } },
    toast: { tier: 1, len: 40, map: 'kitchen', build: function (b) {
      b.floor(-W, W, 0, 40);
      const ph = b.rnd();
      for (let row = 0; row < 5; row++) {
        [-4.8, -1.6, 1.6, 4.8].forEach(function (x, i) {
          b.box('toast', x - 0.8, x + 0.8, 0, 1.5, 5 + row * 7.5, 0.6, { axis: 'pop', on: 0.9, per: turns(2, 0.9 + SINK), ph: ph + row * 0.25 + (i % 2) * 0.5 });
        });
      }
    } },
    pins: { tier: 2, len: 56, map: 'kitchen', build: function (b) {
      b.floor(-W, W, 0, 56);
      const ph = b.rnd();
      for (let i = 0; i < 2; i++) b.box('pin', -W + 0.5, W - 0.5, 0, 0.95, 28, 0.95, { axis: 'roll', len: 52 * b.s, per: 7, ph: ph + i * 0.5 });
      b.boost(3.8, 20);
    } },

    // ---- Science lab ----
    lasers: { tier: 1, len: 50, map: 'lab', build: function (b) {
      // Half-width gates take turns; the low beams between them are always on.
      b.floor(-W, W, 0, 50);
      const ph = b.rnd();
      for (let row = 0; row < 4; row++) {
        [-1, 1].forEach(function (side) {
          b.box('laser', side < 0 ? -W : 0.1, side < 0 ? -0.1 : W, 0, 4, 7 + row * 12, 0.3, { axis: 'flare', on: 1.2, per: turns(2, 1.2), ph: ph + row * 0.35 + (side > 0 ? 0.5 : 0) });
        });
        if (row < 3) b.box('beam', -W, W, 0.3, 0.55, 13 + row * 12, 0.3);
      }
    } },
    pistons: { tier: 1, len: 46, map: 'lab', build: function (b) {
      b.floor(-W, W, 0, 46);
      const ph = b.rnd();
      for (let row = 0; row < 5; row++) {
        [-1, 1].forEach(function (side) {
          b.box('piston', side > 0 ? W : -W - 7, side > 0 ? W + 7 : -W, 0.1, 2.4, 6 + row * 8.5, 1.5, { axis: 'punch', reach: 5.2, per: turns(2, PUNCH_BUSY), ph: ph + row * 0.4 + (row % 2 ? 0 : side > 0 ? 0.5 : 0) });
        });
      }
    } },
    goo: { tier: 1, len: 52, map: 'lab', build: function (b) {
      // Only the clean strip lets you jump the gap.
      const strips = [-3.6, 3.4, 0];
      b.floor(-W, W, 0, 13); b.floor(-W, W, 18, 30); b.floor(-W, W, 35, 45); b.floor(-W, W, 49, 52);
      [[5, 13], [22, 30], [37.5, 45]].forEach(function (z, i) {
        const c = strips[i];
        b.goo(-W, c - 1.3, z[0], z[1]); b.goo(c + 1.3, W, z[0], z[1]);
      });
    } },
    tunnel: { tier: 2, len: 50, map: 'lab', build: function (b) {
      // Live grid just overhead: weave through, feet on the floor.
      b.floor(-W, W, 0, 50);
      b.box('grid', -W, W, 1.75, 2, 25, 40 * b.s);
      let open = Math.floor(b.rnd() * 5);
      [10, 18, 26, 34, 42].forEach(function (z, row) {
        // The gap never moves further than you can steer between rows.
        if (row) open = Math.max(0, Math.min(4, open + Math.floor(b.rnd() * 5) - 2));
        for (let i = 0; i < 6; i++) {
          if (i === open || i === open + 1) continue;
          const x = -5.4 + i * 2.16;
          b.box('crate', x - 0.8, x + 0.8, 0, 1, z, 1);
        }
        if (row === 2) b.boost(-5.4 + (open + 0.5) * 2.16, z);
      });
    } },
    vats: { tier: 2, len: 50, map: 'lab', build: function (b) {
      b.floor(-W, W, 0, 4);
      b.floor(-5.5, -2.5, 8, 14); b.floor(1.5, 5, 9, 15);
      b.floor(-2, 1.5, 19, 24); b.floor(3, 6, 27, 33); b.floor(-5.5, -2.5, 27, 33);
      b.floor(-1.6, 1.6, 37, 43); b.floor(-W, W, 47, 50);
      b.boost(0, 40);
    } },

    // ---- Jungle temple ----
    boulders: { tier: 1, len: 60, map: 'temple', build: function (b) {
      b.floor(-W, W, 0, 60);
      const ph = b.rnd();
      [-4.3, 0, 4.3].forEach(function (x, i) {
        b.box('boulder', x - 1.45, x + 1.45, 0, 2.9, 30, 2.4, { axis: 'roll', len: 56 * b.s, per: 6.6, ph: ph + i / 3 });
      });
    } },
    crumble: { tier: 1, len: 44, map: 'temple', build: function (b) {
      // Slabs shake, drop, and rise again. Neighbours never go together.
      b.floor(-W, W, 0, 4); b.floor(-W, W, 38, 44);
      const ph = b.rnd();
      for (let row = 0; row < 4; row++) {
        for (let i = 0; i < 4; i++) {
          const x = -W + i * 3.25;
          b.floor(x + 0.1, x + 3.15, 4 + row * 8.5 + 0.15, 4 + (row + 1) * 8.5 - 0.15, { per: turns(4, CRUMBLE.DOWN), ph: ph + ((i + row * 2) % 4) / 4 });
        }
      }
    } },
    thorns: { tier: 1, len: 50, map: 'temple', build: function (b) {
      b.floor(-W, W, 0, 50);
      const ph = b.rnd();
      for (let row = 0; row < 6; row++) {
        [[-W, -2.2], [-2.1, 2.1], [2.2, W]].forEach(function (x, i) {
          b.box('thorns', x[0], x[1], 0, 1.3, 5 + row * 8, 1.6, { axis: 'pop', on: 0.9, per: turns(2, 0.9 + SINK), ph: ph + row * 0.3 + (i % 2) * 0.5 });
        });
      }
      b.boost(0, 25);
    } },
    rams: { tier: 2, len: 54, map: 'temple', build: function (b) {
      b.floor(-W, W, 0, 23); b.floor(-W, W, 27.5, 54);
      const ph = b.rnd();
      [6, 14, 33, 41, 49].forEach(function (z, row) {
        const side = row % 2 ? 1 : -1;
        b.box('ram', side > 0 ? W : -W - 7, side > 0 ? W + 7 : -W, 0, 2.8, z, 2, { axis: 'punch', reach: 6.9, per: turns(1, PUNCH_BUSY), ph: ph + row * 0.37 });
      });
      b.box('spikes', -W, W, 0, 0.55, 37, 1.4);
    } },

    // ---- Everywhere ----
    crates: { tier: 0, len: 24, build: function (b) {
      b.floor(-W, W, 0, 24);
      [4, 15].forEach(function (z, row) {
        const open = Math.floor(b.rnd() * 6);
        for (let i = 0; i < 6; i++) {
          const x = -5.4 + i * 2.16;
          if (i === open) { if (row) b.boost(x, z); continue; }
          if (b.rnd() < 0.3) continue;
          b.box('crate', x - 0.8, x + 0.8, 0, 1.3, z, 1.4);
        }
      });
    } },
    hurdles: { tier: 0, len: 24, build: function (b) {
      b.floor(-W, W, 0, 24);
      b.box('hurdle', -W, W, 0, 0.8, 4, 0.4);
      b.box('hurdle', -W, 2.4, 0, 0.8, 16, 0.4);
    } },
    pit: { tier: 0, len: 14, build: function (b) {
      b.floor(-W, W, 0, 4); b.floor(-W, W, 9.5, 14);
    } },
    halfFloor: { tier: 0, len: 30, build: function (b) {
      b.floor(-W, W, 0, 4); b.floor(-W, -0.8, 4, 14); b.floor(-W, W, 14, 18);
      b.floor(0.8, W, 18, 27); b.floor(-W, W, 27, 30);
      b.boost(-3.6, 9);
    } },
    fork: { tier: 1, len: 32, build: function (b) {
      // Safe side: hop two hurdles. Fast side: spikes, but with boosts.
      b.floor(-W, W, 0, 5); b.floor(-W, -1.2, 5, 27); b.floor(1.2, W, 5, 27); b.floor(-W, W, 27, 32);
      b.box('hurdle', -W, -1.2, 0, 0.8, 11, 0.4); b.box('hurdle', -W, -1.2, 0, 0.8, 21, 0.4);
      b.boost(3.8, 8); b.box('spikes', 1.2, W, 0, 0.55, 14, 1.6); b.boost(3.8, 20); b.box('spikes', 1.2, 3, 0, 0.55, 25, 1.6);
    } },
    spikes: { tier: 1, len: 26, build: function (b) {
      b.floor(-W, W, 0, 26);
      b.box('spikes', -W, W, 0, 0.55, 5, 1.6);
      b.box('spikes', -W, 2.2, 0, 0.55, 17, 1.6);
      b.boost(4.4, 17);
    } },
    saw: { tier: 1, len: 48, build: function (b) {
      b.floor(-W, W, 0, 48);
      const ph = b.rnd();
      floorSaw(b, -3.3, 6, 2.3, 2.2, ph); floorSaw(b, 3.3, 6, 2.3, 2.2, ph + 0.5);
      swingSaw(b, -3.2, 15, 0.55, 2.6, ph); swingSaw(b, 3.2, 15, 0.55, 2.6, ph + 0.5);
      floorSaw(b, 0, 24, 3.4, 2.2, ph + 0.25); wallSaw(b, -1, 24, 1.9, ph); wallSaw(b, 1, 24, 1.9, ph + 0.5);
      swingSaw(b, 0, 33, 0.95, 2.6, ph + 0.4);
      floorSaw(b, -3.3, 42, 2.3, 2, ph + 0.5); floorSaw(b, 3.3, 42, 2.3, 2, ph);
    } },
    pendulums: { tier: 1, len: 52, build: function (b) {
      b.floor(-W, W, 0, 52);
      const ph = b.rnd();
      for (let i = 0; i < 6; i++) {
        const z = 6 + i * 8;
        if (i % 2) { swingSaw(b, -3.4, z, 0.6, 2.5, ph + i * 0.2); swingSaw(b, 3.4, z, 0.6, 2.5, ph + i * 0.2); }
        else swingSaw(b, 0, z, 0.95, 2.6, ph + i * 0.2);
      }
      b.boost(0, 10);
    } },
    columns: { tier: 1, len: 32, build: function (b) {
      b.floor(-W, W, 0, 32);
      [[-4.4, 0, 4.4], [-2.2, 2.2], [-4.4, 0, 4.4]].forEach(function (row, i) {
        row.forEach(function (x) { b.box('pillar', x - 0.6, x + 0.6, 0, 6, 5 + i * 10, 0.9); });
      });
      b.boost(0, 10); b.boost(2.2, 25);
    } },
    gates: { tier: 1, len: 36, build: function (b) {
      b.floor(-W, W, 0, 36);
      b.box('pillar', -W, 1, 0, 6, 8, 0.9);
      b.box('pillar', -1, W, 0, 6, 28, 0.9);
    } },
    widePit: { tier: 1, len: 20, build: function (b) {
      b.floor(-W, W, 0, 4); b.floor(-W, W, 14.5, 20);
    } },
    islands: { tier: 1, len: 42, build: function (b) {
      b.floor(-W, W, 0, 4);
      b.floor(-6, -2, 8, 15); b.floor(2, 6, 8, 15);
      b.floor(-2, 2, 19, 26);
      b.floor(-6, -2, 30, 37); b.floor(2, 6, 30, 37);
      b.floor(-W, W, 39, 42);
      b.boost(4, 11.5);
    } },
    belt: { tier: 1, len: 28, not: ['temple'], build: function (b) {
      b.floor(-W, W, 0, 28); b.belt(-W, W, 2, 24, 5);
      b.box('spikes', 1.6, W, 0, 0.55, 13, 9);
      b.box('crate', -5.6, -4, 0, 1.3, 20, 1.4);
      b.boost(-2.4, 11);
    } },
    wallRun: { tier: 2, len: 30, wall: true, build: function (b) {
      b.floor(-W, W, 0, 4); b.floor(-W, W, 25, 30);
    } },
    sawGauntlet: { tier: 2, len: 60, build: function (b) {
      // Six rows of floor saws, three or four across.
      b.floor(-W, W, 0, 60);
      const ph = b.rnd();
      for (let i = 0; i < 6; i++) {
        (i % 2 ? [-4.8, -1.6, 1.6, 4.8] : [-4.2, 0, 4.2]).forEach(function (x, k) {
          floorSaw(b, x, 6 + i * 9.5, i % 2 ? 0.7 : 1.1, 2, ph + i * 0.3 + k * 0.5);
        });
      }
    } },
    wallSaws: { tier: 2, len: 32, wall: true, build: function (b) {
      b.floor(-W, W, 0, 4); b.floor(-W, W, 25, 32);
      const ph = b.rnd();
      wallSaw(b, -1, 16, 2.4, ph); wallSaw(b, 1, 16, 2.4, ph + 0.5);
    } },
    crushers: { tier: 2, len: 34, not: ['kitchen', 'temple'], build: function (b) {
      b.floor(-W, W, 0, 34);
      [7, 18, 29].forEach(function (z, row) {
        const base = b.rnd();
        for (let i = 0; i < 4; i++) {
          const x = -W + 1.625 + i * 3.25;
          b.box('crusher', x - 1.5, x + 1.5, 0, 2.2, z, 2, { axis: 'y', lift: 3.6, per: turns(4, SLAM_BUSY), ph: base + ((i * (row % 2 ? 3 : 1)) % 4) / 4 });
        }
      });
    } },
    bridge: { tier: 2, len: 32, build: function (b) {
      b.floor(-W, W, 0, 4);
      b.floor(-4.8, -2.4, 4, 14); b.floor(2.4, 4.8, 4, 14);
      b.floor(-1.2, 1.2, 17.5, 28); b.floor(-W, W, 28, 32);
      b.boost(0, 22);
    } },
    doubleSaw: { tier: 3, len: 64, build: function (b) {
      b.floor(-W, W, 0, 64);
      const ph = b.rnd();
      const pair = function (z, p) { floorSaw(b, -3.3, z, 2.3, 1.8, p); floorSaw(b, 3.3, z, 2.3, 1.8, p); };
      const swings = function (z, p) {
        swingSaw(b, -3.3, z, 0.6, 2, p); swingSaw(b, 3.3, z, 0.6, 2, p + 0.5);
        wallSaw(b, -1, z, 1.7, p); wallSaw(b, 1, z, 1.7, p + 0.5);
      };
      pair(7, ph); pair(10, ph + 0.5); swings(21, ph);
      pair(32, ph + 0.25); pair(35, ph + 0.75); swings(46, ph + 0.4);
      [-4.2, 0, 4.2].forEach(function (x, k) { floorSaw(b, x, 57, 1.1, 1.8, ph + k * 0.5); });
    } },
    wallSpikes: { tier: 3, len: 38, wall: true, build: function (b) {
      b.floor(-W, W, 0, 4); b.floor(-W, W, 25, 38);
      b.box('spikes', -W, W, 0, 0.55, 33, 1.6);
    } },
  };
  const DEADLY = { spikes: true, saw: true, pillar: true, crusher: true, glove: true, train: true,
    knife: true, flame: true, pin: true, laser: true, beam: true, piston: true, grid: true, boulder: true, thorns: true, ram: true };
  const MAPS = ['factory', 'kitchen', 'lab', 'temple'];
  const TIER_FROM = [0, 110, 280, 560];

  class Course {
    constructor(seed, opts) {
      this.rnd = mulberry(seed);
      this.map = (opts && opts.map) || 'factory';
      this.now = (opts && opts.startT) || 0;
      this.only = opts && opts.only;        // tests: repeat a single section type
      this.genT = (opts && opts.startT) || 0;
      this.end = 0;
      this.sections = [];
      this.last = null;
      this._flat(T.RUNWAY);
    }
    _advance(len) {
      let left = len;
      while (left > 0) { const v = speedAt(this.genT); const d = Math.min(left, v * 0.1); this.genT += d / v; left -= d; }
      this.end += len;
    }
    _flat(len) {
      const z0 = this.end - (this.sections.length ? 0 : 20);
      this.sections.push({ type: 'flat', index: this.sections.length, z0: z0, z1: this.end + len, wall: false,
        floors: [{ x0: -W, x1: W, z0: z0, z1: this.end + len }], boxes: [], belts: [], pads: [] });
      this._advance(len);
    }
    _pick() {
      if (this.only) return this.only;
      const z = this.end, bag = [];
      for (const name in SECTIONS) {
        const tier = SECTIONS[name].tier, map = SECTIONS[name].map;
        if ((map && map !== this.map) || (SECTIONS[name].not || []).indexOf(this.map) >= 0) continue;
        if (z < TIER_FROM[tier] || name === this.last) continue;
        const n = z > TIER_FROM[2] ? tier + 1 : 2;
        for (let i = 0; i < n; i++) bag.push(name);
      }
      return bag[Math.floor(this.rnd() * bag.length)];
    }
    _add(name) {
      const def = SECTIONS[name];
      const v = speedAt(this.genT);
      const s = Math.pow(v / T.V0, 0.6);
      const flip = this.rnd() < 0.5;
      const z0 = this.end, len = def.len * s;
      const sec = { type: name, index: this.sections.length, z0: z0, z1: z0 + len, wall: !!def.wall, floors: [], boxes: [], belts: [], pads: [] };
      const X = function (a, b) { return flip ? [-b, -a] : [a, b]; };
      let id = 0;
      def.build({
        rnd: this.rnd,
        s: s,
        floor: function (a, b, za, zb, cycle) { const x = X(a, b), f = { x0: x[0], x1: x[1], z0: z0 + za * s, z1: z0 + zb * s }; if (cycle) f.cycle = cycle; sec.floors.push(f); },
        goo: function (a, b, za, zb) { const x = X(a, b); (sec.goo = sec.goo || []).push({ x0: x[0], x1: x[1], z0: z0 + za * s, z1: z0 + zb * s }); },
        belt: function (a, b, za, zb, push) { const x = X(a, b); sec.belts.push({ x0: x[0], x1: x[1], z0: z0 + za * s, z1: z0 + zb * s, push: flip ? -push : push }); },
        boost: function (a, z) { const x = flip ? -a : a, c = z0 + z * s; sec.pads.push({ x0: x - 1.1, x1: x + 1.1, z0: c - 1.7, z1: c + 1.7 }); },
        box: function (look, a, b, y0, y1, zc, depth, move) {
          const x = X(a, b), c = z0 + zc * s;
          sec.boxes.push({ id: sec.index + ':' + id++, look: look, deadly: !!DEADLY[look], x0: x[0], x1: x[1], y0: y0, y1: y1, z0: c - depth / 2, z1: c + depth / 2, move: move || null });
        },
      });
      this.sections.push(sec);
      this._advance(len);
      this.last = name;
    }
    ensure(z) {
      while (this.end < z) {
        this._add(this._pick());
        this._flat(Math.max(4, 9 - this.end / 200) * Math.pow(speedAt(this.genT) / T.V0, 0.6));
      }
    }
    /** Index of the section containing z, searching from a hint. */
    indexAt(z, hint) {
      let i = Math.min(Math.max(0, hint | 0), this.sections.length - 1);
      while (i > 0 && z < this.sections[i].z0) i--;
      while (i < this.sections.length - 1 && z >= this.sections[i].z1) i++;
      return i;
    }
  }

  // ---------------- Runner ----------------
  function makeRunner(id, seat, x) {
    return {
      id: id, seat: seat, x: x, y: 0, z: 0, vx: 0, vy: 0, dir: 0,
      grounded: true, airJump: true, coyote: 0, buffer: 0,
      wall: 0, wallT: 0, lastWall: 0, wallCoyote: 0, lock: 0,
      stumble: 0, safe: 0, boost: 0, score: 0, sec: 0, alive: true, cause: null, deadT: 0, place: 0,
      stuck: false, lives: 1, out: false, counted: false, bubble: 0, inv: 0,
      hit: null,
    };
  }

  const off = { x: 0, y: 0 };
  const CRUMBLE = { DOWN: 1.2 };
  /** Crumbling floor tiles drop away on a cycle: { solid, y, warn }. */
  function tileState(f, t) {
    const s = slamClock(f.cycle, t);
    if (s < CRUMBLE.DOWN) return { solid: false, y: s < 0.8 ? -14 * s * s : -3 * (CRUMBLE.DOWN - s) / 0.4, warn: 0 };
    return { solid: true, y: 0, warn: Math.max(0, 1 - (f.cycle.per - s) / WARN) };
  }
  /** The floor below a runner. `sure` only counts floor that never drops. */
  function floorUnder(course, r, sure) {
    for (let i = Math.max(0, r.sec - 1); i <= Math.min(course.sections.length - 1, r.sec + 1); i++) {
      const fl = course.sections[i].floors;
      for (let k = 0; k < fl.length; k++) {
        const f = fl[k];
        if (f.cycle && (sure || !tileState(f, course.now).solid)) continue;
        if (r.x > f.x0 - 0.2 && r.x < f.x1 + 0.2 && r.z >= f.z0 - 0.15 && r.z <= f.z1 + 0.15) return f;
      }
    }
    return null;
  }
  function die(r, cause, emit) {
    if (!r.alive) return;
    r.alive = false; r.cause = cause; r.score = Math.floor(r.score); r.boost = 0;
    r.wall = 0; r.grounded = false; r.deadT = 0;
    if (cause !== 'fall') { r.vy = cause === 'crusher' ? 0 : 7; r.vx = -r.vx * 0.3; }
    emit({ type: 'die', id: r.id, cause: cause });
  }
  function doJump(r, emit) {
    r.buffer = 0;
    const wall = r.wall || (r.wallCoyote > 0 ? r.lastWall : 0);
    if (wall) {
      r.vy = T.KICK_Y; r.vx = -wall * T.KICK_X; r.lastWall = wall; r.wall = 0; r.wallCoyote = 0;
      r.lock = T.KICK_LOCK; r.airJump = true; emit({ type: 'kick', id: r.id }); return true;
    }
    if (r.grounded && r.stuck) { emit({ type: 'squelch', id: r.id }); return false; }
    if (r.grounded || r.coyote > 0) {
      r.vy = T.JUMP; r.grounded = false; r.coyote = 0; emit({ type: 'jump', id: r.id }); return true;
    }
    if (r.airJump) { r.vy = T.AIR_JUMP; r.airJump = false; emit({ type: 'airJump', id: r.id }); return true; }
    return false;
  }

  /** Is there floor from here to `dist` ahead, at this x? */
  function clearAhead(course, r, dist) {
    const probe = { x: r.x, z: r.z, sec: r.sec };
    for (let d = 0; d <= dist; d += 1) {
      probe.z = r.z + d; probe.sec = course.indexAt(probe.z, probe.sec);
      if (!floorUnder(course, probe, true)) return false;
    }
    return true;
  }
  /** Back from a lost life: float over the traps, then drop onto safe floor. */
  function stepBubble(course, r, v, dt, emit) {
    const acc = T.ACC_AIR * dt, lim = W - T.R;
    r.vx += Math.max(-acc, Math.min(acc, r.dir * T.STEER - r.vx));
    r.x = Math.max(-lim, Math.min(lim, r.x + r.vx * dt));
    r.z += v * dt; r.y = T.BUBBLE_Y; r.buffer = 0;
    r.sec = course.indexAt(r.z, r.sec);
    r.bubble -= dt;
    if (r.bubble > 0) return;
    if (clearAhead(course, r, v * 0.65)) { r.bubble = 0; r.inv = T.INV_T; emit({ type: 'pop', id: r.id }); }
    else r.bubble = 1e-6;
  }

  /** Advance one runner. `v` is the shared speed, `t` the shared clock. */
  function stepRunner(course, r, v, t, dt, emit) {
    course.now = t;
    if (!r.alive) {
      r.deadT += dt;
      if (r.cause === 'crusher' || r.cause === 'caught') return;
      r.vy -= T.G * dt; r.y += r.vy * dt; r.x += r.vx * dt;
      r.z += (r.cause === 'fall' ? v * 0.35 : -2.5) * dt * Math.max(0, 1 - r.deadT);
      if (r.y < 0 && r.y > -0.6 && r.cause !== 'fall' && floorUnder(course, r)) { r.y = 0; r.vy = Math.abs(r.vy) > 3 ? -r.vy * 0.35 : 0; }
      return;
    }
    if (r.bubble > 0) { stepBubble(course, r, v, dt, emit); return; }
    r.inv = Math.max(0, r.inv - dt);
    r.stumble = Math.max(0, r.stumble - dt);
    r.safe = Math.max(0, r.safe - dt);
    r.coyote = Math.max(0, r.coyote - dt);
    r.wallCoyote = Math.max(0, r.wallCoyote - dt);
    r.lock = Math.max(0, r.lock - dt);

    if (r.buffer > 0) {
      const aboutToLand = !r.grounded && !r.wall && r.coyote <= 0 && r.vy < 0 && r.y > 0 && r.y + r.vy * 0.07 < 0 && floorUnder(course, r);
      if (!aboutToLand) doJump(r, emit);
      r.buffer = Math.max(0, r.buffer - dt);
    }

    r.boost = Math.max(0, r.boost - dt);
    if (r.boost > 0) v *= 1 + T.BOOST * Math.min(1, r.boost / 0.5);

    const target = r.lock > 0 ? r.vx : r.dir * T.STEER;
    const acc = (r.grounded ? T.ACC_GROUND : T.ACC_AIR) * dt;
    r.vx += Math.max(-acc, Math.min(acc, target - r.vx));

    r.z += v * dt;
    r.score += v * dt * (r.boost > 0 ? T.BOOST_SCORE : 1);
    r.x += r.vx * dt;
    r.sec = course.indexAt(r.z, r.sec);
    const sec = course.sections[r.sec];
    if (r.grounded) {
      for (let i = 0; i < sec.belts.length; i++) {
        const b = sec.belts[i];
        if (r.x > b.x0 && r.x < b.x1 && r.z > b.z0 && r.z < b.z1) r.x += b.push * dt;
      }
    }

    if (r.grounded) {
      for (let i = 0; i < sec.pads.length; i++) {
        const p = sec.pads[i];
        if (r.x + 0.2 < p.x0 || r.x - 0.2 > p.x1 || r.z < p.z0 || r.z > p.z1) continue;
        if (r.boost < T.BOOST_T - 0.5) emit({ type: 'boost', id: r.id });
        r.boost = T.BOOST_T;
      }
    }

    const lim = W - T.R;
    const side = r.x >= lim - 0.02 ? 1 : (r.x <= -lim + 0.02 ? -1 : 0);
    r.x = Math.max(-lim, Math.min(lim, r.x));

    if (r.wall) {
      r.wallT += dt;
      if (r.dir * r.wall < T.WALL_PUSH || r.wallT > T.WALL_TIME) { r.lastWall = r.wall; r.wall = 0; r.wallCoyote = T.WALL_COYOTE; }
    } else if (!r.grounded && side && r.dir * side >= T.WALL_PUSH && r.lastWall !== side && r.lock <= 0 && r.y > 0.25) {
      r.wall = side; r.wallT = 0; r.vy = Math.max(r.vy * 0.4, T.WALL_VY); r.airJump = true;
      emit({ type: 'wall', id: r.id });
    }

    const wasGrounded = r.grounded;
    r.vy -= (r.wall ? T.WALL_G : T.G) * dt;
    r.y += r.vy * dt;
    const f = floorUnder(course, r);
    if (r.y <= 0 && r.vy <= 0 && f && r.y > -T.LEDGE) {
      r.y = 0; r.vy = 0; r.airJump = true; r.wall = 0; r.lastWall = 0; r.wallCoyote = 0;
      if (!wasGrounded) { r.grounded = true; emit({ type: 'land', id: r.id }); }
    } else if (wasGrounded) { r.grounded = false; r.coyote = r.stuck ? 0 : T.COYOTE; }
    // Goo holds your feet: no jump, and no saving yourself in the air if you slide off the edge.
    r.stuck = false;
    if (r.grounded && sec.goo) {
      for (let i = 0; i < sec.goo.length; i++) {
        const g = sec.goo[i];
        // Reaches just past its end, because feet can overhang a ledge by a few cm.
        if (r.x > g.x0 && r.x < g.x1 && r.z > g.z0 && r.z < g.z1 + 0.3) { r.stuck = true; r.airJump = false; }
      }
    }
    if (r.y < T.FALL_DEATH) { die(r, 'fall', emit); return; }

    if (r.inv > 0) return;
    for (let i = Math.max(0, r.sec - 1); i <= Math.min(course.sections.length - 1, r.sec + 1); i++) {
      const bx = course.sections[i].boxes;
      for (let k = 0; k < bx.length; k++) {
        const b = bx[k];
        const slides = b.move && b.move.axis === 'roll';
        if (!slides && (r.z + 0.25 < b.z0 || r.z - 0.25 > b.z1)) continue;
        offsetOf(b, t, off);
        if (slides && (r.z + 0.25 < b.z0 + off.z || r.z - 0.25 > b.z1 + off.z)) continue;
        // Deadly hitboxes are a touch smaller than they look, in the player's favour.
        const m = b.deadly ? 0.14 : 0.06;
        if (r.x + T.R - m < b.x0 + off.x || r.x - T.R + m > b.x1 + off.x) continue;
        if (r.y + m > b.y1 + off.y || r.y + T.H - m < b.y0 + off.y) continue;
        if (b.deadly) { die(r, b.look, emit); return; }
        if (r.safe <= 0 && r.hit !== b.id) {
          r.hit = b.id; r.boost = 0; r.stumble = T.STUMBLE_T; r.safe = T.STUMBLE_SAFE;
          emit({ type: 'stumble', id: r.id, box: b.id });
        }
      }
    }
  }

  // ---------------- World ----------------
  class World {
    constructor(seed, roster, opts) {
      this.course = new Course(seed, opts);
      this.t = (opts && opts.startT) || 0;
      this.frozen = false;
      this.chaserZ = -maxGapAt(this.t);
      const lives = (opts && opts.lives) || T.LIVES;
      this.runners = roster.map(function (p) { return Object.assign(makeRunner(p.id, p.seat, 0), { lives: lives }); });
      this.course.ensure(200);
      this.milestone = 0;
    }
    get(id) { return this.runners.find(function (r) { return r.id === id; }) || null; }
    /** Everyone who still has a life left, including anyone about to respawn. */
    inGame() { return this.runners.filter(function (r) { return !r.out; }); }
    setDir(id, d) { const r = this.get(id); if (r) r.dir = Math.max(-1, Math.min(1, Number(d) || 0)); }
    jump(id) { const r = this.get(id); if (r && r.alive) r.buffer = T.BUFFER; }
    clearInputs() { this.runners.forEach(function (r) { r.dir = 0; r.buffer = 0; }); }
    speed() { return speedAt(this.t); }
    gap(r) { return r.z - this.chaserZ; }
    /** 0 = safe distance, 1 = about to be caught. */
    danger(r) { return r.bubble > 0 ? 0 : Math.max(0, Math.min(1, 1 - (this.gap(r) - T.CAUGHT) / (maxGapAt(this.t) - T.CAUGHT))); }

    /** Rejoin just ahead of the chaser, however far the run has moved on. */
    _respawn(r, gap, emit) {
      const z = Math.max(r.z, this.chaserZ + gap);
      this.course.ensure(z + 200);
      Object.assign(r, { x: 0, y: T.BUBBLE_Y, z: z, vx: 0, vy: 0, grounded: false, airJump: true, buffer: 0, coyote: 0,
        wall: 0, lastWall: 0, wallCoyote: 0, lock: 0, stumble: 0, boost: 0, hit: null, stuck: false, alive: true, counted: false, cause: null, bubble: T.BUBBLE_T });
      r.sec = this.course.indexAt(z, r.sec);
      emit({ type: 'respawn', id: r.id });
    }

    step(dt) {
      const events = [];
      if (this.frozen) return events;
      const emit = function (e) { events.push(e); };
      this.t += dt;
      const v = speedAt(this.t), max = maxGapAt(this.t);
      const before = this.inGame().length;
      // With nobody running, the chaser waits for the respawn.
      if (this.runners.some(function (r) { return r.alive; })) this.chaserZ += v * dt;
      let lead = 0;
      // A trip costs a similar distance at any speed, so it never kills outright.
      const tripped = Math.max(0.5, 1 - T.STUMBLE_LOSS / (v * T.STUMBLE_T));
      for (const r of this.runners) {
        let mul = 1;
        if (!r.alive && !r.out && r.deadT >= T.RESPAWN_T) this._respawn(r, max, emit);
        if (r.stumble > 0) mul = tripped;
        else if (this.gap(r) < max) mul = 1 + T.CATCH_UP;
        stepRunner(this.course, r, v * mul, this.t, dt, emit);
        if (r.alive && r.bubble <= 0 && this.gap(r) <= T.CAUGHT) die(r, 'caught', emit);
        if (r.alive) lead = Math.max(lead, r.z);
      }
      // The chaser follows the leader, so boosting ahead drags it toward everyone
      // else. It closes in slower than a clean runner can pull away.
      const slack = lead - this.chaserZ - max - 0.5;
      if (slack > 0) this.chaserZ += Math.min(slack, T.CHASE * v * dt);
      const died = this.runners.filter(function (r) {
        if (r.alive || r.counted) return false;
        r.counted = true; r.lives -= 1; r.out = r.lives <= 0;
        return r.out;
      });
      died.forEach(function (r) {
        r.place = 1 + before - died.length + died.filter(function (o) { return o.score > r.score; }).length;
      });
      this.course.ensure(lead + 200);
      const ms = Math.floor(lead / 250);
      if (ms > this.milestone) { this.milestone = ms; emit({ type: 'milestone', dist: ms * 250 }); }
      return events;
    }
  }

  return { T: T, SECTIONS: SECTIONS, Course: Course, World: World, makeRunner: makeRunner, stepRunner: stepRunner, speedAt: speedAt, maxGapAt: maxGapAt, offsetOf: offsetOf, crusherWarn: crusherWarn, strikeWarn: strikeWarn, tileState: tileState, PAUSE: PAUSE, WARN: WARN, trapWarn: trapWarn, dangerZone: dangerZone, MAPS: MAPS, floorUnder: floorUnder };
});
