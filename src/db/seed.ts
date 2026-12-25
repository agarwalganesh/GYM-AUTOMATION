import crypto from "crypto";
import type {
  AttendanceLog,
  AuditLog,
  Gym,
  Invoice,
  Member,
  MembershipPlan,
  Payment,
  WhatsAppMessage,
} from "@/types/domain";
import { addCalendarDays, getLocalDateString, getLocalHour } from "@/lib/dates";
import { calculatePlanBilling } from "@/lib/currency";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export interface SeedBundle {
  plans: MembershipPlan[];
  members: Member[];
  invoices: Invoice[];
  payments: Payment[];
  attendanceLogs: AttendanceLog[];
  whatsappMessages: WhatsAppMessage[];
  auditLogs: AuditLog[];
}

export function buildDefaultIndianPlans(
  gymId: string,
  gstMode: "NONE" | "INCLUSIVE" | "EXCLUSIVE" = "NONE",
  isDemoRecord = false
): MembershipPlan[] {
  return [
    {
      id: crypto.randomUUID(),
      gymId,
      name: "Monthly",
      durationMonths: 1,
      durationDays: null,
      feePaise: 120_000, // ₹1,200
      joiningFeePaise: 50_000, // ₹500
      gstMode,
      gstPercent: 18,
      isActive: true,
      isDemoRecord,
    },
    {
      id: crypto.randomUUID(),
      gymId,
      name: "Quarterly",
      durationMonths: 3,
      durationDays: null,
      feePaise: 320_000, // ₹3,200
      joiningFeePaise: 50_000, // ₹500
      gstMode,
      gstPercent: 18,
      isActive: true,
      isDemoRecord,
    },
    {
      id: crypto.randomUUID(),
      gymId,
      name: "Half-Yearly",
      durationMonths: 6,
      durationDays: null,
      feePaise: 580_000, // ₹5,800
      joiningFeePaise: 0,
      gstMode,
      gstPercent: 18,
      isActive: true,
      isDemoRecord,
    },
    {
      id: crypto.randomUUID(),
      gymId,
      name: "Annual",
      durationMonths: 12,
      durationDays: null,
      feePaise: 999_900, // ₹9,999
      joiningFeePaise: 0,
      gstMode,
      gstPercent: 18,
      isActive: true,
      isDemoRecord,
    },
  ];
}

/**
 * Generates realistic Indian gym demo data (members, partial baaki dues,
 * rush-hour attendance history, UPI/Razorpay/Cash collections, WhatsApp leads).
 */
