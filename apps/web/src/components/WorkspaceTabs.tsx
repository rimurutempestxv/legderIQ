"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Badge,
  Card,
  Col,
  Descriptions,
  Empty,
  Grid,
  List,
  Progress,
  Row,
  Space,
  Spin,
  Statistic,
  Steps,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  AuditOutlined,
  BarChartOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  FundOutlined,
  SafetyOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { Download, FileSearch } from "lucide-react";
import { Button } from "@/components/ui/icon-button-utils/button";
import { MagicCard } from "@/registry/magicui/magic-card";
import {
  apiClient,
  formatFinancialValue,
  type EvidenceRecordDto,
  type ResearchJobSummary,
  type TelegraphActivityRow,
} from "@/lib/api";
import { JobStatusBadge, VerificationBadge } from "./StatusBadge";
import { IncomeStatementView } from "./IncomeStatementView";
import { EvidenceDrawer } from "./EvidenceDrawer";

const { Paragraph, Text, Title } = Typography;

const PIPELINE_STAGES = [
  { key: "QUEUED", title: "Queued" },
  { key: "PLANNING", title: "Planning" },
  { key: "PURCHASING_INTELLIGENCE", title: "Telegraph" },
  { key: "NORMALIZING", title: "Normalizing" },
  { key: "CALCULATING", title: "Calculating" },
  { key: "COMPLETED", title: "Finalized" },
] as const;

interface WorkspaceTabsProps {
  jobId: string;
}

