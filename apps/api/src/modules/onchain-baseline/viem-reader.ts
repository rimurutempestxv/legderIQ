import { Decimal } from "decimal.js";
import {
  createPublicClient,
  defineChain,
  getAddress,
  http,
  parseAbi,
  type PublicClient,
} from "viem";
import { RESEARCH_NETWORKS, type ResearchNetworkSlug } from "../protocol-registry/service.js";

// =============================================================================
// Read-Only Mainnet / EVM On-Chain Reader (Module #7A)
// =============================================================================
// Strictly READ-ONLY research layer (never signs transactions, never touches Sepolia).
// Authoritatively verifies ERC-20 totalSupply(), decimals(), proxy implementation slots,
// and pinned-block native balances & nonces via viem.

// EIP-1967 implementation slot: bytes32(uint256(keccak256('eip1967.proxy.implementation')) - 1)
const EIP1967_IMPLEMENTATION_SLOT =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc" as const;
// EIP-1967 beacon slot
const EIP1967_BEACON_SLOT =
  "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50" as const;
// Legacy ZeppelinOS / OpenZeppelin unstructured proxy slot (used by AAVE / USDC legacy proxies)
const ZEPPELIN_IMPLEMENTATION_SLOT =
  "0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3" as const;

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const ERC20_READ_ABI = parseAbi([
  "function totalSupply() view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function name() view returns (string)",
]);

export interface OnChainTokenVerification {
  networkSlug: ResearchNetworkSlug;
  chainId: number;
  caip2Id: string;
  rpcHost: string;
  contractAddress: `0x${string}`;
  blockNumber: bigint;
  observedAt: string;
  hasBytecode: boolean;
  symbol: string | null;
  name: string | null;
  decimals: number;
  rawTotalSupply: string; // Exact integer string (BigInt)
  normalizedTotalSupply: Decimal; // Decimal(rawTotalSupply) / 10^decimals
  isProxy: boolean;
  proxyStandard: "EIP-1967" | "EIP-1967-BEACON" | "ZEPPELIN_UNSTRUCTURED" | "NONE";
  implementationAddress: `0x${string}` | null;
}

export interface OnChainTreasurySnapshot {
  networkSlug: ResearchNetworkSlug;
  chainId: number;
  rpcHost: string;
  address: `0x${string}`;
  blockNumber: bigint;
  observedAt: string;
  nativeBalanceWei: string;
  nativeBalanceGwei: Decimal;
  nativeBalanceEth: Decimal;
  txCount: number;
}

/**
 * Pure deterministic scaling of raw ERC-20 totalSupply by contract decimals using decimal.js.
 * Cleanly supports 18-decimal (UNI, AAVE), 6-decimal (USDC), 8-decimal (WBTC), or 0-decimal tokens.
 */
export function scaleTokenAmount(rawAmount: bigint | string, decimals: number): Decimal {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error(`Invalid ERC-20 decimals value: ${decimals}`);
  }
  const rawDec = new Decimal(typeof rawAmount === "bigint" ? rawAmount.toString() : rawAmount);
  if (decimals === 0) return rawDec;
  return rawDec.div(new Decimal(10).pow(decimals));
}

function extractAddressFromStorageWord(word: `0x${string}` | undefined): `0x${string}` | null {
  if (!word || word === "0x" || /^0x0+$/.test(word)) return null;
  const hex = word.slice(2).padStart(64, "0");
  const addrHex = `0x${hex.slice(24)}` as `0x${string}`;
  if (addrHex.toLowerCase() === ZERO_ADDRESS) return null;
  try {
    return getAddress(addrHex);
  } catch {
    return null;
  }
}

export interface MainnetRpcUrls {
  "ethereum-mainnet": string;
  "arbitrum-one": string;
  "polygon-pos": string;
}

export class ReadOnlyOnChainService {
  private readonly clients = new Map<ResearchNetworkSlug, { client: PublicClient; rpcHost: string }>();

  constructor(private readonly rpcUrls: MainnetRpcUrls) {}

  private getClient(networkSlug: ResearchNetworkSlug): { client: PublicClient; rpcHost: string } {
    const existing = this.clients.get(networkSlug);
    if (existing) return existing;

    const meta = RESEARCH_NETWORKS[networkSlug];
    const url = this.rpcUrls[networkSlug];
    if (!meta || !url) {
      throw new Error(`No read-only RPC configured for research network: ${networkSlug}`);
    }

    const chain = defineChain({
      id: meta.chainId,
      name: meta.name,
      nativeCurrency: { name: "Native", symbol: networkSlug === "polygon-pos" ? "POL" : "ETH", decimals: 18 },
      rpcUrls: { default: { http: [url] } },
    });

    const client = createPublicClient({
      chain,
      transport: http(url, { timeout: 20_000, retryCount: 2 }),
    });

    let rpcHost = url;
    try {
      rpcHost = new URL(url).hostname.toLowerCase();
    } catch {
      // keep raw
    }

    const entry = { client, rpcHost };
    this.clients.set(networkSlug, entry);
    return entry;
  }

