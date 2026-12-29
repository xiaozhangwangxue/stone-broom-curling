// match.js — the match controller: ends, the hammer, turns, deliveries, the
// settle-and-score flow and the stats. One job: run the game.

import { CFG } from './config.js';
import { Stone, stepWorld } from './physics.js';
import { scoreEnd, nextHammer, settleHogRule, inHouse, canSweep } from './rules.js';
import { chooseShot, aiWantsSweep } from './ai.js';
import { clamp } from './rng.js';

export class Match {
  constructor(opts = {}) {
    this.ends = opts.ends || CFG.ENDS;
    this.diff = (typeof opts.difficulty === 'string'
      ? CFG.DIFFICULTIES[opts.difficulty]
      : opts.difficulty) || CFG.DIFFICULTIES.regional;
    this.rng = opts.rng || Math.random;
    this.hooks = opts.hooks || {};
    this.sweeper = opts.sweeper || null;
    this.stones = [];
    this.scores = [];           // per end: {red, yellow, blank}
    this.currentEnd = 0;
    this.hammer = opts.firstHammer || CFG.TEAM_YOU;   // who throws last.
    this.turnTeam = null;
    this.phase = 'idle';        // idle | aim | ai-thinking | sliding | settle | end-scored | over
    this.stonesLeft = { red: 0, yellow: 0 };
    this.stats = this.freshStats();
    this.aiShot = null;
    this.thinkTimer = 0;
    this.hackX = 0;
    this.extraEnd = false;
    this.winner = null;
    this.lastShot = null;
    this.settleDelay = 0;
  }

  freshStats() {
    return {
      red: { takeouts: 0, drawsInHouse: 0, sweepSeconds: 0 },
      yellow: { takeouts: 0, drawsInHouse: 0, sweepSeconds: 0 }
    };
  }

  on(type, data) {
    if (this.hooks[type]) this.hooks[type](data, this);
  }

  start() {
    this.currentEnd = 1;
    this.scores = [];
    this.beginEnd();
  }

  beginEnd() {
    this.stones = [];
    this.stonesLeft = { red: CFG.STONES_PER_TEAM, yellow: CFG.STONES_PER_TEAM };
    if (this.sweeper) this.sweeper.clearMarks();
    // The team without the hammer throws first.
    this.turnTeam = this.hammer === 'red' ? 'yellow' : 'red';
    this.phase = 'aim';
    this.aiShot = null;
    this.on('end', {
      end: this.currentEnd, total: this.endsTotal(), hammer: this.hammer
    });
    this.beginTurn();
  }

  endsTotal() {
    return this.extraEnd ? this.ends : this.ends;
  }

  beginTurn() {
    if (this.stonesLeft[this.turnTeam] <= 0) {
      // This team is out of stones; the other throws the rest.
      const other = this.turnTeam === 'red' ? 'yellow' : 'red';
      if (this.stonesLeft[other] > 0) this.turnTeam = other;
      else { this.settleEnd(); return; }
    }
    if (this.turnTeam === CFG.TEAM_AI) {
      this.phase = 'ai-thinking';
      this.thinkTimer = 0;
      // The skip studies the house before calling the shot.
      this.aiThink = this.diff.thinkMin + this.rng() * (this.diff.thinkMax - this.diff.thinkMin);
      this.on('ai-turn', {});
    } else {
      this.phase = 'aim';
      this.on('turn', { team: this.turnTeam, left: this.stonesLeft });
    }
  }

  total(team) {
    let t = 0;
    for (const e of this.scores) t += e[team];
    return t;
  }

  // The player (or the self-test) delivers a stone.
  deliver(team, vx, vy, spinDir, meta = {}) {
    const s = new Stone(team, this.hackX, CFG.Y_HACK);
    s.launch(vx, vy, spinDir);
    this.stones.push(s);
    this.stonesLeft[team]--;
    this.lastShot = { team, stone: s, ...meta };
    this.phase = 'sliding';
    this.on('thrown', { team, stone: s, meta, left: { ...this.stonesLeft } });
  }

  // The machine's turn.
  updateAi(dt) {
    if (this.phase !== 'ai-thinking') return;
    this.thinkTimer += dt;
    if (this.thinkTimer < this.aiThink) return;
    const shot = chooseShot(this, this.diff, this.rng);
    this.aiShot = shot;
    this.aiThink = 0;
    this.on('ai-shot', { desc: shot.desc, weight: shot.weight, spin: shot.spinDir });
    this.deliver(CFG.TEAM_AI, shot.vx, shot.vy, shot.spinDir, { desc: shot.desc, weight: shot.weight });
  }

