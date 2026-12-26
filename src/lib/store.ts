import crypto from "crypto";
import type {
  AppRole,
  AttendanceLog,
  AuditLog,
  DashboardPayload,
  GstMode,
  Gym,
  Invoice,
  Member,
  MembershipPlan,
  NeedsYouTask,
  Payment,
  PaymentMethod,
  RushHourSlot,
  WhatsAppMessage,
} from "@/types/domain";
import { calculatePlanBilling, formatINR } from "@/lib/currency";
import {
  addCalendarDays,
  computeRenewalWindow,
  computeUnfreezeEndDate,
  diffDays,
  getLocalDateString,
  getLocalHour,
  getLocalMonthPrefix,
} from "@/lib/dates";
import { resolveUniqueSlug } from "@/lib/slugs";
import { validateUTR } from "@/lib/upi";
import {
  buildManualWhatsAppLink,
  computeJitterMs,
  dispatchWhatsAppMessage,
  formatDailyHisaabMessage,
  formatLeadAutoReply,
  isWithin24HourServiceWindow,
  matchesLeadInquiryKeyword,
} from "@/lib/whatsapp";
import { createRazorpayPaymentLink } from "@/lib/razorpay";
import {
  buildDefaultIndianPlans,
  generateRealisticIndianDemoBundle,
} from "@/db/seed";

interface StoreState {
  gyms: Gym[];
  plans: MembershipPlan[];
  members: Member[];
  invoices: Invoice[];
  payments: Payment[];
  attendanceLogs: AttendanceLog[];
  whatsappMessages: WhatsAppMessage[];
  auditLogs: AuditLog[];
  processedWebhooks: Map<string, { provider: string; eventId: string; processedAt: string }>;
  reminderDispatchLog: Set<string>; // `${gymId}:${memberId}:${planEndDate}:${stage}`
  whatsappMode: "SANDBOX" | "LIVE";
}

/**
 * Strips spaces, +, -, and leading 0; auto-prepends 91 for 10-digit Indian numbers.
 */
export function normalizeIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  throw new Error(`Invalid Indian mobile number: ${raw}`);
}

const globalForStore = globalThis as unknown as { __vyayamStore?: StoreState };

function initStore(): StoreState {
  if (globalForStore.__vyayamStore) {
    return globalForStore.__vyayamStore;
  }

  const demoGymId = "11111111-1111-4111-8111-111111111111";
  const envOwnerPhone = process.env.OWNER_WHATSAPP_NUMBER ?? "916375476136";
  let ownerPhone = "+916375476136";
  try {
    ownerPhone = normalizeIndianPhone(envOwnerPhone);
  } catch {
    ownerPhone = "+916375476136";
  }

  const demoGym: Gym = {
    id: demoGymId,
    name: "Iron Pulse Fitness (Demo Gym)",
    slug: "iron-pulse-fitness",
    city: "Bhopal",
    country: "India",
    fullAddress: "2nd Floor, MP Nagar Zone 2, Bhopal, MP 462011",
    timezone: "Asia/Kolkata",
    gstin: "23AABCU9603R1ZM",
    upiId: "ganeshagarwal@ybl",
    upiPayeeName: "GANESH AGARWAL",
    ownerName: "Ganesh Agarwal",
    ownerPhone,
    ownerEmail: "ganesh@ironpulse.in",
    openingHours: "5:30 AM - 10:30 PM",
    brandColor: "#f97316",
    tagline: "Strength • Discipline • Zero Leakages",
    isDemoMode: true,
    waApiCredits: 1000,
    createdAt: new Date().toISOString(),
  };

  const bundle = generateRealisticIndianDemoBundle(demoGym);

  const state: StoreState = {
    gyms: [demoGym],
    plans: [...bundle.plans],
    members: [...bundle.members],
    invoices: [...bundle.invoices],
    payments: [...bundle.payments],
    attendanceLogs: [...bundle.attendanceLogs],
    whatsappMessages: [...bundle.whatsappMessages],
    auditLogs: [...bundle.auditLogs],
    processedWebhooks: new Map(),
    reminderDispatchLog: new Set(),
    whatsappMode:
      process.env.WHATSAPP_MODE?.toUpperCase() === "LIVE" ? "LIVE" : "SANDBOX",
  };

  globalForStore.__vyayamStore = state;
  return state;
}

export function getStore(): StoreState {
  return initStore();
}

export function getWhatsAppMode(): "SANDBOX" | "LIVE" {
  return getStore().whatsappMode;
}

export function setWhatsAppMode(mode: "SANDBOX" | "LIVE"): "SANDBOX" | "LIVE" {
  getStore().whatsappMode = mode;
  return mode;
}

export function listGyms(): Gym[] {
  return [...getStore().gyms].sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : -1
  );
}

export function getGymBySlug(slug: string): Gym | null {
  const gyms = getStore().gyms;
  const exact = gyms.find((g) => g.slug === slug);
  if (exact) return exact;
  if (slug === "iron-temple-bhopal") {
    return gyms.find((g) => g.slug === "iron-pulse-fitness") ?? gyms[0] ?? null;
  }
  return null;
}

export function getGymById(id: string): Gym | null {
  return getStore().gyms.find((g) => g.id === id) ?? null;
}

export function provisionGym(input: {
  name: string;
  desiredSlug: string;
  city: string;
  country?: string;
  fullAddress: string;
  ownerName: string;
  ownerPhone: string;
  ownerEmail?: string;
  gstin?: string;
  upiId?: string;
  brandColor?: string;
  tagline?: string;
  isDemoMode: boolean;
}): { gym: Gym; plans: MembershipPlan[] } {
  const store = getStore();
  const existingSlugs = new Set(store.gyms.map((g) => g.slug));
  const slug = resolveUniqueSlug({
    desiredSlug: input.desiredSlug,
    city: input.city,
    existingSlugs,
  });

  const gym: Gym = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    slug,
    city: input.city.trim(),
    country: input.country?.trim() || "India",
    fullAddress: input.fullAddress.trim(),
    timezone: "Asia/Kolkata",
    gstin: input.gstin?.trim() || null,
    upiId: input.upiId?.trim() || `${slug.replace(/-/g, "")}@okicici`,
    upiPayeeName: input.name.trim(),
    ownerName: input.ownerName.trim(),
    ownerPhone: input.ownerPhone.trim(),
    ownerEmail: input.ownerEmail?.trim() || null,
    openingHours: "5:30 AM - 10:30 PM",
    brandColor: input.brandColor?.trim() || "#f97316",
    tagline: input.tagline?.trim() || "White-Label Fitness Studio",
    isDemoMode: input.isDemoMode,
    waApiCredits: 1000,
    createdAt: new Date().toISOString(),
  };

  const plans = buildDefaultIndianPlans(
    gym.id,
    gym.gstin ? "INCLUSIVE" : "NONE",
    false
  );
  store.gyms.push(gym);
  store.plans.push(...plans);

  if (input.isDemoMode) {
    const bundle = generateRealisticIndianDemoBundle(gym, plans);
    store.members.push(...bundle.members);
    store.invoices.push(...bundle.invoices);
    store.payments.push(...bundle.payments);
    store.attendanceLogs.push(...bundle.attendanceLogs);
    store.whatsappMessages.push(...bundle.whatsappMessages);
    store.auditLogs.push(...bundle.auditLogs);
  } else {
    store.auditLogs.push({
      id: crypto.randomUUID(),
      gymId: gym.id,
      actorRole: "SUPER_ADMIN",
      action: "GYM_PROVISIONED",
      entityType: "GYM",
      entityId: gym.id,
      reason: "White-label gym provisioned in live mode",
      metadata: { slug: gym.slug, city: gym.city },
      createdAt: new Date().toISOString(),
    });
  }

  return { gym, plans };
}

/**
 * Cleanly wipes all demo rows (isDemoRecord = true) for a gym without touching real onboarding data.
 */
