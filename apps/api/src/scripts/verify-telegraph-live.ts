import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import dotenv from "dotenv";
import { Decimal } from "decimal.js";
import { TELEGRAPH_INTENTS } from "@crypto-intel/shared";
import { InMemoryAuditLogger } from "../modules/audit-logging/service.js";
import { ProviderManager } from "../modules/provider-manager/service.js";
import {
  DEFAULT_TELEGRAPH_DIAMOND,
  SEPOLIA_CAIP2,
  TelegraphClient,
} from "../modules/telegraph-client/client.js";
import {
  InMemoryPaymentLedgerStore,
  PaymentController,
} from "../modules/payment-controller/service.js";

// Load root .env if present
dotenv.config({ path: resolve(process.cwd(), "../../.env") });

function readLocalTelegraphWalletKey(): `0x${string}` | undefined {
  const walletPath = join(process.env.TELEGRAPH_HOME || join(homedir(), ".telegraph"), "wallet.json");
  if (!existsSync(walletPath)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(walletPath, "utf8")) as { privateKey?: string };
    if (parsed.privateKey && /^0x[0-9a-fA-F]{64}$/.test(parsed.privateKey)) {
      return parsed.privateKey as `0x${string}`;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function main() {
  const nodeUrl = process.env.TELEGRAPH_NODE_URL || "https://devnode.telegraphprotocol.com";
  const apiUrl = process.env.TELEGRAPH_API_URL || "https://backend.telegraphprotocol.com";
  const sepoliaRpcUrl = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
  const diamondAddress = (process.env.TELEGRAPH_DIAMOND_ADDRESS || DEFAULT_TELEGRAPH_DIAMOND) as `0x${string}`;

  const privateKey = (process.env.TELEGRAPH_PRIVATE_KEY || readLocalTelegraphWalletKey()) as
    | `0x${string}`
    | undefined;
  const apiKey = process.env.TELEGRAPH_API_KEY?.trim() || undefined;
  const authMode =
    process.env.TELEGRAPH_AUTH_MODE === "anjoman_key" || (!privateKey && apiKey)
      ? "anjoman_key"
      : "sepolia_escrow";

  console.log("=== Phase 3 Telegraph Live Testnet Verification (Uniswap v3 Golden Path) ===");
  console.log("Node URL:", nodeUrl);
  console.log("Settlement Network:", SEPOLIA_CAIP2, "| Diamond:", diamondAddress);
  console.log("Auth Mode:", authMode);

  const providerManager = new ProviderManager(nodeUrl);
  const [epoch, supplyRanking, washRanking] = await Promise.all([
    providerManager.getEpoch(),
    providerManager.getRankedMinersForIntent(TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY, 3),
    providerManager.getRankedMinersForIntent(TELEGRAPH_INTENTS.WASH_TRADING_DETECTION, 3),
  ]);

  console.log("\n1. Live Telegraph Epoch & Rankings:");
  console.log("   Current Epoch:", epoch.current_epoch, "| Next in:", epoch.time_until_next_epoch);
  console.log("   TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL top 3:", supplyRanking.miners.map((m) => `${m.miner_slug}(${m.score})`).join(", "));
  console.log("   WASH_TRADING_DETECTION_GENERAL top 3:", washRanking.miners.map((m) => `${m.miner_slug}(${m.score})`).join(", "));

  const client = new TelegraphClient({
    nodeUrl,
    apiUrl,
    sepoliaRpcUrl,
    diamondAddress,
    authMode,
    privateKey,
    apiKey,
    maxBudgetUusdc: Number(process.env.TELEGRAPH_MAX_BUDGET_UUSDC || "100000"),
    requestTimeoutMs: Number(process.env.TELEGRAPH_REQUEST_TIMEOUT_MS || "90000"),
  });

  if (client.walletAddress) {
    const status = await client.getEscrowAccountStatus();
    console.log("\n2. Live Sepolia Escrow Account Status:");
    console.log("   Wallet:", status.address);
    console.log("   Sepolia USDC Token:", status.usdcToken);
    console.log("   Wallet USDC (uUSDC):", status.walletUsdcUusdc);
    console.log("   Escrow Spendable USD:", status.escrowAvailableUsd);
  }

  const dryRunForced = /^(1|true|yes)$/i.test(process.env.TELEGRAPH_DRY_RUN || "");
  const hasCreds = client.hasLiveCredentials();
  const effectiveDryRun = dryRunForced || !hasCreds;

  const store = new InMemoryPaymentLedgerStore();
  const audit = new InMemoryAuditLogger();
  const controller = new PaymentController(client, store, audit, {
    maxJobBudgetUsd: new Decimal(process.env.MAX_JOB_BUDGET_USD || "0.50"),
    maxDailyBudgetUsd: new Decimal(process.env.MAX_DAILY_BUDGET_USD || "5.00"),
    maxTelegraphCallsPerJob: Number(process.env.MAX_TELEGRAPH_CALLS_PER_JOB || "6"),
    defaultReserveUusdc: BigInt(process.env.TELEGRAPH_MAX_BUDGET_UUSDC || "100000"),
    dryRunDefault: effectiveDryRun,
  });

  if (!hasCreds) {
    console.log("\n[NOTICE] No TELEGRAPH_PRIVATE_KEY (or ~/.telegraph/wallet.json) or TELEGRAPH_API_KEY configured.");
    console.log("         Running LIVE unpaid 402 Sepolia escrow probe (dryRun=true). Never fabricating a paid receipt.");
  }

  const purchase = await controller.purchaseIntelligence({
    jobId: "phase3-live-proof-uniswap-v3",
    settlementNetworkId: SEPOLIA_CAIP2,
    intentId: TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY,
    params: { token: "UNI 0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984 ethereum" },
    query: "Verify the current total supply of Uniswap token UNI (0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984) on Ethereum Mainnet.",
    timeWindow: new Date().toISOString().slice(0, 10),
    dryRun: effectiveDryRun,
  });

  const ex = purchase.execution;
  console.log("\n3. Telegraph Request & Settlement Evidence:");
  console.log("   Idempotency Key:", purchase.idempotencyKey);
  console.log("   Outcome:", ex?.outcome, "| HTTP Status:", ex?.httpStatus);
  console.log("   Settlement Rail:", ex?.settlementRail, "| Network:", ex?.settlementNetwork);
  console.log("   Request Payload:", JSON.stringify(ex?.requestPayload));
  console.log("   Quoted uUSDC:", ex?.quotedUusdc.toString(), "| Billed USD:", ex?.billedUsd.toFixed(6));
  console.log("   Miner Slug:", ex?.minerSlug ?? "(none)");
  console.log("   Receipt Hash:", ex?.receiptHash ?? "(none)");
  console.log("   Raw Receipt Header:", ex?.rawReceiptHeader ? `${ex.rawReceiptHeader.slice(0, 80)}...` : "(none)");
  console.log("   Raw Response Preview:", JSON.stringify(ex?.rawResponseBody).slice(0, 1000));

  if (!hasCreds) {
    console.log("\n[ACTION REQUIRED FOR GENUINE PAID PROOF]");
    console.log("Create C:\\Users\\User\\.gemini\\antigravity\\scratch\\crypto-intel-platform\\.env with EITHER:");
    console.log("  Option A (Sepolia Escrow): TELEGRAPH_PRIVATE_KEY=0x<funded-sepolia-key>");
    console.log("  Option B (Anjoman Key):    TELEGRAPH_AUTH_MODE=anjoman_key and TELEGRAPH_API_KEY=anjoman_<key>");
    console.log("Then re-run: npm.cmd run -w @crypto-intel/api verify:telegraph-live");
  }
}

main().catch((err) => {
  console.error("Live verification failed:", err);
  process.exit(1);
});
