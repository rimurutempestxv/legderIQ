import { Decimal } from "decimal.js";
import { z } from "zod";

// =============================================================================
// DefiLlama Fees & Revenue Baseline Connector (Module #7B)
// =============================================================================
// Fetches externally reported daily gross fees (dailyFees) and protocol revenue
// (dailyRevenue) separately so gross user fees are NEVER confused with net
// protocol revenue. All values parsed into decimal.js immediately on ingest.

const ChartPointSchema = z.tuple([
  z.number().int(), // Unix timestamp (seconds, UTC day boundary)
  z.union([z.number(), z.string()]),
]);

const DefiLlamaSummarySchema = z.object({
  name: z.string().optional(),
  total24h: z.union([z.number(), z.string()]).nullable().optional(),
  total7d: z.union([z.number(), z.string()]).nullable().optional(),
  total30d: z.union([z.number(), z.string()]).nullable().optional(),
  totalAllTime: z.union([z.number(), z.string()]).nullable().optional(),
  methodology: z.record(z.unknown()).nullable().optional(),
  totalDataChart: z.array(ChartPointSchema).optional().default([]),
});

export interface DailySeriesPoint {
  timestampSec: number;
  dateUtc: string; // YYYY-MM-DD
  amountUsd: Decimal;
}

export interface DefiLlamaMetricSeries {
  total24h: Decimal | null;
  total7d: Decimal | null;
  total30d: Decimal | null;
  totalAllTime: Decimal | null;
  dailyPoints: DailySeriesPoint[]; // Sorted ascending by timestampSec
  endpointUrl: string;
}

export interface DefiLlamaProtocolFinancials {
  slug: string;
  protocolName: string | null;
  fetchedAt: string;
  sourceName: "DefiLlama Fees & Revenue API";
  operatorHost: string;
  grossFees: DefiLlamaMetricSeries | null;
  protocolRevenue: DefiLlamaMetricSeries | null;
  methodology: Record<string, unknown> | null;
  limitations: string[];
}

function toDecimalOrNull(v: number | string | null | undefined): Decimal | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || s === "NaN" || s === "Infinity" || s === "-Infinity") return null;
  try {
    return new Decimal(s);
  } catch {
    return null;
  }
}

export class DefiLlamaConnector {
  private readonly fetchFn: typeof fetch;
  private readonly baseUrl: string;
  private readonly operatorHost: string;

  constructor(baseUrl = "https://api.llama.fi", fetchImpl?: typeof fetch) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetchFn = fetchImpl ?? fetch;
    let host = "api.llama.fi";
    try {
      host = new URL(this.baseUrl).hostname.toLowerCase();
    } catch {
      // default
    }
    this.operatorHost = host;
  }

  private async fetchSeries(
    slug: string,
    dataType: "dailyFees" | "dailyRevenue",
  ): Promise<{ series: DefiLlamaMetricSeries | null; name: string | null; methodology: Record<string, unknown> | null; warning?: string }> {
    const endpointUrl = `${this.baseUrl}/summary/fees/${encodeURIComponent(slug)}?dataType=${dataType}`;
    const res = await this.fetchFn(endpointUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });

    if (res.status === 404) {
      return {
        series: null,
        name: null,
        methodology: null,
        warning: `DefiLlama returned 404 for ${slug} (${dataType}); series marked UNAVAILABLE.`,
      };
    }

    if (!res.ok) {
      throw new Error(`DefiLlama ${dataType} HTTP ${res.status} for ${slug}`);
    }

    const raw = await res.json();
    const parsed = DefiLlamaSummarySchema.parse(raw);

    const dailyPoints: DailySeriesPoint[] = [];
    for (const [ts, val] of parsed.totalDataChart) {
      const dec = toDecimalOrNull(val);
      if (dec !== null) {
        dailyPoints.push({
          timestampSec: ts,
          dateUtc: new Date(ts * 1000).toISOString().slice(0, 10),
          amountUsd: dec,
        });
      }
    }
    dailyPoints.sort((a, b) => a.timestampSec - b.timestampSec);

    const total24h = toDecimalOrNull(parsed.total24h);
    const total7d = toDecimalOrNull(parsed.total7d);
    const total30d = toDecimalOrNull(parsed.total30d);
    const totalAllTime = toDecimalOrNull(parsed.totalAllTime);

    const hasAnyValue =
      total24h !== null || total7d !== null || total30d !== null || dailyPoints.length > 0;

    if (!hasAnyValue) {
      return {
        series: null,
        name: parsed.name ?? null,
        methodology: parsed.methodology ?? null,
        warning: `DefiLlama returned no observations for ${slug} (${dataType}); marked UNAVAILABLE.`,
      };
    }

    return {
      series: {
        total24h,
        total7d,
        total30d,
        totalAllTime,
        dailyPoints,
        endpointUrl,
      },
      name: parsed.name ?? null,
      methodology: parsed.methodology ?? null,
    };
  }

  async fetchProtocolFinancials(defillamaSlug: string): Promise<DefiLlamaProtocolFinancials> {
    const limitations: string[] = [
      "DefiLlama figures are externally reported (REPORTED), derived from public protocol adapters rather than direct Telegraph proofs.",
    ];

    const [feesOutcome, revOutcome] = await Promise.all([
      this.fetchSeries(defillamaSlug, "dailyFees").catch((err: unknown) => ({
        series: null,
        name: null,
        methodology: null,
        warning: `Failed to fetch DefiLlama dailyFees: ${err instanceof Error ? err.message : String(err)}`,
      })),
      this.fetchSeries(defillamaSlug, "dailyRevenue").catch((err: unknown) => ({
        series: null,
        name: null,
        methodology: null,
        warning: `Failed to fetch DefiLlama dailyRevenue: ${err instanceof Error ? err.message : String(err)}`,
      })),
    ]);

    if (feesOutcome.warning) limitations.push(feesOutcome.warning);
    if (revOutcome.warning) limitations.push(revOutcome.warning);

    return {
      slug: defillamaSlug,
      protocolName: feesOutcome.name ?? revOutcome.name,
      fetchedAt: new Date().toISOString(),
      sourceName: "DefiLlama Fees & Revenue API",
      operatorHost: this.operatorHost,
      grossFees: feesOutcome.series,
      protocolRevenue: revOutcome.series,
      methodology: feesOutcome.methodology ?? revOutcome.methodology,
      limitations,
    };
  }
}
