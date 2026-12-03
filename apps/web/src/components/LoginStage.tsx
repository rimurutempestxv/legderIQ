"use client";

import { useEffect, useState } from "react";
import { Alert, Typography } from "antd";
import { Moon, ShieldCheck, Sun, UserCheck, Wallet } from "lucide-react";
import { Button } from "@/components/ui/icon-button-utils/button";
import { IconButton } from "@/components/ui/icon-button";
import { DarkGradientBg } from "@/components/ui/elegant-dark-pattern";
import { MagicCard } from "@/registry/magicui/magic-card";
import { apiClient, type AuthMeResponse, type AuthProvidersDto } from "@/lib/api";
import { useLedgerTheme } from "./Providers";

const { Paragraph, Text, Title } = Typography;

interface EthereumProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

interface LoginStageProps {
  dailyResearchLimit?: number;
  dailyAskLimit?: number;
  providers?: AuthProvidersDto;
  onAuthenticated: (auth: AuthMeResponse) => void;
}

export function LoginStage({
  dailyResearchLimit = 3,
  dailyAskLimit = 15,
  onAuthenticated,
}: LoginStageProps) {
  const { mode, toggleMode } = useLedgerTheme();
  const isDark = mode === "dark";

  const [walletLoading, setWalletLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const authError = params.get("auth_error");
    if (authError) {
      setError(authError);
      params.delete("auth_error");
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      window.history.replaceState({}, "", nextUrl);
    }
  }, []);

  const anyBusy = walletLoading || guestLoading;

  const handleWalletSignIn = async () => {
    setError(null);
    const eth = (window as unknown as { ethereum?: EthereumProvider }).ethereum;
    if (!eth) {
      setError("No EVM wallet detected. Install MetaMask, Rabby, or Coinbase Wallet — or continue as Guest Reviewer below.");
      return;
    }

    setWalletLoading(true);
    try {
      const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      const address = accounts?.[0];
      if (!address) {
        throw new Error("No wallet account selected.");
      }

      const challenge = await apiClient.requestWalletNonce(address);
      const signature = (await eth.request({
        method: "personal_sign",
        params: [challenge.message, address],
      })) as string;

      if (!signature) {
        throw new Error("Wallet signature was declined.");
      }

      const authRes = await apiClient.verifyWalletLogin({
        address,
        signature,
        nonceToken: challenge.nonceToken,
      });
      onAuthenticated(authRes);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (/rejected|denied|cancel/i.test(raw)) {
        setError("Wallet signature request was canceled.");
      } else {
        setError(raw || "Wallet sign-in failed.");
      }
    } finally {
      setWalletLoading(false);
    }
  };

  const handleGuestReviewer = async () => {
    setError(null);
    setGuestLoading(true);
    try {
      const res = await apiClient.loginGuest();
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start guest reviewer session.");
    } finally {
      setGuestLoading(false);
    }
  };

  return (
    <DarkGradientBg variant={mode}>
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "20px 16px 28px",
        }}
      >
        {/* Minimal Top Brand Bar */}
        <div
          style={{
            maxWidth: 1120,
            width: "100%",
            margin: "0 auto",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <img
              src="/logos/ledgeriq-mark.png"
              alt="LedgerIQ"
              width={30}
              height={30}
              style={{ borderRadius: 8, objectFit: "cover", display: "block" }}
            />
            <span
              style={{
                fontWeight: 700,
                fontSize: 16,
                letterSpacing: "-0.02em",
                color: "var(--ink)",
              }}
            >
              Ledger<span style={{ color: "var(--green)" }}>IQ</span>
            </span>
          </div>

          <IconButton
            variant="outline"
            size="icon"
            aria-label="Toggle Light/Dark theme"
            onClick={toggleMode}
          >
            {isDark ? <Sun /> : <Moon />}
          </IconButton>
        </div>

        {/* Centered Editorial Wallet Login Card */}
        <div style={{ width: "100%", maxWidth: 420, margin: "28px auto" }}>
          <MagicCard radius={22} gradientSize={320}>
            <div
              className="liq-magic-inner-card"
              style={{
                padding: "30px 26px 26px",
                borderRadius: 21,
                background: isDark ? "#191918" : "#ffffff",
                border: `1px solid ${isDark ? "rgba(255,255,255,0.09)" : "rgba(20,20,19,0.08)"}`,
              }}
            >
              <div style={{ marginBottom: 22 }}>
                <Title level={3} style={{ margin: "0 0 6px", letterSpacing: "-0.03em" }}>
                  Connect to LedgerIQ
                </Title>
                <Paragraph type="secondary" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
                  Connect a wallet to run Mainnet supply &amp; fee audits and live Telegraph safety checks.
                </Paragraph>
              </div>

              {error && (
                <Alert
                  type="error"
                  showIcon
                  message={error}
                  style={{ marginBottom: 16, borderRadius: 12 }}
                />
              )}

              {/* Primary Wallet Sign-In */}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <Button
                  type="button"
                  variant="accent"
                  size="lg"
                  disabled={anyBusy}
                  onClick={() => void handleWalletSignIn()}
                  style={{ width: "100%", justifyContent: "center" }}
                >
                  <Wallet size={16} />
                  <span>{walletLoading ? "Waiting for wallet signature…" : "Connect Wallet (MetaMask / EVM)"}</span>
                </Button>
                <Text
                  type="secondary"
                  style={{ fontSize: 12, textAlign: "center", display: "block" }}
                >
                  Use a test wallet (not your main wallet) — read-only signature, zero gas.
                </Text>
              </div>

              {/* Divider */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  margin: "18px 0 14px",
                  color: "var(--liq-ink-muted)",
                  fontSize: 10.5,
                  letterSpacing: "0.08em",
                }}
              >
                <span style={{ flex: 1, height: 1, background: isDark ? "rgba(255,255,255,0.09)" : "rgba(20,20,19,0.09)" }} />
                <span>OR</span>
                <span style={{ flex: 1, height: 1, background: isDark ? "rgba(255,255,255,0.09)" : "rgba(20,20,19,0.09)" }} />
              </div>

              <Button
                type="button"
                variant="outline"
                size="default"
                disabled={anyBusy}
                onClick={handleGuestReviewer}
                style={{ width: "100%", justifyContent: "center" }}
              >
                <UserCheck size={15} />
                <span>{guestLoading ? "Starting reviewer session…" : "Continue as Guest Reviewer (1-Click)"}</span>
              </Button>

              {/* Transparent Per-User 24H Quota Disclosure */}
              <div
                style={{
                  marginTop: 18,
                  padding: "10px 12px",
                  borderRadius: 12,
                  background: isDark ? "rgba(255,255,255,0.03)" : "#f7f7f5",
                  border: `1px solid ${isDark ? "rgba(255,255,255,0.07)" : "rgba(20,20,19,0.07)"}`,
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 10,
                }}
              >
                <ShieldCheck size={15} style={{ color: "var(--green)", flexShrink: 0, marginTop: 2 }} />
                <div style={{ fontSize: 11.5, lineHeight: 1.45, color: "var(--liq-ink-muted)" }}>
                  <Text strong style={{ fontSize: 11.5, display: "block", marginBottom: 1 }}>
                    Rolling 24-Hour Per-User Quota
                  </Text>
                  Each session receives{" "}
                  <strong className="liq-mono" style={{ color: "var(--ink)" }}>
                    {dailyResearchLimit} live audits
                  </strong>{" "}
                  and{" "}
                  <strong className="liq-mono" style={{ color: "var(--ink)" }}>
                    {dailyAskLimit} toolkit/analyst queries
                  </strong>{" "}
                  per 24 hours.
                </div>
              </div>
            </div>
          </MagicCard>
        </div>

        {/* Minimal Footer Line */}
        <div
          style={{
            textAlign: "center",
            fontSize: 12,
            color: "var(--liq-ink-muted)",
          }}
        >
          LedgerIQ · Sepolia Testnet Escrow (11155111) × Read-Only Mainnet (1)
        </div>
      </div>
    </DarkGradientBg>
  );
}