export function resetDemoData(gymId: string): {
  ok: boolean;
  deletedMembers: number;
  deletedInvoices: number;
  deletedPayments: number;
  deletedAttendance: number;
} {
  const store = getStore();
  const gym = store.gyms.find((g) => g.id === gymId);
  if (!gym) throw new Error("Gym not found");

  const countBefore = {
    members: store.members.length,
    invoices: store.invoices.length,
    payments: store.payments.length,
    attendance: store.attendanceLogs.length,
  };

  store.attendanceLogs = store.attendanceLogs.filter(
    (a) => !(a.gymId === gymId && a.isDemoRecord)
  );
  store.whatsappMessages = store.whatsappMessages.filter(
    (w) => !(w.gymId === gymId && w.isDemoRecord)
  );
  store.payments = store.payments.filter(
    (p) => !(p.gymId === gymId && p.isDemoRecord)
  );
  store.invoices = store.invoices.filter(
    (i) => !(i.gymId === gymId && i.isDemoRecord)
  );
  store.members = store.members.filter(
    (m) => !(m.gymId === gymId && m.isDemoRecord)
  );

  gym.isDemoMode = false;

  const result = {
    ok: true,
    deletedMembers: countBefore.members - store.members.length,
    deletedInvoices: countBefore.invoices - store.invoices.length,
    deletedPayments: countBefore.payments - store.payments.length,
    deletedAttendance: countBefore.attendance - store.attendanceLogs.length,
  };

  store.auditLogs.push({
    id: crypto.randomUUID(),
    gymId,
    actorRole: "SUPER_ADMIN",
    action: "RESET_DEMO_DATA",
    entityType: "GYM",
    entityId: gymId,
    reason: "Clean wipe of pre-seeded demo data upon live onboarding",
    metadata: result,
    createdAt: new Date().toISOString(),
  });

  return result;
}

export function seedDemoDataForGym(gymId: string): { ok: boolean; membersAdded: number } {
  const store = getStore();
  const gym = store.gyms.find((g) => g.id === gymId);
  if (!gym) throw new Error("Gym not found");

  resetDemoData(gymId);
  const plans = store.plans.filter((p) => p.gymId === gymId);
  const bundle = generateRealisticIndianDemoBundle(gym, plans);
  store.members.push(...bundle.members);
  store.invoices.push(...bundle.invoices);
  store.payments.push(...bundle.payments);
  store.attendanceLogs.push(...bundle.attendanceLogs);
  store.whatsappMessages.push(...bundle.whatsappMessages);
  store.auditLogs.push(...bundle.auditLogs);
  gym.isDemoMode = true;

  return { ok: true, membersAdded: bundle.members.length };
}

export function getGymPlans(gymId: string): MembershipPlan[] {
  return getStore().plans.filter((p) => p.gymId === gymId);
}

export function getGymMembers(gymId: string): Member[] {
  const store = getStore();
  const invoicesByMember = new Map<string, number>();
  for (const inv of store.invoices) {
    if (inv.gymId === gymId && inv.status !== "VOID") {
      invoicesByMember.set(
        inv.memberId,
        (invoicesByMember.get(inv.memberId) ?? 0) + inv.stillDuePaise
      );
    }
  }
  return store.members
    .filter((m) => m.gymId === gymId)
    .map((m) => ({
      ...m,
      stillDuePaise: invoicesByMember.get(m.id) ?? 0,
    }));
}

export function getGymPayments(gymId: string): Payment[] {
  const store = getStore();
  const memberNames = new Map(
    store.members.filter((m) => m.gymId === gymId).map((m) => [m.id, m.fullName])
  );
  return store.payments
    .filter((p) => p.gymId === gymId)
    .map((p) => ({
      ...p,
      memberName: p.memberName ?? memberNames.get(p.memberId) ?? "Member",
    }))
    .sort((a, b) => (a.verifiedAt < b.verifiedAt ? 1 : -1));
}

export function getGymDashboard(slug: string): DashboardPayload | null {
  const store = getStore();
  const gym = getGymBySlug(slug);
  if (!gym) return null;

  const now = new Date();
  const todayLocal = getLocalDateString(now, gym.timezone);
  const monthPrefix = getLocalMonthPrefix(now, gym.timezone);
  const currentHour = getLocalHour(now, gym.timezone);

  const gymPayments = store.payments.filter(
    (p) => p.gymId === gym.id && p.status === "VERIFIED"
  );

  let collectedTodayPaise = 0;
  let todayCashPaise = 0;
  let todayUpiPaise = 0;
  let todayRazorpayPaise = 0;
  let collectedThisMonthPaise = 0;

  for (const p of gymPayments) {
    const payDate = getLocalDateString(new Date(p.verifiedAt), gym.timezone);
    if (payDate === todayLocal) {
      collectedTodayPaise += p.amountPaise;
      if (p.method === "CASH") todayCashPaise += p.amountPaise;
      if (p.method === "UPI_MANUAL") todayUpiPaise += p.amountPaise;
      if (p.method === "RAZORPAY") todayRazorpayPaise += p.amountPaise;
    }
    if (payDate.startsWith(monthPrefix)) collectedThisMonthPaise += p.amountPaise;
  }

  const members = getGymMembers(gym.id);
  const stillDuePaise = members
    .filter((m) => m.status !== "LEAD")
    .reduce((sum, m) => sum + m.stillDuePaise, 0);

  const activeMembersCount = members.filter(
    (m) => m.status === "ACTIVE" || m.status === "EXPIRING_SOON"
  ).length;

  // Rush hour analytics: hours 6..21 grouped into Morning (6-11), Afternoon (12-16), Evening (17-21)
  const gymAttendance = store.attendanceLogs.filter((a) => a.gymId === gym.id);
  const todayLogs = gymAttendance.filter((a) => a.localDate === todayLocal);
  const histLogs = gymAttendance.filter((a) => a.localDate < todayLocal);
  const distinctHistDays = Math.max(
    1,
    new Set(histLogs.map((a) => a.localDate)).size
  );

  const trackedHours = [6, 7, 8, 9, 10, 12, 14, 16, 17, 18, 19, 20, 21];
  const slots: RushHourSlot[] = trackedHours.map((hour) => {
    const bucket: RushHourSlot["bucket"] =
      hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : "Evening";
    const todayCount = todayLogs.filter((a) => a.localHour === hour).length;
    const histTotal = histLogs.filter((a) => a.localHour === hour).length;
    const baselineAvg = Math.round(histTotal / distinctHistDays);
    const label =
      hour === 12
        ? "12 pm"
        : hour > 12
          ? `${hour - 12} pm`
          : `${hour} am`;
    return { hour, label, bucket, todayCount, baselineAvg };
  });

  const upcomingPeak = slots
    .filter((s) => s.hour > currentHour && s.baselineAvg > 0)
    .sort((a, b) => b.baselineAvg - a.baselineAvg)[0];
  const fallbackPeak = [...slots].sort((a, b) => b.baselineAvg - a.baselineAvg)[0];
  const peakSlot = upcomingPeak ?? fallbackPeak;
  const nextRushCallout = peakSlot && peakSlot.baselineAvg > 0
    ? `Next rush ${peakSlot.label} — usually ${peakSlot.baselineAvg} people`
    : "Steady floor traffic expected";

  // Needs You Today prioritized queue
  const needsYouToday: NeedsYouTask[] = [];
  for (const m of members) {
    if (m.stillDuePaise > 0) {
      const overdue = m.promisedDueDate ? m.promisedDueDate <= todayLocal : false;
      needsYouToday.push({
        id: `due-${m.id}`,
        memberId: m.id,
        memberName: m.fullName,
        phone: m.phone,
        category: "OVERDUE_BAAKI",
        priorityScore: overdue ? 100 : 75,
        headline: `${formatINR(m.stillDuePaise)} Baaki`,
        subtext: m.promisedDueDate
          ? `Promised on ${m.promisedDueDate}${overdue ? " (Overdue)" : ""}`
          : "Partial balance pending",
        amountDuePaise: m.stillDuePaise,
        whatsappPrefill: `Namaste ${m.fullName}, gentle reminder from ${gym.name}: your balance of ${formatINR(m.stillDuePaise)} is pending. Please clear at the desk or via UPI (${gym.upiId ?? ""}).`,
      });
    }

    if (
      (m.status === "ACTIVE" || m.status === "EXPIRING_SOON") &&
      m.planEndDate
    ) {
      const daysLeft = diffDays(todayLocal, m.planEndDate);
      if (daysLeft >= -3 && daysLeft <= 7) {
        needsYouToday.push({
          id: `exp-${m.id}`,
          memberId: m.id,
          memberName: m.fullName,
          phone: m.phone,
          category: "EXPIRING",
          priorityScore: daysLeft <= 0 ? 95 : 85 - daysLeft,
          headline:
            daysLeft < 0
              ? `Expired ${Math.abs(daysLeft)}d ago`
              : daysLeft === 0
                ? "Expiring TODAY"
                : `Expires in ${daysLeft}d`,
          subtext: `${m.planName ?? "Plan"} ends ${m.planEndDate}`,
          whatsappPrefill: `Hi ${m.fullName}! Your ${gym.name} membership ${daysLeft <= 0 ? "is expiring today" : `expires in ${daysLeft} days`}. Renew early to keep your streak unbroken!`,
        });
      }
    }

    if (m.status === "LEAD") {
      needsYouToday.push({
        id: `lead-${m.id}`,
        memberId: m.id,
        memberName: m.fullName,
        phone: m.phone,
        category: "HOT_LEAD",
        priorityScore: 70,
        headline: "Hot Lead Follow-up",
        subtext: m.leadNotes ?? `Source: ${m.leadSource ?? "Direct"}`,
        whatsappPrefill: `Namaste ${m.fullName}! Checking in from ${gym.name}. Ready for your free trial workout today?`,
      });
    }
  }

  needsYouToday.sort((a, b) => b.priorityScore - a.priorityScore);

  const recentAuditLogs = store.auditLogs
    .filter((a) => a.gymId === gym.id)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 10);

  const whatsappHistory = store.whatsappMessages
    .filter((w) => w.gymId === gym.id)
    .sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1))
    .slice(-20);

  return {
    gym,
    whatsappMode: store.whatsappMode,
    kpis: {
      collectedTodayPaise,
      todayCashPaise,
      todayUpiPaise,
      todayRazorpayPaise,
      collectedThisMonthPaise,
      stillDuePaise,
      activeMembersCount,
      todayCheckInsCount: todayLogs.length,
    },
    rushHour: { slots, nextRushCallout },
    needsYouToday: needsYouToday.slice(0, 12),
    recentAuditLogs,
    whatsappHistory,
  };
}

