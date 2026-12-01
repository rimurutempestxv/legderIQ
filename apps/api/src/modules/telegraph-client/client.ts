import { randomBytes, createHash } from "node:crypto";
import { Decimal } from "decimal.js";
import { createPublicClient, defineChain, http, parseAbi } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";

// =============================================================================
// Telegraph Protocol Client (Module #3)
// =============================================================================
// Supports:
//  1. Direct Ethereum Sepolia Escrow (scheme: "escrow", network: "eip155:11155111")
//     using EIP-191 personal_sign authorizations against Ledger Diamond.
//  2. Anjoman API Key Mode (Authorization: Bearer anjoman_...) via backend.telegraphprotocol.com.
//
// Strictly REJECTS silent fallback to Base Sepolia (eip155:84532) or Solana x402.
// All financial amounts computed via BigInt (uUSDC) and decimal.js (USD).

export const SEPOLIA_CHAIN_ID = 11155111;
export const SEPOLIA_CAIP2 = "eip155:11155111";
export const DEFAULT_TELEGRAPH_DIAMOND = "0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b" as const;

export class SettlementPolicyError extends Error {
  readonly code = "SETTLEMENT_POLICY_VIOLATION";
  constructor(message: string) {
    super(message);
    this.name = "SettlementPolicyError";
  }
}

export class TelegraphCredentialsError extends Error {
  readonly code = "TELEGRAPH_CREDENTIALS_MISSING";
  constructor(message: string) {
    super(message);
    this.name = "TelegraphCredentialsError";
  }
}

export interface TelegraphClientConfig {
  nodeUrl: string;
  apiUrl: string;
  sepoliaRpcUrl: string;
  diamondAddress: `0x${string}`;
  authMode: "sepolia_escrow" | "anjoman_key";
  privateKey?: `0x${string}`;
  apiKey?: string;
  maxBudgetUusdc: number;
  requestTimeoutMs: number;
  fetchImpl?: typeof fetch;
}

export interface EscrowChallengeAccept {
  scheme: string;
  network: string;
  payTo: string;
  amount: string; // uUSDC integer string
  price?: string;
  extra?: {
    message?: string;
    resource?: string;
    signWith?: string;
    description?: string;
  };
}

export interface TelegraphAskInput {
  intentId: string;
  params?: Record<string, unknown>;
  query?: string;
  minerSlug?: string;
  maxBudgetUusdc?: number;
  timeoutMs?: number;
  dryRun?: boolean;
}

export interface TelegraphEscrowAuthorization {
  from: `0x${string}`;
  to: string;
  value: string;
  validAfter: string;
  validBefore: string;
  nonce: `0x${string}`;
}

export interface TelegraphAskExecutionResult {
  outcome: "SUCCEEDED" | "PARTIAL" | "REFUSED" | "FAILED" | "DRY_RUN";
  httpStatus: number;
  endpointUrl: string;
  settlementRail: "SEPOLIA_ESCROW" | "ANJOMAN_ESCROW";
  settlementNetwork: typeof SEPOLIA_CAIP2;
  requestPayload: Record<string, unknown>;
  rawResponseBody: unknown;
  rawReceiptHeader: string | null;
  parsedReceipt: Record<string, unknown> | null;
  receiptHash: string | null;
  quotedUusdc: bigint;
  billedUusdc: bigint;
  billedUsd: Decimal;
  payerAddress: string;
  payeeContract: string;
  authorization?: TelegraphEscrowAuthorization;
  minerSlug: string | null;
  externalRequestId: string | null;
  fulfillmentStatus: string | null;
  ledgerEpoch: number | null;
  errorMessage: string | null;
}

export interface SepoliaEscrowAccountStatus {
  address: `0x${string}`;
  network: typeof SEPOLIA_CAIP2;
  diamondContract: `0x${string}`;
  usdcToken: `0x${string}`;
  walletEthWei: string;
  walletUsdcUusdc: string;
  escrowAvailableUusdc: string;
  escrowAvailableUsd: string;
  escrowBalanceUusdc: string;
  escrowDepositedUusdc: string;
  escrowUnbilledUusdc: string;
}

const DIAMOND_ABI = parseAbi(["function usdcToken() view returns (address)"]);
const ERC20_ABI = parseAbi(["function balanceOf(address owner) view returns (uint256)"]);

