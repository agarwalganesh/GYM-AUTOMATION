import { createSupabaseAdminClient, isSupabaseAdminConfigured } from "@/lib/supabase/server";
import { computeRenewalWindow, diffDays, getLocalDateString } from "@/lib/dates";
import type { Gym } from "@/types/domain";

export interface SupabaseDueMemberRow {
  id: string;
  gym_id: string;
  full_name: string;
  phone: string;
  plan_end_date: string;
  last_reminder_date: string | null;
  whatsapp_opt_in: boolean;
  status: string;
}

export interface SupabaseDailyHisaab {
  gymId: string;
  gymSlug: string;
  gymName: string;
  ownerName: string;
  ownerPhone: string;
  localDate: string;
  cashPaise: number;
  upiPaise: number;
  razorpayPaise: number;
  totalCollectedPaise: number;
  pendingBaakiPaise: number;
  checkInsCount: number;
  newLeadsCount: number;
}

export function isPersistentStoreEnabled(): boolean {
  return isSupabaseAdminConfigured();
}

function mapGymRow(row: Record<string, unknown>): Gym {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    city: String(row.city ?? ""),
    country: String(row.country ?? "India"),
    fullAddress: String(row.full_address ?? ""),
    timezone: String(row.timezone ?? "Asia/Kolkata"),
    gstin: (row.gstin as string | null) ?? null,
    upiId: (row.upi_id as string | null) ?? null,
    upiPayeeName: (row.upi_payee_name as string | null) ?? null,
    ownerName: String(row.owner_name ?? ""),
    ownerPhone: String(row.owner_phone ?? ""),
    ownerEmail: (row.owner_email as string | null) ?? null,
    openingHours: String(row.opening_hours ?? "5:30 AM - 10:30 PM"),
    isDemoMode: Boolean(row.is_demo_mode),
    waApiCredits: Number(row.wa_api_credits ?? 1000),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

export async function getActiveGymsFromSupabase(): Promise<Gym[]> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) return [];

  const { data, error } = await supabase.from("gyms").select("*");
  if (error || !data) return [];
  return data.map((row) => mapGymRow(row as Record<string, unknown>));
}

export async function getGymBySlugFromSupabase(slug: string): Promise<Gym | null> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("gyms")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (error || !data) return null;
  return mapGymRow(data as Record<string, unknown>);
}

/**
 * Fetches members across a gym expiring in [3, 0] days (Asia/Kolkata)
 * who have opted into WhatsApp and have NOT been reminded today.
 */
export async function getDueMembersForMorningCron(
  gym: Gym,
  todayLocal: string
): Promise<Array<SupabaseDueMemberRow & { daysLeft: number }>> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("members")
    .select("id, gym_id, full_name, phone, plan_end_date, last_reminder_date, whatsapp_opt_in, status")
    .eq("gym_id", gym.id)
    .eq("whatsapp_opt_in", true)
    .in("status", ["ACTIVE", "EXPIRING_SOON"])
    .not("plan_end_date", "is", null);

  if (error || !data) return [];

  return (data as SupabaseDueMemberRow[])
    .filter((m) => m.last_reminder_date !== todayLocal)
    .map((m) => ({ ...m, daysLeft: diffDays(todayLocal, m.plan_end_date) }))
    .filter((m) => m.daysLeft >= 0 && m.daysLeft <= 3);
}

export async function markMemberRemindedInSupabase(
  memberId: string,
  todayLocal: string
): Promise<void> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) return;

  await supabase
    .from("members")
    .update({ last_reminder_date: todayLocal })
    .eq("id", memberId);
}

export async function logWhatsAppMessageInSupabase(entry: {
  gymId: string;
  memberId?: string | null;
  phone: string;
  direction: "INBOUND" | "OUTBOUND";
  messageType: "TEXT" | "TEMPLATE" | "IMAGE";
  body: string;
  metaMessageId?: string;
  deliveryStatus: string;
  reminderStage?: string;
}): Promise<void> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) return;

  await supabase.from("whatsapp_messages").insert({
    gym_id: entry.gymId,
    member_id: entry.memberId ?? null,
    phone: entry.phone,
    direction: entry.direction,
    message_type: entry.messageType,
    body: entry.body,
    meta_message_id: entry.metaMessageId ?? null,
    delivery_status: entry.deliveryStatus === "SENT" ? "SENT" : "QUEUED",
    reminder_stage: entry.reminderStage ?? null,
    sent_at: new Date().toISOString(),
  });
}