  update(dt) {
    this.updateAi(dt);
    if (this.sweeper) this.sweeper.update(dt);
    if (this.phase !== 'sliding' && this.phase !== 'settle') return;

    if (this.phase === 'settle') {
      // A short breath between throws, then play moves on.
      this.settleDelay -= dt;
      if (this.settleDelay <= 0) this.nextTurnOrEnd();
      return;
    }

    // AI sweeping decisions, twice a second.
    this.sweepTick = (this.sweepTick || 0) + dt;
    if (this.sweepTick > 0.25 && this.aiShot) {
      this.sweepTick = 0;
      const mine = this.stones.find(s => s.team === CFG.TEAM_AI && s.moving && s.inPlay);
      if (mine && this.sweeper && this.sweeper.team !== CFG.TEAM_AI) {
        const wants = aiWantsSweep(this.aiShot, mine, this.sweeper.active);
        if (wants && canSweep(CFG.TEAM_AI, mine) && this.rng() < this.diff.sweepIQ) {
          this.sweeper.start(CFG.TEAM_AI, mine);
        }
      }
    }

    const events = stepWorld(this.stones, dt * CFG.TIME_SCALE, (s) => this.sweeper ? this.sweeper.effect(s) : null);
    for (const ev of events) {
      if (ev.type === 'clack') {
        ev.a.lastHitBy = ev.b.team;
        ev.b.lastHitBy = ev.a.team;
        this.on('clack', ev);
      } else if (ev.type === 'out') {
        this.on('out', ev);
      }
    }

    // All at rest (or out) -> brief pause, then the next throw.
    const anyMoving = this.stones.some(s => s.moving && s.inPlay);
    if (!anyMoving) {
      this.phase = 'settle';
      this.settleDelay = 0.9;
    }
  }

  // Stones have settled: hand the next throw to the other team, or score the
  // end once all sixteen have been delivered.
  nextTurnOrEnd() {
    if (this.stonesLeft.red + this.stonesLeft.yellow === 0) {
      this.settleEnd();
      return;
    }
    const other = this.turnTeam === 'red' ? 'yellow' : 'red';
    if (this.stonesLeft[other] > 0) this.turnTeam = other;
    this.beginTurn();
  }

  settleEnd() {
    if (this.sweeper) this.sweeper.stop();
    const hogged = settleHogRule(this.stones);
    for (const s of hogged) this.on('hogged', { stone: s, team: s.team });

    // Takeout bookkeeping: stones knocked out of play credit the hitter's team.
    for (const s of this.stones) {
      if (!s.inPlay && s.lastHitBy && s.lastHitBy !== s.team) {
        this.stats[s.lastHitBy].takeouts++;
        s.lastHitBy = null;
      }
    }
    // Draw bookkeeping: delivered stones that stayed in the house.
    for (const s of this.stones) {
      if (s.wasDelivered && inHouse(s)) this.stats[s.team].drawsInHouse++;
    }
    if (this.sweeper) {
      this.stats.red.sweepSeconds += this.sweeper.seconds.red;
      this.stats.yellow.sweepSeconds += this.sweeper.seconds.yellow;
      this.sweeper.seconds = { red: 0, yellow: 0 };
    }

    const result = scoreEnd(this.stones);
    const entry = { red: 0, yellow: 0, blank: result.blank };
    if (result.winner) entry[result.winner] = result.points;
    this.scores.push(entry);
    this.phase = 'end-scored';
    this.hammer = nextHammer(result, this.hammer);

    const lastEnd = this.currentEnd >= this.ends;
    const tied = this.total('red') === this.total('yellow');
    // Extra ends continue until decided, capped to keep any runaway match finite.
    if (lastEnd && tied && CFG.EXTRA_END_IF_TIED && this.scores.length < this.ends + 6) {
      this.extraEnd = true;
      this.currentEnd++;
      this.on('scored', {
        end: this.currentEnd - 1, result, scores: [...this.scores],
        next: 'extra', hammer: this.hammer
      });
    } else if (lastEnd) {
      this.finish(result);
    } else {
      this.currentEnd++;
      this.on('scored', {
        end: this.currentEnd - 1, result, scores: [...this.scores],
        next: 'end', hammer: this.hammer
      });
    }
  }

  advance() {
    // Called after the end-scored banner is dismissed.
    if (this.phase === 'over') return;
    if (this.currentEnd > this.ends && !this.extraEnd) { this.finish(null); return; }
    this.beginEnd();
  }

  finish(result) {
    const red = this.total('red'), yellow = this.total('yellow');
    this.winner = red === yellow ? null : (red > yellow ? 'red' : 'yellow');
    this.phase = 'over';
    this.on('over', {
      winner: this.winner, red, yellow, scores: [...this.scores], stats: this.stats
    });
  }

  // Extra end: after the ENDS regulation ends the score can tie. It plays as a
  // full extra end with hammer given to the team that did NOT score last.
  ensureExtraDecided() {
    if (this.extraEnd && this.scores.length > this.ends) {
      const last = this.scores[this.scores.length - 1];
      const red = this.total('red'), yellow = this.total('yellow');
      if (red === yellow) {
        // Still tied: another extra end.
        this.currentEnd++;
        this.on('scored', {
          end: this.currentEnd - 1, result: last, scores: [...this.scores],
          next: 'extra', hammer: this.hammer
        });
        return;
      }
    }
  }

  houseSummary() {
    const list = this.stones.filter(s => inHouse(s));
    list.sort((a, b) => Math.hypot(a.x, a.y - CFG.Y_TEE) - Math.hypot(b.x, b.y - CFG.Y_TEE));
    return list;
  }
}
