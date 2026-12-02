import { NextRequest, NextResponse } from "next/server";
import {
  CreateResearchJobRequestSchema,
  ProtocolSearchQuerySchema,
  TELEGRAPH_INTENTS,
} from "@crypto-intel/shared";
import {
  AddressValidationError,
  AuthError,
  createApiRuntime,
  DailyQuotaExceededError,
  formatSetCookie,
  OAUTH_STATE_COOKIE_NAME,
  QUOTA_COOKIE_NAME,
  renderReportToPdfBuffer,
  SEPOLIA_CAIP2,
  serializeJobSummary,
  SESSION_COOKIE_NAME,
  type ApiRuntimeBundle,
  type AuthenticatedUser,
} from "@crypto-intel/api";
import type { FullResearchJobState } from "../../../../../../api/src/modules/orchestrator/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const globalForRuntime = globalThis as unknown as {
  __ledgeriqRuntime?: ApiRuntimeBundle;
};

function getRuntime(): ApiRuntimeBundle {
  if (!globalForRuntime.__ledgeriqRuntime) {
    globalForRuntime.__ledgeriqRuntime = createApiRuntime({
      NODE_ENV: process.env.NODE_ENV || "production",
      DEMO_BYPASS_AUTH: process.env.DEMO_BYPASS_AUTH ?? "false",
    });
  }
  return globalForRuntime.__ledgeriqRuntime;
}

function isSecureCookieRequest(req: NextRequest): boolean {
  return process.env.NODE_ENV === "production" || req.nextUrl.protocol === "https:";
}

function getClientFingerprint(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const ua = req.headers.get("user-agent")?.slice(0, 80) ?? "";
  return `${fwd}|${ua}` || "local-client";
}

function resolveRequestUser(
  req: NextRequest,
  rt: ApiRuntimeBundle,
): AuthenticatedUser | null {
  const cookieHeader = req.headers.get("cookie");
  const sessionUser = rt.authService.getSessionFromCookieHeader(cookieHeader);
  if (sessionUser) return sessionUser;
  if (rt.config.DEMO_BYPASS_AUTH) {
    return {
      id: "reviewer-mode-local",
      email: "reviewer@ledgeriq.local",
      displayName: "Institutional Reviewer",
      role: "REVIEWER",
    };
  }
  return null;
}

function serializeIncomeStatement(job: FullResearchJobState) {
  if (!job.incomeStatement) return { status: job.status, ready: false };
  return {
    ready: true,
    jobId: job.id,
    status: job.status,
    protocolName: job.incomeStatement.protocolName,
    tokenSymbol: job.incomeStatement.tokenSymbol,
    selectedWindowDays: job.incomeStatement.selectedWindowDays,
    computedAt: job.incomeStatement.computedAt,
    metrics: job.incomeStatement.metrics.map((m) => ({
      ...m,
      value: m.value ? m.value.toFixed(6) : null,
      evidenceIds: job.evidence.filter((e) => e.metricKey === m.metricKey).map((e) => e.id),
    })),
    series: job.incomeStatement.series,
    accountingDisclosures: job.incomeStatement.accountingDisclosures,
  };
}

function serializeWashActivity(job: FullResearchJobState) {
  if (!job.washActivity) return { status: job.status, ready: false };
  return {
    ready: true,
    jobId: job.id,
    washActivity: {
      ...job.washActivity,
      washVolumePct: job.washActivity.washVolumePct?.toFixed(4) ?? null,
      supportingCrossChecks: {
        ...job.washActivity.supportingCrossChecks,
        volumeToMarketCap24hPct: job.washActivity.supportingCrossChecks.volumeToMarketCap24hPct?.toFixed(4) ?? null,
        feeToVolume24hBps: job.washActivity.supportingCrossChecks.feeToVolume24hBps?.toFixed(4) ?? null,
      },
    },
  };
}

