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
      joiningFeePaise: 0,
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
      feePaise: 300_000, // ₹3,000
      joiningFeePaise: 0,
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
      feePaise: 550_000, // ₹5,500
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
    // Real test member requested by owner for direct WhatsApp testing
    {
      name: "Garg",
      phone: "+919680689981",
      pin: "9981",
      status: "EXPIRING_SOON",
      plan: quarterly, // ₹3,000 Quarterly, ₹1,800 paid -> ₹1,200 Baaki due
      startOffsetDays: -87,
      endOffsetDays: 3, // T-3 expiring (triggers 3-day ultimatum!)
      paidPaise: 180_000,
      method: "UPI_MANUAL",
      utr: "968068998100",
      promisedOffsetDays: 3,
    },
    // 4 Active Members (Paid in full, regular check-ins)
    {
      name: "Aarav Sharma",
      phone: "+919826011001",
      pin: "1001",
      status: "ACTIVE",
      plan: annual,
      startOffsetDays: 0,
      endOffsetDays: 365,
      paidPaise: annual.feePaise,
      method: "RAZORPAY",
      paidToday: true,
      emergencyName: "Sunita Sharma",
      emergencyPhone: "+919826099001",
    },
    {
      name: "Priya Verma",
      phone: "+919826011002",
      pin: "1002",
      status: "ACTIVE",
      plan: quarterly,
      startOffsetDays: 0,
      endOffsetDays: 90,
      paidPaise: quarterly.feePaise,
      method: "UPI_MANUAL",
      paidToday: true,
      utr: "412345678902",
      emergencyName: "Rajesh Verma",
      emergencyPhone: "+919826099002",
    },
    {
      name: "Vikram Rathore",
      phone: "+919826011003",
      pin: "1003",
      status: "ACTIVE",
      plan: halfYearly,
      startOffsetDays: -25,
      endOffsetDays: 155,
      paidPaise: halfYearly.feePaise,
      method: "UPI_MANUAL",
      utr: "412345678903",
    },
    {
      name: "Ananya Nair",
      phone: "+919826011004",
      pin: "1004",
      status: "ACTIVE",
      plan: monthly,
      startOffsetDays: -5,
      endOffsetDays: 25,
      paidPaise: monthly.feePaise,
      method: "CASH",
    },
    // 3 Expiring Soon Members (Today & +3 days — ready for PhonePe QR WhatsApp reminder)
    {
      name: "Rohit Patel",
      phone: "+919826011005",
      pin: "1005",
      status: "EXPIRING_SOON",
      plan: monthly,
      startOffsetDays: -30,
      endOffsetDays: 0, // Expiring TODAY
      paidPaise: monthly.feePaise,
      method: "CASH",
    },
    {
      name: "Sneha Kulkarni",
      phone: "+919826011006",
      pin: "1006",
      status: "EXPIRING_SOON",
      plan: quarterly,
      startOffsetDays: -87,
      endOffsetDays: 3, // T-3 expiring
      paidPaise: quarterly.feePaise,
      method: "UPI_MANUAL",
      utr: "412345678906",
    },
    {
      name: "Arjun Tiwari",
      phone: "+919826011007",
      pin: "1007",
      status: "EXPIRING_SOON",
      plan: monthly,
      startOffsetDays: -27,
      endOffsetDays: 3, // T-3 expiring
      paidPaise: monthly.feePaise,
      method: "RAZORPAY",
    },
    // 3 Members with Pending Dues (Baaki)
    {
      name: "Kabir Khan",
      phone: "+919826011008",
      pin: "1008",
      status: "ACTIVE",
      plan: quarterly, // ₹3,000 Quarterly, ₹1,800 paid, ₹1,200 still_due
      startOffsetDays: -12,
      endOffsetDays: 78,
      paidPaise: 180_000,
      method: "UPI_MANUAL",
      utr: "412345678908",
      promisedOffsetDays: -1, // Overdue promised date
    },
    {
      name: "Pooja Deshmukh",
      phone: "+919826011009",
      pin: "1009",
      status: "ACTIVE",
      plan: halfYearly, // ₹5,500 Half-Yearly, ₹3,500 paid today in Cash -> ₹2,000 Baaki
      startOffsetDays: 0,
      endOffsetDays: 180,
      paidPaise: 350_000,
      method: "CASH",
      paidToday: true,
      promisedOffsetDays: 5,
    },
    {
      name: "Manish Yadav",
      phone: "+919826011010",
      pin: "1010",
      status: "EXPIRED",
      plan: monthly, // ₹1,200 Monthly, ₹700 paid -> ₹500 Baaki + expired
      startOffsetDays: -35,
      endOffsetDays: -5,
      paidPaise: 70_000,
      method: "CASH",
      promisedOffsetDays: -2,
    },
    // 2 Hot Leads (WhatsApp inquiries)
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
      leadNotes: "Inquired via WhatsApp about Monthly & Yearly fees + 6 PM batch.",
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
      leadSource: "WHATSAPP_BOT",
      leadNotes: "Hot lead — asked for Yearly transformation plan & PhonePe booking QR.",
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

  // Seed Owner Personal Note (You) + Sample Lead Bot thread with PhonePe QR
  whatsappMessages.push({
    id: crypto.randomUUID(),
    gymId: gym.id,
    memberId: null,
    phone: gym.ownerPhone,
    recipientRole: "OWNER",
    recipientName: `${gym.ownerName} (You)`,
    direction: "OUTBOUND",
    messageType: "TEXT",
    body: [
      `🌅 *9:00 AM Morning Briefing — ${gym.name}* (${today})`,
      `_(Owner Personal Note — You only)_`,
      ``,
      `✅ *Active Members:* ${members.filter((m) => m.status === "ACTIVE" || m.status === "EXPIRING_SOON").length}`,
      `⏳ *Expiring Soon (≤3 days):* ${members.filter((m) => m.status === "EXPIRING_SOON").length}`,
      `🧾 *Pending Baaki:* ₹${(members.reduce((s, m) => s + m.stillDuePaise, 0) / 100).toLocaleString("en-IN")}`,
      `🔥 *Hot Leads:* ${members.filter((m) => m.status === "LEAD").length}`,
    ].join("\n"),
    mediaUrl: null,
    deliveryMode: "SANDBOX",
    deliveryStatus: "SIMULATED",
    reminderStage: "MORNING_PERSONAL_NOTE",
    isDemoRecord: true,
    createdAt: new Date(now.getTime() - 60 * 60_000).toISOString(),
  });

  const hotLead = members.find((m) => m.status === "LEAD");
  if (hotLead) {
    whatsappMessages.push(
      {
        id: crypto.randomUUID(),
        gymId: gym.id,
        memberId: hotLead.id,
        phone: hotLead.phone,
        recipientRole: "LEAD",
        recipientName: hotLead.fullName,
        direction: "INBOUND",
        messageType: "TEXT",
        body: "Bhaiya monthly & yearly gym fees aur location kya hai?",
        deliveryStatus: "DELIVERED",
        isDemoRecord: true,
        createdAt: new Date(now.getTime() - 35 * 60_000).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        gymId: gym.id,
        memberId: hotLead.id,
        phone: hotLead.phone,
        recipientRole: "LEAD",
        recipientName: hotLead.fullName,
        direction: "OUTBOUND",
        messageType: "IMAGE",
        body: `Namaste ${hotLead.fullName}! Welcome to *${gym.name}*. Monthly: ₹1,200 | Quarterly: ₹3,000 | Yearly: ₹9,999. Scan attached PhonePe QR (GANESH AGARWAL) to book your trial slot!`,
        mediaUrl: "/assets/phonepe-qr.jpg",
        deliveryMode: "SANDBOX",
        deliveryStatus: "SIMULATED",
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
