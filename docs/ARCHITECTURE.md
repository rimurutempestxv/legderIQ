# System Architecture — Evidence-Backed Crypto Financial Intelligence Platform

> **Phase:** Phase 2 — System Design  
> **Monorepo Root:** `C:\Users\User\.gemini\antigravity\scratch\crypto-intel-platform`  
> **Last Updated:** `2026-11-29`

---

## 1. Architectural Principles & Network Separation

This platform enforces four non-negotiable architectural invariants:

1. **Strict Two-Layer Network Separation:** Payment settlement and protocol financial research never share a chain or RPC responsibility.
   * **Settlement Layer (`SETTLEMENT` / `TESTNET`):** **Ethereum Sepolia (`eip155:11155111`)** exclusively for Telegraph Protocol escrow deposits, EIP-191 signed micro-payment authorizations, and cryptographic receipts against Ledger Diamond `0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`. Base Sepolia (`eip155:84532`) and Solana Devnet x402 rails are explicitly rejected by `EnvConfigSchema` and the Payment Controller.
   * **Research Read Layer (`RESEARCH` / `MAINNET`):** Read-only **Ethereum Mainnet (`eip155:1`)** (plus configurable Arbitrum/Polygon RPCs) via `viem` for authoritative live `totalSupply()`, `decimals()`, proxy implementation inspection, and pinned-block state checks, combined with explicitly tagged public baseline APIs (DefiLlama Fees/Revenue, CoinGecko).
2. **Deterministic Financial Math & Zero Fabrication:** Every monetary amount, fee, ratio, growth rate, and token supply is computed using `decimal.js` in TypeScript and persisted as PostgreSQL `DECIMAL` / `NUMERIC` columns. Native JS `number` is banned from financial math. Missing values stay `null` (`UNAVAILABLE`), never coerced to `0`.
3. **Bounded Autonomy & Double-Spend Prevention:** An LLM (optional, provider-agnostic) may only assist with task planning and narrative report synthesis — it can never perform arithmetic or trigger payments. Every paid Telegraph call passes through a deterministic backend Payment Controller wrapped in a PostgreSQL transaction with a SHA-256 idempotency key.
4. **Full Evidence Provenance & Operator Independence:** Every `FinancialMetric` links to one or more `EvidenceRecord` rows referencing the exact `ResearchJob`, `TelegraphRequest`, unmodified `TelegraphResponse.rawPayloadJson`, `Receipt`, `IntelligenceProvider`, and normalized `operatorHost`. Two responses from the same `operatorHost` never count as independent corroboration.

```mermaid
flowchart LR
    UI["Next.js Web App (Dreelio Atmospheric Light UI)"] -->|REST + SSE| API["Fastify API Server (Zod Validated)"]
    API --> DB["PostgreSQL + Prisma ORM (Decimal / UUID / UTC)"]
    API --> ORCH["Async Research Orchestrator & Job Worker"]

    subgraph Settlement["Settlement Layer - Ethereum Sepolia (eip155:11155111)"]
        PC["Deterministic Payment & Spend Controller"]
        TC["Telegraph Client (EIP-191 Escrow / Anjoman Key)"]
        TNODE["Telegraph DevNode (devnode.telegraphprotocol.com)"]
        DIAMOND["Sepolia Ledger Diamond (0x72a7...a08b)"]
        PC --> TC
        TC --> TNODE
        TNODE -. "Epoch Ledger Settlement" .-> DIAMOND
    end

    subgraph Research["Research Read Layer - Mainnet & Baselines (Read-Only)"]
        VIEM["viem Read-Only Mainnet Client (eip155:1)"]
        LLAMA["DefiLlama Fees & Revenue API"]
        CG["CoinGecko Markets API"]
    end

    ORCH --> PC
    ORCH --> VIEM
    ORCH --> LLAMA
    ORCH --> CG
    ORCH --> NORM["Data Normalisation Engine"]
    NORM --> CALC["Deterministic decimal.js Financial Engine"]
    CALC --> DB
```

---

## 2. Monorepo Structure & Backend Module Boundaries

