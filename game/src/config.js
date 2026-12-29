// config.js — every number the game runs on: sheet geometry, physics constants,
// team colours, difficulty presets and match rules. One job: hold the constants.

export const CFG = {
  // ---- Sheet geometry, in metres. y runs from the far back line (0) down to the
  // hack (Y_HACK). x is across the sheet, 0 on the centre line.
  SHEET_HALF_W: 2.375,   // 4.75 m sheet, minus the side lines' bite.
  STONE_R: 0.145,        // granite stone radius.
  Y_BACK: 0.0,           // far back line: a stone past it is out.
  Y_TEE: 1.83,           // far tee line — the button sits at (0, Y_TEE).
  Y_HOG_FAR: 8.23,       // a delivered stone must fully pass this to stay in play.
  Y_HOG_NEAR: 17.38,     // near hog line (release line, kept for the display).
  Y_TEE_NEAR: 23.78,     // near tee line.
  Y_HACK: 26.6,          // where the delivered stone starts.
  RING_12: 1.83,         // 12-foot ring radius.
  RING_8: 1.22,          // 8-foot ring radius.
  RING_4: 0.61,          // 4-foot ring radius.
  BUTTON_R: 0.15,        // the button.

  // ---- Physics. Top-down metres; the game clock runs faster than real time
  // (TIME_SCALE) so a draw takes ~8 s of play instead of a TV-accurate 23 s.
  TIME_SCALE: 2.6,
  SUB_DT: 1 / 480,       // physics sub-step (seconds of simulated time).
  FRICTION: 0.118,       // base deceleration, m/s^2 — draw weight stops on the button.
  V_STOP: 0.07,          // below this speed a stone is at rest.
  CURL_K: 0.0285,        // lateral curl acceleration at full spin, m/s^2.
  CURL_FALLOFF: 0.65,    // curl fades as the stone slows (exponent factor).
  SPIN_DECAY: 0.012,     // rotation bleeds off slowly.
  RESTITUTION: 0.965,    // stone-on-stone bounce.
  TANGENT_FRICTION: 0.035, // tangential drag transfers a little spin on contact.
  MASS: 19.96,           // a stone's mass, kg (equal for both teams).

  // ---- Sweeping. Polishing the path lowers friction and straightens the curl.
  SWEEP_FRICTION_MULT: 0.62,
  SWEEP_CURL_MULT: 0.38,
  SWEEP_HEAT_RATE: 0.55,     // heat gained per second of sweeping.
  SWEEP_COOL_RATE: 0.35,     // heat lost per second of resting.
  SWEEP_HOT: 0.85,           // heat past which sweeping loses bite.
  SWEEP_HOT_MULT: 0.45,      // effectiveness multiplier when overheated.
  SWEEP_TEE_RULE: true,      // you may sweep an opponent stone only behind the far tee line.

  // ---- Delivery. Drag length maps to launch speed; WEIGHTS labels the shot.
  V_MIN: 1.55,              // lightest useful guard.
  V_MAX: 4.35,              // peel weight.
  DRAG_MIN: 28,             // px of drag that already counts.
  DRAG_MAX: 215,            // px of drag that reaches V_MAX.
  WEIGHTS: [
    { label: 'GUARD', v: 2.02 },
    { label: 'DRAW',  v: 2.45 },
    { label: 'HIT',   v: 3.30 },
    { label: 'PEEL',  v: 4.05 }
  ],

  // ---- Teams. 'red' is the player, 'yellow' the machine.
  TEAM_YOU: 'red',
  TEAM_AI: 'yellow',
  TEAM_NAMES: { red: 'FROSTLINE CLUB', yellow: 'GLACIER BAY AI' },

  // ---- Match rules.
  ENDS: 8,
  STONES_PER_TEAM: 8,       // stones each team delivers per end.
  EXTRA_END_IF_TIED: true,  // one sudden-death extra end.

  // ---- Difficulty presets for the machine.
  DIFFICULTIES: {
    club: {
      key: 'club', label: 'CLUB NIGHT', blurb: 'Learning the slide. Aim wanders, weight drifts.',
      aimSigma: 0.145, weightSigma: 0.185, sweepIQ: 0.25, tactics: 0.30, thinkMin: 0.4, thinkMax: 0.9
    },
    regional: {
      key: 'regional', label: 'REGIONAL TOUR', blurb: 'Solid calls. Draw weight is honest, hits land.',
      aimSigma: 0.070, weightSigma: 0.085, sweepIQ: 0.70, tactics: 0.75, thinkMin: 0.7, thinkMax: 1.4
    },
    olympic: {
      key: 'olympic', label: 'OLYMPIC PODIUM', blurb: 'Reads the house, throws to the millimetre, sweeps like a machine.',
      aimSigma: 0.028, weightSigma: 0.030, sweepIQ: 0.96, tactics: 1.0, thinkMin: 1.0, thinkMax: 1.8
    }
  },

  // ---- View (the renderer reads these; metres -> pixels).
  VIEW: {
    W: 920, H: 800,
    NEAR_PXM: 168,   // horizontal px per metre at the hack.
    FAR_PXM: 66,     // horizontal px per metre at the far back line.
    TOP_Y: 40,       // screen y of the far back line.
    BOT_Y: 788,      // screen y of Y_HACK+1.
    STONE_BOOST: 1.12 // stones drawn a touch large to read at distance.
  },

  // ---- Colours.
  COL: {
    iceTop: '#e8f1f7', iceBot: '#c9d9e4',
    line: '#33566f', ring12: '#4a7dbb', ring8: '#ffffff', ring4: '#cf4646',
    red: '#d94b42', redDark: '#8f241f', redBolt: '#5d1512',
    yellow: '#efc53e', yellowDark: '#a97f10', yellowBolt: '#6b4e06',
    handle: '#1c262e'
  }
};

export const TEAM_IDS = ['red', 'yellow'];
