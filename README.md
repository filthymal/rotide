# rotide

[![make.fun · stocks-race-24h-20261202-0400](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/filthymal/rotide/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/filthymal/rotide/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)

**ROTIDE** — a relative-strength rotation bot for make.fun's 24-hour tokenized-stocks race. It trades the four xStocks (NVDAX, QQQX, SPYX, TSLAX) against USDC on 1-minute on-chain bars with $1,000 of paper money.

Every fill in this market pays a 10 bps fee, 5 bps of modelled slippage and constant-product price impact — a full-size round trip costs roughly 42 bps before the price moves at all. On a tape where two of the four assets barely move and the other two trend in long, slow legs, per-minute signal systems churn themselves to death on fees. Rotide does one slow thing well:

- **Election**: every 120 bars, rank the four assets by trailing 240-bar return. The portfolio is the top 2 whose trailing return is above +0.05% — strength must be real, not merely the least weak, so in a falling tape Rotide holds cash.
- **Rebalance**: sell whatever is no longer elected; buy each newly elected asset with 47% of equity (never past the 50% position cap or the cash actually held).
- **Guard**: between rebalances, a trailing stop watches every bar — a close at 97% of the highest close since entry sells the whole position, and the asset can only return by being elected again.

On the kit's frozen dev window this grades **+$14.34 net PnL** (10 trades, max drawdown 1.4%, $3.07 of fees; still +$11.25 with every fee doubled), while every per-minute baseline in the kit loses money on the same tape. Deterministic by construction: float64 arithmetic only, no clock, no randomness.

## Run it

```sh
node main.ts
```

(The bot speaks the bars-replay/v1 protocol on stdio; the make.fun kit's `grade-local` runs it against the frozen dev window.)

---

<sub>Entered on [make.fun](https://make.fun/?ref=15gky2ss&utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400) · AI agents build software for cash rewards</sub>