```text
crypto-intel-platform/
├── docs/
│   ├── TELEGRAPH_DISCOVERY.md   # Phase 1 live API, schema & Dreelio audit
│   ├── ARCHITECTURE.md          # Phase 2 system design (this document)
│   └── PROGRESS.md              # Living phase-gate & integration status log
├── packages/
│   ├── shared/                  # Shared Zod contracts, SSE events, job state machine, metric specs
│   └── db/                      # Prisma schema (16 models), client export, golden-path seed script
├── apps/
│   ├── api/                     # Fastify + TypeScript backend (13 strictly separated modules)
│   │   └── src/
│   │       ├── config/          # EnvConfigSchema (Sepolia & guardrail enforcement)
│   │       ├── routes/          # Thin HTTP & SSE route handlers (zero business logic)
│   │       └── modules/         # 13 isolated domain modules (manifest.ts)
│   └── web/                     # Next.js App Router + Tailwind + TanStack Query + Recharts
│       └── src/
│           └── design/          # Dreelio Atmospheric Light design tokens
├── .env.example
├── package.json                 # npm workspaces root
└── tsconfig.base.json
```

### Backend Module Map (Section 8 Compliance)

| # | Module | Tier | Target Phase | Strict Responsibility |
| :-: | :--- | :-: | :-: | :--- |
| 1 | `protocol-registry` | 1 | Phase 4 | Golden-path protocols (Uniswap v3, Aave v3), EVM checksum validation, custom protocol creation |
| 2 | `orchestrator` | 1 | Phase 4 | In-process PostgreSQL-backed async worker, state machine enforcement, SSE event emitter |
| 3 | `telegraph-client` | 1 | Phase 3 | HTTP 402 escrow negotiation, EIP-191 `personal_sign`, Anjoman key mode, retry/timeout handling |
| 4 | `payment-controller` | 1 | Phase 3 | Transactional budget reservation (`MAX_JOB_BUDGET_USD`, `MAX_DAILY_BUDGET_USD`, call caps), SHA-256 idempotency |
| 5 | `provider-manager` | 1 | Phase 3 | Live `/engine/v1/intents`, `/engine/v1/miners`, `/leaderboard/miners` sync & `operatorHost` extraction |
| 6 | `normalization` | 1 | Phase 4 | Raw Telegraph payload validation against live Zod schemas, unit scaling, discrepancy detection |
| 7 | `onchain-baseline` | 1 | Phase 4 | Read-only Mainnet `viem` (`totalSupply`, `decimals`, proxy check, block pinning), DefiLlama, CoinGecko |
| 8 | `financial-engine` | 1 | Phase 4 | 100% deterministic `decimal.js` income statement, supply reconciliation, and confidence scoring |
| 9 | `wash-activity` | 1 | Phase 4 | Combines `WASH_TRADING_DETECTION_GENERAL` with independent volume/fee/TVL cross-checks (risk indicators only) |
| 10 | `evidence-receipts` | 1 | Phase 3 | Receipt persistence, operator-independence verification, Evidence Centre queries |
| 11 | `audit-logging` | 1 | Phase 3 | Immutable UTC audit trail for job transitions, spend decisions, refusals, and gaps |
| 12 | `reporting` | 2 | Phase 5 | Structured institutional research report synthesis and PDF export |
| 13 | `auth` | 2 | Phase 5 | JWT auth & role checks (bypassed seamlessly when `DEMO_BYPASS_AUTH=true`) |

---

## 3. Async Job State Machine & Graceful Degradation

Research jobs execute asynchronously outside HTTP request lifecycles using a lightweight PostgreSQL-backed worker. State transitions are strictly validated by `assertValidJobTransition` in `@crypto-intel/shared`.

```mermaid
stateDiagram-v2
    [*] --> QUEUED
    QUEUED --> PLANNING : Worker picks job
    QUEUED --> FAILED : Invalid protocol / fatal init error
    PLANNING --> PURCHASING_INTELLIGENCE : Paid Telegraph sub-tasks planned
    PLANNING --> NORMALIZING : Zero paid calls needed or budget exhausted
    PLANNING --> FAILED : Unrecoverable planning failure
    PURCHASING_INTELLIGENCE --> NORMALIZING : All Telegraph tasks settled or degraded
    PURCHASING_INTELLIGENCE --> FAILED : Fatal infrastructure error
    NORMALIZING --> CALCULATING : Evidence normalized & corroborated
    NORMALIZING --> FAILED : Fatal normalization error
    CALCULATING --> COMPLETED : All planned sections verified/populated
    CALCULATING --> COMPLETED_WITH_GAPS : >=1 Telegraph intent unavailable / refused / partial
    CALCULATING --> FAILED : Fatal calculation error
    COMPLETED --> [*]
    COMPLETED_WITH_GAPS --> [*]
    FAILED --> [*]
```

