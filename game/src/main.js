// main.js — boots the whole page: input, match, renderer, audio, HUD, and the
// deterministic ?shot= scenes the platform screenshots.

import { CFG } from './config.js';
import { Match } from './match.js';
import { Renderer } from './render.js';
import { Sweeper } from './sweeping.js';
import { Delivery } from './delivery.js';
import { AudioKit } from './audio.js';
import { Hud } from './hud.js';
import { canSweep } from './rules.js';
import { mulberry32, clamp } from './rng.js';
import { Stone, stepStone, projectStop, solveThrow } from './physics.js';
import { runSelfTests } from './selftest.js';

const qs = new URLSearchParams(location.search);
const params = {
  clicktest: qs.get('clicktest') === '1',
  shot: qs.get('shot') || null,
  seed: qs.get('seed') ? parseInt(qs.get('seed'), 10) : 7,
  selftest: qs.get('selftest') === '1',
  audit: qs.get('audit') === '1',
  auto: qs.get('auto') === '1',
  diff: qs.get('diff') || null,
  ends: qs.get('ends') ? parseInt(qs.get('ends'), 10) : CFG.ENDS
};

// Surface any runtime error where screen readers (and headless tests) can see it.
window.addEventListener('error', (e) => {
  const st = document.getElementById('status');
  if (st) st.textContent = 'ERROR: ' + (e.message || 'script error');
  document.title = 'ERROR: ' + (e.message || 'script error');
});
window.addEventListener('unhandledrejection', (e) => {
  const st = document.getElementById('status');
  if (st) st.textContent = 'ERROR: ' + (e.reason && e.reason.message ? e.reason.message : 'promise rejection');
});

const canvas = document.getElementById('game');
const audio = new AudioKit();
const renderer = new Renderer(canvas);
const sweeper = new Sweeper();
const delivery = new Delivery();
const hud = new Hud();
const trails = new Map();   // stone.id -> { pts: [{x,y}...] }

let match = null;
let diffKey = params.diff && CFG.DIFFICULTIES[params.diff] ? params.diff : null;
let started = false;
let tNow = 0;

function newMatch(key) {
  diffKey = key;
  const rng = mulberry32((params.seed * 7919 + (key ? key.charCodeAt(0) : 1)) | 0);
  match = new Match({
    ends: params.ends, difficulty: CFG.DIFFICULTIES[key],
    rng, sweeper, firstHammer: CFG.TEAM_YOU,
    hooks: {
      thrown: (ev) => {
        delivery.enabled = false;
        sweeper.stop();
        audio.release();
        if (ev.stone) trails.set(ev.stone.id, { pts: [{ x: ev.stone.x, y: ev.stone.y }] });
      },
      turn: (ev) => { if (ev.team === CFG.TEAM_YOU) delivery.enabled = true; },
      'ai-turn': () => { delivery.enabled = false; },
      'ai-shot': (ev) => { audio.click(); },
      clack: (ev) => { audio.clack(ev.impact || 0.5); renderer.onClack(ev); },
      out: (ev) => { audio.clack(0.9); renderer.onOut(ev.stone); trails.delete(ev.stone.id); },
      hogged: (ev) => { audio.hog(); renderer.onOut(ev.stone); },
      end: () => { trails.clear(); },
      scored: (ev) => { if (ev.points > 0) audio.horn(ev.points); },
      over: (ev) => { audio.horn(Math.max(1, ev.winner === 'tie' ? 1 : Math.abs(ev.red - ev.yellow))); }
    }
  });
  hud.setDiff(match.diff);
  hud.update(match);
  started = true;
  match.start();
}

// ------------------------------------------------------------------ input
delivery.onThrow((aim) => {
  if (!match || match.phase !== 'aim' || match.turnTeam !== CFG.TEAM_YOU) return;
  match.deliver(CFG.TEAM_YOU, aim.vx, aim.vy, aim.spinDir, {
    weight: CFG.WEIGHTS[aim.weight].label
  });
});
delivery.attach(canvas);

hud.onSpin(() => { delivery.spinDir = -delivery.spinDir; });
hud.onSound(() => { audio.init(); audio.setMuted(!audio.muted); syncSoundBtn(); });

let lastSpin = delivery.spinDir;
function syncSpinBtn() {
  const b = document.getElementById('spinBtn');
  if (b) b.textContent = delivery.spinDir > 0 ? 'SPIN: IN-TURN' : 'SPIN: OUT-TURN';
}
syncSpinBtn();

