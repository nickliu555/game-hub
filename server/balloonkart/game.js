'use strict';

const { START_LEAD_MS } = require('../lead');
const Arena = require('../../public/balloonkart/js/arena');
const { driveCPU, LEVELS } = require('./cpu');

const MAX_PLAYERS = 4, MIN_KARTS = 2, MAX_NAME_LEN = 18;
const COLORS = ['#ff3d8b', '#22d3ff', '#ffc531', '#6dff6a'];
const PHASES = { LOBBY: 'LOBBY', COUNTDOWN: 'COUNTDOWN', PLAYING: 'PLAYING', FINAL: 'FINAL' };
const ROUND_MS = 180000;
const CPU_ONLY_MS = 10000;
const ITEMS = ['disc', 'bomb', 'spikes'];
const DRAW = ['disc', 'disc', 'disc', 'bomb', 'bomb', 'bomb', 'spikes', 'spikes'];
const DEFAULTS = { balloons: 3, cpuLevel: 'normal' };
const MIN_BALLOONS = 1, MAX_BALLOONS = 5;

const TICK = 1 / 60;
const KART_R = 1.15, GRAVITY = 24;
const TOP = 19, TOP_OVER = 27, REVERSE = 8.5;
const ROLL_MS = 900, SAFE_MS = 2200, SPIN_MS = 850, BOX_MS = 4000;
const OVER_MS = 5000;
const DISC_SPEED = 34, DISC_MS = 4200, DISC_BOUNCES = 5;
const ERUPT_MS = 190, BOMB_UP = 9.5;
// Soft lock-on: who the reticle picks out, and how small a miss it will put right.
const AIM_RANGE = 30, AIM_CONE = 0.3, AIM_HELP = 0.085, AIM_THROW = 0.18;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const round = (n) => Math.round(n * 1000) / 1000;

class Game {
  constructor() { this.reset(); }

  /** Back to an empty lobby; `keepConfig` holds on to the host's settings. */
  reset(keepConfig) {
    this.config = keepConfig ? this.config : { ...DEFAULTS };
    this.phase = PHASES.LOBBY;
    this.players = new Map();
    this.karts = [];
    this.boxes = [];
    this.shots = [];
    this.events = [];
    this.winnerId = null;
    this.serial = 0;
    this.countAt = this.goAt = this.endAt = 0;
    this.left = 0;
  }

  // ---------------- Lobby ----------------
  nameTaken(name) { return [...this.players.values()].some((p) => p.name.toLowerCase() === name.toLowerCase()); }
  freeColor() { return COLORS.find((c) => ![...this.players.values()].some((p) => p.color === c)); }

