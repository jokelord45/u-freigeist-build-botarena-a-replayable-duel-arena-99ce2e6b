// The built-in BotArena bots. Every bot is one deterministic function:
//   bid(state) -> integer bid, or null to pass
// `state` is the visible state from duel-engine.js (order, capacities, scores,
// seat, public history, and a seeded rng). No bot sees the opponent's sealed
// bid or future orders, and none uses Math.random, so every duel replays.
'use strict';

function canBidAtAll(state) {
  return state.ceiling > state.cost && state.size <= state.myCapacity;
}
function clampBid(state, bid) {
  if (!canBidAtAll(state)) return null;
  if (bid <= state.cost) bid = state.cost + 1;
  if (bid > state.ceiling) return null;
  return bid;
}
// Profit per capacity unit if this order were won at the ceiling: the number
// that decides whether an order is worth scarce capacity at all.
function ceilingDensity(state) {
  return (state.ceiling - state.cost) / state.size;
}
// The opponent cannot contest this order (out of capacity for its size), so a
// bot that notices can simply name the ceiling.
function opponentCannotBid(state) {
  return state.size > state.opponentCapacity;
}

// Sprint: low bids, high volume. Bids cost + size (one point of profit per
// capacity unit) on everything it can fulfil, from the first order. It wins
// the early orders cheaply and is usually out of capacity by mid-leg, which
// is exactly the weakness the other bots are built to punish.
function sprintBid(state) {
  return clampBid(state, state.cost + state.size);
}

// Marge: margin first. Only bids when the order can pay a real margin, and
// names a price that keeps 4 + size points of profit. Passes on thin orders
// entirely, so its capacity survives for the rich ones - but a cheaper rival
// takes every order it contests.
function margeBid(state) {
  if (!canBidAtAll(state)) return null;
  var wanted = state.cost + 4 + state.size;
  if (wanted > state.ceiling) return null; // margin not there: pass
  return wanted;
}

// What the opponent has actually bid so far this leg, as profit over cost.
// Taktik's whole model of the rival is built from this public history.
function opponentMargins(state) {
  var margins = [];
  state.history.forEach(function (h) {
    var oppBid = h.bids[1 - state.seat];
    if (oppBid !== null) margins.push(oppBid - h.cost);
  });
  return margins;
}
function average(list) {
  return list.length ? list.reduce(function (a, b) { return a + b; }, 0) / list.length : null;
}

// Taktik v1: adaptive. Estimates the opponent's typical margin from history
// and bids one point under it; opens with a moderate margin before it has
// seen anything. Names the ceiling when the opponent cannot bid at all.
// Its flaw: it spends capacity early on mediocre orders and only notices
// the endgame when its capacity is nearly gone.
function taktikV1Bid(state) {
  if (!canBidAtAll(state)) return null;
  if (opponentCannotBid(state)) return state.ceiling;
  var seen = average(opponentMargins(state));
  var targetMargin;
  if (seen === null) targetMargin = 2 + state.size;
  else targetMargin = Math.max(1, Math.round(seen) - 1);
  // Late leg with capacity to spare: stop holding out, take what is left.
  if (state.ordersLeft <= 6 && state.myCapacity >= state.ordersLeft * 2) {
    targetMargin = Math.min(targetMargin, 1 + state.size);
  }
  return clampBid(state, state.cost + targetMargin);
}

