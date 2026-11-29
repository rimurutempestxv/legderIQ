"use client";

import { Alert, Card, Descriptions, Drawer, Grid, Space, Statistic, Typography } from "antd";
import { FileSearchOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import type { EvidenceRecordDto } from "@/lib/api";
import { VerificationBadge } from "./StatusBadge";

const { Text, Title } = Typography;

interface EvidenceDrawerProps {
  record: EvidenceRecordDto | null;
  onClose: () => void;
}

export function EvidenceDrawer({ record, onClose }: EvidenceDrawerProps) {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;

  return (
    <Drawer
      open={Boolean(record)}
      onClose={onClose}
      width={isMobile ? "100%" : 600}
      title={
        <Space direction="vertical" size={2}>
          <span className="liq-eyebrow">EVIDENCE CENTRE INSPECTOR</span>
          <Title level={5} style={{ margin: 0 }}>
            {record?.metricName ?? "Evidence Record"}
          </Title>
        </Space>
      }
    >
      {record && (
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          <Card size="small">
            <Space direction="vertical" size={8} style={{ width: "100%" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <VerificationBadge status={record.verificationStatus} />
                <Text type="secondary" className="liq-mono" style={{ fontSize: 12 }}>
                  Confidence: {record.confidenceLevel}
                  {record.confidenceScore ? ` (${(Number(record.confidenceScore) * 100).toFixed(0)}%)` : ""}
                </Text>
              </div>
              <Statistic
                value={record.observedValue ?? record.observedText ?? "UNAVAILABLE"}
                suffix={
                  <Text type="secondary" style={{ fontSize: 13 }}>
                    {record.currency ?? record.unit}
                  </Text>
                }
                valueStyle={{
                  fontFamily: "var(--font-mono), monospace",
                  fontVariantNumeric: "tabular-nums",
                  fontWeight: 600,
                  fontSize: 26,
                }}
              />
              {record.observedText && record.observedValue && (
                <Text type="secondary" className="liq-mono" style={{ fontSize: 12 }}>
                  {record.observedText}
                </Text>
              )}
            </Space>
          </Card>

          <Descriptions
            bordered
            size="small"
            column={1}
            labelStyle={{ width: 185, fontFamily: "var(--font-mono), monospace", fontSize: 11.5 }}
          >
            <Descriptions.Item label="DATA SOURCE">{record.dataSource}</Descriptions.Item>
            <Descriptions.Item label="OPERATOR HOST">
              <Text copyable={Boolean(record.operatorHost)} className="liq-mono" style={{ fontSize: 12 }}>
                {record.operatorHost ?? "n/a"}
              </Text>
            </Descriptions.Item>
            <Descriptions.Item label="TELEGRAPH INTENT">
              <Text className="liq-mono" style={{ fontSize: 12 }}>
                {record.telegraphIntent ?? "Direct Mainnet RPC / Public Baseline"}
              </Text>
            </Descriptions.Item>
            <Descriptions.Item label="INDEP. OPERATORS">
              <Space>
                <SafetyCertificateOutlined style={{ color: "#059669" }} />
                <Text strong>{record.independentCorroborationCount}</Text>
                <Text type="secondary">distinct operator host(s)</Text>
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label="RECEIPT / PROOF REF">
              <Text copyable={Boolean(record.receiptRef)} className="liq-mono" style={{ fontSize: 12, wordBreak: "break-all" }}>
                {record.receiptRef ?? "n/a"}
              </Text>
            </Descriptions.Item>
            <Descriptions.Item label="OBSERVED (UTC)">
              <Text className="liq-mono" style={{ fontSize: 12 }}>
                {new Date(record.requestedAt).toISOString()}
              </Text>
            </Descriptions.Item>
          </Descriptions>

          {record.limitations && (
            <Alert
              type="warning"
              showIcon
              message="Methodology & Limitations"
              description={record.limitations}
            />
          )}

          <div>
            <Space style={{ marginBottom: 8 }}>
              <FileSearchOutlined />
              <span className="liq-eyebrow">RAW PRESERVED SNAPSHOT (UNMODIFIED)</span>
            </Space>
            <pre className="liq-code-block">{JSON.stringify(record.rawSnapshot ?? {}, null, 2)}</pre>
          </div>
        </Space>
      )}
    </Drawer>
  );
}
