// =============================================================================
// Typed REST & SSE Client for Fastify Backend API
// =============================================================================

// Uses explicit NEXT_PUBLIC_API_URL when pointing at a standalone Fastify backend,
// or relative same-origin "/api/v1/..." natively hosted by Next.js / Vercel Serverless.
export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") || "";

export interface HealthResponse {
  status: string;
  reviewerBypassAuth: boolean;
  storageMode: string;
  settlementLayer: {
    network: string;
    caip2Id: string;
    escrowContract: string;
    authMode: string;
    walletAddress: string | null;
    credentialsConfigured: boolean;
    dryRunDefault: boolean;
  };
  researchLayer: {
    network: string;
    caip2Id: string;
    mode: string;
  };
  spendGuardrails: {
    maxJobBudgetUsd: string;
    maxDailyBudgetUsd: string;
    maxTelegraphCallsPerJob: number;
    rolling24hSpentUsd: string;
  };
}

export interface ProtocolItem {
  slug: string;
  name: string;
  category: string;
  description: string;
  websiteUrl: string | null;
  defillamaSlug: string | null;
  coingeckoId: string | null;
  networkSlug: "ethereum-mainnet" | "arbitrum-one" | "polygon-pos";
  chainId: number;
  treasuryAddress: string | null;
  feeCollectorAddress: string | null;
  isGoldenPath: boolean;
  primaryToken: {
    symbol: string;
    name: string;
    contractAddress: string;
    decimals: number;
    isProxy: boolean;
  };
}

