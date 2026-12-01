import { Decimal } from "decimal.js";
import type { Prisma, PrismaClient } from "@crypto-intel/db";
import { RESEARCH_NETWORKS, type ProtocolDefinition, type ResearchNetworkSlug } from "../protocol-registry/service.js";
import { DEFAULT_TELEGRAPH_DIAMOND, SEPOLIA_CAIP2 } from "../telegraph-client/client.js";
import type {
  EvidenceRecordItem,
  FullResearchJobState,
  TelegraphActivityItem,
} from "../orchestrator/service.js";
import type { AuditLogInput } from "../audit-logging/service.js";

// =============================================================================
// PostgreSQL Persistence Adapter via Prisma (Module #14)
// =============================================================================
// Durably persists research jobs, tasks, financial metrics, evidence records,
// wash findings, reports, Telegraph receipts, and rolling 24H spend across
// serverless instances and server restarts. Gracefully hydrates exact decimal.js
// values on read so financial math never suffers floating-point drift.

export interface ResearchPersistenceStore {
  readonly mode: "postgresql_prisma";
  ensureJobContext(protocol: ProtocolDefinition): Promise<{
    settlementNetworkId: string;
    researchNetworkId: string;
    protocolId: string;
    tokenId: string;
  }>;
  saveJobSnapshot(job: FullResearchJobState): Promise<void>;
  loadJob(jobId: string): Promise<FullResearchJobState | null>;
  listRecentJobs(limit?: number): Promise<FullResearchJobState[]>;
  loadEvidenceById(evidenceId: string): Promise<EvidenceRecordItem | null>;
  listGlobalTelegraphActivity(limit?: number): Promise<TelegraphActivityItem[]>;
  getRolling24hSpentUsd(): Promise<Decimal>;
  listRecentAuditLogs(limit?: number): Promise<Array<AuditLogInput & { id: string; timestamp: string }>>;
}

interface SerializedJobSnapshot {
  version: 1;
  job: Omit<
    FullResearchJobState,
    | "budgetCapUsd"
    | "totalSpentUsd"
    | "onchainToken"
    | "onchainTreasury"
    | "defillama"
    | "coingecko"
    | "supplyReconciliation"
    | "washActivity"
    | "incomeStatement"
  > & {
    budgetCapUsd: string;
    totalSpentUsd: string;
    onchainToken: Record<string, unknown> | null;
    supplyReconciliation: Record<string, unknown> | null;
    washActivity: Record<string, unknown> | null;
    incomeStatement: Record<string, unknown> | null;
  };
}

function decToStr(d: Decimal | null | undefined): string | null {
  return d ? d.toFixed(12) : null;
}

function strToDec(v: unknown): Decimal | null {
  if (v === null || v === undefined || v === "") return null;
  try {
    return new Decimal(String(v));
  } catch {
    return null;
  }
}

