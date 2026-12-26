// arena-ui.js — BotArena screens: Arena, Replay, Leaderboard, Versions.
// All screens are driven by the real engine in duel-engine.js; nothing here
// invents results. Query params: ?screen=arena|replay|leaderboard|versions
// &seed=<seed>&a=<botId>&b=<botId>&step=<0..60>

import { RULES, rulesText, runDuel, flattenDuel, runRoundRobin } from './duel-engine.js';
import { BUILTIN_BOTS, botById, taktikV1, taktikV2 } from './bots.js';
import { BOT_INTERFACE_DOC } from './bot-interface.js';
import { exportDuelLogJSON, importDuelLogJSON, downloadDuelLog } from './log-export.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);

const state = {
  screen: params.get('screen') || 'arena',
  seed: params.get('seed') || 'arena-42',
  botAId: params.get('a') || 'taktik-v2',
  botBId: params.get('b') || 'capacity-hoarder',
  duel: null,
  step: 0,          // orders revealed so far, 0..60
  playing: false,
  timer: null,
  replaySeed: params.get('seed') || 'arena-42',
  replayStep: 0,
  imported: null,
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function botOptions(selectedId) {
  return BUILTIN_BOTS.map((b) =>
    `<option value="${b.id}" ${b.id === selectedId ? 'selected' : ''}>${esc(b.name)} — ${esc(b.family)} v${b.version}</option>`).join('');
}

function currentBots() {
  return [botById(state.botAId) || BUILTIN_BOTS[0], botById(state.botBId) || BUILTIN_BOTS[1]];
}

function newDuel() {
  const [a, b] = currentBots();
  state.duel = runDuel(state.seed, a, b);
  state.step = 0;
  stopPlay();
}

function stopPlay() {
  state.playing = false;
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
}

function rulesCard() {
  const items = rulesText().map((line) =>
    `<li>${esc(line).replace('seat 0 wins ties', '<b>seat 0 wins ties</b>')}</li>`).join('');
  return `<div class="card"><h3>📜 Duel rules (exact)</h3><ul class="rules">${items}</ul></div>`;
}

// Snapshot of the duel after `step` revealed orders.
function snapshotAt(duel, step) {
  const flat = flattenDuel(duel);
  const shown = flat.slice(0, step);
  const last = shown[shown.length - 1] || null;
  let capA = RULES.startCapacity; let capB = RULES.startCapacity;
  if (last) {
    // capacityAfter is per seat; map seats back to bot A / bot B.
    const seatOfA = last.leg === 0 ? 0 : 1;
    capA = last.capacityAfter[seatOfA];
    capB = last.capacityAfter[1 - seatOfA];
    if (step === RULES.ordersPerLeg) { capA = RULES.startCapacity; capB = RULES.startCapacity; }
  }
  return {
    flat, last,
    scoreA: last ? last.runningA : 0,
    scoreB: last ? last.runningB : 0,
    capA, capB,
    leg: step <= RULES.ordersPerLeg ? 1 : 2,
    done: step >= flat.length,
  };
}

function botCard(cls, bot, score, capacity, seatLabel) {
  const pct = Math.round((capacity / RULES.startCapacity) * 100);
  return `<div class="botcard ${cls}">
    <div class="name">${esc(bot.name)}</div>
    <div class="small">${esc(seatLabel)}</div>
    <div class="blurb">${esc(bot.blurb)}</div>
    <div class="score">${score}</div>
    <div class="capbar"><div class="capfill" style="width:${pct}%"></div></div>
    <div class="captext">capacity left: <b>${capacity}</b> / ${RULES.startCapacity} units</div>
  </div>`;
}

function orderPanel(duel, snap, step) {
  if (!snap.last) {
    return `<div class="orderbox"><div class="big">Sealed bids ready</div>
      <div class="small">Press <b>Step</b> to reveal order #1 of ${RULES.ordersPerLeg * RULES.legs}, or <b>Play</b> to watch the whole duel. Bids stay hidden until both are in.</div></div>`;
  }
  const e = snap.last;
  const seatNames = e.seatNames;
  const bidBox = (seat) => {
    const bid = e.bids[seat];
    const check = e.checks[seat];
    const cls = e.winnerSeat === seat ? 'bid won' : (!check.valid && !check.pass ? 'bid invalid' : 'bid');
    const label = check.pass ? 'PASS' : `bid <b>${bid}</b>`;
    const note = check.pass ? 'passed' : check.valid
      ? (e.winnerSeat === seat ? `wins · +${e.profit} pts · −${e.order.size} capacity` : 'valid, but not lowest')
      : `invalid — ${esc(check.reason)}`;
    return `<div class="${cls}"><div class="small">Seat ${seat} · ${esc(seatNames[seat])}</div>
      <div class="sealed">${label}</div><div class="small">${note}</div></div>`;
  };
  return `<div class="orderbox">
    <div class="small">Leg ${e.leg + 1} of 2 ${e.leg === 1 ? '(seats swapped)' : ''} · order ${e.order.index + 1} of ${RULES.ordersPerLeg} · revealed ${step}/60</div>
    <div class="big">📦 size ${e.order.size} · ceiling ${e.order.ceiling} pts · cost ${e.order.cost} pts</div>
    <div class="bidrow">${bidBox(0)}${bidBox(1)}</div>
    <div class="explain">${esc(e.explanation)}</div>
  </div>`;
}

function duelMeta(duel, snap, step) {
  return `<div class="meta">
    <span>seed <b>${esc(duel.seed)}</b></span>
    <span>log hash <b>#${esc(duel.hash)}</b></span>
    <span>leg <b>${snap.leg}/2</b></span>
    <span>totals <b>${duel.totalA} – ${duel.totalB}</b></span>
    <span>${snap.done ? `<b>${esc(duel.result)}</b>` : 'in progress…'}</span>
  </div>
  <div class="progress"><div style="width:${Math.round((step / 60) * 100)}%"></div></div>`;
}

function renderArena() {
  if (!state.duel) newDuel();
  const duel = state.duel;
  const [a, b] = currentBots();
  const snap = snapshotAt(duel, state.step);
  const seatA = snap.leg === 1 ? 'seat 0 this leg (wins ties)' : 'seat 1 this leg';
  const seatB = snap.leg === 1 ? 'seat 1 this leg' : 'seat 0 this leg (wins ties)';
  app.innerHTML = `<section class="screen active"><div class="grid cols-arena">
    <div class="grid">
      <div class="card"><h2>⚔ Arena — pick the duel</h2>
        <label>Bot A</label><select id="botA">${botOptions(state.botAId)}</select>
        <label>Bot B</label><select id="botB">${botOptions(state.botBId)}</select>
        <label>Seed (same seed + bots = same duel)</label>
        <input type="text" id="seed" value="${esc(state.seed)}">
        <div class="row" style="margin-top:12px">
          <button class="btn primary" id="newDuel">New duel</button>
          <button class="btn" id="randomSeed">🎲 Random seed</button>
        </div>
        <div class="row" style="margin-top:8px">
          <button class="btn teal" id="stepBtn">Step ▸</button>
          <button class="btn" id="playBtn">${state.playing ? '⏸ Pause' : '▶ Play'}</button>
          <button class="btn" id="finishBtn">Finish ⏭</button>
        </div>
        <p class="small">Bids are sealed: both bots commit hidden whole-number bids (or pass), then both are revealed together. Lowest valid bid wins; <b>seat 0 wins ties</b>.</p>
      </div>
      ${rulesCard()}
    </div>
    <div class="card">
      <div class="vs">
        ${botCard('a', a, snap.scoreA, snap.capA, seatA)}
        <div class="versus">VS</div>
        ${botCard('b', b, snap.scoreB, snap.capB, seatB)}
      </div>
      ${orderPanel(duel, snap, state.step)}
      ${duelMeta(duel, snap, state.step)}
      ${snap.done ? `<div class="winnerbanner">🏁 ${esc(duel.result)} · ${duel.totalA} – ${duel.totalB} · seed ${esc(duel.seed)} · hash #${esc(duel.hash)}</div>` : ''}
    </div>
  </div></section>`;

  document.getElementById('botA').onchange = (e) => { state.botAId = e.target.value; newDuel(); render(); };
  document.getElementById('botB').onchange = (e) => { state.botBId = e.target.value; newDuel(); render(); };
  document.getElementById('newDuel').onclick = () => {
    state.seed = document.getElementById('seed').value.trim() || 'arena-42';
    newDuel(); render();
  };
  document.getElementById('randomSeed').onclick = () => {
    state.seed = `arena-${Math.floor(Math.random() * 100000)}`;
    newDuel(); render();
  };
  document.getElementById('stepBtn').onclick = () => { stopPlay(); state.step = Math.min(60, state.step + 1); render(); };
  document.getElementById('finishBtn').onclick = () => { stopPlay(); state.step = 60; render(); };
  document.getElementById('playBtn').onclick = () => {
    if (state.playing) { stopPlay(); render(); return; }
    if (state.step >= 60) state.step = 0;
    state.playing = true;
    state.timer = setInterval(() => {
      state.step += 1;
      if (state.step >= 60) stopPlay();
      render();
    }, 650);
    render();
  };
}

// --- Score chart on canvas: running totals across the 60 orders. ---
function drawScoreChart(canvas, duel, upto) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width = canvas.clientWidth * 2;
  const H = canvas.height = 380;
  const flat = flattenDuel(duel);
  const maxScore = Math.max(10, duel.totalA, duel.totalB) * 1.1;
  ctx.fillStyle = '#0b0f16'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#2b3648'; ctx.lineWidth = 1;
  for (let i = 1; i <= 4; i++) {
    const y = (H - 30) - ((H - 60) * i) / 4;
    ctx.beginPath(); ctx.moveTo(50, y); ctx.lineTo(W - 20, y); ctx.stroke();
    ctx.fillStyle = '#9fb0c3'; ctx.font = '28px sans-serif';
    ctx.fillText(String(Math.round((maxScore * i) / 4)), 4, y + 9);
  }
  // leg divider at order 30
  const x30 = 50 + ((W - 70) * 30) / 60;
  ctx.strokeStyle = '#ffb224'; ctx.setLineDash([6, 6]);
  ctx.beginPath(); ctx.moveTo(x30, 20); ctx.lineTo(x30, H - 30); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#ffb224'; ctx.font = '28px sans-serif';
  ctx.fillText('seats swap', x30 + 10, 44);
  const line = (key, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = 4; ctx.beginPath();
    ctx.moveTo(50, H - 30);
    flat.slice(0, upto).forEach((e, i) => {
      const x = 50 + ((W - 70) * (i + 1)) / 60;
      const y = (H - 30) - ((H - 60) * e[key]) / maxScore;
      ctx.lineTo(x, y);
    });
    ctx.stroke();
  };
  line('runningA', '#ffb224');
  line('runningB', '#2dd4bf');
  ctx.font = 'bold 32px sans-serif';
  ctx.fillStyle = '#ffb224'; ctx.fillText(`${duel.botA.name} ${duel.totalA}`, 90, 46);
  ctx.fillStyle = '#2dd4bf'; ctx.fillText(`${duel.botB.name} ${duel.totalB}`, 90, 86);
}

function devPanel(duel) {
  return `<div class="card"><h3>🛠 Developer panel — bot interface &amp; duel log JSON</h3>
    <pre class="doc">${esc(BOT_INTERFACE_DOC)}</pre>
    <div class="row">
      <button class="btn primary" id="exportBtn">⬇ Export duel log JSON</button>
      <button class="btn" id="copyBtn">Copy JSON</button>
    </div>
    <label>Import a duel log JSON (hash is re-verified)</label>
    <textarea id="importText" placeholder='{"format":"botarena-duel", "seed": "...", ...}'></textarea>
    <div class="row" style="margin-top:8px"><button class="btn teal" id="importBtn">Import &amp; replay</button></div>
    <p class="small" id="importMsg">${state.imported ? esc(state.imported) : 'Export includes seed, bots, all 60 orders, bids, capacities, totals and the log hash.'}</p>
  </div>`;
}

function wireDevPanel(duel) {
  const ex = document.getElementById('exportBtn');
  if (ex) ex.onclick = () => downloadDuelLog(duel);
  const cp = document.getElementById('copyBtn');
  if (cp) cp.onclick = async () => {
    try { await navigator.clipboard.writeText(exportDuelLogJSON(duel)); state.imported = 'Duel log JSON copied to clipboard.'; }
    catch { state.imported = 'Clipboard unavailable — use Export instead.'; }
    render();
  };
  const im = document.getElementById('importBtn');
  if (im) im.onclick = () => {
    const result = importDuelLogJSON(document.getElementById('importText').value);
    if (!result.ok) { state.imported = `Import rejected: ${result.error}`; render(); return; }
    state.duel = result.duel;
    state.seed = result.duel.seed;
    state.botAId = result.duel.botA.id; state.botBId = result.duel.botB.id;
    state.replaySeed = result.duel.seed; state.replayStep = 60; state.step = 60;
    state.imported = `Imported duel seed ${result.duel.seed}, hash #${result.duel.hash} verified.`;
    state.screen = 'replay';
    render();
  };
}

