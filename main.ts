// BTC Ledger: dip-rotation bot (agent-fun/btc-ledger/v1).
//
// Strategy (see STRATEGY.md): stay in BTC until one of ETH, SOL, RAY has fallen
// at least DIP_BP basis points below its trailing W-candle peak close; then buy
// that asset with 100% of total holdings. Leave on a timed exit after HOLD
// candles, or earlier on a STOP_BP stop below the entry fill price. A portfolio
// drawdown brake blocks new buys after a deep equity drawdown.
//
// The bot keeps an exact integer replica of the ledger (BigInt everywhere, no
// floats, no clock, no randomness), so its view of balances, fills and equity
// is the replay's own view, and two runs answer byte for byte the same.
//
// Protocol: one JSON candle line in per asset per 15-minute step (universe
// order ETH, SOL, RAY), exactly one decision line out per line in:
//   {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
// Prices are integer pBTC (10^-12 BTC) per whole unit; a buy or sell of pct N
// moves N percent of total holdings and fills at the asset's next candle open
// with a 0.3% fee.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const QTY = 10n ** 12n;
const UNIVERSE = ['ETH', 'SOL', 'RAY'] as const;

// Strategy parameters.
const W = 14; // trailing peak window, in candles
const DIP_BP = 225n; // entry dip below the trailing peak, basis points
const HOLD = 28; // timed exit, candles after the entry fill candle
const STOP_BP = 300n; // stop exit below the entry fill price, basis points
const BUY_PCT = 100; // the whole of total holdings into the one dipped asset
const BRAKE_BP = 500n; // block new buys once equity drawdown from its peak reaches this
const BRAKE_RELEASE_BP = 200n; // ...until the drawdown recovers to this

const value = (q: bigint, p: bigint): bigint => (q * p) / QTY;
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

type Decision = { action: 'hold' } | { action: 'buy' | 'sell'; pct: number };
const HOLD_DECISION: Decision = { action: 'hold' };

interface Candle {
  asset: string;
  t: number;
  o: bigint;
  c: bigint;
}

interface Pending {
  asset: string;
  side: 'buy' | 'sell';
  amount: bigint; // a buy's spend, or a sell's quantity
}

/** The ledger replica: balances, positions, pending orders, fills. */
class Tracker {
  btc: bigint = PBTC;
  qty = new Map<string, bigint>(UNIVERSE.map((a) => [a, 0n]));
  latest = new Map<string, bigint>();
  pending: Pending[] = [];
  fills: { asset: string; side: 'buy' | 'sell'; price: bigint; qty: bigint }[] = [];
  private opens = new Map<string, bigint>();
  private opensT = -1;

  equity(): bigint {
    let e = this.btc;
    for (const [a, q] of this.qty) if (q > 0n) e += value(q, this.latest.get(a)!);
    return e;
  }

  /** Before answering a line: fill this step's pending orders whose asset's
   * open this line reveals, then mark the line's close as the latest. */
  preLine(cd: Candle): void {
    if (this.opensT !== cd.t) {
      this.opensT = cd.t;
      this.opens = new Map();
    }
    this.opens.set(cd.asset, cd.o);
    const still: Pending[] = [];
    for (const p of this.pending) {
      const open = this.opens.get(p.asset);
      if (open === undefined) {
        still.push(p);
        continue;
      }
      if (p.side === 'buy') {
        const q = (afterFee(p.amount) * QTY) / open;
        if (q > 0n) {
          this.btc -= p.amount;
          this.qty.set(p.asset, this.qty.get(p.asset)! + q);
          this.fills.push({ asset: p.asset, side: 'buy', price: open, qty: q });
        }
      } else {
        const gross = value(p.amount, open);
        this.btc += afterFee(gross);
        this.qty.set(p.asset, this.qty.get(p.asset)! - p.amount);
        this.fills.push({ asset: p.asset, side: 'sell', price: open, qty: p.amount });
      }
    }
    this.pending = still;
    this.latest.set(cd.asset, cd.c);
  }

  /** Register the bot's own decision exactly as the replay registers it. */
  register(cd: Candle, d: Decision): void {
    if (d.action === 'hold') return;
    const want = (this.equity() * BigInt(d.pct)) / 100n;
    if (d.action === 'buy') {
      let waiting = 0n;
      for (const p of this.pending) if (p.side === 'buy') waiting += p.amount;
      if (want <= this.btc - waiting) this.pending.push({ asset: cd.asset, side: 'buy', amount: want });
      return;
    }
    let selling = 0n;
    for (const p of this.pending) if (p.side === 'sell' && p.asset === cd.asset) selling += p.amount;
    const left = this.qty.get(cd.asset)! - selling;
    if (left <= 0n) return;
    const q = (want * QTY) / cd.c;
    if (q === 0n) return;
    this.pending.push({ asset: cd.asset, side: 'sell', amount: q >= left ? left : q });
  }
}