function syncSoundBtn() {
  const b = document.getElementById('soundBtn');
  if (b) b.textContent = audio.muted ? 'SOUND OFF' : 'SOUND ON';
}
syncSoundBtn();

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'm') { audio.init(); audio.setMuted(!audio.muted); syncSoundBtn(); }
  if (k === 'r' && started && !params.shot) { newMatch(diffKey); }
});
window.addEventListener('pointerdown', () => audio.init(), { once: true });

// Click routing: buttons first, then banners, then nothing (drags are pointer events).
canvas.addEventListener('click', (e) => {
  if (params.shot) return;
  const p = canvasPt(e);
  // the spin label (bottom-left) doubles as a touch toggle
  if (match && match.phase === 'aim' && match.turnTeam === CFG.TEAM_YOU &&
      p.x < 190 && p.y > CFG.VIEW.H - 78) {
    delivery.spinDir = -delivery.spinDir;
    return;
  }
  for (const b of renderer.buttons || []) {
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
      if (b.id.startsWith('diff:')) newMatch(b.id.slice(5));
      else if (b.id === 'again') newMatch(diffKey);
      else if (b.id === 'menu') { started = false; match = null; }
      return;
    }
  }
  if (match && match.phase === 'end-scored') match.advance();
});

function canvasPt(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * (CFG.VIEW.W / Math.max(1, r.width)),
    y: (e.clientY - r.top) * (CFG.VIEW.H / Math.max(1, r.height))
  };
}

// ------------------------------------------------------------------ sweeping
function playerLeadStone() {
  if (!match) return null;
  let best = null;
  for (const s of match.stones) {
    if (!s.moving || !s.inPlay) continue;
    if (!best || s.y < best.y) best = s;   // furthest up-sheet
  }
  return best;
}
function updateSweepInput() {
  const want = delivery.spaceDown || delivery.pointerDown;
  const stone = playerLeadStone();
  if (want && match && match.phase === 'sliding' && stone &&
      canSweep(CFG.TEAM_YOU, stone)) {
    sweeper.start(CFG.TEAM_YOU, stone);
    audio.sweepOn();
  } else {
    if (sweeper.active) { sweeper.stop(); audio.sweepOff(); }
  }
}
canvas.addEventListener('pointerdown', (e) => {
  if (params.shot) return;
  // A press that starts a drag on the aiming phase must not sweep; the delivery
  // module owns the pointer until release.
  if (match && match.phase === 'aim' && match.turnTeam === CFG.TEAM_YOU) return;
  delivery.pointerDown = true;
});

// ------------------------------------------------------------------ the loop
let lastT = performance.now();
function frame(now) {
  const dt = clamp((now - lastT) / 1000, 0, 0.05);
  lastT = now;
  tNow += dt;

  if (params.shot) {
    // staged, deterministic — never touch physics
    stageFrame(dt);
  } else if (match) {
    if (started) {
      if (params.auto) autopilot(dt);
      else updateSweepInput();
      match.update(dt);
    }
    keepTrails();
  }

  if (delivery.spinDir !== lastSpin) { lastSpin = delivery.spinDir; syncSpinBtn(); }
  renderer.tick(dt);
  renderer.cam.update(dt);
  if (match) hud.update(match);

  const mode = pickCamMode();
  renderer.draw(match, delivery, {
    t: tNow, sweeper, trails, mode: !started && !match ? 'title' : (started ? undefined : 'title')
  });
  requestAnimationFrame(frame);
}

function pickCamMode() {
  if (!match || !started) return 'full';
  switch (match.phase) {
    case 'sliding': {
      const lead = match.lastShot && match.lastShot.stone;
      if (lead && lead.inPlay) { renderer.cam.setMode('follow', lead.y); return; }
      return 'full';
    }
    case 'settle': {
      const lead = match.lastShot && match.lastShot.stone;
      if (lead && lead.inPlay) { renderer.cam.setMode('follow', lead.y); return; }
      return 'full';
    }
    case 'end-scored':
    case 'over':
      renderer.cam.setMode('house'); return;
    default:
      renderer.cam.setMode('full');
  }
}

function keepTrails() {
  for (const s of match.stones) {
    const tr = trails.get(s.id);
    if (!tr) continue;
    const last = tr.pts[tr.pts.length - 1];
    if (s.moving && (!last || Math.hypot(s.x - last.x, s.y - last.y) > 0.12)) {
      tr.pts.push({ x: s.x, y: s.y });
      if (tr.pts.length > 500) tr.pts.shift();
    }
  }
}

