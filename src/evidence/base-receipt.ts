import { getAddress, Interface, JsonRpcProvider } from "ethers";
import { MORPHO_BLUE_BASE } from "../keeper/base-morpho.js";

const morphoEvents = new Interface([
  "event Liquidate(bytes32 indexed id,address indexed caller,address indexed borrower,uint256 repaidAssets,uint256 repaidShares,uint256 seizedAssets,uint256 badDebtAssets,uint256 badDebtShares)"
]);
const erc20Events = new Interface([
  "event Transfer(address indexed from,address indexed to,uint256 value)"
]);

export interface RawBaseReceipt {
  status: string;
  blockNumber: string;
  gasUsed: string;
  effectiveGasPrice: string;
  l1Fee?: string | null;
  logs: Array<{ address: string; topics: string[]; data: string }>;
}

export interface BaseLiquidationReceiptEvidence {
  transactionHash: string;
  blockNumber: number;
  liquidator: string;
  borrower: string;
  marketId: string;
  repaidAssets: bigint;
  seizedAssets: bigint;
  collateralTransferToLiquidator: bigint;
  callerAttributionVerified: boolean;
  l2GasFeeWei: bigint;
  l1DataFeeWei: bigint;
  totalGasFeeWei: bigint;
  successful: boolean;
  reasons: string[];
}

/** Parses a raw Base receipt and proves collateral was transferred by Morpho to its Liquidate caller. */
export function parseBaseLiquidationReceipt(
  transactionHash: string,
  receipt: RawBaseReceipt,
  collateralToken: string
): BaseLiquidationReceiptEvidence {
  const reasons: string[] = [];
  if (receipt.status !== "0x1" && receipt.status !== "1") reasons.push("transaction_failed");
  const wantedToken = getAddress(collateralToken);
  const liquidations: Array<{ marketId: string; liquidator: string; borrower: string; repaid: bigint; seized: bigint }> = [];

  for (const log of receipt.logs) {
    if (getAddress(log.address) !== getAddress(MORPHO_BLUE_BASE)) continue;
    try {
      const parsed = morphoEvents.parseLog({ topics: log.topics, data: log.data });
      if (parsed?.name !== "Liquidate") continue;
      liquidations.push({
        marketId: String(parsed.args.id).toLowerCase(),
        liquidator: getAddress(String(parsed.args.caller)),
        borrower: getAddress(String(parsed.args.borrower)),
        repaid: BigInt(parsed.args.repaidAssets),
        seized: BigInt(parsed.args.seizedAssets)
      });
    } catch {
      // Other Morpho logs are expected in the same receipt.
    }
  }

  if (liquidations.length !== 1) reasons.push("expected_exactly_one_morpho_liquidate_event");
  const liquidation = liquidations[0];
  let collateralTransferToLiquidator = 0n;
  if (liquidation) {
    for (const log of receipt.logs) {
      if (getAddress(log.address) !== wantedToken) continue;
      try {
        const parsed = erc20Events.parseLog({ topics: log.topics, data: log.data });
        if (
          parsed?.name === "Transfer" &&
          getAddress(String(parsed.args.from)) === getAddress(MORPHO_BLUE_BASE) &&
          getAddress(String(parsed.args.to)) === liquidation.liquidator
        ) {
          collateralTransferToLiquidator += BigInt(parsed.args.value);
        }
      } catch {
        // Ignore non-Transfer or malformed token logs.
      }
    }
  }

  const callerAttributionVerified = Boolean(
    liquidation && collateralTransferToLiquidator >= liquidation.seized
  );
  if (!callerAttributionVerified) reasons.push("collateral_transfer_to_liquidator_not_verified");

  const gasUsed = BigInt(receipt.gasUsed);
  const effectiveGasPrice = BigInt(receipt.effectiveGasPrice);
  const l2GasFeeWei = gasUsed * effectiveGasPrice;
  const l1DataFeeWei = receipt.l1Fee ? BigInt(receipt.l1Fee) : 0n;
  if (receipt.l1Fee === undefined || receipt.l1Fee === null) reasons.push("base_l1_fee_missing");

  return {
    transactionHash,
    blockNumber: Number(BigInt(receipt.blockNumber)),
    liquidator: liquidation?.liquidator ?? "",
    borrower: liquidation?.borrower ?? "",
    marketId: liquidation?.marketId ?? "",
    repaidAssets: liquidation?.repaid ?? 0n,
    seizedAssets: liquidation?.seized ?? 0n,
    collateralTransferToLiquidator,
    callerAttributionVerified,
    l2GasFeeWei,
    l1DataFeeWei,
    totalGasFeeWei: l2GasFeeWei + l1DataFeeWei,
    successful: reasons.length === 0,
    reasons
  };
}

/** Fetches a real receipt from a Base RPC endpoint; read-only and no signing. */
export async function fetchBaseLiquidationReceiptEvidence(
  rpcUrl: string,
  transactionHash: string,
  collateralToken: string
): Promise<BaseLiquidationReceiptEvidence> {
  const provider = new JsonRpcProvider(rpcUrl);
  try {
    const network = await provider.getNetwork();
    if (network.chainId !== 8453n) throw new Error("RPC endpoint is not Base Mainnet (8453)");
    const receipt = await provider.send("eth_getTransactionReceipt", [transactionHash]) as RawBaseReceipt | null;
    if (!receipt) throw new Error("Transaction receipt not found on Base");
    return parseBaseLiquidationReceipt(transactionHash, receipt, collateralToken);
  } finally {
    await provider.destroy();
  }
}