// Taktik v2: the same adaptive core, four upgrades over v1.
//  1. A margin floor: v1 undercuts a cheap rival all the way down and wins
//     orders that barely pay, exhausting its capacity beside Sprint. v2
//     never bids below 5 + size profit; against a cheap rival it happily
//     loses early orders and harvests the late leg unopposed at the ceiling.
//  2. Capacity pacing: it passes on low-density orders while plenty of leg
//     remains, instead of filling up early.
//  3. Seat-aware ties: with seat priority it only has to match the expected
//     rival bid; without it, it undercuts by one - a point saved or spent
//     exactly where the tie rule bites.
//  4. Opponent capacity: when the rival is nearly empty it raises its price
//     toward the ceiling instead of bidding against nobody.
function taktikV2Bid(state) {
  if (!canBidAtAll(state)) return null;
  if (opponentCannotBid(state)) return state.ceiling;
  var density = ceilingDensity(state);
  var legProgress = state.orderIndex / 30;
  var capacityPerOrderLeft = state.myCapacity / Math.max(1, state.ordersLeft);
  var densityBar = 0.9 - legProgress * 0.8;
  if (capacityPerOrderLeft > 1.6) densityBar -= 0.5;
  if (density < densityBar && state.ordersLeft > 4) return null;
  var seen = average(opponentMargins(state));
  var targetMargin;
  if (seen === null) targetMargin = 3 + state.size;
  else {
    var expectedRivalBid = state.cost + seen;
    var myBid = state.seat === state.tiePrioritySeat
      ? Math.floor(expectedRivalBid)      // a tie is enough from seat 0
      : Math.ceil(expectedRivalBid) - 1;  // seat 1 must be strictly lower
    targetMargin = myBid - state.cost;
  }
  // The margin floor, relaxed only when the leg is ending and capacity
  // would otherwise be wasted.
  var floor = 5 + state.size;
  if (state.ordersLeft <= 6 && capacityPerOrderLeft > 1.2) floor = 1 + state.size;
  targetMargin = Math.max(targetMargin, floor);
  // Rival nearly empty: shade the price up, they cannot contest much more.
  if (state.opponentCapacity <= 4) targetMargin += 2;
  if (state.opponentCapacity <= 2) targetMargin += 2;
  var bid = Math.min(state.ceiling, state.cost + Math.max(1, targetMargin));
  return bid > state.cost ? bid : null;
}

// Zufall-fix: seeded randomness. Passes about a quarter of the time, else
// bids uniformly between cost+1 and the ceiling, drawing only from the
// seeded rng in its state - so "random" here still replays bit for bit.
function zufallFixBid(state) {
  if (!canBidAtAll(state)) return null;
  if (state.rng() < 0.25) return null;
  var span = state.ceiling - state.cost;
  return state.cost + 1 + Math.floor(state.rng() * span);
}

// A parameterised bot for the Developer page's Bot Lab: the visitor tunes
// margin, pickiness and endgame greed with sliders, no code evaluation.
function makeCustomBot(params) {
  return {
    id: 'custom',
    name: params.name || 'Custom',
    tagline: 'Your Bot Lab tuning',
    color: '#e8b34b',
    bid: function customBid(state) {
      if (!canBidAtAll(state)) return null;
      if (opponentCannotBid(state) && params.greed > 0) return state.ceiling;
      if (ceilingDensity(state) < params.pickiness && state.ordersLeft > 5) return null;
      var margin = Math.round(params.margin + state.size * params.perUnit);
      if (state.ordersLeft <= 5) margin = Math.max(1, margin - params.endgame);
      return clampBid(state, state.cost + margin);
    }
  };
}

var BUILT_IN_BOTS = [
  { id: 'sprint', name: 'Sprint', tagline: 'Low bids, high volume', color: '#39c2d7', bid: sprintBid },
  { id: 'marge', name: 'Marge', tagline: 'Margin first, passes thin orders', color: '#e86a92', bid: margeBid },
  { id: 'taktik1', name: 'Taktik v1', tagline: 'Adaptive: undercuts your habits', color: '#7bd88f', bid: taktikV1Bid },
  { id: 'taktik2', name: 'Taktik v2', tagline: 'Adaptive + pacing + seat-aware ties', color: '#2ee6a8', bid: taktikV2Bid },
  { id: 'zufall', name: 'Zufall-fix', tagline: 'Seeded random, still replayable', color: '#b49ae8', bid: zufallFixBid }
];

function botById(id, customBot) {
  if (customBot && id === customBot.id) return customBot;
  for (var i = 0; i < BUILT_IN_BOTS.length; i++) {
    if (BUILT_IN_BOTS[i].id === id) return BUILT_IN_BOTS[i];
  }
  return BUILT_IN_BOTS[0];
}
