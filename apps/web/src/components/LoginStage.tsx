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

function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.63H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.37l3.99-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.63l3.99 3.09C6.23 6.86 8.88 4.75 12 4.75z"
      />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
    </svg>
  );
}

export function LoginStage({
  dailyResearchLimit = 3,
  dailyAskLimit = 15,
  providers,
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
      setError("No EVM wallet detected. Install MetaMask, Rabby, or Coinbase Wallet — or sign in with Google, GitHub, email, or Guest Reviewer.");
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

  const handleOAuth = (provider: "google" | "github") => {
    setError(null);
    window.location.href = apiClient.getOAuthStartUrl(provider);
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
                <span className="liq-emerald-pill" style={{ marginBottom: 12, display: "inline-flex" }}>
                  <span className="liq-emerald-dot" />
                  <span>VERIFIABLE AUDIT ACCESS · 24H QUOTA GUARDED</span>
                </span>
                <Title level={3} style={{ margin: "0 0 6px", letterSpacing: "-0.03em" }}>
                  {tab === "login" ? "Sign in to LedgerIQ" : "Create your analyst account"}
                </Title>
                <Paragraph type="secondary" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
                  Sign in with your EVM wallet, Google, GitHub, or email to run Mainnet audits and Telegraph safety checks.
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

              {/* Web3 Wallet + Google + GitHub Auth Controls */}
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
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

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <Button
                    type="button"
                    variant="outline"
                    size="default"
                    disabled={anyBusy}
                    onClick={() => handleOAuth("google")}
                    style={{ width: "100%", justifyContent: "center" }}
                    title={
                      providers?.google
                        ? "Continue with Google"
                        : "Requires GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in Vercel"
                    }
                  >
                    <GoogleIcon />
                    <span>Google</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="default"
                    disabled={anyBusy}
                    onClick={() => handleOAuth("github")}
                    style={{ width: "100%", justifyContent: "center" }}
                    title={
                      providers?.github
                        ? "Continue with GitHub"
                        : "Requires GITHUB_CLIENT_ID & GITHUB_CLIENT_SECRET in Vercel"
                    }
                  >
                    <GitHubIcon />
                    <span>GitHub</span>
                  </Button>
                </div>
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
