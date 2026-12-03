import { Decimal } from "decimal.js";
import { GoogleGenAI } from "@google/genai";
import { getAddress } from "viem";
import type { ProtocolRegistry, ResearchNetworkSlug } from "../protocol-registry/service.js";
import type { ReadOnlyOnChainService } from "../onchain-baseline/viem-reader.js";
import type { DefiLlamaConnector } from "../onchain-baseline/defillama.js";
import type { CoinGeckoConnector } from "../onchain-baseline/coingecko.js";
import type { CryptoToolkitService, ToolkitChain, ToolkitRunResult } from "../toolkit/service.js";

// =============================================================================
// LedgerIQ Grounded AI Financial Analyst (Gemini 4 Hydrogen + Deterministic Tools)
// =============================================================================
// Strictly grounds every numerical claim in live read-only viem, DefiLlama,
// CoinGecko, and decimal.js calculations. Never fabricates figures.
// When GEMINI_API_KEY is configured, synthesizes executive analysis via
// @google/genai Interactions API (model: "gemini-4-hydrogen") with function
// calling. When GEMINI_API_KEY is absent, executes the same live deterministic
// tool layer and returns an honest verified data brief.

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";

export interface AnalystMetricHighlight {
  label: string;
  value: string;
  verificationStatus: "VERIFIED" | "REPORTED" | "ESTIMATED" | "UNAVAILABLE";
  source: string;
}

export interface AnalystCitation {
  source: string;
  host: string;
  status: "VERIFIED" | "REPORTED" | "ESTIMATED";
  detail: string;
}

export interface AnalystSuggestedAudit {
  protocolSlug?: string;
  customAddress?: string;
  label: string;
  windowDays: 7 | 30 | 90;
}

export interface AnalystResponse {
  question: string;
  mode: "gemini_4_grounded" | "deterministic_grounded";
  model: string | null;
  answer: string;
  highlights: AnalystMetricHighlight[];
  citations: AnalystCitation[];
  toolsUsed: string[];
  suggestedAudit?: AnalystSuggestedAudit;
  fallbackReason?: string;
  answeredAt: string;
}

interface ProtocolSnapshot {
  slug: string;
  name: string;
  symbol: string;
  contractAddress: string | null;
  grossFees24hUsd: string | null;
  grossFees7dUsd: string | null;
  grossFees30dUsd: string | null;
  netRevenue24hUsd: string | null;
  netRevenue7dUsd: string | null;
  netRevenue30dUsd: string | null;
  takeRatePct: string | null;
  annualizedFeesUsd: string | null;
  annualizedRevenueUsd: string | null;
  marketCapUsd: string | null;
  priceToFees: string | null;
  priceToSales: string | null;
  onchainTotalSupply: string | null;
  decimals: number | null;
  isProxy: boolean | null;
  proxyStandard: string | null;
  pinnedBlock: string | null;
  rpcHost: string | null;
  circulatingSupply: string | null;
}