  async getLatestBlockNumber(networkSlug: ResearchNetworkSlug = "ethereum-mainnet"): Promise<bigint> {
    const { client } = this.getClient(networkSlug);
    return client.getBlockNumber();
  }

  /**
   * Authoritatively reads ERC-20 totalSupply(), decimals(), metadata, and proxy slots
   * at a pinned block number on Mainnet (read-only).
   */
  async verifyTokenSupply(
    contractAddress: `0x${string}`,
    networkSlug: ResearchNetworkSlug = "ethereum-mainnet",
    pinnedBlock?: bigint,
  ): Promise<OnChainTokenVerification> {
    const { client, rpcHost } = this.getClient(networkSlug);
    const meta = RESEARCH_NETWORKS[networkSlug];
    const blockNumber = pinnedBlock ?? (await client.getBlockNumber());

    const bytecode = await client.getCode({ address: contractAddress, blockNumber });
    const hasBytecode = Boolean(bytecode && bytecode !== "0x" && bytecode.length > 2);
    if (!hasBytecode) {
      throw new Error(
        `No contract bytecode found at ${contractAddress} on ${meta.name} (block ${blockNumber.toString()}).`,
      );
    }

    const [rawSupply, decimals, symbol, name, slot1967, slotBeacon, slotZeppelin] = await Promise.all([
      client.readContract({
        address: contractAddress,
        abi: ERC20_READ_ABI,
        functionName: "totalSupply",
        blockNumber,
      }),
      client.readContract({
        address: contractAddress,
        abi: ERC20_READ_ABI,
        functionName: "decimals",
        blockNumber,
      }),
      client
        .readContract({
          address: contractAddress,
          abi: ERC20_READ_ABI,
          functionName: "symbol",
          blockNumber,
        })
        .catch(() => null),
      client
        .readContract({
          address: contractAddress,
          abi: ERC20_READ_ABI,
          functionName: "name",
          blockNumber,
        })
        .catch(() => null),
      client.getStorageAt({ address: contractAddress, slot: EIP1967_IMPLEMENTATION_SLOT, blockNumber }).catch(() => undefined),
      client.getStorageAt({ address: contractAddress, slot: EIP1967_BEACON_SLOT, blockNumber }).catch(() => undefined),
      client.getStorageAt({ address: contractAddress, slot: ZEPPELIN_IMPLEMENTATION_SLOT, blockNumber }).catch(() => undefined),
    ]);

    const impl1967 = extractAddressFromStorageWord(slot1967);
    const implBeacon = extractAddressFromStorageWord(slotBeacon);
    const implZeppelin = extractAddressFromStorageWord(slotZeppelin);

    let proxyStandard: OnChainTokenVerification["proxyStandard"] = "NONE";
    let implementationAddress: `0x${string}` | null = null;
    if (impl1967) {
      proxyStandard = "EIP-1967";
      implementationAddress = impl1967;
    } else if (implBeacon) {
      proxyStandard = "EIP-1967-BEACON";
      implementationAddress = implBeacon;
    } else if (implZeppelin) {
      proxyStandard = "ZEPPELIN_UNSTRUCTURED";
      implementationAddress = implZeppelin;
    }

    const decNum = Number(decimals);
    const normalizedTotalSupply = scaleTokenAmount(rawSupply, decNum);

    return {
      networkSlug,
      chainId: meta.chainId,
      caip2Id: meta.caip2Id,
      rpcHost,
      contractAddress: getAddress(contractAddress),
      blockNumber,
      observedAt: new Date().toISOString(),
      hasBytecode,
      symbol: symbol ? String(symbol) : null,
      name: name ? String(name) : null,
      decimals: decNum,
      rawTotalSupply: rawSupply.toString(),
      normalizedTotalSupply,
      isProxy: proxyStandard !== "NONE",
      proxyStandard,
      implementationAddress,
    };
  }

  /**
   * Reads native balance (Gwei / ETH) and nonce (tx_count) at a pinned block for
   * direct cross-verification against Telegraph ONCHAIN_METRIC_VERIFY_GENERAL.
   */
  async readTreasurySnapshot(
    address: `0x${string}`,
    networkSlug: ResearchNetworkSlug = "ethereum-mainnet",
    pinnedBlock?: bigint,
  ): Promise<OnChainTreasurySnapshot> {
    const { client, rpcHost } = this.getClient(networkSlug);
    const meta = RESEARCH_NETWORKS[networkSlug];
    const blockNumber = pinnedBlock ?? (await client.getBlockNumber());

    const [balanceWei, txCount] = await Promise.all([
      client.getBalance({ address, blockNumber }),
      client.getTransactionCount({ address, blockNumber }),
    ]);

    const weiDec = new Decimal(balanceWei.toString());
    return {
      networkSlug,
      chainId: meta.chainId,
      rpcHost,
      address: getAddress(address),
      blockNumber,
      observedAt: new Date().toISOString(),
      nativeBalanceWei: balanceWei.toString(),
      nativeBalanceGwei: weiDec.div(new Decimal(10).pow(9)),
      nativeBalanceEth: weiDec.div(new Decimal(10).pow(18)),
      txCount,
    };
  }
}
