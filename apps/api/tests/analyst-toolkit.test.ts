import { describe, it, expect, vi } from "vitest";
import { LedgerIqAnalystService } from "../src/modules/ai-analyst/service.js";
import type { CryptoToolkitService, ToolkitRunResult } from "../src/modules/toolkit/service.js";

function makeStubToolkit(): CryptoToolkitService {
  const baseReceipt = {
    settlementNetwork: "eip155:11155111",
    settlementRail: "ANJOMAN_ESCROW",
    billedUsd: "0.010000",
    minerSlug: "txlens",
    operatorHost: "telegraph-onchain-tx-lookup-miner.onrender.com",
    receiptHash: "0xabc1234567890",
    httpStatus: 200,
  };

  return {
    checkGasPrice: vi.fn(async (chain = "ethereum"): Promise<ToolkitRunResult> => ({
      tool: "gas",
      intentId: "GAS_PRICE_GENERAL",
      status: "SUCCEEDED",
      severity: "safe",
      headline: `Low Fees on ${chain.charAt(0).toUpperCase() + chain.slice(1)} — 0.02 gwei`,
      plainEnglish: `Great time to transact on ${chain}. Current base gas is 0.02 gwei (~$0.0001 for a standard transfer).`,
      data: { chain, gasPriceGwei: 0.02, transferFeeUsd: 0.0001, feeTier: "LOW", asOf: "2026-12-03T00:00:00Z" },
      disclaimer: "Snapshot from live Telegraph miner.",
      receipt: baseReceipt,
      rawResponse: {},
      checkedAt: new Date().toISOString(),
    })),
    checkSanctions: vi.fn(async (subject: string): Promise<ToolkitRunResult> => ({
      tool: "sanctions",
      intentId: "SANCTIONS_SCREENING_MATCH_GENERAL",
      status: "SUCCEEDED",
      severity: "danger",
      headline: "Sanctions List Match Flagged",
      plainEnglish: `"${subject}" matched OFAC SDN with a 98.0% match score.`,
      data: { screenedName: subject, matched: true, matchScorePct: 98, listsChecked: ["OFAC SDN"], matches: [subject] },
      disclaimer: "Informational only.",
      receipt: { ...baseReceipt, minerSlug: "cachet-sanctions", operatorHost: "sanctions.ajkadri.dev" },
      rawResponse: {},
      checkedAt: new Date().toISOString(),
    })),
    checkFraudRisk: vi.fn(async (subject: string): Promise<ToolkitRunResult> => ({
      tool: "fraud",
      intentId: "FRAUD_DETECTION_GENERAL",
      status: "SUCCEEDED",
      severity: "safe",
      headline: "Low Fraud Risk (10%)",
      plainEnglish: `Miner classified "${subject}" as LOW.`,
      data: { subject, verdict: "LOW", riskScorePct: 10, signals: [], summary: "No adverse signals." },
      disclaimer: "Risk indicator only.",
      receipt: baseReceipt,
      rawResponse: {},
      checkedAt: new Date().toISOString(),
    })),
    lookupTransaction: vi.fn(async (txHash: string, chain = "ethereum"): Promise<ToolkitRunResult> => ({
      tool: "tx_lookup",
      intentId: "ONCHAIN_TX_LOOKUP_GENERAL",
      status: "SUCCEEDED",
      severity: "safe",
      headline: `Confirmed on ${chain.charAt(0).toUpperCase() + chain.slice(1)}`,
      plainEnglish: `Transaction succeeded in block #46,147.`,
      data: {
        txHash,
        chain,
        txStatus: "confirmed",
        from: "0x1111111111111111111111111111111111111111",
        to: "0x2222222222222222222222222222222222222222",
        blockNumber: 46147,
        valueNative: 1.5,
        nativeSymbol: "ETH",
      },
      disclaimer: "Retrieved via Telegraph.",
      receipt: baseReceipt,
      rawResponse: {},
      checkedAt: new Date().toISOString(),
    })),
  } as unknown as CryptoToolkitService;
}

describe("LedgerIqAnalystService — Crypto Toolkit tool integration", () => {
  const stubToolkit = makeStubToolkit();
  const analyst = new LedgerIqAnalystService(
    { getBySlug: () => undefined } as never,
    {} as never,
    {} as never,
    {} as never,
    { toolkit: stubToolkit },
  );

  it("routes live gas questions to check_live_gas_prices with detected chain", async () => {
    const res = await analyst.ask("How much is gas on Base right now?");
    expect(res.toolsUsed).toEqual(["check_live_gas_prices"]);
    expect(res.highlights[0]?.label).toBe("Base Gas Price");
    expect(res.answer).toContain("Low Fees on Base");
    expect(stubToolkit.checkGasPrice).toHaveBeenCalledWith("base");
  });

  it("routes sanctions questions to screen_wallet_sanctions", async () => {
    const addr = "0x8589427373D6D84E98730D7795D8f6f8731FDA16";
    const res = await analyst.ask(`Is ${addr} sanctioned?`);
    expect(res.toolsUsed).toEqual(["screen_wallet_sanctions"]);
    expect(res.highlights[0]?.value).toBe("MATCH FLAGGED");
    expect(stubToolkit.checkSanctions).toHaveBeenCalledWith(addr);
  });

  it("routes 64-hex tx hashes to explain_onchain_tx", async () => {
    const tx = "0x" + "ab".repeat(32);
    const res = await analyst.ask(`Explain tx ${tx} on arbitrum`);
    expect(res.toolsUsed).toEqual(["explain_onchain_tx"]);
    expect(res.highlights[0]?.label).toBe("ARBITRUM Tx Status");
    expect(stubToolkit.lookupTransaction).toHaveBeenCalledWith(tx, "arbitrum");
  });

  it("routes fraud questions to detect_wallet_fraud", async () => {
    const addr = "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984";
    const res = await analyst.ask(`Check fraud risk for ${addr}`);
    expect(res.toolsUsed).toEqual(["detect_wallet_fraud"]);
    expect(res.highlights[0]?.value).toBe("LOW");
    expect(stubToolkit.checkFraudRisk).toHaveBeenCalledWith(addr);
  });
});
