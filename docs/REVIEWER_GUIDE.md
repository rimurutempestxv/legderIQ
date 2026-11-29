# Reviewer & Reproducible Demonstration Guide

This guide walks reviewers step-by-step through running **VeriLedger** locally or via Docker Compose with **zero login friction** (`DEMO_BYPASS_AUTH=true`), verifying both Golden-Path protocols (**Uniswap v3** and **Aave v3**), inspecting real Telegraph Sepolia escrow integration, and checking every Acceptance Criterion from Section 15.

---

## Option 1 — Quickest Local Run (Node.js 20+, No Docker Required)

```bash
# 1. Clone and install dependencies
git clone https://github.com/rimurutempestxv/veriledger-crypto-intel.git
cd veriledger-crypto-intel
npm install

# 2. Create .env from template (DEMO_BYPASS_AUTH=true is pre-enabled)
cp .env.example .env

# 3. Generate Prisma Client & verify all automated unit + E2E tests
npm run db:generate
npm run typecheck
npm run test

# 4. Start API (Terminal 1) and Next.js Web UI (Terminal 2)
npm run dev:api
npm run dev:web
```

Open **`http://localhost:3000`** in your browser.

---

## Option 2 — Full-Stack Docker Compose (PostgreSQL 16 + Migrations + Seed + API + Web)

```bash
cp .env.example .env
# Optional: add TELEGRAPH_PRIVATE_KEY or TELEGRAPH_API_KEY in .env for live paid Sepolia calls
docker compose up --build
```

Docker Compose automatically starts PostgreSQL 16, pushes the 16-model Prisma schema, seeds Golden-Path protocols (`uniswap-v3`, `aave-v3`) and separated networks (`ethereum-sepolia` settlement vs. `ethereum-mainnet` research), and exposes:
* **Web UI:** `http://localhost:3000`
* **Fastify REST & SSE API:** `http://localhost:4000`

---

## Enabling Genuine Paid Telegraph Sepolia Requests (Live Testnet Proof)

By default, if no Telegraph credentials are configured in `.env`, the platform executes **live unpaid `HTTP 402` probes** against `devnode.telegraphprotocol.com`, verifies the Ethereum Sepolia (`eip155:11155111`) Ledger Diamond challenge, and gracefully degrades missing Telegraph sections into `COMPLETED_WITH_GAPS` with `UNAVAILABLE` badges (never fabricating receipts).

To execute **genuine paid machine-to-machine Telegraph purchases** on Ethereum Sepolia:

1. **Option A — Direct Sepolia Escrow Wallet (Recommended):**
   * Run `npx -y @telegraphprotocol/telegraph-protocol-mcp setup` and `fund` to deposit test USDC into the Ethereum Sepolia Ledger Diamond (`0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b`), **OR** set an existing funded throwaway Sepolia private key in `.env`:
     ```env
     TELEGRAPH_AUTH_MODE=sepolia_escrow
     TELEGRAPH_PRIVATE_KEY=0x<your-funded-sepolia-key>
     TELEGRAPH_DRY_RUN=false
     ```
2. **Option B — Anjoman API Key Mode:**
   * Create an API key at `https://anjoman.ai/dashboard/api-keys` with an Anjoman escrow balance and set in `.env`:
     ```env
     TELEGRAPH_AUTH_MODE=anjoman_key
     TELEGRAPH_API_KEY=anjoman_<your-key>
     TELEGRAPH_DRY_RUN=false
     ```
3. **Run the standalone Live Testnet Proof CLI:**
   ```bash
   npm run -w @crypto-intel/api verify:telegraph-live
   ```
   Observe the exact request payload, live HTTP 200 response, billed USD, miner slug, and cryptographic receipt hash.

---

## 5-Minute Reviewer Walkthrough Checklist

1. **Confirm Network Separation:** Look at the top floating capsule navbar pill (`Sepolia Escrow | Mainnet RO`) and open **Settings** to verify `TELEGRAPH_SETTLEMENT_CHAIN_ID=11155111`, `DEMO_BYPASS_AUTH=true`, and active spend guardrails (`MAX_JOB_BUDGET_USD`, `MAX_DAILY_BUDGET_USD`, `MAX_TELEGRAPH_CALLS_PER_JOB`).
2. **Launch Golden-Path #1 (Uniswap v3):** Click **Run Uniswap v3 Research** on the Overview hero.
   * Watch the live **SSE State Machine** progress from `QUEUED → PLANNING → PURCHASING_INTELLIGENCE → NORMALIZING → CALCULATING → COMPLETED / COMPLETED_WITH_GAPS`.
   * Inspect **Token Income Statement**: verify 4-up KPI cards (`tabular-nums`), Daily/Weekly/Monthly Recharts chart, and full accounting table with Formula disclosures.
   * Click **Inspect** on *Token Total Supply* to open the **Evidence Centre Inspector Drawer** (`VERIFIED`, `Mainnet RPC:viem`, pinned block proof, raw JSON).
   * Open **Token Supply** tab to see the live caught discrepancy (`[CONTRADICTION]` between CoinGecko `~885.28M` and authoritative Mainnet `1,000,000,000 UNI`).
3. **Launch Golden-Path #2 (Aave v3):** Return to Overview and click **Run Aave v3 Research**.
   * Open **Token Supply** tab to verify authoritative `16,000,000 AAVE` (`decimals=18`) and live **Proxy Contract Detection** (`Proxy (ZEPPELIN_UNSTRUCTURED)` with implementation address).
4. **Inspect Telegraph Receipts & Export Institutional PDF:**
   * Open **Telegraph Receipts** tab to review real requests, SHA-256 idempotency keys, quoted vs. billed USD, and cryptographic receipts.
   * Open **Report & PDF** tab and click **Export Report PDF** to download the generated multi-page institutional PDF report.
5. **Cloud Deployment Blueprint:**
   * **Frontend (`apps/web`):** Connect this GitHub repo directly to **Vercel** (root `vercel.json` is pre-configured) and set `NEXT_PUBLIC_API_URL` to your deployed backend URL.
   * **Backend (`apps/api`) + PostgreSQL:** Deploy `apps/api/Dockerfile` on **Render**, **Railway**, or **Fly.io** paired with a managed PostgreSQL instance (`Neon` / `Supabase` / `Render Postgres`) and set the server-side `.env` variables documented in `.env.example`.
