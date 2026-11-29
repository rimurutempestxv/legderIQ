# Phase 1 — Technical Discovery: Telegraph Protocol, Baseline Data & Frontend Template

> **Verification Timestamp (UTC):** `2026-11-29T01:44:00Z – 01:55:00Z`  
> **Discovery Method:** Direct live HTTP/JSON-RPC queries against Telegraph testnet (`devnode.telegraphprotocol.com`), Anjoman backend (`backend.telegraphprotocol.com`), Ethereum Sepolia RPC, Ethereum Mainnet RPC, DefiLlama, CoinGecko, npm registry (`@telegraphprotocol/telegraph-protocol-mcp@2.3.0`), GitHub official repo (`telegraphprotocol/telegraph-mcp`), and live visual audit of `https://dreelio.framer.website`.  
> **Status:** Live network & terminal access CONFIRMED. Zero mocked data in this document.

---

## 1. Official Package & Ecosystem Findings

* **Official MCP / Reference Package:** `@telegraphprotocol/telegraph-protocol-mcp` — latest version **`2.3.0`** (published on npm; repository `https://github.com/telegraphprotocol/telegraph-mcp`).
* **Key Dependencies in Official Client:** `viem ^2.21.0`, `zod ^3.25.0`, `@x402/fetch ^2.11.0`, `@x402/evm ^2.11.0`, `@x402/core ^2.11.0`.
* **Two Official Integration Modes:**
  1. **Direct Wallet Escrow Mode (Primary / Recommended for Sepolia Settlement):** Backend signs per-call EIP-191 escrow authorizations using a server-side throwaway Ethereum Sepolia private key (`TELEGRAPH_PRIVATE_KEY`) against funds deposited once into the Telegraph Ledger Diamond on Ethereum Sepolia (`eip155:11155111`).
  2. **Anjoman API Key Mode (Supported Secondary Mode):** Backend sends `Authorization: Bearer <TELEGRAPH_API_KEY>` (`anjoman_...` or legacy `tgk_...`) to `https://backend.telegraphprotocol.com`, which executes asks against the Anjoman account's escrow balance (rate-limited at 30 req/min per key).

---

## 2. Live Telegraph & Anjoman Endpoints (Verified)

### A. Telegraph Testnet Node (`https://devnode.telegraphprotocol.com`)
| Endpoint | Method | Auth / Payment | Verified Status | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `/engine/v1/intents` | `GET` | Free | `HTTP 200` (136 canonical on-chain intents) | Full canonical intent catalog with lifecycle state and miner counts |
| `/engine/v1/intents/:intentId` | `GET` | Free | `HTTP 200` | Full request params schema, response fields schema, onchain format, and compatible miners list |
| `/engine/v1/miners` | `GET` | Free | `HTTP 200` (2,204 miners listed) | Full miner registry with `id`, `slug`, `name`, `base_url`, `capabilities`, `cost_per_call` |
| `/leaderboard/miners?intent=:id&limit=:n` | `GET` | Free | `HTTP 200` (Epoch 76 active) | Current epoch's scored miner rankings per intent |
| `/api/epoch` | `GET` | Free | `HTTP 200` (`current_epoch: 76`, `3h0m0s` duration) | Current epoch number, settlement epoch, and countdown to next ranking |
| `/v1/ledger/account/:address` | `GET` | Free | Documented in official `src/chain.ts` | Escrow spendable balance (`available`), total `balance`, `deposited`, `unbilled`, and withdrawal status (in μUSDC) |
| `/v1/ledger/proof/:address` | `GET` | Free | Documented in official `guides/2-payments.md` | Merkle proof / calldata for epoch ledger verification & withdrawals |
| `/engine/v1/ask` | `POST` | Paid (`HTTP 402` challenge) | `HTTP 402` verified live | Auto-routed ask (node picks top-ranked live miner and optionally recovers missing fields within `max_budget_usdc`) |
| `/engine/v1/ask/:minerSlugOrId` | `POST` | Paid (`HTTP 402` challenge) | Documented in official `src/tools.ts` | Direct single-miner call (no routing / no fallback; useful for independent-operator corroboration) |

