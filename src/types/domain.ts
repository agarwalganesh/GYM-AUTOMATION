export type AppRole = "SUPER_ADMIN" | "GYM_OWNER" | "GYM_STAFF";

export type MemberStatus =
  | "ACTIVE"
  | "EXPIRING_SOON"
  | "EXPIRED"
  | "FROZEN"
  | "LEAD";

export type GstMode = "NONE" | "INCLUSIVE" | "EXCLUSIVE";

export type PaymentMethod = "CASH" | "UPI_MANUAL" | "RAZORPAY";

export type PaymentStatus = "PENDING" | "VERIFIED" | "VOIDED" | "REFUNDED";

export type InvoiceStatus = "UNPAID" | "PARTIAL" | "PAID" | "VOID";

export interface Gym {
  id: string;
  name: string;
  slug: string;
  city: string;
  country: string;
  fullAddress: string;
  timezone: string;
  gstin?: string | null;
  upiId?: string | null;
  upiPayeeName?: string | null;
  ownerName: string;
  ownerPhone: string;
  ownerEmail?: string | null;
  openingHours: string;
  brandColor?: string;
  tagline?: string | null;
  isDemoMode: boolean;
  waApiCredits: number;
  createdAt: string;
}

export interface MembershipPlan {
  id: string;
  gymId: string;
  name: string;
  durationMonths: number | null;
  durationDays: number | null;
  feePaise: number;
  joiningFeePaise: number;
  gstMode: GstMode;
  gstPercent: number;
  isActive: boolean;
  isDemoRecord: boolean;
}

export interface Member {
  id: string;
  gymId: string;
  fullName: string;
  phone: string;
  checkinPin: string;
  photoUrl?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  joinedDate: string; // YYYY-MM-DD
  currentPlanId?: string | null;
  planName?: string | null;
  planStartDate?: string | null;
  planEndDate?: string | null;
  status: MemberStatus;
  preFreezeStatus?: MemberStatus | null;
  frozenAt?: string | null;
  freezeDaysRequested?: number | null;
  freezeReason?: string | null;
  leadSource?: string | null;
  leadNotes?: string | null;
  promisedDueDate?: string | null;
  lastReminderDate?: string | null;
  needsHumanReply?: boolean;
  botPausedUntil?: string | null;
  stillDuePaise: number;
  isDemoRecord: boolean;
  createdAt: string;
}

export interface Invoice {
  id: string;
  gymId: string;
  memberId: string;
  planId?: string | null;
  invoiceNumber: string;
  baseFeePaise: number;
  joiningFeePaise: number;
  gstMode: GstMode;
  gstAmountPaise: number;
  totalAmountPaise: number;
  paidAmountPaise: number;
  stillDuePaise: number;
  promisedDueDate?: string | null;
  coverageStartDate?: string | null;
  coverageEndDate?: string | null;
  status: InvoiceStatus;
  razorpayPaymentLinkId?: string | null;
  razorpayPaymentLinkUrl?: string | null;
  isDemoRecord: boolean;
  createdAt: string;
}

export interface Payment {
  id: string;
  gymId: string;
  invoiceId: string;
  memberId: string;
  memberName?: string;
  amountPaise: number;
  method: PaymentMethod;
  status: PaymentStatus;
  utrNumber?: string | null;
  razorpayPaymentId?: string | null;
  receiptNumber: string;
  collectedBy?: string | null;
  verifiedAt: string;
  voidedBy?: string | null;
  voidedAt?: string | null;
  voidReason?: string | null;
  isDemoRecord: boolean;
}

export interface AttendanceLog {
  id: string;
  gymId: string;
  memberId: string;
  clientEventId: string;
  checkedInAt: string;
  localDate: string;
  localHour: number;
  source: "QR_KIOSK" | "STAFF_SCAN" | "OFFLINE_SYNC";
  alertFlag: "NONE" | "EXPIRING_SOON" | "EXPIRED" | "OVERDUE_BAAKI" | "FROZEN";
  isDemoRecord: boolean;
}

export interface AuditLog {
  id: string;
  gymId: string;
  actorId?: string | null;
  actorRole?: AppRole | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  reason?: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface WhatsAppMessage {
  id: string;
  gymId: string;
  memberId?: string | null;
  phone: string;
  recipientRole?: "OWNER" | "MEMBER" | "LEAD";
  recipientName?: string;
  direction: "INBOUND" | "OUTBOUND";
  messageType: "TEXT" | "TEMPLATE" | "INTERACTIVE" | "IMAGE";
  templateName?: string | null;
  body: string;
  mediaUrl?: string | null;
  deliveryMode?: "SANDBOX" | "LIVE";
  deliveryStatus:
    | "QUEUED"
    | "SENT"
    | "DELIVERED"
    | "READ"
    | "FAILED"
    | "FALLBACK_MANUAL"
    | "SIMULATED";
  reminderStage?: string | null;
  payloadJson?: Record<string, unknown>;
  isDemoRecord?: boolean;
  createdAt: string;
}

export interface RushHourSlot {
  hour: number;
  label: string;
  bucket: "Morning" | "Afternoon" | "Evening";
  todayCount: number;
  baselineAvg: number;
}

export interface NeedsYouTask {
  id: string;
  memberId: string;
  memberName: string;
  phone: string;
  category: "EXPIRING" | "OVERDUE_BAAKI" | "HOT_LEAD";
  priorityScore: number;
  headline: string;
  subtext: string;
  amountDuePaise?: number;
  whatsappPrefill: string;
}

export interface DashboardPayload {
  gym: Gym;
  whatsappMode: "SANDBOX" | "LIVE";
  kpis: {
    collectedTodayPaise: number;
    todayCashPaise: number;
    todayUpiPaise: number;
    todayRazorpayPaise: number;
    collectedThisMonthPaise: number;
    stillDuePaise: number;
    activeMembersCount: number;
    todayCheckInsCount: number;
  };
  rushHour: {
    slots: RushHourSlot[];
    nextRushCallout: string;
  };
  needsYouToday: NeedsYouTask[];
  recentAuditLogs: AuditLog[];
  whatsappHistory: WhatsAppMessage[];
}
