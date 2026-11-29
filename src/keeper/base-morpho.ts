import { Interface, getAddress, type Log } from "ethers";

export const BASE_CHAIN_ID = 8453;
export const MORPHO_BLUE_BASE =
  "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb";

const MORPHO_EVENTS_ABI = [
  "event Borrow(bytes32 indexed id,address caller,address indexed onBehalf,address indexed receiver,uint256 assets,uint256 shares)",
  "event Repay(bytes32 indexed id,address indexed caller,address indexed onBehalf,uint256 assets,uint256 shares)",
  "event SupplyCollateral(bytes32 indexed id,address indexed caller,address indexed onBehalf,uint256 assets)",
  "event WithdrawCollateral(bytes32 indexed id,address caller,address indexed onBehalf,address indexed receiver,uint256 assets)",
  "event Liquidate(bytes32 indexed id,address indexed caller,address indexed borrower,uint256 repaidAssets,uint256 repaidShares,uint256 seizedAssets,uint256 badDebtAssets,uint256 badDebtShares)"
] as const;

const morphoInterface = new Interface(MORPHO_EVENTS_ABI);
const positionEventTopics = [
  "Borrow",
  "Repay",
  "SupplyCollateral",
  "WithdrawCollateral",
  "Liquidate"
].map((name) => morphoInterface.getEvent(name)!.topicHash);

export interface BaseMorphoMarket {
  chainId: typeof BASE_CHAIN_ID;
  marketId: string;
  loanToken: string;
  collateralToken: string;
  oracleAddress: string;
  irmAddress: string;
  lltvWad: string;
  creationBlock: number;
}

interface ApiMarket {
  chain_id: number;
  market_id: string;
  loan_token: string;
  collateral_token: string;
  oracle_address: string;
  irm_address: string;
  lltv_wad: string;
  creation_block_number: string;
}

interface ApiPage<T> {
  data: T[];
  cursor: string | null;
}

export interface BorrowerEventCandidate {
  marketId: string;
  borrower: string;
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(20_000)
  });
  if (!response.ok) {
    throw new Error(`Morpho public API returned HTTP ${response.status}`);
  }
  return await response.json() as T;
}

/** Parse one public Morpho Read API market row and fail closed on malformed data. */
export function parseBaseMorphoMarket(row: ApiMarket): BaseMorphoMarket {
  if (row.chain_id !== BASE_CHAIN_ID) {
    throw new Error(`Expected Base market chain ID ${BASE_CHAIN_ID}; received ${row.chain_id}`);
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(row.market_id)) {
    throw new Error("Morpho market ID must be a 32-byte hex value");
  }
  const creationBlock = Number(row.creation_block_number);
  if (!Number.isSafeInteger(creationBlock) || creationBlock < 0) {
    throw new Error("Morpho market creation block is invalid");
  }
  if (!/^\d+$/.test(row.lltv_wad)) {
    throw new Error("Morpho market LLTV must be an integer string");
  }

  return {
    chainId: BASE_CHAIN_ID,
    marketId: row.market_id.toLowerCase(),
    loanToken: getAddress(row.loan_token),
    collateralToken: getAddress(row.collateral_token),
    oracleAddress: getAddress(row.oracle_address),
    irmAddress: getAddress(row.irm_address),
    lltvWad: row.lltv_wad,
    creationBlock
  };
}

/**
 * Lists Base Blue market configurations from Morpho's public Read API.
 * This endpoint is public; the per-market health/candidate feed is not.
 */
export async function listBaseMorphoMarkets(maxMarkets = 1000): Promise<BaseMorphoMarket[]> {
  if (!Number.isInteger(maxMarkets) || maxMarkets < 1 || maxMarkets > 1000) {
    throw new Error("maxMarkets must be an integer between 1 and 1000");
  }

  const markets: BaseMorphoMarket[] = [];
  let cursor: string | null = null;

  do {
    const url = new URL("https://api.morpho.org/v0/blue/markets");
    url.searchParams.set("chain_id", String(BASE_CHAIN_ID));
    url.searchParams.set("limit", "1000");
    if (cursor) url.searchParams.set("cursor", cursor);

    const page = await getJson<ApiPage<ApiMarket>>(url.toString());
    for (const row of page.data) {
      markets.push(parseBaseMorphoMarket(row));
      if (markets.length >= maxMarkets) return markets;
    }
    cursor = page.cursor;
  } while (cursor);

  return markets;
}

/** Decode the borrower affected by each Morpho Blue position event. */
export function decodeBaseBorrowerEvents(logs: readonly Log[]): BorrowerEventCandidate[] {
  const unique = new Map<string, BorrowerEventCandidate>();

  for (const log of logs) {
    try {
      const parsed = morphoInterface.parseLog(log);
      const marketId = log.topics[1]?.toLowerCase();
      if (!parsed || !marketId) continue;

      const borrower = parsed.name === "Liquidate"
        ? parsed.args.borrower as string
        : parsed.args.onBehalf as string;

      const normalizedBorrower = getAddress(borrower);
      unique.set(
        `${marketId}:${normalizedBorrower.toLowerCase()}`,
        { marketId, borrower: normalizedBorrower }
      );
    } catch {
      // Unknown or malformed logs are ignored; callers must still verify positions on-chain.
    }
  }

  return [...unique.values()];
}

export function getBasePositionEventTopics(): string[] {
  return [...positionEventTopics];
}
