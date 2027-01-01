'use strict';

/** reach: how far they'll take a shot, aim: how well lined up it has to be, wait: pause before using an item, gas: top pedal. */
const LEVELS = {
  easy: { reach: 14, aim: 0.3, wait: [1800, 3600], think: 420, lift: 0.3 },
  normal: { reach: 22, aim: 0.2, wait: [700, 1900], think: 220, lift: 0.1 },
  hard: { reach: 30, aim: 0.12, wait: [150, 700], think: 90, lift: 0 },
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const LOOKS = [0, 0.35, -0.35, 0.75, -0.75, 1.25, -1.25, 1.9, -1.9];

/** How far a kart could roll in this direction before something stops it. */
function clear(Arena, k, a, far, fires = []) {
  let y = k.y;
  for (let d = 1.4; d <= far; d += 1.1) {
    const x = k.x + Math.sin(a) * d, z = k.z + Math.cos(a) * d, h = Arena.height(x, z);
    if (!Arena.inside(x, z, 1.5) || h > y + 0.65 || Arena.PYLONS.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 1.5)) return d;
    if (fires.some((f) => Math.hypot(f.x - x, f.z - z) < Arena.ORB.reach + 1)) return d;
    y = Math.max(h, y - 1.2);
  }
  return far;
}

function driveCPU(game, k, now, dt, Arena) {
  const level = LEVELS[game.config.cpuLevel], b = k.brain;
  const far = (t) => Math.hypot(t.x - k.x, t.z - k.z);
  const nearest = (list) => list.reduce((best, t) => (!best || far(t) < far(best) ? t : best), null);
  const rivals = game.alive().filter((r) => r !== k);
  const rival = nearest(rivals.filter((r) => r.safeUntil <= now)) || nearest(rivals);

  // Wedged against something: back out, turning the nose towards open floor.
  if (k.gas && Math.abs(k.speed) < 1.6 && !k.air && k.spinUntil <= now) b.stuck = (b.stuck || 0) + dt; else b.stuck = 0;
  if (b.stuck > 0.55) { b.backUntil = now + 750 + Math.random() * 350; b.turn = clear(Arena, k, k.a + 0.9, 9) > clear(Arena, k, k.a - 0.9, 9) ? 1 : -1; b.stuck = 0; }
  if (b.backUntil > now) { k.gas = false; k.brake = true; k.steer = b.turn; return; }
  k.brake = false;

  if (now >= (b.thinkAt || 0)) {
    b.thinkAt = now + level.think * (0.7 + Math.random() * 0.6);
    const danger = rivals.find((r) => r.overUntil > now && far(r) < 16), box = nearest(game.boxes.filter((x) => x.ready <= now && Math.abs(x.y - k.y) < 3.2));
    let goal = rival;
    if (danger && k.overUntil <= now) goal = { x: k.x * 2 - danger.x, z: k.z * 2 - danger.z };
    else if (k.overUntil <= now && !k.item && box) goal = box;
    b.near = goal ? far(goal) : 99;
    if (goal) {
      const want = Math.atan2(goal.x - k.x, goal.z - k.z), reach = Math.min(12, far(goal) + 1.5);
      // Steer round a rival's fire, unless they're already in it: then any way out will do.
      const fires = game.shots.filter((s) => s.landed && s.owner !== k.id && far(s) > Arena.ORB.reach + 1);
      let best = -Infinity;
      for (const o of LOOKS) {
        const open = clear(Arena, k, want + o, reach, fires), score = open / reach * 3 - Math.abs(o) - Math.abs(wrap(want + o - k.a)) * 0.22;
        if (score > best) { best = score; b.head = want + o; }
      }
    }
    b.ease = Math.random() < level.lift;
  }
  const off = b.head === undefined ? 0 : wrap(b.head - k.a);
  k.steer = Math.max(-1, Math.min(1, -off * 2.2));
  // Something close by and off to the side sits inside the turning circle: slow down to reach it.
  const tight = Math.abs(off) > 0.4 && b.near < 7 ? 5 : Math.abs(off) > 1.5 ? 8 : Math.abs(off) > 0.55 && b.near < 13 ? 9 : 99;
  k.gas = !b.ease && k.speed < tight;

  if (!k.item || k.rollUntil > now) { b.useAt = 0; return; }
  if (!b.useAt) b.useAt = now + level.wait[0] + Math.random() * (level.wait[1] - level.wait[0]);
  if (now < b.useAt || !rival) return;
  const d = far(rival), aim = Math.abs(wrap(Math.atan2(rival.x - k.x, rival.z - k.z) - k.a));
  if ((k.item === 'disc' && d < level.reach && aim < level.aim) || (k.item === 'bomb' && d > 9 && d < 25 && aim < level.aim * 1.4)
    || (k.item === 'spikes' && d < 24 && aim < 0.9) || now > b.useAt + 9000) game.use(k, now);
}

module.exports = { driveCPU, LEVELS };
