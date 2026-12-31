/* Game Hub — glossy little 3D models (needs kit3d.js).
 *
 * MODELS has one object per game. scripts/make-icons.js renders them to the pictures in
 * /shared/icons/, and the 3D lobbies and stages use the same shapes and materials live.
 */
(function (global) {
  'use strict';
  const K = global.Kit3D, { THREE, tint, merge, lathe, rod } = K, TAU = Math.PI * 2;
  const V = (x, y, z) => new THREE.Vector3(x, y, z || 0);
  const orb = (r, x, y, z, sx, sy, sz) => new THREE.SphereGeometry(r, 44, 30).scale(sx || 1, sy || 1, sz || 1).translate(x || 0, y || 0, z || 0);
  /** A box with every edge rounded. */
  function rbox(w, h, d, r, n) {
    const g = new THREE.BoxGeometry(w, h, d, n || 14, n || 14, n || 14), p = g.attributes.position, nn = g.attributes.normal, v = new THREE.Vector3(), c = new THREE.Vector3(), a = V(w / 2 - r, h / 2 - r, d / 2 - r), b = a.clone().negate();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); c.copy(v).clamp(b, a); v.sub(c).normalize(); nn.setXYZ(i, v.x, v.y, v.z); c.addScaledVector(v, r); p.setXYZ(i, c.x, c.y, c.z); }
    return g;
  }
  /** Extra points along a lathe profile, so painted bands come out crisp. */
  const dense = (pts, n) => pts.flatMap((p, i) => i ? Array.from({ length: n }, (_, k) => { const q = pts[i - 1], u = (k + 1) / n; return [q[0] + (p[0] - q[0]) * u, q[1] + (p[1] - q[1]) * u]; }) : [p]);
  const tube = (pts, r, n) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), n || 60, r, 20);
  function heart(k) { const s = new THREE.Shape(); s.moveTo(0, -0.95 * k); s.bezierCurveTo(-0.35 * k, -0.55 * k, -k, -0.2 * k, -k, 0.35 * k); s.bezierCurveTo(-k, 0.8 * k, -0.62 * k, 0.95 * k, -0.45 * k, 0.95 * k); s.bezierCurveTo(-0.2 * k, 0.95 * k, -0.05 * k, 0.8 * k, 0, 0.6 * k); s.bezierCurveTo(0.05 * k, 0.8 * k, 0.2 * k, 0.95 * k, 0.45 * k, 0.95 * k); s.bezierCurveTo(0.62 * k, 0.95 * k, k, 0.8 * k, k, 0.35 * k); s.bezierCurveTo(k, -0.2 * k, 0.35 * k, -0.55 * k, 0, -0.95 * k); return s; }
  const puffy = (s, d, b) => new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: b, bevelThickness: b * 1.4, bevelSegments: 14, curveSegments: 30 }).translate(0, 0, -d / 2);

  // ---- Studio reflections, one per renderer ----
  const envs = new Map();
  function studio(gl) {
    if (envs.has(gl)) return envs.get(gl);
    const s = new THREE.Scene(), panel = (w, h, x, y, z, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), new THREE.MeshBasicMaterial({ color: 0x55585f, side: THREE.BackSide })));
    panel(9, 6, -5, 9, 5, 0xffffff, 7); panel(4, 9, 10, 2, 3, 0xdfe8ff, 3); panel(12, 3, 0, 3, -11, 0xffe6c8, 3); panel(14, 14, 0, -10, 0, 0x3a3340, 1);
    const p = new THREE.PMREMGenerator(gl), t = p.fromScene(s, 0.03).texture; p.dispose(); t.userData = { shared: true }; envs.set(gl, t); return t;
  }
  const gloss = (env, o) => new THREE.MeshPhysicalMaterial(Object.assign({ vertexColors: true, roughness: 0.32, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.18, envMap: env, envMapIntensity: 0.75 }, o));
  const metal = (env, o) => gloss(env, Object.assign({ metalness: 1, roughness: 0.24, clearcoat: 0.3, envMapIntensity: 1.25 }, o));

  /** Lettering laid just above a face. */
  function text(str, size, color, font) {
    const t = K.canvasTex(512, 512, (ctx) => { ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = font || '900 340px Inter, "Arial Black", Arial, sans-serif'; ctx.fillText(str, 256, 270); });
    t.anisotropy = 8;
    return new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  }
  const eyes = (x, y, z, r, o) => [-1, 1].flatMap((k) => [tint(orb(r, k * x, y, z, 0.9, 1.15, 0.6), 0x1b1518), tint(orb(r * 0.34, k * x - r * 0.25, y + r * 0.42, z + r * 0.5), 0xffffff)]);

  /** The color of a volleyball at a point on its surface. */
  const panels = (x, y, z) => { const a = Math.abs(x), c = Math.abs(y), d = Math.abs(z), m = Math.max(a, c, d), t = m === a ? y : m === c ? z : x, q = Math.abs(t) / m; return Math.abs(q - 0.33) < 0.045 || Math.abs(a - c) < 0.012 && m !== d || Math.abs(c - d) < 0.012 && m !== a || Math.abs(a - d) < 0.012 && m !== c ? 0xd9a21c : m === a ? 0xffd23f : m === c ? 0xffffff : 0x4f8dff; };
  const volleyball = () => tint(new THREE.SphereGeometry(0.5, 120, 90), panels);

  /** A cow's head about 1.6 wide, looking along +z. Its patches take the player's color. */
  const fine = (r, x, y, z, sx, sy, sz) => new THREE.SphereGeometry(r, 110, 80).scale(sx || 1, sy || 1, sz || 1).translate(x || 0, y || 0, z || 0);   // smooth edges for painted patches
  function cowHead(patch, coat) {
    const hide = coat || 0xfffaf2, pink = coat ? 0xffd3e2 : 0xffb3c6;
    return [
      tint(fine(0.8, 0, 0, 0, 1, 1.04, 0.92), (x, y) => Math.hypot((x - 0.42) * 0.95, (y - 0.3) * 0.8) < 0.42 || Math.hypot(x + 0.55, y - 0.62) < 0.2 ? patch : hide),
      tint(orb(0.5, 0, -0.4, 0.52, 1.18, 0.78, 0.78), pink), ...[-1, 1].map((k) => tint(orb(0.075, k * 0.22, -0.32, 0.9, 0.8, 1.2, 0.5), coat ? 0xc2527e : 0xb8617c)),
      ...[-1, 1].flatMap((k) => [tint(orb(0.3, 0, 0, 0, 1.35, 0.62, 0.45).rotateZ(-k * 0.28).translate(k * 0.98, 0.26, -0.05), k > 0 ? patch : hide), tint(new THREE.ConeGeometry(0.13, 0.42, 20).rotateZ(-k * 0.42).translate(k * 0.42, 0.94, -0.05), 0xf0dcb4)]),
      ...eyes(0.34, 0.12, 0.7, 0.13),
    ];
  }
  const PIPS = { 1: [[0, 0]], 2: [[-1, 1], [1, -1]], 3: [[-1, 1], [0, 0], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]] };
  function die(s, col, pip) {
    const dots = [[5, (g) => g], [3, (g) => g.rotateY(Math.PI / 2)], [1, (g) => g.rotateX(-Math.PI / 2)]].flatMap(([n, turn]) => PIPS[n].map((p) => tint(turn(orb(n === 1 ? 0.16 : 0.105, p[0] * 0.27, p[1] * 0.27, 0.5, 1, 1, 0.12)), n === 1 ? 0xd4213d : pip)));
    return merge([tint(rbox(1, 1, 1, 0.17), col)].concat(dots)).scale(s, s, s);
  }
  function cardFace(rank, suit, red) { return K.canvasTex(300, 420, (ctx) => { ctx.fillStyle = '#fffdf8'; ctx.fillRect(0, 0, 300, 420); ctx.fillStyle = red ? '#d81e3a' : '#20242e'; ctx.textAlign = 'center'; ctx.font = '900 210px Inter, Arial Black, Arial'; ctx.fillText(rank, 150, 235); ctx.font = '130px serif'; ctx.fillText(suit + '\uFE0E', 150, 372); }); }

  /** Each builder gets add(geometry, material kind, options) and the group itself. */
  const MODELS = {
    hub(add) { add(merge([tint(rbox(2.3, 1.15, 0.5, 0.24), 0x3b82f6), ...[-1, 1].map((k) => tint(rbox(0.72, 1.25, 0.56, 0.27).rotateZ(k * 0.32).translate(k * 0.92, -0.36, 0), 0x3b82f6)), tint(rbox(0.56, 0.18, 0.16, 0.05).translate(-0.62, 0.12, 0.27), 0xffffff), tint(rbox(0.18, 0.56, 0.16, 0.05).translate(-0.62, 0.12, 0.27), 0xffffff), tint(orb(0.13, 0.62, 0.33, 0.27, 1, 1, 0.6), 0xffd23f), tint(orb(0.13, 0.62, -0.09, 0.27, 1, 1, 0.6), 0x34d399), tint(orb(0.13, 0.41, 0.12, 0.27, 1, 1, 0.6), 0xff5a7a), tint(orb(0.13, 0.83, 0.12, 0.27, 1, 1, 0.6), 0xffffff)])); },
    empire(add) {
      const spikes = [], gems = [];
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; spikes.push(tint(new THREE.ConeGeometry(0.4, 0.95, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.24).translate(0, 0.34, 0.98).rotateY(a), 0xffc23a), tint(orb(0.13, 0, 0.88, 0.98).rotateY(a), 0xffc23a)); gems.push(tint(orb(0.13, 0, -0.3, 1.05, 1, 1.2, 0.6).rotateY(a), i % 2 ? 0x2f7bff : 0xe0193f)); }
      add(merge([tint(lathe([[0.9, -0.52], [1.08, -0.52], [1.1, -0.4], [1.02, -0.34], [1.02, -0.24], [1.1, -0.18], [1.06, -0.06], [0.9, -0.06], [0.9, -0.52]], 72), 0xffc23a), ...spikes]), 'metal'); add(merge(gems)); add(tint(orb(0.9, 0, -0.32, 0, 1, 0.75, 1), 0x9c1230), 'gloss', { roughness: 0.9, clearcoat: 0 });
      return { x: 0.32 };
    },
    trivia(add) { add(merge([tint(tube([[-0.55, 0.5, 0], [-0.42, 0.95, 0], [0.02, 1.15, 0], [0.5, 0.95, 0], [0.56, 0.48, 0], [0.24, 0.12, 0], [0.02, -0.14, 0], [0, -0.42, 0]], 0.23), 0xffc700), tint(orb(0.238, -0.55, 0.5), 0xffc700), tint(orb(0.238, 0, -0.42), 0xffc700), tint(orb(0.27, 0, -1.02), 0xffc700)])); },
    twentyfour(add, g) { add(tint(rbox(2, 2, 0.75, 0.3), 0xff8a1f)); const t = text('24', 1.75, '#fff', '900 300px Inter, Arial Black, Arial'); t.position.z = 0.385; g.add(t); return { y: -0.42 }; },
    herdmind(add) { add(merge(cowHead(0x3a2a24))); return { y: -0.3, x: 0.08 }; },
    camo(add) {
      const skin = (x, y) => Math.sin(x * 9 + y * 2) > 0.45 ? 0xc6f04a : 0x3fbf5b, spiral = []; for (let i = 0; i <= 26; i++) { const k = i / 26, a = 1.35 + k * TAU * 1.35, r = 0.52 * (1 - k * 0.78); spiral.push([-1.05 + Math.cos(a) * r - 0.05, -0.42 + Math.sin(a) * r, 0]); }
      add(merge([tint(orb(0.72, 0, 0, 0, 1.25, 0.78, 0.66), skin), tint(orb(0.46, 0.95, 0.22, 0, 1.2, 0.86, 0.85), 0x3fbf5b), tint(new THREE.ConeGeometry(0.34, 0.62, 28).scale(1, 1, 0.5).rotateZ(0.5).translate(0.6, 0.68, 0), 0x2f9e4c), tint(tube(spiral, 0.15, 90), skin),
        ...[-1, 1].flatMap((k) => [tint(rod([0.42, -0.25, k * 0.3], [0.58, -0.82, k * 0.26], 0.11, 14), 0x2f9e4c), tint(rod([-0.4, -0.25, k * 0.3], [-0.3, -0.82, k * 0.26], 0.11, 14), 0x2f9e4c)]), tint(orb(0.27, 1.0, 0.42, 0.28), 0xe6ff8a), tint(orb(0.12, 1.05, 0.44, 0.5), 0x1b1518), tint(orb(0.04, 1.02, 0.5, 0.6), 0xffffff), tint(tube([[0.95, 0.02, 0.4], [1.2, -0.02, 0.33], [1.42, 0.08, 0.16]], 0.025), 0x1f6b35), tint(rod([-1.7, -0.95, 0], [1.6, -0.9, 0], 0.15, 18), 0x9a6238)]));
      return { y: -0.25, x: 0.1 };
    },
    catclash(add) {
      const lines = [0.35, 0.02, -0.31, -0.64].map((y, i) => tint(rbox(i === 3 ? 0.7 : 1.1, 0.09, 0.04, 0.018).translate(i === 3 ? -0.2 : 0, y, 0.13), 0x9db4d8));
      add(merge([tint(rbox(1.65, 2.05, 0.2, 0.09), 0xffffff), tint(rbox(1.65, 0.42, 0.23, 0.09).translate(0, 0.82, 0), 0xf0532d), ...lines]));
      add(merge([tint(new THREE.CylinderGeometry(0.17, 0.17, 1.35, 6), 0xffc531), tint(new THREE.CylinderGeometry(0.17, 0.045, 0.32, 24).translate(0, -0.83, 0), 0xf3d3a0), tint(new THREE.ConeGeometry(0.05, 0.12, 16).rotateX(Math.PI).translate(0, -1.03, 0), 0x2a2a33), tint(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 24).translate(0, 0.72, 0), 0xc9ced8), tint(orb(0.17, 0, 0.84, 0, 1, 0.8, 1), 0xff7f9c)]).rotateZ(-0.62).translate(0.62, -0.25, 0.45));
      return { y: -0.3 };
    },
    noggle(add, g) {
      add(tint(rbox(1.7, 1.7, 1.7, 0.26), 0xfff4dc), 'gloss', { clearcoat: 0.4 });
      [['N', 0, 0], ['G', Math.PI / 2, 0], ['O', 0, -Math.PI / 2]].forEach(([c, ry, rx]) => { const t = text(c, 1.35, '#1e5f4f'), h = new THREE.Group(); t.position.z = 0.86; h.rotation.set(rx, ry, 0); h.add(t); g.add(h); });
      return { y: -0.62, x: 0.48 };
    },
    stackingroyale(add) { const c = { p: 0xa855f7, o: 0xff9a2e, t: 0x22c7e8 }; add(merge([[0, 0, 'p'], [1, 0, 'p'], [2, 0, 'p'], [1, 1, 'p'], [0, 1, 'o'], [0, 2, 'o'], [1, 2, 'o'], [2, 1, 't'], [2, 2, 't']].map((q) => tint(rbox(0.72, 0.72, 0.72, 0.12, 10).translate((q[0] - 1) * 0.74, (q[1] - 1) * 0.74, 0), c[q[2]])))); return { y: -0.5, x: 0.28 }; },
    hearts(add) { add(tint(puffy(heart(0.92), 0.22, 0.26), 0xff2f55)); return { y: -0.35 }; },
    spades(add) { add(merge([tint(puffy(heart(0.85), 0.2, 0.24).rotateZ(Math.PI).translate(0, 0.18, 0), 0xdfe6ff), tint(lathe([[0, -1.3], [0.52, -1.3], [0.5, -1.2], [0.2, -0.85], [0.13, -0.2], [0, -0.2]], 40).scale(1, 1, 0.65), 0xdfe6ff)])); return { y: -0.35 }; },
    bigtwo(add, g) {
      [[-0.42, 0.24, -0.12, '\u2666', true], [0.4, -0.16, 0.12, '\u2660', false]].forEach(([x, r, z, s, red]) => { const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.z = r; const m = add(tint(rbox(1.32, 1.86, 0.09, 0.04), 0xffffff)); g.remove(m); const f = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.7), new THREE.MeshBasicMaterial({ map: cardFace('2', s, red), polygonOffset: true, polygonOffsetFactor: -2 })); f.position.z = 0.047; c.add(m, f); g.add(c); });
      return { y: -0.3 };
    },
    holdempoker(add) {
      const chip = (col) => tint(lathe([[0, 0], [0.6, 0], [0.86, 0], [0.92, 0.04], [0.92, 0.19], [0.86, 0.23], [0.66, 0.23], [0.655, 0.23], [0.52, 0.23], [0.515, 0.23], [0, 0.23]], 200), (x, y, z) => { const r = Math.hypot(x, z), a = (Math.atan2(z, x) / TAU * 8 + 8) % 1; return r > 0.657 && a < 0.42 ? 0xffffff : r < 0.518 ? 0xfaf3e2 : col; });
      const cols = [0xd8213d, 0x1f7a4d, 0x2456c9, 0xd8213d];
      add(merge(cols.map((c, i) => chip(c).rotateY(i * 0.5).translate((i % 2) * 0.05 - 0.25, -0.95 + i * 0.245, -0.2)).concat([chip(0xe8a91f).translate(0, -0.11, 0).rotateX(Math.PI / 2 - 0.28).translate(0.42, -0.02, 0.86)])));
      return { x: 0.42, y: -0.3 };
    },
    liarsdice(add) {
      const cup = add(merge([tint(lathe(dense([[0, -0.75], [0.62, -0.75], [0.68, -0.66], [0.8, 0.62], [0.88, 0.68], [0.88, 0.8], [0.78, 0.8], [0.6, -0.5], [0, -0.5]], 24), 60), (x, y) => y > 0.6 || (y > -0.45 && y < -0.32) ? 0xf0b34a : 0x9a4a24)])); cup.position.set(-0.3, 0.35, -0.5); cup.rotation.z = 0.38;
      const a = add(die(0.86, 0xfff8ea, 0x2a1d18)), b = add(die(0.74, 0xd4213d, 0xffffff)); a.position.set(0.62, -0.55, 0.45); a.rotation.y = -0.35; b.position.set(-0.42, -0.62, 0.75); b.rotation.y = 0.5;
      return { x: 0.36, y: -0.2 };
    },
    shootball(add) {
      const p = (1 + Math.sqrt(5)) / 2, five = [], six = []; [-1, 1].forEach((a) => [-p, p].forEach((b) => five.push(V(0, a, b), V(a, b, 0), V(b, 0, a)))); five.forEach((v) => v.normalize());
      for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) if (five[i].dot(five[j]) > 0.4 && five[j].dot(five[k]) > 0.4 && five[i].dot(five[k]) > 0.4) six.push(five[i].clone().add(five[j]).add(five[k]).normalize());
      const v = V(0, 0, 0);
      add(tint(new THREE.SphereGeometry(1, 260, 180), (x, y, z) => { v.set(x, y, z); let a = 9, b = 9, dark = false; five.forEach((n) => { const d = v.dot(n); if (d > 0) { const t = 0.9393 / d; if (t < a) { b = a; a = t; dark = true; } else if (t < b) b = t; } }); six.forEach((n) => { const d = v.dot(n); if (d > 0) { const t = 0.9149 / d; if (t < a) { b = a; a = t; dark = false; } else if (t < b) b = t; } }); return b - a < 0.012 ? 0x6b7078 : dark ? 0x1d1f27 : 0xffffff; }));
      return { y: 0.35, x: 0.5 };
    },
    rankfive(add, g) {
      add(merge([-1, 1].map((k) => tint(rbox(0.5, 1.3, 0.1, 0.04).rotateZ(k * 0.42).translate(k * 0.36, 0.95, -0.1), (x) => Math.abs(x - k * 0.36) < 0.12 ? 0xffffff : k < 0 ? 0xe0193f : 0x2456c9))));
      add(tint(lathe([[0, -0.1], [0.82, -0.1], [0.92, -0.05], [0.92, 0.06], [0.84, 0.13], [0.74, 0.07], [0, 0.07]], 90).rotateX(Math.PI / 2).translate(0, -0.35, 0.05), 0xffc531), 'metal', { metalness: 0.35, roughness: 0.3 });
      const t = text('5', 1.35, '#7a4a00'); t.position.set(0, -0.36, 0.135); g.add(t); return { y: -0.3 };
    },
    chompman(add) {
      const dome = Array.from({ length: 16 }, (_, i) => [Math.sin(i / 15 * Math.PI / 2) * 0.88, 0.12 + Math.cos(i / 15 * Math.PI / 2) * 0.88]), w = lathe(dome.concat(dense([[0.88, 0.12], [0.92, -0.9]], 14).slice(1), [[0.84, -0.96], [0, -0.7]]).reverse(), 140), p = w.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < -0.45) p.setY(i, y + Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 8) * 0.12 * Math.min(1, (-0.45 - y) * 2.2)); } w.computeVertexNormals();
      add(merge([tint(w, 0xff8fc4), ...[-1, 1].flatMap((k) => [tint(orb(0.25, k * 0.32, 0.26, 0.72, 0.9, 1.15, 0.6), 0xffffff), tint(orb(0.13, k * 0.32 + 0.06, 0.24, 0.87, 0.9, 1.1, 0.5), 0x24307a), tint(orb(0.13, k * 0.56, -0.12, 0.74, 1.1, 0.7, 0.4), 0xff5c9e)]), tint(orb(0.1, 0.02, -0.1, 0.88, 1.3, 0.8, 0.5), 0x9c1f5a)]));
      return { y: -0.25, x: 0.08 };
    },
    bombbrawl(add) {
      add(merge([tint(orb(0.92, 0, -0.18, 0), 0x2b2840), tint(new THREE.CylinderGeometry(0.29, 0.33, 0.3, 36).translate(0, 0.78, 0).rotateZ(-0.45), 0x6a6785), tint(tube([[0.4, 0.8, 0], [0.55, 1.08, 0], [0.85, 1.12, 0], [1.02, 0.95, 0]], 0.06), 0xd9b27a)]));
      const f = []; for (let i = 0; i < 9; i++) f.push(tint(new THREE.ConeGeometry(0.085, 0.42, 10).translate(0, 0.24, 0).rotateZ(i / 9 * TAU), i % 2 ? 0xff7a1f : 0xffd23f)); f.push(tint(orb(0.17), 0xfff3b0));
      const s = add(merge(f), 'flat'); s.position.set(1.05, 0.95, 0.08); return { y: -0.2 };
    },
    nockey(add) {
      add(merge([tint(rbox(0.36, 2.35, 0.28, 0.11).translate(0, 0.4, 0), (x, y) => y > 1.0 || y < -0.35 ? 0x2a2f3c : 0xffb52e), tint(rbox(1.25, 0.52, 0.26, 0.11).rotateZ(0.12).translate(0.46, -0.8, 0), 0x2a2f3c), tint(rbox(0.5, 0.54, 0.29, 0.1).rotateZ(0.12).translate(0.62, -0.78, 0), 0xffffff)]).rotateZ(0.42).translate(0.1, 0.12, -0.1));
      add(tint(lathe([[0, -0.27], [0.76, -0.27], [0.84, -0.19], [0.84, 0.19], [0.76, 0.27], [0.56, 0.27], [0.555, 0.27], [0, 0.27]], 90), (x, y, z) => Math.hypot(x, z) < 0.558 && y > 0.1 ? 0x3fb6ff : 0x2a2f3c)).position.set(-0.62, -0.82, 0.7); return { x: 0.4, y: -0.12 };
    },
    nong(add) {
      add(merge([tint(new THREE.CylinderGeometry(0.92, 0.92, 0.1, 80).rotateX(Math.PI / 2).translate(0, 0.3, 0.06), 0xf02b4f), tint(new THREE.CylinderGeometry(0.93, 0.93, 0.08, 80).rotateX(Math.PI / 2).translate(0, 0.3, -0.03), 0xdba66a), tint(rbox(0.36, 0.95, 0.24, 0.1).translate(0, -0.95, 0.01), 0xc98a4b)]).rotateZ(-0.6)); add(tint(orb(0.34, 0.72, -0.72, 0.5), 0xffffff)); return { y: -0.3 };
    },
    blobball(add) {
      const b = orb(0.95, 0, 0, 0, 1.15, 0.95, 1), p = b.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < -0.42) p.setY(i, -0.42 - (p.getY(i) + 0.42) * -0.12); b.computeVertexNormals();
      add(merge([tint(b.translate(-0.15, -0.35, 0), 0x22c7b8), ...[-1, 1].flatMap((k) => [tint(orb(0.2, k * 0.3 - 0.1, -0.05, 0.82, 0.95, 1.15, 0.6), 0xffffff), tint(orb(0.1, k * 0.3 - 0.05, -0.02, 0.94), 0x1b1518)]), tint(tube([[-0.28, -0.36, 0.9], [-0.1, -0.44, 0.94], [0.08, -0.36, 0.9]], 0.03), 0x0d5c55)]));
      const ball = add(volleyball()); ball.position.set(0.72, 0.82, 0.1); ball.rotation.set(0.4, 0.5, 0.2); return { y: -0.2 };
    },
    ragdollrumble(add) {
      add(merge([tint(orb(0.8, 0, 0.28, 0, 1.02, 1, 0.86), 0xf0263f), tint(orb(0.6, 0.12, 0.52, 0.32, 1.1, 0.82, 0.8), 0xf0263f), tint(orb(0.32, -0.62, 0.1, 0.4, 0.95, 1.6, 1).rotateZ(-0.1), 0xf0263f), tint(new THREE.CylinderGeometry(0.56, 0.62, 0.62, 48).scale(1, 1, 0.85).translate(0.02, -0.72, 0), 0xffffff), tint(new THREE.TorusGeometry(0.6, 0.09, 16, 60).rotateX(Math.PI / 2).scale(1, 1, 0.85).translate(0.02, -1.03, 0), 0xf0263f), tint(new THREE.TorusGeometry(0.56, 0.06, 16, 60).rotateX(Math.PI / 2).scale(1, 1, 0.85).translate(0.02, -0.42, 0), 0xb5122a)]).rotateZ(-0.28)); return { y: -0.35, x: 0.12 };
    },
    balloonkart(add) {
      const skin = (x, y, z, k, tilt) => K.lathe([[0, -0.6], [0.09, -0.57], [0.04, -0.49], ...new THREE.CatmullRomCurve3([[0.15, -0.41], [0.3, -0.24], [0.41, -0.02], [0.45, 0.17], [0.41, 0.36], [0.27, 0.51], [0.11, 0.575], [0, 0.585]].map((p) => V(p[0], p[1], 0))).getPoints(40).map((p) => [Math.max(0, p.x), p.y])], 80).scale(k, k, k).rotateZ(tilt).translate(x, y, z);
      const line = (x, y, z) => tint(tube([[x, y, z], [x * 0.7, y - 0.45, z], [0, -1.12, 0]], 0.022, 30), 0xf4eaff);
      add(merge([tint(skin(-0.52, 0.12, -0.12, 1.12, 0.3), 0x18c8ff), tint(skin(0.56, 0.18, -0.16, 1.12, -0.3), 0xffbf24), tint(skin(0, 0.52, 0.2, 1.4, 0), 0xff2f86)]), 'gloss', { roughness: 0.18, clearcoat: 1 });
      add(merge([line(-0.33, -0.44, -0.12), line(0.37, -0.38, -0.16), line(0, -0.27, 0.2)]));
      const s = new THREE.Shape([[0.13, 0.42], [-0.24, -0.04], [-0.03, -0.04], [-0.13, -0.42], [0.25, 0.1], [0.04, 0.1], [0.2, 0.42]].map(([x, y]) => new THREE.Vector2(x, y)));
      add(tint(new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.03, bevelSegments: 5 }).translate(0, 0.76, 0.77), 0xffffff));
      return { x: 0.05, y: -0.25 };
    },
  };

  /** Build a game's object, centred and about 2 across. */
  function build(id, env) {
    const g = new THREE.Group(), spin = new THREE.Group(), mats = { gloss: (o) => gloss(env, o), metal: (o) => metal(env, o), flat: (o) => K.flat(o) };
    const add = (geo, kind, o) => { const m = new THREE.Mesh(geo, mats[kind || 'gloss'](o)); m.castShadow = true; g.add(m); return m; };
    const pose = (MODELS[id] || MODELS.hub)(add, g) || {};
    g.rotation.set(pose.x === undefined ? 0.14 : pose.x, pose.y === undefined ? -0.4 : pose.y, 0);
    const b = new THREE.Box3().setFromObject(g, true), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    g.position.sub(c); spin.add(g); spin.scale.setScalar(2 / Math.max(s.x, s.y, s.z * 0.8));
    return spin;
  }

  /** A game's icon as a square transparent picture (data URL), filling the frame edge to edge. */
  function picture(id, size, type) {
    const gl = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(24, 1, 0.1, 50), sun = new THREE.DirectionalLight(0xffffff, 2.1), rim = new THREE.DirectionalLight(0xbcd0ff, 1.1);
    gl.setSize(size, size); cam.position.set(0, 0, 5.6); cam.updateMatrixWorld(); sun.position.set(-3, 5, 4); rim.position.set(4, 2, -3); scene.add(sun, rim, new THREE.HemisphereLight(0xffffff, 0x8a7f95, 1.15));
    const m = build(id, studio(gl)), v = new THREE.Vector3(); scene.add(m);
    for (let n = 0; n < 4; n++) {
      m.updateMatrixWorld(true); let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      m.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i += 3) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).project(cam); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); } });
      const half = 5.6 * Math.tan(12 * Math.PI / 180); m.position.x -= (x0 + x1) / 2 * half; m.position.y -= (y0 + y1) / 2 * half; m.scale.multiplyScalar(1.92 / Math.max(x1 - x0, y1 - y0));
    }
    gl.render(scene, cam); const url = gl.domElement.toDataURL(type || 'image/png', 0.92); gl.dispose(); gl.forceContextLoss(); return url;
  }
  global.Models3D = { ids: Object.keys(MODELS), picture, build, studio, gloss, metal, rbox, orb, fine, tube, text, cowHead, panels };
})(window);
