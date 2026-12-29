/* Game Hub — shared 3D kit (needs /shared/3d/three.min.js first).
 *
 * Every 3D arcade game draws its scene with Three.js on a canvas sitting under
 * the game's own 2D canvas; the 2D one keeps the effects, aim guides and name
 * tags. A game's render3d.js extends Kit3D.View and its render.js calls
 * Kit3D.mount(). When WebGL isn't available mount() returns null and the game
 * simply draws its 2D art.
 *
 * Both cameras use a shifted lens (like a view camera), so the plane the game
 * is played on lands on exactly the same pixels as in 2D:
 *   over()  — looks straight down from south of the board. The floor isn't
 *             distorted at all; anything with height leans up the screen and
 *             shows its front. Game x → X, game y → Z, height → Y.
 *   front() — looks straight at the z = 0 plane from slightly above it.
 * A third, tilted(), is an ordinary camera leaning back from overhead: the board
 * recedes for real, so the 2D canvas has to ask pixel() where things are.
 * The price is that round things smear away from the middle of the view (a ball
 * becomes an egg). View.round() undoes that for balls, characters and pickups;
 * walls and flat discs don't need it.
 */
(function (global) {
  'use strict';

  const THREE = global.THREE;
  if (!THREE) return;

  // ---------------- Geometry ----------------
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
  /** One geometry from several tinted pieces, to keep draw calls low. */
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
  /** Upright cylinder standing on y, radius r0 at the bottom to r1 at the top. */
  const post = (r0, r1, h, x, y, z, seg) => new THREE.CylinderGeometry(r1, r0, h, seg || 10).translate(x, y + h / 2, z);
  /** A straight rod between two points. */
  function rod(a, b, r, seg) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r, r, d.length(), seg || 7);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    return g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  }
  /** A flat polygon (in x, y) pulled out in depth from z0 to z1. */
  const slab = (pts, z0, z1) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1]))), { depth: z1 - z0, bevelEnabled: false }).translate(0, 0, z0);
  /** A box with rounded upright edges and a soft bevel round the top, standing on y = 0. */
  function block(w, h, d, r, bevel) {
    const b = bevel === undefined ? Math.min(w, h) * 0.1 : bevel, x = w / 2 - b, z = d / 2 - b, s = new THREE.Shape();
    r = Math.min(r, x, z);
    s.moveTo(-x + r, -z); s.lineTo(x - r, -z); s.quadraticCurveTo(x, -z, x, -z + r); s.lineTo(x, z - r); s.quadraticCurveTo(x, z, x - r, z);
    s.lineTo(-x + r, z); s.quadraticCurveTo(-x, z, -x, z - r); s.lineTo(-x, -z + r); s.quadraticCurveTo(-x, -z, -x + r, -z);
    return new THREE.ExtrudeGeometry(s, { depth: h - b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 4 }).rotateX(-Math.PI / 2);
  }

  // ---------------- Textures ----------------
  function canvasTex(w, h, paint, repeat) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    paint(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  function rng(seed) { let a = seed; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; }
  let dot = null;
  /** A soft round glow; tint it with the material's color. */
  function dotTex() {
    if (!dot) {
      // Made directly, not on a canvas: Safari leaves colored specks in a canvas's faint edges.
      const N = 128, px = new Uint8Array(N * N * 4).fill(255);
      for (let i = 0; i < N * N; i++) {
        const r = Math.hypot(i % N - 63.5, Math.floor(i / N) - 63.5) / 64;
        px[i * 4 + 3] = 255 * (r < 0.3 ? 1 - r / 0.3 * 0.55 : Math.max(0, 0.45 * (1 - (r - 0.3) / 0.7)));
      }
      dot = new THREE.DataTexture(px, N, N);
      dot.colorSpace = THREE.SRGBColorSpace; dot.generateMipmaps = true;
      dot.minFilter = THREE.LinearMipmapLinearFilter; dot.magFilter = THREE.LinearFilter; dot.needsUpdate = true;
      dot.userData = { shared: true };
    }
    return dot;
  }

  // ---------------- Materials ----------------
  let rampTex = null;
  function ramp() {
    if (!rampTex) {
      rampTex = new THREE.DataTexture(new Uint8Array([125, 200, 255]), 3, 1, THREE.RedFormat);
      rampTex.minFilter = rampTex.magFilter = THREE.NearestFilter; rampTex.needsUpdate = true;
    }
    return rampTex;
  }
  const toon = (o) => new THREE.MeshToonMaterial(Object.assign({ vertexColors: true, gradientMap: ramp() }, o));
  const lam = (o) => new THREE.MeshLambertMaterial(Object.assign({ vertexColors: true }, o));
  const shiny = (o) => new THREE.MeshPhongMaterial(Object.assign({ vertexColors: true, shininess: 60, specular: 0x666666 }, o));
  const flat = (o) => new THREE.MeshBasicMaterial(Object.assign({ vertexColors: true }, o));
  /** Dark hull pushed out along the normals and seen from inside = a cartoon outline. */
  function outline(width, color) {
    const m = new THREE.MeshBasicMaterial({ color: color === undefined ? 0x12101c : color, side: THREE.BackSide });
    m.userData.w = { value: width };
    m.onBeforeCompile = (sh) => {
      sh.uniforms.outlineW = m.userData.w;
      sh.vertexShader = 'uniform float outlineW;\n' + sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normalize(normal) * outlineW;');
    };
    return m;
  }
  /** A mesh that casts a shadow, with its outline hull (if any) as a child. */
  function solid(geo, mat, line) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    if (line) m.add(new THREE.Mesh(geo, line));
    return m;
  }
  function glow(color, size) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.scale.setScalar(size);
    return s;
  }
  /** Free everything under a group (shared textures stay). */
  function wipe(group) {
    group.traverse((o) => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      [].concat(o.material || []).forEach((m) => { if (m.userData.shared) return; if (m.map && !(m.map.userData && m.map.userData.shared)) m.map.dispose(); m.dispose(); });
      if (o.isInstancedMesh) o.dispose();
    });
    group.clear();
  }

  // ---------------- Many of the same thing ----------------
  /** Instanced copies of one mesh, refilled each frame: begin(), add(…)…, end(). */
  class Copies {
    constructor(parent, geo, mat, max, o) {
      o = o || {};
      this.max = max; this.n = 0;
      this.mesh = new THREE.InstancedMesh(geo, mat, max);
      this.mesh.frustumCulled = false; this.mesh.castShadow = !!o.cast; this.mesh.receiveShadow = !!o.receive;
      if (o.order) this.mesh.renderOrder = o.order;
      this.o = new THREE.Object3D(); this.c = new THREE.Color(); this.round = o.round;
      if (o.colors) this.mesh.setColorAt(0, this.c);
      parent.add(this.mesh);
    }
    begin() { this.n = 0; return this; }
    add(x, y, z, sx, sy, sz, ry, color, rx, rz) {
      if (this.n >= this.max) return;
      const o = this.o;
      o.position.set(x, y, z); o.scale.set(sx, sy === undefined ? sx : sy, sz === undefined ? sx : sz); o.rotation.set(rx || 0, ry || 0, rz || 0);
      o.updateMatrix(); if (this.round) this.round.unsmear(o.matrix); this.mesh.setMatrixAt(this.n, o.matrix);
      if (color !== undefined && this.mesh.instanceColor) this.mesh.setColorAt(this.n, color.isColor ? color : this.c.set(color));
      this.n++;
    }
    end() {
      this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }
  /** Reusable objects handed out each frame: begin(), next()…, end() hides the spares. */
  class Pool {
    constructor(parent, make) { this.p = parent; this.make = make; this.list = []; this.n = 0; }
    begin() { this.n = 0; }
    next() {
      if (this.n >= this.list.length) { const o = this.make(); this.list.push(o); this.p.add(o); }
      const o = this.list[this.n++]; o.visible = true; return o;
    }
    end() { for (let i = this.n; i < this.list.length; i++) this.list[i].visible = false; }
  }

  // ---------------- Arenas ----------------
  /**
   * Boards running along a line of floor points. Each layer is
   * [y0, y1, inner, outer, color], measured outward (away from `mid`) from the
   * line, so the inner face sits exactly on the edge the physics uses.
   */
  function boards(pts, mid, layers) {
    const out = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6) continue;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      let nx = (bz - az) / len, nz = -(bx - ax) / len;
      if (nx * (mx - mid[0]) + nz * (mz - mid[1]) < 0) { nx = -nx; nz = -nz; }
      layers.forEach((l) => {
        const t = l[3] - l[2], g = new THREE.BoxGeometry(len + t * 0.5, l[1] - l[0], t).rotateY(-Math.atan2(bz - az, bx - ax));
        out.push(tint(g.translate(mx + nx * (l[2] + t / 2), (l[0] + l[1]) / 2, mz + nz * (l[2] + t / 2)), l[4]));
      });
    }
    return out;
  }
  /** Netting: thin lines across a four-cornered sheet a-b-c-d. */
  function net(quads, step, color, opacity) {
    const v = [];
    quads.forEach(([a, b, c, d]) => {
      const mix = (p, q, k) => p.map((n, i) => n + (q[i] - n) * k), dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      const nu = Math.max(1, Math.round(dist(a, b) / step)), nv = Math.max(1, Math.round(dist(b, c) / step));
      for (let i = 0; i <= nu; i++) v.push(...mix(a, b, i / nu), ...mix(d, c, i / nu));
      for (let i = 0; i <= nv; i++) v.push(...mix(a, d, i / nv), ...mix(b, c, i / nv));
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
  }
  /** Spectators filling a rectangle of floor wherever `free(x, z)` allows. */
  function crowd(view, parent, b, step, free, color) {
    const r = rng(77), spots = [];
    for (let z = b.z0; z <= b.z1; z += step) for (let x = b.x0; x <= b.x1; x += step) {
      const px = x + (r() - 0.5) * step * 0.5, pz = z + (r() - 0.5) * step * 0.4;
      if (free(px, pz)) spots.push([px, pz, r(), r()]);
    }
    const geo = merge([tint(new THREE.SphereGeometry(0.42, 8, 6).scale(1, 0.95, 0.8).translate(0, 0.3, 0), 0xffffff), tint(new THREE.SphereGeometry(0.27, 8, 6).translate(0, 0.86, 0), 0xf0c8a0)]);
    const c = new Copies(parent, geo, lam(), spots.length || 1, { colors: true, round: view });
    view.refit = () => { c.begin(); spots.forEach((s) => c.add(s[0], 0, s[1], step * (0.8 + s[2] * 0.2), step * (0.75 + s[3] * 0.3), step * 0.8, 0, color(s[0], s[1], s[2], s[3]))); c.end(); };
    view._fitAt = null;
    return c.mesh;
  }

  // ---------------- View ----------------
  // Render at most ~1080p worth of pixels; more only costs frames on a 4K TV.
  const MAX_PIXELS = 1920 * 1080 * 1.2;

  const V1 = new THREE.Vector3(), V2 = new THREE.Vector3();
  class View {
    constructor(canvas) {
      this.over2d = canvas;
      const c = this.canvas = document.createElement('canvas');
      c.setAttribute('aria-hidden', 'true');
      this.gl = new THREE.WebGLRenderer({ canvas: c, antialias: true, powerPreference: 'high-performance' });
      this.lost = false;
      c.addEventListener('webglcontextlost', () => { this.lost = true; });
      c.addEventListener('webglcontextrestored', () => { this.lost = false; });
      // Lie exactly under the 2D canvas, whatever the page's layout does with it.
      const host = canvas.parentNode, cs = global.getComputedStyle(canvas);
      if (global.getComputedStyle(host).position === 'static') host.style.position = 'relative';
      if (cs.position === 'static') canvas.style.position = 'relative';
      c.style.cssText = 'position:absolute;pointer-events:none;border-radius:' + cs.borderRadius;
      host.insertBefore(c, canvas);

      this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFShadowMap;
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera();
      this.camera.matrixAutoUpdate = true;
      this.hemi = new THREE.HemisphereLight(0xffffff, 0x777788, 1.8);
      this.sun = new THREE.DirectionalLight(0xffffff, 2);
      this.rim = new THREE.DirectionalLight(0xffffff, 0);
      this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
      this.scene.add(this.hemi, this.sun, this.sun.target, this.rim);
      this.eye = new THREE.Vector3(0, 1, 0);
      this.facing = new THREE.Vector3(0, 1, 0);   // normal of the undistorted plane
      this.quality = 1;
      this._pf = { last: 0, n: 0, slow: 0, best: 1e9 };
      this._css = '';
    }

    /** dir points from the scene toward the sun; game code never moves it afterwards. */
    light(o) {
      this.hemi.color.set(o.sky); this.hemi.groundColor.set(o.ground); this.hemi.intensity = o.hemi;
      this.sun.color.set(o.sun); this.sun.intensity = o.sunI;
      this.rim.color.set(o.rim || 0xffffff); this.rim.intensity = o.rimI || 0;
      this.dir = new THREE.Vector3(...(o.dir || [-0.45, 1, 0.4])).normalize();
      this.rim.position.set(...(o.rimDir || [6, 5, -8]));
      this.sun.castShadow = this.shadows = o.shadows !== false;
    }
    /** Fit the shadow map around the board: centre and half-size in world units. */
    shade(cx, cz, half, y) {
      const s = this.sun, c = s.shadow.camera, d = half * 2.5;
      s.target.position.set(cx, y || 0, cz); s.position.copy(this.dir).multiplyScalar(d).add(s.target.position);
      c.left = c.bottom = -half; c.right = c.top = half; c.near = d - half * 1.6; c.far = d + half * 1.6;
      c.updateProjectionMatrix();
      s.shadow.normalBias = half * 0.002; s.shadow.bias = -0.0004;
    }

    _lens(l, r, t, b, D, far) {
      const near = D * 0.3, k = near / D, m = this.camera.projectionMatrix;
      m.makePerspective(l * k, r * k, t * k, b * k, near, D + far);
      this.camera.projectionMatrixInverse.copy(m).invert();
    }
    /** Overhead: rect {x0, x1, y0, y1} is the bit of floor the whole canvas shows. */
    over(rect, o) {
      o = o || {};
      const w = rect.x1 - rect.x0, h = rect.y1 - rect.y0, H = (o.dist || 2.6) * Math.max(h, w * 0.6);
      const ex = (rect.x0 + rect.x1) / 2, ez = (rect.y0 + rect.y1) / 2 + (o.tilt === undefined ? 0.5 : o.tilt) * H;
      this.eye.set(ex, H, ez); this.H = H; this.facing.set(0, 1, 0);
      this.camera.position.copy(this.eye); this.camera.rotation.set(-Math.PI / 2, 0, 0);
      this._lens(rect.x0 - ex, rect.x1 - ex, ez - rect.y0, ez - rect.y1, H, H * 0.5);
      // The crowd stands still, so it only needs refitting when the view really moves.
      if (this.refit && !(this._fitAt && this._fitAt.distanceTo(this.eye) < H * 0.02)) { this._fitAt = this.eye.clone(); this.refit(); }
    }
    /**
     * Leaning back from straight overhead by `angle`, as close as fits a w × h board
     * (floor from 0,0 to w,h) with `head` units of room above it in a W × H px canvas.
     */
    tilted(w, h, angle, W, H, head) {
      const D = 2.6 * Math.max(h, w * 0.6), c = Math.cos(angle), s = Math.sin(angle), cam = this.camera;
      let l = 1e9, r = -1e9, t = -1e9, b = 1e9;
      [[0, 0, 0], [w, 0, 0], [0, h, 0], [w, h, 0], [0, 0, head], [w, 0, head]].forEach(([x, z, y]) => {
        const X = x - w / 2, Z = z - h / 2, far = D - (y * c + Z * s), k = D / far, up = (y * s - Z * c) * k;
        l = Math.min(l, X * k); r = Math.max(r, X * k); t = Math.max(t, up); b = Math.min(b, up);
      });
      const px = Math.max((r - l) / W, (t - b) / H), mx = (l + r) / 2, my = (t + b) / 2;
      this.eye.set(w / 2, D * c, h / 2 + D * s); this.H = D; this.facing.set(0, c, s);
      cam.position.copy(this.eye); cam.rotation.set(angle - Math.PI / 2, 0, 0);
      this._lens(mx - px * W / 2, mx + px * W / 2, my + px * H / 2, my - px * H / 2, D, D); cam.updateMatrixWorld();
    }
    /** Where a point lands on the 2D canvas, in CSS pixels, and how many pixels one unit is there. */
    pixel(x, y, z) {
      const W = this.over2d.clientWidth, H = this.over2d.clientHeight, p = V1.set(x, y, z).project(this.camera), q = V2.set(x + 1, y, z).project(this.camera);
      return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H, k: (q.x - p.x) / 2 * W };
    }
    /** Face-on: rect is the bit of the z = 0 plane the canvas shows (y up). */
    front(rect, o) {
      o = o || {};
      const w = rect.x1 - rect.x0, D = (o.dist || 1.7) * w, ex = (rect.x0 + rect.x1) / 2, ey = o.eye === undefined ? (rect.y0 + rect.y1) / 2 : o.eye;
      this.eye.set(ex, ey, D); this.facing.set(0, 0, 1);
      this.camera.position.copy(this.eye); this.camera.rotation.set(0, 0, 0);
      this._lens(rect.x0 - ex, rect.x1 - ex, rect.y1 - ey, rect.y0 - ey, D, o.far || D * 3);
    }
    /**
     * Squash a transform across the line of sight by exactly as much as the lens
     * will stretch it. `up` is the parent's world matrix, if it isn't the scene.
     */
    unsmear(m, up) {
      const e = m.elements, d = V1.set(e[12], e[13], e[14]);
      if (up) d.applyMatrix4(up);
      d.sub(this.eye).normalize();
      const c = -d.dot(this.facing), s = Math.sqrt(Math.max(0, 1 - c * c));
      if (s < 1e-4 || c < 0.2) return;
      // Unit vector across the line of sight, in the plane it leans in.
      const u = V2.copy(this.facing).addScaledVector(d, c).divideScalar(s), k = c - 1;
      for (let i = 0; i < 12; i += 4) {
        const q = (e[i] * u.x + e[i + 1] * u.y + e[i + 2] * u.z) * k;
        e[i] += u.x * q; e[i + 1] += u.y * q; e[i + 2] += u.z * q;
      }
    }
    /** Make an object always look its true shape. Its parents must not be rotated. */
    round(o) {
      const view = this;
      o.updateMatrix = function () { THREE.Object3D.prototype.updateMatrix.call(this); view.unsmear(this.matrix, this.parent && this.parent.matrixWorld); };
      return o;
    }
    /** Where something at height h above floor point (x, z) appears, as a floor point. */
    raise(x, z, h) {
      const e = this.eye, s = e.y / (e.y - h);
      return { x: e.x + (x - e.x) * s, y: e.z + (z - e.z) * s };
    }

    _fit() {
      const a = this.over2d, w = a.clientWidth, h = a.clientHeight;
      const css = a.offsetLeft + ',' + a.offsetTop + ',' + w + ',' + h;
      if (css !== this._css) {
        this._css = css;
        Object.assign(this.canvas.style, { left: a.offsetLeft + 'px', top: a.offsetTop + 'px', width: w + 'px', height: h + 'px' });
      }
      const k = Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(1, a.width * a.height))) * this.quality;
      const pw = Math.max(1, Math.round(a.width * k)), ph = Math.max(1, Math.round(a.height * k));
      if (this.canvas.width !== pw || this.canvas.height !== ph) this.gl.setSize(pw, ph, false);
    }
    /** If frames keep missing the display's refresh, give up some sharpness, then shadows. */
    _watch() {
      const now = global.performance.now(), pf = this._pf, gap = now - pf.last;
      pf.last = now;
      if (gap <= 0 || gap > 150) return;
      pf.best = Math.min(pf.best, gap); pf.n++;
      if (gap > Math.max(pf.best * 1.6, 20)) pf.slow++;
      if (pf.n < 120) return;
      if (pf.slow > pf.n * 0.15) {
        if (this.quality > 0.65) this.quality *= 0.8;
        else if (this.sun.castShadow) this.sun.castShadow = false;
      }
      pf.n = 0; pf.slow = 0;
    }
    show(on) { this.canvas.style.display = on ? '' : 'none'; }
    present() { this._watch(); this._fit(); this.gl.render(this.scene, this.camera); }
  }

  /** The view for a 2D canvas (one per canvas, kept between matches), or null without WebGL. */
  function mount(canvas, Cls) {
    if (!Cls) return null;
    if (canvas._view3d === undefined) {
      try { canvas._view3d = new Cls(canvas); } catch (e) { console.warn('3D is not available here, drawing in 2D instead.', e); canvas._view3d = null; }
    }
    return canvas._view3d;
  }

  global.Kit3D = {
    THREE, View, mount, Copies, Pool, wipe,
    tint, merge, lathe, taper, ball, box, post, rod, slab, block, boards, net, crowd, canvasTex, rng, dotTex,
    toon, lam, shiny, flat, outline, solid, glow,
    lerp: (a, b, k) => a + (b - a) * k,
    clamp: (v, lo, hi) => v < lo ? lo : v > hi ? hi : v,
    /** Turn angle a toward b by at most `step`, the short way round. */
    turn: (a, b, step) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + Math.max(-step, Math.min(step, d)); },
  };
})(window);
