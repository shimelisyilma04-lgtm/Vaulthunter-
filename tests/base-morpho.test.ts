import { Interface, type Log } from "ethers";
import { describe, expect, it } from "vitest";
import {
  BASE_CHAIN_ID,
  MORPHO_BLUE_BASE,
  decodeBaseBorrowerEvents,
  parseBaseMorphoMarket
} from "../src/keeper/base-morpho.js";

describe("Base Morpho discovery primitives", () => {
  it("pins the adapter to Base and the canonical Morpho Blue singleton", () => {
    expect(BASE_CHAIN_ID).toBe(8453);
    expect(MORPHO_BLUE_BASE).toBe("0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb");
  });

  it("parses and normalizes a Base market row", () => {
    const market = parseBaseMorphoMarket({
      chain_id: 8453,
      market_id: `0x${"ab".repeat(32)}`,
      loan_token: "0x0000000000000000000000000000000000000001",
      collateral_token: "0x0000000000000000000000000000000000000002",
      oracle_address: "0x0000000000000000000000000000000000000003",
      irm_address: "0x0000000000000000000000000000000000000004",
      lltv_wad: "860000000000000000",
      creation_block_number: "123456"
    });

    expect(market.chainId).toBe(8453);
    expect(market.marketId).toBe(`0x${"ab".repeat(32)}`);
    expect(market.creationBlock).toBe(123456);
    expect(market.lltvWad).toBe("860000000000000000");
  });

  it("rejects a market row from a different chain", () => {
    expect(() => parseBaseMorphoMarket({
      chain_id: 1,
      market_id: `0x${"ab".repeat(32)}`,
      loan_token: "0x0000000000000000000000000000000000000001",
      collateral_token: "0x0000000000000000000000000000000000000002",
      oracle_address: "0x0000000000000000000000000000000000000003",
      irm_address: "0x0000000000000000000000000000000000000004",
      lltv_wad: "860000000000000000",
      creation_block_number: "123456"
    })).toThrow(/Expected Base market chain ID/);
  });

  it("decodes and deduplicates borrower events", () => {
    const iface = new Interface([
      "event Borrow(bytes32 indexed id,address caller,address indexed onBehalf,address indexed receiver,uint256 assets,uint256 shares)"
    ]);
    const marketId = `0x${"cd".repeat(32)}`;
    const borrower = "0x0000000000000000000000000000000000000005";
    const encoded = iface.encodeEventLog(iface.getEvent("Borrow")!, [
      marketId,
      "0x0000000000000000000000000000000000000006",
      borrower,
      "0x0000000000000000000000000000000000000007",
      100n,
      100n
    ]);
    const log = {
      address: MORPHO_BLUE_BASE,
      topics: encoded.topics,
      data: encoded.data,
      blockNumber: 10,
      blockHash: `0x${"11".repeat(32)}`,
      transactionHash: `0x${"22".repeat(32)}`,
      transactionIndex: 0,
      index: 0,
      removed: false
    } as Log;

    const decoded = decodeBaseBorrowerEvents([log, log]);
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.marketId).toBe(marketId);
    expect(decoded[0]?.borrower.toLowerCase()).toBe(borrower);
  });
});
