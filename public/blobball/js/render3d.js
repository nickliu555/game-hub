/* Blob Ball — 3D view (see /shared/3d/kit3d.js). Face-on, in render.js's iso
 * units (x across, y up, ground at 0), so the game plane matches the 2D view;
 * render.js still draws particles, rings, the serve halo and names on top. */
(function (global) {
  'use strict';
  const K = global.Kit3D, BB = global.BlobBall;
  if (!K) return;
  const { THREE, tint, merge, ball, box, post, rod, taper } = K;
  const R = BB.BLOB_R / 2, BR = BB.BALL_R / 2, NET_H = BB.NET_DRAW_H / 2, HW = BB.NET_DRAW_HALF, EYE = 150, DEPTH = 125, INK = 0x1b1030;

  class BlobBall3D extends K.View {
    constructor(canvas) {
      super(canvas);
      this.light({ sky: 0xffe6d8, ground: 0xb07a5a, hemi: 1.7, sun: 0xffe0b0, sunI: 2.1, rim: 0xff9ac0, rimI: 1.1, dir: [0.35, 1, 0.75], shadows: false });
      this.beach = new THREE.Group(); this.live = new THREE.Group();
      this.scene.add(this.beach, this.live);
      this.line = K.outline(1.3, 0x3a2030);
      this.blot = new THREE.MeshBasicMaterial({ map: K.dotTex(), color: 0x6a3a18, transparent: true, depthWrite: false });
      this.blob = []; this.clouds = [];

      // A classic beach ball.
      const cols = [0xffcb2f, 0xfaf7ee, 0x2f66e8, 0xfaf7ee, 0xff5c5c, 0xfaf7ee], gores = cols.map((c, i) => tint(new THREE.SphereGeometry(BR, 6, 18, i * Math.PI / 3, Math.PI / 3), c));
      gores.push(tint(new THREE.CylinderGeometry(BR * 0.22, BR * 0.22, BR * 2.03, 14), 0xffffff));
      this.ball = new THREE.Group();
      const skin = K.solid(merge(gores), K.shiny({ shininess: 90, specular: 0x888888 }), this.line); skin.rotation.x = Math.PI / 2 - 0.35;
      this.ball.add(skin); this.live.add(this.round(this.ball));
      this.ballBlot = this._blot(); this.live.add(this.ballBlot);
    }

    _blot() { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.blot.clone()); m.renderOrder = 1; return m; }

    _reset(r) {
      const w = this.world = r.world, W = r.W, mid = r.NET_X;
      K.wipe(this.beach);
      this.blob.forEach((b) => { this.live.remove(b.root, b.blot); K.wipe(b.root); }); this.blob = [];
      const D = 1.7 * W * 1.4, far = 2.4 * W + 600;

      // Sand, with footprints of darker grain, sloping into the sea.
      const sand = K.canvasTex(512, 512, (ctx) => {
        ctx.fillStyle = '#f3d9a2'; ctx.fillRect(0, 0, 512, 512); const q = K.rng(21);
        for (let i = 0; i < 5200; i++) { ctx.fillStyle = q() < 0.5 ? 'rgba(170,115,55,0.28)' : 'rgba(255,248,225,0.45)'; ctx.fillRect(q() * 512, q() * 512, 2, 2); }
        for (let i = 0; i < 26; i++) { const x = q() * 512, y = q() * 512; ctx.fillStyle = 'rgba(190,140,80,0.16)'; ctx.beginPath(); ctx.ellipse(x, y, 20 + q() * 40, 6 + q() * 10, q(), 0, 7); ctx.fill(); }
      }, true);
      sand.repeat.set(9, 6);
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(W * 5, 420 + D * 0.7).rotateX(-Math.PI / 2).translate(mid, 0, -420 + (420 + D * 0.7) / 2), new THREE.MeshLambertMaterial({ map: sand }));
      const wave = K.canvasTex(512, 256, (ctx) => {
        const g = ctx.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#4d6fb4'); g.addColorStop(1, '#2f93b8'); ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 256);
        const q = K.rng(8);
        for (let i = 0; i < 70; i++) { const x = q() * 512, y = q() * 256, l = 20 + q() * 60; ctx.strokeStyle = q() < 0.6 ? 'rgba(255,220,180,0.5)' : 'rgba(20,60,120,0.35)'; ctx.lineWidth = 1.5 + q() * 2; [0, -512].forEach((o) => { ctx.beginPath(); ctx.moveTo(x + o, y); ctx.quadraticCurveTo(x + o + l / 2, y - 6, x + o + l, y); ctx.stroke(); }); }
      }, true);
      this.wave = wave; wave.repeat.set(7, 9);
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(W * 9, far - 400).rotateX(-Math.PI / 2).translate(mid, -4, -400 - (far - 400) / 2), new THREE.MeshBasicMaterial({ map: wave }));
      this.foam = new THREE.Mesh(new THREE.PlaneGeometry(W * 5, 26).rotateX(-Math.PI / 2).translate(mid, 0.6, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }));
      this.beach.add(ground, sea, this.foam);

      // Sunset.
      const horizon = EYE * (far) / (1.7 * W + far); this.horizon = horizon;
      const sun = new THREE.Mesh(new THREE.CircleGeometry(W * 0.17, 40), new THREE.MeshBasicMaterial({ color: 0xffe0a0 })); sun.position.set(mid + W * 0.62, W * 0.02, -far + 4);
      const halo = K.glow(0xffb070, W * 1.5); halo.position.copy(sun.position); halo.position.z += 2;
      // The glint on the water runs from under the sun straight toward the camera.
      const cam = 1.7 * W, gz = -(far + 430) / 2, gx = mid + W * 0.62 * (cam - gz) / (cam + far), glint = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.2, far - 430).rotateX(-Math.PI / 2).rotateY(-Math.atan(W * 0.62 / (cam + far))).translate(gx, -2, gz), new THREE.MeshBasicMaterial({ map: K.dotTex(), color: 0xffd9a0, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
      const land = merge([[-1.15, 0.5, 0.09], [-0.8, 0.34, 0.05], [1.45, 0.45, 0.06]].map((q) => tint(new THREE.SphereGeometry(1, 16, 8).scale(q[1] * W, q[2] * W, 40).translate(mid + q[0] * W, -8, -far + 60), 0x6a4a86)));
      this.beach.add(sun, halo, glint, new THREE.Mesh(land, K.flat()));

      // Court tape, posts and net.
      const tape = (x0, x1, z0, z1) => tint(box(x0, x1, 0, 1.2, z0, z1), 0xffffff), hw = 2.6;
      const kit = [tape(0, W, DEPTH - hw, DEPTH + hw), tape(0, W, -DEPTH - hw, -DEPTH + hw), tape(-hw, hw, -DEPTH, DEPTH), tape(W - hw, W + hw, -DEPTH, DEPTH), tape(mid - hw, mid + hw, -DEPTH, DEPTH)];
      const props = [];
      [-DEPTH - 6, DEPTH + 6].forEach((z) => props.push(tint(post(HW, HW * 0.85, NET_H + 5, mid, 0, z, 14), 0xf2f4fb), tint(ball(HW * 1.1, mid, NET_H + 5, z), 0xffd23f), tint(new THREE.CylinderGeometry(15, 19, 5, 18).translate(mid, 2.5, z), 0x9aa3bd)));
      props.push(tint(box(mid - HW, mid + HW, NET_H - 7, NET_H, -DEPTH, DEPTH), 0xff5c5c), tint(box(mid - HW * 1.02, mid + HW * 1.02, NET_H - 2.4, NET_H + 0.3, -DEPTH, DEPTH), 0xffb3b3));
      this.beach.add(new THREE.Mesh(merge(kit), K.flat()), K.solid(merge(props), K.shiny({ shininess: 50 }), this.line));
      [-HW * 0.8, HW * 0.8].forEach((o) => this.beach.add(K.net([[[mid + o, 6, -DEPTH], [mid + o, 6, DEPTH], [mid + o, NET_H - 6, DEPTH], [mid + o, NET_H - 6, -DEPTH]]], 9, 0xffffff, 0.75)));

      // Palms, a parasol and a towel, all well behind the court.
      const green = [], palm = (x, z, h, lean) => {
        let px = x, py = 0; const n = 7;
        for (let i = 0; i < n; i++) { const nx = x + lean * Math.pow((i + 1) / n, 2), ny = h * (i + 1) / n; green.push(tint(rod([px, py, z], [nx, ny, z], 9 - i * 0.6, 9), i % 2 ? 0x8a5a3a : 0x7a4d30)); px = nx; py = ny; }
        for (let k = 0; k < 9; k++) {
          const a = k / 9 * Math.PI * 2 + 0.3, dx = Math.cos(a), dz = Math.sin(a), L = 92 + (k % 3) * 14, v = [];
          // A drooping frond: two leaf halves folded down from a middle rib.
          const at = (u, s) => { const wide = 17 * Math.sin(Math.min(1, u * 1.15 + 0.12) * Math.PI) * s; return [px + dx * L * u - dz * wide, py + 30 * Math.sin(u * 2.1) - 58 * u * u - Math.abs(wide) * 0.55, z + dz * L * 0.6 * u + dx * wide]; };
          for (let i = 0; i < 7; i++) [-1, 1].forEach((s) => { const A = at(i / 7, 0), B = at((i + 1) / 7, 0), C = at((i + 1) / 7, s), E = at(i / 7, s); v.push(...A, ...B, ...C, ...A, ...C, ...E); });
          const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(v.length / 3 * 2).fill(0), 2)); g.computeVertexNormals();
          green.push(tint(g, (gx, gy, gz, i) => i % 12 < 6 ? (k % 2 ? 0x2f8a55 : 0x3a9a62) : (k % 2 ? 0x1f6b42 : 0x2b7d4d)));
        }
        for (let k = 0; k < 3; k++) green.push(tint(ball(7, px + (k - 1) * 9, py - 8, z + 8), 0x6b4226));
      };
      palm(-W * 0.02, -250, 235, 46); palm(W * 1.04, -290, 265, -60); palm(W * 1.2, -230, 190, 30); palm(-W * 0.22, -280, 215, -26);
      const u = W * 0.24, uz = -270; green.push(tint(rod([u, 0, uz], [u + 8, 96, uz], 2.5), 0xf5f2ea));
      for (let i = 0; i < 8; i++) green.push(tint(new THREE.ConeGeometry(58, 30, 3, 1, true, i * Math.PI / 4, Math.PI / 4).translate(u + 9, 98, uz), i % 2 ? 0xffffff : 0xff6b5c));
      green.push(tint(box(u - 66, u - 6, 0.5, 3, uz + 10, uz + 40), 0x3aa6c9), tint(box(u - 50, u - 42, 1, 3.4, uz + 10, uz + 40), 0xffffff));
      this.beach.add(new THREE.Mesh(merge(green), K.lam({ side: THREE.DoubleSide })));

      const sky = document.createElement('canvas'); sky.width = 1024; sky.height = 576; this.skyCtx = sky.getContext('2d');
      if (this.scene.background) this.scene.background.dispose();
      this.scene.background = new THREE.CanvasTexture(sky); this.scene.background.colorSpace = THREE.SRGBColorSpace;
      this.skyKey = '';

      while (this.clouds.length) this.live.remove(this.clouds.pop());
      r.clouds.forEach((c) => {
        const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0xffd6e2, transparent: true, opacity: c.a * 1.5, depthWrite: false });
        [[0, 0, 1, 0.17], [-0.35, 0.1, 0.45, 0.19], [0.27, 0.13, 0.38, 0.2]].forEach((q) => { const p = new THREE.Mesh(new THREE.CircleGeometry(1, 24), m); p.scale.set(c.w * q[2], c.w * q[3], 1); p.position.set(q[0] * c.w, q[1] * c.w, 0); g.add(p); });
        this.live.add(g); this.clouds.push(g);
      });
      w.blobs.forEach((p) => this.blob.push(this._jelly(p)));
    }

    /** The sky is a screen-space picture, so its glow has to be put on the horizon for this window shape. */
    _sky(rect) {
      const key = rect.y1.toFixed(0) + ',' + rect.y0.toFixed(0);
      if (key === this.skyKey) return;
      this.skyKey = key;
      const ctx = this.skyCtx, h = 576, y = h * (rect.y1 - this.horizon) / (rect.y1 - rect.y0), g = ctx.createLinearGradient(0, 0, 0, y), q = K.rng(7);
      [[0, '#1b2660'], [0.42, '#4d3a8f'], [0.74, '#c8668a'], [0.92, '#f59a72'], [1, '#ffc98a']].forEach((s) => g.addColorStop(s[0], s[1]));
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, h);
      for (let i = 0; i < 80; i++) { ctx.fillStyle = 'rgba(255,255,255,' + (0.25 + q() * 0.55).toFixed(2) + ')'; const s = 1 + q() * 1.6; ctx.fillRect(q() * 1024, q() * y * 0.45, s, s); }
      this.scene.background.needsUpdate = true;
    }

    /** See-through jelly: a glossy shell round a darker heart, with a bright rim. */
    _jelly(p) {
      const c = new THREE.Color(p.color), dark = c.clone().multiplyScalar(0.42), root = new THREE.Group(), body = new THREE.Group();
      const dome = (k, bulge) => { const g = new THREE.SphereGeometry(R * k, 34, 22), q = g.attributes.position; for (let i = 0; i < q.count; i++) if (q.getY(i) < 0) q.setY(i, q.getY(i) * bulge); g.computeVertexNormals(); return g; };
      const heart = new THREE.Mesh(dome(0.72, 0.12), new THREE.MeshPhongMaterial({ color: dark, emissive: c, emissiveIntensity: 0.25, transparent: true, opacity: 0.75 }));
      heart.position.y = 3;
      const shell = new THREE.Mesh(dome(1, 0.08), new THREE.MeshPhongMaterial({ color: c, emissive: c, emissiveIntensity: 0.16, shininess: 150, specular: 0xffffff, transparent: true, opacity: 0.78 }));
      const rim = new THREE.Mesh(shell.geometry, new THREE.ShaderMaterial({
        uniforms: { c: { value: c.clone().lerp(new THREE.Color(0xffffff), 0.6) }, k: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: 'varying float f; void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * normal); f = pow(1.0 - abs(dot(n, normalize(-v.xyz))), 2.2); gl_Position = projectionMatrix * v; }',
        fragmentShader: 'uniform vec3 c; uniform float k; varying float f; void main() { gl_FragColor = vec4(c, f * 0.75 * k); \n#include <colorspace_fragment>\n}',
      }));
      heart.renderOrder = 2; shell.renderOrder = 3; rim.renderOrder = 4;
      const bubbles = new THREE.Mesh(merge([[-20, 14, 26, 3], [22, 10, 24, 2.2], [-8, 38, 18, 2], [27, 24, 12, 2.6]].map((q) => tint(ball(q[3], q[0], q[1], q[2]), 0xffffff))), K.flat({ transparent: true, opacity: 0.5 })); bubbles.renderOrder = 2;
      const shine = new THREE.Mesh(merge([tint(ball(7).scale(1.4, 0.7, 0.4).rotateZ(0.6).translate(-21, 35, 27), 0xffffff), tint(ball(2.6, -8, 42, 26), 0xffffff)]), K.flat({ transparent: true, opacity: 0.8 })); shine.renderOrder = 5;

      // Face: everything sits on the front of the dome.
      const face = new THREE.Group(), flat = (color) => new THREE.MeshBasicMaterial({ color, transparent: true }), on = (x, y) => Math.sqrt(Math.max(0, R * R - x * x - y * y));
      const side = p.seat === 0 ? 1 : -1, fx = side * R * 0.14, ey = R * 0.5, mats = [flat(0xffffff), flat(INK), flat(0x5a1630), flat(0xff7896)];
      const arc = (rad, tube, a) => new THREE.TorusGeometry(rad, tube, 7, 18, a);
      const eyes = [-1, 1].map((s) => {
        const x = fx + s * R * 0.26, g = new THREE.Group(); g.position.set(x, ey, on(x, ey) - 2);
        const white = new THREE.Mesh(new THREE.SphereGeometry(R * 0.17, 16, 12).scale(1, 1.18, 0.55), mats[0]), pupil = new THREE.Group();
        pupil.add(new THREE.Mesh(new THREE.SphereGeometry(R * 0.092, 14, 10).scale(1, 1, 0.5), mats[1]), new THREE.Mesh(new THREE.SphereGeometry(R * 0.03, 8, 6).translate(-R * 0.03, R * 0.035, R * 0.04), mats[0]));
        const happy = new THREE.Mesh(arc(R * 0.11, 1.7, Math.PI * 0.8).rotateZ(Math.PI * 0.1).translate(0, -R * 0.05, 4), mats[1]);
        const brow = new THREE.Mesh(rod([-s * R * 0.13, R * 0.27, 5], [s * R * 0.12, R * 0.17, 5], 1.4), mats[1]);
        g.add(white, pupil, happy, brow); face.add(g); return { g, white, pupil, happy, brow };
      });
      const mz = on(fx, R * 0.25) + 1, mouth = {};
      mouth.calm = new THREE.Mesh(arc(R * 0.09, 1.4, Math.PI * 0.76).rotateZ(Math.PI * 1.12), mats[1]);
      mouth.sad = new THREE.Mesh(arc(R * 0.09, 1.4, Math.PI * 0.7).rotateZ(Math.PI * 0.15).translate(0, -R * 0.1, 0), mats[1]);
      mouth.close = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10).scale(R * 0.055, R * 0.075, 2), mats[2]);
      mouth.happy = new THREE.Mesh(new THREE.CircleGeometry(R * 0.135, 20, Math.PI, Math.PI).translate(0, R * 0.03, 1), mats[2]);
      Object.values(mouth).forEach((m) => { m.position.set(fx, R * 0.27, mz); face.add(m); });
      [-1, 1].forEach((s) => { const x = fx + s * R * 0.36, m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8).scale(R * 0.1, R * 0.055, 2), mats[3]); m.position.set(x, R * 0.3, on(x, R * 0.3) - 0.5); face.add(m); });
      face.traverse((o) => { o.renderOrder = 6; });
      body.add(heart, bubbles, shell, rim, shine, face); root.add(body); this.live.add(root);
      const blot = this._blot(); this.live.add(blot);
      return { root, body, heart, shell, rim, eyes, mouth, mats, blot, shine };
    }

    draw(r, rect, bx, by, spin) {
      const w = r.world, t = r.time;
      if (w !== this.world) this._reset(r);
      this.front(rect, { dist: 1.7 * r.W / (rect.x1 - rect.x0), eye: EYE, far: 3.2 * r.W + 1200 });
      this._sky(rect);
      this.wave.offset.set(Math.sin(t * 0.25) * 0.03, -t * 0.02);
      this.foam.position.z = -400 + Math.sin(t * 0.9) * 9;
      r.clouds.forEach((c, i) => { this.clouds[i].position.set(c.x, c.y, -60); });

      w.blobs.forEach((p, i) => {
        const b = this.blob[i], q = r.fx[i].pose; if (!q) return;
        const on = q.dim ? 0.5 : 1, mood = q.mood;
        b.root.position.set(q.x, q.Y, 0); b.body.rotation.z = Math.atan(q.lean); b.body.scale.set(q.sx, q.sy, q.sx);
        b.heart.position.y = 3 + Math.sin(t * 3 + i) * 1.4; b.heart.scale.setScalar(1 + Math.sin(t * 2.6 + i * 2) * 0.02);
        b.shell.material.opacity = 0.78 * on; b.heart.material.opacity = 0.75 * on; b.rim.material.uniforms.k.value = on; b.mats.forEach((m) => { m.opacity = on; });
        b.eyes.forEach((e) => {
          const happy = mood === 'happy';
          e.white.visible = e.pupil.visible = !happy; e.happy.visible = happy; e.brow.visible = mood === 'sad';
          e.white.scale.y = e.pupil.scale.y = q.blink ? 0.12 : 1;
          e.pupil.position.set(q.lookX * R * 0.08, q.lookY * R * 0.09, R * 0.07);
        });
        const m = mood === 'happy' || mood === 'sad' ? mood : q.close ? 'close' : 'calm';
        Object.keys(b.mouth).forEach((k) => { b.mouth[k].visible = k === m; });
        const k = K.clamp(1 - q.Y / 160, 0.35, 1);
        b.blot.position.set(q.x, 1.4, 0); b.blot.scale.set(R * 3.1 * k, 1, R * 2.3 * k); b.blot.material.opacity = 0.62 * k;
      });

      this.ball.position.set(bx, by, 0); this.ball.rotation.z = -spin;
      // Straight down, so the shadow shows where the ball will land.
      const k = K.clamp(1 - by / 300, 0.2, 1);
      this.ballBlot.position.set(bx, 1.6, 0); this.ballBlot.scale.set(BR * 4.2 * k, 1, BR * 4.2 * k); this.ballBlot.material.opacity = 0.75 * k;
      this.present();
    }
  }
  // ---- The lobby shows players as the very same model (see /shared/3d/stage3d.js) ----
  BlobBall3D.figure = (p) => {
    const a = BlobBall3D.prototype._jelly.call({ live: { add() {} }, _blot: () => new THREE.Group() }, { color: p.color, seat: 0 }), holder = new THREE.Group(), body = new THREE.Group();
    a.eyes.forEach((e) => { e.happy.visible = e.brow.visible = false; e.pupil.position.z = R * 0.085; }); Object.keys(a.mouth).forEach((n) => { a.mouth[n].visible = n === 'calm'; });
    a.root.scale.setScalar(1.6 / R); body.add(a.root); holder.add(body);
    return { root: holder, body, head: new THREE.Group(), tall: 1.9, wide: 1.05, tick(t, q) { const win = !!q.party; a.eyes.forEach((e) => { e.happy.visible = win; e.white.visible = e.pupil.visible = !win; }); a.mouth.calm.visible = !win; a.mouth.happy.visible = win; } };
  };

  global.BlobBall3D = BlobBall3D;
})(window);
