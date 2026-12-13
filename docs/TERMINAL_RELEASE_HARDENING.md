# Release hardening after PR #3
Base: verified merged PR #3, commit d7ecb4fd199612fb21925e1d6d7d5be88b99b645. Cleanup PR #4 is separate; do not overwrite or merge it here.

## First incremental phase
Paper order HTTP retries: optional UUID request key on the main paper-order route; deterministic request identity and payload fingerprint, authenticated lookup of recorded order before risk checks, replay of previously filled order, conflict for changed payload and retry lookup after uncertain persistence. Existing unique owner/client-order-ID constraint and transactional fill remain authoritative. Main paper order UI uses the same key for retry and risk-confirmation and prevents double clicks; successful submission clears the key. Notification failure cannot change the order result. Added request-identity unit tests.

Limits: this does not yet cover chart/manual/agent/legacy order paths, cross-tab or reload persistence, reset deleting order history, rejected responses across all codes, or live broker reconciliation. A missing key remains supported for legacy callers. CI and authenticated staging integration still required.

## Next phases
1. Finish HTTP retry protection on remaining paths and integration tests including duplicate concurrent requests.
2. Define trading-day boundary and daily realized P&L rollover; database-backed risk and kill-switch serialization.
3. Durable paper-only strategy worker, scheduling, leases, idempotent signals, safe restart, execution tests.
4. Broker isolation and reconciled order state; MT5 demo infrastructure and real provider data verification.
5. Whole-app UI accessibility, chart interaction and source audit; final integrated staging evidence.

Do not deploy or enable unverified real-money execution. Apply migrations and test only in an explicitly authorized staging environment. Keep credentials outside code. No claim of full completion without evidence.

## Reload-safe paper order references
Persist an unresolved request reference by paper account in browser storage before sending. Retain it on uncertain responses; block different payloads and reset epochs until reviewed. Same payload can retry using the same ID after reload. A confirmed response clears only its own reference. Users can explicitly clear the reference after reviewing history, with a duplicate-risk warning. Storage failure blocks submission. Four regression tests added. Does not provide atomic cross-tab coordination or durable server tombstones after account reset; chart and agent paths still pending. CI pending.

## UTC daily realized P&L
Previous reload-safe phase passed all 10 workflows (CI 49060588160). New migration adds a persisted UTC trading day and account-update trigger that attributes realized P&L/fees to the current day, preserves total P&L and cash, and resets daily realized P&L on a capital reset. Service-only owner-scoped refresh handles accounts without fills; entry RPC rejects an old trading-day snapshot. Isolated PostgreSQL tests simulate midnight and verify owner isolation, unchanged cash/positions, exit across midnight and repeated refresh. Migration-day legacy daily totals are retained because old partial-close/commission history cannot be reliably reconstructed. This is realized P&L, not intraday mark-to-market loss; database-backed full risk policy, currency/multipliers, idempotency after account reset and staging verification remain pending. CI for new migration pending.

## Transaction-level paper entry policy
Daily P&L isolated PostgreSQL and core CI passed on e785df96 (49061348245 and 49061348236); browser run was still pending when this phase began. New migration serializes current paper risk/kill-switch policy mutations with fills using an owner-scoped advisory transaction lock. Fill RPC checks current daily limits, trade count, resulting open positions and exposure, actual fill-price stop geometry, position risk plus fees and target reward-to-risk before changing cash or positions. Missing policy uses existing defaults. Exit RPC remains available under kill switch. Isolated tests cover risk-budget rejection, rollback, trade limits, kill switch and emergency exits; separate true concurrent-session tests still needed. API validation no longer silently treats invalid numeric settings as disabled. This protects the current paper fill RPC, not all direct table writes or other legacy paths. Currency/contract sizing, durable retry tombstones, full runtime and staging still pending. New CI pending.