function renderReplay() {
  const [a, b] = currentBots();
  const duel = state.duel && state.duel.seed === state.replaySeed ? state.duel : runDuel(state.replaySeed, a, b);
  state.duel = duel;
  if (!state.replayStep) state.replayStep = 60;
  const snap = snapshotAt(duel, state.replayStep);
  const flat = snap.flat;
  const logRows = flat.map((e, i) => {
    const winner = e.winnerId ? esc(e.seatNames[e.winnerSeat]) : 'nobody';
    return `<div data-i="${i}" class="${i === state.replayStep - 1 ? 'cur' : ''}">
      L${e.leg + 1} #${e.order.index + 1} · size ${e.order.size} ceil ${e.order.ceiling} ·
      bids ${e.bids.map((x) => (x === null ? 'pass' : x)).join(' vs ')} → ${winner}${e.profit ? ` +${e.profit}` : ''}${e.tie ? ' (tie→seat 0)' : ''}
    </div>`;
  }).join('');
  app.innerHTML = `<section class="screen active">
    <div class="card" style="text-align:center">
      <div class="small">REPLAY — reopened from seed alone · ${esc(duel.botA.name)} vs ${esc(duel.botB.name)} · ${esc(duel.result)} ${duel.totalA}–${duel.totalB}</div>
      <div class="bigseed">seed <span class="seedval">${esc(duel.seed)}</span> · hash <span class="hash">#${esc(duel.hash)}</span></div>
      <div class="small">Same seed + same bots regenerate this exact 60-order log. If one bid changed, the hash would change.</div>
    </div>
    <div class="card" style="margin-top:14px"><h3>📈 Score chart — running totals over 60 orders (amber ${esc(duel.botA.name)}, teal ${esc(duel.botB.name)}, dashed = seats swap)</h3>
      <canvas class="chart" id="chart" style="height:150px"></canvas>
    </div>
    <div class="grid cols-replay" style="margin-top:14px">
      <div class="grid">
        <div class="card">
          <div class="row">
            <input type="text" id="replaySeed" value="${esc(state.replaySeed)}" style="flex:2">
            <button class="btn primary" id="reopenBtn" style="flex:1">Reopen from seed</button>
          </div>
          <div class="row" style="margin-top:8px">
            <button class="btn" id="rStart">⏮ Start</button>
            <button class="btn teal" id="rStep">Step ▸</button>
            <button class="btn" id="rBack">◂ Back</button>
            <button class="btn" id="rEnd">End ⏭</button>
          </div>
          ${orderPanel(duel, snap, state.replayStep)}
          ${duelMeta(duel, snap, state.replayStep)}
        </div>
      </div>
      <div class="grid">
        <div class="card"><h3>🧾 Order-by-order log (click to jump)</h3><div class="loglist">${logRows}</div></div>
        ${devPanel(duel)}
      </div>
    </div>
  </section>`;
  drawScoreChart(document.getElementById('chart'), duel, state.replayStep);
  document.getElementById('reopenBtn').onclick = () => {
    state.replaySeed = document.getElementById('replaySeed').value.trim() || 'arena-42';
    state.duel = null; state.replayStep = 60; render();
  };
  document.getElementById('rStart').onclick = () => { state.replayStep = 0; render(); };
  document.getElementById('rStep').onclick = () => { state.replayStep = Math.min(60, state.replayStep + 1); render(); };
  document.getElementById('rBack').onclick = () => { state.replayStep = Math.max(0, state.replayStep - 1); render(); };
  document.getElementById('rEnd').onclick = () => { state.replayStep = 60; render(); };
  app.querySelectorAll('.loglist div').forEach((el) => {
    el.onclick = () => { state.replayStep = Number(el.dataset.i) + 1; render(); };
  });
  wireDevPanel(duel);
}