/**
 * Enroll a new member with Plan + Joining Fee + GST + Optional Partial Payment (Baaki).
 */
export function enrollMember(params: {
  gymId: string;
  fullName: string;
  phone: string;
  planId: string;
  joiningFeePaise?: number;
  gstMode?: GstMode;
  paidNowPaise: number;
  paymentMethod: PaymentMethod;
  utrNumber?: string;
  promisedDueDate?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
}): { member: Member; invoice: Invoice; payment: Payment | null } {
  const store = getStore();
  const gym = getGymById(params.gymId);
  if (!gym) throw new Error("Gym not found");

  const plan = store.plans.find(
    (p) => p.id === params.planId && p.gymId === params.gymId
  );
  if (!plan) throw new Error("Membership plan not found");

  const normalizedPhone = normalizeIndianPhone(params.phone);
  const duplicatePhone = store.members.find(
    (m) => m.gymId === params.gymId && m.phone === normalizedPhone
  );
  if (duplicatePhone) {
    throw new Error("A member with this phone number already exists in this gym");
  }

  if (params.paidNowPaise > 0 && params.paymentMethod === "UPI_MANUAL") {
    if (!params.utrNumber || !validateUTR(params.utrNumber)) {
      throw new Error("Manual UPI verification requires a valid 12-digit UTR number");
    }
    const existingUtr = store.payments.find(
      (p) =>
        p.gymId === params.gymId &&
        p.utrNumber === params.utrNumber!.trim() &&
        p.status !== "VOIDED"
    );
    if (existingUtr) {
      const existingOwner =
        store.members.find((m) => m.id === existingUtr.memberId)?.fullName ??
        existingUtr.memberName ??
        "another member";
      throw new Error(
        `Duplicate UTR: This UTR has already been recorded for Member ${existingOwner}`
      );
    }
  }

  const todayLocal = getLocalDateString(new Date(), gym.timezone);
  const { startDate, endDate } = computeRenewalWindow({
    todayLocal,
    durationMonths: plan.durationMonths,
    durationDays: plan.durationDays,
  });

  const billing = calculatePlanBilling({
    planFeePaise: plan.feePaise,
    joiningFeePaise: params.joiningFeePaise ?? plan.joiningFeePaise,
    gstMode: params.gstMode ?? plan.gstMode,
    gstPercent: plan.gstPercent,
  });

  if (params.paidNowPaise < 0 || params.paidNowPaise > billing.totalAmountPaise) {
    throw new Error("Paid amount must be between ₹0 and total invoice amount");
  }

  const stillDuePaise = billing.totalAmountPaise - params.paidNowPaise;
  const memberId = crypto.randomUUID();
  const invoiceId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  const member: Member = {
    id: memberId,
    gymId: gym.id,
    fullName: params.fullName.trim(),
    phone: normalizedPhone,
    checkinPin: String(Math.floor(1000 + Math.random() * 9000)),
    emergencyContactName: params.emergencyContactName?.trim() || null,
    emergencyContactPhone: params.emergencyContactPhone?.trim() || null,
    joinedDate: todayLocal,
    currentPlanId: plan.id,
    planName: plan.name,
    planStartDate: startDate,
    planEndDate: endDate,
    status: "ACTIVE",
    promisedDueDate: stillDuePaise > 0 ? params.promisedDueDate ?? null : null,
    stillDuePaise,
    isDemoRecord: false,
    createdAt: nowIso,
  };

  const invoice: Invoice = {
    id: invoiceId,
    gymId: gym.id,
    memberId,
    planId: plan.id,
    invoiceNumber: `INV-${todayLocal.replace(/-/g, "")}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
    baseFeePaise: billing.baseFeePaise,
    joiningFeePaise: billing.joiningFeePaise,
    gstMode: params.gstMode ?? plan.gstMode,
    gstAmountPaise: billing.gstAmountPaise,
    totalAmountPaise: billing.totalAmountPaise,
    paidAmountPaise: params.paidNowPaise,
    stillDuePaise,
    promisedDueDate: stillDuePaise > 0 ? params.promisedDueDate ?? null : null,
    coverageStartDate: startDate,
    coverageEndDate: endDate,
    status:
      stillDuePaise === 0
        ? "PAID"
        : params.paidNowPaise > 0
          ? "PARTIAL"
          : "UNPAID",
    isDemoRecord: false,
    createdAt: nowIso,
  };

  let payment: Payment | null = null;
  if (params.paidNowPaise > 0) {
    payment = {
      id: crypto.randomUUID(),
      gymId: gym.id,
      invoiceId,
      memberId,
      memberName: member.fullName,
      amountPaise: params.paidNowPaise,
      method: params.paymentMethod,
      status: "VERIFIED",
      utrNumber:
        params.paymentMethod === "UPI_MANUAL" ? params.utrNumber!.trim() : null,
      receiptNumber: `RCPT-${todayLocal.replace(/-/g, "")}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
      verifiedAt: nowIso,
      isDemoRecord: false,
    };
    store.payments.push(payment);
  }

  store.members.push(member);
  store.invoices.push(invoice);

  // Automatically queue/send WhatsApp Payment Confirmation Receipt to member
  if (payment) {
    queueAutoPaymentReceipt({
      store,
      gym,
      member,
      payment,
      stillDuePaise,
    });
  }

  return { member, invoice, payment };
}

function queueAutoPaymentReceipt(params: {
  store: StoreState;
  gym: Gym;
  member: Member;
  payment: Payment;
  stillDuePaise: number;
}) {
  const { store, gym, member, payment, stillDuePaise } = params;
  const dueNote =
    stillDuePaise > 0
      ? `\nPending Baaki: *${formatINR(stillDuePaise)}*${
          member.promisedDueDate ? ` (Due: ${member.promisedDueDate})` : ""
        }`
      : `\nBalance Due: *₹0 (Fully Paid ✅)*`;

  const body = [
    `✅ *Payment Confirmed — ${gym.name}*`,
    ``,
    `Namaste *${member.fullName}*,`,
    `Humne aapka payment receive kar liya hai:`,
    `• Amount Paid: *${formatINR(payment.amountPaise)}*`,
    `• Mode: *${payment.method}*${
      payment.utrNumber ? ` (UTR: ${payment.utrNumber})` : ""
    }`,
    `• Receipt No: *${payment.receiptNumber}*`,
    member.planEndDate ? `• Plan Valid Till: *${member.planEndDate}*` : "",
    dueNote,
    ``,
    `Portal par update ho chuka hai. Thank you! 💪`,
  ]
    .filter(Boolean)
    .join("\n");

  store.whatsappMessages.push({
    id: crypto.randomUUID(),
    gymId: gym.id,
    memberId: member.id,
    phone: member.phone,
    recipientRole: "MEMBER",
    recipientName: member.fullName,
    direction: "OUTBOUND",
    messageType: "TEXT",
    body,
    deliveryMode: store.whatsappMode,
    deliveryStatus: store.whatsappMode === "LIVE" ? "SENT" : "SIMULATED",
    reminderStage: "PAYMENT_RECEIPT",
    payloadJson: {
      messaging_product: "whatsapp",
      to: member.phone.replace(/[^\d]/g, ""),
      type: "text",
      text: { body },
    },
    createdAt: new Date().toISOString(),
  });
}

