// bots.js — built-in BotArena bots. Six distinct strategies, including two
// versions of the adaptive Taktik family (v1 vs v2) for version comparison.
// Every bot is a pure function of its view: deterministic, replay-safe.

import { legalBid, headroom } from './bot-interface.js';
import { hashSeed } from './duel-engine.js';

// 1. Greedy Gus: bids cost+1 on everything it can carry. Wins often, earns little,
//    burns capacity early and sits out the late orders.
export const greedyGus = {
  id: 'greedy-gus', name: 'Greedy Gus', family: 'Greedy', version: 1,
  blurb: 'Bids cost+1 on every order it can carry. Wins a lot, earns a little, runs dry.',
  bid(view) {
    return legalBid(view, view.order.cost + 1);
  },
};

// 2. Ceiling Sniper: only shoots when the ceiling leaves fat headroom, then
//    bids near the ceiling. Few wins, big margins, capacity to spare.
export const ceilingSniper = {
  id: 'ceiling-sniper', name: 'Ceiling Sniper', family: 'Sniper', version: 1,
  blurb: 'Passes unless headroom is fat, then bids just under the ceiling.',
  bid(view) {
    const room = headroom(view);
    if (room < 7) return null;
    return legalBid(view, view.order.ceiling - 1);
  },
};

// Shared insight from replay analysis: total demand (~90 units) far exceeds
// supply (48), so late orders are often uncontested. If the rival cannot
// carry this order, bid the ceiling and take the whole headroom.
export function uncontestedBid(view) {
  if (view.rivalCapacity < view.order.size) return legalBid(view, view.order.ceiling);
  return null;
}

// 3. Capacity Hoarder: guards its 24 units, spends only on high headroom per
//    unit or late-leg bargains, so it is still bidding when rivals are empty.
export const capacityHoarder = {
  id: 'capacity-hoarder', name: 'Capacity Hoarder', family: 'Hoarder', version: 1,
  blurb: 'Guards capacity: only fat headroom per unit early, anything late, ceiling when uncontested.',
  bid(view) {
    const free = uncontestedBid(view);
    if (free !== null) return free;
    const { order, ordersLeft } = view;
    const late = ordersLeft <= 10;
    const perUnit = headroom(view) / order.size;
    if (!late && perUnit < 2.2) return null;
    if (late && headroom(view) < 2 && ordersLeft > 4) return null;
    const margin = late ? 2 : Math.max(3, Math.floor(headroom(view) * 0.45));
    return legalBid(view, order.cost + margin);
  },
};

// 4. Margin Miser: fixed margin of 3, but shades down when behind on score
//    and up when comfortably ahead. Simple, stubborn, hard to exploit.
export const marginMiser = {
  id: 'margin-miser', name: 'Margin Miser', family: 'Miser', version: 1,
  blurb: 'Fixed margin 3; shades to 1 when behind, stretches to 5 when ahead.',
  bid(view) {
    const free = uncontestedBid(view);
    if (free !== null) return free;
    if (view.ordersLeft > 8 && headroom(view) < 4) return null; // save units
    const diff = view.ownScore - view.rivalScore;
    const margin = diff < -6 ? 2 : diff > 10 ? 5 : 3;
    return legalBid(view, view.order.cost + margin);
  },
};

// Shared adaptation core for the Taktik family: learn the rival's typical
// winning margin from revealed history and aim one point under it.
function rivalWinningMargins(view) {
  const margins = [];
  for (const h of view.history) {
    if (h.winnerSeat === null || h.winnerSeat === view.seat) continue;
    const rivalBid = h.bids[h.winnerSeat];
    if (Number.isInteger(rivalBid)) margins.push(rivalBid - 3 * h.size);
  }
  return margins;
}

function average(xs, fallback) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : fallback;
}

// 5. Taktik v1 (adaptive): undercuts the rival's average winning margin by 1,
//    floor margin 1. No capacity awareness — its known weakness.
export const taktikV1 = {
  id: 'taktik-v1', name: 'Taktik v1', family: 'Taktik', version: 1,
  blurb: 'Adaptive v1: undercuts the rival\u2019s average winning margin by 1.',
  bid(view) {
    const learned = average(rivalWinningMargins(view), 4);
    const margin = Math.max(1, Math.floor(learned) - 1);
    return legalBid(view, view.order.cost + margin);
  },
};

// 6. Taktik v2 (adaptive, revised): same learner, plus three fixes learned
//    from v1 replays — (a) capacity pacing: pass low-headroom orders when
//    capacity is scarce relative to orders left; (b) seat-aware tie play:
//    in seat 1 it must bid strictly lower, so it shades one extra point;
//    (c) endgame: spend leftover capacity at margin 1 in the last orders.
export const taktikV2 = {
  id: 'taktik-v2', name: 'Taktik v2', family: 'Taktik', version: 2,
  blurb: 'Adaptive v2: v1 learner + capacity pacing, seat-aware shading, endgame spend.',
  bid(view) {
    const free = uncontestedBid(view);
    if (free !== null) return free;
    const { order, ownCapacity, ordersLeft, seat } = view;
    if (ownCapacity < order.size) return null;
    const room = headroom(view);
    if (room < 1) return null;
    // (a) pacing: keep ~0.8 capacity per remaining order for good orders.
    const scarce = ownCapacity < ordersLeft * 0.8;
    if (scarce && room < 5 && ordersLeft > 6) return null;
    const learned = average(rivalWinningMargins(view), 4);
    let margin = Math.max(1, Math.floor(learned) - 1);
    // (b) seat 1 loses ties, so shade one more point when margin allows.
    if (seat === 1 && margin > 1) margin -= 1;
    // (c) endgame: unused capacity is worthless after order 30.
    if (ordersLeft <= 5 && ownCapacity >= order.size) margin = 1;
    // Never leave fat headroom unclaimed when capacity is plentiful.
    if (!scarce && room >= 10 && margin < 3) margin = 3;
    return legalBid(view, order.cost + margin);
  },
};

// Deterministic "wild card" used only as a sparring extra in tests: its
// pseudo-random margin is derived from seed+order, so replays still match.
export function makeSeededWildCard() {
  return {
    id: 'seeded-wildcard', name: 'Seeded Wildcard', family: 'Wildcard', version: 1,
    blurb: 'Seed-derived pseudo-random margins (deterministic per seed).',
    bid(view) {
      const h = hashSeed(`${view.seed}:${view.leg}:${view.orderIndex}:${view.seat}`);
      const margin = 1 + (h % 6);
      return legalBid(view, view.order.cost + margin);
    },
  };
}

export const BUILTIN_BOTS = [greedyGus, ceilingSniper, capacityHoarder, marginMiser, taktikV1, taktikV2];

export function botById(id) {
  return BUILTIN_BOTS.find((b) => b.id === id) || null;
}

export const TAKTIK_VERSIONS = [taktikV1, taktikV2];
