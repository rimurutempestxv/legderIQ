import { Decimal } from "decimal.js";
import { TELEGRAPH_INTENTS } from "@crypto-intel/shared";
import { ProviderManager } from "../provider-manager/service.js";
import { SEPOLIA_CAIP2, TelegraphClient, type TelegraphAskExecutionResult } from "../telegraph-client/client.js";
import type { AuditLogger } from "../audit-logging/service.js";

// =============================================================================
// Everyday Crypto Toolkit Service (Live Receipt-Backed Telegraph Utilities)
// =============================================================================
// Powers 4 retail-friendly on-chain safety & fee tools backed by live Telegraph
// intents with non-ZK fast miner routing + single automatic fallback retry:
//  1. SANCTIONS_SCREENING_MATCH_GENERAL (OFAC / EU / UN wallet & entity check)
//  2. FRAUD_DETECTION_GENERAL           (Wallet / tx / scheme fraud risk score)
//  3. ONCHAIN_TX_LOOKUP_GENERAL         (Plain-English tx hash explainer)
//  4. GAS_PRICE_GENERAL                 (Live Gwei + USD transfer fee tracker)

export type ToolkitToolId = "sanctions" | "fraud" | "tx_lookup" | "gas";
export type ToolkitChain = "ethereum" | "arbitrum" | "polygon" | "base";

export interface ToolkitReceiptMeta {
  settlementNetwork: string;
  settlementRail: string;
  billedUsd: string;
  minerSlug: string | null;
  operatorHost: string;
  receiptHash: string | null;
  httpStatus: number;
}

export interface ToolkitRunResult {
  tool: ToolkitToolId;
  intentId: string;
  status: "SUCCEEDED" | "PARTIAL" | "DRY_RUN" | "FAILED";
  severity: "safe" | "caution" | "danger" | "info";
  headline: string;
  plainEnglish: string;
  data: Record<string, unknown>;
  disclaimer: string;
  receipt: ToolkitReceiptMeta;
  rawResponse: unknown;
  checkedAt: string;
}

function unwrapAnswer(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  for (const cand of [
    obj.answer,
    (obj.result as Record<string, unknown> | undefined)?.answer,
    obj.result,
    obj.data,
    obj,
  ]) {
    if (cand && typeof cand === "object" && !Array.isArray(cand)) {
      const rec = cand as Record<string, unknown>;
      if (Object.keys(rec).length > 0) return rec;
    }
  }
  return {};
}

function parseBoolLoose(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return raw === 1 ? true : raw === 0 ? false : null;
  if (typeof raw === "string") {
    const s = raw.trim().toLowerCase();
    if (["true", "yes", "match", "matched", "1"].includes(s)) return true;
    if (["false", "no", "0", "no match", "not matched", "clear"].includes(s)) return false;
  }
  return null;
}

function parseNumLoose(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const cleaned = raw.replace(/[$,%\s]/g, "").trim();
    if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
      const n = Number(cleaned);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function parseStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === "string" ? item.trim() : item ? JSON.stringify(item) : ""))
    .filter((s) => s.length > 0);
}

export class CryptoToolkitService {
  constructor(
    private readonly telegraphClient: TelegraphClient,
    private readonly providerManager: ProviderManager,
    private readonly audit: AuditLogger,
  ) {}

  private async pickFastMiners(intentId: string, demotePattern?: RegExp): Promise<Array<string | undefined>> {
    try {
      const board = await this.providerManager.getRankedMinersForIntent(intentId, 8);
      const active = board.miners
        .filter((m) => m.activation_status === "active" && !/^zk-/i.test(m.miner_slug))
        .map((m) => m.miner_slug);
      const preferred = demotePattern ? active.filter((s) => !demotePattern.test(s)) : active;
      const pool = [...preferred, ...(demotePattern ? active.filter((s) => demotePattern.test(s)) : [])];
      if (pool.length >= 2) return [pool[0], pool[1]];
      if (pool.length === 1) return [pool[0], undefined];
    } catch {
      // Fall back to auto-route
    }
    return [undefined];
  }

