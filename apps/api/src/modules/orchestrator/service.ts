import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { Decimal } from "decimal.js";
import {
  assertValidJobTransition,
  JOB_STAGE_PROGRESS,
  TELEGRAPH_INTENTS,
  type CreateResearchJobRequest,
  type JobSseEvent,
  type JobStatus,
  type VerificationStatus,
} from "@crypto-intel/shared";
import { ProtocolRegistry, RESEARCH_NETWORKS, type ProtocolDefinition } from "../protocol-registry/service.js";
import { ReadOnlyOnChainService, type OnChainTokenVerification, type OnChainTreasurySnapshot } from "../onchain-baseline/viem-reader.js";
import { DefiLlamaConnector, type DefiLlamaProtocolFinancials } from "../onchain-baseline/defillama.js";
import { CoinGeckoConnector, type CoinGeckoTokenSnapshot } from "../onchain-baseline/coingecko.js";
import {
  normalizeTelegraphResponse,
  reconcileTokenSupply,
  type NormalizedHolderCount,
  type NormalizedOnchainMetric,
  type NormalizedTokenSupply,
  type NormalizedWashTrading,
  type TokenSupplyReconciliation,
} from "../normalization/service.js";
import { analyzeWashActivity, type WashActivityAssessment } from "../wash-activity/service.js";
import { computeTokenIncomeStatement, type TokenIncomeStatementResult } from "../financial-engine/service.js";
import { ProviderManager } from "../provider-manager/service.js";
import {
  SEPOLIA_CAIP2,
  TelegraphClient,
  TelegraphCredentialsError,
  type TelegraphAskExecutionResult,
} from "../telegraph-client/client.js";
import {
  BudgetLimitExceededError,
  PaymentController,
  type SpendGuardrailConfig,
} from "../payment-controller/service.js";
import { evaluateIndependentCorroboration } from "../evidence-receipts/service.js";
import type { AuditLogger } from "../audit-logging/service.js";
import { buildResearchReport, type GeneratedResearchReport } from "../reporting/service.js";
import type { ResearchPersistenceStore } from "../persistence/prisma-store.js";

// =============================================================================
// Async Research Orchestrator & Job Worker (Module #2)
// =============================================================================
// Executes protocol research jobs asynchronously via explicit state machine:
// QUEUED -> PLANNING -> PURCHASING_INTELLIGENCE -> NORMALIZING -> CALCULATING
// -> COMPLETED | COMPLETED_WITH_GAPS | FAILED
//
// Streams live SSE events to frontend clients while preserving full evidence,
// real Telegraph activity & receipts, and graceful degradation on gaps.

