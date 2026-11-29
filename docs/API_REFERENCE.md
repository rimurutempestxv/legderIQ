# API Reference — VeriLedger Fastify REST & SSE Backend

Base URL (local): `http://localhost:4000`  
All endpoints validate inputs via **Zod** schemas exported from `@crypto-intel/shared`. Financial values are serialized as exact **canonical decimal strings** (never binary floats).

---

## 1. System Health, Network Boundaries & Reviewer Mode

### `GET /api/v1/health`
Returns settlement vs. research network separation status, credential readiness, live 24h rolling spend vs. caps, and Reviewer Mode (`DEMO_BYPASS_AUTH`) status.

```bash
curl http://localhost:4000/api/v1/health
```

### `GET /api/v1/auth/me`
Returns authenticated reviewer identity immediately when `DEMO_BYPASS_AUTH=true`.

### `GET /api/v1/settings`
Returns active backend-enforced spend caps (`MAX_JOB_BUDGET_USD`, `MAX_DAILY_BUDGET_USD`, `MAX_TELEGRAPH_CALLS_PER_JOB`), `TELEGRAPH_DRY_RUN`, settlement chain ID (`11155111`), and Ledger Diamond contract address.

---

## 2. Protocol Discovery Registry

### `GET /api/v1/protocols?q=<search>&networkSlug=<slug>&goldenPathOnly=<bool>`
Lists pre-seeded Golden-Path Reference Protocols (**Uniswap v3 / UNI**, **Aave v3 / AAVE**) plus custom user-onboarded protocols.

### `GET /api/v1/protocols/:slug`
Returns protocol definition, primary token metadata, treasury/fee-collector contracts, and recent research jobs.

---

## 3. Async Research Jobs & Live SSE Telemetry

### `POST /api/v1/research-jobs` (`202 Accepted`)
Starts an asynchronous research job outside the HTTP request lifecycle.

**Golden-Path Example:**
```bash
curl -X POST http://localhost:4000/api/v1/research-jobs \
  -H "Content-Type: application/json" \
  -d '{"protocolSlug":"uniswap-v3","windowDays":30}'
```

**Custom Contract Example (strict EIP-55 EVM address validation):**
```bash
curl -X POST http://localhost:4000/api/v1/research-jobs \
  -H "Content-Type: application/json" \
  -d '{
    "windowDays": 30,
    "customProtocol": {
      "name": "Lido DAO",
      "tokenSymbol": "LDO",
      "networkSlug": "ethereum-mainnet",
      "tokenContractAddress": "0x5A98FcBEA516Cf06857215779Fd812CA3beF1B32",
      "defillamaSlug": "lido"
    }
  }'
```

### `GET /api/v1/research-jobs` & `GET /api/v1/research-jobs/:jobId`
Lists recent jobs or retrieves full job state (`status`, `progressPercent`, `pinnedMainnetBlock`, `tasks[]`, `gaps[]`, `totalSpentUsd`, `budgetCapUsd`). Serves as automatic polling fallback if SSE disconnects.

### `GET /api/v1/research-jobs/:jobId/events` (`text/event-stream`)
Live Server-Sent Events (SSE) stream emitting typed events (`job.state_changed`, `task.updated`, `spend.checked`, `telegraph.purchase`, `evidence.attached`, `job.gap_recorded`, `stream.heartbeat`). Replays buffered events for late-joining clients and closes cleanly on terminal status (`COMPLETED`, `COMPLETED_WITH_GAPS`, `FAILED`).

---

## 4. Financial Analysis, Evidence Centre & PDF Export

| Endpoint | Purpose |
| :--- | :--- |
| `GET /api/v1/research-jobs/:jobId/income-statement` | Deterministic `decimal.js` Token Income Statement metrics (with formulas, accounting disclosures, `evidenceIds`, and UTC `daily`/`weekly`/`monthly` time series) |
| `GET /api/v1/research-jobs/:jobId/evidence` | Full Evidence Centre ledger with `operatorHost`, `independentCorroborationCount`, `receiptRef`, and `gaps[]` |
| `GET /api/v1/evidence/:evidenceId` | Deep Evidence Inspector drawer payload including raw unmodified JSON snapshot |
| `GET /api/v1/research-jobs/:jobId/wash-activity` | Wash-activity risk indicator assessment, Telegraph verdict, supporting baseline cross-checks, and non-accusatory disclaimer |
| `GET /api/v1/research-jobs/:jobId/token-supply` | Live Mainnet `viem` `totalSupply()` + `decimals()` + proxy detection reconciled against Telegraph & CoinGecko with explicit `CONTRADICTION` callouts |
| `GET /api/v1/research-jobs/:jobId/report` | Structured institutional research report JSON |
| `GET /api/v1/research-jobs/:jobId/report/pdf` | Downloadable multi-page PDF (`Content-Type: application/pdf`) |

---

## 5. Telegraph Protocol Catalog, Receipts & Audit Logs

| Endpoint | Purpose |
| :--- | :--- |
| `GET /api/v1/telegraph/catalog` | Live Epoch status and active canonical crypto intents from `devnode.telegraphprotocol.com` |
| `GET /api/v1/telegraph/activity` | Real platform-wide Telegraph requests, Sepolia escrow costs, statuses, idempotency keys, and cryptographic receipts (zero fabricated rows) |
| `GET /api/v1/audit-logs` | Immutable UTC audit log of state transitions, budget denials, idempotent replays, and same-operator corroboration collapses |
