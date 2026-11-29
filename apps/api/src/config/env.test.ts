import { describe, expect, it } from "vitest";
import { loadEnvConfig } from "./env.js";
import {
  assertValidJobTransition,
  canTransitionJobStatus,
  CreateResearchJobRequestSchema,
} from "@crypto-intel/shared";

describe("Phase 2 Contracts — Network Separation & State Machine", () => {
  it("enforces Ethereum Sepolia (11155111) as settlement chain and rejects Base Sepolia (84532)", () => {
    const valid = loadEnvConfig({
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/crypto_intel",
      TELEGRAPH_SETTLEMENT_CHAIN_ID: "11155111",
    });
    expect(valid.TELEGRAPH_SETTLEMENT_CHAIN_ID).toBe(11155111);
    expect(valid.DEMO_BYPASS_AUTH).toBe(true);

    expect(() =>
      loadEnvConfig({
        DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/crypto_intel",
        TELEGRAPH_SETTLEMENT_CHAIN_ID: "84532",
      }),
    ).toThrow(/Ethereum Sepolia/);
  });

  it("enforces valid ResearchJob state machine transitions", () => {
    expect(canTransitionJobStatus("QUEUED", "PLANNING")).toBe(true);
    expect(canTransitionJobStatus("CALCULATING", "COMPLETED_WITH_GAPS")).toBe(true);
    expect(canTransitionJobStatus("COMPLETED", "PLANNING")).toBe(false);
    expect(() => assertValidJobTransition("QUEUED", "COMPLETED")).toThrow(/Invalid job state transition/);
  });

  it("validates protocol research job requests and rejects malformed EVM addresses", () => {
    const golden = CreateResearchJobRequestSchema.parse({ protocolSlug: "uniswap-v3", windowDays: 30 });
    expect(golden.protocolSlug).toBe("uniswap-v3");

    expect(() =>
      CreateResearchJobRequestSchema.parse({
        customProtocol: {
          name: "Bad Token",
          tokenSymbol: "BAD",
          tokenContractAddress: "0xnot-a-valid-address",
        },
      }),
    ).toThrow();
  });
});
