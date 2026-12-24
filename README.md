# PagePulse

PagePulse is an evidence-first monitoring platform that tracks meaningful changes on public webpages. Users describe what information matters, and PagePulse filters out harmless webpage noise while showing the exact evidence behind relevant alerts.

**Current release: v1.1.1** — Guided Demo plus DNS-pinned SSRF fetching, stuck-check recovery, security headers, and evidence-backed “Why no alert?” quiet reports when noise is filtered.

## Overview

You provide a public URL and a natural-language instruction such as *“Alert me if the minimum transfer GPA changes.”* PagePulse saves a clean baseline of the relevant page section, re-checks it on a schedule or on demand, distinguishes factual changes from cosmetic noise, and alerts **only** when a change matches your monitoring intent. Every alert shows old and new values with verbatim page evidence.

This is a polished single-user portfolio application. It runs fully locally with no paid APIs, external database, or Redis.

## Problem

Important information lives on public pages that change silently: admission requirements, scholarship deadlines, event locations, return policies, product prices, and stock. Generic page-diff tools treat every edit as equal — a reworded sentence, a new footer year, or a shuffled navigation bar all look like “changes.” PagePulse’s contract is stricter: **an alert must mean the underlying information changed, and it must show the proof.**

## How It Works

1. Enter a public URL and describe what matters in plain English.
2. PagePulse fetches the page server-side, cleans the content, and shows readable sections.
3. You confirm (or override) the ranked section that should be monitored.
4. A baseline snapshot is saved with extracted facts (GPA, dates, prices, availability, and more).
5. Later checks re-find the section, detect structured differences, judge whether the change is meaningful, filter by intent, and create evidence-backed alerts when appropriate.

## Key Features

- **Guided Demo (v1.1)** — start from the landing page or dashboard; creates a sample GPA monitor and runs the live pipeline on a fictional lab page
- Natural-language monitoring instructions with an editable structured interpretation
- User-confirmed webpage sections — nothing is chosen silently
- Server-side webpage fetching with SSRF protections
- Webpage content cleaning (scripts, nav, ads, cookie banners, boilerplate)
- Section matching across renames, moves, and nearby context changes
- Structured fact extraction: dates, prices, percentages, GPA, availability, quantities, contacts
- Meaningful versus cosmetic change detection (values override superficial wording similarity)
- Intent filtering by field, variant, trigger direction, and keywords
- Monitor health statuses: Healthy, Due soon, Checking, Meaningful change detected, No relevant change, Blocked, Failed, Uncertain, Manual only
- Confidence scores and honest uncertainty states
- Old-versus-new evidence with highlighted values, confirmed/unchanged/ignored fact summaries
- **Quiet reports** — when content shifted but no alert fired, the monitor shows why (cosmetic vs off-intent) with verbatim evidence
- Version history and any-two-snapshot comparison
- In-app alerts with useful / irrelevant feedback (per-monitor threshold adjustment only)
- Scheduled and manual checks with per-domain rate limiting and retries
- Controlled Evaluation Lab with deterministic scenarios and detection metrics
- Dark and light themes, responsive layout, accessible dialogs and controls

## Guided Demo (v1.1)

From **Start Guided Demo** on the landing page or dashboard:

1. Creates a monitor on `/lab-pages/transfer-gpa-workflow` watching **Minimum GPA**.
2. Saves a baseline with extracted GPA **3.20**.
3. Applies an equivalent rewording — no meaningful alert.
4. Applies an unrelated deadline/footer change — ignored by the GPA intent.
5. Applies GPA **3.20 → 3.40**, runs the real check pipeline, and opens an evidence-backed alert.

Controls: Start Guided Demo, Continue, Reset Demo, Open Alert, View Version History, Return to Dashboard.

## Monitor health statuses

Monitor cards and detail views surface:

| Status | Meaning |
| --- | --- |
| Healthy | Last check succeeded; nothing pending |
| Due soon | Next scheduled check within 15 minutes |
| Checking | A check is in progress |
| Meaningful change detected | Intent-matched alert was created |
| No relevant change | Content shifted but did not match intent / was not meaningful |
| Blocked | Private/unsupported destination |
| Failed | Fetch or check failure (with consecutive failure count) |
| Uncertain | Section could not be matched confidently |
| Manual only | Frequency is manual; run Check now |

