import { z } from "zod";

// =============================================================================
// Verified Live Telegraph Protocol Canonical Intents (Phase 1 Ground Truth)
// =============================================================================

export const TELEGRAPH_INTENTS = {
  ONCHAIN_METRIC_VERIFY: "ONCHAIN_METRIC_VERIFY_GENERAL",
  WASH_TRADING_DETECTION: "WASH_TRADING_DETECTION_GENERAL",
  TOKEN_TOTAL_SUPPLY_VERIFY: "TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL",
  CRYPTO_PRICE_USD: "CRYPTO_PRICE_USD",
  TVL_LOOKUP: "TVL_LOOKUP_GENERAL",
  TOKEN_HOLDER_COUNT: "TOKEN_HOLDER_COUNT_GENERAL",
  SANCTIONS_SCREENING_MATCH: "SANCTIONS_SCREENING_MATCH_GENERAL",
  FRAUD_DETECTION: "FRAUD_DETECTION_GENERAL",
  ONCHAIN_TX_LOOKUP: "ONCHAIN_TX_LOOKUP_GENERAL",
  GAS_PRICE: "GAS_PRICE_GENERAL",
} as const;

export type CanonicalTelegraphIntent =
  (typeof TELEGRAPH_INTENTS)[keyof typeof TELEGRAPH_INTENTS];

// Live request param schemas verified against GET /engine/v1/intents/:id
export const OnchainMetricVerifyParamsSchema = z.object({
  address: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Must be a 20-byte EVM address"),
  block: z.number().int().min(0),
  chain: z.enum(["ethereum", "polygon", "arbitrum"]).default("ethereum"),
  metric: z.enum(["balance", "tx_count"]).default("balance"),
});

export const WashTradingDetectionParamsSchema = z.object({
  subject: z.string().min(2).max(256),
});

export const TokenTotalSupplyVerifyParamsSchema = z.object({
  token: z.string().min(2).max(256),
});

export const CryptoPriceUsdParamsSchema = z.object({
  symbol: z.string().min(1).max(32),
});

export const TvlLookupParamsSchema = z.object({
  protocol: z.string().min(2).max(128),
});

export const TokenHolderCountParamsSchema = z.object({
  token: z.string().min(2).max(256),
  chain: z.string().min(2).max(64),
});

// Live response schemas verified against GET /engine/v1/intents/:id
export const WashTradingResponseSchema = z.object({
  subject: z.string().nullish(),
  verdict: z.enum(["wash_trading", "likely_wash_trading", "inconclusive", "organic"]).nullish(),
  wash_volume_pct: z.union([z.number(), z.string()]).nullish(),
  signals: z.array(z.unknown()).nullish(),
  summary: z.string().nullish(),
});

export const TokenTotalSupplyResponseSchema = z.object({
  total_supply: z.union([z.number(), z.string()]).optional(),
});

export const OnchainMetricVerifyResponseSchema = z.object({
  balance_gwei: z.union([z.number(), z.string()]).optional(),
  tx_count: z.union([z.number().int(), z.string()]).optional(),
  address: z.string().optional(),
  block: z.union([z.string(), z.number()]).optional(),
  chain: z.string().optional(),
});

export const CryptoPriceUsdResponseSchema = z.object({
  price_usd: z.union([z.number(), z.string()]).optional(),
});

export const TvlLookupResponseSchema = z.object({
  protocol_or_chain: z.string().optional(),
  tvl_usd: z.union([z.number(), z.string()]).optional(),
  chain_tvl_usd: z.union([z.number(), z.string()]).optional(),
  as_of: z.string().optional(),
});

export const TokenHolderCountResponseSchema = z.object({
  token: z.string().optional(),
  chain: z.string().optional(),
  holders_count: z.union([z.number(), z.string()]).optional(),
  token_symbol: z.string().optional(),
});
