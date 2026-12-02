import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { verifyMessage } from "viem";
import type { PrismaClient } from "@crypto-intel/db";

// =============================================================================
// Authentication & Per-User 24-Hour Request Quota Service
// =============================================================================
// Dual-mode:
//  - PostgreSQL (Prisma `User` + `ResearchJob` / `AuditLog`) when DATABASE_URL is active
//  - Serverless-resilient HMAC-SHA256 signed HttpOnly cookies + in-memory fallback
// Supports: Email/Password, Google OAuth 2.0, GitHub OAuth, EIP-191 Wallet (SIWE),
// and 1-Click Guest Reviewer. Enforces rolling 24h per-user quotas BEFORE paid calls.

export const SESSION_COOKIE_NAME = "ledgeriq_session";
export const QUOTA_COOKIE_NAME = "ledgeriq_quota";
export const OAUTH_STATE_COOKIE_NAME = "ledgeriq_oauth_state";
export const QUOTA_WINDOW_MS = 24 * 60 * 60 * 1000;

export type UserRoleType = "ANALYST" | "ADMIN" | "REVIEWER";
export type QuotaActionKind = "research" | "ask";

export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRoleType;
}

export interface QuotaBucketStatus {
  used: number;
  limit: number;
  remaining: number;
  resetAt: string | null;
}

export interface UserQuotaSnapshot {
  windowHours: 24;
  research: QuotaBucketStatus;
  ask: QuotaBucketStatus;
}

