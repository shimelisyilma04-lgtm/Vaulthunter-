# Base Morpho evidence pipeline

This branch adds a fail-closed, testable evidence-analysis layer. It does not
claim that live Base data has already passed these gates.

## Integrated evidence calculations

- Swap exit: use the route minimum output, not its optimistic quote; reject
  stale/mixed-block quotes, excessive slippage and excessive price impact.
- Net profit: convert conservative loan-token surplus to USD and subtract
  estimated Base L2 gas, Base L1 data fee, builder fee and a safety margin.
  The adapter must provide gas and L1 fees separately and convert both with a
  pinned ETH/USD price.
- Repeatability: deduplicate receipts by transaction hash; count a result only
  when caller attribution, complete gas, swap exit and all evidence flags pass.
  Repeatability requires at least three verified profitable receipts spanning
  two days and two borrowers. This is a reporting threshold, not an income
  guarantee.
- Competition: report whether historical opportunities were detected before
  inclusion, same-block competing liquidators and any verified bot capture.
  Historical activity alone never proves this bot can win.
- $5 feasibility: model wallet-funded L2+L1 gas reserve separately from the
  flash-loaned repayment principal. The gate fails unless flash liquidity is
  actually verified and the required reserve fits both the $5 ceiling and
  available wallet balance.

## Adapter boundary

The module src/evidence/analysis.ts is pure calculation and aggregation.
It intentionally does not invent swap quotes, token USD prices, historical
receipts, RPC traces, flash-loan availability or transaction capture data.
Those must be supplied by real, pinned-block Base adapters. Missing data must
remain incomplete, not be replaced with zero or inferred from market volume.

A DEX quote adapter must return executable route output, minimum output,
pool fees, impact, quote block and quote age. A historical receipt adapter
must verify the Morpho Liquidate caller, ERC-20 transfer recipient/amount,
full gasUsed * effectiveGasPrice plus Base L1 fee, and a conservative
collateral exit quote. If sender attribution is ambiguous, reject the row.

## Run

    npm test
    npm run typecheck

No transaction signing, broadcasting, or private-key support is added. No $5
should be deposited until real Base receipts pass every evidence gate.