  join(id, name, socketId) {
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'round-in-progress' };
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(id) || id.startsWith('cpu-') || this.players.has(id)) return { ok: false, reason: 'bad-player-id' };
    name = typeof name === 'string' ? name.trim().slice(0, MAX_NAME_LEN) : '';
    if (!name) return { ok: false, reason: 'name-too-short' };
    if (this.nameTaken(name)) return { ok: false, reason: 'name-taken' };
    if (this.players.size >= MAX_PLAYERS) return { ok: false, reason: 'game-full' };
    const player = { id, name, color: this.freeColor(), socketId, isBot: false };
    this.players.set(id, player);
    return { ok: true, player: { id, name, color: player.color } };
  }

  addBot() {
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'not-lobby' };
    if (this.players.size >= MAX_PLAYERS) return { ok: false, reason: 'game-full' };
    let n = 1;
    while (this.players.has(`cpu-${n}`) || this.nameTaken(`CPU ${n}`)) n++;
    const id = `cpu-${n}`;
    this.players.set(id, { id, name: `CPU ${n}`, color: this.freeColor(), socketId: null, isBot: true });
    return { ok: true };
  }

  setConfig({ balloons, cpuLevel }) {
    if (this.phase !== PHASES.LOBBY) return { ok: false, reason: 'not-lobby' };
    if (balloons !== undefined) {
      if (!Number.isInteger(balloons) || balloons < MIN_BALLOONS || balloons > MAX_BALLOONS) return { ok: false, reason: 'bad-config' };
      this.config.balloons = balloons;
    }
    if (cpuLevel !== undefined) {
      if (!Object.hasOwn(LEVELS, cpuLevel)) return { ok: false, reason: 'bad-config' };
      this.config.cpuLevel = cpuLevel;
    }
    return { ok: true };
  }

  lobby() {
    const players = [...this.players.values()].map(({ id, name, color, socketId, isBot }) => ({ id, name, color, isBot, connected: isBot || !!socketId }));
    return {
      phase: this.phase, players, total: players.length, capacity: MAX_PLAYERS, config: { ...this.config },
      canStart: players.length >= MIN_KARTS && players.some((p) => !p.isBot),
    };
  }

  // ---------------- Round ----------------
  start(now, again = false) {
    if (this.phase !== (again ? PHASES.FINAL : PHASES.LOBBY) || !this.lobby().canStart) return false;
    this.karts = [...this.players.values()].map(({ id, name, color, isBot }, i) => {
      const [x, z] = Arena.STARTS[i];
      return {
        id, name, color, cpu: isBot, x, z, y: Arena.height(x, z), vx: 0, vz: 0, vy: 0, a: Math.atan2(-x, -z), yaw: 0,
        steer: 0, gas: false, brake: false, speed: 0, slip: 0, air: false,
        balloons: this.config.balloons, item: null, rollUntil: 0, overUntil: 0, safeUntil: 0, spinUntil: 0,
        pops: 0, place: 0, lastHit: 0, bumpAt: 0, aim: null, brain: {},
      };
    });
    this.boxes = Arena.BOXES.map(([x, z]) => ({ x, z, y: Arena.height(x, z), ready: 0 }));
    this.shots = [];
    this.events = [];
    this.winnerId = null;
    this.phase = PHASES.COUNTDOWN;
    this.countAt = now + (again ? 0 : START_LEAD_MS);
    this.goAt = this.countAt + 3000;
    this.endAt = this.goAt + ROUND_MS;
    this.left = 0;
    return true;
  }

  kart(id) { return this.karts.find((k) => k.id === id); }
  alive() { return this.karts.filter((k) => k.balloons > 0); }
  input(id, { d, g, b }) {
    const k = this.kart(id);
    if (!k || k.cpu) return;
    if (Number.isFinite(d)) k.steer = clamp(d, -1, 1);
    if (g !== undefined) k.gas = !!g;
    if (b !== undefined) k.brake = !!b;
  }
  release(id) { this.input(id, { d: 0, g: 0, b: 0 }); }

  use(k, now) {
    if (this.phase !== PHASES.PLAYING || !k || !k.balloons || !k.item || k.rollUntil > now || k.spinUntil > now) return false;
    const type = k.item, dx = Math.sin(k.a), dz = Math.cos(k.a);
    k.item = null;
    if (type === 'spikes') k.overUntil = now + OVER_MS;
    else {
      const shot = { id: ++this.serial, owner: k.id, type, x: k.x + dx * 0.6, z: k.z + dz * 0.6, y: k.y + 0.7, vy: 0, bounces: 0 };
      const help = k.cpu ? null : this.findAim(k, type, now), a = k.a + (help ? help.turn : 0), sx = Math.sin(a), sz = Math.cos(a);
      if (type === 'disc') Object.assign(shot, { vx: sx * DISC_SPEED, vz: sz * DISC_SPEED, until: now + DISC_MS });
      else { const v = help ? help.push : this.throwSpeed(k); Object.assign(shot, { vx: sx * v, vz: sz * v, vy: BOMB_UP, y: k.y + 1.4, until: now + 6000, landed: false }); }
      this.shots.push(shot);
    }
    this.events.push({ type: 'use', id: k.id, item: type });
    return true;
  }

  throwSpeed(k) { return 15 + Math.max(0, k.speed) * 0.7; }
  /** Could this shot travel from the kart to there without meeting a wall? */
  openLine(k, type, to) {
    const d = Math.hypot(to.x - k.x, to.z - k.z), n = Math.ceil(d / 0.5);
    let y = k.y;
    for (let i = 1; i < n; i++) {
      const x = k.x + (to.x - k.x) * i / n, z = k.z + (to.z - k.z) * i / n, h = Arena.height(x, z);
      if (Arena.PYLONS.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 0.5)) return false;
      if (type === 'bomb' ? h > k.y + 2.4 : h > y + 0.9) return false;
      y = type === 'bomb' ? y : Math.max(h, y - 0.13);
    }
    return true;
  }
  /**
   * The rival this kart is pointing nearest to, and the nudge its shot would get. `on` means the shot is
   * good if they hold their course; the nudge is capped, so a poor line still misses and a late swerve still dodges.
   */
  findAim(k, type, now) {
    let best = null;
    for (const r of this.karts) {
      if (r === k || !r.balloons || r.safeUntil > now) continue;
      const d = Math.hypot(r.x - k.x, r.z - k.z);
      if (d < 2.5 || d > AIM_RANGE) continue;
      const drop = k.y + 1.4 - (r.y + 0.55), air = (BOMB_UP + Math.sqrt(Math.max(0, BOMB_UP * BOMB_UP + 2 * GRAVITY * drop))) / GRAVITY;
      const time = type === 'bomb' ? air : d / DISC_SPEED, x = r.x + r.vx * time, z = r.z + r.vz * time;
      const miss = wrap(Math.atan2(x - k.x, z - k.z) - k.a), off = Math.min(Math.abs(miss), Math.abs(wrap(Math.atan2(r.x - k.x, r.z - k.z) - k.a)));
      if (off > AIM_CONE || !this.openLine(k, type, r)) continue;
      const score = off / AIM_CONE + d / AIM_RANGE * 0.6 - (k.aim && k.aim.id === r.id ? 0.2 : 0);
      if (best && best.score <= score) continue;
      const own = this.throwSpeed(k), need = Math.hypot(x - k.x, z - k.z) / air, push = clamp(need, own * (1 - AIM_THROW), own * (1 + AIM_THROW));
      best = { score, id: r.id, turn: clamp(miss, -AIM_HELP, AIM_HELP), push, on: Math.abs(miss) <= AIM_HELP && (type === 'disc' || Math.abs(need - push) * air < 3) };
    }
    return best;
  }

  /** Something harmful reached this kart. */
  hit(k, owner, how, now) {
    if (!k.balloons || k.safeUntil > now || k.overUntil > now) return false;
    k.balloons -= 1;
    k.lastHit = now;
    k.safeUntil = now + SAFE_MS;
    k.spinUntil = now + SPIN_MS;
    k.vx *= 0.35; k.vz *= 0.35;
    if (!k.air) k.vy = 5;
    k.air = true;
    if (owner && owner !== k) owner.pops += 1;
    const out = !k.balloons;
    if (out) { k.place = this.alive().length + 1; k.item = null; k.gas = k.brake = false; k.steer = 0; }
    this.events.push({ type: 'pop', id: k.id, by: owner ? owner.id : null, how, left: k.balloons, out });
    return true;
  }

  drive(k, now, dt) {
    const spinning = k.spinUntil > now, over = k.overUntil > now;
    const dx = Math.sin(k.a), dz = Math.cos(k.a);
    let fwd = k.vx * dx + k.vz * dz, side = k.vx * dz - k.vz * dx;
    if (!k.air) {
      const top = over ? TOP_OVER : TOP;
      if (spinning) fwd *= Math.exp(-dt * 2.4);
      else if (k.brake) fwd = fwd > 0.6 ? Math.max(0, fwd - 38 * dt) : Math.max(-REVERSE, fwd - 17 * dt);
      else if (k.gas) fwd = fwd < 0 ? Math.min(0.1, fwd + 40 * dt) : fwd + (top - fwd) * (1 - Math.exp(-dt * (over ? 2.6 : 1.55)));
      else fwd *= Math.exp(-dt * 1.25);
      side *= Math.exp(-dt * (spinning ? 2 : 6.5));
    }
    // Turning needs rolling wheels, eases off a little flat out, and flips when backing up.
    const bite = clamp(Math.abs(fwd) / 5, 0, 1) * (fwd < 0 ? -1 : 1) * (1 - 0.34 * clamp(fwd / TOP_OVER, 0, 1));
    const want = spinning ? 0 : -k.steer * 2.4 * bite * (k.air ? 0.45 : 1);
    k.yaw += (want - k.yaw) * (1 - Math.exp(-dt * 9));
    k.a = wrap(k.a + k.yaw * dt);
    k.vx = dx * fwd + dz * side; k.vz = dz * fwd - dx * side;

    // Across the floor one axis at a time, so a kart slides along any ledge it can't climb.
    const y0 = k.y;
    let bump = 0;
    const nx = k.x + k.vx * dt;
    if (this.fits(k, nx, k.z)) k.x = nx; else { bump = Math.max(bump, Math.abs(k.vx)); k.vx *= -0.3; }
    const nz = k.z + k.vz * dt;
    if (this.fits(k, k.x, nz)) k.z = nz; else { bump = Math.max(bump, Math.abs(k.vz)); k.vz *= -0.3; }
    const n = Arena.contain(k, KART_R);
    if (n) {
      const into = k.vx * n.x + k.vz * n.z;
      if (into < 0) { bump = Math.max(bump, -into); k.vx -= n.x * into * 1.3; k.vz -= n.z * into * 1.3; }
    }
    if (bump > 7) this.bump(k, bump, now);

    const floor = Arena.height(k.x, k.z);
    if (k.air) {
      k.vy -= GRAVITY * dt; k.y += k.vy * dt;
      if (k.y <= floor) {
        if (k.vy < -7) this.events.push({ type: 'land', id: k.id });
        k.y = floor; k.vy = 0; k.air = false;
      }
    } else {
      // Stay glued to slopes; leave the ground when it drops away faster than gravity can follow.
      const fall = k.vy * dt - GRAVITY * dt * dt;
      if (floor < y0 + fall - 0.02 && y0 - floor > 0.12) { k.air = true; k.vy -= GRAVITY * dt; k.y = y0 + k.vy * dt; }
      else { k.vy = clamp((floor - y0) / dt, -9, 9); k.y = floor; }
    }
    k.speed = k.vx * Math.sin(k.a) + k.vz * Math.cos(k.a);
    k.slip = k.vx * Math.cos(k.a) - k.vz * Math.sin(k.a);
  }

  /** Can a kart at its present height roll onto this spot? */
  fits(k, x, z) {
    const sx = Math.sign(x - k.x) * KART_R * 0.8, sz = Math.sign(z - k.z) * KART_R * 0.8;
    return Arena.height(x, z) <= k.y + Arena.STEP && (Arena.height(x + sx, z + sz) <= k.y + Arena.STEP + 0.5 || Arena.height(k.x, k.z) > k.y + Arena.STEP);
  }
  bump(k, power, now) {
    if (now - k.bumpAt < 220) return;
    k.bumpAt = now;
    this.events.push({ type: 'bump', id: k.id, power: round(power) });
  }

  collide(now) {
    const list = this.alive();
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j], dx = b.x - a.x, dz = b.z - a.z, gap = Math.hypot(dx, dz);
      if (gap >= KART_R * 2 || Math.abs(a.y - b.y) > 1.6) continue;
      const ux = gap ? dx / gap : 1, uz = gap ? dz / gap : 0, push = (KART_R * 2 - gap) / 2;
      this.shove(a, -ux * push, -uz * push); this.shove(b, ux * push, uz * push);
      const into = (a.vx - b.vx) * ux + (a.vz - b.vz) * uz;
      if (into > 0) {
        const f = into * 0.75;
        a.vx -= ux * f; a.vz -= uz * f; b.vx += ux * f; b.vz += uz * f;
        if (into > 5) this.bump(a, into, now);
      }
      if (a.overUntil > now && b.overUntil <= now) this.hit(b, a, 'spikes', now);
      else if (b.overUntil > now && a.overUntil <= now) this.hit(a, b, 'spikes', now);
    }
  }
  shove(k, dx, dz) {
    if (Arena.height(k.x + dx, k.z + dz) <= k.y + Arena.STEP) { k.x += dx; k.z += dz; }
    Arena.contain(k, KART_R);
  }

  /** A bomb goes off the moment it lands, and the ground there keeps erupting until its time is up. */
  land(s, now) {
    s.landed = true; s.until = now + Arena.ORB.ms; s.nextAt = now + ERUPT_MS;
    this.events.push({ type: 'boom', x: round(s.x), y: round(s.y), z: round(s.z) });
    this.scorch(s, now, 3.6, 9);
  }
  /** Burn whoever is in the fire. It's out before anyone's protection is, so one bomb costs a kart one balloon at most. */
  scorch(s, now, tall, push) {
    const owner = this.kart(s.owner);
    for (const k of this.alive()) {
      if (k === owner || this.alive().length < 2) continue;
      const dx = k.x - s.x, dz = k.z - s.z, d = Math.hypot(dx, dz);
      if (d > Arena.ORB.reach || Math.abs(k.y - s.y) > tall) continue;
      if (this.hit(k, owner, 'bomb', now)) { const f = push / Math.max(1, d); k.vx += dx * f; k.vz += dz * f; k.vy = 8; }
    }
  }
  erupt(s, now) {
    this.scorch(s, now, 2.4, 6);
    if (now < s.nextAt) return;
    s.nextAt = now + ERUPT_MS;
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * Arena.ORB.reach * 0.85, x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
    if (Arena.inside(x, z, 1)) this.events.push({ type: 'erupt', x: round(x), y: round(Arena.height(x, z)), z: round(z) });
  }

  /** Move a disc or bomb; false once it's gone. */
  fly(s, now, dt) {
    if (now >= s.until) { if (s.type === 'bomb' && !s.landed) { this.land(s, now); return true; } if (!s.landed) this.events.push({ type: 'fizzle', x: round(s.x), y: round(s.y), z: round(s.z) }); return false; }
    if (this.alive().length < 2) return false;
    if (s.landed) { this.erupt(s, now); return true; }
    const r = s.type === 'disc' ? 0.6 : 0.5;
    let bounced = false;
    const tall = (x, z) => Arena.height(x, z) > s.y + (s.type === 'disc' ? 0.35 : 0.1);
    if (tall(s.x + s.vx * dt, s.z)) { s.vx = -s.vx; bounced = true; } else s.x += s.vx * dt;
    if (tall(s.x, s.z + s.vz * dt)) { s.vz = -s.vz; bounced = true; } else s.z += s.vz * dt;
    const n = Arena.contain(s, r);
    if (n) { const into = s.vx * n.x + s.vz * n.z; if (into < 0) { s.vx -= 2 * into * n.x; s.vz -= 2 * into * n.z; } bounced = true; }
    const floor = Arena.height(s.x, s.z);
    if (s.type === 'disc') {
      // Hugs the floor, and drifts down when it sails off a ledge.
      const want = floor + 0.7;
      s.y = s.y > want ? Math.max(want, s.y - 9 * dt) : want;
      if (bounced && ++s.bounces > DISC_BOUNCES) { this.events.push({ type: 'fizzle', x: round(s.x), y: round(s.y), z: round(s.z) }); return false; }
      if (bounced) this.events.push({ type: 'ricochet', x: round(s.x), y: round(s.y), z: round(s.z) });
    } else {
      s.vy -= GRAVITY * dt; s.y += s.vy * dt;
      if (bounced) { s.vx *= 0.4; s.vz *= 0.4; }
      if (s.y <= floor + 0.55) { s.y = floor + 0.55; this.land(s, now); return true; }
    }
    const reach = s.type === 'disc' ? 1.75 : 1.6;
    for (const k of this.alive()) {
      if (k.id === s.owner || Math.hypot(k.x - s.x, k.z - s.z) > reach || Math.abs(k.y + 0.7 - s.y) > 1.5) continue;
      if (s.type === 'bomb') { s.y = floor + 0.55; this.land(s, now); return true; }
      if (k.safeUntil > now) continue;                 // a flashing kart lets it through
      this.hit(k, this.kart(s.owner), 'disc', now);
      return false;
    }
    return true;
  }

  /** Bring the round up to `now` in steps short enough that nothing skips through a wall. */
  step(now, dt) {
    if (this.phase === PHASES.COUNTDOWN && now >= this.goAt) this.phase = PHASES.PLAYING;
    if (this.phase !== PHASES.PLAYING) return;
    this.left += Math.min(dt, 0.25);
    while (this.left >= TICK - 1e-6 && this.phase === PHASES.PLAYING) { this.left -= TICK; this.tick(now, TICK); }
  }

  tick(now, dt) {
    for (const k of this.karts) {
      if (!k.balloons) continue;
      if (k.cpu) driveCPU(this, k, now, dt, Arena);
      this.drive(k, now, dt);
      k.aim = !k.cpu && k.rollUntil <= now && (k.item === 'disc' || k.item === 'bomb') ? this.findAim(k, k.item, now) : null;
      if (k.item && k.rollUntil && now >= k.rollUntil) { k.rollUntil = 0; this.events.push({ type: 'ready', id: k.id, item: k.item }); }
      if (k.item || k.overUntil > now) continue;
      const box = this.boxes.find((b) => b.ready <= now && Math.hypot(b.x - k.x, b.z - k.z) < 2.3 && Math.abs(b.y - k.y) < 2.6);
      if (!box) continue;
      box.ready = now + BOX_MS;
      k.item = DRAW[Math.floor(Math.random() * DRAW.length)];
      k.rollUntil = now + ROLL_MS;
      this.events.push({ type: 'pickup', id: k.id, x: box.x, y: round(box.y), z: box.z });
    }
    this.collide(now);
    this.shots = this.shots.filter((s) => this.fly(s, now, dt));

    const alive = this.alive();
    // Nobody wants to watch three minutes of CPUs once every person is out.
    if (alive.length > 1 && alive.every((k) => k.cpu)) this.endAt = Math.min(this.endAt, now + CPU_ONLY_MS);
    if (alive.length > 1 && now < this.endAt) return;
    alive.sort((a, b) => b.balloons - a.balloons || b.pops - a.pops || a.lastHit - b.lastHit);
    const ranked = alive.concat(this.karts.filter((k) => !k.balloons).sort((a, b) => a.place - b.place));
    ranked.forEach((k, i) => { k.place = i + 1; });
    this.winnerId = ranked[0].id;
    this.phase = PHASES.FINAL;
  }

  snapshot(now) {
    const counting = this.phase === PHASES.COUNTDOWN && now >= this.countAt;
    return {
      t: now, phase: this.phase, winnerId: this.winnerId, max: this.config.balloons,
      count: counting ? Math.max(1, Math.ceil((this.goAt - now) / 1000)) : 0,
      seconds: Math.max(0, Math.ceil((this.endAt - now) / 1000)),
      karts: this.karts.map((k) => ({
        id: k.id, name: k.name, color: k.color, cpu: k.cpu, x: round(k.x), y: round(k.y), z: round(k.z), a: round(k.a),
        speed: round(k.speed), slip: round(k.slip), steer: round(k.steer), air: k.air, brake: k.brake,
        balloons: k.balloons, item: k.item, rolling: k.rollUntil > now, over: k.overUntil > now,
        safe: k.safeUntil > now, spin: k.spinUntil > now ? round(1 - (k.spinUntil - now) / SPIN_MS) : 0, place: k.place, pops: k.pops,
        aim: k.aim && k.balloons ? { id: k.aim.id, on: k.aim.on } : null,
      })),
      boxes: this.boxes.map((b) => b.ready <= now),
      shots: this.shots.map((s) => ({ id: s.id, type: s.type, x: round(s.x), y: round(s.y), z: round(s.z), landed: !!s.landed, left: s.landed ? round((s.until - now) / 1000) : 0 })),
    };
  }
}

module.exports = { Game, PHASES, MAX_PLAYERS, ROUND_MS, ROLL_MS, SAFE_MS, ITEMS };
