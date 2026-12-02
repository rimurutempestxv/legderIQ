"use client";

import { useState, type FormEvent } from "react";
import { Alert, Input, Typography } from "antd";
import { ArrowRight, Lock, Moon, ShieldCheck, Sun, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/icon-button-utils/button";
import { IconButton } from "@/components/ui/icon-button";
import { DarkGradientBg } from "@/components/ui/elegant-dark-pattern";
import { MagicCard } from "@/registry/magicui/magic-card";
import { apiClient, type AuthMeResponse } from "@/lib/api";
import { useLedgerTheme } from "./Providers";

const { Paragraph, Text, Title } = Typography;

interface LoginStageProps {
  dailyResearchLimit?: number;
  dailyAskLimit?: number;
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
  const [guestLoading, setGuestLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        <div style={{ width: "100%", maxWidth: 440, margin: "28px auto" }}>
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
                <span className="liq-emerald-pill" style={{ marginBottom: 14, display: "inline-flex" }}>
                  <span className="liq-emerald-dot" />
                  <span>VERIFIABLE AUDIT ACCESS · 24H QUOTA GUARDED</span>
                </span>
                <Title level={3} style={{ margin: "0 0 6px", letterSpacing: "-0.03em" }}>
                  {tab === "login" ? "Sign in to LedgerIQ" : "Create your analyst account"}
                </Title>
                <Paragraph type="secondary" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
                  Sign in to run Ethereum Mainnet supply &amp; fee audits backed by receipt-logged Telegraph queries (Sepolia testnet).
                </Paragraph>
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
                  marginBottom: 18,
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
                        padding: "8px 12px",
                        fontSize: 13,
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

              {error && (
                <Alert
                  type="error"
                  showIcon
                  message={error}
                  style={{ marginBottom: 16, borderRadius: 12 }}
                />
              )}

              <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 13 }}>
                {tab === "register" && (
                  <div>
                    <label
                      htmlFor="liq-auth-name"
                      className="liq-eyebrow"
                      style={{ display: "block", marginBottom: 6, fontSize: 10.5 }}
                    >
                      DISPLAY NAME
                    </label>
                    <Input
                      id="liq-auth-name"
                      size="large"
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
                    style={{ display: "block", marginBottom: 6, fontSize: 10.5 }}
                  >
                    WORK EMAIL
                  </label>
                  <Input
                    id="liq-auth-email"
                    type="email"
                    size="large"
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
                    style={{ display: "block", marginBottom: 6, fontSize: 10.5 }}
                  >
                    PASSWORD
                  </label>
                  <Input.Password
                    id="liq-auth-password"
                    size="large"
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
                  size="lg"
                  disabled={loading || guestLoading}
                  style={{ width: "100%", marginTop: 4, justifyContent: "center" }}
                >
                  <Lock size={15} />
                  <span>
                    {loading
                      ? tab === "login"
                        ? "Signing in…"
                        : "Creating account…"
                      : tab === "login"
                        ? "Sign In"
                        : "Create Account"}
                  </span>
                  <ArrowRight size={15} />
                </Button>
              </form>

              {/* Divider */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  margin: "18px 0 14px",
                  color: "var(--liq-ink-muted)",
                  fontSize: 11,
                  letterSpacing: "0.08em",
                }}
              >
                <span style={{ flex: 1, height: 1, background: isDark ? "rgba(255,255,255,0.09)" : "rgba(20,20,19,0.09)" }} />
                <span>OR QUICK ACCESS</span>
                <span style={{ flex: 1, height: 1, background: isDark ? "rgba(255,255,255,0.09)" : "rgba(20,20,19,0.09)" }} />
              </div>

              <Button
                type="button"
                variant="outline"
                size="default"
                disabled={loading || guestLoading}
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
                  padding: "11px 13px",
                  borderRadius: 12,
                  background: isDark ? "rgba(255,255,255,0.03)" : "#f7f7f5",
                  border: `1px solid ${isDark ? "rgba(255,255,255,0.07)" : "rgba(20,20,19,0.07)"}`,
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 10,
                }}
              >
                <ShieldCheck size={16} style={{ color: "var(--green)", flexShrink: 0, marginTop: 2 }} />
                <div style={{ fontSize: 12, lineHeight: 1.45, color: "var(--liq-ink-muted)" }}>
                  <Text strong style={{ fontSize: 12, display: "block", marginBottom: 2 }}>
                    Rolling 24-Hour Per-User Quota
                  </Text>
                  Each account receives{" "}
                  <strong className="liq-mono" style={{ color: "var(--ink)" }}>
                    {dailyResearchLimit} live audits
                  </strong>{" "}
                  and{" "}
                  <strong className="liq-mono" style={{ color: "var(--ink)" }}>
                    {dailyAskLimit} analyst queries
                  </strong>{" "}
                  per 24 hours to safeguard shared Telegraph Sepolia escrow funds.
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
          LedgerIQ · Ethereum Sepolia Escrow (11155111) × Read-Only Mainnet (1)
        </div>
      </div>
    </DarkGradientBg>
  );
}