export function serializeJobForStorage(job: FullResearchJobState): SerializedJobSnapshot {
  return {
    version: 1,
    job: {
      id: job.id,
      protocol: job.protocol,
      status: job.status,
      progressPercent: job.progressPercent,
      currentStageMessage: job.currentStageMessage,
      windowDays: job.windowDays,
      pinnedMainnetBlock: job.pinnedMainnetBlock,
      budgetCapUsd: job.budgetCapUsd.toFixed(6),
      totalSpentUsd: job.totalSpentUsd.toFixed(6),
      telegraphCallsUsed: job.telegraphCallsUsed,
      maxTelegraphCalls: job.maxTelegraphCalls,
      dryRun: job.dryRun,
      tasks: job.tasks,
      gaps: job.gaps,
      events: job.events,
      evidence: job.evidence,
      telegraphActivity: job.telegraphActivity,
      report: job.report,
      errorMessage: job.errorMessage,
      startedAt: job.startedAt,
      completedAt: job.completedAt,
      createdAt: job.createdAt,
      onchainToken: job.onchainToken
        ? {
            ...job.onchainToken,
            blockNumber: job.onchainToken.blockNumber.toString(),
            normalizedTotalSupply: job.onchainToken.normalizedTotalSupply.toFixed(12),
          }
        : null,
      supplyReconciliation: job.supplyReconciliation
        ? {
            ...job.supplyReconciliation,
            authoritativeTotalSupply: decToStr(job.supplyReconciliation.authoritativeTotalSupply),
            circulatingSupply: decToStr(job.supplyReconciliation.circulatingSupply),
            circulatingSupplyRatioPct: decToStr(job.supplyReconciliation.circulatingSupplyRatioPct),
            discrepancies: job.supplyReconciliation.discrepancies.map((d) => ({
              ...d,
              authoritativeValue: d.authoritativeValue.toFixed(12),
              comparedValue: d.comparedValue.toFixed(12),
              deviationPct: d.deviationPct.toFixed(6),
            })),
          }
        : null,
      washActivity: job.washActivity
        ? {
            ...job.washActivity,
            washVolumePct: decToStr(job.washActivity.washVolumePct),
            supportingCrossChecks: {
              ...job.washActivity.supportingCrossChecks,
              volumeToMarketCap24hPct: decToStr(job.washActivity.supportingCrossChecks.volumeToMarketCap24hPct),
              feeToVolume24hBps: decToStr(job.washActivity.supportingCrossChecks.feeToVolume24hBps),
            },
          }
        : null,
      incomeStatement: job.incomeStatement
        ? {
            ...job.incomeStatement,
            metrics: job.incomeStatement.metrics.map((m) => ({
              ...m,
              value: decToStr(m.value),
            })),
          }
        : null,
    },
  };
}

export function deserializeJobFromStorage(snapshot: SerializedJobSnapshot): FullResearchJobState {
  const j = snapshot.job;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const onchainRaw = j.onchainToken as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const supplyRaw = j.supplyReconciliation as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const washRaw = j.washActivity as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const incomeRaw = j.incomeStatement as any;

  return {
    id: j.id,
    protocol: j.protocol,
    status: j.status,
    progressPercent: j.progressPercent,
    currentStageMessage: j.currentStageMessage,
    windowDays: j.windowDays,
    pinnedMainnetBlock: j.pinnedMainnetBlock,
    budgetCapUsd: new Decimal(j.budgetCapUsd),
    totalSpentUsd: new Decimal(j.totalSpentUsd),
    telegraphCallsUsed: j.telegraphCallsUsed,
    maxTelegraphCalls: j.maxTelegraphCalls,
    dryRun: j.dryRun,
    tasks: j.tasks ?? [],
    gaps: j.gaps ?? [],
    events: j.events ?? [],
    onchainTreasury: null,
    defillama: null,
    coingecko: null,
    onchainToken: onchainRaw
      ? {
          ...onchainRaw,
          blockNumber: BigInt(onchainRaw.blockNumber),
          normalizedTotalSupply: new Decimal(onchainRaw.normalizedTotalSupply),
        }
      : null,
    supplyReconciliation: supplyRaw
      ? {
          ...supplyRaw,
          authoritativeTotalSupply: strToDec(supplyRaw.authoritativeTotalSupply),
          circulatingSupply: strToDec(supplyRaw.circulatingSupply),
          circulatingSupplyRatioPct: strToDec(supplyRaw.circulatingSupplyRatioPct),
          discrepancies: Array.isArray(supplyRaw.discrepancies)
            ? supplyRaw.discrepancies.map((d: Record<string, unknown>) => ({
                ...d,
                authoritativeValue: new Decimal(String(d.authoritativeValue)),
                comparedValue: new Decimal(String(d.comparedValue)),
                deviationPct: new Decimal(String(d.deviationPct)),
              }))
            : [],
        }
      : null,
    washActivity: washRaw
      ? {
          ...washRaw,
          washVolumePct: strToDec(washRaw.washVolumePct),
          supportingCrossChecks: {
            ...washRaw.supportingCrossChecks,
            volumeToMarketCap24hPct: strToDec(washRaw.supportingCrossChecks?.volumeToMarketCap24hPct),
            feeToVolume24hBps: strToDec(washRaw.supportingCrossChecks?.feeToVolume24hBps),
          },
        }
      : null,
    incomeStatement: incomeRaw
      ? {
          ...incomeRaw,
          metrics: Array.isArray(incomeRaw.metrics)
            ? incomeRaw.metrics.map((m: Record<string, unknown>) => ({
                ...m,
                value: strToDec(m.value),
              }))
            : [],
        }
      : null,
    evidence: j.evidence ?? [],
    telegraphActivity: j.telegraphActivity ?? [],
    report: j.report ?? null,
    errorMessage: j.errorMessage ?? null,
    startedAt: j.startedAt ?? null,
    completedAt: j.completedAt ?? null,
    createdAt: j.createdAt,
  };
}

