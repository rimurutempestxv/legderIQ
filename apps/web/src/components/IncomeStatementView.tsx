"use client";

import { useState } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Alert, Card, Col, Empty, Row, Segmented, Space, Spin, Statistic, Table, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import { FileSearchOutlined, InfoCircleOutlined } from "@ant-design/icons";
import { Download, FileSearch } from "lucide-react";
import { Button } from "@/components/ui/icon-button-utils/button";
import { MagicCard } from "@/registry/magicui/magic-card";
import {
  apiClient,
  formatFinancialValue,
  type EvidenceRecordDto,
  type IncomeMetricDto,
  type IncomeStatementResponse,
} from "@/lib/api";
import { VerificationBadge } from "./StatusBadge";
import { useLedgerTheme } from "./Providers";

const { Text, Title } = Typography;

interface IncomeStatementViewProps {
  statement: IncomeStatementResponse;
  evidence: EvidenceRecordDto[];
  onInspectEvidence: (record: EvidenceRecordDto) => void;
}

export function IncomeStatementView({
  statement,
  evidence,
  onInspectEvidence,
}: IncomeStatementViewProps) {
  const { mode } = useLedgerTheme();
  const isDark = mode === "dark";
  const [granularity, setGranularity] = useState<"daily" | "weekly" | "monthly">("daily");

  if (!statement.ready || !statement.metrics) {
    return (
      <Card>
        <div style={{ padding: "48px 0", textAlign: "center" }}>
          <Spin size="large" />
          <div style={{ marginTop: 14, color: "var(--liq-ink-muted)" }}>
            Computing deterministic decimal.js Token Income Statement...
          </div>
        </div>
      </Card>
    );
  }

  const byKey = new Map(statement.metrics.map((m) => [m.metricKey, m]));
  const evidenceById = new Map(evidence.map((e) => [e.id, e]));

  const findEvidenceForMetric = (m?: IncomeMetricDto): EvidenceRecordDto | null => {
    if (!m) return null;
    for (const id of m.evidenceIds) {
      const found = evidenceById.get(id);
      if (found) return found;
    }
    return evidence.find((e) => e.metricKey === m.metricKey) ?? null;
  };

  const kpiCards = [
    byKey.get("gross_protocol_fees_30d"),
    byKey.get("net_protocol_revenue_30d"),
    byKey.get("protocol_take_rate_pct"),
    byKey.get("evidence_confidence_score"),
  ].filter(Boolean) as IncomeMetricDto[];

  const rawSeries = statement.series?.[granularity] ?? [];
  const chartData = rawSeries.map((r) => ({
    period: r.periodKey,
    grossFees: r.grossFeesUsd ? Number(r.grossFeesUsd) : 0,
    netRevenue: r.netRevenueUsd ? Number(r.netRevenueUsd) : 0,
  }));

  const columns: ColumnsType<IncomeMetricDto> = [
    {
      title: "Financial Metric",
      dataIndex: "metricLabel",
      key: "metricLabel",
      width: 280,
      render: (_text, row) => (
        <div>
          <Text strong>{row.metricLabel}</Text>
          <div style={{ fontSize: 12, color: "var(--liq-ink-muted)", marginTop: 2 }}>{row.definition}</div>
        </div>
      ),
    },
    {
      title: "Observed / Derived Value",
      dataIndex: "value",
      key: "value",
      align: "right",
      width: 170,
      sorter: (a, b) => Number(a.value ?? -Infinity) - Number(b.value ?? -Infinity),
      render: (val: string | null, row) => (
        <Text
          strong
          className="liq-mono"
          style={{ fontSize: 14, color: val ? undefined : "var(--liq-ink-muted)" }}
        >
          {formatFinancialValue(val, row.unit)}
        </Text>
      ),
    },
    {
      title: "Status",
      dataIndex: "verificationStatus",
      key: "verificationStatus",
      width: 135,
      filters: [
        { text: "VERIFIED", value: "VERIFIED" },
        { text: "REPORTED", value: "REPORTED" },
        { text: "ESTIMATED", value: "ESTIMATED" },
        { text: "RISK_SIGNAL", value: "RISK_SIGNAL" },
        { text: "UNAVAILABLE", value: "UNAVAILABLE" },
      ],
      onFilter: (value, row) => row.verificationStatus === value,
      render: (status: string) => <VerificationBadge status={status} />,
    },
    {
      title: "Source Class",
      dataIndex: "sourceClassification",
      key: "sourceClassification",
      width: 130,
      render: (s: string) => (
        <Text className="liq-mono" style={{ fontSize: 12 }}>
          {s}
        </Text>
      ),
    },
    {
      title: "Window",
      dataIndex: "windowType",
      key: "windowType",
      width: 130,
      render: (w: string) => (
        <Text type="secondary" className="liq-mono" style={{ fontSize: 11.5 }}>
          {w}
        </Text>
      ),
    },
    {
      title: "Evidence",
      key: "evidence",
      align: "right",
      width: 120,
      render: (_v, row) => {
        const ev = findEvidenceForMetric(row);
        return ev ? (
          <Button
            variant="soft"
            size="sm"
            onClick={() => onInspectEvidence(ev)}
          >
            <FileSearch />
            <span>Inspect</span>
          </Button>
        ) : (
          <Text type="secondary" style={{ fontSize: 12 }}>
            —
          </Text>
        );
      },
    },
  ];

  return (
    <Space direction="vertical" size={18} style={{ width: "100%" }}>
      {/* Responsive 4-Up KPI Row */}
      <Row gutter={[14, 14]}>
        {kpiCards.map((kpi) => {
          const ev = findEvidenceForMetric(kpi);
          return (
            <Col xs={24} sm={12} xl={6} key={kpi.metricKey}>
              <MagicCard
                gradientColor={isDark ? "#262626" : "#D9D9D955"}
                className={ev ? "liq-magic-clickable" : undefined}
                onClick={() => ev && onInspectEvidence(ev)}
                style={{ height: "100%" }}
              >
                <Card
                  size="small"
                  className="liq-magic-inner-card"
                  style={{ height: "100%" }}
                >
                  <Space direction="vertical" size={8} style={{ width: "100%" }}>
                    <span className="liq-eyebrow">{kpi.metricLabel}</span>
                    <Statistic
                      value={formatFinancialValue(kpi.value, kpi.unit)}
                      valueStyle={{
                        fontFamily: "var(--font-mono), monospace",
                        fontVariantNumeric: "tabular-nums",
                        fontSize: 26,
                        fontWeight: 700,
                        letterSpacing: "-0.02em",
                        color: kpi.value ? undefined : "var(--liq-ink-muted)",
                      }}
                    />
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <VerificationBadge status={kpi.verificationStatus} />
                      {ev && (
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          <FileSearchOutlined /> Proof
                        </Text>
                      )}
                    </div>
                  </Space>
                </Card>
              </MagicCard>
            </Col>
          );
        })}
      </Row>

      {/* Revenue vs Gross Fees Time-Series Chart */}
      <MagicCard radius={16} gradientSize={280}>
      <Card
        className="liq-magic-inner-card"
        title={
          <div>
            <div className="liq-eyebrow">HISTORICAL REVENUE &amp; GROSS FEES ({statement.protocolName})</div>
            <Title level={5} style={{ margin: "2px 0 0" }}>
              Gross Protocol Fees vs. Net Protocol Revenue (USD)
            </Title>
          </div>
        }
        extra={
          <Segmented
            value={granularity}
            onChange={(val) => setGranularity(val as "daily" | "weekly" | "monthly")}
            options={[
              { label: "Daily", value: "daily" },
              { label: "Weekly", value: "weekly" },
              { label: "Monthly", value: "monthly" },
            ]}
          />
        }
      >
        {chartData.length > 0 ? (
          <div style={{ width: "100%", height: 310 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="liqGrossFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={isDark ? "#e7e7e2" : "#141413"} stopOpacity={0.22} />
                    <stop offset="95%" stopColor={isDark ? "#e7e7e2" : "#141413"} stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="liqNetFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={isDark ? "#34d399" : "#15803d"} stopOpacity={0.3} />
                    <stop offset="95%" stopColor={isDark ? "#34d399" : "#15803d"} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "rgba(255,255,255,0.08)" : "rgba(20,20,19,0.08)"} />
                <XAxis
                  dataKey="period"
                  tick={{ fontSize: 11, fill: isDark ? "#a6a6a0" : "#787872" }}
                  minTickGap={26}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: isDark ? "#a6a6a0" : "#787872" }}
                  tickFormatter={(v: number) =>
                    v >= 1_000_000
                      ? `$${(v / 1_000_000).toFixed(1)}M`
                      : v >= 1_000
                        ? `$${(v / 1_000).toFixed(0)}k`
                        : `$${v}`
                  }
                />
                <RechartsTooltip
                  contentStyle={{
                    borderRadius: 12,
                    background: isDark ? "#191918" : "#ffffff",
                    border: `1px solid ${isDark ? "rgba(255,255,255,0.1)" : "rgba(20,20,19,0.09)"}`,
                    color: isDark ? "#f5f5f3" : "#141413",
                    fontSize: 12.5,
                  }}
                  formatter={(val: unknown, name: string) => [
                    `$${Number(val ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`,
                    name === "grossFees" ? "Gross Protocol Fees" : "Net Protocol Revenue",
                  ]}
                />
                <Legend
                  formatter={(value) =>
                    value === "grossFees" ? "Gross Protocol Fees (REPORTED)" : "Net Protocol Revenue (REPORTED)"
                  }
                />
                <Area
                  type="monotone"
                  dataKey="grossFees"
                  stroke={isDark ? "#e7e7e2" : "#141413"}
                  strokeWidth={2}
                  fill="url(#liqGrossFill)"
                />
                <Area
                  type="monotone"
                  dataKey="netRevenue"
                  stroke={isDark ? "#34d399" : "#15803d"}
                  strokeWidth={2}
                  fill="url(#liqNetFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <Empty description="No DefiLlama historical fee/revenue series available for this protocol." />
        )}
      </Card>
      </MagicCard>

      {/* Sortable, Filterable Institutional Accounting Table with Expandable Formula Rows */}
      <MagicCard radius={16} gradientSize={300}>
      <Card
        className="liq-magic-inner-card"
        title={
          <div>
            <div className="liq-eyebrow">DETERMINISTIC DECIMAL.JS INCOME STATEMENT</div>
            <Title level={5} style={{ margin: "2px 0 0" }}>
              Protocol Financial Ledger &amp; Accounting Methodology
            </Title>
          </div>
        }
        extra={
          <Space size={10} wrap>
            <Text type="secondary" style={{ fontSize: 12 }}>
              <InfoCircleOutlined /> Expand any row for exact formula &amp; assumptions
            </Text>
            <Button
              variant="outline"
              size="sm"
              onClick={() => apiClient.downloadIncomeStatementCsv(statement, statement.protocolName ?? "protocol")}
            >
              <Download />
              <span>Export CSV</span>
            </Button>
          </Space>
        }
        styles={{ body: { padding: 0 } }}
      >
        <Table<IncomeMetricDto>
          rowKey="metricKey"
          columns={columns}
          dataSource={statement.metrics}
          pagination={false}
          size="middle"
          scroll={{ x: "max-content" }}
          expandable={{
            expandedRowRender: (row) => (
              <Space direction="vertical" size={4} style={{ width: "100%", paddingInline: 8 }}>
                <div>
                  <Text strong>Formula: </Text>
                  <Text code className="liq-mono">
                    {row.formula}
                  </Text>
                </div>
                {row.assumptions && (
                  <div>
                    <Text strong>Assumptions: </Text>
                    <Text type="secondary">{row.assumptions}</Text>
                  </div>
                )}
                {row.limitations && (
                  <div>
                    <Text strong>Limitations: </Text>
                    <Text type="warning">{row.limitations}</Text>
                  </div>
                )}
              </Space>
            ),
          }}
        />
      </Card>
      </MagicCard>

      {statement.accountingDisclosures && statement.accountingDisclosures.length > 0 && (
        <Alert
          type="info"
          showIcon
          message="Mandatory Accounting Disclosures"
          description={
            <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
              {statement.accountingDisclosures.map((d, idx) => (
                <li key={idx}>{d}</li>
              ))}
            </ul>
          }
        />
      )}
    </Space>
  );
}
