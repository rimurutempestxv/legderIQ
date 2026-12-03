import { Decimal } from "decimal.js";
import { GoogleGenAI } from "@google/genai";
import { getAddress } from "viem";
import type { ProtocolRegistry, ResearchNetworkSlug } from "../protocol-registry/service.js";
import type { ReadOnlyOnChainService } from "../onchain-baseline/viem-reader.js";
import type { DefiLlamaConnector } from "../onchain-baseline/defillama.js";
import type { CoinGeckoConnector } from "../onchain-baseline/coingecko.js";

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

const SYSTEM_INSTRUCTION = `You are LedgerIQ's Institutional Crypto Financial Intelligence Analyst.
Rules you MUST obey:
1. NEVER invent, estimate from memory, or fabricate any financial figure, supply number, fee, revenue, or contract property.
2. ALWAYS call the provided deterministic tools (get_protocol_financials, inspect_evm_token, compare_protocols) to retrieve live Mainnet viem, DefiLlama, and CoinGecko figures before answering numerical questions.
3. Explicitly preserve LedgerIQ's verification taxonomy when citing figures:
   - VERIFIED: direct Ethereum Mainnet read-only viem contract calls (totalSupply, decimals, proxy slots).
   - REPORTED: external public baselines (DefiLlama fees/revenue, CoinGecko market cap/circulating supply).
   - ESTIMATED: deterministic decimal.js derivations (take rate = netRevenue / grossFees, annualized run-rate, P/F, P/S).
   - UNAVAILABLE: when a source returns null or 404.
4. Keep answers concise, crisp, institutional, and scannable (2-4 short paragraphs or bullet points). Never give investment advice.`;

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
];

export class LedgerIqAnalystService {
  private readonly apiKey?: string;
  private readonly model: string;

  constructor(
    private readonly registry: ProtocolRegistry,
    private readonly onchain: ReadOnlyOnChainService,
    private readonly defillama: DefiLlamaConnector,
    private readonly coingecko: CoinGeckoConnector,
    opts: { apiKey?: string; model?: string } = {},
  ) {
    this.apiKey = opts.apiKey?.trim() || undefined;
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

    const executeNamedTool = async (name: string, args: Record<string, unknown>) => {
      toolsUsed.push(name);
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
        return snapshot;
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
        return result;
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
        return settled.map((s) => s.snapshot);
      }

      return { error: `Unknown tool: ${name}` };
    };

    // -------------------------------------------------------------------------
    // MODE A: LIVE GEMINI 4 HYDROGEN (Interactions API + Function Calling)
    // -------------------------------------------------------------------------
    let geminiErrorMsg: string | undefined;
    if (this.apiKey) {
      const candidateModels = [...new Set([this.model, "gemini-4-hydrogen", "gemini-3.5-flash-lite"])];
      const ai = new GoogleGenAI({ apiKey: this.apiKey });

      for (const candidateModel of candidateModels) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let input: any = cleanQuestion;
          let previousId: string | undefined;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let interaction: any;

          for (let turn = 0; turn < 4; turn++) {
            interaction = await ai.interactions.create({
              model: candidateModel,
              system_instruction: SYSTEM_INSTRUCTION,
              input,
              tools: ANALYST_TOOLS,
              ...(previousId ? { previous_interaction_id: previousId } : {}),
            });

            const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
            const functionResults: Array<{
              type: "function_result";
              name: string;
              call_id: string;
              result: string;
            }> = [];

            for (const step of steps) {
              if (step?.type === "function_call" && step.name && step.id) {
                const args =
                  step.arguments && typeof step.arguments === "object"
                    ? (step.arguments as Record<string, unknown>)
                    : {};
                const toolOutput = await executeNamedTool(String(step.name), args).catch(
                  (err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }),
                );
                functionResults.push({
                  type: "function_result",
                  name: String(step.name),
                  call_id: String(step.id),
                  result: JSON.stringify(toolOutput),
                });
              }
            }

            if (functionResults.length === 0) break;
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
    const addrMatch = question.match(/0x[a-fA-F0-9]{40}/);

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
