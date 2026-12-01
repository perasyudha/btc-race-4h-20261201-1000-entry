// PhaseDip — dip-ladder pullback scalp for btc-race-4h-20261201-1000.
//
// Long-only cbBTC/USDC, $1,000 paper, 1-minute bars, protocol
// agent-fun/bars-replay/v1. Buys $100 slices when the close sits D bps
// below a trailing 30-minute high, sells one lot at a time on take-profit /
// anchor-recovery / time-stop / stop-loss, and budgets at most 11 dip-buys
// per 240-bar phase so a 4-hour race window and the 24-hour dev window both
// get the same disciplined behaviour.
//
// Why $100 slices: a lot whose worth has fallen below $100 cannot be
// partially sold under the harness rules, so the bot never sends that sell
// and the lot is held until it recovers above $100, becomes the whole
// position (emptying is exempt), or the end-of-window flatten. That forced
// holding is the mechanism's edge: it turns dip buys into drift capture
// instead of loss-taking. $110 slices (exits always possible) lose
// -$8..-$10 on the full dev window; $100 slices make +$7.45.
//
// Validated (offline simulator, exact BigInt fill model, grade-local to
// confirm): full dev +$7.45 (130 trades, DD 0.92%); six disjoint 4h blocks
// +$0.16 / +$4.17 / +$0.76 / +$2.20 / +$1.45 / +$1.38 (22 trades each,
// max DD 0.96%) — 6/6 positive; 2x-fee full dev +$2.24 (grade-local;
// simulator +$2.48 — the sim's 2x-fee doubles only the fee, grade-local's
// doubles fee and slippage; both clear the > -$2 bar comfortably).
// Weak regime: a sustained steep fall with no bounces — the stop-loss fires
// at -60 bps per lot.
//
// Deterministic: no clock, no network, no randomness, no environment.
// All state comes from bars and fills. bps ratios use floor division so the
// bot matches the offline simulator exactly.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// --- strategy parameters (validated by grid search, see SPEC.md) ---
const ANCHOR_N = 30; // trailing high window, bars
const DIP_LO = 8; // dip threshold (bps) when behind trade pace
const DIP_MID = 16; // dip threshold (bps) on pace
const DIP_HI = 24; // dip threshold (bps) when ahead of trade pace
const TAKE_PROFIT = 40; // sell a lot up >= 40 bps over its fill price
const RECOVER_BPS = 4; // sell when close is within 4 bps of the anchor
const TIME_STOP = 45; // bars held before the time stop can fire
const TIME_STOP_MIN_UP = -60; // time stop only if the lot is up >= -60 bps
const STOP_AGE = 30; // bars held before the stop-loss can fire
const STOP_LOSS = 60; // stop-loss at -60 bps
const SLICE = 100_000_000n; // $100 per dip buy (quote units, 6 decimals)
const POS_CAP = 600_000_000n; // $600 max position worth
const TREND_CAP = -80; // window trend (bps) below which buying stops...
const TREND_CAP_WORTH = 400_000_000n; // ...once the position is worth $400
const PACE_TARGET = 26; // filled trades wanted by bar 220 of each phase
const PACE_BY = 220;
const BUY_CAP = 11; // dip-buys per 240-bar phase, at most
const PHASE = 240; // bars per phase (the race-window length)
const MAX_SLIPPAGE_BPS = 200;
const MIN_NOTIONAL = 100_000_000n; // $100: harness minimum for a partial sell

/** Floor division for bigints (Python `//` semantics): TS `/` truncates
 *  toward zero, which differs from floor for negative numerators. */
function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  if (a % b !== 0n && a < 0n) return q - 1n;
  return q;
}

/** bps change of `now` vs `base`: floor((now - base) * 10000 / base). */
function bps(now: bigint, base: bigint): bigint {
  return floorDiv((now - base) * 10_000n, base);
}

interface Lot {
  qty: bigint;
  fillPrice: bigint;
  born: number; // batch seq the fill arrived on
}

const lots: Lot[] = [];
const closes: bigint[] = [];
let firstClose: bigint | null = null;
let phase = -1;
let phaseBuys = 0;
let phaseFilled = 0;

