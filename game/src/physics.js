// physics.js — the curling physics: friction, curl, stone-on-stone collisions,
// out-of-play lines. Pure top-down metres, no DOM; the renderer projects it.
// One job: move stones honestly.

import { CFG } from './config.js';

let STONE_SEQ = 1;

export class Stone {
  constructor(team, x, y) {
    this.id = STONE_SEQ++;
    this.team = team;            // 'red' | 'yellow'
    this.x = x; this.y = y;      // position, metres.
    this.vx = 0; this.vy = 0;    // velocity, m/s (forward is -y).
    this.spin = 0;               // rotation, radians accumulated (sign = direction).
    this.spinRate = 0;           // radians per second of rotation.
    this.moving = false;
    this.inPlay = true;          // false once out (side, back, or hogged).
    this.swept = 0;              // seconds this stone has been swept.
    this.wasDelivered = false;   // true for stones thrown this end.
    this.hogged = false;         // removed at the far hog line.
    this.hitOutCount = 0;        // stones this stone removed (takeout stat).
  }

  get speed() { return Math.hypot(this.vx, this.vy); }

  launch(vx, vy, spinDir) {
    this.vx = vx; this.vy = vy;
    // ~2.5 turns over a draw: a real stone leaves the hand at ~0.6 rad/s.
    this.spinRate = spinDir * 0.62;
    this.spin = 0;
    this.moving = true;
    this.wasDelivered = true;
  }
}

export function resetStoneSeq() { STONE_SEQ = 1; }

// One physics sub-step for one stone. sweepMult is the sweeping effect on this
// stone: { friction: multiplier, curl: multiplier } or null when not swept.
export function stepStone(s, dt, sweep) {
  if (!s.moving || !s.inPlay) return;
  const v = s.speed;
  if (v < CFG.V_STOP) { s.moving = false; s.vx = 0; s.vy = 0; s.spinRate = 0; return; }

  const frictionMult = sweep ? sweep.friction : 1;
  const curlMult = sweep ? sweep.curl : 1;

  // Base friction acts against the velocity direction.
  const fr = CFG.FRICTION * frictionMult;
  let nvx = s.vx - (s.vx / v) * fr * dt;
  let nvy = s.vy - (s.vy / v) * fr * dt;

  // Curl: lateral acceleration perpendicular to travel, set by rotation sign.
  // A clockwise stone (positive spinRate) drifts to its right (+x when heading
  // -y). The curl fades as the stone slows, which is why the last metres bend.
  const speedFactor = Math.pow(v / 3.0, CFG.CURL_FALLOFF);
  const curlA = CFG.CURL_K * Math.sign(s.spinRate) * speedFactor * curlMult;
  // Perpendicular of travel direction (vx, vy) -> (-vy, vx) / v. With travel
  // up-sheet (vy < 0) this points +x, so a +spin stone drifts to its right.
  const px = -s.vy / v, py = s.vx / v;
  nvx += curlA * px * dt;
  nvy += curlA * py * dt;

  s.vx = nvx; s.vy = nvy;
  s.spin += s.spinRate * dt;
  s.spinRate *= (1 - CFG.SPIN_DECAY * dt);
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  if (sweep) s.swept += dt;
}

// Impulse-based collision of two equal-mass discs. Returns impact speed (0 when
// they do not touch), for sound and sparks.
export function collidePair(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const minD = CFG.STONE_R * 2;
  if (d === 0 || d >= minD) return 0;
  const nx = dx / d, ny = dy / d;
  // Separate the overlap evenly.
  const push = (minD - d) / 2;
  a.x -= nx * push; a.y -= ny * push;
  b.x += nx * push; b.y += ny * push;
  // Relative velocity along the normal.
  const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
  const vn = rvx * nx + rvy * ny;
  if (vn > 0) return 0; // already separating.
  const impact = -vn;
  const e = CFG.RESTITUTION;
  const j = -(1 + e) * vn / 2; // equal masses.
  a.vx -= j * nx; a.vy -= j * ny;
  b.vx += j * nx; b.vy += j * ny;
  // Tangential drag: nudges both spins toward exchanged rotation.
  const tvx = -ny, tvy = nx;
  const vt = rvx * tvx + rvy * tvy;
  const ft = CFG.TANGENT_FRICTION * vt * 0.5;
  a.vx += ft * tvx; a.vy += ft * tvy;
  b.vx -= ft * tvx; b.vy -= ft * tvy;
  const spinNudge = CFG.TANGENT_FRICTION * vt * 0.35;
  a.spinRate += spinNudge * 0.05;
  b.spinRate -= spinNudge * 0.05;
  // A struck stone must wake up: momentum without the moving flag is ignored.
  if (Math.hypot(a.vx, a.vy) > CFG.V_STOP) a.moving = true;
  if (Math.hypot(b.vx, b.vy) > CFG.V_STOP) b.moving = true;
  return impact;
}

