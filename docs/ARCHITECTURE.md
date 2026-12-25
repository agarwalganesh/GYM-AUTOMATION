# VyayamOS — System Architecture & API Specification

Production-ready, multi-tenant, white-label Gym Management & CRM SaaS engineered for the Indian market.

---

## 1. System Architecture Diagram

```mermaid
flowchart TB
    subgraph Clients["Mobile-First PWA Clients"]
        OwnerPWA["Gym Owner / Staff PWA<br/>/g/[slug]/dashboard, /members, /payments<br/>(Service Worker + Offline Queue)"]
        CheckinQR["Member QR Check-In Kiosk<br/>/g/[slug]/checkin<br/>(Offline-resilient IndexedDB/LS Queue)"]
        AgencyPortal["Super Admin / Agency Portal<br/>/admin/gyms/new<br/>(One-Click White-Label Provisioning)"]
    end

    subgraph Edge["Next.js App Router (BFF & API Layer)"]
        Middleware["Tenant & RBAC Middleware<br/>Slug Resolution + Session Guard"]
        AppAPI["REST & Server Actions<br/>/api/admin/*, /api/gyms/[slug]/*"]
        WebhookEP["Webhook Endpoints<br/>/api/webhooks/razorpay<br/>/api/webhooks/whatsapp"]
        CronEP["Scheduled Workers<br/>/api/cron/reminders (T-15, T-7, T-3, T-0)<br/>/api/cron/daily-summary (21:00 IST)"]
    end

    subgraph Data["Supabase (PostgreSQL + Strict RLS)"]
        Auth["Supabase Auth (JWT)<br/>role: SUPER_ADMIN | GYM_OWNER | GYM_STAFF<br/>gym_id claim + profiles"]
        PG[("PostgreSQL 16<br/>Strict RLS via gym_id<br/>Integer Paise Currency<br/>Immutable Audit Logs")]
        Idem["processed_webhooks<br/>UNIQUE(provider, event_id)"]
        PgCron["pg_cron / Upstash QStash<br/>IST-aware Triggers"]
    end

    subgraph External["External Indian Integrations"]
        Razorpay["Razorpay Payment Links<br/>+ HMAC-SHA256 Webhooks"]
        UPI["Dynamic UPI QR (NPCI)<br/>+ 12-Digit UTR Anti-Fraud"]
        WhatsApp["WhatsApp Cloud API v21<br/>Token-Bucket Rate Limiter<br/>+ Jittered Queue + 24h Window Check"]
    end

    OwnerPWA --> Middleware
    CheckinQR --> Middleware
    AgencyPortal --> Middleware
    Middleware --> AppAPI
    AppAPI --> Auth
    AppAPI --> PG
    AppAPI --> UPI
    AppAPI --> Razorpay

    Razorpay -- "payment.captured (HMAC)" --> WebhookEP
    WhatsApp -- "Incoming Message (HMAC)" --> WebhookEP
    WebhookEP --> Idem
    Idem --> PG
    WebhookEP -- "24/7 Lead Auto-Responder" --> WhatsApp

    PgCron -- "10:00 IST & 21:00 IST" --> CronEP
    CronEP --> PG
    CronEP -- "Rate-Limited Template / Text" --> WhatsApp
```

---

## 2. Multi-Tenant & Security Invariants

1. **Database-Enforced Isolation (`RLS`)**: Every tenant-scoped table carries `gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE`. RLS policies evaluate `public.current_user_gym_id()` and `public.current_user_role()`. Even if an application route has a bug, Gym A's JWT can never read or mutate Gym B's rows.
2. **Slug Governance**: Reserved keywords (`admin`, `api`, `login`, `dashboard`, `checkin`, `auth`, `webhook`, `cron`, `settings`, `assets`, `static`, `_next`, `health`, `app`) are rejected. Duplicate gym names in the same city auto-disambiguate (`iron-temple` -> `iron-temple-bhopal` -> `iron-temple-bhopal-2`).
3. **Currency & Timezone Precision**:
   - All monetary fields are `INTEGER` in **paise** (`₹999.00` = `99900`). No floating-point arithmetic anywhere.
   - Database stores `TIMESTAMPTZ` in `UTC`. Daily collections (`Collected Today`) and `21:00` cron reports are explicitly computed in each gym's `timezone` (`Asia/Kolkata` by default).