function serializeTokenSupply(job: FullResearchJobState) {
  if (!job.supplyReconciliation) return { status: job.status, ready: false };
  return {
    ready: true,
    jobId: job.id,
    pinnedMainnetBlock: job.pinnedMainnetBlock,
    onchainToken: job.onchainToken
      ? {
          ...job.onchainToken,
          blockNumber: job.onchainToken.blockNumber.toString(),
          normalizedTotalSupply: job.onchainToken.normalizedTotalSupply.toFixed(6),
        }
      : null,
    reconciliation: {
      ...job.supplyReconciliation,
      authoritativeTotalSupply: job.supplyReconciliation.authoritativeTotalSupply?.toFixed(6) ?? null,
      circulatingSupply: job.supplyReconciliation.circulatingSupply?.toFixed(6) ?? null,
      circulatingSupplyRatioPct: job.supplyReconciliation.circulatingSupplyRatioPct?.toFixed(4) ?? null,
      discrepancies: job.supplyReconciliation.discrepancies.map((d) => ({
        ...d,
        authoritativeValue: d.authoritativeValue.toFixed(6),
        comparedValue: d.comparedValue.toFixed(6),
        deviationPct: d.deviationPct.toFixed(4),
      })),
    },
  };
}

async function dispatch(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const rt = getRuntime();
  const { config, storageMode, authMode, registry, providerManager, telegraphClient, guardrails, orchestrator, audit, analyst, authService, toolkit } = rt;
  const route = path.join("/");
  const cookieHeader = req.headers.get("cookie");
  const secureCookie = isSecureCookieRequest(req);

  try {
    // 1. Health, Auth & Settings
    if (req.method === "GET" && route === "health") {
      const rollingSpent = await orchestrator.getRolling24hSpentUsdAsync();
      return NextResponse.json({
        status: "ok",
        reviewerBypassAuth: config.DEMO_BYPASS_AUTH,
        storageMode,
        settlementLayer: {
          network: "Ethereum Sepolia",
          caip2Id: SEPOLIA_CAIP2,
          escrowContract: config.TELEGRAPH_DIAMOND_ADDRESS,
          authMode,
          walletAddress: telegraphClient.walletAddress,
          credentialsConfigured: telegraphClient.hasLiveCredentials(),
          dryRunDefault: config.TELEGRAPH_DRY_RUN,
        },
        researchLayer: {
          network: "Ethereum Mainnet",
          caip2Id: "eip155:1",
          mode: "READ_ONLY",
        },
        spendGuardrails: {
          maxJobBudgetUsd: guardrails.maxJobBudgetUsd.toFixed(2),
          maxDailyBudgetUsd: guardrails.maxDailyBudgetUsd.toFixed(2),
          maxTelegraphCallsPerJob: guardrails.maxTelegraphCallsPerJob,
          rolling24hSpentUsd: rollingSpent.toFixed(6),
        },
        userQuotas: {
          windowHours: 24,
          dailyResearchLimit: authService.dailyResearchLimit,
          dailyAskLimit: authService.dailyAskLimit,
        },
        aiAnalyst: {
          geminiConfigured: analyst.isGeminiConfigured,
          model: analyst.activeModel,
        },
      });
    }

    if (req.method === "GET" && route === "auth/me") {
      const providers = {
        google: Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET),
        github: Boolean(config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET),
        wallet: true,
      };
      const user = resolveRequestUser(req, rt);
      if (!user) {
        return NextResponse.json({
          authenticated: false,
          reviewerBypass: false,
          user: null,
          providers,
          quota: {
            windowHours: 24,
            research: { used: 0, limit: authService.dailyResearchLimit, remaining: authService.dailyResearchLimit, resetAt: null },
            ask: { used: 0, limit: authService.dailyAskLimit, remaining: authService.dailyAskLimit, resetAt: null },
          },
        });
      }
      const quota = await authService.getQuotaStatus(user.id, cookieHeader);
      return NextResponse.json({
        authenticated: true,
        reviewerBypass: config.DEMO_BYPASS_AUTH && !authService.getSessionFromCookieHeader(cookieHeader),
        user,
        providers,
        quota,
      });
    }

    if (req.method === "POST" && route === "auth/wallet/nonce") {
      const body = (await req.json().catch(() => ({}))) as { address?: string };
      const domain = req.nextUrl.host || "ledgeriq-fi.vercel.app";
      const challenge = authService.createWalletChallenge(body.address ?? "", domain);
      return NextResponse.json(challenge);
    }

    if (req.method === "POST" && route === "auth/wallet/verify") {
      const body = (await req.json().catch(() => ({}))) as {
        address?: string;
        signature?: string;
        nonceToken?: string;
      };
      const { user, sessionToken } = await authService.verifyWalletLogin({
        address: body.address ?? "",
        signature: body.signature ?? "",
        nonceToken: body.nonceToken ?? "",
      });
      const quota = await authService.getQuotaStatus(user.id, cookieHeader);
      const res = NextResponse.json({ authenticated: true, reviewerBypass: false, user, quota });
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(SESSION_COOKIE_NAME, sessionToken, { maxAgeSeconds: 7 * 24 * 60 * 60, secure: secureCookie }),
      );
      return res;
    }

    if (req.method === "GET" && route === "auth/oauth/google") {
      const origin = req.nextUrl.origin;
      if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET) {
        return NextResponse.redirect(
          `${origin}/?auth_error=${encodeURIComponent("Google sign-in requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel Environment Variables.")}`,
        );
      }
      const { state, cookieToken } = authService.createOAuthState("google");
      const redirectUri = `${origin}/api/v1/auth/oauth/google/callback`;
      const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authUrl.searchParams.set("client_id", config.GOOGLE_CLIENT_ID);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("scope", "openid email profile");
      authUrl.searchParams.set("state", state);
      authUrl.searchParams.set("prompt", "select_account");
      const res = NextResponse.redirect(authUrl.toString());
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(OAUTH_STATE_COOKIE_NAME, cookieToken, { maxAgeSeconds: 600, secure: secureCookie }),
      );
      return res;
    }

    if (req.method === "GET" && route === "auth/oauth/google/callback") {
      const origin = req.nextUrl.origin;
      const errParam = req.nextUrl.searchParams.get("error");
      const code = req.nextUrl.searchParams.get("code");
      const state = req.nextUrl.searchParams.get("state");
      if (errParam || !code) {
        return NextResponse.redirect(
          `${origin}/?auth_error=${encodeURIComponent(errParam === "access_denied" ? "Google sign-in was canceled." : "Google sign-in did not return an authorization code.")}`,
        );
      }
      if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET) {
        return NextResponse.redirect(`${origin}/?auth_error=${encodeURIComponent("Google OAuth is not configured on the server.")}`);
      }
      if (!authService.verifyOAuthState("google", state, cookieHeader)) {
        return NextResponse.redirect(`${origin}/?auth_error=${encodeURIComponent("Invalid or expired Google OAuth state. Please try again.")}`);
      }

      const redirectUri = `${origin}/api/v1/auth/oauth/google/callback`;
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: config.GOOGLE_CLIENT_ID,
          client_secret: config.GOOGLE_CLIENT_SECRET,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      });
      const tokenData = (await tokenRes.json().catch(() => ({}))) as { access_token?: string };
      if (!tokenRes.ok || !tokenData.access_token) {
        return NextResponse.redirect(`${origin}/?auth_error=${encodeURIComponent("Failed to exchange Google OAuth token.")}`);
      }

      const profileRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const profile = (await profileRes.json().catch(() => ({}))) as { email?: string; name?: string };
      if (!profileRes.ok || !profile.email) {
        return NextResponse.redirect(`${origin}/?auth_error=${encodeURIComponent("Google account did not provide a verified email.")}`);
      }

      const { sessionToken } = await authService.loginOrCreateOAuthUser({
        provider: "google",
        email: profile.email,
        displayName: profile.name || profile.email.split("@")[0] || "Google User",
      });
      const res = NextResponse.redirect(`${origin}/`);
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(SESSION_COOKIE_NAME, sessionToken, { maxAgeSeconds: 7 * 24 * 60 * 60, secure: secureCookie }),
      );
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(OAUTH_STATE_COOKIE_NAME, "", { maxAgeSeconds: 0, secure: secureCookie }),
      );
      return res;
    }

    if (req.method === "GET" && route === "auth/oauth/github") {
      const origin = req.nextUrl.origin;
      if (!config.GITHUB_CLIENT_ID || !config.GITHUB_CLIENT_SECRET) {
        return NextResponse.redirect(
          `${origin}/?auth_error=${encodeURIComponent("GitHub sign-in requires GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Vercel Environment Variables.")}`,
        );
      }
      const { state, cookieToken } = authService.createOAuthState("github");
      const redirectUri = `${origin}/api/v1/auth/oauth/github/callback`;
      const authUrl = new URL("https://github.com/login/oauth/authorize");
      authUrl.searchParams.set("client_id", config.GITHUB_CLIENT_ID);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("scope", "read:user user:email");
      authUrl.searchParams.set("state", state);
      const res = NextResponse.redirect(authUrl.toString());
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(OAUTH_STATE_COOKIE_NAME, cookieToken, { maxAgeSeconds: 600, secure: secureCookie }),
      );
      return res;
    }

    if (req.method === "GET" && route === "auth/oauth/github/callback") {
      const origin = req.nextUrl.origin;
      const errParam = req.nextUrl.searchParams.get("error");
      const code = req.nextUrl.searchParams.get("code");
      const state = req.nextUrl.searchParams.get("state");
      if (errParam || !code) {
        return NextResponse.redirect(
          `${origin}/?auth_error=${encodeURIComponent(errParam === "access_denied" ? "GitHub sign-in was canceled." : "GitHub sign-in did not return an authorization code.")}`,
        );
      }
      if (!config.GITHUB_CLIENT_ID || !config.GITHUB_CLIENT_SECRET) {
        return NextResponse.redirect(`${origin}/?auth_error=${encodeURIComponent("GitHub OAuth is not configured on the server.")}`);
      }
      if (!authService.verifyOAuthState("github", state, cookieHeader)) {
        return NextResponse.redirect(`${origin}/?auth_error=${encodeURIComponent("Invalid or expired GitHub OAuth state. Please try again.")}`);
      }

      const redirectUri = `${origin}/api/v1/auth/oauth/github/callback`;
      const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          client_id: config.GITHUB_CLIENT_ID,
          client_secret: config.GITHUB_CLIENT_SECRET,
          code,
          redirect_uri: redirectUri,
        }),
      });
      const tokenData = (await tokenRes.json().catch(() => ({}))) as { access_token?: string };
      if (!tokenRes.ok || !tokenData.access_token) {
        return NextResponse.redirect(`${origin}/?auth_error=${encodeURIComponent("Failed to exchange GitHub OAuth token.")}`);
      }

      const ghHeaders = {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "LedgerIQ-App",
      };
      const userRes = await fetch("https://api.github.com/user", { headers: ghHeaders });
      const ghUser = (await userRes.json().catch(() => ({}))) as {
        id?: number;
        login?: string;
        name?: string;
        email?: string | null;
      };
      let email = ghUser.email ?? null;
      if (!email) {
        const emailsRes = await fetch("https://api.github.com/user/emails", { headers: ghHeaders });
        const emails = (await emailsRes.json().catch(() => [])) as Array<{
          email: string;
          primary?: boolean;
          verified?: boolean;
        }>;
        if (Array.isArray(emails)) {
          const best = emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified) ?? emails[0];
          email = best?.email ?? null;
        }
      }
      const resolvedEmail = email || (ghUser.login ? `${ghUser.login.toLowerCase()}@users.noreply.github.com` : null);
      if (!resolvedEmail) {
        return NextResponse.redirect(`${origin}/?auth_error=${encodeURIComponent("GitHub account did not provide an email or username.")}`);
      }

      const { sessionToken } = await authService.loginOrCreateOAuthUser({
        provider: "github",
        email: resolvedEmail,
        displayName: ghUser.name || ghUser.login || "GitHub User",
      });
      const res = NextResponse.redirect(`${origin}/`);
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(SESSION_COOKIE_NAME, sessionToken, { maxAgeSeconds: 7 * 24 * 60 * 60, secure: secureCookie }),
      );
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(OAUTH_STATE_COOKIE_NAME, "", { maxAgeSeconds: 0, secure: secureCookie }),
      );
      return res;
    }

    if (req.method === "POST" && route === "auth/register") {
      const body = (await req.json().catch(() => ({}))) as {
        email?: string;
        password?: string;
        displayName?: string;
      };
      const { user, sessionToken } = await authService.register({
        email: body.email ?? "",
        password: body.password ?? "",
        displayName: body.displayName,
      });
      const quota = await authService.getQuotaStatus(user.id, cookieHeader);
      const res = NextResponse.json({ authenticated: true, reviewerBypass: false, user, quota }, { status: 201 });
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(SESSION_COOKIE_NAME, sessionToken, { maxAgeSeconds: 7 * 24 * 60 * 60, secure: secureCookie }),
      );
      return res;
    }

    if (req.method === "POST" && route === "auth/login") {
      const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string };
      const { user, sessionToken } = await authService.login({
        email: body.email ?? "",
        password: body.password ?? "",
      });
      const quota = await authService.getQuotaStatus(user.id, cookieHeader);
      const res = NextResponse.json({ authenticated: true, reviewerBypass: false, user, quota });
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(SESSION_COOKIE_NAME, sessionToken, { maxAgeSeconds: 7 * 24 * 60 * 60, secure: secureCookie }),
      );
      return res;
    }

    if (req.method === "POST" && route === "auth/guest") {
      const { user, sessionToken } = authService.createGuestReviewerSession(getClientFingerprint(req));
      const quota = await authService.getQuotaStatus(user.id, cookieHeader);
      const res = NextResponse.json({ authenticated: true, reviewerBypass: false, user, quota });
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(SESSION_COOKIE_NAME, sessionToken, { maxAgeSeconds: 7 * 24 * 60 * 60, secure: secureCookie }),
      );
      return res;
    }

    if (req.method === "POST" && route === "auth/logout") {
      const res = NextResponse.json({ authenticated: false, user: null });
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(SESSION_COOKIE_NAME, "", { maxAgeSeconds: 0, secure: secureCookie }),
      );
      return res;
    }

    if (req.method === "GET" && route === "settings") {
      return NextResponse.json({
        reviewerBypassAuth: config.DEMO_BYPASS_AUTH,
        telegraphNodeUrl: config.TELEGRAPH_NODE_URL,
        telegraphAuthMode: authMode,
        credentialsConfigured: telegraphClient.hasLiveCredentials(),
        settlementChainId: config.TELEGRAPH_SETTLEMENT_CHAIN_ID,
        settlementDiamond: config.TELEGRAPH_DIAMOND_ADDRESS,
        maxJobBudgetUsd: guardrails.maxJobBudgetUsd.toFixed(2),
        maxDailyBudgetUsd: guardrails.maxDailyBudgetUsd.toFixed(2),
        maxTelegraphCallsPerJob: guardrails.maxTelegraphCallsPerJob,
        userDailyResearchLimit: authService.dailyResearchLimit,
        userDailyAskLimit: authService.dailyAskLimit,
        dryRunDefault: config.TELEGRAPH_DRY_RUN,
        mainnetRpcConfigured: Boolean(config.MAINNET_RPC_URL),
        llmProvider: config.LLM_PROVIDER,
      });
    }

    // 2. Protocols
    if (req.method === "GET" && route === "protocols") {
      const qObj = Object.fromEntries(req.nextUrl.searchParams.entries());
      const parsed = ProtocolSearchQuerySchema.safeParse(qObj);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid query parameters", details: parsed.error.issues }, { status: 400 });
      }
      const protocols = registry.listProtocols(parsed.data);
      return NextResponse.json({ count: protocols.length, protocols });
    }

    if (req.method === "GET" && path.length === 2 && path[0] === "protocols") {
      const protocol = registry.getBySlug(path[1]!);
      if (!protocol) return NextResponse.json({ error: "Protocol not found" }, { status: 404 });
      const recentJobs = orchestrator
        .listJobs()
        .filter((j) => j.protocol.slug === protocol.slug)
        .slice(0, 10)
        .map(serializeJobSummary);
      return NextResponse.json({ protocol, recentJobs });
    }

    // 3. Stateless PDF Renderer (works across any Vercel serverless instance!)
    if (req.method === "POST" && route === "reports/pdf") {
      const body = await req.json().catch(() => null);
      if (!body || !body.report) {
        return NextResponse.json({ error: "Missing report payload" }, { status: 400 });
      }
      const pdfBuf = renderReportToPdfBuffer(body.report);
      const slug = String(body.report.protocolOverview?.slug || "protocol").replace(/[^a-z0-9-]/gi, "");
      const filename = `${slug}-ledgeriq-report.pdf`;
      return new NextResponse(new Uint8Array(pdfBuf), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${filename}"`,
        },
      });
    }

    // 4. Research Jobs — requires authenticated user & enforces per-user 24-hour quota BEFORE paid Telegraph calls
    if (req.method === "POST" && route === "research-jobs") {
      const user = resolveRequestUser(req, rt);
      if (!user) {
        return NextResponse.json(
          { error: "Please sign in to launch an evidence-backed research audit.", code: "AUTH_REQUIRED" },
          { status: 401 },
        );
      }
      const body = await req.json().catch(() => ({}));
      const parsed = CreateResearchJobRequestSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
      }
      const { quota, quotaCookieToken } = await authService.consumeQuota(user, "research", cookieHeader);
      try {
        const isServerless = process.env.VERCEL === "1" || process.env.SERVERLESS_SYNC_JOBS === "true";
        if (isServerless) {
          const job = await orchestrator.runJobToCompletion(parsed.data);
          const res = NextResponse.json(
            {
              job: serializeJobSummary(job),
              quota,
              bundle: {
                incomeStatement: serializeIncomeStatement(job),
                evidence: { jobId: job.id, count: job.evidence.length, evidence: job.evidence, gaps: job.gaps },
                washActivity: serializeWashActivity(job),
                tokenSupply: serializeTokenSupply(job),
                report: job.report ? { ready: true, report: job.report } : { ready: false, status: job.status },
                telegraphActivity: job.telegraphActivity,
                events: job.events,
              },
            },
            { status: 201 },
          );
          res.headers.append(
            "Set-Cookie",
            formatSetCookie(QUOTA_COOKIE_NAME, quotaCookieToken, { maxAgeSeconds: 24 * 60 * 60, secure: secureCookie }),
          );
          return res;
        }
        const job = orchestrator.enqueueJob(parsed.data);
        const res = NextResponse.json({ job: serializeJobSummary(job), quota }, { status: 202 });
        res.headers.append(
          "Set-Cookie",
          formatSetCookie(QUOTA_COOKIE_NAME, quotaCookieToken, { maxAgeSeconds: 24 * 60 * 60, secure: secureCookie }),
        );
        return res;
      } catch (err) {
        const status = err instanceof AddressValidationError ? 400 : 404;
        return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status });
      }
    }

    if (req.method === "GET" && route === "research-jobs") {
      const jobs = (await orchestrator.listJobsAsync(50)).map(serializeJobSummary);
      return NextResponse.json({ count: jobs.length, jobs });
    }

    if (req.method === "GET" && path.length === 2 && path[0] === "research-jobs") {
      const job = await orchestrator.getJobAsync(path[1]!);
      if (!job) return NextResponse.json({ error: "Research job not found" }, { status: 404 });
      return NextResponse.json({ job: serializeJobSummary(job) });
    }

    // 5. SSE Stream
    if (req.method === "GET" && path.length === 3 && path[0] === "research-jobs" && path[2] === "events") {
      const job = await orchestrator.getJobAsync(path[1]!);
      if (!job) return NextResponse.json({ error: "Research job not found" }, { status: 404 });
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          const push = (ev: { type: string; eventId: string }) => {
            controller.enqueue(encoder.encode(`event: ${ev.type}\nid: ${ev.eventId}\ndata: ${JSON.stringify(ev)}\n\n`));
          };
          for (const ev of job.events) push(ev);
          if (["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"].includes(job.status)) {
            controller.close();
            return;
          }
          const unsub = orchestrator.subscribe(job.id, (ev) => {
            push(ev);
            if (ev.type === "job.state_changed" && ["COMPLETED", "COMPLETED_WITH_GAPS", "FAILED"].includes(ev.toStatus)) {
              unsub();
              controller.close();
            }
          });
        },
      });
      return new Response(stream, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    // 6. Job Sub-Views
    if (req.method === "GET" && path.length >= 3 && path[0] === "research-jobs") {
      const job = await orchestrator.getJobAsync(path[1]!);
      if (!job) return NextResponse.json({ error: "Research job not found" }, { status: 404 });

      if (path.length === 3 && path[2] === "income-statement") {
        return NextResponse.json(serializeIncomeStatement(job), { status: job.incomeStatement ? 200 : 202 });
      }
      if (path.length === 3 && path[2] === "evidence") {
        return NextResponse.json({ jobId: job.id, count: job.evidence.length, evidence: job.evidence, gaps: job.gaps });
      }
      if (path.length === 3 && path[2] === "wash-activity") {
        return NextResponse.json(serializeWashActivity(job), { status: job.washActivity ? 200 : 202 });
      }
      if (path.length === 3 && path[2] === "token-supply") {
        return NextResponse.json(serializeTokenSupply(job), { status: job.supplyReconciliation ? 200 : 202 });
      }
      if (path.length === 3 && path[2] === "report") {
        if (!job.report) return NextResponse.json({ status: job.status, ready: false }, { status: 202 });
        return NextResponse.json({ ready: true, report: job.report });
      }
      if (path.length === 4 && path[2] === "report" && path[3] === "pdf") {
        if (!job.report) return NextResponse.json({ error: "Report not ready" }, { status: 404 });
        const pdfBuf = renderReportToPdfBuffer(job.report);
        const filename = `${job.protocol.slug}-ledgeriq-report-${job.id.slice(0, 8)}.pdf`;
        return new NextResponse(new Uint8Array(pdfBuf), {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="${filename}"`,
          },
        });
      }
      if (path.length === 4 && path[2] === "export" && path[3] === "csv") {
        if (!job.incomeStatement) return NextResponse.json({ error: "Income statement not ready" }, { status: 404 });
        const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
        const headers = [
          "metricKey",
          "metricLabel",
          "value",
          "unit",
          "currency",
          "verificationStatus",
          "sourceClassification",
          "windowType",
          "formula",
          "assumptions",
          "limitations",
        ];
        const rows = job.incomeStatement.metrics.map((m) =>
          [
            m.metricKey,
            m.metricLabel,
            m.value ? m.value.toFixed(6) : "",
            m.unit,
            m.currency ?? "",
            m.verificationStatus,
            m.sourceClassification,
            m.windowType,
            m.formula,
            m.assumptions ?? "",
            m.limitations ?? "",
          ]
            .map(esc)
            .join(","),
        );
        const csv = [headers.join(","), ...rows].join("\r\n");
        const filename = `${job.protocol.slug}-ledgeriq-income-statement-${job.id.slice(0, 8)}.csv`;
        return new NextResponse(csv, {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${filename}"`,
          },
        });
      }
      if (path.length === 4 && path[2] === "export" && path[3] === "json") {
        const filename = `${job.protocol.slug}-ledgeriq-audit-bundle-${job.id.slice(0, 8)}.json`;
        const bundle = {
          exportedAt: new Date().toISOString(),
          job: serializeJobSummary(job),
          incomeStatement: serializeIncomeStatement(job),
          evidence: job.evidence,
          washActivity: serializeWashActivity(job),
          tokenSupply: serializeTokenSupply(job),
          telegraphActivity: job.telegraphActivity,
          report: job.report ?? null,
        };
        return new NextResponse(JSON.stringify(bundle, null, 2), {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": `attachment; filename="${filename}"`,
          },
        });
      }
    }

    if (req.method === "GET" && path.length === 2 && path[0] === "evidence") {
      const ev = await orchestrator.getEvidenceByIdAsync(path[1]!);
      if (!ev) return NextResponse.json({ error: "Evidence record not found" }, { status: 404 });
      return NextResponse.json({ evidence: ev });
    }

    // 7. Telegraph Catalog, Activity & Audit Logs
    if (req.method === "GET" && route === "telegraph/catalog") {
      const [epoch, intents] = await Promise.all([
        providerManager.getEpoch().catch(() => null),
        providerManager.getIntents().catch(() => []),
      ]);
      const targetIds = new Set<string>(Object.values(TELEGRAPH_INTENTS));
      return NextResponse.json({
        epoch,
        totalCanonicalIntents: intents.length,
        coreIntents: intents.filter((i) => targetIds.has(i.intent_id)),
      });
    }

    if (req.method === "GET" && route === "telegraph/activity") {
      const activity = await orchestrator.getGlobalTelegraphActivityAsync(100);
      return NextResponse.json({ count: activity.length, settlementNetwork: SEPOLIA_CAIP2, activity });
    }

    if (req.method === "POST" && route === "ask") {
      const user = resolveRequestUser(req, rt);
      if (!user) {
        return NextResponse.json(
          { error: "Please sign in to query the LedgerIQ Financial Analyst.", code: "AUTH_REQUIRED" },
          { status: 401 },
        );
      }
      const body = (await req.json().catch(() => ({}))) as { question?: unknown };
      const question = typeof body.question === "string" ? body.question.trim() : "";
      if (question.length < 2 || question.length > 500) {
        return NextResponse.json(
          { error: "Question must be between 2 and 500 characters." },
          { status: 400 },
        );
      }
      const { quota, quotaCookieToken } = await authService.consumeQuota(user, "ask", cookieHeader);
      const result = await analyst.ask(question);
      const res = NextResponse.json({ ...result, quota });
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(QUOTA_COOKIE_NAME, quotaCookieToken, { maxAgeSeconds: 24 * 60 * 60, secure: secureCookie }),
      );
      return res;
    }

    // 8. Everyday Crypto Toolkit (Sanctions, Fraud Risk, Tx Explainer, Live Gas via Telegraph)
    if (req.method === "POST" && route === "tools/run") {
      const user = resolveRequestUser(req, rt);
      if (!user) {
        return NextResponse.json(
          { error: "Please sign in to run live Crypto Toolkit checks.", code: "AUTH_REQUIRED" },
          { status: 401 },
        );
      }
      const body = (await req.json().catch(() => ({}))) as {
        tool?: string;
        input?: string;
        chain?: string;
      };
      const tool = body.tool;
      const rawInput = typeof body.input === "string" ? body.input.trim() : "";
      const rawChain = typeof body.chain === "string" ? body.chain.trim().toLowerCase() : "ethereum";
      const chain = (["ethereum", "arbitrum", "polygon", "base"].includes(rawChain)
        ? rawChain
        : "ethereum") as "ethereum" | "arbitrum" | "polygon" | "base";

      if (!tool || !["sanctions", "fraud", "tx_lookup", "gas"].includes(tool)) {
        return NextResponse.json({ error: "Invalid tool. Choose sanctions, fraud, tx_lookup, or gas." }, { status: 400 });
      }
      if (tool !== "gas" && (rawInput.length < 2 || rawInput.length > 300)) {
        return NextResponse.json({ error: "Please provide a valid wallet address, tx hash, or subject (2–300 chars)." }, { status: 400 });
      }
      if (tool === "tx_lookup" && !/^0x[a-fA-F0-9]{64}$/.test(rawInput)) {
        return NextResponse.json({ error: "Transaction hash must be a valid 0x-prefixed 64-hex-character hash." }, { status: 400 });
      }

      const { quota, quotaCookieToken } = await authService.consumeQuota(user, "ask", cookieHeader);
      const result =
        tool === "sanctions"
          ? await toolkit.checkSanctions(rawInput)
          : tool === "fraud"
            ? await toolkit.checkFraudRisk(rawInput)
            : tool === "tx_lookup"
              ? await toolkit.lookupTransaction(rawInput, chain)
              : await toolkit.checkGasPrice(chain);

      const res = NextResponse.json({ ...result, quota });
      res.headers.append(
        "Set-Cookie",
        formatSetCookie(QUOTA_COOKIE_NAME, quotaCookieToken, { maxAgeSeconds: 24 * 60 * 60, secure: secureCookie }),
      );
      return res;
    }

    if (req.method === "GET" && route === "audit-logs") {
      const entries = await audit.listRecent(100);
      return NextResponse.json({ count: entries.length, entries });
    }

    return NextResponse.json({ error: `Not found: /api/v1/${route}` }, { status: 404 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }
    if (err instanceof DailyQuotaExceededError) {
      return NextResponse.json(
        { error: err.message, code: err.code, kind: err.kind, quota: err.quota },
        { status: err.statusCode },
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}

export const GET = dispatch;
export const POST = dispatch;
export const OPTIONS = async () => new NextResponse(null, { status: 204 });
