import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Decimal } from "decimal.js";
import { getPrismaClient } from "@crypto-intel/db";
import { loadEnvConfig, type EnvConfig } from "./config/env.js";
import {
  InMemoryAuditLogger,
  PrismaAuditLogger,
  ResilientAuditLogger,
  type AuditLogger,
} from "./modules/audit-logging/service.js";
import { ProtocolRegistry } from "./modules/protocol-registry/service.js";
import { ReadOnlyOnChainService } from "./modules/onchain-baseline/viem-reader.js";
import { DefiLlamaConnector } from "./modules/onchain-baseline/defillama.js";
import { CoinGeckoConnector } from "./modules/onchain-baseline/coingecko.js";
import { ProviderManager } from "./modules/provider-manager/service.js";
import {
  DEFAULT_TELEGRAPH_DIAMOND,
  SEPOLIA_CAIP2,
  TelegraphClient,
} from "./modules/telegraph-client/client.js";
import {
  InMemoryPaymentLedgerStore,
  PaymentController,
  PrismaPaymentLedgerStore,
  type SpendGuardrailConfig,
} from "./modules/payment-controller/service.js";
import { ResearchOrchestrator, type FullResearchJobState } from "./modules/orchestrator/service.js";
import { LedgerIqAnalystService } from "./modules/ai-analyst/service.js";
import { AuthQuotaService } from "./modules/auth/service.js";
import { CryptoToolkitService } from "./modules/toolkit/service.js";
import {
  isRealDatabaseUrl,
  PrismaResearchPersistence,
  type ResearchPersistenceStore,
} from "./modules/persistence/prisma-store.js";

