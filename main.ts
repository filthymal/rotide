// ROTIDE — a relative-strength rotation bot for make.fun's 24h stocks race.
//
// The fee schedule writes the strategy: every fill pays 10 bps of fee,
// 5 bps of modelled slippage and constant-product impact against the
// pool's depth, so a full-size round trip costs roughly 42 bps before
// the price moves at all. On a tape where two of the four xStocks barely
// move and the other two trend in long, slow legs, per-minute signal
// systems churn themselves to death on fees. Rotide instead does one
// slow thing well: it holds the two strongest assets and lets the tide
// carry them.
//
// Rules (evaluated on bar closes; orders fill at the next bar's open):
//   - Every 120 bars, rank the four assets (NVDAX, QQQX, SPYX, TSLAX) by
//     their trailing 240-bar return. The desired portfolio is the top 2
//     whose trailing return is above +0.05%: strength must be real, not
//     merely the least weak, so in a falling tape Rotide holds cash.
//   - At a rebalance, sell any held asset that is no longer desired, and
//     buy any desired asset not yet held with 47% of equity (never past
//     the position-weight cap or the cash held; sells of the same reply
//     never fund its buys, so sizing reads the cash actually held).
//   - Between rebalances one guard runs every bar: a trailing stop. If
//     a held asset's close falls to 97% of the highest close since its
//     entry, the whole position is sold. A stopped-out asset can only
//     come back by being elected again at a later rebalance.
//   A refused order is simply re-decided at the next rebalance or the
//   next bar, because every rule reads current state, not a remembered
//   signal.
// Deterministic by construction: float64 + - * / only, no clock, no
// randomness, no I/O beyond the protocol wire (the vendored shim owns it).

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const LOOKBACK_BARS = 240;
const REBALANCE_EVERY = 120;
const TOP_N = 2;
const MIN_TRAILING_RETURN = 0.0005;
const STAKE_FRACTION = 0.47;
const TRAIL_DROP = 0.97;
const MAX_SLIPPAGE_BPS = 100;
const MAX_IMPACT_BPS = 60n;

interface SymbolState {
  closes: number[];
  peakSinceEntry: number;
}

const states = new Map<string, SymbolState>();
let barsSeen = 0;

function symbolState(symbol: string): SymbolState {
  let s = states.get(symbol);
  if (s === undefined) {
    s = { closes: [], peakSinceEntry: 0 };
    states.set(symbol, s);
  }
  return s;
}

function onBatch(state: BarsState, batch: Batch): OrderInput[] {
  const orders: OrderInput[] = [];
  if (state.warmingUp) {
    // Warm-up bars are not part of the raced window; the replay refuses
    // their orders and the rotation clock below counts window bars only.
    return orders;
  }
  barsSeen++;

  const caps = state.hello.caps;
  const heldNow = new Set<string>();
  for (const bar of batch.bars) {
    const s = symbolState(bar.symbol);
    s.closes.push(Number(bar.c));
    if (s.closes.length > LOOKBACK_BARS + 1) s.closes.splice(0, s.closes.length - (LOOKBACK_BARS + 1));
    const held = state.positions.get(bar.symbol);
    if (held !== undefined && held.qty > 0n) {
      heldNow.add(bar.symbol);
      const close = Number(bar.c);
      if (close > s.peakSinceEntry) s.peakSinceEntry = close;
      // The one guard that runs every bar: the trailing stop.
      if (s.peakSinceEntry > 0 && close <= s.peakSinceEntry * TRAIL_DROP) {
        orders.push({ side: 'sell', symbol: bar.symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        s.peakSinceEntry = 0;
      }
    }
  }

  if (barsSeen >= LOOKBACK_BARS && barsSeen % REBALANCE_EVERY === 0) {
    // Rank by trailing return over the closes each symbol has shown.
    const ranked: { symbol: string; ret: number }[] = [];
    for (const bar of batch.bars) {
      const s = symbolState(bar.symbol);
      if (s.closes.length > LOOKBACK_BARS) {
        ranked.push({ symbol: bar.symbol, ret: s.closes[s.closes.length - 1]! / s.closes[0]! - 1 });
      }
    }
    ranked.sort((a, b) => b.ret - a.ret);
    const desired = new Set(
      ranked.slice(0, TOP_N).filter((r) => r.ret > MIN_TRAILING_RETURN).map((r) => r.symbol),
    );

    // Sells first: anything held that the tide has left behind.
    for (const bar of batch.bars) {
      const held = state.positions.get(bar.symbol);
      if (held !== undefined && held.qty > 0n && !desired.has(bar.symbol)) {
        orders.push({ side: 'sell', symbol: bar.symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        symbolState(bar.symbol).peakSinceEntry = 0;
      }
    }

    // Then buys, sized on the cash actually held (this reply's sells do
    // not fund them), each just under half of equity.
    let cashLeft = state.cash;
    for (const r of ranked) {
      if (!desired.has(r.symbol) || heldNow.has(r.symbol)) continue;
      let stake = (state.equity * BigInt(Math.round(STAKE_FRACTION * 10000))) / 10000n;
      const weightCap = (state.equity * BigInt(caps.max_weight_bps)) / 10000n;
      if (stake > weightCap) stake = weightCap;
      if (stake > cashLeft) stake = cashLeft;
      if (stake <= 0n) continue;
      const impact = state.impactBps(r.symbol, stake);
      if (impact !== null && impact > MAX_IMPACT_BPS) continue;
      orders.push({ side: 'buy', symbol: r.symbol, notional_quote_units: stake, max_slippage_bps: MAX_SLIPPAGE_BPS });
      symbolState(r.symbol).peakSinceEntry = state.symbols.get(r.symbol) !== undefined
        ? Number(batch.bars.find((b) => b.symbol === r.symbol)?.c ?? 0)
        : 0;
      cashLeft -= stake;
    }
  }

  return orders.slice(0, state.hello.caps.max_orders_per_bar);
}

await runBars({ onBatch });
