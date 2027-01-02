/* Game Hub — the 3D table shared by the card and dice games (needs kit3d.js and cast3d.js).
 *
 * Table3D draws: a table, a small animal per player, cards, chips and dice, and
 * the big set-pieces. It knows no rules. Each game has a director (its own
 * js/table3d.js) that follows the server's snapshots and says what should lie where.
 *
 * Table3D.start() wires a director to a host page. The page's own 2D table keeps
 * running underneath with its art hidden by table3d.css, so its labels, sounds and
 * menus are reused — and it simply shows again if WebGL is missing or gives up.
 *
 * One unit = the width of a card. The camera sits to the south, so +z is near.
 */
(function (global) {
  'use strict';
  const K = global.Kit3D;
  if (!K) return;
  const { THREE, tint, merge, ball, rod, lathe, lerp, clamp } = K;

  const TAU = Math.PI * 2, CARD_H = 1.4, FLOOR = -3;
  const DOWN = Math.PI;                 // a face-down card's flip
  const KINDS = global.Cast3D.KINDS;

  const ease = {
    out: (k) => 1 - Math.pow(1 - k, 3),
    in: (k) => k * k * k,
    inOut: (k) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2,
    line: (k) => k,
    back: (k) => 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2),
    bounce: (k) => k < 0.6 ? Math.pow(k / 0.6, 2) : 1 - 0.22 * (1 - Math.pow((k - 0.8) / 0.2, 2)),
  };
  /** Same angle as `a`, written so it's within half a turn of `near`. */
  const close = (a, near) => near + Math.atan2(Math.sin(a - near), Math.cos(a - near));
  /** A steady pseudo-random -1…1 for a string or number. */
  function wobble(v) { let h = 7; const s = String(v); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973; return (h % 201) / 100 - 1; }

  function roundRect(w, h, r) {
    const s = new THREE.Shape(); r = Math.min(r, w, h);
    s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.absarc(w - r, -h + r, r, -Math.PI / 2, 0); s.lineTo(w, h - r); s.absarc(w - r, h - r, r, 0, Math.PI / 2);
    s.lineTo(-w + r, h); s.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI); s.lineTo(-w, -h + r); s.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5);
    return s;
  }
  function heartShape(k) {
    const s = new THREE.Shape();
    s.moveTo(0, -0.95 * k); s.bezierCurveTo(-0.35 * k, -0.55 * k, -1 * k, -0.2 * k, -1 * k, 0.35 * k); s.bezierCurveTo(-1 * k, 0.8 * k, -0.62 * k, 0.95 * k, -0.45 * k, 0.95 * k);
    s.bezierCurveTo(-0.2 * k, 0.95 * k, -0.05 * k, 0.8 * k, 0, 0.6 * k); s.bezierCurveTo(0.05 * k, 0.8 * k, 0.2 * k, 0.95 * k, 0.45 * k, 0.95 * k);
    s.bezierCurveTo(0.62 * k, 0.95 * k, 1 * k, 0.8 * k, 1 * k, 0.35 * k); s.bezierCurveTo(1 * k, -0.2 * k, 0.35 * k, -0.55 * k, 0, -0.95 * k);
    return s;
  }
  const puffy = (shape, depth) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: depth * 0.7, bevelThickness: depth * 0.7, bevelSegments: 5, curveSegments: 16 }).translate(0, 0, -depth / 2);
  /** A solid suit symbol about 2k wide, standing upright and facing +z. */
  function suitGeo(suit, k, depth) {
    if (suit === 'H') return tint(puffy(heartShape(k), depth), 0xffffff);
    if (suit === 'D') return tint(new THREE.OctahedronGeometry(k * 1.3).scale(0.8, 1.1, 0.5), 0xffffff);
    const stem = tint(lathe([[0, -1.45], [0.58, -1.45], [0.2, -0.8], [0.12, 0], [0, 0]].map((p) => [p[0] * k, p[1] * k]), 18).scale(1, 1, 0.6), 0xffffff);
    return merge([tint(puffy(heartShape(k), depth).rotateZ(Math.PI), 0xffffff), stem]);
  }

  // Die faces, laid out so opposite sides add up to seven. Order: +x -x +y -y +z -z.
  const DIE_SIDES = [3, 4, 1, 6, 2, 5];
  // The turn that brings each number to the top.
  const DIE_UP = { 1: [0, 0], 6: [Math.PI, 0], 2: [-Math.PI / 2, 0], 5: [Math.PI / 2, 0], 3: [0, Math.PI / 2], 4: [0, -Math.PI / 2] };
  function dieGeo() {
    const g = new THREE.BoxGeometry(1, 1, 1, 6, 6, 6), p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, r = 0.17, v = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); c.copy(v).clampScalar(-0.5 + r, 0.5 - r); v.sub(c).normalize();
      n.setXYZ(i, v.x, v.y, v.z); c.addScaledVector(v, r); p.setXYZ(i, c.x, c.y, c.z);
      const side = DIE_SIDES[Math.floor(i / (p.count / 6))] - 1;
      uv.setXY(i, (side + uv.getX(i)) / 6, uv.getY(i));
    }
    return g;
  }
  function dieTex(wild) {
    return K.canvasTex(768, 128, (ctx) => {
      const spots = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]], 5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [1, 1], [-1, 1], [1, -1], [-1, 0], [1, 0]] };
      for (let f = 1; f <= 6; f++) {
        const x = (f - 1) * 128; ctx.fillStyle = '#fffaf0'; ctx.fillRect(x, 0, 128, 128);
        spots[f].forEach((s) => { ctx.fillStyle = f === 1 && wild ? '#c8202f' : '#2a1d18'; ctx.beginPath(); ctx.arc(x + 64 + s[0] * 30, 64 + s[1] * 30, f === 1 ? 19 : 12.5, 0, TAU); ctx.fill(); });
      }
    });
  }

  const art = {};   // card pictures, shared by every table on the page

  class Table3D extends K.View {
    /**
     * o: { w, d, corner } felt half-size and corner radius; felt: [mid, edge, rim] colors;
     *    mark: symbol printed in the middle; rug, wood: colors; src(code): a card's picture
     */
    constructor(canvas, o) {
      super(canvas);
      this.o = o = Object.assign({ w: 6.1, d: 4.35, corner: 2.5, felt: ['#2f9163', '#1f6e49', '#114029'], rug: '#6d1626', wood: 0x7a4526, mark: '' }, o);
      this.scene.background = new THREE.Color(0x120a0c);
      this.light({ sky: 0xfff1dc, ground: 0x4a3226, hemi: 1.35, sun: 0xffe3b8, sunI: 2.5, rim: 0x8fb4ff, rimI: 0.35, dir: [-0.35, 1, 0.12] });
      this.shade(0, 0, o.w + 3.4);
      this.line = K.outline(0.02, 0x2a1712); this.line.userData.shared = true;
      this.room = new THREE.Group(); this.live = new THREE.Group();
      this.scene.add(this.room, this.live);
      this._room(); this._table();

      const plate = roundRect(0.5, CARD_H / 2, 0.055), flat = new THREE.ShapeGeometry(plate, 8), uv = flat.attributes.uv, pos = flat.attributes.position;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) + 0.5, pos.getY(i) / CARD_H + 0.5);
      this.geoFace = flat.clone().rotateX(-Math.PI / 2).translate(0, 0.009, 0);
      this.geoBack = flat.rotateX(-Math.PI / 2).rotateZ(Math.PI).translate(0, -0.009, 0);
      this.geoEdge = new THREE.ExtrudeGeometry(plate, { depth: 0.016, bevelEnabled: false, curveSegments: 6 }).rotateX(-Math.PI / 2).translate(0, -0.008, 0);
      this.matEdge = new THREE.MeshLambertMaterial({ color: 0xe9e2d6 }); this.matEdge.userData.shared = true;
      [this.geoFace, this.geoBack, this.geoEdge].forEach((g) => { g.userData.shared = true; });
      this.papers = {};
      if (o.src) this.matBack = this._paper('back');

      this.turnGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: K.dotTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.turnGlow.visible = false;
      this.rings = new K.Pool(this.live, () => new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
      this.waves = [];
      this.live.add(this.turnGlow);
      this.bits = new K.Copies(this.live, new THREE.TetrahedronGeometry(1), new THREE.MeshPhongMaterial({ shininess: 90, specular: 0xffffff }), 500, { colors: true, cast: true });
      this.glints = new K.Copies(this.live, new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 500, { colors: true });
      const chip = lathe([[0, 0], [0.2, 0], [0.215, 0.012], [0.215, 0.05], [0.2, 0.062], [0, 0.062]], 24);
      this.chipCopies = new K.Copies(this.live, tint(chip, (x, y, z) => { const r = Math.hypot(x, z), a = (Math.atan2(z, x) / TAU * 6 + 6) % 1; return r > 0.14 && a < 0.42 ? 0xffffff : r < 0.1 ? 0xf2efe6 : 0xa8a8a8; }), new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: 0x555555 }), 1200, { colors: true, cast: true });
      this.gemGeo = {};
      this.calm = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
      this.t = 0; this.tweens = []; this.critters = new Map(); this.cards = new Set(); this.props = new Set();
      this.chips = new Map(); this.flying = []; this.debris = []; this.sparks = [];
      this.shake = 0; this.gloom = 0; this.push = 0; this.near = 0; this.turn = null; this.seatKey = '';
    }

    // ---------------- Scenery ----------------
    _room() {
      const planks = K.canvasTex(1024, 1024, (ctx) => {
        const q = K.rng(4);
        for (let y = 0; y < 8; y++) for (let x = -1; x < 3; x++) {
          const w = 512, px = x * w + (y % 2) * 230, v = 34 + q() * 16;
          ctx.fillStyle = 'rgb(' + (v + 30) + ',' + (v + 6) + ',' + (v - 8) + ')'; ctx.fillRect(px, y * 128, w, 128);
          for (let i = 0; i < 26; i++) { ctx.strokeStyle = 'rgba(0,0,0,' + (0.05 + q() * 0.1) + ')'; ctx.lineWidth = 1 + q() * 2; const gy = y * 128 + q() * 128; ctx.beginPath(); ctx.moveTo(px, gy); ctx.bezierCurveTo(px + 150, gy + q() * 10 - 5, px + 350, gy + q() * 10 - 5, px + w, gy); ctx.stroke(); }
          ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(px, y * 128, w, 4); ctx.fillRect(px, y * 128, 4, 128);
        }
      }, true);
      planks.repeat.set(7, 7);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(76, 76).rotateX(-Math.PI / 2).translate(0, FLOOR - 0.03, 0), new THREE.MeshLambertMaterial({ map: planks }));
      const o = this.o, base = new THREE.Color(o.rug), dark = '#' + base.clone().multiplyScalar(0.55).getHexString(), light = '#' + base.clone().lerp(new THREE.Color(0xffffff), 0.28).getHexString();
      const marks = o.marks || ['\u2665', '\u2666'], k = o.w / 6.1;
      const rug = new THREE.Mesh(new THREE.CircleGeometry(11.5, 72).rotateX(-Math.PI / 2).scale(1.12 * k, 1, 0.9 * k).translate(0, FLOOR, 0), new THREE.MeshLambertMaterial({ map: K.canvasTex(1024, 1024, (ctx) => {
        const ringAt = (r, w, c) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(512, 512, r, 0, TAU); ctx.stroke(); };
        ctx.fillStyle = o.rug; ctx.fillRect(0, 0, 1024, 1024); ringAt(500, 26, '#c79a45'); ringAt(462, 8, '#c79a45'); ringAt(400, 90, dark); ringAt(348, 8, '#c79a45');
        for (let i = 0; i < 36; i++) { const a = i / 36 * TAU; ctx.save(); ctx.translate(512 + Math.cos(a) * 402, 512 + Math.sin(a) * 402); ctx.rotate(a + Math.PI / 2); ctx.fillStyle = i % 2 ? '#d9b463' : light; ctx.font = '54px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(marks[i % 2] + '\uFE0E', 0, 0); ctx.restore(); }
      }) }));
      floor.receiveShadow = rug.receiveShadow = true;
      this.room.add(floor, rug);
    }

    _table() {
      const o = this.o, W = o.w, D = o.d;
      const felt = K.canvasTex(2048, Math.round(2048 * D / W), (ctx, w, h) => {
        const g = ctx.createRadialGradient(w / 2, h / 2, 60, w / 2, h / 2, w * 0.56);
        g.addColorStop(0, o.felt[0]); g.addColorStop(0.55, o.felt[1]); g.addColorStop(1, o.felt[2]);
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        const q = K.rng(8);
        if (o.planks) {
          // A bare tavern table: long boards with grain instead of cloth.
          for (let y = 0; y < 7; y++) { ctx.fillStyle = 'rgba(0,0,0,' + (0.04 + q() * 0.12) + ')'; ctx.fillRect(0, y * h / 7, w, h / 7); for (let i = 0; i < 40; i++) { ctx.strokeStyle = 'rgba(20,8,0,' + (0.05 + q() * 0.13) + ')'; ctx.lineWidth = 1 + q() * 2.5; const gy = y * h / 7 + q() * h / 7; ctx.beginPath(); ctx.moveTo(0, gy); ctx.bezierCurveTo(w * 0.3, gy + q() * 16 - 8, w * 0.7, gy + q() * 16 - 8, w, gy); ctx.stroke(); } ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, y * h / 7, w, 5); }
        } else for (let i = 0; i < 60000; i++) { ctx.fillStyle = q() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.05)'; ctx.fillRect(q() * w, q() * h, 2, 2); }
        const k = w / (W * 2), inset = (m, line, color) => { const x = m * k, r = Math.max(0, Math.min(o.corner, W, D) - m) * k; ctx.strokeStyle = color; ctx.lineWidth = line; ctx.beginPath(); ctx.roundRect(x, x, w - 2 * x, h - 2 * x, r); ctx.stroke(); };
        inset(0.4, 7, 'rgba(232,184,58,0.6)'); inset(0.52, 2, 'rgba(232,184,58,0.45)');
        if (o.mark) { ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '620px serif'; ctx.fillStyle = 'rgba(255,255,255,0.045)'; ctx.fillText(o.mark + '\uFE0E', w / 2, h / 2 + 30); }
      });
      const top = new THREE.ShapeGeometry(roundRect(W, D, o.corner), 32), uv = top.attributes.uv, p = top.attributes.position;
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / W / 2 + 0.5, p.getY(i) / D / 2 + 0.5);
      const cloth = new THREE.Mesh(top.rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: felt }));
      cloth.receiveShadow = true;
      const frame = (out, inn, y0, y1, c, bevel) => { const s = roundRect(W + out, D + out, o.corner + out); s.holes.push(roundRect(W + inn, D + inn, o.corner + inn)); return tint(new THREE.ExtrudeGeometry(s, { depth: y1 - y0 - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 24 }).rotateX(-Math.PI / 2).translate(0, y0 + bevel, 0), c); };
      const rail = K.solid(merge([frame(0.5, 0.06, -0.5, 0.24, o.wood, 0.1), frame(0.14, 0.02, -0.1, 0.1, 0xd8a84a, 0.02)]), new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 55, specular: 0x5a3a22 }));
      const foot = K.solid(tint(lathe([[0, FLOOR], [2.6, FLOOR], [2.4, FLOOR + 0.3], [0.9, FLOOR + 0.7], [0.75, -1.2], [1.8, -0.5], [0, -0.5]], 36), new THREE.Color(o.wood).multiplyScalar(0.7).getHex()), K.lam());
      rail.receiveShadow = true;
      this.room.add(cloth, rail, foot);
    }

    // ---------------- Seats ----------------
    /** The edge of the felt straight out from the middle toward (dx, dz), and the way in from there. */
    _edge(dx, dz) {
      const o = this.o, c = Math.min(o.corner, o.w, o.d), len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
      const inside = (r) => { const x = Math.abs(ux * r), z = Math.abs(uz * r); if (x > o.w || z > o.d) return false; const ix = x - (o.w - c), iz = z - (o.d - c); return !(ix > 0 && iz > 0 && Math.hypot(ix, iz) > c); };
      let lo = 0, hi = o.w + o.d; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (inside(m)) lo = m; else hi = m; }
      const x = ux * lo, z = uz * lo, ix = Math.max(0, Math.abs(x) - (o.w - c)), iz = Math.max(0, Math.abs(z) - (o.d - c));
      // Halfway between square to the edge and straight at the middle.
      let nx = Math.abs(x) >= o.w - 1e-3 && !iz ? 1 : ix, nz = Math.abs(z) >= o.d - 1e-3 && !ix ? 1 : iz; const n = Math.hypot(nx, nz) || 1; nx = nx / n * Math.sign(x || 1); nz = nz / n * Math.sign(z || 1);
      const fx = -(nx + ux) / 2, fz = -(nz + uz) / 2, f = Math.hypot(fx, fz);
      return { x, z, fx: fx / f, fz: fz / f };
    }
    /**
     * Seat the players. list: [{ id, side: 'N'|'E'|'S'|'W' } or { id, turn: 0…1 clockwise from the
     * bottom middle }, plus color and kind]. Does nothing if nobody moved.
     */
    setSeats(list) {
      const key = JSON.stringify(list);
      if (key === this.seatKey) return false;
      this.seatKey = key;
      this.critters.forEach((c) => { this.live.remove(c.root); K.wipe(c.root); }); this.critters.clear();
      this.seats = new Map();
      const size = list.length > 6 ? 0.8 : list.length > 4 ? 0.88 : 1;
      list.forEach((q, i) => {
        const dir = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }[q.side] || [-Math.sin(q.turn * TAU) * this.o.w, Math.cos(q.turn * TAU) * this.o.d];
        const e = this._edge(dir[0], dir[1]), s = { id: q.id, side: q.side, x: e.x + e.fx * 1.15, z: e.z + e.fz * 1.15, ex: e.x, ez: e.z, fx: e.fx, fz: e.fz, rx: -e.fz, rz: e.fx, yaw: Math.atan2(-e.fx, -e.fz), size, color: q.color, kind: q.kind || KINDS[i % KINDS.length] };
        this.seats.set(q.id, s); this.critters.set(q.id, this._critter(s, i));
      });
      this.turn = null;
      return true;
    }
    /** `n` spots side by side against the rail, `gap` apart and `inset` from it, centred `along` from a seat. */
    railRow(id, along, n, gap, inset) {
      return Array.from({ length: n }, (_, i) => { const p = this.spot(id, along + (i - (n - 1) / 2) * gap, 0), e = this._edge(p.x, p.z); return { x: e.x + e.fx * inset, z: e.z + e.fz * inset }; });
    }
    /** A spot in a seat's own terms: `along` to the player's right, `fwd` toward the middle. */
    spot(id, along, fwd) { const s = this.seats.get(id); return { x: s.x + s.rx * along + s.fx * fwd, z: s.z + s.rz * along + s.fz * fwd }; }

    _critter(s, i) { const c = global.Cast3D.critter(this.line, s, i); this.live.add(c.root); return c; }

    feel(id, mood, sec, o) { const c = this.critters.get(id); if (!c) return; c.mood = mood; c.until = this.t + sec; c.cry = !!(o && o.cry); c.party = !!(o && o.party) && !this.calm; if (o && o.hop && !this.calm) c.hop = 1; }
    feelAll(mood, sec, o) { this.critters.forEach((c, id) => { if (!(o && o.but === id)) this.feel(id, mood, sec, o); }); }
    hop(id) { const c = this.critters.get(id); if (c && !this.calm) c.hop = 1; }
    /** Shake the head: "pass", "no thanks". */
    nope(id) { const c = this.critters.get(id); if (c) c.nope = 1; }
    /** Where a player's head appears, how big it is there, and which way a speech bubble has room. Null if they've left. */
    face(id) {
      const c = this.critters.get(id);
      if (!c || c.gone) return null;
      const s = c.seat, v = c.head.getWorldPosition(new THREE.Vector3()), at = this.pixel(v.x, v.y, v.z), out = s.ex < -0.5 ? -1 : 1;
      const side = this.pixel(v.x + 0.95 * s.size, v.y, v.z), way = { N: [-1, 0], S: [1, -0.4], E: [1, -0.7], W: [-1, -0.7] }[s.side] || (s.fz > 0.3 ? [out, 0.1] : s.fz < -0.3 ? [out, -0.35] : [out, -0.7]), n = Math.hypot(way[0], way[1]);
      return { x: at.x, y: at.y, r: side.x - at.x, dx: way[0] / n, dy: way[1] / n };
    }
    lookAt(at) { this.critters.forEach((c) => { c.look = at; }); }
    /** Everyone watches this player, who studies the table. Null for nobody. */
    setTurn(id) {
      this.turn = id && this.critters.has(id) ? id : null;
      const s = this.turn && this.seats.get(id);
      if (s) this.critters.forEach((c, k) => { c.look = k === id ? { x: 0, z: 0 } : s; });
    }
    /** Knocked out: they slump off their chair. */
    leave(id, now) { const c = this.critters.get(id); if (!c || c.gone) return; c.gone = true; c.mood = 'sad'; c.until = this.t + 99; c.cry = true; if (now) { c.sink = 1; c.root.visible = false; return; } this.tween(1.5, (k) => { c.sink = k; c.root.visible = k < 1; }, { ease: 'in', delay: 0.5 }); }
    back(id) { const c = this.critters.get(id); if (c && c.gone) { c.gone = false; c.sink = 0; c.root.visible = true; c.until = 0; } }

    // ---------------- Clock ----------------
    /** o: { delay, ease, key } — starting something with a key drops whatever had it. */
    tween(dur, fn, o) {
      o = o || {};
      if (o.key) this.tweens = this.tweens.filter((w) => { if (w.key !== o.key) return true; w.done(); return false; });
      return new Promise((done) => this.tweens.push({ t: -(o.delay || 0), dur: this.calm ? Math.min(dur, 0.25) : dur, fn, ease: ease[o.ease || 'inOut'], key: o.key, done }));
    }
    /** Run something later on the table's own clock; `key` replaces an earlier one. */
    after(sec, fn, key) { return this.tween(0, fn, { delay: sec, key }); }
    cancel(key) { this.tweens = this.tweens.filter((w) => w.key !== key); }

    // ---------------- Cards ----------------
    _face(code) {
      const src = this.o.src(code);
      if (art[src]) return art[src];
      const tex = art[src] = K.canvasTex(420, 588, (ctx) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 420, 588); });
      tex.anisotropy = 8; tex.userData.shared = true;
      const img = new Image();
      img.onload = () => { tex.image.getContext('2d').drawImage(img, 0, 0, 420, 588); tex.needsUpdate = true; };
      img.src = src;
      return tex;
    }
    _paper(code, dim) {
      const key = code + (dim ? '-' : '');
      if (!this.papers[key]) { const map = this._face(code); this.papers[key] = new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: dim ? 0.03 : 0.16, color: dim ? 0x7d7d7d : 0xffffff }); this.papers[key].userData.shared = true; }
      return this.papers[key];
    }
    /** Fetch the pictures early so the first cards don't flash blank. */
    warm(codes) { codes.forEach((c) => this._paper(c)); }

    /** A new card, face down unless the pose says otherwise. `code` can be given later with show(). */
    card(code, pose) {
      const g = new THREE.Group(), edge = new THREE.Mesh(this.geoEdge, this.matEdge), front = new THREE.Mesh(this.geoFace, this.matBack), back = new THREE.Mesh(this.geoBack, this.matBack);
      edge.castShadow = true; front.receiveShadow = back.receiveShadow = true;
      g.add(front, back, edge); g.rotation.order = 'YXZ';
      g.userData = { code: null, front, back, p: { x: 0, y: 0.03, z: 0, yaw: 0, tilt: 0, flip: DOWN, s: 1 } };
      this.live.add(g); this.cards.add(g);
      if (code) this.reveal(g, code);
      this.put(g, pose || {});
      return g;
    }
    reveal(c, code, dim) { c.userData.code = code; c.userData.front.material = this._paper(code, dim); return c; }
    dim(c, on) { if (c.userData.code) c.userData.front.material = this._paper(c.userData.code, on); }
    drop(c) { this.cancel(c); this.live.remove(c); this.cards.delete(c); }
    put(c, p) {
      const q = Object.assign(c.userData.p, p);
      c.position.set(q.x, q.y, q.z); c.rotation.set(q.tilt, q.yaw, q.flip); c.scale.setScalar(q.s);
      const up = Math.cos(q.flip); c.userData.front.visible = up > -0.98; c.userData.back.visible = up < 0.98;
    }
    /** Glide a card to a new pose. o: { arc: height of the hop, delay, ease, slam, via: a point to bend toward } */
    move(c, to, dur, o) {
      o = Object.assign({ key: c }, o);
      if (to.yaw !== undefined && !o.spin) c.userData.p.yaw = close(c.userData.p.yaw, to.yaw);
      let from;
      return this.tween(dur, (k, raw) => {
        if (!from) from = Object.assign({}, c.userData.p);
        const p = {};
        Object.keys(to).forEach((n) => { p[n] = lerp(from[n], to[n], k); });
        if (o.via) ['x', 'z'].forEach((n) => { p[n] = (1 - k) * (1 - k) * from[n] + 2 * (1 - k) * k * o.via[n] + k * k * to[n]; });
        // A slam climbs, hangs for a moment and then drops hard.
        const up = o.slam ? (raw < 0.62 ? Math.sin(raw / 0.62 * Math.PI / 2) : 1 - Math.pow((raw - 0.62) / 0.38, 3)) : 4 * raw * (1 - raw);
        if (o.arc) p.y = (p.y === undefined ? from.y : p.y) + o.arc * up;
        this.put(c, p);
        if (o.slam) c.rotation.x += Math.sin(Math.min(1, raw / 0.7) * Math.PI) * 0.35;
      }, o);
    }
    /** Where card i of n lies in a fanned, face-down hand. */
    fan(id, i, n, o) {
      o = o || {};
      const s = this.seats.get(id), size = o.s || 0.86, sp = Math.min(0.36, (o.wide || 4) / Math.max(1, n - 1)), u = i - (n - 1) / 2, p = this.spot(id, u * sp + (o.along || 0), -u * u * 0.011 * Math.min(1, 13 / n));
      return { x: p.x, y: 0.03 + i * 0.011, z: p.z, yaw: s.yaw - u * 0.03 * Math.min(1, 13 / n), tilt: 0, flip: DOWN, s: size };
    }

    // ---------------- Solid suit tokens ----------------
    gem(suit, at) {
      if (!this.gemGeo[suit]) { this.gemGeo[suit] = suitGeo(suit, suit === 'S' ? 0.26 : 0.2, 0.07); this.gemGeo[suit].userData.shared = true; }
      const mat = new THREE.MeshPhongMaterial({ color: { H: 0xff3b5c, S: 0x7d68e0, D: 0xffc93a, C: 0x2f5d46 }[suit], emissive: { H: 0x8c0f28, S: 0x35208a, D: 0x8a5a00, C: 0x123524 }[suit], shininess: 120, specular: 0x3a3a3a });
      const g = new THREE.Mesh(this.gemGeo[suit], mat);
      g.castShadow = true; g.position.set(at.x, at.y === undefined ? 0.6 : at.y, at.z); g.scale.setScalar(0.01); g.userData.suit = suit;
      return this.prop(g);
    }
    /** Small floating text beside something, always facing the camera. */
    label(text, at, color, size) {
      const s = this.prop(new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false })));
      s.renderOrder = 8; s.position.set(at.x, at.y === undefined ? 0.4 : at.y, at.z); s.userData.color = color || '#fff'; s.userData.size = size || 0.62; this.relabel(s, text);
      return s;
    }
    relabel(s, text) {
      if (s.userData.text === text) return;
      s.userData.text = text;
      const font = '900 92px Inter, system-ui, sans-serif', probe = document.createElement('canvas').getContext('2d'); probe.font = font;
      const w = Math.ceil(probe.measureText(text).width) + 40, map = K.canvasTex(w, 128, (ctx) => { ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = 18; ctx.strokeStyle = 'rgba(14,6,9,0.9)'; ctx.strokeText(text, w / 2, 68); ctx.fillStyle = s.userData.color; ctx.fillText(text, w / 2, 68); });
      if (s.material.map) s.material.map.dispose();
      s.material.map = map; s.material.needsUpdate = true; s.scale.set(w / 128 * s.userData.size, s.userData.size, 1);
    }
    /** Any other object on the table; cleared with everything else. */
    /** A line of chevrons flowing along the felt from a to b, bending toward `via`. Take it away with unprop(). */
    arrow(a, b, via, color) {
      if (!this.gemGeo.chevron) {
        const s = new THREE.Shape(); [[-0.3, 0.2], [0, -0.1], [0.3, 0.2], [0.3, 0.02], [0, -0.28], [-0.3, 0.02]].forEach((p, i) => (i ? s.lineTo(p[0], -p[1]) : s.moveTo(p[0], -p[1])));
        this.gemGeo.chevron = new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2); this.gemGeo.chevron.userData.shared = true;
      }
      const g = new THREE.Group(), at = (k) => { const u = 1 - k; return [u * u * a.x + 2 * u * k * via.x + k * k * b.x, u * u * a.z + 2 * u * k * via.z + k * k * b.z]; };
      const run = [0]; for (let i = 0; i < 40; i++) { const p = at(i / 40), q = at((i + 1) / 40); run.push(run[i] + Math.hypot(q[0] - p[0], q[1] - p[1])); }
      const n = Math.max(3, Math.round(run[40] / 0.44)), along = (f) => { const d = f * run[40]; let i = 0; while (i < 39 && run[i + 1] < d) i++; return (i + (d - run[i]) / (run[i + 1] - run[i])) / 40; };
      for (let i = 0; i < n; i++) {
        const last = i === n - 1, k = along(last ? 1 : i / (n - 0.5)), p = at(k), q = at(k + 0.01);
        const m = new THREE.Mesh(this.gemGeo.chevron, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
        m.position.set(p[0], 0.016, p[1]); m.rotation.y = Math.atan2(p[0] - q[0], p[1] - q[1]); m.scale.setScalar(last ? 1.35 : 0.8 + 0.25 * k); g.add(m);
      }
      g.userData.tick = (t) => g.children.forEach((m, i) => { m.material.opacity = this.calm ? 0.9 : 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.cos((i / n - t * 0.85) * TAU), 2); });
      return this.prop(g);
    }
    prop(o) { this.live.add(o); this.props.add(o); return o; }
    unprop(o) { this.cancel(o); this.live.remove(o); this.props.delete(o); o.traverse((m) => { if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose(); [].concat(m.material || []).forEach((x) => { if (x.userData.shared) return; if (m.isSprite && x.map && m.userData.text) x.map.dispose(); x.dispose(); }); }); }

    // ---------------- Chips ----------------
    static chipLook(amount) {
      const COLORS = [[1000, 0xf2b93b], [500, 0x8b5cf6], [100, 0x2b2b35], [25, 0x2fa35c], [5, 0xd83a44], [1, 0x4b8fe0]], out = [];
      let left = Math.max(0, Math.round(amount));
      // Hold one back at each size to break into smaller chips: a taller, livelier stack.
      COLORS.forEach((q) => { let n = Math.max(0, Math.floor(left / q[0]) - (q[0] > 5 ? 1 : 0)); left -= n * q[0]; n = Math.min(n, 9); while (n-- > 0 && out.length < 24) out.push(q[1]); });
      return out;
    }
    /** Keep a pile of chips somewhere: null amount removes it. */
    /** o: { high: chips per column, row: a spot for each column instead of a heap, size } */
    pile(key, amount, at, o) {
      if (!amount) { this.chips.delete(key); return; }
      this.chips.set(key, { list: Table3D.chipLook(amount), x: at.x, z: at.z, high: (o && o.high) || 6, row: o && o.row, size: (o && o.size) || 1, amount, born: this.chips.has(key) ? this.chips.get(key).born : this.t });
    }
    _chipAt(p, i) {
      if (p.row) { const q = p.row[Math.floor(i / p.high) % p.row.length]; return { x: q.x, y: 0.012 + (i % p.high) * 0.064 * p.size, z: q.z }; }
      const col = Math.floor(i / p.high), a = col * 2.4, r = col ? 0.47 : 0;
      return { x: p.x + Math.cos(a) * r + wobble(i * 3 + 1) * 0.012, y: 0.012 + (i % p.high) * 0.064, z: p.z + Math.sin(a) * r + wobble(i * 5) * 0.012 };
    }
    /** Send chips from one spot to another; resolves when the last one lands. */
    toss(amount, from, to, o) {
      o = o || {};
      const list = Table3D.chipLook(amount).slice(0, o.max || 12), dur = o.dur || 0.5, gap = o.gap === undefined ? 0.035 : o.gap;
      if (this.calm || !list.length) return Promise.resolve();
      list.forEach((c, i) => { this.flying.push({ c, t: -(o.delay || 0) - i * gap, dur, fx: from.x + wobble(i) * 0.25, fz: from.z + wobble(i * 7) * 0.25, tx: to.x + wobble(i * 3) * 0.2, tz: to.z + wobble(i * 11) * 0.2, y: i * 0.03, arc: o.arc === undefined ? 0.8 : o.arc }); });
      return this.after((o.delay || 0) + list.length * gap + dur, () => {});
    }

    // ---------------- Dice ----------------
    die(size, wild) {
      if (!this.dieParts) { this.dieParts = { geo: dieGeo(), map: dieTex(wild) }; this.dieParts.geo.userData.shared = true; this.dieMats = {}; }
      const look = (name, o) => this.dieMats[name] || ((this.dieMats[name] = new THREE.MeshPhongMaterial(Object.assign({ map: this.dieParts.map, shininess: 70, specular: 0x666666 }, o))).userData.shared = true, this.dieMats[name]);
      look('plain', {}); look('hit', { color: 0xffe08a, emissive: 0xb87400, emissiveIntensity: 0.55 }); look('dull', { color: 0x8b8378 });
      const m = new THREE.Mesh(this.dieParts.geo, this.dieMats.plain);
      m.castShadow = m.receiveShadow = true; m.scale.setScalar(size); m.rotation.order = 'YXZ';
      return this.prop(m);
    }
    /** Turn a die so `face` is on top, spun by yaw. */
    dieUp(m, face, yaw) { const r = DIE_UP[face]; m.quaternion.setFromEuler(new THREE.Euler(0, yaw || 0, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], 0, r[1]))); }

    // ---------------- Set-pieces ----------------
    ringAt(at, color, o) { o = o || {}; this.waves.push({ x: at.x, z: at.z, c: color, t: -(o.delay || 0), dur: o.dur || 0.9, to: o.to || 7, from: o.from || 0.6, a: o.alpha || 0.85 }); }
    burst(at, colors, n, o) {
      o = o || {};
      if (this.calm) n = Math.ceil(n / 4);
      for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = (o.v || 2) * (0.4 + Math.random()); this.sparks.push({ x: at.x, y: at.y === undefined ? 0.2 : at.y, z: at.z, vx: Math.cos(a) * v, vy: (o.up || 2) * (0.5 + Math.random()), vz: Math.sin(a) * v, t: -Math.random() * (o.spread || 0), max: 0.7 + Math.random() * 0.7, s: (o.s || 0.06) * (0.6 + Math.random()), c: colors[i % colors.length] }); }
    }
    confetti(at, n) { if (this.calm) return; for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = Math.random() * 2.6; this.debris.push({ x: at.x, y: 0.8, z: at.z, vx: Math.cos(a) * v, vy: 5 + Math.random() * 4.5, vz: Math.sin(a) * v, rx: Math.random() * 6, rz: Math.random() * 6, w: 7, t: -Math.random() * 0.35, max: 3.4, s: 0.06 + Math.random() * 0.06, c: [0xff3b5c, 0xffc93a, 0x4fa9d8, 0x86e6a4, 0xa97bd8][i % 5] }); } }
    /** Go dark for a moment. */
    darken(hold) { this.tween(0.25, (k) => { this.gloom = k; }, { ease: 'out', key: 'gloom' }).then(() => this.tween(0.7, (k) => { this.gloom = 1 - k; }, { delay: hold, key: 'gloom' })); }
    jolt(n) { if (!this.calm) this.shake = Math.max(this.shake, n); }

    /** A glass suit symbol rises off a card, trembles and shatters. About 1.3 s. */
    async breakGlass(suit, at) {
      const red = suit === 'H', glass = new THREE.MeshPhongMaterial({ color: red ? 0xff2f55 : 0x4b3a86, emissive: red ? 0xb00f30 : 0x2a1a66, emissiveIntensity: 0.55, shininess: 140, specular: 0xffffff, transparent: true, opacity: 0.93 });
      const g = this.prop(new THREE.Mesh(suitGeo(suit, 1.05, 0.42), glass));
      g.castShadow = true; g.scale.setScalar(0.01); g.position.set(at.x, 0.3, at.z);
      this.lookAt({ x: 0, z: 0, y: 2.6 }); this.feelAll('gasp', 1.8);
      this.tween(0.7, (k) => { this.push = k; }, { key: 'push' });
      await this.tween(0.75, (k) => { g.position.set(at.x * (1 - k), 0.3 + k * 2.1, at.z * (1 - k) + k * 0.3); g.scale.setScalar(0.15 + 0.85 * k); g.rotation.set(-0.75, (1 - k) * 5, 0); }, { ease: 'back', key: g });
      if (!this.props.has(g)) return;
      await this.tween(0.4, (k, raw) => { const j = this.calm ? 0 : raw * 0.07; g.position.x = Math.sin(raw * 90) * j; g.scale.setScalar(1 + 0.1 * Math.abs(Math.sin(raw * 9))); glass.emissiveIntensity = 0.55 + raw * 0.9; }, { ease: 'line', key: g });
      if (!this.props.has(g)) return;
      const base = g.position.clone(), flip = red ? 1 : -1; this.unprop(g);
      this.jolt(0.25);
      const colors = red ? [0xff2f55, 0xff6b86, 0xd3123a, 0xffb3c1] : [0x5a45a8, 0x8f7be0, 0x2f2168, 0xc9bdff];
      for (let i = 0; i < 90; i++) {
        let x, y; do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; } while (Math.pow(x * x + y * y - 0.55, 3) - x * x * y * y * y > 0);
        y *= flip;
        this.debris.push({ x: base.x + x, y: base.y + y * 0.75, z: base.z - y * 0.65, vx: x * 3.6 + Math.random() - 0.5, vy: 1.4 + Math.random() * 3.4, vz: -y * 2 + (Math.random() - 0.5) * 3.4, rx: Math.random() * 6, rz: Math.random() * 6, w: 5 + Math.random() * 9, t: 0, max: 2 + Math.random() * 1.1, s: 0.07 + Math.random() * 0.13, c: colors[i % 4] });
      }
      this.tween(0.7, (k) => { this.push = 1 - k; }, { delay: 0.7, key: 'push' });
    }

    /** Everything off the table; the players stay. */
    clear() {
      this.tweens = [];
      Array.from(this.cards).forEach((c) => this.drop(c)); Array.from(this.props).forEach((p) => this.unprop(p));
      this.chips.clear(); this.flying = []; this.debris = []; this.sparks = []; this.waves = [];
      this.shake = this.gloom = this.push = 0; this.setTurn(null);
      this.critters.forEach((c) => { c.until = 0; c.party = c.cry = false; c.hop = c.reach = c.nope = 0; c.look = null; c.paws.forEach((p) => { p.visible = true; }); if (c.gone) { c.gone = false; c.sink = 0; c.root.visible = true; } });
    }

    // ---------------- Frame ----------------
    /** Where a point above the table appears, in CSS px within the canvas. */
    pixel(x, y, z) { const v = new THREE.Vector3(x, y, z).project(this.camera); return { x: (v.x + 1) / 2 * this.over2d.clientWidth, y: (1 - v.y) / 2 * this.over2d.clientHeight }; }
    /** Where a player's name plate goes; `grow` is the way a long one extends from there. */
    plate(id) {
      const s = this.seats.get(id), k = s.size;
      if (s.side === 'N') return Object.assign(this.pixel(s.ex + 1.1, 0.4, s.ez - 1.15), { grow: 1 });
      if (s.side === 'S') return Object.assign(this.pixel(s.ex - 1.0, 0.1, s.ez + 0.6), { grow: -1 });
      if (s.side) return this.pixel(s.ex + (s.side === 'E' ? 1.25 : -1.25), -0.75, s.ez + 1.85);
      // Round tables: over the heads of those across from us, at the feet of the rest.
      const tall = s.kind === 'bunny' ? 3.4 : s.kind === 'fox' ? 2.75 : 2.5;
      if (s.fz > 0.3) return this.pixel(s.ex - s.fx * 1.05, tall * k, s.ez - s.fz * 1.05);
      if (s.fz < -0.3) return this.pixel(s.ex - s.fx * 1.75 * k, -1.1 - 2.4 * (-s.fz - 0.3), s.ez - s.fz * 2.3 * k);
      return this.pixel(s.ex - s.fx * 0.95, -0.9, s.ez + 1.75 * k);
    }

    /** Move time on. A long gap (a sleeping tab) just finishes whatever was moving. */
    step(dt) {
      this.t += dt;
      const t = this.t, live = this.tweens; this.tweens = [];
      const still = [];
      live.forEach((w) => {
        w.t += dt;
        if (w.t < 0) { still.push(w); return; }
        const raw = w.dur > 0 ? Math.min(1, w.t / w.dur) : 1;
        w.fn(w.ease(raw), raw);
        if (raw >= 1) w.done(); else still.push(w);
      });
      // Anything started meanwhile wins over what it replaced.
      const fresh = new Set(this.tweens.map((w) => w.key).filter(Boolean));
      this.tweens = still.filter((w) => !w.key || !fresh.has(w.key)).concat(this.tweens);
      dt = Math.min(dt, 0.05);
      this.props.forEach((p) => { if (p.userData.tick) p.userData.tick(this.t); });
      this._critters(dt); this._bits(dt); this._camera(dt);
      this.present();
    }

    _critters(dt) {
      const t = this.t;
      this.critters.forEach((c, id) => {
        const s = c.seat, back = s.fz < -0.3, mood = t < c.until ? c.mood : 'happy';
        if (t >= c.until) { c.party = false; c.cry = false; }
        Object.keys(c.mouths).forEach((m) => { c.mouths[m].visible = m === mood; });
        c.tears.visible = !!c.cry; c.tears.position.y = -((t * 0.9) % 0.5);
        const blink = c.away ? 0.1 : (t + c.phase) % 3.7 < 0.12 ? 0.12 : mood === 'gasp' ? 1.22 : 1;
        c.eyes.children.forEach((e) => { e.scale.y = blink; });
        // Turn toward whatever is happening.
        const f = c.root.rotation.y + c.cheat, p = c.root.position, look = c.look || { x: p.x + Math.sin(f), z: p.z + Math.cos(f) }, dx = look.x - p.x, dz = look.z - p.z;
        const side = dx * dx + dz * dz < 0.01 ? 0 : close(Math.atan2(dx, dz) - f, 0), k = Math.min(1, dt * 6);
        c.nope = Math.max(0, c.nope - dt * 1.1);
        c.lookX = lerp(c.lookX, clamp(side * 0.75, -0.8, 0.8), k); c.lookY = lerp(c.lookY, c.away ? 0.5 : look.y ? -0.25 : mood === 'sad' ? 0.42 : c.look ? 0.2 : 0, k);
        c.head.rotation.set(c.lookY + (back ? 0.3 : -0.22), c.lookX + Math.sin(c.nope * 19) * 0.42 * Math.min(1, c.nope * 2), Math.sin(t * 1.3 + c.phase) * 0.03);
        c.hop = Math.max(0, c.hop - dt * 1.5);
        // Everyone but the player whose turn it is sits in the shade.
        c.lit = lerp(c.lit, this.turn === null || this.turn === id ? 1 : 0.5, Math.min(1, dt * 7)); c.mat.color.setScalar(c.lit);
        const mine = this.turn === id, bob = Math.sin(t * 1.9 + c.phase) * 0.025, jump = c.party ? Math.abs(Math.sin(t * 7 + c.phase)) * 0.45 : Math.sin(c.hop * Math.PI) * 0.4;
        c.body.position.y = lerp(c.body.position.y, bob + jump + (mine ? 0.16 + Math.abs(Math.sin(t * 3.2)) * 0.13 : mood === 'sad' ? -0.16 : 0), Math.min(1, dt * 14)) ;
        c.body.rotation.x = lerp(c.body.rotation.x, mine ? 0.1 : mood === 'sad' ? 0.12 : 0, k);
        c.root.position.y = -c.sink * 3.4; c.root.rotation.z = c.sink * 0.5;
        c.reach = Math.max(0, c.reach - dt * 2);
        const r = Math.sin(c.reach * Math.PI);
        c.paws.forEach((m, q) => { m.position.set((q ? 1 : -1) * (0.72 - r * 0.35), 0.36 + r * 0.3 + (c.party ? jump + 0.5 : 0), 1.18 + r * (q ? 0.95 : 0.3)); });
      });
      const g = this.turnGlow; g.visible = this.turn !== null;
      if (g.visible) { const s = this.seats.get(this.turn), pulse = 0.5 + 0.5 * Math.sin(t * 4.2), n = this.glow || [8.4, 3.6]; g.position.set(s.x, 0.012, s.z); g.rotation.y = s.yaw; g.scale.set(n[0] + pulse * 0.9, 1, n[1] + 0.8 + pulse * 0.7); g.material.color.set(s.color); g.material.opacity = 0.65 + pulse * 0.35; }
    }

    _bits(dt) {
      const t = this.t, o = this.o;
      this.debris = this.debris.filter((b) => {
        b.t += dt;
        if (b.t < 0) return true;
        b.vy -= 9.8 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.rx += b.w * dt; b.rz += b.w * 0.7 * dt;
        if (b.y < 0.06 && Math.abs(b.x) < o.w && Math.abs(b.z) < o.d) { b.y = 0.06; b.vy *= -0.38; b.vx *= 0.6; b.vz *= 0.6; b.w *= 0.5; }
        return b.t < b.max;
      });
      this.bits.begin(); this.debris.forEach((b) => { if (b.t < 0) return; const s = b.s * Math.min(1, (b.max - b.t) * 2.5); this.bits.add(b.x, b.y, b.z, s, s, s * 0.6, 0, b.c, b.rx, b.rz); }); this.bits.end();
      this.sparks = this.sparks.filter((b) => { b.t += dt; if (b.t < 0) return true; b.vy -= 6.5 * dt; b.x += b.vx * dt; b.y = Math.max(0.05, b.y + b.vy * dt); b.z += b.vz * dt; return b.t < b.max; });
      this.glints.begin(); this.sparks.forEach((b) => { if (b.t < 0) return; const s = b.s * (1 - b.t / b.max); this.glints.add(b.x, b.y, b.z, s, s * 1.6, s, t * 5, b.c); }); this.glints.end();
      this.waves = this.waves.filter((w) => { w.t += dt; return w.t < w.dur; });
      this.rings.begin(); this.waves.forEach((w) => { if (w.t < 0) return; const k = ease.out(w.t / w.dur), m = this.rings.next(); m.position.set(w.x, 0.07, w.z); m.scale.setScalar(w.from + k * w.to); m.material.color.set(w.c); m.material.opacity = w.a * (1 - k); }); this.rings.end();
      const c = this.chipCopies; c.begin();
      this.chips.forEach((p) => p.list.forEach((q, i) => { const a = this._chipAt(p, i); c.add(a.x, a.y, a.z, p.size, p.size, p.size, i * 1.3, q); }));
      this.flying = this.flying.filter((f) => { f.t += dt; if (f.t < 0) return true; const raw = Math.min(1, f.t / f.dur), k = ease.inOut(raw); c.add(lerp(f.fx, f.tx, k), 0.05 + f.y + f.arc * 4 * raw * (1 - raw), lerp(f.fz, f.tz, k), 1, 1, 1, raw * 5, f.c, raw * 0.6); return raw < 1; });
      c.end();
    }

    /** Straight from the lobby: glide in low over the table while everyone hops up into their seat. */
    enter() {
      if (this.calm) return;
      this.near = 1; this.tween(0.85, (k) => { this.near = 1 - k; }, { ease: 'out', key: 'enter' });
      let i = 0; this.critters.forEach((c, id) => { if (c.gone) return; c.sink = 1; this.tween(0.36, (k) => { c.sink = 1 - k; }, { ease: 'back', delay: 0.1 + i++ * 0.05, key: 'sit' + id }); });
    }

    _camera(dt) {
      this.sun.intensity = 2.5 * (1 - this.gloom * 0.72); this.hemi.intensity = 1.35 * (1 - this.gloom * 0.5);
      this.hemi.color.set(0xfff1dc).lerp(this._night || (this._night = new THREE.Color(0x9b7bff)), this.gloom);
      // Wide enough for every player whatever the window's shape.
      const t = this.t, o = this.o, el = this.over2d, aspect = el.clientWidth / Math.max(1, el.clientHeight), cam = this.camera, size = Math.max(o.w / 6.1, o.d / 4.35 * 0.98) * (o.zoom || 1);
      const far = Math.max(1, 1.66 / aspect) * size * (1 - this.push * 0.09), drift = this.calm ? 0 : 1;
      this.shake = Math.max(0, this.shake - dt * 0.9);
      const j = this.shake * this.shake;
      cam.fov = 36; cam.aspect = aspect; cam.near = 1; cam.far = 110;
      cam.position.set(Math.sin(t * 0.17) * 0.16 * drift + Math.sin(t * 71) * j, (13.4 - this.near * 4.6) * far + Math.sin(t * 83) * j, (9.6 - this.near * 3.4) * far + Math.cos(t * 0.13) * 0.1 * drift);
      cam.lookAt(0, -0.35, (-0.2 - this.push * 0.25) * size + (o.aim || 0)); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    }
  }

  // ---------------- Fifty-two cards, four seats, thirteen tricks ----------------
  /**
   * The part Hearts and Spades share. Give each snapshot to sync(); it works out what's new.
   * hooks: { played(seat, card, code), taken(seat, codes, trickNo), settle(s) }
   */
  const PLAYED = { N: { x: 0, z: -1.5 }, E: { x: 2.95, z: 0 }, S: { x: 0, z: 1.5 }, W: { x: -2.95, z: 0 } }, PLAY = 1.42;
  /** Nothing is dealt or rolled until the flight in from the lobby is over. */
  const onScreen = (fn) => (global.Stage3D ? global.Stage3D.ready(fn) : fn());
  class Tricks {
    constructor(table, hooks) { this.t = table; this.h = hooks || {}; this.reset(); }
    reset() { this.hands = { N: [], E: [], S: [], W: [] }; this.trick = []; this.out = {}; this.hand = null; this.swept = null; this.raised = null; }
    clear() { this.t.clear(); this.reset(); }
    fan(seat, sec) { const h = this.hands[seat]; h.forEach((c, i) => { const p = this.t.fan(seat, i, h.length); if (sec) this.t.move(c, p, sec, { ease: 'out' }); else { this.t.cancel(c); this.t.put(c, p); } }); }
    /** Make a hand exactly n cards long, quietly. */
    count(seat, n, sec) {
      const h = this.hands[seat];
      if (h.length === n) return;
      while (h.length > n) this.t.drop(h.pop());
      while (h.length < n) { const s = this.t.seats.get(seat); h.push(this.t.card(null, { x: s.x, z: s.z, yaw: s.yaw, s: 0.86 })); }
      this.fan(seat, sec);
    }
    /** Riffle a fresh deck out to everyone; about 2.4 s. sizes: { seat: cards } */
    deal(sizes) {
      this.clear();
      const seats = Object.keys(sizes), total = seats.reduce((a, s) => a + sizes[s], 0);
      let k = 0; const go = [];
      for (let i = 0; k < total; i++) seats.forEach((s) => {
        const n = sizes[s]; if (i >= n) return;
        const c = this.t.card(null, { x: 0, z: 0, y: 0.03 + (total - k) * 0.018, yaw: 0.12 + (k % 5) * 0.012, s: 1 });
        this.hands[s][i] = c; const at = 0.3 + k * (1.75 / total); go.push(() => this.t.move(c, this.t.fan(s, i, n), 0.42, { arc: 0.7, delay: at, ease: 'out' })); k++;
      });
      const mine = this.hands; onScreen(() => { if (this.hands === mine) go.forEach((f) => f()); });
    }
    /** Pull a card from a hand and turn it into `code`. */
    draw(seat, code) { const h = this.hands[seat]; return this.t.reveal(h.length ? h.splice(Math.floor(h.length / 2 + wobble(code) * h.length / 2.2), 1)[0] : this.t.card(null, this.t.fan(seat, 0, 1)), code); }
    play(seat, code, now, big) {
      const c = this.draw(seat, code), at = PLAYED[seat], n = this.trick.length;
      this.trick.push({ seat, code, card: c });
      const pose = { x: at.x, y: 0.03 + n * 0.02, z: at.z, yaw: wobble(code) * 0.07, tilt: 0, flip: 0, s: PLAY };
      if (now) { this.t.cancel(c); this.t.put(c, pose); return; }
      const who = this.t.critters.get(seat); if (who) who.reach = 1;
      this.t.lookAt(at);
      this.t.move(c, pose, big ? 0.95 : 0.45, big ? { arc: 3.4, slam: true } : { arc: 1.25 });
      this.t.after(big ? 0.95 : 0.45, () => { if (this.h.played) this.h.played(seat, c, code); }, 'played' + code);
    }
    /** Whoever won the trick scoops it up, and it's gone. */
    sweep(seat, now) {
      const cards = this.trick; this.trick = []; this.raised = null; this.t.cancel('sweep'); this.t.cancel('raise');
      cards.forEach((q) => { this.t.cancel('dim' + q.code); this.t.dim(q.card, false); });
      const yaw = this.t.seats.get(seat).yaw, p = this.t.spot(seat, 0, -0.3);
      cards.forEach((q, i) => {
        if (now) { this.t.drop(q.card); return; }
        this.t.move(q.card, { x: 0, z: 0, y: 0.06 + i * 0.02, s: 1, yaw: close(q.card.userData.p.yaw, yaw), flip: 0 }, 0.2, { ease: 'out' }).then(() => this.t.move(q.card, { x: p.x, z: p.z, y: 0.1, s: 0.3, flip: DOWN }, 0.42, { arc: 1.1, delay: i * 0.03 })).then(() => this.t.drop(q.card));
      });
      if (this.h.taken) this.h.taken(seat, cards.map((q) => q.code), now);
    }
    /** s: a table snapshot. o: { now, big(code), winner, wait: extra seconds before the winner is shown } */
    sync(s, o) {
      const by = {}; s.seats.forEach((q) => { by[q.playerId] = q.seat; });
      const list = (s.trick || []).map((t) => ({ seat: by[t.playerId], code: t.card }));
      // Cards on the table that aren't in this trick belong to one that's over.
      if (this.trick.length && (!list.length || this.trick[0].code !== list[0].code)) { if (this.swept) this.sweep(this.swept, o.now); else { this.trick.forEach((q) => this.t.drop(q.card)); this.trick = []; } }
      this.swept = null;
      list.slice(this.trick.length).forEach((q) => this.play(q.seat, q.code, o.now, o.big && o.big(q.code)));
      s.seats.forEach((q) => { this.count(q.seat, q.cardsLeft, o.now ? 0 : 0.35); if (!o.now) this.fan(q.seat, 0.35); });
      if (o.winner && this.trick.length) {
        const seat = by[o.winner]; this.swept = seat;
        if (this.raised !== seat) {
          this.raised = seat;
          const w = this.trick.find((q) => q.seat === seat), late = o.now ? 0 : 0.95 + (o.wait || 0);
          this.trick.forEach((q) => { if (q !== w) this.t.after(late, () => this.t.dim(q.card, true), 'dim' + q.code); });
          if (w) this.t.after(late, () => { this.t.move(w.card, { y: 0.4, z: PLAYED[seat].z * 1.09, s: PLAY * 1.05 }, 0.3, { ease: 'back' }); this.t.lookAt(PLAYED[seat]); }, 'raise');
          this.t.after(o.now ? 0.4 : 2.5 + (o.wait || 0), () => { if (this.swept === seat) { this.swept = null; this.sweep(seat); } }, 'sweep');
        }
      }
    }
  }

  // ---------------- Host page glue ----------------
  /**
   * Run a director behind a host page.
   * o: { socket, director(table, env), table: options for Table3D, views: the page's views that show
   *      the table, back: views that keep it as a dimmed backdrop, events: socket events to follow,
   *      plates(): [[seat id or {x, y, z}, element]] — labels to keep over the scene }
   * Returns null without WebGL, or { view(name), on, lag(ms) }.
   */
  function start(o) {
    const main = document.querySelector('.host-main');
    if (!main || !global.WebGLRenderingContext) return null;
    const layer = document.createElement('div'), canvas = document.createElement('canvas'), shade = document.createElement('div');
    layer.className = 't3d-layer'; layer.hidden = true; canvas.className = 't3d-over'; shade.className = 't3d-shade'; layer.setAttribute('aria-hidden', 'true');
    layer.append(canvas, shade); main.insertBefore(layer, main.firstChild);
    let table = null, director = null, view = '', raf = 0, last = 0, dead = false, seen = null, lastView = '';
    const env = { css: (name) => global.getComputedStyle(document.body).getPropertyValue(name).trim() || '#cccccc' };

    function fit() { const d = Math.min(2, global.devicePixelRatio || 1), w = Math.round(layer.clientWidth * d), h = Math.round(layer.clientHeight * d); if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; } }
    function build() {
      if (table || dead) return !!table;
      const was = layer.hidden; layer.hidden = false;
      try { table = new Table3D(canvas, o.table); director = o.director(table, env); } catch (e) { console.warn('3D is not available here, keeping the 2D table.', e); table = null; dead = true; layer.remove(); return false; }
      layer.hidden = was; canvas._view3d = table;
      return true;
    }
    const live = () => !!table && !table.lost && !(view === 'final' && document.body.classList.contains('s3-podium')) && (o.views.includes(view) || (o.back || []).includes(view));
    const says = new Map();   // seat id → the speech bubble at that player's head
    function hush(id) { says.forEach((el, k) => { if (id === undefined || k === id) { el.remove(); says.delete(k); } }); }
    function placeSays() {
      says.forEach((el, id) => {
        const f = table.face(id);
        if (!f || !el.isConnected) { hush(id); return; }
        const h = el.offsetWidth / 2, far = f.r + h + 12, x = clamp(f.x + f.dx * far, h + 6, canvas.clientWidth - h - 6), y = clamp(f.y + f.dy * far, h + 6, canvas.clientHeight - h - 6);
        el.style.left = x.toFixed(1) + 'px'; el.style.top = y.toFixed(1) + 'px';
        el.style.setProperty('--tail', Math.atan2(x - f.x, f.y - y).toFixed(3) + 'rad');
      });
    }
    function frame(now) {
      raf = 0;
      if (!live() || document.hidden) return;
      const dt = Math.max(0, (now - last) / 1000); last = now;
      fit(); table.step(dt);
      if (o.views.includes(view) && table.seats) o.plates().forEach((q) => {
        const at = q[0], el = q[1], free = at && at.x !== undefined;
        if (!el || (!free && !table.seats.has(at))) return;
        const p = free ? table.pixel(at.x, at.y || 0, at.z) : table.plate(at), hw = el.offsetWidth / 2, hh = el.offsetHeight / 2, W = canvas.clientWidth, H = canvas.clientHeight;
        const x = clamp(p.x + (p.grow || 0) * hw, hw + 6, Math.max(hw + 6, W - hw - 6)), y = clamp(p.y, hh + 6, Math.max(hh + 6, H - hh - 6));
        el.style.setProperty('--tx', x.toFixed(1) + 'px'); el.style.setProperty('--ty', y.toFixed(1) + 'px');
      });
      placeSays();
      raf = global.requestAnimationFrame(frame);
    }
    function wake() {
      const on = live();
      const was = document.body.classList.contains('t3d');
      document.body.classList.toggle('t3d', on && o.views.includes(view));
      // The 2D table measures itself on resize: have it do that whenever it's uncovered.
      if (was && !on && table && table.lost) setTimeout(() => global.dispatchEvent(new Event('resize')));
      document.body.classList.toggle('t3d-back', on && !o.views.includes(view));
      layer.hidden = !on;
      if (on && !raf && !document.hidden) { last = global.performance.now(); raf = global.requestAnimationFrame(frame); }
    }
    function tell(kind, s) {
      if (!build()) return;
      seen = [kind, s];
      // Nothing is on screen to watch: just take up the new positions.
      const now = document.hidden || !live() || (global.performance.now() - last) > 1500;
      try { director.state(kind, s, now); } catch (e) { console.error('3D table:', e); }
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden && table) { if (seen && live()) director.state(seen[0], seen[1], true); wake(); } });
    Object.keys(o.events).forEach((ev) => o.socket.on(ev, (s) => tell(o.events[ev], s)));
    // If the graphics chip gives up, uncover the 2D table.
    (global.requestIdleCallback || ((f) => setTimeout(f, 400)))(() => { if (build()) { table.canvas.addEventListener('webglcontextlost', () => setTimeout(wake)); table.canvas.addEventListener('webglcontextrestored', () => setTimeout(wake)); } });

    return {
      view(name) { if (name === lastView) return; lastView = view = name; hush(); if (!o.views.includes(name) && !(o.back || []).includes(name)) { wake(); if (director) director.state('away', null, true); return; } build(); wake(); },
      get on() { return live(); },
      /** Let a player's character say an emoji. False if it isn't at the table right now. */
      say(pid, emoji) {
        const id = live() && o.views.includes(view) && !document.hidden ? director.emote(pid) : null;
        if (!id || !table.face(id)) return false;
        hush(id); table.hop(id);
        const el = document.createElement('div'); el.className = 'emote-bubble t3d-say'; el.textContent = emoji;
        says.set(id, el); main.appendChild(el); placeSays();
        el.addEventListener('animationend', () => { if (says.get(id) === el) hush(id); });
        return true;
      },
      /** Hold a sound back until the 3D card it belongs to has landed. */
      lag(ms, fn) { if (live()) setTimeout(fn, ms); else fn(); },
      get table() { return table; },
    };
  }

  Object.assign(Table3D, { start, onScreen, Tricks, PLAYED, KINDS, wobble, close, DOWN });
  global.Table3D = Table3D;
})(window);