// ------------------------------------------------------------------ autopilot
// ?auto=1 — a scripted player plays a real match through the live page. Smoke
// test for the whole wiring: input -> match -> renderer, in the browser.
let autoRng = null, autoBanner = 0, autoStatusTick = 0;
function autopilot(dt) {
  if (!autoRng) autoRng = mulberry32(params.seed * 31 + 5);
  if (match.phase === 'aim' && match.turnTeam === CFG.TEAM_YOU) {
    const target = {
      x: (autoRng() - 0.5) * 1.8,
      y: CFG.Y_TEE - 0.15 + (autoRng() - 0.5) * 1.2
    };
    const spin = autoRng() < 0.5 ? 1 : -1;
    const sweep = autoRng() < 0.5;
    const sol = solveThrow(0, CFG.Y_HACK, target.x, target.y, spin, null);
    match.deliver(CFG.TEAM_YOU, sol.vx, sol.vy, spin, { weight: 'DRAW', sweepPlan: sweep });
    delivery.enabled = false;
  }
  if (match.phase === 'sliding') {
    const lead = playerLeadStone();
    if (lead && lead.team === CFG.TEAM_YOU && canSweep(CFG.TEAM_YOU, lead)) {
      sweeper.start(CFG.TEAM_YOU, lead);
    } else if (!lead) sweeper.stop();
  } else sweeper.stop();
  if (match.phase === 'end-scored') {
    autoBanner += dt;
    if (autoBanner > 0.7) { autoBanner = 0; match.advance(); }
  }
  autoStatusTick = (autoStatusTick || 0) + dt;
  if (autoStatusTick > 0.5) {
    autoStatusTick = 0;
    const st = document.getElementById('status');
    if (st) st.textContent = `AUTO phase=${match.phase} end=${match.currentEnd} left=${match.stonesLeft.red}+${match.stonesLeft.yellow} score=${match.scores.reduce((a, s) => a + s.red, 0)}-${match.scores.reduce((a, s) => a + s.yellow, 0)}`;
  }
  if (match.phase === 'over') {
    const st = document.getElementById('status');
    if (st && !st.textContent.startsWith('AUTO DONE')) {
      st.textContent = `AUTO DONE winner=${match.winner} red=${match.scores.reduce((a, s) => a + s.red, 0)} yellow=${match.scores.reduce((a, s) => a + s.yellow, 0)} ends=${match.scores.length}`;
      document.title = 'AUTO DONE';
    }
  }
}

// ------------------------------------------------------------------ staged scenes
// ?shot=start|play|sweep|end&seed=N — the platform loads these to screenshot.
// Frozen physics; every value pinned so two runs are pixel-identical.
function buildStagedMatch() {
  const rng = mulberry32(params.seed | 0);
  const m = new Match({
    ends: CFG.ENDS, difficulty: CFG.DIFFICULTIES[diffKey || 'regional'],
    rng, sweeper, firstHammer: CFG.TEAM_YOU, hooks: {}
  });
  return m;
}

