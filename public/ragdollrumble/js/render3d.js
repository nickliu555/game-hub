/* Ragdoll Rumble — 3D view.
 *
 * Draws the stage (stages3d.js), items and fighters with Three.js on a canvas
 * underneath the 2D one; render.js still owns the camera, the effects and the
 * name tags and paints them on top. Physics stays flat: everything happens on
 * the z = 0 plane, and depth here is only for show.
 *
 * The camera looks straight down -z with a shifted lens (like a view camera),
 * so it can sit high enough to see the tops of platforms while the z = 0 plane
 * still maps to exactly the same pixels as the flat view.
 *
 * Engine y points down, Three's points up, so y and angles are negated.
 */
(function (global) {
  'use strict';

  const THREE = global.THREE, NM = global.RagdollRumble, ST = global.RagdollRumbleStages3D;
  if (!THREE || !ST) return;
  const { tint, merge, lathe, taper, ball, box, canvasTex, rng } = ST.kit;

  const OUTLINE = 0x1a0d05, OUTLINE_W = 0.036;
  const WOOD = 0xE8B679, CREAM = 0xFFF3DC;
  const HX = 0.31, HY = 0.355, HZ = 0.31;  // head radii
  const YAW = 1.0;                         // how far a fighter turns from the camera toward its opponent
  const WEAPON_Z = 0.36;                   // two-handed weapons are held in front of the chest
  const SOLE = 0.11;                       // the physics legs end at the ankle; lift bodies so shoes rest on the floor
  const SHOULDER_W = 0.31, HIP_W = 0.14;
  const WAIST = 0.1;                       // the waist ball sits this far below the torso's center
  const UA = 2 * NM.UA_HH, FA = 2 * NM.FA_HH, TH = 2 * NM.TH_HH, SH = 2 * NM.SH_HH;   // limb lengths
  const DOWN = new THREE.Vector3(0, -1, 0);
  const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
  const lerp = (a, b, k) => a + (b - a) * k;

  // ---------------- Wood ----------------
  /**
   * Long wavy grain running down the length of a piece, with the odd knot. It's
   * near-white, so it multiplies the vertex colors; the left edge stays blank
   * for painted parts.
   */
  const grainTex = () => canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
    const q = rng(11);
    for (let i = 0; i < 34; i++) {
      const x = 24 + q() * (w - 48), b = (q() - 0.5) * 22;
      ctx.strokeStyle = 'rgba(' + (q() < 0.5 ? '96,46,14' : '140,78,30') + ',' + (0.16 + q() * 0.36).toFixed(2) + ')';
      ctx.lineWidth = 1 + q() * 3.2;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.bezierCurveTo(x + b, h * 0.3, x - b, h * 0.7, x, h); ctx.stroke();
    }
    [[70, 90], [176, 190]].forEach((k) => { for (let i = 4; i > 0; i--) { ctx.strokeStyle = 'rgba(96,46,14,0.5)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(k[0], k[1], i * 2.6, i * 5, 0.1, 0, Math.PI * 2); ctx.stroke(); } });
  }, true);
  /** Glossy paint over the wood: same as tint, but without the grain. */
  function paint(geo, color, dim) { const g = tint(geo, color, dim); g.attributes.uv.array.fill(0.01); return g; }
  /** A lathe-turned limb piece hanging from y = 0 to -len, cut short at both ends to leave room for the ball joints. */
  function turned(len, r0, rm, r1) {
    const g = 0.055;
    return lathe([[0, -len + g], [r1 * 0.75, -len + g], [r1, -len + g + 0.025], [(r1 + rm) / 2, -len * 0.74], [rm, -len * 0.5], [rm * 0.96, -len * 0.34], [r0, -g - 0.025], [r0 * 0.75, -g], [0, -g]], 14);
  }
  /** Wooden egg: a sphere narrowed toward the chin. */
  function egg(geo, k) {
    geo.scale(HX * k, HY * k, HZ * k);
    const q = geo.attributes.position;
    for (let i = 0; i < q.count; i++) { const y = Math.min(0, q.getY(i) / HY), t = 1 - 0.3 * y * y; q.setX(i, q.getX(i) * t); q.setZ(i, q.getZ(i) * t); }
    return geo.translate(0, HY + 0.02, 0);
  }

  /**
   * A face painted on the wood, looking straight out, with a hinged marionette
   * jaw. Knocked limp the eyes are X's; open to a grab they're spirals.
   */
  function faceTex(mood, spin) {
    return canvasTex(256, 256, (ctx, w) => {
      ctx.translate(w / 2, w / 2); ctx.scale(w / 2, w / 2);
      ctx.lineCap = ctx.lineJoin = 'round';
      const INK = '#2a1206', eyes = [-0.33, 0.33], ey = 0.04;
      const line = (pts, lw, col) => { ctx.strokeStyle = col || INK; ctx.lineWidth = lw; ctx.beginPath(); pts.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.stroke(); };
      const oval = (x, y, a, b, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, a, b, 0, 0, Math.PI * 2); ctx.fill(); };
      // Rosy painted cheeks, and the two saw cuts of a puppet's jaw.
      [-0.5, 0.5].forEach((x) => oval(x, 0.32, 0.13, 0.1, 'rgba(214,68,48,0.55)'));
      [-0.27, 0.27].forEach((x) => line([[x, 0.42], [x * 0.93, 0.95]], 0.028, 'rgba(60,26,8,0.8)'));
      eyes.forEach((x, i) => {
        if (mood === 'limp') {
          line([[x - 0.13, ey - 0.14], [x + 0.13, ey + 0.14]], 0.08); line([[x + 0.13, ey - 0.14], [x - 0.13, ey + 0.14]], 0.08);
        } else if (mood === 'dazed') {
          oval(x, ey, 0.22, 0.23, INK); oval(x, ey, 0.185, 0.195, '#fff6e2');
          const pts = [];
          for (let k = 0; k <= 44; k++) { const u = k / 44, a = u * Math.PI * 4.5 + (i ? spin : -spin); pts.push([x + Math.cos(a) * 0.16 * u, ey + Math.sin(a) * 0.17 * u]); }
          line(pts, 0.034);
        } else {
          oval(x, ey, 0.155, 0.2, INK); oval(x, ey, 0.125, 0.168, '#fff6e2'); oval(x, ey + 0.02, 0.095, 0.135, INK); oval(x - 0.035, ey - 0.045, 0.034, 0.042, '#ffffff');
        }
      });
      if (mood === 'angry') { line([[-0.58, -0.34], [-0.15, -0.15]], 0.085); line([[0.58, -0.34], [0.15, -0.15]], 0.085); }
      else if (mood === 'calm') eyes.forEach((x) => line([[x - 0.13, -0.27], [x, -0.32], [x + 0.13, -0.27]], 0.05));
      if (mood === 'calm') { const m = []; for (let k = 0; k <= 10; k++) { const u = k / 5 - 1; m.push([u * 0.25, 0.6 - u * u * 0.1]); } line(m, 0.05); }
      else if (mood === 'angry') { ctx.fillStyle = INK; ctx.fillRect(-0.25, 0.48, 0.5, 0.17); ctx.fillStyle = '#fff6e2'; for (let k = 0; k < 4; k++) ctx.fillRect(-0.225 + k * 0.115, 0.505, 0.1, 0.12); }
      else oval(0, 0.58, 0.1, 0.12, INK);
    });
  }

  // ---------------- Materials ----------------
  /** Dark hull pushed out along the normals and seen from inside = a cartoon outline. */
  function outlineMat() {
    const m = new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide, fog: false });
    m.userData.w = { value: OUTLINE_W };
    m.onBeforeCompile = (sh) => {
      sh.uniforms.outlineW = m.userData.w;
      sh.vertexShader = 'uniform float outlineW;\n' + sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normalize(normal) * outlineW;');
    };
    return m;
  }

  // ---------------- Floppiness ----------------
  /**
   * A point on a spring: it gets left behind when its anchor moves, swings past
   * and settles. Returns the offset to add to the anchor.
   */
  class Jelly {
    constructor(gain, stiff, damp, max) { this.g = gain; this.k = stiff; this.c = damp; this.m = max; this.x = this.y = this.vx = this.vy = 0; this.px = null; }
    step(x, y, dt, loose) {
      if (this.px !== null && dt > 0) {
        this.x -= clamp(x - this.px, -0.5, 0.5) * this.g * loose; this.y -= clamp(y - this.py, -0.5, 0.5) * this.g * loose;
        const h = Math.min(dt, 0.04);
        this.vx += (-this.k * this.x - this.c * this.vx) * h; this.vy += (-this.k * this.y - this.c * this.vy) * h;
        this.x += this.vx * h; this.y += this.vy * h;
        const l = Math.hypot(this.x, this.y), m = this.m * loose;
        if (l > m) { const s = l > 0 ? m / l : 0; this.x *= s; this.y *= s; this.vx *= 0.6; this.vy *= 0.6; }
      }
      this.px = x; this.py = y;
      return this;
    }
  }

  class View3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      this.lost = false;
      canvas.addEventListener('webglcontextlost', () => { this.lost = true; });
      canvas.addEventListener('webglcontextrestored', () => { this.lost = false; });
      this.camera = new THREE.PerspectiveCamera();
      this.scene = new THREE.Scene();
      this.scene.fog = new THREE.Fog(0, 40, 140);
      this.hemi = new THREE.HemisphereLight(); this.key = new THREE.DirectionalLight(); this.rim = new THREE.DirectionalLight();
      this.key.position.set(-7, 13, 12); this.rim.position.set(9, 7, -10);
      this.scene.add(this.hemi, this.key, this.rim);
      this.stages = {};
      this.stageId = null;

      this.ramp = new THREE.DataTexture(new Uint8Array([120, 195, 255]), 3, 1, THREE.RedFormat);
      this.ramp.minFilter = this.ramp.magFilter = THREE.NearestFilter; this.ramp.needsUpdate = true;
      this.grain = grainTex();
      this.faces = { calm: faceTex('calm'), angry: faceTex('angry'), limp: faceTex('limp'), dazed: [] };
      for (let i = 0; i < 8; i++) this.faces.dazed.push(faceTex('dazed', i / 8 * Math.PI * 2));
      this.itemMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: this.ramp });
      this.rockMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
      this.itemLine = outlineMat();
      this.shadowGeo = new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2);
      this.glowMat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, map: canvasTex(64, 64, (ctx) => {
        const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
        g.addColorStop(0, 'rgba(255,225,79,0.6)'); g.addColorStop(1, 'rgba(255,225,79,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
      }) });
      this.actors = new Map();
      this.items = new Map();
      this.world = null;
      this._weapons();
    }

    supports(stageId) { return !this.lost && !!ST.BUILD[stageId]; }

    /** A mesh with its outline hull as a child. */
    _solid(geo, mat, line) {
      const m = new THREE.Mesh(geo, mat);
      m.add(new THREE.Mesh(geo, line));
      return m;
    }

    // ---------------- Stage ----------------
    /** Swap in a stage (built the first time it's played) with its own sky, haze and light. */
    _setStage(id) {
      if (this.stageId) this.stages[this.stageId].group.visible = false;
      let s = this.stages[id];
      if (!s) { s = this.stages[id] = ST.BUILD[id](NM.STAGES[id]); this.scene.add(s.group); }
      s.group.visible = true;
      const l = s.lights;
      this.hemi.color.set(l.sky); this.hemi.groundColor.set(l.ground); this.hemi.intensity = l.hemi;
      this.key.color.set(l.key); this.key.intensity = l.keyI;
      this.rim.color.set(l.rim); this.rim.intensity = l.rimI;
      this.scene.background = s.sky; this.scene.fog.color.set(s.fog);
      this.stageId = id;
    }

    // ---------------- Items ----------------
    _weapons() {
      const L = NM.BAT_LEN, S = NM.SPEAR_LEN, neck = -S + 0.5, R = NM.ITEM_R;
      this.geo = {
        bat: tint(lathe([[0, -L], [0.08, -L + 0.01], [0.125, -L + 0.06], [0.14, -L + 0.2], [0.13, -L + 0.45], [0.085, -L * 0.45], [0.05, -L * 0.3], [0.046, -0.02], [0.085, 0], [0.09, 0.04], [0.05, 0.075], [0, 0.08]], 16),
          (x, y) => y < 0 && y > -0.38 ? 0x2b2b33 : y >= 0 ? 0x7a4e22 : 0xd9a05c),
        spear: merge([
          tint(taper(0.042, 0.042, NM.SPEAR_BUTT - neck).translate(0, NM.SPEAR_BUTT, 0), 0xc98d4c),
          tint(new THREE.CylinderGeometry(0.05, 0.05, 0.28, 10), 0x2b2b33),
          tint(lathe([[0, neck - 0.02], [0.13, neck + 0.02], [0.1, neck + 0.16], [0.03, neck + 0.24]], 12), 0xe23b3b),
          tint(lathe([[0, -S], [0.075, -S + 0.12], [0.14, -S + 0.32], [0.05, neck + 0.02]], 12).scale(1, 1, 0.45), (x) => x > 0 ? 0xc3ccd8 : 0xf4f8ff),
        ]),
        rock: (() => {
          const g = new THREE.IcosahedronGeometry(R, 1), p = g.attributes.position, n = g.attributes.normal;
          for (let i = 0; i < p.count; i++) {
            const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
            n.setXYZ(i, v.x, v.y, v.z);
            const k = 0.9 + 0.14 * Math.sin(v.x * 7.1 + v.y * 3.3) * Math.cos(v.z * 5.7 + v.y * 4.1);
            p.setXYZ(i, v.x * R * k * 1.08, v.y * R * k * 0.95, v.z * R * k);
          }
          return tint(g, 0xa49d90);
        })(),
        glove: this._gloveGeo(0xffffff),
      };
    }

    /** A boxing glove, wrist at the origin and knuckles toward -y. */
    _gloveGeo(cuff) {
      return merge([
        tint(ball(0.22).scale(0.95, 1.1, 0.92).translate(0, -0.2, 0), 0xe03131),
        tint(ball(0.095).scale(0.9, 1.4, 0.9).translate(0.05, -0.15, 0.18), 0xc42626),
        tint(new THREE.CylinderGeometry(0.125, 0.135, 0.12, 14).translate(0, -0.01, 0), cuff),
      ]);
    }

    _itemMesh(type) { return this._solid(this.geo[type], type === 'rock' ? this.rockMat : this.itemMat, this.itemLine); }

    _drawItems(r) {
      const list = this.world.itemList, t = r.t, seen = new Set();
      list.forEach((it, i) => {
        if (!it.body) return;
        seen.add(it);
        let g = this.items.get(it);
        if (!g) {
          g = new THREE.Group();
          const m = this._itemMesh(it.type);
          if (it.type === 'bat' || it.type === 'spear') {
            const k = it.type === 'bat' ? 0.78 : 0.62, mid = it.type === 'bat' ? NM.BAT_LEN / 2 : (NM.SPEAR_LEN - NM.SPEAR_BUTT) / 2;
            m.scale.setScalar(k);
            m.rotation.z = -1.15 + Math.PI;
            m.position.set(-Math.sin(1.15) * mid * k, -Math.cos(1.15) * mid * k, 0);
          }
          g.userData.glow = new THREE.Sprite(this.glowMat);
          g.userData.glow.scale.setScalar(NM.ITEM_R * 5);
          g.userData.glow.position.z = -0.6;
          g.add(m, g.userData.glow);
          this.scene.add(g);
          this.items.set(it, g);
        }
        const p = it.body.getPosition(), lying = it.state === 'ground';
        g.visible = !(lying && it.age > 11 && Math.floor(t * 8) % 2);
        g.userData.glow.visible = lying;
        g.position.set(p.x, -p.y + (lying && !r.reduced ? 0.08 + 0.05 * Math.sin(t * 3 + i * 1.7) : 0), 0);
        if (lying) g.rotation.set(0, r.reduced ? 0.4 : Math.sin(t * 1.3 + i) * 0.7, 0);
        else g.rotation.set(0, 0, -it.body.getAngle());
      });
      this.items.forEach((g, it) => { if (!seen.has(it)) { this.scene.remove(g); this.items.delete(it); } });
    }

    // ---------------- Fighters ----------------
    /**
     * One wooden doll, like an artist's mannequin: separate carved pieces
     * strung together on big ball joints in the team color.
     */
    _actor(p) {
      const team = new THREE.Color(p.color).getHex(), line = outlineMat();
      const mat = new THREE.MeshPhongMaterial({ vertexColors: true, map: this.grain, shininess: 42, specular: 0x5a4a38, emissive: 0xffffff, emissiveIntensity: 0 });
      const root = new THREE.Group(), geos = [];
      const add = (geo, parent) => { const m = this._solid(geo, mat, line); geos.push(geo); (parent || root).add(m); return m; };
      const a = { root, mat, line, geos, s: p.facing, twist: 0, loose: 0 };

      // Chest and pelvis are two blocks that rock on the waist ball (their origin).
      const rib = [[0, 0.05], [0.1, 0.055], [0.15, 0.08], [0.195, 0.17], [0.245, 0.29], [0.28, 0.4], [0.268, 0.48], [0.2, 0.54], [0.1, 0.565], [0, 0.57]];
      const at = (y) => { for (let i = 1; i < rib.length; i++) if (rib[i][1] >= y) { const A = rib[i - 1], B = rib[i]; return A[0] + (B[0] - A[0]) * (y - A[1]) / (B[1] - A[1]); } return 0; };
      const band = (y0, y1) => paint(lathe([[at(y0) - 0.03, y0 - 0.004], [at(y0) + 0.008, y0], [at(y1) + 0.008, y1], [at(y1) - 0.03, y1 + 0.004]], 20).scale(1, 1, 0.72), team);
      a.chest = add(merge([tint(lathe(rib, 20).scale(1, 1, 0.72), WOOD), band(0.24, 0.34), band(0.375, 0.405), tint(taper(0.06, 0.066, 0.1).translate(0, 0.63, 0), WOOD, 0.9), paint(ball(0.078, 0, 0.61, 0), team)]));
      a.pelvis = add(merge([
        tint(lathe([[0, -0.42], [0.1, -0.41], [0.175, -0.37], [0.205, -0.29], [0.19, -0.2], [0.135, -0.12], [0.07, -0.085], [0, -0.08]], 18).scale(1, 1, 0.8), WOOD),
        paint(ball(0.128), team),
      ]));

      // Head on a neck peg (its origin), so it can loll about.
      const hy = HY + 0.02 + HY * 0.5, br = HX * Math.sqrt(1 - 0.25);
      a.head = add(merge([
        tint(egg(new THREE.SphereGeometry(1, 24, 18), 1), WOOD),
        tint(taper(0.058, 0.05, 0.1, 10).rotateX(-Math.PI / 2).translate(0, HY - 0.02, HZ * 0.93), WOOD, 0.86),
        paint(lathe([[br - 0.02, hy - 0.068], [br + 0.04, hy - 0.055], [br - 0.012, hy + 0.055], [br - 0.09, hy + 0.066]], 26), team),
        paint(ball(0.062).translate(0, hy, -br * 1.02), team),
      ]));
      const fg = egg(new THREE.SphereGeometry(1, 24, 18, 0, Math.PI, 0.3, Math.PI - 0.6), 1.015), fp = fg.attributes.position;
      for (let i = 0; i < fp.count; i++) fg.attributes.uv.setXY(i, (fp.getX(i) / HX + 1) / 2, ((fp.getY(i) - HY - 0.02) / HY + 1) / 2);
      geos.push(fg);
      a.face = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ map: this.faces.calm, transparent: true, depthWrite: false }));
      a.head.add(a.face);
      a.tails = [0.05, -0.03].map((y, i) => {
        const m = add(paint(taper(0.055, 0.035, i ? 0.32 : 0.42).scale(1, 1, 0.35), team), a.head);
        m.position.set(0, hy + y, -br * 1.02);
        return m;
      });

      const side = (dim) => ({
        ua: add(merge([tint(turned(UA, 0.07, 0.098, 0.062), WOOD, dim), paint(ball(0.115), team, dim)])),
        fa: add(merge([
          tint(turned(FA, 0.06, 0.084, 0.05), WOOD, dim), paint(ball(0.086), team, dim),
          tint(ball(0.1).scale(0.92, 1.2, 0.62).translate(0, -FA - 0.07, 0), WOOD, dim),
          tint(ball(0.04).scale(1, 1.7, 1).rotateZ(-0.35).translate(0.085, -FA - 0.045, 0.02), WOOD, dim),
          paint(ball(0.06, 0, -FA + 0.02, 0), team, dim),
        ])),
        th: add(merge([tint(turned(TH, 0.09, 0.128, 0.078), WOOD, dim), paint(ball(0.122), team, dim)])),
        sh: add(merge([tint(turned(SH, 0.074, 0.102, 0.055), WOOD, dim), paint(ball(0.098), team, dim), paint(ball(0.068, 0, -SH + 0.01, 0), team, dim)])),
        // A carved wooden shoe: painted upper on a bare sole.
        shoe: add(merge([
          paint(ball(0.11).scale(1.75, 0.95, 1.02).translate(0.062, 0, 0), team, dim),
          tint(new THREE.CapsuleGeometry(0.114, 0.17, 4, 12).rotateZ(Math.PI / 2).scale(1, 0.36, 1).translate(0.062, -0.074, 0), WOOD, dim * 0.8),
          paint(ball(0.03).scale(1, 0.6, 2.2).translate(0.1, 0.088, 0), CREAM, dim),
        ])),
        glove: add(this._gloveGeo(team)),
        je: new Jelly(0.8, 130, 6, 0.3), jh: new Jelly(0.7, 100, 5, 0.32), jk: new Jelly(0.5, 170, 8, 0.15), jf: new Jelly(0.6, 120, 6, 0.24),
      });
      a.F = side(1); a.B = side(0.84);
      a.jHead = new Jelly(0.55, 85, 4.5, 0.3); a.jChest = new Jelly(0.45, 110, 5.5, 0.25);

      a.held = {};
      ['bat', 'spear', 'rock'].forEach((type) => { const m = a.held[type] = this._itemMesh(type); m.visible = false; root.add(m); });
      a.shadow = new THREE.Mesh(this.shadowGeo, new THREE.MeshBasicMaterial({ color: 0x120c22, transparent: true, opacity: 0.4, depthWrite: false }));
      this.scene.add(root, a.shadow);
      return a;
    }

    _dropActor(a) {
      this.scene.remove(a.root, a.shadow);
      a.geos.forEach((g) => g.dispose());
      [a.mat, a.line, a.face.material, a.shadow.material].forEach((m) => m.dispose());
    }

    /** Hang a limb piece or a held weapon from A so it ends at B. */
    _span(m, ax, ay, az, bx, by, bz, rest) {
      const d = this._v || (this._v = new THREE.Vector3());
      d.set(bx - ax, by - ay, bz - az);
      const l = d.length() || 1e-6;
      m.position.set(ax, ay, az);
      m.quaternion.setFromUnitVectors(DOWN, d.divideScalar(l));
      m.scale.y = clamp(l / rest, 0.6, 1.6);
    }

    _pose(a, p, r, dt, open) {
      const P = p.parts, V = global.planck.Vec2, f = p.facing, t = r.t, seat = p.seat || 0;
      const seg = (b, hh) => { const c = b.getPosition(), an = b.getAngle(), sx = -Math.sin(an) * hh, sy = Math.cos(an) * hh; return [c.x - sx, -(c.y - sy), c.x + sx, -(c.y + sy)]; };
      const at = p.attack, an = p.anim, limp = p.tumble || !!p.grabbedBy, vel = P.torso.getLinearVelocity();
      const calm = r.reduced ? 0.35 : 1;

      // Turn to face the other way through the camera, and wind the shoulders
      // into each blow (the physics can only lean).
      a.s += clamp(f - a.s, -dt * 13, dt * 13);
      let twist = p.grounded ? 0.2 * Math.sin(p.walkPh) : 0;
      if (at && an) {
        if (an.bat || an.spear) { const k = clamp((at.t - at.spec.t0) / (at.spec.t1 - at.spec.t0), 0, 1); twist = lerp(-0.65, 0.4, k); }
        else if (an.fist && !an.kick) twist = (an.armB ? -0.5 : 0.5) * (an.ext || 0);
      } else if (p.charge >= 0) twist = -0.55;
      a.twist += (twist - a.twist) * Math.min(1, dt * 24);
      const yaw = a.s * YAW + f * a.twist, ay = Math.abs(a.s) * YAW + a.twist;

      // Body: the pelvis goes with the physics, while the chest rocks loosely on
      // the waist ball, trailing behind every move.
      const ta = P.torso.getAngle(), wp = P.torso.getWorldPoint(V(0, WAIST)), wx = wp.x, wy = -wp.y, ct = Math.cos(ta), st = Math.sin(ta);
      const jc = a.jChest.step(wx, wy, dt, calm);
      const ca = -ta + clamp(-jc.x * 1.7, -0.42, 0.42) + calm * (0.045 * Math.sin(t * 1.9 + seat * 2.1) + (limp ? 0.16 * Math.sin(t * 6 + seat) : 0)), cc = Math.cos(ca), cs = Math.sin(ca);
      a.pelvis.position.set(wx, wy, 0); a.pelvis.rotation.set(0, a.s * YAW * 0.9 - f * a.twist * 0.4, -ta, 'ZYX');
      a.chest.position.set(wx, wy, 0); a.chest.rotation.set(0, yaw, ca, 'ZYX');

      // Head: heavy, on a loose neck. It lolls when idle and whips about when hit.
      const nx = wx - 0.62 * cs, ny = wy + 0.62 * cc, ha = P.head.getAngle(), jn = a.jHead.step(nx, ny, dt, calm);
      const loll = calm * (0.09 * Math.sin(t * 1.4 + seat * 1.7) + (limp ? 0.35 * Math.sin(t * 5 + seat) : 0));
      a.head.position.set(nx, ny, 0);
      a.head.rotation.set(clamp(jn.y * 0.9, -0.3, 0.3) + 0.04, a.s * 0.7, clamp(-ha - 0.08 * a.s + loll - jn.x * 2.4, -1.1, 1.1), 'ZYX');
      const spd = Math.min(1, Math.hypot(vel.x, vel.y) * 0.07);
      a.tails.forEach((m, i) => { m.rotation.set(0.55 + spd * 0.85 + Math.sin(t * 10 + seat + i * 1.3) * 0.13, 0, (i ? -0.16 : 0.12) + Math.sin(t * 7 + i) * 0.06); });

      // Arms dangle from the shoulders unless they're busy: anything with a
      // hitbox or a grip goes exactly where the physics says, at once.
      const busy = !!at || p.charge >= 0 || !!p.item || !!p.grabbing || p.gloveT > 0;
      const dangle = !busy && p.grounded && !p.crouch && !limp ? 1 : 0;
      a.loose += (dangle - a.loose) * Math.min(1, dt * (dangle ? 9 : 45));
      const two = p.bat || p.spear;
      /** Wood doesn't stretch: slide B along the line from A until the piece fits. */
      const fit = (A, B, len) => { const x = B[0] - A[0], y = B[1] - A[1], z = B[2] - A[2], k = len / (Math.hypot(x, y, z) || 1); B[0] = A[0] + x * k; B[1] = A[1] + y * k; B[2] = A[2] + z * k; };
      const arm = (L, w, side) => {
        const ox = -a.s * side * Math.cos(ay) * SHOULDER_W, oz = side * Math.sin(ay) * SHOULDER_W, k = a.loose;
        const punch = at && an && an.fist && !an.kick && (side > 0 ? an.armF : an.armB) ? an.ext || 0 : 0;
        const S = [wx + ox * cc - 0.43 * cs, wy + ox * cs + 0.43 * cc, oz], swing = 0.34 * Math.sin(p.walkPh + (side > 0 ? Math.PI : 0)) * Math.min(1, Math.abs(vel.x) / 4);
        const E = [lerp(w[0] + ox * 0.45, S[0] - a.s * 0.08 + swing * 0.5, k), lerp(w[1], S[1] - 0.4, k), lerp(oz * 0.6 + side * 0.14, oz + side * 0.13, k)];
        const H = [lerp(w[2], S[0] + a.s * 0.08 + swing, k), lerp(w[3], S[1] - 0.78, k), two ? WEAPON_Z : lerp(lerp(side * 0.24, side * 0.05, punch), oz + side * 0.12, k)];
        const je = L.je.step(E[0], E[1], dt, busy ? 0.2 : calm), jh = L.jh.step(H[0], H[1], dt, busy ? 0 : calm);
        E[0] += je.x; E[1] += je.y; H[0] += jh.x; H[1] += jh.y;
        if (!busy) { fit(S, E, UA); fit(E, H, FA); }
        this._span(L.ua, S[0], S[1], S[2], E[0], E[1], E[2], UA);
        this._span(L.fa, E[0], E[1], E[2], H[0], H[1], H[2], FA);
        L.glove.visible = p.gloveT > 0;
        if (L.glove.visible) { L.glove.position.set(H[0], H[1], H[2]); L.glove.quaternion.copy(L.fa.quaternion); }
        return H;
      };
      const hand = arm(a.F, seg(P.faF, NM.FA_HH), 1);
      arm(a.B, seg(P.faB, NM.FA_HH), -1);

      const X = this._x || (this._x = new THREE.Vector3()), Y = this._y || (this._y = new THREE.Vector3()), Z = this._z || (this._z = new THREE.Vector3());
      const M = this._m || (this._m = new THREE.Matrix4()), kick = !!(at && an && an.kick) || (p.charge >= 0 && p.chargeAim && p.chargeAim.y > 0.5);
      const leg = (L, h, s, side) => {
        const ox = -a.s * side * Math.cos(ay) * HIP_W, z0 = side * 0.12, z1 = side * 0.15, free = kick ? 0 : calm;
        const jk = L.jk.step(s[0], s[1], dt, free), jf = L.jf.step(s[2], s[3], dt, p.grounded ? 0 : free);
        const A = [h[0] + ox * ct, h[1] - ox * st, z0], K = [s[0] + ox * 0.5 + jk.x, s[1] + jk.y * 0.5, z1], T = [s[2] + jf.x, s[3] + jf.y, z1];
        if (!kick) { fit(A, K, TH); if (!p.grounded) fit(K, T, SH); }
        this._span(L.th, A[0], A[1], A[2], K[0], K[1], K[2], TH);
        this._span(L.sh, K[0], K[1], K[2], T[0], T[1], T[2], SH);
        // Shoe: square to the shin, toes toward the way they're facing.
        Y.set(K[0] - T[0], K[1] - T[1], 0).normalize();
        if (p.grounded && !kick) { Y.x *= 0.45; Y.normalize(); }
        X.set(Y.y, -Y.x, 0); if (X.x * f < 0) X.negate();
        Z.crossVectors(X, Y);
        L.shoe.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
        L.shoe.rotateY(-f * 0.45);
        L.shoe.position.set(T[0] - Y.x * 0.05, T[1] - Y.y * 0.05, z1);
      };
      leg(a.F, seg(P.thF, NM.TH_HH), seg(P.shF, NM.SH_HH), 1);
      leg(a.B, seg(P.thB, NM.TH_HH), seg(P.shB, NM.SH_HH), -1);

      // Held items. The engine shortens the bat as it sweeps past the camera;
      // here that lost length becomes depth, so it really comes at you.
      a.held.bat.visible = !!p.bat; a.held.spear.visible = !!p.spear;
      if (p.bat) {
        const b = p.bat, l = NM.BAT_LEN, k = Math.min(1, b.len);
        this._span(a.held.bat, b.gx, -b.gy, WEAPON_Z, b.gx + b.dx * k * l, -(b.gy + b.dy * k * l), WEAPON_Z + Math.sqrt(1 - k * k) * l, l);
      }
      if (p.spear) {
        const q = p.spear, l = NM.SPEAR_LEN;
        this._span(a.held.spear, q.gx, -q.gy, WEAPON_Z, q.gx + q.dx * l, -(q.gy + q.dy * l), WEAPON_Z, l);
      }
      const rock = a.held.rock; rock.visible = !!p.item && p.item.type === 'rock';
      if (rock.visible) rock.position.set(hand[0] + f * 0.08, hand[1] - 0.04, hand[2] + 0.12);

      // Face, hit flash and the charging glow (the outline swells and heats up).
      const angry = p.charge >= 0 || (at && at.type !== 'toss');
      a.face.material.map = open ? this.faces.dazed[r.reduced ? 0 : Math.floor(t * 11) % 8] : limp ? this.faces.limp : angry ? this.faces.angry : this.faces.calm;
      a.mat.emissiveIntensity = p.flash > 0 ? 0.85 : 0;
      if (p.charge >= 0) {
        const c = Math.min(1, p.charge / NM.CHARGE_FULL);
        const pulse = p.charge > NM.CHARGE_AUTO - 0.35 ? Math.floor(t * 16) % 2 : 0.5 + 0.5 * Math.sin(t * (14 + 22 * c));
        a.line.color.set(c >= 1 ? 0xffffff : c > 0.5 ? 0xff9a3d : 0xffe14f);
        a.line.userData.w.value = 0.05 + 0.05 * c + 0.03 * pulse;
      } else { a.line.color.set(OUTLINE); a.line.userData.w.value = OUTLINE_W; }

      // Each seat fights on its own sliver of depth, so bodies that overlap in
      // the flat physics don't cut through each other.
      const k = p.charge > 0 && !r.reduced ? 0.02 + 0.05 * Math.min(1, p.charge / NM.CHARGE_FULL) : 0;
      a.root.position.set((Math.random() - 0.5) * k * 2, SOLE + (Math.random() - 0.5) * k, a.z);
    }

    /** A soft blob on whatever floor is underneath, lying along its slope. */
    _shade(a, p) {
      const q = p.parts.torso.getPosition(), V = global.planck.Vec2;
      let y = null, slope = 0;
      this.world.pw.rayCast(V(q.x, q.y), V(q.x, q.y + 16), (fix, point, normal, fraction) => {
        const ud = fix.getUserData();
        if (!ud || (ud.kind !== 'solid' && ud.kind !== 'platform')) return -1;
        y = point.y; slope = Math.atan2(normal.x, -normal.y);
        return fraction;
      });
      a.shadow.visible = y !== null;
      if (y === null) return;
      const up = clamp((y - q.y - NM.STAND_H) / 9, 0, 1), w = 1.45 - 0.6 * up;
      a.shadow.position.set(q.x, -y + 0.025, a.z);
      a.shadow.rotation.z = -slope;
      a.shadow.scale.set(w, 1, w * 0.8);
      a.shadow.material.opacity = 0.45 * (1 - 0.75 * up);
    }

    // ---------------- Frame ----------------
    /** Where the tip of a swinging bat appears on the flat z = 0 plane (engine coordinates). */
    batTip(b) {
      const k = Math.min(1, b.len), l = NM.BAT_LEN, e = this.camera.position, s = e.z / (e.z - WEAPON_Z - Math.sqrt(1 - k * k) * l);
      return { x: e.x + (b.gx + b.dx * k * l - e.x) * s, y: -e.y + (b.gy + b.dy * k * l + e.y) * s };
    }

    draw(r, sx, sy) {
      const w = r.world, c = r.canvas, dt = r._frameDt || 0;
      if (this.stageId !== w.stageId) this._setStage(w.stageId);
      if (this.world !== w) {
        this.world = w;
        this.actors.forEach((a) => this._dropActor(a)); this.actors.clear();
        const n = w.players.length;
        w.players.forEach((p, i) => { const a = this._actor(p); a.z = (i - (n - 1) / 2) * 0.17; this.actors.set(p.id, a); });
      }
      if (this.canvas.width !== c.width || this.canvas.height !== c.height) this.gl.setSize(c.width, c.height, false);

      const cw = r.cam.w, ch = cw * c.height / c.width, D = cw * 1.7, x = r.cam.x + sx, y = -(r.cam.y + sy);
      const lift = 3.5 + D * 0.15 - y, near = D * 0.3, k = near / D, stage = this.stages[this.stageId];
      this.camera.position.set(x, y + lift, D);
      this.camera.projectionMatrix.makePerspective(-cw / 2 * k, cw / 2 * k, (ch / 2 - lift) * k, (-ch / 2 - lift) * k, near, D + 160);
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
      this.scene.fog.near = D + 8; this.scene.fog.far = D + stage.far;

      const open = w.grabbableIds();
      w.players.forEach((p) => {
        const a = this.actors.get(p.id), live = p.alive && !!p.parts;
        a.root.visible = live; a.shadow.visible = live;
        if (live) { this._pose(a, p, r, dt, !!open[p.id]); this._shade(a, p); }
      });
      this._drawItems(r);
      if (stage.update) stage.update(w, r.t, { dt, view: r.view, fog: this.scene.fog });
      this.gl.render(this.scene, this.camera);
    }
  }

  // ---- The lobby shows players as the very same model (see /shared/3d/stage3d.js) ----
  let shelf = null;   // what every lobby doll shares: textures and unused weapon shapes
  function figure(p) {
    if (!shelf) {
      shelf = Object.create(View3D.prototype);
      Object.assign(shelf, { grain: grainTex(), faces: { calm: faceTex('calm'), limp: faceTex('limp') }, itemMat: new THREE.MeshBasicMaterial(), rockMat: new THREE.MeshBasicMaterial(), itemLine: new THREE.MeshBasicMaterial(), shadowGeo: new THREE.BufferGeometry(), scene: { add() {} } });
      [shelf.grain, shelf.faces.calm, shelf.faces.limp].forEach((t) => { t.userData.shared = true; });
      shelf._weapons();
    }
    const a = shelf._actor({ color: p.color, facing: 1 }), hip = SOLE + SH + TH, waist = hip + 0.3, tall = waist + 0.62 + 2 * HY, holder = new THREE.Group(), body = new THREE.Group(), k = 4.3 / tall;
    ['bat', 'spear', 'rock'].forEach((n) => a.root.remove(a.held[n])); a.shadow.material.dispose();
    [a.F, a.B].forEach((L) => a.root.remove(L.glove));
    body.add(a.root); body.scale.setScalar(k); holder.add(body);
    a.chest.position.set(0, waist, 0); a.pelvis.position.set(0, waist, 0); a.head.position.set(0, waist + 0.62, 0);
    [[a.F, 1], [a.B, -1]].forEach(([L, s]) => {
      const x = s * HIP_W; shelf._span(L.th, x, hip, 0, x * 1.15, SOLE + SH, 0.05, TH); shelf._span(L.sh, x * 1.15, SOLE + SH, 0.05, x * 1.2, SOLE, 0, SH);
      L.shoe.position.set(x * 1.2, SOLE, 0); L.shoe.rotation.y = -Math.PI / 2 + s * 0.2;
    });
    return { root: holder, body, head: a.head, headY: 1, tall: 4.4, face: a.face, faces: shelf.faces,
      /** Loose arms that dangle and swing, and go up for a win. */
      tick(t, q) {
        const up = q.party || q.hop ? 1 : 0; a.up = lerp(a.up || 0, up, 0.18);
        [[a.F, 1], [a.B, -1]].forEach(([L, s]) => {
          const S = [s * SHOULDER_W, waist + 0.43], w = Math.sin(t * 1.7 + q.phase + s) * 0.05, an = lerp(0.28 + w, 2.5 + w * 3, a.up), bn = lerp(0.1 + w * 2, 2.9 + w * 4, a.up);
          const E = [S[0] + s * Math.sin(an) * UA, S[1] - Math.cos(an) * UA], H = [E[0] + s * Math.sin(bn) * FA, E[1] - Math.cos(bn) * FA];
          shelf._span(L.ua, S[0], S[1], 0, E[0], E[1], 0.04, UA); shelf._span(L.fa, E[0], E[1], 0.04, H[0], H[1], 0.12, FA);
        });
        a.tails.forEach((m, i) => { m.rotation.set(0.55 + Math.sin(t * 2.4 + i) * 0.12, 0, i ? -0.16 : 0.12); });
      } };
  }

  global.RagdollRumbleRender3D = { View3D, figure };
})(window);
