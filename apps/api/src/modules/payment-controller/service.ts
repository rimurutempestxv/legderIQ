import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import type { PrismaClient, Prisma } from "@crypto-intel/db";
import type { AuditLogger } from "../audit-logging/service.js";
import {
  SEPOLIA_CAIP2,
  TelegraphClient,
  uusdcToDecimalUsd,
  type TelegraphAskExecutionResult,
} from "../telegraph-client/client.js";
import { computeTelegraphIdempotencyKey } from "./idempotency.js";

// =============================================================================
// Payment & Spending Controller (Module #4)
// =============================================================================
// Deterministic backend payment guardrail layer:
//  - Enforces MAX_JOB_BUDGET_USD, MAX_DAILY_BUDGET_USD, MAX_TELEGRAPH_CALLS_PER_JOB
//  - Prevents double-spending via SHA-256 idempotency key + atomic DB transaction
//  - Releases unused holds when asks fail or bill below max_budget_usdc
//  - Never allows an LLM to execute arbitrary payments

export interface SpendGuardrailConfig {
  maxJobBudgetUsd: Decimal;
  maxDailyBudgetUsd: Decimal;
  maxTelegraphCallsPerJob: number;
  defaultReserveUusdc: bigint;
  dryRunDefault: boolean;
}

export type SpendDecision =
  | "APPROVED"
  | "REPLAYED_IDEMPOTENT"
  | "DENIED_JOB_CAP"
  | "DENIED_DAILY_CAP"
  | "DENIED_CALL_CAP"
  | "DRY_RUN";

export class BudgetLimitExceededError extends Error {
  constructor(
    readonly decision: "DENIED_JOB_CAP" | "DENIED_DAILY_CAP" | "DENIED_CALL_CAP",
    message: string,
  ) {
    super(message);
    this.name = "BudgetLimitExceededError";
  }
}

export interface PaidIntentRequest {
  jobId: string;
  taskId?: string;
  settlementNetworkId: string;
  intentId: string;
  params: Record<string, unknown>;
  query?: string;
  minerSlug?: string;
  timeWindow: string;
  maxBudgetUusdc?: bigint;
  timeoutMs?: number;
  dryRun?: boolean;
}

export interface StoredReservation {
  telegraphRequestId: string;
  paymentRecordId: string;
  idempotencyKey: string;
  replayed: boolean;
  existingStatus?: string;
  existingRawResponse?: unknown;
  existingReceiptHash?: string | null;
  existingBilledUsd?: Decimal;
  jobSpentSnapshotUsd: Decimal;
  dailySpentSnapshotUsd: Decimal;
}

export interface SettlementUpdate {
  telegraphRequestId: string;
  paymentRecordId: string;
  jobId: string;
  result: TelegraphAskExecutionResult;
  operatorHost?: string | null;
  providerId?: string | null;
}

export interface PaymentLedgerStore {
  reserveAtomic(args: {
    jobId: string;
    taskId?: string;
    settlementNetworkId: string;
    idempotencyKey: string;
    intentId: string;
    requestMode: "AUTO_ROUTED" | "SINGLE_MINER" | "ANJOMAN_KEY";
    settlementRail: "SEPOLIA_ESCROW" | "ANJOMAN_ESCROW";
    endpointUrl: string;
    requestedMinerSlug?: string;
    requestPayload: Record<string, unknown>;
    reserveUusdc: bigint;
    payerAddress: string;
    payeeContract: string;
    guardrails: SpendGuardrailConfig;
    dryRun: boolean;
  }): Promise<StoredReservation>;

  settleAtomic(update: SettlementUpdate): Promise<{ receiptId: string | null }>;
}

/**
 * Production PostgreSQL Transactional Ledger Store using Prisma $transaction.
 */
export class PrismaPaymentLedgerStore implements PaymentLedgerStore {
  constructor(private readonly db: PrismaClient) {}