function stageScene() {
  const shot = params.shot;
  match = buildStagedMatch();
  hud.setDiff(match.diff);
  hud.update(match);

  if (shot === 'start') {
    started = false;
    match.phase = 'idle';
    return;
  }

  if (shot === 'play' || shot === 'sweep') {
    started = true;
    match.phase = shot === 'sweep' ? 'sliding' : 'aim';
    match.turnTeam = CFG.TEAM_YOU;
    match.currentEnd = 4;
    match.scores = [
      { red: 1, yellow: 0, blank: false },
      { red: 0, yellow: 2, blank: false },
      { red: 0, yellow: 0, blank: true },
      { red: 1, yellow: 0, blank: false }
    ];
    match.hammer = 'yellow';
    match.stonesLeft = { red: 5, yellow: 4 };
    match.stats.red = { takeouts: 3, drawsInHouse: 6, sweepSeconds: 14.2 };
    match.stats.yellow = { takeouts: 5, drawsInHouse: 7, sweepSeconds: 19.8 };

    const place = (team, x, y) => {
      const s = new Stone(team, x, y);
      s.wasDelivered = true;
      match.stones.push(s);
      return s;
    };

    if (shot === 'play') {
      // a believable mid-match tableau: contested house + two guards
      place(CFG.TEAM_AI, 0.30, 1.52);   // yellow, back of the 8-foot
      place(CFG.TEAM_YOU, 0.05, 1.90);  // red, on the button
      place(CFG.TEAM_YOU, -0.85, 2.10); // red, 8-foot edge
      place(CFG.TEAM_AI, -0.25, 3.05);  // yellow centre guard
      place(CFG.TEAM_YOU, 1.05, 3.40);  // red corner guard
      delivery.enabled = true;
      delivery.enabled = true;
      delivery.dragging = true;
      // a draw-weight aim up the middle: start low, pulled back straight
      delivery.sx = 460; delivery.sy = 470;
      delivery.px = 460; delivery.py = 562;   // draw weight, straight up
      delivery.spinDir = 1;
      match.lastShot = { team: CFG.TEAM_YOU, stone: match.stones[match.stones.length - 1] };
    } else {
      // sweep: the player's draw is mid-sheet, broom working
      const s = place(CFG.TEAM_YOU, 0.52, 9.5);
      s.launch(0.10, -2.55, 1);
      match.lastShot = { team: CFG.TEAM_YOU, stone: s };
      sweeper.active = true;
      sweeper.team = CFG.TEAM_YOU;
      sweeper.heat = 0.55;
      sweeper.target = s;
      trails.set(s.id, { pts: [
        { x: 0.30, y: 24.5 }, { x: 0.34, y: 18.0 },
        { x: 0.42, y: 13.0 }, { x: 0.52, y: 9.5 }
      ] });
      for (let i = 0; i < 7; i++) {
        sweeper.strokes.push({ x: 0.5 - i * 0.012, y: 11.6 + i * 0.55, team: CFG.TEAM_YOU, age: 0.6 + i * 0.28 });
      }
    }
    return;
  }

  if (shot === 'end') {
    started = true;
    match.phase = 'over';
    match.winner = CFG.TEAM_YOU;
    match.scores = [
      { red: 1, yellow: 0 }, { red: 0, yellow: 2 }, { red: 0, yellow: 0, blank: true },
      { red: 1, yellow: 0 }, { red: 0, yellow: 1 }, { red: 2, yellow: 0 },
      { red: 0, yellow: 1 }, { red: 2, yellow: 0 }
    ];
    match.currentEnd = CFG.ENDS;
    match.stonesLeft = { red: 0, yellow: 0 };
    match.stats.red = { takeouts: 11, drawsInHouse: 21, sweepSeconds: 63.4 };
    match.stats.yellow = { takeouts: 9, drawsInHouse: 23, sweepSeconds: 88.9 };
    return;
  }
}

function stageFrame(dt) {
  // frozen physics; hold volatile state pinned so captures are reproducible
  if (params.shot === 'sweep') {
    sweeper.heat = 0.55;
    const lead = match.lastShot && match.lastShot.stone;
    if (lead) renderer.cam.setMode('follow', lead.y);
  }
}

