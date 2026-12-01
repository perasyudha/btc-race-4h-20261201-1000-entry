# SKILL-EVIDENCE — btc-race-4h-20261201-1000 v1 (PhaseDip)

Every skill below was read IN FULL, top to bottom, before the work it
governs. No proof = not used. Files: entry repo
`~/workspace/makefun/btc-race-4h-20261201-1000-entry/`; simulator and grids
in `/tmp/btc4h-*.py`; spec in `SPEC.md`.

## addyosmani skills (first, in order)

### spec-driven-development
- Ran: wrote `~/workspace/makefun/btc-race-4h-20261201-1000-spec.md` BEFORE
  any strategy code, with objective, assumptions, tech stack, strategy
  design, testing strategy, acceptance criteria, boundaries. The spec was
  updated to the final design after validation (PhaseDip, cap 11, TP 40)
  and copied into the repo as `SPEC.md`.
- Result: the implementation follows the spec's acceptance bar (dev > $0,
  ≥4/6 blocks positive, DD ≤ 5%, ≥20 trades/block, 2x-fee > −$2) — all met,
  6/6 blocks positive.

### incremental-implementation
- Ran: built in small verified steps — (1) exact-fill simulator, validated
  against grade-local on 4 baselines (exact match); (2) data analysis
  (regime splits, dip stats); (3) strategy search in 12 grid rounds, one
  change at a time; (4) TS port of the winning design; (5) grade-local
  verification (matched the simulator to the cent); (6) one review-driven
  fix (warmup robustness) + re-grade (numbers unchanged).
- Result: each step was verified before the next started; no step was built
  on an unverified assumption.

### debugging-and-error-recovery
- Ran: (a) tail-stats indexing bug — the first "after a big bar" table
  showed ±17–21 bps continuation, which was the trigger bar leaking into
  the forward window; found by cross-checking against the bucket table,
  rewrote the measurement (`/tmp/btc4h-tail2.py`), corrected stats ≈ 0
  forward return — this killed the 1-bar momentum idea and shaped the
  final design. (b) Grid 7 assertion failure (sub-$100 partial sell) —
  traced to the harness min-notional rule, fixed the exit logic to sell
  all scalp lots together or hold. (c) Grid 4/5 catastrophic churn
  (−$33) — root-caused to whole-position dumps + immediate re-buys, which
  led to the correct fix (bigger slices were tried and rejected; the phase
  buy budget was the answer).
- Result: every failure was analyzed to its mechanism before the next
  attempt; no failure was retried unchanged.

### code-review-and-quality
- Ran: line-by-line review of `main.ts` against the validated Python
  simulator before handover — fill semantics (fills from `batch.fills`,
  born = fill bar), floor division for bps ratios (TS `/` truncates,
  Python `//` floors — implemented `floorDiv`), phase/pace arithmetic
  (float, same IEEE doubles), exit order (FIFO, one sell per batch),
  client-id uniqueness, determinism (no clock/network/random/env).
  One fix found in review: phase/pace used raw `seq`, which would shift
  if the race window opens with warm-up bars — changed to scored seq
  (`seq - warmupBars`), warm-up bars seed the anchor only.
- Result: re-graded after the fix — identical numbers (+$7.449440, 130
  trades, DD 0.92%, action-log sha unchanged, L1 regrade byte-for-byte).

### git-workflow-and-versioning
- Ran: fresh git repo in the entry dir, wallet identity
  (`3UhtVPtVejPMsRxbo4JnYTW3QRNEPeVJwCgqctbEeSui`) matching the prior v3
  entry, atomic commits per slice (bot+shim, license+owner, docs).
- Result: clean history, no copied-in files (only the kit SDK shim, the
  exempt byte-identical copy, sha256-verified).

## Quant / backtesting skills

### backtest-expert
- Ran: validation on 6 disjoint 4h windows + full 24h dev, positive in the
  majority required (achieved 6/6), 2x-fee stress per window, max-DD per
  window, trade-count guardrail per window. Applied the hard lesson from
  the prior race (dev +$6.54 → race −$11.00): never trust one window.
- Result: FINAL full dev +$7.45 (130 trades, DD 0.92%); blocks 6/6
  positive, mean +$1.69, worst +$0.16, min 22 trades, max DD 0.96%.

### backtesting-frameworks (+ references/details.md)
- Ran: built an offline simulator (`/tmp/btc4h_sim.py`) implementing the
  harness fill model exactly from `harness-src.tar.gz` (BigInt arithmetic,
  fee 4 bps + slip 2 bps + constant-product impact, 1-bar fill latency,
  max-slippage checks, min-notional rules, end-of-window flatten).
  Validated it by reproducing grade-local EXACTLY on all four kit
  baselines: ema-cross −$74.32 (56 trades, DD 7.99%), rsi-bollinger
  −$13.57 (14, 1.90%), momentum +$19.38 (1, 3.31%), buy-and-hold +$25.32
  (1, 3.31%). Determinism: grade-local runs the bot twice; logs matched
  byte for byte.
- Result: the simulator's numbers for the final bot matched grade-local
  to the cent (+$7.449440, 130 trades, DD 0.92%), so the per-block numbers
  (which grade-local cannot produce) are trusted.

### crypto-regime-analyzer
- Ran: per-4h-block regime splits — returns (−17.9 to +174.3 bps), ranges
  (135–224 bps), flat-bar share (5–47/block), mean |1m ret| (3.47–7.83
  bps), dip quality per block (B0 worst: 29% reach +30 bps; B4/B5 100%).
  Dip-reversion by regime: dips in downtrends revert BETTER (+48.3 mean)
  than in uptrends (+24.4) — counterintuitive, and it killed the planned
  "don't buy in downtrends" regime gate (grid 2 showed trend gates hurt).
- Result: no regime gate in the final design; the trend gate is only a
  position-size guard (stop buying past $400 when trend < −80 bps).

## make.fun skill

### makefun-bounties
- Ran: read the task file, builder brief, decision record, RULES.txt (426
  lines) and competition.yaml (551 lines) in full before building; quota
  verified live (can_submit=true, day cap 6/6, hard limit 40/40); dev gate
  and race guardrails applied on every window; grade-local with the
  process driver (docker driver fails on overlayfs in this sandbox);
  BUILD ONLY — no submit, no bundle, no `makefun final` (parent submits).
- Result: entry repo complete (main.ts, vendor shim, LICENSE MIT,
  .makefun/owner.json, README with the 3 live badges, SPEC.md,
  SKILL-EVIDENCE.md); grade-local +$7.449440, guardrails met,
  determinism byte-identical.

## Mechanism families tried (in order)
1. Dip-Ladder v1 (uncapped): full +$3.60, blocks 4/6, worst −$6.71 —
   profit was an artifact of stuck $100 lots riding the rising day.
2. Whole-position exit (grids 4–5): full −$33 — churn; rejected.
3. CoreDip (explicit core + scalps, grids 7–8): dev gate failed at
   core $400 (−$4.92) or guardrail failed at core $500–600 (11–17 trades)
   — rejected.
4. PhaseDip (phase buy budget, grids 9–12): FINAL — full +$7.45,
   blocks 6/6, worst +$0.16, min 22 trades, 2x-fee +$2.24.