  async reserveAtomic(args: Parameters<PaymentLedgerStore["reserveAtomic"]>[0]): Promise<StoredReservation> {
    const reserveUsd = uusdcToDecimalUsd(args.reserveUusdc);
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    return this.db.$transaction(async (tx) => {
      // 1. Check idempotency key FIRST inside the transaction
      const existing = await tx.telegraphRequest.findUnique({
        where: { idempotencyKey: args.idempotencyKey },
        include: {
          response: true,
          paymentRecord: true,
          receipts: { take: 1, orderBy: { issuedAt: "desc" } },
        },
      });

      const job = await tx.researchJob.findUniqueOrThrow({ where: { id: args.jobId } });
      const jobSpentNow = new Decimal(job.totalReservedUsd.toString());

      const dailyAgg = await tx.paymentRecord.aggregate({
        where: {
          createdAt: { gte: twentyFourHoursAgo },
          status: { in: ["RESERVED", "SETTLED"] },
        },
        _sum: { reservedAmountUsd: true, billedAmountUsd: true },
      });
      const dailySpentNow = new Decimal(dailyAgg._sum.reservedAmountUsd?.toString() ?? "0");

      if (existing && existing.paymentRecord && ["RESERVED", "SENT", "SUCCEEDED", "PARTIAL"].includes(existing.status)) {
        return {
          telegraphRequestId: existing.id,
          paymentRecordId: existing.paymentRecord.id,
          idempotencyKey: args.idempotencyKey,
          replayed: true,
          existingStatus: existing.status,
          existingRawResponse: existing.response?.rawPayloadJson,
          existingReceiptHash: existing.receipts[0]?.receiptHash ?? null,
          existingBilledUsd: new Decimal(existing.paymentRecord.billedAmountUsd.toString()),
          jobSpentSnapshotUsd: jobSpentNow,
          dailySpentSnapshotUsd: dailySpentNow,
        };
      }

      // 2. Enforce hard guardrails unless dryRun
      if (!args.dryRun) {
        const effectiveJobCap = Decimal.min(
          new Decimal(job.budgetCapUsd.toString()),
          args.guardrails.maxJobBudgetUsd,
        );
        const effectiveMaxCalls = Math.min(job.maxTelegraphCalls, args.guardrails.maxTelegraphCallsPerJob);

        if (job.telegraphCallsUsed >= effectiveMaxCalls) {
          throw new BudgetLimitExceededError(
            "DENIED_CALL_CAP",
            `Job ${args.jobId} reached MAX_TELEGRAPH_CALLS_PER_JOB (${effectiveMaxCalls}).`,
          );
        }
        if (jobSpentNow.plus(reserveUsd).gt(effectiveJobCap)) {
          throw new BudgetLimitExceededError(
            "DENIED_JOB_CAP",
            `Reservation $${reserveUsd.toFixed(4)} would exceed MAX_JOB_BUDGET_USD ($${effectiveJobCap.toFixed(4)}; currently reserved $${jobSpentNow.toFixed(4)}).`,
          );
        }
        if (dailySpentNow.plus(reserveUsd).gt(args.guardrails.maxDailyBudgetUsd)) {
          throw new BudgetLimitExceededError(
            "DENIED_DAILY_CAP",
            `Reservation $${reserveUsd.toFixed(4)} would exceed rolling 24h MAX_DAILY_BUDGET_USD ($${args.guardrails.maxDailyBudgetUsd.toFixed(4)}; used $${dailySpentNow.toFixed(4)}).`,
          );
        }
      }

      // 3. Persist TelegraphRequest + PaymentRecord + Job counters atomically
      const req = await tx.telegraphRequest.create({
        data: {
          jobId: args.jobId,
          taskId: args.taskId ?? null,
          idempotencyKey: args.idempotencyKey,
          intentId: args.intentId,
          requestMode: args.requestMode,
          settlementRail: args.settlementRail,
          settlementNetwork: SEPOLIA_CAIP2,
          endpointUrl: args.endpointUrl,
          requestedMinerSlug: args.requestedMinerSlug ?? null,
          requestPayloadJson: args.requestPayload as Prisma.InputJsonValue,
          maxBudgetUusdc: args.reserveUusdc,
          status: args.dryRun ? "DRY_RUN" : "RESERVED",
        },
      });

      const pay = await tx.paymentRecord.create({
        data: {
          jobId: args.jobId,
          telegraphRequestId: req.id,
          idempotencyKey: args.idempotencyKey,
          networkId: args.settlementNetworkId,
          settlementRail: args.settlementRail,
          payerAddress: args.payerAddress,
          payeeContract: args.payeeContract,
          reservedUusdc: args.dryRun ? 0n : args.reserveUusdc,
          billedUusdc: 0n,
          reservedAmountUsd: args.dryRun ? "0" : reserveUsd.toFixed(6),
          billedAmountUsd: "0",
          status: args.dryRun ? "DRY_RUN" : "RESERVED",
        },
      });

      if (!args.dryRun) {
        await tx.researchJob.update({
          where: { id: args.jobId },
          data: {
            totalReservedUsd: jobSpentNow.plus(reserveUsd).toFixed(6),
            telegraphCallsUsed: { increment: 1 },
          },
        });
      }

      return {
        telegraphRequestId: req.id,
        paymentRecordId: pay.id,
        idempotencyKey: args.idempotencyKey,
        replayed: false,
        jobSpentSnapshotUsd: jobSpentNow,
        dailySpentSnapshotUsd: dailySpentNow,
      };
    });
  }

