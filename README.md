# BotArena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/jokelord45/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/jokelord45/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A replayable duel arena for autonomous bots. Two bots fight over sealed-bid
delivery orders; every duel is a pure function of its seed and the two bots,
so any finished duel replays order by order from the seed alone, with a short
hash of the full 60-order log to prove nothing changed.

## The duel

- A duel is exactly **30 orders** (size 1-5 capacity, ceiling 8-28 points),
  played **twice with the seats swapped**. Each bot starts each leg with
  **24 capacity**; fulfilling an order costs **3 points per unit**.
- On each order both bots see the size, ceiling, both remaining capacities
  and scores, then submit a hidden integer bid or pass. A bid is valid only
  if it is **above cost**, **at or below the ceiling**, and the bot has
  enough capacity.
- The **lowest valid bid** wins, spends the capacity, and earns
  **bid - cost**. Equal valid bids go to the fixed seat priority: **seat 0
  wins ties** (shown in the UI). An order with no valid bid goes to nobody.
- Higher total over both legs wins; equal totals are a draw.

## Built-in bots

| Bot | Strategy |
| --- | --- |
| **Sprint** | Low bids, high volume: bids cost + size on everything, wins early, runs dry. |
| **Marge** | Margin first: only bids when 4 + size profit is available, passes thin orders. |
| **Taktik v1** | Adaptive: estimates the rival's typical margin from public history and undercuts it. |
| **Taktik v2** | v1 plus a margin floor, capacity pacing, seat-aware ties, rival-capacity shading. |
| **Zufall-fix** | Seeded random bids and passes - random, but still bit-for-bit replayable. |

## Screens

1. **Arena** - pick Bot A, Bot B and a seed; step order by order (or play)
   with sealed bids revealed, winner, capacity pips, scores, seed and log
   hash always visible.
2. **Replay** - replay any finished duel from its seed, step through it,
   read why each order went the way it did, the cumulative score chart, the
   turning points, and a verdict explaining the win or loss.
3. **Leaderboard** - round-robin league over all bots on a shared seed set
   (each duel already plays both seat orders): W/D/L, league points (3/1),
   average score, and a head-to-head matrix.
4. **Version comparison** - Taktik v1 vs v2 against the same 3 opponents on
   the same seeds: average-score diff, duel wins, and the orders whose
   result changed between versions.
5. **Developer** - the bot interface, a slider-driven Bot Lab (no code is
   evaluated), and JSON export/import of the full duel log with hash and
   totals verified on import.

## Open the app

No build step, no network requests, no dependencies. Open `game/index.html`
directly in desktop Chrome, or serve the folder:

```sh
python3 -m http.server -d game   # then open http://localhost:8000
```

Deep links work too, e.g. `game/index.html?screen=replay&seed=arena-3&rstep=45`.

## Bot interface

A bot is one function: it receives the visible state and returns an integer
bid or `null` to pass. It never sees the rival's sealed bid or future orders.

```js
var myBot = {
  id: 'my-bot',
  name: 'My Bot',
  bid: function (state) {
    if (state.size > state.myCapacity) return null;   // cannot fulfil
    if (state.size > state.opponentCapacity) {
      return state.ceiling;          // unopposed: name the ceiling
    }
    var margin = 4 + state.size;     // profit you insist on
    var bid = state.cost + margin;
    return bid <= state.ceiling ? bid : null;
  }
};
```

`state` fields: `orderIndex`, `ordersLeft`, `size`, `ceiling`, `cost`,
`myCapacity`, `opponentCapacity`, `myScore`, `opponentScore`, `seat`
(seat 0 wins ties), `tiePrioritySeat`, `history` (public record of this
leg), and `rng` - a seeded random stream in [0, 1). Use `state.rng`, never
`Math.random`, or your duels will not replay.

**Add a bot:** define it as above and add it to `BUILTIN_BOTS` in
`game/src/bots.js`. It immediately appears in the Arena, the leaderboard and
the replay. The engine (`game/src/duel-engine.js`), the bot interface
(`game/src/bot-interface.js`) and the log export/import
(`game/src/log-export.js`) need no changes.

## Hand-in program

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` to `/output` and writes `dossier.json` with the vendored
make.fun game library:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT - see `LICENSE`. The vendored `vendor/makefun-game.ts` is make.fun's
game library, included unchanged as the kit requires.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>

Bounty page: https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?ref=jokelord50