export async function getDailyHisaabFromSupabase(
  gym: Gym,
  todayLocal: string
): Promise<SupabaseDailyHisaab | null> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) return null;

  const [{ data: payments }, { data: invoices }, { data: checkins }, { data: leads }] =
    await Promise.all([
      supabase
        .from("payments")
        .select("amount_paise, method, status, verified_at")
        .eq("gym_id", gym.id)
        .eq("status", "VERIFIED"),
      supabase
        .from("invoices")
        .select("still_due_paise, status")
        .eq("gym_id", gym.id)
        .neq("status", "VOID"),
      supabase
        .from("attendance_logs")
        .select("id")
        .eq("gym_id", gym.id)
        .eq("local_date", todayLocal),
      supabase
        .from("members")
        .select("id")
        .eq("gym_id", gym.id)
        .eq("status", "LEAD")
        .eq("joined_date", todayLocal),
    ]);

  let cashPaise = 0;
  let upiPaise = 0;
  let razorpayPaise = 0;

  for (const p of payments ?? []) {
    const payDate = getLocalDateString(new Date(String(p.verified_at)), gym.timezone);
    if (payDate !== todayLocal) continue;
    const amt = Number(p.amount_paise ?? 0);
    if (p.method === "CASH") cashPaise += amt;
    if (p.method === "UPI_MANUAL") upiPaise += amt;
    if (p.method === "RAZORPAY") razorpayPaise += amt;
  }

  const pendingBaakiPaise = (invoices ?? []).reduce(
    (sum, inv) => sum + Number(inv.still_due_paise ?? 0),
    0
  );

  return {
    gymId: gym.id,
    gymSlug: gym.slug,
    gymName: gym.name,
    ownerName: gym.ownerName,
    ownerPhone: gym.ownerPhone || process.env.OWNER_WHATSAPP_NUMBER || "",
    localDate: todayLocal,
    cashPaise,
    upiPaise,
    razorpayPaise,
    totalCollectedPaise: cashPaise + upiPaise + razorpayPaise,
    pendingBaakiPaise,
    checkInsCount: (checkins ?? []).length,
    newLeadsCount: (leads ?? []).length,
  };
}

/**
 * Idempotent Razorpay webhook settlement directly against Supabase PostgreSQL.
 */
export async function processRazorpayWebhookInSupabase(params: {
  eventId: string;
  payloadHash: string;
  paymentId: string;
  orderId?: string | null;
  paymentLinkId: string;
  amountPaise: number;
  memberId?: string | null;
  gymId?: string | null;
}): Promise<{
  ok: boolean;
  duplicate: boolean;
  gymId?: string;
  memberPhone?: string;
  memberName?: string;
  receiptNumber?: string;
  newEndDate?: string | null;
  reason?: string;
}> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) return { ok: false, duplicate: false, reason: "supabase_not_configured" };

  // 1. Check external_ref_id uniqueness to prevent duplicate settlements
  const { data: existingPay } = await supabase
    .from("payments")
    .select("id")
    .or(`external_ref_id.eq.${params.paymentId},razorpay_payment_id.eq.${params.paymentId}`)
    .maybeSingle();

  if (existingPay) {
    return { ok: true, duplicate: true };
  }

  // 2. Locate invoice by paymentLinkId
  const { data: invoice } = await supabase
    .from("invoices")
    .select("id, gym_id, member_id, plan_id, total_amount_paise, paid_amount_paise")
    .eq("razorpay_payment_link_id", params.paymentLinkId)
    .maybeSingle();

  if (!invoice) {
    return { ok: false, duplicate: false, reason: "invoice_not_found" };
  }

  const [{ data: gym }, { data: member }, { data: plan }] = await Promise.all([
    supabase.from("gyms").select("id, timezone").eq("id", invoice.gym_id).single(),
    supabase
      .from("members")
      .select("id, full_name, phone, plan_end_date")
      .eq("id", invoice.member_id)
      .single(),
    invoice.plan_id
      ? supabase
          .from("membership_plans")
          .select("duration_months, duration_days")
          .eq("id", invoice.plan_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const todayLocal = getLocalDateString(
    new Date(),
    (gym?.timezone as string | undefined) ?? "Asia/Kolkata"
  );

  const cycle = plan
    ? computeRenewalWindow({
        currentEndDate: (member?.plan_end_date as string | null) ?? null,
        todayLocal,
        durationMonths: plan.duration_months as number | null,
        durationDays: plan.duration_days as number | null,
      })
    : { startDate: todayLocal, endDate: (member?.plan_end_date as string | null) ?? todayLocal };

  // 3. Call atomic PostgreSQL RPC defined in 0002_rpc_and_pgcron.sql
  const { data: rpcRes, error: rpcError } = await supabase.rpc(
    "process_razorpay_payment_captured",
    {
      p_event_id: params.eventId,
      p_payload_hash: params.payloadHash,
      p_razorpay_payment_id: params.paymentId,
      p_razorpay_order_id: params.orderId ?? null,
      p_payment_link_id: params.paymentLinkId,
      p_amount_paise: params.amountPaise,
      p_new_plan_start: cycle.startDate,
      p_new_plan_end: cycle.endDate,
    }
  );

  if (rpcError) {
    return { ok: false, duplicate: false, reason: rpcError.message };
  }

  const result = rpcRes as { ok?: boolean; duplicate?: boolean; receipt_number?: string };
  if (result.duplicate) {
    return { ok: true, duplicate: true };
  }

  // Record external_ref_id for dual unique-constraint protection
  await supabase
    .from("payments")
    .update({ external_ref_id: params.paymentId })
    .eq("razorpay_payment_id", params.paymentId);

  return {
    ok: Boolean(result.ok),
    duplicate: false,
    gymId: String(invoice.gym_id),
    memberPhone: (member?.phone as string | undefined) ?? undefined,
    memberName: (member?.full_name as string | undefined) ?? undefined,
    receiptNumber: result.receipt_number,
    newEndDate: cycle.endDate,
  };
}