export class AuthError extends Error {
  constructor(
    readonly statusCode: 400 | 401 | 409,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export class DailyQuotaExceededError extends Error {
  readonly statusCode = 429;
  readonly code = "DAILY_QUOTA_EXCEEDED";
  constructor(
    readonly kind: QuotaActionKind,
    readonly quota: UserQuotaSnapshot,
    message: string,
  ) {
    super(message);
    this.name = "DailyQuotaExceededError";
  }
}

interface StoredMemoryUser {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  role: UserRoleType;
}

interface SessionPayload {
  uid: string;
  email: string;
  displayName: string;
  role: UserRoleType;
  iat: number;
  exp: number;
}

interface QuotaCookiePayload {
  uid: string;
  r: number[]; // research timestamps (epoch ms)
  a: number[]; // ask timestamps (epoch ms)
}

export interface AuthQuotaConfig {
  secret: string;
  dailyResearchLimit: number;
  dailyAskLimit: number;
  db?: PrismaClient;
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hex] = parts;
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function parseCookieHeader(cookieHeader: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function formatSetCookie(
  name: string,
  value: string,
  opts: { maxAgeSeconds: number; secure: boolean },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(opts.maxAgeSeconds))}`,
  ];
  if (opts.secure) parts.push("Secure");
  return parts.join("; ");
}

export class AuthQuotaService {
  private readonly signingKey: Buffer;
  private readonly memUsers = new Map<string, StoredMemoryUser>();
  private readonly memQuota = new Map<string, { research: number[]; ask: number[] }>();

  constructor(private readonly cfg: AuthQuotaConfig) {
    this.signingKey = createHmac("sha256", "ledgeriq-auth-v1").update(cfg.secret).digest();
    // Seed a ready-to-use demo analyst account for local/memory evaluation
    const demoEmail = "analyst@ledgeriq.fi";
    this.memUsers.set(demoEmail, {
      id: "00000000-0000-4000-8000-000000000001",
      email: demoEmail,
      displayName: "Lead Institutional Analyst",
      passwordHash: hashPassword("LedgerIQ2026!"),
      role: "ANALYST",
    });
  }

  get dailyResearchLimit(): number {
    return this.cfg.dailyResearchLimit;
  }

  get dailyAskLimit(): number {
    return this.cfg.dailyAskLimit;
  }

  private signPayload(obj: unknown): string {
    const body = Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
    const sig = createHmac("sha256", this.signingKey).update(body).digest("base64url");
    return `${body}.${sig}`;
  }

  private verifyPayload<T>(token: string | undefined): T | null {
    if (!token || !token.includes(".")) return null;
    const [body, sig] = token.split(".", 2);
    if (!body || !sig) return null;
    const expected = createHmac("sha256", this.signingKey).update(body).digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
      return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
    } catch {
      return null;
    }
  }

  createSessionToken(user: AuthenticatedUser): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: SessionPayload = {
      uid: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      iat: now,
      exp: now + 7 * 24 * 60 * 60,
    };
    return this.signPayload(payload);
  }

  verifySessionToken(token: string | undefined): AuthenticatedUser | null {
    const payload = this.verifyPayload<SessionPayload>(token);
    if (!payload) return null;
    if (typeof payload.exp !== "number" || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      id: payload.uid,
      email: payload.email,
      displayName: payload.displayName,
      role: payload.role,
    };
  }

  getSessionFromCookieHeader(cookieHeader: string | null | undefined): AuthenticatedUser | null {
    const cookies = parseCookieHeader(cookieHeader);
    return this.verifySessionToken(cookies[SESSION_COOKIE_NAME]);
  }

  async register(input: {
    email: string;
    password: string;
    displayName?: string;
  }): Promise<{ user: AuthenticatedUser; sessionToken: string }> {
    const email = normalizeEmail(input.email);
    const password = input.password ?? "";
    const displayName = (input.displayName?.trim() || email.split("@")[0] || "Analyst").slice(0, 64);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new AuthError(400, "INVALID_EMAIL", "Please enter a valid email address.");
    }
    if (password.length < 6) {
      throw new AuthError(400, "WEAK_PASSWORD", "Password must be at least 6 characters.");
    }

    const passwordHash = hashPassword(password);

    if (this.cfg.db) {
      try {
        const existing = await this.cfg.db.user.findUnique({ where: { email } });
        if (existing) {
          throw new AuthError(409, "EMAIL_EXISTS", "An account with this email already exists. Please sign in.");
        }
        const created = await this.cfg.db.user.create({
          data: { email, displayName, passwordHash, role: "ANALYST" },
        });
        const user: AuthenticatedUser = {
          id: created.id,
          email: created.email,
          displayName: created.displayName,
          role: created.role,
        };
        return { user, sessionToken: this.createSessionToken(user) };
      } catch (err) {
        if (err instanceof AuthError) throw err;
        // Fall through to memory store if DB is unreachable
      }
    }

    if (this.memUsers.has(email)) {
      throw new AuthError(409, "EMAIL_EXISTS", "An account with this email already exists. Please sign in.");
    }
    const created: StoredMemoryUser = {
      id: randomUUID(),
      email,
      displayName,
      passwordHash,
      role: "ANALYST",
    };
    this.memUsers.set(email, created);
    const user: AuthenticatedUser = {
      id: created.id,
      email: created.email,
      displayName: created.displayName,
      role: created.role,
    };
    return { user, sessionToken: this.createSessionToken(user) };
  }

  async login(input: {
    email: string;
    password: string;
  }): Promise<{ user: AuthenticatedUser; sessionToken: string }> {
    const email = normalizeEmail(input.email);
    const password = input.password ?? "";

    if (!email || !password) {
      throw new AuthError(400, "MISSING_CREDENTIALS", "Email and password are required.");
    }

    if (this.cfg.db) {
      try {
        const row = await this.cfg.db.user.findUnique({ where: { email } });
        if (row && row.passwordHash && verifyPassword(password, row.passwordHash)) {
          if (!row.isActive) {
            throw new AuthError(401, "ACCOUNT_DISABLED", "This account is inactive.");
          }
          const user: AuthenticatedUser = {
            id: row.id,
            email: row.email,
            displayName: row.displayName,
            role: row.role,
          };
          return { user, sessionToken: this.createSessionToken(user) };
        }
        if (row) {
          throw new AuthError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
        }
      } catch (err) {
        if (err instanceof AuthError) throw err;
        // Fall through to memory store if DB is unreachable
      }
    }

    const mem = this.memUsers.get(email);
    if (!mem || !verifyPassword(password, mem.passwordHash)) {
      throw new AuthError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }
    const user: AuthenticatedUser = {
      id: mem.id,
      email: mem.email,
      displayName: mem.displayName,
      role: mem.role,
    };
    return { user, sessionToken: this.createSessionToken(user) };
  }

  createGuestReviewerSession(clientFingerprint: string): {
    user: AuthenticatedUser;
    sessionToken: string;
  } {
    const digest = createHmac("sha256", this.signingKey)
      .update(`guest:${clientFingerprint || "anonymous"}`)
      .digest("hex")
      .slice(0, 12);
    const user: AuthenticatedUser = {
      id: `guest-${digest}`,
      email: `reviewer-${digest}@ledgeriq.guest`,
      displayName: "Guest Reviewer",
      role: "REVIEWER",
    };
    return { user, sessionToken: this.createSessionToken(user) };
  }

  /**
   * Creates a short-lived signed OAuth CSRF state token (10-minute TTL).
   */
  createOAuthState(provider: "google" | "github"): { state: string; cookieToken: string } {
    const state = randomBytes(16).toString("hex");
    const payload = {
      state,
      provider,
      exp: Math.floor(Date.now() / 1000) + 10 * 60,
    };
    return { state, cookieToken: this.signPayload(payload) };
  }

  verifyOAuthState(
    expectedProvider: "google" | "github",
    returnedState: string | null,
    cookieHeader: string | null | undefined,
  ): boolean {
    if (!returnedState) return false;
    const cookies = parseCookieHeader(cookieHeader);
    const parsed = this.verifyPayload<{ state: string; provider: string; exp: number }>(
      cookies[OAUTH_STATE_COOKIE_NAME],
    );
    if (!parsed) return false;
    if (parsed.provider !== expectedProvider) return false;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return false;
    const a = Buffer.from(parsed.state);
    const b = Buffer.from(returnedState);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /**
   * Upserts or authenticates an OAuth user (Google or GitHub) across Prisma or memory.
   */
  async loginOrCreateOAuthUser(input: {
    provider: "google" | "github";
    email: string;
    displayName: string;
  }): Promise<{ user: AuthenticatedUser; sessionToken: string }> {
    const email = normalizeEmail(input.email);
    const displayName = (input.displayName.trim() || email.split("@")[0] || "Analyst").slice(0, 64);

    if (this.cfg.db) {
      try {
        const existing = await this.cfg.db.user.findUnique({ where: { email } });
        if (existing) {
          const user: AuthenticatedUser = {
            id: existing.id,
            email: existing.email,
            displayName: existing.displayName || displayName,
            role: existing.role,
          };
          return { user, sessionToken: this.createSessionToken(user) };
        }
        const created = await this.cfg.db.user.create({
          data: { email, displayName, passwordHash: null, role: "ANALYST" },
        });
        const user: AuthenticatedUser = {
          id: created.id,
          email: created.email,
          displayName: created.displayName,
          role: created.role,
        };
        return { user, sessionToken: this.createSessionToken(user) };
      } catch {
        // Fall through to deterministic memory/stateless identity if DB unavailable
      }
    }

    const existingMem = this.memUsers.get(email);
    if (existingMem) {
      const user: AuthenticatedUser = {
        id: existingMem.id,
        email: existingMem.email,
        displayName: existingMem.displayName,
        role: existingMem.role,
      };
      return { user, sessionToken: this.createSessionToken(user) };
    }

    const deterministicId = `oauth-${input.provider}-${createHmac("sha256", this.signingKey).update(email).digest("hex").slice(0, 16)}`;
    const user: AuthenticatedUser = {
      id: deterministicId,
      email,
      displayName,
      role: "ANALYST",
    };
    return { user, sessionToken: this.createSessionToken(user) };
  }

  /**
   * Issues a short-lived signed EIP-191 wallet sign-in challenge (5-minute TTL).
   */
  createWalletChallenge(address: string, domain = "ledgeriq-fi.vercel.app"): {
    nonce: string;
    nonceToken: string;
    message: string;
  } {
    const clean = address.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(clean)) {
      throw new AuthError(400, "INVALID_WALLET", "Please provide a valid 0x-prefixed EVM wallet address.");
    }
    const nonce = randomBytes(16).toString("hex");
    const issuedAt = new Date().toISOString();
    const message = [
      `LedgerIQ wants you to sign in with your Ethereum account:`,
      clean,
      ``,
      `Sign this message to authenticate with LedgerIQ. No gas fees or on-chain transaction will be triggered.`,
      ``,
      `Domain: ${domain}`,
      `Nonce: ${nonce}`,
      `Issued At: ${issuedAt}`,
    ].join("\n");

    const nonceToken = this.signPayload({
      address: clean.toLowerCase(),
      nonce,
      message,
      exp: Math.floor(Date.now() / 1000) + 5 * 60,
    });

    return { nonce, nonceToken, message };
  }

  /**
   * Cryptographically verifies an EIP-191 wallet signature via viem and issues a session.
   */
  async verifyWalletLogin(input: {
    address: string;
    signature: string;
    nonceToken: string;
  }): Promise<{ user: AuthenticatedUser; sessionToken: string }> {
    const cleanAddr = input.address.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(cleanAddr)) {
      throw new AuthError(400, "INVALID_WALLET", "Invalid EVM wallet address.");
    }
    if (!/^0x[a-fA-F0-9]+$/.test(input.signature.trim())) {
      throw new AuthError(400, "INVALID_SIGNATURE", "Invalid wallet signature format.");
    }

    const challenge = this.verifyPayload<{
      address: string;
      nonce: string;
      message: string;
      exp: number;
    }>(input.nonceToken);

    if (!challenge || challenge.exp < Math.floor(Date.now() / 1000)) {
      throw new AuthError(401, "CHALLENGE_EXPIRED", "Wallet sign-in challenge expired. Please try again.");
    }
    if (challenge.address !== cleanAddr.toLowerCase()) {
      throw new AuthError(401, "ADDRESS_MISMATCH", "Signed wallet address does not match challenge.");
    }

    const valid = await verifyMessage({
      address: cleanAddr as `0x${string}`,
      message: challenge.message,
      signature: input.signature.trim() as `0x${string}`,
    }).catch(() => false);

    if (!valid) {
      throw new AuthError(401, "SIGNATURE_INVALID", "Wallet cryptographic signature verification failed.");
    }

    const shortLabel = `${cleanAddr.slice(0, 6)}…${cleanAddr.slice(-4)}`;
    const walletEmail = `${cleanAddr.toLowerCase()}@wallet.ledgeriq`;

    if (this.cfg.db) {
      try {
        const existing = await this.cfg.db.user.findUnique({ where: { email: walletEmail } });
        if (existing) {
          const user: AuthenticatedUser = {
            id: existing.id,
            email: existing.email,
            displayName: existing.displayName,
            role: existing.role,
          };
          return { user, sessionToken: this.createSessionToken(user) };
        }
        const created = await this.cfg.db.user.create({
          data: { email: walletEmail, displayName: shortLabel, passwordHash: null, role: "ANALYST" },
        });
        const user: AuthenticatedUser = {
          id: created.id,
          email: created.email,
          displayName: created.displayName,
          role: created.role,
        };
        return { user, sessionToken: this.createSessionToken(user) };
      } catch {
        // Fallback to deterministic wallet ID
      }
    }

    const user: AuthenticatedUser = {
      id: `wallet-${cleanAddr.toLowerCase()}`,
      email: walletEmail,
      displayName: shortLabel,
      role: "ANALYST",
    };
    return { user, sessionToken: this.createSessionToken(user) };
  }

  private pruneWindow(timestamps: number[], nowMs: number): number[] {
    const cutoff = nowMs - QUOTA_WINDOW_MS;
    return timestamps.filter((t) => Number.isFinite(t) && t > cutoff && t <= nowMs + 60_000).sort((a, b) => a - b);
  }

  private mergeTimestamps(lists: number[][], nowMs: number): number[] {
    const seen = new Set<number>();
    for (const list of lists) {
      for (const ts of list) {
        if (Number.isFinite(ts)) seen.add(ts);
      }
    }
    return this.pruneWindow([...seen], nowMs);
  }

  private async readMergedHistory(
    userId: string,
    cookieHeader: string | null | undefined,
    nowMs: number,
  ): Promise<{ research: number[]; ask: number[] }> {
    const cookies = parseCookieHeader(cookieHeader);
    const cookieData = this.verifyPayload<QuotaCookiePayload>(cookies[QUOTA_COOKIE_NAME]);
    const cookieResearch = cookieData && cookieData.uid === userId && Array.isArray(cookieData.r) ? cookieData.r : [];
    const cookieAsk = cookieData && cookieData.uid === userId && Array.isArray(cookieData.a) ? cookieData.a : [];

    const mem = this.memQuota.get(userId) ?? { research: [], ask: [] };
    let dbResearch: number[] = [];
    let dbAsk: number[] = [];

    if (this.cfg.db) {
      try {
        const since = new Date(nowMs - QUOTA_WINDOW_MS);
        const logs = await this.cfg.db.auditLog.findMany({
          where: {
            entityType: "UserQuota",
            entityId: userId,
            action: { in: ["USER_QUOTA_RESEARCH", "USER_QUOTA_ASK"] },
            createdAt: { gte: since },
          },
          select: { action: true, createdAt: true },
          orderBy: { createdAt: "asc" },
        });
        dbResearch = logs.filter((l) => l.action === "USER_QUOTA_RESEARCH").map((l) => l.createdAt.getTime());
        dbAsk = logs.filter((l) => l.action === "USER_QUOTA_ASK").map((l) => l.createdAt.getTime());
      } catch {
        // Fallback to memory + signed cookie if DB is unavailable
      }
    }

    const merged = {
      research: this.mergeTimestamps([mem.research, cookieResearch, dbResearch], nowMs),
      ask: this.mergeTimestamps([mem.ask, cookieAsk, dbAsk], nowMs),
    };
    this.memQuota.set(userId, merged);
    return merged;
  }

  private buildSnapshot(history: { research: number[]; ask: number[] }): UserQuotaSnapshot {
    const makeBucket = (timestamps: number[], limit: number): QuotaBucketStatus => {
      const used = timestamps.length;
      const remaining = Math.max(0, limit - used);
      const resetAt = used > 0 ? new Date(timestamps[0]! + QUOTA_WINDOW_MS).toISOString() : null;
      return { used, limit, remaining, resetAt };
    };
    return {
      windowHours: 24,
      research: makeBucket(history.research, this.cfg.dailyResearchLimit),
      ask: makeBucket(history.ask, this.cfg.dailyAskLimit),
    };
  }

  async getQuotaStatus(
    userId: string,
    cookieHeader?: string | null,
    nowMs = Date.now(),
  ): Promise<UserQuotaSnapshot> {
    const history = await this.readMergedHistory(userId, cookieHeader, nowMs);
    return this.buildSnapshot(history);
  }

  async consumeQuota(
    user: AuthenticatedUser,
    kind: QuotaActionKind,
    cookieHeader?: string | null,
    nowMs = Date.now(),
  ): Promise<{ quota: UserQuotaSnapshot; quotaCookieToken: string }> {
    const history = await this.readMergedHistory(user.id, cookieHeader, nowMs);
    const snapshotBefore = this.buildSnapshot(history);
    const bucket = kind === "research" ? snapshotBefore.research : snapshotBefore.ask;

    if (bucket.used >= bucket.limit) {
      const resetLabel = bucket.resetAt
        ? new Date(bucket.resetAt).toUTCString()
        : "within 24 hours";
      throw new DailyQuotaExceededError(
        kind,
        snapshotBefore,
        kind === "research"
          ? `24-hour research limit reached (${bucket.used}/${bucket.limit} audits). Next slot resets at ${resetLabel}.`
          : `24-hour AI analyst query limit reached (${bucket.used}/${bucket.limit} queries). Next slot resets at ${resetLabel}.`,
      );
    }

    if (kind === "research") {
      history.research = [...history.research, nowMs];
    } else {
      history.ask = [...history.ask, nowMs];
    }
    this.memQuota.set(user.id, history);

    if (this.cfg.db) {
      try {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id);
        await this.cfg.db.auditLog.create({
          data: {
            actorType: "USER",
            userId: isUuid ? user.id : null,
            action: kind === "research" ? "USER_QUOTA_RESEARCH" : "USER_QUOTA_ASK",
            entityType: "UserQuota",
            entityId: user.id,
            severity: "INFO",
            metadataJson: { kind, timestampMs: nowMs },
          },
        });
      } catch {
        // Non-fatal; signed cookie + memory still enforce the limit
      }
    }

    const quota = this.buildSnapshot(history);
    const quotaCookieToken = this.signPayload({
      uid: user.id,
      r: history.research.slice(-50),
      a: history.ask.slice(-100),
    } satisfies QuotaCookiePayload);

    return { quota, quotaCookieToken };
  }
}