> **Note on Non-Existent Paths Tested:** `/health`, `/engine/v1/health`, `/engine/v1/providers`, and `/engine/v1/rankings` all return `HTTP 404` on `devnode.telegraphprotocol.com`. Always use `/api/epoch` for liveness and `/leaderboard/miners` for rankings.

### B. Anjoman Backend (`https://backend.telegraphprotocol.com`)
| Endpoint | Method | Auth | Verified Status | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `/engine/ask` | `POST` | `Authorization: Bearer anjoman_...` | `HTTP 401` (reachable, auth enforced) | Auto-routed ask paid from Anjoman account escrow (`{ result, receipt }`) |
| `/engine/ask/:miner` | `POST` | `Authorization: Bearer anjoman_...` | Documented in official `src/api.ts` | Direct single-miner ask paid from Anjoman account escrow |
| `/agent/chat` | `POST` | `Authorization: Bearer anjoman_...` | Documented in official `src/api.ts` | Multi-step Anjoman agent call (may return `HTTP 202` with `jobId`, polled via `GET /agent/jobs/:jobId`) |

---

## 3. Verified Payment & Settlement Protocol (Ethereum Sepolia)

### Live HTTP 402 Challenge Observed on `POST https://devnode.telegraphprotocol.com/engine/v1/ask`
An unpaid request returns `HTTP 402 Payment Required` with both a base64-encoded `payment-required` header (`x402Version: 2`) and a JSON body listing 3 payment rails:
1. `scheme: "exact"`, `network: "eip155:84532"` (Base Sepolia x402 — **REJECTED by our platform's network boundary policy**)
2. `scheme: "exact"`, `network: "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1"` (Solana Devnet x402 — **REJECTED by our platform's network boundary policy**)
3. **`scheme: "escrow"`, `network: "eip155:11155111"` (Ethereum Sepolia — ENFORCED SETTLEMENT RAIL)**:
   * **Escrow Contract (Ledger Diamond):** `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b` (verified deployed on Ethereum Sepolia via `eth_getCode`, bytecode length 576)
   * **Chain ID:** `11155111` (`0xaa36a7` verified live via `https://ethereum-sepolia-rpc.publicnode.com`)
   * **Base Price per Ask:** `10000` μUSDC (`$0.01` USDC); optional `max_budget_usdc` up to `260000` μUSDC (`$0.26`) for multi-miner field recovery (only billed for miners whose answers are used; failed asks are **never billed**).
   * **Signing Scheme:** `personal_sign (EIP-191)` over the challenge template returned in `accepts[].extra.message`:
     ```text
     Telegraph Escrow Payment

     Wallet: {from}            # lowercase 0x address
     Pay To: 0x72a70e949362670bf8bcead24efc5b8f950aa08b
     Network: eip155:11155111
     Amount: 10000 uUSDC
     Resource: /v1/ask
     Nonce: {nonce}            # 0x + 32 random bytes hex
     Valid After: {validAfter} # unix seconds (now - 10)
     Valid Before: {validBefore} # unix seconds (now + 60, max 2m window)
     ```
   * **Request Retry Header:** `X-PAYMENT: <base64(JSON.stringify({ x402Version: 2, scheme: "escrow", network: "eip155:11155111", payload: { signature, authorization } }))>`
   * **Receipt Response Header:** `X-PAYMENT-RESPONSE` (base64-encoded JSON receipt) plus response body `fulfillment.payments[]` (per-miner `amount_uusdc`, `provenance`, `status`).
   * **One-Time Funding Flow on Sepolia:** Read `usdcToken()` from the Ledger Diamond -> ERC-20 `approve(diamond, amount)` -> `depositUSDC(amount)` on Diamond.

> **Critical Policy Check:** Because `x402` (`scheme: "exact"`) defaults to **Base Sepolia (`eip155:84532`)**, our Payment Controller MUST strictly enforce `scheme === "escrow"` AND `network === "eip155:11155111"` so Base Sepolia is never silently substituted.

---

## 4. Verified Canonical Intents, Live Schemas & Epoch 76 Rankings

> **CRITICAL DISCOVERY:** The Mission 13 shorthand names (`ONCHAIN_METRIC_VERIFY`, `WASH_TRADING_DETECTION`, `TOKEN_TOTAL_SUPPLY_VERIFY`) are **family prefixes**, NOT callable intent IDs! The live canonical intent IDs on `devnode.telegraphprotocol.com` all carry the **`_GENERAL`** suffix. Calling a family name directly fails.

### Primary Target Intents (All Verified `active` and Ranked at Epoch 76)

| Canonical Intent ID | State | Class | Miners | Top Ranked Miners (Epoch 76) | Request Params (Exact Live Schema) | Response Fields (Exact Live Schema) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`ONCHAIN_METRIC_VERIFY_GENERAL`** | `active` | `judgment` | 46 | `zk-ocma` (0.174), `zk-ocmn` (0.178), `zk-ocmp` (0.156), `zk-ocm-live` (0.178), `a1-preflight` (0.053) | `address` (string, req), `block` (int, req), `chain` (`ethereum`\|`polygon`\|`arbitrum`, def `ethereum`), `metric` (`balance`\|`tx_count`, def `balance`) | `balance_gwei` (number, scored, Gwei), `address`, `block`, `chain`, `tx_count` (int) |
| **`WASH_TRADING_DETECTION_GENERAL`** | `active` | `judgment` | 20 | `wash-dex-search` (0.169), `txlens` (0.216), `chainsight-oracle` (0.181), `wash-dex-boost` (0.151), `praman-compliance-miner` (0.103) | `subject` (string, req — token, pair, pool, or address) | `subject`, `verdict` (`wash_trading`\|`likely_wash_trading`\|`inconclusive`\|`organic`), `wash_volume_pct` (number 0–100, scored), `signals` (list), `summary` (string) |
| **`TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL`** | `active` | `judgment` | 30 | `tsup-llama` (0.157), `tsup-circle` (0.177), `a1-preflight` (0.140), `livecert` (0.138), `praman-compliance-miner` (0.081) | `token` (string, req — symbol or contract address + chain) | `total_supply` (number, scored, unit: `"whole tokens"` with decimals applied) |

### Supplementary Active Crypto-Intelligence Intents (Verified `active` at Epoch 76)

| Canonical Intent ID | State | Class | Miners | Top Ranked Miners (Epoch 76) | Request Params | Response Fields |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`CRYPTO_PRICE_USD`** | `active` | `deterministic` | 61 | `crypto-bybit` (0.948), `cp-phemex` (0.944), `crypto-kucoin` (0.948), `crypto-coinbase` (0.989) | `symbol` (string, req, e.g., `UNI`, `AAVE`) | `price_usd` (number, scored, USD) |
| **`TVL_LOOKUP_GENERAL`** | `active` | `judgment` | 25 | `optivis-tvl` (0.211), `finwire-tvl` (0.112), `txlens` (0.121), `a1-preflight` (0.148), `tvl-llama-chains` (0.157) | `protocol` (string, req) | `protocol_or_chain`, `tvl_usd` (number, scored), `chain_tvl_usd`, `as_of` |
| **`TOKEN_HOLDER_COUNT_GENERAL`** | `active` | `judgment` | 25 | `livecert` (0.130), `a1-preflight` (0.129), `praman-compliance-miner` (0.119), `txlens` (0.158) | `token` (string, req), `chain` (string, req) | `token`, `chain`, `holders_count` (number, scored), `token_symbol` |

### Observed Schema Limitations & Architectural Implications
1. **`ONCHAIN_METRIC_VERIFY_GENERAL` Scope Reality:** The live schema verifies pinned-block **native balance (`balance_gwei`)** or **nonce (`tx_count`)** of an Ethereum/Polygon/Arbitrum address at a specific block number — NOT protocol fee revenue directly. We will use it authentically to verify protocol treasury / fee-collector / timelock addresses at a pinned Mainnet block (cross-checked against `viem` Mainnet RPC), while pairing it with DefiLlama Fees/Revenue, `TVL_LOOKUP_GENERAL`, `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL`, `TOKEN_HOLDER_COUNT_GENERAL`, `CRYPTO_PRICE_USD`, and `WASH_TRADING_DETECTION_GENERAL`.
2. **`TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` Schema Note:** Live response metadata reports `onchain.ready: false` (`reason: "number field 'total_supply' has no decimals"`), though `lifecycle.state` is `active` with 30 compatible miners and ranked Epoch 76 scores. Our Normalisation Engine will parse `total_supply` via `Decimal` and always cross-verify it against authoritative `viem` Ethereum Mainnet `totalSupply()` + `decimals()` reads (flagging discrepancies clearly).
3. **Shared-Operator Corroboration Hazard (Observed Live):** Several top miners operate across multiple intents (`txlens`, `a1-preflight`, `livecert`, `praman-compliance-miner`) or share a single host (`omni-chat.13.237.89.59.sslip.io` hosts both `ocm-eth-balance` and `ocm-eth-balance-1rpc`). Our Evidence Centre will extract `miner_id`, `miner_slug`, and normalized `operator_host` from `/engine/v1/miners` so two responses from the same operator are never counted as independent corroboration.

---

## 5. Live Baseline Supporting Data Sources (Verified)

All supporting sources were queried live for our Golden-Path Reference Protocols (**Uniswap v3** and **Aave v3**) on `2026-11-29`:

| Source | Endpoint / Chain | Verified Live Result (2026-11-29) | Tagging Role |
| :--- | :--- | :--- | :--- |
| **DefiLlama Fees API** | `GET https://api.llama.fi/summary/fees/{slug}?dataType=dailyFees` | **Uniswap:** 24h `$929,335.97`, 7d `$10,325,431.96`, 30d `$57,725,667.71` (2,947 daily points)<br>**Aave:** 24h `$1,104,102`, 7d `$8,116,612`, 30d `$44,643,022` (2,186 daily points) | `REPORTED` (Gross Protocol Fees) |
| **DefiLlama Revenue API** | `GET https://api.llama.fi/summary/fees/{slug}?dataType=dailyRevenue` | **Uniswap:** 24h `$92,898`, 7d `$1,174,824`, 30d `$7,002,814`<br>**Aave:** 24h `$154,162`, 7d `$1,424,920`, 30d `$7,025,978` | `REPORTED` (Protocol Revenue) |
| **CoinGecko Public API** | `GET https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=uniswap,aave` | **UNI:** `$4.68`, circ `607,019,895.88`, total `885,280,418.79`<br>**AAVE:** `$91.79`, mcap `$1,417,332,834` | `REPORTED` (Spot Price & Circulating Supply Ref) |
| **Ethereum Mainnet RPC (`viem`)** | `https://ethereum-rpc.publicnode.com` (`eip155:1`) | **UNI (`0x1f9840a8...`):** `decimals=18`, `totalSupply=1,000,000,000` (exact `1000000000000000000000000000`)<br>**AAVE (`0x7Fc66500...`):** `decimals=18`, `totalSupply=16,000,000` (exact `16000000000000000000000000`)<br>**USDC (`0xA0b86991...`):** `decimals=6`, `totalSupply=45,178,343,431.496577` | `VERIFIED` (Authoritative On-Chain Supply & Decimals) |

> **Real-World Discrepancy Caught Immediately:** CoinGecko reports UNI `total_supply = 885,280,418.79`, whereas live Ethereum Mainnet `eth_call totalSupply()` returns exactly `1,000,000,000` UNI! This demonstrates why our platform never conflates externally reported API supply with authoritative on-chain `viem` verification.

---

## 6. Frontend Design Boiler Template Audit (`https://dreelio.framer.website`)

We performed a live visual and CSS token audit of `https://dreelio.framer.website` to adapt its warm-minimalist **"Atmospheric Light"** SaaS design language for our institutional crypto financial intelligence platform:

* **Page Canvas Gradient:** `linear-gradient(180deg, #fafafa 0%, #f9f8f8 36%, #f4f1ee 45% 51%, #e2ecf6 73%, #a7cbf2 125%)`
* **Hero / Showcase Frame Gradient:** `linear-gradient(180deg, #9cc1e7 0%, #eddfd0 100%)`
* **Surface Hierarchy:**
  * Elevated cards & workspace panels: `#ffffff` / `#f9f8f8` with `1px solid #e4e2e2`, `rounded-[20px]`–`rounded-[24px]`, and warm sepia-tinted shadow `0 4px 50px rgba(97, 74, 68, 0.06)`.
  * Bento / secondary containers: `#f4f1ee` (warm alabaster) and `#f1ebe5` (warm cream), `rounded-[24px]`.
  * Floating frosted-glass capsule navbar (`rounded-full`, translucent backdrop blur) and full-pill (`rounded-full`) primary (`#1a1615`) and secondary (`#edeff0` / `#ffffff`) CTAs.
* **Typography & Numerals:**
  * Primary UI Sans: `Open Runde` / `Inter` (weights 400/500/600, tight `-0.03em` display tracking).
  * Technical / Financial Monospace: `Fragment Mono` (uppercase section kickers, receipt hashes, tx IDs, badges) + mandatory `tabular-nums` on every financial table, KPI card, and supply figure.
* **Semantic Verification Palette (Mapped directly from Dreelio's semantic tokens):**
  * `VERIFIED`: Emerald `#0ea158` (soft tinted pill + status dot)
  * `REPORTED`: Cobalt Blue `#156cc2`
  * `ESTIMATED`: Amber Ochre `#cf8d13`
  * `RISK_SIGNAL`: Terracotta `#c9502e`
  * `UNAVAILABLE`: Muted Neutral `#757170` on `#f1ebe5`

---

## 7. Local Environment Audit & Unresolved Dependencies / Blockers

| Dependency | Local Status | Action Needed & When |
| :--- | :--- | :--- |
| **Node.js / npm / corepack** | Installed (`Node v22.14.0`, `npm 10.9.2`, `corepack.cmd` available; use `.cmd` wrappers due to PowerShell script policy) | Ready now |
| **Live Internet Access (Telegraph, DefiLlama, CoinGecko, RPCs)** | **LIVE & VERIFIED** | Ready now |
| **Telegraph Sepolia Credentials** | **MISSING** (`~/.telegraph/wallet.json` absent; no `TELEGRAPH_PRIVATE_KEY` or `TELEGRAPH_API_KEY` set) | **Required before Phase 3 live paid proof:** Provide either (A) a funded Ethereum Sepolia `TELEGRAPH_PRIVATE_KEY` with USDC deposited in Ledger Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`, OR (B) an Anjoman API key `TELEGRAPH_API_KEY=anjoman_...` with escrow balance |
| **PostgreSQL Database** | **NOT INSTALLED LOCALLY** (`docker` and `psql` not found on machine) | **Required before Phase 3/4 DB persistence:** Either provide a cloud `DATABASE_URL` (e.g., Neon/Supabase free Postgres) OR install Docker Desktop / PostgreSQL locally |
| **LLM Provider Key (Optional)** | Not checked yet (`GEMINI_API_KEY` / `OPENAI_API_KEY`) | Optional — platform will use deterministic planning + synthesis fallback if absent, and never uses an LLM for math or payments |
