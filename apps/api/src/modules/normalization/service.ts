import { Decimal } from "decimal.js";
import {
  CryptoPriceUsdResponseSchema,
  OnchainMetricVerifyResponseSchema,
  TELEGRAPH_INTENTS,
  TokenHolderCountResponseSchema,
  TokenTotalSupplyResponseSchema,
  TvlLookupResponseSchema,
  WashTradingResponseSchema,
} from "@crypto-intel/shared";
import type { OnChainTokenVerification } from "../onchain-baseline/viem-reader.js";
import type { CoinGeckoTokenSnapshot } from "../onchain-baseline/coingecko.js";
import { evaluateIndependentCorroboration } from "../evidence-receipts/service.js";

// =============================================================================
// Data Normalisation Engine (Module #6)
// =============================================================================
// Validates unmodified Telegraph provider responses against verified live
// schemas, converts all numeric quantities into decimal.js, flags stale or
// contradictory data, and reconciles multi-source token supply.

export interface NormalizedTelegraphOutput<T> {
  intentId: string;
  schemaValid: boolean;
  isStale: boolean;
  validationErrors: string[];
  normalized: T | null;
}

export interface NormalizedTokenSupply {
  totalSupply: Decimal;
}

export interface NormalizedWashTrading {
  subject: string | null;
  verdict: "wash_trading" | "likely_wash_trading" | "inconclusive" | "organic" | null;
  washVolumePct: Decimal | null;
  signals: string[];
  summary: string | null;
}

export interface NormalizedOnchainMetric {
  balanceGwei: Decimal | null;
  txCount: number | null;
  address: string | null;
  block: string | null;
  chain: string | null;
}

export interface NormalizedCryptoPrice {
  priceUsd: Decimal;
}

export interface NormalizedTvlLookup {
  protocolOrChain: string | null;
  tvlUsd: Decimal;
  chainTvlUsd: Decimal | null;
  asOf: string | null;
}

export interface NormalizedHolderCount {
  holdersCount: Decimal;
  tokenSymbol: string | null;
}

function unwrapTelegraphAnswer(rawBody: unknown): Record<string, unknown> | null {
  if (!rawBody || typeof rawBody !== "object") return null;
  const obj = rawBody as Record<string, unknown>;
  for (const candidate of [
    obj.answer,
    (obj.result as Record<string, unknown> | undefined)?.answer,
    obj.data,
    obj.result,
    obj,
  ]) {
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      const rec = candidate as Record<string, unknown>;
      // Skip wrapper if it only contains status/fulfillment without fields
      if (Object.keys(rec).length > 0) return rec;
    }
  }
  return null;
}

function parsePositiveDecimal(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).replace(/,/g, "").trim();
  if (!s || !/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s)) return null;
  try {
    const d = new Decimal(s);
    return d.isFinite() && d.gte(0) ? d : null;
  } catch {
    return null;
  }
}

export function isTimestampStale(isoTimestamp: string | null | undefined, maxAgeHours = 24): boolean {
  if (!isoTimestamp) return false;
  const ms = Date.parse(isoTimestamp);
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms > maxAgeHours * 60 * 60 * 1000;
}

