import { describe, expect, it } from "vitest";
import { Decimal } from "decimal.js";
import { InMemoryAuditLogger } from "../audit-logging/service.js";
import { evaluateIndependentCorroboration } from "../evidence-receipts/service.js";
import { DEFAULT_TELEGRAPH_DIAMOND, SEPOLIA_CAIP2, TelegraphClient } from "../telegraph-client/client.js";
import { computeTelegraphIdempotencyKey } from "./idempotency.js";
import {
  BudgetLimitExceededError,
  InMemoryPaymentLedgerStore,
  PaymentController,
} from "./service.js";
import { TELEGRAPH_INTENTS } from "@crypto-intel/shared";

const TEST_KEY = "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" as const;

function makeMockPaidClient(statusOnSecondCall = 200, billedUusdc = 10_000) {
  let networkCalls = 0;
  const mockFetch: typeof fetch = async () => {
    networkCalls++;
    if (networkCalls % 2 === 1) {
      return new Response(
        JSON.stringify({
          error: "payment required",
          accepts: [
            {
              scheme: "escrow",
              network: SEPOLIA_CAIP2,
              payTo: DEFAULT_TELEGRAPH_DIAMOND,
              amount: "10000",
              extra: {
                message: "Wallet: {from}\nNonce: {nonce}\nValid After: {validAfter}\nValid Before: {validBefore}",
              },
            },
          ],
        }),
        { status: 402, headers: { "Content-Type": "application/json" } },
      );
    }

    if (statusOnSecondCall !== 200) {
      return new Response(JSON.stringify({ error: "insufficient escrow balance" }), {
        status: statusOnSecondCall,
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(
      JSON.stringify({
        answer: { verdict: "organic", wash_volume_pct: 1.5 },
        miner_slug: "txlens",
        fulfillment: { status: "complete", payments: [{ miner_slug: "txlens", amount_uusdc: billedUusdc }] },
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "X-PAYMENT-RESPONSE": Buffer.from(
            JSON.stringify({ receipt_hash: "0xabc123", amount_uusdc: String(billedUusdc), epoch: 76 }),
          ).toString("base64"),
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
    privateKey: TEST_KEY,
    maxBudgetUusdc: 100_000,
    requestTimeoutMs: 10_000,
    fetchImpl: mockFetch,
  });

  return { client, getNetworkCalls: () => networkCalls };
}

describe("PaymentController — Idempotency, Budget Caps & Corroboration", () => {
  it("computes key-order-invariant SHA-256 idempotency keys", () => {
    const k1 = computeTelegraphIdempotencyKey({
      jobId: "job-1",
      intentId: "ONCHAIN_METRIC_VERIFY_GENERAL",
      normalizedInput: { address: "0x123", block: 21000000, chain: "ethereum" },
      timeWindow: "30d",
    });
    const k2 = computeTelegraphIdempotencyKey({
      jobId: "job-1",
      intentId: "onchain_metric_verify_general",
      normalizedInput: { chain: "ethereum", block: 21000000, address: "0x123" },
      timeWindow: "30d",
    });
    expect(k1).toBe(k2);
    expect(k1).toHaveLength(64);
  });

  it("prevents double-spend by replaying identical requests via idempotency key", async () => {
    const { client, getNetworkCalls } = makeMockPaidClient(200, 10_000);
    const store = new InMemoryPaymentLedgerStore();
    const audit = new InMemoryAuditLogger();
    const controller = new PaymentController(client, store, audit, {
      maxJobBudgetUsd: new Decimal("0.50"),
      maxDailyBudgetUsd: new Decimal("5.00"),
      maxTelegraphCallsPerJob: 6,
      defaultReserveUusdc: 10_000n,
      dryRunDefault: false,
    });

    const req = {
      jobId: "job-uni-1",
      settlementNetworkId: "sepolia-id",
      intentId: TELEGRAPH_INTENTS.WASH_TRADING_DETECTION,
      params: { subject: "UNI/USDC Uniswap v3" },
      timeWindow: "30d",
    };

    const first = await controller.purchaseIntelligence(req);
    expect(first.replayed).toBe(false);
    expect(first.execution?.billedUsd.toFixed(6)).toBe("0.010000");
    expect(getNetworkCalls()).toBe(2);

    const second = await controller.purchaseIntelligence(req);
    expect(second.replayed).toBe(true);
    expect(second.telegraphRequestId).toBe(first.telegraphRequestId);
    expect(getNetworkCalls()).toBe(2); // Zero additional outbound calls!
  });

  it("enforces MAX_JOB_BUDGET_USD and MAX_TELEGRAPH_CALLS_PER_JOB strictly", async () => {
    const { client } = makeMockPaidClient(200, 10_000);
    const store = new InMemoryPaymentLedgerStore();
    const audit = new InMemoryAuditLogger();
    const controller = new PaymentController(client, store, audit, {
      maxJobBudgetUsd: new Decimal("0.015"),
      maxDailyBudgetUsd: new Decimal("5.00"),
      maxTelegraphCallsPerJob: 5,
      defaultReserveUusdc: 10_000n, // $0.01 per call
      dryRunDefault: false,
    });

    await controller.purchaseIntelligence({
      jobId: "job-cap-1",
      settlementNetworkId: "sepolia-id",
      intentId: TELEGRAPH_INTENTS.WASH_TRADING_DETECTION,
      params: { subject: "UNI" },
      timeWindow: "30d",
    });

    await expect(
      controller.purchaseIntelligence({
        jobId: "job-cap-1",
        settlementNetworkId: "sepolia-id",
        intentId: TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY,
        params: { token: "UNI" },
        timeWindow: "30d",
      }),
    ).rejects.toThrow(BudgetLimitExceededError);

    expect(audit.entries.some((e) => e.action === "PAYMENT_BUDGET_DENIED")).toBe(true);
  });

  it("releases reserved budget when Telegraph refuses an ask (HTTP 402 insufficient escrow)", async () => {
    const { client } = makeMockPaidClient(402, 0);
    const store = new InMemoryPaymentLedgerStore();
    const audit = new InMemoryAuditLogger();
    const controller = new PaymentController(client, store, audit, {
      maxJobBudgetUsd: new Decimal("0.01"),
      maxDailyBudgetUsd: new Decimal("5.00"),
      maxTelegraphCallsPerJob: 5,
      defaultReserveUusdc: 10_000n,
      dryRunDefault: false,
    });

    const res = await controller.purchaseIntelligence({
      jobId: "job-refuse-1",
      settlementNetworkId: "sepolia-id",
      intentId: TELEGRAPH_INTENTS.WASH_TRADING_DETECTION,
      params: { subject: "AAVE" },
      timeWindow: "30d",
    });

    expect(res.execution?.outcome).toBe("REFUSED");
    expect(res.execution?.billedUusdc).toBe(0n);
    // Stored reservation must be freed to $0
    const stored = store.requests.get(res.idempotencyKey);
    expect(stored?.reservedUsd.toFixed(6)).toBe("0.000000");
  });

  it("never counts two miners from the same operatorHost as independent corroboration", () => {
    const sameOperator = evaluateIndependentCorroboration([
      {
        dataSource: "Telegraph:ONCHAIN_METRIC_VERIFY_GENERAL",
        providerSlug: "ocm-eth-balance",
        baseUrl: "https://omni-chat.13.237.89.59.sslip.io",
      },
      {
        dataSource: "Telegraph:ONCHAIN_METRIC_VERIFY_GENERAL",
        providerSlug: "ocm-eth-balance-1rpc",
        baseUrl: "https://omni-chat.13.237.89.59.sslip.io",
      },
    ]);
    expect(sameOperator.totalSources).toBe(2);
    expect(sameOperator.independentOperatorCount).toBe(1);
    expect(sameOperator.collapsedSameOperatorCount).toBe(1);
    expect(sameOperator.hasIndependentCorroboration).toBe(false);

    const independent = evaluateIndependentCorroboration([
      {
        dataSource: "Telegraph:TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL",
        operatorHost: "telegraph-verify.margyn.workers.dev",
      },
      {
        dataSource: "Mainnet RPC:viem",
        operatorHost: "ethereum-rpc.publicnode.com",
      },
    ]);
    expect(independent.independentOperatorCount).toBe(2);
    expect(independent.hasIndependentCorroboration).toBe(true);
  });
});
