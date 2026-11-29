import { Decimal } from "decimal.js";
import { z } from "zod";

// =============================================================================
// CoinGecko Token Market & Supply Baseline Connector (Module #7C)
// =============================================================================
// Provides externally reported (REPORTED) spot USD price, circulating supply,
// reported total supply, market cap, and 24h trading volume for baseline context
// and wash-activity sanity cross-checks.

const CoinGeckoMarketRowSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  current_price: z.union([z.number(), z.string()]).nullable().optional(),
  market_cap: z.union([z.number(), z.string()]).nullable().optional(),
  fully_diluted_valuation: z.union([z.number(), z.string()]).nullable().optional(),
  total_volume: z.union([z.number(), z.string()]).nullable().optional(),
  circulating_supply: z.union([z.number(), z.string()]).nullable().optional(),
  total_supply: z.union([z.number(), z.string()]).nullable().optional(),
  max_supply: z.union([z.number(), z.string()]).nullable().optional(),
  last_updated: z.string().nullable().optional(),
});

export interface CoinGeckoTokenSnapshot {
  coingeckoId: string;
  symbol: string;
  name: string;
  sourceName: "CoinGecko Markets API";
  operatorHost: string;
  endpointUrl: string;
  fetchedAt: string;
  lastUpdated: string | null;
  priceUsd: Decimal | null;
  marketCapUsd: Decimal | null;
  fdvUsd: Decimal | null;
  volume24hUsd: Decimal | null;
  circulatingSupply: Decimal | null;
  reportedTotalSupply: Decimal | null;
  maxSupply: Decimal | null;
}

function toDec(v: number | string | null | undefined): Decimal | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || s === "NaN" || s === "Infinity") return null;
  try {
    return new Decimal(s);
  } catch {
    return null;
  }
}

export class CoinGeckoConnector {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly fetchFn: typeof fetch;
  private readonly operatorHost: string;

  constructor(opts: { baseUrl?: string; apiKey?: string; fetchImpl?: typeof fetch } = {}) {
    this.baseUrl = (opts.baseUrl ?? "https://api.coingecko.com/api/v3").replace(/\/+$/, "");
    this.apiKey = opts.apiKey;
    this.fetchFn = opts.fetchImpl ?? fetch;
    let host = "api.coingecko.com";
    try {
      host = new URL(this.baseUrl).hostname.toLowerCase();
    } catch {
      // default
    }
    this.operatorHost = host;
  }

  async fetchTokenSnapshot(coingeckoId: string): Promise<CoinGeckoTokenSnapshot | null> {
    const endpointUrl = `${this.baseUrl}/coins/markets?vs_currency=usd&ids=${encodeURIComponent(coingeckoId)}`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.apiKey && this.apiKey.trim().length > 0) {
      headers["x-cg-demo-api-key"] = this.apiKey.trim();
    }

    const res = await this.fetchFn(endpointUrl, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });

    if (res.status === 429) {
      throw new Error("CoinGecko API rate limit (HTTP 429) reached; supply/price baseline degraded.");
    }
    if (!res.ok) {
      throw new Error(`CoinGecko API failed with HTTP ${res.status} for ${coingeckoId}`);
    }

    const raw = await res.json();
    const rows = z.array(CoinGeckoMarketRowSchema).parse(raw);
    const row = rows[0];
    if (!row) return null;

    return {
      coingeckoId: row.id,
      symbol: row.symbol.toUpperCase(),
      name: row.name,
      sourceName: "CoinGecko Markets API",
      operatorHost: this.operatorHost,
      endpointUrl,
      fetchedAt: new Date().toISOString(),
      lastUpdated: row.last_updated ?? null,
      priceUsd: toDec(row.current_price),
      marketCapUsd: toDec(row.market_cap),
      fdvUsd: toDec(row.fully_diluted_valuation),
      volume24hUsd: toDec(row.total_volume),
      circulatingSupply: toDec(row.circulating_supply),
      reportedTotalSupply: toDec(row.total_supply),
      maxSupply: toDec(row.max_supply),
    };
  }
}