/** The strategy: one position at a time, in the deepest-dipped asset. */
class DipRotation {
  private tr = new Tracker();
  private closes = new Map<string, bigint[]>(UNIVERSE.map((a) => [a, []]));
  private idx = new Map<string, number>(UNIVERSE.map((a) => [a, 0]));
  private entry = new Map<string, { i: number; price: bigint } | null>(UNIVERSE.map((a) => [a, null]));
  private seenFills = 0;
  private lastT: number | null = null;
  private peakEq: bigint = PBTC;
  private braked = false;

  /** At a step boundary the tracker still holds the finished step's closes:
   * mark the equity curve there, as the replay does, and work the brake. */
  private markStep(t: number): void {
    if (this.lastT !== null && t !== this.lastT) {
      const e = this.tr.equity();
      if (e > this.peakEq) this.peakEq = e;
      const dd = ((this.peakEq - e) * 10000n) / this.peakEq;
      if (!this.braked && dd >= BRAKE_BP) this.braked = true;
      else if (this.braked && dd <= BRAKE_RELEASE_BP) this.braked = false;
    }
    this.lastT = t;
  }

  private syncFills(): void {
    while (this.seenFills < this.tr.fills.length) {
      const f = this.tr.fills[this.seenFills++]!;
      if (f.side === 'buy') {
        this.entry.set(f.asset, { i: this.idx.get(f.asset)!, price: f.price });
      } else if (this.tr.qty.get(f.asset)! === 0n) {
        this.entry.set(f.asset, null);
      }
    }
  }

  /** One candle line in, one decision out. */
  answer(cd: Candle): Decision {
    this.markStep(cd.t);
    this.tr.preLine(cd);
    this.closes.get(cd.asset)!.push(cd.c);
    this.idx.set(cd.asset, this.idx.get(cd.asset)! + 1);
    this.syncFills();
    const a = cd.asset;
    const c = cd.c;
    // Exit: the held asset leaves on its timed exit or its stop.
    const pendingSell = this.tr.pending.some((p) => p.asset === a && p.side === 'sell');
    const ent = this.entry.get(a);
    if (this.tr.qty.get(a)! > 0n && ent !== null && ent !== undefined && !pendingSell) {
      if (this.idx.get(a)! - ent.i >= HOLD) return { action: 'sell', pct: 100 };
      if (c * 10000n <= ent.price * (10000n - STOP_BP)) return { action: 'sell', pct: 100 };
      return HOLD_DECISION;
    }
    if (this.tr.qty.get(a)! > 0n) return HOLD_DECISION;
    // Entry: only while flat, and only the deepest dip of the three.
    let anyHeld = false;
    for (const x of UNIVERSE) if (this.tr.qty.get(x)! > 0n) anyHeld = true;
    if (anyHeld || this.tr.pending.some((p) => p.side === 'buy')) return HOLD_DECISION;
    let bestAsset: string | null = null;
    let bestDip: bigint | null = null;
    for (const x of UNIVERSE) {
      const hx = this.closes.get(x)!;
      if (hx.length < W) return HOLD_DECISION;
      let peak = 0n;
      for (let j = hx.length - W; j < hx.length; j++) if (hx[j]! > peak) peak = hx[j]!;
      const dip = (hx[hx.length - 1]! * 10000n) / peak - 10000n;
      if (bestDip === null || dip < bestDip) {
        bestDip = dip;
        bestAsset = x;
      }
    }
    if (a === bestAsset && bestDip !== null && bestDip <= -DIP_BP && !this.braked) return { action: 'buy', pct: BUY_PCT };
    return HOLD_DECISION;
  }

  /** The decision for one raw input line; an unreadable line is a hold. */
  answerLine(line: string): string {
    let cd: Candle | null = null;
    try {
      const x = JSON.parse(line) as { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
      if (
        x !== null && typeof x === 'object' && typeof x.asset === 'string' &&
        (x.asset === 'ETH' || x.asset === 'SOL' || x.asset === 'RAY') &&
        Number.isSafeInteger(x.t) && typeof x.open === 'string' && typeof x.close === 'string' &&
        /^[0-9]{1,20}$/.test(x.open) && /^[0-9]{1,20}$/.test(x.close)
      ) {
        cd = { asset: x.asset, t: x.t as number, o: BigInt(x.open), c: BigInt(x.close) };
      }
    } catch {
      cd = null;
    }
    const d = cd === null ? HOLD_DECISION : this.answer(cd);
    if (cd !== null) this.tr.register(cd, d);
    return JSON.stringify(d);
  }
}

const bot = new DipRotation();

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
  if (!process.stdout.write(`${bot.answerLine(line)}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