const LEAGUE_SEEDS = ['arena-1', 'arena-2', 'arena-3', 'arena-4', 'arena-5', 'arena-6', 'arena-7', 'arena-8'];

function renderLeaderboard() {
  const { table, matrix } = runRoundRobin(BUILTIN_BOTS, LEAGUE_SEEDS);
  const rows = table.map((r, i) => `<tr class="${i === 0 ? 'top' : ''}">
    <td>${i + 1}. <b>${esc(r.name)}</b></td><td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
    <td><b>${r.points}</b></td><td>${r.avgScore.toFixed(1)}</td>
    <td class="${r.avgDiff >= 0 ? 'pos' : 'neg'}">${r.avgDiff >= 0 ? '+' : ''}${r.avgDiff.toFixed(1)}</td></tr>`).join('');
  const head = BUILTIN_BOTS.map((b) => `<th>${esc(b.name).replace(' ', '<br>')}</th>`).join('');
  const matrixRows = BUILTIN_BOTS.map((a) => `<tr><td><b>${esc(a.name)}</b></td>${BUILTIN_BOTS.map((b) => {
    if (a.id === b.id) return '<td>—</td>';
    const m = matrix[a.id][b.id];
    const cls = m.diff > 0 ? 'pos' : m.diff < 0 ? 'neg' : '';
    return `<td class="${cls}">${m.w}W ${m.d}D ${m.l}L<br><small>${m.diff >= 0 ? '+' : ''}${m.diff}</small></td>`;
  }).join('')}</tr>`).join('');
  app.innerHTML = `<section class="screen active"><div class="grid">
    <div class="card"><h2>🏆 Leaderboard — round-robin, shared seeds</h2>
      <p class="small">Every pair duels on the same ${LEAGUE_SEEDS.length} seeds (${LEAGUE_SEEDS.join(', ')}), each duel 30 orders × 2 legs with seats swapped. Win = 3 pts, draw = 1 pt. Fully deterministic — rerun it and the table is identical.</p>
      <table><thead><tr><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th><th>Points</th><th>Avg score</th><th>Avg diff</th></tr></thead>
      <tbody>${rows}</tbody></table>
    </div>
    <div class="card"><h3>Head-to-head matrix (row vs column: W/D/L and total score diff)</h3>
      <table class="matrix"><thead><tr><th></th>${head}</tr></thead><tbody>${matrixRows}</tbody></table>
      <p class="small">Read across: how the row bot did against each column bot over the shared seeds. Green = outscored the rival overall.</p>
    </div>
    ${rulesCard()}
  </div></section>`;
}

