import { PrismaClient, NetworkRole, NetworkEnvironment, UserRole } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // 1. Seed Reviewer Mode default user (used when DEMO_BYPASS_AUTH=true)
  await prisma.user.upsert({
    where: { email: "reviewer@crypto-intel.local" },
    update: {},
    create: {
      email: "reviewer@crypto-intel.local",
      displayName: "Institutional Reviewer",
      role: UserRole.REVIEWER,
      isActive: true,
    },
  });

  // 2. Seed Strictly Separated Blockchain Networks
  // Settlement Layer: Ethereum Sepolia ONLY
  const sepolia = await prisma.blockchainNetwork.upsert({
    where: { slug: "ethereum-sepolia" },
    update: {
      escrowContract: "0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b",
    },
    create: {
      slug: "ethereum-sepolia",
      name: "Ethereum Sepolia (Telegraph Settlement)",
      chainId: 11155111,
      caip2Id: "eip155:11155111",
      role: NetworkRole.SETTLEMENT,
      environment: NetworkEnvironment.TESTNET,
      nativeSymbol: "ETH",
      rpcUrlEnvKey: "SEPOLIA_RPC_URL",
      explorerBaseUrl: "https://sepolia.etherscan.io",
      escrowContract: "0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b",
      isEnabled: true,
    },
  });

  // Research Read Layer: Ethereum Mainnet (and configurable EVM chains)
  const mainnet = await prisma.blockchainNetwork.upsert({
    where: { slug: "ethereum-mainnet" },
    update: {},
    create: {
      slug: "ethereum-mainnet",
      name: "Ethereum Mainnet (Read-Only Research)",
      chainId: 1,
      caip2Id: "eip155:1",
      role: NetworkRole.RESEARCH,
      environment: NetworkEnvironment.MAINNET,
      nativeSymbol: "ETH",
      rpcUrlEnvKey: "MAINNET_RPC_URL",
      explorerBaseUrl: "https://etherscan.io",
      escrowContract: null,
      isEnabled: true,
    },
  });

  await prisma.blockchainNetwork.upsert({
    where: { slug: "arbitrum-one" },
    update: {},
    create: {
      slug: "arbitrum-one",
      name: "Arbitrum One (Read-Only Research)",
      chainId: 42161,
      caip2Id: "eip155:42161",
      role: NetworkRole.RESEARCH,
      environment: NetworkEnvironment.MAINNET,
      nativeSymbol: "ETH",
      rpcUrlEnvKey: "ARBITRUM_RPC_URL",
      explorerBaseUrl: "https://arbiscan.io",
      escrowContract: null,
      isEnabled: true,
    },
  });

  await prisma.blockchainNetwork.upsert({
    where: { slug: "polygon-pos" },
    update: {},
    create: {
      slug: "polygon-pos",
      name: "Polygon PoS (Read-Only Research)",
      chainId: 137,
      caip2Id: "eip155:137",
      role: NetworkRole.RESEARCH,
      environment: NetworkEnvironment.MAINNET,
      nativeSymbol: "POL",
      rpcUrlEnvKey: "POLYGON_RPC_URL",
      explorerBaseUrl: "https://polygonscan.com",
      escrowContract: null,
      isEnabled: true,
    },
  });

  // 3. Seed Golden-Path Protocol #1: Uniswap v3 (Ethereum Mainnet, UNI)
  const uniswap = await prisma.protocol.upsert({
    where: { slug: "uniswap-v3" },
    update: {},
    create: {
      slug: "uniswap-v3",
      name: "Uniswap v3",
      category: "Decentralized Exchange (AMM)",
      description:
        "Concentrated-liquidity automated market maker across multiple fee tiers (0.01%, 0.05%, 0.30%, 1.00%) on Ethereum Mainnet.",
      websiteUrl: "https://uniswap.org",
      defillamaSlug: "uniswap",
      coingeckoId: "uniswap",
      treasuryAddress: "0x1a9C8182C09F50C8318d769245beA52c32BE35BC", // Uniswap Governance Timelock
      feeCollectorAddress: "0x1F98431c8aD98523631AE4a59f267346ea31F984", // Uniswap v3 Factory
      primaryNetworkId: mainnet.id,
      isGoldenPath: true,
    },
  });

  await prisma.token.upsert({
    where: {
      networkId_contractAddress: {
        networkId: mainnet.id,
        contractAddress: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984",
      },
    },
    update: {},
    create: {
      protocolId: uniswap.id,
      networkId: mainnet.id,
      symbol: "UNI",
      name: "Uniswap",
      contractAddress: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984",
      decimals: 18,
      isProxy: false,
      coingeckoId: "uniswap",
      isPrimary: true,
    },
  });

  // 4. Seed Golden-Path Protocol #2: Aave v3 (Ethereum Mainnet, AAVE)
  const aave = await prisma.protocol.upsert({
    where: { slug: "aave-v3" },
    update: {},
    create: {
      slug: "aave-v3",
      name: "Aave v3",
      category: "Decentralized Lending & Borrowing",
      description:
        "Non-custodial liquidity and lending protocol with upgradeable proxy pool architecture and reserve factor protocol revenue.",
      websiteUrl: "https://aave.com",
      defillamaSlug: "aave",
      coingeckoId: "aave",
      treasuryAddress: "0x464C71f6c2F760DdA6093dCB91C24c39e5d6e18c", // Aave Collector (Proxy)
      feeCollectorAddress: "0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2", // Aave v3 Pool (Proxy)
      primaryNetworkId: mainnet.id,
      isGoldenPath: true,
    },
  });

  await prisma.token.upsert({
    where: {
      networkId_contractAddress: {
        networkId: mainnet.id,
        contractAddress: "0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9",
      },
    },
    update: {},
    create: {
      protocolId: aave.id,
      networkId: mainnet.id,
      symbol: "AAVE",
      name: "Aave Token",
      contractAddress: "0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9",
      decimals: 18,
      isProxy: true,
      coingeckoId: "aave",
      isPrimary: true,
    },
  });

  console.log("Seeded networks:", sepolia.slug, mainnet.slug, "| golden-path protocols:", uniswap.slug, aave.slug);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