const NETWORK_EXPLORER_URLS: Record<ResearchNetworkSlug, { explorer: string; rpcEnv: string; symbol: string }> = {
  "ethereum-mainnet": {
    explorer: "https://etherscan.io",
    rpcEnv: "MAINNET_RPC_URL",
    symbol: "ETH",
  },
  "arbitrum-one": {
    explorer: "https://arbiscan.io",
    rpcEnv: "ARBITRUM_RPC_URL",
    symbol: "ETH",
  },
  "polygon-pos": {
    explorer: "https://polygonscan.com",
    rpcEnv: "POLYGON_RPC_URL",
    symbol: "POL",
  },
};

function safeDecimalForColumn(val: string | null): string | null {
  if (!val) return null;
  try {
    const d = new Decimal(val);
    if (!d.isFinite()) return null;
    return d.toFixed(12);
  } catch {
    return null;
  }
}

export class PrismaResearchPersistence implements ResearchPersistenceStore {
  readonly mode = "postgresql_prisma" as const;

  constructor(private readonly db: PrismaClient) {}

  async ensureJobContext(protocol: ProtocolDefinition): Promise<{
    settlementNetworkId: string;
    researchNetworkId: string;
    protocolId: string;
    tokenId: string;
  }> {
    const sepolia = await this.db.blockchainNetwork.upsert({
      where: { caip2Id: SEPOLIA_CAIP2 },
      update: {},
      create: {
        slug: "ethereum-sepolia",
        name: "Ethereum Sepolia",
        chainId: 11155111,
        caip2Id: SEPOLIA_CAIP2,
        role: "SETTLEMENT",
        environment: "TESTNET",
        nativeSymbol: "ETH",
        rpcUrlEnvKey: "SEPOLIA_RPC_URL",
        explorerBaseUrl: "https://sepolia.etherscan.io",
        escrowContract: DEFAULT_TELEGRAPH_DIAMOND,
      },
    });

    const netMeta = RESEARCH_NETWORKS[protocol.networkSlug];
    const netExtra = NETWORK_EXPLORER_URLS[protocol.networkSlug];

    const researchNet = await this.db.blockchainNetwork.upsert({
      where: { caip2Id: netMeta.caip2Id },
      update: {},
      create: {
        slug: protocol.networkSlug,
        name: netMeta.name,
        chainId: netMeta.chainId,
        caip2Id: netMeta.caip2Id,
        role: "RESEARCH",
        environment: "MAINNET",
        nativeSymbol: netExtra.symbol,
        rpcUrlEnvKey: netExtra.rpcEnv,
        explorerBaseUrl: netExtra.explorer,
      },
    });

    const dbProtocol = await this.db.protocol.upsert({
      where: { slug: protocol.slug },
      update: {
        name: protocol.name,
        category: protocol.category,
        description: protocol.description,
        defillamaSlug: protocol.defillamaSlug,
        coingeckoId: protocol.coingeckoId,
        treasuryAddress: protocol.treasuryAddress,
        feeCollectorAddress: protocol.feeCollectorAddress,
        isGoldenPath: protocol.isGoldenPath,
      },
      create: {
        slug: protocol.slug,
        name: protocol.name,
        category: protocol.category,
        description: protocol.description,
        websiteUrl: protocol.websiteUrl,
        defillamaSlug: protocol.defillamaSlug,
        coingeckoId: protocol.coingeckoId,
        treasuryAddress: protocol.treasuryAddress,
        feeCollectorAddress: protocol.feeCollectorAddress,
        primaryNetworkId: researchNet.id,
        isGoldenPath: protocol.isGoldenPath,
      },
    });

    const dbToken = await this.db.token.upsert({
      where: {
        networkId_contractAddress: {
          networkId: researchNet.id,
          contractAddress: protocol.primaryToken.contractAddress,
        },
      },
      update: {
        symbol: protocol.primaryToken.symbol,
        name: protocol.primaryToken.name,
        decimals: protocol.primaryToken.decimals,
        isProxy: protocol.primaryToken.isProxy,
      },
      create: {
        protocolId: dbProtocol.id,
        networkId: researchNet.id,
        symbol: protocol.primaryToken.symbol,
        name: protocol.primaryToken.name,
        contractAddress: protocol.primaryToken.contractAddress,
        decimals: protocol.primaryToken.decimals,
        isProxy: protocol.primaryToken.isProxy,
        coingeckoId: protocol.primaryToken.coingeckoId,
        isPrimary: true,
      },
    });

    return {
      settlementNetworkId: sepolia.id,
      researchNetworkId: researchNet.id,
      protocolId: dbProtocol.id,
      tokenId: dbToken.id,
    };
  }

