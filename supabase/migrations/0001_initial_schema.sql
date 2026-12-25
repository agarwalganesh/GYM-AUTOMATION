-- ============================================================================
-- VyayamOS: Multi-Tenant Gym Management & CRM SaaS PostgreSQL Schema
-- Currency: INTEGER paise (₹1 = 100 paise)
-- Timestamps: TIMESTAMPTZ in UTC; local day boundaries computed via gym.timezone
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ENUMS
-- ----------------------------------------------------------------------------
CREATE TYPE app_role AS ENUM ('SUPER_ADMIN', 'GYM_OWNER', 'GYM_STAFF');

CREATE TYPE member_status AS ENUM (
  'ACTIVE',
  'EXPIRING_SOON',
  'EXPIRED',
  'FROZEN',
  'LEAD'
);

CREATE TYPE gst_mode AS ENUM ('NONE', 'INCLUSIVE', 'EXCLUSIVE');

CREATE TYPE payment_method AS ENUM ('CASH', 'UPI_MANUAL', 'RAZORPAY');

CREATE TYPE payment_status AS ENUM ('PENDING', 'VERIFIED', 'VOIDED', 'REFUNDED');

CREATE TYPE invoice_status AS ENUM ('UNPAID', 'PARTIAL', 'PAID', 'VOID');

CREATE TYPE wa_direction AS ENUM ('INBOUND', 'OUTBOUND');

CREATE TYPE wa_delivery_status AS ENUM (
  'QUEUED',
  'SENT',
  'DELIVERED',
  'READ',
  'FAILED',
  'FALLBACK_MANUAL'
);

-- ----------------------------------------------------------------------------
-- 2. CORE TENANT & AUTH TABLES
-- ----------------------------------------------------------------------------
CREATE TABLE gyms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  slug TEXT NOT NULL UNIQUE CHECK (
    slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
    AND char_length(slug) BETWEEN 3 AND 64
    AND slug NOT IN (
      'admin', 'api', 'login', 'dashboard', 'checkin', 'auth',
      'webhook', 'webhooks', 'cron', 'settings', 'assets', 'static', '_next', 'app'
    )
  ),
  city TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'India',
  full_address TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  gstin TEXT CHECK (
    gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'
  ),
  upi_id TEXT,
  upi_payee_name TEXT,
  owner_name TEXT NOT NULL,
  owner_phone TEXT NOT NULL CHECK (owner_phone ~ '^\+[1-9][0-9]{7,14}$'),
  owner_email TEXT,
  opening_hours TEXT NOT NULL DEFAULT '5:30 AM - 10:30 PM',
  is_demo_mode BOOLEAN NOT NULL DEFAULT FALSE,
  wa_api_credits INTEGER NOT NULL DEFAULT 1000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_gyms_city ON gyms (lower(city));

CREATE TABLE profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  gym_id UUID REFERENCES gyms(id) ON DELETE CASCADE,
  role app_role NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_profile_gym_role CHECK (
    (role = 'SUPER_ADMIN' AND gym_id IS NULL)
    OR (role IN ('GYM_OWNER', 'GYM_STAFF') AND gym_id IS NOT NULL)
  )
);

CREATE INDEX idx_profiles_gym_id ON profiles (gym_id);

-- ----------------------------------------------------------------------------
-- 3. MEMBERSHIP PLANS
-- ----------------------------------------------------------------------------
CREATE TABLE membership_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  duration_months INTEGER CHECK (duration_months IS NULL OR duration_months > 0),
  duration_days INTEGER CHECK (duration_days IS NULL OR duration_days > 0),
  fee_paise INTEGER NOT NULL CHECK (fee_paise >= 0),
  joining_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (joining_fee_paise >= 0),
  gst_mode gst_mode NOT NULL DEFAULT 'NONE',
  gst_percent NUMERIC(5,2) NOT NULL DEFAULT 18.00 CHECK (gst_percent >= 0 AND gst_percent <= 28),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo_record BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_plan_duration CHECK (duration_months IS NOT NULL OR duration_days IS NOT NULL),
  UNIQUE (gym_id, name)
);

CREATE INDEX idx_plans_gym_active ON membership_plans (gym_id, is_active);

