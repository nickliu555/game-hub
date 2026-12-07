// Exercises Renderer.prototype._drawAimLines: the aim line must point exactly
// where the engine sends the puck, and only show for skaters with it in reach.
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', 'nockey', 'js', f), 'utf8');
global.window = {};
new Function(read('engine.js'))();
new Function(read('render.js'))();
const Nockey = window.Nockey;
const proto = window.NockeyRender.Renderer.prototype;

let fails = 0;
const check = (l, ok, x) => { console.log((ok ? '  \u2713 ' : '  \u2717 FAIL ') + l + (x !== undefined ? '  ' + JSON.stringify(x) : '')); if (!ok) fails++; };

function recorder() {
  const lines = [];
  let cur = null;
  return {
    lines,
    get aim() { return lines.filter((l) => l.length <= 3); },
    save() {}, restore() {}, setLineDash() {}, stroke() {}, clip() {}, arcTo() {}, closePath() {},
    createLinearGradient() { return { addColorStop() {} }; },
    beginPath() { cur = []; lines.push(cur); },
    moveTo(x, y) { cur.push([x, y]); },
    lineTo(x, y) { cur.push([x, y]); },
  };
}
const skater = (o) => Object.assign({ r: Nockey.PHYS.playerRadius, team: 'red', connected: true }, o, { px: o.x, py: o.y });
const R = Nockey.PHYS.ballRadius;
const reach = Nockey.PHYS.playerRadius + R + Nockey.PHYS.kickRange;
const self = Object.assign(Object.create(proto), { world: new Nockey.World() });

// 1. Out of reach: nothing drawn.
let c = recorder();
proto._drawAimLines.call(self, c, [skater({ x: -reach - 2, y: 0 })], 0, 0, R, 1);
check('no aim line when the puck is out of reach', c.aim.length === 0, c.aim.length);

// 2. Disconnected skater can't kick, so no line.
c = recorder();
proto._drawAimLines.call(self, c, [skater({ x: -reach + 1, y: 0, connected: false })], 0, 0, R, 1);
check('no aim line for a disconnected skater', c.aim.length === 0, c.aim.length);

// 3. In reach: the line runs from the puck away from the skater, matching a real kick.
const world = new Nockey.World();
world.setRoster([{ id: 'a', name: 'A', team: 'red' }]);
world.frozen = false;
const p = world.players[0];
world.ball.x = 40; world.ball.y = 30; world.ball.vx = 0; world.ball.vy = 0;
p.x = 40 - 17; p.y = 30 - 12; p.vx = 0; p.vy = 0; p.px = p.x; p.py = p.y;
c = recorder();
proto._drawAimLines.call(self, c, [p], world.ball.x, world.ball.y, world.ball.r, 1);
check('aim line drawn when the puck is in reach', c.aim.length === 4, c.aim.length);
const [[sx, sy], [ex, ey]] = c.aim[0];
const aimAng = Math.atan2(ey - sy, ex - sx);
world.setInput('a', 0, 0, true);
world.setInput('a', 0, 0, false);
world.step();
const kickAng = Math.atan2(world.ball.vy, world.ball.vx);
check('aim line matches the kick direction', Math.abs(aimAng - kickAng) < 1e-6, { aimAng, kickAng });
check('line starts just outside the puck', Math.hypot(sx - 40, sy - 30) > R && Math.hypot(sx - 40, sy - 30) < R + 6);

// 4. Two skaters in reach: both get their own line.
c = recorder();
proto._drawAimLines.call(self, c, [skater({ x: -reach + 1, y: 0 }), skater({ x: reach - 1, y: 0, team: 'blue' })], 0, 0, R, 1);
check('each skater in reach gets a line', c.aim.length === 8, c.aim.length);

// 5. A charged shot stretches the line.
const lineLen = (charge) => {
  const k = recorder();
  proto._drawAimLines.call(self, k, [skater({ x: -reach + 1, y: 0, charge })], 0, 0, R, 1);
  const [[ax, ay], [bx2, by2]] = k.aim[0];
  return Math.hypot(bx2 - ax, by2 - ay);
};
check('a charged shot draws a longer aim line', lineLen(1) > lineLen(0) * 1.5, { tap: lineLen(0), full: lineLen(1) });

console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed');
process.exit(fails ? 1 : 0);
