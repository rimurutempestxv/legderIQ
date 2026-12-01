import { z } from "zod";
import type { PrismaClient, Prisma } from "@crypto-intel/db";

// =============================================================================
// Telegraph Live Catalog & Provider Manager (Module #5)
// =============================================================================
// Fetches canonical intents, live miners, and Epoch leaderboard rankings from
// devnode.telegraphprotocol.com, and normalizes operatorHost so two miners run
// by the same operator are never treated as independent corroboration.

export const TelegraphIntentSummarySchema = z.object({
  intent_id: z.string(),
  intent_name: z.string().optional(),
  miner_count: z.number().int().default(0),
  description: z.string().optional().default(""),
  canonical: z.boolean().optional(),
  lifecycle_state: z.string().optional().default("unknown"),
  class: z.string().optional().default("judgment"),
  family: z.string().optional().default(""),
});
export type TelegraphIntentSummary = z.infer<typeof TelegraphIntentSummarySchema>;

export const TelegraphMinerSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  name: z.string(),
  slug: z.string(),
  description: z.string().optional().default(""),
  base_url: z.string().optional().nullable(),
  capabilities: z.array(z.string()).optional().default([]),
  cost_per_call: z.union([z.string(), z.number()]).optional().transform((v) => (v !== undefined ? String(v) : "0.00")),
  protocol: z.string().optional(),
});
export type TelegraphMiner = z.infer<typeof TelegraphMinerSchema>;

