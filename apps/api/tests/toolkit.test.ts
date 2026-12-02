import { describe, expect, it } from "vitest";
import { CryptoToolkitService } from "../src/modules/toolkit/service.js";
import { DEFAULT_TELEGRAPH_DIAMOND, TelegraphClient } from "../src/modules/telegraph-client/client.js";
import { ProviderManager } from "../src/modules/provider-manager/service.js";
import { InMemoryAuditLogger } from "../src/modules/audit-logging/service.js";

describe("CryptoToolkitService — 4 Everyday Crypto Tools", () => {
  it("normalizes Sanctions, Fraud Risk, Tx Lookup, and Gas Price Telegraph responses cleanly", async () => {
    const mockFetch: typeof fetch = async (url, init) => {
      const u = String(url);
      if (u.includes("/leaderboard/miners")) {
        return new Response(JSON.stringify({ epoch: 104, intents: {} }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (u.includes("/engine/v1/miners")) {
        return new Response(JSON.stringify({ miners: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      const body = JSON.parse(String(init?.body ?? "{}")) as { intent?: string };
      if (body.intent === "SANCTIONS_SCREENING_MATCH_GENERAL") {
        return new Response(
          JSON.stringify({
            result: {
              miner_name: "Cachet Sanctions",
              result: { name: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984", matched: false, lists: ["OFAC SDN", "EU"], match_score: 0.02 },
            },
            receipt: { receipt_hash: "0xsanc123", amount_uusdc: 10000 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (body.intent === "FRAUD_DETECTION_GENERAL") {
        return new Response(
          JSON.stringify({
            result: {
              miner_name: "RiskWire",
              result: { subject: "0xdead", verdict: "SUSPICIOUS", risk_score: 0.68, signals: ["Newly funded drainer pattern"], summary: "Elevated risk indicators observed." },
            },
            receipt: { receipt_hash: "0xfraud123", amount_uusdc: 10000 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (body.intent === "ONCHAIN_TX_LOOKUP_GENERAL") {
        return new Response(
          JSON.stringify({
            result: {
              miner_name: "TxLens",
              result: { tx_hash: "0x" + "a".repeat(64), status: "confirmed", from: "0x1111111111111111111111111111111111111111", to: "0x2222222222222222222222222222222222222222", block_number: 21500000, value_eth: 0.5 },
            },
            receipt: { receipt_hash: "0xtx123", amount_uusdc: 10000 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          result: {
            miner_name: "TxLens",
            result: { chain: "ethereum", gas_price_gwei: 8.4, transfer_fee_usd: 0.48, as_of: "2026-12-02T23:00:00Z" },
          },
          receipt: { receipt_hash: "0xgas123", amount_uusdc: 10000 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const client = new TelegraphClient({
      nodeUrl: "https://devnode.telegraphprotocol.com",
      apiUrl: "https://backend.telegraphprotocol.com",
      sepoliaRpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
      diamondAddress: DEFAULT_TELEGRAPH_DIAMOND,
      authMode: "anjoman_key",
      apiKey: "anjoman_test_key",
      maxBudgetUusdc: 10_000,
      requestTimeoutMs: 15_000,
      fetchImpl: mockFetch,
    });
    const pm = new ProviderManager("https://devnode.telegraphprotocol.com");
    pm.getRankedMinersForIntent = async () => ({ epoch: 104, miners: [] });
    pm.resolveMinerOperator = async (slug) => ({
      telegraphMinerId: slug,
      slug,
      name: slug,
      baseUrl: null,
      operatorHost: `miner:${slug.toLowerCase()}`,
    });
    const toolkit = new CryptoToolkitService(client, pm, new InMemoryAuditLogger());

    const sanc = await toolkit.checkSanctions("0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984");
    expect(sanc.severity).toBe("safe");
    expect(sanc.data.matched).toBe(false);
    expect(sanc.receipt.receiptHash).toBe("0xsanc123");

    const fraud = await toolkit.checkFraudRisk("0xdead");
    expect(fraud.severity).toBe("caution");
    expect(fraud.data.riskScorePct).toBe(68);
    expect(fraud.receipt.receiptHash).toBe("0xfraud123");

    const tx = await toolkit.lookupTransaction("0x" + "a".repeat(64), "ethereum");
    expect(tx.severity).toBe("safe");
    expect(tx.plainEnglish).toContain("0.5 ETH");
    expect(tx.receipt.receiptHash).toBe("0xtx123");

    const gas = await toolkit.checkGasPrice("ethereum");
    expect(gas.severity).toBe("safe");
    expect(gas.data.feeTier).toBe("LOW");
    expect(gas.receipt.receiptHash).toBe("0xgas123");
  });
});
