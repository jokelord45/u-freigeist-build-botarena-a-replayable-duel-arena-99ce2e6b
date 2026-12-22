// BotArena duel engine: sealed-bid delivery orders, exactly as the brief states.
// One duel = one sequence of 30 orders, played twice with the seats swapped.
// Each bot starts each playing with 24 capacity. Fulfilling an order of size s
// costs 3*s points. A bid is valid only when it is an integer above cost, at or
// below the order's ceiling, and the bot still holds enough capacity. The
// lowest valid bid wins the order and earns bid - cost; equal valid bids go to
// the fixed seat priority: seat 0 (the left seat) wins ties, in both playings.
// An order with no valid bid goes to nobody. Higher total over both playings
// wins the duel; equal totals are a draw. Everything is a pure function of
// (botA, botB, seed): the same seed and bots always produce the same log.
'use strict';

var ORDERS_PER_DUEL = 30;
var START_CAPACITY = 24;
var COST_PER_UNIT = 3;
var TIE_PRIORITY_SEAT = 0; // fixed, shown in the UI: the left seat wins equal bids

// xmur3 string hash -> 32-bit seed, then mulberry32. Small, fast, deterministic
// across browsers and Node, which is what makes a seed replayable anywhere.
function hashSeedString(str) {
  var h = 1779033703 ^ str.length;
  for (var i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

function makeRng(seedString) {
  var a = hashSeedString(String(seedString));
  return function nextRandom() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 30 orders of a duel: size 1-5 capacity, ceiling 8-28 points.
function generateOrders(seed) {
  var rng = makeRng('orders:' + seed);
  var orders = [];
  for (var i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      index: i,
      size: 1 + Math.floor(rng() * 5),
      ceiling: 8 + Math.floor(rng() * 21)
    });
  }
  return orders;
}

function orderCost(order) { return COST_PER_UNIT * order.size; }

// Why a bid is not valid, or null when it is. A pass is null/undefined input.
function bidInvalidReason(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return 'pass';
  if (!Number.isInteger(bid)) return 'not an integer';
  if (bid <= orderCost(order)) return 'not above cost ' + orderCost(order);
  if (bid > order.ceiling) return 'above ceiling ' + order.ceiling;
  if (order.size > capacityLeft) return 'needs ' + order.size + ' capacity, only ' + capacityLeft + ' left';
  return null;
}

// Play one leg: `seats` is [botInSeat0, botInSeat1], each {id, name, bid(state)}.
// The state a bot sees is the visible state only: the order, both remaining
// capacities, both scores, its seat, and the public history of this leg. It
// never sees the opponent's current bid (sealed), nor future orders.
function playLeg(seats, orders, seed, legNumber) {
  var capacity = [START_CAPACITY, START_CAPACITY];
  var score = [0, 0];
  var history = [];
  var entries = [];
  // Each bot gets its own seeded stream so a random bot is still replayable,
  // and so its draws do not depend on how often the opponent draws.
  var botRng = [
    makeRng('bot:' + seed + ':' + legNumber + ':' + seats[0].id),
    makeRng('bot:' + seed + ':' + legNumber + ':' + seats[1].id)
  ];
  for (var i = 0; i < orders.length; i++) {
    var order = orders[i];
    var bids = [null, null];
    var reasons = [null, null];
    for (var seat = 0; seat < 2; seat++) {
      var state = {
        orderIndex: i,
        ordersLeft: orders.length - i,
        size: order.size,
        ceiling: order.ceiling,
        cost: orderCost(order),
        myCapacity: capacity[seat],
        opponentCapacity: capacity[1 - seat],
        myScore: score[seat],
        opponentScore: score[1 - seat],
        seat: seat,
        tiePrioritySeat: TIE_PRIORITY_SEAT,
        history: history.slice(),
        rng: botRng[seat]
      };
      var raw = seats[seat].bid(state);
      reasons[seat] = bidInvalidReason(raw, order, capacity[seat]);
      bids[seat] = reasons[seat] === null ? raw : null;
      if (raw !== null && raw !== undefined && reasons[seat] !== null && reasons[seat] !== 'pass') {
        reasons[seat] = 'invalid bid ' + raw + ' (' + reasons[seat] + ')';
      }
    }
    var winnerSeat = null;
    var decidedBy = 'no valid bid';
    if (bids[0] !== null && bids[1] !== null) {
      if (bids[0] === bids[1]) { winnerSeat = TIE_PRIORITY_SEAT; decidedBy = 'equal bids, seat ' + TIE_PRIORITY_SEAT + ' priority'; }
      else { winnerSeat = bids[0] < bids[1] ? 0 : 1; decidedBy = 'lowest valid bid'; }
    } else if (bids[0] !== null || bids[1] !== null) {
      winnerSeat = bids[0] !== null ? 0 : 1;
      decidedBy = 'only valid bid';
    }
    var profit = 0;
    if (winnerSeat !== null) {
      profit = bids[winnerSeat] - orderCost(order);
      capacity[winnerSeat] -= order.size;
      score[winnerSeat] += profit;
    }
    var entry = {
      leg: legNumber,
      index: i,
      size: order.size,
      ceiling: order.ceiling,
      cost: orderCost(order),
      seatBotIds: [seats[0].id, seats[1].id],
      bids: bids.slice(),
      bidNotes: reasons.slice(),
      winnerSeat: winnerSeat,
      winnerBotId: winnerSeat === null ? null : seats[winnerSeat].id,
      decidedBy: decidedBy,
      profit: profit,
      capacityAfter: capacity.slice(),
      scoreAfter: score.slice()
    };
    entries.push(entry);
    history.push({
      index: i, size: order.size, ceiling: order.ceiling, cost: orderCost(order),
      bids: bids.slice(), winnerSeat: winnerSeat, profit: profit
    });
  }
  return { entries: entries, score: score, capacityLeft: capacity };
}

// A full duel: the same 30 orders twice, seats swapped for the second leg,
// capacity reset to 24 for each leg. Returns the complete, hashable log.
function playDuel(botA, botB, seed) {
  var orders = generateOrders(seed);
  var leg1 = playLeg([botA, botB], orders, seed, 1);
  var leg2 = playLeg([botB, botA], orders, seed, 2);
  // Totals are reported per bot (A first), whichever seat it sat in.
  var totalA = leg1.score[0] + leg2.score[1];
  var totalB = leg1.score[1] + leg2.score[0];
  var log = {
    format: 'botarena-duel/1',
    seed: String(seed),
    bots: [{ id: botA.id, name: botA.name }, { id: botB.id, name: botB.name }],
    rules: {
      orders: ORDERS_PER_DUEL, startCapacity: START_CAPACITY,
      costPerUnit: COST_PER_UNIT, tiePrioritySeat: TIE_PRIORITY_SEAT
    },
    orders: orders,
    legs: [
      { leg: 1, seatBotIds: [botA.id, botB.id], score: leg1.score, capacityLeft: leg1.capacityLeft, entries: leg1.entries },
      { leg: 2, seatBotIds: [botB.id, botA.id], score: leg2.score, capacityLeft: leg2.capacityLeft, entries: leg2.entries }
    ],
    totals: [totalA, totalB],
    winnerBotId: totalA === totalB ? null : (totalA > totalB ? botA.id : botB.id),
    result: totalA === totalB ? 'draw' : (totalA > totalB ? botA.name + ' wins' : botB.name + ' wins')
  };
  log.hash = duelLogHash(log);
  return log;
}

// Canonical JSON: object keys sorted at every level, so the hash depends on
// the log's content only, never on key order in a file someone imports.
function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  var keys = Object.keys(value).filter(function (k) { return k !== 'hash'; }).sort();
  return '{' + keys.map(function (k) { return JSON.stringify(k) + ':' + canonicalJson(value[k]); }).join(',') + '}';
}