export function generateRealisticIndianDemoBundle(
  gym: Gym,
  existingPlans?: MembershipPlan[]
): SeedBundle {
  const now = new Date();
  const today = getLocalDateString(now, gym.timezone);
  const currentHour = getLocalHour(now, gym.timezone);
  const plans =
    existingPlans && existingPlans.length > 0
      ? existingPlans
      : buildDefaultIndianPlans(gym.id, gym.gstin ? "INCLUSIVE" : "NONE", false);

  const monthly = plans.find((p) => p.name === "Monthly") ?? plans[0];
  const quarterly = plans.find((p) => p.name === "Quarterly") ?? plans[0];
  const halfYearly = plans.find((p) => p.name === "Half-Yearly") ?? plans[0];
  const annual = plans.find((p) => p.name === "Annual") ?? plans[0];

  const demoSpecs: Array<{
    name: string;
    phone: string;
    pin: string;
    status: Member["status"];
    plan: MembershipPlan | null;
    startOffsetDays: number;
    endOffsetDays: number;
    paidPaise: number;
    method: Payment["method"];
    paidToday?: boolean;
    utr?: string;
    promisedOffsetDays?: number;
    leadSource?: string;
    leadNotes?: string;
    freezeDays?: number;
    emergencyName?: string;
    emergencyPhone?: string;
  }> = [
    {
      name: "Aarav Sharma",
      phone: "+919826011001",
      pin: "1001",
      status: "ACTIVE",
      plan: quarterly,
      startOffsetDays: -15,
      endOffsetDays: 75,
      paidPaise: 200_000, // Paid ₹2,000 of ₹3,200 -> ₹1,200 Baaki!
      method: "UPI_MANUAL",
      utr: "412345678901",
      promisedOffsetDays: -1, // Overdue promised date!
      emergencyName: "Sunita Sharma",
      emergencyPhone: "+919826099001",
    },
    {
      name: "Priya Verma",
      phone: "+919826011002",
      pin: "1002",
      status: "ACTIVE",
      plan: annual,
      startOffsetDays: 0,
      endOffsetDays: 365,
      paidPaise: annual.feePaise,
      method: "RAZORPAY",
      paidToday: true,
      emergencyName: "Rajesh Verma",
      emergencyPhone: "+919826099002",
    },
    {
      name: "Rohit Patel",
      phone: "+919826011003",
      pin: "1003",
      status: "EXPIRING_SOON",
      plan: monthly,
      startOffsetDays: -30,
      endOffsetDays: 0, // Expiring TODAY
      paidPaise: monthly.feePaise,
      method: "CASH",
    },
    {
      name: "Sneha Kulkarni",
      phone: "+919826011004",
      pin: "1004",
      status: "EXPIRING_SOON",
      plan: quarterly,
      startOffsetDays: -87,
      endOffsetDays: 3, // T-3 expiring
      paidPaise: quarterly.feePaise,
      method: "UPI_MANUAL",
      utr: "412345678904",
    },
    {
      name: "Vikram Rathore",
      phone: "+919826011005",
      pin: "1005",
      status: "ACTIVE",
      plan: halfYearly,
      startOffsetDays: 0,
      endOffsetDays: 180,
      paidPaise: 300_000, // Paid ₹3,000 today in cash, ₹2,800 baaki
      method: "CASH",
      paidToday: true,
      promisedOffsetDays: 5,
    },
    {
      name: "Ananya Nair",
      phone: "+919826011006",
      pin: "1006",
      status: "ACTIVE",
      plan: quarterly,
      startOffsetDays: 0,
      endOffsetDays: 90,
      paidPaise: quarterly.feePaise,
      method: "UPI_MANUAL",
      paidToday: true,
      utr: "412345678906",
    },
    {
      name: "Kabir Khan",
      phone: "+919826011007",
      pin: "1007",
      status: "EXPIRED",
      plan: monthly,
      startOffsetDays: -36,
      endOffsetDays: -6,
      paidPaise: 80_000, // ₹400 still due + expired
      method: "CASH",
      promisedOffsetDays: -2,
    },
    {
      name: "Pooja Deshmukh",
      phone: "+919826011008",
      pin: "1008",
      status: "FROZEN",
      plan: halfYearly,
      startOffsetDays: -45,
      endOffsetDays: 135,
      paidPaise: halfYearly.feePaise,
      method: "RAZORPAY",
      freezeDays: 14,
    },
    {
      name: "Arjun Tiwari",
      phone: "+919826011009",
      pin: "1009",
      status: "ACTIVE",
      plan: monthly,
      startOffsetDays: -12,
      endOffsetDays: 18,
      paidPaise: monthly.feePaise,
      method: "UPI_MANUAL",
      utr: "412345678909",
    },
    {
      name: "Neha Joshi",
      phone: "+919826011010",
      pin: "1010",
      status: "EXPIRING_SOON",
      plan: monthly,
      startOffsetDays: -23,
      endOffsetDays: 7, // T-7 expiring
      paidPaise: monthly.feePaise,
      method: "CASH",
    },
    {
      name: "Siddharth Mehta",
      phone: "+919826011011",
      pin: "1011",
      status: "LEAD",
      plan: null,
      startOffsetDays: 0,
      endOffsetDays: 0,
      paidPaise: 0,
      method: "CASH",
      leadSource: "WHATSAPP_BOT",
      leadNotes: "Asked about Quarterly plan + evening batch timings. Interested in trial today 6 PM.",
    },
    {
      name: "Riya Saxena",
      phone: "+919826011012",
      pin: "1012",
      status: "LEAD",
      plan: null,
      startOffsetDays: 0,
      endOffsetDays: 0,
      paidPaise: 0,
      method: "CASH",
      leadSource: "WALK_IN",
      leadNotes: "Hot lead — offered ₹500 joining fee waiver if joined by weekend.",
    },
    {
      name: "Manish Yadav",
      phone: "+919826011013",
      pin: "1013",
      status: "ACTIVE",
      plan: annual,
      startOffsetDays: -40,
      endOffsetDays: 325,
      paidPaise: annual.feePaise,
      method: "RAZORPAY",
    },
    {
      name: "Tanvi Gupta",
      phone: "+919826011014",
      pin: "1014",
      status: "ACTIVE",
      plan: quarterly,
      startOffsetDays: -10,
      endOffsetDays: 80,
      paidPaise: quarterly.feePaise,
      method: "UPI_MANUAL",
      utr: "412345678914",
    },
  ];

  const members: Member[] = [];
  const invoices: Invoice[] = [];
  const payments: Payment[] = [];
  const attendanceLogs: AttendanceLog[] = [];
  const whatsappMessages: WhatsAppMessage[] = [];

  demoSpecs.forEach((spec, idx) => {
    const memberId = crypto.randomUUID();
    const startDate = spec.plan ? addCalendarDays(today, spec.startOffsetDays) : null;
    const endDate = spec.plan ? addCalendarDays(today, spec.endOffsetDays) : null;
    const promisedDueDate =
      spec.promisedOffsetDays !== undefined
        ? addCalendarDays(today, spec.promisedOffsetDays)
        : null;

    let stillDuePaise = 0;

    if (spec.plan) {
      const billing = calculatePlanBilling({
        planFeePaise: spec.plan.feePaise,
        joiningFeePaise: 0,
        gstMode: spec.plan.gstMode,
        gstPercent: spec.plan.gstPercent,
      });
      const paid = Math.min(spec.paidPaise, billing.totalAmountPaise);
      stillDuePaise = Math.max(0, billing.totalAmountPaise - paid);
      const invId = crypto.randomUUID();
      const createdIso = spec.paidToday
        ? now.toISOString()
        : new Date(now.getTime() - (idx + 2) * 86_400_000).toISOString();

      invoices.push({
        id: invId,
        gymId: gym.id,
        memberId,
        planId: spec.plan.id,
        invoiceNumber: `INV-${today.replace(/-/g, "")}-${String(idx + 1).padStart(3, "0")}`,
        baseFeePaise: billing.baseFeePaise,
        joiningFeePaise: billing.joiningFeePaise,
        gstMode: spec.plan.gstMode,
        gstAmountPaise: billing.gstAmountPaise,
        totalAmountPaise: billing.totalAmountPaise,
        paidAmountPaise: paid,
        stillDuePaise,
        promisedDueDate,
        coverageStartDate: startDate,
        coverageEndDate: endDate,
        status: stillDuePaise === 0 ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID",
        razorpayPaymentLinkId:
          spec.method === "RAZORPAY" ? `plink_demo_${idx + 1}` : null,
        razorpayPaymentLinkUrl:
          spec.method === "RAZORPAY"
            ? `https://rzp.io/i/demo_${idx + 1}`
            : null,
        isDemoRecord: true,
        createdAt: createdIso,
      });

      if (paid > 0) {
        payments.push({
          id: crypto.randomUUID(),
          gymId: gym.id,
          invoiceId: invId,
          memberId,
          memberName: spec.name,
          amountPaise: paid,
          method: spec.method,
          status: "VERIFIED",
          utrNumber: spec.method === "UPI_MANUAL" ? spec.utr ?? `4123456789${String(idx).padStart(2, "0")}` : null,
          razorpayPaymentId:
            spec.method === "RAZORPAY" ? `pay_demo_${idx + 100}` : null,
          receiptNumber: `RCPT-${today.replace(/-/g, "")}-${String(idx + 1).padStart(3, "0")}`,
          verifiedAt: createdIso,
          isDemoRecord: true,
        });
      }
    }

    members.push({
      id: memberId,
      gymId: gym.id,
      fullName: spec.name,
      phone: spec.phone,
      checkinPin: spec.pin,
      emergencyContactName: spec.emergencyName ?? null,
      emergencyContactPhone: spec.emergencyPhone ?? null,
      joinedDate: startDate ?? today,
      currentPlanId: spec.plan?.id ?? null,
      planName: spec.plan?.name ?? null,
      planStartDate: startDate,
      planEndDate: endDate,
      status: spec.status,
      preFreezeStatus: spec.status === "FROZEN" ? "ACTIVE" : null,
      frozenAt: spec.status === "FROZEN" ? now.toISOString() : null,
      freezeDaysRequested: spec.freezeDays ?? null,
      freezeReason: spec.status === "FROZEN" ? "Outstation travel (14 days)" : null,
      leadSource: spec.leadSource ?? null,
      leadNotes: spec.leadNotes ?? null,
      promisedDueDate,
      stillDuePaise,
      isDemoRecord: true,
      createdAt: now.toISOString(),
    });
  });

  // Historical 7-day Rush Hour distribution + Today's check-ins
  const activeMembers = members.filter((m) => m.status !== "LEAD");
  const rushHours = [6, 7, 8, 9, 13, 16, 17, 18, 19, 20];
  const historicalWeights: Record<number, number> = {
    6: 4,
    7: 6,
    8: 5,
    9: 3,
    13: 2,
    16: 2,
    17: 4,
    18: 6,
    19: 5,
    20: 3,
  };

  for (let dayOffset = 1; dayOffset <= 7; dayOffset++) {
    const histDate = addCalendarDays(today, -dayOffset);
    for (const h of rushHours) {
      const count = historicalWeights[h] ?? 2;
      for (let c = 0; c < count; c++) {
        const m = activeMembers[(dayOffset + h + c) % activeMembers.length];
        attendanceLogs.push({
          id: crypto.randomUUID(),
          gymId: gym.id,
          memberId: m.id,
          clientEventId: crypto.randomUUID(),
          checkedInAt: `${histDate}T${String(h).padStart(2, "0")}:15:00+05:30`,
          localDate: histDate,
          localHour: h,
          source: "QR_KIOSK",
          alertFlag: "NONE",
          isDemoRecord: true,
        });
      }
    }
  }

  // Today's check-ins up to current local hour (or morning baseline if after midnight)
  const todayHours = rushHours.filter((h) => h <= Math.max(currentHour, 9));
  todayHours.forEach((h, i) => {
    const count = h === 7 ? 5 : h === 6 ? 3 : h === 18 ? 4 : 2;
    for (let c = 0; c < count; c++) {
      const m = activeMembers[(i + c) % activeMembers.length];
      attendanceLogs.push({
        id: crypto.randomUUID(),
        gymId: gym.id,
        memberId: m.id,
        clientEventId: crypto.randomUUID(),
        checkedInAt: `${today}T${String(h).padStart(2, "0")}:10:00+05:30`,
        localDate: today,
        localHour: h,
        source: c % 2 === 0 ? "QR_KIOSK" : "STAFF_SCAN",
        alertFlag:
          m.status === "EXPIRED"
            ? "EXPIRED"
            : m.stillDuePaise > 0
              ? "OVERDUE_BAAKI"
              : "NONE",
        isDemoRecord: true,
      });
    }
  });

  // Sample WhatsApp bot thread for hot lead
  const hotLead = members.find((m) => m.status === "LEAD");
  if (hotLead) {
    whatsappMessages.push(
      {
        id: crypto.randomUUID(),
        gymId: gym.id,
        memberId: hotLead.id,
        phone: hotLead.phone,
        direction: "INBOUND",
        messageType: "TEXT",
        body: "Bhaiya gym fees and evening timing kya hai?",
        deliveryStatus: "DELIVERED",
        isDemoRecord: true,
        createdAt: new Date(now.getTime() - 35 * 60_000).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        gymId: gym.id,
        memberId: hotLead.id,
        phone: hotLead.phone,
        direction: "OUTBOUND",
        messageType: "TEXT",
        body: `Namaste! Welcome to *${gym.name}* (${gym.city}). Monthly: ₹1,200, Quarterly: ₹3,200...`,
        deliveryStatus: "READ",
        reminderStage: "LEAD_AUTOREPLY",
        isDemoRecord: true,
        createdAt: new Date(now.getTime() - 34 * 60_000).toISOString(),
      }
    );
  }

  const auditLogs: AuditLog[] = [
    {
      id: crypto.randomUUID(),
      gymId: gym.id,
      actorRole: "SUPER_ADMIN",
      action: "DEMO_DATA_SEEDED",
      entityType: "GYM",
      entityId: gym.id,
      reason: "Pre-filled realistic Indian gym dataset for owner pitch",
      metadata: { membersCount: members.length, paymentsCount: payments.length },
      createdAt: now.toISOString(),
    },
  ];

  return {
    plans,
    members,
    invoices,
    payments,
    attendanceLogs,
    whatsappMessages,
    auditLogs,
  };
}

