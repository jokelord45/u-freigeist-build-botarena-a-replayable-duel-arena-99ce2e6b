// BotArena UI: five screens (Arena, Replay, Leaderboard, Version comparison,
// Developer) all driven by the real duel engine in duel-engine.js. Nothing
// here hard-codes a result: every number on screen comes from playDuel().
// URL parameters (?screen=replay&seed=arena-7&step=41) deep-link a screen,
// which is also how the screenshots were captured from the running app.
'use strict';

function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

var customBot = null;
var arena = { log: null, step: 0, timer: null };
var replay = { log: null, step: 0, timer: null };
var finishedDuels = []; // {label, log} for the Replay picker

function allBots() { return customBot ? BUILT_IN_BOTS.concat([customBot]) : BUILT_IN_BOTS.slice(); }
function fillBotSelect(select, selectedId) {
  select.innerHTML = allBots().map(function (b) {
    return '<option value="' + b.id + '"' + (b.id === selectedId ? ' selected' : '') + '>' +
      esc(b.name) + ' - ' + esc(b.tagline) + '</option>';
  }).join('');
}
function rememberDuel(log) {
  var label = log.bots[0].name + ' vs ' + log.bots[1].name + ' · seed ' + log.seed +
    ' · ' + log.totals[0] + '-' + log.totals[1] + ' · #' + log.hash;
  if (!finishedDuels.some(function (d) { return d.log.hash === log.hash; })) {
    finishedDuels.unshift({ label: label, log: log });
  }
  $('replay-pick').innerHTML = finishedDuels.map(function (d, i) {
    return '<option value="' + i + '">' + esc(d.label) + '</option>';
  }).join('');
}

// State of a duel after `step` of its 60 entries have been revealed.
function stateAtStep(log, step) {
  var entries = allEntries(log);
  var totals = [0, 0];
  for (var i = 0; i < step; i++) {
    if (entries[i].winnerBotId === log.bots[0].id) totals[0] += entries[i].profit;
    else if (entries[i].winnerBotId === log.bots[1].id) totals[1] += entries[i].profit;
  }
  var current = step > 0 ? entries[step - 1] : null;
  var leg = current ? current.leg : 1;
  var legEntries = log.legs[leg - 1].entries;
  var legShown = current ? current.index + 1 : 0;
  var capacity = legShown ? legEntries[legShown - 1].capacityAfter.slice() : [START_CAPACITY, START_CAPACITY];
  var legScore = legShown ? legEntries[legShown - 1].scoreAfter.slice() : [0, 0];
  return { entries: entries, totals: totals, current: current, leg: leg, capacity: capacity, legScore: legScore };
}

function botColor(botId) {
  var bot = allBots().filter(function (b) { return b.id === botId; })[0];
  return bot ? bot.color : '#9aa7cf';
}
function botName(log, botId) {
  var bot = log.bots.filter(function (b) { return b.id === botId; })[0];
  return bot ? bot.name : botId;
}

function renderTimeline(el, log, step, onJump) {
  var entries = allEntries(log);
  el.innerHTML = entries.map(function (e, i) {
    var revealed = i < step;
    var color = !revealed ? '#26305a'
      : e.winnerBotId ? botColor(e.winnerBotId) : '#4a5578';
    return '<button data-i="' + i + '" class="' + (i === 30 ? 'leg2 ' : '') + (i === step - 1 ? 'cur' : '') +
      '" style="background:' + color + '" title="Leg ' + e.leg + ' order ' + (e.index + 1) +
      (revealed ? ': ' + (e.winnerBotId ? botName(log, e.winnerBotId) + ' +' + e.profit : 'nobody') : '') + '"></button>';
  }).join('');
  Array.prototype.forEach.call(el.querySelectorAll('button'), function (btn) {
    btn.addEventListener('click', function () { onJump(Number(btn.dataset.i) + 1); });
  });
}
function timelineLegend(log) {
  return log.bots.map(function (b) {
    return '<span><span class="dot" style="background:' + botColor(b.id) + '"></span>' +
      esc(b.name) + ' won the order</span>';
  }).join('') + '<span><span class="dot" style="background:#4a5578"></span>no valid bid</span>' +
    '<span>left block = leg 1, right block = leg 2 (seats swapped)</span>';
}

