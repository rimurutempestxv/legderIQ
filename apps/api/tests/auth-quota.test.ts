import { describe, expect, it } from "vitest";
import {
  AuthError,
  AuthQuotaService,
  DailyQuotaExceededError,
  QUOTA_COOKIE_NAME,
  QUOTA_WINDOW_MS,
} from "../src/modules/auth/service.js";

describe("AuthQuotaService — Login, Signed Sessions & 24-Hour Per-User Quotas", () => {
  it("registers a new user, verifies login password, and issues a valid signed session token", async () => {
    const auth = new AuthQuotaService({
      secret: "unit-test-secret-at-least-32-chars-long",
      dailyResearchLimit: 3,
      dailyAskLimit: 15,
    });

    const reg = await auth.register({
      email: "trader@fund.io",
      password: "StrongPassword123",
      displayName: "Quant Trader",
    });

    expect(reg.user.email).toBe("trader@fund.io");
    expect(reg.user.displayName).toBe("Quant Trader");
    expect(auth.verifySessionToken(reg.sessionToken)?.id).toBe(reg.user.id);

    const logged = await auth.login({ email: "TRADER@fund.io", password: "StrongPassword123" });
    expect(logged.user.id).toBe(reg.user.id);

    await expect(
      auth.login({ email: "trader@fund.io", password: "WrongPassword" }),
    ).rejects.toThrow(AuthError);
  });

  it("enforces rolling 24-hour per-user request limits and persists across serverless cold starts via signed cookie", async () => {
    const secret = "unit-test-secret-at-least-32-chars-long";
    const authInstanceA = new AuthQuotaService({
      secret,
      dailyResearchLimit: 2,
      dailyAskLimit: 5,
    });

    const { user } = await authInstanceA.register({
      email: "analyst@desk.io",
      password: "Password123!",
    });

    const t0 = Date.UTC(2026, 11, 2, 12, 0, 0);
    const r1 = await authInstanceA.consumeQuota(user, "research", null, t0);
    expect(r1.quota.research.used).toBe(1);
    expect(r1.quota.research.remaining).toBe(1);

    // Simulate Vercel cold start: brand-new AuthQuotaService instance receiving only the signed quota cookie
    const authInstanceB = new AuthQuotaService({
      secret,
      dailyResearchLimit: 2,
      dailyAskLimit: 5,
    });
    const cookieHeader1 = `${QUOTA_COOKIE_NAME}=${encodeURIComponent(r1.quotaCookieToken)}`;

    const r2 = await authInstanceB.consumeQuota(user, "research", cookieHeader1, t0 + 60_000);
    expect(r2.quota.research.used).toBe(2);
    expect(r2.quota.research.remaining).toBe(0);

    // 3rd request within 24h MUST be rejected with HTTP 429 DailyQuotaExceededError
    const cookieHeader2 = `${QUOTA_COOKIE_NAME}=${encodeURIComponent(r2.quotaCookieToken)}`;
    await expect(
      authInstanceB.consumeQuota(user, "research", cookieHeader2, t0 + 120_000),
    ).rejects.toThrow(DailyQuotaExceededError);

    // After 24h + 1s, oldest slot expires and user can request again
    const rAfter24h = await authInstanceB.consumeQuota(
      user,
      "research",
      cookieHeader2,
      t0 + QUOTA_WINDOW_MS + 1000,
    );
    expect(rAfter24h.quota.research.used).toBe(2);
    expect(rAfter24h.quota.research.remaining).toBe(0);
  });
});
