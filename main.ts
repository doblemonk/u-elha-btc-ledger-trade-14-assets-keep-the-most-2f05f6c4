// BTC Ledger bot: slow trend-following, long-only, low turnover.
//
// Idea: the score is final BTC times (1 - worst drawdown), and every trade
// costs 0.3%, so the bot only trades when an altcoin's uptrend against BTC is
// already established and exits fast when it fades. Most of the time it just
// holds BTC. Per asset it watches the close history, buys 20% of total
// holdings when the price sits above its 24-candle average and has risen at
// least 1% over the last 8 candles (2h), and sells everything when the price
// falls 5% under its peak since entry, when 2h momentum turns negative, or
// when the price drops back under its average. After a sell it waits 8 steps
// before re-entering the same asset, so chop cannot whipsaw it.
//
// The bot mirrors its own ledger (BTC balance, positions, pending fills) from
// its own decisions and the candle lines, using the exact rules: an order
// fills at the open of the asset's next candle (the next line exactly 15
// minutes later); if the asset's next line comes later, the order was
// rejected and nothing changed. All prices are BigInt pBTC, no float touches
// a decision, and there is no randomness, so two runs answer identically.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON object per line each way.
//   In:  {"asset":"ETH","t":<close ms>,"open":"...","high":"...","low":"...","close":"...","volume":"0"}
//        Prices are integer strings in pBTC (10^-12 BTC) per whole unit.
//        One line per asset per 15-minute step, in the order ETH, SOL, RAY.
//   Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//        N a whole number 20 to 100. Anything else counts as a hold.
// Read lines until end of input, then exit. Nothing else is written.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const START_PBTC = PBTC;

// Strategy parameters (chosen on the practice window, checked on both halves).
const MA_LEN = 24; // candles in the moving average (6h)
const MOM_FAST = 8; // candles for the fast momentum lookback (2h)
const MOM_SLOW = 8; // candles for the momentum-strength lookback (2h)
const MOM_MIN_BP = 100; // entry needs >= +1.00% over MOM_SLOW candles
const TRAIL_BP = 500; // exit 5.00% under the peak close since entry
const BUY_PCT = 20; // percent of total holdings per entry
const SELL_PCT = 100; // exits always close the whole position
const COOL_STEPS = 8; // steps to wait before re-entering after a sell
const TOTAL_STEPS = 288; // the window is 288 fifteen-minute steps (RULES.txt)

const HOLD_LINE = '{"action":"hold"}\n';

const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;
const valueOf = (qty: bigint, price: bigint): bigint => (qty * price) / PBTC;

interface Pending {
  side: 'buy' | 'sell';
  t: number;
  /** A buy's spend in pBTC, or a sell's quantity in 10^-12 units. */
  amount: bigint;
}

interface AssetState {
  closes: bigint[];
  qty: bigint;
  latest: bigint;
  pending: Pending | null;
  peak: bigint | null;
  coolUntil: number;
}

const assets = new Map<string, AssetState>();
let btc = START_PBTC;
let waitingBuy = 0n;
let t0: number | null = null;

function stateOf(asset: string): AssetState {
  let s = assets.get(asset);
  if (s === undefined) {
    s = { closes: [], qty: 0n, latest: 0n, pending: null, peak: null, coolUntil: -1 };
    assets.set(asset, s);
  }
  return s;
}

/** Total holdings E: BTC balance plus every position at its latest close. */
function equity(): bigint {
  let e = btc;
  for (const s of assets.values()) {
    if (s.qty > 0n && s.latest > 0n) e += valueOf(s.qty, s.latest);
  }
  return e;
}

/**
 * Settle the asset's pending order against this line: it filled at this
 * candle's open when this is the very next step, otherwise it was rejected
 * (the asset had no candle at the next step) and nothing changed.
 */
function settle(s: AssetState, line: { t: number; open: bigint }): void {
  const p = s.pending;
  s.pending = null;
  if (p === null) return;
  if (line.t === p.t + STEP_MS) {
    if (p.side === 'buy') {
      btc -= p.amount;
      s.qty += (afterFee(p.amount) * PBTC) / line.open;
      waitingBuy -= p.amount;
    } else {
      btc += afterFee(valueOf(p.amount, line.open));
      s.qty -= p.amount;
    }
  } else if (p.side === 'buy') {
    waitingBuy -= p.amount;
  }
}

function tryBuy(s: AssetState, t: number, pct: number): string {
  const spend = (equity() * BigInt(pct)) / 100n;
  if (spend <= 0n || spend > btc - waitingBuy) return HOLD_LINE;
  s.pending = { side: 'buy', t, amount: spend };
  waitingBuy += spend;
  return `{"action":"buy","pct":${pct}}\n`;
}

function trySell(s: AssetState, t: number, pct: number, close: bigint): string {
  const selling = s.pending !== null && s.pending.side === 'sell' ? s.pending.amount : 0n;
  const left = s.qty - selling;
  if (left <= 0n) return HOLD_LINE;
  const want = (equity() * BigInt(pct)) / 100n;
  const q = (want * PBTC) / close;
  if (q === 0n) return HOLD_LINE;
  s.pending = { side: 'sell', t, amount: q >= left ? left : q };
  return `{"action":"sell","pct":${pct}}\n`;
}

/** The decision for one candle line. Unparseable lines are answered hold. */
function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD_LINE;
  }
  if (c === null || typeof c !== 'object') return HOLD_LINE;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD_LINE;
  }
  const tNum = t as number;
  if (t0 === null) t0 = tNum;
  const step = Math.floor((tNum - t0) / STEP_MS);
  const s = stateOf(asset);
  const openB = BigInt(open);
  const closeB = BigInt(close);
  settle(s, { t: tNum, open: openB });
  s.latest = closeB;
  s.closes.push(closeB);

  const warm = Math.max(MA_LEN, MOM_SLOW) + 1;
  if (s.closes.length < warm) return HOLD_LINE;
  // An order decided on the last step can never fill (after_end), so hold.
  if (step >= TOTAL_STEPS - 1) return HOLD_LINE;
  const h = s.closes;
  const n = h.length;
  let sum = 0n;
  for (let i = n - MA_LEN; i < n; i++) sum += h[i]!;
  const sma = sum / BigInt(MA_LEN);
  // Momentum in basis points over each lookback, exact integer math.
  const momFast = (closeB * 10000n) / h[n - 1 - MOM_FAST]! - 10000n;
  const momSlow = (closeB * 10000n) / h[n - 1 - MOM_SLOW]! - 10000n;

  const held = s.qty > 0n || (s.pending !== null && s.pending.side === 'buy');
  if (held) {
    s.peak = s.peak === null ? closeB : s.peak > closeB ? s.peak : closeB;
    const trail = (s.peak * BigInt(10000 - TRAIL_BP)) / 10000n;
    if (closeB < trail || momFast < 0n || closeB < sma) {
      s.peak = null;
      s.coolUntil = step + COOL_STEPS;
      return trySell(s, tNum, SELL_PCT, closeB);
    }
    return HOLD_LINE;
  }
  if (step < s.coolUntil) return HOLD_LINE;
  if (closeB > sma && momFast > 0n && momSlow >= BigInt(MOM_MIN_BP)) {
    const d = tryBuy(s, tNum, BUY_PCT);
    if (d !== HOLD_LINE) s.peak = closeB;
    return d;
  }
  return HOLD_LINE;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8; each is
 * answered before the next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in.
  if (!process.stdout.write(decide(line))) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