Also shown: last successful check, next check, fetch duration, monitored section, latest extracted value, and confidence.

## Monitor Creation Workflow

1. **URL & intent** — public page URL, monitor name, and instruction.
2. **Fetch & inspect** — title, final URL, fetch status, cleaned section preview.
3. **Section selection** — top candidate sections ranked with confidence; manual override allowed.
4. **Baseline confirmation** — selected content, detected category, extracted values, editable intent fields.
5. **Save** — choose frequency (15 min / hourly / 6 hours / daily / manual only) and store the baseline snapshot.

## Confirm item and price

When a page shows prices, PagePulse offers the item names and prices it found. Pick the right pair, or skip. An existing monitor has **Confirm item and price** on its page.

For a confirmed monitor, price alerts compare only that item. PagePulse ties the price to the name by the block around them: a table row and column heading, a definition list entry, or the parts of the page from the name to the price. It alerts only when that block reads the same as when you confirmed it, apart from the price numbers. Otherwise (new wording such as a sale label or stock count, another price, another currency, a different picked size, a number that could be read two ways) the monitor shows **Needs a look** and sends no price alert. Confirm again to continue. Expect this often on busy shop pages: it is preferred to a wrong alert. Other page changes are reported as before.

Outside that block, PagePulse looks for a few clear signs, appearing together with a new number, that the number is for something else, and then also shows **Needs a look**: a different size, colour, tax, billing or condition option of this item is picked, the product code shown beside it changed, or a line near it now says that it is refurbished, excludes tax, or is priced per day, week and so on. While an item needs a look, you are told again each time the number beside it moves.

Limits: some real price drops also show **Needs a look**, with the new number, for example when another product's size picker beside the item changes at the same time. When a sign is unclear, PagePulse alerts, because a missed price drop is worse than an extra alert. So a "replaced by" notice (superseded models often get real price cuts) or other wording outside the block ("balance due on delivery", "here is the newer one instead") beside a lower number will still be alerted. So will a different product shown with identical wording under the old name, because that page is the same as one where your item got cheaper.

## Meaningful Change Detection

PagePulse does not rely on a giant raw text diff. It pairs sentences, extracts typed facts, and categorizes changes such as value increase/decrease, date moved earlier/later, became available/unavailable, requirement tightened/relaxed, location changed, and general text change.

A local `SemanticComparisonProvider` decides meaning:

- Structured value changes override high sentence similarity.
- Negation flips are treated as meaningful.
- Equivalent rewording with the same extracted values is not meaningful.
- Promotional / boilerplate additions are ignored.

This is honest structured and semantic analysis — not a hosted language model. An interface exists so an LLM provider can be plugged in later.

## Intent Filtering

Instructions are parsed into subject, field, optional variant (for example `XL`), trigger, and keywords. Changes are scored against that structure so an XL-availability intent does not fire for Medium, and a GPA intent does not fire for an application-fee change. Marking an alert *irrelevant* raises only that monitor’s relevance threshold.

## Evidence-Backed Alerts

Alerts are created only when the section match is confident, the change is meaningful, and intent matches. Each alert includes:

- plain-language title and summary
- category, old/new values, old/new evidence
- section heading and detection time
- section-match, meaning, and intent-match confidence
- explanation of why it matched

## Version History

Each successful check can produce a snapshot with retrieval time, section text, extracted facts, content hash, and fetch status. Any two versions can be compared with annotated changes and evidence.

## Evaluation Lab

PagePulse serves controlled fictional test pages (college admissions, product availability/pricing, scholarship/event/policy, plus a Transfer GPA workflow fixture). Each page supports named meaningful and harmless mutations. A one-click evaluation suite runs deterministic scenarios through the real pipeline and reports:

- meaningful-change recall
- false-alert rate
- section-tracking accuracy
- intent-match accuracy
- evidence accuracy / faithfulness proxy
- confusion-matrix style outcomes

