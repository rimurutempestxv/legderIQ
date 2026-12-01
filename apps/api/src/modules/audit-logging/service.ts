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
  listRecent?(limit?: number): Promise<Array<AuditLogInput & { timestamp: string }>>;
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

  async listRecent(limit = 100): Promise<Array<AuditLogInput & { timestamp: string }>> {
    const rows = await this.db.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return rows.map((r) => ({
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

  async listRecent(limit = 100): Promise<Array<AuditLogInput & { timestamp: string }>> {
    return [...this.entries].reverse().slice(0, limit);
  }
}

/**
 * Dual-write resilient audit logger: writes to PostgreSQL when available,
 * mirrors to an in-memory ring buffer, and never aborts a pipeline on transient DB failures.
 */
export class ResilientAuditLogger implements AuditLogger {
  readonly entries: (AuditLogInput & { timestamp: string })[] = [];

  constructor(private readonly primary?: AuditLogger) {}

  async log(entry: AuditLogInput): Promise<void> {
    const stamped = {
      ...entry,
      severity: entry.severity ?? "INFO",
      timestamp: new Date().toISOString(),
    };
    this.entries.push(stamped);
    if (this.entries.length > 500) this.entries.shift();
    if (this.primary) {
      try {
        await this.primary.log(entry);
      } catch {
        // Never break research execution if audit DB insert fails transiently
      }
    }
  }

  async listRecent(limit = 100): Promise<Array<AuditLogInput & { timestamp: string }>> {
    if (this.primary?.listRecent) {
      try {
        return await this.primary.listRecent(limit);
      } catch {
        // Fallback to in-memory ring buffer
      }
    }
    return [...this.entries].reverse().slice(0, limit);
  }
}