// Out-of-play checks against the sheet's lines. Returns an event object when a
// stone leaves play, else null.
export function checkLines(s, ctx) {
  if (!s.inPlay) return null;
  // Side lines: past the sheet edge entirely.
  if (Math.abs(s.x) > CFG.SHEET_HALF_W + CFG.STONE_R * 0.5) {
    s.inPlay = false;
    return { type: 'out', stone: s, reason: 'side' };
  }
  // Back line: the stone's centre past y=0.
  if (s.y < CFG.Y_BACK) {
    s.inPlay = false;
    return { type: 'out', stone: s, reason: 'back' };
  }
  // Hog line: only for a stone still travelling forward that has not yet passed
  // the far hog line and is now slowing below hog-weight — it stops short and is
  // removed once it comes to rest (checked in match.js when the end settles).
  return null;
}

// Integrate the whole world for dt seconds of simulated time. sweepOf(stone)
// returns the sweep multiplier object or null. Returns the events that happened
// (clacks with impact, outs with reasons) so audio/effects can react.
export function stepWorld(stones, dt, sweepOf) {
  const events = [];
  const steps = Math.max(1, Math.ceil(dt / CFG.SUB_DT));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    for (const s of stones) {
      if (s.moving && s.inPlay) {
        stepStone(s, h, sweepOf ? sweepOf(s) : null);
        const ev = checkLines(s, null);
        if (ev) events.push(ev);
      }
    }
    // Collisions, a few passes for stability in pile-ups.
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      for (let a = 0; a < stones.length; a++) {
        const A = stones[a];
        if (!A.inPlay) continue;
        for (let b = a + 1; b < stones.length; b++) {
          const B = stones[b];
          if (!B.inPlay) continue;
          const impact = collidePair(A, B);
          if (impact > 0.02) {
            any = true;
            if (pass === 0) {
              events.push({ type: 'clack', impact, x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, a: A, b: B });
              // Takeout bookkeeping: a delivered stone that knocks another out.
              const fast = impact > 1.1;
              if (fast) {
                if (A.wasDelivered && !B.moving && B.speed === 0) A.hitOutCount += 0; // counted on removal
                if (B.wasDelivered && !A.moving && A.speed === 0) B.hitOutCount += 0;
              }
            }
          }
        }
      }
      if (!any) break;
    }
  }
  return events;
}

// Where will a stone launched from (x0, y0) at (vx, vy) stop? Fast forward the
// same physics without collisions — used by the aiming guide and the AI.
export function projectStop(x0, y0, vx, vy, spinDir, sweepPlan) {
  const probe = new Stone('red', x0, y0);
  probe.launch(vx, vy, spinDir);
  let t = 0;
  const dt = 1 / 60;
  const sweep = sweepPlan ? { friction: CFG.SWEEP_FRICTION_MULT, curl: CFG.SWEEP_CURL_MULT } : null;
  while (probe.moving && t < 40) {
    stepStone(probe, dt, sweep);
    t += dt;
  }
  return { x: probe.x, y: probe.y, t };
}

// Choose a launch velocity that stops the stone at (tx, ty), curl included.
// Iterates: aim, project, correct. Returns {vx, vy} — the AI's clean throw.
export function solveThrow(x0, y0, tx, ty, spinDir, sweepPlan) {
  let aimx = tx, aimy = ty;
  let vx = 0, vy = 0;
  for (let iter = 0; iter < 6; iter++) {
    const dx = aimx - x0, dy = aimy - y0;
    const len = Math.hypot(dx, dy) || 1;
    // Speed from stopping distance under constant friction (curl shifts little).
    let v = Math.sqrt(2 * CFG.FRICTION * len);
    if (sweepPlan) v *= Math.sqrt(1 / CFG.SWEEP_FRICTION_MULT) * 0.5 + Math.sqrt(CFG.SWEEP_FRICTION_MULT) * 0.5;
    vx = (dx / len) * v; vy = (dy / len) * v;
    const stop = projectStop(x0, y0, vx, vy, spinDir, sweepPlan);
    const errx = tx - stop.x, erry = ty - stop.y;
    if (Math.hypot(errx, erry) < 0.05) break;
    aimx += errx * 0.85; aimy += erry * 0.85;
  }
  return { vx, vy };
}