// ---- Arena -------------------------------------------------------------
function newArenaDuel(step) {
  var botA = botById($('arena-a').value, customBot);
  var botB = botById($('arena-b').value, customBot);
  var seed = $('arena-seed').value.trim() || 'arena-3';
  arena.log = playDuel(botA, botB, seed);
  arena.step = step === undefined ? 0 : step;
  rememberDuel(arena.log);
  renderArena();
}
function renderArena() {
  var log = arena.log, step = arena.step;
  var st = stateAtStep(log, step);
  $('arena-seed-show').textContent = log.seed;
  $('arena-hash').textContent = '#' + log.hash;
  $('arena-result').textContent = step >= 60
    ? 'Final: ' + log.result + ' ' + log.totals[0] + '-' + log.totals[1]
    : log.bots[0].name + ' ' + st.totals[0] + ' - ' + st.totals[1] + ' ' + log.bots[1].name +
      ' · final ' + log.totals[0] + '-' + log.totals[1];
  var seatBotIds = log.legs[st.leg - 1].seatBotIds;
  for (var seat = 0; seat < 2; seat++) {
    var botId = seatBotIds[seat];
    var bot = botById(botId, customBot);
    var total = botId === log.bots[0].id ? st.totals[0] : st.totals[1];
    var cap = st.capacity[seat];
    var pips = '';
    for (var p = 0; p < START_CAPACITY; p++) pips += '<i class="' + (p < cap ? 'on' : '') + '"></i>';
    var bidHtml;
    if (!st.current) bidHtml = '<div class="bid">?</div><div class="note">sealed bid</div>';
    else if (st.current.bids[seat] === null) {
      bidHtml = '<div class="bid">pass</div><div class="note">' + esc(st.current.bidNotes[seat] || 'passed') + '</div>';
    } else {
      bidHtml = '<div class="bid">' + st.current.bids[seat] + '</div><div class="note">bid · profit if won +' +
        (st.current.bids[seat] - st.current.cost) + '</div>';
    }
    var panel = $('panel-' + seat);
    panel.className = 'card bot-panel' + (st.current && st.current.winnerSeat === seat ? ' won' : '');
    panel.innerHTML =
      '<div class="seat">Seat ' + seat + (seat === TIE_PRIORITY_SEAT ? ' · wins ties' : '') + '</div>' +
      '<div class="name" style="color:' + bot.color + '">' + esc(bot.name) + '</div>' +
      '<div class="tag">' + esc(bot.tagline) + '</div>' +
      '<div class="score">' + total + ' <small>pts total · leg ' + st.legScore[seat] + '</small></div>' +
      '<div class="capbar">' + pips + '</div>' +
      '<div class="cap-label">capacity ' + cap + ' / ' + START_CAPACITY + '</div>' +
      '<div class="bid-bubble">' + bidHtml + '</div>';
  }
  var next = step < 60 ? st.entries[step] : null;
  var shown = st.current || next;
  $('order-card').innerHTML =
    '<div class="leg">Leg ' + st.leg + ' of 2' + (st.leg === 2 ? ' · seats swapped' : '') + '</div>' +
    '<div class="ordno">' + (st.current ? 'Order ' + (st.current.index + 1) + ' of 30 revealed'
      : 'Next: order 1 of 30') + '</div>' +
    '<div class="big">' + (step >= 60 ? 'Duel over' : 'Delivery order') + '</div>' +
    '<div class="order-facts">' +
    '<div><div class="n">' + shown.size + '</div><div class="t">size</div></div>' +
    '<div><div class="n">' + shown.ceiling + '</div><div class="t">ceiling</div></div>' +
    '<div><div class="n">' + shown.cost + '</div><div class="t">cost 3/unit</div></div></div>' +
    '<p class="verdict">' + (st.current ? esc(explainOrder(st.current, log).split(': ').slice(1).join(': '))
      : 'Both bots bid sealed. Lowest valid bid above cost ' + shown.cost + ' and at or below ' +
        shown.ceiling + ' wins; equal bids go to seat 0.') + '</p>';
  $('t-pos').textContent = step + ' / 60 orders';
  renderTimeline($('arena-timeline'), log, step, function (s) { arena.step = s; stopPlay(arena, 't-play'); renderArena(); });
  $('arena-legend').innerHTML = timelineLegend(log);
}
function stopPlay(view, btnId) {
  if (view.timer) { clearInterval(view.timer); view.timer = null; $(btnId).textContent = 'Play'; }
}
function togglePlay(view, btnId, render) {
  if (view.timer) { stopPlay(view, btnId); return; }
  if (view.step >= 60) view.step = 0;
  $(btnId).textContent = 'Pause';
  view.timer = setInterval(function () {
    view.step++;
    render();
    if (view.step >= 60) stopPlay(view, btnId);
  }, 650);
}

