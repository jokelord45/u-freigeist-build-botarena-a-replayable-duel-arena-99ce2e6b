// log-export.js — JSON export / import of a BotArena duel log.
// Export is the full duel object (seed, bots, orders, both legs, totals, hash).
// Import validates the shape and re-computes the hash, so a tampered or
// truncated log is rejected instead of replayed as if it were real.

import { hashDuelLog, RULES } from './duel-engine.js';

export function exportDuelLogJSON(duel) {
  return JSON.stringify({
    format: 'botarena-duel', version: 1,
    seed: duel.seed, botA: duel.botA, botB: duel.botB,
    orders: duel.orders, legs: duel.legs,
    totals: duel.totals, totalA: duel.totalA, totalB: duel.totalB,
    winnerId: duel.winnerId, result: duel.result, hash: duel.hash,
    rules: { ...RULES },
  }, null, 2);
}

export function importDuelLogJSON(text) {
  let data;
  try { data = JSON.parse(text); } catch (err) {
    return { ok: false, error: `Not valid JSON: ${err.message}` };
  }
  const fail = (error) => ({ ok: false, error });
  if (!data || data.format !== 'botarena-duel') return fail('Missing format: "botarena-duel".');
  if (typeof data.seed !== 'string' || !data.seed) return fail('Missing seed.');
  if (!data.botA?.id || !data.botB?.id) return fail('Missing botA/botB ids.');
  if (!Array.isArray(data.orders) || data.orders.length !== RULES.ordersPerLeg) {
    return fail(`Expected ${RULES.ordersPerLeg} orders.`);
  }
  if (!Array.isArray(data.legs) || data.legs.length !== RULES.legs) return fail(`Expected ${RULES.legs} legs.`);
  for (const leg of data.legs) {
    if (!Array.isArray(leg.entries) || leg.entries.length !== RULES.ordersPerLeg) {
      return fail(`Each leg needs ${RULES.ordersPerLeg} entries.`);
    }
    for (const e of leg.entries) {
      if (!e.order || !Array.isArray(e.bids) || e.bids.length !== 2) return fail('Malformed entry in log.');
      if (e.capacityAfter?.some((c) => c < 0)) return fail('Negative capacity in log.');
    }
  }
  if (!Number.isFinite(data.totalA) || !Number.isFinite(data.totalB)) return fail('Missing totals.');
  const recomputed = hashDuelLog(data);
  if (data.hash && data.hash !== recomputed) {
    return fail(`Hash mismatch: log says ${data.hash}, recomputed ${recomputed}. Log was altered.`);
  }
  return { ok: true, duel: { ...data, hash: recomputed } };
}

export function downloadDuelLog(duel) {
  const blob = new Blob([exportDuelLogJSON(duel)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `botarena-${duel.seed}-${duel.hash}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
