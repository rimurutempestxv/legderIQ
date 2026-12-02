import type { TokenIncomeStatementResult } from "../financial-engine/service.js";
import type { TokenSupplyReconciliation } from "../normalization/service.js";
import type { WashActivityAssessment } from "../wash-activity/service.js";
import type { ProtocolDefinition } from "../protocol-registry/service.js";

// =============================================================================
// Institutional Research Report Generator & PDF Exporter (Module #12)
// =============================================================================
// Generates complete structured research reports and standards-compliant
// downloadable PDF documents with zero headless-browser dependency.

export interface ReportEvidenceRef {
  id: string;
  metricName: string;
  dataSource: string;
  verificationStatus: string;
  receiptRef: string | null;
  operatorHost: string | null;
  requestedAt: string;
}

export interface GeneratedResearchReport {
  jobId: string;
  title: string;
  generatedAt: string;
  protocolOverview: {
    name: string;
    slug: string;
    category: string;
    tokenSymbol: string;
    contractAddress: string;
    network: string;
    pinnedBlock: string | null;
  };
  executiveSummary: string;
  financialPerformance: Array<{
    label: string;
    value: string;
    unit: string;
    status: string;
    source: string;
    definition: string;
  }>;
  revenueBreakdown: {
    grossFees30d: string;
    netRevenue30d: string;
    takeRatePct: string;
    growth7dPct: string;
    growth30dPct: string;
  };
  payingAddressAnalysis: {
    activePayingAddresses: string;
    revenuePerPayingAddress: string;
    tokenHolderCount: string;
    notes: string;
  };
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
  evidenceReferences: ReportEvidenceRef[];
  dataFreshness: {
    reportGeneratedUtc: string;
    pinnedMainnetBlock: string | null;
    settlementNetwork: string;
    researchNetwork: string;
    gapsCount: number;
  };
  methodologyAndLimitations: string[];
  conclusion: string;
}

