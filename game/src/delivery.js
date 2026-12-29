// delivery.js — pointer & keyboard input for aiming, throwing, sweeping.
// Pure input→state translation; main.js decides what the state means per phase.

import { CFG } from './config.js';

const V = CFG.VIEW;
const DRAG_MIN = CFG.DRAG_MIN;   // px below which a release cancels
const DRAG_MAX = CFG.DRAG_MAX;   // px at which power saturates
const ANGLE_LIMIT = 0.6632;      // 38° from straight up-sheet
const WEIGHTS = CFG.WEIGHTS;

export class Delivery {
  constructor() {
    this.enabled = false;      // main sets true during player 'aim' phase
    this.dragging = false;
    this.sx = 0; this.sy = 0;  // drag start (screen px, logical coords)
    this.px = 0; this.py = 0;  // current pointer
    this.spinDir = 1;          // +1 in-turn (curls left for red), -1 out-turn
    this.sweeping = false;     // player is sweeping now
    this.spaceDown = false;
    this.pointerDown = false;
    this._onThrow = null;      // (aim) => void
    this._canvas = null;
    if (typeof window !== 'undefined') this._bind();
  }

  onThrow(fn) { this._onThrow = fn; }

  _bind() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      switch (e.key.toLowerCase()) {
        case 't':
          this.spinDir = -this.spinDir;
          this.spinDirty = true;
          break;
        case ' ':
          e.preventDefault();
          this.spaceDown = true;
          break;
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === ' ') this.spaceDown = false;
    });
  }

  attach(canvas) {
    this._canvas = canvas;
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture?.(e.pointerId);
      this.pointerDown = true;
      if (!this.enabled) return;
      const p = this._local(e);
      this.dragging = true;
      this.sx = p.x; this.sy = p.y;
      this.px = p.x; this.py = p.y;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const p = this._local(e);
      this.px = p.x; this.py = p.y;
    });
    canvas.addEventListener('pointerup', (e) => {
      this.pointerDown = false;
      if (!this.dragging) return;
      this.dragging = false;
      const aim = this.state();
      if (aim && this._onThrow) this._onThrow(aim);
    });
    canvas.addEventListener('pointercancel', () => {
      this.pointerDown = false;
      this.dragging = false;
    });
  }

  _local(e) {
    const r = this._canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (V.W / Math.max(1, r.width)),
      y: (e.clientY - r.top) * (V.H / Math.max(1, r.height)),
    };
  }

  // Current aim, or null when not dragging / too short.
  state() {
    if (!this.dragging) return null;
    const dx = this.px - this.sx, dy = this.py - this.sy;
    const len = Math.hypot(dx, dy);
    if (len < DRAG_MIN) return null;
    // throw direction = opposite of drag vector (slingshot), up-sheet
    let ux = -dx / len, uy = -dy / len;
    if (uy > -0.34) { // must go up-sheet at all
      const s = Math.sign(ux) || 1;
      ux = s * Math.sin(ANGLE_LIMIT);
      uy = -Math.cos(ANGLE_LIMIT);
    } else {
      // clamp angle from vertical
      const a = Math.atan2(Math.abs(ux), -uy);
      if (a > ANGLE_LIMIT) {
        const s = Math.sign(ux);
        ux = s * Math.sin(ANGLE_LIMIT);
        uy = -Math.cos(ANGLE_LIMIT);
      }
    }
    const t = Math.min(1, Math.max(0, (len - DRAG_MIN) / (DRAG_MAX - DRAG_MIN)));
    const v = CFG.V_MIN + t * (CFG.V_MAX - CFG.V_MIN);
    return { vx: ux * v, vy: uy * v, v, spinDir: this.spinDir, weight: this.weightIndex(v) };
  }

  weightIndex(v) {
    let i = 0;
    for (let k = 0; k < WEIGHTS.length; k++) if (v >= WEIGHTS[k].v) i = k;
    return i;
  }

  reset() {
    this.dragging = false;
    this.enabled = false;
    this.sweeping = false;
  }
}
