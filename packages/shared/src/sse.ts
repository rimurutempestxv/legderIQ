import { z } from "zod";
import { JobStatusSchema } from "./state-machine.js";

// =============================================================================
// Server-Sent Events (SSE) Live Telemetry Contract
// Endpoint: GET /api/v1/research-jobs/:jobId/events
// =============================================================================

export const SseEventBaseSchema = z.object({
  eventId: z.string().uuid(),
  jobId: z.string().uuid(),
  timestamp: z.string().datetime(),
});

export const JobStateChangedEventSchema = SseEventBaseSchema.extend({
  type: z.literal("job.state_changed"),
  fromStatus: JobStatusSchema.nullable(),
  toStatus: JobStatusSchema,
  progressPercent: z.number().int().min(0).max(100),
  message: z.string(),
});

export const TaskUpdatedEventSchema = SseEventBaseSchema.extend({
  type: z.literal("task.updated"),
  taskId: z.string().uuid(),
  taskKey: z.string(),
  taskType: z.string(),
  label: z.string(),
  status: z.enum(["PENDING", "RUNNING", "SUCCEEDED", "PARTIAL", "SKIPPED", "FAILED"]),
  targetIntent: z.string().nullable(),
  message: z.string().nullable(),
});

export const SpendCheckEventSchema = SseEventBaseSchema.extend({
  type: z.literal("spend.checked"),
  intentId: z.string(),
  estimatedUsd: z.string(), // Decimal string
  jobSpentUsd: z.string(),
  jobBudgetCapUsd: z.string(),
  dailySpentUsd: z.string(),
  dailyBudgetCapUsd: z.string(),
  decision: z.enum(["APPROVED", "DENIED_JOB_CAP", "DENIED_DAILY_CAP", "DENIED_CALL_CAP", "DRY_RUN"]),
  reason: z.string().nullable(),
});

export const TelegraphPurchaseEventSchema = SseEventBaseSchema.extend({
  type: z.literal("telegraph.purchase"),
  telegraphRequestId: z.string().uuid(),
  intentId: z.string(),
  settlementNetwork: z.literal("eip155:11155111"),
  settlementRail: z.enum(["SEPOLIA_ESCROW", "ANJOMAN_ESCROW"]),
  status: z.enum(["RESERVED", "SENT", "SUCCEEDED", "PARTIAL", "REFUSED", "FAILED", "DRY_RUN"]),
  billedUsd: z.string().nullable(),
  providerSlug: z.string().nullable(),
  operatorHost: z.string().nullable(),
  receiptRef: z.string().nullable(),
  errorMessage: z.string().nullable(),
});

export const EvidenceAttachedEventSchema = SseEventBaseSchema.extend({
  type: z.literal("evidence.attached"),
  evidenceId: z.string().uuid(),
  metricName: z.string(),
  verificationStatus: z.enum(["VERIFIED", "REPORTED", "ESTIMATED", "UNAVAILABLE", "RISK_SIGNAL"]),
  dataSource: z.string(),
  receiptRef: z.string().nullable(),
});

export const GapRecordedEventSchema = SseEventBaseSchema.extend({
  type: z.literal("job.gap_recorded"),
  section: z.string(),
  intentId: z.string().nullable(),
  reason: z.string(),
});

export const HeartbeatEventSchema = SseEventBaseSchema.extend({
  type: z.literal("stream.heartbeat"),
  status: JobStatusSchema,
});

export const JobSseEventSchema = z.discriminatedUnion("type", [
  JobStateChangedEventSchema,
  TaskUpdatedEventSchema,
  SpendCheckEventSchema,
  TelegraphPurchaseEventSchema,
  EvidenceAttachedEventSchema,
  GapRecordedEventSchema,
  HeartbeatEventSchema,
]);

export type JobSseEvent = z.infer<typeof JobSseEventSchema>;