-- ----------------------------------------------------------------------------
-- 4. MEMBERS & LEADS
-- ----------------------------------------------------------------------------
CREATE TABLE members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  checkin_pin TEXT NOT NULL DEFAULT '0000' CHECK (checkin_pin ~ '^[0-9]{4}$'),
  photo_url TEXT,
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  joined_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE,
  current_plan_id UUID REFERENCES membership_plans(id) ON DELETE SET NULL,
  plan_start_date DATE,
  plan_end_date DATE,
  status member_status NOT NULL DEFAULT 'LEAD',
  pre_freeze_status member_status,
  frozen_at TIMESTAMPTZ,
  freeze_days_requested INTEGER CHECK (freeze_days_requested IS NULL OR freeze_days_requested > 0),
  freeze_reason TEXT,
  lead_source TEXT,
  lead_notes TEXT,
  promised_due_date DATE,
  is_demo_record BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (gym_id, phone)
);

CREATE INDEX idx_members_gym_status ON members (gym_id, status);
CREATE INDEX idx_members_gym_end_date ON members (gym_id, plan_end_date) WHERE plan_end_date IS NOT NULL;
CREATE INDEX idx_members_gym_phone ON members (gym_id, phone);

-- ----------------------------------------------------------------------------
-- 5. INVOICES & PAYMENTS (ANTI-FRAUD + PAISE PRECISION)
-- ----------------------------------------------------------------------------
CREATE TABLE invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES membership_plans(id) ON DELETE SET NULL,
  invoice_number TEXT NOT NULL,
  base_fee_paise INTEGER NOT NULL CHECK (base_fee_paise >= 0),
  joining_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (joining_fee_paise >= 0),
  gst_mode gst_mode NOT NULL DEFAULT 'NONE',
  gst_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (gst_amount_paise >= 0),
  total_amount_paise INTEGER NOT NULL CHECK (total_amount_paise >= 0),
  paid_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount_paise >= 0),
  still_due_paise INTEGER GENERATED ALWAYS AS (GREATEST(total_amount_paise - paid_amount_paise, 0)) STORED,
  promised_due_date DATE,
  coverage_start_date DATE,
  coverage_end_date DATE,
  status invoice_status NOT NULL DEFAULT 'UNPAID',
  razorpay_payment_link_id TEXT UNIQUE,
  razorpay_payment_link_url TEXT,
  is_demo_record BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (gym_id, invoice_number)
);

CREATE INDEX idx_invoices_gym_due ON invoices (gym_id, status, still_due_paise) WHERE still_due_paise > 0;
CREATE INDEX idx_invoices_member ON invoices (gym_id, member_id, created_at DESC);

CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  method payment_method NOT NULL,
  status payment_status NOT NULL DEFAULT 'VERIFIED',
  -- Anti-fraud: Manual UPI MUST supply a unique 12-digit UTR verified in bank app
  utr_number TEXT CHECK (utr_number IS NULL OR utr_number ~ '^[0-9]{12}$'),
  razorpay_payment_id TEXT UNIQUE,
  razorpay_order_id TEXT,
  receipt_number TEXT NOT NULL,
  collected_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  voided_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  voided_at TIMESTAMPTZ,
  void_reason TEXT,
  is_demo_record BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_manual_upi_requires_utr CHECK (
    method <> 'UPI_MANUAL' OR utr_number IS NOT NULL
  ),
  CONSTRAINT chk_void_requires_reason CHECK (
    status NOT IN ('VOIDED', 'REFUNDED') OR (void_reason IS NOT NULL AND char_length(trim(void_reason)) >= 5)
  ),
  UNIQUE (gym_id, receipt_number)
);

-- Enforce globally unique active UTR per gym so fake/reused screenshots/UTRs fail at DB level
CREATE UNIQUE INDEX idx_payments_utr_unique
  ON payments (gym_id, utr_number)
  WHERE utr_number IS NOT NULL AND status <> 'VOIDED';

CREATE INDEX idx_payments_gym_verified_at ON payments (gym_id, verified_at DESC) WHERE status = 'VERIFIED';

-- ----------------------------------------------------------------------------
-- 6. QR ATTENDANCE LOGS (OFFLINE-RESILIENT)
-- ----------------------------------------------------------------------------
CREATE TABLE attendance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  client_event_id UUID NOT NULL DEFAULT gen_random_uuid(),
  checked_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  local_date DATE NOT NULL,
  local_hour SMALLINT NOT NULL CHECK (local_hour BETWEEN 0 AND 23),
  source TEXT NOT NULL DEFAULT 'QR_KIOSK' CHECK (source IN ('QR_KIOSK', 'STAFF_SCAN', 'OFFLINE_SYNC')),
  alert_flag TEXT CHECK (alert_flag IN ('NONE', 'EXPIRING_SOON', 'EXPIRED', 'OVERDUE_BAAKI', 'FROZEN')),
  is_demo_record BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (gym_id, client_event_id)
);

