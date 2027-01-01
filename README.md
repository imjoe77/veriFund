# VeriFund

**Smart event financial management and budget intelligence.** VeriFund gives student clubs and event teams a controlled place to plan a budget, record contributions, verify expenditure, flag suspicious claims, reimburse organizers and report to stakeholders — with every rupee traceable.

Built with Next.js 15 (App Router), TypeScript, PostgreSQL, Prisma, Tailwind CSS, Recharts, Tesseract.js and Sharp.

---

## Why VeriFund

Event finance usually lives across spreadsheets, chat messages and a folder of receipts. That makes duplicate claims, missing bills, budget overruns and unclear reimbursements hard to catch. VeriFund combines:

- **A real budget model** — total budget, category allocations, planned spend and approved reallocations.
- **An expense integrity engine** — deterministic checks for duplicates, missing receipts, repeated invoices, unusual amounts, future dates and budget pressure.
- **Explainable forecasting** — a transparent blend of run-rate, commitments and historical category behaviour, with every input shown in the UI.
- **An append-only ledger** — approved money movements are immutable; corrections are appended as new entries and enforced by PostgreSQL triggers.
- **Role-aware reporting** — administrators, organizers and viewers see different levels of financial detail.

---

## Feature highlights

### Budgeting and income

- Event lifecycle: `DRAFT`, `ACTIVE`, `COMPLETED`, `ARCHIVED`.
- Category allocations with allocated and planned amounts.
- Reallocation requests with admin approval.
- Contributions from institutions, sponsors, organizers, donations and other sources.
- Per-event dashboard with budget, approved spend, pending commitments, remaining balance and utilisation.

### Expense management

- Submit expenses with vendor, category, description, amount, tax, transaction date, invoice number and up to five receipts.
- Rupee amounts are parsed into integer paise; all stored and calculated amounts are integers.
- Multi-file receipt upload with MIME signature validation (4 MB limit).
- Optional OCR prefill for JPG, PNG and WebP receipts using Tesseract.js.
- Review queue with risk score, triggered rules and suggested next actions.
- Approve, reject or request correction. Approval posts to the ledger and creates a settlement.
- Corrections create a new expense record linked to the original; the original is never edited.

### Expense integrity engine

Ten configurable rules run when a claim is submitted and can be re-run by a reviewer:

| Rule | Default weight | What it detects |
|---|---:|---|
| `DUPLICATE_RECEIPT` | 50 | Same SHA-256 file, same invoice with matching vendor/amount/date, or visually similar receipt with matching vendor and amount |
| `REPEATED_INVOICE` | 35 | Invoice number already used on another claim |
| `CATEGORY_BUDGET_EXCEEDED` | 30 | Claim pushes a category past its allocation |
| `MISSING_RECEIPT` | 25 | No supporting file attached |
| `TRANSACTION_LIMIT` | 20 | Single claim above ₹25,000 |
| `MULTIPLE_SIMILAR_SUBMISSIONS` | 20 | Same vendor and amount submitted within seven days |
| `TAX_EXCEEDS_AMOUNT` | 20 | Recorded tax is greater than the total |
| `OUTSIDE_EVENT_PERIOD` | 15 | Transaction outside the preparation/event window |
| `UNUSUAL_AMOUNT` | 15 | Statistical outlier compared with other claims |
| `FUTURE_DATED` | 10 | Transaction date is in the future |

Duplicate detection works at three levels: exact file hash, invoice number with corroborating data, and perceptual hash distance ≤ 5 **combined with** matching vendor and amount. The extra checks avoid treating every scanned document as a duplicate.

Risk thresholds:

- `0–24` → **PASSED** (claim status `PENDING`, still requires human approval)
- `25–59` → **WARNING** (`UNDER_REVIEW`)
- `60–100` → **FLAGGED** (`FLAGGED`)

Rules, weights and parameters are editable at **Settings → Verification**. The engine is an indicator for human review, not an automated fraud verdict.

### Predictive budget intelligence (administrators only)

The forecast is intentionally explainable and the Intelligence page is restricted to administrators:

- **Spending window:** starts 14 days before the event and ends on the event end date. Progress is clamped between 5% and 100%.
- **Commitment baseline:** approved spend + expected value of claims under review + planned but unsubmitted category spend.
- **Expected pending value:** pending claims at 60%, under-review claims at 50%, flagged claims at 30%. Verified spend is already counted separately.
- **Run-rate projection:** approved spend divided by elapsed window progress, applied only after at least 15% of the window has elapsed.
- **Historical calibration:** actual/allocation ratio from completed events, applied only when a category has at least two comparable samples.
- **Blend:** run-rate 0.55, baseline 0.45, historical 0.30 (normalised), floored at approved + expected pending.
- **Completed events:** prediction becomes actual spend + expected pending claims.

The UI exposes method, confidence, progress, component weights, per-category predictions and overrun warnings. Saved forecasts are visible on the Intelligence page and in the administrator report view.

### Append-only ledger and settlements

- Contributions and approved expenses post signed ledger entries.
- Corrections append a `CORRECTION` delta entry that references the original.
- Settlement payments append informational entries and do not change the net position because the expense was already recognised.
- PostgreSQL triggers reject `UPDATE` and `DELETE` on `LedgerEntry`; the service layer has no update/delete API.
- Settlement lifecycle: `PENDING` → `APPROVED` → `PAID`, or `REJECTED`, with optimistic concurrency guards.
- Approval and payment are separate, audited steps.

### Receipt authenticity gate

The first thing that happens to every upload is a document check: VeriFund confirms the file really is a receipt, invoice or payment proof before it is stored.

- A vision model (Google Gemini by default, OpenAI optional) classifies the file and returns a document type, a confidence score and the visible evidence it used.
- Clear non-receipts — resumes/CVs, marksheets, ID cards, certificates, letters, quotations, bank statements, contracts, photos — are rejected at upload with HTTP 422. The file is **never stored** and no receipt row is created.
- The rejection is still audited (`RECEIPT_REJECTED`) so administrators can see what was attempted.
- Inconclusive files are accepted as `UNVERIFIED` with a visible warning, then reviewed manually.
- With no API key configured, a transparent local heuristic check runs over the OCR text instead, so obvious non-receipts are still blocked offline.
- Every accepted receipt stores its verdict (status, document type, provider, model, confidence, reason and signals) and the expense detail page shows it to reviewers.

### Receipts, OCR and storage

- Receipts are stored locally under `.data/receipts` by default, outside the public folder.
- Files are served only through authenticated `/api/receipts/[id]`; administrators can open any receipt, organizers their own claims' receipts plus verified ones, and viewers only receipts attached to verified expenses.
- Cloudinary storage is supported with local fallback and a visible warning if cloud upload fails.
- OCR extracts vendor, invoice number, date, amount and tax with transparent heuristics. OCR output is always a suggestion and must be confirmed manually.
- PDFs are stored for review but are not OCR-processed.

### Reporting and administration

- Dashboard with budget utilisation, category spend, cashflow and alerts.
- Role-scoped per-event report with income, category allocations and expense status; settlement position and forecasts are restricted to administrators.
- CSV exports for expenses, contributions, ledger and settlements.
- Admin user management, role changes and account deactivation.
- Role-aware notification bell. Administrators receive a broadcast review feed (expense submissions/updates, receipt uploads, budget reallocation requests and high-risk integrity alerts). Organizers receive direct outcome notifications for their own claims and reimbursements — approval, rejection with reason, correction requests, settlement decisions and reallocation decisions. Each recipient's read/clear state is isolated. Viewers have no notification access. Notifications start from when the feature is deployed and existing history is not backfilled.
- Audit trail for logins, uploads, changes, reviews, settlements, exports and config updates.
- Password change and session revocation.

---

## Tech stack

| Area | Choice |
|---|---|
| Framework | Next.js 15.5 App Router, React 19 |
| Language | TypeScript 5.9 |
| Styling | Tailwind CSS 3.4, shadcn-style primitives, Lucide icons |
| Charts | Recharts 2.15 |
| Database | PostgreSQL 16 |
| ORM | Prisma 6.19 |
| Auth | Database-backed sessions, bcryptjs, hashed random tokens |
| Validation | Zod 3.25 |
| OCR | Tesseract.js 5 |
| Document check | Gemini 2.5 Flash (default) or OpenAI vision, with offline heuristic fallback |
| Images | Sharp 0.35 |
| Tests | Vitest 3.2 |

