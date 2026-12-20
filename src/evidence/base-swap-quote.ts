import { Contract, JsonRpcProvider, getAddress } from "ethers";
import type { SwapQuoteEvidence } from "./analysis.js";

export const BASE_UNISWAP_V3_QUOTER_V2 = "0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a";
const QUOTER_ABI = [
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)"
] as const;

export interface BaseSwapQuoteInput {
  tokenIn: string;
  tokenOut: string;
  amountIn: bigint;
  fairAmountOutFromMorphoOracle: bigint;
  blockNumber: number;
  slippageToleranceBps?: number;
  maxQuoteAgeBlocks?: number;
}

export interface BaseSwapQuoteResult extends SwapQuoteEvidence {
  feeTier: number;
  gasEstimate: bigint;
}

/**
 * Quotes direct Uniswap V3 pools on Base at one pinned block. The fair output
 * must come from the Morpho market oracle at that same block; it is not inferred
 * from the DEX quote itself. No transaction is sent.
 */
export async function quoteBaseUniswapV3Exit(
  provider: JsonRpcProvider,
  input: BaseSwapQuoteInput
): Promise<BaseSwapQuoteResult> {
  if (input.amountIn <= 0n || input.fairAmountOutFromMorphoOracle <= 0n) {
    throw new Error("Swap amount and oracle fair output must be positive");
  }
  if (!Number.isSafeInteger(input.blockNumber) || input.blockNumber < 1) {
    throw new Error("A valid pinned Base block is required");
  }
  const tolerance = input.slippageToleranceBps ?? 50;
  if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 500) {
    throw new Error("Slippage tolerance must be between 0 and 500 bps");
  }

  const quoter = new Contract(BASE_UNISWAP_V3_QUOTER_V2, QUOTER_ABI, provider);
  const feeTiers = [100, 500, 3000, 10000];
  const quotes: Array<{ fee: number; amountOut: bigint; gasEstimate: bigint }> = [];

  for (const fee of feeTiers) {
    try {
      const result = await quoter.quoteExactInputSingle.staticCall({
        tokenIn: getAddress(input.tokenIn),
        tokenOut: getAddress(input.tokenOut),
        amountIn: input.amountIn,
        fee,
        sqrtPriceLimitX96: 0
      }, { blockTag: input.blockNumber }) as readonly [bigint, bigint, number, bigint];
      if (result[0] > 0n) quotes.push({ fee, amountOut: result[0], gasEstimate: result[3] });
    } catch {
      // A missing pool or failed quote is not evidence of an executable route.
    }
  }

  quotes.sort((a, b) => a.amountOut > b.amountOut ? -1 : a.amountOut < b.amountOut ? 1 : 0);
  const best = quotes[0];
  if (!best) throw new Error("No executable direct Uniswap V3 route found at the pinned block");

  const minimumAmountOut = best.amountOut * BigInt(10_000 - tolerance) / 10_000n;
  const priceImpactBps = input.fairAmountOutFromMorphoOracle > best.amountOut
    ? Number((input.fairAmountOutFromMorphoOracle - best.amountOut) * 10_000n / input.fairAmountOutFromMorphoOracle)
    : 0;

  return {
    amountIn: input.amountIn,
    quotedAmountOut: best.amountOut,
    minimumAmountOut,
    fairAmountOut: input.fairAmountOutFromMorphoOracle,
    quoteBlock: input.blockNumber,
    observedBlock: input.blockNumber,
    quoteAgeBlocks: 0,
    maxQuoteAgeBlocks: input.maxQuoteAgeBlocks ?? 1,
    route: "Uniswap V3 direct",
    poolFeeBps: best.fee / 100,
    priceImpactBps,
    slippageBps: tolerance,
    feeTier: best.fee,
    gasEstimate: best.gasEstimate
  };
}
