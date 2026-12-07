# STRATEGY.md — how the bot decides

## Goal

The score is `final BTC × (1 − worst drawdown)`, and every trade costs 0.3%.
So the bot trades rarely, only when an uptrend is already established, and
exits fast when it fades. Most of the time it simply holds BTC.

## Rules

The bot starts with 1 BTC and trades ETH, SOL and RAY against BTC, long-only.
It mirrors its own ledger (BTC balance, positions, pending fills) from its own
decisions and the candle lines, using the harness rules exactly: an order
fills at the open of the asset's next candle; if the asset's next line comes
later than 15 minutes after the decision, the order was rejected and nothing
changed. All prices are BigInt pBTC (10^-12 BTC); no float touches a decision
and there is no randomness, so two runs answer identically.

Per asset, on each candle line:

1. **Warm-up.** No trades until 25 closes have been seen (the moving average
   needs 24 closes plus one lookback candle).
2. **Entry.** Buy 20% of total holdings when all of these hold:
   - close is above the 24-candle simple moving average (6h trend up),
   - 2h momentum is positive (close above the close 8 candles ago),
   - 2h momentum is at least +1.00% (a real move, not chop noise),
   - the asset is not already held and its post-sell cooldown has expired.
3. **Exit.** Sell 100% of the position when any of these holds:
   - close falls 5% under the highest close since entry (trailing stop),
   - 2h momentum turns negative,
   - close falls back under the 24-candle average.
4. **Cooldown.** After a sell, the asset cannot be re-entered for 8 steps
   (2h), so chop cannot whipsaw it into repeated round trips.
5. **Last step.** No trade is decided on the final step: an order decided
   there can never fill.

## Why these parameters

They were picked on the practice window (1–4 Dec 2026, 288 steps) and checked
on both halves of it: the chosen set scores 0.996 on the full window, 0.997
on the first half and 1.000 on the second half, with 27 trades and a 1.61%
worst drawdown. Neighbouring parameter values (momentum gate 0.75–2.00%,
trailing stop 2–7%, buy size 20–25%) all score 0.94–1.00 on the full window,
so the behaviour is a plateau, not a fitted spike. The house 1-candle
momentum baseline scores 0.621 on the same window with 440 trades: its fees
alone cost ~0.23 BTC.

## What it does not do

- No shorts, no leverage, no prediction of the next candle: every signal is
  computed from closes already seen.
- No network, no files, no environment: the entrypoint is one self-contained
  `main.ts`, run as `node main.ts`.