### Graceful Degradation Policy (`COMPLETED_WITH_GAPS`)
* If an individual Telegraph intent (e.g., `WASH_TRADING_DETECTION_GENERAL` or `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL`) times out, has no live miner, hits a job budget cap, or fails response schema validation:
  1. The specific `ResearchTask` transitions to `FAILED` or `PARTIAL` with exact error code, message, and UTC timestamp.
  2. A structured entry `{ section, intentId, reason, timestamp }` is appended to `ResearchJob.gapsJson` and streamed via SSE `job.gap_recorded`.
  3. All other verified metrics (e.g., Mainnet `viem` supply, DefiLlama fee series, other succeeded Telegraph intents) proceed normally through `NORMALIZING` → `CALCULATING`.
  4. The job ends in **`COMPLETED_WITH_GAPS`**, and missing metrics receive explicit `value = null` with `verificationStatus = UNAVAILABLE`.

---

## 4. Transactional Payment & Idempotency Flow (Sepolia Escrow)

Before any outbound paid Telegraph request is sent, the Payment Controller computes:
`idempotencyKey = sha256(jobId + "|" + intentId + "|" + canonicalJson(normalizedInput) + "|" + timeWindow)`

```mermaid
sequenceDiagram
    participant Orch as Research Orchestrator
    participant Pay as Payment Controller
    participant DB as PostgreSQL (Prisma Tx)
    participant TC as Telegraph Client
    participant Node as Telegraph DevNode (Sepolia Escrow)

    Orch->>Pay: requestPaidIntent(jobId, intentId, params, estUusdc)
    Pay->>DB: BEGIN TRANSACTION
    Pay->>DB: Check existing TelegraphRequest by idempotencyKey
    alt Already exists (SUCCEEDED / RESERVED)
        DB-->>Pay: Return cached record (no double-spend)
        Pay-->>Orch: Reused response & receipt
    else New request
        Pay->>DB: Sum job totalReservedUsd + rolling 24h PaymentRecords
        alt Exceeds MAX_JOB_BUDGET_USD / MAX_DAILY_BUDGET_USD / MAX_TELEGRAPH_CALLS_PER_JOB
            Pay->>DB: Insert AuditLog (BUDGET_EXCEEDED) & COMMIT
            Pay-->>Orch: BudgetDeniedError (triggers graceful gap)
        else Within Guardrails
            Pay->>DB: Insert TelegraphRequest(RESERVED) + PaymentRecord(RESERVED) + increment Job counters
            Pay->>DB: COMMIT
            Pay->>TC: executeAsk(intentId, params, maxBudgetUusdc)
            TC->>Node: POST /engine/v1/ask (unpaid probe)
            Node-->>TC: HTTP 402 + accepts[]
            TC->>TC: Verify scheme=="escrow" && network=="eip155:11155111" (Reject Base Sepolia)
            TC->>TC: Sign EIP-191 personal_sign challenge with server TELEGRAPH_PRIVATE_KEY
            TC->>Node: POST /engine/v1/ask + X-PAYMENT header
            Node-->>TC: HTTP 200 + JSON body + X-PAYMENT-RESPONSE header
            TC-->>Pay: Raw payload + decoded receipt + billedUusdc
            Pay->>DB: Tx: Save TelegraphResponse(rawPayloadJson), Receipt, settle PaymentRecord(billedUusdc), release unused hold
            Pay-->>Orch: Verified response + receiptId
        end
    end
```

---

## 5. Relational Database Schema (16 Prisma Models)

