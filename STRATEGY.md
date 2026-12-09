# Strategy: Dip Rotation

A single-position dip buyer for the BTC Ledger replay. The bot starts in BTC
and stays in BTC until one asset offers a real dip; then it commits the whole
portfolio to that one asset, rides the recovery for a fixed horizon, and goes
back to BTC. It never holds two assets at once and never averages into a
second leg.

## Rules the bot trades by

- **Universe**: ETH, SOL, RAY against BTC, 15-minute candles.
- **Entry** (only while completely flat — no position, no buy still waiting
  to fill): for each asset compute its *dip* — the latest close against the
  highest close of the trailing **14 candles**, in basis points. If the
  deepest of the three dips is at least **225 bp** (2.25%) below its peak,
  buy that asset with **100% of total holdings**. The order fills at the
  asset's next candle open, as every order does.
- **Timed exit**: sell 100% once **28 candles** have passed since the entry
  fill candle. No take-profit: on the practice window, taking profit early
  repeatedly cut the recovery ride and cost far more than it saved.
- **Stop exit**: sell 100% at any close at or below the entry fill price
  minus **300 bp** (3%). On the practice window the stop never fires; it is
  insurance for a final window that keeps falling.
- **Drawdown brake**: the bot marks its equity at every step's closes,
  exactly as the replay's equity curve does. If the drawdown from the peak
  reaches **500 bp** (5%), no new buys are taken until the drawdown recovers
  to **200 bp** (2%). Exits are never blocked. On the practice window the
  worst drawdown is 2.15%, so the brake never engages there; in a mirrored
  (fully inverted) copy of the practice window used as a downtrend stress
  test, the brake plus the stop lift the score from 0.80 to 0.93.

## Why this shape

- The fee is 0.3% a side and every trade must move at least 20% of total
  holdings, so turnover is the enemy: the kit's candle-momentum baseline
  trades 440 times, pays 0.232 BTC of fees and finishes at 0.62. This bot
  trades 12 times on the practice window and pays 0.025 BTC of fees.
- Short-horizon returns in the recorded pool data are mildly mean-reverting
  (a sharp drop is, on average, followed by a bounce), and the deepest dip of
  three assets is a much stronger signal than any one asset's dip: it selects
  the asset that fell furthest relative to its own recent range.
- Concentration beats splitting here: splitting the same signals across two
  or three assets scored 1.05–1.06 against 1.12 concentrated, because the
  deepest-dip asset does most of the recovering.
- The score is final BTC × (1 − worst drawdown), so the strategy is built to
  sit in BTC — the zero-drawdown asset — whenever no dip is on offer.

## Practice-window result (the kit's own grader, `grade-local`)

- **Score: 1,123,016,566,469 pBTC** (final BTC × (1 − worst drawdown))
- Final BTC: 1,147,690,192,224 pBTC (from 1,000,000,000,000)
- Worst drawdown: 21,498 millionths (2.15%)
- Trades: 12 filled (all in RAY on this window), 0 decisions rejected
- Fees paid: 25,424,722,560 pBTC (0.025 BTC)
- Split-window check: first half 0.997, second half 1.115 — the strategy is
  inert, not harmful, when no qualifying dip appears.

For scale: buy-and-hold of the best single asset scores 1.069 on this
window, an equal split of all three 1.054, and the parameters sit on a
plateau (window 12–16, dip 225–250 bp, hold 28 all score 1.12), not on a
single fitted point.

## Implementation notes

- `main.ts` is the whole entry: one file, no imports, erasable TypeScript
  for Node 22. It keeps an exact integer replica of the ledger (BigInt
  balances, quantities, pending orders and fill rules copied from the
  harness's own arithmetic), so the equity and position figures it decides
  on are the replay's own.
- Fully deterministic: no floats in any decision, no clock, no randomness,
  no iteration over unordered state. The kit's grader runs every entry
  twice and requires identical decisions; `grade-local`'s L1 regrade of
  this bot reproduced byte for byte.
- Paper trading only: the bot reads candles and answers decisions; it holds
  no keys and touches no real funds.
