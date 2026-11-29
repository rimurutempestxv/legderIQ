import type { PrismaClient, AuditActorType, AuditSeverity, Prisma } from "@crypto-intel/db";

export interface AuditLogInput {
  jobId?: string | null;
  userId?: string | null;
  actorType: AuditActorType;
  action: string;
  entityType: string;
  entityId?: string | null;
  severity?: AuditSeverity;
  metadata?: Record<string, unknown>;
}

export interface AuditLogger {
  log(entry: AuditLogInput): Promise<void>;
}

/**
 * Persists immutable UTC audit entries to PostgreSQL.
 */
export class PrismaAuditLogger implements AuditLogger {
  constructor(private readonly db: PrismaClient) {}

  async log(entry: AuditLogInput): Promise<void> {
    await this.db.auditLog.create({
      data: {
        jobId: entry.jobId ?? null,
        userId: entry.userId ?? null,
        actorType: entry.actorType,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        severity: entry.severity ?? "INFO",
        metadataJson: (entry.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }
}

/**
 * In-memory audit logger for isolated unit tests and standalone CLI verification scripts.
 */
export class InMemoryAuditLogger implements AuditLogger {
  readonly entries: (AuditLogInput & { timestamp: string })[] = [];

  async log(entry: AuditLogInput): Promise<void> {
    this.entries.push({
      ...entry,
      severity: entry.severity ?? "INFO",
      timestamp: new Date().toISOString(),
    });
  }
}