CREATE INDEX idx_attendance_gym_date_hour ON attendance_logs (gym_id, local_date, local_hour);
CREATE INDEX idx_attendance_member ON attendance_logs (gym_id, member_id, checked_in_at DESC);

-- ----------------------------------------------------------------------------
-- 7. WHATSAPP AUTOMATION, RATE-LIMITED QUEUE & TASKS
-- ----------------------------------------------------------------------------
CREATE TABLE whatsapp_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id UUID REFERENCES members(id) ON DELETE SET NULL,
  phone TEXT NOT NULL,
  direction wa_direction NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'TEXT', -- TEXT | TEMPLATE | INTERACTIVE
  template_name TEXT,
  body TEXT NOT NULL,
  meta_message_id TEXT UNIQUE,
  delivery_status wa_delivery_status NOT NULL DEFAULT 'QUEUED',
  reminder_stage TEXT, -- T_15 | T_7 | T_3 | T_0 | DAILY_HISAAB | LEAD_AUTOREPLY | PAYMENT_RECEIPT
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  error_message TEXT,
  is_demo_record BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_wa_gym_phone_recent ON whatsapp_messages (gym_id, phone, created_at DESC);
CREATE INDEX idx_wa_outbound_queue ON whatsapp_messages (delivery_status, scheduled_for) WHERE delivery_status = 'QUEUED';

-- Prevent duplicate reminder sends for same member, stage, and plan_end_date
CREATE TABLE reminder_dispatch_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  plan_end_date DATE NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('T_15', 'T_7', 'T_3', 'T_0')),
  dispatched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (gym_id, member_id, plan_end_date, stage)
);

-- ----------------------------------------------------------------------------
-- 8. WEBHOOK IDEMPOTENCY & IMMUTABLE AUDIT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE processed_webhooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL CHECK (provider IN ('RAZORPAY', 'WHATSAPP')),
  event_id TEXT NOT NULL,
  gym_id UUID REFERENCES gyms(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, event_id)
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id UUID NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  actor_role app_role,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_gym_created ON audit_logs (gym_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 9. SECURITY TRIGGERS (PREVENT TAMPERING / HARD DELETE OF FINANCIAL RECORDS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

CREATE OR REPLACE FUNCTION protect_verified_payments()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_demo_record = TRUE AND current_setting('app.allow_demo_wipe', true) = 'on' THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Payment records cannot be deleted. Issue a VOID or REFUND with a mandatory reason.';
  END IF;

  IF OLD.status = 'VERIFIED' THEN
    IF NEW.amount_paise <> OLD.amount_paise
       OR NEW.method <> OLD.method
       OR NEW.utr_number IS DISTINCT FROM OLD.utr_number
       OR NEW.invoice_id <> OLD.invoice_id THEN
      RAISE EXCEPTION 'Verified payment amounts, methods, and UTRs are immutable.';
    END IF;
    IF NEW.status NOT IN ('VERIFIED', 'VOIDED', 'REFUNDED') THEN
      RAISE EXCEPTION 'Invalid payment status transition from VERIFIED to %', NEW.status;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_payments_anti_tamper
  BEFORE UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION protect_verified_payments();

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_gyms_updated_at BEFORE UPDATE ON gyms FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_members_updated_at BEFORE UPDATE ON members FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_invoices_updated_at BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 10. ROW-LEVEL SECURITY (RLS) HELPERS & POLICIES
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_user_gym_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT gym_id FROM public.profiles WHERE id = auth.uid();
$$;

ALTER TABLE gyms ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminder_dispatch_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE processed_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Gyms policies
CREATE POLICY gyms_select ON gyms FOR SELECT USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR id = public.current_user_gym_id()
);
CREATE POLICY gyms_insert_super_admin ON gyms FOR INSERT WITH CHECK (
  public.current_user_role() = 'SUPER_ADMIN'
);
CREATE POLICY gyms_update_owner_or_super ON gyms FOR UPDATE USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR (public.current_user_role() = 'GYM_OWNER' AND id = public.current_user_gym_id())
);