export interface JobTaskRecord {
  id: string;
  taskKey: string;
  taskType: string;
  label: string;
  status: "PENDING" | "RUNNING" | "SUCCEEDED" | "PARTIAL" | "SKIPPED" | "FAILED";
  targetIntent: string | null;
  message: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface JobGapRecord {
  section: string;
  intentId: string | null;
  reason: string;
  timestamp: string;
}

export interface EvidenceRecordItem {
  id: string;
  jobId: string;
  metricKey: string | null;
  metricName: string;
  observedValue: string | null;
  observedText: string | null;
  unit: string;
  currency: string | null;
  dataSource: string;
  telegraphIntent: string | null;
  providerSlug: string | null;
  providerName: string | null;
  operatorHost: string | null;
  externalRequestId: string | null;
  receiptRef: string | null;
  receiptId: string | null;
  requestedAt: string;
  observationPeriodStart: string | null;
  observationPeriodEnd: string | null;
  verificationStatus: VerificationStatus;
  confidenceLevel: "HIGH" | "MEDIUM" | "LOW" | "NONE";
  confidenceScore: string | null;
  independentCorroborationCount: number;
  limitations: string | null;
  rawSnapshot: unknown;
}

export interface TelegraphActivityItem {
  id: string;
  jobId: string;
  protocolName: string;
  intentId: string;
  idempotencyKey: string;
  settlementNetwork: string;
  settlementRail: string;
  status: string;
  httpStatus: number;
  quotedUsd: string;
  billedUsd: string;
  providerSlug: string | null;
  operatorHost: string | null;
  receiptHash: string | null;
  rawReceiptHeader: string | null;
  parsedReceipt: Record<string, unknown> | null;
  requestPayload: Record<string, unknown>;
  rawResponseBody: unknown;
  errorMessage: string | null;
  timestamp: string;
}

export interface FullResearchJobState {
  id: string;
  protocol: ProtocolDefinition;
  status: JobStatus;
  progressPercent: number;
  currentStageMessage: string;
  windowDays: 7 | 30 | 90;
  pinnedMainnetBlock: string | null;
  budgetCapUsd: Decimal;
  totalSpentUsd: Decimal;
  telegraphCallsUsed: number;
  maxTelegraphCalls: number;
  dryRun: boolean;
  tasks: JobTaskRecord[];
  gaps: JobGapRecord[];
  events: JobSseEvent[];
  onchainToken: OnChainTokenVerification | null;
  onchainTreasury: OnChainTreasurySnapshot | null;
  defillama: DefiLlamaProtocolFinancials | null;
  coingecko: CoinGeckoTokenSnapshot | null;
  supplyReconciliation: TokenSupplyReconciliation | null;
  washActivity: WashActivityAssessment | null;
  incomeStatement: TokenIncomeStatementResult | null;
  evidence: EvidenceRecordItem[];
  telegraphActivity: TelegraphActivityItem[];
  report: GeneratedResearchReport | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export class ResearchOrchestrator {
  private readonly emitter = new EventEmitter();
  private readonly jobs = new Map<string, FullResearchJobState>();
  private readonly evidenceIndex = new Map<string, EvidenceRecordItem>();
  private readonly globalTelegraphActivity: TelegraphActivityItem[] = [];

  constructor(
    private readonly registry: ProtocolRegistry,
    private readonly onchain: ReadOnlyOnChainService,
    private readonly defillama: DefiLlamaConnector,
    private readonly coingecko: CoinGeckoConnector,
    private readonly providerManager: ProviderManager,
    private readonly telegraphClient: TelegraphClient,
    private readonly paymentController: PaymentController,
    private readonly audit: AuditLogger,
    private readonly guardrails: SpendGuardrailConfig,
    private readonly persistence?: ResearchPersistenceStore,
  ) {
    this.emitter.setMaxListeners(100);
  }

  get storageMode(): "postgresql_prisma" | "memory_ephemeral" {
    return this.persistence ? "postgresql_prisma" : "memory_ephemeral";
  }

  private async persistJobSafe(job: FullResearchJobState): Promise<void> {
    if (!this.persistence) return;
    try {
      await this.persistence.saveJobSnapshot(job);
    } catch {
      // Preserve in-memory execution if DB is momentarily unavailable
    }
  }

  subscribe(jobId: string, listener: (ev: JobSseEvent) => void): () => void {
    const channel = `job:${jobId}`;
    this.emitter.on(channel, listener);
    return () => this.emitter.off(channel, listener);
  }

  listJobs(): FullResearchJobState[] {
    return [...this.jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listJobsAsync(limit = 50): Promise<FullResearchJobState[]> {
    if (this.persistence) {
      try {
        const persisted = await this.persistence.listRecentJobs(limit);
        const byId = new Map<string, FullResearchJobState>();
        for (const j of this.jobs.values()) byId.set(j.id, j);
        for (const j of persisted) {
          if (!byId.has(j.id)) byId.set(j.id, j);
        }
        return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
      } catch {
        // Fallback to in-memory map
      }
    }
    return this.listJobs().slice(0, limit);
  }

  getJob(jobId: string): FullResearchJobState | undefined {
    return this.jobs.get(jobId);
  }

  async getJobAsync(jobId: string): Promise<FullResearchJobState | undefined> {
    const mem = this.jobs.get(jobId);
    if (mem) return mem;
    if (this.persistence) {
      try {
        const loaded = await this.persistence.loadJob(jobId);
        if (loaded) {
          this.jobs.set(loaded.id, loaded);
          for (const ev of loaded.evidence) this.evidenceIndex.set(ev.id, ev);
          return loaded;
        }
      } catch {
        // Fallback
      }
    }
    return undefined;
  }

  getEvidenceById(evidenceId: string): EvidenceRecordItem | undefined {
    return this.evidenceIndex.get(evidenceId);
  }

  async getEvidenceByIdAsync(evidenceId: string): Promise<EvidenceRecordItem | undefined> {
    const mem = this.evidenceIndex.get(evidenceId);
    if (mem) return mem;
    if (this.persistence) {
      try {
        const loaded = await this.persistence.loadEvidenceById(evidenceId);
        if (loaded) {
          this.evidenceIndex.set(loaded.id, loaded);
          return loaded;
        }
      } catch {
        // Fallback
      }
    }
    return undefined;
  }

  getGlobalTelegraphActivity(limit = 50): TelegraphActivityItem[] {
    return this.globalTelegraphActivity.slice(0, limit);
  }

  async getGlobalTelegraphActivityAsync(limit = 100): Promise<TelegraphActivityItem[]> {
    if (this.persistence) {
      try {
        const persisted = await this.persistence.listGlobalTelegraphActivity(limit);
        const seen = new Set<string>();
        const merged: TelegraphActivityItem[] = [];
        for (const item of [...this.globalTelegraphActivity, ...persisted]) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        merged.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
        return merged.slice(0, limit);
      } catch {
        // Fallback
      }
    }
    return this.getGlobalTelegraphActivity(limit);
  }

  getRolling24hSpentUsd(): Decimal {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return this.globalTelegraphActivity
      .filter((a) => Date.parse(a.timestamp) >= cutoff && (a.status === "SUCCEEDED" || a.status === "PARTIAL"))
      .reduce((sum, a) => sum.plus(new Decimal(a.billedUsd)), new Decimal(0));
  }

  async getRolling24hSpentUsdAsync(): Promise<Decimal> {
    if (this.persistence) {
      try {
        return await this.persistence.getRolling24hSpentUsd();
      } catch {
        // Fallback
      }
    }
    return this.getRolling24hSpentUsd();
  }

  private emit(job: FullResearchJobState, event: JobSseEvent): void {
    job.events.push(event);
    this.emitter.emit(`job:${job.id}`, event);
  }

  private async transition(job: FullResearchJobState, next: JobStatus, message: string): Promise<void> {
    const prev = job.status;
    assertValidJobTransition(prev, next);
    job.status = next;
    job.progressPercent = JOB_STAGE_PROGRESS[next];
    job.currentStageMessage = message;
    if (next === "PLANNING" && !job.startedAt) job.startedAt = new Date().toISOString();
    if (next === "COMPLETED" || next === "COMPLETED_WITH_GAPS" || next === "FAILED") {
      job.completedAt = new Date().toISOString();
    }

    await this.audit.log({
      jobId: job.id,
      actorType: "AGENT",
      action: "JOB_STATE_TRANSITION",
      entityType: "ResearchJob",
      entityId: job.id,
      metadata: { from: prev, to: next, message },
    });

    this.emit(job, {
      eventId: randomUUID(),
      jobId: job.id,
      timestamp: new Date().toISOString(),
      type: "job.state_changed",
      fromStatus: prev,
      toStatus: next,
      progressPercent: job.progressPercent,
      message,
    });
  }

  private upsertTask(
    job: FullResearchJobState,
    taskKey: string,
    patch: Partial<JobTaskRecord> & { taskType: string; label: string; status: JobTaskRecord["status"] },
  ): JobTaskRecord {
    let existing = job.tasks.find((t) => t.taskKey === taskKey);
    const now = new Date().toISOString();
    if (!existing) {
      existing = {
        id: randomUUID(),
        taskKey,
        taskType: patch.taskType,
        label: patch.label,
        status: patch.status,
        targetIntent: patch.targetIntent ?? null,
        message: patch.message ?? null,
        startedAt: patch.status === "RUNNING" ? now : null,
        completedAt: ["SUCCEEDED", "PARTIAL", "FAILED", "SKIPPED"].includes(patch.status) ? now : null,
      };
      job.tasks.push(existing);
    } else {
      existing.status = patch.status;
      if (patch.message !== undefined) existing.message = patch.message;
      if (patch.status === "RUNNING" && !existing.startedAt) existing.startedAt = now;
      if (["SUCCEEDED", "PARTIAL", "FAILED", "SKIPPED"].includes(patch.status)) existing.completedAt = now;
    }

    this.emit(job, {
      eventId: randomUUID(),
      jobId: job.id,
      timestamp: now,
      type: "task.updated",
      taskId: existing.id,
      taskKey: existing.taskKey,
      taskType: existing.taskType,
      label: existing.label,
      status: existing.status,
      targetIntent: existing.targetIntent,
      message: existing.message,
    });

    return existing;
  }

  private recordGap(job: FullResearchJobState, section: string, intentId: string | null, reason: string): void {
    const gap: JobGapRecord = {
      section,
      intentId,
      reason,
      timestamp: new Date().toISOString(),
    };
    job.gaps.push(gap);
    this.emit(job, {
      eventId: randomUUID(),
      jobId: job.id,
      timestamp: gap.timestamp,
      type: "job.gap_recorded",
      section,
      intentId,
      reason,
    });
  }

  private addEvidence(job: FullResearchJobState, item: Omit<EvidenceRecordItem, "id" | "jobId">): EvidenceRecordItem {
    const full: EvidenceRecordItem = {
      id: randomUUID(),
      jobId: job.id,
      ...item,
    };
    job.evidence.push(full);
    this.evidenceIndex.set(full.id, full);
    this.emit(job, {
      eventId: randomUUID(),
      jobId: job.id,
      timestamp: new Date().toISOString(),
      type: "evidence.attached",
      evidenceId: full.id,
      metricName: full.metricName,
      verificationStatus: full.verificationStatus,
      dataSource: full.dataSource,
      receiptRef: full.receiptRef,
    });
    return full;
  }

  /**
   * Enqueues a new research job and starts asynchronous background execution immediately.
   * When `waitForCompletion` is true (used in stateless serverless environments like Vercel),
   * awaits completion before returning so the function does not freeze mid-job.
   */
  enqueueJob(input: CreateResearchJobRequest): FullResearchJobState {
    const job = this.createJobRecord(input);
    // Run asynchronously outside the HTTP request cycle
    setImmediate(() => {
      void this.executeJobPipeline(job);
    });
    return job;
  }

  async runJobToCompletion(input: CreateResearchJobRequest): Promise<FullResearchJobState> {
    const job = this.createJobRecord(input);
    await this.executeJobPipeline(job);
    return job;
  }

  private createJobRecord(input: CreateResearchJobRequest): FullResearchJobState {
    let protocol: ProtocolDefinition | undefined;
    if (input.protocolSlug) {
      protocol = this.registry.getBySlug(input.protocolSlug);
    } else if (input.customProtocol) {
      protocol = this.registry.registerCustomProtocol(input.customProtocol);
    }
    if (!protocol) {
      throw new Error(`Protocol not found: ${input.protocolSlug ?? input.protocolId ?? "unknown"}`);
    }

    const requestedBudget = input.maxBudgetUsd
      ? Decimal.min(new Decimal(input.maxBudgetUsd), this.guardrails.maxJobBudgetUsd)
      : this.guardrails.maxJobBudgetUsd;

    const job: FullResearchJobState = {
      id: randomUUID(),
      protocol,
      status: "QUEUED",
      progressPercent: JOB_STAGE_PROGRESS.QUEUED,
      currentStageMessage: `Queued financial intelligence investigation for ${protocol.name}.`,
      windowDays: input.windowDays ?? 30,
      pinnedMainnetBlock: null,
      budgetCapUsd: requestedBudget,
      totalSpentUsd: new Decimal(0),
      telegraphCallsUsed: 0,
      maxTelegraphCalls: this.guardrails.maxTelegraphCallsPerJob,
      dryRun: input.dryRun ?? this.guardrails.dryRunDefault,
      tasks: [],
      gaps: [],
      events: [],
      onchainToken: null,
      onchainTreasury: null,
      defillama: null,
      coingecko: null,
      supplyReconciliation: null,
      washActivity: null,
      incomeStatement: null,
      evidence: [],
      telegraphActivity: [],
      report: null,
      errorMessage: null,
      startedAt: null,
      completedAt: null,
      createdAt: new Date().toISOString(),
    };

    this.jobs.set(job.id, job);
    return job;
  }

  private async executeJobPipeline(job: FullResearchJobState): Promise<void> {
    try {
      // -----------------------------------------------------------------------
      // STAGE 1: PLANNING
      // -----------------------------------------------------------------------
      await this.transition(
        job,
        "PLANNING",
        `Pinning ${RESEARCH_NETWORKS[job.protocol.networkSlug].name} block and planning verification sub-tasks...`,
      );

      this.upsertTask(job, "onchain:viem", {
        taskType: "ONCHAIN_VIEM_READ",
        label: `Read-Only Mainnet viem: ${job.protocol.primaryToken.symbol} totalSupply(), decimals() & proxy`,
        status: "PENDING",
      });
      this.upsertTask(job, "baseline:defillama", {
        taskType: "BASELINE_DEFILLAMA",
        label: "DefiLlama Fees & Revenue historical series",
        status: "PENDING",
      });
      this.upsertTask(job, "baseline:coingecko", {
        taskType: "BASELINE_COINGECKO",
        label: "CoinGecko spot price, volume & circulating supply",
        status: "PENDING",
      });
      this.upsertTask(job, "telegraph:supply", {
        taskType: "TELEGRAPH_INTENT_ASK",
        label: "Telegraph: TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL",
        targetIntent: TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY,
        status: "PENDING",
      });
      this.upsertTask(job, "telegraph:wash", {
        taskType: "TELEGRAPH_INTENT_ASK",
        label: "Telegraph: WASH_TRADING_DETECTION_GENERAL",
        targetIntent: TELEGRAPH_INTENTS.WASH_TRADING_DETECTION,
        status: "PENDING",
      });
      if (job.protocol.treasuryAddress) {
        this.upsertTask(job, "telegraph:onchain_metric", {
          taskType: "TELEGRAPH_INTENT_ASK",
          label: "Telegraph: ONCHAIN_METRIC_VERIFY_GENERAL (pinned block)",
          targetIntent: TELEGRAPH_INTENTS.ONCHAIN_METRIC_VERIFY,
          status: "PENDING",
        });
      }
      this.upsertTask(job, "telegraph:holders", {
        taskType: "TELEGRAPH_INTENT_ASK",
        label: "Telegraph: TOKEN_HOLDER_COUNT_GENERAL",
        targetIntent: TELEGRAPH_INTENTS.TOKEN_HOLDER_COUNT,
        status: "PENDING",
      });

      // Execute Baseline Read Layer in parallel (Mainnet viem + DefiLlama + CoinGecko)
      const viemTask = this.upsertTask(job, "onchain:viem", {
        taskType: "ONCHAIN_VIEM_READ",
        label: `Read-Only Mainnet viem: ${job.protocol.primaryToken.symbol} totalSupply(), decimals() & proxy`,
        status: "RUNNING",
      });
      const llamaTask = this.upsertTask(job, "baseline:defillama", {
        taskType: "BASELINE_DEFILLAMA",
        label: "DefiLlama Fees & Revenue historical series",
        status: "RUNNING",
      });
      const cgTask = this.upsertTask(job, "baseline:coingecko", {
        taskType: "BASELINE_COINGECKO",
        label: "CoinGecko spot price, volume & circulating supply",
        status: "RUNNING",
      });

      const [onchainRes, llamaRes, cgRes] = await Promise.allSettled([
        (async () => {
          const latestBlock = await this.onchain.getLatestBlockNumber(job.protocol.networkSlug);
          // Pin 12 blocks behind head (~2.4m on Ethereum) so all distributed RPC/Telegraph miners have indexed it
          const block = latestBlock > 12n ? latestBlock - 12n : latestBlock;
          job.pinnedMainnetBlock = block.toString();
          const token = await this.onchain.verifyTokenSupply(
            job.protocol.primaryToken.contractAddress,
            job.protocol.networkSlug,
            block,
          );
          const treasury = job.protocol.treasuryAddress
            ? await this.onchain
                .readTreasurySnapshot(job.protocol.treasuryAddress, job.protocol.networkSlug, block)
                .catch(() => null)
            : null;
          return { token, treasury };
        })(),
        job.protocol.defillamaSlug
          ? this.defillama.fetchProtocolFinancials(job.protocol.defillamaSlug)
          : Promise.resolve(null),
        job.protocol.coingeckoId
          ? this.coingecko.fetchTokenSnapshot(job.protocol.coingeckoId)
          : Promise.resolve(null),
      ]);

      if (onchainRes.status === "fulfilled") {
        job.onchainToken = onchainRes.value.token;
        job.onchainTreasury = onchainRes.value.treasury;
        this.upsertTask(job, viemTask.taskKey, {
          taskType: viemTask.taskType,
          label: viemTask.label,
          status: "SUCCEEDED",
          message: `Verified on block #${onchainRes.value.token.blockNumber.toString()} (${onchainRes.value.token.normalizedTotalSupply.toFixed(0)} ${job.protocol.primaryToken.symbol}, decimals=${onchainRes.value.token.decimals})`,
        });
        this.addEvidence(job, {
          metricKey: "token_total_supply",
          metricName: "Token Total Supply (On-Chain Authoritative)",
          observedValue: onchainRes.value.token.normalizedTotalSupply.toFixed(6),
          observedText: `raw=${onchainRes.value.token.rawTotalSupply}, decimals=${onchainRes.value.token.decimals}, proxy=${onchainRes.value.token.proxyStandard}`,
          unit: "TOKENS",
          currency: null,
          dataSource: "Mainnet RPC:viem",
          telegraphIntent: null,
          providerSlug: null,
          providerName: onchainRes.value.token.rpcHost,
          operatorHost: onchainRes.value.token.rpcHost,
          externalRequestId: `block:${onchainRes.value.token.blockNumber.toString()}`,
          receiptRef: `${onchainRes.value.token.caip2Id}@block:${onchainRes.value.token.blockNumber.toString()}`,
          receiptId: null,
          requestedAt: onchainRes.value.token.observedAt,
          observationPeriodStart: null,
          observationPeriodEnd: onchainRes.value.token.observedAt,
          verificationStatus: "VERIFIED",
          confidenceLevel: "HIGH",
          confidenceScore: "1.0000",
          independentCorroborationCount: 1,
          limitations: null,
          rawSnapshot: {
            contractAddress: onchainRes.value.token.contractAddress,
            blockNumber: onchainRes.value.token.blockNumber.toString(),
            rawTotalSupply: onchainRes.value.token.rawTotalSupply,
            decimals: onchainRes.value.token.decimals,
            isProxy: onchainRes.value.token.isProxy,
            proxyStandard: onchainRes.value.token.proxyStandard,
            implementationAddress: onchainRes.value.token.implementationAddress,
          },
        });
      } else {
        const msg = onchainRes.reason instanceof Error ? onchainRes.reason.message : String(onchainRes.reason);
        this.upsertTask(job, viemTask.taskKey, {
          taskType: viemTask.taskType,
          label: viemTask.label,
          status: "FAILED",
          message: msg,
        });
        this.recordGap(job, "Token Supply (Mainnet viem)", null, msg);
      }

      if (llamaRes.status === "fulfilled" && llamaRes.value) {
        job.defillama = llamaRes.value;
        this.upsertTask(job, llamaTask.taskKey, {
          taskType: llamaTask.taskType,
          label: llamaTask.label,
          status: "SUCCEEDED",
          message: `Loaded ${llamaRes.value.grossFees?.dailyPoints.length ?? 0} daily fee points & ${llamaRes.value.protocolRevenue?.dailyPoints.length ?? 0} revenue points.`,
        });
        if (llamaRes.value.grossFees?.total30d) {
          this.addEvidence(job, {
            metricKey: "gross_protocol_fees_30d",
            metricName: "Gross Protocol Fees (30D)",
            observedValue: llamaRes.value.grossFees.total30d.toFixed(6),
            observedText: null,
            unit: "USD",
            currency: "USD",
            dataSource: llamaRes.value.sourceName,
            telegraphIntent: null,
            providerSlug: "defillama",
            providerName: "DefiLlama",
            operatorHost: llamaRes.value.operatorHost,
            externalRequestId: llamaRes.value.slug,
            receiptRef: llamaRes.value.grossFees.endpointUrl,
            receiptId: null,
            requestedAt: llamaRes.value.fetchedAt,
            observationPeriodStart: null,
            observationPeriodEnd: llamaRes.value.fetchedAt,
            verificationStatus: "REPORTED",
            confidenceLevel: "MEDIUM",
            confidenceScore: "0.7500",
            independentCorroborationCount: 1,
            limitations: llamaRes.value.limitations.join(" "),
            rawSnapshot: {
              total24h: llamaRes.value.grossFees.total24h?.toFixed(2),
              total7d: llamaRes.value.grossFees.total7d?.toFixed(2),
              total30d: llamaRes.value.grossFees.total30d?.toFixed(2),
            },
          });
        }
        if (llamaRes.value.protocolRevenue?.total30d) {
          this.addEvidence(job, {
            metricKey: "net_protocol_revenue_30d",
            metricName: "Net Protocol Revenue (30D)",
            observedValue: llamaRes.value.protocolRevenue.total30d.toFixed(6),
            observedText: null,
            unit: "USD",
            currency: "USD",
            dataSource: llamaRes.value.sourceName,
            telegraphIntent: null,
            providerSlug: "defillama",
            providerName: "DefiLlama",
            operatorHost: llamaRes.value.operatorHost,
            externalRequestId: llamaRes.value.slug,
            receiptRef: llamaRes.value.protocolRevenue.endpointUrl,
            receiptId: null,
            requestedAt: llamaRes.value.fetchedAt,
            observationPeriodStart: null,
            observationPeriodEnd: llamaRes.value.fetchedAt,
            verificationStatus: "REPORTED",
            confidenceLevel: "MEDIUM",
            confidenceScore: "0.7500",
            independentCorroborationCount: 1,
            limitations: "Protocol-retained revenue reported by DefiLlama; distinct from token-holder distributions.",
            rawSnapshot: {
              total24h: llamaRes.value.protocolRevenue.total24h?.toFixed(2),
              total7d: llamaRes.value.protocolRevenue.total7d?.toFixed(2),
              total30d: llamaRes.value.protocolRevenue.total30d?.toFixed(2),
            },
          });
        }
      } else {
        const msg =
          llamaRes.status === "rejected"
            ? (llamaRes.reason instanceof Error ? llamaRes.reason.message : String(llamaRes.reason))
            : "No DefiLlama slug configured for this protocol.";
        this.upsertTask(job, llamaTask.taskKey, {
          taskType: llamaTask.taskType,
          label: llamaTask.label,
          status: job.protocol.defillamaSlug ? "FAILED" : "SKIPPED",
          message: msg,
        });
        this.recordGap(job, "Fees & Revenue Baseline (DefiLlama)", null, msg);
      }

      if (cgRes.status === "fulfilled" && cgRes.value) {
        job.coingecko = cgRes.value;
        this.upsertTask(job, cgTask.taskKey, {
          taskType: cgTask.taskType,
          label: cgTask.label,
          status: "SUCCEEDED",
          message: `Spot $${cgRes.value.priceUsd?.toFixed(2) ?? "n/a"}, Circulating ${cgRes.value.circulatingSupply?.toFixed(0) ?? "n/a"}`,
        });
        if (cgRes.value.circulatingSupply) {
          this.addEvidence(job, {
            metricKey: "token_circulating_supply",
            metricName: "Circulating Supply",
            observedValue: cgRes.value.circulatingSupply.toFixed(6),
            observedText: `reportedTotalSupply=${cgRes.value.reportedTotalSupply?.toFixed(2) ?? "n/a"}`,
            unit: "TOKENS",
            currency: null,
            dataSource: cgRes.value.sourceName,
            telegraphIntent: null,
            providerSlug: "coingecko",
            providerName: "CoinGecko",
            operatorHost: cgRes.value.operatorHost,
            externalRequestId: cgRes.value.coingeckoId,
            receiptRef: cgRes.value.endpointUrl,
            receiptId: null,
            requestedAt: cgRes.value.fetchedAt,
            observationPeriodStart: null,
            observationPeriodEnd: cgRes.value.lastUpdated ?? cgRes.value.fetchedAt,
            verificationStatus: "REPORTED",
            confidenceLevel: "MEDIUM",
            confidenceScore: "0.7000",
            independentCorroborationCount: 1,
            limitations: "Externally reported circulating supply (REPORTED); not directly audited from vesting contracts.",
            rawSnapshot: {
              priceUsd: cgRes.value.priceUsd?.toFixed(6),
              circulatingSupply: cgRes.value.circulatingSupply?.toFixed(6),
              reportedTotalSupply: cgRes.value.reportedTotalSupply?.toFixed(6),
              volume24hUsd: cgRes.value.volume24hUsd?.toFixed(2),
            },
          });
        }
      } else {
        const msg =
          cgRes.status === "rejected"
            ? (cgRes.reason instanceof Error ? cgRes.reason.message : String(cgRes.reason))
            : "No CoinGecko ID configured.";
        this.upsertTask(job, cgTask.taskKey, {
          taskType: cgTask.taskType,
          label: cgTask.label,
          status: job.protocol.coingeckoId ? "FAILED" : "SKIPPED",
          message: msg,
        });
        this.recordGap(job, "Market & Circulating Supply (CoinGecko)", null, msg);
      }

      // -----------------------------------------------------------------------
      // STAGE 2: PURCHASING INTELLIGENCE VIA TELEGRAPH (SEPOLIA ESCROW)
      // -----------------------------------------------------------------------
      await this.transition(
        job,
        "PURCHASING_INTELLIGENCE",
        "Checking spend guardrails and executing autonomous Telegraph Protocol intelligence purchases (Ethereum Sepolia escrow)...",
      );

      const chainName = RESEARCH_NETWORKS[job.protocol.networkSlug].telegraphChainName;
      const timeWindow = `${job.windowDays}d:${new Date().toISOString().slice(0, 10)}`;

      interface PlannedTelegraphCall {
        taskKey: string;
        section: string;
        intentId: string;
        params: Record<string, unknown>;
        query: string;
        minerCandidates?: Array<string | undefined>;
      }

      const hasCreds = this.telegraphClient.hasLiveCredentials();
      const effectiveDryRun = job.dryRun || !hasCreds;

      // When executing live paid calls, consult the Epoch leaderboard to avoid slow ZK-proving miners
      // (>30s) and prevent all 4 parallel asks from queuing on a single miner simultaneously.
      const [ocmBoard, washBoard] = !effectiveDryRun
        ? await Promise.all([
            this.providerManager
              .getRankedMinersForIntent(TELEGRAPH_INTENTS.ONCHAIN_METRIC_VERIFY, 10)
              .catch(() => ({ epoch: 0, miners: [] })),
            this.providerManager
              .getRankedMinersForIntent(TELEGRAPH_INTENTS.WASH_TRADING_DETECTION, 10)
              .catch(() => ({ epoch: 0, miners: [] })),
          ])
        : [
            { epoch: 0, miners: [] },
            { epoch: 0, miners: [] },
          ];

      const fastOcmMiners = ocmBoard.miners
        .filter((m) => m.activation_status === "active" && !/^zk-/i.test(m.miner_slug))
        .map((m) => m.miner_slug);
      const ocmCandidates: Array<string | undefined> =
        fastOcmMiners.length >= 2
          ? [fastOcmMiners[0], fastOcmMiners[1]]
          : fastOcmMiners.length === 1
            ? [fastOcmMiners[0], undefined]
            : [undefined];

      const activeWashMiners = washBoard.miners
        .filter((m) => m.activation_status === "active")
        .map((m) => m.miner_slug);
      // Prefer dedicated wash-trading miners (wash-dex-search, wash-dex-boost, wash-gecko-trend)
      // over generic oracles, with txlens / a1-preflight as fallback to avoid single-miner queuing.
      const dedicatedWash = activeWashMiners.filter((slug) => /^wash-/i.test(slug));
      const fallbackWash = activeWashMiners.filter(
        (slug) => !/^wash-/i.test(slug) && !/^chainsight-/i.test(slug),
      );
      const washPool = [...dedicatedWash, ...fallbackWash, ...activeWashMiners.filter((s) => /^chainsight-/i.test(s))];
      const washCandidates: Array<string | undefined> =
        washPool.length >= 2
          ? [washPool[0], washPool[1]]
          : washPool.length === 1
            ? [washPool[0], undefined]
            : [undefined];

      const plannedCalls: PlannedTelegraphCall[] = [
        {
          taskKey: "telegraph:supply",
          section: "Token Supply Verification (Telegraph)",
          intentId: TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY,
          params: { token: `${job.protocol.primaryToken.symbol} ${job.protocol.primaryToken.contractAddress} ${chainName}` },
          query: `Verify current total supply of ${job.protocol.primaryToken.symbol} (${job.protocol.primaryToken.contractAddress}) on ${chainName}.`,
          minerCandidates: [undefined],
        },
        {
          taskKey: "telegraph:wash",
          section: "Wash Activity Analysis",
          intentId: TELEGRAPH_INTENTS.WASH_TRADING_DETECTION,
          params: { subject: `${job.protocol.primaryToken.symbol} (${job.protocol.name}) on ${chainName}` },
          query: `Analyze wash trading indicators and organic volume quality for ${job.protocol.name} (${job.protocol.primaryToken.symbol}) on ${chainName}.`,
          minerCandidates: washCandidates,
        },
        ...(job.protocol.treasuryAddress && job.pinnedMainnetBlock
          ? [
              {
                taskKey: "telegraph:onchain_metric",
                section: "Pinned-Block Treasury Verification (Telegraph)",
                intentId: TELEGRAPH_INTENTS.ONCHAIN_METRIC_VERIFY,
                params: {
                  address: job.protocol.treasuryAddress,
                  block: Number(job.pinnedMainnetBlock),
                  chain: chainName,
                  metric: "balance",
                },
                query: `Verify native ETH balance of ${job.protocol.name} treasury ${job.protocol.treasuryAddress} at block ${job.pinnedMainnetBlock}.`,
                minerCandidates: ocmCandidates,
              },
            ]
          : []),
        {
          taskKey: "telegraph:holders",
          section: "Distinct Token Holder Count (Telegraph)",
          intentId: TELEGRAPH_INTENTS.TOKEN_HOLDER_COUNT,
          params: { token: job.protocol.primaryToken.contractAddress, chain: chainName },
          query: `Return distinct token holder count for ${job.protocol.primaryToken.symbol} (${job.protocol.primaryToken.contractAddress}) on ${chainName}.`,
          minerCandidates: [undefined],
        },
      ];

      const telegraphOutputs = new Map<
        string,
        { execution: TelegraphAskExecutionResult; operatorHost: string; providerName: string }
      >();

      let settlementNetworkIdForLedger: string = SEPOLIA_CAIP2;
      if (this.persistence) {
        try {
          const ctx = await this.persistence.ensureJobContext(job.protocol);
          settlementNetworkIdForLedger = ctx.settlementNetworkId;
          await this.persistence.saveJobSnapshot(job);
        } catch {
          // Proceed in-memory if DB is temporarily unreachable
        }
      }

      const isServerless = process.env.VERCEL === "1" || process.env.SERVERLESS_SYNC_JOBS === "true";

      await Promise.all(
        plannedCalls.map(async (call) => {
          const candidates =
            !effectiveDryRun && call.minerCandidates && call.minerCandidates.length > 0
              ? call.minerCandidates
              : [undefined];
          const perAttemptTimeoutMs =
            isServerless && candidates.length > 1 ? 19_000 : isServerless ? 38_000 : undefined;

          this.upsertTask(job, call.taskKey, {
            taskType: "TELEGRAPH_INTENT_ASK",
            label: `Telegraph: ${call.intentId}`,
            targetIntent: call.intentId,
            status: "RUNNING",
            message: effectiveDryRun
              ? `Probing live Sepolia 402 escrow challenge (${hasCreds ? "dryRun enabled" : "no Telegraph credentials configured in .env"})...`
              : `Purchasing ${call.intentId} via Ethereum Sepolia escrow${candidates[0] ? ` (miner: ${candidates[0]})` : ""}...`,
          });

          let lastFailureReason: string | null = null;
          let succeeded = false;

          for (let attemptIdx = 0; attemptIdx < candidates.length; attemptIdx++) {
            const minerSlug = candidates[attemptIdx];
            const attemptWindow = attemptIdx === 0 ? timeWindow : `${timeWindow}:fb:${minerSlug ?? "auto"}`;

            try {
              const outcome = await this.paymentController.purchaseIntelligence({
                jobId: job.id,
                settlementNetworkId: settlementNetworkIdForLedger,
                intentId: call.intentId,
                params: call.params,
                query: call.query,
                minerSlug,
                timeWindow: attemptWindow,
                timeoutMs: perAttemptTimeoutMs,
                dryRun: effectiveDryRun,
              });

              const ex = outcome.execution;
              if (!ex) return;

              const effectiveMiner = ex.minerSlug ?? minerSlug ?? null;
              const resolvedOp = effectiveMiner
                ? await this.providerManager.resolveMinerOperator(effectiveMiner).catch(() => null)
                : null;
              const operatorHost =
                resolvedOp?.operatorHost ??
                (effectiveMiner ? `miner:${effectiveMiner.toLowerCase()}` : "devnode.telegraphprotocol.com");
              const providerName = resolvedOp?.name ?? effectiveMiner ?? "Telegraph Node";

              const actItem: TelegraphActivityItem = {
                id: outcome.telegraphRequestId,
                jobId: job.id,
                protocolName: job.protocol.name,
                intentId: call.intentId,
                idempotencyKey: outcome.idempotencyKey,
                settlementNetwork: ex.settlementNetwork,
                settlementRail: ex.settlementRail,
                status: ex.outcome,
                httpStatus: ex.httpStatus,
                quotedUsd: new Decimal(ex.quotedUusdc.toString()).div(1_000_000).toFixed(6),
                billedUsd: ex.billedUsd.toFixed(6),
                providerSlug: effectiveMiner,
                operatorHost,
                receiptHash: ex.receiptHash,
                rawReceiptHeader: ex.rawReceiptHeader,
                parsedReceipt: ex.parsedReceipt,
                requestPayload: ex.requestPayload,
                rawResponseBody: ex.rawResponseBody,
                errorMessage: ex.errorMessage,
                timestamp: new Date().toISOString(),
              };
              job.telegraphActivity.push(actItem);
              this.globalTelegraphActivity.unshift(actItem);

              this.emit(job, {
                eventId: randomUUID(),
                jobId: job.id,
                timestamp: new Date().toISOString(),
                type: "telegraph.purchase",
                telegraphRequestId: outcome.telegraphRequestId,
                intentId: call.intentId,
                settlementNetwork: SEPOLIA_CAIP2,
                settlementRail: ex.settlementRail,
                status: ex.outcome,
                billedUsd: ex.billedUsd.toFixed(6),
                providerSlug: effectiveMiner,
                operatorHost,
                receiptRef: ex.receiptHash,
                errorMessage: ex.errorMessage,
              });

              if (ex.outcome === "SUCCEEDED" || ex.outcome === "PARTIAL") {
                job.telegraphCallsUsed += 1;
                job.totalSpentUsd = job.totalSpentUsd.plus(ex.billedUsd);
                telegraphOutputs.set(call.intentId, { execution: ex, operatorHost, providerName });
                this.upsertTask(job, call.taskKey, {
                  taskType: "TELEGRAPH_INTENT_ASK",
                  label: `Telegraph: ${call.intentId}`,
                  targetIntent: call.intentId,
                  status: ex.outcome === "PARTIAL" ? "PARTIAL" : "SUCCEEDED",
                  message: `Paid $${ex.billedUsd.toFixed(4)} via Sepolia escrow | Miner: ${effectiveMiner ?? "routed"} | Receipt: ${ex.receiptHash ?? "attached"}`,
                });
                succeeded = true;
                break;
              } else if (ex.outcome === "DRY_RUN") {
                const reason = hasCreds
                  ? `Dry-run mode enabled: live HTTP 402 Sepolia escrow challenge verified ($${actItem.quotedUsd} quoted), no funds spent.`
                  : `Live HTTP 402 Sepolia escrow challenge verified ($${actItem.quotedUsd} quoted), but TELEGRAPH_PRIVATE_KEY / TELEGRAPH_API_KEY is not configured in .env. Marked UNAVAILABLE (never fabricated).`;
                this.upsertTask(job, call.taskKey, {
                  taskType: "TELEGRAPH_INTENT_ASK",
                  label: `Telegraph: ${call.intentId}`,
                  targetIntent: call.intentId,
                  status: "SKIPPED",
                  message: reason,
                });
                this.recordGap(job, call.section, call.intentId, reason);
                succeeded = true;
                break;
              } else {
                lastFailureReason = `Telegraph ${call.intentId} ${ex.outcome} (HTTP ${ex.httpStatus}): ${ex.errorMessage ?? "unavailable"}`;
                if (attemptIdx + 1 < candidates.length) {
                  this.upsertTask(job, call.taskKey, {
                    taskType: "TELEGRAPH_INTENT_ASK",
                    label: `Telegraph: ${call.intentId}`,
                    targetIntent: call.intentId,
                    status: "RUNNING",
                    message: `Primary miner failed (${ex.errorMessage ?? `HTTP ${ex.httpStatus}`}); retrying with fallback miner ${candidates[attemptIdx + 1] ?? "auto"}...`,
                  });
                }
              }
            } catch (err) {
              if (err instanceof BudgetLimitExceededError || err instanceof TelegraphCredentialsError) {
                lastFailureReason =
                  err instanceof BudgetLimitExceededError
                    ? `Spend guardrail enforced (${err.decision}): ${err.message}`
                    : err.message;
                break;
              }
              const errMsg = err instanceof Error ? err.message : String(err);
              lastFailureReason = errMsg;
              if (attemptIdx + 1 < candidates.length) {
                this.upsertTask(job, call.taskKey, {
                  taskType: "TELEGRAPH_INTENT_ASK",
                  label: `Telegraph: ${call.intentId}`,
                  targetIntent: call.intentId,
                  status: "RUNNING",
                  message: `Primary miner timed out/errored; retrying with fallback miner ${candidates[attemptIdx + 1] ?? "auto"}...`,
                });
              }
            }
          }

          if (!succeeded && lastFailureReason) {
            this.upsertTask(job, call.taskKey, {
              taskType: "TELEGRAPH_INTENT_ASK",
              label: `Telegraph: ${call.intentId}`,
              targetIntent: call.intentId,
              status: "FAILED",
              message: lastFailureReason,
            });
            this.recordGap(job, call.section, call.intentId, lastFailureReason);
          }
        }),
      );

      // -----------------------------------------------------------------------
      // STAGE 3: NORMALIZING & EVIDENCE CORROBORATION
      // -----------------------------------------------------------------------
      await this.transition(
        job,
        "NORMALIZING",
        "Validating raw Telegraph responses, reconciling token supply, and verifying operator independence...",
      );

      let telegraphSupplyNorm: { totalSupply: Decimal; operatorHost: string; minerSlug: string | null } | null = null;
      const rawSupplyOut = telegraphOutputs.get(TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY);
      if (rawSupplyOut) {
        const norm = normalizeTelegraphResponse(
          TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY,
          rawSupplyOut.execution.rawResponseBody,
        );
        if (norm.schemaValid && norm.normalized) {
          const val = (norm.normalized as NormalizedTokenSupply).totalSupply;
          telegraphSupplyNorm = {
            totalSupply: val,
            operatorHost: rawSupplyOut.operatorHost,
            minerSlug: rawSupplyOut.execution.minerSlug,
          };
          this.addEvidence(job, {
            metricKey: "token_total_supply",
            metricName: "Token Total Supply (Telegraph Verification)",
            observedValue: val.toFixed(6),
            observedText: null,
            unit: "TOKENS",
            currency: null,
            dataSource: `Telegraph:${TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY}`,
            telegraphIntent: TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY,
            providerSlug: rawSupplyOut.execution.minerSlug,
            providerName: rawSupplyOut.providerName,
            operatorHost: rawSupplyOut.operatorHost,
            externalRequestId: rawSupplyOut.execution.externalRequestId,
            receiptRef: rawSupplyOut.execution.receiptHash,
            receiptId: null,
            requestedAt: new Date().toISOString(),
            observationPeriodStart: null,
            observationPeriodEnd: new Date().toISOString(),
            verificationStatus: "VERIFIED",
            confidenceLevel: "HIGH",
            confidenceScore: "0.9000",
            independentCorroborationCount: 1,
            limitations: null,
            rawSnapshot: rawSupplyOut.execution.rawResponseBody,
          });
        } else {
          this.recordGap(
            job,
            "Token Supply Normalization",
            TELEGRAPH_INTENTS.TOKEN_TOTAL_SUPPLY_VERIFY,
            norm.validationErrors.join("; "),
          );
        }
      }

      let telegraphWashNorm: {
        normalized: NormalizedWashTrading;
        operatorHost: string;
        minerSlug: string | null;
        receiptHash: string | null;
      } | null = null;
      const rawWashOut = telegraphOutputs.get(TELEGRAPH_INTENTS.WASH_TRADING_DETECTION);
      if (rawWashOut) {
        const norm = normalizeTelegraphResponse(
          TELEGRAPH_INTENTS.WASH_TRADING_DETECTION,
          rawWashOut.execution.rawResponseBody,
        );
        if (norm.schemaValid && norm.normalized) {
          const washData = norm.normalized as NormalizedWashTrading;
          telegraphWashNorm = {
            normalized: washData,
            operatorHost: rawWashOut.operatorHost,
            minerSlug: rawWashOut.execution.minerSlug,
            receiptHash: rawWashOut.execution.receiptHash,
          };
          this.addEvidence(job, {
            metricKey: "wash_activity_share_pct",
            metricName: "Potential Wash Activity Share",
            observedValue: washData.washVolumePct?.toFixed(6) ?? null,
            observedText: washData.verdict ?? "inconclusive",
            unit: "PERCENT",
            currency: null,
            dataSource: `Telegraph:${TELEGRAPH_INTENTS.WASH_TRADING_DETECTION}`,
            telegraphIntent: TELEGRAPH_INTENTS.WASH_TRADING_DETECTION,
            providerSlug: rawWashOut.execution.minerSlug,
            providerName: rawWashOut.providerName,
            operatorHost: rawWashOut.operatorHost,
            externalRequestId: rawWashOut.execution.externalRequestId,
            receiptRef: rawWashOut.execution.receiptHash,
            receiptId: null,
            requestedAt: new Date().toISOString(),
            observationPeriodStart: null,
            observationPeriodEnd: new Date().toISOString(),
            verificationStatus:
              washData.verdict === "wash_trading" || washData.verdict === "likely_wash_trading"
                ? "RISK_SIGNAL"
                : "VERIFIED",
            confidenceLevel: "MEDIUM",
            confidenceScore: "0.8000",
            independentCorroborationCount: 1,
            limitations: "Presented strictly as a risk indicator, not a determination of fraud.",
            rawSnapshot: rawWashOut.execution.rawResponseBody,
          });
        } else {
          this.recordGap(
            job,
            "Wash Activity Normalization",
            TELEGRAPH_INTENTS.WASH_TRADING_DETECTION,
            norm.validationErrors.join("; "),
          );
        }
      }

      const rawMetricOut = telegraphOutputs.get(TELEGRAPH_INTENTS.ONCHAIN_METRIC_VERIFY);
      if (rawMetricOut) {
        const norm = normalizeTelegraphResponse(
          TELEGRAPH_INTENTS.ONCHAIN_METRIC_VERIFY,
          rawMetricOut.execution.rawResponseBody,
        );
        if (norm.schemaValid && norm.normalized) {
          const om = norm.normalized as NormalizedOnchainMetric;
          this.addEvidence(job, {
            metricKey: "treasury_native_balance",
            metricName: "Pinned-Block Treasury Balance (Telegraph)",
            observedValue: om.balanceGwei?.toFixed(6) ?? null,
            observedText: `block=${om.block ?? job.pinnedMainnetBlock}, tx_count=${om.txCount ?? "n/a"}`,
            unit: "GWEI",
            currency: "ETH",
            dataSource: `Telegraph:${TELEGRAPH_INTENTS.ONCHAIN_METRIC_VERIFY}`,
            telegraphIntent: TELEGRAPH_INTENTS.ONCHAIN_METRIC_VERIFY,
            providerSlug: rawMetricOut.execution.minerSlug,
            providerName: rawMetricOut.providerName,
            operatorHost: rawMetricOut.operatorHost,
            externalRequestId: rawMetricOut.execution.externalRequestId,
            receiptRef: rawMetricOut.execution.receiptHash,
            receiptId: null,
            requestedAt: new Date().toISOString(),
            observationPeriodStart: null,
            observationPeriodEnd: new Date().toISOString(),
            verificationStatus: "VERIFIED",
            confidenceLevel: "HIGH",
            confidenceScore: "0.9500",
            independentCorroborationCount: 1,
            limitations: null,
            rawSnapshot: rawMetricOut.execution.rawResponseBody,
          });
        }
      }

      let telegraphHolders: { count: Decimal; minerSlug: string | null; observedAt: string } | null = null;
      const rawHoldersOut = telegraphOutputs.get(TELEGRAPH_INTENTS.TOKEN_HOLDER_COUNT);
      if (rawHoldersOut) {
        const norm = normalizeTelegraphResponse(
          TELEGRAPH_INTENTS.TOKEN_HOLDER_COUNT,
          rawHoldersOut.execution.rawResponseBody,
        );
        if (norm.schemaValid && norm.normalized) {
          const hc = norm.normalized as NormalizedHolderCount;
          telegraphHolders = {
            count: hc.holdersCount,
            minerSlug: rawHoldersOut.execution.minerSlug,
            observedAt: new Date().toISOString(),
          };
          this.addEvidence(job, {
            metricKey: "token_holder_count",
            metricName: "Distinct Token Holders (Telegraph)",
            observedValue: hc.holdersCount.toFixed(0),
            observedText: hc.tokenSymbol,
            unit: "ADDRESSES",
            currency: null,
            dataSource: `Telegraph:${TELEGRAPH_INTENTS.TOKEN_HOLDER_COUNT}`,
            telegraphIntent: TELEGRAPH_INTENTS.TOKEN_HOLDER_COUNT,
            providerSlug: rawHoldersOut.execution.minerSlug,
            providerName: rawHoldersOut.providerName,
            operatorHost: rawHoldersOut.operatorHost,
            externalRequestId: rawHoldersOut.execution.externalRequestId,
            receiptRef: rawHoldersOut.execution.receiptHash,
            receiptId: null,
            requestedAt: new Date().toISOString(),
            observationPeriodStart: null,
            observationPeriodEnd: new Date().toISOString(),
            verificationStatus: "VERIFIED",
            confidenceLevel: "HIGH",
            confidenceScore: "0.8800",
            independentCorroborationCount: 1,
            limitations: "Token holders are distinct from active fee-paying addresses.",
            rawSnapshot: rawHoldersOut.execution.rawResponseBody,
          });
        }
      }

      // Recompute operator-independent corroboration counts across grouped metrics
      const metricGroups = new Map<string, EvidenceRecordItem[]>();
      for (const ev of job.evidence) {
        if (!ev.metricKey) continue;
        const list = metricGroups.get(ev.metricKey) ?? [];
        list.push(ev);
        metricGroups.set(ev.metricKey, list);
      }
      for (const [, group] of metricGroups) {
        const corr = evaluateIndependentCorroboration(group);
        for (const item of group) {
          item.independentCorroborationCount = corr.independentOperatorCount;
        }
      }

      // -----------------------------------------------------------------------
      // STAGE 4: DETERMINISTIC FINANCIAL CALCULATION (decimal.js)
      // -----------------------------------------------------------------------
      await this.transition(
        job,
        "CALCULATING",
        "Computing deterministic decimal.js Token Income Statement, supply reconciliation, and institutional report...",
      );

      job.supplyReconciliation = reconcileTokenSupply({
        onchain: job.onchainToken,
        telegraph: telegraphSupplyNorm,
        coingecko: job.coingecko,
      });

      job.washActivity = analyzeWashActivity({
        subject: `${job.protocol.name} (${job.protocol.primaryToken.symbol})`,
        telegraphWash: telegraphWashNorm,
        supportingBaseline: {
          volume24hUsd: job.coingecko?.volume24hUsd ?? null,
          marketCapUsd: job.coingecko?.marketCapUsd ?? null,
          grossFees24hUsd: job.defillama?.grossFees?.total24h ?? null,
          volumeSourceHost: job.coingecko?.operatorHost,
          feesSourceHost: job.defillama?.operatorHost,
        },
      });

      job.incomeStatement = computeTokenIncomeStatement({
        protocolName: job.protocol.name,
        tokenSymbol: job.protocol.primaryToken.symbol,
        selectedWindowDays: job.windowDays,
        defillama: job.defillama,
        supply: job.supplyReconciliation,
        washActivity: job.washActivity,
        payingAddresses: null,
        telegraphTokenHolderCount: telegraphHolders,
        spotPriceUsd: job.coingecko?.priceUsd
          ? {
              value: job.coingecko.priceUsd,
              source: "CoinGecko Markets API",
              verificationStatus: "REPORTED",
            }
          : null,
        marketValuation: job.coingecko
          ? {
              marketCapUsd: job.coingecko.marketCapUsd,
              fdvUsd: job.coingecko.fdvUsd,
              priceUsd: job.coingecko.priceUsd,
              sourceName: job.coingecko.sourceName,
            }
          : null,
      });

      const finalStatus: JobStatus = job.gaps.length > 0 ? "COMPLETED_WITH_GAPS" : "COMPLETED";

      job.report = buildResearchReport({
        jobId: job.id,
        jobStatus: finalStatus,
        protocol: job.protocol,
        pinnedMainnetBlock: job.pinnedMainnetBlock,
        incomeStatement: job.incomeStatement,
        supply: job.supplyReconciliation,
        washActivity: job.washActivity,
        evidenceRefs: job.evidence.map((e) => ({
          id: e.id,
          metricName: e.metricName,
          dataSource: e.dataSource,
          verificationStatus: e.verificationStatus,
          receiptRef: e.receiptRef,
          operatorHost: e.operatorHost,
          requestedAt: e.requestedAt,
        })),
        gaps: job.gaps,
      });

      await this.transition(
        job,
        finalStatus,
        finalStatus === "COMPLETED"
          ? `Research complete for ${job.protocol.name}: all planned verifications succeeded.`
          : `Research completed with ${job.gaps.length} disclosed gap(s) for ${job.protocol.name}. Verified metrics are ready.`,
      );
      await this.persistJobSafe(job);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      job.errorMessage = msg;
      try {
        await this.transition(job, "FAILED", `Job failed: ${msg}`);
      } catch {
        job.status = "FAILED";
        job.completedAt = new Date().toISOString();
      }
      await this.persistJobSafe(job);
    }
  }
}