---

## Architecture

```text
src/
├── app/
│   ├── (auth)/                 # login, register
│   ├── (app)/                  # authenticated application shell
│   │   ├── dashboard/
│   │   ├── events/             # list, create, overview, budget, contributions, expenses, team, edit
│   │   ├── expenses/           # list, submit, detail, edit
│   │   ├── review/             # admin integrity queue
│   │   ├── intelligence/       # budget forecast (admin only)
│   │   ├── ledger/
│   │   ├── settlements/
│   │   ├── reports/
│   │   ├── users/              # admin
│   │   ├── audit/              # admin
│   │   └── settings/           # profile, security, verification rules
│   ├── api/
│   │   ├── notifications/      # shared recipient-aware notification API
│   │   ├── admin/notifications/ # admin-only notification API
│   │   ├── receipts/upload/
│   │   ├── receipts/[id]/
│   │   └── export/[type]/
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   ├── charts/                 # client chart islands
│   ├── expenses/               # form, review actions
│   ├── layout/                 # app shell
│   ├── shared/                 # filters, print button, etc.
│   └── ui/                     # buttons, cards, dialogs, tables, badges, ...
└── lib/
    ├── actions/                # server actions ("use server")
    ├── auth/                   # sessions, access control
    ├── finance/                # pure financial calculations and snapshots
    ├── integrity/              # deterministic integrity engine
    ├── intelligence/           # pure forecast and historical comparison
    ├── receipts/               # storage, hashing, OCR
    ├── services/               # database-backed domain services
    ├── audit.ts
    ├── constants.ts
    ├── db.ts
    ├── money.ts
    └── validation.ts
```

**Request flow:** server component/action → authorization (`requireAdmin` / `requireEventAccess` / `assertEventWrite` / `assertEventReview`) → service or pure engine → Prisma transaction → audit/ledger append → revalidate UI.

**Money:** no floating-point arithmetic. User input is parsed to integer paise in `src/lib/money.ts`; database columns use `Int`; formatting to INR happens only at the display/CSV boundary.

---

## Data model

Prisma models:

`User`, `Session`, `Event`, `EventMember`, `BudgetAllocation`, `ReallocationRequest`, `Contribution`, `Expense`, `Receipt`, `VerificationRule`, `VerificationResult`, `DuplicateMatch`, `LedgerEntry`, `Settlement`, `AuditLog`, `BudgetForecast`.

Key constraints:

- Unique event membership per `(eventId, userId)`.
- Unique reference numbers for events, contributions, expenses and settlements.
- One settlement per expense.
- Foreign-key indexes for event-scoped queries.
- Check constraints for positive amounts and valid date ranges.
- Ledger append-only triggers: `ledger_entry_no_update`, `ledger_entry_no_delete`.
- Invoice-number index for duplicate checks.

---

## Getting started

### Prerequisites

- Node.js 20 LTS or newer
- npm 10+
- Docker (recommended for PostgreSQL) or an existing PostgreSQL 14+ instance

### 1. Start PostgreSQL

The default `.env.example` expects PostgreSQL on **port 5433** with database/user/password `verifund`.

```bash
docker run -d --name verifund-postgres \
  -e POSTGRES_USER=verifund \
  -e POSTGRES_PASSWORD=verifund \
  -e POSTGRES_DB=verifund \
  -p 5433:5432 \
  -v verifund_pgdata:/var/lib/postgresql/data \
  postgres:16-alpine
```

If the container already exists:

```bash
docker start verifund-postgres
```

You can use any PostgreSQL instance instead; update `DATABASE_URL` accordingly. `DIRECT_URL` is used by Prisma Migrate (`directUrl` in `prisma/schema.prisma`); locally it can be the same value as `DATABASE_URL`, while on a hosted database it should be the non-pooled connection string.

### 2. Install and configure

```bash
npm install
```

Create the environment file:

