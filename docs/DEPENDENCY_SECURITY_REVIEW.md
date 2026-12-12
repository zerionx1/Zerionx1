# Dependency security verification

The December 12, 2026 npm audit initially reported 24 findings (4 critical, 9 high, 11 moderate). Reviewed framework, test-runner and transitive dependency upgrades eliminated all critical and high findings. The remaining legacy URI parser advisory was resolved by removing the Socket.IO 2.4.0 dependency chain and using the existing maintained ws dependency with a small, bounded Engine.IO v3 / Socket.IO v2 transport limited to the documented CoinDCX JSON market/account event subset.

The temporary transport migration workflow passed a clean npm install, npm audit --audit-level=moderate (0 reported vulnerabilities), repository quality checks (0 lint errors, 66 warnings), 76 test files / 105 tests including 3 loopback protocol tests, and the production build on the UI branch. The same dependency lock and transport are included in both review branches. The previous patched URI-parser alias was rejected after a compatibility test failed; it is not part of the release candidate.

CoinDCX's official API documentation specifies Socket.IO client 2.4.0: https://docs.coindcx.com/. The new adapter reproduces the legacy WebSocket wire protocol but is not certified by CoinDCX. Real public-feed, authenticated private-feed, reconnection, and account/order reconciliation tests are required before enabling production trading. Never put broker credentials in CI logs or Git. No real-money orders were placed.

Existing CI/security checks are not weakened. Keep pull requests in draft until branch checks, browser preview and broker demo verification are complete. A clean npm audit is not proof of complete application security.