  async saveJobSnapshot(job: FullResearchJobState): Promise<void> {
    const ctx = await this.ensureJobContext(job.protocol);
    const serialized = serializeJobForStorage(job);

    await this.db.$transaction(async (tx) => {
      await tx.researchJob.upsert({
        where: { id: job.id },
        update: {
          status: job.status,
          progressPercent: job.progressPercent,
          currentStageMessage: job.currentStageMessage,
          pinnedMainnetBlock: job.pinnedMainnetBlock ? BigInt(job.pinnedMainnetBlock) : null,
          totalSpentUsd: job.totalSpentUsd.toFixed(6),
          telegraphCallsUsed: job.telegraphCallsUsed,
          gapsJson: job.gaps as unknown as Prisma.InputJsonValue,
          inputQueryJson: {
            protocolSlug: job.protocol.slug,
            windowDays: job.windowDays,
            __snapshot: serialized,
          } as unknown as Prisma.InputJsonValue,
          errorMessage: job.errorMessage,
          startedAt: job.startedAt ? new Date(job.startedAt) : null,
          completedAt: job.completedAt ? new Date(job.completedAt) : null,
        },
        create: {
          id: job.id,
          protocolId: ctx.protocolId,
          settlementNetworkId: ctx.settlementNetworkId,
          researchNetworkId: ctx.researchNetworkId,
          status: job.status,
          progressPercent: job.progressPercent,
          currentStageMessage: job.currentStageMessage,
          windowDays: job.windowDays,
          pinnedMainnetBlock: job.pinnedMainnetBlock ? BigInt(job.pinnedMainnetBlock) : null,
          budgetCapUsd: job.budgetCapUsd.toFixed(6),
          totalReservedUsd: job.totalSpentUsd.toFixed(6),
          totalSpentUsd: job.totalSpentUsd.toFixed(6),
          maxTelegraphCalls: job.maxTelegraphCalls,
          telegraphCallsUsed: job.telegraphCallsUsed,
          dryRun: job.dryRun,
          gapsJson: job.gaps as unknown as Prisma.InputJsonValue,
          inputQueryJson: {
            protocolSlug: job.protocol.slug,
            windowDays: job.windowDays,
            __snapshot: serialized,
          } as unknown as Prisma.InputJsonValue,
          errorMessage: job.errorMessage,
          startedAt: job.startedAt ? new Date(job.startedAt) : null,
          completedAt: job.completedAt ? new Date(job.completedAt) : null,
          createdAt: new Date(job.createdAt),
        },
      });

      // Persist structured tasks
      for (const t of job.tasks) {
        const mappedType = (
          [
            "PROTOCOL_RESOLVE",
            "BASELINE_DEFILLAMA",
            "BASELINE_COINGECKO",
            "ONCHAIN_VIEM_READ",
            "TELEGRAPH_INTENT_ASK",
            "NORMALIZE_EVIDENCE",
            "FINANCIAL_CALCULATION",
            "WASH_ACTIVITY_ANALYSIS",
            "REPORT_SYNTHESIS",
          ].includes(t.taskType)
            ? t.taskType
            : "PROTOCOL_RESOLVE"
        ) as Prisma.ResearchTaskCreateInput["taskType"];

        await tx.researchTask.upsert({
          where: { jobId_taskKey: { jobId: job.id, taskKey: t.taskKey } },
          update: {
            status: t.status,
            errorMessage: t.status === "FAILED" ? t.message : null,
            outputSummaryJson: t.message ? ({ message: t.message } as Prisma.InputJsonValue) : undefined,
            startedAt: t.startedAt ? new Date(t.startedAt) : null,
            completedAt: t.completedAt ? new Date(t.completedAt) : null,
          },
          create: {
            id: t.id,
            jobId: job.id,
            taskKey: t.taskKey,
            taskType: mappedType,
            label: t.label,
            status: t.status,
            targetIntent: t.targetIntent,
            outputSummaryJson: t.message ? ({ message: t.message } as Prisma.InputJsonValue) : undefined,
            startedAt: t.startedAt ? new Date(t.startedAt) : null,
            completedAt: t.completedAt ? new Date(t.completedAt) : null,
          },
        });
      }

      // Persist EvidenceRecord rows (idempotent by UUID)
      for (const ev of job.evidence) {
        await tx.evidenceRecord.upsert({
          where: { id: ev.id },
          update: {
            independentCorroborationCount: ev.independentCorroborationCount,
          },
          create: {
            id: ev.id,
            jobId: job.id,
            operatorHost: ev.operatorHost,
            metricName: ev.metricName,
            observedValue: safeDecimalForColumn(ev.observedValue),
            observedText: ev.observedText,
            unit: ev.unit,
            currency: ev.currency,
            dataSource: ev.dataSource,
            telegraphIntent: ev.telegraphIntent,
            externalRequestId: ev.externalRequestId,
            receiptRef: ev.receiptRef,
            requestedAt: new Date(ev.requestedAt),
            observationPeriodStart: ev.observationPeriodStart ? new Date(ev.observationPeriodStart) : null,
            observationPeriodEnd: ev.observationPeriodEnd ? new Date(ev.observationPeriodEnd) : null,
            verificationStatus: ev.verificationStatus,
            confidenceLevel: ev.confidenceLevel,
            confidenceScore: ev.confidenceScore,
            independentCorroborationCount: ev.independentCorroborationCount,
            limitations: ev.limitations,
            rawSnapshotJson: (ev.rawSnapshot ?? {}) as Prisma.InputJsonValue,
          },
        });
      }

      // Persist generated institutional report when ready
      if (job.report) {
        const methText = job.report.methodologyAndLimitations.join("\n");
        const limText = job.report.washActivityAssessment.disclaimer;
        await tx.researchReport.upsert({
          where: { jobId: job.id },
          update: {
            title: job.report.title,
            executiveSummary: job.report.executiveSummary,
            sectionsJson: job.report as unknown as Prisma.InputJsonValue,
            methodologyMarkdown: methText,
            limitationsMarkdown: limText,
            conclusion: job.report.conclusion,
            dataFreshnessJson: {
              generatedAt: job.report.generatedAt,
              pinnedMainnetBlock: job.pinnedMainnetBlock,
            } as Prisma.InputJsonValue,
          },
          create: {
            jobId: job.id,
            protocolId: ctx.protocolId,
            title: job.report.title,
            executiveSummary: job.report.executiveSummary,
            sectionsJson: job.report as unknown as Prisma.InputJsonValue,
            methodologyMarkdown: methText,
            limitationsMarkdown: limText,
            conclusion: job.report.conclusion,
            dataFreshnessJson: {
              generatedAt: job.report.generatedAt,
              pinnedMainnetBlock: job.pinnedMainnetBlock,
            } as Prisma.InputJsonValue,
          },
        });
      }
    });
  }