  async settleAtomic(update: SettlementUpdate): Promise<{ receiptId: string | null }> {
    const { result } = update;
    const isCharged = result.outcome === "SUCCEEDED" || result.outcome === "PARTIAL";

    return this.db.$transaction(async (tx) => {
      const payBefore = await tx.paymentRecord.findUniqueOrThrow({ where: { id: update.paymentRecordId } });
      const jobBefore = await tx.researchJob.findUniqueOrThrow({ where: { id: update.jobId } });

      const reservedUsd = new Decimal(payBefore.reservedAmountUsd.toString());
      const billedUsd = isCharged ? result.billedUsd : new Decimal(0);

      await tx.telegraphRequest.update({
        where: { id: update.telegraphRequestId },
        data: {
          status: result.outcome,
          httpStatus: result.httpStatus,
          externalRequestId: result.externalRequestId,
          errorMessage: result.errorMessage,
          completedAt: new Date(),
        },
      });

      await tx.telegraphResponse.upsert({
        where: { telegraphRequestId: update.telegraphRequestId },
        update: {
          rawPayloadJson: (result.rawResponseBody ?? {}) as Prisma.InputJsonValue,
          fulfillmentStatus: result.fulfillmentStatus,
          operatorHost: update.operatorHost ?? null,
          providerId: update.providerId ?? null,
          receivedAt: new Date(),
        },
        create: {
          telegraphRequestId: update.telegraphRequestId,
          rawPayloadJson: (result.rawResponseBody ?? {}) as Prisma.InputJsonValue,
          fulfillmentStatus: result.fulfillmentStatus,
          operatorHost: update.operatorHost ?? null,
          providerId: update.providerId ?? null,
        },
      });

      const nextPayStatus =
        result.outcome === "DRY_RUN"
          ? "DRY_RUN"
          : isCharged
            ? "SETTLED"
            : result.outcome === "REFUSED"
              ? "REFUSED"
              : "RELEASED";

      await tx.paymentRecord.update({
        where: { id: update.paymentRecordId },
        data: {
          billedUusdc: isCharged ? result.billedUusdc : 0n,
          billedAmountUsd: billedUsd.toFixed(6),
          // Adjust reserved down to billed on settlement (or 0 on release) so unused escrow hold is freed
          reservedUusdc: isCharged ? result.billedUusdc : 0n,
          reservedAmountUsd: billedUsd.toFixed(6),
          status: nextPayStatus,
          authorizationNonce: result.authorization?.nonce ?? null,
          validAfter: result.authorization ? BigInt(result.authorization.validAfter) : null,
          validBefore: result.authorization ? BigInt(result.authorization.validBefore) : null,
          refusalReason: result.errorMessage,
        },
      });

      // Adjust job totals deterministically using Decimal
      const deltaReserved = billedUsd.minus(reservedUsd);
      const nextJobReserved = Decimal.max(
        new Decimal(0),
        new Decimal(jobBefore.totalReservedUsd.toString()).plus(deltaReserved),
      );
      const nextJobSpent = new Decimal(jobBefore.totalSpentUsd.toString()).plus(billedUsd);

      await tx.researchJob.update({
        where: { id: update.jobId },
        data: {
          totalReservedUsd: nextJobReserved.toFixed(6),
          totalSpentUsd: nextJobSpent.toFixed(6),
        },
      });

      let receiptId: string | null = null;
      if (isCharged && (result.parsedReceipt || result.rawReceiptHeader || result.receiptHash)) {
        const createdReceipt = await tx.receipt.create({
          data: {
            telegraphRequestId: update.telegraphRequestId,
            paymentRecordId: update.paymentRecordId,
            providerId: update.providerId ?? null,
            receiptHash: result.receiptHash,
            rawReceiptHeader: result.rawReceiptHeader,
            parsedReceiptJson: (result.parsedReceipt ?? {}) as Prisma.InputJsonValue,
            ledgerEpoch: result.ledgerEpoch,
            settlementNetwork: result.settlementNetwork,
            amountUusdc: result.billedUusdc,
            amountUsd: billedUsd.toFixed(6),
          },
        });
        receiptId = createdReceipt.id;
      }

      return { receiptId };
    });
  }
}