```bash
# macOS / Linux
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

Default development values:

```env
DATABASE_URL="postgresql://verifund:verifund@localhost:5433/verifund?schema=public"
DIRECT_URL="postgresql://verifund:verifund@localhost:5433/verifund?schema=public"
AUTH_SECRET="replace-with-a-long-random-string"
NEXT_PUBLIC_APP_URL="http://localhost:3000"
RECEIPT_STORAGE="local"
LOCAL_STORAGE_DIR=".data/receipts"
CLOUDINARY_CLOUD_NAME=""
CLOUDINARY_API_KEY=""
CLOUDINARY_API_SECRET=""
CLOUDINARY_FOLDER="verifund/receipts"
OCR_ENABLED="true"
OCR_LANG="eng"
# OCR_TIMEOUT_MS="20000"    # optional; total budget for worker startup + recognition
# TESSERACT_CACHE_PATH=""   # optional; defaults to the OS temp directory
# TESSDATA_PREFIX=""        # optional; folder with uncompressed <lang>.traineddata

# Receipt authenticity gate
RECEIPT_AI_PROVIDER="auto"
GEMINI_API_KEY=""
# OPENAI_API_KEY=""
# OPENROUTER_API_KEY=""
# RECEIPT_AI_MODEL="gemini-2.5-flash"
# OPENROUTER_MODEL="google/gemma-4-31b-it:free"
# OPENROUTER_FALLBACK="true"
# OPENROUTER_FALLBACK_MODELS=""
RECEIPT_AI_REJECT_CONFIDENCE="0.55"
RECEIPT_AI_TIMEOUT_MS="20000"
RECEIPT_AI_FAIL_CLOSED="false"
```

Notes:

- `AUTH_SECRET` is reserved for deployment configuration; the current session implementation uses 256-bit random tokens hashed with SHA-256, so sessions do not depend on a signing secret.
- Set `RECEIPT_STORAGE="cloudinary"` and fill the Cloudinary variables for cloud storage (required on serverless hosts such as Vercel).
- Set `OCR_ENABLED="false"` to skip Tesseract entirely. Tesseract downloads `<lang>.traineddata` on first use into the OS temp directory (`TESSERACT_CACHE_PATH` overrides this); allow egress, or set `TESSDATA_PREFIX` to a folder containing an uncompressed `eng.traineddata` for offline deployments. `OCR_TIMEOUT_MS` (default `20000`, clamped 5–55 s) bounds worker startup, language-data download and recognition together; if OCR times out the upload continues with a manual-entry note instead of failing.
- Receipt uploads are limited to **4 MB** (`MAX_RECEIPT_MB` in `src/lib/constants.ts`) so they stay under Vercel's 4.5 MB request-body limit on the Hobby plan.
- **Receipt authenticity gate:** add one of `GEMINI_API_KEY` (free at [aistudio.google.com/apikey](https://aistudio.google.com/apikey)), `OPENAI_API_KEY`, or `OPENROUTER_API_KEY` ([openrouter.ai/keys](https://openrouter.ai/keys)). `RECEIPT_AI_PROVIDER="auto"` picks Gemini first, then OpenAI, then OpenRouter, then the offline heuristic check. OpenRouter defaults to the free vision model `google/gemma-4-31b-it:free` (override with `OPENROUTER_MODEL`). Free OpenRouter endpoints share an upstream pool and can return 429/503; when the primary model is a free one, the gate automatically cascades through the other free vision models (`google/gemma-4-26b-a4b-it:free`, `nvidia/nemotron-3.5-super-vl:free`, `particle-ai/particle-1:free`, `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`, `openrouter/free`) within the same timeout budget before falling back to heuristics. Disable the cascade with `OPENROUTER_FALLBACK="false"` or add models via `OPENROUTER_FALLBACK_MODELS="a,b"`. OpenRouter free vision models accept image uploads (JPG/PNG/WebP) — PDFs fall back to heuristics unless Gemini is configured. Set `RECEIPT_AI_PROVIDER="heuristic"` to stay fully offline or `"none"` to disable the gate. Only the file being checked is sent to the provider; nothing else leaves the app. If the AI call fails the upload falls back to heuristics unless `RECEIPT_AI_FAIL_CLOSED="true"`.

### 3. Apply the schema and seed demo data

```bash
npm run db:deploy
npm run db:seed
```

Or in one step:

```bash
npm run setup
```

The seed is safe to re-run: it truncates the application tables with identity reset before inserting fresh demo data.

### 4. Run the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Demo accounts

| Role | Email | Password | What to try |
|---|---|---|---|
| Admin | `admin@verifund.dev` | `Admin@1234` | Review queue, budgets, settlement approval/payment, users, audit, verification rules |
| Organizer | `priya@verifund.dev` | `Organizer@1234` | Submit expenses, upload receipts/OCR, request reallocations, view own reimbursements |
| Viewer | `viewer@verifund.dev` | `Viewer@1234` | Verified-only expenses, aggregate settlement position, reports without pending amounts |

Additional organizer accounts (`rohan@`, `ananya@`, `karan@`, `meera@`) use `Organizer@1234`.

The login page also has one-click demo buttons for the three primary accounts. **Change or remove seeded accounts before production use.**

### Seeded dataset

| Entity | Count |
|---|---:|
| Users | 7 |
| Events | 6 |
| Event memberships | 19 |
| Expenses | 46 |
| Receipts | 21 |
| Contributions | 15 |
| Ledger entries | 69 |
| Settlements | 32 |
| Verification results | 23 |
| Duplicate matches | 6 |
| Forecasts | 2 |
| Pending reallocation requests | 1 |
| Verification rules | 10 |
| Audit entries | 34 |

Events include:

- **TechnoVerve 2026** — active, ₹10,00,000, 14–18 Dec 2026.
- **Aarambh Cultural Fest 2027** — active, ₹4,50,000, 16–18 Jan 2027.
- **InnovateX Hackathon 2027** — draft, ₹3,00,000, Feb 2027.
- Completed 2025 events used for historical forecast calibration.

The seed generates receipt images, verified and pending claims, flagged/duplicate examples, corrections, settlement states and saved forecasts.

---

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Generate Prisma client and build for production |
| `npm run start` | Start the production server |
| `npm run typecheck` | TypeScript check without emitting |
| `npm run test` | Run the Vitest suite once |
| `npm run test:watch` | Run tests in watch mode |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:migrate` | Create/apply a development migration |
| `npm run db:deploy` | Apply committed migrations in any environment |
| `npm run db:seed` | Insert/refresh demo data |
| `npm run db:reset` | Drop, recreate, migrate and seed the database |
| `npm run setup` | `db:deploy` followed by `db:seed` |

