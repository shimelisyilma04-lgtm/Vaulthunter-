import { formatUnits } from "ethers";

export const USD_WAD = 10n ** 18n;
export const BASE_CHAIN_ID = 8453;

export interface SwapQuoteEvidence {
  amountIn: bigint;
  quotedAmountOut: bigint;
  minimumAmountOut: bigint;
  fairAmountOut: bigint;
  quoteBlock: number;
  observedBlock: number;
  quoteAgeBlocks: number;
  maxQuoteAgeBlocks: number;
  route: string;
  poolFeeBps: number;
  priceImpactBps: number;
  slippageBps: number;
}

export interface TradeEconomicsInput {
  collateralAmount: bigint;
  loanTokenDecimals: number;
  loanTokenUsdPriceWad: bigint;
  debtRepaymentAmount: bigint;
  flashLoanFeeAmount: bigint;
  swap: SwapQuoteEvidence;
  gasCostUsdWad: bigint;
  builderFeeUsdWad: bigint;
  safetyMarginUsdWad: bigint;
  minimumNetProfitUsdWad: bigint;
  minimumGasMultipleWad: bigint;
  maximumSlippageBps: number;
  maximumPriceImpactBps: number;
}

export interface TradeEconomicsResult {
  conservativeSwapOutput: bigint;
  repaymentAndFlashFee: bigint;
  surplusLoanToken: bigint;
  netProfitUsdWad: bigint;
  gasMultipleWad: bigint;
  quoteValid: boolean;
  profitable: boolean;
  reasons: string[];
}

function tokenToUsdWad(amount: bigint, decimals: number, priceUsdWad: bigint): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error("Token decimals must be an integer from 0 to 36");
  }
  if (amount < 0n || priceUsdWad < 0n) throw new Error("Amounts and prices must be non-negative");
  return amount * priceUsdWad / (10n ** BigInt(decimals));
}

function ratioWad(numerator: bigint, denominator: bigint): bigint {
  return denominator <= 0n ? 0n : numerator * USD_WAD / denominator;
}

/** Uses minimum swap output and subtracts principal, flash fee, L2+L1 gas, builder fee and margin. */
export function evaluateTradeEconomics(input: TradeEconomicsInput): TradeEconomicsResult {
  const reasons: string[] = [];
  const swap = input.swap;
  const quoteValid =
    input.collateralAmount > 0n &&
    swap.amountIn === input.collateralAmount &&
    swap.quotedAmountOut > 0n &&
    swap.minimumAmountOut > 0n &&
    swap.minimumAmountOut <= swap.quotedAmountOut &&
    swap.fairAmountOut >= swap.quotedAmountOut &&
    swap.quoteBlock === swap.observedBlock &&
    swap.quoteAgeBlocks >= 0 &&
    swap.quoteAgeBlocks <= swap.maxQuoteAgeBlocks &&
    swap.slippageBps >= 0 &&
    swap.slippageBps <= input.maximumSlippageBps &&
    swap.priceImpactBps >= 0 &&
    swap.priceImpactBps <= input.maximumPriceImpactBps;

  if (swap.amountIn !== input.collateralAmount) reasons.push("swap_input_does_not_match_seized_collateral");
  if (swap.quoteBlock !== swap.observedBlock) reasons.push("quote_block_mismatch");
  if (swap.quoteAgeBlocks > swap.maxQuoteAgeBlocks) reasons.push("stale_swap_quote");
  if (swap.minimumAmountOut > swap.quotedAmountOut) reasons.push("invalid_minimum_output");
  if (swap.slippageBps > input.maximumSlippageBps) reasons.push("slippage_above_limit");
  if (swap.priceImpactBps > input.maximumPriceImpactBps) reasons.push("price_impact_above_limit");
  if (input.loanTokenUsdPriceWad <= 0n) reasons.push("missing_loan_token_usd_price");
  if (input.debtRepaymentAmount <= 0n) reasons.push("invalid_debt_repayment");
  if (input.flashLoanFeeAmount < 0n || input.gasCostUsdWad < 0n ||
      input.builderFeeUsdWad < 0n || input.safetyMarginUsdWad < 0n) {
    reasons.push("invalid_cost_input");
  }

  const repaymentAndFlashFee = input.debtRepaymentAmount + input.flashLoanFeeAmount;
  const surplusLoanToken = swap.minimumAmountOut - repaymentAndFlashFee;
  const surplusUsdWad = tokenToUsdWad(
    surplusLoanToken > 0n ? surplusLoanToken : 0n,
    input.loanTokenDecimals,
    input.loanTokenUsdPriceWad
  );
  const netProfitUsdWad =
    surplusUsdWad - input.gasCostUsdWad - input.builderFeeUsdWad - input.safetyMarginUsdWad;
  const gasMultipleWad = ratioWad(
    netProfitUsdWad > 0n ? netProfitUsdWad : 0n,
    input.gasCostUsdWad
  );

  if (netProfitUsdWad < input.minimumNetProfitUsdWad) reasons.push("net_profit_below_floor");
  if (gasMultipleWad < input.minimumGasMultipleWad) reasons.push("net_profit_to_gas_multiple_below_floor");
  if (surplusLoanToken <= 0n) reasons.push("swap_does_not_cover_repayment_and_flash_fee");

  return {
    conservativeSwapOutput: swap.minimumAmountOut,
    repaymentAndFlashFee,
    surplusLoanToken,
    netProfitUsdWad,
    gasMultipleWad,
    quoteValid,
    profitable: quoteValid && reasons.length === 0,
    reasons
  };
}

