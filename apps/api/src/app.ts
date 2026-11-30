import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { Decimal } from "decimal.js";
import {
  CreateResearchJobRequestSchema,
  ProtocolSearchQuerySchema,
  TELEGRAPH_INTENTS,
  TERMINAL_JOB_STATUSES,
  type JobSseEvent,
} from "@crypto-intel/shared";
import { loadEnvConfig, type EnvConfig } from "./config/env.js";
import { InMemoryAuditLogger } from "./modules/audit-logging/service.js";
import { ProtocolRegistry, AddressValidationError } from "./modules/protocol-registry/service.js";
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
  type SpendGuardrailConfig,
} from "./modules/payment-controller/service.js";
import { ResearchOrchestrator, type FullResearchJobState } from "./modules/orchestrator/service.js";
import { renderReportToPdfBuffer } from "./modules/reporting/service.js";
import { LedgerIqAnalystService } from "./modules/ai-analyst/service.js";
import { z } from "zod";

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

function serializeJobSummary(job: FullResearchJobState) {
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

export interface BuildAppOptions {
  envOverride?: Partial<Record<string, string | undefined>>;
}

export async function buildApiServer(opts: BuildAppOptions = {}): Promise<{
  app: FastifyInstance;
  orchestrator: ResearchOrchestrator;
  config: EnvConfig;
}> {
  const config = loadEnvConfig({
    DATABASE_URL: process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/crypto_intel?schema=public",
    ...process.env,
    ...opts.envOverride,
  });

  const privateKey = (config.TELEGRAPH_PRIVATE_KEY ?? readLocalTelegraphWalletKey()) as `0x${string}` | undefined;
  const authMode =
    config.TELEGRAPH_AUTH_MODE === "anjoman_key" || (!privateKey && config.TELEGRAPH_API_KEY)
      ? "anjoman_key"
      : "sepolia_escrow";

  const audit = new InMemoryAuditLogger();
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
  const telegraphClient = new TelegraphClient({
    nodeUrl: config.TELEGRAPH_NODE_URL,
    apiUrl: config.TELEGRAPH_API_URL,
    sepoliaRpcUrl: config.SEPOLIA_RPC_URL,
    diamondAddress: config.TELEGRAPH_DIAMOND_ADDRESS as `0x${string}`,
    authMode,
    privateKey,
    apiKey: config.TELEGRAPH_API_KEY,
    maxBudgetUusdc: config.TELEGRAPH_MAX_BUDGET_UUSDC,
    requestTimeoutMs: config.TELEGRAPH_REQUEST_TIMEOUT_MS,
  });

  const guardrails: SpendGuardrailConfig = {
    maxJobBudgetUsd: new Decimal(config.MAX_JOB_BUDGET_USD),
    maxDailyBudgetUsd: new Decimal(config.MAX_DAILY_BUDGET_USD),
    maxTelegraphCallsPerJob: config.MAX_TELEGRAPH_CALLS_PER_JOB,
    defaultReserveUusdc: BigInt(config.TELEGRAPH_MAX_BUDGET_UUSDC),
    dryRunDefault: config.TELEGRAPH_DRY_RUN,
  };

  const paymentStore = new InMemoryPaymentLedgerStore();
  const paymentController = new PaymentController(telegraphClient, paymentStore, audit, guardrails);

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
  );

  const app = Fastify({ logger: config.NODE_ENV === "development" });
  await app.register(cors, { origin: true, credentials: true });
  await app.register(rateLimit, { max: 180, timeWindow: "1 minute" });

  // ---------------------------------------------------------------------------
  // 1. System Health, Network Boundaries & Settings
  // ---------------------------------------------------------------------------
  app.get("/api/v1/health", async () => {
    const rolling24h = orchestrator.getRolling24hSpentUsd();
    return {
      status: "ok",
      reviewerBypassAuth: config.DEMO_BYPASS_AUTH,
      storageMode: process.env.DATABASE_URL ? "postgresql_configured" : "memory_ephemeral",
      settlementLayer: {
        network: "Ethereum Sepolia",
        caip2Id: SEPOLIA_CAIP2,
        escrowContract: config.TELEGRAPH_DIAMOND_ADDRESS,
        authMode,
        walletAddress: telegraphClient.walletAddress,
        credentialsConfigured: telegraphClient.hasLiveCredentials(),
        dryRunDefault: config.TELEGRAPH_DRY_RUN,
      },
      researchLayer: {
        network: "Ethereum Mainnet",
        caip2Id: "eip155:1",
        mode: "READ_ONLY",
      },
      spendGuardrails: {
        maxJobBudgetUsd: guardrails.maxJobBudgetUsd.toFixed(2),
        maxDailyBudgetUsd: guardrails.maxDailyBudgetUsd.toFixed(2),
        maxTelegraphCallsPerJob: guardrails.maxTelegraphCallsPerJob,
        rolling24hSpentUsd: rolling24h.toFixed(6),
      },
    };
  });

  app.get("/api/v1/auth/me", async () => {
    if (config.DEMO_BYPASS_AUTH) {
      return {
        authenticated: true,
        reviewerBypass: true,
        user: {
          id: "reviewer-mode-local",
          email: "reviewer@crypto-intel.local",
          displayName: "Institutional Reviewer",
          role: "REVIEWER",
        },
      };
    }
    return { authenticated: false, reviewerBypass: false, user: null };
  });

  app.get("/api/v1/settings", async () => ({
    reviewerBypassAuth: config.DEMO_BYPASS_AUTH,
    telegraphNodeUrl: config.TELEGRAPH_NODE_URL,
    telegraphAuthMode: authMode,
    credentialsConfigured: telegraphClient.hasLiveCredentials(),
    settlementChainId: config.TELEGRAPH_SETTLEMENT_CHAIN_ID,
    settlementDiamond: config.TELEGRAPH_DIAMOND_ADDRESS,
    maxJobBudgetUsd: guardrails.maxJobBudgetUsd.toFixed(2),
    maxDailyBudgetUsd: guardrails.maxDailyBudgetUsd.toFixed(2),
    maxTelegraphCallsPerJob: guardrails.maxTelegraphCallsPerJob,
    dryRunDefault: config.TELEGRAPH_DRY_RUN,
    mainnetRpcConfigured: Boolean(config.MAINNET_RPC_URL),
    llmProvider: config.LLM_PROVIDER,
  }));

  // ---------------------------------------------------------------------------
  // 2. Protocol Registry (Tier 1 & Tier 2 Discovery)
  // ---------------------------------------------------------------------------
  app.get("/api/v1/protocols", async (req, reply) => {
    const parsed = ProtocolSearchQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid query parameters", details: parsed.error.issues });
    }
    const items = registry.listProtocols(parsed.data);
    return { count: items.length, protocols: items };
  });

  app.get<{ Params: { slug: string } }>("/api/v1/protocols/:slug", async (req, reply) => {
    const protocol = registry.getBySlug(req.params.slug);
    if (!protocol) return reply.code(404).send({ error: "Protocol not found" });
    const recentJobs = orchestrator
      .listJobs()
      .filter((j) => j.protocol.slug === protocol.slug)
      .slice(0, 10)
      .map(serializeJobSummary);
    return { protocol, recentJobs };
  });

  // ---------------------------------------------------------------------------
  // 3. Async Research Jobs & Real-Time SSE Stream
  // ---------------------------------------------------------------------------
  app.post("/api/v1/research-jobs", async (req, reply) => {
    const parsed = CreateResearchJobRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Validation failed", details: parsed.error.issues });
    }
    try {
      const isServerless = process.env.VERCEL === "1" || process.env.SERVERLESS_SYNC_JOBS === "true";
      const job = isServerless
        ? await orchestrator.runJobToCompletion(parsed.data)
        : orchestrator.enqueueJob(parsed.data);
      return reply.code(isServerless ? 201 : 202).send({ job: serializeJobSummary(job) });
    } catch (err) {
      const status = err instanceof AddressValidationError ? 400 : 404;
      return reply.code(status).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get("/api/v1/research-jobs", async () => {
    const jobs = orchestrator.listJobs().map(serializeJobSummary);
    return { count: jobs.length, jobs };
  });

  app.get<{ Params: { jobId: string } }>("/api/v1/research-jobs/:jobId", async (req, reply) => {
    const job = orchestrator.getJob(req.params.jobId);
    if (!job) return reply.code(404).send({ error: "Research job not found" });
    return { job: serializeJobSummary(job) };
  });

  app.get<{ Params: { jobId: string } }>("/api/v1/research-jobs/:jobId/events", async (req, reply) => {
    const job = orchestrator.getJob(req.params.jobId);
    if (!job) return reply.code(404).send({ error: "Research job not found" });

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });

    const writeEvent = (ev: JobSseEvent) => {
      reply.raw.write(`event: ${ev.type}\n`);
      reply.raw.write(`id: ${ev.eventId}\n`);
      reply.raw.write(`data: ${JSON.stringify(ev)}\n\n`);
    };

    // Replay all buffered events for late-joining clients
    for (const ev of job.events) {
      writeEvent(ev);
    }

    if (TERMINAL_JOB_STATUSES.has(job.status)) {
      reply.raw.end();
      return reply;
    }

    const unsubscribe = orchestrator.subscribe(job.id, (ev) => {
      writeEvent(ev);
      if (ev.type === "job.state_changed" && TERMINAL_JOB_STATUSES.has(ev.toStatus)) {
        clearInterval(heartbeat);
        unsubscribe();
        reply.raw.end();
      }
    });

    const heartbeat = setInterval(() => {
      writeEvent({
        eventId: randomUUID(),
        jobId: job.id,
        timestamp: new Date().toISOString(),
        type: "stream.heartbeat",
        status: job.status,
      });
    }, 15_000);

    req.raw.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });

    return reply;
  });

  // ---------------------------------------------------------------------------
  // 4. Workspace Views: Income Statement, Evidence, Wash, Supply, Report & PDF
  // ---------------------------------------------------------------------------
  app.get<{ Params: { jobId: string } }>("/api/v1/research-jobs/:jobId/income-statement", async (req, reply) => {
    const job = orchestrator.getJob(req.params.jobId);
    if (!job) return reply.code(404).send({ error: "Research job not found" });
    if (!job.incomeStatement) {
      return reply.code(202).send({ status: job.status, ready: false });
    }

    return {
      ready: true,
      jobId: job.id,
      status: job.status,
      protocolName: job.incomeStatement.protocolName,
      tokenSymbol: job.incomeStatement.tokenSymbol,
      selectedWindowDays: job.incomeStatement.selectedWindowDays,
      computedAt: job.incomeStatement.computedAt,
      metrics: job.incomeStatement.metrics.map((m) => ({
        ...m,
        value: m.value ? m.value.toFixed(6) : null,
        evidenceIds: job.evidence.filter((e) => e.metricKey === m.metricKey).map((e) => e.id),
      })),
      series: job.incomeStatement.series,
      accountingDisclosures: job.incomeStatement.accountingDisclosures,
    };
  });

  app.get<{ Params: { jobId: string } }>("/api/v1/research-jobs/:jobId/evidence", async (req, reply) => {
    const job = orchestrator.getJob(req.params.jobId);
    if (!job) return reply.code(404).send({ error: "Research job not found" });
    return {
      jobId: job.id,
      count: job.evidence.length,
      evidence: job.evidence,
      gaps: job.gaps,
    };
  });

  app.get<{ Params: { evidenceId: string } }>("/api/v1/evidence/:evidenceId", async (req, reply) => {
    const ev = orchestrator.getEvidenceById(req.params.evidenceId);
    if (!ev) return reply.code(404).send({ error: "Evidence record not found" });
    return { evidence: ev };
  });

  app.get<{ Params: { jobId: string } }>("/api/v1/research-jobs/:jobId/wash-activity", async (req, reply) => {
    const job = orchestrator.getJob(req.params.jobId);
    if (!job) return reply.code(404).send({ error: "Research job not found" });
    if (!job.washActivity) return reply.code(202).send({ status: job.status, ready: false });
    return {
      ready: true,
      jobId: job.id,
      washActivity: {
        ...job.washActivity,
        washVolumePct: job.washActivity.washVolumePct?.toFixed(4) ?? null,
        supportingCrossChecks: {
          ...job.washActivity.supportingCrossChecks,
          volumeToMarketCap24hPct: job.washActivity.supportingCrossChecks.volumeToMarketCap24hPct?.toFixed(4) ?? null,
          feeToVolume24hBps: job.washActivity.supportingCrossChecks.feeToVolume24hBps?.toFixed(4) ?? null,
        },
      },
    };
  });

  app.get<{ Params: { jobId: string } }>("/api/v1/research-jobs/:jobId/token-supply", async (req, reply) => {
    const job = orchestrator.getJob(req.params.jobId);
    if (!job) return reply.code(404).send({ error: "Research job not found" });
    if (!job.supplyReconciliation) return reply.code(202).send({ status: job.status, ready: false });
    return {
      ready: true,
      jobId: job.id,
      pinnedMainnetBlock: job.pinnedMainnetBlock,
      onchainToken: job.onchainToken
        ? {
            ...job.onchainToken,
            blockNumber: job.onchainToken.blockNumber.toString(),
            normalizedTotalSupply: job.onchainToken.normalizedTotalSupply.toFixed(6),
          }
        : null,
      reconciliation: {
        ...job.supplyReconciliation,
        authoritativeTotalSupply: job.supplyReconciliation.authoritativeTotalSupply?.toFixed(6) ?? null,
        circulatingSupply: job.supplyReconciliation.circulatingSupply?.toFixed(6) ?? null,
        circulatingSupplyRatioPct: job.supplyReconciliation.circulatingSupplyRatioPct?.toFixed(4) ?? null,
        discrepancies: job.supplyReconciliation.discrepancies.map((d) => ({
          ...d,
          authoritativeValue: d.authoritativeValue.toFixed(6),
          comparedValue: d.comparedValue.toFixed(6),
          deviationPct: d.deviationPct.toFixed(4),
        })),
      },
    };
  });

  app.get<{ Params: { jobId: string } }>("/api/v1/research-jobs/:jobId/report", async (req, reply) => {
    const job = orchestrator.getJob(req.params.jobId);
    if (!job) return reply.code(404).send({ error: "Research job not found" });
    if (!job.report) return reply.code(202).send({ status: job.status, ready: false });
    return { ready: true, report: job.report };
  });

  app.get<{ Params: { jobId: string } }>("/api/v1/research-jobs/:jobId/report/pdf", async (req, reply) => {
    const job = orchestrator.getJob(req.params.jobId);
    if (!job || !job.report) return reply.code(404).send({ error: "Report not ready" });
    const pdfBuffer = renderReportToPdfBuffer(job.report);
    const filename = `${job.protocol.slug}-financial-intelligence-${job.id.slice(0, 8)}.pdf`;
    return reply
      .header("Content-Type", "application/pdf")
      .header("Content-Disposition", `attachment; filename="${filename}"`)
      .send(pdfBuffer);
  });

  const analyst = new LedgerIqAnalystService(registry, onchain, defillama, coingecko, {
    apiKey: config.GEMINI_API_KEY,
    model: config.LLM_MODEL,
  });

  // ---------------------------------------------------------------------------
  // 5. Telegraph Live Catalog & Real Activity/Receipts Log
  // ---------------------------------------------------------------------------
  const AskRequestSchema = z.object({
    question: z.string().trim().min(2).max(500),
  });

  app.post("/api/v1/ask", async (req, reply) => {
    const parsed = AskRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid question", details: parsed.error.flatten() });
    }
    const result = await analyst.ask(parsed.data.question);
    return result;
  });
  app.get("/api/v1/telegraph/catalog", async () => {
    const [epoch, intents] = await Promise.all([
      providerManager.getEpoch().catch(() => null),
      providerManager.getIntents().catch(() => []),
    ]);
    const targetIds = new Set<string>(Object.values(TELEGRAPH_INTENTS));
    const coreIntents = intents.filter((i) => targetIds.has(i.intent_id));
    return {
      epoch,
      totalCanonicalIntents: intents.length,
      coreIntents,
    };
  });

  app.get("/api/v1/telegraph/activity", async () => {
    const activity = orchestrator.getGlobalTelegraphActivity(100);
    return {
      count: activity.length,
      settlementNetwork: SEPOLIA_CAIP2,
      activity,
    };
  });

  app.get("/api/v1/audit-logs", async () => ({
    count: audit.entries.length,
    entries: [...audit.entries].reverse().slice(0, 100),
  }));

  return { app, orchestrator, config };
}
