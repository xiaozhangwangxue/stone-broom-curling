// render.js — everything you see. A camera (full sheet / follow the stone /
// close-up on the house), the sheet and house, stones with handles, broom marks,
// the aiming guide with its projected curl path, the broadcast HUD and the
// title / end / final banners. One job: paint the game.

import { CFG } from './config.js';
import { Stone, stepStone } from './physics.js';
import { weightLabel } from './rules.js';
import { inHouse, distToButton } from './rules.js';

const V = CFG.VIEW;
const H = V.BOT_Y - V.TOP_Y;
const FONT = 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const WEIGHT_COLORS = ['#8ecae6', '#90e0a0', '#ffd166', '#ff8f6b'];

// ---------------------------------------------------------------- camera
export class Cam {
  constructor() {
    this.cy = 13.8; this.span = 13.9; this.squash = 3.4;   // full sheet.
    this.ty = 13.8; this.tspan = 13.9; this.tsquash = 3.4;
  }
  setMode(mode, leadY) {
    if (mode === 'full') { this.ty = 13.8; this.tspan = 13.9; this.tsquash = 3.4; }
    else if (mode === 'house') { this.ty = 2.6; this.tspan = 5.4; this.tsquash = 2.2; }
    else if (mode === 'follow') {
      this.tspan = 7.5; this.tsquash = 2.0;
      this.ty = Math.max(3.4, Math.min(24.0, leadY * 0.78 - 0.5));
    }
  }
  update(dt) {
    const a = Math.min(1, dt * 3.2);
    this.cy += (this.ty - this.cy) * a;
    this.span += (this.tspan - this.span) * a;
    this.squash += (this.tsquash - this.squash) * a;
  }
  get k() { return H / (2 * this.span); }              // px per metre, vertical.
}