function formatUsdCompact(raw: string | null): string {
  if (!raw) return "UNAVAILABLE";
  const d = new Decimal(raw);
  const abs = d.abs();
  const sign = d.isNegative() ? "-" : "";
  if (abs.gte(1_000_000_000)) return `${sign}$${abs.div(1_000_000_000).toFixed(2)}B`;
  if (abs.gte(1_000_000)) return `${sign}$${abs.div(1_000_000).toFixed(2)}M`;
  if (abs.gte(1_000)) return `${sign}$${abs.div(1_000).toFixed(2)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

function formatTokensCompact(raw: string | null, symbol?: string): string {
  if (!raw) return "UNAVAILABLE";
  const d = new Decimal(raw);
  const abs = d.abs();
  let core: string;
  if (abs.gte(1_000_000_000)) core = `${abs.div(1_000_000_000).toFixed(2)}B`;
  else if (abs.gte(1_000_000)) core = `${abs.div(1_000_000).toFixed(2)}M`;
  else if (abs.gte(1_000)) core = `${abs.div(1_000).toFixed(2)}K`;
  else core = abs.toFixed(2);
  return symbol ? `${core} ${symbol}` : core;
}

const SYSTEM_INSTRUCTION = `You are LedgerIQ's Crypto Financial & On-Chain Intelligence Analyst.
Rules you MUST obey:
1. NEVER invent, estimate from memory, or fabricate any financial figure, supply number, fee, revenue, gas price, sanctions match, fraud score, or transaction field.
2. ALWAYS call the provided live tools before answering:
   - Financial & contract queries: get_protocol_financials, inspect_evm_token, compare_protocols
   - Everyday safety & utility queries (live Telegraph miners): screen_wallet_sanctions, detect_wallet_fraud, explain_onchain_tx, check_live_gas_prices
3. Explicitly preserve LedgerIQ's verification taxonomy when citing figures:
   - VERIFIED: direct Ethereum Mainnet read-only viem contract calls or live Telegraph on-chain receipts.
   - REPORTED: external public baselines (DefiLlama fees/revenue, CoinGecko market cap/circulating supply) or third-party Telegraph risk signals.
   - ESTIMATED: deterministic decimal.js derivations (take rate = netRevenue / grossFees, annualized run-rate, P/F, P/S).
   - UNAVAILABLE: when a source returns null, 404, or an error.
4. For sanctions screening and fraud detection, state clearly that results are informational risk indicators from independent Telegraph miners — not legal, compliance, or investment advice.
5. Format every answer for clean executive readability using crisp Markdown:
   - Start with a brief, direct summary sentence or short ### heading.
   - Group key numbers or findings into concise bullet points with **bold labels** and inline \`code\` formatting for addresses, tx hashes, and key metrics.
   - Keep responses scannable, well-spaced, and concise (no wall-of-text paragraphs).`;

const ANALYST_TOOLS = [
  {
    type: "function" as const,
    name: "get_protocol_financials",
    description:
      "Fetches live deterministic financial metrics (gross fees, net revenue, take rate, annualized run-rate, P/F, P/S) from DefiLlama & CoinGecko plus verified Mainnet viem token supply and proxy architecture for a protocol (e.g. 'uniswap-v3', 'aave-v3', or a DefiLlama slug like 'lido' or 'makerdao').",
    parameters: {
      type: "object",
      properties: {
        protocolSlug: {
          type: "string",
          description: "Protocol slug such as 'uniswap-v3', 'aave-v3', 'lido', or 'makerdao'.",
        },
      },
      required: ["protocolSlug"],
    },
  },
  {
    type: "function" as const,
    name: "inspect_evm_token",
    description:
      "Performs a live read-only viem audit of any ERC-20 token contract address (0x...) on Ethereum Mainnet, Arbitrum One, or Polygon PoS to verify totalSupply, decimals, symbol, and EIP-1967/Zeppelin proxy status.",
    parameters: {
      type: "object",
      properties: {
        contractAddress: {
          type: "string",
          description: "0x-prefixed 40-hex-character EVM contract address.",
        },
        networkSlug: {
          type: "string",
          enum: ["ethereum-mainnet", "arbitrum-one", "polygon-pos"],
          description: "Target read-only EVM network (defaults to ethereum-mainnet).",
        },
      },
      required: ["contractAddress"],
    },
  },
  {
    type: "function" as const,
    name: "compare_protocols",
    description:
      "Fetches and compares live deterministic financials (30D gross fees, net revenue, take rate, annualized revenue, P/S, verified supply) across two or more protocols side-by-side. Defaults to ['uniswap-v3', 'aave-v3'].",
    parameters: {
      type: "object",
      properties: {
        protocolSlugs: {
          type: "array",
          items: { type: "string" },
          description: "List of protocol slugs to compare (e.g. ['uniswap-v3', 'aave-v3']).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "screen_wallet_sanctions",
    description:
      "Screens any 0x wallet address, entity name, or protocol against OFAC SDN, EU, UN, and consolidated sanctions lists via live Telegraph SANCTIONS_SCREENING_MATCH_GENERAL miners.",
    parameters: {
      type: "object",
      properties: {
        subject: {
          type: "string",
          description: "Wallet address (0x...) or entity/protocol name (e.g. 'Tornado Cash' or '0x8589427373D6D84E98730D7795D8f6f8731FDA16').",
        },
      },
      required: ["subject"],
    },
  },
  {
    type: "function" as const,
    name: "detect_wallet_fraud",
    description:
      "Evaluates fraud likelihood, risk score, and suspicious signals on any 0x wallet address, transaction hash, domain, or crypto entity via live Telegraph FRAUD_DETECTION_GENERAL miners.",
    parameters: {
      type: "object",
      properties: {
        subject: {
          type: "string",
          description: "Wallet address (0x...), transaction hash, domain, or entity name to evaluate for fraud risk.",
        },
      },
      required: ["subject"],
    },
  },
  {
    type: "function" as const,
    name: "explain_onchain_tx",
    description:
      "Looks up any 64-hex-character transaction hash (0x...) on Ethereum, Arbitrum, Polygon, or Base via live Telegraph ONCHAIN_TX_LOOKUP_GENERAL miners to return status, sender, recipient, block number, and native value.",
    parameters: {
      type: "object",
      properties: {
        txHash: {
          type: "string",
          description: "0x-prefixed 64-hex-character transaction hash.",
        },
        chain: {
          type: "string",
          enum: ["ethereum", "arbitrum", "polygon", "base"],
          description: "Target chain for transaction lookup (defaults to ethereum).",
        },
      },
      required: ["txHash"],
    },
  },
  {
    type: "function" as const,
    name: "check_live_gas_prices",
    description:
      "Checks live gas price (gwei), estimated USD fee for a standard 21,000-gas transfer, and network congestion tier (LOW / NORMAL / HIGH) on Ethereum, Arbitrum, Polygon, or Base via live Telegraph GAS_PRICE_GENERAL miners.",
    parameters: {
      type: "object",
      properties: {
        chain: {
          type: "string",
          enum: ["ethereum", "arbitrum", "polygon", "base"],
          description: "Target chain to check gas prices on (defaults to ethereum).",
        },
      },
    },
  },
];

function normalizeToolkitChain(raw: unknown): ToolkitChain {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "arbitrum" || s === "arbitrum-one" || s === "arb") return "arbitrum";
  if (s === "polygon" || s === "polygon-pos" || s === "matic" || s === "pol") return "polygon";
  if (s === "base") return "base";
  return "ethereum";
}

function mapToolkitResultToBrief(res: ToolkitRunResult): {
  summary: Record<string, unknown>;
  highlights: AnalystMetricHighlight[];
  citations: AnalystCitation[];
} {
  const highlights: AnalystMetricHighlight[] = [];
  const receiptShort = res.receipt.receiptHash ? `${res.receipt.receiptHash.slice(0, 10)}…` : "unreceipted";
  const minerLabel = res.receipt.minerSlug ?? res.receipt.operatorHost;

  if (res.tool === "sanctions") {
    const matched = res.data.matched;
    const score = res.data.matchScorePct;
    const lists = Array.isArray(res.data.listsChecked) ? (res.data.listsChecked as string[]) : [];
    highlights.push({
      label: "Sanctions Verdict",
      value: matched === true ? "MATCH FLAGGED" : matched === false ? "CLEAR" : "INCONCLUSIVE",
      verificationStatus: res.status === "SUCCEEDED" || res.status === "PARTIAL" ? "REPORTED" : "UNAVAILABLE",
      source: `Telegraph (${minerLabel})`,
    });
    if (typeof score === "number") {
      highlights.push({
        label: "Match Score",
        value: `${score.toFixed(1)}%`,
        verificationStatus: "REPORTED",
        source: res.intentId,
      });
    }
    if (lists.length > 0) {
      highlights.push({
        label: "Lists Checked",
        value: lists.slice(0, 3).join(", "),
        verificationStatus: "REPORTED",
        source: `Receipt ${receiptShort}`,
      });
    }
  } else if (res.tool === "fraud") {
    const verdict = typeof res.data.verdict === "string" ? res.data.verdict : "INCONCLUSIVE";
    const score = res.data.riskScorePct;
    const signals = Array.isArray(res.data.signals) ? (res.data.signals as string[]) : [];
    highlights.push({
      label: "Fraud Risk Verdict",
      value: verdict,
      verificationStatus: res.status === "SUCCEEDED" || res.status === "PARTIAL" ? "REPORTED" : "UNAVAILABLE",
      source: `Telegraph (${minerLabel})`,
    });
    if (typeof score === "number") {
      highlights.push({
        label: "Fraud Risk Score",
        value: `${score.toFixed(0)}%`,
        verificationStatus: "REPORTED",
        source: res.intentId,
      });
    }
    highlights.push({
      label: "Observed Signals",
      value: `${signals.length} signal${signals.length === 1 ? "" : "s"}`,
      verificationStatus: "REPORTED",
      source: `Receipt ${receiptShort}`,
    });
  } else if (res.tool === "tx_lookup") {
    const chainName = String(res.data.chain ?? "ethereum").toUpperCase();
    const txStatus = String(res.data.txStatus ?? "unknown").toUpperCase();
    const blockNum = res.data.blockNumber;
    const valNative = res.data.valueNative;
    const nativeSymbol = String(res.data.nativeSymbol ?? "ETH");
    highlights.push({
      label: `${chainName} Tx Status`,
      value: txStatus,
      verificationStatus: res.status === "SUCCEEDED" || res.status === "PARTIAL" ? "VERIFIED" : "UNAVAILABLE",
      source: `Telegraph (${minerLabel})`,
    });
    if (typeof blockNum === "number") {
      highlights.push({
        label: "Confirmed Block",
        value: `#${blockNum.toLocaleString("en-US")}`,
        verificationStatus: "VERIFIED",
        source: chainName,
      });
    }
    if (typeof valNative === "number") {
      highlights.push({
        label: "Native Transfer",
        value: `${valNative} ${nativeSymbol}`,
        verificationStatus: "VERIFIED",
        source: `Receipt ${receiptShort}`,
      });
    }
  } else if (res.tool === "gas") {
    const chainName = String(res.data.chain ?? "ethereum");
    const chainLabel = chainName.charAt(0).toUpperCase() + chainName.slice(1);
    const gwei = typeof res.data.gasPriceGwei === "number" ? res.data.gasPriceGwei : null;
    const feeUsd = typeof res.data.transferFeeUsd === "number" ? res.data.transferFeeUsd : null;
    const tier = typeof res.data.feeTier === "string" ? res.data.feeTier : "UNKNOWN";
    highlights.push({
      label: `${chainLabel} Gas Price`,
      value: gwei !== null ? `${gwei < 1 ? gwei.toFixed(4) : gwei.toFixed(2)} gwei` : "UNAVAILABLE",
      verificationStatus: gwei !== null ? "VERIFIED" : "UNAVAILABLE",
      source: `Telegraph (${minerLabel})`,
    });
    if (feeUsd !== null) {
      highlights.push({
        label: "Std. Transfer (21k)",
        value: `$${feeUsd < 0.01 ? feeUsd.toFixed(4) : feeUsd.toFixed(2)}`,
        verificationStatus: "ESTIMATED",
        source: res.intentId,
      });
    }
    highlights.push({
      label: "Fee Tier",
      value: tier,
      verificationStatus: tier !== "UNKNOWN" ? "ESTIMATED" : "UNAVAILABLE",
      source: `Receipt ${receiptShort}`,
    });
  }

  const citations: AnalystCitation[] = [
    {
      source: `Telegraph ${res.intentId}`,
      host: res.receipt.operatorHost,
      status: res.tool === "tx_lookup" || res.tool === "gas" ? "VERIFIED" : "REPORTED",
      detail: `${minerLabel} · $${Number(res.receipt.billedUsd).toFixed(2)} · receipt ${receiptShort}`,
    },
  ];

  return {
    summary: {
      tool: res.tool,
      intentId: res.intentId,
      status: res.status,
      severity: res.severity,
      headline: res.headline,
      plainEnglish: res.plainEnglish,
      data: res.data,
      disclaimer: res.disclaimer,
      receipt: {
        minerSlug: res.receipt.minerSlug,
        operatorHost: res.receipt.operatorHost,
        billedUsd: res.receipt.billedUsd,
        receiptHash: res.receipt.receiptHash,
        settlementNetwork: res.receipt.settlementNetwork,
      },
    },
    highlights,
    citations,
  };
}

export class LedgerIqAnalystService {
  private readonly apiKey?: string;
  private readonly model: string;
  private readonly toolkit?: CryptoToolkitService;
  private readonly modelCooldownUntil = new Map<string, number>();

  constructor(
    private readonly registry: ProtocolRegistry,
    private readonly onchain: ReadOnlyOnChainService,
    private readonly defillama: DefiLlamaConnector,
    private readonly coingecko: CoinGeckoConnector,
    opts: { apiKey?: string; model?: string; toolkit?: CryptoToolkitService } = {},
  ) {
    this.apiKey = opts.apiKey?.trim() || undefined;
    this.toolkit = opts.toolkit;
    const requested = opts.model?.trim();
    // Enforce non-deprecated Gemini 4 model rule
    this.model =
      requested && !/^gemini-(1\.5|2\.0|2\.5)/i.test(requested)
        ? requested
        : DEFAULT_GEMINI_MODEL;
  }

  get isGeminiConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  get activeModel(): string {
    return this.model;
  }

  private async fetchProtocolSnapshot(rawSlug: string): Promise<{
    snapshot: ProtocolSnapshot;
    highlights: AnalystMetricHighlight[];
    citations: AnalystCitation[];
  }> {
    const normalized = rawSlug.trim().toLowerCase();
    const aliasSlug =
      normalized === "uniswap" || normalized === "uni"
        ? "uniswap-v3"
        : normalized === "aave"
          ? "aave-v3"
          : normalized;

    const registered = this.registry.getBySlug(aliasSlug);
    const defillamaSlug = registered?.defillamaSlug ?? aliasSlug;
    const coingeckoId = registered?.coingeckoId ?? null;
    const contractAddress = registered?.primaryToken.contractAddress ?? null;

    const [llama, cg, onchainRes] = await Promise.all([
      this.defillama.fetchProtocolFinancials(defillamaSlug).catch(() => null),
      coingeckoId ? this.coingecko.fetchTokenSnapshot(coingeckoId).catch(() => null) : Promise.resolve(null),
      contractAddress
        ? this.onchain
            .verifyTokenSupply(
              contractAddress as `0x${string}`,
              registered?.networkSlug ?? "ethereum-mainnet",
            )
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const fees30d = llama?.grossFees?.total30d ?? null;
    const rev30d = llama?.protocolRevenue?.total30d ?? null;
    const takeRate =
      fees30d && rev30d && fees30d.gt(0) ? rev30d.div(fees30d).mul(100) : null;
    const annFees = fees30d ? fees30d.mul(12) : null;
    const annRev = rev30d ? rev30d.mul(12) : null;
    const mcap = cg?.marketCapUsd ?? null;
    const priceToFees = mcap && annFees && annFees.gt(0) ? mcap.div(annFees) : null;
    const priceToSales = mcap && annRev && annRev.gt(0) ? mcap.div(annRev) : null;

    const name = registered?.name ?? llama?.protocolName ?? rawSlug;
    const symbol = registered?.primaryToken.symbol ?? onchainRes?.symbol ?? rawSlug.toUpperCase();

    const snapshot: ProtocolSnapshot = {
      slug: aliasSlug,
      name,
      symbol,
      contractAddress,
      grossFees24hUsd: llama?.grossFees?.total24h?.toFixed(2) ?? null,
      grossFees7dUsd: llama?.grossFees?.total7d?.toFixed(2) ?? null,
      grossFees30dUsd: fees30d?.toFixed(2) ?? null,
      netRevenue24hUsd: llama?.protocolRevenue?.total24h?.toFixed(2) ?? null,
      netRevenue7dUsd: llama?.protocolRevenue?.total7d?.toFixed(2) ?? null,
      netRevenue30dUsd: rev30d?.toFixed(2) ?? null,
      takeRatePct: takeRate?.toFixed(2) ?? null,
      annualizedFeesUsd: annFees?.toFixed(2) ?? null,
      annualizedRevenueUsd: annRev?.toFixed(2) ?? null,
      marketCapUsd: mcap?.toFixed(2) ?? null,
      priceToFees: priceToFees?.toFixed(2) ?? null,
      priceToSales: priceToSales?.toFixed(2) ?? null,
      onchainTotalSupply: onchainRes?.normalizedTotalSupply.toFixed(2) ?? null,
      decimals: onchainRes?.decimals ?? null,
      isProxy: onchainRes ? onchainRes.isProxy : null,
      proxyStandard: onchainRes?.proxyStandard ?? null,
      pinnedBlock: onchainRes ? onchainRes.blockNumber.toString() : null,
      rpcHost: onchainRes?.rpcHost ?? null,
      circulatingSupply: cg?.circulatingSupply?.toFixed(2) ?? null,
    };

    const highlights: AnalystMetricHighlight[] = [];
    const citations: AnalystCitation[] = [];

    if (snapshot.grossFees30dUsd) {
      highlights.push({
        label: `${name} Gross Fees (30D)`,
        value: formatUsdCompact(snapshot.grossFees30dUsd),
        verificationStatus: "REPORTED",
        source: "DefiLlama",
      });
    }
    if (snapshot.netRevenue30dUsd) {
      highlights.push({
        label: `${name} Net Revenue (30D)`,
        value: formatUsdCompact(snapshot.netRevenue30dUsd),
        verificationStatus: "REPORTED",
        source: "DefiLlama",
      });
    }
    if (snapshot.takeRatePct) {
      highlights.push({
        label: `${name} Take Rate`,
        value: `${snapshot.takeRatePct}%`,
        verificationStatus: "ESTIMATED",
        source: "decimal.js",
      });
    }
    if (snapshot.onchainTotalSupply) {
      highlights.push({
        label: `${symbol} Verified Supply`,
        value: formatTokensCompact(snapshot.onchainTotalSupply, symbol),
        verificationStatus: "VERIFIED",
        source: `Mainnet viem (#${snapshot.pinnedBlock})`,
      });
    }

    if (llama) {
      citations.push({
        source: llama.sourceName,
        host: llama.operatorHost,
        status: "REPORTED",
        detail: `${defillamaSlug} dailyFees & dailyRevenue`,
      });
    }
    if (onchainRes) {
      citations.push({
        source: "Ethereum Mainnet Read-Only RPC (viem)",
        host: onchainRes.rpcHost,
        status: "VERIFIED",
        detail: `Block #${onchainRes.blockNumber.toString()} · ${onchainRes.isProxy ? `Proxy (${onchainRes.proxyStandard})` : "Non-Proxy ERC-20"}`,
      });
    }
    if (cg) {
      citations.push({
        source: "CoinGecko Public API",
        host: cg.operatorHost,
        status: "REPORTED",
        detail: `${coingeckoId} market cap & circulating supply`,
      });
    }

    return { snapshot, highlights, citations };
  }

  private async inspectEvmTokenTool(
    rawAddress: string,
    networkSlug: ResearchNetworkSlug = "ethereum-mainnet",
  ) {
    const checksummed = getAddress(rawAddress.trim());
    const verified = await this.onchain.verifyTokenSupply(checksummed, networkSlug);
    const highlights: AnalystMetricHighlight[] = [
      {
        label: `${verified.symbol ?? "ERC-20"} Total Supply`,
        value: formatTokensCompact(verified.normalizedTotalSupply.toFixed(2), verified.symbol ?? undefined),
        verificationStatus: "VERIFIED",
        source: `${networkSlug} viem`,
      },
      {
        label: "Contract Architecture",
        value: verified.isProxy ? `Proxy (${verified.proxyStandard})` : "Non-Proxy ERC-20",
        verificationStatus: "VERIFIED",
        source: `Block #${verified.blockNumber.toString()}`,
      },
      {
        label: "Decimals",
        value: String(verified.decimals),
        verificationStatus: "VERIFIED",
        source: verified.rpcHost,
      },
    ];
    const citations: AnalystCitation[] = [
      {
        source: `Read-Only ${networkSlug} RPC (viem)`,
        host: verified.rpcHost,
        status: "VERIFIED",
        detail: `${checksummed} at block #${verified.blockNumber.toString()}`,
      },
    ];
    return {
      result: {
        contractAddress: verified.contractAddress,
        networkSlug: verified.networkSlug,
        blockNumber: verified.blockNumber.toString(),
        name: verified.name,
        symbol: verified.symbol,
        decimals: verified.decimals,
        normalizedTotalSupply: verified.normalizedTotalSupply.toFixed(6),
        isProxy: verified.isProxy,
        proxyStandard: verified.proxyStandard,
        implementationAddress: verified.implementationAddress,
      },
      highlights,
      citations,
    };
  }

  async ask(question: string): Promise<AnalystResponse> {
    const cleanQuestion = question.trim();
    const highlights: AnalystMetricHighlight[] = [];
    const citations: AnalystCitation[] = [];
    const toolsUsed: string[] = [];
    let suggestedAudit: AnalystSuggestedAudit | undefined;

    const dedupeCitations = (list: AnalystCitation[]) => {
      const seen = new Set<string>();
      return list.filter((c) => {
        const key = `${c.source}|${c.detail}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    };

    const toolResultCache = new Map<string, unknown>();

    const executeNamedTool = async (name: string, args: Record<string, unknown>) => {
      const cacheKey = `${name}:${JSON.stringify(args)}`;
      if (toolResultCache.has(cacheKey)) {
        return toolResultCache.get(cacheKey);
      }

      toolsUsed.push(name);
      const storeAndReturn = <T,>(val: T): T => {
        toolResultCache.set(cacheKey, val);
        return val;
      };

      if (name === "get_protocol_financials") {
        const slug = String(args.protocolSlug ?? "uniswap-v3");
        const { snapshot, highlights: h, citations: c } = await this.fetchProtocolSnapshot(slug);
        highlights.push(...h);
        citations.push(...c);
        if (snapshot.slug === "uniswap-v3" || snapshot.slug === "aave-v3") {
          suggestedAudit = {
            protocolSlug: snapshot.slug,
            label: `Run Full ${snapshot.name} Audit`,
            windowDays: 30,
          };
        }
        return storeAndReturn(snapshot);
      }

      if (name === "inspect_evm_token") {
        const addr = String(args.contractAddress ?? "");
        const net = (args.networkSlug as ResearchNetworkSlug | undefined) ?? "ethereum-mainnet";
        const { result, highlights: h, citations: c } = await this.inspectEvmTokenTool(addr, net);
        highlights.push(...h);
        citations.push(...c);
        suggestedAudit = {
          customAddress: result.contractAddress,
          label: `Audit ${result.symbol ?? "Contract"} in Launcher`,
          windowDays: 30,
        };
        return storeAndReturn(result);
      }

      if (name === "compare_protocols") {
        const rawList = Array.isArray(args.protocolSlugs) && args.protocolSlugs.length > 0
          ? (args.protocolSlugs as unknown[]).map(String).slice(0, 3)
          : ["uniswap-v3", "aave-v3"];
        const settled = await Promise.all(rawList.map((s) => this.fetchProtocolSnapshot(s)));
        for (const item of settled) {
          highlights.push(...item.highlights.slice(0, 2));
          citations.push(...item.citations);
        }
        suggestedAudit = {
          protocolSlug: settled[0]?.snapshot.slug === "aave-v3" ? "aave-v3" : "uniswap-v3",
          label: "Run Full Uniswap v3 Audit",
          windowDays: 30,
        };
        return storeAndReturn(settled.map((s) => s.snapshot));
      }

      if (name === "screen_wallet_sanctions") {
        if (!this.toolkit) return { error: "Telegraph Crypto Toolkit service is not initialized." };
        const subject = String(args.subject ?? "").trim();
        if (!subject) return { error: "Missing subject (wallet address or entity name) for sanctions screening." };
        const res = await this.toolkit.checkSanctions(subject);
        const mapped = mapToolkitResultToBrief(res);
        highlights.push(...mapped.highlights);
        citations.push(...mapped.citations);
        return storeAndReturn(mapped.summary);
      }

      if (name === "detect_wallet_fraud") {
        if (!this.toolkit) return { error: "Telegraph Crypto Toolkit service is not initialized." };
        const subject = String(args.subject ?? "").trim();
        if (!subject) return { error: "Missing subject (wallet address, tx hash, or entity) for fraud check." };
        const res = await this.toolkit.checkFraudRisk(subject);
        const mapped = mapToolkitResultToBrief(res);
        highlights.push(...mapped.highlights);
        citations.push(...mapped.citations);
        return storeAndReturn(mapped.summary);
      }

      if (name === "explain_onchain_tx") {
        if (!this.toolkit) return { error: "Telegraph Crypto Toolkit service is not initialized." };
        const txHash = String(args.txHash ?? "").trim();
        if (!/^0x[a-fA-F0-9]{64}$/.test(txHash)) {
          return { error: "Invalid transaction hash. Expected a 0x-prefixed 64-hex-character hash." };
        }
        const chain = normalizeToolkitChain(args.chain);
        const res = await this.toolkit.lookupTransaction(txHash, chain);
        const mapped = mapToolkitResultToBrief(res);
        highlights.push(...mapped.highlights);
        citations.push(...mapped.citations);
        return storeAndReturn(mapped.summary);
      }

      if (name === "check_live_gas_prices") {
        if (!this.toolkit) return { error: "Telegraph Crypto Toolkit service is not initialized." };
        const chain = normalizeToolkitChain(args.chain);
        const res = await this.toolkit.checkGasPrice(chain);
        const mapped = mapToolkitResultToBrief(res);
        highlights.push(...mapped.highlights);
        citations.push(...mapped.citations);
        return storeAndReturn(mapped.summary);
      }

      return { error: `Unknown tool: ${name}` };
    };

    // -------------------------------------------------------------------------
    // MODE A: LIVE GEMINI (Fast-Fail Interactions API + Cooldown Circuit Breaker)
    // -------------------------------------------------------------------------
    let geminiErrorMsg: string | undefined;
    if (this.apiKey) {
      const now = Date.now();
      const baseModels = [...new Set([this.model, "gemini-4-hydrogen", "gemini-3.5-flash-lite"])];
      // Put models NOT currently in 503/429 cooldown first so users never wait on a hot 503 spike
      const readyModels = baseModels.filter((m) => (this.modelCooldownUntil.get(m) ?? 0) <= now);
      const cooledModels = baseModels.filter((m) => (this.modelCooldownUntil.get(m) ?? 0) > now);
      const candidateModels = [...readyModels, ...cooledModels];

      const ai = new GoogleGenAI({ apiKey: this.apiKey });
      const overallDeadlineMs = now + 38_000;

      for (const candidateModel of candidateModels) {
        if (Date.now() > overallDeadlineMs) {
          geminiErrorMsg = "Gemini latency budget exceeded; returning deterministic live brief.";
          break;
        }
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let input: any = cleanQuestion;
          let previousId: string | undefined;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let interaction: any;

          for (let turn = 0; turn < 3; turn++) {
            const remainingMs = overallDeadlineMs - Date.now();
            if (remainingMs < 3_000) {
              throw new Error(`Exceeded overall latency budget (${candidateModel})`);
            }
            const perCallTimeoutMs = Math.min(
              remainingMs - 1_000,
              candidateModel === "gemini-4-hydrogen" ? 8_000 : 12_000,
            );

            interaction = await ai.interactions.create(
              {
                model: candidateModel,
                system_instruction: SYSTEM_INSTRUCTION,
                input,
                tools: ANALYST_TOOLS,
                ...(previousId ? { previous_interaction_id: previousId } : {}),
              },
              {
                timeout_ms: perCallTimeoutMs,
                retries: { strategy: "none" },
                retry_codes: [],
              },
            );

            const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const callSteps = steps.filter((s: any) => s?.type === "function_call" && s.name && s.id);
            if (callSteps.length === 0) break;

            const functionResults = await Promise.all(
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              callSteps.map(async (step: any) => {
                const args =
                  step.arguments && typeof step.arguments === "object"
                    ? (step.arguments as Record<string, unknown>)
                    : {};
                const toolOutput = await executeNamedTool(String(step.name), args).catch(
                  (err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }),
                );
                return {
                  type: "function_result" as const,
                  name: String(step.name),
                  call_id: String(step.id),
                  result: JSON.stringify(toolOutput),
                };
              }),
            );

            input = functionResults;
            previousId = typeof interaction?.id === "string" ? interaction.id : undefined;
          }

          let outputText =
            typeof interaction?.output_text === "string" ? interaction.output_text.trim() : "";

          if (!outputText && Array.isArray(interaction?.steps)) {
            const textParts: string[] = [];
            for (const step of interaction.steps) {
              if (step?.type === "text" && typeof step.text === "string") {
                textParts.push(step.text);
              } else if (step?.type === "model_output" && Array.isArray(step.content)) {
                for (const part of step.content) {
                  if (part?.type === "text" && typeof part.text === "string") {
                    textParts.push(part.text);
                  }
                }
              }
            }
            outputText = textParts.join("\n").trim();
          }

          if (outputText) {
            this.modelCooldownUntil.delete(candidateModel);
            return {
              question: cleanQuestion,
              mode: "gemini_4_grounded",
              model: candidateModel,
              answer: outputText,
              highlights: highlights.slice(0, 6),
              citations: dedupeCitations(citations),
              toolsUsed,
              suggestedAudit,
              answeredAt: new Date().toISOString(),
            };
          }
          geminiErrorMsg = `Model ${candidateModel} returned empty output_text (status=${String(interaction?.status ?? "unknown")}).`;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/\b(503|429|timeout|timed out|high demand|rate limit)\b/i.test(msg)) {
            // Put busy/rate-limited model on 2-minute cooldown so subsequent questions stay fast
            this.modelCooldownUntil.set(candidateModel, Date.now() + 120_000);
          }
          geminiErrorMsg = `${candidateModel}: ${msg.replace(/AIza[0-9A-Za-z_-]+/g, "[REDACTED]").slice(0, 260)}`;
          console.error("[LedgerIqAnalystService] Gemini Interactions call failed:", geminiErrorMsg);
        }
      }
    }

    // -------------------------------------------------------------------------
    // MODE B: DETERMINISTIC LIVE DATA BRIEF (Zero-Hallucination Live Fallback)
    // -------------------------------------------------------------------------
    const fallback = await this.buildDeterministicAnswer(cleanQuestion, dedupeCitations);
    return geminiErrorMsg ? { ...fallback, fallbackReason: geminiErrorMsg } : fallback;
  }

  private async buildDeterministicAnswer(
    question: string,
    dedupeCitations: (c: AnalystCitation[]) => AnalystCitation[],
  ): Promise<AnalystResponse> {
    const q = question.toLowerCase();
    const txHashMatch = question.match(/0x[a-fA-F0-9]{64}/);
    const addrMatch = question.match(/0x[a-fA-F0-9]{40}/);
    const detectedChain: ToolkitChain = q.includes("base")
      ? "base"
      : q.includes("arbitrum") || /\barb\b/.test(q)
        ? "arbitrum"
        : q.includes("polygon") || q.includes("matic")
          ? "polygon"
          : "ethereum";

    // 0A. Live Telegraph Transaction Explainer (64-hex tx hash)
    if (this.toolkit && txHashMatch) {
      const res = await this.toolkit.lookupTransaction(txHashMatch[0], detectedChain);
      const mapped = mapToolkitResultToBrief(res);
      return {
        question,
        mode: "deterministic_grounded",
        model: null,
        answer: [
          `### ${res.headline}`,
          res.plainEnglish,
          `- **Tx Hash:** \`${String(res.data.txHash ?? txHashMatch[0])}\``,
          `- **From / To:** \`${String(res.data.from ?? "unknown")}\` → \`${String(res.data.to ?? "unknown")}\``,
          `- **Receipt:** Telegraph miner \`${res.receipt.minerSlug ?? res.receipt.operatorHost}\` · $${Number(res.receipt.billedUsd).toFixed(2)}`,
        ].join("\n"),
        highlights: mapped.highlights,
        citations: dedupeCitations(mapped.citations),
        toolsUsed: ["explain_onchain_tx"],
        answeredAt: new Date().toISOString(),
      };
    }

    // 0B. Live Telegraph Gas Price Checker
    if (this.toolkit && (/\bgas\b/.test(q) || /\bgwei\b/.test(q) || q.includes("transaction fee") || q.includes("tx fee"))) {
      const res = await this.toolkit.checkGasPrice(detectedChain);
      const mapped = mapToolkitResultToBrief(res);
      return {
        question,
        mode: "deterministic_grounded",
        model: null,
        answer: [
          `### ${res.headline}`,
          res.plainEnglish,
          `- **Receipt:** Telegraph miner \`${res.receipt.minerSlug ?? res.receipt.operatorHost}\` · $${Number(res.receipt.billedUsd).toFixed(2)}`,
          `- **Note:** ${res.disclaimer}`,
        ].join("\n"),
        highlights: mapped.highlights,
        citations: dedupeCitations(mapped.citations),
        toolsUsed: ["check_live_gas_prices"],
        answeredAt: new Date().toISOString(),
      };
    }

    // 0C. Live Telegraph Sanctions Screener
    if (this.toolkit && (q.includes("sanction") || q.includes("ofac") || q.includes("sdn") || q.includes("blacklist"))) {
      const subject = addrMatch?.[0] ?? question.replace(/.*?(?:is|check|screen)\s+/i, "").replace(/\s+(?:sanctioned|on ofac|against sanctions).*$/i, "").trim();
      const res = await this.toolkit.checkSanctions(subject || question);
      const mapped = mapToolkitResultToBrief(res);
      return {
        question,
        mode: "deterministic_grounded",
        model: null,
        answer: [
          `### ${res.headline}`,
          res.plainEnglish,
          `- **Screened Subject:** \`${String(res.data.screenedName ?? subject)}\``,
          `- **Receipt:** Telegraph miner \`${res.receipt.minerSlug ?? res.receipt.operatorHost}\` · $${Number(res.receipt.billedUsd).toFixed(2)}`,
          `- **Disclaimer:** ${res.disclaimer}`,
        ].join("\n"),
        highlights: mapped.highlights,
        citations: dedupeCitations(mapped.citations),
        toolsUsed: ["screen_wallet_sanctions"],
        answeredAt: new Date().toISOString(),
      };
    }

    // 0D. Live Telegraph Fraud Risk Detector
    if (this.toolkit && (q.includes("fraud") || q.includes("scam") || q.includes("phish") || q.includes("risk score"))) {
      const subject = addrMatch?.[0] ?? question.replace(/.*?(?:fraud|scam|risk|check)\s+(?:on|for)?\s*/i, "").trim();
      const res = await this.toolkit.checkFraudRisk(subject || question);
      const mapped = mapToolkitResultToBrief(res);
      return {
        question,
        mode: "deterministic_grounded",
        model: null,
        answer: [
          `### ${res.headline}`,
          res.plainEnglish,
          `- **Evaluated Subject:** \`${String(res.data.subject ?? subject)}\``,
          `- **Receipt:** Telegraph miner \`${res.receipt.minerSlug ?? res.receipt.operatorHost}\` · $${Number(res.receipt.billedUsd).toFixed(2)}`,
          `- **Disclaimer:** ${res.disclaimer}`,
        ].join("\n"),
        highlights: mapped.highlights,
        citations: dedupeCitations(mapped.citations),
        toolsUsed: ["detect_wallet_fraud"],
        answeredAt: new Date().toISOString(),
      };
    }

    // 1. Direct EVM address inspection
    if (addrMatch) {
      const addr = addrMatch[0];
      const network: ResearchNetworkSlug = q.includes("arbitrum")
        ? "arbitrum-one"
        : q.includes("polygon")
          ? "polygon-pos"
          : "ethereum-mainnet";
      try {
        const { result, highlights, citations } = await this.inspectEvmTokenTool(addr, network);
        return {
          question,
          mode: "deterministic_grounded",
          model: null,
          answer: `${result.name ?? "ERC-20 Contract"} (${result.symbol ?? "UNKNOWN"}) on ${network} at pinned block #${result.blockNumber} has a VERIFIED total supply of ${formatTokensCompact(result.normalizedTotalSupply, result.symbol ?? undefined)} (${result.decimals} decimals). Contract architecture: ${result.isProxy ? `Upgradeable Proxy (${result.proxyStandard})` : "Non-Proxy ERC-20"}.`,
          highlights,
          citations: dedupeCitations(citations),
          toolsUsed: ["inspect_evm_token"],
          suggestedAudit: {
            customAddress: result.contractAddress,
            label: `Audit ${result.symbol ?? "Contract"} in Launcher`,
            windowDays: 30,
          },
          answeredAt: new Date().toISOString(),
        };
      } catch (err) {
        return {
          question,
          mode: "deterministic_grounded",
          model: null,
          answer: `Could not read ERC-20 state for ${addr} on ${network}: ${err instanceof Error ? err.message : String(err)}.`,
          highlights: [],
          citations: [],
          toolsUsed: ["inspect_evm_token"],
          answeredAt: new Date().toISOString(),
        };
      }
    }

    // 2. Multi-protocol comparison (Uniswap v3 vs Aave v3)
    const mentionsUni = q.includes("uniswap") || /\buni\b/.test(q);
    const mentionsAave = q.includes("aave");
    const wantsCompare = q.includes("compare") || q.includes("vs") || (mentionsUni && mentionsAave) || (!mentionsUni && !mentionsAave);

    if (wantsCompare) {
      const [uni, aave] = await Promise.all([
        this.fetchProtocolSnapshot("uniswap-v3"),
        this.fetchProtocolSnapshot("aave-v3"),
      ]);
      const u = uni.snapshot;
      const a = aave.snapshot;
      const answer = [
        `Live deterministic comparison across LedgerIQ's golden-path protocols:`,
        `• Uniswap v3 (UNI): 30D Gross Fees ${formatUsdCompact(u.grossFees30dUsd)} (REPORTED), Net Revenue ${formatUsdCompact(u.netRevenue30dUsd)} (REPORTED), Take Rate ${u.takeRatePct ? `${u.takeRatePct}%` : "UNAVAILABLE"} (ESTIMATED), Verified Mainnet Supply ${formatTokensCompact(u.onchainTotalSupply, "UNI")} (Non-Proxy ERC-20).`,
        `• Aave v3 (AAVE): 30D Gross Fees ${formatUsdCompact(a.grossFees30dUsd)} (REPORTED), Net Revenue ${formatUsdCompact(a.netRevenue30dUsd)} (REPORTED), Take Rate ${a.takeRatePct ? `${a.takeRatePct}%` : "UNAVAILABLE"} (ESTIMATED), Verified Mainnet Supply ${formatTokensCompact(a.onchainTotalSupply, "AAVE")} (${a.isProxy ? `Proxy · ${a.proxyStandard}` : "Non-Proxy"}).`,
      ].join("\n");

      return {
        question,
        mode: "deterministic_grounded",
        model: null,
        answer,
        highlights: [
          ...uni.highlights.slice(0, 2),
          ...aave.highlights.slice(0, 2),
        ],
        citations: dedupeCitations([...uni.citations, ...aave.citations]),
        toolsUsed: ["compare_protocols"],
        suggestedAudit: {
          protocolSlug: "uniswap-v3",
          label: "Run Full Uniswap v3 Audit",
          windowDays: 30,
        },
        answeredAt: new Date().toISOString(),
      };
    }

    // 3. Single protocol focus (Uniswap v3 or Aave v3)
    const targetSlug = mentionsAave ? "aave-v3" : "uniswap-v3";
    const { snapshot: s, highlights, citations } = await this.fetchProtocolSnapshot(targetSlug);
    const answer = [
      `${s.name} (${s.symbol}) live verified snapshot:`,
      `• 30D Gross Protocol Fees: ${formatUsdCompact(s.grossFees30dUsd)} (REPORTED) | 30D Net Protocol Revenue: ${formatUsdCompact(s.netRevenue30dUsd)} (REPORTED).`,
      `• Derived Protocol Take Rate: ${s.takeRatePct ? `${s.takeRatePct}%` : "UNAVAILABLE"} (ESTIMATED via decimal.js) | Annualized Net Run-Rate: ${formatUsdCompact(s.annualizedRevenueUsd)} (ESTIMATED).`,
      `• On-Chain Supply: ${formatTokensCompact(s.onchainTotalSupply, s.symbol)} VERIFIED via Ethereum Mainnet viem at block #${s.pinnedBlock ?? "latest"} (${s.isProxy ? `Upgradeable Proxy: ${s.proxyStandard}` : "Non-Proxy ERC-20"}).`,
    ].join("\n");

    return {
      question,
      mode: "deterministic_grounded",
      model: null,
      answer,
      highlights,
      citations: dedupeCitations(citations),
      toolsUsed: ["get_protocol_financials"],
      suggestedAudit: {
        protocolSlug: s.slug,
        label: `Run Full ${s.name} Audit`,
        windowDays: 30,
      },
      answeredAt: new Date().toISOString(),
    };
  }
}
