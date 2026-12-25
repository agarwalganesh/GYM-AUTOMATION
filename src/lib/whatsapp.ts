import crypto from "crypto";
import type { Gym, MembershipPlan } from "@/types/domain";
import { formatINR, calculatePlanBilling } from "@/lib/currency";

/**
 * Token-Bucket Rate Limiter to prevent WhatsApp Business number spam bans.
 * Default capacity: 20 messages burst, refilling at 2 messages/second.
 */
class TokenBucketLimiter {
  private tokens: number;
  private lastRefillMs: number;

  constructor(
    private readonly capacity: number = 20,
    private readonly refillPerSecond: number = 2
  ) {
    this.tokens = capacity;
    this.lastRefillMs = Date.now();
  }

  consume(): { allowed: boolean; waitMs: number } {
    const now = Date.now();
    const elapsedSec = (now - this.lastRefillMs) / 1000;
    this.tokens = Math.min(
      this.capacity,
      this.tokens + elapsedSec * this.refillPerSecond
    );
    this.lastRefillMs = now;

    if (this.tokens >= 1) {
      this.tokens -= 1;
      return { allowed: true, waitMs: 0 };
    }
    const waitMs = Math.ceil(((1 - this.tokens) / this.refillPerSecond) * 1000);
    return { allowed: false, waitMs };
  }
}

export const whatsappRateLimiter = new TokenBucketLimiter(20, 2);

/**
 * Jittered delay (300ms - 1800ms) between bulk reminders to mimic human/organic pacing.
 */
export function computeJitterMs(index: number): number {
  const base = (index % 5) * 250;
  const jitter = Math.floor(Math.random() * 550);
  return 300 + base + jitter;
}

/**
 * WhatsApp 24-hour Customer Service Window check.
 * Free-form TEXT messages are only allowed within 24 hours of the user's last INBOUND message.
 * Outside 24 hours, pre-approved Utility Templates MUST be used.
 */
export function isWithin24HourServiceWindow(
  lastInboundIso?: string | null,
  now: Date = new Date()
): boolean {
  if (!lastInboundIso) return false;
  const diffMs = now.getTime() - new Date(lastInboundIso).getTime();
  return diffMs >= 0 && diffMs < 24 * 60 * 60 * 1000;
}