function fmtMetricVal(val: { toFixed: (d: number) => string } | null | undefined, unit: string): string {
  if (!val) return "UNAVAILABLE";
  if (unit === "USD" || unit === "USD_PER_ADDRESS") return `$${Number(val.toFixed(2)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (unit === "PERCENT") return `${val.toFixed(2)}%`;
  if (unit === "MULTIPLE") return `${val.toFixed(2)}x`;
  if (unit === "TOKENS" || unit === "ADDRESSES") return Number(val.toFixed(2)).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return val.toFixed(4);
}

export function buildResearchReport(args: {
  jobId: string;
  jobStatus: string;
  protocol: ProtocolDefinition;
  pinnedMainnetBlock: string | null;
  incomeStatement: TokenIncomeStatementResult;
  supply: TokenSupplyReconciliation;
  washActivity: WashActivityAssessment;
  evidenceRefs: ReportEvidenceRef[];
  gaps: Array<{ section: string; intentId: string | null; reason: string; timestamp: string }>;
}): GeneratedResearchReport {
  const byKey = new Map(args.incomeStatement.metrics.map((m) => [m.metricKey, m]));
  const gross30 = byKey.get("gross_protocol_fees_30d");
  const net30 = byKey.get("net_protocol_revenue_30d");
  const takeRate = byKey.get("protocol_take_rate_pct");
  const growth7 = byKey.get("revenue_growth_7d_pct");
  const growth30 = byKey.get("revenue_growth_30d_pct");
  const paying = byKey.get("active_paying_addresses");
  const rppa = byKey.get("revenue_per_paying_address");
  const holders = byKey.get("token_holder_count");
  const confidence = byKey.get("evidence_confidence_score");

  const gross30Str = fmtMetricVal(gross30?.value, "USD");
  const net30Str = fmtMetricVal(net30?.value, "USD");
  const takeRateStr = fmtMetricVal(takeRate?.value, "PERCENT");
  const supplyStr = fmtMetricVal(args.supply.authoritativeTotalSupply, "TOKENS");
  const confStr = fmtMetricVal(confidence?.value, "PERCENT");

  const executiveSummary =
    `Institutional financial intelligence review of ${args.protocol.name} (${args.protocol.primaryToken.symbol}) on Ethereum Mainnet. ` +
    `Over the trailing 30-day UTC window, reported gross protocol fees totaled ${gross30Str} and net protocol revenue totaled ${net30Str} ` +
    `(implied take rate: ${takeRateStr}). Authoritative on-chain token total supply is ${supplyStr} ${args.protocol.primaryToken.symbol} ` +
    `(${args.supply.authoritativeSource}). Wash-activity risk indicator is ${args.washActivity.riskIndicatorLevel}. ` +
    `Overall deterministic evidence confidence score: ${confStr} (job outcome: ${args.jobStatus}).`;

  const methodologyAndLimitations = [
    ...args.incomeStatement.accountingDisclosures,
    ...args.supply.limitations,
    ...args.washActivity.limitations,
    ...args.gaps.map((g) => `[GAP - ${g.section}] ${g.reason} (${g.timestamp})`),
  ];

  const conclusion =
    args.gaps.length > 0
      ? `Analysis completed with ${args.gaps.length} disclosed intelligence gap(s). Verified on-chain supply and reported DefiLlama fee/revenue baselines are reconciled transparently; unavailable sections are marked UNAVAILABLE rather than estimated.`
      : `All planned verification checks completed. Financial metrics are deterministically calculated via decimal.js and backed by traceable evidence records and receipts.`;

  return {
    jobId: args.jobId,
    title: `${args.protocol.name} (${args.protocol.primaryToken.symbol}) — Evidence-Backed Financial Intelligence Report`,
    generatedAt: new Date().toISOString(),
    protocolOverview: {
      name: args.protocol.name,
      slug: args.protocol.slug,
      category: args.protocol.category,
      tokenSymbol: args.protocol.primaryToken.symbol,
      contractAddress: args.protocol.primaryToken.contractAddress,
      network: args.protocol.networkSlug,
      pinnedBlock: args.pinnedMainnetBlock,
    },
    executiveSummary,
    financialPerformance: args.incomeStatement.metrics.map((m) => ({
      label: m.metricLabel,
      value: fmtMetricVal(m.value, m.unit),
      unit: m.unit,
      status: m.verificationStatus,
      source: m.sourceClassification,
      definition: m.definition,
    })),
    revenueBreakdown: {
      grossFees30d: gross30Str,
      netRevenue30d: net30Str,
      takeRatePct: takeRateStr,
      growth7dPct: fmtMetricVal(growth7?.value, "PERCENT"),
      growth30dPct: fmtMetricVal(growth30?.value, "PERCENT"),
    },
    payingAddressAnalysis: {
      activePayingAddresses: fmtMetricVal(paying?.value, "ADDRESSES"),
      revenuePerPayingAddress: fmtMetricVal(rppa?.value, "USD_PER_ADDRESS"),
      tokenHolderCount: fmtMetricVal(holders?.value, "ADDRESSES"),
      notes:
        paying?.limitations ??
        "Active paying addresses are tracked strictly separately from passive token holders.",
    },
    tokenSupplyAnalysis: {
      authoritativeSupply: supplyStr,
      authoritativeSource: args.supply.authoritativeSource,
      decimals: args.supply.decimals !== null ? String(args.supply.decimals) : "UNAVAILABLE",
      proxyStatus: args.supply.isProxy
        ? `Proxy Detected (${args.supply.proxyStandard}: ${args.supply.implementationAddress ?? "unknown"})`
        : "Standard Non-Proxy ERC-20",
      circulatingSupply: fmtMetricVal(args.supply.circulatingSupply, "TOKENS"),
      discrepancies: args.supply.discrepancies.map((d) => `[${d.severity}] ${d.explanation}`),
    },
    washActivityAssessment: {
      verdict: args.washActivity.verdict,
      washVolumePct: fmtMetricVal(args.washActivity.washVolumePct, "PERCENT"),
      riskIndicatorLevel: args.washActivity.riskIndicatorLevel,
      summary: args.washActivity.summary,
      disclaimer: args.washActivity.disclaimer,
      signals: args.washActivity.signals.map((s) => `[${s.severity}] ${s.description} (${s.source})`),
    },
    evidenceReferences: args.evidenceRefs,
    dataFreshness: {
      reportGeneratedUtc: new Date().toISOString(),
      pinnedMainnetBlock: args.pinnedMainnetBlock,
      settlementNetwork: "Ethereum Sepolia (eip155:11155111)",
      researchNetwork: "Ethereum Mainnet Read-Only (eip155:1)",
      gapsCount: args.gaps.length,
    },
    methodologyAndLimitations,
    conclusion,
  };
}

/**
 * Pure deterministic PDF 1.4 generator (multi-page Type1 Helvetica text report)
 * so institutional PDF exports work instantaneously with zero external binary deps.
 */
function pdfEscape(str: string): string {
  return str
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapLines(text: string, maxChars = 88): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ` ${w}`;
    } else {
      out.push(cur);
      cur = w;
    }
  }
  if (cur) out.push(cur);
  return out;
}

export function renderReportToPdfBuffer(report: GeneratedResearchReport): Buffer {
  const lines: Array<{ text: string; bold?: boolean; size?: number }> = [];
  const pushHeading = (t: string) => {
    lines.push({ text: "" });
    lines.push({ text: t.toUpperCase(), bold: true, size: 11 });
    lines.push({ text: "--------------------------------------------------------------------------------", size: 9 });
  };
  const pushPara = (t: string) => {
    for (const l of wrapLines(t, 88)) lines.push({ text: l, size: 9.5 });
  };

  lines.push({ text: report.title, bold: true, size: 14 });
  lines.push({ text: `Generated UTC: ${report.generatedAt}  |  Job ID: ${report.jobId}`, size: 8.5 });
  lines.push({
    text: `Settlement Layer: ${report.dataFreshness.settlementNetwork}  |  Research Layer: ${report.dataFreshness.researchNetwork}`,
    size: 8.5,
  });

  pushHeading("1. Executive Summary");
  pushPara(report.executiveSummary);

  pushHeading("2. Protocol Overview");
  pushPara(
    `Protocol: ${report.protocolOverview.name} (${report.protocolOverview.category}) | Token: ${report.protocolOverview.tokenSymbol} | Contract: ${report.protocolOverview.contractAddress} | Pinned Mainnet Block: ${report.protocolOverview.pinnedBlock ?? "latest"}`,
  );

  pushHeading("3. Token Income Statement & Financial Performance");
  for (const m of report.financialPerformance) {
    pushPara(`${m.label}: ${m.value}  [${m.status} | ${m.source}]`);
  }

  pushHeading("4. Token Supply Reconciliation");
  pushPara(
    `Authoritative Supply: ${report.tokenSupplyAnalysis.authoritativeSupply} (${report.tokenSupplyAnalysis.authoritativeSource}, decimals=${report.tokenSupplyAnalysis.decimals}) | Contract Architecture: ${report.tokenSupplyAnalysis.proxyStatus} | Circulating Supply (REPORTED): ${report.tokenSupplyAnalysis.circulatingSupply}`,
  );
  for (const d of report.tokenSupplyAnalysis.discrepancies) pushPara(`- ${d}`);

  pushHeading("5. Paying Address Analysis");
  pushPara(
    `Active Paying Addresses: ${report.payingAddressAnalysis.activePayingAddresses} | Revenue per Paying Address: ${report.payingAddressAnalysis.revenuePerPayingAddress} | Distinct Token Holders: ${report.payingAddressAnalysis.tokenHolderCount}`,
  );
  pushPara(report.payingAddressAnalysis.notes);

  pushHeading("6. Wash Activity Assessment (Risk Indicator Only)");
  pushPara(
    `Verdict: ${report.washActivityAssessment.verdict} | Wash Share: ${report.washActivityAssessment.washVolumePct} | Risk Indicator: ${report.washActivityAssessment.riskIndicatorLevel}`,
  );
  pushPara(report.washActivityAssessment.summary);
  for (const s of report.washActivityAssessment.signals) pushPara(`- ${s}`);
  pushPara(`Disclaimer: ${report.washActivityAssessment.disclaimer}`);

  pushHeading("7. Evidence & Receipt References");
  for (const e of report.evidenceReferences.slice(0, 20)) {
    pushPara(
      `- ${e.metricName} [${e.verificationStatus}] via ${e.dataSource} | Operator: ${e.operatorHost ?? "n/a"} | Ref: ${e.receiptRef ?? "n/a"}`,
    );
  }

  pushHeading("8. Methodology, Limitations & Conclusion");
  for (const lim of report.methodologyAndLimitations) pushPara(`- ${lim}`);
  pushPara(`Conclusion: ${report.conclusion}`);

  // Paginate lines (52 lines per US Letter page)
  const linesPerPage = 52;
  const pages: typeof lines[] = [];
  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push([{ text: report.title, bold: true, size: 14 }]);

  // Assemble valid PDF 1.4 binary with cross-reference table
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const fontBoldId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");

  const pageIds: number[] = [];
  const pagesPlaceholderId = addObj(""); // filled once pageIds known

  for (const pageLines of pages) {
    let stream = "BT\n";
    let y = 745;
    for (const ln of pageLines) {
      const font = ln.bold ? "/F2" : "/F1";
      const size = ln.size ?? 9.5;
      stream += `${font} ${size} Tf 48 ${y} Td (${pdfEscape(ln.text)}) Tj 0 0 Td\n`;
      stream = stream.replace("0 0 Td\n", "");
      stream += `1 0 0 1 0 0 Tm\n`;
      y -= size + 4;
    }
    stream += "ET\n";
    const contentId = addObj(`<< /Length ${Buffer.byteLength(stream, "utf8")} >>\nstream\n${stream}endstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesPlaceholderId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[pagesPlaceholderId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesPlaceholderId} 0 R >>`);

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, "utf8");
}