export function normalizeTelegraphResponse(
  intentId: string,
  rawBody: unknown,
  maxStaleHours = 24,
): NormalizedTelegraphOutput<unknown> {
  const answer = unwrapTelegraphAnswer(rawBody);
  if (!answer) {
    return {
      intentId,
      schemaValid: false,
      isStale: false,
      validationErrors: ["Raw Telegraph response did not contain a structured object payload."],
      normalized: null,
    };
  }

  switch (intentId) {
    case TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY: {
      const parsed = TokenTotalSupplyResponseSchema.safeParse(answer);
      if (!parsed.success) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
          normalized: null,
        };
      }
      const totalSupply = parsePositiveDecimal(parsed.data.total_supply);
      if (!totalSupply || totalSupply.lte(0)) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: ["Missing or non-positive total_supply field in Telegraph response."],
          normalized: null,
        };
      }
      return {
        intentId,
        schemaValid: true,
        isStale: false,
        validationErrors: [],
        normalized: { totalSupply } satisfies NormalizedTokenSupply,
      };
    }

    case TELEGRAPH_INTENTS.WASH_TRADING_DETECTION: {
      const normalizedRawAnswer: Record<string, unknown> = {
        ...answer,
        verdict: typeof answer.verdict === "string" ? answer.verdict.trim().toLowerCase() : answer.verdict,
        summary:
          answer.summary ??
          (typeof answer.analysis === "string"
            ? answer.analysis
            : typeof answer.explanation === "string"
              ? answer.explanation
              : typeof answer.reasoning === "string"
                ? answer.reasoning
                : undefined),
      };
      const parsed = WashTradingResponseSchema.safeParse(normalizedRawAnswer);
      if (!parsed.success) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
          normalized: null,
        };
      }
      const washVolumePct = parsePositiveDecimal(parsed.data.wash_volume_pct);
      if (washVolumePct && washVolumePct.gt(100)) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: [`wash_volume_pct out of bounds [0, 100]: ${washVolumePct.toString()}`],
          normalized: null,
        };
      }
      if (!parsed.data.verdict && washVolumePct === null && !parsed.data.summary) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: ["Response omitted verdict, wash_volume_pct, and summary."],
          normalized: null,
        };
      }
      const resolvedVerdict = parsed.data.verdict ?? (parsed.data.summary ? "inconclusive" : null);
      const signals = (parsed.data.signals ?? []).map((s) =>
        typeof s === "string" ? s : JSON.stringify(s),
      );
      return {
        intentId,
        schemaValid: true,
        isStale: false,
        validationErrors: [],
        normalized: {
          subject: parsed.data.subject ?? null,
          verdict: resolvedVerdict,
          washVolumePct,
          signals,
          summary: parsed.data.summary ?? null,
        } satisfies NormalizedWashTrading,
      };
    }

    case TELEGRAPH_INTENTS.ONCHAIN_METRIC_VERIFY: {
      const parsed = OnchainMetricVerifyResponseSchema.safeParse(answer);
      if (!parsed.success) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
          normalized: null,
        };
      }
      const balanceGwei = parsePositiveDecimal(parsed.data.balance_gwei);
      const txCount =
        parsed.data.tx_count !== undefined ? Number.parseInt(String(parsed.data.tx_count), 10) : null;
      if (balanceGwei === null && (txCount === null || Number.isNaN(txCount))) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: ["ONCHAIN_METRIC_VERIFY_GENERAL omitted both balance_gwei and tx_count."],
          normalized: null,
        };
      }
      return {
        intentId,
        schemaValid: true,
        isStale: false,
        validationErrors: [],
        normalized: {
          balanceGwei,
          txCount: txCount !== null && !Number.isNaN(txCount) ? txCount : null,
          address: parsed.data.address ?? null,
          block: parsed.data.block !== undefined ? String(parsed.data.block) : null,
          chain: parsed.data.chain ?? null,
        } satisfies NormalizedOnchainMetric,
      };
    }

    case TELEGRAPH_INTENTS.CRYPTO_PRICE_USD: {
      const parsed = CryptoPriceUsdResponseSchema.safeParse(answer);
      if (!parsed.success) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
          normalized: null,
        };
      }
      const priceUsd = parsePositiveDecimal(parsed.data.price_usd);
      if (!priceUsd || priceUsd.lte(0)) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: ["Missing or invalid price_usd."],
          normalized: null,
        };
      }
      return {
        intentId,
        schemaValid: true,
        isStale: false,
        validationErrors: [],
        normalized: { priceUsd } satisfies NormalizedCryptoPrice,
      };
    }

    case TELEGRAPH_INTENTS.TVL_LOOKUP: {
      const parsed = TvlLookupResponseSchema.safeParse(answer);
      if (!parsed.success) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
          normalized: null,
        };
      }
      const tvlUsd = parsePositiveDecimal(parsed.data.tvl_usd);
      if (!tvlUsd) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: ["Missing or invalid tvl_usd."],
          normalized: null,
        };
      }
      const stale = isTimestampStale(parsed.data.as_of, maxStaleHours);
      return {
        intentId,
        schemaValid: true,
        isStale: stale,
        validationErrors: stale ? [`TVL observation timestamp (${parsed.data.as_of}) exceeds ${maxStaleHours}h freshness limit.`] : [],
        normalized: {
          protocolOrChain: parsed.data.protocol_or_chain ?? null,
          tvlUsd,
          chainTvlUsd: parsePositiveDecimal(parsed.data.chain_tvl_usd),
          asOf: parsed.data.as_of ?? null,
        } satisfies NormalizedTvlLookup,
      };
    }

    case TELEGRAPH_INTENTS.TOKEN_HOLDER_COUNT: {
      const parsed = TokenHolderCountResponseSchema.safeParse(answer);
      if (!parsed.success) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
          normalized: null,
        };
      }
      const holdersCount = parsePositiveDecimal(parsed.data.holders_count);
      if (!holdersCount) {
        return {
          intentId,
          schemaValid: false,
          isStale: false,
          validationErrors: ["Missing or invalid holders_count."],
          normalized: null,
        };
      }
      return {
        intentId,
        schemaValid: true,
        isStale: false,
        validationErrors: [],
        normalized: {
          holdersCount: holdersCount.toDecimalPlaces(0, Decimal.ROUND_HALF_UP),
          tokenSymbol: parsed.data.token_symbol ?? null,
        } satisfies NormalizedHolderCount,
      };
    }

    default:
      return {
        intentId,
        schemaValid: false,
        isStale: false,
        validationErrors: [`Unsupported Telegraph intent for normalization: ${intentId}`],
        normalized: null,
      };
  }
}

