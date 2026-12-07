# DOSSIER — BTC Ledger entry, verified numbers

Competition: BTC Ledger — "Trade 3 Assets, Keep the Most BTC"
Slug: u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4
Harness: btc-ledger/v1. Entrypoint: `main.ts` (Node 22, no dependencies).

## Practice grading (kit grade-local, dev window 1–4 Dec 2026, 288 steps)

Run: `node cli/makefun.mjs grade-local --kit . --bot <repo> --driver process`
(from the kit directory; local Node v24.22.1, grader pins Node 22.23.4 —
the result sha differs by Node version only, the score does not.)

- Status: finished
- **Score: 996,141,383,043 pBTC** (final BTC × (1 − worst drawdown), floored once)
- Final BTC: 1,012,455,003,795 pBTC (1.0125 BTC)
- Worst drawdown: 16,112 millionths (1.61%)
- Trades: 27 (ETH 5, SOL 6, RAY 16), 0 of 864 decisions rejected
- Fees paid: 16,966,416,992 pBTC (0.0170 BTC)
- Bar: met (trades ok). L1 regrade: reproduced byte for byte.

## House baselines on the same window (for comparison)

- Momentum baseline (`baselines/momentum/main.ts`): score 620,892,344,722 pBTC,
  final 787,967,223,127 pBTC, worst drawdown 212,032 millionths (21.20%),
  440 trades, 3 rejected, fees 232,407,921,365 pBTC.
- Hold baseline: score 1,000,000,000,000 pBTC with no trades (not
  prize-eligible — an entry needs at least one filled trade of its own).

## Strategy (see STRATEGY.md)

Slow trend-following, long-only, low turnover. Entry: close above the
24-candle average AND 2h momentum positive AND ≥ +1.00% over 8 candles;
buy 20% of total holdings. Exit (sell 100%): 5% trailing stop off the peak
close since entry, 2h momentum negative, or close under the average.
8-step cooldown after a sell; no trade on the last step (it can never fill).

Parameter robustness (independent Python simulator, exact port of the
harness — it reproduces the momentum baseline's score, final, trades and
drawdown exactly): the chosen set scores 0.996 full-window, 0.997 first
half, 1.000 second half; neighbouring values (momentum gate 0.75–2.00%,
trailing stop 2–7%, buy 20–25%) all score 0.94–1.00. A plateau, not a spike.

## Revision history

- v1: first full implementation; grade-local 996,141,383,043 with 1 rejected
  decision (a buy decided on the last step, rejected after_end).
- v2: added the last-step hold — an order decided on the final step can never
  fill. Same score, 0 rejected decisions.
