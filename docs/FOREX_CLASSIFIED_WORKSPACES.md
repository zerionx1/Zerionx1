# Forex-first classified workspaces

Baseline: main a12104af37cfebce42f63bd0ebf347e4f679a2a1. PR #5 and #13 were already merged; new isolated branch created from main.

- Market search now has Indian, Forex and Crypto scopes. Indian results use provider-backed instruments, including indices and derivatives. Forex catalog search is authenticated and gated by BIQUOTE_DISPLAY_ENABLED, and indicative instruments route only to the dedicated research workspace. CoinDCX futures are no longer discarded.
- Dashboard entry points and Forex workspace navigation/cards use the existing shared design system. Existing chart drawing tools have descriptive labels.
- Positions default to paper and render separate account groups, including the existing USD Forex sandbox. No cross-currency aggregate P&L; unknown broker P&L is not zero. MT5 demo/unknown environments are excluded from live positions. Failed source refreshes are explicitly marked.
- Regression tests cover market filtering, research routing, missing P&L and MT5 environment classification.
- Not complete: internal Forex ledger replacing the external Biquote simulator; full live MT5 eligibility, terminal reachability, demo certification, provider display rights, authenticated end-to-end testing, and remaining dashboard/chart UX work. No live execution activation, real orders or deployment performed. Existing execution safety gates remain in place. CI must pass before merge.

- Added chart right-click and keyboard drawing menu, one-click horizontal/vertical lines and two-point trend/Fibonacci. Forex market cards route to the dedicated workspace; sample quotes are suppressed in market explorer. Search repeat and overlapping mode fetch behavior corrected.

- CI identified strict tuple inference in dashboard navigation; corrected with const tuple inference. Browser fixture now covers quick drawing (tap, keyboard, Fibonacci and undo) and descriptive cursor label.

- Dashboard has separate paper/live mode routes. Live cards use selected-broker responses only; switching aborts previous requests, rejects mismatched broker data, excludes MT5 demo balances, and displays absent values as unavailable. Unit tests cover broker isolation and currency display.

- Implemented isolated internal Forex paper ledger math with standard FX currency pairs, side-correct bid/ask fills, USD conversion, fully collateralised 1x orders, virtual balance, replay protection and unknown marks. Database schema candidate and local CI SQL checks are included. Not yet activated or migrated; leverage, autonomous stops and production provider verification remain separate gates.

- Integrated internal engine into authenticated server actions, service-only ledger storage with revision compare-and-swap, dedicated Forex paper workspace and separated positions source. New external simulator orders/account creation removed from the UI; existing external accounts retain manual close. Feature requires explicit display, internal paper and storage verification flags. The schema is a staging candidate, not a production migration; no production data modified. Current internal pilot is 1x market orders/manual close, whole base units, no autonomous stops or broker costs. Reload after uncertain responses still requires review; persistent browser intent IDs and full integration remain release gates.

- INR-first change: new internal Forex ledger v2 stores integer paise, not USD cents; quotes are converted to INR using verified bid/ask currency rates, USD equivalent is display-only and unavailable if rate is stale or missing. Existing external USD sandbox is NOT redenominated. Existing general paper account retains original ledger currency; dashboard displays INR primary plus USD equivalent where verified. No migration or production data changes. New schema candidate is intentionally incompatible with any v1 USD ledger, requiring explicit migration if one exists.

- General paper overview, P&L, position/history and balance editor now show INR primary and USD equivalent when fresh. Missing data is not treated as a zero account summary. Existing non-INR ledger edits are blocked instead of silently redenominating balances. Display conversion uses a two-second network budget; no fixed or synthetic FX rates. Main schema already defaults paper accounts to INR. Crypto quote-currency accounting requires a separate full ledger audit; no existing trade records rewritten.