These metrics come from a small controlled scenario set — a rigorous smoke test, not a large-scale benchmark.

## Screenshots

| Dashboard | Guided Demo | Alert with evidence | Evaluation Lab |
| --- | --- | --- | --- |
| ![PagePulse dashboard showing monitors and summary metrics](docs/screenshots/dashboard.png) | ![Guided Demo after GPA 3.20 to 3.40 alert](docs/screenshots/guided-demo.png) | ![Alert with old and new GPA evidence side by side](docs/screenshots/alert.png) | ![Evaluation Lab results with recall and false-alert metrics](docs/screenshots/eval-lab.png) |

## Architecture

```
PagePulse/
├── client/                 # React + Vite + Tailwind frontend
│   └── src/
│       ├── pages/          # Landing, Dashboard, GuidedDemo, Create, Detail, Compare, Alerts, Lab, Settings
│       ├── components/     # Shared UI (HealthBadge, EvidenceCompare, EmptyState)
│       └── lib/            # API client, types, formatting, monitorHealth
├── server/                 # Express + TypeScript backend
│   ├── src/
│   │   ├── lib/            # fetcher, cleaner, extract, intent, meaning, checkRunner, guidedDemo, monitorHealth, evidenceSummary, monitorView
│   │   ├── lab/            # Controlled pages, scenarios, eval runner
│   │   ├── routes/         # REST API including /api/demo/*
│   │   ├── scripts/        # db:init, db:seed
│   │   └── scheduler.ts    # node-cron due-monitor loop
│   └── test/               # Vitest unit + integration + v1.1 guided-demo tests
├── docs/screenshots/       # README screenshots
├── CHANGELOG.md
├── data/                   # Local SQLite (git-ignored)
├── Dockerfile              # Optional container image
├── .env.example
└── package.json            # npm workspaces root
```

Check pipeline:

```
fetcher → cleaner → sectionMatch → diffEngine → meaning → intent → notify
```

The Guided Demo drives that same pipeline against `/lab-pages/transfer-gpa-workflow`.

In production, Express serves the built client from `client/dist`.

## Technology Stack

| Layer | Stack |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, React Router, Lucide, Recharts |
| Backend | Node.js, Express, TypeScript, better-sqlite3, Zod, Cheerio, Mozilla Readability + JSDOM, node-cron, Nodemailer (optional) |
| Testing | Vitest, Supertest |
| Packaging | npm workspaces |

## Secure Webpage Fetching

- Accepts only `http:` / `https:` URLs; rejects credentials embedded in URLs
- Blocks localhost, private, link-local, and internal destinations after DNS resolution (including IPv4-mapped IPv6 forms)
- **Pins each connection to the validated addresses** so DNS cannot rebind between resolve and connect
- Re-validates every redirect hop (limited redirect count)
- Timeouts, response size caps, and content-type filtering
- Clear user agent; no cookies; page scripts are not executed
- Defensive HTTP security headers (CSP, frame denial, nosniff, referrer policy)
- Lab pages on the app’s own origin are the only sanctioned loopback exception

## Local Development

Requires **Node.js 22.22.2 or newer** (on Node 24, 24.15 or newer). No Docker, external database, Redis, or API key is required.

```bash
npm ci               # clean install from the lockfile (no legacy-peer-deps)
npm run db:init      # create a clean SQLite database under ./data
npm run db:seed      # reset Evaluation Lab pages to baseline (optional)
npm run dev          # API on :3000, Vite client on :5173
```

> There is no `.npmrc legacy-peer-deps`. Prefer `npm ci`. Regenerating the lockfile from scratch on npm 10 can hit an arborist `edgesOut` bug; use npm ≥ 11 for lockfile regeneration (see `docs/audit/findings-2026-10-18.md`). `npm audit` is clean after the v1.1.1 dependency hardening.

