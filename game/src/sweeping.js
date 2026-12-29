// sweeping.js — the sweepers. One job: apply sweeping to a moving stone and
// keep the marks the broom leaves on the ice (the renderer paints them).

import { CFG } from './config.js';
import { canSweep } from './rules.js';
import { clamp } from './rng.js';

export class Sweeper {
  constructor() {
    this.active = false;      // broom is on the ice right now.
    this.team = null;         // which team sweeps.
    this.target = null;       // the Stone being swept.
    this.heat = 0;            // 0..1 — hot sweepers lose bite.
    this.strokes = [];        // brush marks: {x, y, team, age} painted on the ice.
    this.strokeClock = 0;
    this.seconds = { red: 0, yellow: 0 }; // sweep time per team, for the stats.
  }

  start(team, stone) {
    this.active = true;
    this.team = team;
    this.target = stone;
  }

  stop() {
    this.active = false;
    this.target = null;
  }

  // Physics effect on a given stone this tick, or null.
  effect(stone) {
    if (!this.active || this.target !== stone) return null;
    const eff = this.heat > CFG.SWEEP_HOT ? CFG.SWEEP_HOT_MULT : 1;
    return {
      friction: 1 - (1 - CFG.SWEEP_FRICTION_MULT) * eff,
      curl: 1 - (1 - CFG.SWEEP_CURL_MULT) * eff
    };
  }

  update(dt) {
    if (this.active && this.target) {
      this.heat = clamp(this.heat + CFG.SWEEP_HEAT_RATE * dt, 0, 1);
      this.seconds[this.team] += dt;
      // Brush marks every ~90 ms of sweep time along the stone's path.
      this.strokeClock += dt;
      const cadence = 0.09;
      while (this.strokeClock >= cadence) {
        this.strokeClock -= cadence;
        const jitter = (Math.random() - 0.5) * 0.16;
        this.strokes.push({
          x: this.target.x + jitter,
          y: this.target.y - 0.35 - Math.random() * 0.25,
          team: this.team,
          age: 0
        });
        if (this.strokes.length > 900) this.strokes.shift();
      }
    } else {
      this.heat = clamp(this.heat - CFG.SWEEP_COOL_RATE * dt, 0, 1);
    }
    for (const st of this.strokes) st.age += dt;
  }

  // The AI decides whether to sweep its stone: `keep` is true when the shot is
  // light and wants distance, or heavy shots never get swept.
  aiApply(team, stone, keep, iq) {
    if (!keep || !stone) { if (this.team === team) this.stop(); return; }
    if (Math.random() < iq && canSweep(team, stone)) this.start(team, stone);
  }

  clearMarks() {
    this.strokes.length = 0;
    this.heat = 0;
    this.strokeClock = 0;
    this.active = false;
    this.target = null;
  }
}