/**
 * Renew membership with Early Stacking vs Late Start & Calendar Overflow safety.
 */
export function renewMemberPlan(params: {
  gymId: string;
  memberId: string;
  planId: string;
  paidNowPaise: number;
  paymentMethod: PaymentMethod;
  utrNumber?: string;
  backdate?: boolean;
  promisedDueDate?: string;
}): { member: Member; invoice: Invoice; payment: Payment | null } {
  const store = getStore();
  const gym = getGymById(params.gymId);
  if (!gym) throw new Error("Gym not found");

  const member = store.members.find(
    (m) => m.id === params.memberId && m.gymId === params.gymId
  );
  if (!member) throw new Error("Member not found");

  const plan = store.plans.find(
    (p) => p.id === params.planId && p.gymId === params.gymId
  );
  if (!plan) throw new Error("Plan not found");

  const todayLocal = getLocalDateString(new Date(), gym.timezone);
  const { startDate, endDate } = computeRenewalWindow({
    currentEndDate: member.planEndDate,
    todayLocal,
    durationMonths: plan.durationMonths,
    durationDays: plan.durationDays,
    backdate: params.backdate,
  });

  const billing = calculatePlanBilling({
    planFeePaise: plan.feePaise,
    joiningFeePaise: 0,
    gstMode: plan.gstMode,
    gstPercent: plan.gstPercent,
  });

  if (params.paidNowPaise > 0 && params.paymentMethod === "UPI_MANUAL") {
    if (!params.utrNumber || !validateUTR(params.utrNumber)) {
      throw new Error("12-digit UTR number is mandatory for Manual UPI");
    }
    const existingUtr = store.payments.find(
      (p) =>
        p.gymId === params.gymId &&
        p.utrNumber === params.utrNumber!.trim() &&
        p.status !== "VOIDED"
    );
    if (existingUtr) throw new Error("Duplicate UTR: already used");
  }

  const stillDuePaise = Math.max(0, billing.totalAmountPaise - params.paidNowPaise);
  const nowIso = new Date().toISOString();
  const invoiceId = crypto.randomUUID();

  const invoice: Invoice = {
    id: invoiceId,
    gymId: gym.id,
    memberId: member.id,
    planId: plan.id,
    invoiceNumber: `INV-${todayLocal.replace(/-/g, "")}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
    baseFeePaise: billing.baseFeePaise,
    joiningFeePaise: 0,
    gstMode: plan.gstMode,
    gstAmountPaise: billing.gstAmountPaise,
    totalAmountPaise: billing.totalAmountPaise,
    paidAmountPaise: params.paidNowPaise,
    stillDuePaise,
    promisedDueDate: stillDuePaise > 0 ? params.promisedDueDate ?? null : null,
    coverageStartDate: startDate,
    coverageEndDate: endDate,
    status:
      stillDuePaise === 0
        ? "PAID"
        : params.paidNowPaise > 0
          ? "PARTIAL"
          : "UNPAID",
    isDemoRecord: false,
    createdAt: nowIso,
  };

  let payment: Payment | null = null;
  if (params.paidNowPaise > 0) {
    payment = {
      id: crypto.randomUUID(),
      gymId: gym.id,
      invoiceId,
      memberId: member.id,
      memberName: member.fullName,
      amountPaise: params.paidNowPaise,
      method: params.paymentMethod,
      status: "VERIFIED",
      utrNumber:
        params.paymentMethod === "UPI_MANUAL" ? params.utrNumber!.trim() : null,
      receiptNumber: `RCPT-${todayLocal.replace(/-/g, "")}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
      verifiedAt: nowIso,
      isDemoRecord: false,
    };
    store.payments.push(payment);
  }

  member.currentPlanId = plan.id;
  member.planName = plan.name;
  member.planStartDate = startDate;
  member.planEndDate = endDate;
  member.status = "ACTIVE";
  member.promisedDueDate = stillDuePaise > 0 ? params.promisedDueDate ?? null : null;

  store.invoices.push(invoice);

  if (payment) {
    queueAutoPaymentReceipt({
      store,
      gym,
      member,
      payment,
      stillDuePaise,
    });
  }

  return { member, invoice, payment };
}

/**
 * Freeze / Unfreeze membership. Pauses reminders while frozen and shifts plan_end_date forward by N days on unfreeze.
 */
export function toggleMemberFreeze(params: {
  gymId: string;
  memberId: string;
  action: "FREEZE" | "UNFREEZE";
  freezeDays?: number;
  reason?: string;
}): Member {
  const store = getStore();
  const member = store.members.find(
    (m) => m.id === params.memberId && m.gymId === params.gymId
  );
  if (!member) throw new Error("Member not found");

  if (params.action === "FREEZE") {
    if (member.status === "FROZEN") throw new Error("Member is already frozen");
    if (!params.freezeDays || params.freezeDays <= 0) {
      throw new Error("Freeze duration in days must be greater than 0");
    }
    member.preFreezeStatus = member.status;
    member.status = "FROZEN";
    member.frozenAt = new Date().toISOString();
    member.freezeDaysRequested = params.freezeDays;
    member.freezeReason = params.reason?.trim() || "Medical / Travel pause";

    store.auditLogs.push({
      id: crypto.randomUUID(),
      gymId: params.gymId,
      actorRole: "GYM_OWNER",
      action: "MEMBER_FROZEN",
      entityType: "MEMBER",
      entityId: member.id,
      reason: member.freezeReason,
      metadata: { freezeDays: params.freezeDays },
      createdAt: new Date().toISOString(),
    });
    return member;
  }

  // UNFREEZE
  if (member.status !== "FROZEN") throw new Error("Member is not frozen");
  const shiftDays = params.freezeDays ?? member.freezeDaysRequested ?? 0;
  if (member.planEndDate && shiftDays > 0) {
    member.planEndDate = computeUnfreezeEndDate(member.planEndDate, shiftDays);
  }
  member.status = member.preFreezeStatus ?? "ACTIVE";
  member.preFreezeStatus = null;
  member.frozenAt = null;
  member.freezeDaysRequested = null;
  member.freezeReason = null;

  store.auditLogs.push({
    id: crypto.randomUUID(),
    gymId: params.gymId,
    actorRole: "GYM_OWNER",
    action: "MEMBER_UNFROZEN",
    entityType: "MEMBER",
    entityId: member.id,
    reason: `Shifted plan_end_date forward by ${shiftDays} days`,
    metadata: { shiftDays, newPlanEndDate: member.planEndDate },
    createdAt: new Date().toISOString(),
  });
  return member;
}

/**
 * Record verified manual payment (Cash or UPI with unique 12-digit UTR) against member's pending Baaki.
 */
