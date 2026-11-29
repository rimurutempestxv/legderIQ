/**
 * Backend Module Boundaries (Section 8)
 *
 * Strict separation of concerns — NO business logic inside Fastify route handlers.
 *
 * Tier 1 Modules (Implemented across Phases 3 & 4):
 *  1. protocol-registry    -> Protocol/token lookup, EVM checksum validation, custom protocol onboarding
 *  2. orchestrator         -> Async job state machine worker, sub-task planner, SSE event broadcaster
 *  3. telegraph-client     -> Live Telegraph Node & Anjoman API client, 402 escrow EIP-191 signer
 *  4. payment-controller   -> Deterministic budget enforcement, SHA-256 idempotency, DB tx reservations
 *  5. provider-manager     -> Live intent catalog, Epoch leaderboard sync, operator-host normalization
 *  6. normalization        -> Raw-to-canonical Zod validation, unit scaling, contradiction detection
 *  7. onchain-baseline     -> Read-only Mainnet viem RPC reads, DefiLlama Fees/Revenue, CoinGecko
 *  8. financial-engine     -> 100% deterministic decimal.js token income statement & confidence scoring
 *  9. wash-activity        -> Telegraph wash-trading synthesis + independent baseline cross-checks
 * 10. evidence-receipts    -> Receipt storage, independent-operator corroboration, Evidence Centre queries
 * 11. audit-logging        -> Immutable UTC audit trail for transitions, spend checks, and overrides
 *
 * Tier 2 Modules (Implemented in Phase 5 Tier 2):
 * 12. reporting            -> Structured institutional research report generator & PDF export
 * 13. auth                 -> JWT auth & user management (bypassed when DEMO_BYPASS_AUTH=true)
 */

export interface ModuleManifestEntry {
  id: number;
  name: string;
  tier: 1 | 2;
  targetPhase: 3 | 4 | 5;
  responsibility: string;
}

export const BACKEND_MODULE_MANIFEST: readonly ModuleManifestEntry[] = [
  { id: 1, name: "protocol-registry", tier: 1, targetPhase: 4, responsibility: "Protocol/token catalog & EVM address validation" },
  { id: 2, name: "orchestrator", tier: 1, targetPhase: 4, responsibility: "Async state machine worker & SSE event hub" },
  { id: 3, name: "telegraph-client", tier: 1, targetPhase: 3, responsibility: "Live Sepolia escrow & Anjoman API client" },
  { id: 4, name: "payment-controller", tier: 1, targetPhase: 3, responsibility: "Transactional spend limits & idempotency" },
  { id: 5, name: "provider-manager", tier: 1, targetPhase: 3, responsibility: "Intent schemas, epoch rankings & operator tracking" },
  { id: 6, name: "normalization", tier: 1, targetPhase: 4, responsibility: "Raw response validation & unit normalization" },
  { id: 7, name: "onchain-baseline", tier: 1, targetPhase: 4, responsibility: "Read-only Mainnet viem + DefiLlama + CoinGecko" },
  { id: 8, name: "financial-engine", tier: 1, targetPhase: 4, responsibility: "Deterministic decimal.js income statement engine" },
  { id: 9, name: "wash-activity", tier: 1, targetPhase: 4, responsibility: "Wash-activity risk indicators & corroboration" },
  { id: 10, name: "evidence-receipts", tier: 1, targetPhase: 3, responsibility: "Receipt provenance & operator-independent evidence" },
  { id: 11, name: "audit-logging", tier: 1, targetPhase: 3, responsibility: "UTC audit logs for jobs & payment decisions" },
  { id: 12, name: "reporting", tier: 2, targetPhase: 5, responsibility: "Institutional research report synthesis & PDF export" },
  { id: 13, name: "auth", tier: 2, targetPhase: 5, responsibility: "User auth & reviewer bypass (DEMO_BYPASS_AUTH)" },
] as const;