function readLocalTelegraphWalletKey(): `0x${string}` | undefined {
  try {
    const walletPath = join(process.env.TELEGRAPH_HOME || join(homedir(), ".telegraph"), "wallet.json");
    if (!existsSync(walletPath)) return undefined;
    const parsed = JSON.parse(readFileSync(walletPath, "utf8")) as { privateKey?: string };
    if (parsed.privateKey && /^0x[0-9a-fA-F]{64}$/.test(parsed.privateKey)) {
      return parsed.privateKey as `0x${string}`;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function serializeJobSummary(job: FullResearchJobState) {
  return {
    id: job.id,
    protocol: {
      slug: job.protocol.slug,
      name: job.protocol.name,
      category: job.protocol.category,
      tokenSymbol: job.protocol.primaryToken.symbol,
      tokenAddress: job.protocol.primaryToken.contractAddress,
      networkSlug: job.protocol.networkSlug,
    },
    status: job.status,
    progressPercent: job.progressPercent,
    currentStageMessage: job.currentStageMessage,
    windowDays: job.windowDays,
    settlementNetwork: {
      name: "Ethereum Sepolia",
      caip2Id: SEPOLIA_CAIP2,
      environment: "TESTNET" as const,
      escrowContract: DEFAULT_TELEGRAPH_DIAMOND,
    },
    researchNetwork: {
      name: "Ethereum Mainnet",
      caip2Id: "eip155:1",
      environment: "MAINNET" as const,
    },
    pinnedMainnetBlock: job.pinnedMainnetBlock,
    budgetCapUsd: job.budgetCapUsd.toFixed(6),
    totalSpentUsd: job.totalSpentUsd.toFixed(6),
    telegraphCallsUsed: job.telegraphCallsUsed,
    maxTelegraphCalls: job.maxTelegraphCalls,
    dryRun: job.dryRun,
    tasks: job.tasks,
    gaps: job.gaps,
    errorMessage: job.errorMessage,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    createdAt: job.createdAt,
  };
}

export interface ApiRuntimeBundle {
  config: EnvConfig;
  storageMode: "postgresql_prisma" | "memory_ephemeral";
  authMode: "sepolia_escrow" | "anjoman_key";
  audit: ResilientAuditLogger;
  registry: ProtocolRegistry;
  providerManager: ProviderManager;
  telegraphClient: TelegraphClient;
  guardrails: SpendGuardrailConfig;
  orchestrator: ResearchOrchestrator;
  analyst: LedgerIqAnalystService;
  authService: AuthQuotaService;
  toolkit: CryptoToolkitService;
}

export function createApiRuntime(
  envOverride: Partial<Record<string, string | undefined>> = {},
): ApiRuntimeBundle {
  const rawDbUrl = envOverride.DATABASE_URL ?? process.env.DATABASE_URL;
  const usePostgres = isRealDatabaseUrl(rawDbUrl);

  const config = loadEnvConfig({
    DATABASE_URL: rawDbUrl || "postgresql://postgres:postgres@localhost:5432/crypto_intel?schema=public",
    ...process.env,
    ...envOverride,
  });

  const privateKey = (config.TELEGRAPH_PRIVATE_KEY ?? readLocalTelegraphWalletKey()) as `0x${string}` | undefined;
  const authMode =
    config.TELEGRAPH_AUTH_MODE === "anjoman_key" || (!privateKey && config.TELEGRAPH_API_KEY)
      ? "anjoman_key"
      : "sepolia_escrow";

  let primaryAudit: AuditLogger | undefined;
  let persistence: ResearchPersistenceStore | undefined;
  let ledgerStore: InMemoryPaymentLedgerStore | PrismaPaymentLedgerStore = new InMemoryPaymentLedgerStore();
  let prismaDb: ReturnType<typeof getPrismaClient> | undefined;

  if (usePostgres) {
    prismaDb = getPrismaClient();
    primaryAudit = new PrismaAuditLogger(prismaDb);
    persistence = new PrismaResearchPersistence(prismaDb);
    ledgerStore = new PrismaPaymentLedgerStore(prismaDb);
  } else {
    primaryAudit = new InMemoryAuditLogger();
  }

  const audit = new ResilientAuditLogger(primaryAudit);
  const registry = new ProtocolRegistry();
  const onchain = new ReadOnlyOnChainService({
    "ethereum-mainnet": config.MAINNET_RPC_URL,
    "arbitrum-one": config.ARBITRUM_RPC_URL,
    "polygon-pos": config.POLYGON_RPC_URL,
  });
  const defillama = new DefiLlamaConnector(config.DEFILLAMA_BASE_URL);
  const coingecko = new CoinGeckoConnector({
    baseUrl: config.COINGECKO_BASE_URL,
    apiKey: config.COINGECKO_API_KEY,
  });
  const providerManager = new ProviderManager(config.TELEGRAPH_NODE_URL);
  const isServerless = process.env.VERCEL === "1" || process.env.SERVERLESS_SYNC_JOBS === "true";
  const effectiveTelegraphTimeoutMs = isServerless
    ? Math.min(config.TELEGRAPH_REQUEST_TIMEOUT_MS, 42_000)
    : config.TELEGRAPH_REQUEST_TIMEOUT_MS;

  const telegraphClient = new TelegraphClient({
    nodeUrl: config.TELEGRAPH_NODE_URL,
    apiUrl: config.TELEGRAPH_API_URL,
    sepoliaRpcUrl: config.SEPOLIA_RPC_URL,
    diamondAddress: config.TELEGRAPH_DIAMOND_ADDRESS as `0x${string}`,
    authMode,
    privateKey,
    apiKey: config.TELEGRAPH_API_KEY,
    maxBudgetUusdc: config.TELEGRAPH_MAX_BUDGET_UUSDC,
    requestTimeoutMs: effectiveTelegraphTimeoutMs,
  });

  const guardrails: SpendGuardrailConfig = {
    maxJobBudgetUsd: new Decimal(config.MAX_JOB_BUDGET_USD),
    maxDailyBudgetUsd: new Decimal(config.MAX_DAILY_BUDGET_USD),
    maxTelegraphCallsPerJob: config.MAX_TELEGRAPH_CALLS_PER_JOB,
    defaultReserveUusdc: authMode === "anjoman_key" ? 10_000n : BigInt(config.TELEGRAPH_MAX_BUDGET_UUSDC),
    dryRunDefault: config.TELEGRAPH_DRY_RUN,
  };

  const paymentController = new PaymentController(
    telegraphClient,
    ledgerStore,
    audit,
    guardrails,
  );

  const orchestrator = new ResearchOrchestrator(
    registry,
    onchain,
    defillama,
    coingecko,
    providerManager,
    telegraphClient,
    paymentController,
    audit,
    guardrails,
    persistence,
  );

  const toolkit = new CryptoToolkitService(telegraphClient, providerManager, audit);

  const analyst = new LedgerIqAnalystService(registry, onchain, defillama, coingecko, {
    apiKey: config.GEMINI_API_KEY,
    model: config.LLM_MODEL,
    toolkit,
  });

  const authService = new AuthQuotaService({
    secret: `${config.JWT_SECRET}:${config.TELEGRAPH_API_KEY ?? ""}`,
    dailyResearchLimit: config.USER_DAILY_RESEARCH_LIMIT,
    dailyAskLimit: config.USER_DAILY_ASK_LIMIT,
    db: prismaDb,
  });

  return {
    config,
    storageMode: persistence ? "postgresql_prisma" : "memory_ephemeral",
    authMode,
    audit,
    registry,
    providerManager,
    telegraphClient,
    guardrails,
    orchestrator,
    analyst,
    authService,
    toolkit,
  };
}
