# ANTIGRAVITY.md

This file provides guidance to Antigravity (and other AI coding agents) when working with code in this repository.

## Project Overview

**VyayamOS (`GYM-AUTOMATION`)** is a multi-tenant, white-label Gym Management, Billing & WhatsApp Automation SaaS built for Indian gyms and fitness agencies.

The codebase uses a **Hybrid Architecture**:
1. **Next.js 15 App Router PWA (`src/`)** — Mobile-first frontend + BFF API routes with an in-memory/demo fallback store (`src/lib/store.ts`) so demos run immediately without external services, plus Supabase RLS support (`src/lib/supabase/`).
2. **FastAPI + SQLAlchemy Backend (`backend/`)** — Production Python REST service backed by PostgreSQL (`docker-compose.yml`), handling tenant provisioning, registrations, QR check-ins, Razorpay HMAC webhooks, and n8n internal APIs.
3. **Supabase PostgreSQL Migrations (`supabase/migrations/`)** — Multi-tenant schema with strict `gym_id` RLS policies, anti-tamper triggers, and atomic RPCs.
4. **n8n Workflow Blueprints (`n8n/workflows/`)** — Self-hosted automation flows for inbound WhatsApp lead capture, batched expiry reminders, 9:00 PM IST Daily Hisaab, and global error alerts.

---

## Common Commands

### Frontend (Next.js / TypeScript)
```bash
npm run dev                                        # Start dev server on :3000
npm run typecheck                                  # Run tsc --noEmit
npx tsx --test src/lib/__tests__/domain.test.ts    # Run domain edge-case tests (7 tests)
npm run build                                      # Production Next.js build
npm run start                                      # Serve production build on :3000
```

### Backend (FastAPI / Python)
```bash
python -m uvicorn app.main:app --reload --port 8000 --app-dir backend
python -m pytest backend/tests/test_api.py -v
```

### n8n & Full Stack
```bash
python -c "import glob, json; [json.load(open(f, encoding='utf-8')) for f in glob.glob('n8n/workflows/*.json')]; print('OK')"
docker compose up --build
```

---

## Critical Engineering Invariants (Never Violate)

1. **Multi-Tenant Isolation & Slug Safety**
   - Every tenant-owned record MUST carry `gym_id` and filter strictly by tenant.
   - Never allow reserved route slugs (`admin`, `api`, `login`, `dashboard`, `checkin`, `auth`, `webhook`, `webhooks`, `cron`, `settings`, `assets`, `static`, `_next`, `app`, `health`).
   - Duplicate gym names disambiguate with city (`resolveUniqueSlug` in `src/lib/slugs.ts`).

2. **Integer Paise Currency Precision**
   - Store and calculate **all money in `INTEGER` paise** (`₹1 = 100 paise`). Never store rupee floats in DB columns or perform floating-point invoice math.
   - Use `formatINR` and `calculatePlanBilling` in `src/lib/currency.ts` (and `calculate_plan_total_paise` in `backend/app/utils.py`).

3. **Timezone (`Asia/Kolkata`) & Calendar Date Math**
   - Persist timestamps in `UTC` (`TIMESTAMPTZ`), but compute daily collection buckets (`Collected Today`), check-in local dates, and `21:00` Daily Hisaab summaries in each gym's configured timezone (`Asia/Kolkata` by default).
   - Month additions MUST clamp month-end dates (`Jan 31 + 1 month -> Feb 28/29`) using `addCalendarMonths` (`src/lib/dates.ts`) / `add_calendar_months` (`backend/app/utils.py`).
   - Early renewals stack from `old_end_date + 1 day`; late renewals start from `today` unless `backdate` is explicitly requested.
   - Freezing pauses expiry reminders; unfreezing shifts `plan_end_date` / `expiry_date` forward by frozen days.

4. **Anti-Fraud Payments & Immutable Audit Logs**
   - **Never auto-approve manual UPI from screenshots.** Manual UPI requires a verified **12-digit UTR** (`^[0-9]{12}$`) enforced as unique per gym (`idx_payments_utr_unique` / `uq_payments_external_ref`).
   - **Never hard-delete financial records.** Staff and owners can only `VOID` or `REFUND` a verified payment with a mandatory reason (`>= 5` chars), which updates invoice/member balances and writes an append-only row to `audit_logs`.

5. **Webhook & Offline Idempotency**
   - Razorpay webhooks (`src/app/api/webhooks/razorpay/route.ts` and `backend/app/routers/webhooks.py`) MUST verify HMAC-SHA256 on raw request bytes using constant-time comparison and deduplicate via `processed_webhooks` / `external_ref_id`.
   - Offline QR check-ins cached in IndexedDB (`src/lib/offline-queue.ts`) MUST carry `clientEventId` (`client_event_id`) and deduplicate on `(gym_id, client_event_id)`.

6. **WhatsApp Anti-Ban & Window Compliance**
   - Outbound bulk reminders use token-bucket throttling (`src/lib/whatsapp.ts`) and randomized jitter delays (`n8n/workflows/02-batched-expiry-reminders.json`).
   - Respect the 24-hour customer service window (`isWithin24HourServiceWindow`): send free-form text only within 24h of an inbound message; otherwise use pre-approved templates or fall back to `wa.me` links.

7. **Offline-Safe Builds**
   - Do NOT import `next/font/google` in `src/app/layout.tsx` because build environments without external DNS (`fonts.googleapis.com`) will fail `next build`. Use local/system font CSS stacks in `src/app/globals.css`.

---

## Key File Map

- **UI Theme & Primitives:** `src/app/globals.css`, `src/app/layout.tsx`, `src/components/ui/primitives.tsx` (Premium Athletic Obsidian dark UI)
- **Sales & Agency Views:** `src/components/SalesPitchLanding.tsx`, `src/app/admin/gyms/new/page.tsx`
- **Gym Tenant Views:** `src/components/gym/MobileOwnerDashboard.tsx`, `src/components/gym/WhatsAppSimulator.tsx`, `src/app/g/[slug]/members/page.tsx`, `src/app/g/[slug]/payments/page.tsx`, `src/app/g/[slug]/checkin/page.tsx`
- **Demo Store & Seeding:** `src/lib/store.ts`, `src/db/seed.ts` (`resetDemoData` wipes only `isDemoRecord = true` rows)
- **FastAPI Backend:** `backend/app/models.py`, `backend/app/schemas.py`, `backend/app/routers/`
- **SQL Migrations:** `supabase/migrations/0001_initial_schema.sql`, `supabase/migrations/0002_rpc_and_pgcron.sql`

---

## Workflow & Git Rules

- Keep `.gitignore` intact so `node_modules/`, `.next/`, `.pytest_cache/`, `.deepeval/`, `*.db`, and `.env*.local` are never committed.
- **Always run verification** (`npm run typecheck`, `npx tsx --test src/lib/__tests__/domain.test.ts`, `python -m pytest backend/tests/test_api.py -v`, and `npm run build`) after code changes.
- **Ask the user before committing or pushing** changes to `origin main` (`https://github.com/agarwalganesh/GYM-AUTOMATION.git`).
