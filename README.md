# VeriLedger — Evidence-Backed Crypto Financial Intelligence Platform

An institutional-grade cryptocurrency financial intelligence platform powered by **Telegraph Protocol** (Ethereum Sepolia escrow settlement), **read-only Ethereum Mainnet `viem` verification**, **DefiLlama & CoinGecko baselines**, and **100% deterministic `decimal.js` financial accounting**, designed with a warm-minimalist **"Atmospheric Light"** UI inspired by [Dreelio](https://dreelio.framer.website).

---

## Key Capabilities

* **Strict Two-Layer Network Separation**
  * **Settlement Layer:** **Ethereum Sepolia (`eip155:11155111`)** exclusively for Telegraph Protocol escrow micro-payments against Ledger Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b` (Base Sepolia `eip155:84532` and Solana x402 silent substitution are rejected in code).
  * **Research Read Layer:** Read-only **Ethereum Mainnet (`eip155:1`)** (plus Arbitrum One & Polygon PoS) via `viem` for authoritative `totalSupply()`, `decimals()`, EIP-1967 / Beacon / Zeppelin proxy detection, and pinned-block state reads.
* **Autonomous Telegraph Intelligence & Spend Guardrails**
  * Live canonical intents (`TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL`, `WASH_TRADING_DETECTION_GENERAL`, `ONCHAIN_METRIC_VERIFY_GENERAL`, `TOKEN_HOLDER_COUNT_GENERAL`, `CRYPTO_PRICE_USD`, `TVL_LOOKUP_GENERAL`).
  * Deterministic backend **Payment Controller** enforcing `MAX_JOB_BUDGET_USD`, rolling 24h `MAX_DAILY_BUDGET_USD`, `MAX_TELEGRAPH_CALLS_PER_JOB`, and SHA-256 idempotency (`sha256(jobId | intent | canonicalInput | timeWindow)`).
  * Graceful degradation (`COMPLETED_WITH_GAPS`): unavailable intents never fabricate results or receipts.
* **Deterministic `decimal.js` Token Income Statement & Evidence Centre**
  * Zero native JS float math for monetary or token-supply calculations (handles 18-decimal `UNI`/`AAVE`, 6-decimal `USDC`, 8-decimal `WBTC`).
  * Separates **Gross Protocol Fees**, **Net Protocol Revenue**, and **Token-Holder Revenue**, marking missing deductions explicitly as `UNAVAILABLE`.
  * Interactive **Evidence Centre Inspector Drawer** with `operatorHost` tracking so same-operator miners are never counted as independent corroboration.
  * One-click **Institutional PDF Report Export** (`GET /api/v1/research-jobs/:jobId/report/pdf`).
  * Reviewer Mode (`DEMO_BYPASS_AUTH=true` by default).

---

## Monorepo Architecture

```text
crypto-intel-platform/
├── apps/
│   ├── api/            # Fastify v5 + TypeScript REST & SSE API, Orchestrator, Telegraph Client, Financial Engine
│   └── web/            # Next.js 15 App Router + TanStack Query + Recharts (Dreelio Atmospheric Light UI)
├── packages/
│   ├── db/             # 16-model Prisma PostgreSQL schema & Golden-Path seed (Uniswap v3, Aave v3)
│   └── shared/         # Shared Zod API contracts, SSE event schemas, job state machine, metric specs
├── docs/
│   ├── TELEGRAPH_DISCOVERY.md
│   ├── ARCHITECTURE.md
│   └── PROGRESS.md
└── .env.example
```

---

## Quickstart (Local Reviewer Mode)

```bash
# 1. Install workspace dependencies
npm install

# 2. Copy environment template (DEMO_BYPASS_AUTH=true by default)
cp .env.example .env

# 3. Generate Prisma client, typecheck & run unit + live integration tests
npm run db:generate
npm run typecheck
npm run test

# 4. Run Backend API (port 4000) and Frontend Web App (port 3000)
npm run dev:api
npm run dev:web
```

Open **`http://localhost:3000`** to launch research jobs on **Uniswap v3**, **Aave v3**, or any custom EVM contract address.

### Enabling Live Paid Telegraph Sepolia Requests

Add one of the following to `.env` (with `TELEGRAPH_DRY_RUN=false`):
* **Option A (Ethereum Sepolia Escrow Wallet):** `TELEGRAPH_PRIVATE_KEY=0x<funded-sepolia-key>` (deposited into Telegraph Ledger Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`)
* **Option B (Anjoman API Key):** `TELEGRAPH_AUTH_MODE=anjoman_key` and `TELEGRAPH_API_KEY=anjoman_<key>`

Verify live Telegraph connectivity:
```bash
npm run -w @crypto-intel/api verify:telegraph-live
```

---

## Documentation

* [Technical Discovery (Telegraph, Schemas & Dreelio Audit)](docs/TELEGRAPH_DISCOVERY.md)
* [System Architecture & Diagrams](docs/ARCHITECTURE.md)
* [Fastify REST & SSE API Reference](docs/API_REFERENCE.md)
* [Reviewer & Reproducible Demonstration Guide](docs/REVIEWER_GUIDE.md)
* [Project Progress & Integration Status](docs/PROGRESS.md)

## Docker & Cloud Deployment

```bash
# Full local stack (PostgreSQL 16 + Prisma push/seed + Fastify API + Next.js Web)
cp .env.example .env
docker compose up --build
```

* **Frontend (Vercel):** Pre-configured via `vercel.json` (`NEXT_PUBLIC_API_URL` pointing to deployed API).
* **Backend + PostgreSQL:** Multi-stage `apps/api/Dockerfile` + `packages/db/prisma/schema.prisma` ready for Render, Railway, or Fly.io with managed PostgreSQL.