// ---- Replay ------------------------------------------------------------
function loadReplay(log, step) {
  replay.log = log;
  replay.step = step === undefined ? 60 : step;
  rememberDuel(log);
  renderReplay();
}
function renderReplay() {
  var log = replay.log, step = replay.step;
  var st = stateAtStep(log, step);
  $('replay-seed').textContent = log.seed;
  $('replay-hash').textContent = '#' + log.hash;
  $('replay-verdict').textContent = explainDuel(log);
  $('replay-why').textContent = st.current
    ? explainOrder(st.current, log) + ' Running total: ' + log.bots[0].name + ' ' + st.totals[0] +
      ' - ' + st.totals[1] + ' ' + log.bots[1].name + '.'
    : 'Step forward to walk the duel order by order.';
  $('r-pos').textContent = step + ' / 60 orders';
  renderTimeline($('replay-timeline'), log, step, function (s) { replay.step = s; stopPlay(replay, 'r-play'); renderReplay(); });
  $('replay-legend').innerHTML = timelineLegend(log);
  // Cumulative score chart, both bots, with a marker at the current step.
  var runs = runningTotals(log);
  var maxY = Math.max(10, log.totals[0], log.totals[1]) * 1.1;
  var line = function (botIdx) {
    var pts = ['0,165'];
    runs.forEach(function (t, i) {
      pts.push((i / 59 * 556 + 2).toFixed(1) + ',' + (165 - t[botIdx] / maxY * 155).toFixed(1));
    });
    return '<polyline fill="none" stroke-width="3" stroke="' + botColor(log.bots[botIdx].id) +
      '" points="' + pts.join(' ') + '"/>';
  };
  var markerX = step > 0 ? ((step - 1) / 59 * 556 + 2) : 2;
  $('replay-chart').innerHTML =
    '<line x1="280" y1="5" x2="280" y2="165" stroke="#2a3560" stroke-dasharray="4 4"/>' +
    '<text x="284" y="16" fill="#9aa7cf" font-size="11">leg 2, seats swapped</text>' +
    line(0) + line(1) +
    '<line x1="' + markerX + '" y1="5" x2="' + markerX + '" y2="165" stroke="#ffffff" stroke-width="1.5"/>' +
    log.bots.map(function (b, i) {
      return '<text x="8" y="' + (20 + i * 18) + '" fill="' + botColor(b.id) +
        '" font-size="14" font-weight="bold">' + esc(b.name) + ' ' + log.totals[i] + '</text>';
    }).join('');
  // Turning points: the five orders with the largest profit, in play order.
  var entries = allEntries(log);
  var top = entries.map(function (e, i) { return { e: e, i: i }; })
    .filter(function (x) { return x.e.profit > 0; })
    .sort(function (a, b) { return b.e.profit - a.e.profit; }).slice(0, 5)
    .sort(function (a, b) { return a.i - b.i; });
  $('replay-turning').innerHTML = top.map(function (x) {
    return '<p style="margin:6px 0"><b>Leg ' + x.e.leg + ' order ' + (x.e.index + 1) + '</b>: ' +
      esc(botName(log, x.e.winnerBotId)) + ' +' + x.e.profit + ' (' + esc(x.e.decidedBy) +
      ', bids ' + x.e.bids.map(function (b) { return b === null ? 'pass' : b; }).join(' vs ') + ')</p>';
  }).join('');
}