-- Profiles policies
CREATE POLICY profiles_select ON profiles FOR SELECT USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR id = auth.uid()
  OR (public.current_user_role() = 'GYM_OWNER' AND gym_id = public.current_user_gym_id())
);
CREATE POLICY profiles_manage ON profiles FOR ALL USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR (public.current_user_role() = 'GYM_OWNER' AND gym_id = public.current_user_gym_id() AND role = 'GYM_STAFF')
);

-- Macro pattern for gym-scoped tenant tables
CREATE POLICY plans_tenant_isolation ON membership_plans FOR ALL USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
) WITH CHECK (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
);

CREATE POLICY members_tenant_isolation ON members FOR ALL USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
) WITH CHECK (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
);

CREATE POLICY invoices_tenant_isolation ON invoices FOR ALL USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
) WITH CHECK (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
);

CREATE POLICY payments_select_insert ON payments FOR SELECT USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
);
CREATE POLICY payments_insert ON payments FOR INSERT WITH CHECK (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
);
CREATE POLICY payments_update_void_only ON payments FOR UPDATE USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
);

CREATE POLICY attendance_tenant_isolation ON attendance_logs FOR ALL USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
) WITH CHECK (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
);

CREATE POLICY whatsapp_tenant_isolation ON whatsapp_messages FOR ALL USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
) WITH CHECK (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
);

CREATE POLICY reminders_tenant_isolation ON reminder_dispatch_log FOR ALL USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
);

CREATE POLICY webhooks_super_admin_only ON processed_webhooks FOR ALL USING (
  public.current_user_role() = 'SUPER_ADMIN'
);

CREATE POLICY audit_logs_select ON audit_logs FOR SELECT USING (
  public.current_user_role() = 'SUPER_ADMIN'
  OR (public.current_user_role() = 'GYM_OWNER' AND gym_id = public.current_user_gym_id())
);
CREATE POLICY audit_logs_insert ON audit_logs FOR INSERT WITH CHECK (
  public.current_user_role() = 'SUPER_ADMIN'
  OR gym_id = public.current_user_gym_id()
);

-- ----------------------------------------------------------------------------
-- 11. ATOMIC DOMAIN FUNCTIONS (CALENDAR MATH, DEMO RESET, IDEMPOTENT WEBHOOK)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION reset_demo_data(p_gym_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_deleted_payments INTEGER;
  v_deleted_invoices INTEGER;
  v_deleted_attendance INTEGER;
  v_deleted_wa INTEGER;
  v_deleted_members INTEGER;
BEGIN
  DELETE FROM attendance_logs WHERE gym_id = p_gym_id AND is_demo_record = TRUE;
  GET DIAGNOSTICS v_deleted_attendance = ROW_COUNT;

  DELETE FROM whatsapp_messages WHERE gym_id = p_gym_id AND is_demo_record = TRUE;
  GET DIAGNOSTICS v_deleted_wa = ROW_COUNT;

  -- Allow deletion strictly of demo records within this transaction
  PERFORM set_config('app.allow_demo_wipe', 'on', true);
  DELETE FROM payments WHERE gym_id = p_gym_id AND is_demo_record = TRUE;
  GET DIAGNOSTICS v_deleted_payments = ROW_COUNT;
  PERFORM set_config('app.allow_demo_wipe', 'off', true);

  DELETE FROM invoices WHERE gym_id = p_gym_id AND is_demo_record = TRUE;
  GET DIAGNOSTICS v_deleted_invoices = ROW_COUNT;

  DELETE FROM members WHERE gym_id = p_gym_id AND is_demo_record = TRUE;
  GET DIAGNOSTICS v_deleted_members = ROW_COUNT;

  UPDATE gyms SET is_demo_mode = FALSE WHERE id = p_gym_id;

  INSERT INTO audit_logs (gym_id, action, entity_type, entity_id, reason, metadata)
  VALUES (
    p_gym_id,
    'RESET_DEMO_DATA',
    'GYM',
    p_gym_id,
    'Clean wipe of pre-seeded demo data for live onboarding',
    jsonb_build_object(
      'members', v_deleted_members,
      'invoices', v_deleted_invoices,
      'payments', v_deleted_payments,
      'attendance', v_deleted_attendance,
      'whatsapp', v_deleted_wa
    )
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'deleted_members', v_deleted_members,
    'deleted_invoices', v_deleted_invoices,
    'deleted_payments', v_deleted_payments,
    'deleted_attendance', v_deleted_attendance
  );
END;
$$;
