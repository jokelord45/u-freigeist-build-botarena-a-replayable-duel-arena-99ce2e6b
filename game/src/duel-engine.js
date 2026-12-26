// duel-engine.js — BotArena deterministic duel engine (pure, no DOM, no network).
// A duel is a pure function of (seed, botA, botB): same inputs, same log, same hash.

export const RULES = Object.freeze({
  ordersPerLeg: 30,
  legs: 2,
  startCapacity: 24,
  costPerUnit: 3,
  minSize: 1,
  maxSize: 5,
  minCeiling: 8,
  maxCeiling: 28,
  tieSeat: 0, // fixed seat priority: seat 0 wins equal bids, in both legs
});

export function rulesText() {
  return [
    `Duel = ${RULES.ordersPerLeg} delivery orders, played twice with seats swapped (${RULES.ordersPerLeg * RULES.legs} orders total).`,
    `Each order: size ${RULES.minSize}-${RULES.maxSize} capacity units, price ceiling ${RULES.minCeiling}-${RULES.maxCeiling} points.`,
    `Each bot starts each leg with ${RULES.startCapacity} capacity units. Cost = ${RULES.costPerUnit} points per unit.`,
    'Per order both bots see size, ceiling and both capacities left, then submit a hidden whole-number bid or pass.',
    'A bid is valid only if above cost, not above the ceiling, and the bot has enough capacity. No valid bid -> order to nobody.',
    'Lowest valid bid wins. Equal bids: fixed seat priority — seat 0 wins ties.',
    'Winner spends capacity and earns bid - cost. Higher total over both legs wins; equal totals = draw.',
  ];
}

// --- Seeded PRNG: mulberry32 over a string/number seed hashed with FNV-1a. ---
export function hashSeed(seed) {
  const s = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function makePrng(seed) {
  let state = hashSeed(seed) || 0x9e3779b9;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOrders(seed, count = RULES.ordersPerLeg) {
  const rand = makePrng(`orders:${seed}`);
  const orders = [];
  for (let i = 0; i < count; i++) {
    const size = RULES.minSize + Math.floor(rand() * (RULES.maxSize - RULES.minSize + 1));
    const ceiling = RULES.minCeiling + Math.floor(rand() * (RULES.maxCeiling - RULES.minCeiling + 1));
    orders.push({ index: i, size, ceiling, cost: size * RULES.costPerUnit });
  }
  return orders;
}

// --- Bid validation: returns {valid, reason}. Pass = null/undefined. ---
export function validateBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, pass: true, reason: 'pass' };
  if (!Number.isInteger(bid)) return { valid: false, pass: false, reason: 'not a whole number' };
  if (capacityLeft < order.size) return { valid: false, pass: false, reason: `not enough capacity (${capacityLeft} < ${order.size})` };
  if (bid <= order.cost) return { valid: false, pass: false, reason: `bid ${bid} not above cost ${order.cost}` };
  if (bid > order.ceiling) return { valid: false, pass: false, reason: `bid ${bid} above ceiling ${order.ceiling}` };
  return { valid: true, pass: false, reason: 'valid' };
}

// Decide one order. bids/capacities indexed by seat (0, 1).
export function decideOrder(order, bids, capacities) {
  const checks = bids.map((bid, seat) => validateBid(bid, order, capacities[seat]));
  const validSeats = [0, 1].filter((s) => checks[s].valid);
  let winnerSeat = null;
  let tie = false;
  if (validSeats.length === 1) {
    winnerSeat = validSeats[0];
  } else if (validSeats.length === 2) {
    if (bids[0] === bids[1]) { winnerSeat = RULES.tieSeat; tie = true; }
    else winnerSeat = bids[0] < bids[1] ? 0 : 1;
  }
  return { checks, winnerSeat, tie };
}

export function explainOrder(entry) {
  const { order, bids, checks, winnerSeat, tie, profit } = entry;
  const parts = [`Order #${order.index + 1}: size ${order.size}, ceiling ${order.ceiling}, cost ${order.cost}.`];
  bids.forEach((bid, seat) => {
    if (checks[seat].pass) parts.push(`Seat ${seat} passed.`);
    else if (!checks[seat].valid) parts.push(`Seat ${seat} bid ${bid} — invalid (${checks[seat].reason}).`);
    else parts.push(`Seat ${seat} bid ${bid} (valid, margin ${bid - order.cost}).`);
  });
  if (winnerSeat === null) parts.push('No valid bid — order goes to nobody, no capacity spent.');
  else if (tie) parts.push(`Equal bids — fixed seat priority: seat 0 wins the tie, earns ${profit} points, spends ${order.size} capacity.`);
  else parts.push(`Seat ${winnerSeat} has the lowest valid bid, earns ${profit} points, spends ${order.size} capacity.`);
  return parts.join(' ');
}

