/* The arena's shape. The server drives on it and the Host draws it, so both read it from here.
 * Heights are measured from the main floor; x runs across, z runs down the map. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.BalloonArena = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ORB = { reach: 9.5, ms: 2000 };                // a Blast Orb's fire: how wide, and how long it keeps erupting
  const HALF = 56, CORNER = 88;
  const STEP = 0.45;                                   // the tallest edge a wheel rolls over
  const PIT = { r: 15, flat: 7.5, depth: 2.8 };
  const PAD_H = 3;
  const DECKS = [-1, 1].map((s) => ({ x0: -13, x1: 13, z0: s < 0 ? -HALF : 42, z1: s < 0 ? -42 : HALF, h: PAD_H }));
  // A ramp climbs along `axis` from height 0 at `from` to `h` at `to`.
  const RAMPS = [];
  for (const d of DECKS) for (const s of [-1, 1]) RAMPS.push({ axis: 'x', from: s * 27, to: s * 13, a0: d.z0, a1: d.z1, h: PAD_H });
  for (const s of [-1, 1]) RAMPS.push({ axis: 'x', from: s * 30, to: s * 20, a0: -4.5, a1: 4.5, h: 2.5, kick: true });
  const WALLS = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) WALLS.push({ x0: sx * 44 - 1, x1: sx * 44 + 1, z0: sz * 18 - 5, z1: sz * 18 + 5, h: 1.7 });
  for (const sz of [-1, 1]) WALLS.push({ x0: -5, x1: 5, z0: sz * 28 - 1, z1: sz * 28 + 1, h: 1.7 });
  const PYLONS = [[-27, -23], [27, -23], [-27, 23], [27, 23]].map(([x, z]) => ({ x, z, r: 1.7, h: 9 }));
  const BOXES = [[0, 0], [0, -49], [0, 49], [-50.5, 0], [50.5, 0], [-14, -31], [14, -31], [-14, 31], [14, 31], [-36, -25], [36, -25], [-36, 25], [36, 25], [0, -21], [0, 21], [-36.5, 0], [36.5, 0]];
  const STARTS = [[-35, -36], [35, 36], [35, -36], [-35, 36]];

  function pit(x, z) {
    const r = Math.hypot(x, z);
    if (r >= PIT.r) return 0;
    const k = Math.min(1, (PIT.r - r) / (PIT.r - PIT.flat));
    return -PIT.depth * k * k * (3 - 2 * k);
  }
  function height(x, z) {
    let y = pit(x, z);
    for (const d of DECKS) if (x >= d.x0 && x <= d.x1 && z >= d.z0 && z <= d.z1) y = Math.max(y, d.h);
    for (const r of RAMPS) {
      const u = r.axis === 'x' ? x : z, v = r.axis === 'x' ? z : x;
      if (v < r.a0 || v > r.a1) continue;
      const k = (u - r.from) / (r.to - r.from);
      if (k >= 0 && k <= 1) y = Math.max(y, r.h * k);
    }
    for (const w of WALLS) if (x >= w.x0 && x <= w.x1 && z >= w.z0 && z <= w.z1) y = Math.max(y, w.h);
    return y;
  }
  /** Is this spot inside the outer wall, keeping `pad` away from it? */
  function inside(x, z, pad) {
    pad = pad || 0;
    return Math.abs(x) <= HALF - pad && Math.abs(z) <= HALF - pad && Math.abs(x) + Math.abs(z) <= CORNER - pad * Math.SQRT2;
  }
  /** Push a circle back inside the outer wall and out of the pylons: the surface normal it touched, or null. */
  function contain(p, r) {
    let nx = 0, nz = 0;
    const lim = HALF - r, cut = CORNER - r * Math.SQRT2;
    if (p.x > lim) { p.x = lim; nx = -1; } else if (p.x < -lim) { p.x = -lim; nx = 1; }
    if (p.z > lim) { p.z = lim; nz = -1; } else if (p.z < -lim) { p.z = -lim; nz = 1; }
    const over = Math.abs(p.x) + Math.abs(p.z) - cut;
    if (over > 0) {
      const sx = Math.sign(p.x), sz = Math.sign(p.z);
      p.x -= sx * over / 2; p.z -= sz * over / 2; nx -= sx; nz -= sz;
    }
    for (const c of PYLONS) {
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), min = c.r + r;
      if (d >= min) continue;
      const ux = d ? dx / d : 1, uz = d ? dz / d : 0;
      p.x = c.x + ux * min; p.z = c.z + uz * min; nx += ux; nz += uz;
    }
    const n = Math.hypot(nx, nz);
    return n ? { x: nx / n, z: nz / n } : null;
  }
  return { ORB, HALF, CORNER, STEP, PIT, DECKS, RAMPS, WALLS, PYLONS, BOXES, STARTS, pit, height, inside, contain };
});