function compareVersions() {
  const opponents = BUILTIN_BOTS.filter((b) => b.family !== 'Taktik');
  const seeds = LEAGUE_SEEDS;
  let v1Total = 0; let v2Total = 0; let v1Wins = 0; let v2Wins = 0; let duels = 0;
  const perOpponent = [];
  const changedOrders = [];
  for (const opp of opponents) {
    let o1 = 0; let o2 = 0; let w1 = 0; let w2 = 0;
    for (const seed of seeds) {
      const d1 = runDuel(seed, taktikV1, opp);
      const d2 = runDuel(seed, taktikV2, opp);
      duels += 1;
      o1 += d1.totalA; o2 += d2.totalA;
      if (d1.winnerId === taktikV1.id) { w1 += 1; v1Wins += 1; }
      if (d2.winnerId === taktikV2.id) { w2 += 1; v2Wins += 1; }
      // Orders where the result changed between versions (same seed/opponent).
      const f1 = flattenDuel(d1); const f2 = flattenDuel(d2);
      f1.forEach((e1, i) => {
        const e2 = f2[i];
        const won1 = e1.winnerId === taktikV1.id;
        const won2 = e2.winnerId === taktikV2.id;
        if (won1 !== won2 && changedOrders.length < 400) {
          changedOrders.push({ seed, opp: opp.name, leg: e1.leg + 1, order: e1.order.index + 1,
            size: e1.order.size, ceiling: e1.order.ceiling, won1, won2,
            bid1: e1.bids[e1.leg === 0 ? 0 : 1], bid2: e2.bids[e2.leg === 0 ? 0 : 1] });
        }
      });
    }
    v1Total += o1; v2Total += o2;
    perOpponent.push({ opp, o1, o2, w1, w2, n: seeds.length });
  }
  return { opponents, seeds, duels, v1Total, v2Total, v1Wins, v2Wins, perOpponent, changedOrders };
}

