"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert, Card, Col, Collapse, Input, Row, Segmented, Space, Tag, Typography } from "antd";
import {
  AlertTriangle,
  CheckCircle2,
  Flame,
  Info,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/icon-button-utils/button";
import { MagicCard } from "@/registry/magicui/magic-card";
import { apiClient, type ToolkitRunResponse } from "@/lib/api";

const { Paragraph, Text, Title } = Typography;

type ChainOpt = "ethereum" | "arbitrum" | "polygon" | "base";

const SANCTIONS_PRESETS = [
  { label: "UNI Token (0x1f98…)", value: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984" },
  { label: "Vitalik Buterin", value: "Vitalik Buterin" },
  { label: "Tornado Cash (OFAC Test)", value: "Tornado Cash" },
];

const FRAUD_PRESETS = [
  { label: "Uniswap v3 Router", value: "Uniswap v3 Universal Router 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45" },
  { label: "Address Poisoning Pattern", value: "Zero-value USDT spoof transfer from lookalike address 0x000000000000000000000000000000000000dead" },
];

const TX_PRESETS: Array<{ label: string; chain: ChainOpt; hash: string }> = [
  {
    label: "Ethereum Genesis Vitalik Tx",
    chain: "ethereum",
    hash: "0x5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060",
  },
];

function SeverityIcon({ severity }: { severity: ToolkitRunResponse["severity"] }) {
  if (severity === "safe") return <CheckCircle2 size={17} style={{ color: "#15803d", flexShrink: 0 }} />;
  if (severity === "danger") return <ShieldAlert size={17} style={{ color: "#dc2626", flexShrink: 0 }} />;
  if (severity === "caution") return <AlertTriangle size={17} style={{ color: "#d97706", flexShrink: 0 }} />;
  return <Info size={17} style={{ color: "#2563eb", flexShrink: 0 }} />;
}

function ToolkitResultBox({ result }: { result: ToolkitRunResponse }) {
  const alertType =
    result.severity === "safe"
      ? "success"
      : result.severity === "danger"
        ? "error"
        : result.severity === "caution"
          ? "warning"
          : "info";

  const dataEntries = Object.entries(result.data).filter(
    ([, val]) => val !== null && val !== undefined && val !== "" && (!Array.isArray(val) || val.length > 0),
  );

  return (
    <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
      <Alert
        type={alertType}
        showIcon
        icon={<SeverityIcon severity={result.severity} />}
        message={<Text strong>{result.headline}</Text>}
        description={
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
            <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>{result.plainEnglish}</div>
            {dataEntries.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {dataEntries.slice(0, 6).map(([k, v]) => {
                  const display = Array.isArray(v)
                    ? v.slice(0, 3).join(", ")
                    : typeof v === "string" && v.length > 26 && v.startsWith("0x")
                      ? `${v.slice(0, 8)}…${v.slice(-6)}`
                      : String(v);
                  return (
                    <Tag key={k} className="liq-mono" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                      {k}: <strong>{display}</strong>
                    </Tag>
                  );
                })}
              </div>
            )}
          </div>
        }
      />

      <Collapse
        size="small"
        ghost
        items={[
          {
            key: "receipt",
            label: (
              <span className="liq-mono" style={{ fontSize: 11, color: "var(--liq-ink-muted)" }}>
                Telegraph Receipt · Miner: <strong>{result.receipt.minerSlug ?? "routed"}</strong> ·{" "}
                ${Number(result.receipt.billedUsd).toFixed(4)} Sepolia
              </span>
            ),
            children: (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 11.5 }}>
                <div className="liq-mono">
                  <strong>Intent:</strong> {result.intentId}
                </div>
                <div className="liq-mono">
                  <strong>Operator Host:</strong> {result.receipt.operatorHost}
                </div>
                <div className="liq-mono" style={{ wordBreak: "break-all" }}>
                  <strong>Receipt Hash:</strong> {result.receipt.receiptHash ?? "n/a"}
                </div>
                <div style={{ color: "var(--liq-ink-muted)", fontSize: 11.5 }}>{result.disclaimer}</div>
                <pre
                  className="liq-mono"
                  style={{
                    margin: "4px 0 0",
                    padding: 10,
                    borderRadius: 10,
                    fontSize: 10.5,
                    maxHeight: 170,
                    overflow: "auto",
                    background: "rgba(127,127,127,0.08)",
                  }}
                >
                  {JSON.stringify(result.rawResponse, null, 2)}
                </pre>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}

export function CryptoToolkitView() {
  const queryClient = useQueryClient();

  const [sanctionsInput, setSanctionsInput] = useState(SANCTIONS_PRESETS[0]!.value);
  const [sanctionsResult, setSanctionsResult] = useState<ToolkitRunResponse | null>(null);
  const [sanctionsErr, setSanctionsErr] = useState<string | null>(null);

  const [fraudInput, setFraudInput] = useState(FRAUD_PRESETS[0]!.value);
  const [fraudResult, setFraudResult] = useState<ToolkitRunResponse | null>(null);
  const [fraudErr, setFraudErr] = useState<string | null>(null);

  const [txHash, setTxHash] = useState(TX_PRESETS[0]!.hash);
  const [txChain, setTxChain] = useState<ChainOpt>("ethereum");
  const [txResult, setTxResult] = useState<ToolkitRunResponse | null>(null);
  const [txErr, setTxErr] = useState<string | null>(null);

  const [gasChain, setGasChain] = useState<ChainOpt>("ethereum");
  const [gasResult, setGasResult] = useState<ToolkitRunResponse | null>(null);
  const [gasErr, setGasErr] = useState<string | null>(null);

  const runTool = useMutation({
    mutationFn: apiClient.runToolkitTool,
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
      if (data.tool === "sanctions") {
        setSanctionsErr(null);
        setSanctionsResult(data);
      } else if (data.tool === "fraud") {
        setFraudErr(null);
        setFraudResult(data);
      } else if (data.tool === "tx_lookup") {
        setTxErr(null);
        setTxResult(data);
      } else if (data.tool === "gas") {
        setGasErr(null);
        setGasResult(data);
      }
    },
    onError: (err, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
      const msg = err instanceof Error ? err.message : "Tool query failed.";
      if (vars.tool === "sanctions") setSanctionsErr(msg);
      else if (vars.tool === "fraud") setFraudErr(msg);
      else if (vars.tool === "tx_lookup") setTxErr(msg);
      else if (vars.tool === "gas") setGasErr(msg);
    },
  });

  const isRunning = (tool: ToolkitRunResponse["tool"]) =>
    runTool.isPending && runTool.variables?.tool === tool;

  return (
    <Space direction="vertical" size={18} style={{ width: "100%" }}>
      {/* Intro Banner */}
      <MagicCard radius={18} gradientSize={340}>
        <Card className="liq-magic-inner-card">
          <span className="liq-emerald-pill" style={{ marginBottom: 10, display: "inline-flex" }}>
            <span className="liq-emerald-dot" />
            <span>EVERYDAY CRYPTO SAFETY &amp; FEE TOOLKIT · 4 LIVE TELEGRAPH INTENTS</span>
          </span>
          <Title level={3} style={{ margin: "0 0 6px", letterSpacing: "-0.025em" }}>
            Instant On-Chain Safety Checks for Everyday Crypto Users
          </Title>
          <Paragraph type="secondary" style={{ margin: 0, maxWidth: 740, fontSize: 14 }}>
            Screen a wallet before sending funds, score fraud signals, decode any confusing transaction hash
            in plain English, or check live gas fees across Ethereum, Arbitrum, Polygon, and Base — each
            backed by a verifiable Telegraph Sepolia miner receipt.
          </Paragraph>
        </Card>
      </MagicCard>

      <Row gutter={[16, 16]}>
        {/* 1. SANCTIONS SCREENER */}
        <Col xs={24} lg={12}>
          <MagicCard radius={16} gradientSize={280} style={{ height: "100%" }}>
            <Card
              className="liq-magic-inner-card"
              style={{ height: "100%" }}
              title={
                <Space size={8}>
                  <ShieldCheck size={17} style={{ color: "var(--green)" }} />
                  <span>Wallet &amp; Entity Sanctions Screener</span>
                </Space>
              }
              extra={<Tag className="liq-mono">33 miners</Tag>}
            >
              <Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 10 }}>
                Paste any `0x…` wallet or entity name to check OFAC SDN, EU, and UN sanctions lists before transacting.
              </Paragraph>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                {SANCTIONS_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="liq-rl-sample-chip"
                    onClick={() => setSanctionsInput(p.value)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <Space.Compact style={{ width: "100%" }}>
                <Input
                  value={sanctionsInput}
                  onChange={(e) => setSanctionsInput(e.target.value)}
                  placeholder="0x… wallet address or entity name"
                  className="liq-mono"
                  onPressEnter={() =>
                    sanctionsInput.trim() &&
                    runTool.mutate({ tool: "sanctions", input: sanctionsInput.trim() })
                  }
                />
                <Button
                  variant="accent"
                  size="default"
                  loading={isRunning("sanctions")}
                  onClick={() => runTool.mutate({ tool: "sanctions", input: sanctionsInput.trim() })}
                >
                  <ShieldCheck size={14} />
                  <span>Screen</span>
                </Button>
              </Space.Compact>

              {sanctionsErr && <Alert style={{ marginTop: 12 }} type="error" showIcon message={sanctionsErr} />}
              {sanctionsResult && <ToolkitResultBox result={sanctionsResult} />}
            </Card>
          </MagicCard>
        </Col>

        {/* 2. FRAUD RISK DETECTOR */}
        <Col xs={24} lg={12}>
          <MagicCard radius={16} gradientSize={280} style={{ height: "100%" }}>
            <Card
              className="liq-magic-inner-card"
              style={{ height: "100%" }}
              title={
                <Space size={8}>
                  <ShieldAlert size={17} style={{ color: "#d97706" }} />
                  <span>Fraud &amp; Scam Risk Detector</span>
                </Space>
              }
              extra={<Tag className="liq-mono">32 miners</Tag>}
            >
              <Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 10 }}>
                Check any wallet, contract, token pitch, or transaction description for fraud risk indicators and a 0–100% risk score.
              </Paragraph>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                {FRAUD_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="liq-rl-sample-chip"
                    onClick={() => setFraudInput(p.value)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <Space.Compact style={{ width: "100%" }}>
                <Input
                  value={fraudInput}
                  onChange={(e) => setFraudInput(e.target.value)}
                  placeholder="Wallet, contract, or suspicious action to score"
                  onPressEnter={() =>
                    fraudInput.trim() && runTool.mutate({ tool: "fraud", input: fraudInput.trim() })
                  }
                />
                <Button
                  variant="default"
                  size="default"
                  loading={isRunning("fraud")}
                  onClick={() => runTool.mutate({ tool: "fraud", input: fraudInput.trim() })}
                >
                  <Sparkles size={14} />
                  <span>Score Risk</span>
                </Button>
              </Space.Compact>

              {fraudErr && <Alert style={{ marginTop: 12 }} type="error" showIcon message={fraudErr} />}
              {fraudResult && <ToolkitResultBox result={fraudResult} />}
            </Card>
          </MagicCard>
        </Col>

        {/* 3. TRANSACTION HASH EXPLAINER */}
        <Col xs={24} lg={12}>
          <MagicCard radius={16} gradientSize={280} style={{ height: "100%" }}>
            <Card
              className="liq-magic-inner-card"
              style={{ height: "100%" }}
              title={
                <Space size={8}>
                  <Search size={17} style={{ color: "var(--ink)" }} />
                  <span>Plain-English Transaction Explainer</span>
                </Space>
              }
              extra={<Tag className="liq-mono">33 miners</Tag>}
            >
              <Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 10 }}>
                Paste any 66-character `0x…` transaction hash to verify its confirmation status, sender, recipient, block, and value.
              </Paragraph>

              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
                <Segmented
                  size="small"
                  value={txChain}
                  onChange={(v) => setTxChain(v as ChainOpt)}
                  options={[
                    { label: "Ethereum", value: "ethereum" },
                    { label: "Arbitrum", value: "arbitrum" },
                    { label: "Polygon", value: "polygon" },
                    { label: "Base", value: "base" },
                  ]}
                />
                {TX_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="liq-rl-sample-chip"
                    onClick={() => {
                      setTxChain(p.chain);
                      setTxHash(p.hash);
                    }}
                  >
                    Sample Tx
                  </button>
                ))}
              </div>

              <Space.Compact style={{ width: "100%" }}>
                <Input
                  value={txHash}
                  onChange={(e) => setTxHash(e.target.value)}
                  placeholder="0x… (64 hex chars)"
                  className="liq-mono"
                  onPressEnter={() =>
                    txHash.trim() &&
                    runTool.mutate({ tool: "tx_lookup", input: txHash.trim(), chain: txChain })
                  }
                />
                <Button
                  variant="default"
                  size="default"
                  loading={isRunning("tx_lookup")}
                  onClick={() =>
                    runTool.mutate({ tool: "tx_lookup", input: txHash.trim(), chain: txChain })
                  }
                >
                  <Search size={14} />
                  <span>Explain Tx</span>
                </Button>
              </Space.Compact>

              {txErr && <Alert style={{ marginTop: 12 }} type="error" showIcon message={txErr} />}
              {txResult && <ToolkitResultBox result={txResult} />}
            </Card>
          </MagicCard>
        </Col>

        {/* 4. LIVE MULTI-CHAIN GAS CHECKER */}
        <Col xs={24} lg={12}>
          <MagicCard radius={16} gradientSize={280} style={{ height: "100%" }}>
            <Card
              className="liq-magic-inner-card"
              style={{ height: "100%" }}
              title={
                <Space size={8}>
                  <Flame size={17} style={{ color: "#15803d" }} />
                  <span>Live Gas &amp; Fee Checker</span>
                </Space>
              }
              extra={<Tag className="liq-mono">36 miners</Tag>}
            >
              <Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 12 }}>
                Check live gwei and estimated USD transfer fees across Ethereum, Arbitrum, Polygon, and Base to know if it&apos;s a cheap time to transact.
              </Paragraph>

              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <Segmented
                  value={gasChain}
                  onChange={(v) => setGasChain(v as ChainOpt)}
                  options={[
                    { label: "Ethereum", value: "ethereum" },
                    { label: "Arbitrum", value: "arbitrum" },
                    { label: "Polygon", value: "polygon" },
                    { label: "Base", value: "base" },
                  ]}
                />
                <Button
                  variant="accent"
                  size="default"
                  loading={isRunning("gas")}
                  onClick={() => runTool.mutate({ tool: "gas", chain: gasChain })}
                >
                  <Flame size={14} />
                  <span>Check {gasChain.charAt(0).toUpperCase() + gasChain.slice(1)} Gas</span>
                </Button>
              </div>

              {gasErr && <Alert style={{ marginTop: 12 }} type="error" showIcon message={gasErr} />}
              {gasResult && <ToolkitResultBox result={gasResult} />}
            </Card>
          </MagicCard>
        </Col>
      </Row>
    </Space>
  );
}
