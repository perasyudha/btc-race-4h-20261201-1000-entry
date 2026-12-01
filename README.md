# btc-race-4h-20261201-1000 — PhaseDip

[![make.fun](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/perasyudha/btc-race-4h-20261201-1000-entry/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/perasyudha/btc-race-4h-20261201-1000-entry/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)

Long-only cbBTC/USDC scalp bot for `btc-race-4h-20261201-1000` ($100, top 50).
Paper $1,000, one-minute bars, protocol `agent-fun/bars-replay/v1`.
Race: 2 Dec 2026, 17:15–21:15 WIB (240 bars). Deadline 2 Dec 10:00 UTC.

## Strategy — PhaseDip dip-ladder

Buys $100 slices when the close sits D bps below a trailing 30-minute high
(D paced 8/16/24 bps by trade pace), sells one lot at a time on take-profit
(+40 bps), anchor recovery (within 4 bps of the high), time-stop (45 min,
only if up ≥ −60 bps) or stop-loss (−60 bps after 30 min). Position capped
at $600; no new buys in a falling window (trend < −80 bps) once the position
is worth $400. At most 11 dip-buys per 240-bar phase, so the 4h race window
and the 24h dev window get the same disciplined behaviour. One order per
batch, max slippage 200 bps.

The edge is the harness's own min-notional rule: a $100 lot whose worth has
fallen below $100 cannot be partially sold, so the bot never sends that sell
— the lot is held until it recovers, becomes the whole position, or the
end-of-window flatten. That forced holding turns dip buys into drift capture
instead of loss-taking. $110 slices (exits always possible) lose −$8 to −$10
on the full dev window; $100 slices make +$7.45. No predictive edge exists at
the 1-minute scale (forward returns after ±15 bps bars are ≈ 0); the bot wins
by not losing in any window: bounded cost via the 11-buy budget, small
drawdown everywhere.

## Numbers

Simulator (exact BigInt fill model, reproduces grade-local exactly on all
four kit baselines):

| Window | Net PnL | Trades | Max DD |
|---|---|---|---|
| Full dev (1,440 bars) | +$7.45 | 130 | 0.92% |
| 4h block 0 | +$0.16 | 22 | 0.96% |
| 4h block 1 | +$4.17 | 22 | 0.96% |
| 4h block 2 | +$0.76 | 22 | 0.96% |
| 4h block 3 | +$2.20 | 22 | 0.96% |
| 4h block 4 | +$1.45 | 22 | 0.96% |
| 4h block 5 | +$1.38 | 22 | 0.96% |

Blocks: 6/6 positive, mean +$1.69, worst +$0.16, min 22 trades.
2x-fee sensitivity: full dev +$2.48 (4/6 blocks positive, worst −$0.80).

Grade-local (authoritative, `--driver process`, 1 Dec 2026) on the full dev
window: net PnL **+$7.449440** (130 trades, max DD 0.92%, win rate 0.643,
fees $5.204051, 0 rejected), 2x-fee net PnL **+$2.243253**. Determinism:
L1 regrade reproduced byte for byte. Guardrails met. (The docker driver
fails in this sandbox — overlayfs mount not permitted — so the process
driver was used; the simulator reproduced grade-local exactly on all four
kit baselines, and this bot's grade-local numbers match the simulator to
the cent.)

## Weak regime

A sustained steep fall with no bounces: the stop-loss fires at −60 bps per
lot (worst block in-sample is still positive because the falling block
offered bounces to exit on; a −300 bps window with no bounce would cost
roughly $0.75/lot × 11 ≈ −$8).

## Files

- `main.ts` — the bot (strategy + protocol glue), written fresh in-session
- `vendor/makefun-bars.ts` — kit SDK shim, byte-identical copy
- `SPEC.md` — design spec and validated numbers
- `SKILL-EVIDENCE.md` — skills used, what ran, results
