# btc-ledger

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/HU123456-pro/btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/HU123456-pro/btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A dip-rotation trading bot for make.fun's BTC Ledger bounty. It holds BTC until one of ETH, SOL or RAY falls at least 2.25% below its trailing 14-candle peak, buys that asset with the whole portfolio, and leaves on a 28-candle timed exit, a 3% stop, or a portfolio drawdown brake. On the kit's practice window it scores 1,123,016,566,469 pBTC (final 1.148 BTC, worst drawdown 2.15%, 12 trades). See STRATEGY.md for the full rules and reasoning.

## Run it

```sh
node main.ts < candles.ndjson
```

The bot reads one BTC-quoted 15-minute candle per line on stdin (agent-fun/btc-ledger/v1) and answers exactly one decision line per candle on stdout. It is a single dependency-free TypeScript file for Node 22.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
