// ai.js — the machine skip. Reads the house, picks a shot for its difficulty,
// adds a human wobble, and plans its sweeping. One job: choose the throw.

import { CFG } from './config.js';
import { distToButton, inHouse, isGuard, weightLabel } from './rules.js';
import { solveThrow } from './physics.js';
import { gauss, clamp } from './rng.js';

const BUTTON = { x: 0, y: CFG.Y_TEE };

// Snapshot of what the machine sees.
function readHouse(stones) {
  const view = { red: [], yellow: [], guards: [] };
  for (const s of stones) {
    if (!s.inPlay) continue;
    if (inHouse(s)) view[s.team].push({ stone: s, d: distToButton(s) });
    else if (isGuard(s)) view.guards.push({ stone: s, d: Math.abs(s.x) });
  }
  view.red.sort((a, b) => a.d - b.d);
  view.yellow.sort((a, b) => a.d - b.d);
  view.shot = best(view);
  return view;
}

function best(view) {
  const r = view.red[0] ? view.red[0].d : Infinity;
  const y = view.yellow[0] ? view.yellow[0].d : Infinity;
  if (r === Infinity && y === Infinity) return null;
  if (r === y) return null;
  return r < y ? 'red' : 'yellow';
}

// Shot catalogue the skip draws from.
// draw: stop at a point. hit: take out a stone. peel: blast a guard away.
function candidateShots(view, hammer, stonesLeft) {
  const me = CFG.TEAM_AI, foe = CFG.TEAM_YOU;
  const shots = [];
  const myBest = view[me][0] ? view[me][0].d : Infinity;
  const foeBest = view[foe][0] ? view[foe][0].d : Infinity;
  const iHaveShot = myBest < foeBest;
  const centerGuards = view.guards.filter(g => Math.abs(g.stone.x) < 0.85);
  const cornerGuards = view.guards.filter(g => Math.abs(g.stone.x) >= 0.85);

  // Draw to the button — always on the menu.
  shots.push({
    kind: 'draw', priority: 3, desc: 'DRAW TO BUTTON',
    target: { x: 0.06, y: CFG.Y_TEE - 0.05 }, sweep: true
  });

  if (foeBest < Infinity) {
    // Hit the opponent's shot stone. Prefer a slight angle to roll behind.
    const t = view[foe][0].stone;
    shots.push({
      kind: 'hit', priority: iHaveShot ? 5 : 8, desc: 'TAKEOUT',
      target: { x: t.x, y: t.y }, hit: t, sweep: false
    });
    if (view[foe].length >= 2) {
      const t2 = view[foe][1].stone;
      shots.push({
        kind: 'hit', priority: 4, desc: 'DOUBLE TAKEOUT',
        target: { x: (t.x + t2.x) / 2, y: (t.y + t2.y) / 2 }, hit: t, sweep: false
      });
    }
  }

  if (iHaveShot && stonesLeft[me] > 2) {
    // Protect the shot stone: center guard on the sheet's own side.
    shots.push({
      kind: 'guard', priority: 7, desc: 'CENTER GUARD',
      target: { x: -0.28, y: CFG.Y_TEE + CFG.RING_12 + 1.55 }, sweep: false
    });
  }
  if (iHaveShot && cornerGuards.length < 2 && stonesLeft[me] > 3) {
    shots.push({
      kind: 'guard', priority: 3.5, desc: 'CORNER GUARD',
      target: { x: 1.05, y: CFG.Y_TEE + CFG.RING_12 + 1.35 }, sweep: false
    });
  }

  // Come around a center guard when the button path is plugged.
  if (centerGuards.length > 0 && stonesLeft[me] > 1) {
    const g = centerGuards[0].stone;
    const side = g.x > 0 ? -1 : 1;
    shots.push({
      kind: 'draw', priority: iHaveShot ? 6 : 6.5, desc: 'COME-AROUND DRAW',
      target: { x: side * 0.72, y: CFG.Y_TEE + 0.38 }, sweep: true
    });
    // Peel the guard when the opponent hides behind it.
    shots.push({
      kind: 'peel', priority: !iHaveShot && centerGuards.length > 1 ? 7.5 : 3.2,
      desc: 'PEEL GUARD', target: { x: g.x, y: g.y }, hit: g, sweep: false
    });
  }

  if (hammer && stonesLeft[me] === 1 && foeBest === Infinity) {
    // Last stone, house open: park it on the button.
    shots.push({ kind: 'draw', priority: 9, desc: 'LAST-STONE DRAW', target: { x: 0, y: CFG.Y_TEE }, sweep: true });
  }
  return shots;
}

export function chooseShot(match, diff, rng) {
  const view = readHouse(match.stones);
  const shots = candidateShots(view, match.hammer === CFG.TEAM_AI, match.stonesLeft);
  // Lower tactics = the machine sometimes throws the lazy draw anyway.
  const smart = shots.map(s => ({ ...s, score: s.priority * (0.55 + diff.tactics * 0.45) + rng() * 1.6 }));
  smart.sort((a, b) => b.score - a.score);
  const shot = smart[0];

  const spinDir = (rng() < 0.52 ? 1 : -1);
  const hack = { x: match.hackX || 0, y: CFG.Y_HACK };

  // Aim error: metres of scatter at the target, by difficulty.
  const ax = gauss(rng) * diff.aimSigma;
  const ay = gauss(rng) * diff.aimSigma * 0.8;
  let tx = shot.target.x + ax;
  let ty = shot.target.y + ay;

  // Weight error: proportional for draws, absolute for hits.
  let sweepPlan = shot.sweep;
  if (shot.kind === 'draw' || shot.kind === 'guard') {
    const wobble = gauss(rng) * diff.weightSigma;
    ty += wobble * 3.0; // weight error reads as stopping distance.
    if (wobble > 0.12) sweepPlan = true;  // heavy — do not sweep.
    if (wobble < -0.10) sweepPlan = true; // light — sweep (the sweeper decides live).
  }

  tx = clamp(tx, -CFG.SHEET_HALF_W + 0.25, CFG.SHEET_HALF_W - 0.25);
  ty = clamp(ty, 0.35, CFG.Y_HOG_FAR + 3.2);

  const clean = solveThrow(hack.x, hack.y, tx, ty, spinDir, false);
  const v = Math.hypot(clean.vx, clean.vy);
  return {
    kind: shot.kind, desc: shot.desc, spinDir, target: { x: tx, y: ty },
    vx: clean.vx, vy: clean.vy, v,
    weight: weightLabel(v), sweepPlan, think: diff.thinkMin + rng() * (diff.thinkMax - diff.thinkMin)
  };
}

// Live sweeping decision while an AI stone slides: sweep when the projected
// stop is short of the target, never when heavy (weights run).
export function aiWantsSweep(shot, stone, sweep) {
  if (!shot || !shot.sweepPlan || !stone) return false;
  const v = stone.speed;
  // Distance left to travel to the target, at current speed.
  const dist = Math.hypot(shot.target.x - stone.x, shot.target.y - stone.y);
  const stopDist = (v * v) / (2 * CFG.FRICTION * (sweep ? CFG.SWEEP_FRICTION_MULT : 1));
  return stopDist < dist * 0.97;
}