// cyrb53 over the canonical log, shown as 12 hex chars: short enough to read
// off a screenshot, long enough that a changed bid changes it.
function duelLogHash(log) {
  var str = canonicalJson(log);
  var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (var i = 0; i < str.length; i++) {
    var ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  var hex = (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  return hex.slice(0, 12);
}

// Flat list of all 60 order entries (leg 1 then leg 2), for stepping/replay.
function allEntries(log) {
  return log.legs[0].entries.concat(log.legs[1].entries);
}

// Running totals per bot (A, B order) after each of the 60 entries.
function runningTotals(log) {
  var totals = [0, 0];
  return allEntries(log).map(function (e) {
    if (e.winnerBotId === log.bots[0].id) totals[0] += e.profit;
    else if (e.winnerBotId === log.bots[1].id) totals[1] += e.profit;
    return totals.slice();
  });
}

// Per-bot summary used by the replay verdict and the leaderboard.
function duelStats(log) {
  return log.bots.map(function (bot, i) {
    var won = 0, bidCount = 0, capacitySpent = 0, biggest = 0;
    allEntries(log).forEach(function (e) {
      var seat = e.seatBotIds.indexOf(bot.id);
      if (e.bids[seat] !== null) bidCount++;
      if (e.winnerBotId === bot.id) {
        won++; capacitySpent += e.size; biggest = Math.max(biggest, e.profit);
      }
    });
    return {
      botId: bot.id, name: bot.name, total: log.totals[i],
      ordersWon: won, bidsPlaced: bidCount, capacitySpent: capacitySpent,
      avgProfitPerWin: won ? Math.round((log.totals[i] / won) * 10) / 10 : 0,
      biggestProfit: biggest
    };
  });
}
