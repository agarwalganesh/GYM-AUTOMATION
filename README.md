# GYM-AUTOMATION

**VyayamOS** is a production-grade, multi-tenant, white-label **Gym Management, Billing & WhatsApp Automation SaaS** engineered for the Indian market. It empowers agencies and freelancers to onboard local gyms in one click and lets gym owners run daily operations directly from a mobile-first PWA.

---

## Hybrid Architecture

| Layer | Stack | Purpose |
| :--- | :--- | :--- |
| **Frontend Mobile PWA** | Next.js 15 (App Router), TypeScript, Tailwind CSS, IndexedDB, Service Worker | Mobile-first Owner Cockpit, Member CRM, UPI QR + GST Receipts, WhatsApp Phone Simulator, Offline Basement QR Check-In |
| **Core Backend & DB** | FastAPI (Python), SQLAlchemy, Pydantic, PostgreSQL 16 | Multi-tenant REST API, HMAC-SHA256 Razorpay webhooks, n8n internal endpoints, calendar-safe renewal math |
| **Supabase Schema & RLS** | PostgreSQL Migrations (`supabase/migrations/`) | Strict `gym_id` Row-Level Security, anti-tamper triggers, atomic `void_payment_with_audit` & `reset_demo_data` RPCs |
| **Automation Orchestrator** | Self-hosted n8n (`n8n/workflows/`) | 24/7 WhatsApp Lead Bot, 9 AM IST Batched Expiry Reminders (with anti-ban jitter), 9 PM IST Daily Hisaab, Global Error Alerts |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the Mermaid architecture diagram and full API specification.

---

## Core Features

- **White-Label Agency Portal (`/admin/gyms/new`):** One-click gym provisioning with reserved-slug validation, city-suffixed collision disambiguation (e.g. `iron-temple-bhopal`), custom brand color & tagline, auto-seeded Indian plans (Monthly, Quarterly, Half-Yearly, Yearly/Annual), and `is_demo_mode` pitch seeding + clean `resetDemoData(gymId)` wipe.
- **Mobile-First Owner Cockpit (`/g/[slug]/dashboard`):** Real-time KPIs in `₹` (`Collected Today` with Cash/UPI/Razorpay split, `This Month`, `Still Due (Baaki)`, `Active Members`), Rush Hour analytics (`Today` vs `Usually` historical baseline), Owner vs Staff role switcher, and a prioritized *Needs You Today* queue with 1-tap `Call`, `WhatsApp`, and `Collect Baaki` modal.
- **Interactive WhatsApp Phone Simulator (`/g/[slug]/whatsapp`):** Live dark-mode WhatsApp UI to pitch and test the 24/7 Lead Auto-Responder, T-3/T-0 renewal reminders, and 9:00 PM IST Daily Hisaab report.
- **Payments & Anti-Fraud (`/g/[slug]/payments`):** Dynamic NPCI UPI QR generator + mandatory unique **12-digit UTR** verification (never auto-approves screenshots), idempotent Razorpay `payment.captured` webhooks, staff-safe `VOID` with mandatory reason -> immutable `audit_logs`, and printable/WhatsApp-shareable GST receipts.
- **Offline-Resilient QR Check-In (`/g/[slug]/checkin`):** Caches check-ins in **IndexedDB** (`vyayamos_offline_db`) with `clientEventId` UUIDs when gym basement 4G drops and syncs idempotently when back online, flashing instant desk alerts for expired plans, frozen accounts, or pending `baaki`.

---

## Project Structure

```text
.
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI app entrypoint & CORS/lifespan
│   │   ├── database.py              # SQLAlchemy engine & session setup
│   │   ├── models.py                # Gym, Plan, Member, Payment, CheckIn, AuditLog
│   │   ├── schemas.py               # Pydantic request/response validators
│   │   ├── utils.py                 # Indian phone normalization, calendar months, HMAC, UTR
│   │   └── routers/
│   │       ├── gyms.py              # POST /api/v1/gyms/provision
│   │       ├── members.py           # Register, QR check-in, manual UPI, void, freeze/unfreeze
│   │       ├── webhooks.py          # Razorpay HMAC webhook & WhatsApp inbound lookup
│   │       └── n8n_internal.py      # Secured n8n endpoints (due-reminders, daily-summary)
│   ├── tests/test_api.py            # End-to-end FastAPI pytest suite
│   ├── Dockerfile
│   └── requirements.txt
├── n8n/workflows/
│   ├── 01-inbound-whatsapp-bot.json
│   ├── 02-batched-expiry-reminders.json
│   ├── 03-daily-owner-hisaab-9pm.json
│   └── 04-global-error-handler.json
├── public/
│   ├── manifest.json                # PWA manifest
│   └── sw.js                        # Service worker for offline shell
├── src/
│   ├── app/                         # Next.js App Router pages & API routes
│   ├── components/                  # UI primitives, MobileNav, OwnerDashboard, WhatsAppSimulator
│   ├── db/seed.ts                   # Realistic Indian demo dataset & resetDemoData
│   ├── lib/                         # Currency (paise), IST dates, slugs, UPI, Razorpay, WhatsApp, IndexedDB
│   └── types/domain.ts              # Shared TypeScript domain contracts
├── supabase/migrations/
│   ├── 0001_initial_schema.sql      # Schema, constraints, RLS policies, reset_demo_data()
│   └── 0002_rpc_and_pgcron.sql      # Atomic RPCs & pg_cron schedules
├── docker-compose.yml               # PostgreSQL 16 + FastAPI + n8n stack
└── .env.example                     # Environment variable template
```

---

## Quick Start

### 1. Run Frontend PWA Locally (Out-of-the-Box Demo Mode)
No external database or API keys are required to demo the Next.js PWA locally:
```bash
npm install
npm run dev
```
Open:
- Sales Home & ROI Calculator: `http://localhost:3000`
- Agency Provisioning: `http://localhost:3000/admin/gyms/new`
- Demo Gym Cockpit: `http://localhost:3000/g/iron-temple-bhopal/dashboard`
- WhatsApp Bot Simulator: `http://localhost:3000/g/iron-temple-bhopal/whatsapp`

### 2. Run Hybrid Backend & n8n Stack (Docker)
```bash
cp .env.example .env
docker compose up --build
```
- FastAPI Swagger Docs: `http://localhost:8000/docs`
- n8n Workflow Editor: `http://localhost:5678` (import JSON files from `n8n/workflows/`)

Or run FastAPI standalone without Docker:
```bash
pip install -r backend/requirements.txt
python -m uvicorn app.main:app --reload --port 8000 --app-dir backend
```

---

## Testing & Verification

```bash
# TypeScript check
npm run typecheck

# Domain edge-case tests (calendar overflow, GST paise math, UTR, idempotency, freeze)
npx tsx --test src/lib/__tests__/domain.test.ts

# FastAPI integration tests
python -m pytest backend/tests/test_api.py -v

# Production Next.js build
npm run build
```

---

## Environment Variables
Copy `.env.example` to `.env.local` (Next.js) or `.env` (Docker/FastAPI):
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`
- `CRON_SECRET`, `N8N_INTERNAL_API_KEY`, `AGENCY_ALERT_WEBHOOK_URL`