---

## Roles and visibility

| Capability | Admin | Organizer | Viewer |
|---|:---:|:---:|:---:|
| Access all events | ✅ | — | — |
| Access assigned events | ✅ | ✅ | ✅ |
| Create/edit events and budgets | ✅ | — | — |
| Request reallocation | ✅ | ✅ | — |
| Record contributions | ✅ | ✅ | — |
| Submit expenses and receipts | ✅ | ✅ | — |
| See pending and flagged claims | All | Own only | — |
| Run integrity checks | ✅ | — | — |
| Approve/reject claims | ✅ | — | — |
| Approve/pay settlements | ✅ | — | — |
| View settlement records | All | Own only | — |
| View forecast / budget intelligence | ✅ | — | — |
| Notification bell | Review feed (all activity) | Own claim & settlement outcomes | — |
| Manage users, rules and audit | ✅ | — | — |
| Export expenses | All claims | Own claims | Verified only |
| Export settlements | All | Own only | — |

Authorization is enforced server-side via database-backed sessions and event-membership checks. Middleware only redirects requests without a session cookie; it is not the authorization boundary.

---

## Receipts and OCR flow

1. The expense form requests a short-lived upload for the selected event.
2. `POST /api/receipts/upload` checks the session, event write permission, size (≤ 4 MB) and file signature (JPEG, PNG, WebP, PDF).
3. SHA-256 and a 64-bit dHash perceptual hash are computed.
4. Tesseract OCR runs on images (overall timeout `OCR_TIMEOUT_MS`, default 20 seconds) and returns suggested fields. A timeout or failure is non-fatal: the receipt is still checked and stored, and the form asks for manual entry.
5. **Receipt authenticity gate:** the file is classified by Gemini/OpenAI vision (or the offline heuristic check when no key is configured). If it is clearly not a receipt, the request returns `422` with `code: "NOT_A_RECEIPT"`, the file is discarded and the attempt is audited. Nothing is stored.
6. Accepted files are stored locally or in Cloudinary, and a `Receipt` row is created with the document-check verdict (`VERIFIED` or `UNVERIFIED`).
7. On submit, the integrity engine compares the new receipts against event history.
8. Reviewers open receipts through authenticated `/api/receipts/[id]` and see the authenticity verdict on the expense page.