export function collectMemberDuePayment(params: {
  gymId: string;
  memberId: string;
  amountPaise: number;
  method: "CASH" | "UPI_MANUAL";
  utrNumber?: string;
}): Payment {
  const store = getStore();
  const gym = getGymById(params.gymId);
  if (!gym) throw new Error("Gym not found");

  const member = store.members.find(
    (m) => m.id === params.memberId && m.gymId === params.gymId
  );
  if (!member) throw new Error("Member not found");

  if (params.amountPaise <= 0) throw new Error("Amount must be greater than ₹0");

  if (params.method === "UPI_MANUAL") {
    if (!params.utrNumber || !validateUTR(params.utrNumber)) {
      throw new Error("12-digit UTR / Reference Number is mandatory for UPI verification");
    }
    const duplicate = store.payments.find(
      (p) =>
        p.gymId === params.gymId &&
        p.utrNumber === params.utrNumber!.trim() &&
        p.status !== "VOIDED"
    );
    if (duplicate) {
      const existingOwner =
        store.members.find((m) => m.id === duplicate.memberId)?.fullName ??
        duplicate.memberName ??
        "another member";
      throw new Error(
        `Duplicate UTR: This UTR has already been recorded for Member ${existingOwner}`
      );
    }
  }

  const openInvoice = store.invoices
    .filter(
      (i) =>
        i.gymId === params.gymId &&
        i.memberId === params.memberId &&
        i.stillDuePaise > 0 &&
        i.status !== "VOID"
    )
    .sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1))[0];

  if (!openInvoice) {
    throw new Error("No pending Baaki invoice found for this member");
  }

  if (params.amountPaise > openInvoice.stillDuePaise) {
    throw new Error(
      `Amount exceeds pending due (${formatINR(openInvoice.stillDuePaise)})`
    );
  }

  const todayLocal = getLocalDateString(new Date(), gym.timezone);
  const nowIso = new Date().toISOString();

  const payment: Payment = {
    id: crypto.randomUUID(),
    gymId: gym.id,
    invoiceId: openInvoice.id,
    memberId: member.id,
    memberName: member.fullName,
    amountPaise: params.amountPaise,
    method: params.method,
    status: "VERIFIED",
    utrNumber: params.method === "UPI_MANUAL" ? params.utrNumber!.trim() : null,
    receiptNumber: `RCPT-${todayLocal.replace(/-/g, "")}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
    verifiedAt: nowIso,
    isDemoRecord: false,
  };

  openInvoice.paidAmountPaise += params.amountPaise;
  openInvoice.stillDuePaise = Math.max(
    0,
    openInvoice.totalAmountPaise - openInvoice.paidAmountPaise
  );
  openInvoice.status = openInvoice.stillDuePaise === 0 ? "PAID" : "PARTIAL";

  store.payments.push(payment);

  // Automatically notify member on WhatsApp that payment is received & portal updated
  queueAutoPaymentReceipt({
    store,
    gym,
    member,
    payment,
    stillDuePaise: openInvoice.stillDuePaise,
  });

  return payment;
}

/**
 * Staff Accountability: Payments can NEVER be deleted or silently edited;
 * Staff/Owner can only VOID or REFUND with a mandatory reason -> immutable audit_logs.
 */
export function voidOrRefundPayment(params: {
  gymId: string;
  paymentId: string;
  actorRole: AppRole;
  newStatus: "VOIDED" | "REFUNDED";
  reason: string;
}): Payment {
  const store = getStore();
  if (!params.reason || params.reason.trim().length < 5) {
    throw new Error("Mandatory reason (min 5 characters) required to void/refund");
  }

  const payment = store.payments.find(
    (p) => p.id === params.paymentId && p.gymId === params.gymId
  );
  if (!payment) throw new Error("Payment not found");
  if (payment.status !== "VERIFIED") {
    throw new Error(`Cannot ${params.newStatus} a payment in status ${payment.status}`);
  }

  payment.status = params.newStatus;
  payment.voidedAt = new Date().toISOString();
  payment.voidReason = params.reason.trim();

  const invoice = store.invoices.find((i) => i.id === payment.invoiceId);
  if (invoice) {
    invoice.paidAmountPaise = Math.max(0, invoice.paidAmountPaise - payment.amountPaise);
    invoice.stillDuePaise = Math.max(0, invoice.totalAmountPaise - invoice.paidAmountPaise);
    invoice.status =
      invoice.paidAmountPaise === 0
        ? "UNPAID"
        : invoice.stillDuePaise > 0
          ? "PARTIAL"
          : "PAID";
  }

  store.auditLogs.push({
    id: crypto.randomUUID(),
    gymId: params.gymId,
    actorRole: params.actorRole,
    action: `PAYMENT_${params.newStatus}`,
    entityType: "PAYMENT",
    entityId: payment.id,
    reason: params.reason.trim(),
    metadata: {
      amountPaise: payment.amountPaise,
      method: payment.method,
      utrNumber: payment.utrNumber,
      receiptNumber: payment.receiptNumber,
    },
    createdAt: new Date().toISOString(),
  });

  return payment;
}

/**
 * QR Check-in (idempotent via clientEventId for flaky basement networks).
 */
export function recordQrCheckIn(params: {
  slug: string;
  phoneOrPin: string;
  clientEventId: string;
  source?: AttendanceLog["source"];
}): {
  duplicate: boolean;
  member: Member;
  attendance: AttendanceLog;
  alertFlag: AttendanceLog["alertFlag"];
  alertMessage: string;
} {
  const store = getStore();
  const gym = getGymBySlug(params.slug);
  if (!gym) throw new Error("Gym not found");

  const existing = store.attendanceLogs.find(
    (a) => a.gymId === gym.id && a.clientEventId === params.clientEventId
  );

  const normalized = params.phoneOrPin.trim();
  const digitsOnly = normalized.replace(/[^\d]/g, "");
  const members = getGymMembers(gym.id);
  const member = members.find(
    (m) =>
      m.phone === normalized ||
      m.phone.endsWith(digitsOnly) ||
      m.checkinPin === normalized
  );

  if (!member) {
    throw new Error("No member found with that Phone or 4-digit PIN");
  }

  if (existing) {
    return {
      duplicate: true,
      member,
      attendance: existing,
      alertFlag: existing.alertFlag,
      alertMessage: "Already synced check-in",
    };
  }

  const now = new Date();
  const localDate = getLocalDateString(now, gym.timezone);
  const localHour = getLocalHour(now, gym.timezone);

  let alertFlag: AttendanceLog["alertFlag"] = "NONE";
  let alertMessage = `Welcome back, ${member.fullName}! Have a great workout.`;

  if (member.status === "FROZEN") {
    alertFlag = "FROZEN";
    alertMessage = `Membership is FROZEN. Ask desk to unfreeze before workout.`;
  } else if (member.status === "EXPIRED") {
    alertFlag = "EXPIRED";
    alertMessage = `ALERT: Membership EXPIRED on ${member.planEndDate ?? "record"}. Renew at desk!`;
  } else if (member.stillDuePaise > 0) {
    alertFlag = "OVERDUE_BAAKI";
    alertMessage = `REMINDER: ${formatINR(member.stillDuePaise)} Baaki pending!`;
  } else if (member.status === "EXPIRING_SOON") {
    alertFlag = "EXPIRING_SOON";
    alertMessage = `Heads up: Plan expiring on ${member.planEndDate}.`;
  }

  const attendance: AttendanceLog = {
    id: crypto.randomUUID(),
    gymId: gym.id,
    memberId: member.id,
    clientEventId: params.clientEventId,
    checkedInAt: now.toISOString(),
    localDate,
    localHour,
    source: params.source ?? "QR_KIOSK",
    alertFlag,
    isDemoRecord: false,
  };

  store.attendanceLogs.push(attendance);

  return {
    duplicate: false,
    member,
    attendance,
    alertFlag,
    alertMessage,
  };
}

/**
 * Create Razorpay Payment Link for a member's invoice / renewal.
 */
export async function generateMemberPaymentLink(params: {
  gymId: string;
  memberId: string;
  planId?: string;
}): Promise<{ invoice: Invoice; paymentLinkUrl: string; simulated: boolean }> {
  const store = getStore();
  const gym = getGymById(params.gymId);
  if (!gym) throw new Error("Gym not found");

  const member = store.members.find(
    (m) => m.id === params.memberId && m.gymId === params.gymId
  );
  if (!member) throw new Error("Member not found");

  // Prefer open invoice with Baaki, otherwise create renewal invoice
  let invoice = store.invoices.find(
    (i) =>
      i.gymId === gym.id &&
      i.memberId === member.id &&
      i.stillDuePaise > 0 &&
      i.status !== "VOID"
  );

  if (!invoice) {
    const plan =
      store.plans.find((p) => p.id === (params.planId ?? member.currentPlanId)) ??
      store.plans.find((p) => p.gymId === gym.id);
    if (!plan) throw new Error("No plan found");

    const todayLocal = getLocalDateString(new Date(), gym.timezone);
    const { startDate, endDate } = computeRenewalWindow({
      currentEndDate: member.planEndDate,
      todayLocal,
      durationMonths: plan.durationMonths,
      durationDays: plan.durationDays,
    });
    const billing = calculatePlanBilling({
      planFeePaise: plan.feePaise,
      joiningFeePaise: 0,
      gstMode: plan.gstMode,
      gstPercent: plan.gstPercent,
    });

    invoice = {
      id: crypto.randomUUID(),
      gymId: gym.id,
      memberId: member.id,
      planId: plan.id,
      invoiceNumber: `INV-${todayLocal.replace(/-/g, "")}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
      baseFeePaise: billing.baseFeePaise,
      joiningFeePaise: 0,
      gstMode: plan.gstMode,
      gstAmountPaise: billing.gstAmountPaise,
      totalAmountPaise: billing.totalAmountPaise,
      paidAmountPaise: 0,
      stillDuePaise: billing.totalAmountPaise,
      coverageStartDate: startDate,
      coverageEndDate: endDate,
      status: "UNPAID",
      isDemoRecord: false,
      createdAt: new Date().toISOString(),
    };
    store.invoices.push(invoice);
  }

  const link = await createRazorpayPaymentLink({
    amountPaise: invoice.stillDuePaise,
    customerName: member.fullName,
    customerPhone: member.phone,
    description: `${gym.name} - ${invoice.invoiceNumber}`,
    referenceId: invoice.id,
    gymId: gym.id,
    memberId: member.id,
  });

  invoice.razorpayPaymentLinkId = link.id;
  invoice.razorpayPaymentLinkUrl = link.shortUrl;

  return { invoice, paymentLinkUrl: link.shortUrl, simulated: link.simulated };
}

