-- ============================================================================
-- VyayamOS: Production Upgrade Migration (0002_rls_and_cron_guards.sql)
-- Adds:
--   1. gym_users RBAC mapping table (auth.users <-> gyms <-> role)
--   2. payments.external_ref_id UNIQUE constraint (Razorpay / 12-digit UTR)
--   3. members.last_reminder_date & whatsapp_opt_in for idempotent cloud cron
--   4. Hardened multi-tenant RLS policies scoped by gym_users & gym_id
-- ============================================================================

-- 1. gym_users RBAC mapping table
CREATE TABLE IF NOT EXISTS gym_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  gym_id UUID REFERENCES gyms(id) ON DELETE CASCADE,
  role app_role NOT NULL DEFAULT 'GYM_STAFF',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_gym_users_role_scope CHECK (
    (role = 'SUPER_ADMIN' AND gym_id IS NULL)
    OR (role IN ('GYM_OWNER', 'GYM_STAFF') AND gym_id IS NOT NULL)
  ),
  UNIQUE (user_id, gym_id)
);

CREATE INDEX IF NOT EXISTS idx_gym_users_user_id ON gym_users (user_id);
CREATE INDEX IF NOT EXISTS idx_gym_users_gym_id ON gym_users (gym_id);

-- 2. Additive columns for idempotent cron reminders & external payment deduplication
ALTER TABLE members
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS last_reminder_date DATE;

CREATE INDEX IF NOT EXISTS idx_members_reminder_scan
  ON members (status, whatsapp_opt_in, plan_end_date, last_reminder_date)
  WHERE plan_end_date IS NOT NULL;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS external_ref_id TEXT;

-- Enforce global uniqueness on external_ref_id (Razorpay payment_id/link_id or 12-digit UTR)
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_external_ref_unique
  ON payments (external_ref_id)
  WHERE external_ref_id IS NOT NULL AND status <> 'VOIDED';

-- 3. Multi-tenant RLS helper functions backed by gym_users
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.gym_users
    WHERE user_id = auth.uid()
      AND role = 'SUPER_ADMIN'
      AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.user_has_gym_access(p_gym_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin() OR EXISTS (
    SELECT 1 FROM public.gym_users
    WHERE user_id = auth.uid()
      AND gym_id = p_gym_id
      AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.user_gym_role(p_gym_id UUID)
RETURNS app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.gym_users
  WHERE user_id = auth.uid()
    AND (gym_id = p_gym_id OR role = 'SUPER_ADMIN')
    AND is_active = TRUE
  ORDER BY CASE role
    WHEN 'SUPER_ADMIN' THEN 1
    WHEN 'GYM_OWNER' THEN 2
    ELSE 3
  END
  LIMIT 1;
$$;

-- 4. RLS on gym_users
ALTER TABLE gym_users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS gym_users_select ON gym_users;
CREATE POLICY gym_users_select ON gym_users FOR SELECT USING (
  public.is_super_admin()
  OR user_id = auth.uid()
  OR (gym_id IS NOT NULL AND public.user_gym_role(gym_id) = 'GYM_OWNER')
);

DROP POLICY IF EXISTS gym_users_manage ON gym_users;
CREATE POLICY gym_users_manage ON gym_users FOR ALL USING (
  public.is_super_admin()
  OR (gym_id IS NOT NULL AND public.user_gym_role(gym_id) = 'GYM_OWNER' AND role = 'GYM_STAFF')
) WITH CHECK (
  public.is_super_admin()
  OR (gym_id IS NOT NULL AND public.user_gym_role(gym_id) = 'GYM_OWNER' AND role = 'GYM_STAFF')
);

-- 5. Strengthen tenant isolation policies via gym_users
DROP POLICY IF EXISTS gyms_select_v2 ON gyms;
CREATE POLICY gyms_select_v2 ON gyms FOR SELECT USING (
  public.user_has_gym_access(id)
);

DROP POLICY IF EXISTS members_isolation_v2 ON members;
CREATE POLICY members_isolation_v2 ON members FOR ALL USING (
  public.user_has_gym_access(gym_id)
) WITH CHECK (
  public.user_has_gym_access(gym_id)
);

DROP POLICY IF EXISTS payments_isolation_v2 ON payments;
CREATE POLICY payments_isolation_v2 ON payments FOR SELECT USING (
  public.user_has_gym_access(gym_id)
);

DROP POLICY IF EXISTS payments_void_owner_only ON payments;
CREATE POLICY payments_void_owner_only ON payments FOR UPDATE USING (
  public.user_gym_role(gym_id) IN ('SUPER_ADMIN', 'GYM_OWNER')
);

DROP POLICY IF EXISTS audit_logs_select_v2 ON audit_logs;
CREATE POLICY audit_logs_select_v2 ON audit_logs FOR SELECT USING (
  public.user_gym_role(gym_id) IN ('SUPER_ADMIN', 'GYM_OWNER')
);
