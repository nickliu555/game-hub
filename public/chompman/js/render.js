/* Chomp-Man — host canvas renderer. Draws the maze, pellets, fruit,
 * chompers (with mouth animation, power growth + end-of-power flash) and ghosts
 * (frightened / eyes states), plus per-player name tags.
 *
 * Purely presentational — never mutates the world. The scene is normally
 * drawn in 3D on a canvas underneath (render3d.js), with effects and names drawn
 * here on top; without WebGL this draws all of it in 2D.
 */
(function (global) {
  'use strict';

  const WALL_COLOR = '#2323c8';
  const WALL_EDGE = '#4d4dff';
  const DOOR_COLOR = '#ff9edd';
  const PELLET_COLOR = '#ffd9a0';
  const POWER_COLOR = '#ffd9a0';
  const BG = '#05051e';
  const FRIGHT_BLUE = '#2b2bff';
  const FRIGHT_WHITE = '#ffffff';

  function Renderer(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.world = world;
    this.dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    this.view3d = global.Kit3D ? global.Kit3D.mount(canvas, global.ChompMan3D) : null;
    this.resize();
  }

  Renderer.prototype.resize = function () {
    const c = this.canvas;
    const rect = { width: c.offsetWidth, height: c.offsetHeight };   // laid-out size: it may be zooming in from the lobby
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    c.width = Math.floor(w * this.dpr);
    c.height = Math.floor(h * this.dpr);
    this.cssW = w; this.cssH = h;
  };

  Renderer.prototype._metrics = function () {
    const b = this.world.board;
    const ts = Math.floor(Math.min(this.cssW / b.w, this.cssH / b.h));
    const gw = ts * b.w, gh = ts * b.h;
    const ox = Math.floor((this.cssW - gw) / 2);
    const oy = Math.floor((this.cssH - gh) / 2);
    return { ts, ox, oy, gw, gh };
  };

  Renderer.prototype.render = function (dt) {
    const ctx = this.ctx, b = this.world.board;
    if (!b) return;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    const m = this._metrics();
    const ts = m.ts;
    const v = this.view3d, in3d = this._in3d = !!v && !v.lost;
    if (v) v.show(in3d);
    if (in3d) {
      const x0 = -m.ox / ts, y0 = -m.oy / ts;
      v.draw(this, { x0: x0, y0: y0, x1: x0 + this.cssW / ts, y1: y0 + this.cssH / ts }, Math.min(0.1, dt || 0));
    } else {
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, this.cssW, this.cssH);
    }
    ctx.translate(m.ox, m.oy);

    if (!in3d) {
      this._drawMaze(ctx, b, ts);
      this._drawPellets(ctx, b, ts);
      this._drawFruit(ctx, ts);
      this._drawGhosts(ctx, ts);
    }
    this._drawChompers(ctx, ts);

    ctx.restore();
  };

  Renderer.prototype._drawMaze = function (ctx, b, ts) {
    for (let r = 0; r < b.h; r++) {
      for (let c = 0; c < b.w; c++) {
        const t = b.tiles[r][c];
        const x = c * ts, y = r * ts;
        if (t === 0) {
          ctx.fillStyle = WALL_COLOR;
          roundRect(ctx, x + ts * 0.08, y + ts * 0.08, ts * 0.84, ts * 0.84, ts * 0.28);
          ctx.fill();
          ctx.strokeStyle = WALL_EDGE;
          ctx.lineWidth = Math.max(1, ts * 0.06);
          ctx.stroke();
        } else if (t === 2) {
          ctx.fillStyle = DOOR_COLOR;
          ctx.fillRect(x + ts * 0.1, y + ts * 0.42, ts * 0.8, ts * 0.16);
        }
      }
    }
  };

  Renderer.prototype._drawPellets = function (ctx, b, ts) {
    ctx.fillStyle = PELLET_COLOR;
    for (const key of b.pellets) {
      const [r, c] = key.split(',').map(Number);
      ctx.beginPath();
      ctx.arc(c * ts + ts / 2, r * ts + ts / 2, Math.max(1.5, ts * 0.09), 0, Math.PI * 2);
      ctx.fill();
    }
    // Power pellets pulse.
    const ac = (this.world.animClock != null) ? this.world.animClock : this.world.now;
    const pulse = 0.72 + 0.28 * Math.sin(ac * 6);
    ctx.fillStyle = POWER_COLOR;
    for (const key of b.powerPellets) {
      const [r, c] = key.split(',').map(Number);
      ctx.beginPath();
      ctx.arc(c * ts + ts / 2, r * ts + ts / 2, ts * 0.28 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  Renderer.prototype._drawFruit = function (ctx, ts) {
    const f = this.world.fruit;
    if (!f) return;
    const cx = f.c * ts + ts / 2, cy = f.r * ts + ts / 2;
    // Cherry: two red balls + stems.
    ctx.strokeStyle = '#5c8a2a';
    ctx.lineWidth = Math.max(1.5, ts * 0.07);
    ctx.beginPath();
    ctx.moveTo(cx + ts * 0.02, cy + ts * 0.05);
    ctx.quadraticCurveTo(cx + ts * 0.18, cy - ts * 0.28, cx - ts * 0.02, cy - ts * 0.34);
    ctx.moveTo(cx + ts * 0.02, cy + ts * 0.05);
    ctx.quadraticCurveTo(cx - ts * 0.14, cy - ts * 0.2, cx - ts * 0.24, cy - ts * 0.3);
    ctx.stroke();
    ctx.fillStyle = '#ff2f45';
    ctx.beginPath(); ctx.arc(cx - ts * 0.16, cy + ts * 0.18, ts * 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + ts * 0.16, cy + ts * 0.14, ts * 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath(); ctx.arc(cx - ts * 0.22, cy + ts * 0.11, ts * 0.05, 0, Math.PI * 2); ctx.fill();
  };

  Renderer.prototype._drawGhosts = function (ctx, ts) {
    const w = this.world;
    const ac = (w.animClock != null) ? w.animClock : w.now;
    const frightLeft = w.frightUntil - ac;
    for (const g of w.ghosts) {
      if (g.state === 'pen' && w.now < g.releaseAt) { /* still draw waiting */ }
      const cx = g.x * ts + ts / 2, cy = g.y * ts + ts / 2;
      const r = ts * 0.42;
      if (g.state === 'eyes') { this._ghostEyes(ctx, cx, cy, r, g.dirIdx); continue; }
      let body = g.color;
      const frightened = (g.state === 'frightened');
      if (frightened) {
        // Flash white/blue in the final flash window (2s; solo follows the arcade per level).
        const flashWin = (typeof w.flashSec === 'function') ? w.flashSec() : 2;
        body = (frightLeft < flashWin && Math.floor(ac * 6) % 2 === 0) ? FRIGHT_WHITE : FRIGHT_BLUE;
      }
      this._ghostBody(ctx, cx, cy, r, body);
      if (frightened) this._frightFace(ctx, cx, cy, r, body === FRIGHT_WHITE ? '#ff2f45' : '#ffffff');
      else this._ghostEyes(ctx, cx, cy, r, g.dirIdx);
    }
  };

  Renderer.prototype._ghostBody = function (ctx, cx, cy, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.1, r, Math.PI, 0);
    const feet = 4, top = cy - r * 0.1, bot = cy + r * 0.95;
    ctx.lineTo(cx + r, bot);
    for (let i = 0; i < feet; i++) {
      const x1 = cx + r - (2 * r) * ((i + 0.5) / feet);
      const x2 = cx + r - (2 * r) * ((i + 1) / feet);
      ctx.lineTo(x1, bot - r * 0.28);
      ctx.lineTo(x2, bot);
    }
    ctx.lineTo(cx - r, top);
    ctx.closePath();
    ctx.fill();
  };
  Renderer.prototype._ghostEyes = function (ctx, cx, cy, r, dirIdx) {
    const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    const d = dirs[dirIdx >= 0 ? dirIdx : 3];
    const ex = r * 0.36, ey = -r * 0.15, er = r * 0.3, pr = r * 0.15;
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(cx + s * ex, cy + ey, er, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2323c8';
      ctx.beginPath(); ctx.arc(cx + s * ex + d[0] * pr, cy + ey + d[1] * pr, pr, 0, Math.PI * 2); ctx.fill();
    }
  };
  Renderer.prototype._frightFace = function (ctx, cx, cy, r, color) {
    ctx.fillStyle = color;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + s * r * 0.32, cy - r * 0.15, r * 0.12, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, r * 0.12);
    ctx.beginPath();
    const y = cy + r * 0.35, amp = r * 0.14; let first = true;
    for (let i = 0; i <= 6; i++) {
      const x = cx - r * 0.6 + (1.2 * r) * (i / 6);
      const yy = y + (i % 2 === 0 ? -amp : amp);
      if (first) { ctx.moveTo(x, yy); first = false; } else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  };

  /** Where a tile's middle is on the canvas, `up` tiles off the floor in 3D, and how big a tile is there. */
  Renderer.prototype._spot = function (x, y, up, ts) {
    if (!this._in3d) return { x: x * ts + ts / 2, y: y * ts + ts / 2, k: ts };
    const m = this._metrics(), p = this.view3d.pixel(x + 0.5, up, y + 0.5);
    return { x: p.x - m.ox, y: p.y - m.oy, k: p.k };
  };

  Renderer.prototype._drawChompers = function (ctx, ts) {
    const w = this.world;
    const DEATH = (window.ChompMan && window.ChompMan.DEATH_ANIM_SEC) || 0.9;
    // Cosmetic clock — frozen during the death-settle so the powered aura/flash
    // freeze too; the death animation itself uses the master clock (w.now).
    const ac = (w.animClock != null) ? w.animClock : w.now;
    for (const p of w.players) {
      if (!p.alive) {
        // Death animation: the mouth opens until the chomper closes into nothing.
        if (p.dying != null) {
          const t = (w.now - p.dying) / DEATH;
          if (t >= 0 && t < 1) this._drawDyingChomper(ctx, p, ts, t);
        }
        continue;
      }
      const size = p.powered ? 0.66 : 0.44, at = this._spot(p.x, p.y, size * 0.9, ts), cx = at.x, cy = at.y;
      const r = at.k * size;
      const face = (p.facing != null) ? p.facing : (p.dirIdx >= 0 ? p.dirIdx : 3);
      const ang = [Math.PI * 1.5, Math.PI * 0.5, Math.PI, 0][face];
      const open = 0.14 + 0.20 * Math.abs(Math.sin(p.mouth || 0));
      // End-of-power blink: only in the final POWER_FLASH_SEC, ramping up.
      // Never while the board is frozen at round end: the blink would stick on
      // its faded beat and leave the winner dimmed.
      let alpha = 1, ending = false;
      if (p.powered && !w.settleFreeze) {
        const flash = (typeof this.world.flashSec === 'function') ? this.world.flashSec() : ((window.ChompMan && window.ChompMan.POWER_FLASH_SEC) || 2);
        const remain = p.poweredEnd - ac;
        if (remain < flash) {
          ending = true;
          const rate = remain < 1 ? 14 : 8;
          alpha = (Math.floor(ac * rate) % 2 === 0) ? 1 : 0.18;
        }
      }
      // Unmistakable POWER aura (glow + smooth rings + orbiting sparkles).
      ctx.globalAlpha = alpha;
      if (p.powered) this._drawPowerAura(ctx, cx, cy, r, at.k, ac, ending, p.color);
      if (!this._in3d) {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, ang + open * Math.PI, ang - open * Math.PI + Math.PI * 2);
        ctx.closePath();
        ctx.fill();
        // Eye.
        ctx.fillStyle = '#1a1a2e';
        // Perpendicular to facing, but keep it on TOP when moving horizontally.
        let eyeAng = ang - Math.PI / 2;
        if (face === 2) eyeAng = -Math.PI / 2; // left: eye on top (matches right)
        ctx.beginPath();
        ctx.arc(cx + Math.cos(eyeAng) * r * 0.35, cy + Math.sin(eyeAng) * r * 0.35, Math.max(1.5, r * 0.13), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Name tag.
      this._nameTag(ctx, p, cx, Math.max(ts * 0.75 - this._metrics().oy, cy - r - at.k * (this._in3d ? 0.22 : 0.32)), at.k);
    }
  };

  // Chomper death: the wedge opens wider until it closes into nothing, then a
  // burst of sparks.
  Renderer.prototype._drawDyingChomper = function (ctx, p, ts, t) {
    const at = this._spot(p.x, p.y, 0.4, ts), cx = at.x, cy = at.y;
    ts = at.k;
    const r = ts * 0.44;
    const face = (p.facing != null) ? p.facing : (p.dirIdx >= 0 ? p.dirIdx : 3);
    const ang = [Math.PI * 1.5, Math.PI * 0.5, Math.PI, 0][face];
    const open = 0.05 + 0.95 * gone(t); // mouth opens to a full circle → vanishes
    ctx.save();
    ctx.fillStyle = p.color;
    if (!this._in3d && open < 1) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, ang + open * Math.PI, ang - open * Math.PI + Math.PI * 2);
      ctx.closePath();
      ctx.fill();
    }
    // A pop of sparks once there's nothing left.
    if (t > 0.74) {
      const st = (t - 0.74) / 0.26;
      ctx.globalAlpha = (1 - st) * 0.9;
      ctx.fillStyle = p.color;
      const spread = ts * (0.5 + st * 1.1);
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        const sx = cx + Math.cos(a) * spread, sy = cy + Math.sin(a) * spread;
        ctx.beginPath(); ctx.arc(sx, sy, Math.max(1.5, ts * 0.09 * (1 - st)), 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  };

  // A loud but SMOOTH "I have the power pellet" aura: soft glow + gold ring +
  // a gently-pulsing outer ring + sparkles orbiting smoothly around the body.
  /** How gone a dying chomper is, 0 to 1: a beat of shock, then the mouth opens all the way round. */
  const gone = function (t) { const k = Math.max(0, Math.min(1, (t - 0.12) / 0.66)); return k * (0.55 + 0.45 * k); };

  Renderer.prototype._drawPowerAura = function (ctx, cx, cy, r, ts, now, ending, color) {
    const col = color || '#FFE100';
    const pulse = 0.5 + 0.5 * Math.sin(now * 4);       // smooth, unhurried
    const baseAlpha = ctx.globalAlpha;                  // respect the blink
    ctx.save();
    ctx.shadowColor = ending ? '#FFFFFF' : col;
    ctx.shadowBlur = ts * (0.9 + 0.4 * pulse);
    if (this._in3d) {   // drawn on top of the 3D body, so keep it off their face
      ctx.beginPath(); ctx.rect(cx - ts * 4, cy - ts * 4, ts * 8, ts * 8); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip('evenodd');
    }
    // Soft radial glow tinted with the player's colour.
    const grd = ctx.createRadialGradient(cx, cy, r * 0.5, cx, cy, r * 1.95);
    grd.addColorStop(0, col + '4D');
    grd.addColorStop(1, col + '00');
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.95, 0, Math.PI * 2); ctx.fill();
    // Bold ring in the player's colour hugging the body.
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(2, ts * 0.09);
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.2, 0, Math.PI * 2); ctx.stroke();
    // Orbiting sparkles (smooth circular motion).
    ctx.globalAlpha = baseAlpha;
    ctx.fillStyle = '#FFFFFF';
    const dots = 6, rot = now * 1.3;
    for (let i = 0; i < dots; i++) {
      const a = rot + (Math.PI * 2 * i) / dots;
      const rad = r * (1.34 + 0.1 * Math.sin(now * 3 + i));
      const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
      ctx.beginPath(); ctx.arc(x, y, ts * 0.075, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  };

  Renderer.prototype._nameTag = function (ctx, p, cx, cy, ts) {
    const powered = !!p.powered;
    const label = p.name + (p.connected === false ? ' 💤' : '');
    ctx.font = '700 ' + Math.max(9, Math.floor(ts * 0.5)) + 'px Inter, sans-serif';
    const tw = ctx.measureText(label).width;
    const padX = ts * 0.24, h = ts * 0.7;
    ctx.fillStyle = powered ? p.color : 'rgba(0,0,0,0.55)';
    roundRect(ctx, cx - tw / 2 - padX, cy - h, tw + padX * 2, h, h / 2);
    ctx.fill();
    ctx.fillStyle = powered ? '#14142b' : p.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy - h / 2);
    ctx.textAlign = 'left';
  };

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  global.ChompManRender = { Renderer, gone };
})(typeof window !== 'undefined' ? window : globalThis);
