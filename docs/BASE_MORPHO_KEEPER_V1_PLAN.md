# Base Morpho Keeper V1 — Build Plan

## Project boundary

This is an isolated development branch, `base-morpho-keeper-v1`, created from `main`. The existing VaultHunter `main` branch is unchanged. This branch is a focused experiment; it does not replace or delete VaultHunter.

## Objective

Build a small, read-only-first liquidation opportunity monitor for Morpho Blue on Base. It should spend no transaction gas during discovery, screening, quoting, or simulation. Live signing and transaction submission are out of scope until the evidence gates below pass and the operator separately authorizes execution.

This is an experiment, not a promised income source. No expected daily earnings are assumed.

## Why Base + Morpho Blue is the first hypothesis

- Public market data reviewed 2026-11-29 reports substantial Morpho Blue activity on Base, including $1.78B borrowed and 18,284 liquidations in the 30 days preceding 2026-11-23. These figures are ecosystem-wide activity, not our bot's accessible profit.
- Morpho maintains an official Blue liquidation bot for Base and Robinhood. Its documented architecture includes borrower discovery, fresh on-chain reads, liquidation sizing, swap quotes, exact transaction simulation, and guarded execution.
- The official bot is explicitly described as a non-competitive ecosystem backstop. Its existence demonstrates a mature reference implementation, not that an independent entrant can win profitable liquidations.
- Its current README requires a Morpho API key, funded signer, deployed Executor contract, and swap venue for production execution. V1 will not assume those are available or free.

## Core operating principle

**No opportunity, no transaction. No verified net profit, no transaction.**

The first releases do not create, sign, or broadcast transactions. RPC reads and off-chain calculations can still be rate-limited or subject to provider terms/costs.

## Scope

### V0 — Read-only market and borrower discovery

1. Verify Base chain ID and Morpho Blue singleton/contract addresses from official sources.
2. Discover listed markets and retain market parameters (loan token, collateral token, oracle, IRM, LLTV).
3. Establish a candidate-borrower discovery path that works without a paid dependency. The public Read API exposes market configuration and per-user positions, but its per-market all-position health endpoint is enterprise/private. Use bounded on-chain event indexing for borrower discovery; record incomplete historical coverage until the indexer catches up.
4. Track candidates and market events with block number/hash and timestamps.
5. Re-read position, market state, oracle and loan-token liquidity at one pinned block.
6. Detect reorgs and reject stale or mixed-block evidence.

### V1 — Correct liquidation math

1. Implement protocol-specific Morpho Blue accrual and liquidation math using official source/SDK references.
2. Match Solidity rounding and virtual-share behavior.
3. Calculate valid repay/seize sizes and check collateral and loan liquidity.
4. Add tests for boundary cases, zero liquidity, stale state, dust, rounding, and invalid market configuration.
5. Do not assume a fixed minimum position size such as $150.

### V2 — Economic screening

1. Request executable quotes only for candidates that pass cheap local checks.
2. Compare multiple swap routes only when available without mandatory paid keys.
3. Calculate conservative net profit after swap fees, price impact, gas, priority/builder fees, flash-loan fees (if used), and a safety margin.
4. Reject candidates below both a configurable net-profit floor and gas-cost margin.
5. Cache quotes with strict age limits and never reuse stale quotes for execution decisions.

### V3 — Simulation-only

1. Encode the exact liquidation and swap call path.
2. Run local/fork simulation at a pinned block.
3. Run a fresh `eth_call` and gas estimate against current state before any future execution review.
4. Record successful, failed, stale, and unprofitable simulations.
5. Keep transaction signing and submission disabled.

### V4 — Execution review (not authorized by this plan)

Execution is a separate milestone requiring:
- Verified positive net results across historical replay and fork tests.
- Contract and dependency security review.
- A dedicated minimal-balance wallet and explicit key-management plan.
- A tested on-chain minimum-profit invariant and flash-loan repayment invariant if flash loans are used.
- A supported transaction relay, fee cap, nonce handling, reorg/finality strategy, and pause controls.
- Explicit user approval after reviewing the risks and required funding.

## Initial risk controls for simulation

These are test defaults, not claims of optimality:
- Minimum net profit floor: $1 equivalent after all modeled costs.
- Net profit / estimated transaction gas cost: at least 5x.
- Maximum quote impact/slippage tolerance: 50 bps (0.5%) initially.
- Pause after 2 consecutive simulated execution failures; pause after 3 within one hour.
- Reject stale oracle, stale quote, mixed-block, missing accounting, insufficient liquidity, or failed simulation evidence.
- Deduplicate by chain + market + borrower + block/state fingerprint.
- No private key or wallet secret in V0–V3.

A simulation failure does not consume transaction gas. A successful simulation does not guarantee that a later transaction will succeed.

## Infrastructure and budget

- Target development cost: $0.
- Use GitHub for source control and tests; do not use GitHub Actions as a dependency given the prior billing limitation.
- Prefer existing Render/Neon resources only after checking their current plan limits and avoiding new paid resources.
- Do not promise continuous 24/7 operation on a free service. First prove the scanner with manual/on-demand runs; verify an actually free scheduler/worker before relying on continuous monitoring.
- No live gas funding is needed for V0–V3. The previously discussed $5 is not a prerequisite to begin.

## Success gates

1. **Data gate:** market and borrower data can be discovered and independently verified on Base.
2. **Math gate:** liquidation eligibility and repay/seize math match official Morpho behavior in tests.
3. **Quote gate:** executable output is available for a meaningful candidate set.
4. **Economics gate:** replayed candidates show positive net profit after conservative costs; report the distribution, not just the best case.
5. **Simulation gate:** exact transaction simulation succeeds for real candidate fixtures and all failures are recorded.
6. **Execution gate:** separate review and explicit authorization; never auto-enable.

If the data or economics gates fail, stop or change the market hypothesis before spending money.

## Reference material reviewed

- Morpho bot repository: https://github.com/morpho-org/morpho-bots
- Official Blue bot README: https://github.com/morpho-org/morpho-bots/blob/main/bots/blue-liquidation/README.md
- Morpho bot and automation documentation: https://docs.morpho.org/developers/ecosystem/bots-and-automations/
- Morpho Blue borrower/liquidation data snapshot (Cred Protocol, 2026-11-23): https://credprotocol.com/data/morpho
- DefiLlama Morpho Blue dashboard: https://defillama.com/protocol/morpho-blue

## Current status

- [x] Isolated branch created from VaultHunter main.
- [x] Existing VaultHunter main left unchanged.
- [x] Initial strategy and safety gates documented.
- [x] Confirm Base chain ID (8453), canonical Morpho Blue singleton (0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb), and public-vs-private API boundary.
- [x] Add Base Morpho market-row validation, public market pagination, and borrower-event decoding primitives (not yet run in CI).
- [ ] Implement bounded candidate discovery and persistence.
- [ ] Add tests and run typecheck/build.