Useful scripts:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Full-stack development (server + client) |
| `npm run dev:server` | Backend only (`tsx watch`) |
| `npm run dev:client` | Frontend only (Vite) |
| `npm run typecheck` | TypeScript checks for both packages |
| `npm run test:eval` | Deterministic evaluation suite only |
| `npm test` | Unit + integration + guided-demo tests |
| `npm run db:init` / `npm run db:seed` | Database initialize / lab baseline reset |
| `npm run build` / `npm start` | Production build and start |

Open http://localhost:5173 in development, or http://localhost:3000 after a production build.

On the dashboard, **Load sample monitors** creates demo monitors against the built-in lab pages (all fictional content).

## Environment Variables

Every variable is optional for core use. PagePulse does not read a `.env` file: set variables in your shell, for example `PORT=4000 npm start`. [`.env.example`](.env.example) lists them.

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | Server listen port | `3000` |
| `DATA_DIR` | SQLite directory | `data/` in the repo |
| `PAGEPULSE_DB` | Override DB path (tests use `:memory:`) | unset |
| `PAGEPULSE_DISABLE_SCHEDULER` | Disable cron when set to `1` | unset |
| `PAGEPULSE_CLEAN_TIMEOUT_MS` | Longest that reading a page, or comparing two versions, may take | `120000` |
| `PAGEPULSE_CLEAN_MEMORY_MB` | Most memory that reading or comparing may use | `2048` |
| `SMTP_*` / `NOTIFY_EMAIL_TO` | Optional email delivery | disabled |

If SMTP is not configured, in-app alerts still work and Settings states that email is disabled.

## Database Setup

SQLite is created automatically by `npm run db:init`. Schema lives in `server/src/db.ts`. Seed/reset scripts restore lab page baselines; they do not ship real user data. Local `*.db` files are git-ignored.

## Testing

```bash
npm test            # all server unit + integration tests
npm run test:eval   # evaluation suite scenarios
```

Tests use an in-memory database and locally served lab pages — **no public internet**. Coverage includes URL/SSRF guards, cleaning, extraction, section matching, meaning comparison, intent filtering, monitor lifecycle, and the full evaluation suite.

## Production Build

```bash
npm run build
npm start
```

The production server serves the API and the built frontend from one process.

## Deployment Considerations

Use a persistent Node host (for example Render, Railway, Fly.io, or a VPS):

1. `npm ci && npm run build`
2. Run `node server/dist/index.js` under a process manager
3. Persist `DATA_DIR` so SQLite survives restarts
4. Optionally configure SMTP

**Scheduled monitoring requires the Node process to stay running.** GitHub Pages cannot host this full-stack application. Serverless request/response platforms are a poor fit for the scheduler. An optional `Dockerfile` is included for container hosts.

## Known Limitations

- Very large or unusual pages are refused when reading them passes the time or memory limit (see [Environment Variables](#environment-variables)). Pages with tens of thousands of changed lines cannot be compared; the monitor says so, adds how many lines are only in the new or only in the old version with up to two short examples of each, and if it happens twice in a row it moves on to the new version without comparing.
- Reading and comparing share one queue, so a slow page delays other checks and previews.
- On very large pages, finding the watched section and saving changes can still pause the server for a few seconds.
- Best for public, mostly server-rendered HTML pages
- Does not bypass logins, CAPTCHAs, paywalls, or anti-bot systems
- JavaScript-heavy SPAs often yield few readable sections (reported honestly)
- Meaning analysis is local and rule-based; subtle prose-only shifts without extractable values can be ambiguous
- Single-user: no accounts, teams, payments, SMS, or browser extension

## Future Improvements

- Hosted LLM comparison behind the existing provider interface
- Optional headless-browser fetching for JS-rendered pages
- Snapshot retention policies
- Webhook / RSS notification channels
- Larger third-party evaluation corpora

## Author

**Manpreet Singh**  
Computer Science Student at De Anza College

Designed and developed as a portfolio project exploring full-stack development, secure webpage extraction, semantic change analysis, background scheduling, evidence-grounded explanations, and measurable software evaluation.

## Release notes

See [CHANGELOG.md](CHANGELOG.md) for v1.1.0 details.

## License

[MIT](LICENSE) © 2026 Manpreet Singh
