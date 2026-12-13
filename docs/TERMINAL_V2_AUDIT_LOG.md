# Terminal V2 audit log

Scope: draft PR #3; production main unchanged. Repository inventory includes 2,156 entries at baseline, including archived backups and documentation. This is an incremental source audit, not a statement that every line has been inspected.

## Reviewed and changed in this continuation
- Market stream normalizers, quote timestamps, protective exits and trailing route: reject missing/stale provider event timestamps and mismatched instrument quotes; use observed market price on simulated exits, not guaranteed stop prices.
- Paper order routes, manual and opportunity executors, account store and existing settlement RPC: write filled order, position and cash/equity together in a database transaction; reject outdated account snapshots and duplicate persisted client order IDs; use existing service-only exit settlement with account-first locks and fresh threshold revalidation.
- Strategy evaluation endpoint and client scheduler: use actual account risk context, avoid request loop, avoid reporting automatic execution when only a signal is evaluated, and remove deployment without deleting the strategy definition.
- Database regression CI: execute relevant migrations against isolated Postgres and verify ledger behavior.

## Remaining release gates
- Latest CI and PostgreSQL workflow must pass; staging migration and authenticated UI review required.
- End-to-end provider/demo tests (Upstox, CoinDCX, MT5) are not verified. A persistent, secure MT5 worker and market-data entitlements must be validated. Forex cron settlement is intentionally skipped until account-scoped data is available.
- HTTP-level idempotency across repeated user submissions, atomic reset/marking/risk-limit concurrency, daily P&L rollover, currency/contract multipliers and complete broker reconciliation are unfinished. Do not claim full risk coverage.
- Browser-based strategy evaluation is not a 24/7 execution worker; live entry remains disabled. Professional chart and whole-app UI parity, complete audit of remaining modules and real-money certification are pending.

- MT5 gateway and worker: corrected the historical request minimum, rejected wrong-account sessions and undersized risk volume, prevented mutation replay on worker timeout and scoped in-process order references/trailing state by account. Python tests exercise retry behavior without a real MT5 terminal. Durable gateway idempotency and actual bridge connectivity still need staging validation.

## December 13 continuation — paper reset and positions
- Reviewed account reset, paper store, order API and paper workspace. Added service-only atomic reset/capital change with account lock and expected revision; isolated database tests cover stale and wrong-owner requests and open-position capital changes. Pending CI verification for this commit.
- Paper positions now subscribe by persisted instrument ID instead of search/symbol fallback, ignore delayed/stale/mismatched ticks, reduce polling frequency, and report unconfirmed requests. Non-market order options removed from the main paper workspace until supported. Atomic mark updates, daily rollover, HTTP retry idempotency, and actual provider tests remain open.

- Atomic reset regression passed on commit ccaa0b6c (GitHub Actions run 49053512335). Next commit adds atomic position marking/equity RPC, requiring recent event timestamps, exact instrument IDs and matching persisted position revisions. Pending verification. Daily P&L rollover and cross-request idempotency remain open.

## Legacy cleanup
The verified 19-commit rebuild was merged as d7ecb4fd. Separate cleanup removes retired standalone styles, historical patch installers and duplicated backups. See LEGACY_CLEANUP.md. Production database migrations and live broker validation remain unverified.