---

## Forecast methodology in one example

For an in-progress event halfway through its spending window with approved spend ₹40,000, expected pending ₹5,000 and planned remaining ₹20,000:

```text
baseline  = 40,000 + 5,000 + 20,000 = ₹65,000
run-rate  = 40,000 / 50%            = ₹80,000
blend     = (80,000 × 0.55 + 65,000 × 0.45) / 1.00
          = ₹73,250
floor     = approved + pending = ₹45,000
predicted = max(₹73,250, ₹45,000) = ₹73,250
```

If two or more completed events have comparable category ratios, the historical estimate joins the blend at weight 0.30. If the event is already complete, the prediction is simply actual + expected pending. No hidden multipliers are used.

---

## CSV exports and API

All export endpoints require an authenticated session and event access.

| Endpoint | Purpose |
|---|---|
| `GET /api/export/expenses?eventId=...` | Expense register; admins see all claims, organizers their own, viewers verified claims only |
| `GET /api/export/contributions?eventId=...` | Contribution register |
| `GET /api/export/ledger?eventId=...` | Ledger register; settlement rows are admin-only |
| `GET /api/export/settlements?eventId=...` | Settlement register; admins see all, organizers see their own, viewers receive `403` |
| `POST /api/receipts/upload` | Upload a receipt and run OCR |
| `GET /api/receipts/[id]` | Stream a stored receipt after an access check |
| `GET /api/notifications` | List the signed-in recipient's notifications and unread count (admin or organizer) |
| `PATCH /api/notifications` | Mark the recipient's notifications as read (admin or organizer) |
| `DELETE /api/notifications` | Clear the recipient's notifications (admin or organizer) |
| `GET /api/admin/notifications` | Admin-only variant of the notification API |
| `PATCH /api/admin/notifications` | Admin-only variant of the mark-read endpoint |
| `DELETE /api/admin/notifications` | Admin-only variant of the clear endpoint |

CSV files are UTF-8 with BOM and use plain decimal rupee amounts.

---

## Testing

```bash
npm run test
npm run typecheck
```

The Vitest suite covers pure business logic and does not need a database:

- `src/lib/money.test.ts` — rupee parsing, integer paise formatting, allocation and overflow guards.
- `src/lib/finance/calc.test.ts` — correction deltas, category spend, utilisation, expected pending value and settlement totals.
- `src/lib/integrity/engine.test.ts` — SHA-256 duplicate matching, perceptual-hash guardrails, anomaly rules, disabled rules and score thresholds.
- `src/lib/intelligence/forecast.test.ts` — complete-event forecasts, early-window behaviour, run-rate blending, historical calibration, overruns and historical comparisons.
- `src/lib/validation.test.ts` — weak passwords, password confirmation, role restrictions, email normalisation, amounts and tax validation.

Run `npm run build` before deployment to verify the full production compile.

---

## Deployment

### Build and migrate

```bash
npm install
npm run db:deploy
npm run build
npm run start
```

`npm run build` runs `prisma generate` before `next build`. Apply migrations separately with `db:deploy`; do not rely on `db:migrate` in production.

### Deploying to Vercel

The app is a standard Next.js 15 App Router project with Node.js runtime routes, so Vercel can host it. Two things must live outside Vercel: **PostgreSQL** and **receipt file storage** (the serverless filesystem is ephemeral and read-only except `/tmp`).

#### 1. Create a hosted PostgreSQL database (Neon recommended)

