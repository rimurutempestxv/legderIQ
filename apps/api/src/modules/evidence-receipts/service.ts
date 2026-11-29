import type { PrismaClient, Prisma, VerificationStatus, ConfidenceLevel } from "@crypto-intel/db";
import type { AuditLogger } from "../audit-logging/service.js";
import { extractOperatorHost } from "../provider-manager/service.js";

// =============================================================================
// Evidence & Receipt Manager (Module #10)
// =============================================================================
// Enforces provenance traceability and independent-operator corroboration:
// Two responses originating from the same operatorHost are NEVER treated as
// independent corroboration.

export interface CorroborationCandidate {
  id?: string;
  dataSource: string;
  operatorHost?: string | null;
  providerSlug?: string | null;
  baseUrl?: string | null;
}

export interface CorroborationAssessment {
  totalSources: number;
  independentOperatorCount: number;
  distinctOperators: string[];
  collapsedSameOperatorCount: number;
  hasIndependentCorroboration: boolean;
}

/**
 * Deterministically counts distinct independent operators across evidence records.
 * Normalizes operator identity from:
 *  - explicit `operatorHost` (preferred)
 *  - `extractOperatorHost(baseUrl, providerSlug)`
 *  - non-Telegraph primary source identifier (e.g., "Mainnet RPC:viem", "DefiLlama")
 */
export function evaluateIndependentCorroboration(
  candidates: readonly CorroborationCandidate[],
): CorroborationAssessment {
  const operatorSet = new Set<string>();

  for (const c of candidates) {
    let opKey: string;
    if (c.operatorHost && c.operatorHost.trim().length > 0) {
      opKey = c.operatorHost.trim().toLowerCase();
    } else if (c.baseUrl || c.providerSlug) {
      opKey = extractOperatorHost(c.baseUrl, c.providerSlug ?? c.dataSource);
    } else {
      opKey = `source:${c.dataSource.trim().toLowerCase()}`;
    }
    operatorSet.add(opKey);
  }

  const distinctOperators = [...operatorSet];
  const independentOperatorCount = distinctOperators.length;
  const collapsedSameOperatorCount = Math.max(0, candidates.length - independentOperatorCount);

  return {
    totalSources: candidates.length,
    independentOperatorCount,
    distinctOperators,
    collapsedSameOperatorCount,
    hasIndependentCorroboration: independentOperatorCount >= 2,
  };
}

export interface CreateEvidenceInput {
  jobId: string;
  financialMetricId?: string | null;
  telegraphRequestId?: string | null;
  receiptId?: string | null;
  providerId?: string | null;
  operatorHost?: string | null;
  metricName: string;
  observedValue?: string | null; // Decimal string
  observedText?: string | null;
  unit: string;
  currency?: string | null;
  dataSource: string;
  telegraphIntent?: string | null;
  externalRequestId?: string | null;
  receiptRef?: string | null;
  requestedAt: Date;
  observationPeriodStart?: Date | null;
  observationPeriodEnd?: Date | null;
  verificationStatus: VerificationStatus;
  confidenceLevel: ConfidenceLevel;
  confidenceScore?: string | null;
  corroborationGroupKey?: string | null;
  limitations?: string | null;
  rawSnapshot?: unknown;
}

export class EvidenceReceiptManager {
  constructor(
    private readonly db: PrismaClient,
    private readonly audit: AuditLogger,
  ) {}

  async attachEvidence(input: CreateEvidenceInput) {
    const created = await this.db.evidenceRecord.create({
      data: {
        jobId: input.jobId,
        financialMetricId: input.financialMetricId ?? null,
        telegraphRequestId: input.telegraphRequestId ?? null,
        receiptId: input.receiptId ?? null,
        providerId: input.providerId ?? null,
        operatorHost: input.operatorHost?.toLowerCase() ?? null,
        metricName: input.metricName,
        observedValue: input.observedValue ?? null,
        observedText: input.observedText ?? null,
        unit: input.unit,
        currency: input.currency ?? null,
        dataSource: input.dataSource,
        telegraphIntent: input.telegraphIntent ?? null,
        externalRequestId: input.externalRequestId ?? null,
        receiptRef: input.receiptRef ?? null,
        requestedAt: input.requestedAt,
        observationPeriodStart: input.observationPeriodStart ?? null,
        observationPeriodEnd: input.observationPeriodEnd ?? null,
        verificationStatus: input.verificationStatus,
        confidenceLevel: input.confidenceLevel,
        confidenceScore: input.confidenceScore ?? null,
        corroborationGroupKey: input.corroborationGroupKey ?? null,
        limitations: input.limitations ?? null,
        rawSnapshotJson: (input.rawSnapshot ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });

    // Recompute operator-independent corroboration across group if grouped
    if (input.corroborationGroupKey) {
      const peers = await this.db.evidenceRecord.findMany({
        where: {
          jobId: input.jobId,
          corroborationGroupKey: input.corroborationGroupKey,
        },
        select: { id: true, dataSource: true, operatorHost: true },
      });

      const assessment = evaluateIndependentCorroboration(peers);
      await this.db.evidenceRecord.updateMany({
        where: {
          jobId: input.jobId,
          corroborationGroupKey: input.corroborationGroupKey,
        },
        data: {
          independentCorroborationCount: assessment.independentOperatorCount,
        },
      });

      if (assessment.collapsedSameOperatorCount > 0) {
        await this.audit.log({
          jobId: input.jobId,
          actorType: "SYSTEM",
          action: "CORROBORATION_SAME_OPERATOR_COLLAPSED",
          entityType: "EvidenceRecord",
          entityId: created.id,
          severity: "WARN",
          metadata: {
            corroborationGroupKey: input.corroborationGroupKey,
            totalSources: assessment.totalSources,
            independentOperatorCount: assessment.independentOperatorCount,
            distinctOperators: assessment.distinctOperators,
          },
        });
      }
    }

    return created;
  }

  async getRecentTelegraphActivity(limit = 50) {
    return this.db.telegraphRequest.findMany({
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        paymentRecord: true,
        receipts: {
          include: { provider: true },
        },
        response: {
          include: { provider: true },
        },
      },
    });
  }
}