  private async executeWithFallback(args: {
    intentId: string;
    params: Record<string, unknown>;
    query: string;
    demotePattern?: RegExp;
  }): Promise<{ execution: TelegraphAskExecutionResult; operatorHost: string; minerSlug: string | null }> {
    const hasCreds = this.telegraphClient.hasLiveCredentials();
    const dryRun = !hasCreds;
    const candidates = dryRun ? [undefined] : await this.pickFastMiners(args.intentId, args.demotePattern);
    const isServerless = process.env.VERCEL === "1" || process.env.SERVERLESS_SYNC_JOBS === "true";
    const timeoutMs = isServerless && candidates.length > 1 ? 11_000 : isServerless ? 20_000 : 45_000;

    let lastExec: TelegraphAskExecutionResult | null = null;
    let lastMiner: string | null = null;

    for (const minerSlug of candidates) {
      try {
        const ex = await this.telegraphClient.executeAsk({
          intentId: args.intentId,
          params: args.params,
          query: args.query,
          minerSlug,
          timeoutMs,
          dryRun,
        });
        lastExec = ex;
        lastMiner = ex.minerSlug ?? minerSlug ?? null;
        if (ex.outcome === "SUCCEEDED" || ex.outcome === "PARTIAL" || ex.outcome === "DRY_RUN") {
          break;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastMiner = minerSlug ?? null;
        lastExec = {
          outcome: "FAILED",
          httpStatus: 0,
          endpointUrl: this.telegraphClient.apiBaseUrl,
          settlementRail: "ANJOMAN_ESCROW",
          settlementNetwork: SEPOLIA_CAIP2,
          requestPayload: { intent: args.intentId, params: args.params },
          rawResponseBody: { error: msg },
          rawReceiptHeader: null,
          parsedReceipt: null,
          receiptHash: null,
          quotedUusdc: 10_000n,
          billedUusdc: 0n,
          billedUsd: new Decimal(0),
          payerAddress: "anjoman-api-key",
          payeeContract: "0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b",
          minerSlug: minerSlug ?? null,
          externalRequestId: null,
          fulfillmentStatus: "failed",
          ledgerEpoch: null,
          errorMessage: msg,
        };
      }
    }

    const ex = lastExec!;
    const resolvedOp = lastMiner
      ? await this.providerManager.resolveMinerOperator(lastMiner).catch(() => null)
      : null;
    const operatorHost =
      resolvedOp?.operatorHost ??
      (lastMiner ? `miner:${lastMiner.toLowerCase()}` : "devnode.telegraphprotocol.com");

    await this.audit.log({
      actorType: "AGENT",
      action: "TOOLKIT_TELEGRAPH_EXECUTION",
      entityType: "ToolkitQuery",
      severity: ex.outcome === "FAILED" ? "WARN" : "INFO",
      metadata: {
        intentId: args.intentId,
        outcome: ex.outcome,
        minerSlug: lastMiner,
        operatorHost,
        billedUsd: ex.billedUsd.toFixed(6),
        receiptHash: ex.receiptHash,
      },
    });

    return { execution: ex, operatorHost, minerSlug: lastMiner };
  }

  private buildReceipt(
    ex: TelegraphAskExecutionResult,
    minerSlug: string | null,
    operatorHost: string,
  ): ToolkitReceiptMeta {
    return {
      settlementNetwork: ex.settlementNetwork,
      settlementRail: ex.settlementRail,
      billedUsd: ex.billedUsd.toFixed(6),
      minerSlug,
      operatorHost,
      receiptHash: ex.receiptHash,
      httpStatus: ex.httpStatus,
    };
  }

  async checkSanctions(subject: string): Promise<ToolkitRunResult> {
    const clean = subject.trim();
    const { execution, operatorHost, minerSlug } = await this.executeWithFallback({
      intentId: TELEGRAPH_INTENTS.SANCTIONS_SCREENING_MATCH,
      params: { name: clean },
      query: `Screen "${clean}" against OFAC SDN, EU, UN, and consolidated sanctions lists. Return whether it matched, lists checked, and match score.`,
      demotePattern: /^chainsight-/i,
    });

    const ans = unwrapAnswer(execution.rawResponseBody);
    const matched = parseBoolLoose(ans.matched);
    const matchScore = parseNumLoose(ans.match_score);
    const lists = parseStringList(ans.lists);
    const matches = parseStringList(ans.matches);

    const status = execution.outcome === "REFUSED" ? "FAILED" : execution.outcome;
    let severity: ToolkitRunResult["severity"] = "info";
    let headline = "Sanctions Screening Unavailable";
    let plainEnglish = execution.errorMessage ?? "Could not complete sanctions screening.";

    if (status === "DRY_RUN") {
      headline = "Dry-Run Probe (No Telegraph Key Configured)";
      plainEnglish = `Live Telegraph pricing probed for "${clean}" without spending funds.`;
    } else if (status === "SUCCEEDED" || status === "PARTIAL") {
      if (matched === true) {
        severity = "danger";
        headline = "Sanctions List Match Flagged";
        plainEnglish = `"${clean}" matched a consolidated sanctions list${lists.length ? ` (${lists.join(", ")})` : ""}${matchScore !== null ? ` with a ${(matchScore * 100).toFixed(1)}% match score` : ""}. Do not transact without manual compliance verification.`;
      } else if (matched === false) {
        severity = "safe";
        headline = "Clear — No Sanctions Match Found";
        plainEnglish = `"${clean}" did not match entries on checked sanctions lists${lists.length ? ` (${lists.join(", ")})` : ""}.`;
      } else {
        severity = "caution";
        headline = "Inconclusive Sanctions Response";
        plainEnglish = `Miner returned a response for "${clean}" without an explicit matched boolean. Inspect the raw receipt below.`;
      }
    }

    return {
      tool: "sanctions",
      intentId: TELEGRAPH_INTENTS.SANCTIONS_SCREENING_MATCH,
      status,
      severity,
      headline,
      plainEnglish,
      data: {
        screenedName: typeof ans.name === "string" ? ans.name : clean,
        matched,
        matchScorePct: matchScore !== null ? Number((matchScore * 100).toFixed(2)) : null,
        listsChecked: lists,
        matches,
      },
      disclaimer:
        "Screening results reflect third-party Telegraph miner lookups against public sanctions lists and are informational only — not legal or compliance advice.",
      receipt: this.buildReceipt(execution, minerSlug, operatorHost),
      rawResponse: execution.rawResponseBody,
      checkedAt: new Date().toISOString(),
    };
  }

  async checkFraudRisk(subject: string): Promise<ToolkitRunResult> {
    const clean = subject.trim();
    const { execution, operatorHost, minerSlug } = await this.executeWithFallback({
      intentId: TELEGRAPH_INTENTS.FRAUD_DETECTION,
      params: { subject: clean },
      query: `Assess fraud risk likelihood for "${clean}". Return verdict, risk_score (0 to 1), observed signals, and a concise summary.`,
    });

    const ans = unwrapAnswer(execution.rawResponseBody);
    const verdict = typeof ans.verdict === "string" ? ans.verdict.trim().toUpperCase() : null;
    const riskScore = parseNumLoose(ans.risk_score);
    const signals = parseStringList(ans.signals);
    const summary = typeof ans.summary === "string" && ans.summary.trim().length > 0 ? ans.summary.trim() : null;

    const status = execution.outcome === "REFUSED" ? "FAILED" : execution.outcome;
    let severity: ToolkitRunResult["severity"] = "info";
    let headline = "Fraud Assessment Unavailable";
    let plainEnglish = summary ?? execution.errorMessage ?? "Could not assess fraud risk.";

    if (status === "DRY_RUN") {
      headline = "Dry-Run Probe (No Telegraph Key Configured)";
      plainEnglish = `Live Telegraph pricing probed for "${clean}" without spending funds.`;
    } else if (status === "SUCCEEDED" || status === "PARTIAL") {
      const scorePct = riskScore !== null ? `${(riskScore * 100).toFixed(0)}%` : null;
      if (verdict && ["FRAUD", "LIKELY_FRAUD", "HIGH"].includes(verdict)) {
        severity = "danger";
        headline = `High Fraud Risk Signal${scorePct ? ` (${scorePct})` : ""}`;
      } else if (verdict && ["SUSPICIOUS", "ELEVATED"].includes(verdict)) {
        severity = "caution";
        headline = `Elevated / Suspicious Signal${scorePct ? ` (${scorePct})` : ""}`;
      } else if (verdict && ["LEGITIMATE", "LOW"].includes(verdict)) {
        severity = "safe";
        headline = `Low Fraud Risk${scorePct ? ` (${scorePct})` : ""}`;
      } else {
        severity = "info";
        headline = `Inconclusive Risk Signal${scorePct ? ` (${scorePct})` : ""}`;
      }
      plainEnglish =
        summary ??
        `Miner classified "${clean}" as ${verdict ?? "INCONCLUSIVE"}${scorePct ? ` (risk score ${scorePct})` : ""}.`;
    }

    return {
      tool: "fraud",
      intentId: TELEGRAPH_INTENTS.FRAUD_DETECTION,
      status,
      severity,
      headline,
      plainEnglish,
      data: {
        subject: typeof ans.subject === "string" ? ans.subject : clean,
        verdict: verdict ?? "INCONCLUSIVE",
        riskScorePct: riskScore !== null ? Number((riskScore * 100).toFixed(2)) : null,
        signals,
        summary,
      },
      disclaimer:
        "Presented strictly as a risk indicator derived from independent Telegraph miners, not a definitive accusation of fraud.",
      receipt: this.buildReceipt(execution, minerSlug, operatorHost),
      rawResponse: execution.rawResponseBody,
      checkedAt: new Date().toISOString(),
    };
  }

  async lookupTransaction(txHash: string, chain: ToolkitChain = "ethereum"): Promise<ToolkitRunResult> {
    const cleanHash = txHash.trim();
    const { execution, operatorHost, minerSlug } = await this.executeWithFallback({
      intentId: TELEGRAPH_INTENTS.ONCHAIN_TX_LOOKUP,
      params: { tx_hash: cleanHash, chain },
      query: `Look up transaction ${cleanHash} on ${chain}. Return status, from, to, block_number, and value_eth.`,
    });

    const ans = unwrapAnswer(execution.rawResponseBody);
    const txStatus = typeof ans.status === "string" ? ans.status.trim().toLowerCase() : null;
    const from = typeof ans.from === "string" ? ans.from : null;
    const to = typeof ans.to === "string" ? ans.to : null;
    const blockNumber = parseNumLoose(ans.block_number);
    const valueEth = parseNumLoose(ans.value_eth);

    const status = execution.outcome === "REFUSED" ? "FAILED" : execution.outcome;
    const chainLabel = chain.charAt(0).toUpperCase() + chain.slice(1);
    const nativeSymbol = chain === "polygon" ? "POL" : "ETH";
    let severity: ToolkitRunResult["severity"] = "info";
    let headline = "Transaction Lookup Unavailable";
    let plainEnglish = execution.errorMessage ?? "Could not retrieve transaction details.";

    if (status === "DRY_RUN") {
      headline = "Dry-Run Probe (No Telegraph Key Configured)";
      plainEnglish = `Live Telegraph pricing probed for tx ${cleanHash.slice(0, 12)}… on ${chainLabel}.`;
    } else if (status === "SUCCEEDED" || status === "PARTIAL") {
      const shortFrom = from ? `${from.slice(0, 8)}…${from.slice(-4)}` : "unknown sender";
      const shortTo = to ? `${to.slice(0, 8)}…${to.slice(-4)}` : "contract creation / unknown";
      const valStr = valueEth !== null ? `${valueEth} ${nativeSymbol}` : `0 ${nativeSymbol}`;
      const blkStr = blockNumber !== null ? `block #${Math.round(blockNumber).toLocaleString("en-US")}` : "chain history";

      if (txStatus === "confirmed") {
        severity = "safe";
        headline = `Confirmed on ${chainLabel}`;
        plainEnglish = `Transaction succeeded in ${blkStr}. ${shortFrom} sent ${valStr} to ${shortTo}.`;
      } else if (txStatus === "reverted") {
        severity = "danger";
        headline = `Reverted (Failed) on ${chainLabel}`;
        plainEnglish = `Transaction was included in ${blkStr} but reverted on-chain (${shortFrom} → ${shortTo}). Funds were not transferred, though gas was spent.`;
      } else if (txStatus === "pending") {
        severity = "caution";
        headline = `Pending on ${chainLabel}`;
        plainEnglish = `Transaction is currently pending confirmation in the ${chainLabel} mempool.`;
      } else {
        severity = "caution";
        headline = `Transaction Not Found on ${chainLabel}`;
        plainEnglish = `No transaction matching ${cleanHash.slice(0, 12)}… was found on ${chainLabel}. Double-check the network selection or hash.`;
      }
    }

    return {
      tool: "tx_lookup",
      intentId: TELEGRAPH_INTENTS.ONCHAIN_TX_LOOKUP,
      status,
      severity,
      headline,
      plainEnglish,
      data: {
        txHash: typeof ans.tx_hash === "string" ? ans.tx_hash : cleanHash,
        chain,
        txStatus: txStatus ?? "unknown",
        from,
        to,
        blockNumber: blockNumber !== null ? Math.round(blockNumber) : null,
        valueNative: valueEth,
        nativeSymbol,
      },
      disclaimer:
        "Transaction fields are retrieved via live Telegraph on-chain lookup miners. For complex token swaps, internal ERC-20 logs may transfer value even when native ETH value is 0.",
      receipt: this.buildReceipt(execution, minerSlug, operatorHost),
      rawResponse: execution.rawResponseBody,
      checkedAt: new Date().toISOString(),
    };
  }

  async checkGasPrice(chain: ToolkitChain = "ethereum"): Promise<ToolkitRunResult> {
    const { execution, operatorHost, minerSlug } = await this.executeWithFallback({
      intentId: TELEGRAPH_INTENTS.GAS_PRICE,
      params: { chain },
      query: `Return the current gas price in gwei and estimated USD cost for a standard 21,000-gas transfer on ${chain}.`,
    });

    const ans = unwrapAnswer(execution.rawResponseBody);
    const gasGwei = parseNumLoose(ans.gas_price_gwei);
    const transferFeeUsd = parseNumLoose(ans.transfer_fee_usd);
    const asOf = typeof ans.as_of === "string" ? ans.as_of : null;

    const status = execution.outcome === "REFUSED" ? "FAILED" : execution.outcome;
    const chainLabel = chain.charAt(0).toUpperCase() + chain.slice(1);
    let severity: ToolkitRunResult["severity"] = "info";
    let headline = "Gas Price Unavailable";
    let plainEnglish = execution.errorMessage ?? "Could not fetch live gas fees.";
    let feeTier: "LOW" | "NORMAL" | "HIGH" | "UNKNOWN" = "UNKNOWN";

    if (status === "DRY_RUN") {
      headline = "Dry-Run Probe (No Telegraph Key Configured)";
      plainEnglish = `Live Telegraph pricing probed for ${chainLabel} gas fees.`;
    } else if (status === "SUCCEEDED" || status === "PARTIAL") {
      const gweiText = gasGwei !== null ? `${gasGwei < 1 ? gasGwei.toFixed(4) : gasGwei.toFixed(2)} gwei` : "unavailable";
      const usdText = transferFeeUsd !== null ? `$${transferFeeUsd < 0.01 ? transferFeeUsd.toFixed(4) : transferFeeUsd.toFixed(2)}` : null;

      if (gasGwei !== null) {
        const isL2 = chain !== "ethereum";
        if ((isL2 && gasGwei <= 2) || (!isL2 && gasGwei <= 15)) {
          feeTier = "LOW";
          severity = "safe";
          headline = `Low Fees on ${chainLabel} — ${gweiText}`;
          plainEnglish = `Great time to transact on ${chainLabel}. Current base gas is ${gweiText}${usdText ? ` (~${usdText} for a standard transfer)` : ""}.`;
        } else if ((isL2 && gasGwei <= 25) || (!isL2 && gasGwei <= 45)) {
          feeTier = "NORMAL";
          severity = "info";
          headline = `Normal Fees on ${chainLabel} — ${gweiText}`;
          plainEnglish = `Standard network congestion on ${chainLabel} at ${gweiText}${usdText ? ` (~${usdText} per standard transfer)` : ""}.`;
        } else {
          feeTier = "HIGH";
          severity = "caution";
          headline = `High Congestion on ${chainLabel} — ${gweiText}`;
          plainEnglish = `Network fees are elevated on ${chainLabel} (${gweiText}${usdText ? `, ~${usdText} per transfer` : ""}). Consider waiting or using an L2 like Arbitrum or Base.`;
        }
      } else {
        headline = `${chainLabel} Gas Checked`;
        plainEnglish = `Miner responded for ${chainLabel}, but did not return a numeric gas_price_gwei field.`;
      }
    }

    return {
      tool: "gas",
      intentId: TELEGRAPH_INTENTS.GAS_PRICE,
      status,
      severity,
      headline,
      plainEnglish,
      data: {
        chain,
        gasPriceGwei: gasGwei,
        transferFeeUsd,
        feeTier,
        asOf,
      },
      disclaimer:
        "Gas readings reflect live network snapshots from Telegraph miners; complex smart contract swaps (e.g., Uniswap) typically consume 5x–10x more gas than a standard 21,000-gas transfer.",
      receipt: this.buildReceipt(execution, minerSlug, operatorHost),
      rawResponse: execution.rawResponseBody,
      checkedAt: new Date().toISOString(),
    };
  }
}
