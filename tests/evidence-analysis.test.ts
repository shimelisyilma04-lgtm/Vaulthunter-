import { describe, expect, it } from "vitest";
import {
  USD_WAD,
  evaluateFiveDollarCapital,
  evaluateTradeEconomics,
  summarizeCompetition,
  summarizeRepeatability
} from "../src/evidence/analysis.js";

const swap = {
  amountIn: 1_000_000n,
  quotedAmountOut: 1_100_000n,
  minimumAmountOut: 1_094_500n,
  fairAmountOut: 1_110_000n,
  quoteBlock: 100,
  observedBlock: 100,
  quoteAgeBlocks: 0,
  maxQuoteAgeBlocks: 1,
  route: "fixture-route",
  poolFeeBps: 5,
  priceImpactBps: 90,
  slippageBps: 50
};

describe("Base Morpho evidence economics", () => {
  it("uses minimum swap output and subtracts repayment, flash fee, gas and margin", () => {
    const result = evaluateTradeEconomics({
      collateralAmount: 1_000_000n,
      loanTokenDecimals: 6,
      loanTokenUsdPriceWad: USD_WAD,
      debtRepaymentAmount: 1_000_000n,
      flashLoanFeeAmount: 1_000n,
      swap,
      gasCostUsdWad: 10n ** 15n,
      builderFeeUsdWad: 0n,
      safetyMarginUsdWad: 10n ** 15n,
      minimumNetProfitUsdWad: 1n,
      minimumGasMultipleWad: 0n,
      maximumSlippageBps: 50,
      maximumPriceImpactBps: 100
    });
    expect(result.conservativeSwapOutput).toBe(1_094_500n);
    expect(result.surplusLoanToken).toBe(93_500n);
    expect(result.profitable).toBe(true);
  });

  it("rejects stale or mismatched quotes and high slippage", () => {
    const result = evaluateTradeEconomics({
      collateralAmount: 1_000_000n,
      loanTokenDecimals: 6,
      loanTokenUsdPriceWad: USD_WAD,
      debtRepaymentAmount: 1n,
      flashLoanFeeAmount: 0n,
      swap: { ...swap, quoteBlock: 99, slippageBps: 200 },
      gasCostUsdWad: 0n,
      builderFeeUsdWad: 0n,
      safetyMarginUsdWad: 0n,
      minimumNetProfitUsdWad: 0n,
      minimumGasMultipleWad: 0n,
      maximumSlippageBps: 50,
      maximumPriceImpactBps: 100
    });
    expect(result.quoteValid).toBe(false);
    expect(result.profitable).toBe(false);
    expect(result.reasons).toContain("quote_block_mismatch");
    expect(result.reasons).toContain("slippage_above_limit");
  });

  it("checks a $5 wallet reserve separately from flash-loaned principal", () => {
    const result = evaluateFiveDollarCapital({
      walletBalanceUsdWad: 5n * USD_WAD,
      walletCapUsdWad: 5n * USD_WAD,
      estimatedL2GasWei: 100_000_000_000_000n,
      estimatedL1FeeWei: 50_000_000_000_000n,
      ethUsdPriceWad: 3_000n * USD_WAD,
      gasReserveMultiplierBps: 15_000,
      flashLoanAvailable: true,
      flashLoanPrincipalUsdWad: 100n * USD_WAD,
      flashLoanFeeUsdWad: 1n * 10n ** 16n
    });
    expect(result.feasible).toBe(true);
    expect(result.requiredWalletUsdWad).toBeLessThan(5n * USD_WAD);
  });

  it("does not claim $5 feasibility without verified flash liquidity", () => {
    const result = evaluateFiveDollarCapital({
      walletBalanceUsdWad: 5n * USD_WAD,
      walletCapUsdWad: 5n * USD_WAD,
      estimatedL2GasWei: 1n,
      estimatedL1FeeWei: 1n,
      ethUsdPriceWad: 3_000n * USD_WAD,
      gasReserveMultiplierBps: 15_000,
      flashLoanAvailable: false,
      flashLoanPrincipalUsdWad: 100n * USD_WAD,
      flashLoanFeeUsdWad: 0n
    });
    expect(result.feasible).toBe(false);
    expect(result.reasons).toContain("flash_liquidity_not_verified_full_principal_required");
  });
});

describe("historical repeatability and competition evidence", () => {
  const rows = [1, 2, 3].map((n) => ({
    chainId: 8453,
    marketId: "0xmarket",
    borrower: "0xborrower" + n,
    liquidationTxHash: "0xhash" + n,
    blockNumber: 100 + n,
    timestamp: 1_800_000_000 + n * 86_400,
    netProfitUsdWad: (2n * USD_WAD).toString(),
    evidenceComplete: true,
    callerAttributionVerified: true,
    gasComplete: true,
    swapExitVerified: true
  }));

  it("requires multiple verified profitable borrowers and days", () => {
    const result = summarizeRepeatability(rows);
    expect(result.profitableVerified).toBe(3);
    expect(result.uniqueProfitableBorrowers).toBe(3);
    expect(result.repeatabilityEstablished).toBe(true);
  });

  it("does not count incomplete positive-looking rows", () => {
    const result = summarizeRepeatability([{ ...rows[0]!, evidenceComplete: false }]);
    expect(result.profitableVerified).toBe(0);
    expect(result.repeatabilityEstablished).toBe(false);
  });

  it("does not treat same-block detection as proven pre-inclusion detection", () => {
    const result = summarizeCompetition([{
      liquidationTxHash: "0xabc",
      blockNumber: 100,
      transactionIndex: 4,
      detectedBlock: 100,
      botTransactionHash: null,
      botWasFirstLiquidator: null,
      competingLiquidatorCount: 2
    }]);
    expect(result.opportunitiesDetectedBeforeInclusion).toBe(0);
    expect(result.sameBlockCompetitionCount).toBe(1);
    expect(result.botCaptured).toBe(0);
    expect(result.executionCapabilityEstablished).toBe(false);
  });
});
