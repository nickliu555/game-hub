/* Bean Run — split-screen Three.js renderer. Reads the engine's World and
 * draws one camera per runner into a single canvas. Engine z runs "into" the
 * screen, so three.js z = -engine z.
 *
 * Colour language: red = deadly, yellow = trips you up,
 * green = wall you can run on, blue = speed boost. */
(function (global) {
  'use strict';
  const THREE = global.THREE, ER = global.EndlessRun;
  const W = ER.T.HALF_W;
  const C = {
    run: 0x7CF0D2, boost: 0x1E9BFF, red: 0xE8363B, redDark: 0x8E1B23, yellow: 0xFFC629, dark: 0x2B2B33, steel: 0x59606E, white: 0xffffff,
  };
  // Each map is a palette plus scenery. Scenery stays off the red / yellow /
  // green / blue the hazards use, and above head height, so it never reads as a trap.
  const THEMES = {
    factory: {
      sky: 0xFFE2C4, floorA: 0xF4E6CB, floorB: 0xE7D2AC, under: 0x9A7650, pit: 0x1D1430,
      wallA: 0x7463B0, wallB: 0x6A59A5, trim: 0xFFF3DF, arch: 0x4C3F85, decorate: decorateFactory,
    },
  };
  Object.assign(THEMES, {
    kitchen: {
      sky: 0xFFF6E0, floorA: 0xFBF7EE, floorB: 0xC9D0DC, under: 0x8E97A8, pit: 0x2A2F3D,
      wallA: 0x86AFCB, wallB: 0x7BA4C1, trim: 0xFFFFFF, arch: 0xB87446, decorate: decorateKitchen,
    },
    lab: {
      sky: 0x465083, floorA: 0xDCE3EE, floorB: 0xB9C4D6, under: 0x4A5472, pit: 0xFF7AB8,
      wallA: 0x46517A, wallB: 0x3D476D, trim: 0xAEB9D6, arch: 0x2B3354, decorate: decorateLab,
    },
    temple: {
      sky: 0xD3E6C4, floorA: 0xDCCBA0, floorB: 0xC7B486, under: 0x7D6C4B, pit: 0x18241B,
      wallA: 0x9C8E72, wallB: 0x8F8167, trim: 0x6F8052, arch: 0x5C6B42, decorate: decorateTemple,
    },
  });
  const TOYS = [0xFF93C9, 0xB9A2FF, 0xFFA05C, 0xFFF3DF, 0xD46AB0];
  const DEAD_VIEW_S = 1.4;
  const SHOW_RIVALS = false; // see-through rivals in every panel; off for now

  /** Repeatable random numbers for a wall panel, so scenery never flickers. */
  function cellRnd(cell, side) {
    let a = (cell * 7919 + side * 104729 + 12345) >>> 0;
    return function () { a = (Math.imul(a ^ (a >>> 15), 2246822519) + 0x9E3779B9) >>> 0; return ((a ^ (a >>> 13)) >>> 0) / 4294967296; };
  }
  /** One toy standing at (x, y, z), about 0.8 m tall. */
  function toy(b, rnd, x, y, z) {
    const c = TOYS[Math.floor(rnd() * TOYS.length)], d = TOYS[Math.floor(rnd() * TOYS.length)], kind = Math.floor(rnd() * 5);
    if (kind === 0) { // building cubes
      b.box(x - 0.3, x + 0.3, y, y + 0.45, z - 0.3, z + 0.3, c); b.box(x - 0.2, x + 0.2, y + 0.45, y + 0.82, z - 0.18, z + 0.22, d);
    } else if (kind === 1) b.ball(x, y + 0.36, z, 0.36, c);
    else if (kind === 2) { // stacking rings
      for (let i = 0; i < 4; i++) { const r = 0.36 - i * 0.075; b.box(x - r, x + r, y + i * 0.18, y + i * 0.18 + 0.15, z - r, z + r, i % 2 ? d : c); }
      b.ball(x, y + 0.82, z, 0.1, 0xFFF3DF);
    } else if (kind === 3) { // wind-up robot
      b.box(x - 0.24, x + 0.24, y + 0.12, y + 0.56, z - 0.2, z + 0.2, 0xB9BFCC); b.box(x - 0.17, x + 0.17, y + 0.6, y + 0.88, z - 0.15, z + 0.15, c);
      [-0.13, 0.13].forEach(function (s) { b.box(x + s - 0.07, x + s + 0.07, y, y + 0.12, z - 0.1, z + 0.1, C.dark); });
    } else { // gift box
      b.box(x - 0.32, x + 0.32, y, y + 0.55, z - 0.32, z + 0.32, c); b.box(x - 0.07, x + 0.07, y, y + 0.58, z - 0.34, z + 0.34, d);
      b.box(x - 0.34, x + 0.34, y, y + 0.58, z - 0.07, z + 0.07, d); b.ball(x, y + 0.64, z, 0.11, d);
    }
  }
  /** Toy factory scenery for one 5 m stretch of corridor. */
  function decorateFactory(b, cell, z0, z1, wallFree, topFree) {
    [-1, 1].forEach(function (side) {
      const rnd = cellRnd(cell, side), at = function (d) { return side * (W - d); };
      const slab = function (d0, d1, y0, y1, za, zb, col) { b.box(Math.min(at(d0), at(d1)), Math.max(at(d0), at(d1)), y0, y1, za, zb, col); };
      if (!wallFree) return;
      const kind = rnd();
      if (kind < 0.5) { // shelf of finished toys
        slab(0, 0.95, 3.35, 3.47, z0 + 0.4, z1 - 0.4, 0xC98F5A);
        [0.9, 2.5, 4.1].forEach(function (dz) { if (rnd() < 0.85) toy(b, rnd, at(0.5), 3.47, z0 + dz); });
      } else if (kind < 0.75) { // window
        slab(0, 0.08, 1.7, 4.3, z0 + 1, z1 - 1, 0xFFF3DF); slab(0.08, 0.1, 1.85, 4.15, z0 + 1.15, z1 - 1.15, 0xFFD9A8);
        slab(0.1, 0.13, 1.85, 4.15, z0 + 2.45, z0 + 2.55, 0xFFF3DF);
      } else { // big cog
        b.cog(at(0.12), 3.1, z0 + 2.5, 1.15, side, 0xE8A0D0, 0x54468F);
      }
    });
    if (!topFree) return;
    // Half-finished toys riding an overhead line.
    const rnd = cellRnd(cell, 5), x = cell % 2 ? 2.9 : -2.9;
    [-2.9, 2.9].forEach(function (rx) { b.box(rx - 0.06, rx + 0.06, 6.7, 6.82, z0, z1, 0x4C3F85); });
    b.box(x - 0.03, x + 0.03, 6.2, 6.7, z0 + 2.47, z0 + 2.53, C.steel);
    toy(b, rnd, x, 5.35, z0 + 2.5);
  }

  /** Helpers shared by the scenery: slabs measured inward from a side wall. */
  function wallKit(b, side) {
    const at = function (d) { return side * (W - d); };
    return { at: at, slab: function (d0, d1, y0, y1, za, zb, col) { b.box(Math.min(at(d0), at(d1)), Math.max(at(d0), at(d1)), y0, y1, za, zb, col); } };
  }
  function pick(rnd, list) { return list[Math.floor(rnd() * list.length)]; }

  const CROCKERY = [0xF2A7C3, 0xC7B3F0, 0xE8955A, 0xFFFFFF, 0xD98A5B];
  function decorateKitchen(b, cell, z0, z1, wallFree, topFree) {
    [-1, 1].forEach(function (side) {
      const rnd = cellRnd(cell, side), k = wallKit(b, side), at = k.at, slab = k.slab;
      // Tile lines along the splashback.
      [1.2, 2.4].forEach(function (y) { slab(0, 0.02, y, y + 0.05, z0, z1, 0xDCEAF3); });
      if (!wallFree) return;
      const kind = rnd();
      if (kind < 0.55) { // shelf of giant crockery
        slab(0, 1, 3.35, 3.48, z0 + 0.3, z1 - 0.3, 0xFFFFFF);
        [0.95, 2.5, 4.05].forEach(function (dz) {
          const c = pick(rnd, CROCKERY), z = z0 + dz, x = at(0.5), what = rnd();
          if (what < 0.35) { b.tube(x, 3.48, z, 0.34, 0.36, 0.75, c); b.box(x - 0.06, x + 0.06, 3.65, 4.05, z - 0.55, z - 0.34, c); } // mug
          else if (what < 0.6) { b.tube(x, 3.48, z, 0.32, 0.32, 0.85, 0xF6E9D2); b.tube(x, 4.33, z, 0.36, 0.36, 0.16, c); } // jar
          else if (what < 0.85) for (let i = 0; i < 4; i++) b.tube(x, 3.48 + i * 0.12, z, 0.3, 0.44, 0.1, i % 2 ? c : 0xFFFFFF); // bowls
          else { b.ball(x, 3.86, z, 0.38, c); b.tube(x, 4.2, z, 0.05, 0.05, 0.2, 0x8A6A3B); } // onion
        });
      } else if (kind < 0.8) { // hanging tea towel
        const c = pick(rnd, CROCKERY); slab(0.05, 0.16, 4.2, 4.3, z0 + 1.2, z1 - 1.2, 0x8E97A8);
        slab(0.06, 0.14, 2.5, 4.22, z0 + 1.6, z1 - 1.6, 0xFFFFFF); [2.7, 3.1, 3.5].forEach(function (y) { slab(0.05, 0.15, y, y + 0.16, z0 + 1.6, z1 - 1.6, c); });
      } else { // plate on the wall
        b.cog(at(0.08), 3.4, z0 + 2.5, 0.95, side, 0xFFFFFF, pick(rnd, CROCKERY), true);
      }
    });
    if (!topFree) return;
    // Pans and ladles hanging from a rail.
    const rnd = cellRnd(cell, 5), x = cell % 2 ? 2.9 : -2.9, z = z0 + 2.5;
    [-2.9, 2.9].forEach(function (rx) { b.box(rx - 0.05, rx + 0.05, 6.9, 7, z0, z1, 0x8E97A8); });
    b.box(x - 0.05, x + 0.05, 5.9, 6.9, z - 0.04, z + 0.04, 0x6B4A2E);
    if (rnd() < 0.6) b.tube(x, 5.6, z, 0.75, 0.8, 0.3, 0xC9753E); else b.ball(x, 5.6, z, 0.36, 0xC5CBD6);
  }

  function decorateLab(b, cell, z0, z1, wallFree, topFree) {
    [-1, 1].forEach(function (side) {
      const rnd = cellRnd(cell, side), k = wallKit(b, side), at = k.at, slab = k.slab;
      slab(0, 0.12, 4.45, 4.65, z0, z1, 0x8792B5); slab(0, 0.1, 0.45, 0.55, z0, z1, 0xF3B2D8);
      if (!wallFree) return;
      const kind = rnd();
      if (kind < 0.4) { // specimen tanks
        slab(0, 0.95, 2.7, 2.85, z0 + 0.5, z1 - 0.5, 0x8792B5);
        [1.4, 3.6].forEach(function (dz) {
          const x = at(0.5), z = z0 + dz;
          b.tube(x, 2.85, z, 0.42, 0.42, 1.25, 0xC9B6F2); b.tube(x, 4.1, z, 0.46, 0.46, 0.14, 0x59638A);
          b.ball(at(0.95), 3.4 + rnd() * 0.4, z, 0.2, pick(rnd, [0xFFB07A, 0xFFFFFF, 0xF58CC8])); b.ball(at(0.92), 3.1, z + 0.1, 0.09, 0xFFFFFF);
        });
      } else if (kind < 0.75) { // bank of screens
        slab(0, 0.2, 2.3, 4.1, z0 + 0.7, z1 - 0.7, 0x232A45);
        for (let i = 0; i < 6; i++) slab(0.2, 0.23, i < 3 ? 3.3 : 2.45, i < 3 ? 3.95 : 3.1, z0 + 0.95 + (i % 3) * 1.1, z0 + 1.8 + (i % 3) * 1.1, pick(rnd, [0xF3B2D8, 0xC9B6F2, 0xFFD2A6, 0x59638A]));
      } else { // vent fan
        b.cog(at(0.1), 3.2, z0 + 2.5, 0.95, side, 0x8792B5, 0x232A45);
      }
    });
    if (!topFree) return;
    [-3.4, -3.1, 3.2].forEach(function (x, i) { b.box(x - 0.09, x + 0.09, 6.4 + i * 0.1, 6.58 + i * 0.1, z0, z1, i === 1 ? 0xF3B2D8 : 0x8792B5); });
    if (cell % 2) { b.box(-0.9, 0.9, 6.2, 6.35, z0 + 1.2, z0 + 3.8, 0xFFFFFF); b.box(-1, 1, 6.35, 6.5, z0 + 1, z0 + 4, 0x59638A); }
  }

  function decorateTemple(b, cell, z0, z1, wallFree, topFree) {
    [-1, 1].forEach(function (side) {
      const rnd = cellRnd(cell, side), k = wallKit(b, side), at = k.at, slab = k.slab;
      // Block courses, so the walls read as stacked stone.
      [1.25, 2.5, 3.75].forEach(function (y) { slab(0, 0.02, y, y + 0.06, z0, z1, 0x75684F); });
      for (let i = 0; i < 4; i++) { const z = z0 + 0.6 + rnd() * 4, y = 1.25 * i; slab(0, 0.02, y, y + 1.25, z, z + 0.06, 0x75684F); }
      if (!wallFree) return;
      const kind = rnd();
      if (kind < 0.35) { // carved sleepy face
        const z = z0 + 2.5;
        slab(0, 0.35, 2.3, 4.5, z - 1.1, z + 1.1, 0xB3A483); slab(0.35, 0.5, 2.9, 3.7, z - 0.18, z + 0.18, 0xC4B592);
        [-0.6, 0.6].forEach(function (d) { slab(0.35, 0.4, 3.65, 3.8, z + d - 0.32, z + d + 0.32, 0x4E4534); }); slab(0.35, 0.4, 2.6, 2.72, z - 0.55, z + 0.55, 0x4E4534);
      } else if (kind < 0.6) { // clay pots in a niche
        slab(0, 0.8, 3.1, 3.25, z0 + 0.8, z1 - 0.8, 0xB3A483);
        [1.6, 3.3].forEach(function (dz) { const c = pick(rnd, [0xC97B4A, 0xB5683C, 0xD99A66]); b.ball(at(0.42), 3.62, z0 + dz, 0.38, c); b.tube(at(0.42), 3.9, z0 + dz, 0.18, 0.26, 0.22, c); });
      } else { // hanging vines
        for (let i = 0; i < 4; i++) { const z = z0 + 0.6 + i * 1.15 + rnd() * 0.4, y = 2.2 + rnd() * 1.7; slab(0.02, 0.14, y, 5.2, z, z + 0.14, 0x4F6B34); b.ball(at(0.14), y, z + 0.07, 0.2, 0x5F7E3D); b.ball(at(0.14), y + 0.8, z + 0.07, 0.16, 0x6C8C46); }
      }
    });
    if (!topFree) return;
    // Leaves drooping in from the canopy.
    const rnd = cellRnd(cell, 5);
    for (let i = 0; i < 3; i++) { const x = -5 + rnd() * 10, z = z0 + rnd() * 5, y = 5.9 + rnd() * 0.7; b.box(x - 0.04, x + 0.04, y, 8.5, z - 0.04, z + 0.04, 0x4F6B34); b.ball(x, y, z, 0.34, 0x5F7E3D); }
  }

  /** Split-screen layout, as fractions of the stage. */
  function layout(n) {
    if (n <= 1) return [[0, 0, 1, 1]];
    if (n === 2) return [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]];
    return [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]].slice(0, n);
  }

  /** Collects coloured boxes and spikes into one mesh, to keep draw calls low. */
  class Batch {
    constructor() { this.p = []; this.n = []; this.c = []; this.col = new THREE.Color(); }
    tri(a, b, c, color) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      this.col.set(color);
      [a, b, c].forEach((v) => { this.p.push(v[0], v[1], v[2]); this.n.push(nx, ny, nz); this.c.push(this.col.r, this.col.g, this.col.b); });
    }
    quad(a, b, c, d, color) { this.tri(a, b, c, color); this.tri(a, c, d, color); }
    /** Box in engine coordinates. */
    box(x0, x1, y0, y1, ez0, ez1, color, top) {
      const f = -ez0, k = -ez1; // f = face toward the camera
      this.quad([x0, y0, f], [x1, y0, f], [x1, y1, f], [x0, y1, f], color);
      this.quad([x1, y0, k], [x0, y0, k], [x0, y1, k], [x1, y1, k], color);
      this.quad([x0, y0, k], [x0, y0, f], [x0, y1, f], [x0, y1, k], color);
      this.quad([x1, y0, f], [x1, y0, k], [x1, y1, k], [x1, y1, f], color);
      this.quad([x0, y1, f], [x1, y1, f], [x1, y1, k], [x0, y1, k], top === undefined ? color : top);
    }
    spike(x, ez, r, y0, y1, color) {
      const z = -ez, t = [x, y1, z];
      const a = [x - r, y0, z + r], b = [x + r, y0, z + r], c = [x + r, y0, z - r], d = [x - r, y0, z - r];
      this.tri(a, b, t, color); this.tri(b, c, t, color); this.tri(c, d, t, color); this.tri(d, a, t, color);
    }
    ball(x, y, ez, r, color) {
      const at = function (i, j) { const a = Math.PI * i / 5, o = Math.PI * 2 * j / 8; return [x + r * Math.sin(a) * Math.cos(o), y + r * Math.cos(a), -ez + r * Math.sin(a) * Math.sin(o)]; };
      for (let i = 0; i < 5; i++) for (let j = 0; j < 8; j++) this.quad(at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j), color);
    }
    /** Upright tube, r0 wide at the bottom and r1 at the top. */
    tube(x, y, ez, r0, r1, h, color) {
      const p = function (i, r, yy) { const a = i * Math.PI / 5; return [x + r * Math.cos(a), yy, -ez - r * Math.sin(a)]; };
      for (let i = 0; i < 10; i++) { this.quad(p(i, r0, y), p(i + 1, r0, y), p(i + 1, r1, y + h), p(i, r1, y + h), color); this.tri([x, y + h, -ez], p(i, r1, y + h), p(i + 1, r1, y + h), color); this.tri([x, y, -ez], p(i + 1, r0, y), p(i, r0, y), color); }
    }
    /** Flat cog (or plain disc) on a side wall, facing into the corridor. */
    cog(x, y, ez, r, side, color, hub, plain) {
      const p = function (a, q, d) { return [x - side * d, y + Math.sin(a) * q, -ez + Math.cos(a) * q]; };
      const fan = (q, d, col) => { for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, c = p(0, 0, d), u = p(a, q, d), v = p(a + Math.PI / 8, q, d); if (side > 0) this.tri(c, u, v, col); else this.tri(c, v, u, col); } };
      for (let i = 0; i < 8 && !plain; i++) {
        const a = i * Math.PI / 4, t = [p(a - 0.17, r * 0.9, 0), p(a - 0.12, r * 1.25, 0), p(a + 0.12, r * 1.25, 0), p(a + 0.17, r * 0.9, 0)];
        if (side > 0) this.quad(t[0], t[1], t[2], t[3], color); else this.quad(t[3], t[2], t[1], t[0], color);
      }
      fan(r, 0.01, color); fan(r * 0.35, 0.03, hub);
    }
    mesh(mat) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
      return new THREE.Mesh(g, mat);
    }
  }

  function part(geo, mat, x, y, z, sx, sy, sz) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); if (sx) m.scale.set(sx, sy, sz);
    return m;
  }

  /** The runner: a bean with a leaf sprout and oversized sneakers. */
  function makeRunnerModel(color, geo) {
    const mats = [], face = [];
    const lam = function (c) { const m = new THREE.MeshLambertMaterial({ color: c, transparent: true }); mats.push(m); return m; };
    const main = lam(color), white = lam(0xffffff), dark = lam(0x22252E), green = lam(0x5BBF3A);
    const pack = lam(new THREE.Color(color).multiplyScalar(0.55));
    const root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    body.add(part(geo.capsule, main, 0, 0.88, 0));
    body.add(part(geo.box, pack, 0, 0.9, 0.34, 0.4, 0.42, 0.2));
    [-1, 1].forEach(function (s) {
      face.push(part(geo.ball, white, s * 0.13, 1.16, -0.3, 0.1, 0.13, 0.06), part(geo.ball, dark, s * 0.13, 1.16, -0.355, 0.045, 0.065, 0.03));
      const leaf = part(geo.ball, green, s * 0.15, 1.58, 0, 0.19, 0.05, 0.1); leaf.rotation.z = s * 0.5; body.add(leaf);
    });
    face.forEach(function (m) { body.add(m); });
    body.add(part(geo.box, green, 0, 1.47, 0, 0.05, 0.2, 0.05));
    const limb = function (x, y, foot) {
      const g = new THREE.Group(); g.position.set(x, y, 0);
      if (foot) { g.add(part(geo.box, dark, 0, -0.18, 0, 0.11, 0.3, 0.11)); g.add(part(geo.ball, white, 0, -0.36, -0.08, 0.16, 0.12, 0.26)); }
      else g.add(part(geo.ball, main, 0, -0.17, 0, 0.09, 0.2, 0.09));
      root.add(g); return g;
    };
    return { root: root, body: body, mats: mats, face: face,
      legL: limb(-0.17, 0.46, true), legR: limb(0.17, 0.46, true), armL: limb(-0.4, 1.02), armR: limb(0.4, 1.02) };
  }

  /** The chaser: a runaway scrap compactor. */
  function makeChaser(geo) {
    const lam = function (c) { return new THREE.MeshLambertMaterial({ color: c }); };
    const steel = lam(C.steel), dark = lam(0x23252D), red = lam(C.red), tooth = lam(0xF4F4EE);
    const glow = new THREE.MeshBasicMaterial({ color: 0xFFE14A });
    const root = new THREE.Group(), top = new THREE.Group();
    root.add(part(geo.box, steel, 0, 2.7, 2.6, 7.2, 5, 3.4));
    root.add(part(geo.box, dark, 0, 2.3, 0.85, 6.2, 3.4, 0.3));
    root.add(part(geo.box, red, 0, 0.55, 0, 7, 0.9, 2.2));
    [-1, 1].forEach(function (s) {
      root.add(part(geo.box, dark, s * 3.5, 0.75, 2.4, 0.7, 1.5, 4.4));
      root.add(part(geo.box, steel, s * 2.4, 6.1, 3.2, 0.7, 2, 0.7));
      top.add(part(geo.ball, glow, s * 1.7, 1.15, -1.05, 0.55, 0.55, 0.25));
      const brow = part(geo.box, dark, s * 1.7, 1.72, -1.12, 1.5, 0.28, 0.3); brow.rotation.z = s * 0.35; top.add(brow);
    });
    top.position.set(0, 3.9, 0);
    top.add(part(geo.box, red, 0, 0.8, 0, 7, 1.9, 2.2));
    for (let i = 0; i < 7; i++) {
      const x = -2.85 + i * 0.95;
      const up = part(geo.cone, tooth, x, -0.45, -0.7, 0.34, 0.8, 0.34); up.rotation.x = Math.PI; top.add(up);
      root.add(part(geo.cone, tooth, x + 0.1, 1.3, -0.7, 0.34, 0.7, 0.34));
    }
    root.add(top);
    return { root: root, top: top, bite: 0.9 };
  }

  /** Kitchen: a blender that has had enough. */
  function makeBlender(geo) {
    const lam = function (c, o) { return new THREE.MeshLambertMaterial(o ? { color: c, transparent: true, opacity: o } : { color: c }); };
    const red = lam(C.red), dark = lam(0x2A2F3D), steel = lam(0xD5DAE3), glass = lam(0xDDF0FF, 0.45), smoothie = lam(0xE58BB6), glow = new THREE.MeshBasicMaterial({ color: 0xFFF2A8 });
    const root = new THREE.Group(), top = new THREE.Group(), spin = new THREE.Group();
    root.add(part(geo.box, red, 0, 1.2, 1.6, 7, 2.4, 4.4), part(geo.box, dark, 0, 0.2, 1.6, 7.3, 0.4, 4.7), part(geo.box, steel, 0, 2.5, 1.6, 5.6, 0.3, 3.6));
    [-1.8, 0, 1.8].forEach(function (x) { root.add(part(geo.ball, steel, x, 1.1, -0.65, 0.42, 0.42, 0.2)); });
    root.add(part(geo.box, smoothie, 0, 3.4, 1.8, 4.6, 1.6, 2.8), part(geo.box, glass, 0, 4.7, 1.8, 5.4, 4.2, 3.4));
    [-1, 1].forEach(function (s) {
      root.add(part(geo.ball, glow, s * 1.3, 5.2, -0.05, 0.62, 0.62, 0.2), part(geo.ball, dark, s * 1.2, 5.1, -0.22, 0.24, 0.24, 0.1));
      const brow = part(geo.box, dark, s * 1.3, 5.95, -0.1, 1.5, 0.26, 0.2); brow.rotation.z = s * 0.35; root.add(brow);
    });
    // Blades whirl in front of the jug.
    for (let i = 0; i < 4; i++) { const bl = part(geo.box, steel, Math.cos(i * Math.PI / 2) * 1.5, 0, Math.sin(i * Math.PI / 2) * 1.5, 3, 0.14, 0.5); bl.rotation.set(0.3, -i * Math.PI / 2, 0); spin.add(bl); }
    spin.position.set(0, 2.9, -0.7); root.add(spin);
    top.add(part(geo.box, dark, 0, 0.2, 1.8, 5.8, 0.5, 3.8), part(geo.box, red, 0, 0.65, 1.8, 1.6, 0.5, 1.6));
    top.position.y = 6.8; root.add(top);
    return { root: root, top: top, bite: 0.6, spin: spin };
  }

  /** Lab: a wobbling heap of living slime. */
  function makeSlime(geo) {
    const lam = function (c, o) { return new THREE.MeshLambertMaterial({ color: c, transparent: true, opacity: o }); };
    const goo = lam(0x9A5BE8, 0.93), pale = lam(0xC59BFF, 0.9), dark = lam(0x2C1748, 1), white = lam(0xFFFFFF, 1);
    const root = new THREE.Group(), top = new THREE.Group();
    [[0, 1.4, 2.4, 4, 2.4, 3], [-2.6, 1, 1.4, 1.8, 1.5, 1.8], [2.6, 1.1, 1.4, 1.8, 1.6, 1.8], [0, 0.4, 0.4, 3.6, 0.8, 1.6]].forEach(function (q) { root.add(part(geo.ball, goo, q[0], q[1], q[2], q[3], q[4], q[5])); });
    root.add(part(geo.ball, dark, 0, 2, 0, 2.3, 1.1, 0.9));
    [-1.4, -0.5, 0.5, 1.4].forEach(function (x) { root.add(part(geo.ball, white, x, 1.25, -0.75, 0.26, 0.36, 0.2)); });
    top.add(part(geo.ball, goo, 0, 0.3, 1.5, 3.2, 1.7, 2.4));
    [[-1.5, 1.3, 0.75], [1.4, 1.5, 0.9], [0, 2.1, 0.55]].forEach(function (q) { top.add(part(geo.ball, white, q[0], q[1], -0.3, q[2], q[2], q[2] * 0.7), part(geo.ball, dark, q[0], q[1] - 0.05, -0.3 - q[2] * 0.6, q[2] * 0.42, q[2] * 0.42, 0.14)); });
    [[-2.8, 2.7, 0.5], [2.9, 3.1, 0.4], [-1, 3.3, 0.3]].forEach(function (q) { root.add(part(geo.ball, pale, q[0], q[1], 0.6, q[2], q[2], q[2])); });
    top.position.y = 3.4; root.add(top);
    return { root: root, top: top, bite: 0.8, wobble: true };
  }

  /** Temple: a stone guardian woken from a long nap. */
  function makeGuardian(geo) {
    const lam = function (c) { return new THREE.MeshLambertMaterial({ color: c }); };
    const stone = lam(0x8F8167), light = lam(0xB3A483), dark = lam(0x2B261C), moss = lam(0x5F7E3D), glow = new THREE.MeshBasicMaterial({ color: 0xFFA13D });
    const root = new THREE.Group(), top = new THREE.Group();
    root.add(part(geo.box, stone, 0, 1, 1.4, 6.8, 2, 4), part(geo.box, dark, 0, 2.4, 1.4, 5.6, 1.6, 3));
    [-1, 1].forEach(function (s) {
      root.add(part(geo.box, light, s * 3.5, 1.1, 0.2, 1.4, 2.2, 1.9), part(geo.box, moss, s * 3.5, 2.25, 0.2, 1.5, 0.16, 2));
      [-0.45, 0, 0.45].forEach(function (d) { root.add(part(geo.box, stone, s * 3.5 + d, 0.35, -0.85, 0.36, 0.7, 0.5)); });
      top.add(part(geo.box, dark, s * 1.6, 1.3, -0.6, 1.5, 0.75, 0.2), part(geo.box, glow, s * 1.6, 1.25, -0.72, 1, 0.34, 0.12));
      const brow = part(geo.box, light, s * 1.6, 1.95, -0.75, 2, 0.42, 0.5); brow.rotation.z = s * 0.22; top.add(brow);
    });
    top.add(part(geo.box, stone, 0, 1.5, 1.4, 6.6, 3, 4), part(geo.box, light, 0, 0.75, -0.85, 0.9, 1.3, 0.6), part(geo.box, light, 0, 3.2, 1.4, 5, 0.5, 3), part(geo.box, moss, 0.8, 3.5, 1.2, 3.2, 0.16, 2.4));
    [-2.2, -0.75, 0.75, 2.2].forEach(function (x) { top.add(part(geo.box, light, x, -0.2, -0.4, 0.85, 0.6, 0.6)); root.add(part(geo.box, light, x, 2.2, -0.4, 0.85, 0.6, 0.6)); });
    top.position.y = 3.3; root.add(top);
    return { root: root, top: top, bite: 0.85 };
  }
  const CHASERS = { factory: makeChaser, kitchen: makeBlender, lab: makeSlime, temple: makeGuardian };

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      // preserveDrawingBuffer lets a finished runner's panel stay frozen for free.
      this.gl = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
      this.gl.autoClear = false;
      this.gl.setScissorTest(true);
      this.ratio = Math.min(global.devicePixelRatio || 1, 2);
      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0xffffff);
      this.scene.fog = new THREE.Fog(0xffffff, 50, 130);
      this.scene.add(new THREE.HemisphereLight(0xffffff, 0xB59F7C, 2.1));
      const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(3, 9, 5); this.scene.add(sun);
      this.solid = new THREE.MeshLambertMaterial({ vertexColors: true });
      this.lit = new THREE.MeshBasicMaterial({ vertexColors: true }); // beams and grids glow
      this.geo = {
        box: new THREE.BoxGeometry(1, 1, 1), ball: new THREE.SphereGeometry(1, 14, 10), cone: new THREE.ConeGeometry(1, 1, 4),
        capsule: new THREE.CapsuleGeometry(0.34, 0.5, 6, 14), disc: new THREE.CylinderGeometry(1.1, 1.1, 0.16, 20), hub: new THREE.CylinderGeometry(0.4, 0.4, 0.3, 12), log: new THREE.CylinderGeometry(1, 1, 1, 16), flame: new THREE.ConeGeometry(1, 1, 8),
        shadow: new THREE.CircleGeometry(0.5, 18), plane: new THREE.PlaneGeometry(1, 1),
      };
      this.mat = {
        red: new THREE.MeshLambertMaterial({ color: C.red }), redDark: new THREE.MeshLambertMaterial({ color: C.redDark }),
        stove: new THREE.MeshLambertMaterial({ color: 0x565A66 }),
        steel: new THREE.MeshLambertMaterial({ color: 0xC9CED8 }),
        shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }),
        bubble: new THREE.MeshLambertMaterial({ color: 0xD8F6FF, transparent: true, opacity: 0.4, depthWrite: false }),
        zone: new THREE.MeshBasicMaterial({ color: 0xFF2A1A, transparent: true, opacity: 0.42, depthWrite: false }),
        zoneFill: new THREE.MeshBasicMaterial({ color: 0xFF2A1A, transparent: true, opacity: 0.8, depthWrite: false }),
        hot: new THREE.MeshBasicMaterial({ color: 0xFF2A1A }), flash: new THREE.MeshBasicMaterial({ color: 0xFFFFFF }),
        yellow: new THREE.MeshLambertMaterial({ color: C.yellow }), amber: new THREE.MeshLambertMaterial({ color: 0xC98A12 }),
        white: new THREE.MeshLambertMaterial({ color: 0xFFFFFF }), dark: new THREE.MeshLambertMaterial({ color: C.dark }),
        orange: new THREE.MeshBasicMaterial({ color: 0xFF8A2B }), stone: new THREE.MeshLambertMaterial({ color: 0xA39576 }),
      };
      this.belt = [this._arrowMat(1, '#4A5160', '#9FB0C8'), this._arrowMat(-1, '#4A5160', '#9FB0C8')];
      this.boostMat = this._arrowMat(0, '#1E9BFF', '#FFFFFF', true);
      this.chasers = {}; this.chaser = null;
      this.built = new Map();
      this.actors = []; this.views = [];
      this.slow = 0; this.frames = 0;
    }

    /** Tiling arrow texture: dir 1 = right, -1 = left, 0 = forward. */
    _arrowMat(dir, bg, fg, bright) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = bg; g.fillRect(0, 0, 64, 64);
      g.strokeStyle = fg; g.lineWidth = 9; g.beginPath();
      if (!dir) { g.moveTo(10, 44); g.lineTo(32, 22); g.lineTo(54, 44); } else if (dir > 0) { g.moveTo(20, 10); g.lineTo(42, 32); g.lineTo(20, 54); } else { g.moveTo(44, 10); g.lineTo(22, 32); g.lineTo(44, 54); }
      g.stroke();
      const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
      return bright ? new THREE.MeshBasicMaterial({ map: tex }) : new THREE.MeshLambertMaterial({ map: tex });
    }
    _makeBits() {
      const m = new THREE.InstancedMesh(this.geo.box, new THREE.MeshLambertMaterial(), 40);
      m.frustumCulled = false; this.scene.add(m);
      const list = []; for (let i = 0; i < 40; i++) { list.push({ life: 0 }); m.setColorAt(i, new THREE.Color(1, 1, 1)); }
      return { mesh: m, list: list, next: 0, dummy: new THREE.Object3D(), col: new THREE.Color() };
    }
    burst(a, x, y, z, color, n) {
      const b = a.bits;
      for (let i = 0; i < n; i++) {
        const k = b.next = (b.next + 1) % b.list.length;
        b.list[k] = { life: 0.8, x: x, y: y, z: z, vx: (Math.random() - 0.5) * 9, vy: 3 + Math.random() * 6, vz: (Math.random() - 0.3) * 8, s: 0.1 + Math.random() * 0.16 };
        b.mesh.setColorAt(k, b.col.set(color));
      }
      b.mesh.instanceColor.needsUpdate = true;
    }

    setWorld(world, roster) {
      this.world = world;
      this.theme = THEMES[world.course.map] || THEMES.factory;
      this.scene.background.set(this.theme.sky); this.scene.fog.color.set(this.theme.sky);
      const map = CHASERS[world.course.map] ? world.course.map : 'factory';
      if (this.chaser) this.scene.remove(this.chaser.root);
      if (!this.chasers[map]) { const c = this.chasers[map] = CHASERS[map](this.geo); c.root.scale.setScalar(W / 4.2); c.rest = c.top.position.y; }
      this.chaser = this.chasers[map]; this.scene.add(this.chaser.root);
      this.built.forEach((b) => this._drop(b)); this.built.clear();
      this.actors.forEach((a) => { this.scene.remove(a.model.root, a.shadow, a.bubble, a.bits.mesh); a.bits.mesh.material.dispose(); a.bits.mesh.dispose(); a.model.mats.forEach((m) => m.dispose()); });
      this.actors = roster.map((p) => {
        const model = makeRunnerModel(p.color, this.geo);
        const shadow = new THREE.Mesh(this.geo.shadow, this.mat.shadow); shadow.rotation.x = -Math.PI / 2;
        const bubble = new THREE.Mesh(this.geo.ball, this.mat.bubble);
        this.scene.add(model.root, shadow, bubble);
        return { id: p.id, model: model, shadow: shadow, bubble: bubble, bits: this._makeBits(), color: p.color };
      });
      const rects = layout(roster.length);
      this.views = roster.map((p, i) => ({ id: p.id, rect: rects[i], cam: new THREE.PerspectiveCamera(62, 1, 0.1, 150), x: null, y: 0, dist: 7.5, fov: 0, ang: Math.PI, shake: 0, frozen: false }));
      this.resize();
    }

    resize() {
      const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
      if (!w || !h) return;
      this.w = w; this.h = h;
      this.gl.setPixelRatio(this.ratio);
      this.gl.setSize(w, h, false);
      // Resizing wipes the canvas, so finished panels need one fresh draw.
      this.views.forEach((v) => { v.frozen = false; });
    }

    _blade() {
      const g = new THREE.Group();
      const disc = part(this.geo.disc, this.mat.steel, 0, 0, 0); disc.rotation.x = Math.PI / 2; g.add(disc);
      const hub = part(this.geo.hub, this.mat.red, 0, 0, 0); hub.rotation.x = Math.PI / 2; g.add(hub);
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6, tooth = part(this.geo.cone, this.mat.red, Math.cos(a) * 1.15, Math.sin(a) * 1.15, 0, 0.2, 0.4, 0.12);
        tooth.rotation.z = a - Math.PI / 2; g.add(tooth);
      }
      return g;
    }

    /** Anything that shoots out of a wall: 7 m from tip to wall, centred on its middle. */
    _pusher(look, side, o) {
      if (look === 'glove') return this._glove(side);
      const g = new THREE.Group(), tip = -side * 3.5, m = this.mat, geo = this.geo, h = o.y1 - o.y0, mid = (o.y0 + o.y1) / 2 - 1, d = o.z1 - o.z0;
      if (look === 'piston') {
        g.add(part(geo.box, m.red, tip + side * 0.3, mid, 0, 0.6, h, d), part(geo.box, m.white, tip + side * 0.7, mid, 0, 0.2, h * 0.8, d * 0.8), part(geo.box, m.steel, side * 0.5, mid, 0, 6, 0.55, 0.55));
      } else {
        g.add(part(geo.box, m.stone, 0, mid, 0, 7, h, d), part(geo.box, m.red, tip + side * 0.25, mid, 0, 0.52, h + 0.04, d + 0.04));
        [1.6, 3.2].forEach(function (k) { g.add(part(geo.box, m.redDark, tip + side * k, mid, 0, 0.2, h + 0.03, d + 0.03)); });
      }
      return g;
    }
    /** Spring-loaded punching glove, 7 m from tip to wall, centred on its middle. */
    _glove(side) {
      const g = new THREE.Group(), tip = -side * 3.5, m = this.mat, geo = this.geo;
      g.add(part(geo.ball, m.red, tip + side * 0.72, 0, 0, 0.74, 0.7, 0.62));
      g.add(part(geo.ball, m.red, tip + side * 0.95, 0.42, 0.42, 0.36, 0.26, 0.26));
      g.add(part(geo.box, m.white, tip + side * 1.5, 0, 0, 0.3, 0.95, 0.9));
      for (let i = 0; i < 15; i++) { const c = part(geo.box, m.steel, tip + side * (1.85 + i * 0.36), 0, 0, 0.09, 0.8, 0.8); c.rotation.z = i % 2 ? 0.35 : -0.35; g.add(c); }
      return g;
    }
    /** Toy train: an engine and two wagons, 5.5 m long, facing `dir`. */
    _train(dir) {
      const g = new THREE.Group(), m = this.mat, geo = this.geo, add = function (mat, x, y, w, h, d) { g.add(part(geo.box, mat, dir * x, y, 0, w, h, d)); };
      add(m.red, 1.85, 0.5, 1.6, 0.6, 0.95); add(m.redDark, 1.4, 1, 0.75, 0.55, 0.95); add(m.white, 2.7, 0.35, 0.12, 0.35, 0.9);
      add(m.dark, 2.3, 0.98, 0.26, 0.4, 0.26); add(m.dark, 0, 0.3, 5.2, 0.12, 0.3);
      [0, -1.85].forEach(function (x, i) { add(m.red, x, 0.55, 1.55, 0.6, 0.95); add(i ? m.white : m.redDark, x, 0.92, 1.3, 0.2, 0.75); });
      [-2.35, -1.35, -0.5, 0.5, 1.4, 2.35].forEach(function (x) { [-0.5, 0.5].forEach(function (z) { g.add(part(geo.ball, m.dark, dir * x, 0.2, z, 0.2, 0.2, 0.07)); }); });
      return g;
    }

    /**
     * "Don't be here": the floor a timed trap is about to hit turns red, and fills up until the
     * moment it goes off. Every trap warns this way. from: the side it comes from, 0 = all at once.
     */
    _zone(parent, x0, x1, z, depth, y, from) {
      const w = x1 - x0, flat = (mat, up) => { const m = new THREE.Mesh(this.geo.plane, mat); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, y + up, -z); m.scale.set(w, depth, 1); m.visible = false; m.renderOrder = 1; parent.add(m); return m; };
      const base = flat(this.mat.zone, 0), fill = flat(this.mat.zoneFill, 0.01);
      return function (warn) {
        base.visible = fill.visible = warn > 0;
        if (!warn) return;
        fill.scale.set(Math.max(0.01, w * warn), from ? depth : Math.max(0.01, depth * warn), 1);
        fill.position.x = from ? (from > 0 ? x1 - w * warn / 2 : x0 + w * warn / 2) : (x0 + x1) / 2;
      };
    }

    // ---------------- Course meshes ----------------
    _build(sec) {
      const group = new THREE.Group(), b = new Batch(), movers = [], th = this.theme;
      const glow = new Batch();
      sec.floors.forEach((f) => {
        if (!f.cycle) return;
        const t = new Batch(), cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2, w = (f.x1 - f.x0) / 2, l = (f.z1 - f.z0) / 2;
        t.box(-w, w, -0.7, 0, -l, l, th.under, (Math.round(cx) + Math.round(cz / 8)) % 2 ? th.floorA : th.floorB);
        // Cracks mark it as floor you shouldn't linger on.
        [[-0.6, -0.3, -0.7, 0.5], [0.1, 0.4, -0.2, 0.8], [-0.2, 0.7, -0.1, 0.02]].forEach(function (q) { t.box(q[0] * w, q[0] * w + (q[1] - q[0]) * w * 0.25, 0, 0.012, q[2] * l, q[3] * l, th.under); });
        const g = new THREE.Group(), mesh = t.mesh(this.solid); mesh.userData.own = true; g.add(mesh);
        g.position.set(cx, 0, -cz); group.add(g); movers.push({ tile: f, obj: g, x: cx, zone: this._zone(g, -w, w, 0, l * 2, 0.03, 0) });
      });
      (sec.goo || []).forEach(function (q) {
        b.box(q.x0, q.x1, 0, 0.05, q.z0, q.z1, 0x7A35D6, 0x9A4FF0);
        const rnd = cellRnd(Math.round(q.z0 * 3 + q.x0 * 11), 9), n = Math.round((q.x1 - q.x0) * (q.z1 - q.z0) / 5);
        for (let i = 0; i < n; i++) b.ball(q.x0 + 0.3 + rnd() * (q.x1 - q.x0 - 0.6), 0.02, q.z0 + 0.3 + rnd() * (q.z1 - q.z0 - 0.6), 0.12 + rnd() * 0.2, 0xC08BFF);
      });
      sec.floors.forEach(function (f) {
        if (f.cycle) return;
        for (let z = f.z0; z < f.z1 - 0.01;) {
          const cell = Math.floor((z + 0.001) / 3), next = Math.min(f.z1, (cell + 1) * 3);
          b.box(f.x0, f.x1, -2.4, -0.01, z, next, th.under);
          for (let x = f.x0; x < f.x1 - 0.01;) {
            const col = Math.floor((x + W + 0.001) / 2.6), nx = Math.min(f.x1, (col + 1) * 2.6 - W);
            b.quad([x, 0, -z], [nx, 0, -z], [nx, 0, -next], [x, 0, -next], (cell + col) % 2 ? th.floorA : th.floorB);
            x = nx;
          }
          z = next;
        }
      });
      b.box(-W, W, -5.2, -5, sec.z0, sec.z1, th.pit);
      for (let z = sec.z0; z < sec.z1 - 0.01;) {
        const cell = Math.floor((z + 0.001) / 5), next = Math.min(sec.z1, (cell + 1) * 5);
        const col = cell % 2 ? th.wallA : th.wallB;
        [[-W - 0.5, -W], [W, W + 0.5]].forEach(function (x) {
          b.box(x[0], x[1], -8, 5, z, next, col);
          b.box(x[0] - 0.02, x[1] + 0.02, 5, 5.3, z, next, th.trim);
          b.box(x[0] - 0.06, x[1] + 0.06, 0, 0.3, z, next, th.trim);
        });
        if (sec.wall) [[-W, -W + 0.05], [W - 0.05, W]].forEach(function (x) { b.box(x[0], x[1], 0.9, 2.9, z + 0.4, Math.max(z + 0.4, next - 0.4), C.run); });
        const near = function (mounts) { return sec.boxes.some(function (o) { return o.z1 > z - 0.5 && o.z0 < next + 0.5 && mounts.indexOf(o.look === 'saw' ? o.move.mount : o.look) >= 0; }); };
        if (next - z > 4.9) th.decorate(b, cell, z, next, !sec.wall && !near(['wall', 'glove', 'train', 'block', 'piston', 'ram', 'laser']), !near(['swing', 'crusher', 'knife']) && cell % 4 !== 0 && cell > 1);
        // Nothing overhead at the start: the opening shot looks back at the monster's face.
        if (cell % 4 === 0 && cell > 1 && next - z > 2) b.box(-W - 0.5, W + 0.5, 5.3, 5.9, z, z + 0.7, th.arch);
        z = next;
      }
      sec.pads.forEach((p) => {
        const g = new THREE.PlaneGeometry(p.x1 - p.x0, p.z1 - p.z0);
        const m = new THREE.Mesh(g, this.boostMat);
        m.rotation.x = -Math.PI / 2; m.position.set((p.x0 + p.x1) / 2, 0.03, -(p.z0 + p.z1) / 2); m.userData.own = true;
        group.add(m);
      });
      sec.belts.forEach((bl) => {
        const w = bl.x1 - bl.x0, l = bl.z1 - bl.z0;
        const g = new THREE.PlaneGeometry(w, l), uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 2, uv.getY(i) * l / 2);
        const m = new THREE.Mesh(g, this.belt[bl.push > 0 ? 0 : 1]);
        m.rotation.x = -Math.PI / 2; m.position.set((bl.x0 + bl.x1) / 2, 0.015, -(bl.z0 + bl.z1) / 2); m.userData.own = true;
        group.add(m);
      });
      sec.boxes.forEach((o) => {
        const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2, w = o.x1 - o.x0;
        if (o.look === 'crate') {
          b.box(o.x0, o.x1, 0, o.y1, o.z0, o.z1, C.yellow, 0xFFD968);
          b.box(o.x0 - 0.04, o.x1 + 0.04, 0.5, 0.72, o.z0 - 0.04, o.z1 + 0.04, 0xC98A12);
        } else if (o.look === 'hurdle') {
          for (let i = 0; i < 10; i++) b.box(o.x0 + w * i / 10, o.x0 + w * (i + 1) / 10, 0.35, o.y1, o.z0, o.z1, i % 2 ? C.dark : C.yellow);
          [o.x0 + 0.3, 0, o.x1 - 0.3].forEach(function (x) { b.box(x - 0.1, x + 0.1, 0, 0.35, cz - 0.1, cz + 0.1, C.dark); });
        } else if (o.look === 'spikes') {
          b.box(o.x0, o.x1, 0, 0.07, o.z0, o.z1, C.redDark);
          const nx = Math.max(1, Math.round(w / 0.62)), nz = Math.max(1, Math.round((o.z1 - o.z0) / 0.7));
          for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) b.spike(o.x0 + (i + 0.5) * w / nx, o.z0 + (j + 0.5) * (o.z1 - o.z0) / nz, 0.24, 0.05, 0.78, C.red);
        } else if (o.look === 'pillar') {
          for (let y = 0; y < 5; y++) b.box(o.x0, o.x1, y, y + 1, o.z0, o.z1, y % 2 ? C.white : C.red);
        } else if (o.look === 'saw') {
          const mount = o.move.mount, cy = mount === 'floor' ? 0.05 : (o.y0 + o.y1) / 2, top = 5.6;
          const blade = this._blade(), g = new THREE.Group(), mover = { box: o, obj: g, x: cx, y: cy, blade: blade };
          g.add(blade);
          // A line on the floor shows where every saw row is, whatever it hangs from.
          const onFloor = sec.floors.some(function (f) { return f.z0 <= cz && f.z1 >= cz; });
          if (onFloor) b.box(-W, W, 0.01, 0.03, cz - 0.16, cz + 0.16, mount === 'floor' ? C.dark : C.redDark);
          if (mount === 'wall') {
            const side = Math.sign(cx), a = o.move.amp + 0.9;
            b.box(Math.min(side * W, side * (W - 0.04)), Math.max(side * W, side * (W - 0.04)), cy - a, cy + a, cz - 0.2, cz + 0.2, C.dark);
          } else if (mount === 'swing') {
            b.box(-W - 0.5, W + 0.5, top - 0.25, top + 0.25, cz - 0.25, cz + 0.25, C.dark);
            const len = top - cy;
            g.add(part(this.geo.box, this.mat.steel, 0, -len / 2, 0.16, 0.14, len, 0.1));
            mover.pivot = true; mover.y = top; blade.position.y = -len;
          }
          g.position.set(cx, mover.y, -cz); group.add(g); movers.push(mover);
        } else if (o.look === 'knife') {
          const g = new THREE.Group(), edge = part(this.geo.box, this.mat.red, 0, 0.18, 0, w, 0.36, 0.12);
          g.add(edge, part(this.geo.box, this.mat.steel, 0, 1.15, 0, w, 1.6, 0.16), part(this.geo.box, this.mat.dark, 0, 2.6, 0, 0.5, 1.4, 0.34), part(this.geo.box, this.mat.steel, 0, 6.2, 0, 0.18, 6, 0.18));
          b.box(o.x0, o.x1, 0.005, 0.03, cz - 0.12, cz + 0.12, C.redDark);
          g.position.set(cx, 0, -cz); group.add(g); movers.push({ box: o, obj: g, x: cx, y: 0, head: edge });
        } else if (o.look === 'flame') {
          b.tube(cx, 0, cz, 1.5, 1.45, 0.05, C.dark);
          const ring = part(this.geo.log, this.mat.stove, cx, 0.07, -cz, 1.05, 0.06, 1.05), g = new THREE.Group();
          for (let i = 0; i < 7; i++) { const a = i * Math.PI / 3, k = i === 6 ? 0 : 0.8; g.add(part(this.geo.flame, i % 2 ? this.mat.orange : this.mat.hot, Math.cos(a) * k, i === 6 ? 1.3 : 0.95, Math.sin(a) * k, 0.5, i === 6 ? 2.6 : 1.9, 0.5)); }
          g.position.set(cx, 0, -cz); group.add(g, ring); movers.push({ box: o, obj: g, x: cx, y: 0, lamps: [ring], idle: this.mat.stove, flicker: true });
        } else if (o.look === 'toast') {
          const g = new THREE.Group();
          g.add(part(this.geo.box, this.mat.amber, 0, 0.7, 0, w, 1.4, 0.6), part(this.geo.box, this.mat.yellow, 0, 0.72, 0, w * 0.8, 1.12, 0.66));
          b.box(o.x0 - 0.1, o.x1 + 0.1, 0.005, 0.03, o.z0 - 0.1, o.z1 + 0.1, C.dark);
          g.position.set(cx, 0, -cz); group.add(g); movers.push({ box: o, obj: g, x: cx, y: 0, peek: 0.35 });
        } else if (o.look === 'thorns') {
          const s = new Batch(), n = Math.max(1, Math.round(w / 0.7));
          for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) s.spike((i + 0.5) * w / n - w / 2, (j - 0.5) * 0.75, 0.26, 0, 1.45, j ? C.red : 0xC4262C);
          b.box(o.x0 + 0.05, o.x1 - 0.05, 0.005, 0.025, o.z0, o.z1, 0x6E5E40);
          const g = new THREE.Group(), mesh = s.mesh(this.solid); mesh.userData.own = true; g.add(mesh);
          g.position.set(cx, 0, -cz); group.add(g); movers.push({ box: o, obj: g, x: cx, y: 0, peek: 0.45 });
        } else if (o.look === 'pin') {
          const g = new THREE.Group(), roll = new THREE.Group(), r = 0.48;
          const body = part(this.geo.log, this.mat.red, 0, 0, 0, r, w - 1.6, r); body.rotation.z = Math.PI / 2; roll.add(body);
          [-1, 1].forEach((s) => { const h = part(this.geo.log, this.mat.white, s * (w / 2 - 0.4), 0, 0, 0.2, 0.8, 0.2); h.rotation.z = Math.PI / 2; roll.add(h); });
          for (let i = 0; i < 4; i++) roll.add(part(this.geo.box, this.mat.redDark, 0, Math.cos(i * Math.PI / 2) * r, Math.sin(i * Math.PI / 2) * r, w - 1.7, 0.1, 0.1));
          g.add(roll); g.position.set(cx, r, -cz); group.add(g); movers.push({ box: o, obj: g, x: cx, y: r, z: cz, tumble: roll, r: r });
        } else if (o.look === 'boulder') {
          const g = new THREE.Group(), roll = new THREE.Group(), r = 1.5;
          roll.add(part(this.geo.ball, this.mat.stone, 0, 0, 0, r, r, r));
          for (let i = 0; i < 10; i++) { // red studs all over
            const y = 1 - 2 * (i + 0.5) / 10, q = Math.sqrt(1 - y * y), a = i * 2.4, v = new THREE.Vector3(q * Math.cos(a), y, q * Math.sin(a));
            const c = part(this.geo.cone, this.mat.red, v.x * r, v.y * r, v.z * r, 0.36, 0.6, 0.36); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v); roll.add(c);
          }
          g.add(roll); g.position.set(cx, r, -cz); group.add(g); movers.push({ box: o, obj: g, x: cx, y: r, z: cz, tumble: roll, r: r });
        } else if (o.look === 'laser') {
          const s = new Batch(), lamps = [];
          for (let i = 0; i < 6; i++) s.box(-w / 2, w / 2, 0.3 + i * 0.62, 0.4 + i * 0.62, -0.05, 0.05, i % 2 ? 0xFF6A5A : 0xFF2A1A);
          [o.x0, o.x1].forEach((x) => { b.box(x - 0.13, x + 0.13, 0, 3.9, cz - 0.2, cz + 0.2, C.dark); const l = part(this.geo.ball, this.mat.redDark, x, 4.05, -cz, 0.24, 0.24, 0.24); lamps.push(l); group.add(l); });
          const mesh = s.mesh(this.lit); mesh.userData.own = true; mesh.position.set(cx, 0, -cz); group.add(mesh); movers.push({ box: o, obj: mesh, x: cx, y: 0, lamps: lamps });
        } else if (o.look === 'beam') {
          glow.box(o.x0, o.x1, 0.38, 0.5, cz - 0.05, cz + 0.05, 0xFF2A1A);
          [-W + 0.15, W - 0.15].forEach(function (x) { b.box(x - 0.15, x + 0.15, 0, 0.75, cz - 0.2, cz + 0.2, C.dark); });
        } else if (o.look === 'grid') {
          for (let z = o.z0; z <= o.z1; z += 1.6) glow.box(o.x0, o.x1, 1.92, 1.99, z - 0.04, z + 0.04, 0xFF3A2A);
          for (let x = -W + 1.3; x < W; x += 2.6) glow.box(x - 0.04, x + 0.04, 1.93, 1.98, o.z0, o.z1, 0xFF7A6A);
          [-1, 1].forEach(function (s) { b.box(Math.min(s * W, s * (W - 0.2)), Math.max(s * W, s * (W - 0.2)), 1.75, 2.15, o.z0, o.z1, C.dark); });
          [o.z0, o.z1].forEach(function (z) { b.box(-W, W, 2, 2.35, z - 0.12, z + 0.12, C.dark); for (let x = -W + 0.5; x < W; x += 1.3) glow.box(x, x + 0.6, 2.08, 2.27, z - 0.15, z + 0.15, 0xFF2A1A); });
        } else if (o.look === 'glove' || o.look === 'piston' || o.look === 'ram') {
          const side = Math.sign(cx), g = this._pusher(o.look, side, o), lamp = part(this.geo.ball, this.mat.redDark, side * (W - 0.05), 2.35, -cz, 0.12, 0.24, 0.24);
          b.box(Math.min(side * W, side * (W - 0.07)), Math.max(side * W, side * (W - 0.07)), Math.max(0, o.y0 - 0.15), o.y1 + 0.2, o.z0 - 0.2, o.z1 + 0.2, C.dark);
          lamp.position.y = o.y1 + 0.6;
          g.position.set(cx, 1, -cz); group.add(g, lamp); movers.push({ box: o, obj: g, x: cx, y: 1, lamps: [lamp], side: side });
        } else if (o.look === 'train') {
          const g = this._train(o.move.dir), lamps = [];
          [-0.4, 0.4].forEach(function (dz) { b.box(-W, W, 0.01, 0.06, cz + dz - 0.06, cz + dz + 0.06, C.steel); });
          for (let x = -W + 0.5; x < W; x += 1) b.box(x - 0.12, x + 0.12, 0.005, 0.03, cz - 0.65, cz + 0.65, 0x9A7650);
          [-1, 1].forEach((side) => {
            b.box(Math.min(side * W, side * (W - 0.05)), Math.max(side * W, side * (W - 0.05)), 0, 2, cz - 1, cz + 1, C.dark);
            const lamp = part(this.geo.ball, this.mat.redDark, side * (W - 0.05), 2.45, -cz, 0.12, 0.26, 0.26); lamps.push(lamp); group.add(lamp);
          });
          g.position.set(cx, 0, -cz); group.add(g); movers.push({ box: o, obj: g, x: cx, y: 0, lamps: lamps, hideAt: 9.4 });
        } else if (o.look === 'block') {
          const g = new THREE.Group();
          g.add(part(this.geo.box, this.mat.yellow, 0, 0, 0, 1.4, 1.4, 1.4));
          [[1.44, 0.9, 0.9], [0.9, 1.44, 0.9], [0.9, 0.9, 1.44]].forEach((q) => { g.add(part(this.geo.box, this.mat.amber, 0, 0, 0, q[0], q[1], q[2])); });
          g.add(part(this.geo.ball, this.mat.white, 0, 0, 0.7, 0.26, 0.26, 0.08));
          [-1, 1].forEach(function (side) { // chute in, hatch out
            const from = side === -o.move.dir;
            b.box(Math.min(side * W, side * (W - 0.05)), Math.max(side * W, side * (W - 0.05)), from ? 2.4 : 0, from ? 4.3 : 1.9, cz - 1, cz + 1, C.dark);
          });
          g.position.set(cx, 0.7, -cz); group.add(g); movers.push({ box: o, obj: g, x: cx, y: 0.7, roll: true, hideAt: W + 0.7 });
        } else if (o.look === 'crusher') {
          const g = new THREE.Group(), d = o.z1 - o.z0;
          const head = part(this.geo.box, this.mat.red, 0, 0.5, 0, w, 1, d); g.add(head);
          g.add(part(this.geo.box, this.mat.redDark, 0, 1.6, 0, w * 0.9, 1.2, d * 0.9));
          g.add(part(this.geo.box, this.mat.steel, 0, 5.2, 0, 0.7, 6, 0.7));
          [o.z0, o.z1].forEach((z) => b.box(o.x0, o.x1, 0.005, 0.03, z - 0.07, z + 0.07, C.dark));
          g.position.set(cx, 0, -cz); group.add(g); movers.push({ box: o, obj: g, x: cx, y: 0, head: head });
        }
        const danger = o.move && ER.dangerZone(o), pad = o.look === 'toast' ? 0.25 : 0;   // so it shows around the slice
        if (danger) movers[movers.length - 1].zone = this._zone(group, danger.x0 - pad, danger.x1 + pad, cz, Math.max(o.look === 'toast' ? 3.2 : 2.2, o.z1 - o.z0), o.look === 'flame' ? 0.14 : 0.07, danger.from);
      });
      const mesh = b.mesh(this.solid); mesh.userData.own = true; group.add(mesh);
      if (glow.p.length) { const m = glow.mesh(this.lit); m.userData.own = true; group.add(m); }
      this.scene.add(group);
      return { group: group, movers: movers };
    }
    _drop(b) { this.scene.remove(b.group); b.group.traverse(function (o) { if (o.userData.own) o.geometry.dispose(); }); }

    _syncCourse(zMin, zMax) {
      const secs = this.world.course.sections;
      this.built.forEach((b, i) => { if (!secs[i] || secs[i].z1 < zMin || secs[i].z0 > zMax) { this._drop(b); this.built.delete(i); } });
      for (let i = 0; i < secs.length && secs[i].z0 <= zMax; i++) {
        if (secs[i].z1 >= zMin && !this.built.has(i)) this.built.set(i, this._build(secs[i]));
      }
      const off = { x: 0, y: 0 }, t = this.world.t;
      const mat = this.mat, still = this.reduceMotion, blink = (t * 2.5) % 1 < 0.5;   // slow enough to be comfortable to look at
      this.built.forEach(function (b) {
        b.movers.forEach(function (m) {
          if (m.tile) {
            const s = ER.tileState(m.tile, t);
            m.zone(s.warn);
            m.obj.position.y = s.y; m.obj.position.x = m.x + (s.warn && !still ? Math.sin(t * 60) * 0.07 * s.warn : 0);
            return;
          }
          ER.offsetOf(m.box, t, off);
          const warn = m.zone ? ER.trapWarn(m.box.move, t) : 0, soon = warn > 0 && warn < 1;
          if (m.zone) m.zone(warn);
          if (m.tumble) { // rolling toward the runners; shrinks in and out at the ends
            const k = Math.min(1, (m.box.move.len / 2 - Math.abs(off.z)) / 4);
            m.obj.position.z = -(m.z + off.z); m.obj.scale.setScalar(Math.max(0.01, k)); m.tumble.rotation.x = off.a / m.r;
            m.obj.position.y = m.r * k; return;
          }
          if (m.pivot) m.obj.rotation.z = off.a;
          else { m.obj.position.x = m.x + off.x; m.obj.position.y = m.y + off.y; }
          if (m.blade) m.blade.rotation.z = -t * 9;
          if (m.roll) m.obj.rotation.z = off.a;
          if (m.flicker) {
            m.obj.scale.set(1, 0.88 + Math.sin(t * 31) * 0.12, 1);
            // A low pilot light first, creeping up until the whole thing goes.
            if (soon) { m.obj.position.y = 0.05; m.obj.scale.set(0.45 + 0.35 * warn, (0.1 + 0.18 * warn) * (0.85 + Math.sin(t * 23) * 0.15), 0.45 + 0.35 * warn); }
          }
          // Tips poke through the floor just before they spring up.
          if (m.peek && soon) m.obj.position.y = -1.45 + m.peek * Math.min(1, warn * 3);
          if (m.hideAt) m.obj.visible = Math.abs(off.x) < m.hideAt;
          if (m.lamps) {
            const lit = warn === 1 ? mat.hot : soon && blink ? mat.flash : m.idle || mat.redDark;
            m.lamps.forEach(function (l) { l.material = lit; });
            // The glove peeks out of the wall just before it fires.
            if (m.side && soon) m.obj.position.x -= m.side * 0.55 * warn;
          }
          if (m.head) {
            // Flashes white while it waits, then stays bright red once it is falling.
            m.head.material = warn === 1 ? mat.hot : soon && blink ? mat.flash : mat.red;
            if (soon && !still) m.obj.position.x += Math.sin(t * 70) * 0.09 * warn;
          }
        });
      });
      this.belt[0].map.offset.x = -(t * 2) % 1; this.belt[1].map.offset.x = (t * 2) % 1;
      this.boostMat.map.offset.y = -(t * 2.5) % 1;
    }

    // ---------------- Runners ----------------
    _pose(a, r) {
      const m = a.model, root = m.root;
      a.show = r.inv <= 0 || Math.floor(r.inv * 12) % 2 === 0; // blinks while protected
      root.scale.set(1, 1, 1);
      root.position.set(r.x, r.y - (r.stuck ? 0.13 : 0), -r.z); root.rotation.set(0, 0, 0); m.body.rotation.set(0, 0, 0);
      const ph = r.z * 1.15, s = Math.sin(ph);
      if (!r.alive) {
        if (r.cause === 'crusher') { root.scale.set(1.5, 0.1, 1.5); root.position.y = Math.max(0, r.y); }
        else if (r.cause === 'caught') a.show = r.deadT < 0.35;
        else { const k = Math.min(r.deadT, 1); root.rotation.set(k * 8, k * 3, k * 5); root.position.y += 0.5; }
        m.legL.rotation.x = m.armR.rotation.x = 1; m.legR.rotation.x = m.armL.rotation.x = -1;
      } else if (r.wall) {
        root.rotation.z = r.wall * 0.55;
        m.legL.rotation.x = s * 1.2; m.legR.rotation.x = -s * 1.2; m.armL.rotation.x = -s; m.armR.rotation.x = s;
      } else if (r.grounded) {
        const run = this.world.frozen ? 0 : 1;
        root.position.y += Math.abs(Math.cos(ph)) * 0.1 * run;
        root.rotation.z = -r.vx * 0.022;
        m.body.rotation.x = -0.16 * run;
        m.legL.rotation.x = s * 1.15 * run; m.legR.rotation.x = -s * 1.15 * run;
        m.armL.rotation.x = -s * 1.1 * run; m.armR.rotation.x = s * 1.1 * run;
      } else {
        root.rotation.z = -r.vx * 0.03;
        m.legL.rotation.x = 0.9; m.legR.rotation.x = -0.7; m.armL.rotation.x = m.armR.rotation.x = 2.6;
        if (!r.airJump) root.rotation.x = r.vy > 0 ? -(ER.T.AIR_JUMP - r.vy) * 0.7 : 0;
      }
      if (r.alive && r.stumble > 0) { root.rotation.x -= 0.5; root.rotation.z += Math.sin(r.stumble * 28) * 0.3; }
      const f = r.alive && r.y > -0.1 ? ER.floorUnder(this.world.course, r) : null;
      a.shade = !!f;
      a.bubble.position.set(r.x, r.y + 0.8, -r.z); a.bubble.scale.setScalar(1.15 + Math.sin(this.world.t * 7) * 0.04); a.bubbled = r.alive && r.bubble > 0;
      if (f) { const k = Math.max(0.35, 1 - r.y * 0.22); a.shadow.position.set(r.x, 0.03, -r.z); a.shadow.scale.set(k, k, k); }
    }

    onEvent(ev) {
      const r = this.world.get(ev.id), a = this.actors.find(function (x) { return x.id === ev.id; }), v = this.views.find(function (x) { return x.id === ev.id; });
      if (!r || !a) return;
      if (ev.type === 'stumble') { this.burst(a, r.x, 0.6, r.z + 0.5, C.yellow, 10); if (v) v.shake = 0.5; }
      if (ev.type === 'pop') this.burst(a, r.x, r.y + 0.8, r.z, 0xD8F6FF, 14);
      if (ev.type === 'respawn' && v) Object.assign(v, { x: r.x, y: 0, ang: 0, dist: 7.5, shake: 0 });
      if (ev.type === 'boost') this.burst(a, r.x, 0.4, r.z, C.boost, 12);
      if (ev.type === 'die' && ev.cause !== 'fall') { this.burst(a, r.x, r.y + 0.8, r.z, a.color, 18); if (v) v.shake = 1; }
    }

    /** intro: 0..1 while the countdown camera swings round from the chaser, else null. */
    render(dt, intro) {
      const world = this.world;
      if (!world || !this.w) return;
      this._adapt(dt);
      let zMin = Infinity, zMax = -Infinity;
      this.views.forEach(function (v) { if (v.frozen) return; const r = world.get(v.id); zMin = Math.min(zMin, r.z); zMax = Math.max(zMax, r.z); });
      if (zMin === Infinity) return;
      this._syncCourse(zMin - 30, zMax + 130);
      this.actors.forEach((a) => { this._pose(a, world.get(a.id)); });
      this.actors.forEach((a) => { this._stepBits(a.bits, dt); });
      const ch = this.chaser, now = performance.now();
      ch.top.position.y = ch.rest + Math.abs(Math.sin(now / 130)) * ch.bite;
      if (ch.spin) ch.spin.rotation.y = now / 40;
      if (ch.wobble) ch.root.scale.set((1 + Math.sin(now / 170) * 0.05) * W / 4.2, (1 - Math.sin(now / 170) * 0.06) * W / 4.2, W / 4.2);
      this.views.forEach((v) => { if (!v.frozen) this._view(v, dt, intro); });
    }

    _stepBits(b, dt) {
      b.list.forEach(function (p, i) {
        if (p.life > 0) { p.life -= dt; p.vy -= 20 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
        const s = p.life > 0 ? p.s : 0;
        b.dummy.position.set(p.x || 0, p.y || 0, -(p.z || 0)); b.dummy.rotation.set(p.life * 9, p.life * 7, 0); b.dummy.scale.set(s, s, s);
        b.dummy.updateMatrix(); b.mesh.setMatrixAt(i, b.dummy.matrix);
      });
      b.mesh.instanceMatrix.needsUpdate = true;
    }

    _view(v, dt, intro) {
      const world = this.world, r = world.get(v.id), k = Math.min(1, dt * 9);
      const caught = r.cause === 'caught';
      if (v.x === null) { v.x = r.x; v.y = 0; }
      const ry = r.alive ? Math.max(0, r.y) : Math.max(0, Math.min(r.y, 1));
      v.x += (r.x - v.x) * k; v.y += (ry - v.y) * k * 0.7;
      const gap = world.gap(r);
      // Pull in as the chaser nears, so it never swallows the camera.
      const wantDist = r.alive ? Math.max(5.4, Math.min(7.5, gap - 2)) : 8.5;
      v.dist += (wantDist - v.dist) * Math.min(1, dt * 3);
      let ang = 0;
      if (intro !== null && intro !== undefined) { const e = Math.max(0, Math.min(1, (intro - 0.55) / 0.4)); ang = Math.PI * (1 - e * e * (3 - 2 * e)); v.ang = ang; }
      else { v.ang += ((caught ? Math.PI : 0) - v.ang) * Math.min(1, dt * 14); ang = v.ang; }
      v.shake = Math.max(0, v.shake - dt * 2.2);
      const sh = this.reduceMotion ? 0 : v.shake * 0.22;

      const cam = v.cam, x = v.x * 0.8;
      const cz = r.z - Math.cos(ang) * v.dist;
      cam.position.set(x + Math.sin(ang) * v.dist * 0.6 + (Math.random() - 0.5) * sh, 4 + v.y * 0.55 + (Math.random() - 0.5) * sh, -cz);
      const ahead = Math.cos(ang) * 7;
      cam.lookAt(x, 1.1 + v.y * 0.5, -(r.z + ahead));

      const [fx, fy, fw, fh] = v.rect;
      const px = Math.round(fx * this.w), pw = Math.round((fx + fw) * this.w) - px, top = Math.round(fy * this.h), ph = Math.round((fy + fh) * this.h) - top;
      // The view widens with speed, and kicks out further on a boost.
      const T = ER.T, fast = (world.speed() - T.V0) / (T.VMAX - T.V0) * 9 + (r.boost > 0 ? 11 : 0);
      v.fov += (fast - v.fov) * Math.min(1, dt * 5);
      cam.aspect = pw / ph; cam.fov = (cam.aspect < 1.2 ? 72 : 60) + v.fov; cam.updateProjectionMatrix();

      const ch = this.chaser.root;
      const chZ = caught ? Math.min(world.chaserZ, r.z + 0.4) : world.chaserZ;
      ch.position.set(0, 0, -(chZ - 1)); ch.rotation.y = 0;
      ch.visible = Math.cos(ang) < 0.5;
      this.actors.forEach((a) => {
        const mine = a.id === v.id, seen = mine || (SHOW_RIVALS && world.get(a.id).alive);
        a.model.mats.forEach(function (m) { m.opacity = mine ? 1 : 0.32; });
        // See-through rivals would show their eyes through the back of the head.
        a.model.face.forEach(function (m) { m.visible = mine || Math.cos(ang) < 0; });
        a.model.root.visible = seen && a.show;
        a.shadow.visible = seen && a.shade;
        a.bubble.visible = seen && a.bubbled;
        a.bits.mesh.visible = seen;
      });

      this.gl.setViewport(px, this.h - top - ph, pw, ph);
      this.gl.setScissor(px, this.h - top - ph, pw, ph);
      this.gl.clear();
      this.gl.render(this.scene, cam);
      if (r.out && r.deadT > DEAD_VIEW_S) v.frozen = true;
    }

    /** Drop the resolution when the machine can't keep up. */
    _adapt(dt) {
      if (dt <= 0 || dt > 0.2) return;
      this.frames++; if (dt > 0.021) this.slow++;
      if (this.frames < 90) return;
      if (this.slow > 45 && this.ratio > 0.6) { this.ratio = Math.max(0.6, this.ratio * 0.8); this.resize(); }
      this.frames = this.slow = 0;
    }
  }

  /** The runner standing still, for the lobby (see /shared/3d/stage3d.js). */
  function figure(p) {
    const m = makeRunnerModel(p.color, { capsule: new THREE.CapsuleGeometry(0.34, 0.5, 8, 24), box: new THREE.BoxGeometry(1, 1, 1), ball: new THREE.SphereGeometry(1, 20, 14) });
    const holder = new THREE.Group(), body = new THREE.Group(), turn = new THREE.Group();
    m.root.traverse(function (o) { o.castShadow = !!o.isMesh; });
    turn.add(m.root); turn.rotation.y = Math.PI; turn.scale.setScalar(2.6); body.add(turn); holder.add(body);
    return { root: holder, body: body, head: new THREE.Group(), tall: 4.3, tick: function (t, q) { const up = q.party || q.hop ? 2.7 : 0.12; [m.armL, m.armR].forEach(function (a, i) { a.rotation.z += ((i ? 1 : -1) * up - a.rotation.z) * 0.18; }); } };
  }

  global.EndlessRunRender = { Renderer: Renderer, layout: layout, figure: figure };
})(window);
