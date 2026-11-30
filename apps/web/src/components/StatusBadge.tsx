"use client";

import { Badge, Tag } from "antd";
import {
  CheckCircleOutlined,
  CloudOutlined,
  ExclamationCircleOutlined,
  FunctionOutlined,
  MinusCircleOutlined,
} from "@ant-design/icons";

export function VerificationBadge({ status }: { status: string }) {
  switch (status) {
    case "VERIFIED":
      return (
        <Tag
          color="success"
          icon={<CheckCircleOutlined />}
          className="liq-mono"
          style={{ marginInlineEnd: 0, fontWeight: 600, fontSize: 11, borderRadius: 6 }}
        >
          VERIFIED
        </Tag>
      );
    case "REPORTED":
      return (
        <Tag
          icon={<CloudOutlined />}
          className="liq-mono"
          style={{
            marginInlineEnd: 0,
            fontWeight: 600,
            fontSize: 11,
            borderRadius: 6,
            background: "var(--hover)",
            color: "var(--ink)",
            borderColor: "var(--line-strong)",
          }}
        >
          REPORTED
        </Tag>
      );
    case "ESTIMATED":
      return (
        <Tag
          color="warning"
          icon={<FunctionOutlined />}
          className="liq-mono"
          style={{ marginInlineEnd: 0, fontWeight: 600, fontSize: 11, borderRadius: 6 }}
        >
          ESTIMATED
        </Tag>
      );
    case "RISK_SIGNAL":
      return (
        <Tag
          color="error"
          icon={<ExclamationCircleOutlined />}
          className="liq-mono"
          style={{ marginInlineEnd: 0, fontWeight: 600, fontSize: 11, borderRadius: 6 }}
        >
          RISK SIGNAL
        </Tag>
      );
    default:
      return (
        <Tag
          color="default"
          icon={<MinusCircleOutlined />}
          className="liq-mono"
          style={{ marginInlineEnd: 0, fontWeight: 600, fontSize: 11, borderRadius: 6 }}
        >
          {status || "UNAVAILABLE"}
        </Tag>
      );
  }
}

export function JobStatusBadge({ status }: { status: string }) {
  const isRunning = [
    "QUEUED",
    "PLANNING",
    "PURCHASING_INTELLIGENCE",
    "NORMALIZING",
    "CALCULATING",
  ].includes(status);

  const badgeStatus =
    status === "COMPLETED"
      ? "success"
      : status === "COMPLETED_WITH_GAPS"
        ? "warning"
        : status === "FAILED"
          ? "error"
          : "processing";

  const tagColor =
    status === "COMPLETED"
      ? "success"
      : status === "COMPLETED_WITH_GAPS"
        ? "warning"
        : status === "FAILED"
          ? "error"
          : "processing";

  return (
    <Tag
      color={tagColor}
      className="liq-mono"
      style={{
        marginInlineEnd: 0,
        fontWeight: 600,
        fontSize: 11,
        borderRadius: 9999,
        paddingInline: 10,
      }}
    >
      <Badge status={isRunning ? "processing" : badgeStatus} style={{ marginRight: 6 }} />
      {status.replace(/_/g, " ")}
    </Tag>
  );
}