export interface JobTaskDto {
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

export interface JobGapDto {
  section: string;
  intentId: string | null;
  reason: string;
  timestamp: string;
}

export interface ResearchJobSummary {
  id: string;
  protocol: {
    slug: string;
    name: string;
    category: string;
    tokenSymbol: string;
    tokenAddress: string;
    networkSlug: string;
  };
  status:
    | "QUEUED"
    | "PLANNING"
    | "PURCHASING_INTELLIGENCE"
    | "NORMALIZING"
    | "CALCULATING"
    | "COMPLETED"
    | "COMPLETED_WITH_GAPS"
    | "FAILED";
  progressPercent: number;
  currentStageMessage: string;
  windowDays: number;
  settlementNetwork: {
    name: string;
    caip2Id: string;
    environment: string;
    escrowContract: string;
  };
  researchNetwork: {
    name: string;
    caip2Id: string;
    environment: string;
  };
  pinnedMainnetBlock: string | null;
  budgetCapUsd: string;
  totalSpentUsd: string;
  telegraphCallsUsed: number;
  maxTelegraphCalls: number;
  dryRun: boolean;
  tasks: JobTaskDto[];
  gaps: JobGapDto[];
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface IncomeMetricDto {
  metricKey: string;
  metricLabel: string;
  value: string | null;
  unit: string;
  currency: string | null;
  windowType: string;
  verificationStatus: "VERIFIED" | "REPORTED" | "ESTIMATED" | "UNAVAILABLE" | "RISK_SIGNAL";
  sourceClassification: string;
  definition: string;
  formula: string;
  assumptions: string | null;
  limitations: string | null;
  rawInputs: Record<string, string | null>;
  evidenceIds: string[];
}

export interface PeriodSeriesRow {
  periodKey: string;
  grossFeesUsd: string | null;
  netRevenueUsd: string | null;
  supplySidePayoutsUsd: string | null;
}

export interface IncomeStatementResponse {
  ready: boolean;
  jobId?: string;
  status: string;
  protocolName?: string;
  tokenSymbol?: string;
  selectedWindowDays?: number;
  computedAt?: string;
  metrics?: IncomeMetricDto[];
  series?: {
    daily: PeriodSeriesRow[];
    weekly: PeriodSeriesRow[];
    monthly: PeriodSeriesRow[];
  };
  accountingDisclosures?: string[];
}

export interface EvidenceRecordDto {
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
  requestedAt: string;
  verificationStatus: "VERIFIED" | "REPORTED" | "ESTIMATED" | "UNAVAILABLE" | "RISK_SIGNAL";
  confidenceLevel: string;
  confidenceScore: string | null;
  independentCorroborationCount: number;
  limitations: string | null;
  rawSnapshot: unknown;
}

export interface WashActivityResponse {
  ready: boolean;
  washActivity?: {
    subject: string;
    verdict: string;
    washVolumePct: string | null;
    riskIndicatorLevel: string;
    verificationStatus: "VERIFIED" | "REPORTED" | "ESTIMATED" | "UNAVAILABLE" | "RISK_SIGNAL";
    signals: Array<{
      category: string;
      severity: string;
      description: string;
      observedMetric?: string;
      source: string;
    }>;
    supportingCrossChecks: {
      volumeToMarketCap24hPct: string | null;
      feeToVolume24hBps: string | null;
      independentOperatorCount: number;
      hasIndependentCorroboration: boolean;
    };
    summary: string;
    disclaimer: string;
    limitations: string[];
  };
}

export interface TokenSupplyResponse {
  ready: boolean;
  pinnedMainnetBlock?: string | null;
  onchainToken?: {
    networkSlug: string;
    caip2Id: string;
    rpcHost: string;
    contractAddress: string;
    blockNumber: string;
    observedAt: string;
    symbol: string | null;
    name: string | null;
    decimals: number;
    rawTotalSupply: string;
    normalizedTotalSupply: string;
    isProxy: boolean;
    proxyStandard: string;
    implementationAddress: string | null;
  } | null;
  reconciliation?: {
    authoritativeTotalSupply: string | null;
    authoritativeSource: string;
    verificationStatus: "VERIFIED" | "REPORTED" | "UNAVAILABLE";
    decimals: number | null;
    isProxy: boolean;
    proxyStandard: string | null;
    implementationAddress: string | null;
    circulatingSupply: string | null;
    circulatingSupplyRatioPct: string | null;
    independentOperatorCount: number;
    discrepancies: Array<{
      comparedSource: string;
      authoritativeValue: string;
      comparedValue: string;
      deviationPct: string;
      severity: "ALIGNED" | "MINOR_VARIANCE" | "CONTRADICTION";
      explanation: string;
    }>;
    limitations: string[];
  };
}

export interface TelegraphActivityRow {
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

export interface ReportResponse {
  ready: boolean;
  report?: {
    jobId: string;
    title: string;
    generatedAt: string;
    protocolOverview: Record<string, string | null>;
    executiveSummary: string;
    financialPerformance: Array<{
      label: string;
      value: string;
      unit: string;
      status: string;
      source: string;
      definition: string;
    }>;
    revenueBreakdown: Record<string, string>;
    payingAddressAnalysis: Record<string, string>;
    tokenSupplyAnalysis: {
      authoritativeSupply: string;
      authoritativeSource: string;
      decimals: string;
      proxyStatus: string;
      circulatingSupply: string;
      discrepancies: string[];
    };
    washActivityAssessment: {
      verdict: string;
      washVolumePct: string;
      riskIndicatorLevel: string;
      summary: string;
      disclaimer: string;
      signals: string[];
    };
    evidenceReferences: Array<{
      id: string;
      metricName: string;
      dataSource: string;
      verificationStatus: string;
      receiptRef: string | null;
      operatorHost: string | null;
      requestedAt: string;
    }>;
    dataFreshness: Record<string, string | number | null>;
    methodologyAndLimitations: string[];
    conclusion: string;
  };
}

function extractApiErrorMessage(data: unknown, status: number, rawText: string): string {
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    if (typeof obj.error === "string" && obj.error.trim()) return obj.error.trim();
    if (obj.error && typeof obj.error === "object") {
      const errObj = obj.error as Record<string, unknown>;
      if (typeof errObj.message === "string" && errObj.message.trim()) return errObj.message.trim();
      if (typeof errObj.code === "string" && errObj.code.trim()) return `Service error (${errObj.code.trim()})`;
    }
    if (typeof obj.message === "string" && obj.message.trim()) return obj.message.trim();
  }
  if (status === 504) {
    return "The request timed out while waiting on live data providers. Please try again.";
  }
  if (status === 502 || status === 503) {
    return "A live upstream provider is temporarily busy. Please try again in a moment.";
  }
  if (rawText && !rawText.trim().startsWith("<") && rawText.trim().length < 220) {
    return rawText.trim();
  }
  return `API request failed (${status})`;
}

async function fetchApi<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
  }
  if (!res.ok) {
    throw new Error(extractApiErrorMessage(data, res.status, text));
  }
  return data as T;
}

