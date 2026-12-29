# Zerion X1 Android 2.4.0 • Release review

The 32 engineering practices in the supplied reel are mapped below in speaking order. "Implemented" refers to the specified paths only. An emulator test or unit test does not establish live broker execution.

## Release verification • 29 December 2026

- Signed Android build 7, package `com.zerionx1.terminal`. SHA-256 of `Zerion-X1-7.apk` is `45e9c9ceaede43792c1d372c969720ff590720afba3160e501642742dea848c8`.
- Installed the release on an Android emulator and checked the sign-in illustration, password control, two independent consent choices, policy links and both sign-in options. Used a separate test build to check chart P&L, × confirmation and cancellation. No live transaction was sent.
- 315 automated tests passed locally. Twelve new cases cover broker state, chart requests, trading chat scope and idea read receipts. The route scan inspected 141 routes. TypeScript passed. Lint reported 87 warnings and zero errors.
- The positions-only request avoids loading funds and history for Upstox and CoinDCX. An expired Upstox session has its own reconnect action. App credentials can survive network interruptions but revoked sessions still require login.
- Realtime events contain a refresh topic and record metadata. The client fetches account data separately with its own session. User-specific receipts keep shared ideas marked as read even before personal notification delivery.
- These checks do not establish guaranteed tick latency, push delivery, model accuracy, broker authorization or fills. Verify those paths on a signed-in device with the intended broker and environment before using Real mode.

## 00–16 s • Speed

| # | Practice | Status and evidence |
|---|---|---|
| 1 | Redis cache | Optional. `public-catalog.ts` deduplicates concurrent searches with a bounded local cache. Set UPSTASH_REDIS_REST_URL and a private UPSTASH_REDIS_REST_TOKEN for 60-second shared caching. No Redis service was provisioned. Only public symbol metadata is cached here. |
| 2 | Debounce search | Implemented in native instrument search with a 360 ms quiet period. Tick delivery is independent. |
| 3 | Lazy images | Implemented for web chart preview, billing, payment review and footer. Native attachment decoding happens after selection. |
| 4 | WebP photos | Web chart previews request WebP and Next image formats include WebP. Original private evidence is unchanged. The vision API accepts JPEG. |
| 5 | Pagination | Implemented for chat lists (20) and messages (40), scoped to the signed-in owner and thread. |
| 6 | Remove N+1 reads | Shared candle fetches by instrument per run. The idea dispatcher batches notices, settings and devices for up to 48 rows at once. Individual provider sends and conditional trade writes remain separate. |
| 7 | Brotli | Verified on the production homepage with HTTP 200 and Content-Encoding br. APK archives are already compressed. |

## 16–30 s • Interface

| # | Practice | Status and evidence |
|---|---|---|
| 8 | Skeleton loaders | Implemented on native history and list loads through the shared loading view. |
| 9 | Optimistic updates | Mark-read updates immediately and restores on error. Order fills and broker status require acknowledgement. |
| 10 | Reserve layout space | Native header, placeholders and fixed chart controls reserve space. No site-wide CLS measurement. |
| 11 | Responsive layouts | Normal and expanded chart controls share the renderer. Portrait emulator checked. More device sizes and large type still need device testing. |
| 12 | Empty states | Empty AI thread offers three prompts. Ideas shows scan information when available. Missing quotes never become simulated market prices. |
| 13 | Transitions | Native content animation and branded sign-in artwork in MainActivity and WelcomeArt. |

## 30–45 s • Security

| # | Practice | Status and evidence |
|---|---|---|
| 14 | Argon2id | Exception. Supabase Auth manages password hashing with bcrypt. No second password store or client-side hash was introduced. |
| 15 | Protect keys | AI key and service role remain server-side. Native access and refresh tokens use AES-GCM with Android Keystore. The APK contains no privileged service key. |
| 16 | Role-based access | Existing permission gates remain on Paper and Real approval. Chat menu uses invoker privileges, row policies and caller identity. Queue and notice RPCs are service-only. |
| 17 | SQL injection defenses | Typed static SQL, validated conversation UUIDs, integer offsets and bound JSON input for notice batches. No dynamic SQL in the release migrations. |
| 18 | Rate limits | AI enforces eight requests per minute and 30 per day per user across instances via zerion_ai_quota. A local guard also limits bursts. |
| 19 | Secure cookies | Production auth sync uses Secure, HttpOnly and SameSite Lax. Native session restoration keeps broker errors independent of app sign-in. |

## 45–59 s • Scaling

| # | Practice | Status and evidence |
|---|---|---|
| 20 | Horizontal scaling | Vercel functions use shared Supabase state for chats, limits, queue and scanner status. No capacity/load test. |
| 21 | Background jobs | Database trigger enqueues active ideas. Post-response worker leases 12 rows at a time with SKIP LOCKED, 90-second leases and up to five claims. Inspect exhausted items in zerion_idea_queue. Inbox deduplicates ideas. External push delivery is best effort. |
| 22 | Stateless servers | Sessions, chats and approvals survive instance replacement. Local circuit state resets per instance. Database quotas and shared timing samples persist. |
| 23 | Load balancing | Existing Vercel managed routing. No dedicated balancer or regional failover drill. |
| 24 | Circuit breakers | Applied to the Cloudflare chat request and optional Redis cache. Redis failures fall back to provider reads. |
| 25 | Idempotency | Approval identity binds owner, mode and idea. Notification inserts ignore existing unique keys. Native retries only safe reads. Unknown submission status requires reconciliation. |

