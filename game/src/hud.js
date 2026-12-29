// hud.js — the DOM sidebar: scoreboard, match state, controls.
// Canvas carries the sheet; this panel carries the numbers and the buttons.

import { CFG } from './config.js';

export class Hud {
  constructor() {
    this._els = {};
    this._last = '';
    const g = (id) => document.getElementById(id);
    this._els = {
      score: g('score'), diff: g('diff'), spin: g('spinBtn'), sound: g('soundBtn'),
      stats: g('stats'), end: g('endbox'), turn: g('turnbox'), panel: g('panel')
    };
    this._els.spin.addEventListener('click', () => this._onSpin?.());
    this._els.sound.addEventListener('click', () => this._onSound?.());
    this._buildScore();
  }

  onSpin(fn) { this._onSpin = fn; }
  onSound(fn) { this._onSound = fn; }

  setDiff(d) {
    this._els.diff.innerHTML = `<b>${d.label}</b><span>${d.blurb}</span>`;
  }

  _buildScore() {
    const e = this._els.score;
    e.innerHTML = '';
    const mk = (cls, html) => {
      const div = document.createElement('div');
      div.className = cls; div.innerHTML = html;
      e.appendChild(div); return div;
    };
    mk('sc-head', `<span>${CFG.TEAM_NAMES.red} · YOU</span><span>${CFG.TEAM_NAMES.yellow} · AI</span>`);
    this._rowEnds = mk('sc-ends', `<span class="re"></span><span class="ry"></span>`);
    this._rowBlank = mk('sc-blank', `<span class="re"></span><span class="ry"></span>`);
    this._rowTot = mk('sc-tot', `<span class="re">0</span><span class="ry">0</span>`);
    mk('sc-note', 'first end listed left → right · ★ = last stone (hammer)');
  }

  update(match) {
    if (!match) return;
    const sig = `${match.phase}|${match.currentEnd}|${match.scores.length}|${match.winner}|${match.turnTeam}|${match.stonesLeft.red}|${match.stonesLeft.yellow}|${match.stats.red.drawsInHouse}|${match.stats.yellow.drawsInHouse}`;
    if (sig === this._last) return;
    this._last = sig;

    // per-end cells
    const ends = match.scores;
    const maxE = Math.max(CFG.ENDS + 2, ends.length);
    let re = '', ry = '';
    for (let i = 0; i < maxE; i++) {
      const s = ends[i];
      const eN = i < CFG.ENDS ? i + 1 : 'E';
      re += `<i class="${s ? (s.red > 0 ? 'win r' : '') : (match.currentEnd === i + 1 && i < CFG.ENDS ? 'cur' : '')}">${s ? (s.red || (s.blank ? '·' : '0')) : eN}</i>`;
      ry += `<i class="${s ? (s.yellow > 0 ? 'win y' : '') : (match.currentEnd === i + 1 && i < CFG.ENDS ? 'cur' : '')}">${s ? (s.yellow || (s.blank ? '·' : '0')) : eN}</i>`;
    }
    this._rowEnds.querySelector('.re').innerHTML = re;
    this._rowEnds.querySelector('.ry').innerHTML = ry;

    // hammer + stones left + shot stone under each team
    const has = match.hammer === 'red';
    this._rowBlank.querySelector('.re').innerHTML =
      `<b>${match.scores.reduce((a, s) => a + s.red, 0)}</b><em>${has ? '★' : '&nbsp;'}</em><u>${'●'.repeat(match.stonesLeft.red)}${'○'.repeat(CFG.STONES_PER_TEAM - match.stonesLeft.red)}</u>`;
    this._rowBlank.querySelector('.ry').innerHTML =
      `<b>${match.scores.reduce((a, s) => a + s.yellow, 0)}</b><em>${has ? '&nbsp;' : '★'}</em><u>${'●'.repeat(match.stonesLeft.yellow)}${'○'.repeat(CFG.STONES_PER_TEAM - match.stonesLeft.yellow)}</u>`;

    // phase / turn line
    const t = {
      idle: 'warming up the ice…', aim: 'YOUR THROW — drag on the sheet, release to slide',
      'ai-thinking': 'the machine is reading the house…', sliding: 'stone in motion — sweep with SPACE / drag',
      settle: '…the dust settles', 'end-scored': 'end scored — click the sheet to continue',
      over: match.winner ? (match.winner === 'tie' ? 'a tie — honours shared' : `${CFG.TEAM_NAMES[match.winner]} wins`) : ''
    }[match.phase] || match.phase;
    this._els.turn.textContent = t;

    const eN = match.phase === 'over' ? 'FINAL' :
      `END ${Math.min(match.currentEnd, CFG.ENDS)}${match.currentEnd > CFG.ENDS ? ' (EXTRA)' : ''} / ${CFG.ENDS}`;
    this._els.end.textContent = eN;

    // machine stats
    const sr = match.stats.red, sy = match.stats.yellow;
    this._els.stats.innerHTML = `
      <tr><td></td><td>YOU</td><td>AI</td></tr>
      <tr><td>takeouts</td><td>${sr.takeouts}</td><td>${sy.takeouts}</td></tr>
      <tr><td>draws in house</td><td>${sr.drawsInHouse}</td><td>${sy.drawsInHouse}</td></tr>
      <tr><td>sweep time</td><td>${sr.sweepSeconds.toFixed(1)}s</td><td>${sy.sweepSeconds.toFixed(1)}s</td></tr>`;
  }
}
