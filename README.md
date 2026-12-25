# GYM-AUTOMATION

**VyayamOS** — Production-ready, multi-tenant, white-label Gym Management, Billing & WhatsApp Automation SaaS tailored for the Indian market.

## Hybrid Architecture
- **Frontend Mobile PWA:** Next.js (App Router), TypeScript, Tailwind CSS, IndexedDB Offline Check-In Queue (`src/`)
- **Core Backend & DB:** FastAPI (Python) + SQLAlchemy + PostgreSQL (`backend/`) & Supabase PostgreSQL RLS migrations (`supabase/migrations/`)
- **Automation & Messaging Orchestrator:** Self-hosted n8n workflows (`n8n/workflows/`) for 24/7 WhatsApp Lead Bot, Batched T-3/T-0 Reminders, 9:00 PM IST Daily Hisaab, and Global Error Alerts
- **Container Stack:** `docker-compose.yml`

## Quick Start
```bash
# 1. Frontend PWA
npm install
npm run dev

# 2. Backend & Automation Stack (Docker)
docker compose up --build
```