function syncPhase(seq: number): void {
  const ph = Math.floor(seq / PHASE);
  if (ph !== phase) {
    phase = ph;
    phaseBuys = 0;
    phaseFilled = 0;
  }
}

/** Fold this batch's fills into the lot book (filled only). `sseq` is the
 *  scored-window seq (raw seq minus any warm-up bars), so phases align to
 *  the scored window even if the contest opens with a warm-up. */
function applyFills(batch: Batch, sseq: number): void {
  syncPhase(sseq);
  for (const f of batch.fills) {
    if (f.status !== 'filled') continue;
    const qty = BigInt(f.qty);
    if (f.side === 'buy') {
      lots.push({ qty, fillPrice: BigInt(f.price), born: batch.seq });
      phaseBuys += 1;
      phaseFilled += 1;
    } else {
      let rem = qty;
      while (rem > 0n && lots.length > 0) {
        const head = lots[0]!;
        if (head.qty <= rem) {
          rem -= head.qty;
          lots.shift();
        } else {
          head.qty -= rem;
          rem = 0n;
        }
      }
      phaseFilled += 1;
    }
  }
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const close = state.close(SYMBOL);
    if (close === null) return [];
    closes.push(close);
    // Warm-up bars seed the anchor only; never trade on them, and the
    // trend gate's reference is the first SCORED bar's close.
    if (state.warmingUp) return [];
    if (firstClose === null) firstClose = close;
    // Scored-window seq: raw seq minus warm-up bars (0 without a warm-up,
    // so this is the identity on the dev window as graded).
    const sseq = batch.seq - state.warmupBars;
    syncPhase(sseq);
    applyFills(batch, sseq);

    // Anchor: max close of the last ANCHOR_N bars, current bar included.
    let anchor = closes[closes.length - 1]!;
    const from = closes.length > ANCHOR_N ? closes.length - ANCHOR_N : 0;
    for (let i = from; i < closes.length; i++) {
      if (closes[i]! > anchor) anchor = closes[i]!;
    }

    // Pace (phase-relative, float like the offline simulator): how many
    // filled trades this phase should have by now. Uses the scored seq so
    // a warm-up does not shift the phase grid.
    const rel = ((sseq % PHASE) + PHASE) % PHASE;
    const expected = (rel * PACE_TARGET) / PACE_BY;
    const behind = expected - phaseFilled;
    const dipThr = behind > 2 ? DIP_LO : behind < -3 ? DIP_HI : DIP_MID;

    // Exits: oldest lot first, at most one sell per batch.
    const totalQty = lots.reduce((s, l) => s + l.qty, 0n);
    for (const lot of lots) {
      const age = batch.seq - lot.born;
      const up = bps(close, lot.fillPrice);
      const rec = bps(close, anchor);
      const worth = state.value(SYMBOL, lot.qty, close);
      const fire =
        up >= BigInt(TAKE_PROFIT) ||
        rec >= BigInt(-RECOVER_BPS) ||
        (age >= TIME_STOP && up >= BigInt(TIME_STOP_MIN_UP)) ||
        (age >= STOP_AGE && up <= BigInt(-STOP_LOSS));
      if (!fire) continue;
      // A partial sell below $100 is rejected by the harness; never send it.
      // Selling the whole position is exempt, so a lone lot may still exit.
      if (worth >= MIN_NOTIONAL || lot.qty === totalQty) {
        return [{ side: 'sell', symbol: SYMBOL, qty: lot.qty, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `s${batch.seq}` }];
      }
      // Lot too small to sell alone: hold it (it may recover, become the
      // whole position, or ride to the flatten) and check the next lot.
    }

    // Entries: one $100 dip buy per batch, at most.
    if (phaseBuys >= BUY_CAP) return [];
    if (state.cash < SLICE) return [];
    const heldQty = state.positions.get(SYMBOL)?.qty ?? 0n;
    const posWorth = state.value(SYMBOL, heldQty, close);
    if (posWorth >= POS_CAP) return [];
    const trend = bps(close, firstClose);
    if (trend < BigInt(TREND_CAP) && posWorth >= TREND_CAP_WORTH) return [];
    const dip = bps(close, anchor);
    if (dip <= BigInt(-dipThr)) {
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: SLICE, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: `b${batch.seq}` }];
    }
    return [];
  },
});
