import { z } from "zod";

// =============================================================================
// Strict Server-Side Configuration & Spend Guardrail Validation
// =============================================================================
// Never exposes secrets to frontend. Enforces Ethereum Sepolia (11155111)
// settlement boundary and hard budget caps.

const BoolFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === "boolean" ? v : /^(1|true|yes)$/i.test(v.trim())));

export const EnvConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_HOST: z.string().default("0.0.0.0"),

  // Reviewer frictionless mode & per-user 24-hour request quotas
  DEMO_BYPASS_AUTH: BoolFromEnv.default(true),
  JWT_SECRET: z.string().min(16).default("dev-only-change-before-production"),
  USER_DAILY_RESEARCH_LIMIT: z.coerce.number().int().min(1).max(100).default(3),
  USER_DAILY_ASK_LIMIT: z.coerce.number().int().min(1).max(500).default(15),

  // OAuth Providers (Google & GitHub — optional server-side credentials)
  GOOGLE_CLIENT_ID: z.string().optional().transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  GOOGLE_CLIENT_SECRET: z.string().optional().transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  GITHUB_CLIENT_ID: z.string().optional().transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  GITHUB_CLIENT_SECRET: z.string().optional().transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),

  // PostgreSQL
  DATABASE_URL: z.string().min(1),

  // Settlement Layer (Ethereum Sepolia ONLY)
  TELEGRAPH_SETTLEMENT_CHAIN_ID: z.coerce
    .number()
    .int()
    .refine((id) => id === 11155111, "Settlement chain MUST be Ethereum Sepolia (11155111). Do not substitute Base Sepolia."),
  SEPOLIA_RPC_URL: z.string().url().default("https://ethereum-sepolia-rpc.publicnode.com"),
  TELEGRAPH_DIAMOND_ADDRESS: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/)
    .default("0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b"),

  // Research Read Layer (Read-Only Mainnet / EVM)
  MAINNET_RPC_URL: z.string().url().default("https://ethereum-rpc.publicnode.com"),
  ARBITRUM_RPC_URL: z.string().url().default("https://arbitrum-one-rpc.publicnode.com"),
  POLYGON_RPC_URL: z.string().url().default("https://polygon-bor-rpc.publicnode.com"),

  // Telegraph & Anjoman
  TELEGRAPH_NODE_URL: z.string().url().default("https://devnode.telegraphprotocol.com"),
  TELEGRAPH_API_URL: z.string().url().default("https://backend.telegraphprotocol.com"),
  TELEGRAPH_AUTH_MODE: z.enum(["sepolia_escrow", "anjoman_key"]).default("sepolia_escrow"),
  TELEGRAPH_PRIVATE_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined))
    .refine((v) => !v || /^0x[a-fA-F0-9]{64}$/.test(v), "TELEGRAPH_PRIVATE_KEY must be a 0x-prefixed 32-byte hex string"),
  TELEGRAPH_API_KEY: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  TELEGRAPH_MAX_BUDGET_UUSDC: z.coerce.number().int().min(0).max(260_000).default(100_000),
  TELEGRAPH_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(180_000).default(90_000),

  // Mandatory Spend Controller Guardrails
  MAX_JOB_BUDGET_USD: z.string().regex(/^\d+(\.\d+)?$/).default("0.50"),
  MAX_DAILY_BUDGET_USD: z.string().regex(/^\d+(\.\d+)?$/).default("5.00"),
  MAX_TELEGRAPH_CALLS_PER_JOB: z.coerce.number().int().min(1).max(25).default(6),
  TELEGRAPH_DRY_RUN: BoolFromEnv.default(false),

  // External Baseline Sources
  DEFILLAMA_BASE_URL: z.string().url().default("https://api.llama.fi"),
  COINGECKO_BASE_URL: z.string().url().default("https://api.coingecko.com/api/v3"),
  COINGECKO_API_KEY: z.string().optional(),
  ETHERSCAN_API_KEY: z.string().optional(),

  // Optional Provider-Agnostic LLM (Narrative & Planning only)
  LLM_PROVIDER: z.enum(["none", "gemini", "openai", "anthropic"]).default("none"),
  LLM_MODEL: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
});

export type EnvConfig = z.infer<typeof EnvConfigSchema>;

export function loadEnvConfig(raw: Record<string, string | undefined> = process.env): EnvConfig {
  return EnvConfigSchema.parse({
    TELEGRAPH_SETTLEMENT_CHAIN_ID: raw.TELEGRAPH_SETTLEMENT_CHAIN_ID ?? "11155111",
    ...raw,
  });
}
