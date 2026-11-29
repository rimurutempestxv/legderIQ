import { createHash } from "node:crypto";

/**
 * Recursively sorts object keys to produce a deterministic canonical JSON string.
 */
export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  const entries = sortedKeys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonStringify(obj[k])}`);
  return `{${entries.join(",")}}`;
}

export interface IdempotencyKeyInput {
  jobId: string;
  intentId: string;
  normalizedInput: Record<string, unknown>;
  timeWindow: string; // e.g., "30d:block=21300000" or "2026-11-29"
}

/**
 * Computes deterministic SHA-256 idempotency key per Section 12:
 * sha256(jobId + intent + canonicalNormalizedInput + timeWindow)
 */
export function computeTelegraphIdempotencyKey(input: IdempotencyKeyInput): string {
  const payload = [
    input.jobId.trim(),
    input.intentId.trim().toUpperCase(),
    canonicalJsonStringify(input.normalizedInput),
    input.timeWindow.trim(),
  ].join("|");

  return createHash("sha256").update(payload, "utf8").digest("hex");
}