// ---- Leaderboard -------------------------------------------------------
function runLeague() {
  var seedCount = Math.max(1, Math.min(60, Number($('league-seeds').value) || 12));
  var bots = allBots();
  var table = {};
  bots.forEach(function (b) {
    table[b.id] = { bot: b, played: 0, won: 0, drawn: 0, lost: 0, points: 0, score: 0, against: 0 };
  });
  var matrix = {};
  for (var i = 0; i < bots.length; i++) {
    for (var j = i + 1; j < bots.length; j++) {
      var key = bots[i].id + '|' + bots[j].id;
      matrix[key] = [0, 0, 0];
      for (var s = 1; s <= seedCount; s++) {
        var log = playDuel(bots[i], bots[j], 'league-' + s);
        var a = table[bots[i].id], b = table[bots[j].id];
        a.played++; b.played++;
        a.score += log.totals[0]; a.against += log.totals[1];
        b.score += log.totals[1]; b.against += log.totals[0];
        if (log.totals[0] > log.totals[1]) { a.won++; b.lost++; a.points += 3; matrix[key][0]++; }
        else if (log.totals[1] > log.totals[0]) { b.won++; a.lost++; b.points += 3; matrix[key][1]++; }
        else { a.drawn++; b.drawn++; a.points++; b.points++; matrix[key][2]++; }
      }
    }
  }
  var rows = Object.keys(table).map(function (k) { return table[k]; })
    .sort(function (x, y) {
      return y.points - x.points || (y.score - y.against) - (x.score - x.against) || y.score - x.score;
    });
  $('league-table').innerHTML = '<table><tr><th>#</th><th style="text-align:left">Bot</th><th>Played</th>' +
    '<th>W</th><th>D</th><th>L</th><th>League pts</th><th>Avg score</th><th>Avg conceded</th><th>Diff</th></tr>' +
    rows.map(function (r, idx) {
      return '<tr class="' + (idx === 0 ? 'rank1' : '') + '"><td>' + (idx + 1) + '</td>' +
        '<td style="text-align:left"><span class="dot" style="background:' + r.bot.color + '"></span><b>' +
        esc(r.bot.name) + '</b> <span class="muted small">' + esc(r.bot.tagline) + '</span></td>' +
        '<td>' + r.played + '</td><td>' + r.won + '</td><td>' + r.drawn + '</td><td>' + r.lost + '</td>' +
        '<td><b>' + r.points + '</b></td><td>' + (r.score / r.played).toFixed(1) + '</td>' +
        '<td>' + (r.against / r.played).toFixed(1) + '</td>' +
        '<td>' + ((r.score - r.against) / r.played).toFixed(1) + '</td></tr>';
    }).join('') + '</table>';
  $('league-matrix').innerHTML = '<table><tr><th style="text-align:left">vs</th>' +
    bots.map(function (b) { return '<th>' + esc(b.name) + '</th>'; }).join('') + '</tr>' +
    bots.map(function (rowBot, ri) {
      return '<tr><td style="text-align:left"><b>' + esc(rowBot.name) + '</b></td>' +
        bots.map(function (colBot, ci) {
          if (ri === ci) return '<td class="muted">-</td>';
          var cell = ri < ci ? matrix[rowBot.id + '|' + colBot.id] : matrix[colBot.id + '|' + rowBot.id];
          var wins = ri < ci ? cell[0] : cell[1];
          var losses = ri < ci ? cell[1] : cell[0];
          return '<td>' + wins + 'W ' + cell[2] + 'D ' + losses + 'L</td>';
        }).join('') + '</tr>';
    }).join('') + '</table>';
}

