/* Game Hub — the characters players appear as in 3D (needs kit3d.js and models3d.js).
 *
 * critter() is the small animal that sits at the card tables. CAST has standing
 * characters for the games that have none of their own; each is about 4 units tall, stands on y = 0,
 * faces +z and wears the player's color. A character is { root, body, head, tall,
 * mat, eyes?, mouths?, paws?, legs?, lean? } — stage3d.js brings it to life.
 */
(function (global) {
  'use strict';
  const K = global.Kit3D, M = global.Models3D;
  if (!K || !M) return;
  const { THREE, tint, merge, ball, rod, lathe } = K;
  const KINDS = ['bear', 'cat', 'fox', 'bunny', 'frog', 'pig', 'chick', 'mouse'], TAU = Math.PI * 2;

  /** A small round animal in the seat's color, paws on the table. s: a seat from Table3D. */
  function critter(line, s, i) {
    const c = new THREE.Color(s.color), hex = c.getHex(), deep = c.clone().multiplyScalar(0.55).getHex(), pale = c.clone().lerp(new THREE.Color(0xffffff), 0.72).getHex(), cream = 0xfff4e6, pink = 0xffb7c8, k9 = s.kind;
    const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(), mat = K.toon(), back = s.fz < -0.3 ? 1.4 : 1;
    root.position.set(s.ex - s.fx * back * s.size, 0, s.ez - s.fz * back * s.size); root.rotation.y = Math.atan2(s.fx, s.fz); root.scale.setScalar(s.size);
    body.add(K.solid(merge([tint(new THREE.SphereGeometry(1, 28, 20).scale(0.92, 1.35, 0.78).translate(0, -0.75, 0), hex), tint(new THREE.SphereGeometry(0.8, 22, 16).scale(0.72, 1.1, 0.4).translate(0, -0.7, 0.5), pale)]), mat, line));
    const skull = [tint(new THREE.SphereGeometry(0.86, 32, 24).scale(1.06, 0.94, 0.96), hex)], ears = [];
    if (k9 === 'chick') skull.push(tint(new THREE.ConeGeometry(0.2, 0.36, 18).rotateX(Math.PI / 2).scale(1.2, 0.75, 1).translate(0, -0.1, 0.94), 0xff9a2e));
    else if (k9 === 'pig') skull.push(tint(new THREE.SphereGeometry(0.34, 22, 16).scale(1.05, 0.8, 0.55).translate(0, -0.12, 0.82), pale), ...[-1, 1].map((k) => tint(ball(0.062).scale(0.8, 1.2, 0.6).translate(k * 0.12, -0.1, 1.0), deep)));
    else if (k9 === 'frog') skull.push(tint(new THREE.SphereGeometry(0.62, 22, 16).scale(1.2, 0.55, 0.7).translate(0, -0.32, 0.42), pale));
    else skull.push(tint(new THREE.SphereGeometry(0.4, 22, 16).scale(1.15, 0.78, 0.7).translate(0, -0.2, 0.66), cream), tint(ball(0.1).scale(1.35, 0.85, 0.8).translate(0, -0.04, 0.97), 0x3a2024));
    [-1, 1].forEach((k) => {
      if (k9 === 'bear') ears.push(tint(ball(0.3).scale(1, 1, 0.55).translate(k * 0.66, 0.66, 0), hex), tint(ball(0.18).scale(1, 1, 0.5).translate(k * 0.66, 0.66, 0.13), pale));
      else if (k9 === 'mouse') ears.push(tint(ball(0.5).scale(1, 1, 0.35).translate(k * 0.78, 0.68, -0.08), hex), tint(ball(0.34).scale(1, 1, 0.35).translate(k * 0.78, 0.68, 0.06), pink));
      else if (k9 === 'bunny') ears.push(tint(ball(0.24).scale(0.85, 2.9, 0.5).rotateZ(-k * 0.2).translate(k * 0.42, 1.25, -0.05), hex), tint(ball(0.14).scale(0.8, 3.4, 0.4).rotateZ(-k * 0.2).translate(k * 0.42, 1.25, 0.07), pink));
      else if (k9 === 'pig') ears.push(tint(new THREE.ConeGeometry(0.3, 0.5, 18).scale(1, 1, 0.5).rotateX(0.55).rotateZ(-k * 0.5).translate(k * 0.55, 0.72, 0.16), hex));
      else if (k9 === 'frog') ears.push(tint(ball(0.3).translate(k * 0.42, 0.66, 0.3), hex));
      else if (k9 === 'chick') { if (k > 0) ears.push(...[-0.5, 0, 0.5].map((a) => tint(ball(0.1).scale(0.8, 2.3, 0.8).translate(0, 0.2, 0).rotateZ(a).translate(0, 0.78, 0), hex))); }
      else { const w = k9 === 'fox' ? 0.36 : 0.32, h = k9 === 'fox' ? 0.82 : 0.6; ears.push(tint(new THREE.ConeGeometry(w, h, 20).scale(1, 1, 0.6).rotateZ(-k * 0.32).translate(k * 0.56, 0.82, 0), hex), tint(new THREE.ConeGeometry(w * 0.6, h * 0.7, 18).scale(1, 1, 0.5).rotateZ(-k * 0.32).translate(k * 0.55, 0.78, 0.12), k9 === 'fox' ? cream : pink)); if (k9 === 'fox') ears.push(tint(ball(0.15).scale(0.75, 1.2, 0.6).rotateZ(-k * 0.32).translate(k * 0.66, 1.14, 0), deep)); }
    });
    head.add(K.solid(merge(skull.concat(ears)), mat, line));
    const flat = K.flat(), eyes = new THREE.Group(), cheek = [], frog = k9 === 'frog';
    [-1, 1].forEach((k) => {
      const e = new THREE.Mesh(merge((frog ? [tint(ball(0.21).scale(1, 1.05, 0.5), 0xffffff)] : []).concat([tint(ball(0.17).scale(0.9, 1.12, frog ? 0.72 : 0.5), 0x1b1518), tint(ball(0.06, -0.05, 0.07, frog ? 0.1 : 0.07), 0xffffff), tint(ball(0.03, 0.06, -0.05, frog ? 0.11 : 0.08), 0xffffff)])), flat);
      if (frog) { e.position.set(k * 0.42, 0.68, 0.5); e.rotation.y = k * 0.2; } else { e.position.set(k * 0.36, 0.1, 0.76); e.rotation.y = k * 0.38; }
      eyes.add(e); cheek.push(tint(ball(0.14).scale(1.1, 0.7, 0.4).rotateY(k * 0.75).translate(k * 0.6, -0.17, 0.6), 0xff8f9f));
    });
    const my = k9 === 'chick' ? -0.12 : k9 === 'pig' ? -0.14 : 0, mz = k9 === 'chick' || k9 === 'pig' ? -0.08 : frog ? -0.07 : 0;
    const arc = (bend) => merge([-3, -2, -1, 0, 1, 2].map((n) => { const w = frog ? 0.1 : 0.05, at = (m) => [m * w, -0.26 + my + bend * (m * m * 0.014 - 0.04), 0.935 + mz - m * m * (frog ? 0.018 : 0.008)]; return tint(rod(at(n), at(n + 1), 0.017, 6), 0x3a2024); }));
    const mouths = { happy: new THREE.Mesh(arc(1), flat), sad: new THREE.Mesh(arc(-1), flat), gasp: new THREE.Mesh(tint(ball(0.1).scale(0.8, 1.15, 0.5).translate(0, -0.29 + my, 0.92 + mz), 0x6a1f2c), flat) };
    const tears = new THREE.Mesh(merge([-1, 1].map((k) => tint(ball(0.07).scale(0.8, 1.35, 0.6).translate(k * 0.42, frog ? 0.4 : -0.1, 0.84), 0x9fdcff))), K.flat({ transparent: true, opacity: 0.9 }));
    head.add(eyes, new THREE.Mesh(merge(cheek), flat), mouths.happy, mouths.sad, mouths.gasp, tears);
    head.position.set(0, 1.02, 0.08); body.add(head);
    const paws = [-1, 1].map((k) => { const m = K.solid(tint(ball(0.24).scale(1, 0.8, 1.25), pale), mat, line); m.position.set(k * 0.72, 0.36, 1.18); root.add(m); return m; });
    // Whoever sits side-on turns a little toward the camera.
    const cheat = -s.fx * 0.55 * (1 - Math.abs(s.fz)); body.rotation.y = cheat;
    root.add(body);
    return { seat: s, cheat, mat, lit: 1, root, body, head, eyes, mouths, tears, paws, pale, mood: 'happy', until: 0, hop: 0, look: null, lookX: 0, lookY: 0, reach: 0, nope: 0, sink: 0, gone: false, phase: i * 1.7, away: false };
  }

  // ---------------- Standing characters ----------------
  const shades = (color) => { const c = new THREE.Color(color); return { hex: c.getHex(), deep: c.clone().multiplyScalar(0.55).getHex(), pale: c.clone().lerp(new THREE.Color(0xffffff), 0.72).getHex() }; };
  /** Eyes in their own group so they can blink. */
  function eyes(x, y, z, r, white) {
    const g = new THREE.Group(), mat = K.flat();
    [-1, 1].forEach((k) => { const e = new THREE.Mesh(merge((white ? [tint(M.orb(r * 1.6, 0, 0, -r * 0.3, 0.95, 1.12, 0.6), 0xffffff)] : []).concat([tint(M.orb(r, 0, 0, white ? r * 0.35 : 0, 0.9, 1.15, 0.6), 0x1b1518), tint(M.orb(r * 0.34, -r * 0.25, r * 0.42, r * (white ? 0.85 : 0.5)), 0xffffff)])), mat); e.position.set(k * x, y, z); g.add(e); });
    return g;
  }
  const smile = (w, y, z, r, c, bend) => tint(M.tube([[-w, y + (bend || w * 0.45), z - w * 0.18], [0, y, z], [w, y + (bend || w * 0.45), z - w * 0.18]], r, 16), c || 0x3a2024);
  const cheeks = (x, y, z, r, c) => [-1, 1].map((k) => tint(M.orb(r, k * x, y, z, 1.1, 0.7, 0.45), c || 0xff8f9f));
  function person(tall, o) {
    const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(), mat = K.toon();
    root.add(body); body.add(head);
    return Object.assign({ root, body, head, mat, tall }, o);
  }
  const put = (c, line, parent, geos, x, y, z) => { const m = K.solid(merge(geos), c.mat, line); m.position.set(x || 0, y || 0, z || 0); (parent || c.body).add(m); return m; };
  const feet = (c, line, color, x, r) => [-1, 1].map((k) => put(c, line, c.root, [tint(M.orb(r, k * x, r * 0.55, r * 0.35, 1, 0.6, 1.35), color)]));
  const hands = (c, line, color, x, y, z, r) => [-1, 1].map((k) => put(c, line, c.body, [tint(M.orb(r, 0, 0, 0), color)], k * x, y, z));

  const CAST = {
    animal(line, color, i, kind) {
      const c = critter(line, { color, kind: kind || KINDS[i % 8], fx: 0, fz: 1, ex: 0, ez: 0, size: 1 }, i), holder = new THREE.Group();
      holder.add(c.root); c.root.position.set(0, 2.05, 0); c.tears.visible = c.mouths.sad.visible = c.mouths.gasp.visible = false;
      c.paws.forEach((p, k) => p.position.set((k ? 1 : -1) * 0.86, -0.45, 0.42));
      [-1, 1].forEach((k) => c.root.add(K.solid(tint(M.orb(0.3, k * 0.42, -1.95, 0.3, 1, 0.55, 1.3), c.pale), c.mat, line)));
      return { root: holder, body: c.body, head: c.head, headY: 1.02, paws: c.paws, pawY: -0.45, mouths: c.mouths, eyes: c.eyes, mat: c.mat, tears: c.tears, tall: 4.1 };
    },
    /** Four legs, and patches in the player's color. `coat` repaints it (the Pink Cow). */
    cow(line, color, i, coat) {
      const { hex } = shades(color), c = person(3.4, { lean: 0.55, legs: [] }), hide = coat || 0xfffaf2, dark = coat ? 0xd96a98 : 0x5a4038;
      const patch = (x, y, z) => Math.sin(x * 2.6 + 1.2) * Math.cos(z * 2.1 + x) + y * 0.32 > 0.42 ? hex : hide;
      put(c, line, null, [tint(M.fine(1.05, 0, 0, -0.5, 1, 0.92, 1.35), patch), tint(M.orb(0.42, 0, -0.78, -1.0, 1, 0.6, 1), 0xffb3c6), tint(M.tube([[0, 0.45, -1.8], [0.1, 0.35, -2.2], [0.25, -0.2, -2.3]], 0.07, 14), hide), tint(M.orb(0.17, 0.27, -0.32, -2.3), dark)]);
      c.legs = [[-0.55, 0.35], [0.55, 0.35], [-0.55, -1.25], [0.55, -1.25]].map(([x, z]) => { const l = new THREE.Group(); l.position.set(x, -0.55, z); l.add(K.solid(merge([tint(new THREE.CylinderGeometry(0.25, 0.22, 1.05, 16).translate(0, -0.45, 0), hide), tint(new THREE.CylinderGeometry(0.24, 0.27, 0.26, 16).translate(0, -1.02, 0), dark)]), c.mat, line)); c.body.add(l); return l; });
      c.head.add(K.solid(merge(M.cowHead(hex, coat)), c.mat, line)); c.head.position.set(0, 0.72, 0.95); c.body.position.y = 1.7;
      return c;
    },
    /** A cheerful building block. */
    cube(line, color) {
      const { hex, deep, pale } = shades(color), c = person(3.4);
      put(c, line, null, [tint(M.rbox(2.3, 2.3, 2.3, 0.34, 10).translate(0, 1.75, 0), hex)]); feet(c, line, deep, 0.55, 0.4); c.paws = hands(c, line, pale, 1.45, 1.5, 0.4, 0.29); c.pawY = 1.5;
      c.eyes = eyes(0.42, 2.0, 1.17, 0.19, true); c.head.add(c.eyes, new THREE.Mesh(merge([smile(0.34, 1.35, 1.2, 0.05, deep), ...cheeks(0.82, 1.55, 1.13, 0.17)]), K.flat()));
      return c;
    },
    /** An animal with a little gold crown. */
    royal(line, color, i) {
      const c = CAST.animal(line, color, i), g = [tint(lathe([[0.4, 0], [0.46, 0], [0.46, 0.2], [0.4, 0.2], [0.4, 0]], 30), 0xffc23a)];
      for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; g.push(tint(new THREE.ConeGeometry(0.17, 0.36, 4).rotateY(Math.PI / 4).scale(1, 1, 0.3).translate(0, 0.32, 0.43).rotateY(a), 0xffc23a), tint(M.orb(0.06, 0, 0.52, 0.43).rotateY(a), k % 2 ? 0xff5a7a : 0x59b7ff)); }
      const crown = K.solid(merge(g), K.toon(), line); crown.position.set(0, 0.8, 0.02); crown.rotation.x = -0.08; c.head.add(crown); c.crown = crown; c.tall = 4.5;
      return c;
    },
  };

  global.Cast3D = { KINDS, CAST, critter };
})(window);
