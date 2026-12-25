-- ============================================================================
-- VyayamOS: Atomic RPCs (Idempotent Webhooks, Void/Audit) & pg_cron Schedules
-- ============================================================================

CREATE OR REPLACE FUNCTION void_payment_with_audit(
  p_gym_id UUID,
  p_payment_id UUID,
  p_actor_id UUID,
  p_actor_role app_role,
  p_new_status payment_status,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_payment payments%ROWTYPE;
BEGIN
  IF p_new_status NOT IN ('VOIDED', 'REFUNDED') THEN
    RAISE EXCEPTION 'Status must be VOIDED or REFUNDED';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'A mandatory reason (min 5 chars) is required to void or refund a payment';
  END IF;

  SELECT * INTO v_payment
  FROM payments
  WHERE id = p_payment_id AND gym_id = p_gym_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found for this gym';
  END IF;

  IF v_payment.status <> 'VERIFIED' THEN
    RAISE EXCEPTION 'Only VERIFIED payments can be voided/refunded (current: %)', v_payment.status;
  END IF;

  UPDATE payments
  SET status = p_new_status,
      voided_by = p_actor_id,
      voided_at = NOW(),
      void_reason = trim(p_reason)
  WHERE id = p_payment_id;

  UPDATE invoices
  SET paid_amount_paise = GREATEST(paid_amount_paise - v_payment.amount_paise, 0),
      status = CASE
        WHEN GREATEST(paid_amount_paise - v_payment.amount_paise, 0) = 0 THEN 'UNPAID'::invoice_status
        WHEN GREATEST(paid_amount_paise - v_payment.amount_paise, 0) < total_amount_paise THEN 'PARTIAL'::invoice_status
        ELSE 'PAID'::invoice_status
      END
  WHERE id = v_payment.invoice_id;

  INSERT INTO audit_logs (gym_id, actor_id, actor_role, action, entity_type, entity_id, reason, metadata)
  VALUES (
    p_gym_id,
    p_actor_id,
    p_actor_role,
    'PAYMENT_' || p_new_status::TEXT,
    'PAYMENT',
    p_payment_id,
    trim(p_reason),
    jsonb_build_object(
      'amount_paise', v_payment.amount_paise,
      'method', v_payment.method,
      'utr_number', v_payment.utr_number,
      'invoice_id', v_payment.invoice_id
    )
  );

  RETURN jsonb_build_object('ok', TRUE, 'payment_id', p_payment_id, 'status', p_new_status);
END;
$$;

-- Idempotent Razorpay webhook processor inside a single DB transaction
CREATE OR REPLACE FUNCTION process_razorpay_payment_captured(
  p_event_id TEXT,
  p_payload_hash TEXT,
  p_razorpay_payment_id TEXT,
  p_razorpay_order_id TEXT,
  p_payment_link_id TEXT,
  p_amount_paise INTEGER,
  p_new_plan_start DATE,
  p_new_plan_end DATE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_invoice invoices%ROWTYPE;
  v_receipt_no TEXT;
BEGIN
  BEGIN
    INSERT INTO processed_webhooks (provider, event_id, event_type, payload_hash)
    VALUES ('RAZORPAY', p_event_id, 'payment.captured', p_payload_hash);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', TRUE, 'duplicate', TRUE);
  END;

  SELECT * INTO v_invoice
  FROM invoices
  WHERE razorpay_payment_link_id = p_payment_link_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'invoice_not_found');
  END IF;

  UPDATE processed_webhooks SET gym_id = v_invoice.gym_id WHERE provider = 'RAZORPAY' AND event_id = p_event_id;

  v_receipt_no := 'RCPT-' || to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 6);

  INSERT INTO payments (
    gym_id, invoice_id, member_id, amount_paise, method, status,
    razorpay_payment_id, razorpay_order_id, receipt_number
  ) VALUES (
    v_invoice.gym_id, v_invoice.id, v_invoice.member_id, p_amount_paise, 'RAZORPAY', 'VERIFIED',
    p_razorpay_payment_id, p_razorpay_order_id, v_receipt_no
  );

  UPDATE invoices
  SET paid_amount_paise = paid_amount_paise + p_amount_paise,
      status = CASE
        WHEN paid_amount_paise + p_amount_paise >= total_amount_paise THEN 'PAID'::invoice_status
        ELSE 'PARTIAL'::invoice_status
      END
  WHERE id = v_invoice.id;

  UPDATE members
  SET status = 'ACTIVE',
      plan_start_date = COALESCE(p_new_plan_start, plan_start_date),
      plan_end_date = COALESCE(p_new_plan_end, plan_end_date)
  WHERE id = v_invoice.member_id;

  INSERT INTO audit_logs (gym_id, action, entity_type, entity_id, reason, metadata)
  VALUES (
    v_invoice.gym_id,
    'RAZORPAY_PAYMENT_CAPTURED',
    'INVOICE',
    v_invoice.id,
    'Automated webhook payment capture',
    jsonb_build_object('razorpay_payment_id', p_razorpay_payment_id, 'amount_paise', p_amount_paise)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'duplicate', FALSE,
    'gym_id', v_invoice.gym_id,
    'member_id', v_invoice.member_id,
    'receipt_number', v_receipt_no
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- pg_cron schedules (Enable pg_cron & pg_net extensions in Supabase Dashboard)
-- ----------------------------------------------------------------------------
-- 10:00 AM IST = 04:30 UTC: Renewal reminders (T-15, T-7, T-3, T-0)
-- SELECT cron.schedule(
--   'vyayamos-daily-reminders',
--   '30 4 * * *',
--   $$ SELECT net.http_post(
--        url := current_setting('app.base_url') || '/api/cron/reminders',
--        headers := jsonb_build_object('Authorization', 'Bearer ' || current_setting('app.cron_secret'))
--      ); $$
-- );
--
-- 09:00 PM IST = 15:30 UTC: Daily Hisaab WhatsApp Summary
-- SELECT cron.schedule(
--   'vyayamos-daily-hisaab',
--   '30 15 * * *',
--   $$ SELECT net.http_post(
--        url := current_setting('app.base_url') || '/api/cron/daily-summary',
--        headers := jsonb_build_object('Authorization', 'Bearer ' || current_setting('app.cron_secret'))
--      ); $$
-- );