// ---- Version comparison ------------------------------------------------
function runVersions() {
  var seedCount = Math.max(1, Math.min(60, Number($('ver-seeds').value) || 12));
  var v1 = botById('taktik1'), v2 = botById('taktik2');
  var opponents = ['sprint', 'marge', 'zufall'].map(function (id) { return botById(id); });
  var summary = [];
  var changedRows = [];
  opponents.forEach(function (opp) {
    var agg = { opp: opp, v1Score: 0, v2Score: 0, v1Wins: 0, v2Wins: 0, draws: 0 };
    for (var s = 1; s <= seedCount; s++) {
      var seed = 'ver-' + s;
      var log1 = playDuel(v1, opp, seed);
      var log2 = playDuel(v2, opp, seed);
      agg.v1Score += log1.totals[0]; agg.v2Score += log2.totals[0];
      if (log1.totals[0] > log1.totals[1]) agg.v1Wins++;
      if (log2.totals[0] > log2.totals[1]) agg.v2Wins++;
      if (s === 1) {
        var e1 = allEntries(log1), e2 = allEntries(log2);
        for (var i = 0; i < 60 && changedRows.length < 8; i++) {
          var side1 = e1[i].winnerBotId === 'taktik1' ? 'Taktik' : e1[i].winnerBotId === opp.id ? opp.name : 'nobody';
          var side2 = e2[i].winnerBotId === 'taktik2' ? 'Taktik' : e2[i].winnerBotId === opp.id ? opp.name : 'nobody';
          var taktikProfit1 = side1 === 'Taktik' ? e1[i].profit : 0;
          var taktikProfit2 = side2 === 'Taktik' ? e2[i].profit : 0;
          if (side1 !== side2 || taktikProfit1 !== taktikProfit2) {
            changedRows.push({ opp: opp, seed: seed, e1: e1[i], e2: e2[i], side1: side1, side2: side2 });
          }
        }
      }
    }
    summary.push(agg);
  });
  $('ver-summary').innerHTML = '<table><tr><th style="text-align:left">Opponent (same ' + seedCount +
    ' seeds)</th><th>v1 avg score</th><th>v2 avg score</th><th>Diff</th><th>v1 duel wins</th><th>v2 duel wins</th></tr>' +
    summary.map(function (a) {
      var d = (a.v2Score - a.v1Score) / seedCount;
      return '<tr><td style="text-align:left"><span class="dot" style="background:' + a.opp.color +
        '"></span><b>' + esc(a.opp.name) + '</b></td><td>' + (a.v1Score / seedCount).toFixed(1) +
        '</td><td>' + (a.v2Score / seedCount).toFixed(1) + '</td><td class="' + (d >= 0 ? 'pos' : 'neg') +
        '"><b>' + (d >= 0 ? '+' : '') + d.toFixed(1) + '</b></td><td>' + a.v1Wins + '/' + seedCount +
        '</td><td>' + a.v2Wins + '/' + seedCount + '</td></tr>';
    }).join('') + '</table>';
  $('ver-changed').innerHTML = '<table><tr><th style="text-align:left">Opponent · seed</th><th>Order</th>' +
    '<th>Size / ceiling</th><th style="text-align:left">With v1</th><th style="text-align:left">With v2</th></tr>' +
    changedRows.map(function (r) {
      var fmt = function (e, side) {
        return side === 'nobody' ? 'nobody (no valid bid)' : side + ' +' + e.profit + ' (' + e.decidedBy + ')';
      };
      return '<tr><td style="text-align:left">' + esc(r.opp.name) + ' · ' + esc(r.seed) + '</td>' +
        '<td>leg ' + r.e1.leg + ' #' + (r.e1.index + 1) + '</td><td>' + r.e1.size + ' / ' + r.e1.ceiling + '</td>' +
        '<td style="text-align:left">' + esc(fmt(r.e1, r.side1)) + '</td>' +
        '<td style="text-align:left">' + esc(fmt(r.e2, r.side2)) + '</td></tr>';
    }).join('') + '</table>';
}

// ---- Developer ---------------------------------------------------------
var labParams = { margin: 4, perUnit: 1, pickiness: 0.75, greed: 1, endgame: 2 };
function renderDeveloper() {
  $('dev-example').textContent = BOT_EXAMPLE_CODE;
  $('dev-fields').innerHTML = '<tr><th style="text-align:left">state field</th><th style="text-align:left">meaning</th></tr>' +
    BOT_STATE_FIELDS.map(function (f) {
      return '<tr><td style="text-align:left"><code>' + esc(f[0]) + '</code></td>' +
        '<td style="text-align:left" class="muted">' + esc(f[1]) + '</td></tr>';
    }).join('');
  var sliders = [
    ['margin', 'Base margin (profit insisted on)', 0, 10, 1],
    ['perUnit', 'Extra margin per size unit', 0, 3, 0.5],
    ['pickiness', 'Pass below this profit/capacity', 0, 3, 0.25],
    ['greed', 'Name ceiling when unopposed (0/1)', 0, 1, 1],
    ['endgame', 'Margin cut in last 5 orders', 0, 5, 1]
  ];
  $('lab-sliders').innerHTML = sliders.map(function (s) {
    return '<div class="slider-row"><span>' + s[1] + '</span>' +
      '<input type="range" id="lab-' + s[0] + '" min="' + s[2] + '" max="' + s[3] + '" step="' + s[4] +
      '" value="' + labParams[s[0]] + '"><b id="lab-' + s[0] + '-v">' + labParams[s[0]] + '</b></div>';
  }).join('');
  sliders.forEach(function (s) {
    $('lab-' + s[0]).addEventListener('input', function (ev) {
      labParams[s[0]] = Number(ev.target.value);
      $('lab-' + s[0] + '-v').textContent = ev.target.value;
    });
  });
}