export interface FiveDollarCapitalInput {
  walletBalanceUsdWad: bigint;
  walletCapUsdWad: bigint;
  estimatedL2GasWei: bigint;
  estimatedL1FeeWei: bigint;
  ethUsdPriceWad: bigint;
  gasReserveMultiplierBps: number;
  flashLoanAvailable: boolean;
  flashLoanPrincipalUsdWad: bigint;
  flashLoanFeeUsdWad: bigint;
}

export interface FiveDollarCapitalResult {
  gasAndL1ReserveUsdWad: bigint;
  requiredWalletUsdWad: bigint;
  withinFiveDollarCap: boolean;
  sufficientBalance: boolean;
  feasible: boolean;
  reasons: string[];
}

/** Models wallet-funded gas separately from flash-loaned repayment principal. */
export function evaluateFiveDollarCapital(input: FiveDollarCapitalInput): FiveDollarCapitalResult {
  const reasons: string[] = [];
  if (input.ethUsdPriceWad <= 0n) throw new Error("ETH/USD price must be positive");
  if (input.gasReserveMultiplierBps < 10_000) throw new Error("Gas reserve multiplier cannot be below 1x");
  if ([input.walletBalanceUsdWad, input.walletCapUsdWad, input.estimatedL2GasWei,
    input.estimatedL1FeeWei, input.flashLoanPrincipalUsdWad, input.flashLoanFeeUsdWad].some((v) => v < 0n)) {
    throw new Error("Capital and fee inputs must be non-negative");
  }
  const gasWei = input.estimatedL2GasWei + input.estimatedL1FeeWei;
  const rawGasUsd = gasWei * input.ethUsdPriceWad / (10n ** 18n);
  const gasAndL1ReserveUsdWad = rawGasUsd * BigInt(input.gasReserveMultiplierBps) / 10_000n;
  const requiredWalletUsdWad = gasAndL1ReserveUsdWad +
    (input.flashLoanAvailable ? input.flashLoanFeeUsdWad : input.flashLoanPrincipalUsdWad + input.flashLoanFeeUsdWad);
  const withinFiveDollarCap = requiredWalletUsdWad <= input.walletCapUsdWad;
  const sufficientBalance = input.walletBalanceUsdWad >= requiredWalletUsdWad;
  if (!input.flashLoanAvailable) reasons.push("flash_liquidity_not_verified_full_principal_required");
  if (!withinFiveDollarCap) reasons.push("required_wallet_capital_exceeds_five_dollars");
  if (!sufficientBalance) reasons.push("wallet_balance_below_required_reserve");
  return {
    gasAndL1ReserveUsdWad,
    requiredWalletUsdWad,
    withinFiveDollarCap,
    sufficientBalance,
    feasible: withinFiveDollarCap && sufficientBalance && input.flashLoanAvailable,
    reasons
  };
}

