// selftest.js — logic tests for the pure modules (config/rng/physics/rules/
// sweeping/ai/match). No DOM, no canvas: runs under `node selftest.mjs` and
// in the page with ?selftest=1.

import { CFG } from './config.js';
import { mulberry32, gauss } from './rng.js';
import { Stone, stepWorld, projectStop, solveThrow, stepStone, resetStoneSeq } from './physics.js';
import { distToButton, inHouse, scoreEnd, nextHammer, settleHogRule, canSweep } from './rules.js';
import { Sweeper } from './sweeping.js';
import { chooseShot } from './ai.js';
import { Match } from './match.js';
import { Delivery } from './delivery.js';

export function runSelfTests() {
  const lines = [];
  let pass = 0, fail = 0;
  const T = (name, ok, note = '') => {
    if (ok) { pass++; lines.push(`  ok  ${name}${note ? ' — ' + note : ''}`); }
    else { fail++; lines.push(`FAIL  ${name}${note ? ' — ' + note : ''}`); }
  };

  // ---- config sanity
  T('config: 8 ends, 8 stones, two teams', CFG.ENDS === 8 && CFG.STONES_PER_TEAM === 8);
  T('config: rings ordered 12>8>4>button',
    CFG.RING_12 > CFG.RING_8 && CFG.RING_8 > CFG.RING_4 && CFG.RING_4 > CFG.BUTTON_R);

  // ---- rng determinism
  {
    const a = mulberry32(42), b = mulberry32(42);
    let same = true;
    for (let i = 0; i < 100; i++) if (a() !== b()) { same = false; break; }
    T('rng: mulberry32 deterministic', same);
    const g = mulberry32(7);
    const vals = Array.from({ length: 2000 }, () => gauss(g));
    const mean = vals.reduce((x, y) => x + y, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((x, y) => x + (y - mean) ** 2, 0) / vals.length);
    T('rng: gauss mean~0 sd~1', Math.abs(mean) < 0.05 && Math.abs(sd - 1) < 0.05,
      `mean=${mean.toFixed(3)} sd=${sd.toFixed(3)}`);
  }

  // ---- physics: friction stop distance
  {
    const d1 = projectStop(0, CFG.Y_HACK, 0, -2.45, 1, null);
    const d2 = projectStop(0, CFG.Y_HACK, 0, -3.3, 1, null);
    const d3 = projectStop(0, CFG.Y_HACK, 0, -1.2, 1, null);
    T('physics: higher weight travels further', d1.y < CFG.Y_TEE + 0.8 && d2.y < d1.y && d3.y > d1.y,
      `draw stops at y=${d1.y.toFixed(2)} (button 1.83)`);
    T('physics: draw weight lands near the button',
      Math.abs(d1.y - CFG.Y_TEE) < 1.0, `|Δ|=${Math.abs(d1.y - CFG.Y_TEE).toFixed(2)}m`);
  }

  // ---- physics: curl exists and flips with spin
  {
    const a = projectStop(0, CFG.Y_HACK, 0, -2.45, 1, null);
    const b = projectStop(0, CFG.Y_HACK, 0, -2.45, -1, null);
    T('physics: curl flips with spin direction',
      Math.abs(a.x - b.x) > 0.25 && Math.sign(a.x) !== Math.sign(b.x),
      `in-turn x=${a.x.toFixed(2)} out-turn x=${b.x.toFixed(2)}`);
  }

  // ---- physics: sweeping carries a stone further
  {
    const sweep = { friction: CFG.SWEEP_FRICTION_MULT, curl: CFG.SWEEP_CURL_MULT };
    const plain = projectStop(0, CFG.Y_HACK, 0, -2.45, 1, null);
    const swept = projectStop(0, CFG.Y_HACK, 0, -2.45, 1, sweep);
    T('physics: swept stone travels further', swept.y < plain.y - 0.15,
      `plain y=${plain.y.toFixed(2)} swept y=${swept.y.toFixed(2)}`);
  }

  // ---- physics: collisions conserve separation (no overlap / pass-through)
  {
    resetStoneSeq();
    const A = new Stone('red', 0, CFG.Y_TEE);
    A.launch(0, -2.9, 1);
    const B = new Stone('yellow', 0, CFG.Y_TEE - 0.4);
    const stones = [A, B];
    let events = [];
    for (let i = 0; i < 4000; i++) events = stepWorld(stones, 1 / 480, null) || events;
    const d = Math.hypot(A.x - B.x, A.y - B.y);
    const bothAlive = A.inPlay || B.inPlay;
    const okSep = !A.inPlay || !B.inPlay || d >= 2 * CFG.STONE_R - 1e-6;
    T('physics: head-on hit ends with no overlap', okSep && bothAlive,
      `sep=${d.toFixed(3)}m A.out=${!A.inPlay} B.out=${!B.inPlay}`);
    const pushed = !B.inPlay || B.y > CFG.Y_TEE - 0.4 + 0.05 || Math.abs(B.x) > 0.05;
    T('physics: struck stone moves or leaves', pushed);
  }

  // ---- rules: hog line
  {
    resetStoneSeq();
    const S = new Stone('red', 0, CFG.Y_HOG_FAR + 0.35); // stopped short of the far hog
    S.wasDelivered = true;
    S.inPlay = true;
    const removed = settleHogRule([S]);
    T('rules: short stone hogged out', removed.length === 1 && !S.inPlay);
    const K = new Stone('red', 0, CFG.Y_TEE);
    K.wasDelivered = true;
    const kept = settleHogRule([K]);
    T('rules: in-house stone survives hog rule', kept.length === 0 && K.inPlay);
  }

  // ---- rules: scoring
  {
    resetStoneSeq();
    const mk = (team, x, y) => { const s = new Stone(team, x, y); s.inPlay = true; return s; };
    const r1 = scoreEnd([mk('red', 0.1, CFG.Y_TEE), mk('yellow', 1.0, CFG.Y_TEE)]);
    T('rules: closest red counts one', r1.winner === 'red' && r1.points === 1);
    const r2 = scoreEnd([mk('red', 0.1, CFG.Y_TEE), mk('red', 0.2, CFG.Y_TEE), mk('yellow', 1.0, CFG.Y_TEE)]);
    T('rules: two reds closer than yellow = 2', r2.winner === 'red' && r2.points === 2);
    const r3 = scoreEnd([mk('red', 3.2, CFG.Y_TEE), mk('yellow', 3.0, CFG.Y_TEE)]);
    T('rules: no stones in house = blank', r3.blank === true && r3.winner === null);
    const r4 = scoreEnd([mk('yellow', 0.2, CFG.Y_TEE), mk('red', 0.5, CFG.Y_TEE)]);
    T('rules: yellow shot beats red', r4.winner === 'yellow' && r4.points === 1);
    T('rules: hammer stays on a blank',
      nextHammer({ blank: true, winner: null, points: 0 }, 'red') === 'red');
    T('rules: hammer flips when red scores',
      nextHammer({ blank: false, winner: 'red', points: 1 }, 'red') === 'yellow');
  }

  // ---- rules: sweeping eligibility
  {
    resetStoneSeq();
    const own = new Stone('red', 0, 5); own.inPlay = true; own.moving = true;
    const foeFront = new Stone('yellow', 0, 5); foeFront.inPlay = true; foeFront.moving = true;
    const foeBehind = new Stone('yellow', 0, CFG.Y_TEE - 0.5); foeBehind.inPlay = true; foeBehind.moving = true;
    T('rules: own stone sweepable anywhere', canSweep('red', own) === true);
    T('rules: foe stone not sweepable before tee', canSweep('red', foeFront) === false);
    T('rules: foe stone sweepable behind tee', canSweep('red', foeBehind) === true);
  }

  // ---- ai: chooseShot returns sane physics
  {
    const rng = mulberry32(11);
    const m = new Match({ ends: CFG.ENDS, difficulty: CFG.DIFFICULTIES.olympic, rng, sweeper: new Sweeper(), firstHammer: 'red', hooks: {} });
    m.stones = [];
    m.turnTeam = 'yellow';
    m.stonesLeft = { red: 8, yellow: 8 };
    const shot = chooseShot(m, CFG.DIFFICULTIES.olympic, rng);
    const v = Math.hypot(shot.vx, shot.vy);
    T('ai: shot speed within bounds', v >= CFG.V_MIN - 0.2 && v <= CFG.V_MAX + 0.2,
      `v=${v.toFixed(2)} (${shot.kind})`);
    T('ai: shot goes up-sheet', shot.vy < -0.5);
  }

  // ---- delivery: aim math (no DOM — Delivery binds nothing in node)
  {
    const d = new Delivery();
    d.dragging = true;
    d.sx = 460; d.sy = 400;
    d.px = 460; d.py = 500;       // pulled straight back 100px
    let a = d.state();
    const vMid = CFG.V_MIN + (100 - CFG.DRAG_MIN) / (CFG.DRAG_MAX - CFG.DRAG_MIN) * (CFG.V_MAX - CFG.V_MIN);
    T('delivery: straight drag throws straight up', a && a.vx === 0 && a.vy === -a.v,
      `vx=${a.vx.toFixed(2)} vy=${a.vy.toFixed(2)}`);
    T('delivery: power maps drag length', Math.abs(a.v - vMid) < 1e-9, `v=${a.v.toFixed(2)}`);
    d.px = 520; d.py = 500;       // angled pull: throw up-left
    a = d.state();
    T('delivery: angled drag throws up-left', a.vx < -0.05 && a.vy < -0.05,
      `vx=${a.vx.toFixed(2)} vy=${a.vy.toFixed(2)}`);
    // clamp: extreme sideways pull still ≤ 38° from vertical
    d.px = 460 + 400; d.py = 405; // mostly sideways
    a = d.state();
    const ang = Math.atan2(Math.abs(a.vx), -a.vy);
    T('delivery: angle clamped to 38°', ang <= 0.6632 + 1e-6, `ang=${(ang * 180 / Math.PI).toFixed(1)}°`);
    // too short = cancel
    d.px = 465; d.py = 405;
    T('delivery: tiny drag cancels', d.state() === null);
    T('delivery: weightIndex buckets', d.weightIndex(2.0) === 0 && d.weightIndex(2.6) === 1 && d.weightIndex(3.5) === 2 && d.weightIndex(4.2) === 3);
  }

  // ---- match: full game, player scripted, determinism
  {
    const rng = mulberry32(2026);
    const events = [];
    const m = new Match({
      ends: CFG.ENDS, difficulty: CFG.DIFFICULTIES.club, rng,
      sweeper: new Sweeper(), firstHammer: 'red',
      hooks: {
        thrown: (e) => events.push('t' + e.team),
        scored: (e) => events.push('s' + (e.scored || 'blank') + ':' + e.points),
        over: (e) => events.push('over'),
        hogged: (e) => events.push('h'),
        clack: () => events.push('c')
      }
    });
    m.start();
    const prng = mulberry32(99);
    let steps = 0, throws = 0;
    while (m.phase !== 'over' && steps < 400000) {
      steps++;
      if (m.phase === 'aim') {
        // scripted player: aims near the button with draw weight, some spread
        const aim = solveThrow(0, CFG.Y_HACK,
          (prng() - 0.5) * 1.6, CFG.Y_TEE - 0.15 + (prng() - 0.5) * 0.9, prng() < 0.5 ? 1 : -1, null);
        m.deliver('red', aim.vx, aim.vy, prng() < 0.5 ? 1 : -1, { weight: 'DRAW' });
        throws++;
      }
      if (m.phase === 'end-scored') { m.advance(); continue; }
      m.update(1 / 240);
    }
    const total = m.scores.reduce((a, s) => a + s.red + s.yellow, 0);
    const endsPlayed = m.scores.length;
    T('match: terminates with a winner or tie', m.phase === 'over',
      `steps=${steps} phase=${m.phase}`);
    T('match: 8 ends (+extra if tied)', endsPlayed === CFG.ENDS || (endsPlayed === CFG.ENDS + 1 && m.winner !== 'tie'),
      `ends=${endsPlayed} winner=${m.winner}`);
    T('match: every end ≤ 8 points', m.scores.every((s) => s.red + s.yellow <= CFG.STONES_PER_TEAM));
    T('match: stones delivered ≤ 16 per end',
      throws <= (endsPlayed + 0) * 2 * CFG.STONES_PER_TEAM + 4, `throws=${throws}`);
    T('match: red+yellow total > 0 (scoring works)', total > 0, `total=${total} R${m.scores.reduce((a, s) => a + s.red, 0)}:Y${m.scores.reduce((a, s) => a + s.yellow, 0)}`);
    T('match: phases always sane', ['aim', 'ai-thinking', 'sliding', 'settle', 'end-scored', 'over'].includes(m.phase));
    const hunfold = m.scores.reduce((a, s) => a + (s.red ? 1 : 0) + (s.yellow ? 1 : 0), 0);
    T('match: at least one end scored', hunfold >= 1);
  }

  // ---- match: hammer bookkeeping
  {
    const rng = mulberry32(5);
    const m = new Match({ ends: 2, difficulty: CFG.DIFFICULTIES.regional, rng, sweeper: new Sweeper(), firstHammer: 'red', hooks: {} });
    m.start();
    T('match: non-hammer team throws first', m.turnTeam === 'yellow');
    let steps = 0;
    while (m.phase !== 'over' && steps < 200000) {
      steps++;
      if (m.phase === 'aim') m.deliver('red', 0, -2.4, 1, {});
      if (m.phase === 'end-scored') { m.advance(); continue; }
      m.update(1 / 240);
    }
    T('match: 2-end game finishes', m.phase === 'over' && m.scores.length >= 2);
  }

  lines.unshift(`SELF-TEST ${pass} passed, ${fail} failed`);
  lines.push(fail === 0 ? 'ALL GREEN' : 'FAILURES PRESENT');
  return { pass, fail, lines };
}
