import { z } from "zod";
import { JobStatusSchema } from "./state-machine.js";

// =============================================================================
// Fastify REST API Contracts (Shared between Backend & Next.js Frontend)
// =============================================================================

export const VerificationStatusSchema = z.enum([
  "VERIFIED",
  "REPORTED",
  "ESTIMATED",
  "UNAVAILABLE",
  "RISK_SIGNAL",
]);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const ConfidenceLevelSchema = z.enum(["HIGH", "MEDIUM", "LOW", "NONE"]);
export type ConfidenceLevel = z.infer<typeof ConfidenceLevelSchema>;

export const EvmAddressSchema = z
  .string()
  .trim()
  .regex(/^0x[a-fA-F0-9]{40}$/, "Invalid EVM address (must be 0x followed by 40 hex characters)");

export const DecimalStringSchema = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/, "Must be a canonical decimal string");

// 1. Protocol Search & Creation
export const ProtocolSearchQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  networkSlug: z.string().trim().max(64).optional(),
  goldenPathOnly: z.coerce.boolean().optional(),
});

export const CreateResearchJobRequestSchema = z
  .object({
    protocolId: z.string().uuid().optional(),
    protocolSlug: z.string().trim().min(1).max(80).optional(),
    customProtocol: z
      .object({
        name: z.string().trim().min(2).max(100),
        tokenSymbol: z.string().trim().min(1).max(20),
        networkSlug: z.enum(["ethereum-mainnet", "arbitrum-one", "polygon-pos"]).default("ethereum-mainnet"),
        tokenContractAddress: EvmAddressSchema,
        treasuryAddress: EvmAddressSchema.optional(),
        defillamaSlug: z.string().trim().min(1).max(80).optional(),
        coingeckoId: z.string().trim().min(1).max(80).optional(),
      })
      .optional(),
    windowDays: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30),
    maxBudgetUsd: DecimalStringSchema.optional(),
    dryRun: z.boolean().optional(),
  })
  .refine(
    (d) => Boolean(d.protocolId || d.protocolSlug || d.customProtocol),
    "Provide protocolId, protocolSlug, or customProtocol",
  );

export type CreateResearchJobRequest = z.infer<typeof CreateResearchJobRequestSchema>;

// 2. Evidence Record Response DTO
export const EvidenceRecordDtoSchema = z.object({
  id: z.string().uuid(),
  metricName: z.string(),
  observedValue: z.string().nullable(), // Decimal string
  observedText: z.string().nullable(),
  unit: z.string(),
  currency: z.string().nullable(),
  dataSource: z.string(),
  telegraphIntent: z.string().nullable(),
  providerSlug: z.string().nullable(),
  providerName: z.string().nullable(),
  operatorHost: z.string().nullable(),
  externalRequestId: z.string().nullable(),
  receiptRef: z.string().nullable(),
  receiptId: z.string().uuid().nullable(),
  requestedAt: z.string().datetime(),
  observationPeriodStart: z.string().datetime().nullable(),
  observationPeriodEnd: z.string().datetime().nullable(),
  verificationStatus: VerificationStatusSchema,
  confidenceLevel: ConfidenceLevelSchema,
  confidenceScore: z.string().nullable(),
  independentCorroborationCount: z.number().int(),
  limitations: z.string().nullable(),
});
export type EvidenceRecordDto = z.infer<typeof EvidenceRecordDtoSchema>;

// 3. Financial Metric DTO (every metric is documented + evidence-linked)
export const FinancialMetricDtoSchema = z.object({
  id: z.string().uuid(),
  metricKey: z.string(),
  metricLabel: z.string(),
  value: z.string().nullable(), // Decimal string or null (UNAVAILABLE)
  unit: z.string(),
  currency: z.string().nullable(),
  windowType: z.enum(["DAILY_24H", "WEEKLY_7D", "MONTHLY_30D", "ALL_TIME", "POINT_IN_TIME"]),
  windowStart: z.string().datetime().nullable(),
  windowEnd: z.string().datetime().nullable(),
  verificationStatus: VerificationStatusSchema,
  sourceClassification: z.string(),
  definition: z.string(),
  formula: z.string(),
  assumptions: z.string().nullable(),
  limitations: z.string().nullable(),
  evidenceIds: z.array(z.string().uuid()),
});
export type FinancialMetricDto = z.infer<typeof FinancialMetricDtoSchema>;

// 4. Job Summary & Workspace Payload DTO
export const JobGapDtoSchema = z.object({
  section: z.string(),
  intentId: z.string().nullable(),
  reason: z.string(),
  timestamp: z.string().datetime(),
});

export const ResearchJobSummaryDtoSchema = z.object({
  id: z.string().uuid(),
  protocol: z.object({
    id: z.string().uuid(),
    slug: z.string(),
    name: z.string(),
    category: z.string(),
    tokenSymbol: z.string().nullable(),
    tokenAddress: z.string().nullable(),
  }),
  status: JobStatusSchema,
  progressPercent: z.number().int().min(0).max(100),
  currentStageMessage: z.string().nullable(),
  settlementNetwork: z.object({
    name: z.string(),
    caip2Id: z.string(),
    environment: z.enum(["TESTNET", "MAINNET"]),
    escrowContract: z.string().nullable(),
  }),
  researchNetwork: z.object({
    name: z.string(),
    caip2Id: z.string(),
    environment: z.enum(["TESTNET", "MAINNET"]),
  }),
  pinnedMainnetBlock: z.string().nullable(),
  budgetCapUsd: z.string(),
  totalSpentUsd: z.string(),
  telegraphCallsUsed: z.number().int(),
  maxTelegraphCalls: z.number().int(),
  dryRun: z.boolean(),
  gaps: z.array(JobGapDtoSchema),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type ResearchJobSummaryDto = z.infer<typeof ResearchJobSummaryDtoSchema>;

// 5. Network & Spend Health Status DTO
export const SystemHealthDtoSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  reviewerBypassAuth: z.boolean(),
  settlementLayer: z.object({
    network: z.literal("Ethereum Sepolia"),
    caip2Id: z.literal("eip155:11155111"),
    escrowContract: z.string(),
    authMode: z.enum(["sepolia_escrow", "anjoman_key"]),
    credentialsConfigured: z.boolean(),
    dryRunDefault: z.boolean(),
  }),
  researchLayer: z.object({
    network: z.literal("Ethereum Mainnet"),
    caip2Id: z.literal("eip155:1"),
    mode: z.literal("READ_ONLY"),
  }),
  spendGuardrails: z.object({
    maxJobBudgetUsd: z.string(),
    maxDailyBudgetUsd: z.string(),
    maxTelegraphCallsPerJob: z.number().int(),
    rolling24hSpentUsd: z.string(),
  }),
});
export type SystemHealthDto = z.infer<typeof SystemHealthDtoSchema>;