/**
 * Deterministic In-Memory Ledger Store for isolated unit tests & standalone CLI proofs.
 */
export class InMemoryPaymentLedgerStore implements PaymentLedgerStore {
  readonly requests = new Map<
    string,
    {
      id: string;
      jobId: string;
      idempotencyKey: string;
      status: string;
      rawResponse?: unknown;
      receiptHash?: string | null;
      reservedUsd: Decimal;
      billedUsd: Decimal;
      paymentId: string;
      createdAt: number;
    }
  >();

  async reserveAtomic(args: Parameters<PaymentLedgerStore["reserveAtomic"]>[0]): Promise<StoredReservation> {
    const reserveUsd = uusdcToDecimalUsd(args.reserveUusdc);
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;

    let jobReserved = new Decimal(0);
    let jobCalls = 0;
    let dailyReserved = new Decimal(0);

    for (const r of this.requests.values()) {
      if (r.jobId === args.jobId && r.status !== "DRY_RUN") {
        if (["RESERVED", "SENT", "SUCCEEDED", "PARTIAL"].includes(r.status)) {
          jobReserved = jobReserved.plus(r.reservedUsd);
        }
        jobCalls++;
      }
      if (r.createdAt >= cutoff && ["RESERVED", "SENT", "SUCCEEDED", "PARTIAL"].includes(r.status)) {
        dailyReserved = dailyReserved.plus(r.reservedUsd);
      }
    }

    const existing = this.requests.get(args.idempotencyKey);
    if (existing && ["RESERVED", "SENT", "SUCCEEDED", "PARTIAL"].includes(existing.status)) {
      return {
        telegraphRequestId: existing.id,
        paymentRecordId: existing.paymentId,
        idempotencyKey: args.idempotencyKey,
        replayed: true,
        existingStatus: existing.status,
        existingRawResponse: existing.rawResponse,
        existingReceiptHash: existing.receiptHash ?? null,
        existingBilledUsd: existing.billedUsd,
        jobSpentSnapshotUsd: jobReserved,
        dailySpentSnapshotUsd: dailyReserved,
      };
    }

    if (!args.dryRun) {
      if (jobCalls >= args.guardrails.maxTelegraphCallsPerJob) {
        throw new BudgetLimitExceededError(
          "DENIED_CALL_CAP",
          `Job ${args.jobId} reached MAX_TELEGRAPH_CALLS_PER_JOB (${args.guardrails.maxTelegraphCallsPerJob}).`,
        );
      }
      if (jobReserved.plus(reserveUsd).gt(args.guardrails.maxJobBudgetUsd)) {
        throw new BudgetLimitExceededError(
          "DENIED_JOB_CAP",
          `Reservation $${reserveUsd.toFixed(4)} exceeds MAX_JOB_BUDGET_USD ($${args.guardrails.maxJobBudgetUsd.toFixed(4)}).`,
        );
      }
      if (dailyReserved.plus(reserveUsd).gt(args.guardrails.maxDailyBudgetUsd)) {
        throw new BudgetLimitExceededError(
          "DENIED_DAILY_CAP",
          `Reservation $${reserveUsd.toFixed(4)} exceeds rolling 24h MAX_DAILY_BUDGET_USD ($${args.guardrails.maxDailyBudgetUsd.toFixed(4)}).`,
        );
      }
    }

    const id = randomUUID();
    const paymentId = randomUUID();
    this.requests.set(args.idempotencyKey, {
      id,
      paymentId,
      jobId: args.jobId,
      idempotencyKey: args.idempotencyKey,
      status: args.dryRun ? "DRY_RUN" : "RESERVED",
      reservedUsd: args.dryRun ? new Decimal(0) : reserveUsd,
      billedUsd: new Decimal(0),
      createdAt: Date.now(),
    });

    return {
      telegraphRequestId: id,
      paymentRecordId: paymentId,
      idempotencyKey: args.idempotencyKey,
      replayed: false,
      jobSpentSnapshotUsd: jobReserved,
      dailySpentSnapshotUsd: dailyReserved,
    };
  }