// =============================================================================
// Multi-Source Token Supply Reconciliation & Contradiction Detection
// =============================================================================

export interface SupplyDiscrepancy {
  comparedSource: string;
  authoritativeValue: Decimal;
  comparedValue: Decimal;
  deviationPct: Decimal;
  severity: "ALIGNED" | "MINOR_VARIANCE" | "CONTRADICTION";
  explanation: string;
}

export interface TokenSupplyReconciliation {
  authoritativeTotalSupply: Decimal | null;
  authoritativeSource: "Mainnet RPC:viem" | "Telegraph:TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL" | "CoinGecko" | "UNAVAILABLE";
  verificationStatus: "VERIFIED" | "REPORTED" | "UNAVAILABLE";
  decimals: number | null;
  isProxy: boolean;
  proxyStandard: string | null;
  implementationAddress: string | null;
  circulatingSupply: Decimal | null;
  circulatingSupplyRatioPct: Decimal | null;
  independentOperatorCount: number;
  discrepancies: SupplyDiscrepancy[];
  limitations: string[];
}

export function reconcileTokenSupply(args: {
  onchain: OnChainTokenVerification | null;
  telegraph?: {
    totalSupply: Decimal;
    operatorHost: string;
    minerSlug: string | null;
  } | null;
  coingecko: CoinGeckoTokenSnapshot | null;
}): TokenSupplyReconciliation {
  const discrepancies: SupplyDiscrepancy[] = [];
  const limitations: string[] = [];

  // 1. Choose authoritative totalSupply strictly prioritizing live on-chain viem read
  let authoritativeTotalSupply: Decimal | null = null;
  let authoritativeSource: TokenSupplyReconciliation["authoritativeSource"] = "UNAVAILABLE";
  let verificationStatus: TokenSupplyReconciliation["verificationStatus"] = "UNAVAILABLE";

  if (args.onchain) {
    authoritativeTotalSupply = args.onchain.normalizedTotalSupply;
    authoritativeSource = "Mainnet RPC:viem";
    verificationStatus = "VERIFIED";
  } else if (args.telegraph) {
    authoritativeTotalSupply = args.telegraph.totalSupply;
    authoritativeSource = "Telegraph:TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL";
    verificationStatus = "VERIFIED";
    limitations.push("On-chain viem RPC read unavailable; relying on Telegraph supply verification.");
  } else if (args.coingecko?.reportedTotalSupply) {
    authoritativeTotalSupply = args.coingecko.reportedTotalSupply;
    authoritativeSource = "CoinGecko";
    verificationStatus = "REPORTED";
    limitations.push("Neither on-chain viem nor Telegraph totalSupply was available; using CoinGecko REPORTED baseline.");
  } else {
    limitations.push("Total token supply could not be retrieved from Mainnet RPC, Telegraph, or CoinGecko.");
  }

  // 2. Compare secondary sources against authoritative totalSupply using decimal.js
  const compare = (label: string, val: Decimal | null | undefined) => {
    if (!authoritativeTotalSupply || !val || authoritativeTotalSupply.lte(0)) return;
    const diff = val.minus(authoritativeTotalSupply).abs();
    const deviationPct = diff.div(authoritativeTotalSupply).mul(100);
    let severity: SupplyDiscrepancy["severity"] = "ALIGNED";
    if (deviationPct.gt(new Decimal("0.5"))) {
      severity = "CONTRADICTION";
    } else if (deviationPct.gt(new Decimal("0.01"))) {
      severity = "MINOR_VARIANCE";
    }
    discrepancies.push({
      comparedSource: label,
      authoritativeValue: authoritativeTotalSupply,
      comparedValue: val,
      deviationPct,
      severity,
      explanation:
        severity === "CONTRADICTION"
          ? `${label} (${val.toFixed(2)}) diverges by ${deviationPct.toFixed(2)}% from authoritative ${authoritativeSource} (${authoritativeTotalSupply.toFixed(2)}).`
          : severity === "MINOR_VARIANCE"
            ? `${label} shows minor ${deviationPct.toFixed(4)}% variance from ${authoritativeSource}.`
            : `${label} aligns with ${authoritativeSource} within 0.01%.`,
    });
  };

  if (args.onchain && args.telegraph) {
    compare(`Telegraph (${args.telegraph.minerSlug ?? args.telegraph.operatorHost})`, args.telegraph.totalSupply);
  }
  if (args.coingecko?.reportedTotalSupply && authoritativeSource !== "CoinGecko") {
    compare("CoinGecko Reported Total Supply", args.coingecko.reportedTotalSupply);
  }

  // 3. Independent operator corroboration count
  const corrCandidates = [
    ...(args.onchain ? [{ dataSource: "Mainnet RPC:viem", operatorHost: args.onchain.rpcHost }] : []),
    ...(args.telegraph
      ? [{ dataSource: "Telegraph:TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL", operatorHost: args.telegraph.operatorHost }]
      : []),
    ...(args.coingecko?.reportedTotalSupply
      ? [{ dataSource: "CoinGecko Markets API", operatorHost: args.coingecko.operatorHost }]
      : []),
  ];
  const corroboration = evaluateIndependentCorroboration(corrCandidates);

  // 4. Circulating supply ratio (explicitly REPORTED, never VERIFIED on-chain)
  const circulatingSupply = args.coingecko?.circulatingSupply ?? null;
  let circulatingSupplyRatioPct: Decimal | null = null;
  if (circulatingSupply && authoritativeTotalSupply && authoritativeTotalSupply.gt(0)) {
    circulatingSupplyRatioPct = circulatingSupply.div(authoritativeTotalSupply).mul(100);
  }
  if (!circulatingSupply) {
    limitations.push("Defensible circulating supply source unavailable; marked UNAVAILABLE.");
  } else {
    limitations.push("Circulating supply is externally reported by CoinGecko (REPORTED) and not independently verified from locked vesting contracts.");
  }

  return {
    authoritativeTotalSupply,
    authoritativeSource,
    verificationStatus,
    decimals: args.onchain?.decimals ?? null,
    isProxy: args.onchain?.isProxy ?? false,
    proxyStandard: args.onchain?.proxyStandard ?? null,
    implementationAddress: args.onchain?.implementationAddress ?? null,
    circulatingSupply,
    circulatingSupplyRatioPct,
    independentOperatorCount: corroboration.independentOperatorCount,
    discrepancies,
    limitations,
  };
}
