import { Interface } from "ethers";
import { describe, expect, it } from "vitest";
import { MORPHO_BLUE_BASE } from "../src/keeper/base-morpho.js";
import { parseBaseLiquidationReceipt } from "../src/evidence/base-receipt.js";

const morpho = new Interface([
  "event Liquidate(bytes32 indexed id,address indexed caller,address indexed borrower,uint256 repaidAssets,uint256 repaidShares,uint256 seizedAssets,uint256 badDebtAssets,uint256 badDebtShares)"
]);
const token = new Interface(["event Transfer(address indexed from,address indexed to,uint256 value)"]);
const collateralToken = "0x0000000000000000000000000000000000000011";
const liquidator = "0x0000000000000000000000000000000000000022";
const borrower = "0x0000000000000000000000000000000000000033";
const marketId = "0x" + "ab".repeat(32);

function fixture(includeTransfer = true) {
  const liquidation = morpho.encodeEventLog(morpho.getEvent("Liquidate")!, [
    marketId, liquidator, borrower, 500n, 500n, 700n, 0n, 0n
  ]);
  const logs = [{
    address: MORPHO_BLUE_BASE,
    topics: liquidation.topics,
    data: liquidation.data
  }];
  if (includeTransfer) {
    const transfer = token.encodeEventLog(token.getEvent("Transfer")!, [
      MORPHO_BLUE_BASE, liquidator, 700n
    ]);
    logs.push({ address: collateralToken, topics: transfer.topics, data: transfer.data });
  }
  return {
    status: "0x1",
    blockNumber: "0x64",
    gasUsed: "0x5208",
    effectiveGasPrice: "0x3b9aca00",
    l1Fee: "0x1000",
    logs
  };
}

describe("Base Morpho historical receipt verification", () => {
  it("attributes seized collateral to the Morpho liquidation caller and includes L1 fee", () => {
    const result = parseBaseLiquidationReceipt("0x" + "44".repeat(32), fixture(), collateralToken);
    expect(result.callerAttributionVerified).toBe(true);
    expect(result.liquidator.toLowerCase()).toBe(liquidator);
    expect(result.borrower.toLowerCase()).toBe(borrower);
    expect(result.repaidAssets).toBe(500n);
    expect(result.seizedAssets).toBe(700n);
    expect(result.l2GasFeeWei).toBe(21_000n * 1_000_000_000n);
    expect(result.l1DataFeeWei).toBe(4_096n);
    expect(result.successful).toBe(true);
  });

  it("rejects a liquidation without a matching collateral transfer to the caller", () => {
    const result = parseBaseLiquidationReceipt("0x" + "55".repeat(32), fixture(false), collateralToken);
    expect(result.callerAttributionVerified).toBe(false);
    expect(result.reasons).toContain("collateral_transfer_to_liquidator_not_verified");
    expect(result.successful).toBe(false);
  });
});