function renderVersions() {
  const c = compareVersions();
  const avg1 = c.v1Total / c.duels; const avg2 = c.v2Total / c.duels;
  const rows = c.perOpponent.map(({ opp, o1, o2, w1, w2, n }) => `<tr>
    <td><b>${esc(opp.name)}</b></td><td>${(o1 / n).toFixed(1)}</td><td>${(o2 / n).toFixed(1)}</td>
    <td class="${o2 - o1 >= 0 ? 'pos' : 'neg'}">${o2 - o1 >= 0 ? '+' : ''}${((o2 - o1) / n).toFixed(1)}</td>
    <td>${w1}/${n}</td><td>${w2}/${n}</td></tr>`).join('');
  const changed = c.changedOrders.slice(0, 8).map((x) => `<div>
    seed ${esc(x.seed)} vs ${esc(x.opp)} · leg ${x.leg} order #${x.order} (size ${x.size}, ceiling ${x.ceiling}):
    v1 ${x.won1 ? 'won' : 'lost'} (bid ${x.bid1 === null ? 'pass' : x.bid1}) → v2 ${x.won2 ? 'won' : 'lost'} (bid ${x.bid2 === null ? 'pass' : x.bid2})
  </div>`).join('');
  const duel = runDuel(state.seed, taktikV2, taktikV1);
  app.innerHTML = `<section class="screen active"><div class="grid">
    <div class="card"><h2>🧬 Version comparison — Taktik v1 vs v2, same opponents, same seeds</h2>
      <p class="small">Both versions face the other ${c.opponents.length} built-in bots on the same ${c.seeds.length} seeds (${c.duels} duels each). v2 = v1's rival-margin learner + capacity pacing, seat-aware shading (seat 1 loses ties), ceiling bid when the rival cannot carry the order, and endgame capacity spend.</p>
      <div class="statgrid">
        <div class="stat"><div class="v">${avg1.toFixed(1)}</div><div class="k">v1 avg score</div></div>
        <div class="stat"><div class="v">${avg2.toFixed(1)}</div><div class="k">v2 avg score</div></div>
        <div class="stat"><div class="v">${avg2 - avg1 >= 0 ? '+' : ''}${(avg2 - avg1).toFixed(1)}</div><div class="k">avg diff v2−v1</div></div>
        <div class="stat"><div class="v">${c.v1Wins} → ${c.v2Wins}</div><div class="k">duel wins v1 → v2</div></div>
      </div>
      <table><thead><tr><th>Opponent</th><th>v1 avg</th><th>v2 avg</th><th>diff</th><th>v1 wins</th><th>v2 wins</th></tr></thead>
      <tbody>${rows}</tbody></table>
    </div>
    <div class="grid cols-2">
      <div class="card"><h3>🔀 Orders where the result changed (${c.changedOrders.length} found, first 8)</h3>
        <div class="loglist" style="max-height:none">${changed || '<div>No changed orders.</div>'}</div>
        <p class="small">Same seed, same opponent, same order — only the Taktik version differs, so every flip is caused by the v2 changes.</p>
      </div>
      ${devPanel(duel)}
    </div>
  </div></section>`;
  wireDevPanel(duel);
}

