import { describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { buildApiServer } from "../app.js";
import { ProtocolRegistry } from "../modules/protocol-registry/service.js";
import { ReadOnlyOnChainService, type OnChainTokenVerification } from "../modules/onchain-baseline/viem-reader.js";
import { DefiLlamaConnector, type DefiLlamaProtocolFinancials } from "../modules/onchain-baseline/defillama.js";
import { CoinGeckoConnector, type CoinGeckoTokenSnapshot } from "../modules/onchain-baseline/coingecko.js";
import { ProviderManager } from "../modules/provider-manager/service.js";
import {
  DEFAULT_TELEGRAPH_DIAMOND,
  SEPOLIA_CAIP2,
  TelegraphClient,
} from "../modules/telegraph-client/client.js";
import { InMemoryPaymentLedgerStore, PaymentController } from "../modules/payment-controller/service.js";
import { InMemoryAuditLogger } from "../modules/audit-logging/service.js";
import { ResearchOrchestrator } from "../modules/orchestrator/service.js";
import { renderReportToPdfBuffer } from "../modules/reporting/service.js";
import { TELEGRAPH_INTENTS } from "@crypto-intel/shared";

const TEST_SIGNER_KEY = "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" as const;

async function waitForTerminalJob<T extends { status: string }>(
  getJob: () => Promise<T>,
  timeoutMs = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = await getJob();
    if (["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"].includes(job.status)) {
      return job;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Timed out waiting for research job to reach terminal state");
}

function makeStubBaselines() {
  const fakeOnchain = {
    getLatestBlockNumber: async () => 21_500_000n,
    verifyTokenSupply: async (): Promise<OnChainTokenVerification> => ({
      networkSlug: "ethereum-mainnet",
      chainId: 1,
      caip2Id: "eip155:1",
      rpcHost: "ethereum-rpc.publicnode.com",
      contractAddress: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984",
      blockNumber: 21_500_000n,
      observedAt: new Date().toISOString(),
      hasBytecode: true,
      symbol: "UNI",
      name: "Uniswap",
      decimals: 18,
      rawTotalSupply: "1000000000000000000000000000",
      normalizedTotalSupply: new Decimal("1000000000"),
      isProxy: false,
      proxyStandard: "NONE",
      implementationAddress: null,
    }),
    readTreasurySnapshot: async () => ({
      networkSlug: "ethereum-mainnet" as const,
      chainId: 1,
      rpcHost: "ethereum-rpc.publicnode.com",
      address: "0x1a9C8182C09F50C8318d769245beA52c32BE35BC" as `0x${string}`,
      blockNumber: 21_500_000n,
      observedAt: new Date().toISOString(),
      nativeBalanceWei: "5000000000000000000",
      nativeBalanceGwei: new Decimal("5000000000"),
      nativeBalanceEth: new Decimal("5"),
      txCount: 42,
    }),
  } as unknown as ReadOnlyOnChainService;

  const startMs = Date.parse("2026-09-20T00:00:00.000Z");
  const dailyPoints = Array.from({ length: 65 }, (_, i) => {
    const ts = Math.floor((startMs + i * 86_400_000) / 1000);
    return { timestampSec: ts, dateUtc: new Date(ts * 1000).toISOString().slice(0, 10), amountUsd: new Decimal("1000000") };
  });
  const revPoints = dailyPoints.map((p) => ({ ...p, amountUsd: new Decimal("150000") }));

  const fakeLlama = {
    fetchProtocolFinancials: async (): Promise<DefiLlamaProtocolFinancials> => ({
      slug: "uniswap",
      protocolName: "Uniswap",
      fetchedAt: new Date().toISOString(),
      sourceName: "DefiLlama Fees & Revenue API",
      operatorHost: "api.llama.fi",
      grossFees: {
        total24h: new Decimal("1000000"),
        total7d: new Decimal("7000000"),
        total30d: new Decimal("30000000"),
        totalAllTime: new Decimal("6000000000"),
        dailyPoints,
        endpointUrl: "https://api.llama.fi/summary/fees/uniswap?dataType=dailyFees",
      },
      protocolRevenue: {
        total24h: new Decimal("150000"),
        total7d: new Decimal("1050000"),
        total30d: new Decimal("4500000"),
        totalAllTime: new Decimal("70000000"),
        dailyPoints: revPoints,
        endpointUrl: "https://api.llama.fi/summary/fees/uniswap?dataType=dailyRevenue",
      },
      methodology: null,
      limitations: [],
    }),
  } as unknown as DefiLlamaConnector;

  const fakeCg = {
    fetchTokenSnapshot: async (): Promise<CoinGeckoTokenSnapshot> => ({
      coingeckoId: "uniswap",
      symbol: "UNI",
      name: "Uniswap",
      sourceName: "CoinGecko Markets API",
      operatorHost: "api.coingecko.com",
      endpointUrl: "https://api.coingecko.com/api/v3/coins/markets",
      fetchedAt: new Date().toISOString(),
      lastUpdated: new Date().toISOString(),
      priceUsd: new Decimal("4.75"),
      marketCapUsd: new Decimal("2880000000"),
      fdvUsd: new Decimal("4750000000"),
      volume24hUsd: new Decimal("150000000"),
      circulatingSupply: new Decimal("607000000"),
      reportedTotalSupply: new Decimal("885280418.79"), // Contradicts 1B on-chain
      maxSupply: new Decimal("1000000000"),
    }),
  } as unknown as CoinGeckoConnector;

  const fakeProviderMgr = {
    resolveMinerOperator: async (slug: string) => ({
      telegraphMinerId: `id-${slug}`,
      slug,
      name: slug,
      baseUrl: `https://${slug}.telegraph-miner.net`,
      operatorHost: `${slug}.telegraph-miner.net`,
    }),
  } as unknown as ProviderManager;

  return { fakeOnchain, fakeLlama, fakeCg, fakeProviderMgr };
}

function makeEscrowChallengeResponse(amount = "10000") {
  return new Response(
    JSON.stringify({
      error: "payment required",
      accepts: [
        {
          scheme: "escrow",
          network: SEPOLIA_CAIP2,
          payTo: DEFAULT_TELEGRAPH_DIAMOND,
          amount,
          extra: {
            message: `Telegraph Escrow Payment\nWallet: {from}\nAmount: ${amount} uUSDC\nNonce: {nonce}\nValid After: {validAfter}\nValid Before: {validBefore}`,
          },
        },
      ],
    }),
    { status: 402, headers: { "Content-Type": "application/json" } },
  );
}

describe("Phase 6 E2E — Controlled Full Pipeline Scenarios (Success, Gaps, Failed Payment, Budget Exceeded, Contradictions)", () => {
  it("Scenario 1 (COMPLETED): Executes full paid Sepolia flow, corroborates independent operators, detects CoinGecko contradiction, and generates valid PDF", async () => {
    const { fakeOnchain, fakeLlama, fakeCg, fakeProviderMgr } = makeStubBaselines();
    const mockFetch: typeof fetch = async (_url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (!headers["X-PAYMENT"]) return makeEscrowChallengeResponse("10000");

      const body = JSON.parse(String(init?.body ?? "{}")) as { intent?: string };
      let answer: Record<string, unknown> = {};
      let minerSlug = "livecert";
      if (body.intent === TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY) {
        answer = { total_supply: 1000000000 };
        minerSlug = "tsup-llama";
      } else if (body.intent === TELEGRAPH_INTENTS.WASH_TRADING_DETECTION) {
        answer = {
          subject: "Uniswap v3 (UNI)",
          verdict: "organic",
          wash_volume_pct: 1.8,
          signals: ["Broad LP and trader counterparty dispersion"],
          summary: "Observed activity appears predominantly organic.",
        };
        minerSlug = "txlens";
      } else if (body.intent === TELEGRAPH_INTENTS.ONCHAIN_METRIC_VERIFY) {
        answer = { balance_gwei: 5000000000, tx_count: 42, block: 21500000, chain: "ethereum" };
        minerSlug = "zk-ocm-live";
      } else if (body.intent === TELEGRAPH_INTENTS.TOKEN_HOLDER_COUNT) {
        answer = { holders_count: 382410, token_symbol: "UNI" };
        minerSlug = "chainwire-holder-count";
      }

      const receipt = { receipt_hash: `0xreceipt_${minerSlug}`, epoch: 77, amount_uusdc: "10000", miner_slug: minerSlug };
      return new Response(
        JSON.stringify({
          answer,
          miner_slug: minerSlug,
          fulfillment: { status: "complete", payments: [{ miner_slug: minerSlug, amount_uusdc: 10000 }] },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-PAYMENT-RESPONSE": Buffer.from(JSON.stringify(receipt)).toString("base64"),
          },
        },
      );
    };

    const client = new TelegraphClient({
      nodeUrl: "https://devnode.telegraphprotocol.com",
      apiUrl: "https://backend.telegraphprotocol.com",
      sepoliaRpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
      diamondAddress: DEFAULT_TELEGRAPH_DIAMOND,
      authMode: "sepolia_escrow",
      privateKey: TEST_SIGNER_KEY,
      maxBudgetUusdc: 10_000,
      requestTimeoutMs: 10_000,
      fetchImpl: mockFetch,
    });

    const audit = new InMemoryAuditLogger();
    const guardrails = {
      maxJobBudgetUsd: new Decimal("0.50"),
      maxDailyBudgetUsd: new Decimal("5.00"),
      maxTelegraphCallsPerJob: 6,
      defaultReserveUusdc: 10_000n,
      dryRunDefault: false,
    };
    const controller = new PaymentController(client, new InMemoryPaymentLedgerStore(), audit, guardrails);
    const orchestrator = new ResearchOrchestrator(
      new ProtocolRegistry(),
      fakeOnchain,
      fakeLlama,
      fakeCg,
      fakeProviderMgr,
      client,
      controller,
      audit,
      guardrails,
    );

    const queued = orchestrator.enqueueJob({ protocolSlug: "uniswap-v3", windowDays: 30, dryRun: false });
    await waitForTerminalJob(async () => orchestrator.getJob(queued.id)!);
    const done = orchestrator.getJob(queued.id)!;

    expect(done.status).toBe("COMPLETED");
    expect(done.gaps).toHaveLength(0);
    expect(done.telegraphCallsUsed).toBe(4);
    expect(done.totalSpentUsd.toFixed(4)).toBe("0.0400");
    expect(done.telegraphActivity.every((a) => a.receiptHash?.startsWith("0xreceipt_"))).toBe(true);

    // Independent operator corroboration verified (viem RPC + tsup-llama + CoinGecko = 3 operators)
    expect(done.supplyReconciliation?.independentOperatorCount).toBe(3);
    // Contradictory CoinGecko total supply caught explicitly
    expect(
      done.supplyReconciliation?.discrepancies.some((d) => d.severity === "CONTRADICTION" && d.comparedSource.includes("CoinGecko")),
    ).toBe(true);

    // Valid PDF binary generated
    const pdfBuf = renderReportToPdfBuffer(done.report!);
    expect(pdfBuf.subarray(0, 8).toString("utf8")).toBe("%PDF-1.4");
    expect(pdfBuf.length).toBeGreaterThan(1000);
  });

  it("Scenario 2 (COMPLETED_WITH_GAPS + Partial Telegraph Failure): Degrades gracefully when WASH_TRADING_DETECTION_GENERAL has no active miner", async () => {
    const { fakeOnchain, fakeLlama, fakeCg, fakeProviderMgr } = makeStubBaselines();
    const mockFetch: typeof fetch = async (_url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (!headers["X-PAYMENT"]) return makeEscrowChallengeResponse("10000");

      const body = JSON.parse(String(init?.body ?? "{}")) as { intent?: string };
      if (body.intent === TELEGRAPH_INTENTS.WASH_TRADING_DETECTION) {
        return new Response(JSON.stringify({ error: "no active miner for WASH_TRADING_DETECTION_GENERAL" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }
      const receipt = { receipt_hash: "0xpartial_ok", epoch: 77, amount_uusdc: "10000" };
      const answer =
        body.intent === TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY
          ? { total_supply: 1000000000 }
          : body.intent === TELEGRAPH_INTENTS.ONCHAIN_METRIC_VERIFY
            ? { balance_gwei: 5000000000 }
            : { holders_count: 300000 };
      return new Response(
        JSON.stringify({ answer, miner_slug: "tsup-llama", fulfillment: { status: "complete", payments: [{ amount_uusdc: 10000 }] } }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-PAYMENT-RESPONSE": Buffer.from(JSON.stringify(receipt)).toString("base64"),
          },
        },
      );
    };

    const client = new TelegraphClient({
      nodeUrl: "https://devnode.telegraphprotocol.com",
      apiUrl: "https://backend.telegraphprotocol.com",
      sepoliaRpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
      diamondAddress: DEFAULT_TELEGRAPH_DIAMOND,
      authMode: "sepolia_escrow",
      privateKey: TEST_SIGNER_KEY,
      maxBudgetUusdc: 10_000,
      requestTimeoutMs: 10_000,
      fetchImpl: mockFetch,
    });

    const audit = new InMemoryAuditLogger();
    const guardrails = {
      maxJobBudgetUsd: new Decimal("0.50"),
      maxDailyBudgetUsd: new Decimal("5.00"),
      maxTelegraphCallsPerJob: 6,
      defaultReserveUusdc: 10_000n,
      dryRunDefault: false,
    };
    const orchestrator = new ResearchOrchestrator(
      new ProtocolRegistry(),
      fakeOnchain,
      fakeLlama,
      fakeCg,
      fakeProviderMgr,
      client,
      new PaymentController(client, new InMemoryPaymentLedgerStore(), audit, guardrails),
      audit,
      guardrails,
    );

    const queued = orchestrator.enqueueJob({ protocolSlug: "uniswap-v3", windowDays: 30, dryRun: false });
    await waitForTerminalJob(async () => orchestrator.getJob(queued.id)!);
    const done = orchestrator.getJob(queued.id)!;

    expect(done.status).toBe("COMPLETED_WITH_GAPS");
    expect(done.gaps.some((g) => g.intentId === TELEGRAPH_INTENTS.WASH_TRADING_DETECTION)).toBe(true);
    expect(done.washActivity?.verdict).toBe("UNAVAILABLE");
    expect(done.washActivity?.verificationStatus).toBe("UNAVAILABLE");
    // Other 3 intents still succeeded & billed ($0.03), failed wash intent billed $0.00!
    expect(done.totalSpentUsd.toFixed(4)).toBe("0.0300");
    expect(done.supplyReconciliation?.authoritativeTotalSupply?.toFixed(0)).toBe("1000000000");
  });

  it("Scenario 3 (Budget Exceeded + Failed Payment): Enforces MAX_JOB_BUDGET_USD cap and releases refused escrow holds", async () => {
    const { fakeOnchain, fakeLlama, fakeCg, fakeProviderMgr } = makeStubBaselines();
    const mockFetch: typeof fetch = async (_url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (!headers["X-PAYMENT"]) return makeEscrowChallengeResponse("10000");
      const body = JSON.parse(String(init?.body ?? "{}")) as { intent?: string };
      // First call succeeds ($0.01); subsequent calls blocked by $0.015 budget cap!
      if (body.intent === TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY) {
        return new Response(
          JSON.stringify({ answer: { total_supply: 1000000000 }, miner_slug: "tsup-llama", fulfillment: { status: "complete", payments: [{ amount_uusdc: 10000 }] } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ error: "insufficient escrow balance" }), { status: 402 });
    };

    const client = new TelegraphClient({
      nodeUrl: "https://devnode.telegraphprotocol.com",
      apiUrl: "https://backend.telegraphprotocol.com",
      sepoliaRpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
      diamondAddress: DEFAULT_TELEGRAPH_DIAMOND,
      authMode: "sepolia_escrow",
      privateKey: TEST_SIGNER_KEY,
      maxBudgetUusdc: 10_000,
      requestTimeoutMs: 10_000,
      fetchImpl: mockFetch,
    });

    const audit = new InMemoryAuditLogger();
    const guardrails = {
      maxJobBudgetUsd: new Decimal("0.015"), // Allows ONLY 1 call of $0.01!
      maxDailyBudgetUsd: new Decimal("5.00"),
      maxTelegraphCallsPerJob: 6,
      defaultReserveUusdc: 10_000n,
      dryRunDefault: false,
    };
    const orchestrator = new ResearchOrchestrator(
      new ProtocolRegistry(),
      fakeOnchain,
      fakeLlama,
      fakeCg,
      fakeProviderMgr,
      client,
      new PaymentController(client, new InMemoryPaymentLedgerStore(), audit, guardrails),
      audit,
      guardrails,
    );

    const queued = orchestrator.enqueueJob({ protocolSlug: "uniswap-v3", windowDays: 30, dryRun: false });
    await waitForTerminalJob(async () => orchestrator.getJob(queued.id)!);
    const done = orchestrator.getJob(queued.id)!;

    expect(done.status).toBe("COMPLETED_WITH_GAPS");
    expect(done.totalSpentUsd.toFixed(4)).toBe("0.0100");
    expect(done.gaps.some((g) => g.reason.includes("DENIED_JOB_CAP"))).toBe(true);
    expect(audit.entries.some((e) => e.action === "PAYMENT_BUDGET_DENIED")).toBe(true);
  });
});

describe("Phase 6 Live Golden-Path Fastify API E2E — Uniswap v3 & Aave v3 + PDF Export", () => {
  it("runs complete live Fastify API workflows for Uniswap v3 and Aave v3, verifying income statement, evidence, proxy detection, and PDF export", async () => {
    const { app } = await buildApiServer({
      envOverride: {
        NODE_ENV: "test",
        TELEGRAPH_DRY_RUN: "true",
        DEMO_BYPASS_AUTH: "true",
      },
    });

    try {
      // 1. Verify Health & Strict Sepolia vs Mainnet separation
      const healthRes = await app.inject({ method: "GET", url: "/api/v1/health" });
      expect(healthRes.statusCode).toBe(200);
      const health = healthRes.json();
      expect(health.settlementLayer.caip2Id).toBe("eip155:11155111");
      expect(health.researchLayer.caip2Id).toBe("eip155:1");
      expect(health.reviewerBypassAuth).toBe(true);

      // 2. Run BOTH Golden-Path Protocols through the live async REST API
      for (const slug of ["uniswap-v3", "aave-v3"] as const) {
        const createRes = await app.inject({
          method: "POST",
          url: "/api/v1/research-jobs",
          payload: { protocolSlug: slug, windowDays: 30 },
        });
        expect(createRes.statusCode).toBe(202);
        const jobId = createRes.json().job.id as string;

        const finalJob = await waitForTerminalJob(async () => {
          const r = await app.inject({ method: "GET", url: `/api/v1/research-jobs/${jobId}` });
          return r.json().job;
        }, 35_000);

        expect(finalJob.status).toBe("COMPLETED_WITH_GAPS"); // Honest dryRun gap disclosure

        const [incRes, supRes, evRes, pdfRes] = await Promise.all([
          app.inject({ method: "GET", url: `/api/v1/research-jobs/${jobId}/income-statement` }),
          app.inject({ method: "GET", url: `/api/v1/research-jobs/${jobId}/token-supply` }),
          app.inject({ method: "GET", url: `/api/v1/research-jobs/${jobId}/evidence` }),
          app.inject({ method: "GET", url: `/api/v1/research-jobs/${jobId}/report/pdf` }),
        ]);

        expect(incRes.statusCode).toBe(200);
        expect(incRes.json().ready).toBe(true);
        expect(evRes.json().count).toBeGreaterThanOrEqual(2);

        const sup = supRes.json();
        if (slug === "uniswap-v3") {
          expect(sup.onchainToken.normalizedTotalSupply).toBe("1000000000.000000");
        } else {
          expect(sup.onchainToken.normalizedTotalSupply).toBe("16000000.000000");
          expect(sup.onchainToken.isProxy).toBe(true);
        }

        // Verify valid PDF binary response
        expect(pdfRes.statusCode).toBe(200);
        expect(pdfRes.headers["content-type"]).toContain("application/pdf");
        expect(pdfRes.rawPayload.subarray(0, 8).toString("utf8")).toBe("%PDF-1.4");
      }
    } finally {
      await app.close();
    }
  }, 60_000);
});
