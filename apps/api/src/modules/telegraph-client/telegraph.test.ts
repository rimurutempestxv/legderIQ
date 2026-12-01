import { describe, expect, it } from "vitest";
import { verifyMessage } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  DEFAULT_TELEGRAPH_DIAMOND,
  SEPOLIA_CAIP2,
  SettlementPolicyError,
  TelegraphClient,
} from "./client.js";
import { ProviderManager } from "../provider-manager/service.js";
import { TELEGRAPH_INTENTS } from "@crypto-intel/shared";

// Deterministic test-only private key (never funded; used strictly for EIP-191 signature verification)
const TEST_PRIVATE_KEY = "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" as const;

const SAMPLE_ESCROW_TEMPLATE = [
  "Telegraph Escrow Payment",
  "",
  "Wallet: {from}",
  `Pay To: ${DEFAULT_TELEGRAPH_DIAMOND.toLowerCase()}`,
  `Network: ${SEPOLIA_CAIP2}`,
  "Amount: 10000 uUSDC",
  "Resource: /v1/ask",
  "Nonce: {nonce}",
  "Valid After: {validAfter}",
  "Valid Before: {validBefore}",
].join("\n");

describe("TelegraphClient — Sepolia Escrow Policy & EIP-191 Signing", () => {
  it("strictly rejects Base Sepolia (eip155:84532) when Ethereum Sepolia escrow is absent", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: "payment required",
          accepts: [
            {
              scheme: "exact",
              network: "eip155:84532",
              payTo: "0xC0A3FB6d3F1f4B54617d29ffbdA4663Af5F96e2e",
              amount: "10000",
            },
          ],
        }),
        { status: 402, headers: { "Content-Type": "application/json" } },
      );

    const client = new TelegraphClient({
      nodeUrl: "https://devnode.telegraphprotocol.com",
      apiUrl: "https://backend.telegraphprotocol.com",
      sepoliaRpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
      diamondAddress: DEFAULT_TELEGRAPH_DIAMOND,
      authMode: "sepolia_escrow",
      privateKey: TEST_PRIVATE_KEY,
      maxBudgetUusdc: 100_000,
      requestTimeoutMs: 15_000,
      fetchImpl: mockFetch,
    });

    await expect(
      client.executeAsk({
        intentId: TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY,
        params: { token: "UNI ethereum" },
      }),
    ).rejects.toThrow(SettlementPolicyError);
  });

  it("signs a valid EIP-191 Sepolia escrow X-PAYMENT header and parses billed cost + receipt", async () => {
    const account = privateKeyToAccount(TEST_PRIVATE_KEY);
    let callCount = 0;
    let capturedPaymentHeader: string | null = null;

    const mockFetch: typeof fetch = async (_url, init) => {
      callCount++;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            error: "payment required",
            accepts: [
              { scheme: "exact", network: "eip155:84532", payTo: "0xC0A3FB6d3F1f4B54617d29ffbdA4663Af5F96e2e", amount: "10000" },
              {
                scheme: "escrow",
                network: SEPOLIA_CAIP2,
                payTo: DEFAULT_TELEGRAPH_DIAMOND,
                amount: "10000",
                extra: { message: SAMPLE_ESCROW_TEMPLATE, signWith: "personal_sign (EIP-191)" },
              },
            ],
          }),
          { status: 402, headers: { "Content-Type": "application/json" } },
        );
      }

      const headers = init?.headers as Record<string, string>;
      capturedPaymentHeader = headers["X-PAYMENT"] ?? null;
      const receiptJson = {
        receipt_hash: "0xdeadbeef00112233445566778899aabbccddeeff",
        epoch: 76,
        amount_uusdc: "10000",
        miner_slug: "tsup-llama",
      };
      return new Response(
        JSON.stringify({
          answer: { total_supply: 1000000000 },
          miner_slug: "tsup-llama",
          fulfillment: {
            status: "complete",
            payments: [{ miner_slug: "tsup-llama", amount_uusdc: 10000 }],
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "X-PAYMENT-RESPONSE": Buffer.from(JSON.stringify(receiptJson)).toString("base64"),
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
      privateKey: TEST_PRIVATE_KEY,
      maxBudgetUusdc: 100_000,
      requestTimeoutMs: 15_000,
      fetchImpl: mockFetch,
    });

    const result = await client.executeAsk({
      intentId: TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY,
      params: { token: "UNI 0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984 ethereum" },
    });

    expect(callCount).toBe(2);
    expect(result.outcome).toBe("SUCCEEDED");
    expect(result.settlementNetwork).toBe(SEPOLIA_CAIP2);
    expect(result.billedUusdc).toBe(10_000n);
    expect(result.billedUsd.toFixed(6)).toBe("0.010000");
    expect(result.receiptHash).toBe("0xdeadbeef00112233445566778899aabbccddeeff");
    expect(result.minerSlug).toBe("tsup-llama");
    expect(capturedPaymentHeader).toBeTruthy();

    // Cryptographically verify the EIP-191 signature recovered from X-PAYMENT
    const envelope = JSON.parse(Buffer.from(capturedPaymentHeader!, "base64").toString("utf8"));
    expect(envelope.scheme).toBe("escrow");
    expect(envelope.network).toBe(SEPOLIA_CAIP2);
    const reconstructedMsg = SAMPLE_ESCROW_TEMPLATE
      .replaceAll("{from}", envelope.payload.authorization.from.toLowerCase())
      .replaceAll("{nonce}", envelope.payload.authorization.nonce)
      .replaceAll("{validAfter}", envelope.payload.authorization.validAfter)
      .replaceAll("{validBefore}", envelope.payload.authorization.validBefore);

    const validSig = await verifyMessage({
      address: account.address,
      message: reconstructedMsg,
      signature: envelope.payload.signature,
    });
    expect(validSig).toBe(true);
  });

  it("verifies live Telegraph devnode 402 Ethereum Sepolia escrow challenge in dryRun mode", async () => {
    const client = new TelegraphClient({
      nodeUrl: "https://devnode.telegraphprotocol.com",
      apiUrl: "https://backend.telegraphprotocol.com",
      sepoliaRpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
      diamondAddress: DEFAULT_TELEGRAPH_DIAMOND,
      authMode: "sepolia_escrow",
      maxBudgetUusdc: 100_000,
      requestTimeoutMs: 20_000,
    });

    const dryRes = await client.executeAsk({
      intentId: TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY,
      params: { token: "UNI 0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984 ethereum" },
      dryRun: true,
    });

    expect(dryRes.outcome).toBe("DRY_RUN");
    expect(dryRes.httpStatus).toBe(402);
    expect(dryRes.settlementNetwork).toBe(SEPOLIA_CAIP2);
    expect(dryRes.payeeContract.toLowerCase()).toBe(DEFAULT_TELEGRAPH_DIAMOND.toLowerCase());
    expect(dryRes.quotedUusdc).toBeGreaterThan(0n);
    expect(dryRes.billedUusdc).toBe(0n);

    const providerMgr = new ProviderManager("https://devnode.telegraphprotocol.com");
    const epoch = await providerMgr.getEpoch();
    expect(epoch.current_epoch).toBeGreaterThan(0);
  }, 25_000);

  it("omits max_budget_usdc in anjoman_key mode and sends Bearer auth to /engine/ask", async () => {
    let capturedUrl = "";
    let capturedBody: Record<string, unknown> = {};
    let capturedAuth = "";

    const mockFetch: typeof fetch = async (url, init) => {
      capturedUrl = String(url);
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      capturedAuth = (init?.headers as Record<string, string>)?.Authorization ?? "";
      return new Response(
        JSON.stringify({
          result: {
            answer: { total_supply: 1000000000 },
            miner_slug: "tsup-llama",
            fulfillment: { status: "complete", payments: [{ miner_slug: "tsup-llama", amount_uusdc: 10000 }] },
          },
          receipt: { receipt_hash: "0xanjoman123", amount_uusdc: 10000, epoch: 77 },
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
      apiKey: "anjoman_test_key_only",
      maxBudgetUusdc: 100_000,
      requestTimeoutMs: 15_000,
      fetchImpl: mockFetch,
    });

    const res = await client.executeAsk({
      intentId: TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY,
      params: { token: "UNI ethereum" },
      query: "Verify UNI supply",
    });

    expect(capturedUrl).toBe("https://backend.telegraphprotocol.com/engine/ask");
    expect(capturedAuth).toBe("Bearer anjoman_test_key_only");
    expect(capturedBody).not.toHaveProperty("max_budget_usdc");
    expect(res.outcome).toBe("SUCCEEDED");
    expect(res.settlementRail).toBe("ANJOMAN_ESCROW");
    expect(res.billedUsd.toFixed(6)).toBe("0.010000");
    expect(res.receiptHash).toBe("0xanjoman123");
  });
});
