/**
 * Fastify REST + SSE Route Catalog (Phase 2 Contract Blueprint)
 *
 * All endpoints use /api/v1 prefix and strict Zod validation from @crypto-intel/shared.
 */
export const API_ROUTES = {
  // System & Network Separation Status
  HEALTH: "GET /api/v1/health",
  TELEGRAPH_CATALOG: "GET /api/v1/telegraph/catalog",
  TELEGRAPH_ACTIVITY: "GET /api/v1/telegraph/activity",
  TELEGRAPH_RECEIPT_DETAIL: "GET /api/v1/telegraph/receipts/:receiptId",

  // Protocol Registry (Tier 1)
  PROTOCOLS_LIST: "GET /api/v1/protocols",
  PROTOCOL_DETAIL: "GET /api/v1/protocols/:slug",

  // Async Research Jobs & Live SSE Telemetry (Tier 1)
  JOBS_CREATE: "POST /api/v1/research-jobs",
  JOBS_LIST: "GET /api/v1/research-jobs",
  JOB_DETAIL: "GET /api/v1/research-jobs/:jobId",
  JOB_EVENTS_SSE: "GET /api/v1/research-jobs/:jobId/events",

  // Research Workspace Views (Tier 1)
  JOB_INCOME_STATEMENT: "GET /api/v1/research-jobs/:jobId/income-statement",
  JOB_EVIDENCE: "GET /api/v1/research-jobs/:jobId/evidence",
  EVIDENCE_DETAIL: "GET /api/v1/evidence/:evidenceId",
  JOB_WASH_ACTIVITY: "GET /api/v1/research-jobs/:jobId/wash-activity",
  JOB_TOKEN_SUPPLY: "GET /api/v1/research-jobs/:jobId/token-supply",

  // Reports & PDF Export (Tier 2)
  JOB_REPORT: "GET /api/v1/research-jobs/:jobId/report",
  JOB_REPORT_PDF: "GET /api/v1/research-jobs/:jobId/report/pdf",

  // Auth & Settings (Tier 2 — bypassed when DEMO_BYPASS_AUTH=true)
  AUTH_ME: "GET /api/v1/auth/me",
  AUTH_LOGIN: "POST /api/v1/auth/login",
  SETTINGS_GET: "GET /api/v1/settings",
} as const;