export function uusdcToDecimalUsd(uusdc: bigint): Decimal {
  return new Decimal(uusdc.toString()).div(1_000_000);
}

export function parseUusdcBigInt(raw: unknown): bigint {
  if (typeof raw === "bigint") return raw;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
    return BigInt(Math.round(raw));
  }
  if (typeof raw === "string") {
    const cleaned = raw.trim();
    if (/^\d+$/.test(cleaned)) return BigInt(cleaned);
    if (/^\$?\d+(\.\d+)?$/.test(cleaned)) {
      const dec = new Decimal(cleaned.replace(/^\$/, "")).mul(1_000_000).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
      return BigInt(dec.toFixed(0));
    }
  }
  return 0n;
}

export class TelegraphClient {
  private readonly account?: PrivateKeyAccount;
  private readonly fetchFn: typeof fetch;
  private readonly sepoliaClient;

  constructor(private readonly cfg: TelegraphClientConfig) {
    this.fetchFn = cfg.fetchImpl ?? fetch;
    if (cfg.privateKey) {
      this.account = privateKeyToAccount(cfg.privateKey);
    }
    const sepoliaChain = defineChain({
      id: SEPOLIA_CHAIN_ID,
      name: "Ethereum Sepolia",
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: { default: { http: [cfg.sepoliaRpcUrl] } },
    });
    this.sepoliaClient = createPublicClient({
      chain: sepoliaChain,
      transport: http(cfg.sepoliaRpcUrl),
    });
  }

  get nodeBaseUrl(): string {
    return this.cfg.nodeUrl.replace(/\/+$/, "");
  }

  get apiBaseUrl(): string {
    return this.cfg.apiUrl.replace(/\/+$/, "");
  }

  get walletAddress(): `0x${string}` | null {
    return this.account?.address ?? null;
  }

  hasLiveCredentials(): boolean {
    if (this.cfg.authMode === "anjoman_key") {
      return Boolean(this.cfg.apiKey && this.cfg.apiKey.length > 0);
    }
    return Boolean(this.account);
  }