/**
 * Cleanly wipes all pre-seeded demo data for a gym (isDemoRecord = true)
 * when converting from pitch/demo mode to live production onboarding.
 */
export async function resetDemoDataInSupabase(gymId: string) {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    throw new Error("Supabase service role not configured");
  }
  const { data, error } = await supabase.rpc("reset_demo_data", {
    p_gym_id: gymId,
  });
  if (error) throw error;
  return data;
}

// CLI execution: `npm run seed`
async function runCliSeed() {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    console.log(
      "[VyayamOS Seed] No Supabase credentials detected in env. In-app demo store seeds automatically on boot."
    );
    return;
  }

  const demoSlug = "iron-temple-bhopal";
  const { data: existing } = await supabase
    .from("gyms")
    .select("*")
    .eq("slug", demoSlug)
    .maybeSingle();

  let gymId = existing?.id as string | undefined;
  if (!gymId) {
    const { data: created, error } = await supabase
      .from("gyms")
      .insert({
        name: "Iron Temple Fitness",
        slug: demoSlug,
        city: "Bhopal",
        country: "India",
        full_address: "B-14, MP Nagar Zone 2, Bhopal, MP 462011",
        owner_name: "Rajveer Singh",
        owner_phone: "+919826000001",
        owner_email: "rajveer@irontemple.in",
        upi_id: "irontemple@okicici",
        upi_payee_name: "Iron Temple Fitness",
        is_demo_mode: true,
      })
      .select()
      .single();
    if (error) throw error;
    gymId = created.id;
  }

  const gym: Gym = {
    id: gymId!,
    name: "Iron Temple Fitness",
    slug: demoSlug,
    city: "Bhopal",
    country: "India",
    fullAddress: "B-14, MP Nagar Zone 2, Bhopal, MP 462011",
    timezone: "Asia/Kolkata",
    upiId: "irontemple@okicici",
    upiPayeeName: "Iron Temple Fitness",
    ownerName: "Rajveer Singh",
    ownerPhone: "+919826000001",
    openingHours: "5:30 AM - 10:30 PM",
    isDemoMode: true,
    waApiCredits: 1000,
    createdAt: new Date().toISOString(),
  };

  const bundle = generateRealisticIndianDemoBundle(gym);

  await supabase.from("membership_plans").upsert(
    bundle.plans.map((p) => ({
      id: p.id,
      gym_id: p.gymId,
      name: p.name,
      duration_months: p.durationMonths,
      duration_days: p.durationDays,
      fee_paise: p.feePaise,
      joining_fee_paise: p.joiningFeePaise,
      gst_mode: p.gstMode,
      gst_percent: p.gstPercent,
      is_active: p.isActive,
      is_demo_record: p.isDemoRecord,
    })),
    { onConflict: "gym_id,name" }
  );

  await supabase.from("members").upsert(
    bundle.members.map((m) => ({
      id: m.id,
      gym_id: m.gymId,
      full_name: m.fullName,
      phone: m.phone,
      checkin_pin: m.checkinPin,
      joined_date: m.joinedDate,
      current_plan_id: m.currentPlanId,
      plan_start_date: m.planStartDate,
      plan_end_date: m.planEndDate,
      status: m.status,
      lead_source: m.leadSource,
      lead_notes: m.leadNotes,
      promised_due_date: m.promisedDueDate,
      is_demo_record: true,
    })),
    { onConflict: "gym_id,phone" }
  );

  console.log(`[VyayamOS Seed] Seeded gym ${demoSlug} (${gymId}) successfully.`);
}

if (
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith("seed.ts")
) {
  runCliSeed().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