## 59–76 s • Reliability

| # | Practice | Status and evidence |
|---|---|---|
| 26 | Automated backups | Runner prepared in `infra/ops/backup.sh`. Disabled until protected database access, encryption recipient, durable storage and a scheduler are configured. No backup or restore claimed. |
| 27 | Structured logs | Selected API paths record route, HTTP status, duration, trace identifier when available and rolling statistics through the redacting logger. |
| 28 | OpenTelemetry | Active Next spans annotated by `route-metrics.ts` on search, chat, studies, opportunities and both manual and scheduled scans. An external collector and end-to-end trace export remain unverified. |
| 29 | Timeouts | Native request deadlines and bounded retry for transient reads. Model and optional cache calls use abort deadlines. |
| 30 | Integration tests | Route/auth tests with mocked dependencies, scanner policy and search tests, plus emulator smoke checks. Broker funds, device push delivery and authenticated inference were excluded. |
| 31 | Automatic rollback | Opt-in `infra/ops/release-guard.sh` checks project, candidate, three failed live checks, prior deployment health and candidate identity again. Disabled pending a protected serialized runner and rollback drill. Applies to web deployments only. |
| 32 | p95 latency | Implemented and unit tested per route on each warm instance over the last 200 observations. Server-Timing reports individual response time. Post-response timing writes feed zerion_internal.route_summary across production instances. Stored samples exclude 401 and 403 responses. Telemetry failures leave the API response intact. |

## Operational handoff

- Use a restricted runner for hourly backups. Provide PGSERVICE, PGPASSFILE, PGSSLROOTCERT, BACKUP_DIR on encrypted durable storage and a public BACKUP_AGE_RECIPIENT. Run `bash infra/ops/backup.sh`. Use the retention policy in infra/backup. Test decrypt and restore in isolated staging before relying on the backup. Storage objects and infrastructure configuration require separate backups.
- Run the release guard only in the linked project with pre-verified CANDIDATE_ID and PREVIOUS_ID, VERCEL_TOKEN, VERCEL_PROJECT_ID and VERCEL_ORG_ID. Verify in staging before setting ENABLE_ROLLBACK=yes. It requires curl, jq and the Vercel CLI. No database or APK downgrade is automated.
- Android notifications require permission. The foreground app uses Supabase Realtime refresh signals with a polling fallback. Android schedules background checks separately. Background checks may be delayed or miss short-lived opportunities. They are not a substitute for verified device push.
- NIFTY 50, BANKNIFTY, XAUUSD, BTC/USDT, ETH/USDT and SOL/USDT are requested by the scanner. Returned quotes depend on providers and trading hours. Only eligible setups with at least three reward units per risk unit enter Ideas. The stricter switch requires a calibrated estimate of 90% or more and at least 40 samples. Neither is a forecast guarantee. Historical records were not rewritten.
- The chart × opens a position-specific confirmation. The emulator fixture verified ₹23.20 P&L and cancellation on a test paper position. The separately signed release APK was installed and launched. Never substitute an index for a tradable contract or a Paper fill for a Real fill. Broker permissions, price freshness, limits and support for protective orders still apply.
- Chat uses the existing Cloudflare deployment for text and image analysis. Attachments are inputs for the current question. The saved conversation contains the question, attachment indicator and answer. PDF support covers the first page. No live screen broadcast is enabled.

## Production scanner verification

- Cloudflare was invoking the scheduler every minute but rejected the request's redirect policy before it reached the API. The deployed Worker now enables fetch_redirect_error. Keep the compatibility flag, schedule and secret binding when deploying with `infra/cloudflare/wrangler.scan.toml`.
- Restored the missing developing setups table from the existing scanner lifecycle migration. The first recovered scan requested six instruments, received five quotes and published two ideas. A BANKNIFTY snapshot after the close exposed a second issue. The setup and its pending outcome were expired without changing any positions or orders. The other setup had insufficient history to estimate win probability.
- Core Indian index ideas use a conservative weekday window of 09:15 up to 15:30 IST. During that window the scanner and approval route also require a recent NORMAL_OPEN response from the [Upstox exchange status endpoint](https://upstox.com/developer/api-documentation/get-market-status/). This intentionally skips special sessions outside the window. The database caps expiry at the cutoff. A rejected status, timeout or missing provider entitlement suppresses index ideas. Test market-open access with a valid analytics credential.
- The scheduled run and database write were observed in production. Device notification delivery, user sign-in, private chat inference and broker fills require separate end-to-end verification. The backup and rollback runners passed stubbed control-flow tests only.