  /**
   * Reads live Sepolia wallet & Telegraph escrow ledger balance for an address.
   */
  async getEscrowAccountStatus(address?: `0x${string}`): Promise<SepoliaEscrowAccountStatus> {
    const target = address ?? this.account?.address;
    if (!target) {
      throw new TelegraphCredentialsError("No Sepolia wallet address available to check escrow status.");
    }
    const usdcToken = await this.sepoliaClient.readContract({
      address: this.cfg.diamondAddress,
      abi: DIAMOND_ABI,
      functionName: "usdcToken",
    });

    const [walletUsdc, walletEth, ledgerRes] = await Promise.all([
      this.sepoliaClient.readContract({
        address: usdcToken,
        abi: ERC20_ABI,
        functionName: "balanceOf",
        args: [target],
      }),
      this.sepoliaClient.getBalance({ address: target }),
      this.fetchFn(`${this.nodeBaseUrl}/v1/ledger/account/${target}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      }),
    ]);

    const ledgerBody = (ledgerRes.ok ? await ledgerRes.json() : {}) as Record<string, unknown>;
    const avail = parseUusdcBigInt(ledgerBody.available);
    const bal = parseUusdcBigInt(ledgerBody.balance);
    const dep = parseUusdcBigInt(ledgerBody.deposited);
    const unbilled = parseUusdcBigInt(ledgerBody.unbilled);

    return {
      address: target,
      network: SEPOLIA_CAIP2,
      diamondContract: this.cfg.diamondAddress,
      usdcToken,
      walletEthWei: walletEth.toString(),
      walletUsdcUusdc: walletUsdc.toString(),
      escrowAvailableUusdc: avail.toString(),
      escrowAvailableUsd: uusdcToDecimalUsd(avail).toFixed(6),
      escrowBalanceUusdc: bal.toString(),
      escrowDepositedUusdc: dep.toString(),
      escrowUnbilledUusdc: unbilled.toString(),
    };
  }

  /**
   * Parses HTTP 402 accepts[] from either the base64 `payment-required` header
   * or JSON body and strictly extracts ONLY the Ethereum Sepolia escrow challenge.
   */
  extractSepoliaEscrowChallenge(res: Response, body: unknown): EscrowChallengeAccept {
    const candidates: EscrowChallengeAccept[] = [];

    const headerVal = res.headers.get("payment-required");
    if (headerVal) {
      try {
        const decoded = JSON.parse(Buffer.from(headerVal, "base64").toString("utf8")) as {
          accepts?: EscrowChallengeAccept[];
        };
        if (Array.isArray(decoded.accepts)) {
          candidates.push(...decoded.accepts);
        }
      } catch {
        // Fallback to JSON body accepts
      }
    }

    if (candidates.length === 0 && body && typeof body === "object" && Array.isArray((body as { accepts?: unknown }).accepts)) {
      candidates.push(...((body as { accepts: EscrowChallengeAccept[] }).accepts));
    }

    const sepoliaEscrow = candidates.find(
      (a) => a.scheme === "escrow" && a.network === SEPOLIA_CAIP2,
    );

    if (!sepoliaEscrow) {
      const offered = candidates.map((c) => `${c.scheme}@${c.network}`).join(", ") || "none";
      throw new SettlementPolicyError(
        `Telegraph node did not offer Ethereum Sepolia escrow (${SEPOLIA_CAIP2}). Offered rails: [${offered}]. Refusing to fall back to Base Sepolia or x402.`,
      );
    }

    if (sepoliaEscrow.payTo.toLowerCase() !== this.cfg.diamondAddress.toLowerCase()) {
      throw new SettlementPolicyError(
        `Escrow payTo contract mismatch: expected ${this.cfg.diamondAddress}, received ${sepoliaEscrow.payTo}.`,
      );
    }

    return sepoliaEscrow;
  }

  /**
   * Builds and EIP-191 signs the X-PAYMENT header for Ethereum Sepolia escrow.
   */
  async buildSepoliaEscrowHeader(
    req: EscrowChallengeAccept,
  ): Promise<{ headerValue: string; authorization: TelegraphEscrowAuthorization }> {
    if (!this.account) {
      throw new TelegraphCredentialsError(
        "TELEGRAPH_PRIVATE_KEY is required for direct Ethereum Sepolia escrow signing.",
      );
    }

    const template = req.extra?.message;
    if (!template || template.trim().length === 0) {
      throw new SettlementPolicyError("Telegraph Sepolia escrow challenge did not include a signing message template.");
    }

    const amountStr = req.amount ? String(parseUusdcBigInt(req.amount)) : String(parseUusdcBigInt(req.price));
    if (amountStr === "0") {
      throw new SettlementPolicyError("Telegraph Sepolia escrow challenge returned zero or invalid amount.");
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const authorization: TelegraphEscrowAuthorization = {
      from: this.account.address,
      to: req.payTo,
      value: amountStr,
      validAfter: String(nowSec - 10),
      validBefore: String(nowSec + 60), // Node allows up to 2m validity window
      nonce: `0x${randomBytes(32).toString("hex")}`,
    };

    // Node verifies message with lowercased wallet address
    const message = template
      .replaceAll("{from}", authorization.from.toLowerCase())
      .replaceAll("{nonce}", authorization.nonce)
      .replaceAll("{validAfter}", authorization.validAfter)
      .replaceAll("{validBefore}", authorization.validBefore);

    const signature = await this.account.signMessage({ message });

    const envelope = {
      x402Version: 2,
      scheme: "escrow",
      network: req.network,
      payload: {
        signature,
        authorization,
      },
    };

    return {
      headerValue: Buffer.from(JSON.stringify(envelope), "utf8").toString("base64"),
      authorization,
    };
  }

  /**
   * Executes a live Telegraph intelligence ask using either:
   *  - Direct Ethereum Sepolia escrow (`sepolia_escrow`)
   *  - Anjoman API Key (`anjoman_key`)
   */
  async executeAsk(input: TelegraphAskInput): Promise<TelegraphAskExecutionResult> {
    if (this.cfg.authMode === "anjoman_key") {
      return this.executeViaAnjomanKey(input);
    }
    return this.executeViaSepoliaEscrow(input);
  }

  private buildRequestBody(input: TelegraphAskInput, includeMaxBudget = true): Record<string, unknown> {
    const body: Record<string, unknown> = {
      intent: input.intentId.trim().toUpperCase(),
    };
    if (input.params && Object.keys(input.params).length > 0) {
      body.params = input.params;
    }
    if (input.query && input.query.trim().length > 0) {
      body.query = input.query.trim();
    }
    // Single-miner calls and Anjoman backend (/engine/ask) do not accept max_budget_usdc
    const budget = input.maxBudgetUusdc ?? this.cfg.maxBudgetUusdc;
    if (includeMaxBudget && !input.minerSlug && budget > 0) {
      body.max_budget_usdc = Math.min(budget, 260_000);
    }
    return body;
  }

  private async executeViaSepoliaEscrow(input: TelegraphAskInput): Promise<TelegraphAskExecutionResult> {
    const path = input.minerSlug
      ? `/engine/v1/ask/${encodeURIComponent(input.minerSlug)}`
      : "/engine/v1/ask";
    const endpointUrl = `${this.nodeBaseUrl}${path}`;
    const requestPayload = this.buildRequestBody(input);

    const timeoutMs = input.timeoutMs ?? this.cfg.requestTimeoutMs;
    const send = async (extraHeaders: Record<string, string> = {}) =>
      this.fetchFn(endpointUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...extraHeaders,
        },
        body: JSON.stringify(requestPayload),
        signal: AbortSignal.timeout(timeoutMs),
      });

    // Step 1: Unpaid probe to obtain live 402 Sepolia escrow challenge
    const probeRes = await send();
    const probeBody = await readSafeJson(probeRes);

    // If node answers without requiring payment (rare / free endpoint)
    if (probeRes.status !== 402) {
      return this.buildSuccessOrFailResult({
        res: probeRes,
        body: probeBody,
        endpointUrl,
        requestPayload,
        settlementRail: "SEPOLIA_ESCROW",
        quotedUusdc: 0n,
        payerAddress: this.account?.address ?? "unauthenticated",
        payeeContract: this.cfg.diamondAddress,
      });
    }

    // Step 2: Strictly extract & validate Ethereum Sepolia escrow challenge
    const challenge = this.extractSepoliaEscrowChallenge(probeRes, probeBody);
    const quotedUusdc = parseUusdcBigInt(challenge.amount || challenge.price);

    // Dry-run stops BEFORE signing or spending while proving live 402 connectivity
    if (input.dryRun) {
      return {
        outcome: "DRY_RUN",
        httpStatus: 402,
        endpointUrl,
        settlementRail: "SEPOLIA_ESCROW",
        settlementNetwork: SEPOLIA_CAIP2,
        requestPayload,
        rawResponseBody: probeBody,
        rawReceiptHeader: null,
        parsedReceipt: null,
        receiptHash: null,
        quotedUusdc,
        billedUusdc: 0n,
        billedUsd: new Decimal(0),
        payerAddress: this.account?.address ?? "dry-run-no-wallet",
        payeeContract: challenge.payTo,
        minerSlug: input.minerSlug ?? null,
        externalRequestId: null,
        fulfillmentStatus: "dry_run",
        ledgerEpoch: null,
        errorMessage: null,
      };
    }

    // Step 3: Sign EIP-191 Sepolia escrow authorization and submit paid request
    const { headerValue, authorization } = await this.buildSepoliaEscrowHeader(challenge);
    const paidRes = await send({ "X-PAYMENT": headerValue });
    const paidBody = await readSafeJson(paidRes);

    return this.buildSuccessOrFailResult({
      res: paidRes,
      body: paidBody,
      endpointUrl,
      requestPayload,
      settlementRail: "SEPOLIA_ESCROW",
      quotedUusdc,
      payerAddress: authorization.from,
      payeeContract: challenge.payTo,
      authorization,
    });
  }

  private async executeViaAnjomanKey(input: TelegraphAskInput): Promise<TelegraphAskExecutionResult> {
    const path = input.minerSlug
      ? `/engine/ask/${encodeURIComponent(input.minerSlug)}`
      : "/engine/ask";
    const endpointUrl = `${this.apiBaseUrl}${path}`;
    const requestPayload = this.buildRequestBody(input, false);

    if (input.dryRun) {
      return {
        outcome: "DRY_RUN",
        httpStatus: 200,
        endpointUrl,
        settlementRail: "ANJOMAN_ESCROW",
        settlementNetwork: SEPOLIA_CAIP2,
        requestPayload,
        rawResponseBody: { dryRun: true, mode: "anjoman_key" },
        rawReceiptHeader: null,
        parsedReceipt: null,
        receiptHash: null,
        quotedUusdc: 10_000n,
        billedUusdc: 0n,
        billedUsd: new Decimal(0),
        payerAddress: "anjoman-api-key",
        payeeContract: this.cfg.diamondAddress,
        minerSlug: input.minerSlug ?? null,
        externalRequestId: null,
        fulfillmentStatus: "dry_run",
        ledgerEpoch: null,
        errorMessage: null,
      };
    }

    if (!this.cfg.apiKey) {
      throw new TelegraphCredentialsError("TELEGRAPH_API_KEY (anjoman_...) is required in anjoman_key mode.");
    }

    const res = await this.fetchFn(endpointUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.cfg.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(requestPayload),
      signal: AbortSignal.timeout(input.timeoutMs ?? this.cfg.requestTimeoutMs),
    });

    const rawBody = await readSafeJson(res);
    const wrapped = rawBody && typeof rawBody === "object" ? (rawBody as Record<string, unknown>) : {};
    const engineResult = wrapped.result ?? rawBody;
    const receiptObj =
      wrapped.receipt && typeof wrapped.receipt === "object"
        ? (wrapped.receipt as Record<string, unknown>)
        : null;

    return this.buildSuccessOrFailResult({
      res,
      body: engineResult,
      endpointUrl,
      requestPayload,
      settlementRail: "ANJOMAN_ESCROW",
      quotedUusdc: parseUusdcBigInt(receiptObj?.amount_uusdc ?? 10_000n),
      payerAddress: "anjoman-account-escrow",
      payeeContract: this.cfg.diamondAddress,
      overrideReceipt: receiptObj,
    });
  }

  private buildSuccessOrFailResult(args: {
    res: Response;
    body: unknown;
    endpointUrl: string;
    requestPayload: Record<string, unknown>;
    settlementRail: "SEPOLIA_ESCROW" | "ANJOMAN_ESCROW";
    quotedUusdc: bigint;
    payerAddress: string;
    payeeContract: string;
    authorization?: TelegraphEscrowAuthorization;
    overrideReceipt?: Record<string, unknown> | null;
  }): TelegraphAskExecutionResult {
    const rawReceiptHeader =
      args.res.headers.get("X-PAYMENT-RESPONSE") ?? args.res.headers.get("PAYMENT-RESPONSE");
    let parsedReceipt: Record<string, unknown> | null = args.overrideReceipt ?? null;

    if (!parsedReceipt && rawReceiptHeader) {
      try {
        parsedReceipt = JSON.parse(Buffer.from(rawReceiptHeader, "base64").toString("utf8")) as Record<
          string,
          unknown
        >;
      } catch {
        parsedReceipt = { rawHeader: rawReceiptHeader };
      }
    }

    const bodyObj = args.body && typeof args.body === "object" ? (args.body as Record<string, unknown>) : {};
    const fulfillment =
      bodyObj.fulfillment && typeof bodyObj.fulfillment === "object"
        ? (bodyObj.fulfillment as Record<string, unknown>)
        : null;

    const isSuccess = args.res.status >= 200 && args.res.status < 300;
    const isRefused = args.res.status === 402;
    const fulfillmentStatus =
      typeof fulfillment?.status === "string"
        ? fulfillment.status
        : typeof bodyObj.status === "string"
          ? bodyObj.status
          : null;

    let outcome: TelegraphAskExecutionResult["outcome"] = "FAILED";
    if (isSuccess) {
      outcome = fulfillmentStatus?.toLowerCase() === "partial" ? "PARTIAL" : "SUCCEEDED";
    } else if (isRefused) {
      outcome = "REFUSED";
    }

    // Escrow bills ONLY delivered asks; sum fulfillment.payments[] if present
    let billedUusdc = 0n;
    if (isSuccess) {
      const paymentRows = Array.isArray(fulfillment?.payments) ? fulfillment.payments : [];
      if (paymentRows.length > 0) {
        billedUusdc = paymentRows.reduce((sum: bigint, row: unknown) => {
          const r = row && typeof row === "object" ? (row as Record<string, unknown>) : {};
          return sum + parseUusdcBigInt(r.amount_uusdc);
        }, 0n);
      } else if (parsedReceipt?.amount_uusdc !== undefined) {
        billedUusdc = parseUusdcBigInt(parsedReceipt.amount_uusdc);
      } else {
        billedUusdc = args.quotedUusdc;
      }
      if (args.quotedUusdc > 0n && billedUusdc > args.quotedUusdc) {
        billedUusdc = args.quotedUusdc;
      }
    }

    const receiptHash = extractReceiptHash(parsedReceipt, rawReceiptHeader, bodyObj);
    const minerSlug = extractMinerSlug(bodyObj, fulfillment, parsedReceipt);
    const externalRequestId = extractExternalRequestId(bodyObj, parsedReceipt);
    const ledgerEpoch = extractLedgerEpoch(parsedReceipt, bodyObj);
    const detailMsg = Array.isArray(bodyObj.message)
      ? bodyObj.message.map(String).join("; ")
      : typeof bodyObj.message === "string"
        ? bodyObj.message
        : null;
    const errorMessage = isSuccess
      ? null
      : String(bodyObj.reason ?? detailMsg ?? bodyObj.error ?? `HTTP ${args.res.status}`);

    return {
      outcome,
      httpStatus: args.res.status,
      endpointUrl: args.endpointUrl,
      settlementRail: args.settlementRail,
      settlementNetwork: SEPOLIA_CAIP2,
      requestPayload: args.requestPayload,
      rawResponseBody: args.body,
      rawReceiptHeader,
      parsedReceipt,
      receiptHash,
      quotedUusdc: args.quotedUusdc,
      billedUusdc,
      billedUsd: uusdcToDecimalUsd(billedUusdc),
      payerAddress: args.payerAddress,
      payeeContract: args.payeeContract,
      authorization: args.authorization,
      minerSlug,
      externalRequestId,
      fulfillmentStatus,
      ledgerEpoch,
      errorMessage,
    };
  }
}

async function readSafeJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { rawText: text };
  }
}

function extractReceiptHash(
  receipt: Record<string, unknown> | null,
  rawHeader: string | null,
  body: Record<string, unknown>,
): string | null {
  for (const candidate of [
    receipt?.receipt_hash,
    receipt?.receiptHash,
    receipt?.transaction,
    receipt?.tx_hash,
    receipt?.id,
    body.receipt_hash,
    body.receipt_id,
  ]) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  if (rawHeader) {
    return `sha256:${createHash("sha256").update(rawHeader).digest("hex")}`;
  }
  return null;
}

function extractMinerSlug(
  body: Record<string, unknown>,
  fulfillment: Record<string, unknown> | null,
  receipt: Record<string, unknown> | null,
): string | null {
  for (const candidate of [
    body.miner_slug,
    body.miner,
    body.miner_name,
    body.miner_id,
    (body.routed_miner as Record<string, unknown> | undefined)?.slug,
    receipt?.miner_slug,
    receipt?.miner_name,
  ]) {
    if (typeof candidate === "string" && candidate.trim().length > 0) return candidate.trim();
  }
  const payments = Array.isArray(fulfillment?.payments) ? fulfillment.payments : [];
  if (payments.length > 0) {
    const first = payments[0] as Record<string, unknown>;
    if (typeof first.miner_slug === "string") return first.miner_slug;
    if (typeof first.miner === "string") return first.miner;
    if (typeof first.miner_name === "string") return first.miner_name;
  }
  return null;
}

function extractExternalRequestId(
  body: Record<string, unknown>,
  receipt: Record<string, unknown> | null,
): string | null {
  for (const candidate of [body.request_id, body.requestId, receipt?.request_id, receipt?.nonce]) {
    if (typeof candidate === "string" && candidate.trim().length > 0) return candidate.trim();
  }
  return null;
}

function extractLedgerEpoch(
  receipt: Record<string, unknown> | null,
  body: Record<string, unknown>,
): number | null {
  for (const candidate of [receipt?.epoch, receipt?.ledger_epoch, body.epoch]) {
    if (typeof candidate === "number" && Number.isInteger(candidate)) return candidate;
  }
  return null;
}