1. Create a free project at [neon.com](https://neon.com) and pick the region closest to you (e.g. Singapore for India). Supabase (Mumbai region), Railway or Render also work.
2. Copy **two** connection strings from the dashboard:
   - **Pooled** (host contains `-pooler`) → `DATABASE_URL`, used by the app at runtime.
   - **Direct / unpooled** → `DIRECT_URL`, used by Prisma Migrate through `directUrl` in `prisma/schema.prisma`.
   - Keep `?sslmode=require` in both. For Supabase, use the transaction pooler URL (add `?pgbouncer=true&connection_limit=1`) as `DATABASE_URL` and the direct or session-pooler URL as `DIRECT_URL`.

#### 2. Create the schema and seed demo data (from your machine)

Set the production connection strings and Cloudinary credentials in your PowerShell session. Shell variables override `.env`, so your local Docker database and its data are untouched:

```powershell
$env:DATABASE_URL="postgresql://...-pooler.../neondb?sslmode=require"
$env:DIRECT_URL="postgresql://.../neondb?sslmode=require"
$env:RECEIPT_STORAGE="cloudinary"
$env:CLOUDINARY_CLOUD_NAME="your-cloud"
$env:CLOUDINARY_API_KEY="..."
$env:CLOUDINARY_API_SECRET="..."

npx prisma migrate deploy   # tables, enums and ledger append-only triggers
npm run db:seed             # demo users/events/rules; uploads seeded receipt images to Cloudinary
```

- `npm run db:seed` truncates every table first — only run it on a fresh demo database.
- With `RECEIPT_STORAGE="cloudinary"`, the seed uploads the demo receipt images to Cloudinary so they are viewable in production. Without Cloudinary it falls back to local files, which Vercel cannot serve.
- To copy your existing local data instead of seeding, `pg_dump` the Docker database and `pg_restore` it into the direct Neon URL, then upload the files from `.data/receipts` to Cloudinary and update each receipt's `storageProvider`/`storageKey`.

#### 3. Push the code and deploy

`.gitignore` excludes `.env`, `.data/`, `.next/` and `*.traineddata`.

```bash
git init
git add .
git commit -m "VeriFund ready for deployment"
git branch -M main
git remote add origin https://github.com/<you>/verifund.git
git push -u origin main
```

1. Open [vercel.com/new](https://vercel.com/new) and import the GitHub repository. Framework preset: **Next.js**; Build Command: `npm run build` (runs `prisma generate && next build`); Install Command: `npm install`. No `vercel.json` is needed.
2. Add these environment variables for **Production** (Project → Settings → Environment Variables), before the first deploy if possible:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Neon **pooled** URL |
| `DIRECT_URL` | Neon **direct** URL |
| `OPENROUTER_API_KEY` | your OpenRouter key (`OPENROUTER_MODEL`, `OPENROUTER_FALLBACK` optional) |
| `RECEIPT_STORAGE` | `cloudinary` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary credentials |
| `CLOUDINARY_FOLDER` | `verifund/receipts` |
| `OCR_ENABLED`, `OCR_LANG` | `true`, `eng` (optional `OCR_TIMEOUT_MS=20000`) |
| `NEXT_PUBLIC_APP_URL` | `https://<your-app>.vercel.app` |

3. Deploy (or use `npx vercel --prod` with the Vercel CLI). Pushes to `main` auto-deploy afterwards.
4. Smoke-test production: sign in with a demo account, upload a receipt (exercises Prisma, OCR, Cloudinary and the receipt gate), open the receipt preview, and approve an expense to confirm the ledger trigger works.

#### Vercel limits and notes

- **Upload size:** Vercel Functions accept request bodies up to 4.5 MB on the Hobby plan, so receipts are capped at **4 MB** (`MAX_RECEIPT_MB` in `src/lib/constants.ts`). Larger uploads get the platform's 413 before reaching the app; the 20 MiB option needs the Pro plan.
- **OCR:** Tesseract.js runs in the Node.js runtime; the upload route declares `maxDuration = 60` (Hobby allows up to 300 s) and caches `eng.traineddata` in the OS temp directory (`/tmp` on Vercel), downloading it from jsDelivr on cold start. Because Tesseract loads its worker script by path, `next.config.ts` traces `tesseract.js`, `tesseract.js-core` and the worker's runtime dependencies (`node-fetch`, `wasm-feature-detect`, `bmp-js`, etc.) into the upload function bundle. OCR is bounded by `OCR_TIMEOUT_MS` (default 20 s) across worker startup and recognition, and failures fall back to manual entry instead of timing out the upload request. If OCR is slow or unavailable, set `OCR_ENABLED="false"` (uploads still work; manual entry and the AI gate cover verification). Set `TESSDATA_PREFIX` to a folder with an uncompressed `eng.traineddata` to avoid the runtime download.
- **Receipt storage:** with `RECEIPT_STORAGE=cloudinary`, files upload to Cloudinary and `/api/receipts/[id]` redirects to the Cloudinary delivery URL (PDFs are stored as `raw`, images as `image`). Local storage (`RECEIPT_STORAGE=local`) is only for local or self-hosted runs.
- **OpenRouter gate:** behaves the same on Vercel; if every free vision model is unavailable upstream the gate falls back to OCR heuristics.
- **Cookies:** the session cookie sets `Secure` automatically in production, which works on Vercel's HTTPS domains; `NEXT_PUBLIC_APP_URL` must be your `https://` URL.

### Self-hosted Node / Docker

- Run PostgreSQL with a persistent volume.
- Mount a persistent volume for `.data/receipts` when `RECEIPT_STORAGE=local`.
- Put the app behind a TLS reverse proxy. Session cookies automatically use `Secure` in production.
- Run migrations during release, then start `npm run start`.
- Back up both PostgreSQL and the receipt volume (or Cloudinary account).

### Production checklist

- Replace or delete all seeded demo users and demo credentials.
- Set a strong database password and restrict network access.
- Set `NODE_ENV=production` so session cookies are `Secure`.
- Configure Cloudinary or a persistent receipt volume.
- Verify audit logging and database backups.
- Confirm ledger triggers exist after migration.
- Run `npm run test`, `npm run typecheck` and `npm run build` on the release commit.

---

## Security notes

- Passwords are hashed with bcrypt (cost 12).
- Session tokens are 256-bit random values; only their SHA-256 hashes are stored in the database.
- Session cookie is `httpOnly`, `sameSite=lax`, `secure` in production, 7-day TTL.
- Sessions are DB-backed, so deactivation and “sign out other sessions” take effect immediately.
- Server actions and route handlers re-check the user, role and event membership; UI hiding is never the only control.
- Uploads validate file signatures rather than trusting MIME headers.
- Receipt keys are path-checked on read to prevent traversal.
- Viewers cannot retrieve pending/flagged receipts by guessing an ID.
- Role isolation is enforced in services, queries, receipts, exports and pages: viewers only ever see verified income and verified expenditure with no pending, flagged, review, settlement or forecast metadata; organizers see their own claims and reimbursements plus event-level verified/approved operational data, never the admin review queue, integrity signals, duplicate matches, risk scores or forecasts; administrators see the full dataset.
- Notification reads, mark-read and clear operations are scoped to the signed-in recipient, so one user cannot read or clear another user's alerts.
- Settlement records and informational ledger payout rows are restricted to admins and the organizer concerned.
- CSV exports apply the same role scoping as the UI.
- Ledger immutability is enforced in application code and by PostgreSQL triggers.
- Monetary values are integers; invalid, negative, over-precise or oversized amounts are rejected.

---

## Known limitations

- OCR is heuristic and can misread tax or totals; manual review is required.
- PDF receipts are stored but not OCR-processed.
- The integrity engine is rule-based, not a machine-learning fraud classifier.
- Forecasts are projections, not guarantees; historical calibration needs at least two comparable completed events.
- Local receipt storage is unsuitable for ephemeral serverless filesystems; use Cloudinary on Vercel.
- The 4 MB upload cap keeps receipts under Vercel's 4.5 MB request-body limit on the Hobby plan.
- Demo login buttons assume the seeded accounts still exist with their default passwords.

---

## License

Created as an academic mini project. Add a license before distributing commercially.
