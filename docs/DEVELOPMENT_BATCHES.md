# Remaining release work: batches of ten
Baseline main 313e4fee61ad28128ec1da9044ef226aeaa918d2: PRs 1–5 merged; four main workflows passed. These are proposed acceptance items based on the two engineering audit logs and source inspection, not a complete line-by-line audit.

## Batch 1 — durable strategy signal preview foundation
1. Persistent per-deployment due state.
2. Service-only queue access.
3. Atomic claim with row locking and lease token.
4. Expiring lease and retry after restart.
5. Reject late/stale completion and paused/edited deployments.
6. Owner-scoped strategy lookup and revision verification.
7. Paper-only scheduling and live activation guard.
8. Supported spot pair and closed, recent, contiguous candle validation.
9. Authenticated internal worker endpoint and periodic server worker integration; browser polling becomes read-only.
10. Regression tests and honest signal-preview UI, no automatic orders.

## Batch 2 — safe paper execution
11. Exact instrument IDs for deployments.
12. Full strategy graph semantics, validation and supported-node contract.
13. Deterministic strategy version/checksum.
14. Entry/exit signal lifecycle and duplicate candle execution prevention.
15. Position sizing with account currency conversion.
16. Contract multipliers, tick/lot sizing and margin.
17. Strategy-specific loss/exposure limits.
18. Durable paper order request tombstones surviving reset.
19. Atomic execution/strategy pause and account risk checks.
20. Worker execution, crash recovery and concurrent-session integration tests.

## Batch 3 — ledger, provider and broker integrity
21. Restrict unsafe direct ledger writes after inventory.
22. Chart/manual/agent HTTP idempotency.
23. Cross-tab order request coordination.
24. Monotonic provider quote marks and account revision.
25. Cash, short margin, daily mark-to-market risk and capital history reconciliation.
26. Upstox authenticated data and token lifecycle.
27. CoinDCX spot/futures data and demo reconciliation.
28. MT5 durable mutation idempotency and isolated account session.
29. Account-scoped Forex settlement and broker reconciliation.
30. Secure persistent worker infrastructure and real provider staging validation.

## Batch 4 — product polish and release
31. Complete chart drawing/indicator and gesture tests.
32. Authenticated mobile and desktop UI accessibility.
33. Strategy builder/backtest and marketplace end-to-end.
34. Notifications, subscriptions, billing and account flows.
35. Full source and dependency security review.
36. Production-like load, multi-tenant and failure recovery tests.
37. Staging migration and rollback rehearsal.
38. Deployment, worker health, secrets and observability.
39. Integrated demo execution certification; no real orders.
40. Release checklist and evidence-based production readiness.

Batch 1 is a signal-preview foundation, not a complete graph engine or 24/7 deployment. The existing heuristic evaluator does not faithfully execute arbitrary strategy graphs. Only configured CoinDCX spot pairs and supported timeframes are accepted in this first scheduler. The existing browser-only route is replaced by the same leased preview path. No real orders or production migration. Infrastructure and authenticated staging remain unverified.

Batch 1 database CI applies the actual combined deployment schema and scheduler migration; isolated tests cover cross-owner claim/finish, live exclusion, duplicate claim, lease recovery, stale token, repeated candle and pause. No actual parallel database-session load test or deployed worker verification yet.

## Batch 2 progress
- Point 18: implemented durable owner-scoped used order references, including migration backfill and atomic insertion trigger. Reset deletes visible history but preserves minimal used reference. Historical orders removed before this migration cannot be reconstructed. Direct ledger write permissions remain a separate pending item. API recognizes retired references and rejects retry. PostgreSQL tests exercise rollback, reset, and owner scope. CI pending.

- Points 11–13: supported CoinDCX spot deployments now bind exact canonical instrument IDs; worker verifies the stored ID. Strict explicit six-node source/EMA-or-SMA/condition/risk/entry/exit chain replaces heuristic preview for supported graphs; unsupported or legacy ambiguous graphs wait without producing orders. Exact strategy version and JSON snapshot checked in transaction; canonical SHA-256 recorded with successful preview. This is a supported subset, not full graph semantics or all-market identity. Tests added. Points 14–17 and 19–20 remain open for actual automatic fills, reliable currency/contract specifications, per-strategy risk attribution and concurrency. No automatic order execution enabled. CI pending.

- Points 14, 19, 20 (partial): claim upsert revalidates the current lease after a conflicting insertion; database triggers invalidate outstanding preview claims on direct execution-setting edits. Added separate-session concurrent claim/fill tests and a stale edit regression. Actual automatic execution, strategy entry/exit lifecycle, currency and margin accounting, and execution recovery remain pending; these are infrastructure regression tests, not full automatic strategy execution certification.
