/* Balloon Kart — the stadium: a neon arena under the city at night. Shapes come from arena.js. */
(function () {
  'use strict';
  const K = window.Kit3D, A = window.BalloonArena, B = window.BalloonModels, { THREE, tint, merge, canvasTex } = K;
  const { neon, matte, mesh, block, ring } = B;
  const PINK = 0xff2f92, CYAN = 0x1fd6ff, VIOLET = 0x8a4bff, GOLD = 0xffb52e;
  const css = (hex) => '#' + new THREE.Color(hex).getHexString();
  const CORNERS = (() => { const h = A.HALF, c = A.CORNER - h; return [[h, c], [c, h], [-c, h], [-h, c], [-h, -c], [-c, -h], [c, -h], [h, -c]]; })();
  const sides = () => CORNERS.map((a, i) => {
    const b = CORNERS[(i + 1) % 8], len = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2, far = Math.hypot(x, z);
    return { a, b, len, x, z, nx: x / far, nz: z / far, turn: Math.atan2(-x, -z), color: i % 2 ? PINK : CYAN };
  });

  // ---------------- Floor ----------------
  function plates() {
    return canvasTex(512, 512, (c) => {
      const q = K.rng(8);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        const v = 30 + q() * 9; c.fillStyle = `rgb(${v},${v - 3},${v + 20})`; c.fillRect(x * 128, y * 128, 128, 128);
        c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 3; c.strokeRect(x * 128, y * 128, 128, 128);
        c.strokeStyle = 'rgba(160,150,255,.12)'; c.lineWidth = 1.5; c.strokeRect(x * 128 + 4, y * 128 + 4, 120, 120);
        c.fillStyle = 'rgba(170,165,230,.3)'; for (const [u, v2] of [[12, 12], [116, 12], [12, 116], [116, 116]]) { c.beginPath(); c.arc(x * 128 + u, y * 128 + v2, 2.4, 0, 7); c.fill(); }
      }
      for (let i = 0; i < 160; i++) { c.strokeStyle = `rgba(200,195,255,${q() * 0.05})`; c.lineWidth = 1; const x = q() * 512, y = q() * 512; c.beginPath(); c.moveTo(x, y); c.lineTo(x + q() * 60 - 30, y + q() * 60 - 30); c.stroke(); }
    }, true);
  }
  /** Everything painted in light on the floor, seen from straight above. */
  function markings() {
    const N = 3072, H = A.HALF, R = A.PIT.r, s = N / (A.HALF * 2), p = (n) => (n + A.HALF) * s;
    return canvasTex(N, N, (c) => {
      c.fillStyle = '#000'; c.fillRect(0, 0, N, N);
      const line = (pts, color, w, close) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); pts.forEach(([x, z], i) => (i ? c.lineTo(p(x), p(z)) : c.moveTo(p(x), p(z)))); if (close) c.closePath(); c.stroke(); };
      for (let i = -H + 4; i < H; i += 4) { const col = i % 12 ? 'rgba(80,70,210,.2)' : 'rgba(110,90,255,.42)'; line([[i, -H], [i, H]], col, 3); line([[-H, i], [H, i]], col, 3); }
      const circle = (r, color, w, a0 = 0, a1 = Math.PI * 2) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); c.arc(N / 2, N / 2, r * s, a0, a1); c.stroke(); };
      const inner = CORNERS.map(([x, z]) => [x * 0.94, z * 0.94]);
      line(inner, css(VIOLET), 7, true);
      for (let i = 0; i < 24; i++) circle(R + 3.1, i % 2 ? css(CYAN) : css(PINK), 15, i / 24 * Math.PI * 2 + 0.03, (i + 1) / 24 * Math.PI * 2 - 0.03);
      circle(R + 1.8, 'rgba(255,255,255,.65)', 4); circle(R + 4.5, 'rgba(255,255,255,.35)', 3); circle(A.PIT.flat - 0.4, css(GOLD), 8); circle(3, css(PINK), 6);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; line([A.PIT.flat + 0.4, R - 0.9].map((r) => [Math.cos(a) * r, Math.sin(a) * r]), 'rgba(255,60,150,.65)', 5); }
      A.STARTS.forEach(([x, z], i) => {
        const col = ['#ff3d8b', '#22d3ff', '#ffc531', '#6dff6a'][i];
        c.save(); c.translate(p(x), p(z)); c.rotate(-Math.atan2(-x, -z)); c.strokeStyle = col; c.lineWidth = 7; c.strokeRect(-2 * s, -2.6 * s, 4 * s, 5.2 * s);
        c.beginPath(); for (let k = 0; k < 3; k++) { const y = (3.4 + k * 0.9) * s; c.moveTo(-s, y); c.lineTo(0, y + 0.8 * s); c.lineTo(s, y); } c.stroke(); c.restore();
      });
    });
  }
  function floor(scene, plate) {
    const size = A.HALF * 2, g = new THREE.PlaneGeometry(size, size, 180, 180).rotateX(-Math.PI / 2), pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, A.pit(pos.getX(i), pos.getZ(i)));
    g.computeVertexNormals();
    plate.repeat.set(size / 9, size / 9);
    const glow = markings(); glow.anisotropy = 8; plate.anisotropy = 8;
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: plate, roughness: 0.42, metalness: 0.45, emissive: 0xffffff, emissiveMap: glow, emissiveIntensity: 0.95 }));
    m.receiveShadow = true; scene.add(m);
    const lip = mesh(tint(ring(A.PIT.r, 0.09, 90).rotateX(Math.PI / 2), PINK), neon(2.2), scene, false); lip.position.y = 0.03;
    return m;
  }

  // ---------------- Things to drive on and around ----------------
  function chevrons(color) {
    return canvasTex(128, 128, (c) => {
      c.fillStyle = '#05040c'; c.fillRect(0, 0, 128, 128); c.strokeStyle = css(color); c.lineWidth = 20; c.lineJoin = 'miter';
      for (const o of [-64, 0, 64]) { c.beginPath(); c.moveTo(20 + o, 12); c.lineTo(68 + o, 64); c.lineTo(20 + o, 116); c.stroke(); }
    }, true);
  }
  function structures(scene, moving) {
    const dark = [], glow = [];
    for (const d of A.DECKS) {
      const w = d.x1 - d.x0, l = d.z1 - d.z0, s = Math.sign(d.z0 + d.z1), edge = s < 0 ? d.z1 : d.z0;
      dark.push(tint(new THREE.BoxGeometry(w, d.h, l).translate(0, d.h / 2 - 0.02, (d.z0 + d.z1) / 2), 0x262242));
      glow.push(tint(new THREE.BoxGeometry(w, 0.12, 0.14).translate(0, d.h - 0.02, edge), s < 0 ? CYAN : PINK), tint(new THREE.BoxGeometry(w, 0.08, 0.1).translate(0, 0.35, edge - s * 0.02), VIOLET));
      for (let x = d.x0 + 1; x < d.x1; x += 3) dark.push(tint(block(0.5, d.h - 0.5, 0.3, 0.1, x, d.h / 2, edge - s * 0.08), 0x4a4377));
      for (let x = d.x0 + 2.5; x < d.x1 - 1; x += 3) glow.push(tint(new THREE.BoxGeometry(1.5, 0.12, 0.06).translate(x, d.h * 0.52, edge - s * 0.04), s < 0 ? CYAN : PINK));
      const tex = canvasTex(512, 512, (c) => {
        c.fillStyle = '#000'; c.fillRect(0, 0, 512, 512); c.strokeStyle = s < 0 ? css(CYAN) : css(PINK); c.lineWidth = 8; c.strokeRect(14, 14, 484, 484);
        c.lineWidth = 5; c.globalAlpha = 0.7; c.beginPath(); c.arc(256, 256, 120, 0, 7); c.stroke(); c.globalAlpha = 0.3; for (let i = 64; i < 512; i += 64) { c.strokeRect(i, 14, 1, 484); c.strokeRect(14, i, 484, 1); }
      });
      const top = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2b2746, roughness: 0.36, metalness: 0.45, emissive: 0xffffff, emissiveMap: tex }));
      top.position.set(0, d.h, (d.z0 + d.z1) / 2); top.receiveShadow = true; scene.add(top);
    }
    for (const r of A.RAMPS) {
      const dx = r.to - r.from, wide = r.a1 - r.a0, len = Math.hypot(dx, r.h), mid = (r.a0 + r.a1) / 2, color = r.kick ? GOLD : r.from > 0 ? PINK : CYAN;
      const tri = dx > 0 ? [[r.from, 0], [r.to, 0], [r.to, r.h]] : [[r.to, 0], [r.from, 0], [r.to, r.h]];
      dark.push(tint(K.slab(tri, r.a0, r.a1), 0x2b2650));
      const tex = chevrons(color); tex.repeat.set(len / 3.2, Math.max(1, Math.round(wide / 4)));
      const face = new THREE.Mesh(new THREE.PlaneGeometry(len, wide), new THREE.MeshStandardMaterial({ color: 0x17142a, roughness: 0.45, metalness: 0.3, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: r.kick ? 1.25 : 0.7 }));
      const out = new THREE.Group(), tilt = new THREE.Group(); face.rotation.x = -Math.PI / 2; tilt.add(face); out.add(tilt);
      out.rotation.y = dx > 0 ? 0 : Math.PI; tilt.rotation.z = Math.atan2(r.h, Math.abs(dx));
      out.position.set((r.from + r.to) / 2, r.h / 2 + 0.03, mid); face.receiveShadow = true; scene.add(out);
      moving.push((t) => { tex.offset.x = -t * (r.kick ? 1.1 : 0.5) % 1; });
      for (const z of [r.a0, r.a1]) if (Math.abs(z) < A.HALF) glow.push(tint(K.rod([r.from, 0.05, z], [r.to, r.h + 0.05, z], 0.07, 6), color));
      if (r.kick) glow.push(tint(new THREE.BoxGeometry(0.14, 0.14, wide).translate(r.to, r.h, mid), color));
    }
    for (const w of A.WALLS) {
      const x = (w.x0 + w.x1) / 2, z = (w.z0 + w.z1) / 2, along = w.x1 - w.x0 > w.z1 - w.z0, l = Math.max(w.x1 - w.x0, w.z1 - w.z0), color = (x || z) > 0 ? PINK : CYAN;
      const at = (geo) => (along ? geo.rotateY(Math.PI / 2) : geo).translate(x, 0, z);
      dark.push(tint(at(block(2, w.h, l, 0.22, 0, w.h / 2, 0)), 0x37315e));
      glow.push(tint(at(block(0.16, 0.1, l - 0.7, 0.04, 0, w.h + 0.02, 0)), color));
      for (const s of [-1, 1]) for (const k of [-3, -1, 1, 3]) glow.push(tint(at(new THREE.BoxGeometry(0.05, 0.12, 1.1).rotateX(0.6).translate(s * 1.01, w.h * 0.5, k)), color));
    }
    A.PYLONS.forEach((c, i) => {
      const color = [CYAN, PINK, GOLD, VIOLET][i];
      dark.push(tint(new THREE.CylinderGeometry(c.r * 0.66, c.r, 1.4, 8).translate(c.x, 0.7, c.z), 0x3a3462), tint(new THREE.CylinderGeometry(0.62, 0.86, c.h, 8).translate(c.x, c.h / 2, c.z), 0x2a2548), tint(new THREE.CylinderGeometry(1.5, 0.7, 0.8, 8).translate(c.x, c.h, c.z), 0x3a3462));
      for (const [y, r] of [[1.45, 1.2], [3.4, 0.9], [5.2, 0.86], [7, 0.82], [c.h + 0.45, 1.5]]) glow.push(tint(ring(r, 0.075, 28).rotateX(Math.PI / 2).translate(c.x, y, c.z), color));
    });
    const solid = new THREE.Mesh(merge(dark), matte({ roughness: 0.42, metalness: 0.4 })); solid.castShadow = solid.receiveShadow = true; scene.add(solid);
    mesh(merge(glow), neon(2.1), scene, false);
  }

  // ---------------- The edge, the crowd and the city ----------------
  function fence(scene, moving) {
    const dark = [], glow = [];
    const hex = canvasTex(256, 256, (c) => {
      c.clearRect(0, 0, 256, 256); c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 3; const r = 32, h = r * Math.sqrt(3) / 2;
      for (let y = -1; y < 6; y++) for (let x = -1; x < 5; x++) { const cx = x * r * 3 + (y % 2 ? r * 1.5 : 0), cy = y * h; c.beginPath(); for (let i = 0; i <= 6; i++) c.lineTo(cx + Math.cos(i * Math.PI / 3) * r, cy + Math.sin(i * Math.PI / 3) * r); c.stroke(); }
    }, true);
    for (const s of sides()) {
      const at = (geo, out, y) => geo.rotateY(s.turn).translate(s.x + s.nx * out, y, s.z + s.nz * out);
      dark.push(tint(at(new THREE.BoxGeometry(s.len + 0.6, 1.5, 1.2), 0.6, 0.75), 0x2e2852));
      glow.push(tint(at(new THREE.BoxGeometry(s.len + 0.5, 0.13, 0.16), 0.1, 1.5), s.color), tint(at(new THREE.BoxGeometry(s.len, 0.07, 0.06), 0, 0.42), VIOLET), tint(at(new THREE.BoxGeometry(s.len, 0.07, 0.07), 0.5, 5.6), s.color));
      const tex = hex.clone(); tex.repeat.set(s.len / 5, 0.85); tex.needsUpdate = true;
      const pane = new THREE.Mesh(at(new THREE.PlaneGeometry(s.len, 4.1), 0.5, 3.55), new THREE.MeshBasicMaterial({ map: tex, color: s.color, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      scene.add(pane);
      moving.push((t) => { pane.material.opacity = 0.13 + Math.sin(t * 1.7 + s.x) * 0.04; });
    }
    for (const [x, z] of CORNERS) { const f = 1.013; dark.push(tint(new THREE.CylinderGeometry(0.4, 0.55, 6.2, 8).translate(x * f, 3.1, z * f), 0x3a3462)); glow.push(tint(new THREE.SphereGeometry(0.42, 12, 8).translate(x * f, 6.4, z * f), GOLD)); }
    const m = new THREE.Mesh(merge(dark), matte({ roughness: 0.4, metalness: 0.45 })); m.receiveShadow = true; scene.add(m);
    mesh(merge(glow), neon(2.3), scene, false);
  }
  function stands(scene, moving) {
    const steps = [], q = K.rng(31), people = [], sticks = [];
    for (const s of sides()) for (let r = 0; r < 7; r++) {
      const out = 4 + r * 2.1, y = 1.4 + r * 1.35, len = s.len + out * 0.8;
      steps.push(tint(new THREE.BoxGeometry(len, 1.4, 2.1).rotateY(s.turn).translate(s.x + s.nx * out, y - 0.7, s.z + s.nz * out), r % 2 ? 0x1f1a38 : 0x19152f));
      for (let u = -len / 2 + 0.6; u < len / 2; u += 1.15) {
        if (q() < 0.16) continue;
        const w = u + q() * 0.4, x = s.x + s.nx * out + s.nz * w, z = s.z + s.nz * out - s.nx * w;
        people.push([x, y, z, q()]); if (q() < 0.42) sticks.push([x, y, z, q()]);
      }
    }
    const base = new THREE.Mesh(merge(steps), matte({ roughness: 0.8, metalness: 0.05 })); scene.add(base);
    const bob = { value: 0 }, wave = (m, amp) => { m.onBeforeCompile = (sh) => { sh.uniforms.bob = bob; sh.vertexShader = 'uniform float bob;\n' + sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position; float ph = instanceMatrix[3][0] * 1.7 + instanceMatrix[3][2] * 2.3; transformed.y += max(0.0, sin(bob * 5.0 + ph)) * ${amp.toFixed(2)}; transformed.x += sin(bob * 3.0 + ph) * ${amp.toFixed(2)};`); }; return m; };
    const body = merge([tint(new THREE.CapsuleGeometry(0.3, 0.42, 3, 8).translate(0, 0.5, 0), 0xffffff), tint(new THREE.SphereGeometry(0.24, 8, 6).translate(0, 1.18, 0), 0xd9b8a8)]);
    const crowd = new K.Copies(scene, body, wave(K.lam(), 0.16), people.length, { colors: true }), shirts = [0x5a4bd8, 0xc23a86, 0x2a8fc0, 0x3a3568, 0x7a3fc0, 0x46407c].map((c) => new THREE.Color(c));
    crowd.begin(); people.forEach(([x, y, z, k]) => crowd.add(x, y, z, 1, 0.9 + k * 0.25, 1, k * 6, shirts[Math.floor(k * 6)])); crowd.end();
    const lights = new K.Copies(scene, tint(new THREE.CapsuleGeometry(0.05, 0.5, 2, 6).translate(0.32, 1.45, 0), 0xffffff), wave(neon(1.9), 0.3), sticks.length, { colors: true }), hues = [PINK, CYAN, GOLD, 0x6dff6a, VIOLET].map((c) => new THREE.Color(c));
    lights.begin(); sticks.forEach(([x, y, z, k]) => lights.add(x, y, z, 1, 1, 1, k * 6, hues[Math.floor(k * 5)], 0, 0)); lights.end();
    moving.push((t) => { bob.value = t; });
  }
  function screens(scene) {
    const art = canvasTex(1024, 384, (c) => {
      const g = c.createLinearGradient(0, 0, 1024, 384); g.addColorStop(0, '#2a0c5e'); g.addColorStop(0.5, '#a3146e'); g.addColorStop(1, '#123a8f'); c.fillStyle = g; c.fillRect(0, 0, 1024, 384);
      for (let i = 0; i < 9; i++) { c.fillStyle = `rgba(255,255,255,${i % 2 ? 0.05 : 0.09})`; c.beginPath(); c.moveTo(512, 192); c.arc(512, 192, 900, i / 9 * 6.283, (i + 0.5) / 9 * 6.283); c.fill(); }
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'italic 900 150px "Arial Black", Impact, Arial, sans-serif'; c.lineJoin = 'round'; c.lineWidth = 22; c.strokeStyle = '#12062e';
      for (const [t, y, col] of [['BALLOON', 118, '#ffffff'], ['KART', 268, '#ffd84a']]) { c.strokeText(t, 512, y); c.fillStyle = col; c.fillText(t, 512, y); }
      c.fillStyle = 'rgba(0,0,0,.16)'; for (let y = 0; y < 384; y += 6) c.fillRect(0, y, 1024, 2);
    });
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(0, 22, s * (A.HALF + 21)); g.rotation.y = s < 0 ? 0 : Math.PI; scene.add(g);
      mesh(merge([tint(block(27, 11, 1, 0.3, 0, 0, -0.6), 0x241f42), ...[-9, 9].map((x) => tint(new THREE.CylinderGeometry(0.6, 0.9, 20, 8).translate(x, -13, -1), 0x2e2852))]), matte(), g, false);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(25.6, 9.6), new THREE.MeshBasicMaterial({ map: art, color: new THREE.Color(1.15, 1.15, 1.15), fog: false })); face.position.z = 0; g.add(face);
      mesh(merge([[26.6, 0.18, 0, 5.2], [26.6, 0.18, 0, -5.2]].map(([w, h, x, y]) => tint(new THREE.BoxGeometry(w, h, 0.2).translate(x, y, 0.05), CYAN)).concat([-13.2, 13.2].map((x) => tint(new THREE.BoxGeometry(0.18, 10.4, 0.2).translate(x, 0, 0.05), CYAN)))), neon(2.4), g, false);
    }
  }
  function city(scene, moving) {
    const windows = canvasTex(256, 512, (c) => {
      c.fillStyle = '#000'; c.fillRect(0, 0, 256, 512); const q = K.rng(5), cols = ['#ffcf8a', '#8ad8ff', '#ff8ad0', '#c9b6ff'];
      for (let y = 8; y < 512; y += 16) for (let x = 8; x < 256; x += 16) if (q() < 0.4) { c.globalAlpha = 0.25 + q() * 0.75; c.fillStyle = cols[Math.floor(q() * q() * 4)]; c.fillRect(x, y, 8, 9); }
    }, true);
    const q = K.rng(19), towers = [], glow = [];
    for (let i = 0; i < 84; i++) {
      const a = i / 84 * Math.PI * 2 + q() * 0.05, far = A.HALF + 64 + q() * 46, w = 8 + q() * 8, h = 22 + q() * q() * 74, x = Math.sin(a) * far, z = Math.cos(a) * far;
      const g = new THREE.BoxGeometry(w, h, w), uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * w / 14, uv.getY(k) * h / 30);
      towers.push(tint(g.rotateY(a).translate(x, h / 2 - 6, z), 0x14112a));
      if (q() < 0.5) glow.push(tint(new THREE.BoxGeometry(w + 0.3, 0.4, w + 0.3).rotateY(a).translate(x, h - 6, z), [PINK, CYAN, VIOLET, GOLD][i % 4]));
    }
    scene.add(new THREE.Mesh(merge(towers), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xffffff, emissiveMap: windows, emissiveIntensity: 0.75 })));
    mesh(merge(glow), neon(1.7), scene, false);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(210, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x0c0a1c })); ground.position.y = -3.4; scene.add(ground);

    const sky = new THREE.Mesh(new THREE.SphereGeometry(260, 40, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 d;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }
        void main(){
          float y = d.y; vec3 c = mix(vec3(0.36, 0.05, 0.3), vec3(0.055, 0.03, 0.2), smoothstep(-0.02, 0.32, y)); c = mix(c, vec3(0.008, 0.008, 0.04), smoothstep(0.25, 0.85, y));
          c += vec3(0.03, 0.12, 0.2) * smoothstep(0.35, 0.0, abs(y - 0.22 + 0.09 * sin(atan(d.x, d.z) * 3.0))) * 0.6;
          vec3 g = floor(d * 150.0); float s = step(0.9975, h(g)); c += s * smoothstep(0.05, 0.4, y) * (0.5 + h(g + 3.0));
          vec3 m = normalize(vec3(-0.55, 0.42, -0.72)); float k = dot(d, m); c += vec3(0.9, 0.8, 1.0) * smoothstep(0.9955, 0.9962, k) * 0.9 + vec3(0.5, 0.25, 0.7) * pow(max(k, 0.0), 60.0) * 0.45;
          gl_FragColor = vec4(c, 1.0); }`,
    }));
    sky.renderOrder = -1; scene.add(sky);

    const beam = new THREE.ConeGeometry(5, 80, 20, 1, true).translate(0, -40, 0).rotateX(Math.PI);
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) / 8 * Math.PI * 2, b = new THREE.Mesh(beam, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color([PINK, CYAN, VIOLET, GOLD][i % 4]) } },
        vertexShader: 'varying float v; void main(){ v = position.y / 80.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'varying float v; uniform vec3 c; void main(){ gl_FragColor = vec4(c * 0.13 * pow(1.0 - v, 1.6), 1.0); }',
      }));
      b.position.set(Math.sin(a) * (A.HALF + 26), 8, Math.cos(a) * (A.HALF + 26)); scene.add(b);
      moving.push((t) => { b.rotation.set(Math.cos(a) * -0.35 + Math.sin(t * 0.5 + i) * 0.3, 0, Math.sin(a) * 0.35 + Math.cos(t * 0.42 + i * 2) * 0.3); });
    }
    const colors = [0xff3d8b, 0x22d3ff, 0xffc531, 0x6dff6a, 0xa05cff];
    for (let i = 0; i < 10; i++) {
      const a = (i + 0.25) / 10 * Math.PI * 2, far = A.HALF + 20 + (i % 3) * 5, b = new THREE.Mesh(B.balloonShape, new THREE.MeshPhysicalMaterial({ color: colors[i % 5], roughness: 0.2, clearcoat: 1, emissive: colors[i % 5], emissiveIntensity: 0.3 }));
      b.scale.setScalar(9 + i % 3 * 2); scene.add(b);
      moving.push((t) => { b.position.set(Math.sin(a) * far, 24 + i % 4 * 4 + Math.sin(t * 0.6 + i) * 1.4, Math.cos(a) * far); b.rotation.z = Math.sin(t * 0.5 + i) * 0.09; });
    }
  }

  function build(scene) {
    const moving = [], plate = plates();
    scene.background = new THREE.Color(0x06041a); scene.fog = new THREE.FogExp2(0x1b0b3c, 0.0042);
    scene.add(new THREE.HemisphereLight(0x9c8cff, 0x3a1550, 1.5));
    const key = new THREE.DirectionalLight(0xe8e6ff, 2.5); key.position.set(-32, 64, 27); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -A.HALF - 4, right: A.HALF + 4, top: A.HALF + 4, bottom: -A.HALF - 4, near: 1, far: 150 }); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.04;
    const rim = new THREE.DirectionalLight(0xff4fb0, 0.75); rim.position.set(30, 16, -34);
    scene.add(key, rim);
    floor(scene, plate); structures(scene, moving); fence(scene, moving); stands(scene, moving); screens(scene); city(scene, moving);
    return (t) => moving.forEach((fn) => fn(t));
  }
  window.BalloonScenery = { build, sides, CORNERS };
})();
