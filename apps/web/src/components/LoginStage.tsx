"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Alert, Input, Typography } from "antd";
import { ArrowRight, Lock, Moon, ShieldCheck, Sun, UserCheck, Wallet } from "lucide-react";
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

  const [tab, setTab] = useState<"login" | "register">("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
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

  const anyBusy = loading || walletLoading || guestLoading;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        tab === "login"
          ? await apiClient.login({ email: email.trim(), password })
          : await apiClient.register({
              email: email.trim(),
              password,
              displayName: displayName.trim() || undefined,
            });
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleWalletSignIn = async () => {
    setError(null);
    const eth = (window as unknown as { ethereum?: EthereumProvider }).ethereum;
    if (!eth) {
      setError("No EVM wallet detected. Install MetaMask, Rabby, or Coinbase Wallet — or sign in with email or Guest Reviewer.");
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

        {/* Centered Editorial Login Card */}
        <div style={{ width: "100%", maxWidth: 452, margin: "24px auto" }}>
          <MagicCard radius={22} gradientSize={320}>
            <div
              className="liq-magic-inner-card"
              style={{
                padding: "28px 26px 24px",
                borderRadius: 21,
                background: isDark ? "#191918" : "#ffffff",
                border: `1px solid ${isDark ? "rgba(255,255,255,0.09)" : "rgba(20,20,19,0.08)"}`,
              }}
            >
              <div style={{ marginBottom: 20 }}>
                <Title level={3} style={{ margin: "0 0 6px", letterSpacing: "-0.03em" }}>
                  {tab === "login" ? "Sign in to LedgerIQ" : "Create your analyst account"}
                </Title>
                <Paragraph type="secondary" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
                  Connect a wallet or sign in with email to run Mainnet audits and Telegraph safety checks.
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

              {/* Web3 Wallet Sign-In Only */}
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <Button
                  type="button"
                  variant="accent"
                  size="default"
                  disabled={anyBusy}
                  onClick={() => void handleWalletSignIn()}
                  style={{ width: "100%", justifyContent: "center" }}
                >
                  <Wallet size={15} />
                  <span>{walletLoading ? "Waiting for wallet signature…" : "Connect Wallet (MetaMask / EVM)"}</span>
                </Button>
                <Text
                  type="secondary"
                  style={{ fontSize: 11.5, textAlign: "center", display: "block" }}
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
                <span>OR WITH EMAIL</span>
                <span style={{ flex: 1, height: 1, background: isDark ? "rgba(255,255,255,0.09)" : "rgba(20,20,19,0.09)" }} />
              </div>

              {/* Clean Segmented Mode Toggle */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 4,
                  padding: 4,
                  borderRadius: 12,
                  background: isDark ? "rgba(255,255,255,0.05)" : "#f3f3f0",
                  marginBottom: 14,
                }}
              >
                {(["login", "register"] as const).map((modeKey) => {
                  const active = tab === modeKey;
                  return (
                    <button
                      key={modeKey}
                      type="button"
                      onClick={() => {
                        setTab(modeKey);
                        setError(null);
                      }}
                      style={{
                        border: "none",
                        borderRadius: 9,
                        padding: "7px 12px",
                        fontSize: 12.5,
                        fontWeight: 600,
                        cursor: "pointer",
                        transition: "all 0.16s ease",
                        background: active ? (isDark ? "#262624" : "#ffffff") : "transparent",
                        color: active ? "var(--ink)" : "var(--liq-ink-muted)",
                        boxShadow: active
                          ? isDark
                            ? "0 1px 3px rgba(0,0,0,0.4)"
                            : "0 1px 3px rgba(20,20,19,0.08)"
                          : "none",
                      }}
                    >
                      {modeKey === "login" ? "Sign In" : "Create Account"}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 11 }}>
                {tab === "register" && (
                  <div>
                    <label
                      htmlFor="liq-auth-name"
                      className="liq-eyebrow"
                      style={{ display: "block", marginBottom: 5, fontSize: 10 }}
                    >
                      DISPLAY NAME
                    </label>
                    <Input
                      id="liq-auth-name"
                      size="middle"
                      placeholder="Ada Lovelace"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      autoComplete="name"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="liq-auth-email"
                    className="liq-eyebrow"
                    style={{ display: "block", marginBottom: 5, fontSize: 10 }}
                  >
                    EMAIL
                  </label>
                  <Input
                    id="liq-auth-email"
                    type="email"
                    size="middle"
                    required
                    placeholder="analyst@ledgeriq.fi"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                  />
                </div>

                <div>
                  <label
                    htmlFor="liq-auth-password"
                    className="liq-eyebrow"
                    style={{ display: "block", marginBottom: 5, fontSize: 10 }}
                  >
                    PASSWORD
                  </label>
                  <Input.Password
                    id="liq-auth-password"
                    size="middle"
                    required
                    minLength={6}
                    placeholder={tab === "login" ? "Enter your password" : "At least 6 characters"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={tab === "login" ? "current-password" : "new-password"}
                  />
                </div>

                <Button
                  type="submit"
                  variant="default"
                  size="default"
                  disabled={anyBusy}
                  style={{ width: "100%", marginTop: 4, justifyContent: "center" }}
                >
                  <Lock size={14} />
                  <span>
                    {loading
                      ? tab === "login"
                        ? "Signing in…"
                        : "Creating account…"
                      : tab === "login"
                        ? "Sign In with Email"
                        : "Create Account"}
                  </span>
                  <ArrowRight size={14} />
                </Button>
              </form>

              <div style={{ marginTop: 12 }}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={anyBusy}
                  onClick={handleGuestReviewer}
                  style={{ width: "100%", justifyContent: "center" }}
                >
                  <UserCheck size={14} />
                  <span>{guestLoading ? "Starting reviewer session…" : "Continue as Guest Reviewer (1-Click)"}</span>
                </Button>
              </div>

              {/* Transparent Per-User 24H Quota Disclosure */}
              <div
                style={{
                  marginTop: 14,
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
                  Each account receives{" "}
                  <strong className="liq-mono" style={{ color: "var(--ink)" }}>
                    {dailyResearchLimit} live audits
                  </strong>{" "}
                  and{" "}
                  <strong className="liq-mono" style={{ color: "var(--ink)" }}>
                    {dailyAskLimit} toolkit/analyst queries
                  </strong>{" "}
                  per 24h. Wallet sign-in uses read-only EIP-191 signatures (zero gas).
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