export interface QuotaBucketDto {
  used: number;
  limit: number;
  remaining: number;
  resetAt: string | null;
}

export interface UserQuotaSnapshotDto {
  windowHours: 24;
  research: QuotaBucketDto;
  ask: QuotaBucketDto;
}

export interface AuthUserDto {
  id: string;
  email: string;
  displayName: string;
  role: "ANALYST" | "ADMIN" | "REVIEWER" | string;
}

export interface AuthProvidersDto {
  google: boolean;
  github: boolean;
  wallet: boolean;
}

export interface AuthMeResponse {
  authenticated: boolean;
  reviewerBypass: boolean;
  user: AuthUserDto | null;
  providers?: AuthProvidersDto;
  quota?: UserQuotaSnapshotDto;
}

export interface CreateJobResponse {
  job: ResearchJobSummary;
  quota?: UserQuotaSnapshotDto;
  bundle?: {
    incomeStatement: IncomeStatementResponse;
    evidence: { jobId: string; count: number; evidence: EvidenceRecordDto[]; gaps: JobGapDto[] };
    washActivity: WashActivityResponse;
    tokenSupply: TokenSupplyResponse;
    report: ReportResponse;
    telegraphActivity: TelegraphActivityRow[];
    events: Array<{ eventId: string; type: string; timestamp: string; message?: string; [k: string]: unknown }>;
  };
}

export interface AnalystMetricHighlight {
  label: string;
  value: string;
  verificationStatus: "VERIFIED" | "REPORTED" | "ESTIMATED" | "UNAVAILABLE";
  source: string;
}

export interface AnalystCitation {
  source: string;
  host: string;
  status: "VERIFIED" | "REPORTED" | "ESTIMATED";
  detail: string;
}

export interface AnalystResponse {
  question: string;
  mode: "gemini_4_grounded" | "deterministic_grounded";
  model: string | null;
  answer: string;
  highlights: AnalystMetricHighlight[];
  citations: AnalystCitation[];
  toolsUsed: string[];
  suggestedAudit?: {
    protocolSlug?: string;
    customAddress?: string;
    label: string;
    windowDays: 7 | 30 | 90;
  };
  answeredAt: string;
}

export interface ToolkitReceiptDto {
  settlementNetwork: string;
  settlementRail: string;
  billedUsd: string;
  minerSlug: string | null;
  operatorHost: string;
  receiptHash: string | null;
  httpStatus: number;
}

export interface ToolkitRunResponse {
  tool: "sanctions" | "fraud" | "tx_lookup" | "gas";
  intentId: string;
  status: "SUCCEEDED" | "PARTIAL" | "DRY_RUN" | "FAILED";
  severity: "safe" | "caution" | "danger" | "info";
  headline: string;
  plainEnglish: string;
  data: Record<string, unknown>;
  disclaimer: string;
  receipt: ToolkitReceiptDto;
  rawResponse: unknown;
  checkedAt: string;
  quota?: UserQuotaSnapshotDto;
}