export interface HistoricalOpportunity {
  chainId: number;
  marketId: string;
  borrower: string;
  liquidationTxHash: string;
  blockNumber: number;
  timestamp: number;
  netProfitUsdWad: string;
  evidenceComplete: boolean;
  callerAttributionVerified: boolean;
  gasComplete: boolean;
  swapExitVerified: boolean;
}

export interface RepeatabilitySummary {
  totalLiquidations: number;
  fullyVerified: number;
  profitableVerified: number;
  uniqueProfitableDays: number;
  uniqueProfitableBorrowers: number;
  medianNetProfitUsdWad: string | null;
  repeatabilityEstablished: boolean;
}

/** Deduplicates receipts and refuses to count incomplete rows as profit. */
export function summarizeRepeatability(rows: readonly HistoricalOpportunity[]): RepeatabilitySummary {
  const unique = new Map<string, HistoricalOpportunity>();
  for (const row of rows) unique.set(row.liquidationTxHash.toLowerCase(), row);
  const all = [...unique.values()];
  const complete = all.filter((row) =>
    row.chainId === BASE_CHAIN_ID && row.evidenceComplete && row.callerAttributionVerified &&
    row.gasComplete && row.swapExitVerified
  );
  const profitable = complete.filter((row) => BigInt(row.netProfitUsdWad) > 0n);
  const days = new Set(profitable.map((row) => new Date(row.timestamp * 1000).toISOString().slice(0, 10)));
  const borrowers = new Set(profitable.map((row) => row.borrower.toLowerCase()));
  const values = profitable.map((row) => BigInt(row.netProfitUsdWad)).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const median = values.length === 0 ? null : values.length % 2
    ? values[(values.length - 1) / 2]!
    : (values[values.length / 2 - 1]! + values[values.length / 2]!) / 2n;
  return {
    totalLiquidations: all.length,
    fullyVerified: complete.length,
    profitableVerified: profitable.length,
    uniqueProfitableDays: days.size,
    uniqueProfitableBorrowers: borrowers.size,
    medianNetProfitUsdWad: median?.toString() ?? null,
    repeatabilityEstablished: profitable.length >= 3 && days.size >= 2 && borrowers.size >= 2
  };
}

export interface CompetitionObservation {
  liquidationTxHash: string;
  blockNumber: number;
  transactionIndex: number;
  detectedBlock: number | null;
  botTransactionHash: string | null;
  botWasFirstLiquidator: boolean | null;
  competingLiquidatorCount: number;
}

export interface CompetitionSummary {
  observedLiquidations: number;
  opportunitiesDetectedBeforeInclusion: number;
  botCaptured: number;
  sameBlockCompetitionCount: number;
  captureRate: number | null;
  executionCapabilityEstablished: false;
}

/** Historical activity shows crowding, never proves this bot can win. */
export function summarizeCompetition(rows: readonly CompetitionObservation[]): CompetitionSummary {
  const unique = new Map(rows.map((row) => [row.liquidationTxHash.toLowerCase(), row]));
  const all = [...unique.values()];
  const detected = all.filter((row) => row.detectedBlock !== null && row.detectedBlock < row.blockNumber).length;
  const captured = all.filter((row) => row.botTransactionHash !== null && row.botWasFirstLiquidator === true).length;
  const competed = all.filter((row) => row.competingLiquidatorCount > 0).length;
  return {
    observedLiquidations: all.length,
    opportunitiesDetectedBeforeInclusion: detected,
    botCaptured: captured,
    sameBlockCompetitionCount: competed,
    captureRate: detected === 0 ? null : captured / detected,
    executionCapabilityEstablished: false
  };
}

export function formatUsdWad(value: bigint): string {
  return "$" + formatUnits(value, 18);
}