// ------------------------------------------------------------- renderer
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = V.W * this.dpr;
    canvas.height = V.H * this.dpr;
    this.ctx = canvas.getContext('2d');
    this.ctx.scale(this.dpr, this.dpr);
    this.cam = new Cam();
    this.ripples = [];
    this.fades = new Map();      // stone id -> alpha remaining.
    this.snow = [];
    for (let i = 0; i < 46; i++) {
      this.snow.push({ x: Math.random() * V.W, y: Math.random() * V.H, v: 14 + Math.random() * 30, r: 1 + Math.random() * 2.2, ph: Math.random() * 7 });
    }
    this.buttons = [];          // clickable cards on title / final screens.
    this.time = 0;
    this.madeIce = null;
  }

  // metres -> screen. p = horizontal px per metre (squashed perspective).
  sy(y) { return V.TOP_Y + H * (y - (this.cam.cy - this.cam.span)) / (2 * this.cam.span); }
  pAt(sy) {
    const k = this.cam.k;
    const t = (sy - V.TOP_Y) / H;                    // 0 far, 1 near.
    return k * this.cam.squash * (0.93 + 0.14 * t);
  }
  sx(x, sy) { return V.W / 2 + x * this.pAt(sy); }
  w2s(x, y) { const sy = this.sy(y); return [this.sx(x, sy), sy]; }

  // ---------------------------------------------------------- the frame
  draw(match, delivery, extras = {}) {
    const ctx = this.ctx;
    this.time = extras.t || this.time;
    this.match = match;
    this.delivery = delivery;
    this.extras = extras;
    this.buttons = [];
    ctx.clearRect(0, 0, V.W, V.H);
    this.drawBackdrop();
    this.drawSheet();
    this.drawMarks(extras.sweeper);
    this.drawTrails(extras.trails);
    this.drawStones(match);
    if (extras.sweeper && extras.sweeper.active && extras.sweeper.target) {
      this.drawBroom(extras.sweeper.target, extras.sweeper.team, this.time);
    }
    if (match && match.phase === 'aim' && delivery) this.drawAim(match, delivery);
    this.drawRipples();
    this.drawHud(match, extras);
    if (extras.mode === 'title') this.drawTitle();
    if (match && match.phase === 'end-scored') this.drawEndBanner(match);
    if (match && match.phase === 'over') this.drawFinal(match);
    if (match && match.phase === 'ai-thinking') this.drawThink(match);
    if (extras.mode === 'title') this.drawSnow();
  }

  drawBackdrop() {
    const ctx = this.ctx;
    const g = ctx.createLinearGradient(0, 0, 0, V.H);
    g.addColorStop(0, '#0d1b26');
    g.addColorStop(0.55, '#12222f');
    g.addColorStop(1, '#0a141d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, V.W, V.H);
  }

  drawSheet() {
    const ctx = this.ctx;
    const xL = -CFG.SHEET_HALF_W, xR = CFG.SHEET_HALF_W;
    // Sheet body as a sampled polygon (slight perspective on the edges).
    const left = [], right = [];
    for (let y = -0.6; y <= CFG.Y_HACK + 1.4; y += 1.2) {
      left.push(this.w2s(xL, y));
      right.push(this.w2s(xR, y));
    }
    ctx.beginPath();
    ctx.moveTo(left[0][0], left[0][1]);
    for (const pt of left) ctx.lineTo(pt[0], pt[1]);
    for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, V.TOP_Y, 0, V.BOT_Y);
    g.addColorStop(0, CFG.COL.iceTop);
    g.addColorStop(1, CFG.COL.iceBot);
    ctx.fillStyle = g;
    ctx.fill();
    this.iceSpeckle();

    // Side lines, back line, tee lines, hog lines, centre line.
    this.polyline(left, CFG.COL.line, 2);
    this.polyline(right, CFG.COL.line, 2);
    this.hLine(CFG.Y_BACK, CFG.COL.line, 2.5);
    this.hLine(CFG.Y_TEE, CFG.COL.line, 1.5);
    this.hLine(CFG.Y_TEE_NEAR, CFG.COL.line, 1.5);
    this.hLine(CFG.Y_HOG_FAR, '#d24b42', 4);         // the far hog line, in red.
    this.hLine(CFG.Y_HOG_NEAR, CFG.COL.line, 2);
    this.centreLine();
    this.drawHouse();
  }

  iceSpeckle() {
    // Faint pebble texture, built once.
    const ctx = this.ctx;
    if (!this.madeIce) {
      const c = document.createElement('canvas');
      c.width = V.W; c.height = V.H;
      const cc = c.getContext('2d');
      for (let i = 0; i < 2600; i++) {
        const x = Math.random() * V.W, y = Math.random() * V.H;
        cc.fillStyle = `rgba(255,255,255,${0.016 + Math.random() * 0.05})`;
        cc.beginPath();
        cc.arc(x, y, 0.6 + Math.random() * 1.1, 0, 7);
        cc.fill();
      }
      this.madeIce = c;
    }
    ctx.save();
    ctx.globalAlpha = 0.8;
    ctx.drawImage(this.madeIce, 0, 0, V.W, V.H);
    ctx.restore();
  }

  hLine(y, col, w) {
    const ctx = this.ctx;
    const [x1, sy] = this.w2s(-CFG.SHEET_HALF_W, y);
    const x2 = this.w2s(CFG.SHEET_HALF_W, y)[0];
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x1, sy);
    ctx.lineTo(x2, sy);
    ctx.stroke();
  }

  centreLine() {
    const ctx = this.ctx;
    ctx.strokeStyle = 'rgba(51,86,111,0.5)';
    ctx.setLineDash([8, 10]);
    ctx.lineWidth = 1.2;
    const pts = [];
    for (let y = 0; y <= CFG.Y_HACK; y += 1.5) pts.push(this.w2s(0, y));
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (const pt of pts) ctx.lineTo(pt[0], pt[1]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  polyline(pts, col, w) {
    const ctx = this.ctx;
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (const pt of pts) ctx.lineTo(pt[0], pt[1]);
    ctx.stroke();
  }

  drawHouse() {
    const ctx = this.ctx;
    const sy = this.sy(CFG.Y_TEE);
    const k = this.cam.k;
    const p = this.pAt(sy);
    const rings = [
      [CFG.RING_12, CFG.COL.ring12, 0.16],
      [CFG.RING_8, CFG.COL.ring8, 0.2],
      [CFG.RING_4, CFG.COL.ring4, 0.2],
      [CFG.BUTTON_R, '#f2f6f8', 0.24]
    ];
    // Soft shadow under the rings, then each ring as an outlined ellipse.
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(this.sx(0, sy), sy, CFG.RING_12 * p + 4, CFG.RING_12 * k + 3, 0, 0, 7);
    ctx.fillStyle = 'rgba(23,48,68,0.18)';
    ctx.fill();
    for (const [r, col, alpha] of rings) {
      ctx.beginPath();
      ctx.ellipse(this.sx(0, sy), sy, r * p, r * k, 0, 0, 7);
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.28 + alpha;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(30,56,78,0.55)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    // Button dot.
    ctx.beginPath();
    ctx.ellipse(this.sx(0, sy), sy, CFG.BUTTON_R * p * 0.55, CFG.BUTTON_R * k * 0.55, 0, 0, 7);
    ctx.fillStyle = CFG.COL.ring4;
    ctx.fill();
    ctx.restore();
  }

  // ------------------------------------------------------------- stones
  drawStones(match) {
    if (!match) return;
    const ctx = this.ctx;
    const k = this.cam.k;
    const list = [...match.stones];
    // Far stones first so near ones overlap on top.
    list.sort((a, b) => a.y - b.y);
    for (const s of list) {
      if (!s.inPlay) {
        const f = this.fades.get(s.id);
        if (f === undefined) continue;
        ctx.globalAlpha = Math.max(0, f);
        this.drawStone(s);
        ctx.globalAlpha = 1;
        continue;
      }
      this.drawStone(s);
    }
  }

  drawStone(s, alpha = 1) {
    const ctx = this.ctx;
    const sy = this.sy(s.y);
    const k = this.cam.k;
    const p = this.pAt(sy);
    const rx = CFG.STONE_R * p * V.STONE_BOOST;
    const ry = CFG.STONE_R * k * V.STONE_BOOST;
    const x = this.sx(s.x, sy);
    const col = CFG.COL[s.team];
    const dark = CFG.COL[s.team + 'Dark'];
    const bolt = CFG.COL[s.team + 'Bolt'];

    // Shadow.
    ctx.beginPath();
    ctx.ellipse(x + rx * 0.18, sy + ry * 0.55, rx * 0.98, ry * 0.85, 0, 0, 7);
    ctx.fillStyle = `rgba(16,34,50,${0.34 * alpha})`;
    ctx.fill();

    // Body.
    const g = ctx.createRadialGradient(x - rx * 0.38, sy - ry * 0.55, ry * 0.25, x, sy, rx * 1.15);
    g.addColorStop(0, this.lighten(col, 0.38));
    g.addColorStop(0.55, col);
    g.addColorStop(1, dark);
    ctx.beginPath();
    ctx.ellipse(x, sy, rx, ry, 0, 0, 7);
    ctx.fillStyle = g;
    ctx.globalAlpha = alpha;
    ctx.fill();
    ctx.strokeStyle = dark;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Sweeping sheen when this stone is being swept.
    if (this.extras.sweeper && this.extras.sweeper.target === s && this.extras.sweeper.active) {
      ctx.beginPath();
      ctx.ellipse(x, sy, rx * 1.12, ry * 1.12, 0, 0, 7);
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.setLineDash([3, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Handle: rotating bar with grips — shows the spin.
    const a = s.spin;
    const bx = Math.cos(a) * rx * 0.52, by = Math.sin(a) * ry * 0.52;
    ctx.strokeStyle = bolt;
    ctx.lineWidth = Math.max(2, rx * 0.16);
    ctx.beginPath();
    ctx.moveTo(x - bx, sy - by);
    ctx.lineTo(x + bx, sy + by);
    ctx.stroke();
    const gr = Math.max(2.2, Math.min(rx, ry) * 0.3);
    for (const [ex, ey] of [[x + bx, sy + by], [x - bx, sy - by]]) {
      ctx.beginPath();
      ctx.ellipse(ex, ey, gr, gr * 0.8, 0, 0, 7);
      ctx.fillStyle = bolt;
      ctx.fill();
    }
    // Centre bolt.
    ctx.beginPath();
    ctx.ellipse(x, sy, gr * 0.7, gr * 0.6, 0, 0, 7);
    ctx.fillStyle = CFG.COL.handle;
    ctx.fill();

    // Specular glint.
    ctx.beginPath();
    ctx.ellipse(x - rx * 0.34, sy - ry * 0.42, rx * 0.32, ry * 0.2, -0.5, 0, 7);
    ctx.fillStyle = `rgba(255,255,255,${0.34 * alpha})`;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  lighten(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.min(255, ((n >> 16) & 255) + 255 * amt) | 0;
    const g = Math.min(255, ((n >> 8) & 255) + 255 * amt) | 0;
    const b = Math.min(255, (n & 255) + 255 * amt) | 0;
    return `rgb(${r},${g},${b})`;
  }

  // ------------------------------------------------------ marks & trails
  drawMarks(sweeper) {
    if (!sweeper) return;
    const ctx = this.ctx;
    for (const m of sweeper.strokes) {
      const a = Math.max(0, 1 - m.age / 4) * 0.3;
      if (a <= 0.01) continue;
      const [x, sy] = this.w2s(m.x, m.y);
      const p = this.pAt(sy);
      ctx.strokeStyle = m.team === 'red' ? `rgba(217,75,66,${a})` : `rgba(239,197,62,${a})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x - 0.11 * p, sy);
      ctx.lineTo(x + 0.11 * p, sy);
      ctx.stroke();
    }
  }

  drawTrails(trails) {
    if (!trails) return;
    const ctx = this.ctx;
    for (const [stone, pts] of trails) {
      if (!pts || pts.length < 2) continue;
      const col = stone.team === 'red' ? '217,75,66' : '239,197,62';
      for (let i = 1; i < pts.length; i++) {
        const a = 0.05 + 0.3 * (i / pts.length);
        const [x0, y0] = this.w2s(pts[i - 1].x, pts[i - 1].y);
        const [x1, y1] = this.w2s(pts[i].x, pts[i].y);
        ctx.strokeStyle = `rgba(${col},${a})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    }
  }

  drawBroom(stone, team, t) {
    const ctx = this.ctx;
    const sy = this.sy(stone.y);
    const k = this.cam.k;
    const p = this.pAt(sy);
    const v = Math.hypot(stone.vx, stone.vy) || 1;
    const dx = stone.vx / v, dy = stone.vy / v;          // travel direction.
    const px = -dy, py = dx;                              // perpendicular.
    const side = 1;
    const ox = stone.x + px * CFG.STONE_R * 2.3 * side;
    const oy = stone.y + py * CFG.STONE_R * 2.3 * side;
    const [x, y] = this.w2s(ox, oy);
    const osc = Math.sin(t * 21) * 5;                     // scrubbing.
    const sxv = px, syv = py;
    const hx = x + osc * sxv, hy = y + osc * syv * 0.35;

    // Broom head: bristle bar.
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(-0.35);
    ctx.fillStyle = '#c8a06a';
    ctx.fillRect(-16, -4, 32, 9);
    ctx.fillStyle = '#8a6a3c';
    ctx.fillRect(-16, 3, 32, 3);
    // Stick.
    ctx.strokeStyle = '#e8e2d4';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.lineTo(26, -34);
    ctx.stroke();
    ctx.restore();

    // Whoosh lines while scrubbing.
    const wa = 0.25 + 0.2 * Math.sin(t * 21);
    ctx.strokeStyle = `rgba(255,255,255,${wa})`;
    ctx.lineWidth = 1.6;
    for (const off of [-12, 12]) {
      ctx.beginPath();
      ctx.moveTo(hx + off - 10, hy - 8);
      ctx.lineTo(hx + off + 10, hy - 14);
      ctx.stroke();
    }
  }

  // ----------------------------------------------------------- aim guide
  drawAim(match, delivery) {
    const ctx = this.ctx;
    const st = delivery.state();
    if (!st) return;
    const ghost = match.stones.length ? null : null;

    // Ghost stone at the hack.
    const [gx, gy] = this.w2s(0, CFG.Y_HACK);
    const k = this.cam.k;
    const p = this.pAt(gy);
    const rx = CFG.STONE_R * p * V.STONE_BOOST;
    const ry = CFG.STONE_R * k * V.STONE_BOOST;
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.ellipse(gx, gy, rx, ry, 0, 0, 7);
    ctx.fillStyle = CFG.COL.red;
    ctx.fill();
    ctx.restore();

    if (!st.dragging) return;

    // Elastic pull-back line.
    ctx.strokeStyle = 'rgba(217,75,66,0.85)';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(st.sx, st.sy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Throw arrow ahead of the stone.
    const v = st.v;
    const wi = Math.max(0, Math.min(3, Math.floor((v - CFG.WEIGHTS[0].v) / 0.85)));
    const col = WEIGHT_COLORS[st.weightIndex];
    const len = 34 + (v - CFG.V_MIN) / (CFG.V_MAX - CFG.V_MIN) * 110;
    const ux = st.dirx, uy = st.diry;   // screen dir of the throw (up-sheet).
    const ex = gx + ux * len, ey = gy + uy * len;
    ctx.strokeStyle = col;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(gx + ux * rx * 1.4, gy + uy * ry * 1.4);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    // Arrowhead.
    const ang = Math.atan2(uy, ux);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - Math.cos(ang - 0.44) * 15, ey - Math.sin(ang - 0.44) * 15);
    ctx.lineTo(ex - Math.cos(ang + 0.44) * 15, ey - Math.sin(ang + 0.44) * 15);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();

    // Projected path with the curl, and the stop marker.
    const pts = this.projectPath(0, CFG.Y_HACK, st.vx, st.vy, st.spinDir, false);
    for (let i = 2; i < pts.length; i += 2) {
      const [x, y] = this.w2s(pts[i].x, pts[i].y);
      const pp = this.pAt(y);
      ctx.beginPath();
      ctx.ellipse(x, y, Math.max(1.6, 0.05 * pp), Math.max(1.2, 0.05 * this.cam.k), 0, 0, 7);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fill();
    }
    const stop = pts[pts.length - 1];
    const [tx, ty] = this.w2s(stop.x, stop.y);
    const tp = this.pAt(ty);
    ctx.strokeStyle = 'rgba(217,75,66,0.9)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(tx, ty, 0.24 * tp, 0.24 * this.cam.k, 0, 0, 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(tx - 8, ty);
    ctx.lineTo(tx + 8, ty);
    ctx.moveTo(tx, ty - 8);
    ctx.lineTo(tx, ty + 8);
    ctx.stroke();

    // Power meter (right edge).
    this.powerMeter(st);

    // Spin indicator.
    const label = st.spinDir > 0 ? 'IN-TURN ↻' : 'OUT-TURN ↺';
    ctx.font = `600 15px ${FONT}`;
    ctx.fillStyle = 'rgba(230,240,248,0.9)';
    ctx.textAlign = 'left';
    ctx.fillText(label, 26, V.H - 74);
  }

  projectPath(x0, y0, vx, vy, spinDir, sweepPlan) {
    const probe = new Stone('red', x0, y0);
    probe.launch(vx, vy, spinDir);
    const sweep = sweepPlan ? { friction: CFG.SWEEP_FRICTION_MULT, curl: CFG.SWEEP_CURL_MULT } : null;
    const pts = [{ x: x0, y: y0 }];
    let t = 0;
    const dt = 1 / 90;
    while (probe.moving && t < 40) {
      stepStone(probe, dt, sweep);
      const last = pts[pts.length - 1];
      if (Math.hypot(probe.x - last.x, probe.y - last.y) > 0.14) pts.push({ x: probe.x, y: probe.y });
      t += dt;
    }
    pts.push({ x: probe.x, y: probe.y });
    return pts;
  }

  powerMeter(st) {
    const ctx = this.ctx;
    const mx = V.W - 54, my0 = 300, mh = 260;
    ctx.fillStyle = 'rgba(10,22,33,0.72)';
    ctx.strokeStyle = 'rgba(160,190,210,0.5)';
    ctx.lineWidth = 1.5;
    this.roundRect(mx - 14, my0 - 26, 44, mh + 40, 9);
    ctx.fill();
    ctx.stroke();
    // Ticks at the classic weights.
    ctx.font = `600 10px ${FONT}`;
    ctx.textAlign = 'left';
    for (const w of CFG.WEIGHTS) {
      const f = (w.v - CFG.V_MIN) / (CFG.V_MAX - CFG.V_MIN);
      const y = my0 + mh - f * mh;
      ctx.strokeStyle = 'rgba(200,220,235,0.6)';
      ctx.beginPath();
      ctx.moveTo(mx - 9, y);
      ctx.lineTo(mx - 3, y);
      ctx.stroke();
      ctx.fillStyle = 'rgba(200,220,235,0.75)';
      ctx.fillText(w.label, mx + 6, y + 3);
    }
    // Fill.
    const f = Math.max(0, Math.min(1, (st.v - CFG.V_MIN) / (CFG.V_MAX - CFG.V_MIN)));
    const fh = f * mh;
    const g = ctx.createLinearGradient(0, my0 + mh - fh, 0, my0 + mh);
    g.addColorStop(0, WEIGHT_COLORS[3]);
    g.addColorStop(1, WEIGHT_COLORS[st.weightIndex]);
    ctx.fillStyle = g;
    ctx.fillRect(mx - 7, my0 + mh - fh, 14, fh);
    ctx.strokeStyle = 'rgba(220,235,245,0.9)';
    ctx.strokeRect(mx - 7, my0, 14, mh);
    // Weight label.
    ctx.font = `800 15px ${FONT}`;
    ctx.fillStyle = WEIGHT_COLORS[st.weightIndex];
    ctx.textAlign = 'center';
    ctx.fillText(st.weight, mx + 6, my0 - 10);
  }

  // --------------------------------------------------------------- HUD
  drawHud(match, extras) {
    if (!match || extras.mode === 'title') return;
    const ctx = this.ctx;

    // Team panels flanking the sheet.
    const sheetHalf = CFG.SHEET_HALF_W * this.cam.k * this.cam.squash * 1.05;
    for (const [team, side] of [['red', -1], ['yellow', 1]]) {
      const cx = side < 0
        ? Math.max(96, V.W / 2 - sheetHalf - 130)
        : Math.min(V.W - 96, V.W / 2 + sheetHalf + 130);
      const name = CFG.TEAM_NAMES[team];
      const you = team === CFG.TEAM_YOU;
      const score = match.total(team);
      const isTurn = match.phase === 'aim' && match.turnTeam === team;
      const isThink = match.phase === 'ai-thinking' && team === CFG.TEAM_AI;
      const hammer = match.hammer === team;

      ctx.textAlign = 'center';
      ctx.font = `700 14px ${FONT}`;
      ctx.fillStyle = you ? 'rgba(230,240,250,0.85)' : 'rgba(230,240,250,0.85)';
      ctx.fillText(name, cx, 74);
      if (you) {
        ctx.font = `600 11px ${FONT}`;
        ctx.fillStyle = 'rgba(180,205,222,0.8)';
        ctx.fillText('YOU', cx, 92);
      } else {
        ctx.font = `600 11px ${FONT}`;
        ctx.fillStyle = 'rgba(180,205,222,0.8)';
        ctx.fillText('MACHINE', cx, 92);
      }
      ctx.font = `800 44px ${FONT}`;
      ctx.fillStyle = CFG.COL[team];
      ctx.fillText(String(score), cx, 140);
      // Hammer marker.
      if (hammer) {
        ctx.font = `700 12px ${FONT}`;
        ctx.fillStyle = 'rgba(255,215,120,0.95)';
        ctx.fillText('★ HAMMER', cx, 162);
      }
      // Shot stone chip.
      const house = match.houseSummary();
      if (house.length && house[0].team === team) {
        ctx.font = `700 11px ${FONT}`;
        ctx.fillStyle = 'rgba(235,245,252,0.9)';
        ctx.fillText('● SHOT', cx, hammer ? 180 : 162);
      }
      // Stones left.
      const left = match.stonesLeft[team];
      for (let i = 0; i < CFG.STONES_PER_TEAM; i++) {
        const bx = cx - (CFG.STONES_PER_TEAM - 1) * 9 / 2 + i * 9;
        ctx.beginPath();
        ctx.ellipse(bx, 198, 4.4, 3.6, 0, 0, 7);
        if (i < left) { ctx.fillStyle = CFG.COL[team]; ctx.fill(); }
        else {
          ctx.strokeStyle = 'rgba(160,185,202,0.5)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }
      // Turn highlight.
      if (isTurn || isThink) {
        const pul = 0.5 + 0.5 * Math.sin(this.time * 4.2);
        ctx.strokeStyle = `rgba(255,255,255,${0.25 + pul * 0.45})`;
        ctx.lineWidth = 2;
        this.roundRect(cx - 86, 56, 172, 156, 12);
        ctx.stroke();
      }
    }

    // End marker, top centre.
    ctx.textAlign = 'center';
    ctx.font = `800 20px ${FONT}`;
    ctx.fillStyle = 'rgba(238,246,252,0.95)';
    const endLabel = match.extraEnd ? 'EXTRA END'
      : (match.currentEnd > match.ends ? `EXTRA ${match.currentEnd - match.ends}` : `END ${match.currentEnd} / ${match.ends}`);
    ctx.fillText(endLabel, V.W / 2, 70);
    // Per-end mini scores.
    ctx.font = `600 12px ${FONT}`;
    ctx.fillStyle = 'rgba(170,196,214,0.85)';
    const n = Math.max(match.scores.length, 1);
    const cellW = Math.min(26, 240 / match.ends);
    let x0 = V.W / 2 - (match.ends - 1) * cellW / 2;
    for (let i = 0; i < match.ends; i++) {
      const e = match.scores[i];
      const cx = x0 + i * cellW;
      const active = i === match.scores.length - 1 && (match.phase === 'end-scored' || match.phase === 'over');
      ctx.fillStyle = active ? 'rgba(255,225,150,0.9)' : (e ? (e.red ? 'rgba(217,75,66,0.85)' : e.yellow ? 'rgba(239,197,62,0.85)' : 'rgba(160,180,196,0.6)') : 'rgba(120,140,158,0.45)');
      ctx.beginPath();
      ctx.ellipse(cx, 88, 8.6, 8, 0, 0, 7);
      ctx.fill();
      if (e && (e.red || e.yellow)) {
        ctx.fillStyle = '#0e1a24';
        ctx.font = `800 10px ${FONT}`;
        ctx.fillText(String(e.red || e.yellow), cx, 91.5);
      }
    }

    // Bottom hint bar.
    const hint = this.hintText(match, extras);
    if (hint) {
      ctx.font = `600 15px ${FONT}`;
      const w = ctx.measureText(hint).width + 44;
      const y = V.H - 34;
      ctx.fillStyle = 'rgba(8,17,26,0.78)';
      ctx.strokeStyle = 'rgba(150,180,205,0.35)';
      ctx.lineWidth = 1;
      this.roundRect(V.W / 2 - w / 2, y - 21, w, 32, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(228,240,250,0.94)';
      ctx.textAlign = 'center';
      ctx.fillText(hint, V.W / 2, y);
    }

    // Sweep heat bar while the player sweeps.
    if (extras.sweeper && extras.sweeper.active && extras.sweeper.team === CFG.TEAM_YOU) {
      const heat = extras.sweeper.heat;
      const bx = 30, by = V.H - 96, bw = 150;
      ctx.fillStyle = 'rgba(8,17,26,0.78)';
      this.roundRect(bx - 10, by - 24, bw + 20, 46, 8);
      ctx.fill();
      ctx.font = `700 11px ${FONT}`;
      ctx.fillStyle = 'rgba(230,240,250,0.9)';
      ctx.textAlign = 'left';
      ctx.fillText('SWEEP', bx, by - 9);
      ctx.fillStyle = 'rgba(150,170,188,0.5)';
      ctx.fillRect(bx, by, bw, 9);
      const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      g.addColorStop(0, '#7fd4ff');
      g.addColorStop(0.7, '#ffd166');
      g.addColorStop(1, '#ff6b6b');
      ctx.fillStyle = g;
      ctx.fillRect(bx, by, bw * heat, 9);
    }
  }

  hintText(match, extras) {
    if (extras.hintOverride) return extras.hintOverride;
    const d = this.delivery;
    switch (match.phase) {
      case 'aim':
        return match.turnTeam === CFG.TEAM_YOU
          ? 'YOUR THROW — DRAG BACK FROM THE STONE, RELEASE TO LET IT GO · T = SPIN'
          : 'YOUR THROW';
      case 'ai-thinking': return 'GLACIER BAY AI IS READING THE HOUSE…';
      case 'sliding': {
        const st = match.lastShot;
        if (st && st.team === CFG.TEAM_AI && st.meta && st.meta.desc) {
          return `GLACIER BAY AI CALLS: ${st.meta.desc} — ${st.meta.weight || 'DRAW'} WEIGHT`;
        }
        return 'HOLD CLICK OR SPACE TO SWEEP YOUR STONE';
      }
      case 'settle': return 'THE STONES SETTLE…';
      case 'end-scored': return 'CLICK TO CONTINUE';
      default: return '';
    }
  }

  // ------------------------------------------------------- mode screens
  drawThink(match) {
    const ctx = this.ctx;
    const [bx, by] = this.w2s(0, CFG.Y_TEE);
    const pul = 0.5 + 0.5 * Math.sin(this.time * 5);
    const p = this.pAt(by);
    ctx.strokeStyle = `rgba(255,255,255,${0.25 + pul * 0.4})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.ellipse(bx, by, CFG.RING_12 * p * (0.8 + pul * 0.12), CFG.RING_12 * this.cam.k * (0.8 + pul * 0.12), 0, 0, 7);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  drawTitle() {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(6,13,20,0.62)';
    ctx.fillRect(0, 0, V.W, V.H);
    const cx = V.W / 2;

    // Title.
    ctx.textAlign = 'center';
    const g = ctx.createLinearGradient(0, 116, 0, 186);
    g.addColorStop(0, '#f4fafd');
    g.addColorStop(1, '#9cc9e8');
    ctx.font = `800 64px ${FONT}`;
    ctx.fillStyle = g;
    ctx.fillText('STONE & BROOM', cx, 178);
    ctx.font = `600 17px ${FONT}`;
    ctx.fillStyle = 'rgba(214,232,244,0.9)';
    ctx.fillText('A CURLING MATCH — ONE HUMAN, ONE MACHINE', cx, 208);

    // Difficulty cards.
    const cards = [
      ['club', 'CLUB NIGHT', 'Aim wanders, weight drifts.\nA kind first opponent.'],
      ['regional', 'REGIONAL TOUR', 'Honest draws, hits that land.\nThe honest match.'],
      ['olympic', 'OLYMPIC PODIUM', 'Throws to the millimetre.\nBring your broom.']
    ];
    const cw = 236, ch = 150, gap = 26;
    const y0 = 268;
    cards.forEach(([key, label, blurb], i) => {
      const x = cx + (i - 1) * (cw + gap) - cw / 2;
      const hover = this.hoverButton === key;
      ctx.fillStyle = hover ? 'rgba(28,52,74,0.92)' : 'rgba(16,32,48,0.88)';
      ctx.strokeStyle = key === 'olympic' ? 'rgba(255,215,120,0.8)' : 'rgba(140,180,210,0.55)';
      ctx.lineWidth = hover ? 2.4 : 1.4;
      this.roundRect(x, y0, cw, ch, 12);
      ctx.fill();
      ctx.stroke();
      ctx.font = `800 21px ${FONT}`;
      ctx.fillStyle = key === 'olympic' ? '#ffd778' : '#cfe6f6';
      ctx.fillText(label, x + cw / 2, y0 + 44);
      ctx.font = `500 13.5px ${FONT}`;
      ctx.fillStyle = 'rgba(198,218,232,0.9)';
      blurb.split('\n').forEach((line, j) => ctx.fillText(line, x + cw / 2, y0 + 74 + j * 19));
      ctx.font = `700 12px ${FONT}`;
      ctx.fillStyle = 'rgba(150,178,198,0.85)';
      ctx.fillText('8 ENDS · 8 STONES', x + cw / 2, y0 + ch - 18);
      this.buttons.push({ id: 'diff:' + key, x, y: y0, w: cw, h: ch });
    });

    // How to play.
    ctx.font = `600 14.5px ${FONT}`;
    ctx.fillStyle = 'rgba(222,238,248,0.92)';
    const lines = [
      'DRAG BACK FROM THE STONE TO AIM — FARTHER BACK, HEAVIER WEIGHT',
      'RELEASE TO THROW · T SWITCHES IN-TURN / OUT-TURN (THE CURL)',
      'HOLD CLICK OR SPACE WHILE IT SLIDES TO SWEEP — LESS FRICTION, STRAIGHTER PATH',
      'CLOSEST TO THE BUTTON SCORES · HOG LINE & BACK LINE ARE OUT · 8 ENDS'
    ];
    lines.forEach((l, i) => ctx.fillText(l, cx, 486 + i * 26));
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = 'rgba(150,178,198,0.8)';
    ctx.fillText('M — SOUND · R — RESTART MATCH', cx, 606);
    ctx.font = `500 12px ${FONT}`;
    ctx.fillStyle = 'rgba(120,148,170,0.7)';
    ctx.fillText('works with mouse, touch and keyboard · no files, no network, just one page', cx, V.H - 44);
  }

  drawEndBanner(match) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(6,13,20,0.55)';
    ctx.fillRect(0, 0, V.W, V.H);
    const last = match.scores[match.scores.length - 1];
    const res = last && (last.red || last.yellow)
      ? { team: last.red ? 'red' : 'yellow', pts: last.red || last.yellow }
      : null;
    const cx = V.W / 2, cy = 330;
    const w = 560, h = 250;
    ctx.fillStyle = 'rgba(14,28,42,0.94)';
    ctx.strokeStyle = 'rgba(150,190,220,0.5)';
    ctx.lineWidth = 1.6;
    this.roundRect(cx - w / 2, cy - h / 2, w, h, 16);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'center';
    const endNum = match.scores.length + (match.phase === 'end-scored' ? 0 : 0);
    ctx.font = `800 17px ${FONT}`;
    ctx.fillStyle = 'rgba(160,190,214,0.9)';
    const which = match.extraEnd && match.currentEnd > match.ends
      ? `EXTRA END ${match.currentEnd - match.ends}` : `END ${Math.min(match.scores.length, match.ends)}`;
    ctx.fillText(which, cx, cy - h / 2 + 44);
    if (res) {
      const name = CFG.TEAM_NAMES[res.team];
      ctx.font = `800 34px ${FONT}`;
      ctx.fillStyle = CFG.COL[res.team];
      ctx.fillText(`${name}`, cx, cy - 6);
      ctx.font = `800 26px ${FONT}`;
      ctx.fillStyle = 'rgba(240,248,254,0.96)';
      ctx.fillText(`SCORES ${res.pts}`, cx, cy + 26);
    } else {
      ctx.font = `800 30px ${FONT}`;
      ctx.fillStyle = 'rgba(220,234,244,0.9)';
      ctx.fillText('BLANK END', cx, cy + 8);
    }
    ctx.font = `700 22px ${FONT}`;
    ctx.fillStyle = 'rgba(236,244,252,0.95)';
    ctx.fillText(`FROSTLINE ${match.total('red')}   —   ${match.total('yellow')} GLACIER`, cx, cy + 74);
    ctx.font = `600 14px ${FONT}`;
    ctx.fillStyle = 'rgba(170,196,214,0.9)';
    const nextHammer = match.hammer === 'red' ? 'FROSTLINE (YOU)' : 'GLACIER BAY AI';
    ctx.fillText(`NEXT END — HAMMER: ${nextHammer}`, cx, cy + 104);
    const pul = 0.5 + 0.5 * Math.sin(this.time * 4);
    ctx.fillStyle = `rgba(255,255,255,${0.45 + pul * 0.5})`;
    ctx.font = `700 14px ${FONT}`;
    ctx.fillText('CLICK OR WAIT TO CONTINUE', cx, cy + h / 2 - 24);
  }

  drawFinal(match) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(6,13,20,0.68)';
    ctx.fillRect(0, 0, V.W, V.H);
    const cx = V.W / 2;
    const win = match.winner;
    const you = win === CFG.TEAM_YOU;
    ctx.textAlign = 'center';
    ctx.font = `800 15px ${FONT}`;
    ctx.fillStyle = 'rgba(160,190,214,0.9)';
    ctx.fillText('FINAL', cx, 128);
    ctx.font = `800 40px ${FONT}`;
    if (win) {
      ctx.fillStyle = CFG.COL[win];
      ctx.fillText(CFG.TEAM_NAMES[win], cx, 172);
      ctx.font = `800 46px ${FONT}`;
      ctx.fillStyle = 'rgba(244,250,255,0.97)';
      ctx.fillText(`${match.total('red')}  —  ${match.total('yellow')}`, cx, 224);
      ctx.font = `700 18px ${FONT}`;
      ctx.fillStyle = 'rgba(210,230,244,0.9)';
      ctx.fillText(you ? 'YOU TAKE THE MATCH' : 'THE MACHINE TAKES THE MATCH', cx, 254);
    } else {
      ctx.fillStyle = 'rgba(230,240,250,0.95)';
      ctx.fillText('A TIE', cx, 190);
    }

    // Stats table.
    const st = match.stats;
    const rows = [
      ['', CFG.TEAM_NAMES.red, CFG.TEAM_NAMES.yellow],
      ['POINTS', match.total('red'), match.total('yellow')],
      ['ENDS WON', match.scores.filter(e => e.red > 0).length, match.scores.filter(e => e.yellow > 0).length],
      ['TAKEOUTS', st.red.takeouts, st.yellow.takeouts],
      ['DRAW COUNT', st.red.drawsInHouse, st.yellow.drawsInHouse],
      ['SWEEP TIME', `${st.red.sweepSeconds.toFixed(1)}s`, `${st.yellow.sweepSeconds.toFixed(1)}s`]
    ];
    const ty = 296, rh = 30, tw = 460;
    ctx.font = `600 14px ${FONT}`;
    rows.forEach((r, i) => {
      const y = ty + i * rh;
      if (i === 0) { ctx.fillStyle = 'rgba(180,205,222,0.95)'; ctx.font = `700 13px ${FONT}`; }
      else { ctx.fillStyle = 'rgba(212,230,242,0.9)'; ctx.font = `600 14px ${FONT}`; }
      ctx.textAlign = 'left';
      ctx.fillText(String(r[0]), cx - tw / 2 + 8, y);
      ctx.textAlign = 'center';
      ctx.fillStyle = i === 0 ? 'rgba(230,240,250,0.95)' : CFG.COL.red;
      ctx.fillText(String(r[1]), cx - 100, y);
      ctx.fillStyle = i === 0 ? 'rgba(230,240,250,0.95)' : CFG.COL.yellow;
      ctx.fillText(String(r[2]), cx + 100, y);
    });

    // Per-end strip.
    ctx.textAlign = 'center';
    ctx.font = `600 12px ${FONT}`;
    ctx.fillStyle = 'rgba(160,185,205,0.85)';
    ctx.fillText('ENDS', cx, ty + rows.length * rh + 26);
    match.scores.forEach((e, i) => {
      const x = cx - (match.scores.length - 1) * 14 + i * 14;
      ctx.beginPath();
      ctx.ellipse(x, ty + rows.length * rh + 48, 9, 8.4, 0, 0, 7);
      ctx.fillStyle = e.red ? 'rgba(217,75,66,0.9)' : e.yellow ? 'rgba(239,197,62,0.9)' : 'rgba(150,170,188,0.55)';
      ctx.fill();
      if (e.red || e.yellow) {
        ctx.fillStyle = '#0e1a24';
        ctx.font = `800 10px ${FONT}`;
        ctx.fillText(String(e.red || e.yellow), x, ty + rows.length * rh + 51);
      }
    });

    // Buttons.
    const bw = 210, bh = 52, gap = 24;
    const y0 = 596;
    [['again', 'PLAY AGAIN'], ['menu', 'CHANGE DIFFICULTY']].forEach(([id, label], i) => {
      const x = cx + (i === 0 ? -bw - gap / 2 : gap / 2);
      ctx.fillStyle = id === 'again' ? 'rgba(45,88,124,0.95)' : 'rgba(24,46,66,0.95)';
      ctx.strokeStyle = 'rgba(160,200,230,0.6)';
      ctx.lineWidth = 1.6;
      this.roundRect(x, y0, bw, bh, 11);
      ctx.fill();
      ctx.stroke();
      ctx.font = `800 17px ${FONT}`;
      ctx.fillStyle = '#e8f2fa';
      ctx.fillText(label, x + bw / 2, y0 + bh / 2 + 6);
      this.buttons.push({ id, x, y: y0, w: bw, h: bh });
    });
  }

  // ------------------------------------------------------------ effects
  onClack(ev) {
    this.ripples.push({ x: ev.x, y: ev.y, t: 0, mag: ev.impact });
  }
  onOut(stone) {
    this.fades.set(stone.id, 1);
  }
  tick(dt) {
    for (const r of this.ripples) r.t += dt;
    this.ripples = this.ripples.filter(r => r.t < 0.6);
    for (const [id, f] of this.fades) {
      const nf = f - dt * 1.6;
      if (nf <= 0) this.fades.delete(id);
      else this.fades.set(id, nf);
    }
    for (const s of this.snow) {
      s.y += s.v * dt;
      s.ph += dt;
      if (s.y > V.H + 6) { s.y = -6; s.x = Math.random() * V.W; }
    }
  }
  drawRipples() {
    const ctx = this.ctx;
    for (const r of this.ripples) {
      const f = r.t / 0.6;
      const [x, y] = this.w2s(r.x, r.y);
      const p = this.pAt(y);
      const rad = (0.12 + f * (0.32 + r.mag * 0.1));
      ctx.strokeStyle = `rgba(255,255,255,${(1 - f) * 0.75})`;
      ctx.lineWidth = 2.4 * (1 - f) + 0.6;
      ctx.beginPath();
      ctx.ellipse(x, y, rad * p, rad * this.cam.k, 0, 0, 7);
      ctx.stroke();
    }
  }
  drawSnow() {
    const ctx = this.ctx;
    for (const s of this.snow) {
      const sway = Math.sin(s.ph * 1.3) * 10;
      ctx.beginPath();
      ctx.arc(s.x + sway, s.y, s.r, 0, 7);
      ctx.fillStyle = `rgba(235,245,252,${0.25 + s.r * 0.18})`;
      ctx.fill();
    }
  }

  roundRect(x, y, w, h, r) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