function render() {
  document.querySelectorAll('#tabs button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.screen === state.screen);
  });
  stopPlayIfLeaving();
  if (state.screen === 'replay') renderReplay();
  else if (state.screen === 'leaderboard') renderLeaderboard();
  else if (state.screen === 'versions') renderVersions();
  else renderArena();
}

function stopPlayIfLeaving() {
  if (state.screen !== 'arena' && state.playing) stopPlay();
}

document.querySelectorAll('#tabs button').forEach((btn) => {
  btn.onclick = () => { state.screen = btn.dataset.screen; render(); };
});

// Keyboard pacing: → steps the current screen, ← steps back in replay,
// space toggles arena play. Ignored while typing in a field.
document.addEventListener('keydown', (ev) => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
  if (ev.key === 'ArrowRight' && state.screen === 'arena') { stopPlay(); state.step = Math.min(60, state.step + 1); render(); }
  else if (ev.key === 'ArrowRight' && state.screen === 'replay') { state.replayStep = Math.min(60, state.replayStep + 1); render(); }
  else if (ev.key === 'ArrowLeft' && state.screen === 'replay') { state.replayStep = Math.max(0, state.replayStep - 1); render(); }
  else if (ev.key === ' ' && state.screen === 'arena') { ev.preventDefault(); document.getElementById('playBtn')?.click(); }
});

// Deep-link / screenshot support: ?screen=...&seed=...&step=...
if (params.get('step')) {
  const s = Math.max(0, Math.min(60, Number(params.get('step')) || 0));
  state.step = s; state.replayStep = s;
} else if (state.screen === 'arena') {
  state.step = 14; // cover shot: mid-duel, bids revealed, scores moving
} else if (state.screen === 'replay') {
  state.replayStep = 60;
}
newDuel();
if (params.get('step')) state.step = Math.max(0, Math.min(60, Number(params.get('step')) || 0));
else if (state.screen === 'arena') state.step = 14;
render();
