import { z } from "zod";

// =============================================================================
// Job State Machine — Explicit Allowed Transitions
// =============================================================================

export const JobStatusSchema = z.enum([
  "QUEUED",
  "PLANNING",
  "PURCHASING_INTELLIGENCE",
  "NORMALIZING",
  "CALCULATING",
  "COMPLETED",
  "COMPLETED_WITH_GAPS",
  "FAILED",
]);

export type JobStatus = z.infer<typeof JobStatusSchema>;

export const TERMINAL_JOB_STATUSES: ReadonlySet<JobStatus> = new Set([
  "COMPLETED",
  "COMPLETED_WITH_GAPS",
  "FAILED",
]);

export const ALLOWED_JOB_TRANSITIONS: Readonly<Record<JobStatus, readonly JobStatus[]>> = {
  QUEUED: ["PLANNING", "FAILED"],
  PLANNING: ["PURCHASING_INTELLIGENCE", "NORMALIZING", "FAILED"],
  PURCHASING_INTELLIGENCE: ["NORMALIZING", "FAILED"],
  NORMALIZING: ["CALCULATING", "FAILED"],
  CALCULATING: ["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"],
  COMPLETED: [],
  COMPLETED_WITH_GAPS: [],
  FAILED: [],
};

export function canTransitionJobStatus(from: JobStatus, to: JobStatus): boolean {
  return ALLOWED_JOB_TRANSITIONS[from].includes(to);
}

export function assertValidJobTransition(from: JobStatus, to: JobStatus): void {
  if (!canTransitionJobStatus(from, to)) {
    throw new Error(`Invalid job state transition: ${from} -> ${to}`);
  }
}

export const JOB_STAGE_PROGRESS: Readonly<Record<JobStatus, number>> = {
  QUEUED: 5,
  PLANNING: 15,
  PURCHASING_INTELLIGENCE: 45,
  NORMALIZING: 72,
  CALCULATING: 88,
  COMPLETED: 100,
  COMPLETED_WITH_GAPS: 100,
  FAILED: 100,
};
