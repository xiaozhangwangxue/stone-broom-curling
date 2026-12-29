// rules.js — the sport's rules: what stays in play, who scores an end, who
// holds the hammer, how the scoreboard advances. One job: the rulebook.

import { CFG } from './config.js';

export const BUTTON = { x: 0, y: CFG.Y_TEE };

export function distToButton(s) {
  return Math.hypot(s.x - BUTTON.x, s.y - BUTTON.y);
}

export function inHouse(s) {
  return s.inPlay && distToButton(s) <= CFG.RING_12 + CFG.STONE_R * 0.35;
}

export function isGuard(s) {
  // A stone in the free guard zone: in front of the rings, past the far hog.
  return s.inPlay && s.y > CFG.Y_TEE + CFG.RING_12 && s.y < CFG.Y_HOG_FAR;
}

export function inFreeGuardZone(s) {
  return s.inPlay && s.y > CFG.Y_HOG_FAR - 0.02 && s.y < CFG.Y_TEE + CFG.RING_12;
}

// Remove stones that stopped short of the far hog line (the hog rule) and any
// stones nudged out of the sheet. Returns the removals for announcements.
export function settleHogRule(stones) {
  const removed = [];
  for (const s of stones) {
    if (!s.inPlay) continue;
    const front = s.y - CFG.STONE_R; // the stone's leading edge.
    if (front > CFG.Y_HOG_FAR) {
      s.inPlay = false;
      s.hogged = true;
      removed.push(s);
    }
  }
  return removed;
}

// Score the end. The team whose closest stone beats the other's closest scores
// one point per stone closer than the opponent's best. No stones in the house:
// a blank end, and the hammer stays.
export function scoreEnd(stones) {
  const best = { red: null, yellow: null };
  for (const s of stones) {
    if (!inHouse(s)) continue;
    const d = distToButton(s);
    if (best[s.team] === null || d < best[s.team].d) {
      best[s.team] = { stone: s, d };
    }
  }
  if (best.red === null && best.yellow === null) {
    return { winner: null, points: 0, blank: true, shot: null };
  }
  let winner = null, points = 0, shot = null;
  if (best.red !== null && (best.yellow === null || best.red.d < best.yellow.d)) {
    winner = 'red'; shot = best.red.stone;
    const limit = best.yellow ? best.yellow.d : Infinity;
    for (const s of stones) if (inHouse(s) && s.team === 'red' && distToButton(s) < limit) points++;
  } else if (best.yellow !== null) {
    winner = 'yellow'; shot = best.yellow.stone;
    const limit = best.red ? best.red.d : Infinity;
    for (const s of stones) if (inHouse(s) && s.team === 'yellow' && distToButton(s) < limit) points++;
  }
  return { winner, points, blank: false, shot };
}

// The team that scores gives up the hammer; a blank end keeps it.
export function nextHammer(scored, currentHammer) {
  if (scored.blank || scored.winner === null) return currentHammer;
  return scored.winner === 'red' ? 'yellow' : 'red';
}

// May `team` sweep `stone` right now? Own stone: any time. Opponent stone:
// only once it is past the far tee line (the tee-line rule).
export function canSweep(team, stone) {
  if (!stone || !stone.moving || !stone.inPlay) return false;
  if (stone.team === team) return true;
  return CFG.SWEEP_TEE_RULE && stone.y <= CFG.Y_TEE + CFG.STONE_R;
}

export function weightLabel(v) {
  let best = CFG.WEIGHTS[0];
  for (const w of CFG.WEIGHTS) if (Math.abs(v - w.v) < Math.abs(v - best.v)) best = w;
  return best.label;
}
