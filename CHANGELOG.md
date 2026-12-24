# Changelog

All notable changes to PagePulse are documented in this file.

## Unreleased

### Added

- **Confirm item and price** (#35) — pick the item name and price when creating a monitor, or later on its page. Price alerts then compare only those; anything uncertain shows "Needs a look" and sends no price alert. Adds five nullable columns to `monitors`.

### Fixed

- **Fewer wrong price alerts on a confirmed item** (#39) — a new number now needs a look instead of alerting when, at the same time, a different option of the item is picked, the product code shown beside it changes, or a line near it says that the price or product is for something else. Unclear signs still alert, and so does a different product under identical wording. Items confirmed earlier get this after their next check with an unchanged price.
- **No silence while an item needs a look** — you are now told again each time the number beside it moves.
- **Pages that stalled the server** (#39) — reading a page and comparing two versions now run in a separate worker thread, limited to 120 seconds and 2048 MB of memory each (`PAGEPULSE_CLEAN_TIMEOUT_MS`, `PAGEPULSE_CLEAN_MEMORY_MB`), so the server keeps answering during them. Very long lines, long saved sections and long headings are also handled much faster. Finding the watched section, reading values from it and saving changes still run on the main thread, and can pause the server for a few seconds on very large pages.
  - A page that passes a limit while being read is refused with a message. **Some large pages that could be read before are now refused**: for example, a 3 MB page of many small nested `div` blocks needs about 1.9 GB. Raise the limits to monitor such a page.
  - If two versions cannot be compared within the limits (roughly 20,000 changed lines or more), the monitor is marked uncertain and you are told that changes may have been missed. The first time, the last compared version is kept. The second time in a row, the new version replaces it, the changes in between are not compared, and later checks alert as usual. A confirmed item is still checked. The message also counts the lines found in only one of the two versions, with a few short examples.
  - The changes found by a check are now saved all at once.

## 1.1.1

### Security

- **DNS pinning** — webpage fetches now connect only to addresses validated by the SSRF guard (custom DNS lookup), closing the DNS-rebinding TOCTOU window between resolve and connect. Regression test stubs system DNS to a private IP and asserts the pin is used.
- **IPv4-mapped IPv6** — `::ffff:7f00:1`-style addresses are decoded and blocked as private when appropriate.
- **Security headers** — `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cross-Origin-Resource-Policy`, and a restrictive `Content-Security-Policy` on all responses.
- **`Accept-Encoding: identity`** — raw HTTP client requests uncompressed bodies (no silent gzip).
- **Dependency hardening** — cleared `npm audit` (was 18: 5 critical / 4 high / 8 moderate / 1 low) via direct upgrades (`express`, `nodemailer`, `node-cron`, `@mozilla/readability`, `react-router-dom`, `vitest`, `vite`, `concurrently`) and caret `overrides` (`proxy-addr`, `qs`, `undici`, `nanoid`, `source-map-js`, `shell-quote`, `tinypool`). Removed `.npmrc legacy-peer-deps`; Vitest 4 peers satisfied by `vite@^6.4.4` on client and server. See `docs/audit/findings-2026-10-18.md` for GHSA-per-package table.
- **Expensive-route rate limits** — preview/check/eval/demo POSTs capped at 40/min; `/api/health` is not rate-limited.
- **CI audit gates** — blocking `npm audit --omit=dev --audit-level=high` plus a non-blocking full `npm audit` in GitHub Actions.

### Fixed

- **Stuck `checking` monitors** — monitors left in `checking` after a crash/restart (or a hung check) are recovered on startup and by the scheduler so they are not skipped forever.
- **Timezone-safe recovery** — age is compared in SQLite (`datetime('now', …)`), not via `Date.parse` on zone-less UTC strings.
- **Live-check protection** — recovery skips monitors with an in-flight `runCheck` in this process.
- **Hard total fetch deadline** — per-hop timeout covers connect + headers + body (not socket idle only); slow-drip responses time out.
- **`alertsCreated` count** — now counts unique notifications only (duplicate value changes no longer inflate the counter).
- **Resume clears `lastError`** — stale failure text no longer lingers after resume.
- **Concurrent check → 409** — instead of a soft 200 when a check is already running.
- **Client 429 / 409 handling** — clear messages via `formatApiError`; Check now busy-guards double-clicks; 409 from an in-flight check shows as status, not a broken error state.
- **Evaluation `scenarioIds` bounds** — max 50 ids × 80 chars.
- **Mobile nav Escape-to-close** and **break-words** on quiet-report evidence for narrow viewports.
- **node-cron v4 lifecycle** — `createTask` + `start` / `stop` / `shutdown` (v3 `{ scheduled: false }` removed upstream).
- **Nodemailer 10 types** — dropped `@types/nodemailer`; package ships its own `.d.ts`.

### Added

- **Quiet report** — when a check finds page changes but creates no alert, the API and monitor detail UI show evidence-backed “Why no alert?” items (cosmetic vs off-intent), matching PagePulse’s evidence-first contract.
- Regression tests for SSRF pinning, mapped IPv6, security headers, TZ-safe stuck-check recovery, live-check skip, hard fetch deadline, quiet reports, expensive rate limits, resume/`lastError`, concurrent-check 409, node-cron v4 tick/stop, and nodemailer `jsonTransport`/`streamTransport` via the notify path.

## 1.1.0

### Added

- **Guided Demo** — recruiter-friendly walkthrough on the fictional Transfer GPA lab page. Creates a real monitor, saves a 3.20 baseline, applies equivalent rewording (no alert), applies an unrelated deadline/footer change (ignored), then applies a 3.20 → 3.40 GPA change and produces an evidence-backed alert using the live monitoring pipeline.
- **Monitor health presentation** — clearer statuses including Healthy, Due soon, Checking, Meaningful change detected, No relevant change, Blocked, Failed, Uncertain, and Manual only, with icon + text (not color alone).
- **Fetch duration + last-check summary** persisted on each monitor for dashboard and detail views.
- **Richer version comparison** — confirmed fact changes, unchanged facts, and ignored unrelated changes alongside side-by-side evidence, timestamps, and intent/meaning confidence.
- Improved empty states for no monitors / no demo, with safer next actions.
- `GET /api/health` now reports `version: 1.1.0`.
- Deterministic tests covering the guided demo, health derivation, evidence summaries, duplicate-alert prevention, and blocked-page messaging.

### Improved

- Theme preference handling survives unavailable `localStorage`.
- Navigation includes Guided Demo; landing and dashboard link into the walkthrough.
- Accessibility/responsive polish: larger touch targets on primary actions, clearer focus, stacked mobile evidence cards.

### Notes

- No paid APIs, authentication, or external LLM were added.
- Scheduled monitoring still requires a persistent Node process.