export const LeaderboardEntrySchema = z.object({
  miner_slug: z.string(),
  score: z.number(),
  rank: z.number().int(),
  activation_status: z.string(),
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;

export const EpochInfoSchema = z.object({
  current_epoch: z.number().int(),
  epoch_duration: z.string().optional(),
  epoch_duration_seconds: z.number().int().optional(),
  next_epoch_at: z.string().optional(),
  settlement_epoch: z.number().int().optional(),
  time_until_next_epoch: z.string().optional(),
});
export type EpochInfo = z.infer<typeof EpochInfoSchema>;

/**
 * Normalizes a miner's base_url into a canonical operatorHost identifier.
 * Examples:
 *  - "https://omni-chat.13.237.89.59.sslip.io/foo" -> "omni-chat.13.237.89.59.sslip.io"
 *  - "https://telegraph-verify.margyn.workers.dev" -> "telegraph-verify.margyn.workers.dev"
 *  - null / invalid -> "miner:<slug>"
 */
export function extractOperatorHost(baseUrl: string | null | undefined, fallbackSlug: string): string {
  if (baseUrl && baseUrl.trim().length > 0) {
    try {
      const parsed = new URL(baseUrl.trim());
      return parsed.hostname.toLowerCase();
    } catch {
      // Fall through to slug-derived host
    }
  }
  return `miner:${fallbackSlug.trim().toLowerCase()}`;
}

export class ProviderManager {
  private minersCache: { data: TelegraphMiner[]; fetchedAt: number } | null = null;
  private intentsCache: { data: TelegraphIntentSummary[]; fetchedAt: number } | null = null;
  private readonly cacheTtlMs = 5 * 60_000;

  constructor(
    private readonly nodeBaseUrl: string,
    private readonly db?: PrismaClient,
  ) {}

  private get baseUrl(): string {
    return this.nodeBaseUrl.replace(/\/+$/, "");
  }

  private async fetchJson<T>(path: string, timeoutMs = 20_000): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Telegraph node GET ${path} failed with HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
    return JSON.parse(text) as T;
  }

  async getEpoch(): Promise<EpochInfo> {
    const raw = await this.fetchJson<unknown>("/api/epoch");
    return EpochInfoSchema.parse(raw);
  }

  async getIntents(forceRefresh = false): Promise<TelegraphIntentSummary[]> {
    if (!forceRefresh && this.intentsCache && Date.now() - this.intentsCache.fetchedAt < this.cacheTtlMs) {
      return this.intentsCache.data;
    }
    const raw = await this.fetchJson<{ intents?: unknown[] }>("/engine/v1/intents");
    const parsed = z.array(TelegraphIntentSummarySchema).parse(raw.intents ?? []);
    this.intentsCache = { data: parsed, fetchedAt: Date.now() };
    return parsed;
  }

  async getIntentDetail(intentId: string): Promise<Record<string, unknown>> {
    return this.fetchJson<Record<string, unknown>>(`/engine/v1/intents/${encodeURIComponent(intentId)}`);
  }

  async getMiners(forceRefresh = false): Promise<TelegraphMiner[]> {
    if (!forceRefresh && this.minersCache && Date.now() - this.minersCache.fetchedAt < this.cacheTtlMs) {
      return this.minersCache.data;
    }
    const raw = await this.fetchJson<{ miners?: unknown[] }>("/engine/v1/miners", 30_000);
    const parsed = z.array(TelegraphMinerSchema).parse(raw.miners ?? []);
    this.minersCache = { data: parsed, fetchedAt: Date.now() };
    return parsed;
  }

  async getRankedMinersForIntent(
    intentId: string,
    limit = 10,
  ): Promise<{ epoch: number; miners: LeaderboardEntry[] }> {
    const raw = await this.fetchJson<{ epoch?: number; intents?: Record<string, unknown[]> }>(
      `/leaderboard/miners?intent=${encodeURIComponent(intentId)}&limit=${limit}`,
    );
    const rows = raw.intents?.[intentId] ?? [];
    return {
      epoch: raw.epoch ?? 0,
      miners: z.array(LeaderboardEntrySchema).parse(rows),
    };
  }

  /**
   * Resolves a miner slug/id to its live metadata and normalized operatorHost.
   */
  async resolveMinerOperator(minerSlugOrId: string): Promise<{
    telegraphMinerId: string;
    slug: string;
    name: string;
    baseUrl: string | null;
    operatorHost: string;
  }> {
    const miners = await this.getMiners();
    const q = minerSlugOrId.trim().toLowerCase();
    const found = miners.find(
      (m) => m.slug.toLowerCase() === q || m.id === minerSlugOrId || m.name.toLowerCase() === q,
    );
    if (!found) {
      return {
        telegraphMinerId: minerSlugOrId,
        slug: minerSlugOrId,
        name: minerSlugOrId,
        baseUrl: null,
        operatorHost: extractOperatorHost(null, minerSlugOrId),
      };
    }
    return {
      telegraphMinerId: found.id,
      slug: found.slug,
      name: found.name,
      baseUrl: found.base_url ?? null,
      operatorHost: extractOperatorHost(found.base_url, found.slug),
    };
  }

  /**
   * Upserts ranked providers for an intent into PostgreSQL (when DB is attached).
   */
  async syncProvidersForIntent(intentId: string, limit = 10): Promise<number> {
    if (!this.db) return 0;
    const [{ epoch, miners: ranked }, allMiners] = await Promise.all([
      this.getRankedMinersForIntent(intentId, limit),
      this.getMiners(),
    ]);
    const bySlug = new Map(allMiners.map((m) => [m.slug, m]));
    let synced = 0;

    for (const r of ranked) {
      const m = bySlug.get(r.miner_slug);
      const telegraphMinerId = m?.id ?? `slug:${r.miner_slug}`;
      const operatorHost = extractOperatorHost(m?.base_url, r.miner_slug);
      await this.db.intelligenceProvider.upsert({
        where: { slug: r.miner_slug },
        update: {
          name: m?.name ?? r.miner_slug,
          baseUrl: m?.base_url ?? null,
          operatorHost,
          capabilitiesJson: (m?.capabilities ?? [intentId]) as Prisma.InputJsonValue,
          lastEpochScore: r.score.toFixed(6),
          lastEpochRank: r.rank,
          lastSeenEpoch: epoch,
          isActive: r.activation_status === "active",
        },
        create: {
          telegraphMinerId,
          slug: r.miner_slug,
          name: m?.name ?? r.miner_slug,
          baseUrl: m?.base_url ?? null,
          operatorHost,
          capabilitiesJson: (m?.capabilities ?? [intentId]) as Prisma.InputJsonValue,
          lastEpochScore: r.score.toFixed(6),
          lastEpochRank: r.rank,
          lastSeenEpoch: epoch,
          isActive: r.activation_status === "active",
        },
      });
      synced++;
    }
    return synced;
  }
}