/**
 * Idempotent Razorpay Webhook Handler (`payment.captured`).
 * Prevents duplicate membership extension or duplicate receipts on webhook retries.
 */
export function processRazorpayWebhookEvent(params: {
  eventId: string;
  paymentLinkId: string;
  razorpayPaymentId: string;
  amountPaise: number;
}): { ok: boolean; duplicate: boolean; receiptNumber?: string; reason?: string } {
  const store = getStore();
  const key = `RAZORPAY:${params.eventId}`;
  if (store.processedWebhooks.has(key)) {
    return { ok: true, duplicate: true };
  }

  const invoice = store.invoices.find(
    (i) => i.razorpayPaymentLinkId === params.paymentLinkId
  );
  if (!invoice) {
    return { ok: false, duplicate: false, reason: "invoice_not_found" };
  }

  store.processedWebhooks.set(key, {
    provider: "RAZORPAY",
    eventId: params.eventId,
    processedAt: new Date().toISOString(),
  });

  const gym = getGymById(invoice.gymId);
  const member = store.members.find((m) => m.id === invoice.memberId);
  const todayLocal = getLocalDateString(new Date(), gym?.timezone ?? "Asia/Kolkata");
  const receiptNumber = `RCPT-${todayLocal.replace(/-/g, "")}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;

  const payment: Payment = {
    id: crypto.randomUUID(),
    gymId: invoice.gymId,
    invoiceId: invoice.id,
    memberId: invoice.memberId,
    memberName: member?.fullName ?? "Member",
    amountPaise: params.amountPaise,
    method: "RAZORPAY",
    status: "VERIFIED",
    razorpayPaymentId: params.razorpayPaymentId,
    receiptNumber,
    verifiedAt: new Date().toISOString(),
    isDemoRecord: false,
  };
  store.payments.push(payment);

  invoice.paidAmountPaise += params.amountPaise;
  invoice.stillDuePaise = Math.max(
    0,
    invoice.totalAmountPaise - invoice.paidAmountPaise
  );
  invoice.status = invoice.stillDuePaise === 0 ? "PAID" : "PARTIAL";

  if (member) {
    member.status = "ACTIVE";
    if (invoice.coverageStartDate) member.planStartDate = invoice.coverageStartDate;
    if (invoice.coverageEndDate) member.planEndDate = invoice.coverageEndDate;
  }

  store.auditLogs.push({
    id: crypto.randomUUID(),
    gymId: invoice.gymId,
    action: "RAZORPAY_PAYMENT_CAPTURED",
    entityType: "INVOICE",
    entityId: invoice.id,
    reason: "Automated Razorpay webhook payment captured & membership extended",
    metadata: {
      eventId: params.eventId,
      razorpayPaymentId: params.razorpayPaymentId,
      amountPaise: params.amountPaise,
      receiptNumber,
    },
    createdAt: new Date().toISOString(),
  });

  return { ok: true, duplicate: false, receiptNumber };
}

/**
 * 24/7 WhatsApp Lead Auto-Responder + CRM Lead Creation.
 */
export async function handleIncomingWhatsAppMessage(params: {
  gymSlug?: string;
  fromPhone: string;
  senderName?: string;
  text: string;
  metaMessageId: string;
  appBaseUrl: string;
}): Promise<{
  duplicate: boolean;
  leadCreated: boolean;
  autoReplied: boolean;
  replyText?: string;
}> {
  const store = getStore();
  const dedupKey = `WHATSAPP:${params.metaMessageId}`;
  if (store.processedWebhooks.has(dedupKey)) {
    return { duplicate: true, leadCreated: false, autoReplied: false };
  }
  store.processedWebhooks.set(dedupKey, {
    provider: "WHATSAPP",
    eventId: params.metaMessageId,
    processedAt: new Date().toISOString(),
  });

  const gym = params.gymSlug
    ? getGymBySlug(params.gymSlug)
    : store.gyms[0] ?? null;
  if (!gym) {
    return { duplicate: false, leadCreated: false, autoReplied: false };
  }

  const normalizedFrom = normalizeIndianPhone(params.fromPhone);
  let member = store.members.find(
    (m) => m.gymId === gym.id && m.phone === normalizedFrom
  );
  let leadCreated = false;

  if (!member) {
    member = {
      id: crypto.randomUUID(),
      gymId: gym.id,
      fullName: params.senderName?.trim() || `Lead ${normalizedFrom.slice(-4)}`,
      phone: normalizedFrom,
      checkinPin: String(Math.floor(1000 + Math.random() * 9000)),
      joinedDate: getLocalDateString(new Date(), gym.timezone),
      status: "LEAD",
      leadSource: "WHATSAPP_BOT",
      leadNotes: `Auto-captured from WhatsApp: "${params.text.slice(0, 120)}"`,
      stillDuePaise: 0,
      isDemoRecord: false,
      createdAt: new Date().toISOString(),
    };
    store.members.push(member);
    leadCreated = true;
  }

  store.whatsappMessages.push({
    id: crypto.randomUUID(),
    gymId: gym.id,
    memberId: member.id,
    phone: normalizedFrom,
    recipientRole: "LEAD",
    recipientName: member.fullName,
    direction: "INBOUND",
    messageType: "TEXT",
    body: params.text,
    deliveryStatus: "DELIVERED",
    createdAt: new Date().toISOString(),
  });

  const now = new Date();
  const botPaused =
    member.botPausedUntil && new Date(member.botPausedUntil).getTime() > now.getTime();

  // If human takeover is active (24h pause) OR existing lead asks a custom follow-up question:
  if (botPaused || (!leadCreated && !matchesLeadInquiryKeyword(params.text))) {
    member.needsHumanReply = true;
    member.botPausedUntil = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    const directChatLink = buildManualWhatsAppLink(
      normalizedFrom,
      `Namaste ${member.fullName}, ${gym.ownerName} here from ${gym.name}!`
    );
    const handoffAlert = [
      `🙋 *NEEDS HUMAN REPLY — ${member.fullName}*`,
      `• Phone: ${normalizedFrom}`,
      `• Custom Message: "${params.text.slice(0, 140)}"`,
      `• Bot paused for 24h on this chat so you can talk directly.`,
      ``,
      `Chat directly on WhatsApp: ${directChatLink}`,
    ].join("\n");

    store.whatsappMessages.push({
      id: crypto.randomUUID(),
      gymId: gym.id,
      memberId: null,
      phone: gym.ownerPhone,
      recipientRole: "OWNER",
      recipientName: `${gym.ownerName} (You)`,
      direction: "OUTBOUND",
      messageType: "TEXT",
      body: handoffAlert,
      mediaUrl: null,
      deliveryMode: store.whatsappMode,
      deliveryStatus: store.whatsappMode === "LIVE" ? "SENT" : "SIMULATED",
      reminderStage: "NEEDS_HUMAN_REPLY",
      payloadJson: {
        messaging_product: "whatsapp",
        to: gym.ownerPhone.replace(/[^\d]/g, ""),
        type: "text",
        text: { body: handoffAlert },
      },
      createdAt: now.toISOString(),
    });

    return { duplicate: false, leadCreated, autoReplied: false };
  }

  if (!matchesLeadInquiryKeyword(params.text)) {
    return { duplicate: false, leadCreated, autoReplied: false };
  }

  const plans = getGymPlans(gym.id);
  const replyText = formatLeadAutoReply({
    gym,
    plans,
    appBaseUrl: params.appBaseUrl,
  });

  const dispatch = await dispatchWhatsAppMessage({
    toPhone: normalizedFrom,
    body: replyText,
    useTemplate: false, // Within 24h customer service window (just received inbound!)
    gymCredits: gym.waApiCredits,
    mediaUrl: "/assets/phonepe-qr.jpg",
    mode: store.whatsappMode,
  });

  if (dispatch.status === "SENT" && gym.waApiCredits > 0) {
    gym.waApiCredits -= 1;
  }

  store.whatsappMessages.push({
    id: crypto.randomUUID(),
    gymId: gym.id,
    memberId: member.id,
    phone: normalizedFrom,
    recipientRole: "LEAD",
    recipientName: member.fullName,
    direction: "OUTBOUND",
    messageType: "IMAGE",
    body: replyText,
    mediaUrl: "/assets/phonepe-qr.jpg",
    deliveryMode: dispatch.deliveryMode,
    deliveryStatus: dispatch.status,
    reminderStage: "LEAD_AUTOREPLY",
    payloadJson: dispatch.payload,
    createdAt: new Date().toISOString(),
  });

  // Also send a private notification to the Owner's Personal Note (NOT in customer chat!)
  const directChatLink = buildManualWhatsAppLink(
    normalizedFrom,
    `Namaste ${member.fullName}, ${gym.ownerName} here from ${gym.name}!`
  );
  const ownerAlertBody = [
    `🔔 *New Lead Alert (Personal Note)*`,
    `• Name: *${member.fullName}*`,
    `• Phone: ${normalizedFrom}`,
    `• Asked: "${params.text.slice(0, 120)}"`,
    `• Status: Bot auto-replied with plans + PhonePe QR ✅`,
    ``,
    `Direct reply link: ${directChatLink}`,
  ].join("\n");

  store.whatsappMessages.push({
    id: crypto.randomUUID(),
    gymId: gym.id,
    memberId: null,
    phone: gym.ownerPhone,
    recipientRole: "OWNER",
    recipientName: `${gym.ownerName} (You)`,
    direction: "OUTBOUND",
    messageType: "TEXT",
    body: ownerAlertBody,
    mediaUrl: null,
    deliveryMode: dispatch.deliveryMode,
    deliveryStatus: dispatch.status,
    reminderStage: "OWNER_LEAD_ALERT",
    payloadJson: {
      messaging_product: "whatsapp",
      to: gym.ownerPhone.replace(/[^\d]/g, ""),
      type: "text",
      text: { body: ownerAlertBody },
    },
    createdAt: new Date().toISOString(),
  });

  return { duplicate: false, leadCreated, autoReplied: true, replyText };
}

/**
 * Cron Worker: T-15, T-7, T-3, T-0 Expiry Reminders with Freeze Pause, Rate Limiting,
 * Jittered Pacing, 24h Window Template Check, and Manual Fallback Queue.
 */
export async function runExpiryRemindersJob(): Promise<{
  sentCount: number;
  fallbackManualCount: number;
  skippedFrozenCount: number;
}> {
  const store = getStore();
  let sentCount = 0;
  let fallbackManualCount = 0;
  let skippedFrozenCount = 0;
  const stages: Array<{ daysBefore: number; stage: "T_15" | "T_7" | "T_3" | "T_0" }> = [
    { daysBefore: 15, stage: "T_15" },
    { daysBefore: 7, stage: "T_7" },
    { daysBefore: 3, stage: "T_3" },
    { daysBefore: 0, stage: "T_0" },
  ];

  let dispatchIndex = 0;

  for (const gym of store.gyms) {
    const todayLocal = getLocalDateString(new Date(), gym.timezone);
    const gymMembers = store.members.filter((m) => m.gymId === gym.id);

    for (const member of gymMembers) {
      if (member.status === "FROZEN") {
        skippedFrozenCount += 1;
        continue;
      }
      if (
        (member.status !== "ACTIVE" && member.status !== "EXPIRING_SOON") ||
        !member.planEndDate
      ) {
        continue;
      }

      const daysLeft = diffDays(todayLocal, member.planEndDate);
      const match = stages.find((s) => s.daysBefore === daysLeft);
      if (!match) continue;

      const dedupKey = `${gym.id}:${member.id}:${member.planEndDate}:${match.stage}`;
      if (store.reminderDispatchLog.has(dedupKey)) continue;

      const { paymentLinkUrl } = await generateMemberPaymentLink({
        gymId: gym.id,
        memberId: member.id,
      });

      const lastInbound = store.whatsappMessages
        .filter(
          (w) =>
            w.gymId === gym.id &&
            w.phone === member.phone &&
            w.direction === "INBOUND"
        )
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];

      const in24hWindow = isWithin24HourServiceWindow(lastInbound?.createdAt);
      const body = `Namaste ${member.fullName}! Your ${gym.name} plan ${
        daysLeft === 0 ? "expires TODAY" : `expires in ${daysLeft} days (${member.planEndDate})`
      }. Renew Now: ${paymentLinkUrl}`;

      const jitterMs = computeJitterMs(dispatchIndex++);
      await new Promise((r) => setTimeout(r, Math.min(jitterMs, 150))); // Bounded in serverless route

      const res = await dispatchWhatsAppMessage({
        toPhone: member.phone,
        body,
        useTemplate: !in24hWindow,
        templateName: "membership_renewal_reminder",
        templateParams: [member.fullName, gym.name, member.planEndDate, paymentLinkUrl],
        gymCredits: gym.waApiCredits,
      });

      store.reminderDispatchLog.add(dedupKey);
      if (res.status === "SENT") {
        sentCount += 1;
        if (gym.waApiCredits > 0) gym.waApiCredits -= 1;
      } else {
        fallbackManualCount += 1;
      }

      store.whatsappMessages.push({
        id: crypto.randomUUID(),
        gymId: gym.id,
        memberId: member.id,
        phone: member.phone,
        direction: "OUTBOUND",
        messageType: in24hWindow ? "TEXT" : "TEMPLATE",
        templateName: in24hWindow ? null : "membership_renewal_reminder",
        body:
          res.status === "FALLBACK_MANUAL"
            ? `${body} [Manual Link: ${buildManualWhatsAppLink(member.phone, body)}]`
            : body,
        deliveryStatus: res.status,
        reminderStage: match.stage,
        createdAt: new Date().toISOString(),
      });
    }
  }

  return { sentCount, fallbackManualCount, skippedFrozenCount };
}

/**
 * Cron Worker: 9:00 PM IST Daily Hisaab Summary to each Gym Owner.
 */
export async function runDailySummaryJob(forceRun = false): Promise<{
  summariesSent: number;
  previews: Array<{ gymSlug: string; message: string; status: string }>;
}> {
  const store = getStore();
  const now = new Date();
  let summariesSent = 0;
  const previews: Array<{ gymSlug: string; message: string; status: string }> = [];

  for (const gym of store.gyms) {
    const localHour = getLocalHour(now, gym.timezone);
    if (!forceRun && localHour !== 21) {
      continue;
    }

    const todayLocal = getLocalDateString(now, gym.timezone);
    const todayPayments = store.payments.filter(
      (p) =>
        p.gymId === gym.id &&
        p.status === "VERIFIED" &&
        getLocalDateString(new Date(p.verifiedAt), gym.timezone) === todayLocal
    );

    const cashPaise = todayPayments
      .filter((p) => p.method === "CASH")
      .reduce((s, p) => s + p.amountPaise, 0);
    const upiPaise = todayPayments
      .filter((p) => p.method === "UPI_MANUAL")
      .reduce((s, p) => s + p.amountPaise, 0);
    const razorpayPaise = todayPayments
      .filter((p) => p.method === "RAZORPAY")
      .reduce((s, p) => s + p.amountPaise, 0);

    const members = getGymMembers(gym.id);
    const pendingBaakiPaise = members.reduce((s, m) => s + m.stillDuePaise, 0);
    const newLeadsCount = members.filter(
      (m) => m.status === "LEAD" && m.joinedDate === todayLocal
    ).length;
    const checkInsCount = store.attendanceLogs.filter(
      (a) => a.gymId === gym.id && a.localDate === todayLocal
    ).length;

    const message = formatDailyHisaabMessage({
      gymName: gym.name,
      localDate: todayLocal,
      cashPaise,
      upiPaise,
      razorpayPaise,
      pendingBaakiPaise,
      newLeadsCount,
      checkInsCount,
    });

    const dispatch = await dispatchWhatsAppMessage({
      toPhone: gym.ownerPhone,
      body: message,
      useTemplate: true,
      templateName: "daily_hisaab_summary",
      gymCredits: gym.waApiCredits,
      mode: store.whatsappMode,
    });

    if (dispatch.status === "SENT") {
      summariesSent += 1;
      if (gym.waApiCredits > 0) gym.waApiCredits -= 1;
    }

    store.whatsappMessages.push({
      id: crypto.randomUUID(),
      gymId: gym.id,
      phone: gym.ownerPhone,
      recipientRole: "OWNER",
      recipientName: gym.ownerName,
      direction: "OUTBOUND",
      messageType: "TEMPLATE",
      templateName: "daily_hisaab_summary",
      body: message,
      mediaUrl: null,
      deliveryMode: dispatch.deliveryMode,
      deliveryStatus: dispatch.status,
      reminderStage: "DAILY_HISAAB",
      payloadJson: dispatch.payload,
      createdAt: now.toISOString(),
    });

    previews.push({ gymSlug: gym.slug, message, status: dispatch.status });
  }

  return { summariesSent, previews };
}

/**
 * One-tap QR Payment / Expiry Reminder routed directly to a member's WhatsApp
 * with /assets/phonepe-qr.jpg (GANESH AGARWAL) attached.
 */
export async function sendMemberQrReminder(params: {
  slug: string;
  memberId: string;
  enforceIdempotency?: boolean;
}): Promise<{
  ok: boolean;
  skipped: boolean;
  reason?: string;
  message?: WhatsAppMessage;
}> {
  const store = getStore();
  const gym = getGymBySlug(params.slug);
  if (!gym) throw new Error("Gym not found");

  const member = getGymMembers(gym.id).find((m) => m.id === params.memberId);
  if (!member) throw new Error("Member not found");

  const todayLocal = getLocalDateString(new Date(), gym.timezone);
  if (params.enforceIdempotency && member.lastReminderDate === todayLocal) {
    return {
      ok: true,
      skipped: true,
      reason: `Reminder already sent today (${todayLocal}) to ${member.fullName}`,
    };
  }

  const hasDue = member.stillDuePaise > 0;
  const body = hasDue
    ? `Namaste *${member.fullName}*! Gentle reminder from *${gym.name}*: your pending balance (*Baaki*) is *${formatINR(member.stillDuePaise)}*.\n\n📲 Pay instantly via the attached *PhonePe QR (GANESH AGARWAL)* & reply with your 12-digit UTR.`
    : `Namaste *${member.fullName}*! Your *${gym.name}* membership (${member.planName ?? "Plan"}) expires on *${member.planEndDate ?? todayLocal}*.\n\n📲 Scan the attached *PhonePe QR (GANESH AGARWAL)* to renew seamlessly!`;

  const dispatch = await dispatchWhatsAppMessage({
    toPhone: member.phone,
    body,
    useTemplate: false,
    gymCredits: gym.waApiCredits,
    mediaUrl: "/assets/phonepe-qr.jpg",
    mode: store.whatsappMode,
  });

  // Update original member record in store
  const rawMember = store.members.find((m) => m.id === member.id);
  if (rawMember) {
    rawMember.lastReminderDate = todayLocal;
  }

  const waMsg: WhatsAppMessage = {
    id: crypto.randomUUID(),
    gymId: gym.id,
    memberId: member.id,
    phone: member.phone,
    recipientRole: member.status === "LEAD" ? "LEAD" : "MEMBER",
    recipientName: member.fullName,
    direction: "OUTBOUND",
    messageType: "IMAGE",
    body,
    mediaUrl: "/assets/phonepe-qr.jpg",
    deliveryMode: dispatch.deliveryMode,
    deliveryStatus: dispatch.status,
    reminderStage: hasDue ? "BAAKI_QR_REMINDER" : "EXPIRY_QR_REMINDER",
    payloadJson: dispatch.payload,
    createdAt: new Date().toISOString(),
  };

  store.whatsappMessages.push(waMsg);
  return { ok: true, skipped: false, message: waMsg };
}

export async function sendCustomWhatsAppMessage(params: {
  slug: string;
  recipientRole: "OWNER" | "MEMBER" | "LEAD";
  toPhone: string;
  recipientName: string;
  body: string;
  attachQr?: boolean;
}): Promise<{ ok: boolean; message: WhatsAppMessage }> {
  const store = getStore();
  const gym = getGymBySlug(params.slug);
  if (!gym) throw new Error("Gym not found");

  const normalizedPhone = normalizeIndianPhone(params.toPhone);
  const mediaUrl = params.attachQr ? "/assets/phonepe-qr.jpg" : null;

  const dispatch = await dispatchWhatsAppMessage({
    toPhone: normalizedPhone,
    body: params.body,
    useTemplate: false,
    gymCredits: gym.waApiCredits,
    mediaUrl,
    mode: store.whatsappMode,
  });

  const waMsg: WhatsAppMessage = {
    id: crypto.randomUUID(),
    gymId: gym.id,
    phone: normalizedPhone,
    recipientRole: params.recipientRole,
    recipientName: params.recipientName,
    direction: "OUTBOUND",
    messageType: attachQrType(Boolean(mediaUrl)),
    body: params.body,
    mediaUrl,
    deliveryMode: dispatch.deliveryMode,
    deliveryStatus: dispatch.status,
    reminderStage:
      params.recipientRole === "OWNER" ? "OWNER_CHAT" : "MANUAL_CHAT",
    payloadJson: dispatch.payload,
    createdAt: new Date().toISOString(),
  };

  store.whatsappMessages.push(waMsg);
  return { ok: true, message: waMsg };
}

function attachQrType(hasQr: boolean): WhatsAppMessage["messageType"] {
  return hasQr ? "IMAGE" : "TEXT";
}

export function getWhatsAppOutbox(slug: string) {
  const store = getStore();
  const gym = getGymBySlug(slug);
  if (!gym) return null;
  const logs = store.whatsappMessages
    .filter((w) => w.gymId === gym.id)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return {
    gym,
    whatsappMode: store.whatsappMode,
    logs,
  };
}

export async function sendMorningBriefingNote(slug: string) {
  const store = getStore();
  const gym = getGymBySlug(slug);
  if (!gym) throw new Error("Gym not found");

  const todayLocal = getLocalDateString(new Date(), gym.timezone);
  const members = getGymMembers(gym.id);
  const activeCount = members.filter(
    (m) => m.status === "ACTIVE" || m.status === "EXPIRING_SOON"
  ).length;
  const expiringSoon = members.filter((m) => {
    if ((m.status !== "ACTIVE" && m.status !== "EXPIRING_SOON") || !m.planEndDate) {
      return false;
    }
    const d = diffDays(todayLocal, m.planEndDate);
    return d >= 0 && d <= 3;
  });
  const baakiMembers = members.filter((m) => m.stillDuePaise > 0);
  const totalBaakiPaise = baakiMembers.reduce((s, m) => s + m.stillDuePaise, 0);

  const body = [
    `🌅 *9:00 AM Morning Briefing — ${gym.name}* (${todayLocal})`,
    `_(Owner Personal Note — You only)_`,
    ``,
    `✅ *Active Members:* ${activeCount}`,
    `⏳ *Expiring Soon (≤3 days):* ${expiringSoon.length}${
      expiringSoon.length > 0
        ? ` (${expiringSoon.map((m) => m.fullName).join(", ")})`
        : ""
    }`,
    `🧾 *Pending Baaki:* ${formatINR(totalBaakiPaise)} (${baakiMembers.length} members)`,
    `🔥 *Needs Human Reply:* ${members.filter((m) => m.needsHumanReply).length}`,
  ].join("\n");

  const dispatch = await dispatchWhatsAppMessage({
    toPhone: gym.ownerPhone,
    body,
    useTemplate: false,
    gymCredits: gym.waApiCredits,
    mode: store.whatsappMode,
  });

  const waMsg: WhatsAppMessage = {
    id: crypto.randomUUID(),
    gymId: gym.id,
    memberId: null,
    phone: gym.ownerPhone,
    recipientRole: "OWNER",
    recipientName: `${gym.ownerName} (You)`,
    direction: "OUTBOUND",
    messageType: "TEXT",
    body,
    mediaUrl: null,
    deliveryMode: dispatch.deliveryMode,
    deliveryStatus: dispatch.status,
    reminderStage: "MORNING_PERSONAL_NOTE",
    payloadJson: dispatch.payload,
    createdAt: new Date().toISOString(),
  };

  store.whatsappMessages.push(waMsg);
  return { ok: true, message: waMsg };
}
