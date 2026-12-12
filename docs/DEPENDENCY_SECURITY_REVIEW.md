# Dependency security verification

The December 12, 2026 npm audit initially reported 24 findings (4 critical, 9 high, 11 moderate). The updated lockfile reports zero critical, zero high, and three moderate findings. The remaining advisories form one legacy dependency chain: socket.io-client 2.4.0 -> engine.io-client -> parseuri. CoinDCX explicitly documents Socket.IO client 2.4.0 compatibility. Do not use npm audit fix --force without a transport migration and broker certification.

The patched parse-uri alias was evaluated in isolation, but its protocol field returned "https:" rather than the legacy "https" contract. This would break secure transport detection in Engine.IO v3; the trial was rejected before any dependency changes were committed. The fixed CoinDCX endpoint is not user-configurable, but this is not a guarantee of safety or a substitute for remediation. The residual advisory is not suppressed. Plan a compatible supported transport migration or upstream patch, then verify public streaming, demo account updates, and reconnect behavior before live rollout.

The repository's existing Security and Phase 7 workflows remain unchanged. Keep both PRs as drafts until all checks and a browser/broker demo verification are complete. No real-money orders were submitted. Never place broker credentials in Git or CI logs.
