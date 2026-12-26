// bot-interface.js — the BotArena bot interface, documented for developers.
// A bot is a plain object: { id, name, family, version, blurb, bid(view) }.
// bid(view) must return a whole-number bid or null to pass. It must be
// deterministic: no Math.random, no Date, no network — same view, same bid,
// or replays and hashes stop matching.

export const BOT_INTERFACE_DOC = [
  'Bot interface — write your own bot in ~10 lines:',
  '',
  'export const myBot = {',
  "  id: 'my-bot', name: 'MyBot', family: 'Mine', version: 1,",
  "  blurb: 'What it does, in one line.',",
  '  bid(view) {',
  '    // view.order        { index, size, ceiling, cost }  cost = 3 * size',
  '    // view.ownCapacity  capacity units you have left this leg (starts 24)',
  '    // view.rivalCapacity, view.ownScore, view.rivalScore, view.seat (0|1)',
  '    // view.ordersLeft, view.leg (0|1), view.history (revealed past orders)',
  '    // view.rules        the frozen RULES object from duel-engine.js',
  '    if (view.ownCapacity < view.order.size) return null; // pass',
  '    const bid = view.order.cost + 2;                     // margin 2',
  '    return bid <= view.order.ceiling ? bid : null;      // never over ceiling',
  '  },',
  '};',
  '',
  'Rules the engine enforces for you: bid must be a whole number, above cost,',
  'at or below the ceiling, with enough capacity — otherwise it is invalid and',
  'the order can go to your rival or to nobody. Lowest valid bid wins;',
  'equal bids go to seat 0 (fixed seat priority). Winner earns bid - cost.',
  'Determinism contract: bid(view) is a pure function. Use view.history and',
  'view.seed for adaptation/randomness, never Math.random or the clock.',
].join('\n');

export function isValidBot(bot) {
  return Boolean(bot && typeof bot.id === 'string' && bot.id
    && typeof bot.name === 'string' && bot.name
    && typeof bot.bid === 'function');
}

export function describeBot(bot) {
  return {
    id: bot.id, name: bot.name, family: bot.family || bot.name,
    version: bot.version || 1, blurb: bot.blurb || '',
  };
}

// Clamp helper bots use so they never emit an invalid bid by accident.
export function legalBid(view, wanted) {
  const { order, ownCapacity } = view;
  if (ownCapacity < order.size) return null;
  const bid = Math.round(wanted);
  if (bid <= order.cost || bid > order.ceiling) return null;
  return bid;
}

export function marginOf(view, bid) {
  return bid === null ? null : bid - view.order.cost;
}

export function headroom(view) {
  return view.order.ceiling - view.order.cost; // max possible profit on this order
}
