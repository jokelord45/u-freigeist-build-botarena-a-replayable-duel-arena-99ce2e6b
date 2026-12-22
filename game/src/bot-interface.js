// The developer interface: how a bot is written, and how a finished duel log
// is exported to JSON and imported back for replay. A bot is a plain object
//   { id: 'my-bot', name: 'My Bot', bid: function (state) { ... } }
// where bid(state) returns an integer bid or null to pass. The state holds
// only visible information (see BOT_STATE_FIELDS); the opponent's sealed bid
// and future orders are never in it. Register a bot by adding it to
// BUILT_IN_BOTS in bots.js, or tune one live in the Developer page's Bot Lab.
'use strict';

var BOT_STATE_FIELDS = [
  ['orderIndex', '0-29, which order of the leg this is'],
  ['ordersLeft', 'orders remaining in this leg, including this one'],
  ['size', 'capacity this order needs, 1-5'],
  ['ceiling', 'most points the customer pays, 8-28'],
  ['cost', 'fulfilment cost, always 3 * size'],
  ['myCapacity', 'your remaining capacity (starts each leg at 24)'],
  ['opponentCapacity', "the rival's remaining capacity"],
  ['myScore / opponentScore', 'points earned so far this leg'],
  ['seat', '0 or 1; seat 0 wins equal bids (fixed priority)'],
  ['tiePrioritySeat', 'the seat that wins ties, always 0'],
  ['history', 'public record of this leg: size, ceiling, both bids, winner'],
  ['rng', 'seeded random stream in [0,1); use it, never Math.random']
];

var BOT_EXAMPLE_CODE = [
  '// A complete BotArena bot. Return an integer bid, or null to pass.',
  '// A bid counts only if cost < bid <= ceiling and size <= myCapacity.',
  'var myBot = {',
  "  id: 'my-bot',",
  "  name: 'My Bot',",
  '  bid: function (state) {',
  '    if (state.size > state.myCapacity) return null;   // cannot fulfil',
  '    if (state.size > state.opponentCapacity) {',
  '      return state.ceiling;          // unopposed: name the ceiling',
  '    }',
  '    var margin = 4 + state.size;     // profit you insist on',
  '    var bid = state.cost + margin;',
  '    return bid <= state.ceiling ? bid : null;',
  '  }',
  '};',
  '// Then add myBot to BUILT_IN_BOTS in game/src/bots.js and reload.'
].join('\n');

// Export: the full duel log as pretty JSON, hash included. Anyone importing
// it replays the identical duel; the hash proves the log was not edited.
function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

// Import: parse and validate a duel log, recompute its hash, and check the
// totals against the entries. Returns {ok, log} or {ok:false, error}.
function importDuelLogJson(text) {
  var log;
  try { log = JSON.parse(text); }
  catch (e) { return { ok: false, error: 'Not valid JSON: ' + e.message }; }
  if (!log || log.format !== 'botarena-duel/1') {
    return { ok: false, error: 'Missing format "botarena-duel/1" - is this a BotArena log?' };
  }
  if (!Array.isArray(log.bots) || log.bots.length !== 2 || !Array.isArray(log.legs) || log.legs.length !== 2) {
    return { ok: false, error: 'Log must hold exactly 2 bots and 2 legs.' };
  }
  for (var leg = 0; leg < 2; leg++) {
    if (!Array.isArray(log.legs[leg].entries) || log.legs[leg].entries.length !== ORDERS_PER_DUEL) {
      return { ok: false, error: 'Leg ' + (leg + 1) + ' must hold ' + ORDERS_PER_DUEL + ' order entries.' };
    }
  }
  var recomputed = duelLogHash(log);
  if (log.hash && log.hash !== recomputed) {
    return { ok: false, error: 'Hash mismatch: log says ' + log.hash + ', content hashes to ' + recomputed + '. The log was edited.' };
  }
  // Cross-check totals from the entries themselves, not the header.
  var totals = [0, 0];
  allEntries(log).forEach(function (e) {
    if (e.winnerBotId === log.bots[0].id) totals[0] += e.profit;
    else if (e.winnerBotId === log.bots[1].id) totals[1] += e.profit;
  });
  if (!Array.isArray(log.totals) || totals[0] !== log.totals[0] || totals[1] !== log.totals[1]) {
    return { ok: false, error: 'Totals in the header do not match the order entries.' };
  }
  log.hash = recomputed;
  return { ok: true, log: log };
}

// Why an order went the way it did, in one sentence, for the replay screen.
function explainOrder(entry, log) {
  var nameOf = function (botId) {
    var bot = log.bots.filter(function (b) { return b.id === botId; })[0];
    return bot ? bot.name : botId;
  };
  var a = entry.seatBotIds[0], b = entry.seatBotIds[1];
  var bidText = function (seat) {
    return entry.bids[seat] === null
      ? nameOf(entry.seatBotIds[seat]) + ' ' + (entry.bidNotes[seat] || 'passed')
      : nameOf(entry.seatBotIds[seat]) + ' bid ' + entry.bids[seat];
  };
  var head = 'Order ' + (entry.index + 1) + ' (size ' + entry.size + ', ceiling ' +
    entry.ceiling + ', cost ' + entry.cost + '): ' + bidText(0) + ', ' + bidText(1) + '. ';
  if (entry.winnerSeat === null) {
    return head + 'No valid bid, so the order goes to nobody and no capacity is spent.';
  }
  var winner = nameOf(entry.winnerBotId);
  var why = entry.decidedBy === 'equal bids, seat 0 priority'
    ? 'Equal bids, and the fixed priority gives ties to seat 0, so ' + winner + ' takes it'
    : entry.decidedBy === 'only valid bid'
      ? 'Only ' + winner + ' made a valid bid, so it takes the order unopposed'
      : winner + ' made the lowest valid bid';
  return head + why + ': +' + entry.profit + ' points, ' + entry.size + ' capacity spent.';
}

// Why the duel as a whole was won or lost, for the replay verdict panel.
function explainDuel(log) {
  var stats = duelStats(log);
  if (log.winnerBotId === null) {
    return 'Draw at ' + log.totals[0] + '-' + log.totals[1] + ' over both legs. ' +
      stats[0].name + ' won ' + stats[0].ordersWon + ' orders, ' + stats[1].name +
      ' won ' + stats[1].ordersWon + '; neither margin nor volume separated them.';
  }
  var w = stats[log.winnerBotId === log.bots[0].id ? 0 : 1];
  var l = stats[log.winnerBotId === log.bots[0].id ? 1 : 0];
  var marginNote = w.avgProfitPerWin >= l.avgProfitPerWin
    ? 'earned more per order won (' + w.avgProfitPerWin + ' vs ' + l.avgProfitPerWin + ' avg profit)'
    : 'won on volume despite a lower average profit (' + w.avgProfitPerWin + ' vs ' + l.avgProfitPerWin + ')';
  return w.name + ' wins ' + w.total + '-' + l.total + ' (both legs, seats swapped). ' +
    w.name + ' took ' + w.ordersWon + ' of 60 orders to ' + l.name + "'s " + l.ordersWon +
    ', spent ' + w.capacitySpent + ' of 48 capacity to ' + l.capacitySpent + ', and ' +
    marginNote + '. Biggest single order: +' + w.biggestProfit + ' vs +' + l.biggestProfit + '.';
}