// ---- Wiring ------------------------------------------------------------
function showScreen(name) {
  Array.prototype.forEach.call(document.querySelectorAll('nav.tabs button'), function (b) {
    b.classList.toggle('active', b.dataset.screen === name);
  });
  Array.prototype.forEach.call(document.querySelectorAll('section.screen'), function (s) {
    s.classList.toggle('active', s.id === 'screen-' + name);
  });
}
function init() {
  var params = new URLSearchParams(location.search);
  fillBotSelect($('arena-a'), params.get('a') || 'taktik2');
  fillBotSelect($('arena-b'), params.get('b') || 'marge');
  if (params.get('seed')) $('arena-seed').value = params.get('seed');
  Array.prototype.forEach.call(document.querySelectorAll('nav.tabs button'), function (b) {
    b.addEventListener('click', function () { showScreen(b.dataset.screen); });
  });
  $('arena-new').addEventListener('click', function () { stopPlay(arena, 't-play'); newArenaDuel(0); });
  $('arena-random-seed').addEventListener('click', function () {
    $('arena-seed').value = 'seed-' + Math.floor(Math.random() * 100000);
    stopPlay(arena, 't-play'); newArenaDuel(0);
  });
  $('t-start').addEventListener('click', function () { arena.step = 0; renderArena(); });
  $('t-back').addEventListener('click', function () { arena.step = Math.max(0, arena.step - 1); renderArena(); });
  $('t-fwd').addEventListener('click', function () { arena.step = Math.min(60, arena.step + 1); renderArena(); });
  $('t-end').addEventListener('click', function () { arena.step = 60; renderArena(); });
  $('t-play').addEventListener('click', function () { togglePlay(arena, 't-play', renderArena); });
  $('r-start').addEventListener('click', function () { replay.step = 0; renderReplay(); });
  $('r-back').addEventListener('click', function () { replay.step = Math.max(0, replay.step - 1); renderReplay(); });
  $('r-fwd').addEventListener('click', function () { replay.step = Math.min(60, replay.step + 1); renderReplay(); });
  $('r-end').addEventListener('click', function () { replay.step = 60; renderReplay(); });
  $('r-play').addEventListener('click', function () { togglePlay(replay, 'r-play', renderReplay); });
  $('replay-load').addEventListener('click', function () {
    var picked = finishedDuels[Number($('replay-pick').value)];
    if (picked) loadReplay(picked.log, 0);
  });
  $('league-run').addEventListener('click', runLeague);
  $('ver-run').addEventListener('click', runVersions);
  $('lab-apply').addEventListener('click', function () {
    customBot = makeCustomBot(Object.assign({ name: 'Custom' }, labParams));
    fillBotSelect($('arena-a'), 'custom');
    fillBotSelect($('arena-b'), $('arena-b').value);
    $('lab-note').textContent = 'Custom bot is Bot A in the Arena now.';
    showScreen('arena');
    newArenaDuel(0);
  });
  $('log-export').addEventListener('click', function () {
    $('log-text').value = exportDuelLogJson(arena.log);
    $('log-note').textContent = 'Exported seed ' + arena.log.seed + ', hash #' + arena.log.hash + '.';
  });
  $('log-download').addEventListener('click', function () {
    var blob = new Blob([exportDuelLogJson(arena.log)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'botarena-duel-' + arena.log.seed + '-' + arena.log.hash + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('log-import').addEventListener('click', function () {
    var result = importDuelLogJson($('log-text').value);
    if (!result.ok) { $('log-note').textContent = 'Import refused: ' + result.error; return; }
    $('log-note').textContent = 'Imported and hash-verified: #' + result.log.hash + '.';
    loadReplay(result.log, 60);
    showScreen('replay');
  });
  renderDeveloper();
  // A lively default: a duel already stepped into leg 2, plus league and
  // version tables computed up front so every screen is real on arrival.
  newArenaDuel(params.get('step') ? Number(params.get('step')) : 37);
  loadReplay(arena.log, params.get('rstep') ? Number(params.get('rstep')) : 35);
  runLeague();
  runVersions();
  if (params.get('screen')) showScreen(params.get('screen'));
}
document.addEventListener('DOMContentLoaded', init);
