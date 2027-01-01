/* Balloon Kart — everything that moves: karts, balloons, weapons and item boxes. Karts face +z. */
(function () {
  'use strict';
  const K = window.Kit3D, { THREE, tint, merge, rod, lathe } = K, { rbox } = window.Models3D;
  const orb = (r, x, y, z, sx = 1, sy = 1, sz = 1) => new THREE.SphereGeometry(r, 24, 16).scale(sx, sy, sz).translate(x, y, z);
  const block = (w, h, d, r, x, y, z) => rbox(w, h, d, r, 4).translate(x, y, z);
  const ring = (r, t, seg = 40) => new THREE.TorusGeometry(r, t, 8, seg);
  const both = (fn) => [-1, 1].flatMap(fn);

  const COLORS = { disc: 0x25e0ff, bomb: 0xff5a1f, spikes: 0xffd21f };
  const NAMES = { disc: 'Volt Disc', bomb: 'Blast Orb', spikes: 'Spike Armor' };

  const paint = (o) => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12, ...o });
  const matte = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.25, ...o });
  /** Brighter than white, so the bloom picks it up. */
  const neon = (power = 2.4, o) => new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(power, power, power), ...o });
  const mesh = (geo, mat, parent, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; parent.add(m); return m; };

  // ---------------- Balloons ----------------
  /** The balloon's outline: a tied-off neck under a smooth teardrop. */
  const outline = new THREE.CatmullRomCurve3([[0.13, -0.4], [0.27, -0.24], [0.375, -0.03], [0.41, 0.16], [0.37, 0.34], [0.24, 0.48], [0.1, 0.54], [0, 0.55]].map(([x, y]) => new THREE.Vector3(x, y, 0))).getPoints(26).map((p) => [Math.max(0, p.x), p.y]);
  const balloonShape = lathe([[0, -0.56], [0.075, -0.53], [0.035, -0.47], ...outline], 40);
  balloonShape.userData.shared = true;
  function balloon(color, length) {
    const pivot = new THREE.Group(), top = new THREE.Group();
    const skin = new THREE.MeshPhysicalMaterial({ color, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.06, emissive: color, emissiveIntensity: 0.35 });
    top.position.y = length + 0.5;
    mesh(balloonShape, skin, top);
    const shine = mesh(orb(0.09, -0.17, 0.27, -0.26, 1, 1.5, 0.5), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }), top, false);
    shine.renderOrder = 1;
    mesh(new THREE.CylinderGeometry(0.012, 0.012, length, 5).translate(0, length / 2, 0), new THREE.MeshBasicMaterial({ color: 0xe8e2ff }), pivot, false);
    pivot.add(top);
    pivot.userData = { top, sway: 0, pitch: 0, vs: 0, vp: 0 };
    return pivot;
  }
  /** Fan `n` balloons out behind the driver's head. */
  function bunch(color, n) {
    const g = new THREE.Group(); g.position.set(0, 1.12, -1.05); g.scale.setScalar(0.92);
    const list = [];
    for (let i = 0; i < n; i++) {
      const k = i - (n - 1) / 2, b = balloon(color, 1.05 + (Math.abs(k) < 0.6 ? 0.42 : Math.abs(k) < 1.6 ? 0.2 : 0));
      b.position.x = k * 0.1; b.userData.rest = -k * (n > 3 ? 0.42 : 0.5);
      b.rotation.set(-0.12, 0, b.userData.rest); g.add(b); list.push(b);
    }
    return { group: g, list };
  }

  // ---------------- Karts ----------------
  function wheel(color, wide) {
    const g = new THREE.Group(), spin = new THREE.Group(), r = 0.4;
    const tyre = lathe([[0.24, -wide / 2], [r - 0.06, -wide / 2], [r, -wide / 2 + 0.07], [r, wide / 2 - 0.07], [r - 0.06, wide / 2], [0.24, wide / 2]], 26).rotateZ(Math.PI / 2);
    const spokes = []; for (let i = 0; i < 5; i++) spokes.push(tint(new THREE.BoxGeometry(wide * 0.7, 0.42, 0.075).rotateX(i / 5 * Math.PI), 0x8d94b8));
    mesh(merge([tint(tyre, 0x14131d), ...spokes, tint(new THREE.CylinderGeometry(0.08, 0.08, wide * 0.92, 12).rotateZ(Math.PI / 2), 0xdfe4ff)]), matte(), spin);
    mesh(merge(both((s) => tint(ring(0.255, 0.022, 26).rotateY(Math.PI / 2).translate(s * wide * 0.47, 0, 0), color))), neon(2.2), spin, false);
    g.add(spin); g.userData.spin = spin;
    return g;
  }
  /** Bright steel spikes with red-hot tips and a dark outline. list: [base point, direction, length, width]. */
  function spikes(list, parent, line = 0.045) {
    const up = new THREE.Vector3(0, 1, 0), steel = [], hot = [], shade = new THREE.Color(), bright = new THREE.Color(0xf2f5ff);
    for (const [at, way, len, r] of list) {
      const q = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(...way).normalize()), put = (geo) => geo.applyQuaternion(q).translate(...at);
      const cone = tint(new THREE.ConeGeometry(r, len, 6, 5).translate(0, len / 2, 0), (_x, y) => shade.set(0x4a5390).lerp(bright, Math.min(1, y / len * 1.5)));
      steel.push(put(cone));
      hot.push(tint(put(new THREE.ConeGeometry(r * 0.27, len * 0.24, 6).translate(0, len * 0.9, 0)), 0xff5a10));
    }
    const body = merge(steel);
    mesh(body, paint({ metalness: 0.55, roughness: 0.2, emissive: 0xaebcff, emissiveIntensity: 0.12, flatShading: true }), parent); mesh(body, K.outline(line, 0x0b0620), parent, false); mesh(merge(hot), neon(2.2), parent, false);
  }
  /** Spikes on every side of a kart, clear of the driver and the balloon strings. */
  const ARMOR = [
    ...both((s) => [-0.42, 0.06, 0.5].map((z) => [[s * 0.92, 0.6, z], [s, 0.22, 0], 1.15, 0.22])),
    ...both((s) => [0.92, -0.92].map((z) => [[s * 1.1, 0.42, z], [s, 0, 0], 0.85, 0.2])),
    ...both((s) => [-0.12, 0.5].map((z) => [[s * 0.66, 0.74, z], [s * 0.75, 1, 0], 0.95, 0.19])),
    ...[-0.72, 0, 0.72].map((x) => [[x, 0.42, 1.5], [x * 0.35, 0.1, 1], x ? 1.1 : 1.35, 0.23]),
    ...both((s) => [[[s * 0.34, 0.72, 1.12], [s * 0.4, 1, 0.6], 0.85, 0.19], [[s * 0.74, 0.55, -1.4], [s * 0.45, 0.25, -1], 1.05, 0.22], [[s * 0.86, 1.4, -1.28], [s * 0.85, 1, -0.25], 0.95, 0.19]]),
  ];
  function kart(p, balloons = 3) {
    const g = new THREE.Group(), body = new THREE.Group(), base = new THREE.Color(p.color);
    const col = base.getHex(), deep = base.clone().multiplyScalar(0.42).getHex(), pale = base.clone().lerp(new THREE.Color(0xffffff), 0.55).getHex();
    g.add(body);
    mesh(merge([
      tint(block(1.02, 0.34, 1.9, 0.15, 0, 0.56, 0.1), col),
      tint(orb(0.52, 0, 0.56, 1.02, 1, 0.46, 1.25), col),
      tint(block(0.24, 0.04, 1.05, 0.02, 0, 0.79, 0.86).rotateX(0.02), 0xffffff),
      ...both((s) => [
        tint(orb(0.33, s * 0.74, 0.54, -0.06, 0.95, 0.72, 2.05), col),
        tint(block(0.07, 0.36, 0.5, 0.03, s * 0.92, 1.24, -1.26), deep),
        tint(orb(0.2, s * 0.68, 0.72, 0.98, 1.1, 0.42, 1.7), deep),
      ]),
      tint(orb(0.44, 0, 0.84, -0.86, 1.05, 0.7, 1.1), deep),
      tint(block(1.84, 0.08, 0.42, 0.035, 0, 1.36, -1.28).rotateX(0.0), col),
      tint(block(1.78, 0.1, 0.38, 0.045, 0, 0.32, 1.5), col),
    ]), paint(), body);
    mesh(merge([
      tint(block(1.3, 0.12, 2.5, 0.05, 0, 0.35, 0.05), 0x191726),
      tint(block(0.66, 0.62, 0.2, 0.09, 0, 1, -0.58), 0x211e33),
      tint(block(0.62, 0.14, 0.62, 0.06, 0, 0.76, -0.26), 0x211e33),
      tint(block(1.36, 0.14, 0.16, 0.06, 0, 0.44, -1.42), 0x2c2944),
      ...both((s) => [
        tint(rod([s * 0.32, 0.86, -1], [s * 0.42, 1.34, -1.26], 0.035, 8), 0x3b3759),
        tint(new THREE.CylinderGeometry(0.1, 0.12, 0.5, 14).rotateX(Math.PI / 2 + 0.16).translate(s * 0.36, 0.72, -1.42), 0x9aa0c4),
        tint(rod([s * 0.3, 0.44, 0.92], [s * 0.86, 0.42, 0.92], 0.045, 8), 0x3b3759),
        tint(rod([s * 0.3, 0.44, -0.92], [s * 0.86, 0.42, -0.92], 0.055, 8), 0x3b3759),
      ]),
      tint(ring(0.2, 0.035, 20).rotateX(-0.9).translate(0, 1.02, 0.36), 0x100f18),
      tint(rod([0, 1, 0.38], [0, 0.72, 0.62], 0.03, 7), 0x3b3759),
    ]), matte(), body);
    mesh(merge([
      ...both((s) => [
        tint(block(0.05, 0.05, 1.5, 0.02, s * 1.03, 0.42, -0.06), col),
        tint(block(0.05, 0.3, 0.05, 0.02, s * 0.97, 1.24, -1.5), col),
      ]),
      tint(block(1.62, 0.045, 0.05, 0.02, 0, 1.37, -1.5), col),
      tint(block(1.5, 0.04, 0.05, 0.02, 0, 0.32, 1.7), col),
    ]), neon(2.6), body, false);
    mesh(merge(both((s) => tint(orb(0.1, s * 0.3, 0.6, 1.58, 1.3, 0.7, 0.6), 0xe9f3ff))), neon(3), body, false);
    const brake = mesh(merge(both((s) => tint(block(0.4, 0.09, 0.05, 0.02, s * 0.42, 0.58, -1.5), 0xff1f3a))), neon(1), body, false);

    const driver = new THREE.Group(); driver.position.set(0, 0.92, -0.26); body.add(driver);
    mesh(merge([
      tint(orb(0.3, 0, 0.12, 0, 1, 1.05, 0.8), 0x2a2740), tint(block(0.16, 0.36, 0.06, 0.03, 0, 0.16, 0.22), pale),
      ...both((s) => [tint(rod([s * 0.27, 0.24, 0.02], [s * 0.3, 0.05, 0.32], 0.085, 10), 0x2a2740), tint(rod([s * 0.3, 0.05, 0.32], [s * 0.17, 0.13, 0.58], 0.075, 10), 0x2a2740), tint(orb(0.095, s * 0.17, 0.13, 0.6), 0xf4f2ff)]),
    ]), matte(), driver);
    const head = new THREE.Group(); head.position.y = 0.56; driver.add(head);
    mesh(merge([tint(orb(0.33, 0, 0, 0, 1, 0.98, 1.06), col), tint(block(0.11, 0.05, 0.56, 0.02, 0, 0.315, -0.04), 0xffffff), tint(ring(0.27, 0.05, 24).rotateX(Math.PI / 2).translate(0, -0.2, 0), deep)]), paint(), head);
    mesh(tint(orb(0.29, 0, 0.01, 0.1, 0.94, 0.52, 0.97), 0x090813), paint({ roughness: 0.06, metalness: 0.7 }), head);
    mesh(tint(block(0.42, 0.025, 0.03, 0.01, 0, 0.17, 0.33), col), neon(2), head, false);

    const wheels = both((s) => [[s * 0.95, 0.92, 0.3, true], [s * 0.98, -0.92, 0.38, false]]).map(([x, z, wide, front]) => {
      const w = wheel(col, wide); w.position.set(x, 0.4, z); w.userData.front = front; g.add(w); return w;
    });
    const armor = new THREE.Group(); spikes(ARMOR, armor); armor.visible = false; body.add(armor);
    const air = bunch(p.color, balloons); body.add(air.group);
    const hand = new THREE.Group(); hand.position.set(0, 1.98, -1.32); body.add(hand);
    g.userData = { body, armor, head, driver, wheels, brake, hand, balloons: air.list };
    return g;
  }

  // ---------------- Weapons ----------------
  const outlineShape = (pts, d, b) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: d, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3 }).translate(0, 0, -d / 2);
  const MAKE = {
    disc(g) {
      const blades = []; for (let i = 0; i < 6; i++) blades.push(tint(block(0.16, 0.09, 0.46, 0.03, 0, 0, 0.47).rotateY(i / 6 * Math.PI * 2), 0x5fbce8));
      mesh(merge([tint(lathe([[0, -0.11], [0.34, -0.09], [0.4, 0], [0.34, 0.09], [0, 0.13]], 32), 0x27304f), ...blades]), paint({ metalness: 0.75, roughness: 0.2 }), g);
      mesh(merge([tint(ring(0.78, 0.075, 48).rotateX(Math.PI / 2), COLORS.disc), tint(orb(0.17, 0, 0.09, 0, 1, 0.55, 1), 0xbff8ff)]), neon(2.4), g, false);
    },
    bomb(g) {
      const studs = []; for (let i = 0; i < 8; i++) for (const y of [-1, 1]) { const a = (i + (y > 0 ? 0.5 : 0)) / 8 * Math.PI * 2; studs.push(tint(orb(0.075, Math.cos(a) * 0.5, y * 0.33, Math.sin(a) * 0.5), 0xff9a5c)); }
      mesh(merge([tint(orb(0.62, 0, 0, 0), 0x1d1a2c), tint(new THREE.CylinderGeometry(0.2, 0.26, 0.16, 20).translate(0, 0.64, 0), 0x8f94b5), tint(new THREE.CylinderGeometry(0.26, 0.2, 0.16, 20).translate(0, -0.64, 0), 0x8f94b5)]), paint({ metalness: 0.55, roughness: 0.22 }), g);
      mesh(merge([tint(ring(0.62, 0.075, 48).rotateX(Math.PI / 2), COLORS.bomb), tint(orb(0.12, 0, 0.75, 0), 0xffd9a8), ...studs]), neon(2.4), g, false);
    },
    spikes(g) {
      spikes([[0, 1.95, 0.27, 0, 0], [-0.3, 1.5, 0.22, -0.33, 0.12], [0.3, 1.5, 0.22, 0.33, 0.12], [-0.56, 1.05, 0.18, -0.72, 0.2], [0.56, 1.05, 0.18, 0.72, 0.2], [-0.15, 0.85, 0.17, -0.16, -0.24], [0.17, 0.7, 0.16, 0.2, -0.24]].map(([x, len, r, lean, back]) => [[x, -0.9, -back], [lean, 1, 0], len, r]), g, 0.04);
    },
  };
  function weapon(type) { const g = new THREE.Group(); MAKE[type](g); return g; }

  function itemBox() {
    const g = new THREE.Group(), cube = new THREE.Group(), edges = [], c = 0.62;
    for (const a of [-c, c]) for (const b of [-c, c]) edges.push(
      tint(block(c * 2 + 0.13, 0.12, 0.12, 0.04, 0, a, b), 0xd65cff), tint(block(0.12, c * 2 + 0.13, 0.12, 0.04, a, 0, b), 0x7d6bff), tint(block(0.12, 0.12, c * 2 + 0.13, 0.04, a, b, 0), 0x38d6ff));
    mesh(merge(edges), neon(1.9), cube, false);
    mesh(rbox(1.2, 1.2, 1.2, 0.1, 3), new THREE.MeshPhysicalMaterial({ color: 0x9a7bff, transparent: true, opacity: 0.2, roughness: 0.05, clearcoat: 1, depthWrite: false }), cube, false);
    const core = mesh(tint(new THREE.IcosahedronGeometry(0.33, 0), 0xffffff), neon(1.7), cube, false);
    cube.position.y = 1.35; g.add(cube);
    const base = mesh(merge([tint(ring(1.05, 0.05, 44).rotateX(Math.PI / 2), 0xa86bff), tint(ring(0.7, 0.03, 36).rotateX(Math.PI / 2), 0x38d6ff)]), neon(1.5), g, false);
    base.position.y = 0.06;
    g.userData = { cube, core, base };
    return g;
  }

  /** The kart as the shared 3D lobby and podium want it. */
  function figure(p) {
    const root = new THREE.Group(), body = kart(p), head = new THREE.Group();
    root.add(body, head);
    return { root, body, head, tall: 3.3 };
  }

  /** A weapon as a square picture; scripts/make-balloonkart-items.js saves these for the pages. */
  function picture(type, size) {
    const gl = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 0.1, 20);
    gl.setSize(size, size); gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.15;
    scene.environment = window.Models3D.studio(gl);
    const key = new THREE.DirectionalLight(0xffffff, 3), rim = new THREE.DirectionalLight(COLORS[type], 3);
    key.position.set(-2, 4, 5); rim.position.set(3, 1, -3); scene.add(key, rim);
    const m = weapon(type), turn = { disc: [0.95, 0.3, 0.18], bomb: [0.32, 0.4, 0.2], spikes: [0.08, -0.12, 0] }[type];
    m.rotation.set(...turn); scene.add(m); cam.position.z = type === 'spikes' ? 5.1 : 4.2;
    m.traverse((o) => { if (o.isMesh && o.material.isMeshBasicMaterial && o.material.side !== THREE.BackSide) { o.material.color.setScalar(1); o.material.toneMapped = false; } });
    gl.render(scene, cam);
    const url = gl.domElement.toDataURL('image/webp', 0.92); gl.dispose(); gl.forceContextLoss(); return url;
  }

  window.BalloonModels = { kart, weapon, itemBox, figure, picture, neon, paint, matte, mesh, block, orb, ring, balloonShape, COLORS, NAMES };
})();