export function buildManualWhatsAppLink(phone: string, text: string): string {
  const digits = phone.replace(/[^\d]/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function verifyWhatsAppSignature(params: {
  rawBody: string;
  signatureHeader?: string | null;
  appSecret?: string;
}): boolean {
  if (!params.appSecret) return true; // Skip in local dev when secret unset
  if (!params.signatureHeader) return false;
  const expected =
    "sha256=" +
    crypto
      .createHmac("sha256", params.appSecret)
      .update(params.rawBody)
      .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(params.signatureHeader, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const LEAD_KEYWORDS = [
  "fee",
  "fees",
  "price",
  "pricing",
  "plan",
  "plans",
  "rate",
  "cost",
  "timing",
  "timings",
  "time",
  "open",
  "address",
  "location",
  "join",
  "trial",
  "membership",
];

export function matchesLeadInquiryKeyword(text: string): boolean {
  const normalized = text.toLowerCase();
  return LEAD_KEYWORDS.some((kw) => new RegExp(`\\b${kw}\\b`, "i").test(normalized));
}

export function formatLeadAutoReply(params: {
  gym: Gym;
  plans: MembershipPlan[];
  appBaseUrl: string;
}): string {
  const activePlans = params.plans.filter((p) => p.isActive);
  const planLines = activePlans.map((p) => {
    const billing = calculatePlanBilling({
      planFeePaise: p.feePaise,
      joiningFeePaise: p.joiningFeePaise,
      gstMode: p.gstMode,
      gstPercent: p.gstPercent,
    });
    const gstNote =
      p.gstMode === "NONE"
        ? "No GST"
        : p.gstMode === "INCLUSIVE"
          ? `Incl. ${p.gstPercent}% GST`
          : `+ ${p.gstPercent}% GST`;
    const joinNote =
      p.joiningFeePaise > 0 ? ` (+ ${formatINR(p.joiningFeePaise)} joining)` : "";
    return `• *${p.name}*: ${formatINR(billing.totalAmountPaise)} (${gstNote})${joinNote}`;
  });

  const trialLink = `${params.appBaseUrl}/g/${params.gym.slug}/checkin?trial=1`;

  return [
    `Namaste! Welcome to *${params.gym.name}* (${params.gym.city}) 💪`,
    ``,
    `*Membership Plans:*`,
    ...planLines,
    ``,
    `⏰ *Timings:* ${params.gym.openingHours}`,
    `📍 *Address:* ${params.gym.fullAddress}`,
    ``,
    `Book a *FREE Trial Workout* right now: ${trialLink}`,
    `Reply *CALL* if you want our trainer to call you back!`,
  ].join("\n");
}

export function formatDailyHisaabMessage(params: {
  gymName: string;
  localDate: string;
  cashPaise: number;
  upiPaise: number;
  razorpayPaise: number;
  pendingBaakiPaise: number;
  newLeadsCount: number;
  checkInsCount: number;
}): string {
  const totalPaise = params.cashPaise + params.upiPaise + params.razorpayPaise;
  return [
    `📊 *Daily Hisaab — ${params.gymName}* (${params.localDate})`,
    ``,
    `💰 *Total Collected:* ${formatINR(totalPaise)}`,
    `   • Cash: ${formatINR(params.cashPaise)}`,
    `   • UPI (UTR Verified): ${formatINR(params.upiPaise)}`,
    `   • Razorpay: ${formatINR(params.razorpayPaise)}`,
    ``,
    `🧾 *Pending Baaki (Due):* ${formatINR(params.pendingBaakiPaise)}`,
    `🏋️ *Today's Check-ins:* ${params.checkInsCount}`,
    `🔥 *New Leads Captured:* ${params.newLeadsCount}`,
    ``,
    `Shubh Ratri! — VyayamOS`,
  ].join("\n");
}

export async function dispatchWhatsAppMessage(params: {
  toPhone: string;
  body: string;
  useTemplate: boolean;
  templateName?: string;
  templateParams?: string[];
  gymCredits: number;
}): Promise<{
  status: "SENT" | "FALLBACK_MANUAL";
  metaMessageId?: string;
  fallbackUrl?: string;
  reason?: string;
}> {
  if (params.gymCredits <= 0) {
    return {
      status: "FALLBACK_MANUAL",
      fallbackUrl: buildManualWhatsAppLink(params.toPhone, params.body),
      reason: "API credits exhausted — routed to One-Tap Manual WhatsApp queue",
    };
  }

  const bucket = whatsappRateLimiter.consume();
  if (!bucket.allowed) {
    await new Promise((r) => setTimeout(r, Math.min(bucket.waitMs, 1500)));
  }

  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneId || token.startsWith("EAAG...")) {
    // Simulated Cloud API success in local/demo environments
    return {
      status: "SENT",
      metaMessageId: `wamid.demo_${crypto.randomUUID().slice(0, 12)}`,
    };
  }

  const payload = params.useTemplate && params.templateName
    ? {
        messaging_product: "whatsapp",
        to: params.toPhone.replace(/^\+/, ""),
        type: "template",
        template: {
          name: params.templateName,
          language: { code: "en" },
          components: params.templateParams?.length
            ? [
                {
                  type: "body",
                  parameters: params.templateParams.map((text) => ({
                    type: "text",
                    text,
                  })),
                },
              ]
            : undefined,
        },
      }
    : {
        messaging_product: "whatsapp",
        to: params.toPhone.replace(/^\+/, ""),
        type: "text",
        text: { body: params.body },
      };

  const res = await fetch(
    `https://graph.facebook.com/v21.0/${phoneId}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }
  );

  if (!res.ok) {
    return {
      status: "FALLBACK_MANUAL",
      fallbackUrl: buildManualWhatsAppLink(params.toPhone, params.body),
      reason: `Meta Graph API error ${res.status}`,
    };
  }

  const json = (await res.json()) as { messages?: Array<{ id: string }> };
  return {
    status: "SENT",
    metaMessageId: json.messages?.[0]?.id,
  };
}
