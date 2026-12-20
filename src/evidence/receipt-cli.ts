import "dotenv/config";
import { fetchBaseLiquidationReceiptEvidence } from "./base-receipt.js";

const [transactionHash, collateralToken] = process.argv.slice(2);
const rpcUrl = process.env.BASE_RPC_URL;

if (!rpcUrl || !transactionHash || !collateralToken) {
  process.stderr.write("Usage: BASE_RPC_URL=<Base RPC> npm run evidence:receipt -- <txHash> <collateralTokenAddress>\n");
  process.exitCode = 2;
} else {
  try {
    const evidence = await fetchBaseLiquidationReceiptEvidence(rpcUrl, transactionHash, collateralToken);
    process.stdout.write(JSON.stringify(evidence, (_key, value) =>
      typeof value === "bigint" ? value.toString() : value, 2) + "\n");
    if (!evidence.successful) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(String(error) + "\n");
    process.exitCode = 1;
  }
}
