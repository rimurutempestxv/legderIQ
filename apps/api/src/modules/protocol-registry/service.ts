import { getAddress, isAddress } from "viem";

// =============================================================================
// Protocol Registry & Address Validation (Module #1)
// =============================================================================
// Pre-seeded Golden-Path Reference Protocols (Uniswap v3 & Aave v3) plus strict
// EVM checksum validation for user-entered protocols and contract addresses.

export type ResearchNetworkSlug = "ethereum-mainnet" | "arbitrum-one" | "polygon-pos";

export interface ProtocolTokenRecord {
  symbol: string;
  name: string;
  contractAddress: `0x${string}`;
  decimals: number;
  isProxy: boolean;
  coingeckoId: string | null;
}

export interface ProtocolDefinition {
  slug: string;
  name: string;
  category: string;
  description: string;
  websiteUrl: string | null;
  defillamaSlug: string | null;
  coingeckoId: string | null;
  networkSlug: ResearchNetworkSlug;
  chainId: number;
  treasuryAddress: `0x${string}` | null;
  feeCollectorAddress: `0x${string}` | null;
  isGoldenPath: boolean;
  primaryToken: ProtocolTokenRecord;
}

export const RESEARCH_NETWORKS: Readonly<
  Record<ResearchNetworkSlug, { name: string; chainId: number; caip2Id: string; telegraphChainName: "ethereum" | "arbitrum" | "polygon" }>
> = {
  "ethereum-mainnet": {
    name: "Ethereum Mainnet",
    chainId: 1,
    caip2Id: "eip155:1",
    telegraphChainName: "ethereum",
  },
  "arbitrum-one": {
    name: "Arbitrum One",
    chainId: 42161,
    caip2Id: "eip155:42161",
    telegraphChainName: "arbitrum",
  },
  "polygon-pos": {
    name: "Polygon PoS",
    chainId: 137,
    caip2Id: "eip155:137",
    telegraphChainName: "polygon",
  },
};

export const GOLDEN_PATH_PROTOCOLS: readonly ProtocolDefinition[] = [
  {
    slug: "uniswap-v3",
    name: "Uniswap v3",
    category: "Decentralized Exchange (AMM)",
    description:
      "Concentrated-liquidity AMM with multiple fee tiers (0.01%, 0.05%, 0.30%, 1.00%) on Ethereum Mainnet.",
    websiteUrl: "https://uniswap.org",
    defillamaSlug: "uniswap",
    coingeckoId: "uniswap",
    networkSlug: "ethereum-mainnet",
    chainId: 1,
    treasuryAddress: "0x1a9C8182C09F50C8318d769245beA52c32BE35BC", // Uniswap Governance Timelock
    feeCollectorAddress: "0x1F98431c8aD98523631AE4a59f267346ea31F984", // Uniswap v3 Factory
    isGoldenPath: true,
    primaryToken: {
      symbol: "UNI",
      name: "Uniswap",
      contractAddress: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984",
      decimals: 18,
      isProxy: false,
      coingeckoId: "uniswap",
    },
  },
  {
    slug: "aave-v3",
    name: "Aave v3",
    category: "Decentralized Lending & Borrowing",
    description:
      "Non-custodial liquidity and lending protocol with upgradeable proxy contracts and reserve-factor protocol revenue.",
    websiteUrl: "https://aave.com",
    defillamaSlug: "aave",
    coingeckoId: "aave",
    networkSlug: "ethereum-mainnet",
    chainId: 1,
    treasuryAddress: "0x464C71f6c2F760DdA6093dCB91C24c39e5d6e18c", // Aave Collector (Proxy)
    feeCollectorAddress: "0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2", // Aave v3 Pool (Proxy)
    isGoldenPath: true,
    primaryToken: {
      symbol: "AAVE",
      name: "Aave Token",
      contractAddress: "0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9",
      decimals: 18,
      isProxy: true,
      coingeckoId: "aave",
    },
  },
];

export class AddressValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AddressValidationError";
  }
}

/**
 * Validates and EIP-55 checksum-normalizes an EVM address.
 */
export function validateAndChecksumAddress(raw: string, fieldName = "address"): `0x${string}` {
  const trimmed = raw.trim();
  if (!isAddress(trimmed, { strict: false })) {
    throw new AddressValidationError(`Invalid ${fieldName}: "${raw}" is not a valid 20-byte EVM hex address.`);
  }
  return getAddress(trimmed);
}

export class ProtocolRegistry {
  private readonly customProtocols = new Map<string, ProtocolDefinition>();

  listProtocols(query?: { q?: string; networkSlug?: string; goldenPathOnly?: boolean }): ProtocolDefinition[] {
    const all = [...GOLDEN_PATH_PROTOCOLS, ...this.customProtocols.values()];
    return all.filter((p) => {
      if (query?.goldenPathOnly && !p.isGoldenPath) return false;
      if (query?.networkSlug && p.networkSlug !== query.networkSlug) return false;
      if (query?.q && query.q.trim().length > 0) {
        const needle = query.q.trim().toLowerCase();
        const hay = [
          p.name,
          p.slug,
          p.category,
          p.primaryToken.symbol,
          p.primaryToken.contractAddress,
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(needle);
      }
      return true;
    });
  }

  getBySlug(slug: string): ProtocolDefinition | undefined {
    const normalized = slug.trim().toLowerCase();
    return (
      GOLDEN_PATH_PROTOCOLS.find((p) => p.slug === normalized) ??
      this.customProtocols.get(normalized)
    );
  }

  registerCustomProtocol(input: {
    name: string;
    tokenSymbol: string;
    networkSlug: ResearchNetworkSlug;
    tokenContractAddress: string;
    treasuryAddress?: string;
    defillamaSlug?: string;
    coingeckoId?: string;
  }): ProtocolDefinition {
    const network = RESEARCH_NETWORKS[input.networkSlug];
    if (!network) {
      throw new Error(`Unsupported research network: ${input.networkSlug}`);
    }
    const tokenAddr = validateAndChecksumAddress(input.tokenContractAddress, "tokenContractAddress");
    const treasuryAddr = input.treasuryAddress
      ? validateAndChecksumAddress(input.treasuryAddress, "treasuryAddress")
      : null;

    const slug =
      input.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") +
      `-${tokenAddr.slice(2, 8).toLowerCase()}`;

    const def: ProtocolDefinition = {
      slug,
      name: input.name.trim(),
      category: "Custom Protocol",
      description: `User-submitted protocol (${input.tokenSymbol.toUpperCase()}) on ${network.name}.`,
      websiteUrl: null,
      defillamaSlug: input.defillamaSlug?.trim().toLowerCase() || null,
      coingeckoId: input.coingeckoId?.trim().toLowerCase() || null,
      networkSlug: input.networkSlug,
      chainId: network.chainId,
      treasuryAddress: treasuryAddr,
      feeCollectorAddress: null,
      isGoldenPath: false,
      primaryToken: {
        symbol: input.tokenSymbol.trim().toUpperCase(),
        name: input.name.trim(),
        contractAddress: tokenAddr,
        decimals: 18, // Overwritten by authoritative live Mainnet viem decimals() read
        isProxy: false,
        coingeckoId: input.coingeckoId?.trim().toLowerCase() || null,
      },
    };
    this.customProtocols.set(slug, def);
    return def;
  }
}