  private extractJobFromRow(row: { inputQueryJson: unknown }): FullResearchJobState | null {
    const q = row.inputQueryJson as { __snapshot?: SerializedJobSnapshot } | null;
    if (q?.__snapshot && q.__snapshot.version === 1) {
      return deserializeJobFromStorage(q.__snapshot);
    }
    return null;
  }

  async loadJob(jobId: string): Promise<FullResearchJobState | null> {
    const row = await this.db.researchJob.findUnique({
      where: { id: jobId },
      select: { inputQueryJson: true },
    });
    if (!row) return null;
    return this.extractJobFromRow(row);
  }

  async listRecentJobs(limit = 50): Promise<FullResearchJobState[]> {
    const rows = await this.db.researchJob.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { inputQueryJson: true },
    });
    const out: FullResearchJobState[] = [];
    for (const row of rows) {
      const hydrated = this.extractJobFromRow(row);
      if (hydrated) out.push(hydrated);
    }
    return out;
  }

  async loadEvidenceById(evidenceId: string): Promise<EvidenceRecordItem | null> {
    const row = await this.db.evidenceRecord.findUnique({
      where: { id: evidenceId },
    });
    if (!row) return null;
    return {
      id: row.id,
      jobId: row.jobId,
      metricKey: null,
      metricName: row.metricName,
      observedValue: row.observedValue?.toString() ?? null,
      observedText: row.observedText,
      unit: row.unit,
      currency: row.currency,
      dataSource: row.dataSource,
      telegraphIntent: row.telegraphIntent,
      providerSlug: null,
      providerName: null,
      operatorHost: row.operatorHost,
      externalRequestId: row.externalRequestId,
      receiptRef: row.receiptRef,
      receiptId: row.receiptId,
      requestedAt: row.requestedAt.toISOString(),
      observationPeriodStart: row.observationPeriodStart?.toISOString() ?? null,
      observationPeriodEnd: row.observationPeriodEnd?.toISOString() ?? null,
      verificationStatus: row.verificationStatus,
      confidenceLevel: row.confidenceLevel,
      confidenceScore: row.confidenceScore?.toString() ?? null,
      independentCorroborationCount: row.independentCorroborationCount,
      limitations: row.limitations,
      rawSnapshot: row.rawSnapshotJson,
    };
  }

  async listGlobalTelegraphActivity(limit = 100): Promise<TelegraphActivityItem[]> {
    const jobs = await this.listRecentJobs(25);
    const items: TelegraphActivityItem[] = [];
    for (const job of jobs) {
      items.push(...job.telegraphActivity);
    }
    items.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return items.slice(0, limit);
  }

  async getRolling24hSpentUsd(): Promise<Decimal> {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const agg = await this.db.paymentRecord.aggregate({
      where: {
        createdAt: { gte: cutoff },
        status: { in: ["RESERVED", "SETTLED"] },
      },
      _sum: { billedAmountUsd: true },
    });
    return new Decimal(agg._sum.billedAmountUsd?.toString() ?? "0");
  }

  async listRecentAuditLogs(
    limit = 100,
  ): Promise<Array<AuditLogInput & { id: string; timestamp: string }>> {
    const rows = await this.db.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return rows.map((r) => ({
      id: r.id,
      jobId: r.jobId,
      userId: r.userId,
      actorType: r.actorType,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      severity: r.severity,
      metadata: (r.metadataJson as Record<string, unknown> | null) ?? undefined,
      timestamp: r.createdAt.toISOString(),
    }));
  }
}

export function isRealDatabaseUrl(url: string | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return /^postgres(ql)?:\/\/.+/i.test(trimmed);
}