  async settleAtomic(update: SettlementUpdate): Promise<{ receiptId: string | null }> {
    const isCharged = update.result.outcome === "SUCCEEDED" || update.result.outcome === "PARTIAL";
    for (const r of this.requests.values()) {
      if (r.id === update.telegraphRequestId) {
        r.status = update.result.outcome;
        r.rawResponse = update.result.rawResponseBody;
        r.receiptHash = update.result.receiptHash;
        r.billedUsd = isCharged ? update.result.billedUsd : new Decimal(0);
        r.reservedUsd = isCharged ? update.result.billedUsd : new Decimal(0);
        return { receiptId: isCharged ? randomUUID() : null };
      }
    }
    return { receiptId: null };
  }
}

export interface PaidPurchaseOutcome {
  replayed: boolean;
  idempotencyKey: string;
  telegraphRequestId: string;
  paymentRecordId: string;
  receiptId: string | null;
  execution: TelegraphAskExecutionResult | null;
  cachedRawResponse?: unknown;
  cachedReceiptHash?: string | null;
  cachedBilledUsd?: Decimal;
}

export interface PaymentControllerCallbacks {
  onSpendChecked?: (info: {
    jobId: string;
    intentId: string;
    estimatedUsd: Decimal;
    jobSpentUsd: Decimal;
    dailySpentUsd: Decimal;
    decision: SpendDecision;
    reason: string | null;
  }) => void | Promise<void>;
}

/**
 * Orchestrates idempotent, budget-bounded Telegraph intelligence purchases.
 */
export class PaymentController {
  constructor(
    private readonly telegraphClient: TelegraphClient,
    private readonly store: PaymentLedgerStore,
    private readonly audit: AuditLogger,
    private readonly guardrails: SpendGuardrailConfig,
    private readonly callbacks: PaymentControllerCallbacks = {},
  ) {}