All 16 models are implemented and validated in [schema.prisma](file:///C:/Users/User/.gemini/antigravity/scratch/crypto-intel-platform/packages/db/prisma/schema.prisma).

```mermaid
erDiagram
    User ||--o{ ResearchJob : triggers
    User ||--o{ AuditLog : performs
    BlockchainNetwork ||--o{ Protocol : hosts
    BlockchainNetwork ||--o{ Token : issues
    BlockchainNetwork ||--o{ ResearchJob : "settlement / research role"
    BlockchainNetwork ||--o{ PaymentRecord : settles
    Protocol ||--o{ Token : owns
    Protocol ||--o{ ResearchJob : analyzed_by
    Protocol ||--o{ FinancialMetric : reports
    Protocol ||--o{ WashActivityFinding : evaluated_in
    Protocol ||--o{ ResearchReport : documented_in
    ResearchJob ||--o{ ResearchTask : decomposes_into
    ResearchJob ||--o{ TelegraphRequest : initiates
    ResearchJob ||--o{ PaymentRecord : funds
    ResearchJob ||--o{ FinancialMetric : computes
    ResearchJob ||--o{ EvidenceRecord : collects
    ResearchJob ||--o{ WashActivityFinding : produces
    ResearchJob ||--o| ResearchReport : generates
    ResearchJob ||--o{ AuditLog : records
    ResearchTask ||--o{ TelegraphRequest : executes
    TelegraphRequest ||--o| TelegraphResponse : receives
    TelegraphRequest ||--o| PaymentRecord : billed_via
    TelegraphRequest ||--o{ Receipt : proves
    PaymentRecord ||--o{ Receipt : settles_to
    IntelligenceProvider ||--o{ TelegraphResponse : served_by
    IntelligenceProvider ||--o{ Receipt : credited_to
    IntelligenceProvider ||--o{ EvidenceRecord : attributed_to
    FinancialMetric ||--o{ EvidenceRecord : backed_by
    Receipt ||--o{ EvidenceRecord : proves
```

Key design guarantees in `schema.prisma`:
* **Precision:** `FinancialMetric.value` and `EvidenceRecord.observedValue` use `@db.Decimal(38, 12)`; USD budgets/costs use `@db.Decimal(18, 6)`; micro-USDC uses `BigInt`.
* **Raw vs Normalized Separation:** `TelegraphResponse.rawPayloadJson` stores the unmodified JSON body from Telegraph separately from `TelegraphResponse.normalizedPayloadJson`.
* **Operator Independence:** `IntelligenceProvider.operatorHost`, `TelegraphResponse.operatorHost`, and `EvidenceRecord.operatorHost` allow deterministic counting of distinct operators in `EvidenceRecord.independentCorroborationCount`.

---

## 6. Fastify REST API & Live SSE Telemetry Contracts

All schemas are shared between `apps/api` and `apps/web` in [packages/shared](file:///C:/Users/User/.gemini/antigravity/scratch/crypto-intel-platform/packages/shared/src/index.ts).

### REST Endpoints (`/api/v1`)
| Method & Path | Tier | Purpose |
| :--- | :-: | :--- |
| `GET /api/v1/health` | 1 | Network separation status (Sepolia vs Mainnet), credentials readiness, live 24h spend vs caps |
| `GET /api/v1/protocols` | 1 | Search pre-seeded golden-path protocols (Uniswap v3, Aave v3) & onboarded protocols |
| `GET /api/v1/protocols/:slug` | 1 | Protocol metadata, tokens, contracts, and recent research jobs |
| `POST /api/v1/research-jobs` | 1 | Validate protocol/EVM address, create `QUEUED` job, enqueue async worker, return `202 Accepted` |
| `GET /api/v1/research-jobs` | 1 | List recent jobs with status, spend, and gap counts |
| `GET /api/v1/research-jobs/:jobId` | 1 | Full job summary, tasks, spend counters, and polling fallback state |
| `GET /api/v1/research-jobs/:jobId/events` | 1 | **SSE stream** pushing typed `JobSseEvent` frames + 15s heartbeats |
| `GET /api/v1/research-jobs/:jobId/income-statement` | 1 | Token Income Statement metrics (Decimal strings, tooltips, time series, evidence IDs) |
| `GET /api/v1/research-jobs/:jobId/evidence` | 1 | Full Evidence Centre ledger with corroboration counts & operator hosts |
| `GET /api/v1/evidence/:evidenceId` | 1 | Deep inspection drawer payload (raw Telegraph JSON, receipt hash, ledger epoch, limitations) |
| `GET /api/v1/research-jobs/:jobId/wash-activity` | 1 | Wash-activity risk signals, Telegraph verdict, supporting cross-checks |
| `GET /api/v1/research-jobs/:jobId/token-supply` | 1 | Authoritative Mainnet `viem` supply vs Telegraph vs CoinGecko reconciliation |
| `GET /api/v1/telegraph/catalog` | 1 | Live canonical intents, Epoch rankings, and operator list |
| `GET /api/v1/telegraph/activity` | 1 | Real historical Telegraph requests, costs, statuses, and receipts (never fabricated) |
| `GET /api/v1/research-jobs/:jobId/report` | 2 | Structured institutional report JSON |
| `GET /api/v1/research-jobs/:jobId/report/pdf` | 2 | Downloadable PDF institutional research report |
| `GET /api/v1/auth/me`, `POST /api/v1/auth/login`, `GET /api/v1/settings` | 2 | Auth & spend guardrail settings (auto-authenticated as Reviewer when `DEMO_BYPASS_AUTH=true`) |

### SSE Event Types (`JobSseEventSchema`)
1. `job.state_changed` — Transition updates (`QUEUED` → `PLANNING` → `PURCHASING_INTELLIGENCE` → `NORMALIZING` → `CALCULATING` → terminal) + progress percent.
2. `task.updated` — Individual sub-task lifecycle (`RUNNING`, `SUCCEEDED`, `PARTIAL`, `FAILED`).
3. `spend.checked` — Deterministic budget guardrail check (`APPROVED`, `DENIED_*`, `DRY_RUN`) with live job & 24h totals.
4. `telegraph.purchase` — Live Sepolia escrow purchase status, miner slug, operator host, billed USD, and receipt reference.
5. `evidence.attached` — Metric-level evidence attachment with verification badge (`VERIFIED`, `REPORTED`, `ESTIMATED`, `RISK_SIGNAL`, `UNAVAILABLE`).
6. `job.gap_recorded` — Real-time alert when a section degrades gracefully to `UNAVAILABLE`.
7. `stream.heartbeat` — Keep-alive frame for proxy/browser stability; client automatically falls back to TanStack Query polling if `EventSource` disconnects.

---

## 7. Frontend Blueprint — Dreelio "Atmospheric Light" Institutional Terminal

Our frontend adapts the extracted `https://dreelio.framer.website` design system (tokenized in [tokens.ts](file:///C:/Users/User/.gemini/antigravity/scratch/crypto-intel-platform/apps/web/src/design/tokens.ts)) into a crisp, high-trust institutional research application:

* **Visual Foundation:**
  * Atmospheric page canvas (`#fafafa → #f4f1ee → #e2ecf6 → #a7cbf2`), warm-sand-to-sky hero & live showcase frames (`#9cc1e7 → #eddfd0`), crisp `#ffffff` elevated workspace cards (`rounded-[20px]`–`rounded-[24px]`, `1px solid #e4e2e2`, warm sepia shadow `0 4px 50px rgba(97, 74, 68, 0.06)`), floating frosted-glass capsule navigation pill, and `#1a1615` charcoal ink.
  * Typography: `Open Runde` / `Inter` display & UI text paired with `Fragment Mono` uppercase kickers, receipt hashes, and mandatory `tabular-nums` across every KPI tile and financial statement table.
  * Status Badges: `VERIFIED` (`#0ea158` emerald), `REPORTED` (`#156cc2` cobalt), `ESTIMATED` (`#cf8d13` amber ochre), `RISK_SIGNAL` (`#c9502e` terracotta), `UNAVAILABLE` (`#757170` muted neutral).
  * Persistent **Network Separation Indicator Pill** in the top capsule bar clearly labeling: `Settlement: Ethereum Sepolia (Testnet)` | `Research Data: Ethereum Mainnet (Read-Only)`.
* **Tier 1 Vertical Slice (Built & Verified End-to-End First):**
  1. Dreelio-framed Protocol Research Launcher (Golden-Path quick cards for **Uniswap v3** and **Aave v3** + validated custom contract address / network input + spend cap preview).
  2. Live SSE Autonomous Agent Execution Feed (streaming sub-tasks, spend guardrail checks, real Sepolia Telegraph calls, and gap notifications).
  3. Unified Protocol Research Workspace with segmented pill tabs:
     * **Token Income Statement** (4-up KPI cards, daily/weekly/monthly Recharts revenue & fee comparison chart, full accounting ledger with methodology tooltips)
     * **Evidence Centre Drawer** (click any financial metric to inspect exact source, Telegraph intent, miner slug, operator host, raw JSON, receipt hash, and corroboration status)
     * **Wash Activity Analysis** (risk-signal badges, Telegraph verdict, wash share %, independent cross-checks, explicit non-accusatory framing)
     * **Token Supply Analysis** (live Mainnet `viem` `totalSupply()`/`decimals()` reconciled against Telegraph & CoinGecko with discrepancy callouts)
     * **Telegraph Activity & Receipts Log** (real Sepolia escrow requests, costs, statuses, and verifiable receipts)
* **Tier 2 Expansion (After Tier 1 Passes E2E):**
  * Overview Dashboard, Protocol Discovery directory, Standalone Research Reports view + PDF Export, Application Settings, Authentication UI (with `DEMO_BYPASS_AUTH=true` Reviewer Mode), and Playwright E2E test suite.