4. **Staff Anti-Fraud & Immutability**:
   - Manual UPI/Cash verification requires a unique 12-digit UTR (`^[0-9]{12}$`). No auto-approval from screenshots.
   - DB triggers block `DELETE` on `payments` and `audit_logs`, and forbid editing `amount_paise`, `method`, or `utr_number` on verified payments. Staff can only issue `VOID` / `REFUND` with a mandatory reason, atomically recorded in `audit_logs`.
5. **Basement Offline Resilience**:
   - Check-in kiosk and owner dashboard queue check-ins locally with a client-generated UUID (`client_event_id`). When connectivity returns, background sync replays requests; `UNIQUE(gym_id, client_event_id)` guarantees idempotency.

---

## 3. API Route Specifications

| Method | Route | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/admin/gyms` | `SUPER_ADMIN` | One-click gym provisioning, slug disambiguation, owner creation, 4 default Indian plans, optional demo data seeding |
| `POST` | `/api/admin/gyms/[gymId]/demo` | `SUPER_ADMIN` / `GYM_OWNER` | Toggle or call `resetDemoData(gymId)` to cleanly wipe demo rows or re-seed |
| `GET` | `/api/gyms/[slug]/dashboard` | `GYM_OWNER` / `GYM_STAFF` | Real-time KPIs (`Collected Today`, `Collected This Month`, `Still Due`, `Active Members`), Rush Hour hourly distribution vs baseline, Needs You Today queue |
| `GET/POST` | `/api/gyms/[slug]/members` | `GYM_OWNER` / `GYM_STAFF` | List/filter members & leads; enroll member with Plan + Joining Fee + Inclusive/Exclusive GST + Partial Payment (`still_due_paise`) |
| `POST` | `/api/gyms/[slug]/members/[memberId]/renew` | `GYM_OWNER` / `GYM_STAFF` | Renew membership with early-stacking (`old_end + 1d`) vs late-start (`today` or backdate) and month-end overflow safety |
| `POST` | `/api/gyms/[slug]/members/[memberId]/freeze` | `GYM_OWNER` / `GYM_STAFF` | Freeze for $N$ days or unfreeze (automatically shifts `plan_end_date` forward by $N$ days) |
| `POST` | `/api/gyms/[slug]/checkin` | Public Kiosk / Staff | QR attendance check-in by phone/PIN; supports offline `client_event_id` idempotency; returns instant expiry/baaki alert |
| `GET/POST` | `/api/gyms/[slug]/payments` | `GYM_OWNER` / `GYM_STAFF` | List payments & ledger; record verified Cash/UPI payment (12-digit UTR uniqueness check) or generate Razorpay Payment Link |
| `POST` | `/api/gyms/[slug]/payments/[paymentId]/void` | `GYM_OWNER` / `GYM_STAFF` | Void or refund a verified payment with mandatory reason -> recalculates invoice `still_due_paise` + writes immutable `audit_logs` |
| `POST` | `/api/webhooks/razorpay` | HMAC-SHA256 Signature | Idempotent `payment.captured` handler via `processed_webhooks` -> marks invoice `PAID`, extends membership, queues WhatsApp receipt |
| `GET/POST` | `/api/webhooks/whatsapp` | Meta Verify / HMAC | Hub verification + 24/7 keyword auto-responder (`fees`, `price`, `plan`, `timing`, `address`) + auto-creates `LEAD` |
| `POST` | `/api/cron/reminders` | `CRON_SECRET` Bearer | T-15, T-7, T-3, T-0 renewal reminders with token-bucket + jitter + 24h window/template fallback |
| `POST` | `/api/cron/daily-summary` | `CRON_SECRET` Bearer | Runs at `21:00 IST` (checks gyms where local hour is 21); sends WhatsApp Daily Hisaab summary to owner |