// Run one leg. seatBots = [botInSeat0, botInSeat1]; each bot: {id, name, bid(view)->int|null}
export function runLeg(seed, legIndex, seatBots, orders) {
  const capacities = [RULES.startCapacity, RULES.startCapacity];
  const scores = [0, 0];
  const history = [];
  const entries = [];
  for (const order of orders) {
    const bids = seatBots.map((bot, seat) => {
      const view = {
        seed, leg: legIndex, orderIndex: order.index, ordersLeft: orders.length - order.index,
        order: { ...order }, seat,
        ownCapacity: capacities[seat], rivalCapacity: capacities[1 - seat],
        ownScore: scores[seat], rivalScore: scores[1 - seat],
        history: history.map((h) => ({ ...h })),
        rules: RULES,
      };
      let bid;
      try { bid = bot.bid(view); } catch { bid = null; }
      return bid === undefined ? null : bid;
    });
    const before = [...capacities];
    const { checks, winnerSeat, tie } = decideOrder(order, bids, capacities);
    let profit = 0;
    if (winnerSeat !== null) {
      profit = bids[winnerSeat] - order.cost;
      capacities[winnerSeat] -= order.size;
      scores[winnerSeat] += profit;
    }
    const entry = {
      leg: legIndex, order: { ...order },
      seats: seatBots.map((b) => b.id), seatNames: seatBots.map((b) => b.name),
      bids: [...bids],
      checks: checks.map((c) => ({ valid: c.valid, pass: c.pass, reason: c.reason })),
      winnerSeat, winnerId: winnerSeat === null ? null : seatBots[winnerSeat].id,
      tie, profit,
      capacityBefore: before, capacityAfter: [...capacities],
      scoresAfter: [...scores],
    };
    entry.explanation = explainOrder(entry);
    entries.push(entry);
    history.push({
      orderIndex: order.index, size: order.size, ceiling: order.ceiling,
      bids: [...bids], winnerSeat, profit,
    });
  }
  return { leg: legIndex, seats: seatBots.map((b) => b.id), entries, scores, capacities };
}

// Full duel: leg 0 botA in seat 0, leg 1 seats swapped (same 30 orders).
export function runDuel(seed, botA, botB) {
  const orders = generateOrders(seed);
  const leg0 = runLeg(seed, 0, [botA, botB], orders);
  const leg1 = runLeg(seed, 1, [botB, botA], orders);
  const totalA = leg0.scores[0] + leg1.scores[1];
  const totalB = leg0.scores[1] + leg1.scores[0];
  const duel = {
    format: 'botarena-duel', version: 1, seed: String(seed),
    botA: { id: botA.id, name: botA.name }, botB: { id: botB.id, name: botB.name },
    orders, legs: [leg0, leg1],
    totals: { [botA.id]: totalA, [botB.id]: totalB },
    totalA, totalB,
    winnerId: totalA === totalB ? null : totalA > totalB ? botA.id : botB.id,
    result: totalA === totalB ? 'draw' : totalA > totalB ? `${botA.name} wins` : `${botB.name} wins`,
  };
  duel.hash = hashDuelLog(duel);
  return duel;
}

// Short stable hash of the whole log (FNV-1a 32-bit, hex). Excludes the hash field itself.
export function hashDuelLog(duel) {
  const canonical = JSON.stringify({
    seed: duel.seed, a: duel.botA.id, b: duel.botB.id,
    legs: duel.legs.map((leg) => leg.entries.map((e) => [
      e.order.size, e.order.ceiling, e.bids, e.winnerSeat, e.profit, e.capacityAfter, e.scoresAfter,
    ])),
    totals: [duel.totalA, duel.totalB],
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// Flattened 60 entries with running totals per bot (for charts / stepping).
export function flattenDuel(duel) {
  const flat = [];
  let runA = 0; let runB = 0;
  duel.legs.forEach((leg, legIdx) => {
    leg.entries.forEach((entry) => {
      if (entry.winnerId === duel.botA.id) runA += entry.profit;
      if (entry.winnerId === duel.botB.id) runB += entry.profit;
      flat.push({ ...entry, flatIndex: flat.length, leg: legIdx, runningA: runA, runningB: runB });
    });
  });
  return flat;
}

// Round-robin leaderboard over shared seeds. Returns rows + head-to-head matrix.
export function runRoundRobin(bots, seeds) {
  const rows = new Map(bots.map((b) => [b.id, {
    id: b.id, name: b.name, played: 0, wins: 0, draws: 0, losses: 0,
    points: 0, scoreFor: 0, scoreAgainst: 0,
  }]));
  const matrix = {}; // matrix[aId][bId] = {w,d,l, diff}
  for (const a of bots) { matrix[a.id] = {}; for (const b of bots) matrix[a.id][b.id] = { w: 0, d: 0, l: 0, diff: 0 }; }
  const duels = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        const duel = runDuel(seed, bots[i], bots[j]);
        duels.push(duel);
        const ra = rows.get(bots[i].id); const rb = rows.get(bots[j].id);
        ra.played++; rb.played++;
        ra.scoreFor += duel.totalA; ra.scoreAgainst += duel.totalB;
        rb.scoreFor += duel.totalB; rb.scoreAgainst += duel.totalA;
        const ma = matrix[bots[i].id][bots[j].id]; const mb = matrix[bots[j].id][bots[i].id];
        ma.diff += duel.totalA - duel.totalB; mb.diff += duel.totalB - duel.totalA;
        if (duel.winnerId === null) {
          ra.draws++; rb.draws++; ra.points += 1; rb.points += 1; ma.d++; mb.d++;
        } else if (duel.winnerId === bots[i].id) {
          ra.wins++; rb.losses++; ra.points += 3; ma.w++; mb.l++;
        } else {
          rb.wins++; ra.losses++; rb.points += 3; mb.w++; ma.l++;
        }
      }
    }
  }
  const table = [...rows.values()].map((r) => ({
    ...r, avgScore: r.played ? r.scoreFor / r.played : 0,
    avgDiff: r.played ? (r.scoreFor - r.scoreAgainst) / r.played : 0,
  })).sort((x, y) => y.points - x.points || y.avgDiff - x.avgDiff || y.avgScore - x.avgScore);
  return { table, matrix, duels, seeds: [...seeds] };
}
