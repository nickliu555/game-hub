/* Ragdoll Rumble — the six stages in 3D, plus the small geometry kit they (and
 * the fighters in render3d.js) are built from.
 *
 * Each stage is a builder returning { group, sky, fog, lights, update }. Walkable
 * tops always sit exactly where the physics has them. The scenery behind stays
 * darker and lower in contrast than anything you can stand on, and floors stop
 * just in front of the fighters (FRONT) so a deep edge never looks wider than
 * the real ledge.
 *
 * Engine y points down, Three's points up: everything here is in Three's.
 */
(function (global) {
  'use strict';

  const THREE = global.THREE, NM = global.RagdollRumble;
  if (!THREE) return;
  const FRONT = 1.1, BACK = -4.8;

  // ---------------- Kit ----------------
  /** Paint a geometry with vertex colors: one color, or a function of the vertex. */
  function tint(geo, color, dim) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const pos = g.attributes.position, out = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      c.set(typeof color === 'function' ? color(pos.getX(i), pos.getY(i), pos.getZ(i), i) : color);
      if (dim) c.multiplyScalar(dim);
      c.toArray(out, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(out, 3));
    return g;
  }
  /** One mesh's worth of geometry from several tinted pieces, to keep draw calls low. */
  function merge(list) {
    const out = new THREE.BufferGeometry();
    [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]].forEach(([name, size]) => {
      const n = list.reduce((s, g) => s + g.attributes[name].array.length, 0), arr = new Float32Array(n);
      let o = 0;
      list.forEach((g) => { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; });
      out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    });
    list.forEach((g) => g.dispose());
    return out;
  }
  const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg || 14);
  /** Tapered capsule hanging from the origin: radius ra at y = 0 to rb at y = -len. */
  function taper(ra, rb, len, seg) {
    const pts = [];
    for (let i = 0; i <= 5; i++) { const a = -Math.PI / 2 + i / 5 * Math.PI / 2; pts.push([Math.cos(a) * rb, -len + Math.sin(a) * rb]); }
    for (let i = 0; i <= 5; i++) { const a = i / 5 * Math.PI / 2; pts.push([Math.cos(a) * ra, Math.sin(a) * ra]); }
    return lathe(pts, seg || 12);
  }
  const ball = (r, x, y, z) => new THREE.SphereGeometry(r, 14, 10).translate(x || 0, y || 0, z || 0);
  const box = (x0, x1, y0, y1, z0, z1) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const post = (r0, r1, h, x, y, z, seg) => new THREE.CylinderGeometry(r1, r0, h, seg || 10).translate(x, y + h / 2, z);
  /** A straight rod between two points. */
  function rod(a, b, r) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r, r, d.length(), 7);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    return g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  }
  /** A flat polygon (in x, y) pulled out in depth from z0 to z1. */
  const slab = (pts, z0, z1) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1]))), { depth: z1 - z0, bevelEnabled: false }).translate(0, 0, z0);

  function canvasTex(w, h, paint, repeat) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    paint(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  function rng(seed) { let a = seed; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; }
  /** Repeatable noise in 0..1 from a position, so merged vertices always agree. */
  const hash = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); };

  function sky(stops, extra) {
    return canvasTex(1024, 576, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      stops.forEach((s) => g.addColorStop(s[0], s[1]));
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      if (extra) extra(ctx, w, h);
    });
  }
  function glowTex(rgb) {
    return canvasTex(128, 128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(' + rgb + ',1)'); g.addColorStop(0.3, 'rgba(' + rgb + ',0.45)'); g.addColorStop(1, 'rgba(' + rgb + ',0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    });
  }
  const glow = (rgb, size, x, y, z) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(rgb), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    s.scale.setScalar(size); s.position.set(x, y, z);
    return s;
  };

  const lam = (o) => new THREE.MeshLambertMaterial(Object.assign({ vertexColors: true }, o));
  const mesh = (list, mat) => new THREE.Mesh(merge(list), mat || lam());

  /**
   * Rough rock with a flat walkable top: a finely divided box whose front, sides
   * and underside are pushed about, but never above y1 or outside x0..x1.
   */
  function crag(x0, x1, y0, y1, z0, z1, rough, color) {
    const nx = Math.max(3, Math.round((x1 - x0) / 0.9)), ny = Math.max(3, Math.round((y1 - y0) / 1.1)), nz = 5;
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0, nx, ny, nz).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), deep = Math.min(1, (y1 - y) / 1.6);
      if (deep <= 0) continue;
      const n = hash(Math.round(x * 10), Math.round(y * 10), Math.round(z * 10)), m = hash(Math.round(x * 10) + 9, Math.round(y * 10), Math.round(z * 10));
      if (z > z1 - 0.01) {
        p.setZ(i, z - n * rough * deep);
        // Slide the inner points about, so the facets don't line up in a grid.
        if (x > x0 + 0.01 && x < x1 - 0.01) p.setX(i, x + (m - 0.5) * 0.75 * deep);
      }
      if (x < x0 + 0.01) p.setX(i, x + m * rough * 0.8 * deep);
      if (x > x1 - 0.01) p.setX(i, x - m * rough * 0.8 * deep);
      if (y > y0 + 0.01) p.setY(i, y - n * 0.75 * deep);
    }
    const flat = g.toNonIndexed(); flat.computeVertexNormals();
    // One shade per triangle, for a chipped look.
    return tint(flat, (x, y, z, i) => { const k = i - i % 3, q = flat.attributes.position; return color((q.getX(k) + q.getX(k + 1) + q.getX(k + 2)) / 3, (q.getY(k) + q.getY(k + 1) + q.getY(k + 2)) / 3, hash(k, 3, 7)); });
  }

  /** A floating plank platform: board tops, a darker body, and beams underneath. */
  function planks(p, top, seam, side, beam) {
    const y = -p.y, out = [
      tint(box(p.x0, p.x1, y - 0.12, y, -1.6, 0.6), top),
      tint(box(p.x0 + 0.06, p.x1 - 0.06, y - 0.36, y - 0.12, -1.54, 0.54), side),
    ];
    for (let x = p.x0 + 0.5; x < p.x1 - 0.2; x += 0.5) out.push(tint(box(x - 0.015, x + 0.015, y, y + 0.01, -1.58, 0.58), seam));
    [p.x0 + 0.5, p.x1 - 0.7].forEach((x) => out.push(tint(box(x, x + 0.2, y - 0.62, y - 0.36, -1.3, 0.3), beam)));
    return out;
  }

  /**
   * Moving sea or lava: rolling waves with hard-edged cartoon patches. `dark`
   * patches read as troughs (or cooled crust), `light` ones as foam (or heat).
   */
  function liquid(o) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        t: { value: 0 }, amp: { value: o.amp }, freq: { value: o.freq }, speed: { value: o.speed }, cell: { value: o.cell },
        base: { value: new THREE.Color(o.base) }, light: { value: new THREE.Color(o.light) }, dark: { value: new THREE.Color(o.dark) },
        fogC: { value: new THREE.Color(o.fog) }, fogN: { value: 40 }, fogF: { value: 140 },
      },
      vertexShader: `uniform float t, amp, freq, speed; varying vec2 vP; varying float vH, vD;
        void main() {
          vec3 p = position;
          vH = sin(p.x * freq + t * speed) * 0.6 + sin(p.z * freq * 0.8 - t * speed * 0.7 + p.x * 0.2) * 0.4;
          p.y += vH * amp; vP = p.xz;
          vec4 mv = modelViewMatrix * vec4(p, 1.0); vD = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform float t, speed, cell, fogN, fogF; uniform vec3 base, light, dark, fogC; varying vec2 vP; varying float vH, vD;
        void main() {
          vec2 q = vP * cell; float s = t * speed * 0.35;
          float n = sin(q.x + sin(q.y * 1.7 + s) * 1.3) * sin(q.y * 1.1 - s + sin(q.x * 0.9) * 1.4) + vH * 0.35;
          vec3 c = mix(base, dark, step(n, -0.42) * 0.8);
          c = mix(c, light, smoothstep(0.62, 0.7, n));
          gl_FragColor = vec4(mix(c, fogC, smoothstep(fogN, fogF, vD)), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const g = new THREE.PlaneGeometry(150, 120, 100, 60).rotateX(-Math.PI / 2).translate(0, 0, -25);
    const m = new THREE.Mesh(g, mat);
    m.userData.tick = (t, fog) => { mat.uniforms.t.value = t; mat.uniforms.fogN.value = fog.near; mat.uniforms.fogF.value = fog.far; };
    return m;
  }

  /** Drifting specks (snow, embers, dust) that wrap around the camera's view. */
  function specks(n, color, size, opacity) {
    const pos = new Float32Array(n * 3), r = rng(71), seed = [];
    for (let i = 0; i < n; i++) seed.push([r(), r(), r(), 0.6 + r() * 0.8]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color, size, transparent: true, opacity, depthWrite: false, fog: false }));
    pts.frustumCulled = false;
    const wrap = (v, lo, hi) => { const w = hi - lo; return lo + (((v - lo) % w) + w) % w; };
    let ox = 0, oy = 0;
    pts.userData.tick = (v, dt, vx, vy, t) => {
      ox += vx * dt; oy += vy * dt;
      for (let i = 0; i < n; i++) {
        const s = seed[i];
        pos[i * 3] = wrap(s[0] * 60 + ox * s[3] + Math.sin(t * s[3] + i) * 0.5, v.x0 - 4, v.x1 + 4);
        pos[i * 3 + 1] = wrap(s[1] * 40 + oy * s[3], -v.y1 - 3, -v.y0 + 3);
        pos[i * 3 + 2] = -12 + s[2] * 15;
      }
      g.attributes.position.needsUpdate = true;
    };
    return pts;
  }

  // ---------------- Rooftop ----------------
  /** Lit and unlit windows, 8 × 8 to a tile. Cell (0, 0) stays dark, for roofs. */
  function windowTex() {
    return canvasTex(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
      const r = rng(5), lit = ['#ffd36b', '#ffb95e', '#fff0b8', '#8fd0ff'];
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const on = r() < 0.4 && !(x === 0 && y === 7);
        ctx.globalAlpha = on ? 0.45 + r() * 0.55 : 0.07;
        ctx.fillStyle = on ? lit[Math.floor(r() * lit.length)] : '#8f86c9';
        ctx.fillRect(x * 32 + 9, y * 32 + 8, 14, 17);
      }
    }, true);
  }

  function rooftop(s) {
    const set = [], city = [], r = rng(97), group = new THREE.Group();
    const facade = lam({ emissive: 0xffffff, emissiveMap: windowTex(), emissiveIntensity: 0.38 });
    /** A tower block whose window texture keeps the same scale on every face. */
    const tower = (x0, x1, y0, y1, z0, z1, color) => {
      const g = box(x0, x1, y0, y1, z0, z1), uv = g.attributes.uv, cell = 1.5 * 8;
      const dims = [[z1 - z0, y1 - y0], [z1 - z0, y1 - y0], null, null, [x1 - x0, y1 - y0], [x1 - x0, y1 - y0]];
      const ou = Math.floor(r() * 8) / 8, ov = Math.floor(r() * 8) / 8;
      for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
        const i = f * 4 + k, d = dims[f];
        if (d) uv.setXY(i, uv.getX(i) * Math.round(d[0] / 1.5) * 1.5 / cell + ou, uv.getY(i) * d[1] / cell + ov);
        else uv.setXY(i, 0.01, 0.01);
      }
      return tint(g, color);
    };
    s.solids.forEach((b) => {
      const y = -b.y0;
      city.push(tower(b.x0 + 0.18, b.x1 - 0.18, y - 40, y - 0.45, BACK + 0.2, FRONT - 0.2, 0x4a4466));
      set.push(tint(box(b.x0, b.x1, y - 0.45, y, BACK, FRONT), (px, py) => py > y - 0.1 ? 0x8c84b5 : 0x6f6896));
      // Roof panels, then clutter along the back edge — low and dull, so it
      // never reads as something to stand on.
      for (let x = b.x0 + 2; x < b.x1 - 0.5; x += 2) set.push(tint(box(x - 0.03, x + 0.03, y, y + 0.012, BACK + 0.2, FRONT - 0.05), 0x6b648f));
      set.push(tint(box(b.x0, b.x1, y, y + 0.012, -1.62, -1.56), 0x6b648f));
      for (let x = b.x0 + 0.2; x <= b.x1; x += 1.96) set.push(tint(box(x - 0.05, x + 0.05, y, y + 0.8, -4.7, -4.6), 0x3a3456));
      set.push(tint(box(b.x0, b.x1, y + 0.74, y + 0.84, -4.72, -4.58), 0x3a3456));
      [[-8.6, 1.7, 0.95], [6.4, 2.2, 0.8]].forEach((q) => {
        set.push(tint(box(q[0], q[0] + q[1], y, y + q[2], -4.3, -3.1), 0x5b5680));
        set.push(tint(box(q[0] + 0.15, q[0] + q[1] - 0.15, y + 0.15, y + q[2] - 0.15, -3.1, -3.06), 0x35304f));
      });
      set.push(tint(post(0.22, 0.22, 1.1, -2.2, y, -3.9), 0x4c4770), tint(post(0.22, 0.22, 0.8, -1.6, y, -3.9), 0x4c4770));
    });
    s.platforms.forEach((p) => set.push(...planks(p, 0xd9c896, 0xa99a6d, 0x8f7f5a, 0x5e5340)));
    // The city: three rows of towers falling away into the haze.
    [[-15, 5.4, 4], [-30, 6.6, 9], [-52, 8.5, 15]].forEach((row, k) => {
      for (let i = -8 - k * 3; i <= 8 + k * 3; i++) {
        const w = 3 + r() * 2.4 + k, x = i * row[1] + r() * 1.5, top = -6 + r() * row[2] + k * 2.5;
        city.push(tower(x - w / 2, x + w / 2, -60, top, row[0] - 4 - k * 2, row[0], [0x231e40, 0x2c254c, 0x382e58][k]));
        if (r() < 0.3) {
          const mast = box(x - 0.06, x + 0.06, top, top + 2 + r() * 2, row[0] - 2.1, row[0] - 2);
          mast.attributes.uv.array.fill(0.01);
          city.push(tint(mast, 0x2b2548));
        }
      }
    });
    group.add(mesh(set), mesh(city, facade));
    return {
      group, fog: 0x4a3260, far: 90,
      lights: { sky: 0xeeeaff, ground: 0x77604f, hemi: 1.9, key: 0xfff1dc, keyI: 2.3, rim: 0x9b86ff, rimI: 1.6 },
      sky: sky([[0, '#141230'], [0.5, '#35265a'], [0.82, '#7a4672'], [1, '#a35f73']], (ctx, w, h) => {
        const q = rng(23);
        for (let i = 0; i < 130; i++) {
          ctx.fillStyle = 'rgba(255,255,255,' + (0.25 + q() * 0.6).toFixed(2) + ')';
          const z = 0.8 + q() * 1.4; ctx.fillRect(q() * w, q() * h * 0.55, z, z);
        }
        const m = ctx.createRadialGradient(790, 105, 34, 790, 105, 130);
        m.addColorStop(0, 'rgba(255,240,205,0.45)'); m.addColorStop(1, 'rgba(255,240,205,0)');
        ctx.fillStyle = m; ctx.fillRect(640, 0, 300, 260);
        ctx.fillStyle = '#fff3d6'; ctx.beginPath(); ctx.arc(790, 105, 36, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(214,190,150,0.45)';
        [[780, 95, 8], [803, 112, 6], [786, 122, 4]].forEach((c) => { ctx.beginPath(); ctx.arc(c[0], c[1], c[2], 0, Math.PI * 2); ctx.fill(); });
      }),
    };
  }

  // ---------------- Pirate Ship ----------------
  function ship(s) {
    const group = new THREE.Group(), d = s.deck, oy = d.thick / 2, back = -3.6;
    const deck = new THREE.Group(), hull = [], still = [];
    // Hull: strakes following the physics hull's sloped ends, then the deck.
    const N = 9, top = oy, low = -(oy + 4);
    for (let i = 0; i < N; i++) {
      const a = i / N, b = (i + 1) / N - 0.012, L = (k) => d.x0 - 0.6 + 2.6 * k, R = (k) => d.x1 + 0.6 - 2.6 * k, Y = (k) => top - 0.32 + (low - top + 0.32) * k;
      hull.push(tint(slab([[L(a), Y(a)], [L(b), Y(b)], [R(b), Y(b)], [R(a), Y(a)]], back + a * 0.9, FRONT - 0.15 - a * 0.9), i === 0 ? 0xc8963e : i === 1 ? 0x3d2212 : i % 2 ? 0x6b3f20 : 0x5c3419));
    }
    hull.push(tint(box(d.x0, d.x1, top - 0.34, top, back, FRONT), (x, y) => y > top - 0.1 ? 0xb8814c : 0x8a5830));
    for (let z = back + 0.6; z < FRONT - 0.2; z += 0.62) hull.push(tint(box(d.x0, d.x1, top, top + 0.012, z - 0.02, z + 0.02), 0x8d5f35));
    for (let x = d.x0 + 2.6; x < d.x1; x += 5.2) hull.push(tint(box(x - 0.02, x + 0.02, top, top + 0.012, back, FRONT), 0x8d5f35));
    for (let x = d.x0 + 1.6; x < d.x1 - 1; x += 3.4) { // gun ports
      hull.push(tint(box(x, x + 0.8, -oy - 0.75, -oy - 0.05, 0.4, 0.86), 0x2a170b));
      hull.push(tint(new THREE.CylinderGeometry(0.17, 0.2, 0.7, 10).rotateX(Math.PI / 2).translate(x + 0.4, -oy - 0.4, 1.0), 0x3a3d44));
    }
    // Back rail, barrels and lanterns, kept low and dull.
    for (let x = d.x0 + 0.2; x <= d.x1; x += 1.28) hull.push(tint(post(0.07, 0.05, 0.8, x, top, back + 0.12, 6), 0x5a371c));
    hull.push(tint(box(d.x0, d.x1, top + 0.78, top + 0.92, back, back + 0.26), 0x6a4122));
    [[-11.4, 1], [-10.5, 0.82], [11.3, 0.95]].forEach((q) => {
      hull.push(tint(lathe([[0.3, 0], [0.4, 0.45], [0.31, 0.9], [0, 0.9]], 12).scale(q[1], q[1], q[1]).translate(q[0], top, back + 0.8), 0x6e4322));
      hull.push(tint(new THREE.CylinderGeometry(0.385, 0.385, 0.07, 12).scale(q[1], 1, q[1]).translate(q[0], top + 0.28 * q[1], back + 0.8), 0x33363c));
    });
    s.deckPlatforms.forEach((p) => {
      hull.push(...planks(p, 0xd09a5c, 0xa06e3a, 0x8b5a2b, 0x5a371c).map((g) => g.translate(0, oy, 0)));
      [p.x0 + 0.5, p.x1 - 0.5].forEach((x) => hull.push(tint(post(0.13, 0.11, -p.y - 0.36, x, top, -1.2, 8), 0x6a4122)));
    });
    // Bowsprit and stern lantern hang behind the fighting plane.
    hull.push(tint(rod([d.x1 - 0.5, top + 0.2, back + 0.9], [d.x1 + 4.6, top + 2.1, back + 0.9], 0.13), 0x5a371c));
    hull.push(tint(post(0.05, 0.05, 1.7, d.x0 + 0.3, top, back + 0.2, 6), 0x5a371c), tint(box(d.x0 + 0.12, d.x0 + 0.48, top + 1.7, top + 2.15, back, back + 0.36), 0xffd98a));
    deck.add(mesh(hull), glow('255,190,90', 3.2, d.x0 + 0.3, top + 1.95, back + 0.6));
    group.add(deck);

    // Mast, crow's nest, yard and sail stand still, like the nest you stand on.
    const nest = s.platforms[0], ny = -nest.y;
    still.push(tint(post(0.34, 0.24, ny + 3.4, 0, -0.3, -1.3, 12), 0x5a371c));
    still.push(tint(new THREE.CylinderGeometry(0.13, 0.13, 9.4, 8).rotateZ(Math.PI / 2).translate(0, ny - 1.15, -1.65), 0x4c2e16));
    still.push(...planks(nest, 0xd09a5c, 0xa06e3a, 0x8b5a2b, 0x5a371c));
    for (let x = nest.x0 + 0.1; x <= nest.x1; x += 0.7) still.push(tint(post(0.05, 0.05, 0.62, x, ny, -1.5, 6), 0x6a4122));
    still.push(tint(box(nest.x0, nest.x1, ny + 0.6, ny + 0.7, -1.58, -1.42), 0x6a4122));
    [-1, 1].forEach((k) => { for (let i = 0; i < 3; i++) still.push(tint(rod([k * (2.2 + i * 1.1), 0.4, -2.6], [k * 0.3, ny - 0.3, -1.5], 0.025), 0x3f2a17)); });
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.95, 10, 1).translate(0.85, 0, 0), new THREE.MeshLambertMaterial({ color: 0x1d1a22, side: THREE.DoubleSide }));
    flag.position.set(0, ny + 2.5, -1.3);
    const sailTex = canvasTex(512, 320, (ctx, w, h) => {
      for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? '#7a2f35' : '#5f242b'; ctx.fillRect(i * w / 8, 0, w / 8 + 1, h); }
      ctx.fillStyle = 'rgba(225,205,180,0.55)';
      ctx.beginPath(); ctx.arc(w / 2, 128, 52, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(w / 2 - 28, 160, 56, 38);
      ctx.strokeStyle = 'rgba(225,205,180,0.55)'; ctx.lineWidth = 15; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(w / 2 - 88, 205); ctx.lineTo(w / 2 + 88, 262); ctx.moveTo(w / 2 + 88, 205); ctx.lineTo(w / 2 - 88, 262); ctx.stroke();
      ctx.fillStyle = '#4c1b22';
      [[-21, 125, 14], [21, 125, 14]].forEach((q) => { ctx.beginPath(); ctx.arc(w / 2 + q[0], q[1], q[2], 0, Math.PI * 2); ctx.fill(); });
      for (let i = -1; i <= 1; i++) ctx.fillRect(w / 2 + i * 15 - 2, 172, 4, 26);
    });
    const sail = new THREE.PlaneGeometry(8.8, 4.7, 16, 8), sp = sail.attributes.position, flat = Float32Array.from(sp.array);
    const sailMesh = new THREE.Mesh(sail, new THREE.MeshLambertMaterial({ map: sailTex, side: THREE.DoubleSide }));
    sailMesh.position.set(0, ny - 3.55, -2.5);
    group.add(mesh(still), flag, sailMesh);

    const sea = liquid({ base: 0x1f5f86, light: 0xffc9a0, dark: 0x17405f, fog: 0xf0906a, amp: 0.35, freq: 0.6, speed: 1.6, cell: 0.62 });
    sea.position.y = -3.3;
    // A low sun, a scatter of islands and another sail on the horizon.
    const sun = new THREE.Mesh(new THREE.CircleGeometry(6, 40), new THREE.MeshBasicMaterial({ color: 0xffd48c, fog: false }));
    sun.position.set(19, 5.5, -78);
    const far = [];
    [[-34, 11, 5], [-24, 7, 3], [44, 14, 7], [58, 9, 4]].forEach((q) => far.push(tint(new THREE.ConeGeometry(q[1], q[2] * 2, 7).translate(q[0], -3, -66), 0x7d3f5c)));
    far.push(tint(slab([[-6, -2.6], [-7, -0.6], [3, -0.6], [2, -2.6]], -61, -60), 0x5a2f4a), tint(slab([[-4.6, 0], [-1.6, 0], [-1.6, 6]], -60.6, -60.4), 0x8a4a5c), tint(slab([[-1.2, 0], [2.2, 0], [-1.2, 5]], -60.6, -60.4), 0x8a4a5c));
    group.add(sea, sun, glow('200,110,60', 34, 19, 5.5, -79), mesh(far));

    return {
      group, fog: 0xf0906a, far: 78,
      lights: { sky: 0xffdcc0, ground: 0x7a5668, hemi: 1.9, key: 0xffd9a0, keyI: 2.4, rim: 0xff9a6a, rimI: 1.7 },
      sky: sky([[0, '#4b3a78'], [0.35, '#a8567c'], [0.62, '#f08a63'], [0.85, '#ffc07a'], [1, '#ffd79a']], (ctx) => {
        const q = rng(41);
        for (let i = 0; i < 9; i++) {
          const x = q() * 1024, y = 60 + q() * 200, w = 90 + q() * 150;
          ctx.fillStyle = 'rgba(255,205,170,0.28)';
          for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.ellipse(x + (k - 2) * w * 0.2, y + Math.abs(k - 2) * 4, w * 0.2, 13 - Math.abs(k - 2) * 3, 0, 0, Math.PI * 2); ctx.fill(); }
        }
      }),
      update(w, t, env) {
        const b = w.deck.body.getPosition();
        deck.position.set(b.x, -b.y, 0); deck.rotation.z = -w.deck.body.getAngle();
        sea.userData.tick(t, env.fog);
        for (let i = 0; i < sp.count; i++) {
          const x = flat[i * 3], y = flat[i * 3 + 1], u = 1 - Math.pow(x / 4.4, 2), v = 1 - Math.pow(y / 2.35, 2);
          sp.setXYZ(i, x * (1 - 0.06 * (1 - (y + 2.35) / 4.7)), y, u * v * (0.75 + 0.18 * Math.sin(t * 1.1 + y * 0.6)));
        }
        sp.needsUpdate = true; sail.computeVertexNormals();
        const f = flag.geometry.attributes.position;
        for (let i = 0; i < f.count; i++) f.setZ(i, Math.sin(f.getX(i) * 4 - t * 6) * 0.16 * f.getX(i));
        f.needsUpdate = true;
      },
    };
  }

  // ---------------- Crumble Bridge ----------------
  function crumble(s) {
    const group = new THREE.Group(), set = [], far = [], r = rng(31);
    const stone = (x, y, n) => y > -0.04 ? (n > 0.5 ? 0xd9ae78 : 0xcfa26c) : [0x9c6238, 0x8a5430, 0xa86c40, 0x7c4a2a][Math.floor((n * 2 + Math.abs(y) * 0.45) % 4)];
    s.solids.forEach((b, k) => {
      set.push(crag(b.x0, b.x1, -46, -b.y0, BACK, FRONT, 0.7, stone));
      // Broken temple columns at the back of each cliff.
      const out = k ? 1 : -1, cx = (b.x0 + b.x1) / 2;
      [[cx + out * 0.9, 2.4], [cx - out * 0.7, 1.3]].forEach((q) => {
        set.push(tint(box(q[0] - 0.42, q[0] + 0.42, 0, 0.22, -4.4, -3.56), 0x9a6d45));
        set.push(tint(post(0.32, 0.28, q[1], q[0], 0.2, -3.98, 9), 0xa8794f));
      });
      set.push(tint(box(cx + out * 0.9 - 0.45, cx + out * 0.9 + 0.45, 2.55, 2.8, -4.42, -3.54), 0x9a6d45));
      set.push(tint(post(0.13, 0.1, 1.15, k ? b.x0 + 0.25 : b.x1 - 0.25, 0, -2.4, 8), 0x5e3a20));
    });
    // Sagging ropes along the back of the bridge.
    const t = s.tiles;
    [1.05, 0.6].forEach((h) => {
      for (let i = 0; i < 16; i++) {
        const X = (k) => t.x0 - 0.25 + (t.x1 - t.x0 + 0.5) * k / 16, Y = (k) => h - 0.42 * Math.sin(Math.PI * k / 16);
        set.push(tint(rod([X(i), Y(i), -2.4], [X(i + 1), Y(i + 1), -2.4], 0.035), 0x6b4526));
      }
    });
    s.platforms.forEach((p) => {
      const y = -p.y;
      set.push(tint(box(p.x0, p.x1, y - 0.16, y, -1.6, 0.6), 0xe2bd88));
      set.push(tint(slab([[p.x0 + 0.05, y - 0.16], [p.x0 + 0.5, y - 0.62], [p.x1 - 0.5, y - 0.62], [p.x1 - 0.05, y - 0.16]], -1.55, 0.55), 0x9c6a42));
      for (let x = p.x0 + 1; x < p.x1; x += 1) set.push(tint(box(x - 0.02, x + 0.02, y, y + 0.012, -1.58, 0.58), 0xb58c5a));
      [p.x0 + 0.35, p.x1 - 0.35].forEach((x) => set.push(tint(rod([x, y, -1.4], [x * 0.9, y + 22, -1.4], 0.045), 0x5e3a20)));
    });
    group.add(mesh(set));

    // One block per tile, so each can shake, crack and drop on its own.
    const tw = (t.x1 - t.x0) / t.n, th = t.y1 - t.y0, rock = lam();
    const blockGeo = merge([
      tint(box(-tw / 2 + 0.03, tw / 2 - 0.03, th / 2 - 0.2, th / 2, -2.2, FRONT), 0xe0b981),
      tint(box(-tw / 2 + 0.07, tw / 2 - 0.07, -th / 2, th / 2 - 0.2, -2.15, FRONT - 0.06), 0xa9794c),
      tint(box(-tw / 2 + 0.03, tw / 2 - 0.03, -th / 2 + 0.12, -th / 2 + 0.24, -2.18, FRONT - 0.02), 0x8d623b),
    ]);
    const bar = (x0, y0, x1, y1) => tint(rod([x0, y0, FRONT + 0.005], [x1, y1, FRONT + 0.005], 0.03), 0x2e180c);
    const flat = (x0, z0, x1, z1) => tint(rod([x0, th / 2 + 0.002, z0], [x1, th / 2 + 0.002, z1], 0.025), 0x4a2a15);
    const crackGeo = merge([
      bar(-0.3 * tw, th / 2, -0.05 * tw, 0), bar(-0.05 * tw, 0, -0.2 * tw, -th / 2), bar(-0.05 * tw, 0, 0.3 * tw, th * 0.1),
      flat(-0.3 * tw, FRONT, 0.1 * tw, 0.2), flat(0.1 * tw, 0.2, -0.15 * tw, -1), flat(0.1 * tw, 0.2, 0.4 * tw, -0.6), flat(-0.15 * tw, -1, 0.05 * tw, -2.1),
    ]);
    const blocks = [];
    for (let i = 0; i < t.n; i++) {
      const g = new THREE.Group(), crack = new THREE.Mesh(crackGeo, rock);
      g.add(new THREE.Mesh(blockGeo, rock), crack);
      g.userData.crack = crack;
      if (i % 2) crack.scale.x = -1;
      group.add(g); blocks.push(g);
    }

    // Mesas falling away down the canyon, and the river far below.
    [[-20, 12, 0x9a4f2c], [-38, 15, 0xb8663a], [-62, 20, 0xcf8550]].forEach((row, k) => {
      for (let i = -4 - k; i <= 4 + k; i++) {
        const w = 5 + r() * 5 + k * 2, x = i * row[1] + r() * 5 + (k === 0 ? (i < 0 ? -7 : 7) : 0), h = -7 + r() * 8 + k * 3;
        // Layered rock: each band steps in or out a little, with its own shade.
        const g = new THREE.CylinderGeometry(w * 0.42, w * 0.62, 60, 9, 30), q = g.attributes.position;
        for (let j = 0; j < q.count; j++) {
          const f = 0.88 + 0.2 * hash(Math.floor(q.getY(j) / 4), i, k) + 0.1 * hash(Math.round(Math.atan2(q.getZ(j), q.getX(j)) * 4), i, 3);
          q.setX(j, q.getX(j) * f); q.setZ(j, q.getZ(j) * f);
        }
        const m = g.toNonIndexed().translate(x, h - 30, row[0] - 4), mp = m.attributes.position;
        m.computeVertexNormals();
        far.push(tint(m, (px, py, pz, v) => {
          const t0 = v - v % 3, my = (mp.getY(t0) + mp.getY(t0 + 1) + mp.getY(t0 + 2)) / 3;
          return new THREE.Color(row[2]).multiplyScalar(0.82 + 0.26 * hash(Math.floor((my - h) / 2), i, k));
        }));
      }
    });
    const river = tint(box(-90, 90, -30.2, -30, -80, 10), 0x5aa7a0);
    group.add(mesh(far), mesh([river]));
    const dust = specks(60, 0xffe3b0, 0.12, 0.5);
    group.add(dust);
    return {
      group, fog: 0xe9a468, far: 88,
      lights: { sky: 0xfff0d8, ground: 0x9a6040, hemi: 1.9, key: 0xffe0a8, keyI: 2.4, rim: 0xffb070, rimI: 1.4 },
      sky: sky([[0, '#d9743c'], [0.4, '#eb9a55'], [0.8, '#f6c886'], [1, '#fbdcaa']], (ctx) => {
        const g = ctx.createRadialGradient(240, 150, 20, 240, 150, 190);
        g.addColorStop(0, 'rgba(255,246,214,0.95)'); g.addColorStop(0.22, 'rgba(255,240,200,0.6)'); g.addColorStop(1, 'rgba(255,230,180,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 480, 400);
      }),
      update(w, time, env) {
        w.tiles.forEach((q, i) => {
          const b = blocks[i], drop = q.state === 'fallen' ? q.fallY : 0, shake = q.state === 'shake' ? Math.sin(time * 70 + q.x0) * 0.06 : 0;
          b.visible = drop < 34;
          b.position.set((q.x0 + q.x1) / 2 + shake, -(q.y0 + q.y1) / 2 - drop, 0);
          b.rotation.set(drop * 0.02, 0, -drop * 0.03 * (i % 2 ? 1 : -1));
          b.userData.crack.visible = q.state !== 'solid' || q.load > 0.4;
        });
        dust.userData.tick(env.view, env.dt, 0.8, 0.12, time);
      },
    };
  }

  // ---------------- Windy Peak ----------------
  function peak(s) {
    const group = new THREE.Group(), set = [], far = [], r = rng(53);
    const pine = (x, z, h, dim, y) => {
      set.push(tint(post(0.09 * h, 0.07 * h, 0.3 * h, x, y || 0, z, 6), 0x4d3a30, dim));
      for (let i = 0; i < 3; i++) {
        const c = new THREE.ConeGeometry((0.44 - i * 0.1) * h, 0.44 * h, 8).translate(x, (y || 0) + (0.42 + i * 0.25) * h, z), top = (y || 0) + (0.42 + i * 0.25 + 0.04) * h;
        set.push(tint(c, (px, py) => py > top ? 0xd6e3f0 : 0x2f5a5a, dim));
      }
    };
    s.solids.forEach((b) => {
      const y = -b.y0;
      set.push(crag(b.x0, b.x1, y - 44, y - 0.4, BACK, FRONT - 0.1, 0.9, (x, py, n) => n > 0.86 ? 0xdbe6f2 : [0x5f6f86, 0x6c7d95, 0x54647a][Math.floor((n * 3 + Math.abs(py) * 0.3) % 3)]));
      // Snow cap with a drooping front lip.
      const lip = [[b.x0, y], [b.x1, y]];
      for (let x = b.x1; x > b.x0 + 0.01; x -= 0.5) lip.push([x, y - 0.42 - 0.3 * hash(Math.round(x * 2), 1, 4)]);
      lip.push([b.x0, y - 0.5]);
      set.push(tint(slab(lip.reverse(), BACK, FRONT), (x, py) => py > y - 0.05 ? 0xe4edf7 : 0xb9cbe0));
      [[-9.6, -4, 1.7], [-7.6, -4.3, 1.2], [8.4, -4.1, 1.8], [9.9, -3.7, 1.15], [4.4, -4.4, 1.0]].forEach((q) => pine(q[0], q[1], q[2], 0.92, y));
      [[-2.4, -4, 0.7], [1.2, -4.2, 0.5]].forEach((q) => set.push(tint(ball(q[2], q[0], y, q[1]).scale(1, 1, 1), (x, py) => py > y + q[2] * 0.45 ? 0xe4edf7 : 0x66768d)));
      // Windsock pole.
      set.push(tint(post(0.06, 0.05, 2.6, -11 + 0.7, y, -4.3, 7), 0x5b4636));
    });
    s.platforms.forEach((p) => {
      const y = -p.y;
      set.push(...planks(p, 0xe9f1f9, 0xd3dfec, 0x8a6a4c, 0x5f4732));
      for (let x = p.x0 + 0.3; x < p.x1 - 0.1; x += 0.42) set.push(tint(new THREE.ConeGeometry(0.05, 0.16 + 0.26 * hash(Math.round(x * 9), 2, 2), 6).rotateX(Math.PI).translate(x, y - 0.46, 0.45), 0xc9e4f7));
    });
    group.add(mesh(set));
    // Ranges of snow-capped mountains.
    [[-24, 12, 1, 0x5d7ea2], [-44, 15, 6, 0x7496b9], [-72, 19, 13, 0x92b1d0]].forEach((row, k) => {
      for (let i = -5 - k; i <= 5 + k; i++) {
        const h = row[2] + (r() - 0.5) * 9, x = i * row[1] + r() * 5, w = h * 0.85 + 5, y0 = -26 + k * 4;
        const g = new THREE.ConeGeometry(w, h + 22, 7, 8), p = g.attributes.position;
        for (let j = 0; j < p.count; j++) if (p.getY(j) < (h + 22) / 2 - 0.1) { const n = hash(Math.round(p.getX(j) * 4) + i, Math.round(p.getY(j) * 4), Math.round(p.getZ(j) * 4)); p.setX(j, p.getX(j) * (0.82 + n * 0.36)); p.setZ(j, p.getZ(j) * (0.82 + n * 0.36)); }
        const f = g.toNonIndexed().translate(x, y0 + (h + 22) / 2, row[0] - w * 0.4); f.computeVertexNormals();
        const cap = y0 + (h + 22) * 0.87;
        far.push(tint(f, (px, py) => py > cap + Math.sin(px * 1.9) * 0.8 ? 0xd3e2f0 : row[3]));
      }
    });
    group.add(mesh(far, lam({ flatShading: true })));
    const sock = new THREE.Group(), rings = [];
    for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.2 - i * 0.025, 0.175 - i * 0.025, 0.34, 10).rotateZ(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: i % 2 ? 0xffffff : 0xf0603a })); sock.add(m); rings.push(m); }
    sock.position.set(-10.3, 2.5, -4.3); group.add(sock);
    const snow = specks(230, 0xffffff, 0.2, 0.9);
    group.add(snow);
    let blow = 0;
    return {
      group, fog: 0xc3dbf0, far: 100,
      lights: { sky: 0xffffff, ground: 0x90a6c4, hemi: 1.75, key: 0xfff6e2, keyI: 2.0, rim: 0xbfe0ff, rimI: 1.2 },
      sky: sky([[0, '#3f7fc4'], [0.5, '#79b0e2'], [1, '#d5e9f8']], (ctx) => {
        const q = rng(8);
        for (let i = 0; i < 8; i++) {
          const x = q() * 1024, y = 40 + q() * 190, w = 80 + q() * 120;
          ctx.fillStyle = 'rgba(255,255,255,0.5)';
          for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.ellipse(x + (k - 2) * w * 0.2, y - (2 - Math.abs(k - 2)) * 7, w * 0.17, 18 - Math.abs(k - 2) * 3, 0, 0, Math.PI * 2); ctx.fill(); }
        }
      }),
      update(w, t, env) {
        // The sock swings round while a gust is only a warning, so it tips you off.
        const wd = w.wind, aim = wd.state === 'warn' ? wd.dir * 0.45 : wd.accel / 15;
        blow += (aim - blow) * Math.min(1, env.dt * 5);
        const k = Math.abs(blow), dir = blow < 0 ? -1 : 1;
        let x = 0, y = 0;
        rings.forEach((m, i) => {
          const a = -(1 - k) * 1.25 - 0.1 + Math.sin(t * (5 + 9 * k) - i * 0.8) * (0.06 + 0.12 * k) - i * 0.05 * (1 - k);
          x += Math.cos(a) * 0.17; y += Math.sin(a) * 0.17;
          m.position.set(x * dir, y, 0); m.rotation.set(0, 0, a * dir); m.scale.x = dir;
          x += Math.cos(a) * 0.17; y += Math.sin(a) * 0.17;
        });
        snow.userData.tick(env.view, env.dt, wd.accel * 1.5, -2.4, t);
      },
    };
  }

  // ---------------- Spike Factory ----------------
  function gearGeo(R, n, color, hub) {
    const out = [tint(new THREE.CylinderGeometry(R, R, 0.5, 28).rotateX(Math.PI / 2), color), tint(new THREE.CylinderGeometry(R * 0.72, R * 0.72, 0.56, 28).rotateX(Math.PI / 2), hub), tint(new THREE.CylinderGeometry(R * 0.2, R * 0.2, 0.8, 12).rotateX(Math.PI / 2), color)];
    for (let i = 0; i < n; i++) out.push(tint(box(R - 0.12, R + 0.42, -R * 0.13, R * 0.13, -0.22, 0.22).rotateZ(i / n * Math.PI * 2), color));
    for (let i = 0; i < 5; i++) out.push(tint(box(0, R * 0.8, -0.13, 0.13, -0.32, 0.32).rotateZ(i / 5 * Math.PI * 2), color));
    return merge(out);
  }

  function factory(s) {
    const group = new THREE.Group(), set = [], wall = [], lamps = [], r = rng(67);
    s.solids.forEach((b) => {
      const y = -b.y0;
      set.push(tint(box(b.x0 + 0.1, b.x1 - 0.1, y - 40, y - 0.8, BACK + 0.2, FRONT - 0.15), 0x3b434d));
      set.push(tint(box(b.x0, b.x1, y - 0.42, y, BACK, FRONT), (x, py) => py > y - 0.05 ? 0x8f9dac : 0x5d6874));
      set.push(tint(box(b.x0 + 0.04, b.x1 - 0.04, y - 0.82, y - 0.42, BACK, FRONT - 0.05), 0x20242a));
      for (let x = b.x0 + 0.1; x < b.x1 - 0.7; x += 0.9) set.push(tint(slab([[x, y - 0.8], [x + 0.42, y - 0.8], [x + 0.78, y - 0.44], [x + 0.36, y - 0.44]], FRONT - 0.05, FRONT - 0.02), 0xffcf3f));
      for (let x = b.x0 + 2; x < b.x1 - 0.5; x += 2) set.push(tint(box(x - 0.03, x + 0.03, y, y + 0.012, BACK, FRONT - 0.03), 0x6a7683));
      set.push(tint(box(b.x0, b.x1, y, y + 0.012, -1.7, -1.64), 0x6a7683));
      for (let x = b.x0 + 0.25; x < b.x1; x += 1) set.push(tint(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 6).translate(x, y + 0.01, FRONT - 0.2), 0x5d6874));
      for (let k = 0; k < 6; k++) set.push(tint(box(b.x0 + 1 + k * 3.9, b.x0 + 1.3 + k * 3.9, y - 40, y - 0.9, FRONT - 0.2, FRONT - 0.02), 0x2c333b));
      // Crates along the back.
      [[-10.8, 0.9], [-9.7, 0.65], [9.6, 0.95], [3.4, 0.6]].forEach((q) => { set.push(tint(box(q[0], q[0] + q[1], y, y + q[1], -4.6, -4.6 + q[1]), 0x57503f)); set.push(tint(box(q[0] - 0.02, q[0] + q[1] + 0.02, y + q[1] * 0.42, y + q[1] * 0.58, -4.62, -4.58 + q[1] + 0.02), 0x3f3a2e)); });
    });
    s.platforms.forEach((p) => {
      const y = -p.y;
      set.push(tint(box(p.x0, p.x1, y - 0.1, y, -1.6, 0.6), 0x9fadbc), tint(box(p.x0, p.x1, y - 0.36, y - 0.1, 0.44, 0.6), 0xffcf3f), tint(box(p.x0, p.x1, y - 0.36, y - 0.1, -1.6, -1.44), 0x5b6672));
      for (let x = p.x0 + 0.3; x < p.x1; x += 0.3) set.push(tint(box(x - 0.03, x + 0.03, y, y + 0.012, -1.56, 0.4), 0x66727f));
      for (let x = p.x0 + 0.2; x < p.x1 - 0.2; x += 0.55) set.push(tint(slab([[x, y - 0.35], [x + 0.2, y - 0.35], [x + 0.36, y - 0.11], [x + 0.16, y - 0.11]], 0.6, 0.615), 0x23272d));
      [p.x0 + 0.25, p.x1 - 0.25].forEach((x) => { for (let k = 0; k < 34; k++) set.push(tint(box(x - (k % 2 ? 0.02 : 0.055), x + (k % 2 ? 0.02 : 0.055), y + k * 0.4, y + k * 0.4 + 0.42, -1.2 - (k % 2 ? 0.055 : 0.02), -1.2 + (k % 2 ? 0.055 : 0.02)), 0x3f4852)); });
    });
    group.add(mesh(set));
    // Back wall: panels, furnace windows, pipes.
    wall.push(tint(box(-60, 60, -45, 32, -15, -14), 0x262c34));
    for (let x = -56; x < 60; x += 7) wall.push(tint(box(x, x + 0.7, -45, 32, -14, -13.4), 0x1e232a));
    for (let y = -8; y < 24; y += 8) wall.push(tint(box(-60, 60, y, y + 0.35, -14, -13.6), 0x1e232a));
    [[1.4, 9.2, 0x3a4450], [0.9, 10.8, 0x46423a], [0.6, -3.2, 0x3a4450]].forEach((q) => wall.push(tint(new THREE.CylinderGeometry(q[0] * 0.5, q[0] * 0.5, 120, 12).rotateZ(Math.PI / 2).translate(0, q[1], -12.6), q[2])));
    [-22, -6, 14, 27].forEach((x) => wall.push(tint(post(0.4, 0.4, 60, x, -40, -12.4, 10), 0x343d47)));
    group.add(mesh(wall));
    for (let i = -4; i <= 4; i++) if (i % 2) lamps.push(tint(box(i * 7 - 2, i * 7 + 2.4, 1.2, 4.6, -13.95, -13.85), (x, y) => y > 3 ? 0xff9a3a : 0xffcf6a));
    const furnace = new THREE.Mesh(merge(lamps), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
    group.add(furnace);
    for (let i = -4; i <= 4; i++) if (i % 2) group.add(glow('255,140,50', 11, i * 7 + 0.2, 3, -13));
    const iron = lam(), gears = [[-15, 7.5, 3.4, 14, 1], [-9.4, 5.5, 2, 9, -1.55], [12, 8.5, 4.2, 17, -0.8], [18.6, 5.2, 2.2, 10, 1.45], [2.2, 12.6, 2.6, 12, 1.1]].map((q) => {
      const m = new THREE.Mesh(gearGeo(q[2], q[3], r() < 0.5 ? 0x4a5460 : 0x5a4d3c, 0x333b45), iron);
      m.position.set(q[0], q[1], -11.6); m.userData.v = q[4]; group.add(m); return m;
    });

    // The spiked roller, carried by an arm from a rail overhead.
    const c = s.roller, L = 5.4, drum = [tint(new THREE.CylinderGeometry(c.r * 0.82, c.r * 0.82, L, 24).rotateX(Math.PI / 2), 0x6a7380)];
    [-1, 1].forEach((k) => drum.push(tint(new THREE.CylinderGeometry(c.r * 0.55, c.r * 0.55, 0.12, 20).rotateX(Math.PI / 2).translate(0, 0, k * (L / 2 + 0.03)), 0xffcf3f), tint(new THREE.CylinderGeometry(c.r * 0.2, c.r * 0.2, 0.2, 12).rotateX(Math.PI / 2).translate(0, 0, k * (L / 2 + 0.07)), 0x2b3037)));
    for (let row = 0; row < 7; row++) for (let i = 0; i < 10; i++) {
      const a = (i + (row % 2) * 0.5) / 10 * Math.PI * 2;
      drum.push(tint(new THREE.ConeGeometry(0.15, c.r * 0.5, 8).translate(0, c.r * 1.02, 0).rotateZ(a).translate(0, 0, -L / 2 + 0.42 + row * (L - 0.84) / 6), (x, y) => Math.hypot(x, y) > c.r * 1.15 ? 0xffffff : 0xc5ccd6));
    }
    const roller = new THREE.Group(), spin = new THREE.Mesh(merge(drum), lam());
    spin.position.z = FRONT - L / 2 - 0.1;
    roller.add(spin, mesh([tint(box(-0.16, 0.16, 0, 24, BACK + 0.25, BACK + 0.55), 0x4a5460), tint(ball(0.34, 0, 0, BACK + 0.35), 0xffcf3f)]));
    group.add(roller);
    return {
      group, fog: 0x1b2027, far: 120,
      lights: { sky: 0xdfe9f5, ground: 0x8a6748, hemi: 1.8, key: 0xfff0d6, keyI: 2.3, rim: 0xff9a4a, rimI: 2 },
      sky: sky([[0, '#14181d'], [1, '#262c34']]),
      update(w, t) {
        gears.forEach((g) => { g.rotation.z = t * 0.35 * g.userData.v; });
        furnace.material.color.setScalar(0.72 + 0.1 * Math.sin(t * 3.1) + 0.05 * Math.sin(t * 7.7));
        const q = w.roller;
        roller.visible = q.state === 'roll';
        roller.position.set(q.x, -c.y, 0);
        spin.rotation.z = -q.x / c.r;
      },
    };
  }

  // ---------------- Volcano ----------------
  function volcano(s) {
    const group = new THREE.Group(), set = [], far = [], veins = [], r = rng(19);
    const basalt = (y1) => (x, y, n) => y > y1 - 0.04 ? (n > 0.5 ? 0x9a7b72 : 0x907168) : [0x3d2d2e, 0x33262a, 0x483433, 0x2b2024][Math.floor((n * 4 + Math.abs(y) * 0.3) % 4)];
    s.solids.forEach((b) => {
      const y = -b.y0;
      set.push(crag(b.x0, b.x1, -40, y, BACK, FRONT, 0.75, basalt(y)));
      // Glowing cracks down the front face.
      for (let x = b.x0 + 0.9; x < b.x1 - 0.6; x += 1.7) {
        let px = x, py = y - 0.7;
        for (let k = 0; k < 5; k++) { const nx = px + (r() - 0.5) * 0.7, ny = py - 0.35 - r() * 0.35; veins.push(tint(rod([px, py, FRONT - 0.2], [nx, ny, FRONT - 0.2], 0.05), k > 2 ? 0xffb23f : 0xff6a1a)); px = nx; py = ny; }
      }
    });
    [[-13.2, 1.5], [-11.9, 0.9], [12.6, 1.7], [11.4, 0.8]].forEach((q) => set.push(tint(new THREE.ConeGeometry(0.42, q[1], 6).translate(q[0], q[1] / 2, -4), 0x3a2a2c)));
    s.platforms.forEach((p) => {
      const y = -p.y;
      set.push(tint(box(p.x0, p.x1, y - 0.16, y, -1.6, 0.6), 0xc29a8a));
      set.push(tint(slab([[p.x0 + 0.04, y - 0.16], [p.x0 + 0.7, y - 0.7], [-0.2, y - 1.05], [p.x1 - 0.6, y - 0.66], [p.x1 - 0.04, y - 0.16]], -1.5, 0.5), 0x4b3634));
      veins.push(tint(rod([p.x0 + 0.8, y - 0.3, 0.5], [-0.4, y - 0.75, 0.5], 0.035), 0xff7a2a), tint(rod([-0.4, y - 0.75, 0.5], [p.x1 - 0.9, y - 0.35, 0.5], 0.035), 0xffa23a));
    });
    group.add(mesh(set));
    const hot = new THREE.Mesh(merge(veins), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
    group.add(hot);
    // The mountain itself, with lava running down it, and lesser peaks around.
    const cone = (x, z, R, h, seg, color) => {
      const g = new THREE.CylinderGeometry(R * 0.22, R, h, seg, 7), p = g.attributes.position;
      for (let j = 0; j < p.count; j++) { const n = hash(Math.round(p.getX(j) * 3), Math.round(p.getY(j) * 3), Math.round(p.getZ(j) * 3)); if (p.getY(j) < h / 2 - 0.1) { p.setX(j, p.getX(j) * (0.86 + n * 0.28)); p.setZ(j, p.getZ(j) * (0.86 + n * 0.28)); } }
      const f = g.toNonIndexed().translate(x, h / 2 - 8, z); f.computeVertexNormals(); far.push(tint(f, color));
    };
    cone(-3, -62, 30, 32, 14, 0x4e2320);
    [[-36, -48, 13, 15], [30, -50, 15, 19], [47, -58, 14, 16], [-52, -60, 14, 21], [17, -36, 6, 9], [-20, -34, 6, 8]].forEach((q) => cone(q[0], q[1], q[2], q[3], 9, 0x3b1a1a));
    group.add(mesh(far, lam({ flatShading: true })));
    const flow = [];
    [[-3.4, 0], [1.2, 0.8]].forEach((q) => {
      let x = q[0], y = 24, z = -54.8;
      for (let k = 0; k < 9; k++) { const nx = x + (r() - 0.4 + q[1] * 0.3) * 2.4, ny = y - 3; flow.push(tint(rod([x, y, z], [nx, ny, z + 2.45], 0.5 - k * 0.02), k < 3 ? 0xffb545 : 0xff6a1f)); x = nx; y = ny; z += 2.45; }
    });
    const flowMesh = new THREE.Mesh(merge(flow), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
    const crater = glow('255,120,40', 30, -3, 25, -60);
    group.add(flowMesh, crater);
    const lava = liquid({ base: 0xff6a1a, light: 0xffd45a, dark: 0xa32a0c, fog: 0x4a160c, amp: 0.18, freq: 0.9, speed: 2, cell: 0.8 });
    group.add(lava);
    const embers = specks(90, 0xffa040, 0.17, 0.9);
    embers.material.blending = THREE.AdditiveBlending;
    group.add(embers);
    return {
      group, fog: 0x4a160c, far: 92,
      lights: { sky: 0xffd9c4, ground: 0xe0602a, hemi: 1.7, key: 0xffe2c8, keyI: 2.1, rim: 0xff6a2a, rimI: 2.6 },
      sky: sky([[0, '#170607'], [0.45, '#3b100c'], [0.8, '#7a2611'], [1, '#a83a16']], (ctx) => {
        const q = rng(77);
        for (let i = 0; i < 12; i++) {
          const x = q() * 1024, y = q() * 190, w = 120 + q() * 190;
          ctx.fillStyle = 'rgba(16,6,8,0.4)';
          for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.ellipse(x + (k - 2) * w * 0.2, y + q() * 14, w * 0.18, 26 - Math.abs(k - 2) * 4, 0, 0, Math.PI * 2); ctx.fill(); }
        }
      }),
      update(w, t, env) {
        lava.position.y = -w.lavaY;
        lava.userData.tick(t, env.fog);
        const p = 0.85 + 0.15 * Math.sin(t * 2.2);
        hot.material.color.setScalar(p); flowMesh.material.color.setScalar(p);
        crater.material.opacity = 0.75 + 0.2 * Math.sin(t * 1.7);
        embers.userData.tick(env.view, env.dt, 0.6, 2.6, t);
      },
    };
  }

  global.RagdollRumbleStages3D = {
    BUILD: { rooftop, ship, crumble, peak, factory, volcano },
    kit: { tint, merge, lathe, taper, ball, box, canvasTex, rng },
  };
})(window);