export const apiClient = {
  runToolkitTool: (body: {
    tool: "sanctions" | "fraud" | "tx_lookup" | "gas";
    input?: string;
    chain?: "ethereum" | "arbitrum" | "polygon" | "base";
  }) =>
    fetchApi<ToolkitRunResponse>("/api/v1/tools/run", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  askAnalyst: (question: string) =>
    fetchApi<AnalystResponse>("/api/v1/ask", {
      method: "POST",
      body: JSON.stringify({ question }),
    }),
  getHealth: () => fetchApi<HealthResponse>("/api/v1/health"),
  getAuthMe: () => fetchApi<AuthMeResponse>("/api/v1/auth/me"),
  login: (body: { email: string; password: string }) =>
    fetchApi<AuthMeResponse>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  register: (body: { email: string; password: string; displayName?: string }) =>
    fetchApi<AuthMeResponse>("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  loginGuest: () =>
    fetchApi<AuthMeResponse>("/api/v1/auth/guest", {
      method: "POST",
    }),
  requestWalletNonce: (address: string) =>
    fetchApi<{ nonce: string; nonceToken: string; message: string }>("/api/v1/auth/wallet/nonce", {
      method: "POST",
      body: JSON.stringify({ address }),
    }),
  verifyWalletLogin: (body: { address: string; signature: string; nonceToken: string }) =>
    fetchApi<AuthMeResponse>("/api/v1/auth/wallet/verify", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getOAuthStartUrl: (provider: "google" | "github") => `${API_BASE_URL}/api/v1/auth/oauth/${provider}`,
  logout: () =>
    fetchApi<{ authenticated: boolean; user: null }>("/api/v1/auth/logout", {
      method: "POST",
    }),
  getSettings: () => fetchApi<Record<string, unknown>>("/api/v1/settings"),
  getProtocols: (q?: string) =>
    fetchApi<{ count: number; protocols: ProtocolItem[] }>(
      `/api/v1/protocols${q ? `?q=${encodeURIComponent(q)}` : ""}`,
    ),
  listJobs: () => fetchApi<{ count: number; jobs: ResearchJobSummary[] }>("/api/v1/research-jobs"),
  getJob: (jobId: string) => fetchApi<{ job: ResearchJobSummary }>(`/api/v1/research-jobs/${jobId}`),
  createJob: (body: Record<string, unknown>) =>
    fetchApi<CreateJobResponse>("/api/v1/research-jobs", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getIncomeStatement: (jobId: string) =>
    fetchApi<IncomeStatementResponse>(`/api/v1/research-jobs/${jobId}/income-statement`),
  getJobEvidence: (jobId: string) =>
    fetchApi<{ jobId: string; count: number; evidence: EvidenceRecordDto[]; gaps: JobGapDto[] }>(
      `/api/v1/research-jobs/${jobId}/evidence`,
    ),
  getWashActivity: (jobId: string) =>
    fetchApi<WashActivityResponse>(`/api/v1/research-jobs/${jobId}/wash-activity`),
  getTokenSupply: (jobId: string) =>
    fetchApi<TokenSupplyResponse>(`/api/v1/research-jobs/${jobId}/token-supply`),
  getReport: (jobId: string) =>
    fetchApi<ReportResponse>(`/api/v1/research-jobs/${jobId}/report`),
  getReportPdfUrl: (jobId: string) => `${API_BASE_URL}/api/v1/research-jobs/${jobId}/report/pdf`,
  downloadReportPdf: async (report: NonNullable<ReportResponse["report"]>) => {
    const res = await fetch(`${API_BASE_URL}/api/v1/reports/pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report }),
    });
    if (!res.ok) throw new Error(`PDF export failed (${res.status})`);
    const blob = await res.blob();
    triggerFileDownload(blob, `${report.protocolOverview.slug || "protocol"}-ledgeriq-report.pdf`);
  },
  downloadIncomeStatementCsv: (statement: IncomeStatementResponse, protocolSlug = "protocol") => {
    const headers = [
      "metricKey",
      "metricLabel",
      "value",
      "formattedValue",
      "unit",
      "currency",
      "verificationStatus",
      "sourceClassification",
      "windowType",
      "formula",
      "assumptions",
      "limitations",
    ];
    const rows = (statement.metrics ?? []).map((m) => [
      m.metricKey,
      m.metricLabel,
      m.value ?? "",
      formatFinancialValue(m.value, m.unit),
      m.unit,
      m.currency ?? "",
      m.verificationStatus,
      m.sourceClassification,
      m.windowType,
      m.formula,
      m.assumptions ?? "",
      m.limitations ?? "",
    ]);
    const csv = buildCsvContent(headers, rows);
    const slug = sanitizeFilenamePart(protocolSlug);
    triggerFileDownload(new Blob([csv], { type: "text/csv;charset=utf-8;" }), `${slug}-ledgeriq-income-statement.csv`);
  },
  downloadEvidenceCsv: (evidence: EvidenceRecordDto[], protocolSlug = "protocol") => {
    const headers = [
      "id",
      "metricKey",
      "metricName",
      "observedValue",
      "observedText",
      "unit",
      "verificationStatus",
      "dataSource",
      "providerSlug",
      "operatorHost",
      "independentCorroborationCount",
      "receiptRef",
      "requestedAt",
      "limitations",
    ];
    const rows = evidence.map((e) => [
      e.id,
      e.metricKey ?? "",
      e.metricName,
      e.observedValue ?? "",
      e.observedText ?? "",
      e.unit,
      e.verificationStatus,
      e.dataSource,
      e.providerSlug ?? "",
      e.operatorHost ?? "",
      String(e.independentCorroborationCount),
      e.receiptRef ?? "",
      e.requestedAt,
      e.limitations ?? "",
    ]);
    const csv = buildCsvContent(headers, rows);
    const slug = sanitizeFilenamePart(protocolSlug);
    triggerFileDownload(new Blob([csv], { type: "text/csv;charset=utf-8;" }), `${slug}-ledgeriq-evidence-ledger.csv`);
  },
  downloadAuditBundleJson: (payload: Record<string, unknown>, protocolSlug = "protocol") => {
    const json = JSON.stringify(payload, null, 2);
    const slug = sanitizeFilenamePart(protocolSlug);
    triggerFileDownload(new Blob([json], { type: "application/json;charset=utf-8;" }), `${slug}-ledgeriq-audit-bundle.json`);
  },
  getTelegraphCatalog: () =>
    fetchApi<{
      epoch: { current_epoch: number; time_until_next_epoch?: string } | null;
      totalCanonicalIntents: number;
      coreIntents: Array<{ intent_id: string; lifecycle_state: string; miner_count: number; class: string; description: string }>;
    }>("/api/v1/telegraph/catalog"),
  getTelegraphActivity: () =>
    fetchApi<{ count: number; settlementNetwork: string; activity: TelegraphActivityRow[] }>(
      "/api/v1/telegraph/activity",
    ),
  getJobEventsUrl: (jobId: string) => `${API_BASE_URL}/api/v1/research-jobs/${jobId}/events`,
};

function sanitizeFilenamePart(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "protocol";
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function buildCsvContent(headers: string[], rows: string[][]): string {
  return [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.map(escapeCsvCell).join(","))].join("\r\n");
}

function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function formatFinancialValue(value: string | null, unit: string): string {
  if (value === null || value === undefined) return "UNAVAILABLE";
  const num = Number(value);
  if (!Number.isFinite(num)) return value;
  if (unit === "USD" || unit === "USD_PER_ADDRESS") {
    if (Math.abs(num) >= 1_000_000_000) return `$${(num / 1_000_000_000).toFixed(2)}B`;
    if (Math.abs(num) >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
    return `$${num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (unit === "PERCENT") return `${num.toFixed(2)}%`;
  if (unit === "MULTIPLE") return `${num.toFixed(2)}x`;
  if (unit === "TOKENS" || unit === "ADDRESSES") {
    if (Math.abs(num) >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(3)}B`;
    if (Math.abs(num) >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
    return num.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  return num.toLocaleString("en-US", { maximumFractionDigits: 4 });
}