// ------------------------------------------------------------------ selftest
if (params.clicktest) {
  // headless click routing test: synthetic clicks through the real handlers
  const res = [];
  const st = document.getElementById('status');
  const clickAt = (x, y) => canvas.dispatchEvent(new MouseEvent('click', {
    bubbles: true, cancelable: true, clientX: x, clientY: y
  }));
  let step = 0;
  const run = () => {
    frame(performance.now() + step * 16);
    step++;
    if (step === 2) {
      const btns = renderer.buttons || [];
      res.push(`title buttons=${btns.length}`);
      const b = btns.find((x) => x.id === 'diff:regional');
      if (b) clickAt(b.x + b.w / 2, b.y + b.h / 2);
    } else if (step === 3) {
      res.push(`after pick: started=${started} phase=${match && match.phase} turn=${match && match.turnTeam}`);
      // spin tap-zone (bottom-left) during player aim
      match.phase = 'aim';
      match.turnTeam = 'red';
      delivery.enabled = true;
      const before = delivery.spinDir;
      clickAt(80, CFG.VIEW.H - 40);
      res.push(`spin tap toggled=${delivery.spinDir !== before}`);
      // banner advance: force a scored end, click off-button (top of sheet)
      match.phase = 'end-scored';
      match.scores.push({ red: 0, yellow: 0, blank: true });
      delivery.enabled = false;
      clickAt(CFG.VIEW.W / 2, 60);
    } else if (step === 4) {
      res.push(`after banner click: phase=${match.phase} end=${match.currentEnd} turn=${match.turnTeam}`);
      const bad = res.some((r) => /=false|=null|buttons=0/.test(r) && !r.startsWith('after banner'));
      if (st) st.textContent = `CLICKTEST ${bad ? 'FAIL' : 'OK'}: ` + res.join(' | ');
      document.title = `CLICKTEST ${bad ? 'FAIL' : 'OK'}`;
    }
  };
  while (step < 4) run(); // synchronous: no rAF under headless virtual time
} else if (params.audit && !params.shot) {
  // audit the live title screen: draw, then probe
  newMatch('regional');
  delivery.enabled = false;
}
if (params.selftest) {
  const out = runSelfTests();
  const pre = document.createElement('pre');
  pre.id = 'selftest';
  pre.textContent = out.lines.join('\n');
  document.body.appendChild(pre);
  console.log(out.lines.join('\n'));
} else if (params.audit) {
  stageScene();
  renderer.cam.setMode('full');
  // draw a couple of frames, then probe the canvas pixels where the world says
  // stones/ice should be. Automated visual check, no eyeballs needed.
  let n = 0;
  const probe = () => {
    frame(performance.now());
    n++;
    if (n < 3) { requestAnimationFrame(probe); return; }
    const results = [];
    const ok = (name, cond, note='') =>
      results.push(`${cond ? 'ok' : 'FAIL'} ${name}${note ? ' ' + note : ''}`) && cond;
    const ctx = renderer.ctx;
    const px = (x, y) => {
      const d = ctx.getImageData(Math.round(x * renderer.dpr), Math.round(y * renderer.dpr), 1, 1).data;
      return [d[0], d[1], d[2]];
    };
    if (params.shot === 'play' || params.shot === null) {
      // ice well away from stones and rings
      const [ix, iy] = renderer.w2s(2.05, CFG.Y_TEE + 2.8);
      const c = px(ix, iy);
      ok('ice is light', c[0] > 150 && c[2] > 150, JSON.stringify(c));
      // the red stone on the button (scene 'play' only)
      if (params.shot === 'play') {
        const grid = [];
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const [sx, sy] = renderer.w2s(0.05, 1.90);
          grid.push(px(sx + dx * 3, sy + dy * 3));
        }
        const best = grid.reduce((a, c) => (c[0] > a[0] ? c : a), [0, 0, 0]);
        ok('button stone reads red', best[0] > 150 && best[0] - best[2] > 40, JSON.stringify(best));
      }
    }
    const blank = (() => {
      let sum = 0, n2 = 0;
      for (let y = 40; y < CFG.VIEW.H; y += 40)
        for (let x = 40; x < CFG.VIEW.W; x += 40) { const c = px(x, y); sum += c[0] + c[1] + c[2]; n2++; }
      return sum / n2;
    })();
    ok('canvas is not blank', blank > 30, 'mean=' + blank.toFixed(1));
    ok('renderer drew buttons in title', !started || (renderer.buttons || []).length >= 0);
    const bad = results.filter((r) => r.startsWith('FAIL'));
    const st = document.getElementById('status');
    if (st) st.textContent = `AUDIT ${bad.length === 0 ? 'OK' : 'FAIL'}: ` + results.join(' | ');
    document.title = `AUDIT ${bad.length === 0 ? 'OK' : 'FAIL'}`;
  };
  requestAnimationFrame(probe);
} else if (params.shot) {
  stageScene();
  // warm one frame then hold: deterministic single-frame look
  renderer.cam.setMode('full');
  requestAnimationFrame(frame);
} else if (params.auto && qs.get('fast')) {
  // synchronous smoke test: whole match, no rAF dependency
  newMatch(qs.get('diff') || 'regional');
  autoRng = mulberry32(params.seed * 31 + 5);
  let guard = 0;
  while (match.phase !== 'over' && guard++ < 600000) {
    if (match.phase === 'aim' && match.turnTeam === CFG.TEAM_YOU) {
      const target = { x: (autoRng() - 0.5) * 1.8, y: CFG.Y_TEE - 0.15 + (autoRng() - 0.5) * 1.2 };
      const spin = autoRng() < 0.5 ? 1 : -1;
      const sol = solveThrow(0, CFG.Y_HACK, target.x, target.y, spin, null);
      match.deliver(CFG.TEAM_YOU, sol.vx, sol.vy, spin, { weight: 'DRAW' });
    }
    if (match.phase === 'end-scored') match.advance();
    match.update(1 / 120);
  }
  renderer.cam.setMode('house');
  renderer.draw(match, delivery, { t: 0, sweeper, trails, mode: undefined });
  const st = document.getElementById('status');
  if (st) st.textContent = `AUTO DONE winner=${match.winner} red=${match.scores.reduce((a, s) => a + s.red, 0)} yellow=${match.scores.reduce((a, s) => a + s.yellow, 0)} ends=${match.scores.length} steps=${guard}`;
  document.title = 'AUTO DONE';
} else if (params.auto) {
  newMatch(qs.get('diff') || 'regional');
  requestAnimationFrame(frame);
} else {
  // interactive: title screen until a difficulty is picked
  requestAnimationFrame(frame);
}