export function WorkspaceTabs({ jobId }: WorkspaceTabsProps) {
  const queryClient = useQueryClient();
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [inspectedEvidence, setInspectedEvidence] = useState<EvidenceRecordDto | null>(null);
  const [sseLog, setSseLog] = useState<Array<{ id: string; type: string; text: string; time: string }>>([]);
  const [sseConnected, setSseConnected] = useState(false);

  const jobQuery = useQuery({
    queryKey: ["job", jobId],
    queryFn: () => apiClient.getJob(jobId),
    staleTime: Infinity,
    retry: 1,
    refetchInterval: (q) => {
      const status = q.state.data?.job.status;
      if (!status || ["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"].includes(status)) return false;
      return 2000;
    },
  });

  const job: ResearchJobSummary | undefined = jobQuery.data?.job;
  const isTerminal = Boolean(job && ["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"].includes(job.status));

  useEffect(() => {
    // Hydrate buffered events if provided from serverless bundle
    const cachedEvents = queryClient.getQueryData<Array<{ eventId: string; type: string; timestamp: string; message?: string; [k: string]: unknown }>>(["job-events", jobId]);
    if (cachedEvents && cachedEvents.length > 0) {
      setSseLog(
        cachedEvents.map((data) => ({
          id: data.eventId ?? crypto.randomUUID(),
          type: data.type,
          text:
            String(
              data.message ??
                (data.type === "telegraph.purchase"
                  ? `Telegraph ${data.intentId}: ${data.status} ($${data.billedUsd ?? "0"})`
                  : data.type === "evidence.attached"
                    ? `Attached ${data.verificationStatus} evidence for ${data.metricName} (${data.dataSource})`
                    : data.type === "job.gap_recorded"
                      ? `Gap in ${data.section}: ${data.reason}`
                      : data.type),
            ),
          time: data.timestamp ?? new Date().toISOString(),
        })),
      );
      if (isTerminal) {
        setSseConnected(false);
        return;
      }
    } else {
      setSseLog([]);
    }

    if (isTerminal) return;

    const es = new EventSource(apiClient.getJobEventsUrl(jobId));
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);

    const handleEvent = (type: string) => (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data);
        const text =
          data.message ??
          (type === "telegraph.purchase"
            ? `Telegraph ${data.intentId}: ${data.status} ($${data.billedUsd ?? "0"})`
            : type === "evidence.attached"
              ? `Attached ${data.verificationStatus} evidence for ${data.metricName} (${data.dataSource})`
              : type === "job.gap_recorded"
                ? `Gap in ${data.section}: ${data.reason}`
                : type);

        setSseLog((prev) => {
          if (prev.some((p) => p.id === data.eventId)) return prev;
          return [
            ...prev.slice(-30),
            {
              id: data.eventId ?? crypto.randomUUID(),
              type,
              text,
              time: data.timestamp ?? new Date().toISOString(),
            },
          ];
        });

        void queryClient.invalidateQueries({ queryKey: ["job", jobId] });
        if (
          type === "job.state_changed" &&
          ["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"].includes(data.toStatus)
        ) {
          void queryClient.invalidateQueries({ queryKey: ["income", jobId] });
          void queryClient.invalidateQueries({ queryKey: ["evidence", jobId] });
          void queryClient.invalidateQueries({ queryKey: ["wash", jobId] });
          void queryClient.invalidateQueries({ queryKey: ["supply", jobId] });
          void queryClient.invalidateQueries({ queryKey: ["report", jobId] });
          void queryClient.invalidateQueries({ queryKey: ["telegraph-activity"] });
          es.close();
          setSseConnected(false);
        }
      } catch {
        // ignore heartbeat parse
      }
    };

    for (const evType of [
      "job.state_changed",
      "task.updated",
      "spend.checked",
      "telegraph.purchase",
      "evidence.attached",
      "job.gap_recorded",
    ]) {
      es.addEventListener(evType, handleEvent(evType));
    }

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [jobId, isTerminal, queryClient]);

  const incomeQuery = useQuery({
    queryKey: ["income", jobId],
    queryFn: () => apiClient.getIncomeStatement(jobId),
    enabled: isTerminal || Boolean(job && job.progressPercent >= 88),
    staleTime: Infinity,
    retry: 1,
  });

  const evidenceQuery = useQuery({
    queryKey: ["evidence", jobId],
    queryFn: () => apiClient.getJobEvidence(jobId),
    staleTime: Infinity,
    retry: 1,
    refetchInterval: isTerminal ? false : 3000,
  });

  const washQuery = useQuery({
    queryKey: ["wash", jobId],
    queryFn: () => apiClient.getWashActivity(jobId),
    enabled: isTerminal,
    staleTime: Infinity,
    retry: 1,
  });

  const supplyQuery = useQuery({
    queryKey: ["supply", jobId],
    queryFn: () => apiClient.getTokenSupply(jobId),
    enabled: isTerminal,
    staleTime: Infinity,
    retry: 1,
  });

  const reportQuery = useQuery({
    queryKey: ["report", jobId],
    queryFn: () => apiClient.getReport(jobId),
    enabled: isTerminal,
    staleTime: Infinity,
    retry: 1,
  });

  const telegraphActQuery = useQuery({
    queryKey: ["telegraph-activity"],
    queryFn: () => apiClient.getTelegraphActivity(),
    staleTime: 60_000,
    refetchInterval: isTerminal ? false : 3000,
  });

  const cachedJobTelegraph = queryClient.getQueryData<TelegraphActivityRow[]>(["job-telegraph", jobId]);

  if (jobQuery.isLoading || !job) {
    return (
      <Card>
        <div style={{ padding: "56px 0", textAlign: "center" }}>
          <Spin size="large" />
          <div style={{ marginTop: 12, color: "var(--liq-ink-muted)" }}>
            Loading protocol research workspace...
          </div>
        </div>
      </Card>
    );
  }

  const serverJobTelegraph = (telegraphActQuery.data?.activity ?? []).filter((r) => r.jobId === job.id);
  const jobTelegraphRows = cachedJobTelegraph && cachedJobTelegraph.length > 0 ? cachedJobTelegraph : serverJobTelegraph;
  const currentStep = Math.max(
    0,
    PIPELINE_STAGES.findIndex(
      (s) =>
        s.key ===
        (job.status === "COMPLETED_WITH_GAPS" || job.status === "FAILED" ? "COMPLETED" : job.status),
    ),
  );

  const evidenceColumns: ColumnsType<EvidenceRecordDto> = [
    {
      title: "Metric",
      dataIndex: "metricName",
      key: "metricName",
      render: (t: string) => <Text strong>{t}</Text>,
    },
    {
      title: "Observed Value",
      dataIndex: "observedValue",
      key: "observedValue",
      align: "right",
      render: (val: string | null, row) => (
        <Text className="liq-mono">
          {val ? formatFinancialValue(val, row.unit) : row.observedText ?? "UNAVAILABLE"}
        </Text>
      ),
    },
    {
      title: "Data Source",
      dataIndex: "dataSource",
      key: "dataSource",
      render: (s: string) => (
        <Text className="liq-mono" style={{ fontSize: 12 }}>
          {s}
        </Text>
      ),
    },
    {
      title: "Operator Host",
      dataIndex: "operatorHost",
      key: "operatorHost",
      render: (h: string | null) => (
        <Text type="secondary" className="liq-mono" style={{ fontSize: 12 }}>
          {h ?? "n/a"}
        </Text>
      ),
    },
    {
      title: "Status",
      dataIndex: "verificationStatus",
      key: "verificationStatus",
      render: (s: string) => <VerificationBadge status={s} />,
    },
    {
      title: "Indep. Ops",
      dataIndex: "independentCorroborationCount",
      key: "independentCorroborationCount",
      align: "center",
      render: (n: number) => <Tag className="liq-mono">{n}</Tag>,
    },
    {
      title: "Action",
      key: "inspect",
      align: "right",
      render: (_v, row) => (
        <Button variant="soft" size="sm" onClick={() => setInspectedEvidence(row)}>
          <FileSearch />
          <span>Inspect</span>
        </Button>
      ),
    },
  ];

  const telegraphColumns: ColumnsType<TelegraphActivityRow> = [
    {
      title: "Canonical Intent",
      dataIndex: "intentId",
      key: "intentId",
      render: (id: string, row) => (
        <div>
          <Text strong className="liq-mono" style={{ fontSize: 12 }}>
            {id}
          </Text>
          <div className="liq-mono" style={{ fontSize: 11, color: "var(--liq-ink-muted)" }}>
            Idem: {row.idempotencyKey.slice(0, 14)}…
          </div>
        </div>
      ),
    },
    {
      title: "Outcome",
      dataIndex: "status",
      key: "status",
      render: (s: string) => (
        <VerificationBadge
          status={s === "SUCCEEDED" ? "VERIFIED" : s === "DRY_RUN" ? "REPORTED" : s === "PARTIAL" ? "ESTIMATED" : "UNAVAILABLE"}
        />
      ),
    },
    {
      title: "HTTP",
      dataIndex: "httpStatus",
      key: "httpStatus",
      render: (code: number) => <Tag className="liq-mono">{code}</Tag>,
    },
    {
      title: "Quoted / Billed USD",
      key: "cost",
      align: "right",
      render: (_v, row) => (
        <Text className="liq-mono">
          ${Number(row.quotedUsd).toFixed(4)} / <Text strong>${Number(row.billedUsd).toFixed(4)}</Text>
        </Text>
      ),
    },
    {
      title: "Miner / Operator",
      key: "miner",
      render: (_v, row) => (
        <div>
          <Text className="liq-mono" style={{ fontSize: 12 }}>
            {row.providerSlug ?? "unassigned"}
          </Text>
          <div className="liq-mono" style={{ fontSize: 11, color: "var(--liq-ink-muted)" }}>
            {row.operatorHost ?? "n/a"}
          </div>
        </div>
      ),
    },
    {
      title: "Receipt / Status Note",
      key: "receipt",
      render: (_v, row) => (
        <Text className="liq-mono" style={{ fontSize: 11.5 }}>
          {row.receiptHash ?? row.errorMessage ?? "Unbilled"}
        </Text>
      ),
    },
  ];

  const tabItems = [
    {
      key: "income",
      label: (
        <Space size={6}>
          <BarChartOutlined />
          <span>Income Statement</span>
        </Space>
      ),
      children: (
        <IncomeStatementView
          statement={incomeQuery.data ?? { ready: false, status: job.status }}
          evidence={evidenceQuery.data?.evidence ?? []}
          onInspectEvidence={setInspectedEvidence}
        />
      ),
    },
    {
      key: "evidence",
      label: (
        <Space size={6}>
          <FileSearchOutlined />
          <span>Evidence ({evidenceQuery.data?.count ?? 0})</span>
        </Space>
      ),
      children: (
        <Card
          title="Auditable Evidence Ledger"
          extra={
            <Space size={10} wrap>
              <Text type="secondary" style={{ fontSize: 12 }}>
                Click Inspect for raw JSON &amp; receipts
              </Text>
              <Button
                variant="outline"
                size="sm"
                disabled={(evidenceQuery.data?.evidence ?? []).length === 0}
                onClick={() =>
                  apiClient.downloadEvidenceCsv(evidenceQuery.data?.evidence ?? [], job.protocol.slug)
                }
              >
                <Download />
                <span>Export CSV</span>
              </Button>
            </Space>
          }
          styles={{ body: { padding: 0 } }}
        >
          <Table<EvidenceRecordDto>
            rowKey="id"
            columns={evidenceColumns}
            dataSource={evidenceQuery.data?.evidence ?? []}
            pagination={{ pageSize: 12 }}
            scroll={{ x: "max-content" }}
            size="middle"
          />
        </Card>
      ),
    },
    {
      key: "wash",
      label: (
        <Space size={6}>
          <SafetyOutlined />
          <span>Wash Activity</span>
        </Space>
      ),
      children: washQuery.isError ? (
        <Alert type="warning" showIcon message="Wash activity details could not be reloaded from this serverless instance. Re-run the analysis to refresh." />
      ) : !washQuery.data?.ready || !washQuery.data.washActivity ? (
        <Card>
          <Spin /> <Text type="secondary">Evaluating activity-integrity signals...</Text>
        </Card>
      ) : (
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          <Card
            title={washQuery.data.washActivity.subject}
            extra={<VerificationBadge status={washQuery.data.washActivity.verificationStatus} />}
          >
            <Row gutter={[14, 14]} style={{ marginBottom: 16 }}>
              <Col xs={24} sm={12} lg={6}>
                <MagicCard style={{ height: "100%" }}>
                  <Card size="small" className="liq-magic-inner-card">
                    <Statistic title="Telegraph Verdict" value={washQuery.data.washActivity.verdict} valueStyle={{ fontSize: 18 }} />
                  </Card>
                </MagicCard>
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <MagicCard style={{ height: "100%" }}>
                  <Card size="small" className="liq-magic-inner-card">
                    <Statistic
                      title="Risk Indicator Level"
                      value={washQuery.data.washActivity.riskIndicatorLevel}
                      valueStyle={{ fontSize: 18 }}
                    />
                  </Card>
                </MagicCard>
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <MagicCard style={{ height: "100%" }}>
                  <Card size="small" className="liq-magic-inner-card">
                    <Statistic
                      title="Potential Wash Share"
                      value={
                        washQuery.data.washActivity.washVolumePct
                          ? `${Number(washQuery.data.washActivity.washVolumePct).toFixed(2)}%`
                          : "UNAVAILABLE"
                      }
                      valueStyle={{ fontSize: 18, fontFamily: "var(--font-mono), monospace" }}
                    />
                  </Card>
                </MagicCard>
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <MagicCard style={{ height: "100%" }}>
                  <Card size="small" className="liq-magic-inner-card">
                    <Statistic
                      title="24H Volume / MCap"
                      value={
                        washQuery.data.washActivity.supportingCrossChecks.volumeToMarketCap24hPct
                          ? `${Number(washQuery.data.washActivity.supportingCrossChecks.volumeToMarketCap24hPct).toFixed(2)}%`
                          : "UNAVAILABLE"
                      }
                      valueStyle={{ fontSize: 18, fontFamily: "var(--font-mono), monospace" }}
                    />
                  </Card>
                </MagicCard>
              </Col>
            </Row>

            <Paragraph>{washQuery.data.washActivity.summary}</Paragraph>

            {washQuery.data.washActivity.signals.length > 0 && (
              <List
                size="small"
                header={<span className="liq-eyebrow">OBSERVED SIGNALS &amp; CROSS-CHECKS</span>}
                bordered
                dataSource={washQuery.data.washActivity.signals}
                renderItem={(sig) => (
                  <List.Item>
                    <Space wrap>
                      <Tag color={sig.severity === "HIGH" ? "error" : sig.severity === "MODERATE" ? "warning" : "default"}>
                        {sig.severity}
                      </Tag>
                      <Text>{sig.description}</Text>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        ({sig.source})
                      </Text>
                    </Space>
                  </List.Item>
                )}
                style={{ marginBottom: 16 }}
              />
            )}

            <Alert
              type="info"
              showIcon
              message="Non-Accusatory Risk Indicator Notice"
              description={washQuery.data.washActivity.disclaimer}
            />
          </Card>
        </Space>
      ),
    },
    {
      key: "supply",
      label: (
        <Space size={6}>
          <FundOutlined />
          <span>Token Supply</span>
        </Space>
      ),
      children: !supplyQuery.data?.ready || !supplyQuery.data.reconciliation ? (
        <Card>
          <Spin /> <Text type="secondary">Reconciling Mainnet viem supply vs. Telegraph &amp; CoinGecko...</Text>
        </Card>
      ) : (
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          <Card
            title="Multi-Source Token Supply Reconciliation"
            extra={<VerificationBadge status={supplyQuery.data.reconciliation.verificationStatus} />}
          >
            <Row gutter={[14, 14]} style={{ marginBottom: 16 }}>
              <Col xs={24} md={8}>
                <MagicCard style={{ height: "100%" }}>
                  <Card size="small" className="liq-magic-inner-card">
                    <Statistic
                      title="Authoritative Total Supply"
                      value={formatFinancialValue(supplyQuery.data.reconciliation.authoritativeTotalSupply, "TOKENS")}
                      valueStyle={{ fontFamily: "var(--font-mono), monospace", fontSize: 22 }}
                    />
                    <Text type="success" style={{ fontSize: 12 }}>
                      {supplyQuery.data.reconciliation.authoritativeSource}
                    </Text>
                  </Card>
                </MagicCard>
              </Col>
              <Col xs={24} md={8}>
                <MagicCard style={{ height: "100%" }}>
                  <Card size="small" className="liq-magic-inner-card">
                    <Statistic
                      title="Circulating Supply (REPORTED)"
                      value={formatFinancialValue(supplyQuery.data.reconciliation.circulatingSupply, "TOKENS")}
                      valueStyle={{ fontFamily: "var(--font-mono), monospace", fontSize: 22 }}
                    />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {supplyQuery.data.reconciliation.circulatingSupplyRatioPct
                        ? `${Number(supplyQuery.data.reconciliation.circulatingSupplyRatioPct).toFixed(2)}% of total`
                        : "Unavailable"}
                    </Text>
                  </Card>
                </MagicCard>
              </Col>
              <Col xs={24} md={8}>
                <MagicCard style={{ height: "100%" }}>
                  <Card size="small" className="liq-magic-inner-card">
                    <Statistic
                      title="Contract Architecture"
                      value={
                        supplyQuery.data.reconciliation.isProxy
                          ? `Proxy (${supplyQuery.data.reconciliation.proxyStandard})`
                          : "Non-Proxy ERC-20"
                      }
                      valueStyle={{ fontSize: 17 }}
                    />
                    <Text type="secondary" className="liq-mono" style={{ fontSize: 11.5 }}>
                      Decimals: {supplyQuery.data.reconciliation.decimals ?? "n/a"} | Block #
                      {supplyQuery.data.pinnedMainnetBlock ?? "latest"}
                    </Text>
                  </Card>
                </MagicCard>
              </Col>
            </Row>

            {supplyQuery.data.reconciliation.discrepancies.length > 0 && (
              <Space direction="vertical" size={10} style={{ width: "100%" }}>
                <span className="liq-eyebrow">CROSS-SOURCE CONTRADICTION CHECKS</span>
                {supplyQuery.data.reconciliation.discrepancies.map((d, idx) => (
                  <Alert
                    key={idx}
                    showIcon
                    type={d.severity === "CONTRADICTION" ? "error" : d.severity === "MINOR_VARIANCE" ? "warning" : "success"}
                    message={`${d.severity} • Δ ${Number(d.deviationPct).toFixed(2)}% — ${d.comparedSource}`}
                    description={d.explanation}
                  />
                ))}
              </Space>
            )}
          </Card>
        </Space>
      ),
    },
    {
      key: "telegraph",
      label: (
        <Space size={6}>
          <AuditOutlined />
          <span>Telegraph Receipts ({jobTelegraphRows.length})</span>
        </Space>
      ),
      children: (
        <Card
          title="Ethereum Sepolia Escrow Requests & Receipts (eip155:11155111)"
          styles={{ body: { padding: 0 } }}
        >
          {jobTelegraphRows.length === 0 ? (
            <div style={{ padding: 32 }}>
              <Empty description="No Telegraph requests recorded for this job yet." />
            </div>
          ) : (
            <Table<TelegraphActivityRow>
              rowKey="id"
              columns={telegraphColumns}
              dataSource={jobTelegraphRows}
              pagination={false}
              scroll={{ x: "max-content" }}
              size="middle"
            />
          )}
        </Card>
      ),
    },
    {
      key: "report",
      label: (
        <Space size={6}>
          <FileTextOutlined />
          <span>Report &amp; PDF</span>
        </Space>
      ),
      children: reportQuery.isError ? (
        <Alert type="warning" showIcon message="Report could not be reloaded from this serverless instance. Re-run the analysis to refresh." />
      ) : !reportQuery.data?.ready || !reportQuery.data.report ? (
        <Card>
          <Spin /> <Text type="secondary">Compiling institutional research report...</Text>
        </Card>
      ) : (
        <Card
          title={reportQuery.data.report.title}
          extra={
            <Space size={8} wrap>
              <Button
                variant="outline"
                size="sm"
                disabled={!incomeQuery.data?.ready}
                onClick={() =>
                  incomeQuery.data && apiClient.downloadIncomeStatementCsv(incomeQuery.data, job.protocol.slug)
                }
              >
                <Download />
                <span>CSV</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  apiClient.downloadAuditBundleJson(
                    {
                      exportedAt: new Date().toISOString(),
                      job,
                      incomeStatement: incomeQuery.data ?? null,
                      evidence: evidenceQuery.data?.evidence ?? [],
                      washActivity: washQuery.data?.washActivity ?? null,
                      tokenSupply: supplyQuery.data ?? null,
                      telegraphActivity: jobTelegraphRows,
                      report: reportQuery.data?.report ?? null,
                    },
                    job.protocol.slug,
                  )
                }
              >
                <Download />
                <span>JSON</span>
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={() => reportQuery.data?.report && void apiClient.downloadReportPdf(reportQuery.data.report)}
              >
                <Download />
                <span>Export PDF</span>
              </Button>
            </Space>
          }
        >
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            <Alert
              type="info"
              message="Executive Summary"
              description={reportQuery.data.report.executiveSummary}
            />
            <Descriptions bordered size="small" column={isMobile ? 1 : 2}>
              <Descriptions.Item label="Gross Fees (30D)">
                <Text strong className="liq-mono">
                  {reportQuery.data.report.revenueBreakdown.grossFees30d}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="Net Revenue (30D)">
                <Text strong className="liq-mono">
                  {reportQuery.data.report.revenueBreakdown.netRevenue30d}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="Take Rate">
                <Text strong className="liq-mono">
                  {reportQuery.data.report.revenueBreakdown.takeRatePct}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="30D Growth">
                <Text strong className="liq-mono">
                  {reportQuery.data.report.revenueBreakdown.growth30dPct}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="Research Conclusion" span={2}>
                {reportQuery.data.report.conclusion}
              </Descriptions.Item>
            </Descriptions>
          </Space>
        </Card>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={18} style={{ width: "100%" }}>
      {/* Research Job Header & Live SSE Pipeline Card */}
      <MagicCard radius={16} gradientSize={320}>
      <Card className="liq-magic-inner-card">
        <Row gutter={[16, 16]} align="middle" justify="space-between" style={{ marginBottom: 16 }}>
          <Col xs={24} lg={16}>
            <Space wrap size={8} style={{ marginBottom: 4 }}>
              <span className="liq-eyebrow">PROTOCOL RESEARCH WORKSPACE</span>
              <Tag className="liq-mono">Job #{job.id.slice(0, 8)}</Tag>
              {sseConnected && (
                <Tag color="success" icon={<ThunderboltOutlined />} className="liq-mono">
                  SSE LIVE
                </Tag>
              )}
            </Space>
            <Title level={3} style={{ margin: "2px 0 4px", letterSpacing: "-0.02em" }}>
              {job.protocol.name}{" "}
              <Text type="secondary" style={{ fontWeight: 500 }}>
                ({job.protocol.tokenSymbol})
              </Text>
            </Title>
            <Text type="secondary" className="liq-mono" style={{ fontSize: 12, wordBreak: "break-all" }}>
              Contract: {job.protocol.tokenAddress}
              {job.pinnedMainnetBlock ? `  •  Mainnet Block #${job.pinnedMainnetBlock}` : ""}
            </Text>
          </Col>

          <Col xs={24} lg={8} style={{ textAlign: isMobile ? "left" : "right" }}>
            <Space direction="vertical" size={6} align={isMobile ? "start" : "end"} style={{ width: "100%" }}>
              <JobStatusBadge status={job.status} />
              <Text className="liq-mono" style={{ fontSize: 12 }}>
                Sepolia Spend: <Text strong>${Number(job.totalSpentUsd).toFixed(4)}</Text> / $
                {Number(job.budgetCapUsd).toFixed(2)} ({job.telegraphCallsUsed}/{job.maxTelegraphCalls} calls)
              </Text>
              <Progress
                percent={job.progressPercent}
                size="small"
                status={
                  job.status === "FAILED"
                    ? "exception"
                    : job.status === "COMPLETED"
                      ? "success"
                      : "active"
                }
                style={{ width: isMobile ? "100%" : 220, margin: 0 }}
              />
            </Space>
          </Col>
        </Row>

        <Steps
          size="small"
          responsive
          current={currentStep}
          status={job.status === "FAILED" ? "error" : isTerminal ? "finish" : "process"}
          items={PIPELINE_STAGES.map((s) => ({
            title:
              s.key === "COMPLETED" && job.status === "COMPLETED_WITH_GAPS"
                ? "Done (Gaps)"
                : s.key === "COMPLETED" && job.status === "FAILED"
                  ? "Failed"
                  : s.title,
          }))}
          style={{ marginBottom: 18 }}
        />

        <Row gutter={[14, 14]}>
          <Col xs={24} lg={12}>
            <Card
              size="small"
              title={<span className="liq-eyebrow">AUTONOMOUS SUB-TASK PLAN ({job.tasks.length})</span>}
              styles={{ body: { maxHeight: 200, overflowY: "auto", padding: "8px 14px" } }}
            >
              <List
                size="small"
                dataSource={job.tasks}
                renderItem={(t) => (
                  <List.Item style={{ paddingBlock: 7 }}>
                    <Space align="start" size={8}>
                      {t.status === "SUCCEEDED" ? (
                        <CheckCircleOutlined style={{ color: "#059669", marginTop: 3 }} />
                      ) : t.status === "FAILED" ? (
                        <CloseCircleOutlined style={{ color: "#e11d48", marginTop: 3 }} />
                      ) : t.status === "SKIPPED" || t.status === "PARTIAL" ? (
                        <ExclamationCircleOutlined style={{ color: "#d97706", marginTop: 3 }} />
                      ) : (
                        <ClockCircleOutlined style={{ color: "#2563eb", marginTop: 3 }} />
                      )}
                      <div>
                        <Text strong style={{ fontSize: 12.5 }}>
                          {t.label}
                        </Text>
                        {t.message && (
                          <div style={{ fontSize: 11.5, color: "var(--liq-ink-muted)" }}>{t.message}</div>
                        )}
                      </div>
                    </Space>
                  </List.Item>
                )}
              />
            </Card>
          </Col>

          <Col xs={24} lg={12}>
            <Card
              size="small"
              title={<span className="liq-eyebrow">LIVE TELEMETRY STREAM (SSE + POLLING)</span>}
              styles={{ body: { maxHeight: 200, overflowY: "auto", padding: "10px 14px" } }}
            >
              <div className="liq-mono" style={{ fontSize: 11.5, lineHeight: 1.6 }}>
                {sseLog.length === 0 ? (
                  <Text type="secondary">{job.currentStageMessage}</Text>
                ) : (
                  sseLog.map((e) => (
                    <div key={e.id}>
                      <Text type="secondary">{e.time.slice(11, 19)} </Text>
                      <Badge status="processing" />{" "}
                      <Text strong style={{ color: "var(--green)" }}>
                        [{e.type}]{" "}
                      </Text>
                      <Text>{e.text}</Text>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </Col>
        </Row>

        {job.gaps.length > 0 && (
          <Alert
            style={{ marginTop: 16 }}
            type="warning"
            showIcon
            message={`Graceful Degradation — ${job.gaps.length} Disclosed Intelligence Gap(s)`}
            description={
              <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 12.5 }}>
                {job.gaps.map((g, i) => (
                  <li key={i}>
                    <strong>{g.section}</strong>
                    {g.intentId ? ` (${g.intentId})` : ""}: {g.reason}
                  </li>
                ))}
              </ul>
            }
          />
        )}
      </Card>
      </MagicCard>

      {/* Main Workspace Tabs */}
      <Tabs defaultActiveKey="income" size="large" items={tabItems} />

      {/* Slide-Over Evidence Inspector Drawer */}
      <EvidenceDrawer record={inspectedEvidence} onClose={() => setInspectedEvidence(null)} />
    </Space>
  );
}