  async purchaseIntelligence(req: PaidIntentRequest): Promise<PaidPurchaseOutcome> {
    const dryRun = req.dryRun ?? this.guardrails.dryRunDefault;
    const reserveUusdc = req.maxBudgetUusdc ?? this.guardrails.defaultReserveUusdc;
    const estimatedUsd = uusdcToDecimalUsd(reserveUusdc);
    const idempotencyKey = computeTelegraphIdempotencyKey({
      jobId: req.jobId,
      intentId: req.intentId,
      normalizedInput: req.params,
      timeWindow: req.timeWindow,
    });

    const isAnjoman = !this.telegraphClient.walletAddress && this.telegraphClient.hasLiveCredentials();
    const settlementRail = isAnjoman ? "ANJOMAN_ESCROW" : "SEPOLIA_ESCROW";
    const requestMode = isAnjoman ? "ANJOMAN_KEY" : req.minerSlug ? "SINGLE_MINER" : "AUTO_ROUTED";
    const endpointUrl = isAnjoman
      ? `${this.telegraphClient.apiBaseUrl}/engine/ask${req.minerSlug ? `/${req.minerSlug}` : ""}`
      : `${this.telegraphClient.nodeBaseUrl}/engine/v1/ask${req.minerSlug ? `/${req.minerSlug}` : ""}`;

    let reservation: StoredReservation;
    try {
      reservation = await this.store.reserveAtomic({
        jobId: req.jobId,
        taskId: req.taskId,
        settlementNetworkId: req.settlementNetworkId,
        idempotencyKey,
        intentId: req.intentId,
        requestMode,
        settlementRail,
        endpointUrl,
        requestedMinerSlug: req.minerSlug,
        requestPayload: {
          intent: req.intentId,
          params: req.params,
          ...(req.query ? { query: req.query } : {}),
        },
        reserveUusdc,
        payerAddress: this.telegraphClient.walletAddress ?? "anjoman-api-key",
        payeeContract: "0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b",
        guardrails: this.guardrails,
        dryRun,
      });
    } catch (err) {
      if (err instanceof BudgetLimitExceededError) {
        await this.audit.log({
          jobId: req.jobId,
          actorType: "PAYMENT_CONTROLLER",
          action: "PAYMENT_BUDGET_DENIED",
          entityType: "TelegraphRequest",
          severity: "WARN",
          metadata: {
            intentId: req.intentId,
            idempotencyKey,
            decision: err.decision,
            reason: err.message,
            estimatedUsd: estimatedUsd.toFixed(6),
          },
        });
        await this.callbacks.onSpendChecked?.({
          jobId: req.jobId,
          intentId: req.intentId,
          estimatedUsd,
          jobSpentUsd: new Decimal(0),
          dailySpentUsd: new Decimal(0),
          decision: err.decision,
          reason: err.message,
        });
      }
      throw err;
    }

    if (reservation.replayed) {
      await this.audit.log({
        jobId: req.jobId,
        actorType: "PAYMENT_CONTROLLER",
        action: "PAYMENT_IDEMPOTENT_REPLAY",
        entityType: "TelegraphRequest",
        entityId: reservation.telegraphRequestId,
        metadata: { intentId: req.intentId, idempotencyKey },
      });
      return {
        replayed: true,
        idempotencyKey,
        telegraphRequestId: reservation.telegraphRequestId,
        paymentRecordId: reservation.paymentRecordId,
        receiptId: null,
        execution: null,
        cachedRawResponse: reservation.existingRawResponse,
        cachedReceiptHash: reservation.existingReceiptHash,
        cachedBilledUsd: reservation.existingBilledUsd,
      };
    }

    await this.callbacks.onSpendChecked?.({
      jobId: req.jobId,
      intentId: req.intentId,
      estimatedUsd,
      jobSpentUsd: reservation.jobSpentSnapshotUsd,
      dailySpentUsd: reservation.dailySpentSnapshotUsd,
      decision: dryRun ? "DRY_RUN" : "APPROVED",
      reason: null,
    });

    await this.audit.log({
      jobId: req.jobId,
      actorType: "PAYMENT_CONTROLLER",
      action: dryRun ? "PAYMENT_DRY_RUN_START" : "PAYMENT_RESERVED",
      entityType: "PaymentRecord",
      entityId: reservation.paymentRecordId,
      metadata: {
        intentId: req.intentId,
        idempotencyKey,
        reserveUusdc: reserveUusdc.toString(),
        settlementNetwork: SEPOLIA_CAIP2,
      },
    });

    // Execute outbound Telegraph call; if transport throws, release reservation immediately
    let execution: TelegraphAskExecutionResult;
    try {
      execution = await this.telegraphClient.executeAsk({
        intentId: req.intentId,
        params: req.params,
        query: req.query,
        minerSlug: req.minerSlug,
        maxBudgetUusdc: Number(reserveUusdc),
        timeoutMs: req.timeoutMs,
        dryRun,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const failedResult: TelegraphAskExecutionResult = {
        outcome: "FAILED",
        httpStatus: 0,
        endpointUrl,
        settlementRail,
        settlementNetwork: SEPOLIA_CAIP2,
        requestPayload: { intent: req.intentId, params: req.params },
        rawResponseBody: { error: msg },
        rawReceiptHeader: null,
        parsedReceipt: null,
        receiptHash: null,
        quotedUusdc: reserveUusdc,
        billedUusdc: 0n,
        billedUsd: new Decimal(0),
        payerAddress: this.telegraphClient.walletAddress ?? "anjoman-api-key",
        payeeContract: "0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b",
        minerSlug: req.minerSlug ?? null,
        externalRequestId: null,
        fulfillmentStatus: "failed",
        ledgerEpoch: null,
        errorMessage: msg,
      };
      await this.store.settleAtomic({
        telegraphRequestId: reservation.telegraphRequestId,
        paymentRecordId: reservation.paymentRecordId,
        jobId: req.jobId,
        result: failedResult,
      });
      await this.audit.log({
        jobId: req.jobId,
        actorType: "PAYMENT_CONTROLLER",
        action: "PAYMENT_RELEASED_ON_ERROR",
        entityType: "PaymentRecord",
        entityId: reservation.paymentRecordId,
        severity: "ERROR",
        metadata: { intentId: req.intentId, error: msg },
      });
      throw err;
    }

    const { receiptId } = await this.store.settleAtomic({
      telegraphRequestId: reservation.telegraphRequestId,
      paymentRecordId: reservation.paymentRecordId,
      jobId: req.jobId,
      result: execution,
    });

    await this.audit.log({
      jobId: req.jobId,
      actorType: "PAYMENT_CONTROLLER",
      action:
        execution.outcome === "SUCCEEDED" || execution.outcome === "PARTIAL"
          ? "PAYMENT_SETTLED"
          : execution.outcome === "DRY_RUN"
            ? "PAYMENT_DRY_RUN_COMPLETE"
            : "PAYMENT_RELEASED",
      entityType: "PaymentRecord",
      entityId: reservation.paymentRecordId,
      severity: execution.outcome === "FAILED" || execution.outcome === "REFUSED" ? "WARN" : "INFO",
      metadata: {
        intentId: req.intentId,
        outcome: execution.outcome,
        httpStatus: execution.httpStatus,
        billedUusdc: execution.billedUusdc.toString(),
        billedUsd: execution.billedUsd.toFixed(6),
        receiptHash: execution.receiptHash,
        receiptId,
        minerSlug: execution.minerSlug,
        errorMessage: execution.errorMessage,
      },
    });

    return {
      replayed: false,
      idempotencyKey,
      telegraphRequestId: reservation.telegraphRequestId,
      paymentRecordId: reservation.paymentRecordId,
      receiptId,
      execution,
    };
  }
}
