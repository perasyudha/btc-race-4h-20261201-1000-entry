# Spec: btc-race-4h-20261201-1000 v1 — "Dip-Ladder" mean-reversion scalp bot — V1

## Objective
Build a long-only cbBTC/USDC scalp bot (main.ts, Node 22) for make.fun bounty
`btc-race-4h-20261201-1000` ($100, top 50 paid, deadline 2026-12-02T10:00:00Z,
race 2 Dec 17:15–21:15 WIB, 240 bars). The bot must (a) pass the dev gate
(net PnL > $0 on the frozen 24h dev window, 1,440 bars), (b) meet race
guardrails on any 4h window (≥20 trades, max DD ≤ 25%), and (c) maximize
expected race-window net PnL. Target: top 50 (payline in the prior race in
this family was −$0.84; rank 1 was +$6.45). Aim: rank 1, never the payline.

## Assumptions
1. Race window regime is unknown; dev window (+290 bps, rising) does NOT
   predict it (prior race: dev +$6.54 → race −$11.00). Design for robustness
   across regimes, not max dev PnL.
2. Round-trip cost ≈ 15 bps on $100 slices (≈26–38 bps full-size $1,000,
   because price impact scales with size: median depth ~$755k → $1,000 buy
   ≈ 13 bps impact, $100 buy ≈ 1.3 bps). Trade in $100–$200 slices.
3. 1-min log-returns have positive lag-1 autocorrelation (+0.11) — pure
   1-min mean reversion is weak; dips of 25+ bps over 10 min revert only
   ~+4 bps on average over the next 10 min. Edge must come from catching
   30–50 bps swings (per-block range 135–224 bps), not from 5-min noise.
4. All top 10 of the prior race were dip-buy / pullback scalps, DD ≤ 1.14%,
   20–75 trades. That is the winning pattern to copy, with a fresh mechanism.

## Tech stack
- TypeScript, Node 22 erasable syntax, stdlib only + kit SDK shim copied
  byte-identical under vendor/ (exempt from authorship counts).
- Protocol agent-fun/bars-replay/v1 via the SDK shim (`runBars`).
- No network, no clock, no randomness (seed from hello.seed if ever needed),
  deterministic: same bars → same orders, byte-identical action logs.

## Commands
- Grade (authoritative, full dev): `node cli/makefun.mjs grade-local --kit <kit> --bot <repo> --driver docker`
- Slice validation: `python3 /tmp/btc4h-sim.py --strategy dip-ladder --window <start>:<end>` (offline replay, exact fill model from harness sim/bars/engine.ts)
- Determinism: grade-local runs the bot twice and compares action logs.

## Project structure (entry repo ~/workspace/makefun/btc-race-4h-20261201-1000-entry/)
```
main.ts            → bot entrypoint (strategy + protocol glue)
vendor/makefun-bars.ts → kit SDK shim, byte-identical copy
LICENSE            → MIT
.makefun/owner.json → {"wallet": "3UhtVPtVejPMsRxbo4JnYTW3QRNEPeVJwCgqctbEeSui"}
README.md          → 3 live make.fun badges + strategy summary
SKILL-EVIDENCE.md  → skill + what ran + result
SPEC.md            → this spec (kept in repo)
```

## Strategy design (FINAL) — "PhaseDip" dip-ladder with per-phase buy budget
Mechanism family: mean-reversion pullback scalp, FRESH vs prior v3 (EMA fade +
phase-split ratchet). Validated across 12 grid rounds (grids 1–12, /tmp/btc4h-grid*.py).
- Anchor: trailing 30-min rolling high (max close of last 30 bars).
- Buy $100 when close is D bps below the anchor (D paced: 8 bps when behind
  trade pace, 16 bps on pace, 24 bps when ahead) AND cash ≥ $100.
  Position cap $600; trend gate: no new buy while the window trend from the
  first close is < −80 bps AND the position is already worth ≥ $400.
- Buy budget: at most 11 dip-buys per 240-bar phase (phase = seq // 240).
  The pace target (26 filled trades by bar 220) is phase-relative, so a
  240-bar race window behaves identically in any phase, and the 1,440-bar
  dev window keeps working instead of going flat after the first 11 buys.
- Sell one lot (FIFO, oldest first) when: it is up ≥ 40 bps over its fill
  price, or the close has recovered to within 4 bps of the anchor, or it is
  ≥ 45 min old and up ≥ −60 bps, or it is ≥ 30 min old and down ≥ 60 bps.
- Min-notional discipline (the mechanism's core): a $100 lot whose worth has
  fallen below $100 CANNOT be partially sold under the harness rules, so the
  bot never sends that sell — the lot is held until it recovers above $100
  or becomes the whole position (emptying a position is exempt) or the
  end-of-window flatten. This forced holding is what makes the strategy
  positive in all six 4h blocks: $110 slices (exits always possible) lose
  −$8 to −$10 on the full dev; $100 slices make +$7.45. The effect is a
  property of the harness's own min-notional rule, not a simulator artifact
  (the simulator reproduces grade-local exactly on all four baselines).
- max_slippage_bps 200 on every order. One order per batch max.
- All arithmetic in bigint; bps ratios use floor division (Python `//`
  semantics) so the TS bot matches the simulator bit-for-bit.

## Validated numbers (offline simulator, exact fill model; grade-local to confirm)
FINAL (cap 11, TP 40): full dev +$7.45 (130 trades, DD 0.92%).
4h blocks (fresh instance per block, 240 bars each): B0 +$0.16/22t,
B1 +$4.17/22t, B2 +$0.76/22t, B3 +$2.20/22t, B4 +$1.45/22t, B5 +$1.38/22t —
6/6 positive, mean +$1.69, worst +$0.16, min 22 trades, max DD 0.96%.
2x-fee sensitivity: full dev +$2.24 grade-local (+$2.48 in the simulator,
which doubles only the fee where grade-local doubles fee and slippage),
4/6 blocks positive, worst −$0.80.
Weak regime: a sustained steep fall with no bounces — the stop-loss fires at
−60 bps per lot (worst block in-sample is still positive because the falling
block B0 offered bounces to exit on; a −300 bps window with no bounce would
cost roughly $0.75/lot × 11 ≈ −$8). No predictive edge exists at the 1-min
scale (corrected tail stats: forward returns after ±15 bps bars are ≈ 0);
the strategy's edge is drift capture via forced holding + tiny bounce exits,
bounded cost via the 11-buy budget.

## Testing strategy
- Offline simulator (exact BigInt fill model from harness source):
  full 24h dev + 6 disjoint 4h blocks + 2x-fee sensitivity per window.
  Report net PnL, trades, max DD per window.
- grade-local (process driver; docker driver fails on overlayfs in this
  sandbox) on the full dev window: authoritative dev PnL, determinism
  byte-identical 2x. The simulator reproduced grade-local exactly on all
  four baselines (ema-cross −$74.32, rsi-bollinger −$13.57, momentum +$19.38,
  buy-and-hold +$25.32), so the simulator's per-block numbers are trusted.
- Acceptance: dev PnL > $0; positive in ≥4 of 6 blocks (achieved 6/6);
  DD ≤ 5% on every block (achieved ≤0.96%); ≥20 trades on every 4h block
  (achieved 22); 2x-fee PnL > −$2 on the full dev (achieved +$2.48).

## Boundaries
- Always: read RULES.txt + competition.yaml in full first; validate on ≥3
  disjoint 4h windows before handover; one directed change per iteration.
- Ask first: (n/a — autonomous build; parent submits) any change to the
  mechanism family after v1 ships.
- Never: copy files into the entry (write fresh in-session; own prior v3
  may be READ for reference only); submit / bundle / makefun final;
  trust a single window's PnL; trade on wall-clock / network / env.

## Success criteria
- [ ] grade-local full dev: net PnL > $0, trades ≥ 20, DD ≤ 25%
- [ ] ≥4 of 6 disjoint 4h blocks positive, DD ≤ 5% each, ≥20 trades each
- [ ] Determinism: two grade-local runs byte-identical action logs
- [ ] SKILL-EVIDENCE.md lists every skill read in full + what ran + result
- [ ] Handover note: repo path + commit + per-window numbers + weak regime

## Out of scope (deferred)
- Trend-following variant (prior family, failed in the live race) — only if
  dip-ladder fails validation AND a fresh trend mechanism is justified by data.
- Multi-asset / leverage / shorting — ruled out by the competition (long only).
- Live-race monitoring — parent-owned after submit.
